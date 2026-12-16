# 02 | 架构与控制协议

## 1. 产品边界与进程

```text
Codex / Claude Code / 其他本地 Agent             人：桌面窗口 / 任务面板 / 托盘
              │ CLI、受限 SDK                                 │可信 UI
              └─────────────┬─────────────────────────────────┘
                  当前用户 IPC：握手、范围、取消、状态订阅
                            │
           Task Broker ─── Policy / Approval ─── 脱敏审计
              │ 页面队列   │ 控制权租约          │
              └────────────┴─────────────── SQLite（仅状态）
                            │ EnginePort
             ┌──────────────┴────────────────────┐
     标准 Chromium 宿主                      外部引擎适配
       可信主进程 + 独立网页视图           仅授权的受控环境，默认关闭
```

一个任务只绑定一个引擎。浏览器宿主才拥有页面、网络会话和用户输入；Agent 只有短期授权的任务句柄。个人浏览和自动化可在同一应用内共存，**共享登录不等于共享页面控制**。同一站点的账号变化、退出登录、站内存储及后台服务仍可能相互影响；需要账号隔离时必须换 Profile。

| 拟建目录 | 职责与边界 |
|---|---|
| apps/desktop | 单实例、首次设置、系统托盘、窗口和原生网页视图。可信前端与所有远程站点隔离；远程页不开 Node，不获得宿主 IPC。 |
| apps/cli、packages/sdk | Windows stdin、脚本和结构化返回；类型化操作、校验、取消、结束和帮助。SDK 作为外部客户端，未经审阅的脚本绝不在桌面主进程执行。 |
| packages/broker、packages/policy | 授权范围、控制权、排队、重试语义、文件句柄、审批、任务恢复、事件订阅。策略在每个动作真正执行前复查。 |
| packages/engine-api、engines/desktop、engines/external | 统一 Profile、Page、观测和动作契约，分别实现桌面宿主和可选外部适配。无公共调试端口；不允许拼接浏览器启动参数或注入系统命令。 |
| packages/observe、packages/storage | frame 树与语义节点、暂存引用、快照预算与去敏；任务账本和版本迁移。浏览器自己的敏感会话由浏览器管理，不写入账本。 |
| skills/、fixtures/、tests/ | 独立命名的 Skill 模板、可复现的双源测试站、协议契约、Windows UI 与安装升级回归。均为规划路径，不代表本轮已创建应用。 |

## 2. 关键对象和不变量

| 对象 | 主键与必要字段 | 规则 |
|---|---|---|
| Profile | profileId、engineId、partition、displayName、mode、lifecycle | 一个持久资料绑定一个引擎和一个可写拥有者；访客/无痕使用内存态。不同账号不用同一分区。 |
| Space | spaceId、profileId、kind、title、pinned、owner、epoch | 个人、任务、已交还三种归属。显示顺序或名称不作为授权键。 |
| Task | taskId、agentId、spaceId、state、scope、expiresAt、cancelledAt | 一个目标一个任务。Agent 恢复时同时核对任务、客户端和用户同意，不能只靠空间编号认领。 |
| Page | pageId、spaceId、label、opener、originator、documentRevision、status | label 仅在任务内唯一。来源未知按用户页处理；跨任务移动先撤销原句柄。 |
| Observation | observationId、pageId、frameRevision、nodeHandle、timestamp | 引用仅在当前文档及 frame 映射有效；临时标识只驻内存，不作为下一轮授权。 |
| Action | actionId、taskId、pageId、epoch、deadline、risk、outcome | 请求去重键和实际结果分开；已发出但未证实的写操作标记 UNKNOWN，不自动重试。 |
| Approval / Artifact | approvalId、operationDigest、expiresAt；artifactId、owner、size、sha256、retention | 授权绑定账号、站点、动作、内容摘要、期限，一次消费。文件只发受控句柄，用户另存的文件不因 finish 被删除。 |

本地账本开外键和事务，按 taskId + 序号发布事件。临时文件先写入独立任务目录，成功验证后再提交到用户目标。事件只记结果、时间、错误码及经处理的来源，不记录密码、验证码、Cookie、认证头、完整 URL 查询和无关页面内容。可查看、导出和清除，并区分“仅删任务”与“清除整个 Profile 的站点状态”。

## 3. 控制流和重试

1. **创建**：客户端握手，交换协议主版本、能力、当前账号提示。用户批准 Profile、目标站点、读写类型和文件范围；创建 Space 和初始 p1。编号只定位，授权不能从编号推导。
2. **运行**：同一 Page 的动作严格按序；不同 Page 的导航和只读等待可并行。创建/移动、快照映射更新和控制权变更采用 Space 局部互斥；需要全局选中态的外部引擎再加宿主级互斥。不可长时间持锁等网页事件；先注册 waiter，再提交触发动作，在队列外等结果，避免下载死锁。排队即开始计入超时。
3. **人工接管**：RUNNING → HANDING_OFF → USER_CONTROL。先递增 epoch、停止新动作和待处理回调，取消可取消的操作，再显示人可操作。对于已经发到网站的请求，不宣称可撤销；回执丢失时标记结果待核实。
4. **交还**：用户明确交还后进入 RECHECK。重新确认目标站点、账号、组织、页面和用户改动，重拍快照，再进入 RUNNING。控制人优先于脚本；不能自动接回、覆盖人工编辑或重复点击。
5. **结束**：RUNNING → FINISHING → DONE；停止可进入 CANCELLED。finish 仅执行一次；对重复请求只返回原回执。关闭明确归任务且不保留的页，用户、固定、来源未知和被保留的页交还；所有旧句柄失效。崩溃、浏览器调试会话中断或状态不明时进入 RECOVERY_REQUIRED，恢复元数据而非重放最后一次动作。
6. **失败**：只读操作遇到瞬态故障允许有限重试；未知写结果先读业务状态或交人判断。高影响动作如发布、支付、删除等由人最终确认，若无法可靠判定副作用则暂停并接管，不把点击成功当成业务成功。

## 4. 客户端契约与兼容取舍

提议 CLI：`open-ego doctor | skill | run | status | cancel`。首阶段传结构化动作批次；后续 SDK 可在用户自己启动的受信客户端中组合多步操作。任何程序都可能自带文件或网络权限，不能把 Node 进程、普通 JS VM 或 Skill 提示语当成安全沙箱。绝不为兼容竞品而将任意脚本直接送进应用主进程。宿主与 CLI 使用本机当前用户范围内的命名管道、短期授权和调用方校验；高风险确认仅由可信 UI 产生。宿主拒绝跨 Profile、过期租约、未知协议大版本和未批准的来源。

```json
{
  "protocol": 1,
  "requestId": "r15",
  "taskId": "demo",
  "spaceId": "s02",
  "page": "p1",
  "epoch": 4,
  "op": "page.snapshot",
  "options": {"scope": "viewport", "maxNodes": 250},
  "timeoutMs": 5000
}
```

此例仅说明数据形状；实际能力授权由 IPC 会话绑定。每步输出 status、data 或 error、durationMs、可否安全重试和脱敏证据。批次默认遇错中止，不假设上游事务回滚。客户端记住 taskId + label，不持久化脚本变量和旧页面引用。结束一轮时返回 running、needs_user、done 或 unknown；失联不能报 done。

- 兼容层优先 createTaskSpace / useTaskSpace / handOff / finish 等明确语义；旧 taskSpace 只作迁移提示。公开 Schema 的方法和属性逐项见 [SDK 清单](sdk-coverage.csv)，新增的版本差异另列。
- 页面观测：按视口、整页、子树三种范围提取标题、角色、可访问名称、状态及 frame 边界；回传截断、不可读或需视觉判断的原因。引用绑定页面 + 文档 + frame + 观测代次，动态替换、重新导航或移交立即失效。操作前检查唯一性、可见性、启用和实际命中，不提供强制点击兜底。
- 特殊内容：开放 Shadow DOM、嵌套异源 frame 只处理已授权且宿主确实能观察到的部分；不依赖跨域 DOM 穿透或关闭站点隔离。画布、关闭的 shadow root 与受保护媒体应返回明确限制，只有允许捕获的页面可请用户选择受控截图。
- 默认不提供通用 CDP 透传、原始网络凭据、无范围 page.evaluate 或任意同会话请求。对需要脚本的可信内测用例先做最小只读提取器，无法在授权边界内安全复现时明确返回 UNSUPPORTED。避免宣称未经验证的脚本完全兼容。
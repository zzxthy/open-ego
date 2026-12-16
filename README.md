# Open Ego · Windows 内部工作区

**内部构建 0.2.0-6708b9bbeb，Windows x64。** 这是能运行、能编译、带自动化测试的桌面应用。当前采用 Electron 45.7.0 内的标准 Chromium 156。不是 EgoLite 官方程序，也不是重新编译的 CloakBrowser 内核。上游公开 JavaScript 封装独立构建，未随应用分发。

> 这是 Windows 候选版本，不是“EgoLite 已全量对齐”的结论。先看 [已验证项与缺口](docs/12-windows-parity.md)、[接入与同步](docs/13-local-integrations.md)、[同机对照要求](docs/14-reference.md)。官方客户端基准、实体跨屏手势、真实模型、云账号与其他宿主会话未取得完整证据。

## 从这里开始

**30 秒接管演练：** 选「接管演练」→ 在空间概览打开等待任务 → 点「接管」→ 在原页完成本地确认 → 点「交还并继续」。先点交还不会放行；成功时旧提示立即清除。可随时停止任务。首次试用只需要示例数据。

- **看效果**：在本目录双击 `OpenEgo-Demo.cmd`。这是独立演示资料，只访问两个临时的本机示例来源。首页先点「后台任务」，从概览进入任务；再试「接管演练」。
- **日常使用**：双击 `OpenEgo.cmd`，只在你有权使用的网页操作。遇到登录、二次验证或验证码，请在原页亲自完成并点交还。不要输入真实凭据到演示页。普通业务站点的表单提交由本人完成；只有自建演示站的两个可去重端点支持批准后提交。
- **看核验记录**：直接双击 [reports/index.html](reports/index.html)，无需服务器。包含逐项功能、接口、验收判定、截图及 JSON 证据。[离线逐图核验](reports/visual-review-6708b9bbeb.html) 可在上版和本版本间并排、划线和切换差值层，不是官方样本。也可以用 [Excel 审查工作簿](reports/Open-Ego-Review-0.2.0-6708b9bbeb.xlsx) 筛选未对齐项；11 张表只含文字、数字和工作簿内部链接，无宏。验收边界以此报告、[实施说明](docs/06-implementation.md) 和 [遗留清单](docs/11-next.md) 为准，不以规划表的目标代替实际结果。
- **免安装版本**：在 PowerShell 运行下列命令，启动与本目录报告相对应的便携 EXE。完整性校验不能替代发行签名；不要关闭系统保护。

```powershell
Set-Location -LiteralPath 'D:\projects\self\open-ego'
$r = Get-Content -Raw -Encoding UTF8 .\reports\package-win.json | ConvertFrom-Json
$dir = Join-Path $env:LOCALAPPDATA ('OpenEgoDev\releases\' + $r.tag)
& (Join-Path $dir 'Open Ego\Open Ego.exe') --demo
```

去掉 `--demo` 启动正常资料；加 `--guest` 启动独立访客进程。`open-ego.cmd`（带连字符）是另一个入口，供本机命令行和自动化使用，`.\open-ego.cmd help` 查看用法。

## 开发与编译

已准备依赖时，完整回归可直接执行 `npm.cmd run verify:all`。它会重新编译，按同一个构建摘要运行 24 道检查并生成 `reports/validation.json`，耗时通常为数分钟。其中第 16 步须已在本机全局安装可识别路径的 Codex CLI 和 OpenCode CLI；探测只使用临时资料，不触发真实会话或模型。第 6 步含 Windows UI Automation，第 16 步复核两类宿主发现和独立只读客户端；第 23 步有已核验前版时额外运行离线更新与移除恢复。缺少任一宿主会明确失败，不影响独立构建与演练。整小时耐久试验需另跑。下方列出常用的单独命令。

**第 16 步和独立验证要分开看。** 离线报告中的“未调用工具”是工具清单发现这一步。随后单独运行的 [Codex 实际只读调用](reports/host-codex-6708b9bbeb.json) 通过了 2 次版本读取、5 次任务汇总以及 2 次预期拒绝。OpenCode 仅做发现。两种宿主均未发起模型对话，也没有改日常资料。详见 [授权与边界](docs/08-sdk.md)。

在源码根目录用 Windows PowerShell、Node 22.13+、npm 运行。已测 Node 22.23.2；项目依赖和工具放在 `%LOCALAPPDATA%\OpenEgoDev`，不占用源码盘的依赖目录。常规运行需要源码盘至少 64 MiB，运行时盘至少 2 GiB。重做全部图像、两个便携版本、隔离测试与本机还原时，建议另留源码盘 1 GiB、运行时盘 8 GiB 以上。新机初次下载需能访问 npm 官方源和 Electron 官方发布资源。

```powershell
npm.cmd run bootstrap       # 锁文件安装；不运行 npm 生命周期脚本；核验引擎 ZIP
npm.cmd run doctor          # Windows / 空间 / 依赖 / 上游可用性；不会打印密钥
npm.cmd run typecheck       # 编译 12 项资产，检查 UI 及公共 TypeScript 声明
npm.cmd test                # Node 单测，含无宿主的浏览器替身
npm.cmd run e2e             # 本机浏览器与真实桌面窗口
npm.cmd run test:sdk        # Windows 本机管道，依次核对 74 + 5 项
npm.cmd run test:interaction # 输入释放、同步提示、嵌套滚动和验证分流
npm.cmd run test:preferences # 首次运行及偏好、权限撤回
node tests/native-choices.cjs  # 上述检查与 6 个 Windows 辅助功能状态
node tests/runtime.cjs tests/motion-worker.cjs --qa --demo  # 窗口关键帧、命中区域
npm.cmd run test:alignment  # 悬停切换、固定页卸载、头像、导入 W01–09
npm.cmd run test:vault      # 本机 DPAPI、目录冲突、锁定与恢复 W10–12
npm.cmd run test:extensions # 两个进程真实加载首方 MV3 阅读样式 W13–15
npm.cmd run test:assistance # 选区、原文摘录、渐显与减少动态 W16–18
npm.cmd run test:tabs       # 单页授权、跨窗保留、标签组、多排固定页、选择导入目标 W19–24
npm.cmd run test:reads      # 读取恢复、交接、过期输入与迟到回执 R01–11
npm.cmd run test:current    # 显式目标、等待、超时和轮次状态 G01–04
npm.cmd run test:discovery  # Codex/OpenCode 临时配置发现及移除 H01–02
node tests/host-gate.cjs    # 技能、MCP 清单及独立客户端测试；不改日常配置
node tools/host-codex.cjs --verify   # 只核验追加的 Codex 实际调用记录；不启动宿主
npm.cmd run test:host       # 原生离线窗口健康检查，不加载本应用
npm.cmd run test:software   # 单独验证软件渲染，不改日常偏好
npm.cmd run test:profiles   # 退出重开、会话隔离、在途回执和四进程双目录互传
npm.cmd run test:dpi        # 100%、125%、150%、200%
node tools/visual-check.cjs --verify  # 核对随包 4×8 状态；全新构建无同名目录时去掉 --verify 采集
node tests/runtime.cjs tools/compare-reference.cjs --check  # 比对器自检，不算官方验收
node tests/runtime.cjs tools/compare-reference.cjs --prior-open-ego=66420c4350 --matched-retake  # 仅比较本项目同采集器双版本
node tools/chromium-interop.cjs  # 已安装 Chrome x64 + 全新合成资料，绝不指定个人资料路径
node tools/mozilla-interop.cjs --verify  # 核对 7 份公开 JSON 和 21 个独立压缩输入的实测清单
npm.cmd run test:quick      # 并发、失效引用、焦点与回收
npm.cmd run test:focus      # 100 轮双任务导航、输入、弹窗与窗口恢复
npm.cmd run package:win     # 生成独立目录，自动启动新 EXE 的本机自检
npm.cmd run verify:win      # 校验发布目录与归档
npm.cmd run inventory       # 校验便携清单及开源组件声明
npm.cmd run test:transition # 需已生成两个版本；仅演练隔离选择器
node tools/manage-win.cjs show  # 只读查看可选的应用目录管理器；不安装、不改注册表
node tools/manage-win.cjs --test  # 两个已构建的版本；完全隔离的 11 项部署与恢复演练
npm.cmd run test:compare    # 候选编译串行复测，比较延迟和峰值工作集
node tools/paired-load.cjs --verify # 核验相邻版本独立进程的原始性能样本
node tools/review-pair.cjs --verify # 核验 32 对图和离线附件
npm.cmd run audit:plan      # 从原始计划和实际证据生成离线报告
```

**上面的命令是独立入口，不是一键执行清单。** 若单独重跑了 24 步中的原始项目，会刷新报告及时间戳；交付前要再跑完整 `verify:all`，否则会被判为混合证据。审查旧版优先使用随附 ZIP 中的原件，不要覆盖同名工作簿。详见 [复现步骤](docs/10-validation.md)。

`npm.cmd run test:soak` 另需完整一小时，将新测量写到 `reports/load-aligned.json`，不会覆盖 `load-release` 历史基线。若要保留同名候选的旧测量，重跑前先另存该 JSON。验收工具读取已产生的测试和便携包记录；修改应用后要重新编译、测试和打包，否则不应视为同一修订。执行脚本不会发布、注册默认浏览器、连接真实账户或改动日常宿主配置。技能发现用临时目录部署并移除本项目自己的模板。

可在 [动效采样](reports/motion.json) 查看应用内帧序、命中区域和减少动效结果，从 [组件清单](reports/components.csv) 检查便携版的来源和许可。完整性校验、一次性演练签名与正式发行签名是三件事。

从项目目录执行 `npm.cmd run test:report` 可离线核对下载链接与截图。`npm.cmd run package:source` 生成 `Open-Ego-Source-*.zip` 与 SHA-256 文件，在内存中校验每个归档条目的内容。归档仅含源码、文档和本机测试证据，不含账户数据、完整第三方克隆或可执行件。还原此源码归档后，核对源码所需的上游独立检出须另行准备；运行自有应用不依赖该克隆。用 `npm.cmd run test:restore -- <本地源码ZIP文件名>` 在带空格的中文目录独立重建、逐项比较输出、重跑单测并仅在测试资料下启动解压的便携版。只传本项目自建的文件名，不传路径。

## 目录和说明

| 文件 | 作用 |
| --- | --- |
| [06 技术实施](docs/06-implementation.md) | 引擎接口与换底座门槛、数据流、人工接管 |
| [07 使用与维护](docs/07-operations.md) | 使用流程、数据位置、导入、回滚、问题排查 |
| [08 本机 API](docs/08-sdk.md) | CLI、Node SDK、只读 MCP、授权与错误处理 |
| [09 UI 评审](docs/09-ui-review.md) | 参考依据、原生截图、布局与动效量测 |
| [10 验证记录](docs/10-validation.md) | 测试范围、环境和证据边界 |
| [11 后续验收](docs/11-next.md) | 仍缺的能力、依赖、人工验证步骤 |
| [12 Windows 功能差距](docs/12-windows-parity.md) | 官方 Windows 版本、计划外增加项、阻塞与证据 |
| [13 本机集成](docs/13-local-integrations.md) | 加密目录、导入、阅读扩展、离线助手和宿主操作 |
| [14 对照审查](docs/14-reference.md) | 截图、动效、键鼠基准与实机复核方法 |
| [初版规划](README.plan.md) | 历史基线；原先 01–05、计划工作簿、`Open-Ego-Plan.zip` 不作完成证明 |
| [功能清单](reports/features.csv) · [SDK 对账](reports/sdk.csv) · [场景对账](reports/tests.csv) | 保留原始编号，明确已实现、局部和未提供的边界 |

本项目没有对第三方站点进行风控实验，也不包含规避自动化识别、指纹伪装、验证码处理、凭据导出或远程通用调试模块。
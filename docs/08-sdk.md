# 08 · 本机 JS SDK 与 Windows CLI

这是 Open Ego 自有协议 v1，不是对外兼容性承诺。源文件 `packages/sdk/index.cjs`，类型 `packages/sdk/index.d.ts`，逐项差异见 [SDK 对账](../reports/sdk.csv)。

## 合约核验

`npm.cmd run test:sdk` 使用两个隔离的本机客户端、真实 Windows 命名管道和本地站点。[逐项记录](../reports/sdk-contract.json) 对照 79 行：60 个方法实际调用、11 个属性取值、1 处页面句柄、2 个本地拒绝和 5 项没有导出的管理功能。前 72 项含只做限定功能的接口，不是对上游完整签名或字节兼容性的承诺。`npm.cmd run typecheck` 编译使用方示例 [contracts-consumer.ts](../tests/contracts-consumer.ts)，同时确保 10 个越界用法仍然被类型系统拒绝。

`client.taskSpace` 和 `client.takeOverTaskSpace` 分别产生 `OE_LEGACY` 与 `OE_LEGACY_CLAIM` 提示，旧别名仍走相同授权路径。优先用 `createTaskSpace`、`useTaskSpace`、`claimTaskSpace`。本机句柄复用不允许调用方替换操作名称、绕过租约或扩展来源。

## 连接与信任

1. 启动普通桌面应用，在正确资料下面点「设置 → 本机客户端 → 生成配对码」。代码仅一次有效，90 秒失效。不要粘贴进聊天、截图、配置文件或命令历史。演练资料使用独立端点，不与普通客户端通用。
2. 用自己信任的本机程序输入。Windows 命名管道使用随机名字，按消息校验签名、时间和随机数。会话约一小时；创建或认领每个任务另需桌面用户确认来源、资料、能力和期限。默认任务约 30 分钟，最长一小时。确认界面不要接受陌生请求。
3. `.\open-ego.cmd version` 检查协议，`.\open-ego.cmd status` 仅返回该客户端的任务。设置可撤销配对并停止相关活动任务。`.\open-ego.cmd doctor` 不打印凭据。CLI 以当前 Windows 用户权限保存必要的短期句柄，敏感目录为 `%LOCALAPPDATA%\OpenEgo\ipc`。不提供公网端点。

## PowerShell：无明文命令历史配对

```powershell
Set-Location -LiteralPath 'D:\projects\self\open-ego'
$OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$code = Read-Host '输入桌面端一次性配对码' -AsSecureString
$pair = [System.Net.NetworkCredential]::new('', $code)
@{code=$pair.Password; label='Local CLI'} | ConvertTo-Json -Compress | .\open-ego.cmd pair
Remove-Variable code,pair
.\open-ego.cmd status
```

下例仅供自有本机测试站，端口由站点负责人提供。用户在桌面端明确批准后，客户端才收到任务 ID：

```powershell
$address = Read-Host '已授权的本机 HTTP 页面地址'
$uri = [uri]$address
if (!$uri.IsLoopback -or $uri.Scheme -ne 'http') { throw '只使用自建回环测试页' }
$req = @{op='createTaskSpace'; name='本地检查'; allowed=@($uri.GetLeftPart([UriPartial]::Authority)); url=$address; capabilities=@('read')}
$task = $req | ConvertTo-Json -Depth 5 -Compress | .\open-ego.cmd run | ConvertFrom-Json
if (!$task.spaceId) { throw '桌面应用尚未批准任务' }
@{op='batch'; spaceId=$task.spaceId; steps=@(@{op='title'},@{op='snapshot';args=@{limit=60}})} | ConvertTo-Json -Depth 8 -Compress | .\open-ego.cmd run
@{op='finish';spaceId=$task.spaceId;keep=@('p1')} | ConvertTo-Json -Compress | .\open-ego.cmd run
```

CLI 任务一般通过标准输入接收 UTF-8 JSON。`cancel <spaceId>` 停止本客户端任务。成功为 0，一般参数或业务错误为 2，未配对、未授权或应用未运行常见为 3，未知结果为 4。不要把 ID、令牌或表单内容写进公共日志。

## Node：受控任务与交还

在项目根目录运行自己的本机 Node 脚本。把配对码经可信输入控件传给函数，不通过命令行参数传递。

```js
const {connect}=require('./packages/sdk/index.cjs');
async function inspectLocal(code,address){
  const url=new URL(address);
  if(url.protocol!=='http:'||url.hostname!=='127.0.0.1') throw Error('仅供自建回环站点');
  const client=await connect({code,label:'Local reader'});
  const task=await client.createTaskSpace({
    name:'检查本地资料页', allowed:[url.origin], url:url.href,
    capabilities:['read'], ttl:600000, timeout:90000
  });
  const page=task.page('p1');
  let state=await task.status();
  if(!state.ownership.controlled) await task.waitForControl({timeout:90000});
  const view=await page.snapshot({mode:'viewport',limit:100});
  const tables=await page.evaluate('tables');
  await task.finish({keep:[page]});
  return {observed:view.count, truncated:view.truncated, keys:tables.map(t=>t.keys)};
}
```

- `client.profiles()` 和 `listTaskSpaces()` 按配对范围列举。`task.handle()` 可供同一受信客户端以后传给 `client.useTaskSpace(handle)`，其中含秘密令牌。`claimTaskSpace` 和旧别名 `takeOverTaskSpace` 同样需要用户批准，不能认领个人空间。
- `read` 为基础能力。额外的 `navigate`、`interact`、`capture`、`files` 按需请求，不应默认全开。每任务至多 8 个来源，来源格式为协议、主机和可选端口，不含路径。跨资料请求被拒绝。
- 接管后旧代操作失效。`task.handOff()` 可主动停下；等待桌面用户交还才调用 `task.waitForControl()` 获取新代。遇到 `HUMAN_REQUIRED`、`CONTROL_LOST`、`IDENTITY_MISMATCH` 不得自动填登录信息、秘密或验证码。交还后先取新快照核实结果，不能重放上次点击。
- 快照支持 viewport、full 和明确子树，默认 300、至多 1000 项；`omitted`、`truncated`、`limitations` 说明缺失。指定 `page.snapshot({frame:1, mode:'full'})` 仅读第二个已授权文档，须先在当前快照确认索引；换页、移除或无授权时不能用旧引用。`target` 指定子树。语义字段可含标题级别、三态选择、展开、按下、只读和必填；`node-budget` 表示数量限制，不代表页面没有更多内容。文本、表格、链接基于当前网页，不代表已抓取全部数据库。具名提取器只有 `links/tables/text/ready/count/selection`，受限 fetch 仅前三项，不发网络请求。waitForFunction 仅测试 visible、hidden、text、enabled。两个 cdp 入口均显式拒绝。keyboard.paste 仅接收手动给出的文字，不读剪贴板。
- 每次批处理最多 40 个受限页面步骤，按顺序执行，失败即停止，没有跨站事务。事件需先监听再触发。`await page.waitForEvent('download')` 取得的是下载对象而非成功回执；等待完成、检查失败状态，再在本机选择保存位置。`path()` 返回虚拟资源标识。上传用指定任务、页面、来源、租约内的单次文件令牌，最多 10 份、每份 50 MiB，时效两分钟。
- 按页顺序执行，不同页可重叠。若同一文档里同步普通提示阻塞原调用，只确认当前普通信息框；确认/输入提示、验证或高风险选择必须由人处理。已排队的旧代动作会在接管时失效；在途网络请求可能已经到达服务端，不能用取消来推断事务回滚。
- 普通站点未登记正式幂等提交集成，`WRITE_NEEDS_USER` 要求人工接管。仅本机示范服务注册两个受控端点，UI 或 SDK 不能自行为业务站点登记。受控端点必须在服务端去重，不能只依赖客户端请求 ID。
- 需要确认时的 `APPROVAL_REQUIRED` 表示此手势尚未发出。桌面审核通过后才可依据新状态重新解析目标，并只调用一次对应动作。`OUTCOME_UNKNOWN` 或传输中断时，绝不能只换一个请求 ID 重试。先在业务系统只读核对，必要时手动收尾。
- 仅消费本机用户授权的信息。客户端不能调用原始调试协议、宿主权限 API、其他用户空间、凭据读写或管理级网络接口。

## 新增目标与等待语义

- 已有有效 `handle` 时，用 `await client.page(handle,'p2')` 访问对应页面；`await task.pages()` 只列出可见页。已有五页时先检查可复用页面。默认不公开本人页，需在已授权任务上逐页允许只读访问；`await task.userPage(label)` 不是提升权限的入口。
- `await page.waitForLoadState({state:'networkidle',timeout:5000})` 表示有限观察窗内请求达到安静条件，不表示长期推送已结束或业务处理成功。DOM、加载结束和请求安静是三个条件。等待可匹配多项，执行动作需唯一结果或明确可见序号。未提交的导航超时会保留先前文档；再次操作前先观察，不重试原点击。
- `await task.round(async t => t.page('p1').snapshot(), status => { /* 记录非敏感状态 */ })` 即使正文抛错也会尝试报告最新状态。CLI 将业务 JSON 写到标准输出，将 `taskStatus` 行写到标准错误；两路不要合并解析。
- R01–R09：主文档上的 `snapshot`、具名本地提取（表格、文字、链接等）仅在观察器明确报告超时、文档和控制权未变时重新核验一次。显式指定非零子帧不做第二次查找。`fetch` 在这里仅指本地读取，不会发网络请求。持续失败返回 `UNOBSERVABLE`，不伪装成验证。接管使旧代立即失效，出现明确验证则停在原页。
- R10–R11：收到输入请求的隔离页面先检查时间。过期时以 `STALE_ACTION` 拒绝，不触发点击。已经送达的动作只等待同一份回执，结果仍不明则返回 `OUTCOME_UNKNOWN`，不要自动重发或把交还当成重试。见 [观察恢复](../reports/read-recovery.json) 和 [SDK 增量](../reports/sdk-current.json)。

## 外部文字技能模板

`.\open-ego.cmd skill list` 列出候选宿主：codex、claude、cursor、opencode、openclaw、hermes、workbuddy。只有用户明确选择宿主后才可执行 `skill install <host>`；`skill remove <host>` 只删除与模板一致的项目文件。使用前先读 `skills/open-ego/SKILL.md`，离线模板不代表该产品正式支持第三方宿主。已在 Codex、OpenCode 两个实际 CLI 的空白临时资料中检测到技能并验证移除；没有向真实配置安装或发送模型请求。其他宿主的发现、重启、会话、取消与卸载仍需逐一验收，见 [宿主复核](../reports/host-discovery.json)。

## 只读宿主接入：本地 MCP

这条通道只报告版本或汇总计数，不能发命令或读页面。宿主若要执行受控浏览器任务，仍走上面的本机 SDK / CLI、桌面配对与逐任务授权。**不要把浏览器目录、会话令牌、配对码或本机管道地址填入 MCP 配置。** 本次没有改动任何日常宿主配置。

### 管理员可选的接入方式

需受信任且已编译的本项目源码、Windows x64 与 Node 22.13+。单独解压的便携 EXE 不包含该开发工具。先用 `Get-Command node.exe | Select-Object -ExpandProperty Source` 检查本机 Node 的可信绝对路径。下方只展示对应配置的一小段，示例路径需按实际位置替换；只在组织批准的空白测试配置中合并，不覆盖已有设置。不要加入网络代理或个人账号的环境变量。删除自己刚添加的小节、重启测试宿主，即可移除。

**Codex TOML 片段：**

```toml
[mcp_servers.open_ego_readonly]
command = 'C:\Program Files\nodejs\node.exe'
args = ['D:\projects\self\open-ego\tools\host-readonly.cjs']
enabled = true
startup_timeout_sec = 18
```

**OpenCode JSON 片段：**

```json
{
  "mcp": {
    "open_ego_readonly": {
      "type": "local",
      "command": [
        "C:/Program Files/nodejs/node.exe",
        "D:/projects/self/open-ego/tools/host-readonly.cjs"
      ],
      "enabled": true,
      "timeout": 18000
    }
  }
}
```

标准输入输出采用逐行 JSON-RPC，单帧上限 65,536 字节。先初始化并发送已就绪通知，再查工具清单。版本协商支持 2025-11-25、2025-06-18、2025-03-26 与 2024-11-05 的这组有限消息。服务不监听 TCP，不读取任意路径，不执行宿主传来的脚本。

| 入口 | 启动条件 | 返回值与权限 |
| --- | --- | --- |
| `open_ego_runtime` | 默认，仅需可信源码与匹配的编译输出 | 无参数；校验本地清单后返回版本、摘要前十位、SDK 版本和只读标记。不连接日常浏览器。 |
| `open_ego_task_summary` | 操作人另行同意，手动配对普通模式 CLI 后，在上面脚本路径之后追加一个独立启动参数 `--paired-summary` | 无参数；固定调用 CLI 的 `status`，仅返回已配对客户端的任务总数和按状态分组个数。未配对、过期、撤权或应用未启动均拒绝。没有任务 ID、页面、URL、资料名、令牌和原始错误。 |

版本和计数本身也可能成为宿主上下文，由宿主发往其模型提供方。在没有批准的数据边界下不要启用计数。停用时先删除启动参数并重启宿主，再在浏览器「本机客户端」撤销不再需要的配对；现有任务会失去授权。不要反复配对来绕过拒绝。

### 已测到哪一步

- [宿主发现](../reports/host-discovery.json)：两种已安装 CLI 均在空白测试配置中发现并移除文字技能。模板目录、MCP 服务和真正的浏览器任务是三条不同路径。
- [协议发现](../reports/host-protocol.json)：Codex 的本地 app-server 查询和 OpenCode 的本地 MCP 列表命令各自与本服务握手并请求 `tools/list`。第 16 步的发现检查本身不调用工具，也不提交提示或接入模型。
- [独立客户端到应用](../reports/host-application.json)：用另一个 Node 进程启动服务，经真实 CLI、Windows 本机管道、任务代理和隔离的 Chromium 页面，核对空、执行、等待、人工、取消五次计数。桌面批准只在夹具里允许固定回环页面的只读请求。另测未知方法、大消息、参数越界、其他客户端与个人页不可见、撤权拒绝、状态读取不修改页面。**不是第三方宿主驱动正式 EXE 或真实业务任务的记录。**

- [Codex 直接只读调用](../reports/host-codex-6708b9bbeb.json)：在第 16 步之外，使用已经安装的 Codex CLI 0.177.4 的本机 app-server。两次均创建独立的临时空配置和只读临时上下文，结束时解除订阅；没有向现有助手会话追加任何内容。通过 `mcpServer/tool/call` 请求实际服务，默认目录只列版本工具，启用配对汇总的目录另列计数工具。两次均返回版本 0.2.0、修订 6708b9bbeb、SDK 1。计数工具真实调用 7 次，未配对和撤销后各拒绝 1 次，另 5 次依次得到空、运行、等待、人工和已停止。该工具不能读取个人页、其他客户端任务或网页内容。每次都核对活动页、任务状态、代次和操作记录没有被查询改变。
- 这组任务由本机夹具与常规 CLI 发起，只允许固定演练源的只读请求；状态变化也由测试驱动。**Codex 实际调用了工具，但没有模型规划或执行。** 提供方设置为仅拒绝的本机回环监听，收到 0 次请求；模型回合数为 0。OpenCode CLI 1.18.31 的本机 `mcp --help` 列出管理、清单和认证排查，没有显示无模型的直接工具执行子命令。本次只核对其清单，不据此推论其他 API 不支持。
- 原样核对结果用 `node tools/host-codex.cjs --verify`，不连接宿主。在具备相同路径和 CLI 公共协议的隔离 QA 环境，`node tests/runtime.cjs tools/host-codex.cjs --preview` 从头运行但不写交付报告；全新副本用 `--build` 代替 `--preview` 才生成原件，拒绝覆盖。若未来本机协议或授权条件发生变化，停止并按新条件复核，不在日常资料中试错。

参考：[MCP 生命周期](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle)、[stdio 传输](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)、[工具协议](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)、[Codex app-server](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md)、[OpenCode MCP](https://opencode.ai/docs/mcp-servers/)。

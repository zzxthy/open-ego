<p align="center">
  <img src="./assets/brand/readme-banner.png" alt="Open Ego — 面向人与本地授权 AI Agent 的协作浏览器工作空间" width="100%" />
</p>

<p align="center">
  <a href="./README.md">English</a> · <strong>简体中文</strong>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-2A5BC8.svg" alt="License: Apache-2.0" /></a>
  <a href="./package.json"><img src="https://img.shields.io/badge/Node.js-%3E%3D22.13-339933.svg" alt="Node.js >= 22.13" /></a>
  <a href="./docs/security-model.md"><img src="https://img.shields.io/badge/Platform-Windows%20x64-0078D6.svg" alt="Platform: Windows x64" /></a>
  <a href="./docs/mcp-and-sdk.md"><img src="https://img.shields.io/badge/MCP%20Tools-72-122B30.svg" alt="MCP Tools: 72" /></a>
  <a href="./engines/camoucat/runtime-lock.json"><img src="https://img.shields.io/badge/Camoucat-v159.0--beta.52-6E56CF.svg" alt="Camoucat v159.0-beta.52" /></a>
</p>

<p align="center">
  一个本地、Windows 优先的<strong>人机协作浏览器工作空间</strong>：资料彻底隔离、任务逐次授权、原生 Win32 输入遮罩与实时虚拟光标，并提供 72 个结构化 MCP 工具。
</p>

---

## 项目简介

大多数浏览器自动化方案直接把原始调试端口挂到你日常使用的浏览器上，Cookie、登录态、误点击和未审核的文件上传混在一起。

**Open Ego** 走相反的路线。它基于 [Camoucat](https://github.com/daijro/camoucat)（Firefox/Gecko 衍生内核），将你的**个人空间**与一次性、需显式授权的 Agent **任务空间**彻底分开。任务执行期间，窗口上会显示半透明 Win32 遮罩与平滑实时 **Agent 虚拟光标及动作标签**；遇登录、2FA、人机验证或需要人工复核时，随时一键接管或交还。

---

## 演示预览

<p align="center">
  <img src="./docs/assets/open-ego-demo.gif" alt="Open Ego 演示：本机配对、逐任务授权、隔离窗口实时虚拟光标操作与一键人工接管" width="92%" />
  <br />
  <sub><em>12 秒实录演示（基于内置本地合成站点）：本机配对 → 逐任务授权 → 隔离窗口与实时虚拟光标执行 → 一键人工接管。</em></sub>
</p>

---

## 核心特性

- **个人空间与任务空间彻底隔离** — 每个个人空间拥有独立的浏览器资料目录、Cookie、存储与可选代理。Agent 任务默认使用一次性临时资料（或经审批的独立 `taskProfile`），绝不自动复制个人空间登录态。
- **逐任务显式授权与 Win32 遮罩** — 本地 Agent 通过 90 秒一次性配对码完成配对，每次创建任务都需本人确认 `allowed` 来源、`capabilities`、TTL、可选 `resources` / `adapters` 与代理。运行期间 Win32 遮罩锁定该窗口的物理输入并渲染穿透式虚拟光标 HUD，随时可点击「**接管**」或由 Agent 调用 `open_ego_handOff` 交接。
- **收敛、可审计的安全能力面** — 不开放原始 CDP、不支持任意页面 JS 注入、不提供个人凭据导出，也不提供验证码/风控绕过能力。密码、OTP 与验证码页面始终拒绝截图和预览；文件上传经系统原生文件框由本人点选并走浏览器原生 `setInputFiles`。
- **72 工具异步 MCP 服务与有状态 CLI** — 支持并发 stdio 调度、`notifications/cancelled` 取消传播、`AbortSignal`、完整 MCP Tool Annotations、内联 `{popups, dialog}` 动作回执、单站 Cookie/存储/权限控制，以及走已配对 IPC 的 `open-ego session` 本地编排 CLI。
- **每空间独立代理与 SSRF 防护** — 按空间配置 HTTP/SOCKS5 代理，绝不修改 Windows 系统全局代理。永久拦截云元数据（`169.254.0.0/16`）、链路本地（`fe80::/10`）与未指定地址；Agent 发起的私网/环回代理默认被拒绝（`PROXY_PRIVATE_DENIED`）。
- **系统托盘常驻、预热引擎与只读导入** — 收起到托盘保留全部标签与状态；可选内存感知预热引擎加速任务启动；支持只读导入 Chromium / Firefox 书签，不读取 Cookie 或密码。

---

## 方案对比

| 能力维度 | 常见原始 CDP / 无头脚本 | Open Ego |
| --- | --- | --- |
| 浏览器资料隔离 | 常共用日常资料或重启丢登录态 | 个人空间独立持久 + 任务空间隔离/按需持久 |
| 来源与权限授权 | 调试端口可访问所有标签与站点 | 逐任务显式审批（`allowed`、`capabilities`、TTL） |
| 人工接管与登录/验证交接 | 需手工调试或写脆弱绕过逻辑 | 一键 Win32「**接管** / **交还**」状态栏 |
| 操作过程透明性 | 后台静默或无提示瞬移点击 | 非置顶穿透式 Agent 虚拟光标与动作标签 |
| 上传与敏感页面防护 | 字节暴露给网页 JS / 盲目截图 | 原生文件选择器 + 登录/OTP/验证页自动禁截 |
| 本机 IPC 安全 | 无鉴权 `localhost` 调试端口 | 90 秒一次性配对、DPAPI 加密凭据、命名管道 ACL |

---

## 架构概览

```mermaid
flowchart LR
  Agent["MCP 客户端 / CLI / Node SDK"] -->|已配对 IPC + DPAPI| Broker["Broker 与策略引擎"]
  Panel["中英双语控制面板"] -->|一次性引导票据 + HttpOnly Cookie| Host["本地 Host 服务"]
  Host --> Broker
  Broker --> Engine["Camoucat 引擎 (Gecko / Playwright 1.62)"]
  Engine --> Shield["Win32 遮罩、托盘与虚拟光标 HUD"]
```

- `packages/` 与 `apps/` 严禁直接依赖浏览器引擎底层实现，由 `npm run check:boundaries` 强制校验。
- 所有浏览器运行时封装在 `engines/camoucat/`，位于 `packages/engine-api/` 抽象接口之后。
- 完整设计见 [docs/architecture.md](./docs/architecture.md)。

---

## 快速开始（Windows x64）

### 前置要求
- Windows 10 / 11 (x64)
- **Node.js `>= 22.13.0`**
- 系统自带 `System32\curl.exe` 与 `System32\tar.exe`（bsdtar）
- **.NET SDK**（推荐，确定性编译）或系统内置 `.NET Framework 4.x`（`csc.exe`）
- 约 5 GiB 可用磁盘空间（用于缓存锁定版本的浏览器运行时）

> **运行时版本说明**：当前在 [`engines/camoucat/runtime-lock.json`](./engines/camoucat/runtime-lock.json) 中锁定上游预发布版 **Camoucat `v159.0-beta.52`** 与 `playwright-core@1.62.0`。下载归档与关键二进制在引导及启动阶段均执行严格哈希校验。

### 从源码运行

```powershell
git clone https://github.com/zzxthy/open-ego.git
cd open-ego
npm ci
npm run bootstrap   # 下载并校验 Camoucat v159.0-beta.52 + playwright-core 1.62.0
npm run doctor      # 检查运行时、原生助手与环境健康度
npm start           # 启动 Open Ego（个人空间 + 控制面板）
```

- **`OpenEgo.cmd`** — 打开个人空间（`--tray` 仅常驻系统托盘）。
- **`OpenEgo-Demo.cmd`**（或 `npm run demo`） — 启动内置本地合成站点，安全体验任务授权、Win32 遮罩与人工接管。
- **便携发行包** — 已打包 `node.exe`、经校验的浏览器运行时、Win32 助手与全部合规声明，解压后直接运行 `OpenEgo.cmd`。

---

## 本机配对、Session CLI 与 MCP 接入

### 1. 本机配对
启动 Open Ego，在面板打开「**本机客户端 → 生成配对码**」，并在本机终端交互输入（切勿将配对码粘贴到聊天窗口或配置文件）：

```powershell
@{code=(Read-Host '本机配对码'); label='Open Ego MCP'} | ConvertTo-Json -Compress | .\open-ego.cmd pair
.\open-ego.cmd status
```

本机客户端凭据默认使用 **Windows DPAPI**（`CurrentUser` 作用域）加密保存于 `%LOCALAPPDATA%\OpenEgoCamoucat\ipc\client.json`（可通过 `OPEN_EGO_HOME` 覆盖目录）。

### 2. 配置 MCP 服务（72 个工具）
在 Claude Desktop、Cursor、Codex 等支持 stdio 的 MCP 客户端中加入以下配置（替换 `<PATH_TO_OPEN_EGO>`）：

```json
{
  "mcpServers": {
    "open-ego": {
      "command": "node",
      "args": ["<PATH_TO_OPEN_EGO>/tools/host-browser.cjs"]
    }
  }
}
```

完整 72 工具列表、Annotations 与 Node SDK 参考见 [docs/mcp-and-sdk.md](./docs/mcp-and-sdk.md)。

### 3. 有状态 CLI 会话（可选）
通过已配对 IPC 执行多步本地编排脚本，无需开放原始调试端口：

```powershell
.\open-ego.cmd session --id=work -e "const api = await connect(); return await api.listTaskSpaces();"
.\open-ego.cmd session list
.\open-ego.cmd session stop --id=work
```

### 4. 每空间独立代理
支持 `192.0.2.10:8080`、`http://proxy.example:8080` 或 `socks5://192.0.2.20:1080`（拒绝携带账号密码的代理 URL）：
- 永久禁止云元数据（`169.254.0.0/16`）、未指定地址（`0.0.0.0`、`[::]`）和链路本地地址（`fe80::/10`）。
- Agent 发起的 `createTaskSpace` 默认禁止私网/环回代理（`PROXY_PRIVATE_DENIED`）；用户可在面板 UI 手动填写本机代理客户端（如 `127.0.0.1:7890`）。
- 绝不修改 Windows 系统全局代理。

---

## 开发、测试与打包

```powershell
npm run verify:pr        # 边界检查 + Biome Lint + TS 契约校验 + 原生编译 + 92 项单元/安全/MCP 测试
npm run test:coverage    # 带 V8 覆盖率统计的单元测试
npm run e2e              # 真实 Camoucat + Win32 遮罩 + MCP 端到端验收
npm run test:parity      # 运行时隔离、单站清理、Firefox 导入与 session CLI 端到端测试
npm run test:regression  # 表单提交、弹窗、取消、资源回收与双窗口遮罩回归
npm run test:panel       # 面板切换、概览与原生缩略图端到端测试
npm run test:tray        # 托盘常驻、预热引擎与窗口显隐测试
npm run test:proxy       # 每空间 HTTP/SOCKS5 独立代理隔离测试
npm run package:win      # 生成经校验的便携目录 + ZIP + SHA-256 + CycloneDX SBOM
npm run verify:win       # 重新核验便携包完整性与实时冒烟
```

Linux/macOS 贡献者可运行静态检查与单元测试（`npm run check:boundaries`、`npm run lint`、`npm run format:check`、`npm run typecheck`、`npm test`）。完整原生运行时、Win32 遮罩与打包目标平台为 **Windows x64**。

---

## 明确非目标（Non-Goals）

Open Ego 明确**不提供**：
- 原始 CDP WebSocket 转发或任意页面上下文 JS 注入
- 个人浏览器密码、Cookie 或登录态导出/共享
- 自动化验证码、反爬或 MFA 绕过
- 系统全局代理劫持或隐藏式后台抓取

---

## 文档导航

| 文档 | 说明 |
| --- | --- |
| [docs/architecture.md](./docs/architecture.md) | 系统架构、模块边界与数据流 |
| [docs/security-model.md](./docs/security-model.md) | 威胁模型、授权边界与 SSRF 防护 |
| [docs/mcp-and-sdk.md](./docs/mcp-and-sdk.md) | 72 个 MCP 工具目录与 Node SDK 参考 |
| [docs/troubleshooting.md](./docs/troubleshooting.md) | 环境诊断（`npm run doctor`）与常见排障 |
| [docs/release-and-packaging.md](./docs/release-and-packaging.md) | 打包、签名、SBOM、WinGet/Scoop 与合规清单 |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | 开发环境、规范与 PR 清单 |
| [SECURITY.md](./SECURITY.md) | 私密安全漏洞上报流程 |
| [CHANGELOG.md](./CHANGELOG.md) | 版本变更记录 |

---

## 开源许可与第三方声明

- Open Ego 自有源码采用 **[Apache License, Version 2.0](./LICENSE)** 许可（见 [NOTICE](./NOTICE)）。
- 便携发行包随附的第三方运行时组件遵循各自原始许可：
  - **Camoucat / Mozilla Firefox (Gecko)**（`v159.0-beta.52`，`MPL-2.0`）— 许可全文见 [`licenses/MPL-2.0.txt`](./licenses/MPL-2.0.txt)，本地品牌字符串修改与源码获取声明见 [`licenses/MPL-2.0-NOTICE.md`](./licenses/MPL-2.0-NOTICE.md)（补丁脚本源码：[`engines/camoucat/branding.cjs`](./engines/camoucat/branding.cjs)）
  - **uBlock Origin**（`runtime/addons/UBO`，`GPL-3.0`）— 见 [`licenses/GPL-3.0-NOTICE.md`](./licenses/GPL-3.0-NOTICE.md)
  - **Gecko `lgpllibs.dll`**（`LGPL`）、**Playwright Core `1.62.0`**（`Apache-2.0`）、**Node.js**（`MIT`）及 Microsoft 运行库 — 完整声明见 [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md)
- Open Ego 是独立开源项目，与 Ego Lite、CloakBrowser 不存在隶属或担保关系。

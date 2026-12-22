<p align="center">
  <img src="./assets/brand/readme-banner.png" alt="Open Ego — 面向人与本地授权 Agent 的协作浏览器工作空间" width="100%" />
</p>

<p align="center">
  <a href="./README.md">English</a> · <strong>简体中文</strong>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-2A5BC8.svg" alt="License: Apache-2.0" /></a>
  <a href="./package.json"><img src="https://img.shields.io/badge/Node.js-%3E%3D22.13-339933.svg" alt="Node.js >= 22.13" /></a>
  <a href="./docs/security-model.md"><img src="https://img.shields.io/badge/Platform-Windows%20x64-0078D6.svg" alt="Platform: Windows x64" /></a>
  <a href="./docs/mcp-and-sdk.md"><img src="https://img.shields.io/badge/MCP%20Tools-72-122B30.svg" alt="MCP Tools: 72" /></a>
</p>

# Open Ego

**Open Ego** 是一个开源、Windows 优先的**人机协作网页工作空间**，面向个人日常浏览与经显式授权的本地 AI Agent。

它基于原生多窗口浏览器（[Camoucat](https://github.com/daijro/camoucat)，Firefox/Gecko 衍生版本），结合独立隔离的 Agent 任务空间、Win32 任务遮罩与交接控制条（含平滑实时 Agent 虚拟光标与动作标签）、每空间独立网络代理、Windows DPAPI 本地加密配对、有状态 `open-ego session` 本地编排 CLI，以及提供 72 个结构化工具的本地 **MCP（Model Context Protocol）** stdio 服务。

---

## 核心特性

- **个人空间与任务空间彻底隔离**：每个个人空间拥有独立的浏览器资料目录、Cookie、本地存储与可选 HTTP/SOCKS5 代理；每个 Agent 任务使用一次性临时资料，绝不自动复制个人空间登录态。
- **显式授权与 Win32 实时遮罩交接**：本地 Agent 需通过 90 秒一次性配对码配对，并在每次创建任务时由本人确认精确的 `allowed` 来源、能力权限（`capabilities`）、有效期和代理。任务运行期间，蓝色 Win32 遮罩禁用该窗口鼠标键盘输入，随时可点「接管」或由 Agent 调用 `open_ego_handOff` 交接给人操作。
- **收敛、可审计的安全能力面**：不开放原始 CDP、不支持任意页面脚本注入、不提供个人凭据导出与自动化绕过验证码/风控的能力。密码/OTP/验证码页面拒绝截图；文件上传经原生系统文件框由本人点选并走浏览器原生 `setInputFiles`，本地文件字节不经过网页 JS。
- **系统托盘常驻与内存自适应预热**：个人窗口收起到托盘可保留全部标签页与状态；后台空闲时可按物理内存与可提交内存阈值自动预热一个无页面任务引擎加速启动。

---

## 快速开始（Windows x64）

### 源码运行前置要求
- Windows 10 / 11 (x64)
- **Node.js `>= 22.13.0`**
- 系统自带 `System32\curl.exe`、`System32\tar.exe`（bsdtar）及 `.NET SDK`（或内置 `.NET Framework 4.x`）
- 约 5 GiB 可用磁盘空间

```powershell
npm ci
npm run bootstrap
npm run doctor
npm start
```

- 双击 `OpenEgo.cmd` 进入个人空间（`OpenEgo.cmd --tray` 或 `npm run tray` 仅托盘常驻）。
- 双击 `OpenEgo-Demo.cmd`（或 `npm run demo`）使用本地合成站点体验任务执行与人工接管。
- 便携发行包已包含 `node.exe`、浏览器运行时、Win32 助手与完整第三方许可文件，解压后直接运行 `OpenEgo.cmd`。

---

## 本机配对与 MCP 接入

1. 启动 Open Ego，在首页打开「**本机客户端 → 生成配对码**」。
2. 在本机终端交互输入一次性配对码（切勿把配对码或凭据贴进聊天记录或配置文件）：

```powershell
@{code=(Read-Host '本机配对码'); label='Open Ego MCP'} | ConvertTo-Json -Compress | .\open-ego.cmd pair
.\open-ego.cmd status
```

本机客户端凭据默认使用 **Windows DPAPI**（`CurrentUser` 作用域）加密保存在 `%LOCALAPPDATA%\OpenEgoCamoucat\ipc\client.json`（可通过 `OPEN_EGO_HOME` 自定义目录）。

3. 在支持 stdio 的 MCP 客户端中添加配置（将 `<PATH_TO_OPEN_EGO>` 替换为你的本机目录）：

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

MCP 服务端支持并发请求（无 Head-of-Line 阻塞）、`notifications/cancelled` 取消传播、全量 MCP Tool Annotations、内联 `{popups, dialog}` 动作回执、单站 Cookie/存储/权限控制以及 72 个结构化工具。详细 API 说明见 [docs/mcp-and-sdk.md](./docs/mcp-and-sdk.md)。

---

## 每空间独立代理

- 支持 `192.0.2.10:8080`、`http://proxy.example:8080` 或 `socks5://192.0.2.20:1080`，不接受账号密码、路径或查询参数。
- **SSRF 防护**：永久拒绝云元数据（`169.254.0.0/16`）、未指定地址（`0.0.0.0`、`[::]`）和链路本地地址（`fe80::/10`）。Agent 发起 `createTaskSpace` 时默认禁止私网/环回代理（`PROXY_PRIVATE_DENIED`）；用户在面板中可手动为个人空间或审批中的任务填写本机代理客户端地址（如 `127.0.0.1:7890`）。
- 绝不修改 Windows 系统全局代理。

---

## 开发、测试与打包

```powershell
npm run verify:pr        # 边界检查 + Biome Lint + TS 契约校验 + 编译 + 73 项单元/安全/MCP 测试
npm run test:coverage    # 带 V8 覆盖率统计的单元测试
npm run e2e              # 真实 Camoucat + Win32 遮罩 + MCP 端到端验收
npm run test:regression  # 表单提交、弹窗、取消、资源回收与双窗口遮罩回归
npm run test:panel       # 面板切换、概览与原生缩略图端到端测试
npm run test:tray        # 托盘常驻、预热引擎与窗口显隐测试
npm run test:proxy       # 每空间 HTTP/SOCKS5 独立代理隔离测试
npm run package:win      # 生成经校验的便携目录 + ZIP + SHA-256 + CycloneDX SBOM
npm run verify:win       # 重新核验便携包完整性与实时冒烟
```

---

## 文档导航

- [系统架构与模块边界](./docs/architecture.md)
- [安全模型与威胁边界](./docs/security-model.md)
- [MCP 72 工具与 Node SDK 参考](./docs/mcp-and-sdk.md)
- [排障指南与诊断工具](./docs/troubleshooting.md)
- [发版、打包与开源合规清单](./docs/release-and-packaging.md)
- [贡献指南](./CONTRIBUTING.md) · [安全响应策略](./SECURITY.md) · [更新日志](./CHANGELOG.md)

---

## 开源许可与第三方声明

- Open Ego 自有源码采用 **[Apache License, Version 2.0](./LICENSE)** 许可（见 [NOTICE](./NOTICE)）。
- 便携发行包随附第三方运行时组件，均遵循各自原始开源许可：包括 **Camoucat / Mozilla Firefox**（`MPL-2.0`，本地品牌字符串替换源码见 `engines/camoucat/branding.cjs`）、**uBlock Origin**（`runtime/addons/UBO`，`GPL-3.0`）、**Gecko `lgpllibs.dll`**（`LGPL`）、**Playwright Core**（`Apache-2.0`）与 **Node.js**（`MIT`）。完整声明、许可文本及源码获取说明见 [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md) 与 [`licenses/`](./licenses/)。
- Open Ego 是独立开源项目，与 Ego Lite、CloakBrowser 不存在隶属或担保关系。

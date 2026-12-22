<p align="center">
  <img src="./assets/brand/readme-banner.png" alt="Open Ego — Consented Web Workspace for Humans & Local AI Agents" width="100%" />
</p>

<p align="center">
  <strong>English</strong> · <a href="./README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-2A5BC8.svg" alt="License: Apache-2.0" /></a>
  <a href="./package.json"><img src="https://img.shields.io/badge/Node.js-%3E%3D22.13-339933.svg" alt="Node.js >= 22.13" /></a>
  <a href="./docs/security-model.md"><img src="https://img.shields.io/badge/Platform-Windows%20x64-0078D6.svg" alt="Platform: Windows x64" /></a>
  <a href="./docs/mcp-and-sdk.md"><img src="https://img.shields.io/badge/MCP%20Tools-72-122B30.svg" alt="MCP Tools: 72" /></a>
  <a href="./engines/camoucat/runtime-lock.json"><img src="https://img.shields.io/badge/Camoucat-v159.0--beta.52-6E56CF.svg" alt="Camoucat v159.0-beta.52" /></a>
</p>

<p align="center">
  A local, Windows-first browser workspace where <strong>humans and AI agents share real workflows</strong> — with isolated profiles, explicit per-task consent, a Win32 input shield, and a 72-tool MCP server.
</p>

---

## Overview

Most browser automation tools hand an agent a raw debugging port attached to your everyday browser — mixing cookies, credentials, accidental clicks, and unreviewed uploads.

**Open Ego** takes the opposite approach. Built on [Camoucat](https://github.com/daijro/camoucat) (a Firefox/Gecko derivative), it separates your personal browsing from disposable, explicitly approved agent **Task Spaces**. Every task shows a live translucent Win32 shield with an animated virtual Agent cursor and action label, and lets you take back control with one click whenever login, MFA, CAPTCHA, or human review is needed.

---

## Demo

<p align="center">
  <img src="./docs/assets/open-ego-demo.gif" alt="Open Ego walkthrough: local pairing, per-task approval, isolated task execution with Agent cursor HUD, and one-click human handoff" width="92%" />
  <br />
  <sub><em>12 s walkthrough using the built-in synthetic demo site: local pairing → per-task approval → isolated task execution with live Agent cursor HUD → one-click human handoff.</em></sub>
</p>

---

## Highlights

- **Strict Profile Isolation** — Each personal space keeps its own browser profile, cookies, storage, and optional proxy. Agent task spaces run in disposable temporary profiles (or explicitly approved `taskProfile` slugs) and never copy credentials from personal spaces.
- **Explicit Consent & Win32 Shield** — Agents pair with 90-second one-time codes and request approval per task (`allowed` origins, `capabilities`, TTL, optional `resources` / `adapters`, and proxy). While an agent acts, a native Win32 overlay locks physical input on the task window and renders a smooth click-through **Agent Cursor HUD** until you click **Take Over** (or the agent calls `open_ego_handOff`).
- **Narrow, Auditable Automation Surface** — No raw CDP relay, no arbitrary page JavaScript execution, no personal credential export, and no CAPTCHA/MFA bypasses. Visible password, OTP, and CAPTCHA pages are always blocked from screenshots and previews; file uploads go through the native OS picker and browser-native `setInputFiles`.
- **72-Tool Async MCP Server & Stateful CLI** — Concurrent stdio MCP dispatch with `notifications/cancelled`, `AbortSignal`, full MCP Tool Annotations, inline `{popups, dialog}` receipts, single-origin cookie/storage/permission controls, and a persistent `open-ego session` CLI over paired IPC.
- **Per-Space Proxies with SSRF Guards** — Configure HTTP or SOCKS5 proxies per space without touching Windows system proxy settings. Cloud metadata (`169.254.0.0/16`), link-local (`fe80::/10`), and unspecified addresses are always blocked; agent-submitted private/loopback proxies are rejected by default.
- **Tray Residency, Standby Warm-Up & Safe Import** — Minimizing personal windows keeps tabs alive in the system tray. An optional memory-aware standby browser accelerates task startup, and read-only Chromium/Firefox bookmark import reads bookmarks without touching cookies or passwords.

---

## How It Compares

| Capability | Typical Raw CDP / Headless Scripts | Open Ego |
| --- | --- | --- |
| Profile separation | Often shares user profile or loses login state | Isolated personal spaces + disposable/scoped task spaces |
| User approval per origin & scope | Full origin/tab access via debug port | Explicit per-task approval (`allowed`, `capabilities`, TTL) |
| Live takeover & MFA/CAPTCHA handoff | Manual debugging or fragile workarounds | One-click Win32 **Take Over** / **Resume** bar |
| Visual transparency | Hidden window or unlabelled mouse jumps | Non-topmost click-through Agent Cursor HUD with action pill |
| File uploads & sensitive pages | Byte exposure / blind screenshots | Native OS picker + automatic screenshot block on auth/OTP pages |
| Local IPC security | Unauthenticated `localhost` debug port | 90 s one-time pairing, DPAPI-encrypted creds, Named Pipe ACL |

---

## Architecture at a Glance

```mermaid
flowchart LR
  Agent["MCP Client / CLI / Node SDK"] -->|Paired IPC / DPAPI| Broker["Broker & Policy Engine"]
  Panel["Bilingual Panel UI"] -->|Bootstrap Ticket + HttpOnly Cookie| Host["Local Host Server"]
  Host --> Broker
  Broker --> Engine["Camoucat Engine (Gecko / Playwright 1.62)"]
  Engine --> Shield["Win32 Shield, Tray & Agent Cursor HUD"]
```

- `packages/` & `apps/` never import browser engine internals directly — enforced by `npm run check:boundaries`.
- All browser runtime specifics live under `engines/camoucat/` behind `packages/engine-api/`.
- See [docs/architecture.md](./docs/architecture.md) for the full design.

---

## Quick Start (Windows x64)

### Prerequisites
- Windows 10 or 11 (x64)
- **Node.js `>= 22.13.0`**
- Built-in Windows `System32\curl.exe` and `System32\tar.exe` (bsdtar)
- **.NET SDK** (recommended, deterministic builds) or built-in `.NET Framework 4.x` (`csc.exe`)
- ~5 GiB free disk space for the pinned browser runtime cache

> **Note on runtime pin:** Open Ego currently pins **Camoucat `v159.0-beta.52`** (an upstream prerelease) and `playwright-core@1.62.0` in [`engines/camoucat/runtime-lock.json`](./engines/camoucat/runtime-lock.json). All downloads and binaries are verified against pinned cryptographic hashes during bootstrap and startup.

### Run from Source

```powershell
git clone https://github.com/zzxthy/open-ego.git
cd open-ego
npm ci
npm run bootstrap   # downloads and verifies Camoucat v159.0-beta.52 + playwright-core 1.62.0
npm run doctor      # checks runtime, helper, and environment health
npm start           # launches Open Ego (personal workspace + panel)
```

- **`OpenEgo.cmd`** — Opens your personal workspace (`--tray` starts resident in the system tray).
- **`OpenEgo-Demo.cmd`** (or `npm run demo`) — Runs a built-in synthetic site to try task approval, the Win32 shield, and handoff safely.
- **Portable releases** — Bundle `node.exe`, the verified browser runtime, the Win32 helper, and all compliance notices. Extract and run `OpenEgo.cmd` directly.

---

## Pairing, Session CLI & MCP Setup

### 1. Pair a Local Client
Start Open Ego and click **Local Clients → Generate Pairing Code** in the panel. Pair interactively in your local terminal (never paste pairing codes into chat or config files):

```powershell
@{code=(Read-Host 'Local pairing code'); label='My MCP Host'} | ConvertTo-Json -Compress | .\open-ego.cmd pair
.\open-ego.cmd status
```

Client credentials are encrypted at rest with **Windows DPAPI** (`CurrentUser` scope) at `%LOCALAPPDATA%\OpenEgoCamoucat\ipc\client.json` (override via `OPEN_EGO_HOME`).

### 2. Register the MCP Server (72 Tools)
Add Open Ego to any stdio-capable MCP host (Claude Desktop, Cursor, Codex, etc.), replacing `<PATH_TO_OPEN_EGO>`:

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

Full tool list, annotations, and Node SDK reference: [docs/mcp-and-sdk.md](./docs/mcp-and-sdk.md).

### 3. Stateful CLI Session (Optional)
Run multi-step local scripts over paired IPC without exposing raw debugging ports:

```powershell
.\open-ego.cmd session --id=work -e "const api = await connect(); return await api.listTaskSpaces();"
.\open-ego.cmd session list
.\open-ego.cmd session stop --id=work
```

### 4. Per-Space Proxies
Assign an optional proxy per personal space or task (`192.0.2.10:8080`, `http://proxy.example:8080`, or `socks5://192.0.2.20:1080`; embedded credentials are rejected):
- Cloud metadata (`169.254.0.0/16`), unspecified (`0.0.0.0`, `[::]`), and link-local (`fe80::/10`) proxies are always denied.
- Agent-initiated `createTaskSpace` requests reject private/loopback proxies by default (`PROXY_PRIVATE_DENIED`). Humans can explicitly enter local proxy clients (e.g., `127.0.0.1:7890`) in the panel UI.
- Windows system-wide proxy settings are never modified.

---

## Development & Verification

```powershell
npm run verify:pr        # boundaries + Biome lint + TypeScript contracts + native build + 92 unit/security/MCP tests
npm run test:coverage    # unit tests with V8 coverage
npm run e2e              # real Camoucat + Win32 Shield + MCP end-to-end suite
npm run test:parity      # runtime isolation, origin controls, Firefox import & session CLI E2E
npm run test:regression  # form submissions, popups, cancellation, dual-window shield
npm run test:panel       # panel UI, switching, and native previews
npm run test:tray        # resident tray, standby warm engine, HWND hiding/restoration
npm run test:proxy       # per-space HTTP/SOCKS5 proxy isolation
npm run package:win      # build verified portable bundle + ZIP + SHA-256 + CycloneDX SBOM
npm run verify:win       # re-verify packaged release integrity and run live smoke checks
```

Linux/macOS contributors can run static checks and unit tests (`npm run check:boundaries`, `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`). Full native runtime, Win32 Shield, and packaging target **Windows x64**.

---

## Explicit Non-Goals

Open Ego intentionally does **not** include:
- Raw CDP WebSocket relays or arbitrary page-world JavaScript evaluation
- Export or sharing of personal browser passwords, cookies, or sessions
- Automated CAPTCHA, anti-bot, or MFA bypasses
- System-wide proxy hijacking or hidden background scraping

---

## Documentation

| Document | Description |
| --- | --- |
| [docs/architecture.md](./docs/architecture.md) | System architecture, module boundaries & data flow |
| [docs/security-model.md](./docs/security-model.md) | Threat model, consent guarantees & SSRF guards |
| [docs/mcp-and-sdk.md](./docs/mcp-and-sdk.md) | Complete 72-tool MCP catalog & Node SDK API |
| [docs/troubleshooting.md](./docs/troubleshooting.md) | Diagnostics (`npm run doctor`) & common issues |
| [docs/release-and-packaging.md](./docs/release-and-packaging.md) | Packaging, signing, SBOM, WinGet/Scoop & compliance |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | Setup, conventions & PR checklist |
| [SECURITY.md](./SECURITY.md) | Private vulnerability reporting policy |
| [CHANGELOG.md](./CHANGELOG.md) | Release history & unreleased changes |

---

## Licensing & Third-Party Notices

- Open Ego's own source code is licensed under the **[Apache License, Version 2.0](./LICENSE)** ([NOTICE](./NOTICE)).
- Portable distributions bundle upstream runtime components under their respective licenses:
  - **Camoucat / Mozilla Firefox (Gecko)** (`v159.0-beta.52`, `MPL-2.0`) — full license text in [`licenses/MPL-2.0.txt`](./licenses/MPL-2.0.txt), modification notice in [`licenses/MPL-2.0-NOTICE.md`](./licenses/MPL-2.0-NOTICE.md) (brand patcher source: [`engines/camoucat/branding.cjs`](./engines/camoucat/branding.cjs))
  - **uBlock Origin** (`runtime/addons/UBO`, `GPL-3.0`) — see [`licenses/GPL-3.0-NOTICE.md`](./licenses/GPL-3.0-NOTICE.md)
  - **Gecko `lgpllibs.dll`** (`LGPL`), **Playwright Core `1.62.0`** (`Apache-2.0`), **Node.js** (`MIT`), and Microsoft redistributables — full attribution in [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md)
- Open Ego is an independent open-source project and is not affiliated with or endorsed by Ego Lite or CloakBrowser.

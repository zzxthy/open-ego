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
</p>

# Open Ego

**Open Ego** is an open-source, Windows-first collaborative web workspace for **humans and consented local AI agents**.

It pairs native multi-window browsing (powered by [Camoucat](https://github.com/daijro/camoucat), a Firefox/Gecko derivative) with isolated agent task spaces, a Win32 visual shield and handoff bar (with smooth live Agent cursor HUD), per-space network proxies, DPAPI-protected local pairing, a stateful `open-ego session` CLI, and a 72-tool local **Model Context Protocol (MCP)** stdio server.

---

## Why Open Ego?

- **Isolated Personal & Task Spaces**: Every personal space keeps its own browser profile, cookies, local storage, and optional HTTP/SOCKS5 proxy. Every agent task runs in a disposable temporary profile — credentials are never copied automatically from personal spaces.
- **Explicit Consent & Win32 Task Shield**: Local agents pair using short-lived 90-second one-time codes and must request user approval per task (exact `allowed` origins, `capabilities`, TTL, and proxy). While an agent is running, a translucent blue Win32 shield locks native input on the task window until you click **Take Over** (or the agent calls `open_ego_handOff`).
- **Narrow, Auditable Surface**: No raw CDP relay, no arbitrary page script injection, no personal credential export, and no automated CAPTCHA/MFA bypasses. File uploads open the native OS file picker and deliver files through browser-native `setInputFiles` without exposing bytes to page JavaScript.
- **Resident System Tray & Memory-Aware Standby**: Minimizing personal windows preserves open tabs and state in the tray, while an optional pre-warmed standby browser speeds up task startup under automatic physical/commit memory guardrails.

---

## Quick Start (Windows x64)

### Prerequisites (Source Build)
- Windows 10 / 11 (x64)
- **Node.js `>= 22.13.0`**
- Built-in Windows `System32\curl.exe`, `System32\tar.exe` (bsdtar), and `.NET SDK` (or built-in `.NET Framework 4.x`)
- ~5 GiB free disk space for the pinned browser runtime cache

```powershell
npm ci
npm run bootstrap
npm run doctor
npm start
```

- Double-click `OpenEgo.cmd` to open your personal workspace (`--tray` launches background-only).
- Double-click `OpenEgo-Demo.cmd` (or run `npm run demo`) to try the built-in local synthetic site and handoff walkthrough.
- Portable releases bundle `node.exe`, the browser runtime, the Win32 helper, and all compliance notices — extract and run `OpenEgo.cmd` directly.

---

## Pairing & MCP Integration

1. Start Open Ego and open **Local Clients → Generate Pairing Code** in the panel.
2. In your local terminal, pair the CLI interactively (never paste pairing codes into chats or config files):

```powershell
@{code=(Read-Host 'Local pairing code'); label='My MCP Host'} | ConvertTo-Json -Compress | .\open-ego.cmd pair
.\open-ego.cmd status
```

Credentials are encrypted at rest with **Windows DPAPI** (`CurrentUser` scope) under `%LOCALAPPDATA%\OpenEgoCamoucat\ipc\client.json` (or `$OPEN_EGO_HOME/ipc/client.json`).

3. Register Open Ego in any stdio-capable MCP host (replace `<PATH_TO_OPEN_EGO>` with your local checkout or portable directory):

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

The MCP server supports concurrent requests (no head-of-line blocking), `notifications/cancelled` abort propagation, full MCP Tool Annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`), inline `{popups, dialog}` action receipts, single-origin cookie/storage/permission controls, and 72 structured tools. See [docs/mcp-and-sdk.md](./docs/mcp-and-sdk.md) for the complete reference.

---

## Per-Space Proxies

Configure an optional proxy per personal space or per agent task:
- Formats: `192.0.2.10:8080`, `http://proxy.example:8080`, or `socks5://192.0.2.20:1080` (credentials in proxy URLs are rejected).
- **SSRF protection**: Cloud metadata (`169.254.0.0/16`), unspecified (`0.0.0.0`, `[::]`), and link-local (`fe80::/10`) proxies are always blocked. Agent-submitted `createTaskSpace` requests reject private/loopback proxies by default (`PROXY_PRIVATE_DENIED`); humans may explicitly enter local proxy tools (e.g., `127.0.0.1:7890`) directly in the panel UI.
- Open Ego never modifies the Windows system-wide proxy.

---

## Development & Verification

```powershell
npm run verify:pr        # boundaries + Biome lint + TypeScript contracts + build + 73 unit/security/MCP tests
npm run test:coverage    # unit tests with V8 coverage report
npm run e2e              # real Camoucat + Win32 Shield + MCP end-to-end suite
npm run test:regression  # form submissions, popups, cancellation, dual-window shield
npm run test:panel       # panel UI, switching, and native previews
npm run test:tray        # resident tray, standby warm engine, HWND hiding/restoration
npm run test:proxy       # per-space HTTP/SOCKS5 proxy isolation
npm run package:win      # build verified portable bundle + ZIP + SHA-256 + CycloneDX SBOM
npm run verify:win       # re-verify packaged release integrity and run live smoke checks
```

---

## Documentation

- [Architecture & Boundaries](./docs/architecture.md)
- [Security Model & Threat Boundaries](./docs/security-model.md)
- [MCP Tools & Node SDK Reference](./docs/mcp-and-sdk.md)
- [Troubleshooting & Diagnostics](./docs/troubleshooting.md)
- [Release, Packaging & Compliance](./docs/release-and-packaging.md)
- [Contributing Guide](./CONTRIBUTING.md) · [Security Policy](./SECURITY.md) · [Changelog](./CHANGELOG.md)

---

## Licensing & Third-Party Notices

- Open Ego's own source code is licensed under the **[Apache License, Version 2.0](./LICENSE)** (`NOTICE`).
- Portable distributions bundle upstream runtime components under their respective licenses, including **Camoucat / Mozilla Firefox** (`MPL-2.0`, with brand string patching documented in `engines/camoucat/branding.cjs`), **uBlock Origin** (`runtime/addons/UBO`, `GPL-3.0`), **Gecko `lgpllibs.dll`** (`LGPL`), **Playwright Core** (`Apache-2.0`), and **Node.js** (`MIT`). Full attribution, license texts, and source availability notices are provided in [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md) and [`licenses/`](./licenses/).
- Open Ego is an independent open-source project and is not affiliated with Ego Lite or CloakBrowser.

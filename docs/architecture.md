# Open Ego Architecture

## System Overview

Open Ego separates **policy, consent, and task orchestration** (`packages/*`, `apps/*`) from **browser and OS implementation details** (`engines/camoucat/*`).

```mermaid
flowchart LR
  subgraph Clients["Local Consented Clients"]
    MCP["MCP Host (Claude / Cursor / Codex)"]
    CLI["open-ego CLI"]
    SDK["Node SDK (@open-ego)"]
  end

  subgraph ControlPlane["Control Plane (Engine-Agnostic)"]
    MCPServer["tools/host-browser.cjs<br/>(Async stdio MCP · 69 tools)"]
    Pipe["packages/broker/pipe.cjs<br/>(IPC + HMAC + Nonce + Rate Limit)"]
    Broker["packages/broker/index.cjs<br/>(TaskSpace State Machine · FIFO Queues)"]
    Policy["packages/policy/*<br/>(Origin · Capabilities · Proxy SSRF)"]
    Storage["packages/storage/*<br/>(SQLite WAL · DPAPI · JSONL Logger · Releases)"]
    Port["packages/engine-api<br/>(Narrow BrowserPort)"]
  end

  subgraph Engine["Camoucat Native Engine (engines/camoucat)"]
    Host["host.cjs<br/>(Panel HTTP · Bootstrap Cookie · CSRF)"]
    Panel["apps/panel<br/>(Bilingual Space Overview & Approval UI)"]
    Camoucat["index.cjs + observer.cjs<br/>(Playwright-Firefox · Redirect Guard · Native Upload)"]
    Standby["standby.cjs<br/>(Memory-Aware Pre-warmed Spare)"]
    Spaces["spaces.cjs + proxy.cjs<br/>(Isolated Personal Profiles)"]
    Win32["Win32 Helper (Shield.cs / Tray.cs / Preview.cs)<br/>(Input Lock · DWM Bounds · Tray · File Dialogs)"]
  end

  MCP -->|stdio JSON-RPC 2.0| MCPServer
  MCPServer --> SDK
  CLI --> SDK
  SDK -->|Named Pipe / Unix Socket| Pipe
  Pipe --> Broker
  Broker --> Policy
  Broker --> Storage
  Broker --> Port
  Port --> Camoucat
  Host --> Broker
  Host --> Panel
  Host --> Spaces
  Camoucat --> Standby
  Camoucat --> Win32
  Spaces --> Win32
```

## Module Dependency Boundaries

Enforced automatically in CI via `npm run check:boundaries` (`tools/check-boundaries.cjs`):

- **Allowed in `packages/` and `apps/`**: Node built-in modules and peer `packages/*` modules only.
- **Forbidden in `packages/` and `apps/`**: Direct imports of `engines/*` or references to `camoucat`, `playwright`, `puppeteer`, `electron`, `webContents`, or raw CDP primitives.
- **Single narrow seam**: `packages/engine-api/index.cjs` freezes the `BrowserPort` object passed into `Broker`, ensuring browser engine internals never leak upward.

## Cross-Platform Roadmap

| Layer | Current Status | Notes |
| --- | --- | --- |
| `packages/policy`, `broker`, `sdk`, `storage`, `observe` | Cross-platform (CI verified on Windows & Ubuntu) | Supports `OPEN_EGO_HOME`, `LOCALAPPDATA`, macOS `Application Support`, and Linux `XDG_DATA_HOME`. |
| Local IPC (`packages/broker/pipe.cjs`) | Cross-platform abstraction | Windows Named Pipe (`\\.\pipe\open-ego-*`) on `win32`; POSIX Unix Domain Socket (`0600`) on macOS/Linux. |
| Browser & Native Overlay (`engines/camoucat`) | Windows x64 (`platform/win32`) | Win32 overlay/tray/file-picker are isolated in `Shield.cs`/`Tray.cs`/`Preview.cs` + `platform/win32/`; macOS/Linux adapters can implement the same stdin/stdout helper protocol and `BrowserAdapter` port. |

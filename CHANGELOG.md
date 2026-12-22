# Changelog

All notable changes to this project will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Host-trusted site adapter runtime (`engines/camoucat/adapter-host.cjs`) with per-space approval, scope checks, upload root validation, persistent `taskProfile` slugs, and `resources` subresource/WebSocket allowlists.
- Native Win32 multi-window layout engine (`split`, `grid`, `show_all`, `minimize_all`, `focus_pid`), GUI launcher (`Open Ego.exe`), embedded app icons, opt-in chromeless shell mode, and privacy-safe `captureSpacePreview()` API.
- Non-topmost click-through Win32 **Agent Cursor HUD** with 140 ms cubic ease-out animation, iframe offsets, live `cursor_enabled` toggle, persisted `cursorHud` preference, and compact action pill.
- Safe semantic selectors (`text=`, `loc=role:[name*=]`, `>> nth=`, `*Contains`), sanitized rich `keyboard.paste({ text, html })`, inline `{ popups, dialog }` action receipts, `waitForURL` prefix matching, `reload({ ignoreCache: true })`, and `--server-name=<name>` multi-instance isolation.
- Read-only Chromium & Firefox/Zen bookmark import (`packages/storage/browser-import.cjs`) without reading cookies or passwords.
- Ed25519 / SHA-256 verified release switcher & updater (`packages/storage/updater.cjs`).
- Runtime cache auto-isolation (`open-ego-camoucat-<ver>` / `OPEN_EGO_RUNTIME_DIR`), single-origin `clearOriginData`, `deleteCookie` (including `HttpOnly`), allowlisted `setPermission`, expanding the MCP server to **72 tools**.
- Stateful local orchestration CLI (`open-ego session --id=...` / `list` / `stop` / `reset`) over paired IPC and bilingual panel onboarding card (one-click MCP/CLI copy, bookmark summary, cursor HUD toggle).
- Full verbatim Mozilla Public License Version 2.0 text in `licenses/MPL-2.0.txt`, with local modification notice moved to `licenses/MPL-2.0-NOTICE.md`, plus `npm run test:parity` and **92** unit/security/MCP tests.

### Changed
- Upgraded pinned Camoucat kernel lock to prerelease **`v159.0-beta.52`** (retaining `playwright-core@1.62.0`) and synced all third-party compliance notices.
- Refreshed English (`README.md`) and Chinese (`README.zh-CN.md`) documentation with accurate counts, comparison table, architecture diagram, Quick Start, and explicit non-goals.
- Updated `.github/workflows/release.yml` to publish canonical versioned `Open-Ego-win-x64-<version>.zip` + `.sha256` assets matching WinGet/Scoop manifest templates.
- Generalized adapter/resource examples in `tools/host-browser.cjs` and `skills/open-ego/SKILL.md`.
- Added explicit private reporting links to `CODE_OF_CONDUCT.md`.

### Removed
- Removed private-environment E2E test scripts (`tests/discord-adapter.e2e.cjs`, `tests/discord-all-42.e2e.cjs`) that depended on external local repositories not shipped in this open-source tree.

## [1.0.0] - 2026-12-16

### Added
- Apache-2.0 `LICENSE`, `NOTICE`, `THIRD-PARTY-NOTICES.md`, `licenses/MPL-2.0.txt`, `licenses/GPL-3.0-NOTICE.md` (explicit MPL-2.0 branding modification & GPL-3.0 uBlock Origin disclosures), `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, and `.github/` templates & CI/CD workflows.
- Structured rotating JSONL logger (`packages/storage/logger.cjs`), SQLite `PRAGMA user_version` schema migrations with automatic corruption backup/recovery, and unified `tools/doctor.cjs` diagnostics.
- Windows DPAPI credential protection (`packages/storage/dpapi.cjs`), Windows Job Object child process binding, and Win32 `app.manifest` (PerMonitorV2 DPI awareness).
- Full asynchronous MCP server dispatch with `notifications/cancelled`, `AbortSignal`, stdout isolation, 67-tool MCP Annotations, and expanded schema coverage (`frame`, `events.after`, `open_ego_download_cancel`, `createTaskSpace.timeout`).
- Bilingual (`en` / `zh-CN`) Panel UI with incremental DOM patching, visibility-aware polling, non-blocking dialogs, and keyboard accessibility.
- Externalized runtime lockfile (`engines/camoucat/runtime-lock.json`), offline mirror support, CycloneDX SBOM generation, ZIP + SHA-256 release packaging, Inno Setup installer script, and winget/Scoop manifest templates.
- Brand identity assets (`assets/brand/logo-mark.png`, `logo-horizontal.png`, `readme-banner.png`, `github-social-preview.png`, `logo.svg`, and multi-resolution `open-ego.ico`).
- Cross-platform IPC transport abstraction (Windows Named Pipe + POSIX Unix Domain Socket) and `OPEN_EGO_HOME` custom data directory support.

### Security
- Eliminated plaintext panel Bearer token exposure in browser launch command lines by replacing `-url ...#<token>` with a single-use bootstrap ticket exchanged for an `HttpOnly; SameSite=Strict` session cookie.
- Moved file uploads in Camoucat to Playwright native `setInputFiles` (no longer passing file bytes through page Main World JS) and hardened DOM observation against prototype tampering.
- Decoupled `explicitHandoff` from sensitive-page protection: visible password/OTP/CAPTCHA pages are always blocked from screenshots/previews, `confirm`/`prompt` dialogs cannot be auto-accepted by agents, and `protected` checks are enforced on resume and wait operations.
- Blocked CSS attribute-selector blind injection in `evaluate('count', {css})` with a strict allowlisted selector validator.
- Added cross-origin HTTP redirect interception (`301`/`302`/`307`/`308`), WebRTC & DNS prefetch disabling, and proxy SSRF protection against loopback/private/metadata targets.
- Added Named Pipe SDDL/ACL enforcement, pairing rate limiting / brute-force lockout, replay map size bounds, and cross-owner isolation of events and files on `claimTaskSpace`.

### Changed
- Archived legacy Electron prototype to branch `archive/electron-prototype` and removed legacy Electron code, scripts, tests, and outdated docs from `main`.
- Aligned `packages/sdk/index.d.ts` and `packages/engine-api/index.d.ts` with the Camoucat runtime and re-enabled `tsc --noEmit` contract checking.
- Compiled native Win32 helper as `/target:winexe` with embedded manifest, DWM extended frame bounds, HWND ownership verification, and non-WMI window focusing.

## [0.2.0] - 2026-12-15

### Added
- Initial Camoucat native multi-window architecture with Win32 task shield, resident system tray, per-space proxy isolation, and 66-tool local MCP server.

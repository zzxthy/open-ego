# Changelog

All notable changes to this project will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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

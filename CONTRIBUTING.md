# Contributing to Open Ego

Thank you for your interest in contributing to Open Ego!

## Prerequisites

- **OS**: Windows 10/11 x64 (for full native E2E & packaging); macOS/Linux can run static checks and unit tests.
- **Node.js**: `>= 22.13.0`
- **Windows Toolchain** (for native helper compilation & bootstrap):
  - Windows `System32\curl.exe` and `System32\tar.exe` (bsdtar)
  - .NET SDK (recommended, deterministic builds) or built-in Windows .NET Framework 4.x (`csc.exe`)

## Getting Started

```powershell
npm ci
npm run bootstrap
npm run doctor
npm run verify:pr
```

## Architecture & Dependency Boundaries

Open Ego enforces strict architectural boundaries verified by `npm run check:boundaries`:

- `packages/` (`policy`, `engine-api`, `broker`, `observe`, `storage`, `sdk`) and `apps/` (`cli`, `panel`) **must never** directly import browser engines (`engines/*`) or Playwright/Camoucat/Electron primitives.
- All browser runtime specifics live inside `engines/camoucat/` behind the narrow port defined in `packages/engine-api/`.
- Native OS integration (Win32 overlay, tray, DPAPI, Job Objects) belongs under `engines/camoucat/platform/win32/`.

## Pull Request Checklist

Before opening a PR, please ensure:

1. `npm run lint` and `npm run format:check` pass.
2. `npm run check:boundaries` passes with 0 issues.
3. `npm run typecheck` passes (validating `packages/sdk/index.d.ts`, `packages/engine-api/index.d.ts`, and `tests/contracts-consumer.ts`).
4. `npm test` (and `npm run test:coverage`) passes with new tests covering your changes.
5. For engine/native/UI changes on Windows, run `npm run e2e` and `npm run test:regression`.
6. Never commit local secrets, pairing codes, personal paths, or generated artifacts (`out/`, `reports/`, `*.zip`).

## Licensing

By submitting a contribution, you agree that your work will be licensed under the [Apache License, Version 2.0](./LICENSE).

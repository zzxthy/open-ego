# Release, Packaging & Compliance Guide

## 1. Building a Verified Windows Portable Release

```powershell
npm run verify:pr
npm run package:win
npm run verify:win
```

Artifacts are written to `%LOCALAPPDATA%\OpenEgoDev\releases\Open-Ego-win-x64-<version>-<buildKey>\`:

- `Open Ego/` — self-contained portable directory (app source, `node.exe`, `runtime/`, compliance notices)
- `Open-Ego-win-x64-<version>-<buildKey>.zip` + `.zip.sha256`
- `manifest.json` — SHA-256 inventory of every file, source digest, and exact `node.exe` SHA-256
- `sbom.cdx.json` — CycloneDX 1.5 Software Bill of Materials

## 2. Optional Authenticode Code Signing

Because the native helper (`shield-*.exe`) uses Win32 window and process inspection APIs, public releases should be signed to avoid Windows SmartScreen warnings:

```powershell
$env:OPEN_EGO_SIGN_CERT = "C:\path\to\codesign.pfx"
$env:OPEN_EGO_SIGN_PASSWORD = "..."
npm run package:win
```

In GitHub Actions (`.github/workflows/release.yml`), tag pushes (`v*`) also generate **GitHub Artifact Attestations** (SLSA build provenance).

## 3. Atomic Release Switch & Rollback

`packages/storage/releases.cjs` supports verified atomic release switching (`current.json` tracking `current` and `previous`):

```powershell
npm run release:switch -- Open-Ego-win-x64-1.0.0-<buildKey>
```

Switching verifies every file hash in `manifest.json` before updating `current.json` and preserves the previous release identifier for instant rollback.

## 4. Standard Windows Installer & Package Managers

- **Inno Setup Installer**: Compile `packaging/installer.iss` with `iscc`:
  ```powershell
  iscc /DAppVersion=1.0.0 /DSourceDir="<path-to-Open-Ego-folder>" packaging\installer.iss
  ```
- **WinGet / Scoop**: Templates are maintained in `packaging/winget-manifest.yaml` and `packaging/scoop-manifest.json`. GitHub Actions (`.github/workflows/release.yml`) publishes a canonical versioned archive `Open-Ego-win-x64-<version>.zip` + `.sha256` matching those manifest URLs; replace `REPLACE_WITH_RELEASE_ZIP_SHA256` with the published checksum when submitting to WinGet/Scoop.

## 5. Runtime Lock & Third-Party Compliance Verification

The pinned runtime is locked in `engines/camoucat/runtime-lock.json` (currently Camoucat prerelease **`v159.0-beta.52`** and `playwright-core@1.62.0`). All archives and binaries (`camoucat.exe`, `xul.dll`, original and Open Ego-branded `browser/omni.ja`) are verified by cryptographic hash during bootstrap and startup.

`tools/package-native.cjs` enforces that every portable build contains:
- `LICENSE` (Apache-2.0) & `NOTICE`
- `THIRD-PARTY-NOTICES.md`
- `licenses/MPL-2.0.txt` (full verbatim MPL-2.0 license text) & `licenses/MPL-2.0-NOTICE.md` (Camoucat / Firefox + `engines/camoucat/branding.cjs` patch disclosure)
- `licenses/GPL-3.0-NOTICE.md` + `runtime/addons/UBO/LICENSE.txt` (bundled uBlock Origin GPL-3.0 disclosure)
- `runtime/package/NOTICE` (Playwright Core Apache-2.0 NOTICE)
- `Node-LICENSE.txt` (Node.js MIT)

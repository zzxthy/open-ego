# Troubleshooting & Diagnostics

## 1. Run `doctor` First

```powershell
npm run doctor
# or with CLI:
.\open-ego.cmd doctor
```

`doctor` verifies:
- Camoucat executable (`camoucat.exe`), `xul.dll`, branded `omni.ja`, `playwright-core`, and compiled `shield-*.exe` integrity
- Node.js version & architecture
- Windows `System32\curl.exe`, `System32\tar.exe` (must be bsdtar), and `.NET` compiler availability
- Free disk space (`>= 512 MiB`)
- SQLite `workspace.sqlite` `PRAGMA quick_check` and schema version
- Any leftover `task-*` / `guest-*` temporary directories

## 2. Structured Logs

Open Ego writes rotating JSONL diagnostic logs (with tokens, emails, and secrets automatically redacted):

```text
%LOCALAPPDATA%\OpenEgoCamoucat\logs\open-ego.jsonl
```

(Up to 3 rotated files of 5 MiB each: `.jsonl`, `.jsonl.1`, `.jsonl.2`, `.jsonl.3`.)

## 3. Environment Variables

| Variable | Purpose |
| --- | --- |
| `OPEN_EGO_HOME` | Override default user data directory (useful for isolated/portable setups). |
| `OPEN_EGO_ASSET_DIR` | Point `npm run bootstrap` to a local folder containing pre-downloaded `win.zip` and `driver.tgz` (verified against `engines/camoucat/runtime-lock.json`). |
| `OPEN_EGO_MIRROR` | Override upstream HTTPS base URL for `win.zip` / `driver.tgz` downloads (hashes are still strictly enforced). |
| `OPEN_EGO_ALLOW_PRIVATE_PROXY=1` | Allow local development/testing agents to pass private/loopback proxies (cloud metadata `169.254.0.0/16` and `0.0.0.0` remain permanently blocked). |
| `OPEN_EGO_DISABLE_DPAPI=1` | Disable Windows DPAPI wrapping for `client.json` (diagnostic use only; not recommended for production). |

## 4. Common Issues

- **`ARCHIVE_INTEGRITY_FAILED` during `npm run bootstrap`**: A partial or corrupted download was automatically cleaned up; re-run `npm run bootstrap`. If behind a corporate proxy, set `HTTPS_PROXY` or use `OPEN_EGO_ASSET_DIR`.
- **GNU `tar` on `PATH` conflict**: Open Ego invokes `%SystemRoot%\System32\tar.exe` directly, avoiding conflicts with Git Bash / MSYS2 GNU tar.
- **Corrupted `workspace.sqlite`**: On startup, `Store` runs `PRAGMA quick_check(1)`. If corruption is detected, the broken database is automatically backed up to `workspace.sqlite.corrupt-<timestamp>` and a fresh database is initialized.
- **Panel shows "Disconnected" after restarting Open Ego**: Open a fresh panel tab via the system tray icon (**Open Open Ego**) so a fresh single-use `/bootstrap` session cookie is issued.

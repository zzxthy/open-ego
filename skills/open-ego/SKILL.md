---
name: open-ego
description: Work with the local Open Ego collaborative browser via its stdio MCP server or CLI with explicit user consent, origin scoping, and human handoff.
---

# Open Ego Local Agent Skill

Use this skill when interacting with the user's locally installed **Open Ego** browser workspace.

> Note: When installed via `open-ego skill install <host>`, `$ROOT` below is automatically replaced with your local Open Ego installation directory. If reading this file directly from the repository, replace `$ROOT` with your local path to Open Ego.

## Core Rules

1. **Never ask for or embed pairing codes or session tokens in chat or config files.** Pairing must happen locally in the user's terminal using `$ROOT\open-ego.cmd pair`.
2. **Use exact allowed origins** (scheme + host + optional port) when calling `open_ego_createTaskSpace`.
   - For modern SPAs that load assets or verification frames from companion domains, supply read-only origins in `resources` (e.g. `["https://cdn.example.com", "https://*.static.example.net"]`) and an isolated persistent `taskProfile` (e.g. `"my-app"`) to retain task login state across restarts without sharing personal browser data.
   - When host-trusted site adapters are explicitly configured in `<dataDir>/adapters.json`, request `adapters: ["example"]` at TaskSpace creation and invoke semantic actions via `open_ego_adapter_capabilities` / `open_ego_adapter_execute` (never arbitrary JS).
3. **Prefer `p1` reuse** instead of opening unnecessary tabs. Refresh snapshots after navigation or handback.
4. **Respect explicit handoff**:
   - When authentication, MFA/OTP, CAPTCHA, or human review is needed, call `open_ego_handOff`, tell the user what needs attention, and call `open_ego_waitForControl`.
   - On `CONTROL_LOST`, wait for control rather than retrying writes.
   - On `OUTCOME_UNKNOWN`, inspect page state first — **never blindly replay mutating actions**.
5. **No raw CDP, arbitrary JavaScript, or local file paths**:
   - Use only named extractors (`text`, `links`, `tables`, `ready`, `count`, `selection`).
   - For file uploads, invoke `open_ego_setInputFiles` / `open_ego_fileChooser_setFiles` without paths; the user chooses the file in the native OS dialog.

## Parameter Differences: MCP vs. CLI

- **MCP (`tools/host-browser.cjs`)**:
  - `open_ego_snapshot` takes `{"spaceId": "...", "scope": "viewport" | "full_page" | "subtree", "limit": 80}`.
  - `open_ego_batch` takes up to 40 sequential page steps and stops on first error.
- **CLI (`$ROOT\open-ego.cmd run`)**:
  - Accepts one JSON command on stdin using SDK wire format, e.g.:
    `{"op":"snapshot","spaceId":"...","page":"p1","args":{"mode":"viewport","limit":80}}`

## Quick Diagnostics

- Check local environment health: `$ROOT\open-ego.cmd doctor`
- List approved tasks for this client: `$ROOT\open-ego.cmd status`
- Full reference: `$ROOT\docs\mcp-and-sdk.md`

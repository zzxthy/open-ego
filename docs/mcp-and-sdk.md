# MCP Tools & Node SDK Reference

Open Ego exposes **72 structured MCP tools** over stdio (`tools/host-browser.cjs`) and a matching typed **Node.js SDK** (`packages/sdk/index.cjs` + `packages/sdk/index.d.ts`).

## 1. MCP Server Protocol Characteristics

- **Transport**: Newline-delimited JSON-RPC 2.0 over stdio (no listening TCP port).
- **Concurrency**: Requests execute concurrently (up to 32 in-flight) so `ping` and parallel tasks are never blocked by `createTaskSpace` or `waitForControl`.
- **Cancellation**: Supports `notifications/cancelled` with `AbortSignal` propagation.
- **Stdout Isolation**: `console.log` is routed to `stderr` to prevent JSON-RPC framing corruption.
- **Tool Annotations**: Every tool includes `readOnlyHint`, `destructiveHint`, `idempotentHint`, and `openWorldHint`.
- **Action Receipts**: Mutating page actions include inline `popups` and/or `dialog` fields when triggered during that action.
- **Frame Limit**: 256 KiB incoming JSON-RPC frames.

## 2. MCP Tool Catalog (72 Tools)

| Category | Tools |
| --- | --- |
| **Discovery & Pairing-Free** | `open_ego_runtime` |
| **Client & Task Lifecycle** | `open_ego_profiles`, `open_ego_listTaskSpaces`, `open_ego_createTaskSpace`, `open_ego_taskSpace` *(legacy alias)*, `open_ego_claimTaskSpace`, `open_ego_status`, `open_ego_handOff`, `open_ego_waitForControl`, `open_ego_finish`, `open_ego_cancel` |
| **Tabs & Read-Only User Sharing** | `open_ego_pages`, `open_ego_tabs`, `open_ego_newPage`, `open_ego_page`, `open_ego_userPage`, `open_ego_adopt`, `open_ego_release`, `open_ego_close` |
| **Navigation** | `open_ego_goto`, `open_ego_reload` (supports `ignoreCache`), `open_ego_back`, `open_ego_forward` |
| **Observation & Extraction** | `open_ego_info`, `open_ego_title`, `open_ego_url`, `open_ego_events` (supports `after`), `open_ego_snapshot` (`scope`: `viewport` \| `full_page` \| `subtree`, `frame`, `limit`), `open_ego_screenshot`, `open_ego_evaluate`, `open_ego_fetch` *(legacy read-only DOM extraction alias; does NOT send HTTP requests)* |
| **Interaction (supports `frame` & `label`)** | `open_ego_click`, `open_ego_dblclick`, `open_ego_hover`, `open_ego_focus`, `open_ego_dragAndDrop`, `open_ego_fill`, `open_ego_press`, `open_ego_selectOption` (string, `{label}`, `{index}`, array, or `null`) |
| **Mouse & Keyboard** | `open_ego_mouse_click`, `open_ego_mouse_move`, `open_ego_mouse_down`, `open_ego_mouse_up`, `open_ego_mouse_wheel`, `open_ego_keyboard_press`, `open_ego_keyboard_down`, `open_ego_keyboard_up`, `open_ego_keyboard_insertText`, `open_ego_keyboard_type`, `open_ego_keyboard_paste` (string or sanitized `{text, html}`) |
| **Waits & Dialogs** | `open_ego_waitForURL` (`match`: `exact` \| `prefix`), `open_ego_waitForEvent`, `open_ego_waitForLoadState`, `open_ego_waitForTimeout`, `open_ego_waitForSelector`, `open_ego_waitForFunction`, `open_ego_acceptDialog`, `open_ego_dismissDialog` |
| **Files & Downloads** | `open_ego_setInputFiles`, `open_ego_waitForFileChooser`, `open_ego_fileChooser_setFiles`, `open_ego_download_path`, `open_ego_download_failure`, `open_ego_download_saveAs`, `open_ego_download_cancel`, `open_ego_download_delete` |
| **Origin Storage & Permissions** | `open_ego_clearOriginData`, `open_ego_deleteCookie`, `open_ego_setPermission` (strictly scoped to approved origins; never profile-wide) |
| **Trusted Site Adapters** | `open_ego_adapter_capabilities`, `open_ego_adapter_execute` |
| **Batching** | `open_ego_batch` (1–40 sequential steps, max 1 screenshot, never auto-replays completed steps on failure) |

## 3. Node.js SDK Quick Example

```js
'use strict';
const { connect } = require('open-ego/sdk');

async function main() {
  const client = await connect({ code: process.env.PAIRING_CODE, label: 'Example Script' });
  const task = await client.createTaskSpace({
    name: 'Inspect Example',
    allowed: ['https://example.org'],
    url: 'https://example.org/',
    capabilities: ['read', 'navigate'],
    ttl: 600000,
  });
  const page = task.page('p1');
  await page.waitForLoadState('load');
  const snap = await page.snapshot({ mode: 'full', limit: 80 });
  console.log('Visible interactive items:', snap.count);
  await task.finish({ keep: [] });
}
```

## 4. Common Error Codes

| Code | Meaning & Recommended Agent Action |
| --- | --- |
| `NOT_PAIRED` / `PAIR_CLI_FIRST` | Run `open-ego pair` locally in a terminal. |
| `PAIRING_LOCKED` | Too many invalid pairing attempts; wait 30 seconds and generate a new code. |
| `CONTROL_LOST` | Human took over or epoch advanced; call `waitForControl` and refresh `snapshot`. |
| `OUTCOME_UNKNOWN` | A mutating action timed out or lost observation; inspect state before deciding—never blind-replay. |
| `ORIGIN_DENIED` | Target URL or redirect destination is outside approved `allowed` origins. |
| `PROXY_PRIVATE_DENIED` | Requested proxy points to a blocked private, loopback, or metadata IP. |
| `CAPTURE_DENIED` | Screenshot blocked due to visible password/OTP/CAPTCHA or protected content. |
| `HUMAN_REQUIRED` | Protected content or non-alert dialog (`confirm`/`prompt`) requires human action. |
| `STALE_REFERENCE` | DOM changed or navigated; capture a fresh `snapshot`. |
| `INVALID_SELECTOR` | CSS selector violated safety bounds (escapes, `:has`, substring/sensitive attribute match). |

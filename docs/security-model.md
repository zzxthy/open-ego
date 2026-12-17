# Security Model & Threat Boundaries

Open Ego is built around **explicit human consent, least-privilege scoping, and strict separation between personal browsing and agent automation**.

## 1. Local Control Plane Authentication

### Panel HTTP Server (`engines/camoucat/host.cjs`)
- Binds strictly to `127.0.0.1` on an ephemeral random port with `Host` and `Origin` header validation and strict CSP (`default-src 'none'; script-src 'self'; frame-ancestors 'none'`).
- **No command-line token exposure**: Browser processes are launched with a **25-second, single-use bootstrap URL** (`/bootstrap/bt_<random>`), never with a reusable Bearer token. On first request, the ticket is deleted immediately and exchanged for an `HttpOnly; SameSite=Strict` session cookie (`oe_panel`).
- `GET /session` (gated by `HttpOnly` cookie and `Sec-Fetch-Site: same-origin`) issues a per-session CSRF token; `POST /command` requires the `HttpOnly` cookie, matching `X-Open-Ego` CSRF header, exact `Host`, and exact `Origin`.

### Local Client IPC (`packages/broker/pipe.cjs` & `packages/storage/dpapi.cjs`)
- Pairing uses 96-bit random one-time codes valid for 90 seconds, verified in constant time (`crypto.timingSafeEqual`). Five failed attempts clear active codes and trigger a 30-second `PAIRING_LOCKED` lockout.
- Every IPC request is signed with HMAC-SHA256 over `{timestamp, nonce, request}` using a 192-bit client secret, protected by a 30-second clock window, replay cache (capped at 10,000 entries), and a 5-second initial-frame read timeout against local Slowloris DoS.
- On Windows, the `ipc/` directory receives a restricted user-only NTFS ACL (`icacls`) and `client.json` is encrypted at rest using **Windows DPAPI** (`ProtectedData.Protect`, `CurrentUser` scope).

## 2. Origin, Redirect, Capability & Proxy Enforcement

- **Exact Origin Whitelisting**: `packages/policy/index.cjs` permits only `http:` and `https:` URLs without embedded credentials, control characters, or backslashes, matched against WHATWG `URL.origin`.
- **Cross-Origin Redirect Interception**: For direct-network task spaces, `engines/camoucat/index.cjs` inspects responses via `route.fetch({ maxRedirects: 0 })` and validates every HTTP `301`/`302`/`303`/`307`/`308` `Location` header against `s.origins` before fulfilling, blocking open-redirect escapes prior to reaching the target. When a custom per-space HTTP/SOCKS5 proxy is active, requests are routed natively through Firefox's per-context proxy stack (`socks_remote_dns`) and main-frame origin mismatches are flagged immediately on `framenavigated`.
- **Network Privacy Prefs**: Task profiles disable Service Workers, WebSockets, WebRTC (`media.peerconnection.enabled=false`), DNS prefetching, and speculative connections.
- **Capability Separation**: `read`, `navigate`, `interact`, `capture`, and `files` are checked per operation. Without `navigate`, non-initial main-frame navigations are blocked.
- **Proxy SSRF Protection**: `packages/policy/proxy.cjs` permanently rejects cloud metadata (`169.254.0.0/16`), unspecified (`0.0.0.0`, `[::]`), and link-local (`fe80::/10`) addresses. Agent-initiated `createTaskSpace` requests reject private/loopback proxies by default (`PROXY_PRIVATE_DENIED`). Loopback bypass covers `localhost`, `*.localhost`, `127.0.0.0/8`, `0.0.0.0`, and `::1`.

## 3. Content, Observation & Sensitive Page Protections

- **Sensitive Capture & Dialog Gates**: Even with `explicitHandoff = true`:
  - `screenshot` and `preview` are **denied** (`CAPTURE_DENIED`) whenever visible password fields, OTP inputs, CAPTCHA challenges, or protected media/elements are present.
  - `acceptDialog` is restricted strictly to `alert` dialogs (`confirm`, `prompt`, and `beforeunload` require a human).
  - `resume` and `waitForSelector`/`waitForFunction` enforce `protected` element checks (`meta[name=open-ego-protected]`, `[data-private]`, `[data-sensitive]`, `autocomplete^="cc-"`).
- **CSS Blind-Injection Prevention**: Both element lookup and `evaluate('count', {css})` share a unified selector validator that blocks CSS hex escapes (`\`), probing pseudo-classes (`:has`, `:visited`, `:nth-child`), all attribute substring operators (`^=`, `$=`, `*=`, `~=`, `|=`), and value matching against URL/secret attributes (`href`, `src`, `value`, `nonce`, `token`, `secret`, `password`, `data-token*`).
- **Native File Uploads & Bounded Downloads**:
  - Uploads open the OS picker, verify non-symlink regular file `<= 8 MiB` via file descriptor, and attach via Playwright native `ElementHandle.setInputFiles()` — **file bytes never pass through page JavaScript**.
  - Downloads enforce safe Windows filenames (`CON`/`NUL`/`..` blocked), 64 MiB max size, 100-artifact per-space cap, owner isolation on `claimTaskSpace`, and automatic cleanup on task disposal.

## 4. Honest Boundary Note on Main-World DOM Observation

Playwright's Firefox driver executes `frame.evaluate()` inside the page's JavaScript realm rather than a separate Chromium Isolated World. To mitigate untrusted page tampering:
1. `context.addInitScript(captureCleanNatives)` snapshots and freezes clean native DOM/JS primitives (`Map`, `WeakMap`, `Date.now`, `querySelectorAll`, `matches`, `closest`, `getBoundingClientRect`, `getComputedStyle`) behind a non-enumerable `Symbol` before any page script runs.
2. Reference maps are stored under a non-enumerable `Symbol` instead of a plain `window` property.
3. Sensitive upload bytes never enter page JS (native Playwright upload path).

For highest assurance, only authorize origins you trust for `interact` and never leave sensitive credential pages shared with an agent.

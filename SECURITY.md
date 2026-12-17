# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| `1.x` (current `main`) | Yes |
| `< 1.0.0` / `archive/electron-prototype` | No (archived) |

## Reporting a Vulnerability

**Do not open a public GitHub issue for security vulnerabilities.**

Please report vulnerabilities privately via GitHub Security Advisories:
- https://github.com/zzxthy/open-ego/security/advisories/new

Include as much of the following as possible:
- Affected component (local IPC / Named Pipe, Panel HTTP server, Policy/Origin enforcement, Camoucat engine, Win32 Shield/Tray helper, MCP server, or supply chain)
- Minimal reproduction steps or proof-of-concept
- Expected vs. actual security boundary behavior
- Open Ego version, Node.js version, and Windows version

We aim to acknowledge reports within 72 hours and provide a remediation timeline within 7 days.

## Security Boundaries & Non-Goals

Open Ego is designed for **consented, human-supervised local AI agent browsing**:
- Agents must pair locally via short-lived one-time pairing codes and request per-task approval specifying exact `allowed` origins, `capabilities`, TTL, and optional proxy.
- Task spaces run in isolated temporary browser profiles with no automatic credential sharing with personal spaces.
- Open Ego **explicitly does not provide** raw CDP exposure, arbitrary page script execution, personal credential export, fingerprint spoofing APIs, or automated CAPTCHA / anti-bot / MFA bypasses.

### In-Scope Vulnerability Classes
- Local privilege/consent bypass (e.g., panel command auth bypass, token leakage via process command line, Named Pipe ACL/hijack, credential theft)
- Origin / redirect / proxy SSRF bypasses or capability escalation
- Main-world DOM/prototype-pollution escape affecting `probe`, uploads, or sensitive-page protections
- Path traversal or arbitrary file read/write via upload/download/artifact handling
- Supply-chain integrity bypass in runtime bootstrap or portable verification

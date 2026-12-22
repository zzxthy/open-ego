# Third-Party Notices & Redistribution Compliance

Open Ego's own source code is licensed under the **Apache License, Version 2.0** (`LICENSE`).
When built or distributed as a standalone portable runtime package, Open Ego bundles or invokes the third-party components listed below. Each component remains subject to its own license terms.

---

## 1. Camoucat / Mozilla Firefox (Gecko)

- **Upstream Project**: Camoucat (`daijro/camoucat`, prerelease tag `v159.0-beta.52`), derived from Mozilla Firefox / Gecko
- **License**: Mozilla Public License, Version 2.0 (**MPL-2.0**)
- **Upstream Source**: https://github.com/daijro/camoucat (release `v159.0-beta.52`) and https://hg.mozilla.org/mozilla-central
- **Local Modifications Notice (MPL-2.0 §3.1 / §3.2)**:
  During build/packaging, `engines/camoucat/branding.cjs` patches three brand localization strings inside `browser/omni.ja` (`chrome/en-US/locale/branding/brand.properties`, `localization/en-US/branding/brand.ftl`, and `chrome/en-US/locale/branding/brand.dtd`), replacing the display string `Camoucat` with `Open Ego`.
  The full source code of this modification script (`engines/camoucat/branding.cjs`) is included in this repository under the Open Ego source tree, and the unmodified upstream source is available at the Camoucat repository above.
- **License Text & Notice**: Full verbatim MPL-2.0 text is included in `licenses/MPL-2.0.txt`, with modification details in `licenses/MPL-2.0-NOTICE.md` (distributed alongside portable builds).

---

## 2. uBlock Origin (`runtime/addons/UBO`)

- **Upstream Project**: uBlock Origin (bundled inside the upstream Camoucat distribution at `runtime/addons/UBO`)
- **License**: **GNU General Public License, Version 3.0 (GPL-3.0)**
- **Upstream Source**: https://github.com/gorhill/uBlock (and the Camoucat upstream release archive)
- **GPL-3.0 Compliance Notice**:
  Open Ego retains the upstream `runtime/addons/UBO` browser add-on as an independent, separate browser extension packaged alongside the browser runtime; Open Ego's own host, broker, SDK, panel, and native helper code do not link against or derive from uBlock Origin.
  The full GPL-3.0 license text is distributed inside `runtime/addons/UBO/LICENSE.txt` and referenced in `licenses/GPL-3.0-NOTICE.md`. The corresponding source code for uBlock Origin is publicly available from the upstream repository above (and the unminified extension files are directly inspectable inside `runtime/addons/UBO`).

---

## 3. Gecko LGPL Libraries (`lgpllibs.dll`)

- **Component**: `runtime/lgpllibs.dll` (bundled inside the upstream Camoucat / Gecko build)
- **License**: GNU Lesser General Public License (**LGPL-2.1 / LGPL-3.0**)
- **Source & Relinking Notice**:
  `lgpllibs.dll` is dynamically linked as a standalone shared library (`DLL`). Users may replace or relink it with a compatible modified version. Upstream source code is available via Mozilla Gecko (`https://hg.mozilla.org/mozilla-central`) and Camoucat (`https://github.com/daijro/camoucat`).

---

## 4. Playwright Core (`playwright-core`)

- **Upstream Project**: Microsoft Playwright (`playwright-core@1.62.0`)
- **License**: **Apache License, Version 2.0**
- **Upstream Source**: https://github.com/microsoft/playwright
- **Attribution Notice (Apache-2.0 §4(d))**:
  Playwright Core includes code originally derived from Puppeteer (Copyright Google Inc., Apache-2.0). The original `LICENSE`, `NOTICE`, and `ThirdPartyNotices.txt` files from `playwright-core` are preserved intact inside `runtime/package/` in portable distributions.

---

## 5. Node.js Runtime (`node.exe`)

- **Upstream Project**: Node.js (`>=22.13.0`)
- **License**: **MIT License** (with bundled V8, libuv, OpenSSL, zlib, and other permissive dependencies)
- **Upstream Source**: https://github.com/nodejs/node
- **License Text**: Distributed as `Node-LICENSE.txt` inside portable builds.

---

## 6. Microsoft Runtime Redistributables (Bundled in Camoucat)

The upstream Camoucat Windows distribution includes standard Microsoft C++/WinAppSDK runtime libraries (`msvcp140.dll`, `vcruntime140*.dll`, `concrt140.dll`, `dxcompiler.dll`, `onnxruntime.dll`, `Microsoft.WindowsAppRuntime.dll`). These components are governed by their respective Microsoft redistributable and MIT licenses.

---

## 7. Independent Project & Clean-Room Boundary Notice

- **Ego Lite / `ego-browser`**: Open Ego's `TaskSpace` / `Page` workflow concepts and MCP tool ergonomics were independently designed with reference to publicly documented `ego-browser` workflows (`https://www.egolite.app/document/zh/docs/ego-browser`). Open Ego is an **independent open-source project**, is not affiliated with or endorsed by Ego Lite, and does not copy proprietary code or guarantee drop-in binary compatibility.
- **CloakBrowser**: Open Ego does **not** bundle, redistribute, or depend on CloakBrowser or its proprietary binary runtime.

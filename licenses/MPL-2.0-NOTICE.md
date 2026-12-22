# MPL-2.0 Redistribution & Modification Notice — Camoucat / Gecko

Portable distributions of Open Ego bundle **Camoucat `v159.0-beta.52`** (upstream prerelease tag, derived from Mozilla Firefox / Gecko), governed by the **Mozilla Public License, Version 2.0 (`MPL-2.0`)**.

- **Full Official License Text**: Included verbatim in [`licenses/MPL-2.0.txt`](./MPL-2.0.txt) (and online at https://www.mozilla.org/en-US/MPL/2.0/).
- **Unmodified Upstream Source (MPL-2.0 §3.2)**:
  - Camoucat: https://github.com/daijro/camoucat/releases/tag/v159.0-beta.52
  - Mozilla Gecko: https://hg.mozilla.org/mozilla-central
- **Local Modifications Made by Open Ego (MPL-2.0 §3.1)**:
  - `engines/camoucat/branding.cjs` updates three brand localization strings inside `browser/omni.ja` (`chrome/en-US/locale/branding/brand.properties`, `localization/en-US/branding/brand.ftl`, and `chrome/en-US/locale/branding/brand.dtd`), replacing `Camoucat` with `Open Ego`.
  - Complete source code of this modification script is distributed in this repository and portable bundles at `engines/camoucat/branding.cjs`.
- **Separate Larger Work (MPL-2.0 §3.3)**:
  - Open Ego's own source files are licensed under the Apache License, Version 2.0 and remain file-level separate from MPL-2.0 Covered Software.

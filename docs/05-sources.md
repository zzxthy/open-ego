# 05 | 证据索引与版本差异

核对日期：2026-12-16 UTC。编号与[功能矩阵](feature-matrix.csv)对应。外部手册会更新；GitHub 引用指向核对时的提交。以当期 Windows 实际构建为最后验收依据，不把文档中的界面示例或仓库测试文件当作实测通过。

## 怎样读这些证据

- **产品承诺**看 E1–E6、E10；**接口名称**由 E7 定位；**实现线索**看 E8、E9、E11。公开 CLI、接口与示例并不构成完整浏览器源码，也不能证明发布版本已稳定实现每个行为。
- **版本差异**：以 0.6.5.30 为非灰度参照，0.6.5.32 列为灰度观察。Windows 文档中可能出现 macOS 或更旧的版本号；应用、Skill 和 Page API 各有版本，不能跨层比较。接口清单 S01–S74 依据固定提交，D01–D05 来自后续更新日志，须在目标 Windows 构建另验。这里的 D01（接口）和 D1（本项目决定）属于不同列。
- **底座和授权**分 C1–C3。技术限制与法律许可分别判断，不能因代码可见、依赖可安装或能在本机执行而推定产品可外售。
- **实现选项**看 H1–H8；它们不是 EgoLite 使用这些技术的证明。D1 是 Open Ego 的工程判断。本项目不收录闭源内部实现、未验证的实验行为或面向其他平台的所有细枝末节。
- **变更管理**：每次升级分别记录产品版本、公开 schema 提交、SDK 版本、引擎版本及许可版本。比较新增、改名、移除和语义变化，再更新 F/S/D/T 映射与启动能力表；先跑对应的本地契约场景，再执行累积回归。无法取得证据的条目保留为待确认，不能当作通过。

## 来源表

| 标识 | 一手资料 | 本轮用途 |
|---|---|---|
| E1 | [EgoLite｜产品介绍](https://www.egolite.ai/document/zh/docs/windows/product-introduce) | 产品定位、接入范围与面向用户的任务场景。 |
| E2 | [EgoLite｜Space](https://www.egolite.ai/document/zh/docs/windows/space) | 个人页、任务空间、登录共享、移交与选择性保留。 |
| E3 | [EgoLite｜Snapshot](https://www.egolite.ai/document/zh/docs/windows/snapshot) | 快照范围、页面语义和元素引用；不能推断所有页面都可访问。 |
| E4 | [EgoLite｜ego-browser](https://www.egolite.ai/document/zh/docs/windows/ego-browser) | 命令行、页面和任务调用示例；版本差异另核。 |
| E5 | [EgoLite｜更新日志](https://www.egolite.ai/zh-cn/changelog) | Windows 功能、灰度变化、后续接口与已知问题；同条目不同平台分别记录。 |
| E6 | [EgoLite｜快速开始](https://www.egolite.ai/document/zh/docs/windows/quick-start) | 安装、接入宿主、配置与权限提示。 |
| E7 | [EgoLite｜公开 schema](https://github.com/citrolabs/ego-lite/blob/aa6659cf86bb3e0e16625baa1d5785bbad0e38f5/package/ego-browser/src/public-api-schema.ts) | 冻结 74 个公开条目，含属性和旧入口；逐行定位见接口映射。 |
| E8 | [EgoLite｜native-gate](https://github.com/citrolabs/ego-lite/blob/aa6659cf86bb3e0e16625baa1d5785bbad0e38f5/package/ego-browser/src/native-gate.ts) | 原生调用的并发边界；不能据此推出桌面源代码已公开。 |
| E9 | [EgoLite｜浏览器用例目录](https://github.com/citrolabs/ego-lite/tree/aa6659cf86bb3e0e16625baa1d5785bbad0e38f5/package/ego-browser/scripts/real-browser-e2e/cases) | 观察任务、输入、下载及嵌套页面的测试设计；本次未运行。 |
| E10 | [EgoLite｜Skills](https://www.egolite.ai/document/zh/docs/windows/skills) | 工作流沉淀与 Agent 使用方法；不等同于自动授权。 |
| E11 | [EgoLite｜公开仓库](https://github.com/citrolabs/ego-lite/tree/aa6659cf86bb3e0e16625baa1d5785bbad0e38f5) | 仓库、许可、harness 与独立桌面产品之间的边界。 |
| C1 | [CloakBrowser｜指定参考检出](https://github.com/CloakHQ/CloakBrowser/tree/539bc64cf89e90658f4b145e3abc9a1f80fea6fc) | 核对仓库范围、封装与许可证分层。 |
| C2 | [CloakBrowser｜二进制许可](https://github.com/CloakHQ/CloakBrowser/blob/539bc64cf89e90658f4b145e3abc9a1f80fea6fc/BINARY-LICENSE.md) | 核对 v1.3 中依赖声明、嵌入、修改、再分发与客户控制的区别。 |
| C3 | [CloakBrowser｜Node 包清单](https://github.com/CloakHQ/CloakBrowser/blob/539bc64cf89e90658f4b145e3abc9a1f80fea6fc/js/package.json) | 封装版本、运行时下限与可选依赖范围。 |
| H1 | [Electron｜WebContentsView](https://www.electronjs.org/docs/latest/api/web-contents-view) | 多视图、布局与网页内容的归属。 |
| H2 | [Electron｜Session](https://www.electronjs.org/docs/latest/api/session) | 持久和内存分区、下载及站点权限。 |
| H3 | [Electron｜Security](https://www.electronjs.org/docs/latest/tutorial/security) | 远程网页、IPC 来源、新窗口及权限安全边界。 |
| H4 | [Electron｜Debugger](https://www.electronjs.org/docs/latest/api/debugger) | 调试会话中断与 DevTools 互相影响的风险。 |
| H5 | [Electron｜WebContents](https://www.electronjs.org/docs/latest/api/web-contents) | 焦点、导航、事件、渲染进程异常与销毁。 |
| H6 | [Chromium｜Windows 构建](https://chromium.googlesource.com/chromium/src/+/HEAD/docs/windows_build_instructions.md) | 仅用于上游 Chromium 自编译路线的工具链与可用磁盘要求。 |
| H7 | [Electron｜Chrome 扩展](https://www.electronjs.org/docs/latest/api/extensions) | 只覆盖部分 Chrome API；不等同于完整商店兼容。 |
| H8 | [Chrome｜调试与用户资料](https://developer.chrome.com/blog/remote-debugging-port) | 默认用户数据目录的调试限制；不直接接管用户日常浏览器。 |
| D1 | [Open Ego｜本项目设计](02-architecture.md) | 安全策略、恢复机制、排期与验收数字是方案或目标，不是竞品事实。 |

## 可移交范围

本地目录包含独立上游检出和规划材料。交付压缩包仅含 README、五份章节、三张 CSV 和一份工作簿，不含上游源代码、浏览器程序或用户数据。离线解压后请从 README 进入；其中指向 CloakBrowser 子目录的链接只在原工作区可用，在其他设备请查看 C1。工作簿为计划快照；CSV 与文档是原始清单，后续应在统一源头更新再同步。
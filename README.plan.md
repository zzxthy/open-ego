# Open Ego | Windows 产品与工程计划

版本 0.1 · 2026-12-16 UTC · 目标：对齐 ego(lite) 的 Windows 用户工作流和公开自动化接口。当前产物是立项依据、参考源码与验收计划，**不是已实现的浏览器**。

## 一个能决定项目方向的演示

用户在个人页面连续输入，同时让两个本地 Agent 在不同的任务空间中，使用用户授权的同一测试账号，分别查找记录并下载报告。一个任务进入人工验证，用户接手、修改筛选条件并交还。两个 Agent 只保留指定结果页，用户打开的页面仍在，前台输入、焦点和剪贴板没有意外变化。所有数据来自本地模拟站点。

先验证这个场景，再决定是否长期维护自己的 Chromium 分支。并行、权限和可接管性是首要指标，单次打开一个浏览器窗口不能证明上述体验成立。

## 现在已经有了什么

- Windows 目标：`D:\projects\self\open-ego`。本项目文档与上游分开放置；[CloakBrowser](CloakBrowser/) 是官方 main 分支深度 1 的独立参考检出。验证时 HEAD 与 origin/main 一致，为 [539bc64](https://github.com/CloakHQ/CloakBrowser/commit/539bc64cf89e90658f4b145e3abc9a1f80fea6fc)。没有安装浏览器、下载专有二进制、启动仓库脚本或改动其跟踪文件。
- 公开接口依据：[EgoLite aa6659c](https://github.com/citrolabs/ego-lite/tree/aa6659cf86bb3e0e16625baa1d5785bbad0e38f5) 与 12 月 14 日更新记录。把接口定义、版本变化、Windows 实测分开。尚未在本机运行两款浏览器或验证任何拟建功能。
- Windows 环境实查：Git 2.55.0.windows.3，Node 22.23.2，D 盘为 NTFS。克隆后可用约 565 MiB（会波动），只适合本轮源码和文档；下一步先为依赖、缓存、安装包及回滚准备独立空间，不自动清理用户文件。

## 按这个顺序读

1. [选型与许可](docs/01-foundation.md)：能基于 CloakBrowser 做什么，哪些必须独立实现。
2. [架构与控制协议](docs/02-architecture.md)：进程边界、状态机、模型、接口和失败恢复。
3. [实施路线和估算](docs/03-roadmap.md)：首周实验、依赖、分工、每阶段退出条件。
4. [Windows 验收方案](docs/04-validation.md)：可复现实验、失败处理和发布标准。
5. [来源与版本索引](docs/05-sources.md)：核对证据边界与固定提交。
6. [可筛选工作簿](docs/Open-Ego-Plan.xlsx)：先筛「功能矩阵」的 M0/M1，再查看对应的 SDK 条目和验收编号。另有 [功能 CSV](docs/feature-matrix.csv)、[接口 CSV](docs/sdk-coverage.csv) 与 [验收 CSV](docs/test-cases.csv)，方便导入任务系统。

**开工决策：** 将 CloakBrowser 封装作为独立的参考适配对象，项目核心由 Open Ego 持有。先验证用户自有环境和授权范围；发行版默认走标准 Chromium 宿主，未取得适用授权前不嵌入或分发 CloakBrowser 二进制。不做验证码绕过、跨浏览器密钥提取、向 Agent 暴露原始登录凭据或无边界调试控制。
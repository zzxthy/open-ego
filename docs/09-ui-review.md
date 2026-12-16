# 09 · Windows 交互与界面评审

## 参考的是什么

使用公开 [Windows Space](https://www.egolite.ai/document/zh/docs/windows/space)、[Quick Start](https://www.egolite.ai/document/zh/docs/windows/quick-start)、[更新记录](https://www.egolite.ai/zh-cn/changelog)、[多空间示例](https://www.egolite.ai/article/web-scraping-with-playwright) 和 [空间切换演示](https://www.egolite.ai/solutions/browser-testing-e2e-testing)。没有把官方应用、品牌图标、截图或动图打进安装包。首页、Atlas 示例站、配色适配、状态文本与图标是 Open Ego 自己的实现。

**结论：主要操作模型已经有跑通的实物，不是官方逐像素或逐帧等价证明。** 公开图片可以判断相对布局和明显视觉状态，不能给出官方完整的命中范围、计时常量和内部窗口语义。只有在同一官方 Windows 版本、同一显示器/缩放/字体和同一示例页的并排基准下，才能签署严格对齐。

## 真机证据

以下均来自独立测试资料与自建站，无桌面其他应用截图。窗口套件使用真实应用入口，分别读取自身窗口、子页与悬浮层的原生渲染帧，根据实际 DIP 范围和层级合成，原始范围见同名 JSON。它不测量 Windows 系统合成器、鼠标指针或外部程序遮挡。

| 对照场景 | 当前结果 | 证据 |
| --- | --- | --- |
| 首次选择 | 允许关闭浏览历史和稍后导入，未调用真实剪贴板、真实媒体权限或第三方服务 | [首次窗口](../reports/first-run.png) · [偏好复核](../reports/preferences.json) |
| 首页及普通标签 | 浅/深色、顶部两行、地址与空间计数。首页不使用他人品牌 | [浅](../reports/ui/01-home-light.png) · [深](../reports/ui/01-home-dark.png) |
| 空间总览 | 中间数量与筛选，横向卡片、活动描边、添加入口；等待任务使用手掌图标而不是暴露敏感页面 | [概览](../reports/ui/02-spaces.png) · [含等待状态](../reports/ui/11-spaces-waiting.png) |
| 运行中 | 蓝色地址和标签区域、边缘点阵、深色半透明底栏、状态和接管/停止按钮 | [浅](../reports/ui/03-active-light.png) · [深](../reports/ui/03-active-dark.png) |
| 请求授权与接管 | 确认来源和能力；等待时遮住操作、由本人主动接管；底栏可拖动 | [批准面板](../reports/ui/10-permission.png) · [等待](../reports/ui/04-waiting.png) · [接管](../reports/ui/05-manual.png) |
| 原页交还 | 未完成人工确认时保留暂停；完成并显式交还后重验，继续使用同一原生页面和输入状态 | [交还后](../reports/ui/06-resumed.png) · [UI04 事件证据](../reports/ui-e2e.json) |
| 录制、工件与任务输出 | 录制状态持续可见；产物显示摘要、体积和操作；工作流可核对实际行键 | [录制](../reports/ui/08-recording.png) · [工件](../reports/ui/09-downloads.png) · [结果](../reports/ui/17-workflow-result.png) |
| 纵向、窄屏及辅助面板 | 固定与分组；窄屏改两列，不把聚焦布局挤出窗口 | [纵向](../reports/ui/12-vertical.png) · [窄屏](../reports/ui/14-narrow.png) · [两列](../reports/ui/15-narrow-spaces.png) · [侧栏](../reports/ui/13-sidebar.png) |
| 设置、书签、主题扩展 | 高对比度覆盖自定义颜色；访客不展示个人资料、授权和工作流 | [设置](../reports/ui/07-settings.png) · [书签](../reports/ui/16-bookmarks.png) · [导入预览](../reports/ui/19-bookmark-preview.png) · [主题](../reports/ui/18-local-theme.png) |
| 可移植设置与资料移除 | 书签之外的选项默认不选；移除前区分各类记录及占用空间，仍在使用时不能确认 | [选项](../reports/ui/20-portable-options.png) · [移除影响](../reports/ui/23-profile-impact.png) |
| 侧栏的两次确认 | 先审查实际将发送的选区和请求，再确认发送；回环测试只向内存替身发送，回复有独立状态 | [发送预览](../reports/ui/21-local-preview.png) · [分段回复](../reports/ui/22-local-reply.png) |
| 复用建议 | 即使出现本机建议也只提供预览入口，不代替用户执行。关闭后清除统计 | [两次成功后的建议](../reports/ui/24-workflow-learning.png) |

UI13 另在真实第二窗口验证个人标签页迁移，保持同一页面、同一文档，跨窗导航新增次数为零，未提交草稿、会话和历史不丢，后续弹窗属于新窗口。任务页不能借此脱离授权边界。UI14 验证切走后原页录制立即收尾。UI03 只在测试页验证离屏静音视频回放时临时模拟前台，完成后恢复；不会改变正式应用的后台节流策略。

默认与 [一次性软件渲染](../reports/ui-software.json) 的窗口套件分别通过 16/16，各自保存 26 份取景。常规窗口的 26 张图片均来自默认分支，首次选择另用独立空白资料采集一张。人工查看了控件层级、遮挡、按钮是否可读、窄屏布局和状态信息；不将不同 GPU 输出假设为像素相同。

## 尺寸、时序与回归

实测对象为 Open Ego 自己的主窗，正常测试内容区域 1280 × 820 DIP；缩窄至 820 × 600 DIP。不同 Windows 缩放下的像素尺寸不同，不能简单用像素宽度比较。

| 检查 | 本机构建结果 |
| --- | --- |
| 顶部区域 | 总高 82 DIP；标签行 40，标签高 34，地址工具栏 42，地址输入区 33。书签栏另加 31 |
| 空间概览 | 宽屏三列、窄屏两列；活动描边 3 DIP。概览入场 230 ms，卡片 255 ms，依次延迟，减少动态效果时为零 |
| 控制条 | 正常 415 × 62 DIP，底边 22 DIP，入场 190 ms；人工态缩小拦截区域，允许本人操作原页 |
| 接管时序 | waiting → manual → running → cancelled。未验证完成时尝试交还必须失败；重复挑战事件只进入一次等待 |
| 快捷键与缩放 | UI08 用实际窗口按键切换；100/125/150/200% 两组尺寸实测布局，参见 [dpi.json](../reports/dpi.json) |
| 保护与无障碍 | 减少动画、键盘切换、可读状态文字、手动高对比度。Windows 辅助功能树已核对六种状态。尚未完成读屏、系统高对比主题、多显示器及物理输入法长测 |

### 交还错误与修复

旧版 3329926ef5 在提前交还失败后，立即完成人工确认并再次交还，状态已恢复但顶部仍会短暂保留旧的“需要你完成验证”。同一个新断言在旧版 [复现失败](../reports/ui-negative-33299.json)，在 a9dd6ea894 的默认和软件渲染窗口均通过：由交还状态变化立即清除旧文本，而非等待 4.3 秒提示超时。人工态的警示与操作条有约 3.16 DIP 间距。交还后原文档会话证明、原生页面标识、等待与取消顺序均由 UI04 复核。

### 实际渲染帧，不只检查 CSS 配置

单独执行 `node tests/runtime.cjs tests/motion-worker.cjs --qa --demo`。测试只对隔离的应用外壳和控制层暂时放宽离屏计时节流，结束后还原。页面先确认原生位置、非空画面和命中目标；绘制尚未就绪时只重读帧，不重放操作。采样数据来自 Chromium 的动画事件、逐帧样式和实际命中，而非系统桌面摄像。测试不会覆盖系统的减少动态效果设置。

- 三次独立观察：概览各采到 24 个渲染回调，边缘渐入各 30 个。采样窗约 483 ms；这不是显示器帧率。概览从放大和半透明收束为稳定帧；三张卡延迟 0/30/60 ms，入场各 255 ms。边缘恢复渐入 200 ms，指针与边缘点阵有独立节奏。
- 等待时遮罩命中，接管后仅底部宽度不超 512、高 104 DIP 的控制层保留；“交还”和“停止”的中心点命中对应按钮。切到另一空间再返回也不复现旧警示。关闭动效后概览、卡片、边缘、点阵、指针和面板均不再运行动画，控制与键盘仍可用。
- [本次门禁](../reports/motion.json) · [观察一](../reports/motion-observed-1.json) · [观察二](../reports/motion-observed-2.json) · [观察三](../reports/motion-observed-3.json)。这些是本应用内部证据，不是与 EgoLite 对照的官方样本。

### 本轮 Windows 增量

- 首次运行依次检查[介绍](../reports/first-intro.png)、[隐私](../reports/first-run.png)、[导入](../reports/first-import.png)。三页都有进度标识，后两页可返回；导入不作为使用前提。查看「已关联的资料库」和「仅在此设备上」两组时，锁定的资料出现独立 PIN 入口，空组隐藏。见[资料分组](../reports/ui/39-library-groups.png)、[添加或导入](../reports/ui/38-add-or-import.png)。
- [多排固定页](../reports/ui/37-pinned-rail.png)：W23 分别在 1160 和 820 DIP 窗宽中检查 8 个固定页是否可见、点击中心可达、首项阴影和横向溢出；按向下键只移动焦点，按 Enter 才切换。W24 则检查符号头像、导入目标和写入数。W07 在拖放后等待卡片重排动效结束并核验按钮中心可点击，避免误选仍在移动的相邻卡片。见 [W23–24](../reports/tab-consent.json)。
- [悬停菜单](../reports/ui/25-switcher.png)、[固定页重开](../reports/ui/26-reopened.png)、[资料管理器](../reports/ui/27-profile-manager.png) 和 [迁移前核对](../reports/ui/28-migration.png)：悬停与排序、敏感页隐私、同页标识、独立权限、文件预览和撤回由 W01–09 分别测试。
- [加密目录](../reports/ui/29-sync-data.png)、[冲突保护](../reports/ui/30-sync-review.png)、[扩展](../reports/ui/31-extension.png)、[启用后](../reports/ui/32-reading.png)：只用虚构资料；查看手动同步类别、冲突禁用和独立页面样式，不据此推断云服务接通。
- [选区去敏](../reports/ui/33-offline-preview.png)、[原文回答](../reports/ui/34-offline-result.png)、[只读授权](../reports/ui/35-user-page.png)、[标签颜色](../reports/ui/36-tab-chrome.png)：图中正文为合成样例，去敏作用于助手草稿。W17 在离屏窗口的本机示例页中临时禁用后台节流，使用窗口输入接口发送一次右键按放，在 DOM 收到 mousedown、mouseup、contextmenu 后核验主 frame 的原生菜单事件，再调用「添加到聊天」。成功路径没有手发菜单事件，不把拦截菜单绘制与程序触发命令算作人工点击。另用五个合成反例（密码类型、编辑中、非对应 frame、空白和受保护页面）核验未增加草稿。W20 的合成跨窗手势也不是物理鼠标证据。
- 早期三次观察与旧版失败样本只证明历史行为。当前控制条的开始扫光、结束淡出、底部暗角及减少效果的实测以 [本次新增实窗检查](../reports/desktop-alignment.json) 为准。对照规则见 [逐状态复核](14-reference.md)。

### 本次人工看图的范围

按 [默认窗口记录](../reports/ui-e2e.json) 的 26 张和上述 Windows 增量 15 张检查缩略图，再回看容易误判的原始尺寸。合计 41 张，不把同目录的旧版底图和透明图层算进本批。四档八状态采集另有独立记录；两组有重复场景，不能当作不同功能相加。

- [窄屏概览](../reports/ui/15-narrow-spaces.png) 中，第二排卡片低于首屏底边，右侧有纵向滚动条；上排任务状态和标题仍完整。不能把两列布局写成“全屏无需滚动”。[窄栏](../reports/ui/37-pinned-rail.png) 是两排各四个固定入口，普通标签和新建入口在下方。真实触控板、拖出窗口与跨屏移动还需单独复核。
- [固定页重开](../reports/ui/26-reopened.png) 和[横排标签](../reports/ui/36-tab-chrome.png)中，主页面和框架内的 `undefined:undefined:undefined` 是[交互实验室](../fixtures/site.cjs)故意输出的三个接口可见性检查值，不是浏览器漏填标题。它们用于核验页面看不到宿主对象；正式展示接管流程应使用人工确认演练页，不拿实验室当品牌首页。
- [摘录预览](../reports/ui/33-offline-preview.png) 的示例原文故意保留虚构邮箱和示例敏感片段；右栏发送前草稿显示替代标记。去敏不覆盖左侧网页，也不会自动处理用户自己的截图。实际业务审查用图需要另行确认内容。

### Windows 原生辅助功能复核

初测使用本机 [UI Automation](https://learn.microsoft.com/en-us/dotnet/api/system.windows.automation.automationelement?view=windowsdesktop-10.0) 和 [Electron 原生辅助功能支持](https://www.electronjs.org/docs/latest/tutorial/accessibility)，查询范围只限于自有演练窗口。两轮反例分别记录了[离屏窗口内按键未完成](../reports/accessibility-probe-negative-66420.json)与[控件撤销缺陷](../reports/accessibility-probe-negative-66420b.json)。后者发生在应用已显示取消、原生视图已隐藏时：辅助功能接口仍给出可见和可用的接管、停止按钮，不能只依靠截图验收。

新修订同步隐藏原生层、清空命中范围，并在文档侧禁用和移除控件；延迟命令还要复核当前空间、标签、授权代次和可见性。[本批记录](../reports/accessibility-window.json) 按首页、概览、等待、人工、运行、取消六个状态读取窗口树。接管和交还分别检查 Tab、Shift+Tab 和窗口内 Enter，停止后任务控件已退出窗口树，过期动作被拒。人工确认由本机示例页的单次输入完成，首次绘制临时放开测试节流，随后恢复。没有发送全局按键、调用系统点击、读取其他窗口或实际播放语音。

本次还用同一采集器为两版重拍 4 × 8 状态。逐张查看本版的主窗、概览与控制条：受保护任务在概览只显示接管占位，未暴露验证页；人工态不再保留全页遮罩；提前交还时提示在操作条上方，不盖住按钮；恢复后提示移除，结束后操作条移除。见 [两版图像和动效记录](14-reference.md)。以上均是本项目内部对照。

### 逐帧签署前的复核步骤

1. 使用用户已批准的官方安装与匹配版本，固定相同 Windows 主题、DPI、窗口矩形、示例数据和字体。仅使用无敏感内容的本地样例。
2. 分别进首页、概览、运行、等待、接管、交还、停止；复核交互入口、聚焦顺序、回退行为、关闭提示、窗口边界与状态可见性。
3. 记录总时长、首帧与稳定帧时刻、点击命中范围、遮罩是否在人工态释放。工作区外焦点、系统剪贴板和真实权限提示需使用独立观察手段，不能推论自应用单元测试。
4. 对每项区分用户要求的一致行为、独立品牌差异和当前缺口。没有基准的项保留“待核对”，不以 CSS 常量相似代替通过。
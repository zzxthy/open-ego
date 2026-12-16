# 14 · 同窗口截图、动效及预期对照方法

**读法**：这里是 Open Ego 自身的 Windows 采集基准和给评审人员使用的对照工具。当前没有授权的同机官方 Windows 样本，下面的数值只属于 Open Ego。看到 `passed` 只说明本机路线、图像或工具自检通过；它不是两套产品视觉一致的证书。

## 本批采集

[四档总表](../reports/visual-check.json) · [测量工具自检](../reports/visual-metrics.json) · [其他窗口和主题](09-ui-review.md)。在同一台 Windows 10.0.26300、zh-CN、明亮主题、已启用动效和同一份 Atlas Local v1 自建数据上，保持主窗内容区 1120 × 760 DIP。字体回退顺序为 Segoe UI Variable Text、Segoe UI、Microsoft YaHei UI、sans-serif。按进程指定缩放，并用真实内容区校准边框差异；没有修改 Windows 设置或把图像缩放到相同尺寸。

| 缩放 | 原图像素 | 原始几何、事件与每张图的 SHA-256 |
| --- | --- | --- |
| 100% | 1120 × 760 | [记录](../reports/visual-6708b9bbeb/100/visual.json) |
| 125% | 1400 × 950 | [记录](../reports/visual-6708b9bbeb/125/visual.json) |
| 150% | 1680 × 1140 | [记录](../reports/visual-6708b9bbeb/150/visual.json) |
| 200% | 2240 × 1520 | [记录](../reports/visual-6708b9bbeb/200/visual.json) |

在 [离线评审页](../reports/index.html) 可直接查看全部 32 张原图。以下按一次接管的完整过程说明 100% 的八个状态：

| 状态 | 操作与验收要点 |
| --- | --- |
| [首页](../reports/visual-6708b9bbeb/100/home.png) | Ctrl+L 聚焦地址栏。后台任务开始，不切走个人空间。 |
| [概览](../reports/visual-6708b9bbeb/100/overview.png) | Ctrl+Shift+S 进入三卡片视图，检查活动描边、运行预览、受保护等待占位和加号。 |
| [运行](../reports/visual-6708b9bbeb/100/running.png) | 点击运行卡，显示蓝色边缘、角标及操作条。 |
| [等待](../reports/visual-6708b9bbeb/100/waiting.png) | 选中明确请求人工操作的演练任务，状态为等待，页面不再接受任务动作。 |
| [接管](../reports/visual-6708b9bbeb/100/manual.png) | 本人接管，移除全页遮罩，只保留底部控制区；原生页面与标签 ID 均不变。 |
| [提前交还](../reports/visual-6708b9bbeb/100/notice.png) | 验证未完成，显示一次提示并保持人工态。模拟由本人在演练站点确认后仍不自动恢复。 |
| [恢复](../reports/visual-6708b9bbeb/100/resumed.png) | 点交还并继续，重验页面，移除旧提示；任务仍在同一原生页面。 |
| [完成](../reports/visual-6708b9bbeb/100/finished.png) | 任务结束，控制层完成退出动效后移除，原页面保留。 |

只读取本应用自有测试窗口、页面和控制层，按它们在内容区中的位置合成；不截其他软件或系统桌面。等待和运行时控制层覆盖 1120 × 678 DIP 页面区，接管和提前交还时缩为 512 × 104 DIP，控件面板高度 62 DIP。实际 hit 字段表示目标中心点是否命中该控件或其子元素。覆盖范围不等于实体屏幕的边框和标题栏。

## 动效与输入

下表取自 Chromium 的动画结束事件和当时的计算样式。绘制帧、命中与提示时序另见 [动效检查](../reports/motion.json)、[桌面交互](../reports/desktop-alignment.json) 和 [接管检查](../reports/ui-e2e.json)。这是 CSS 动画时间，不是操作到绘制的总时延，也不是显示器刷新率。

| 事件 | 时长（ms） | 缓动 |
| --- | ---: | --- |
| overview 概览进入 | 230 | cubic-bezier(0.19, 0.83, 0.2, 1) |
| cardin 卡片进入 | 255 | cubic-bezier(0.19, 0.83, 0.2, 1)，前三张延时 0 / 30 / 60 ms |
| rise 操作条出现 | 190 | cubic-bezier(0.18, 0.79, 0.26, 1.13) |
| open 边缘渐入 | 200 | ease-out |
| sweep 扫光 | 560 | cubic-bezier(0.18, 0.67, 0.26, 1) |
| depart 结束淡出 | 185 | cubic-bezier(0.2, 0.62, 0.48, 1) |

通过应用窗口的浏览器事件接口输入按键和点击，窗口测试内设置的页面切换与演练确认均明确记录。不能将合成拖放、直接调用应用命令、通过程序注入到测试窗口的右键按放事件或自动检查示例页当作实体键鼠/产品实录。还应在授权测试桌面复核多屏、输入法、屏幕阅读器、高对比度和真实系统焦点。

## 新旧 Open Ego 的实测差异

[交互式逐图核对](../reports/visual-review-6708b9bbeb.html) · [原始差异数据](../reports/visual-history-6708b9bbeb.json) · [旧版同采集器复拍](../reports/paired-66420c4350/visual-check.json) · [旧版首次原件](../reports/visual-previous-66420c4350.json)。**对照的是本项目上版 `66420c4350` 与当前 `6708b9bbeb`，不是 EgoLite。**

### 为什么重新拍了旧版

当前构建的[首次独立采集](../reports/visual-negative-6708b.json)在第六帧后停止。人工确认后网址已经改变，但页面还没完全载入，应用拒绝交还并返回 `PAGE_NOT_LOADED`，采集器却把地址变化视为成功，因此在等待“运行”时超时。这次采集没有生成八帧合格结果。

修正后，采集器只对演练页注册导航提交和加载完成信号；确认一次后检查当前标签、原生页面、文档状态与控制权，这些条件符合预期且控制仍归本人，才点一次交还。它不会重放点击、重新访问原页或跳过保护检查。采集器版本改变后，不能仅把新图和上一轮旧图直接相减。因此，另取完整摘要一致的旧应用文件，用和当前相同的工具、输入与手势重新采集。旧的原始记录保留不动，复拍放在独立的 `paired-66420c4350` 目录。两组各 32 张，一共 64 张。

比较器先校验应用身份、采集工具、按钮路线、操作系统、DPI、主题、语言、字体、动效偏好和夹具版本，逐图核对原始 PNG 尺寸和 SHA-256。它不自动裁剪、缩放、清除品牌、遮盖临时端口或忽略不同区域。离线浏览器中的并排图可自适应窗口，数字始终取原始分辨率；划线比较和差值层只用于定位，不能在显示器上反推原始像素差。

### 32 对画面和 24 组动效

- 228 个控件的位置与大小最大变化为 **0 DIP**，没有缺少控件或中心命中结果变化。四档共 24 组动画结束事件的时长与缓动相同，未记录到缺项。这个结论只覆盖列出的对象与事件，不含桌面外框、真实输入延迟或每一个显示帧。
- 四通道中任一通道绝对差达到 12/255 计入下表，分母为对应原图像素数。差异最大的 100% 概览有 **4,393 / 851,200 像素**达到阈值。按左上角起的 6 列 × 4 行分区，4,368 个落在第一、二行的第三、四列，另 25 个在第一行第五列。查看[上版概览](../reports/paired-66420c4350/visual-66420c4350/100/overview.png)与[本版概览](../reports/visual-6708b9bbeb/100/overview.png)，中间运行任务的预览比例和标题栏地址不同。放大[上版 150% 等待页](../reports/paired-66420c4350/visual-66420c4350/150/waiting.png)与[本版](../reports/visual-6708b9bbeb/150/waiting.png)，地址中临时端口和底部点阵亮度不同。未将这些变化算作零差异。

| 缩放 | 首页 | 概览 | 运行 | 等待 | 接管 | 提前交还 | 恢复 | 完成 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100% | 0% | 0.516% | 0.046% | 0.074% | 0.027% | 0.024% | 0.030% | 0.024% |
| 125% | 0% | 0.012% | 0.191% | 0.317% | 0.032% | 0.038% | 0.040% | 0.031% |
| 150% | 0% | 0.011% | 0.211% | 0.333% | 0.031% | 0.032% | 0.031% | 0.023% |
| 200% | 0% | 0.007% | 0.031% | 0.118% | 0.021% | 0.023% | 0.019% | 0.017% |

```powershell
node tests/runtime.cjs tools/compare-reference.cjs --prior-open-ego=66420c4350 --matched-retake
node tools/review-pair.cjs --verify
```

第一条从两组同采集器原图重新计算，已有同名结果时只核对，不覆盖。第二条核对离线审查附件与采集输入。[附件测试](../reports/visual-review-6708b9bbeb.json) 在隔离的本地 Chromium 窗口检查 64 张图片、三种查看方式、滑杆 0/50/100% 以及三档窗宽。需要重新验证布局时，运行 `node tests/runtime.cjs tools/review-pair.cjs --preview`；加 `--build` 代替 `--preview` 时通过检查才写入本构建附件，不覆盖既有不同文件。模板与官方样本的入口在下方，彼此独立。

## 为什么仍没有官方像素结论

[Windows 快速开始](https://www.egolite.ai/document/zh/docs/windows/quick-start) 的公开样例有 1410 × 872 的图像，另有 1350 × 734 和 1920 × 1044 的不同构图。[站点场景示范](https://www.egolite.ai/solutions/browser-testing-e2e-testing) 的切换动图是 macOS 画面（1892 × 1080、194 帧、约 3.88 秒）。这些素材可以指示布局与状态，不具备相同操作系统、版本、窗口和缩放条件。未将它们重采样为基准，也不将官方素材并入源码包。

## 对照工具

先在项目根目录运行：
```powershell
node tools/visual-check.cjs --verify
node tests/runtime.cjs tools/compare-reference.cjs --check
node tests/runtime.cjs tools/compare-reference.cjs --template
```

1. 若是新构建、尚无对应的截图目录，先运行 `node tools/visual-check.cjs`。已有同一摘要的目录不会覆盖。`--verify` 复查四档 JSON、PNG 尺寸和内容哈希。`--check` 解码 32 帧，另测试单像素差、偏移、大小、DPI、系统版本和缺失元素；同图对比只用于验证工具。
2. `--template` 在临时 QA 目录打印一个空白 `manifest.json` 的位置。取得授权后，将该模板复制到 `%LOCALAPPDATA%\OpenEgoDev\approved-reference\样本名`。样本名只允许英文、数字、下划线、连字符，首位字母或数字，最长 46 字符。
3. 由具有观察权限的人员填写真实版本 `clientVersion`、`licensedReference`、`sameWorkstation`、`sanitized`，并如实记录每档的环境、手势顺序、程序版本及几何；不能直接把候选值当作已观察。使用 Atlas 本地夹具，禁止放入真实用户数据、账号名称、凭据或其他应用窗口。
4. 每档独立子目录 `100`、`125`、`150`、`200`，每档使用上述八个英文状态 ID 命名 8 位 RGB/RGBA PNG，如 `100/manual.png`。参考图缺失、窗口大小不同或环境参数不同都会停止。不要缩放、拼凑、镜像、消除差异或以本项目截图代替官方样本。
5. `states[].targets` 中的元素键采用观测记录的标签（如 `#take`），按内容区绝对 DIP 填 `x,y,w,h,hit`。`timing` 按上表英文事件填 `durationMs,easing`，不可确认的几何或时间留空。`steps` 必须与实际记录路线一致，不能为通过检查而改写动作历史。
6. 使用 `node tests/runtime.cjs tools/compare-reference.cjs --reference=Sample1`。结果仅在临时 QA 目录生成，状态是 `measured-not-approved`。它列出全图通道差、差异达 12 与 48 的像素、6×4 区域、控件偏移、命中与动画差；无数据时标出缺失，不作零差。动态时钟、临时端口和文本内容也可能产生真像素差，应结合原图人工解释，不能凭汇总比例签字。

评审签署至少记录：候选与参考版本、硬件/系统/缩放、操作步骤、发现的差异、对任务的影响、是否接受、修复修订和相同条件的回归结果。未提供参考样例时，此项保持待验。

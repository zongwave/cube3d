<p align="center">
  <img src="assets/logo.png" width="120" alt="Cube3D logo">
</p>

# Cube3D · 浏览器 3D 魔方

内置 **CFOP（速拧，默认）** 与 **LBL（分层法）** 两套求解器。纯前端、无构建框架，`index.html` 为单文件产物。

**在线试玩：** https://zongwave.github.io/cube3d/

## 朝向与标记

- 复原态、打乱和三维视图统一使用 **WCA 观察朝向：白上、绿前**（WCA 4d1）。
- 白面中心块（U 中心）绘制 `zongwave` 标记；标记只属于渲染层，贴纸的颜色身份仍由 `U/D/R/L/F/B` 面字母决定，不参与求解判定（WCA 3l1：logo 只在中心块）。
- 键盘 `u/d/l/r/f/b`、打乱序列、自动复原动画和 3D 视图共用同一套面字母，不存在 U/D 键互换或“U 转底层”的映射。

## 操作

| 操作 | 功能 |
| --- | --- |
| 小写 `u d l r f b` | 对应面顺时针转 90° |
| `Shift + u/d/l/r/f/b` | 对应面逆时针转 90°（例如 `Shift+r` = `R'`） |
| 鼠标左键拖拽 / 单指拖拽 | 旋转视角（yaw / pitch） |
| 滚轮 | 缩放 |
| 双击画布 | 复位视角 |
| 点击小面 | 高亮该小面所属外层，并出现两个弧形箭头 |
| 点击弧形箭头 | 顺时针 / 逆时针转动该外层 |
| `S` | WCA Random State 打乱（20–25 步左右，记录序列，可复制分享链接） |
| `Space` | 自动演示中：暂停 / 继续；单步模式（单步 / 上一步 / 跳转后）：执行下一步 |
| `→` | 单步：进入教学演示并执行下一步 |
| `←` | 上一步：回退一步（停在单步/暂停模式） |
| `Backspace` | 撤销 |
| `H` | 打开 / 关闭帮助 |

按钮还提供：打乱、自动复原、暂停/继续、上一步、单步、0.25×–4× 调速、进度条、撤销/重做、重置、音效开关、跳过打乱动画、摄像头录入（见下文）。

## 项目结构

```text
cube3d/
├─ index.html          生成物，双击即可运行
├─ bench-out/          实测数据（10,000 局 JSONL + 汇总 + Pareto + 分阶段耗时）
├─ src/
│  ├─ model.js         纯魔方状态机（26 cubie，Singmaster 走法，白上绿前）
│  ├─ solver.js        LBL 阶段求解器（白十字 190,080 状态 BFS 表）
│  ├─ solver_cfop.js   CFOP：Cross / F2L / 1-look OLL / 1-look PLL
│  ├─ lesson.js        教学层：Cross/F2L/OLL/PLL 分组、目标块/槽位、公式 token、视图状态
│  ├─ camera.js        摄像头录入：颜色分类/3 通道白平衡与 Lab/HSV 标定、3×3 采样、面检测、朝向映射、合法性校验、合成帧
│  ├─ scramble.js      WCA Random State（两阶段 Kociemba）
│  ├─ render.js        Canvas 2D 手写 3D 渲染（透视投影 / 画家算法 / 拾取）
│  └─ app.js           UI、动画、计时、输入、音效、URL
├─ tools/
│  ├─ build.py         仅标准库，拼装单文件 index.html
│  ├─ gen_ll_tables.js 末层表生成脚本（严格 F2L 保持校验，失败即 fail-fast）
│  ├─ ll_verify.js     严格校验辅助（F2L 块身份/位置/朝向、朝向无关性）
│  ├─ cfop_bench.js    确定性多种子基准（HTM/STM/QTM、分阶段、Pareto）
│  ├─ camera_blind_bench.js  合成/模拟盲测基准（blind 20270101 + holdout 20270307；多设备/偏色/混合光/反光/贴纸印刷；global-wb/legacy/general 对照）
│  ├─ deploy_check.js       发布收口校验（Pages build commit == HEAD、线上 index.html 字节/SHA/cube3d-build 戳 == 本地、用户站镜像一致）
│  ├─ camera_real_eval.js    真实照片离线盲测承接工具（JPEG/PNG/BMP/PPM/RGBA JSON + 人工真值 facelet + uploadMaxSide 模拟上传缩放；tests/samples/set1|set2 两组真实照片 fixture；与盲测同一套指标）
│  ├─ golden_shadow_eval.js Golden Reference 影子模式 A/B 评估（中心块 profile + 48 非中心色块 shadow 评分；baseline vs golden；可叠加受控亮度/色温扰动）
│  ├─ jpeg_decode.js        纯 Node 无依赖 baseline JPEG 解码器（SOF0/8-bit/Huffman/4:4:4·4:2:2·4:2:0）+ 双线性缩放（镜像网页上传 maxSide=360）
│  └─ e2e_smoke.js     可选：无头 Chrome/Edge 冒烟（/cube3d/ 子路径 + 假摄像头设备，CDP，无 npm 依赖）
├─ tests/              node 自跑测试（176 项；含 tests/auto_capture.test.js 自动取景拍摄与 tests/samples/set1、tests/samples/set2 两组真实相机照片 fixture）
└─ .github/workflows/  CI（LL 表重建校验 + 测试 + index.html 一致性）
```

## 求解器要点

- **LBL**：白十字 → 一层角 → 中棱 → 顶十字 → OLL → PLL，阶段化搜索，每步带 `stage` 与 `formula` 标注；实测 200 局平均约 **111 步**。
- **CFOP**：
  - Cross 使用白十字 190,080 状态 BFS 最优表；
  - 枚举最优十字及最多多 4 步的候选，用“前两组 F2L 代价”筛选，最多完整评估 48 个候选，做 XCross 式的交叉/首组联合择优；
  - F2L 预验证 41 个标准 case，穷举 24 种槽位顺序，并对每个十字候选评估全部不同末层状态（最多 24 个）；F2L 步骤附带 `slot` 教学标记（`URF/UFL/UBL/UBR`，纯附加元数据，不影响求解结果）；
  - OLL/PLL 使用 1-look 表（标准 OLL/PLL 公式先转写为纯面转，再与 2-look 原子一起做 Dijkstra 生成），联合选择 AUF 与表项，使 AUF 可与前一转动合并；末层步骤带标准 OLL 1..57 / PLL Aa..Z 用例名（PLL skip 仅 AUF）；
  - 搜索热路径使用本地轻量状态操作（颜色键缓存、只复制 pos/rot、贴纸共享），同等耗时下搜索面扩大约一倍；该快速状态更新与权威 `CubeModel.applyMove` 有逐 cubie 差分测试（见「验证」）；
  - 搜索预算显式参数化：`minimal / fast / default / deep` 四档（`CubeSolverCFOP._setBudget()` / `_getBudget()`，字段 `crossExtra / crossCandLimit / planScoreSlack / maxPlans / f2lKeep / f2lWindow / llCandEvals`），默认 = `default`；可用 `tools/cfop_bench.js --pareto` 复测解长—耗时曲线；
  - 相邻同面转动会合并/消除，最终输出只含 `U D L R F B` 的 HTM 转动，无宽转 `RrUu`、无整体转动，因此 STM == HTM（基准脚本逐局断言）；
  - 简化前后的步骤映射显式输出：`rawSteps`（`simplifySteps` 之前的原始步骤，用户帧，带 `stage/formula/case/slot`）、`rawStages`、`stepMap`（每个简化步 ↔ 被折叠的 `rawIndexes`/`rawMoves`/来源 `stages`/`crossStage`/`merged`/`kind`）与 `cancelled`（净恒等消消组），供教学层与边界追溯使用；`moves / steps / stages / 1-look` 与之前完全一致（实测 250/250 逐字符相同，10,000 局回归指标不变）。
- 两套求解器返回结构同构（`ok / moves / steps / stages`），CFOP 阶段失败时返回原因并自动回落 LBL。

## 教学系统（CFOP 分阶段演示）

「自动复原」同时是分阶段教学演示：`src/lesson.js` 把一次求解结果（不改动求解本身）转换成教学结构，右侧「CFOP 教学」面板与画布目标块高亮同步展示。

- **四个阶段**：Cross → F2L（按 pair 分组 `F2L pair 1..4`）→ OLL → PLL；没有步骤的阶段（如 PLL skip）显示为「跳过」，并在 `lesson.skipped` 中记 `reason: 'skip'`，不伪造空组。
- **阶段边界契约（Issue #3）**：
  - 求解器在结果上追加 `rawSteps`（`simplifySteps` 之前的原始步骤，用户帧）、`rawStages`、`stepMap`（简化步 → 折叠的 raw 步 `rawIndexes`/`rawMoves`、来源 `stages`、`merged`、`kind`、`crossStage`）与 `cancelled`（净恒等抵消组）；官方 `moves / steps / stages / 1-look` 完全不变。
  - 教学层以 `rawSteps` 分组与演示（`lesson.source === 'raw'`，`lesson.sequence`），因此每个组的**组末离散状态严格满足该组完成条件**（`group.completion`）：Cross 组末 4 个白色棱块归位；F2L 组首目标槽位未解、组末角块 + 棱块归位且此前已完成的槽位保持已解；OLL 组只在该阶段确有步骤时出现，组末 8 个顶层块全部朝向正确；PLL 组末顶层 8 块全部归位（最后一组结束即全复原）。不再有「本组或下一组完成均可」的容忍窗口。
  - **公式 token 一一对应**：组内按公式 run 切分（同一公式字符串的连续步骤，例如 F2L 先「取出」再「插入」，或重复两次相同取出公式）；每个 raw move 对应且仅对应一个 token（`formulaRuns[r].exact === true`、`step.tokenExact === true`、`formulaMoves[tokenIndex] === move`），token 在组内严格递增，无漏配/错配/重复；Cross 这类标签公式以步骤走法本身作为 token。
  - **跨组联合步骤显式标记**：简化步若合并/抵消了来自多个教学组的 raw 步，则 `lesson.mapping.steps[k].crossGroup === true`（或 `cancelled[k].crossGroup`）并列入 `lesson.jointSteps`，同时前一组带 `mergedWithNext` 与说明注记（如「（简化解法中与下一组合并为 R2）」/「（简化解法中与下一组抵消）」）。每个来源记录 `{rawIndex, move, stage, groupIndex, formula, tokenIndex}`；`lesson.mapping.valid` 保证每个 raw 步恰好被覆盖一次。
  - **空组 / XCross**：不生成空组；十字阶段结束时已解出的 F2L 槽位记入 `lesson.xcross`，对应 F2L 阶段在 `lesson.skipped` 中标记 `reason: 'xcross'`（pair 标题沿用求解器阶段号，XCross 后为 `F2L pair 2..4`）；起始即已解的槽位标 `reason: 'solved-at-start'`。
- **当前步骤说明**：当前组标题 + case（如 `OLL 27`、`PLL T`、`F2L-34`）与说明，例如 `F2L pair 1 · 白橙蓝角 + 橙蓝棱 → UBL 槽位`、`OLL 27：把最后一层（黄色面）朝向翻正（3 个顶层块朝向错误）`。
- **目标块高亮**（画布上的金色/蓝色 glow，金色=要处理的块、蓝色=目标槽位）：
  - Cross：尚未归位的白色棱块 + 顶层十字槽位；
  - F2L pair：该组槽位的角块 + 棱块（槽位来自求解器给 F2L 步骤打的 `slot` 标记）+ 角/棱槽位；
  - OLL：尚未翻正的最后一层块（含黄色 `D` 贴纸的 8 个块，按身份判定）；
  - PLL：不在原位的最后一层块 + 其原位槽位；AUF-only 的 PLL skip 高亮最后一层并说明只需 AUF 对齐。
  高亮按贴纸颜色身份匹配，所以动画过程中会跟随目标块移动；渲染不改变拾取几何（`pickFaces` 不变）。
- **演示序列与步数**：自动演示执行 `lesson.sequence`（raw 步，保留阶段边界）；顶部解法信息显示教学步数，并在与精简解法不同时标注「（精简 N 步）」（`res.moves` 仍是官方精简解法，10,000 局指标按它统计）。画布用 `animationForMove()` / `animatedCubies()` 逐层动画展示每一步的状态变化。
- **控制**：暂停/继续（`Space`）、单步（`单步` 或 `→`）、回退一步（`上一步` 或 `←`）；点击「阶段分组」或「当前组步骤」中的任一条目可直接跳到该步之前的状态。所有跳转 / 回退 / 单步都基于同一 raw 序列：任意跳转后 cube 状态等于从初始态回放到目标索引，并与 `CubeLesson.viewAt()` 的分组/高亮/token 游标一致（跨阶段边界同样成立）。
- **LBL 兼容**：选择 LBL 解法时同样分阶段分组（第一层角 / 中棱 / 顶面 / 顶层排列）；窄屏（< 1080px）自动隐藏右侧面板，顶部阶段条仍显示阶段与公式；没有 `rawSteps` 的外来结果回退到 `steps` + 贪心 token 匹配。
- **求解结果不变**：`src/solver_cfop.js` 只在结果上追加 `rawSteps / rawStages / stepMap / cancelled`（教学与边界追溯用）与 F2L 步骤的 `slot` 提示字段；`moves / steps / stages / 1-look` 与之前一致——已用 `bench-out/cfop_10k.jsonl` 中 seed 20261222 的 250 局逐局比对 `moves`，250/250 完全相同。

## 摄像头录入魔方（Issue #4）

纯前端、无外部库：顶栏「摄像头录入」打开录入面板，用 `getUserMedia` 实时预览并拍摄魔方六面，识别为 3×3 贴纸后校验合法性写入 3D 魔方，随后可直接「自动复原」。

- **六面引导与朝向**（默认 WCA 白上绿前 `U 白 / D 黄 / F 绿 / B 蓝 / L 橙 / R 红`）：按六个视角槽位 `上 U → 下 D → 前 F → 后 B → 左 L → 右 R` 顺序采集；默认方案下 U/D 槽位（U/D 面）让绿色（F）朝上，F/B/L/R 槽位（侧面）让白色（U）朝上。拍摄网格到模型 `getFacelets()` 的映射（`CubeCamera.photoToModelIndex`）：U 面每行水平镜像、D 面上下翻转、四个侧面恒等（与 `CubeModel` 面表在 12 个随机打乱上逐一往返验证）。
- **Front/Up 配色方案与固定中心格（Issue #5）**：扫描面板顶部新增「配色方案」——用户先选 **Front（前）** 与 **Up（上）** 的中心颜色（默认 Front=F 绿 / Up=U 白，即 WCA 白上绿前），两者必须不同且相邻（`CubeCamera.isAdjacentCenters`，相对面 U/D、F/B、L/R 或同色会被拒绝并提示）。实现采用**内置标准配色**（对色 U-D / F-B / L-R，右手系；`CubeCamera.schemeCenterTokens(front, up)` 由 `right = cross(N[up], N[front])` 推导其余四个中心，24 组相邻 Front/Up 均为六中心双射，默认 F/U 映射与旧 `GUIDE_UP` 完全一致），并在 `#cameraSchemeInfo` 用颜色块显示当前六槽位 ↔ 中心色映射（如 `前 F＝R 红`）；不声称支持非标准配色，若需非标准六中心映射需另做完整配置（后续）。点「应用方案」（或 `CubeApp.setCameraScheme(front, up)`）后，六面槽位顺序、各面引导朝向（`CubeCamera.schemeGuideUp(face, front, up)`：U/D 面让 Front 色朝上，四个侧面让 Up 色朝上）与拍摄 3×3 网格到模型面表的映射一并切换。**六面网格的中心格**永远由配色方案自动填充（未拍摄时也显示），扫描时通过 `scanFrame({ knownCenter: face })` 直接写入中心格：`centerFixed=true`、置信度 1、`uncertain=false`、不计入 `lowConfidence`、不参与 HSV 中心标定与普通贴纸改色（`cameraCellClick(4)` 在固定中心面返回 `false` 并提示到配色方案入口修改；上传照片预览的中心仍按视觉识别、保持不一致告警与可改色）；若视觉中心明显读成另一个颜色（读得清且置信度达标），应用层会把它判为 `centerMismatch`（`fail`，提示「中心块视觉识别为 X，与配色方案指定的 Y 不符」），避免把放错的面静默套上方案中心；中心不可读（反光/异色遮挡）时固定中心照常生效，并用其余 8 格估计亮度增益重新分类（`fallbackCenterGain`，防止坏中心样本把其它贴纸标定坏）。**已有扫描数据时切换 Front/Up 不会静默重映射**：第一次调用只提示并进入 `schemeConfirm` 待确认状态（UI 显示「待确认重置」与旧数据保留），再次对同一 Front/Up 点「应用方案」才会清空已采集六面、待确认照片与白平衡并应用新方案；改选其它组合会使旧确认失效；「清空」只清数据、保留当前方案。组装前还会校验六面中心格与面身份一致且六中心唯一。
- **识别管线**（`src/camera.js`，DOM-free 纯函数）：取景框内按 3×3 采样每格内部 44% 区域（7×7 点）并统计通道标准差；当某格 spread ≥ 24 且最亮 28% 像素的最小通道显著高于较暗 72% 像素（加性白化高光/镜面反光特征）时，改用较暗 72% 估计颜色与 spread，以抑制反光对均值与混合格门槛的影响（非白化的彩色遮挡不会触发该裁剪）；以中心块做白平衡/亮度标定（白色中心 → RGB 通道增益去除偏色，彩色中心 → 只做亮度归一）；HSV 色带分类（红 338°–6°、橙 6°–40°、黄 40°–110°、绿 110°–170°、蓝 170°–265°，白 = 低饱和高亮 v ≥ 0.62；低饱和但色相在 40°–110° 的浅柠檬黄按黄色处理，低饱和暖/粉色调不自动判白、置信度打折）；对非白颜色用「饱和度容忍」的 CIELAB 拟合（把标称色度按样本色度等比缩放后再算 ΔE76，浅色/柠檬黄印刷不因色度低被误罚，色相偏移仍全额计费）；；低置信/混合格（spread 过大）置空并提示遮挡。上传分析另启用逐照片标定候选评估（`autoCalibrate`，默认 `general` 配置）：候选包括全局 U 面白平衡、本面中心亮度标定、gray-world、亮中性白点估计，以及 61 个对称三通道 log-gain 网格（三个通道均可变、几何均值归一为 1，覆盖暖/冷、红/蓝、绿/品红等偏色；不再把绿通道固定为 1），并在最佳粗候选附近做归一化 log-gain 局部模式搜索精修；评分按面中心匹配、三态状态、CIELAB ΔE76 + HSV 残差（亮度归一）以及偏色先验锚点（中性 / U 白平衡 / 有效白点，权重 `CALIB_PRIOR_WEIGHT = 0.5`）排序；拟合不足的格子或整面会被标为 `uncertain`，不能自动通过。另设**校准歧义门**（`CALIB_AMBIG_MARGIN = 0.04`）：若最佳校准仅以小于 0.04 的分差胜过另一个会产生不同 9 格颜色网格的候选，差异格同样标为 `uncertain` 进入 `review`，防止「错误但自洽的增益」以微弱优势把错误分类自动放行。`legacy` 配置（旧 5×5 R/B 网格 + RGB 残差；使用当前采样）仅保留用于盲测消融，不是产品默认。
- **自动检测与引导框**：`detectFaceRect()` 纯 JS 启发式（边框背景中值 → 自适应前景阈值 → 凸包 → 最小面积旋转矩形）可处理偏移/旋转/较小的魔方面；前景阈值由边框像素距离的 p95（背景渐变 + 传感器噪声）自适应得出并限制在 [24,56]：暗光/低端相机下不再固定用 56 把深绿/深蓝贴纸判成背景（此前会把检测矩形缩成半张脸并导致 L/U 面失败）；摄像头拍摄使用居中引导框（`defaultGuideRect`）采样，上传图片时自动检测。若暗色边框连通域与背景中的其它暗色物体（如桌面上的鼠标）连成一片导致凸包/矩形检测失败，则回退到**封闭贴纸孔洞检测** `detectStickerCellsByHoles`：对暗色掩膜从画面边缘做洪泛填充，不能被边缘到达的非暗区域即被塑料边框包围的贴纸格，取 9 个尺寸相近的孔洞验证 3×3 格点（行列间距、长宽比、格点偏差），再由格距推出面四边形（`source: sticker-holes`）；纯几何、不依赖颜色假设，且只在常规检测找不到候选时启用。
- **清晰度提示**：3×3 平滑后相邻像素亮度步长 p99 / 亮度范围（阈值 0.10）。严重失焦/抖动会拒绝自动接受并提示重拍；轻微模糊、噪声、反光、暗光不误报。
- **三态整面判定（Issue #4 复审 P1）**：`scanFrame()` 返回 `status` / `ok` / `needsConfirm` / `lowConfidence` / `minConfidence`，逐格置信度阈值 `CubeCamera.CONFIDENCE_MIN = 0.45`：
  - `ok`（自动通过）：面身份与中心块匹配、未模糊、**九格均有分类且每格置信度 ≥ 0.45**（`lowConfidence` 为空）才自动接受并进入下一面；
  - `review`（需人工确认）：九格都已有颜色但至少一格置信度 < 0.45，或被安全门标记 `uncertain`（校准拟合不足 / 校准歧义 / 反光混合边缘）—— **不自动通过、不自动进入下一面**；该格红框高亮并给出对应中文提示（置信度不足 / 安全门需确认），需点击「确认本面无误」或点击红框格改色（手动改色即确认该格，置信度置 1）；`assembleCube` 前会拦截未确认的面并列明原因；
  - `fail`（识别失败）：存在未分类格（遮挡/异色）、严重模糊或中心块/几何校验失败 —— 必须重拍或改色；模糊、中心不符或未补齐的面不能被「确认本面无误」强行通过。
- **手动改色**：识别结果网格按拍摄顺序显示，低置信/被遮挡的格子红框标出；点击任意格循环改色（空 → U → D → F → B → L → R → 空）；改色会通过朝向映射同步到模型顺序、把该格置信度置 1（视为人工确认）并重算该面三态标记（`ok / review / fail`）。红框高亮按朝向映射定位（例如 U 面拍摄第 1 格对应模型 `colors[2]`）。Issue #5 起，配色方案固定的中心格不可点击改色（见上条）；上传照片的视觉中心仍走这一编辑流程。
- **六面拼装与合法性门槛**（`CubeCamera.assembleCube`）：缺少面/未识别格 → 中心块与面字母不符 → 每色必须恰好 9 格 → 角/棱块身份（非法块、重复、缺失）→ 角扭转和 mod 3、棱翻转和 mod 2 → 角/棱排列奇偶性 → `faceletsToState` 重建 `CubeModel.fromState` 并回读 `getFacelets()` 逐格比对。任何一步失败都给出中文错误定位（如「颜色 U（白）出现 8 次（应为 9 次）」「棱块重复：…」「角块与棱块排列奇偶性不一致」），且不改动当前 3D 魔方。
- **上传照片的方向校正与白平衡同步**：`CubeCamera.rotateRgba(rgba, w, h, turns)` 把整帧顺时针旋转 90° 的整数倍（宽高随之交换，4 次回到原样）；每次旋转后重新以 `face:'auto'` + 指定面重扫整张照片：3×3 预览与缩略图一起旋转，中心块位置不变所以面身份不受旋转影响；按引导朝向（`GUIDE_TEXT`，如 U/D 面绿色朝上、侧面白色朝上）转正后，采样结果与真值一致。选取的 6 张照片无论顺序如何都能按中心块正确归位。**白平衡不会过期（Issue #4 复审 P1）**：`acceptUploadItem()` / `acceptAllUploads()` 在真正采用前总是用当前最新 `cam.whiteBalance` 对原始帧重新完整扫描（不使用添加照片时的缓存 `item.result`）；采用 U 面得到/更新白平衡后，会立即重算全部待采用照片，并重扫已采用且未被人工改色/确认（`userEdited`）的上传面；待采用照片结果一旦变化界面预览同步刷新。因此先采用 U 再采用其他面、或最后才采用 U，最终状态都一致。
- **真实相机照片 fixture（`tests/real_samples.test.js`，19 项；2026-12-31 起两组）**：`tests/samples/set1/` 与 `tests/samples/set2/` 各 6 张**真实相机照片**（`cube-{white,yellow,red,orange,green,blue}.jpg`，文件名中心色 = 照片拍的是哪个面；木纹桌面 + 右侧鼠标干扰物，魔方在画面左侧约 1/3、不居中，有反光/黑边）。真值 54 facelet 为**人工逐格标注**（不从识别结果反推），分别记录在 `tests/samples/set1/real-cube-1.manifest.json`、`tests/samples/set2/real-cube-2.manifest.json`。
  - **set1**（6 张均 1536×864，标准引导朝向，`rotations` 全 0）：`U=DBDUURBLR D=LLRLDFUDB F=BUFUFDRRU B=FDRDBRFBU L=DFLBLRFUB R=LFUFRBLLD`。离线/上传管线（360 px 与全分辨率均一致）：**逐格 54/54（100%）**、面身份 6/6、无 `fail`、静默错 0、合法但错 0、合法重建 = 真值、CFOP `ok/1look`；`ok=5 / review=1`（R 面 3 格低置信度，颜色已全对）。
  - **set2**（6 张均 960×720 4:3，另一魔方状态）：**U/D 两张照片相对引导朝向旋转了 90°**（manifest `rotations: U=1, D=1`），四个侧面 0°；`U=RRUUUBFRB D=UFUUDBBFL F=DBBUFRRLD B=RDLRBDLDR L=DLFLLBFFD R=LLUFRUBDF`。其中绿/蓝/橙/红四张照片的暗色边框与鼠标连成一片，必须走 `sticker-holes` 回退（`tests/real_samples.test.js` 断言全分辨率下恰有 4 面走该回退、set1 为 0）；贴纸是**浅柠檬黄**（色相 60–95°、饱和度 0.20–0.75）与冷调 LED 白。实测（360 px 与全分辨率）：**逐格 54/54（100%）**、面身份 6/6、无 `fail`、静默错 0、合法但错 0、合法重建 = 真值、CFOP `ok/1look`；`ok=4 / review=2`（F、B 面），U/D 照片的 90° 旋转由**一次点击重建**时的方向联合推断自动纠正。`RAW` 照片（不预先按 manifest 旋转）经一次点击重建自动恢复 U/D/L 的方向并得到真值。
  - 针对真实照片的修复：`sticker-holes` 回退检测；黄色带上界 72°→110° + 浅柠檬黄/冷白判定；饱和容忍 Lab 拟合；**会话白平衡守卫**（`CALIB_WB_LOCK_FIT_MAX=0.35` / `CALIB_WB_LOCK_MARGIN=0.15`：若从 U 面中心量得的会话白平衡已经能把整面解释到拟合 ≤0.35 且九格置信度达标、同时与自由增益搜索结果不同，则只在自由增益明显更优时才推翻它）；**中心块物理锚点识面**（见下条）；`CALIB_AMBIG_MARGIN_ADJACENT=0.08`。
  - **口径**：这是**真实静态照片**（离线/上传路径）的识别结果，**不是**实时摄像头 `getUserMedia` 真机验收，也不代表任意光照/设备/贴纸/角度；与合成盲测（99.83% / 100% 等）数字分开统计、不可混用。
- **整魔方颜色约束消歧（Issue #4 residual follow-up）**：上传照片的逐面标定可能遇到「自洽但错误」的增益（例如 `holdout-magenta` / `holdout-lowlight` 里 R 面的橙色/黄色整体偏移到相邻色带），单看一面无法区分，歧义门只能把它转入 `review`。现在 `scanFrame({ autoCalibrate: true, collectCandidates: true })` 会保留该面的多个不同候选校准网格（coarse 三通道网格 / 白平衡 / gray-world / 白点 / 精修最优及其邻域，按残差排序，最多 32 个，模型面表顺序，含每格置信度/不确定/`fitOk`）；当六张上传照片（待采用列表 + 已采用的上传面）都具备候选网格、且没有手动改色（`userEdited`）/面身份不一致（`faceMismatch`）/同面重复时，`CubeCamera.resolveCubeCandidates()` 在六面候选组合上做带剪枝的搜索，用「6 色各 9 格 + `assembleCube` 完整 Cubie 合法性」筛选，并按总残差取最优合法组合：仅当合法组合**唯一**，或最优与次优不同合法魔方的分差 ≥ `CUBE_RESOLVE_MARGIN = 0.05` 时才解析；多解且分差不足、无合法组合或候选缺失都**不覆盖**任何结果。解析后的颜色/预览/网格立即更新（待采用照片与已采用上传面都会刷新）；每个面仍独立走置信度/拟合门：候选自身 `status='ok'` 且 `fitOk` 才自动通过，否则只把颜色纠正为合法魔方一致值并保持 `review`（全部格子标红框，仍须「确认本面无误」/改色）。前端不修改手动编辑面，也不影响摄像头拍摄/内置样例（这些面没有候选网格列表）。`tests/camera_resolve.test.js` 与 `tools/camera_blind_bench.js` / `tools/camera_real_eval.js` 的 `general` 管线都镜像同一流程并记录 `resolvedRuns / resolvedFaceChanges / resolutionAmbiguousRuns`。
- **载入与求解**：通过校验后直接以识别出的状态构造 `CubeModel`（不保存也不反转任何打乱序列），开始计时，随后点击「自动复原」由现有 CFOP 求解器 + 教学层从该状态求解（1-look OLL/PLL 契约不变）。
- **降级入口与错误提示**：
  - 无 `navigator.mediaDevices`（例如 `file://` 打开或浏览器不支持）、非安全上下文（非 HTTPS/localhost）、权限被拒（`NotAllowedError`）、未检测到设备（`NotFoundError`）、被占用（`NotReadableError`）、分辨率不支持（`OverconstrainedError` 会自动用默认参数重试一次）都会在面板顶部给出明确中文提示，面板保持打开，可直接改用「上传 6 张照片」或「内置模拟样例」；
  - 「上传 6 张照片」不再依赖选图顺序（Issue #4 P2）：每张照片读取后按**中心块颜色自动识别面身份**（`scanFrame({ face: 'auto' })`），进入相机面板下方的「待确认的上传照片」列表，逐张显示缩略图（旋转时同步旋转）、识别到的面（`detectedFace`）与建议面、3×3 预览（红框标出低置信/未识别格）、「旋转 90° / 采用此照片 / 丢弃」按钮与 U/D/F/B/L/R 面按钮；「全部采用」一次性采用所有已识别面身份的照片。照片在点「采用此照片」之前**不会写入任何面**，采用时会按最新 U 面白平衡重新扫描原始帧（不复用添加时的缓存），采用后与摄像头拍摄走完全相同的三态判定（`ok / review / fail`）、「确认本面无误」与合法性门槛；**重复面/已采集面不会被静默覆盖（Issue #4 复审 P2）**：「全部采用」会先检查目标面是否已有采集结果、本批次内是否有多张照片指向同一面，冲突照片会被跳过并列出中文原因（其余无冲突照片仍可正常采用）；单张「采用此照片」遇到已占用槽位时第一次点击只提示、需再次点击才显式替换（改面/旋转后重新确认），界面卡片也会提前标出重复/已采集警告；若用户改选的面与中心块识别结果不一致会显式警告（`faceMismatch`），扫描结果 `centerOk=false` 且不能通过确认/组装直到改色修正；无法识别中心块的照片不会被猜测面身份，必须手动指定面后才能采用；
  - 「内置模拟样例」用固定打乱离线渲染六面合成帧（带光照梯度与噪声）后走完整识别管线，用于无摄像头时体验完整流程（是离线合成图像，不是真实摄像头画面）；
  - 「切换摄像头」在 `environment`（首选后置）/ `user` 间切换；「重拍当前面」清除当前面；「确认本面无误」把当前面标为人工确认（仅限九格齐全、中心匹配且不模糊的面；它表示用户显式承担逐格核对责任，并不会提高算法置信度）；「清空」清除六面。
- **采集成功即时反馈（Issue #4 follow-up A）**：每面真正拍摄并存入槽位（`cameraStoreFace`）后触发 `cameraCaptureFeedback`：自动通过（`ok`）时播放极短内联 WAV 快门音（`data:audio/wav;base64,...`，无网络；`Audio.play()` 返回的 Promise 无论成功或被浏览器自动播放策略拒绝都被吞掉，`Audio` 不可用时退回 WebAudio 短音，仍不可用则静默降级），同时短暂显示取景闪白（`#cameraFlash`）、取景框高亮（`#cameraGuideBox` 的 `flash-ok / flash-review / flash-fail`）与拍摄按钮状态文字（`✓ 已采集` / `✓ 已更新` / `! 待确认` / `✗ 未通过`），并把状态文字更新为 `X 面已采集 ✓` / `X 面已更新 ✓` / `六面已采集完成 ✓`（覆盖时注明 `X 面已更新`）；需人工确认（`review`，低置信度）与失败（`fail`：未通过自动校验、视频未就绪、画布像素不可读、扫描异常等）**不播放成功快门音**，保留失败原因与重试/改色建议。「拍摄音：开/关」按钮（`toggleCameraSound`）可单独静音（也受全局音效开关约束），声音从来不是唯一反馈，视觉反馈始终生效。反馈只绑定真实 capture/store 成功路径（上传采用、内置模拟样例、手动改色、确认与自动校正方向都不触发快门）；`cam.feedbackLog` 记录 `{face, kind, covered, soundPlayed}` 供测试校验。
- **自动推断单面面内方向（Issue #4 follow-up B）**：选中某一面后点「自动校正方向」（或 `CubeApp.cameraAutoRotateFace(face)`）：其余五面保持固定，对待定面枚举 0°/90°/180°/270° 四种顺时针旋转（通用函数 `CubeCamera.resolveFaceRotation(faces, face)`，任一待定面均可使用），每个候选都走完整 `assembleCube` 合法性门槛（6 色各 9 格、中心映射、角/棱块身份与唯一性、角扭转和 mod 3、棱翻转和 mod 2、角棱排列奇偶性、Cubie 重建与回读）；**唯一合法候选**才自动采用（同步旋转模型颜色 `colors`、照片顺序 `photoColors`、置信度 `confidences` 与 `uncertain`，重算三态并标注「已自动校正方向」），**0 个合法候选**明确报错（提示检查颜色录错/放错面/中心不符），**多个合法候选**明确提示歧义并要求用户手动确认，绝不任意挑选一个（合法 ≠ 唯一正确）。自动校正不是拍摄，不播放快门音。联合多面方向搜索 / 通用 `CubeTopologyReconstructor` 留作后续。
- **自动取景与质量门控拍摄（Issue #7，合成/模拟视频流验证）**：摄像头开启后默认进入自动拍摄（按钮「自动拍摄：开/关」，`toggleCameraAuto()`），对准取景框并保持稳定即自动拍照，无需按快门：
  - 每 120 ms 抓一帧预览（`cameraGrabFrame(previewSide=240)`，按视频真实 `videoWidth/videoHeight` 取帧，不用 CSS 尺寸），用 `CubeCamera.liveFrameReport(rgba, w, h, { face, whiteBalance })` 分析：面检测（`detectFaceRect`）、相对**同一引导框**（`defaultGuideRect`，源像素坐标的 62% 居中正方形）的尺寸比 / 中心偏移 / 长宽比 / 是否被画面边缘裁切、清晰度（`frameSharpness`）、平均亮度、过曝比例（≥2 个通道 ≥250 的采样点占比，`LIVE_OVEREXPOSED = 0.25`）、反光格 / 未知格 / 混合格数量，以及中心块颜色与九格分类。
  - 状态提示（`#cameraLiveStatus` + 引导框配色）：`searching / clipped / move-closer / move-back / center / perspective / blur / dark / bright / glare / occluded / ready`，以及 `wrong-face`（中心块读成别的颜色且置信度 ≥0.6、无未知格、不模糊 → 提示换到正确面，不拍摄）。阈值：尺寸比 0.62–1.55、偏移 ≤0.16、长宽比 ≤1.32、暗 `meanLuma < 55`、亮 `> 235` 或过曝 ≥25%、模糊沿用 0.10、反光格 ≥2（或 1 格且未知+混合 ≤2）判反光、未知格 ≥1 或混合格 ≥2 判遮挡。
  - **连续稳定才触发**：要求 `stableNeed = 6` 个连续 `ready` 帧（约 0.7 s）且中心块颜色一致才进入 `triggered`；随后在触发点附近连拍 `burst = 3` 帧（每帧独立分析，**不平均不同帧的 RGB**），选评分最高（`report.score`：清晰度 − 偏移 − 尺寸偏差 − 反光/混合/未知扣分）的 `ready` 帧送去识别；burst 内没有任何 `ready` 帧则放弃本次拍摄（不写入任何面、`skipped++`）并进入冷却。识别仍走既有 `scanFrame` 三态：`ok` 才自动写面并推进下一面；`review` 写入但锁定该面等人工确认/改色；`fail`（`rejectFail`）不写入并给出重拍原因。同一面成功后锁定（`lockedFace`），重复面不会覆盖其它面；目标移出取景框或质量不达标连续 `unlockAfter = 4` 个 tick 后重新 armed；`cooldownTicks = 8` 防止同面重复触发；`enabled` 可随时开关，手动「拍摄当前面 / 重拍 / 切换面 / 清空 / 关闭」都会重置或停止自动循环（`setInterval(...).unref()` 防测试挂起）。
  - **设备能力自适应**：`cameraAutoCapabilities(stream)` 对 `focusMode / exposureMode / whiteBalanceMode` 做 feature detection（`getCapabilities()/getSettings()` 是否存在、是否支持 `continuous`），不支持时不假设、不设置。
  - **诊断联动**：`cam.lastDiagnostics`（`cameraDiagnostics()`）保留同一面的预览帧、实际拍摄帧（burst 原帧）、导入原图、送识别器的帧、`liveFrameReport`（逐格样本 / 颜色 / 中心色 / 质量指标）以及最终 `scanFrame` 结果（逐格颜色特征 / 置信度 / 三态）；`cam.autoCapture.history` 记录触发 / 跳过 / 锁定事件（有界），`closeCamera()` 时清空。用于把错误归因到面检测 / 透视与网格 / 贴纸采样 / 颜色分类 / 方向推断 / Cubie 组装。
  - **验证与边界**：`tests/auto_capture.test.js`（11 项）全部使用**离线合成帧 + 模拟 `mediaDevices`/video 对象**：质量门控各状态、稳定性计数与重置、模糊/暗光不触发、错面提示与锁定/解锁、`review` 不播快门且锁定、burst 选最高分帧且逐像素比对（不平均）、burst 无 ready 帧放弃且不写入、capabilities feature detection、六面自动采集 → 重建 → CFOP 1-look、开关/手动重拍、诊断有界与关闭清空、`startCameraStream` 能力探测 + 循环 + 关闭清理。**这是合成/模拟验证，不是真机摄像头验收**：真机验收需至少两款手机（记录机型 / 浏览器 / 帧分辨率 / 光照）实机扫描六面，检查对准稳定自动拍照、模糊 / 反光 / 遮挡 / 边缘裁切不误触发并给具体提示、同一面不重复计数，并统计误触发率、漏触发率、平均采集耗时、逐格准确率、54 格 exact-state、合法但错误状态率、错误自动接受率；库内 set1 / set2 六张静态照片 + 随机旋转继续作回归集（`tests/real_samples.test.js`），实机采集作独立 holdout。
- **重建入口自动推断六面面内方向（Issue #4 P0/P1/P2，2026-12-31）**：方向推断现在是「校验并载入 3D」（`CubeApp.assembleCameraCube()`）的**黑盒内部步骤**——用户完成六面采集后点一次按钮即可，**不需要**再点「自动校正方向」。
  - `CubeCamera.resolveCubeOrientation(faces, opts)`：对一组「方向未知」的面枚举 0°/90°/180°/270°（`opts.unknownFaces`，默认**六面全未知** → 最多 4^6 = 4096 组合；`opts.fixedTurns` 可固定某些面）。搜索用**棱/角拓扑剪枝**（DFS 每赋一个面就检查已闭合的棱/角：颜色对必须属于 12 棱/8 角且不得重复，否则整棵子树剪掉；随机合法魔方全六面搜索通常只测试 1 个叶子、约 100 个节点），幸存组合再走完整 `assembleCube` 合法性门槛（6 色数量、中心映射、角/棱身份与唯一性、角扭转和 mod 3、棱翻转和 mod 2、角棱排列奇偶性、Cubie 重建回读）。按**不同合法魔方状态**去重（复原态的 4096 个合法旋转组合只算 1 个状态，取旋转数最少的代表 = 全 0°）。
  - 决策契约（fail closed）：唯一合法状态 → `status='unique'`，`selected` 给出 `turns / degrees / faces / faceletString / state / model / rotatedFaces / autoRotated`；0 个合法状态 → `'none'`；≥2 个不同合法状态 → `'ambiguous'`（**绝不任选其一**）；搜索预算（`maxCombos` 默认 4096、`maxNodes` 默认 200000）用尽仍未完成 → `'incomplete'`（即使已找到合法候选也不声称唯一）；缺面/格数不足 → `'incomplete'`。返回值同时记录 `totalCombos / searchedCombos / nodes / complete / legalCount / distinctStates / legal`。颜色数量或中心格错误是旋转不变量，直接 `status='none'`（`reason: colour-count / centre`）。
  - `assembleCameraCube()` 流程：先用 `assembleCube` 检查**原样方向**；原样已合法（如正常 0° 拍摄、复原态、近复原态）→ 直接采用（`app.lastOrientation.status='as-is'`，行为与旧版一致）；原样非法 → 自动调用 `resolveCubeOrientation`（六面全未知）：`unique` → 把推断出的旋转写回各面（`cameraApplyFaceRotation` 同步旋转 `colors / photoColors / confidences / uncertain` 并重算三态），采用重建的 `CubeModel` 并 toast「已自动推断 X 面内方向并载入 3D 魔方」；`none` → 保留具体合法性错误（颜色数量/非法块等）并附「方向联合推断也没有合法解」，不改动魔方；`ambiguous` → 列出各合法候选的旋转映射并要求手动确认，不改动魔方；`incomplete` → 明确「达到资源上限，无法证明唯一解，已拒绝载入」。`app.lastOrientation` 记录本次推断摘要（`status / turns / rotatedFaces / distinctStates / legalCount / totalCombos / searchedCombos / nodes / autoApplied`）。「自动校正方向」按钮保留为**诊断 / 人工覆盖入口**（单面 `resolveFaceRotation`，仍只接受唯一候选）。
  - **方向推断与颜色校准是两个独立维度**：方向搜索只能重排每面内的 9 格贴纸，**不能修复颜色识别错误**（例如同面两格贴纸颜色互换：颜色计数仍 9/9，但 `resolveCubeOrientation` 返回 `none`，不会被旋转「修好」）。颜色候选联合校准（`resolveCubeCandidates`）与方向推断各自单独测试、单独报告；`tools/camera_real_eval.js` 输出也把指标分开：`cellAccuracy`（逐格）、`faceAllCorrectRate`（单面 9/9 全对率）、`full54ColorRate / full54Rate`（54 格全对）、`faceOkRate / faceReviewRate / faceFailRate`（自动 ok / review / fail 面占比；**review 率不是识别错误率**）、`faceDetectAccuracy`、`legalRebuildRate`、`legalWrongRuns`（合法但错状态数）、`solveOkOnLegalRate`、`truthEndToEndRate`（端到端求解率）、`silentWrongFaces`。
  - 测试：`tests/camera_orientation.test.js`（9 项）覆盖 5+1 / 4+2 / 3+3 / 2+4 / 1+5 / 0+6 方向未知矩阵（26 个随机合法魔方 × 随机旋转，断言唯一/真值 54 facelet/Cubie 回读）、全六面搜索剪枝统计（`searchedCombos < 4096`、`nodes < 1365`）、复原态 4096 组合=1 状态、歧义（单步 `R`：2 个不同合法状态；`R L`：≥4）、无解（颜色计数 / 中心 / 同面两格互换）、资源上限（`maxCombos/maxNodes` → `incomplete` 且 `selected=null`）、App「不点自动校正按钮、单击校验并载入」单面 18 例 + 4+2 / 3+3 单次点击、原样合法/歧义/颜色错误 fail closed；`tests/camera_rotation.test.js` 的 Issue #6 用例按新契约更新（原样非法 → 一次点击自动推断恢复真值；显式按钮路径另测）；`tools/e2e_smoke.js` 新增浏览器端「旋转模拟样例面 → 直接点校验并载入 3D → 自动推断成功」检查。
- **原子化、幂等重建（Issue #4 2026-12-31 05:33Z）**：`CubeApp.assembleCameraCube()` 只在**本地工作副本**上做全部校验 / 整魔方候选解析 / 方向联合推断 / 旋转条目构建（纯函数 `cameraBuildRotatedFaceEntry`，不再中途原地改 `cam.faces`），全部通过后才一次性提交（`this.cube`、`cam.lastAssembly`、关闭扫描、清空面数据）；任何失败或内部异常都不改动 `cam.faces` 的 `colors / photoColors / confidences / uncertain` 与当前 3D 魔方。`cam.assembling` 防重入；成功后 `cam.justAssembled=true`、`#btnCameraAssemble` 置 disabled，重复点击是**无副作用的静默 no-op**（不重复旋转/载入、不写 `cam.errors`），重新打开摄像头 / 新采集 / 清空 / 重拍后复位并重新启用；失败后按钮恢复可点。`cam.lastAssembly` 记录 `{ok, reason, orientation, reviewFaces, lowConfidenceCells, faceletString, fromPendingFaces}` 便于诊断。测试：`tests/real_samples.test.js` 用六张真实 JPEG 做**像素级** 180°（每个面）与 90°/270°（每个面）旋转共 18 例，经解码 → 360 缩放 → 上传扫描 → 一次点击重建（含原样非法自动方向推断），断言首次点击即成功、`lastOrientation.status='unique'`/`autoApplied=true`、54 facelet 与真值一致、CFOP 1-look 可解、第二次点击被阻止且状态不变；另有「画面非法 → 失败不改数据 → 修正后重试成功」「六张待采用照片一次点击直接重建」「同面重复待采用照片拒绝」用例。`tests/camera_orientation.test.js` 覆盖合成数据的失败/修复/二次点击/重入/异常注入/按钮禁用与复位。
- **六张照片上传交互（Issue #4 2026-12-31 05:58Z）**：低置信度（`review`）面**不再阻断**重建——红框/告警仍显示在三态网格上（`scanFrame` 三态契约不变），但「校验并载入 3D」一次点击即可：整魔方统一校验（六面候选解析 `resolveCubeCandidates` → 颜色数量/中心映射/棱角身份唯一性/翻转扭转/奇偶性 → 方向联合推断）决定结果；`review` 面会记入 `cam.lastAssembly.reviewFaces / lowConfidenceCells` 并在 toast 中提示「含低置信度色块，已按整魔方合法性校验载入」。真正不可用的面（有未识别格、画面模糊、中心与面身份不符）仍阻断并给出具体原因；`confirmCameraFace()`（「确认本面无误」）与手动改色仍保留为可选操作（确认后不再记入 review）。**待采用的上传照片可直接作为面来源**：选好六张照片（自动检测面身份）后无需逐张「采用」或逐面确认，直接点「校验并载入 3D」即可；同一面有多张待采用照片时明确报错不猜。无解 / 多解歧义 / 搜索未完成仍分别明确报告并 fail closed。测试：`tests/app_camera.test.js`（低置信度面标记但不再阻断、确认流程仍可用、低置信度+非法颜色仍拒绝且不改状态）、`tests/real_samples.test.js`（真实照片乱序上传一次点击载入真值、pending 直装、重复面拒绝）。
- **Golden Reference 中心块参考（Issue #4 2026-12-31 06:08Z，P0/P1 影子模式）**：不替换现有白平衡/校准（Center Calibration、Gray World、White Patch、3 通道 gain 搜索、局部精修、HSV/Lab 评分全部保留）。新增 `CubeCamera.goldenBuildProfile` / `goldenScoreSample` / `goldenShadowScores`：从六个**已知标签**的中心块（面身份/中心色）在校准后可比较空间（`applyGain` 之后）建立每色原型——CIELAB、HSV、校准 RGB（并保留原始 RGB 供诊断）、采样像素数 `n`、cell `spread`、0.15–1 的样本质量权重；距离用对角正则化下限（`GOLDEN_LAB_SIGMA=9`、`GOLDEN_HUE_SIGMA=14`、`GOLDEN_SAT_SIGMA=0.20`，中心质量低时 sigma 放宽、权重降低），输出六类 softmax 分数、Top-K 排序、`top / second / confidence / margin`。**当前仅影子模式**：`goldenShadowScores()` 只读地给 48 个非中心色块评分，不写回 `scanFrame` 结果、不改颜色/置信度/三态/候选解析/方向推断（默认行为零变化），待真实照片 holdout 证明增益后再做 P2 小权重融合。`tools/golden_shadow_eval.js` 输出 A/B 报告（A=现有白平衡+分类器；B=同白平衡 + Golden top-1，无全局约束=消融 C）：真实 fixture `clean` A 48/48 = B 48/48（54 格全对 100%，golden 高置信 48/48，错误自动接受 0）；对真实照片像素施加受控扰动（暖 14% / 冷 14% / 暗 25% / 亮 20%）的**补充**测试：A 逐格 98.33%（236/240）、B 100%（240/240），A 54 格全对 80%、B 100%，其中 `dim-25` 上 A 44/48（三态门槛挡住、wrongAuto=0）而 B 48/48，`goldenHighConfWrong=0`。测试：`tests/golden_reference.test.js`（5 项：profile 统计/质量/正则化；soft Top-K 评分与橙红边界余量；shadow 只读不改 `scanFrame`；真实 fixture A/B；受控扰动 A/B）。注意：受控扰动不是新的真实照片 holdout，不能替代多魔方/多设备/多光照真实样本。
- **面表形状契约与容错（Issue #6）**：App 的所有真实路径（`scanFrame`、`cameraCellClick`、上传采用、内置模拟样例、候选解析）向 `cam.faces[face].colors / photoColors / confidences / uncertain` 写入的都是**扁平 9 格数组**；`CubeCamera.photoToModelGrid()` 返回的 3×3 嵌套数组只是模型 facelet 网格的便利形状，App 内部不直接使用它。为避免外部/repro 工具直接赋 3×3 嵌套时被长度 9 守卫误判为「缺少该面」，`CubeApp.cameraFlatGrid()` 通过 `CubeCamera.flattenFace` 兼容 3×3 与扁平 9 两种形状，并在 `cameraStoreFace / cameraAutoRotateFace / assembleCameraCube / cameraCellClick / confirmCameraFace / renderCameraUI` 归一化。容错只统一形状，**不改变方向语义**：方向由重建入口的自动推断处理（见上条，仅唯一合法候选才采用，歧义/无解/未完成一律 fail closed；显式「自动校正方向」仍可用作人工覆盖）。
- **中心块物理锚点识面（2026-12-31 set2 跟进）**：`detectFaceBest()`（`face:'auto'` 的自动面身份识别）在有会话白平衡时先按会话白平衡读中心格色相（`whiteBalance` 路由）；没有会话白平衡时，先用两个**物理锚点**读中心块——亮度归一（保持色相的中性增益）与「仅当本照片存在真正中性的高亮贴纸（最小通道 ≥35 且饱和度 ≤0.30）时才采用的白点增益」——两者给出置信度 ≥0.45 的中心颜色就直接据此定面；都不自信时回退到原有「六个假设各自搜标定增益比残差」的筛选。原因：自由增益搜索可以用强偏色的增益把橙色中心「优化」成红色（或反之），单面拟合残差反而更低（实测 set1/set2 的橙面色相 13–15° 在灰世界增益下被推入红带）；面身份应当由中心块在物理白平衡下的颜色决定，再由该面身份去做整面标定。被选中的面仍照常走拟合/歧义安全门（残差过高 → `review`）。
- **待采用照片整魔方重建时按 U 面白平衡重扫**：六张照片尚未逐张「采用」就直接点「校验并载入 3D」时，`assembleCameraCube()` 在本地工作副本上用「已采用的会话白平衡，或待采用 U 面照片自己给出的白平衡」对所有待采用照片重新完整扫描（纯操作，不改 `item.result`/`cam.faces`），因此导入顺序与是否先采用 U 都不影响最终识别结果。
- **方向可信度与「原样合法 ≠ 方向唯一」（Issue #4 P0 + P1-A/P1-B，2026-12-31 11:17Z / 16:24Z 复审）**：每个面条目携带方向来源 `orientationSource` / `orientationTrusted` / `orientationRollConstrained` / `orientationVerified`。**只有能约束面内旋转（roll）的采集路径才算方向可信**：内置模拟样例（`source:'demo'`，按引导朝向合成）与经「自动校正方向」唯一候选校正过的面（`orientationVerified:true`）；**实时摄像头（`'camera'`）与上传照片（`'upload'`）、手动网格一律方向不可信**——取景框只是方形边框 + 文字提示（如「绿色朝上」），采样到的 3×3 面上没有可观测的 roll 标记，用户把魔方绕镜头视轴滚转 90°/180°/270° 仍会得到一块看起来完全合法的面。`assembleCameraCube()` 仅在六面全可信且原样合法时走 `as-is` 快速路径；只要存在不可信面，即使原样已是合法魔方也必须跑联合方向搜索（`resolveCubeOrientation(modelFaces, { unknownFaces: 不可信面列表 })`，6 个不可信面 = 4096 组合）并按不同合法状态去重：唯一 → 接受（`status='unique'`，全 0° 时 `autoApplied=false`、`rotatedFaces=[]`，非零时自动旋转写回）；**歧义**（如单步 `L` 状态：原样合法但存在 2 个不同合法状态）→ **不自动载入**（`reason:'ambiguous'`、`ambiguousAsIs:true`，列出候选，不改动魔方与面数据）。**歧义确认必须是独立的显式动作**：首次歧义后只显示独立按钮 `#btnCameraConfirmAsIs`「按当前方向确认载入（N 个合法候选）」（默认 `hidden`），点击它才调用 `CubeApp.confirmCameraAsIsOrientation()` → `assembleCameraCube({ confirmAsIs: true })` 载入当前方向（`status:'user-confirmed'`、`confirmedAsIs:true`、toast「已按你显式确认的当前方向载入」）；**重复点击 / 双击「校验并载入 3D」永远不会确认**（该按钮只调用 `assembleCameraCube()`，无 `confirmAsIs` 即始终 fail closed）；确认绑定到当前 54 格签名 `cam.asIsConfirm.sig`，任何改色/旋转/重置/关闭/新拍摄都会清除待确认态。无解 / 搜索未完成仍 fail closed。测试：`tests/camera_orientation.test.js`「原样合法但多解」反例（`L` 状态：`upload` 与 `camera` 来源首次点击拒绝并列出歧义、连续多次点击不确认、独立确认按钮出现/文案/载入/隐藏、`demo` 仍 `as-is`、无待确认时确认被拒、改色后陈旧确认失效、5 可信 + 1 不可信只搜 1 面 4 组合、不可信但唯一仍跑 4096 组合 0° 接受）；`tests/real_samples.test.js` 用 set1/set2 **真实 JPEG 像素**绕面法线旋转 90°/180°/270° 构造 `camera` 来源的面，断言 `orientationTrusted=false`、`cameraFaceOrientationTrusted=false`、重建仍跑 4096 组合搜索并把滚转面自动转回人工真值。
- **键盘**：打开摄像头面板时 `Space`/方向键不会触发后台演示，`Esc` 关闭面板；`Space` 在自动演示中暂停/继续，在单步模式（`单步` / `→`、`←` 上一步、跳转后）执行下一步。
- **验证边界**：本仓库开发机与 CI **没有真实摄像头**，`tests/camera.test.js`（15 项）、`tests/app_camera.test.js`（14 项）、`tests/camera_scheme.test.js`（3 项：Front/Up 校验、24 组朝向扫描与固定中心）、`tests/app_scheme.test.js`（5 项：配色方案 UI/固定中心/切换数据保护/非默认方案六面重建与求解/上传 guide-up）、`tests/camera_accuracy.test.js`（1 项基准）、`tests/camera_blind.test.js`（3 项：固定盲测 + 独立 holdout 合成/模拟盲测 + 8 立方体 holdout 整魔方约束回归）、`tests/camera_resolve.test.js`（5 项：整魔方颜色约束解析单测 + 上传/离线评估端到端）与 `tests/camera_real_eval.test.js`（3 项：图像解码 + 合成照片集端到端 + 非法真值拒绝）、`tests/camera_rotation.test.js`（7 项：随机面内旋转恢复、0 候选/缺面/歧义、App 自动校正与拒绝路径、3×3 嵌套网格形状容错）、`tests/camera_orientation.test.js`（11 项：六面联合方向推断矩阵 1..6 未知面、方向可信度与「原样合法但多解」反例、拓扑剪枝、歧义/无解/资源上限 fail closed、App 单次点击自动推断 P0/P1/P2、原子/幂等/重入/异常/低置信度不阻断）、`tests/golden_reference.test.js`（5 项：中心块 Golden Profile、shadow 评分、只读不变性、真实 fixture 与受控扰动 A/B）以及 `tests/auto_capture.test.js`（11 项：Issue #7 自动取景状态机 / 质量门控 / 稳定计数 / burst 选帧不平均 / 错面锁定 / 诊断 / 六面自动采集）以及 `tests/real_samples.test.js`（19 项：set1 + set2 两组真实相机 JPEG fixture 识别/检测/重建/求解 + 像素级 90/180/270 旋转首次点击 + 原子失败重试 + pending 直装 + set2 RAW 方向推断）、`tests/app_feedback.test.js`（5 项：六面连续采集/覆盖/失败/低置信 review/静音与 autoplay 受限，均用假 `Audio`）全部使用**离线合成/模拟帧**（纯 JS RGBA 渲染：亮度 ×0.45–1.25、暖/冷偏色、颜色噪声、高光反光、轻微/严重模糊、手指遮挡、旋转 ±12°/±20°、偏移/缩小/无魔方帧）与假 `navigator.mediaDevices`（权限拒绝/无设备/占用/超限重试/成功流/切换镜头/关闭停止 track）。真实摄像头下的对焦、白平衡、反光与遮挡体验，不同手机/浏览器（iOS Safari / Android Chrome）的 `getUserMedia` 行为，以及 Issue #5「已知实体魔方下 UI 引导方向与 54 格映射一致」**尚未真机验收**，需真机复核（目前仅以合成帧/模拟 API 验证）。不过自 2026-12-31 起仓库已纳入**两组共 12 张真实相机静态照片**（`tests/samples/set1/cube-*.jpg` 1536×864、`tests/samples/set2/cube-*.jpg` 960×720，见 `tests/real_samples.test.js`），走离线/上传路径验证了检测、识别、合法重建与 CFOP 求解；这仍**不是**实时 `getUserMedia` 真机验收，也不外推任意光照/设备/贴纸/角度（set2 的 U/D 照片相对引导朝向旋转了 90°，倾斜/透视更大的取景仍未验证）。

## 部署与兼容性（GitHub Pages，Issue #4 P4）

- **在线地址**：https://zongwave.github.io/cube3d/ —— GitHub Pages 配置为源分支 `main` / 根目录（legacy build，HTTPS 强制）；`index.html` 是唯一需要的文件，push 后自动重新部署。
- **发布通道只有 `main`（`gh-pages` 分支已废弃并删除，2027-01-01）**：GitHub Pages 的源是 `main` 根目录（legacy build，`build_type=legacy`、`source={branch: main, path: /}`，HTTPS enforced），**不存在** `gh-pages` 发布通道。历史上 `origin/gh-pages` 上只有一个 2026-12-21 的旧离线单文件快照（`efc882f`），从未被 Pages 使用，已于 2027-01-01 删除（`git push origin --delete gh-pages`），不要重建或往 `gh-pages` 推；也**不要**往用户站 `zongwave/zongwave.github.io` 的根目录放 cube3d（那里只有 `cube3d/index.html` 这一份被项目站遮蔽的镜像副本，需按下面流程同步）。
- **发布收口流程（固化，每次修复/改进 push 到 `main` 之后必做）**：
  1. 跑测试：`CFOP_QUICK=1 node --test tests/`（大改动再跑全量 `node --test tests/`）、`tests/deploy.test.js`、`node tools/e2e_smoke.js`；
  2. `python tools/build.py` 重建 `index.html`（LF 写出 + 确定性 `cube3d-build` 戳；改 `src/` 未重建会被 `tests/deploy.test.js` 与 CI 的 `git diff --exit-code -- index.html` 拦下）；
  3. `git commit`（英文 ASCII message）→ `git push origin main`（非 force；只有 push `main` 才触发项目站 Pages 重建；`docs/` 不提交）；
  4. `node tools/deploy_check.js`（可选 `GITHUB_TOKEN=...` 避免匿名 API 限额）：等待并核对 ① `https://api.github.com/repos/zongwave/cube3d/pages/builds` 最新一次 build 的 `commit == HEAD` 且 `status == built`；② 带 cache-buster 抓取 `https://zongwave.github.io/cube3d/` 的字节数 / SHA-256 / `cube3d-build` 与本地 `index.html` 完全一致；③ 用户站镜像 `zongwave/zongwave.github.io:cube3d/index.html`（raw）与本地一致；任一项不符退出码 1；
  5. 同步用户站镜像（`https://zongwave.github.io/cube3d/` 实际由**项目站** `zongwave/cube3d` 提供，用户站 `zongwave/zongwave.github.io` 里的 `cube3d/index.html` 只是被项目站遮蔽的镜像副本）：把同一份 `index.html` 复制到 `C:\Zong\Code\zongwave.github.io\cube3d\index.html`，在 zongwave.github.io 仓库 commit（说明注明对应的 cube3d sha 与 `cube3d-build` 戳）并 push 其 `main`，再跑一次 `node tools/deploy_check.js` 确认镜像 PASS；
  6. 把 `main` tip sha、Pages build commit、线上字节数 / SHA-256 / `cube3d-build` 戳写进收尾汇报与相关 issue 评论；收尾模板：
     ```text
     main tip: <sha> (<subject>)
     Pages build: commit == <sha>, status built, <time>
     live https://zongwave.github.io/cube3d/: <bytes> bytes, sha256 <...>, cube3d-build <stamp>
     mirror zongwave/zongwave.github.io:cube3d/index.html: <bytes> bytes, stamp <stamp> (commit <mirror sha>)
     node tools/deploy_check.js: DEPLOY CHECK: ALL PASS
     ```
  7. 不要动 `gh-pages`（已删除）；`docs/` 与本地产物（bench-out/ 里的临时输出等）不提交。
- **防缓存与版本校验**：`index.html` 文件名固定，GitHub Pages 默认有约 10 分钟的浏览器/CDN 缓存窗口，因此 `<head>` 显式带 `<meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate">`、`Pragma: no-cache`、`Expires: 0`，另有确定性构建戳 `<meta name="cube3d-build" content="<12 位十六进制>">`（= 把该戳还原为占位符后整页 UTF-8 文本的 SHA-256 前 12 位）。同一份源码重复 `python tools/build.py` 得到同一构建戳（CI 的 `git diff --exit-code index.html` 稳定通过）；`tests/deploy.test.js` 会重算该戳，若改了 `src/` 或内联 CSS/HTML 却没重建 `index.html` 则测试失败。校验线上版本：`curl -s https://zongwave.github.io/cube3d/ | grep cube3d-build` 与本仓库 `index.html` 的戳/内容逐一比对（GitHub Pages 输出为 LF，本地构建也用 LF，可直接比对 SHA-256）。
- **无服务器依赖 / 单文件**：所有 JS/CSS 内联在 `index.html`（474,763 字节 / gzip -6 128,772 字节；预算上限 raw 480 KiB = 491,520 字节 / gzip 130 KiB；`build.py` 会剥离整行注释与空行以控制体积，并以 LF 换行写出）；no `<script src>` / `<link href>`（仅 `<link rel="icon" href="data:,">` 避免 `/favicon.ico` 404）、no `fetch`/`XHR`/`WebSocket`/`Service Worker`/动态 `import`、无绝对 URL、无根绝对路径 → 可直接放在任意静态托管的任意子路径下。
- **子路径 `/cube3d/`**：页面不依赖根路径；`?scramble= / ?moves= / ?method= / ?nosound=` 用 `URLSearchParams` 解析；「复制分享链接」用 `location.href.split('?')[0]` 保留子路径（`https://zongwave.github.io/cube3d/?scramble=...`）；无 history/hash 路由，刷新即按 URL 参数重建状态。
- **刷新 / 错误恢复**：URL 中打乱/走法非法 → 回滚为复原态 + toast「URL 中的走法序列无效」并清空 `scrambleSeq/moveLog/timer`；未知 `method` 保持默认 CFOP；`localStorage` 被禁用时读写均有 try/catch；剪贴板不可用时 `window.prompt` 兜底，连 `prompt` 都不可用时退化为 toast 显示链接。
- **HTTPS / localhost 约束**：`getUserMedia` 只在安全上下文使用（`window.isSecureContext`，旧浏览器退化为「`http:` 且非 localhost/127.0.0.1」判定）；不满足时不调用 `getUserMedia`，面板保持打开并提示改用「上传 6 张照片」/「内置模拟样例」。`file://` 直接打开可玩 3D 魔方，但摄像头不可用（同样走降级）。GitHub Pages 的 HTTPS 地址可直接用摄像头。
- **移动端 / iOS 兼容细节**：`<video autoplay playsinline muted>` 满足 iOS 内联自动播放；前置摄像头预览**不镜像**（保证引导朝向与实物一致），状态栏注明「前置，预览未镜像」；引导框按视频实际宽高比（16:9 / 4:3 / 竖屏）与采样区域（较短边 62% 居中正方形）对齐，`loadedmetadata` 分辨率变化时重算。
- **内存 / 摄像头释放**：`stopCameraStream()` 停止全部 track 并清空 `video.srcObject`；`closeCamera()` / 切换摄像头 / 重复打开都会先停止旧流（不泄漏）；组装成功与「清空」会清空 `faces / uploads / lesson`，上传预览使用 data URL（不产生需回收的 object URL）。
- **无头浏览器冒烟（可选，本地证据）**：`node tools/e2e_smoke.js` 用本机 Chrome/Edge/Chromium（CDP，无 npm 依赖；找不到浏览器时以 exit 2 跳过）把仓库以 `http://127.0.0.1:<port>/cube3d/` 子路径托管并驱动真实页面：单文件加载且只有同源 `/cube3d/` 请求、无控制台错误/异常、无摄像头时降级提示、Front/Up 配色方案应用到 R/U 后显示推导映射/颜色块/固定中心格、内置样例→六面识别→校验载入→CFOP 自动复原、`?scramble=`/非法参数恢复、刷新恢复；再用 Chrome 假摄像头设备（`--use-fake-device-for-media-stream`）验证真实 `getUserMedia` 流（1280×720、video 帧就绪、后置默认、引导框 34.88%、`captureFace` 存下识别结果（假画面被拒）、切换前置、关闭释放 track）。最近一次本机运行：**30/30 项 PASS**（Windows + Chrome headless，含假摄像头会话）。本轮新增：假 `Audio` 下失败帧（假摄像头图案）只显示视觉反馈且 0 声快门；canvas `captureStream` 生成的确定性合成 U 帧经真实 `<video>` → `captureFace()` → 存储后恰好 1 声快门 + 闪白/取景框/按钮状态 + DOM 固定中心格（`U 白`/`fixed`/方案色）；「拍摄音」开关静音后 0 声但视觉反馈保留；`play()` 返回 rejected Promise（模拟自动播放受限）静默降级；「自动校正方向」按钮把故意旋转的模拟样例面恢复为唯一合法方向并载入 3D 魔方；**P0**：把模拟样例的某一面旋转 90° 后**不点校正按钮**，直接点「校验并载入 3D」，`assembleCameraCube()` 自动推断出唯一方向（`lastOrientation.status='unique'`、`autoApplied=true`、恢复面旋转 270°）并载入与真值一致的 3D 魔方。这仍**不是真机摄像头验收**。

## 颜色分类与合成准确率（Issue #4 P2）

- **白平衡阈值调整**：`calibrateCenter()` 把「白色中心块」的判定从 `s ≤ 0.50` 放宽到 `s ≤ 0.62`（六种饱和贴纸中心实际 `s ≥ ~0.8`，不会误判）。原因：强暖偏色 `[1.40, 1.0, 0.65]` 下白块中心饱和度约 0.50–0.54，旧阈值会把它当彩色中心 → 不做白平衡 → 后续面在强暖光下出现 8 个「自动通过但贴纸错误」的面；调整后该变异 30/30 面全部正确，并作为 strict 用例锁进基准。
- **合成基准**（`tests/camera_accuracy.test.js`，确定性）：6 个 WCA Random State × 18 种变异 = **108 局 / 648 面 / 5,832 格**。变异覆盖：clean、暗光 ×0.42–0.58、亮光 ×1.05–1.25、暖/冷/绿偏色、噪声 ±10/±16、轻微模糊 r=2、暗光+偏色+噪声、印刷通道 jitter ±7%、饱和度 0.85 / 0.70、磨损混合、强暖 [1.40,1.0,0.65]、强冷 [0.70,1.0,1.35]、强反光（中心 k=130 / 单元 k=110）。
- **结果**：逐格准确率 **99.83%**（5819/5832）；完整 54 格全对率 **96.3%**（104/108 局）；自动通过（六面全 `ok` 且 54 格全对）**96.3%**；被自动通过但含错格的面 **0**；三态分布 ok 643 / review 0 / fail 5 —— 5 个失败全部来自强反光（`gloss-strong`）导致 1–4 格无法识别（`第 x 行第 y 列无法识别`，`status=fail`），属于预期内的显式拒绝（重拍或改色），不是静默误识别。
- **通用三通道标定（2026-12-30 复审跟进）**：`autoCalibrate` 由旧「固定绿通道的 5×5 R/B 增益 + RGB 残差」扩展为「三通道 log-gain（61 个对称候选）+ 全局 U 白平衡 / 本面中心 / gray-world / 白点估计 + log 空间局部精修」；残差改为 sRGB→CIELAB（D65）ΔE76 与 HSV（色相/饱和度）组合，并加入面向中性/U 白平衡/有效白点的偏色先验（`CALIB_PRIOR_WEIGHT = 0.5`）；对拟合残差过高的格子/整面标记 `uncertain` 进入 `review`。
- **强反光处理与校准歧义门（2026-12-31 复审跟进 / strong-glare 复核）**：采样阶段对「spread ≥ 24 且亮部最小通道显著升高」的白化高光格只取较暗 72% 像素再估计颜色/离散度（`HIGHLIGHT_SPREAD_MIN=24`），使镜面高光不再把中心格判成混合格而丢面；非白化彩色遮挡仍保持高 spread，不会被裁剪掩盖。候选评分保留偏色先验；`classifyFaceBest` 记录最佳候选与「会产生不同 9 格颜色网格」的次佳候选分差（`pick.margin`），若分差 > `-CALIB_AMBIG_MARGIN`（`CALIB_AMBIG_MARGIN = 0.04`，即次佳与最佳过于接近），差异格标 `uncertain` 并置 `calibrationAmbiguous=true` → 三态 `review`，阻断「错误但自洽的增益」被自动放行。`classifyFaceBest` / `CALIB_GRID` / `CALIB_GRID_LEGACY` / `CALIB_AMBIG_MARGIN` / `rgbToLab` / `deltaE76` / `faceResidual` 等可在 `src/camera.js` 中直接测试。**注意**：三通道对角增益 + Lab/HSV 残差仍是模型启发式，不是任意 ISP 非线性/混合光源的通用颜色校正，更不能替代真实贴纸照片验证。
- **独立合成/模拟盲测（blind，`seedBase=20270101`）**（`tools/camera_blind_bench.js --set blind` / `tests/camera_blind.test.js`，**非真实摄像头/非真实贴纸照片**）：8 个 WCA Random State × 14 个固定场景 = **112 局 / 672 面 / 6,048 格（每个 profile）**。场景覆盖：暖/冷/红/蓝/绿/品红偏色、逐面不同偏色、暖↔冷混合光（x 渐变）、绿↔品红混合光（y 渐变）、强反光、哑光/磨损印刷与 jitter、低光噪声、compact（240×180）/low-end（160×120 + 通道串扰 + gamma/对比/饱和 + 噪声）/HDR（320×240 + gamma/对比/饱和）设备模拟。对比三个配置：`global-wb`（仅 U 面白平衡，无逐照片标定）、`legacy`（b4815ad 的 R/B 网格 + RGB 残差，使用当前采样）、`general`（当前默认）。所有指标逐格/逐面与**真值贴纸状态**对比；合法重建另列，**不以 Cubie 合法性替代识别正确**：

  | 配置 | 逐格准确率（真值） | 面身份准确率 | 54 格全对（颜色） | 54 格全对（自动管线） | 合法状态重建 | 自动通过却错面/错格 | 自动全 `ok` 局占比 | 合法状态可求解 | 真值 54 格 + 合法 + 求解 |
  |---|---|---:|---:|---:|---:|---:|---:|---:|---:|
  | `global-wb` | 98.53% | 98.81% | 92.86% | 92.86% | 92.86% | 27 面 | 100% | 100% | 92.86% |
  | `legacy`（b4815ad 标定） | 99.82% | 99.70% | 93.75% | 91.96% | 91.96% | 9 面 | 100% | 100% | 91.96% |
  | `general`（当前） | **100%** | **100%** | **100%** | **100%** | **100%** | **0 面** | 91.96% | **100%** | **100%** |

  - `general` 在全部 14 个场景（含红/蓝/绿/品红/暖/冷偏色、逐面偏色、混合光源、强反光、哑光印刷、低光噪声、HDR/模糊与设备模拟）逐格、面身份、自动管线 54 格与合法重建全部 100%；`strong-glare` 由 92.59%/0% 提升为 100%（高光裁剪生效），且自动通过错面/错格仍为 0。
  - 盲测中 54 格全对（颜色）与自动管线全对分离、合法重建与真值分离；112 局合法重建全部与真值一致（`legalWrong=0`），测试仍保留 `legalWrong` 字段并断言两者不混淆。
  - 安全取舍：`general` 的自动全 `ok` 局占比（`autoAllOkRate`）为 **91.96%**，低于 `legacy` 的 100%——因为拟合安全门/校准歧义门会把边界/低光/反光/歧义面转入 `review` 要求人工确认；这是有意的安全取舍（换来自动通过错面/错格 0、全量 100%）。整魔方颜色约束消歧在 blind 上 112 局全部运行（`resolvedRuns=112`），但 0 个面被改动（`resolvedFaceChanges=0`）——逐面最优组合本来就是唯一合法组合；`full54` 口径是「按识别颜色重建是否等于真值」，不表示所有面都无需人工确认。
  - `--cubes 4` 子集（`tests/camera_blind.test.js`，56 局/profile）用于回归断言：`general` 逐格 ≥99.5%、54 格全对 ≥98%、合法重建 ≥98%、无自动通过错面/错格、合法状态求解 100%，且严格优于 `legacy`。
- **独立合成/模拟 holdout（`seedBase=20270307`，12 个新场景）**（`tools/camera_blind_bench.js --set holdout`）：在强反光修复与歧义门之后固定，**不参与上述盲测的诊断/调参**，包含更苛刻的品红偏色、逐面反向偏色、对角线混合光、不同位置强反光 + 模糊、磨损印刷模糊 2、极低光（×0.42–0.56）+ low-end ISP、HDR vivid。8 立方体 × 12 场景 = **96 局 / 576 面 / 5,184 格（每个 profile）**：

  | 配置 | 逐格准确率 | 面身份 | 54 格颜色全对 | 自动管线 54 格全对 | 合法重建 | 自动通过却错面/错格 | 合法但错 | 自动全 `ok` 局占比 | 合法状态可求解 | 真值端到端 |
  |---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
  | `global-wb` | 99.23% | 100% | 87.50% | 87.50% | 87.50% | 11 面 | 0 | 91.67% | 100% | 87.50% |
  | `legacy`（b4815ad 标定） | 99.48% | 99.13% | 86.46% | 83.33% | 83.33% | 23 面 | 0 | 100% | 100% | 83.33% |
  | `general`（当前，含整魔方约束消歧） | **100%** | **100%** | **100%** | **100%** | **100%** | **0 面** | 0 | 86.46% | **100%** | **100%** |

  - 上一轮把 `detectFaceRect` 固定前景阈值 56 改为按边框 p95 自适应（[24,56]）后，`holdout-lowlight` 从「面身份 87.5%、逐格 90.28%、自动管线 37.5%」提升为「面身份 100%、逐格 99.07%、自动管线 87.5%」，holdout 整体面身份 100%、逐格 99.85%、自动管线 97.92%。上一轮遗留的残余是 `holdout-magenta` 与 `holdout-lowlight` 各有 1/8 局（同一个 R 面在自洽错误增益下 4 格偏移；逐格 99.07%、自动管线 87.5%），歧义门只把它拦成 `review`。
  - **本轮（整魔方颜色约束消歧）**：`general` 管线收集每个面的候选校准网格，并在六张照片齐备后用「6 色各 9 格 + Cubie 合法性」对 6 面候选组合做联合求解（唯一合法组合或与次优合法组合分差 ≥ 0.05 才解析）。96 局全部解析成功（`resolvedRuns=96`），其中 `resolvedFaceChanges=2` 恰好修正了 `holdout-magenta` / `holdout-lowlight` 的两个残余 R 面；holdout 逐格/面身份/54 格颜色全对/自动管线 54 格全对/合法重建/真值端到端全部达到 **100%**，`silentWrongFaces=0`、`legalWrongRuns=0`、`resolutionAmbiguousRuns=0` 的安全不变量保持不变。`holdout-magenta` 的 R 面拟合通过（`fitOk`）→ 解析后 `ok`；`holdout-lowlight` 的 R 面候选拟合残差 0.33 > `CALIB_FIT_MAX=0.30` → 颜色已纠正为真值但仍保持 `review`（需人工确认），因此 `autoAllOkRate` 只从 85.42% 提升到 86.46%，不会把低拟合面伪装成自动通过。
  - `--cubes 2` 子集（`tests/camera_blind.test.js`，24 局/profile）：`general` 逐格 100%、面身份 100%、自动管线 100%、合法重建 100%、自动通过错面/错格 0；新增 8 立方体 holdout 专项回归（96 局，`tests/camera_blind.test.js`）断言 `full54ColorRate=full54Rate=1`、`resolvedRuns=96`、`resolvedFaceChanges>=2`、`silentWrongFaces=0`、`legalWrongRuns=0`；`tests/camera_resolve.test.js` 另对 `holdout-magenta` / `holdout-lowlight` 的 cube 7 帧做上传流程与 `tools/camera_real_eval.js` 离线评估端到端回归（6 张照片齐备前 R 面错误且 `review`，齐备后修正为真值，采用+确认 review 面后重建精确 `CubeModel` 并 1-look CFOP 求解）。
  - 安全取舍仍在：`general` 的 `autoAllOkRate` 为 86.46%（holdout）/ 91.96%（blind），`legacy` 为 100%，因为拟合门/歧义门仍把低光/强偏色/边界/低拟合面转入人工确认；整魔方约束消歧只修正颜色，不绕过拟合/置信度门。
  - **边界（必读）**：blind 与 holdout 都是固定场景的**合成/模拟帧**（含模拟 ISP/设备），并非真实相机、手机或真实贴纸照片数据集，盲测数字不能外推为真实扫描准确率；真机取景/对焦/真实反光/混合光源/真实贴纸材质与未参与调参的真实照片盲测集仍是后续验收项。

- **真实照片离线盲测承接工具（`tools/camera_real_eval.js`，Issue #4 遗留路径）**：本机没有摄像头，本轮先把「真实照片导入 + 人工标注真值 facelet + 同一套指标统计」的路径做成可执行 CLI，并用合成照片集端到端验证（**不是真机/真实照片验收**）。
  - **输入**：一个 manifest JSON（路径相对 manifest 文件）+ 每个魔方 6 张照片：
    ```json
    {
      "name": "real-photo-set-1",
      "calibrationProfile": "general",
      "cubes": [
        {
          "id": "cube-01",
          "truth": "UUUUUUUUUDDDDDDDDDFFFFFFFFFBBBBBBBBBLLLLLLLLLRRRRRRRRR",
          "faces": { "U": "cube-01/U.png", "D": "cube-01/D.png", "F": "cube-01/F.png", "B": "cube-01/B.png", "L": "cube-01/L.png", "R": "cube-01/R.png" },
          "rotations": { "U": 0, "D": 0, "F": 0, "B": 0, "L": 0, "R": 1 }
        }
      ]
    }
    ```
    `truth` 为 54 字符（顺序 `U,D,F,B,L,R` 各 9 格，模型面表行优先），也可用 `truthFaces: { "U": "UUUUUUUUU", ... }`；工具会用 `CubeCamera.assembleCube` 校验真值本身必须是合法魔方（非法真值直接报错，不会拿错误标签统计）。`rotations` 可选，表示扫描前顺时针旋转 90° 的次数（0–3）；照片朝向约定与上传引导一致（U/D 绿朝上，F/B/L/R 白朝上）。支持格式：**JPEG baseline**（SOF0/8-bit/Huffman/无 restart interval，1/3 分量、4:4:4/4:2:2/4:2:0，经 `tools/jpeg_decode.js`）、**PNG**（8-bit 灰度/GA/RGB/RGBA，非隔行）、**BMP**（24/32-bit 未压缩）、**PPM**（P6/P3）、**RGBA JSON**（`{width,height,data}` 或 base64）；progressive JPEG/HEIC 仍需先转为 PNG/PPM。manifest 或单个 cube 可设 `uploadMaxSide`（如 360）先双线性缩放到最长边 ≤ 该值再扫描，以镜像网页上传路径；省略/0 按原分辨率扫描。
  - **流程与指标**：与网页上传路径一致（先采用 U 面白平衡 → 每张照片 `face:'auto'` + `autoCalibrate` 重新扫描 → 三态门槛 → `assembleCube` 严格合法性 → CFOP 求解验证），输出与盲测同口径的 `cellAccuracy / faceDetectAccuracy / full54ColorRate / full54Rate / legalRebuildRate / legalWrongRuns / solveOkOnLegalRate / truthEndToEndRate / silentWrongFaces / autoAllOkRate`（2026-12-31 起另加逐面指标 `faceAllCorrectRate / faceOkRate / faceReviewRate / faceFailRate`，review 率 ≠ 识别错误率；`general` 配置同样启用整魔方候选约束消歧，并附带 `resolvedRuns / resolvedFaces / resolutionAmbiguousRuns`），以及逐魔方/逐面错误格与告警；逐格始终对照人工真值，合法性与真值分开统计。
  - **命令**：
    ```bash
    node tools/camera_real_eval.js --manifest path/to/manifest.json
    node tools/camera_real_eval.js --manifest path/to/manifest.json --json --out result.json
    node tools/camera_real_eval.js --manifest path/to/manifest.json --strict   # 有自动通过错面/错格或合法但错时退出码 1
    ```
  - **已用合成照片集端到端验证**（`tests/camera_real_eval.test.js`，3 项）：PNG 5 种滤波器 + BMP + PPM（P6/P3）+ RGBA JSON 解码往返；2 个 WCA Random State × 6 面合成照片（混合 PNG/BMP/PPM 格式、其中一面旋转 90° 后由 manifest `rotations` 纠正）写出到临时目录并用 CLI/模块评估：逐格 100%、面身份 100%、54 格全对 100%、合法重建 100%、`silentWrong=0`、`legalWrong=0`、合法求解 100%、`--strict` 退出码 0；非法真值/缺照片/`truthFaces` 与 `truth` 不一致均被拒绝。
  - **真实照片采集建议（待执行）**：≥ 20–30 个真实魔方，覆盖 2–3 台手机（含低端设备）、室内暖/冷光/混合光/反光/不同贴纸品牌与磨损；每个魔方拍 6 面并按上传引导朝向摆正（或记录 `rotations`）+ 人工逐面标注真值；跑上面的 CLI 后把 manifest 与结果 JSON 一起归档复查。**本轮没有真实照片，也没有真机摄像头验收；合成照片集只证明工具链路可用，不构成真实扫描准确率证据。**
## 步数实测

**测试环境**：Node v24.8.0 · Windows x64（win32 x64）· Intel Core i5-1340P（16 逻辑核）· 2026-12-29。10,000 局回归用 12 个 worker 线程并行跑，所以「平均耗时」是并行争用下的单局墙钟时间；单进程耗时见分阶段计时。

**样本**：40 个种子 `20261222..20261261` × 每 seed 250 局 = **10,000 局** WCA Random State（`src/scramble.js` 两阶段 Kociemba 随机状态生成）。seed `s` 的第 `i` 局 = 用 `mulberry32(s)` 连续抽出的第 `i` 个 `RandomState.scramble()`，同一 `(seed, i)` 永远得到同一打乱，可逐局复现。

**口径**：
- HTM（half-turn metric）：每个面转 90° / 180° 记 1 步；
- STM（slice-turn metric）：每个单层转动记 1 步（宽转记 2）；求解器只输出面转，故 STM == HTM，基准脚本逐局断言相等；
- QTM（quarter-turn metric）：180° 记 2 步；
- 阶段：Cross = `十字(白)`，F2L = `F2L-1..4`，OLL、PLL 各含两个子阶段。

| 指标 | HTM | STM | QTM |
| --- | --- | --- | --- |
| 平均 | **40.90** | 40.90 | 47.32 |
| 最短 / 中位 | 26 / 41 | 26 / 41 | 30 / 47 |
| P90 / P95 | 45 / 46 | 45 / 46 | 53 / 54 |
| P99 / 最长 | 48 / 56 | 48 / 56 | 57 / 67 |
| 求解成功率 | 10000/10000 | — | — |
| 1-look OLL/PLL | 10000/10000 | — | — |

分阶段平均步数（HTM）：Cross **6.92** · F2L **23.19** · OLL **7.76** · PLL **3.02**。

单局耗时（200 局、单进程、开启 `--profile`）：平均 **154 ms**（最大 293.5 ms）；分阶段：Cross 候选搜索 9.05 ms · F2L 28.35 ms · LL 112.28 ms（末层候选评估约占 73%）。

### 搜索预算 Pareto

同一 4 seed × 100 局 = 400 局（12 worker 并行，耗时同样含争用）下切换预算：

| 预算 | crossExtra / maxPlans / crossCandLimit / f2lKeep / f2lWindow / llCandEvals | 平均 HTM | P95 | 最长 | 平均耗时 |
| --- | --- | --- | --- | --- | --- |
| minimal | 2 / 4 / 64 / 12 / 12 / 4 | 46.24 | 52 | 57 | 12.0 ms |
| fast | 3 / 12 / 128 / 24 / 12 / 8 | 42.84 | 48 | 52 | 47.1 ms |
| **default** | 4 / 48 / 200 / 24 / 12 / 24 | **40.74** | 45 | 51 | 243.6 ms |
| deep | 5 / 96 / 400 / 24 / 16 / 24 | 39.54 | 44 | 51 | 536.6 ms |

（四档 `planScoreSlack` 均为 1；完整字段见 `bench-out/cfop_pareto.json`。）`deep` 比 `default` 平均再降 1.2 步但耗时约 2.2 倍，故默认取 `default`。

### 可复现数据

`bench-out/` 保存了本轮实测数据：
- `cfop_10k.jsonl`：10,000 局逐局记录（`seed, index, scramble, moves, htm, stm, qtm, ms, stages, llPath, ok`）；
- `cfop_10k_summary.json`：汇总、最差 3 局样例与环境信息；
- `cfop_pareto.json` / `cfop_profile_200.json`：Pareto 与分阶段耗时。

复现命令：

```bash
node tools/cfop_bench.js --seed-base 20261222 --seed-count 40 --rounds-per-seed 250 --workers 12 \
  --out bench-out/cfop_10k.jsonl --summary bench-out/cfop_10k_summary.json
node tools/cfop_bench.js --pareto --budgets minimal,fast,default,deep \
  --seed-base 20261222 --seed-count 4 --rounds-per-seed 100 --workers 12 --summary bench-out/cfop_pareto.json
node tools/cfop_bench.js --profile --workers 1 --seed-base 20261222 --seed-count 2 --rounds-per-seed 100 \
  --summary bench-out/cfop_profile_200.json
```

历史对照（旧口径，不可与本表直接相加）：同 seed `20261222` 的 800 局，优化前平均 43.45 HTM（最长 53），上一轮优化后 40.85（P50 41 / P90 44 / P99 48 / 最长 53）；本轮 10,000 局多种子平均 40.90（P50 41 / P90 45 / P95 46 / P99 48 / 最长 56）。

## 验证

```bash
node --test tests/                 # 全量 176 项；含 40 seed × 250 局回归，16 逻辑核约 10 分钟
CFOP_QUICK=1 node --test tests/    # 快速：同一套断言，回归缩为 4 seed × 25 局（约 1 分钟）
node tools/gen_ll_tables.js        # 严格校验并重建 OLL/PLL 表（失败即 throw；产物应与仓库一致）
python tools/build.py              # 重建单文件 index.html
node tools/e2e_smoke.js            # 可选：本机 Chrome/Edge 无头冒烟（/cube3d/ 子路径 + 假摄像头，约 10 秒）
node tools/camera_blind_bench.js   # 合成/模拟盲测对照：global-wb / legacy / general（默认 8 cubes × 14 场景，约 12 秒）
node tools/camera_blind_bench.js --set holdout   # 独立 holdout 合成/模拟盲测（8 cubes × 12 场景，约 12 秒）
node tools/camera_blind_bench.js --cubes 4 --set holdout --json   # 可指定局数/场景集与 JSON 输出
node tools/camera_real_eval.js --manifest path/to/manifest.json   # 真实照片盲测：离线评估 + 同一套指标
node tools/camera_real_eval.js --manifest tests/samples/set1/real-cube-1.manifest.json   # 真实相机照片 fixture set1（6 张 1536×864）
node tools/camera_real_eval.js --manifest tests/samples/set2/real-cube-2.manifest.json   # 真实相机照片 fixture set2（6 张 960×720，U/D 旋转 90°）
```

- **LL 表严格性**（`tools/ll_verify.js`、`tools/gen_ll_tables.js`、`tests/ll_tables.test.js`）：215 个 OLL、287 个 PLL 表项逐一在合法 F2L 状态下验证 12 个非 U 层块（4 F2L 角、4 F2L 棱、4 十字棱）与 6 个中心块的身份/位置/朝向不变；OLL 另对**全部 288 组合法顶层排列对**（4 角 × 4 棱各 24 种排列、要求 parity 相同：12×12 + 12×12 = 288）穷举验证朝向无关性（215 × 288 = 61,920 次检查，生成器与测试同口径，无抽样）；生成器对不合格表项、independence 失败或不完整表直接 `throw`（fail-fast），并二次校验即将写入求解器的算法；测试另在 **16 个随机合法状态 × 502 条算法 = 8,032 次全组合**（非轮转抽样）上验证非 U 层块不受影响，并用反例（单步面转、目标错误、破坏 F2L 的伪算法）确认严格检查确实会拒绝。
- **fastApplyMove 差分**（`tests/cfop_fastmove.test.js`）：求解器内部快速状态更新与权威 `CubeModel.applyMove` 在 18 种面转（`U D L R F B` 及 `'` / `2`；模型本身不支持宽转/中层转） × 61 个随机合法状态上逐 cubie 比对身份/位置/朝向矩阵/贴纸；随机序列逐步差分，正向后逆向必须精确回到原状态。
- **逐层动画一致性**（`tests/animation.test.js`）：18 种 move 逐一断言转动中只有目标层 9 个 cubie 做刚体旋转（其中 8 个非轴心 cubie 在 mid-angle 时 pos 或 rot 必须实际改变、轴心中心块位置不变而朝向转动）、非目标层逐分量不动；动画到目标角度时与 `CubeModel.applyMove` 离散状态一致；`CubeApp` 动画结束更新的是模型状态而非仅颜色；自动演示的 stage / formula / move 与每一步动画逐步同步。
- **教学系统**（`tests/lesson.test.js`，12 项）：Cross→4×F2L→OLL→PLL 分组在 raw 阶段边界上重放并复原；**精确边界断言**（12 个随机状态：Cross 组末白棱归位、F2L 组首未解/组末已解且不破坏已解槽位、OLL 组末全部朝向正确、PLL 组末全部归位，无容忍窗口）；raw ↔ simplified 映射逐条可追溯（每个 raw 步恰好覆盖一次、来源阶段/组/token、合并/抵消语义等价、跨组步骤 `jointSteps`）；确定性边界样例（Cross→F2L 逆转抵消、F2L→OLL 同面合并、OLL→PLL 合并 + 抵消、PLL skip、AUF-only PLL skip + 多段 F2L 公式 run、XCross 槽位跳过）；公式 token 与步骤 1:1 且严格递增；`viewAt` 阶段/分组/高亮；LBL 与边界情况；教学控制（播放 / 回退 / 跳转 / 跨边界往返与求解器逐步状态严格一致）；教学面板 DOM 渲染与转义；渲染器高亮（目标块/槽位 glow、不改变拾取几何）。
- **CFOP 契约**（`tests/cfop.test.js`）：1-look OLL/PLL 契约（`llPath === '1look'`，步骤带标准 OLL 1..57 / PLL Aa..Z 用例名）、10,000 局多种子 WCA Random State（`tools/cfop_bench.js`，每局独立回放打乱+解法校验复原、只含面转、STM==HTM，断言 100% 成功与 avg/p95/p99/max 上限）、四档搜索预算均给出合法 1-look 解、anti-cheat（`toState/fromState` 重建后再解）；基准每局另校验 `rawSteps/stepMap` 边界契约（raw 步只含面转、覆盖正好一次、raw 序列独立复原）。
- **摄像头录入**（`tests/auto_capture.test.js` 11 项 + `tests/camera.test.js` 15 项 + `tests/app_camera.test.js` 14 项 + `tests/camera_scheme.test.js` 3 项 + `tests/app_scheme.test.js` 5 项 + `tests/camera_resolve.test.js` 5 项 + `tests/camera_accuracy.test.js` 1 项 + `tests/camera_blind.test.js` 3 项 + `tests/camera_real_eval.test.js` 3 项）：HSV/参考色/白平衡增益；中心标定（亮度 ×0.45–1.25、轻度/强偏色 + 全局白平衡、中心不符、彩色中心不做白平衡、混合格降置信）；3×3 采样与朝向映射（6 面 + 12 个随机打乱往返）；`scanFrame` 六面 × clean/dim/bright/warm/cool/noisy/gloss/dim+cast+noise/mild blur 全部无误识别，严重模糊与手指遮挡被拒绝并给出中文告警（遮挡格置空、手动改色可复原真值）；自动检测（居中/偏移/旋转/缩小/无魔方帧）；六面拼装 → `CubeModel` → CFOP 1-look 求解 + 教学层；合法性门槛反例（缺面/未识别、颜色数量、中心不符、角扭转、棱翻转、两角交换奇偶、重复/非法块）；合成帧渲染器与 `rotateRgba`（2×2 像素级顺时针映射 + 非方帧宽高交换 + 4 次复原 + 旋转后扫描网格按顺时针旋转、转回后与真值一致、中心块不变可自动识别面）；**三态置信度门槛回归**（构造「九格均有颜色、其中一格洗白 U 置信度 0.38 < 0.45」：`status=review`、`ok=false`、`needsConfirm=true`、`lowConfidence` 按模型顺序报告且 U 面镜像到 `[2]`、不自动通过；略高置信度 0.51 → `ok`；未分类格/严重模糊/中心不符 → `fail`）；UI 层（无 `getUserMedia` 降级、权限/设备错误文案、超限重试、成功流/切换/关闭停止 track、内置模拟样例 → 3D → CFOP 求解、非法扫描被拒且不改动魔方、手动改色与朝向同步、`applyCapturedFrame` 自动推进与中心不符告警、上传降级提示、低置信度面不自动推进/红框高亮按朝向映射定位/未确认面拦截组装/「确认本面无误」放行/手动改色即确认/模糊与未识别面不可强行确认、上传照片中心块识面/旋转预览与采样同步/改选面不一致告警/无法识面需手动指定/采用前不写入面/全部采用与丢弃/待确认列表点击事件委托/重置清空待确认列表、`captureFace()` 视频帧→canvas 缩放（240×180 与 1280×720）→扫描入槽、视频未就绪/画布受限提示、`loadedmetadata` 分辨率变化后引导框重算、前后摄像头切换状态与旧流释放、切换失败无泄漏、重复打开不泄漏旧流且关闭不改动魔方）。新增通用三通道标定单测（CIELAB 参考白/黑/红绿距离、61 个对称三通道 log-gain 候选几何均值=1 且绿通道可变、legacy 25 项 R/B 保留作对照、强绿偏色下 `classifyFaceBest` 复原真值、先验残差字段）；**高光裁剪与遮挡回归**（六面强镜面高光下 `scanFrame` 仍 `ok` 且逐格等于真值、中心格 spread 被压到 ≤23；彩色非白化遮挡保持 spread ≥24 且绝不自动通过）；固定合成盲测回归（见上「独立合成/模拟盲测」）与独立 holdout 盲测（静默错误/合法但错 0）。**以上全部为合成帧 / 模拟设备 / 假 API（含假 `Audio`、假摄像头）验证；真实摄像头识别表现、真实快门音与完整 54 格全对率需真机样本统计，待真机复核。**
- **上传白平衡与重复面保护回归（Issue #4 复审 P1/P2）**：`tests/camera.test.js` 验证每张照片独立暖/冷偏色（U 面暖、D/F 冷/暖等相反色温）在无全局白平衡、套用 U 白平衡两种情况下都能逐格复原真值且不得把均匀紫色中心猜成任何面；`tests/app_camera.test.js` 覆盖六张不同偏色照片乱序导入、先采用 U 后采用其余面（同时验证 U 采纳后待采用照片被重算，故意破坏的缓存结果会被修复）、最后才采用 U（已采用上传面从原始帧重同步，人工破坏的条目会被修复）、乱序批量采用三种路径得到同一正确 `CubeModel` 状态；以及同面两张照片 + 已采集面再导入的批量采用拒绝静默覆盖、单张占用槽位二次确认显式替换、界面重复/已采集警告与错误提示。
- **Front/Up 配色方案与固定中心（Issue #5）**：`tests/camera_scheme.test.js`（3 项）验证相邻/相对/同色校验、24 组 Front/Up 六中心双射与 `schemeGuideUp`（默认 F/U 与旧 `GUIDE_UP` 逐面相等）、24×6=144 次合成帧扫描全部 `ok` 且逐格等于真值、`centerFixed=true` / `confidences[4]=1` / `uncertain[4]=false`、`photoColors[4]` 自动填充、紫色或错误视觉中心下固定中心仍生效且不产生告警；`tests/app_scheme.test.js`（5 项）验证默认方案与旧 `GUIDE_TEXT` 一致、非法 Front/Up 被拒绝且不改状态、`#cameraSchemeInfo` 颜色块映射与槽位 chips、固定中心格渲染（未拍摄也填充）且中心点击无效、已有扫描数据时切换方案先提示并可取消/再次确认后清空旧数据（不静默覆盖或重映射）、非默认方案（R/U、U/F、D/R）六面合成帧扫描重建精确 `CubeModel` 并 1-look CFOP 求解、视觉中心明显错色时判 `centerMismatch` 不自动通过、无法读取中心（紫色）时用其余 8 格回退增益恢复正常分类、手动编辑空白网格固定中心不可改且补齐其余 8 格可通过、上传照片在非默认方案下按 `schemeGuideUp` 映射并在乱序全部采用后重建求解、改选面与视觉中心不一致仍告警失败。**全部为合成帧/模拟，不含真机摄像头验证。**
- **采集即时反馈（Issue #4 follow-up A）**：`tests/app_feedback.test.js`（5 项）覆盖六面连续采集（每面 `ok` 后立即 `X 面已采集 ✓`、假 `Audio` 快门各 1 次且为内联 WAV data URL、闪白/取景框/按钮视觉状态与 `feedbackLog`）、重复拍摄覆盖（`X 面已更新 ✓`、六面完成时注明 `X 面已更新`、`covered=true`、快门再次触发、覆盖时按钮文本 `✓ 已更新`）、失败路径（无流/视频未就绪/画布像素读取失败：不播快门、`kind=fail`、`soundPlayed=false`、红色/黄色视觉反馈与 `✗ 未通过`，并保留原因与重试建议）、低置信度 `review`（不播成功快门、需人工确认、确认本身不补播）、`captureFace()` 真实取景→canvas→store 路径，以及静音开关/全局静音/`Audio` 缺失/`play()` 拒绝（autoplay 受限）/构造或播放同步抛错时均静默降级且视觉反馈保留。`tools/e2e_smoke.js` 在假摄像头会话中用假 `Audio` 覆盖上述浏览器端路径。
- **单面面内方向自动推断（Issue #4 follow-up B）**：`tests/camera_rotation.test.js`（7 项）覆盖 20 个随机合法魔方 × 6 面 × 确定性旋转（≥100 个唯一可解用例逐一断言补偿角度 `(4-k)%4`、恢复后颜色网格 / 完整 facelet 串 / Cubie 重建回读与真值完全一致；极少数歧义状态断言 `selected=null` 且真值旋转在合法候选内）、0 候选（单面纯色破坏颜色计数、错误中心格）、缺面/格数不足/非法面、复原态任意面 4 个合法旋转判歧义不任选、App 自动校正（模型/照片/置信度网格同步旋转、`autoRotated/rotationTurns`、恢复后六面组装为精确真值魔方、不播快门音）、歧义/0 候选/缺面/无效面均拒绝且原面不被修改；另复现 Issue #6 工作流（五个正确面 + 第六面 90° 旋转照片用 `photoToModelGrid` 的 3×3 嵌套网格直接作为 `colors`）：`assembleCameraCube()` 在未校正前因合法性失败（不是「缺少 F 面」）、显式 `cameraAutoRotateFace("F")` 后恢复精确真值并可组装，同时覆盖 `cameraStoreFace` 归一化嵌套网格与 `confirmCameraFace` 的嵌套输入。
- **P2 合成准确率基准**（`tests/camera_accuracy.test.js`）：6 个 WCA Random State × 18 种合成变异（亮度/冷暖/绿偏色、噪声 ±10/±16、轻微模糊、反光高光、贴纸印刷 jitter ±7%、饱和度 0.85/0.70、磨损混合、强暖偏色 [1.40,1.0,0.65]、强冷偏色 [0.70,1.0,1.35]）= 108 局 / 648 面 / 5,832 格：**逐格准确率 99.83%、完整 54 格全对率 96.3%、自动通过 54 格率 96.3%、被自动通过但含错格的面 = 0**；唯一失败为强反光（gloss k=130）导致 5 个面有 1–4 格无法识别 → 明确 `fail`/`review` 拒绝，绝不自动放行。同时锁定白平衡改进（见「颜色分类与合成准确率」）与逐变异 100% 断言。
- **整魔方颜色约束消歧（Issue #4 residual follow-up）**：`tests/camera_resolve.test.js`（5 项）验证 `resolveCubeCandidates` 在「一面次优候选更优但破坏颜色计数」时选出唯一合法真值组合、候选 `fitOk=false` 时颜色纠正但保持 `review`（9 格 uncertain/lowConfidence）、两个不同合法魔方分差 < `CUBE_RESOLVE_MARGIN` 时返回 `ambiguous` 不解析、分差足够时选低残差合法魔方、缺面/无合法组合不解析；`scanFrame({collectCandidates:true})` 返回模型顺序候选网格且包含真值网格、六面合成帧联合解析精确复原；App 上传流程对 `holdout-magenta`/`holdout-lowlight` cube 7 帧：第 6 张照片前 R 面仍为自洽错误 `review`，六张齐备后待采用照片结果自动纠正为真值（magenta `ok` / lowlight 颜色纠正但 `review`），采用 + 确认 review 面后重建精确 `CubeModel` 并 1-look CFOP 求解；`tools/camera_real_eval.js` 离线评估对同一两局输出 100% 逐格/54 格/合法重建、`silentWrongFaces=0`、`legalWrongRuns=0`、`resolvedRuns=2`、`resolvedFaces=12`。`tests/camera_blind.test.js` 新增 8 立方体 holdout（96 局）断言 `general` 全部 100% 且 `resolvedFaceChanges>=2`、静默错/合法但错均为 0。**全部为合成/模拟帧验证，不是真机/真实照片验收。**
- **部署与兼容**（`tests/deploy.test.js`，6 项）：`index.html` 单文件自包含（无外部 script/link/媒体、无 fetch/XHR/WebSocket/Service Worker/动态 import、无绝对 URL 与根绝对路径、无 `require(`、`module.exports` 仅限带 `typeof module` 守卫的 shim）；`<video autoplay playsinline muted>` 且不镜像；模块加载顺序 model→scramble→solver→cfop→lesson→camera→render→app；app.js 引用的全部 DOM id 在页面中恰好存在一次、无重复 id；`/cube3d/` 子路径下的 `?scramble= / ?moves= / ?method= / ?nosound=`、分享链接（保留子路径）、非法参数回滚复原态并 toast、剪贴板缺失时 prompt 兜底；`localStorage` 抛错时不崩溃；非 HTTPS/localhost（含旧浏览器无 `isSecureContext` 的 `http:` 远程主机）不调用 `getUserMedia` 并给出 HTTPS/上传/模拟样例提示；体积预算（raw ≤ 480 KiB = 491,520 字节、gzip ≤ 130 KiB = 133,120 字节；当前 474,763 字节 / 128,772 字节（gzip -6））。
- **键盘分派**（`tests/app_keys.test.js`，5 项）：`Space` 在连续自动演示中走 `togglePause`、在单步模式（单步/上一步/跳转后 `stepping=true`）走 `singleStep`、步骤结束或未载入时回落 `togglePause`；`→`/`←` 单步/回退；帮助/摄像头弹窗打开时忽略 `Space`（`Esc` 关闭）；真实 `singleStep`/`togglePause` 对 `stepping` 的置位/清除与整局复原。
- 其余：白上绿前、`zongwave` 中心标记不改变贴纸颜色身份、LBL / 渲染 / 打乱测试。
- **CI**（`.github/workflows/ci.yml`）：push / PR 上运行 LL 表重建 + `git diff --exit-code`、`CFOP_QUICK=1 node --test tests/`、`python3 tools/build.py` + `git diff --exit-code`；`full-regression`（全量 10,000 局回归）**仅在 `workflow_dispatch` 且勾选 `full=true` 时运行**（push 上按设计为 skipped，避免每次 push 跑 10k 局）；需要 Actions 侧全量证据时手动触发 `workflow_dispatch`（`full=true`）并附 run 链接。

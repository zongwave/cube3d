<p align="center">
  <img src="assets/logo.png" width="120" alt="Cube3D logo">
</p>

# Cube3D · 浏览器 3D 魔方（离线单文件）

一个完全离线的浏览器 3D 魔方游戏。没有 CDN、npm 包、网络字体或外部图片；最终 `index.html` 由 `tools/build.py` 生成，可以直接双击通过 `file://` 打开。内置 **CFOP（速拧，默认）** 与 **LBL（分层法）** 两套求解器，可在控制栏切换。

## 快速开始

直接用浏览器打开：

```text
C:\Zong\Code\cube3d\index.html
```

重新生成单文件：

```bash
cd C:\Zong\Code\cube3d
python tools/build.py
```

运行测试：

```bash
cd C:\Zong\Code\cube3d
node --test tests
node --check src\model.js
node --check src\solver.js
node --check src\solver_cfop.js
node --check src\render.js
node --check src\app.js
```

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
| `S` | 打乱（20–25 步，记录序列，可复制分享链接） |
| `Space` | 暂停 / 继续自动演示 |
| `Backspace` | 撤销 |
| `H` | 打开 / 关闭帮助 |
| `X/Y/Z` | 微调视角（可选） |

按钮还提供：打乱、自动复原、暂停/继续、单步、0.25×/0.5×/1×/2×/4× 调速、进度条、撤销、重做、重置、音效开关、跳过打乱动画。

## URL 参数

```text
?scramble=R%20U%20R'     复现打乱
?moves=R%20U%20R'        直接注入走法序列
?method=CFOP|LBL         指定本次解法（默认 CFOP）
?nosound=1               静音
```

可以同时带 `scramble` 和 `moves`，会按先后顺序应用。控制栏的解法选择会持久化到 `localStorage`（键 `cube3d.solverMethod`）。

## 项目结构

```text
C:\Zong\Code\cube3d\
├─ index.html              生成物，双击即可运行
├─ README.md
├─ src\
│  ├─ model.js             纯魔方状态机（26 cubie）
│  ├─ solver.js            LBL 阶段求解器（含白十字 BFS 表）
│  ├─ solver_cfop.js       CFOP：Cross / F2L / 2-look OLL / 2-look PLL
│  ├─ render.js            Canvas 2D 手写 3D 渲染
│  └─ app.js               UI、动画、计时、输入、音效、URL
├─ tools\
│  └─ build.py             仅标准库，拼装单文件 index.html
└─ tests\
   ├─ model.test.js
   ├─ solver.test.js
   ├─ cfop.test.js          CFOP 500 局 + 反作弊 200 局
   └─ index.js             让 `node --test tests` 的目录入口也能工作
```

## 架构说明

### 模型 `src/model.js`

- 26 个 cubie：8 角、12 棱、6 中心。
- 每个 cubie 记录位置 `pos`、朝向矩阵 `rot`、局部贴纸颜色。
- 世界坐标约定：`+x = R`、`-x = L`、`+y = U`、`-y = D`、`+z = F`、`-z = B`。
- 颜色：`U=黄`、`D=白`、`R=红`、`L=橙`、`F=绿`、`B=蓝`。
- 走法严格按 Singmaster：面名表示从该面外侧看顺时针。
- 支持 `U U' U2 D D' D2 L L' L2 R R' R2 F F' F2 B B' B2`。
- `applySequence("R U R' U'")`、`invertSequence()`、克隆、状态序列化、`isSolved()`。
- 不用 54 贴纸字符串硬编码，渲染和合法性判断都从 cubie 状态推导。

### 求解器 `src/solver.js`

阶段化 LBL，不依赖“反转打乱序列”：

1. `十字(白)`：白中心朝下；对 4 条白棱的状态投影建立 190,080 状态的查找表，BFS 生成最短插入路径。
2. `第一层角`：逐角识别位置/朝向，使用 `R U R'`、`F' U' F`、`R U2 R' U' R U R'` 等角块公式；必要时先把底层错误角块取出。
3. `中棱(F2L)`：逐棱识别，使用 `U R U' R' U' F' U F` 等标准中棱公式；错误槽位先取出再插入。
4. `顶面十字`：在保持 F2L 的宏动作上做代价最短搜索（`F R U R' U' F'` / 逆公式 / U 调整）。
5. `顶面朝向(OLL)`：Sune / Antisune / U 调整的宏搜索。
6. `顶层排列(PLL)`：T 交换、U 棱三循环、角三循环、U 调整上的 Dijkstra 宏搜索。

每一步都带有：

- `move`：Singmaster 走法
- `stage`：中文阶段名
- `formula`：所属公式名

`solve()` 返回：

```js
{
  ok: true,
  moves: ['R', 'U', ...],          // 纯走法数组，便于直接 applySequence
  steps: [{ move, stage, formula }, ...],
  stages: [{ name, moves, steps }, ...],
  reason?: string                  // ok:false 时给出原因
}
```

如果阶段搜索失败，会返回 `ok:false` 和原因，不会返回错误步骤。

### CFOP 求解器 `src/solver_cfop.js`

`CubeSolverCFOP.solve(state)` 返回结构与 LBL 完全同构（`ok/moves/steps/stages/solvedAlready/reason`），阶段名为：

`十字(白)` → `F2L-1..4` → `OLL-棱朝向` → `OLL-角朝向` → `PLL-角排列` → `PLL-棱排列`。

- **Cross**：直接复用 `CubeSolver._solveCross` 的 190,080 状态 BFS 表，最短白十字（≤8 步）。
- **F2L**：预生成并验证 41 个标准 case（角/棱位置 + 朝向，公式为 `F2L-01..41`）。每个槽位先查表；识别失败时先把目标对所在槽位取出再重试。求解时会尝试 24 种槽位顺序，取总步数最短的一组。
- **OLL**：两段式。先处理顶面棱朝向（点 / 线 / L，3 条公式），再处理 7 个角朝向 case（Sune / Antisune / H / Pi / U / T / L）；每个 case 的名字写入 `steps[].formula`，并汇总到 `stages[].cases`。
- **PLL**：两段式。角排列使用完整 24 状态表（Aa / Ab / T / Y / E，另含 4-cycle 与 AUF 情况，按 case 名写入 formula）；棱排列使用 Ua / Ub / H（Z 用两条 U-perm 组合，当前 22 步）。每个 case 的名字写入 `steps[].formula` 与 `stages[].cases`。
- 所有查表数据都在构建期生成并用 `tests/cfop.test.js` 的 700 局随机/重建局面回归验证；运行时只做查表 + 应用公式。

### 渲染 `src/render.js`

- Canvas 2D 手写透视投影。
- 逐个绘制可见贴纸面，按视角法线做背面剔除。
- 所有可见面按深度排序（画家算法）。
- 每个面按世界法线和光照方向做亮度变化，黑色边框模拟塑料块。
- 转动时，该层 9 个 cubie 绕对应轴按 ease-out 平滑旋转，结束后吸附到离散模型状态。
- 高 DPI：按 `devicePixelRatio` 设置画布像素。
- 拾取：绘制时记录每个贴纸面的屏幕多边形，点击时用点在多边形内测试从近到远拾取。
- 选中外层后绘制发光边框和两个弧形箭头按钮。

### UI `src/app.js`

- 单动画队列：当前动画期间可排队 1 个手动输入；自动演示/打乱使用队列顺序播放。
- 打乱、自动复原、暂停/继续、单步、调速、进度条。
- 计时、最佳时间/最少步数（`localStorage`）。
- 撤销/重做、重置确认。
- 最近 8 步、打乱序列、复制分享链接。
- 首次进入自动提示帮助一次（`localStorage`）。
- WebAudio 合成点击音，默认开，可关；`?nosound=1` 静音。
- 已复原时外发光 + 撒花粒子。

### 构建 `tools/build.py`

- 只使用 Python 标准库。
- 读取 `src/model.js`、`src/solver.js`、`src/solver_cfop.js`、`src/render.js`、`src/app.js`。
- 删除源码中 `/* NODE_ONLY_START */ ... /* NODE_ONLY_END */` 内的 Node 专用 `require` / `module.exports` 片段，保证浏览器单文件没有 `require(` 或 `import ` 残留。
- 内联 CSS、HTML 骨架和全部 JS，写出 `index.html`。

## 已知限制

- CFOP 采用 **2-look OLL / 2-look PLL**，不是全量 57 OLL + 21 PLL：OLL 角和 PLL 棱的某些 case 由两条公式组合，PLL 的 Z 目前为 22 步；PLL 角排列表覆盖全部 24 个状态（Aa / Ab / T / Y / E / 4-cycle / AUF），超过题目要求的 3 个 case。整体不是最短解，但平均约 69 步、最大约 97 步（500 局随机 25 步测试）。
- F2L 使用 41 个标准 case + “取出再重试”兜底；若局面落在非常规的槽位组合，会多花几步取出。24 种槽位顺序是穷举，不做更深的前瞻。
- LBL 不是最短解：平均约 111 步，最大约 160 步，不会超过测试中的 200 步上限。
- 白十字查表（190,080 状态 BFS）仍是惰性构建，但已改为**完美秩 + 直接寻址**：首次构建约 30ms（之前约 1s），首次「自动复原」整体仍远低于 150ms。
- 鼠标转面采用“点击面 → 点弧形箭头”的方式，没有做拖拽判向，以避免误触。
- 动画性能和低端设备帧率有关；渲染只画可见贴纸面，一般负担很轻。
- 只持久化最佳时间/最少步数和解法选择，不持久化当前魔方局面。
- 无第三方库，因此没有 WebGL / 3D 引擎；所有投影、剔除、排序、拾取均为手写 Canvas 2D。

## 验证记录

- `node --test tests`：13/13 通过（LBL 200 局 + CFOP 500 局 + CFOP 反作弊 200 局等）。
- CFOP 500 局随机 25 步（独立 `node --test tests/cfop.test.js`，含首次建表）：**500/500 通过**；多次运行平均 **68.9–70.0 步**、最大 **91–97 步**、平均 **3.7–4.2ms**、单次最大 **36–39ms**（<150ms）。全套件同进程运行（LBL 先预热建表）时平均 **68.8–70.0 步**、最大 **93–97 步**、平均 **3.7–3.8ms**、单次最大 **6–11ms**。
- CFOP 反作弊：随机游走局面 `toState()` → `CubeModel.fromState()` 重建后求解，**200/200 通过**。
- 同 50 局对比（一次运行）：CFOP 平均 **69.66 步**（最大 88） vs LBL 平均 **110.64 步**（最大 130），双方均 0 失败。
- `node --check src/*.js`：无语法错误。
- `python tools/build.py`：成功，生成单文件 `index.html`，浏览器侧无 `require(` / `import `；`CubeSolverCFOP` 出现 5 次。
- Headless Edge 冒烟（`--headless --dump-dom`，注入一次性 probe）：页面无 JS 异常；`CubeApp` 正常初始化；CFOP 求解 + 应用后 `isSolved()===true`；HUD 显示 `CFOP · N 步 · Cross / F2L / OLL / PLL`；强制 CFOP 失败时正确回落到 LBL，`solveWarn` 显示失败原因。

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
| `Space` | 暂停 / 继续自动演示 |
| `Backspace` | 撤销 |
| `H` | 打开 / 关闭帮助 |

按钮还提供：打乱、自动复原、暂停/继续、单步、0.25×–4× 调速、进度条、撤销/重做、重置、音效开关、跳过打乱动画。

## 项目结构

```text
cube3d/
├─ index.html          生成物，双击即可运行
├─ src/
│  ├─ model.js         纯魔方状态机（26 cubie，Singmaster 走法，白上绿前）
│  ├─ solver.js        LBL 阶段求解器（白十字 190,080 状态 BFS 表）
│  ├─ solver_cfop.js   CFOP：Cross / F2L / 1-look OLL / 1-look PLL
│  ├─ scramble.js      WCA Random State（两阶段 Kociemba）
│  ├─ render.js        Canvas 2D 手写 3D 渲染（透视投影 / 画家算法 / 拾取）
│  └─ app.js           UI、动画、计时、输入、音效、URL
├─ tools/
│  ├─ build.py         仅标准库，拼装单文件 index.html
│  └─ gen_ll_tables.js 末层表生成脚本
└─ tests/              node 自跑测试（27 项）
```

## 求解器要点

- **LBL**：白十字 → 一层角 → 中棱 → 顶十字 → OLL → PLL，阶段化搜索，每步带 `stage` 与 `formula` 标注；实测 200 局平均约 **111 步**。
- **CFOP**：
  - Cross 使用白十字 190,080 状态 BFS 最优表；
  - 枚举最优十字及最多多 3 步的候选，用“前两组 F2L 代价”筛选，最多完整评估 24 个候选，做 XCross 式的交叉/首组联合择优；
  - F2L 预验证 41 个标准 case，穷举 24 种槽位顺序，并对每个十字候选保留最有希望的前 12 个末层状态；
  - OLL/PLL 使用 1-look 表，联合选择 AUF 与表项，使 AUF 可与前一转动合并；
  - 相邻同面转动会合并/消除，最终输出只含 `U D L R F B` 的 HTM 转动，无宽转 `RrUu`、无整体转动。
- 两套求解器返回结构同构（`ok / moves / steps / stages`），CFOP 阶段失败时返回原因并自动回落 LBL。

## 步数实测（诚实说明）

固定种子 `20261222` 的 **200 个 WCA Random State**，按 HTM（半转记 1 步）统计：

| 项目 | 数值 |
| --- | --- |
| 平均步数 | **43.37** |
| 最长步数 | **53** |
| 中位数 / P90 / P99 | 43 / 47 / 50 |
| 平均求解耗时 | 约 326 ms/局（Node 24，含搜索） |
| 求解成功率 | 200/200 |

结论：当前实现已从约 52 步降到约 43 步，但 **没有达到 40 步以内，更没有“30 多步”**。继续压到 30 多步需要真正的 XCross/ZB 或更完整的自由槽位搜索，而不仅是 F2L 插入和末层 AUF 的局部优化；本仓库不虚报这一目标。CFOP 速拧本身平均 55–60 HTM 也属正常，40 步以内属于高级/接近最优的范畴。

## 验证

```bash
node tests/index.js
python tools/build.py
```

- `node tests/index.js`：27 项全部通过，覆盖白上朝向、`zongwave` 中心标记不改变贴纸颜色身份、CFOP 对 200 个 WCA Random State 全部复原、打乱合法可逆且无相邻同面连续。
- `python tools/build.py`：重新生成单文件 `index.html`，无外部依赖。

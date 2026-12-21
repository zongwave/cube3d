<p align="center">
  <img src="assets/logo.png" width="120" alt="Cube3D logo">
</p>

# Cube3D · 浏览器 3D 魔方（离线单文件）

一个完全离线的浏览器 3D 魔方游戏：没有 CDN、npm 包、网络字体或外部图片，`index.html` 双击即可通过 `file://` 打开。内置 **CFOP（速拧，默认）** 与 **LBL（分层法）** 两套求解器，可在控制栏切换。

**在线试玩：** https://zongwave.github.io/cube3d/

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

按钮还提供：打乱、自动复原、暂停/继续、单步、0.25×–4× 调速、进度条、撤销/重做、重置、音效开关、跳过打乱动画。

## URL 参数

```text
?scramble=R%20U%20R'     复现打乱
?moves=R%20U%20R'        直接注入走法序列
?method=CFOP|LBL         指定本次解法（默认 CFOP）
?nosound=1               静音
```

可以同时带 `scramble` 和 `moves`，按先后顺序应用。解法选择持久化在 `localStorage`（键 `cube3d.solverMethod`）。

## 项目结构

```text
cube3d/
├─ index.html          生成物，双击即可运行
├─ src/
│  ├─ model.js         纯魔方状态机（26 cubie，Singmaster 走法）
│  ├─ solver.js        LBL 阶段求解器（白十字 190,080 状态 BFS 表）
│  ├─ solver_cfop.js   CFOP：Cross / F2L / 2-look OLL / 2-look PLL
│  ├─ render.js        Canvas 2D 手写 3D 渲染（透视投影 / 画家算法 / 拾取）
│  └─ app.js           UI、动画、计时、输入、音效、URL
├─ tools/
│  └─ build.py         仅标准库，拼装单文件 index.html
└─ tests/              node --test 套件（LBL 200 局 + CFOP 700 局）
```

## 求解器要点

- **LBL**：十字(白) → 一层角 → 中棱 → 顶十字 → OLL → PLL，阶段化搜索，每步带 `stage` 与 `formula` 标注；平均约 111 步。
- **CFOP**：Cross 复用白十字 BFS 表；F2L 预验证 41 个标准 case 并穷举 24 种槽位顺序；OLL/PLL 为 2-look 查表；平均约 69 步、单局平均约 4ms。
- 两套求解器返回结构同构（`ok / moves / steps / stages`），阶段失败时返回原因并自动回落 LBL。

## 验证

`node --test tests` 13/13 通过：LBL 200 局、CFOP 500 局全解出、反作弊重建局面 200 局、Headless 冒烟无 JS 异常。

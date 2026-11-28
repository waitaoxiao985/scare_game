# 幸福里 404：夜间抄表守则

> **v1.0.0** · 第一人称复古 3D 像素风 · 中式民俗规则怪谈恐怖游戏  
> **技术栈**：`Three.js` · `WebGL (GLSL)` · `Canvas2D` · `Web Audio API` · `Vite`

1999 年 11 月 27 日深夜零点，你作为城南供电所临时抄表员，手握接触不良的铁壳手电与一册《夜间抄表与巡楼守则》，必须在凌晨六点前完成即将拆迁的 **幸福里 4 号楼（1F–7F）** 夜间抄表任务——照着夹板上写的做，别自己拿主意。

---

## 实机截图

| 标题界面 | 3D 像素楼道（1F） | 《夜间抄表守则》夹板 |
| :---: | :---: | :---: |
| ![标题界面](docs/screenshots/title.png) | ![3D 像素楼道](docs/screenshots/corridor.png) | ![夜间抄表守则](docs/screenshots/clipboard.png) |

---

## 核心亮点

- **复古 3D 像素抖动美学**：`384×216` 超低分辨率离屏渲染 + **Bayer 4×4 有序像素网点抖动 Shader**，还原千禧年 VHS 质感的墨绿墙裙、老式电表箱与昏黄声控灯。
- **零外部资产纯程序化生成**：无任何外部 `.glb` 模型与 `.mp3` 音频，所有贴图（水磨石、春联、动态旋转铝盘电表）由 `Canvas2D` 实时绘制，所有环境底噪、水泥混响与走调戏腔由 `Web Audio API` 实时合成。
- **动作化规则博弈**：不止“看一眼就走”——每层必须深入走廊拉开电表箱核对读数（`E`），并根据 **6 条铁律**应对 **12 种民俗异常**（关手电屏息、跺脚震亮声控灯、低头严禁回头、摸黑敲门核验、识破黑章假通知）。
- **无缝循环与双结局叙事**：非欧几里得折返楼梯实现一镜到底楼层切换；随着异常档案解锁，逐步拼凑“中元节 404 火灾”隐藏真相，触发「侥幸下班」或「404 结案」双结局。

---

## 操作指南

| 按键 | 功能 |
| :--- | :--- |
| `W / A / S / D` | 移动 |
| `鼠标移动` | 环顾四周 / 低头看地（点击画面锁定视角，亦支持左键拖拽） |
| `E` | 交互（开闭电表箱 / 记录单签字） |
| `Tab` | 举起 / 放下《抄表守则》夹板 |
| `F` / `B` | 开关手电筒 / 拍打接触不良的手电 |
| `Space` | 用力跺脚震亮声控灯 |
| `R` | 敲门三下 |

---

## 快速开始

```bash
# 安装依赖
npm install

# 启动本地开发服务器 (默认端口 5173)
npm run dev

# 构建生产版本
npm run build
```

---

## 项目结构

```text
scare_game/
├── index.html                      # 画布容器与复古 CRT UI 样式
├── GAME_DESIGN.md                  # 完整游戏设计方案 (GDD & TDD)
├── docs/screenshots/               # README 实机截图
└── src/
    ├── main.js                     # 主循环与全局状态机
    ├── config/rulesAndAnomalies.js # 六大守则、12 种异常元数据与剧情碎片
    ├── rendering/PixelRenderer.js  # 384×216 离屏渲染与 Bayer 抖动 Shader
    ├── textures/ProceduralTextures.js # 程序化像素纹理与动态电表 Canvas
    ├── world/CorridorScene.js      # 模块化筒子楼走廊与折返楼梯
    ├── world/LightingSystem.js     # 声控灯状态机与老式手电筒
    ├── player/PlayerController.js  # 第一人称碰撞移动与视角俯仰传感
    ├── systems/AnomalyManager.js   # 楼层调度、无缝传送与违规判定
    ├── audio/SynthAudio.js         # Web Audio API 纯合成空间音效引擎
    └── ui/UIManager.js             # 守则夹板、异常档案簿与双结局演出
```

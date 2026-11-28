# 幸福里 404：夜间抄表守则 (Xingfu Li 404)

> **v2.0.1** · 第一人称复古 3D 像素风 · 中式民俗规则怪谈恐怖游戏  
> **在线试玩 (GitHub Pages)**：[https://waitaoxiao985.github.io/scare_game/](https://waitaoxiao985.github.io/scare_game/)  
> **技术栈**：`React 19` · `TypeScript` · `Three.js` · `Tailwind CSS v4` · `Web Audio API` · `Vite 8`

1999 年 11 月 27 日深夜零点，你作为城南供电所临时抄表员，手握接触不良的铁壳手电与一册《夜间抄表与巡楼守则》，在即将拆迁的 **幸福里 4 号楼** 展开夜间巡检——照着木夹板上写的做，别自己拿主意。

---

## 实机截图

| 标题封面与主视觉 | 1F 3D 像素走廊实机 | 《夜间抄表与巡楼守则》木夹板 |
| :---: | :---: | :---: |
| ![标题封面](docs/screenshots/title.png) | ![3D 像素走廊](docs/screenshots/corridor.png) | ![夜间抄表守则](docs/screenshots/clipboard.png) |

---

## 核心特性

- **1999 复古像素与 Bayer 抖动光影**：支持主视觉封面舞台（`404 门廊` / `电表惊魂` / `竖版海报` 三套构图 + `琥珀` / `血红` / `停电` 光影与封面工作室实时调参），配合 `Bayer 4×4` 有序抖动与 CRT 扫描线还原千禧年录像带质感。
- **扩展 1F 四区域 3D 立体巡楼**：基于 Three.js 搭建 **单元门厅、主走廊、西侧翼、东侧折返楼梯** 四大连通区域，支持偏航角相对移动、圆-墙体平滑滑动碰撞与 3 处电表箱核验点。
- **楼梯折返处的无尽深渊 (v2.0.1)**：移除东侧楼梯平台尽头的尽头墙，接入深度达 13.2 米的无底深渊暗道，采用程序化透明度溶黑渐变阴影（Abyssal Shadow-Melt），呈现吞噬手电光线的无尽黑暗空间。
- **动态手电电量与黑暗恐惧系统**：手电开启持续耗电，低电量（`<15%`）触发垂死闪烁，需在黑暗中搜寻 **8 节备用电池**；长时间滞留黑暗会累积暴露度并触发视觉幻觉与心跳加速（BPM 与音量动态随恐怖事件与停留时长攀升）。
- **零外部音频纯程序化合成**：`Web Audio API` 实时合成 50Hz 镇流器底噪、区域化脚步声（水泥地 / 潮湿地面 / 远处木板吱呀）、心跳脉冲、敲门回响与随机恐怖声效。
- **工程化与单元测试保障**：TypeScript 严格类型校验 + 32 项自动化单元测试覆盖电池、心跳、幻觉、脚步节奏、走廊碰撞与恐怖事件调度。

---

## 操作指南

| 按键 | 功能 |
| :--- | :--- |
| `W / A / S / D` | 前后左右移动 |
| `鼠标移动` | 环顾四周（点击画面锁定视角，支持 `Q / E` 或右键拖拽视角） |
| `F` | 开关铁壳手电筒 |
| `Space` | 用力跺脚震亮声控灯 |
| `E` | 打开电表箱核验 / 拾取备用电池 |
| `Tab` | 举起 / 放下《夜间抄表与巡楼守则》木夹板 |
| `Esc` | 暂停 / 返回 |

---

## 快速开始

```bash
# 安装依赖
npm install

# 启动本地开发服务器 (默认端口 3000)
npm run dev

# TypeScript 类型检查
npm run lint

# 运行单元测试 (32 项)
npx tsx --test src/utils/*.test.ts

# 构建生产版本
npm run build
```

---

## 项目结构

```text
scare_game/
├── .github/workflows/deploy.yml       # GitHub Pages 自动构建与部署工作流
├── index.html                         # 应用入口 HTML
├── package.json                       # 依赖与脚本配置
├── vite.config.ts                     # Vite 8 + Tailwind v4 构建与资源拷贝配置
├── GAME_DESIGN.md                     # 游戏设计文档 (GDD & TDD)
├── docs/screenshots/                  # README 实机截图
└── src/
    ├── App.tsx                        # 主应用状态机与覆盖层调度
    ├── audio/ambientAudio.ts          # Web Audio API 空间环境音与恐怖音效合成
    ├── components/
    │   ├── Corridor3DScene.tsx        # Three.js 3D 筒子楼场景渲染与光影
    │   ├── CorridorPreview.tsx        # 1F 巡楼交互主控（碰撞/电量/心跳/幻觉）
    │   ├── CoverStage.tsx             # 标题封面主视觉舞台与 Bayer 抖动层
    │   ├── CoverStudioDrawer.tsx      # 封面工作室实时调试抽屉
    │   ├── TitleEmblem.tsx            # 1999 复古像素标题徽标
    │   ├── ClipboardModal.tsx         # 《夜间抄表与巡楼守则》木夹板弹窗
    │   └── ArchiveModal.tsx           # 异常档案簿弹窗
    ├── data/gameData.ts               # 守则、异常档案、封面预设与光影配置
    ├── scene/                         # 3D 程序化纹理、门廊模型与楼层道具
    └── utils/                         # 核心引擎（电池/心跳/幻觉/脚步/碰撞/触发器）及单测
```

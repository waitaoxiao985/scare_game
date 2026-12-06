# 《幸福里 404：夜间抄表守则》系统架构说明

> 本文档面向所有人类开发者与 AI Agent，用最短篇幅讲清核心模块如何协同工作。
> 文件清单与超大文件精确行号请直接查阅 [CODEBASE_MAP.md](./CODEBASE_MAP.md)（由 `npm run codemap` 自动维护）。

---

## 1. 整体分层与数据流

```mermaid
flowchart TD
  App["src/App.tsx\n标题页 / 序章 / 阶段切换 / 全局弹窗"] --> Preview["src/components/CorridorPreview.tsx\n总控协调层 · 离散流程状态 & 20Hz 逻辑回调"]
  Preview --> Scene["src/components/Corridor3DScene.tsx\nThree.js WebGL2 3D 引擎 · rAF 主循环"]
  Preview --> Store["src/utils/gameStore.ts\n外部可变状态中心（零 React 依赖）"]
  Scene -->|"高频位姿 60Hz"| Pose["src/utils/playerPoseStore.ts\n玩家 x/z/yaw/pitch 广播"]
  Scene -->|"onFixedStep(1/20s)"| Preview
  Scene -->|"离散交互 / 遥测回调"| Preview
  Store -->|"useGameSelector 量化订阅"| HUD["src/components/hud/*\n心率 / 电量 / 禁忌 / 准星 / 路标 / 对讲机"]
  Pose --> Radar["CircularRadarMinimap & HudWaypointBeacon"]
  Preview --> Audio["src/audio/ambientAudio.ts\nWeb Audio 程序化环境音 & 惊吓音效"]
  Preview --> Engines["src/utils/*Engine.ts\n纯函数玩法引擎（规则 / 女鬼 / 心率 / 电量 / 教学 / 序章 / 存档）"]
  Scene --> Builders["src/scene/* + floorBlueprints.ts + buildingLayouts.ts\n7 层编译 / 静态合批 / GLB 模板 / 动态门扇 / 后期着色"]
  App -.->|"window.desktopGame"| Desktop["desktop/*.cjs\nElectron 壳 · 首启全屏 · blockmap 差量自动更新"]
```

---

## 2. 双循环与“零高频重渲染”架构

游戏严格分离**高频运行态**与**离散 UI 态**：

| 频率 | 驱动源 | 负责内容 | 状态承载 |
| :--- | :--- | :--- | :--- |
| **60Hz rAF** | `Corridor3DScene.tsx` | 相机控制、WASD 移动与圆形碰撞、准星射线/视线遮挡、门扇开合动画、女鬼步进与 GLB 骨骼动画、手电/灯光池、后期 Pass、推门/死亡演出 | 局部 `ref` / 预分配 Scratch 对象 + `playerPoseStore.ts` |
| **20Hz 固定步长** | `fixedStep.ts`（由 rAF 驱动回调 `onFixedStep`） | 心率与急性压力演算、电量消耗、暗处幻觉、规则 3/4 禁忌判定、对讲机节拍、应急电池补给、音频同步 | `gameStore.ts`（值变化才通知订阅者 & 同步 `document.body.dataset`） |
| **离散事件** | 用户交互 / 阶段切换 | 楼层切换、已查电表集合、钥匙/门开关、弹窗开关、存档检查点、教程步骤、三结局结算 | `CorridorPreview.tsx` / `App.tsx` 的 `React.useState` |

> **关键约束**：绝不可在 20Hz 或 rAF 回调里调用 `CorridorPreview` 的 `setState`；HUD 子组件通过 `useGameSelector` 订阅量化后的单字段，避免整树重渲染。

---

## 3. 核心子系统管线

### 3.1 七层楼体编译与碰撞管线
1. **声明式蓝图**：`src/utils/floorBlueprints.ts` 定义 1F–7F 的 11×11 网格（`CELL_SIZE = 3.2m`，总计 35.2m × 35.2m）及房间、门、钥匙、电表、配电闸、衣柜、笔记、标识。
2. **楼层编译器**：`src/utils/buildingLayouts.ts` 的 `compileFloorLayout(floor)` 将网格编译为墙体线段、地板/天花板、门洞、楼梯间附楼（`stairwell`）及 2 阶段 BFS 可达性校验数据。
3. **动态门扇单一真相源**：`src/utils/doorGeometry.ts` 统一计算房门、楼梯防火门、1F 单元门与电表箱门在任意开合角度下的真实门缝中心、净宽与动态碰撞 AABB，玩家碰撞与女鬼寻路完全共享同一套几何。
4. **3D 合批与共享模板**：
   - `src/scene/staticFloorBatcher.ts` + `propBatchUtils.ts` 将静态墙地顶与细碎零件合批降 Draw Call。
   - `src/scene/propModelsLoader.ts` 加载 `public/models/prop_*.glb`（7 类 90 年代道具），标记 `sharedPropGeometry` / `sharedPropMaterial` 防止换层误释放。
   - `src/utils/sceneWarmupEngine.ts` 在首屏遮罩下预编译所有 Shader 与后期 RenderTarget，避免运行时卡顿。

### 3.2 第一人称鼠标、指针锁定与准星交互
- **视角过滤**：`src/utils/cameraLookEngine.ts` 处理指针锁定后的防抖跳变过滤、死区、平滑与加速度。
- **锁定生命周期**：Esc / Alt-Tab 失锁立即回调 `onPointerLockStateChange(false, 'lost')` 暂停游戏并恢复系统光标；双击画面暂停并打开设置；恢复游戏时在用户点击中重新锁指针。
- **准星附近交互**：`src/utils/interactionFocus.ts` 统一按「前向半空间 + 距离上限 + 准星夹角误差」排序候选目标，再结合 2D 视线遮挡（墙体/门扇）确定唯一可交互物，驱动 `HudCrosshair` 放大与底部交互提示。

### 3.3 女鬼 AI、衣柜躲避与演出
- **AI 引擎**：`src/utils/ghostEngine.ts`（纯函数）驱动 `hidden` / `corner_peek` / `flicker_approach` / `pursuing` / `wardrobe_stalk` 状态机，支持网格 BFS 寻路、主动推开关闭房门及离开后延迟释放。
- **表现层**：`src/scene/ghostPresentation.ts` + `corridorModels.ts`（`lin_suqiu.glb` 骨骼动画，预热期预先建好 `lunge_jumpscare` action）。
- **换层与死亡演出**：`src/scene/fireDoorTransition.ts` 驱动常闭式防火门与推门换层过场；签错异常表立即触发 3D 突脸 + 白闪压黑后进入静态结算框。

### 3.4 叙事、序章、教学与三结局
- **叙事数据**：`src/data/gameData.ts`（4 幕开场、守则条款）、`src/data/storyClues.ts`（6 页老周笔记、住户门锚点）、`src/data/endings.ts`（`normal` 侥幸下班 / `true` 404 结案 / `hidden` 顶替）。
- **对讲机与规则**：`src/utils/walkieTalkieEngine.ts`（何所长逐层漏风）、`src/utils/ruleEngine.ts`（7 层电表异常判定、`MASTER_METER_ID = 'meter-7f-master'`、规则 3/4 禁忌）。
- **新手引导**：`src/utils/prologueEngine.ts`（6F 老周失联之夜防呆序章 + 不计档假死亡演练）与 `src/utils/tutorialEngine.ts`（1F 7 步持久化触发式教学）。

### 3.5 Electron 桌面端与自动更新
详见 [docs/update-system.md](./update-system.md)。核心模块位于 `desktop/`：
- `main.cjs` + `preload.cjs`：自定义 `app://` 协议离线加载 `desktop/app/`，强制独显 + D3D11 ANGLE 加速，向渲染层暴露 `window.desktopGame`。
- `displayMode.cjs`：新装/升级后首启强制全屏，同版本内记忆全屏/窗口偏好。
- `updater.cjs` + `updateDiff.cjs` + `updateManifest.cjs` + `updateSwapScript.cjs`：`.blockmap` 差量下载 + SHA-256 校验 + 独立 `cmd` 进程静默安装与自动拉起 + 失败回拉旧版 + 启动异常回滚。

---

## 4. URL 调试与自动化验收参数一览

仅在 `localhost` 或 Electron 环境下生效（公网 GitHub Pages 为纯下载着陆页）：

| 参数 | 取值 | 作用 | 解析位置 |
| :--- | :--- | :--- | :--- |
| `autostart` | `1` | 跳过标题页直接开始 1F 巡楼 | `src/App.tsx` |
| `prologue` | `1` | 直接进入 6F 序章 | `src/App.tsx` |
| `intro` | `1` | 直接播放 4 幕开场过场 | `src/App.tsx` |
| `skipboot` | `1` | 跳过标题 CRT 启动动画与进楼推门过场 | `src/App.tsx`, `corridorUrlParams.ts` |
| `logo` | `ink` | 标题主视觉切换全骨白浓墨候选版（默认 `ember`） | `src/App.tsx` |
| `floor` | `1`–`7` | 直接出生到指定楼层 | `src/utils/corridorUrlParams.ts` |
| `pos` | `x,z[,yaw]` | 覆盖出生点坐标与朝向（自动防穿墙） | `src/components/Corridor3DScene.tsx` |
| `noghost` | `1` | 隐藏女鬼、禁用刷新与追击（并跳过序章） | `Corridor3DScene.tsx`, `prologueEngine.ts` |
| `ghost` | `1` | 开局强制在前方刷鬼 | `src/components/Corridor3DScene.tsx` |
| `notriggers` | `1` | 关闭随机恐怖事件调度（性能/截图验收用） | `src/utils/corridorUrlParams.ts` |
| `debugmeters` | `1` | 开局标完本层全部电表（便于测上楼动线） | `src/utils/corridorUrlParams.ts` |
| `doortransition` | `0` / `swap` | 关闭推门过场 / 强制重放换层档位推门过场 | `src/utils/corridorUrlParams.ts` |
| `battery` | `0`–`100` | 指定初始手电电量 | `src/utils/corridorUrlParams.ts` |
| `stress` | `0`–`1` | 指定初始急性压力 | `src/utils/corridorUrlParams.ts` |
| `taboo` | `red` / `opera` | 开局直接进入红灯禁令 / 戏腔禁令 | `src/utils/corridorUrlParams.ts` |

---

## 5. QA 探针契约（`document.body.dataset`）

`src/utils/gameStore.ts` 中的 `collectGameplayDataset()` 会按「仅变化时写入」策略将关键运行态同步到 `document.body.dataset`，供 `scripts/verify-*.mjs` 自动化校验。**严禁重命名或删除既有 dataset 键名**；如需新增观测字段，只做向后兼容的追加并补充 `gameStore.test.ts`。

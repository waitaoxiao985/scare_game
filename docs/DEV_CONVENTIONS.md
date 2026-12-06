# 游戏开发规范与工程习惯（DEV CONVENTIONS）

> 本规范用于保证不同开发者与不同 AI Agent 写出的代码风格一致、易于理解、零性能回退。

---

## 1. 目录与文件命名规范

| 目录 | 放置内容 | 命名规范 | 依赖约束 |
| :--- | :--- | :--- | :--- |
| `src/data/` | 静态文案、剧情、守则、结局、封面配置 | 小驼峰名词（`storyClues.ts`、`endings.ts`） | 仅可依赖纯类型与静态资源，**零逻辑状态** |
| `src/utils/` | 纯函数游戏引擎、几何/寻路、状态 Store、工具 | `*Engine.ts`、`*Store.ts`、小驼峰模块名 | **零 React、零 Three.js、零隐式 DOM 依赖**（可在 Node `tsx --test` 直接单测） |
| `src/scene/` | Three.js 模型、材质/贴图、着色器、合批、环境灯 | 小驼峰功能名（`floorProps.ts`、`fireDoorTransition.ts`） | 允许依赖 `three` 与 `src/utils/`，**禁止依赖 React** |
| `src/components/hud/` | 游戏内 HUD 子面板 | `Hud<Feature>.tsx` + `index.ts` 导出 | 通过 `useGameSelector` 订阅量化状态，包 `React.memo` |
| `src/components/` | 页面级组件、弹窗、过场覆盖层 | `<Name>Modal.tsx` / `<Name>Overlay.tsx` | 业务状态尽量上收或走 Store |
| `src/audio/` | Web Audio 程序化音频 | 单例引擎 `ambientAudio.ts` | 所有播放方法需容错（`AudioContext` 未解锁时不抛错） |
| `desktop/` | Electron 主进程、预加载脚本、自动更新器 | CommonJS `*.cjs` + `*.test.cjs` / `*.smoke.cjs` | 零第三方重依赖，兼容 Node 22 原生 `node:test` |
| `public/models/` | 运行时 GLB 资产 | `prop_<name>.glb` / `<character>.glb` | 源文件与 Blender 脚本必须同步归档到 `art-source/` |

---

## 2. 模块注释与可维护性习惯

1. **新文件顶部加 `@module` 头注释**（3–6 行即可）：写明所属职责、所属部门与关键约束，`npm run codemap` 会自动抓取摘要生成 `docs/CODEBASE_MAP.md`。
2. **大文件分区锚点**：单文件超过 300 行时，按职责用统一横幅分段：
   ```ts
   // ================= SECTION NAME =================
   ```
   禁止往 `CorridorPreview.tsx` 或 `Corridor3DScene.tsx` 里继续堆纯算法/纯数据代码——**先在 `src/utils/` 或 `src/scene/` 建独立纯函数模块并写单测，再在总控层做薄接线**。
3. **文件体量红线**：
   - 新建纯引擎/UI 文件尽量控制在 **≤ 400 行**。
   - 若某次改动导致 `Corridor3DScene.tsx` / `CorridorPreview.tsx` 行号大幅漂移或新增/拆分了文件，合并前执行一次 `npm run codemap`。

---

## 3. 核心架构编码铁律

### 3.1 React 与状态管理
- **绝不在 rAF / 20Hz 循环中 `setState`**：高频字段统一进 `gameStore.ts` 或 `playerPoseStore.ts`。
- **HUD 量化订阅**：百分比、时间、余量等连续值进入 `useGameSelector` 前必须量化取整（如 `Math.round` 或 `0.05` 步长），防止帧级抖动触发 DOM 重绘。
- **覆盖层常驻挂载**：全屏暗角、噪声、闪烁、衣柜遮罩一律常驻挂载并用 `opacity` / CSS class 显隐，避免首次触发时才挂载 SVG/DOM 导致卡顿。
- **鼠标穿透**：非按钮 HUD 浮层必须带 `pointer-events-none`，仅可点击按钮保留 `pointer-events-auto`，防止吞掉 3D 画布的指针锁定点击。

### 3.2 Three.js 3D 性能与内存纪律
- **渲染循环零分配（Zero GC）**：`animate()` 帧循环内严禁 `new THREE.Vector3()` / `new THREE.Color()` / `new THREE.Box3()`；复用模块级 `_scratch` 变量。
- **灯光预算**：场景严格控制实时点光源数量（4 盏池化走廊灯 + 1 盏电弧灯 + 1 盏手电 `SpotLight`），细小零件关闭 `castShadow`。
- **着色器零运行期重编**：
  - 禁止运行时切换 `flashlight.castShadow` 或动态增删灯光数量。
  - 禁止在 WebGL `<canvas>` 上套全屏 CSS `filter`；所有色调/暗角/撕裂走 `ANALOG_HORROR_FILM_SHADER` uniform。
  - 新增任何自定义 Shader / 材质 / Pass 必须接入 `sceneWarmupEngine.ts` 预热。
- **资源释放（Dispose）**：换层销毁动态物件时释放实例自建的 `Geometry` / `Material` / `CanvasTexture`，但必须跳过 `isSharedPropGeometry()` 与 `isSharedPropMaterial()` 标记的共享 GLB 模板资源。

### 3.3 碰撞、门扇与交互一致性
- 改动楼层布局（`floorBlueprints.ts`）或家具摆放（`floorDressing.ts`）后，**必须**跑 `npm test -- src/utils/buildingLayouts.test.ts` 与 `npm test -- src/utils/floorDressingCollision.test.ts` 验证双阶段 BFS 可达性与零穿模。
- 任何新的门类或可开合遮挡体必须接入 `doorGeometry.ts`；任何新的第一人称交互目标必须接入 `interactionFocus.ts` 的准星聚焦与视线遮挡链路。

---

## 4. 测试与交付检查表

### 日常开发（子 Agent / 单功能分支）
1. 写完纯函数逻辑即补同名 `*.test.ts`（使用 `node:test` + `node:assert/strict`）。
2. 跑靶向单测：`npm test -- src/utils/<yourFile>.test.ts`。
3. 跑类型检查：`npm run typecheck`。
4. 确认没有引入未使用的临时文件或调试 `console.log`。

### 集成合入 / 发版前（0 号总控 / 5 号 QA）
1. `npm run check`（`tsc --noEmit` + 全部 `src` 单测 + 全部 `desktop` 单测与 smoke）全绿。
2. `npm run build` 生产构建通过，且检查打包产物大小无异常膨胀。
3. 如涉及结构改动，运行 `npm run codemap` 更新 `docs/CODEBASE_MAP.md`。
4. 发版时同步检查 3 处版本号/说明：`package.json`、`docs/release-notes.txt`、`README.md`（顶部徽章、最新更新、下载表）；`desktop/package.json` 会在 `scripts/build-exe.mjs` 打包时自动同步。
5. 未经项目所有者明确指令，**严禁执行 `git push` 或打 tag**。

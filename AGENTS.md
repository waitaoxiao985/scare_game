# 《幸福里 404：夜间抄表守则》工程与多部门协作规范

## 1. 六部门文件边界与总枢纽锁
多对话或子 Agent 并行开发时，严格遵守文件所有权，防止合并冲突：
- **0. 总控与集成部**：独占修改 `src/App.tsx` 与 `src/components/CorridorPreview.tsx`；其他部门严禁直接修改这两个文件，仅提交 5 行以内的接线说明。
- **1. 策划与叙事部**：`src/data/`（`gameData.ts`、`storyClues.ts`、`endings.ts`）、`GAME_DESIGN.md`、`docs/story-*.md`。
- **2. 核心玩法与状态引擎部**：`src/utils/*Engine.ts`、`buildingLayouts.ts`、`floorLayout.ts`、`floorMap.ts`、`fixedStep.ts`、`gameStore.ts`、`archiveStore.ts`、`src/hooks/useGameStore.ts`。
- **3. 3D 渲染与场景美术部**：`src/scene/`、`src/components/Corridor3DScene.tsx`、`postProcessEngine.ts`、`sceneWarmupEngine.ts`、`cameraLookEngine.ts`、`flashlightDustEngine.ts`、`environmentDynamics.ts`、`coverRenderer.ts`、`src/assets/`。
- **4. UI / HUD 与音频体验部**：`src/components/hud/*`、`src/components/*Modal.tsx`、过场/封面组件、`src/index.css`、`src/audio/ambientAudio.ts`、`src/utils/footstepEngine.ts`。
- **5. QA 验收与打包发行部**：`src/**/*.test.ts`、`scripts/`、`desktop/`、`vite.config.ts`、`.github/workflows/`、`README.md`。

## 2. 架构与不变量红线
- **零高频重渲染**：20Hz 固定步长与 rAF 帧循环严禁调用 `CorridorPreview` 的 `React.useState`；可变高频状态必须走 `src/utils/gameStore.ts` / `playerPoseStore.ts`，HUD 通过 `useGameSelector` 做量化订阅。
- **纯函数引擎**：`src/utils/*Engine.ts` 与 `gameStore.ts` 保持零 React 依赖，确保 `npx tsx --test` 可直接运行。
- **自动化探针契约**：严禁破坏 `gameStore.ts` 中 `collectGameplayDataset` 及 `document.body.dataset` 既有键名（`scripts/verify-*.mjs` 强依赖）。
- **3D 合批与预热**：静态建筑与道具走 `staticFloorBatcher.ts` / `propBatchUtils.ts` 合批（细小零件关闭 `castShadow`）；新增 Shader / 材质 / 后期 Pass 必须纳入 `sceneWarmupEngine.ts` 在 `EffectComposer` RenderTarget 下 `compileAsync` 预编译。
- **3D 资产与 WebGL 零卡顿红线**：Blender 4.5.17 无头路径 `F:\Blender\blender-4.5.17-windows-x64\blender.exe -b --factory-startup -P <script.py>`（内置 Python 无 PIL，脚本内用 `numpy` + `bpy.data.images.new()` 生成并 `.pack()` PBR 贴图，系统 `python` 含 Pillow 可二次压缩）；源文件与脚本归档 `art-source/`，运行时 GLB 入库 `public/models/`。高模墙壳不直接投阴影（走隐形低模遮光代理），严禁运行时切换 `flashlight.castShadow` 触发全场景 Shader 重编。
- **桌面端分发与置顶发布约定**：Windows 仅产出 NSIS 安装程序 `Xingfuli404-Setup-latest.exe`（已下线便携版），公网 GitHub Pages 为纯下载着陆页（仅 Electron 与 `localhost` 可直接进游戏）；发版仅靠修改 `package.json` 版本号与 `docs/release-notes.txt` 后推送 `main` 重建置顶 `latest` Release，不再手动打 `v*` Tag。`.gitignore` 仅忽略根目录 `/models/`（勿忽略 `public/models/`），`scripts/build-exe.mjs` 仅拷贝 `build/icon.*`。
- **叙事与单测不变量**：坚守“楼是认纸的”设定（铅印守则冷公文腔，老周笔记与对讲机写实口语；角色固定陈默、老周、何所长、林素秋、小蒋、齐师傅）；保持 `INTRO_STORY_ACTS` 4 幕、`STORY_NOTES` 6 页（对齐 `storyNoteCell`）、`MASTER_METER_ID = 'meter-7f-master'`、三结局 `normal | true | hidden`。

## 3. 省 Token 施工与交付门禁（主脑深研 · 手脚极简）
- **总控喂饭制**：0 号总控派单前须探明源码，开头一行直接点名具体模型（`DeepSeek-V4-Pro (Max)` / `GLM-5.4` / `DeepSeek V4.1 Flash` / `Hy4 flash (FREE)`），标明「精确文件与起止行号 + 确定性 TS 签名 + 单条靶向单测命令」；琐碎几行纯文案小改可直接调 `flash` 子 Agent 顺手闭环。
- **下游部门/子 Agent 三禁令**：
  1. **禁盲搜整读**：禁止全库盲目 `rg` 或整读超 300 行大文件，仅按工单指定行号区间 `read_file`。
  2. **禁全量测试**：仅跑工单指定的单文件 `npx tsx --test <target>` 与 `npx tsc --noEmit`；全库测试与 `npm run build` 留给总控合入或 5 号 QA 统一跑 1 次。
  3. **禁长篇汇报**：完工回执严格控制在 5 行以内（修改点 + 接线片段）。
- 未经明确指令，禁止执行 `git push` 或创建发布 tag。

# 《幸福里 404：夜间抄表守则》工程与多 Agent 协作规范

> **所有 AI Agent（Claude Code / Codex / DeepSeek / Antigravity / GLM / Qwen 等）开工前必读。**
> **上下文记忆单一真相源**：根目录的 `CONTEXT.md`、`TASKS.md`、`HANDOFF.md` 与 `docs/` 同名文件通过 **NTFS 硬链接**指向同一份物理文件（`docs/` 同时作为 Obsidian Vault）。

## 0. 跨 Agent 交接与沟通铁律（最高优先级）
每次任务严格遵循 `continue` 技能，按以下约定恢复、阶段保存和交接。

1. **开场必读**：每次新会话开始，先读 `CONTEXT.md`、`TASKS.md`、`HANDOFF.md`（若需定位源码再查 `docs/ARCHITECTURE.md` 与 `docs/CODEBASE_MAP.md`）；历史草稿 `docs/archive/` 不是真相源，常规勿读。
2. **阶段与收尾必更**：每完成一个独立功能/修复或准备结束本轮代码改动时，**主动顺手原地更新** `HANDOFF.md`（**严格 ≤ 300 字**，只写：做到哪了 / 改了哪些文件 / 下一步 / 卡点与失败尝试 / 已知 Bug）与 `TASKS.md`（`doing` / `todo` / `done`），不要等用户催促。
3. **沟通铁律**：**全程使用中文**与项目所有者沟通；**不要重复询问已经拍板定好的事**（技术栈、核心玩法、无地图设计、角色与结局等见 `CONTEXT.md`）；**每次完成视觉、UI 或 3D 场景改动后，汇报时必须主动贴出实机验收截图**，不得只发文字总结。
4. **防分叉编辑**：修改 `CONTEXT.md`、`TASKS.md`、`HANDOFF.md` 时请原地编辑（避免删旧重建破坏硬链接）；切换分支或发现两端不一致时，可用 `fsutil hardlink list` 检查并用 `HOW-TO-USE.md` 中的命令重建硬链接。

## 1. 常用命令速查（跨平台 / Windows PowerShell 友好）
```bash
npm run dev                         # 启动本地开发服 (http://localhost:3000)
npm run typecheck                   # TypeScript 类型检查 (tsc --noEmit)
npm test -- src/utils/foo.test.ts   # 靶向跑单文件单测（开发阶段默认用这个）
npm test                            # 全量跑 src/**/*.test.ts（无需手写通配符）
npm run test:desktop                # 跑桌面端单测 + 更新器 smoke（与 CI 一致）
npm run check                       # 完整质量门禁：typecheck + 全量 src 单测 + desktop 测试
npm run codemap                     # 结构大改后刷新 docs/CODEBASE_MAP.md 行号索引
npm run build                       # 生产构建 (Vite -> dist/)
npm run dist:win                    # 本地打包 Windows NSIS 安装程序
```
> **无鬼调试直达 URL**：`http://localhost:3000/?autostart=1&noghost=1&notriggers=1&skipboot=1`（完整参数表见 `docs/ARCHITECTURE.md`）。

## 2. 六部门文件边界与总枢纽锁
多对话或子 Agent 并行开发时，严格遵守文件所有权，防止合并冲突：
- **0. 总控与集成部**：独占修改 `src/App.tsx`、`src/components/CorridorPreview.tsx`、`src/components/corridorPreviewTypes.ts`；其他部门严禁直接修改这些文件，仅提交 5 行以内的接线说明。
- **1. 策划与叙事部**：`src/data/`（`gameData.ts`、`storyClues.ts`、`endings.ts`）、`GAME_DESIGN.md`。
- **2. 核心玩法与状态引擎部**：`src/utils/*Engine.ts`、`floorBlueprints.ts`、`buildingLayouts.ts`、`doorGeometry.ts`、`interactionFocus.ts`、`corridorUrlParams.ts`、`floorLayout.ts`、`floorMap.ts`、`fixedStep.ts`、`gameStore.ts`、`playerPoseStore.ts`、`archiveStore.ts`、`gameSettings.ts`、`desktopUpdater.ts`、`src/hooks/useGameStore.ts`。
- **3. 3D 渲染与场景美术部**：`src/scene/`、`src/components/Corridor3DScene.tsx`、`postProcessEngine.ts`、`sceneWarmupEngine.ts`、`cameraLookEngine.ts`、`flashlightDustEngine.ts`、`environmentDynamics.ts`、`coverRenderer.ts`、`noiseTexture.ts`、`src/assets/`、`public/models/`。
- **4. UI / HUD 与音频体验部**：`src/components/hud/*`、`src/components/*Modal.tsx`、过场/封面/更新 UI 组件、`src/index.css`、`src/audio/ambientAudio.ts`、`src/utils/footstepEngine.ts`、`src/utils/titleMenuNav.ts`。
- **5. QA 验收与打包发行部**：`src/**/*.test.ts`、`scripts/`、`desktop/`、`vite.config.ts`、`.github/workflows/`、`README.md`、`docs/`。

## 3. 架构与不变量红线
- **零高频重渲染**：20Hz 固定步长与 rAF 帧循环严禁调用 `CorridorPreview` 的 `React.useState`；可变高频状态必须走 `src/utils/gameStore.ts` / `playerPoseStore.ts`，HUD 通过 `useGameSelector` 做量化订阅。
- **纯函数引擎**：`src/utils/*.ts` 与 `gameStore.ts` 保持零 React / 零 Three.js 依赖，确保 `npm test -- <file>`（`tsx --test`）可直接运行。
- **自动化探针契约**：严禁破坏 `gameStore.ts` 中 `collectGameplayDataset` 及 `document.body.dataset` 既有键名（`scripts/verify-*.mjs` 强依赖）。
- **3D 合批、预热与零卡顿红线**：
  - 静态建筑与道具走 `staticFloorBatcher.ts` / `propBatchUtils.ts` 合批（细小零件关闭 `castShadow`）；GLB 共享模板遵守 `propModelsLoader.ts` 的 `sharedPropGeometry` / `sharedPropMaterial` 释放保护。
  - 新增 Shader / 材质 / 后期 Pass 必须纳入 `sceneWarmupEngine.ts` 在 `EffectComposer` RenderTarget 下 `compileAsync` 预编译。
  - 严禁给 WebGL 画布挂全屏 CSS `filter`（调色统一走 `ANALOG_HORROR_FILM_SHADER` GPU uniform）；严禁运行时切换 `flashlight.castShadow` 触发全场景 Shader 重编；全屏氛围遮罩采用常驻挂载 + `opacity: 0`。
  - Blender 4.5.17 无头路径 `F:\Blender\blender-4.5.17-windows-x64\blender.exe -b --factory-startup -P <script.py>`（内置 Python 无 PIL，脚本内用 `numpy` + `bpy.data.images.new()` 生成并 `.pack()` PBR 贴图，系统 `python` 含 Pillow 可二次压缩）；源文件与脚本归档 `art-source/`，运行时 GLB 入库 `public/models/`。高模墙壳不直接投阴影（走隐形低模遮光代理）。
- **门扇碰撞与准星交互单一真相源**：所有门洞净宽与门扇动态碰撞统一走 `src/utils/doorGeometry.ts`；所有第一人称可交互目标判定统一走 `src/utils/interactionFocus.ts`（准星方向 + 距离 + 视线遮挡）。
- **音乐与音效资产红线**：所有新增或替换的音乐、BGM、环境氛围音、空间异响与音效素材一律通过 `flowmusic-cli`（`fmusic_*` MCP / `fmusic` CLI）生成真实音频资产接入，严禁自行用 Web Audio API 振荡器或脚本手写合成音乐/音效；本地音频工具仅用于裁剪、转码与响度归一等后处理。
- **桌面端分发与置顶发布约定**：Windows 仅产出 NSIS 安装程序 `Xingfuli404-Setup-latest.exe`（已下线便携版），公网 GitHub Pages 为纯下载着陆页（仅 Electron 与 `localhost` 可直接进游戏）；发版仅靠修改 `package.json` 版本号与 `docs/release-notes.txt` 后推送 `main` 触发 CI 原子更新置顶 `latest` Release（含 `.blockmap` 差量包与 `latest.yml`/`latest.json`），不再手动打 `v*` Tag。`.gitignore` 仅忽略根目录 `/models/`（勿忽略 `public/models/`），`scripts/build-exe.mjs` 仅拷贝 `build/icon.*`。
- **叙事与单测不变量**：坚守“楼是认纸的”设定（铅印守则冷公文腔，老周笔记与对讲机写实口语；角色固定陈默、老周、何所长、林素秋、小蒋、齐师傅）；保持 `INTRO_STORY_ACTS` 4 幕、`STORY_NOTES` 6 页（对齐 `storyNoteCell`）、`MASTER_METER_ID = 'meter-7f-master'`、三结局 `normal | true | hidden`。

## 4. 省 Token 施工与交付门禁（主脑深研 · 手脚极简）
- **总控喂饭制**：0 号总控派单前须先查 `docs/CODEBASE_MAP.md` 探明源码，开头一行直接点名具体模型（`DeepSeek-V4-Pro (Max)` / `GLM-5.4` / `DeepSeek V4.1 Flash` / `Hy4 flash (FREE)`），标明「精确文件与起止行号 + 确定性 TS 签名 + 单条靶向单测命令」；琐碎几行纯文案小改可直接调 `flash` 子 Agent 顺手闭环。
- **下游部门/子 Agent 三禁令**：
  1. **禁盲搜整读**：禁止全库盲目 `rg` 或整读超 300 行大文件；先查 `docs/CODEBASE_MAP.md` 定位行号，仅按指定行号区间 `read_file`。
  2. **禁全量测试**：仅跑工单指定的单文件 `npm test -- <target>` 与 `npm run typecheck`；全量 `npm run check`、`npm run codemap` 与 `npm run build` 留给总控合入或 5 号 QA 统一跑 1 次。
  3. **禁长篇汇报**：完工回执严格控制在 5 行以内（修改点 + 接线片段）。
- 未经明确指令，禁止执行 `git push` 或创建发布 tag。

# CLAUDE.md — 多模型通用入口

本仓库的唯一工程与协作真相源为根目录 [AGENTS.md](./AGENTS.md)。无论使用何种 AI Agent 客户端，开始任务前请按以下顺序快速建立上下文：

1. **规则与红线**：先读 [AGENTS.md](./AGENTS.md)（六部门文件所有权、性能/架构红线、三禁令）。
2. **系统架构**：读 [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)（双循环数据流、7 层编译器、女鬼/门扇/准星管线、调试 URL 参数）。
3. **精准定位**：查 [docs/CODEBASE_MAP.md](./docs/CODEBASE_MAP.md)（全仓模块清单与 `Corridor3DScene` / `CorridorPreview` 等超大文件的精确行号目录，避免盲搜整读）。
4. **开发习惯**：改代码前参考 [docs/DEV_CONVENTIONS.md](./docs/DEV_CONVENTIONS.md)（分层命名、零 GC、3D 合批预热、发版检查表）。

## 常用验证命令
- 类型检查：`npm run typecheck`
- 靶向单测：`npm test -- src/utils/<target>.test.ts`
- 全量门禁：`npm run check`（`tsc` + 全部 `src` 单测 + 全部 `desktop` 测试/smoke）
- 刷新地图：`npm run codemap`（新增文件或大幅改动大文件结构后运行）
- 生产构建：`npm run build`

## 核心铁律提醒
- 高频状态（心率、电量、位姿、暗处、禁忌进度）**禁止**进 `CorridorPreview` 的 `React.useState`，必须走 `gameStore.ts` / `playerPoseStore.ts`。
- 纯逻辑引擎放 `src/utils/`，保持零 React / 零 Three.js 依赖并配同名 `*.test.ts`。
- 未经用户明确要求，禁止执行 `git push` 或创建发布 tag。

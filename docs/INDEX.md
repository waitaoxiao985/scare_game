# 幸福里 404 文档与上下文总入口（INDEX）

> 本目录 `docs/` 为项目的 **Obsidian Vault 根目录**。
> **核心同步机制**：`CONTEXT.md`、`TASKS.md`、`HANDOFF.md` 与项目根目录同名文件通过 **NTFS 硬链接**绑定为同一份物理文件——你在 Obsidian 中修改它们，就等于直接修改所有 AI Agent 读取的记忆。

## 推荐阅读顺序（Agent 开工 / 人类速览）

1. **通用规则**：[AGENTS.md](../AGENTS.md)（项目根目录）
   - 规定跨 Agent 交接铁律、沟通语言、六部门文件边界、性能红线与常用命令。
2. **项目全貌**：[CONTEXT.md](./CONTEXT.md)
   - 说明项目是什么、技术栈、核心玩法、做到哪一步，以及所有已拍板的关键决策。
3. **交接现场**：[HANDOFF.md](./HANDOFF.md)
   - ≤ 300 字的快速交接单，记录上一次会话的进度、改动文件、下一步、卡点与已知 Bug。
4. **待办清单**：[TASKS.md](./TASKS.md)
   - 按 `doing` / `todo` / `done` 维护当前全部任务与下一步具体动作。

## 工程参考文档（按需查阅）

| 文档 | 用途说明 | 维护方式 |
| :--- | :--- | :--- |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | 60Hz/20Hz 双循环架构、7 层楼体编译、门扇/准星/女鬼管线与调试 URL 参数 | 人工维护 |
| [CODEBASE_MAP.md](./CODEBASE_MAP.md) | 全仓源码统计与 `Corridor3DScene`、`CorridorPreview` 等超大文件精确行号 | 运行 `npm run codemap` 自动生成 |
| [DEV_CONVENTIONS.md](./DEV_CONVENTIONS.md) | 分层命名约束、零 GC / 3D 合批预热铁律与发版检查表 | 人工维护 |
| [update-system.md](./update-system.md) | Windows NSIS 桌面版 `.blockmap` 差量更新、回滚与 CI 发布链路 | 人工维护 |
| [release-notes.txt](./release-notes.txt) | 置顶 Release 版本更新说明 | 发版前人工更新 |
| [archive/README.md](./archive/README.md) | 历史草稿与早期交接归档（**非当前真相源**，常规开发无需阅读） | 历史归档 |

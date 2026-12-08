# 多 Agent 无缝接力使用说明（HOW TO USE）

> 适用工具：**Antigravity / Claude Code / Codex / DeepSeek** 与 **Obsidian（Vault 目录：`D:\scare_game\docs\`）**。

---

## 一、记忆同步机制（为什么改 Obsidian 就等于改 Agent 记忆）

- 项目根目录与 `docs/` 下的 `CONTEXT.md`、`TASKS.md`、`HANDOFF.md` 已通过 **NTFS 硬链接**指向磁盘上的同一份物理文件。
- 你在 Obsidian 打开 `D:\scare_game\docs\` 修改这 3 份笔记，项目根目录的同名文件会**瞬时同步**，零延迟、零重复维护。
- **注意**：在 `git checkout` 或某些工具删旧重建后，若怀疑链接断开，在项目根目录运行一次即可恢复绑定（以 `docs/` 为准重新硬链接到根目录）：
  ```powershell
  "CONTEXT.md","TASKS.md","HANDOFF.md" | ForEach-Object { Remove-Item $_ -Force; New-Item -ItemType HardLink -Path $_ -Target "docs\$_" | Out-Null }
  ```

---

## 二、开始流程（新开会话）

1. **无需口头重讲背景**：已配置全局技能 `/continue`，新开对话直接调用即可。
2. **新 Agent 开场只读**：`AGENTS.md` + `CONTEXT.md` + `HANDOFF.md`（若要分配具体任务再读 `TASKS.md`）。
3. **直接发给新 Agent 的开场第一句话（推荐用 `/continue`）**：
   - 支持 `/continue` 的工具（Antigravity / Claude Code）：直接发送 `/continue`（或 `/continue 接着做 <具体任务>`）。
   - Codex 等不支持 `/` 触发本地 skill 的工具：发送 `$continue` 或以下兜底句：
     > 先按 `AGENTS.md` 读取 `CONTEXT.md`、`HANDOFF.md` 和 `TASKS.md`，用中文告诉我你理解的当前进度和下一步计划，确认后再开始动手。

---

## 三、自动保存与结束流程（不用每次手动提醒）

1. **已启用“规则 + 钩子”双保险**：
   - `AGENTS.md` 与 `/continue` 已要求 Agent **每完成一个小阶段就主动原地更新** `HANDOFF.md` 和 `TASKS.md`。
   - **Antigravity**（`~/.gemini/config/hooks.json`）与 **Claude Code**（`~/.claude/settings.json`）已配好全局 `Stop` 守卫钩子（`~/.agents/hooks/handoff-guard.mjs`）：**只要该轮对话修改过代码文件但没更新 `HANDOFF.md`，结束前会自动催 Agent 顺手补上**；纯聊天问答或仅改交接文档不会误触发。
2. **准备切换工具或彻底退出前**（特别是使用暂未支持同款钩子的 Codex / DeepSeek 时），仍可发 `/continue 交接` 兜底确认：
   - 原地更新 `HANDOFF.md`（≤ 300 字：进度 / 改动文件 / 下一步 / 卡点与失败法 / 已知 Bug）。
   - 原地同步更新 `TASKS.md` 的 `doing` / `todo` / `done` 状态。

---

## 四、切换流程（Antigravity ↔ Claude Code ↔ Codex ↔ DeepSeek）

| 目标工具 | 怎么触发 `/continue` | 规则加载方式 |
| :--- | :--- | :--- |
| **Antigravity** | 输入 `/continue`（`~/.gemini/config/skills/continue` 与 `~/.agents/skills/continue`） | 自动读取根目录 `AGENTS.md` |
| **Claude Code** | 输入 `/continue`（`~/.claude/skills/continue`） | 自动读取根目录 `CLAUDE.md` → 转读 `AGENTS.md` |
| **Codex** | 输入 `$continue` 或 `/skills` 选 `continue`（`~/.codex/skills/continue`） | 自动读取根目录 `AGENTS.md` |
| **DeepSeek（网页/无本地技能扫描端）** | 手动粘贴上方兜底句，让它先读四份文件 | 不会自动加载本地全局 skill |

### 突发情况：上个 Agent 突然断线没来得及写交接单
直接发给新 Agent：
> 先读 `AGENTS.md`、`CONTEXT.md`、`TASKS.md`、`HANDOFF.md`，再运行 `git status -sb` 对比工作区未提交改动，汇总当前真实断点并更新 `HANDOFF.md` 后继续。

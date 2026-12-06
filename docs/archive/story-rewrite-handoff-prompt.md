# 交接 PROMPT：《幸福里 404》剧情改写 · 收尾实施

> 写给接手的 Agent。你接手的是一次**已完成约 70%** 的剧情改写实施，工作区里有未提交的半成品。
> 你的任务：补完剩余 30%，跑通全部测试与类型检查，更新文档，单独提交一次。
> 阅读顺序：先读本文档，再读 `docs/story-rewrite-draft.md`（完整剧情稿），然后按 §4 逐项做。

---

## PROMPT 正文

你在 Windows（Git Bash）上的仓库 `D:\scare_game` 工作。这是一个 React 19 + TypeScript + Three.js 的第一人称中式规则怪谈恐怖游戏《幸福里 404：夜间抄表守则》（1999 年，抄表员深夜巡七层老楼）。

上一轮已完成一次**剧情大改写**：加入幕后阴谋（供电所代签销户单、"楼是认纸的"）、所长对讲机（可按键回应的非阻塞字幕频道）、三结局（侥幸下班 / 404 结案 / 隐藏结局「顶替」）。代码改到一半，类型检查已通过、大部分单测已通过，但有几处**接线没完成**。你的工作是收尾，不要重写已有部分。

### 0. 硬性约束（违反任何一条都算失败）

1. **不动 3D 场景与楼层拓扑**：不修改任何墙体、碰撞、房间格子数据。笔记坐标已被单测钉死（`ruleEngine.test.ts` 的 "all 6 Lao Zhou story notes sit cleanly…"）。
2. **文风不可改**：手写体（老周笔记）与对白用写实人物体（已有稿子，照抄即可）；铅印守则保持冷公文腔。人名固定：陈默（玩家）、何所长、林素秋（404 老太）、小蒋、齐师傅。老周的塑造是"前可恨后有愧，活着，被追究"。
3. **测试钉死的不变量**（改文案时别碰断言）：
   - `INTRO_STORY_ACTS` 恒 4 幕；第二幕台词含"老周"；第三幕含"销户单"（`introSequenceEngine.test.ts`）。
   - `STORY_NOTES.length === 6`。
   - 假通知文案必须含"黑章"（`ruleEngine.test.ts` 的 5F 断言）。
   - `MASTER_METER_ID === 'meter-7f-master'`，必须与 `src/utils/buildingLayouts.ts` 里 7F 电表的既有 id 一致。
   - `src/utils/gameStore.ts` 的 `collectGameplayDataset` 键名/格式被 `scripts/verify-*.mjs` 依赖，**禁止改动**。
4. **性能**：对讲机 HUD 必须走 store 的 `selectWalkieView` selector 订阅（对象只在离散事件时更换）。禁止在 20Hz 固定步长里直接 setState 触发主组件重渲染。新状态一律走 `walkieRef` + 离散事件写 store。
5. 结算/死亡 dataset 键、`sessionKey` 重开机制、`App.tsx` 的 `key={sessionKey}` 均不动。

### 1. 已完成的部分（不要重做，先读一遍熟悉现状）

改动都在工作区，**未提交**。`git status` 应显示：

- 修改：`src/audio/ambientAudio.ts`、`src/components/CorridorPreview.tsx`、`src/components/hud/index.ts`、`src/data/gameData.ts`、`src/data/storyClues.ts`、`src/scene/floorTheme.ts`、`src/utils/archiveStore.ts`、`src/utils/gameStore.ts`、`src/utils/introSequenceEngine.ts`（+.test）、`src/utils/ruleEngine.ts`（+.test）、`src/utils/tutorialEngine.ts`
- 新增：`src/utils/walkieTalkieEngine.ts`（对讲机纯函数状态机 + 台本，**11 个单测全过**）、`src/utils/walkieTalkieEngine.test.ts`、`src/components/hud/HudWalkieTalkie.tsx`（对讲机字幕组件，**尚未挂进 JSX**）、`src/data/endings.ts`（三结局文案与配色）

已完成并验证过的事：

- 开场四幕、六条铅印守则、老周六页笔记（写实人物体，落点与 `buildingLayouts.ts` 的 `storyNoteCell` 对齐）、十二种异常 note、七层过场 tagline、假通知、敲门回应、电表箱门留言（7F 总表内侧写满"老周"+ 一行未干的"陈默"）全部重写。
- `archiveStore.ts`：`EndingKind = 'normal' | 'true' | 'hidden'`，存档清洗放行三种值。
- `ruleEngine.ts`：`evaluateEnding({ masterMeterFlagged, thisRunNoteCount })` 只看本周目——标记了 7F 全楼总表且带出 6 页笔记 → `'true'`；`isHiddenEndingSign(manifest, decision)` = 总表 + `'sign'` → 隐藏结局；`MASTER_METER_ID`、`TRUE_ENDING_REQUIRED_NOTES` 已导出；7F 总表 `isMasterMeter: true`、专用 `doorNote`/`inspectorHint`。
- `CorridorPreview.tsx`：`walkieRef` + `applyWalkieResult`/`queueWalkie`/`replyWalkie` 已接入；固定步长里 `stepWalkie(...)` 推进（躲柜/禁忌/惊吓/过载时 `canAir:false` 冻结）；触发点已埋好——开场 5 秒 `start`、首次签字 `first_meter`、首次标记 `first_flag`、标记总表 `master_flag`、三楼核验 `blackout_ok`、每层上楼 `floor_2..7`（顶嘴多于顺从时 7F 自动换 `defiantLines`）；按键 1/2/3 回应；`finishPatrol(kind)` 统一结算；音效 `ambientAudio.playWalkieSquelch(open)` 已加。
- 已跑过的验证（交接前状态）：
  - `npx tsc --noEmit` → **0 错误**。
  - `npx tsx --test src/utils/walkieTalkieEngine.test.ts` → 11/11 通过。
  - `npx tsx --test src/utils/ruleEngine.test.ts src/utils/introSequenceEngine.test.ts src/scene/floorTheme.test.ts src/utils/tutorialEngine.test.ts` → 20 测试中 19 过，唯一失败（5F 假通知缺"黑章"二字）**已修复待复跑**。

### 2. 关键剧情设定（写文案时对齐口径）

- 核心诡计：**楼是认纸的**——纸上写了谁"签过"，楼就留谁，不管字是不是本人写的。老周被何所长代签的销户单困在六楼；八月断电的齐师傅、十一月做终抄的小蒋（夹板蓝字的作者）都没出来。
- 三种"起火点"说法 = 三个版本的真相：官方结论"603 室外竖井、线路老化、四〇四老旧电器加重负荷"；老周六页纸写的是"203/303 兄弟俩豆腐坊偷电铜线烧了两个月"；黑章假通知替何所长传话。
- 玩法映射：电表签字=认账；7F「四〇四 · 全楼总表」**标记异常**=拒绝顶替（六页齐→真结局），**签字**=隐藏结局「顶替」（笔迹成为下一个循环的开场红字）。
- 对讲机：只有何所长的声音，单向催签，玩家按 1/2/3 回应（追问 probe / 顺从 comply / 顶撞 defy），不应声记 silent；他每层多说一句不该说的，六楼那段前先响一声门后咳嗽（呼应第五条）。

### 3. 剩余工作（按顺序做）

#### T1 · 挂载对讲机 HUD（10 分钟）

`src/components/CorridorPreview.tsx` 已 `import { HudWalkieTalkie }` 但 JSX 里**没有渲染它**。在返回树中（建议放在 `{/* Top-Center Event Toast */}` 那块之后、底部 dock 之前）加：

```tsx
<HudWalkieTalkie
  hidden={isSceneFrozen || gameOver || runComplete}
  onChoose={replyWalkie}
/>
```

（`isSceneFrozen` 已含 paused/弹窗/过场；组件自身固定在 `bottom-[116px]`，避开底部提示栏。）
验收：进楼约 5 秒后左下弹出对讲机字幕逐字打出；按 `1` 出现何所长回应；躲进衣柜时字幕整段冻结。

#### T2 · 7F 总表签字二次确认（重要，防误触隐藏结局）

现在在总表弹窗按 `[E] 签字` 会**立即**触发隐藏结局。加一道确认：
- 方案（推荐，改 `MeterInspectModal.tsx`）：新增可选 prop `confirmSignLabel?: string | null`。当 `manifest.isMasterMeter` 时由 CorridorPreview 传入提示文案（如「这是四〇四的销户签字。落笔就收不回了。」）。弹窗内点 `[E] 正常 · 签字画勾` 后先进入 `confirming` 小状态，把两个按钮换成「[E] 落笔签字（无法收回）」与「[Q] 放下笔」，再按 E 才调用 `onDecision('sign')`。
- CorridorPreview 的 `handleMeterDecision` 里 `isHiddenEndingSign` 分支保持不变（确认后才会走到）。
验收：普通电表签字行为不变；总表按一次 E 只出现确认，按 Q 取消，再按 E 才进隐藏结局。

#### T3 · 三结局结算弹窗（把旧双结局 JSX 换掉）

`CorridorPreview.tsx` 的 `{runComplete && …}` 块（搜 `data-testid="run-complete-modal"`）仍是旧的双结局文案。重写：
- 配色与徽标用 `ENDING_TONE_CLASS[ENDING_COPY[endingKind].tone]`，标题/徽标/正文段落用 `ENDING_COPY[endingKind]`；`paragraphs` 是函数，需要**本周目**笔记数。
- 在 `finishPatrol` 里结算前加 `const finalNotes = collectedNoteIds.length;` 并存进一个新 state（如 `finalNoteCount`），传给 `paragraphs(finalNoteCount)`。
- 隐藏结局显示 `emphasis` 那行红字（样式参照夹板红字 `text-[#a8271f]`）。
- `endingKind === 'normal' && finalNoteCount < 6` 时显示提示条，文案用 `src/data/endings.ts` 的 `NORMAL_ENDING_HINT`（替换旧的「≥3 份…≥4 项…」）。
- 统计格保留四格，其中「老周笔记」改显示 `{finalNoteCount}/6`。
验收：三种结局各自渲染对应文案与配色；normal 结局提示指向新达成条件。

#### T4 · 纯文字收尾（`buildingLayouts.ts` 等）

只改字符串，不动任何 id/坐标/格子：

| 位置 | 现文案 | 改为 |
| :--- | :--- | :--- |
| `meter-7f-master` 的 `label` | `7F 天台 404 终极总表` | `四〇四 · 全楼总表` |
| `meter-7f-master` 的 `readingText` | `0404.0 kWh · 终极倒转纸灰总表` | `0404.0 kWh · 倒转，三个月没停过` |
| `meter-6f-404` 的 `readingText` | `0404.0 kWh · 倒转渗灰，红字签满老周` | `0404.0 kWh · 倒转渗灰，箱门内侧写满"老周"` |
| `sign-7f-entry` 的 `subtext` | `水箱房寻钥匙 · 进总配电室结案` | `水箱房寻钥匙 · 全楼总闸在总配电室` |

另改 `ClipboardModal.tsx` 页脚（现文案「老周三天前失联。所长说：…」）为：
`夹板是昨天清晨在供电所台阶上捡到的，上面多了老周的红字。何所长说：照着上面写的做，别自己拿主意。`

再改 `ArchiveModal.tsx` 两处：`结局 {n}/2` → `结局 {n}/3`（约 92 行）；被锁笔记的提示（约 259 行「集齐至少 3 份老周笔记或 4 项异常记录…」）改为：
`本周目收齐六页老周笔记，并在天台把「四〇四 · 全楼总表」标记为异常（切勿签字），即可揭开真结局《404 结案》。`

#### T5 · 二周目彩蛋（M8）

`ClipboardModal.tsx`：打开时读一次 `loadArchiveState()`，若 `endingsUnlocked.includes('hidden')`，在第六条守则下方追加一行红字（样式同现有 `handwrittenNote` 红色）：
`（你的笔迹）别签。不管是谁让你签。`

#### T6 · 全量验证

```bash
npx tsc --noEmit                     # 必须 0 错误
npx tsx --test "src/**/*.test.ts"    # 必须全过；重点看 ruleEngine / walkieTalkie / gameStore
npm run build                        # 生产构建通过
```

若有脚本类验证（`scripts/verify-*.mjs`）可一并跑；dataset 键没动过，理论上不受影响。

#### T7 · 文档

- `README.md`：剧情相关段落（开场简介、六条守则表、"规则与异常"、结局描述）按新设定小改：提三结局与对讲机，删"≥3 份笔记或 ≥4 项异常"旧说法；版本记录加一行（未发布改动，写 `Unreleased` 或并入下个版本号均可）。
- `GAME_DESIGN.md`：§二（世界观暗线）与 §六（双结局）替换为新真相/三结局概述，其余章节不动。
- `docs/story-rewrite-draft.md`：顶部状态改为「已实施（对讲机 + 三结局方案）；销户单三选一弹窗与死亡文案按死因两个设计**已弃用/延后**」，避免后来者照着旧 §11 施工。

#### T8 · 提交

全部绿灯后**单独提交一次**（不要把无关文件卷进来）：

```bash
git add src/ docs/story-rewrite-draft.md README.md GAME_DESIGN.md
git commit -m "feat: 剧情大改写——幕后代签真相、所长对讲机与三结局（404结案/侥幸下班/顶替）"
```

不要 push，不要打 tag（用户自行决定发布节奏）。

### 4. 明确不做（本次范围外）

- 死亡文案按死因区分（保持现有"心源性猝死"文案）。
- 销户单三选一终局弹窗（已被"总表标记/签字"方案取代）。
- 老周对讲机回魂、环境旁白、任何新场景/新房间/新机制。
- Windows 打包与 release。

### 5. 环境备注

- 包管理用 npm（有 package-lock.json）；测试运行器是 `npx tsx --test`。
- 开发服务器习惯跑在 3000 端口（`npm run dev`），如需手测对讲机可自起；无头验证脚本见 `scripts/`。
- 仓库主分支为 `main`；用户 git 名 `6Ssmallcoat26`，提交信息用中文、风格参照近期提交（`feat: …`）。
- 若发现与本Prompt描述不符的代码（例如行号对不上），以**符号名搜索**为准（`walkieRef`、`finishPatrol`、`isHiddenEndingSign`、`selectWalkieView`、`run-complete-modal`），不要凭行号猜。

---

## 附：交接前实际执行的验证命令与结果

| 命令 | 结果 |
| :--- | :--- |
| `npx tsc --noEmit` | 0 错误（2026-12-01 ~14:50） |
| `npx tsx --test src/utils/walkieTalkieEngine.test.ts` | 11 pass / 0 fail |
| `npx tsx --test src/utils/ruleEngine.test.ts src/utils/introSequenceEngine.test.ts src/scene/floorTheme.test.ts src/utils/tutorialEngine.test.ts` | 19 pass / 1 fail（黑章问题**已修**，复跑应 20/20） |
| `npx tsx --test "src/**/*.test.ts"` | **未跑过**——T6 第一件事就是它 |

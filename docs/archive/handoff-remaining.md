# 交接说明：幸福里 404 剩余问题

> 生成时间：2026-12-04
> 适用对象：接手的另一个 Agent
> 已完成项与未完成项、证据行号、待决策点如下。**第 2 条已修完但未提交**，动相关文件前先 `git diff`。

---

## 已完成，勿重做

### #2 首次进柜 / 遇鬼 / 关手电卡顿
已修复并实测（RTX 4060，生产构建 1280×720）：

| 场景 | 修复前 | 修复后 |
|---|---|---|
| 首次关手电（暗处幻觉触发） | 最大 166ms | 最大 24ms |
| 首次遇鬼 | p50 15.9ms / max 66.7ms | p50 9.7ms / max 27.6ms |
| 手电开关瞬间 | max 22.7ms | max 22.4ms |

改动文件（**有未提交改动，勿覆盖**）：
- `src/components/Corridor3DScene.tsx`
- `src/components/CorridorPreview.tsx`
- `src/components/hud/HudHeartbeatVignette.tsx`
- `src/utils/hallucinationEngine.ts`
- `src/utils/postProcessEngine.ts`
- 新增 `src/utils/noiseTexture.ts`

要点：全屏 CSS `filter` 从 WebGL 画布移除，改由 `ANALOG_HORROR_FILM_SHADER` 的 GPU uniform 调色；SVG `feTurbulence` 噪点改为启动时烘焙的 PNG 瓦片；衣柜/幻觉/心跳/触发/踩步/禁忌等全屏层改为常驻挂载 + `opacity:0`；鬼的 `lunge_jumpscare` 动画在预热阶段先建 action。

### #5 引擎选型
结论：**不换引擎**。当前 `dist` 12MB、JS 1.4MB、GLB 3.7MB，远未到 three.js 上限；卡顿是热点问题而非引擎瓶颈。换 Unity/Unreal 等于重写全部纯函数引擎 + React HUD + Electron 分发，不建议。

---

## 待办 1：鼠标 / 光标系统（可独立做）

- **现状**：只有灵敏度 0.3–2.5x + Y 反转，见 `src/components/SettingsModal.tsx:216-270`、`src/utils/gameSettings.ts:9-10`。全项目无准星、无 `cursor:none`、无指针锁定丢失提示。
- **要加**：游戏内隐藏系统光标 + 可调准星（样式/大小/颜色/透明度）、指针锁定丢失/恢复 UX、灵敏度实时预览、可选死区/平滑/加速度；统一菜单/弹窗/可交互物光标。
- **相关**：`src/utils/cameraLookEngine.ts`（已有指针锁定防抖）、`src/components/Corridor3DScene.tsx` 的 pointer lock 逻辑（约 2002-2165 行）。
- **验证**：`npx tsc --noEmit`；新增纯函数单测放 `src/utils/*.test.ts`。

## 待办 2：签错表惩罚（需先定方案）

- **现状**：签异常表 `stressDelta: 0.48`（`src/utils/ruleEngine.ts:324`），经 `src/utils/heartbeatEngine.ts:236-240` 换算约 **+38 BPM**；死亡要求 ≥180 BPM 持续 6.5s（`heartbeatEngine.ts:69-71`），所以单次签错**必不死**。所谓"突脸"只是蜂鸣 + 红色 danger toast，不是真鬼。也没有"10 秒"逻辑：1F 鬼初始冷却 **52 秒**（`src/utils/ghostEngine.ts:283-287`），之后 18–32 秒（243-247）。
- **待定**：A 触发一次真鬼突脸不致死 / B 缩短冷却 10 秒内必刷鬼 / C 签错直接判死 / D 累计 3 次才死。
- **入口**：`src/components/CorridorPreview.tsx:1400` `handleMeterDecision`。

## 待办 3：菜单页重构（需先定风格）

- **现状**：`src/App.tsx:454-770`。右上角手电/音量/设置/封面工坊；中间塞 Windows 下载大卡片；下方继续/新开/序章/守则/档案/设置/退出，设置入口重复两次。
- **建议**：主菜单只留 4 项（继续/新游戏/设置/退出），档案、守则、封面工坊、下载收进二级页；手电/音量不该出现在标题页。
- **待定**：封面工坊与下载卡是否保留；走极简冷公文还是电影感封面+侧栏。

## 待办 4：楼层过渡（现象明确，可直接做）

- **现状**：`src/components/FloorTransitionOverlay.tsx` 与 `SceneWarmupOverlay.tsx` 加载完只是 300ms 淡出（`FloorTransitionOverlay.tsx:102-121`），玩家早已站在出生点，等于"黑幕一撤就瞬移"。
- **建议**：加 1.5–2.5s 过渡：黑场 → 耳鸣/呼吸 → 视角从低处抬起（睁眼）→ 手电亮起 → 可操作；或"推开防火门进入"。
- **接入点**：`src/components/CorridorPreview.tsx:2563`（warmup）、`:3629`（换层）。
- **待定**：睁眼起身 / 推门进入 / 电梯黑场。

## 待办 5：死亡突脸（现象明确，可直接做）

- **现状**：`triggerDeath`（`src/components/CorridorPreview.tsx:1067`）立即 `onCardiacArrest()`，直接弹静态结算框（`:3392`），没有死亡演出。
- **建议**：0.6–1.2s 死亡演出（鬼脸贴脸 + 镜头拉扯 + 白闪 + 声音骤停）再进结算，可跳过。
- **待定**：强度、是否可跳过。

## 待办 6：楼梯建模（现象明确，可直接做）

- **现状**：`src/scene/floorProps.ts:483` 已建好 `createStairwellAssemblyGroup`（9 级台阶+扶手+楼梯窗），但**全项目没有任何地方调用它**。场景里只有一块 1.9×1.9 的"上楼标记"平面（`src/components/Corridor3DScene.tsx:1232`），碰撞还把楼梯间封死（`src/utils/floorLayout.ts:198` `obs-east-stairs`），所以看起来像封住的洞口/地窖口。
- **建议**：把 assembly 接进楼层构建，调整碰撞允许走到台阶前或真的走上去，楼梯间补冷光；上楼在台阶顶端触发切层。
- **待定**：能走上去 vs 到跟前切层。

## 待办 7：一楼重点 + 多房间（需先定数量/主题）

- **现状**：1F 蓝图在 `src/utils/buildingLayouts.ts:367-545`，"井字双环廊"，**4 间可进**（值班室/101 杂物间/102 客厅/工具房，386-411 行），3 扇不可进住户门（`residentDoors`，514-518 行），网格留了 E 房位置。
- **建议**：一楼做成探索教学层，可进 5–6 间，再加 4–6 扇不可进住户门（可贴门听声/看猫眼），走廊补信箱、鞋柜、小广告、自行车、公共电表箱。
- **注意**：改布局要同步 `buildingLayouts.test.ts`、`floorLayout.test.ts`、碰撞与门/表/钥匙坐标。
- **待定**：可进房间数量、主题偏物业还是住户。

---

## 红线（来自 AGENTS.md）

- `src/App.tsx` 与 `src/components/CorridorPreview.tsx` 属总控独占，其他部门只能提接线说明；若直接改，需项目所有者授权。
- 高频状态禁止进 `React.useState`，走 `gameStore.ts` / `playerPoseStore.ts`。
- 只跑指定单文件 `npx tsx --test <target>` + `npx tsc --noEmit`，全量测试和 `npm run build` 留给合入/QA。
- 禁止 `git push` / 打 tag。

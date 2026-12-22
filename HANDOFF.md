1. 进度：完成 1F 单元入口大门双向开门交互与门外封闭小门廊（OpenCode `magpie/auto/minimax-m4` 静默分两步施工 + 总控审查与主枢纽接线，尚未 commit）。
2. 改动：`buildingLayouts(.test).ts`、`environmentDynamics.ts`、`interactionFocus.ts`、`hudObjective(.test).ts`、`corridorSceneTypes.ts`、`Corridor3DScene.tsx`、`CorridorPreview.tsx`、`CODEBASE_MAP.md`。
3. 验证：`codemap` + `check`（278+23+smoke）+ `build` 全绿。
4. 下一步：按需实机验证/本地提交；或顺手排查楼梯防火门 `FIRE_DOOR_SWING_RADIANS` 负号翻向问题，再推进 5F–7F 家具。
5. 卡点：无。

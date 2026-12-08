# 任务清单（TASKS）

> 三态说明：`doing` 正在推进（工作区已有代码或待收尾） / `todo` 下一步待办 / `done` 已落地并经测试验证。

## doing
- [ ] 关注 GitHub Actions `Build Windows EXE (幸福里 404)` 与 `Deploy to GitHub Pages` 的 `v2.15.0` 自动发布状态

## todo
- [ ] `[待确认]` 1F 入口大门目前是恒闭装饰门（`entranceDoorRig.update({openProgress:0})` + `specialDoorAngles.entrance=0`，无 E 交互）：若要"往玩家对面开"，需先给它加开门交互与目标角
- [ ] `[待确认]` 目视验收电表箱镜像铰链（`doorPivot.scale.x=-1`）与门边件材质（方案 A）在各层的实际观感
- [ ] `[待确认]` 规划并实装 5F–7F 室内家具与专属 90 年代道具：参照 `src/utils/floorFurnitureLayout.ts` 的 1F–4F 规范，补齐 5F–7F 布局、Blender GLB 模型及 `floorFurnitureLayout.test.ts` 两阶段 BFS 可达性测试
- [ ] `[待确认]` 4F v5.0 第二阶段收尾：按清单补 401 里屋 / 403 断电套间 / 405 纸扎间专属新 GLB 道具（纸人、蜂窝煤箱、纸扎半成品、断电套间应急灯等），替换 `FLOOR_4_FURNITURE_PLACEMENTS` 里的占位家具；并视需要补 4F 走廊家具（需在 `Corridor3DScene` 侧新增 `createFloor4TenementProps`）
- [ ] `[待确认]` 视需要更新 `docs/screenshots/` 中 1F–3F 相关实机截图以展示新版筒子楼、203 豆腐坊、3F 天井护栏与墙门贴花

## done
- [x] `v2.15.0`（推送 `main` 触发自动发版）：陈默第一人称双臂接入主场景（7 组实机动作 + 光束对齐）与全套角色资产（2048×1024 设定图、全身 GLB、01–04 共享 UV 变体、独立口罩节点）、3F 雨夜天井 8 套 90s PBR GLB 与 12 段护栏、4F v5.0 `13×13` 双环套 S 形迷宫与双总闸链、门扇门牌随门转、首电表/拉闸前探索安全期、奔跑按 `Shift+1/2/3` 回复对讲机、全楼双向开门与门边墙皮材质统一、修复 `disposeCurrentFloor` TDZ 崩溃，完成 `codemap`/`check`(250+23)/`build` 推送 `main`
- [x] `陈默第一人称双臂接入主场景 + 角色全套资产`（待提交）：① 完成陈默 2048×1024 正交三视图（含 1999 老式厚棉白纱布口罩）、可复现无头脚本 `build_char_chenmo.py`、第三人称全身 `char_chenmo.glb`（750 KiB / 8,676 tris / 22 骨 / 12 动画）、第一人称双臂 `char_chenmo_fp_arms.glb`（310 KiB / 9 骨 / 7 动画）、01–04 共享 UV 变体及四人同屏暗廊 GPU 验证；② 新增 `fpArmsEngine.ts/.test.ts` 与 `chenMoFpArms.ts`，接入 `Corridor3DScene` 相机空间（纳入 Stage 4 预编译，自动接管悬空手电并保留回退，`flashlight_lens_anchor` 实时驱动主光束与体积光锥）及 `CorridorPreview` 离散动作接线（`idle/walk/run/sign/knock/pull_breaker/flashlight_on`），并修复 `disposeCurrentFloor` 访问 `liveDoorSwingSigns` 的 TDZ 崩溃；`npm run check`（250+23 + smoke）、`npm run build` 与 RTX 4060 实机 GPU 验收全绿
- [x] `门扇摆向 / 逃生门交互 / 门边材质统一`（待提交）：① **所有门改为"往触发者对面开"**——`doorGeometry.ts` 新增 `doorSwingSignAwayFrom`，`Corridor3DScene` 在"关门→开门"那一刻按触发者位置取符号（玩家推门远离玩家、女鬼推门远离女鬼，门开着时绝不翻面），`buildDoorLeafColliders` 支持带符号比例（负角不再被 clamp 成关门），电表箱门按"换铰链侧"实现（`meterDoorGeometry(floor, meter, mirrored)` + `SpecialDoorAngles.meterMirrors`，门板 `scale.x=-1` 镜像 + 摆角符号同步翻转）；② **逃生门交互修复**——去掉"站在扫掠区按 E 静默失败"，门扇永远往玩家对面摆故玩家不再挡门；门已开时按 E 重新撑住门（提示 `[E] 撑住门`），不再出现"按 E 没反应但人能穿门而入"；③ **门边材质方案 A**——`staticFloorBatcher` 新增可选 `doorEdgeMats`，门两侧短墙 + 门楣改用墙壳同源裁切墙皮贴图 + `DEFAULT_WALL_SHELL_COLORS` 主题色 + `tuneShellMaterial` 同参数（normalScale 0.82 / roughness 0.96 / envMapIntensity 0.45），走廊件每层按 `theme.wallTint` 跟随墙壳换色；④ 单测收紧：新增带符号摆向/镜像铰链用例，家具与门扇扫掠区校验改为**双向**（走廊侧也必须留空）。`npm run check`（247+23 + smoke）全绿
- [x] `4F v5.0 大改版（分支 feature/4f-v5-redesign，待提交）`：4F 从 11×11/4 房/4 电表/1 钥匙/1 总闸 改为 **13×13 双环套 S 形迷宫**（7 房 / 6 电表 / 2 钥匙双钥匙链 / 先副后主双总闸 / 7 步主线）。① `floorBlueprints.ts` 4F 段整体替换（7 门、2 钥匙、`breakers:[副闸,主闸(requires 副闸)]`、6 电表、6 衣柜、8 电池、4 路标、`ghostAnchorLimit:17`）；② `buildingLayouts.ts` 编译多闸链（`CompiledFloorData.breakers` + 链校验 + `findNearbyBreaker` 链搜索）；③ 新增纯函数 `breakerChain.ts`（先拉主闸 → `out_of_order` + 断电惩罚，不新增死法）；④ `ruleEngine.ts` 4F 异常表（401 里屋/观察室 `reverse_ash`、弱电井 `fast_spark`、403 `blackout_red` + `blackoutTargetUnit '03'`）；⑤ `CorridorPreview`/`Corridor3DScene`/`corridorSceneTypes`/`floorProps` 双闸链接线；⑥ `FLOOR_4_FURNITURE_PLACEMENTS` 22 处占位家具（复用现有 GLB）+ 4F 家具合法性与两阶段物理 BFS 单测。主线实测：出生 → 402 取钥匙1 → 403 查表拒签 + 敲门核验 + 拉副闸 → 405 取钥匙2 → 开 401 里屋查暗表 → 401 外厅签字 → 开弱电井拉主闸 → 观察室倒转表 → 楼梯上 5F；`npm run check`（244+23 + smoke）全绿
- [x] `门扇门牌 + 探索安全期 + 奔跑对讲机回复修复`（待提交）：① 所有可进房门与走廊假门门牌改挂门扇正面中上部（木门 GLB `y=2.17m` 完整覆盖旧空白底牌、铁门 `y=2.08m`，随门扇转动、福字下移错开、移除门旁墙面重复门牌）；② 新增每层探索安全期（首次打开任意电表箱或拉合总闸前暂停女鬼刷新/黑暗幻象/随机恐怖与禁忌，换层重置）；③ 修复按住 `Shift` 奔跑时 `1/2/3` 无法回复对讲机（识别 `Digit1–3`/`Numpad1–3`）；`npm run check`（240+23）、`npm run build` 与实机 GPU 验证全绿
- [x] `3F 高精度 90s PBR 建模与场景接入`（待提交）：新增 8 件 90 年代 PBR GLB（301 木床+1999.11 台历、301 封窗厚布帘、303 沙发茶几、303 锈蚀吊扇、总配电房高压柜、储煤间煤堆蜂窝煤、走廊漏雨杂物、12 段 3.2m 天井护栏与内挑滴水檐，单片 130–312KB），接入 30 处 3F 布局（`PROP_MODEL_TOTAL_COUNT=36`）与两阶段 BFS 单测，顺手修复 `floorProps.ts:622` 楼梯井 `abyssShaft` 穿透 303 西半区 Bug，`npm run check`（237+23）、`npm run build` 及实机 RTX 4060 WebGL2 166 FPS 验收全绿
- [x] `v2.14.0`：解除 11×11 与 8 房限制并重建 2F 为 13×13 八房（5 电表 + 2 钥匙 + 1 总闸 + 5 衣柜 + 8 电池）、1F 重构为一字筒子长廊、新增 11 套 90 年代 Blender PBR GLB、44 张墙门贴花与 5F/6F 黑章假通知公告栏、假门推敲震动音效与女鬼瞬灭优化，完成 `codemap`/`check`/`build` 并推送 `main` 发布 Release
- [x] `v2.13.10`（`7cd6c59`）：移除封面工坊并升级首页 4 场景 16:9 电压轮播，升级 3D 实体射线精准准星交互，放开 ±89° 全向自由俯仰与全角手电跟随
- [x] `v2.13.8–2.13.9`：实装女鬼 35 骨次级物理引擎、1F 10 套古风家具、序章 2 幕介绍、Windows 重启更新原生 GUI 进度条浮窗
- [x] `v2.13.0–2.13.7`：完成极简电影化恐怖 HUD 重构、`.blockmap` 差量自动更新与回滚、WSH 静默升级助手、女鬼开门寻路与动态门扇碰撞、首启全屏修复
- [x] `v2.4.0–2.12.1`：完成 1F–7F 独立拓扑编译、6 条守则与 12 种异常、对讲机 CH-04、老周 6 页笔记与三结局、常闭防火门换层、6F 序章与 1F 教程、全量质量门禁（`npm run check` 38 份 TS 单测 235 项 + 3 份 desktop 单测 23 项 + 2 份 smoke 全绿）

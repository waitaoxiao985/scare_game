# 任务清单（TASKS）

> 三态说明：`doing` 正在推进（工作区已有代码或待收尾） / `todo` 下一步待办 / `done` 已落地并经测试验证。

## doing
- [ ] 关注 GitHub Actions `Build Windows EXE (幸福里 404)` 与 `Deploy to GitHub Pages` 的 `v2.14.0` 自动发布状态

## todo
- [ ] `[待确认]` 规划并实装 3F–7F 室内家具与专属 90 年代道具：参照 `src/utils/floorFurnitureLayout.ts` 的 1F/2F 规范，补齐 3F–7F 布局、Blender GLB 模型及 `floorFurnitureLayout.test.ts` 两阶段 BFS 可达性测试
- [ ] `[待确认]` 视需要更新 `docs/screenshots/` 中 1F/2F 相关实机截图以展示新版筒子楼、203 豆腐坊与墙门贴花

## done
- [x] `v2.14.0`：解除 11×11 与 8 房限制并重建 2F 为 13×13 八房（5 电表 + 2 钥匙 + 1 总闸 + 5 衣柜 + 8 电池）、1F 重构为一字筒子长廊、新增 11 套 90 年代 Blender PBR GLB、44 张墙门贴花与 5F/6F 黑章假通知公告栏、假门推敲震动音效与女鬼瞬灭优化，完成 `codemap`/`check`/`build` 并推送 `main` 发布 Release
- [x] `v2.13.10`（`7cd6c59`）：移除封面工坊并升级首页 4 场景 16:9 电压轮播，升级 3D 实体射线精准准星交互，放开 ±89° 全向自由俯仰与全角手电跟随
- [x] `v2.13.8–2.13.9`：实装女鬼 35 骨次级物理引擎、1F 10 套古风家具、序章 2 幕介绍、Windows 重启更新原生 GUI 进度条浮窗
- [x] `v2.13.0–2.13.7`：完成极简电影化恐怖 HUD 重构、`.blockmap` 差量自动更新与回滚、WSH 静默升级助手、女鬼开门寻路与动态门扇碰撞、首启全屏修复
- [x] `v2.4.0–2.12.1`：完成 1F–7F 独立拓扑编译、6 条守则与 12 种异常、对讲机 CH-04、老周 6 页笔记与三结局、常闭防火门换层、6F 序章与 1F 教程、全量质量门禁（`npm run check` 38 份 TS 单测 235 项 + 3 份 desktop 单测 23 项 + 2 份 smoke 全绿）

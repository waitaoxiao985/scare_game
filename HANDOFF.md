1. 进度：发布 `v2.22.1`（主菜单「新手教程」三段显隐逻辑 + 540p 清晰像素风与中文贴图防断笔画 + 两段式「纯 2D 受损磁带倒地马赛克过场 → 6 帧 GPU 暖帧 → 1.85s 真实 3D 缓缓起身」，推送 `main` 触发自动发版）。
2. 改动：`package.json`、`desktop/package.json`、`docs/release-notes.txt`、`README.md`、`CONTEXT.md`、`TASKS.md`、`HANDOFF.md`、`docs/screenshots/`（5 张新版实拍）及 Wave 3 源码与单测。
3. 验证：`npm run check`（51 TS 338/338+23 桌面+2 smoke）+ `npm run build` + RTX 4060 真 GPU 6 场景 0 错全绿（站起后 102.9 FPS）。
4. 下一步：关注 `v2.22.1` CI 双流水线与 `latest` Release 到位状态。
5. 卡点：无。

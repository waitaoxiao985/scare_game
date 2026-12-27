1. UE5 关卡过渡加载条已落地（未 push）：GI 加 PendingTargetLevel/TransitionMinSeconds 等 4 变量 + GotoLoading 事件；新建 L_Loading 空关（GM_Loading 无 Pawn + HUD_Loading + BP_LoadingTransition），Tick 推进 24 段绿磷光条，走满 1.2s 后 OpenLevel(目标)，8s 兜底。
2. 改动：build_game_framework.py（变量/事件/wire_goto_loading + 6 处 OpenLevel 改走过渡）、build_tape_desk.py（2 处）、build_pt_demo.py（挂载 build_transition）、DefaultGame.ini（MapsToCook + HUD_Loading）；新增 build_transition.py / loading_textures.py / transition_engine.py。
3. 验证：gameplay-only 无头构建，GI/Actor/HUD/GM 四蓝图 0 错 0 警，L_Loading.umap 已落盘；贴图预览图 ue5-demo/Saved/LoadingTex/PREVIEW_Loading_58pct.png。
4. 下一步：实机走一遍 启动→电影→菜单→选带→1F，确认 HUD 显示与切换（需真实 game 窗口，无头 HighResShot 截不到 HUD）。
5. 已知：进度条为「最短时长」而非真实加载百分比（UE5.9 蓝图无异步加载 API）；PauseMenu「重开 1F」走 PC 直接 OpenLevel，未接过渡。

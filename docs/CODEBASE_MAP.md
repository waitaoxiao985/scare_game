# 代码仓地图与大文件行号索引（CODEBASE MAP）

> 由 `npm run codemap`（`scripts/generate-code-map.mjs`）自动扫描生成。重大结构改动后请重新运行一次以同步精确行号。
> 当前统计：业务源码 **146** 份 · 桌面端脚本 **12** 份 · 自动化脚本 **33** 份 · 自动化测试 **65** 份。

## 入口与总控层 (`src/App.tsx`, `CorridorPreview`)

| 文件 | 部门 | 行数 | 单测 | 主要导出 / 职责 |
| :--- | :---: | ---: | :---: | :--- |
| `src/App.tsx` | 0-总控 | 1401 | — | `buildClearedFloorsUpTo`, `parseInitialTapeDeskFromUrl`, `App` |
| `src/components/CorridorPreview.tsx` | 0-总控 | 4773 | — | Main gameplay coordinator (Dept 0 — Lead & Integration exclusive). |
| `src/components/corridorPreviewTypes.ts` | 0-总控 | 50 | — | Shared state, transition, and death-summary interfaces for `CorridorPreview`. |
| `src/main.tsx` | 0-通用 | 6 | — | — |

## 策划与静态数据层 (`src/data/`)

| 文件 | 部门 | 行数 | 单测 | 主要导出 / 职责 |
| :--- | :---: | ---: | :---: | :--- |
| `src/data/endings.ts` | 1-策划叙事 | 108 | — | `EndingTone`, `EndingCopy`, `ENDING_COPY`, `NORMAL_ENDING_HINT`, `ENDING_TONE_CLASS`, `getEndingToast` |
| `src/data/gameData.ts` | 1-策划叙事 | 392 | — | Bundler-resolved cover artwork URLs. |
| `src/data/storyClues.ts` | 1-策划叙事 | 190 | — | `StoryNoteSpec`, `STORY_NOTES`, `getStoryNoteForFloor`, `ResidentDoorAnchor`, `RESIDENT_DOOR_ANCHORS`, `formatDoorLabel` |

## 纯函数核心引擎与状态层 (`src/utils/`, `src/hooks/`)

| 文件 | 部门 | 行数 | 单测 | 主要导出 / 职责 |
| :--- | :---: | ---: | :---: | :--- |
| `src/hooks/useGameStore.ts` | 2-核心引擎 | 128 | — | Game Store 的 React 绑定 |
| `src/hooks/usePWAInstall.ts` | 2-核心引擎 | 176 | — | `usePWAInstall`, `useOnlineStatus`, `useFullscreenState` |
| `src/utils/archiveStore.ts` | 2-核心引擎 | 273 | ✅ | Persistent localStorage archive store for 《幸福里 404：夜间抄表守则》. |
| `src/utils/batteryEngine.ts` | 2-核心引擎 | 331 | ✅ | `BatteryPickupSpec`, `FlashlightOutputState`, `LowBatteryWarningState`, `BATTERY_CONFIG`, `INITIAL_BATTERY_PICKUPS`, `drainBattery` |
| `src/utils/batteryRespawnEngine.ts` | 2-核心引擎 | 131 | ✅ | Dynamic battery respawn engine for《幸福里 404：夜间抄表守则》. |
| `src/utils/breakerChain.ts` | 2-核心引擎 | 101 | ✅ | 4F v5.0「先副后主」双总闸链的纯规则判定（零 React / 零 Three.js，可直接 `npm test -- breakerChain.... |
| `src/utils/buildingLayouts.ts` | 2-核心引擎 | 1819 | ✅ | Grid compiler & dynamic door/furniture collider builder for all 7 floors (D... |
| `src/utils/cameraLookEngine.ts` | 3-3D场景 | 338 | ✅ | `CameraLookConfig`, `CAMERA_LOOK_CONFIG`, `PointerLockFilterState`, `SanitizedLookDelta`, `SanitizedDragResult`, `LookDynamicsOptions` |
| `src/utils/corridorUrlParams.ts` | 2-核心引擎 | 104 | ✅ | Pure URL debug-query parsers and floor clock formatter used by `CorridorPre... |
| `src/utils/coverRenderer.ts` | 3-3D场景 | 145 | ✅ | [0, 8, 2, 10], |
| `src/utils/desktopUe5Bridge.ts` | 2-核心引擎 | 300 | ✅ | 桌面客户端虚幻 5.9 次世代版运行时的渲染层类型契约与纯函数辅助工具。 |
| `src/utils/desktopUpdater.ts` | 2-核心引擎 | 251 | — | 桌面客户端自更新的渲染层适配器与共享状态。 |
| `src/utils/doorGeometry.ts` | 2-核心引擎 | 454 | — | Shared door-leaf geometry. |
| `src/utils/environmentDynamics.ts` | 3-3D场景 | 1562 | ✅ | Pure environment detail placement, damped pendulum physics, and per-floor |
| `src/utils/fixedStep.ts` | 2-核心引擎 | 100 | ✅ | 固定步长累加器（Fixed-Step Accumulator） |
| `src/utils/flashlightDustEngine.ts` | 3-3D场景 | 536 | ✅ | `DUST_PARTICLE_COUNT`, `DustParticleAttributes`, `FlashlightKinematicState`, `FlashlightKinematicInput`, `FlashlightKinematicOutput`, `CorridorDustPointCloud` |
| `src/utils/floorBlueprints.ts` | 2-核心引擎 | 1675 | — | Declarative 11x11 grid blueprints for all 7 floors (1F-7F) of 幸福里 4 号楼. |
| `src/utils/floorFurnitureLayout.ts` | 2-核心引擎 | 2256 | ✅ | Pure-TypeScript declarative 1F antique Chinese furniture placements & AABB ... |
| `src/utils/floorLayout.ts` | 2-核心引擎 | 1096 | ✅ | `FloorZoneId`, `FloorZoneMeta`, `FLOOR_ZONE_META`, `Aabb2D`, `FloorSlabSpec`, `WallSegmentSpec` |
| `src/utils/floorMap.ts` | 2-核心引擎 | 192 | ✅ | `MapProjection`, `FloorMapBounds`, `computeFloorMapBounds`, `createMapProjection`, `MapWallLine`, `MapMarker` |
| `src/utils/footstepEngine.ts` | 4-UI音频 | 88 | ✅ | `FootstepVariant`, `FootstepVariantSpec`, `FOOTSTEP_VARIANTS`, `FOOTSTEP_CADENCE_RAD`, `pickRandomFootstep`, `computeFootstepPitchScale` |
| `src/utils/fpArmsEngine.ts` | 2-核心引擎 | 216 | ✅ | Pure TypeScript state & kinematics helpers for Chen Mo's first-person arms ... |
| `src/utils/fpLegsEngine.ts` | 2-核心引擎 | 218 | ✅ | `FpLegsLocomotionClip`, `FpLegsOneShotAction`, `FpLegsClipName`, `FP_LEGS_REQUIRED_CLIPS`, `FP_LEGS_TURN_DEADZONE_RAD`, `FP_LEGS_BACK_OFFSET_M` |
| `src/utils/gameSettings.ts` | 2-核心引擎 | 371 | ✅ | `GraphicsQuality`, `CrosshairStyle`, `CrosshairColorId`, `HudTextSize`, `HUD_TEXT_SIZES`, `CROSSHAIR_STYLES` |
| `src/utils/gameStore.ts` | 2-核心引擎 | 453 | ✅ | 游戏状态中心（Game Store） |
| `src/utils/ghostEngine.ts` | 2-核心引擎 | 2868 | ✅ | Pure-function AI state machine & grid BFS pathfinder for the Onryo ghost (D... |
| `src/utils/hallucinationEngine.ts` | 2-核心引擎 | 233 | ✅ | `HallucinationEffectId`, `HallucinationGrade`, `HallucinationEffect`, `HALLUCINATION_CONFIG`, `HALLUCINATION_EFFECTS`, `advanceDarknessExposure` |
| `src/utils/heartbeatEngine.ts` | 2-核心引擎 | 291 | ✅ | `HeartbeatTensionLevel`, `HeartbeatInputs`, `HeartbeatState`, `AcuteStressStepInput`, `CardiacOverloadStepResult`, `HEARTBEAT_CONFIG` |
| `src/utils/horrorTriggers.ts` | 2-核心引擎 | 187 | ✅ | `HorrorTriggerType`, `HorrorTriggerEvent`, `HORROR_TRIGGER_EVENTS`, `DEFAULT_TRIGGER_INTERVAL`, `computeNextTriggerDelay`, `pickNextHorrorEvent` |
| `src/utils/hudObjective.ts` | 2-核心引擎 | 159 | ✅ | Pure-function minimalist horror HUD objective & crosshair-prompt generator. |
| `src/utils/interactionFocus.ts` | 2-核心引擎 | 1290 | ✅ | Shared crosshair-center 3D interaction focus (single source of truth). |
| `src/utils/introSequenceEngine.ts` | 2-核心引擎 | 335 | ✅ | `BootMilestone`, `CRT_BOOT_MILESTONES`, `CRT_BOOT_MIN_DURATION_MS`, `BootProgressSnapshot`, `evaluateBootProgress`, `IntroAudioCue` |
| `src/utils/noiseTexture.ts` | 3-3D场景 | 46 | — | Boot-time baked grain tile for the darkness-hallucination overlay. |
| `src/utils/openingCinemaEngine.ts` | 2-核心引擎 | 606 | ✅ | Pure TypeScript state, first-launch routing, and 4-act subtitle timeline en... |
| `src/utils/pixelRetroEngine.ts` | 2-核心引擎 | 199 | ✅ | 1999 VHS 录像带 540p 清晰像素风底层纯函数引擎（零 DOM / 零 React / 零 Three.js） |
| `src/utils/playerPoseStore.ts` | 2-核心引擎 | 50 | — | 玩家位姿广播（Player Pose Store） |
| `src/utils/postProcessEngine.ts` | 3-3D场景 | 403 | ✅ | `HorrorPostInput`, `HorrorPostParams`, `clamp01`, `computeHorrorPostParams`, `ANALOG_HORROR_FILM_SHADER`, `createVolumetricBeamMaterial` |
| `src/utils/prologueEngine.ts` | 2-核心引擎 | 774 | ✅ | 老周 6F 失联之夜序章引擎（Prologue Engine） |
| `src/utils/propProgressionEngine.ts` | 2-核心引擎 | 847 | ✅ | Pure-TypeScript floor-wide prop progression & silent out-of-view mutation e... |
| `src/utils/radarMapEngine.ts` | 2-核心引擎 | 212 | ✅ | `RadarConfig`, `RADAR_CONFIG`, `ExploredCell`, `RadarExplorationState`, `RadarTelemetryPayload`, `GhostRadarSignal` |
| `src/utils/ruleEngine.ts` | 2-核心引擎 | 847 | ✅ | `MeterAnomalyMode`, `MASTER_METER_ID`, `TRUE_ENDING_REQUIRED_NOTES`, `MeterUnitDial`, `MeterInspectionManifest`, `FloorRuleScenario` |
| `src/utils/sceneWarmupEngine.ts` | 3-3D场景 | 161 | ✅ | Pure 3D scene pre-warm stage progression and per-floor physical wetness pro... |
| `src/utils/sfxManifest.ts` | 2-核心引擎 | 131 | ✅ | 局内真实音效样本清单（Dept 4 — UI / HUD 与音频体验）。 |
| `src/utils/spatialAudioEngine.ts` | 2-核心引擎 | 564 | ✅ | Pure-TypeScript spatial audio mix math for 1F–7F whole-building diegetic lo... |
| `src/utils/startupPreloadEngine.ts` | 2-核心引擎 | 230 | ✅ | Pure TypeScript startup mandatory preload & 3-card cinematic splash state e... |
| `src/utils/tapeCorruptIntroEngine.ts` | 2-核心引擎 | 608 | ✅ | Pure TypeScript state machine, 7-shot horror director timeline, and Stage-B... |
| `src/utils/tapeDeskEngine.ts` | 2-核心引擎 | 882 | ✅ | Pure TypeScript state machine for the Buckshot-Roulette-style darkroom VHS ... |
| `src/utils/titleAudioState.ts` | 2-核心引擎 | 86 | ✅ | 标题页背景音乐与局内楼道底噪的纯状态决策（零 React / 零 Web Audio 依赖）。 |
| `src/utils/titleMenuNav.ts` | 4-UI音频 | 228 | ✅ | 标题页菜单结构与键盘焦点流转（纯函数，零 DOM / 零 React 依赖，便于单测）。 |
| `src/utils/tutorialEngine.ts` | 2-核心引擎 | 455 | ✅ | First-patrol step-by-step tutorial engine for《幸福里 404：夜间抄表守则》. |
| `src/utils/walkieTalkieEngine.ts` | 2-核心引擎 | 502 | ✅ | 所长对讲机引擎（Walkie-Talkie Engine） |

## 3D 渲染与场景资产层 (`src/scene/`, `Corridor3DScene`)

| 文件 | 部门 | 行数 | 单测 | 主要导出 / 职责 |
| :--- | :---: | ---: | :---: | :--- |
| `src/components/Corridor3DScene.tsx` | 3-3D场景 | 6686 | — | Core Three.js WebGL2 first-person 3D engine (Dept 3 — 3D Rendering & Scene ... |
| `src/scene/chenMoFpArms.ts` | 3-3D场景 | 341 | — | Loads and animates Chen Mo's first-person arms viewmodel (`public/models/ch... |
| `src/scene/chenMoFpLegs.ts` | 3-3D场景 | 279 | — | Loads and animates Chen Mo's first-person lower-body rig (`public/models/ch... |
| `src/scene/corridorEnvTexture.ts` | 3-3D场景 | 73 | ✅ | Tiny procedural environment map for the corridor's image-based lighting. |
| `src/scene/corridorModels.ts` | 3-3D场景 | 2382 | — | `markNoShadowCast`, `getMeshMaterialName`, `createMeterSparkGroup`, `MeterBoxRig`, `Door404Rig`, `CorridorLampRig` |
| `src/scene/corridorSceneTypes.ts` | 3-3D场景 | 250 | — | Public telemetry payloads, component props, and stateless helpers shared with |
| `src/scene/corridorTextures.ts` | 3-3D场景 | 2719 | — | `ResidentUnitId`, `KoupiDecalKind`, `CorridorDecalTextures`, `CorridorTextureSet`, `createCanvas`, `buildSobelNormalData` |
| `src/scene/fireDoorTransition.ts` | 3-3D场景 | 361 | — | Procedural "push open the fire door" set piece used by the floor-transition |
| `src/scene/floorDressing.ts` | 3-3D场景 | 993 | — | 楼层程序化装饰组（Floor Dressing） |
| `src/scene/floorProps.ts` | 3-3D场景 | 892 | — | Composite 8-part 1999 Residential Security Iron Door (Units 101..107). |
| `src/scene/floorTheme.ts` | 3-3D场景 | 199 | ✅ | 楼层主题（Floor Theme） |
| `src/scene/floorWetnessShader.ts` | 3-3D场景 | 176 | — | `FloorWetnessUniforms`, `createFloorWetnessUniforms`, `syncFloorWetnessUniforms`, `applyWorldSpaceWetnessShader` |
| `src/scene/folkloreEnvironmentRig.ts` | 3-3D场景 | 857 | — | `LampSyncTarget`, `FloorEnvironmentRig`, `normalizeForMerge`, `createCobwebTexture`, `createJossPaperTexture`, `createSmokePuffTexture` |
| `src/scene/ghostPhysicsEngine.ts` | 3-3D场景 | 331 | ✅ | Lin Suqiu ghost secondary physics & procedural horror pose engine. |
| `src/scene/ghostPresentation.ts` | 3-3D场景 | 605 | ✅ | `ExtendedGhostBehaviorMode`, `GhostImpactKind`, `ExtendedGhostRuntimeState`, `ExtendedGhostStepInput`, `ExtendedGhostStepOutput`, `NormalizedGhostStepSignals` |
| `src/scene/globalAssetPreloader.ts` | 3-3D场景 | 382 | — | App-wide singleton asset preloader executed during the mandatory startup sp... |
| `src/scene/gltfLoaderFactory.ts` | 3-3D场景 | 57 | — | `createConfiguredGltfLoader` |
| `src/scene/interiorProps.ts` | 3-3D场景 | 2151 | — | `markNoShadowCast`, `getMeshMaterialName`, `disposeObjectTree`, `InteractiveDoorRig`, `hashDoorKey`, `resolveDoorDecalTextures` |
| `src/scene/mpCameraEngine.ts` | 3-3D场景 | 358 | ✅ | 联机版 1999 幸福里大沙盘：纯第一人称相机引擎（纯 TS，零 React / 零 Three.js） |
| `src/scene/mpDistrictRenderer.ts` | 3-3D场景 | 2467 | — | 《幸福里 404：百鬼夜签》540p 复古像素 **纯第一人称** 3D 雨夜拆迁大沙盘渲染器 |
| `src/scene/mpVisionConeShader.ts` | 3-3D场景 | 431 | — | 《暗黑森林 Darkwood》式实时 2D 射线扇形视野阴影遮罩（96 条射线 + DataTexture + 顶层暗雾 Shader） |
| `src/scene/pixelMaterialPass.ts` | 3-3D场景 | 221 | — | 1999 VHS 录像带 540p 清晰像素风场景材质通道（Pixel-Retro Material Pass） |
| `src/scene/propBatchUtils.ts` | 3-3D场景 | 182 | ✅ | `normalizeGeometryForBatch`, `MergeStaticSubtreeOptions`, `mergeStaticSubtreeMeshes`, `countSubtreeMeshes` |
| `src/scene/propModelsLoader.ts` | 3-3D场景 | 489 | — | `PropModelTemplates`, `PROP_MODEL_TOTAL_COUNT`, `getFurnitureTemplate`, `isSharedPropGeometry`, `isSharedPropMaterial`, `cloneInstanceStandardMaterial` |
| `src/scene/propProgressionRig.ts` | 3-3D场景 | 445 | — | `ReactivePropMount`, `PropProgressionUpdateResult`, `FloorPropProgressionRig`, `isPrimaryEmissiveMatch`, `isSecondaryEmissiveMatch`, `categoryUsesColorDarken` |
| `src/scene/rooftopSky.ts` | 3-3D场景 | 245 | — | 7F 天台夜空（Rooftop Night Sky） |
| `src/scene/staticFloorBatcher.ts` | 3-3D场景 | 782 | ✅ | `WallShellThemeColors`, `DEFAULT_WALL_SHELL_COLORS`, `FloorBatchMaterials`, `BatchedFloorArchitecture`, `scaleWallBoxUVs`, `scaleFloorPlaneUVs` |
| `src/scene/tapeDeskScene.ts` | 3-3D场景 | 2147 | — | Buckshot-Roulette-style coarse-pixel 3D darkroom desk hub (Reality Desk Hub). |
| `src/scene/wallPlasterTextures.ts` | 3-3D场景 | 287 | — | Photographic 1990s peeling plaster ("墙皮") architectural shell & seamless fa... |

## HUD 与弹窗 / 过场 UI 层 (`src/components/`)

| 文件 | 部门 | 行数 | 单测 | 主要导出 / 职责 |
| :--- | :---: | ---: | :---: | :--- |
| `src/components/ArchiveModal.tsx` | 4-UI音频 | 273 | — | `ArchiveModal` |
| `src/components/CircularRadarMinimap.tsx` | 4-UI音频 | 481 | — | `CircularRadarMinimap` |
| `src/components/ClipboardModal.tsx` | 4-UI音频 | 264 | — | Tactile 1999 wooden clipboard holding the live floor patrol register (when ... |
| `src/components/CoverStage.tsx` | 4-UI音频 | 449 | — | `createBayerTileDataUrl`, `CoverStage` |
| `src/components/DesktopClientModal.tsx` | 4-UI音频 | 275 | — | `DesktopClientModal`, `PWAInstallButton`, `OfflineIndicator` |
| `src/components/FloorMinimap.tsx` | 4-UI音频 | 200 | — | `FloorMinimap` |
| `src/components/FloorTransitionOverlay.tsx` | 4-UI音频 | 208 | — | `useSmoothProgress`, `FloorTransitionOverlay` |
| `src/components/MeterInspectModal.tsx` | 4-UI音频 | 357 | — | `MeterInspectModal` |
| `src/components/MinimalTitleScreen.tsx` | 4-UI音频 | 653 | — | `ue5MenuPillClass`, `MinimalTitleScreenProps`, `MinimalTitleScreen` |
| `src/components/MultiplayerArena3D.tsx` | 4-UI音频 | 549 | — | `MultiplayerArena3DProps`, `isTextInputFocused`, `MultiplayerArena3D` |
| `src/components/MultiplayerHud.tsx` | 4-UI音频 | 1243 | — | 《幸福里 404：百鬼夜签》极简大白话 1999 民俗俯视角联机 HUD |
| `src/components/MultiplayerLobbyModal.tsx` | 4-UI音频 | 1112 | — | 《幸福里 404：百鬼夜签》极简大白话联机大厅与强制云端 LLM API 校验建房面板 |
| `src/components/OpeningIntroOverlay.tsx` | 4-UI音频 | 621 | — | `OpeningIntroOverlayProps`, `OpeningIntroOverlay` |
| `src/components/PrologueBriefingOverlay.tsx` | 4-UI音频 | 362 | — | `PrologueBriefingOverlay` |
| `src/components/PrologueClimaxOverlay.tsx` | 4-UI音频 | 309 | — | 序章 · 老周终幕交互演出遮罩 |
| `src/components/SceneWarmupOverlay.tsx` | 4-UI音频 | 201 | — | `SceneWarmupOverlay` |
| `src/components/SettingsModal.tsx` | 4-UI音频 | 657 | — | `SettingsModal` |
| `src/components/StoryNoteModal.tsx` | 4-UI音频 | 100 | — | `StoryNoteModal` |
| `src/components/TapeCorruptIntroOverlay.tsx` | 4-UI音频 | 762 | — | `TapeCorruptIntroOverlayProps`, `makeRng`, `drawFallbackCorridor`, `drawVhsTapePostOverlay`, `drawCenterCorruptMosaic`, `drawVhsHudAndSubtitle` |
| `src/components/TapeDeskOverlay.tsx` | 4-UI音频 | 411 | — | `TapeDeskOverlayProps`, `playCueAudio`, `TapeDeskOverlay` |
| `src/components/TitleBootLoader.tsx` | 4-UI音频 | 380 | — | `TitleBootLoader` |
| `src/components/TitleEmblem.tsx` | 4-UI音频 | 376 | — | `TitleEmblem` |
| `src/components/TitleUpdateEntry.tsx` | 4-UI音频 | 86 | — | 标题页底部的更新状态入口： |
| `src/components/Ue5EditionModal.tsx` | 4-UI音频 | 518 | — | `Ue5EditionModalProps`, `pillClasses`, `Ue5EditionModal` |
| `src/components/UpdateProgressBar.tsx` | 4-UI音频 | 148 | — | `formatSpeed`, `formatEta`, `UpdateProgressBar` |
| `src/components/UpdatePromptModal.tsx` | 4-UI音频 | 403 | — | `UpdatePromptModal` |
| `src/components/UpdateSettingsSection.tsx` | 4-UI音频 | 289 | — | `UpdateSettingsSection` |
| `src/components/hud/HudAlertBanners.tsx` | 4-UI音频 | 179 | — | HUD · 警告横幅（心率过载倒计时 + 第三条/第四条禁忌） |
| `src/components/hud/HudAtmosphereOverlays.tsx` | 4-UI音频 | 181 | — | HUD · 全屏氛围遮罩组 |
| `src/components/hud/HudBatteryGauge.tsx` | 4-UI音频 | 137 | — | Minimalist dynamic-fade 5-cell flashlight battery icon. |
| `src/components/hud/HudCrosshair.tsx` | 4-UI音频 | 123 | — | `CrosshairGlyphProps`, `CrosshairGlyph`, `HudCrosshairProps`, `HudCrosshair` |
| `src/components/hud/HudDarknessStatus.tsx` | 4-UI音频 | 30 | — | Minimalist darkness hallucination whisper. |
| `src/components/hud/HudFloorClock.tsx` | 4-UI音频 | 106 | — | HUD · 楼层 / 时钟 / 区域栏 |
| `src/components/hud/HudHeartbeatMeter.tsx` | 4-UI音频 | 56 | — | Minimalist high-stress heartbeat indicator. |
| `src/components/hud/HudHeartbeatVignette.tsx` | 4-UI音频 | 59 | — | HUD · 心率暗角 |
| `src/components/hud/HudInteractionDock.tsx` | 4-UI音频 | 145 | — | HUD · 交互提示 dock（底部 [E]/[R] 提示 + 可折叠指令条） |
| `src/components/hud/HudLowBatteryOverlay.tsx` | 4-UI音频 | 49 | — | HUD · 低电灯丝闪烁遮罩 |
| `src/components/hud/HudObjectivesStrip.tsx` | 4-UI音频 | 103 | — | HUD · 目标条（左下角「本层巡楼要点」） |
| `src/components/hud/HudTutorialCard.tsx` | 4-UI音频 | 74 | — | HUD · 新手教程卡 |
| `src/components/hud/HudWalkieTalkie.tsx` | 4-UI音频 | 96 | — | Cinema-style borderless walkie-talkie subtitles for Director He. |
| `src/components/hud/HudWardrobeStealth.tsx` | 4-UI音频 | 216 | — | HUD · 衣柜硬核避险状态条 |
| `src/components/hud/HudWaypointBeacon.tsx` | 4-UI音频 | 193 | — | HUD · 3D 屏幕动态路标（Waypoint Beacon） |
| `src/components/hud/VhsTapeFrameOverlay.tsx` | 4-UI音频 | 208 | — | HUD · 1999 实体 VHS 录像带 / 老 CRT 监视器边框与 VCR OSD |
| `src/components/hud/index.ts` | 4-UI音频 | 42 | — | HUD 组件桶（barrel） |

## 音频合成层 (`src/audio/`)

| 文件 | 部门 | 行数 | 单测 | 主要导出 / 职责 |
| :--- | :---: | ---: | :---: | :--- |
| `src/audio/ambientAudio.ts` | 4-UI音频 | 874 | — | `clamp`, `ambientAudio` |
| `src/audio/spatialSoundscape.ts` | 4-UI音频 | 377 | — | 1F–7F 全楼 Web Audio 空间声场播放器（Dept 4 — UI / HUD 与音频体验）。 |

## Electron 桌面端与自动更新 (`desktop/`)

| 文件 | 部门 | 行数 | 单测 | 主要导出 / 职责 |
| :--- | :---: | ---: | :---: | :--- |
| `desktop/displayMode.cjs` | 5-QA发行 | 120 | ✅ | `displayModeFile`, `forceFullscreenMarkerFile`, `lastRunVersionFile`, `readDisplayModePreference`, `writeDisplayModePreference`, `readLastRunVersion` |
| `desktop/electron-builder.config.cjs` | 5-QA发行 | 46 | — | — |
| `desktop/main.cjs` | 5-QA发行 | 301 | — | `getMultiplayerServerMod`, `persistDisplayMode`, `broadcastFullscreenState`, `applyFullscreen`, `resolveAssetPath`, `createGameWindow` |
| `desktop/mpCoreBundle.cjs` | 5-QA发行 | 3786 | — | `isHumanClass`, `isGhostClass`, `getClassMeta`, `hashPlayerId`, `getPlayerSkinVariant`, `hslToHex` |
| `desktop/multiplayerServer.cjs` | 5-QA发行 | 730 | ✅ | `loadCoreBundle`, `getLocalLanIPv4s`, `generateRoomCode`, `getHostStatus` |
| `desktop/preload.cjs` | 5-QA发行 | 90 | — | — |
| `desktop/rfc6455.cjs` | 5-QA发行 | 617 | — | `computeAcceptKey`, `encodeFrame`, `encodeCloseFrame`, `writeJson`, `readJsonBody`, `rejectUpgrade` |
| `desktop/ue5Runtime.cjs` | 5-QA发行 | 1420 | ✅ | `loadElectron`, `readJsonSafe`, `writeJsonSafe`, `removePathSafe`, `isFileSafe`, `normalizeSafeAssetName` |
| `desktop/updateDiff.cjs` | 5-QA发行 | 522 | ✅ | `decodeBlockmapBuffer`, `parseBlockmapJson`, `buildBlockIndex`, `mergeSegments`, `planDifferentialUpdate`, `isAbortError` |
| `desktop/updateManifest.cjs` | 5-QA发行 | 226 | ✅ | `normalizeVersion`, `parseVersionTuple`, `compareVersions`, `isNewer`, `requiresMandatoryUpdate`, `safeFileName` |
| `desktop/updateSwapScript.cjs` | 5-QA发行 | 805 | ✅ | `escapePowerShell`, `buildSwapScript`, `buildInstallerUpgradeScript`, `buildInstallerWshScript`, `buildInstallerCmdScript`, `buildInstallerProgressHta` |
| `desktop/updater.cjs` | 5-QA发行 | 1808 | ✅ | `snapshot`, `setState`, `readJsonFile`, `writeJsonFile`, `removeFileSafe`, `readBaseline` |

## 自动化验收与构建脚本 (`scripts/`)

| 文件 | 部门 | 行数 | 单测 | 主要导出 / 职责 |
| :--- | :---: | ---: | :---: | :--- |
| `scripts/build-exe.mjs` | 5-QA发行 | 179 | — | Single-command Windows .exe / macOS .dmg / Linux AppImage packager for 《幸福里... |
| `scripts/build-mp-server.mjs` | 5-QA发行 | 42 | — | Bundle pure-TS multiplayer server core (`src/multiplayer/serverCore.ts`) |
| `scripts/fetch-cc0-aaa-assets.mjs` | 5-QA发行 | 1194 | — | `ensureDir`, `md5File`, `isFileValid`, `generateFlashlightProjector`, `checkGodotOutputForErrors`, `verifyImportSidecars` |
| `scripts/generate-app-icons.mjs` | 5-QA发行 | 390 | — | Zero-dependency generator for 《幸福里 404》 1999 retro electric-meter & 404 red... |
| `scripts/generate-code-map.mjs` | 5-QA发行 | 234 | — | Auto-generates `docs/CODEBASE_MAP.md` so any AI agent model can jump straight |
| `scripts/inspect-gpu.mjs` | 5-QA发行 | 122 | — | — |
| `scripts/launch-godot.mjs` | 5-QA发行 | 39 | — | Launches the Godot 4.8 Forward+ client or 3D editor for 《幸福里 404：百鬼夜签》. |
| `scripts/mp-local-demo.mjs` | 5-QA发行 | 223 | — | 本地单人预览联机大沙盘启动脚本（免填云端 Key，仅供本机逛图/双开测试）。 |
| `scripts/mp-server.mjs` | 5-QA发行 | 128 | — | Standalone headless multiplayer dedicated server CLI for 《幸福里 404：百鬼夜签》. |
| `scripts/optimize-pixel-glbs.mjs` | 5-QA发行 | 260 | — | `getTextureBudget`, `findGltfTransformNodeModules`, `snapshotStructure`, `assertSameArray` |
| `scripts/publish-ue5-runtime.mjs` | 5-QA发行 | 368 | — | `parseArgs`, `compareVersions`, `formatMiB`, `hashFileSha256`, `assertZipMagic`, `isSafeRelativePath` |
| `scripts/publish-update.mjs` | 5-QA发行 | 469 | — | `parseArgs`, `readNotes`, `hashFile`, `toUrl`, `deriveReleaseUrl`, `pick` |
| `scripts/run-tests.mjs` | 5-QA发行 | 104 | — | Cross-platform test & quality-gate runner for 《幸福里 404》. |
| `scripts/shot-patrol.mjs` | 5-QA发行 | 111 | — | — |
| `scripts/shot.mjs` | 5-QA发行 | 156 | — | — |
| `scripts/sync-godot-assets.mjs` | 5-QA发行 | 474 | — | Syncs existing 90s Blender GLB models, real OGG audio, and folklore decals |
| `scripts/trace-intro.mjs` | 5-QA发行 | 123 | — | — |
| `scripts/verify-char-chenmo-four-players.mjs` | 5-QA发行 | 1349 | — | `loadGLB`, `loadVariantTexture`, `applyVariantTexture`, `makePixelTextureFilter`, `checkNoNaNAndCollectBones`, `computeSkinnedWorldBox` |
| `scripts/verify-char-chenmo-glb.mjs` | 5-QA发行 | 1244 | — | `parseGlb`, `parseImageDimensions`, `readAccessor`, `mat4Identity`, `mat4FromTRS`, `mat4Mul` |
| `scripts/verify-first-entry.mjs` | 5-QA发行 | 339 | — | — |
| `scripts/verify-fixes.mjs` | 5-QA发行 | 336 | — | — |
| `scripts/verify-flashlight-off.mjs` | 5-QA发行 | 159 | — | — |
| `scripts/verify-floor-loading.mjs` | 5-QA发行 | 313 | — | — |
| `scripts/verify-fp-legs-glb.mjs` | 5-QA发行 | 726 | — | `parseGlb`, `parseImageDimensions`, `readAccessor`, `mat4Identity`, `mat4FromTRS`, `mat4Mul` |
| `scripts/verify-fp-legs.mjs` | 5-QA发行 | 584 | — | `normalizeAngle` |
| `scripts/verify-ghost-hitch.mjs` | 5-QA发行 | 151 | — | — |
| `scripts/verify-ghost-reveal.mjs` | 5-QA发行 | 141 | — | — |
| `scripts/verify-hud-centering.mjs` | 5-QA发行 | 230 | — | — |
| `scripts/verify-intro-pacing.mjs` | 5-QA发行 | 257 | — | — |
| `scripts/verify-intro-prewarm.mjs` | 5-QA发行 | 248 | — | — |
| `scripts/verify-lin-suqiu-glb.mjs` | 5-QA发行 | 182 | — | — |
| `scripts/verify-multiplayer-e2e.mjs` | 5-QA发行 | 1123 | — | `getFreePort`, `httpGetJson`, `readRequestBody`, `startMockOpenAiServer` |
| `scripts/verify-no-rerender.mjs` | 5-QA发行 | 226 | — | — |

## 超大文件分区行号索引（≥ 600 行）

> **省 Token 使用法**：修改以下大文件前，先从本节定位精确行号区间，再用 `read_file` 只读目标区间，切勿整文件通读。

### `src/components/Corridor3DScene.tsx` (6686 行 · 3-3D场景)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L701 | STAGE 1: WEBGL RENDERER & IBL ENVIRONMENT |
| L853 | STAGE 2: PROCEDURAL PBR TEXTURES & GPU UPLOAD |
| L924 | SHARED FLOOR MATERIALS |
| L1005 | DOOR-EDGE WALL MATERIALS (方案 A：与 3D 墙壳同源贴图 + 同主题着色) |
| L1048 | STAGE 3: FLOOR ARCHITECTURE, PROPS & LIGHTING RIG |
| L1073 | DYNAMIC COMPILED FLOOR STATE |
| L1787 | PALE ONRYO FEMALE GHOST + FLOATING DUST |
| L1811 | DARKER NOCTURNAL LIGHTING RIG (4 POOLED LAMPS + 1 ARC = 5 POINTLIGHTS) |
| L1853 | FLOOR-TRANSITION FIRE DOOR SET PIECE |
| L1908 | 1999 HANDHELD FLASHLIGHT + CHEN MO FP ARMS + VOLUMETRIC CONES |
| L1975 | POST-PROCESSING (HARDWARE GPU ONLY) |
| L2400 | CAMERA, MOVEMENT, COLLISION & GHOST STATE |
| L3357 | RENDER LOOP |
| L3839 | 楼层过渡「推开防火门」：tick 自增即开演 |
| L4534 | 死亡突脸演出（约 0.8s）：鬼脸沿视线急推贴脸 + 血红频闪 + FOV 急推 + 镜头痉挛 |
| L4618 | 楼层过渡「推开防火门」：黑场 → 微光显门 → 推门透光 → 迈步穿门 → 门合拢 → 手电亮 |
| L6550 | STAGE 4: FULL GHOST & SCENE SHADER GPU PRE-COMPILATION |
| L6568 | STAGE 5: 6-FRAME GPU WARM-UP GATE & UNVEIL |

### `src/components/CorridorPreview.tsx` (4773 行 · 0-总控)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L898 | 死亡演出（突脸）调度：演出期间仍保持 phase='playing'，播完才 onCardiacArrest |
| L1136 | 所长对讲机 |
| L1257 | Tutorial progression: derive next step from live floor state |
| L1371 | Stomp full-screen warm flash: bright snap then slow fade |
| L1448 | Dynamic battery layer: static floor layout + low-battery emergency respawns |
| L1458 | First-patrol tutorial hint & 3D Waypoint Beacon |
| L2122 | 交互决策：电表签字 / 拒签 / 敲门 / 主交互 E |
| L2825 | 固定步长游戏逻辑（1/20s，由 <Corridor3DScene> 的帧循环驱动） |
| L2943 | 每秒一次：走廊滞留 / 电量消耗 / 暗处累积 / 应急电池补给 |
| L2996 | Low-battery emergency battery replenish (anti-softlock) |
| L3598 | JSX 渲染树：3D 场景、常驻氛围覆盖层、HUD 与各类弹窗 |

### `src/utils/ghostEngine.ts` (2868 行 · 2-核心引擎)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L349 | export function getInitialGhostCooldownForFloor() |
| L355 | export function createInitialGhostState() |
| L396 | 2D LINE-OF-SIGHT SPATIAL INDEX (ZERO-ALLOC HOT PATH) |
| L582 | export function hasLineOfSight2D() |
| L882 | export function computeGhostGazeIntensity() |
| L935 | export function computeFlashlightBeamHit() |
| L988 | export function pickCornerPeekAnchor() |
| L1086 | export function createForcedAheadGhostState() |
| L1146 | export function createWardrobeStalkGhostState() |
| L1217 | GRID BFS PATHFINDING (PURSUING & WARDROBE STALK) |
| L1705 | export function findGhostGridPath() |
| L2363 | export function stepGhostBehavior() |

### `src/scene/corridorTextures.ts` (2719 行 · 3-3D场景)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L96 | export function buildSobelNormalData() |
| L274 | export function createCorridorTextures() |
| L1798 | export function createDynamicPlaqueTexture() |
| L1850 | export function preloadWallPaintFont() |
| L2457 | export function createDirectionalSignTexture() |
| L2576 | export function createFloorStencilTexture() |
| L2688 | export function createExitLightboxTexture() |

### `src/scene/corridorModels.ts` (2382 行 · 3-3D场景)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L137 | export function createMeterBoxGroup() |
| L365 | export function createDoor404Group() |
| L496 | export function createRedShoesGroup() |
| L551 | export function createCorridorLampGroup() |
| L617 | export function createHorrorApparitionGroup() |
| L678 | export function createPaleGhostGroup() |
| L1371 | export function upgradePaleGhostWithGlb() |
| L1898 | export function createBatteryPickupGroup() |
| L2022 | export function createHandheldFlashlightGroup() |
| L2307 | export function createStoryNotePickupGroup() |

### `src/utils/floorFurnitureLayout.ts` (2256 行 · 2-核心引擎)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L169 | Room A: 老周传达室 (duty_office, X[-7.88..-1.72], Z[1.72..7.88]) |
| L207 | Room B: 101 中式堂屋（外厅）(living_room, X[-11.08..-4.92], Z[-4.68..-1.72]) |
| L277 | Room F: 101 里屋卧室 (bedroom, X[-11.08..-4.92], Z[-7.88..-4.92]) |
| L303 | Room C: 102 搬迁杂物间 (storage, X[-14.28..-8.12], Z[1.72..7.88]) |
| L340 | Room E: 物业工具房 (electrical, X[1.72..7.88], Z[-7.88..-1.72]) |
| L381 | Room A: 201 潮湿客厅 (living_room, X[-14.31..-8.09], Z[4.89..11.11]) |
| L439 | Room B: 201 里屋卧室 (bedroom, X[-14.31..-8.09], Z[-1.51..4.71]) |
| L475 | Room C: 203 豆腐坊前堂 (storage, X[-14.31..-8.09], Z[-14.31..-8.09]) |
| L522 | Room D: 203 偷电大灶厨房 (kitchen, X[-7.91..-1.69], Z[-14.31..-8.09]) |
| L558 | Room E: 202 裁缝杂物间 (storage, X[-4.71..1.51], Z[-4.71..1.51]) |
| L605 | Room F: 204 漏水旧书房 (living_room, X[8.09..14.31], Z[-4.71..1.51]) |
| L641 | Room G: 205 废弃公共澡堂 (bathroom, X[4.89..14.31], Z[4.89..11.11]) |
| L667 | Room H: 二楼配电间 (electrical, X[8.09..14.31], Z[-14.31..-8.09]) |
| L693 | Corridor Clutter (roomKey: '') |
| L728 | Room A: 301 暗室卧室 (bedroom, X[-14.31..-8.09], Z[8.09..14.31]) |
| L774 | Room B: 303 断电户套间 (living_room, X[-14.31..-8.09], Z[-14.31..-8.09]) |
| L842 | Room C: 三楼总配电房 (electrical, X[8.09..14.31], Z[-14.31..-8.09]) |
| L877 | Room D: 三楼储煤间 (storage, X[8.09..14.31], Z[8.09..14.31]) |
| L912 | Courtyard Parapet Railings (roomKey: '', 12 × 3.20m segments at y=1.12m) |
| L1050 | Courtyard Corridor Clutter (roomKey: '') |
| L1109 | Room A: 401 烧纸客厅 (living_room, X[-17.51..-11.29], Z[11.29..17.51]) |
| L1166 | Room B: 401 烧纸里屋 (bedroom, X[-11.11..-4.89], Z[11.29..17.51]) |
| L1201 | Room C: 402 堆煤储物间 (storage, X[-17.51..-11.29], Z[1.69..7.91]) |
| L1236 | Room D: 403 断电套间 (living_room, X[11.29..17.51], Z[11.29..17.51]) |
| L1271 | Room E: 弱电井机房 (electrical, X[-4.71..1.51], Z[-17.51..-11.29]) |
| L1295 | Room F: 404 门前观察室 (duty_office, X[11.29..17.51], Z[-17.51..-11.29]) |
| L1330 | Room G: 405 纸扎间 (storage, X[11.29..17.51], Z[-1.51..4.71]) |
| L1365 | 4F Corridor Ritual & Clutter Props (roomKey: '') |
| L1421 | Room A: 501 设灵堂屋 (mourning_hall, X[-4.71..4.71], Z[-4.71..4.71]) |
| L1511 | Room B: 502 守夜偏房 (bedroom, X[-11.11..-4.89], Z[-11.11..-4.89]) |
| L1568 | Room C: 505 戏服储藏室 — 西库 (X[-11.11..-4.89], Z[4.89..7.91]) |
| L1603 | Room C: 505 戏服储藏室 — 东库 (X[4.89..11.11], Z[4.89..7.91]) |
| L1627 | Room D: 消防水泵房 (electrical, X[4.89..11.11], Z[-11.11..-4.89]) |
| L1651 | 5F 环廊 (roomKey: '') |
| L1697 | Room A: 老周留宿间 (duty_office, X[-11.11..-4.89], Z[1.69..4.71]) |
| L1733 | Room B: 601 猫眼暗间 (bedroom, X[4.89..11.11], Z[1.69..4.71]) |
| L1768 | Room C: 603 焦黑起火点 (kitchen, X[-11.11..-4.89], Z[-4.71..-1.69]) |
| L1792 | Room D: 水表控制室 (electrical, X[4.89..11.11], Z[-4.71..-1.69]) |
| L1816 | Room E: 404 室内部 (room_404, X[-4.71..4.71], Z[-14.31..-8.09]) |
| L1873 | 6F 环廊 (roomKey: '') |
| L1917 | Room A: 电梯水箱机房 (rooftop_pump, X[-11.11..-4.89], Z[-4.71..1.51]) |
| L1952 | Room B: 旧物晾晒棚 (storage, X[4.89..11.11], Z[-4.71..1.51]) |
| L1998 | Room C: 天台总配电室 (electrical, X[-11.11..-1.69], Z[-14.31..-8.09]) |
| L2055 | 7F open-sky rainy rooftop (roomKey: '', ground-mounted only) |
| L2139 | export function getFloorFurniturePlacements() |

### `src/scene/interiorProps.ts` (2151 行 · 3-3D场景)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L54 | export function disposeObjectTree() |
| L279 | export function createInteractiveDoorGroup() |
| L488 | export function createWardrobeGroup() |
| L664 | export function createCircuitBreakerGroup() |
| L817 | export function createKeyPickupGroup() |
| L911 | export function createDiegeticSignGroup() |
| L1053 | export function createRoomFurnitureGroup() |
| L1524 | export function createFloor1TenementProps() |
| L1661 | export function createFloor2TenementProps() |
| L1719 | export function createFloor3TenementProps() |
| L1783 | export function createFloor4TenementProps() |
| L1841 | export function createFloorCorridorTenementProps() |
| L1912 | export function createWallMountedFakeDoors() |

### `src/scene/tapeDeskScene.ts` (2147 行 · 3-3D场景)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L729 | export function mountTapeDeskScene() |

### `src/utils/buildingLayouts.ts` (1819 行 · 2-核心引擎)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L280 | export function stairwellLocal() |
| L294 | export function isInsideStairwellBay() |
| L303 | export function isInsideEntranceBay() |
| L381 | Coordinate & Wall-Mounting Helpers |
| L388 | export function cellToWorld() |
| L400 | export function worldToCell() |
| L469 | Compiler Engine |
| L523 | export function compileFloorLayout() |
| L1342 | Per-Floor Runtime Collider & Geometry Cache |
| L1434 | export function detectFloorLocationName() |
| L1462 | export function buildActiveFloorColliders() |
| L1516 | export function compiledDoorGeometry() |
| L1533 | export function stairDoorGeometry() |
| L1550 | export function entranceDoorGeometry() |
| L1568 | export function meterDoorGeometry() |
| L1592 | export function buildMeterDoorColliders() |
| L1613 | export function buildRoomFurnitureColliders() |
| L1658 | export function buildDoorLeafColliders() |
| L1666 | export function clampToCompiledFloor() |
| L1702 | export function findNearestDoor() |
| L1724 | export function findNearestKey() |
| L1752 | export function findNearbyBreaker() |
| L1776 | export function findNearestWardrobe() |
| L1798 | export function findNearestResidentDoorOnFloor() |

### `src/utils/floorBlueprints.ts` (1675 行 · 2-核心引擎)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L132 | 7 DISTINCT FLOOR BLUEPRINTS (1F–7F) |
| L136 | 1F: 1990年代国企家属院一字筒子楼 (5 功能空间 / 6 房间单元含 101 两进套间) |
| L346 | 2F: 13x13 错落多环筒子楼 (8 间可进入实景房 · 201 两进套间 / 203 豆腐坊 / 202 双门裁缝间 / 204 书房 / 205 双门澡堂 / 配电间) |
| L634 | 3F: 四合天井围廊·中空漏雨黑井 (4 rooms) |
| L810 | 4F: 13×13 双环套 S 形迷宫 (7 rooms / 6 电表 / 双钥匙链 / 先副后主双闸) |
| L1138 | 5F: 中轴灵堂 + 左右对称翼环廊 (4 rooms) |
| L1323 | 6F: 8 字错位双环回廊 + 可进入 404 室内部 (5 rooms) |
| L1519 | 7F: 露天错落屋面 + 独立屋面机房群 (3 rooftop rooms) |

### `src/utils/environmentDynamics.ts` (1562 行 · 3-3D场景)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L252 | export function getFloorParticleProfile() |
| L392 | export function generateFloorEnvDetails() |
| L748 | SECOND-ORDER PENDULUM SPRING SOLVER (LAMPS & HANGING CABLES) |
| L750 | export function createPendulumState() |
| L775 | export function applyPendulumShockwave() |
| L808 | export function stepPendulumSprings() |
| L862 | PER-FLOOR INSTANCED PARTICLE PHYSICS ENGINE |
| L864 | export function createFloorParticlePool() |
| L1095 | export function applyParticleShockwave() |
| L1225 | export function stepFloorParticles() |

### `src/utils/interactionFocus.ts` (1290 行 · 2-核心引擎)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L119 | export function isSmallPickupKind() |
| L123 | export function getDefaultHitboxPadding() |
| L128 | export function normalizeInteractionAngle() |
| L139 | export function computeViewRayDirection() |
| L316 | export function rayIntersectBox3() |
| L352 | export function rayIntersectOrientedBox3() |
| L387 | export function buildOrientedDoorBoxFromSegment() |
| L878 | export function isRayOccludedByBlockers() |
| L1091 | export function computeInteractionAim() |
| L1139 | export function rankFocusedInteractions() |
| L1236 | export function pickFocusedInteraction() |
| L1244 | export function isInteractionTargetFocused() |

### `src/components/MultiplayerLobbyModal.tsx` (1112 行 · 4-UI音频)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L130 | 房主创建配置 |
| L153 | 加入房间（支持 URL ?ws=&autojoin=1&autostart=1&name= 快捷预览） |
| L178 | 真实麦克风音量测试条（零振荡器） |

### `src/utils/floorLayout.ts` (1096 行 · 2-核心引擎)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L211 | export function wallToAabb() |
| L286 | export function clampToWalkableFloor() |
| L312 | export function computeRelativeMoveDelta() |
| L880 | export function resolveCircleWallCollision() |
| L971 | export function detectFloorZone() |
| L985 | export function findNearestMeterBox() |
| L1039 | export function computeVoidProximity() |
| L1080 | export function computeDynamicVoidFogDensity() |

### `src/scene/floorDressing.ts` (993 行 · 3-3D场景)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L82 | export function buildDressingColliders() |
| L131 | export function createLaundryLineGroup() |
| L261 | export function createCoalStoveGroup() |
| L357 | export function createWaterVatGroup() |
| L450 | export function createMourningAltarGroup() |
| L568 | export function createDripRig() |
| L679 | export function createWetFootprintTrail() |
| L718 | export function createRooftopWaterTankGroup() |
| L794 | export function createRooftopAntennaGroup() |
| L859 | export function createRainField() |
| L940 | export function buildFloorDressing() |

### `src/multiplayer/spatialVoiceClient.ts` (965 行 · 0-通用)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L99 | export function createInitialVadState() |
| L108 | export function clamp01() |
| L115 | export function clampClipDurationMs() |
| L126 | export function shouldAcceptVadClip() |
| L139 | export function stepVadState() |
| L216 | export function computeRmsLevel() |
| L232 | export function computeSpatialPan() |
| L249 | export function computeSpatialGain() |
| L274 | export function computeSpatialFilterParams() |
| L308 | export function pickSupportedAudioMimeType() |
| L326 | export function downsampleFloat32() |
| L360 | export function encodePcmToWavBytes() |
| L396 | export function concatFloat32Chunks() |
| L408 | export function bytesToBase64() |
| L419 | export function base64ToBytes() |

### `src/scene/floorProps.ts` (892 行 · 3-3D场景)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L9 | export function createResidentDoorGroup() |
| L99 | export function createMailboxBankGroup() |
| L199 | export function createBulletinBoardGroup() |
| L261 | export function createFoyerIronGateGroup() |
| L320 | export function createClutterCratesGroup() |
| L399 | export function createVintageBicycleGroup() |
| L509 | export function createStairwellAssemblyGroup() |
| L521 | export function createWestVoidExtensionGroup() |
| L739 | export function createFloorWallDecalsGroup() |

### `src/utils/tapeDeskEngine.ts` (882 行 · 2-核心引擎)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L225 | export function clampTapeFloor() |
| L233 | export function getTapeMeta() |
| L238 | export function formatTapeCode() |
| L243 | export function isAnimatingStep() |
| L579 | export function createTapeDeskState() |
| L638 | export function isTapeDeskTargetMatch() |
| L654 | export function isTapeDeskTargetAccepted() |
| L665 | export function handleTapeDeskClick() |
| L762 | export function advanceTapeDeskAnimation() |
| L876 | export function triggerPrimaryTapeDeskAction() |

### `src/audio/ambientAudio.ts` (874 行 · 4-UI音频)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L101 | public unlock() |
| L106 | public isUnlocked() |
| L111 | public getSpatialOutputBus() |
| L119 | public registerStopListener() |
| L126 | public setMasterVolume() |
| L136 | public getMasterVolume() |
| L140 | public setMuted() |
| L149 | public isMuted() |
| L153 | public start() |
| L171 | public stop() |
| L185 | public isRunning() |
| L189 | public isTitleBgmActive() |
| L244 | public startTitleBgm() |
| L275 | public stopTitleBgm() |
| L400 | public playFlashlightClick() |
| L405 | public playStomp() |
| L410 | public playPaperFlip() |
| L415 | public playHorrorTrigger() |
| L453 | public playHeartbeatPulse() |
| L481 | public playHallucinationDistortion() |
| L501 | public playBatteryPickup() |
| L506 | public playLowBatteryWarning() |
| L524 | public playBatteryDepleted() |
| L532 | public playRandomizedFootstep() |
| L543 | public playFootstepVariant() |
| L558 | public playGhostWhisper() |
| L563 | public playCardiacFlatline() |
| L568 | public playGhostBeamSnap() |
| L580 | public playGhostBlinkVanish() |
| L591 | public playKnockDoor() |
| L602 | public playCoughBehindDoor() |
| L607 | public playWoodDoorLockedRattle() |
| L612 | public playKnockBackBehindDoor() |
| L625 | public playDoorThudBehindDoor() |
| L630 | public playFootstepsRetreatBehindDoor() |
| L643 | public playRadioCutoffBehindDoor() |
| L648 | public playScratchBehindDoor() |
| L659 | public playDeadboltClickBehindDoor() |
| L664 | public playSignCheck() |
| L669 | public playRuleViolationBuzz() |
| L674 | public playStairAscend() |
| L679 | public playDoorCreak() |
| L692 | public playDoorTransitionBed() |
| L702 | public playFireDoorHinge() |
| L712 | public playDoorTransitionStep() |

### `src/scene/folkloreEnvironmentRig.ts` (857 行 · 3-3D场景)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L73 | PROCEDURAL FOLKLORE CANVAS TEXTURES |
| L283 | FLOOR ENVIRONMENT RIG FACTORY |
| L290 | export function createFloorEnvironmentRig() |

### `src/multiplayer/mpClientStore.ts` (848 行 · 0-通用)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L48 | 连接与房间 |
| L59 | 阶段与相机 |
| L66 | 地图与怨气缩放 |
| L72 | 自身状态 |
| L80 | AOI 实体快照 |
| L88 | 全局人数与进度 |
| L95 | 动态怪谈规则 / 鬼脑指令 / 盗声库 |
| L101 | 转生 / 局终 |
| L105 | 局内短时飘字提示 |
| L113 | 麦克风 |
| L123 | export function quantizeMicLevel() |
| L128 | export function quantizeTenths() |
| L133 | export function createInitialMpClientState() |
| L272 | export function createMpClientStore() |
| L580 | export function mpShallowEqual() |
| L596 | export function mpTupleEqual() |
| L693 | export function collectMpDataset() |
| L712 | export function createMpDatasetMirror() |
| L738 | export function attachMpDatasetMirror() |
| L780 | export function formatRuleKindLabel() |
| L791 | export function filterShareableLanUrls() |
| L810 | export function computeCompassDirection() |
| L826 | export function findNearestUnsealedNode() |

### `src/utils/propProgressionEngine.ts` (847 行 · 2-核心引擎)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L268 | export function computeFloorProgressionStage() |
| L314 | export function isPropOutOfPlayerView() |
| L347 | export function getReactivePropCategory() |
| L351 | export function createReactivePropState() |
| L376 | export function createEmptyReactivePropEvalOutput() |
| L559 | export function stepReactiveProp() |

### `src/utils/ruleEngine.ts` (847 行 · 2-核心引擎)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L155 | export function buildFloorScenario() |
| L284 | export function evaluateMeterJudgment() |
| L387 | export function formatFakeDoorLockedMessage() |
| L477 | export function evaluateDoorKnock() |
| L557 | export function findNearestResidentDoor() |
| L572 | ACTIVE RULE-TABOO STATE MACHINE (RULE 3 & RULE 4) |
| L588 | export function createRuleTaboo() |
| L634 | export function stepRuleTaboo() |
| L775 | export function evaluateEnding() |
| L781 | export function isHiddenEndingSign() |
| L793 | export function evaluateDoorInteract() |
| L826 | export function canAscendFloor() |

### `src/multiplayer/districtMap.ts` (782 行 · 0-通用)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L75 | export function computeRingCountForPlayers() |
| L83 | export function computeMapSizeForRings() |
| L192 | export function buildDistrictMap() |
| L583 | export function findZoneIdAt() |
| L612 | export function resolveCircleObstacles() |
| L737 | export function isSegmentBlockedByWalls() |
| L761 | export function raycastObstacles() |

### `src/scene/staticFloorBatcher.ts` (782 行 · 3-3D场景)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L284 | export function buildBatchedFloorArchitecture() |
| L537 | export function buildBatchedFloorArchitectureAsync() |

### `src/utils/prologueEngine.ts` (774 行 · 2-核心引擎)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L130 | export function loadPrologueCompleted() |
| L140 | export function savePrologueCompleted() |
| L155 | export function shouldAutoStartPrologue() |
| L173 | export function createInitialPrologueState() |
| L204 | export function advancePrologueState() |
| L380 | export function validatePrologueMeterDecision() |
| L409 | export function shouldTriggerPrologueFakeDeath() |
| L426 | export function getPrologueGuidance() |
| L684 | export function projectWorldTargetToViewport() |

### `src/multiplayer/llmGhostBrain.ts` (732 行 · 0-通用)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L164 | export function normalizeBaseUrl() |
| L197 | export function verifyLlmApiConfig() |
| L274 | export function buildGhostBrainSystemPrompt() |
| L310 | export function parseGhostBrainAction() |
| L418 | export function extractActionsFromChatMessage() |

### `src/utils/tapeCorruptIntroEngine.ts` (608 行 · 2-核心引擎)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L123 | export function getActiveTapeIntroCue() |
| L215 | export function createTapeCorruptIntroState() |
| L236 | export function advanceTapeCorruptIntro() |
| L347 | export function computeFloorStandUpPose() |
| L454 | export function computeFloorExitCollapsePose() |
| L548 | export function computeFallingCameraSample() |

### `src/utils/openingCinemaEngine.ts` (606 行 · 2-核心引擎)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L318 | export function loadOpeningCinemaSeen() |
| L329 | export function saveOpeningCinemaSeen() |
| L338 | export function clearOpeningCinemaSeen() |
| L357 | export function shouldAutoPlayOpeningCinema() |
| L379 | export function computeCinemaVideoVolume() |
| L390 | export function evaluateOpeningCinemaPlayback() |
| L475 | export function parseStoryboardTimeline() |

### `src/scene/ghostPresentation.ts` (605 行 · 3-3D场景)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L41 | export function normalizeGhostStepSignals() |
| L68 | export function findStalkTargetWardrobe() |
| L100 | export function computeWardrobeStalkArrivalBlend() |
| L141 | export function computeWardrobeStalkAnchor() |
| L201 | export function computePursuitRedPulse() |
| L262 | export function computeWardrobeStalkCameraRig() |
| L331 | export function createHitShakeState() |
| L344 | export function triggerHitShake() |
| L360 | export function stepHitShake() |
| L461 | export function computeGhostPoseAnimation() |

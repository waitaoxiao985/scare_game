# 代码仓地图与大文件行号索引（CODEBASE MAP）

> 由 `npm run codemap`（`scripts/generate-code-map.mjs`）自动扫描生成。重大结构改动后请重新运行一次以同步精确行号。
> 当前统计：业务源码 **102** 份 · 桌面端脚本 **8** 份 · 自动化脚本 **20** 份 · 自动化测试 **43** 份。

## 入口与总控层 (`src/App.tsx`, `CorridorPreview`)

| 文件 | 部门 | 行数 | 单测 | 主要导出 / 职责 |
| :--- | :---: | ---: | :---: | :--- |
| `src/App.tsx` | 0-总控 | 1023 | — | `App` |
| `src/components/CorridorPreview.tsx` | 0-总控 | 4526 | — | Main gameplay coordinator (Dept 0 — Lead & Integration exclusive). |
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
| `src/utils/buildingLayouts.ts` | 2-核心引擎 | 1690 | ✅ | Grid compiler & dynamic door/furniture collider builder for all 7 floors (D... |
| `src/utils/cameraLookEngine.ts` | 3-3D场景 | 338 | ✅ | `CameraLookConfig`, `CAMERA_LOOK_CONFIG`, `PointerLockFilterState`, `SanitizedLookDelta`, `SanitizedDragResult`, `LookDynamicsOptions` |
| `src/utils/corridorUrlParams.ts` | 2-核心引擎 | 96 | ✅ | Pure URL debug-query parsers and floor clock formatter used by `CorridorPre... |
| `src/utils/coverRenderer.ts` | 3-3D场景 | 145 | ✅ | [0, 8, 2, 10], |
| `src/utils/desktopUpdater.ts` | 2-核心引擎 | 251 | — | 桌面客户端自更新的渲染层适配器与共享状态。 |
| `src/utils/doorGeometry.ts` | 2-核心引擎 | 304 | — | Shared door-leaf geometry. |
| `src/utils/environmentDynamics.ts` | 3-3D场景 | 1373 | ✅ | Pure environment detail placement, damped pendulum physics, and per-floor |
| `src/utils/fixedStep.ts` | 2-核心引擎 | 100 | ✅ | 固定步长累加器（Fixed-Step Accumulator） |
| `src/utils/flashlightDustEngine.ts` | 3-3D场景 | 534 | ✅ | `DUST_PARTICLE_COUNT`, `DustParticleAttributes`, `FlashlightKinematicState`, `FlashlightKinematicInput`, `FlashlightKinematicOutput`, `CorridorDustPointCloud` |
| `src/utils/floorBlueprints.ts` | 2-核心引擎 | 1510 | — | Declarative 11x11 grid blueprints for all 7 floors (1F-7F) of 幸福里 4 号楼. |
| `src/utils/floorFurnitureLayout.ts` | 2-核心引擎 | 722 | ✅ | Pure-TypeScript declarative 1F antique Chinese furniture placements & AABB ... |
| `src/utils/floorLayout.ts` | 2-核心引擎 | 549 | ✅ | `FloorZoneId`, `FloorZoneMeta`, `FLOOR_ZONE_META`, `Aabb2D`, `FloorSlabSpec`, `WallSegmentSpec` |
| `src/utils/floorMap.ts` | 2-核心引擎 | 192 | ✅ | `MapProjection`, `FloorMapBounds`, `computeFloorMapBounds`, `createMapProjection`, `MapWallLine`, `MapMarker` |
| `src/utils/footstepEngine.ts` | 4-UI音频 | 88 | ✅ | `FootstepVariant`, `FootstepVariantSpec`, `FOOTSTEP_VARIANTS`, `FOOTSTEP_CADENCE_RAD`, `pickRandomFootstep`, `computeFootstepPitchScale` |
| `src/utils/gameSettings.ts` | 2-核心引擎 | 327 | ✅ | `GraphicsQuality`, `CrosshairStyle`, `CrosshairColorId`, `HudTextSize`, `HUD_TEXT_SIZES`, `CROSSHAIR_STYLES` |
| `src/utils/gameStore.ts` | 2-核心引擎 | 453 | ✅ | 游戏状态中心（Game Store） |
| `src/utils/ghostEngine.ts` | 2-核心引擎 | 1799 | ✅ | Pure-function AI state machine & grid BFS pathfinder for the Onryo ghost (D... |
| `src/utils/hallucinationEngine.ts` | 2-核心引擎 | 216 | ✅ | `HallucinationEffectId`, `HallucinationGrade`, `HallucinationEffect`, `HALLUCINATION_CONFIG`, `HALLUCINATION_EFFECTS`, `advanceDarknessExposure` |
| `src/utils/heartbeatEngine.ts` | 2-核心引擎 | 288 | ✅ | `HeartbeatTensionLevel`, `HeartbeatInputs`, `HeartbeatState`, `AcuteStressStepInput`, `CardiacOverloadStepResult`, `HEARTBEAT_CONFIG` |
| `src/utils/horrorTriggers.ts` | 2-核心引擎 | 187 | ✅ | `HorrorTriggerType`, `HorrorTriggerEvent`, `HORROR_TRIGGER_EVENTS`, `DEFAULT_TRIGGER_INTERVAL`, `computeNextTriggerDelay`, `pickNextHorrorEvent` |
| `src/utils/hudObjective.ts` | 2-核心引擎 | 162 | ✅ | Pure-function minimalist horror HUD objective & crosshair-prompt generator. |
| `src/utils/interactionFocus.ts` | 2-核心引擎 | 516 | ✅ | Shared crosshair-center 3D interaction focus (single source of truth). |
| `src/utils/introSequenceEngine.ts` | 2-核心引擎 | 335 | ✅ | `BootMilestone`, `CRT_BOOT_MILESTONES`, `CRT_BOOT_MIN_DURATION_MS`, `BootProgressSnapshot`, `evaluateBootProgress`, `IntroAudioCue` |
| `src/utils/noiseTexture.ts` | 3-3D场景 | 46 | — | Boot-time baked grain tile for the darkness-hallucination overlay. |
| `src/utils/playerPoseStore.ts` | 2-核心引擎 | 50 | — | 玩家位姿广播（Player Pose Store） |
| `src/utils/postProcessEngine.ts` | 3-3D场景 | 277 | ✅ | `HorrorPostInput`, `HorrorPostParams`, `clamp01`, `computeHorrorPostParams`, `ANALOG_HORROR_FILM_SHADER`, `createVolumetricBeamMaterial` |
| `src/utils/prologueEngine.ts` | 2-核心引擎 | 678 | ✅ | 老周 6F 失联之夜序章引擎（Prologue Engine） |
| `src/utils/radarMapEngine.ts` | 2-核心引擎 | 212 | ✅ | `RadarConfig`, `RADAR_CONFIG`, `ExploredCell`, `RadarExplorationState`, `RadarTelemetryPayload`, `GhostRadarSignal` |
| `src/utils/ruleEngine.ts` | 2-核心引擎 | 845 | ✅ | `MeterAnomalyMode`, `MASTER_METER_ID`, `TRUE_ENDING_REQUIRED_NOTES`, `MeterUnitDial`, `MeterInspectionManifest`, `FloorRuleScenario` |
| `src/utils/sceneWarmupEngine.ts` | 3-3D场景 | 161 | ✅ | Pure 3D scene pre-warm stage progression and per-floor physical wetness pro... |
| `src/utils/titleMenuNav.ts` | 4-UI音频 | 53 | ✅ | 标题页菜单的键盘焦点流转（纯函数，便于单测）。 |
| `src/utils/tutorialEngine.ts` | 2-核心引擎 | 461 | ✅ | First-patrol step-by-step tutorial engine for《幸福里 404：夜间抄表守则》. |
| `src/utils/walkieTalkieEngine.ts` | 2-核心引擎 | 486 | ✅ | 所长对讲机引擎（Walkie-Talkie Engine） |

## 3D 渲染与场景资产层 (`src/scene/`, `Corridor3DScene`)

| 文件 | 部门 | 行数 | 单测 | 主要导出 / 职责 |
| :--- | :---: | ---: | :---: | :--- |
| `src/components/Corridor3DScene.tsx` | 3-3D场景 | 6001 | — | Core Three.js WebGL2 first-person 3D engine (Dept 3 — 3D Rendering & Scene ... |
| `src/scene/corridorEnvTexture.ts` | 3-3D场景 | 73 | ✅ | Tiny procedural environment map for the corridor's image-based lighting. |
| `src/scene/corridorModels.ts` | 3-3D场景 | 2380 | — | `markNoShadowCast`, `getMeshMaterialName`, `createMeterSparkGroup`, `MeterBoxRig`, `Door404Rig`, `CorridorLampRig` |
| `src/scene/corridorSceneTypes.ts` | 3-3D场景 | 204 | — | Public telemetry payloads, component props, and stateless helpers shared with |
| `src/scene/corridorTextures.ts` | 3-3D场景 | 1902 | — | `ResidentUnitId`, `KoupiDecalKind`, `CorridorDecalTextures`, `CorridorTextureSet`, `createCanvas`, `buildSobelNormalData` |
| `src/scene/fireDoorTransition.ts` | 3-3D场景 | 361 | — | Procedural "push open the fire door" set piece used by the floor-transition |
| `src/scene/floorDressing.ts` | 3-3D场景 | 993 | — | 楼层程序化装饰组（Floor Dressing） |
| `src/scene/floorProps.ts` | 3-3D场景 | 1079 | — | Composite 8-part 1999 Residential Security Iron Door (Units 101..107). |
| `src/scene/floorTheme.ts` | 3-3D场景 | 199 | ✅ | 楼层主题（Floor Theme） |
| `src/scene/floorWetnessShader.ts` | 3-3D场景 | 176 | — | `FloorWetnessUniforms`, `createFloorWetnessUniforms`, `syncFloorWetnessUniforms`, `applyWorldSpaceWetnessShader` |
| `src/scene/folkloreEnvironmentRig.ts` | 3-3D场景 | 857 | — | `LampSyncTarget`, `FloorEnvironmentRig`, `normalizeForMerge`, `createCobwebTexture`, `createJossPaperTexture`, `createSmokePuffTexture` |
| `src/scene/ghostPhysicsEngine.ts` | 3-3D场景 | 331 | ✅ | Lin Suqiu ghost secondary physics & procedural horror pose engine. |
| `src/scene/ghostPresentation.ts` | 3-3D场景 | 605 | ✅ | `ExtendedGhostBehaviorMode`, `GhostImpactKind`, `ExtendedGhostRuntimeState`, `ExtendedGhostStepInput`, `ExtendedGhostStepOutput`, `NormalizedGhostStepSignals` |
| `src/scene/interiorProps.ts` | 3-3D场景 | 1871 | — | `markNoShadowCast`, `getMeshMaterialName`, `disposeObjectTree`, `InteractiveDoorRig`, `hashDoorKey`, `resolveDoorDecalTextures` |
| `src/scene/propBatchUtils.ts` | 3-3D场景 | 182 | ✅ | `normalizeGeometryForBatch`, `MergeStaticSubtreeOptions`, `mergeStaticSubtreeMeshes`, `countSubtreeMeshes` |
| `src/scene/propModelsLoader.ts` | 3-3D场景 | 381 | — | `PropModelTemplates`, `PROP_MODEL_TOTAL_COUNT`, `getFurnitureTemplate`, `isSharedPropGeometry`, `isSharedPropMaterial`, `cloneInstanceStandardMaterial` |
| `src/scene/rooftopSky.ts` | 3-3D场景 | 245 | — | 7F 天台夜空（Rooftop Night Sky） |
| `src/scene/staticFloorBatcher.ts` | 3-3D场景 | 764 | ✅ | `WallShellThemeColors`, `DEFAULT_WALL_SHELL_COLORS`, `FloorBatchMaterials`, `BatchedFloorArchitecture`, `scaleWallBoxUVs`, `scaleFloorPlaneUVs` |
| `src/scene/wallPlasterTextures.ts` | 3-3D场景 | 285 | — | Photographic 1990s peeling plaster ("墙皮") architectural shell & seamless fa... |

## HUD 与弹窗 / 过场 UI 层 (`src/components/`)

| 文件 | 部门 | 行数 | 单测 | 主要导出 / 职责 |
| :--- | :---: | ---: | :---: | :--- |
| `src/components/ArchiveModal.tsx` | 4-UI音频 | 273 | — | `ArchiveModal` |
| `src/components/CircularRadarMinimap.tsx` | 4-UI音频 | 481 | — | `CircularRadarMinimap` |
| `src/components/ClipboardModal.tsx` | 4-UI音频 | 264 | — | Tactile 1999 wooden clipboard holding the live floor patrol register (when ... |
| `src/components/CoverStage.tsx` | 4-UI音频 | 448 | — | `createBayerTileDataUrl`, `CoverStage` |
| `src/components/DesktopClientModal.tsx` | 4-UI音频 | 275 | — | `DesktopClientModal`, `PWAInstallButton`, `OfflineIndicator` |
| `src/components/FloorMinimap.tsx` | 4-UI音频 | 200 | — | `FloorMinimap` |
| `src/components/FloorTransitionOverlay.tsx` | 4-UI音频 | 208 | — | `useSmoothProgress`, `FloorTransitionOverlay` |
| `src/components/MeterInspectModal.tsx` | 4-UI音频 | 357 | — | `MeterInspectModal` |
| `src/components/OpeningIntroOverlay.tsx` | 4-UI音频 | 373 | — | `OpeningIntroOverlay` |
| `src/components/PrologueBriefingOverlay.tsx` | 4-UI音频 | 362 | — | `PrologueBriefingOverlay` |
| `src/components/PrologueClimaxOverlay.tsx` | 4-UI音频 | 309 | — | 序章 · 老周终幕交互演出遮罩 |
| `src/components/SceneWarmupOverlay.tsx` | 4-UI音频 | 201 | — | `SceneWarmupOverlay` |
| `src/components/SettingsModal.tsx` | 4-UI音频 | 844 | — | `SettingsModal` |
| `src/components/StoryNoteModal.tsx` | 4-UI音频 | 100 | — | `StoryNoteModal` |
| `src/components/TitleBootLoader.tsx` | 4-UI音频 | 216 | — | `TitleBootLoader` |
| `src/components/TitleEmblem.tsx` | 4-UI音频 | 376 | — | `TitleEmblem` |
| `src/components/TitleUpdateEntry.tsx` | 4-UI音频 | 86 | — | 标题页底部的更新状态入口： |
| `src/components/UpdateProgressBar.tsx` | 4-UI音频 | 148 | — | `formatSpeed`, `formatEta`, `UpdateProgressBar` |
| `src/components/UpdatePromptModal.tsx` | 4-UI音频 | 403 | — | `UpdatePromptModal` |
| `src/components/UpdateSettingsSection.tsx` | 4-UI音频 | 300 | — | `UpdateSettingsSection` |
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
| `src/components/hud/index.ts` | 4-UI音频 | 42 | — | HUD 组件桶（barrel） |

## 音频合成层 (`src/audio/`)

| 文件 | 部门 | 行数 | 单测 | 主要导出 / 职责 |
| :--- | :---: | ---: | :---: | :--- |
| `src/audio/ambientAudio.ts` | 4-UI音频 | 2093 | — | `ambientAudio` |

## Electron 桌面端与自动更新 (`desktop/`)

| 文件 | 部门 | 行数 | 单测 | 主要导出 / 职责 |
| :--- | :---: | ---: | :---: | :--- |
| `desktop/displayMode.cjs` | 5-QA发行 | 120 | ✅ | `displayModeFile`, `forceFullscreenMarkerFile`, `lastRunVersionFile`, `readDisplayModePreference`, `writeDisplayModePreference`, `readLastRunVersion` |
| `desktop/electron-builder.config.cjs` | 5-QA发行 | 35 | — | — |
| `desktop/main.cjs` | 5-QA发行 | 243 | — | `persistDisplayMode`, `broadcastFullscreenState`, `applyFullscreen`, `resolveAssetPath`, `createGameWindow` |
| `desktop/preload.cjs` | 5-QA发行 | 61 | — | — |
| `desktop/updateDiff.cjs` | 5-QA发行 | 522 | ✅ | `decodeBlockmapBuffer`, `parseBlockmapJson`, `buildBlockIndex`, `mergeSegments`, `planDifferentialUpdate`, `isAbortError` |
| `desktop/updateManifest.cjs` | 5-QA发行 | 226 | ✅ | `normalizeVersion`, `parseVersionTuple`, `compareVersions`, `isNewer`, `requiresMandatoryUpdate`, `safeFileName` |
| `desktop/updateSwapScript.cjs` | 5-QA发行 | 805 | ✅ | `escapePowerShell`, `buildSwapScript`, `buildInstallerUpgradeScript`, `buildInstallerWshScript`, `buildInstallerCmdScript`, `buildInstallerProgressHta` |
| `desktop/updater.cjs` | 5-QA发行 | 1808 | ✅ | `snapshot`, `setState`, `readJsonFile`, `writeJsonFile`, `removeFileSafe`, `readBaseline` |

## 自动化验收与构建脚本 (`scripts/`)

| 文件 | 部门 | 行数 | 单测 | 主要导出 / 职责 |
| :--- | :---: | ---: | :---: | :--- |
| `scripts/build-exe.mjs` | 5-QA发行 | 93 | — | Single-command Windows .exe / macOS .dmg / Linux AppImage packager for 《幸福里... |
| `scripts/generate-app-icons.mjs` | 5-QA发行 | 390 | — | Zero-dependency generator for 《幸福里 404》 1999 retro electric-meter & 404 red... |
| `scripts/generate-code-map.mjs` | 5-QA发行 | 234 | — | Auto-generates `docs/CODEBASE_MAP.md` so any AI agent model can jump straight |
| `scripts/inspect-gpu.mjs` | 5-QA发行 | 122 | — | — |
| `scripts/publish-update.mjs` | 5-QA发行 | 469 | — | `parseArgs`, `readNotes`, `hashFile`, `toUrl`, `deriveReleaseUrl`, `pick` |
| `scripts/run-tests.mjs` | 5-QA发行 | 102 | — | Cross-platform test & quality-gate runner for 《幸福里 404》. |
| `scripts/shot-patrol.mjs` | 5-QA发行 | 111 | — | — |
| `scripts/shot.mjs` | 5-QA发行 | 156 | — | — |
| `scripts/trace-intro.mjs` | 5-QA发行 | 123 | — | — |
| `scripts/verify-first-entry.mjs` | 5-QA发行 | 339 | — | — |
| `scripts/verify-fixes.mjs` | 5-QA发行 | 336 | — | — |
| `scripts/verify-flashlight-off.mjs` | 5-QA发行 | 159 | — | — |
| `scripts/verify-floor-loading.mjs` | 5-QA发行 | 313 | — | — |
| `scripts/verify-ghost-hitch.mjs` | 5-QA发行 | 151 | — | — |
| `scripts/verify-ghost-reveal.mjs` | 5-QA发行 | 141 | — | — |
| `scripts/verify-hud-centering.mjs` | 5-QA发行 | 230 | — | — |
| `scripts/verify-intro-pacing.mjs` | 5-QA发行 | 257 | — | — |
| `scripts/verify-intro-prewarm.mjs` | 5-QA发行 | 248 | — | — |
| `scripts/verify-lin-suqiu-glb.mjs` | 5-QA发行 | 182 | — | — |
| `scripts/verify-no-rerender.mjs` | 5-QA发行 | 226 | — | — |

## 超大文件分区行号索引（≥ 600 行）

> **省 Token 使用法**：修改以下大文件前，先从本节定位精确行号区间，再用 `read_file` 只读目标区间，切勿整文件通读。

### `src/components/Corridor3DScene.tsx` (6001 行 · 3-3D场景)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L619 | STAGE 1: WEBGL RENDERER & IBL ENVIRONMENT |
| L770 | STAGE 2: PROCEDURAL PBR TEXTURES & GPU UPLOAD |
| L840 | SHARED FLOOR MATERIALS |
| L939 | STAGE 3: FLOOR ARCHITECTURE, PROPS & LIGHTING RIG |
| L964 | DYNAMIC COMPILED FLOOR STATE |
| L1549 | PALE ONRYO FEMALE GHOST + FLOATING DUST |
| L1572 | DARKER NOCTURNAL LIGHTING RIG (4 POOLED LAMPS + 1 ARC = 5 POINTLIGHTS) |
| L1614 | FLOOR-TRANSITION FIRE DOOR SET PIECE |
| L1669 | 1999 HANDHELD FLASHLIGHT + VOLUMETRIC CONES |
| L1717 | POST-PROCESSING (HARDWARE GPU ONLY) |
| L2116 | CAMERA, MOVEMENT, COLLISION & GHOST STATE |
| L2955 | RENDER LOOP |
| L3358 | 楼层过渡「推开防火门」：tick 自增即开演 |
| L3433 | 常闭式防火门：E 推开 / 自动回弹 / 邻近上报（演出期间由脚本驱动） |
| L4160 | 死亡突脸演出（约 0.8s）：鬼脸沿视线急推贴脸 + 血红频闪 + FOV 急推 + 镜头痉挛 |
| L4244 | 楼层过渡「推开防火门」：黑场 → 微光显门 → 推门透光 → 迈步穿门 → 门合拢 → 手电亮 |
| L5892 | STAGE 4: FULL GHOST & SCENE SHADER GPU PRE-COMPILATION |
| L5908 | STAGE 5: PAINT REAL FIRST PLAYER FRAME & UNVEIL |

### `src/components/CorridorPreview.tsx` (4526 行 · 0-总控)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L868 | 死亡演出（突脸）调度：演出期间仍保持 phase='playing'，播完才 onCardiacArrest |
| L1081 | 所长对讲机 |
| L1202 | Tutorial progression: derive next step from live floor state |
| L1319 | Stomp full-screen warm flash: bright snap then slow fade |
| L1396 | Dynamic battery layer: static floor layout + low-battery emergency respawns |
| L1406 | First-patrol tutorial hint & 3D Waypoint Beacon |
| L2039 | 交互决策：电表签字 / 拒签 / 敲门 / 主交互 E |
| L2650 | 固定步长游戏逻辑（1/20s，由 <Corridor3DScene> 的帧循环驱动） |
| L2768 | 每秒一次：走廊滞留 / 电量消耗 / 暗处累积 / 应急电池补给 |
| L2819 | Low-battery emergency battery replenish (anti-softlock) |
| L3417 | JSX 渲染树：3D 场景、常驻氛围覆盖层、HUD 与各类弹窗 |

### `src/scene/corridorModels.ts` (2380 行 · 3-3D场景)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L137 | export function createMeterBoxGroup() |
| L365 | export function createDoor404Group() |
| L496 | export function createRedShoesGroup() |
| L551 | export function createCorridorLampGroup() |
| L617 | export function createHorrorApparitionGroup() |
| L678 | export function createPaleGhostGroup() |
| L1371 | export function upgradePaleGhostWithGlb() |
| L1896 | export function createBatteryPickupGroup() |
| L2020 | export function createHandheldFlashlightGroup() |
| L2305 | export function createStoryNotePickupGroup() |

### `src/audio/ambientAudio.ts` (2093 行 · 4-UI音频)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L61 | public unlock() |
| L65 | public setMasterVolume() |
| L75 | public getMasterVolume() |
| L79 | public setMuted() |
| L88 | public isMuted() |
| L92 | public start() |
| L127 | public stop() |
| L147 | public isRunning() |
| L151 | public playFlashlightClick() |
| L169 | public playStomp() |
| L187 | public playPaperFlip() |
| L213 | public playHorrorTrigger() |
| L323 | public playHeartbeatPulse() |
| L395 | public playHallucinationDistortion() |
| L422 | public playBatteryPickup() |
| L462 | public playLowBatteryWarning() |
| L509 | public playBatteryDepleted() |
| L532 | public playRandomizedFootstep() |
| L545 | public playFootstepVariant() |
| L658 | public playGhostWhisper() |
| L730 | public playCardiacFlatline() |
| L769 | public playGhostBeamSnap() |
| L800 | public playGhostBlinkVanish() |
| L869 | public playKnockDoor() |
| L892 | public playCoughBehindDoor() |
| L921 | public playWoodDoorLockedRattle() |
| L949 | public playKnockBackBehindDoor() |
| L976 | public playDoorThudBehindDoor() |
| L1006 | public playFootstepsRetreatBehindDoor() |
| L1036 | public playRadioCutoffBehindDoor() |
| L1066 | public playScratchBehindDoor() |
| L1095 | public playDeadboltClickBehindDoor() |
| L1117 | public playSignCheck() |
| L1138 | public playRuleViolationBuzz() |
| L1162 | public playStairAscend() |
| L1185 | public playDoorCreak() |
| L1237 | public playDoorTransitionBed() |
| L1313 | public playFireDoorHinge() |
| L1360 | public playDoorTransitionStep() |
| L1383 | public playDoorLatchClunk() |
| L1420 | public playLockedDoorRattle() |
| L1443 | public playKeyPickup() |
| L1466 | public playUnlockPadlock() |
| L1487 | public playBreakerThrow() |
| L1526 | public playWardrobeToggle() |

### `src/scene/corridorTextures.ts` (1902 行 · 3-3D场景)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L96 | export function buildSobelNormalData() |
| L262 | export function createCorridorTextures() |
| L1777 | export function createDynamicPlaqueTexture() |
| L1807 | export function createDirectionalSignTexture() |
| L1841 | export function createFloorStencilTexture() |
| L1874 | export function createExitLightboxTexture() |

### `src/scene/interiorProps.ts` (1871 行 · 3-3D场景)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L53 | export function disposeObjectTree() |
| L213 | export function createInteractiveDoorGroup() |
| L417 | export function createWardrobeGroup() |
| L593 | export function createCircuitBreakerGroup() |
| L746 | export function createKeyPickupGroup() |
| L840 | export function createDiegeticSignGroup() |
| L973 | export function createRoomFurnitureGroup() |
| L1432 | export function createFloor1TenementProps() |
| L1569 | export function createFloor2TenementProps() |
| L1627 | export function createWallMountedFakeDoors() |

### `src/utils/ghostEngine.ts` (1799 行 · 2-核心引擎)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L350 | export function getInitialGhostCooldownForFloor() |
| L356 | export function createInitialGhostState() |
| L432 | export function hasLineOfSight2D() |
| L471 | export function computeGhostGazeIntensity() |
| L524 | export function computeFlashlightBeamHit() |
| L572 | export function pickCornerPeekAnchor() |
| L642 | export function createForcedAheadGhostState() |
| L698 | GRID BFS PATHFINDING (PURSUING & WARDROBE STALK) |
| L745 | export function findGhostGridPath() |
| L1354 | export function stepGhostBehavior() |

### `src/utils/buildingLayouts.ts` (1690 行 · 2-核心引擎)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L250 | export function stairwellLocal() |
| L264 | export function isInsideStairwellBay() |
| L330 | Coordinate & Wall-Mounting Helpers |
| L332 | export function cellToWorld() |
| L344 | export function worldToCell() |
| L413 | Compiler Engine |
| L463 | export function compileFloorLayout() |
| L1382 | export function detectFloorLocationName() |
| L1406 | export function buildActiveFloorColliders() |
| L1451 | export function compiledDoorGeometry() |
| L1468 | export function stairDoorGeometry() |
| L1485 | export function entranceDoorGeometry() |
| L1503 | export function meterDoorGeometry() |
| L1524 | export function buildMeterDoorColliders() |
| L1536 | export function buildRoomFurnitureColliders() |
| L1570 | export function buildDoorLeafColliders() |
| L1578 | export function clampToCompiledFloor() |
| L1608 | export function findNearestDoor() |
| L1626 | export function findNearestKey() |
| L1646 | export function findNearbyBreaker() |
| L1657 | export function findNearestWardrobe() |
| L1675 | export function findNearestResidentDoorOnFloor() |

### `src/utils/floorBlueprints.ts` (1510 行 · 2-核心引擎)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L113 | 7 DISTINCT FLOOR BLUEPRINTS (1F–7F) |
| L117 | 1F: 1990年代国企家属院一字筒子楼 (5 功能空间 / 6 房间单元含 101 两进套间) |
| L328 | 2F: 13x13 错落多环筒子楼 (8 间可进入实景房 · 201 两进套间 / 203 豆腐坊 / 202 双门裁缝间 / 204 书房 / 205 双门澡堂 / 配电间) |
| L617 | 3F: 四合天井围廊·中空漏雨黑井 (4 rooms) |
| L794 | 4F: S 形双折多盲角迷宫 (4 rooms) |
| L971 | 5F: 中轴灵堂 + 左右对称翼环廊 (4 rooms) |
| L1157 | 6F: 8 字错位双环回廊 + 可进入 404 室内部 (5 rooms) |
| L1354 | 7F: 露天错落屋面 + 独立屋面机房群 (3 rooftop rooms) |

### `src/utils/environmentDynamics.ts` (1373 行 · 3-3D场景)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L252 | export function getFloorParticleProfile() |
| L360 | export function generateFloorEnvDetails() |
| L674 | SECOND-ORDER PENDULUM SPRING SOLVER (LAMPS & HANGING CABLES) |
| L676 | export function createPendulumState() |
| L701 | export function applyPendulumShockwave() |
| L731 | export function stepPendulumSprings() |
| L768 | PER-FLOOR INSTANCED PARTICLE PHYSICS ENGINE |
| L770 | export function createFloorParticlePool() |
| L1001 | export function applyParticleShockwave() |
| L1121 | export function stepFloorParticles() |

### `src/scene/floorProps.ts` (1079 行 · 3-3D场景)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L9 | export function createResidentDoorGroup() |
| L99 | export function createMailboxBankGroup() |
| L199 | export function createBulletinBoardGroup() |
| L261 | export function createFoyerIronGateGroup() |
| L320 | export function createClutterCratesGroup() |
| L399 | export function createVintageBicycleGroup() |
| L510 | export function createStairwellAssemblyGroup() |
| L707 | export function createWestVoidExtensionGroup() |
| L926 | export function createFloorWallDecalsGroup() |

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

### `src/scene/folkloreEnvironmentRig.ts` (857 行 · 3-3D场景)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L73 | PROCEDURAL FOLKLORE CANVAS TEXTURES |
| L283 | FLOOR ENVIRONMENT RIG FACTORY |
| L290 | export function createFloorEnvironmentRig() |

### `src/utils/ruleEngine.ts` (845 行 · 2-核心引擎)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L155 | export function buildFloorScenario() |
| L282 | export function evaluateMeterJudgment() |
| L385 | export function formatFakeDoorLockedMessage() |
| L475 | export function evaluateDoorKnock() |
| L555 | export function findNearestResidentDoor() |
| L570 | ACTIVE RULE-TABOO STATE MACHINE (RULE 3 & RULE 4) |
| L586 | export function createRuleTaboo() |
| L632 | export function stepRuleTaboo() |
| L773 | export function evaluateEnding() |
| L779 | export function isHiddenEndingSign() |
| L791 | export function evaluateDoorInteract() |
| L824 | export function canAscendFloor() |

### `src/scene/staticFloorBatcher.ts` (764 行 · 3-3D场景)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L278 | export function buildBatchedFloorArchitecture() |
| L525 | export function buildBatchedFloorArchitectureAsync() |

### `src/utils/floorFurnitureLayout.ts` (722 行 · 2-核心引擎)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L104 | Room A: 老周传达室 (duty_office, X[-7.88..-1.72], Z[1.72..7.88]) |
| L142 | Room B: 101 中式堂屋（外厅）(living_room, X[-11.08..-4.92], Z[-4.68..-1.72]) |
| L212 | Room F: 101 里屋卧室 (bedroom, X[-11.08..-4.92], Z[-7.88..-4.92]) |
| L238 | Room C: 102 搬迁杂物间 (storage, X[-14.28..-8.12], Z[1.72..7.88]) |
| L275 | Room E: 物业工具房 (electrical, X[1.72..7.88], Z[-7.88..-1.72]) |
| L316 | Room A: 201 潮湿客厅 (living_room, X[-14.31..-8.09], Z[4.89..11.11]) |
| L374 | Room B: 201 里屋卧室 (bedroom, X[-14.31..-8.09], Z[-1.51..4.71]) |
| L410 | Room C: 203 豆腐坊前堂 (storage, X[-14.31..-8.09], Z[-14.31..-8.09]) |
| L457 | Room D: 203 偷电大灶厨房 (kitchen, X[-7.91..-1.69], Z[-14.31..-8.09]) |
| L493 | Room E: 202 裁缝杂物间 (storage, X[-4.71..1.51], Z[-4.71..1.51]) |
| L540 | Room F: 204 漏水旧书房 (living_room, X[8.09..14.31], Z[-4.71..1.51]) |
| L576 | Room G: 205 废弃公共澡堂 (bathroom, X[4.89..14.31], Z[4.89..11.11]) |
| L602 | Room H: 二楼配电间 (electrical, X[8.09..14.31], Z[-14.31..-8.09]) |
| L628 | Corridor Clutter (roomKey: '') |
| L658 | export function getFloorFurniturePlacements() |
| L677 | export function computeFurniturePlacementAabb() |
| L705 | export function buildFloorFurnitureColliders() |
| L719 | export function buildFloor1FurnitureColliders() |

### `src/utils/prologueEngine.ts` (678 行 · 2-核心引擎)

| 起始行 | 分区 / 关键函数 |
| ---: | :--- |
| L122 | export function loadPrologueCompleted() |
| L132 | export function savePrologueCompleted() |
| L147 | export function shouldAutoStartPrologue() |
| L165 | export function createInitialPrologueState() |
| L190 | export function advancePrologueState() |
| L292 | export function validatePrologueMeterDecision() |
| L321 | export function shouldTriggerPrologueFakeDeath() |
| L338 | export function getPrologueGuidance() |
| L588 | export function projectWorldTargetToViewport() |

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

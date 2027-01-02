# 代码仓地图与大文件行号索引（CODEBASE MAP）

> 由 `npm run codemap`（`scripts/generate-code-map.mjs`）自动扫描生成。重大结构改动后请重新运行以同步精确行号。
> 当前统计：启动器前端 **23** 份 · Electron 桌面端 **12** 份 · 根仓脚本 **6** 份 · UE 5.9 脚本/配置 **63** 份 · 自动化测试 **7** 份。

## 1. 启动器前端与下载着陆页 (`src/`)

| 文件 | 行数 | 测试 | 主要导出 / 职责 |
| :--- | ---: | :---: | :--- |
| `src/App.tsx` | 692 | — | Desktop lifecycle: confirm healthy boot with Electron rollback guard before auto-launch. |
| `src/components/official/hooks/useCinemaAudio.ts` | 238 | — | `SiteSfxId`, `CinemaAudioHandle`, `useCinemaAudio` |
| `src/components/official/hooks/useCinemaMotion.ts` | 230 | — | `CinemaMotionHandle`, `useCinemaMotion` |
| `src/components/official/OfficialWebsite.tsx` | 419 | — | 00:05 (5 min) -> 05:55 (355 min) = 350 minutes = 21000 seconds |
| `src/components/official/sections/ActDarkroomGallery.tsx` | 217 | — | `ActDarkroomGallery` |
| `src/components/official/sections/ActDownloadFinale.tsx` | 180 | — | `ActDownloadFinale` |
| `src/components/official/sections/ActHeroStage.tsx` | 305 | — | `ActHeroStage` |
| `src/components/official/sections/ActPatrolRules.tsx` | 435 | — | `ActPatrolRules` |
| `src/components/official/sections/ActStub044.tsx` | 550 | — | `ActStub044` |
| `src/components/official/sections/ActTapeVault.tsx` | 410 | — | `ActTapeVault` |
| `src/components/official/sections/OpeningCurtain.tsx` | 142 | — | `OpeningCurtain` |
| `src/components/official/webgl/cinemaShaders.ts` | 452 | — | 《幸福里 404：夜间抄表守则》官方电影级舞台 GLSL 着色器集合 |
| `src/components/official/webgl/CinemaStageCanvas.tsx` | 1185 | — | `CinemaStageProps`, `CinemaStageCanvas` |
| `src/components/official/widgets/PatrolGadgets.tsx` | 474 | — | `PatrolGadgets` |
| `src/components/UpdateProgressBar.tsx` | 159 | — | `UpdateProgressBar` |
| `src/components/UpdatePromptModal.tsx` | 403 | — | `UpdatePromptModal` |
| `src/data/officialSiteData.ts` | 881 | — | 《幸福里 404：夜间抄表守则》官方公网媒体资产与世界观档案数据模块 |
| `src/index.css` | 597 | — | — |
| `src/main.tsx` | 6 | — | — |
| `src/utils/desktopUe5Bridge.ts` | 357 | ✅ | 桌面客户端虚幻 5.9 次世代版运行时的渲染层类型契约与纯函数辅助工具。 |
| `src/utils/desktopUpdater.ts` | 255 | — | 桌面客户端自更新的渲染层适配器与共享状态。 |
| `src/utils/launcherEnv.ts` | 41 | — | `DesktopGameBridge`, `APP_VERSION`, `REPO_RELEASES_URL`, `LATEST_SETUP_DOWNLOAD_URL`, `LATEST_PORTABLE_ZIP_URL` |
| `src/vite-env.d.ts` | 3 | — | Vite define 注入的构建期常量（见 vite.config.ts）。 |

## 2. Electron 桌面端与自动更新 (`desktop/`)

| 文件 | 行数 | 测试 | 主要导出 / 职责 |
| :--- | ---: | :---: | :--- |
| `desktop/displayMode.cjs` | 120 | ✅ | 首次运行、升级后的首次运行、或安装器标记：都强制全屏一次。 |
| `desktop/electron-builder.config.cjs` | 46 | — | electron-builder 配置入口。 |
| `desktop/installer.nsh` | 17 | — | — |
| `desktop/main.cjs` | 242 | — | Minimalist UE 5.9 launcher window: avoid pinning the discrete GPU VRAM (e.g. RTX 4060 8G |
| `desktop/package.json` | 74 | — | — |
| `desktop/preload.cjs` | 84 | — | 自更新：主进程负责联网与替换 exe，渲染层只做展示与点击 |
| `desktop/ue5Runtime.cjs` | 1805 | ✅ | 《幸福里 404》UE 5.9 独立客户端运行时管理与热更新桥接层。 |
| `desktop/update-config.json` | 9 | — | — |
| `desktop/updateDiff.cjs` | 522 | ✅ | 差量更新（blockmap 差分下载）核心。 |
| `desktop/updateManifest.cjs` | 226 | ✅ | 更新清单的纯函数解析层 —— 不依赖 Electron / fs，方便 node --test 直接跑。 |
| `desktop/updater.cjs` | 1808 | ✅ | 《幸福里 404》桌面客户端自更新器。 |
| `desktop/updateSwapScript.cjs` | 805 | ✅ | 生成“退出后替换 exe 并重启”的 PowerShell 脚本。 |

## 3. 根仓构建 / 发布 / 测试脚本 (`scripts/`)

| 文件 | 行数 | 测试 | 主要导出 / 职责 |
| :--- | ---: | :---: | :--- |
| `scripts/build-exe.mjs` | 181 | — | Single-command Windows .exe / macOS .dmg / Linux AppImage packager for 《幸福里 404》. |
| `scripts/generate-app-icons.mjs` | 390 | — | Zero-dependency generator for 《幸福里 404》 1999 retro electric-meter & 404 red-lamp |
| `scripts/generate-code-map.mjs` | 256 | — | Auto-generates docs/CODEBASE_MAP.md for 《幸福里 404：夜间抄表守则》 |
| `scripts/publish-ue5-runtime.mjs` | 368 | — | 校验并原子发布 UE 5.9 Windows Shipping 运行时（zip + ue5-runtime.json）到 GitHub Release。 |
| `scripts/publish-update.mjs` | 469 | — | 生成客户端更新清单（双轨）： |
| `scripts/run-tests.mjs` | 103 | — | Cross-platform test & quality-gate runner for 《幸福里 404》. |

## 4. UE 5.9 工程入口与配置 (`ue5-demo/`)

| 文件 | 行数 | 测试 | 主要导出 / 职责 |
| :--- | ---: | :---: | :--- |
| `ue5-demo/package_ue5_shipping.ps1` | 656 | — | Xingfuli 404 (1999) - UE 5.9 Windows Shipping Packager, Zip Archiver & Manifest Generato |
| `ue5-demo/run_build_demo.ps1` | 678 | — | Xingfuli 404 (1999) - UE5 Lumen + Nanite P.T.-Style 1F Corridor Demo |
| `ue5-demo/Xingfuli404Demo.uproject` | 28 | — | — |
| `ue5-demo/Config/DefaultEditor.ini` | 18 | — | — |
| `ue5-demo/Config/DefaultEngine.ini` | 234 | — | — |
| `ue5-demo/Config/DefaultGame.ini` | 78 | — | — |
| `ue5-demo/Config/DefaultGameUserSettings.ini` | 12 | — | — |
| `ue5-demo/Config/DefaultInput.ini` | 55 | — | — |

## 5. UE 5.9 无头构建与关卡管线 (`ue5-demo/scripts/`)

| 文件 | 行数 | 测试 | 主要导出 / 职责 |
| :--- | ---: | :---: | :--- |
| `ue5-demo/scripts/audio_mix_director.py` | 924 | — | 《幸福里 404：夜间抄表守则》UE 5.9 Spatial Audio, SoundClass, SoundMix & Attenuation Director |
| `ue5-demo/scripts/blender_1f_props.py` | 961 | — | `load_blender_1f_props_manifest`, `get_door_leaf_spec`, `get_wardrobe_spec`, `get_window_real_spec`, `get_walkie_talkie_spec` |
| `ue5-demo/scripts/build_1f_mechanics.py` | 9216 | — | Xingfuli 404 (1999) - UE 5.9 Full Original 1F Gameplay Mechanics & 540p Retro Pass. |
| `ue5-demo/scripts/build_1f_original_level.py` | 5817 | — | Xingfuli 404 (1999) — UE 5.9 Data-Driven 1F Architectural & World Builder. |
| `ue5-demo/scripts/build_6f_prologue_level.py` | 2335 | — | Xingfuli 404 (1999) — UE 5.9 Data-Driven 6F Prologue / Tutorial Architectural & World Bu |
| `ue5-demo/scripts/build_case02.py` | 134 | — | UE python command, restricted to the independent 02 map, its three BPs and printed matte |
| `ue5-demo/scripts/build_game_framework.py` | 3306 | — | Xingfuli 404 (1999) - UE 5.9 Core Game Framework Module. |
| `ue5-demo/scripts/build_lin_suqiu_anims.py` | 2914 | — | `parse_args`, `smoothstep`, `bump_pulse`, `twitch_envelope`, `vec_norm` |
| `ue5-demo/scripts/build_pt_corridor_kit.py` | 3369 | — | `hash3`, `smooth_noise_3d`, `seam_weight_1d`, `ensure_bmesh_uv_layer`, `apply_metric_box_uv` |
| `ue5-demo/scripts/build_pt_demo.py` | 10961 | — | Xingfuli 404 (1999) - UE5 Lumen + Nanite P.T.-Style 1F Corridor Auto-Assembler. |
| `ue5-demo/scripts/build_tape_desk.py` | 2838 | — | Xingfuli 404 (1999) - Opening Cinema and Act IV darkroom tape selection and playback. |
| `ue5-demo/scripts/build_transition.py` | 512 | — | Load patrol dependencies at the desk or in L_Loading. Keep the same HUD until the camera |
| `ue5-demo/scripts/case02_data.py` | 67 | — | Archive 02. Geometry in the original floor's metres, UE positions in centimetres. |
| `ue5-demo/scripts/case02_play.py` | 326 | — | Generate independent case state, camera interaction, paper trail and HUD for L_2F_BeanMi |
| `ue5-demo/scripts/case02_print.py` | 179 | — | Print shop for the 1999 duplicate voucher, equipment plate and wall signs. |
| `ue5-demo/scripts/case02_scene.py` | 417 | — | Build the second floor in its own map. Only shell geometry and non-interactive trim use  |
| `ue5-demo/scripts/corridor_flicker_director.py` | 1347 | — | 1F-only physical ceiling-light double-flicker & true-random event system wired into BP_T |
| `ue5-demo/scripts/export_blender_doors_meters.py` | 1530 | — | `extract_doors`, `extract_meterbox`, `render_verification_sheet`, `main` |
| `ue5-demo/scripts/export_blender_wardrobe.py` | 777 | — | `export` |
| `ue5-demo/scripts/export_blender_windows_walkie.py` | 1339 | — | `load_font`, `load_mono`, `build_window_real`, `build_walkie_talkie`, `main` |
| `ue5-demo/scripts/extract_90s_furniture.py` | 419 | — | Headless Blender 4.5.17 extractor for purchased 1999 Chinese nostalgic furniture packs |
| `ue5-demo/scripts/fetch-ue5-pbr-assets.mjs` | 1182 | — | 《幸福里 404》 UE5 Lumen + Nanite 1999 筒子楼走廊试拍 Demo |
| `ue5-demo/scripts/flow_nodes.py` | 53 | — | — |
| `ue5-demo/scripts/hm_inspection.py` | 311 | — | Camera-relative examination for the existing patrol pawn, with the licensed HM key. |
| `ue5-demo/scripts/hm_player_rig.py` | 1530 | — | HorrorMechanics True First-Person Full-Body + Handheld Flashlight Rig Module |
| `ue5-demo/scripts/hud_1f_textures.py` | 329 | — | Canvas graphics for check-in, meter inspection, radio calls and night patrol. |
| `ue5-demo/scripts/hud_paper.py` | 199 | — | On-screen forms and ledger pages. All story text comes from the floor data. |
| `ue5-demo/scripts/import_colab_bundle.ps1` | 597 | — | Xingfuli 404 (1999) - Google Colab Asset Drop Bundle Importer & Validator for UE 5.9. |
| `ue5-demo/scripts/inspection_art.py` | 84 | — | Artwork for both faces of physical objects and the minimal inspection controls. |
| `ue5-demo/scripts/loading_textures.py` | 95 | — | Transition, tape desk and in-film prompt graphics. Keep timing and input in UE. |
| `ue5-demo/scripts/menu_poster.py` | 195 | — | Offline UE 5.9 assembly of the animated key art behind the existing main menu. |
| `ue5-demo/scripts/menu_textures.py` | 147 | — | Title, pause and archive textures for the 1999 night shift. Invoked by build_game_framew |
| `ue5-demo/scripts/millennium_assets.py` | 697 | — | UE 5.9 Millennium Dream (《千禧梦》) Purchased Assets Importer & 1F Dressing Module |
| `ue5-demo/scripts/patrol_arrival.py` | 132 | — | Player-camera validation behind the opaque loading HUD, generated as runtime Blueprint n |
| `ue5-demo/scripts/patrol_dressing.py` | 178 | — | 1999 set dressing for 1F, 2F, and 6F. Coordinates are UE centimetres. |
| `ue5-demo/scripts/patrol_hud.py` | 355 | — | Build the contextual patrol overlay in BP_PTHorrorHUD. Does not mutate the pawn. |
| `ue5-demo/scripts/patrol_night.py` | 371 | — | UE editor art pass for the three playable tapes. Can refresh existing maps in place. |
| `ue5-demo/scripts/patrol_surfaces.py` | 389 | — | Bake repeatable building materials and neighbourhood print from scratch for the patrol m |
| `ue5-demo/scripts/prepare_1f_characters.py` | 1726 | — | `parse_args`, `reset_scene_metric`, `set_mesh_smooth_and_clean_normals`, `eval_mesh_to_static_copy`, `blender_to_ue5_point_cm` |
| `ue5-demo/scripts/prepare_1f_clutter_assets.py` | 2937 | — | `generate_all_prop_textures`, `generate_all_chinese_decals`, `main` |
| `ue5-demo/scripts/prepare_lin_suqiu_skeletal.py` | 2147 | — | `parse_args`, `reset_scene_metric`, `smoothstep`, `ensure_hair_extracted`, `save_blender_image_png` |
| `ue5-demo/scripts/render_intro_cutscene.py` | 904 | — | `run_unreal_capture`, `generate_kaiti_overlays`, `compose_startup_movie`, `mix_cinema_audio`, `compose_cinema_and_boot_mp4` |
| `ue5-demo/scripts/runtime_quality.py` | 79 | — | Runtime graphics overrides, ordered from low-spec battery saving to native Lumen. |
| `ue5-demo/scripts/spooky_events.py` | 1216 | — | Xingfuli 404 (1999) - Modular Non-Lethal Spooky Atmospheric Micro-Event Director. |
| `ue5-demo/scripts/tape_playback.py` | 235 | — | Real-time 3D darkroom TapeDesk geometry contract, 3D cursor raycast, and non-clipping in |
| `ue5-demo/scripts/transition_engine.py` | 57 | — | One tick is not one unit. Units are completed loads, world, streaming and verified rende |
| `ue5-demo/scripts/ui_layout.py` | 35 | — | 720p layout shared by desktop PNG generation and the headless UE blueprint builder. |
| `ue5-demo/scripts/ui_press.py` | 196 | — | Shared drawing tools for the UE canvas overlays. Coordinates are 720p reference pixels. |
| `ue5-demo/scripts/ui_theme.py` | 563 | — | 《幸福里 404》UE 5.9 · 全楷体 & 《千禧梦》电影级梦核 UI 视觉主题库（Pillow 贴图助手） |
| `ue5-demo/scripts/verify_case02.py` | 179 | — | UE 5.9 functional check for Archive 02. Travel by BugItGo, all state transitions by play |
| `ue5-demo/scripts/verify_menu_poster.py` | 177 | — | Standalone UE cursor and motion check. Run against an isolated project with --copy. |
| `ue5-demo/scripts/verify_patrol_look.py` | 88 | — | Reproducible first-person game shots. Quarantine saves, keep normal HUD and quality. |
| `ue5-demo/scripts/verify_purchased_packs.py` | 137 | — | Headless UE 5.9 verification & catalog probe for newly integrated purchased packs: |
| `ue5-demo/scripts/verify_tape_flow.py` | 199 | — | UE 5.9 end-to-end input test. Run against a COPY of the project, with fresh isolated sav |
| `ue5-demo/scripts/verify_ui_textures.py` | 243 | — | Windows offline smoke check. Run python ue5-demo/scripts/verify_ui_textures.py. |

## 6. 自动化测试清单 (`src/**/*.test.ts`, `desktop/*.test|smoke.cjs`)

| 文件 | 行数 | 测试 | 主要导出 / 职责 |
| :--- | ---: | :---: | :--- |
| `src/utils/desktopUe5Bridge.test.ts` | 298 | — | Happy path: ready + autoLaunchUe5 + not yet attempted |
| `desktop/displayMode.test.cjs` | 144 | — | — |
| `desktop/ue5Runtime.test.cjs` | 941 | — | --------------------------------------------------------------------------- |
| `desktop/updateDiff.test.cjs` | 240 | — | updateDiff 单测：不依赖 Electron，纯 Node 合成 old/new 安装包 + 本地 Range HTTP 服务。 |
| `desktop/updateManifest.test.cjs` | 156 | — | — |
| `desktop/updater.smoke.cjs` | 447 | — | 更新器状态机冒烟测试（不依赖真实 Electron / 安装程序）： |
| `desktop/updateSwapScript.smoke.cjs` | 514 | — | 手动冒烟测试自替换 / 安装升级脚本（不依赖 Electron）： |

## 7. 超大文件函数行号索引（≥ 800 行）

### `desktop/ue5Runtime.cjs`（1805 行）

- `L54` loadElectron()
- `L66` readJsonSafe()
- `L74` writeJsonSafe()
- `L84` removePathSafe()
- `L93` isFileSafe()
- `L105` normalizeSafeAssetName()
- `L119` normalizeSafeRelPath()
- `L142` resolveContainedPath()
- `L155` deriveUe5FeedUrl()
- `L187` loadUe5FeedUrl()
- `L226` validateUe5Manifest()
- `L325` parseUe5Manifest()
- `L330` ue5PreferencesFile()
- `L337` readUe5Preferences()
- `L348` writeUe5Preferences()
- `L361` inspectUserDataRuntime()
- `L392` inspectStaticRuntimeDir()
- `L471` resolveInstalledRuntime()
- `L514` computeRuntimeStatus()
- `L592` buildUe5LaunchArgs()
- `L602` computeFileSha256()
- `L615` verifyDownloadedArchive()
- `L649` runSpawnPromise()
- `L683` resolveWindowsBinary()
- `L692` extractZipArchive()
- `L759` swapDirectoryAtomic()
- `L784` parseContentRangeStart()
- `L792` formatGiBOrMiB()
- `L802` checkFreeDiskSpace()
- `L831` resolveUe5LogsDir()
- `L850` describeNetworkError()
- `L864` createUe5RuntimeController()
- `L1717` initUe5Runtime()
- `L1768` disposeUe5Runtime()

### `desktop/updater.cjs`（1808 行）

- `L97` snapshot()
- `L101` setState()
- `L109` readJsonFile()
- `L117` writeJsonFile()
- `L128` removeFileSafe()
- `L136` readBaseline()
- `L156` readDifferentialBaseline()
- `L171` saveBaseline()
- `L188` readBootGuard()
- `L215` writeBootGuard()
- `L219` clearBootGuard()
- `L227` readSkipVersions()
- `L233` addSkipVersion()
- `L247` pruneSkipVersionsBelow()
- `L258` isSkippedVersion()
- `L262` loadConfig()
- `L291` describeError()
- `L299` withCacheBuster()
- `L311` updatesDir()
- `L321` clearUpdatesCache()
- `L343` parseApplyResult()
- `L355` rememberApplyFailure()
- `L381` writeApplyIntent()
- `L394` finishSuccessfulUpdate()
- `L474` finalizeRollbackSuccess()
- `L530` failApplyOutcome()
- `L582` recoverApplyOutcome()
- `L656` handleBootGuardOnLaunch()
- `L682` showRollbackPrompt()
- `L709` markBootHealthy()
- `L737` deriveReleasePage()
- `L749` currentReleaseUrl()
- `L755` fetchJson()
- `L765` checkUpdate()
- `L890` combineAbortSignals()
- `L900` fetchBlockmapForAsset()
- `L927` storeBlockmap()
- `L938` hashFile()
- `L949` findReusableInstaller()
- `L964` fetchToFile()
- `L1016` cancelledDownloadState()
- `L1030` startDownload()
- `L1298` downloadUpdate()
- `L1308` cancelledRollbackState()
- `L1324` startRollbackDownload()
- _…其余 12 个函数请按文件名检索_

### `desktop/updateSwapScript.cjs`（805 行）

- `L8` escapePowerShell()
- `L16` buildSwapScript()
- `L72` buildInstallerUpgradeScript()
- `L217` buildInstallerWshScript()
- `L461` buildInstallerCmdScript()
- `L506` buildInstallerProgressHta()

### `ue5-demo/scripts/audio_mix_director.py`（924 行）

- `L285` def import_mastered_audio_library()
- `L406` def build_mix_hierarchy()
- `L642` def apply_wave_streaming_policy()
- `L687` def apply_routing_to_sound_waves()
- `L743` def run_audio_mix_pass()
- `L800` def spawn_1f_ambient_audio()
- `L822` def spawn_6f_ambient_audio()
- `L851` def spawn_tapedesk_ambient_audio()
- `L868` def spawn_loading_ambient_audio()
- `L889` def silence_actor_audio_components()
- `L905` def configure_flicker_lamp_audio()

### `ue5-demo/scripts/blender_1f_props.py`（961 行）

- `L108` def load_blender_1f_props_manifest()
- `L128` def get_door_leaf_spec()
- `L162` def get_wardrobe_spec()
- `L181` def get_window_real_spec()
- `L201` def get_walkie_talkie_spec()
- `L222` def get_meter_box_spec()
- `L249` def compute_resident_door_placement()
- `L539` def ensure_blender_1f_props_assets()
- `L661` def create_translucent_dirty_rain_glass_mi()
- `L700` def apply_blender_door_to_bp_components()
- `L734` def apply_blender_meterbox_to_bp_components()
- `L803` def spawn_blender_resident_door()
- `L885` def run_self_test()

### `ue5-demo/scripts/build_1f_mechanics.py`（9216 行）

- `L83` def import_1f_full_audio()
- `L136` def build_retro540p_postprocess_assets()
- `L360` def attach_retro540p_to_ppv()
- `L381` def generate_and_import_1f_full_hud_textures()
- `L8624` def build_1f_mechanics_blueprints()
- `L8870` def spawn_1f_mechanics_actors()

### `ue5-demo/scripts/build_1f_original_level.py`（5817 行）

- `L226` def three_to_ue()
- `L236` def ue_to_three()
- `L241` def three_rot_y_to_ue_normal()
- `L247` def three_rot_y_to_ue_yaw()
- `L252` def three_yaw_to_ue_yaw()
- `L989` def generate_1f_sign_pngs()
- `L1558` def load_original_1f_data()
- `L1950` def ensure_1f_sign_assets()
- `L2986` def add_prop_pawn_blocker()
- `L3093` def spawn_exterior_courtyard_backdrop()
- `L3155` def build_real_exterior_window()
- `L3406` def populate_1f_original_world()
- `L5332` def simulate_1f_static_batch_plan()
- `L5574` def run_offline_self_test()

### `ue5-demo/scripts/build_6f_prologue_level.py`（2335 行）

- `L337` def generate_6f_sign_pngs()
- `L391` def ensure_6f_sign_assets()
- `L852` def load_original_6f_data()
- `L1181` def populate_6f_prologue_world()
- `L2142` def run_offline_self_test()

### `ue5-demo/scripts/build_game_framework.py`（3306 行）

- `L193` def wire_goto_loading()
- `L353` def import_framework_audio()
- `L406` def generate_and_import_menu_hud_textures()
- `L506` def build_save_and_game_instance()
- `L1470` def add_settings_hud_texture_vars()
- `L1511` def build_pt_game_controller()
- `L2165` def wire_ingame_hud_fps_and_pause()
- `L2292` def build_main_menu_blueprints()
- `L3194` def build_main_menu_level()

### `ue5-demo/scripts/build_lin_suqiu_anims.py`（2914 行）

- `L78` def parse_args()
- `L94` def smoothstep()
- `L99` def bump_pulse()
- `L107` def twitch_envelope()
- `L118` def vec_norm()
- `L123` def rot_axis_angle()
- `L129` def swing_between()
- `L137` def frame_from_y_and_hint()
- `L154` def align_bone_to_dir_with_pole()
- `L315` def extract_cmu_loop_samples()
- `L483` def extract_embedded_glb_actions()
- `L665` def load_lin_rig_scene()
- `L1040` def calibrate_locomotion_feet()
- `L1272` def pose_onryo_arms()
- `L1382` def bake_secondary_physics()
- `L1743` def scaled_quat_delta()
- `L1753` def compose_locomotion_clip()
- `L1931` def build_idle_twitch_clip()
- `L2010` def build_wardrobe_sniff_clip()
- `L2090` def bake_frames_to_action()
- `L2229` def convert_rig_and_actions_to_cm()
- `L2285` def export_anim_only_fbx()
- `L2413` def render_qa_contact_sheet()
- `L2579` def main()

### `ue5-demo/scripts/build_pt_corridor_kit.py`（3369 行）

- `L95` def hash3()
- `L100` def smooth_noise_3d()
- `L108` def seam_weight_1d()
- `L117` def ensure_bmesh_uv_layer()
- `L124` def apply_metric_box_uv()
- `L151` def apply_auto_sharp_smoothing()
- `L164` def finalize_bmesh_to_object()
- `L194` def add_beveled_box()
- `L226` def add_profile_extrusion_x()
- `L259` def add_cylinder_segment()
- `L282` def add_tube_along_points()
- `L327` def add_pipe_clamp()
- `L344` def add_porcelain_cleat()
- `L355` def add_distressed_wall_panel_with_spalling()
- `L529` def add_wall_baseboard_dado_cornice_conduits()
- `L620` def build_sm_wall_bay_main()
- `L682` def build_sm_wall_bay_doorway()
- `L833` def build_sm_wall_bay_window()
- `L1106` def add_electric_meter_dd28()
- `L1127` def build_sm_wall_bay_alcove_meter()
- `L1309` def build_sm_floor_bay_terrazzo()
- `L1407` def build_sm_ceiling_bay_beam()
- `L1565` def build_sm_door_1999_security()
- `L1704` def add_torus_chain_link()
- `L1717` def add_wrinkled_paper_seal()
- `L1758` def build_sm_door_unit_gate_sealed()
- `L1912` def build_sm_corridor_corner_pillar()
- `L2059` def build_sm_exterior_building_facade()
- `L2188` def load_asset_manifest()
- `L2195` def resolve_texture_path()
- `L2207` def discover_pbr_sets()
- `L2282` def load_image_cached()
- `L2297` def build_dx_corrected_normal_node()
- `L2323` def build_pbr_materials()
- `L2608` def export_ue5_fbx_and_manifest()
- `L2742` def get_corridor_layout_spec()
- `L2831` def add_dark_room_backing_boxes()
- `L2864` def add_wall_leak_decals()
- `L2944` def add_exterior_atmosphere_props()
- `L2987` def assemble_lookdev_scene()
- `L3141` def configure_cycles_rtx4060()
- `L3200` def render_lookdev_shots()
- `L3303` def parse_cli_args()
- `L3317` def main()

### `ue5-demo/scripts/build_pt_demo.py`（10961 行）

- `L299` def log_info()
- `L307` def log_warn()
- `L315` def log_err()
- `L323` def safe_set_prop()
- `L340` def safe_get_prop()
- `L349` def get_subsystem()
- `L366` def get_asset_api()
- `L374` def asset_exists()
- `L381` def asset_load()
- `L405` def asset_delete()
- `L412` def asset_save_loaded()
- `L430` def asset_save_directory()
- `L448` def asset_list()
- `L464` def is_interchange_fbx_enabled()
- `L479` def make_rgb_color()
- `L489` def compute_look_at_rotator()
- `L503` def resolve_raw_path()
- `L513` def load_manifests()
- `L525` def load_clutter_manifest()
- `L533` def load_characters_manifest()
- `L541` def validate_manifests_offline()
- `L897` def ensure_project_master_usage_flags()
- `L974` def ensure_dir()
- `L981` def run_import_task()
- `L1055` def configure_imported_texture()
- `L1154` def import_all_textures_and_media()
- `L1254` def import_round4_flowmusic_audio()
- `L1353` def build_fbx_import_options()
- `L1380` def build_fbx_skeletal_import_options()
- `L1415` def build_fbx_anim_import_options()
- `L1449` def build_interchange_skeletal_pipeline()
- `L1703` def import_fbx_via_interchange()
- `L1781` def enable_nanite_and_collision()
- `L1838` def import_all_meshes()
- `L1906` def get_or_create_asset()
- `L1917` def create_scalar_param()
- `L1927` def create_vector_param()
- `L1943` def create_tex_param()
- `L1963` def build_master_arch_material()
- `L2196` def build_master_paper_subsurface_material()
- `L2279` def build_master_skin_sss_material()
- `L2402` def build_master_ghost_hair_material()
- `L2507` def build_master_paper_card_material()
- `L2556` def build_master_enamel_card_material()
- `L2638` def build_master_flicker_light_function()
- _…其余 39 个函数请按文件名检索_

### `ue5-demo/scripts/build_tape_desk.py`（2838 行）

- `L51` def configure_tape_desk_camera()
- `L130` def import_tape_desk_audio()
- `L377` def generate_and_import_tape_desk_textures()
- `L435` def build_media_assets()
- `L685` def build_tape_desk_materials()
- `L1069` def build_tape_desk_blueprints()
- `L1971` def build_transport()
- `L2510` def build_opening_cinema_level()
- `L2522` def build_tape_desk_level()
- `L2822` def build_tape_desk_all()

### `ue5-demo/scripts/corridor_flicker_director.py`（1347 行）

- `L114` def add_ceiling_flicker_vars()
- `L180` def wire_begin_play_resolve_lights()
- `L232` def wire_ceiling_flicker()
- `L1292` def optimize_flicker_lamp_actor()

### `ue5-demo/scripts/export_blender_doors_meters.py`（1530 行）

- `L420` def extract_doors()
- `L897` def extract_meterbox()
- `L1241` def render_verification_sheet()
- `L1447` def main()

### `ue5-demo/scripts/export_blender_windows_walkie.py`（1339 行）

- `L203` def load_font()
- `L217` def load_mono()
- `L655` def build_window_real()
- `L846` def build_walkie_talkie()
- `L1269` def main()

### `ue5-demo/scripts/fetch-ue5-pbr-assets.mjs`（1182 行）

_（无顶层公开函数锚点）_

### `ue5-demo/scripts/hm_player_rig.py`（1530 行）

- `L1175` def attach_hm_body_and_flashlight()
- `L1417` def setup_hm_capture_rig()

### `ue5-demo/scripts/prepare_1f_characters.py`（1726 行）

- `L58` def parse_args()
- `L68` def reset_scene_metric()
- `L75` def set_mesh_smooth_and_clean_normals()
- `L82` def eval_mesh_to_static_copy()
- `L110` def blender_to_ue5_point_cm()
- `L119` def blender_to_ue5_dir()
- `L126` def compute_ue5_bounds_cm()
- `L145` def export_ue5_fbx()
- `L174` def save_blender_image_png()
- `L182` def wire_blender_preview_material()
- `L280` def fbm_2d()
- `L299` def height_to_normal_dx()
- `L319` def convert_gl_normal_to_dx()
- `L335` def save_rgb()
- `L339` def save_l()
- `L498` def run_pillow_texture_pipeline()
- `L517` def extract_all_raw_textures()
- `L563` def build_fp_viewmodel()
- `L803` def build_ghost_lin_suqiu()
- `L1283` def build_character_materials_catalog()
- `L1468` def make_slot_map()
- `L1491` def render_fbx_verification_previews()
- `L1639` def main()

### `ue5-demo/scripts/prepare_1f_clutter_assets.py`（2937 行）

- `L240` def generate_all_prop_textures()
- `L1075` def generate_all_chinese_decals()
- `L2916` def main()

### `ue5-demo/scripts/prepare_lin_suqiu_skeletal.py`（2147 行）

- `L108` def parse_args()
- `L116` def reset_scene_metric()
- `L123` def smoothstep()
- `L128` def ensure_hair_extracted()
- `L154` def save_blender_image_png()
- `L161` def extract_lin_source_textures()
- `L201` def fbm_2d()
- `L219` def height_to_normal_dx()
- `L233` def save_rgb()
- `L238` def save_l()
- `L243` def write_dual_mat_maps()
- `L327` def build_hair_tile()
- `L461` def run_pillow_texture_generation()
- `L479` def wire_ghost_preview_material()
- `L560` def repair_base_body_topology_and_weights()
- `L918` def build_and_attach_makehuman_hair()
- `L1251` def bake_rig_and_mesh_to_ue5_space()
- `L1437` def export_skeletal_fbx()
- `L1577` def export_static_posed_copy()
- `L1689` def render_qa_verification_sheets()
- `L1984` def main()

### `ue5-demo/scripts/render_intro_cutscene.py`（904 行）

- `L171` def run_unreal_capture()
- `L493` def generate_kaiti_overlays()
- `L639` def compose_startup_movie()
- `L679` def mix_cinema_audio()
- `L765` def compose_cinema_and_boot_mp4()
- `L879` def main()

### `ue5-demo/scripts/spooky_events.py`（1216 行）

- `L215` def ensure_spooky_materials()
- `L255` def build_spooky_director_bp()
- `L1185` def spawn_spooky_director()

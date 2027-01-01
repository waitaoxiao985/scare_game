# 《幸福里 404：夜间抄表守则》系统架构说明

> 本文档面向所有人类开发者与 AI Agent，说明当前 **UE 5.9 唯一官方版 + Electron 极简启动器** 的模块职责与运行链路。
> 全仓文件清单与超大文件函数行号索引请查阅 [CODEBASE_MAP.md](./CODEBASE_MAP.md)（由 `npm run codemap` 自动维护）。

---

## 1. 整体架构与边界

项目已收敛为双层清晰职责：
1. **游戏主体（`ue5-demo/`）**：Unreal Engine 5.9 纯蓝图 + Python 无头装配管线（免 Visual Studio，Zen/DDC 锁定 `E:\UE_DDC` 护 C 盘），承载全部《千禧梦》中式梦核写实 3D 渲染、剧情、音频与关卡逻辑。
2. **桌面启动器与公网下载页（`src/` + `desktop/`）**：React 19 + Vite 8 + Tailwind CSS v4 + Electron 35.7.5，仅负责公网 Windows 安装包下载引导、UE 5.9 独立运行包的清单检测/断点下载/SHA-256 校验/原子部署/启动回切，以及启动器自身的 `.blockmap` 差量自更新与启动异常回滚。

```mermaid
flowchart TD
  Pages["GitHub Pages 公网下载页\nsrc/App.tsx (isDesktop=false)"] -->|"下载 Xingfuli404-Setup-latest.exe"| Setup["Windows NSIS 安装程序\ndesktop/ + electron-builder"]
  Setup --> Electron["Electron 桌面启动器\ndesktop/main.cjs + preload.cjs"]
  Electron --> LauncherUI["千禧梦楷体启动界面\nsrc/App.tsx + UpdatePromptModal"]
  Electron --> Updater["启动器差量自更新\ndesktop/updater.cjs + updateDiff.cjs\nlatest.json + .blockmap + 回滚守护"]
  Electron --> Runtime["UE 5.9 运行包管理器\ndesktop/ue5Runtime.cjs\nue5-runtime.json + Range 续传 + SHA-256 + 原子替换"]
  Runtime -->|"spawn Xingfuli404Demo.exe\n退出后恢复启动器"| UE5["UE 5.9 Win64 Shipping 客户端\nue5-demo/ (Lumen + Nanite)"]
```

---

## 2. UE 5.9 游戏主体管线（`ue5-demo/`）

### 2.1 七图主流程与存档状态
默认启动链由 `ue5-demo/Config/DefaultEngine.ini` 与 `DefaultGame.ini` 驱动：

```mermaid
flowchart LR
  Boot["boot_rain_1999.mp4\n原生 MoviePlayer 启动雨景"] --> Cinema["L_OpeningCinema\n26s 实机入场电影 + 后台加载条"]
  Cinema --> Menu["L_MainMenu\n雨夜动态海报主菜单"]
  Menu -->|"开始巡楼"| Desk["L_TapeDesk\nBlender 第四幕选带桌"]
  Menu -->|"00 号带 / T 自动选择"| Desk
  Desk -->|"自行入机，CRT 播放"| TapeLoad["选带桌内显示加载条\n加载 12 项依赖"]
  TapeLoad -->|"00"| F6["L_6F_Prologue\n6F 老周失联序章 (404 开放)"]
  TapeLoad -->|"01"| F1["L_1F_PTDemo\n1F 六室全机制实景巡楼"]
  TapeLoad -->|"02"| F2["L_2F_BeanMill\n2F 豆腐坊调查"]
  F2 --> Ready
  F2 -->|"交班，不改一楼存档"| Desk
  Menu -->|"继续巡楼"| Loading["L_Loading\n同一套进度条与加载逻辑"]
  Loading --> F1
  F6 --> Ready["完成关卡流送，检查图形管线与出生视角\n进度条显示 100% 后开放操作"]
  F1 --> Ready
```

- 主菜单 `L_MainMenu` 只装配镜头、音轨、动态海报和原菜单框架。`menu_poster.py` 把 [底图](../art-source/menu_poster/rain_1999.png) 及 `menu_poster.ush` 编入随地图引用的 UE 材质。输入由 PC_MainMenu 管理，BP_MenuPoster 只读取鼠标位置和当前页，将平滑后的参数传给材质。HUD 最后绘制，保持文字和点击区域稳定。项目在 `DefaultInput.ini` 中移除了引擎默认 F2 调试绑定，避免关闭后处理。详见 [交互与验收](UE5_UI.md#主菜单)。
- **单一真相源（编辑器构建期）**：`ue5-demo/Data/story_floors.json` 存放全楼拓扑、守则、老周 6 页台账笔记、对讲机脚本与三结局文案；`ue5-demo/SourceAudio/` 存放 52 条真实 Flow Music / CC0 音轨（严禁手写合成音频）。
- **无头构建管线**：`ue5-demo/run_build_demo.ps1` 驱动 `ue5-demo/scripts/build_pt_demo.py` 及子模块（`build_1f_original_level.py`、`build_1f_mechanics.py`、`build_case02.py`、`build_6f_prologue_level.py`、`build_game_framework.py`、`build_tape_desk.py`、`build_transition.py`、`hm_player_rig.py`、`millennium_assets.py`、`corridor_flicker_director.py`、`ui_theme.py` 等），默认 `-Mode incremental` + `-NullRHI` 零显卡负载构建，并将 `UE-LocalDataCachePath` 锁定到 `E:\UE_DDC`。
- **三大已接入外购资产（均在 `.gitignore` 保护的 `ue5-demo/Content/` 内）**：
  - `/Game/HorrorMechanics/`：全身第一人称骨骼 `SK_PlayerCharacterH` 与手电 `SM_Flashlight` 等核心蓝图/资产。
  - `/Game/Meshes/Props_90s_CN/`：Blender 无头提取的 7 套 1999 贴图完整中式怀旧家具 Nanite FBX。
  - `/Game/PalmetroCity/AdditionalContent/FutureCity/VOL4_Trash/Meshes/LP/`：1F/6F 实景低面杂物。

### 2.2 Win64 Shipping 独立打包与 2 GB 红线
`ue5-demo/package_ue5_shipping.ps1` 与 `ue5-demo/Config/DefaultGame.ini` 共同保障免引擎独立运行包体积严格低于 **2000 MiB**（GitHub Release 单文件 2 GiB 上限）：
- **显式七图 Cook（严禁 `-allmaps`）**：`BuildCookRun` 仅传入 `-map=L_OpeningCinema+L_MainMenu+L_TapeDesk+L_Loading+L_1F_PTDemo+L_6F_Prologue+L_2F_BeanMill`，并在 `DefaultGame.ini` 通过 `bCookAll=False` 与 `+DirectoriesToNeverCook` 屏蔽 `PalmetroCity/Maps`、`HorrorMechanics/{Demo,Maps,Tutorials}` 等无关演示地图（避免误把 2.9+ GiB 第三方素材全量打进包内）。
- **NonUFS 影片校验**：`DefaultGame.ini` 声明 `+DirectoriesToAlwaysStageAsNonUFS=(Path="Movies")`，脚本在 Cook 前与 Stage 后双重核对 `boot_rain_1999.mp4` 与 `opening_cinema_1999.mp4`。
- **产物与清单**：默认输出 `E:\UE_Builds\Xingfuli404-UE5-Win64-<version>.zip`（裁剪 `.pdb`、硬门槛 `< 2000 MiB`）及精确 SHA-256 清单 `E:\UE_Builds\ue5-runtime.json`，由 `scripts/publish-ue5-runtime.mjs` 原子上传至 `latest` Release。

---

## 3. Electron 桌面启动器与自动更新（`src/` + `desktop/`）

详细更新机制见 [docs/update-system.md](./update-system.md)。

| 模块 | 职责 |
| :--- | :--- |
| `desktop/main.cjs` | 自定义 `app://` 协议离线托管 `desktop/app/`、单实例锁、`displayMode.cjs` 首启全屏策略、不强占独显显存以把 RTX 4060 8 GB 留给 UE5 |
| `desktop/preload.cjs` | 通过 `contextBridge` 安全暴露 `window.desktopGame`（全屏、退出、`updater`、`ue5` 全套 IPC，含 `openLogs`） |
| `desktop/ue5Runtime.cjs` | 本地安装探测优先级（`userData` ≥ `bundled` → `bundled` → 开发态 `XFL_UE5_LOCAL_DIR`）、`ue5-runtime.json` 校验、磁盘空间预检、已校验 `.zip` 缓存复用、HTTP `Range` 断点续传 + 30s 断流超时 + 镜像回退 + 自动重试、SHA-256 校验、防路径穿越原子解压替换、UE5 进程启动/异常退出码诊断与日志目录打开 |
| `desktop/updater.cjs` + `updateDiff.cjs` + `updateManifest.cjs` + `updateSwapScript.cjs` | 启动器 NSIS `.blockmap` 差量下载、SHA-256 校验、静默覆盖安装重启、失败回拉与连续启动异常自动回滚守护 |
| `src/App.tsx` + `src/utils/desktopUe5Bridge.ts` + `src/utils/desktopUpdater.ts` | 《千禧梦》楷体单页启动器（桌面态）与纯 Windows 安装包下载页（公网 GitHub Pages），已安装玩家在任何检查报错下始终保留「进入幸福里 404」入口 |
| `src/components/UpdatePromptModal.tsx` + `UpdateProgressBar.tsx` | 与启动器视觉统一的启动器更新弹窗与后台下载浮条 |

---

## 4. 启动器调试与环境变量一览

- **渲染层 URL 参数**：
  - `?noue5auto=1`：本次启动抑制「自动直进 UE5 游戏」（即使已勾选 `autoLaunchUe5`）。
- **Electron 环境变量**：
  - `ELECTRON_START_URL`：指向本地 `http://localhost:3000` 进行热重载联调。
  - `XFL_UE5_LOCAL_DIR`：指定本地免打包 UE5 Shipping 目录（覆盖自动探测）。
  - `XFL_UE5_FEED_URL`：覆盖默认 `ue5-runtime.json` 清单地址。
  - `XFL_UE5_DISABLE_AUTO_CHECK=1`：禁用开机 4.5s 自动检测 UE5 运行包更新。
  - `XINGFULI_UPDATE_DISABLE=1` / `XINGFULI_UPDATE_DEV=1` / `XINGFULI_UPDATE_FEED`：调试启动器自更新器。

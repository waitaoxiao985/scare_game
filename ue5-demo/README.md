# 《幸福里 404》UE5 Lumen + Nanite 1F 走廊画质试拍 Demo

> **零手工拖拽 · 免装 Visual Studio C++ · 支持 UE 5.3 ~ 5.9+ · 自动 E 盘 DDC 护盘 · RTX 4060 8GB 深度调优**  
> 本目录已提前备齐 100% 实测校验通过的 **2K/4K 照片扫描 PBR 资产 + 10 套 95,914 面高精 Nanite 走廊模块 + 48kHz 真实 WAV 音频 + UE5 工程骨架与全自动 Python 装配脚本**。本机装完 **UE 5.9**（或任意 UE 5.3+）后运行一条 PowerShell 命令即可自动生成完整可玩《P.T.》级 1999 筒子楼走廊关卡 `/Game/Maps/L_1F_PTDemo`。

---

## 1. 目录结构与已备齐资产统计

- `Xingfuli404Demo.uproject`：纯蓝图 + `PythonScriptPlugin` / `EditorScriptingUtilities` / `EnhancedInput` / `HDRIBackdrop` 工程（无 C++ 模块，无需安装 Visual Studio）。
- `Config/DefaultEngine.ini`：针对 **RTX 4060 Laptop 8GB** 调优（DX12 SM6、Lumen GI & Reflections、Virtual Shadow Maps、Nanite、TSR 抗锯齿、`r.Streaming.PoolSize=3072`、Volumetric Fog、压暗恐怖 AutoExposure），并预配 UE 5.5–5.9+ Interchange FBX 兼容开关（`Interchange.FeatureFlags.Import.FBX=False`）及 `[Zen.AutoLaunch]` / `[InstalledDerivedDataBackendGraph]` 防 C 盘 DDC 爆盘保护（优先读取 `UE-LocalDataCachePath`，保底回落至工程目录 `Saved/ZenData` 与 `Saved/LocalDDC`）。
- `Config/DefaultInput.ini` / `DefaultGame.ini` / `DefaultEditor.ini`：WASD + 鼠标视角、Shift 慢跑、F 手电、Esc 退出、F9 截图键位与编辑器设置。
- `Scripts/build_pt_demo.py`：UE 5.3–5.9+ 全自动 Python 装配脚本（贴图/FBX/HDRI/WAV 导入，双轨兼容 Interchange Generic Assets Pipeline 与 FbxImportUI；`StaticMeshEditorSubsystem` Nanite 设置与 `SubobjectDataSubsystem` 蓝图组件装配；4 套主材质 + 30 套材质实例生成与槽位绑定 → 40 实例零缝隙 L 形走廊拼装 → 《P.T.》克制布光/体积雾/ACES 后期 → 第一人称带手电角色蓝图 → 可选 4 机位 1280×720 实机抓图）。
- `run_build_demo.ps1`：Windows PowerShell 5.1 一键 UE5（全版本 5.3~5.9+，优先选中最高版本如 5.9）探测、自动将本地 DDC / Zen 缓存重定向至 `E:\UE_DDC`、版本号同步、构建与启动脚本。
- `RawAssets/`（全部已下载/生成并校验非空）：
  - **12 套 2K/4K CC0 照片扫描 PBR 材质**（60 张贴图，DirectX 法线）+ **8 套 2K RGBA 漏水/霉斑贴花**（24 张贴图）
  - **2 套 2K 雨夜天空 HDRI**（`kloppenheim_07_puresky_2k.hdr`、`dikhololo_night_2k.hdr`）
  - **15 条 48kHz 16-bit PCM WAV 真实音频**（4 条空间循环氛围 + 11 条交互/脚步/门锁音效）
  - **10 套 Blender 4.5.17 精雕高面 Nanite-ready FBX 模块**（共 **95,914 三角面**，含 40 实例精确厘米坐标装配表 `RawAssets/Meshes/mesh_manifest.json`）

---

## 2. 安装 UE5（约 35~45 GB，推荐安装至 E 盘 + 自动 E 盘 DDC 护盘）

1. 打开 **Epic Games Launcher** → 左侧进入 **「虚幻引擎 (Unreal Engine)」→「库 (Library)」**。
2. 点击「引擎版本」旁的 **`+`**，选择 **UE 5.9**（或任意 UE 5.3+，脚本自动按版本号降序优先选用最高版本）。
3. 将安装位置改到 **E 盘**（例如 `E:\EpicGames\UE_5.9`）；点击「选项」可取消勾选 **Android / iOS / Linux / 编辑器调试符号**，可省下约 25 GB 空间。
4. **无需安装 Visual Studio / C++ 工具链**。
5. **保护 C 盘不爆满**：`run_build_demo.ps1` 启动前会自动创建 `E:\UE_DDC` 并设置 `UE-LocalDataCachePath=E:\UE_DDC` 及 `-LocalDataCachePath=E:\UE_DDC`；若希望日常直接双击 `.uproject` 也全局生效，可在终端额外执行一次 `setx UE-LocalDataCachePath "E:\UE_DDC"` 后重开编辑器。

---

## 3. 一键自动装配与运行命令（Windows PowerShell 5.1）

本机试玩直接双击仓库根目录的 `启动游戏.cmd`。用 `启动游戏.cmd --check` 可单独检查 UE 安装和原始资源清单。已装配的关卡会直接启动，默认无边框全屏。在主菜单或暂停菜单的「系统设置 → 显示模式」用 A / D 切换窗口、无边框全屏或独占全屏。

巡楼建议使用「均衡」或「高清」。1080p 下「高清」按 75% 内部分辨率渲染，界面保持原始分辨率。「极致」使用原生分辨率并开启 Lumen。旧存档第 3 档现在对应「高清」。

重新生成资产时，装配脚本会在缺少衣柜导出物时调用 Blender 4.5 读取 `art-source/blender/scenes/prop_wardrobe_90s.blend`。启动雨景和原生启动图可在已有片头渲染帧与原始雨声的工程中用 `python scripts/render_intro_cutscene.py --boot-only` 更新。之后运行 `.\run_build_demo.ps1 -Mode gameplay-only` 同步加载画面。

打开 PowerShell 进入 `d:\scare_game\ue5-demo\`：

```powershell
cd d:\scare_game\ue5-demo

# 1）推荐：一键探测 UE5 -> 全自动导入资产、生成材质与关卡 -> 直接拉起编辑器打开 Demo
.\run_build_demo.ps1 -Launch

# 2）装配并自动用 RTX 4060 GPU 拍摄 4 张 1280x720 UE5 Lumen 实机图（输出至 Saved\PTDemoShots\）
.\run_build_demo.ps1 -Capture

# 3）已装配完成后，仅再次打开编辑器游玩（跳过重建）
.\run_build_demo.ps1 -SkipBuild -Launch

# 4）仅重新抓拍 4 张 1280x720 Lumen 实机图
.\run_build_demo.ps1 -CaptureOnly

# 5）如果 UE5 安装在自定义目录，或想指定自定义 DDC 缓存路径
.\run_build_demo.ps1 -EngineDir "E:\Custom\UE_5.9" -DdcDir "E:\UE_DDC" -Launch
```

> 首次运行会自动导入 2K/4K 贴图、构建 Nanite 集群与编译 Lumen/VSM 着色器，RTX 4060 上通常需 **2–5 分钟**；完成后会自动保存全部资产与 `/Game/Maps/L_1F_PTDemo`。

---

## 4. 进关卡后的操作方式

打开 `UnrealEditor.exe` 进入 `/Game/Maps/L_1F_PTDemo` 后，直接按 **`Alt + P`**（或点击顶部工具栏绿色 **Play** 按钮）：

| 按键 | 功能 |
|---|---|
| `W / A / S / D` | 第一人称慢速步行巡查 16m 主长廊与右拐暗廊 |
| `鼠标移动` | 自由环顾视角（老式暖白铁壳手电 `PT_Flashlight` 已绑定相机实时照亮） |
| `Q / E` | 微调观察高度（贴近查看潮湿水磨石水洼、电表箱或暖气片细节） |
| `F9` | 随时拍摄当前视角高清截图（存于 `Saved\Screenshots\WindowsEditor\`） |
| `Esc` | 退出试玩（PIE）返回编辑器 |

> 编辑器视口内也可直接从左上角相机下拉菜单切换 4 台预置电影机位（`Cam_01_LongCorridor` ~ `Cam_04_SealedUnitGate`）实时审视 Lumen 光影。

---

## 5. 离线自检命令（未装 UE5 也可随时校验）

```powershell
python .\Scripts\build_pt_demo.py --validate-manifests
.\run_build_demo.ps1 -VerifyOnly
```

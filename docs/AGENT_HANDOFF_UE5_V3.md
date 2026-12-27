# 《幸福里 404：夜间抄表守则》跨 Agent 全景架构与交接手册（UE 5.9 + 桌面自更新版）

> **生成时间**：2026-12-27 11:10（`main` 基线 `5619f71 / v3.0.0`，本地工作区已完成 `v3.1.0` 全套改动与 UE 5.9 Shipping 实包，**待用户确认后发版**）  
> **给接棒 AI Agent**：开工前请同时读根目录 `AGENTS.md`、`HANDOFF.md` 与本文档。本文档已沉淀所有已拍板决策、四端架构、UE 5.9 蓝图/坐标契约、已踩深坑与下一步精确路线，**严禁再向用户重复询问已拍板的问题**。

---

## 0. 已拍板的核心决策与铁律（绝对不要反复问用户）

1. **沟通与视觉验收**：
   - 全程使用**中文**，言简意赅。
   - **每次视觉/3D/UI 改动后只贴 1 张最核心的实机截图**（用户明确要求“以后只需要给我一张截图就行”，严禁刷屏发多图，也严禁只发文字不贴图）。
2. **UE 5.9 正式版已拍板路线（用户亲选）**：
   - **美术与切层**：**1:1 复刻原版并借 UE 5.9 全面优化**——保留 **102 秒原版开场视频 + 3D 暗室台灯录像带选层桌 + 540p 4×4 Bayer 有序抖动复古像素感**（默认开，支持 **`F2`** 与设置实时切换 UE 5.9 原生 Lumen 高清），同时充分发挥 UE 5.9 Lumen 湿水洼反射、防爆网罩投影、SSS 皮肤/纸张、菲涅尔冷光勾边与第一人称手感。
   - **移植顺序**：① **1F 全机制 1:1 做满 + 优化**（**已完成**）→ ② **桌面端老用户无痛自更新适配**（**已完成，待发 `v3.1.0`**）→ ③ **102s 开场视频 + 暗室台灯录像带桌 + 6F 老周序章** → ④ **2F–7F 逐层落地与三结局** → ⑤ **最后再考虑《百鬼夜签》联机**。
   - **键位 100% 对齐原版 Three.js**：`WASD` 移动、`Shift` 体力疾跑、`E` 主交互（推门/拿钥匙电池/读笔记/开表与**正常签字**/躲衣柜）、`Q` 电表**标记异常拒签**、`R` 敲住户门三下（**严禁把 `R` 绑成重开**，重开在暂停菜单与结算页）、`Space` 红灯灭后跺脚 / 柜内按住屏息、`F` 手电、`1/2/3` 何所长 CH-04 非阻塞对讲机、`Tab` 六条守则木夹板、`F2` 540p/高清瞬切、`Esc`/`P` 暂停。
3. **零删除原则**：
   - **绝不删除**既有 Three.js 原版（`src/`、`public/models/` 63 套 GLB、`public/audio/`）、Godot 4.8 客户端（`godot-client/`）或 Electron 桌面自更新器（`desktop/updater.cjs`）。
4. **音频红线（最高优先级）**：
   - 所有新增/替换音乐与音效必须通过 `flowmusic-cli`（`fmusic_*` MCP）生成或由仓库既有已验证 `.ogg`/`.mp3` 经 `ffmpeg` 非生成式转码，**严禁手写 Web Audio 振荡器或 Python 合成脚本造音效**。
5. **发布与 Git 红线**：
   - **未经用户明确指令，严禁执行 `git push`、`gh release upload` 或打手动 `v*` Tag**。
   - `CONTEXT.md`、`TASKS.md`、`HANDOFF.md` 与 `docs/` 同名文件为 **NTFS 硬链接**，必须**原地编辑**（禁止删旧重建）；`HANDOFF.md` 严格 **≤ 300 字**。
   - `.gitignore` 已屏蔽 `ue5-demo/{RawAssets,Content,Intermediate,Saved,DerivedDataCache,Binaries}/`（~910 MB）和 `godot-client/{assets,.godot}/`，**绝不把大体积二进制缓存提交进 Git**；保留根目录 `/models/` 规则（勿忽略 `public/models/`）。

---

## 1. 本机环境、磁盘护盘与云端算力

| 项 | 实际配置 / 路径 | 注意事项 |
| :--- | :--- | :--- |
| **OS & Shell** | Windows 11，默认 **PowerShell 5.1** | **严禁用 `&&`/`||` 和 POSIX 命令**（用 `;` 与 PowerShell cmdlet，路径含中文/空格必加引号，写文件加 `-Encoding UTF8`） |
| **本机 GPU** | NVIDIA **RTX 4060 Laptop GPU (8 GB)** | 平时跑代码/蓝图验证走 **`-Mode incremental` + `-NullRHI`（0% 显卡）**；仅在视觉验收节点用 `-CaptureOnly -Shot 1` 单拍 1 张，**禁止循环自动烤机** |
| **磁盘空间** | `C:` 余 **15.64 GB** / `D:` 余 **52.72 GB** / `E:` 余 **169.09 GB** | **死守 C 盘**：UE 缓存已锁到 **`E:\UE_DDC`**（`UE-LocalDataCachePath`），UE 打包产出与临时目录全放 **`E:\UE_Builds\`** |
| **Unreal Engine** | **`E:\UE\UE_5.9`**（`5.9.0`，纯蓝图工程，含 `RunUAT.bat` 与 `UnrealGame-Win64-Shipping.exe`，**无需装 Visual Studio**） | 已验证可本地直出免引擎 Win64 Shipping `.exe` |
| **Blender** | **`F:\Blender\blender-4.5.17-windows-x64\blender.exe`** | 无头命令 `-b --factory-startup -P <script.py>`；内置 Python 含 `numpy` 无 PIL，系统 `python` 含 Pillow |
| **Godot** | `F:\Godot\4.8-stable\` | 既有完整 1F–7F + 1F 窗景/阻断 + 1:1 原版菜单还原均已合入 `v3.0.0` |
| **GitHub CLI** | `gh` 已登录账号 `waitaoxiao985`（含 `repo`/`workflow` 权限） | 仅在用户明确允许发版时使用 |
| **Google Colab 云端算力** | 用户拥有 **3 个 Colab Pro + 1 个 Colab Ultra** 账号 | 所有重算力任务（Hunyuan3D-2 AI 3D 高模、Real-ESRGAN 4K PBR、Blender OptiX/CUDA 高低模烘焙与 Cycles 渲染）全部卸给 `ue5-demo/colab/*.ipynb`，产物拉回后用 `import_colab_bundle.ps1` 增量导入 UE |

---

## 2. 项目四线全景架构

```text
d:\scare_game\
├── src/                      # [线 1] Three.js 0.187 + React 19 经典原版（1F–7F 完整单机 + 102s 开场 + 暗室桌 + 《百鬼夜签》联机）
│   ├── data/                 # 叙事唯一真相源：gameData.ts（6守则/13异常）、storyClues.ts（6页老周笔记）、endings.ts（三结局）
│   ├── utils/                # 纯函数核心引擎（零 React/Three 依赖）：floorBlueprints.ts（1F–7F 拓扑）、desktopUe5Bridge.ts（新增）
│   └── components/           # MinimalTitleScreen.tsx、Ue5EditionModal.tsx（新增 UE5 桌面启动/下载弹窗）等
├── desktop/                  # [线 2] Electron 35.7.5 桌面客户端 + 自更新器 + UE5 运行包管理器
│   ├── main.cjs / preload.cjs# 主进程与 window.desktopGame（含 updater / multiplayer / ue5 三大域）
│   ├── updater.cjs           # NSIS + .blockmap 差量自更新 + 15s 开机健康检查与失败自动回滚（严禁破坏！）
│   ├── ue5Runtime.cjs        # [新增] UE 5.9 独立运行包下载/SHA-256/原子解压/直启/自动回弹管理器（+16 项单测）
│   └── electron-builder.config.cjs # 打包配置（支持本地 --with-ue5 动态附带 extraResources，CI 默认保持轻量）
├── godot-client/             # [线 3] Godot 4.8 Forward+ 完整客户端（已随 v3.0.0 发布，data/singleplayer_floors.json 是全楼编译后的单一 JSON 真相源！）
├── ue5-demo/                 # [线 4] UE 5.9 Lumen + Nanite 次世代重制版（当前开发主线！）
│   ├── Xingfuli404Demo.uproject  # EngineAssociation: "5.9"（纯蓝图，0 C++，无需 VS）
│   ├── Config/               # DefaultEngine.ini / DefaultGame.ini / DefaultInput.ini / DefaultEditor.ini
│   ├── run_build_demo.ps1    # 一键入口：默认 -Mode incremental -NullRHI；-Play 独立窗口试玩；-CaptureOnly -Shot 1 单拍
│   ├── package_ue5_shipping.ps1 # [新增] 一键打免引擎 Win64 Shipping 包至 E:\UE_Builds\ + 生成 zip 与 ue5-runtime.json
│   ├── colab/                # Colab Ultra/Pro 重算力笔记本（01 AI 3D、02 4K PBR/Blender 烘焙、schema、README）
│   └── scripts/              # 核心程序化装配与蓝图生成脚本（详见第 3 节）
└── scripts/                  # 全局工具：run-tests.mjs、build-exe.mjs、publish-update.mjs、publish-ue5-runtime.mjs（新增）
```

> **极其关键的数据复用提示**：`godot-client/data/singleplayer_floors.json`（由 `npm run godot:export-sp` 从 `src/utils/floorBlueprints.ts` + `src/data/*.ts` 编译导出）包含了 **1F–7F 全部 7 层的精确墙段、门洞、电表、衣柜、钥匙、电池、老周笔记、对讲机脚本、守则红蓝批注、三结局与鬼锚点**。UE 5.9 后续扩 2F–7F 直接读取这份 JSON 即可 1:1 精确复刻！

---

## 3. UE 5.9 重制版内部架构详解（`ue5-demo/`）

### 3.1 脚本模块分工（全部通过 UE 5.9 Python API 程序化生成真实 `.uasset`/`.umap`）

| 脚本 | 职责 | 说明 |
| :--- | :--- | :--- |
| `scripts/fetch-ue5-pbr-assets.mjs` | 拉取 12 套 2K/4K DirectX PBR + 8 套渗水贴花 + 2 HDRI + 15 WAV → `RawAssets/` | 已完成（101 文件 / 293 MB） |
| `scripts/build_pt_corridor_kit.py` | Blender 4.5 导出 10 套 95,914 面走廊高模 FBX（含 8 肋防爆笼吊灯、36 环锁链单元门、暖气、电表壁龛等） | 已完成 |
| `scripts/prepare_1f_clutter_assets.py` | Blender 4.5 导出 13 套 1999 杂物 FBX（二八大杠/水桶/纸箱/红绣花鞋等）+ 8 张中文贴花 | 已完成 |
| `scripts/prepare_1f_characters.py` | Blender 4.5 导出非 Nanite `SM_FP_Hands_Flashlight.fbx`（33,010 面，MPFB2 写实右手+藏青袖口+手电）与 `SM_Ghost_LinSuqiu.fbx`（4,893 面，无缝颈腕+自然垂发+168cm 站姿）+ 40 张 DirectX PBR | 已完成 |
| **`scripts/build_1f_original_level.py`** | 读取 `singleplayer_floors.json` `floors[0]`，生成 1:1 原版 **1F 六室七门**建筑（44 楼板/78 墙体/立体线脚与 8 肋防爆笼吊灯/高镜面水磨石水洼/多部件 6 室叙事家具/16 张毛笔墙字与门牌 PNG），输出标准 **`world_anchors`**（含 `tutorial_cues`） | 纯几何/布局层，支持 `--self-test` 离线校验 |
| **`scripts/build_game_framework.py`** | 生成 `SG_XingfuliSave`、`GI_XingfuliGameInstance`、`PC_MainMenu`、`HUD_MainMenu`（双态新手教程/老周复训卡 + 鼠标/键盘交互 + 28 张中文 PNG）、`GM_MainMenu`、`/Game/Maps/L_MainMenu`（3D 走廊背景 + `title_bgm_404.mp3` 转码 BGM）与 `PC_PTGameController`（`Esc`/`P` 冻结暂停 + 实时设置） | 跨关框架层 |
| **`scripts/build_1f_mechanics.py`** | 生成 `M_PP_Retro540p`（`960×540` + 20 阶色深 + 4×4 Bayer `0.68`，`F2` 实时切换）、`BP_TutorialDirector_1F`（零弹窗 5 步实景教学）、`BP_Door_1F`（7 门含工具房钥匙锁）、`BP_KeyPickup_1F`、`BP_BatteryPickup_1F`、`BP_StoryNote_1F`（老周 1F 5 段全文）、`BP_MeterBox_1F`（4 表 `E` 签/`Q` 标异常）、`BP_Wardrobe_1F`（4 衣柜自动隐 3D 门+百叶窥视）、`BP_KnockDoor_1F`（4 户 `R` 敲门听咳）、`BP_LinSuqiuAI`（安全期→5 航点巡逻→追逐心跳→4.2s 柜外嗅探）、`BP_TabooDirector_1F`（红灯/戏腔/14 灯停电）、步频脚步声/镜头冲量/张力 FOV/动态聚焦准星 | 1F 核心玩法层 |
| **`scripts/build_pt_demo.py`** | 总装编排器：维护 `Saved/build_cache.json`（SHA-256 + `.uasset` 校验，跳过未改动资产与母材质）、创建 14 个母材质（`M_Arch_Master` 含菲涅尔勾边与水洼、`M_Skin_SSS`、`M_Paper_Subsurface`、`M_Rain_Streak`、`M_PP_Retro540p` 等）、扫描 `RawAssets/ColabDrops/*/colab_drop_manifest.json` 增量导入、按顺序调用上述 3 模块编译 **21/21 原生蓝图（0 Errors / 0 Warnings）** | 主构建入口 |

### 3.2 Three.js → UE 5.9 坐标换算单一契约（写死在 `build_1f_original_level.py`）
- **位置（无镜像）**：`three_to_ue(x_m, z_m, y_m=0.0) -> (X_cm = -z_m * 100, Y_cm = x_m * 100, Z_cm = y_m * 100)`（北 `-Z` → `+X`，东 `+X` → `+Y`，上 `+Y` → `+Z`；地坪 `Z=0`、眼高 `160cm`、门洞 `124×238cm`、顶高 `320cm`）。
- **朝向**：玩家/相机 Yaw = `normalize_deg(-deg(rad))`；物体正面法线 Yaw = `normalize_deg(180 - deg(rad))`；门扇内开增量统一 `-96.257°`。
- **资产规范**：FBX 统一 `1m -> 100cm`、`axis_forward="-Y"`、`axis_up="Z"`；法线贴图严格 **DirectX (`-Y` 绿通道)**（glTF/OpenGL 导出必做 `255 - G` 翻转，`flip_green_channel=False`）。

### 3.3 常用 UE 5.9 命令速查
```powershell
# 1. 默认无显卡增量构建（0% GPU，约 25-65s，自动跳过未改动资产）
cd d:\scare_game\ue5-demo; .\run_build_demo.ps1 -Mode incremental

# 2. 仅改蓝图/玩法时超快构建（-NullRHI，不碰贴图网格）
cd d:\scare_game\ue5-demo; .\run_build_demo.ps1 -Mode gameplay-only

# 3. 仅在视觉验收节点单拍 1 张主视角真机图（RTX 4060）
cd d:\scare_game\ue5-demo; .\run_build_demo.ps1 -CaptureOnly -Shot 1

# 4. 独立游戏窗口直接开玩（直入 L_MainMenu，免开 UE 编辑器，Esc 正常暂停）
cd d:\scare_game\ue5-demo; .\run_build_demo.ps1 -Play

# 5. 导入 Colab 云端重算力资产包（无显卡增量秒进 UE）
cd d:\scare_game\ue5-demo; .\scripts\import_colab_bundle.ps1 -ZipPath "<colab.zip>" -SyncUE5

# 6. 打免虚幻引擎独立 Win64 Shipping 包（输出全部落 E:\UE_Builds\，护住 C 盘）
cd d:\scare_game\ue5-demo; .\package_ue5_shipping.ps1 -Version "3.1.0"
```

---

## 4. 桌面端老用户无痛自更新架构（已完工待发 `v3.1.0`）

为保证既有 `v2.x / v3.0.0` Windows 用户**不断更、不触发 15s 开机回滚、不破坏 GitHub Actions CI（云端 runner 无 UE5）**：
1. **外层 Electron 客户端继续走原有 `.blockmap` 差量自更新**：推送 `main` 后，`.github/workflows/build-windows-exe.yml` 自动打轻量 `Xingfuli404-Setup-latest.exe` 并原子刷 `latest.json`（老用户只下几 MB 差量包即可升到 `v3.1.0`）。
2. **内嵌 `desktop/ue5Runtime.cjs` 管理独立 UE 5.9 运行包**：
   - 客户端在主菜单新增 **`虚幻 5 次世代版`** 入口与 `Ue5EditionModal.tsx` 弹窗（同时 100% 保留经典版 1F–7F 与《百鬼夜签》联机）。
   - 自动拉取置顶 Release 上的 `https://github.com/waitaoxiao985/scare_game/releases/download/latest/ue5-runtime.json`，流式下载 `Xingfuli404-UE5-Win64-<ver>.zip`（进度/速率/取消）→ 严格校验字节大小与 SHA-256 → 防路径穿越原子解压至 `%USERDATA%\ue5-runtime\` → 点击一键直启 `Xingfuli404Demo.exe`（隐藏启动器，退游自动恢复，支持勾选「下次打开自动直进虚幻 5 版」，`markBootHealthy()` 严格先于自动启动执行以保回滚哨兵通过）。
   - `build-windows-exe.yml` 清理旧包正则仅匹配 `^Xingfuli404-Setup-\d+\.\d+\.\d+\.exe(\.blockmap)?$`，因此 `Xingfuli404-UE5-Win64-*.zip` 与 `ue5-runtime.json` 放在 `latest` Release 上不会被误删。
   - 本地也支持 `node scripts/build-exe.mjs --with-ue5 "E:\UE_Builds\Xingfuli404_UE5\Windows"` 打离线全内置安装包。

---

## 5. 已踩过的关键坑（接棒 Agent 务必避开）

1. **UE 5.9 Python `FColor` 位置参数是 `(B, G, R, A)` 不是 `(R, G, B, A)`**：直接传 `(r,g,b)` 会把冷青月光反成橘红！必须统一走 `make_rgb_color(r, g, b)`（关键字参数 `r=, g=, b=, a=`）。
2. **透明玻璃 / 精雕细件禁开 Nanite**：UE 5.9 对带 `BLEND_TRANSLUCENT` 或 `disallow_nanite` 的网格会触发 Fallback 暴力减面（会吞掉 36 环铁链、吊灯网罩与人物手指），此类英雄网格与角色/手部必须设为原生非 Nanite（`nanite_settings.enabled = False`）。
3. **UE 5.9 中文 UI 零豆腐块方案**：UE 蓝图 HUD 文本直接渲染中文极易缺字，本工程全部采用 **Pillow 预渲染高清透明 RGBA 中文 PNG**（`Saved/HUD*_Src/` → `/Game/Textures/HUD*/`）+ `DrawTexture` 绘制，零缺字且支持毛笔/铅印质感。
4. **Windows 本地代理导致 `RunUAT` Cook 阶段 ZenServer `[::1]:8558` 超时**：已在 `package_ue5_shipping.ps1` 中通过将回环地址规整为 `127.0.0.1` + 清理代理变量解决，勿删该逻辑。
5. **编辑器 PIE 截屏灯泄漏**：用于静态抓拍的 `Light_Hero_1F_CaptureFlashlight` 打了 `CaptureOnlyViewmodel` 标签，已在 `BP_TabooDirector_1F::BeginPlay` 自动隐藏销毁，新增拍摄灯务必同打该标签。
6. **多 Agent 额度注意**：本账号 Claude 第三方模型当前处于 429 冷却期，Swarm 切模型勿切 Claude。

---

## 6. 当前现场状态（未提交改动 + 已就绪待传产出）

### 6.1 `git status` 未提交改动（均已过 `npm run check` 388 TS + 42 桌面 + 2 smoke 与 `npm run build`）
- **UE 5.9 核心框架 + 1F 六室全机制 + 5 步教程 + 视觉优化 + Shipping 打包脚本**：
  - 修改：`ue5-demo/Config/DefaultEngine.ini`、`DefaultGame.ini`、`DefaultInput.ini`、`ue5-demo/run_build_demo.ps1`、`ue5-demo/scripts/build_pt_demo.py`
  - 新增：`ue5-demo/scripts/build_game_framework.py`、`build_1f_original_level.py`、`build_1f_mechanics.py`、`ue5-demo/package_ue5_shipping.ps1`、`scripts/publish-ue5-runtime.mjs`
- **Electron 桌面端 UE5 自更新桥接与 UI**：
  - 修改：`desktop/main.cjs`、`desktop/preload.cjs`、`desktop/package.json`、`desktop/electron-builder.config.cjs`、`scripts/build-exe.mjs`、`scripts/run-tests.mjs`、`src/App.tsx`、`src/components/MinimalTitleScreen.tsx`、`src/utils/titleMenuNav.ts`、`src/utils/minimalTitleLogic.test.ts`、`HANDOFF.md`、`TASKS.md`
  - 新增：`desktop/ue5Runtime.cjs`、`desktop/ue5Runtime.test.cjs`、`src/utils/desktopUe5Bridge.ts`、`src/utils/desktopUe5Bridge.test.ts`、`src/components/Ue5EditionModal.tsx`

### 6.2 已在 E 盘实打通过 DX12 冒烟的 UE 5.9 Shipping 产物（待上传）
- 免引擎解压目录：`E:\UE_Builds\Xingfuli404_UE5\Windows\Xingfuli404Demo.exe`（`912.95 MiB`，0 `.pdb`，DX12 独立启动 10 秒 0 崩溃并写入 `Xingfuli404_Slot01.sav`）
- 待上传压缩包：`E:\UE_Builds\Xingfuli404-UE5-Win64-3.1.0.zip`（**`761.26 MiB` / `798,238,676 bytes`**，SHA-256: `90e36b453efa96436563b8f4d7d522e8762b3c1b828f9a4ebc6a5469d3e319c1`）
- 待上传清单：`E:\UE_Builds\ue5-runtime.json`（`publish-ue5-runtime.mjs --dry-run` 已 100% 校验匹配）

---

## 7. 接棒 Agent 下一步直接照做

### 优先任务 A：用户说“发 v3.1.0”时一键发版（老用户立刻可更新到 UE 5.9 版）
1. 同步升版 `package.json`、`desktop/package.json`、`godot-client/scripts/SimpleHudUi.gd` 到 `3.1.0`，运行 `npm run godot:export-sp` 与 `npm run codemap`；
2. 更新 `docs/release-notes.txt`、`README.md`、`CONTEXT.md`、`TASKS.md`、`HANDOFF.md`（≤300 字），复制最新优化图与桌面启动器图入 `docs/screenshots/`；
3. 跑 `npm run check` 与 `npm run build` 确认全绿、核查无 `>5MB` 垃圾入暂存区；
4. `git commit` 并 `git push origin main`（触发 CI 自动刷 `Xingfuli404-Setup-latest.exe` 与 `latest.json`）；
5. 运行上传脚本将 E 盘实包原子发至 `latest` Release：
   ```powershell
   node d:\scare_game\scripts\publish-ue5-runtime.mjs --zip "E:\UE_Builds\Xingfuli404-UE5-Win64-3.1.0.zip" --manifest "E:\UE_Builds\ue5-runtime.json" --tag latest
   ```

### 优先任务 B：推进 UE 5.9 第 2 阶段（1:1 复刻 + UE5 升级）
1. **102 秒原版开场视频接入 UE 5.9**（基于已有 `public/video/opening_cinema_1999.webm` 转 H.264 MP4 + `MediaPlayer`/`FileMediaSource`，首启自动播完无缝切入暗室桌，主菜单保留「重温开场电影」）；
2. **3D 暗室台灯录像带选层桌关卡 `/Game/Maps/L_TapeDesk`**（Lumen 台灯聚光 + 实体 `00 · 序章` 与 `01–07` VHS 磁带盒、插入 VCR 进对应楼层、死亡退带重插、通关退仓换带）；
3. **6F 老周失联新手序章 + 逐层数据驱动扩楼（2F → 7F）**：复用 `build_1f_original_level.py` 数据驱动架构直接读 `singleplayer_floors.json` `floors[1..6]`，配合 Colab Ultra/Pro 批量出各层标志性民俗高模（2F 豆腐坊大灶/澡堂、4F 断头纸人/遗像供案、5F 501 灵堂/505 戏服架、6F 404 焦黑遗物室、7F 天台高压总表与三结局）。

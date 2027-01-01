# 《幸福里 404：夜间抄表守则》项目上下文（CONTEXT）

> 2026-12-31 美术定向。UE 5.9 唯一官方版本，玩法、人物和《幸福里 404》原剧本保留。

## 1. 项目是什么

- **定位**：**虚幻引擎 5.9（UE 5.9 Lumen + Nanite）唯一官方版**——1999 年中式写实第一人称心理恐怖游戏，以《叫魂》的电影感为风格参考（历史 Web/Godot 版本已封存于 GitHub Releases；本仓前端与 Electron 仅作为极简纯 UE5 启动器与下载着陆页）。
- **背景与主角**：1999 年 11 月 27 日深夜 `00:05`，供电所临时抄表员**陈默**（老周徒弟）手持老旧铁壳手电与木夹板，在凌晨 `05:55` 前巡查即将拆迁的幸福里 4 号楼（1F–7F），完成抄表并追查老周失联及 404 室火灾真相（**沿用原《幸福里 404》剧本与角色**）。
- **核心设定**：「楼是认纸的」——纸上签过谁的名字，楼就留谁。

### UE 本机试玩与独立运行
- **正式玩家原生 EXE**：直接双击 `E:\UE_Builds\Xingfuli404_UE5\Windows\Xingfuli404.exe`（或下载发版 `Xingfuli404-Setup-latest.exe` 安装后双击桌面图标 / 解压 `Xingfuli404-UE5-Win64-3.3.0.zip` 双击 `Xingfuli404.exe`），带 1999 专属电表图标、免装虚幻引擎、无任何 CMD 黑框。
- **开发者调测**：根目录 `启动游戏.cmd` 仅留作编辑器 `-game` 实时调测入口（默认无边框全屏，均衡/高清为巡楼推荐档，极致保留原生分辨率和 Lumen）。
- 躲藏柜统一用 `art-source/blender/scenes/prop_wardrobe_90s.blend` 木衣柜，电视柜等陈设保留。按 E 时向视线前方推门，关门后再次开启才重新判定方向。

## 2. 技术栈与资产管线
- **游戏主体**：`Unreal Engine 5.9` 纯蓝图 + Python 无头装配管线（`ue5-demo/`，免 Visual Studio，Zen/DDC 锁定 `E:\UE_DDC` 护 C 盘；剧本与 7 层真相源已自包含于 `ue5-demo/Data/story_floors.json`，52 条 Flow Music / CC0 真实音轨自包含于 `ue5-demo/SourceAudio/`）。
- **美术与三套已接入外购资产（均在 `ue5-demo/Content/`，受 `.gitignore` 保护不 bloat 仓库）**：
  1. `E:\G_0211_Horror Mechanics`（UE 5.3 纯蓝图包 → `/Game/HorrorMechanics/`，942 项，核心门/家具/检视/文档/背包/屏幕特效/行为树 AI 已在 UE 5.9 无头编译通过）；
  2. `E:\2024怀旧家具C4D模型`（通过 [extract_90s_furniture.py](file:///d:/scare_game/ue5-demo/scripts/extract_90s_furniture.py) + [millennium_assets.py](file:///d:/scare_game/ue5-demo/scripts/millennium_assets.py) 拆出 7 套 1999 贴图完整中式家具 Nanite FBX：木五斗柜+黑白 CRT 电视、蝴蝶牌缝纫机、红花搪瓷脸盆架、黑白全家福相框、壁挂铁丝网电风扇、倒福军绿老冰箱、红色拨盘公用电话）；
  3. `E:\UE5 3D模型素材...废品`（`Future City VOL.4 Street Trash` → `/Game/PalmetroCity/`，356 项含 118 个低面 LP 垃圾袋/旧电器/杂物，已落地 14 处 1F 实景）。
- **桌面启动器与公网下载页**：`React 19` + `Vite 8` + `Tailwind CSS v4` + `Electron 35.7.5`（极简千禧梦风启动器，仅管理 UE 5.9 运行包的清单检查、下载校验、原子解压、启动回切与 `.blockmap` 差量自更新；公网 GitHub Pages 仅展示 UE 5.9 Windows 客户端下载页）。

## 3. 核心玩法与雨夜美术
- **画风**：常态为阴郁、低饱和的雨夜写实画面。冷灰绿公共区域、局部暖色住户灯、潮湿水磨石与九十年代生活陈设。均衡和高清使用直接灯光，极致启用 Lumen；`[F2]` 实时切换 1999 千禧 CCD 相机滤镜；`[C]` 键带快门声定格拍照直存 `Saved/Screenshots/`；游戏内界面采用磨损铅印标题、清晰黑体菜单与对白、楷体手迹。焦点用褪黄，危险用暗红。巡楼默认只留弱准星，核验进度短显约 3 秒，Tab 查阅守则、钥匙与台账。实机图见 `docs/UE5_UI.md`。
- **主菜单**采用专门绘制的雨夜动态海报，保留陈默的背影、抄表夹板和手电。雨、雾与灯光持续变化，悬停红窗会照出陈默身后的人影。底图在 `art-source/menu_poster/`，原角色稿已弃用。
- **玩法闭环**：沿用 1999 幸福里 4 号楼 6 室全机制与原剧本（开场 26s 电影 → 主菜单「开始巡楼」→ Blender 暗室选带 → 录像带自动入机播放 → 原地显示实际加载进度与首帧检查 → 00 号带进入 6F 失联序章，01 号带进入 1F 六室实景探索/推门/寻钥/老周台账页/4 户电表 `E` 核销与 `Q` 拒签/红灯屏息跺脚/戏腔低头/停电敲门/躲衣柜屏息/AI 林素秋）。
- **02 号带**进入 2F 错落多环老筒子楼。双钥匙、五表，切断分闸后查磨机、翻六月底联，退回 203 错单并隔离私接支路，交班返回选带桌。每次从头调查，不改写一楼存档。详见 [二楼豆腐坊](docs/UE5_CASE02.md)。

## 4. 现在做到哪了
- **2026-12-29 纯 UE5 转型 × 三套资产接入 ×《千禧梦》重塑（本地完成待提交）**：
  - 完成 UE5 自包含依赖迁移（`ue5-demo/Data/`、`ue5-demo/SourceAudio/`、`ue5-demo/RawAssets/SourceModels/`），彻底移除旧版 Three.js 场景、百鬼夜签联机、Godot 客户端与废弃 `HANDOFF_404.md`。
  - 重构 `src/App.tsx`、`desktop/`、`package.json` 为极简千禧梦风纯 UE5 启动器与下载页，`npm run check`（7 TS + 39 桌面 + 2 smoke）与 `npm run build`（78.8 KB gzip）全绿。
  - 完成三套外购资产接入与 UE 5.9 无头验证（HorrorMechanics 11/11 核心蓝图编译通过、PalmetroCity 14 处 LP 废品落地、7 套 1999 中式怀旧家具 Nanite FBX 导入并布景 1F 与主菜单），并重塑《千禧梦》光影、后处理、极简 UI 与 `[C]` 拍照功能，全部 UE5 蓝图 0 Errors / 0 Warnings。

## 5. 关键决策和为什么这样定（勿重复发问）
1. **唯一官方版本锁定为 UE 5.9**：历史 Web/Godot 版本留存于 GitHub Releases，本仓后续所有玩法开发只在 `ue5-demo/` 内推进，前端与 Electron 只维护 UE5 启动器/更新器。
2. **沿用原《幸福里 404》剧本**：固定主角陈默、老周、何所长、林素秋、小蒋、齐师傅与「楼是认纸的」世界观。
3. **美术方向 B（2026-12-31 用户确定）** 参考《叫魂》的阴郁写实、电影化中式心理恐怖，常态巡楼也采用这一基调。以拆迁居民楼、抄表和复写存根体现自身特色，保持原玩法与极简 UI，`[F2]` 切换千禧 CCD 相机滤镜，`[C]` 随时拍照，兼顾 RTX 4060 Laptop 8GB 流畅度与 GitHub Release < 2 GB 单包上限。
4. **音频资产红线**：所有音乐/环境音/音效仅用 Flow Music 或 CC0 真录音源（`ue5-demo/SourceAudio/`），严禁手写合成。
5. **发布约定**：未经明确指令严禁 `git push` 或手动打 tag。

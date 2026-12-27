# 项目「404」交接文档

> 给接手的新 Agent：开工前通读本文，不要去翻旧仓库的 8000 行 `TASKS.md` 和 `docs/archive/`。
> 本文写于 2026-12-27。标注 **[已定]** 的是项目所有者拍板的事项，不要再问；标注 **[默认]** 的是总控代为决定的事项，所有者可随时推翻；标注 **[待确认]** 的是目前没有答案、需要先问所有者的事项。

---

## 1. 这个项目是什么

- **项目代号**：404（GitHub 仓库默认建为 `waitaoxiao985/404`，新建独立文件夹，与旧项目完全分开）**[默认]**
- **类型**：虚幻引擎 5（UE 5.9）第一人称恐怖游戏，致敬网络小说《神秘复苏》。
- **立项动机**：《神秘复苏》动漫即将上线，但目前没有同名游戏。
- **性质**：纯粹为爱发电，非盈利、不商业化、不售卖 **[已定]**
- **与旧项目的关系**：旧项目（所有者称 "Scale Game"，即本机的 `D:\scare_game`，仓库名 `scare_game`，游戏名《幸福里 404：夜间抄表守则》）**已停止开发，是过去式** **[已定]**。404 是第二次尝试，目标是做得比第一次更好。

## 2. 必须遵守的原则

1. **有计划，不乱想** **[已定]**：严格按第 4 节的顺序推进，上一步没有打磨好，不开工下一步。
2. **剧本优先** **[已定]**：先把《神秘复苏》原著挖深、挖透，再做玩法、UI 和程序骨架。
3. **资产必须复用** **[已定]**：旧项目用 Blender 做的人物、场景、墙壁、电表箱等模型都要求保留复用，不许造成资源浪费。即使新游戏不再是抄表题材，这些模型也要用上。
4. **UI 推倒重来** **[已定]**：抛弃旧项目的 UI 框架，用创新思维重做。
5. **先造外壳，再填内容** **[已定]**：不一层一层往上垒，先搭出完整骨架（能进游戏、有菜单、有设置），再往里填玩法。
6. **极致性价比** **[已定]**：所有者的显卡是 RTX 4060 Laptop（8GB 显存），要用最少的资源做出最好的效果。每加一个功能都要考虑性能代价。
7. **决策权** **[已定]**：剧情设定、玩法致敬方式等具体方案由总控 Agent 决定，不必事事请示所有者。

## 3. 开发顺序（四步走）

| 步骤 | 内容 | 完成标准 |
|---|---|---|
| 1. 剧本 | 深挖《神秘复苏》：世界观、规则体系、关键事件、人物、恐怖逻辑，整理成可用的剧本和背景资料 | 剧本文档定稿，所有者看过认可 |
| 2. 玩法 | 依据小说设定做致敬，确定核心玩法循环 | 玩法设计文档定稿 |
| 3. UI | 全新设计整套界面（主菜单、设置、HUD 等） | UI 方案定稿并有实机截图 |
| 4. 骨架 | 搭一个能进去的程序外壳 | 见下方"外壳要求" |

**外壳要求** **[已定]**：
- 有主菜单、加载条、背景故事介绍，以及"开始游戏"等选项。
- **不做交互按键**。点击"开始游戏"等选项后什么都不发生（进去是空的）。
- 但每个交互功能都要有**文字描述**，说明它将来会做什么。
- **必须参考其他游戏的菜单模板**，做得和正规游戏一样。

## 4. 可复用的资产清单（全部在 `D:\scare_game` 内）

### 4.1 UE 5 工程：`D:\scare_game\ue5-demo\`

- 引擎版本 UE 5.9，安装在 `E:\UE\UE_5.9`。纯蓝图工程，**不需要 Visual Studio**。
- 工程文件：`Xingfuli404Demo.uproject`（新项目需改名）。
- `Config/DefaultEngine.ini`：已针对 RTX 4060 Laptop 调优（Lumen、Nanite、虚拟阴影贴图、TSR 抗锯齿、`r.Streaming.PoolSize=3072`、体积雾、压暗自动曝光）。**新项目直接继承这份配置**，这是性价比的基线。
- `Content/` 下已有编译好的资产：`Meshes`、`Materials`、`Textures`、`Audio`、`HDRI`、`Maps`、`Blueprints`、`Media`、`Movies`。

**重要特点：这个工程的关卡不是手工摆的，是用 Python 脚本在引擎里自动生成的。** 所有场景、材质、蓝图都由脚本搭建，改脚本后重新运行即可重建。

- 一键脚本：`ue5-demo\run_build_demo.ps1`
  - `.\run_build_demo.ps1 -Launch`：自动装配并打开编辑器
  - `.\run_build_demo.ps1 -Play`：直接启动 1280×720 独立游戏窗口进入主菜单
  - `.\run_build_demo.ps1 -SkipBuild -Launch`：跳过重建，只打开编辑器
  - `.\run_build_demo.ps1 -Capture -Shot 1`：用显卡拍一张实机图（输出到 `Saved\PTDemoShots\`）
  - 默认增量模式用 `-NullRHI`，不占用显卡；只有拍图和游玩时才用 GPU
- 缓存保护：脚本会把引擎缓存重定向到 `E:\UE_DDC`，避免撑爆 C 盘。新项目沿用。
- 装配脚本在 `ue5-demo\scripts\`（20 个 Python 文件）。和"外壳"最相关、可当模板参考的：
  - `build_game_framework.py`（约 180 KB）：主菜单、暂停菜单、设置、存档框架
  - `ui_theme.py`、`menu_textures.py`、`loading_textures.py`：界面贴图生成
  - `build_pt_demo.py`（约 500 KB）：总入口，负责资产导入、材质、走廊拼装、第一人称角色
  - 其余 `build_1f_*.py`、`build_tape_desk.py`、`build_transition.py`、`hud_1f_textures.py` 等属于旧玩法（抄表、暗室桌、1F 机制），**只作参考，不照搬**

### 4.2 原始资产：`ue5-demo\RawAssets\`（270 个文件，约 364 MB）

| 目录 | 大小 | 内容 |
|---|---|---|
| `Textures/` | 266.5 MB | 12 套 2K/4K CC0 照片扫描 PBR 材质、8 套漏水/霉斑贴花 |
| `Characters/` | 34.3 MB | 角色模型 |
| `Props/` | 27.7 MB | 90 年代道具（含电表箱等） |
| `Audio/` | 15.1 MB | 15 条 48kHz 真实录音 WAV（氛围、脚步、门锁等） |
| `HDRI/` | 11.5 MB | 2 套雨夜天空 |
| `Meshes/` | 4.5 MB | 10 套走廊墙体模块 FBX（共 95,914 三角面）+ 装配表 `mesh_manifest.json` |
| `Decals_CN/`、`Floor1F_Signs/` | 4.6 MB | 中文贴花、楼栋标牌 |
| `asset_manifest.json` | — | 资产总清单 |

### 4.3 Blender 源文件

- **Blender 程序**：`F:\Blender\blender-4.5.17-windows-x64\blender.exe`，无头运行方式：`blender.exe -b --factory-startup -P <脚本.py>`
- **场景源文件**：`art-source\blender\scenes\`，共 7 个 `.blend`：
  - `corridor_module_blockout.blend`（走廊模块）
  - `prop_door_90s.blend`、`prop_meterbox_90s.blend`（**电表箱**）、`prop_breaker_90s.blend`（闸刀开关）、`prop_lamp_90s.blend`、`prop_wardrobe_90s.blend`
  - `lin_suqiu_rigged.blend`（带骨骼的女性角色）
- **旧开场电影的高模角色**：`art-source\opening_cinema\.cache\3d_humans\rigs\` 下 4 个高模角色 `.blend`，约 125 MB（陈默手部、导演、老周、林素秋）。属于旧项目专属内容，是否带走 **[待确认]**
- 生成脚本在 `art-source\blender\scripts\`

### 4.4 其他模型

- `public\models\`：63 个 GLB，共 6.2 MB，已做过压缩优化（90 年代道具、第一人称双臂、林素秋）。可直接导入 UE。
- `models\`（根目录，未进 Git）：`家具.rar`（43.3 MB）、`墙皮.rar`（19.0 MB）、`JJI54558511365_max.rar`（95.7 MB，家具模型）、`JCI54553844287_fbx.rar`（4.4 MB）、`fbx\`

### 4.5 迁移建议 **[默认]**

- **带走**：`RawAssets/` 全部、`art-source/blender/`、`public/models/`、`models/` 压缩包、`Config/` 配置、`run_build_demo.ps1` 的引擎探测与缓存重定向逻辑。
- **带走作资产库**：`ue5-demo/Content/` 里的 `Meshes`、`Materials`、`Textures`、`Audio`、`HDRI`。
- **不带走**：旧玩法的关卡和蓝图（抄表、暗室桌、1F 机制）、旧的 Web 版（Three.js、Electron、Godot）、自动更新和下载页。需要时去旧仓库查，不要复制。
- **建议做法**：新工程从空白 UE 5.9 蓝图工程起步，用新的 Python 装配脚本从 `RawAssets` 重新导入资产。旧工程是整体拷贝还是只搬资产，由负责骨架的 Agent 根据实际情况决定。

## 5. 性能基线（性价比优先）

- 目标显卡：RTX 4060 Laptop 8GB，同时这也是所有者自己的开发机，**在本机上跑得流畅是硬指标**。
- 已验证可行的组合（旧项目实测）：Lumen 全局光照 + Nanite + 虚拟阴影贴图 + TSR，1280×720 窗口。
- 建议默认值 **[默认，可改]**：1280×720、30 帧上限（恐怖游戏不需要 60 帧，能明显降负载）、贴图默认 2K（4K 只用在特写道具）。
- 省资源原则：能用 2K 贴图就不用 4K；静态物体合批；细小零件不投阴影；同一资产共享材质；新增的着色器和后期效果必须预热编译，避免游戏中卡顿。

## 6. 旧仓库当前状态（封存前必读）

- 仓库：`https://github.com/waitaoxiao985/scare_game`，分支 `main`，最新版本 v3.1.0，没有未推送的提交。
- **但有 11 个文件改了没提交**：`HANDOFF.md`、`TASKS.md`、`docs/HANDOFF.md`、`docs/TASKS.md`、`ue5-demo/Config/DefaultEngine.ini`、`ue5-demo/Config/DefaultGame.ini`、`ue5-demo/run_build_demo.ps1`，以及 `ue5-demo/scripts/` 下的 `build_1f_mechanics.py`、`build_1f_original_level.py`、`build_game_framework.py`、`build_pt_demo.py`。
- **另有 9 个新增脚本从未提交过**（同在 `ue5-demo/scripts/`）：`build_tape_desk.py`、`build_transition.py`、`corridor_flicker_director.py`、`hud_1f_textures.py`、`loading_probe.py`、`loading_textures.py`、`menu_textures.py`、`transition_engine.py`、`ui_theme.py`。**其中 `ui_theme.py`、`menu_textures.py`、`loading_textures.py` 正是外壳要参考的界面脚本**，迁移前务必确认它们已被保存或提交。
- **迁移资产前先确认这些改动不会丢**。建议所有者在旧仓库做一次本地提交封存。**未经所有者明确同意，不要执行 `git push`，也不要删除旧仓库的任何东西。**

## 7. 新项目的协作规则

沿用旧项目验证过的做法：

1. **全程中文**沟通。
2. 新仓库根目录放三份交接文件：`CONTEXT.md`（项目是什么、已定决策）、`TASKS.md`（`doing` / `todo` / `done` 三段任务清单）、`HANDOFF.md`（不超过 300 字：做到哪了 / 改了哪些文件 / 下一步 / 卡点与已知 Bug）。
3. 每完成一个独立功能，或者准备结束一轮改动时，**主动更新** `HANDOFF.md` 和 `TASKS.md`，不要等所有者催。
4. 已经拍板的事（见第 2 节）不要再问。
5. **每次改了界面、视觉或 3D 场景，汇报时必须附实机截图**，不能只发文字。
6. 多个 Agent 并行时，按文件划分归属，不要同时改同一个文件。
7. 关于《神秘复苏》：这是非盈利同人致敬作品。剧本用自己的话重述设定和事件，**不大段照搬原文**，不在游戏里出现"官方授权"之类的表述。

## 8. 待确认事项

| 事项 | 现状 | 影响 |
|---|---|---|
| 《神秘复苏》原著文本 | 本机没有找到，也没找到整理好的资料 | 没有原文就只能靠网上的公开资料，剧本深度会打折。**开工第一步先问所有者有没有正版全文可以提供** |
| 动漫信息 | 尚未查证播出时间和制作方 | 影响立项节奏，剧本阶段顺带查清 |
| 旧设定去留 | 旧游戏的主角（陈默、老周等）、"楼是认纸的"等是原创内容 | 是彻底换成《神秘复苏》世界观，还是保留部分原创设定，由剧本阶段的 Agent 读完全部资料后决定，并在 `CONTEXT.md` 记录理由 |
| 旧仓库未提交的改动 | 见第 6 节 | 封存前需要所有者处理 |

## 9. 新 Agent 的第一步

1. 读本文，确认第 2 节的已定事项。
2. 向所有者确认第 8 节的"原著文本"和"旧仓库未提交改动"两项。
3. 确认新文件夹路径和 GitHub 仓库已建好。
4. 建立 `CONTEXT.md`、`TASKS.md`、`HANDOFF.md`，把本文第 1、2 节的已定事项写进去。
5. 开始第 3 节的第 1 步：深挖《神秘复苏》剧本。**剧本定稿之前，不要开始写任何 UI 或程序代码。**

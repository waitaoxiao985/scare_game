# 幸福里 404 · 夜间抄表守则

## 主菜单

主菜单是一张雨夜电影海报。陈默背对观众看向四号楼，夹板上夹着还没交的抄表单。停在菜单上，能看到前后两层斜雨和玻璃上的水珠。屋檐下的灯、红窗和雾各有自己的节奏。

[12 秒动态预览](screenshots/ue5_menu_rain.mp4) · [陈默与红窗](screenshots/ue5_menu_rain.png) · [移到红窗后](screenshots/ue5_menu_window.png) · [原画及生成提示词](../art-source/menu_poster/README.md)

![主菜单雨夜海报](screenshots/ue5_menu_rain.png)

鼠标移动时，构图与前景雨水以不同速度偏移。把鼠标移到红窗，窗灯熄暗，陈默右肩后的冷光照出另一个人。移开后恢复。打开子页会压暗背景并暂停悬停反馈。

「开始巡楼」先打开 Blender 第四幕选带桌。已有进度通过「继续巡楼」进入。右下角和 T 键保留六楼序章快捷入口。F2 切换 1999 CCD 滤镜。

2026-12-31 在主工程副本运行 `python -B ue5-demo/scripts/verify_menu_poster.py --copy <副本.uproject> --video`，1600×900 连续录制 360 帧。前 4 秒鼠标静止，逐帧检测到两层雨丝向下移动。另验了 1280×960 和 1920×820，三种比例均通过红窗悬停、操作说明、Esc 返回、F2 切换及开始巡楼进入选带桌的检查。录制时关闭了声音。

[操作说明](screenshots/ue5_shift_controls.png) · [系统设置](screenshots/ue5_shift_settings.png) · [异常档案](screenshots/ue5_shift_archive.png) · [暂停](screenshots/ue5_shift_pause.png) · [暗室选带](screenshots/ue5_tape_desk.png) · [载入](screenshots/ue5_tape_loading.png)

## 从选带到进楼

单击纸套或按数字键选带。00 是六楼老周失联夜，01 是一楼巡楼，02 是[二楼豆腐坊调查](UE5_CASE02.md)，03–07 保留原始标签和封存状态。选带前可按 L 切灯、Esc 返回。进入桌面或尝试封存带均不重置进度。可播放的录像带自行滑出纸套、对准机槽、卷入，电视亮起 PLAY，接着显示加载画面。开始入机后锁定选择，防止重复点击串带。

[00 号带实机演示](screenshots/ue5_tape_prologue.mp4) · [01 号带实机演示](screenshots/ue5_tape_flow.mp4)  · [02 号带实机演示](screenshots/ue5_02_intro.mp4)  三段均为逐帧录制的静音演示，按 30 帧每秒播放，实际读盘等待见下文。

| 录像带 | 自动入机 | 电视播放 | 开放操作的第一帧 |
| --- | --- | --- | --- |
| 00 序章 | [老周失联实录](screenshots/ue5_tape_00.png) | [PLAY 00](screenshots/ue5_tape_play_00.png) | [六楼](screenshots/ue5_tape_6f.png) |
| 01 巡楼 | [一楼长廊](screenshots/ue5_tape_insert.png) | [PLAY 01](screenshots/ue5_tape_play.png) | [一楼](screenshots/ue5_tape_first.png) |
| 02 豆腐坊 | [自动入机](screenshots/ue5_02_insert.png) | [PLAY 02](screenshots/ue5_02_play.png) | [二楼](screenshots/ue5_02_first.png) |

选带桌使用原始 `render_act4_desk.py` 场景和机位。`render_tape_playback.py` 在 Blender 中渲染三条无手部动画，每条 72 帧。电视机里的影像来自一楼、二楼与六楼 UE 实机。`pack_tape_playback.py` 将三段动画分别打包成六张 3×4 帧图，另保留开灯与关灯画面。装配源在 `ue5-demo/RawAssets/TapeDesk`，工程副本应一起保留这些本地素材。游戏蓝图按每秒 24 帧播放，复用项目内的放带音效。

进度条按 **24 项工作** 计数。它不预测剩余秒数，也不按字节估算。

| 已完成 | 实际条件 |
| --- | --- |
| 0–12 | 每个关卡依赖加载成功且取得有效对象才计一次，跨地图由游戏实例持有 |
| 13–14 | 目标世界开始运行，完成关卡流送同步 |
| 15–24 | 在加载画面后渲染出生视角。每批至少 6 次视口绘制，检查图形管线编译队列，回读视角中三处亮度，连续 10 批稳定后才完成 |

同步切图期间进度会停在已完成的任务数。遇到新一轮图形管线编译或画面亮度突变，会重新检查稳定性。100% 绘制完成后才恢复输入。检查范围是出生视角，UE 仍会随玩家探索动态流送其他区域。

选带后，进度条直接在桌面所在地图绘制。以前等切入 `L_Loading` 才能显示进度，现在只在继续巡楼等独立入口使用该过渡地图。目标地图开始运行与流送同步通常发生在同一帧，因此 50% 后可能直接显示 58%。编辑器以 `-game` 启动时还会等待贴图和场景资源编译完成。管线状态检查参考 [Epic 的 PSO 预缓存说明](https://dev.epicgames.com/documentation/unreal-engine/pso-precaching-for-unreal-engine?lang=en-US)。

### 2026-12-30 序章与一楼实机验收

UE 5.9 离屏游戏进程，使用引擎的键鼠输入和独立存档。主菜单点击「开始巡楼」只进入选带桌。当时 02 尚未开放，测试中按过 02 和 07、切换台灯、返回菜单、按 T 进入序章，也验证了播放时不能改选、加载时按 F 不改变手电。已有一楼存档时，选择封存带再返回，存档内容未变，「继续巡楼」能回到一楼。

- 两条路线各记录 292 张 1600×900 游戏画面。逐帧读取进度条的 24 格，编号从 0 开始，第 227 张为 [100%](screenshots/ue5_tape_ready.png)，第 228 张已显示目标楼层。比较首帧与 30 帧后走廊的 216 个分区，平均亮度绝对差一楼 0.51、六楼 0.44（0 至 255）。未观察到进楼后一秒才出现墙面或道具的现象。
- 另一次从 `L_OpeningCinema` 跳过开场、按 Enter 和 1 的运行关闭了固定时间步长。录像带入机播放约 3 秒，加载开始至首次采样 100% 约 13.7 秒，包含切图与首帧检查。实际耗时随机器、缓存和编译情况变化。以上为本机开发版结果，未验证 Shipping 包和真人听音。

### 重建和复测

请一并保留工作区内的 `ue5-demo/RawAssets/TapeDesk/T_TD_*.jpg`（20 张）和 `art-source/opening_cinema/textures/desk/playback/`（三组 22 帧电视素材）。两处均按仓库约定保存在本机。需要重做动画时，用 Blender 4.5 在后台运行 `art-source/opening_cinema/scripts/render_tape_playback.py -- all`，再运行同目录的 `pack_tape_playback.py`。在无其他进程写同一工程时运行 `./ue5-demo/run_build_demo.ps1 -Mode gameplay-only -UseGPU`。

在工程副本运行 `python -B ue5-demo/scripts/verify_tape_flow.py --copy <副本的完整.uproject路径> --tape 1 --video`。再将 1 改为 0 验证序章，改为 2 验证二楼。脚本给每次运行创建独立目录，校验地图、存档、输入、进度和截图。去掉 `--video` 可只做日志校验并保留关键画面。单独运行 `python -B ue5-demo/scripts/transition_engine.py` 可检查进度计算和重置条件。

## 巡楼

无来电、交互或警报时，默认只显示微弱准星。对准可交互物品，准星会变成带方框的亮点。核验数量变化后，左上角显示进度约 3 秒。按 Tab 随时查阅六条守则、进度、钥匙和台账收集情况。

![六楼走廊](screenshots/ue5_shift_patrol.png)

[第 044 号存根和两层实机验收](UE5_PATROL_044.md)

![何所长来电](screenshots/ue5_044_101.png)

| 场景 | 实机画面 |
| --- | --- |
| 查阅夹板 | [六条守则与老周的手写批注](screenshots/ue5_044_rules.png) |
| 对照电表 | [老周核四〇四](screenshots/ue5_044_404.png) · [陈默核一〇一](screenshots/ue5_044_101.png) |
| 阅读台账 | [六楼交接单](screenshots/ue5_044_handover.png) · [一楼台账](screenshots/ue5_044_ledger.png) |
| 停电核户 | [核对住户](screenshots/ue5_044_door.png) · [核验失败](screenshots/ue5_044_wrong.png) · [一楼交班](screenshots/ue5_044_end.png) |
| 躲避和重试 | [衣柜屏息](screenshots/ue5_shift_wardrobe.png) · [违反守则](screenshots/ue5_shift_end.png) |

## 把 044 号钥匙翻过来

一楼 102 和六楼 603 能拾取钥匙。把红牌从编号翻到领用人，再对照一楼老周台账背面的报修回单、六楼交接单背面的领用登记。翻面是可选调查，直接收起也能用钥匙开门。电池仍然直接拾取。

[观看 9.6 秒实机演示（静音）](screenshots/ue5_inspect_demo.mp4) · [钥匙正面](screenshots/ue5_inspect_key.png) · [转动](screenshots/ue5_inspect_turn.png) · [背面](screenshots/ue5_inspect_tag.png) · [收起后开门](screenshots/ue5_inspect_unlock.png)

| 操作 | 按键 |
| --- | --- |
| 对准道具拿起，或在检视中收起 | E，收起也可用 Esc |
| 上下、左右旋转和缩放 | 移动鼠标、滚轮 |
| 翻到另一面，或回到初始角度与大小 | X 翻面，Z 复位 |
| 正对当前纸面阅读，再回到原角度 | V |
| 巡楼时重看本层已拿到的钥匙、纸张 | I 看钥匙，N 看纸张 |

检视期间镜头和脚步停下，巡楼仍继续。危险靠近、红灯或戏腔触发时会收起实物。[斜看台账](screenshots/ue5_inspect_paper.png) · [一楼回单](screenshots/ue5_inspect_read.png) · [六楼领用登记](screenshots/ue5_inspect_6f.png)

`hm_inspection.py` 在生成蓝图时读取 Horror Mechanics 的 `BP_ExaminableObject` 默认距离和转速，取用原包 `SM_OldKey`。镜头前的道具由本项目角色蓝图控制。检视距离调到 16 cm，避开近裁面。`inspection_art.py` 根据 `story_floors.json` 的 `inspectionEvidence` 绘制双面线索。实物和阅读界面共用同一份纸面，按当前朝向选择正反面。

## 验收与维护

检视演示由 UE 5.9 在工程副本内以 1600×900、30 帧每秒离屏录制，两个镜头分别演示钥匙和台账。测试用 `-UserDir` 隔离存档，传送到道具前再模拟按键和鼠标输入。跟踪检视状态、镜头方向、门锁、来电和存档标志，确认六楼阅读没有写入一楼收集记录。

在 1280×720 的补测中，水平、竖直各连续旋转约 507°，玩家镜头朝向保持不变。Z 复位后两轴与零位的偏差均小于 0.001°。把台账从下方翻到背面再按 V，显示报修回单。滚轮连续放大停在 1.36 倍。

本页其余截图来自 UE 5.9 的游戏视口，分辨率为 1280×720 和 1920×1080。验收在工程副本内进行，包含自然触发的来电、菜单蓝图导航和直接设置角色状态的查表、屏息与失败场景。尚需在窗口内完整复测键鼠操作。

在仓库根目录运行 `python -B ue5-demo/scripts/verify_ui_textures.py`，可离线检查 193 张贴图、设置行与热区、楼层差异及守则排版。`ui_press.py` 定义字体和纸墨效果，`ui_layout.py` 共享布局坐标，`patrol_hud.py` 负责按状态显示巡楼信息。守则和台账正文取自 `ue5-demo/Data/story_floors.json`。

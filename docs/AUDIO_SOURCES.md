# 音频资产版权与来源溯源表（AUDIO SOURCES）

> 本项目全音频管线实行**零手写合成红线**（全库零 `createOscillator`、零 `createBuffer`、零 `getChannelData` 程序化噪音生成）：
> - **真实物理/脚步/机械/电子拟音（37 个 `.ogg`）**：全部采用逐页核验包含 `creativecommons.org/publicdomain/zero/1.0` 声明的 **CC0 1.0 Universal（公有领域）** 真实麦克风录音素材，可免费商用、免署名、允许随开源仓库与安装包分发，经 `art-source/audio/package_cc0_core_sfx.py`、`art-source/audio/package_cc0_vcr_sfx.py` 与 `art-source/audio/package_cc0_sfx_audit.py` 非生成式精准裁剪与响度归一封装。
> - **首页 BGM、1F–7F 3D 空间氛围音（8 个 `.ogg`）与 6 个中式民俗/恐怖氛围核心 SFX**：通过 `flowmusic-cli`（Google Flow Music / Lyria 4）生成并经本地无损裁剪/等功率循环封装。

---

## 一、核心门体、呼吸与生命体征拟音（8 个 · CC0 1.0 Public Domain 真实录音）

| 运行时文件 (`public/audio/sfx/`) | 用途 | 原始作品与作者 | 核验来源链接 | 协议 |
| :--- | :--- | :--- | :--- | :--- |
| `fire_door_hinge.ogg` | 重型钢门慢推门轴沉闷摩擦 | `Door Close Heavy Metal Glass Slow Creak Seal` — LampEight | https://freesound.org/people/LampEight/sounds/402459/ | CC0 1.0 |
| `door_latch_clunk.ogg` | 门扇合拢锁舌落位与闷响 | `door metal industrial hockey shack open close` — kyles | https://freesound.org/people/kyles/sounds/637477/ | CC0 1.0 |
| `flashlight_click.ogg` | 铁壳手电机械按钮开关 | `Flashlight Switch Click` — Ralph0o7 | https://freesound.org/people/Ralph0o7/sounds/690300/ | CC0 1.0 |
| `knock_wood.ogg` | 空心木门敲门 / 门后回敲（单声切片） | `Knocking on Wood Door (1)` — Flem0527 | https://freesound.org/people/Flem0527/sounds/629987/ | CC0 1.0 |
| `cough_behind_door.ogg` | 红灯户门后老者干咳（低通隔门处理） | `Dry Slow Double Cough` — qubodup | https://freesound.org/people/qubodup/sounds/743357/ | CC0 1.0 |
| `cardiac_flatline.ogg` | 濒死倒地闷响 + 医院心电监护停跳长鸣 | `Heart Beat Monitor Flat Line.flac` — qubodup + `impactSoft_heavy_000.ogg` — Kenney | https://freesound.org/people/qubodup/sounds/182700/ · https://kenney.nl/assets/impact-sounds | CC0 1.0 |
| `heartbeat_lub.ogg` | 心跳 S1 听诊器低沉第一心音 | `Loop_SimulatedHeartbeat_Normal.wav` — RavenWolfProds | https://freesound.org/people/RavenWolfProds/sounds/547434/ | CC0 1.0 |
| `heartbeat_dub.ogg` | 心跳 S2 听诊器收束第二心音 | `Loop_SimulatedHeartbeat_Normal.wav` — RavenWolfProds | https://freesound.org/people/RavenWolfProds/sounds/547434/ | CC0 1.0 |

---

## 二、暗室台灯录像带桌 VCR 机械拟音（4 个 · CC0 1.0 Public Domain 真实录音）

| 运行时文件 (`public/audio/sfx/`) | 用途 | 原始作品与作者 | 核验来源链接 | 协议 |
| :--- | :--- | :--- | :--- | :--- |
| `vcr_insert.ogg` | 录像带推入 VCR 仓口机械咬合声 | `S-VHS VTR tape insert & eject` — LukaCafuka | https://freesound.org/people/LukaCafuka/sounds/845461/ | CC0 1.0 |
| `vcr_eject.ogg` | 按下弹仓按钮退带机械声 | `VCR Stop and Eject` — matrixx2k | https://freesound.org/people/matrixx2k/sounds/745242/ | CC0 1.0 |
| `vcr_wrap_case.ogg` | 磁带装进牛皮纸盒 / 轻放木桌声 | `23_INSERTING VHS IN CASE.wav` — gear_clinkz | https://freesound.org/people/gear_clinkz/sounds/613345/ | CC0 1.0 |
| `vcr_rewind.ogg` | 短促录像带高速倒带机械声 | `VHS_Rewind` — telescapes | https://freesound.org/people/telescapes/sounds/837702/ | CC0 1.0 |

---

## 三、全量听审重制：脚步全系、门轴与物理/电子拟音（25 个 · CC0 1.0 Public Domain 真实录音）

> 经全量亲耳听审排雷，彻底替换旧版塑料敲击脚步、浮夸泼水脚步、刺耳高音门轴，以及 19 条带鼓点/乐器/人声残留的拆轨拟音（封装脚本 `art-source/audio/package_cc0_sfx_audit.py`）。

| 运行时文件 (`public/audio/sfx/`) | 用途 | 原始作品与作者 | 核验来源链接 | 协议 |
| :--- | :--- | :--- | :--- | :--- |
| `footstep_concrete.ogg` | 单纯自然室内水泥/水磨石走廊正常步行左步 | `ConcreteFootsteps.wav` — JamGrif | https://freesound.org/people/JamGrif/sounds/554380/ | CC0 1.0 |
| `footstep_damp.ogg` | 单纯自然室内走廊正常步行右步（同源微温差） | `ConcreteFootsteps.wav` — JamGrif | https://freesound.org/people/JamGrif/sounds/554380/ | CC0 1.0 |
| `footstep_creak.ogg` | 单纯自然室内走廊正常步行交替步（零刺耳木板吱呀） | `ConcreteFootsteps.wav` — JamGrif | https://freesound.org/people/JamGrif/sounds/554380/ | CC0 1.0 |
| `stomp_heavy.ogg` | 震亮声控灯厚重靴底踩水泥重跺脚 | `STOMPING with BOOTS on Hard Surface.wav` — KerryPeter | https://freesound.org/people/KerryPeter/sounds/626742/ | CC0 1.0 |
| `stair_ascend.ogg` | 4 步自然渐远水泥脚步串 | `ConcreteFootsteps.wav` — JamGrif | https://freesound.org/people/JamGrif/sounds/554380/ | CC0 1.0 |
| `door_creak.ogg` | 老式木门低沉木质推合吱呀（不刺耳） | `Creaking Door` — BennettFilmTeacher | https://freesound.org/people/BennettFilmTeacher/sounds/473794/ | CC0 1.0 |
| `paper_flip.ogg` | 木夹板抄表纸单页翻页 | `Singular Page Turn.wav` — Flem0527 | https://freesound.org/people/Flem0527/sounds/630019/ | CC0 1.0 |
| `sign_check.ogg` | 抄表签字打钩短划写声 | `Pencil writing on paper (4 strokes)` — ani_music | https://freesound.org/people/ani_music/sounds/632477/ | CC0 1.0 |
| `red_pen_scratch.ogg` | 红笔划涂与批注纸面沙沙声 | `Pencil or Marker writing and scribble on paper` — khenshom | https://freesound.org/people/khenshom/sounds/530190/ | CC0 1.0 |
| `battery_pickup.ogg` | 备用电池装入/扣合脆响 | `Camera SD Card and Battery Inserting and Removing` — justamudkip | https://freesound.org/people/justamudkip/sounds/840869/ | CC0 1.0 |
| `low_battery_warn.ogg` | 复古低电量电子双音衰减提示 | `Low-battery.mp3` — oysterqueen | https://freesound.org/people/oysterqueen/sounds/582986/ | CC0 1.0 |
| `battery_depleted.ogg` | 电量耗尽机械断电开关闷响 | `TV_Switch_Off` — SignatureSoundsOrg | https://freesound.org/people/SignatureSoundsOrg/sounds/872647/ | CC0 1.0 |
| `key_pickup.ogg` | 拾取黄铜钥匙串真实金属清脆碰响 | `Key Pickup` — RealSquink | https://freesound.org/people/RealSquink/sounds/788310/ | CC0 1.0 |
| `unlock_padlock.ogg` | 挂锁钥匙拧转 + 钢梁弹开脆响 | `opening Padlock` — NachtmahrTV + `Opening a steel padlock shackle (Take C)` — ani_music | https://freesound.org/people/NachtmahrTV/sounds/553258/ · https://freesound.org/people/ani_music/sounds/632489/ | CC0 1.0 |
| `breaker_throw.ogg` | 重型工业电闸拉合闷响与合电嗡鸣 | `Switch.Big.Power.wav` — jessepash | https://freesound.org/people/jessepash/sounds/139970/ | CC0 1.0 |
| `rule_violation_buzz.ogg` | 违规警告老式模拟低压蜂鸣 | `buzzer.wav` — Jared_DiCarlo | https://freesound.org/people/Jared_DiCarlo/sounds/581374/ | CC0 1.0 |
| `walkie_squelch.ogg` | 对讲机按键开关静噪电流尾巴 | `Radio Sign Off / Squelch` — JovianSounds | https://freesound.org/people/JovianSounds/sounds/524205/ | CC0 1.0 |
| `locked_iron_rattle.ogg` | 铁门被反锁拽动把手与门框晃响 | `door metal heavy knob open close rattle.flac` — kyles | https://freesound.org/people/kyles/sounds/453963/ | CC0 1.0 |
| `locked_wood_rattle.ogg` | 木门被反锁拧晃门把手咔哒声 | `RattlingLockedDoor.mp3` — shelbyshark | https://freesound.org/people/shelbyshark/sounds/444704/ | CC0 1.0 |
| `door_thud_behind.ogg` | 门后沉重隔门闷撞声 | `Banging On Door` — danielthebanana4 | https://freesound.org/people/danielthebanana4/sounds/550427/ | CC0 1.0 |
| `scratch_behind_door.ogg` | 门后/衣柜外指甲刮抓木面声 | `Clawing or Scratching at wood` — Wigglesworth | https://freesound.org/people/Wigglesworth/sounds/830466/ | CC0 1.0 |
| `deadbolt_click.ogg` | 门后金属反锁舌落锁咔哒声 | `Locking Metal Deadbolt on Wood Door` — steeltowngaming | https://freesound.org/people/steeltowngaming/sounds/537740/ | CC0 1.0 |
| `wardrobe_toggle.ogg` | 铁皮衣柜门开关闷响与金属轻颤 | `Door opening and closing (locker door at work)` — giddster | https://freesound.org/people/giddster/sounds/661996/ | CC0 1.0 |
| `radio_cutoff.ogg` | 老收音机沙沙雪花底噪被机械按键掐断 | `Radio receiver on/off` — LukaCafuka | https://freesound.org/people/LukaCafuka/sounds/753402/ | CC0 1.0 |
| `meter_arc_jolt.ogg` | 高压电表箱电火花打火 + 电弧滋啦声 | `Electric zap.wav` — michael_grinnell + `Zapping - High Voltage Electricity Buzz Isolated` — el_boss | https://freesound.org/people/michael_grinnell/sounds/512471/ · https://freesound.org/people/el_boss/sounds/740198/ | CC0 1.0 |

---

## 四、中式民俗氛围配乐、全楼 1F–7F 空间声场与民俗异响（Flow Music · Lyria 4）

- **首页恐怖循环配乐**：`src/assets/audio/title_bgm_404.mp3`（脚本 `art-source/audio/transform_title_bgm.py`）
- **1F–7F 全楼 3D 空间声场（8 轨）**：`public/audio/f1_duty_tenement_loop.ogg`、`f2_damp_bath_loop.ogg`、`f3_courtyard_rain_loop.ogg`、`f4_paper_ritual_loop.ogg`、`f5_mourning_hall_loop.ogg`、`f5_costume_rack_cue.ogg`、`f6_404_radio_opera_loop.ogg`、`f7_rooftop_hv_loop.ogg`（脚本 `package_1f_4f_spatial_audio.py`、`package_5f_7f_spatial_audio.py`）
- **保留的 6 个民俗与恐怖氛围核心 SFX**：`corridor_hum_loop.ogg`（历史保留文件，运行时 `ambientAudio.ts` 已停用常驻嗡嗡低频底噪，改由动态重低音心跳接管压迫感）、`door_transition_bed.ogg`（过门暗调转场铺底）、`ghost_whisper.ogg`（耳畔诡异低语）、`wardrobe_sniff.ogg`（衣柜门缝贴近嗅探）、`horror_sub_impact.ogg`（突发低频重击）、`opera_shriek_stinger.ogg`（中式民俗戏腔尖啸）（脚本 `art-source/audio/package_sfx_bank.py`）

---

## 五、1999 胶片电影开场动画（102.0s）母带配乐与新增实录拟音（Flow Music + CC0 1.0）

> 混音脚本：`art-source/opening_cinema/audio/mix_opening_audio.py` → 母带 `art-source/opening_cinema/audio/opening_master_mix.wav`（48kHz 立体声，EBU R128 `-14.0 LUFS` / `-1.0 dBTP`），复用上文已有 `public/audio/` 资产（`f6_404_radio_opera_loop.ogg`、`f3_courtyard_rain_loop.ogg`、`f1_duty_tenement_loop.ogg` 与既有 CC0 脚步/咳嗽/电弧/门锁/翻纸拟音），并新增以下经逐页核验的 Flow Music 分轨配乐与 CC0 1.0 真实拟音：

### 5.1 开场电影定制配乐（Flow Music · Lyria 4，D 小调，已分轨剥离鼓轨）

| 源母带与分轨 (`art-source/opening_cinema/audio/`) | 用途 | Clip ID | 模型与处理 |
| :--- | :--- | :--- | :--- |
| `stems_corridors/corridors_45455afb_{other,bass}.m4a` | 第一幕火夜二胡大提琴悬疑张力、第二幕雨夜失联哀歌、第四幕台灯亮起余韵 | `45455afb-aee3-4648-b0e6-aa6a5f061490` | Flow Music Lyria 4，`fmusic stems` 彻底剥离 `drums` 轨 |
| `stems_take2/cold-room-hush_30f69533_{other,bass}.m4a` | 第二幕值班室内疚氛围、第三幕夜班办公室冷清稀疏立式钢琴铺底 | `30f69533-1c4a-495c-b40a-d0130ad5ac24` | Flow Music Lyria 4，`fmusic stems` 彻底剥离 `drums` 轨 |

### 5.2 开场电影新增实录拟音（12 个 · CC0 1.0 Public Domain 真实录音）

| 混音轨道用途 | 原始作品与作者 | 核验来源链接 | 协议 |
| :--- | :--- | :--- | :--- |
| 第一幕中元节倾盆暴雨外景与闷窗雨声 | `Heavy rain with thuder` — dersinnsspace | https://freesound.org/people/dersinnsspace/sounds/435222/ | CC0 1.0 |
| 第一幕远雷滚鸣与第二幕清晨冷雨 | `Rain and distant thunder` — richwise | https://freesound.org/people/richwise/sounds/478645/ | CC0 1.0 |
| 第一幕楼道起火轰鸣主层 | `Stove door open, interior ambience, door close` — peridactyloptrix | https://freesound.org/people/peridactyloptrix/sounds/213345/ | CC0 1.0 |
| 第一幕木质火星噼啪燃烧细节 | `fire crackling, fireplace, BBQ` — AlexanderChe | https://freesound.org/people/AlexanderChe/sounds/410404/ | CC0 1.0 |
| 第一幕林素秋绝望急促拍打住户铁门 | `banging on door, table, wood, metal, desk.` — HenryHardhat | https://freesound.org/people/HenryHardhat/sounds/822460/ | CC0 1.0 |
| 第三幕单元防盗铁栅门重重合拢闷响 | `Door Smash 3` — qubodup | https://freesound.org/people/qubodup/sounds/218888/ | CC0 1.0 |
| 第三幕销户单钢笔落笔沙沙特写 | `Pen Writing on Paper.mp3` — Coonick | https://freesound.org/people/Coonick/sounds/235669/ | CC0 1.0 |
| 第一幕红章闷响与第四幕档案纸箱落木桌闷响 | `BoxDropx4.wav` — deoking | https://freesound.org/people/deoking/sounds/411678/ | CC0 1.0 |
| 第四幕暗室木椅向后拖拉地面刮擦声 | `Wooden Chair Dragged Across Floor 3_3` — Joao_Janz | https://freesound.org/people/Joao_Janz/sounds/485145/ | CC0 1.0 |
| 第四幕落座木椅轻响 | `Wooden chair, slide scrape on wood floor.wav` — SpliceSound | https://freesound.org/people/SpliceSound/sounds/188204/ | CC0 1.0 |
| 第四幕 `96.20s`（帧 2309）老式台灯开关清脆咔哒声 | `Desk Lamp.wav` — husky70 | https://freesound.org/people/husky70/sounds/157858/ | CC0 1.0 |
| 第一幕午夜电表走字机械细响与第二/三幕夜班挂钟滴答 | `Mechanical alarm clock is ticking (SLAVA).wav` — ST303 | https://freesound.org/people/ST303/sounds/171043/ | CC0 1.0 |


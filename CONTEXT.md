# 《幸福里 404：夜间抄表守则》项目上下文（CONTEXT）

> 最后扫描确认：2026-12-26（基于 `v3.0.0` 生产构建、全量 `npm run check`、Godot 4.8 1:1 原版验收与 UE 5.9 Lumen/Nanite 1F 垂直切片验收）。

## 1. 项目是什么
- **定位**：第一人称复古 540p《恶魔轮盘》像素 3D · 录像带戏中戏 · 中式民俗规则怪谈恐怖游戏，并拓展《幸福里 404：百鬼夜签》无限人数纯第一人称联机大沙盘、Godot 4.8 Forward+ 高画质双模式客户端与 UE 5.9 Lumen + Nanite《P.T.》级 1F 可玩垂直切片（仓库名 `xingfuli-404`，当前 `package.json` 版本 `3.0.0`）。
- **背景与主角**：1999 年 11 月 27 日深夜 `00:05`，供电所临时抄表员**陈默**（老周徒弟）手持老旧铁壳手电与木夹板，在凌晨 `05:55` 前巡查即将拆迁的幸福里 4 号楼（1F–7F），完成抄表并追查老周失联及 404 室火灾真相。
- **核心设定**：「楼是认纸的」——纸上签过谁的名字，楼就留谁。

## 2. 技术栈
- **前端与 3D 引擎**：`React 19` + `TypeScript 7` + `Three.js 0.187`（WebGL2 + `960×540` 清晰像素缓冲 + 16 级色深量化 + 4×4 Bayer 棋盘抖动 `ANALOG_HORROR_FILM_SHADER` + `pixelMaterialPass` 轻量化材质与文本贴图防断笔画保护）+ `Tailwind CSS v4` + **100% 零手写合成真实音频体系**（Flow Music `title_bgm_404.mp3` + 1F–7F 8 套空间氛围 `.ogg` + 43 套局内/VCR `.ogg`，其中物理拟音与 VCR 机械音均为逐页核验 CC0 1.0 真录音，见 `docs/AUDIO_SOURCES.md`）+ SIL OFL《钟齐志莽行书》油漆艺术墙字（`WallPaintBrush.woff2`，见 `docs/FONT_SOURCES.md`）+ `Vite 8` + `vite-plugin-pwa`。
- **资产制作链**：`Blender 4.5.17` 无头脚本（`art-source/blender/scripts/` → `public/models/*.glb`，共 **58** 套 90 年代道具 + 陈默 5 指第一人称双臂 + 林素秋 GLB，其中 60 套场景/家具/墙壳/女鬼 GLB 经 `scripts/optimize-pixel-glbs.mjs` 源头剥离冗余 PBR 辅助贴图并采用 `EXT_texture_webp` + 无损 `EXT_meshopt_compression`，全库仅 `6.24 MB`；另含离线 EEVEE Next 实拍 100% 纯第一人称过场影片 `public/video/tape_corrupt_intro.webm` 仅 `631.1 KB`）+ Python 贴图生成（`scripts/generate_immersion_decals.py` → `src/assets/textures/decals/`）。
- **桌面端与 CI**：`Electron 35.7.5` + `electron-builder 26.18.0`（Windows NSIS 安装程序 `Xingfuli404-Setup-latest.exe` + `.blockmap` 差量自更新 + WSH GUI 安装进度窗）、Node 原生 `node:test` + `tsx --test`、GitHub Actions（`.github/workflows/build-windows-exe.yml`、`deploy.yml`）。

## 3. 核心玩法
- **单层主循环**：启动强制预载片头（首帧自动播 BGM）→ 极简主菜单（未完成教程含更新后恒把「新手教程」置顶在「开始巡楼」上方，通关后持久化隐藏）→ 540p 暗室台灯木桌（走近落座开台灯，挑对应清晰录像带插入 VCR）→ 两段式入楼过场（Stage A 纯 2D 像素侧摔躺地睁眼 + 中央受损马赛克无限兜底至后台 3D 完成编译与 6 帧 GPU 暖帧 → Stage B 1.85s 真实 3D 贴地歪斜缓缓撑地起身；无传统楼梯与身后大门）→ 探索安全期（首次查表/拉闸前暂停女鬼与禁忌）→ 搜屋找铜钥匙 → 按 `E` 开电表箱特写核对（正常表 `E` 签字，异常表 `Q` 拒签，**签错异常表立即触发鬼脸突脸判死**，死亡回桌拔带倒带包好重插）→ 找到配电间按 `E` 拉闸（4F 需先副后主双闸链）→ 本盘录像带自动 `END OF TAPE` 封存退仓回暗室换下一层磁带（7F 查完总表决定三结局）。
- **规则与异常**：6 条守则 + 12 种民俗异常（白事挽联、猫眼反窥、红绣花鞋、404 门缝鬼手、电弧疯转、倒转渗灰、黑印假通知；以及红灯按 `F` 关灯静立后 `Space` 跺脚、戏腔低头盯地、停电找红灯户按 `R` 敲门核验）。
- **女鬼与躲避**：女鬼**林素秋**带 35 骨次级物理，在拐角窥视、可主动推门追捕并具 0.14s 瞬灭闪退；靠近屋内衣柜或走廊铁柜按 `E` 躲入自动熄灯，被追至柜外窥探时须按住 `Space` 屏息。
- **叙事与三结局**：何所长 CH-04 非阻塞对讲机（奔跑中亦支持 `1/2/3`/沉默分支）+ 老周 6 页笔记 + 7F「四〇四 · 全楼总表」抉择，通向三结局：`normal`（侥幸下班）/ `true`（404 结案）/ `hidden`（顶替），解锁 `localStorage` 持久异常图鉴。

## 4. 现在做到哪了
- **已发布基线（`v3.0.0`，推送 `main` 触发自动发版；UE 5.9 Lumen + Nanite《P.T.》级 1F 可玩垂直切片 + 增量 `-NullRHI` 零烤机与 Colab 云端资产管线 + Godot 4.8 1F 叙事阻断/透空窗景与原版 1:1 还原）**：
  - **UE 5.9 Lumen + Nanite《P.T.》级 1F 可玩垂直切片（`ue5-demo/`，`v3.0.0`）**：16m L 形 1999 筒子楼走廊（10 套 95,914 面走廊模块 + 13 套 1999 杂物与正字中文民俗贴花 + 2K/4K 照片扫描 PBR + 水磨石镜面水洼与菲涅尔/SSS 着色器 + MPFB2 第一人称手电与冷月光林素秋初见），落地 11 个 0 错原生蓝图（四户电表 `[1]/[2]` 核销/异常电弧、7s 红灯禁忌、L 翼拉闸、窗外暴雨双闪远雷与动态心跳，共 389 资产），Zen/DDC 锁定 `E:\UE_DDC` 护盘；`.gitignore` 屏蔽重型二进制缓存与下载素材，仅入库轻量可复现源码与脚本。
  - **UE 增量零烤机模式 × Google Colab Ultra/Pro 重算力资产卸载流水线（`ue5-demo/colab/`，`v3.0.0`）**：`build_pt_demo.py` / `run_build_demo.ps1` 落成 `Saved/build_cache.json` 哈希增量跳过（默认 `-Mode incremental` + `-NullRHI` 0% GPU，停用自动截屏，按需 `-Shot 1` 单拍）与 `ColabDrops` 自动合入；新增 2 套 Colab 笔记本（Hunyuan3D-2 高模、Real-ESRGAN 4K PBR、Linux Blender OptiX/CUDA 烘焙）与本地一键校验导入脚本 `import_colab_bundle.ps1`。
  - **Godot 4.8 客户端 1F 建筑真实感、四面雨夜窗景与原版 1:1 还原（`godot-client/`，`v3.0.0`）**：新增 14 套 1999 本土叙事物理阻断、10 扇真透空钢窗与统一四面 3D 雨夜小区外景（58 套免费 CC0 模型 + Layer 3 零串光隔离），修复 1F 北穿廊隐藏 `DistrictWorld` 碰撞阻塞；全量导出原版真相源并逐像素复刻原版监控风主菜单、异常档案、21 项系统设置、4 幕开场电影、老周红蓝批注守则、4 户电表特写、对讲机 `1/2/3` 分支与三结局结算（100% 零删除既有资产）。
- **既有里程碑（`v2.25.0`；102s 全真 3D 开场电影 + 实体 `00 · 序章` 带 + 《百鬼夜签》纯第一人称无限人数联机大沙盘 + Godot 4.8 Forward+ 高画质双模式客户端）**：
  - **102 秒全真 3D 电影级开场动画 × 实体 `00 · 序章` 录像带无缝交棒（`v2.25.0`）**：基于 MPFB2 真人解剖骨骼 + Blender 4.5 EEVEE Next 实拍 4 幕 22 镜 540p Bayer 20 阶抖动电影（`public/video/opening_cinema_1999.webm` 23.37 MB + Flow Music / CC0 1.0 音轨），首启跳过主菜单直播并在 `96.20s` 开灯帧无缝叠化交棒至暗室木桌实体 `00 · 老周 11.24 失联实录` 录像带。
  - **《幸福里 404：百鬼夜签》无限人数纯第一人称联机大沙盘（`v2.25.0`）**：`src/multiplayer/` 纯 TS 权威核心 + 零依赖 WS 服务端 `desktop/multiplayerServer.cjs`（Electron 一键开房）+ 活人 4 职业 / 阵亡即时转生鬼 4 职业 + 强制云端 LLM 鬼脑总指挥 + 3D 空间语音与 VoiceVault 盗声库 + 极简大白话大厅与 136×136 街区简图（Wave 3 全面回归纯第一人称 540p 渲染，双端 E2E 130.2 FPS 0 错）。
  - **Godot 4.8 Forward+ 高画质统一客户端（`v2.25.0`）**：`godot-client/` 统一 1F–7F 单机与联机双模式，100% 保留既有 63 套 Blender GLB、原 3D 剥落墙皮/天花板、44 张民俗贴花与 51 条 `.ogg` 音效，支持 `F2` 实时切换原生 Forward+ 与 540p 复古像素；1F 全面对标《港诡实录 / 甜蜜家园》级高对比光影（AgX + SSR 水洼倒影 + 23 套 Poly Haven 扫描资产 + 10 套 AmbientCG 漏水贴花 + 老式手电光学投影 + MPFB2 真人解剖高精手/2K 老手电），并换装极简 1999 监控风标题页/HUD 与 1F 零弹窗 5 步沉浸式新手教程（RTX 4060 实拍 8 图 0 错 0 警）。
  - **首页恐怖氛围重构 + Wave 4 十项实测精修（`v2.24.0`）**：① 首页解除双层黑幕释放右侧 4 套 1999 实景明暗张力，移除启动自动焦框，新增 `REC · VHS-SP · CH-04` 监控顶栏、四角 CRT 观景框、血雾呼吸、慢扫追踪纹与血漆竖标主菜单；新玩家「新手教程」恒置顶，已通关老玩家在右下角呈现红胶带+「复训」红章的微斜「老周留档·重温新手教程」便签；② Stage A 播片期间延后挂载 `Corridor3DScene` 实现 61.4 FPS 零卡顿，定格躺地中央马赛克后再静默暖帧；③ 重制 100% 纯第一人称 240 帧 Blender 过场（`631.1 KB` VP9 + `LinSuQiuRig` 35 骨自定义自然垂臂慢行步态）；④ 通关新增 2.3s 第一人称眩晕侧摔晕倒在地+零重渲染渐黑退场再回暗室桌；⑤ `fpArmsEngine.stepSprintStamina` 根除 0 体力按住 `Shift` 的 20Hz 双手剧烈抖动 + `walk↔run` 步态相位同步；⑥ 重制 CC0 1.0 单纯室内走路脚步声、停播常驻嗡嗡低频底噪、升级随心率指数放大的重低音炮「通通通」心跳。
  - **GLB 源头瘦身 69.4% + Blender 实拍 7 镜头电影过场（`v2.23.0`）**：① 新建 `src/scene/gltfLoaderFactory.ts` 统一给 5 处 GLB 加载器接入 WASM `MeshoptDecoder`，通过 `scripts/optimize-pixel-glbs.mjs` 剥离 60 套场景/家具/墙壳/女鬼 GLB 的 311 张冗余法线/粗糙度贴图并压缩为 540p WebP + 无损 `EXT_meshopt_compression`（`16.18→4.95 MB`、全库 `17.47→6.24 MB`、6F 贴图加载提速 3.2× 至 2.50s，140+ FPS，由 `glbOptimization.test.ts` 静态锁死）；② 编写 `art-source/blender/scripts/render_corrupt_tape_cutscene.py` 直接用游戏真模型与民俗贴花离线实拍 240 帧（10s）7 镜头 3D 恐怖过场压成 `831.5 KB` VP9 WebM，接入 `TapeCorruptIntroOverlay.tsx`（视频时钟硬锁 7 幕台词/音效/硬切磁头撕裂，片尾定格躺地睁眼 + 正中央受损马赛克无限兜底后台 6 帧暖帧，支持 `Space` 跳过）并升级 Stage B 为 2.6s 三拍惊魂环顾 3D 站起。
  - **主菜单新手教程三段逻辑 + 540p 清晰像素风防断笔画 + 两段式受损磁带入楼过场（`v2.22.1`）**：① `MinimalTitleScreen.tsx` + `titleMenuNav.ts` + `App.tsx` 恢复「新手教程」，未完成过 6F 序章（含版本更新后）恒在「开始巡楼」上方首项，通关后由 `xingfuli404.prologue.v2` 持久化隐藏，点击「开始巡楼」不再劫持进序章；② `pixelRetroEngine.ts`/`postProcessEngine.ts`/`tapeDeskScene.ts` 全线升至 `960×540`（16 级色深 + 0.78 Bayer 抖动），`pixelMaterialPass.ts` 与 `corridorTextures.ts` 对 `clipboard_left`、门牌、物业通知栏与 7 盘磁带标签/盒套/托盘保留 `LinearMipmapLinearFilter` + `magFilter=NearestFilter` + 高对比加粗字形，中远距清晰无断笔画；③ 新增零 GPU 抢占的纯 2D 像素过场 `tapeCorruptIntroEngine.ts` + `TapeCorruptIntroOverlay.tsx`（侧摔躺地睁眼凝视前方 + 正中央动态受损马赛克无限等待后台就绪）与 `Corridor3DScene.tsx` 6 帧 GPU 暖帧门禁 + 1.85s 真实 3D 缓缓起身，彻底消除入楼卡顿（RTX 4060 实测站起后 102.9 FPS，Max 18.3ms，0 错误）。
  - **《恶魔轮盘》像素化底座 + 超大油漆艺术墙字 + 暗室台灯录像带桌（`v2.22.0`）**：全楼道与暗室桌统一 `480×270` 粗像素缓冲 + 12 级色深断层 + 强 4×4 Bayer 棋盘抖动 + 剥离 `normalMap`/`bumpMap`/`aoMap` + 停用第一人称双腿仅留 5 指双臂（6F **165.5 FPS**）；引入 SIL OFL《钟齐志莽行书》（108.4 KiB）把走廊绿牌改为 `2.55×1.05m` 透明垂流油漆墙字；新建启动 3 幕片头+强制预载条（桌面首帧自动播 BGM）、极简主菜单 `MinimalTitleScreen` 与 270p 暗室走近落座开灯选带闭环（开局插带 / 死亡拔带倒带重包 / 过关自动 `END OF TAPE` 退仓换带）；彻底移除 1F–7F 楼梯/出口灯箱与 1F 身后大门；修复 6F 序章 404 女鬼 BFS 阻塞与消失死锁，并亲耳试听重制 25 条瑕疵音效为 CC0 1.0 真录音（共 51 轨 `.ogg` 全解码 0 错）。
  - **全量 44 个局内音效 100% Flow Music 真实样本化（`v2.21.0`）**：将 `src/audio/ambientAudio.ts`（2,234→861 行）彻底重构为纯样本 Web Audio 播放引擎，通过 `flowmusic-cli`（Lyria 4，8 套母带分轨听审）与 `package_sfx_bank.py` 封装 **39 个**真实 `.ogg` 入库 `public/audio/sfx/`（仅 363.8 KiB，涵盖 50Hz 走廊底噪、脚步/跺脚、纸笔签字、手电/电闸/门锁、门后异响、贴耳低语、衣柜嗅探、老者咳嗽、独奏二胡戏腔尖啸、心跳双拍与心电停跳），`sfxManifest.test.ts` 静态锁死零 `createOscillator`/零手写噪音，真 GPU Chromium 47/47 `.ogg` 全轨解码 0 错通过。
  - **1F–7F 全楼 100% Flow Music 3D 空间声场与背身突变异响（`v2.19.0`–`v2.20.0`）**：通过 `flowmusic-cli`（Lyria 4 + `fmusic_stems` 剥离鼓轨）生成 **8 套**无鼓 `.ogg` 资产入库 `public/audio/`，覆盖 1F–7F 共 **13 处**空间声源（1F 传达室/101 堂屋、2F 205 双门澡堂/204 收音机、3F 天井暴雨/总配电房、4F 401 烧纸盆/405 断头纸人/404 观察室、5F 501 灵堂、6F 404 AM 戏腔收音机、7F 高压台/水箱泵房），由纯函数 `spatialAudioEngine.ts` + 零合成播放器 `spatialSoundscape.ts` 驱动真实立体声像、单/多门低通隔音、阶段压迫递进与 4.5s 冷却背身定向提示（含 `inner_altar`、`costume_rack`、`paper_effigy` 等），60Hz 零堆分配。
  - **1F–7F 全楼 100% 90s PBR 实景覆盖**：全楼 7 层独立可变拓扑（含 1F 一字筒子长廊与双向单元大门/门外封闭门廊、2F `13×13` 八房多环、3F 四合天井漏雨黑井、4F `13×13` 双环套 S 形迷宫与双钥匙/先副后主双闸链、5F 中轴 501 灵堂与 505 戏服双库、6F 错位双环与 404 焦黑遗物室、7F 雨夜露天屋面/水箱泵房/高压控制台），累计 `FURNITURE_DIMENSIONS=47`、`PROP_MODEL_TOTAL_COUNT=58`，均通过空间防穿墙、双向门扇扫掠与两阶段物理 BFS 校验。
  - **全楼阶段递进恶化与背身静默突变**：`propProgressionEngine.ts` + `propProgressionRig.ts` 覆盖 1F–7F 共 **21 类** 响应道具（4 阶段 55/20/25% 进度 + `powerRestored` 置 stage 3，含 405 断头纸人/505 空袖戏服架正视锁定与背身静默转向、501 灵案烛焰转血红、404 红盘收音机脉冲、7F 双警灯爆闪；零新增动态光源、60Hz 零 GC）。
  - **陈默第一人称全身感与门/墙体统一**：接入 `char_chenmo_fp_arms.glb`（7 动作 + 透镜锚点光束对齐）与 `char_chenmo_fp_legs.glb`（4 动作 + ±38° 死区跟转 + 贴墙收拢）；全楼门牌随门扇转动、门边短墙与门楣统一墙壳同源墙皮材质（方案 A）、全楼所有门（房门/单元门/楼梯防火门/电表箱门）均按触发者位置双向往对面摆开。
  - **核心引擎极致性能优化**：60Hz 稳态追逐帧 10.13 µs（GC 降 104×）、摆门最坏帧 13.87 µs（GC 降 38×）、2F 冷编译提速 36.7×、碰撞与射线加速 44–55×。
  - **体验与分发**：首页 16:9 电压轮播 + 82.27s 暗黑 BGM 循环、精简单屏 `SettingsModal`（折叠高级设置）、Windows Electron NSIS 安装包 + `.blockmap` 差量更新与失败自动回滚。
- **`v2.18.1` 补丁修复与验收（`ed52841`）**：
  - **楼梯防火门双向推门符号修复**：`doorGeometry.ts` 新增 `computeSignedDoorAngle`（强制 `Math.abs(openAngle)` 防止负常量反转）；`Corridor3DScene.tsx` 修复 4 处手动推楼梯门角度与射线聚焦框错位（保留 4904 行过场动画不动），补齐 1F–7F 双向单测并经真 GPU 走廊侧 + 楼梯间内侧双方向实机验证。
  - **4F 两处遗留坐标修复**：`bat-4f-3` 迁入 401 里屋 `B` 内部 `(3,11)` 零碰撞处；`04` 敲门点迁至 `(10,3)` 并挂 `wall:'S'`（贴 `(10,4)='#'` 实墙，正对 404 观察室生成真实「404 室」可试推/可敲假门）。
  - **真 GPU 全楼视觉验收与截图刷新**：完成 1F 单元门/电表箱镜像铰链/门边墙皮/楼梯防火门、4F 新假门、5F 501 灵堂、6F 404 血光廊与 7F 水箱房/天台目视验收，刷新 `docs/screenshots/` 中 7 张新版截图。

## 5. 关键决策和为什么这样定（勿重复发问）
1. **坚持 Three.js + React + Electron，不换 Unity/Unreal**：纯函数引擎、HUD 与差量桌面端体系已成型且包体轻量化，换引擎等于推翻重写全部代码与分发链路。
2. **零高频重渲染隔离**：60Hz rAF 与 20Hz 固定步长严禁调用 `CorridorPreview` 的 `useState`；高频状态统一走 `gameStore.ts` / `playerPoseStore.ts` + HUD 量化订阅。
3. **纯函数内核与 3D 渲染分离**：`src/utils/*.ts` 保持零 React / 零 Three.js 依赖以支持 `tsx --test` 毫秒级单测；门碰撞统一走 `doorGeometry.ts`，准星交互统一走 `interactionFocus.ts`，严禁破坏 `document.body.dataset` 探针键名。
4. **3D 零卡顿红线**：静态合批 + 共享 GLB 模板保护 + `sceneWarmupEngine.ts` 启动预编译；调色统一走 GPU shader uniform，禁止全屏 CSS `filter` 和运行时开关灯光 `castShadow`。
5. **硬核无小地图设计**：v2.4.0 起永久移除雷达小地图，改用 3D 搪瓷门牌、墙面油漆路标、安全出口灯箱导视。
6. **公网仅做下载着陆页 + 自研差量更新**：仅 Electron 与 `localhost` 可直接游玩，避免公网低配浏览器掉帧毁体验；Windows 仅产 NSIS 安装程序（已下线便携版），沿用自研 `.blockmap` 状态机而不用 `electron-updater` 双状态机冲突；发版仅靠修改版本号后推送 `main`，严禁擅自 `git push` 或手动打 tag。
7. **固定核心叙事与角色**：主角陈默、老周、何所长、林素秋、小蒋、齐师傅；保留 4 幕开场、6 页老周笔记、`MASTER_METER_ID = 'meter-7f-master'` 与三结局架构。

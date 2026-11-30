# 幸福里 404：夜间抄表守则

> **v2.4.3** · 第一人称复古 3D 像素风 · 中式民俗规则怪谈恐怖游戏  
> **技术栈**：`React 19` · `TypeScript` · `Three.js` · `Tailwind CSS` · `Web Audio API` · `Vite` · `Electron` · `PWA`  
> **在线游玩**：[waitaoxiao985.github.io/scare_game](https://waitaoxiao985.github.io/scare_game/)  
> **最新发布**：[web-2.4.3 网页补丁](https://github.com/waitaoxiao985/scare_game/releases/tag/web-2.4.3)  
> **Windows 桌面版**：[下载绿色免安装 .exe / Setup.exe](https://github.com/waitaoxiao985/scare_game/releases/latest)

1999 年 11 月 27 日深夜零点，你作为城南供电所临时抄表员，手握接触不良的铁壳手电与一册《夜间抄表与巡楼守则》，必须在凌晨六点前完成即将拆迁的 **幸福里 4 号楼（1F–7F）** 夜间抄表任务——照着夹板上写的做，别自己拿主意。

这一次，七层楼不再共用一条走廊：每层都有独立的大型楼体拓扑、可推开的房门与藏在屋内的秘密。你要在停电的老楼里找钥匙、拉配电闸、核对会疯转或倒转的电表，并在女鬼巡廊时钻进衣柜，透过百叶门缝屏住呼吸。

---

## 目录

- [最新更新](#最新更新)
- [实机截图](#实机截图)
- [Windows 桌面版](#windows-桌面版)
- [核心循环](#核心循环)
- [七层巡楼](#七层巡楼)
- [规则与异常](#规则与异常)
- [玩法系统](#玩法系统)
- [技术亮点](#技术亮点)
- [操作指南](#操作指南)
- [快速开始](#快速开始)
- [常用脚本](#常用脚本)
- [项目结构](#项目结构)
- [调试参数](#调试参数)
- [性能与兼容性](#性能与兼容性)
- [部署](#部署)
- [常见问题](#常见问题)
- [版本记录](#版本记录)

---

## 最新更新

### v2.4.3 · 网页补丁：加载卡顿、关灯黑帧与流畅度

- **修复 68% 加载卡死**：根因是旧预热用 `renderer.compile()` 编译了「直出画布」的着色器变体，而实际渲染走 `EffectComposer` 的 RenderTarget（线性空间、无色调映射），真正需要的变体从未被预编译，首次 `composer.render()` 仍会阻塞数秒。现改为先绑定 composer 写缓冲，再用 `compileAsync` 按场景分组分片预编译，并单独编译泛光 / 胶片颗粒 / 输出等后期材质。
- **修复关手电瞬间黑帧**：原因是灯丝亮度被 `warmupFactor × intensityMultiplier` 瞬间乘成 0，把 0.7s 的余辉衰减直接抹掉。新增 `computeFlashlightTransition()` 纯函数，在 0.36s 灯丝冷却期内保留最后一次点亮的锥体形态，并同步驱动暗适应，关灯后是平滑余辉 + 同步暗适应，不再有黑屏下坠与随后回弹。
- **降低场景构建阻塞**：楼层架构、道具、贴图上传、着色器预编译全部改为分帧切片；`buildBatchedFloorArchitectureAsync()` 让 35m 楼层合批不再一次性占满主线程；进度条改为 RAF 插值并带静默期缓慢爬行，任何阶段都不会看起来冻住。
- **画质档位与默认值**：默认画质改为 `medium`，三档预设完整接通 DPR、阴影贴图尺寸、湿地面着色器精度、泛光强度与分辨率、体积光双层锥、尘埃绘制比例；高档 DPR 上限由 2.0 收紧到 1.75。
- **合批与阴影裁剪**：新增 `propBatchUtils.ts`，衣柜 35→≤10、电表 32→≤15、怨灵约 45→≤14 个 mesh；墙体、门扇、柜体、鬼体保留投影，铝盘 / 百叶 / 锁具 / 发丝等小件关闭投影，视觉无损。
- **环境反射贴图提速**：IBL 由 `RoomEnvironment`（重建房间场景 + 6 面立方体渲染 + 256px PMREM 卷积）改为 32×16 程序化等距柱状渐变，观感一致但启动省下约 1.7–3s。
- **设置新增实时 FPS**：设置弹窗内可开启实时帧率与帧耗时显示，方便自行核对流畅度。

> 本补丁仅更新网页端与源码，**Windows .exe 未重新打包**，桌面版仍为 v2.4.2。

### v2.4.2 · Windows 桌面版、单机设置与 PWA

- **Windows 桌面客户端**：新增 Electron 打包流程，GitHub Actions 在推送 `v*` 标签时自动产出 **绿色免安装版 .exe** 与 **安装版 Setup.exe**，无需本机安装 Node.js。
- **PC 系统设置**：新增 1999 客户端风格设置弹窗——渲染品质（流畅 / 标准 / 极高）、FOV `60–88`、鼠标灵敏度、反转 Y 轴、主音量、全屏切换与退出桌面版。
- **PWA 离线安装**：接入 `vite-plugin-pwa`、Web App Manifest、Service Worker 与 1999 复古 404 应用图标；Chrome / Edge 可直接安装为独立窗口并从缓存离线启动。
- **桌面端细节**：自定义 `app://` 安全协议、单实例锁、隐藏菜单栏、`F11 / Alt+Enter` 全屏、桌面版退出按钮。
- **3D 预热与女鬼首帧**：保留 6 阶段预热、女鬼材质与着色器预编译，首次进楼和首次遭遇女鬼不再卡顿。
- **无缝世界坐标湿地面**：保留世界空间 FBM 水渍与积水 PBR，避免平铺贴图露出重复圆纹。

> v2.4.0 / v2.4.1 的七层独立拓扑、可进入房间、钥匙/配电闸/衣柜躲鬼、规则引擎、持久档案、湿地面与环境动态均完整保留。

---

## 实机截图

| 标题封面（桌面版入口） | 1999 CRT 场景预热 | 1F 井字双环廊 |
| :---: | :---: | :---: |
| ![标题封面](docs/screenshots/title.png) | ![场景预热](docs/screenshots/scene_warmup.png) | ![1F 井字双环廊](docs/screenshots/corridor_entry.png) |

| 4F S 形折返迷宫 | 5F 白事层 | 6F 404 回廊 |
| :---: | :---: | :---: |
| ![4F S 形折返迷宫](docs/screenshots/corridor_patrol.png) | ![5F 白事层](docs/screenshots/floor5_mourning.png) | ![6F 404 回廊](docs/screenshots/floor6_404.png) |

| 7F 天台机房群 | 电表特写核对 | 异常档案与 404 调查卷宗 |
| :---: | :---: | :---: |
| ![7F 天台机房群](docs/screenshots/floor7_rooftop.png) | ![电表特写核对](docs/screenshots/meter_box.png) | ![异常档案](docs/screenshots/archive.png) |

| 《夜间抄表守则》夹板 | 衣柜躲鬼 · 百叶门缝窥视 | PC 系统设置 |
| :---: | :---: | :---: |
| ![夜间抄表守则](docs/screenshots/clipboard.png) | ![衣柜躲鬼](docs/screenshots/wardrobe_peek.png) | ![PC 系统设置](docs/screenshots/settings.png) |

---

## Windows 桌面版

![桌面版与 .exe 安装指南](docs/screenshots/desktop_client.png)

最新 release 会附带两类 Windows 产物：

| 产物 | 说明 |
| :--- | :--- |
| `Xingfuli404-Portable-2.4.2.exe` | 单文件绿色版，双击即玩，无需安装 |
| `Xingfuli404-Setup-2.4.2.exe` | NSIS 安装包，可选择安装目录、创建桌面与开始菜单快捷方式 |

**下载地址**：[GitHub Releases · Latest](https://github.com/waitaoxiao985/scare_game/releases/latest)

**云端自动打包**：推送任意 `v*` 标签后，`.github/workflows/build-windows-exe.yml` 会在 `windows-latest` 上执行：

1. 安装 Web 依赖与 `desktop/` 下的 Electron 依赖
2. 生成 `.ico` / PWA 图标
3. 构建 Vite 生产包并复制到 `desktop/app/`
4. 运行 `electron-builder` 产出 portable `.exe` + NSIS `Setup.exe`
5. 上传 Actions Artifact，并自动附加到对应 GitHub Release

**本机打包**（Windows + Node.js 22+）：

```bash
npm install
npm run dist:win            # 绿色免安装版 + Setup.exe
npm run dist:win:portable   # 只生成绿色免安装版
```

产物输出到 `release/`。桌面版使用自定义 `app://` 安全协议加载离线资源，支持 `F11 / Alt+Enter` 全屏、单实例运行与本地存档。

> Windows 可能对未签名 exe 显示 SmartScreen 提示：点击「更多信息」→「仍要运行」即可。

### PWA 离线安装

- 使用 Chrome / Edge 打开在线版，地址栏右侧会出现安装图标。
- 安装后以独立窗口运行，Service Worker 会缓存应用资源与 Google Fonts，可离线启动。
- 桌面版与 PWA 都读取同一套 `localStorage` 设置与档案（不同来源下各自独立）。

---

## 核心循环

1. **进入楼层**：离开楼梯间，辨认搪瓷门牌、转角油漆箭头与安全出口灯箱。
2. **推门搜屋**：按 `E` 推开房门；上锁房间需要先在本层找到对应铜钥匙。
3. **查表判断**：在走廊暗角或房间深处打开铁皮电表箱，根据铝盘转速、读数、火花、纸灰与红灯判断正常或异常。
4. **签字或拒签**：正常表按 `E` 签字画勾；异常表按 `Q` 拒绝签字并记录异常。签错会触发规则反噬。
5. **拉闸上楼**：找到配电间/机房，按 `E` 拉下闸刀恢复供电，解除楼梯间门禁。
6. **活着离开**：遇红灯关手电屏息、遇戏腔低头看地、被女鬼盯上就钻进衣柜；收集老周笔记，最终在 7F 结算「侥幸下班」或「404 结案」。

---

## 七层巡楼

每层采用完全独立的建筑拓扑，内置 **3–5 间可推开房门进入的主题房间**；本层电表分散在走廊暗角与屋内深处（共 4–5 处）。查验完电表、找到本层钥匙并拉下配电闸后，才能解锁楼梯间继续上楼。HUD 时间从 1F 的 `00:05` 一路走向 7F 的 `05:55`。

| 楼层 | 建筑拓扑 | 可进入房间 | 本层机关 |
| :---: | :--- | :--- | :--- |
| 1F | 井字形东西双环廊 | 老周值班室、101 杂物间、102 老式客厅、物业工具房 | 工具房取铜钥匙开楼梯间门 |
| 2F | 大回字形双环筒子楼 | 201 潮湿起居室、203 偷电改线厨房、205 废弃公共浴室、二楼配电间 | 厨房藏狂转电弧表；配电间拉闸 |
| 3F | 四合天井围廊 | 301 暗室卧室、303 断电户套间、三楼总配电房、储煤间 | 301 寻钥匙开配电房；303 敲门核验 |
| 4F | S 形双折盲角迷宫 | 401 烧纸客厅、402 堆煤储物间、404 门前观察室、弱电井机房 | 盲角多；衣柜紧急避险 |
| 5F | 中轴灵堂 + 左右对称翼环廊 | 501 设灵堂屋、502 守夜偏房、505 戏服储藏室、消防水泵房 | 香案旁倒转纸灰表；识破黑章假通知 |
| 6F | 8 字错位双环回廊 | 老周留宿间、601 猫眼暗间、603 焦黑起火点、水表控制室、**404 室内部** | 焦黑铜钥匙首次打开 404 铁门 |
| 7F | 露天错落屋面 + 独立机房群 | 水箱泵房、天台总配电室、旧物晾晒棚 | 雨夜拉通总闸并核对顶层总表 |

> 每层拓扑由声明式网格编译生成，单元测试会对所有房间、钥匙、电表、配电闸、衣柜、笔记与楼梯做 BFS 连通性校验。

---

## 规则与异常

### 六条铁律

| 条款 | 名称 | 现场应对 |
| :---: | :--- | :--- |
| 第一条 | 常规作业 | 铝盘缓慢正转、读数正常 → `E` 签字画勾 |
| 第二条 | 退避原则 | 白联、血福、红绣鞋、猫眼反窥、疯转/倒转/火花 → 严禁签字，按 `Q` 拒签并退避 |
| 第三条 | 红灯屏息 | 灯光转暗红 → `F` 关手电、站定不动，红光熄灭后 `Space` 跺脚 |
| 第四条 | 非礼勿视 | 听见戏腔 → 低头看脚下地砖，严禁回头 |
| 第五条 | 断电核验 | 整层停电 → `E` 开箱找唯一红灯户号，到门前按 `R` 敲门三下 |
| 第六条 | 防伪警示 | 盖黑色方印的《补充通知》一律不照办，不签字 |

### 十二种民俗异常

图鉴收录 12 种异常，按危险等级分为 A / B / C 三类：

- **A 类·门廊异化**：白事挽联、猫眼反窥、404 门缝鬼手、宣传画烧焦人脸、鬼打墙血手印、回煞绣花鞋。
- **B 类·电表异常**：偷电狂转电弧（`0404.4`）、阴间倒转渗灰（老周“已经签过名”）。
- **C 类·环境禁忌**：黑印假通知、血色声控灯、夜半旦角戏腔、拉闸停电敲门。

异常会随查表、敲门、红灯禁忌、戏腔禁忌与假通知识破逐步解锁，记录在持久档案中。

---

## 玩法系统

### 探索与无地图导航

本版本已彻底移除雷达与楼层平面图，改为 **全 3D 实景导视**：

- 每间房门侧挂蓝底白字搪瓷门牌（如 `203 · 偷电厨房`、`配电间`）。
- 走廊丁字口与转角墙面喷涂 1999 仿宋体油漆路标（如 `← 西环廊 201-203`、`东翼楼梯间 →`）。
- 通往楼梯间的通道上方悬挂暗绿色“安全出口”灯箱，拉闸后点亮。
- HUD 左上角实时显示当前楼层与所在房间/廊段名，左下角只保留本层任务要点。

### 房门、钥匙与配电闸

- 房门带铰链开合动画；关闭或上锁的门会贡献动态碰撞体，推开门后立刻移除，可无缝进入房间。
- 部分房门带铁链挂锁，需要先在本层找到对应钥匙；靠近门按 `E` 自动解锁并推开。
- 拉下配电闸后，走廊应急灯与安全出口灯箱转绿，楼梯间门禁解除。
- 楼梯间按 `E` 上楼；每层会重置电表、电池与探索状态，但保留跨层档案与线索。

### 电表特写与判定

按 `E` 打开电表箱进入特写界面：

- **正常表**：铝盘缓慢正转，读数与本所台账相符 → `E` 签字。
- **异常表**：铝盘疯转、倒转、迸溅蓝白电弧、玻璃罩内布满纸灰，或整层停电时只有一户亮红灯 → `Q` 拒签。
- 签错异常表会触发“签字即认账”应激；误拒正常表只会被要求重新核对。
- 电表特写会记录对应异常，并给出下一步提示（如“去 303 门前按 R 敲门”）。

### 红灯禁忌与戏腔禁忌

- **红灯禁忌**：灯光转暗红后，必须关闭手电并保持站定；违规会快速抬升心率，红光结束后按 `Space` 跺脚解除。
- **戏腔禁忌**：听到沙沙戏曲声后，必须把视线压到地面，严禁回头；持续低头一段时间后解除。

### 衣柜躲鬼

- 女鬼在每层独立拐角锚点巡游，会探头、逼近与凝视。
- 被盯上时可靠近木衣柜/铁皮柜按 `E` 躲入，视角切换为百叶门缝窥视。
- 关灯屏息可让女鬼失去目标并快速回落心率；开灯则可能从缝隙漏光暴露。
- 衣柜内仍可有限左右转头观察，但移动会被锁定。

### 老周笔记、档案与双结局

- 1F–6F 散落 **6 页老周手写笔记**，逐步拼出“中元节 404 火灾”的真相。
- 异常图鉴收录 **12 种民俗异常与基准层**；档案弹窗支持分类筛选、重置档案。
- 进度通过 `localStorage`（`xingfuli404.archive.v2`）持久保存：已收录异常、已收集笔记、最高抵达楼层、死亡次数、已解锁结局。
- 7F 天台完成总表核对后结算：
  - **「侥幸下班」**：普通结局。
  - **「404 结案」**：收集 ≥3 页老周笔记或 ≥4 种异常后解锁真结局。

### PC 系统设置

标题页或暂停菜单可打开 1999 客户端风格的「系统设置」：

- **画面与显示**：流畅 / 标准 / 极高画质，控制像素比、后处理与泛光；`F11` 或 `Alt+Enter` 切换全屏。
- **第一人称视野（FOV）**：`60°–88°` 可调。
- **键鼠操控**：鼠标灵敏度 `0.3x–2.5x`，可反转垂直视角。
- **声音与环境底噪**：主音量 `0–100`，可一键静音。
- **桌面版专属**：设置弹窗内可直接退出桌面客户端。
- 设置保存在 `localStorage`（`xingfuli404_settings_v1`），刷新或重启后保留。

---

## 技术亮点

- **复古 3D 像素抖动美学**：`384×216` 超低分辨率离屏渲染 + Bayer 4×4 有序像素网点抖动 Shader，还原千禧年 VHS 质感的墨绿墙裙、老式电表箱与昏黄声控灯。
- **1999 CRT 开机自检**：首次进入封面时播放绿磷分段自检条，真实等待封面图解码与字体就绪；支持 `?skipboot=1` 跳过。
- **10.5 秒四幕开场剧情**：档案回放交代封楼、老周失踪与今夜巡楼缘由，含交叉淡入、Ken Burns 推镜与程序化音效；`Space / Enter / Esc` 可跳过。
- **七层独立建筑拓扑**：井字双环廊、大回字筒子楼、天井围廊、S 形盲角迷宫、白事双翼、404 错位双环、露天屋面机房群；单层约 `36m × 32m`。
- **6 阶段异步 3D 预热**：初始化渲染器 → 烘焙纹理 → 构筑楼层 → 预编译女鬼/光影着色器 → 校验首帧 → 进入楼道；预热期间显示 CRT 进度幕，避免首次进楼卡顿。
- **世界空间湿地面**：FBM 连续积水与粗糙度注入，1F/2F 潮湿、3F 天井与 7F 天台最重，4F/6F 相对干燥。
- **民俗环境动态**：天花板线缆/管道/蛛网、楼层专属粒子（飞蛾、滴水、纸钱、余烬、香烟）；跺脚冲击波会扰动纸钱与余烬。
- **静态楼层合批**：地板、天花板、横梁与墙体合并为少量 draw call（≤11），配合材质预热保持大建筑帧率。
- **Electron PC 客户端**：自定义 `app://` 安全协议、单实例锁、隐藏菜单栏、`F11 / Alt+Enter` 全屏与本地存档；GitHub Actions 在 `windows-latest` 上自动打包 portable `.exe` 与 NSIS `Setup.exe`。
- **PWA 离线安装**：Web App Manifest + Service Worker 缓存应用与字体资源，Chrome / Edge 可安装为独立窗口并离线启动，配套 1999 复古 404 图标。
- **PC 系统设置**：画质三档、FOV、鼠标灵敏度、反转 Y 轴、主音量与全屏状态保存到 `localStorage`。
- **程序化室内外装饰**：晾衣绳风摆、蜂窝煤炉余烬与白汽、水缸涟漪、白事香案、天花板漏水、湿脚印、天台水箱与电视天线；室内木地板/瓷砖/配电房水泥地区分材质。
- **零外部音频资产**：环境底噪、脚步声、心跳、木门、铁闸、戏腔与恐怖 sting 均由 `Web Audio API` 实时合成。
- **动作化规则博弈**：查表、拒签、敲门、拉闸、躲柜、红灯屏息与戏腔低头共同构成一套可学习的生存规则。

---

## 操作指南

| 按键 | 功能 |
| :--- | :--- |
| `W / A / S / D` | 移动 |
| `Shift` | 疾走（消耗体力，停下后恢复） |
| `鼠标` | 环顾四周 / 低头看地（单击空白处锁定视角，`Esc` 解锁；亦支持左键拖拽转向） |
| `双击` | 退出指针锁定视角 |
| `E` | 交互：推门 / 拾取钥匙 / 拉配电闸 / 躲进衣柜 / 查验电表 / 拾取电池 / 上下楼 |
| `Q` | 在电表特写中「发现异常 · 拒绝签字」 |
| `R` | 敲门核验（停电层摸黑辨认门牌后使用） |
| `Tab` | 举起 / 放下《抄表守则》夹板 |
| `M` | 静音 / 开启恐怖音效 |
| `F` | 开关手电筒 |
| `Space` | 用力跺脚震亮声控灯 |
| `H` | 折叠 / 展开底部提示栏 |
| `F11` / `Alt+Enter` | 桌面版切换全屏（浏览器可用设置弹窗的全屏按钮） |

> 右上角提供手电筒开关、楼道环境音开关、静音与暂停按钮。环境音开关（波浪图标）可独立于静音关闭背景底噪。  
> 开场剧情播放期间按 `Space`、`Enter` 或 `Esc` 可跳过，直接进入 1F 巡楼。  
> 本版本没有雷达与楼层平面图：请依靠门牌、墙面油漆箭头和安全出口灯箱认路。

---

## 快速开始

环境要求：**Node.js 22+**、npm 10+，支持 WebGL2 的桌面浏览器（推荐 Chrome / Edge）。

```bash
# 安装依赖
npm install

# 启动本地开发服务器（默认 http://localhost:3000）
npm run dev
```

生产构建：

```bash
npm run lint          # tsc --noEmit 类型检查
npm run build         # Vite 生产构建到 dist/
npm run preview       # 本地预览生产构建
```

运行单元测试：

```bash
npx tsx --test "src/**/*.test.ts"
```

当前测试覆盖：楼层编译与 BFS 连通性、门锁/配电闸、电表判定、禁忌状态机、衣柜隐匿、心跳、电量、幽灵、湿地面、场景预热与静态合批等。

Windows 桌面版打包（Electron）：

```bash
npm run dist:win            # 绿色免安装版 + Setup.exe，输出到 release/
npm run dist:win:portable   # 只生成绿色免安装版
```

> 首次打包会自动在 `desktop/` 内安装 Electron 与 electron-builder；云端打包由 `.github/workflows/build-windows-exe.yml` 在推送 `v*` 标签时执行。

---

## 常用脚本

| 命令 | 作用 |
| :--- | :--- |
| `npm run dev` | Vite 开发服务器，端口 `3000` |
| `npm run lint` | TypeScript 类型检查 |
| `npm run build` | 生产构建到 `dist/` |
| `npm run preview` | 预览生产构建 |
| `npm run icons:generate` | 生成 PWA 图标与 Windows `.ico` |
| `npm run dist:win` | 打包 Windows 绿色版 `.exe` + `Setup.exe` |
| `npm run dist:win:portable` | 只打包 Windows 绿色免安装版 |
| `npx tsx --test "src/**/*.test.ts"` | 运行全部 Node 单元测试 |
| `node scripts/shot.mjs "<url>" "<out.png>" [waitMs] [w] [h] [evalJs]` | 通过 Chrome DevTools 协议无头截图 |

截图脚本不依赖额外 npm 包，使用本机 Chrome/Edge；`evalJs` 可在截图前执行一次页面内脚本。

---

## 项目结构

```text
scare_game/
├── index.html                          # 应用入口
├── GAME_DESIGN.md                      # 完整游戏设计方案（GDD & TDD）
├── docs/screenshots/                   # README 实机截图
├── public/                             # 图标、PWA manifest 资源与静态文件
├── desktop/                            # Electron 桌面客户端
│   ├── main.cjs                        # 主进程、app:// 协议、窗口与 IPC
│   ├── preload.cjs                     # 安全桥接 desktopGame
│   └── package.json                    # electron-builder 打包配置
├── scripts/
│   ├── shot.mjs                        # Chrome DevTools 无头截图
│   ├── generate-app-icons.mjs          # 1999 复古 PWA/.ico 图标生成
│   └── build-exe.mjs                   # Windows/macOS/Linux 打包入口
├── .github/workflows/
│   ├── deploy.yml                      # GitHub Pages 自动部署
│   └── build-windows-exe.yml           # v* 标签自动构建 Windows EXE
└── src/
    ├── App.tsx                         # 应用阶段、封面、开场、设置与桌面桥接
    ├── main.tsx                        # React 渲染入口
    ├── index.css                       # Tailwind 与全局样式
    ├── assets/images/                  # 封面与标题参考图
    ├── audio/
    │   └── ambientAudio.ts             # Web Audio 环境底噪、脚步、心跳与恐怖音效
    ├── hooks/
    │   └── usePWAInstall.ts            # PWA 安装、在线状态与全屏状态
    ├── components/
    │   ├── CorridorPreview.tsx         # 巡楼主界面、HUD、规则/电表/档案/结局流程
    │   ├── Corridor3DScene.tsx         # Three.js 建筑、交互道具、女鬼与手电
    │   ├── SceneWarmupOverlay.tsx      # 6 阶段 3D 预热遮罩
    │   ├── MeterInspectModal.tsx       # 电表特写与签字/拒签
    │   ├── StoryNoteModal.tsx          # 老周手写笔记
    │   ├── ArchiveModal.tsx            # 异常档案、笔记与结局统计
    │   ├── ClipboardModal.tsx          # 《夜间抄表守则》夹板
    │   ├── SettingsModal.tsx           # PC 系统设置（画质/FOV/灵敏度/音量）
    │   ├── DesktopClientModal.tsx      # 桌面版安装指南与 PWA 安装按钮
    │   ├── FloorTransitionOverlay.tsx  # 楼层切换幕
    │   ├── CoverStage.tsx              # 标题封面
    │   ├── CoverStudioDrawer.tsx       # 封面工作室
    │   ├── TitleBootLoader.tsx         # 1999 CRT 开机自检
    │   └── OpeningIntroOverlay.tsx     # 10.5 秒四幕开场
    ├── data/
    │   ├── gameData.ts                 # 六条守则、十二种异常、封面与元数据
    │   └── storyClues.ts               # 老周笔记、门牌与住户锚点
    ├── scene/
    │   ├── floorTheme.ts               # 七层主题（染色/灯光/雾/装饰/天台）
    │   ├── floorDressing.ts            # 走廊装饰组、雨幕与装饰碰撞体
    │   ├── interiorProps.ts            # 室内家具、门扇、电闸、衣柜、导视牌
    │   ├── floorWetnessShader.ts       # 世界空间 FBM 湿地面/积水着色
    │   ├── folkloreEnvironmentRig.ts   # 线缆、管道、蛛网、粒子生态与跺脚冲击波
    │   ├── staticFloorBatcher.ts       # 静态地板/墙体/横梁合批
    │   ├── rooftopSky.ts               # 7F 星空穹顶、GPU 星点云与冷月
    │   ├── corridorModels.ts           # 建筑/道具模型
    │   └── corridorTextures.ts         # 程序化纹理
    └── utils/
        ├── buildingLayouts.ts          # 七层独立拓扑网格 → 地板/墙体/门/碰撞体编译器
        ├── ruleEngine.ts               # 电表判定、门锁、拉闸、敲门、禁忌与结局状态机
        ├── archiveStore.ts             # 异常/笔记/结局的 localStorage 持久档案
        ├── sceneWarmupEngine.ts        # 6 阶段预热进度与楼层湿度配置
        ├── environmentDynamics.ts      # 楼层粒子生态、环境细节与冲击波
        ├── gameSettings.ts             # 画质/FOV/灵敏度/音量与桌面桥接
        ├── introSequenceEngine.ts      # 开机自检与四幕开场时间轴
        ├── floorLayout.ts              # 基础尺寸、碰撞与区域定义
        ├── ghostEngine.ts              # 女鬼巡游/凝视/衣柜隐匿
        ├── heartbeatEngine.ts          # 心率、过载与心脏骤停
        ├── batteryEngine.ts            # 手电电量与电池拾取
        ├── flashlightDustEngine.ts     # 手电体积光与浮尘
        ├── postProcessEngine.ts        # 后处理参数
        ├── cameraLookEngine.ts         # 指针锁定视角滤波
        └── ...
```

---

## 调试参数

| URL 参数 | 作用 |
| :--- | :--- |
| `?autostart=1` | 跳过封面直接进入 1F 巡楼 |
| `?intro=1` | 跳过封面直接播放 10.5 秒开场剧情 |
| `?skipboot=1` | 跳过 1999 CRT 开机自检，直接显示封面 |
| `?floor=7` | 直接从指定楼层开始（1–7） |
| `?battery=15` | 指定手电初始电量 |
| `?stress=0.9` | 预置高心率，快速验证恐怖反馈 |
| `?ghost=1` | 开局强制女鬼现身 |
| `?taboo=red` | 开局进入「红灯禁忌」状态 |
| `?taboo=opera` | 开局进入「戏腔禁忌」状态 |

> 旧的 `?pos=` 调试参数已随旧版单走廊布局移除。需要定位时请使用 `?floor=` 与场景内门牌。

---

## 性能与兼容性

- **目标平台**：桌面 Chrome / Edge 与 Windows Electron 客户端，键盘 + 鼠标；需要 WebGL2。手机与触屏设备未做完整适配。
- **首次进入**：需要完成 6 阶段场景预热；在软件 WebGL / 低端核显上可能耗时更久，预热幕会显示真实进度。
- **降级策略**：检测到软件 WebGL 时会关闭阴影、降低部分后处理与粒子开销；设置中也可手动选择「流畅」画质。
- **渲染优化**：静态楼层合批（≤11 draw call）、女鬼与材质预热、按楼层重建外壳、实例化粒子。
- **桌面版**：Electron 客户端使用本地 `desktop/app/` 离线资源，不依赖网络；可作为绿色单文件或安装版运行。
- **PWA**：Service Worker 预缓存应用与字体资源，首次安装并加载后可离线启动。
- **存档**：异常/笔记/结局写入 `localStorage`；清理浏览器站点数据会重置档案。
- **指针锁定**：若浏览器拒绝 pointer lock，可按住左键拖拽转向；`Esc` 解锁，双击退出。

---

## 部署

推送 `main` 会自动触发 `.github/workflows/deploy.yml`：

1. `actions/checkout` + Node.js 22
2. `npm ci`
3. `npm run build`
4. 上传 `dist/` 并部署到 GitHub Pages

Vite 使用相对 `base: './'`，封面与开场图通过 `new URL(..., import.meta.url)` 打包，兼容 `/<repo>/` 子路径部署。

推送 `v*` 标签还会触发 `.github/workflows/build-windows-exe.yml`：

1. `actions/checkout` + Node.js 22（`windows-latest`）
2. 安装 Web 依赖与 `desktop/` 下的 Electron 依赖
3. 生成 `.ico` / PWA 图标
4. `npm run dist:win` 构建 portable `.exe` + NSIS `Setup.exe`
5. 上传 Actions Artifact，并通过 `softprops/action-gh-release` 附加到对应 GitHub Release

因此发布新版本只需：更新版本号 → 提交 → `git push origin main` → 打并推送 `v*` 标签。

---

## 常见问题

**Q：进去后一直停在“正在预热 3D 楼道”？**  
A：这是场景预热幕，不是卡死。等待进度到 100% 即可；软件渲染或低端设备会更慢。

**Q：为什么没有小地图/雷达？**  
A：v2.4.0 起按硬核无地图设计移除了雷达与平面图，改用 3D 门牌、油漆路标与安全出口灯箱导航。

**Q：电表异常怎么拒签？**  
A：打开电表特写后按 `Q`（发现异常 · 拒绝签字）。正常表按 `E` 签字。

**Q：楼梯间门打不开？**  
A：确认本层电表已处理完、配电闸已拉下；部分楼层还需要先找到本层钥匙。

**Q：被女鬼盯上怎么办？**  
A：靠近衣柜按 `E` 躲入，关掉手电并保持不动；等女鬼离开后再按 `E` 出柜。

**Q：档案进度会丢吗？**  
A：正常刷新不会丢，数据保存在浏览器 `localStorage`；清理站点数据或在档案弹窗点“重置档案”会清空。

**Q：可以只用键盘吗？**  
A：移动、交互、手电与跺脚都可键盘完成；视角仍需鼠标或拖拽。

**Q：Windows `.exe` 在哪里下载？**  
A：打开最新 Release，下载 `Xingfuli404-Portable-x.x.x.exe`（双击即玩）或 `Xingfuli404-Setup-x.x.x.exe`（带快捷方式）。Actions 构建页也能下载临时 Artifact。

**Q：Windows 提示“已保护你的电脑”怎么办？**  
A：当前 exe 未做代码签名，SmartScreen 会拦截未知发布者。点击「更多信息」→「仍要运行」即可；介意的话可自行从源码执行 `npm run dist:win` 打包。

**Q：PWA 怎么安装？**  
A：用 Chrome / Edge 打开在线版，点击地址栏右侧安装图标；安装后为独立窗口，Service Worker 会缓存资源以支持离线启动。

**Q：桌面版和网页版存档互通吗？**  
A：两者都使用 `localStorage`，但来源不同（`https://...` 与 `app://...`），存档各自独立。

---

## 版本记录

| 版本 | 主要内容 |
| :---: | :--- |
| **v2.4.3** | 网页补丁：修复 68% 加载卡死、关手电黑帧与场景构建卡顿；默认画质 medium；新增实时 FPS 开关（Windows .exe 未重新打包） |
| **v2.4.2** | Windows Electron 桌面版、云端 `.exe` 自动打包、PC 系统设置、PWA 离线安装与 1999 复古应用图标 |
| **v2.4.1** | 6 阶段场景预热、世界空间湿地面、民俗环境动态、静态楼层合批、阴影类型修正 |
| **v2.4.0** | 七层独立拓扑、3–5 间可进入房间、钥匙/门锁/配电闸、衣柜躲鬼、电表特写、规则引擎、老周笔记与持久档案、移除小地图 |
| **v2.3.1** | 1999 CRT 开机自检、10.5 秒四幕开场、圆形迷雾雷达 |
| **v2.3.0** | 七层主题、7F 天台、楼层平面图 HUD |
| **v2.2.0** | 手电浮尘、后处理视觉升级 |
| **v2.1.0** | 幽灵引擎、走廊深度恐怖升级 |
| **v2.0.x** | React + TypeScript + Three.js 重构、封面工作室、楼梯间深渊 |

---

> 本作故事、人物、机构与事件均为虚构；如感不适请停止游玩。  
> 项目地址：[github.com/waitaoxiao985/scare_game](https://github.com/waitaoxiao985/scare_game)

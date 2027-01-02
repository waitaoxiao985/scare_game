# 幸福里 404：夜间抄表守则

1999 年 11 月 27 日深夜零点，城南供电所临时抄表员陈默接了师父老周的班，拿着铁壳手电和木夹板，走进封存待拆的幸福里 4 号楼。

楼道里空无一人，但发黄剥落的墙皮、墨绿墙裙、潮湿的水磨石地面，总像是刚有人走过。出发前，何所长在对讲机里只交代了一句：

> 照着木夹板上写的做，别自己拿主意。这栋楼是认纸的，签过谁的名字，楼就留谁。

这是一个基于 **Unreal Engine 5.9** 制作的第一人称中式心理恐怖独立游戏，目前包含 **6F 序章（00 号带）**、**1F 巡楼（01 号带）** 和 **2F 豆腐坊（02 号带）** 三个可玩章节。

- 官网与下载页：[waitaoxiao985.github.io/scare_game](https://waitaoxiao985.github.io/scare_game/)
- Windows 官方安装程序：[Xingfuli404-Setup-latest.exe](https://github.com/waitaoxiao985/scare_game/releases/download/latest/Xingfuli404-Setup-latest.exe)（安装后默认先打开启动器，自动下载并更新游戏）
- 历史旧版与全部发行版：[GitHub Releases](https://github.com/waitaoxiao985/scare_game/releases)

---

## 下载和运行

游戏通过官方 Windows 安装程序分发，不需要安装虚幻引擎，也不用开命令行：

1. **下载与安装**：下载运行 [Xingfuli404-Setup-latest.exe](https://github.com/waitaoxiao985/scare_game/releases/download/latest/Xingfuli404-Setup-latest.exe)，按提示选目录安装，会自动创建桌面「幸福里 404」图标。
2. **默认启动器与自动更新**：双击桌面图标默认先打开官方启动器。首次打开会自动下载并校验 UE 5.9 游戏本体（支持 HTTP 断点续传与 SHA-256 校验）；后续发布新版本时，打开启动器会自动完成游戏本体与启动器的检查更新，点击「进入幸福里 404」即可开玩。
3. **关于 Windows 安全提示**：个人项目没有买商业代码签名证书，Windows SmartScreen 可能会弹出“已保护你的电脑”，点“更多信息”→“仍要运行”即可；不放心的话也可以直接拉代码在本地自己打包。
4. **配置建议**：Windows 10 / 11 64 位、支持 DirectX 12，推荐 RTX 4060 或同级独显（8 GB 显存）。设置里提供省电、均衡、高清、极致四档画质，日常巡楼建议用均衡或高清，配置足够时可以在极致档体验 Lumen 光照。

---

## 实机截图

| [雨夜主菜单（点击看动态预览）](docs/screenshots/ue5_menu_rain.mp4) | 一楼筒子楼走廊 |
| :---: | :---: |
| ![雨夜主菜单](docs/screenshots/ue5_menu_rain.png) | ![一楼走廊与铁壳手电](docs/screenshots/ue5_rtx4060_1f_corridor_hm_blender.png) |

| 六楼 404 室走廊 | 二楼豆腐坊石磨 |
| :---: | :---: |
| ![六楼 404 室走廊](docs/screenshots/ue5_rtx4060_6f_404_corridor.png) | ![二楼豆腐坊石磨](docs/screenshots/ue5_02_mill.png) |

---

## 玩法简介

游戏流程从开场片头进入主菜单，选带桌上放着对应不同楼层的录像带：

- **00 号带（六楼序章）**：交代老周失联前后的线索，同时带玩家熟悉基本操作与规则。
- **01 号带（一楼巡楼）**：探索 1F 六个房间，找钥匙、翻老周的台账与报修单，逐户核对电表并接听何所长的对讲机呼叫。
- **02 号带（[二楼豆腐坊](docs/UE5_CASE02.md)）**：错落多环的老楼结构，双钥匙与五块电表，需要切断分闸查磨机、翻旧底联、退回错单并隔离私接支路。

巡楼时要留意守则里的几件事：

- **核对电表**：按 `E` 查表，正常表按 `E` 签字，异常表按 `Q` 拒签。六楼序章与一楼犯错会触发强惊吓而非直接重开，二楼起规则会更严格。
- **楼内禁忌**：声控灯变红立刻按 `F` 关手电站定，等红灯熄灭再按 `Space` 跺脚震亮；听见戏腔低头看地砖或躲进衣柜；整层停电时，去唯一亮红灯的门前按 `R` 敲三下核验。
- **躲避追击**：遇到林素秋时可以按 `E` 钻进木衣柜，她在柜外嗅探时按住 `Space` 屏息，在柜里千万别开手电。
- **滤镜与拍照**：随时按 `F2` 切换 1999 千禧年 CCD 相机滤镜，按 `C` 拍照（图片保存在 `Saved/Screenshots/`）。

### 常用按键

| 按键 | 说明 |
| :--- | :--- |
| `W / A / S / D` | 移动 |
| `Shift` | 疾跑 |
| `鼠标` | 视角移动 / 检视物品时旋转翻面 |
| `E` | 推门、拾取钥匙和电池、阅读纸页、签字正常电表、进出衣柜 |
| `Q` | 拒签异常电表 |
| `R` | 敲门三下 |
| `F` | 开关手电 |
| `Space` | 红灯灭后跺脚震亮 / 躲衣柜时按住屏息 |
| `1 / 2 / 3` | 对讲机回应选项 |
| `Tab` | 打开或收起《夜间抄表守则》木夹板 |
| `F2` | 切换写实画面 / 1999 CCD 滤镜 |
| `C` | 拍照 |
| `Esc` / `P` | 暂停与系统设置 |
| `Enter` / `F11` | 启动器内快捷进入游戏 / 切换全屏 |

---

## 本地开发与构建

环境要求：**Node.js 22+**、**npm 10+**；如需构建或打包 UE 5.9 游戏工程，本机需安装 **Unreal Engine 5.9**（纯蓝图工程，不需要 Visual Studio）。

```bash
# 启动器前端与 Electron 客户端
npm install
npm run dev          # 启动本地前端预览 (http://localhost:3000)
npm run typecheck    # TypeScript 类型检查
npm run check        # 运行全部 TS 与桌面端单测及冒烟测试
npm run build        # 构建前端静态资源到 dist/
npm run dist:win     # 打包 Windows NSIS 安装程序 (输出到 release/)

# UE 5.9 工程本地装配与试玩（Windows PowerShell，DDC 默认指向 E:\UE_DDC）
npm run ue5:build    # 增量构建蓝图与关卡（-NullRHI）
npm run ue5:play     # 编辑器独立窗口试玩

# UE 5.9 Win64 Shipping 打包与发布校验
npm run ue5:package  # 调用 ue5-demo/package_ue5_shipping.ps1 打出独立 EXE 与 zip
npm run ue5:publish -- --zip "E:\UE_Builds\Xingfuli404-UE5-Win64-3.3.0.zip" --manifest "E:\UE_Builds\ue5-runtime.json" --dry-run
```

### 目录结构

```text
scare_game/
├── src/                # React 19 + Tailwind v4 启动器界面与下载页
├── desktop/            # Electron 主进程、游戏包下载校验与自更新模块
├── scripts/            # 测试运行器、图标生成与发布脚本
├── ue5-demo/           # Unreal Engine 5.9 游戏工程（纯蓝图 + Python 场景脚本）
│   ├── Config/         # 引擎与打包配置
│   ├── Data/           # 楼层、房间与剧情数据 (story_floors.json)
│   ├── SourceAudio/    # 游戏音频素材（详细出处见 docs/AUDIO_SOURCES.md）
│   └── scripts/        # 关卡装配、机制蓝图、光影与 UI 生成脚本
└── docs/               # 开发文档、设计记录与实机截图
```

---

## 常见问题

**Windows 弹出“已保护你的电脑”提示怎么办？**  
个人独立项目没有买代码签名证书，新版本发布初期经常会被 SmartScreen 拦一下。点“更多信息”→“仍要运行”即可，也可以拉源码在本地跑 `npm run dist:win` 自己打一份安装包。

**下载游戏本体中途断网了需要重下吗？**  
不用。启动器支持 HTTP 断点续传，恢复网络后点重试会从断点继续，下完会自动核对 SHA-256。

**启动游戏闪退怎么看日志？**  
启动器会显示退出码，点界面里的“日志目录”就能直接打开 `Saved/Logs`；也请确认显卡驱动正常支持 DirectX 12。

---

## 版本记录

- **v3.4.0**：统一官方下载为 Windows 安装程序，安装后默认先打开启动器而非直进游戏；补齐游戏本体与启动器双通道自动更新（开机自动检查、断点续传、SHA-256 校验、原子安装与 blockmap 差量升级）；上线六幕电影级艺术官网及 `[F]` 手电、`[C]` 拍立得取证、`[R]` 叩门互动彩蛋。
- **v3.3.0**：修复 Shipping 打包插件配置导致的启动闪退，补齐独立主程序 `Xingfuli404.exe`（含图标与文件信息）；合入雨夜动态主菜单、1F/2F/6F 阴郁雨夜光影重做、实时 3D 暗室选带桌、真实 3D 百叶衣柜与开洞雨窗，以及 8 种不致命随机诡异事件。
- **v3.2.0**：新增 02 号带二楼豆腐坊关卡、林素秋骨骼动画与黑发、省电低配画质档与 1F 静态合批优化。
- **v3.1.0**：首个 UE 5.9 一楼六室完整玩法与桌面启动器自更新版本。
- **v3.0.0 及更早**：早期 UE 5.9 垂直切片、Godot 4.8 客户端及 Three.js 复古像素原型，均留存在 GitHub Releases。

---

## 说明

- 音频与字体素材来源及许可信息记录在 [docs/AUDIO_SOURCES.md](docs/AUDIO_SOURCES.md) 与 [docs/FONT_SOURCES.md](docs/FONT_SOURCES.md)。
- 本作中的人物、地点、单位与事件纯属虚构。游玩时如果感到压抑或不适，请及时停下休息。

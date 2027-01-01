# 幸福里 404：夜间抄表守则

1999 年 11 月 27 日深夜零点，城南供电所的临时抄表员**陈默**接了师父老周的班，拎着一只老旧铁壳手电、一册《夜间抄表与巡楼守则》，走进了封存待拆的**幸福里 4 号楼**。

雨夜的楼道空无一人，泛黄剥落的墙皮、墨绿墙裙与潮湿水磨石地板上却处处留着刚有人住过的余温。记住何所长在对讲机里反复叮嘱的那句话：

> **照着木夹板上写的做，别自己拿主意。这栋楼是认纸的，签过谁的名字，楼就留谁。**

- **下载官网**：[waitaoxiao985.github.io/scare_game](https://waitaoxiao985.github.io/scare_game/)（纯下载着陆页，游戏本体在 Windows 客户端）
- **Windows 安装程序**：[Xingfuli404-Setup-latest.exe](https://github.com/waitaoxiao985/scare_game/releases/download/latest/Xingfuli404-Setup-latest.exe) · [查看全部 Releases](https://github.com/waitaoxiao985/scare_game/releases)
- **当前版本**：**Unreal Engine 5.9（Lumen + Nanite）唯一官方版** ·《千禧梦》1999 中式梦核写实第一人称心理恐怖（历史 Web / Godot 旧版已封存于 GitHub Releases）

---

## 下载与游玩

本作已全面收敛为 **虚幻引擎 5.9 唯一官方版**，无需安装虚幻引擎编辑器，也不再需要通过任何命令行/CMD 启动，提供两种纯 `.exe` 正规游玩方式：

1. **方式一（推荐 · Windows 安装程序）**：下载并运行 [Xingfuli404-Setup-latest.exe](https://github.com/waitaoxiao985/scare_game/releases/download/latest/Xingfuli404-Setup-latest.exe)（中文安装向导，自选安装目录，自动创建桌面《幸福里 404》图标）。打开后会自动下载并校验免引擎 UE 5.9 独立运行包（支持 HTTP 断点续传、64 位 SHA-256 校验、原子解压、`.blockmap` 差量自更新与「下次启动自动直进游戏」）。
2. **方式二（免安装绿色直玩版）**：在 [Releases 页面](https://github.com/waitaoxiao985/scare_game/releases/latest) 下载 `Xingfuli404-UE5-Win64-3.3.0.zip`，解压后直接双击根目录的 **`Xingfuli404.exe`** 即可进入游戏（自带 1999 游戏图标，免安装、免启动器、无 CMD 黑框）。
3. 目前个人项目暂未购买商业代码签名证书，如 Windows 弹出 **SmartScreen「已保护你的电脑」**，点「**更多信息**」→「**仍要运行**」即可；也可按下方步骤从源码自行打包。
4. **推荐配置**：Windows 10/11 64-bit · DirectX 12 · RTX 4060 或同级独显（8 GB 显存流畅运行）。

---

## 游戏画面（UE 5.9 · RTX 4060 实机）

| [雨夜动态主菜单 · 12 秒预览](docs/screenshots/ue5_menu_rain.mp4) | 1F 筒子长廊 · 第一人称铁壳手电与精模铁门 |
| :---: | :---: |
| ![陈默和四号楼的红窗](docs/screenshots/ue5_menu_rain.png) | ![UE 5.9 1F 走廊与手电](docs/screenshots/ue5_rtx4060_1f_corridor_hm_blender.png) |

| 6F 老周失联序章 · 404 室血廊与湿润水磨石倒影 | 1F 竖排对讲机选项与右手持手电实机视角 |
| :---: | :---: |
| ![UE 5.9 6F 404 序章走廊](docs/screenshots/ue5_rtx4060_6f_404_corridor.png) | ![UE 5.9 第一人称对讲机与手电](docs/screenshots/ue5_rtx4060_fp_pose_vertical_walkie.png) |

---

## 核心玩法与特色

- **《千禧梦》写实中式梦核美学**：默认 UE 5.9 Lumen 动态全局光照 + Nanite 怀旧家具 + 柔和怀旧辉光与湿润水磨石倒影（零暗部死黑）；随时按 **`[F2]`** 瞬切 1999 千禧 CCD 相机滤镜，按 **`[C]`** 伴随快门声定格拍照直存 `Saved/Screenshots/`。
- **完整入场仪式与多关卡闭环**：`boot_rain_1999` 雨景启动 → 26s 实机 Lumen 入场电影（带后台实时加载条）→ 雨夜动态海报主菜单 → 3D 暗室台灯 VHS 选带桌 → 录像带自动入机播放 → 真实进度与入场画面检查 → **00 六楼失联序章**、**01 一楼六室巡楼** 或 **[02 二楼豆腐坊](docs/UE5_CASE02.md)**。
- **核表禁忌与硬核避险**：
  - **别乱签异常表**：按 `E` 核对四户电表，正常表按 `E` 签字，异常表按 `Q` 拒签——**签错异常表直接触发死亡复盘**。
  - **应对楼内忌讳**：声控灯变红立刻按 `F` 关手电站定，红灯灭后按 `Space` 跺脚震亮；听见戏腔立刻低头盯地砖或钻衣柜；整层停电时去唯一亮红灯户门前按 `R` 敲门三下核验。
  - **林素秋追击与衣柜屏息**：按 `E` 钻入衣柜躲避，外侧嗅探时按住 `Space` 屏息，柜内严禁按 `F` 开手电。

### 常用按键

| 按键 | 用途 |
| :--- | :--- |
| `W / A / S / D` | 移动 |
| `Shift` | 疾跑 |
| `鼠标` | 转动视角 |
| `E` | 主交互：推门 / 捡钥匙与电池 / 读老周台账页 / 核对并签字正常电表 / 躲衣柜 |
| `Q` | 电表核对中「发现异常 · 拒绝签字」 |
| `R` | 敲门三下核验（停电红灯户 / 住户门） |
| `F` | 开关铁壳手电 |
| `Space` | 红灯灭后跺脚震亮；衣柜内按住屏息 |
| `1 / 2 / 3` | 回应何所长 CH-04 对讲机呼叫 |
| `Tab` | 查看 / 收起《夜间抄表守则》木夹板 |
| `F2` | 实时切换默认 UE 5.9 写实梦核 / 1999 千禧 CCD 相机滤镜 |
| `C` | 定格拍照（保存至 `Saved/Screenshots/`） |
| `Esc` / `P` | 暂停菜单 / 系统设置 |
| `Enter` / `F11` | 启动器快捷进入游戏 / 切换全屏窗口 |

---

## 本地开发、测试与打包

需要 **Node.js 22+**、npm 10+；构建或打包 UE 5.9 游戏主体需本机安装 **Unreal Engine 5.9**（纯蓝图免 Visual Studio）。

```bash
# 1. 启动器前端与桌面端质量门禁
npm install
npm run dev          # 启动本地前端开发服 (http://localhost:3000)
npm run typecheck    # TypeScript 类型检查
npm run check        # 完整门禁：typecheck + src 单测 + desktop 单测 & smoke
npm run codemap      # 刷新 docs/CODEBASE_MAP.md 行号索引
npm run build        # 构建生产前端至 dist/
npm run dist:win     # 本地打包 Windows NSIS 启动器安装包 (release/)

# 2. UE 5.9 游戏主体无头装配与独立试玩（PowerShell 5.1，自动将 DDC 锁定到 E:\UE_DDC 护 C 盘）
npm run ue5:build    # 默认增量 -NullRHI 构建（0% GPU 负载）
npm run ue5:play     # 免开编辑器直接弹出 1280×720 独立游戏窗口

# 3. UE 5.9 Win64 Shipping 免引擎独立出包与发布校验（显式七图 Cook，严格 < 2 GB）
npm run ue5:package  # 调用 ue5-demo/package_ue5_shipping.ps1 产出 zip + ue5-runtime.json
npm run ue5:publish -- --zip "E:\UE_Builds\Xingfuli404-UE5-Win64-3.1.0.zip" --manifest "E:\UE_Builds\ue5-runtime.json" --dry-run
```

### 主要目录说明

```text
scare_game/
├── src/                   # React 19 + Tailwind v4 千禧梦极简启动器与公网下载着陆页
├── desktop/               # Electron 主进程、UE 5.9 运行包断点管理器与 .blockmap 差量自更新器
├── scripts/               # 跨平台测试运行器、codemap 生成器、图标生成与 Release 发布脚本
├── ue5-demo/              # UE 5.9 唯一官方版工程（纯蓝图 + Python 无头装配管线 + Shipping 打包脚本）
│   ├── Config/            # DefaultEngine.ini / DefaultGame.ini（显式七图 Cook 与 NonUFS 影片）
│   ├── Data/              # 自包含 7 层叙事与地图真相源 story_floors.json
│   ├── SourceAudio/       # 52 条真实 Flow Music / CC0 音轨（零手写合成）
│   └── scripts/           # 关卡、机制、HorrorMechanics 角色手电、千禧家具、光影与楷体 UI 装配脚本
└── docs/                  # 架构说明、代码地图、更新系统文档、实机截图与发布说明
```

---

## 常见问题

**Q：Windows 提示“已保护你的电脑”不敢装？**  
A：个人项目暂未购买商业数字签名证书，SmartScreen 会提示未知发布者。点「更多信息 → 仍要运行」即可，或者直接拉仓库代码在本地跑 `npm run dist:win` 自行打包。

**Q：首次下载 UE 5.9 运行包中途断网了怎么办？**  
A：启动器支持 HTTP `Range` 断点续传与 30 秒断流自动重试；重连网络后点击重试即可从断点继续下载，并在解压前自动核对 64 位 SHA-256 完整性。

**Q：游戏启动异常退出如何排查？**  
A：启动器会提示具体退出码，并可在界面直接点击「日志目录」打开 `Saved/Logs` 查看 UE 5.9 日志；请同时确认显卡驱动支持 DirectX 12。

---

## 版本演进摘要

- **2026-12（UE 5.9 千禧梦全面收敛与重塑）**：项目正式收敛为 **Unreal Engine 5.9 唯一官方版**（移除旧版 Three.js/Godot/联机源码，历史版本封存于 GitHub Releases）；接入 HorrorMechanics 全身第一人称+手电、7 套 1999 怀旧中式家具 Nanite FBX 与 PalmetroCity 废品资产；落地 100% 楷体 3A 主菜单、26s 实机 Lumen 入场电影 + 后台加载条、物理双闪随机灯光导演、竖排对讲机、6F 404 序章关卡、`[F2]` 千禧 CCD 滤镜与 `[C]` 拍照；配套千禧梦楷体 Electron 启动器（支持 HTTP 断点续传、SHA-256 校验、崩溃退出码诊断与 `.blockmap` 差量自更新）及显式六图 `< 2 GB` Win64 Shipping 打包流水线。
- **v3.1.0**：首个 UE 5.9 1F 六室全机制 1:1 重制与免引擎 Win64 Shipping 运行包（761.26 MiB）发布，并上线 Electron 桌面端 UE5 自更新通道。
- **v3.0.0 及更早历史版本**：UE 5.9 首版 1F 垂直切片、Godot 4.8 Forward+ 客户端与原版 Three.js 540p 1F–7F 桌面版，均完整归档于 GitHub Releases。

> 本作品中的所有人物、地点、单位及事件均为虚构；如果游玩过程中感到紧张或身体不适，请及时停下休息。

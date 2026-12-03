# 客户端自动更新（桌面版）

> 适用对象：`desktop/` 打包出的 Windows 免安装 exe / 安装版、macOS dmg、Linux AppImage。
> 主进程实现：`desktop/updater.cjs`（状态机）+ `desktop/updateManifest.cjs`（纯解析）。
> 渲染层：`src/components/UpdatePromptModal.tsx` + `src/utils/desktopUpdater.ts`。

## 1. 为什么不用 electron-updater

本作 Windows 主发包是 **portable（单文件 exe）**。electron-builder 的 portable 目标运行时会把程序解压到临时目录再启动，
磁盘上并不存在“安装目录”，因此 `electron-updater` 无法替换任何文件（官方明确不支持 portable）。
所以这里走一条更朴素但完全可控的链路：

```
启动 3 秒后 → GET latest.json → 比对版本 → 弹窗
     → 点击“立即更新” → 下载到 %APPDATA%/<应用>/updates/ → 校验 sha256
     → 写 PowerShell 替换脚本 → 退出进程 → 覆盖原 exe → 重新启动
```

安装版（NSIS Setup.exe）走另一条分支：下载后静默执行安装包（`/S`），由安装器自己完成升级。

## 2. 服务端只需要两个东西

任意静态 HTTPS 托管（对象存储 / 自建 nginx / GitHub Releases 直链 / CDN 都行），
同一个目录下放：

```
https://cdn.example.com/xingfuli404/
├── latest.json
├── Xingfuli404-Portable-2.7.0.exe
└── Xingfuli404-Setup-2.7.0.exe     （可选）
```

`latest.json`：

```json
{
  "version": "2.7.0",
  "pubDate": "2026-12-10T12:00:00.000Z",
  "notes": "1. 修复七楼总表跳闸后卡死\n2. 降低走廊灯闪烁的频率\n3. 优化低画质下的显存占用",
  "mandatory": false,
  "minVersion": "",
  "platforms": {
    "win32":  { "url": "Xingfuli404-Portable-2.7.0.exe", "size": 268435456, "sha256": "…", "kind": "portable" },
    "darwin": { "url": "Xingfuli404-2.7.0.dmg",           "size": 0,         "sha256": "",  "kind": "installer" },
    "linux":  { "url": "Xingfuli404-2.7.0.AppImage",      "size": 0,         "sha256": "",  "kind": "portable" }
  }
}
```

- `url` 可以是相对路径（相对 `latest.json` 自己的地址），也可以是绝对 `https://`。
- `sha256` 建议必填：下载完会校验，不匹配直接报错并删除半包。
- **生产环境必须用 HTTPS**：清单和安装包同源，走 http 时校验值也可被中间人替换。
- `mandatory: true` 时弹窗没有「稍后再说」，只能更新或关闭游戏。
- `kind: "portable"` 走自替换；`kind: "installer"` 走静默安装。
- 只发布 Windows 时，用扁平写法也行：`{ "version": "...", "url": "...", "sha256": "..." }`。

### 用 GitHub Releases 托管（本仓库已配置好）

仓库：`waitaoxiao985/scare_game`。现有 CI（`.github/workflows/build-windows-exe.yml`）在 `main` 推送时会把
`Xingfuli404-Portable-latest.exe` 传到 tag 为 `latest` 的滚动 Release，并**同时生成上传 `latest.json`**。

客户端读取的固定地址（已写进 `desktop/update-config.json`）：

```
https://github.com/waitaoxiao985/scare_game/releases/download/latest/latest.json
```

用固定 tag 而不是 `/releases/latest/`，是因为 `v2.x` 正式版 Release 会把「latest」抢走，导致清单 404。

**唯一要记住的纪律：要下发给玩家就必须 bump `package.json` 的 version。**
滚动 exe 每次 main 构建都会更新，但客户端只认版本号，不 bump 就不会提示更新。

大陆玩家直连 GitHub 经常超时，建议再加一个对象存储镜像（清单里 `mirrors` 字段，客户端主地址失败会自动改走镜像）：

```bash
node scripts/publish-update.mjs \
  --asset release/Xingfuli404-Portable-latest.exe \
  --asset-name Xingfuli404-Portable-latest.exe \
  --base-url https://github.com/waitaoxiao985/scare_game/releases/download/latest/ \
  --mirror https://cdn.example.com/xingfuli404/Xingfuli404-Portable-latest.exe
```

## 3. 客户端配置 feedUrl（三选一，优先级从高到低）

1. 环境变量：`XINGFULI_UPDATE_FEED=https://cdn.example.com/xingfuli404/latest.json`
2. exe 同级目录的 `update-config.json`（免安装版就放在 exe 旁边，**改地址不用重新打包**）
3. 打进 asar 的 `desktop/update-config.json`

```json
{
  "feedUrl": "https://cdn.example.com/xingfuli404/latest.json",
  "autoCheckOnLaunch": true,
  "checkDelayMs": 3000,
  "autoDownload": false,
  "applyMode": "auto",
  "requestTimeoutMs": 15000
}
```

- `feedUrl` 为空 = 更新功能整体静默停用（不会发任何请求）。
- `autoDownload: true` = 检测到新版本立即后台下载，玩家只需重启。
- `applyMode`：`auto`（按清单 `kind` 自动判断）/ `replace`（强制自替换）/ `installer`（强制跑安装包）/ `open`（只打开下载目录）。
- 调试：`XINGFULI_UPDATE_DISABLE=1` 完全关闭；`XINGFULI_UPDATE_DEV=1` 允许开发态（`npm run dev` + `electron .`）联网检测。

## 4. 发布一次新版本的完整流程

### 走 CI（推荐，本仓库默认）

```bash
# 1) 只改一处：根 package.json 的 version（2.6.0 -> 2.7.0）
# 2) 提交并 push 到 main
git push origin main
```

CI 会自动：打 portable exe → 生成 `latest.json` → 覆盖 `latest` Release 的两个附件。
玩家下次启动就会收到更新。想写更新说明，在 workflow 的 manifest 步骤后面补 `--notes-file`（或直接用 Release 描述）。

### 本地手动发布（CI 不通 / 需要特殊说明时）

```bash
npm run dist:win

# 生成并直接传上去（需要 gh auth login，且 main 已有 latest Release）
npm run publish:update -- --github ^
  --asset release/Xingfuli404-Portable-latest.exe ^
  --asset-name Xingfuli404-Portable-latest.exe ^
  --base-url https://github.com/waitaoxiao985/scare_game/releases/download/latest/ ^
  --notes-file release/notes-2.7.0.txt
```

强制更新则追加 `--mandatory`；要求最低版本则加 `--min-version 2.5.0`。

### 发版后自检（30 秒）

```bash
# 清单能下载、版本号是新的、sha256 有值
curl -L https://github.com/waitaoxiao985/scare_game/releases/download/latest/latest.json
```

再用旧版客户端启动一次，应当弹出更新窗；下载失败时弹窗里会多一个「浏览器下载」按钮（跳 `releaseUrl`）。

## 5. 玩家侧时序

| 时机 | 行为 |
| --- | --- |
| 启动后 `checkDelayMs` | 静默请求清单；失败不打扰玩家（只记在状态里） |
| 有新版本 | 封面/游戏内弹出「发现新版本」，列出更新说明 |
| 点「立即更新」 | 显示百分比与已下载 MB，可继续游戏 |
| 下载完成 | 按钮变成「重启并安装」 |
| 点「重启并安装」 | 退出 → PowerShell 等旧进程释放文件 → 覆盖 exe → 重新拉起 |
| 点「稍后再说」 | 本次会话不再弹；下次启动会再检测 |

失败分两种：**启动时的静默检测**失败（离线 / 服务器 502 / 超时）不弹窗、不打扰玩家；
**点击下载后**失败才弹窗说明原因（超时 / 网络 / 校验失败）并给出「重新检测」。

替换成功后 exe 的文件名保持不变（仍是旧版本号的名字），这样桌面快捷方式无需重建，属于预期行为。

## 6. 必须知道的两个坑

1. **杀毒 / SmartScreen**：自替换 exe 的行为会被个别安全软件拦。务必给 exe 做代码签名（`win.certificateFile` + `certificatePassword`），
   否则玩家第一次运行仍会看到「未知发布者」。更新包是直接替换文件、不经过系统安装器，签名的收益比平时更大。
2. **安装路径可写**：自替换要求原 exe 所在目录可写。放在 `C:\Program Files\` 或只读 U 盘时替换会失败，
   PowerShell 会把原因写到 `%APPDATA%/<应用>/updates/update.log`，客户端则退化为「打开文件夹手动替换」。
   安装版请用 `applyMode: "installer"`，让安装器处理权限。

## 7. 本地联调（不起服务也能测）

```bash
# 终端 A：起一个静态服务器，目录里放 release/latest.json + 新的 exe
npx serve release -l 5055

# 终端 B：开发态启动，强制走更新检查
set XINGFULI_UPDATE_DEV=1
set XINGFULI_UPDATE_FEED=http://127.0.0.1:5055/latest.json
npx electron desktop
```

把 `latest.json` 的 `version` 写成比当前 `desktop/package.json` 更高的值，就能看到完整弹窗流程。
注意：开发态没有 `PORTABLE_EXECUTABLE_FILE`，点「重启并安装」会走 `installer` 分支或退化为打开文件夹，属于预期行为。

单测：

```bash
node --test desktop/updateManifest.test.cjs
```

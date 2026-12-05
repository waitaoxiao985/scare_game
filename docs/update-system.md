# 客户端自动更新（Windows 桌面版）

> 适用对象：`desktop/` 打包出的 Windows NSIS 安装版（Setup.exe）。
> 主进程：`desktop/updater.cjs`（状态机 / 下载 / 安装 / 恢复）+ `desktop/updateManifest.cjs`（清单解析）。
> 执行脚本：`desktop/updateSwapScript.cjs`（生成 PowerShell 静默升级脚本）。
> 渲染层：`src/utils/desktopUpdater.ts` + `UpdatePromptModal` / `UpdateProgressBar` / `UpdateSettingsSection` / `TitleUpdateEntry`。

当前实现是自研更新链路，**没有**使用 electron-updater，也**没有**差分下载 / blockmap。
每次发版都是全量 `Setup.exe`，由 NSIS 静默覆盖安装（`/S`），完成后自动重新拉起游戏。

## 1. 整体链路

```
push main
  → GitHub Actions 质量门禁（tsc / 清单单测 / 升级脚本 smoke）
  → 构建 NSIS Setup.exe（可选自动签名）
  → 生成 latest.json（版本 / 大小 / sha256 / notes，指向版本化安装包）
  → 原子刷新置顶 latest Release（不删除 Release；版本化 Setup.exe → latest.exe → 最后替换 latest.json，标记 Latest）
  → 客户端启动 3 秒后 GET latest.json
  → 版本比对 → available 弹窗（可“稍后再说”）
  → 立即更新 → 后台流式下载到 %APPDATA%\xingfuli-404-desktop\updates\
  → 下载中显示右下角浮条（百分比 / 速度 / 剩余时间 / 取消），游戏照常可玩
  → 完成校验 → ready 弹窗「重启并安装」，标题页与设置面板保留入口
  → 退出游戏 → PowerShell 等待旧进程退出 → Start-Process Setup.exe /S
  → 安装结果写 apply-result.txt → 自动重新拉起游戏（失败则回拉旧版）
  → 新进程启动读取结果：成功清缓存 / 失败累计次数并给出重试与手动重装指引
```

## 2. 发布端：CI 与清单

仓库：`waitaoxiao985/scare_game`。`.github/workflows/build-windows-exe.yml` 在 `main` 推送时：

1. 按锁文件 `npm ci` 安装 Web 与 `desktop/` 依赖（Electron / electron-builder 版本固定，不漂移）；
2. 质量门禁：`npx tsc --noEmit`、`node --test desktop/updateManifest.test.cjs`、`node desktop/updateSwapScript.smoke.cjs`，任一失败即终止，不构建、不发布；
3. `npm run dist:win` 生成 `release/Xingfuli404-Setup-<version>.exe`（配置签名凭据时自动签名并由 CI 校验）；
4. 复制成固定资产名 `Xingfuli404-Setup-latest.exe`，并用 `scripts/publish-update.mjs` 生成 `latest.json`（含 `size` / `sha256` / `notes` / `platforms.win32`，`url` 指向版本化文件名）；
5. **原子刷新** `latest` Release（不再删除 Release，避免数秒 404 窗口）：
   - 先上传版本化安装包 `Setup-<version>.exe`（新文件名，不触碰线上旧资产）；
   - 再 `--clobber` 刷新人类下载入口 `Setup-latest.exe`（客户端此时仍读旧清单，不受影响）；
   - 最后 `--clobber` 替换 `latest.json`（小文件，客户端指针切换窗口最短）；
   - `gh release edit --latest` 更新标题 / 说明并确保 Latest 标记；
   - 清理旧的版本化安装包，只保留当前与上一个版本。

发布任务使用 `concurrency: cancel-in-progress: false` 串行排队：上传中途取消会留下半成品资产。若远端 `latest.json` 版本与本次构建相同，发布步骤会直接跳过（防止同版本重复覆盖的防呆守卫）。

客户端固定读取：

```
https://github.com/waitaoxiao985/scare_game/releases/download/latest/latest.json
```

固定 tag 而不是 `/releases/latest/`，避免正式版 `v2.x` Release 抢走 latest 导致清单 404。

**发版纪律**：必须 bump 根 `package.json`（以及 `desktop/package.json`）的版本号，否则客户端不会认为有新版本。

## 3. latest.json 格式

```json
{
  "version": "2.12.0",
  "pubDate": "2026-12-05T06:00:00.000Z",
  "notes": "1. 后台下载不阻塞游戏\n2. 安装失败自动回拉旧版",
  "mandatory": false,
  "minVersion": "",
  "platforms": {
    "win32": {
      "url": "Xingfuli404-Setup-2.12.1.exe",
      "size": 101187584,
      "sha256": "…",
      "kind": "installer",
      "fileName": "Xingfuli404-Setup-2.12.1.exe",
      "mirrors": ["https://cdn.example.com/xingfuli404/Xingfuli404-Setup-2.12.1.exe"]
    }
  }
}
```

- `url` 可为相对清单地址的相对路径，也支持绝对 `https://`；镜像地址仅允许 http(s)。
- 客户端下载的是清单里的**版本化安装包**；`Xingfuli404-Setup-latest.exe` 只是给人类下载的滚动入口，清单不引用它，因此它被 `--clobber` 替换时不会影响自动更新。
- `sha256` 参与下载校验，也是“复用本机安装包”的判断依据；建议始终填写。
- `notes` 会显示在 available / ready / error 弹窗以及设置面板的「查看更新说明」中。
- `mandatory: true` 或 `currentVersion < minVersion` 时视为强制更新。
- 只发布 Windows 时，扁平写法也可：`{ "version": "...", "url": "...", "sha256": "..." }`。

`publish-update.mjs` 常用参数：

```bash
node scripts/publish-update.mjs \
  --asset release/Xingfuli404-Setup-2.12.1.exe \
  --asset-name Xingfuli404-Setup-2.12.1.exe \
  --kind installer \
  --base-url https://github.com/waitaoxiao985/scare_game/releases/download/latest/ \
  --notes-file docs/release-notes.txt \
  --github
```

`--mandatory` / `--min-version x.y.z` 控制强制更新；`--mirror` 可附加镜像。

## 4. 客户端配置

读取优先级从高到低：

1. 环境变量 `XINGFULI_UPDATE_CONFIG` 指向的 JSON 文件（本地联调 / 运维覆盖）；
2. `PORTABLE_EXECUTABLE_DIR` 或安装目录下的 `update-config.json`；
3. 打进 asar 的 `desktop/update-config.json`。

```json
{
  "feedUrl": "https://github.com/waitaoxiao985/scare_game/releases/download/latest/latest.json",
  "autoCheckOnLaunch": true,
  "checkDelayMs": 3000,
  "autoDownload": false,
  "applyMode": "auto",
  "requestTimeoutMs": 15000
}
```

- `feedUrl` 为空 = 更新功能静默停用（不发起请求）。
- `autoDownload: true` = 检测到新版本立即开始后台下载。
- `applyMode`：`auto`（按清单 `kind`）/ `installer`（强制跑安装包）/ `replace`（旧版便携包自替换兼容分支）/ `open`（只打开下载目录）。
- 开发调试：`XINGFULI_UPDATE_DISABLE=1` 完全关闭（连 IPC 都不注册）；`XINGFULI_UPDATE_DEV=1` 允许开发态联网检测；`XINGFULI_UPDATE_FEED` 可临时覆盖清单地址。

## 5. 渲染层体验

### 5.1 检查时机

- 正式安装版启动后 `checkDelayMs` 自动静默检查一次；
- 从巡楼 / 片头回到标题页时，若距上次检查超过 **30 分钟**，再静默复查一次（下载中、available、ready、restarting 等状态不打扰）；
- 设置面板「客户端更新」可随时手动「立即检查」，并展示当前版本、上次检查时间与成功/失败结果；
- 静默检查失败不弹窗，错误摘要保留在设置面板。

### 5.2 available / ready / error 弹窗

- available：版本号、安装包大小、发布时间、更新说明，按钮「立即更新 / 稍后再说」；
- ready：下载完成大小、更新说明、按钮「重启并安装 / 稍后」；
- error：失败摘要、连续失败次数、查看更新日志、浏览器下载、重新检测；
- 关闭 available / ready / error 只是隐藏本次提示；标题页底部状态入口与设置面板仍可重新打开。
- 强制更新时（`mandatory` 或低于 `minVersion`），禁用右上角关闭、点击遮罩、Esc 与「稍后再说」；available 阶段只能立即更新。

### 5.3 后台下载

- 下载阶段不显示阻塞弹窗，右下角浮条显示百分比、速度、剩余时间与取消；
- 游戏与标题页均可继续操作；
- 「取消」会中断请求并清掉 `.part`，状态回到 available，可通过标题页 / 设置面板重新下载；
- 强制更新时不提供取消。

### 5.4 复用已下载安装包

点击下载前会检查 `updates/` 下同名安装包：

- 文件大小与清单 `size` 一致；
- 文件 sha256 与清单 `sha256` 一致；
- 命中则直接进入 ready，并提示「已找到校验通过的本机安装包，无需重新下载。」不发起网络请求。

## 6. 安装、重启与失败恢复

### 6.1 静默升级

`applyUpdate` 在已安装的 Windows 客户端上：

1. 写入 `updates/apply-intent.json`（目标版本、说明、releaseUrl、开始时间）；
2. 生成 `updates/apply-installer-update.ps1`：
   - 等待当前游戏进程退出；
   - `Start-Process Setup.exe -ArgumentList @('/S') -Wait -PassThru`；
   - 把结果写入 `apply-result.txt`（`ok=1/0` 与 `message`）；
   - 成功或失败都重新拉起目标 exe（失败时回拉旧版，避免玩家停在“游戏已退出”的黑屏）。
3. 主进程进入 `restarting` 并退出。

> 旧版便携包首次迁移到安装版时，仍会打开中文安装向导让玩家选择目录；自替换分支仅作为兼容路径保留。

### 6.2 新进程恢复

启动时 `recoverApplyOutcome()`：

- 当前版本 ≥ 目标版本：判定成功，清空 `updates/` 缓存，状态显示「已更新到 vX」；
- 读到 `apply-result.txt` 失败：累计 `apply-failures.json` 次数，弹出「上次更新安装失败：…」，保留安装包以便复用；
- 结果文件暂未写出：45 秒内每 2 秒重试读取，避免与安装脚本竞态；
- 连续失败 ≥ 2 次：`manualReinstall=true`，提示关闭游戏后从官网重新下载安装包覆盖安装。

日志与状态文件都在 `%APPDATA%\xingfuli-404-desktop\updates\`：

```
Xingfuli404-Setup-<version>.exe 下载/复用中的安装包（文件名来自清单 fileName）
apply-intent.json              本次安装意图
apply-result.txt               PowerShell 写回的安装结果
apply-installer-update.ps1     静默升级脚本（失败时保留便于排查）
apply-failures.json            连续失败计数
update.log                     安装器失败摘要
```

更新成功后整个 `updates/` 目录会被清理；失败时保留安装包和日志。

## 7. 已知限制

1. **无差分更新**：每次都是全量 Setup.exe（当前约 100 MB 量级），网络差时下载时间较长；镜像 / 重试 / 续传属于后续网络优化阶段。
2. **默认未签名**：未配置证书时 Windows SmartScreen 可能提示“未知发布者”，企业安全软件也可能拦截静默安装，此时会走失败恢复与手动重装指引。仓库已支持可选签名（见第 10 节），配置后由 CI 自动签名并校验。
3. **依赖 PowerShell 5.1**：脚本带 UTF-8 BOM 以正确读取中文路径；极少数被安全软件禁止运行 PowerShell 的环境会写入“更新脚本未返回安装结果”，并提示手动安装。
4. **仅 Windows 走静默升级**：macOS / Linux 打包目标保留，但自安装流程只针对 Windows NSIS；其他平台走打开下载目录的手动路径。

## 8. 验证

以下三条命令也是 CI 的质量门禁，任一失败不会构建或发布：

```bash
# 清单解析 / 版本比较 / 强制更新判定
node --test desktop/updateManifest.test.cjs

# PowerShell 替换与静默安装脚本（成功、失败、回拉旧版）
node desktop/updateSwapScript.smoke.cjs

# 类型检查
npx tsc --noEmit

# workflow 语法与表达式（本地装有 actionlint 时）
actionlint .github/workflows/*.yml
```

发布链路还可本地 dry-run：`cd desktop && npx electron-builder --win --dir --config electron-builder.config.cjs`（只产出未打包目录，不上传）。本地联调可在 `build/update-stageA/` 用 mock HTTP 服务 + 假安装器跑完整链路，截图覆盖检查、强制更新、取消下载、边玩边下、复用、安装失败回拉与连续失败引导。

## 9. 发布检查清单

1. 根 `package.json` 与 `desktop/package.json` 版本一致且递增；
2. `docs/release-notes.txt` 写本轮更新说明（CI 会写进 latest.json 与 Release 正文）；
3. README 的版本号 / 最新发布链接 / 版本记录同步；
4. push `main`，等 Build Windows EXE（质量门禁 → 构建 → 原子发布）与 Pages 成功；
5. 打开 `releases/tag/latest` 确认版本化 `Setup-<version>.exe`、`latest.exe`、`latest.json`、标题版本与 Latest 标记；
6. 若启用了签名，确认 CI 的 `Verify code signature (signed builds only)` 步骤通过；
7. 用上一版客户端启动一次，确认能检测到新版本并完成静默升级。

## 10. 代码签名（可选）

默认构建不签名，SmartScreen 会提示“未知发布者”。仓库支持两条自动签名路径；**未配置任何凭据时构建行为完全不变**。`desktop/electron-builder.config.cjs` 会根据环境变量条件注入签名配置，CI 在构建后用 `Get-AuthenticodeSignature` 校验安装包为 `Valid`。

### 10.1 OV / EV 证书（PFX）

最短路径：

1. 向 DigiCert / Sectigo / SSL.com 等 CA 购买 **OV** 或 **EV** 代码签名证书。注意 2023 年后 CA/B 规范要求私钥存放在硬件令牌或云 HSM，需确认 CA 能提供可用于 CI 的 PFX（或改用第 10.2 节的 Azure Trusted Signing）。
2. 在本地把证书导出为 `.pfx`，转成 base64：

   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("cert.pfx")) | Set-Clipboard
   ```

3. 在 GitHub 仓库 `Settings → Secrets and variables → Actions` 添加：
   - `CSC_LINK`：PFX 的 base64（electron-builder 也接受 https URL）
   - `CSC_KEY_PASSWORD`：PFX 密码

electron-builder 会对 app 可执行文件与 `Setup.exe` 签名（SHA-256 + RFC3161 时间戳）。OV 证书更便宜但 SmartScreen 信誉需要下载量积累；EV 信誉更快，但通常需要硬件令牌 / 云签名服务，CI 接入成本更高。

### 10.2 Azure Trusted Signing

最短路径：

1. Azure 订阅中注册 `Microsoft.CodeSigning` 资源提供程序，创建 **Trusted Signing** 账户（Basic 档按 Azure 现价计费），记下区域 Endpoint（形如 `https://<region>.codesigning.azure.net/`）。
2. 在账户里完成 **Identity validation**（个人证件或企业营业执照），创建 **Public Trust** 证书配置文件（Certificate Profile）。
3. 在 Entra ID 注册应用并创建 client secret；在证书配置文件范围授予该服务主体 **Trusted Signing Certificate Profile Signer** 角色（新文档中亦称 Artifact Signing Certificate Profile Signer）。
4. 添加 GitHub Actions secrets：

   | Secret | 值 |
   | :--- | :--- |
   | `AZURE_TENANT_ID` | Entra 租户 ID |
   | `AZURE_CLIENT_ID` | 应用（服务主体）客户端 ID |
   | `AZURE_CLIENT_SECRET` | 应用密钥 |
   | `AZURE_SIGN_ENDPOINT` | `https://<region>.codesigning.azure.net/` |
   | `AZURE_SIGN_ACCOUNT` | Trusted Signing 账户名 |
   | `AZURE_SIGN_PROFILE` | 证书配置文件（Certificate Profile）名 |
   | `AZURE_SIGN_PUBLISHER` | 证书主题中的法定名称（Publisher Name） |

配置齐全后 `electron-builder.config.cjs` 自动注入 `win.azureSignOptions`，electron-builder 26.x 会通过 `Invoke-TrustedSigning` 完成签名；CI 同样执行签名校验。首次接入建议手动触发一次 `workflow_dispatch` 验证签名步骤，再依赖自动发布。

> 签名不能替代 SmartScreen 信誉：新证书仍可能需要一段时间的下载量积累；企业安全软件对静默安装的拦截也仍会走失败恢复与手动重装指引。

# 《幸福里 404：夜间抄表守则》项目上下文（CONTEXT）

> 最后扫描确认：2026-12-08（基于仓库真实代码、`git status`、`npm run check` 实测；未确认项已标 `[待确认]`）。

## 1. 项目是什么
- **定位**：第一人称复古 3D 像素风 · 中式民俗规则怪谈恐怖游戏（仓库名 `xingfuli-404`，当前 `package.json` 版本 `2.13.10`）。
- **背景与主角**：1999 年 11 月 27 日深夜 `00:05`，供电所临时抄表员**陈默**（老周徒弟）手持老旧铁壳手电与木夹板，在凌晨 `05:55` 前巡查即将拆迁的幸福里 4 号楼（1F–7F），完成抄表并追查老周失联及 404 室火灾真相。
- **核心设定**：「楼是认纸的」——纸上签过谁的名字，楼就留谁。

## 2. 技术栈
- **前端与 3D 引擎**：`React 19` + `TypeScript 7` + `Three.js 0.187`（WebGL2 + 自定义胶片抖动着色器 `ANALOG_HORROR_FILM_SHADER`）+ `Tailwind CSS v4` + `Web Audio API` 程序化音效 + `Vite 8` + `vite-plugin-pwa`。
- **资产制作链**：`Blender 4.5.17` 无头脚本（`art-source/blender/scripts/` → `public/models/*.glb`）+ Python 贴图生成（`scripts/generate_immersion_decals.py` → `src/assets/textures/decals/`）。
- **桌面端与 CI**：`Electron 35.7.5` + `electron-builder 26.18.0`（Windows NSIS 安装程序 + `.blockmap` 差量自更新 + WSH GUI 安装进度窗）、Node 原生 `node:test` + `tsx --test`、GitHub Actions（`.github/workflows/build-windows-exe.yml`、`deploy.yml`）。

## 3. 核心玩法
- **单层主循环**：推开常闭防火门进楼 → 搜屋找铜钥匙 → 按 `E` 开电表箱特写核对（正常表 `E` 签字，异常表 `Q` 拒签，**签错异常表立即触发鬼脸突脸判死**）→ 找到配电间按 `E` 拉闸解除楼梯门禁 → 推防火门上楼。
- **规则与异常**：6 条守则 + 12 种民俗异常（白事挽联、猫眼反窥、红绣花鞋、404 门缝鬼手、电弧疯转、倒转渗灰、黑印假通知；以及红灯按 `F` 关灯静立后 `Space` 跺脚、戏腔低头盯地、停电找红灯户按 `R` 敲门核验）。
- **女鬼与躲避**：女鬼**林素秋**带 35 骨次级物理，在拐角窥视并可主动推门追捕；靠近屋内衣柜或走廊铁柜按 `E` 躲入自动熄灯，被追至柜外窥探时须按住 `Space` 屏息。
- **叙事与三结局**：何所长 CH-04 非阻塞对讲机（`1/2/3`/沉默分支）+ 老周 6 页笔记 + 7F「四〇四 · 全楼总表」抉择，通向三结局：`normal`（侥幸下班）/ `true`（404 结案）/ `hidden`（顶替），解锁 `localStorage` 持久异常图鉴。

## 4. 现在做到哪了
- **已提交基准（`v2.13.10`，commit `7cd6c59`）**：
  - 完整可通关 1F–7F 主循环、首页 4 场景 16:9 电压轮播（已移除封面工坊）、1999 CRT 自检与 4 幕开场、6F 老周序章（含假死亡演练）+ 1F 7 步教程。
  - ±89° 全向自由视角、3D 实体射线精准准星交互（`interactionFocus.ts`）、动态门扇碰撞（`doorGeometry.ts`）、真实推防火门换层演出（`fireDoorTransition.ts`）。
  - Windows Electron NSIS 安装包 + `.blockmap` 差量更新 + 失败回拉/启动守护自动回滚链路完整。
- **工作区当前未提交实装（2026-12-07 晚间，刚跑过 `npm run check` 全绿，尚未 `git commit`）**：
  - **1F/2F 扩建与 90 年代道具**：1F 扩为 5 功能空间/6 单元（含传达室信箱与 101 两进套间）；2F 从 11×11 升级为 **13×13 8 间实景房多环筒子楼**（201 两进套间、203 豆腐坊、202 裁缝间、204 书房、205 公共澡堂、配电间 + 2 把钥匙链），新增 11 个 90 年代 GLB 道具并接入家具碰撞与两阶段 BFS 校验。
  - **墙面 decals 管线**：生成春联/挽联、福字、101–704 门牌、牛皮癣广告、安全画、公告栏通知贴图并挂载至楼层。
  - **不可进假门交互**：住户假门支持 `E` 试推（反锁晃动并提示按 `R`）与 `R` 敲门（6 种随机/递进门后反应、门框/镜头震动及 7 种新音效）。
  - **女鬼瞬灭闪退**：`retreatDurationSec` 缩至 0.14s 并硬切 0 不透明度，配断电电弧音效。
- **未完成 / 待确认项**：
  - `floorFurnitureLayout.ts` 目前仅实装 `1F`、`2F` 房间家具，**3F–7F 家具配置仍为空**（是否继续按此规格补齐 3F–7F `[待确认]`）。
  - 本轮未提交代码尚未做实机浏览器游玩/视觉验收 `[待确认]`，尚未刷新提交版 `CODEBASE_MAP.md` 与重打桌面端发布 `[待确认]`。
  - `README.md` 第 75 行下载表仍写旧版本号 `v2.13.9`；`v2.13.10` 是否已在 GitHub Actions 完成正式推流发版 `[待确认]`。

## 5. 关键决策和为什么这样定（勿重复发问）
1. **坚持 Three.js + React + Electron，不换 Unity/Unreal**：纯函数引擎、HUD 与差量桌面端体系已成型且包体轻量化，换引擎等于推翻重写全部代码与分发链路。
2. **零高频重渲染隔离**：60Hz rAF 与 20Hz 固定步长严禁调用 `CorridorPreview` 的 `useState`；高频状态统一走 `gameStore.ts` / `playerPoseStore.ts` + HUD 量化订阅。
3. **纯函数内核与 3D 渲染分离**：`src/utils/*.ts` 保持零 React / 零 Three.js 依赖以支持 `tsx --test` 毫秒级单测；门碰撞统一走 `doorGeometry.ts`，准星交互统一走 `interactionFocus.ts`，严禁破坏 `document.body.dataset` 探针键名。
4. **3D 零卡顿红线**：静态合批 + 共享 GLB 模板保护 + `sceneWarmupEngine.ts` 启动预编译；调色统一走 GPU shader uniform，禁止全屏 CSS `filter` 和运行时开关灯光 `castShadow`。
5. **硬核无小地图设计**：v2.4.0 起永久移除雷达小地图，改用 3D 搪瓷门牌、墙面油漆路标、安全出口灯箱导视。
6. **公网仅做下载着陆页 + 自研差量更新**：仅 Electron 与 `localhost` 可直接游玩，避免公网低配浏览器掉帧毁体验；Windows 仅产 NSIS 安装程序（已下线便携版），沿用自研 `.blockmap` 状态机而不用 `electron-updater` 双状态机冲突；发版仅靠修改版本号后推送 `main`，严禁擅自 `git push` 或手动打 tag。
7. **固定核心叙事与角色**：主角陈默、老周、何所长、林素秋、小蒋、齐师傅；保留 4 幕开场、6 页老周笔记、`MASTER_METER_ID = 'meter-7f-master'` 与三结局架构。

# 02 号带 · 二楼豆腐坊

从 [启动游戏.cmd](../启动游戏.cmd) 进入「开始巡楼」，点 02 纸套或按数字 2。录像带自动入机，电视先播磨机，再进入二楼。交班回选带桌。重选这盘会重新调查，一楼的「继续巡楼」使用原存档。

[实机短片](screenshots/ue5_02_intro.mp4) · [放带](screenshots/ue5_02_insert.png) · [电视](screenshots/ue5_02_play.png) · [100%](screenshots/ue5_02_ready.png) · [第一帧](screenshots/ue5_02_first.png) · [一秒后](screenshots/ue5_02_later.png)

## 这盘录像带里要做什么

何所长让陈默把二〇三的账并到三〇三。抄表单上已经有了陈默的签名，可他今晚才进门。哪一项能证明这台磨还在用电？

按 **Tab** 查看二楼抄表板。准星对准门、钥匙或设备后按 **E** 操作。表单里 **E** 签收、**Q** 退单、**R** 收起。拿到底联后按 **R** 翻面，**E** 留存，**Q** 放回。

![二楼磨机](screenshots/ue5_02_spinning.png)

<details>
<summary>展开查看完整路线和交班条件</summary>

1. 先去 [201 电视柜旁](screenshots/ue5_02_key.png) 取配电间钥匙，再到 [202 缝纫机旁](screenshots/ue5_02_sewing.png) 找后厨钥匙。两把钥匙可以交换顺序。
2. 从豆腐坊进后厨。先看 [203 的抄表单](screenshots/ue5_02_meter.png)，对照上期底数 0404.9 和本期 0404.4。拉下 203 分闸，回去看 [磨机](screenshots/ue5_02_mill.png)。两处灯灭了，磨盘还在转。对照机身编号 8706–044。
3. 回后厨翻查六月三十日的 [存根正面](screenshots/ue5_02_front.png) 和 [背面](screenshots/ue5_02_back.png)。确认是同一台磨，留存底联。对准 203 表箱按 E，再按 Q 退单。没有底联时会退回调查。
4. 北廊、公用澡堂、书房和配电间这四块表可以先查。逐张核对并签收。重复签收、错退正常表和误签 203 均不会增加核验数。
5. 退回 203 后，到配电间核对 [处置单](screenshots/ue5_02_breaker.png)，隔离私接支路。磨盘减速停下，磨机附近的声源随之关闭。核对 [抄表板](screenshots/ue5_02_board.png)，五处都勾完后回起点，面对墙上的交班簿按 E，[确认交班](screenshots/ue5_02_end.png)。

二楼只留下「转三〇三」和未签收的回执。三楼的另一联及两张纸对孔的玩法见 [第 044 号存根](UE5_PATROL_044.md)。当前二楼是独立调查，没有接入一楼的林素秋追逐或跨楼层续存。

</details>

## 工程和复测

- 关卡 `L_2F_BeanMill` 使用 `Data/story_floors.json` 第二层。106 块楼板、160 段墙、10 扇门、2 把钥匙和 5 块电表。201 电视柜、202 缝纫机、冰箱、挂扇等沿用项目中的怀旧家具。静态部分合批，交互对象独立保留碰撞和准星判定。
- [地图与物件](../ue5-demo/scripts/case02_scene.py) · [交互和 HUD](../ue5-demo/scripts/case02_play.py) · [坐标、读数和判定](../ue5-demo/scripts/case02_data.py) · [纸张与标牌](../ue5-demo/scripts/case02_print.py) · [关卡装配](../ue5-demo/scripts/build_case02.py) · [选带与加载](UE5_UI.md#从选带到进楼)
- 装配依赖已导入的 UE 本地素材。换机保留 `ue5-demo/RawAssets/TapeDesk` 中 20 张 JPG 和 `art-source/opening_cinema/textures/desk/playback` 中 66 张电视画面。常规装配会重建二楼的印刷品、场景和蓝图。单独重做 02 动画可用 Blender 执行 `render_tape_playback.py -- 02`，再用系统 Python 执行 `pack_tape_playback.py 2`。
- 在独立工程镜像上运行以下命令。脚本为每次运行新建用户目录，避免写入玩家存档。若需复测存档保护，给第二条命令追加 `--save-fixture` 和有一楼进度的测试存档路径。脚本只读样本，复制后才启动游戏。

```powershell
$copy = 'D:/scare_game/ue5-demo/Saved/BeanCase02/Xingfuli404Demo.uproject'
python -B ue5-demo/scripts/verify_tape_flow.py --copy $copy --tape 2 --video
python -B ue5-demo/scripts/verify_case02.py --copy $copy
```

### 2026-12-31 本机实测

二楼与选带桌的 6 个蓝图编译无警告、无错误。UE 5.9 离屏运行通过菜单、选带、入机、载入和交班回桌检查。进度包含 12 个实际依赖、目标世界、流送同步和 10 批出生视角检查。切图与流送在同一帧完成时，进度会从 12 跳至 14。

录制 292 帧，1600×900，按 30 帧每秒回放。以 0 起算，第 227 帧显示 100%，第 228 帧开放操作。216 个静态画面分区与首帧相比，1、5、15、30 帧后的平均绝对亮度差依次为 0.13、0.37、0.79、0.74（满量程 255）。短片为固定步长静音录制，实际读盘时间随机器而变。检查范围限出生视角。

自动化用 UE 调试定位跨房间，交互由引擎按键触发。另用 W 走过 201 和豆腐坊的门，未开锁时被后厨门挡住。空档和已有一楼进度两次验收都回到选带桌，后一次将交班后的 Slot01 与测试原件逐字节比较，完全一致。两次实测磨机转速依次为每秒 95 度、分闸断开后每秒 95 度、隔离后每秒 0 度。真人全程步行、耳机听感、低配真机与 Win64 Shipping 仍需复测。

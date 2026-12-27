#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
主菜单 / 暂停 / 设置 / 档案 / 守则 贴图生成器（three.js 同源简洁风）
用法：python menu_textures.py <out_dir>
输出尺寸、按钮槽位与蓝图命中/高亮坐标严格保持一致。
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ui_theme as T  # noqa: E402

out_dir = Path(sys.argv[1])
out_dir.mkdir(parents=True, exist_ok=True)
save = T.save_if_changed

# ---------------------------------------------------------------------------
# 1. Main Menu Title Emblem Header (540x270) — brush title + thin subtitle + quote
# ---------------------------------------------------------------------------
img = T.new(540, 270)
d = ImageDraw.Draw(img)
d.ellipse([8, 10, 18, 20], fill=(224, 58, 48, 250))
T.text_l(d, 26, 4, "REC", T.mono(15, True), (241, 94, 84, 250))
T.text_l(d, 66, 6, "|  VHS-SP · CH-04   1999-11-27 00:00", T.mono(13), (207, 199, 178, 196))
T.text_l(d, 10, 34, "城南供电所 · 1999-11-27 · 供南字第 044 号", T.serif(14, 500), (207, 199, 178, 196))
f_brush = T.brush(100)
t_main = "幸福里"
T.text_l(d, 6, 56, t_main, f_brush, (238, 232, 212, 252))
w_main = int(d.textlength(t_main, font=f_brush))
T.text_l(d, 6 + w_main + 6, 60, "404", T.brush(92), (181, 42, 36, 252))
seal = T.new(72, 72)
sd = ImageDraw.Draw(seal)
sd.rectangle([4, 4, 67, 67], fill=(148, 28, 24, 242), outline=(228, 92, 78, 220), width=1)
T.text_c(sd, 36, 14, "封存", T.serif(16, 700), (252, 228, 216, 252))
T.text_c(sd, 36, 40, "待拆", T.serif(16, 700), (252, 228, 216, 252))
img.alpha_composite(seal.rotate(8, resample=Image.Resampling.BICUBIC), (452, 54))
T.text_l(d, 12, 166, "—— 夜间抄表守则", T.serif(28, 500), T.GOLD)
T.accent(d, 10, 214, 240, (185, 50, 41, 220), 2)
T.text_l(d, 22, 207, "“照着木夹板上写的做，别自己拿主意。”", T.kai(21), (201, 191, 168, 232))
save(img, out_dir / "T_Menu_Header.png")

# 1b. Top-right CAM / seal strip (420x40)
tr = T.new(420, 40)
trd = ImageDraw.Draw(tr)
T.panel(trd, [4, 4, 154, 34], fill=(34, 9, 8, 166), outline=(201, 60, 50, 98), radius=1, width=1)
T.text_c(trd, 79, 10, "封存待拆 · 夜间禁入", T.serif(13, 600), (231, 141, 132, 230))
T.text_r(trd, 412, 13, "CAM 01/04 · 404 门廊", T.mono(13), (184, 176, 157, 184))
save(tr, out_dir / "T_Menu_TopRight.png")

# 1c. Full-screen vignette + 4-corner hairline frame (1280x720)
mcrt = T.new(1280, 720)
vig = Image.new("L", (320, 180), 0)
vp = vig.load()
for yy in range(180):
    for xx in range(320):
        dx = (xx - 160) / 160.0
        dy = (yy - 90) / 90.0
        r = (dx * dx + dy * dy) ** 0.5
        vp[xx, yy] = 0 if r < 0.45 else min(205, int((r - 0.45) / 0.85 * 205))
vig = vig.resize((1280, 720), Image.Resampling.BILINEAR)
vlay = Image.new("RGBA", (1280, 720), (2, 2, 2, 0))
vlay.putalpha(vig)
mcrt = Image.alpha_composite(mcrt, vlay)
mcd = ImageDraw.Draw(mcrt)
mcd.rectangle([12, 12, 1267, 68], fill=(212, 228, 214, 8))
mcd.rectangle([12, 12, 1267, 30], fill=(216, 62, 52, 8))
for cx, sx in ((20, 1), (1260, -1)):
    for cy, sy in ((20, 1), (700, -1)):
        mcd.line([(cx, cy), (cx + 16 * sx, cy)], fill=(216, 207, 184, 62), width=1)
        mcd.line([(cx, cy), (cx, cy + 16 * sy)], fill=(216, 207, 184, 62), width=1)
save(mcrt, out_dir / "T_Menu_CrtFrame.png")

# ---------------------------------------------------------------------------
# 2. Main Menu Footer (560x52)
# ---------------------------------------------------------------------------
ft = T.new(560, 52)
fd = ImageDraw.Draw(ft)
T.hairline(fd, 6, 546, 4, T.LINE_SOFT)
T.text_l(fd, 8, 14, "供南字第 044 号 · v3.0.0 UE5", T.mono(12), (155, 147, 128, 148))
T.text_r(fd, 548, 16, "[V] 电影 · [K] 守则 · [Q] 退出", T.serif(11, 500), (155, 147, 128, 148))
save(ft, out_dir / "T_Menu_Footer.png")

# ---------------------------------------------------------------------------
# 3. Main Menu Buttons (420x58) — borderless rows, title + muted subtitle
#    (Selection highlight is drawn by the HUD blueprint: red bar + soft tint)
# ---------------------------------------------------------------------------
btn_specs = [
    ("T_Menu_Btn_Continue.png", "继续巡楼", "接着上次 1F 台账进度"),
    ("T_Menu_Btn_New.png", "开始巡楼", "从头开始 1F 夜间抄表"),
    ("T_Menu_Btn_Controls.png", "操作与守则", "键位说明与六条禁令"),
    ("T_Menu_Btn_Archive.png", "异常档案", "已解锁异象与通关记录"),
    ("T_Menu_Btn_Settings.png", "系统设置", "灵敏度 / 视野 / 画质 / FPS"),
    ("T_Menu_Btn_Quit.png", "退出游戏", "结束本次夜间值班"),
]
for fname, title, sub in btn_specs:
    b = T.new(420, 58)
    bd = ImageDraw.Draw(b)
    T.text_l(bd, 14, 7, title, T.serif(34, 600), (247, 240, 224, 240))
    save(b, out_dir / fname)

# 3b. Featured New-Player #1 Top Button: 新手教程（推荐）
bt = T.new(420, 58)
btd = ImageDraw.Draw(bt)
T.text_l(btd, 14, 7, "新手教程", T.serif(34, 600), (247, 240, 224, 240))
save(bt, out_dir / "T_Menu_Btn_Tutorial.png")

# 3c. Veteran Bottom-Right Archival Card: 老周留档 · 复训 (360x152)
rc = T.new(360, 152)
rcd = ImageDraw.Draw(rc)
T.panel(rcd, [4, 14, 356, 146], fill=(18, 14, 11, 212), outline=(165, 142, 99, 84), radius=1, width=1)
rcd.polygon([(20, 2), (82, 6), (76, 22), (14, 18)], fill=(143, 36, 29, 192))
T.text_l(rcd, 22, 38, "TAPE-00 · 老周留档", T.mono(12), (181, 163, 126, 200))
T.text_l(rcd, 22, 66, "重温新手教程", T.serif(22, 600), (235, 225, 200, 250))
T.text_l(rcd, 22, 108, "6F 失联夜 · 守则与抄表演练", T.serif(13, 500), (155, 144, 121, 220))
rcd.rectangle([294, 48, 336, 90], outline=(201, 74, 58, 200), width=2)
T.text_c(rcd, 315, 55, "复训", T.serif(14, 700), (222, 92, 76, 236))
save(rc, out_dir / "T_Menu_RetrainCard.png")

# 3c-bis. "重温开场电影" strip (680x88) -> [V] / click
oc = T.new(680, 88)
ocd = ImageDraw.Draw(oc)
save(oc, out_dir / "T_Menu_Card_Cinema.png")

# 3d. Conditional In-Game Pause Skip Tutorial Button Strip (520x56)
skp = T.new(520, 56)
skpd = ImageDraw.Draw(skp)
T.panel(skpd, [2, 2, 517, 53], fill=(22, 14, 12, 232), outline=(160, 84, 70, 190), radius=2, width=1)
T.accent(skpd, 2, 3, 52, T.RED, 3)
T.text_c(skpd, 260, 14, "跳过新手教程 · 直接进入 1F 正式巡楼  [K]", T.serif(19, 600), T.CREAM)
save(skp, out_dir / "T_Pause_SkipTutBtn.png")

# ---------------------------------------------------------------------------
# 4. Controls & 6 Rules Panel (820x540) — paper register on wooden board
# ---------------------------------------------------------------------------
cp = T.new(820, 540)
cd = ImageDraw.Draw(cp)
T.panel(cd, [2, 2, 817, 537], fill=(46, 34, 24, 248), outline=(112, 84, 52, 230), radius=6, width=2)
cd.rectangle([14, 14, 805, 525], fill=T.PAPER, outline=(96, 76, 52, 224), width=1)
cd.rectangle([20, 20, 799, 76], fill=(34, 28, 20, 240))
T.text_c(cd, 410, 30, "操作与夜间抄表守则  ·  城南供电所 1999", T.serif(25, 700), T.CREAM)
T.text_l(cd, 38, 92, "【基础键位（原版 100% 还原）】", T.serif(18, 700), (138, 30, 24, 250))
ctrls = [
    "W A S D    行走移动（Shift 体力奔跑）",
    "E 键       推门 / 拾取 / 进出衣柜 / 正常签字",
    "Q 键       电表特写内：发现异常 · 拒绝签字",
    "R 键       敲响住户防盗门三下（断电核验）",
    "Space 键   走廊跺脚震灯 / 衣柜内按住屏息",
    "F 键       开关老式手电（衣柜内自动熄灭）",
    "1 / 2 / 3  CH-04 对讲机回复（追问/顺从/顶撞）",
    "Tab / F2   六条守则木夹板 / 540p 复古画质切换",
    "P / Esc    暂停菜单与实时系统设置（重开本层）",
]
y = 126
for c_ln in ctrls:
    cd.text((38, y), c_ln, font=T.fit_font(cd, c_ln, 356, 15, 500), fill=T.PAPER_INK)
    y += 34
cd.line([(406, 90), (406, 434)], fill=(126, 106, 82, 150), width=1)
T.text_l(cd, 422, 92, "【六条夜间抄表守则】", T.serif(18, 700), (138, 30, 24, 250))
rules6 = [
    "一、常规作业：逐一查验本层四处电表，正常按 [E] 签字。",
    "二、退避原则：倒转渗灰/电弧表严禁签字，按 [Q] 拒签。",
    "三、红灯屏息：红灯亮即关手电 [F] 站定，灭后 [Space] 跺脚。",
    "四、非礼勿视：闻戏曲声低头盯地砖或 [E] 躲衣柜按住 [Space]。",
    "五、断电核验：停电时赴红灯户门按 [R] 敲三下，闻咳即走。",
    "六、防伪警示：黑章红纸《补充通知》皆伪造，切勿照办。",
]
y = 128
for r_ln in rules6:
    cd.text((422, y), r_ln, font=T.fit_font(cd, r_ln, 370, 15, 500), fill=T.PAPER_INK)
    y += 50
T.panel(cd, [265, 452, 555, 504], fill=(30, 24, 18, 238), outline=T.LINE_GOLD, radius=2, width=1)
T.text_c(cd, 410, 466, "[Esc / 右键 / 点击] 返回主菜单", T.serif(18, 600), T.CREAM)
save(cp, out_dir / "T_Menu_Panel_Controls.png")

# ---------------------------------------------------------------------------
# 5. Anomaly Archive Panel (820x540) — three.js dark-green archive
# ---------------------------------------------------------------------------
ap = T.new(820, 540)
ad = ImageDraw.Draw(ap)
T.panel(ad, [2, 2, 817, 537], fill=T.INK, outline=T.LINE, radius=3, width=1)
T.text_l(ad, 44, 24, "城南供电所 · 异常档案封存库", T.serif(14, 600), T.GOLD)
T.text_l(ad, 44, 46, "异常档案卷宗", T.serif(30, 600), T.BRIGHT)
T.hairline(ad, 44, 776, 96, T.LINE_SOFT)
arch_rows = [
    ("档案 01 · 102 室倒转黑灰表", "读数锁死 0404.4，表盘逆向疾转并渗出暗红湿灰"),
    ("档案 02 · 104 室老周红签电弧表", "台账已被涂满红字“老周已签”，触笔即爆高压电弧"),
    ("档案 03 · 1F 铁窗异影（林素秋）", "尽头冷雨铁窗下静止蓝衣女影，靠近 4.8 米骤暗消逝"),
    ("档案 04 · 1F 夜间归档通关次数", "已完成全部四户核销并安全拉合 L 拐角配电总闸次数"),
]
ry = 108
for title, desc in arch_rows:
    T.panel(ad, [38, ry, 782, ry + 74], fill=(14, 28, 20, 226), outline=T.LINE_SOFT, radius=2, width=1)
    ad.text((56, ry + 11), title, font=T.serif(21, 600), fill=T.CREAM)
    ad.text((56, ry + 44), desc, font=T.serif(14, 500), fill=T.MUTED)
    ry += 86
T.panel(ad, [265, 456, 555, 506], fill=(10, 22, 16, 230), outline=T.LINE_GOLD, radius=2, width=1)
T.text_c(ad, 410, 469, "[Esc / 右键 / 点击] 返回主菜单", T.serif(18, 600), T.CREAM)
save(ap, out_dir / "T_Menu_Panel_Archive.png")

# ---------------------------------------------------------------------------
# 6. Settings Panel (820x570) — shared by Main Menu & Pause Settings
#    Row geometry mirrors SET_ROW_Y0=0.246 / SET_ROW_STEP=0.078 inside
#    SET_PANEL (0.18..0.82, 0.12..0.88); value tags overlay x=497..707.
# ---------------------------------------------------------------------------
sp = T.new(820, 570)
sd = ImageDraw.Draw(sp)
T.panel(sd, [2, 2, 817, 567], fill=T.INK, outline=T.LINE, radius=3, width=1)
T.text_l(sd, 44, 22, "1999 客户端参数配置", T.serif(13, 600), T.GOLD)
T.text_l(sd, 44, 42, "系统设置", T.serif(30, 600), T.BRIGHT)
T.hairline(sd, 44, 776, 94, T.LINE_SOFT)
set_rows = [
    ("鼠标灵敏度", "控制第一人称镜头转向速度"),
    ("水平视野 FOV", "第一人称摄像机视角范围"),
    ("反转鼠标 Y 轴", "开启后向上推鼠标镜头向下俯视"),
    ("画面质量预设", "实时调节 Lumen GI / 阴影 / 反射品质"),
    ("显示帧率 FPS", "在屏幕右上角实时显示当前帧率"),
    ("540p 复古画质", "960×540 Bayer 有序抖动复古 VHS [F2 切换]"),
    ("保存设置并返回", "写入本地档案 Xingfuli404_Slot01"),
]
for idx, (lbl, sub) in enumerate(set_rows):
    ny = 0.246 + idx * 0.078
    ly = int(round((ny - 0.12) / 0.76 * 570))
    lh = int(round(0.062 / 0.76 * 570))
    T.hairline(sd, 56, 764, ly + lh + 6, T.LINE_SOFT)
    if idx == 6:
        T.panel(sd, [44, ly, 776, ly + lh], fill=(18, 34, 24, 230), outline=T.LINE_GOLD, radius=2, width=1)
        T.text_l(sd, 64, ly + 10, lbl, T.serif(20, 600), T.GOLD)
        T.text_l(sd, 222, ly + 15, sub, T.serif(13, 500), T.MUTED)
        T.text_r(sd, 752, ly + 12, "[Enter / 点击]", T.serif(15, 600), T.GOLD)
    else:
        T.text_l(sd, 64, ly + 9, lbl, T.serif(20, 600), T.CREAM)
        T.text_l(sd, 222, ly + 14, sub, T.fit_font(sd, sub, 244, 13, 500), T.MUTED)
        T.text_l(sd, 478, ly + 9, "<", T.serif(21, 600), T.GOLD)
        T.text_l(sd, 724, ly + 9, ">", T.serif(21, 600), T.GOLD)
T.text_fit_c(sd, 410, 530, "[W/S] 切换项目    [A/D / 点击左右] 调节参数    [F2] 540p 开关    [Esc] 返回", 760, 12, T.DIM, 500)
save(sp, out_dir / "T_Menu_Panel_Settings.png")

# ---------------------------------------------------------------------------
# 7. In-Game Pause Panel (520x490) — maps PAUSE_PANEL (0.31..0.69, 0.16..0.84)
#    Button slots: y = 0.315 + idx*0.088, h = 0.070 (text only; blueprint draws
#    the red bar + soft tint on the selected slot).
# ---------------------------------------------------------------------------
pp = T.new(520, 490)
pd = ImageDraw.Draw(pp)
T.panel(pd, [2, 2, 517, 487], fill=T.INK, outline=T.LINE, radius=3, width=1)
T.text_c(pd, 260, 22, "幸福里 404 · 1F 走廊夜间抄表", T.serif(13, 500), T.GOLD)
T.text_c(pd, 260, 40, "巡楼暂停", T.serif(30, 600), T.BRIGHT)
T.hairline(pd, 48, 472, 92, T.LINE_SOFT)
pause_items = [
    "继续巡楼  [P / Esc]",
    "重新开始本层",
    "系统设置",
    "返回暗室桌",
    "退出游戏",
]
for idx, txt in enumerate(pause_items):
    ny = 0.315 + idx * 0.088
    ly = int(round((ny - 0.16) / 0.68 * 490))
    lh = int(round(0.070 / 0.68 * 490))
    T.text_c(pd, 260, ly + 13, txt, T.serif(22, 600), T.CREAM)
T.text_c(pd, 260, 448, "[W/S] 选择    [Enter] 确认    [Esc] 继续", T.serif(12, 500), T.DIM)
save(pp, out_dir / "T_Pause_Panel.png")

# ---------------------------------------------------------------------------
# 8. Crisp Value Tags (220x42 RGBA)
# ---------------------------------------------------------------------------
tag_specs = [
    ("T_Tag_Off.png", "关", T.MUTED, (16, 24, 20, 226)),
    ("T_Tag_On.png", "开", T.GREEN, (18, 40, 28, 232)),
    ("T_Tag_Qual_0.png", "省电中画质", T.BLUE, (14, 26, 34, 228)),
    ("T_Tag_Qual_1.png", "平衡高画质", T.GOLD, (28, 26, 14, 230)),
    ("T_Tag_Qual_2.png", "极致光影", T.RED_BRIGHT, (38, 16, 14, 232)),
    ("T_Tag_Locked.png", "未发现", T.MUTED, (18, 24, 20, 222)),
    ("T_Tag_Unlocked.png", "已解锁", T.RED_BRIGHT, (38, 16, 14, 232)),
    ("T_Tag_Sens_0.png", "0.5x  极稳", T.CREAM, (14, 26, 20, 228)),
    ("T_Tag_Sens_1.png", "0.8x  柔和", T.CREAM, (14, 26, 20, 228)),
    ("T_Tag_Sens_2.png", "1.0x  标准", T.GOLD, (26, 26, 16, 232)),
    ("T_Tag_Sens_3.png", "1.3x  敏捷", T.CREAM, (14, 26, 20, 228)),
    ("T_Tag_Sens_4.png", "1.6x  疾速", T.CREAM, (14, 26, 20, 228)),
    ("T_Tag_Fov_0.png", "65°  压迫", T.CREAM, (14, 26, 20, 228)),
    ("T_Tag_Fov_1.png", "70°  标准", T.GOLD, (26, 26, 16, 232)),
    ("T_Tag_Fov_2.png", "80°  宽景", T.CREAM, (14, 26, 20, 228)),
    ("T_Tag_Fov_3.png", "90°  广角", T.CREAM, (14, 26, 20, 228)),
]
for fname, label, col, fill in tag_specs:
    tg = T.new(220, 42)
    td = ImageDraw.Draw(tg)
    T.panel(td, [2, 2, 217, 39], fill=fill, outline=(col[0], col[1], col[2], 180), radius=2, width=1)
    T.text_c(td, 110, 10, label, T.serif(17, 600), col)
    save(tg, out_dir / fname)

print("MENU_HUD_PNGS_OK")

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
1F HUD 贴图生成器（three.js 同源简洁风）
用法：python hud_1f_textures.py <out_dir> <godot-client/data/singleplayer_floors.json>
所有输出尺寸与蓝图绘制坐标保持一一对应，仅重绘视觉语言：
深墨绿半透明面板 + 1px 细边框 + 米白衬线 / 暖金强调 / 暗红警示。
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ui_theme as T  # noqa: E402

out_dir = Path(sys.argv[1])
sp_json_path = Path(sys.argv[2])
out_dir.mkdir(parents=True, exist_ok=True)

sp_data = json.loads(sp_json_path.read_text(encoding="utf-8")) if sp_json_path.is_file() else {}
rules_data = sp_data.get("rules", [])
f1_data = next((f for f in sp_data.get("floors", []) if f.get("floorNumber") == 1), {})
note_1f = f1_data.get("storyNote", {})

save = T.save_if_changed
SH = (1, 1, T.SHADOW)

# ---------------------------------------------------------------------------
# 1. Top-Left VCR OSD (260x34) — exact three.js VhsTapeFrameOverlay spec
#    "PLAY ▶ SP" 10.5px mono #e1eee0/80 + "TAPE-01 · 1F · 1999.11.27"
# ---------------------------------------------------------------------------
img = T.new(260, 34)
d = ImageDraw.Draw(img)
T.text_l(d, 4, 0, "PLAY ▶", T.mono(15, True), (225, 238, 224, 214), shadow=SH)
T.text_l(d, 62, 2, "SP", T.mono(14), (206, 222, 199, 198), shadow=SH)
T.text_l(d, 4, 18, "TAPE-01 · 1F · 1999.11.27", T.mono(12), (206, 222, 199, 184), shadow=SH)
save(img, out_dir / "T_HUD_RecBadge.png")

# ---------------------------------------------------------------------------
# 2. Top-Left Floor / Meter Objectives (260x46) — rendered in place of the old
#    top-right progress card; exact three.js CorridorPreview.tsx:3877-3897
# ---------------------------------------------------------------------------
for n in range(5):
    p = T.new(260, 46)
    pd = ImageDraw.Draw(p)
    f_room = T.serif(14, 500)
    T.text_l(pd, 4, 0, "1F · ", T.mono(14), (213, 222, 206, 188), shadow=SH)
    T.text_l(pd, 44, 0, "南门厅", f_room, (213, 222, 206, 188), shadow=SH)
    col = (146, 214, 160, 240) if n == 4 else (242, 235, 214, 240)
    T.text_l(pd, 4, 21, f"查电表 {n}/4", T.serif(20, 600), col, shadow=SH)
    save(p, out_dir / f"T_HUD_Progress_{n}.png")

# ---------------------------------------------------------------------------
# 2b. Full-screen CRT bezel + vignette + scanline wash (1280x720)
#     Matches VhsTapeFrameOverlay.tsx:60-121 (12px black inset, 1px hairline,
#     deep radial vignette, corner masks, top glass sheen).
# ---------------------------------------------------------------------------
crt = T.new(1280, 720)
cd = ImageDraw.Draw(crt)
cd.rectangle([0, 0, 1279, 11], fill=(2, 3, 2, 250))
cd.rectangle([0, 708, 1279, 719], fill=(2, 3, 2, 250))
cd.rectangle([0, 0, 11, 719], fill=(2, 3, 2, 250))
cd.rectangle([1268, 0, 1279, 719], fill=(2, 3, 2, 250))
cd.rectangle([12, 12, 1267, 707], outline=(176, 192, 170, 30), width=1)
# Radial dark vignette (built as a grayscale alpha mask image)
mask = Image.new("L", (320, 180), 0)
mp = mask.load()
for yy in range(180):
    for xx in range(320):
        dx = (xx - 160) / 160.0
        dy = (yy - 90) / 90.0
        r = (dx * dx + dy * dy) ** 0.5
        v = 0 if r < 0.56 else min(215, int((r - 0.56) / 0.82 * 215))
        mp[xx, yy] = v
mask = mask.resize((1280, 720), Image.Resampling.BILINEAR)
vig = Image.new("RGBA", (1280, 720), (1, 2, 1, 0))
vig.putalpha(mask)
crt = Image.alpha_composite(crt, vig)
# Subtle top scan sheen + thin horizontal scanlines
cd = ImageDraw.Draw(crt)
cd.rectangle([12, 12, 1267, 68], fill=(212, 228, 214, 8))
for sy in range(12, 708, 4):
    cd.line([(12, sy), (1267, sy)], fill=(0, 0, 0, 20), width=1)
# Rounded CRT corner masks
for cx, cy in ((12, 12), (1268, 12), (12, 708), (1268, 708)):
    cd.rectangle([cx - 12, cy - 12, cx + 12, cy + 12], fill=(2, 3, 2, 255))
save(crt, out_dir / "T_HUD_CrtFrame.png")

# Bottom-right VCR OSD (220x40)
vf = T.new(220, 40)
vfd = ImageDraw.Draw(vf)
T.text_r(vfd, 214, 2, "HI-FI 1999-11-27 00:05", T.mono(12), (226, 238, 220, 235), shadow=SH)
T.text_r(vfd, 214, 21, "CNT 00:01:404", T.mono(11), (198, 214, 192, 205), shadow=SH)
save(vf, out_dir / "T_HUD_VcrFooter.png")

# ---------------------------------------------------------------------------
# 3. 4 Real 1F Meter Box Close-Up Cards (640x456) — three.js MeterInspect style
# ---------------------------------------------------------------------------
meters = [
    {
        "file": "T_HUD_Meter_0.png",
        "title": "1F 门厅主电表箱",
        "tag": "表箱 #1 · 南门厅",
        "digits": "0 1 0 1 . 2",
        "anomaly": False,
        "disc_note": "铝盘缓慢正转 · 四户底册读数平稳吻合",
        "lines": [
            "表壳状态：老式胶木表壳干燥，玻璃罩无水雾与烧焦纸灰",
            "台账核对：101–104 分表匀速轻响，铝盘顺时针平稳转动",
        ],
        "note": "小蒋蓝笔：慢转才是活电。正常表按 [E] 签字核销即可。",
    },
    {
        "file": "T_HUD_Meter_1.png",
        "title": "101 里屋室内分表",
        "tag": "表箱 #2 · 101里屋",
        "digits": "0 4 0 4 . 4",
        "anomaly": True,
        "disc_note": "【异常】铝盘逆时针倒转 · 玻璃罩内积满烧焦纸灰！",
        "lines": [
            "表壳状态：箱门内侧留字「老周已经签过名了」（右手笔迹）",
            "台账核对：读数死锁 0404.4，违背第二条【退避原则】！",
        ],
        "note": "老周红笔：只签正常的表！给异常表落笔 [E] 当场生效必死！快按 [Q] 拒签！",
    },
    {
        "file": "T_HUD_Meter_2.png",
        "title": "西连廊拐角分表箱",
        "tag": "表箱 #3 · 西连廊",
        "digits": "0 1 0 4 . 0",
        "anomaly": False,
        "disc_note": "铝盘匀速正转 · 墙角返潮微鸣但回路正常",
        "lines": [
            "表壳状态：铅封完好无破损，接线端子牢固无放电火花",
            "台账核对：读数 0104.0 与城南供电所台账底册一致",
        ],
        "note": "小蒋蓝笔：盘转得稳，没渗灰没黑章，按 [E] 签字画勾。",
    },
    {
        "file": "T_HUD_Meter_3.png",
        "title": "物业工具房总分表",
        "tag": "表箱 #4 · 物业工具房",
        "digits": "跳闸 / 0404.4",
        "anomaly": True,
        "disc_note": "【异常】偷电狂转迸溅蓝白电弧 · 强行签字将触发反噬！",
        "lines": [
            "表壳状态：接线桩焦黑烧蚀，03 户铝盘疯转并发出刺耳嗡鸣",
            "台账核对：空开频繁跳闸、读数跳变 0404.4，属典型 B 类异常！",
        ],
        "note": "老周红笔：疯转带火花的一律严禁签字！立即按 [Q] 发现异常 · 拒绝签字！",
    },
]
for m in meters:
    mc = T.new(640, 456)
    md = ImageDraw.Draw(mc)
    is_abn = m["anomaly"]
    T.panel(md, [2, 2, 637, 453], fill=(10, 22, 16, 246), outline=(201, 74, 58, 214) if is_abn else T.LINE, radius=3, width=1)
    T.text_l(md, 30, 18, f"城南供电所 · {m['tag']}", T.serif(15, 600), T.GOLD)
    T.text_l(md, 30, 40, m["title"], T.serif(30, 600), T.BRIGHT)
    T.hairline(md, 30, 610, 92, T.LINE_SOFT)
    T.panel(md, [30, 104, 610, 208], fill=(5, 10, 7, 240), outline=(120, 52, 42, 220) if is_abn else T.LINE_SOFT, radius=2, width=1)
    T.text_l(md, 46, 114, "DD28 型单相电度表  220V 5(10)A  50Hz · 城南所 1999", T.serif(13, 500), T.DIM)
    digits = m["digits"]
    f_dig = T.serif(46, 700) if any(ord(ch) > 0x2E80 for ch in digits) else T.mono(56, True)
    T.text_l(md, 46, 134, digits, f_dig, T.RED_BRIGHT if is_abn else T.BRIGHT)
    T.text_r(md, 594, 172, "kWh", T.mono(17), T.DIM)
    T.text_l(md, 30, 222, m["disc_note"], T.fit_font(md, m["disc_note"], 580, 19, 600), T.RED_BRIGHT if is_abn else T.GOLD)
    T.text_l(md, 30, 258, "· " + m["lines"][0], T.serif(15, 500), (216, 208, 186, 244))
    T.text_l(md, 30, 286, "· " + m["lines"][1], T.serif(15, 500), (216, 208, 186, 244))
    T.hairline(md, 30, 610, 316, T.LINE_SOFT)
    T.text_l(md, 30, 326, m["note"], T.fit_font(md, m["note"], 580, 15, 600), T.RED_BRIGHT if is_abn else T.GOLD)
    T.panel(md, [30, 366, 310, 420], fill=(22, 44, 30, 240), outline=T.GREEN, radius=2, width=1)
    T.text_fit_c(md, 170, 381, "[E] 正常核销", 258, 21, (224, 244, 226, 252), 600)
    T.panel(md, [330, 366, 610, 420], fill=(56, 20, 16, 240), outline=T.RED, radius=2, width=1)
    T.text_fit_c(md, 470, 381, "[Q] 发现异常 · 拒绝签字", 258, 20, (255, 232, 224, 252), 600)
    T.text_c(md, 320, 430, "按 [Esc] 或移步离开收起电表箱（切勿给异常表按 E！）", T.serif(13, 500), T.DIM)
    save(mc, out_dir / m["file"])

# ---------------------------------------------------------------------------
# 4. Full 1999 Wooden Clipboard w/ ALL 6 VERBATIM Printed Rules (980x660)
# ---------------------------------------------------------------------------
cb = T.new(980, 660)
cd = ImageDraw.Draw(cb)
T.panel(cd, [4, 20, 975, 655], fill=(46, 34, 24, 248), outline=(112, 84, 52, 230), radius=6, width=2)
T.panel(cd, [380, 4, 600, 38], fill=(126, 122, 112, 250), outline=(66, 62, 54, 240), radius=4, width=1)
cd.rectangle([24, 38, 955, 636], fill=T.PAPER, outline=(96, 76, 52, 224), width=1)
cd.rectangle([32, 46, 947, 628], outline=(120, 98, 70, 120), width=1)
T.text_c(cd, 490, 50, "幸福里四号楼 · 夜间抄表守则", T.serif(26, 700), T.PAPER_INK)
T.text_c(cd, 490, 86, "城南供电所 · 供南字第 044 号 · 照着木夹板上写的做，别自己拿主意。", T.serif(14, 500), (132, 34, 26, 240))
T.hairline(cd, 48, 932, 110, (78, 62, 44, 175), 2)

f_rtitle = T.serif(15, 700)
f_rbody = T.serif(12, 500)
f_rnote = T.kai(14)
for idx in range(min(6, len(rules_data))):
    r = rules_data[idx]
    col = 0 if idx < 3 else 1
    row = idx % 3
    x0 = 46 if col == 0 else 502
    y0 = 118 + row * 148
    w_box = 434
    T.panel(cd, [x0, y0, x0 + w_box, y0 + 140], fill=(226, 216, 192, 214), outline=(140, 120, 90, 150), radius=2, width=1)
    cd.text((x0 + 12, y0 + 7), f"{r.get('tag','')} · 【{r.get('title','')}】", font=f_rtitle, fill=(138, 30, 24, 250))
    body_lines = T.wrap_cn(cd, r.get("body", ""), f_rbody, w_box - 24)[:4]
    by = y0 + 30
    for bl in body_lines:
        cd.text((x0 + 12, by), bl, font=f_rbody, fill=(44, 34, 24, 246))
        by += 17
    hw = r.get("handwrittenNote") or {}
    hw_col = (30, 66, 138, 250) if hw.get("color") == "blue" else (168, 26, 22, 250)
    hw_txt = hw.get("text", "")
    if hw.get("color") == "blue" and not hw_txt.startswith("小蒋"):
        hw_txt = "小蒋蓝笔：" + hw_txt
    hw_lines = T.wrap_cn(cd, hw_txt, f_rnote, w_box - 24)[:2]
    ny = y0 + 100
    for hl in hw_lines:
        cd.text((x0 + 12, ny), hl, font=f_rnote, fill=hw_col)
        ny += 19

T.hairline(cd, 48, 932, 566, (88, 70, 50, 175), 2)
cd.text((52, 578), "【1F 实时巡楼台账】", font=T.serif(16, 700), fill=T.PAPER_INK)
cd.text((238, 580), "黄铜钥匙：", font=T.serif(14, 700), fill=(52, 40, 28, 240))
cd.text((456, 580), "老周台账页：", font=T.serif(14, 700), fill=(52, 40, 28, 240))
cd.text((712, 580), "按 [Tab / Esc] 收起木夹板", font=T.serif(14, 700), fill=(128, 36, 28, 240))
save(cb, out_dir / "T_HUD_Clipboard_1F.png")

# ---------------------------------------------------------------------------
# 5. Lao Zhou's 1F Handwritten Ledger Page Reader (860x640)
# ---------------------------------------------------------------------------
nt = T.new(860, 640)
nd = ImageDraw.Draw(nt)
T.panel(nd, [4, 4, 855, 635], fill=(46, 34, 24, 246), outline=(112, 84, 52, 230), radius=6, width=2)
nd.rectangle([16, 16, 843, 623], fill=(220, 210, 184, 250), outline=(96, 76, 52, 224), width=1)
for ry in range(118, 540, 28):
    nd.line([(36, ry), (824, ry)], fill=(156, 136, 102, 64), width=1)
nd.rectangle([22, 22, 837, 84], fill=(34, 28, 20, 240))
T.text_l(nd, 40, 30, note_1f.get("title", "老周的台账页 · 其一"), T.serif(26, 600), T.CREAM)
T.text_r(nd, 824, 38, f"{note_1f.get('author','前任抄表员 · 老周')}  |  {note_1f.get('dateStamp','1999-11-24 00:40')}", T.serif(13, 500), T.MUTED)

f_np = T.serif(16, 500)
paras = note_1f.get("paragraphs", [
    "小陈，你迟早会摸到这间屋。所里租的，放台账，我一九八二年进所就在这张桌上喝茶。",
])
py = 102
for para in paras:
    wlines = T.wrap_cn(nd, "　　" + para, f_np, 776)
    for wl in wlines:
        nd.text((42, py), wl, font=f_np, fill=T.PAPER_INK)
        py += 24
    py += 8
T.hairline(nd, 42, 818, 542, (168, 34, 28, 165), 2)
margin = note_1f.get("marginNote", "红笔批注：只签正常的表。")
T.text_l(nd, 44, 550, margin, T.fit_font(nd, margin, 492, 21, 500, "kai"), (168, 28, 22, 250))
T.panel(nd, [546, 550, 818, 598], fill=(30, 24, 18, 238), outline=T.LINE_GOLD, radius=2, width=1)
T.text_c(nd, 682, 562, "[E / Esc] 收起台账页", T.serif(18, 600), T.CREAM)
save(nt, out_dir / "T_HUD_Note_1F.png")

# ---------------------------------------------------------------------------
# 6. Wardrobe Wooden Louver Door-Slit Peephole Overlay (1280x720)
#    NOTE: breath trough [502..858] x [642..662] is matched by the HUD bar.
# ---------------------------------------------------------------------------
ws = T.new(1280, 720)
wd = ImageDraw.Draw(ws)
wood_dark = (14, 9, 6, 250)
wood_edge = (38, 24, 14, 248)
wd.rectangle([0, 0, 410, 720], fill=wood_dark)
wd.rectangle([870, 0, 1280, 720], fill=wood_dark)
wd.rectangle([410, 0, 870, 148], fill=wood_dark)
wd.rectangle([410, 560, 870, 720], fill=wood_dark)
wd.rectangle([632, 148, 648, 560], fill=(18, 12, 8, 246), outline=wood_edge, width=1)
for sy in range(160, 556, 46):
    wd.rectangle([410, sy, 870, sy + 16], fill=(16, 10, 7, 238))
    wd.line([(410, sy + 16), (870, sy + 16)], fill=(62, 42, 26, 145), width=1)
wd.rectangle([410, 148, 870, 560], outline=wood_edge, width=4)
T.panel(wd, [290, 592, 990, 688], fill=(8, 16, 12, 230), outline=T.LINE, radius=2, width=1)
T.text_c(wd, 640, 603, "【衣柜隐蔽中】按住 [Space] 屏息不动   ·   [E] 推门离开   ·   严禁按 [F]", T.serif(15, 600), T.CREAM)
T.text_l(wd, 420, 640, "剩余气息", T.serif(14, 600), T.MUTED)
wd.rectangle([502, 642, 858, 662], fill=(5, 10, 7, 238), outline=(98, 134, 106, 150), width=1)
save(ws, out_dir / "T_HUD_WardrobeSlits.png")

# ---------------------------------------------------------------------------
# 7. CH-04 Non-Blocking Walkie-Talkie Call Banners (1..3) + Replies (1..9)
# ---------------------------------------------------------------------------
walkie_calls = [
    (1, "何所长 · CH-04", "“小陈？能听见吧。抄完一层四处电表，天亮前下来。别的，不用你管。”",
     "[1] 追问：老周怎么失踪的？   [2] 顺从：收到，马上核验   [3] 顶撞：封楼三个月电为何没断？"),
    (2, "何所长 · CH-04", "“一块了。表都慢转吧？慢转就签，别盯着铝盘看个没完。老周的话别全信。”",
     "[1] 追问：里屋表为何倒转？   [2] 顺从：明白，照台账办   [3] 顶撞：红笔比你写得清楚"),
    (3, "何所长 · CH-04", "“你进值班室干什么？老周桌上的台账页看可以，别往心里去，他写东西夸张。”",
     "[1] 追问：六月三十号三〇三？  [2] 顺从：我只是找工具房钥匙  [3] 顶撞：红塔山还在抽屉里"),
]
for cid, spk, line, opts in walkie_calls:
    wk = T.new(820, 124)
    wd2 = ImageDraw.Draw(wk)
    # three.js HudWalkieTalkie: borderless bg-black/50 strip + 11px green prefix + 15px serif line
    wd2.rectangle([0, 8, 819, 116], fill=(0, 0, 0, 128))
    prefix = "Radio 何所长"
    f_pre = T.mono(13)
    f_spk = T.serif(14, 600)
    T.text_l(wd2, 20, 18, "Radio ", f_pre, (159, 217, 176, 240))
    pw = int(wd2.textlength("Radio ", font=f_pre)) + int(wd2.textlength("何所长", font=f_spk))
    T.text_l(wd2, 20 + int(wd2.textlength("Radio ", font=f_pre)), 16, "何所长", f_spk, (159, 217, 176, 240))
    T.text_l(wd2, 24 + pw, 16, line, T.fit_font(wd2, line, 765 - pw, 19, 500), (242, 240, 228, 250))
    ox = 20
    for opt in [o for o in opts.split("   ") if o.strip()]:
        f_o = T.serif(13, 500)
        ow = int(wd2.textlength(opt, font=f_o)) + 18
        T.panel(wd2, [ox, 72, ox + ow, 104], fill=(0, 0, 0, 166), outline=(226, 184, 87, 102), radius=1, width=1)
        T.text_l(wd2, ox + 9, 78, opt, f_o, (242, 224, 172, 240))
        ox += ow + 12
    save(wk, out_dir / f"T_HUD_Walkie_Call_{cid}.png")

walkie_replies = [
    (1, "何所长：“老周的事所里在处理。你把四处表抄完就行，少打听。”"),
    (2, "何所长：“嗯，机灵点。记着，台账上别漏户。”"),
    (3, "何所长：“……拆迁办的事轮不到你管。手脚麻利点，别让我等。”"),
    (4, "何所长：“老表受潮发飘很正常——不过既然倒转了，按你的规矩来吧。”"),
    (5, "何所长：“好孩子。抄完这层把工具房那块也核了。”"),
    (6, "何所长：“小陈，你这脾气，跟你师傅当年一个样。”"),
    (7, "何所长：“……三〇三豆腐坊早就迁走了。那笔账所里结过案了，闭嘴干活。”"),
    (8, "何所长：“找钥匙去 102 杂物间看看。值班室的旧纸别乱翻。”"),
    (9, "何所长：“……把抽屉关上。老周留下来的东西，一样都别带出四号楼。”"),
]
for rid, rtxt in walkie_replies:
    wr = T.new(780, 74)
    wrd = ImageDraw.Draw(wr)
    wrd.rectangle([0, 8, 779, 66], fill=(0, 0, 0, 128))
    prefix = "Radio 何所长"
    f_pre = T.mono(13)
    f_spk = T.serif(14, 600)
    T.text_l(wrd, 20, 22, "Radio ", f_pre, (159, 217, 176, 240))
    pw = int(wrd.textlength("Radio ", font=f_pre)) + int(wrd.textlength("何所长", font=f_spk))
    T.text_l(wrd, 20 + int(wrd.textlength("Radio ", font=f_pre)), 20, "何所长", f_spk, (159, 217, 176, 240))
    plain = rtxt.replace("何所长：", "").replace("“", "").replace("”", "")
    T.text_l(wrd, 24 + pw, 20, plain, T.fit_font(wrd, plain, 725 - pw, 18, 500), (242, 240, 228, 250))
    save(wr, out_dir / f"T_HUD_Walkie_Reply_{rid}.png")

# ---------------------------------------------------------------------------
# 8. 4 Environmental Taboo Banners (780x94) — thin accent bar, serif title
# ---------------------------------------------------------------------------
banners = [
    ("T_HUD_Banner_RedLamp.png", T.RED, (255, 216, 206, 252),
     "【红灯禁令 · 第三条】立刻关手电 [F] 并原地站定屏息不动！",
     "红光之下，光即是眼，动即是名。坚持至红灯自行熄灭！"),
    ("T_HUD_Banner_AwaitStomp.png", T.GOLD, (250, 232, 186, 252),
     "血红灯光已自行熄灭 —— 立刻按 [Space] 用力跺脚震亮黄灯！",
     "第三条守则：红光熄灭后，用力跺脚震亮声控黄灯方可继续抄表。"),
    ("T_HUD_Banner_Opera.png", T.PURPLE, (238, 224, 248, 252),
     "【戏腔禁忌 · 第四条】闻戏曲声！立即低头盯死地砖（不回头）或 [E] 躲入衣柜！",
     "她只在抬头的人脸上认人——压低视线（俯角 < -22°）或躲衣柜按住 [Space] 屏息！"),
    ("T_HUD_Banner_Blackout.png", (196, 110, 88, 248), (250, 226, 214, 252),
     "【断电核验 · 第五条】整层骤然停电！寻亮红灯之 104 户防盗门按 [R] 敲门三下！",
     "听见门内苍老干咳即刻离开——切勿敲错门、切勿开门！"),
]
for fname, acc, tcol, t1, t2 in banners:
    bn = T.new(780, 94)
    bnd = ImageDraw.Draw(bn)
    T.panel(bnd, [4, 4, 775, 89], fill=(10, 22, 16, 240), outline=(acc[0], acc[1], acc[2], 190), radius=2, width=1)
    T.accent(bnd, 4, 5, 88, acc, 4)
    T.text_fit_c(bnd, 392, 14, t1, 730, 21, tcol, 700)
    T.text_fit_c(bnd, 392, 52, t2, 730, 15, T.MUTED, 500)
    save(bn, out_dir / fname)

# ---------------------------------------------------------------------------
# 9. Context Interaction Prompts (460x54) + Knock Prompt (420x48)
# ---------------------------------------------------------------------------
prompts = [
    (1, "[E] 查验电表箱（核对铝盘与读数）"),
    (2, "[E] 推开 / 掩上房门"),
    (3, "[E] 物业工具房铁门（需要黄铜钥匙）"),
    (4, "[E] 拾取：物业工具房黄铜钥匙"),
    (5, "[E] 拾取：老式 1 号电池（电量 +35%）"),
    (6, "[E] 翻阅：老周的台账页 · 其一"),
    (7, "[E] 躲入衣柜避险（自动熄灭手电）"),
    (8, "该电表箱已完成核验归档"),
]
for pid, ptxt in prompts:
    pr = T.new(460, 54)
    prd = ImageDraw.Draw(pr)
    prd.rectangle([0, 6, 459, 48], fill=(0, 0, 0, 128))
    T.text_fit_c(prd, 229, 16, ptxt, 430, 18, (245, 239, 216, 250), 500)
    save(pr, out_dir / f"T_HUD_Prompt_{pid}.png")

kp = T.new(420, 48)
kpd = ImageDraw.Draw(kp)
kpd.rectangle([0, 5, 419, 43], fill=(0, 0, 0, 128))
T.text_fit_c(kpd, 209, 13, "[R] 礼貌敲响住户防盗门三下", 390, 17, (245, 239, 216, 250), 500)
save(kp, out_dir / "T_HUD_KnockPrompt.png")

# ---------------------------------------------------------------------------
# 10. Feedback Toasts (740x68, IDs 1..25)
# ---------------------------------------------------------------------------
toasts = [
    (1, "已正常签字核销该处电表 — 走廊深处似乎有什么东西苏醒了……", (24, 44, 30, 224), (126, 206, 146, 210), (232, 248, 234, 252)),
    (2, "红笔标记异常拒签成功！已记入城南供电所异常档案簿", (36, 48, 28, 226), (176, 216, 124, 215), (242, 250, 218, 252)),
    (3, "台账核对有误：该处电表铝盘缓慢正转属正常表，请按 [E] 正常核销", (58, 38, 12, 228), (228, 174, 78, 220), (252, 238, 202, 252)),
    (4, "跺脚声震亮昏黄声控灯！第三条【红灯屏息】安然度过", (16, 38, 48, 226), (118, 188, 230, 215), (224, 244, 254, 252)),
    (5, "戏曲唱腔渐行渐远……第四条【非礼勿视】安然度过", (28, 22, 46, 226), (168, 134, 224, 215), (238, 226, 254, 252)),
    (6, "叩门三声后门内传出两声苍老干咳——第五条【断电核验】通过！快离开！", (22, 46, 34, 228), (132, 214, 152, 220), (232, 252, 236, 252)),
    (7, "需要：物业工具房黄铜钥匙（老周习惯挂在 102 杂物间墙角）", (66, 22, 16, 228), (228, 118, 72, 225), (254, 228, 208, 252)),
    (8, "咔哒！黄铜钥匙拧开了生锈挂锁——物业工具房铁门已解锁", (32, 50, 28, 228), (182, 214, 118, 220), (246, 250, 218, 252)),
    (9, "获得：物业工具房黄铜钥匙（可开启东侧物业工具房铁门）", (46, 38, 14, 230), (236, 198, 92, 225), (255, 244, 204, 252)),
    (10, "更换老式 1 号电池：手电电量恢复 +35%", (24, 44, 34, 224), (134, 210, 154, 215), (234, 252, 238, 252)),
    (11, "已收录《老周的台账页 · 其一》并写入本地存档", (44, 34, 18, 228), (218, 182, 112, 220), (252, 240, 212, 252)),
    (12, "门外紧贴衣柜的喘息声渐渐远去……你屏息躲过了一劫", (16, 30, 44, 228), (118, 174, 226, 215), (224, 240, 254, 252)),
    (13, "你敲了三下防盗门……静了一秒，门板里侧缓缓回敲了三下更沉的闷响", (24, 18, 22, 226), (186, 154, 134, 200), (240, 230, 214, 250)),
    (14, "敲门声刚落，门后骤然响起指甲刮过旧木漆的沙哑声响——从里面", (36, 14, 16, 228), (206, 86, 78, 210), (248, 224, 216, 250)),
    (15, "画质切换：540p 复古 Bayer 有序抖动【开】", (24, 36, 28, 226), (144, 212, 154, 215), (234, 250, 236, 252)),
    (16, "画质切换：UE 5.9 原生高清 Lumen【540p 复古关】", (22, 32, 46, 226), (124, 182, 232, 215), (228, 242, 255, 252)),
    (17, "指节刚碰门板，门缝里若有若无的老广播沙沙声咔哒一声被掐断", (22, 20, 26, 226), (176, 156, 138, 200), (238, 230, 214, 250)),
    (18, "门内先漏出一声冷喘，紧接着整扇铁门被从里头狠狠撞震了一下！", (48, 14, 14, 230), (224, 72, 62, 220), (254, 224, 216, 252)),
    (19, "轻叩三下无人应声，只冷不丁传来咔嚓一声——里头的插销又落了一道", (22, 20, 24, 226), (168, 154, 134, 200), (236, 228, 212, 250)),
    (20, "老式手电电量已耗尽！寻找走廊与各室散落的 1 号电池", (64, 16, 14, 230), (236, 78, 62, 225), (254, 226, 216, 252)),
    (21, "教学保护：异常表必须按 [Q] 拒签！切勿按 [E] 给异常表落笔签字！", (74, 28, 12, 236), (244, 152, 68, 234), (255, 240, 210, 252)),
    (22, "教学保护：红灯亮起时立刻按 [F] 关手电并原地站定不动！", (74, 18, 18, 236), (244, 96, 82, 234), (255, 232, 222, 252)),
    (23, "已跳过新手教程 · 正式进入 1F 夜间巡楼（[P/Esc] 可随时调设置）", (24, 38, 30, 232), (146, 206, 154, 220), (236, 250, 236, 252)),
    (24, "教学保护：林素秋逼近中！快按 [E] 钻进发光衣柜并按住 [Space] 屏息！", (54, 24, 42, 236), (222, 124, 210, 232), (254, 234, 252, 252)),
    (25, "教学保护：衣柜内严禁按 [F] 开手电，会立刻暴露位置！", (70, 24, 16, 236), (242, 122, 78, 232), (255, 236, 218, 252)),
]


def _accent_of(bd):
    r, g, b = bd[0], bd[1], bd[2]
    if r > 190 and g > 140 and b < 140:
        return T.GOLD
    if r > 170 and g < 140:
        return T.RED
    if g > r + 25 and g > b + 15:
        return T.GREEN
    if b > r + 25:
        return T.BLUE
    if b > 140 and r > 140:
        return T.PURPLE
    return T.GOLD


for tid, ttxt, bg, bd, fg in toasts:
    ts = T.new(740, 68)
    tsd = ImageDraw.Draw(ts)
    tsd.rectangle([0, 8, 739, 60], fill=(0, 0, 0, 144))
    T.accent(tsd, 0, 9, 59, _accent_of(bd), 3)
    T.text_fit_c(tsd, 372, 22, ttxt, 700, 18, (242, 240, 228, 250), 500)
    save(ts, out_dir / f"T_HUD_Toast_{tid}.png")

# ---------------------------------------------------------------------------
# 11. 6 Exact Death Cause & Violated Rule Review Cards (780x440)
# ---------------------------------------------------------------------------
deaths = [
    (1, "被 她 认 出 了", "苍白寿衣的身影（林素秋）在 1F 廊道深处追上了你。",
     "第四条【非礼勿视】：遇怨灵巡廊切勿对视，迅速就近按 [E] 躲入衣柜并按住 [Space] 屏息。",
     "老周红笔：她在找一张脸，别给她看。"),
    (2, "签 字 即 认 账", "你给异常电表落了笔 [E]——认账回执当场生效，蓝白电弧与冰冷手指同时袭来。",
     "第二条【退避原则】：倒转渗灰、老周已签或电弧疯转之表严禁按 [E]，须按 [Q] 拒签！",
     "老周红笔：只签正常的表。签错一笔，就是把名字亲手送出去。"),
    (3, "红 灯 屏 息 违 背", "血色声控灯亮起时你开启了手电或仍在走动——红光之下，光即是眼，动即是名。",
     "第三条【红灯屏息】：灯转暗红即刻按 [F] 关手电站定不动，灯灭后按 [Space] 跺脚震亮黄灯。",
     "老周红笔：那是火光的颜色。她跑的时候，你站住。"),
    (4, "柜 门 被 拽 开 了", "林素秋在百叶衣柜外听见了你的喘息（或看见了柜缝透出的手电光），木条应声碎裂。",
     "第四条【衣柜避险】：进衣柜严禁按 [F] 开手电；怨灵在柜门外嗅探时必须按住 [Space] 屏息！",
     "老周红笔：她在门外闻气味的时候，连大气都别喘。"),
    (5, "断 电 敲 错 门", "整层停电时你敲响了未亮红灯的错误防盗门——等同于替她点了别人的名。",
     "第五条【断电核验】：整层停电时须寻唯一亮红灯之户号（104户），按 [R] 礼貌敲三下闻咳即走。",
     "老周红笔：门里咳的不是住户，敲错门就再也走不脱了。"),
    (6, "戏 腔 抬 头 违 背", "走廊响起沙沙京剧青衣唱腔时你抬起头直视前方——她顺着你的目光认出了你的脸。",
     "第四条【非礼勿视】：闻戏曲声须立即低头盯死脚下水磨石地砖（俯角 < -22°）或躲入衣柜！",
     "老周红笔：别听她唱什么，看地砖！"),
]
for did, title, line1, rule_line, zhou in deaths:
    dc = T.new(780, 440)
    dcd = ImageDraw.Draw(dc)
    T.panel(dcd, [4, 4, 775, 435], fill=(10, 22, 16, 246), outline=(201, 74, 58, 210), radius=3, width=1)
    T.text_c(dcd, 390, 28, f"违背守则 · {title}", T.serif(32, 700), T.RED_BRIGHT)
    T.hairline(dcd, 72, 708, 100, (201, 74, 58, 150), 1)
    T.text_fit_c(dcd, 390, 122, line1, 670, 20, T.BRIGHT, 600)
    for idx_l, rl in enumerate(T.wrap_cn(dcd, rule_line, T.serif(17, 500), 670)[:2]):
        T.text_c(dcd, 390, 174 + idx_l * 28, rl, T.serif(17, 500), T.MUTED)
    T.text_fit_c(dcd, 390, 250, zhou, 660, 21, (232, 120, 100, 248), 500, "kai")
    T.panel(dcd, [126, 326, 654, 386], fill=(30, 14, 12, 232), outline=(201, 74, 58, 200), radius=2, width=1)
    T.text_c(dcd, 390, 340, "按 [E] 重新开始 1F   ·   按 [M] 返回暗室桌", T.serif(21, 600), T.BRIGHT)
    save(dc, out_dir / f"T_HUD_Death_{did}.png")

# ---------------------------------------------------------------------------
# 12. 1F Patrol Complete Overlay (780x440)
# ---------------------------------------------------------------------------
cc = T.new(780, 440)
ccd = ImageDraw.Draw(cc)
T.panel(ccd, [4, 4, 775, 435], fill=(10, 22, 16, 246), outline=T.LINE_GOLD, radius=3, width=1)
T.text_c(ccd, 390, 24, "TAPE-01  ·  1F 归档", T.serif(14, 600), T.GOLD)
T.text_c(ccd, 390, 46, "1F 巡楼完毕 · 磁带已封存", T.serif(32, 700), T.BRIGHT)
T.hairline(ccd, 80, 700, 100, T.LINE_GOLD, 1)
T.text_fit_c(ccd, 390, 120, "门厅 / 101里屋 / 西连廊 / 物业工具房 四处电表全部核验归档", 660, 20, T.CREAM, 600)
T.text_fit_c(ccd, 390, 160, "城南供电所 1999年11月27日 · TAPE-01 已写入本地档案（Phase 2 磁带桌待命）", 670, 15, T.MUTED, 500)
T.text_fit_c(ccd, 390, 202, "“第一层只是热身。二楼往上，纸上写的名字越来越多。”", 660, 20, T.GOLD, 500, "kai")
ccd.rectangle([630, 248, 730, 326], outline=(201, 74, 58, 200), width=2)
T.text_c(ccd, 680, 258, "磁带", T.serif(18, 700), (214, 84, 68, 232))
T.text_c(ccd, 680, 284, "封存", T.serif(18, 700), (214, 84, 68, 232))
T.panel(ccd, [126, 336, 654, 396], fill=(22, 44, 30, 240), outline=T.GREEN, radius=2, width=1)
T.text_c(ccd, 390, 350, "按 [E] 再次巡楼 1F   ·   按 [M] 返回暗室桌", T.serif(21, 600), T.BRIGHT)
save(cc, out_dir / "T_HUD_CompleteCard_1F.png")

# ---------------------------------------------------------------------------
# 13. Mini Status Badges (140x32) — "AV-1 · VHS" top-right OSD on both retro modes
# ---------------------------------------------------------------------------
mini_badges = [
    ("T_HUD_Badge_KeyYes.png", "已取得", T.GREEN, (20, 40, 28, 232)),
    ("T_HUD_Badge_KeyNo.png", "未取得", T.MUTED, (20, 24, 20, 220)),
    ("T_HUD_Badge_NoteYes.png", "已收录", T.GREEN, (20, 40, 28, 232)),
    ("T_HUD_Badge_NoteNo.png", "未拾取", T.MUTED, (20, 24, 20, 220)),
    ("T_HUD_Badge_RetroOn.png", "AV-1 · VHS", (232, 240, 224, 235), (0, 0, 0, 0)),
    ("T_HUD_Badge_RetroOff.png", "AV-1 · VHS", (232, 240, 224, 235), (0, 0, 0, 0)),
]
for fname, label, col, fill in mini_badges:
    is_osd = label == "AV-1 · VHS"
    mb = T.new(140 if not is_osd else 132, 32 if not is_osd else 24)
    mbd = ImageDraw.Draw(mb)
    if is_osd:
        T.text_r(mbd, 128, 4, label, T.mono(15), col, shadow=SH)
    else:
        T.panel(mbd, [2, 2, 137, 29], fill=fill, outline=(col[0], col[1], col[2], 170), radius=2, width=1)
        T.text_c(mbd, 70, 7, label, T.serif(14, 600), col)
    save(mb, out_dir / fname)

# ---------------------------------------------------------------------------
# 14. 5-Step Tutorial Minimal Top-Strip Cards (860x72) + Graduation (860x82)
# ---------------------------------------------------------------------------
tut_steps = [
    (1, "教学 1/5 · 试光与视野", "【教学 1/5】按 [F] 打开铁壳手电，照向暖光门缝处的老周传达室"),
    (2, "教学 2/5 · 推门与守则", "【教学 2/5】按 [E] 推开传达室门读桌上的老周笔记，再按 [Tab] 翻看红蓝批注守则"),
    (3, "教学 3/5 · 寻钥与核表", "【教学 3/5】去 102 杂物间拿黄铜钥匙，或在门厅表箱按 [E] 实操核表（[E] 正常签字 / [Q] 标异常）"),
    (4, "教学 4/5 · 红灯与跺脚", "【教学 4/5】红灯亮起！立刻按 [F] 关手电站定，红灯灭后按 [Space] 跺脚震亮黄灯"),
    (5, "教学 5/5 · 衣柜屏息避险", "【教学 5/5】林素秋来了！快按 [E] 钻进附近衣柜并按住 [Space] 屏息，等她离开"),
]
for sid, stitle, sbody in tut_steps:
    tc = T.new(860, 72)
    tcd = ImageDraw.Draw(tc)
    T.panel(tcd, [4, 4, 855, 67], fill=(8, 16, 12, 228), outline=T.LINE_SOFT, radius=2, width=1)
    T.accent(tcd, 4, 5, 66, T.GOLD, 3)
    T.text_l(tcd, 22, 9, stitle, T.serif(13, 700), T.GOLD)
    T.text_r(tcd, 838, 10, "[K] / 暂停 跳过教程", T.serif(12, 500), T.DIM)
    T.text_l(tcd, 22, 34, sbody, T.fit_font(tcd, sbody, 820, 16, 600), T.BRIGHT)
    save(tc, out_dir / f"T_HUD_Tut_Step{sid}.png")

tg = T.new(860, 82)
tgd = ImageDraw.Draw(tg)
T.panel(tgd, [4, 4, 855, 77], fill=(10, 24, 16, 236), outline=(110, 160, 120, 200), radius=2, width=1)
T.accent(tgd, 4, 5, 76, T.GREEN, 3)
T.text_c(tgd, 430, 13, "新手实训结业 · 正式进入 1F 夜间巡楼", T.serif(24, 700), (220, 242, 224, 252))
T.text_fit_c(tgd, 430, 48, "实训合格已写入城南供电所档案 · 祝你天亮前平安查验完本层四处电表", 820, 14, T.MUTED, 500)
save(tg, out_dir / "T_HUD_Tut_Complete.png")

print("HUD_1F_FULL_PNGS_OK")

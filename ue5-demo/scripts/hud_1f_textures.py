"""Canvas graphics for check-in, meter inspection, radio calls and night patrol."""
import json
import re
import sys
from pathlib import Path

from hud_paper import clipboard, ledger, meter_card
from ui_layout import TOAST_IDS, WALKIE_BAR_REL, WARDROBE_BATTERY_BOX, WARDROBE_BREATH_BOX
from ui_press import ALERT, ASH, OCHRE, WHITE, Sheet, pigment

walkie_calls = [
    ("T_HUD_Walkie_Call_1.png", "小陈，四块表。天亮前把夹板交回来。别落下那张存根。",
     ("四〇四还算一户？", "四块，记下了。", "存根上谁签字？")),
    ("T_HUD_Walkie_Call_2.png", "头一张办了？剩下的照旧。底下那联不用留。",
     ("为什么不留底？", "我先把表抄完。", "哪条规定让撕底联？")),
    ("T_HUD_Walkie_Call_3.png", "小陈，你师傅抽屉里那半条烟，替我捎回来。",
     ("三〇三送的，您也知道？", "我只带台账。", "您怎么知道还剩半条？")),
    ("T_HUD_Walkie_Call_4.png", "一〇一那张，把你名字再描一遍。复写纸不行了。",
     ("我还没签，您怎么知道有我的名字？", "这张我退了。", "师傅的名字也是您描的？")),
    ("T_HUD_Walkie_Call_6F_1.png", "老周，今晚你替小陈。四块表，老规矩。四〇四那张也算。",
     ("四〇四还算一户？", "四块，记下了。", "存根上谁签字？")),
]

walkie_replies = [
    (1, "算。一天没销户，林素秋就是咱的用户。"),
    (2, "办完先来我办公室。别往值班室交。"),
    (3, "谁领的夹板，谁签。"),
    (4, "所里有一本总账。你留两份干什么？"),
    (5, "好。交给我，我替你跑手续。"),
    (6, "行。明年转正，你也照规定排队。"),
    (7, "六月三十我值班。三〇三那单，我经的手。"),
    (8, "台账归所里。你把它放回去。"),
    (9, "……小陈，那天你师傅分了我一条。"),
    (10, "我说的是经办人那一栏。"),
    (11, "退给谁？这班就你一个人。"),
    (12, "老周那份……你在哪儿看见的？"),
]

deaths = [
    (1, "被她认出了", "巡楼中断　·　避险失败",
     "按 E 入柜并按住 Space 屏息；巡廊遭遇时可按 F 熄灯并低头避让。", "她认脸。别回头。"),
    (2, "签字即认账", "经办人已登记　·　不得撤回",
     "对照铝盘与箭头，再核底数和签名。逆行、疾转或已有签名，按 Q 拒签。", "小陈，我六月里也只打了一个勾。"),
    (3, "违背第三条", "巡楼中断　·　未按规定停工",
     "按 F 关闭手电，原地站定。等到复行提示，再按 Space 跺脚。", "她跑的时候，你站住。"),
    (4, "藏身失败", "巡楼中断　·　柜内暴露",
     "柜内禁用手电。按住 Space 屏息。", "别急着出来。"),
    (5, "敲错了门", "户号不符　·　核验作废",
     "找准门楣上的指示灯，按一次 R。不要逐户试敲。", "敲错了，就是替她点名。"),
    (6, "违背第四条", "巡楼中断　·　未及时避让",
     "立即低头看脚下，或按 E 躲入衣柜。", "别让她记住你。"),
]

complete_specs = [
    ("T_HUD_CompleteCard_1F.png", "夜班交接簿", "十一月二十七日　　经办人　陈默　　核验　四处",
     "销户存根第 044 号　　原联　周　　复写联　陈默", "师傅，咱俩没在一张单子上签过字。"),
    ("T_HUD_CompleteCard_6F.png", "夜班交接簿", "十一月二十四日　　经办人　周　　核验　四处",
     "夹板归还　壹副　　　交班人　________　　　接班人　陈默", "小陈，早点摊的钱我付过了。记得去拿。"),
]


def radio(folder):
    def channel(p):
        for i, h in enumerate((4, 9, 15, 8, 12, 5)):
            p.line((43+i*4, 27-h/2, 43+i*4, 27+h/2), OCHRE, 2)
        p.label(76, 27, "何所长", 16, OCHRE, weight=650)
        p.label(138, 28, "CH 04", 14, ASH, role="type")

    for filename, line, answers in walkie_calls:
        p = Sheet(680, 182).wash(side=.058, end=.117, vertical=.11, opacity=222, grain=10)
        channel(p)
        p.label(602, 27, "1–3 回应", 13.5, OCHRE, align="r", weight=600)
        p.label(42, 56, line, 17, WHITE, weight=550, limit=581)
        for i, answer in enumerate(answers):
            y = 91+i*31
            p.key(54, y, str(i+1), 20)
            p.label(80, y, answer, 16.5, limit=530)
        bx, by, bw, bh = WALKIE_BAR_REL
        p.box((bx, by, bx + bw, by + bh), (42, 41, 35, 220))
        p.save(folder, filename)
    for i, line in walkie_replies:
        p = Sheet(680, 76).wash(side=.058, end=.117, vertical=.13, opacity=220)
        channel(p)
        p.label(42, 53, line, 17, limit=581)
        p.save(folder, f"T_HUD_Walkie_Reply_{i}.png")


def _wrap_tokens(sheet: Sheet, txt: str, max_w: float, size: float, role="text", weight=500):
    """Wrap CJK + ASCII text while keeping [Key] tags and ASCII words unbroken."""
    tokens = re.findall(r"\[[^\]]+\]|[A-Za-z0-9._°+-]+|\s+|.", txt)
    lines, line = [], ""
    for tok in tokens:
        cand = line + tok
        if line and sheet.width(cand, size, role, weight) > max_w:
            if tok in "。，！、：；）”》】？…" and len(line) > 1:
                lines.append(line[:-1].rstrip())
                line = line[-1] + tok
            else:
                lines.append(line.rstrip())
                line = tok.lstrip()
        else:
            line = cand
    if line:
        lines.append(line.rstrip())
    return lines


def indicators(folder):
    for floor in (1, 6):
        for count in range(5):
            p = Sheet(260, 46).wash(side=.045, end=.045, vertical=.09, opacity=190)
            p.box((10, 4, 250, 42), (16, 17, 15, 242), (138, 128, 102, 225), 1.0)
            p.box((10, 5, 14, 41), OCHRE)
            p.label(24, 23, f"{floor}F", 18, OCHRE, role="type")
            p.label(61, 23, "已核验", 16, WHITE, weight=600)
            p.label(122, 23, f"{count}/4", 18, WHITE, role="type")
            for i in range(4):
                x = 172+i*15
                if i < count:
                    p.box((x, 17, x+10, 29), OCHRE, (248, 224, 152, 240), 0.9)
                else:
                    p.box((x, 17, x+10, 29), (32, 33, 29, 250), (144, 140, 124, 235), 1.0)
            prefix = "6F_" if floor == 6 else ""
            p.save(folder, f"T_HUD_Progress_{prefix}{count}.png")
    for tag, line in (("Battery", "手电电量不足"), ("Stamina", "体力耗尽")):
        p = Sheet(200, 40).wash(side=.05, end=.05, vertical=.08, opacity=190, rgb=(16, 11, 10))
        p.box((12, 3, 188, 36), (20, 12, 11, 248), (214, 94, 78, 235), 1.1)
        p.box((12, 4, 16, 35), ALERT)
        if tag == "Battery":
            # Crisp high-contrast low-battery casing with dark well + urgent red cell
            p.box((27, 11, 56, 28), (38, 16, 14, 255), (242, 118, 96, 255), 1.8)
            p.box((56, 15, 60, 24), (242, 118, 96, 255))
            p.box((31, 14, 37, 25), ALERT)
            p.line((43, 15, 43, 21), (246, 198, 178, 255), 1.6)
            p.box((42, 23, 44, 25), (246, 198, 178, 255))
        else:
            # Crisp high-contrast EKG / pulse alert emblem on recessed dark medallion
            p.box((26, 9, 60, 30), (38, 16, 14, 255), (176, 78, 66, 235), 1.0)
            p.line((29, 20, 36, 20, 40, 11, 46, 28, 50, 20, 57, 20), (246, 116, 96, 255), 2.2)
        p.label(70, 19.5, line, 15.5, (252, 242, 230, 255), weight=650)
        p.save(folder, f"T_HUD_Low{tag}.png")

    # Calm warm-ochre battery readout badge (shown on [F] toggle, battery swap, or early <35% reminder).
    bat_ok = Sheet(200, 40).wash(side=.05, end=.05, vertical=.08, opacity=188, rgb=(15, 16, 14))
    bat_ok.box((12, 3, 188, 36), (17, 18, 16, 242), (168, 146, 102, 225), 1.0)
    bat_ok.box((12, 4, 16, 35), OCHRE)
    bat_ok.box((27, 11, 56, 28), (28, 29, 25, 255), (230, 190, 102, 245), 1.6)
    bat_ok.box((56, 15, 60, 24), (230, 190, 102, 245))
    bat_ok.box((31, 14, 46, 25), OCHRE)
    bat_ok.label(70, 19.5, "手电余量", 15.5, WHITE, weight=600)
    bat_ok.save(folder, "T_HUD_BatteryStatus.png")

    ws = Sheet(1280, 720, 1).wash(side=0, end=0, vertical=0, opacity=255, rgb=(9, 7, 5), grain=8)
    for l, r in ((410, 631), (649, 870)):
        for sy in range(160, 556, 46):
            ws.box((l, sy+16, r, sy+44), (0, 0, 0, 0))
            ws.box((l, sy+17, r, sy+20), (14, 9, 4, 110))
            ws.line((l, sy+15, r, sy+15), (58, 47, 35, 245))
    # Dark-field instrument plate below louver slits: clear key hints + framed breath & battery troughs.
    ws.box((414, 584, 866, 698), (15, 14, 12, 246), (112, 102, 84, 215), 1)
    ws.box((412, 582, 868, 700), None, (4, 3, 2, 255), 2)
    for cx, cy, dx, dy in ((415, 585, 1, 1), (865, 585, -1, 1), (415, 697, 1, -1), (865, 697, -1, -1)):
        ws.line((cx, cy, cx + dx * 8, cy), (186, 162, 116, 225), 1)
        ws.line((cx, cy, cx, cy + dy * 8), (186, 162, 116, 225), 1)
    ws.key(474, 608, "Space")
    ws.label(524, 608, "按住屏息", 16, WHITE, weight=600)
    ws.key(694, 608, "E")
    ws.label(720, 608, "离开衣柜", 16, WHITE, weight=600)
    ws.line((428, 628, 852, 628), (74, 68, 56, 190), 1)

    bx, by, bw, bh = WARDROBE_BREATH_BOX
    ws.label(426, by + bh / 2, "屏息", 13.5, OCHRE, weight=650)
    ws.box((bx - 3, by - 3, bx + bw + 3, by + bh + 3), (5, 4, 4, 255))
    ws.box((bx - 1, by - 1, bx + bw + 1, by + bh + 1), (36, 34, 30, 255), (176, 162, 132, 245), 1)
    # Danger-zone underline (left 25%) + quarter scale tick marks above/below trough
    ws.box((bx, by + bh + 1, bx + round(bw * 0.25), by + bh + 3), (222, 92, 74, 230))
    for frac in (0.25, 0.50, 0.75):
        tx = bx + round(bw * frac)
        ws.line((tx, by - 3, tx, by - 1), (182, 170, 142, 235), 1)
        ws.line((tx, by + bh + 1, tx, by + bh + 3), (182, 170, 142, 235), 1)
    ws.label(bx + bw + 12, by + bh / 2, "余量", 12, ASH)

    fx, fy, fw, fh = WARDROBE_BATTERY_BOX
    ws.label(426, fy + fh / 2, "电量", 13.5, WHITE, weight=600)
    ws.box((fx - 3, fy - 3, fx + fw + 3, fy + fh + 3), (5, 4, 4, 255))
    ws.box((fx - 1, fy - 1, fx + fw + 1, fy + fh + 1), (32, 32, 29, 255), (146, 138, 120, 235), 1)
    ws.box((fx, fy + fh + 1, fx + round(fw * 0.15), fy + fh + 3), (222, 92, 74, 230))
    for frac in (0.25, 0.50, 0.75):
        tx = fx + round(fw * frac)
        ws.line((tx, fy - 3, tx, fy - 1), (150, 142, 124, 220), 1)
        ws.line((tx, fy + fh + 1, tx, fy + fh + 3), (150, 142, 124, 220), 1)
    ws.label(fx + fw + 12, fy + fh / 2, "手电已熄 · 出柜恢复", 12, ASH)
    ws.save(folder, "T_HUD_WardrobeSlits.png")


def prompts(folder):
    def hint(filename, key, text):
        p = Sheet(410, 48)
        width = p.width(text, 18) + (44 if key else 0)
        pad = round((410-width)/2)
        plate = Sheet(410-2*(pad-39), 48).wash(side=.21, end=.21, vertical=.22, opacity=202)
        p.overlay(plate, pad-39)
        if key:
            p.key(pad+15, 24, key, 25)
        p.label(pad+(44 if key else 0), 24, text, 18, weight=550, shadow=True)
        p.save(folder, filename)
    for i, text in enumerate(("查验电表", "开关房门", "检查门锁", "拾取钥匙", "更换电池",
                              "检视单据", "躲入衣柜", "已核验"), start=1):
        hint(f"T_HUD_Prompt_{i}.png", "E" if i < 8 else "", text)
    hint("T_HUD_KnockPrompt.png", "R", "敲门三下")

    warnings = [("RedLamp", "停工", "关闭手电   F      ·      原地站定", ALERT),
                ("AwaitStomp", "复行", "跺脚   Space", OCHRE),
                ("Opera", "避让", "保持低头      /      入柜   E", ALERT),
                ("Blackout", "核户", "查看门楣指示灯      ·      叩门   R", ALERT),
                ("Blackout_6F", "核户", "查看门楣指示灯      ·      叩门   R", ALERT),
                ("GhostWarn", "预警", "熄灯   F     ·     低头避让     /     入柜   E", OCHRE),
                ("GhostDanger", "危险", "立即入柜   E     ·     或脱离视线", ALERT),
                ("GhostSniff", "危险", "按住屏息   Space     ·     勿开手电", ALERT)]
    for name, title, text, accent in warnings:
        p = Sheet(640, 76).wash(opacity=223)
        p.label(320, 23, title, 19, accent, align="c", weight=750, gap=3)
        p.label(320, 51, text, 18, align="c", limit=540)
        p.save(folder, f"T_HUD_Banner_{name}.png")

    steps = ["按 F 开手电。",
             "按 E 读交接单，按 Tab 查守则。",
             "按 E 查表。顺箭头慢转可签，逆转或疾转按 Q 拒签。",
             "关手电，站定。等复行时按 Space 跺脚。",
             "按 E 入柜，按住 Space 屏息。"]
    for i, line in enumerate(steps, 1):
        p = Sheet(740, 64).wash(side=.07, end=.07)
        p.label(54, 32, f"{i}/5", 18, OCHRE, role="type")
        p.label(100, 32, line, 17, WHITE, weight=550, limit=486)
        p.key(616, 32, "K", 18)
        p.label(636, 32, "跳过", 14, ASH)
        p.save(folder, f"T_HUD_Tut_Step{i}.png")
    p = Sheet(740, 64).wash(side=.24, end=.24)
    p.label(370, 32, "天亮前核完四处，把夹板交回所里。", 18, WHITE, align="c")
    p.save(folder, "T_HUD_Tut_Complete.png")

    notices = {
        1: "已签字", 2: "已拒签，保留底联", 3: "退单未受理。请复核底数与经办栏。",
        4: "请先核户", 7: "需要钥匙", 8: "已开锁", 9: "钥匙已收好　　I　重新检视", 10: "已换电池　+35%",
        11: "单据已收好　　N　重新检视", 15: "CCD 开启　·　按 C 拍照", 16: "CCD 关闭　·　按 C 拍照",
        20: "请更换一号电池", 21: "请按 Q 拒签", 22: "按 F 关手电，原地站定。", 23: "已跳过教程",
        24: "按 E 入柜，按住 Space 屏息。", 25: "柜内禁用手电", 26: "已拍照",
        27: "出柜后自动恢复手电设置", 28: "保持关灯，原地站定。", 29: "就近入柜   E     ·     按住屏息   Space",
        30: "已远离　·　可恢复巡楼", 31: "威胁已退　·　可按 E 出柜",
    }
    alert_toasts = {20, 21, 22, 24, 25, 28, 29}
    for idx in TOAST_IDS:
        text = notices[idx]
        p = Sheet(640, 58)
        max_text_w = 564
        text_w = min(p.width(text, 17), max_text_w)
        w = min(640, round(text_w) + 111)
        fade = .065 if w >= 560 else .15
        p.overlay(Sheet(w, 58).wash(opacity=220, vertical=.24, side=fade, end=fade), (640-w)/2, 0)
        p.label(320, 29, text, 17, ALERT if idx in alert_toasts else WHITE, align="c",
                limit=max_text_w, weight=600 if idx in alert_toasts else 500, shadow=True)
        p.save(folder, f"T_HUD_Toast_{idx}.png")


def outcomes(folder):
    def result(heading, body, advice, memo, filename, failed):
        p = Sheet(730, 416).wash(side=.072, end=.072, vertical=.11, opacity=242, grain=14)
        color = ALERT if failed else OCHRE
        p.box((48, 24, 682, 392), None, (192, 82, 68, 165) if failed else (190, 162, 98, 165), 1.0)
        title = Sheet(730, 102)
        title.label(365, 60, heading, 38, color, align="c", role="print", weight=900, gap=4)
        pigment(title.image, .72)
        p.overlay(title, 0, 10)
        p.label(365, 134, body, 18, WHITE, align="c", limit=616, weight=550)
        # Opaque dark recessed rule-review callout band with token-safe, orphan-free wrapping
        advice_size = 15.5
        wrapped = _wrap_tokens(p, advice, 588, advice_size, weight=500)
        if len(wrapped) == 2 and len(wrapped[-1]) <= 4:
            if p.width(advice, 14.5, weight=500) <= 592:
                advice_size = 14.5
                wrapped = [advice]
            else:
                wrapped = _wrap_tokens(p, advice, 470, advice_size, weight=500)
        band_h = max(44, 18 + len(wrapped) * 24)
        band_y0 = 166
        band_fill = (16, 10, 10, 252) if failed else (16, 16, 13, 252)
        band_edge = (176, 82, 68, 220) if failed else (166, 146, 98, 220)
        p.box((62, band_y0, 668, band_y0 + band_h), band_fill, band_edge, 1.0)
        p.box((62, band_y0, 66, band_y0 + band_h), color)
        text_y0 = band_y0 + (band_h - (len(wrapped) - 1) * 24) / 2
        for j, part in enumerate(wrapped):
            p.label(365, text_y0 + j * 24, part, advice_size, (228, 224, 212, 255), align="c")
        p.label(365, 272, memo, 22, color, role="hand", align="c", limit=602)
        p.line((106, 312, 624, 312), (118, 112, 96, 200), 1.0)
        p.key(196, 346, "E", 24, invert=True)
        p.label(222, 346, "重新开始本层", 17.5, WHITE, weight=650)
        p.key(414, 346, "M", 24)
        p.label(440, 346, "返回暗室桌", 17.5, WHITE, weight=550)
        p.save(folder, filename)
    for i, title, story, rule, note in deaths:
        result(title.replace(" ", ""), story, rule, note.removeprefix("老周红笔："), f"T_HUD_Death_{i}.png", True)
    for file, title, summary, details, quote in complete_specs:
        result(title, summary, details, quote, file, False)


def generate(folder, story):
    rules = story["rules"]
    import inspection_art
    inspection_art.generate(folder, story["inspectionEvidence"])
    clipboard(folder, rules)
    for f in story["floors"]:
        floor = f["floorNumber"]
        if floor not in (1, 6):
            continue
        # TAPE-00 predates the confession. Keep the sixth original page for the full patrol.
        ledger(folder, story["prologue"]["dutySlip"] if floor == 6 else f["storyNote"])
        prefix = "6F_" if floor == 6 else ""
        for i, meter in enumerate(f["meters"]):
            meter_card(folder, meter, f"T_HUD_Meter_{prefix}{i}.png", 24 if floor == 6 else 27)
    radio(folder)
    indicators(folder)
    prompts(folder)
    outcomes(folder)


if __name__ == "__main__":
    generate(Path(sys.argv[1]), json.loads(Path(sys.argv[2]).read_text(encoding="utf-8")))
    print("HUD_1F_FULL_PNGS_OK")

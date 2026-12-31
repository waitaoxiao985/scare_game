"""On-screen forms and ledger pages. All story text comes from the floor data."""
import numpy as np
from ui_layout import CLIPBOARD_BATTERY_BOX, DISC_SLOT

from ui_press import ASH, INK, OCHRE, RED_INK, WHITE, Sheet

BLUE_INK = (33, 61, 89, 255)
RULE = (145, 134, 108, 255)


def clipboard(folder, rules):
    sheet = Sheet(1024, 648)
    sheet.box((4, 14, 1020, 643), (37, 29, 21, 255), (80, 62, 43, 255), 3)
    page = Sheet(994, 547).wash(rgb=(213, 205, 180), opacity=255, side=0, end=0, vertical=0,
                                 paper=True, grain=15)
    sheet.overlay(page, 15, 24)
    sheet.box((426, 6, 598, 36), (55, 55, 49, 255), (90, 90, 82, 255))
    sheet.box((429, 28, 595, 37), (126, 124, 109, 255))
    for x in (440, 584):
        sheet.oval((x-3, 14, x+3, 20), (24, 24, 20, 255))
    sheet.label(45, 62, "城南供电所", 16, INK, role="print", weight=700, gap=2)
    sheet.label(512, 62, "夜间抄表守则", 28, INK, role="print", weight=900, align="c", gap=6)
    sheet.label(979, 62, "供南字第 044 号", 15, INK, role="print", align="r")
    sheet.line((43, 85, 981, 85), INK, 1.7)
    sheet.line((43, 89, 981, 89), INK, .7)
    sheet.line((512, 104, 512, 546), RULE)
    if len(rules) != 6:
        raise ValueError("Expected six rules in story_floors.json")
    for column in range(2):
        left = 43 + column*483
        for size in (14.5, 14, 13.5, 13, 12.5):
            blocks = []
            for i in range(column*3, column*3+3):
                rule = rules[i]
                note = rule["handwrittenNote"]
                blue = note.get("color") == "blue"
                body = sheet.wrap(rule["body"], 450, size)
                mark = sheet.wrap(note["text"], 450, 15.5, "hand")
                height = 33 + len(body)*(size+3) + len(mark)*18
                blocks.append((rule["title"], body, mark, BLUE_INK if blue else RED_INK, height))
            space = 448 - sum(b[-1] for b in blocks)
            if space >= 12:
                break
        else:
            raise ValueError("Clipboard copy exceeds the printable area")
        y = 109
        for idx, (title, body, mark, color, height) in enumerate(blocks):
            number = "一二三四五六"[column*3+idx]
            sheet.label(left, y, f"第{number}条    {title}", 18, INK, role="print", weight=900)
            for row, content in enumerate(body):
                sheet.label(left, y+25+row*(size+3), content, size, INK)
            for row, content in enumerate(mark):
                sheet.label(left, y+29+len(body)*(size+3)+row*18, content, 15.5, color, role="hand")
            y += height + space/2
    # These slots are populated at runtime by BP_PTHorrorHUD.
    sheet.box((15, 572, 1009, 632), (16, 17, 15, 255))
    sheet.line((15, 572, 1009, 572), (118, 102, 74, 225), 1.2)
    for dx in (258, 434, 610, 798):
        sheet.line((dx, 584, dx, 620), (76, 72, 62, 185), 1)
    sheet.label(268, 602, "钥匙", 15.5, WHITE, weight=550)
    sheet.label(444, 602, "单据", 15.5, WHITE, weight=550)
    sheet.label(620, 602, "手电", 15.5, OCHRE, weight=600)
    cbx, cby, cbw, cbh = CLIPBOARD_BATTERY_BOX
    lx, ly = cbx - 128, cby - 29
    sheet.box((lx - 3, ly - 3, lx + cbw + 3, ly + cbh + 3), (6, 6, 5, 255))
    sheet.box((lx - 1, ly - 1, lx + cbw + 1, ly + cbh + 1), (32, 32, 29, 255), (156, 146, 124, 235), 1)
    sheet.box((lx, ly + cbh + 1, lx + round(cbw * 0.15), ly + cbh + 3), (222, 92, 74, 230))
    for frac in (0.25, 0.50, 0.75):
        tx = lx + round(cbw * frac)
        sheet.line((tx, ly - 3, tx, ly - 1), (150, 142, 124, 220), 1)
        sheet.line((tx, ly + cbh + 1, tx, ly + cbh + 3), (150, 142, 124, 220), 1)
    sheet.label(808, 602, "I 钥匙  N 单据", 13.5, OCHRE, weight=550, limit=102)
    sheet.key(934, 602, "Tab")
    sheet.label(962, 602, "收起", 15, WHITE, weight=550)
    sheet.save(folder, "T_HUD_Clipboard_1F.png")
    for tag, value, on in (("KeyYes", "已取得", True), ("KeyNo", "未取得", False),
                           ("NoteYes", "已收录", True), ("NoteNo", "未收录", False)):
        badge = Sheet(125, 26)
        if on:
            badge.box((2, 2, 123, 24), (42, 35, 19, 240), (222, 184, 98, 235), 1.1)
            badge.oval((14, 9, 22, 17), OCHRE)
            badge.label(70, 13, value, 15.5, OCHRE, align="c", weight=650)
        else:
            badge.box((2, 2, 123, 24), (27, 28, 26, 232), (96, 94, 86, 200), 1.0)
            badge.oval((14, 9, 22, 17), None, (132, 130, 120, 210), 1.2)
            badge.label(70, 13, value, 15.5, ASH, align="c", weight=550)
        badge.save(folder, f"T_HUD_Badge_{tag}.png")


def ledger(folder, note):
    floor = note["floor"]
    page = Sheet(870, 634)
    leaf = Sheet(840, 557).wash(rgb=(214, 204, 177), side=0, end=0, vertical=0, opacity=255,
                                paper=True, grain=18, seed=1130+floor)
    page.overlay(leaf, 15, 9)
    for y in range(51, 547, 98):
        page.oval((24, y, 36, y+12), (23, 21, 17, 255), (154, 140, 112, 255))
    page.label(67, 54, note["title"], 25, INK, role="print", weight=850)
    page.label(804, 54, note["dateStamp"], 17, INK, role="type", align="r")
    page.line((64, 80, 805, 80), BLUE_INK, 1.6)
    for size in (21, 20, 19, 18, 17, 16):
        paragraphs = [page.wrap("　"+p, 736, size, "hand") for p in note["paragraphs"]]
        lines = sum(len(rows) for rows in paragraphs)
        step = min(size+10, (400 - (len(paragraphs)-1)*6) / lines)
        if step >= size+4:
            break
    if step < size+4:
        raise ValueError(f"Ledger text does not fit on floor {floor}")
    y = 104
    for group in paragraphs:
        for line in group:
            page.line((64, y+step/2, 805, y+step/2), (164, 164, 146, 255), .6)
            page.label(66, y, line, size, (30, 39, 45, 255), role="hand")
            y += step
        y += 6
    page.label(66, 530, note["marginNote"], 21, RED_INK, role="hand", limit=516)
    page.label(805, 530, note["author"], 17, INK, role="hand", align="r")
    # The same face is used for the physical print and a pixel-sharp close reading.
    face = Sheet(840, 557)
    face.overlay(page, -15, -9)
    face.save(folder, f"T_XR_Page_{floor}F.png")


def meter_card(folder, meter, filename, day):
    """A DD862 face and its carbon slip. The moving index is drawn by patrol_hud."""
    spec = meter["manifest"]
    item = spec["inspection"]
    mode = spec["mode"]
    p = Sheet(490, 348).wash(rgb=(20, 21, 19), grain=18, opacity=250, side=.045, end=.04)
    brass = (182, 159, 111, 255)
    edge = (107, 101, 83, 255)
    p.box((16, 14, 474, 187), (38, 40, 35, 255), edge, 1.3)
    p.box((20, 18, 470, 183), None, (73, 72, 60, 255))
    for x in (34, 456):
        for y in (33, 168):
            p.oval((x-5, y-5, x+5, y+5), (91, 85, 68, 255), brass)
            p.line((x-3, y+3, x+3, y-3), (28, 27, 23, 255), 1.6)
    p.label(58, 42, item["location"], 21, WHITE, weight=700)
    p.label(432, 42, "DD862    单相电度表", 15, brass, align="r")
    p.box((102, 62, 341, 121), (11, 13, 12, 255), edge, 1.3)
    for i, digit in enumerate(item["reading"].replace(".", "")):
        last = i == 4
        x = 109 + i*44 + (10 if last else 0)
        p.box((x, 68, x+39, 115), (147, 53, 40, 255) if last else (43, 45, 42, 255))
        p.label(x+19.5, 91, digit, 36, WHITE, role="dial", align="c")
        p.line((x, 91, x+39, 91), (16, 16, 13, 180))
        if last:
            p.oval((x-10, 108, x-5, 113), WHITE)
    p.label(355, 103, "kWh", 17, WHITE, role="type")
    left, top, width, height = DISC_SLOT
    right = left + width
    p.box((left-4, top-4, right+4, top+height+4), (14, 15, 14, 255), edge)
    for i in range(height):
        grey = round(193-64*((i-5)/10)**2)
        p.line((left, top+i, right, top+i), (grey+4, grey+3, grey-8, 255))
    for i in range(31):
        x = left + i*width/30
        p.line((x, top, x, top+(4 if i%5 == 0 else 2)), (94, 95, 86, 255))
    # Manufacturer's direction mark is identical on all eight instruments.
    p.line((213, 168, 276, 168), brass, 1.4)
    p.poly((278, 168, 267, 164, 267, 172), brass)
    p.label(68, 168, "220 V    50 Hz", 12.5, ASH, role="type")
    p.label(422, 168, "600 r/kWh", 12.5, ASH, role="type", align="r")
    if mode == "reverse_ash":
        rng = np.random.default_rng(404)
        for _ in range(55):
            x, y = rng.uniform(369, 446), rng.uniform(112, 133)
            size = rng.uniform(.8, 3)
            p.poly((x-size, y, x, y-size, x+size, y+size), (17, 15, 11, 255))
        for line in ((459, 61, 424, 72, 407, 96, 392, 99, 375, 124),
                     (407, 96, 408, 109, 426, 123), (424, 72, 409, 65, 384, 68)):
            p.line(line, (188, 184, 161, 255), .75)
    elif mode == "fast_spark":
        for path in ((52, 70, 78, 91, 66, 95, 87, 119), (438, 64, 408, 82, 424, 85, 399, 115)):
            p.line(path, (109, 171, 215, 255), 3.2)
            p.line(path, (237, 250, 255, 255), 1.25)

    slip = Sheet(454, 88).wash(rgb=(211, 201, 173), side=0, end=0, vertical=0,
                              opacity=255, paper=True, grain=21, seed=1130)
    for y in range(8, 88, 12):
        slip.oval((5, y-2, 9, y+2), (40, 38, 31, 255))
    signed = bool(item["signer"])
    slip.label(21, 21, "城南供电所　" + ("销户存根" if signed else "抄表存根"), 16, INK,
               role="print", weight=800)
    slip.label(246, 21, f"1999.11.{day}", 15, BLUE_INK, role="type", align="c")
    slip.label(431, 21, "第 044 号" if signed else "第 044 号 · 附表", 14, INK, align="r")
    slip.line((20, 37, 434, 37), BLUE_INK, 1.2)
    slip.line((20, 40, 434, 40), BLUE_INK, .7)
    slip.label(22, 63, "上期底数", 15, INK)
    slip.label(106, 62, item["previous"], 22, BLUE_INK, role="type")
    slip.label(240, 63, "经办人", 15, INK)
    slip.line((305, 75, 431, 75), BLUE_INK)
    slip.label(361, 59, item["signer"], 26, BLUE_INK, role="hand", align="c", gap=4)
    p.overlay(slip, 18, 196)
    for x, key, title in ((50, "E", "签字"), (205, "Q", "拒签"), (357, "Esc", "收起")):
        p.key(x, 314, key)
        p.label(x+29, 314, title, 17, WHITE, weight=600)
    p.save(folder, filename)

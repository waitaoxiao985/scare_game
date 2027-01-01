"""Transition, tape desk and in-film prompt graphics. Keep timing and input in UE."""
import sys
from pathlib import Path
from ui_press import ASH, DIM, OCHRE, WHITE, Sheet, pigment

TOTAL_SEGMENTS = 24
BAR_X0, BAR_Y0, BAR_W, BAR_PAD, BAR_GAP = 320, 548, 640, 10, 3
SEG_W = (BAR_W - 2*BAR_PAD - (TOTAL_SEGMENTS-1)*BAR_GAP) / TOTAL_SEGMENTS


def tape_overlays(folder, tapes):
    header = Sheet(480, 88).wash(side=.04, end=.43, vertical=.19, opacity=192)
    header.cassette(26, 28, 1.3, OCHRE)
    header.label(100, 45, "选择录像带", 27, weight=700, gap=3)
    header.save(folder, "T_TD_Header.png")
    guide = Sheet(1080, 56).wash(opacity=215, side=.114, end=.114)
    for x, key, label in ((108, "0–7", "选带播放"), (266, "T", "序章带"), (402, "LMB", "点击选带"),
                          (576, "L", "台灯"), (698, "F2", "切换滤镜"), (864, "Esc", "返回菜单")):
        guide.key(x, 28, key)
        guide.label(x+32, 28, label, 16.5)
    guide.save(folder, "T_TD_Hint.png")
    for code, name, info in tapes:
        sealed = int(code) > 2
        sel = Sheet(520, 66).wash(side=.19, end=.048, vertical=.17, opacity=221)
        sel.label(86, 33, code, 32, ASH if sealed else OCHRE, role="dial", gap=1)
        sel.label(146, 32, name, 22, weight=700, gap=2)
        sel.label(477, 33, "封存中" if sealed else info, 17, ASH, align="r")
        sel.save(folder, f"T_TD_Sel_{code}.png")
    for name, text, w, h in (("Inserting", "正在读带……", 520, 64),
                             ("Sealed", "磁带已封存。请选择 00、01 或 02。", 520, 74),
                             ("LampOff", "按 L 打开台灯", 340, 50)):
        status = Sheet(w, h).wash(opacity=184, side=.16, end=.12, vertical=.23)
        status.label(w/2, h/2, text, 17, align="c")
        status.save(folder, f"T_TD_{name}.png")

    oc = Sheet(1280, 98)
    oc.overlay(Sheet(830, 84).wash(side=.135, end=.135, vertical=.28, opacity=175), 225, 0)
    oc.label(325, 25, "正在载入", 15, ASH, weight=550)
    oc.label(955, 25, "幸福里四号楼", 15, ASH, align="r")
    step = (640 - 10 + 3)/24
    for i in range(24):
        x = 325+i*step
        oc.box((x, 45, x+step-3, 48), (80, 78, 71, 235))
    oc.save(folder, "T_OC_LoadBar_Frame.png")
    hint = Sheet(640, 58)
    hint.overlay(Sheet(470, 55).wash(side=.12, end=.12, opacity=193), 85, 1)
    hint.key(180, 29, "Space", 20)
    hint.key(247, 29, "Esc", 20)
    hint.label(284, 29, "或单击鼠标，跳过片头", 16)
    hint.save(folder, "T_OC_Skip.png")
    entering = Sheet(640, 58)
    entering.overlay(Sheet(470, 55).wash(side=.12, end=.12, opacity=210), 85, 1)
    entering.label(320, 29, "正在载入主菜单，请稍候……", 17, OCHRE, weight=600, align="c")
    entering.save(folder, "T_OC_EnteringMenu.png")


def transition(folder):
    bg = Sheet(1280, 720, 1).wash(opacity=255, side=0, end=0, vertical=0, grain=9, rgb=(8, 10, 9))
    bg.save(folder, "T_Loading_Background.png")
    ink = Sheet(1280, 720)
    # The stamped dial from the unfinished meter record. Keep the last drum separate.
    for i, digit in enumerate("04040"):
        x = 510+i*54 + (6 if i==4 else 0)
        color = OCHRE if i==4 else WHITE
        ink.box((x, 252, x+44, 314), (26, 27, 24, 255), (57, 55, 48, 255))
        ink.label(x+22, 282, digit, 45, color, role="dial", align="c")
        ink.line((x, 283, x+44, 283), (17, 17, 15, 180))
    ink.oval((720, 307, 725, 312), OCHRE)
    ink.label(640, 363, "只签正常的表。", 25, ASH, role="hand", gap=2, align="c")
    pigment(ink.image, .76)
    for i in range(TOTAL_SEGMENTS):
        x = BAR_X0+BAR_PAD+i*(SEG_W+BAR_GAP)
        ink.box((x, 566, x+SEG_W, 569), (62, 62, 56, 255))
    ink.save(folder, "T_Loading_Static.png")
    for name, text, color in (
        ("T_Loading_Stage1.png", "正在载入巡楼资源与着色器，请稍候……", WHITE),
        ("T_Loading_Stage2.png", "正在预热场景光影并校验首帧画面……", OCHRE),
    ):
        stage = Sheet(560, 44)
        stage.label(5, 22, text, 16.5, color, weight=600, limit=550)
        stage.save(folder, name)
    for suffix, color in (("Lead", WHITE), ("Lit", OCHRE)):
        sprite = Sheet(43, 40)
        sprite.box((10, 18, 33, 21), color)
        sprite.save(folder, f"T_Loading_Seg{suffix}.png")
    for ch in "0123456789%":
        sprite = Sheet(24, 34)
        sprite.label(12, 17, ch, 21, role="type", align="c")
        sprite.save(folder, f"T_Loading_Digit_{ord(ch)}.png")


if __name__ == "__main__":
    transition(Path(sys.argv[1]))
    print("[loading_textures] wrote 17 textures")

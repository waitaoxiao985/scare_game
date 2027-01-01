"""Title, pause and archive textures for the 1999 night shift. Invoked by build_game_framework."""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from ui_layout import (
    ARCHIVE_ROW_Y, SET_FIRST, SET_HEIGHT, SET_HEIGHT_PX, SET_ROW_LABELS, SET_SAVE_ROW_IDX,
    SET_STEP, SET_VALUE_H, SET_VALUE_W, SET_VALUE_X, SET_WIDTH,
)
from ui_press import ASH, DIM, INK, OCHRE, WHITE, Sheet, masthead, noise, pigment


def title_screen(folder):
    version_path = Path(__file__).resolve().parents[2] / "package.json"
    version = json.loads(version_path.read_text("utf-8"))["version"] if version_path.exists() else ""
    masthead().save(folder, "T_Menu_Header.png")

    # Keep the title legible without obscuring the key art, the clipboard or the figure behind it.
    scrim = Sheet(1280, 720, 1)
    y, x = np.ogrid[0:720, 0:1280]
    rng = np.random.default_rng(27)
    left = np.clip((670 - x + 22*noise(rng, 1280, 720, 45, 123))/590, 0, 1)
    left = left*left*(3-2*left)
    edge = np.clip(((x-685)/730)**2 + ((y-340)/510)**2, 0, 1)
    alpha = 5 + 113*left + 21*edge + 8*(y/720)**4 + 5*noise(rng, 1280, 720, 1, 1)
    scrim.box((0, 0, 1280, 720), (6, 9, 8, 255))
    scrim.image.putalpha(Image.fromarray(np.clip(alpha, 0, 246).astype("uint8")))
    scrim.save(folder, "T_Menu_CrtFrame.png")
    corner = Sheet(315, 26)
    if version:
        corner.label(308, 13, f"v{version}", 14, ASH, role="type", align="r", shadow=True)
    corner.save(folder, "T_Menu_TopRight.png")

    footer = Sheet(576, 38)
    for x, key, action in ((46, "Enter", "确认"), (191, "V", "重温开场"), (350, "F2", "切换滤镜")):
        footer.key(x, 19, key, 20)
        footer.label(x+(36 if key=="Enter" else 23), 19, action, 15, shadow=True)
    footer.save(folder, "T_Menu_Footer.png")

    buttons = {"Continue": "继续巡楼", "New": "开始巡楼", "Controls": "操作说明",
               "Archive": "异常档案", "Settings": "系统设置", "Quit": "退出游戏", "Tutorial": "新手教程"}
    for suffix, text in buttons.items():
        btn = Sheet(302, 40)
        btn.label(31, 20, text, 23, WHITE, gap=3.8, weight=600, shadow=True)
        btn.save(folder, f"T_Menu_Btn_{suffix}.png")

    # Dry ochre mark drawn behind the selected label. No always-on button plates.
    focus = Sheet(347, 46)
    focus.poly((11, 13, 23, 23, 11, 33), OCHRE)
    focus.poly((39, 38, 201, 39, 148, 40, 39, 41), OCHRE)
    pigment(focus.image, .8)
    focus.save(folder, "T_Menu_SelectGlow.png")
    tape = Sheet(254, 105).wash(side=.19, end=.07, vertical=.18, opacity=198)
    tape.cassette(36, 39, 1.14, OCHRE)
    tape.label(102, 37, "T    六楼序章", 15, OCHRE, weight=600)
    tape.label(101, 68, "新手教程", 22, gap=2, weight=600)
    tape.save(folder, "T_Menu_RetrainCard.png")
    replay = Sheet(148, 40)
    replay.key(23, 20, "V")
    replay.label(46, 20, "重温开场", 17)
    replay.save(folder, "T_Menu_Card_Cinema.png")


def page(title, help_text):
    p = Sheet(SET_WIDTH, SET_HEIGHT).wash(opacity=235, side=.064, end=.064, vertical=.06, grain=12)
    p.label(54, 54, title, 32, weight=800, gap=3)
    p.line((54, 84, 805, 84), (96, 95, 83, 248))
    p.line((54, 84, 123, 84), OCHRE, 2)
    p.label(54, 595, help_text, 15, ASH, limit=585)
    p.key(717, 595, "Esc")
    p.label(752, 595, "返回", 16)
    return p


def subpages(folder):
    p = page("系统设置", "W / S    选择            A / D    调整            Enter    确认")
    for idx, label in enumerate(SET_ROW_LABELS):
        cy = SET_FIRST + idx*SET_STEP + SET_HEIGHT_PX/2
        save = idx == SET_SAVE_ROW_IDX
        p.label(64, cy, label, 19, OCHRE if save else WHITE, weight=550, gap=1)
        if save:
            p.key(SET_VALUE_X+SET_VALUE_W/2, cy, "Enter", 23)
        else:
            for x, direction in ((SET_VALUE_X-22, 1), (SET_VALUE_X+SET_VALUE_W+22, -1)):
                p.line((x+3*direction, cy-6, x-3*direction, cy, x+3*direction, cy+6), ASH, 1.6)
    p.save(folder, "T_Menu_Panel_Settings.png")
    tags = {"Off": ["关"], "On": ["开"], "Qual": ["省电", "均衡", "高清", "极致"],
            "Sens": ["0.5 ×", "0.8 ×", "1.0 ×", "1.3 ×", "1.6 ×"],
            "Fov": ["65°", "70°", "80°", "90°"], "Fps": ["30 FPS", "60 FPS", "90 FPS", "不限"],
            "Win": ["窗口", "无边框全屏", "独占全屏"], "Vol": ["静音", "25%", "50%", "75%", "100%"],
            "Clear": [f"{i} 次" for i in range(9)]+["9 次以上"],
            "Locked": ["未发现"], "Unlocked": ["已归档"]}
    for kind, values in tags.items():
        for i, value in enumerate(values):
            tag = Sheet(SET_VALUE_W, SET_VALUE_H)
            color = DIM if kind == "Locked" else OCHRE if kind == "Unlocked" else WHITE
            tag.label(SET_VALUE_W/2, SET_VALUE_H/2, value, 18, color, weight=600, align="c")
            suffix = "" if len(values) == 1 else f"_{i}"
            tag.save(folder, f"T_Tag_{kind}{suffix}.png")

    p = page("操作说明", "检视时移动鼠标旋转，滚轮缩放，按 X 翻面、Z 复位、V 阅读单据。")
    controls = [("W A S D   /   Shift", "移动   /   奔跑"), ("E", "推门、拾取、查表、签字、进出衣柜"),
                ("Q", "标记异常电表，拒绝签字"), ("R", "敲门三下"), ("Space", "跺脚，躲进衣柜后按住屏息"),
                ("F", "开关手电筒"), ("1   2   3", "回复对讲机"), ("Tab", "查阅守则与抄表进度"),
                ("I   /   N", "重新检视已收好的钥匙   /   单据"),
                ("F2   /   C", "切换 CCD 滤镜   /   拍照"), ("P   /   Esc", "暂停巡楼")]
    for i, (key, text) in enumerate(controls):
        y = 113 + i*43
        p.label(64, y, key, 19, OCHRE, role="type")
        p.label(319, y, text, 18)
    p.save(folder, "T_Menu_Panel_Controls.png")

    p = page("异常档案", "城南供电所    幸福里四号楼")
    entries = [("101 里屋", "销户存根　·　第 044 号复写联"),
               ("物业工具房", "抄表存根　·　退单复核"),
               ("404 住户", "林素秋　·　电费复核申请"),
               ("一楼巡查记录", "已核验本层全部电表的次数")]
    for i, (place, detail) in enumerate(entries):
        y = ARCHIVE_ROW_Y[i]
        p.label(61, y-8, place, 22, weight=650)
        p.label(61, y+25, detail, 16, ASH)
        if i < 3:
            p.line((61, y+59, 798, y+59), (61, 62, 57, 245))
    p.save(folder, "T_Menu_Panel_Archive.png")

    p = Sheet(486, 508).wash(side=.10, end=.10, vertical=.12, opacity=212)
    p.label(243, 54, "暂停", 30, weight=700, align="c", gap=8)
    p.line((198, 84, 288, 84), OCHRE, 1)
    for i, label in enumerate(("继续巡楼", "重新开始本层", "系统设置", "返回暗室桌", "返回菜单", "退出游戏")):
        p.label(243, (0.285+i*.076+.031-.135)*720, label, 20.5, align="c", gap=2)
    p.label(243, 474, "Esc   继续            Enter   确认", 15, ASH, align="c")
    p.save(folder, "T_Pause_Panel.png")
    skip = Sheet(486, 49).wash(side=.21, end=.21)
    skip.key(177, 24, "K")
    skip.label(206, 24, "跳过教程", 17)
    skip.save(folder, "T_Pause_SkipTutBtn.png")


if __name__ == "__main__":
    dest = Path(sys.argv[1])
    title_screen(dest)
    subpages(dest)
    print("MENU_HUD_PNGS_OK")

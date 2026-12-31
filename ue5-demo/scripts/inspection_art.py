"""Artwork for both faces of physical objects and the minimal inspection controls."""
import numpy as np
from ui_press import Sheet, INK, RED_INK, WHITE, OCHRE
from hud_paper import BLUE_INK, RULE


def stock(w, h, color, seed):
    return Sheet(w, h).wash(rgb=color, paper=True, opacity=255, side=0, end=0,
                            vertical=0, grain=16, seed=seed)


def generate(folder, data):
    # Dedicated cloth backing. Keep its centre lighter so the key teeth are legible.
    cloth = Sheet(768, 512, scale=1)
    yy, xx = np.mgrid[0:512, 0:768]
    r = ((xx-370)/195)**2 + ((yy-243)/117)**2
    n = np.random.default_rng(404).normal(0, 2.2, r.shape)
    weave = 2*np.cos(yy*2.2+xx) + 1.25*np.sin(.055*(xx+yy))
    pixels = np.zeros((*r.shape, 4), dtype=np.uint8)
    for i, intensity in enumerate((44, 49, 47)):
        pixels[:, :, i] = np.clip(9 + (intensity+n+weave)*np.exp(-r), 0, 255)
    pixels[:, :, 3] = 255
    cloth.image.frombytes(pixels.tobytes())
    cloth.save(folder, "T_XR_Cloth.png")

    for back in (False, True):
        tag = stock(384, 186, (205, 179, 130) if back else (136, 38, 25), 441+back)
        ink = BLUE_INK if back else (249, 223, 164, 255)
        tag.box((10, 10, 374, 176), None, ink, 2)
        x, y = (331, 93) if back else (53, 93)
        tag.oval((x-25, y-25, x+25, y+25), (74, 52, 28, 255), (219, 178, 96, 255), 4)
        tag.oval((x-14, y-14, x+14, y+14), (31, 24, 14, 255), (147, 103, 54, 255), 2)
        center = 158 if back else 226
        tag.label(center, 44, data["tagBack" if back else "tagFront"][0], 26, ink,
                  role="print", align="c", weight=850, gap=4)
        tag.line((center-117, 69, center+117, 69), ink, 1.3)
        tag.label(center, 118, data["tagBack" if back else "tagFront"][1], 69, ink,
                  role="hand" if back else "type", align="c", gap=6, weight=800)
        tag.save(folder, "T_XR_TagBack.png" if back else "T_XR_Tag.png")

    for floor in (1, 6):
        page = stock(840, 557, (205, 187, 148), 940+floor)
        copy = data[str(floor)]
        page.label(420, 65, copy["title"], 32, INK, role="print", weight=900, gap=4, align="c")
        page.label(58, 112, "供南字　存查联", 17, INK)
        page.label(779, 112, "№  0 4 4", 26, RED_INK, role="type", align="r", weight=800)
        page.box((58, 142, 782, 370), None, INK, 1.4)
        page.line((228, 142, 228, 370), INK)
        for i, (label, body) in enumerate(copy["rows"]):
            y = 180+76*i
            if i:
                page.line((58, y-38, 782, y-38), RULE, 1.4)
            page.label(143, y, label, 22, INK, role="print", align="c", gap=3)
            page.label(260, y, body, 27, BLUE_INK, role="hand", limit=486)
        page.label(66, 443, copy["margin"], 25, RED_INK, role="hand", limit=560)
        page.oval((636, 351, 774, 489), None, RED_INK, 3.2)
        page.oval((642, 357, 768, 483), None, RED_INK, .9)
        page.label(705, 393, "城南供电所", 17, RED_INK, role="print", weight=800, align="c")
        page.label(705, 435, "收 讫", 32, RED_INK, role="print", weight=900, align="c")
        for y in (51, 149, 247, 345, 443, 541):
            page.oval((819, y-6, 831, y+6), (32, 29, 23, 255))
        page.save(folder, f"T_XR_Reverse_{floor}F.png")

    # Controls are drawn once at screen resolution. No action text rotates with a prop.
    for name, title in (("Key", "钥匙"), ("Page", "单据")):
        bar = Sheet(960, 56).wash(opacity=221, rgb=(16, 17, 15), side=.08, end=.08, vertical=0)
        bar.label(98, 28, title, 18, OCHRE, role="print", weight=900, align="c")
        bar.line((151, 15, 151, 41), (143, 124, 85, 255))
        bar.label(245, 28, "移动鼠标  旋转", 16, WHITE, align="c", weight=600)
        bar.label(392, 28, "滚轮  缩放", 16, WHITE, align="c", weight=600)
        keys = [("X", "翻面"), ("Z", "复位")]
        if name == "Page":
            keys.append(("V", "阅读"))
        keys.append(("E", "收起"))
        for pos, (key, label) in zip(np.linspace(490, 817, len(keys)), keys):
            bar.key(pos, 28, key, 22)
            bar.label(pos+21, 28, label, 16, WHITE, weight=600)
        bar.save(folder, f"T_HUD_Examine{name}.png")
    read = Sheet(392, 48)
    for x, key, label in ((85, "V", "返回检视"), (252, "E", "收起")):
        read.key(x, 24, key)
        read.label(x+26, 24, label, 18, shadow=True)
    read.save(folder, "T_HUD_ExamineRead.png")

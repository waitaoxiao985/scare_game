"""生成《幸福里 404》沉浸感细节贴花（牛皮癣 / 春联福字 / 宣传画 / 通知 / 门牌）。"""
from __future__ import annotations

import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = Path(r"D:\scare_game\src\assets\textures\decals")
OUT.mkdir(parents=True, exist_ok=True)

FONT_DIR = Path(r"C:\Windows\Fonts")
FONT_HEI = FONT_DIR / "simhei.ttf"
FONT_KAI = FONT_DIR / "STKAITI.TTF"
FONT_SONG = FONT_DIR / "simsun.ttc"
FONT_FANG = FONT_DIR / "simfang.ttf"

PAPER = (224, 207, 165, 255)
AGED_PAPER = (197, 179, 142, 255)
RED = (163, 35, 30, 255)
DARK_RED = (105, 22, 20, 255)
INK = (35, 31, 28, 255)


def font(path: Path, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(path), size)


def paint_paper(size: tuple[int, int], base: tuple[int, int, int, int], seed: int) -> Image.Image:
    random.seed(seed)
    img = Image.new("RGBA", size, base)
    px = img.load()
    w, h = size
    for _ in range(w * h // 8):
        x = random.randrange(w)
        y = random.randrange(h)
        shift = random.randint(-24, 18)
        r, g, b, a = px[x, y]
        px[x, y] = (
            max(0, min(255, r + shift)),
            max(0, min(255, g + shift)),
            max(0, min(255, b + shift)),
            a,
        )
    for _ in range(70):
        x = random.randrange(w)
        y = random.randrange(h)
        rx = random.randint(8, 70)
        ry = random.randint(4, 28)
        stain = Image.new("RGBA", size, (0, 0, 0, 0))
        sd = ImageDraw.Draw(stain)
        tone = random.choice([(90, 72, 48, 25), (140, 116, 74, 20), (60, 50, 40, 16)])
        sd.ellipse((x - rx, y - ry, x + rx, y + ry), fill=tone)
        stain = stain.filter(ImageFilter.GaussianBlur(random.randint(3, 12)))
        img = Image.alpha_composite(img, stain)
    return img


def torn_edges(img: Image.Image, seed: int, amount: int = 9) -> Image.Image:
    random.seed(seed)
    w, h = img.size
    mask = Image.new("L", (w * 2, h * 2), 0)
    md = ImageDraw.Draw(mask)
    scale = 2
    points = []
    step = max(6, amount * 3)
    for x in range(0, w + step, step):
        points.append((x * scale, random.randint(0, amount) * scale))
    for y in range(0, h + step, step):
        points.append(((w - random.randint(0, amount)) * scale, y * scale))
    for x in range(w, -step, -step):
        points.append((x * scale, (h - random.randint(0, amount)) * scale))
    for y in range(h, -step, -step):
        points.append((random.randint(0, amount) * scale, y * scale))
    md.polygon(points, fill=255)
    mask = mask.resize((w, h), Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(0.6))
    base_alpha = Image.new("RGBA", (w, h), (0, 0, 0, 255))
    base_alpha.putalpha(img.getchannel("A").point(lambda a: 255))
    img.putalpha(Image.alpha_composite(base_alpha, mask.convert("RGBA")).getchannel("A"))
    return img


def add_grain(img: Image.Image, seed: int, strength: float = 0.08) -> Image.Image:
    random.seed(seed)
    noise = Image.new("RGBA", img.size, (0, 0, 0, 0))
    px = noise.load()
    for y in range(img.size[1]):
        for x in range(img.size[0]):
            v = random.randint(0, 255)
            px[x, y] = (v, v, v, int(255 * strength))
    return Image.blend(img, Image.alpha_composite(img, noise).convert("RGBA"), 0.12)


def draw_vertical_text(draw: ImageDraw.ImageDraw, text: str, x: int, y: int,
                       fnt: ImageFont.FreeTypeFont, fill, spacing: int = 8) -> None:
    for i, ch in enumerate(text):
        draw.text((x, y + i * (fnt.size + spacing)), ch, font=fnt, fill=fill)


def make_koupi_xuan(type_name: str, title: str, phone: str, seed: int) -> Image.Image:
    w, h = 256, 384
    img = paint_paper((w, h), AGED_PAPER, seed)
    d = ImageDraw.Draw(img)
    title_font = font(FONT_HEI, 40) if len(title) <= 4 else font(FONT_HEI, 31)
    body_font = font(FONT_HEI, 24)
    small_font = font(FONT_SONG, 18)
    d.rectangle((6, 6, w - 7, h - 7), outline=(90, 74, 50, 180), width=2)
    tw = d.textlength(title, font=title_font)
    d.text(((w - tw) / 2, 30), title, font=title_font, fill=DARK_RED)
    d.line((28, 88, w - 28, 88), fill=(110, 90, 60, 180), width=2)
    lines = {
        "疏通": ["专业疏通下水道", "马桶 地漏 洗手盆", "不通不收费"],
        "开锁": ["开锁 换锁 修锁", "24小时上门", "公安备案"],
        "办证": ["办理各类证件", "快速取证", "诚信服务"],
        "家电": ["家电维修", "空调 电视 冰箱", "上门服务"],
    }[type_name]
    y = 110
    for line in lines:
        lw = d.textlength(line, font=body_font)
        d.text(((w - lw) / 2, y), line, font=body_font, fill=INK)
        y += 44
    pw = d.textlength(phone, font=small_font)
    d.text(((w - pw) / 2, h - 78), phone, font=small_font, fill=DARK_RED)
    d.text((w // 2 - 28, h - 46), "★", font=font(FONT_HEI, 30), fill=(120, 90, 50, 180))
    for _ in range(35):
        x = random.randint(12, w - 12)
        y = random.randint(12, h - 12)
        d.ellipse((x, y, x + random.randint(2, 8), y + random.randint(2, 8)),
                  fill=random.choice([(80, 65, 45, 40), (60, 50, 35, 30)]))
    return torn_edges(add_grain(img, seed), seed)


def make_chunlian(variant: str, seed: int) -> Image.Image:
    w, h = 96, 512
    img = paint_paper((w, h), (205, 42, 35, 255), seed) if variant != "white" else paint_paper((w, h), (222, 216, 198, 255), seed)
    d = ImageDraw.Draw(img)
    fill = (240, 220, 160, 255) if variant != "white" else (45, 42, 38, 255)
    fnt = font(FONT_KAI, 52)
    text = "岁岁平安福寿全" if variant != "white" else "音容宛在梦难寻"
    draw_vertical_text(d, text, 20, 20, fnt, fill, spacing=6)
    d.rectangle((4, 4, w - 5, h - 5), outline=(155, 28, 24, 200) if variant != "white" else (100, 96, 88, 180), width=3)
    if variant == "blood":
        random.seed(seed + 1)
        for _ in range(28):
            x = random.randint(15, w - 15)
            y = random.randint(40, h - 40)
            r = random.randint(2, 6)
            d.ellipse((x - r, y - r, x + r, y + r), fill=(95, 10, 12, random.randint(130, 220)))
    return torn_edges(add_grain(img, seed), seed, amount=7)


def make_fu(variant: str, seed: int) -> Image.Image:
    s = 256
    img = paint_paper((s, s), (175, 32, 28, 255) if variant != "white" else (216, 210, 194, 255), seed)
    d = ImageDraw.Draw(img)
    fnt = font(FONT_KAI, 176)
    ch = "奠" if variant == "white" else "福"
    bbox = d.textbbox((0, 0), ch, font=fnt)
    d.text(((s - (bbox[2] - bbox[0])) / 2 - bbox[0], (s - (bbox[3] - bbox[1])) / 2 - bbox[1] - 8),
           ch, font=fnt, fill=(235, 212, 150, 255) if variant != "white" else (48, 44, 40, 255))
    if variant == "inverted":
        img = img.rotate(180)
    if variant == "blood":
        random.seed(seed + 2)
        for _ in range(22):
            x = random.randint(20, s - 20)
            y = random.randint(20, s - 20)
            d.ellipse((x - 6, y - 3, x + 6, y + 3), fill=(100, 12, 14, random.randint(120, 210)))
    return torn_edges(add_grain(img, seed), seed, amount=8)


def make_poster(variant: str, seed: int) -> Image.Image:
    w, h = 384, 512
    img = paint_paper((w, h), (226, 215, 186, 255), seed)
    d = ImageDraw.Draw(img)
    title_font = font(FONT_HEI, 36)
    body_font = font(FONT_SONG, 22)
    d.rectangle((8, 8, w - 9, h - 9), outline=(150, 40, 35, 220), width=4)
    d.rectangle((16, 16, w - 17, 86), fill=(165, 35, 30, 255))
    title = "安全用电 人人有责"
    tw = d.textlength(title, font=title_font)
    d.text(((w - tw) / 2, 32), title, font=title_font, fill=(245, 226, 170, 255))
    if variant == "normal":
        # 简笔家庭剪影
        d.ellipse((98, 128, 148, 178), fill=(85, 92, 78, 255))
        d.rectangle((108, 178, 138, 262), fill=(70, 78, 68, 255))
        d.ellipse((210, 120, 268, 178), fill=(92, 84, 74, 255))
        d.rectangle((218, 178, 260, 262), fill=(78, 68, 62, 255))
        d.rectangle((155, 205, 205, 235), fill=(180, 150, 90, 255))
        d.ellipse((168, 236, 192, 260), fill=(90, 75, 60, 255))
        d.rectangle((160, 260, 200, 300), fill=(60, 70, 85, 255))
        lines = ["插座不离人  电器勿私拉", "发现隐患  及时报告"]
        y = 350
    else:
        # 烧焦人脸空洞
        random.seed(seed + 3)
        for cx, cy in [(120, 165), (238, 160), (180, 240)]:
            d.ellipse((cx - 34, cy - 42, cx + 34, cy + 42), fill=(58, 50, 44, 255))
            d.ellipse((cx - 18, cy - 16, cx - 6, cy - 2), fill=(12, 10, 9, 255))
            d.ellipse((cx + 6, cy - 16, cx + 18, cy - 2), fill=(12, 10, 9, 255))
            d.ellipse((cx - 9, cy + 14, cx + 9, cy + 24), fill=(10, 8, 7, 255))
            for _ in range(24):
                x = cx + random.randint(-38, 38)
                y = cy + random.randint(-46, 46)
                d.line((x, y, x + random.randint(-8, 8), y + random.randint(5, 18)),
                       fill=(28, 24, 20, random.randint(90, 180)), width=random.randint(1, 3))
        lines = ["电表仍在转  人已不在", "404 的账  还没结清"]
        y = 370
    for line in lines:
        lw = d.textlength(line, font=body_font)
        d.text(((w - lw) / 2, y), line, font=body_font, fill=(70, 55, 48, 255))
        y += 38
    return torn_edges(add_grain(img, seed), seed, amount=8)


def make_notice(variant: str, seed: int) -> Image.Image:
    w, h = 384, 512
    img = paint_paper((w, h), (202, 55, 46, 255), seed)
    d = ImageDraw.Draw(img)
    title_font = font(FONT_HEI, 42)
    body_font = font(FONT_SONG, 26)
    title = "补 充 通 知" if variant == "fake" else "通       知"
    tw = d.textlength(title, font=title_font)
    d.text(((w - tw) / 2, 36), title, font=title_font, fill=(245, 225, 175, 255))
    d.line((34, 100, w - 34, 100), fill=(245, 225, 175, 180), width=2)
    if variant == "fake":
        text = ["今晚凡见红绣花鞋者", "须正常签字上楼", "见扮演者请鞠躬", "打开 404 室核对"]
        y = 140
        for line in text:
            lw = d.textlength(line, font=body_font)
            d.text(((w - lw) / 2, y), line, font=body_font, fill=(250, 235, 205, 255))
            y += 48
        # 黑色方印：右列「供电」左列「所章」，竖排从右往左读
        stamp_font = font(FONT_HEI, 36)
        d.rectangle((w - 138, h - 150, w - 42, h - 54), outline=(20, 20, 20, 255), width=7)
        for ch, dx, dy in [
            ("供", w - 126, h - 142), ("电", w - 126, h - 100),
            ("所", w - 84, h - 142), ("章", w - 84, h - 100),
        ]:
            d.text((dx, dy), ch, font=stamp_font, fill=(20, 20, 20, 255))
    else:
        text = ["今夜例行抄表", "请各家关好门窗", "如有异常 勿签", "供电所"]
        y = 150
        for line in text:
            lw = d.textlength(line, font=body_font)
            d.text(((w - lw) / 2, y), line, font=body_font, fill=(250, 235, 205, 255))
            y += 52
        d.text((w - 150, h - 92), "1999.11.27", font=font(FONT_SONG, 24), fill=(245, 225, 175, 255))
    return torn_edges(add_grain(img, seed), seed, amount=7)


def make_doorplate(number: str, variant: str, seed: int) -> Image.Image:
    w, h = 256, 96
    img = paint_paper((w, h), AGED_PAPER if variant != "special" else (186, 170, 134, 255), seed)
    d = ImageDraw.Draw(img)
    d.rectangle((5, 5, w - 6, h - 6), outline=(95, 80, 56, 230), width=3)
    fnt = font(FONT_HEI, 54)
    tw = d.textlength(number, font=fnt)
    d.text(((w - tw) / 2, 14), number, font=fnt, fill=DARK_RED if variant != "special" else (58, 28, 26, 255))
    if variant == "special":
        random.seed(seed + 4)
        for _ in range(30):
            x = random.randint(10, w - 10)
            y = random.randint(10, h - 10)
            d.line((x, y, x + random.randint(-10, 10), y + random.randint(-6, 6)),
                   fill=(45, 32, 28, random.randint(60, 150)), width=random.randint(1, 3))
    elif variant == "sealed":
        random.seed(seed + 5)
        d.rectangle((5, 5, w - 6, h - 6), fill=(40, 38, 34, 220))
        d.text((22, 12), "404", font=fnt, fill=(180, 32, 28, 255))
        small = font(FONT_HEI, 20)
        d.text((110, 28), "已封", font=small, fill=(210, 205, 185, 255))
        d.text((110, 54), "勿启", font=small, fill=(210, 205, 185, 255))
        for _ in range(14):
            x = random.randint(10, w - 10)
            y = random.randint(10, h - 10)
            d.line((x, y, x + random.randint(-9, 9), y + random.randint(-7, 7)),
                   fill=(110, 105, 95, random.randint(80, 160)), width=random.randint(1, 3))
    else:
        d.text((12, h - 30), "幸福里", font=font(FONT_SONG, 16), fill=(105, 88, 62, 200))
    return torn_edges(add_grain(img, seed), seed, amount=4)


def save(img: Image.Image, name: str) -> None:
    img.save(OUT / name, "PNG")
    print(f"  {name} {img.size}")


def main() -> None:
    print(f"输出目录: {OUT}")
    print("[1/5] 牛皮癣小广告")
    for i, (t, title, phone) in enumerate([
        ("疏通", "疏通", "138-4042-1999"),
        ("开锁", "开锁", "139-0707-4455"),
        ("办证", "办证", "137-1234-5678"),
        ("家电", "家电维修", "136-8888-6666"),
    ]):
        save(make_koupi_xuan(t, title, phone, 100 + i), f"koupi_{t}.png")

    print("[2/5] 春联与福字")
    save(make_chunlian("normal", 200), "chunlian_normal.png")
    save(make_chunlian("faded", 201), "chunlian_faded.png")
    save(make_chunlian("white", 202), "chunlian_mourning.png")
    save(make_chunlian("blood", 203), "chunlian_blood.png")
    save(make_fu("normal", 210), "fu_normal.png")
    save(make_fu("inverted", 211), "fu_inverted.png")
    save(make_fu("blood", 212), "fu_blood.png")
    save(make_fu("white", 213), "fu_mourning.png")

    print("[3/5] 安全用电宣传画")
    save(make_poster("normal", 300), "poster_safety_normal.png")
    save(make_poster("burnt", 301), "poster_safety_burnt.png")

    print("[4/5] 红纸通知")
    save(make_notice("normal", 400), "notice_normal.png")
    save(make_notice("fake", 401), "notice_fake_blackstamp.png")

    print("[5/5] 门牌号")
    for floor in range(1, 8):
        for unit in range(1, 5):
            number = f"{floor}0{unit}"
            variant = "sealed" if number == "404" else "normal"
            save(make_doorplate(number, variant, 500 + floor * 10 + unit), f"doorplate_{number}.png")
    print(f"完成，共 {len(list(OUT.glob('*.png')))} 张贴图")


if __name__ == "__main__":
    main()

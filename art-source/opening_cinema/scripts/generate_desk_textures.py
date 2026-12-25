"""
Generate 1999 photorealistic high-resolution textures for Act 4 (True-3D First-Person Darkroom Tape Desk).
Matches `src/scene/tapeDeskScene.ts` layout, color coding, and Chinese typography 1:1 while elevating
surface grain, fiber, scuffs, and print ink detail to 1080p 35mm cinema quality.

Run with: E:\python3.11\Scripts\python.exe d:\scare_game\art-source\opening_cinema\scripts\generate_desk_textures.py
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

REPO_ROOT = Path(r"d:\scare_game")
OUT_DIR = REPO_ROOT / "art-source" / "opening_cinema" / "textures" / "desk"

FONT_CJK_BOLD = Path(r"C:\Windows\Fonts\msyhbd.ttc")
FONT_CJK_HEI = Path(r"C:\Windows\Fonts\simhei.ttf")
FONT_MONO_BOLD = Path(r"C:\Windows\Fonts\consolab.ttf")


TAPE_ITEMS = [
    {
        "floor": 0,
        "code": "00 · 序章",
        "labelTitle": "老周 11.24 失联实录",
        "archiveStamp": "1999-11-24 00:05",
        "accentHex": "#c84b42",
        "dustyCrimson": True,
    },
    {
        "floor": 1,
        "code": "01 · 1F",
        "labelTitle": "一字筒子主长廊",
        "archiveStamp": "1999-11-27 00:05",
        "accentHex": "#c9a66b",
        "dustyCrimson": False,
    },
    {
        "floor": 2,
        "code": "02 · 2F",
        "labelTitle": "错落多环老筒子",
        "archiveStamp": "1999-11-27 00:48",
        "accentHex": "#b49464",
        "dustyCrimson": False,
    },
    {
        "floor": 3,
        "code": "03 · 3F",
        "labelTitle": "四合天井围廊",
        "archiveStamp": "1999-11-27 01:32",
        "accentHex": "#7d988d",
        "dustyCrimson": False,
    },
    {
        "floor": 4,
        "code": "04 · 4F",
        "labelTitle": "双环套S形迷宫",
        "archiveStamp": "1999-11-27 02:19",
        "accentHex": "#b77f59",
        "dustyCrimson": False,
    },
    {
        "floor": 5,
        "code": "05 · 5F",
        "labelTitle": "中轴灵堂双翼廊",
        "archiveStamp": "1999-11-27 03:11",
        "accentHex": "#b85c52",
        "dustyCrimson": False,
    },
    {
        "floor": 6,
        "code": "06 · 6F",
        "labelTitle": "8字双环·404室",
        "archiveStamp": "1999-11-27 04:04",
        "accentHex": "#9d3e37",
        "dustyCrimson": False,
    },
    {
        "floor": 7,
        "code": "07 · 7F",
        "labelTitle": "露天屋面与总表",
        "archiveStamp": "1999-11-27 05:12",
        "accentHex": "#6c8599",
        "dustyCrimson": False,
    },
]


def load_font(path: Path, size: int) -> ImageFont.FreeTypeFont:
    if path.exists():
        return ImageFont.truetype(str(path), size=size)
    if FONT_CJK_HEI.exists():
        return ImageFont.truetype(str(FONT_CJK_HEI), size=size)
    return ImageFont.load_default()


def hex_to_rgb(hex_str: str) -> Tuple[int, int, int]:
    h = hex_str.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def generate_wood_desk_maps() -> None:
    """1024x1024 realistic 1999 dark worn mahogany desk albedo + roughness + bump."""
    size = 1024
    rng = np.random.default_rng(4041999)
    y_grid, x_grid = np.mgrid[0:size, 0:size].astype(np.float32)

    plank_count = 7
    plank_h = size / plank_count

    albedo = np.zeros((size, size, 3), dtype=np.float32)
    bump = np.full((size, size), 0.5, dtype=np.float32)
    rough = np.full((size, size), 0.80, dtype=np.float32)

    for p in range(plank_count):
        y0 = int(round(p * plank_h))
        y1 = int(round((p + 1) * plank_h)) if p < plank_count - 1 else size
        h_slice = y1 - y0
        shift = float(rng.uniform(-9.0, 9.0))
        base_r = 58.0 + shift
        base_g = 38.0 + shift * 0.72
        base_b = 24.0 + shift * 0.52

        yy = y_grid[y0:y1, :] - y0
        xx = x_grid[y0:y1, :]
        phase = float(rng.uniform(0.0, 6.28))
        freq_y = float(rng.uniform(0.11, 0.18))
        warp = (
            6.5 * np.sin(xx * 0.008 + phase)
            + 3.0 * np.cos(xx * 0.023 - phase * 0.7)
            + 1.6 * np.sin(xx * 0.055 + yy * 0.03)
        )
        grain = np.sin((yy + warp) * freq_y) * 0.5 + 0.5
        fine = np.sin((yy * 2.7 + warp * 1.4) * freq_y * 2.1) * 0.5 + 0.5
        wood_val = 0.68 * grain + 0.32 * fine

        albedo[y0:y1, :, 0] = base_r + (wood_val - 0.5) * 26.0
        albedo[y0:y1, :, 1] = base_g + (wood_val - 0.5) * 18.0
        albedo[y0:y1, :, 2] = base_b + (wood_val - 0.5) * 11.0

        bump[y0:y1, :] = 0.48 + (wood_val - 0.5) * 0.24
        rough[y0:y1, :] = 0.76 + (1.0 - wood_val) * 0.14

        # Plank seam groove
        seam_h = min(4, h_slice)
        albedo[y0 : y0 + seam_h, :, :] *= 0.24
        bump[y0 : y0 + seam_h, :] = 0.08
        rough[y0 : y0 + seam_h, :] = 0.96

    # Fine surface grain noise
    noise = rng.normal(0.0, 4.2, (size, size, 1)).astype(np.float32)
    albedo = np.clip(albedo + noise, 0, 255)

    # Edge wear + peripheral darkroom grime vignette
    cx = (x_grid / size - 0.46) * 1.9
    cy = (y_grid / size - 0.52) * 1.9
    dist = np.sqrt(cx * cx + cy * cy)
    vig = np.clip(1.0 - np.clip(dist - 0.35, 0.0, 1.5) * 0.42, 0.36, 1.0)
    albedo *= vig[:, :, None]

    # Subtle dust & elbow-rub gloss near front-center
    center_wear = np.exp(-(((x_grid / size - 0.48) / 0.28) ** 2 + ((y_grid / size - 0.65) / 0.22) ** 2))
    rough = np.clip(rough - center_wear * 0.14 + (1.0 - vig) * 0.14, 0.48, 0.97)

    img_albedo = Image.fromarray(albedo.astype(np.uint8), mode="RGB")
    img_bump = Image.fromarray((np.clip(bump, 0, 1) * 255).astype(np.uint8), mode="L")
    img_rough = Image.fromarray((np.clip(rough, 0, 1) * 255).astype(np.uint8), mode="L")

    draw_a = ImageDraw.Draw(img_albedo, "RGBA")
    draw_b = ImageDraw.Draw(img_bump)
    draw_r = ImageDraw.Draw(img_rough)

    # Subtle aged desk scratches
    for _ in range(70):
        x1 = float(rng.uniform(30, size - 30))
        y1 = float(rng.uniform(30, size - 30))
        length = float(rng.uniform(22, 115))
        ang = float(rng.uniform(-0.35, 0.35))
        x2 = x1 + math.cos(ang) * length
        y2 = y1 + math.sin(ang) * length
        alpha = int(rng.integers(18, 42))
        draw_a.line([(x1, y1), (x2, y2)], fill=(128, 92, 58, alpha), width=2)
        draw_b.line([(x1, y1), (x2, y2)], fill=72, width=2)
        draw_r.line([(x1, y1), (x2, y2)], fill=235, width=2)

    # Signature 1999 enamel mug ring stain at right-back matching tapeDeskScene.ts (0.81, 0.28)
    mx, my, mr = int(size * 0.81), int(size * 0.28), 40
    draw_a.ellipse([mx - mr, my - mr, mx + mr, my + mr], outline=(18, 10, 5, 115), width=7)
    draw_a.ellipse([mx - mr + 3, my - mr + 3, mx + mr - 3, my + mr - 3], outline=(28, 17, 10, 65), width=3)
    draw_r.ellipse([mx - mr, my - mr, mx + mr, my + mr], outline=135, width=8)

    img_albedo.save(OUT_DIR / "wood_desk_albedo.png")
    img_rough.save(OUT_DIR / "wood_desk_rough.png")
    img_bump.save(OUT_DIR / "wood_desk_bump.png")


def generate_vcr_front() -> None:
    w, h = 1024, 256
    img = Image.new("RGB", (w, h), (22, 24, 28))
    arr = np.array(img, dtype=np.float32)
    y_grad = np.linspace(1.22, 0.62, h, dtype=np.float32)[:, None, None]
    rng = np.random.default_rng(199901)
    # Brushed horizontal metal grain
    brush = rng.normal(0.0, 2.8, (h, 1, 1)).astype(np.float32) + rng.normal(0.0, 1.2, (h, w, 1)).astype(np.float32)
    arr = np.clip(arr * y_grad + brush, 0, 255)
    img = Image.fromarray(arr.astype(np.uint8), mode="RGB")
    draw = ImageDraw.Draw(img)

    # Top trim chrome groove
    draw.rectangle([0, 18, w, 22], fill=(64, 69, 78))
    draw.rectangle([0, 22, w, 26], fill=(8, 9, 11))

    f_title = load_font(FONT_MONO_BOLD, 28)
    f_sub = load_font(FONT_MONO_BOLD, 19)
    f_slot = load_font(FONT_MONO_BOLD, 21)
    f_vfd = load_font(FONT_MONO_BOLD, 38)
    f_btn = load_font(FONT_MONO_BOLD, 15)

    draw.text((34, 38), "VHS HQ · HI-FI", fill=(212, 218, 226), font=f_title)
    draw.text((34, 206), "NV-404A  1999 ARCHIVE DECK", fill=(142, 150, 160), font=f_sub)

    # Cassette slot door graphic
    draw.rectangle([184, 65, 612, 155], fill=(7, 8, 10), outline=(74, 80, 90), width=4)
    draw.text((294, 98), "VIDEO CASSETTE", fill=(166, 174, 184), font=f_slot)

    # Right VFD display window
    draw.rectangle([672, 56, 980, 144], fill=(5, 17, 11), outline=(52, 64, 58), width=3)
    draw.text((692, 82), "CH-04 00:05", fill=(92, 246, 174), font=f_vfd)

    # Buttons
    for idx, lbl in enumerate(["EJECT", "REW", "PLAY", "STOP"]):
        bx = 672 + idx * 78
        draw.rectangle([bx, 168, bx + 70, 208], fill=(35, 39, 46), outline=(82, 89, 102), width=2)
        draw.text((bx + 10, 180), lbl, fill=(198, 206, 216), font=f_btn)

    img.save(OUT_DIR / "vcr_front_fascia.png")


def generate_crt_standby() -> None:
    w, h = 512, 384
    rng = np.random.default_rng(991127)
    base = np.zeros((h, w, 3), dtype=np.float32)
    noise = rng.uniform(0.0, 1.0, (h, w))
    base[:, :, 0] = 16 + noise * 34
    base[:, :, 1] = 24 + noise * 40
    base[:, :, 2] = 30 + noise * 44

    # CRT scanlines
    base[1::2, :, :] *= 0.68

    # Subtle radial vignette
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx = (xx / w - 0.5) * 2.0
    ny = (yy / h - 0.5) * 2.0
    r2 = nx * nx + ny * ny
    vig = np.clip(1.0 - r2 * 0.42, 0.22, 1.0)
    base *= vig[:, :, None]

    img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), mode="RGB")
    draw = ImageDraw.Draw(img)
    f_osd = load_font(FONT_MONO_BOLD, 34)
    f_small = load_font(FONT_MONO_BOLD, 28)
    draw.text((28, 28), "VIDEO-1  SP", fill=(176, 232, 202), font=f_osd)
    draw.text((28, 326), "WAIT TAPE...", fill=(184, 224, 204), font=f_small)
    img = img.filter(ImageFilter.GaussianBlur(radius=0.6))
    img.save(OUT_DIR / "crt_standby_screen.png")


def generate_cleared_tray_plate() -> None:
    w, h = 512, 160
    img = Image.new("RGB", (w, h), (20, 34, 26))
    draw = ImageDraw.Draw(img)
    draw.rectangle([8, 8, w - 8, h - 8], outline=(212, 174, 106), width=7)
    f_cn = load_font(FONT_CJK_BOLD, 48)
    f_en = load_font(FONT_MONO_BOLD, 23)
    draw.text((w // 2, 56), "已通关 · 封存托盘", fill=(250, 240, 210), font=f_cn, anchor="mm")
    draw.text((w // 2, 118), "CLEARED ARCHIVE", fill=(180, 198, 178), font=f_en, anchor="mm")
    img.save(OUT_DIR / "cleared_tray_plate.png")


def generate_kraft_base(w: int, h: int, seed: int, tint: Tuple[float, float, float] = (1.0, 1.0, 1.0)) -> Image.Image:
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    t = (xx / w) * 0.55 + (yy / h) * 0.45
    r = (194.0 - t * 48.0) * tint[0]
    g = (158.0 - t * 46.0) * tint[1]
    b = (110.0 - t * 42.0) * tint[2]
    grain = rng.normal(0.0, 7.5, (h, w))
    # Subtle kraft fiber streaks
    fibers = rng.normal(0.0, 4.0, (h, 1))
    arr = np.stack([r + grain + fibers, g + grain * 0.85 + fibers, b + grain * 0.7 + fibers], axis=-1)
    # Worn edge darkening
    ex = np.minimum(xx / w, 1.0 - xx / w)
    ey = np.minimum(yy / h, 1.0 - yy / h)
    edge = np.clip(np.minimum(ex, ey) * 14.0, 0.72, 1.0)
    arr *= edge[:, :, None]
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB")


def generate_tape_textures() -> None:
    for item in TAPE_ITEMS:
        floor = item["floor"]
        code = item["code"]
        title = item["labelTitle"]
        stamp = item["archiveStamp"]
        accent = hex_to_rgb(item["accentHex"])
        is_crimson = item["dustyCrimson"]

        # 1. Kraft Sleeve Top (1024x640, 2x res of tapeDeskScene.ts 512x320)
        w, h = 1024, 640
        tint = (0.94, 0.88, 0.84) if is_crimson else (1.0, 1.0, 1.0)
        img = generate_kraft_base(w, h, seed=floor * 7919 + 31337, tint=tint)
        draw = ImageDraw.Draw(img, "RGBA")

        # Outer border
        draw.rectangle([28, 28, w - 28, h - 28], outline=(38, 22, 10, 195), width=10)

        # Top colored archive band
        band_alpha = 148 if is_crimson else 108
        draw.rectangle([40, 40, w - 40, 132], fill=(accent[0], accent[1], accent[2], band_alpha))

        f_hdr = load_font(FONT_CJK_BOLD, 44)
        f_code = load_font(FONT_CJK_BOLD if floor == 0 else FONT_MONO_BOLD, 128 if floor == 0 else 142)
        f_title = load_font(FONT_CJK_BOLD, 78 if len(title) > 8 else 88)
        f_foot = load_font(FONT_MONO_BOLD, 38)

        draw.text((62, 62), "城南供电所 · 幸福里四号楼", fill=(27, 17, 8, 245), font=f_hdr)

        # High-contrast ivory archival paper label
        paper_bg = (242, 232, 206, 255) if is_crimson else (247, 239, 216, 255)
        draw.rectangle([48, 152, w - 48, 544], fill=paper_bg, outline=(43, 30, 18, 255), width=7)

        # Left color bar
        draw.rectangle([52, 156, 92 if is_crimson else 88, 540], fill=(accent[0], accent[1], accent[2], 255))

        # Horizontal divider
        draw.line([(114, 356), (948, 356)], fill=(52, 68, 88, 95), width=4)

        # Extra-large bold code & title
        code_col = (140, 26, 20, 255) if is_crimson else (12, 9, 7, 255)
        draw.text((118, 186), code, fill=code_col, font=f_code)
        draw.text((118, 400), title, fill=(23, 16, 10, 255), font=f_title)

        draw.text((60, 566), f"{stamp}   VHS E-180", fill=(36, 23, 12, 245), font=f_foot)

        # Dusty crimson archive tag / weathered grime on 00 · 序章
        if is_crimson:
            rng = np.random.default_rng(1124)
            # Crimson archival warning tab at upper right corner
            draw.rectangle([690, 48, 968, 124], fill=(168, 34, 28, 235), outline=(66, 12, 10, 255), width=4)
            f_tag = load_font(FONT_CJK_BOLD, 38)
            draw.text((829, 86), "失联留档", fill=(252, 240, 224, 255), font=f_tag, anchor="mm")

            # Subtle dust speckles and aged ash smudge near corners
            for _ in range(180):
                dx = int(rng.integers(24, w - 24))
                dy = int(rng.integers(24, h - 24))
                dr = int(rng.integers(2, 9))
                a = int(rng.integers(14, 48))
                col = (48, 36, 28, a) if rng.random() > 0.35 else (218, 206, 184, a)
                draw.ellipse([dx - dr, dy - dr, dx + dr, dy + dr], fill=col)

            # Diagonal faded red seal border cleanly at upper-right beside "00 · 序章" (zero text overlap!)
            draw.rectangle([710, 212, 948, 274], outline=(182, 38, 32, 205), width=4)
            f_sm = load_font(FONT_CJK_BOLD, 30)
            draw.text((829, 243), "优先调阅 · 6F", fill=(182, 38, 32, 225), font=f_sm, anchor="mm")

        img.save(OUT_DIR / f"sleeve_{floor:02d}.png")

        # 2. Cassette Top Sticker Label (1024x384)
        cw, ch = 1024, 384
        cimg = Image.new("RGB", (cw, ch), (244, 235, 212) if is_crimson else (248, 240, 218))
        cdraw = ImageDraw.Draw(cimg, "RGBA")
        cdraw.rectangle([0, 0, 52, ch], fill=(accent[0], accent[1], accent[2], 255))
        cdraw.line([(76, 204), (988, 204)], fill=(54, 72, 96, 95), width=5)
        f_ccode = load_font(FONT_CJK_BOLD if floor == 0 else FONT_MONO_BOLD, 126 if floor == 0 else 138)
        f_ctitle = load_font(FONT_CJK_BOLD, 76 if len(title) > 8 else 86)
        cdraw.text((84, 32), code, fill=code_col, font=f_ccode)
        cdraw.text((84, 248), title, fill=(23, 16, 10, 255), font=f_ctitle)
        cimg.save(OUT_DIR / f"cassette_label_{floor:02d}.png")


def generate_archive_box_textures() -> None:
    """Heavy corrugated kraft archive box carried by Chen Mo in Act 4."""
    w, h = 1024, 768
    img = generate_kraft_base(w, h, seed=19991127, tint=(0.82, 0.77, 0.72))
    draw = ImageDraw.Draw(img, "RGBA")

    # Corrugated subtle horizontal ribs
    for y in range(0, h, 8):
        draw.line([(0, y), (w, y)], fill=(60, 40, 20, 20), width=2)

    # Center brown packing tape seam
    draw.rectangle([0, h // 2 - 44, w, h // 2 + 44], fill=(138, 102, 58, 175))
    draw.line([(0, h // 2), (w, h // 2)], fill=(45, 28, 14, 150), width=4)

    # Archival stencil frame
    draw.rectangle([74, 64, w - 74, h - 64], outline=(32, 22, 16, 195), width=8)

    f_big = load_font(FONT_CJK_BOLD, 62)
    f_mid = load_font(FONT_CJK_BOLD, 44)
    f_mono = load_font(FONT_MONO_BOLD, 42)

    draw.text((w // 2, 160), "幸福里四号楼 · 夜间影像封存", fill=(24, 18, 14, 235), font=f_big, anchor="mm")
    draw.text((w // 2, 256), "VHS ARCHIVE   00 — 07", fill=(32, 22, 16, 225), font=f_mono, anchor="mm")
    draw.text((130, 520), "城南供电所 · 夜班移交箱", fill=(34, 24, 16, 220), font=f_mid, anchor="lm")
    draw.text((130, 608), "1999-11-27   00:05", fill=(42, 28, 18, 210), font=f_mono, anchor="lm")

    # Red official archival stamp cleanly separated on the right
    draw.rectangle([684, 514, 916, 616], outline=(176, 34, 28, 215), width=7)
    draw.text((800, 565), "绝密留档", fill=(176, 34, 28, 220), font=f_mid, anchor="mm")

    img.save(OUT_DIR / "archive_box_top.png")

    # Side panel texture (front face facing camera/player when carried)
    sw, sh = 1024, 512
    simg = generate_kraft_base(sw, sh, seed=19991128, tint=(0.76, 0.72, 0.67))
    sdraw = ImageDraw.Draw(simg, "RGBA")
    for y in range(0, sh, 8):
        sdraw.line([(0, y), (sw, y)], fill=(52, 34, 18, 22), width=2)
    # Cutout hand-grip hole graphic hint + stencil
    sdraw.rounded_rectangle([392, 76, 632, 148], radius=24, fill=(24, 16, 10, 240), outline=(58, 38, 20, 220), width=5)
    sdraw.text((sw // 2, 252), "幸福里四号楼 · 00–07", fill=(26, 19, 14, 235), font=f_big, anchor="mm")
    sdraw.text((sw // 2, 348), "城南供电所档案室 · 严禁拆封", fill=(142, 28, 24, 225), font=f_mid, anchor="mm")
    simg.save(OUT_DIR / "archive_box_side.png")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    generate_wood_desk_maps()
    generate_vcr_front()
    generate_crt_standby()
    generate_cleared_tray_plate()
    generate_tape_textures()
    generate_archive_box_textures()
    print(f"[generate_desk_textures] Generated all Act 4 textures in {OUT_DIR}")


if __name__ == "__main__":
    main()

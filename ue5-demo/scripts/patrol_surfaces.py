"""Bake repeatable building materials and neighbourhood print from scratch for the patrol maps."""
from io import BytesIO
from pathlib import Path
from calendar import Calendar
import math

import numpy as np
from PIL import Image, ImageDraw
from ui_press import font

OUT = Path(__file__).resolve().parents[1] / "RawAssets" / "PatrolNight"
INK, RED, PAPER = "#253331", "#8d3025", "#d7caa9"


def bake(name, surface):
    data = BytesIO()
    surface.save(data, "PNG")
    file = OUT / (name + ".png")
    if not file.exists() or file.read_bytes() != data.getvalue():
        file.write_bytes(data.getvalue())


def field(random, size, nx, ny):
    """Periodic value noise with independent scale along pipe runs and plaster grain."""
    grid = random.standard_normal((ny, nx)).astype(np.float32)
    def axis(count):
        x = np.arange(size) * (count / size)
        f = (x % 1).astype(np.float32)
        i = x.astype(int)
        return i, (i+1) % count, f*f*(3-2*f)
    i, j, w = axis(nx)
    row = grid[:, i]*(1-w) + grid[:, j]*w
    i, j, w = axis(ny)
    return row[i]*(1-w[:, None]) + row[j]*w[:, None]


def surfaces():
    rng = np.random.default_rng(1127)
    n = 1024
    def noise(x, y=None):
        return field(rng, n, x, y or x)
    def material(name, base, value):
        rgb = value[:, :, None] + np.float32(base)
        bake(name, Image.fromarray(np.clip(rgb, 0, 255).astype('uint8')))
    grit = rng.normal(0, 4.5, (n, n))
    damp = noise(4) + .5*noise(9) + .3*noise(19) + .23*noise(47, 10) + .10*noise(170)
    leach = np.maximum(0, damp-1.1)
    scour = noise(18, 7)*3 + noise(90, 11)*2 + noise(140)*2 + grit
    material("Lime", (178, 175, 158), scour - 6*damp - 13*leach)
    material("Seep", (161, 158, 142), scour + noise(7)*8 - 9*damp - 25*leach)
    material("Paint", (84, 110, 98), scour + noise(12)*4 - 5*noise(76, 4) - 9*leach)
    # Worn green-grey cement, fine stone chips. Avoid isolated pure black speckles at 75% scale.
    chips = noise(234) + noise(390)*.68 + noise(98)*.34
    stone = np.sign(chips) * np.clip((abs(chips)-.64)*2.8, 0, 1)
    material("Chip", (111, 113, 103), 26*stone + grit + 6*noise(17) + 5*noise(5))
    material("Granite", (115, 111, 99), 36*stone + grit*2 + 9*noise(29) + 7*noise(6))


def water_wave_normal():
    """Bake seamless periodic DirectX (-Y green) standing-water capillary ripple normal map (256x256)."""
    rng = np.random.default_rng(19991127)
    n = 256
    h = (
        field(rng, n, 4, 4) * 0.55
        + field(rng, n, 9, 9) * 0.30
        + field(rng, n, 17, 17) * 0.14
        + field(rng, n, 29, 29) * 0.06
    )
    # Periodic central differences -> smooth, tileable normals with zero seams
    dhdx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 3.8
    dhdy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 3.8
    nx = -dhdx
    ny = dhdy  # DirectX -Y green convention
    nz = np.ones_like(h, dtype=np.float32)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    rgb = np.stack([
        (nx * inv_len * 0.5 + 0.5) * 255.0,
        (ny * inv_len * 0.5 + 0.5) * 255.0,
        (nz * inv_len * 0.5 + 0.5) * 255.0,
    ], axis=-1)
    bake("WaterWaveNormal", Image.fromarray(np.clip(rgb, 0, 255).astype("uint8")))


def exterior_backdrops():
    """Bake rich, moody 1999 Chinese rainy-night tenement courtyard & lightwell exterior panoramas."""
    # 1) Open courtyard rainy-night tenement panorama (1024x768)
    W, H = 1024, 768
    rng = np.random.default_rng(4041999)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    yn = yy / H
    xn = xx / W

    # Overcast rainy November 1999 night sky gradient (cold slate-teal zenith -> hazy urban mist horizon)
    sky = np.zeros((H, W, 3), dtype=np.float32)
    sky[:, :, 0] = 9.0 + 18.0 * (yn ** 1.35)
    sky[:, :, 1] = 16.0 + 28.0 * (yn ** 1.25)
    sky[:, :, 2] = 24.0 + 34.0 * (yn ** 1.15)
    # Cloud banks & sodium distant city glow near horizon
    cloud = field(rng, 256, 5, 3)
    cloud_full = np.asarray(Image.fromarray(np.clip((cloud * 0.25 + 0.5) * 255, 0, 255).astype("uint8")).resize((W, H), Image.BILINEAR), dtype=np.float32) / 255.0
    sky[:, :, 0] += (cloud_full - 0.5) * 10.0
    sky[:, :, 1] += (cloud_full - 0.5) * 14.0
    sky[:, :, 2] += (cloud_full - 0.5) * 16.0
    horizon_glow = np.exp(-((yn - 0.72) ** 2) / 0.032) * (0.55 + 0.45 * np.cos((xn - 0.62) * math.pi))
    sky[:, :, 0] += horizon_glow * 18.0
    sky[:, :, 1] += horizon_glow * 21.0
    sky[:, :, 2] += horizon_glow * 16.0

    img = Image.fromarray(np.clip(sky, 0, 255).astype("uint8"))
    d = ImageDraw.Draw(img, "RGBA")

    # Distant background tenement silhouettes (depth layer 1)
    d.rectangle((0, 290, 220, H), fill=(11, 17, 22, 255))
    d.rectangle((790, 260, W, H), fill=(10, 16, 21, 255))
    d.rectangle((480, 240, 795, H), fill=(12, 18, 23, 255))
    # Rooftop water tower & TV aerial silhouettes on distant blocks
    d.rectangle((865, 220, 922, 262), fill=(9, 14, 19, 255))
    d.line((840, 260, 840, 206), fill=(10, 15, 20, 255), width=2)
    d.line((828, 218, 852, 218), fill=(10, 15, 20, 255), width=2)
    d.line((132, 290, 132, 232), fill=(10, 15, 20, 255), width=2)
    d.line((118, 246, 146, 246), fill=(10, 15, 20, 255), width=2)

    # Primary opposite 6-story 1990s weathered residential block (板楼) across the rainy courtyard
    bx0, bx1, by0 = 135, 895, 196
    d.rectangle((bx0, by0, bx1, H), fill=(20, 27, 30, 255))
    # Roof parapet overhang + concrete eaves shadow
    d.rectangle((bx0 - 8, by0 - 12, bx1 + 8, by0 + 10), fill=(15, 21, 24, 255))
    d.rectangle((bx0, by0 + 10, bx1, by0 + 26), fill=(12, 17, 20, 255))
    # Rooftop stairwell bulkhead & water tank
    d.rectangle((445, by0 - 52, 565, by0 - 10), fill=(16, 22, 26, 255))
    d.rectangle((695, by0 - 38, 755, by0 - 10), fill=(14, 20, 24, 255))

    # Horizontal concrete floor slabs & recessed balconies (6 stories)
    lit_windows = {
        (1, 2): ((148, 114, 68), (94, 72, 44)),   # Dim warm tungsten bedroom behind curtain
        (2, 5): ((96, 128, 116), (62, 86, 80)),   # Cold green-white fluorescent kitchen
        (3, 1): ((126, 94, 56), (76, 56, 34)),    # Faint warm study lamp
        (4, 4): ((118, 52, 44), (68, 28, 24)),    # Eerie dim crimson corridor/altar light
        (0, 6): ((106, 92, 66), (64, 56, 40)),    # Faint upper warm window
    }
    cols = 8
    col_w = (bx1 - bx0 - 40) / cols
    for floor_i in range(6):
        fy = by0 + 36 + floor_i * 88
        # Structural concrete slab ledge
        d.rectangle((bx0, fy + 66, bx1, fy + 76), fill=(26, 34, 37, 255))
        d.rectangle((bx0, fy + 76, bx1, fy + 82), fill=(11, 16, 19, 255))
        for ci in range(cols):
            wx = int(bx0 + 26 + ci * col_w)
            ww = int(col_w - 22)
            wh = 50
            # Recessed window / balcony shadow niche
            d.rectangle((wx - 3, fy - 2, wx + ww + 3, fy + wh + 3), fill=(10, 14, 17, 255))
            if (floor_i, ci) in lit_windows:
                c_hi, c_lo = lit_windows[(floor_i, ci)]
                # Soft exterior glow halo on damp sill & reveal
                d.rectangle((wx - 8, fy - 6, wx + ww + 8, fy + wh + 10), fill=(c_lo[0], c_lo[1], c_lo[2], 38))
                d.rectangle((wx, fy, wx + ww, fy + wh), fill=(*c_hi, 235))
                # Curtain silhouette & steel casement mullions
                d.rectangle((wx, fy, wx + int(ww * 0.36), fy + wh), fill=(*c_lo, 220))
                d.line((wx + ww // 2, fy, wx + ww // 2, fy + wh), fill=(16, 22, 24, 255), width=2)
                d.line((wx, fy + int(wh * 0.34), wx + ww, fy + int(wh * 0.34)), fill=(16, 22, 24, 255), width=2)
            else:
                # Dark rain-reflective unlit glass pane catching faint night sky
                d.rectangle((wx, fy, wx + ww, fy + wh), fill=(14, 22, 28, 255))
                d.polygon([(wx + 2, fy + 2), (wx + ww - 2, fy + 2), (wx + ww // 2, fy + wh // 2), (wx + 2, fy + wh - 6)],
                          fill=(22, 34, 42, 95))
                d.line((wx + ww // 2, fy, wx + ww // 2, fy + wh), fill=(9, 13, 16, 255), width=2)
                d.line((wx, fy + int(wh * 0.35), wx + ww, fy + int(wh * 0.35)), fill=(9, 13, 16, 255), width=2)
            # Every 3rd bay has a 1990s open concrete balcony rail
            if ci in (1, 4, 6):
                d.rectangle((wx - 6, fy + 28, wx + ww + 6, fy + 66), fill=(23, 30, 33, 255))
                d.rectangle((wx - 6, fy + 26, wx + ww + 6, fy + 30), fill=(31, 40, 42, 255))

    # Vertical exterior rainwater drainpipes on opposite facade
    for px in (bx0 + 18, bx0 + 375, bx1 - 22):
        d.line((px, by0 + 8, px, H), fill=(10, 14, 17, 255), width=5)
        d.line((px + 2, by0 + 8, px + 2, H), fill=(29, 37, 40, 180), width=1)

    # Distant streetlamp post silhouette (smooth Gaussian misty sodium halo added in float buffer below)
    lx, ly = 788, 566
    d.line((lx, ly + 4, lx, H), fill=(8, 12, 15, 255), width=5)
    d.line((lx, ly + 4, lx - 20, ly - 4), fill=(9, 13, 16, 255), width=3)

    # Organic branching wet courtyard trees (branches + fine multi-scale foliage scatter, zero round blobs!)
    tree_rng = np.random.default_rng(7711)
    for base_x, lean, count in ((78, 18, 220), (948, -22, 200)):
        # Dark wet tree trunk & forked limbs
        d.line((base_x, H, base_x + lean, 560), fill=(6, 10, 13, 255), width=11)
        for bx_off, by_top, bw in ((-58, 520, 5), (62, 540, 5), (-22, 475, 4), (36, 495, 4)):
            d.line((base_x + lean // 2, 635, base_x + lean + bx_off, by_top), fill=(6, 10, 13, 245), width=bw)
        for _ in range(count):
            ox = base_x + lean + float(tree_rng.normal(0, 86))
            oy = 590 + float(tree_rng.normal(0, 74))
            if oy < 435:
                continue
            rx = float(tree_rng.uniform(5, 18))
            ry = float(tree_rng.uniform(4, 14))
            ang_jitter = int(tree_rng.integers(-6, 7))
            d.polygon(
                [(ox - rx, oy), (ox, oy - ry + ang_jitter * 0.3), (ox + rx, oy + ang_jitter * 0.2), (ox + rx * 0.2, oy + ry)],
                fill=(6, 10, 13, int(tree_rng.integers(190, 245))),
            )

    # Concrete utility pole + ceramic insulator crossarms + sagging overhead black power wires!
    pole_x = 248
    d.polygon([(pole_x - 4, 128), (pole_x + 4, 128), (pole_x + 9, H), (pole_x - 9, H)], fill=(8, 12, 16, 255))
    for cy_arm, aw in ((165, 42), (205, 36)):
        d.rectangle((pole_x - aw, cy_arm - 3, pole_x + aw, cy_arm + 3), fill=(9, 13, 17, 255))
    for wy0, wy1, sag in ((164, 198, 36), (170, 212, 44), (204, 245, 32)):
        pts_l = [(int(t * pole_x), int(wy0 + 22 * (1 - t) + sag * 4 * t * (1 - t))) for t in np.linspace(0, 1, 24)]
        pts_r = [(int(pole_x + t * (W - pole_x)), int(wy0 + (wy1 - wy0) * t + sag * 4 * t * (1 - t))) for t in np.linspace(0, 1, 32)]
        d.line(pts_l, fill=(7, 11, 14, 230), width=2)
        d.line(pts_r, fill=(7, 11, 14, 230), width=2)

    # Soft optical distance focus + continuous Gaussian streetlamp mist glow + fine wet patina
    from PIL import ImageFilter
    img = img.filter(ImageFilter.GaussianBlur(radius=1.15))
    arr = np.asarray(img, dtype=np.float32)
    tex_n = np.asarray(
        Image.fromarray(np.clip((field(rng, 256, 24, 16) * 0.25 + 0.5) * 255, 0, 255).astype("uint8")).resize((W, H), Image.BILINEAR),
        dtype=np.float32,
    ) / 255.0
    arr *= (0.86 + 0.28 * tex_n[:, :, None])
    # Smooth continuous misty sodium courtyard streetlamp glow (zero banding rings!)
    dist2 = (xx - (lx - 18.0)) ** 2 + (yy - (ly - 4.0)) ** 2
    lamp_halo = np.exp(-dist2 / (2.0 * 78.0 ** 2)) * 46.0 + np.exp(-dist2 / (2.0 * 14.0 ** 2)) * 125.0
    arr[:, :, 0] += lamp_halo * 1.05
    arr[:, :, 1] += lamp_halo * 0.84
    arr[:, :, 2] += lamp_halo * 0.50
    # Damp courtyard fog rising from lower courtyard + subtle film grain
    mist = np.clip((yn - 0.48) / 0.52, 0.0, 1.0) ** 1.55
    arr = arr * (1.0 - mist[:, :, None] * 0.36) + np.float32([17.0, 26.0, 33.0]) * (mist[:, :, None] * 0.36)
    arr += rng.normal(0.0, 1.4, (H, W, 1)).astype(np.float32)
    # Subtle fine distant diagonal rain streaks
    rain_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    rd = ImageDraw.Draw(rain_layer)
    for _ in range(280):
        rx = int(rng.integers(0, W))
        ry = int(rng.integers(0, H))
        rlen = int(rng.integers(14, 38))
        alpha = int(rng.integers(14, 32))
        rd.line((rx, ry, rx - 3, ry + rlen), fill=(128, 162, 186, alpha), width=1)
    comp = Image.alpha_composite(Image.fromarray(np.clip(arr, 0, 255).astype("uint8")).convert("RGBA"), rain_layer).convert("RGB")
    bake("CourtyardNight", comp)

    # 2) Narrow 3.2m interior lightwell rainy-night opposite wall (768x768)
    LW = 768
    rng2 = np.random.default_rng(4042000)
    ly_g, lx_g = np.mgrid[0:LW, 0:LW].astype(np.float32)
    l_yn = ly_g / LW
    # Steep damp opposite concrete-brick wall with narrow overcast night sky at very top
    base = np.zeros((LW, LW, 3), dtype=np.float32)
    base[:, :, 0] = 24.0 - 9.0 * l_yn
    base[:, :, 1] = 31.0 - 11.0 * l_yn
    base[:, :, 2] = 33.0 - 10.0 * l_yn
    streaks = np.asarray(
        Image.fromarray(np.clip((field(rng2, 256, 34, 6) * 0.28 + 0.5) * 255, 0, 255).astype("uint8")).resize((LW, LW), Image.BILINEAR),
        dtype=np.float32,
    ) / 255.0
    grime = np.asarray(
        Image.fromarray(np.clip((field(rng2, 256, 10, 10) * 0.28 + 0.5) * 255, 0, 255).astype("uint8")).resize((LW, LW), Image.BILINEAR),
        dtype=np.float32,
    ) / 255.0
    base *= (0.72 + 0.34 * streaks[:, :, None] + 0.18 * grime[:, :, None])
    lw_img = Image.fromarray(np.clip(base, 0, 255).astype("uint8"))
    ld = ImageDraw.Draw(lw_img, "RGBA")
    # Narrow overcast rainy sky visible at top of lightwell shaft
    ld.rectangle((0, 0, LW, 94), fill=(13, 22, 31, 255))
    ld.rectangle((0, 90, LW, 106), fill=(11, 15, 18, 255))
    # Horizontal concrete floor bands + damp shadow underneath
    for band_y in (285, 535):
        ld.rectangle((0, band_y, LW, band_y + 16), fill=(26, 34, 36, 255))
        ld.rectangle((0, band_y + 16, LW, band_y + 28), fill=(9, 13, 15, 210))
    # Two vertical rusted cast-iron drainage pipes running down lightwell wall
    for px in (118, 642):
        ld.rectangle((px - 10, 94, px + 10, LW), fill=(11, 15, 18, 255))
        ld.rectangle((px - 3, 94, px + 2, LW), fill=(26, 36, 40, 200))
        for cy_cl in range(160, LW, 140):
            ld.rectangle((px - 15, cy_cl, px + 15, cy_cl + 8), fill=(16, 20, 22, 255))
    # Opposite neighbor barred frosted windows (left faintly lit teal kitchen, right dark unlit)
    for wx, wy, is_lit in ((208, 156, False), (424, 156, False), (208, 354, True), (424, 354, False)):
        ww, wh = 136, 132
        ld.rectangle((wx - 6, wy - 6, wx + ww + 6, wy + wh + 6), fill=(9, 13, 16, 255))
        if is_lit:
            ld.rectangle((wx - 12, wy - 10, wx + ww + 12, wy + wh + 14), fill=(52, 76, 74, 42))
            ld.rectangle((wx, wy, wx + ww, wy + wh), fill=(64, 92, 90, 225))
        else:
            ld.rectangle((wx, wy, wx + ww, wy + wh), fill=(12, 19, 24, 255))
        # Steel mullions + vertical burglar bars
        for gx in range(wx + 18, wx + ww, 20):
            ld.line((gx, wy, gx, wy + wh), fill=(8, 12, 14, 255), width=2)
        ld.line((wx, wy + 44, wx + ww, wy + 44), fill=(9, 13, 15, 255), width=3)
    # Soft rain streaks falling down lightwell
    for _ in range(160):
        rx = int(rng2.integers(0, LW))
        ry = int(rng2.integers(0, LW))
        rlen = int(rng2.integers(18, 44))
        ld.line((rx, ry, rx - 2, ry + rlen), fill=(120, 156, 180, int(rng2.integers(14, 30))), width=1)
    bake("LightwellNight", lw_img)


def letterpress(name, background, lines, draw_extra=None):
    sheet = Image.new("RGB", (512, 736), background)
    d = ImageDraw.Draw(sheet)
    if draw_extra:
        draw_extra(d)
    for y, s, px, colour, role in lines:
        f = font(role, px, 650)
        assert d.textlength(s, font=f) < 492, s
        d.text((256, y), s, fill=colour, font=f, anchor="mm")
    rng = np.random.default_rng(44)
    stock = np.asarray(sheet, dtype=np.float32)
    stock += rng.normal(0, 5, (736, 512, 1))
    stock[368:370] *= .88
    stock[370:372] *= 1.07
    stock[:, 254:256] *= .92
    bake(name, Image.fromarray(stock.clip(0, 255).astype("uint8")))


def paper():
    def month(d):
        d.rectangle((0, 0, 512, 107), fill=RED)
        for row, week in enumerate(["日一二三四五六"] + Calendar(6).monthdayscalendar(1999, 11)):
            for col, day in enumerate(week):
                if day:
                    d.text((56+col*67, 308+row*64), str(day), font=font("print" if not row else "type", 38),
                           fill=RED if col in (0, 6) else INK, anchor="mm")
        d.line((26, 339, 486, 339), fill=RED, width=3)
    letterpress("Month", PAPER, [
        (54, "幸 福 里 供 销 社", 49, PAPER, "print"), (190, "1999   11", 86, RED, "type"),
        (682, "为  居  民  服  务", 32, RED, "print")], month)
    def notice(d):
        for y in (122, 129):
            d.line((34, y, 478, y), fill=RED, width=3)
        for x in (21, 25):
            d.ellipse((329+x, 545+x, 466-x+40, 682-x+40), outline=RED, width=3)
        d.text((416, 633), "★", fill=RED, font=font("text", 53), anchor="mm")
    letterpress("Office", PAPER, [
        (78, "市 北 供 电 所", 57, RED, "print"), (197, "迁  户  通  知", 49, INK, "print"),
        (292, "幸福里四号楼各住户", 34, INK, "print"), (357, "办理迁户请携带用电证", 34, INK, "print"),
        (422, "及末次电费收据。原户", 34, INK, "print"), (487, "存根由本所统一保管。", 34, INK, "print"),
        (625, "一九九九年十一月", 32, INK, "print")], notice)
    def border(d):
        d.rectangle((15, 15, 497, 721), outline=INK, width=6)
        d.rectangle((26, 26, 486, 710), outline=INK, width=2)
        for y in (169, 190, 614):
            d.line((48, y, 464, y), fill=INK, width=4)
    letterpress("Mill", "#c8b98a", [
        (101, "鲜 磨 豆 腐", 81, RED, "print"), (261, "水 豆 腐    三角", 51, INK, "hand"),
        (362, "香    干    五角", 51, INK, "hand"), (463, "豆    浆    两角", 51, INK, "hand"),
        (558, "自 带 瓶 罐", 45, INK, "hand"), (658, "早五点半开门", 40, RED, "print")], border)
    letterpress("Tailor", "#cdbf9b", [
        (102, "来 料 加 工", 78, INK, "print"), (271, "裁 衣    锁 边", 53, INK, "hand"),
        (382, "改 裤    换 衬", 53, INK, "hand"), (501, "订 做 校 服", 57, RED, "hand"),
        (659, "取衣请带小票", 40, INK, "print")], border)
    def warn_border(d):
        d.rectangle((16, 16, 496, 720), outline=RED, width=7)
        d.rectangle((28, 28, 484, 708), outline=INK, width=2)
        d.rectangle((28, 28, 484, 152), fill=RED)
        d.line((48, 598, 464, 598), fill=RED, width=3)
    letterpress("Safety", "#d5c79f", [
        (90, "安 全 用 电", 74, PAPER, "print"),
        (242, "严禁私拉乱接", 58, RED, "print"),
        (344, "表箱封铅不得拆动", 38, INK, "print"),
        (424, "分闸拉断须核对示数", 36, INK, "print"),
        (504, "发现异常停电报所", 38, INK, "print"),
        (654, "市北供电所  宣", 36, RED, "print")], warn_border)
    def log_lines(d):
        d.rectangle((18, 18, 494, 718), outline=INK, width=4)
        for y in (148, 240, 332, 424, 516, 608):
            d.line((44, y, 468, y), fill=INK, width=2)
    letterpress("DutyLog", PAPER, [
        (84, "夜 班 抄 表 须 知", 52, RED, "print"),
        (194, "一、逐户核对底数", 36, INK, "print"),
        (286, "二、错单留联拒签", 36, INK, "print"),
        (378, "三、断电先查分闸", 36, INK, "print"),
        (470, "四、钥匙归位登记", 36, INK, "print"),
        (562, "五、天亮前交夹板", 36, INK, "print"),
        (662, "幸福里四号楼值班点", 32, RED, "print")], log_lines)


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True, parents=True)
    paper()
    surfaces()
    water_wave_normal()
    exterior_backdrops()

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
《幸福里 404》UE 5.9 · 全楷体 & 《千禧梦》电影级梦核 UI 视觉主题库（Pillow 贴图助手）
--------------------------------------------------------------------------------
设计语言：
  - 100% 全楷体中文字体体系：
      * 主楷体：华文楷体 (STKAITI.TTF) — 笔锋秀雅、自带古典衬线数字，用于标题、导航、正文、面板
      * 批注楷体：楷体_GB2312 (simkai.ttf) — 沉稳醇厚，用于老周手写批注、台账印记与档案正楷
      * 典雅细衬线数字：Palatino Linotype (pala.ttf / palab.ttf) — 仅用于纯数字/表盘读数/年代小标
  - 配色体系（《千禧梦》暖旧纸白 × 墨曜深玻璃 × 缄默暖金 × 旧朱砂印）：
      * 摒弃生硬黑块与老土大红框，改用柔和电影渐隐遮罩、极细渐隐金线、微光暖墨投影与做旧朱砂小印
      * 纸面卷宗自带细腻纤维噪点与温润做旧边晕，玻璃面板自带微弱顶缘反光与四隅细角标
"""
from __future__ import annotations

import hashlib
import io
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONT_DIR = Path("C:/Windows/Fonts")

# ---------------------------------------------------------------------------
# Palette — 《千禧梦》Millennium Dream: warm-paper ivory, obsidian silk, muted gold, vintage vermilion
# ---------------------------------------------------------------------------
INK = (13, 14, 13, 218)             # warm obsidian silk panel
INK_SOFT = (12, 13, 12, 176)        # airy translucent glass scrim
INK_DARK = (8, 9, 8, 224)           # deep recessed readout trough
INK_WARM = (18, 16, 13, 216)        # antique wood-smoked dark card
LINE = (224, 214, 192, 92)          # whisper-thin warm ivory hairline
LINE_SOFT = (224, 214, 192, 46)
LINE_GOLD = (222, 194, 132, 152)    # muted nostalgic antique gold hairline
LINE_GOLD_SOFT = (222, 194, 132, 74)
GOLD = (232, 206, 146, 250)         # soft nostalgic warm gold
GOLD_SOFT = (212, 190, 140, 226)
GOLD_PALE = (242, 226, 184, 240)
CREAM = (244, 238, 222, 252)        # warm paper ivory
BRIGHT = (252, 248, 236, 255)       # luminous warm moonlight white
MUTED = (186, 178, 162, 230)        # quiet warm mist grey
DIM = (146, 139, 126, 210)
RED = (188, 72, 58, 244)            # understated vintage seal vermilion
RED_BRIGHT = (224, 102, 86, 252)
RED_DEEP = (86, 30, 24, 224)
SEAL_BG = (146, 38, 30, 226)        # cinnabar vermilion stamp ink
SEAL_EDGE = (218, 104, 88, 192)
GREEN = (162, 206, 172, 244)        # muted celadon green
GREEN_DEEP = (20, 34, 26, 226)
BLUE = (158, 186, 210, 242)         # cold iron-window rainlight blue
PURPLE = (184, 164, 208, 240)       # pale opera dusk violet
PAPER = (232, 223, 200, 252)        # warm 1999 archival letter paper
PAPER_AGED = (222, 212, 186, 252)
PAPER_INK = (38, 32, 26, 250)
PAPER_MUTED = (108, 92, 74, 236)
SHADOW = (4, 3, 2, 158)             # warm ink drop shadow
SHADOW_DEEP = (3, 2, 1, 208)

_font_cache: dict = {}


def _resolve_font_path(candidates: tuple[str, ...]) -> str:
    for name in candidates:
        p = FONT_DIR / name
        if p.is_file():
            return str(p)
    return str(FONT_DIR / "STKAITI.TTF")


_KAITI_PRIMARY = _resolve_font_path(("STKAITI.TTF", "simkai.ttf"))
_KAITI_FORMAL = _resolve_font_path(("simkai.ttf", "STKAITI.TTF"))
_SERIF_NUMERAL = _resolve_font_path(("pala.ttf", "STKAITI.TTF", "georgia.ttf"))
_SERIF_NUMERAL_BOLD = _resolve_font_path(("palab.ttf", "STKAITI.TTF", "georgiab.ttf"))


def _load(path: str, size: int, weight=None):
    key = (path, max(8, int(size)), weight)
    f = _font_cache.get(key)
    if f is not None:
        return f
    f = ImageFont.truetype(path, max(8, int(size)))
    _font_cache[key] = f
    return f


def _font(kind: str, size: int, weight: int = 500):
    """Unified 100% Kaiti Chinese typography system.

    - serif / brush / sans -> STKaiti (elegant literary Kaiti with classical serif digits)
    - kai                  -> KaiTi / simkai (authentic 1999 handwritten/archival Kaiti)
    - mono                 -> STKaiti (zero tofu on mixed CJK+ASCII archival strings)
    - numeral              -> Palatino Linotype refined literary serif (for pure ASCII digits/stamps)
    """
    if kind == "kai":
        return _load(_KAITI_FORMAL, size)
    if kind == "numeral":
        return _load(_SERIF_NUMERAL_BOLD if weight >= 600 else _SERIF_NUMERAL, size)
    # serif, brush, sans, mono -> all unified onto pure Kaiti (STKaiti)
    return _load(_KAITI_PRIMARY, size)


def serif(size: int, weight: int = 500):
    return _font("serif", size, weight)


def brush(size: int):
    return _font("brush", size, 700)


def kai(size: int):
    return _font("kai", size)


def mono(size: int, bold: bool = False):
    return _font("mono", size, 700 if bold else 400)


def sans(size: int, bold: bool = False):
    return _font("sans", size, 700 if bold else 400)


def numeral(size: int, bold: bool = False):
    """Elegant thin literary serif for pure ASCII numerals/dates/timestamps (never tofu CJK)."""
    return _font("numeral", size, 700 if bold else 400)


def is_ascii_only(s: str) -> bool:
    return all(ord(ch) < 128 for ch in s)


def new(w: int, h: int):
    return Image.new("RGBA", (int(w), int(h)), (0, 0, 0, 0))


def save_if_changed(pil_img, path):
    buf = io.BytesIO()
    pil_img.save(buf, format="PNG")
    data = buf.getvalue()
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    if not p.is_file() or p.read_bytes() != data:
        p.write_bytes(data)


# ---------------------------------------------------------------------------
# Atmospheric Textures & Ornamental Helpers (Millennium Dream / AAA Horror)
# ---------------------------------------------------------------------------
def _det_noise_tile(tile_w: int, tile_h: int, seed_str: str, amp: int = 6) -> Image.Image:
    """Fast deterministic fine-grain RGBA overlay tile (zero random nondeterminism)."""
    seed = hashlib.md5(seed_str.encode("utf-8")).digest()
    s0 = int.from_bytes(seed[:4], "little")
    tile = Image.new("RGBA", (tile_w, tile_h), (0, 0, 0, 0))
    px = tile.load()
    x_state = s0 or 0x9E3779B9
    for y in range(tile_h):
        # subtle horizontal paper fiber bias
        row_bias = ((y * 2654435761) >> 24) & 3
        for x in range(tile_w):
            x_state ^= (x_state << 13) & 0xFFFFFFFF
            x_state ^= (x_state >> 17) & 0xFFFFFFFF
            x_state ^= (x_state << 5) & 0xFFFFFFFF
            v = ((x_state >> 24) & 0xFF)
            delta = int((v / 255.0 - 0.5) * 2.0 * amp) + (1 if row_bias == 0 and (x & 3) == 0 else 0)
            if delta > 0:
                px[x, y] = (248, 240, 220, min(28, delta * 3))
            elif delta < 0:
                px[x, y] = (24, 18, 12, min(28, (-delta) * 3))
    return tile


def apply_paper_grain(img: Image.Image, box: tuple[int, int, int, int], seed_str: str = "paper", amp: int = 6, aged_edge: bool = True) -> None:
    """Overlay delicate paper fiber grain and warm edge aging inside `box` (in-place)."""
    x0, y0, x1, y1 = [int(v) for v in box]
    bw, bh = max(1, x1 - x0), max(1, y1 - y0)
    tile = _det_noise_tile(96, 96, seed_str, amp=amp)
    layer = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
    for ty in range(0, bh, 96):
        for tx in range(0, bw, 96):
            layer.paste(tile, (tx, ty))
    if aged_edge:
        # Soft warm tea-stained edge darkening around the paper margin
        sw, sh = max(8, bw // 8), max(8, bh // 8)
        vig = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
        vp = vig.load()
        for yy in range(sh):
            ny = abs((yy + 0.5) / sh - 0.5) * 2.0
            for xx in range(sw):
                nx = abs((xx + 0.5) / sw - 0.5) * 2.0
                edge = max(nx, ny)
                if edge > 0.72:
                    t = min(1.0, (edge - 0.72) / 0.28)
                    vp[xx, yy] = (92, 68, 40, int(44 * (t ** 1.7)))
        layer = Image.alpha_composite(layer, vig.resize((bw, bh), Image.Resampling.BILINEAR))
    img.alpha_composite(layer, (x0, y0))


def panel(d, box, fill=INK, outline=LINE, radius: int = 2, width: int = 1):
    d.rounded_rectangle([int(v) for v in box], radius=radius, fill=fill, outline=outline, width=width)


def archival_panel(
    img: Image.Image,
    box,
    fill=INK,
    outline=LINE,
    inner_outline=LINE_GOLD_SOFT,
    radius: int = 2,
    corner_ticks: bool = True,
    top_sheen: bool = True,
    grain_seed: str = "",
):
    """Refined Millennium Dream obsidian-glass panel with recessed hairline & delicate corner ticks."""
    x0, y0, x1, y1 = [int(v) for v in box]
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([x0, y0, x1, y1], radius=radius, fill=fill, outline=outline, width=1)
    if top_sheen and (x1 - x0) > 24:
        # whisper-thin warm ivory top specular highlight
        sheen = Image.new("RGBA", (x1 - x0 - 4, 2), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sheen)
        sw = x1 - x0 - 4
        for xx in range(sw):
            t = 1.0 - abs((xx / max(1, sw - 1)) * 2.0 - 1.0)
            a = int(38 * (t ** 1.4))
            sd.point((xx, 0), fill=(246, 236, 210, a))
        img.alpha_composite(sheen, (x0 + 2, y0 + 1))
    if inner_outline is not None and (x1 - x0) > 30 and (y1 - y0) > 30:
        d.rounded_rectangle([x0 + 5, y0 + 5, x1 - 5, y1 - 5], radius=max(1, radius - 1), outline=inner_outline, width=1)
    if corner_ticks and (x1 - x0) > 40 and (y1 - y0) > 30:
        tc = (224, 198, 138, 162)
        L = 8
        for cx, cy, dx, dy in (
            (x0 + 1, y0 + 1, 1, 1),
            (x1 - 1, y0 + 1, -1, 1),
            (x0 + 1, y1 - 1, 1, -1),
            (x1 - 1, y1 - 1, -1, -1),
        ):
            d.line([(cx, cy), (cx + dx * L, cy)], fill=tc, width=1)
            d.line([(cx, cy), (cx, cy + dy * L)], fill=tc, width=1)
    if grain_seed:
        apply_paper_grain(img, (x0 + 2, y0 + 2, x1 - 2, y1 - 2), seed_str=grain_seed, amp=3, aged_edge=False)


def accent(d, x0: int, y0: int, y1: int, color=RED, w: int = 3):
    d.rectangle([int(x0), int(y0), int(x0) + int(w) - 1, int(y1)], fill=color)


def hairline(d, x0: int, x1: int, y: int, color=LINE_SOFT, width: int = 1):
    d.line([(int(x0), int(y)), (int(x1), int(y))], fill=color, width=width)


def gold_rule(
    img: Image.Image,
    x0: int,
    x1: int,
    y: int,
    color=(226, 200, 138, 168),
    fade: str = "both",
    diamond_x: int | None = None,
):
    """Feather-fading gold hairline rule (fade: 'both' | 'right' | 'left' | 'none')."""
    x0, x1, y = int(x0), int(x1), int(y)
    w = max(1, x1 - x0)
    r, g, b, a_max = color
    strip = Image.new("RGBA", (w, 5), (0, 0, 0, 0))
    px = strip.load()
    for i in range(w):
        u = i / max(1, w - 1)
        if fade == "both":
            att = math.sin(u * math.pi) ** 0.75
        elif fade == "right":
            att = (1.0 - u) ** 1.35
        elif fade == "left":
            att = u ** 1.35
        else:
            att = 1.0
        px[i, 2] = (r, g, b, int(a_max * att))
    img.alpha_composite(strip, (x0, y - 2))
    if diamond_x is not None:
        d = ImageDraw.Draw(img)
        dx = int(diamond_x)
        d.polygon([(dx, y - 3), (dx + 3, y), (dx, y + 3), (dx - 3, y)], fill=(r, g, b, min(230, a_max + 40)))


def vermilion_seal(
    size: int,
    lines: tuple[str, ...],
    font_size: int | None = None,
    angle: float = 4.0,
    hollow: bool = False,
    seed_str: str = "seal",
) -> Image.Image:
    """Delicate weathered Chinese cinnabar-vermilion seal stamp in pure Kaiti."""
    s = int(size)
    hi = s * 2
    seal = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    sd = ImageDraw.Draw(seal)
    m = 8
    if hollow:
        sd.rounded_rectangle([m, m, hi - m, hi - m], radius=4, fill=(142, 34, 28, 34), outline=(198, 68, 54, 224), width=4)
        sd.rounded_rectangle([m + 6, m + 6, hi - m - 6, hi - m - 6], radius=2, outline=(198, 68, 54, 128), width=2)
        txt_col = (218, 82, 66, 238)
    else:
        sd.rounded_rectangle([m, m, hi - m, hi - m], radius=4, fill=(148, 38, 30, 226), outline=(222, 108, 92, 196), width=3)
        sd.rounded_rectangle([m + 6, m + 6, hi - m - 6, hi - m - 6], radius=2, outline=(238, 178, 158, 96), width=1)
        txt_col = (252, 240, 226, 248)

    fs = int((font_size if font_size is not None else max(11, s // (len(lines) + 1) - 1)) * 2)
    f = kai(fs)
    n = len(lines)
    inner_h = hi - m * 2 - 14
    step = inner_h / max(1, n)
    for idx, ln in enumerate(lines):
        cy = m + 7 + step * (idx + 0.5)
        sd.text((hi / 2, cy), ln, font=f, fill=txt_col, anchor="mm")

    # Subtle authentic ink wear specks (deterministic)
    seed = hashlib.md5(seed_str.encode("utf-8")).digest()
    st = int.from_bytes(seed[:4], "little") or 1337
    px = seal.load()
    for _ in range(int(hi * 1.4)):
        st ^= (st << 13) & 0xFFFFFFFF
        st ^= (st >> 17) & 0xFFFFFFFF
        st ^= (st << 5) & 0xFFFFFFFF
        rx = (st & 0xFFF) % hi
        ry = ((st >> 12) & 0xFFF) % hi
        r, g, b, a = px[rx, ry]
        if a > 80:
            px[rx, ry] = (r, g, b, int(a * 0.52))

    out = seal.resize((s, s), Image.Resampling.LANCZOS)
    if abs(angle) > 0.1:
        out = out.rotate(angle, resample=Image.Resampling.BICUBIC, expand=True)
    return out


def cinema_gradient_vignette(
    w: int,
    h: int,
    left_fade_end: float = 0.44,
    left_max_alpha: int = 186,
    vignette_max_alpha: int = 92,
    bottom_fade_alpha: int = 52,
) -> Image.Image:
    """AAA horror cinematic left-side feathered ink veil + breathing lens vignette.

    Releases the right 65%+ of the 3D scene completely unobstructed while giving
    pure Kaiti typography effortless contrast on the left.
    """
    sw, sh = 320, 180
    small = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    px = small.load()
    for yy in range(sh):
        ny = yy / (sh - 1)
        dy = (ny - 0.5) * 2.0
        # Gentle bottom ground veil for footer stability
        bot_t = max(0.0, (ny - 0.80) / 0.20)
        bot_a = bottom_fade_alpha * (bot_t ** 1.8)
        for xx in range(sw):
            nx = xx / (sw - 1)
            dx = (nx - 0.5) * 2.0
            # Smooth S-curve left-to-right theatrical fade
            if nx < left_fade_end:
                u = nx / max(1e-4, left_fade_end)
                # smoothstep inverted: 1 at x=0, gently 0 at left_fade_end
                s = 1.0 - (u * u * (3.0 - 2.0 * u))
                left_a = left_max_alpha * (s ** 1.12)
            else:
                left_a = 0.0
            # Soft warm-obsidian lens vignette (keeps center + right corridor luminous)
            r = (dx * dx * 0.92 + dy * dy * 1.05) ** 0.5
            vig_a = 0.0 if r < 0.68 else min(vignette_max_alpha, ((r - 0.68) / 0.78) ** 1.55 * vignette_max_alpha)
            # Combine opacities via alpha-over
            a_comb = 1.0 - (1.0 - left_a / 255.0) * (1.0 - vig_a / 255.0) * (1.0 - bot_a / 255.0)
            a_int = min(232, int(a_comb * 255.0))
            # Subtle warm charcoal ink tint (7, 8, 8)
            px[xx, yy] = (7, 8, 8, a_int)
    return small.resize((w, h), Image.Resampling.BICUBIC)


# ---------------------------------------------------------------------------
# Typography Helpers (Kaiti-first, tracked, warm-ink shadow & micro-glow)
# ---------------------------------------------------------------------------
def text(d, xy, s: str, font, fill=CREAM, anchor: str = "la", shadow=None, stroke_width: int = 0):
    if shadow is not None:
        sx, sy, sc = shadow
        d.text((xy[0] + sx, xy[1] + sy), s, font=font, fill=sc, anchor=anchor, stroke_width=stroke_width, stroke_fill=sc)
    d.text(xy, s, font=font, fill=fill, anchor=anchor, stroke_width=stroke_width, stroke_fill=fill)


def text_c(d, cx: int, y: int, s: str, font, fill=CREAM, shadow=None, stroke_width: int = 0):
    text(d, (cx, y), s, font, fill, anchor="ma", shadow=shadow, stroke_width=stroke_width)


def text_r(d, xr: int, y: int, s: str, font, fill=CREAM, shadow=None, stroke_width: int = 0):
    text(d, (xr, y), s, font, fill, anchor="ra", shadow=shadow, stroke_width=stroke_width)


def text_l(d, x: int, y: int, s: str, font, fill=CREAM, shadow=None, stroke_width: int = 0):
    text(d, (x, y), s, font, fill, anchor="la", shadow=shadow, stroke_width=stroke_width)


def measure_tracked(d, s: str, font, tracking: float = 0.0) -> float:
    if not s:
        return 0.0
    if abs(tracking) < 0.05:
        return float(d.textlength(s, font=font))
    return sum(float(d.textlength(ch, font=font)) for ch in s) + tracking * max(0, len(s) - 1)


def text_tracked(
    d,
    xy,
    s: str,
    font,
    fill=CREAM,
    anchor: str = "la",
    tracking: float = 0.0,
    shadow=None,
    stroke_width: int = 0,
):
    """Draw single-line text with refined letter-spacing and optional warm-ink shadow."""
    if abs(tracking) < 0.05:
        text(d, xy, s, font, fill, anchor=anchor, shadow=shadow, stroke_width=stroke_width)
        return
    total_w = measure_tracked(d, s, font, tracking)
    x0, y0 = float(xy[0]), float(xy[1])
    h_anchor = anchor[0] if anchor else "l"
    v_anchor = anchor[1] if len(anchor) > 1 else "a"
    if h_anchor == "m":
        x = x0 - total_w * 0.5
    elif h_anchor == "r":
        x = x0 - total_w
    else:
        x = x0
    char_anchor = "l" + v_anchor
    for ch in s:
        if shadow is not None:
            sx, sy, sc = shadow
            d.text((x + sx, y0 + sy), ch, font=font, fill=sc, anchor=char_anchor, stroke_width=stroke_width, stroke_fill=sc)
        d.text((x, y0), ch, font=font, fill=fill, anchor=char_anchor, stroke_width=stroke_width, stroke_fill=fill)
        x += float(d.textlength(ch, font=font)) + tracking


def glow_text(
    img: Image.Image,
    xy,
    s: str,
    font,
    fill=BRIGHT,
    anchor: str = "la",
    tracking: float = 0.0,
    glow_color=(232, 206, 148, 86),
    glow_radius: float = 4.0,
    shadow=(1, 2, (4, 3, 2, 168)),
    stroke_width: int = 0,
):
    """Composite warm-ink shadow + soft atmospheric micro-glow + crisp Kaiti text onto `img`."""
    if glow_color is not None and glow_radius > 0:
        gl = Image.new("RGBA", img.size, (0, 0, 0, 0))
        gd = ImageDraw.Draw(gl)
        text_tracked(gd, xy, s, font, fill=glow_color, anchor=anchor, tracking=tracking, stroke_width=stroke_width)
        gl = gl.filter(ImageFilter.GaussianBlur(radius=glow_radius))
        img.alpha_composite(gl)
    if shadow is not None:
        sx, sy, sc = shadow
        sh_layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
        shd = ImageDraw.Draw(sh_layer)
        text_tracked(shd, (xy[0] + sx, xy[1] + sy), s, font, fill=sc, anchor=anchor, tracking=tracking, stroke_width=stroke_width)
        sh_layer = sh_layer.filter(ImageFilter.GaussianBlur(radius=1.4))
        img.alpha_composite(sh_layer)
    d = ImageDraw.Draw(img)
    text_tracked(d, xy, s, font, fill=fill, anchor=anchor, tracking=tracking, stroke_width=stroke_width)


def fit_font(d, s: str, max_w: int, size: int, weight: int = 600, kind: str = "serif", min_size: int = 10):
    cur = int(size)
    while cur > min_size:
        f = _font(kind, cur, weight)
        bb = d.textbbox((0, 0), s, font=f)
        if (bb[2] - bb[0]) <= max_w:
            return f
        cur -= 1
    return _font(kind, min_size, weight)


def text_fit_c(
    d,
    cx: int,
    y: int,
    s: str,
    max_w: int,
    size: int,
    fill=BRIGHT,
    weight: int = 600,
    kind: str = "serif",
    shadow=None,
):
    f = fit_font(d, s, max_w, size, weight, kind)
    text(d, (cx, y), s, f, fill, anchor="ma", shadow=shadow)


def wrap_cn(d, s: str, font, max_w: int):
    lines = []
    cur = ""
    for ch in s:
        if ch == "\n":
            lines.append(cur)
            cur = ""
            continue
        test = cur + ch
        bb = d.textbbox((0, 0), test, font=font)
        if (bb[2] - bb[0]) > max_w and cur:
            lines.append(cur)
            cur = ch
        else:
            cur = test
    if cur:
        lines.append(cur)
    return lines


def pill(d, box, s: str, font, fg=CREAM, fill=INK_DARK, outline=LINE, radius: int = 2, width: int = 1):
    panel(d, box, fill=fill, outline=outline, radius=radius, width=width)
    cx = (box[0] + box[2]) // 2
    cy = (box[1] + box[3]) // 2
    text(d, (cx, cy), s, font, fg, anchor="mm")


def soft_corner_veil(
    img: Image.Image,
    origin: str = "tl",
    max_alpha: int = 132,
    rgb: tuple[int, int, int] = (7, 8, 8),
) -> None:
    """Apply an ultra-soft borderless radial ink veil behind floating corner OSD text.

    Preserves the frameless 《千禧梦》 look while preventing warm-ivory KaiTi strokes
    from washing out over brightly lit plaster walls.
    origin: 'tl' | 'tr' | 'bl' | 'br' | 'center'
    """
    w, h = img.size
    sw, sh = max(16, w // 4), max(8, h // 4)
    veil = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    vp = veil.load()
    r, g, b = rgb
    cx = 0.28 if "l" in origin else (0.72 if "r" in origin else 0.50)
    cy = 0.48
    rx = 0.72 if origin != "center" else 0.52
    ry = 0.58
    for yy in range(sh):
        ny = (yy + 0.5) / sh
        dy = (ny - cy) / ry
        for xx in range(sw):
            nx = (xx + 0.5) / sw
            dx = (nx - cx) / rx
            dist = (dx * dx + dy * dy) ** 0.5
            if dist < 1.0:
                t = 1.0 - dist
                a = int(max_alpha * (t * t * (3.0 - 2.0 * t)))
                vp[xx, yy] = (r, g, b, a)
    img.alpha_composite(veil.resize((w, h), Image.Resampling.BICUBIC))

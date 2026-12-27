#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
《幸福里 404》UE 5.9 · three.js 同源 UI 主题（Pillow 贴图助手）
------------------------------------------------------------------
统一配色、字体、面板/按钮/提示条的绘制规范，对齐原版 three.js Web 端：
  - 深墨绿半透明面板 (#0a1610) + 1px 细边框 (#62866a)
  - 米白衬线正文 (#e8dfc4) / 暖金强调 (#d9b25f) / 暗红选中条 (#c94a3a)
  - 中文衬线用 Noto Serif SC（与 Web 端同字体），大标题用华文行楷（对齐 Ma Shan Zheng），
    批注用楷体，数字/英文标签用 Consolas（对齐 IBM Plex Mono）
  - 方角/2px 小圆角、扁平、克制，简洁得体
"""
from __future__ import annotations

import io
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

FONT_DIR = Path("C:/Windows/Fonts")

# ---------------------------------------------------------------------------
# Palette (aligned with src/index.css / hud components of the three.js build)
# ---------------------------------------------------------------------------
INK = (10, 22, 16, 240)          # deep green-black panel  #0a1610
INK_SOFT = (8, 16, 12, 212)      # translucent scrim panel
INK_DARK = (5, 10, 7, 236)       # readout / trough
LINE = (98, 134, 106, 184)       # #62866a hairline border
LINE_SOFT = (98, 134, 106, 96)
LINE_GOLD = (201, 164, 92, 200)  # gold accent border
GOLD = (217, 178, 95, 250)       # #d9b25f
GOLD_SOFT = (196, 166, 104, 228)
CREAM = (232, 223, 196, 252)     # #e8dfc4
BRIGHT = (246, 240, 220, 254)
MUTED = (154, 168, 150, 236)     # #9aa896
DIM = (118, 132, 118, 222)
RED = (201, 74, 58, 252)         # #c94a3a
RED_BRIGHT = (230, 104, 86, 254)
RED_DEEP = (110, 34, 26, 236)
GREEN = (132, 196, 144, 250)     # #84c490
GREEN_DEEP = (24, 48, 32, 238)
BLUE = (134, 170, 192, 244)
PURPLE = (164, 140, 190, 240)
PAPER = (218, 207, 178, 252)
PAPER_INK = (38, 30, 22, 250)
PAPER_MUTED = (104, 84, 62, 236)
SHADOW = (0, 0, 0, 176)

_font_cache: dict = {}


def _load(path: str, size: int, weight=None):
    key = (path, int(size), weight)
    f = _font_cache.get(key)
    if f is not None:
        return f
    f = ImageFont.truetype(path, int(size))
    if weight is not None:
        try:
            f.set_variation_by_axes([weight])
        except Exception:
            pass
    _font_cache[key] = f
    return f


def _font(kind: str, size: int, weight: int = 500):
    if kind == "serif":
        return _load(str(FONT_DIR / "NotoSerifSC-VF.ttf"), size, weight)
    if kind == "brush":
        return _load(str(FONT_DIR / "STXINGKA.TTF"), size)
    if kind == "kai":
        return _load(str(FONT_DIR / "simkai.ttf"), size)
    if kind == "mono":
        return _load(str(FONT_DIR / ("consolab.ttf" if weight >= 600 else "consola.ttf")), size)
    if kind == "sans":
        return _load(str(FONT_DIR / ("msyhbd.ttc" if weight >= 600 else "msyh.ttc")), size)
    return _load(str(FONT_DIR / "NotoSerifSC-VF.ttf"), size, weight)


def serif(size: int, weight: int = 500):
    return _font("serif", size, weight)


def brush(size: int):
    return _font("brush", size)


def kai(size: int):
    return _font("kai", size)


def mono(size: int, bold: bool = False):
    return _font("mono", size, 700 if bold else 400)


def sans(size: int, bold: bool = False):
    return _font("sans", size, 700 if bold else 400)


def new(w: int, h: int):
    return Image.new("RGBA", (int(w), int(h)), (0, 0, 0, 0))


def save_if_changed(pil_img, path):
    buf = io.BytesIO()
    pil_img.save(buf, format="PNG")
    data = buf.getvalue()
    p = Path(path)
    if not p.is_file() or p.read_bytes() != data:
        p.write_bytes(data)


def panel(d, box, fill=INK, outline=LINE, radius: int = 2, width: int = 1):
    d.rounded_rectangle([int(v) for v in box], radius=radius, fill=fill, outline=outline, width=width)


def accent(d, x0: int, y0: int, y1: int, color=RED, w: int = 4):
    d.rectangle([int(x0), int(y0), int(x0) + int(w) - 1, int(y1)], fill=color)


def hairline(d, x0: int, x1: int, y: int, color=LINE_SOFT, width: int = 1):
    d.line([(int(x0), int(y)), (int(x1), int(y))], fill=color, width=width)


def text(d, xy, s: str, font, fill=CREAM, anchor: str = "la", shadow=None):
    if shadow is not None:
        sx, sy, sc = shadow
        d.text((xy[0] + sx, xy[1] + sy), s, font=font, fill=sc, anchor=anchor)
    d.text(xy, s, font=font, fill=fill, anchor=anchor)


def text_c(d, cx: int, y: int, s: str, font, fill=CREAM, shadow=None):
    text(d, (cx, y), s, font, fill, anchor="ma", shadow=shadow)


def text_r(d, xr: int, y: int, s: str, font, fill=CREAM, shadow=None):
    text(d, (xr, y), s, font, fill, anchor="ra", shadow=shadow)


def text_l(d, x: int, y: int, s: str, font, fill=CREAM, shadow=None):
    text(d, (x, y), s, font, fill, anchor="la", shadow=shadow)


def fit_font(d, s: str, max_w: int, size: int, weight: int = 600, kind: str = "serif", min_size: int = 10):
    cur = int(size)
    while cur > min_size:
        f = _font(kind, cur, weight)
        bb = d.textbbox((0, 0), s, font=f)
        if (bb[2] - bb[0]) <= max_w:
            return f
        cur -= 1
    return _font(kind, min_size, weight)


def text_fit_c(d, cx: int, y: int, s: str, max_w: int, size: int, fill=BRIGHT, weight: int = 600, kind: str = "serif", shadow=None):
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

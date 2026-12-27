#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
《幸福里 404》UE 5.9 · 过场加载画面贴图生成器（three.js SceneWarmupOverlay 同源）
------------------------------------------------------------------------------
视觉规格 1:1 复刻 src/components/SceneWarmupOverlay.tsx：
  - 底色 #040806，CRT 绿磷光径向暗角 + 1px/3px 扫描线
  - 顶部档案头「edition · docNo」等宽字距
  - 中央「1999-11-27 · 零点进楼检录」/ 大标题 / 分隔线 / 说明 / 落款
  - 24 段磷光分段进度条（亮段 #7bb57e，前导亮段 #c4f7c6，暗段 #122017）
  - 底部左右两条等宽小注
用法：python loading_textures.py <out_dir>
"""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ui_theme as T  # noqa: E402

out_dir = Path(sys.argv[1])
out_dir.mkdir(parents=True, exist_ok=True)


def _has_glyph(font, ch: str) -> bool:
    """True when `font` can be trusted for `ch`.

    Consolas answers .notdef (a tofu box with a real bbox) for CJK, so a bbox
    check cannot detect missing glyphs. Use the code point instead: anything
    beyond the Latin/Greek/Cyrillic/punctuation blocks is routed to a CJK face.
    """
    return ord(ch) <= 0x2E7F


def _fallback_cn(size: int):
    """CJK fallback for fonts without Chinese glyphs (Consolas etc.)."""
    for name in ("msyh.ttc", "simsun.ttc", "NotoSerifSC-VF.ttf"):
        try:
            return ImageFont.truetype(str(T.FONT_DIR / name), size)
        except Exception:
            continue
    return ImageFont.load_default()


def _font_for(ch: str, font, cache: dict):
    """ASCII stays on the mono/serif font; CJK falls back to a Chinese face."""
    if _has_glyph(font, ch):
        return font
    key = id(font)
    f = cache.get(key)
    if f is None:
        f = _fallback_cn(int(getattr(font, "size", 16)))
        cache[key] = f
    return f

# ---------------------------------------------------------------------------
# Palette (SceneWarmupOverlay.tsx)
# ---------------------------------------------------------------------------
BG = (4, 8, 6, 255)                # #040806
PHOS = (123, 181, 126, 255)        # #7bb57e phosphor green
PHOS_GLOW = (123, 181, 126, 115)   # lit segment glow
LEAD = (196, 247, 198, 255)        # #c4f7c6 lead segment
DIM = (18, 32, 23, 166)            # #122017 @ 65%
FRAME_BG = (6, 14, 9, 255)         # #060e09
FRAME_LINE = (88, 128, 96, 140)    # #588060 @ 55%
TXT_DIM = (109, 138, 113, 255)     # #6d8a71
TXT_HEAD = (158, 210, 161, 255)    # #9ed2a1
TXT_PCT = (184, 237, 185, 255)     # #b8edb9
TITLE = (230, 238, 223, 255)       # #e6eedf
SUB = (167, 189, 162, 255)         # #a7bda2

VIEW_W, VIEW_H = 1280, 720
TOTAL_SEGMENTS = 24


def _mono(size: int, bold: bool = False):
    try:
        return ImageFont.truetype(str(T.FONT_DIR / ("consolab.ttf" if bold else "consola.ttf")), size)
    except Exception:
        return ImageFont.load_default()


def _serif(size: int, weight: int = 700):
    try:
        return T._font("serif", size, weight)
    except Exception:
        try:
            return ImageFont.truetype(str(T.FONT_DIR / "simsun.ttc"), size)
        except Exception:
            return ImageFont.load_default()


def tracked(draw: ImageDraw.ImageDraw, cx: float, y: float, s: str, font, fill, tracking: float) -> float:
    """Letter-spaced single-line text centered at cx (top at y). Returns total width."""
    cache: dict = {}
    fonts = [_font_for(ch, font, cache) for ch in s]
    widths = [draw.textlength(ch, font=font) for ch in s]
    widths = [draw.textlength(ch, font=f) for ch, f in zip(s, fonts)]
    total = sum(widths) + tracking * max(0, len(s) - 1)
    x = cx - total / 2
    for ch, w, f in zip(s, widths, fonts):
        draw.text((x, y), ch, font=f, fill=fill)
        x += w + tracking
    return total


def tracked_left(draw: ImageDraw.ImageDraw, x: float, y: float, s: str, font, fill, tracking: float) -> float:
    """Letter-spaced text left-anchored at x (top at y). Returns end x."""
    cache: dict = {}
    for ch in s:
        f = _font_for(ch, font, cache)
        draw.text((x, y), ch, font=f, fill=fill)
        x += draw.textlength(ch, font=f) + tracking
    return x


def build_background() -> Image.Image:
    """CRT base: flat #040806, radial green-phosphor vignette, 1px/3px scanlines."""
    img = Image.new("RGBA", (VIEW_W, VIEW_H), BG)
    # Radial vignette: ellipse centered (50%, 44%).
    #   0%   -> (62,118,76) a=0.14      center green lift
    #   56%  -> (7,14,10)  a=0.72       falloff
    #   100% -> (2,4,3)    a=0.99       near-black corners
    # Render at 1/8 resolution and upscale: smooth enough and fast.
    sw, sh = VIEW_W // 8, VIEW_H // 8
    small = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    px = small.load()
    cx, cy = sw * 0.5, sh * 0.44
    # Ellipse radii chosen so the 56% stop lands roughly at the mid-edges.
    rx, ry = sw * 0.78, sh * 0.92
    for y in range(sh):
        for x in range(sw):
            d = (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2) ** 0.5
            if d <= 0.56:
                t = d / 0.56
                r = 62 + (7 - 62) * t
                g = 118 + (14 - 118) * t
                b = 76 + (10 - 76) * t
                a = 0.14 + (0.72 - 0.14) * t
            else:
                t = min(1.0, (d - 0.56) / 0.44)
                r = 7 + (2 - 7) * t
                g = 14 + (4 - 14) * t
                b = 10 + (3 - 10) * t
                a = 0.72 + (0.99 - 0.72) * t
            px[x, y] = (int(r), int(g), int(b), int(a * 255))
    vignette = small.resize((VIEW_W, VIEW_H), Image.BILINEAR)
    img.alpha_composite(vignette)

    # Scanlines: 1px phosphor line every 3px. CSS: 12% green at 28% layer opacity.
    line_alpha = int(0.12 * 0.28 * 255) + 1
    overlay = Image.new("RGBA", (VIEW_W, VIEW_H), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    for y in range(0, VIEW_H, 3):
        od.line([(0, y), (VIEW_W, y)], fill=(123, 181, 126, line_alpha))
    img.alpha_composite(overlay)
    return img


def build_static_text() -> Image.Image:
    """Everything that never changes during loading: header, center title block, footnotes, bar frame."""
    img = Image.new("RGBA", (VIEW_W, VIEW_H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx = VIEW_W / 2

    # Top header (11px mono, tracking 0.26em, #7bb57e @75%)
    tracked(d, cx, 44, "幸福里 404 · 夜间抄表守则 · 1999 磁带档案", _mono(15),
            (123, 181, 126, 191), 4.0)

    # Center block. The overlay is justify-between with px-6 py-12, so the
    # title sits in the upper-middle; the bar is in the lower third.
    top = 236
    tracked(d, cx, top, "1999-11-27 · 零点进楼检录", _mono(17), (123, 181, 126, 204), 5.5)
    title_font = _serif(50, 700)
    tracked(d, cx, top + 40, "幸福里 404", title_font, TITLE, 13.0)
    # hairline divider (w-24 = 96px, #588060 @55%)
    d.rectangle([cx - 48, top + 108, cx + 48, top + 108], fill=FRAME_LINE)
    tracked(d, cx, top + 122, "正在预热 3D 楼道光影与贴图缓存，请稍候", _serif(17, 400), SUB, 4.8)

    # Author signature (three.js: 小外套 — 倾力之作 + red seal)
    sig_y = top + 176
    name_font = T.brush(30)
    d.text((cx - 96, sig_y), "小外套", font=name_font, fill=(222, 214, 190, 235))
    d.line([(cx - 12, sig_y + 20), (cx + 30, sig_y + 20)], fill=(154, 168, 150, 180), width=2)
    work_font = T.kai(19)
    d.text((cx + 40, sig_y + 4), "倾力之作", font=work_font, fill=(196, 186, 160, 220))
    seal = (cx + 118, sig_y + 2, cx + 146, sig_y + 30)
    d.rectangle(seal, fill=(201, 74, 58, 236))
    d.text((cx + 132, sig_y + 16), "作", font=T.kai(18), fill=(250, 240, 220, 255), anchor="mm")

    # Progress bar frame. three.js: max-w 400px, border 1px #588060@55%,
    # p-1.5 (6px), gap 3px, segments h-3 (12px). Scale x1.6 for 720p HUD.
    scale = 1.6
    bar_w = int(400 * scale)
    bar_h = int(12 * scale)
    pad = int(6 * scale)
    bar_x0 = int(cx - bar_w / 2)
    bar_y0 = 548
    frame = (bar_x0 - 1, bar_y0 - 1, bar_x0 + bar_w, bar_y0 + pad * 2 + bar_h)
    d.rectangle(frame, fill=FRAME_BG, outline=FRAME_LINE, width=1)
    # Dark trough segments
    gap = 3
    seg_w = (bar_w - pad * 2 - gap * (TOTAL_SEGMENTS - 1)) / TOTAL_SEGMENTS
    for i in range(TOTAL_SEGMENTS):
        sx = bar_x0 + pad + i * (seg_w + gap)
        d.rectangle([int(sx), bar_y0 + pad, int(sx + seg_w) - 1, bar_y0 + pad + bar_h - 1], fill=DIM)

    # Footnotes (10px mono, tracking 0.16em, #6d8a71)
    foot_y = bar_y0 + pad * 2 + bar_h + 16
    tracked_left(d, bar_x0, foot_y, "全楼材质 · 怨灵着色器预热", _mono(14), TXT_DIM, 2.2)
    note = "首帧就绪后自动切入"
    _c: dict = {}
    note_w = sum(d.textlength(ch, font=_font_for(ch, _mono(14), _c)) + 2.2 for ch in note)
    tracked_left(d, bar_x0 + bar_w - note_w, foot_y, note, _mono(14), TXT_DIM, 2.2)
    return img


def build_segment_lit(lead: bool) -> Image.Image:
    """One lit phosphor segment with soft glow, drawn at 2x and downscaled."""
    pad = 10
    scale = 1.6
    seg_w = int((400 - 12 - 3 * 23) / 24 * scale)
    seg_h = int(12 * scale)
    w, h = seg_w + pad * 2, seg_h + pad * 2
    img = Image.new("RGBA", (w * 2, h * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    color = LEAD if lead else PHOS
    # glow
    for k in range(6, 0, -1):
        a = int(0.45 * 255 * (1 - k / 7) ** 2)
        d.rectangle([pad * 2 - k * 2, pad * 2 - k * 2, w * 2 - pad * 2 + k * 2, h * + pad * 2 + k * 2],
                    outline=(color[0], color[1], color[2], a), width=2)
    d.rectangle([pad * 2, pad * 2, w * 2 - pad * 2, h * 2 - pad * 2], fill=color)
    return img.resize((w, h), Image.LANCZOS)


def build_percent_font_sprites() -> None:
    """Percent digits are drawn by UE HUD with DrawTexture per glyph (0-9 and %)."""
    for ch in "0123456789%":
        img = Image.new("RGBA", (28, 40), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        d.text((14, 20), ch, font=_mono(24, True), fill=TXT_PCT, anchor="mm")
        T.save_if_changed(img, out_dir / f"T_Loading_Digit_{ord(ch)}.png")


def main() -> None:
    bg = build_background()
    T.save_if_changed(bg, out_dir / "T_Loading_Background.png")
    T.save_if_changed(build_static_text(), out_dir / "T_Loading_Static.png")
    T.save_if_changed(build_segment_lit(False), out_dir / "T_Loading_SegLit.png")
    T.save_if_changed(build_segment_lit(True), out_dir / "T_Loading_SegLead.png")
    build_percent_font_sprites()
    # Preview: composited 58% state for visual acceptance.
    prev = bg.copy()
    prev.alpha_composite(Image.open(out_dir / "T_Loading_Static.png"))
    scale = 1.6
    bar_w = int(400 * scale)
    pad = int(6 * scale)
    gap = 3
    seg_w = (bar_w - pad * 2 - gap * 23) / 24
    x0 = VIEW_W / 2 - bar_w / 2 + pad
    lit = Image.open(out_dir / "T_Loading_SegLit.png")
    lead = Image.open(out_dir / "T_Loading_SegLead.png")
    for i in range(24):
        sprite = lead if i == 13 else (lit if i < 14 else None)
        if sprite is None:
            continue
        sx = int(x0 + i * (seg_w + gap))
        sy = 548 + pad
        prev.alpha_composite(sprite, (sx - 10, sy - 10))
    T.save_if_changed(prev, out_dir / "PREVIEW_Loading_58pct.png")
    print(f"[loading_textures] wrote 5 textures + preview to {out_dir}")


if __name__ == "__main__":
    main()

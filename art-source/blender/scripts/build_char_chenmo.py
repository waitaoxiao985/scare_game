"""
《幸福里 404：夜间抄表守则》 — 玩家角色 陈默 (Chen Mo) 低模可复现资产构建脚本
Standalone headless Blender 4.5.17 LTS generator (ZERO PIL / ZERO .blend dependency).

Usage (Windows PowerShell):
  & "F:\\Blender\\blender-4.5.17-windows-x64\\blender.exe" -b --factory-startup -P "D:\\scare_game\\art-source\\blender\\scripts\\build_char_chenmo.py"

Outputs:
  - D:/scare_game/public/models/char_chenmo.glb
  - D:/scare_game/public/models/char_chenmo_fp_arms.glb
  - D:/scare_game/public/models/char_chenmo_fp_legs.glb
  - D:/scare_game/public/models/textures/char_chenmo_variant_02.png
  - D:/scare_game/public/models/textures/char_chenmo_variant_03.png
  - D:/scare_game/public/models/textures/char_chenmo_variant_04.png
"""

import base64
import math
import os
import zlib
from pathlib import Path

import bpy
import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector

# =====================================================================
# DETERMINISTIC CONSTANTS & CALIBRATION METRICS
# =====================================================================
REPO_ROOT = Path(os.environ.get("SCARE_REPO_ROOT") or r"D:\scare_game")
OUT_MODELS_DIR = REPO_ROOT / "public" / "models"
OUT_TEX_DIR = OUT_MODELS_DIR / "textures"
FULL_GLB_PATH = OUT_MODELS_DIR / "char_chenmo.glb"
FP_GLB_PATH = OUT_MODELS_DIR / "char_chenmo_fp_arms.glb"
FP_LEGS_GLB_PATH = OUT_MODELS_DIR / "char_chenmo_fp_legs.glb"

SEED = 19991127
ATLAS_SIZE = 512
FPS = 30

# Character anatomical & centering calibration (Blender Z-up -> glTF Y-up)
# Shift entire full-body slightly +Y in Blender so minZ/maxZ centered around glTF Z=0 (|centerZ| < 0.02m)
BODY_Y_CENTER_OFFSET = 0.032

# First-Person Camera-Space Calibration (matching Corridor3DScene.tsx:4745-4756 & corridorModels.ts:2017)
# Three.js camera looks along -Z (+X right, +Y up); Blender export_yup=True maps (bx, by, bz) -> (bx, bz, -by)
FP_ORIGIN = (0.0, 0.0, 0.0)
FP_ROTATION = (0.0, 0.0, 0.0)
FP_FLASHLIGHT_POS_THREE = (0.195, -0.092, -0.258)
FP_FLASHLIGHT_OPTICAL_AXIS = (0.0, 0.0, -1.0)
FP_FLASHLIGHT_SCALE = 0.72  # matches corridorModels.ts handheld scale (~0.16m length inside PLAYER_RADIUS)

# 01-04 Variant Palette (matte, low-saturation 1999 utility workwear — NO neon / NO emissive)
VARIANTS = {
    "01": {"vest": "#8C3F36", "armband": "#A34B40", "trim": "#72322A", "num": "01"},
    "02": {"vest": "#315F78", "armband": "#3F7390", "trim": "#254A5E", "num": "02"},
    "03": {"vest": "#9A7A2E", "armband": "#B08F3C", "trim": "#7C6123", "num": "03"},
    "04": {"vest": "#426648", "armband": "#557B58", "trim": "#335038", "num": "04"},
}

# Pre-baked 4-bit antialiased 20x20 Heiti glyphs for 29 Chinese characters (ZERO PIL / ZERO OS font dependency!)
GLYPH_CHARS = '夜间抄表与巡楼守则城南供电所姓名编号核销户读数层总闸顶：·'
GLYPH_SIZE = 20
GLYPH_B64 = (
    'eNrNmAtwlNUVx8/37TvPXR5CC4RNoFinJC5Ex0cdstJFqbbJMpoULZDY1pQZIQkqflRCElrRDUpYqFVWXit1LC4CKzJjZCWEiiHUBAKigGTzMORBQpYmbExICek559v98FEn60yn0zuz2V/uvd/97j33nP89dwG+WgwFYYrz8tdmn6+iy+d7D2CFg8vzWKnboDkt94o9aWhJSiLKtycMDw9bkBpgnRHyaLAhsT3K6kHKro3pvOtwK4DYtWr6LzcubsK61atA15zC71sF8Hk9hCj/C6YiGH+p+0mmCYGcWy53Ij2hXw1w0xswUlmsULH9iQMez1+RYprvl6QVQYCpohn/Fa/grAiYMoxlgUC7TIVJSWdCBPCZTEUuV5tMqySp7ZutN6jM7w+NMiU1dQa/w0jvUCPl09uExmaAO7juBfOI65iLn98yLcVPv0JtN0iLf95uqNU52zLQlHO2ZkV52wwtWLkE4graBD+RJs3SBo/iS/P8ZfgswqOBx85Bu+YCiINbYDb0x6DNzUuw71Pr7fws7vEAyCTsLaGJbwH1tlY26dXoy2d5BTdZ1M9BZEWn+FW07Fc6l2PdWUfpBgDtJsdL1Q4HEiSZJrxjYm86MUzFyl2j3Pz1TG7ukqrcXAnA59l1zePx7KJJxBx+FzS8jSfMHthDT+Q1Gmc9egHhFx1pRv0QmXmJJW3MqYocHifj0Ov6QDk9W3wE4MfneTb0Rxh5FfYwxTqVOMkJ02SeM3oYpM1OwjIDaZHy7DqF9vio0KLmZGJZ4FVMowwaiyYvrMFSTcOj40rS8snWcGua4jlloW9tw9UQCa9aI9mPROAxtHVQZqk1VgFoglAj9mv6sPKi0KpriqpEekVbF1uSwIuOKUg30hJ+NjPDfEBABxSHB1Ksu+As1hnbDd5brXlk0nbVlWhvHDlMO5zTXDE0M5UZO1UDTHeZn4bHcJadxtBEkv9ybDbAqPvMUA+6RrTfdYApODqa5uERV/E4jrSR6S0oFXr19N6dkLK6d5GFST2jdzlCfffRbv+QH3c6tXNmUtHQDnQxcdAifBqk2euufzHR2Zv8Ia6xY+d5cbXwPkB6OVjkja3eqXXs3eQotYgnd2qki9JByUIja+sEDgakmhfdMoHm8n6ei+YPx/9Y9CGFuKbcDkJJBPvxg7A9IEV2AsFkGv+6yYTVcexWw73oFRvJrW7uQcJwUu3TYJ0Wp6PuFfDvfehL8/szUS+2+rEM+T+TB1T18tdrCs0qCRNud4jgOYXgBkXtbg6R/pg1wkgH1Q6AuzE8raBC1Ut7VSq2308jplkg3r6OKfWIQkGFrijU+226vSdEGXc0hWjsRLfayARpWTmwkkio0V+V539PC+S50TIgNFhAY4WDaLVRsiFyRlwCxcYzpKwaOqjeTykJ0U4tRoW6Se1w1DheIdKfc9W+9jd87aUVXlhLj85vvdOLcyng1kvHFuqamD7ypBu8TO5nJ0/k1ihnaVwe7V5HYUFpFAq1uLUr/95yLcn8GePWhOCkAT1uv7pPm1ibtx7Nn+CG9FP6IdI6I+gBHopEdxVJiZJlZhee5+dRfgCyMm3pL9vmZMraJW8v7tshPC9xBzMezyJ/IoubUyzaU+oe0h29e1IB01SXo8JhI5oiFR6VbmNKRPUeQ5RCDnuaKJHUm57IMIcJT108A95Gu9zNTr/YMuIqtGYhFB9xlXpvdCXLuFXvlte0G5AoBsWL6gf2P7j/Xsw8BmIC3Q3dGKIZHaFW4fPqcL8nFYJqYTyOYiLKpkmTdavH2KgQQXSB6gj3g/V24Tj5RbUWlSz5JNK5fDSumnRtDZ8fkUTIIwoVfZN+6PEc93jepM14T6qQJNKmyTnUWv116vYH/P4Ooj+lbktN/c5+gcDlQOCi0m8m0ngrvy2VX0gp2no+BjLKHaVdsqVdLtdqiLyI850wej5ugy7wj5Jt1z9GNdbVsdiATGtlapfsIbq4xfmSJD1PrXrnVlf9JpneQgmXqZxJ393grGKKOmIztzDFOCkMieLsdFgS4amDYk90DPcfgxUJtxMjzBaB6uLqH5SPVIu4LJspHbTNGUwrQV+ZjYOJrnrXT9E3BkHc1Ll91rxsSlHE5rRFRu6nrVw4FpiiS9aqbMU29L9brUdj0PqYhyXvoxBiRa+oDBEknA7T5t0hMpxSvSDtlVaYheMWwUfZjSWiAA8FiJKYJLjDtP0FSXqGVf6qy7UlyGtbBjCJjiNdB2qaj2WhRNs1/WTokVnXQmEmlDnDMIQegZ49rWIQk5Bi1M6KN2is+Byyc5jgK3QdD59Gpv7U1NQ0JoqhaHskuituYKpBFe/jCfTBI65rLvKrSnjJZpuDZ0qsdTU5Exr2RXUfptz+KyAEGpweeZCHlhoP0DmJeBoaay9dwpuFoUQYnub+ZAE6fO17jTKtXT6rWG4F+MnkuftaMY1XFdbFT3O3LAD15aOW+JvdLZj//hkDKNE87WMefLoRNO9+j/iIoSTuMFH80zbbfT0gOy8LIdbdIBKfnq89mpvJJRfzXV8Dp4xU61Ha20ycHuAI9OyXXIdVY4LhDhplPENTqKamMbyvb62JYPZ34OdhRSsOhm4do0zzE5OY1sv52uaGA6Zx80x4vC6ukCClZCr1q6WI3EY7OpQzvX0FbaYh0BH7/l4nLnrW1jyz8DGmH8LnS9WQ7J3kBPHkUtB10saDcSkcz5lwVX5bkspf5OQZiNve0V5lOvQpvhTpTsiKaBdI36cx7TaKGG80q3ZMstMAdzX6Wq22JU2DN6Ci5VmwP83gBKGdHsog806oOaq6Hgjg9NVbHlL9U3b0lZjaJE1BmnuwdMpQTU2IbrR+mZnJpFINejxEhR+En93+DpIY5K1EKpZvu4IVxhojWIlaSSY1V5TKs/LX7ZmZyzMz59G1gBJAP3Uo5K6930FFdKFfS1SGiuN5m2gL53D7WFDDIt8XJn2zkqaGJyI0KPOe8z0CQ1gmKyaOztmmuk1wlQ6WYrBBKUjSgPSUnAWLvMzUGVHDrMBCdzuMg6kCXe+qYPqHizR1RKLdtZTutVCl6TKv5BdUwQSrS6ZxPp/f58PmY5/m/qo/K5ful06I3kFSo+oE8YPRflQ4wa3eswEMfMsWaR6/GXkV8+RcESaag5PMHWyhk8GV8pxHPda3/CYOPAqT17p85XQfDFoS1ix8GRW7daAl3xKLsbDHGnz2RE4cziBRX6LpdE7GEbPy3vy9rS6dstUGTz1c4LPzMzgDmymp1/xrRR3cykOPPdFhTG/hg7XtgXFtFTjKz7ssGr81Gl34Fguo8TBfNuIykpJCginKdw2L/KsIypIlvD/xOCvhGqnZCawTvmRtQpOKisiIPRNIpLCfqmccXtYlSl6blBPqE6zKzX0aLVTFvygd5ftuQg5dXUgSdwH/bLEIDJWAZyCmV5AfuDwcwPh4Esb/bqZR2BGRY8l3Y81hOYgp78MDXW66B2Jkr91GqdEFvgygYo5ixXSFT7Gv0B4KI6bbKCO8l38kMOIZQC8xOFtjvHyIxua0ihdQxVDXjBfAqB59keQJNSrWPZvykOMo4HKSO9pmmxHBGpQgF+uND2I+Tr94Jdunof1Q5qfKTUj5Rt4EjM5s07WD5w/ZkTJMQb0z3srU/8D+bJmo1frt1gyZfAfP+5jwWoFS+zXKZvqRTLoSOIG5whjZab5HtKN34TI85SB2B1ozH2nluz16gJ5TeaTbf/1RppVpncez28uETq8PkfrvCvWESdMUJm1dmPTeMMU4x9GpcQZF7i76rbIiCHf3CxUFdN9IHrKCYZCDhrKTNfDfL4XKFm5XErL7/0MCdJvl2/1u0P9DWXg6TPnKMbDgyP9+Hv8GfvWplQ=='
)

# =====================================================================
# SHARED 512x512 PROCEDURAL NUMPY ATLAS GENERATOR (ZERO PIL!)
# =====================================================================
# UV Atlas tile layout in pixels (x0, y0, x1, y1), where y=0 is BOTTOM (v=0) and y=512 is TOP (v=1)
ATLAS_TILES = {
    "face":          (0,   320, 192, 512),  # 192x192 pale tired East Asian face + skin
    "vest_back":     (192, 320, 384, 512),  # 192x192 variant vest back + large white stencil 01-04
    "face_mask":     (384, 384, 512, 512),  # 128x128 standalone 1999 cotton gauze mask (#D4CFC2)
    "armband":       (384, 320, 448, 384),  # 64x64 variant duty armband
    "vest_front":    (448, 320, 512, 384),  # 64x64 variant vest front canvas
    "clip_paper":    (0,   0,   176, 240),  # 176x240 yellowed clipboard sheet (夜间抄表与巡楼守则 + table)
    "hair":          (0,   240, 128, 320),  # 128x80 matte black hair strands
    "shirt":         (128, 256, 176, 320),  # 48x64 grey-white worn inner shirt (#CFD2D4)
    "mask_strap":    (176, 256, 224, 320),  # 48x64 off-white cotton mask ear loops (#CFC9BA)
    "khaki_strap":   (224, 256, 272, 320),  # 48x64 khaki woven crossbody strap (#92866D)
    "work_badge":    (176, 128, 272, 256),  # 96x128 plastic sleeve badge (城南供电所, BLANK 姓名：)
    "radio_front":   (176, 0,   272, 128),  # 96x128 CH-04 radio front panel
    "jacket":        (272, 192, 384, 320),  # 112x128 dark blue workwear twill (#202C38)
    "pants":         (272, 64,  384, 192),  # 112x128 weathered dark work pants (#252A30)
    "clip_wood":     (272, 0,   384, 64),   # 112x64 weathered brown wood clipboard
    "fl_metal":      (384, 192, 512, 320),  # 128x128 brushed vintage iron barrel + subtle rust/chips
    # Swatch cells (32x32 each inside x:384..512, y:0..192)
    "vest_trim":     (384, 160, 416, 192),
    "jacket_cuff":   (416, 160, 448, 192),
    "skin_plain":    (448, 160, 480, 192),
    "fl_red_switch": (480, 160, 512, 192),
    "fl_gunmetal":   (384, 128, 416, 160),
    "steel":         (416, 128, 448, 160),
    "brass":         (448, 128, 480, 160),
    "fl_lens":       (480, 128, 512, 160),
    "fl_track":      (384, 96,  416, 128),
    "button":        (416, 96,  448, 128),
    "fl_reflector":  (448, 96,  480, 128),
    "paper_back":    (480, 96,  512, 128),
    "shoe_leather":  (384, 48,  448, 96),
    "shoe_sole":     (448, 48,  512, 96),
    "radio_body":    (384, 0,   448, 48),
    "radio_rubber":  (448, 0,   512, 48),
}


def tile_uv(tile_name, u, v, pad_px=2.0):
    """Map local tile UV (u, v in [0,1]) cleanly inside its 512x512 atlas slot with anti-bleed padding."""
    x0, y0, x1, y1 = ATLAS_TILES[tile_name]
    u0 = (x0 + pad_px) / float(ATLAS_SIZE)
    u1 = (x1 - pad_px) / float(ATLAS_SIZE)
    v0 = (y0 + pad_px) / float(ATLAS_SIZE)
    v1 = (y1 - pad_px) / float(ATLAS_SIZE)
    return (u0 + max(0.0, min(1.0, u)) * (u1 - u0), v0 + max(0.0, min(1.0, v)) * (v1 - v0))


def hex_rgb(h):
    h = h.lstrip("#")
    return np.array([int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)], dtype=np.float32)


def decode_glyph_table():
    raw = zlib.decompress(base64.b64decode(GLYPH_B64))
    stride = (GLYPH_SIZE * GLYPH_SIZE) // 2
    table = {}
    for idx, ch in enumerate(GLYPH_CHARS):
        chunk = raw[idx * stride:(idx + 1) * stride]
        b = np.frombuffer(chunk, dtype=np.uint8)
        hi = (b >> 4) & 0x0F
        lo = b & 0x0F
        out = np.empty(GLYPH_SIZE * GLYPH_SIZE, dtype=np.float32)
        out[0::2] = hi / 15.0
        out[1::2] = lo / 15.0
        table[ch] = out.reshape(GLYPH_SIZE, GLYPH_SIZE)
    return table


GLYPHS = decode_glyph_table()


def blit_glyph(img_topdown, ch, x0, y0, size, color_rgb):
    """Blit a Chinese glyph from pre-baked bitmap table onto top-down RGB float array with bilinear resize."""
    if ch not in GLYPHS:
        return
    src = GLYPHS[ch]
    H, W = img_topdown.shape[:2]
    # Bilinear resample src (20x20) -> (size x size)
    yy = np.linspace(0, GLYPH_SIZE - 1, size, dtype=np.float32)
    xx = np.linspace(0, GLYPH_SIZE - 1, size, dtype=np.float32)
    iy0 = np.floor(yy).astype(np.int32)
    ix0 = np.floor(xx).astype(np.int32)
    iy1 = np.minimum(iy0 + 1, GLYPH_SIZE - 1)
    ix1 = np.minimum(ix0 + 1, GLYPH_SIZE - 1)
    fy = (yy - iy0)[:, None]
    fx = (xx - ix0)[None, :]
    g = (
        src[iy0[:, None], ix0[None, :]] * (1 - fy) * (1 - fx) +
        src[iy0[:, None], ix1[None, :]] * (1 - fy) * fx +
        src[iy1[:, None], ix0[None, :]] * fy * (1 - fx) +
        src[iy1[:, None], ix1[None, :]] * fy * fx
    )
    # Clip destination rectangle
    dx0, dy0 = max(0, int(x0)), max(0, int(y0))
    dx1, dy1 = min(W, int(x0) + size), min(H, int(y0) + size)
    if dx1 <= dx0 or dy1 <= dy0:
        return
    sx0, sy0 = dx0 - int(x0), dy0 - int(y0)
    alpha = g[sy0:sy0 + (dy1 - dy0), sx0:sx0 + (dx1 - dx0)][:, :, None]
    col = np.array(color_rgb, dtype=np.float32)[None, None, :]
    img_topdown[dy0:dy1, dx0:dx1] = img_topdown[dy0:dy1, dx0:dx1] * (1.0 - alpha) + col * alpha


# Crisp 5x7 ASCII bitmap font for numerals / CH-04 / 1F-7F
FONT_5X7 = {
    "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
    "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
    "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    "6": ["01110", "10000", "11110", "10001", "10001", "10001", "01110"],
    "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
    "C": ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    "H": ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    "F": ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
    ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
    "_": ["00000", "00000", "00000", "00000", "00000", "00000", "11111"],
}


def draw_ascii_text(img_td, text, x0, y0, scale, color_rgb, spacing=1):
    H, W = img_td.shape[:2]
    col = np.array(color_rgb, dtype=np.float32)
    cx = int(x0)
    for ch in text:
        if ch == " ":
            cx += 3 * scale
            continue
        bmp = FONT_5X7.get(ch)
        if bmp is None:
            cx += 4 * scale
            continue
        for r, row in enumerate(bmp):
            for c, bit in enumerate(row):
                if bit == "1":
                    yy0, yy1 = max(0, int(y0) + r * scale), min(H, int(y0) + (r + 1) * scale)
                    xx0, xx1 = max(0, cx + c * scale), min(W, cx + (c + 1) * scale)
                    if yy1 > yy0 and xx1 > xx0:
                        img_td[yy0:yy1, xx0:xx1] = col
        cx += (5 + spacing) * scale


def draw_stencil_digit(mask, digit, cx, cy, w, h):
    """Draw bold authentic high-res industrial stencil digit ('0','1','2','3','4') into float mask [0,1]."""
    H, W = mask.shape
    y, x = np.mgrid[0:H, 0:W]
    nx = (x - cx) / (w * 0.5)  # [-1, +1]
    ny = (y - cy) / (h * 0.5)  # [-1, +1] (-1 = top, +1 = bottom)
    d = np.zeros((H, W), dtype=np.float32)

    if digit == "0":
        outer = ((nx / 0.92) ** 2 + (ny / 0.96) ** 2) <= 1.0
        inner = ((nx / 0.42) ** 2 + (ny / 0.58) ** 2) <= 1.0
        d[outer & (~inner)] = 1.0
        # Classic vertical stencil bridge gap at top & bottom center!
        bridge = (np.abs(nx) < 0.085) & (np.abs(ny) > 0.55)
        d[bridge] = 0.0
    elif digit == "1":
        stem = (nx >= -0.22) & (nx <= 0.24) & (ny >= -0.94) & (ny <= 0.94)
        serif_top = (nx >= -0.58) & (nx <= 0.24) & (ny >= -0.94) & (ny <= -0.66)
        serif_bot = (nx >= -0.62) & (nx <= 0.62) & (ny >= 0.72) & (ny <= 0.94)
        d[stem | serif_top | serif_bot] = 1.0
    elif digit == "2":
        top_arc = ((nx / 0.88) ** 2 + ((ny + 0.42) / 0.54) ** 2 <= 1.0) & (((nx / 0.40) ** 2 + ((ny + 0.42) / 0.24) ** 2) > 1.0) & (ny <= -0.10)
        diag = (ny >= -0.28) & (ny <= 0.76) & (np.abs((nx + 0.78) - 1.48 * (0.76 - ny) / 1.04) < 0.25)
        bot_bar = (nx >= -0.84) & (nx <= 0.88) & (ny >= 0.66) & (ny <= 0.94)
        d[top_arc | diag | bot_bar] = 1.0
        # Subtle stencil break
        d[(np.abs(nx + 0.05) < 0.07) & (ny < -0.55)] = 0.0
    elif digit == "3":
        # Open crisp industrial stencil "3" (wide open left mouth -> NEVER reads as "8"!)
        top_bar = (nx >= -0.78) & (nx <= 0.72) & (ny >= -0.94) & (ny <= -0.66)
        mid_bar = (nx >= -0.28) & (nx <= 0.68) & (ny >= -0.14) & (ny <= 0.14)
        bot_bar = (nx >= -0.78) & (nx <= 0.72) & (ny >= 0.66) & (ny <= 0.94)
        right_top = (nx >= 0.34) & (nx <= 0.84) & (ny >= -0.84) & (ny <= -0.02)
        right_bot = (nx >= 0.34) & (nx <= 0.84) & (ny >= 0.02) & (ny <= 0.84)
        d[top_bar | mid_bar | bot_bar | right_top | right_bot] = 1.0
        # Crisp stencil bridges separating bars from right stems
        d[(nx >= 0.22) & (nx <= 0.34) & (np.abs(ny) < 0.78)] = 0.0
        # Bevel right outer corners cleanly
        d[((nx - 0.56) ** 2 + (ny + 0.80) ** 2 > 0.12) & (nx > 0.60) & (ny < -0.74)] = 0.0
        d[((nx - 0.56) ** 2 + (ny - 0.80) ** 2 > 0.12) & (nx > 0.60) & (ny > 0.74)] = 0.0
    elif digit == "4":
        vert = (nx >= 0.12) & (nx <= 0.52) & (ny >= -0.94) & (ny <= 0.94)
        hbar = (nx >= -0.86) & (nx <= 0.84) & (ny >= 0.14) & (ny <= 0.42)
        diag = (ny >= -0.94) & (ny <= 0.26) & (np.abs((nx + 0.78) - 1.02 * (0.26 - ny) / 1.20) < 0.22)
        d[vert | hbar | diag] = 1.0
        # Stencil bridge cleanly separating diagonal & vertical stem
        d[(nx >= 0.02) & (nx <= 0.13) & (ny >= -0.94) & (ny <= 0.12)] = 0.0

    # Light box-blur antialias pass
    acc = d.copy()
    acc[1:, :] += d[:-1, :]
    acc[:-1, :] += d[1:, :]
    acc[:, 1:] += d[:, :-1]
    acc[:, :-1] += d[:, 1:]
    mask[:] = np.maximum(mask, np.clip(acc / 5.0, 0.0, 1.0))


def smooth_noise_periodic(h, w, seed_off=0):
    rng = np.random.default_rng(SEED + seed_off)
    y, x = np.mgrid[0:h, 0:w]
    ux = (x / float(w)) * 2.0 * math.pi
    uy = (y / float(h)) * 2.0 * math.pi
    acc = np.full((h, w), 0.5, dtype=np.float32)
    for fx, fy, amp in [(1, 1, 0.14), (2, 1, 0.10), (1, 3, 0.09), (3, 2, 0.07), (5, 4, 0.05), (7, 6, 0.03)]:
        p1, p2 = rng.uniform(0, 6.28, 2)
        acc += amp * np.sin(ux * fx + p1) * np.cos(uy * fy + p2)
    return np.clip(acc, 0.0, 1.0)


def paint_face_tile(w=192, h=192):
    """Paint pale tired 22yo East Asian male face tile (top-down RGB array, matches approved Round-3 turnaround!)."""
    u = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]
    v = np.linspace(1.0, 0.0, h, dtype=np.float32)[:, None]  # top=1.0, bot=0.0
    n1 = smooth_noise_periodic(h, w, 10)
    base = np.array([218.0, 191.0, 171.0], dtype=np.float32)
    rgb = np.zeros((h, w, 3), dtype=np.float32)
    for c in range(3):
        rgb[:, :, c] = base[c] + (n1 - 0.5) * 10.0

    def g2(u0, v0, su, sv):
        du = np.minimum(np.abs(u - u0), 1.0 - np.abs(u - u0))
        return np.exp(-0.5 * ((du / su) ** 2 + ((v - v0) / sv) ** 2))

    # Subtle cheek/nose/ear warmth & neck/temple shadow
    warm = np.array([202.0, 160.0, 144.0], dtype=np.float32)
    wm = 0.18 * g2(0.50, 0.455, 0.028, 0.032) + 0.14 * g2(0.415, 0.495, 0.045, 0.045) + 0.14 * g2(0.585, 0.495, 0.045, 0.045)
    cool = np.array([186.0, 164.0, 152.0], dtype=np.float32)
    cm = np.clip(0.24 * np.clip((0.22 - v) / 0.14, 0.0, 1.0), 0.0, 0.30)
    for c in range(3):
        rgb[:, :, c] = rgb[:, :, c] * (1 - wm) + warm[c] * wm
        rgb[:, :, c] = rgb[:, :, c] * (1 - cm) + cool[c] * cm

    # Nose bridge contour shading
    nsh = np.array([182.0, 155.0, 139.0], dtype=np.float32)
    nm = np.clip(0.24 * g2(0.478, 0.510, 0.010, 0.052) + 0.24 * g2(0.522, 0.510, 0.010, 0.052), 0.0, 0.30)
    for c in range(3):
        rgb[:, :, c] = rgb[:, :, c] * (1 - nm) + nsh[c] * nm

    # Calm tired East Asian almond eyes (~1 eye-width apart, eu = 0.5 +- 0.066) + subtle dark under-eye circles
    EYE_DU, EYE_V = 0.066, 0.578
    circ_col = np.array([138.0, 118.0, 122.0], dtype=np.float32)
    for side in (-1.0, 1.0):
        eu = 0.5 + side * EYE_DU
        du = u - eu
        under = np.exp(-0.5 * ((du / 0.030) ** 2 + ((v - (EYE_V - 0.023)) / 0.014) ** 2))
        orb = np.exp(-0.5 * (((u - (0.5 + side * 0.036)) / 0.016) ** 2 + ((v - 0.580) / 0.018) ** 2))
        m_c = np.clip(0.52 * under + 0.22 * orb, 0.0, 0.56)
        for c in range(3):
            rgb[:, :, c] = rgb[:, :, c] * (1 - m_c) + circ_col[c] * m_c

        ex = (u - eu) * side / 0.032
        t_cl = np.clip(ex, -1.0, 1.0)
        ey_c = EYE_V + 0.0020 * t_cl
        y_up = ey_c + 0.0125 * np.power(np.clip(1.0 - t_cl * t_cl, 0.0, 1.0), 0.72) * (1.0 - 0.14 * t_cl)
        y_lo = ey_c - 0.0092 * np.power(np.clip(1.0 - t_cl * t_cl, 0.0, 1.0), 0.85) * (1.0 + 0.10 * t_cl)
        ap = np.clip((1.0 - np.abs(ex)) / 0.12, 0.0, 1.0) * np.clip((y_up - v) / 0.003, 0.0, 1.0) * np.clip((v - y_lo) / 0.003, 0.0, 1.0)

        # Shaded sclera + dark brown iris + upper-lid shadow + catchlight
        scl = np.zeros((h, w, 3), dtype=np.float32)
        lid_sh = 0.60 + 0.40 * np.power(np.clip((y_up - v) / 0.010, 0.0, 1.0), 0.65)
        scl[:, :, 0], scl[:, :, 1], scl[:, :, 2] = 222.0 * lid_sh, 217.0 * lid_sh, 212.0 * lid_sh
        ir = np.sqrt(((u - eu) / 0.0145) ** 2 + ((v - (EYE_V + 0.001)) / 0.0115) ** 2)
        in_ir = np.clip((1.0 - ir) / 0.14, 0.0, 1.0)
        scl[:, :, 0] = scl[:, :, 0] * (1 - in_ir) + 56.0 * in_ir
        scl[:, :, 1] = scl[:, :, 1] * (1 - in_ir) + 38.0 * in_ir
        scl[:, :, 2] = scl[:, :, 2] * (1 - in_ir) + 30.0 * in_ir
        in_p = np.clip((0.46 - ir) / 0.12, 0.0, 1.0)
        for c in range(3):
            scl[:, :, c] = scl[:, :, c] * (1 - in_p) + 14.0 * in_p
        cl = np.exp(-(((u - (eu - 0.004)) / 0.004) ** 2 + ((v - (EYE_V + 0.003)) / 0.0035) ** 2))
        for c in range(3):
            scl[:, :, c] = np.clip(scl[:, :, c] + 190.0 * cl, 0, 255)
            rgb[:, :, c] = rgb[:, :, c] * (1 - ap) + scl[:, :, c] * ap

        # Upper lash & tapered natural masculine eyebrow
        lash = np.clip((1.05 - np.abs(ex)) / 0.2, 0.0, 1.0) * np.exp(-0.5 * (((v - (y_up + 0.001)) / 0.0032) ** 2))
        for c, lc in enumerate((28.0, 24.0, 23.0)):
            rgb[:, :, c] = rgb[:, :, c] * (1 - 0.85 * lash) + lc * (0.85 * lash)

        # Tapered brow arch
        t_b = (u - (0.5 + side * 0.026)) * side / 0.080
        b_valid = (t_b >= 0.0) & (t_b <= 1.0)
        t_bc = np.clip(t_b, 0.0, 1.0)
        bv = np.where(t_bc < 0.65, 0.618 + 0.011 * np.sin((t_bc / 0.65) * math.pi * 0.5),
                      0.629 - 0.013 * ((np.maximum(0.0, t_bc - 0.65) / 0.35) ** 1.4))
        b_th = 0.0045 + 0.0045 * (1.0 - 0.65 * (t_bc ** 1.5))
        b_env = np.clip(t_bc / 0.14, 0.0, 1.0) * np.clip((1.0 - t_bc) / 0.26, 0.0, 1.0)
        brow_m = np.where(b_valid, b_env * np.exp(-0.5 * (((v - bv) / b_th) ** 2)), 0.0)
        for c, bc in enumerate((30.0, 26.0, 25.0)):
            rgb[:, :, c] = rgb[:, :, c] * (1 - 0.82 * brow_m) + bc * (0.82 * brow_m)

    # Neutral restrained muted male lips (under mask when worn, clean when mask toggled off!)
    du_m = u - 0.5
    m_win = np.exp(-((du_m / 0.044) ** 4))
    lip_m = m_win * np.exp(-0.5 * (((v - 0.358) / 0.011) ** 2)) * 0.62
    seam_m = m_win * np.exp(-0.5 * (((v - 0.358) / 0.003) ** 2)) * 0.70
    for c, (lc, sc) in enumerate(zip((168.0, 122.0, 116.0), (92.0, 64.0, 62.0))):
        rgb[:, :, c] = rgb[:, :, c] * (1 - lip_m) + lc * lip_m
        rgb[:, :, c] = rgb[:, :, c] * (1 - seam_m) + sc * seam_m

    # Scalp shadow strictly high under hair cap
    ang = np.abs(u - 0.5) * 2.0
    hl_v = np.where(ang < 0.32, 0.84 - 0.04 * ((ang / 0.32) ** 2),
                    np.where(ang < 0.58, 0.80 - 0.10 * ((ang - 0.32) / 0.26),
                             0.70 - 0.30 * np.clip((ang - 0.58) / 0.26, 0.0, 1.0)))
    sc_m = np.clip((v - hl_v) / 0.05, 0.0, 1.0)
    for c, sc in enumerate((32.0, 34.0, 38.0)):
        rgb[:, :, c] = rgb[:, :, c] * (1 - 0.88 * sc_m) + sc * (0.88 * sc_m)
    return rgb


def generate_variant_atlas(variant_key):
    """Build complete 512x512 RGB uint8 atlas (top-down numpy array) for variant 01/02/03/04 — ZERO PIL!"""
    vspec = VARIANTS[variant_key]
    atlas = np.full((ATLAS_SIZE, ATLAS_SIZE, 3), 128.0, dtype=np.float32)

    def put_tile(name, tile_topdown):
        """Place top-down tile (row 0 = top, row h-1 = bottom) into bottom-up tile coords of top-down atlas."""
        x0, y0, x1, y1 = ATLAS_TILES[name]
        # Convert bottom-up y0..y1 to top-down row indices
        ry0 = ATLAS_SIZE - y1
        ry1 = ATLAS_SIZE - y0
        atlas[ry0:ry1, x0:x1] = tile_topdown

    def make_canvas(w, h, hex_col, seed_off, weave_amp=7.0):
        base = hex_rgb(hex_col)
        y, x = np.mgrid[0:h, 0:w]
        w1 = 0.5 + 0.5 * np.sin((x / float(w)) * 2.0 * math.pi * (w * 0.25))
        w2 = 0.5 + 0.5 * np.sin((y / float(h)) * 2.0 * math.pi * (h * 0.25))
        mot = smooth_noise_periodic(h, w, seed_off)
        arr = np.zeros((h, w, 3), dtype=np.float32)
        d = (mot - 0.5) * 18.0 + (0.5 * (w1 + w2) - 0.5) * weave_amp
        for c in range(3):
            arr[:, :, c] = base[c] + d
        return arr, 0.5 * (w1 + w2), mot

    # 1. Face tile (192x192)
    put_tile("face", paint_face_tile(192, 192))

    # 2. Vest Back + Large Crisp White Stencil "01".."04" (#E6E2D6) (192x192)
    vb, weave_vb, mot_vb = make_canvas(192, 192, vspec["vest"], 200, weave_amp=8.0)
    st_mask = np.zeros((192, 192), dtype=np.float32)
    num_str = vspec["num"]
    # High upper-back placement (y_topdown center = 52 -> v ~ 0.73 -> z ~ 1.29m, strictly ABOVE diagonal crossbody strap!)
    draw_stencil_digit(st_mask, num_str[0], cx=72.0, cy=52.0, w=40.0, h=58.0)
    draw_stencil_digit(st_mask, num_str[1], cx=120.0, cy=52.0, w=40.0, h=58.0)
    st_rgb = hex_rgb("#E6E2D6")
    st_alpha = np.clip(st_mask * (0.91 + 0.09 * weave_vb), 0.0, 0.97)[:, :, None]
    vb = vb * (1.0 - st_alpha) + st_rgb[None, None, :] * st_alpha
    # Dashed bottom hem stitch
    trim_col = hex_rgb(vspec["trim"])
    for sx in range(6, 186, 8):
        vb[182:184, sx:sx + 4] = trim_col
    put_tile("vest_back", vb)

    # 3. Standalone 1999 Thick Cotton Gauze Face Mask (#D4CFC2) (128x128)
    mk, _, _ = make_canvas(128, 128, "#D4CFC2", 310, weave_amp=10.0)
    # Subtle dusty wear along nose bridge & perimeter + bound stitched border + 3x3 quilting seams
    y, x = np.mgrid[0:128, 0:128]
    nw = np.exp(-(((x - 64.0) / 24.0) ** 2 + ((y - 30.0) / 20.0) ** 2))
    mk[:, :, 0] -= nw * 7.0
    mk[:, :, 1] -= nw * 8.5
    mk[:, :, 2] -= nw * 11.0
    hem = (x < 9) | (x > 118) | (y < 9) | (y > 118)
    mk[hem] *= 0.96
    st_c = np.array([162.0, 156.0, 142.0], dtype=np.float32)
    for k in range(10, 118, 6):
        mk[10:12, k:k + 3] = st_c
        mk[116:118, k:k + 3] = st_c
        mk[k:k + 3, 10:12] = st_c
        mk[k:k + 3, 116:118] = st_c
    # Subtle 3x3 quilting lines
    q_c = np.array([178.0, 172.0, 158.0], dtype=np.float32)
    for q in (44, 84):
        for k in range(14, 114, 8):
            mk[q:q + 1, k:k + 4] = q_c
            mk[k:k + 4, q:q + 1] = q_c
    put_tile("face_mask", mk)

    # 4. Armband (64x64) & Vest Front (64x64)
    ab, _, _ = make_canvas(64, 64, vspec["armband"], 410, weave_amp=8.0)
    ab[4:6, :] *= 0.85
    ab[58:60, :] *= 0.85
    put_tile("armband", ab)
    vf, _, _ = make_canvas(64, 64, vspec["vest"], 420, weave_amp=8.0)
    put_tile("vest_front", vf)

    # 5. Clipboard Aged Yellowed Paper ("夜间抄表与巡楼守则" + 1F-7F table) (176x240)
    cp, _, _ = make_canvas(176, 240, "#E4D7BA", 510, weave_amp=3.0)
    y, x = np.mgrid[0:240, 0:176]
    stain = np.exp(-(((x - 148.0) / 34.0) ** 2 + ((y - 210.0) / 34.0) ** 2))
    cp[:, :, 0] -= stain * 14.0
    cp[:, :, 1] -= stain * 20.0
    cp[:, :, 2] -= stain * 30.0
    ink = np.array([22.0, 24.0, 28.0], dtype=np.float32)
    red_ink = np.array([154.0, 44.0, 36.0], dtype=np.float32)
    # Outer printed frame (leaving top 28px clear for metal clip!)
    cp[28:30, 10:166] = ink
    cp[230:232, 10:166] = ink
    cp[28:232, 10:12] = ink
    cp[28:232, 164:166] = ink
    # Exact sharp title: 夜间抄表与巡楼守则
    title = "夜间抄表与巡楼守则"
    tx = 16
    for ch in title:
        blit_glyph(cp, ch, tx, 36, 16, ink)
        tx += 16
    # Red accent rule
    cp[55:57, 15:161] = red_ink
    # Table (headers + 7 floor rows)
    ty0, row_h = 64, 18
    cols = [15, 42, 108, 140, 161]
    cp[ty0:ty0 + row_h, cols[0]:cols[-1]] = np.array([204.0, 191.0, 164.0], dtype=np.float32)
    for r in range(9):
        ry = ty0 + r * row_h
        cp[ry:ry + 2 if r in (0, 1, 8) else ry + 1, cols[0]:cols[-1]] = ink
    for cx in cols:
        cp[ty0:ty0 + 8 * row_h + 1, cx:cx + 1] = ink
    # Column header glyphs (100% characters in GLYPH_CHARS -> ZERO missing glyphs!)
    blit_glyph(cp, "楼", 17, ty0 + 3, 11, ink)
    blit_glyph(cp, "层", 28, ty0 + 3, 11, ink)
    for i, ch in enumerate("抄表核销"):
        blit_glyph(cp, ch, 48 + i * 14, ty0 + 3, 12, ink)
    blit_glyph(cp, "读", 112, ty0 + 3, 11, ink)
    blit_glyph(cp, "数", 124, ty0 + 3, 11, ink)
    blit_glyph(cp, "核", 142, ty0 + 3, 10, ink)
    blit_glyph(cp, "销", 151, ty0 + 3, 10, ink)
    # 7 Floor rows (1F-7F) with clean readings & checkboxes (1F/2F checked!)
    for idx in range(7):
        ry = ty0 + (idx + 1) * row_h
        draw_ascii_text(cp, f"{idx + 1}F", 21, ry + 5, 1, ink)
        row_chars = "总闸表" if idx == 0 else ("顶层总表" if idx == 6 else "户表核销")
        for ci, ch in enumerate(row_chars):
            blit_glyph(cp, ch, 47 + ci * 13, ry + 3, 11, ink)
        if idx < 2:
            draw_ascii_text(cp, "0418" if idx == 0 else "0395", 111, ry + 5, 1, (44, 62, 92))
        else:
            cp[ry + 12:ry + 13, 112:136] = (90, 90, 90)
        # Checkbox
        bx, by = 147, ry + 5
        cp[by:by + 8, bx:bx + 1] = ink
        cp[by:by + 8, bx + 7:bx + 8] = ink
        cp[by:by + 1, bx:bx + 8] = ink
        cp[by + 7:by + 8, bx:bx + 8] = ink
        if idx < 2:
            cp[by + 4:by + 6, bx + 2:bx + 4] = red_ink
            cp[by + 2:by + 5, bx + 4:bx + 6] = red_ink
    # Bottom rule lines (100% characters in GLYPH_CHARS!)
    for li, rstr in enumerate(["守则：楼层核销", "城南供电所·CH-04"]):
        rx = 16
        for ch in rstr:
            if ch in GLYPHS:
                blit_glyph(cp, ch, rx, 211 + li * 10, 9, (46, 48, 52))
                rx += 9
            else:
                draw_ascii_text(cp, ch, rx, 212 + li * 10, 1, (46, 48, 52))
                rx += 6
    put_tile("clip_paper", cp)

    # 6. Work Badge ("城南供电所", STRICTLY BLANK "姓名：") (96x128)
    bd = np.full((128, 96, 3), 210.0, dtype=np.float32)  # frosted PVC border
    bd[2:126, 2:94] = np.array([172.0, 176.0, 178.0], dtype=np.float32)
    bd[8:120, 7:89] = np.array([234.0, 228.0, 212.0], dtype=np.float32)  # aged paper card
    bd[9:36, 8:88] = np.array([34.0, 56.0, 86.0], dtype=np.float32)      # dark bureau blue header
    bd[36:39, 8:88] = np.array([154.0, 56.0, 48.0], dtype=np.float32)    # red accent bar
    # Header: 城南供电所
    for i, ch in enumerate("城南供电所"):
        blit_glyph(bd, ch, 12 + i * 15, 14, 15, (240, 238, 230))
    # Grey ID portrait silhouette box on left
    bd[48:90, 12:38] = np.array([176.0, 180.0, 184.0], dtype=np.float32)
    bd[48:50, 12:38] = (92, 96, 102)
    bd[88:90, 12:38] = (92, 96, 102)
    bd[48:90, 12:14] = (92, 96, 102)
    bd[48:90, 36:38] = (92, 96, 102)
    # Portrait head/shoulders
    yy, xx = np.mgrid[0:128, 0:96]
    bd[((xx - 25) ** 2 + (yy - 62) ** 2) <= 42] = np.array([116.0, 120.0, 126.0], dtype=np.float32)
    bd[(((xx - 25) / 11.0) ** 2 + ((yy - 88) / 15.0) ** 2 <= 1.0) & (yy < 88)] = np.array([92.0, 98.0, 106.0], dtype=np.float32)
    # Fields on right — 姓名： STRICTLY BLANK!
    blit_glyph(bd, "姓", 42, 48, 12, (28, 30, 34))
    blit_glyph(bd, "名", 54, 48, 12, (28, 30, 34))
    blit_glyph(bd, "：", 65, 48, 10, (28, 30, 34))
    bd[61:63, 70:85] = (46, 48, 52)  # BLANK underline!
    # 编号：01/02/03/04
    blit_glyph(bd, "编", 42, 72, 12, (28, 30, 34))
    blit_glyph(bd, "号", 54, 72, 12, (28, 30, 34))
    draw_ascii_text(bd, vspec["num"], 68, 75, 1, hex_rgb(vspec["vest"]))
    bd[86:87, 67:85] = (90, 92, 96)
    bd[102:103, 14:82] = (158, 154, 144)
    put_tile("work_badge", bd)

    # 7. CH-04 Radio Front Panel (96x128)
    rd, _, _ = make_canvas(96, 128, "#272B30", 610, weave_amp=4.0)
    rd[10:56, 10:86] = np.array([30.0, 33.0, 38.0], dtype=np.float32)
    for sy in range(14, 54, 4):
        rd[sy:sy + 2, 15:81] = np.array([14.0, 16.0, 18.0], dtype=np.float32)
    # Red TX indicator LED
    rd[62:66, 16:20] = np.array([162.0, 44.0, 38.0], dtype=np.float32)
    # Cream CH-04 label plate
    rd[70:98, 10:86] = np.array([226.0, 218.0, 196.0], dtype=np.float32)
    rd[70:76, 10:86] = np.array([42.0, 54.0, 68.0], dtype=np.float32)
    draw_ascii_text(rd, "CH-04", 19, 80, 2, (22, 24, 28), spacing=1)
    # Lower keypad buttons
    for bx in (14, 39, 64):
        rd[106:117, bx:bx + 18] = np.array([50.0, 54.0, 60.0], dtype=np.float32)
    put_tile("radio_front", rd)

    # 8. Seamless Dark-Blue Jacket Twill (#202C38) & Weathered Pants (#252A30) & Wood Board
    jk, _, _ = make_canvas(112, 128, "#202C38", 710, weave_amp=4.0)
    put_tile("jacket", jk)
    pt, _, _ = make_canvas(112, 128, "#252A30", 720, weave_amp=4.0)
    put_tile("pants", pt)

    # Wood clipboard board (112x64)
    yw, xw = np.mgrid[0:64, 0:112]
    mw = smooth_noise_periodic(64, 112, 730)
    rings = 0.5 + 0.5 * np.sin(xw * 0.42 + mw * 6.0)
    wd = np.zeros((64, 112, 3), dtype=np.float32)
    c_dk, c_lt = np.array([82.0, 56.0, 36.0]), np.array([120.0, 88.0, 58.0])
    for c in range(3):
        wd[:, :, c] = c_dk[c] * (1 - rings) + c_lt[c] * rings
    put_tile("clip_wood", wd)

    # 9. Hair (128x80), Shirt (48x64), Mask Strap (48x64), Khaki Crossbody Strap (48x64)
    yh, xh = np.mgrid[0:80, 0:128]
    strands = 0.5 + 0.35 * np.sin(xh * 1.6 + np.sin(yh * 0.15)) + 0.15 * smooth_noise_periodic(80, 128, 740)
    hr = np.zeros((80, 128, 3), dtype=np.float32)
    for c, bc in enumerate((28.0, 30.0, 34.0)):
        hr[:, :, c] = bc + (strands - 0.5) * 20.0
    put_tile("hair", hr)

    sh, _, _ = make_canvas(48, 64, "#CFD2D4", 750, weave_amp=4.0)
    put_tile("shirt", sh)
    ms, _, _ = make_canvas(48, 64, "#CFC9BA", 760, weave_amp=5.0)
    put_tile("mask_strap", ms)
    ks, _, _ = make_canvas(48, 64, "#92866D", 770, weave_amp=12.0)
    ks[:, :5] *= 0.86
    ks[:, -5:] *= 0.86
    put_tile("khaki_strap", ks)

    # 10. Vintage Iron-Shell Flashlight Barrel (brushed metal + subtle dark chips + tiny rust flecks) (128x128)
    yf, xf = np.mgrid[0:128, 0:128]
    mf = smooth_noise_periodic(128, 128, 810)
    mf2 = smooth_noise_periodic(128, 128, 825)
    brush = 0.5 + 0.5 * np.sin(yf * 1.4 + mf * 3.0)
    fl = np.zeros((128, 128, 3), dtype=np.float32)
    for c, bc in enumerate((136.0, 141.0, 146.0)):
        fl[:, :, c] = bc + (brush - 0.5) * 18.0 + (mf - 0.5) * 26.0
    chips = np.clip((mf - 0.72) * 9.0, 0.0, 1.0)[:, :, None]
    rust = np.clip((mf2 - 0.76) * 11.0, 0.0, 1.0)[:, :, None]
    fl = fl * (1 - 0.72 * chips) + np.array([62.0, 66.0, 72.0])[None, None, :] * (0.72 * chips)
    fl = fl * (1 - 0.80 * rust) + np.array([118.0, 68.0, 42.0])[None, None, :] * (0.80 * rust)
    put_tile("fl_metal", fl)

    # 11. Compact Material Swatch Tiles
    swatches = {
        "vest_trim":     vspec["trim"],
        "jacket_cuff":   "#2B3946",
        "skin_plain":    "#D8BCAA",
        "fl_red_switch": "#BD2A25",
        "fl_gunmetal":   "#33373D",
        "steel":         "#8A9096",
        "brass":         "#8F7A52",
        "fl_lens":       "#D4DCE0",
        "fl_track":      "#1E2024",
        "button":        "#22252A",
        "fl_reflector":  "#C8CED2",
        "paper_back":    "#DFD5BC",
        "shoe_leather":  "#222326",
        "shoe_sole":     "#17181A",
        "radio_body":    "#272B30",
        "radio_rubber":  "#1B1D20",
    }
    for sidx, (sname, shex) in enumerate(swatches.items()):
        x0, y0, x1, y1 = ATLAS_TILES[sname]
        sw, _, _ = make_canvas(x1 - x0, y1 - y0, shex, 850 + sidx * 7, weave_amp=5.0)
        put_tile(sname, sw)

    return np.clip(atlas, 0, 255).astype(np.uint8)


def create_blender_image_from_rgb(name, rgb_topdown):
    """Create a Blender Image directly from a top-down uint8 RGB NumPy array (ZERO PIL!)."""
    H, W = rgb_topdown.shape[:2]
    img = bpy.data.images.new(name=name, width=W, height=H, alpha=False, float_buffer=False)
    # CRITICAL in Blender 4.5: set colorspace BEFORE foreach_set (changing it after wipes the unpacked buffer!)
    img.colorspace_settings.name = "sRGB"
    rgba = np.ones((H, W, 4), dtype=np.float32)
    rgba[:, :, :3] = rgb_topdown[::-1, :, :] / 255.0
    img.pixels.foreach_set(rgba.ravel())
    img.update()
    return img


def save_variant_pngs():
    """Generate & save 512x512 variant PNGs (02/03/04) to public/models/textures/ and return packed 01 Blender image."""
    OUT_TEX_DIR.mkdir(parents=True, exist_ok=True)
    img_01 = None
    for vkey in ("01", "02", "03", "04"):
        rgb = generate_variant_atlas(vkey)
        bimg = create_blender_image_from_rgb(f"char_chenmo_variant_{vkey}", rgb)
        if vkey == "01":
            bimg.pack()
            img_01 = bimg
        else:
            out_p = OUT_TEX_DIR / f"char_chenmo_variant_{vkey}.png"
            bimg.filepath_raw = str(out_p)
            bimg.file_format = "PNG"
            bimg.save()
            bpy.data.images.remove(bimg)
            print(f"[Atlas] Saved {out_p} ({out_p.stat().st_size} bytes)")
    return img_01


def create_shared_materials(atlas_img):
    """All materials share the SINGLE 512x512 packed atlas image (zero texture duplication, instant 02-04 swap!)."""
    def make_mat(name, rough, metallic=0.0, spec=0.20):
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Roughness"].default_value = rough
        bsdf.inputs["Metallic"].default_value = metallic
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = spec
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = atlas_img
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
        return mat

    return {
        "skin":   make_mat("Mat_ChenMo_Skin",    rough=0.66, metallic=0.0, spec=0.22),
        "hair":   make_mat("Mat_ChenMo_Hair",    rough=0.62, metallic=0.0, spec=0.20),
        "mask":   make_mat("Mat_ChenMo_Mask",    rough=0.92, metallic=0.0, spec=0.08),
        "cloth":  make_mat("Mat_ChenMo_Cloth",   rough=0.88, metallic=0.0, spec=0.12),
        "shoe":   make_mat("Mat_ChenMo_Shoe",    rough=0.58, metallic=0.0, spec=0.26),
        "prop":   make_mat("Mat_ChenMo_Prop",    rough=0.68, metallic=0.0, spec=0.22),
        "metal":  make_mat("Mat_ChenMo_Metal",   rough=0.38, metallic=0.80, spec=0.50),
    }


# =====================================================================
# LOW-POLY ORGANIC GEOMETRY UTILITIES (STRICTLY < 15,000 TRIS TOTAL!)
# =====================================================================
def interp_curve(val, knots):
    if val <= knots[0][0]:
        return knots[0][1]
    for k in range(len(knots) - 1):
        x0, y0 = knots[k]
        x1, y1 = knots[k + 1]
        if x0 <= val <= x1:
            t = (val - x0) / max(1e-6, (x1 - x0))
            t = t * t * (3.0 - 2.0 * t)
            return y0 * (1 - t) + y1 * t
    return knots[-1][1]


def bm_add_loft(bm, uv_layer, rings, tile_name, mat_idx=0, closed_u=True, cap_start=False, cap_end=False):
    n_rings = len(rings)
    n_seg = len(rings[0])
    bm_rings = [[bm.verts.new(p) for p in r] for r in rings]
    for i in range(n_rings - 1):
        v0, v1 = i / max(1, n_rings - 1), (i + 1) / max(1, n_rings - 1)
        for j in range(n_seg if closed_u else n_seg - 1):
            jn = (j + 1) % n_seg
            u0, u1 = j / float(n_seg), (j + 1) / float(n_seg)
            try:
                f = bm.faces.new((bm_rings[i][j], bm_rings[i][jn], bm_rings[i + 1][jn], bm_rings[i + 1][j]))
                f.material_index = mat_idx
                f.loops[0][uv_layer].uv = tile_uv(tile_name, u0, v0)
                f.loops[1][uv_layer].uv = tile_uv(tile_name, u1, v0)
                f.loops[2][uv_layer].uv = tile_uv(tile_name, u1, v1)
                f.loops[3][uv_layer].uv = tile_uv(tile_name, u0, v1)
            except ValueError:
                pass
    c_uv = tile_uv(tile_name, 0.5, 0.5)
    if cap_start and closed_u:
        vc = bm.verts.new(sum(rings[0], Vector((0, 0, 0))) / len(rings[0]))
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            try:
                f = bm.faces.new((vc, bm_rings[0][jn], bm_rings[0][j]))
                f.material_index = mat_idx
                for l in f.loops:
                    l[uv_layer].uv = c_uv
            except ValueError:
                pass
    if cap_end and closed_u:
        vc = bm.verts.new(sum(rings[-1], Vector((0, 0, 0))) / len(rings[-1]))
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            try:
                f = bm.faces.new((vc, bm_rings[-1][j], bm_rings[-1][jn]))
                f.material_index = mat_idx
                for l in f.loops:
                    l[uv_layer].uv = c_uv
            except ValueError:
                pass


def bm_add_ribbon(bm, uv_layer, pts, widths, thick, tile_name, mat_idx=0, normals=None, closed_loop=False):
    rings = []
    n = len(pts)
    for i in range(n):
        p = Vector(pts[i])
        if closed_loop:
            t = (Vector(pts[(i + 1) % n]) - Vector(pts[(i - 1) % n])).normalized()
        elif i == 0:
            t = (Vector(pts[1]) - p).normalized()
        elif i == n - 1:
            t = (p - Vector(pts[-2])).normalized()
        else:
            t = (Vector(pts[i + 1]) - Vector(pts[i - 1])).normalized()
        if normals is not None:
            nrm = Vector(normals[i]).normalized()
        else:
            nrm = Vector((p.x, p.y, 0.0))
            nrm = nrm.normalized() if nrm.length > 1e-4 else Vector((0, 1, 0))
        side = t.cross(nrm)
        side = side.normalized() if side.length > 1e-4 else Vector((1, 0, 0))
        nrm = side.cross(t).normalized()
        w, h = widths[i] * 0.5, thick * 0.5
        prof = [(-w, -h), (w, -h), (w, h), (-w, h)]
        rings.append([p + side * sx + nrm * sy for (sx, sy) in prof])
    if closed_loop:
        rings.append(rings[0])
        bm_add_loft(bm, uv_layer, rings, tile_name, mat_idx, closed_u=True, cap_start=False, cap_end=False)
    else:
        bm_add_loft(bm, uv_layer, rings, tile_name, mat_idx, closed_u=True, cap_start=True, cap_end=True)


def bm_add_box(bm, uv_layer, center, size, rot_euler, tile_name, mat_idx=0, front_tile=None):
    """Add oriented low-poly box directly into bmesh. If front_tile is set, maps -Y face 1:1 to front_tile."""
    sx, sy, sz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
    m = Matrix.Translation(Vector(center)) @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    corners = [
        m @ Vector((-sx, -sy, -sz)), m @ Vector((sx, -sy, -sz)),
        m @ Vector((sx, -sy, sz)),   m @ Vector((-sx, -sy, sz)),
        m @ Vector((-sx, sy, -sz)),  m @ Vector((sx, sy, -sz)),
        m @ Vector((sx, sy, sz)),    m @ Vector((-sx, sy, sz)),
    ]
    vs = [bm.verts.new(c) for c in corners]
    # Faces: Front(-Y), Back(+Y), Left(-X), Right(+X), Top(+Z), Bottom(-Z)
    fspecs = [
        ((vs[0], vs[1], vs[2], vs[3]), front_tile if front_tile else tile_name, True),
        ((vs[5], vs[4], vs[7], vs[6]), tile_name, False),
        ((vs[4], vs[0], vs[3], vs[7]), tile_name, False),
        ((vs[1], vs[5], vs[6], vs[2]), tile_name, False),
        ((vs[3], vs[2], vs[6], vs[7]), tile_name, False),
        ((vs[4], vs[5], vs[1], vs[0]), tile_name, False),
    ]
    for fvs, tname, is_front in fspecs:
        f = bm.faces.new(fvs)
        f.material_index = mat_idx
        pad = 1.0 if (is_front and front_tile) else 3.0
        f.loops[0][uv_layer].uv = tile_uv(tname, 0.0, 0.0, pad)
        f.loops[1][uv_layer].uv = tile_uv(tname, 1.0, 0.0, pad)
        f.loops[2][uv_layer].uv = tile_uv(tname, 1.0, 1.0, pad)
        f.loops[3][uv_layer].uv = tile_uv(tname, 0.0, 1.0, pad)


def finalize_bmesh_object(name, bm, mat_list, col, smooth=True):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    for m in mat_list:
        obj.data.materials.append(m)
    if smooth:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()
    return obj


# =====================================================================
# ANATOMICAL EVALUATORS (EXACT APPROVED ROUND-3 SILHOUETTE!)
# =====================================================================
def head_z(v):
    return 1.385 + 0.300 * v + 0.021 * (v ** 3)


def eval_head_point(u, v):
    z = head_z(v)
    theta = (u - 0.5) * 2.0 * math.pi
    st, ct = math.sin(theta), math.cos(theta)
    front_w = max(0.0, ct)

    rx_neck = interp_curve(v, [(0.00, 0.052), (0.12, 0.048), (0.24, 0.047), (0.30, 0.050)])
    rx_head = interp_curve(v, [
        (0.24, 0.042), (0.28, 0.048), (0.34, 0.058), (0.44, 0.067),
        (0.56, 0.071), (0.68, 0.074), (0.78, 0.074), (0.88, 0.065),
        (0.95, 0.045), (0.99, 0.018), (1.00, 0.001)
    ])
    tb = max(0.0, min(1.0, (v - 0.21) / 0.09))
    tb = tb * tb * (3 - 2 * tb)
    rx = rx_neck * (1 - tb) + rx_head * tb

    ry_f = interp_curve(v, [
        (0.00, 0.046), (0.14, 0.044), (0.21, 0.046), (0.255, 0.082), (0.285, 0.094),
        (0.33, 0.092), (0.365, 0.095), (0.43, 0.094), (0.55, 0.093), (0.635, 0.096),
        (0.76, 0.093), (0.87, 0.076), (0.95, 0.048), (0.99, 0.017), (1.00, 0.001)
    ])
    ry_b = interp_curve(v, [
        (0.00, 0.062), (0.14, 0.058), (0.26, 0.064), (0.38, 0.080), (0.52, 0.098),
        (0.66, 0.104), (0.78, 0.098), (0.88, 0.078), (0.95, 0.048), (0.99, 0.017), (1.00, 0.001)
    ])
    y_shift = interp_curve(v, [(0.00, 0.014), (0.22, 0.010), (0.36, 0.005), (0.70, 0.004), (1.00, 0.008)])

    t_ov = max(0.0, min(1.0, (v - 0.30) / 0.32))
    sx_loc = math.copysign(abs(st) ** (1.0 - 0.10 * t_ov), st)
    cy_loc = math.copysign(abs(ct) ** (0.98 - 0.08 * t_ov), ct)
    chin_narrow = 1.0 - 0.34 * (front_w ** 1.1) * math.exp(-((v - 0.255) / 0.068) ** 2)
    x = rx * sx_loc * chin_narrow
    y = y_shift - (ry_f * cy_loc if ct >= 0 else ry_b * cy_loc)

    if 0.20 < v < 0.36:
        je = math.exp(-((v - 0.265) / 0.055) ** 2)
        z -= 0.0095 * (front_w ** 2.0) * je
        z += 0.0070 * ((abs(st) ** 1.6) * max(0.0, ct + 0.25)) * je

    du = u - 0.5
    y -= 0.0038 * math.exp(-((du / 0.105) ** 2 + ((v - 0.625) / 0.024) ** 2))
    for side in (-1.0, 1.0):
        eu = 0.5 + side * 0.066
        du_e = u - eu
        y += 0.0058 * math.exp(-((du_e / 0.040) ** 2 + ((v - 0.578) / 0.032) ** 2))
        y -= 0.0034 * math.exp(-((du_e / 0.024) ** 2 + ((v - 0.578) / 0.013) ** 2))
        y -= 0.0024 * math.exp(-((du_e / 0.028) ** 2 + ((v - 0.593) / 0.007) ** 2))
    if 0.415 < v < 0.60 and abs(du) < 0.075:
        t_br = max(0.0, min(1.0, (0.575 - v) / (0.575 - 0.452)))
        prof = (t_br ** 1.08) if v >= 0.452 else math.exp(-(((0.452 - v) / 0.015) ** 2))
        y -= 0.0185 * math.exp(-((du / (0.016 + 0.009 * t_br)) ** 2)) * prof
    y -= 0.0048 * math.exp(-((du / 0.040) ** 2 + ((v - 0.358) / 0.012) ** 2))
    y -= 0.0040 * math.exp(-((du / 0.032) ** 2 + ((v - 0.282) / 0.024) ** 2))
    return Vector((x, y + BODY_Y_CENTER_OFFSET, z))


def torso_section(z, extra=0.0, n_seg=22, apply_slope=False):
    rx = interp_curve(z, [
        (0.88, 0.172), (0.93, 0.168), (0.98, 0.158), (1.04, 0.148),
        (1.13, 0.155), (1.24, 0.166), (1.33, 0.178), (1.39, 0.172), (1.425, 0.112)
    ]) + extra
    ry_f = interp_curve(z, [
        (0.88, 0.110), (0.96, 0.105), (1.04, 0.097), (1.16, 0.104),
        (1.27, 0.110), (1.35, 0.098), (1.40, 0.076), (1.425, 0.060)
    ]) + extra
    ry_b = interp_curve(z, [
        (0.88, 0.116), (0.96, 0.107), (1.04, 0.097), (1.16, 0.105),
        (1.28, 0.113), (1.36, 0.104), (1.40, 0.084), (1.425, 0.066)
    ]) + extra
    y_c = interp_curve(z, [(0.88, 0.004), (1.04, 0.008), (1.28, 0.004), (1.425, 0.012)]) + BODY_Y_CENTER_OFFSET

    pts = []
    for j in range(n_seg):
        th = (j / float(n_seg)) * 2.0 * math.pi
        cx, sy = math.cos(th), math.sin(th)
        px = rx * math.copysign(abs(cx) ** 0.80, cx)
        py = y_c + (ry_b if sy >= 0 else ry_f) * math.copysign(abs(sy) ** 0.84, sy)
        pz = z
        if apply_slope and z > 1.335:
            t_s = (z - 1.335) / (1.425 - 1.335)
            pz -= 0.032 * t_s * (min(1.0, abs(px) / 0.175) ** 1.25)
        pts.append(Vector((px, py, pz)))
    return pts


def sample_vest_outer(x_target, z_val, is_back=True, extra_out=0.0):
    ring = torso_section(z_val, extra=0.0165 + extra_out, n_seg=36, apply_slope=True)
    if z_val > 1.27:
        t_sh = (z_val - 1.27) / (1.414 - 1.27)
        for p in ring:
            p.x *= (1.0 - 0.14 * (t_sh ** 1.2))
    best_p, best_d = None, 1e9
    for p in ring:
        dy = p.y - BODY_Y_CENTER_OFFSET
        if is_back and dy < -0.01:
            continue
        if (not is_back) and dy > 0.01:
            continue
        d = abs(p.x - x_target)
        if d < best_d:
            best_d, best_p = d, p
    return best_p.copy()


# =====================================================================
# 7 MANDATORY SKINNED MESH BUILDERS
# =====================================================================
def build_head_mesh(mats, col):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    nu, nv = 32, 26
    grid = [[bm.verts.new(eval_head_point(iu / float(nu), iv / float(nv - 1))) for iu in range(nu)] for iv in range(nv)]
    for iv in range(nv - 1):
        v0, v1 = iv / float(nv - 1), (iv + 1) / float(nv - 1)
        for iu in range(nu):
            iun = (iu + 1) % nu
            u0, u1 = iu / float(nu), (iu + 1) / float(nu)
            f = bm.faces.new((grid[iv][iu], grid[iv][iun], grid[iv + 1][iun], grid[iv + 1][iu]))
            f.material_index = 0
            f.loops[0][uv].uv = tile_uv("face", u0, v0, 1.0)
            f.loops[1][uv].uv = tile_uv("face", u1, v0, 1.0)
            f.loops[2][uv].uv = tile_uv("face", u1, v1, 1.0)
            f.loops[3][uv].uv = tile_uv("face", u0, v1, 1.0)

    # Low-poly anatomical sculpted ears
    for side in (-1.0, 1.0):
        rot = Euler((math.radians(-6.0), 0.0, side * math.radians(-14.0)), "XYZ").to_matrix()
        loc = Vector((side * 0.0645, 0.014 + BODY_Y_CENTER_OFFSET, 1.544))
        e_rings = []
        for tv, rad, depth in [(0.0, 0.62, 0.001), (0.45, 1.00, 0.012), (0.75, 0.78, 0.008), (1.0, 0.20, 0.002)]:
            ring = []
            for j in range(12):
                a = j / 12.0 * 2.0 * math.pi
                ca, sa = math.cos(a), math.sin(a)
                fc = 1.0 - 0.35 * max(0.0, -ca)
                lp = Vector((depth * (0.48 + 0.52 * (0.5 + 0.5 * ca)) * side,
                             ca * (0.0155 + 0.0035 * sa) * rad * fc, sa * 0.029 * rad))
                ring.append(loc + rot @ lp)
            e_rings.append(ring)
        bm_add_loft(bm, uv, e_rings, "skin_plain", mat_idx=0, closed_u=True, cap_start=True, cap_end=True)

    return finalize_bmesh_object("head", bm, [mats["skin"]], col)


def build_hair_mesh(mats, col):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    h_nu, h_nv = 28, 13
    h_rings = []
    for iv in range(h_nv):
        t = iv / float(h_nv - 1)
        ring = []
        for iu in range(h_nu):
            u = iu / float(h_nu)
            ang = abs(u - 0.5) * 2.0
            if ang < 0.34:
                part_lift = 0.036 * math.exp(-(((u - 0.565) / 0.045) ** 2))
                wave = 0.011 * math.sin((u - 0.5) * 2.0 * math.pi * 6.0 + 0.5)
                v_bot = 0.688 + part_lift + wave - 0.045 * ((ang / 0.34) ** 2)
            elif ang < 0.44:
                v_bot = 0.643 - 0.042 * math.sin(((ang - 0.34) / 0.10) * math.pi)
            elif ang < 0.60:
                v_bot = 0.620 + 0.022 * math.sin(((ang - 0.44) / 0.16) * math.pi)
            else:
                s = min(1.0, (ang - 0.60) / 0.24)
                s = s * s * (3 - 2 * s)
                v_bot = 0.620 - 0.275 * s
            v = v_bot + t * (0.996 - v_bot)
            p = eval_head_point(u, v)
            nrm = Vector((p.x, p.y - (0.006 + BODY_Y_CENTER_OFFSET), max(-0.08, p.z - 1.545))).normalized()
            base_loft = 0.0024 + 0.0132 * (math.sin(t * math.pi * 0.78) ** 0.85)
            side_trim = 0.62 if (ang > 0.36 and t < 0.32) else (0.92 if ang > 0.36 else 1.0)
            crown_boost = 0.0032 * max(0.0, (t - 0.70) / 0.30)
            p = p + nrm * max(0.0018, base_loft * side_trim + crown_boost)
            p.z = min(1.7200, p.z)
            ring.append(p)
        h_rings.append(ring)
    bm_add_loft(bm, uv, h_rings, "hair", mat_idx=0, closed_u=True, cap_end=True)

    # 5 low-poly soft swept 6:4 fringe accent locks
    for u0, v0, u1, v1, lift, wb, cu in [
        (0.565, 0.94, 0.440, 0.682, 0.0065, 0.032, -0.020),
        (0.570, 0.94, 0.488, 0.688, 0.0068, 0.034, -0.014),
        (0.558, 0.93, 0.398, 0.674, 0.0058, 0.028, -0.016),
        (0.578, 0.94, 0.545, 0.702, 0.0060, 0.030, -0.004),
        (0.588, 0.93, 0.612, 0.682, 0.0062, 0.032,  0.014),
    ]:
        pts, ws, nrms = [], [], []
        for k in range(6):
            t = k / 5.0
            pk = eval_head_point((u0 * (1 - t) + u1 * t + cu * math.sin(t * math.pi)) % 1.0, v0 * (1 - t) + v1 * t)
            nrm = Vector((pk.x, pk.y - (0.006 + BODY_Y_CENTER_OFFSET), max(-0.05, pk.z - 1.545))).normalized()
            pk = pk + nrm * (0.004 + lift * math.sin(t * math.pi * 0.85))
            pk.z = min(1.7200, pk.z)
            pts.append(pk)
            nrms.append(nrm)
            ws.append(max(0.003, wb * (1.0 - 0.68 * (t ** 1.7))))
        bm_add_ribbon(bm, uv, pts, ws, 0.0042, "hair", mat_idx=0, normals=nrms)

    return finalize_bmesh_object("hair", bm, [mats["hair"]], col)


def build_face_mask_mesh(mats, col):
    """Standalone `face_mask` mesh: 1999 multi-layer aged off-white cotton gauze pad (#D4CFC2) + thin cotton ear loops (#CFC9BA)."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    nu, nv = 14, 10
    p_bridge = eval_head_point(0.5, 0.525)
    p_nose = eval_head_point(0.5, 0.452)
    p_chin = eval_head_point(0.5, 0.278)

    def eval_mask(mu, mv):
        cx, cy = (mu - 0.5) * 2.0, (mv - 0.5) * 2.0
        du = (mu - 0.5) * 0.305 * (1.0 - 0.045 * ((cx * cy) ** 2))
        u = 0.5 + du
        v_top = 0.526 - 0.034 * (abs(cx) ** 1.45)
        v_bot = 0.232 + 0.052 * (abs(cx) ** 1.35)
        v = v_bot + mv * (v_top - v_bot)
        p = eval_head_point(u, v)

        # Smooth cotton-gauze bridge over nose & lips
        c_env = math.exp(-((du / 0.072) ** 2))
        if v >= 0.452:
            t_up = (v - 0.452) / max(1e-5, 0.526 - 0.452)
            y_tent = p_nose.y * (1 - t_up) + p_bridge.y * t_up
        elif v >= 0.278:
            t_dn = (0.452 - v) / (0.452 - 0.278)
            y_tent = p_nose.y * (1 - t_dn) + p_chin.y * t_dn - 0.0045 * math.sin(t_dn * math.pi)
        else:
            y_tent = p_chin.y + 0.020 * (((0.278 - v) / 0.048) ** 1.4)
        if p.y > y_tent:
            p.y = p.y * (1.0 - c_env) + y_tent * c_env

        nrm = Vector((p.x * 1.15, (p.y - (0.008 + BODY_Y_CENTER_OFFSET)) * 1.10, (p.z - 1.500) * 0.45)).normalized()
        ed = min(mu, 1.0 - mu, mv, 1.0 - mv)
        clear = 0.0040 + 0.0032 * math.sin(min(1.0, ed / 0.14) * math.pi * 0.5)
        if mv < 0.16:
            clear -= 0.0014 * ((0.16 - mv) / 0.16)
        return p + nrm * clear, nrm

    o_grid, i_grid = [], []
    for iv in range(nv):
        mv = iv / float(nv - 1)
        ro, ri = [], []
        for iu in range(nu):
            mu = iu / float(nu - 1)
            po, nrm = eval_mask(mu, mv)
            th = 0.0028 + 0.0018 * min(1.0, min(mu, 1 - mu, mv, 1 - mv) / 0.12)
            ro.append(bm.verts.new(po + nrm * (th * 0.65)))
            ri.append(bm.verts.new(po - nrm * (th * 0.35)))
        o_grid.append(ro)
        i_grid.append(ri)

    for iv in range(nv - 1):
        v0, v1 = iv / float(nv - 1), (iv + 1) / float(nv - 1)
        for iu in range(nu - 1):
            u0, u1 = iu / float(nu - 1), (iu + 1) / float(nu - 1)
            fo = bm.faces.new((o_grid[iv][iu], o_grid[iv][iu + 1], o_grid[iv + 1][iu + 1], o_grid[iv + 1][iu]))
            fo.material_index = 0
            fo.loops[0][uv].uv = tile_uv("face_mask", u0, v0, 1.5)
            fo.loops[1][uv].uv = tile_uv("face_mask", u1, v0, 1.5)
            fo.loops[2][uv].uv = tile_uv("face_mask", u1, v1, 1.5)
            fo.loops[3][uv].uv = tile_uv("face_mask", u0, v1, 1.5)
            fi = bm.faces.new((i_grid[iv][iu + 1], i_grid[iv][iu], i_grid[iv + 1][iu], i_grid[iv + 1][iu + 1]))
            fi.material_index = 0
            for l in fi.loops:
                l[uv].uv = tile_uv("face_mask", 0.05, 0.05)

    for iu in range(nu - 1):
        for f in (
            bm.faces.new((i_grid[0][iu], i_grid[0][iu + 1], o_grid[0][iu + 1], o_grid[0][iu])),
            bm.faces.new((o_grid[-1][iu], o_grid[-1][iu + 1], i_grid[-1][iu + 1], i_grid[-1][iu])),
        ):
            f.material_index = 0
            for l in f.loops:
                l[uv].uv = tile_uv("face_mask", 0.05, 0.05)
    for iv in range(nv - 1):
        for f in (
            bm.faces.new((o_grid[iv][0], o_grid[iv + 1][0], i_grid[iv + 1][0], i_grid[iv][0])),
            bm.faces.new((i_grid[iv][-1], i_grid[iv + 1][-1], o_grid[iv + 1][-1], o_grid[iv][-1])),
        ):
            f.material_index = 0
            for l in f.loops:
                l[uv].uv = tile_uv("face_mask", 0.05, 0.05)

    # Thin off-white cotton ear-loop straps (#CFC9BA) wrapping behind both ears
    def ck_pt(uc, vc):
        p = eval_head_point(uc, vc)
        nrm = Vector((p.x * 1.2, p.y - (0.008 + BODY_Y_CENTER_OFFSET), 0.0)).normalized()
        return p + nrm * 0.0034

    for side in (-1.0, 1.0):
        mu_e = 0.03 if side < 0 else 0.97
        p_up, _ = eval_mask(mu_e, 0.86)
        p_lo, _ = eval_mask(mu_e, 0.16)
        yc = BODY_Y_CENTER_OFFSET
        loop = [
            p_up,
            ck_pt(0.5 + side * 0.180, 0.520),
            ck_pt(0.5 + side * 0.218, 0.556),
            Vector((side * 0.068, 0.008 + yc, 1.568)),
            Vector((side * 0.066, 0.023 + yc, 1.558)),
            Vector((side * 0.065, 0.025 + yc, 1.540)),
            Vector((side * 0.067, 0.020 + yc, 1.522)),
            Vector((side * 0.068, 0.011 + yc, 1.515)),
            ck_pt(0.5 + side * 0.215, 0.390),
            ck_pt(0.5 + side * 0.180, 0.335),
            p_lo,
        ]
        bm_add_ribbon(bm, uv, loop, [0.0044] * len(loop), 0.0020, "mask_strap", mat_idx=0)

    return finalize_bmesh_object("face_mask", bm, [mats["mask"]], col)


def add_arm_geometry(bm, uv, side, p_in, p_sh, p_el, p_wr, include_armband, mat_cloth_idx, mat_skin_idx,
                     fp_mode=False):
    """Shared arm sleeve + cuff + armband + 5-finger organic hand builder used by BOTH full-body AND FP arms!"""
    stations = []
    n_st = 12
    for k in range(n_st):
        t = k / float(n_st - 1)
        if t < 0.18:
            pos = p_in.lerp(p_sh, t / 0.18)
            tang = (p_el - p_in).normalized()
        elif t <= 0.56:
            pos = p_sh.lerp(p_el, (t - 0.18) / 0.38)
            tang = (p_el - p_sh).normalized()
        else:
            pos = p_el.lerp(p_wr, (t - 0.56) / 0.44)
            tang = (p_wr - p_el).normalized()
        if 0.48 < t < 0.64:
            bl = (t - 0.48) / 0.16
            tang = (p_el - p_sh).normalized().lerp((p_wr - p_el).normalized(), bl).normalized()

        if t < 0.18:
            r = 0.059
        elif t < 0.54:
            r = 0.059 - 0.005 * ((t - 0.18) / 0.36)
        elif t < 0.64:
            r = 0.054 + 0.003 * math.sin(((t - 0.54) / 0.10) * math.pi)
        else:
            r = 0.054 - 0.011 * ((t - 0.64) / 0.36)

        ref = Vector((0, 0, 1)) if fp_mode else Vector((0, 1, 0))
        ax1 = tang.cross(ref)
        if ax1.length < 1e-4:
            ax1 = tang.cross(Vector((1, 0, 0)))
        ax1.normalize()
        ax2 = ax1.cross(tang).normalized()
        stations.append([pos + ax1 * (math.cos(j / 14.0 * 2 * math.pi) * r * 0.96) +
                         ax2 * (math.sin(j / 14.0 * 2 * math.pi) * r * 1.04) for j in range(14)])
    bm_add_loft(bm, uv, stations, "jacket", mat_cloth_idx, True, True, True)

    # Faded worn wrist cuff band
    c_dir = (p_wr - p_el).normalized()
    ref = Vector((0, 0, 1)) if fp_mode else Vector((0, 1, 0))
    ax1 = c_dir.cross(ref)
    if ax1.length < 1e-4:
        ax1 = c_dir.cross(Vector((1, 0, 0)))
    ax1.normalize()
    ax2 = ax1.cross(c_dir).normalized()
    c_rings = [[p_wr + c_dir * sc + ax1 * (math.cos(j / 14.0 * 2 * math.pi) * rc) +
                ax2 * (math.sin(j / 14.0 * 2 * math.pi) * rc * 1.04) for j in range(14)]
               for sc, rc in [(-0.044, 0.0445), (-0.036, 0.0462), (-0.005, 0.0455), (0.002, 0.0430)]]
    bm_add_loft(bm, uv, c_rings, "jacket_cuff", mat_cloth_idx, True, True, True)

    # Duty armband on anatomical left upper arm (+X)
    if include_armband:
        ab_dir = (p_el - p_sh).normalized()
        ax1 = ab_dir.cross(ref).normalized()
        ax2 = ax1.cross(ab_dir).normalized()
        ab_rings = []
        for k in range(5):
            us = k / 4.0
            pos = p_sh.lerp(p_el, 0.18 + us * 0.38)
            rab = 0.0612 + 0.0020 * math.sin(us * math.pi)
            ab_rings.append([pos + ax1 * (math.cos(j / 14.0 * 2 * math.pi) * rab * 0.98) +
                             ax2 * (math.sin(j / 14.0 * 2 * math.pi) * rab * 1.05) for j in range(14)])
        bm_add_loft(bm, uv, ab_rings, "armband", mat_cloth_idx, True, True, True)

    # Sculpted 5-finger organic hand (natural curl gripping flashlight on R / clipboard on L)
    z_h = (p_wr - p_el).normalized()
    if fp_mode:
        if side > 0:
            # FP RIGHT HAND: palm wraps around right-outer & bottom of flashlight barrel,
            # 4 fingers curl tightly UNDER & up the left side (leaving top red switch 100% visible!),
            # thumb rests right behind the red slide switch on top!
            fl_center = Vector((FP_FLASHLIGHT_POS_THREE[0], -FP_FLASHLIGHT_POS_THREE[2], FP_FLASHLIGHT_POS_THREE[1]))
            # Palm cylinder curving around right & bottom of barrel from wrist to knuckles
            p_rings = []
            for d_y, x_off, z_off, rx, rz in [
                (-0.048, 0.017, -0.020, 0.025, 0.020),
                (-0.016, 0.016, -0.018, 0.026, 0.021),
                ( 0.016, 0.015, -0.016, 0.024, 0.020),
                ( 0.042, 0.013, -0.015, 0.020, 0.017),
            ]:
                c = fl_center + Vector((x_off, d_y, z_off))
                p_rings.append([c + Vector((math.cos(j / 12.0 * 2 * math.pi) * rx,
                                            0.0,
                                            math.sin(j / 12.0 * 2 * math.pi) * rz)) for j in range(12)])
            bm_add_loft(bm, uv, p_rings, "skin_plain", mat_skin_idx, True, True, True)

            # 4 fingers tightly hugging bottom -> left side of iron barrel (radius ~0.0195m around barrel center)
            for off_y, r_rad, a_end in [(0.032, 0.0068, 2.55), (0.015, 0.0070, 2.65), (-0.002, 0.0066, 2.60), (-0.018, 0.0060, 2.45)]:
                frings = []
                for s in range(6):
                    t = s / 5.0
                    # Angle around barrel in XZ plane: starts at bottom-right (-0.45 rad) -> bottom (-pi/2) -> left (-pi) -> upper-left
                    ang = -0.35 - t * a_end
                    rad_orbit = 0.0205
                    cur = fl_center + Vector((math.cos(ang) * rad_orbit, off_y, math.sin(ang) * rad_orbit))
                    tang = Vector((math.sin(ang), 0.0, -math.cos(ang))).normalized()
                    ax_n = Vector((math.cos(ang), 0.0, math.sin(ang))).normalized()
                    ax_y = Vector((0.0, 1.0, 0.0))
                    rad = r_rad * (1.0 - 0.25 * t)
                    frings.append([cur + ax_n * (math.cos(j / 6.0 * 2 * math.pi) * rad) +
                                   ax_y * (math.sin(j / 6.0 * 2 * math.pi) * rad) for j in range(6)])
                bm_add_loft(bm, uv, frings, "skin_plain", mat_skin_idx, True, True, True)

            # Opposing thumb sweeping cleanly onto TOP of barrel right behind the red slide switch
            t_pts = [
                fl_center + Vector((0.022, -0.024, -0.004)),
                fl_center + Vector((0.018, -0.008,  0.012)),
                fl_center + Vector((0.008,  0.006,  0.020)),
                fl_center + Vector((-0.002, 0.016,  0.021)),
            ]
            trings = []
            for s, cur in enumerate(t_pts):
                t = s / 3.0
                dl = (t_pts[min(3, s + 1)] - t_pts[max(0, s - 1)]).normalized()
                ax_a = dl.cross(Vector((0, 0, 1)))
                ax_a = ax_a.normalized() if ax_a.length > 1e-4 else Vector((1, 0, 0))
                ax_b = dl.cross(ax_a).normalized()
                rad = 0.0084 * (1.0 - 0.25 * t)
                trings.append([cur + ax_a * (math.cos(j / 6.0 * 2 * math.pi) * rad) +
                               ax_b * (math.sin(j / 6.0 * 2 * math.pi) * rad) for j in range(6)])
            bm_add_loft(bm, uv, trings, "skin_plain", mat_skin_idx, True, True, True)
            return {"wrist": p_wr, "grip": fl_center, "z_h": z_h, "palm_in": Vector((-1, 0, 0)), "palm_fwd": Vector((0, 0, 1))}
        else:
            # FP LEFT HAND: built strictly in clipboard_left's exact local space so 4 fingers curl
            # 100% BEHIND the wood back (+cb_y) and ONLY the thumb rests on the outer-left wood bezel!
            cb_pos = Vector((-0.235, 0.355, -0.245))
            cb_rot = Euler((math.radians(-26.0), math.radians(8.0), math.radians(24.0)), "XYZ")
            cb_mat = cb_rot.to_matrix()

            def cb_pt(lx, ly, lz):
                return cb_pos + cb_mat @ Vector((lx, ly, lz))

            # Palm smoothly bridging wrist onto outer-left wooden edge of clipboard (x ~ -0.084..-0.075, y ~ +0.012)
            p_rings = []
            for lz, lx, ly, rx, ry in [
                (-0.078, -0.088, 0.014, 0.019, 0.017),
                (-0.048, -0.085, 0.013, 0.020, 0.017),
                (-0.018, -0.082, 0.012, 0.019, 0.016),
                ( 0.012, -0.078, 0.011, 0.016, 0.014),
            ]:
                p_rings.append([cb_pt(lx + math.cos(j / 12.0 * 2 * math.pi) * rx,
                                      ly + math.sin(j / 12.0 * 2 * math.pi) * ry,
                                      lz) for j in range(12)])
            bm_add_loft(bm, uv, p_rings, "skin_plain", mat_skin_idx, True, True, True)

            # 4 fingers tucked cleanly BEHIND wood back (ly = +0.010..+0.014 -> NEVER touching front paper!)
            for lz, flen, r0 in [(0.008, 0.056, 0.0064), (-0.008, 0.060, 0.0066), (-0.024, 0.056, 0.0062), (-0.039, 0.046, 0.0056)]:
                frings = []
                for s in range(5):
                    t = s / 4.0
                    fx = -0.076 + t * flen
                    fy = 0.013 - 0.003 * math.sin(t * math.pi)
                    rad = r0 * (1.0 - 0.25 * t)
                    frings.append([cb_pt(fx, fy + math.cos(j / 6.0 * 2 * math.pi) * rad,
                                         lz + math.sin(j / 6.0 * 2 * math.pi) * rad) for j in range(6)])
                bm_add_loft(bm, uv, frings, "skin_plain", mat_skin_idx, True, True, True)

            # Thumb wrapping gently over the outer-left BROWN WOOD BEZEL ONLY (x <= -0.067, well left of paper text!)
            t_pts = [
                cb_pt(-0.082,  0.004, -0.012),
                cb_pt(-0.080, -0.005,  0.004),
                cb_pt(-0.075, -0.009,  0.018),
                cb_pt(-0.069, -0.009,  0.029),
            ]
            trings = []
            for s, cur in enumerate(t_pts):
                t = s / 3.0
                dl = (t_pts[min(3, s + 1)] - t_pts[max(0, s - 1)]).normalized()
                ax_a = dl.cross(Vector((0, 0, 1)))
                ax_a = ax_a.normalized() if ax_a.length > 1e-4 else Vector((1, 0, 0))
                ax_b = dl.cross(ax_a).normalized()
                rad = 0.0076 * (1.0 - 0.25 * t)
                trings.append([cur + ax_a * (math.cos(j / 6.0 * 2 * math.pi) * rad) +
                               ax_b * (math.sin(j / 6.0 * 2 * math.pi) * rad) for j in range(6)])
            bm_add_loft(bm, uv, trings, "skin_plain", mat_skin_idx, True, True, True)
            return {"wrist": p_wr, "grip": cb_pt(-0.078, 0.0, -0.015), "z_h": z_h, "palm_in": cb_mat @ Vector((1, 0, 0)), "palm_fwd": cb_mat @ Vector((0, 0, 1))}
    else:
        palm_in = Vector((-side, 0.0, 0.0))
        palm_in = (palm_in - z_h * palm_in.dot(z_h)).normalized()
        palm_fwd = z_h.cross(palm_in).normalized()
        if palm_fwd.y > 0:
            palm_fwd = -palm_fwd

    wp = p_wr + z_h * 0.006
    p_rings = [[wp + z_h * d + palm_in * oi + palm_fwd * (math.cos(j / 12.0 * 2 * math.pi) * wf) +
                palm_in * (math.sin(j / 12.0 * 2 * math.pi) * ti) for j in range(12)]
               for d, wf, ti, oi in [(-0.012, 0.025, 0.017, 0.0), (0.012, 0.029, 0.016, 0.001),
                                     (0.044, 0.036, 0.015, 0.003), (0.072, 0.035, 0.012, 0.004)]]
    bm_add_loft(bm, uv, p_rings, "skin_plain", mat_skin_idx, True, True, True)

    # 4 Staggered curled fingers
    curl_max = 1.65 if side < 0 else 1.15
    for off_f, flen, r0 in [(0.024, 0.068, 0.0076), (0.008, 0.074, 0.0078), (-0.008, 0.068, 0.0072), (-0.023, 0.054, 0.0063)]:
        cur = wp + z_h * 0.068 + palm_fwd * off_f + palm_in * 0.002
        frings = []
        for s in range(5):
            t = s / 4.0
            a = t * curl_max
            dl = (z_h * math.cos(a) + palm_in * math.sin(a)).normalized()
            if s > 0:
                cur = cur + dl * (flen / 4.0)
            ax_b = dl.cross(palm_fwd).normalized()
            rad = r0 * (1.0 - 0.30 * t)
            frings.append([cur + palm_fwd * (math.cos(j / 6.0 * 2 * math.pi) * rad) +
                           ax_b * (math.sin(j / 6.0 * 2 * math.pi) * rad) for j in range(6)])
        bm_add_loft(bm, uv, frings, "skin_plain", mat_skin_idx, True, True, True)

    # Opposing thumb
    tcur = wp + z_h * 0.024 + palm_fwd * 0.026 + palm_in * 0.010
    trings = []
    for s in range(4):
        t = s / 3.0
        dl = (z_h * 0.62 + palm_fwd * (0.50 - 0.42 * t) + palm_in * (0.38 + 0.52 * t)).normalized()
        if s > 0:
            tcur = tcur + dl * 0.017
        ax_a = dl.cross(Vector((0, 0, 1)))
        ax_a = ax_a.normalized() if ax_a.length > 1e-4 else Vector((1, 0, 0))
        ax_b = dl.cross(ax_a).normalized()
        rad = 0.0092 * (1.0 - 0.28 * t)
        trings.append([tcur + ax_a * (math.cos(j / 6.0 * 2 * math.pi) * rad) +
                       ax_b * (math.sin(j / 6.0 * 2 * math.pi) * rad) for j in range(6)])
    bm_add_loft(bm, uv, trings, "skin_plain", mat_skin_idx, True, True, True)

    return {"wrist": p_wr, "grip": wp + z_h * 0.074 + palm_in * 0.026 + palm_fwd * 0.006,
            "z_h": z_h, "palm_in": palm_in, "palm_fwd": palm_fwd}


def add_continuous_collar_to_bm(bm, uv, r_neck, r_outer, z_base, z_top, open_half_ang, lapel_drop, tile_name, mat_idx):
    n_u = 24
    phi_max = math.pi - open_half_ang
    yc = 0.012 + BODY_Y_CENTER_OFFSET
    rings = []
    for rad_f, dz_f, lf in [(0.0, 0.0, 0.0), (0.12, 1.0, 0.0), (0.42, 0.96, 0.25), (1.0, -0.06, 1.0)]:
        ring = []
        for i in range(n_u):
            phi = (-1.0 + 2.0 * (i / float(n_u - 1))) * phi_max
            sx, cy = math.sin(phi), math.cos(phi)
            fr = max(0.0, -cy)
            r_cur = (r_neck + (r_outer - r_neck) * rad_f) * (1.0 + 0.22 * (fr ** 1.5) * lf)
            pz = (z_base - 0.022 * (fr ** 1.6)) + (z_top - z_base) * dz_f - lapel_drop * (fr ** 1.8) * lf
            ring.append(Vector((sx * r_cur * 1.04, yc + cy * r_cur * 1.02, pz)))
        rings.append(ring)
    bm_add_loft(bm, uv, rings, tile_name, mat_idx, closed_u=False)


def build_jacket_mesh(mats, col):
    """Skinned `jacket`: dark-blue workwear torso + continuous folded collars + sleeves + cuffs + left armband + 5-finger hands."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    # Slot 0 = cloth, Slot 1 = skin (for bare wrists/hands attached to cuffs)

    # Inner grey-white shirt collar + continuous 360-deg dark-blue jacket collar
    add_continuous_collar_to_bm(bm, uv, 0.056, 0.076, 1.390, 1.430, math.radians(24.0), 0.036, "shirt", 0)
    sh_rings = [torso_section(z, extra=-0.010, n_seg=16, apply_slope=True) for z in [1.30, 1.36, 1.410]]
    bm_add_loft(bm, uv, sh_rings, "shirt", 0, True, False, True)
    add_continuous_collar_to_bm(bm, uv, 0.072, 0.114, 1.380, 1.426, math.radians(32.0), 0.058, "jacket", 0)

    # Jacket torso (strict radial clearance: +0.008m below vest hem, 0.000m inside vest -> ZERO back vest clipping!)
    j_rings = [torso_section(z, extra=ex, n_seg=22, apply_slope=True)
               for z, ex in [(0.892, 0.008), (0.935, 0.008), (0.960, 0.005), (1.015, 0.0),
                             (1.120, 0.0), (1.240, 0.0), (1.350, 0.0), (1.415, -0.002)]]
    bm_add_loft(bm, uv, j_rings, "jacket", 0, True, True, True)
    torso_end_idx = len(bm.verts)

    # Left (+X, with duty armband) & Right (-X) sleeves + cuffs + 5-finger hands
    yc = BODY_Y_CENTER_OFFSET
    frames = {}
    arm_ranges = {}
    for side, tag in [(-1.0, "R"), (1.0, "L")]:
        v0 = len(bm.verts)
        frames[tag] = add_arm_geometry(
            bm, uv, side,
            p_in=Vector((side * 0.120, 0.006 + yc, 1.334)),
            p_sh=Vector((side * 0.172, 0.006 + yc, 1.318)),
            p_el=Vector((side * 0.278, 0.010 + yc, 1.116)),
            p_wr=Vector((side * 0.356, -0.028 + yc, 0.900)),
            include_armband=(side > 0),
            mat_cloth_idx=0, mat_skin_idx=1, fp_mode=False
        )
        arm_ranges[tag] = (v0, len(bm.verts))

    obj = finalize_bmesh_object("jacket", bm, [mats["cloth"], mats["skin"]], col)
    return obj, frames, {"torso_end": torso_end_idx, "R": arm_ranges["R"], "L": arm_ranges["L"]}


def build_vest_mesh(mats, col):
    """Skinned `vest`: brick-red canvas vest (01-04 swappable!) + crisp back stencil `01` + flush bindings + continuous khaki crossbody strap."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    # Slot 0 = cloth, Slot 1 = metal (brass strap adjuster buckle)

    v_zs = [0.960, 1.015, 1.095, 1.185, 1.275, 1.350, 1.412]
    n_seg = 24
    v_rings = []
    for z in v_zs:
        pts = torso_section(z, extra=0.013, n_seg=n_seg, apply_slope=True)
        if z > 1.27:
            t_sh = (z - 1.27) / (1.412 - 1.27)
            for p in pts:
                p.x *= (1.0 - 0.14 * (t_sh ** 1.2))
        v_rings.append([bm.verts.new(p) for p in pts])

    for i in range(len(v_zs) - 1):
        zm = 0.5 * (v_zs[i] + v_zs[i + 1])
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            mid = (v_rings[i][j].co + v_rings[i][jn].co + v_rings[i + 1][jn].co + v_rings[i + 1][j].co) * 0.25
            dy = mid.y - BODY_Y_CENTER_OFFSET
            if dy < -0.02 and zm > 1.262 and abs(mid.x) < (0.016 + 0.084 * ((zm - 1.262) / (1.412 - 1.262))):
                continue
            if dy > 0.02 and zm > 1.380 and abs(mid.x) < 0.072:
                continue
            f = bm.faces.new((v_rings[i][j], v_rings[i][jn], v_rings[i + 1][jn], v_rings[i + 1][j]))
            f.material_index = 0
            if dy > 0.045:
                for l in f.loops:
                    co = l.vert.co
                    l[uv].uv = tile_uv("vest_back", (0.185 - co.x) / 0.370, (co.z - 0.960) / (1.412 - 0.960), 1.0)
            else:
                for l in f.loops:
                    co = l.vert.co
                    l[uv].uv = tile_uv("vest_front", (co.x + 0.20) / 0.40, (co.z - 0.960) / (1.412 - 0.960), 2.0)

    # Front placket + 4 matte workwear buttons + 2 flat utility pockets curving around torso flanks
    pl_pts = [sample_vest_outer(0.0, z, False, 0.0025) for z in [0.965, 1.04, 1.12, 1.20, 1.265]]
    bm_add_ribbon(bm, uv, pl_pts, [0.024] * len(pl_pts), 0.004, "vest_trim", 0, normals=[Vector((0, -1, 0))] * len(pl_pts))
    for bz in [1.01, 1.08, 1.15, 1.22]:
        bp = sample_vest_outer(0.0, bz, False, 0.0052)
        bm_add_box(bm, uv, bp, (0.011, 0.004, 0.011), (0, 0, 0), "button", 0)
    for side in (-1.0, 1.0):
        pp = sample_vest_outer(side * 0.086, 1.042, False, 0.0022)
        bm_add_box(bm, uv, pp, (0.090, 0.0065, 0.104), (0, 0, side * 0.22), "vest_front", 0)
        fp = sample_vest_outer(side * 0.087, 1.090, False, 0.0038)
        bm_add_box(bm, uv, fp, (0.094, 0.0045, 0.026), (0, 0, side * 0.22), "vest_trim", 0)

    # Flush stitched outer vest shoulder bindings
    yc = BODY_Y_CENTER_OFFSET
    for side in (-1.0, 1.0):
        sh_pts = [
            sample_vest_outer(side * 0.145, 1.300, False, 0.0015),
            sample_vest_outer(side * 0.138, 1.365, False, 0.0015),
            Vector((side * 0.125, 0.008 + yc, 1.398)),
            sample_vest_outer(side * 0.138, 1.365, True, 0.0015),
            sample_vest_outer(side * 0.145, 1.300, True, 0.0015),
        ]
        bm_add_ribbon(bm, uv, sh_pts, [0.017] * len(sh_pts), 0.0038, "vest_trim", 0)

    # Continuous closed-loop khaki canvas crossbody strap (strictly lateral to badge, proud of front placket/pocket, strictly BELOW "01" on back!)
    front_pts = [
        sample_vest_outer(-0.175, 0.968, False, 0.013),
        sample_vest_outer(-0.140, 0.994, False, 0.017),
        sample_vest_outer(-0.098, 1.032, False, 0.018),
        sample_vest_outer(-0.045, 1.080, False, 0.015),
        sample_vest_outer(0.015,  1.128, False, 0.013),
        sample_vest_outer(0.085,  1.182, False, 0.010),
        sample_vest_outer(0.134,  1.258, False, 0.008),
        sample_vest_outer(0.136,  1.335, False, 0.007),
    ]
    sh_crest = [
        Vector((0.124, -0.046 + yc, 1.398)),
        Vector((0.120,  0.005 + yc, 1.409)),
        Vector((0.126,  0.068 + yc, 1.388)),
    ]
    back_pts = [
        sample_vest_outer(0.142,  1.318, True, 0.008),
        sample_vest_outer(0.148,  1.235, True, 0.008),
        sample_vest_outer(0.122,  1.174, True, 0.008),
        sample_vest_outer(0.065,  1.126, True, 0.008),
        sample_vest_outer(0.000,  1.084, True, 0.008),  # strictly below "01" bottom (z=1.225m)!
        sample_vest_outer(-0.068, 1.040, True, 0.008),
        sample_vest_outer(-0.132, 0.998, True, 0.008),
        sample_vest_outer(-0.175, 0.968, True, 0.009),
        Vector((-0.184, 0.004 + yc, 0.968)),
    ]
    s_pts = front_pts + sh_crest + back_pts
    s_nrms = [Vector((p.x * 0.25, (p.y - yc) * 0.55, 1.0)).normalized() if p.z > 1.385
              else Vector((p.x * 0.75, (p.y - yc) * 1.45, 0.05)).normalized() for p in s_pts]
    bm_add_ribbon(bm, uv, s_pts, [0.028] * len(s_pts), 0.0052, "khaki_strap", 0, normals=s_nrms, closed_loop=True)

    # Brass strap adjuster buckle on lower-right back strap
    bk_pos = sample_vest_outer(-0.102, 1.018, True, 0.0115)
    bm_add_box(bm, uv, bk_pos, (0.035, 0.010, 0.021), (0.0, 0.52, -0.35), "brass", 1)

    return finalize_bmesh_object("vest", bm, [mats["cloth"], mats["metal"]], col)


def build_pants_mesh(mats, col):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    # Belt + Pelvis (tucked strictly -5mm inside jacket hem above z=0.892)
    b_rings = [torso_section(z, extra=0.004, n_seg=20) for z in [0.992, 1.028]]
    bm_add_loft(bm, uv, b_rings, "shoe_sole", 0, True, True, True)

    p_rings = []
    for z, ex in [(0.824, -0.008), (0.858, 0.001), (0.915, -0.005), (0.992, -0.006)]:
        pts = torso_section(z, extra=ex, n_seg=20)
        if z < 0.85:
            for p in pts:
                p.x *= 0.86
                p.y = BODY_Y_CENTER_OFFSET + (p.y - BODY_Y_CENTER_OFFSET) * 0.80
        p_rings.append(pts)
    bm_add_loft(bm, uv, p_rings, "pants", 0, True, True, True)

    yc = BODY_Y_CENTER_OFFSET
    for side in (-1.0, 1.0):
        st = [
            (0.882, side * 0.084, 0.004, 0.092, 0.095),
            (0.760, side * 0.098, 0.000, 0.083, 0.087),
            (0.600, side * 0.106, -0.003, 0.072, 0.076),
            (0.475, side * 0.111, 0.001, 0.065, 0.070),
            (0.360, side * 0.113, 0.010, 0.065, 0.071),
            (0.210, side * 0.116, 0.006, 0.056, 0.060),
            (0.095, side * 0.118, -0.003, 0.056, 0.061),
            (0.060, side * 0.118, -0.005, 0.055, 0.060),
        ]
        rings = [[Vector((cx + math.cos(j / 14.0 * 2 * math.pi) * rx,
                          yc + cy + math.sin(j / 14.0 * 2 * math.pi) * ry, z)) for j in range(14)]
                 for z, cx, cy, rx, ry in st]
        bm_add_loft(bm, uv, rings, "pants", 0, True, True, True)

    return finalize_bmesh_object("pants", bm, [mats["cloth"]], col)


def build_shoes_mesh(mats, col):
    """Welded black worn thin-sole 1999 labor leather shoes (EXACT minZ = 0.000, ZERO sole gap!)."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    yc = BODY_Y_CENTER_OFFSET

    base_out = [
        (0.000, 0.074), (0.028, 0.064), (0.038, 0.000), (0.047, -0.085),
        (0.038, -0.148), (0.000, -0.172), (-0.038, -0.146), (-0.046, -0.085),
        (-0.036, 0.000), (-0.026, 0.064),
    ]
    for side in (-1.0, 1.0):
        outline = [(-x, y) for (x, y) in reversed(base_out)] if side < 0 else base_out
        rot_m = Matrix.Rotation(side * math.radians(6.0), 4, "Z")

        def xf(lp):
            p = rot_m @ Vector(lp)
            return Vector((p.x + side * 0.118, p.y + yc, p.z))

        # Thin flat rubber outsole (EXACT minZ = 0.000!)
        s_rings = []
        for zs, sc in [(0.000, 0.98), (0.013, 1.01), (0.015, 0.99)]:
            ring = []
            for lx, ly in outline:
                za = zs + (0.007 * min(1.0, (ly - 0.002) / 0.028) if (zs >= 0.012 and ly > 0.002) else 0.0)
                ring.append(xf((lx * sc, ly * sc, za)))
            s_rings.append(ring)
        bm_add_loft(bm, uv, s_rings, "shoe_sole", 0, True, True, True)

        # Worn black labor leather upper deeply embedded into sole (z=0.007m -> ZERO gap!)
        u_rings = []
        for tu in [-0.12, 0.0, 0.30, 0.65, 1.0]:
            ring = []
            for lx, ly in outline:
                if ly < -0.04:
                    tt = min(1.0, (-0.04 - ly) / 0.135)
                    mz = 0.058 - 0.024 * (tt ** 1.25)
                    zu = 0.014 + tu * 0.055 if tu <= 0 else 0.014 + (mz - 0.014) * (tu ** 0.84)
                    sc = 0.98 if tu <= 0 else 0.985 - (0.12 + 0.68 * (tt ** 0.7)) * (tu ** 1.38)
                    lys = ly * 0.98 if tu <= 0 else ly + 0.035 * tt * (tu ** 1.4)
                else:
                    zu = 0.019 + tu * 0.075 if tu <= 0 else 0.019 + (0.090 - 0.019) * (tu ** 0.84)
                    sc = 0.98 if tu <= 0 else 0.985 - 0.14 * tu
                    lys = ly * 0.98 if tu <= 0 else ly * (1.0 - 0.08 * tu)
                ring.append(xf((lx * sc, lys, zu)))
            u_rings.append(ring)
        bm_add_loft(bm, uv, u_rings, "shoe_leather", 0, True, True, True)

    return finalize_bmesh_object("shoes", bm, [mats["shoe"]], col)


# =====================================================================
# 4 INDEPENDENT BONE-PARENTED HERO PROP BUILDERS (REUSED IN FULL + FP!)
# =====================================================================
def build_flashlight_prop(name, mats, col):
    """Vintage 1999 iron-shell flashlight centered at barrel origin (tailcap at -Z=-0.105, lens & lens_anchor at +Z=+0.107)."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    # Slot 0 = metal (iron barrel, head, gunmetal cap, reflector), Slot 1 = prop (black track, red switch, glass lens)
    z_off = -0.105  # shifts barrel midpoint cleanly to local Z=0!

    # Tailcap (z: -0.105..-0.083)
    t_rings = [[Vector((math.cos(j / 14.0 * 2 * math.pi) * r, math.sin(j / 14.0 * 2 * math.pi) * r, z + z_off))
                for j in range(14)] for z, r in [(0.000, 0.017), (0.004, 0.0212), (0.018, 0.0212), (0.022, 0.0202)]]
    bm_add_loft(bm, uv, t_rings, "fl_gunmetal", 0, True, True, True)

    # Brushed worn iron barrel + stepped conical flared head + knurled bezel ring (z: -0.083..+0.108)
    bh_prof = [
        (0.022, 0.0200, False), (0.032, 0.0214, False), (0.037, 0.0200, False),
        (0.085, 0.0200, False), (0.142, 0.0214, False), (0.155, 0.0206, False),
        (0.162, 0.0230, False), (0.178, 0.0285, False), (0.194, 0.0315, False),
        (0.198, 0.0332, True),  (0.209, 0.0332, True),  (0.212, 0.0314, False),
        (0.212, 0.0278, False),
    ]
    bh_rings = []
    n_seg = 20
    for z, r, kn in bh_prof:
        bh_rings.append([Vector((math.cos(j / float(n_seg) * 2 * math.pi) * (r + (0.0009 if (kn and j % 2 == 0) else 0.0)),
                                 math.sin(j / float(n_seg) * 2 * math.pi) * (r + (0.0009 if (kn and j % 2 == 0) else 0.0)),
                                 z + z_off)) for j in range(n_seg)])
    bm_add_loft(bm, uv, bh_rings, "fl_metal", 0, True, False, False)

    # Recessed glass lens cap at +Z=+0.107
    l_rings = [[Vector((math.cos(j / 14.0 * 2 * math.pi) * r, math.sin(j / 14.0 * 2 * math.pi) * r, z + z_off))
                for j in range(14)] for z, r in [(0.208, 0.0278), (0.211, 0.016), (0.212, 0.001)]]
    bm_add_loft(bm, uv, l_rings, "fl_lens", 1, True, False, True)

    # Matte black slide track + small red slide switch on +Y (or -Y) side of barrel
    bm_add_box(bm, uv, (0.0, -0.0218, 0.125 + z_off), (0.013, 0.006, 0.046), (0, 0, 0), "fl_track", 1)
    bm_add_box(bm, uv, (0.0, -0.0265, 0.132 + z_off), (0.009, 0.0055, 0.0155), (0, 0, 0), "fl_red_switch", 1)

    obj = finalize_bmesh_object(name, bm, [mats["metal"], mats["prop"]], col)

    # Mandatory child empty marking exact lens tip & optical axis (+Z local -> aligned to camera -Z in FP!)
    anchor = bpy.data.objects.new("flashlight_lens_anchor", None)
    anchor.empty_display_type = "PLAIN_AXES"
    anchor.empty_display_size = 0.02
    col.objects.link(anchor)
    anchor.parent = obj
    anchor.location = Vector((0.0, 0.0, 0.212 + z_off))  # exact +0.107m along local +Z!
    return obj, anchor


def build_clipboard_prop(name, mats, col):
    """Weathered wooden clipboard w/ spring clip & curled yellowed printed paper ('夜间抄表与巡楼守则' + table)."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    # Slot 0 = prop (wood + paper), Slot 1 = metal (steel spring clip)
    bm_add_box(bm, uv, (0, 0, 0), (0.216, 0.0065, 0.306), (0, 0, 0), "clip_wood", 0)

    # Printed paper sheet on -Y front face with subtle curled bottom-right corner
    pw, ph = 0.194, 0.272
    nx, nz = 6, 8
    pg = []
    for iz in range(nz):
        vz = iz / float(nz - 1)
        row = []
        for ix in range(nx):
            ux = ix / float(nx - 1)
            curl = (max(0.0, (ux - 0.72) / 0.28) * max(0.0, (0.22 - vz) / 0.22)) ** 1.6 * 0.0085
            row.append(bm.verts.new(((ux - 0.5) * pw, -0.0046 - curl, (vz - 0.5) * ph - 0.006)))
        pg.append(row)
    for iz in range(nz - 1):
        v0, v1 = iz / float(nz - 1), (iz + 1) / float(nz - 1)
        for ix in range(nx - 1):
            u0, u1 = ix / float(nx - 1), (ix + 1) / float(nx - 1)
            f = bm.faces.new((pg[iz][ix], pg[iz][ix + 1], pg[iz + 1][ix + 1], pg[iz + 1][ix]))
            f.material_index = 0
            f.loops[0][uv].uv = tile_uv("clip_paper", u0, v0, 1.0)
            f.loops[1][uv].uv = tile_uv("clip_paper", u1, v0, 1.0)
            f.loops[2][uv].uv = tile_uv("clip_paper", u1, v1, 1.0)
            f.loops[3][uv].uv = tile_uv("clip_paper", u0, v1, 1.0)

    # Brushed steel spring clip at top center
    bm_add_box(bm, uv, (0, -0.0062, 0.138), (0.094, 0.0045, 0.022), (0, 0, 0), "steel", 1)
    bm_add_box(bm, uv, (0, -0.0110, 0.125), (0.078, 0.0065, 0.024), (0.14, 0, 0), "steel", 1)
    bm_add_box(bm, uv, (0, -0.0130, 0.150), (0.036, 0.0035, 0.024), (-0.28, 0, 0), "steel", 1)

    return finalize_bmesh_object(name, bm, [mats["prop"], mats["metal"]], col)


def build_radio_prop(name, mats, col):
    """Waist-mounted 1999 CH-04 radio (short rubber antenna, knobs, PTT, speaker grille, CH-04 label, steel belt clip)."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    # Body w/ crisp CH-04 front face
    bm_add_box(bm, uv, (0, 0, 0), (0.062, 0.034, 0.126), (0, 0, 0), "radio_body", 0, front_tile="radio_front")
    # PTT side button
    bm_add_box(bm, uv, (-0.0325, -0.002, 0.024), (0.0055, 0.018, 0.032), (0, 0, 0), "radio_rubber", 0)
    # Short rubber antenna on top-left
    a_rings = [[Vector((-0.018 + math.cos(j / 8.0 * 2 * math.pi) * r,
                        0.001 + math.sin(j / 8.0 * 2 * math.pi) * r, z)) for j in range(8)]
               for z, r in [(0.062, 0.0070), (0.078, 0.0056), (0.138, 0.0036), (0.146, 0.0042), (0.148, 0.0010)]]
    bm_add_loft(bm, uv, a_rings, "radio_rubber", 0, True, True, True)
    # 2 Top rotary knobs
    for kx, kr, kh in [(0.004, 0.0068, 0.016), (0.020, 0.0056, 0.013)]:
        krings = [[Vector((kx + math.cos(j / 8.0 * 2 * math.pi) * r, 0.001 + math.sin(j / 8.0 * 2 * math.pi) * r, z))
                   for j in range(8)] for z, r in [(0.062, kr), (0.062 + kh, kr * 0.90)]]
        bm_add_loft(bm, uv, krings, "radio_rubber", 0, True, True, True)
    # Brushed steel spring belt clip on back (+Y)
    c_pts = [Vector((0.0, 0.017, 0.044)), Vector((0.0, 0.034, 0.042)), Vector((0.0, 0.037, 0.005)),
             Vector((0.0, 0.028, -0.040)), Vector((0.0, 0.035, -0.054))]
    bm_add_ribbon(bm, uv, c_pts, [0.025] * len(c_pts), 0.0036, "steel", 1, normals=[Vector((0, 1, 0))] * len(c_pts))
    return finalize_bmesh_object(name, bm, [mats["prop"], mats["metal"]], col)


def build_badge_prop(name, mats, col):
    """Worn plastic-sleeve work badge ('城南供电所', STRICTLY BLANK '姓名：')."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    bm_add_box(bm, uv, (0, 0, 0), (0.064, 0.0034, 0.086), (0, 0, 0), "shirt", 0, front_tile="work_badge")
    bm_add_box(bm, uv, (0, 0.001, 0.048), (0.017, 0.007, 0.016), (0, 0, 0), "steel", 1)
    return finalize_bmesh_object(name, bm, [mats["prop"], mats["metal"]], col)


# =====================================================================
# SINGLE SHARED 22-BONE HUMANOID ARMATURE & EXACT ANALYTICAL WEIGHTS
# =====================================================================
MANDATORY_BONES = [
    "root", "hips", "spine", "chest", "neck", "head",
    "shoulder_L", "shoulder_R", "upper_arm_L", "upper_arm_R",
    "forearm_L", "forearm_R", "hand_L", "hand_R", "fingers_L", "fingers_R",
    "thigh_L", "thigh_R", "shin_L", "shin_R", "foot_L", "foot_R",
]


def build_full_armature(col):
    yc = BODY_Y_CENTER_OFFSET
    arm_data = bpy.data.armatures.new("Armature_ChenMo")
    arm_obj = bpy.data.objects.new("Armature_ChenMo", arm_data)
    col.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones
    specs = [
        # (name, parent, head, tail, connected)
        ("root",        None,          (0.0,    0.0,         0.000), (0.0,    0.0,         0.160), False),
        ("hips",        "root",        (0.0,    0.006 + yc,  0.920), (0.0,    0.006 + yc,  1.045), False),
        ("spine",       "hips",        (0.0,    0.006 + yc,  1.045), (0.0,    0.005 + yc,  1.210), True),
        ("chest",       "spine",       (0.0,    0.005 + yc,  1.210), (0.0,    0.008 + yc,  1.385), True),
        ("neck",        "chest",       (0.0,    0.008 + yc,  1.385), (0.0,    0.008 + yc,  1.468), True),
        ("head",        "neck",        (0.0,    0.008 + yc,  1.468), (0.0,    0.008 + yc,  1.700), True),

        ("shoulder_L",  "chest",       (0.045,  0.006 + yc,  1.345), (0.172,  0.006 + yc,  1.318), False),
        ("upper_arm_L", "shoulder_L",  (0.172,  0.006 + yc,  1.318), (0.278,  0.010 + yc,  1.116), True),
        ("forearm_L",   "upper_arm_L", (0.278,  0.010 + yc,  1.116), (0.356, -0.028 + yc,  0.900), True),
        ("hand_L",      "forearm_L",   (0.356, -0.028 + yc,  0.900), (0.388, -0.036 + yc,  0.822), True),
        ("fingers_L",   "hand_L",      (0.388, -0.036 + yc,  0.822), (0.402, -0.040 + yc,  0.768), True),

        ("shoulder_R",  "chest",       (-0.045, 0.006 + yc,  1.345), (-0.172, 0.006 + yc,  1.318), False),
        ("upper_arm_R", "shoulder_R",  (-0.172, 0.006 + yc,  1.318), (-0.278, 0.010 + yc,  1.116), True),
        ("forearm_R",   "upper_arm_R", (-0.278, 0.010 + yc,  1.116), (-0.356,-0.028 + yc,  0.900), True),
        ("hand_R",      "forearm_R",   (-0.356,-0.028 + yc,  0.900), (-0.388,-0.036 + yc,  0.822), True),
        ("fingers_R",   "hand_R",      (-0.388,-0.036 + yc,  0.822), (-0.402,-0.040 + yc,  0.768), True),

        ("thigh_L",     "hips",        (0.094,  0.004 + yc,  0.890), (0.111,  0.001 + yc,  0.475), False),
        ("shin_L",      "thigh_L",     (0.111,  0.001 + yc,  0.475), (0.117,  0.004 + yc,  0.088), True),
        ("foot_L",      "shin_L",      (0.117,  0.004 + yc,  0.088), (0.128, -0.145 + yc,  0.018), True),

        ("thigh_R",     "hips",        (-0.094, 0.004 + yc,  0.890), (-0.111, 0.001 + yc,  0.475), False),
        ("shin_R",      "thigh_R",     (-0.111, 0.001 + yc,  0.475), (-0.117, 0.004 + yc,  0.088), True),
        ("foot_R",      "shin_R",      (-0.117, 0.004 + yc,  0.088), (-0.128,-0.145 + yc,  0.018), True),
    ]
    for bname, pname, bhead, btail, conn in specs:
        b = eb.new(bname)
        b.head = Vector(bhead)
        b.tail = Vector(btail)
        if pname is not None:
            b.parent = eb[pname]
            b.use_connect = conn
        b.use_deform = True

    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"
    return arm_obj


def smoothstep(edge0, edge1, x):
    t = max(0.0, min(1.0, (x - edge0) / max(1e-6, edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def bind_and_weight_mesh(obj, arm_obj, weight_fn):
    """Attach Armature modifier and assign exact normalized analytical weights (<= 4 influences, 0 unweighted)."""
    obj.parent = arm_obj
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj
    mod.use_vertex_groups = True

    # Create vertex groups lazily as needed
    vg_map = {}

    def get_vg(bname):
        if bname not in vg_map:
            vg_map[bname] = obj.vertex_groups.new(name=bname)
        return vg_map[bname]

    for v in obj.data.vertices:
        wdict = weight_fn(v.co, v.index) if weight_fn.__code__.co_argcount >= 2 else weight_fn(v.co)
        # Keep top <= 4 positive weights and strictly normalize to 1.0
        items = [(k, float(val)) for k, val in wdict.items() if val > 1e-5]
        items.sort(key=lambda kv: -kv[1])
        items = items[:4]
        total = sum(val for _, val in items)
        assert total > 1e-6, f"Unweighted vertex {v.index} on {obj.name} at {v.co}"
        for bname, val in items:
            get_vg(bname).add([v.index], val / total, "REPLACE")

    # Self-verify strict invariants (<= 4 influences, 0 unweighted, sum==1)
    for v in obj.data.vertices:
        gs = [g for g in v.groups if g.weight > 1e-5]
        assert 1 <= len(gs) <= 4, f"Vertex {v.index} on {obj.name} has {len(gs)} weights!"
        assert abs(sum(g.weight for g in gs) - 1.0) < 1e-3


def torso_weights(co):
    """Shared smooth spine/chest/hips weight formula so vest and jacket deform identically with ZERO clipping!"""
    z = co.z
    w = {}
    if z < 1.045:
        t = smoothstep(0.96, 1.045, z)
        w["hips"] = 1.0 - t
        w["spine"] = t
    elif z < 1.225:
        t = smoothstep(1.06, 1.225, z)
        w["spine"] = 1.0 - t
        w["chest"] = t
    else:
        t = smoothstep(1.375, 1.430, z)
        w["chest"] = 1.0 - t
        w["neck"] = t
    return w


def make_jacket_weight_fn(v_ranges):
    """Exact vertex-range partitioned weighting: torso vertices NEVER bleed onto arms -> ZERO armpit/flank spikes!"""
    yc = BODY_Y_CENTER_OFFSET
    arm_pts = {}
    for side, tag in [(-1.0, "R"), (1.0, "L")]:
        arm_pts[tag] = (
            Vector((side * 0.172, 0.006 + yc, 1.318)),
            Vector((side * 0.278, 0.010 + yc, 1.116)),
            Vector((side * 0.356, -0.028 + yc, 0.900)),
            Vector((side * 0.388, -0.036 + yc, 0.822)),
        )

    def dist_seg_t(p, a, b):
        ab = b - a
        l2 = ab.length_squared
        t = max(0.0, min(1.0, (p - a).dot(ab) / max(1e-8, l2)))
        proj = a + ab * t
        return (p - proj).length, t

    torso_end = v_ranges["torso_end"]
    r0, r1 = v_ranges["R"]

    def fn(co, v_idx):
        # 1. Jacket torso + collars ALWAYS use exact torso_weights (identical to vest -> ZERO clipping & ZERO arm spikes!)
        if v_idx < torso_end:
            return torso_weights(co)
        # 2. Sleeves / cuffs / armband / hands strictly partitioned to their exact arm side
        side_tag = "R" if (r0 <= v_idx < r1) else "L"
        p_sh, p_el, p_wr, p_hd = arm_pts[side_tag]
        d_up, t_up = dist_seg_t(co, p_sh, p_el)
        d_fo, t_fo = dist_seg_t(co, p_el, p_wr)
        d_hd, t_hd = dist_seg_t(co, p_wr, p_hd)

        # Innermost shoulder cap smoothly blends chest -> shoulder -> upper_arm
        if abs(co.x) < 0.176 and co.z > 1.24:
            ts = smoothstep(0.118, 0.176, abs(co.x))
            return {"chest": (1.0 - ts) * 0.65, f"shoulder_{side_tag}": 0.35, f"upper_arm_{side_tag}": ts * 0.65}
        if d_hd <= d_fo and d_hd <= d_up and co.z < 0.905:
            tf = smoothstep(0.55, 0.95, t_hd)
            return {f"hand_{side_tag}": 1.0 - tf, f"fingers_{side_tag}": tf}
        if d_fo <= d_up:
            tw = smoothstep(0.84, 1.00, t_fo)
            te = 1.0 - smoothstep(0.00, 0.18, t_fo)
            if tw > 0.01:
                return {f"forearm_{side_tag}": 1.0 - tw, f"hand_{side_tag}": tw}
            if te > 0.01:
                return {f"upper_arm_{side_tag}": 0.5 * te, f"forearm_{side_tag}": 1.0 - 0.5 * te}
            return {f"forearm_{side_tag}": 1.0}
        te = smoothstep(0.82, 1.00, t_up)
        return {f"upper_arm_{side_tag}": 1.0 - 0.5 * te, f"forearm_{side_tag}": 0.5 * te}

    return fn


def make_pants_weight_fn():
    def fn(co):
        z = co.z
        tag = "L" if co.x >= 0 else "R"
        if z > 0.90:
            return {"hips": 1.0}
        if z > 0.81:
            t = smoothstep(0.81, 0.90, z)
            # Soft crotch left/right blend
            side_w = smoothstep(0.0, 0.045, abs(co.x))
            return {"hips": t + (1 - t) * (1 - side_w), f"thigh_{tag}": (1 - t) * side_w}
        if z > 0.52:
            return {f"thigh_{tag}": 1.0}
        if z > 0.43:
            tk = smoothstep(0.43, 0.52, z)
            return {f"thigh_{tag}": tk, f"shin_{tag}": 1.0 - tk}
        if z > 0.105:
            return {f"shin_{tag}": 1.0}
        ta = smoothstep(0.06, 0.105, z)
        return {f"shin_{tag}": ta, f"foot_{tag}": 1.0 - ta}
    return fn


def parent_prop_to_bone(prop_obj, arm_obj, bone_name, world_pos, world_rot_euler, scale=1.0):
    """Parent prop cleanly to a specific Armature bone at an exact world transform (works 100% cleanly on glTF export!)."""
    bpy.context.view_layer.update()
    prop_obj.parent = arm_obj
    prop_obj.parent_type = "BONE"
    prop_obj.parent_bone = bone_name
    # Compute Blender's bone parent matrix (in Blender, BONE parenting places child origin at bone TAIL in bone space!)
    bone = arm_obj.data.bones[bone_name]
    bone_tail_mat = arm_obj.matrix_world @ Matrix.Translation(bone.tail_local) @ bone.matrix_local.to_3x3().to_4x4()
    desired = Matrix.Translation(Vector(world_pos)) @ Euler(world_rot_euler, "XYZ").to_matrix().to_4x4() @ Matrix.Scale(scale, 4)
    prop_obj.matrix_parent_inverse = bone_tail_mat.inverted()
    prop_obj.matrix_basis = desired
    bpy.context.view_layer.update()


# =====================================================================
# 12 FULL-BODY ANIMATIONS (30 FPS, IN-PLACE, ZERO HORIZONTAL ROOT DRIFT!)
# =====================================================================
def reset_pose(arm_obj):
    for pb in arm_obj.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def build_action(arm_obj, name, n_frames, pose_callback, step=2):
    """Sample a clean procedural animation into a Blender 4.5 slotted Action and push onto its own NLA track."""
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()
    act = bpy.data.actions.new(name=name)
    arm_obj.animation_data.action = act

    # Only keyframe bones that actually animate (plus root locked at 0) -> super compact GLB (<520 KiB!)
    frames = list(range(0, n_frames + 1, step))
    if frames[-1] != n_frames:
        frames.append(n_frames)

    # First pass: collect active bone names that move at any frame
    active_rot = set()
    active_loc = {"root"}
    for f in frames:
        t = f / float(n_frames)
        reset_pose(arm_obj)
        pose_callback(arm_obj.pose.bones, t, f)
        for pb in arm_obj.pose.bones:
            if Vector(pb.rotation_euler).length > 1e-5:
                active_rot.add(pb.name)
            if pb.name == "hips" and Vector(pb.location).length > 1e-5:
                active_loc.add("hips")

    for f in frames:
        t = f / float(n_frames)
        reset_pose(arm_obj)
        pose_callback(arm_obj.pose.bones, t, f)
        pb_root = arm_obj.pose.bones["root"]
        pb_root.location = (0.0, 0.0, 0.0)
        pb_root.rotation_euler = (0.0, 0.0, 0.0)
        for bname in active_loc:
            arm_obj.pose.bones[bname].keyframe_insert("location", frame=f)
        for bname in active_rot:
            arm_obj.pose.bones[bname].keyframe_insert("rotation_euler", frame=f)

    track = arm_obj.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 0, act)
    strip.action_frame_start = 0
    strip.action_frame_end = n_frames
    strip.frame_start = 0
    strip.frame_end = n_frames
    arm_obj.animation_data.action = None
    reset_pose(arm_obj)
    return {"name": name, "frames": n_frames, "duration": round(n_frames / float(FPS), 3), "fps": FPS}


def set_world_rot(arm_obj, pbs, name, wx=0.0, wy=0.0, wz=0.0):
    """Apply an exact rest-world-axis Euler rotation (wx, wy, wz) converted into the bone's local rest space!
    In full-body Blender coords (-Y Front, +Z Up, +X Char Left):
      - Torso/Head (+Z): +wx leans/looks FORWARD (-Y), -wx leans BACKWARD (+Y), +wz yaws LEFT (+X), +wy tilts RIGHT
      - Legs/Arms (-Z):  -wx swings/raises FORWARD (-Y) or bends elbow forward, +wx swings BACKWARD (+Y) or bends knee backward!
      - Arms yaw/adduct: Right arm inward = (+wz, -wy); Left arm inward = (-wz, +wy).
    In FP Blender coords (+Y Camera Forward, +Z Up, +X Right):
      - +wx pitches arm UP (+Z), -wx pitches arm DOWN (-Z); +wz swings Right arm inward, -wz swings Left arm inward.
    """
    m_rest = arm_obj.data.bones[name].matrix_local.to_3x3()
    r_world = Euler((wx, wy, wz), "XYZ").to_matrix()
    r_local = m_rest.transposed() @ r_world @ m_rest
    pbs[name].rotation_euler = r_local.to_euler("XYZ")


def set_hips_world_offset(pbs, dx=0.0, dy_fwd=0.0, dz_up=0.0):
    """Set hips pose translation in world coords (hips local +X=World+X, +Y=World+Z UP, +Z=World-Y FRONT!)."""
    pbs["hips"].location = (dx, dz_up, dy_fwd)


def create_full_body_animations(arm_obj):
    """Build all 12 exact mandatory full-body animations (5 loop, 2 hold, 5 once) with mathematically exact world-space axes."""
    meta = []

    def rw(pbs, name, wx=0.0, wy=0.0, wz=0.0):
        set_world_rot(arm_obj, pbs, name, wx, wy, wz)

    # 1. idle (Loop, 2.40s / 72f) — calm tired breathing, subtle flashlight/clipboard micro-sway
    def anim_idle(pbs, t, f):
        br = math.sin(2.0 * math.pi * t)
        br2 = math.sin(4.0 * math.pi * t)
        set_hips_world_offset(pbs, dz_up=0.004 * br)
        rw(pbs, "spine", wx=0.03 + 0.015 * br)
        rw(pbs, "chest", wx=0.02 + 0.02 * br)
        rw(pbs, "head",  wx=-0.04 - 0.02 * br, wz=0.03 * math.sin(2.0 * math.pi * t + 0.6))
        rw(pbs, "upper_arm_R", wx=-0.12 - 0.02 * br, wy=-0.08)
        rw(pbs, "forearm_R",   wx=-0.28 - 0.03 * br)
        rw(pbs, "upper_arm_L", wx=-0.06 + 0.02 * br, wy=0.08)
        rw(pbs, "forearm_L",   wx=-0.18 - 0.02 * br2)
    meta.append({**build_action(arm_obj, "idle", 72, anim_idle), "mode": "loop", "pose": "calm breathing + micro sway"})

    # 2. walk (Loop, 1.00s / 30f) — natural cautious night patrol walk cycle (seamless t=0==t=1)
    def anim_walk(pbs, t, f):
        p = 2.0 * math.pi * t
        s, c = math.sin(p), math.cos(p)
        bob = abs(math.sin(p)) * 0.022 - 0.012
        set_hips_world_offset(pbs, dz_up=bob)
        rw(pbs, "hips",  wy=0.04 * s, wz=0.07 * s)
        rw(pbs, "spine", wx=0.06, wz=-0.05 * s)
        rw(pbs, "chest", wx=0.04, wz=-0.07 * s)
        rw(pbs, "head",  wx=-0.06, wz=0.04 * s)
        # Legs: thigh -wx swings forward (-Y), shin +wx bends knee BACKWARD (+Y)!
        rw(pbs, "thigh_L", wx=-0.40 * s)
        rw(pbs, "shin_L",  wx=max(0.0, -c) * 0.65 + 0.06)
        rw(pbs, "foot_L",  wx=-0.14 * c)
        rw(pbs, "thigh_R", wx=0.40 * s)
        rw(pbs, "shin_R",  wx=max(0.0, c) * 0.65 + 0.06)
        rw(pbs, "foot_R",  wx=0.14 * c)
        # Arms counter-swinging (right arm holds flashlight pointed forward-down!)
        rw(pbs, "upper_arm_R", wx=-0.26 - 0.18 * s, wy=-0.12)
        rw(pbs, "forearm_R",   wx=-0.48 - 0.10 * s)
        rw(pbs, "upper_arm_L", wx=-0.08 + 0.26 * s, wy=0.12)
        rw(pbs, "forearm_L",   wx=-0.22 - max(0.0, -s) * 0.18)
    meta.append({**build_action(arm_obj, "walk", 30, anim_walk), "mode": "loop", "pose": "in-place patrol walk"})

    # 3. run (Loop, 0.67s / 20f) — urgent fleeing sprint with deeper knee lift & forward lean
    def anim_run(pbs, t, f):
        p = 2.0 * math.pi * t
        s, c = math.sin(p), math.cos(p)
        bob = abs(math.sin(p)) * 0.045 - 0.035
        set_hips_world_offset(pbs, dz_up=bob)
        rw(pbs, "hips",  wx=0.12, wz=0.11 * s)
        rw(pbs, "spine", wx=0.18, wz=-0.09 * s)
        rw(pbs, "chest", wx=0.10, wz=-0.12 * s)
        rw(pbs, "head",  wx=-0.22)
        rw(pbs, "thigh_L", wx=-0.68 * s - 0.14)
        rw(pbs, "shin_L",  wx=max(0.0, -c) * 1.05 + 0.18)
        rw(pbs, "foot_L",  wx=-0.20 * c)
        rw(pbs, "thigh_R", wx=0.68 * s - 0.14)
        rw(pbs, "shin_R",  wx=max(0.0, c) * 1.05 + 0.18)
        rw(pbs, "foot_R",  wx=0.20 * c)
        rw(pbs, "upper_arm_R", wx=-0.34 - 0.42 * s, wy=-0.18)
        rw(pbs, "forearm_R",   wx=-0.88 - 0.18 * s)
        rw(pbs, "upper_arm_L", wx=-0.28 + 0.44 * s, wy=0.18)
        rw(pbs, "forearm_L",   wx=-0.82 + 0.18 * s)
    meta.append({**build_action(arm_obj, "run", 20, anim_run), "mode": "loop", "pose": "urgent forward-lean sprint"})

    # 4. crouch_idle (Loop, 2.00s / 60f) — low cautious sneak stance keeping feet planted cleanly at minZ=0!
    def anim_crouch_idle(pbs, t, f):
        br = math.sin(2.0 * math.pi * t)
        # With thigh=-0.80 (~46deg fwd), shin=+1.35 (~77deg back, net +0.55):
        # delta_z = L_thigh*(cos(0.80)-1) + L_shin*(cos(0.55)-1) = 0.415*(-0.303) + 0.387*(-0.147) = -0.183m!
        set_hips_world_offset(pbs, dz_up=-0.182 + 0.007 * br)
        rw(pbs, "spine", wx=0.24 + 0.02 * br)
        rw(pbs, "chest", wx=0.16 + 0.02 * br)
        rw(pbs, "head",  wx=-0.32 - 0.02 * br)
        rw(pbs, "thigh_L", wx=-0.80)
        rw(pbs, "shin_L",  wx=1.35)
        rw(pbs, "foot_L",  wx=-0.55)
        rw(pbs, "thigh_R", wx=-0.80)
        rw(pbs, "shin_R",  wx=1.35)
        rw(pbs, "foot_R",  wx=-0.55)
        rw(pbs, "upper_arm_R", wx=-0.34, wy=-0.16)
        rw(pbs, "forearm_R",   wx=-0.58)
        rw(pbs, "upper_arm_L", wx=-0.26, wy=0.16)
        rw(pbs, "forearm_L",   wx=-0.52)
    meta.append({**build_action(arm_obj, "crouch_idle", 60, anim_crouch_idle), "mode": "loop", "pose": "low cautious crouch idle"})

    # 5. crouch_walk (Loop, 1.00s / 30f) — stealthy crouched sneak walk
    def anim_crouch_walk(pbs, t, f):
        p = 2.0 * math.pi * t
        s, c = math.sin(p), math.cos(p)
        set_hips_world_offset(pbs, dz_up=-0.135 + 0.018 * abs(s))
        rw(pbs, "hips",  wz=0.07 * s)
        rw(pbs, "spine", wx=0.26, wz=-0.05 * s)
        rw(pbs, "chest", wx=0.16, wz=-0.05 * s)
        rw(pbs, "head",  wx=-0.34)
        rw(pbs, "thigh_L", wx=-0.76 - 0.30 * s)
        rw(pbs, "shin_L",  wx=1.28 + max(0.0, -c) * 0.34)
        rw(pbs, "foot_L",  wx=-0.50 - 0.12 * c)
        rw(pbs, "thigh_R", wx=-0.76 + 0.30 * s)
        rw(pbs, "shin_R",  wx=1.28 + max(0.0, c) * 0.34)
        rw(pbs, "foot_R",  wx=-0.50 + 0.12 * c)
        rw(pbs, "upper_arm_R", wx=-0.36 - 0.12 * s, wy=-0.18)
        rw(pbs, "forearm_R",   wx=-0.64)
        rw(pbs, "upper_arm_L", wx=-0.26 + 0.14 * s, wy=0.18)
        rw(pbs, "forearm_L",   wx=-0.54)
    meta.append({**build_action(arm_obj, "crouch_walk", 30, anim_crouch_walk), "mode": "loop", "pose": "crouched stealth walk"})

    # 6. hide_wardrobe (Hold, 1.00s / 30f) — narrow tucked stance holding props tight to chest (no wardrobe mesh!)
    def anim_hide(pbs, t, f):
        e = smoothstep(0.0, 0.45, t)  # tucks in cleanly, then holds steady
        set_hips_world_offset(pbs, dz_up=-0.014 * e)
        rw(pbs, "spine", wx=0.08 * e)
        rw(pbs, "chest", wx=0.08 * e)
        rw(pbs, "head",  wx=-0.06 * e, wz=0.18 * e)  # peeking listening cautiously
        rw(pbs, "shoulder_L", wz=-0.14 * e)
        rw(pbs, "shoulder_R", wz=0.14 * e)
        rw(pbs, "upper_arm_L", wx=-0.45 * e, wy=0.32 * e, wz=-0.22 * e)
        rw(pbs, "forearm_L",   wx=-1.12 * e, wz=-0.26 * e)
        rw(pbs, "upper_arm_R", wx=-0.48 * e, wy=-0.32 * e, wz=0.22 * e)
        rw(pbs, "forearm_R",   wx=-1.16 * e, wz=0.28 * e)
        rw(pbs, "thigh_L", wx=-0.20 * e)
        rw(pbs, "shin_L",  wx=0.38 * e)
        rw(pbs, "foot_L",  wx=-0.18 * e)
        rw(pbs, "thigh_R", wx=-0.20 * e)
        rw(pbs, "shin_R",  wx=0.38 * e)
        rw(pbs, "foot_R",  wx=-0.18 * e)
    meta.append({**build_action(arm_obj, "hide_wardrobe", 30, anim_hide), "mode": "hold", "pose": "tucked narrow chest-clutch hold"})

    # 7. interact_sign (Once, 2.00s / 60f) — look down, raise clipboard in left hand, sign with right hand, settle
    def anim_sign(pbs, t, f):
        up = smoothstep(0.0, 0.22, t) * (1.0 - smoothstep(0.78, 1.0, t))
        scribble = math.sin((t - 0.25) * 4.0 * math.pi / 0.50) if 0.25 <= t <= 0.75 else 0.0
        rw(pbs, "spine", wx=0.10 * up)
        rw(pbs, "neck",  wx=0.20 * up)
        rw(pbs, "head",  wx=0.28 * up, wz=0.10 * up)  # looks DOWN at clipboard!
        # Left hand lifts clipboard comfortably in front of chest
        rw(pbs, "upper_arm_L", wx=-0.56 * up, wy=0.26 * up, wz=-0.22 * up)
        rw(pbs, "forearm_L",   wx=-0.98 * up, wz=-0.25 * up)
        rw(pbs, "hand_L",      wx=0.18 * up,  wy=-0.25 * up)
        # Right hand reaches across & makes 2 clear writing strokes on clipboard paper
        rw(pbs, "upper_arm_R", wx=-0.56 * up - 0.08 * scribble, wy=-0.30 * up, wz=0.46 * up + 0.10 * scribble)
        rw(pbs, "forearm_R",   wx=-1.04 * up - 0.12 * scribble, wz=0.30 * up)
        rw(pbs, "hand_R",      wx=-0.16 * scribble, wz=0.18 * scribble)
    meta.append({**build_action(arm_obj, "interact_sign", 60, anim_sign), "mode": "once", "pose": "head down + raise clipboard + write"})

    # 8. interact_knock (Once, 1.80s / 54f) — EXACTLY 3 DISTINCT DOOR KNOCKS (peaks at f=14, 24, 34!)
    def anim_knock(pbs, t, f):
        raise_env = smoothstep(0.0, 10.0, f) * (1.0 - smoothstep(40.0, 54.0, f))
        k1 = math.exp(-((f - 14.0) / 2.0) ** 2)
        k2 = math.exp(-((f - 24.0) / 2.0) ** 2)
        k3 = math.exp(-((f - 34.0) / 2.0) ** 2)
        knock = k1 + k2 + k3
        rw(pbs, "spine", wx=0.06 * raise_env + 0.04 * knock)
        rw(pbs, "chest", wx=0.05 * raise_env + 0.04 * knock)
        rw(pbs, "head",  wx=-0.04 * raise_env)
        # All 3 right-arm joints strictly additive forward-knock peaks at f=14, 24, 34!
        rw(pbs, "upper_arm_R", wx=-(0.86 * raise_env + 0.40 * knock), wy=-0.20 * raise_env, wz=0.18 * raise_env)
        rw(pbs, "forearm_R",   wx=-(0.32 * raise_env + 0.60 * knock))
        rw(pbs, "hand_R",      wx=-(0.06 * raise_env + 0.34 * knock))
        rw(pbs, "upper_arm_L", wx=-0.12 * raise_env, wy=0.10 * raise_env)
        rw(pbs, "forearm_L",   wx=-0.26 * raise_env)
    meta.append({**build_action(arm_obj, "interact_knock", 54, anim_knock), "mode": "once", "pose": "3 distinct door knocks (f14/24/34)"})

    # 9. pull_breaker (Once, 1.80s / 54f) — reach high-forward, grasp, heavy downward lever pull, recover
    def anim_pull_breaker(pbs, t, f):
        reach = smoothstep(0.0, 14.0, f) * (1.0 - smoothstep(20.0, 34.0, f))
        pull = smoothstep(18.0, 34.0, f) * (1.0 - smoothstep(40.0, 54.0, f))
        set_hips_world_offset(pbs, dz_up=-0.018 * pull)
        rw(pbs, "spine", wx=0.10 * reach + 0.16 * pull)
        rw(pbs, "chest", wx=-0.06 * reach + 0.12 * pull)
        rw(pbs, "head",  wx=-0.22 * reach + 0.08 * pull)
        rw(pbs, "upper_arm_R", wx=-(1.75 * reach + 0.42 * pull), wy=-0.18 * (reach + pull), wz=0.14 * (reach + pull))
        rw(pbs, "forearm_R",   wx=-(0.28 * reach + 1.15 * pull))
        rw(pbs, "thigh_L", wx=-0.24 * pull)
        rw(pbs, "shin_L",  wx=0.44 * pull)
        rw(pbs, "foot_L",  wx=-0.20 * pull)
        rw(pbs, "thigh_R", wx=-0.24 * pull)
        rw(pbs, "shin_R",  wx=0.44 * pull)
        rw(pbs, "foot_R",  wx=-0.20 * pull)
    meta.append({**build_action(arm_obj, "pull_breaker", 54, anim_pull_breaker), "mode": "once", "pose": "reach high + heavy downward breaker pull"})

    # 10. flashlight_on (Once, 1.20s / 36f) — lift right hand flashlight + thumb toggle flick + settle
    def anim_flash_on(pbs, t, f):
        lift = smoothstep(0.0, 11.0, f) * (1.0 - smoothstep(24.0, 36.0, f))
        click = math.exp(-((f - 16.0) / 2.2) ** 2)
        rw(pbs, "chest", wx=0.04 * lift)
        rw(pbs, "upper_arm_R", wx=-(0.68 * lift + 0.08 * click), wy=-0.16 * lift, wz=0.14 * lift)
        rw(pbs, "forearm_R",   wx=-(0.84 * lift - 0.12 * click))
        rw(pbs, "hand_R",      wx=0.16 * click, wy=-0.20 * click)
        rw(pbs, "fingers_R",   wx=-0.35 * click)
    meta.append({**build_action(arm_obj, "flashlight_on", 36, anim_flash_on), "mode": "once", "pose": "raise flashlight + switch click"})

    # 11. scared (Once, 1.20s / 36f) — restrained unmistakable recoil / flinch + cautious recovery
    def anim_scared(pbs, t, f):
        flinch = smoothstep(0.0, 7.0, f) * (1.0 - smoothstep(18.0, 36.0, f))
        shiver = math.sin(f * 1.9) * 0.03 * flinch
        set_hips_world_offset(pbs, dz_up=-0.040 * flinch)
        rw(pbs, "spine", wx=-0.16 * flinch)  # recoils BACKWARD!
        rw(pbs, "chest", wx=-0.12 * flinch + shiver)
        rw(pbs, "head",  wx=-0.12 * flinch, wz=-0.22 * flinch)
        rw(pbs, "shoulder_L", wz=-0.14 * flinch)
        rw(pbs, "shoulder_R", wz=0.14 * flinch)
        rw(pbs, "upper_arm_R", wx=-0.78 * flinch, wy=-0.22 * flinch, wz=0.22 * flinch)
        rw(pbs, "forearm_R",   wx=-1.18 * flinch)
        rw(pbs, "upper_arm_L", wx=-0.72 * flinch, wy=0.22 * flinch, wz=-0.22 * flinch)
        rw(pbs, "forearm_L",   wx=-1.14 * flinch)
        rw(pbs, "thigh_L", wx=-0.36 * flinch)
        rw(pbs, "shin_L",  wx=0.64 * flinch)
        rw(pbs, "foot_L",  wx=-0.28 * flinch)
        rw(pbs, "thigh_R", wx=-0.36 * flinch)
        rw(pbs, "shin_R",  wx=0.64 * flinch)
        rw(pbs, "foot_R",  wx=-0.28 * flinch)
    meta.append({**build_action(arm_obj, "scared", 36, anim_scared), "mode": "once", "pose": "restrained startled recoil flinch"})

    # 12. death (Hold, 2.00s / 60f) — clean collapse onto floor keeping minZ >= 0 on EVERY frame, motionless at end!
    def anim_death(pbs, t, f):
        kn = smoothstep(0.0, 22.0, f)       # knees buckle forward & drop vertically
        fall = smoothstep(18.0, 46.0, f)    # collapse backward onto floor (hips z: 0.92 -> 0.16m!)
        # Smooth gravity-arc drop keeps minZ >= 0 on EVERY frame (0..60) and rests cleanly at +0.006m on f46..60!
        mid_lift = 0.14 * 4.0 * fall * (1.0 - fall)
        set_hips_world_offset(pbs, dz_up=-0.10 * kn * (1.0 - fall) - 0.695 * fall + mid_lift)
        rw(pbs, "hips",  wx=-1.50 * fall, wy=0.14 * fall)  # -wx tips spine BACKWARD (+Y) flat onto floor, legs extend forward (-Y)!
        rw(pbs, "spine", wx=-0.06 * fall)
        rw(pbs, "chest", wx=0.05 * fall)
        rw(pbs, "head",  wx=0.12 * fall, wz=0.32 * fall)
        rw(pbs, "thigh_L", wx=-0.78 * kn * (1.0 - 0.90 * fall), wy=-0.10 * fall)
        rw(pbs, "shin_L",  wx=1.32 * kn * (1.0 - 0.90 * fall))
        rw(pbs, "foot_L",  wx=-0.50 * kn * (1.0 - 0.85 * fall))
        rw(pbs, "thigh_R", wx=-0.74 * kn * (1.0 - 0.92 * fall), wy=0.12 * fall)
        rw(pbs, "shin_R",  wx=1.26 * kn * (1.0 - 0.92 * fall))
        rw(pbs, "foot_R",  wx=-0.46 * kn * (1.0 - 0.85 * fall))
        # Arms flop relaxed outward onto the floor (right arm splayed down, NOT sticking straight up!)
        rw(pbs, "upper_arm_R", wx=0.05 * fall, wy=0.68 * fall, wz=-0.25 * fall)
        rw(pbs, "forearm_R",   wx=-0.15 * fall)
        rw(pbs, "upper_arm_L", wx=0.04 * fall, wy=-0.62 * fall, wz=0.25 * fall)
        rw(pbs, "forearm_L",   wx=-0.14 * fall)
    meta.append({**build_action(arm_obj, "death", 60, anim_death), "mode": "hold", "pose": "collapse to floor (minY>=0) + motionless hold"})

    return meta


# =====================================================================
# FIRST-PERSON ARMS BUILDER & 7 EXACT FP ANIMATIONS
# =====================================================================
def build_fp_arms_scene(mats):
    """Build standalone FP arms in Three.js camera space (root=(0,0,0), forward=-Z Three.js == +Y Blender!)."""
    col_fp = bpy.data.collections.new("ChenMo_FP_Arms")
    bpy.context.scene.collection.children.link(col_fp)

    # Exact Three.js camera-space flashlight target converted to Blender (bx=gx, by=-gz, bz=gy):
    # Three.js: (+0.195, -0.092, -0.258) -> Blender: (+0.195, +0.258, -0.092), optical axis Blender +Y -> glTF -Z!
    fl_pos_b = Vector((FP_FLASHLIGHT_POS_THREE[0], -FP_FLASHLIGHT_POS_THREE[2], FP_FLASHLIGHT_POS_THREE[1]))

    # Right arm sweeps naturally from lower-right behind camera (+0.29, -0.15, -0.34) -> elbow -> wrist cradling fl_pos_b!
    r_in = Vector((0.30, -0.18, -0.36))
    r_sh = Vector((0.28, -0.06, -0.30))
    r_el = Vector((0.25,  0.07, -0.21))
    r_wr = Vector((0.216, 0.205, -0.114))  # right hand snugly cradles fl_pos_b = (+0.195, +0.258, -0.092)!

    # Left arm holds clipboard low on camera-left (wrist meets palm cleanly on left wooden bezel!)
    cb_pos_fp = Vector((-0.235, 0.355, -0.245))
    cb_rot_fp = Euler((math.radians(-26.0), math.radians(8.0), math.radians(24.0)), "XYZ")
    cb_mat_fp = cb_rot_fp.to_matrix()
    l_in = Vector((-0.36, -0.14, -0.38))
    l_sh = Vector((-0.34, -0.02, -0.34))
    l_el = Vector((-0.33,  0.14, -0.29))
    l_wr = cb_pos_fp + cb_mat_fp @ Vector((-0.088, 0.014, -0.078))

    # Build shared FP arms mesh (exact same jacket sleeve, cuff, left armband, 5-finger hands & shared 512x512 atlas!)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    add_arm_geometry(bm, uv, side=1.0,  p_in=r_in, p_sh=r_sh, p_el=r_el, p_wr=r_wr,
                     include_armband=False, mat_cloth_idx=0, mat_skin_idx=1, fp_mode=True)
    add_arm_geometry(bm, uv, side=-1.0, p_in=l_in, p_sh=l_sh, p_el=l_el, p_wr=l_wr,
                     include_armband=True,  mat_cloth_idx=0, mat_skin_idx=1, fp_mode=True)
    fp_arms_obj = finalize_bmesh_object("fp_arms", bm, [mats["cloth"], mats["skin"]], col_fp)

    # Clean FP Armature
    arm_data = bpy.data.armatures.new("Armature_ChenMo_FP")
    arm_fp = bpy.data.objects.new("Armature_ChenMo_FP", arm_data)
    col_fp.objects.link(arm_fp)
    bpy.context.view_layer.objects.active = arm_fp
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones
    fp_specs = [
        ("root",        None,          (0.0, 0.0, 0.0),      (0.0, 0.10, 0.0), False),
        ("upper_arm_R", "root",        tuple(r_sh),          tuple(r_el),      False),
        ("forearm_R",   "upper_arm_R", tuple(r_el),          tuple(r_wr),      True),
        ("hand_R",      "forearm_R",   tuple(r_wr),          tuple(fl_pos_b),  True),
        ("fingers_R",   "hand_R",      tuple(fl_pos_b),      tuple(fl_pos_b + Vector((-0.02, 0.05, 0.01))), True),
        ("upper_arm_L", "root",        tuple(l_sh),          tuple(l_el),      False),
        ("forearm_L",   "upper_arm_L", tuple(l_el),          tuple(l_wr),      True),
        ("hand_L",      "forearm_L",   tuple(l_wr),          tuple(l_wr + Vector((0.02, 0.07, 0.01))), True),
        ("fingers_L",   "hand_L",      tuple(l_wr + Vector((0.02, 0.07, 0.01))), tuple(l_wr + Vector((0.03, 0.11, 0.01))), True),
    ]
    for bname, pname, bh, bt, conn in fp_specs:
        b = eb.new(bname)
        b.head, b.tail = Vector(bh), Vector(bt)
        if pname:
            b.parent = eb[pname]
            b.use_connect = conn
        b.use_deform = True
    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in arm_fp.pose.bones:
        pb.rotation_mode = "XYZ"

    # Analytical skin weights for FP arms (<= 4 influences, 0 unweighted, matched per-arm to exact elbow/wrist depth!)
    def fp_weight_fn(co):
        is_r = co.x >= 0.0
        tag = "R" if is_r else "L"
        el_y = r_el.y if is_r else l_el.y
        wr_y = r_wr.y if is_r else l_wr.y
        y = co.y
        if y < el_y - 0.02:
            return {f"upper_arm_{tag}": 1.0}
        if y < el_y + 0.03:
            t = smoothstep(el_y - 0.02, el_y + 0.03, y)
            return {f"upper_arm_{tag}": 1.0 - t, f"forearm_{tag}": t}
        if y < wr_y - 0.02:
            return {f"forearm_{tag}": 1.0}
        if y < wr_y + 0.02:
            t = smoothstep(wr_y - 0.02, wr_y + 0.02, y)
            return {f"forearm_{tag}": 1.0 - t, f"hand_{tag}": t}
        if y < wr_y + 0.07:
            return {f"hand_{tag}": 1.0}
        tf = smoothstep(wr_y + 0.07, wr_y + 0.10, y)
        return {f"hand_{tag}": 1.0 - tf, f"fingers_{tag}": tf}

    bind_and_weight_mesh(fp_arms_obj, arm_fp, fp_weight_fn)

    # Bone-parent `flashlight_right` (with child `flashlight_lens_anchor`) to `hand_R`
    # STRICT OPTICAL ALIGNMENT: local +Z rotated -90 deg around X -> points strictly along Blender +Y == Three.js -Z (0.000 deg error!)
    fl_fp, fl_anchor_fp = build_flashlight_prop("flashlight_right", mats, col_fp)
    parent_prop_to_bone(
        fl_fp, arm_fp, "hand_R",
        world_pos=fl_pos_b,
        world_rot_euler=(-math.pi / 2.0, 0.0, 0.0),  # local +Z -> Blender +Y (0,1,0) -> Three.js (0,0,-1)!
        scale=FP_FLASHLIGHT_SCALE,
    )

    # Verify optical axis in Blender space before animating!
    bpy.context.view_layer.update()
    p0 = fl_fp.matrix_world.translation
    p1 = fl_anchor_fp.matrix_world.translation
    axis_b = (p1 - p0).normalized()
    axis_three = Vector((axis_b.x, axis_b.z, -axis_b.y))
    err_deg = math.degrees(axis_three.angle(Vector(FP_FLASHLIGHT_OPTICAL_AXIS)))
    print(f"[FP Calibration] flashlight_right Three.js pos=({p0.x:.4f}, {p0.z:.4f}, {-p0.y:.4f}), "
          f"optical_axis=({axis_three.x:.5f}, {axis_three.y:.5f}, {axis_three.z:.5f}), err={err_deg:.4f} deg")
    assert err_deg < 0.5, f"FP flashlight optical axis drift {err_deg} deg!"

    # Bone-parent `clipboard_left` to `hand_L` (held low-left, printed paper front `-Y` tilted cleanly TOWARD player eye!)
    cb_fp = build_clipboard_prop("clipboard_left", mats, col_fp)
    parent_prop_to_bone(
        cb_fp, arm_fp, "hand_L",
        world_pos=cb_pos_fp,
        world_rot_euler=cb_rot_fp,  # paper (-Y) faces camera (-Y Blender -> +Z Three)!
        scale=0.68,
    )

    # --- 7 EXACT FP ANIMATIONS (30 FPS, in-place, ZERO root motion!) ---
    fp_meta = []

    def rw_fp(pbs, name, wx=0.0, wy=0.0, wz=0.0):
        set_world_rot(arm_fp, pbs, name, wx, wy, wz)

    def build_fp_action(name, n_frames, cb):
        if arm_fp.animation_data is None:
            arm_fp.animation_data_create()
        act = bpy.data.actions.new(name=name)
        arm_fp.animation_data.action = act
        frames = list(range(0, n_frames + 1, 2))
        if frames[-1] != n_frames:
            frames.append(n_frames)
        for f in frames:
            t = f / float(n_frames)
            reset_pose(arm_fp)
            cb(arm_fp.pose.bones, t, f)
            arm_fp.pose.bones["root"].location = (0.0, 0.0, 0.0)
            arm_fp.pose.bones["root"].rotation_euler = (0.0, 0.0, 0.0)
            for pb in arm_fp.pose.bones:
                if pb.name == "root":
                    pb.keyframe_insert("location", frame=f)
                pb.keyframe_insert("rotation_euler", frame=f)
        tr = arm_fp.animation_data.nla_tracks.new()
        tr.name = name
        st = tr.strips.new(name, 0, act)
        st.action_frame_start, st.action_frame_end = 0, n_frames
        st.frame_start, st.frame_end = 0, n_frames
        arm_fp.animation_data.action = None
        reset_pose(arm_fp)
        return {"name": name, "frames": n_frames, "duration": round(n_frames / float(FPS), 3), "fps": FPS}

    # 1. idle (loop, 2.00s / 60f) — ultra-subtle breathing micro-sway (keeps beam strictly within <1 deg!)
    def fp_idle(pbs, t, f):
        s = math.sin(2.0 * math.pi * t)
        rw_fp(pbs, "forearm_R", wx=0.008 * s, wz=0.006 * math.cos(2.0 * math.pi * t))
        rw_fp(pbs, "forearm_L", wx=-0.012 * s, wz=0.008 * s)
    fp_meta.append({**build_fp_action("idle", 60, fp_idle), "mode": "loop"})

    # 2. walk (loop, 1.00s / 30f)
    def fp_walk(pbs, t, f):
        p = 2.0 * math.pi * t
        rw_fp(pbs, "upper_arm_R", wx=0.042 * math.sin(2 * p), wz=0.032 * math.sin(p))
        rw_fp(pbs, "forearm_R",   wx=-0.028 * math.sin(2 * p), wz=0.018 * math.cos(p))
        rw_fp(pbs, "upper_arm_L", wx=-0.050 * math.sin(2 * p), wz=-0.036 * math.sin(p))
    fp_meta.append({**build_fp_action("walk", 30, fp_walk), "mode": "loop"})

    # 3. run (loop, 0.67s / 20f)
    def fp_run(pbs, t, f):
        p = 2.0 * math.pi * t
        rw_fp(pbs, "upper_arm_R", wx=0.10 * math.sin(p), wy=0.04 * math.cos(p), wz=0.07 * math.cos(p))
        rw_fp(pbs, "forearm_R",   wx=0.07 * math.sin(2 * p))
        rw_fp(pbs, "upper_arm_L", wx=-0.11 * math.sin(p), wy=-0.04 * math.cos(p), wz=-0.07 * math.cos(p))
    fp_meta.append({**build_fp_action("run", 20, fp_run), "mode": "loop"})

    # 4. sign (once, 2.00s / 60f) — raise clipboard into lower-center FP view, sign with right hand, lower
    def fp_sign(pbs, t, f):
        up = smoothstep(0.0, 0.22, t) * (1.0 - smoothstep(0.78, 1.0, t))
        sc = math.sin((t - 0.26) * 4.0 * math.pi / 0.48) if 0.26 <= t <= 0.74 else 0.0
        rw_fp(pbs, "upper_arm_L", wx=0.30 * up, wy=-0.08 * up, wz=-0.24 * up)
        rw_fp(pbs, "forearm_L",   wx=0.14 * up, wz=-0.16 * up)
        rw_fp(pbs, "upper_arm_R", wx=0.14 * up + 0.06 * sc, wz=0.34 * up + 0.08 * sc)
        rw_fp(pbs, "hand_R",      wx=0.12 * sc, wz=0.16 * sc)
    fp_meta.append({**build_fp_action("sign", 60, fp_sign), "mode": "once"})

    # 5. knock (once, 1.80s / 54f) — EXACTLY 3 DISTINCT DOOR KNOCKS (strictly additive peaks at f=14, 24, 34!)
    def fp_knock(pbs, t, f):
        env = smoothstep(0.0, 10.0, f) * (1.0 - smoothstep(40.0, 54.0, f))
        k = (math.exp(-((f - 14.0) / 2.0) ** 2) +
             math.exp(-((f - 24.0) / 2.0) ** 2) +
             math.exp(-((f - 34.0) / 2.0) ** 2))
        rw_fp(pbs, "upper_arm_R", wx=0.14 * env + 0.34 * k, wz=0.14 * env)
        rw_fp(pbs, "forearm_R",   wx=0.12 * env + 0.48 * k)
        rw_fp(pbs, "hand_R",      wx=0.04 * env + 0.32 * k)
    fp_meta.append({**build_fp_action("knock", 54, fp_knock), "mode": "once"})

    # 6. pull_breaker (once, 1.80s / 54f) — reach high-forward, heavy downward pull, recover
    def fp_pull(pbs, t, f):
        reach = smoothstep(0.0, 14.0, f) * (1.0 - smoothstep(20.0, 34.0, f))
        pull = smoothstep(18.0, 34.0, f) * (1.0 - smoothstep(40.0, 54.0, f))
        rw_fp(pbs, "upper_arm_R", wx=0.46 * reach - 0.36 * pull, wz=0.18 * (reach + pull))
        rw_fp(pbs, "forearm_R",   wx=0.22 * reach - 0.40 * pull)
    fp_meta.append({**build_fp_action("pull_breaker", 54, fp_pull), "mode": "once"})

    # 7. flashlight_on (once, 1.00s / 30f) — subtle lift + crisp thumb switch toggle flick
    def fp_flash_on(pbs, t, f):
        lift = smoothstep(0.0, 10.0, f) * (1.0 - smoothstep(20.0, 30.0, f))
        click = math.exp(-((f - 14.0) / 2.0) ** 2)
        rw_fp(pbs, "forearm_R", wx=0.12 * lift - 0.08 * click, wz=0.08 * lift)
        rw_fp(pbs, "hand_R",    wx=-0.12 * click, wy=0.18 * click)
        rw_fp(pbs, "fingers_R", wx=0.30 * click)
    fp_meta.append({**build_fp_action("flashlight_on", 30, fp_flash_on), "mode": "once"})

    return col_fp, fp_meta


# =====================================================================
# STAGE 4: FIRST-PERSON LOWER-BODY LEGS SCENE (char_chenmo_fp_legs.glb)
# =====================================================================
FP_LEGS_BONES = [
    "root", "hips", "spine",
    "thigh_L", "shin_L", "foot_L",
    "thigh_R", "shin_R", "foot_R",
]


def build_fp_legs_armature(col):
    """Lightweight 9-bone lower-body armature strictly aligned with build_full_armature (-Y front, +Z up, +X left)."""
    yc = BODY_Y_CENTER_OFFSET
    arm_data = bpy.data.armatures.new("Armature_ChenMo_FPLegs")
    arm_obj = bpy.data.objects.new("Armature_ChenMo_FPLegs", arm_data)
    col.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones
    specs = [
        # (name, parent, head, tail, connected)
        ("root",    None,      (0.0,    0.0,         0.000), (0.0,    0.0,         0.160), False),
        ("hips",    "root",    (0.0,    0.006 + yc,  0.920), (0.0,    0.006 + yc,  1.045), False),
        ("spine",   "hips",    (0.0,    0.006 + yc,  1.045), (0.0,    0.005 + yc,  1.210), True),
        ("thigh_L", "hips",    (0.094,  0.004 + yc,  0.890), (0.111,  0.001 + yc,  0.475), False),
        ("shin_L",  "thigh_L", (0.111,  0.001 + yc,  0.475), (0.117,  0.004 + yc,  0.088), True),
        ("foot_L",  "shin_L",  (0.117,  0.004 + yc,  0.088), (0.128, -0.145 + yc,  0.018), True),
        ("thigh_R", "hips",    (-0.094, 0.004 + yc,  0.890), (-0.111, 0.001 + yc,  0.475), False),
        ("shin_R",  "thigh_R", (-0.111, 0.001 + yc,  0.475), (-0.117, 0.004 + yc,  0.088), True),
        ("foot_R",  "shin_R",  (-0.117, 0.004 + yc,  0.088), (-0.128,-0.145 + yc,  0.018), True),
    ]
    for bname, pname, bhead, btail, conn in specs:
        b = eb.new(bname)
        b.head = Vector(bhead)
        b.tail = Vector(btail)
        if pname is not None:
            b.parent = eb[pname]
            b.use_connect = conn
        b.use_deform = True

    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"
    return arm_obj


def build_fp_jacket_hem_mesh(mats, col):
    """Slim dark-blue workwear FP torso (z=0.848..1.320m) with a sealed, narrowed chest top."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    yc = BODY_Y_CENTER_OFFSET

    def slim_ring(z, extra, front_scale, side_scale=1.0):
        pts = torso_section(z, extra=extra, n_seg=22, apply_slope=False)
        out = []
        for p in pts:
            dy = p.y - yc
            ny = yc + (dy * front_scale if dy < 0.0 else dy * 0.94)
            out.append(Vector((p.x * side_scale, ny, p.z)))
        return out

    # Extend the original waist hem into abdomen/chest; the final ring is fully capped
    # so looking down from the 1.56m eye height can never reveal a hollow tube.
    outer_rings = [
        slim_ring(0.848,  0.005, 0.86, 1.00),
        slim_ring(0.876,  0.004, 0.82, 0.99),
        slim_ring(0.898,  0.000, 0.75, 0.95),
        slim_ring(0.916, -0.004, 0.78, 0.96),
        slim_ring(0.950, -0.002, 0.82, 0.98),
        slim_ring(0.990,  0.000, 0.86, 0.99),
        slim_ring(1.040,  0.002, 0.88, 1.00),
        slim_ring(1.100,  0.002, 0.86, 0.99),
        slim_ring(1.160,  0.001, 0.84, 0.98),
        slim_ring(1.220,  0.000, 0.82, 0.96),
        slim_ring(1.270, -0.004, 0.76, 0.92),
        slim_ring(1.305, -0.014, 0.62, 0.82),
        slim_ring(1.320, -0.038, 0.36, 0.56),
    ]
    bm_add_loft(bm, uv, outer_rings, "jacket", 0, True, True, True)
    return finalize_bmesh_object("jacket_hem", bm, [mats["cloth"]], col)


def build_fp_pants_mesh(mats, col):
    """FP lower-body work pants: exact full-body trouser legs + compact pelvis strictly <= 0.864m (zero jacket_hem poking)."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    yc = BODY_Y_CENTER_OFFSET

    p_rings = []
    for z, ex, fsc in [(0.818, -0.012, 0.80), (0.844, -0.008, 0.78), (0.864, -0.016, 0.70)]:
        pts = torso_section(z, extra=ex, n_seg=20, apply_slope=False)
        for p in pts:
            if z < 0.84:
                p.x *= 0.86
            dy = p.y - yc
            p.y = yc + (dy * fsc if dy < 0.0 else dy * (0.80 if z < 0.84 else 0.88))
        p_rings.append(pts)
    bm_add_loft(bm, uv, p_rings, "pants", 0, True, True, True)

    for side in (-1.0, 1.0):
        st = [
            (0.860, side * 0.084, 0.004, 0.086, 0.084),
            (0.760, side * 0.098, 0.000, 0.083, 0.087),
            (0.600, side * 0.106, -0.003, 0.072, 0.076),
            (0.475, side * 0.111, 0.001, 0.065, 0.070),
            (0.360, side * 0.113, 0.010, 0.065, 0.071),
            (0.210, side * 0.116, 0.006, 0.056, 0.060),
            (0.095, side * 0.118, -0.003, 0.056, 0.061),
            (0.060, side * 0.118, -0.005, 0.055, 0.060),
        ]
        rings = [[Vector((cx + math.cos(j / 14.0 * 2 * math.pi) * rx,
                          yc + cy + math.sin(j / 14.0 * 2 * math.pi) * ry, z)) for j in range(14)]
                 for z, cx, cy, rx, ry in st]
        bm_add_loft(bm, uv, rings, "pants", 0, True, True, False)

    return finalize_bmesh_object("pants", bm, [mats["cloth"]], col)


def create_fp_legs_animations(arm_obj):
    """Bake 4 exact FP lower-body NLA clips: idle (72f), walk (30f), run (20f), stomp (18f)."""
    meta = []
    l1 = (Vector((0.111, 0.001, 0.475)) - Vector((0.094, 0.004, 0.890))).length
    l2 = (Vector((0.117, 0.004, 0.088)) - Vector((0.111, 0.001, 0.475))).length
    l_leg = l1 + l2

    def rw(pbs, name, wx=0.0, wy=0.0, wz=0.0):
        set_world_rot(arm_obj, pbs, name, wx, wy, wz)

    # 1. idle (loop, 72f / 2.40s) — subtle hip/waist breathing with both feet locked strictly at z=0
    def anim_fp_idle(pbs, t, f):
        s = math.sin(2.0 * math.pi * t)
        gamma = 0.055 + 0.025 * s
        dz_lock = -l_leg * (1.0 - math.cos(gamma))
        set_hips_world_offset(pbs, dz_up=dz_lock)
        rw(pbs, "hips",  wz=0.012 * s)
        rw(pbs, "spine", wx=0.025 + 0.016 * s, wz=-0.010 * s)
        for tag in ("L", "R"):
            rw(pbs, f"thigh_{tag}", wx=-gamma)
            rw(pbs, f"shin_{tag}",  wx=2.0 * gamma)
            rw(pbs, f"foot_{tag}",  wx=-gamma)
    meta.append({**build_action(arm_obj, "idle", 72, anim_fp_idle, step=2), "mode": "loop"})

    # 2. walk (loop, 30f / 1.00s) — in-phase with anim_walk, seamless t=0==t=1, natural ankle leveling so soles never clip floor
    def anim_fp_walk(pbs, t, f):
        p = 2.0 * math.pi * t
        s, c = math.sin(p), math.cos(p)
        bob = 0.002 - abs(s) * 0.042
        set_hips_world_offset(pbs, dz_up=bob)
        rw(pbs, "hips",  wy=0.035 * s, wz=0.065 * s)
        rw(pbs, "spine", wx=0.04, wz=-0.045 * s)
        th_l = -0.40 * s
        sh_l = max(0.0, -c) * 0.65 + 0.06
        ft_l = -(th_l + sh_l) * 0.85
        th_r = 0.40 * s
        sh_r = max(0.0, c) * 0.65 + 0.06
        ft_r = -(th_r + sh_r) * 0.85
        rw(pbs, "thigh_L", wx=th_l)
        rw(pbs, "shin_L",  wx=sh_l)
        rw(pbs, "foot_L",  wx=ft_l)
        rw(pbs, "thigh_R", wx=th_r)
        rw(pbs, "shin_R",  wx=sh_r)
        rw(pbs, "foot_R",  wx=ft_r)
    meta.append({**build_action(arm_obj, "walk", 30, anim_fp_walk, step=2), "mode": "loop"})

    # 3. run (loop, 20f / 0.67s) — urgent sprint in-phase with anim_run, seamless t=0==t=1
    def anim_fp_run(pbs, t, f):
        p = 2.0 * math.pi * t
        s, c = math.sin(p), math.cos(p)
        bob = 0.014 - abs(s) * 0.046
        set_hips_world_offset(pbs, dz_up=bob)
        rw(pbs, "hips",  wx=0.08, wz=0.10 * s)
        rw(pbs, "spine", wx=0.10, wz=-0.08 * s)
        rw(pbs, "thigh_L", wx=-0.68 * s - 0.14)
        rw(pbs, "shin_L",  wx=max(0.0, -c) * 1.05 + 0.18)
        rw(pbs, "foot_L",  wx=-0.20 * c)
        rw(pbs, "thigh_R", wx=0.68 * s - 0.14)
        rw(pbs, "shin_R",  wx=max(0.0, c) * 1.05 + 0.18)
        rw(pbs, "foot_R",  wx=0.20 * c)
    meta.append({**build_action(arm_obj, "run", 20, anim_fp_run, step=2), "mode": "loop"})

    # 4. stomp (once, 18f / 0.60s) — Rule 3 stomp: high right knee lift (~0.18m) -> 0.38..0.54 slam -> shock absorb -> recover
    def anim_fp_stomp(pbs, t, f):
        if t < 0.38:
            u = smoothstep(0.0, 0.34, t)
        elif t <= 0.54:
            s_slam = (t - 0.38) / (0.54 - 0.38)
            u = 1.0 - (s_slam ** 2.2)
        else:
            u = 0.0

        imp = smoothstep(0.53, 0.60, t) * (1.0 - smoothstep(0.60, 0.94, t))
        gamma_l = 0.06 * u + 0.21 * imp
        gamma_r = 0.21 * imp
        dz_hips = -l_leg * (1.0 - math.cos(gamma_l))

        set_hips_world_offset(pbs, dx=0.014 * u, dz_up=dz_hips)
        rw(pbs, "hips",  wz=0.05 * u)
        rw(pbs, "spine", wx=-0.04 * u + 0.11 * imp, wy=0.025 * u)

        # Left support leg stays planted flat at z=0.000m
        rw(pbs, "thigh_L", wx=-gamma_l)
        rw(pbs, "shin_L",  wx=2.0 * gamma_l)
        rw(pbs, "foot_L",  wx=-gamma_l)

        # Right stomping leg: clear lift (~0.18m) -> rapid heavy slam to z=0 -> shock absorb
        rw(pbs, "thigh_R", wx=-0.96 * u - gamma_r)
        rw(pbs, "shin_R",  wx=1.12 * u + 2.0 * gamma_r)
        rw(pbs, "foot_R",  wx=-0.14 * u - gamma_r)
    meta.append({**build_action(arm_obj, "stomp", 18, anim_fp_stomp, step=1), "mode": "once"})

    return meta


def build_fp_legs_scene(mats):
    """Build Stage 4 First-Person Lower-Body Legs collection (slim dark jacket hem + pants + shoes, 9 bones, 4 clips)."""
    col_legs = bpy.data.collections.new("ChenMo_FP_Legs")
    bpy.context.scene.collection.children.link(col_legs)

    jacket_hem_obj = build_fp_jacket_hem_mesh(mats, col_legs)
    pants_obj = build_fp_pants_mesh(mats, col_legs)
    shoes_obj = build_shoes_mesh(mats, col_legs)

    arm_legs = build_fp_legs_armature(col_legs)
    bone_names = [b.name for b in arm_legs.data.bones]
    assert bone_names == FP_LEGS_BONES, f"FP Legs bones mismatch: {bone_names}"

    def hem_weights(co):
        # Keep the waist hips-driven, then blend smoothly into the existing spine bone.
        t = smoothstep(0.875, 1.210, co.z)
        return {"hips": 1.0 - t, "spine": t}

    bind_and_weight_mesh(jacket_hem_obj, arm_legs, hem_weights)
    bind_and_weight_mesh(pants_obj, arm_legs, make_pants_weight_fn())
    bind_and_weight_mesh(shoes_obj, arm_legs, lambda co: {"foot_L": 1.0} if co.x >= 0 else {"foot_R": 1.0})

    # Verify rest-pose bounds & tri budget BEFORE baking animations
    bpy.context.view_layer.update()
    legs_tris, mn, mx = measure_collection_tris_and_bounds(col_legs)
    print(f"[FP Legs] tris={legs_tris}, height={mx.z - mn.z:.4f}m, minZ_B={mn.z:.5f}m, maxZ_B={mx.z:.4f}m")
    assert legs_tris < 4500, f"FP Legs tri budget exceeded: {legs_tris}"
    assert abs(mn.z) <= 0.002, f"FP Legs minZ != 0: {mn.z}"
    assert 1.30 <= mx.z <= 1.34, f"FP Legs torso top outside 1.30..1.34m: {mx.z}"

    legs_anims = create_fp_legs_animations(arm_legs)
    return col_legs, legs_anims


# =====================================================================
# EXPORT & STRICT SELF-VERIFICATION
# =====================================================================
def export_collection_glb(col, filepath):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in col.objects:
        obj.select_set(True)
    filepath.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(filepath),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_skins=True,
        export_def_bones=False,
        export_cameras=False,
        export_lights=False,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
        export_bake_animation=True,
        export_anim_slide_to_zero=True,
        export_rest_position_armature=True,
        export_optimize_animation_size=True,
        export_optimize_animation_keep_anim_armature=True,
        export_image_format="AUTO",
        export_materials="EXPORT",
    )


def measure_collection_tris_and_bounds(col):
    deps = bpy.context.evaluated_depsgraph_get()
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    tris = 0
    for obj in col.objects:
        if obj.type != "MESH":
            continue
        ev = obj.evaluated_get(deps)
        me = ev.to_mesh()
        me.calc_loop_triangles()
        tris += len(me.loop_triangles)
        for v in me.vertices:
            w = ev.matrix_world @ v.co
            mn.x, mn.y, mn.z = min(mn.x, w.x), min(mn.y, w.y), min(mn.z, w.z)
            mx.x, mx.y, mx.z = max(mx.x, w.x), max(mx.y, w.y), max(mx.z, w.z)
        ev.to_mesh_clear()
    return tris, mn, mx


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS

    # 1. Generate & save shared 512x512 atlases (01 packed, 02-04 saved to public/models/textures/)
    atlas_01 = save_variant_pngs()
    mats = create_shared_materials(atlas_01)

    # 2. Build Full-Body Chen Mo Collection
    col_full = bpy.data.collections.new("ChenMo_FullBody")
    bpy.context.scene.collection.children.link(col_full)

    head_obj = build_head_mesh(mats, col_full)
    hair_obj = build_hair_mesh(mats, col_full)
    mask_obj = build_face_mask_mesh(mats, col_full)
    jacket_obj, hand_frames, jacket_v_ranges = build_jacket_mesh(mats, col_full)
    vest_obj = build_vest_mesh(mats, col_full)
    pants_obj = build_pants_mesh(mats, col_full)
    shoes_obj = build_shoes_mesh(mats, col_full)

    # Build Single Shared 22-Bone Armature & Clean Analytical Skin Weights
    arm_full = build_full_armature(col_full)
    bone_names = [b.name for b in arm_full.data.bones]
    assert set(bone_names) == set(MANDATORY_BONES) and len(bone_names) == len(MANDATORY_BONES), f"Bones mismatch: {bone_names}"

    def head_weight_fn(co):
        if co.z >= 1.465:
            return {"head": 1.0}
        if co.z >= 1.395:
            t = smoothstep(1.395, 1.465, co.z)
            return {"neck": 1.0 - t, "head": t}
        t = smoothstep(1.375, 1.395, co.z)
        return {"chest": 1.0 - t, "neck": t}

    bind_and_weight_mesh(head_obj, arm_full, head_weight_fn)
    bind_and_weight_mesh(hair_obj, arm_full, lambda co: {"head": 1.0})
    bind_and_weight_mesh(mask_obj, arm_full, lambda co: {"head": 1.0})
    bind_and_weight_mesh(jacket_obj, arm_full, make_jacket_weight_fn(jacket_v_ranges))
    bind_and_weight_mesh(vest_obj, arm_full, torso_weights)
    bind_and_weight_mesh(pants_obj, arm_full, make_pants_weight_fn())
    bind_and_weight_mesh(shoes_obj, arm_full, lambda co: {"foot_L": 1.0} if co.x >= 0 else {"foot_R": 1.0})

    # 4 Independent Bone-Parented Props (NOT merged into body!)
    fl_obj, _ = build_flashlight_prop("flashlight_right", mats, col_full)
    fl_dir = Vector((-0.42, -0.58, -0.70)).normalized()
    fl_rot = fl_dir.to_track_quat("Z", "Y").to_euler()
    parent_prop_to_bone(fl_obj, arm_full, "hand_R", hand_frames["R"]["grip"] + fl_dir * 0.022, fl_rot, 1.0)

    cb_obj = build_clipboard_prop("clipboard_left", mats, col_full)
    cb_rot = Euler((math.radians(5.0), math.radians(-8.0), math.radians(-38.0)), "XYZ")
    cb_mat = cb_rot.to_matrix()
    cb_pos = hand_frames["L"]["grip"] - (cb_mat @ Vector((0.010, 0.0, 0.132))) * 0.92
    parent_prop_to_bone(cb_obj, arm_full, "hand_L", cb_pos, cb_rot, 0.92)

    radio_obj = build_radio_prop("radio_ch04", mats, col_full)
    parent_prop_to_bone(radio_obj, arm_full, "hips",
                        Vector((-0.172, -0.016 + BODY_Y_CENTER_OFFSET, 0.968)),
                        Euler((math.radians(4.0), math.radians(6.0), math.radians(72.0)), "XYZ"), 1.0)

    badge_obj = build_badge_prop("work_badge", mats, col_full)
    badge_loc = sample_vest_outer(0.088, 1.258, False, 0.0045)
    parent_prop_to_bone(badge_obj, arm_full, "chest", badge_loc, Euler((0.03, 0.0, -0.14), "XYZ"), 1.0)

    # Verify Rest-Pose Bounds & Tri Budget BEFORE Baking Animations!
    bpy.context.view_layer.update()
    full_tris, mn, mx = measure_collection_tris_and_bounds(col_full)
    cx_gltf = (mn.x + mx.x) * 0.5
    cz_gltf = -((mn.y + mx.y) * 0.5)
    print(f"[FullBody] tris={full_tris}, height={mx.z - mn.z:.4f}m, minY_glTF={mn.z:.4f}m, "
          f"centerX={cx_gltf:.4f}m, centerZ={cz_gltf:.4f}m")
    assert full_tris < 15000, f"Full-body tri budget exceeded: {full_tris}"
    assert abs(mn.z) <= 0.001, f"minY != 0: {mn.z}"

    # Build 12 Full-Body Animations & Export char_chenmo.glb
    full_anims = create_full_body_animations(arm_full)
    export_collection_glb(col_full, FULL_GLB_PATH)
    full_bytes = FULL_GLB_PATH.stat().st_size
    print(f"[Export] {FULL_GLB_PATH} -> {full_bytes} bytes ({full_bytes / 1024.0:.1f} KiB), {len(full_anims)} anims")
    assert full_bytes < 819200, f"char_chenmo.glb exceeds 800KB: {full_bytes}"

    # Purge full-body objects & actions cleanly BEFORE building FP arms so FP nodes get exact names
    # (`flashlight_right`, `flashlight_lens_anchor`, `clipboard_left` — ZERO `.001` suffixes!)
    for obj in list(col_full.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.collections.remove(col_full)
    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act, do_unlink=True)
    for me in list(bpy.data.meshes):
        if me.users == 0:
            bpy.data.meshes.remove(me)
    for ar in list(bpy.data.armatures):
        if ar.users == 0:
            bpy.data.armatures.remove(ar)

    # 3. Build & Export First-Person Arms (char_chenmo_fp_arms.glb)
    col_fp, fp_anims = build_fp_arms_scene(mats)
    fp_tris, _, _ = measure_collection_tris_and_bounds(col_fp)
    export_collection_glb(col_fp, FP_GLB_PATH)
    fp_bytes = FP_GLB_PATH.stat().st_size
    print(f"[Export] {FP_GLB_PATH} -> {fp_bytes} bytes ({fp_bytes / 1024.0:.1f} KiB), tris={fp_tris}, {len(fp_anims)} anims")
    assert fp_bytes < 819200, f"char_chenmo_fp_arms.glb exceeds 800KB: {fp_bytes}"

    # Purge FP arms objects & actions cleanly BEFORE building FP legs so nodes/actions get exact names (ZERO `.001` suffixes!)
    for obj in list(col_fp.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.collections.remove(col_fp)
    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act, do_unlink=True)
    for me in list(bpy.data.meshes):
        if me.users == 0:
            bpy.data.meshes.remove(me)
    for ar in list(bpy.data.armatures):
        if ar.users == 0:
            bpy.data.armatures.remove(ar)

    # 4. Build & Export First-Person Lower-Body Legs (char_chenmo_fp_legs.glb)
    col_legs, fp_legs_anims = build_fp_legs_scene(mats)
    fp_legs_tris, _, _ = measure_collection_tris_and_bounds(col_legs)
    export_collection_glb(col_legs, FP_LEGS_GLB_PATH)
    fp_legs_bytes = FP_LEGS_GLB_PATH.stat().st_size
    print(f"[Export] {FP_LEGS_GLB_PATH} -> {fp_legs_bytes} bytes ({fp_legs_bytes / 1024.0:.1f} KiB), tris={fp_legs_tris}, {len(fp_legs_anims)} anims")
    assert fp_legs_bytes < 327680, f"char_chenmo_fp_legs.glb exceeds 320 KiB: {fp_legs_bytes}"

    print("\n=== SUMMARY ===")
    print(f"FP_ORIGIN={FP_ORIGIN} FP_ROTATION={FP_ROTATION} FP_FLASHLIGHT_POS_THREE={FP_FLASHLIGHT_POS_THREE} FP_FLASHLIGHT_OPTICAL_AXIS={FP_FLASHLIGHT_OPTICAL_AXIS}")
    print("FULL_ANIMS:", [(a["name"], a["duration"], a["mode"]) for a in full_anims])
    print("FP_ANIMS:", [(a["name"], a["duration"], a["mode"]) for a in fp_anims])
    print("FP_LEGS_ANIMS:", [(a["name"], a["duration"], a["mode"]) for a in fp_legs_anims])


if __name__ == "__main__":
    main()

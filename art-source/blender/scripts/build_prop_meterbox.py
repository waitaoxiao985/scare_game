"""90 年代中国供电所老式铁皮电表箱（4 户 DD862）Blender 4.5 无头建模与预览脚本。

产出文件（严格限定在 art-source 目录）：
- 工程：d:/scare_game/art-source/blender/scenes/prop_meterbox_90s.blend
- 导出：d:/scare_game/art-source/exports/prop_meterbox_90s.glb
- 预览：d:/scare_game/art-source/references/prop_meterbox_preview.png

运行命令（PowerShell 5.1）：
& "F:\Blender\blender-4.5.17-windows-x64\blender.exe" -b --factory-startup -P "d:\scare_game\art-source\blender\scripts\build_prop_meterbox.py"
"""

import json
import math
import os
import struct
import tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

# =============================================================================
# 路径与全局尺寸约束（对齐 src/scene/corridorModels.ts）
# Blender: +X 右, -Y 前(正面朝向), +Z 上  ->  glTF (Y-up): +X 右, +Z 前, +Y 上
# =============================================================================
ART_ROOT = r"D:/scare_game/art-source"
BLEND_PATH = os.path.join(ART_ROOT, "blender", "scenes", "prop_meterbox_90s.blend")
GLB_PATH = os.path.join(ART_ROOT, "exports", "prop_meterbox_90s.glb")
PREVIEW_PATH = os.path.join(ART_ROOT, "references", "prop_meterbox_preview.png")

CAB_W = 0.80  # X: -0.40 .. +0.40
CAB_H = 0.94  # Z: -0.47 .. +0.47
CAB_D = 0.26  # Y: -0.13 (front) .. +0.13 (back)

HINGE_PIVOT = Vector((-0.38, -0.13, 0.0))  # glTF (-0.38, 0.0, +0.13)

# 4 只 DD862 机械电度表中心 (X, Z)（上部壳体中心）
METER_CENTERS = [
    (-0.175, 0.255),  # 0: 左上 (401)
    (0.175, 0.255),   # 1: 右上 (402)
    (-0.175, -0.035), # 2: 左下 (403)
    (0.175, -0.035),  # 3: 右下 (404)
]

os.makedirs(os.path.dirname(BLEND_PATH), exist_ok=True)
os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)
os.makedirs(os.path.dirname(PREVIEW_PATH), exist_ok=True)


# =============================================================================
# 纯 NumPy 程序化 PBR 贴图与矢量字形渲染（零 PIL 依赖）
# =============================================================================
def _value_noise_2d(h, w, grid_h, grid_w, rng):
    """可平铺双线性插值 2D 值噪声，返回 [0, 1] float32 数组 (h, w)。"""
    grid = rng.random((grid_h, grid_w), dtype=np.float32)
    ys = np.linspace(0.0, grid_h, h, endpoint=False, dtype=np.float32)
    xs = np.linspace(0.0, grid_w, w, endpoint=False, dtype=np.float32)
    y0 = np.floor(ys).astype(np.int32) % grid_h
    x0 = np.floor(xs).astype(np.int32) % grid_w
    y1 = (y0 + 1) % grid_h
    x1 = (x0 + 1) % grid_w
    fy = ys - np.floor(ys)
    fx = xs - np.floor(xs)
    fy = fy * fy * (3.0 - 2.0 * fy)
    fx = fx * fx * (3.0 - 2.0 * fx)
    c00 = grid[np.ix_(y0, x0)]
    c10 = grid[np.ix_(y0, x1)]
    c01 = grid[np.ix_(y1, x0)]
    c11 = grid[np.ix_(y1, x1)]
    top = c00 * (1.0 - fx[None, :]) + c10 * fx[None, :]
    bot = c01 * (1.0 - fx[None, :]) + c11 * fx[None, :]
    return top * (1.0 - fy[:, None]) + bot * fy[:, None]


def fbm_noise(h, w, octaves, seed=42):
    rng = np.random.default_rng(seed)
    acc = np.zeros((h, w), dtype=np.float32)
    amp = 1.0
    norm = 0.0
    for gh, gw in octaves:
        acc += _value_noise_2d(h, w, gh, gw, rng) * amp
        norm += amp
        amp *= 0.5
    return acc / max(norm, 1e-6)


def _draw_segment(canvas, x0, y0, x1, y1, radius, color, alpha=1.0):
    """在 canvas (H, W, 3) 顶向下像素坐标中抗锯齿绘制圆头线段。"""
    h, w = canvas.shape[:2]
    pad = int(math.ceil(radius + 2.0))
    ix0 = max(0, int(min(x0, x1)) - pad)
    ix1 = min(w, int(max(x0, x1)) + pad + 1)
    iy0 = max(0, int(min(y0, y1)) - pad)
    iy1 = min(h, int(max(y0, y1)) + pad + 1)
    if ix0 >= ix1 or iy0 >= iy1:
        return
    yy, xx = np.mgrid[iy0:iy1, ix0:ix1].astype(np.float32)
    vx, vy = x1 - x0, y1 - y0
    l2 = vx * vx + vy * vy
    if l2 < 1e-6:
        dist = np.hypot(xx - x0, yy - y0)
    else:
        t = np.clip(((xx - x0) * vx + (yy - y0) * vy) / l2, 0.0, 1.0)
        dist = np.hypot(xx - (x0 + t * vx), yy - (y0 + t * vy))
    cov = np.clip(radius + 0.7 - dist, 0.0, 1.0) * alpha
    col = np.array(color, dtype=np.float32)[None, None, :]
    canvas[iy0:iy1, ix0:ix1] = canvas[iy0:iy1, ix0:ix1] * (1.0 - cov[..., None]) + col * cov[..., None]


def _draw_rect(canvas, x0, y0, x1, y1, color, alpha=1.0):
    h, w = canvas.shape[:2]
    ix0, ix1 = max(0, int(round(x0))), min(w, int(round(x1)))
    iy0, iy1 = max(0, int(round(y0))), min(h, int(round(y1)))
    if ix0 >= ix1 or iy0 >= iy1:
        return
    col = np.array(color, dtype=np.float32)[None, None, :]
    canvas[iy0:iy1, ix0:ix1] = canvas[iy0:iy1, ix0:ix1] * (1.0 - alpha) + col * alpha


def _draw_polygon(canvas, pts, color, alpha=1.0):
    h, w = canvas.shape[:2]
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    ix0 = max(0, int(math.floor(min(xs))) - 1)
    ix1 = min(w, int(math.ceil(max(xs))) + 2)
    iy0 = max(0, int(math.floor(min(ys))) - 1)
    iy1 = min(h, int(math.ceil(max(ys))) + 2)
    if ix0 >= ix1 or iy0 >= iy1:
        return
    yy, xx = np.mgrid[iy0:iy1, ix0:ix1].astype(np.float32) + 0.5
    inside = np.zeros_like(xx, dtype=bool)
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        cond = ((y1 > yy) != (y2 > yy)) & (xx < (x2 - x1) * (yy - y1) / (y2 - y1 + 1e-9) + x1)
        inside ^= cond
    col = np.array(color, dtype=np.float32)
    sub = canvas[iy0:iy1, ix0:ix1]
    sub[inside] = sub[inside] * (1.0 - alpha) + col * alpha


def _draw_circle(canvas, cx, cy, r, color, alpha=1.0):
    h, w = canvas.shape[:2]
    pad = int(math.ceil(r + 2))
    ix0, ix1 = max(0, int(cx) - pad), min(w, int(cx) + pad + 1)
    iy0, iy1 = max(0, int(cy) - pad), min(h, int(cy) + pad + 1)
    if ix0 >= ix1 or iy0 >= iy1:
        return
    yy, xx = np.mgrid[iy0:iy1, ix0:ix1].astype(np.float32)
    cov = np.clip(r + 0.7 - np.hypot(xx - cx, yy - cy), 0.0, 1.0) * alpha
    col = np.array(color, dtype=np.float32)[None, None, :]
    canvas[iy0:iy1, ix0:ix1] = canvas[iy0:iy1, ix0:ix1] * (1.0 - cov[..., None]) + col * cov[..., None]


# 黑体风格矢量笔画库（归一化 [0..1] 坐标系，顶向下）
GLYPH_STROKES = {
    "止": [
        ((0.52, 0.08), (0.52, 0.88)),
        ((0.52, 0.45), (0.86, 0.45)),
        ((0.24, 0.34), (0.24, 0.88)),
        ((0.08, 0.88), (0.94, 0.88)),
    ],
    "步": [
        ((0.50, 0.05), (0.50, 0.40)),
        ((0.50, 0.22), (0.82, 0.22)),
        ((0.24, 0.16), (0.24, 0.40)),
        ((0.08, 0.40), (0.92, 0.40)),
        ((0.50, 0.40), (0.50, 0.70)),
        ((0.30, 0.52), (0.14, 0.72)),
        ((0.72, 0.52), (0.86, 0.66)),
        ((0.72, 0.60), (0.45, 0.82)),
        ((0.45, 0.82), (0.14, 0.94)),
    ],
    "高": [
        ((0.46, 0.04), (0.54, 0.12)),
        ((0.10, 0.16), (0.90, 0.16)),
        ((0.26, 0.26), (0.74, 0.26)),
        ((0.26, 0.26), (0.26, 0.44)),
        ((0.74, 0.26), (0.74, 0.44)),
        ((0.26, 0.44), (0.74, 0.44)),
        ((0.14, 0.54), (0.86, 0.54)),
        ((0.14, 0.54), (0.14, 0.94)),
        ((0.86, 0.54), (0.86, 0.94)),
        ((0.86, 0.94), (0.76, 0.90)),
        ((0.34, 0.66), (0.66, 0.66)),
        ((0.34, 0.66), (0.34, 0.84)),
        ((0.66, 0.66), (0.66, 0.84)),
        ((0.34, 0.84), (0.66, 0.84)),
    ],
    "压": [
        ((0.16, 0.14), (0.90, 0.14)),
        ((0.18, 0.14), (0.16, 0.64)),
        ((0.16, 0.64), (0.08, 0.92)),
        ((0.30, 0.54), (0.82, 0.54)),
        ((0.56, 0.26), (0.56, 0.88)),
        ((0.22, 0.88), (0.92, 0.88)),
        ((0.72, 0.64), (0.82, 0.76)),
    ],
    "危": [
        ((0.40, 0.06), (0.18, 0.26)),
        ((0.36, 0.14), (0.68, 0.14)),
        ((0.68, 0.14), (0.54, 0.30)),
        ((0.20, 0.32), (0.88, 0.32)),
        ((0.22, 0.32), (0.20, 0.68)),
        ((0.20, 0.68), (0.10, 0.94)),
        ((0.34, 0.48), (0.78, 0.48)),
        ((0.78, 0.48), (0.76, 0.72)),
        ((0.76, 0.72), (0.64, 0.68)),
        ((0.36, 0.48), (0.36, 0.88)),
        ((0.36, 0.88), (0.88, 0.88)),
        ((0.88, 0.88), (0.90, 0.76)),
    ],
    "险": [
        ((0.10, 0.14), (0.30, 0.14)),
        ((0.30, 0.14), (0.20, 0.38)),
        ((0.20, 0.38), (0.32, 0.60)),
        ((0.32, 0.60), (0.20, 0.72)),
        ((0.12, 0.14), (0.12, 0.94)),
        ((0.64, 0.08), (0.36, 0.42)),
        ((0.64, 0.08), (0.94, 0.42)),
        ((0.46, 0.42), (0.82, 0.42)),
        ((0.44, 0.56), (0.48, 0.74)),
        ((0.62, 0.54), (0.64, 0.74)),
        ((0.84, 0.54), (0.76, 0.80)),
        ((0.34, 0.88), (0.94, 0.88)),
    ],
    "0": [((0.2, 0.1), (0.8, 0.1)), ((0.8, 0.1), (0.8, 0.9)), ((0.8, 0.9), (0.2, 0.9)), ((0.2, 0.9), (0.2, 0.1))],
    "1": [((0.52, 0.1), (0.52, 0.9)), ((0.32, 0.24), (0.52, 0.1)), ((0.30, 0.9), (0.74, 0.9))],
    "2": [((0.2, 0.22), (0.34, 0.1)), ((0.34, 0.1), (0.76, 0.1)), ((0.76, 0.1), (0.82, 0.32)), ((0.82, 0.32), (0.2, 0.9)), ((0.2, 0.9), (0.84, 0.9))],
    "3": [((0.2, 0.1), (0.8, 0.1)), ((0.8, 0.1), (0.8, 0.9)), ((0.2, 0.9), (0.8, 0.9)), ((0.28, 0.48), (0.8, 0.48))],
    "4": [((0.70, 0.1), (0.18, 0.62)), ((0.18, 0.62), (0.86, 0.62)), ((0.70, 0.1), (0.70, 0.9))],
    "5": [((0.82, 0.1), (0.22, 0.1)), ((0.22, 0.1), (0.22, 0.46)), ((0.22, 0.46), (0.78, 0.46)), ((0.78, 0.46), (0.82, 0.88)), ((0.82, 0.88), (0.20, 0.88))],
    "6": [((0.78, 0.1), (0.22, 0.1)), ((0.22, 0.1), (0.22, 0.9)), ((0.22, 0.9), (0.82, 0.9)), ((0.82, 0.9), (0.82, 0.50)), ((0.82, 0.50), (0.22, 0.50))],
    "7": [((0.18, 0.1), (0.84, 0.1)), ((0.84, 0.1), (0.42, 0.9))],
    "8": [((0.2, 0.1), (0.8, 0.1)), ((0.8, 0.1), (0.8, 0.9)), ((0.8, 0.9), (0.2, 0.9)), ((0.2, 0.9), (0.2, 0.1)), ((0.2, 0.48), (0.8, 0.48))],
    "9": [((0.8, 0.5), (0.2, 0.5)), ((0.2, 0.5), (0.2, 0.1)), ((0.2, 0.1), (0.8, 0.1)), ((0.8, 0.1), (0.8, 0.9)), ((0.8, 0.9), (0.24, 0.9))],
    "D": [((0.2, 0.1), (0.2, 0.9)), ((0.2, 0.1), (0.64, 0.1)), ((0.64, 0.1), (0.84, 0.3)), ((0.84, 0.3), (0.84, 0.7)), ((0.84, 0.7), (0.64, 0.9)), ((0.64, 0.9), (0.2, 0.9))],
    "k": [((0.22, 0.1), (0.22, 0.9)), ((0.76, 0.34), (0.24, 0.62)), ((0.44, 0.52), (0.80, 0.9))],
    "W": [((0.10, 0.12), (0.28, 0.9)), ((0.28, 0.9), (0.50, 0.40)), ((0.50, 0.40), (0.72, 0.9)), ((0.72, 0.9), (0.90, 0.12))],
    "h": [((0.22, 0.1), (0.22, 0.9)), ((0.22, 0.48), (0.76, 0.48)), ((0.76, 0.48), (0.76, 0.9))],
    "V": [((0.16, 0.12), (0.50, 0.9)), ((0.50, 0.9), (0.84, 0.12))],
    "A": [((0.50, 0.1), (0.16, 0.9)), ((0.50, 0.1), (0.84, 0.9)), ((0.28, 0.64), (0.72, 0.64))],
    "-": [((0.20, 0.50), (0.80, 0.50))],
    ".": [((0.46, 0.84), (0.54, 0.84))],
    "H": [((0.22, 0.1), (0.22, 0.9)), ((0.78, 0.1), (0.78, 0.9)), ((0.22, 0.50), (0.78, 0.50))],
    "z": [((0.22, 0.36), (0.78, 0.36)), ((0.78, 0.36), (0.22, 0.9)), ((0.22, 0.9), (0.78, 0.9))],
}


def draw_text(canvas, text, x0, y0, char_w, char_h, spacing, stroke_r, color, alpha=1.0):
    cx = x0
    for ch in text:
        strokes = GLYPH_STROKES.get(ch)
        if strokes:
            for (sx0, sy0), (sx1, sy1) in strokes:
                _draw_segment(
                    canvas,
                    cx + sx0 * char_w,
                    y0 + sy0 * char_h,
                    cx + sx1 * char_w,
                    y0 + sy1 * char_h,
                    stroke_r,
                    color,
                    alpha=alpha,
                )
        cx += char_w + spacing


def make_packed_image(name, rgb_top_down, colorspace="sRGB"):
    """将顶向下 (H, W, 3) float32 [0..1] 数组写入 bpy.data.images 并 .pack()。"""
    h, w, _ = rgb_top_down.shape
    flipped = np.flipud(np.clip(rgb_top_down, 0.0, 1.0))
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[..., :3] = flipped[..., :3]
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=False, float_buffer=False)
    img.pixels.foreach_set(rgba.ravel())
    img.update()
    img.pack()
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    return img


def generate_textures():
    """生成 512x512 做旧 PBR 贴图（全 numpy 程序化生成）。"""
    S = 512

    # ------------------------------------------------------------------
    # 1. 90年代供电所深灰绿/军绿烤漆铁皮 + 边缘掉漆 + 暗红褐铁锈与角落积尘
    # ------------------------------------------------------------------
    n_coarse = fbm_noise(S, S, [(5, 5), (11, 11), (22, 22), (44, 44)], seed=111)
    n_fine = fbm_noise(S, S, [(32, 32), (64, 64), (128, 128)], seed=112)
    n_streaks = fbm_noise(S, S, [(3, 28), (7, 64), (14, 128)], seed=113)

    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    u = xx / S
    v_top_down = yy / S  # 0=top, 1=bottom

    # 边缘掉漆（门框、合页边与上下折边）
    edge_d = np.minimum(np.minimum(u, 1.0 - u), np.minimum(v_top_down, 1.0 - v_top_down))
    edge_wear = np.clip((0.048 - edge_d) / 0.048, 0.0, 1.0) * (0.30 + 0.95 * n_coarse)

    # 底部潮湿锈蚀带 + 斑驳垂直锈滴（克制、深沉，避免廉价大块亮橙）
    bottom_zone = np.clip((v_top_down - 0.74) / 0.26, 0.0, 1.0) ** 1.35 * (0.45 + 0.85 * n_coarse)
    drip_zone = (
        np.clip((v_top_down - 0.50) / 0.50, 0.0, 1.0)
        * np.clip((n_streaks - 0.62) * 3.6, 0.0, 1.0)
        * (0.55 + 0.45 * n_fine)
    )
    spot_rust = np.clip((n_coarse * 0.6 + n_fine * 0.4 - 0.68) * 4.8, 0.0, 1.0)

    rust_raw = np.clip(bottom_zone * 0.95 + drip_zone * 0.85 + edge_wear * 0.88 + spot_rust * 0.65, 0.0, 1.0)
    rust_hard = np.clip((rust_raw - 0.38) * 3.1, 0.0, 1.0)
    # 锈斑外围暗褐漆皮鼓包过渡边
    rust_halo = np.clip((rust_raw - 0.26) * 2.4, 0.0, 1.0) * (1.0 - rust_hard)

    # 沉稳的 90 年代供电所深灰绿/军绿工业烤漆（低饱和冷军绿）
    base_paint = np.zeros((S, S, 3), dtype=np.float32)
    base_paint[..., 0] = 0.088 + 0.036 * n_coarse + 0.014 * n_fine
    base_paint[..., 1] = 0.148 + 0.052 * n_coarse + 0.018 * n_fine
    base_paint[..., 2] = 0.118 + 0.040 * n_coarse + 0.014 * n_fine

    # 角落、顶部与缝隙积尘（暗灰绿尘垢）
    top_grime = np.clip((0.14 - v_top_down) / 0.14, 0.0, 1.0) * (0.5 + 0.5 * n_streaks)
    corner_dust = np.clip((0.09 - edge_d) / 0.09, 0.0, 1.0) * 0.45
    dust_mask = np.clip(top_grime * 0.55 + corner_dust, 0.0, 0.68)
    dust_col = np.array([0.055, 0.062, 0.056], dtype=np.float32)
    base_paint = base_paint * (1.0 - dust_mask[..., None]) + dust_col * dust_mask[..., None]

    # 真实深红褐氧化铁锈（暗棕底 + 局部砖红氧化铁 + 微量暗赭粉锈）
    rust_col = np.zeros((S, S, 3), dtype=np.float32)
    rust_col[..., 0] = 0.145 + 0.135 * n_fine + 0.065 * n_coarse
    rust_col[..., 1] = 0.052 + 0.052 * n_fine + 0.024 * n_coarse
    rust_col[..., 2] = 0.028 + 0.020 * n_fine

    cab_albedo = base_paint * (1.0 - rust_hard[..., None]) + rust_col * rust_hard[..., None]
    # 锈晕边缘压暗（模拟漆皮剥落阴影）
    cab_albedo *= (1.0 - 0.35 * rust_halo[..., None])
    # 细微垂直雨水流痕
    streak_dark = np.clip((n_streaks - 0.58) * 1.4, 0.0, 0.24)
    cab_albedo *= (1.0 - streak_dark[..., None])

    # 粗糙度（烤漆 0.50~0.64，铁锈与灰尘 0.86~0.96，边缘磨亮钢底 0.28）
    cab_rough = 0.52 + 0.14 * n_fine + 0.34 * rust_hard + 0.16 * dust_mask
    bare_edge = np.clip((edge_wear - 0.72) * 3.5, 0.0, 1.0) * (1.0 - rust_hard * 0.7)
    cab_rough = np.clip(cab_rough * (1.0 - bare_edge * 0.48), 0.26, 0.96)
    cab_rough_rgb = np.repeat(cab_rough[..., None], 3, axis=-1)

    # 凹凸（锤纹漆颗粒 + 掉漆凹陷台阶 + 锈蚀粗颗粒）
    cab_bump = 0.58 + 0.09 * (n_fine - 0.5) - 0.30 * rust_hard + 0.16 * (n_fine * rust_hard)
    cab_bump_rgb = np.repeat(np.clip(cab_bump, 0.0, 1.0)[..., None], 3, axis=-1)

    # ------------------------------------------------------------------
    # 2. 黄黑斑驳"止步/高压危险"闪电三角警示牌 + 门内泛黄抄表记录卡 (Atlas 512x512)
    # ------------------------------------------------------------------
    atlas = np.full((S, S, 3), 0.10, dtype=np.float32)

    px0, py0, px1, py1 = 10, 12, 346, 500
    # 浓郁做旧工业警示铬黄（AgX 下呈沉稳复古黄，不发白）
    yel = np.array([0.72, 0.51, 0.055], dtype=np.float32)
    blk = np.array([0.042, 0.042, 0.040], dtype=np.float32)
    red_bolt = np.array([0.58, 0.065, 0.045], dtype=np.float32)

    _draw_rect(atlas, px0, py0, px1, py1, blk)
    _draw_rect(atlas, px0 + 10, py0 + 10, px1 - 10, py1 - 10, yel)
    _draw_rect(atlas, px0 + 16, py0 + 16, px1 - 16, py1 - 16, blk)
    _draw_rect(atlas, px0 + 23, py0 + 23, px1 - 23, py1 - 23, yel)

    # 上半部醒目黑边黄色警告三角形
    cx = (px0 + px1) * 0.5
    _draw_polygon(atlas, [(cx, 52.0), (px1 - 42.0, 276.0), (px0 + 42.0, 276.0)], blk)
    _draw_polygon(atlas, [(cx, 84.0), (px1 - 69.0, 259.0), (px0 + 69.0, 259.0)], yel)

    # 经典高压锯齿闪电（粗黑主体 + 暗红内芯）
    bolt_pts = [
        (cx + 8, 108),
        (cx + 32, 108),
        (cx + 3, 166),
        (cx + 28, 166),
        (cx - 12, 232),
        (cx + 4, 234),
        (cx - 28, 251),
        (cx - 22, 217),
        (cx - 10, 223),
        (cx + 5, 182),
        (cx - 21, 182),
    ]
    _draw_polygon(atlas, bolt_pts, blk)
    bolt_inner = [
        (cx + 12, 114),
        (cx + 24, 114),
        (cx - 2, 171),
        (cx + 18, 171),
        (cx - 17, 235),
        (cx - 1, 177),
        (cx - 15, 177),
    ]
    _draw_polygon(atlas, bolt_inner, red_bolt, alpha=0.80)

    # 黑条分隔 + 粗黑体 "止 步" / "高 压 危 险"
    _draw_rect(atlas, px0 + 26, 290, px1 - 26, 300, blk)
    draw_text(atlas, "止步", px0 + 72, 314, 74, 68, 44, 5.5, blk)
    draw_text(atlas, "高压危险", px0 + 34, 404, 58, 62, 12, 4.8, blk)

    # 4 角锈蚀铆钉孔 + 垂直锈泪
    for rx, ry in [(px0 + 27, py0 + 27), (px1 - 27, py0 + 27), (px0 + 27, py1 - 27), (px1 - 27, py1 - 27)]:
        _draw_circle(atlas, rx, ry, 8.0, (0.20, 0.08, 0.035), alpha=0.92)
        _draw_circle(atlas, rx, ry, 4.0, (0.06, 0.055, 0.05), alpha=1.0)

    # --- 2B. 门内泛黄《抄表记录卡》区 (x: 360..502, y: 20..492) ---
    lx0, ly0, lx1, ly1 = 360, 20, 502, 492
    paper_col = np.array([0.64, 0.57, 0.42], dtype=np.float32)
    ink_blue = np.array([0.10, 0.16, 0.28], dtype=np.float32)
    ink_red = np.array([0.52, 0.10, 0.08], dtype=np.float32)
    _draw_rect(atlas, lx0, ly0, lx1, ly1, paper_col)
    _draw_rect(atlas, lx0 + 6, ly0 + 6, lx1 - 6, ly1 - 6, (0.60, 0.53, 0.39))
    _draw_rect(atlas, lx0 + 12, ly0 + 48, lx1 - 12, ly0 + 53, ink_red)
    draw_text(atlas, "404", lx0 + 34, ly0 + 16, 20, 26, 6, 2.2, ink_red)
    for r in range(11):
        ry = ly0 + 72 + r * 36
        _draw_rect(atlas, lx0 + 12, ry, lx1 - 12, ry + 2, ink_blue, alpha=0.72)
    _draw_rect(atlas, lx0 + 56, ly0 + 56, lx0 + 58, ly1 - 16, ink_blue, alpha=0.72)
    _draw_rect(atlas, lx0 + 100, ly0 + 56, lx0 + 102, ly1 - 16, ink_blue, alpha=0.72)
    for idx, (room, val) in enumerate([("401", "184"), ("402", "291"), ("403", "310"), ("404", "404")]):
        ry = ly0 + 82 + idx * 72
        draw_text(atlas, room, lx0 + 16, ry, 10, 16, 2, 1.4, ink_blue, alpha=0.88)
        draw_text(atlas, val, lx0 + 64, ry, 10, 16, 2, 1.4, ink_red if room == "404" else ink_blue, alpha=0.90)
    _draw_circle(atlas, lx0 + 106, ly1 - 56, 22, ink_red, alpha=0.40)
    _draw_circle(atlas, lx0 + 106, ly1 - 56, 17, paper_col, alpha=0.45)

    # 警示牌边缘崩瓷生锈 + 污渍划痕
    n_p1 = fbm_noise(S, S, [(8, 8), (16, 16), (32, 32), (64, 64)], seed=211)
    n_p2 = fbm_noise(S, S, [(5, 40), (10, 80)], seed=212)
    sign_u = np.clip((xx - px0) / max(px1 - px0, 1), 0.0, 1.0)
    sign_v = np.clip((yy - py0) / max(py1 - py0, 1), 0.0, 1.0)
    sign_edge = np.minimum(np.minimum(sign_u, 1.0 - sign_u), np.minimum(sign_v, 1.0 - sign_v))
    in_sign = (xx >= px0) & (xx <= px1) & (yy >= py0) & (yy <= py1)
    sign_chip = np.clip((0.085 - sign_edge) / 0.085, 0.0, 1.0) * (0.35 + 0.95 * n_p1)
    sign_spot = np.clip((n_p1 - 0.66) * 5.0, 0.0, 1.0)
    sign_rust = np.clip((sign_chip * 0.95 + sign_spot * 0.60 - 0.36) * 2.9, 0.0, 1.0) * in_sign.astype(np.float32)

    rust_enamel = np.array([0.18, 0.07, 0.032], dtype=np.float32)[None, None, :]
    atlas = atlas * (1.0 - sign_rust[..., None]) + rust_enamel * sign_rust[..., None]
    grime = np.clip((n_p2 - 0.48) * 0.52 + (n_p1 - 0.48) * 0.24, 0.0, 0.38)
    atlas *= (1.0 - grime[..., None])

    # ------------------------------------------------------------------
    # 3. 4 只 DD862 机械电度表内部铭牌 + 数字滚轮窗 (2x2 图集 512x512)
    #    深沉高对比度：泛黄铝牌底 + 纯黑滚轮槽 + 锐利黑字型号与刻度
    # ------------------------------------------------------------------
    m_atlas = np.full((S, S, 3), 0.06, dtype=np.float32)
    readings = [
        ("0184", "2", "401"),
        ("0291", "5", "402"),
        ("0310", "7", "403"),
        ("0040", "4", "404"),
    ]
    n_m = fbm_noise(S, S, [(12, 12), (32, 32), (64, 64)], seed=313)
    for idx, (int_digits, dec_digit, room_no) in enumerate(readings):
        col_i = idx % 2
        row_i = idx // 2
        ox = col_i * 256
        oy = row_i * 256
        # 泛黄氧化铝铭牌底（亮度克制，避免 AgX 下发白过曝）
        plate_bg = (0.56, 0.53, 0.45) if idx != 3 else (0.50, 0.46, 0.38)
        _draw_rect(m_atlas, ox + 8, oy + 8, ox + 248, oy + 248, plate_bg)
        # 外黑细框
        border_c = (0.05, 0.05, 0.05)
        _draw_rect(m_atlas, ox + 14, oy + 14, ox + 242, oy + 19, border_c)
        _draw_rect(m_atlas, ox + 14, oy + 237, ox + 242, oy + 242, border_c)
        _draw_rect(m_atlas, ox + 14, oy + 14, ox + 19, oy + 242, border_c)
        _draw_rect(m_atlas, ox + 237, oy + 14, ox + 242, oy + 242, border_c)

        # 顶部单位 kW·h
        draw_text(m_atlas, "kW.h", ox + 82, oy + 24, 17, 21, 5, 2.2, (0.04, 0.04, 0.04))

        # 5 位机械数字滚轮计度器（前 4 位纯黑轮白字，第 5 位暗红轮白字小数位）
        win_x0, win_y0, win_x1, win_y1 = ox + 30, oy + 52, ox + 226, oy + 98
        _draw_rect(m_atlas, win_x0 - 5, win_y0 - 5, win_x1 + 5, win_y1 + 5, (0.025, 0.025, 0.028))
        cell_w = (win_x1 - win_x0) / 5.0
        for d_i in range(5):
            dx0 = win_x0 + d_i * cell_w + 2.5
            dx1 = win_x0 + (d_i + 1) * cell_w - 2.5
            drum_col = (0.52, 0.06, 0.05) if d_i == 4 else (0.055, 0.058, 0.060)
            _draw_rect(m_atlas, dx0, win_y0 + 2, dx1, win_y1 - 2, drum_col)
            _draw_rect(m_atlas, dx0, win_y0 + 2, dx1, win_y0 + 8, (0.015, 0.015, 0.015), alpha=0.65)
            _draw_rect(m_atlas, dx0, win_y1 - 8, dx1, win_y1 - 2, (0.015, 0.015, 0.015), alpha=0.65)
            ch = dec_digit if d_i == 4 else int_digits[d_i]
            draw_text(m_atlas, ch, dx0 + 5, win_y0 + 8, cell_w - 15, 29, 0, 2.3, (0.90, 0.88, 0.80))

        # 型号与电压规格铭牌文字
        draw_text(m_atlas, "DD862-4", ox + 48, oy + 106, 18, 22, 4, 2.2, (0.04, 0.04, 0.04))
        draw_text(m_atlas, "220V 50Hz", ox + 40, oy + 134, 14, 16, 4, 1.7, (0.08, 0.08, 0.08))

        # 铝盘槽底色与刻度标尺
        _draw_rect(m_atlas, ox + 28, oy + 160, ox + 228, oy + 194, (0.02, 0.02, 0.025))
        for t_i in range(15):
            tx = ox + 44 + t_i * 12
            th = 12 if t_i % 5 == 0 else 7
            _draw_rect(m_atlas, tx, oy + 197, tx + 2.5, oy + 197 + th, (0.05, 0.05, 0.05))
        # 转向红箭头
        _draw_segment(m_atlas, ox + 66, oy + 220, ox + 158, oy + 220, 2.4, (0.58, 0.08, 0.06))
        _draw_segment(m_atlas, ox + 145, oy + 212, ox + 158, oy + 220, 2.4, (0.58, 0.08, 0.06))
        _draw_segment(m_atlas, ox + 145, oy + 228, ox + 158, oy + 220, 2.4, (0.58, 0.08, 0.06))
        # 角落红字户号（401/402/403/404）
        draw_text(m_atlas, room_no, ox + 178, oy + 210, 12, 17, 3, 1.8, (0.58, 0.08, 0.06))

    m_atlas *= (0.86 + 0.18 * n_m[..., None])

    # ------------------------------------------------------------------
    # 4. 镀锌穿线铁皮管与合页做旧纹理 (512x512)
    # ------------------------------------------------------------------
    ng1 = fbm_noise(S, S, [(8, 8), (24, 24), (64, 64)], seed=411)
    ng2 = fbm_noise(S, S, [(4, 32), (12, 96)], seed=412)
    galv_alb = np.zeros((S, S, 3), dtype=np.float32)
    galv_alb[..., 0] = 0.28 + 0.13 * ng1 - 0.07 * ng2
    galv_alb[..., 1] = 0.30 + 0.13 * ng1 - 0.06 * ng2
    galv_alb[..., 2] = 0.29 + 0.12 * ng1 - 0.07 * ng2
    g_rust = np.clip((ng1 * 0.65 + ng2 * 0.35 - 0.63) * 3.8, 0.0, 0.72)
    g_rust_col = np.array([0.24, 0.11, 0.05], dtype=np.float32)[None, None, :]
    galv_alb = galv_alb * (1.0 - g_rust[..., None]) + g_rust_col * g_rust[..., None]

    # ------------------------------------------------------------------
    # 5. 铝盘表面纹理（拉丝银铝 + 经典黑红转速标记块，256x256）
    # ------------------------------------------------------------------
    disc_img = np.full((256, 256, 3), 0.76, dtype=np.float32)
    dy, dx = np.mgrid[0:256, 0:256].astype(np.float32) - 128.0
    rr = np.hypot(dx, dy)
    ang = np.arctan2(dy, dx)
    rings = 0.045 * np.sin(rr * 1.4) + 0.02 * np.cos(ang * 24.0)
    disc_img += rings[..., None]
    # 边缘经典黑色计数块 + 外缘红边记号（转到朝前位置非常醒目）
    mark = (rr > 84.0) & (np.abs(ang) < 0.24)
    disc_img[mark] = np.array([0.05, 0.04, 0.04], dtype=np.float32)
    red_edge = (rr > 110.0) & (np.abs(ang) < 0.45)
    disc_img[red_edge] = np.array([0.70, 0.08, 0.06], dtype=np.float32)

    return {
        "cab_albedo": make_packed_image("Tex_MeterCab_Albedo", cab_albedo, "sRGB"),
        "cab_rough": make_packed_image("Tex_MeterCab_Rough", cab_rough_rgb, "Non-Color"),
        "cab_bump": make_packed_image("Tex_MeterCab_Bump", cab_bump_rgb, "Non-Color"),
        "plaque": make_packed_image("Tex_MeterPlaque_Atlas", atlas, "sRGB"),
        "meter_face": make_packed_image("Tex_DD862_FaceAtlas", m_atlas, "sRGB"),
        "galv": make_packed_image("Tex_GalvPipe_Albedo", galv_alb, "sRGB"),
        "disc": make_packed_image("Tex_MeterDisc_Albedo", disc_img, "sRGB"),
    }


# =============================================================================
# PBR 材质构建
# =============================================================================
def _new_bsdf_mat(name):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (400, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (100, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat, nt, bsdf


def _add_tex_node(nt, img, loc):
    node = nt.nodes.new("ShaderNodeTexImage")
    node.image = img
    node.location = loc
    return node


def build_materials(tex):
    mats = {}

    # 1. 铁皮箱壳做旧深灰绿烤漆 + 锈迹
    m, nt, bsdf = _new_bsdf_mat("Mat_CabinetSteel")
    t_alb = _add_tex_node(nt, tex["cab_albedo"], (-380, 260))
    t_rgh = _add_tex_node(nt, tex["cab_rough"], (-380, -20))
    t_bmp = _add_tex_node(nt, tex["cab_bump"], (-380, -300))
    bump = nt.nodes.new("ShaderNodeBump")
    bump.location = (-120, -260)
    bump.inputs["Strength"].default_value = 0.25
    bump.inputs["Distance"].default_value = 0.004
    nt.links.new(t_alb.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(t_rgh.outputs["Color"], bsdf.inputs["Roughness"])
    nt.links.new(t_bmp.outputs["Color"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Metallic"].default_value = 0.40
    mats["cabinet"] = m

    # 2. 镀锌穿线管 / 抱箍 / 合页 / 锁扣
    m, nt, bsdf = _new_bsdf_mat("Mat_GalvanizedSteel")
    t_g = _add_tex_node(nt, tex["galv"], (-320, 120))
    nt.links.new(t_g.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Metallic"].default_value = 0.82
    bsdf.inputs["Roughness"].default_value = 0.42
    mats["galv"] = m

    # 3. 箱内深黑灰背板
    m, nt, bsdf = _new_bsdf_mat("Mat_InnerBackplate")
    bsdf.inputs["Base Color"].default_value = (0.032, 0.036, 0.034, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.22
    bsdf.inputs["Roughness"].default_value = 0.85
    mats["backplate"] = m

    # 4. DD862 黑色胶木外壳 & 接线排（真实老化酚醛黑胶木哑光微光泽）
    m, nt, bsdf = _new_bsdf_mat("Mat_BakeliteBlack")
    bsdf.inputs["Base Color"].default_value = (0.016, 0.016, 0.017, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.03
    bsdf.inputs["Roughness"].default_value = 0.42
    mats["bakelite"] = m

    # 5. DD862 内部铭牌刻度与滚轮窗
    m, nt, bsdf = _new_bsdf_mat("Mat_DD862Face")
    t_mf = _add_tex_node(nt, tex["meter_face"], (-320, 120))
    nt.links.new(t_mf.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Metallic"].default_value = 0.10
    bsdf.inputs["Roughness"].default_value = 0.62
    mats["meter_face"] = m

    # 6. 黄黑斑驳警示标牌 & 门内泛黄抄表卡
    m, nt, bsdf = _new_bsdf_mat("Mat_HazardPlaque")
    t_pl = _add_tex_node(nt, tex["plaque"], (-320, 120))
    nt.links.new(t_pl.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Metallic"].default_value = 0.14
    bsdf.inputs["Roughness"].default_value = 0.56
    mats["plaque"] = m

    # 7. 陶瓷熔断器（90年代釉面乳白瓷瓶）
    m, nt, bsdf = _new_bsdf_mat("Mat_PorcelainFuse")
    bsdf.inputs["Base Color"].default_value = (0.76, 0.73, 0.66, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.20
    mats["porcelain"] = m

    # 8. 氧化黄铜触片/螺丝
    m, nt, bsdf = _new_bsdf_mat("Mat_TarnishedBrass")
    bsdf.inputs["Base Color"].default_value = (0.58, 0.44, 0.15, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.88
    bsdf.inputs["Roughness"].default_value = 0.34
    mats["brass"] = m

    # 9. 老式彩色走线束（沉稳复古红火线、蓝零线、黑主线、黄地线）
    for key, col in [
        ("wire_red", (0.38, 0.055, 0.045, 1.0)),
        ("wire_blue", (0.048, 0.135, 0.30, 1.0)),
        ("wire_black", (0.025, 0.027, 0.030, 1.0)),
        ("wire_yellow", (0.48, 0.36, 0.075, 1.0)),
    ]:
        m, nt, bsdf = _new_bsdf_mat(f"Mat_{key}")
        bsdf.inputs["Base Color"].default_value = col
        bsdf.inputs["Metallic"].default_value = 0.04
        bsdf.inputs["Roughness"].default_value = 0.50
        mats[key] = m

    # 10. 机械电表透明玻璃罩 & 门观察小窗玻璃（通透微绿老玻璃，不泛白遮挡读数）
    m, nt, bsdf = _new_bsdf_mat("Mat_DustyGlass")
    bsdf.inputs["Base Color"].default_value = (0.24, 0.32, 0.28, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.02
    bsdf.inputs["Roughness"].default_value = 0.08
    bsdf.inputs["Alpha"].default_value = 0.11
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.24
    try:
        m.surface_render_method = "BLENDED"
    except Exception:
        pass
    try:
        m.blend_method = "BLEND"
    except Exception:
        pass
    mats["glass"] = m

    # 11. 机械铝盘（拉丝铝 + 刻度黑红块）
    m, nt, bsdf = _new_bsdf_mat("Mat_AluminumDisc")
    t_d = _add_tex_node(nt, tex["disc"], (-320, 120))
    nt.links.new(t_d.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Metallic"].default_value = 0.90
    bsdf.inputs["Roughness"].default_value = 0.22
    mats["disc"] = m

    # 12. 顶部红色异常警示指示灯（深红宝石灯罩自发光，AgX 下保持纯正深红不发粉）
    m, nt, bsdf = _new_bsdf_mat("Mat_WarningLedRed")
    bsdf.inputs["Base Color"].default_value = (0.48, 0.012, 0.008, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.04
    bsdf.inputs["Roughness"].default_value = 0.12
    if "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (0.95, 0.015, 0.005, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 1.85
    mats["led"] = m

    # 13. 窗口黑色橡胶密封条
    m, nt, bsdf = _new_bsdf_mat("Mat_RubberGasket")
    bsdf.inputs["Base Color"].default_value = (0.025, 0.026, 0.026, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.88
    mats["rubber"] = m

    return mats


# =============================================================================
# BMesh 轻量高效建模辅助工具（精确控面 + 自动盒映射 UV）
# =============================================================================
def _assign_box_uv_on_faces(bm, faces, uv_layer, z_min=-0.47, z_max=0.47):
    """按面法线做干净三平面盒映射，并保留上下方向使底部锈滴自然对齐箱体底部。"""
    z_span = max(z_max - z_min, 1e-4)
    for f in faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if ay >= ax and ay >= az:
                u = (co.x + 0.40) / 0.80
                v = (co.z - z_min) / z_span
            elif ax >= ay and ax >= az:
                u = (co.y + 0.13) / 0.26
                v = (co.z - z_min) / z_span
            else:
                u = (co.x + 0.40) / 0.80
                v = (co.y + 0.13) / 0.26
            loop[uv_layer].uv = (u, v)


def _add_box(bm, center, size, mat_idx, uv_layer, uv_mode="box", uv_rect=None, rot_euler=None):
    mat = Matrix.Translation(Vector(center))
    if rot_euler is not None:
        mat = mat @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    mat = mat @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    res = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    verts = set(res["verts"])
    faces = [f for f in bm.faces if all(v in verts for v in f.verts)]
    for f in faces:
        f.material_index = mat_idx
        f.smooth = False
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    if uv_mode == "box":
        _assign_box_uv_on_faces(bm, faces, uv_layer)
    elif uv_mode == "front_rect" and uv_rect is not None:
        u0, v0, u1, v1 = uv_rect
        xs = [v.co.x for v in verts]
        zs = [v.co.z for v in verts]
        x_min, x_max = min(xs), max(xs)
        z_min, z_max = min(zs), max(zs)
        dx = max(x_max - x_min, 1e-5)
        dz = max(z_max - z_min, 1e-5)
        for f in faces:
            for loop in f.loops:
                co = loop.vert.co
                tx = (co.x - x_min) / dx
                if f.normal.y > 0.5:
                    tx = 1.0 - tx
                tz = (co.z - z_min) / dz
                loop[uv_layer].uv = (u0 + tx * (u1 - u0), v0 + tz * (v1 - v0))
    return faces


def _add_quad_front(bm, center, width, height, mat_idx, uv_layer, uv_rect=(0.0, 0.0, 1.0, 1.0), facing="-Y", rot_y=0.0):
    """添加单面双三角矩形（仅 2 tris，适合玻璃片、铭牌、门内记录卡，极省面且无薄盒穿插）。"""
    cx, cy, cz = center
    hw, hh = width * 0.5, height * 0.5
    u0, v0, u1, v1 = uv_rect
    # 面向 -Y（朝前）：逆时针左下->右下->右上->左上
    if facing == "-Y":
        local_pts = [(-hw, 0.0, -hh), (hw, 0.0, -hh), (hw, 0.0, hh), (-hw, 0.0, hh)]
        uvs = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
    else:
        # 面向 +Y（门内侧朝后）：逆时针右下->左下->左上->右上，水平正常阅读
        local_pts = [(hw, 0.0, -hh), (-hw, 0.0, -hh), (-hw, 0.0, hh), (hw, 0.0, hh)]
        uvs = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
    rot = Matrix.Rotation(rot_y, 3, "Y")
    verts = [bm.verts.new(Vector(center) + rot @ Vector(p)) for p in local_pts]
    f = bm.faces.new(verts)
    f.material_index = mat_idx
    f.smooth = False
    for loop, uv_co in zip(f.loops, uvs):
        loop[uv_layer].uv = uv_co
    return f


def _add_cylinder(bm, center, radius, depth, segments, mat_idx, uv_layer, axis="Z", cap_ends=True, smooth=True):
    rot = Matrix.Identity(4)
    if axis == "Y":
        rot = Matrix.Rotation(math.pi / 2.0, 4, "X")
    elif axis == "X":
        rot = Matrix.Rotation(math.pi / 2.0, 4, "Y")
    mat = Matrix.Translation(Vector(center)) @ rot
    res = bmesh.ops.create_cone(
        bm,
        cap_ends=cap_ends,
        cap_tris=False,
        segments=segments,
        radius1=radius,
        radius2=radius,
        depth=depth,
        matrix=mat,
    )
    verts = set(res["verts"])
    faces = [f for f in bm.faces if all(v in verts for v in f.verts)]
    for f in faces:
        f.material_index = mat_idx
        f.smooth = smooth and (len(f.verts) == 4)
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    _assign_box_uv_on_faces(bm, faces, uv_layer)
    return faces


def _add_tube_curve(bm, points, radius, sides, mat_idx, uv_layer):
    pts = [Vector(p) for p in points]
    if len(pts) < 2:
        return
    rings = []
    up_ref = Vector((0.0, 1.0, 0.0))
    for i, p in enumerate(pts):
        if i == 0:
            t = (pts[1] - pts[0]).normalized()
        elif i == len(pts) - 1:
            t = (pts[-1] - pts[-2]).normalized()
        else:
            t = (pts[i + 1] - pts[i - 1]).normalized()
        if abs(t.dot(up_ref)) > 0.92:
            side = t.cross(Vector((1.0, 0.0, 0.0))).normalized()
        else:
            side = t.cross(up_ref).normalized()
        binorm = t.cross(side).normalized()
        ring = []
        for s in range(sides):
            a = 2.0 * math.pi * s / sides
            vpos = p + (side * math.cos(a) + binorm * math.sin(a)) * radius
            ring.append(bm.verts.new(vpos))
        rings.append(ring)

    new_faces = []
    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(sides):
            sn = (s + 1) % sides
            try:
                f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
                f.material_index = mat_idx
                f.smooth = True
                new_faces.append(f)
            except ValueError:
                pass
    bmesh.ops.recalc_face_normals(bm, faces=new_faces)
    for f in new_faces:
        for loop in f.loops:
            loop[uv_layer].uv = (0.5, 0.5)


def _sample_bezier(p0, p1, p2, p3, steps=4):
    out = []
    v0, v1, v2, v3 = Vector(p0), Vector(p1), Vector(p2), Vector(p3)
    for i in range(steps + 1):
        t = i / steps
        mt = 1.0 - t
        p = (mt ** 3) * v0 + 3 * (mt ** 2) * t * v1 + 3 * mt * (t ** 2) * v2 + (t ** 3) * v3
        out.append(p)
    return out


def _finalize_mesh_object(name, bm, mat_list, origin=Vector((0, 0, 0)), parent=None, vertices_are_world=True):
    """创建 Blender Mesh Object。
    - vertices_are_world=True：先将世界坐标顶点减去 origin（或 parent.location）转到对象局部坐标。
    - parent 非空时：对象局部 location 保持 (0,0,0)，直接跟随父节点，绝不重复偏移！
    """
    if vertices_are_world:
        ref = parent.location if parent is not None else origin
        if ref.length > 1e-6:
            bmesh.ops.translate(bm, verts=bm.verts, vec=-ref)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
        obj.location = Vector((0.0, 0.0, 0.0))
    else:
        obj.location = origin
    return obj


# =============================================================================
# 1. 构建 MeterCabinet（中空铁皮箱壳 + 穿线管抱箍 + 4 只 DD862 + 接线排 + 瓷保险 + 走线）
# =============================================================================
def build_meter_cabinet(mats):
    mat_list = [
        mats["cabinet"],    # 0
        mats["galv"],       # 1
        mats["backplate"],  # 2
        mats["bakelite"],   # 3
        mats["meter_face"], # 4
        mats["porcelain"],  # 5
        mats["brass"],      # 6
        mats["wire_red"],   # 7
        mats["wire_blue"],  # 8
        mats["wire_black"], # 9
        mats["wire_yellow"],# 10
    ]
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")

    # 1A. 中空铁皮箱壳（严格外廓：宽 0.80, 高 0.94, 深 0.26）
    t = 0.022
    shell_y0 = -0.108
    shell_y1 = 0.130
    shell_yc = (shell_y0 + shell_y1) * 0.5
    shell_d = shell_y1 - shell_y0

    _add_box(bm, (0.0, 0.119, 0.0), (CAB_W, 0.022, CAB_H), 0, uv)
    _add_box(bm, (0.0, shell_yc, 0.47 - t * 0.5), (CAB_W, shell_d, t), 0, uv)
    _add_box(bm, (0.0, shell_yc, -0.47 + t * 0.5), (CAB_W, shell_d, t), 0, uv)
    _add_box(bm, (-0.40 + t * 0.5, shell_yc, 0.0), (t, shell_d, CAB_H - 2 * t), 0, uv)
    _add_box(bm, (0.40 - t * 0.5, shell_yc, 0.0), (t, shell_d, CAB_H - 2 * t), 0, uv)

    # 箱口内折防雨挡水边
    lip = 0.015
    lip_d = 0.010
    lip_y = shell_y0 + lip_d * 0.5
    _add_box(bm, (0.0, lip_y, 0.47 - t - lip * 0.5), (CAB_W - 2 * t, lip_d, lip), 0, uv)
    _add_box(bm, (0.0, lip_y, -0.47 + t + lip * 0.5), (CAB_W - 2 * t, lip_d, lip), 0, uv)
    _add_box(bm, (-0.40 + t + lip * 0.5, lip_y, 0.0), (lip, lip_d, CAB_H - 2 * (t + lip)), 0, uv)
    _add_box(bm, (0.40 - t - lip * 0.5, lip_y, 0.0), (lip, lip_d, CAB_H - 2 * (t + lip)), 0, uv)

    # 右侧壁敲落孔（2 个冲压圆片）+ 门锁对应固定环
    for kz in (0.14, -0.14):
        _add_cylinder(bm, (0.401, 0.02, kz), 0.017, 0.004, 8, 0, uv, axis="X", smooth=False)
    _add_box(bm, (0.398, -0.122, -0.02), (0.014, 0.026, 0.042), 1, uv)

    # 1B. 上下明装镀锌铁皮穿线管 + 进线锁母 + 贴墙 U 型管卡抱箍
    for px in (-0.18, -0.08):
        _add_cylinder(bm, (px, 0.068, 0.69), 0.019, 0.45, 8, 1, uv, axis="Z")
        _add_cylinder(bm, (px, 0.068, 0.482), 0.027, 0.022, 6, 1, uv, axis="Z", smooth=False)
    # 顶部双管贴墙抱箍（2 道扁铁压片 + 两侧贴墙耳朵）
    for cz in (0.61, 0.79):
        _add_box(bm, (-0.13, 0.046, cz), (0.17, 0.007, 0.020), 1, uv)
        _add_box(bm, (-0.215, 0.088, cz), (0.010, 0.084, 0.020), 1, uv)
        _add_box(bm, (-0.045, 0.088, cz), (0.010, 0.084, 0.020), 1, uv)

    # 底部主镀锌管 + 锁母 + 贴墙管卡抱箍
    _add_cylinder(bm, (0.0, 0.068, -0.67), 0.024, 0.41, 8, 1, uv, axis="Z")
    _add_cylinder(bm, (0.0, 0.068, -0.482), 0.032, 0.022, 6, 1, uv, axis="Z", smooth=False)
    for cz in (-0.60, -0.76):
        _add_box(bm, (0.0, 0.041, cz), (0.10, 0.007, 0.020), 1, uv)
        _add_box(bm, (-0.048, 0.085, cz), (0.010, 0.088, 0.020), 1, uv)
        _add_box(bm, (0.048, 0.085, cz), (0.010, 0.088, 0.020), 1, uv)

    # 顶部红色警示灯座金属六角套环（位于箱顶右前侧，与左侧双管错开）
    _add_cylinder(bm, (0.22, -0.03, 0.482), 0.024, 0.024, 8, 1, uv, axis="Z", smooth=False)

    # 1C. 内部深黑灰电工背板 + 3 条水平镀锌安装导轨
    _add_box(bm, (0.0, 0.097, 0.0), (0.71, 0.012, 0.85), 2, uv)
    for rz in (0.26, -0.03, -0.32):
        _add_box(bm, (0.0, 0.087, rz), (0.68, 0.008, 0.024), 1, uv)

    # 1D. 4 只 90 年代 DD862 单相机械电度表外壳、端子盖与高对比铭牌
    bm_glass = bmesh.new()
    uv_g = bm_glass.loops.layers.uv.new("UVMap")

    for idx, (mx, mz) in enumerate(METER_CENTERS):
        # 黑色胶木主体基座
        _add_box(bm, (mx, 0.046, mz), (0.156, 0.072, 0.172), 3, uv)
        # 前端凹陷窗口胶木四框条（Y: +0.010 到 -0.024，深槽显露出真实 3D 水平铝盘）
        fw, fh = 0.018, 0.016
        _add_box(bm, (mx, -0.007, mz + 0.086 - fh * 0.5), (0.150, 0.034, fh), 3, uv)
        _add_box(bm, (mx, -0.007, mz - 0.086 + fh * 0.5), (0.150, 0.034, fh), 3, uv)
        _add_box(bm, (mx - 0.075 + fw * 0.5, -0.007, mz), (fw, 0.034, 0.172 - 2 * fh), 3, uv)
        _add_box(bm, (mx + 0.075 - fw * 0.5, -0.007, mz), (fw, 0.034, 0.172 - 2 * fh), 3, uv)

        # 下方胶木端子盒盖 + 铅封黄铜螺丝
        _add_box(bm, (mx, 0.042, mz - 0.112), (0.132, 0.066, 0.052), 3, uv)
        _add_box(bm, (mx, 0.006, mz - 0.112), (0.014, 0.010, 0.014), 6, uv)

        # 内部铭牌（上下两片 2-tri 单面片，中间留出真实深凹槽给水平铝盘 MeterDisc_i）
        col_i = idx % 2
        row_i = idx // 2
        u0, u1 = col_i * 0.5 + 0.015, (col_i + 1) * 0.5 - 0.015
        v1 = 1.0 - row_i * 0.5 - 0.015
        v0 = 1.0 - (row_i + 1) * 0.5 + 0.015
        _add_quad_front(
            bm,
            (mx, 0.008, mz + 0.019),
            0.116,
            0.094,
            4,
            uv,
            uv_rect=(u0, v0 + (v1 - v0) * 0.35, u1, v1),
            facing="-Y",
        )
        _add_quad_front(
            bm,
            (mx, 0.008, mz - 0.056),
            0.116,
            0.030,
            4,
            uv,
            uv_rect=(u0, v0, u1, v0 + (v1 - v0) * 0.23),
            facing="-Y",
        )

        # 表前透明玻璃罩（单面 2 tris，放独立子网格避免透明排序）
        _add_quad_front(bm_glass, (mx, -0.023, mz), 0.120, 0.142, 0, uv_g, facing="-Y")

    # 1E. 底部 4 只经典白釉瓷瓶熔断器（RC1A 插入式陶瓷保险丝盒）
    fuse_xs = [-0.265, -0.175, -0.085, 0.005]
    for fx in fuse_xs:
        _add_box(bm, (fx, 0.060, -0.320), (0.052, 0.044, 0.098), 5, uv)
        _add_box(bm, (fx, 0.024, -0.320), (0.042, 0.032, 0.066), 5, uv)
        _add_box(bm, (fx, 0.004, -0.320), (0.014, 0.014, 0.044), 5, uv)
        _add_box(bm, (fx, 0.046, -0.268), (0.022, 0.014, 0.014), 6, uv)
        _add_box(bm, (fx, 0.046, -0.372), (0.022, 0.014, 0.014), 6, uv)

    # 1F. 右下角黑色胶木多路接线排 + 5 组黄铜压线螺丝
    _add_box(bm, (0.205, 0.062, -0.320), (0.205, 0.040, 0.072), 3, uv)
    for b_i in range(5):
        bx = 0.125 + b_i * 0.040
        if b_i < 4:
            _add_box(bm, (bx + 0.020, 0.038, -0.320), (0.006, 0.016, 0.066), 3, uv)
        _add_box(bm, (bx, 0.040, -0.300), (0.012, 0.010, 0.012), 6, uv)
        _add_box(bm, (bx, 0.040, -0.340), (0.012, 0.010, 0.012), 6, uv)

    # 中央镀锌理线卡箍
    for cy in (0.10, -0.14):
        _add_box(bm, (0.0, 0.056, cy), (0.048, 0.014, 0.014), 1, uv)

    # 1G. 红/蓝/黑/黄老式弧形走线束（12 条起止点精准对齐，4 边平滑管控面）
    wr = 0.0058
    wires = [
        # 顶管 -> 上左表(401)下端子盖 (红火 + 蓝零)
        (7, (-0.18, 0.068, 0.448), (-0.18, 0.060, 0.39), (-0.28, 0.055, 0.34), (-0.21, 0.045, 0.125), 5),
        (8, (-0.16, 0.068, 0.448), (-0.09, 0.060, 0.39), (-0.05, 0.058, 0.20), (-0.14, 0.045, 0.125), 5),
        # 顶管 -> 上右表(402)下端子盖 (红火 + 蓝零)
        (7, (-0.08, 0.068, 0.448), (0.06, 0.060, 0.40), (0.28, 0.055, 0.34), (0.21, 0.045, 0.125), 5),
        (8, (-0.06, 0.068, 0.448), (0.03, 0.060, 0.39), (0.05, 0.058, 0.20), (0.14, 0.045, 0.125), 5),
        # 中央竖向主缆（黑/红/蓝）贯穿上下排
        (9, (-0.014, 0.068, 0.448), (-0.014, 0.065, 0.15), (-0.014, 0.065, -0.15), (-0.010, 0.064, -0.448), 5),
        (7, (0.008, 0.064, 0.39), (0.008, 0.062, 0.12), (0.008, 0.062, -0.14), (0.005, 0.046, -0.268), 5),
        # 下左表(403) -> 左侧 3 只瓷保险座弧形线
        (7, (-0.215, 0.045, -0.165), (-0.23, 0.028, -0.215), (-0.265, 0.032, -0.235), (-0.265, 0.046, -0.268), 4),
        (8, (-0.175, 0.045, -0.165), (-0.175, 0.028, -0.215), (-0.175, 0.032, -0.235), (-0.175, 0.046, -0.268), 4),
        (7, (-0.135, 0.045, -0.165), (-0.12, 0.028, -0.215), (-0.085, 0.032, -0.235), (-0.085, 0.046, -0.268), 4),
        # 下右表(404) -> 胶木接线排 (蓝零 + 黄地)
        (8, (0.145, 0.045, -0.165), (0.145, 0.028, -0.225), (0.165, 0.032, -0.265), (0.165, 0.042, -0.300), 4),
        (10, (0.205, 0.045, -0.165), (0.235, 0.030, -0.225), (0.245, 0.035, -0.265), (0.245, 0.042, -0.300), 4),
        # 瓷保险下端 & 接线排 -> 底部镀锌主出线管
        (9, (-0.265, 0.046, -0.372), (-0.22, 0.052, -0.42), (-0.07, 0.060, -0.42), (-0.012, 0.064, -0.448), 4),
        (7, (-0.085, 0.046, -0.372), (-0.06, 0.048, -0.415), (-0.02, 0.058, -0.42), (0.002, 0.064, -0.448), 4),
        (8, (0.205, 0.042, -0.340), (0.17, 0.050, -0.415), (0.06, 0.060, -0.42), (0.014, 0.064, -0.448), 4),
    ]
    for w_mat, p0, p1, p2, p3, st in wires:
        pts = _sample_bezier(p0, p1, p2, p3, steps=st)
        _add_tube_curve(bm, pts, wr, 4, w_mat, uv)

    cab_obj = _finalize_mesh_object("MeterCabinet", bm, mat_list, origin=Vector((0, 0, 0)), vertices_are_world=True)
    _finalize_mesh_object(
        "MeterCabinet_Glass", bm_glass, [mats["glass"]], origin=Vector((0, 0, 0)), parent=cab_obj, vertices_are_world=True
    )
    return cab_obj


# =============================================================================
# 2. 构建 MeterDoorPivot（原点严格在 (-0.38, -0.13, 0.0) -> glTF (-0.38, 0, 0.13)）
# =============================================================================
def build_meter_door(mats):
    mat_list = [
        mats["cabinet"],  # 0: 铁门漆面
        mats["galv"],     # 1: 合页、锁扣、把手
        mats["plaque"],   # 2: 黄黑警示标牌 + 门内抄表卡
        mats["rubber"],   # 3: 观察窗橡胶密封条
    ]
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")

    dx0, dx1 = -0.395, 0.395
    dz0, dz1 = -0.462, 0.462
    wx0, wx1 = -0.245, 0.245
    wz0, wz1 = 0.145, 0.365
    dy_front = -0.130
    door_t = 0.016
    dy_c = dy_front + door_t * 0.5

    # 门面板四框（留出真实观察小窗开口）
    _add_box(bm, (0.0, dy_c, (dz1 + wz1) * 0.5), (dx1 - dx0, door_t, dz1 - wz1), 0, uv)
    _add_box(bm, (0.0, dy_c, (dz0 + wz0) * 0.5), (dx1 - dx0, door_t, wz0 - dz0), 0, uv)
    _add_box(bm, ((dx0 + wx0) * 0.5, dy_c, (wz0 + wz1) * 0.5), (wx0 - dx0, door_t, wz1 - wz0), 0, uv)
    _add_box(bm, ((dx1 + wx1) * 0.5, dy_c, (wz0 + wz1) * 0.5), (dx1 - wx1, door_t, wz1 - wz0), 0, uv)

    # 冲压折边内沿
    flange_y = dy_front + door_t + 0.007
    _add_box(bm, (0.0, flange_y, dz1 - 0.008), (dx1 - dx0, 0.014, 0.016), 0, uv)
    _add_box(bm, (0.0, flange_y, dz0 + 0.008), (dx1 - dx0, 0.014, 0.016), 0, uv)
    _add_box(bm, (dx0 + 0.008, flange_y, 0.0), (0.016, 0.014, dz1 - dz0 - 0.032), 0, uv)
    _add_box(bm, (dx1 - 0.008, flange_y, 0.0), (0.016, 0.014, dz1 - dz0 - 0.032), 0, uv)

    # 观察小窗黑色橡胶压条边框
    gw = 0.014
    gy = dy_front - 0.003
    _add_box(bm, (0.0, gy, wz1 + gw * 0.4), (wx1 - wx0 + 2 * gw, 0.010, gw), 3, uv)
    _add_box(bm, (0.0, gy, wz0 - gw * 0.4), (wx1 - wx0 + 2 * gw, 0.010, gw), 3, uv)
    _add_box(bm, (wx0 - gw * 0.4, gy, (wz0 + wz1) * 0.5), (gw, 0.010, wz1 - wz0), 3, uv)
    _add_box(bm, (wx1 + gw * 0.4, gy, (wz0 + wz1) * 0.5), (gw, 0.010, wz1 - wz0), 3, uv)

    # 底部 4 条经典冲压百叶散热筋
    for i in range(4):
        lz = -0.34 - i * 0.024
        _add_box(bm, (0.0, dy_front - 0.003, lz), (0.44, 0.006, 0.010), 0, uv, rot_euler=(math.radians(22), 0.0, 0.0))

    # 经典黄黑斑驳"止步/高压危险"闪电三角警示标牌（铆接薄铁牌）
    _add_box(
        bm,
        (0.0, dy_front - 0.0035, -0.095),
        (0.285, 0.005, 0.375),
        2,
        uv,
        uv_mode="front_rect",
        uv_rect=(10.0 / 512.0, 12.0 / 512.0, 346.0 / 512.0, 500.0 / 512.0),
    )

    # 门内侧泛黄《抄表记录卡》（贴于门内靠铰链侧，开门 110° 时自然入镜）
    _add_quad_front(
        bm,
        (-0.22, dy_front + door_t + 0.002, -0.10),
        0.16,
        0.28,
        2,
        uv,
        uv_rect=(360.0 / 512.0, 20.0 / 512.0, 502.0 / 512.0, 492.0 / 512.0),
        facing="+Y",
        rot_y=math.radians(-2.5),
    )

    # 上下合页（轴心严格对齐 X=-0.38, Y=-0.13）
    for hz in (0.31, -0.31):
        _add_cylinder(bm, (-0.38, -0.132, hz), 0.010, 0.072, 8, 1, uv, axis="Z")
        _add_box(bm, (-0.356, -0.133, hz), (0.044, 0.006, 0.056), 1, uv)

    # 右侧门锁扣鼻 + 旋转锁舌把手
    _add_box(bm, (0.352, -0.136, -0.02), (0.044, 0.010, 0.105), 1, uv)
    _add_box(bm, (0.376, -0.146, -0.02), (0.010, 0.024, 0.036), 1, uv)
    _add_cylinder(bm, (0.348, -0.144, 0.012), 0.012, 0.016, 8, 1, uv, axis="Y")
    _add_box(bm, (0.332, -0.152, 0.012), (0.038, 0.008, 0.014), 1, uv)

    # 观察小窗透明玻璃（单面 2 tris，严格对齐窗口，局部坐标相对 HINGE_PIVOT）
    bm_dglass = bmesh.new()
    uv_dg = bm_dglass.loops.layers.uv.new("UVMap")
    _add_quad_front(bm_dglass, (0.0, dy_c, (wz0 + wz1) * 0.5), wx1 - wx0, wz1 - wz0, 0, uv_dg, facing="-Y")

    door_obj = _finalize_mesh_object("MeterDoorPivot", bm, mat_list, origin=HINGE_PIVOT, vertices_are_world=True)
    _finalize_mesh_object(
        "MeterDoor_Glass", bm_dglass, [mats["glass"]], origin=HINGE_PIVOT, parent=door_obj, vertices_are_world=True
    )
    return door_obj


# =============================================================================
# 3. 构建 4 只可旋转水平铝盘 MeterDisc_0..3（原点严格在各自圆心）
# =============================================================================
def build_meter_discs(mats):
    discs = []
    for idx, (mx, mz) in enumerate(METER_CENTERS):
        # 圆心位于各自 DD862 铝盘观察槽中，前缘达 Y = +0.024 - 0.044 = -0.020，紧贴玻璃后方不穿模！
        center = Vector((mx, 0.024, mz - 0.035))
        bm = bmesh.new()
        uv = bm.loops.layers.uv.new("UVMap")
        # 12 边薄铝盘（沿 Z 轴，glTF Y-up 下绕 Y 轴水平旋转）
        bmesh.ops.create_cone(
            bm,
            cap_ends=True,
            cap_tris=False,
            segments=12,
            radius1=0.044,
            radius2=0.044,
            depth=0.0045,
        )
        # 6 边中心转轴
        bmesh.ops.create_cone(
            bm,
            cap_ends=True,
            cap_tris=False,
            segments=6,
            radius1=0.0042,
            radius2=0.0042,
            depth=0.022,
        )
        for f in bm.faces:
            f.material_index = 0
            f.smooth = (len(f.verts) == 4)
            for loop in f.loops:
                co = loop.vert.co
                u = 0.5 + co.x / 0.090
                v = 0.5 + co.y / 0.090
                loop[uv].uv = (u, v)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        # 注意：顶点已在局部圆心 (0,0,0) 构建，必须 vertices_are_world=False！
        obj = _finalize_mesh_object(f"MeterDisc_{idx}", bm, [mats["disc"]], origin=center, vertices_are_world=False)
        # 让铝盘边缘黑红转速记号块朝向正面观察槽（-Y 方向对应局部角度 -90°）
        obj.rotation_euler.z = math.radians(-98 + idx * 9)
        discs.append(obj)
    return discs


# =============================================================================
# 4. 构建顶部红色异常警示指示灯 MeterLed（单材质网格，位于箱顶金属座正上方）
# =============================================================================
def build_meter_led(mats):
    center = Vector((0.22, -0.03, 0.506))
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    # 10 边工业警示红宝石灯罩（底座柱 + 圆穹顶）
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=10,
        radius1=0.019,
        radius2=0.016,
        depth=0.018,
        matrix=Matrix.Translation((0.0, 0.0, -0.004)),
    )
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=10,
        radius1=0.016,
        radius2=0.008,
        depth=0.014,
        matrix=Matrix.Translation((0.0, 0.0, 0.011)),
    )
    for f in bm.faces:
        f.material_index = 0
        f.smooth = (len(f.verts) == 4)
        for loop in f.loops:
            loop[uv].uv = (0.5, 0.5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _finalize_mesh_object("MeterLed", bm, [mats["led"]], origin=center, vertices_are_world=False)


# =============================================================================
# 导出 GLB 与几何/节点自检
# =============================================================================
def count_scene_tris(objects):
    total = 0
    for obj in objects:
        if obj.type != "MESH":
            continue
        mesh = obj.data
        mesh.calc_loop_triangles()
        total += len(mesh.loop_triangles)
    return total


def export_glb(asset_objects):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in asset_objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = asset_objects[0]

    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_image_format="JPEG",
        export_jpeg_quality=84,
        export_image_quality=84,
        export_materials="EXPORT",
        export_texcoords=True,
        export_normals=True,
    )


def verify_glb(glb_path, tri_count):
    size_bytes = os.path.getsize(glb_path)
    with open(glb_path, "rb") as f:
        header = f.read(20)
        magic, version, length, chunk_len, chunk_type = struct.unpack("<4sIIII", header)
        assert magic == b"glTF", f"Bad GLB magic: {magic}"
        gltf = json.loads(f.read(chunk_len).decode("utf-8"))
    node_map = {n.get("name"): n for n in gltf.get("nodes", [])}
    required = [
        "MeterCabinet",
        "MeterDoorPivot",
        "MeterDisc_0",
        "MeterDisc_1",
        "MeterDisc_2",
        "MeterDisc_3",
        "MeterLed",
    ]
    missing = [r for r in required if r not in node_map]
    assert not missing, f"Missing required glTF nodes: {missing}"
    assert size_bytes <= 800 * 1024, f"GLB exceeds 800KB: {size_bytes}"
    assert 1400 <= tri_count <= 2800, f"Tris out of [1400, 2800]: {tri_count}"
    pivot_t = node_map["MeterDoorPivot"].get("translation", [0, 0, 0])
    led_t = node_map["MeterLed"].get("translation", [0, 0, 0])
    print(f"GLB_SIZE_BYTES={size_bytes} ({size_bytes / 1024.0:.1f} KB)")
    print(f"GLB_NODES={list(node_map.keys())}")
    print(f"GLB_DOOR_PIVOT_TRANSLATION={[round(v, 4) for v in pivot_t]}")
    print(f"GLB_LED_TRANSLATION={[round(v, 4) for v in led_t]}")
    return size_bytes, node_map


# =============================================================================
# Eevee Next 双视图 1280x720 渲染拼图（左：关门3/4质感，右：开门110°内部电表特写）
# =============================================================================
def _build_preview_stage():
    stage_objs = []

    mat, nt, bsdf = _new_bsdf_mat("Mat_PreviewWall")
    n_w = fbm_noise(256, 256, [(6, 6), (18, 18), (48, 48)], seed=515)
    wall_rgb = np.zeros((256, 256, 3), dtype=np.float32)
    wall_rgb[..., 0] = 0.14 + 0.06 * n_w
    wall_rgb[..., 1] = 0.155 + 0.06 * n_w
    wall_rgb[..., 2] = 0.145 + 0.05 * n_w
    wall_rgb[145:, :, 0] *= 0.56
    wall_rgb[145:, :, 1] *= 0.74
    wall_rgb[145:, :, 2] *= 0.64
    wall_img = make_packed_image("Tex_PreviewWall", wall_rgb, "sRGB")
    t_w = _add_tex_node(nt, wall_img, (-300, 100))
    nt.links.new(t_w.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.92

    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    _add_box(bm, (0.0, 0.145, 0.0), (4.2, 0.03, 3.2), 0, uv, uv_mode="front_rect", uv_rect=(0, 0, 1, 1))
    wall_obj = _finalize_mesh_object("PreviewWall", bm, [mat], vertices_are_world=True)
    stage_objs.append(wall_obj)

    world = bpy.data.worlds.new("PreviewWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.035, 0.042, 0.040, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    def add_area_light(name, loc, target, energy, size, color):
        ldata = bpy.data.lights.new(name, type="AREA")
        ldata.energy = energy
        ldata.size = size
        ldata.color = color
        lobj = bpy.data.objects.new(name, ldata)
        lobj.location = Vector(loc)
        direction = Vector(target) - Vector(loc)
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        bpy.context.scene.collection.objects.link(lobj)
        stage_objs.append(lobj)
        return lobj

    # 顶偏右暖白老荧光灯主光（压低能量避免高光过曝，让箱体质感与内部铭牌读数层次分明）
    add_area_light("KeyLight", (0.85, -1.75, 1.45), (0.0, 0.0, 0.02), 140.0, 1.15, (1.0, 0.93, 0.82))
    # 左侧冷青轮廓光
    add_area_light("FillLight", (-1.55, -1.25, 0.35), (0.0, 0.0, -0.05), 55.0, 1.0, (0.74, 0.88, 1.0))
    # 腔内柔和手电补光（专照 4 只电表铭牌、铝盘与底排瓷保险）
    add_area_light("InteriorFill", (0.32, -1.20, -0.10), (0.0, 0.05, -0.04), 28.0, 0.55, (1.0, 0.95, 0.86))

    cdata = bpy.data.cameras.new("PreviewCam")
    cdata.lens = 48.0
    cdata.clip_start = 0.05
    cobj = bpy.data.objects.new("PreviewCam", cdata)
    bpy.context.scene.collection.objects.link(cobj)
    stage_objs.append(cobj)
    bpy.context.scene.camera = cobj
    return cobj, stage_objs


def _aim_camera(cam, loc, target, lens=48.0):
    cam.location = Vector(loc)
    cam.data.lens = lens
    direction = Vector(target) - Vector(loc)
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def _load_image_rgb(path):
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size[0], img.size[1]
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    arr = px.reshape((h, w, 4))[..., :3].copy()
    bpy.data.images.remove(img)
    return arr


def render_dual_preview(door_obj):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = 640
    scene.render.resolution_y = 720
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    try:
        scene.eevee.taa_render_samples = 48
    except Exception:
        pass
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass

    cam, stage_objs = _build_preview_stage()

    tmp_dir = tempfile.gettempdir()
    left_path = os.path.join(tmp_dir, "mb_preview_closed.png")
    right_path = os.path.join(tmp_dir, "mb_preview_open.png")

    # 左视图：关门正面 3/4（展示深灰绿烤漆锈蚀、黄黑警示牌、透视观察小窗、上下穿线管抱箍与顶部红灯）
    door_obj.rotation_euler.z = 0.0
    bpy.context.view_layer.update()
    _aim_camera(cam, (0.90, -2.05, 0.18), (-0.01, 0.0, 0.02), lens=46.0)
    scene.render.filepath = left_path
    bpy.ops.render.render(write_still=True)

    # 右视图：箱门向外敞开 110° 后的内部 4 只 DD862 电表、铝盘、瓷保险、走线与门内抄表卡特写
    door_obj.rotation_euler.z = -math.radians(110.0)
    bpy.context.view_layer.update()
    _aim_camera(cam, (0.34, -1.52, 0.05), (-0.04, 0.02, -0.01), lens=44.0)
    scene.render.filepath = right_path
    bpy.ops.render.render(write_still=True)

    door_obj.rotation_euler.z = 0.0
    bpy.context.view_layer.update()

    left_arr = _load_image_rgb(left_path)
    right_arr = _load_image_rgb(right_path)
    comp = np.concatenate([left_arr, right_arr], axis=1)
    comp[:, 639:641, :] = 0.05

    out_rgba = np.ones((720, 1280, 4), dtype=np.float32)
    out_rgba[..., :3] = np.clip(comp, 0.0, 1.0)
    out_img = bpy.data.images.new("MeterBoxDualPreview", width=1280, height=720, alpha=False)
    out_img.pixels.foreach_set(out_rgba.ravel())
    out_img.filepath_raw = PREVIEW_PATH
    out_img.file_format = "PNG"
    out_img.save()
    bpy.data.images.remove(out_img)

    for p in (left_path, right_path):
        try:
            os.remove(p)
        except OSError:
            pass
    for obj in stage_objs:
        bpy.data.objects.remove(obj, do_unlink=True)


# =============================================================================
# 主流程
# =============================================================================
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def main():
    clear_scene()
    tex = generate_textures()
    mats = build_materials(tex)

    cab_obj = build_meter_cabinet(mats)
    door_obj = build_meter_door(mats)
    discs = build_meter_discs(mats)
    led_obj = build_meter_led(mats)

    asset_objects = [
        cab_obj,
        bpy.data.objects["MeterCabinet_Glass"],
        door_obj,
        bpy.data.objects["MeterDoor_Glass"],
        *discs,
        led_obj,
    ]

    tri_count = count_scene_tris(asset_objects)
    print(f"TOTAL_TRIS={tri_count}")
    for o in asset_objects:
        if o.type == "MESH":
            o.data.calc_loop_triangles()
            print(f"  OBJ {o.name}: {len(o.data.loop_triangles)} tris, loc={[round(v, 3) for v in o.location]}")

    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    print(f"BLEND_SAVED={BLEND_PATH}")

    export_glb(asset_objects)
    verify_glb(GLB_PATH, tri_count)

    render_dual_preview(door_obj)
    print(f"PREVIEW_SAVED={PREVIEW_PATH}")
    print("BUILD_METERBOX_OK")


if __name__ == "__main__":
    main()

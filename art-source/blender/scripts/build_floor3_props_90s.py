"""1990 年代《幸福里 404》三楼 (3F) 8 件高精度 PBR 场景道具套件（Blender 4.5.17 无头脚本）。

支持双模式：
  - Gate 1 白模/剪影验收 (`--blockout`)：使用干净平涂 90 年代低饱和色块材质 (`MAT_Blockout_*`)，
    仅输出 4x2 棚拍验收图，不写入 public/models/。
  - Gate 2 终版 PBR 导出（默认，不带 `--blockout`）：生成 512px 纯 NumPy 程序化 PBR 贴图
    （Albedo + Normal + Roughness，零 PIL 依赖，打包入 GLB），导出 8 个 <450KB 的写实低模 GLB 至
    `public/models/`，并合成 4x2 暖手电+冷天井双光源棚拍验收图。

8 件 3F 道具规格（glTF Y-up: minY == 0.000，X/Z 居中，正面 +Z / Blender -Y）：
  1. public/models/prop_301_bed_90s.glb          (<=2.25m W x 0.75m H x 0.90m D) 301 旧木架床+叠被+床头柜(本地-X)+1999年11月台历
  2. public/models/prop_301_curtain_90s.glb      (<=1.42m W x 1.85m H x 0.24m D) 301 剥漆木窗框+雨痕月光玻璃+拖地旧窗帘与锈轨
  3. public/models/prop_303_sofa_90s.glb         (<=1.82m W x 0.90m H x 1.26m D) 303 磨白塌陷布艺沙发+茶几+掉瓷搪瓷杯+1999折报
  4. public/models/prop_303_fan_90s.glb          (~1.20m W x <=0.68m H x ~1.13m D) 303 锈蚀三叶老吊扇+积灰顶罩/吊杆+断拉绳
  5. public/models/prop_elec_cabinet_90s.glb     (<=1.22m W x 1.92m H x 0.52m D) 灰绿斑驳高压电柜+高压危险警告牌+闸刀拉杆+橡胶手套
  6. public/models/prop_coal_heap_90s.glb        (<=1.60m W x 0.95m H x 1.00m D) 尖棱散煤堆+煤灰底裙+锈煤锹+裂口编织袋+12孔蜂窝煤垛
  7. public/models/prop_floor3_clutter_90s.glb   (<=1.60m W x 1.12m H x 0.60m D) 旧木梯+掉瓷脸盆架+旧拖把+接水铁桶(涟漪水面)+备用桶
  8. public/models/prop_courtyard_railing_90s.glb (精确 3.200m W x <=0.64m H x <=0.36m D) 0.24m 女儿墙抱箍+锈栅栏+本地+Z挑出镀锌滴水槽

运行命令（Windows PowerShell）：
  # Gate 2 终版 PBR + GLB 导出
  & "F:\\Blender\\blender-4.5.17-windows-x64\\blender.exe" -b --factory-startup -P "d:\\scare_game\\art-source\\blender\\scripts\\build_floor3_props_90s.py"
  # Gate 1 白模快速验证
  & "F:\\Blender\\blender-4.5.17-windows-x64\\blender.exe" -b --factory-startup -P "d:\\scare_game\\art-source\\blender\\scripts\\build_floor3_props_90s.py" -- --blockout
"""

import json
import math
import os
import shutil
import struct
import sys
import tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

REPO_ROOT = r"D:/scare_game"
MODELS_DIR = os.path.join(REPO_ROOT, "public", "models")
PREVIEW_OUT = os.path.join(REPO_ROOT, "art-source", "references", "floor3_props_preview.png")
BRAIN_DIR = r"C:\Users\小外套\.gemini\antigravity\brain\02bd8ae7-3a48-4b72-ac04-4102b7e89dec"

TEX = 512
TEX_AUX = 256  # 次级辅助粗糙度/法线尺寸，在保真前提下将全部 8 个 GLB 严控在 160-380KB (<450KB)

os.makedirs(MODELS_DIR, exist_ok=True)
os.makedirs(os.path.dirname(PREVIEW_OUT), exist_ok=True)
os.makedirs(BRAIN_DIR, exist_ok=True)


def parse_cli_args():
    argv = sys.argv
    extra = argv[argv.index("--") + 1 :] if "--" in argv else []
    return {
        "blockout": "--blockout" in extra,
    }


# =============================================================================
# 1. 纯 NumPy 程序化 PBR 噪声、绘图与点阵/汉字笔画渲染（零 PIL 依赖）
# =============================================================================
def vnoise(h, w, cy, cx, rng):
    g = rng.random((cy, cx)).astype(np.float32)
    ys = np.arange(h, dtype=np.float32) * cy / h
    xs = np.arange(w, dtype=np.float32) * cx / w
    y0 = np.floor(ys).astype(np.int32) % cy
    x0 = np.floor(xs).astype(np.int32) % cx
    fy = ys - np.floor(ys)
    fx = xs - np.floor(xs)
    fy = (fy * fy * (3.0 - 2.0 * fy))[:, None]
    fx = (fx * fx * (3.0 - 2.0 * fx))[None, :]
    y1 = (y0 + 1) % cy
    x1 = (x0 + 1) % cx
    a, b = g[np.ix_(y0, x0)], g[np.ix_(y0, x1)]
    c, d = g[np.ix_(y1, x0)], g[np.ix_(y1, x1)]
    return (a * (1.0 - fx) + b * fx) * (1.0 - fy) + (c * (1.0 - fx) + d * fx) * fy


def fbm(n, cx, cy, octaves, rng, gain=0.5, w=None):
    h = n
    w = n if w is None else w
    s = np.zeros((h, w), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        s += vnoise(h, w, max(2, cy * (2 ** o)), max(2, cx * (2 ** o)), rng) * amp
        tot += amp
        amp *= gain
    s /= max(1e-6, tot)
    return (s - s.min()) / max(1e-6, s.max() - s.min())


def mix(a, b, t):
    if np.ndim(t) == 2 and (np.ndim(a) == 3 or (isinstance(a, np.ndarray) and a.ndim == 1)):
        t = t[..., None]
    return a * (1.0 - t) + b * t


def normal_from_height(h, strength=1.6):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    nrm = np.stack([-dx, -dy, np.ones_like(h)], axis=-1)
    nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True)
    return nrm * 0.5 + 0.5


def downsample2(arr):
    """快速 2x2 盒式降采样（用于次级 Roughness/Normal 控体积同时保持细腻平滑）。"""
    h, w = arr.shape[:2]
    h2, w2 = (h // 2) * 2, (w // 2) * 2
    a = arr[:h2, :w2]
    if a.ndim == 3:
        return a.reshape(h2 // 2, 2, w2 // 2, 2, a.shape[2]).mean(axis=(1, 3))
    return a.reshape(h2 // 2, 2, w2 // 2, 2).mean(axis=(1, 3))


def make_image(name, rgb, data=False, half=False):
    if half and rgb.shape[0] >= 512:
        rgb = downsample2(rgb)
    h, w = rgb.shape[0], rgb.shape[1]
    if rgb.ndim == 2:
        rgb = np.repeat(rgb[..., None], 3, axis=-1)
    img = bpy.data.images.new(name, w, h, alpha=False)
    if data:
        img.colorspace_settings.name = "Non-Color"
    rgba = np.concatenate(
        [np.clip(rgb, 0.0, 1.0).astype(np.float32), np.ones((h, w, 1), np.float32)],
        axis=-1,
    )
    img.pixels.foreach_set(rgba.ravel())
    img.update()
    img.pack()
    return img


def fill_rect_top(img, x0, y0, x1, y1, col, alpha=1.0):
    h, w = img.shape[:2]
    px0, px1 = max(0, int(round(x0))), min(w, int(round(x1)))
    py0, py1 = max(0, h - int(round(y1))), min(h, h - int(round(y0)))
    if px1 <= px0 or py1 <= py0:
        return
    col_a = np.asarray(col, np.float32)
    if alpha >= 0.999:
        img[py0:py1, px0:px1] = col_a
    else:
        img[py0:py1, px0:px1] = img[py0:py1, px0:px1] * (1.0 - alpha) + col_a * alpha


def draw_line_top(img, x0, y0, x1, y1, col, thickness=2.0, alpha=1.0):
    h, w = img.shape[:2]
    steps = max(2, int(math.hypot(x1 - x0, y1 - y0) * 1.8))
    xs = np.linspace(x0, x1, steps)
    ys = np.linspace(y0, y1, steps)
    r = max(0, int(round(thickness * 0.5)))
    col_a = np.asarray(col, np.float32)
    for x, y in zip(xs, ys):
        cx, cy = int(round(x)), h - 1 - int(round(y))
        px0, px1 = max(0, cx - r), min(w, cx + r + 1)
        py0, py1 = max(0, cy - r), min(h, cy + r + 1)
        if alpha >= 0.999:
            img[py0:py1, px0:px1] = col_a
        else:
            img[py0:py1, px0:px1] = img[py0:py1, px0:px1] * (1.0 - alpha) + col_a * alpha


def draw_circle_top(img, cx, cy, rad, col, filled=True, thickness=2.0, alpha=1.0):
    h, w = img.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    y_top = (h - 1) - yy
    d = np.hypot(xx - cx, y_top - cy)
    mask = (d <= rad) if filled else (np.abs(d - rad) <= (thickness * 0.5))
    col_a = np.asarray(col, np.float32)
    if alpha >= 0.999:
        img[mask] = col_a
    else:
        img[mask] = img[mask] * (1.0 - alpha) + col_a * alpha


def draw_strokes_glyph(img, strokes, x0, y0, size, col, thickness=4.0, alpha=1.0):
    """在 [0,1]x[0,1] 归一框内绘制高清晰矢量汉字笔画（零外部字体依赖）。"""
    for (ax, ay), (bx, by) in strokes:
        draw_line_top(img, x0 + ax * size, y0 + ay * size, x0 + bx * size, y0 + by * size, col, thickness, alpha)


# 关键叙事汉字矢量笔画库（用于 1999年11月 台历 & 高压危险/安全用电 警告牌）
HANZI_STROKES = {
    "年": [
        ((0.28, 0.08), (0.14, 0.36)),
        ((0.24, 0.22), (0.86, 0.22)),
        ((0.28, 0.48), (0.82, 0.48)),
        ((0.30, 0.48), (0.30, 0.72)),
        ((0.10, 0.72), (0.90, 0.72)),
        ((0.56, 0.22), (0.56, 0.95)),
    ],
    "月": [
        ((0.24, 0.10), (0.24, 0.72)),
        ((0.24, 0.72), (0.14, 0.94)),
        ((0.24, 0.12), (0.78, 0.12)),
        ((0.78, 0.12), (0.78, 0.92)),
        ((0.78, 0.92), (0.64, 0.86)),
        ((0.26, 0.38), (0.76, 0.38)),
        ((0.26, 0.62), (0.76, 0.62)),
    ],
    "高": [
        ((0.50, 0.04), (0.50, 0.14)),
        ((0.10, 0.16), (0.90, 0.16)),
        ((0.28, 0.26), (0.72, 0.26)),
        ((0.28, 0.26), (0.28, 0.42)),
        ((0.72, 0.26), (0.72, 0.42)),
        ((0.28, 0.42), (0.72, 0.42)),
        ((0.16, 0.54), (0.84, 0.54)),
        ((0.16, 0.54), (0.16, 0.94)),
        ((0.84, 0.54), (0.84, 0.94)),
        ((0.84, 0.94), (0.72, 0.88)),
        ((0.34, 0.65), (0.66, 0.65)),
        ((0.34, 0.65), (0.34, 0.82)),
        ((0.66, 0.65), (0.66, 0.82)),
        ((0.34, 0.82), (0.66, 0.82)),
    ],
    "压": [
        ((0.16, 0.14), (0.88, 0.14)),
        ((0.18, 0.14), (0.18, 0.65)),
        ((0.18, 0.65), (0.08, 0.92)),
        ((0.32, 0.54), (0.82, 0.54)),
        ((0.56, 0.28), (0.56, 0.88)),
        ((0.24, 0.88), (0.90, 0.88)),
        ((0.72, 0.66), (0.84, 0.78)),
    ],
    "危": [
        ((0.40, 0.06), (0.16, 0.34)),
        ((0.34, 0.14), (0.68, 0.14)),
        ((0.68, 0.14), (0.54, 0.32)),
        ((0.22, 0.34), (0.86, 0.34)),
        ((0.24, 0.34), (0.24, 0.68)),
        ((0.24, 0.68), (0.12, 0.92)),
        ((0.38, 0.52), (0.78, 0.52)),
        ((0.78, 0.52), (0.78, 0.74)),
        ((0.78, 0.74), (0.66, 0.70)),
        ((0.38, 0.52), (0.38, 0.88)),
        ((0.38, 0.88), (0.86, 0.88)),
        ((0.86, 0.88), (0.88, 0.78)),
    ],
    "险": [
        ((0.12, 0.14), (0.30, 0.14)),
        ((0.30, 0.14), (0.22, 0.34)),
        ((0.22, 0.34), (0.32, 0.52)),
        ((0.32, 0.52), (0.20, 0.60)),
        ((0.12, 0.14), (0.12, 0.92)),
        ((0.62, 0.10), (0.36, 0.44)),
        ((0.62, 0.10), (0.90, 0.44)),
        ((0.46, 0.44), (0.78, 0.44)),
        ((0.46, 0.58), (0.52, 0.76)),
        ((0.62, 0.56), (0.64, 0.76)),
        ((0.80, 0.54), (0.72, 0.82)),
        ((0.34, 0.88), (0.92, 0.88)),
    ],
    "安": [
        ((0.50, 0.06), (0.50, 0.18)),
        ((0.16, 0.20), (0.84, 0.20)),
        ((0.16, 0.20), (0.14, 0.34)),
        ((0.84, 0.20), (0.82, 0.34)),
        ((0.48, 0.30), (0.30, 0.68)),
        ((0.30, 0.68), (0.78, 0.88)),
        ((0.66, 0.46), (0.34, 0.90)),
        ((0.12, 0.52), (0.88, 0.52)),
    ],
    "全": [
        ((0.50, 0.08), (0.12, 0.44)),
        ((0.50, 0.08), (0.88, 0.44)),
        ((0.28, 0.44), (0.72, 0.44)),
        ((0.26, 0.66), (0.74, 0.66)),
        ((0.50, 0.44), (0.50, 0.88)),
        ((0.16, 0.88), (0.84, 0.88)),
    ],
    "用": [
        ((0.20, 0.12), (0.20, 0.72)),
        ((0.20, 0.72), (0.12, 0.92)),
        ((0.20, 0.12), (0.82, 0.12)),
        ((0.82, 0.12), (0.82, 0.92)),
        ((0.82, 0.92), (0.70, 0.86)),
        ((0.22, 0.38), (0.80, 0.38)),
        ((0.22, 0.62), (0.80, 0.62)),
        ((0.51, 0.14), (0.51, 0.88)),
    ],
    "电": [
        ((0.20, 0.24), (0.80, 0.24)),
        ((0.20, 0.24), (0.20, 0.68)),
        ((0.80, 0.24), (0.80, 0.68)),
        ((0.20, 0.46), (0.80, 0.46)),
        ((0.20, 0.68), (0.80, 0.68)),
        ((0.50, 0.08), (0.50, 0.86)),
        ((0.50, 0.86), (0.86, 0.86)),
        ((0.86, 0.86), (0.88, 0.74)),
    ],
}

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
    "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    "B": ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    "C": ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    "D": ["11100", "10010", "10001", "10001", "10001", "10010", "11100"],
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "F": ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    "G": ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
    "H": ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    "I": ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
    "J": ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
    "K": ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    "Q": ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    "U": ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    "V": ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    "W": ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
    "X": ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
    "Y": ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
    "Z": ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
    "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
    ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
    ":": ["00000", "00100", "00100", "00000", "00100", "00100", "00000"],
    "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
    "_": ["00000", "00000", "00000", "00000", "00000", "00000", "11111"],
    "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
    "|": ["00100", "00100", "00100", "00100", "00100", "00100", "00100"],
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
}


def draw_text_5x7(img, text, x0, y0_top, scale, col, spacing=1, alpha=1.0):
    cx = x0
    for ch in text:
        rows = FONT_5X7.get(ch.upper(), FONT_5X7[" "])
        for r, row in enumerate(rows):
            for c, bit in enumerate(row):
                if bit == "1":
                    fill_rect_top(
                        img,
                        cx + c * scale,
                        y0_top + r * scale,
                        cx + (c + 1) * scale,
                        y0_top + (r + 1) * scale,
                        col,
                        alpha=alpha,
                    )
        cx += (5 + spacing) * scale


# =============================================================================
# 2. Principled BSDF 材质库 & BMesh 几何构建器 (MB)
# =============================================================================
def pbr(
    name,
    color=(0.5, 0.5, 0.5),
    rough=0.72,
    metal=0.0,
    bc=None,
    rimg=None,
    nimg=None,
    nstrength=0.75,
    emit=None,
    emit_str=0.0,
    emit_img=None,
    alpha=1.0,
    ior=1.45,
):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if "IOR" in bsdf.inputs:
        bsdf.inputs["IOR"].default_value = ior
    if alpha < 0.999:
        bsdf.inputs["Alpha"].default_value = alpha
        if hasattr(m, "blend_method"):
            m.blend_method = "BLEND"
    if emit is not None:
        bsdf.inputs["Emission Color"].default_value = (*emit, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emit_str
    if bc is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bc
        t.location = (-650, 260)
        nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
    if rimg is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = rimg
        t.location = (-650, 0)
        nt.links.new(t.outputs["Color"], bsdf.inputs["Roughness"])
    if nimg is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = nimg
        t.location = (-650, -260)
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = nstrength
        nm.location = (-320, -260)
        nt.links.new(t.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    if emit_img is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = emit_img
        t.location = (-650, -520)
        nt.links.new(t.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = emit_str
    m.diffuse_color = (*color, alpha)
    return m


def make_blockout_palette():
    """Gate 1 平涂白模材质库（--blockout 模式下使用）。"""
    return {
        "wood_old": pbr("MAT_Blockout_WoodOld", (0.28, 0.17, 0.10), rough=0.80),
        "wood_warm": pbr("MAT_Blockout_WoodWarm", (0.42, 0.27, 0.15), rough=0.76),
        "wood_dark": pbr("MAT_Blockout_WoodDark", (0.17, 0.10, 0.06), rough=0.82),
        "wood_weathered": pbr("MAT_Blockout_WoodWeathered", (0.36, 0.30, 0.22), rough=0.88),
        "mattress": pbr("MAT_Blockout_Mattress", (0.64, 0.60, 0.52), rough=0.92),
        "quilt": pbr("MAT_Blockout_Quilt", (0.24, 0.36, 0.38), rough=0.90),
        "quilt_trim": pbr("MAT_Blockout_QuiltTrim", (0.58, 0.25, 0.23), rough=0.88),
        "pillow": pbr("MAT_Blockout_Pillow", (0.72, 0.68, 0.58), rough=0.90),
        "paper": pbr("MAT_Blockout_Paper", (0.82, 0.78, 0.66), rough=0.88),
        "calendar_red": pbr("MAT_Blockout_CalendarRed", (0.66, 0.16, 0.14), rough=0.78),
        "curtain": pbr("MAT_Blockout_Curtain", (0.32, 0.23, 0.19), rough=0.94),
        "curtain_rail": pbr("MAT_Blockout_CurtainRail", (0.26, 0.24, 0.22), rough=0.55, metal=0.6),
        "moon_glass": pbr("MAT_Blockout_MoonGlass", (0.06, 0.14, 0.21), rough=0.18, metal=0.05, emit=(0.16, 0.42, 0.62), emit_str=0.45),
        "sofa_fabric": pbr("MAT_Blockout_SofaFabric", (0.38, 0.24, 0.18), rough=0.94),
        "sofa_cushion": pbr("MAT_Blockout_SofaCushion", (0.45, 0.30, 0.22), rough=0.92),
        "lace": pbr("MAT_Blockout_Lace", (0.78, 0.74, 0.64), rough=0.90),
        "enamel_white": pbr("MAT_Blockout_EnamelWhite", (0.80, 0.78, 0.72), rough=0.35),
        "enamel_red": pbr("MAT_Blockout_EnamelRed", (0.64, 0.15, 0.14), rough=0.38),
        "ink": pbr("MAT_Blockout_Ink", (0.14, 0.14, 0.14), rough=0.85),
        "fan_green": pbr("MAT_Blockout_FanGreen", (0.48, 0.58, 0.54), rough=0.45, metal=0.35),
        "fan_metal": pbr("MAT_Blockout_FanMetal", (0.34, 0.36, 0.36), rough=0.42, metal=0.72),
        "cord": pbr("MAT_Blockout_Cord", (0.74, 0.66, 0.50), rough=0.90),
        "elec_green": pbr("MAT_Blockout_ElecGreen", (0.24, 0.34, 0.30), rough=0.58, metal=0.45),
        "elec_dark": pbr("MAT_Blockout_ElecDark", (0.14, 0.16, 0.16), rough=0.62, metal=0.60),
        "warning_yellow": pbr("MAT_Blockout_WarningYellow", (0.82, 0.64, 0.10), rough=0.55),
        "rubber_glove": pbr("MAT_Blockout_RubberGlove", (0.74, 0.38, 0.10), rough=0.55),
        "brass": pbr("MAT_Blockout_Brass", (0.66, 0.52, 0.22), rough=0.40, metal=0.75),
        "coal": pbr("MAT_Blockout_Coal", (0.09, 0.095, 0.10), rough=0.86),
        "coal_chunk": pbr("MAT_Blockout_CoalChunk", (0.12, 0.125, 0.135), rough=0.72),
        "coal_dust": pbr("MAT_Blockout_CoalDust", (0.08, 0.082, 0.085), rough=0.96),
        "briquette": pbr("MAT_Blockout_Briquette", (0.15, 0.15, 0.155), rough=0.94),
        "briquette_top": pbr("MAT_Blockout_BriquetteTop", (0.15, 0.15, 0.155), rough=0.94),
        "sack": pbr("MAT_Blockout_Sack", (0.58, 0.49, 0.35), rough=0.95),
        "rust_iron": pbr("MAT_Blockout_RustIron", (0.32, 0.16, 0.10), rough=0.80, metal=0.45),
        "dark_iron": pbr("MAT_Blockout_DarkIron", (0.18, 0.17, 0.17), rough=0.68, metal=0.65),
        "galv_steel": pbr("MAT_Blockout_GalvSteel", (0.54, 0.57, 0.59), rough=0.46, metal=0.72),
        "mop_cloth": pbr("MAT_Blockout_MopCloth", (0.50, 0.47, 0.41), rough=0.96),
        "water_disc": pbr("MAT_Blockout_WaterDisc", (0.07, 0.22, 0.24), rough=0.12, metal=0.05),
        "plastic_bucket": pbr("MAT_Blockout_PlasticBucket", (0.56, 0.22, 0.20), rough=0.50),
    }


class MB:
    """支持倒角盒、圆柱、球体、车削回转体、3D圆管扫掠、显式 UV 贴花与厚布网格的 BMesh 构建器。"""

    def __init__(self, mats, uv_scale=1.25, uv_off=(0.5, 0.5)):
        self.bm = bmesh.new()
        self.uvl = self.bm.loops.layers.uv.verify()
        self.lbox = self.bm.faces.layers.int.new("boxid")
        self.mats = list(mats)
        self.uv_scale = uv_scale
        self.uv_off = uv_off
        self.fits = {}
        self.explicit_uv = set()
        self.nbox = 0

    def mi(self, mat):
        if mat not in self.mats:
            self.mats.append(mat)
        return self.mats.index(mat)

    def box(self, x0, x1, y0, y1, z0, z1, mat, bevel=0.0, rot=(0.0, 0.0, 0.0), pivot=None, fit=None):
        bm = self.bm
        self.nbox += 1
        bid = self.nbox
        c = Vector(((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5))
        hx, hy, hz = (x1 - x0) * 0.5, (y1 - y0) * 0.5, (z1 - z0) * 0.5
        R = Euler(rot, "XYZ").to_matrix()
        piv = Vector(pivot) if pivot is not None else c
        corners = [
            (-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1),
            (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1),
        ]
        vs = [bm.verts.new(piv + R @ (c + Vector((sx * hx, sy * hy, sz * hz)) - piv)) for sx, sy, sz in corners]
        idx = [
            (0, 3, 2, 1), (4, 5, 6, 7),
            (0, 1, 5, 4), (1, 2, 6, 5),
            (2, 3, 7, 6), (3, 0, 4, 7),
        ]
        mi = self.mi(mat)
        faces = []
        for f in idx:
            face = bm.faces.new([vs[i] for i in f])
            face.material_index = mi
            face[self.lbox] = bid
            faces.append(face)
        if fit is not None:
            self.fits[bid] = ((x0, x1, y0, y1, z0, z1), fit)
        if bevel > 0.0:
            edges = list({e for f in faces for e in f.edges})
            bmesh.ops.bevel(
                bm,
                geom=edges,
                offset=bevel,
                offset_type="OFFSET",
                segments=1,
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
            )
        return bid

    def decal_quad(self, bl, br, tr, tl, mat, uv=(0.0, 1.0, 0.0, 1.0)):
        """放置精确 UV 贴合的独立贴花面（bl/br/tr/tl 逆时针朝向观察者，保证图文永不镜像）。"""
        bm = self.bm
        self.nbox += 1
        bid = self.nbox
        mi = self.mi(mat)
        vs = [bm.verts.new(Vector(p)) for p in (bl, br, tr, tl)]
        f = bm.faces.new(vs)
        f.material_index = mi
        f[self.lbox] = bid
        f.smooth = False
        u0, u1, v0, v1 = uv
        for lp, coord in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
            lp[self.uvl].uv = coord
        self.explicit_uv.add(bid)
        return bid

    def disc_uv(self, center, radius, mat, segs=20, axis="z", flip=False):
        """生成带标准 [0,1]x[0,1] 平面 UV 的圆盘（用于水面涟漪、蜂窝煤顶面、仪表盘表盘）。"""
        bm = self.bm
        self.nbox += 1
        bid = self.nbox
        mi = self.mi(mat)
        c = Vector(center)
        verts = []
        uvs = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            ca, sa = math.cos(ang), math.sin(ang)
            if axis == "z":
                pt = c + Vector((ca * radius, sa * radius, 0.0))
                uv = (0.5 + 0.5 * ca, 0.5 + 0.5 * sa)
            elif axis == "-y":
                # 朝向正面 -Y（x 向右 u+, z 向上 v+）
                pt = c + Vector((ca * radius, 0.0, sa * radius))
                uv = (0.5 + 0.5 * ca, 0.5 + 0.5 * sa)
            else:
                pt = c + Vector((ca * radius, sa * radius, 0.0))
                uv = (0.5 + 0.5 * ca, 0.5 + 0.5 * sa)
            verts.append(bm.verts.new(pt))
            uvs.append(uv)
        if flip:
            verts.reverse()
            uvs.reverse()
        f = bm.faces.new(verts)
        f.material_index = mi
        f[self.lbox] = bid
        f.smooth = False
        for lp, uv in zip(f.loops, uvs):
            lp[self.uvl].uv = uv
        self.explicit_uv.add(bid)
        return bid

    def cyl(self, center, axis, radius, length, mat, segs=14, r2=None, cap_ends=True, rot_euler=None):
        bm = self.bm
        if axis == "z":
            rot = Matrix.Identity(4)
        elif axis == "x":
            rot = Matrix.Rotation(math.pi * 0.5, 4, "Y")
        elif axis == "y":
            rot = Matrix.Rotation(math.pi * 0.5, 4, "X")
        else:
            rot = axis
        if rot_euler is not None:
            rot = Euler(rot_euler, "XYZ").to_matrix().to_4x4() @ rot
        mtx = Matrix.Translation(Vector(center)) @ rot
        res = bmesh.ops.create_cone(
            bm,
            cap_ends=cap_ends,
            cap_tris=False,
            segments=segs,
            radius1=radius,
            radius2=radius if r2 is None else r2,
            depth=length,
            matrix=mtx,
        )
        self.nbox += 1
        bid = self.nbox
        mi = self.mi(mat)
        for f in {f for v in res["verts"] for f in v.link_faces}:
            f.material_index = mi
            f[self.lbox] = bid
            f.smooth = len(f.verts) == 4
        return bid

    def sphere(self, center, radius, mat, u_segs=12, v_segs=8, scale=(1.0, 1.0, 1.0), smooth=True, jitter=0.0, rng=None):
        bm = self.bm
        mtx = Matrix.Translation(Vector(center)) @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
        res = bmesh.ops.create_uvsphere(
            bm, u_segments=u_segs, v_segments=v_segs, radius=radius, matrix=mtx
        )
        if jitter > 0.0 and rng is not None:
            c = Vector(center)
            for v in res["verts"]:
                d = v.co - c
                v.co = c + d * float(1.0 + rng.uniform(-jitter, jitter))
        self.nbox += 1
        bid = self.nbox
        mi = self.mi(mat)
        for f in {f for v in res["verts"] for f in v.link_faces}:
            f.material_index = mi
            f[self.lbox] = bid
            f.smooth = smooth
        return bid

    def icosphere(self, center, radius, mat, subdiv=1, scale=(1.0, 1.0, 1.0), rot=(0.0, 0.0, 0.0), jitter=0.22, rng=None):
        bm = self.bm
        R = Euler(rot, "XYZ").to_matrix().to_4x4()
        S = Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
        mtx = Matrix.Translation(Vector(center)) @ R @ S
        res = bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=radius, matrix=mtx)
        if jitter > 0.0 and rng is not None:
            c = Vector(center)
            for v in res["verts"]:
                d = v.co - c
                v.co = c + d * float(1.0 + rng.uniform(-jitter, jitter))
        self.nbox += 1
        bid = self.nbox
        mi = self.mi(mat)
        for f in {f for v in res["verts"] for f in v.link_faces}:
            f.material_index = mi
            f[self.lbox] = bid
            f.smooth = False
        return bid

    def lathe(self, center, profile_rz, mat, segs=18, axis="z", cap_bot=True, cap_top=True):
        bm = self.bm
        self.nbox += 1
        bid = self.nbox
        mi = self.mi(mat)
        c = Vector(center)
        if axis == "z":
            R = Matrix.Identity(3)
        elif axis == "x":
            R = Matrix.Rotation(math.pi * 0.5, 3, "Y")
        elif axis == "y":
            R = Matrix.Rotation(math.pi * 0.5, 3, "X")
        else:
            R = axis
        rings = []
        for r, z in profile_rz:
            ring = []
            for s in range(segs):
                ang = (s / segs) * 2.0 * math.pi - math.pi
                lx = r * math.sin(ang)
                ly = -r * math.cos(ang)
                ring.append(bm.verts.new(c + R @ Vector((lx, ly, z))))
            rings.append(ring)
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for s in range(segs):
                sn = (s + 1) % segs
                try:
                    f = bm.faces.new([r0[s], r0[sn], r1[sn], r1[s]])
                except ValueError:
                    continue
                f.material_index = mi
                f[self.lbox] = bid
                f.smooth = True
        if cap_bot and profile_rz[0][0] > 1e-5:
            f = bm.faces.new(list(reversed(rings[0])))
            f.material_index = mi
            f[self.lbox] = bid
            f.smooth = False
        if cap_top and profile_rz[-1][0] > 1e-5:
            f = bm.faces.new(rings[-1])
            f.material_index = mi
            f[self.lbox] = bid
            f.smooth = False
        return bid

    def tube_path(self, points, radius, mat, segs=8, cap_ends=True):
        bm = self.bm
        pts = [Vector(p) for p in points]
        if len(pts) < 2:
            return
        self.nbox += 1
        bid = self.nbox
        mi = self.mi(mat)
        tangents = []
        for i in range(len(pts)):
            if i == 0:
                t = (pts[1] - pts[0]).normalized()
            elif i == len(pts) - 1:
                t = (pts[-1] - pts[-2]).normalized()
            else:
                t = (pts[i] - pts[i - 1]).normalized() + (pts[i + 1] - pts[i]).normalized()
                t = t.normalized() if t.length > 1e-6 else (pts[i + 1] - pts[i]).normalized()
            tangents.append(t)
        up = Vector((0, 0, 1)) if abs(tangents[0].z) < 0.9 else Vector((1, 0, 0))
        n = tangents[0].cross(up).normalized()
        b = tangents[0].cross(n).normalized()
        rings = []
        for i, p in enumerate(pts):
            t = tangents[i]
            if i > 0:
                n = n - t * n.dot(t)
                if n.length < 1e-6:
                    up = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
                    n = t.cross(up)
                n.normalize()
                b = t.cross(n).normalized()
            r_cur = radius[i] if isinstance(radius, (list, tuple)) else radius
            ring = []
            for s in range(segs):
                ang = 2.0 * math.pi * s / segs
                ring.append(bm.verts.new(p + (n * math.cos(ang) + b * math.sin(ang)) * r_cur))
            rings.append(ring)
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for s in range(segs):
                sn = (s + 1) % segs
                f = bm.faces.new([r0[s], r0[sn], r1[sn], r1[s]])
                f.material_index = mi
                f[self.lbox] = bid
                f.smooth = True
        if cap_ends:
            f0 = bm.faces.new(list(reversed(rings[0])))
            f0.material_index = mi
            f0[self.lbox] = bid
            f1 = bm.faces.new(rings[-1])
            f1.material_index = mi
            f1[self.lbox] = bid
        return bid

    def thick_sheet_grid(self, grid_pts, thickness, mat, smooth=True):
        """将二维控制点网格生成带厚度和显式 UV 的封闭曲面（用于垂坠厚窗帘）。"""
        bm = self.bm
        self.nbox += 1
        bid = self.nbox
        mi = self.mi(mat)
        rows = len(grid_pts)
        cols = len(grid_pts[0])
        pts = [[Vector(p) for p in row] for row in grid_pts]
        front_v = [[None] * cols for _ in range(rows)]
        back_v = [[None] * cols for _ in range(rows)]
        half_t = thickness * 0.5
        for r in range(rows):
            for c in range(cols):
                p = pts[r][c]
                du = pts[r][min(cols - 1, c + 1)] - pts[r][max(0, c - 1)]
                dv = pts[min(rows - 1, r + 1)][c] - pts[max(0, r - 1)][c]
                n = du.cross(dv)
                n = n.normalized() if n.length > 1e-6 else Vector((0, -1, 0))
                front_v[r][c] = bm.verts.new(p + n * half_t)
                back_v[r][c] = bm.verts.new(p - n * half_t)

        def add_quad(v0, v1, v2, v3, uvs, sm=smooth):
            try:
                f = bm.faces.new([v0, v1, v2, v3])
                f.material_index = mi
                f[self.lbox] = bid
                f.smooth = sm
                for lp, uv in zip(f.loops, uvs):
                    lp[self.uvl].uv = uv
            except ValueError:
                pass

        for r in range(rows - 1):
            v0, v1 = r / (rows - 1), (r + 1) / (rows - 1)
            for c in range(cols - 1):
                u0, u1 = c / (cols - 1), (c + 1) / (cols - 1)
                add_quad(front_v[r][c], front_v[r][c + 1], front_v[r + 1][c + 1], front_v[r + 1][c], [(u0, v0), (u1, v0), (u1, v1), (u0, v1)], smooth)
                add_quad(back_v[r][c], back_v[r + 1][c], back_v[r + 1][c + 1], back_v[r][c + 1], [(u0, v0), (u0, v1), (u1, v1), (u1, v0)], smooth)
        for c in range(cols - 1):
            u0, u1 = c / (cols - 1), (c + 1) / (cols - 1)
            add_quad(front_v[0][c], back_v[0][c], back_v[0][c + 1], front_v[0][c + 1], [(u0, 0), (u0, 0), (u1, 0), (u1, 0)], False)
            add_quad(front_v[rows - 1][c + 1], back_v[rows - 1][c + 1], back_v[rows - 1][c], front_v[rows - 1][c], [(u1, 1), (u1, 1), (u0, 1), (u0, 1)], False)
        for r in range(rows - 1):
            v0, v1 = r / (rows - 1), (r + 1) / (rows - 1)
            add_quad(front_v[r + 1][0], back_v[r + 1][0], back_v[r][0], front_v[r][0], [(0, v1), (0, v1), (0, v0), (0, v0)], False)
            add_quad(front_v[r][cols - 1], back_v[r][cols - 1], back_v[r + 1][cols - 1], front_v[r + 1][cols - 1], [(1, v0), (1, v0), (1, v1), (1, v1)], False)
        self.explicit_uv.add(bid)
        return bid

    def finish(self, name):
        bm = self.bm
        # 跳过显式贴花面的法线翻转，仅重算封闭体法线
        non_decal = [f for f in bm.faces if f[self.lbox] not in self.explicit_uv]
        if non_decal:
            bmesh.ops.recalc_face_normals(bm, faces=non_decal)
        bm.normal_update()
        S = self.uv_scale
        u0, v0 = self.uv_off
        for f in bm.faces:
            bid = f[self.lbox]
            if bid in self.explicit_uv:
                continue
            n = f.normal
            ax = max(range(3), key=lambda i: abs(n[i]))
            fit = self.fits.get(bid)
            for lp in f.loops:
                co = lp.vert.co
                if fit:
                    (x0, x1, y0, y1, z0, z1), (fu0, fu1, fv0, fv1) = fit
                    if ax == 1:
                        a = (co.x - x0) / max(1e-6, x1 - x0)
                        b = (co.z - z0) / max(1e-6, z1 - z0)
                    elif ax == 0:
                        a = (co.y - y0) / max(1e-6, y1 - y0)
                        b = (co.z - z0) / max(1e-6, z1 - z0)
                    else:
                        a = (co.x - x0) / max(1e-6, x1 - x0)
                        b = (co.y - y0) / max(1e-6, y1 - y0)
                    lp[self.uvl].uv = (fu0 + a * (fu1 - fu0), fv0 + b * (fv1 - fv0))
                    continue
                if ax == 0:
                    a, b = co.y, co.z
                elif ax == 1:
                    a, b = co.x, co.z
                else:
                    a, b = co.x, co.y
                lp[self.uvl].uv = (a * S + u0, b * S + v0)
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        at = me.attributes.get("boxid")
        if at:
            me.attributes.remove(at)
        for m in self.mats:
            me.materials.append(m)
        obj = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(obj)
        return obj


# =============================================================================
# 3. 通用 90 年代 PBR 贴图生成模块（每件资产独立生成，避免材质残留）
# =============================================================================
def gen_peeling_wood(name_prefix, seed, base_dark, base_light, bare_wood, peel_amt=0.32, damp_bot=True):
    """生成 512px 剥漆旧木纹 Albedo + 256px Normal + 256px Roughness。"""
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    u, v = xx / n, yy / n

    grain = fbm(n, 4, 34, 4, rng)
    fine = fbm(n, 16, 72, 3, rng)
    blotch = fbm(n, 7, 7, 5, rng)
    wood_col = mix(np.array(base_dark, np.float32), np.array(base_light, np.float32), grain) * (0.82 + 0.30 * fine)[..., None]

    # 剥漆裸木斑块（集中在边沿与斑驳区域）
    edge_wear = np.maximum(np.clip((0.12 - u) * 7.0, 0, 1), np.clip((u - 0.88) * 7.0, 0, 1))
    peel_mask = np.clip((blotch - (1.0 - peel_amt) + edge_wear * 0.25) * 4.5, 0.0, 1.0)
    bare = np.array(bare_wood, np.float32) * (0.78 + 0.35 * grain)[..., None]
    bc = mix(wood_col, bare, peel_mask)

    # 底部潮湿发暗与缝隙 AO
    if damp_bot:
        damp = np.clip((0.22 - v) * 3.8, 0.0, 1.0) * (0.55 + 0.6 * blotch)
        bc = mix(bc, np.array([0.07, 0.055, 0.045], np.float32), np.clip(damp * 0.55, 0.0, 0.65))
    grime = np.clip((blotch - 0.55) * 2.2, 0.0, 1.0)
    bc = mix(bc, np.array([0.08, 0.07, 0.06], np.float32), grime * 0.28)

    h = 0.68 + 0.20 * grain + 0.10 * fine - peel_mask * 0.28
    r = np.clip(0.68 + 0.18 * fine + peel_mask * 0.22, 0.48, 0.96)
    nrm = normal_from_height(h, 2.2)

    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


def gen_rusted_metal(name_prefix, seed, paint_col, rust_col=(0.38, 0.16, 0.08), rust_amt=0.45, metal_base=0.55, streaks=True):
    """生成 512px 锈蚀旧漆铁皮/铸铁 PBR 贴图（分层锈斑 + 水痕流挂 + 剥漆亮铁边）。"""
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    u, v = xx / n, yy / n

    n1 = fbm(n, 7, 7, 5, rng)
    n2 = fbm(n, 24, 24, 4, rng)
    drip = fbm(n, 22, 4, 4, rng)

    paint = np.array(paint_col, np.float32) * (0.80 + 0.34 * n1)[..., None]
    rust_a = np.array(rust_col, np.float32)
    rust_b = np.array([rust_col[0] * 0.48, rust_col[1] * 0.52, rust_col[2] * 0.58], np.float32)
    rust_c = mix(rust_b, rust_a, n2)

    # 底部与接缝重锈 + 竖向锈水流挂
    bot_rust = np.clip((0.28 - v) * 3.2, 0.0, 1.0) * 0.55
    streak_mask = np.clip((drip - 0.52) * 3.2, 0.0, 1.0) * (1.0 - v * 0.5) if streaks else 0.0
    rust_mask = np.clip((n1 * 0.72 + n2 * 0.28 + bot_rust + streak_mask * 0.42 - (1.0 - rust_amt)) * 3.2, 0.0, 1.0)

    bc = mix(paint, rust_c, rust_mask)
    # 轻微灰尘油垢
    bc = mix(bc, np.array([0.10, 0.10, 0.095], np.float32), np.clip((n2 - 0.62) * 2.0, 0.0, 0.32))

    h = 0.72 - rust_mask * 0.35 + n2 * 0.16
    r = np.clip(0.46 + 0.18 * n2 + rust_mask * 0.40, 0.34, 0.96)
    nrm = normal_from_height(h, 2.4)

    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


def gen_galvanized_steel(name_prefix, seed, rust_rim=0.22):
    """生成 512px 镀锌白铁皮（雪花晶斑 + 轻度锈迹水垢）。"""
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    v = yy / n

    spangle = fbm(n, 28, 28, 3, rng)
    grime = fbm(n, 8, 8, 5, rng)
    streak = fbm(n, 20, 4, 4, rng)

    base = mix(np.array([0.42, 0.45, 0.47], np.float32), np.array([0.62, 0.65, 0.67], np.float32), spangle)
    base *= (0.78 + 0.30 * grime)[..., None]
    rust = np.clip((grime * 0.65 + streak * 0.35 + np.clip((0.18 - v) * 4.0, 0, 1) * 0.45 - (1.0 - rust_rim)) * 3.5, 0.0, 1.0)
    bc = mix(base, np.array([0.34, 0.17, 0.09], np.float32), rust * 0.85)
    r = np.clip(0.36 + 0.22 * spangle + rust * 0.45, 0.28, 0.94)
    nrm = normal_from_height(0.6 + 0.15 * spangle - rust * 0.25, 1.6)

    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


def gen_woven_fabric(name_prefix, seed, col_a, col_b, stain_col=(0.14, 0.12, 0.09), plaid=False, rub_pale=False, damp_bot=False):
    """生成 512px 90 年代织物/旧被面/沙发绒布/窗帘纹理。"""
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    u, v = xx / n, yy / n

    weave = (np.sin(xx * 0.95) * np.sin(yy * 0.95)) * 0.5 + 0.5
    f1 = fbm(n, 6, 6, 5, rng)
    f2 = fbm(n, 22, 22, 4, rng)

    bc = mix(np.array(col_a, np.float32), np.array(col_b, np.float32), f1 * 0.65 + weave * 0.35)
    if plaid:
        # 90 年代老式蓝绿格纹被面 + 暗红细格线
        s_x = (np.sin(u * math.pi * 12.0) > 0.72).astype(np.float32)
        s_y = (np.sin(v * math.pi * 12.0) > 0.72).astype(np.float32)
        bc = mix(bc, np.array([0.52, 0.24, 0.20], np.float32), np.clip((s_x + s_y) * 0.35, 0, 0.6))
        thin_x = (np.abs(np.sin(u * math.pi * 6.0)) < 0.05).astype(np.float32)
        thin_y = (np.abs(np.sin(v * math.pi * 6.0)) < 0.05).astype(np.float32)
        bc = mix(bc, np.array([0.74, 0.68, 0.54], np.float32), np.clip((thin_x + thin_y) * 0.42, 0, 0.55))

    if rub_pale:
        # 沙发久坐磨白发亮区（中心泛白，边角发暗积垢）
        center_wear = np.exp(-(((u - 0.5) / 0.34) ** 2 + ((v - 0.5) / 0.34) ** 2))
        bc = mix(bc, np.clip(bc * 1.38 + 0.09, 0.0, 0.85), center_wear * 0.48)
        crevice = np.clip(1.0 - center_wear * 1.2, 0.0, 1.0) * f2
        bc = mix(bc, np.array(stain_col, np.float32), crevice * 0.42)

    if damp_bot:
        # 窗帘拖地水渍发霉暗带 + 垂直灰尘条纹
        dust_str = fbm(n, 24, 4, 3, rng)
        bc = mix(bc, np.array([0.46, 0.43, 0.38], np.float32), np.clip((dust_str - 0.55) * 1.4, 0, 0.32))
        damp = np.clip((0.24 - v) * 4.2, 0.0, 1.0) * (0.6 + 0.5 * f1)
        bc = mix(bc, np.array([0.09, 0.08, 0.07], np.float32), np.clip(damp * 0.65, 0.0, 0.72))
    else:
        stain = np.clip((f1 - 0.58) * 2.2, 0.0, 1.0)
        bc = mix(bc, np.array(stain_col, np.float32), stain * 0.35)

    h = 0.55 + 0.25 * weave + 0.20 * f2
    r = np.clip(0.84 + 0.12 * f2 - (0.08 if rub_pale else 0.0), 0.72, 0.98)
    nrm = normal_from_height(h, 1.8)

    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


def gen_chipped_enamel(name_prefix, seed, base_col=(0.76, 0.74, 0.67), chip_amt=0.14):
    """生成 512px 掉瓷搪瓷表面（泛黄米白瓷面 + 露出深黑锈底铁的磕碰掉瓷斑）。"""
    n = TEX
    rng = np.random.default_rng(seed)
    n1 = fbm(n, 9, 9, 5, rng)
    n2 = fbm(n, 26, 26, 4, rng)
    bc = np.array(base_col, np.float32) * (0.86 + 0.18 * n1)[..., None]
    # 茶垢/皂垢泛黄
    bc = mix(bc, np.array([0.48, 0.36, 0.22], np.float32), np.clip((n1 - 0.62) * 2.2, 0.0, 0.38))
    # 锐利掉瓷黑铁斑
    chip = (n2 > (1.0 - chip_amt)).astype(np.float32)
    bc = mix(bc, np.array([0.11, 0.09, 0.08], np.float32), chip * 0.92)
    r = np.where(chip > 0.5, 0.88, np.clip(0.28 + 0.24 * n1, 0.22, 0.68))
    nrm = normal_from_height(0.75 - chip * 0.45 + 0.06 * n2, 2.0)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


# =============================================================================
# 4. 通用导出、居中落地规范化 & glTF Y-up 包围盒精确解析
# =============================================================================
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"


def normalize_ground_center(objs):
    """将所有导出网格在 Blender 空间中精确平移到 X 居中、Y 居中、minZ == 0.0。"""
    xs, ys, zs = [], [], []
    for o in objs:
        if o.type != "MESH":
            continue
        mw = o.matrix_world
        for v in o.data.vertices:
            p = mw @ v.co
            xs.append(p.x)
            ys.append(p.y)
            zs.append(p.z)
    if not xs:
        return Vector((0.0, 0.0, 0.0))
    cx = 0.5 * (min(xs) + max(xs))
    cy = 0.5 * (min(ys) + max(ys))
    mz = min(zs)
    shift = Vector((-cx, -cy, -mz))
    for o in objs:
        if o.type != "MESH":
            continue
        for v in o.data.vertices:
            v.co += shift
        o.data.update()
    return shift


def count_tris(objs):
    dg = bpy.context.evaluated_depsgraph_get()
    tot = 0
    for o in objs:
        if o.type != "MESH":
            continue
        me = o.evaluated_get(dg).to_mesh()
        me.calc_loop_triangles()
        tot += len(me.loop_triangles)
        o.evaluated_get(dg).to_mesh_clear()
    return tot


def export_glb_sized(objs, path, max_kb=440, min_q=54):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    q = 82
    while True:
        kw = dict(
            filepath=path,
            export_format="GLB",
            use_selection=True,
            export_yup=True,
            export_apply=True,
            export_cameras=False,
            export_lights=False,
            export_image_format="JPEG",
            export_materials="EXPORT",
        )
        try:
            bpy.ops.export_scene.gltf(export_image_quality=q, **kw)
        except TypeError:
            bpy.ops.export_scene.gltf(**kw)
        size = os.path.getsize(path)
        if size <= max_kb * 1024 or q <= min_q:
            return size, q
        q -= 6


def inspect_glb_bbox_yup(glb_path):
    """直接解析 GLB JSON（glTF 2.0 Y-up），返回精确包围盒 min/max/size。"""
    with open(glb_path, "rb") as f:
        magic, _ver, _length = struct.unpack("<4sII", f.read(12))
        assert magic == b"glTF", f"Invalid GLB: {glb_path}"
        chunk_len, chunk_type = struct.unpack("<I4s", f.read(8))
        assert chunk_type == b"JSON"
        gltf = json.loads(f.read(chunk_len).decode("utf-8"))

    accessors = gltf.get("accessors", [])
    meshes = gltf.get("meshes", [])
    nodes = gltf.get("nodes", [])

    def node_matrix(node):
        if "matrix" in node:
            m = node["matrix"]
            return Matrix((m[0:4], m[4:8], m[8:12], m[12:16])).transposed()
        t = Vector(node.get("translation", [0.0, 0.0, 0.0]))
        q = node.get("rotation", [0.0, 0.0, 0.0, 1.0])
        s = Vector(node.get("scale", [1.0, 1.0, 1.0]))
        R = Quaternion((q[3], q[0], q[1], q[2])).to_matrix().to_4x4()
        S = Matrix.Diagonal((s.x, s.y, s.z, 1.0))
        return Matrix.Translation(t) @ R @ S

    child_set = {c for n in nodes for c in n.get("children", [])}
    roots = [i for i in range(len(nodes)) if i not in child_set]

    vmin = [1e9, 1e9, 1e9]
    vmax = [-1e9, -1e9, -1e9]

    def walk(idx, parent_m):
        nd = nodes[idx]
        cur_m = parent_m @ node_matrix(nd)
        if "mesh" in nd:
            mesh = meshes[nd["mesh"]]
            for prim in mesh.get("primitives", []):
                pos_idx = prim.get("attributes", {}).get("POSITION")
                if pos_idx is None:
                    continue
                acc = accessors[pos_idx]
                lo = acc.get("min")
                hi = acc.get("max")
                if lo and hi:
                    for cx in (lo[0], hi[0]):
                        for cy in (lo[1], hi[1]):
                            for cz in (lo[2], hi[2]):
                                p = cur_m @ Vector((cx, cy, cz))
                                for k in range(3):
                                    vmin[k] = min(vmin[k], p[k])
                                    vmax[k] = max(vmax[k], p[k])
        for c in nd.get("children", []):
            walk(c, cur_m)

    for r in roots:
        walk(r, Matrix.Identity(4))

    size = [vmax[i] - vmin[i] for i in range(3)]
    return vmin, vmax, size


# =============================================================================
# 5. 棚拍双光源（暖手电主光 + 冷天井辅光）渲染辅助
# =============================================================================
def setup_studio_render(res_x=640, res_y=480):
    scene = bpy.context.scene
    for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
        try:
            scene.render.engine = eng
            break
        except TypeError:
            pass
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    try:
        scene.eevee.taa_render_samples = 36
        scene.eevee.use_shadows = True
    except Exception:
        pass
    scene.view_settings.view_transform = "AgX"
    looks = [i.identifier for i in scene.view_settings.bl_rna.properties["look"].enum_items]
    scene.view_settings.look = "AgX - Medium High Contrast" if "AgX - Medium High Contrast" in looks else "None"

    world = bpy.data.worlds.new("StudioWorld")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.042, 0.052, 0.064, 1.0)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.85
    scene.world = world


def add_studio_light(name, kind, loc, energy, color, size=1.0, target=(0, 0, 0.5)):
    ld = bpy.data.lights.new(name, kind)
    ld.energy = energy
    ld.color = color
    if kind == "AREA":
        ld.size = size
    elif hasattr(ld, "shadow_soft_size"):
        ld.shadow_soft_size = size
    ob = bpy.data.objects.new(name, ld)
    ob.location = Vector(loc)
    ob.rotation_euler = (Vector(target) - ob.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(ob)
    return ob


def render_asset_panel(
    out_path,
    cam_loc,
    target,
    floor_z=0.0,
    wall_y=None,
    ceil_z=None,
    parapet_proxy=False,
    key_e=260.0,
):
    setup_studio_render(640, 480)
    m_floor = pbr("M_StudioFloor", (0.115, 0.120, 0.126), rough=0.88)
    m_wall = pbr("M_StudioWall", (0.145, 0.155, 0.165), rough=0.92)
    m_proxy = pbr("M_ParapetProxy", (0.10, 0.105, 0.11), rough=0.94)
    sb = MB([m_floor, m_wall, m_proxy])
    sb.box(-6.0, 6.0, -6.0, 6.0, floor_z - 0.04, floor_z, m_floor)
    if wall_y is not None:
        sb.box(-6.0, 6.0, wall_y, wall_y + 0.08, floor_z, floor_z + 4.5, m_wall)
    if ceil_z is not None:
        sb.box(-0.45, 0.45, -0.45, 0.45, ceil_z, ceil_z + 0.05, m_wall)
    if parapet_proxy:
        sb.box(-1.60, 1.60, -0.085, 0.155, floor_z, 0.036, m_proxy)
    sb.finish("StudioStage")

    t = Vector(target)
    if ceil_z is not None:
        # 暖手电斜侧主光 + 冷天井仰补光
        add_studio_light("KeyFlash", "AREA", (t.x - 1.6, t.y - 2.2, ceil_z - 0.06), key_e * 1.15, (1.0, 0.89, 0.72), 1.6, target)
        add_studio_light("FillCourtyard", "AREA", (t.x + 2.0, t.y - 1.8, t.z - 0.35), key_e * 0.85, (0.64, 0.82, 1.0), 2.0, target)
        add_studio_light("RimCool", "AREA", (t.x + 0.4, t.y + 1.8, t.z + 0.35), key_e * 0.72, (0.78, 0.90, 1.0), 1.4, target)
    else:
        # 暖手电主光（斜前左）+ 冷天井月光辅光（斜前右）+ 轮廓背光
        add_studio_light("KeyFlash", "AREA", (t.x - 1.8, t.y - 2.7, t.z + 1.9), key_e, (1.0, 0.88, 0.70), 1.7, target)
        add_studio_light("FillCourtyard", "AREA", (t.x + 2.3, t.y - 2.1, t.z + 1.1), key_e * 0.52, (0.64, 0.82, 1.0), 2.2, target)
        add_studio_light("RimCool", "AREA", (t.x + 0.6, t.y + 2.0, t.z + 2.2), key_e * 0.58, (0.80, 0.90, 1.0), 1.6, target)

    cd = bpy.data.cameras.new("PreviewCam")
    cd.lens = 42
    cam = bpy.data.objects.new("PreviewCam", cd)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = Vector(cam_loc)
    cam.rotation_euler = (t - cam.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam

    bpy.context.scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)


# =============================================================================
# 6. 资产 1：301 老木床 + 叠被 + 床头柜(本地-X) + 1999年11月台历 (prop_301_bed_90s)
#    约束: <=2.25m W x 0.75m H x 0.90m D, 床头柜与台历严格位于本地 -X 侧
# =============================================================================
def gen_301_bed_materials():
    w_bc, w_r, w_n = gen_peeling_wood("BedWood", 3011, (0.20, 0.11, 0.065), (0.34, 0.20, 0.115), (0.48, 0.36, 0.22), peel_amt=0.34)
    s_bc, s_r, s_n = gen_woven_fabric("BedSheet", 3012, (0.66, 0.61, 0.49), (0.54, 0.48, 0.37), stain_col=(0.34, 0.28, 0.18))
    q_bc, q_r, q_n = gen_woven_fabric("BedQuilt", 3013, (0.22, 0.35, 0.37), (0.16, 0.26, 0.29), plaid=True)

    # 1999年11月老式台历高清 512px 贴图（严格可读 1999年11月 + 日期网格 + 红圈标注）
    n = TEX
    rng = np.random.default_rng(3014)
    paper_n = fbm(n, 8, 8, 4, rng)
    cal = mix(np.array([0.84, 0.79, 0.67], np.float32), np.array([0.74, 0.67, 0.54], np.float32), paper_n)
    # 红色月份顶栏
    fill_rect_top(cal, 0, 0, n, 148, [0.64, 0.12, 0.10])
    fill_rect_top(cal, 0, 142, n, 152, [0.22, 0.08, 0.07])
    # 顶部白色清晰字样: 1999 年 11 月
    white = [0.96, 0.93, 0.86]
    draw_text_5x7(cal, "1999", 22, 34, 9.5, white, spacing=1.0)
    draw_strokes_glyph(cal, HANZI_STROKES["年"], 256, 26, 86, white, thickness=8.0)
    draw_text_5x7(cal, "11", 346, 34, 9.5, white, spacing=0.8)
    draw_strokes_glyph(cal, HANZI_STROKES["月"], 434, 28, 76, white, thickness=7.5)

    # 星期栏 + 1999年11月日历网格（1999年11月1日是周一！）
    fill_rect_top(cal, 20, 168, n - 20, 206, [0.20, 0.19, 0.18])
    for i, wd in enumerate(["M", "T", "W", "T", "F", "S", "S"]):
        col = [0.92, 0.30, 0.24] if i >= 5 else [0.90, 0.87, 0.80]
        draw_text_5x7(cal, wd, 38 + i * 66, 174, 3.6, col, spacing=1)
    # 5行日期数字
    day = 1
    for row in range(5):
        ry = 224 + row * 54
        draw_line_top(cal, 20, ry - 8, n - 20, ry - 8, [0.55, 0.50, 0.42], thickness=2.0, alpha=0.65)
        for col_i in range(7):
            if day > 30:
                break
            dx = 30 + col_i * 66
            txt_col = [0.66, 0.14, 0.12] if col_i >= 5 else [0.14, 0.14, 0.14]
            draw_text_5x7(cal, f"{day:2d}", dx, ry, 4.0, txt_col, spacing=0.6)
            if day == 19:
                # 红笔圈出 19 日（叙事停摆日）
                draw_circle_top(cal, dx + 22, ry + 14, 24, [0.76, 0.10, 0.08], filled=False, thickness=5.0)
            day += 1
    # 纸边泛黄与折角污渍
    cal = mix(cal, np.array([0.48, 0.39, 0.24], np.float32), np.clip((paper_n - 0.65) * 1.8, 0.0, 0.35))
    cal_img = make_image("T_301_Calendar_BC", cal)

    return {
        "wood_old": pbr("M_301_WoodOld", (0.28, 0.17, 0.10), 0.78, 0.0, w_bc, w_r, w_n, 0.90),
        "wood_warm": pbr("M_301_WoodWarm", (0.36, 0.22, 0.12), 0.74, 0.0, w_bc, w_r, w_n, 0.82),
        "wood_dark": pbr("M_301_WoodDark", (0.16, 0.10, 0.06), 0.82, 0.0, w_bc, w_r, w_n, 0.75),
        "mattress": pbr("M_301_Mattress", (0.62, 0.57, 0.46), 0.92, 0.0, s_bc, s_r, s_n, 0.85),
        "pillow": pbr("M_301_Pillow", (0.68, 0.63, 0.52), 0.92, 0.0, s_bc, s_r, s_n, 0.72),
        "quilt": pbr("M_301_Quilt", (0.24, 0.35, 0.36), 0.92, 0.0, q_bc, q_r, q_n, 0.88),
        "quilt_trim": pbr("M_301_QuiltTrim", (0.48, 0.18, 0.16), 0.90, 0.0),
        "calendar_face": pbr("M_301_CalendarFace", (0.82, 0.77, 0.65), 0.86, 0.0, cal_img),
        "paper": pbr("M_301_PaperSide", (0.76, 0.70, 0.58), 0.90, 0.0),
        "brass": pbr("M_301_Brass", (0.56, 0.42, 0.18), 0.44, 0.75),
        "galv_steel": pbr("M_301_Ring", (0.46, 0.48, 0.50), 0.48, 0.70),
    }


def build_301_bed(blockout=False):
    P = make_blockout_palette() if blockout else gen_301_bed_materials()
    mb = MB([])

    # 床头柜严格位于本地 -X 侧（rotY=+pi/2 时映射至 +Z 南侧，紧挨 301 钥匙）
    ns_x0, ns_x1 = -1.11, -0.71
    ns_y0, ns_y1 = 0.04, 0.44
    for lx in (ns_x0 + 0.02, ns_x1 - 0.05):
        for ly in (ns_y0 + 0.02, ns_y1 - 0.05):
            mb.box(lx, lx + 0.03, ly, ly + 0.03, 0.0, 0.08, P["wood_dark"])
    mb.box(ns_x0, ns_x0 + 0.025, ns_y0, ns_y1, 0.08, 0.53, P["wood_old"], bevel=0.002)
    mb.box(ns_x1 - 0.025, ns_x1, ns_y0, ns_y1, 0.08, 0.53, P["wood_old"], bevel=0.002)
    mb.box(ns_x0, ns_x1, ns_y1 - 0.02, ns_y1, 0.08, 0.53, P["wood_dark"])
    mb.box(ns_x0, ns_x1, ns_y0, ns_y1, 0.08, 0.105, P["wood_old"])
    mb.box(ns_x0 + 0.025, ns_x1 - 0.025, ns_y0 + 0.01, ns_y1 - 0.02, 0.31, 0.335, P["wood_old"])
    mb.box(ns_x0 - 0.01, ns_x1 + 0.01, ns_y0 - 0.01, ns_y1 + 0.005, 0.53, 0.555, P["wood_warm"], bevel=0.004)
    # 抽屉面板与黄铜拉手
    mb.box(ns_x0 + 0.03, ns_x1 - 0.03, ns_y0 - 0.016, ns_y0 + 0.01, 0.345, 0.515, P["wood_warm"], bevel=0.003)
    mb.box(-0.96, -0.86, ns_y0 - 0.036, ns_y0 - 0.015, 0.422, 0.444, P["brass"], bevel=0.002)

    # 1999年11月老式三角立式台历（A字人字架：前页底部朝前 -Y 仰角朝向玩家视线，后撑板朝后 +Y）
    cal_x, cal_y, cal_z = -0.90, 0.20, 0.555
    mb.box(cal_x - 0.095, cal_x + 0.095, cal_y - 0.062, cal_y + 0.062, cal_z, cal_z + 0.014, P["wood_dark"])
    # 后撑板（绕顶部轴正向旋转 +0.28 -> 底端向 +Y 后撑）
    mb.box(
        cal_x - 0.090, cal_x + 0.090, cal_y + 0.002, cal_y + 0.016, cal_z + 0.012, cal_z + 0.172,
        P["wood_dark"], rot=(0.28, 0.0, 0.0), pivot=(cal_x, cal_y + 0.008, cal_z + 0.168),
    )
    # 前翻页白纸块（绕顶部轴负向旋转 -0.24 -> 底端向 -Y 前探，页面微微仰起承接手电光）
    mb.box(
        cal_x - 0.092, cal_x + 0.092, cal_y - 0.018, cal_y + 0.002, cal_z + 0.012, cal_z + 0.174,
        P["paper"], rot=(-0.24, 0.0, 0.0), pivot=(cal_x, cal_y - 0.006, cal_z + 0.168),
    )
    # 精确贴合前页的独立贴花面（保证 "1999年11月" 与 19 日红圈完全仰面清晰且无 Z-fighting）
    R_cal = Euler((-0.24, 0.0, 0.0), "XYZ").to_matrix()
    piv_cal = Vector((cal_x, cal_y - 0.006, cal_z + 0.168))

    def c_pt(lx, ly, lz):
        return piv_cal + R_cal @ (Vector((lx, ly, lz)) - piv_cal)

    face_mat = P["calendar_red"] if blockout else P["calendar_face"]
    mb.decal_quad(
        c_pt(cal_x - 0.090, cal_y - 0.020, cal_z + 0.016),
        c_pt(cal_x + 0.090, cal_y - 0.020, cal_z + 0.016),
        c_pt(cal_x + 0.090, cal_y - 0.020, cal_z + 0.171),
        c_pt(cal_x - 0.090, cal_y - 0.020, cal_z + 0.171),
        face_mat,
    )
    for rx in (-0.055, 0.0, 0.055):
        mb.cyl((cal_x + rx, cal_y - 0.002, cal_z + 0.178), "x", 0.012, 0.009, P["galv_steel"], segs=10)

    # 老式木架单人床（x = -0.68 .. +1.11, y = -0.44 .. +0.44, z = 0 .. 0.75m）
    bx0, bx1 = -0.68, 1.11
    by0, by1 = -0.44, 0.44
    for py in (by0, by1 - 0.055):
        mb.box(bx0, bx0 + 0.055, py, py + 0.055, 0.0, 0.75, P["wood_old"], bevel=0.004)
        mb.box(bx1 - 0.055, bx1, py, py + 0.055, 0.0, 0.50, P["wood_old"], bevel=0.004)
    mb.box(bx0 + 0.005, bx0 + 0.050, by0 + 0.04, by1 - 0.04, 0.68, 0.735, P["wood_warm"], bevel=0.004)
    mb.box(bx0 + 0.010, bx0 + 0.045, by0 + 0.04, by1 - 0.04, 0.34, 0.39, P["wood_old"])
    for sy in np.linspace(by0 + 0.12, by1 - 0.12, 6):
        mb.box(bx0 + 0.016, bx0 + 0.040, sy - 0.018, sy + 0.018, 0.39, 0.68, P["wood_warm"])
    mb.box(bx1 - 0.045, bx1 - 0.010, by0 + 0.04, by1 - 0.04, 0.30, 0.47, P["wood_warm"])
    mb.box(bx0 + 0.05, bx1 - 0.05, by0 + 0.008, by0 + 0.042, 0.22, 0.34, P["wood_old"])
    mb.box(bx0 + 0.05, bx1 - 0.05, by1 - 0.042, by1 - 0.008, 0.22, 0.34, P["wood_old"])
    mb.box(bx0 + 0.05, bx1 - 0.05, by0 + 0.04, by1 - 0.04, 0.26, 0.30, P["wood_dark"])

    # 泛黄起皱薄床褥 + 床单下垂边
    mb.box(bx0 + 0.055, bx1 - 0.055, by0 + 0.045, by1 - 0.045, 0.30, 0.41, P["mattress"], bevel=0.018)
    # 枕头
    mb.box(bx0 + 0.11, bx0 + 0.42, by0 + 0.16, by1 - 0.16, 0.41, 0.51, P["pillow"], bevel=0.032, rot=(0.0, 0.06, 0.04))
    # 折叠旧花布棉被
    qx0, qx1 = 0.26, 0.96
    mb.box(qx0, qx1, by0 + 0.11, by1 - 0.11, 0.41, 0.53, P["quilt"], bevel=0.025, rot=(0.0, 0.0, -0.04))
    mb.box(qx0 + 0.04, qx1 - 0.03, by0 + 0.13, by1 - 0.13, 0.51, 0.62, P["quilt"], bevel=0.026, rot=(0.0, 0.0, 0.03))
    mb.box(qx0 + 0.05, qx0 + 0.14, by0 + 0.14, by1 - 0.14, 0.49, 0.535, P["quilt_trim"], bevel=0.010)

    obj = mb.finish("prop_301_bed_90s")
    shift = normalize_ground_center([obj])
    # 验证床头柜中心严格在本地 -X 侧
    ns_cx = 0.5 * (ns_x0 + ns_x1) + shift.x
    assert ns_cx < -0.5, f"prop_301_bed_90s nightstand must be on local -X, got {ns_cx}"
    return [obj]


# =============================================================================
# 7. 资产 2：301 剥漆木窗框 + 雨痕冷月光玻璃 + 拖地厚布对开窗帘 (prop_301_curtain_90s)
#    约束: <=1.42m W x 1.85m H x 0.24m D
# =============================================================================
def gen_301_curtain_materials():
    w_bc, w_r, w_n = gen_peeling_wood("WinWood", 3021, (0.20, 0.22, 0.18), (0.31, 0.29, 0.23), (0.44, 0.34, 0.21), peel_amt=0.40)
    c_bc, c_r, c_n = gen_woven_fabric("CurtainCloth", 3022, (0.31, 0.23, 0.19), (0.22, 0.16, 0.13), damp_bot=True)
    r_bc, r_r, r_n = gen_rusted_metal("CurtainRail", 3023, (0.24, 0.23, 0.21), rust_amt=0.52)

    # 雨痕凝露冷月光玻璃贴图（低饱和冷青月色，克制氛围自发光，绝不刺眼霓虹）
    n = TEX
    rng = np.random.default_rng(3024)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    u, v = xx / n, yy / n
    fog = fbm(n, 6, 6, 4, rng)
    rain = fbm(n, 44, 5, 4, rng)
    streaks = np.clip((rain - 0.56) * 3.8, 0.0, 1.0)
    # 窗框边缘暗角凝露，中央微泛冷月蓝青光
    vig = np.exp(-(((u - 0.5) / 0.52) ** 2 + ((v - 0.55) / 0.58) ** 2))
    glass_bc = mix(np.array([0.04, 0.07, 0.10], np.float32), np.array([0.11, 0.22, 0.30], np.float32), vig * (0.65 + 0.35 * fog))
    glass_bc = mix(glass_bc, np.array([0.24, 0.38, 0.48], np.float32), streaks * 0.45)
    glass_emit = mix(np.array([0.03, 0.08, 0.12], np.float32), np.array([0.14, 0.30, 0.42], np.float32), vig * (0.6 + 0.4 * streaks))
    glass_r = np.clip(0.32 + 0.28 * (1.0 - vig) - streaks * 0.18, 0.10, 0.68)
    glass_n = normal_from_height(streaks * 0.5 + fog * 0.25, 1.4)

    return {
        "wood_old": pbr("M_301C_WoodOld", (0.26, 0.24, 0.20), 0.80, 0.0, w_bc, w_r, w_n, 0.90),
        "wood_warm": pbr("M_301C_WoodWarm", (0.34, 0.28, 0.21), 0.78, 0.0, w_bc, w_r, w_n, 0.82),
        "wood_dark": pbr("M_301C_WoodDark", (0.18, 0.15, 0.12), 0.82, 0.0, w_bc, w_r, w_n, 0.75),
        "curtain": pbr("M_301C_Curtain", (0.28, 0.21, 0.17), 0.94, 0.0, c_bc, c_r, c_n, 0.90),
        "quilt_trim": pbr("M_301C_Tie", (0.38, 0.22, 0.18), 0.92, 0.0),
        "curtain_rail": pbr("M_301C_Rail", (0.25, 0.20, 0.16), 0.68, 0.55, r_bc, r_r, r_n, 0.80),
        "dark_iron": pbr("M_301C_Bracket", (0.18, 0.15, 0.13), 0.72, 0.60, r_bc, r_r, r_n, 0.70),
        "brass": pbr("M_301C_Ring", (0.48, 0.36, 0.18), 0.52, 0.70),
        "moon_glass": pbr(
            "M_301C_MoonGlass",
            (0.08, 0.16, 0.22),
            0.22,
            0.05,
            make_image("T_301C_Glass_BC", glass_bc),
            make_image("T_301C_Glass_R", glass_r, data=True, half=True),
            make_image("T_301C_Glass_N", glass_n, data=True, half=True),
            0.70,
            emit_img=make_image("T_301C_Glass_EM", glass_emit, half=True),
            emit_str=0.42,
        ),
    }


def build_301_curtain(blockout=False):
    P = make_blockout_palette() if blockout else gen_301_curtain_materials()
    mb = MB([])

    wx0, wx1 = -0.58, 0.58
    wz0, wz1 = 0.52, 1.78
    wy0, wy1 = 0.03, 0.11
    fw = 0.065
    mb.box(wx0, wx0 + fw, wy0, wy1, wz0, wz1, P["wood_old"], bevel=0.003)
    mb.box(wx1 - fw, wx1, wy0, wy1, wz0, wz1, P["wood_old"], bevel=0.003)
    mb.box(wx0, wx1, wy0, wy1, wz1 - fw, wz1, P["wood_old"], bevel=0.003)
    mb.box(wx0, wx1, wy0, wy1, wz0, wz0 + fw, P["wood_old"], bevel=0.003)
    mb.box(wx0 - 0.04, wx1 + 0.04, -0.02, wy1, wz0 - 0.03, wz0 + 0.015, P["wood_warm"], bevel=0.004)
    mb.box(-0.025, 0.025, wy0 + 0.01, wy1 - 0.01, wz0 + fw, wz1 - fw, P["wood_warm"])
    mb.box(wx0 + fw, wx1 - fw, wy0 + 0.01, wy1 - 0.01, 1.44, 1.485, P["wood_warm"])
    mb.box(wx0 + fw, wx1 - fw, wy0 + 0.015, wy1 - 0.015, 0.98, 1.01, P["wood_warm"])

    # 雨痕月光玻璃（带整幅 UV 适配，雨丝竖直流挂）
    mb.box(wx0 + fw, wx1 - fw, wy0 + 0.042, wy0 + 0.062, wz0 + fw, wz1 - fw, P["moon_glass"], fit=(0.0, 1.0, 0.0, 1.0))

    # 顶部锈蚀窗帘轨与挂环
    mb.cyl((0.0, -0.055, 1.825), "x", 0.016, 1.35, P["curtain_rail"], segs=12)
    mb.sphere((-0.680, -0.055, 1.825), 0.025, P["wood_dark"], u_segs=10, v_segs=8)
    mb.sphere((0.680, -0.055, 1.825), 0.025, P["wood_dark"], u_segs=10, v_segs=8)
    for bx in (-0.56, 0.56):
        mb.box(bx - 0.015, bx + 0.015, -0.06, wy1, 1.805, 1.845, P["dark_iron"])
    for rx in list(np.linspace(-0.62, -0.22, 6)) + list(np.linspace(0.22, 0.62, 6)):
        mb.cyl((float(rx), -0.055, 1.825), "x", 0.023, 0.008, P["brass"], segs=10)

    def build_drape(x_outer, x_inner, phase_off):
        rows, cols = 12, 11
        grid = []
        for r in range(rows):
            v = r / (rows - 1)
            z = 0.010 + v * 1.795
            parting_pull = 0.085 * math.sin(v * math.pi)
            floor_pool = max(0.0, (0.14 - v) / 0.14) * 0.022
            row_pts = []
            for c in range(cols):
                u = c / (cols - 1)
                x_base = x_outer + (x_inner - x_outer) * u
                direction = 1.0 if x_outer < 0 else -1.0
                x = x_base - direction * parting_pull * (u ** 1.25)
                fold = math.sin(u * math.pi * 4.5 + phase_off) * (0.022 + 0.010 * (1.0 - v))
                y = -0.052 + fold - floor_pool
                row_pts.append((x, y, z))
            grid.append(row_pts)
        mb.thick_sheet_grid(grid, 0.016, P["curtain"], smooth=True)

    build_drape(-0.66, -0.18, 0.2)
    build_drape(0.66, 0.18, 1.1)

    for side in (-1, 1):
        xs = np.linspace(side * 0.65, side * 0.25, 7)
        tie_pts = [(float(x), -0.082 + 0.022 * ((i - 3) / 3.0) ** 2, 0.74) for i, x in enumerate(xs)]
        mb.tube_path(tie_pts, 0.011, P["quilt_trim"], segs=8)

    obj = mb.finish("prop_301_curtain_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 8. 资产 3：303 磨白塌陷三人沙发 + 木茶几 + 掉瓷搪瓷杯 + 1999 折报 (prop_303_sofa_90s)
#    约束: <=1.82m W x 0.90m H x 1.26m D
# =============================================================================
def gen_303_sofa_materials():
    sf_bc, sf_r, sf_n = gen_woven_fabric("SofaCloth", 3031, (0.34, 0.21, 0.15), (0.24, 0.14, 0.10), rub_pale=True)
    wd_bc, wd_r, wd_n = gen_peeling_wood("SofaWood", 3032, (0.24, 0.14, 0.08), (0.38, 0.24, 0.13), (0.50, 0.37, 0.22), peel_amt=0.28)
    en_bc, en_r, en_n = gen_chipped_enamel("SofaEnamel", 3033, (0.78, 0.76, 0.69), chip_amt=0.14)

    # 1999年泛黄折报 512px 贴图（清晰报头、1999 年份、分栏新闻黑块、折叠痕与茶渍圈）
    n = TEX
    rng = np.random.default_rng(3034)
    p1 = fbm(n, 8, 8, 4, rng)
    news = mix(np.array([0.78, 0.72, 0.56], np.float32), np.array([0.68, 0.61, 0.45], np.float32), p1)
    # 红色报头与双横线
    fill_rect_top(news, 20, 24, n - 20, 96, [0.58, 0.15, 0.13])
    draw_text_5x7(news, "1999 DAILY NEWS", 38, 42, 4.8, [0.95, 0.91, 0.82], spacing=0.9)
    fill_rect_top(news, 20, 108, n - 20, 118, [0.14, 0.13, 0.12])
    # 主标题大黑块与副标题
    fill_rect_top(news, 24, 132, 340, 174, [0.15, 0.14, 0.13])
    fill_rect_top(news, 24, 188, 290, 204, [0.22, 0.21, 0.19])
    # 右上灰白新闻配图框
    fill_rect_top(news, 356, 132, n - 24, 296, [0.36, 0.34, 0.30])
    fill_rect_top(news, 366, 142, n - 34, 286, [0.52, 0.49, 0.43])
    # 多栏密排正文横纹
    for col_x0, col_x1 in [(24, 176), (192, 342), (356, n - 24)]:
        y_start = 224 if col_x0 < 350 else 314
        for ly in range(y_start, n - 26, 18):
            w_end = col_x1 - (14 if (ly // 18) % 3 == 0 else 0)
            fill_rect_top(news, col_x0, ly, w_end, ly + 7, [0.22, 0.21, 0.19], alpha=0.78)
    # 中心折痕阴影与圆茶杯渍
    fill_rect_top(news, 0, n // 2 - 4, n, n // 2 + 4, [0.32, 0.26, 0.18], alpha=0.45)
    draw_circle_top(news, 120, 390, 56, [0.42, 0.28, 0.14], filled=False, thickness=8.0, alpha=0.45)
    news_img = make_image("T_303_News_BC", news)

    return {
        "sofa_fabric": pbr("M_303_SofaBody", (0.30, 0.19, 0.14), 0.94, 0.0, sf_bc, sf_r, sf_n, 0.92),
        "sofa_cushion": pbr("M_303_SofaCush", (0.38, 0.24, 0.18), 0.92, 0.0, sf_bc, sf_r, sf_n, 0.98),
        "wood_old": pbr("M_303_WoodOld", (0.28, 0.17, 0.10), 0.76, 0.0, wd_bc, wd_r, wd_n, 0.85),
        "wood_warm": pbr("M_303_WoodWarm", (0.38, 0.24, 0.13), 0.72, 0.0, wd_bc, wd_r, wd_n, 0.82),
        "wood_dark": pbr("M_303_WoodDark", (0.18, 0.11, 0.06), 0.80, 0.0, wd_bc, wd_r, wd_n, 0.75),
        "lace": pbr("M_303_Lace", (0.76, 0.71, 0.59), 0.92, 0.0),
        "enamel_white": pbr("M_303_Enamel", (0.78, 0.75, 0.68), 0.36, 0.05, en_bc, en_r, en_n, 0.75),
        "enamel_red": pbr("M_303_EnamelRed", (0.58, 0.14, 0.12), 0.40, 0.05),
        "paper": pbr("M_303_NewsEdge", (0.72, 0.66, 0.51), 0.92, 0.0),
        "news_face": pbr("M_303_NewsFace", (0.76, 0.70, 0.55), 0.90, 0.0, news_img),
    }


def build_303_sofa(blockout=False):
    P = make_blockout_palette() if blockout else gen_303_sofa_materials()
    mb = MB([])

    sy0, sy1 = -0.14, 0.625
    for lx in (-0.82, 0.82):
        for ly in (sy0 + 0.07, sy1 - 0.08):
            mb.cyl((lx, ly, 0.055), "z", 0.024, 0.11, P["wood_dark"], segs=10, r2=0.034)
    mb.box(-0.88, 0.88, sy0 + 0.02, sy1 - 0.02, 0.11, 0.25, P["sofa_fabric"], bevel=0.008)
    mb.box(-0.885, 0.885, sy0 + 0.01, sy0 + 0.04, 0.11, 0.145, P["wood_old"])

    for side in (-1, 1):
        ax0 = -0.90 if side < 0 else 0.72
        ax1 = -0.72 if side < 0 else 0.90
        mb.box(ax0, ax1, sy0 + 0.01, sy1 - 0.03, 0.11, 0.56, P["sofa_fabric"], bevel=0.022)
        mb.box(ax0 + 0.015, ax1 - 0.015, sy0 + 0.02, sy1 - 0.04, 0.555, 0.59, P["wood_warm"], bevel=0.006)

    # 三联坐垫（中座明显下塌）
    mb.box(-0.715, -0.245, sy0, sy1 - 0.16, 0.25, 0.415, P["sofa_cushion"], bevel=0.026, fit=(0, 1, 0, 1))
    mb.box(-0.240, 0.240, sy0 + 0.015, sy1 - 0.16, 0.235, 0.375, P["sofa_cushion"], bevel=0.026, rot=(0.05, 0.0, 0.0), fit=(0, 1, 0, 1))
    mb.box(0.245, 0.715, sy0, sy1 - 0.16, 0.25, 0.412, P["sofa_cushion"], bevel=0.026, fit=(0, 1, 0, 1))

    mb.box(-0.88, 0.88, sy1 - 0.16, sy1, 0.25, 0.84, P["sofa_fabric"], bevel=0.018)
    mb.box(-0.71, -0.245, sy1 - 0.26, sy1 - 0.07, 0.41, 0.88, P["sofa_cushion"], bevel=0.030, rot=(-0.14, 0.0, 0.0), fit=(0, 1, 0, 1))
    mb.box(-0.235, 0.235, sy1 - 0.25, sy1 - 0.07, 0.38, 0.845, P["sofa_cushion"], bevel=0.030, rot=(-0.18, 0.0, 0.0), fit=(0, 1, 0, 1))
    mb.box(0.245, 0.71, sy1 - 0.26, sy1 - 0.07, 0.41, 0.875, P["sofa_cushion"], bevel=0.030, rot=(-0.13, 0.0, 0.0), fit=(0, 1, 0, 1))
    mb.box(-0.18, 0.18, sy1 - 0.22, sy1 - 0.05, 0.68, 0.855, P["lace"], bevel=0.008, rot=(-0.18, 0.0, 0.0))

    # 低矮旧木茶几
    tx0, tx1 = -0.46, 0.46
    ty0, ty1 = -0.625, -0.225
    for lx in (tx0 + 0.05, tx1 - 0.05):
        for ly in (ty0 + 0.045, ty1 - 0.045):
            mb.box(lx - 0.02, lx + 0.02, ly - 0.02, ly + 0.02, 0.0, 0.385, P["wood_dark"])
    mb.box(tx0 + 0.04, tx1 - 0.04, ty0 + 0.04, ty1 - 0.04, 0.14, 0.162, P["wood_old"])
    mb.box(tx0, tx1, ty0, ty1, 0.38, 0.41, P["wood_warm"], bevel=0.006)

    # 掉瓷白底红边搪瓷缸
    mx, my, mz = 0.22, -0.40, 0.41
    mb.lathe(
        (mx, my, mz),
        [(0.042, 0.0), (0.044, 0.008), (0.044, 0.088), (0.047, 0.094), (0.041, 0.094), (0.039, 0.012)],
        P["enamel_white"],
        segs=16,
    )
    mb.cyl((mx, my, mz + 0.092), "z", 0.0475, 0.008, P["enamel_red"], segs=16, cap_ends=False)
    mb.tube_path(
        [(mx + 0.043, my, mz + 0.075), (mx + 0.072, my, mz + 0.068), (mx + 0.072, my, mz + 0.026), (mx + 0.043, my, mz + 0.020)],
        0.006,
        P["enamel_white"],
        segs=8,
    )

    # 对折泛黄 1999 旧报纸（顶部贴附独立 UV 版面面）
    mb.box(-0.34, -0.04, -0.53, -0.31, 0.41, 0.418, P["paper"], rot=(0.0, 0.0, 0.18))
    mb.box(-0.31, -0.05, -0.52, -0.32, 0.418, 0.425, P["paper"], rot=(0.0, 0.0, 0.08))
    R_np = Euler((0.0, 0.0, 0.08), "XYZ").to_matrix()
    np_c = Vector((-0.18, -0.42, 0.4265))

    def n_pt(dx, dy):
        return np_c + R_np @ Vector((dx, dy, 0.0))

    mb.decal_quad(
        n_pt(-0.125, -0.096),
        n_pt(0.125, -0.096),
        n_pt(0.125, 0.096),
        n_pt(-0.125, 0.096),
        P["ink"] if blockout else P["news_face"],
    )

    obj = mb.finish("prop_303_sofa_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 9. 资产 4：303 锈蚀九十年代三叶吊扇 (prop_303_fan_90s)
#    约束: heightY <= 0.68m, ~1.20m 直径，断拉绳底端 minY=0
# =============================================================================
def gen_303_fan_materials():
    fg_bc, fg_r, fg_n = gen_rusted_metal("FanGreen", 3041, (0.42, 0.52, 0.48), rust_col=(0.40, 0.17, 0.08), rust_amt=0.46)
    fm_bc, fm_r, fm_n = gen_rusted_metal("FanIron", 3042, (0.28, 0.30, 0.30), rust_col=(0.36, 0.15, 0.07), rust_amt=0.58)
    return {
        "fan_green": pbr("M_303F_Blade", (0.42, 0.50, 0.47), 0.58, 0.42, fg_bc, fg_r, fg_n, 0.90),
        "fan_metal": pbr("M_303F_Steel", (0.30, 0.28, 0.26), 0.62, 0.65, fm_bc, fm_r, fm_n, 0.85),
        "dark_iron": pbr("M_303F_Rivet", (0.16, 0.14, 0.13), 0.72, 0.70),
        "cord": pbr("M_303F_Cord", (0.64, 0.56, 0.42), 0.94, 0.0),
        "wood_warm": pbr("M_303F_Acorn", (0.38, 0.25, 0.14), 0.82, 0.0),
    }


def build_303_fan(blockout=False):
    P = make_blockout_palette() if blockout else gen_303_fan_materials()
    mb = MB([])

    # 顶罩（顶面 z = 0.68m）
    mb.lathe(
        (0.0, 0.0, 0.60),
        [(0.026, 0.0), (0.045, 0.025), (0.072, 0.062), (0.076, 0.080)],
        P["fan_green"],
        segs=18,
    )
    mb.cyl((0.0, 0.0, 0.49), "z", 0.015, 0.26, P["fan_metal"], segs=12)
    mb.lathe(
        (0.0, 0.0, 0.34),
        [(0.056, 0.0), (0.042, 0.025), (0.022, 0.050)],
        P["fan_green"],
        segs=16,
    )
    mb.lathe(
        (0.0, 0.0, 0.265),
        [(0.095, 0.0), (0.125, 0.016), (0.128, 0.058), (0.110, 0.078), (0.055, 0.082)],
        P["fan_green"],
        segs=24,
    )
    mb.cyl((0.0, 0.0, 0.252), "z", 0.052, 0.028, P["fan_metal"], segs=16)

    for i in range(3):
        ang = math.radians(22.0 + i * 120.0)
        ca, sa = math.cos(ang), math.sin(ang)
        mb.box(
            0.10, 0.23, -0.022, 0.022, 0.296, 0.312,
            P["fan_metal"],
            rot=(0.0, 0.0, ang),
            pivot=(0.0, 0.0, 0.304),
        )
        mb.box(
            0.20, 0.665, -0.070, 0.070, 0.299, 0.309,
            P["fan_green"],
            bevel=0.003,
            rot=(0.12, 0.0, ang),
            pivot=(0.0, 0.0, 0.304),
        )
        for rr in (0.225, 0.255):
            mb.cyl((rr * ca, rr * sa, 0.312), "z", 0.007, 0.008, P["dark_iron"], segs=8)

    # 断掉垂悬拉绳与末端小木坠（z=0.00m）
    mb.tube_path(
        [
            (0.012, -0.015, 0.240),
            (0.018, -0.022, 0.175),
            (0.006, -0.018, 0.105),
            (0.014, -0.010, 0.035),
            (0.010, -0.012, 0.012),
        ],
        0.0045,
        P["cord"],
        segs=8,
    )
    mb.cyl((0.010, -0.012, 0.011), "z", 0.011, 0.022, P["wood_warm"], segs=10, r2=0.007)

    obj = mb.finish("prop_303_fan_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 10. 资产 5：3F 高压灰绿铁皮电柜 (prop_elec_cabinet_90s)
#     约束: <=1.22m W x 1.92m H x 0.52m D，含清晰 "高压危险 / 安全用电" 牌与绝缘手套
# =============================================================================
def gen_elec_cabinet_materials():
    eg_bc, eg_r, eg_n = gen_rusted_metal("ElecCab", 3051, (0.24, 0.34, 0.30), rust_col=(0.38, 0.16, 0.08), rust_amt=0.38)
    ed_bc, ed_r, ed_n = gen_rusted_metal("ElecDark", 3052, (0.14, 0.16, 0.16), rust_col=(0.34, 0.14, 0.07), rust_amt=0.52)

    # 1) 高对比黄红黑 "高压危险 / 安全用电" 搪瓷警示牌（512px）
    n = TEX
    rng = np.random.default_rng(3053)
    w_n = fbm(n, 8, 8, 4, rng)
    sign = mix(np.array([0.86, 0.66, 0.10], np.float32), np.array([0.74, 0.54, 0.08], np.float32), w_n)
    # 黑色外框
    blk = [0.10, 0.10, 0.10]
    red = [0.76, 0.10, 0.09]
    fill_rect_top(sign, 14, 14, n - 14, 30, blk)
    fill_rect_top(sign, 14, n - 30, n - 14, n - 14, blk)
    fill_rect_top(sign, 14, 14, 30, n - 14, blk)
    fill_rect_top(sign, n - 30, 14, n - 14, n - 14, blk)

    # 上方大字：高压危险（红字）
    for idx, ch in enumerate("高压危险"):
        draw_strokes_glyph(sign, HANZI_STROKES[ch], 44 + idx * 108, 46, 94, red, thickness=10.0)

    # 中部黑色警告三角形 + 红色闪电折线
    tri_top = (256, 158)
    tri_bl = (146, 344)
    tri_br = (366, 344)
    draw_line_top(sign, tri_top[0], tri_top[1], tri_bl[0], tri_bl[1], blk, thickness=14.0)
    draw_line_top(sign, tri_bl[0], tri_bl[1], tri_br[0], tri_br[1], blk, thickness=14.0)
    draw_line_top(sign, tri_br[0], tri_br[1], tri_top[0], tri_top[1], blk, thickness=14.0)
    # 粗红闪电
    draw_line_top(sign, 268, 198, 224, 268, red, thickness=15.0)
    draw_line_top(sign, 224, 268, 282, 268, red, thickness=13.0)
    draw_line_top(sign, 282, 268, 236, 330, red, thickness=15.0)

    # 下方黑底黄字横条：安全用电
    fill_rect_top(sign, 36, 370, n - 36, 468, blk)
    for idx, ch in enumerate("安全用电"):
        draw_strokes_glyph(sign, HANZI_STROKES[ch], 56 + idx * 102, 382, 76, [0.92, 0.76, 0.16], thickness=8.0)

    # 四角锈蚀螺丝孔与局部刮擦
    for cx, cy in [(38, 38), (n - 38, 38), (38, n - 38), (n - 38, n - 38)]:
        draw_circle_top(sign, cx, cy, 12, [0.34, 0.15, 0.08], filled=True)
    sign = mix(sign, np.array([0.36, 0.17, 0.09], np.float32), np.clip((w_n - 0.72) * 3.0, 0.0, 0.65))
    sign_img = make_image("T_Elec_Warning_BC", sign)

    # 2) 指针电压/电流表盘（256px）
    gn = 256
    dial = np.full((gn, gn, 3), np.array([0.78, 0.75, 0.66], np.float32), np.float32)
    draw_circle_top(dial, 128, 128, 118, [0.14, 0.14, 0.14], filled=False, thickness=12.0)
    for k in range(11):
        a = math.radians(-145 + k * 11)
        x0, y0 = 128 + 86 * math.cos(a), 128 + 86 * math.sin(a)
        x1, y1 = 128 + 104 * math.cos(a), 128 + 104 * math.sin(a)
        col = [0.76, 0.12, 0.10] if k >= 8 else [0.14, 0.14, 0.14]
        draw_line_top(dial, x0, y0, x1, y1, col, thickness=4.0)
    # 红色指针 + 中心轴帽 + "380V"
    draw_line_top(dial, 128, 152, 184, 78, [0.74, 0.12, 0.10], thickness=6.0)
    draw_circle_top(dial, 128, 152, 14, [0.16, 0.16, 0.16], filled=True)
    draw_text_5x7(dial, "380V", 86, 178, 3.6, [0.18, 0.18, 0.18], spacing=1)
    dial_img = make_image("T_Elec_Dial_BC", dial)

    # 3) 橘黄绝缘橡胶手套纹理（粉感哑光 + 污渍）
    rng_g = np.random.default_rng(3055)
    gn1 = fbm(256, 8, 8, 4, rng_g)
    glove_bc = mix(np.array([0.76, 0.36, 0.08], np.float32), np.array([0.56, 0.24, 0.06], np.float32), gn1)
    glove_bc = mix(glove_bc, np.array([0.16, 0.14, 0.12], np.float32), np.clip((gn1 - 0.62) * 2.2, 0.0, 0.45))

    return {
        "elec_green": pbr("M_Elec_Green", (0.24, 0.34, 0.30), 0.64, 0.42, eg_bc, eg_r, eg_n, 0.90),
        "elec_dark": pbr("M_Elec_Dark", (0.14, 0.16, 0.16), 0.68, 0.58, ed_bc, ed_r, ed_n, 0.85),
        "galv_steel": pbr("M_Elec_Steel", (0.48, 0.50, 0.52), 0.46, 0.72),
        "brass": pbr("M_Elec_Brass", (0.58, 0.44, 0.18), 0.44, 0.76),
        "warning_face": pbr("M_Elec_WarnFace", (0.82, 0.62, 0.10), 0.52, 0.10, sign_img),
        "dial_face": pbr("M_Elec_DialFace", (0.78, 0.75, 0.66), 0.35, 0.0, dial_img),
        "calendar_red": pbr("M_Elec_BakeliteRed", (0.62, 0.12, 0.10), 0.45, 0.05),
        "dark_iron": pbr("M_Elec_Hook", (0.18, 0.16, 0.15), 0.68, 0.65),
        "rubber_glove": pbr("M_Elec_Glove", (0.72, 0.34, 0.08), 0.66, 0.0, make_image("T_Elec_Glove_BC", glove_bc)),
    }


def build_elec_cabinet(blockout=False):
    P = make_blockout_palette() if blockout else gen_elec_cabinet_materials()
    mb = MB([])

    cx0, cx1 = -0.55, 0.52
    cy0, cy1 = -0.17, 0.20
    mb.box(cx0 + 0.01, cx1 - 0.01, cy0 + 0.01, cy1 - 0.01, 0.0, 0.10, P["elec_dark"])
    mb.box(cx0, cx1, cy0, cy1, 0.10, 1.855, P["elec_green"], bevel=0.005)
    mb.box(cx0 - 0.018, cx1 + 0.018, cy0 - 0.032, cy1 + 0.015, 1.855, 1.90, P["elec_dark"], bevel=0.004)
    mb.cyl((-0.26, 0.05, 1.88), "z", 0.028, 0.04, P["galv_steel"], segs=12)
    mb.cyl((0.24, 0.05, 1.88), "z", 0.028, 0.04, P["galv_steel"], segs=12)

    mid_x = (cx0 + cx1) * 0.5
    mb.box(cx0 + 0.02, mid_x - 0.006, cy0 - 0.024, cy0 + 0.002, 0.14, 1.82, P["elec_green"], bevel=0.004)
    mb.box(mid_x + 0.006, cx1 - 0.02, cy0 - 0.024, cy0 + 0.002, 0.14, 1.82, P["elec_green"], bevel=0.004)

    for hz in (0.36, 0.98, 1.60):
        mb.cyl((cx0 + 0.015, cy0 - 0.016, hz), "z", 0.013, 0.075, P["elec_dark"], segs=10)
        mb.cyl((cx1 - 0.015, cy0 - 0.016, hz), "z", 0.013, 0.075, P["elec_dark"], segs=10)

    for door_xc in (cx0 + 0.26, cx1 - 0.26):
        for base_z in (0.28, 1.56):
            for k in range(5):
                lz = base_z + k * 0.036
                mb.box(door_xc - 0.14, door_xc + 0.14, cy0 - 0.034, cy0 - 0.022, lz, lz + 0.016, P["elec_dark"])

    # 中缝挂锁搭扣 + 铜挂锁
    mb.box(mid_x - 0.065, mid_x + 0.065, cy0 - 0.042, cy0 - 0.022, 0.98, 1.03, P["galv_steel"])
    mb.box(mid_x - 0.024, mid_x + 0.024, cy0 - 0.056, cy0 - 0.030, 0.90, 0.965, P["brass"], bevel=0.003)
    mb.tube_path(
        [(mid_x - 0.013, cy0 - 0.043, 0.965), (mid_x - 0.013, cy0 - 0.043, 0.995), (mid_x + 0.013, cy0 - 0.043, 0.995), (mid_x + 0.013, cy0 - 0.043, 0.965)],
        0.0045,
        P["galv_steel"],
        segs=8,
    )

    # 高压危险 / 安全用电 警示牌底板 + 精确正面 UV 贴花面
    wx = cx1 - 0.26
    mb.box(wx - 0.125, wx + 0.125, cy0 - 0.032, cy0 - 0.022, 1.23, 1.49, P["elec_dark"])
    mb.decal_quad(
        (wx - 0.122, cy0 - 0.034, 1.233),
        (wx + 0.122, cy0 - 0.034, 1.233),
        (wx + 0.122, cy0 - 0.034, 1.487),
        (wx - 0.122, cy0 - 0.034, 1.487),
        P["warning_yellow"] if blockout else P["warning_face"],
    )

    # 左门上方圆形模拟仪表盘（带精确表盘刻度贴图）
    for gx in (cx0 + 0.18, cx0 + 0.35):
        mb.cyl((gx, cy0 - 0.028, 1.36), "y", 0.058, 0.018, P["elec_dark"], segs=16)
        mb.disc_uv((gx, cy0 - 0.039, 1.36), 0.049, P["paper"] if blockout else P["dial_face"], segs=16, axis="-y")

    # 外置重型闸刀拉杆手柄
    mb.box(cx1 - 0.16, cx1 - 0.05, cy0 - 0.050, cy0 - 0.020, 0.92, 1.12, P["elec_dark"])
    mb.tube_path(
        [
            (cx1 - 0.105, cy0 - 0.042, 1.02),
            (cx1 - 0.105, cy0 - 0.095, 1.08),
            (cx1 - 0.105, cy0 - 0.112, 1.17),
        ],
        0.012,
        P["galv_steel"],
        segs=10,
    )
    mb.cyl((cx1 - 0.105, cy0 - 0.112, 1.20), "z", 0.018, 0.080, P["calendar_red"], segs=12)

    # 右侧挂钩与一对橘黄橡胶绝缘手套
    mb.box(cx1, cx1 + 0.085, -0.02, 0.02, 1.44, 1.465, P["dark_iron"])
    mb.cyl((cx1 + 0.085, 0.0, 1.475), "z", 0.010, 0.045, P["dark_iron"], segs=8)
    for gi, gy in enumerate((-0.052, 0.052)):
        gx = cx1 + 0.072 + gi * 0.014
        mb.box(gx - 0.022, gx + 0.024, gy - 0.048, gy + 0.048, 1.24, 1.45, P["rubber_glove"], bevel=0.008)
        mb.box(gx - 0.016, gx + 0.018, gy - 0.044, gy + 0.042, 1.13, 1.25, P["rubber_glove"], bevel=0.006)
        mb.box(gx - 0.016, gx + 0.016, gy - 0.080, gy - 0.038, 1.18, 1.25, P["rubber_glove"], bevel=0.005, rot=(0.45, 0.0, 0.0))

    obj = mb.finish("prop_elec_cabinet_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 11. 资产 6：3F 散煤堆 + 煤灰底裙 + 锈煤锹 + 裂口编织袋 + 12孔蜂窝煤垛
#     (prop_coal_heap_90s) 约束: <=1.60m W x 0.95m H x 1.00m D
# =============================================================================
def gen_coal_heap_materials():
    n = TEX
    rng = np.random.default_rng(3061)
    # 1) 散煤堆与煤块纹理（刻意抬升至可读灰黑 0.075-0.18 + 煤灰裂隙 + 微镜面煤晶反射，杜绝死黑一团）
    c1 = fbm(n, 10, 10, 5, rng)
    c2 = fbm(n, 32, 32, 4, rng)
    coal_bc = mix(np.array([0.075, 0.078, 0.082], np.float32), np.array([0.165, 0.168, 0.175], np.float32), c1 * 0.6 + c2 * 0.4)
    # 灰白炉灰粉末点缀于缝隙
    coal_bc = mix(coal_bc, np.array([0.26, 0.25, 0.23], np.float32), np.clip((c1 - 0.70) * 2.5, 0.0, 0.45))
    coal_r = np.clip(0.54 + 0.36 * c2, 0.42, 0.92)
    coal_n = normal_from_height(c1 * 0.5 + c2 * 0.5, 2.8)

    # 2) 12孔蜂窝煤顶面贴图（经典 3 内孔 + 9 外孔 = 12 孔蜂窝煤！）
    bn = 256
    yy, xx = np.mgrid[0:bn, 0:bn].astype(np.float32)
    b_noise = fbm(bn, 18, 18, 4, rng)
    b_bc = mix(np.array([0.13, 0.13, 0.135], np.float32), np.array([0.23, 0.225, 0.215], np.float32), b_noise)
    b_h = 0.78 + 0.15 * b_noise
    # 3 个内孔（半径 0.26）+ 9 个外孔（半径 0.64）
    holes = []
    for k in range(3):
        a = k * 2.0 * math.pi / 3.0 + 0.3
        holes.append((bn * (0.5 + 0.24 * math.cos(a)), bn * (0.5 + 0.24 * math.sin(a))))
    for k in range(9):
        a = k * 2.0 * math.pi / 9.0
        holes.append((bn * (0.5 + 0.62 * math.cos(a)), bn * (0.5 + 0.62 * math.sin(a))))
    for hx, hy in holes:
        d = np.hypot(xx - hx, (bn - 1 - yy) - hy)
        m_hole = d <= 14.5
        m_rim = (d > 14.5) & (d <= 19.0)
        b_bc[m_hole] = np.array([0.025, 0.025, 0.028], np.float32)
        b_bc[m_rim] *= 0.68
        b_h[m_hole] = 0.05
    b_top_bc = make_image("T_Coal_BriqTop_BC", b_bc)
    b_top_n = make_image("T_Coal_BriqTop_N", normal_from_height(b_h, 3.0), data=True)

    # 3) 聚丙烯蛇皮编织袋纹理（清晰十字编织格 + 90 年代蓝红印刷条 + 煤灰污渍）
    s_bc, s_r, s_n = gen_woven_fabric("CoalSack", 3063, (0.58, 0.50, 0.37), (0.46, 0.39, 0.28), stain_col=(0.12, 0.12, 0.11))
    sh_bc, sh_r, sh_n = gen_rusted_metal("CoalShovel", 3064, (0.34, 0.18, 0.10), rust_amt=0.72)
    wd_bc, wd_r, wd_n = gen_peeling_wood("ShovelWood", 3065, (0.34, 0.27, 0.19), (0.46, 0.38, 0.28), (0.52, 0.44, 0.32), peel_amt=0.22, damp_bot=False)

    coal_bc_i = make_image("T_Coal_BC", coal_bc)
    coal_r_i = make_image("T_Coal_R", coal_r, data=True, half=True)
    coal_n_i = make_image("T_Coal_N", coal_n, data=True, half=True)

    return {
        "coal": pbr("M_Coal_Mound", (0.12, 0.12, 0.13), 0.78, 0.08, coal_bc_i, coal_r_i, coal_n_i, 1.05),
        "coal_chunk": pbr("M_Coal_Chunk", (0.14, 0.14, 0.15), 0.66, 0.14, coal_bc_i, coal_r_i, coal_n_i, 0.95),
        "coal_dust": pbr("M_Coal_Dust", (0.10, 0.10, 0.10), 0.96, 0.0, coal_bc_i),
        "briquette": pbr("M_Coal_BriqSide", (0.18, 0.175, 0.17), 0.92, 0.0, coal_bc_i, coal_r_i, coal_n_i, 0.70),
        "briquette_top": pbr("M_Coal_BriqTop", (0.18, 0.18, 0.18), 0.92, 0.0, b_top_bc, None, b_top_n, 1.0),
        "sack": pbr("M_Coal_Sack", (0.52, 0.45, 0.34), 0.92, 0.0, s_bc, s_r, s_n, 0.95),
        "rust_iron": pbr("M_Coal_Shovel", (0.32, 0.16, 0.09), 0.78, 0.50, sh_bc, sh_r, sh_n, 0.95),
        "wood_weathered": pbr("M_Coal_Shaft", (0.40, 0.33, 0.24), 0.86, 0.0, wd_bc, wd_r, wd_n, 0.75),
    }


def build_coal_heap(blockout=False):
    P = make_blockout_palette() if blockout else gen_coal_heap_materials()
    mb = MB([])
    rng = np.random.default_rng(30499)

    # 0) 贴地煤灰底裙（flush at y=0, 避免煤堆边缘生硬悬浮）
    mb.cyl((-0.02, -0.02, 0.004), "z", 0.74, 0.008, P["coal_dust"], segs=18, r2=0.68)
    # 将底裙压成略椭圆以匹配 1.50 x 0.95m 占地
    for v in mb.bm.verts:
        v.co.y *= 0.62

    # 1) 不规则尖棱主煤堆
    mound_specs = [
        ((-0.14, 0.04, 0.15), 0.39, (1.32, 0.96, 0.72), (0.05, -0.06, 0.25)),
        ((-0.34, 0.10, 0.12), 0.28, (1.12, 0.88, 0.65), (0.1, 0.08, -0.4)),
        ((0.08, -0.02, 0.11), 0.30, (1.08, 0.90, 0.60), (-0.08, 0.04, 0.7)),
        ((-0.12, 0.07, 0.27), 0.21, (1.18, 0.90, 0.85), (0.12, -0.10, 0.15)),
    ]
    for ctr, rad, scl, rot in mound_specs:
        mb.icosphere(ctr, rad, P["coal"], subdiv=2, scale=scl, rot=rot, jitter=0.22, rng=rng)
    for v in mb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0

    # 表面与坡脚散落 24 块尖棱煤块
    for _ in range(24):
        ang = float(rng.uniform(0.0, 2.0 * math.pi))
        dist = float(rng.uniform(0.14, 0.50))
        cx = -0.14 + math.cos(ang) * dist * 1.10
        cy = 0.02 + math.sin(ang) * dist * 0.72
        cz = max(0.04, 0.34 * max(0.0, 1.0 - dist / 0.54))
        rad = float(rng.uniform(0.052, 0.105))
        mb.icosphere(
            (cx, cy, cz),
            rad,
            P["coal_chunk"],
            subdiv=1,
            scale=(float(rng.uniform(0.75, 1.35)), float(rng.uniform(0.75, 1.35)), float(rng.uniform(0.65, 1.1))),
            rot=(float(rng.uniform(0, 3)), float(rng.uniform(0, 3)), float(rng.uniform(0, 3))),
            jitter=0.26,
            rng=rng,
        )

    # 2) 裂口倾倒聚丙烯编织袋（洒出碎煤与倒伏蜂窝煤）
    sx, sy = -0.56, -0.12
    mb.sphere((sx, sy, 0.15), 0.20, P["sack"], u_segs=12, v_segs=8, scale=(1.05, 1.25, 0.78), smooth=False, jitter=0.10, rng=rng)
    mb.cyl((sx + 0.05, sy - 0.21, 0.11), "y", 0.110, 0.085, P["sack"], segs=12, r2=0.130, cap_ends=False, rot_euler=(0.25, 0.0, -0.25))
    # 倾洒出的 1 块斜倒蜂窝煤 + 碎煤块
    mb.cyl((sx + 0.12, sy - 0.30, 0.068), "x", 0.065, 0.092, P["briquette"], segs=14, rot_euler=(0.0, 0.15, 0.55))
    for px, py, pz, pr in [
        (sx + 0.05, sy - 0.26, 0.045, 0.058),
        (sx - 0.02, sy - 0.30, 0.038, 0.048),
        (sx + 0.07, sy - 0.35, 0.032, 0.042),
    ]:
        mb.icosphere((px, py, pz), pr, P["coal_chunk"], subdiv=1, jitter=0.22, rng=rng)

    # 3) 斜靠生锈方头煤锹（刚性局部坐标，严丝合缝）
    sh_pivot = Vector((0.20, -0.34, 0.05))
    sh_rot = (-0.52, -0.36, -0.18)
    R_sh = Euler(sh_rot, "XYZ").to_matrix()

    def sh_pt(lx, ly, lz):
        return sh_pivot + R_sh @ Vector((lx, ly, lz))

    mb.box(sh_pivot.x - 0.13, sh_pivot.x + 0.13, sh_pivot.y - 0.012, sh_pivot.y + 0.012, sh_pivot.z, sh_pivot.z + 0.28, P["rust_iron"], rot=sh_rot, pivot=sh_pivot)
    mb.box(sh_pivot.x - 0.13, sh_pivot.x - 0.112, sh_pivot.y - 0.052, sh_pivot.y + 0.012, sh_pivot.z + 0.02, sh_pivot.z + 0.28, P["rust_iron"], rot=sh_rot, pivot=sh_pivot)
    mb.box(sh_pivot.x + 0.112, sh_pivot.x + 0.13, sh_pivot.y - 0.052, sh_pivot.y + 0.012, sh_pivot.z + 0.02, sh_pivot.z + 0.28, P["rust_iron"], rot=sh_rot, pivot=sh_pivot)
    mb.box(sh_pivot.x - 0.13, sh_pivot.x + 0.13, sh_pivot.y - 0.046, sh_pivot.y + 0.012, sh_pivot.z + 0.26, sh_pivot.z + 0.285, P["rust_iron"], rot=sh_rot, pivot=sh_pivot)
    mb.tube_path([sh_pt(0.0, -0.012, 0.25), sh_pt(0.0, -0.012, 0.39)], 0.022, P["rust_iron"], segs=10)
    mb.tube_path([sh_pt(0.0, -0.012, 0.36), sh_pt(0.0, -0.012, 0.96)], 0.017, P["wood_weathered"], segs=10)
    mb.tube_path(
        [
            sh_pt(0.0, -0.012, 0.95),
            sh_pt(-0.055, -0.012, 0.99),
            sh_pt(-0.055, -0.012, 1.055),
            sh_pt(0.055, -0.012, 1.055),
            sh_pt(0.055, -0.012, 0.99),
            sh_pt(0.0, -0.012, 0.95),
        ],
        0.011,
        P["rust_iron"],
        segs=8,
    )

    # 4) 12 孔蜂窝煤垛（右侧整齐码放，顶层盖上精确 12 孔蜂窝煤 UV 圆片）
    for ix in range(2):
        for iy in range(3):
            layers = 3 if (ix == 0 or iy < 2) else 2
            for iz in range(layers):
                bx = 0.50 + ix * 0.155
                by = -0.22 + iy * 0.155
                bz = 0.05 + iz * 0.102
                mb.cyl((bx, by, bz), "z", 0.068, 0.098, P["briquette"], segs=14)
                if iz == layers - 1:
                    mb.disc_uv((bx, by, bz + 0.051), 0.067, P["briquette_top"], segs=14, axis="z")

    for v in mb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0

    obj = mb.finish("prop_coal_heap_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 12. 资产 7：3F 走廊杂物组：旧木梯 + 脸盆架 + 拖把 + 涟漪水铁桶 + 备用桶
#     (prop_floor3_clutter_90s) 约束: <=1.60m W x 1.12m H x 0.60m D
# =============================================================================
def gen_floor3_clutter_materials():
    wd_bc, wd_r, wd_n = gen_peeling_wood("ClutWood", 3071, (0.30, 0.24, 0.17), (0.44, 0.36, 0.26), (0.52, 0.44, 0.33), peel_amt=0.35)
    gv_bc, gv_r, gv_n = gen_galvanized_steel("ClutGalv", 3072, rust_rim=0.26)
    en_bc, en_r, en_n = gen_chipped_enamel("ClutBasin", 3073, (0.78, 0.76, 0.70), chip_amt=0.16)
    cl_bc, cl_r, cl_n = gen_woven_fabric("ClutRag", 3074, (0.50, 0.46, 0.38), (0.36, 0.33, 0.27), damp_bot=True)

    # 接水铁桶内深水 + 同心滴雨涟漪 512px 贴图（波纹法线 + 镜面高光环）
    n = TEX
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    u, v = xx / n, yy / n
    # 略偏心的雨滴落点形成 5 圈同心涟漪
    d = np.hypot(u - 0.46, v - 0.54)
    edge_d = np.hypot(u - 0.5, v - 0.5)
    ripples = np.sin(d * 48.0) * np.exp(-d * 4.2)
    w_bc = mix(np.array([0.04, 0.13, 0.15], np.float32), np.array([0.11, 0.26, 0.28], np.float32), np.clip(0.5 + ripples * 0.65, 0.0, 1.0))
    # 桶壁边缘暗角反射
    w_bc *= np.clip(1.15 - edge_d * 0.9, 0.45, 1.0)[..., None]
    w_r = np.clip(0.10 + 0.12 * (0.5 - ripples * 0.5), 0.05, 0.28)
    w_n = normal_from_height(ripples * 0.65, 3.6)

    # 90 年代旧红棕色塑料备用桶（磨花发雾+底部泥垢）
    rng_p = np.random.default_rng(3075)
    pn = fbm(256, 10, 10, 4, rng_p)
    pb_bc = mix(np.array([0.52, 0.19, 0.17], np.float32), np.array([0.36, 0.14, 0.12], np.float32), pn)
    pb_bc = mix(pb_bc, np.array([0.18, 0.16, 0.14], np.float32), np.clip((pn - 0.62) * 2.2, 0.0, 0.40))

    return {
        "wood_weathered": pbr("M_F3C_Ladder", (0.38, 0.31, 0.22), 0.84, 0.0, wd_bc, wd_r, wd_n, 0.90),
        "wood_old": pbr("M_F3C_Stand", (0.28, 0.19, 0.12), 0.80, 0.0, wd_bc, wd_r, wd_n, 0.85),
        "wood_warm": pbr("M_F3C_Shelf", (0.36, 0.26, 0.16), 0.78, 0.0, wd_bc, wd_r, wd_n, 0.80),
        "galv_steel": pbr("M_F3C_Bucket", (0.52, 0.55, 0.57), 0.46, 0.72, gv_bc, gv_r, gv_n, 0.82),
        "dark_iron": pbr("M_F3C_Wire", (0.20, 0.19, 0.18), 0.65, 0.70),
        "rust_iron": pbr("M_F3C_MopHead", (0.30, 0.16, 0.10), 0.78, 0.55),
        "enamel_white": pbr("M_F3C_Basin", (0.76, 0.74, 0.68), 0.36, 0.05, en_bc, en_r, en_n, 0.80),
        "enamel_red": pbr("M_F3C_BasinRim", (0.56, 0.15, 0.14), 0.42, 0.05),
        "mop_cloth": pbr("M_F3C_Cloth", (0.46, 0.43, 0.36), 0.95, 0.0, cl_bc, cl_r, cl_n, 0.85),
        "water_disc": pbr(
            "M_F3C_Water",
            (0.06, 0.18, 0.20),
            0.10,
            0.05,
            make_image("T_F3C_Water_BC", w_bc),
            make_image("T_F3C_Water_R", w_r, data=True, half=True),
            make_image("T_F3C_Water_N", w_n, data=True),
            1.15,
        ),
        "plastic_bucket": pbr("M_F3C_Plastic", (0.46, 0.18, 0.16), 0.56, 0.0, make_image("T_F3C_Plastic_BC", pb_bc)),
    }


def build_floor3_clutter(blockout=False):
    P = make_blockout_palette() if blockout else gen_floor3_clutter_materials()
    mb = MB([])

    # 1) 斜靠旧木梯
    tilt_x = -0.26
    for sx in (-0.75, -0.37):
        mb.box(sx - 0.024, sx + 0.024, -0.024, 0.024, 0.0, 1.16, P["wood_weathered"], bevel=0.003, rot=(tilt_x, 0.0, 0.0), pivot=(sx, -0.08, 0.0))
    for rz in (0.20, 0.44, 0.68, 0.92):
        ry = -0.08 + rz * math.sin(-tilt_x)
        rz_act = rz * math.cos(-tilt_x)
        mb.box(-0.74, -0.38, ry - 0.018, ry + 0.018, rz_act - 0.015, rz_act + 0.015, P["wood_old"], rot=(tilt_x, 0.0, 0.0))

    # 2) 老式木脸盆架 + 掉瓷搪瓷脸盆 + 污旧搭巾
    bx, by = 0.02, 0.02
    for ang_deg in (45, 135, 225, 315):
        ang = math.radians(ang_deg)
        p_bot = (bx + 0.19 * math.cos(ang), by + 0.19 * math.sin(ang), 0.0)
        p_top = (bx + 0.15 * math.cos(ang), by + 0.15 * math.sin(ang), 0.72)
        mb.tube_path([p_bot, p_top], 0.014, P["wood_old"], segs=8)
    ring_pts = [(bx + 0.16 * math.cos(2 * math.pi * k / 16), by + 0.16 * math.sin(2 * math.pi * k / 16), 0.72) for k in range(17)]
    mb.tube_path(ring_pts, 0.013, P["wood_old"], segs=8, cap_ends=False)
    mb.cyl((bx, by, 0.28), "z", 0.155, 0.018, P["wood_warm"], segs=14)
    mb.tube_path([(bx - 0.15, by + 0.15, 0.72), (bx - 0.15, by + 0.15, 0.96), (bx + 0.15, by + 0.15, 0.96), (bx + 0.15, by + 0.15, 0.72)], 0.010, P["galv_steel"], segs=8)
    mb.box(bx - 0.11, bx + 0.11, by + 0.13, by + 0.17, 0.75, 0.97, P["mop_cloth"], bevel=0.008)
    mb.lathe(
        (bx, by, 0.67),
        [(0.115, 0.0), (0.165, 0.045), (0.195, 0.095), (0.212, 0.105), (0.198, 0.105), (0.182, 0.088), (0.110, 0.014)],
        P["enamel_white"],
        segs=20,
    )
    mb.cyl((bx, by, 0.773), "z", 0.213, 0.010, P["enamel_red"], segs=20, cap_ends=False)

    # 3) 旧棉条拖把
    mb.tube_path([(0.30, -0.05, 0.10), (0.19, 0.14, 1.06)], 0.014, P["wood_weathered"], segs=8)
    mb.cyl((0.30, -0.05, 0.12), "z", 0.042, 0.05, P["rust_iron"], segs=10)
    for k in range(7):
        ka = k * 2.0 * math.pi / 7.0
        mb.tube_path(
            [(0.30 + 0.02 * math.cos(ka), -0.05 + 0.02 * math.sin(ka), 0.11), (0.30 + 0.085 * math.cos(ka), -0.05 + 0.085 * math.sin(ka), 0.015)],
            0.018,
            P["mop_cloth"],
            segs=6,
        )

    # 4) 镀锌接水铁桶 + 同心滴雨涟漪深水面圆片
    kx, ky = 0.48, -0.11
    mb.lathe(
        (kx, ky, 0.0),
        [(0.105, 0.0), (0.145, 0.295), (0.152, 0.302), (0.140, 0.302), (0.135, 0.285), (0.100, 0.018)],
        P["galv_steel"],
        segs=20,
    )
    mb.disc_uv((kx, ky, 0.225), 0.129, P["water_disc"], segs=22, axis="z")
    bail = [(kx + 0.150 * math.cos(a), ky + 0.150 * math.sin(a), 0.295 + 0.03 * math.sin(a)) for a in np.linspace(0.0, math.pi, 10)]
    mb.tube_path(bail, 0.005, P["dark_iron"], segs=6)

    # 5) 备用旧红塑料水桶
    px, py = 0.67, 0.08
    mb.lathe(
        (px, py, 0.0),
        [(0.100, 0.0), (0.135, 0.270), (0.142, 0.278), (0.130, 0.278), (0.125, 0.260), (0.095, 0.016)],
        P["plastic_bucket"],
        segs=18,
    )

    for v in mb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0

    obj = mb.finish("prop_floor3_clutter_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 13. 资产 8：3F 天井护栏（精确 3.200m 无缝拼段 + 0.24m 压顶抱箍 + 本地+Z 镀锌滴水槽）
#     (prop_courtyard_railing_90s) 约束: W == 3.200m, H <= 0.64m, D <= 0.36m, 滴水槽严格在 glTF +Z (Blender -Y)
# =============================================================================
def gen_courtyard_railing_materials():
    ri_bc, ri_r, ri_n = gen_rusted_metal("RailRust", 3081, (0.24, 0.26, 0.24), rust_col=(0.40, 0.16, 0.08), rust_amt=0.64)
    di_bc, di_r, di_n = gen_rusted_metal("RailCap", 3082, (0.18, 0.19, 0.19), rust_col=(0.34, 0.15, 0.08), rust_amt=0.46)
    gv_bc, gv_r, gv_n = gen_galvanized_steel("RailGutter", 3083, rust_rim=0.34)
    return {
        "rust_iron": pbr("M_Rail_Rust", (0.30, 0.16, 0.10), 0.78, 0.52, ri_bc, ri_r, ri_n, 0.95),
        "dark_iron": pbr("M_Rail_Cap", (0.19, 0.18, 0.17), 0.70, 0.58, di_bc, di_r, di_n, 0.85),
        "galv_steel": pbr("M_Rail_Gutter", (0.50, 0.53, 0.55), 0.48, 0.72, gv_bc, gv_r, gv_n, 0.85),
    }


def build_courtyard_railing(blockout=False):
    P = make_blockout_palette() if blockout else gen_courtyard_railing_materials()
    mb = MB([])

    half_w = 1.60  # 严格 3.200m 宽（3 段严丝合缝拼接 = 9.60m）
    # 1) 骑跨 0.24m 女儿墙压顶的 U 型铁抱箍底座
    mb.box(-half_w, half_w, -0.135, 0.135, 0.038, 0.060, P["dark_iron"])
    mb.box(-half_w, half_w, -0.135, -0.120, 0.00, 0.042, P["dark_iron"])
    mb.box(-half_w, half_w, 0.120, 0.135, 0.00, 0.042, P["dark_iron"])
    for ax in (-1.45, -0.725, 0.0, 0.725, 1.45):
        mb.box(ax - 0.035, ax + 0.035, -0.142, 0.142, 0.008, 0.068, P["rust_iron"])

    # 2) 主立柱与通长横档
    for px in (-1.582, -0.533, 0.533, 1.582):
        mb.box(px - 0.018, px + 0.018, -0.022, 0.022, 0.055, 0.585, P["rust_iron"])
    mb.box(-half_w, half_w, -0.018, 0.018, 0.115, 0.140, P["rust_iron"])
    mb.box(-half_w, half_w, -0.018, 0.018, 0.525, 0.550, P["rust_iron"])

    # 3) 锈蚀竖栅栏立杆（中央一根微弯，两端严格对齐）
    pickets = np.linspace(-1.46, 1.46, 21)
    for idx, x in enumerate(pickets):
        if any(abs(x - p) < 0.055 for p in (-1.582, -0.533, 0.533, 1.582)):
            continue
        if idx == 10:
            mb.tube_path([(float(x), 0.0, 0.13), (float(x) + 0.018, -0.016, 0.33), (float(x), 0.0, 0.54)], 0.0085, P["rust_iron"], segs=8)
        else:
            mb.cyl((float(x), 0.0, 0.335), "z", 0.0085, 0.415, P["rust_iron"], segs=8)

    # 4) 顶部通长扶手（高 0.620m）
    mb.box(-half_w, half_w, -0.032, 0.032, 0.580, 0.620, P["dark_iron"], bevel=0.005)

    # 5) 严格朝向天井侧的挑出镀锌滴水槽：Blender -Y -> glTF +Z!
    gutter_y_min, gutter_y_max = -0.205, -0.130
    mb.box(-half_w, half_w, gutter_y_min, gutter_y_min + 0.012, 0.025, 0.072, P["galv_steel"])
    mb.box(-half_w, half_w, gutter_y_min, gutter_y_max, 0.018, 0.030, P["galv_steel"])
    mb.box(-half_w, half_w, gutter_y_max - 0.012, gutter_y_max, 0.025, 0.078, P["galv_steel"])
    for bx in (-1.45, -0.725, 0.0, 0.725, 1.45):
        mb.box(bx - 0.012, bx + 0.012, -0.202, -0.128, 0.004, 0.024, P["rust_iron"])
        mb.box(bx - 0.012, bx + 0.012, -0.206, -0.192, 0.022, 0.076, P["rust_iron"])

    obj = mb.finish("prop_courtyard_railing_90s")
    shift = normalize_ground_center([obj])
    # 断言滴水槽在 glTF 本地 +Z 侧（即 Blender 归一化后 y < 0）
    gutter_blender_y = 0.5 * (gutter_y_min + gutter_y_max) + shift.y
    gutter_gltf_z = -gutter_blender_y
    assert gutter_gltf_z > 0.10, f"Courtyard railing gutter must be on glTF +Z, got {gutter_gltf_z}"
    return [obj]


# =============================================================================
# 14. 主执行流：依次建模、导出 GLB (<450KB)、精确校验 Y-up 包围盒并合成 4x2 验收图
# =============================================================================
def load_png_rgb(path):
    img = bpy.data.images.load(path)
    w, h = img.size[0], img.size[1]
    arr = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(arr)
    bpy.data.images.remove(img)
    return arr.reshape((h, w, 4))[..., :3]


def main():
    args = parse_cli_args()
    blockout = args["blockout"]
    brain_preview = os.environ.get(
        "FLOOR3_PREVIEW_COPY",
        os.path.join(BRAIN_DIR, "floor3_props_blockout_preview.png" if blockout else "floor3_props_pbr_preview.png"),
    )

    specs = [
        (
            "prop_301_bed_90s",
            "1 301 BED + 1999.11",
            build_301_bed,
            (2.25, 0.75, 0.90),
            dict(cam_loc=(-1.72, -2.85, 1.46), target=(0.0, 0.0, 0.38), floor_z=0.0, wall_y=0.55, key_e=280.0),
        ),
        (
            "prop_301_curtain_90s",
            "2 301 WINDOW + CURTAIN",
            build_301_curtain,
            (1.42, 1.85, 0.24),
            dict(cam_loc=(1.15, -3.35, 1.15), target=(0.0, 0.0, 0.92), floor_z=0.0, wall_y=0.14, key_e=260.0),
        ),
        (
            "prop_303_sofa_90s",
            "3 303 SOFA + TABLE",
            build_303_sofa,
            (1.82, 0.90, 1.26),
            dict(cam_loc=(1.65, -2.70, 1.48), target=(0.0, -0.05, 0.42), floor_z=0.0, wall_y=0.72, key_e=280.0),
        ),
        (
            "prop_303_fan_90s",
            "4 303 CEILING FAN",
            build_303_fan,
            (1.25, 0.68, 1.25),
            dict(cam_loc=(1.18, -1.95, 0.56), target=(0.0, 0.0, 0.34), floor_z=-0.55, ceil_z=0.68, key_e=260.0),
        ),
        (
            "prop_elec_cabinet_90s",
            "5 3F ELEC CABINET",
            build_elec_cabinet,
            (1.22, 1.92, 0.52),
            dict(cam_loc=(1.25, -2.95, 1.38), target=(0.02, 0.0, 0.94), floor_z=0.0, wall_y=0.35, key_e=300.0),
        ),
        (
            "prop_coal_heap_90s",
            "6 3F COAL HEAP",
            build_coal_heap,
            (1.60, 0.95, 1.00),
            dict(cam_loc=(1.35, -2.20, 1.30), target=(0.02, 0.0, 0.36), floor_z=0.0, wall_y=0.62, key_e=290.0),
        ),
        (
            "prop_floor3_clutter_90s",
            "7 3F CORRIDOR CLUTTER",
            build_floor3_clutter,
            (1.60, 1.12, 0.60),
            dict(cam_loc=(1.30, -2.35, 1.25), target=(0.0, 0.0, 0.48), floor_z=0.0, wall_y=0.45, key_e=270.0),
        ),
        (
            "prop_courtyard_railing_90s",
            "8 COURTYARD RAILING",
            build_courtyard_railing,
            (3.205, 0.64, 0.36),
            dict(cam_loc=(2.15, -3.10, 1.15), target=(0.0, 0.0, 0.28), floor_z=-0.38, parapet_proxy=True, key_e=310.0),
        ),
    ]

    tmp_dir = tempfile.mkdtemp(prefix="xingfuli_f3_")
    panel_paths = []
    reports = []

    for prop_name, label, builder, max_dims, cam_cfg in specs:
        clear_scene()
        objs = builder(blockout=blockout)
        tris = count_tris(objs)
        glb_name = f"{prop_name}.glb"
        out_glb = os.path.join(tmp_dir if blockout else MODELS_DIR, glb_name)
        size_b, jpeg_q = export_glb_sized(objs, out_glb, max_kb=440, min_q=54)
        vmin, vmax, vsize = inspect_glb_bbox_yup(out_glb)

        # 严格红线校验
        assert abs(vmin[1]) < 0.002, f"{glb_name}: minY must be 0.0, got {vmin[1]}"
        assert abs(vmin[0] + vmax[0]) < 0.003, f"{glb_name}: X not centered ({vmin[0]}..{vmax[0]})"
        assert abs(vmin[2] + vmax[2]) < 0.003, f"{glb_name}: Z not centered ({vmin[2]}..{vmax[2]})"
        assert vsize[0] <= max_dims[0] + 0.002, f"{glb_name}: W={vsize[0]:.3f} > {max_dims[0]}"
        assert vsize[1] <= max_dims[1] + 0.002, f"{glb_name}: H={vsize[1]:.3f} > {max_dims[1]}"
        assert vsize[2] <= max_dims[2] + 0.002, f"{glb_name}: D={vsize[2]:.3f} > {max_dims[2]}"
        if prop_name == "prop_courtyard_railing_90s":
            assert abs(vsize[0] - 3.200) < 0.002, f"{glb_name}: exact widthX must be 3.200m, got {vsize[0]:.4f}"
        if not blockout:
            assert size_b < 460800, f"{glb_name}: size {size_b}B exceeds 450KB budget!"

        reports.append((glb_name, label, tris, size_b, jpeg_q, vmin, vmax, vsize))
        mode_tag = "BLOCKOUT_OK" if blockout else "GLB_OK"
        print(
            f"{mode_tag} {glb_name} | size={size_b / 1024:.1f}KB ({size_b}B) | tris={tris} | q={jpeg_q} | "
            f"ThreeJS_size=({vsize[0]:.3f}, {vsize[1]:.3f}, {vsize[2]:.3f}) | "
            f"min=({vmin[0]:.3f}, {vmin[1]:.3f}, {vmin[2]:.3f}) max=({vmax[0]:.3f}, {vmax[1]:.3f}, {vmax[2]:.3f})"
        )

        p_png = os.path.join(tmp_dir, f"{prop_name}.png")
        render_asset_panel(p_png, **cam_cfg)
        panel_paths.append(p_png)

    # 合成 4x2 棚拍验收图 (2560 x 960)
    clear_scene()
    imgs = [load_png_rgb(p) for p in panel_paths]
    for img_arr, (glb_name, label, tris, size_b, _q, _vmin, _vmax, vsize) in zip(imgs, reports):
        fill_rect_top(img_arr, 8, 8, 16 + len(label) * 14, 36, [0.05, 0.055, 0.065], alpha=0.80)
        draw_text_5x7(img_arr, label, 14, 15, 2.2, [0.96, 0.90, 0.68], spacing=1)
        dim_txt = f"{vsize[0]:.2f}X{vsize[1]:.2f}X{vsize[2]:.2f}M | {size_b/1024:.0f}KB | {tris}T"
        fill_rect_top(img_arr, 8, 444, 16 + len(dim_txt) * 11, 470, [0.05, 0.055, 0.065], alpha=0.80)
        draw_text_5x7(img_arr, dim_txt, 14, 451, 1.8, [0.68, 0.88, 0.78], spacing=1)

    top_row = np.concatenate([imgs[0], imgs[1], imgs[2], imgs[3]], axis=1)
    bot_row = np.concatenate([imgs[4], imgs[5], imgs[6], imgs[7]], axis=1)
    comp = np.concatenate([bot_row, top_row], axis=0)
    comp[478:482, :, :] = 0.05
    for cx in (640, 1280, 1920):
        comp[:, cx - 2 : cx + 2, :] = 0.05

    H, W = comp.shape[:2]
    rgba = np.ones((H, W, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(comp, 0.0, 1.0)
    out_img = bpy.data.images.new("Floor3PropsPreview4x2", width=W, height=H, alpha=False)
    out_img.pixels.foreach_set(rgba.ravel())
    out_img.filepath_raw = PREVIEW_OUT
    out_img.file_format = "PNG"
    out_img.save()
    bpy.data.images.remove(out_img)

    if brain_preview and os.path.abspath(brain_preview) != os.path.abspath(PREVIEW_OUT):
        shutil.copy2(PREVIEW_OUT, brain_preview)

    shutil.rmtree(tmp_dir, ignore_errors=True)

    print(f"PREVIEW_4X2_SAVED={PREVIEW_OUT}")
    print(f"PREVIEW_4X2_COPY={brain_preview}")
    print("SUMMARY_BEGIN")
    for glb_name, _label, tris, size_b, jpeg_q, vmin, vmax, vsize in reports:
        print(
            f"  {glb_name}: {size_b/1024:.1f}KB ({size_b}B), {tris} tris, q={jpeg_q}, "
            f"W={vsize[0]:.3f}m H={vsize[1]:.3f}m D={vsize[2]:.3f}m "
            f"[X:{vmin[0]:.3f}..{vmax[0]:.3f}, Y:{vmin[1]:.3f}..{vmax[1]:.3f}, Z:{vmin[2]:.3f}..{vmax[2]:.3f}]"
        )
    print("SUMMARY_END")


if __name__ == "__main__":
    main()

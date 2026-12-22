"""1990 年代《幸福里 404》四楼 (4F) 8 件专属民俗恐怖 PBR 场景道具套件（Blender 4.5.17 无头脚本）。

支持双模式：
  - Gate 1 白模/剪影验收 (`--blockout`)：使用干净平涂 90 年代低饱和色块材质，
    仅输出 4x2 棚拍验收图，不写入 public/models/。
  - Gate 2 终版 PBR 导出（默认）：生成 512px 纯 NumPy 程序化 PBR 贴图
    （Albedo + Normal + Roughness，零 PIL 依赖，打包入 GLB），导出 8 个 <450KB 的写实低模 GLB 至
    `public/models/`，并合成 4x2 棚拍验收图。

8 件 4F 专属道具规格（glTF Y-up: minY == 0.000，X/Z 居中，正面 +Z / Blender -Y）：
  1. public/models/prop_401_brazier_90s.glb           (<=0.80m W x 0.48m H x 0.80m D) 401 铁皮烧纸火盆+焦黑纸灰堆+锡箔元宝+余烬+焦边蒲扇
  2. public/models/prop_401_inner_altar_90s.glb       (<=1.18m W x 1.48m H x 0.48m D) 401 里屋老木供案+深黑漆框黑蒙蒙烟熏遗像+积灰香炉+倒伏白蜡+黄草纸沓
  3. public/models/prop_402_coal_crate_90s.glb        (<=0.92m W x 0.62m H x 0.56m D) 402 蜂窝煤木板条箱+双层12孔蜂窝煤柱+铁火钳+煤灰铲
  4. public/models/prop_403_emergency_lamp_90s.glb    (<=0.80m W x 0.78m H x 0.72m D) 403 断电矮茶几+90年代双头消防应急灯(红警灯+残光)+黑胶布+蜡烛碟
  5. public/models/prop_405_paper_effigy_90s.glb      (<=0.78m W x 1.50m H x 0.58m D) 405 断头竹骨彩纸民俗纸人(齐颈斜斩空心颈腔+焦边撕裂红纸领口+断茬青竹篾+前伸纸手)
  6. public/models/prop_405_paper_craft_table_90s.glb (<=1.38m W x 1.18m H x 0.58m D) 405 纸扎工作台+竹篾半成品小纸楼+浆糊碗排刷+大铁剪刀+皱纹纸卷
  7. public/models/prop_405_white_lantern_90s.glb     (<=0.52m W x 0.54m H x 0.52m D) 405 黑竹骨白宣纸「奠」字丧灯笼+三股素白流苏
  8. public/models/prop_floor4_corridor_altar_90s.glb (<=1.24m W x 0.92m H x 0.52m D) 4F 走廊角落烧纸遗留堆(熏黑搪瓷盆+受潮纸箱+矮木凳+残蜡+旧编织袋)

运行命令（Windows PowerShell）：
  & "F:\\Blender\\blender-4.5.17-windows-x64\\blender.exe" -b --factory-startup -P "d:\\scare_game\\art-source\\blender\\scripts\\build_floor4_props_90s.py"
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
PREVIEW_OUT = os.path.join(REPO_ROOT, "art-source", "references", "floor4_props_preview.png")
BRAIN_DIR = r"C:\Users\小外套\.gemini\antigravity\brain\223ffdf5-8a6e-477a-bd66-4e15be143c9b"

TEX = 512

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
    for (ax, ay), (bx, by) in strokes:
        draw_line_top(
            img,
            x0 + ax * size,
            y0 + ay * size,
            x0 + bx * size,
            y0 + by * size,
            col,
            thickness=thickness,
            alpha=alpha,
        )


HANZI_STROKES = {
    "奠": [
        ((0.32, 0.08), (0.38, 0.17)),
        ((0.68, 0.08), (0.62, 0.17)),
        ((0.18, 0.20), (0.82, 0.20)),
        ((0.24, 0.28), (0.76, 0.28)),
        ((0.24, 0.28), (0.24, 0.56)),
        ((0.76, 0.28), (0.76, 0.56)),
        ((0.42, 0.20), (0.42, 0.44)),
        ((0.58, 0.20), (0.58, 0.44)),
        ((0.58, 0.44), (0.68, 0.44)),
        ((0.26, 0.48), (0.74, 0.48)),
        ((0.24, 0.56), (0.76, 0.56)),
        ((0.14, 0.70), (0.86, 0.70)),
        ((0.50, 0.58), (0.22, 0.92)),
        ((0.50, 0.68), (0.80, 0.92)),
    ],
    "应": [
        ((0.50, 0.08), (0.52, 0.18)),
        ((0.18, 0.22), (0.86, 0.22)),
        ((0.20, 0.22), (0.16, 0.88)),
        ((0.36, 0.42), (0.44, 0.66)),
        ((0.54, 0.38), (0.58, 0.64)),
        ((0.78, 0.36), (0.64, 0.82)),
        ((0.26, 0.86), (0.88, 0.86)),
    ],
    "急": [
        ((0.44, 0.08), (0.24, 0.28)),
        ((0.40, 0.14), (0.66, 0.14)),
        ((0.66, 0.14), (0.52, 0.28)),
        ((0.24, 0.30), (0.78, 0.30)),
        ((0.78, 0.30), (0.78, 0.56)),
        ((0.28, 0.43), (0.76, 0.43)),
        ((0.22, 0.56), (0.78, 0.56)),
        ((0.22, 0.72), (0.16, 0.88)),
        ((0.36, 0.70), (0.42, 0.88)),
        ((0.42, 0.88), (0.74, 0.88)),
        ((0.52, 0.68), (0.58, 0.78)),
        ((0.78, 0.70), (0.86, 0.84)),
    ],
    "易": [
        ((0.28, 0.10), (0.72, 0.10)),
        ((0.28, 0.10), (0.28, 0.40)),
        ((0.72, 0.10), (0.72, 0.40)),
        ((0.28, 0.25), (0.72, 0.25)),
        ((0.28, 0.40), (0.72, 0.40)),
        ((0.40, 0.42), (0.20, 0.62)),
        ((0.34, 0.52), (0.82, 0.52)),
        ((0.82, 0.52), (0.74, 0.90)),
        ((0.46, 0.54), (0.24, 0.82)),
        ((0.62, 0.54), (0.38, 0.90)),
    ],
    "碎": [
        ((0.10, 0.22), (0.38, 0.22)),
        ((0.24, 0.24), (0.10, 0.66)),
        ((0.18, 0.48), (0.36, 0.48)),
        ((0.18, 0.48), (0.18, 0.80)),
        ((0.36, 0.48), (0.36, 0.80)),
        ((0.18, 0.80), (0.36, 0.80)),
        ((0.66, 0.08), (0.66, 0.20)),
        ((0.44, 0.22), (0.90, 0.22)),
        ((0.56, 0.28), (0.44, 0.50)),
        ((0.52, 0.40), (0.62, 0.50)),
        ((0.78, 0.28), (0.68, 0.50)),
        ((0.74, 0.40), (0.88, 0.50)),
        ((0.42, 0.64), (0.92, 0.64)),
        ((0.67, 0.54), (0.67, 0.92)),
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


class MB:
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
        bm = self.bm
        self.nbox += 1
        bid = self.nbox
        mi = self.mi(mat)
        c = Vector(center)
        verts, uvs = [], []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            ca, sa = math.cos(ang), math.sin(ang)
            if axis == "z":
                pt = c + Vector((ca * radius, sa * radius, 0.0))
                uv = (0.5 + 0.5 * ca, 0.5 + 0.5 * sa)
            elif axis == "-y":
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

    def sphere(self, center, radius, mat, u_segs=14, v_segs=10, scale=(1.0, 1.0, 1.0), smooth=True, jitter=0.0, rng=None, rot=(0.0, 0.0, 0.0)):
        bm = self.bm
        R = Euler(rot, "XYZ").to_matrix().to_4x4()
        S = Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
        mtx = Matrix.Translation(Vector(center)) @ R @ S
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

    def lathe(self, center, profile_rz, mat, segs=18, axis="z", cap_bot=True, cap_top=True, uv_cyl=False):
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
        z_min = min(z for _, z in profile_rz)
        z_max = max(z for _, z in profile_rz)
        z_span = max(1e-5, z_max - z_min)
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
            v0 = (profile_rz[i][1] - z_min) / z_span
            v1 = (profile_rz[i + 1][1] - z_min) / z_span
            for s in range(segs):
                sn = (s + 1) % segs
                u0 = s / segs
                u1 = (s + 1) / segs
                try:
                    f = bm.faces.new([r0[s], r0[sn], r1[sn], r1[s]])
                except ValueError:
                    continue
                f.material_index = mi
                f[self.lbox] = bid
                f.smooth = True
                if uv_cyl:
                    for lp, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                        lp[self.uvl].uv = uv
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
        if uv_cyl:
            self.explicit_uv.add(bid)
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

    def finish(self, name):
        bm = self.bm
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
# 3. 通用 90 年代民俗恐怖 PBR 贴图生成模块
# =============================================================================
def gen_peeling_wood(name_prefix, seed, base_dark, base_light, bare_wood, peel_amt=0.32, damp_bot=True):
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    u, v = xx / n, yy / n
    grain = fbm(n, 4, 34, 4, rng)
    fine = fbm(n, 16, 72, 3, rng)
    blotch = fbm(n, 7, 7, 5, rng)
    wood_col = mix(np.array(base_dark, np.float32), np.array(base_light, np.float32), grain) * (0.82 + 0.30 * fine)[..., None]
    edge_wear = np.maximum(np.clip((0.12 - u) * 7.0, 0, 1), np.clip((u - 0.88) * 7.0, 0, 1))
    peel_mask = np.clip((blotch - (1.0 - peel_amt) + edge_wear * 0.25) * 4.5, 0.0, 1.0)
    bare = np.array(bare_wood, np.float32) * (0.78 + 0.35 * grain)[..., None]
    bc = mix(wood_col, bare, peel_mask)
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


def gen_rusted_metal(name_prefix, seed, paint_col, rust_col=(0.36, 0.15, 0.07), rust_amt=0.45, streaks=True):
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    v = yy / n
    n1 = fbm(n, 7, 7, 5, rng)
    n2 = fbm(n, 24, 24, 4, rng)
    drip = fbm(n, 22, 4, 4, rng)
    paint = np.array(paint_col, np.float32) * (0.80 + 0.34 * n1)[..., None]
    rust_a = np.array(rust_col, np.float32)
    rust_b = np.array([rust_col[0] * 0.48, rust_col[1] * 0.52, rust_col[2] * 0.58], np.float32)
    rust_c = mix(rust_b, rust_a, n2)
    bot_rust = np.clip((0.28 - v) * 3.2, 0.0, 1.0) * 0.55
    streak_mask = np.clip((drip - 0.52) * 3.2, 0.0, 1.0) * (1.0 - v * 0.5) if streaks else 0.0
    rust_mask = np.clip((n1 * 0.72 + n2 * 0.28 + bot_rust + streak_mask * 0.42 - (1.0 - rust_amt)) * 3.2, 0.0, 1.0)
    bc = mix(paint, rust_c, rust_mask)
    bc = mix(bc, np.array([0.08, 0.08, 0.075], np.float32), np.clip((n2 - 0.62) * 2.0, 0.0, 0.32))
    h = 0.72 - rust_mask * 0.35 + n2 * 0.16
    r = np.clip(0.46 + 0.18 * n2 + rust_mask * 0.40, 0.34, 0.96)
    nrm = normal_from_height(h, 2.4)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


def gen_crepe_paper(name_prefix, seed, base_col, accent_col=None, grime_amt=0.28, wrinkle=True):
    """生成 512px 中式皱纹彩纸 / 宣纸 / 粗黄草纸 PBR 贴图。"""
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    u, v = xx / n, yy / n
    f1 = fbm(n, 7, 7, 5, rng)
    f2 = fbm(n, 28, 28, 3, rng)
    crepe = (np.sin(yy * 0.62 + f1 * 6.5) * 0.5 + 0.5) if wrinkle else f2
    bc = np.array(base_col, np.float32) * (0.86 + 0.20 * f1)[..., None]
    if accent_col is not None:
        # 传统彩纸印花细点/折纹边
        pat = (np.sin(u * math.pi * 10.0) * np.sin(v * math.pi * 10.0) > 0.55).astype(np.float32)
        bc = mix(bc, np.array(accent_col, np.float32), pat * 0.35)
    grime = np.clip((f1 - 0.52) * 2.2, 0.0, 1.0) * grime_amt
    bc = mix(bc, np.array([0.22, 0.19, 0.14], np.float32), grime)
    # 底部微潮泛黄
    damp = np.clip((0.18 - v) * 4.5, 0.0, 1.0) * 0.32
    bc = mix(bc, np.array([0.16, 0.14, 0.11], np.float32), damp)
    h = 0.50 + 0.28 * crepe + 0.22 * f2
    r = np.clip(0.86 + 0.10 * f2, 0.78, 0.98)
    nrm = normal_from_height(h, 2.0)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


def gen_briquette_top(name_prefix, seed):
    """12 孔蜂窝煤顶面贴图（深炭黑煤面 + 12 深黑气孔 + 少量浮灰）。"""
    n = 256
    rng = np.random.default_rng(seed)
    f1 = fbm(n, 10, 10, 4, rng)
    bc = np.array([0.075, 0.075, 0.08], np.float32) * (0.75 + 0.45 * f1)[..., None]
    h = 0.75 + 0.15 * f1
    holes = [(0.5, 0.5, 0.068)]
    for i in range(5):
        a = 2.0 * math.pi * i / 5.0
        holes.append((0.5 + 0.19 * math.cos(a), 0.5 + 0.19 * math.sin(a), 0.060))
    for i in range(6):
        a = 2.0 * math.pi * i / 6.0 + 0.25
        holes.append((0.5 + 0.35 * math.cos(a), 0.5 + 0.35 * math.sin(a), 0.060))
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    for hx, hy, hr in holes:
        d = np.hypot(xx - hx, yy - hy)
        m = np.clip((hr - d) * 65.0, 0.0, 1.0)
        bc = mix(bc, np.array([0.012, 0.012, 0.014], np.float32), m)
        h = np.where(d < hr, 0.05, h)
    bc = mix(bc, np.array([0.24, 0.23, 0.22], np.float32), np.clip((f1 - 0.68) * 2.2, 0.0, 0.28))
    nrm = normal_from_height(h, 2.8)
    r = np.clip(0.92 + 0.06 * f1, 0.86, 0.98)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True),
    )


def gen_burnt_ash(name_prefix, seed, with_embers=True):
    """焦黑纸灰与暗红余烬贴图。"""
    n = TEX
    rng = np.random.default_rng(seed)
    f1 = fbm(n, 9, 9, 5, rng)
    f2 = fbm(n, 28, 28, 4, rng)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    dist = np.hypot(xx - 0.5, yy - 0.5)
    bc = mix(np.array([0.05, 0.05, 0.055], np.float32), np.array([0.24, 0.23, 0.22], np.float32), f1 * 0.7 + f2 * 0.3)
    # 白色纸灰絮斑
    white_ash = np.clip((f2 - 0.62) * 3.0, 0.0, 1.0)
    bc = mix(bc, np.array([0.55, 0.53, 0.50], np.float32), white_ash * 0.65)
    emit_rgb = np.zeros_like(bc)
    if with_embers:
        ember = np.clip((f2 - 0.68) * 5.0, 0.0, 1.0) * np.clip((0.36 - dist) * 4.5, 0.0, 1.0)
        ember_col = mix(np.array([0.85, 0.16, 0.02], np.float32), np.array([1.0, 0.52, 0.08], np.float32), f1)
        bc = mix(bc, ember_col, ember * 0.85)
        emit_rgb = ember_col * ember[..., None]
    h = 0.4 + 0.4 * f1 + 0.2 * f2
    r = np.clip(0.92 + 0.06 * f2, 0.86, 0.99)
    nrm = normal_from_height(h, 2.5)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
        make_image(f"T_{name_prefix}_EM", emit_rgb, half=True) if with_embers else None,
    )


def gen_portrait_face_tex(name_prefix, seed):
    """401 里屋黑蒙蒙烟熏遗照（极暗墨黑烟熏玻璃罩住极淡模糊灰黑肩廓，完全无五官无圆点，带极细微雾气与暗裂纹）。"""
    n = 256
    rng = np.random.default_rng(seed)
    f1 = fbm(n, 6, 6, 5, rng)
    f2 = fbm(n, 16, 16, 4, rng)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    y_top = 1.0 - yy

    # 极暗墨黑烟熏底色 + 细微烟雾不均
    bc = mix(
        np.array([0.008, 0.009, 0.011], np.float32),
        np.array([0.030, 0.031, 0.035], np.float32),
        f1 * 0.65 + f2 * 0.35,
    )

    # 玻璃内极淡模糊灰黑雾气团（仅在画面中上部微弱浮起，整体保持黑蒙蒙）
    mist_env = np.exp(-(((xx - 0.50) / 0.42) ** 2 + ((y_top - 0.44) / 0.40) ** 2))
    mist = np.clip((f1 - 0.28) * 1.55, 0.0, 1.0) * mist_env
    bc = mix(bc, np.array([0.092, 0.094, 0.100], np.float32), mist * 0.68)

    # 极淡模糊灰黑人影肩廓与模糊无面暗影（完全无五官、无任何眼窝圆点）
    halo = np.exp(-(((xx - 0.50) / 0.32) ** 2 + ((y_top - 0.52) / 0.34) ** 2))
    bc = mix(bc, np.array([0.074, 0.075, 0.082], np.float32), halo * (0.34 + 0.20 * f1))

    shoulder = np.exp(-(((xx - 0.50) / 0.36) ** 2 + ((y_top - 0.88) / 0.24) ** 2))
    bc = mix(bc, np.array([0.006, 0.006, 0.008], np.float32), np.clip(shoulder * 1.45, 0.0, 0.92))

    neck_head = np.exp(-(((xx - 0.50) / 0.14) ** 2 + ((y_top - 0.49) / 0.19) ** 2))
    bc = mix(bc, np.array([0.012, 0.012, 0.015], np.float32), np.clip(neck_head * 1.05, 0.0, 0.76))

    # 重度四周烟熏暗角
    vig = np.clip(np.hypot((xx - 0.5) * 1.58, (y_top - 0.5) * 1.38), 0.0, 1.0)
    bc *= (1.0 - vig * 0.78)[..., None]

    # 极细微烟熏玻璃暗裂纹（低对比灰暗丝纹，绝不刺眼）
    draw_line_top(bc, 50, 24, 134, 132, [0.145, 0.15, 0.16], thickness=1.1, alpha=0.40)
    draw_line_top(bc, 134, 132, 198, 224, [0.125, 0.13, 0.14], thickness=1.0, alpha=0.34)
    draw_line_top(bc, 134, 132, 212, 98, [0.120, 0.125, 0.135], thickness=0.9, alpha=0.28)
    draw_line_top(bc, 134, 132, 78, 178, [0.105, 0.11, 0.118], thickness=0.8, alpha=0.24)

    # 蒙尘烟熏玻璃粗糙度贴图（边缘积灰更哑光，中心微透幽暗反光）
    r = np.clip(0.36 + 0.22 * vig + 0.14 * f2, 0.30, 0.76)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True),
    )


def gen_charred_red_paper_tex(name_prefix, seed):
    """405 断头纸人撕裂焦边红纸领口贴图（底部暗红彩纸 -> 顶部不规则焦黑烟熏撕裂边）。"""
    n = 256
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    f1 = fbm(n, 8, 8, 5, rng)
    f2 = fbm(n, 24, 24, 3, rng)
    crepe = np.sin(yy * n * 0.55 + f1 * 6.0) * 0.5 + 0.5

    # 暗红纸底带细微暗金点纹
    red_base = np.array([0.56, 0.11, 0.09], np.float32) * (0.84 + 0.24 * f1)[..., None]
    gold_pat = (np.sin(xx * math.pi * 10.0) * np.sin(yy * math.pi * 10.0) > 0.62).astype(np.float32)
    bc = mix(red_base, np.array([0.66, 0.50, 0.18], np.float32), gold_pat * 0.28)

    # 上沿焦糊碳化带（v 越高越焦黑）
    scorch_line = yy + (f1 - 0.5) * 0.34 + (f2 - 0.5) * 0.12
    brown_singe = np.clip((scorch_line - 0.42) * 4.0, 0.0, 1.0)
    char_black = np.clip((scorch_line - 0.62) * 5.2, 0.0, 1.0)
    bc = mix(bc, np.array([0.16, 0.055, 0.04], np.float32), brown_singe * 0.85)
    bc = mix(bc, np.array([0.025, 0.022, 0.022], np.float32), char_black * 0.96)
    # 焦边极少灰白纸灰屑
    ash_edge = np.clip((scorch_line - 0.84) * 6.0, 0.0, 1.0) * np.clip((f2 - 0.58) * 3.0, 0.0, 1.0)
    bc = mix(bc, np.array([0.30, 0.28, 0.26], np.float32), ash_edge * 0.55)

    h = 0.50 + 0.26 * crepe + 0.20 * f2 - char_black * 0.18
    r = np.clip(0.86 + 0.10 * char_black + 0.06 * f2, 0.80, 0.99)
    nrm = normal_from_height(h, 2.2)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True),
    )


def gen_green_bamboo_tex(name_prefix, seed):
    """405 断头颈腔斜插青竹篾骨条贴图（旧青绿竹皮 + 纵行纤维丝 + 断茬淡黄竹瓤）。"""
    n = 256
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    fiber = fbm(n, 36, 4, 4, rng)
    blotch = fbm(n, 6, 6, 4, rng)
    # 旧青绿竹篾基色
    green_dark = np.array([0.19, 0.29, 0.13], np.float32)
    green_mid = np.array([0.34, 0.44, 0.20], np.float32)
    pith_col = np.array([0.58, 0.53, 0.31], np.float32)
    bc = mix(green_dark, green_mid, fiber * 0.72 + blotch * 0.28)
    # 局部剖开露竹瓤与顶端微焦/撕裂发白
    pith_mask = np.clip((blotch - 0.56) * 2.6, 0.0, 0.55)
    bc = mix(bc, pith_col, pith_mask)
    tip_splinter = np.clip((yy - 0.76) * 4.5, 0.0, 1.0)
    bc = mix(bc, np.array([0.62, 0.56, 0.34], np.float32), tip_splinter * 0.55)
    # 横向微暗竹节环
    node_ring = np.exp(-(((yy - 0.44) / 0.025) ** 2))
    bc = mix(bc, np.array([0.13, 0.16, 0.09], np.float32), node_ring * 0.55)
    h = 0.52 + 0.30 * fiber + 0.18 * node_ring
    r = np.clip(0.70 + 0.18 * blotch + 0.12 * tip_splinter, 0.56, 0.94)
    nrm = normal_from_height(h, 2.3)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True),
    )


def gen_white_lantern_tex(name_prefix, seed):
    """405 白宣纸「奠」字灯笼围面贴图（正面 u=0.5 与背面 u=0.0/1.0 居中绘黑墨「奠」字，横向压缩补偿圆柱周长拉伸）。"""
    n = TEX
    rng = np.random.default_rng(seed)
    f1 = fbm(n, 8, 8, 5, rng)
    bc = np.array([0.84, 0.82, 0.75], np.float32) * (0.88 + 0.18 * f1)[..., None]
    bc = mix(bc, np.array([0.52, 0.46, 0.34], np.float32), np.clip((f1 - 0.60) * 2.2, 0.0, 0.42))
    for rv in (0.16, 0.34, 0.50, 0.66, 0.84):
        draw_line_top(bc, 0, rv * n, n - 1, rv * n, [0.62, 0.58, 0.48], thickness=2.0, alpha=0.45)
    for k in range(8):
        x = (k + 0.5) * (n / 8.0)
        draw_line_top(bc, x, 0, x, n - 1, [0.55, 0.50, 0.40], thickness=2.2, alpha=0.38)
    # 圆柱周长约 1.38m、灯面高约 0.28m（宽高比约 4.9:1），因此字宽取 115px、字高取 240px 以保持端正汉字比例
    # lathe 角度 ang = u*2pi - pi: u=0.5 -> ang=0 -> (0, -r) 正面 (-Y)；u=0.0/1.0 -> +Y 背面
    gw, gh = 116.0, 240.0
    for cx_u in (0.50,):
        x0 = cx_u * n - gw * 0.5
        y0 = n * 0.5 - gh * 0.5
        for (ax, ay), (bx, by) in HANZI_STROKES["奠"]:
            draw_line_top(
                bc,
                x0 + ax * gw,
                y0 + ay * gh,
                x0 + bx * gw,
                y0 + by * gh,
                [0.05, 0.05, 0.055],
                thickness=9.0,
                alpha=0.94,
            )
    lum = bc.mean(axis=-1)
    emit_mask = np.clip((lum - 0.25) / 0.65, 0.0, 1.0)
    emit = np.array([0.74, 0.80, 0.72], np.float32) * emit_mask[..., None]
    nrm = normal_from_height(0.5 + 0.3 * f1, 1.6)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
        make_image(f"T_{name_prefix}_EM", emit, half=True),
    )


def gen_emergency_panel_tex(name_prefix, seed):
    """403 90 年代消防应急灯正面铭牌贴图（乳白漆铁壳 + 红字「应急」+ 电压表盘 + 开关指示）。"""
    n = 256
    rng = np.random.default_rng(seed)
    f1 = fbm(n, 8, 8, 4, rng)
    bc = np.array([0.76, 0.75, 0.68], np.float32) * (0.88 + 0.16 * f1)[..., None]
    # 边框锈迹
    fill_rect_top(bc, 0, 0, n, 14, [0.42, 0.24, 0.14], alpha=0.55)
    fill_rect_top(bc, 0, n - 16, n, n, [0.36, 0.20, 0.12], alpha=0.62)
    # 红色顶部铭牌条
    fill_rect_top(bc, 18, 22, 238, 78, [0.64, 0.12, 0.10], alpha=0.92)
    draw_strokes_glyph(bc, HANZI_STROKES["应"], 66, 26, 48, [0.92, 0.90, 0.84], thickness=4.5)
    draw_strokes_glyph(bc, HANZI_STROKES["急"], 136, 26, 48, [0.92, 0.90, 0.84], thickness=4.5)
    # 模拟电压小表盘
    fill_rect_top(bc, 28, 102, 134, 178, [0.14, 0.15, 0.15], alpha=0.95)
    fill_rect_top(bc, 36, 110, 126, 170, [0.80, 0.78, 0.70], alpha=0.95)
    draw_line_top(bc, 81, 166, 52, 126, [0.76, 0.12, 0.10], thickness=2.6)
    draw_text_5x7(bc, "DC 6V", 46, 188, 2.2, [0.16, 0.16, 0.16], spacing=1)
    # 右侧告警/充电指示灯框
    draw_circle_top(bc, 176, 132, 14, [0.88, 0.12, 0.08], filled=True)
    draw_circle_top(bc, 214, 132, 14, [0.16, 0.34, 0.18], filled=True)
    draw_text_5x7(bc, "TEST", 162, 164, 2.0, [0.18, 0.18, 0.18], spacing=1)
    return make_image(f"T_{name_prefix}_BC", bc)


def gen_cardboard_tex(name_prefix, seed):
    """受潮瓦楞旧纸箱（带黑印「易碎」与水渍）。"""
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    f1 = fbm(n, 8, 8, 5, rng)
    flute = (np.sin(xx * math.pi * 64.0) * 0.5 + 0.5) * 0.08
    bc = np.array([0.46, 0.35, 0.22], np.float32) * (0.82 + 0.28 * f1 + flute)[..., None]
    # 底部潮湿发黑
    damp = np.clip((0.30 - yy) * 3.4, 0.0, 1.0) * (0.55 + 0.5 * f1)
    bc = mix(bc, np.array([0.14, 0.10, 0.07], np.float32), np.clip(damp * 0.75, 0.0, 0.78))
    # 封箱胶带条
    fill_rect_top(bc, 0, 22, n, 64, [0.62, 0.50, 0.28], alpha=0.58)
    # 黑色模糊「易碎」印章
    draw_strokes_glyph(bc, HANZI_STROKES["易"], 110, 165, 115, [0.12, 0.10, 0.08], thickness=7.0, alpha=0.78)
    draw_strokes_glyph(bc, HANZI_STROKES["碎"], 265, 165, 115, [0.12, 0.10, 0.08], thickness=7.0, alpha=0.78)
    h = 0.5 + 0.3 * f1 + flute * 1.5
    r = np.clip(0.88 + 0.08 * f1, 0.80, 0.98)
    nrm = normal_from_height(h, 1.8)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


def gen_woven_sack_tex(name_prefix, seed):
    """90 年代红白蓝条纹旧蛇皮编织袋。"""
    n = 256
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    u, v = xx / n, yy / n
    weave = (np.sin(xx * 1.4) * np.sin(yy * 1.4)) * 0.5 + 0.5
    f1 = fbm(n, 7, 7, 4, rng)
    bc = np.array([0.62, 0.58, 0.48], np.float32) * (0.84 + 0.22 * f1)[..., None]
    # 红蓝竖条纹
    s_red = ((u * 5.0) % 1.0 < 0.22).astype(np.float32)
    s_blue = (((u * 5.0) % 1.0 >= 0.45) & ((u * 5.0) % 1.0 < 0.68)).astype(np.float32)
    bc = mix(bc, np.array([0.56, 0.16, 0.14], np.float32), s_red * 0.72)
    bc = mix(bc, np.array([0.16, 0.24, 0.46], np.float32), s_blue * 0.72)
    bc = mix(bc, np.array([0.16, 0.14, 0.11], np.float32), np.clip((f1 - 0.50) * 1.8, 0.0, 0.45))
    h = 0.5 + 0.35 * weave + 0.15 * f1
    nrm = normal_from_height(h, 2.2)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_N", nrm, data=True),
    )


# =============================================================================
# 4. 通用导出、规范化与 glTF Y-up 包围盒精确校验
# =============================================================================
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"


def normalize_ground_center(objs):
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
                lo, hi = acc.get("min"), acc.get("max")
                if lo and hi:
                    for cx in (lo[0], hi[0]):
                        for cy in (lo[1], hi[1]):
                            for cz in (lo[2], hi[2]):
                                p = cur_m @ Vector((cx, cy, cz))
                                for k in range(3):
                                    vmin[k] = min(vmin[k], p[k])
                                    vmax[k] = max(vmax[k], p[k])
        for ch in nd.get("children", []):
            walk(ch, cur_m)

    for r in roots:
        walk(r, Matrix.Identity(4))
    return vmin, vmax, [vmax[k] - vmin[k] for k in range(3)]


def render_asset_panel(out_png, cam_loc, target, floor_z=0.0, wall_y=None, ceil_z=None, key_e=280.0):
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items.keys() else "CYCLES"
    if sc.render.engine == "BLENDER_EEVEE_NEXT":
        sc.eevee.taa_render_samples = 24
    sc.render.resolution_x = 640
    sc.render.resolution_y = 480
    sc.render.image_settings.file_format = "PNG"
    sc.render.filepath = out_png

    if not sc.world:
        sc.world = bpy.data.worlds.new("StudioWorld")
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.045, 0.052, 0.062, 1.0)
        bg.inputs["Strength"].default_value = 0.65

    studio_objs = []
    floor_mat = pbr("MAT_StudioFloor", (0.14, 0.135, 0.13), rough=0.88)
    bpy.ops.mesh.primitive_plane_add(size=8.0, location=(0.0, 0.0, floor_z))
    fl = bpy.context.active_object
    fl.data.materials.append(floor_mat)
    studio_objs.append(fl)

    if wall_y is not None:
        wall_mat = pbr("MAT_StudioWall", (0.16, 0.17, 0.16), rough=0.92)
        bpy.ops.mesh.primitive_plane_add(size=8.0, location=(0.0, wall_y, floor_z + 2.5), rotation=(math.pi * 0.5, 0.0, 0.0))
        wl = bpy.context.active_object
        wl.data.materials.append(wall_mat)
        studio_objs.append(wl)

    if ceil_z is not None:
        ceil_mat = pbr("MAT_StudioCeil", (0.12, 0.13, 0.13), rough=0.94)
        bpy.ops.mesh.primitive_plane_add(size=8.0, location=(0.0, 0.0, ceil_z), rotation=(math.pi, 0.0, 0.0))
        cl = bpy.context.active_object
        cl.data.materials.append(ceil_mat)
        studio_objs.append(cl)

    def add_light(name, ltype, loc, energy, color, size=1.4, rot=(0, 0, 0)):
        ld = bpy.data.lights.new(name, type=ltype)
        ld.energy = energy
        ld.color = color
        if ltype == "AREA":
            ld.size = size
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        lo.rotation_euler = rot
        sc.collection.objects.link(lo)
        studio_objs.append(lo)
        return lo

    # 暖钨丝手电主光 + 冷青楼道补光 + 轮廓背光
    key = add_light("KeyFlashlight", "AREA", (cam_loc[0] * 0.9 + 0.6, cam_loc[1] * 0.9, cam_loc[2] + 0.9), key_e, (1.0, 0.88, 0.68), size=1.5)
    key.rotation_euler = (Vector(target) - Vector(key.location)).to_track_quat("-Z", "Y").to_euler()
    fill = add_light("ColdHallFill", "AREA", (-cam_loc[0] - 0.8, cam_loc[1] * 0.7, cam_loc[2] + 0.4), key_e * 0.42, (0.58, 0.78, 0.95), size=2.2)
    fill.rotation_euler = (Vector(target) - Vector(fill.location)).to_track_quat("-Z", "Y").to_euler()
    rim = add_light("RimBack", "AREA", (0.2, 2.2, 2.2), key_e * 0.35, (0.85, 0.88, 1.0), size=1.8)
    rim.rotation_euler = (Vector(target) - Vector(rim.location)).to_track_quat("-Z", "Y").to_euler()

    cam_d = bpy.data.cameras.new("PreviewCam")
    cam_d.lens = 42.0
    cam_o = bpy.data.objects.new("PreviewCam", cam_d)
    cam_o.location = cam_loc
    cam_o.rotation_euler = (Vector(target) - Vector(cam_loc)).to_track_quat("-Z", "Y").to_euler()
    sc.collection.objects.link(cam_o)
    sc.camera = cam_o
    studio_objs.append(cam_o)

    bpy.ops.render.render(write_still=True)

    for o in studio_objs:
        bpy.data.objects.remove(o, do_unlink=True)


# =============================================================================
# 5. 道具 1: 401 铁皮烧纸火盆 + 焦黑纸灰 + 锡箔元宝 + 焦边蒲扇
# =============================================================================
def build_401_brazier(blockout=False):
    if blockout:
        m_iron = pbr("BO_Iron", (0.14, 0.13, 0.13), rough=0.72, metal=0.65)
        m_ash = pbr("BO_Ash", (0.12, 0.11, 0.11), rough=0.95)
        m_foil = pbr("BO_Foil", (0.72, 0.64, 0.34), rough=0.36, metal=0.75)
        m_paper = pbr("BO_Paper", (0.76, 0.66, 0.38), rough=0.90)
        m_fan = pbr("BO_Fan", (0.52, 0.44, 0.28), rough=0.92)
    else:
        ibc, ir, inrm = gen_rusted_metal("401_BrazierIron", 4011, (0.12, 0.12, 0.13), rust_amt=0.52)
        m_iron = pbr("MAT_401_BrazierIron", rough=0.74, metal=0.62, bc=ibc, rimg=ir, nimg=inrm, nstrength=0.9)
        abc, ar, anrm, aem = gen_burnt_ash("401_Ash", 4012, with_embers=True)
        m_ash = pbr("MAT_401_Ash", rough=0.95, bc=abc, rimg=ar, nimg=anrm, nstrength=0.95, emit_img=aem, emit_str=0.85)
        m_foil = pbr("MAT_401_TinFoil", (0.76, 0.68, 0.36), rough=0.34, metal=0.82)
        pbc, pr, pnrm = gen_crepe_paper("401_JossPaper", 4013, (0.78, 0.68, 0.38), grime_amt=0.45)
        m_paper = pbr("MAT_401_JossPaper", rough=0.90, bc=pbc, rimg=pr, nimg=pnrm)
        wbc, wr, wnrm = gen_peeling_wood("401_FanPalm", 4014, (0.48, 0.40, 0.24), (0.64, 0.56, 0.36), (0.20, 0.16, 0.12), peel_amt=0.35, damp_bot=False)
        m_fan = pbr("MAT_401_FanPalm", rough=0.90, bc=wbc, rimg=wr, nimg=wnrm)

    mb = MB([m_iron, m_ash, m_foil, m_paper, m_fan], uv_scale=1.6)
    rng = np.random.default_rng(4019)

    # 地面一圈散落焦黑灰裙（薄圆盘贴地 z=0.004）
    mb.disc_uv((0.0, 0.0, 0.004), 0.36, m_ash, segs=24, axis="z")

    # 三条弯曲铁脚支撑火盆底部
    for k in range(3):
        ang = math.radians(k * 120.0 + 30.0)
        ca, sa = math.cos(ang), math.sin(ang)
        mb.tube_path(
            [
                (ca * 0.20, sa * 0.20, 0.14),
                (ca * 0.24, sa * 0.24, 0.07),
                (ca * 0.27, sa * 0.27, 0.012),
            ],
            0.014,
            m_iron,
            segs=8,
        )

    # 铁皮圆火盆（带外翻厚卷边与内凹盆壁）
    brazier_profile = [
        (0.01, 0.095),
        (0.18, 0.095),
        (0.24, 0.14),
        (0.285, 0.28),
        (0.315, 0.315),
        (0.322, 0.330),
        (0.300, 0.335),
        (0.270, 0.285),
        (0.220, 0.145),
        (0.160, 0.115),
        (0.01, 0.115),
    ]
    mb.lathe((0.0, 0.0, 0.0), brazier_profile, m_iron, segs=24)

    # 左右两只挂环提手
    for sx in (-1.0, 1.0):
        mb.box(sx * 0.295 - 0.015, sx * 0.295 + 0.015, -0.032, 0.032, 0.255, 0.288, m_iron)
        mb.tube_path(
            [
                (sx * 0.31, -0.025, 0.268),
                (sx * 0.34, -0.035, 0.225),
                (sx * 0.345, 0.0, 0.200),
                (sx * 0.34, 0.035, 0.225),
                (sx * 0.31, 0.025, 0.268),
            ],
            0.008,
            m_iron,
            segs=7,
            cap_ends=False,
        )

    # 盆内纸灰堆与微光余烬丘
    mb.disc_uv((0.0, 0.0, 0.255), 0.255, m_ash, segs=20, axis="z")
    mb.icosphere((0.0, 0.0, 0.24), 0.18, m_ash, subdiv=2, scale=(1.25, 1.20, 0.55), jitter=0.16, rng=rng)
    mb.icosphere((-0.07, 0.05, 0.27), 0.10, m_ash, subdiv=1, scale=(1.2, 1.0, 0.6), jitter=0.22, rng=rng)

    # 盆内与盆沿未烧尽的锡箔元宝与皱黄表纸
    for ex, ey, ez, er in [
        (-0.08, -0.06, 0.305, 0.4),
        (0.09, 0.04, 0.312, -0.8),
        (0.02, -0.11, 0.295, 1.2),
        (-0.22, -0.18, 0.024, 0.6),
        (0.24, -0.14, 0.024, -0.5),
    ]:
        mb.box(ex - 0.042, ex + 0.042, ey - 0.022, ey + 0.022, ez, ez + 0.024, m_foil, bevel=0.005, rot=(0.12, -0.10, er))
        mb.sphere((ex, ey, ez + 0.026), 0.016, m_foil, u_segs=8, v_segs=6, scale=(1.0, 0.85, 0.7))

    # 散落半焦草纸片
    for px, py, pz, pr in [
        (0.05, 0.12, 0.32, (0.28, 0.18, 0.5)),
        (-0.12, 0.08, 0.31, (-0.22, 0.25, -0.7)),
        (-0.28, -0.12, 0.012, (0.04, -0.06, 0.9)),
        (0.18, -0.25, 0.012, (-0.05, 0.03, -0.4)),
    ]:
        mb.box(px - 0.055, px + 0.055, py - 0.042, py + 0.042, pz, pz + 0.005, m_paper, rot=pr)

    # 斜靠在火盆右前方的焦边破蒲扇
    mb.cyl((0.28, -0.22, 0.10), "z", 0.009, 0.34, m_fan, segs=8, rot_euler=(0.45, -0.78, 0.35))
    mb.sphere((0.18, -0.28, 0.21), 0.115, m_fan, u_segs=14, v_segs=8, scale=(1.05, 0.16, 1.18), rot=(0.45, -0.78, 0.35))

    obj = mb.finish("prop_401_brazier_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 6. 道具 2: 401 里屋暗室遗像供案 + 黑框无面照 + 积灰香炉 + 倒伏白蜡 + 草纸沓
# =============================================================================
def build_401_inner_altar(blockout=False):
    if blockout:
        m_wood = pbr("BO_Wood", (0.20, 0.12, 0.08), rough=0.82)
        m_cloth = pbr("BO_Cloth", (0.76, 0.73, 0.66), rough=0.92)
        m_frame = pbr("BO_Frame", (0.02, 0.02, 0.022), rough=0.72)
        m_photo = pbr("BO_Photo", (0.032, 0.034, 0.038), rough=0.44)
        m_bronze = pbr("BO_Bronze", (0.26, 0.24, 0.18), rough=0.62, metal=0.7)
        m_wax = pbr("BO_Wax", (0.86, 0.84, 0.76), rough=0.52)
        m_paper = pbr("BO_Paper", (0.76, 0.66, 0.38), rough=0.90)
    else:
        wbc, wr, wnrm = gen_peeling_wood("401_AltarWood", 4021, (0.14, 0.08, 0.05), (0.26, 0.15, 0.09), (0.34, 0.24, 0.15), peel_amt=0.30)
        m_wood = pbr("MAT_401_AltarWood", rough=0.80, bc=wbc, rimg=wr, nimg=wnrm, nstrength=0.85)
        cbc, cr, cnrm = gen_crepe_paper("401_AltarCloth", 4022, (0.76, 0.74, 0.68), grime_amt=0.45, wrinkle=False)
        m_cloth = pbr("MAT_401_AltarCloth", rough=0.94, bc=cbc, rimg=cr, nimg=cnrm)
        m_frame = pbr("MAT_401_PortraitFrame", (0.02, 0.02, 0.022), rough=0.78, metal=0.0)
        pimg, primg = gen_portrait_face_tex("401_PortraitFace", 4023)
        m_photo = pbr(
            "MAT_401_PortraitFace",
            color=(0.04, 0.04, 0.045),
            rough=0.44,
            metal=0.04,
            bc=pimg,
            rimg=primg,
            emit=(0.035, 0.038, 0.042),
            emit_str=0.04,
            ior=1.42,
        )
        bbc, br, bnrm = gen_rusted_metal("401_IncenseBurner", 4024, (0.26, 0.24, 0.16), rust_col=(0.24, 0.32, 0.22), rust_amt=0.42)
        m_bronze = pbr("MAT_401_IncenseBurner", rough=0.62, metal=0.72, bc=bbc, rimg=br, nimg=bnrm)
        m_wax = pbr("MAT_401_CandleWax", (0.86, 0.83, 0.74), rough=0.48)
        jbc, jr, jnrm = gen_crepe_paper("401_YellowPaper", 4025, (0.76, 0.66, 0.36), grime_amt=0.32)
        m_paper = pbr("MAT_401_YellowPaper", rough=0.90, bc=jbc, rimg=jr, nimg=jnrm)

    mb = MB([m_wood, m_cloth, m_frame, m_photo, m_bronze, m_wax, m_paper], uv_scale=1.4)

    # 老式窄条案桌（W=1.14m, D=0.44m, H=0.84m，正面 -Y）
    tw, td, th = 1.14, 0.44, 0.84
    hw, hd = tw * 0.5, td * 0.5
    # 桌面厚板 + 翘头
    mb.box(-hw, hw, -hd, hd, th - 0.045, th, m_wood, bevel=0.005)
    for sx in (-1.0, 1.0):
        mb.box(sx * (hw - 0.04), sx * (hw + 0.015), -hd, hd, th - 0.015, th + 0.025, m_wood, bevel=0.004)
    # 围裙板
    mb.box(-hw + 0.05, hw - 0.05, -hd + 0.02, -hd + 0.045, th - 0.13, th - 0.045, m_wood)
    mb.box(-hw + 0.05, hw - 0.05, hd - 0.045, hd - 0.02, th - 0.13, th - 0.045, m_wood)
    # 四条方腿 + 底层隔板
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            lx = sx * (hw - 0.06)
            ly = sy * (hd - 0.05)
            mb.box(lx - 0.026, lx + 0.026, ly - 0.026, ly + 0.026, 0.0, th - 0.045, m_wood, bevel=0.003)
    mb.box(-hw + 0.06, hw - 0.06, -hd + 0.05, hd - 0.05, 0.22, 0.25, m_wood)
    # 素白挽布垂帘（垂挂在条案正前方）
    mb.box(-0.34, 0.34, -hd - 0.008, hd - 0.01, th + 0.001, th + 0.008, m_cloth)
    mb.box(-0.34, 0.34, -hd - 0.012, -hd - 0.002, 0.30, th + 0.004, m_cloth)

    # 案面正中后方：蒙尘黑框无面遗像（微后仰，带背面撑脚）
    pz0, pz1 = th + 0.01, th + 0.56
    py = 0.08
    mb.box(-0.20, 0.20, py - 0.018, py + 0.018, pz0, pz1, m_frame, bevel=0.004, rot=(-0.10, 0.0, 0.0), pivot=(0.0, py, pz0))
    # 显式 UV 正面遗像贴花面（正面朝 -Y，逆时针 bl -> br -> tr -> tl）
    # 绕 x 轴倾斜 -0.10 rad，手动计算顶/底 y 偏移
    dy_top = math.sin(0.10) * 0.47
    mb.decal_quad(
        (-0.165, py - 0.021, pz0 + 0.04),
        (0.165, py - 0.021, pz0 + 0.04),
        (0.165, py - 0.021 + dy_top, pz1 - 0.04),
        (-0.165, py - 0.021 + dy_top, pz1 - 0.04),
        m_photo,
    )
    # 遗像顶部缠黑纱缎带
    mb.box(-0.205, 0.205, py + dy_top - 0.026, py + dy_top + 0.024, pz1 - 0.035, pz1 + 0.018, m_frame)
    mb.box(-0.215, -0.185, py - 0.024, py + 0.024, pz0 + 0.16, pz1, m_frame)
    mb.box(0.185, 0.215, py - 0.024, py + 0.024, pz0 + 0.16, pz1, m_frame)

    # 案面前中：三足积灰小香炉 + 三根燃尽歪斜香柱
    inc_y = -0.07
    mb.lathe(
        (0.0, inc_y, th + 0.008),
        [(0.01, 0.0), (0.055, 0.0), (0.075, 0.045), (0.068, 0.095), (0.078, 0.105), (0.062, 0.105), (0.056, 0.08)],
        m_bronze,
        segs=18,
    )
    for ix, iy, ir in [(-0.02, -0.005, (0.12, -0.08, 0.0)), (0.0, 0.008, (-0.05, 0.04, 0.0)), (0.022, -0.008, (0.10, 0.18, 0.0))]:
        mb.cyl((ix, inc_y + iy, th + 0.155), "z", 0.0035, 0.15, m_paper, segs=6, rot_euler=ir)

    # 左烛台（竖立残白蜡）与右烛台（倒伏歪斜白蜡）
    for sx, fallen in [(-0.34, False), (0.34, True)]:
        mb.lathe((sx, -0.06, th + 0.008), [(0.052, 0.0), (0.045, 0.014), (0.016, 0.025), (0.014, 0.09), (0.036, 0.10), (0.032, 0.112)], m_bronze, segs=14)
        if not fallen:
            mb.cyl((sx, -0.06, th + 0.175), "z", 0.014, 0.13, m_wax, segs=10)
            mb.cyl((sx, -0.06, th + 0.245), "z", 0.002, 0.018, m_frame, segs=6)
        else:
            mb.cyl((sx + 0.045, -0.09, th + 0.022), "x", 0.013, 0.125, m_wax, segs=10, rot_euler=(0.0, 0.0, 0.42))

    # 条案下层隔板：一叠捆绳黄表纸 + 散落纸钱
    mb.box(-0.38, -0.10, -0.14, 0.10, 0.252, 0.37, m_paper, bevel=0.004)
    mb.box(0.08, 0.34, -0.11, 0.09, 0.252, 0.33, m_paper, bevel=0.004, rot=(0.0, 0.0, 0.12))

    obj = mb.finish("prop_401_inner_altar_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 7. 道具 3: 402 蜂窝煤木板条箱 + 双层 12 孔蜂窝煤柱 + 铁火钳 + 煤灰铲
# =============================================================================
def build_402_coal_crate(blockout=False):
    if blockout:
        m_wood = pbr("BO_CrateWood", (0.36, 0.26, 0.16), rough=0.88)
        m_iron = pbr("BO_Iron", (0.16, 0.15, 0.15), rough=0.74, metal=0.65)
        m_briq = pbr("BO_Briq", (0.14, 0.14, 0.145), rough=0.95)
        m_briq_top = pbr("BO_BriqTop", (0.16, 0.16, 0.165), rough=0.95)
    else:
        wbc, wr, wnrm = gen_peeling_wood("402_CrateWood", 4031, (0.28, 0.20, 0.12), (0.44, 0.33, 0.20), (0.36, 0.28, 0.18), peel_amt=0.40)
        m_wood = pbr("MAT_402_CrateWood", rough=0.88, bc=wbc, rimg=wr, nimg=wnrm, nstrength=0.95)
        ibc, ir, inrm = gen_rusted_metal("402_IronTools", 4032, (0.16, 0.16, 0.17), rust_amt=0.58)
        m_iron = pbr("MAT_402_IronTools", rough=0.72, metal=0.65, bc=ibc, rimg=ir, nimg=inrm)
        tbc, tr, tnrm = gen_briquette_top("402_BriqTop", 4033)
        m_briq_top = pbr("MAT_402_BriqTop", rough=0.96, bc=tbc, rimg=tr, nimg=tnrm, nstrength=1.0)
        m_briq = pbr("MAT_402_BriqSide", (0.052, 0.052, 0.056), rough=0.96)

    mb = MB([m_wood, m_iron, m_briq, m_briq_top], uv_scale=1.5)

    # 粗木板蜂窝煤箱（主体 W=0.76m, D=0.46m, H=0.46m，板条间留缝隙）
    cw, cd, ch = 0.76, 0.46, 0.46
    hw, hd = cw * 0.5, cd * 0.5
    # 底板与垫脚条
    mb.box(-hw, hw, -hd, hd, 0.03, 0.055, m_wood)
    for lx in (-hw + 0.06, 0.0, hw - 0.06):
        mb.box(lx - 0.025, lx + 0.025, -hd + 0.01, hd - 0.01, 0.0, 0.03, m_wood)
    # 四角立柱
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            mb.box(sx * (hw - 0.025) - 0.022, sx * (hw - 0.025) + 0.022, sy * (hd - 0.025) - 0.022, sy * (hd - 0.025) + 0.022, 0.03, ch, m_wood)
    # 四面留缝木板条（三层横板，缝隙明显）
    for z0, z1 in [(0.065, 0.18), (0.20, 0.315), (0.335, 0.45)]:
        mb.box(-hw, hw, -hd, -hd + 0.022, z0, z1, m_wood, bevel=0.002)
        mb.box(-hw, hw, hd - 0.022, hd, z0, z1, m_wood, bevel=0.002)
        mb.box(-hw, -hw + 0.022, -hd + 0.02, hd - 0.02, z0, z1, m_wood, bevel=0.002)
        mb.box(hw - 0.022, hw, -hd + 0.02, hd - 0.02, z0, z1, m_wood, bevel=0.002)
    # 四角锈铁包角件
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            for zc in (0.12, 0.39):
                mb.box(sx * (hw - 0.018) - 0.026, sx * (hw - 0.018) + 0.026, sy * (hd - 0.018) - 0.026, sy * (hd - 0.018) + 0.026, zc - 0.02, zc + 0.02, m_iron)

    # 箱内两层码齐的 12 孔蜂窝煤圆柱（每块直径 0.128m、高 0.105m）
    br_r = 0.064
    br_h = 0.105
    cols_x = [-0.26, -0.13, 0.0, 0.13, 0.26]
    rows_y = [-0.125, 0.01, 0.14]
    for iz in range(4):
        zc = 0.056 + iz * (br_h + 0.002) + br_h * 0.5
        for ix, bx in enumerate(cols_x):
            for iy, by in enumerate(rows_y):
                # 顶层做缺口层次感（像刚取过几块）
                if iz == 3 and (ix >= 3 and iy == 0):
                    continue
                if iz == 3 and ix == 4 and iy == 1:
                    continue
                jit_x = ((ix * 7 + iy * 13 + iz * 5) % 5 - 2) * 0.002
                mb.cyl((bx + jit_x, by, zc), "z", br_r, br_h, m_briq, segs=12)
                if iz == 3 or (iz == 2 and ((ix >= 3 and iy == 0) or (ix == 4 and iy == 1))):
                    mb.disc_uv((bx + jit_x, by, zc + br_h * 0.5 + 0.0015), br_r * 0.98, m_briq_top, segs=14, axis="z")

    # 顶层上面歪摆一块取出的蜂窝煤 + 箱前左地面放一块（紧凑收在 <=0.90m 宽度内）
    mb.cyl((0.17, -0.08, 0.505), "z", br_r, br_h, m_briq, segs=12, rot_euler=(0.14, -0.18, 0.3))
    mb.disc_uv((0.17 - 0.009, -0.08 - 0.007, 0.558), br_r * 0.96, m_briq_top, segs=14, axis="z")
    mb.cyl((-0.34, -0.26, 0.053), "z", br_r, br_h, m_briq, segs=12)
    mb.disc_uv((-0.34, -0.26, 0.106), br_r * 0.98, m_briq_top, segs=14, axis="z")

    # 挂在箱前右沿的锈黑铁火钳
    mb.tube_path([(0.24, -hd - 0.025, 0.49), (0.31, -hd - 0.032, 0.25), (0.34, -hd - 0.036, 0.05)], 0.007, m_iron, segs=7)
    mb.tube_path([(0.24, -hd - 0.025, 0.49), (0.28, -hd - 0.032, 0.25), (0.29, -hd - 0.036, 0.05)], 0.007, m_iron, segs=7)
    # 靠在箱右侧的煤灰铁铲
    mb.cyl((hw + 0.048, 0.02, 0.31), "z", 0.011, 0.54, m_wood, segs=8, rot_euler=(0.06, -0.16, 0.0))
    mb.box(hw + 0.04, hw + 0.095, -0.055, 0.095, 0.015, 0.14, m_iron, rot=(0.06, -0.16, 0.0))

    obj = mb.finish("prop_402_coal_crate_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 8. 道具 4: 403 断电套间圆茶几 + 90 年代双头消防应急灯 + 黑胶布 + 蜡烛碟
# =============================================================================
def build_403_emergency_lamp(blockout=False):
    if blockout:
        m_wood = pbr("BO_TableWood", (0.28, 0.17, 0.10), rough=0.78)
        m_body = pbr("BO_LampBody", (0.74, 0.74, 0.68), rough=0.52, metal=0.25)
        m_panel = pbr("BO_Panel", (0.72, 0.70, 0.64), rough=0.50)
        m_dark = pbr("BO_Dark", (0.12, 0.12, 0.13), rough=0.58, metal=0.4)
        m_red_led = pbr("BO_RedLED", (0.9, 0.1, 0.06), rough=0.25, emit=(1.0, 0.14, 0.08), emit_str=2.2)
        m_bulb = pbr("BO_Bulb", (0.95, 0.86, 0.58), rough=0.18, emit=(1.0, 0.78, 0.38), emit_str=1.35)
        m_porcelain = pbr("BO_Dish", (0.82, 0.80, 0.75), rough=0.30)
        m_wax = pbr("BO_Wax", (0.86, 0.83, 0.74), rough=0.48)
    else:
        wbc, wr, wnrm = gen_peeling_wood("403_TableWood", 4041, (0.20, 0.12, 0.07), (0.34, 0.21, 0.12), (0.42, 0.32, 0.20), peel_amt=0.28)
        m_wood = pbr("MAT_403_TableWood", rough=0.78, bc=wbc, rimg=wr, nimg=wnrm, nstrength=0.8)
        bbc, br, bnrm = gen_rusted_metal("403_LampShell", 4042, (0.74, 0.74, 0.67), rust_amt=0.22)
        m_body = pbr("MAT_403_LampShell", rough=0.48, metal=0.25, bc=bbc, rimg=br, nimg=bnrm)
        pimg = gen_emergency_panel_tex("403_LampPanel", 4043)
        m_panel = pbr("MAT_403_LampPanel", rough=0.45, metal=0.15, bc=pimg)
        m_dark = pbr("MAT_403_DarkPlastic", (0.11, 0.11, 0.12), rough=0.55, metal=0.25)
        m_red_led = pbr("MAT_403_RedAlarmLED", (0.92, 0.12, 0.08), rough=0.22, emit=(1.0, 0.12, 0.06), emit_str=2.4)
        m_bulb = pbr("MAT_403_WarmBulb", (0.95, 0.86, 0.56), rough=0.18, emit=(1.0, 0.78, 0.36), emit_str=1.4)
        m_porcelain = pbr("MAT_403_Dish", (0.80, 0.78, 0.72), rough=0.28)
        m_wax = pbr("MAT_403_Wax", (0.86, 0.82, 0.72), rough=0.48)

    mb = MB([m_wood, m_body, m_panel, m_dark, m_red_led, m_bulb, m_porcelain, m_wax], uv_scale=1.5)

    # 90 年代圆木矮茶几（直径 0.72m，高 0.44m）
    th = 0.44
    mb.cyl((0.0, 0.0, th - 0.016), "z", 0.355, 0.032, m_wood, segs=24)
    mb.cyl((0.0, 0.0, th - 0.052), "z", 0.31, 0.04, m_wood, segs=20)
    mb.cyl((0.0, 0.0, 0.15), "z", 0.23, 0.022, m_wood, segs=18)
    for k in range(4):
        ang = math.radians(k * 90.0 + 45.0)
        ca, sa = math.cos(ang), math.sin(ang)
        mb.cyl((ca * 0.25, sa * 0.25, (th - 0.03) * 0.5), "z", 0.022, th - 0.03, m_wood, segs=10, r2=0.017)

    # 桌面核心：90 年代双头手提消防应急灯（偏左后，面朝 -Y 正面）
    lx, ly, lz = -0.05, 0.03, th
    bw, bd, bh = 0.27, 0.11, 0.21
    mb.box(lx - bw * 0.5, lx + bw * 0.5, ly - bd * 0.5, ly + bd * 0.5, lz, lz + bh, m_body, bevel=0.008)
    # 正面铭牌贴花（-Y 面）
    mb.decal_quad(
        (lx - bw * 0.46, ly - bd * 0.5 - 0.002, lz + 0.018),
        (lx + bw * 0.46, ly - bd * 0.5 - 0.002, lz + 0.018),
        (lx + bw * 0.46, ly - bd * 0.5 - 0.002, lz + bh - 0.018),
        (lx - bw * 0.46, ly - bd * 0.5 - 0.002, lz + bh - 0.018),
        m_panel,
    )
    # 醒目凸起红告警指示灯珠（呼应 403「唯一红灯亮着」）
    mb.sphere((lx + 0.045, ly - bd * 0.5 - 0.007, lz + 0.105), 0.011, m_red_led, u_segs=10, v_segs=8)
    # 顶部金属提手
    mb.tube_path(
        [
            (lx - 0.075, ly, lz + bh),
            (lx - 0.075, ly, lz + bh + 0.055),
            (lx + 0.075, ly, lz + bh + 0.055),
            (lx + 0.075, ly, lz + bh),
        ],
        0.008,
        m_dark,
        segs=8,
    )
    # 左右两只经典“猫耳朵”圆灯杯（左灯亮微弱暖黄残光，右灯垂头熄灭破损）
    for sx, tilt_x, lit in [(-0.088, -0.25, True), (0.088, 0.42, False)]:
        hx, hy, hz = lx + sx, ly, lz + bh + 0.068
        mb.cyl((hx, hy, lz + bh + 0.025), "z", 0.012, 0.05, m_dark, segs=8)
        mb.cyl((hx, hy, hz), "y", 0.050, 0.078, m_body, segs=16, r2=0.032, rot_euler=(tilt_x, 0.0, sx * 1.4))
        lens_mat = m_bulb if lit else m_dark
        mb.disc_uv((hx, hy - 0.040, hz - math.sin(tilt_x) * 0.038), 0.042, lens_mat, segs=14, axis="-y")

    # 应急灯侧面垂落一截剪断的黑电源线
    mb.tube_path(
        [
            (lx - bw * 0.5, ly, lz + 0.04),
            (lx - bw * 0.5 - 0.06, ly - 0.04, lz + 0.01),
            (lx - bw * 0.5 - 0.10, ly - 0.10, lz - 0.06),
            (lx - bw * 0.5 - 0.11, ly - 0.11, lz - 0.18),
        ],
        0.0055,
        m_dark,
        segs=6,
    )

    # 茶几右前：白瓷碟 + 半截融化白蜡烛 + 黑电工胶布卷 + 螺丝刀
    dx, dy = 0.17, -0.11
    mb.lathe((dx, dy, th), [(0.045, 0.0), (0.068, 0.014), (0.064, 0.018), (0.040, 0.006)], m_porcelain, segs=16)
    mb.cyl((dx, dy, th + 0.052), "z", 0.014, 0.095, m_wax, segs=10)
    mb.cyl((dx, dy, th + 0.105), "z", 0.002, 0.015, m_dark, segs=6)
    # 黑胶布卷
    mb.lathe((0.06, -0.20, th), [(0.026, 0.0), (0.042, 0.0), (0.042, 0.022), (0.026, 0.022)], m_dark, segs=14, cap_bot=False, cap_top=False)
    # 螺丝刀
    mb.cyl((0.18, 0.08, th + 0.012), "x", 0.011, 0.09, m_red_led if blockout else pbr("MAT_403_DriverHandle", (0.68, 0.18, 0.10), rough=0.45), segs=8, rot_euler=(0.0, 0.0, -0.55))
    mb.cyl((0.09, 0.13, th + 0.012), "x", 0.0035, 0.12, m_body, segs=6, rot_euler=(0.0, 0.0, -0.55))

    obj = mb.finish("prop_403_emergency_lamp_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 9. 道具 5: 405 断头民俗纸人立像（竹骨底座 + 彩纸长袍 + 齐颈斜斩空心颈腔 + 焦边撕裂红领 + 青竹篾断茬 + 前伸纸手）
# =============================================================================
def build_405_paper_effigy(blockout=False):
    if blockout:
        m_bamboo = pbr("BO_Bamboo", (0.58, 0.48, 0.28), rough=0.82)
        m_robe = pbr("BO_Robe", (0.18, 0.30, 0.42), rough=0.90)
        m_trim = pbr("BO_Trim", (0.64, 0.16, 0.14), rough=0.88)
        m_paper_w = pbr("BO_PaperW", (0.86, 0.84, 0.78), rough=0.92)
        m_shoe = pbr("BO_Shoe", (0.06, 0.06, 0.07), rough=0.88)
        m_charred = pbr("BO_Charred", (0.18, 0.05, 0.04), rough=0.95)
        m_green_b = pbr("BO_GreenBamboo", (0.28, 0.40, 0.18), rough=0.78)
        m_cavity = pbr("BO_Cavity", (0.012, 0.010, 0.010), rough=0.98)
    else:
        wbc, wr, wnrm = gen_peeling_wood("405_Bamboo", 4051, (0.48, 0.39, 0.20), (0.66, 0.56, 0.32), (0.56, 0.46, 0.26), peel_amt=0.15, damp_bot=False)
        m_bamboo = pbr("MAT_405_Bamboo", rough=0.78, bc=wbc, rimg=wr, nimg=wnrm)
        rbc, rr, rnrm = gen_crepe_paper("405_PaperRobe", 4052, (0.16, 0.28, 0.40), accent_col=(0.66, 0.52, 0.22), grime_amt=0.35)
        m_robe = pbr("MAT_405_PaperRobe", rough=0.90, bc=rbc, rimg=rr, nimg=rnrm)
        tbc, tr, tnrm = gen_crepe_paper("405_RedTrim", 4053, (0.64, 0.14, 0.12), accent_col=(0.78, 0.62, 0.24), grime_amt=0.28)
        m_trim = pbr("MAT_405_RedTrim", rough=0.88, bc=tbc, rimg=tr, nimg=tnrm)
        pbc, pr, pnrm = gen_crepe_paper("405_WhitePaper", 4054, (0.85, 0.83, 0.76), grime_amt=0.30)
        m_paper_w = pbr("MAT_405_WhitePaper", rough=0.92, bc=pbc, rimg=pr, nimg=pnrm)
        m_shoe = pbr("MAT_405_PaperHair", (0.05, 0.05, 0.06), rough=0.88)
        cbc, cr, cnrm = gen_charred_red_paper_tex("405_CharredCollar", 4055)
        m_charred = pbr("MAT_405_CharredCollar", rough=0.94, bc=cbc, rimg=cr, nimg=cnrm, nstrength=0.9)
        gbc, gr, gnrm = gen_green_bamboo_tex("405_GreenBamboo", 4056)
        m_green_b = pbr("MAT_405_GreenBamboo", rough=0.76, bc=gbc, rimg=gr, nimg=gnrm, nstrength=0.85)
        m_cavity = pbr("MAT_405_HollowNeck", (0.012, 0.010, 0.010), rough=0.98)

    mb = MB([m_bamboo, m_robe, m_trim, m_paper_w, m_shoe, m_charred, m_green_b, m_cavity], uv_scale=1.6)

    # 1. 竹篾十字支撑底座 + 露出裙底的两根竹腿骨架 + 纸糊黑布鞋
    mb.box(-0.24, 0.24, -0.025, 0.025, 0.0, 0.026, m_bamboo)
    mb.box(-0.025, 0.025, -0.22, 0.22, 0.0, 0.026, m_bamboo)
    for sx in (-0.09, 0.09):
        mb.cyl((sx, 0.0, 0.18), "z", 0.012, 0.34, m_bamboo, segs=8)
        mb.box(sx - 0.036, sx + 0.036, -0.13, 0.04, 0.012, 0.075, m_shoe, bevel=0.008)
        mb.box(sx - 0.038, sx + 0.038, -0.132, 0.042, 0.008, 0.024, m_paper_w)

    # 2. 纸糊直筒中式长袍躯干（顶口留空不封盖，承接深暗中空颈腔）
    robe_profile = [
        (0.22, 0.16),
        (0.20, 0.48),
        (0.165, 0.88),
        (0.175, 1.18),
        (0.195, 1.32),
        (0.112, 1.365),
        (0.068, 1.368),
    ]
    mb.lathe((0.0, 0.0, 0.0), robe_profile, m_robe, segs=12, cap_top=False)

    # 红底金纹下摆花边、腰带与正面垂落腰带飘带
    mb.lathe((0.0, 0.0, 0.0), [(0.225, 0.16), (0.218, 0.24), (0.210, 0.24), (0.216, 0.16)], m_trim, segs=12, cap_bot=False, cap_top=False)
    mb.lathe((0.0, 0.0, 0.0), [(0.173, 0.85), (0.173, 0.93), (0.162, 0.93), (0.162, 0.85)], m_trim, segs=12, cap_bot=False, cap_top=False)
    mb.box(-0.042, 0.042, -0.195, -0.175, 0.36, 0.88, m_trim)

    # 胸肩红底金纹云肩（四块严丝合缝环绕无重叠，正中留出 r~0.064 空洞绝不遮挡中空颈腔）
    mb.box(-0.18, 0.18, -0.18, -0.064, 1.24, 1.36, m_trim, bevel=0.010)
    mb.box(-0.18, 0.18, 0.064, 0.16, 1.24, 1.36, m_trim, bevel=0.010)
    mb.box(-0.18, -0.064, -0.064, 0.064, 1.24, 1.36, m_trim, bevel=0.010)
    mb.box(0.064, 0.18, -0.064, 0.064, 1.24, 1.36, m_trim, bevel=0.010)

    # 3. 双肩与微微前伸的纸袖 + 惨白纸手（仿佛刚松开或正攥着 401 里屋钥匙）
    for sx in (-1.0, 1.0):
        mb.tube_path(
            [
                (sx * 0.20, 0.0, 1.31),
                (sx * 0.24, -0.05, 1.04),
                (sx * 0.16, -0.22, 0.98),
            ],
            [0.062, 0.068, 0.058],
            m_robe,
            segs=8,
        )
        mb.cyl((sx * 0.155, -0.23, 0.98), "y", 0.062, 0.036, m_trim, segs=10)
        mb.box(sx * 0.155 - 0.032, sx * 0.155 + 0.032, -0.315, -0.230, 0.962, 0.996, m_paper_w, bevel=0.004)
        mb.box(sx * 0.155 - 0.028, sx * 0.155 + 0.028, -0.345, -0.310, 0.966, 0.986, m_paper_w)

    # 4. 齐颈斜斩：封闭流形厚壁撕裂焦边红纸领口 + 深暗中空颈腔（无残头！）
    def add_slanted_hollow_neck():
        bm = mb.bm
        mb.nbox += 1
        bid = mb.nbox
        mi_trim = mb.mi(m_trim)
        mi_char = mb.mi(m_charred)
        mi_cav = mb.mi(m_cavity)

        segs = 18
        r_out_base = 0.076
        r_in = 0.060
        r_pit = 0.048
        jag_pattern = [
            -0.005, 0.008, -0.004, 0.011, 0.002, -0.007,
            0.012, 0.003, -0.005, 0.009, -0.003, 0.010,
            -0.006, 0.007, 0.001, -0.006, 0.009, -0.002,
        ]
        flare_pattern = [
            0.004, 0.011, 0.002, 0.014, 0.006, 0.003,
            0.012, 0.005, 0.003, 0.010, 0.004, 0.013,
            0.002, 0.009, 0.005, 0.002, 0.011, 0.005,
        ]

        ring_ext_bot = []
        ring_ext_mid = []
        ring_rim_out = []
        ring_rim_in = []
        ring_cav_bot = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            # ang=0 -> 正面 -Y；斜斩面左前低 (~1.368m)、右后高 (~1.408m)，从正面即可一眼窥见黑洞颈腔
            ux, uy = math.sin(ang), -math.cos(ang)
            z_cut = 1.388 - 0.016 * math.cos(ang) + 0.013 * math.sin(ang)
            jag = jag_pattern[s]
            fl = flare_pattern[s]
            ring_ext_bot.append(bm.verts.new(Vector((ux * r_out_base, uy * r_out_base, 1.344))))
            ring_ext_mid.append(bm.verts.new(Vector((ux * (r_out_base + 0.002), uy * (r_out_base + 0.002), z_cut - 0.016))))
            ring_rim_out.append(bm.verts.new(Vector((ux * (r_out_base + fl), uy * (r_out_base + fl), z_cut + jag))))
            ring_rim_in.append(bm.verts.new(Vector((ux * r_in, uy * r_in, z_cut + jag * 0.45 - 0.005))))
            ring_cav_bot.append(bm.verts.new(Vector((ux * r_pit, uy * r_pit, 1.215))))

        def add_strip(r0, r1, mi, v0, v1, smooth=True):
            for s in range(segs):
                sn = (s + 1) % segs
                u0, u1 = s / segs, (s + 1) / segs
                f = bm.faces.new([r0[s], r0[sn], r1[sn], r1[s]])
                f.material_index = mi
                f[mb.lbox] = bid
                f.smooth = smooth
                for lp, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                    lp[mb.uvl].uv = uv

        # 封闭流形外壳：底封盖 -> 外下红领 -> 外上焦边撕裂领 -> 焦边断口顶缘 -> 深暗内壁 -> 腔底封盖
        add_strip(ring_ext_bot, ring_ext_mid, mi_trim, 0.0, 0.35, smooth=True)
        add_strip(ring_ext_mid, ring_rim_out, mi_char, 0.32, 0.94, smooth=False)
        add_strip(ring_rim_out, ring_rim_in, mi_char, 0.78, 0.98, smooth=False)
        add_strip(ring_rim_in, ring_cav_bot, mi_cav, 0.0, 1.0, smooth=True)

        f_cav_floor = bm.faces.new(ring_cav_bot)
        f_cav_floor.material_index = mi_cav
        f_cav_floor[mb.lbox] = bid
        f_cav_floor.smooth = False
        for lp in f_cav_floor.loops:
            lp[mb.uvl].uv = (0.5, 0.5)

        f_ext_floor = bm.faces.new(list(reversed(ring_ext_bot)))
        f_ext_floor.material_index = mi_cav
        f_ext_floor[mb.lbox] = bid
        f_ext_floor.smooth = False
        for lp in f_ext_floor.loops:
            lp[mb.uvl].uv = (0.5, 0.5)

        mb.explicit_uv.add(bid)

    add_slanted_hollow_neck()

    # 领口四周一圈不规则外翻/撕裂焦边纸片（实心薄片杜绝背面剔除）
    torn_flaps = [
        # (ang_deg, z_base, width, height, tilt_out, twist)
        (-18, 1.368, 0.022, 0.024, 0.52, 0.14),
        (16, 1.372, 0.024, 0.028, 0.42, -0.18),
        (52, 1.384, 0.020, 0.025, 0.36, 0.22),
        (94, 1.396, 0.026, 0.030, 0.30, -0.12),
        (138, 1.404, 0.022, 0.026, 0.26, 0.16),
        (182, 1.402, 0.025, 0.028, 0.32, -0.20),
        (228, 1.390, 0.021, 0.024, 0.44, 0.18),
        (274, 1.376, 0.024, 0.026, 0.48, -0.14),
        (314, 1.370, 0.019, 0.022, 0.56, 0.10),
    ]
    for ang_deg, zb, fw, fh, tilt_out, twist in torn_flaps:
        ang = math.radians(ang_deg)
        ux, uy = math.sin(ang), -math.cos(ang)
        r_f = 0.078
        px, py = ux * r_f, uy * r_f
        # 以领口根部为支点向外撕裂翻卷
        mb.box(
            px - fw * 0.5,
            px + fw * 0.5,
            py - 0.0022,
            py + 0.0022,
            zb - 0.004,
            zb + fh,
            m_charred,
            rot=(tilt_out, twist, ang),
            pivot=(px, py, zb),
            fit=(0.0, 1.0, 0.25, 0.98),
        )

    # 5. 从深暗中空颈腔斜插出 3 根断茬长短不一的青竹篾骨条 + 腔内横撑断篾
    def add_bamboo_splinter(p0, p1, width, thick, twist_ang, tip_len, mat):
        """构建扁平青竹篾条，顶部带不对称斜劈尖刺断茬。"""
        bm = mb.bm
        mb.nbox += 1
        bid = mb.nbox
        mi = mb.mi(mat)

        a = Vector(p0)
        b = Vector(p1)
        d = b - a
        axis_z = d.normalized()
        ref = Vector((0.0, 1.0, 0.0)) if abs(axis_z.y) < 0.85 else Vector((1.0, 0.0, 0.0))
        u_dir = axis_z.cross(ref).normalized()
        v_dir = axis_z.cross(u_dir).normalized()
        ct, st = math.cos(twist_ang), math.sin(twist_ang)
        w_vec = (u_dir * ct + v_dir * st) * (width * 0.5)
        t_vec = (-u_dir * st + v_dir * ct) * (thick * 0.5)

        # 三层截面：底根部 -> 断茬起始 -> 尖斜劈断端
        ring0 = [
            bm.verts.new(a - w_vec - t_vec),
            bm.verts.new(a + w_vec - t_vec),
            bm.verts.new(a + w_vec + t_vec),
            bm.verts.new(a - w_vec + t_vec),
        ]
        # 断茬一侧高一侧低，形成利落斜劈断口
        ring1 = [
            bm.verts.new(b - w_vec - t_vec - axis_z * (tip_len * 0.35)),
            bm.verts.new(b + w_vec - t_vec + axis_z * (tip_len * 0.20)),
            bm.verts.new(b + w_vec + t_vec + axis_z * (tip_len * 0.20)),
            bm.verts.new(b - w_vec + t_vec - axis_z * (tip_len * 0.35)),
        ]
        tip_center = b + w_vec * 0.55 + axis_z * tip_len
        ring2 = [
            bm.verts.new(tip_center - w_vec * 0.16 - t_vec * 0.35),
            bm.verts.new(tip_center + w_vec * 0.16 - t_vec * 0.35),
            bm.verts.new(tip_center + w_vec * 0.16 + t_vec * 0.35),
            bm.verts.new(tip_center - w_vec * 0.16 + t_vec * 0.35),
        ]

        def link_quads(r_lo, r_hi, v_lo, v_hi):
            for k in range(4):
                kn = (k + 1) % 4
                f = bm.faces.new([r_lo[k], r_lo[kn], r_hi[kn], r_hi[k]])
                f.material_index = mi
                f[mb.lbox] = bid
                f.smooth = False
                u0, u1 = k * 0.25, (k + 1) * 0.25
                for lp, uv in zip(f.loops, [(u0, v_lo), (u1, v_lo), (u1, v_hi), (u0, v_hi)]):
                    lp[mb.uvl].uv = uv

        link_quads(ring0, ring1, 0.0, 0.78)
        link_quads(ring1, ring2, 0.78, 1.0)
        f_bot = bm.faces.new(list(reversed(ring0)))
        f_bot.material_index = mi
        f_bot[mb.lbox] = bid
        for lp in f_bot.loops:
            lp[mb.uvl].uv = (0.5, 0.0)
        f_top = bm.faces.new(ring2)
        f_top.material_index = mi
        f_top[mb.lbox] = bid
        for lp in f_top.loops:
            lp[mb.uvl].uv = (0.5, 1.0)
        mb.explicit_uv.add(bid)

    # 主脊青竹篾（最高，自颈腔右后斜刺向右前上方，总高约 1.46m）
    add_bamboo_splinter((0.005, 0.024, 1.235), (0.026, -0.004, 1.434), width=0.016, thick=0.0050, twist_ang=0.35, tip_len=0.026, mat=m_green_b)
    # 左侧次竹篾（中等高度，向左前斜翘，劈裂断口）
    add_bamboo_splinter((-0.020, 0.010, 1.240), (-0.040, -0.016, 1.410), width=0.013, thick=0.0044, twist_ang=-0.65, tip_len=0.022, mat=m_green_b)
    # 前右短断篾（最短，斜探出焦边撕裂前领口）
    add_bamboo_splinter((0.020, -0.014, 1.250), (0.008, -0.034, 1.390), width=0.011, thick=0.0040, twist_ang=1.10, tip_len=0.018, mat=m_green_b)
    # 颈腔内部横撑竹骨（隐约在黑洞颈腔内承接脊骨，强化竹扎纸人结构）
    add_bamboo_splinter((-0.050, 0.014, 1.334), (0.050, -0.012, 1.346), width=0.0085, thick=0.0036, twist_ang=0.0, tip_len=0.004, mat=m_green_b)

    obj = mb.finish("prop_405_paper_effigy_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 10. 道具 6: 405 纸扎工作台 + 竹篾半成品纸楼骨架 + 浆糊碗排刷 + 铁剪刀 + 彩纸卷
# =============================================================================
def build_405_paper_craft_table(blockout=False):
    if blockout:
        m_wood = pbr("BO_Wood", (0.30, 0.20, 0.12), rough=0.84)
        m_bamboo = pbr("BO_Bamboo", (0.58, 0.48, 0.26), rough=0.80)
        m_paper_w = pbr("BO_PaperW", (0.85, 0.82, 0.75), rough=0.92)
        m_paper_r = pbr("BO_PaperR", (0.68, 0.16, 0.14), rough=0.88)
        m_paper_b = pbr("BO_PaperB", (0.20, 0.32, 0.48), rough=0.88)
        m_porcelain = pbr("BO_Bowl", (0.82, 0.80, 0.74), rough=0.30)
        m_iron = pbr("BO_Iron", (0.16, 0.16, 0.17), rough=0.58, metal=0.72)
    else:
        wbc, wr, wnrm = gen_peeling_wood("405_CraftWood", 4061, (0.24, 0.16, 0.09), (0.38, 0.26, 0.15), (0.48, 0.38, 0.25), peel_amt=0.36)
        m_wood = pbr("MAT_405_CraftWood", rough=0.84, bc=wbc, rimg=wr, nimg=wnrm)
        bbc, br, bnrm = gen_peeling_wood("405_CraftBamboo", 4062, (0.50, 0.42, 0.22), (0.68, 0.58, 0.34), (0.58, 0.48, 0.26), peel_amt=0.14, damp_bot=False)
        m_bamboo = pbr("MAT_405_CraftBamboo", rough=0.78, bc=bbc, rimg=br, nimg=bnrm)
        pbc, pr, pnrm = gen_crepe_paper("405_CraftPaperW", 4063, (0.84, 0.82, 0.74), grime_amt=0.32)
        m_paper_w = pbr("MAT_405_CraftPaperW", rough=0.92, bc=pbc, rimg=pr, nimg=pnrm)
        rbc, rr, rnrm = gen_crepe_paper("405_CraftPaperR", 4064, (0.66, 0.14, 0.12), grime_amt=0.25)
        m_paper_r = pbr("MAT_405_CraftPaperR", rough=0.88, bc=rbc, rimg=rr, nimg=rnrm)
        m_paper_b = pbr("MAT_405_CraftPaperB", (0.20, 0.32, 0.48), rough=0.88)
        m_porcelain = pbr("MAT_405_PasteBowl", (0.82, 0.80, 0.74), rough=0.26)
        m_iron = pbr("MAT_405_ScissorsIron", (0.18, 0.18, 0.19), rough=0.52, metal=0.78)

    mb = MB([m_wood, m_bamboo, m_paper_w, m_paper_r, m_paper_b, m_porcelain, m_iron], uv_scale=1.5)

    # 老式木工长案台（W=1.34m, D=0.54m, H=0.78m）
    tw, td, th = 1.34, 0.54, 0.78
    hw, hd = tw * 0.5, td * 0.5
    mb.box(-hw, hw, -hd, hd, th - 0.04, th, m_wood, bevel=0.004)
    mb.box(-hw + 0.06, hw - 0.06, -hd + 0.03, -hd + 0.055, th - 0.12, th - 0.04, m_wood)
    mb.box(-hw + 0.06, hw - 0.06, hd - 0.055, hd - 0.03, th - 0.12, th - 0.04, m_wood)
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            lx = sx * (hw - 0.065)
            ly = sy * (hd - 0.055)
            mb.box(lx - 0.028, lx + 0.028, ly - 0.028, ly + 0.028, 0.0, th - 0.04, m_wood, bevel=0.003)
    # 底层搁条 + 横放成捆青竹篾条
    mb.box(-hw + 0.07, hw - 0.07, -hd + 0.06, hd - 0.06, 0.18, 0.205, m_wood)
    for bi in range(6):
        by = -0.14 + bi * 0.055
        mb.cyl((0.0, by, 0.228 + (bi % 2) * 0.014), "x", 0.011, 1.16, m_bamboo, segs=7)

    # 台面左侧：半成品纸扎小楼房（半边糊白纸红窗，半边裸露竹篾细骨架！）
    hx0, hx1 = -0.56, -0.08
    hy0, hy1 = -0.18, 0.18
    hz0, hz1 = th, th + 0.34
    # 竹篾四柱与顶底横框
    for x in (hx0, hx1):
        for y in (hy0, hy1):
            mb.cyl((x, y, 0.5 * (hz0 + hz1)), "z", 0.006, hz1 - hz0, m_bamboo, segs=6)
    for z in (hz0 + 0.008, hz0 + 0.17, hz1):
        mb.cyl((0.5 * (hx0 + hx1), hy0, z), "x", 0.0055, hx1 - hx0, m_bamboo, segs=6)
        mb.cyl((0.5 * (hx0 + hx1), hy1, z), "x", 0.0055, hx1 - hx0, m_bamboo, segs=6)
        mb.cyl((hx0, 0.5 * (hy0 + hy1), z), "y", 0.0055, hy1 - hy0, m_bamboo, segs=6)
        mb.cyl((hx1, 0.5 * (hy0 + hy1), z), "y", 0.0055, hy1 - hy0, m_bamboo, segs=6)
    # 人字屋顶竹脊
    ridge_z = hz1 + 0.10
    mb.cyl((0.5 * (hx0 + hx1), 0.0, ridge_z), "x", 0.0065, hx1 - hx0 + 0.04, m_bamboo, segs=6)
    for x in (hx0, 0.5 * (hx0 + hx1), hx1):
        mb.tube_path([(x, hy0 - 0.02, hz1 - 0.01), (x, 0.0, ridge_z), (x, hy1 + 0.02, hz1 - 0.01)], 0.005, m_bamboo, segs=6)
    # 仅左半边糊上白纸墙与红纸小窗（右半边留空裸露骨架，一眼看懂「纸扎半成品」）
    mb.box(hx0 + 0.004, hx0 + 0.25, hy0 + 0.002, hy0 + 0.012, hz0 + 0.01, hz1 - 0.005, m_paper_w)
    mb.box(hx0 + 0.002, hx0 + 0.012, hy0 + 0.004, hy1 - 0.004, hz0 + 0.01, hz1 - 0.005, m_paper_w)
    mb.box(hx0 + 0.004, hx0 + 0.25, hy1 - 0.012, hy1 - 0.002, hz0 + 0.01, hz1 - 0.005, m_paper_w)
    # 红纸小窗与小门框
    mb.box(hx0 + 0.06, hx0 + 0.18, hy0 - 0.002, hy0 + 0.006, hz0 + 0.19, hz0 + 0.29, m_paper_r)
    mb.box(hx0 + 0.08, hx0 + 0.16, hy0 - 0.002, hy0 + 0.006, hz0 + 0.012, hz0 + 0.14, m_paper_r)
    # 左侧半片蓝纸屋顶坡
    mb.box(hx0 - 0.015, hx0 + 0.26, -0.20, 0.01, hz1 + 0.035, hz1 + 0.045, m_paper_b, rot=(0.48, 0.0, 0.0), pivot=(hx0 + 0.12, 0.0, ridge_z))

    # 台面中右：白瓷浆糊碗 + 斜插竹柄排刷 + 老黑铁大剪刀
    mb.lathe((0.14, -0.04, th), [(0.045, 0.0), (0.072, 0.055), (0.066, 0.058), (0.052, 0.025)], m_porcelain, segs=16)
    mb.disc_uv((0.14, -0.04, th + 0.042), 0.060, m_paper_w, segs=14, axis="z")
    mb.cyl((0.18, -0.02, th + 0.11), "z", 0.008, 0.18, m_bamboo, segs=8, rot_euler=(0.15, -0.45, 0.2))
    # 大剪刀（张开交错两刃）
    mb.box(0.06, 0.24, -0.175, -0.155, th + 0.002, th + 0.009, m_iron, rot=(0.0, 0.0, 0.22))
    mb.box(0.06, 0.24, -0.175, -0.155, th + 0.009, th + 0.016, m_iron, rot=(0.0, 0.0, -0.18))

    # 台面最右：红、白、蓝三卷皱纹彩纸筒 + 剪剩碎纸片
    for rx, ry, rr, rm in [(0.42, 0.08, 0.032, m_paper_r), (0.49, 0.05, 0.030, m_paper_w), (0.55, 0.10, 0.030, m_paper_b)]:
        mb.cyl((rx, ry, th + 0.14), "z", rr, 0.28, rm, segs=12)
    mb.box(0.32, 0.56, -0.18, -0.02, th + 0.002, th + 0.008, m_paper_r, rot=(0.0, 0.0, 0.14))
    mb.box(0.36, 0.52, -0.14, -0.04, th + 0.008, th + 0.013, m_paper_w, rot=(0.0, 0.0, -0.26))

    obj = mb.finish("prop_405_paper_craft_table_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 11. 道具 7: 405 白纸「奠」字丧灯笼 + 黑竹骨 + 素白流苏
# =============================================================================
def build_405_white_lantern(blockout=False):
    if blockout:
        m_frame = pbr("BO_Frame", (0.08, 0.08, 0.09), rough=0.65)
        m_paper = pbr("BO_LanternPaper", (0.86, 0.85, 0.78), rough=0.88, emit=(0.74, 0.80, 0.72), emit_str=0.65)
        m_tassel = pbr("BO_Tassel", (0.82, 0.80, 0.74), rough=0.94)
    else:
        m_frame = pbr("MAT_405_LanternFrame", (0.07, 0.07, 0.075), rough=0.62, metal=0.12)
        lbc, lnrm, lem = gen_white_lantern_tex("405_WhiteLantern", 4071)
        m_paper = pbr("MAT_405_WhiteLanternPaper", rough=0.88, bc=lbc, nimg=lnrm, nstrength=0.65, emit_img=lem, emit_str=0.72)
        tbc, tr, tnrm = gen_crepe_paper("405_WhiteTassel", 4072, (0.82, 0.80, 0.74), grime_amt=0.35)
        m_tassel = pbr("MAT_405_WhiteTassel", rough=0.94, bc=tbc, rimg=tr, nimg=tnrm)

    mb = MB([m_frame, m_paper, m_tassel], uv_scale=1.6)

    # 底部垂落三股灰白纸条流苏（z=0.0..0.155）
    for tx, ty, th_len in [(0.0, 0.0, 0.155), (-0.032, 0.015, 0.135), (0.032, -0.015, 0.140)]:
        mb.box(tx - 0.012, tx + 0.012, ty - 0.004, ty + 0.004, 0.155 - th_len, 0.155, m_tassel)

    # 下黑木灯底盖（z=0.155..0.185）
    mb.cyl((0.0, 0.0, 0.170), "z", 0.135, 0.030, m_frame, segs=12)

    # 白宣纸鼓形灯笼主体（uv_cyl=True 确保「奠」字水平清晰不畸变）
    lantern_profile = [
        (0.132, 0.185),
        (0.185, 0.225),
        (0.218, 0.285),
        (0.222, 0.335),
        (0.205, 0.395),
        (0.168, 0.440),
        (0.132, 0.465),
    ]
    mb.lathe((0.0, 0.0, 0.0), lantern_profile, m_paper, segs=16, cap_bot=False, cap_top=False, uv_cyl=True)

    # 外部 4 根黑色竹骨棱条强化剪影
    for k in range(4):
        ang = math.radians(k * 90.0 + 45.0)
        ca, sa = math.cos(ang), math.sin(ang)
        pts = [(ca * (r + 0.006), sa * (r + 0.006), z) for r, z in lantern_profile]
        mb.tube_path(pts, 0.0055, m_frame, segs=6)

    # 上黑木灯顶盖 + 吊环铁杆（总高 <= 0.53m）
    mb.cyl((0.0, 0.0, 0.480), "z", 0.138, 0.030, m_frame, segs=12)
    mb.cyl((0.0, 0.0, 0.512), "z", 0.010, 0.038, m_frame, segs=8)

    obj = mb.finish("prop_405_white_lantern_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 12. 道具 8: 4F 走廊角落烧纸遗留堆（熏黑搪瓷盆 + 受潮纸箱 + 矮木凳 + 残蜡 + 旧蛇皮袋）
# =============================================================================
def build_floor4_corridor_altar(blockout=False):
    if blockout:
        m_box = pbr("BO_Cardboard", (0.46, 0.35, 0.22), rough=0.90)
        m_wood = pbr("BO_Wood", (0.28, 0.18, 0.11), rough=0.84)
        m_enamel = pbr("BO_Enamel", (0.68, 0.66, 0.60), rough=0.40)
        m_ash = pbr("BO_Ash", (0.12, 0.12, 0.12), rough=0.96)
        m_sack = pbr("BO_Sack", (0.52, 0.44, 0.36), rough=0.92)
        m_wax = pbr("BO_Wax", (0.86, 0.84, 0.76), rough=0.48)
    else:
        cbc, cr, cnrm = gen_cardboard_tex("4F_CorrBox", 4081)
        m_box = pbr("MAT_4F_CorrBox", rough=0.90, bc=cbc, rimg=cr, nimg=cnrm)
        wbc, wr, wnrm = gen_peeling_wood("4F_CorrStool", 4082, (0.22, 0.14, 0.08), (0.36, 0.24, 0.14), (0.44, 0.34, 0.22), peel_amt=0.35)
        m_wood = pbr("MAT_4F_CorrStool", rough=0.84, bc=wbc, rimg=wr, nimg=wnrm)
        ebc, er, enrm = gen_rusted_metal("4F_CorrBasin", 4083, (0.68, 0.66, 0.60), rust_col=(0.14, 0.12, 0.10), rust_amt=0.55)
        m_enamel = pbr("MAT_4F_CorrBasin", rough=0.45, metal=0.18, bc=ebc, rimg=er, nimg=enrm)
        abc, ar, anrm, _ = gen_burnt_ash("4F_CorrAsh", 4084, with_embers=False)
        m_ash = pbr("MAT_4F_CorrAsh", rough=0.96, bc=abc, rimg=ar, nimg=anrm)
        sbc, snrm = gen_woven_sack_tex("4F_CorrSack", 4085)
        m_sack = pbr("MAT_4F_CorrSack", rough=0.92, bc=sbc, nimg=snrm)
        m_wax = pbr("MAT_4F_CorrWax", (0.86, 0.83, 0.74), rough=0.48)

    mb = MB([m_box, m_wood, m_enamel, m_ash, m_sack, m_wax], uv_scale=1.35)
    rng = np.random.default_rng(4089)

    # 左侧：两只叠摞受潮「易碎」瓦楞纸箱（箱顶滴着半截残白蜡）
    mb.box(-0.56, -0.10, -0.18, 0.20, 0.0, 0.36, m_box, bevel=0.004, fit=(0.0, 1.0, 0.0, 1.0))
    mb.box(-0.52, -0.14, -0.16, 0.16, 0.36, 0.64, m_box, bevel=0.004, rot=(0.0, 0.0, 0.09), fit=(0.0, 1.0, 0.0, 1.0))
    # 纸箱顶上的半截残白蜡
    mb.cyl((-0.34, -0.05, 0.685), "z", 0.015, 0.09, m_wax, segs=10)
    mb.cyl((-0.31, -0.08, 0.652), "z", 0.012, 0.025, m_wax, segs=8)

    # 中间：靠墙矮木凳 + 凳前熏黑掉瓷烧纸搪瓷盆
    mb.box(-0.04, 0.28, 0.01, 0.22, 0.26, 0.295, m_wood, bevel=0.003)
    for sx in (0.0, 0.24):
        for sy in (0.04, 0.19):
            mb.box(sx - 0.018, sx + 0.018, sy - 0.018, sy + 0.018, 0.0, 0.26, m_wood)
    # 地面熏黑搪瓷盆与灰烬
    mb.lathe(
        (0.11, -0.09, 0.0),
        [(0.01, 0.0), (0.11, 0.0), (0.155, 0.09), (0.168, 0.102), (0.152, 0.102), (0.142, 0.085), (0.10, 0.015)],
        m_enamel,
        segs=18,
    )
    mb.disc_uv((0.11, -0.09, 0.068), 0.132, m_ash, segs=14, axis="z")
    mb.icosphere((0.11, -0.09, 0.072), 0.075, m_ash, subdiv=1, scale=(1.2, 1.1, 0.5), jitter=0.2, rng=rng)

    # 右侧：鼓囊囊的旧红白蓝编织袋（靠墙微歪）
    mb.sphere((0.44, 0.02, 0.26), 0.19, m_sack, u_segs=14, v_segs=10, scale=(0.88, 0.92, 1.48), jitter=0.09, rng=rng)
    mb.cyl((0.44, 0.02, 0.56), "z", 0.07, 0.10, m_sack, segs=10, r2=0.11)

    obj = mb.finish("prop_floor4_corridor_altar_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 13. 主执行流：建模、导出 GLB (<450KB)、精确校验 Y-up 包围盒并合成 4x2 验收图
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
    brain_preview = os.path.join(
        BRAIN_DIR,
        "floor4_props_blockout_preview.png" if blockout else "floor4_props_pbr_preview.png",
    )

    specs = [
        (
            "prop_401_brazier_90s",
            "1 401 JOSS BRAZIER",
            build_401_brazier,
            (0.80, 0.48, 0.80),
            dict(cam_loc=(0.85, -1.25, 0.88), target=(0.0, 0.0, 0.18), floor_z=0.0, wall_y=0.65, key_e=260.0),
        ),
        (
            "prop_401_inner_altar_90s",
            "2 401 INNER ALTAR",
            build_401_inner_altar,
            (1.18, 1.48, 0.48),
            dict(cam_loc=(1.05, -2.35, 1.25), target=(0.0, 0.0, 0.72), floor_z=0.0, wall_y=0.35, key_e=280.0),
        ),
        (
            "prop_402_coal_crate_90s",
            "3 402 COAL CRATE",
            build_402_coal_crate,
            (0.96, 0.64, 0.58),
            dict(cam_loc=(1.02, -1.55, 0.96), target=(0.0, 0.0, 0.28), floor_z=0.0, wall_y=0.45, key_e=270.0),
        ),
        (
            "prop_403_emergency_lamp_90s",
            "4 403 EMERGENCY LAMP",
            build_403_emergency_lamp,
            (0.80, 0.78, 0.74),
            dict(cam_loc=(0.88, -1.45, 0.92), target=(0.0, 0.0, 0.36), floor_z=0.0, wall_y=0.55, key_e=260.0),
        ),
        (
            "prop_405_paper_effigy_90s",
            "5 405 HEADLESS EFFIGY",
            build_405_paper_effigy,
            (0.78, 1.50, 0.58),
            dict(cam_loc=(0.68, -2.42, 1.56), target=(0.0, 0.0, 0.74), floor_z=0.0, wall_y=0.45, key_e=270.0),
        ),
        (
            "prop_405_paper_craft_table_90s",
            "6 405 CRAFT TABLE",
            build_405_paper_craft_table,
            (1.38, 1.24, 0.58),
            dict(cam_loc=(1.25, -2.15, 1.25), target=(0.0, 0.0, 0.62), floor_z=0.0, wall_y=0.45, key_e=280.0),
        ),
        (
            "prop_405_white_lantern_90s",
            "7 405 WHITE LANTERN",
            build_405_white_lantern,
            (0.52, 0.55, 0.52),
            dict(cam_loc=(0.58, -1.05, 0.35), target=(0.0, 0.0, 0.28), floor_z=-0.25, ceil_z=0.54, key_e=220.0),
        ),
        (
            "prop_floor4_corridor_altar_90s",
            "8 4F CORRIDOR ALTAR",
            build_floor4_corridor_altar,
            (1.24, 0.92, 0.52),
            dict(cam_loc=(1.15, -1.85, 0.98), target=(0.0, 0.0, 0.32), floor_z=0.0, wall_y=0.35, key_e=270.0),
        ),
    ]

    tmp_dir = tempfile.mkdtemp(prefix="xingfuli_f4_")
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

        assert abs(vmin[1]) < 0.002, f"{glb_name}: minY must be 0.0, got {vmin[1]}"
        assert abs(vmin[0] + vmax[0]) < 0.003, f"{glb_name}: X not centered ({vmin[0]}..{vmax[0]})"
        assert abs(vmin[2] + vmax[2]) < 0.003, f"{glb_name}: Z not centered ({vmin[2]}..{vmax[2]})"
        assert vsize[0] <= max_dims[0] + 0.002, f"{glb_name}: W={vsize[0]:.3f} > {max_dims[0]}"
        assert vsize[1] <= max_dims[1] + 0.002, f"{glb_name}: H={vsize[1]:.3f} > {max_dims[1]}"
        assert vsize[2] <= max_dims[2] + 0.002, f"{glb_name}: D={vsize[2]:.3f} > {max_dims[2]}"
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
    for img_arr, (_glb_name, label, tris, size_b, _q, _vmin, _vmax, vsize) in zip(imgs, reports):
        fill_rect_top(img_arr, 8, 8, 16 + len(label) * 14, 36, [0.05, 0.055, 0.065], alpha=0.82)
        draw_text_5x7(img_arr, label, 14, 15, 2.2, [0.96, 0.90, 0.68], spacing=1)
        dim_txt = f"{vsize[0]:.2f}X{vsize[1]:.2f}X{vsize[2]:.2f}M | {size_b/1024:.0f}KB | {tris}T"
        fill_rect_top(img_arr, 8, 444, 16 + len(dim_txt) * 11, 470, [0.05, 0.055, 0.065], alpha=0.82)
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
    out_img = bpy.data.images.new("Floor4PropsPreview4x2", width=W, height=H, alpha=False)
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
            f"W={vsize[0]:.3f}m H={vsize[1]:.3f}m D={vsize[2]:.3f}m"
        )
    print("SUMMARY_END")


if __name__ == "__main__":
    main()

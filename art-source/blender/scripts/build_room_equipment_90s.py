"""1990 年代《幸福里 404》高精 PBR 房间设备资产套件（Blender 4.5.17 无头脚本）。

产出 4 个直接入库 public/models/ 的 GLB 模型（对标 prop_meterbox_90s.glb 精细度与体积 ~150-450KB）：
  1. public/models/prop_washroom_sink_90s.glb   (1.18 x 1.32 x 0.66m, minY=0, 正面+Z)
  2. public/models/prop_transformer_90s.glb     (0.76 x 1.68 x 0.58m, minY=0, 正面+Z)
  3. public/models/prop_mailbox_90s.glb         (宽1.24m, Y=0.96..2.44m, Z=0..0.22m, 背面贴Z=0)
  4. public/models/prop_duty_desk_set_90s.glb   (0.92 x 0.42 x 0.42m, minY=0, 正面+Z)

坐标约定：
  Blender (+X 右, -Y 前, +Z 上) --export_yup=True--> glTF/Three.js (+X 右, +Y 上, +Z 前)
  即 gltf_x = bl_x, gltf_y = bl_z, gltf_z = -bl_y

运行命令（Windows PowerShell）：
  & "F:\\Blender\\blender-4.5.17-windows-x64\\blender.exe" -b --factory-startup -P "d:\\scare_game\\art-source\\blender\\scripts\\build_room_equipment_90s.py"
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

REPO_ROOT = r"D:/scare_game"
MODELS_DIR = os.path.join(REPO_ROOT, "public", "models")
PREVIEW_OUT = os.environ.get(
    "EQUIPMENT_PREVIEW_PATH",
    r"C:\Users\小外套\.gemini\antigravity\brain\c1ae4619-94ed-41dc-b4fb-2b7ac9cad452\equipment_90s_preview.png",
)
os.makedirs(MODELS_DIR, exist_ok=True)
os.makedirs(os.path.dirname(PREVIEW_OUT), exist_ok=True)

TEX = 512


# =============================================================================
# 1. 纯 NumPy 程序化 PBR 噪声、绘图与点阵字库（零 PIL 依赖）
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
    if np.ndim(t) == 2 and np.ndim(a) == 3:
        t = t[..., None]
    elif np.ndim(t) == 2 and (isinstance(a, np.ndarray) and a.ndim == 1):
        t = t[..., None]
    return a * (1.0 - t) + b * t


def normal_from_height(h, strength=1.5):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    nrm = np.stack([-dx, -dy, np.ones_like(h)], axis=-1)
    nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True)
    return nrm * 0.5 + 0.5


def make_image(name, rgb, data=False):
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


# 顶部坐标系绘图辅助（row=0 为底部的 Blender 图像，通过 y_top 转换避免文字倒置）
def fill_rect_top(img, x0, y0, x1, y1, col, alpha=1.0):
    h, w = img.shape[:2]
    px0, px1 = max(0, int(round(x0))), min(w, int(round(x1)))
    py0, py1 = max(0, h - int(round(y1))), min(h, h - int(round(y0)))
    if px1 <= px0 or py1 <= py0:
        return
    if alpha >= 0.999:
        img[py0:py1, px0:px1] = col
    else:
        img[py0:py1, px0:px1] = img[py0:py1, px0:px1] * (1.0 - alpha) + np.asarray(col, np.float32) * alpha


def draw_line_top(img, x0, y0, x1, y1, col, thickness=1.5, alpha=1.0):
    h, w = img.shape[:2]
    steps = max(2, int(math.hypot(x1 - x0, y1 - y0) * 1.5))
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
    if filled:
        mask = d <= rad
    else:
        mask = np.abs(d - rad) <= (thickness * 0.5)
    col_a = np.asarray(col, np.float32)
    if alpha >= 0.999:
        img[mask] = col_a
    else:
        img[mask] = img[mask] * (1.0 - alpha) + col_a * alpha


def draw_poly_top(img, pts, col, alpha=1.0):
    h, w = img.shape[:2]
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    x0, x1 = max(0, int(min(xs)) - 1), min(w, int(max(xs)) + 2)
    y0, y1 = max(0, int(min(ys)) - 1), min(h, int(max(ys)) + 2)
    if x1 <= x0 or y1 <= y0:
        return
    gy, gx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    inside = np.zeros_like(gx, dtype=bool)
    n = len(pts)
    for i in range(n):
        ax, ay = pts[i]
        bx, by = pts[(i + 1) % n]
        cond = ((ay > gy) != (by > gy)) & (gx < (bx - ax) * (gy - ay) / ((by - ay) + 1e-6) + ax)
        inside ^= cond
    py = (h - 1) - gy.astype(np.int32)
    px = gx.astype(np.int32)
    col_a = np.asarray(col, np.float32)
    if alpha >= 0.999:
        img[py[inside], px[inside]] = col_a
    else:
        img[py[inside], px[inside]] = img[py[inside], px[inside]] * (1.0 - alpha) + col_a * alpha


# 5x7 数字/字母点阵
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
    "C": ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "I": ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
    "K": ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    "V": ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
    ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
    "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
}

# 10x10 汉字点阵（变压器警示牌、封楼通告、台账标题）
GLYPHS_CN = {
    "止": [
        "0000100000",
        "0000100000",
        "0000100000",
        "0010111100",
        "0010100000",
        "0010100000",
        "0010100000",
        "0010100000",
        "1111111111",
        "0000000000",
    ],
    "步": [
        "0000100000",
        "0010111100",
        "0010100000",
        "1111111111",
        "0000100000",
        "0010100100",
        "0100101000",
        "1000010000",
        "0001100000",
        "0110000000",
    ],
    "高": [
        "0000100000",
        "1111111111",
        "0000000000",
        "0011111100",
        "0010000100",
        "0011111100",
        "0111111110",
        "0101111010",
        "0101001010",
        "0101111010",
    ],
    "压": [
        "0111111111",
        "0100000000",
        "0100010000",
        "0100010000",
        "0101111110",
        "0100010000",
        "0100010100",
        "0100010010",
        "1011111111",
        "0000000000",
    ],
    "危": [
        "0001000000",
        "0011111100",
        "0100000100",
        "0011111110",
        "0010000000",
        "0010111100",
        "0010100100",
        "0100100100",
        "0100100001",
        "1000011111",
    ],
    "险": [
        "1110001000",
        "1010010100",
        "1100100010",
        "1011011101",
        "1010000000",
        "1100101010",
        "1000101010",
        "1000010100",
        "1001111111",
        "1000000000",
    ],
    "封": [
        "0010000100",
        "0111100100",
        "0010011111",
        "1111100100",
        "0010001100",
        "0111100100",
        "0010000100",
        "0010000100",
        "1111100100",
        "0000001100",
    ],
    "楼": [
        "0100010100",
        "0100101010",
        "1110111111",
        "0100001000",
        "1110010100",
        "0100101010",
        "0101111111",
        "0100010100",
        "0100101010",
        "0101000001",
    ],
    "通": [
        "1000111110",
        "0100000100",
        "0001111110",
        "1101001010",
        "0101111110",
        "0101001010",
        "0101111110",
        "0101001010",
        "1010000000",
        "0101111111",
    ],
    "告": [
        "0000100000",
        "0010100000",
        "0011111100",
        "0100100000",
        "1111111111",
        "0000000000",
        "0011111100",
        "0010000100",
        "0010000100",
        "0011111100",
    ],
    "抄": [
        "0100001000",
        "0100001000",
        "1110101010",
        "0100101001",
        "0111001000",
        "1100001010",
        "0100000100",
        "0100001000",
        "0100110000",
        "1101000000",
    ],
    "表": [
        "0000100000",
        "0111111110",
        "0000100000",
        "0011111100",
        "0000100000",
        "1111111111",
        "0001001000",
        "0010100100",
        "0100110010",
        "1000100001",
    ],
    "台": [
        "0000100000",
        "0001000000",
        "0010001000",
        "0111111100",
        "0000000010",
        "0000000000",
        "0011111100",
        "0010000100",
        "0010000100",
        "0011111100",
    ],
    "账": [
        "1111001000",
        "1001001010",
        "1011001100",
        "1011001000",
        "1011011111",
        "1011001000",
        "1010001100",
        "0101001010",
        "1001001001",
        "0000101100",
    ],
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


def draw_cn_glyph(img, ch, x0, y0_top, scale, col, alpha=1.0):
    rows = GLYPHS_CN.get(ch)
    if not rows:
        return
    for r, row in enumerate(rows):
        for c, bit in enumerate(row):
            if bit == "1":
                fill_rect_top(
                    img,
                    x0 + c * scale,
                    y0_top + r * scale,
                    x0 + (c + 1) * scale,
                    y0_top + (r + 1) * scale,
                    col,
                    alpha=alpha,
                )


# =============================================================================
# 2. PBR 材质 & 几何构建器 (MB)
# =============================================================================
def pbr(
    name,
    color=(0.5, 0.5, 0.5),
    rough=0.5,
    metal=0.0,
    bc=None,
    rimg=None,
    nimg=None,
    nstrength=0.65,
    emit=None,
    emit_str=0.0,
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
    m.diffuse_color = (*color, alpha)
    return m


class MB:
    """支持倒角盒、圆柱、车削回转体、3D管道扫掠与精确贴合 UV 的 BMesh 构建器。"""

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

    def box(
        self,
        x0,
        x1,
        y0,
        y1,
        z0,
        z1,
        mat,
        bevel=0.0,
        wear=None,
        fit=None,
        rot=(0.0, 0.0, 0.0),
    ):
        bm = self.bm
        self.nbox += 1
        bid = self.nbox
        c = Vector(((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5))
        hx, hy, hz = (x1 - x0) * 0.5, (y1 - y0) * 0.5, (z1 - z0) * 0.5
        R = Euler(rot, "XYZ").to_matrix()
        corners = [
            (-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1),
            (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1),
        ]
        vs = [bm.verts.new(c + R @ Vector((sx * hx, sy * hy, sz * hz))) for sx, sy, sz in corners]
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
                material=self.mi(wear) if wear is not None else -1,
            )
        return bid

    def cyl(self, center, axis, radius, length, mat, segs=16, r2=None, cap_ends=True, fit=None):
        bm = self.bm
        if axis == "z":
            rot = Matrix.Identity(4)
        elif axis == "x":
            rot = Matrix.Rotation(math.pi * 0.5, 4, "Y")
        elif axis == "y":
            rot = Matrix.Rotation(math.pi * 0.5, 4, "X")
        else:
            rot = axis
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
        if fit is not None:
            cx, cy, cz = center
            rmax = max(radius, radius if r2 is None else r2)
            self.fits[bid] = (
                (cx - rmax, cx + rmax, cy - rmax, cy + rmax, cz - rmax, cz + rmax),
                fit,
            )
        for f in {f for v in res["verts"] for f in v.link_faces}:
            f.material_index = mi
            f[self.lbox] = bid
            f.smooth = len(f.verts) == 4
        return bid

    def sphere(self, center, radius, mat, u_segs=14, v_segs=10, scale=(1.0, 1.0, 1.0)):
        bm = self.bm
        mtx = Matrix.Translation(Vector(center)) @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
        res = bmesh.ops.create_uvsphere(
            bm, u_segments=u_segs, v_segments=v_segs, radius=radius, matrix=mtx
        )
        self.nbox += 1
        bid = self.nbox
        mi = self.mi(mat)
        for f in {f for v in res["verts"] for f in v.link_faces}:
            f.material_index = mi
            f[self.lbox] = bid
            f.smooth = True
        return bid

    def lathe(
        self,
        center,
        profile_rz,
        mat,
        segs=20,
        axis="z",
        cap_bot=True,
        cap_top=True,
        cyl_uv=False,
        z_uv_range=None,
    ):
        """绕中心轴旋转 (radius, height_offset) 轮廓生成回转体。"""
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
        zmin = profile_rz[0][1] if z_uv_range is None else z_uv_range[0]
        zmax = profile_rz[-1][1] if z_uv_range is None else z_uv_range[1]
        zspan = max(1e-6, zmax - zmin)

        for r, z in profile_rz:
            ring = []
            for s in range(segs):
                # theta=0 朝 -Y(正面), 顺时针展开让文字/花纹正对正面
                ang = (s / segs) * 2.0 * math.pi - math.pi
                lx = r * math.sin(ang)
                ly = -r * math.cos(ang)
                pt = c + R @ Vector((lx, ly, z))
                ring.append(bm.verts.new(pt))
            rings.append((ring, z))

        for i in range(len(rings) - 1):
            r0, z0 = rings[i]
            r1, z1 = rings[i + 1]
            v0 = (z0 - zmin) / zspan
            v1 = (z1 - zmin) / zspan
            for s in range(segs):
                sn = (s + 1) % segs
                try:
                    f = bm.faces.new([r0[s], r0[sn], r1[sn], r1[s]])
                except ValueError:
                    continue
                f.material_index = mi
                f[self.lbox] = bid
                f.smooth = True
                if cyl_uv:
                    u0 = s / segs
                    u1 = (s + 1) / segs
                    uvs = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
                    for lp, uv in zip(f.loops, uvs):
                        lp[self.uvl].uv = uv
                    self.explicit_uv.add(bid)

        if cap_bot and profile_rz[0][0] > 1e-5:
            f = bm.faces.new(list(reversed(rings[0][0])))
            f.material_index = mi
            f[self.lbox] = bid
            f.smooth = False
        if cap_top and profile_rz[-1][0] > 1e-5:
            f = bm.faces.new(rings[-1][0])
            f.material_index = mi
            f[self.lbox] = bid
            f.smooth = False
        return bid

    def tube_path(self, points, radius, mat, segs=10, cap_ends=True):
        """沿 3D 折线扫掠光滑圆管（平行传输标架）。"""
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
                t = ((pts[i] - pts[i - 1]).normalized() + (pts[i + 1] - pts[i]).normalized())
                t = t.normalized() if t.length > 1e-6 else (pts[i + 1] - pts[i]).normalized()
            tangents.append(t)

        up = Vector((0, 0, 1)) if abs(tangents[0].z) < 0.9 else Vector((1, 0, 0))
        n = tangents[0].cross(up).normalized()
        b = tangents[0].cross(n).normalized()

        rings = []
        for i, p in enumerate(pts):
            t = tangents[i]
            if i > 0:
                n = (n - t * n.dot(t))
                if n.length < 1e-6:
                    up = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
                    n = t.cross(up)
                n.normalize()
                b = t.cross(n).normalized()
            r_cur = radius[i] if isinstance(radius, (list, tuple)) else radius
            ring = []
            for s in range(segs):
                ang = 2.0 * math.pi * s / segs
                pt = p + (n * math.cos(ang) + b * math.sin(ang)) * r_cur
                ring.append(bm.verts.new(pt))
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

    def uv_quad_grid(self, grid_pts, mat, smooth=True):
        """由 (rows x cols) 3D点阵生成显式 [0,1]x[0,1] UV 曲面（用于卷边告示、弯曲书页、灯罩）。"""
        bm = self.bm
        self.nbox += 1
        bid = self.nbox
        mi = self.mi(mat)
        rows = len(grid_pts)
        cols = len(grid_pts[0])
        vgrid = [[bm.verts.new(Vector(p)) for p in row] for row in grid_pts]
        for r in range(rows - 1):
            v0 = r / (rows - 1)
            v1 = (r + 1) / (rows - 1)
            for c in range(cols - 1):
                u0 = c / (cols - 1)
                u1 = (c + 1) / (cols - 1)
                f = bm.faces.new([vgrid[r][c], vgrid[r][c + 1], vgrid[r + 1][c + 1], vgrid[r + 1][c]])
                f.material_index = mi
                f[self.lbox] = bid
                f.smooth = smooth
                for lp, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                    lp[self.uvl].uv = uv
        self.explicit_uv.add(bid)
        return bid

    def finish(self, name):
        bm = self.bm
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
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
# 3. 通用导出、体积控制 & Three.js (Y-up) 包围盒精确解析
# =============================================================================
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"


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


def export_glb_sized(objs, path, max_kb=440, min_q=56):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    q = 84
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
        q -= 8


def inspect_glb_bbox_yup(glb_path):
    """直接解析 GLB JSON/BIN（glTF 2.0 Y-up），返回精确包围盒 min/max/size。"""
    with open(glb_path, "rb") as f:
        magic, ver, length = struct.unpack("<4sII", f.read(12))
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
        # glTF quat is (x,y,z,w), Blender Quaternion is (w,x,y,z)
        from mathutils import Quaternion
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
# 4. 棚拍单幅渲染辅助（用于合成 2x2 验收图）
# =============================================================================
def setup_studio_render(res_x=800, res_y=600):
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
        scene.eevee.taa_render_samples = 48
        scene.eevee.use_shadows = True
    except Exception:
        pass
    scene.view_settings.view_transform = "AgX"
    looks = [i.identifier for i in scene.view_settings.bl_rna.properties["look"].enum_items]
    scene.view_settings.look = "AgX - Medium High Contrast" if "AgX - Medium High Contrast" in looks else "None"

    world = bpy.data.worlds.new("StudioWorld")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.045, 0.048, 0.052, 1.0)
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


def render_asset_panel(out_path, cam_loc, target, floor_z=0.0, wall_y=None, key_e=180.0):
    setup_studio_render(800, 600)
    # 柔和暗灰棚拍地面/背景墙
    m_floor = pbr("M_StudioFloor", (0.14, 0.14, 0.135), rough=0.88)
    m_wall = pbr("M_StudioWall", (0.20, 0.22, 0.19), rough=0.92)
    sb = MB([m_floor, m_wall])
    sb.box(-4.0, 4.0, -4.0, 4.0, floor_z - 0.04, floor_z, m_floor)
    if wall_y is not None:
        sb.box(-4.0, 4.0, wall_y, wall_y + 0.08, floor_z, floor_z + 4.0, m_wall)
    sb.finish("StudioStage")

    t = Vector(target)
    add_studio_light("Key", "AREA", (t.x - 1.5, t.y - 2.1, t.z + 1.4), key_e, (1.0, 0.90, 0.76), 1.4, target)
    add_studio_light("Fill", "AREA", (t.x + 1.9, t.y - 1.6, t.z + 0.8), key_e * 0.45, (0.76, 0.86, 1.0), 1.8, target)
    add_studio_light("Rim", "AREA", (t.x + 0.4, t.y + 1.5, t.z + 1.6), key_e * 0.55, (0.95, 0.97, 1.0), 1.2, target)

    cd = bpy.data.cameras.new("PreviewCam")
    cd.lens = 45
    cam = bpy.data.objects.new("PreviewCam", cd)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = Vector(cam_loc)
    cam.rotation_euler = (t - cam.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam

    bpy.context.scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)


# =============================================================================
# 5. 模型 1：公共水房长条水泥洗手池 (prop_washroom_sink_90s.glb)
#    glTF: widthX=1.18, heightY=1.32, depthZ=0.66, minY=0, X/Z centered, front +Z
#    Blender: X in [-0.59, +0.59], Y in [-0.33, +0.33], Z in [0.0, 1.32]
# =============================================================================
def gen_washroom_textures():
    n = TEX
    rng = np.random.default_rng(4041)

    # 1) 斑驳潮湿灰水泥 (Albedo + Roughness + Normal)
    c1 = fbm(n, 6, 6, 5, rng)
    c2 = fbm(n, 24, 24, 4, rng)
    v = np.linspace(0, 1, n, dtype=np.float32)[:, None]
    u = np.linspace(0, 1, n, dtype=np.float32)[None, :]
    base_c = mix(np.array([0.38, 0.38, 0.36], np.float32), np.array([0.52, 0.51, 0.48], np.float32), c1)
    # 水渍/苔藓发暗斑
    damp = np.clip((1.0 - v) * 0.65 + (c2 - 0.55) * 0.9, 0.0, 1.0)
    base_c = mix(base_c, np.array([0.19, 0.21, 0.18], np.float32), damp * 0.45)
    speck = np.clip((c2 - 0.72) * 3.5, 0.0, 1.0)
    base_c = mix(base_c, np.array([0.28, 0.27, 0.25], np.float32), speck * 0.4)
    conc_r = np.clip(0.82 - damp * 0.28 + (c2 - 0.5) * 0.25, 0.35, 0.96)
    conc_n = normal_from_height(c1 * 0.4 + c2 * 0.6, 2.2)

    # 2) 复古白绿瓷砖挡水板 (512x512, 8列 x 4行瓷砖 + 勾缝 + 龙头下方铁锈水渍)
    tile_bc = np.zeros((n, n, 3), np.float32)
    tile_h = np.ones((n, n), np.float32)
    tile_r = np.full((n, n), 0.24, np.float32)
    m_grime = fbm(n, 8, 8, 5, rng)
    m_fine = fbm(n, 28, 28, 3, rng)

    cols, rows = 8, 4
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    cx = (xx * cols / n) % 1.0
    cy = (yy * rows / n) % 1.0
    row_id = np.floor(yy * rows / n).astype(np.int32)
    col_id = np.floor(xx * cols / n).astype(np.int32)

    # 底部1行为90年代淡绿瓷砖腰线，上方3行为泛黄旧白瓷砖
    white_tile = np.array([0.78, 0.77, 0.70], np.float32)
    green_tile = np.array([0.48, 0.63, 0.54], np.float32)
    is_green = (row_id == 0)
    tile_bc[:] = np.where(is_green[..., None], green_tile, white_tile)

    # 每块砖微色差
    tile_var = ((row_id * 17 + col_id * 31) % 11) / 11.0 - 0.5
    tile_bc += tile_var[..., None] * 0.035
    tile_bc *= (0.86 + 0.16 * m_grime)[..., None]

    # 瓷砖倒角与深色勾缝
    edge_x = np.minimum(cx, 1.0 - cx)
    edge_y = np.minimum(cy, 1.0 - cy)
    edge_d = np.minimum(edge_x, edge_y)
    grout = edge_d < 0.042
    bevel_edge = (edge_d >= 0.042) & (edge_d < 0.09)
    tile_h[bevel_edge] = 0.75 + (edge_d[bevel_edge] - 0.042) / 0.048 * 0.25
    tile_h[grout] = 0.18
    tile_bc[grout] = np.array([0.23, 0.23, 0.20], np.float32) * (0.75 + 0.4 * m_fine[grout])[..., None]
    tile_r[grout] = 0.92

    # 3个水龙头位下方垂直铁锈与水垢滴痕 (u ~ 0.19, 0.39, 0.58)
    rust_col = np.array([0.38, 0.18, 0.08], np.float32)
    lime_col = np.array([0.62, 0.60, 0.52], np.float32)
    for fu in (0.19, 0.39, 0.58, 0.05):
        du = np.abs(xx / n - fu)
        drip = np.exp(-((du / 0.038) ** 2)) * np.clip(1.0 - yy / (n * 0.68), 0.0, 1.0)
        drip *= (0.55 + 0.9 * m_grime)
        drip = np.clip(drip, 0.0, 0.9)
        tile_bc = mix(tile_bc, rust_col, drip * 0.75)
        tile_r = np.clip(tile_r + drip * 0.62, 0.18, 0.95)
    # 下缘积垢
    bot_stain = np.clip((0.18 - yy / n) * 4.5, 0.0, 1.0) * (0.5 + 0.5 * m_grime)
    tile_bc = mix(tile_bc, lime_col * 0.55, bot_stain * 0.6)
    tile_r = np.clip(tile_r + bot_stain * 0.55, 0.18, 0.95)
    tile_n = normal_from_height(tile_h + m_fine * 0.05, 3.2)

    # 3) 镀锌铁皮与锈蚀铸铁
    g1 = fbm(n, 10, 10, 4, rng)
    g2 = fbm(n, 32, 32, 3, rng)
    galv = mix(np.array([0.48, 0.50, 0.51], np.float32), np.array([0.64, 0.66, 0.67], np.float32), g1)
    rust_patch = np.clip((g2 - 0.66) * 3.2, 0.0, 1.0)
    galv = mix(galv, np.array([0.36, 0.19, 0.10], np.float32), rust_patch * 0.55)
    galv_r = np.clip(0.36 + 0.25 * g1 + 0.35 * rust_patch, 0.24, 0.92)
    galv_n = normal_from_height(g1 * 0.3 + g2 * 0.5, 1.4)

    iron = mix(np.array([0.24, 0.16, 0.12], np.float32), np.array([0.42, 0.21, 0.10], np.float32), g1)
    iron = mix(iron, np.array([0.16, 0.17, 0.17], np.float32), np.clip((0.45 - g2) * 2.5, 0.0, 1.0) * 0.6)
    iron_r = np.clip(0.55 + 0.32 * g1, 0.35, 0.95)

    return {
        "conc_bc": make_image("T_Sink_Conc_BC", base_c),
        "conc_r": make_image("T_Sink_Conc_R", conc_r, True),
        "conc_n": make_image("T_Sink_Conc_N", conc_n, True),
        "tile_bc": make_image("T_Sink_Tile_BC", tile_bc),
        "tile_r": make_image("T_Sink_Tile_R", tile_r, True),
        "tile_n": make_image("T_Sink_Tile_N", tile_n, True),
        "galv_bc": make_image("T_Sink_Galv_BC", galv),
        "galv_r": make_image("T_Sink_Galv_R", galv_r, True),
        "galv_n": make_image("T_Sink_Galv_N", galv_n, True),
        "iron_bc": make_image("T_Sink_Iron_BC", iron),
        "iron_r": make_image("T_Sink_Iron_R", iron_r, True),
    }


def build_washroom_sink():
    tex = gen_washroom_textures()
    m_conc = pbr("M_Sink_Concrete", (0.45, 0.44, 0.42), 0.85, 0.0, tex["conc_bc"], tex["conc_r"], tex["conc_n"], 0.85)
    m_conc_wet = pbr("M_Sink_ConcWet", (0.23, 0.24, 0.21), 0.32, 0.0, tex["conc_bc"], None, tex["conc_n"], 0.7)
    m_tile = pbr("M_Sink_Tile", (0.75, 0.76, 0.70), 0.25, 0.0, tex["tile_bc"], tex["tile_r"], tex["tile_n"], 0.9)
    m_galv = pbr("M_Sink_Galv", (0.56, 0.58, 0.59), 0.40, 0.82, tex["galv_bc"], tex["galv_r"], tex["galv_n"], 0.5)
    m_iron = pbr("M_Sink_RustIron", (0.30, 0.19, 0.13), 0.68, 0.65, tex["iron_bc"], tex["iron_r"], tex["galv_n"], 0.6)
    m_brass = pbr("M_Sink_Brass", (0.58, 0.44, 0.20), 0.38, 0.88)
    m_water = pbr("M_Sink_Water", (0.11, 0.14, 0.11), 0.06, 0.02, alpha=0.88)
    m_drain = pbr("M_Sink_DrainDark", (0.04, 0.04, 0.04), 0.90, 0.2)
    m_wood = pbr("M_Sink_WoodGrip", (0.36, 0.24, 0.14), 0.78, 0.0)
    m_valve_red = pbr("M_Sink_ValveRed", (0.52, 0.12, 0.08), 0.55, 0.25)

    mb = MB([m_conc, m_conc_wet, m_tile, m_galv, m_iron, m_brass, m_water, m_drain, m_wood, m_valve_red], uv_scale=1.35)

    # 1) 背面 0.62m 高复古白绿瓷砖挡水板 (Z=0.70..1.32, X=-0.59..+0.59, Y=+0.27..+0.33)
    mb.box(-0.59, 0.59, 0.275, 0.33, 0.70, 1.32, m_conc, bevel=0.006)
    # 正面瓷砖薄板 (fit 整张 8x4 砖格贴图)
    mb.box(-0.585, 0.585, 0.268, 0.278, 0.705, 1.315, m_tile, fit=(0.0, 1.0, 0.0, 1.0))
    # 顶部水泥压条
    mb.box(-0.59, 0.59, 0.262, 0.33, 1.305, 1.32, m_conc, bevel=0.004)

    # 2) 长条水泥洗手槽体 (X=-0.59..+0.32, Y=-0.33..+0.27, Z=0.58..0.80)
    # 槽底厚板
    mb.box(-0.585, 0.315, -0.325, 0.27, 0.57, 0.635, m_conc, bevel=0.008)
    # 四周倒角水泥槽沿壁（留出下凹积水内腔）
    mb.box(-0.59, 0.32, -0.33, -0.26, 0.62, 0.80, m_conc, bevel=0.010)    # 前沿
    mb.box(-0.59, 0.32, 0.20, 0.275, 0.62, 0.80, m_conc, bevel=0.008)    # 后沿
    mb.box(-0.59, -0.52, -0.27, 0.21, 0.62, 0.80, m_conc, bevel=0.008)   # 左壁
    mb.box(0.25, 0.32, -0.27, 0.21, 0.62, 0.80, m_conc, bevel=0.008)     # 右壁
    # 内腔潮湿水泥底与内护脚
    mb.box(-0.52, 0.25, -0.26, 0.20, 0.632, 0.642, m_conc_wet)
    # 微积水镜面薄膜
    mb.box(-0.515, 0.245, -0.255, 0.195, 0.645, 0.650, m_water)
    # 中央金属排水滤网 + 暗孔 + 槽底 S 型下水管
    drain_x, drain_y = -0.135, -0.03
    mb.cyl((drain_x, drain_y, 0.650), "z", 0.040, 0.008, m_galv, segs=18)
    mb.cyl((drain_x, drain_y, 0.653), "z", 0.029, 0.005, m_drain, segs=16)
    # 十字滤网栅格条
    mb.box(drain_x - 0.030, drain_x + 0.030, drain_y - 0.004, drain_y + 0.004, 0.653, 0.657, m_galv)
    mb.box(drain_x - 0.004, drain_x + 0.004, drain_y - 0.030, drain_y + 0.030, 0.653, 0.657, m_galv)
    mb.box(drain_x - 0.022, drain_x + 0.022, drain_y - 0.003, drain_y + 0.003, 0.653, 0.657, m_galv, rot=(0, 0, math.pi / 4))
    mb.box(drain_x - 0.022, drain_x + 0.022, drain_y - 0.003, drain_y + 0.003, 0.653, 0.657, m_galv, rot=(0, 0, -math.pi / 4))
    # 下方 S 弯排水管
    mb.cyl((drain_x, drain_y, 0.545), "z", 0.036, 0.055, m_brass, segs=14)
    mb.tube_path(
        [
            (drain_x, drain_y, 0.54),
            (drain_x, drain_y, 0.36),
            (drain_x, drain_y + 0.06, 0.31),
            (drain_x, drain_y + 0.14, 0.35),
            (drain_x, drain_y + 0.21, 0.30),
            (drain_x, drain_y + 0.22, 0.0),
        ],
        0.024,
        m_galv,
        segs=12,
    )
    mb.cyl((drain_x, drain_y + 0.22, 0.015), "z", 0.044, 0.030, m_iron, segs=14)

    # 3) 两侧水泥砌腿 + 底脚裙边 (Z=0.0..0.58)
    for lx0, lx1 in ((-0.56, -0.43), (0.17, 0.30)):
        mb.box(lx0, lx1, -0.28, 0.23, 0.04, 0.58, m_conc, bevel=0.008)
        mb.box(lx0 - 0.012, lx1 + 0.012, -0.295, 0.245, 0.0, 0.05, m_conc_wet, bevel=0.006)
    # 槽下后方水泥挡板裙墙
    mb.box(-0.56, 0.30, 0.22, 0.31, 0.0, 0.70, m_conc, bevel=0.005)

    # 4) 左侧竖向粗供水立管 + 闸阀 + 横向镀锌供水管 + 3个生锈铁水龙头
    riser_x, riser_y = -0.535, 0.232
    mb.cyl((riser_x, riser_y, 0.655), "z", 0.022, 1.31, m_galv, segs=14)
    mb.cyl((riser_x, riser_y, 0.015), "z", 0.040, 0.030, m_iron, segs=14)  # 地面法兰
    for cz in (0.35, 0.86, 1.22):
        mb.cyl((riser_x, riser_y, cz), "z", 0.029, 0.022, m_iron, segs=12)
        mb.box(riser_x - 0.012, riser_x + 0.012, riser_y, 0.275, cz - 0.010, cz + 0.010, m_iron)
    # 立管手轮截门阀
    mb.cyl((riser_x, riser_y - 0.036, 0.93), "y", 0.011, 0.050, m_brass, segs=10)
    mb.lathe(
        (riser_x, riser_y - 0.064, 0.93),
        [(0.034, -0.006), (0.040, -0.006), (0.040, 0.006), (0.034, 0.006)],
        m_valve_red,
        segs=16,
        axis="y",
    )
    mb.box(riser_x - 0.036, riser_x + 0.036, riser_y - 0.068, riser_y - 0.060, 0.925, 0.935, m_valve_red)
    mb.box(riser_x - 0.005, riser_x + 0.005, riser_y - 0.068, riser_y - 0.060, 0.894, 0.966, m_valve_red)

    # 横向镀锌供水管 (Z=1.05, Y=0.220, X=-0.535..+0.20)
    pipe_z, pipe_y = 1.05, 0.220
    mb.cyl((-0.165, pipe_y, pipe_z), "x", 0.015, 0.74, m_galv, segs=12)
    # 弯头三通连接件 & 管堵
    mb.cyl((riser_x, pipe_y, pipe_z), "z", 0.029, 0.056, m_iron, segs=12)
    mb.cyl((0.205, pipe_y, pipe_z), "x", 0.021, 0.024, m_iron, segs=10)
    # 2个壁挂管卡
    for cx in (-0.45, 0.18):
        mb.cyl((cx, pipe_y, pipe_z), "x", 0.021, 0.018, m_iron, segs=10)
        mb.box(cx - 0.008, cx + 0.008, pipe_y, 0.272, pipe_z - 0.010, pipe_z + 0.010, m_iron)

    # 3个精致生锈铁水龙头（带法兰、阀体、十字旋钮、弯曲出水嘴）
    for fx in (-0.36, -0.13, 0.10):
        # T型三通 & 靠墙装饰法兰
        mb.cyl((fx, pipe_y, pipe_z), "x", 0.022, 0.052, m_iron, segs=12)
        mb.cyl((fx, pipe_y - 0.025, pipe_z), "y", 0.020, 0.045, m_iron, segs=12)
        # 六角活接螺母
        mb.cyl((fx, pipe_y - 0.050, pipe_z), "y", 0.021, 0.016, m_brass, segs=6)
        # 龙头主阀体（直立圆柱）
        mb.cyl((fx, pipe_y - 0.088, pipe_z + 0.008), "z", 0.018, 0.052, m_iron, segs=12)
        mb.cyl((fx, pipe_y - 0.088, pipe_z + 0.042), "z", 0.012, 0.024, m_brass, segs=6)  # 填料压盖
        # 顶部十字旋钮 (Cross handle)
        knob_z = pipe_z + 0.064
        mb.cyl((fx, pipe_y - 0.088, knob_z), "z", 0.012, 0.022, m_iron, segs=10)
        mb.cyl((fx, pipe_y - 0.088, knob_z + 0.012), "z", 0.006, 0.005, m_brass, segs=10)
        mb.cyl((fx, pipe_y - 0.088, knob_z + 0.002), "x", 0.0055, 0.074, m_iron, segs=8)
        mb.cyl((fx, pipe_y - 0.088, knob_z + 0.002), "y", 0.0055, 0.074, m_iron, segs=8)
        for dx, dy in ((-0.037, 0), (0.037, 0), (0, -0.037), (0, 0.037)):
            mb.sphere((fx + dx, pipe_y - 0.088 + dy, knob_z + 0.002), 0.008, m_iron, 8, 6)
        # 弯曲下倾铁嘴
        mb.tube_path(
            [
                (fx, pipe_y - 0.088, pipe_z),
                (fx, pipe_y - 0.145, pipe_z + 0.004),
                (fx, pipe_y - 0.195, pipe_z - 0.012),
                (fx, pipe_y - 0.222, pipe_z - 0.045),
                (fx, pipe_y - 0.228, pipe_z - 0.076),
            ],
            [0.013, 0.012, 0.011, 0.010, 0.011],
            m_iron,
            segs=10,
        )
        # 嘴口金属套环
        mb.cyl((fx, pipe_y - 0.228, pipe_z - 0.078), "z", 0.013, 0.010, m_brass, segs=12)

    # 5) 槽旁镀锌铁皮拖把桶 (X=+0.455, Y=-0.06, Z=0.0..0.35, 严格在 X<=0.59 内)
    bx, by = 0.455, -0.065
    # 外壁+加强筋+卷边+内壁（车削带加强筋轮廓）
    b_prof = [
        (0.092, 0.000),
        (0.098, 0.005),
        (0.098, 0.022),
        (0.095, 0.025),
        (0.104, 0.092),
        (0.109, 0.098),  # 加强筋1
        (0.105, 0.105),
        (0.112, 0.175),
        (0.117, 0.181),  # 加强筋2
        (0.113, 0.188),
        (0.120, 0.250),
        (0.124, 0.256),  # 加强筋3
        (0.121, 0.262),
        (0.125, 0.285),
        (0.130, 0.292),  # 顶卷边
        (0.125, 0.296),
        (0.119, 0.290),
        (0.090, 0.020),  # 内壁回底
    ]
    mb.lathe((bx, by, 0.0), b_prof, m_galv, segs=22, cap_bot=True, cap_top=True)
    # 桶内浑水液面
    mb.cyl((bx, by, 0.175), "z", 0.106, 0.004, m_water, segs=18)
    # 两侧铆接桶耳 + 拱形铁丝提手 + 木质握柄
    for sx in (-1.0, 1.0):
        mb.box(bx + sx * 0.122 - 0.005, bx + sx * 0.122 + 0.005, by - 0.015, by + 0.015, 0.255, 0.308, m_iron, bevel=0.002)
    # 提手自然斜靠一侧（半立起，方便一眼看清提手与木握柄）
    handle_pts = []
    for k in range(13):
        ang = math.pi * k / 12.0
        hx = bx - 0.126 * math.cos(ang)
        hy = by - 0.055 * math.sin(ang)
        hz = 0.298 + 0.122 * math.sin(ang)
        handle_pts.append((hx, hy, hz))
    mb.tube_path(handle_pts, 0.0042, m_iron, segs=8)
    mb.cyl((bx, by - 0.055, 0.420), "x", 0.011, 0.078, m_wood, segs=10)

    for v in mb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0

    obj = mb.finish("Prop_WashroomSink_90s")
    return [obj]


# =============================================================================
# 6. 模型 2：物业工具房高压油浸变压器/配电柜 (prop_transformer_90s.glb)
#    glTF: widthX=0.76, heightY=1.68, depthZ=0.58, minY=0, X/Z centered, front +Z
#    Blender: X in [-0.38, +0.38], Y in [-0.29, +0.29], Z in [0.0, 1.68]
# =============================================================================
def gen_transformer_textures():
    n = TEX
    rng = np.random.default_rng(1999)

    # 1) 墨绿锈蚀工业钢板油箱 (Albedo + Roughness + Normal)
    m1 = fbm(n, 6, 6, 5, rng)
    m2 = fbm(n, 20, 20, 4, rng)
    v = np.linspace(0, 1, n, dtype=np.float32)[:, None]
    paint = mix(np.array([0.08, 0.17, 0.11], np.float32), np.array([0.14, 0.26, 0.17], np.float32), m1)
    # 油污暗斑 + 边角铁锈
    oil = np.clip((0.42 - m1) * 2.2 + (1.0 - v) * 0.28, 0.0, 1.0)
    paint = mix(paint, np.array([0.04, 0.06, 0.045], np.float32), oil * 0.52)
    rust = np.clip((m2 - 0.65) * 3.8 + (0.14 - v) * 1.4, 0.0, 1.0)
    paint = mix(paint, np.array([0.34, 0.15, 0.065], np.float32), rust * 0.85)
    tank_r = np.clip(0.46 + 0.22 * m1 + 0.38 * rust - 0.18 * oil, 0.22, 0.94)
    tank_n = normal_from_height(m1 * 0.35 + m2 * 0.55 - rust * 0.35, 1.8)

    # 2) 圆形模拟油温/电压指针表盘 (512x512)
    dial = np.full((n, n, 3), np.array([0.84, 0.80, 0.68], np.float32), np.float32)
    dnoise = fbm(n, 10, 10, 4, rng)
    dial *= (0.88 + 0.14 * dnoise)[..., None]
    cx, cy = n * 0.5, n * 0.5
    # 边缘暗圈 + 金属内环
    draw_circle_top(dial, cx, cy, 246, (0.14, 0.13, 0.11), filled=False, thickness=14)
    draw_circle_top(dial, cx, cy, 224, (0.35, 0.32, 0.26), filled=False, thickness=4)

    # 刻度弧 (-135° 到 +135°，顶部为 0°)
    for deg in range(-135, 136, 1):
        rad = math.radians(deg - 90)
        if deg >= 55:
            # 红色高温/过载危险弧
            x0, y0 = cx + math.cos(rad) * 172, cy + math.sin(rad) * 172
            x1, y1 = cx + math.cos(rad) * 194, cy + math.sin(rad) * 194
            draw_line_top(dial, x0, y0, x1, y1, (0.76, 0.11, 0.08), thickness=3.0)
    for idx in range(0, 25):
        deg = -135 + idx * (270.0 / 24.0)
        rad = math.radians(deg - 90)
        major = (idx % 4 == 0)
        r_in = 152 if major else 172
        r_out = 202
        col = (0.72, 0.10, 0.07) if deg >= 55 else (0.08, 0.08, 0.07)
        draw_line_top(
            dial,
            cx + math.cos(rad) * r_in,
            cy + math.sin(rad) * r_in,
            cx + math.cos(rad) * r_out,
            cy + math.sin(rad) * r_out,
            col,
            thickness=5.5 if major else 2.5,
        )
        if major:
            val = str(idx * 5)
            tx = cx + math.cos(rad) * 118 - len(val) * 10
            ty = cy + math.sin(rad) * 118 - 11
            draw_text_5x7(dial, val, tx, ty, 3.2, col)

    draw_text_5x7(dial, "OIL TEMP", cx - 72, cy + 56, 3.0, (0.12, 0.12, 0.10))
    draw_text_5x7(dial, "10KV-C", cx - 54, cy + 92, 3.0, (0.62, 0.12, 0.09))
    # 烘焙一根清晰表针（同时配3D针帽）
    ang_p = math.radians(38 - 90)
    draw_line_top(
        dial,
        cx - math.cos(ang_p) * 34,
        cy - math.sin(ang_p) * 34,
        cx + math.cos(ang_p) * 168,
        cy + math.sin(ang_p) * 168,
        (0.76, 0.09, 0.07),
        thickness=7.5,
    )
    draw_circle_top(dial, cx, cy, 20, (0.10, 0.10, 0.09), filled=True)
    # 玻璃泛黄污迹
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    rdist = np.hypot(xx - cx, yy - cy) / 256.0
    vign = np.clip((rdist - 0.72) * 2.2, 0.0, 0.65)
    dial = mix(dial, np.array([0.22, 0.19, 0.14], np.float32), vign)

    # 3) 复古黄底黑框「止步 高压危险」闪电警示铭牌 (512x256)
    H_p, W_p = 256, 512
    yel = np.array([0.86, 0.66, 0.11], np.float32)
    blk = np.array([0.05, 0.05, 0.045], np.float32)
    red = np.array([0.76, 0.09, 0.06], np.float32)
    warn = np.broadcast_to(yel, (H_p, W_p, 3)).copy()

    # 上下黑黄斜纹警戒带 + 粗黑框
    gy, gx = np.mgrid[0:H_p, 0:W_p].astype(np.float32)
    stripe = (((gx + gy) // 18) % 2) == 0
    band = (gy < 24) | (gy >= H_p - 24)
    warn[band & stripe] = blk
    frame = ((gy >= 24) & (gy < 31)) | ((gy >= H_p - 31) & (gy < H_p - 24)) | (gx < 12) | (gx >= W_p - 12)
    warn[frame] = blk

    # 左侧红边警示三角 + 高压闪电符号
    draw_poly_top(warn, [(96, 48), (28, 204), (164, 204)], red)
    draw_poly_top(warn, [(96, 76), (48, 190), (144, 190)], yel)
    # 黑色锯齿高压闪电
    draw_poly_top(warn, [(102, 92), (76, 142), (98, 142), (82, 184), (118, 132), (96, 132)], blk)

    # 右侧文字：「止步」 + 分隔黑线 + 「高压危险」
    fill_rect_top(warn, 178, 122, 488, 129, blk)
    draw_cn_glyph(warn, "止", 242, 44, 7, red)
    draw_cn_glyph(warn, "步", 342, 44, 7, red)
    for idx, ch in enumerate("高压危险"):
        draw_cn_glyph(warn, ch, 184 + idx * 76, 144, 6.5, blk)

    # 边角锈渍做旧
    wg = fbm(H_p, 8, 8, 4, rng, w=W_p)
    edge_d = np.minimum(np.minimum(gx / W_p, 1.0 - gx / W_p) * 2.0, np.minimum(gy / H_p, 1.0 - gy / H_p))
    rm = np.clip((0.12 - edge_d) * 4.5 + (wg - 0.75) * 3.0, 0.0, 1.0)
    warn *= (0.82 + 0.18 * wg)[..., None]
    warn = mix(warn, np.array([0.30, 0.13, 0.055], np.float32), rm * 0.85)

    # 4) 棕色釉面陶瓷套管微纹理 (256px 足够细腻且严控体积在 ~330KB)
    m_cer1 = fbm(256, 6, 6, 3, rng)
    cer = mix(np.array([0.28, 0.11, 0.055], np.float32), np.array([0.42, 0.17, 0.085], np.float32), m_cer1)

    return {
        "tank_bc": make_image("T_Tr_Tank_BC", paint),
        "tank_r": make_image("T_Tr_Tank_R", tank_r, True),
        "tank_n": make_image("T_Tr_Tank_N", tank_n, True),
        "dial_bc": make_image("T_Tr_Dial_BC", dial),
        "warn_bc": make_image("T_Tr_Warn_BC", warn),
        "cer_bc": make_image("T_Tr_Ceramic_BC", cer),
    }


def build_transformer():
    tex = gen_transformer_textures()
    m_tank = pbr("M_Tr_Tank", (0.11, 0.21, 0.14), 0.56, 0.55, tex["tank_bc"], tex["tank_r"], tex["tank_n"], 0.75)
    m_dark = pbr("M_Tr_DarkSteel", (0.14, 0.15, 0.14), 0.62, 0.78, None, tex["tank_r"], tex["tank_n"], 0.45)
    m_cer = pbr("M_Tr_Ceramic", (0.34, 0.13, 0.065), 0.16, 0.04, tex["cer_bc"])
    m_brass = pbr("M_Tr_Brass", (0.72, 0.54, 0.22), 0.30, 0.92)
    m_copper = pbr("M_Tr_Copper", (0.68, 0.34, 0.18), 0.36, 0.90)
    m_dial = pbr("M_Tr_Dial", (0.85, 0.82, 0.70), 0.25, 0.0, tex["dial_bc"])
    m_warn = pbr("M_Tr_Warn", (0.85, 0.66, 0.12), 0.38, 0.15, tex["warn_bc"])
    m_glass = pbr("M_Tr_SightGlass", (0.72, 0.52, 0.18), 0.08, 0.05)

    mb = MB([m_tank, m_dark, m_cer, m_brass, m_copper, m_dial, m_warn, m_glass], uv_scale=1.2)

    # 1) 底部双槽钢底座导轨 (Z=0.0..0.085)
    for sx in (-0.23, 0.23):
        mb.box(sx - 0.055, sx + 0.055, -0.275, 0.275, 0.0, 0.085, m_dark, bevel=0.004)
        # 脚螺栓耳
        for sy in (-0.25, 0.25):
            mb.cyl((sx, sy, 0.092), "z", 0.012, 0.016, m_brass, segs=6)
    mb.box(-0.26, 0.26, -0.22, -0.15, 0.025, 0.080, m_dark)
    mb.box(-0.26, 0.26, 0.15, 0.22, 0.025, 0.080, m_dark)
    # 接地铜排与接地螺栓
    mb.box(0.285, 0.305, -0.23, -0.18, 0.04, 0.14, m_copper)
    mb.cyl((0.308, -0.205, 0.09), "x", 0.012, 0.018, m_brass, segs=6)

    # 2) 厚重墨绿锈蚀钢板主油箱 + 螺栓顶盖法兰 (Z=0.085..1.20)
    mb.box(-0.285, 0.285, -0.24, 0.24, 0.085, 1.155, m_tank, bevel=0.010)
    # 顶部螺栓压盖法兰
    mb.box(-0.305, 0.305, -0.26, 0.26, 1.145, 1.20, m_tank, bevel=0.006)
    # 沿顶盖周边一圈六角螺栓
    for bx in np.linspace(-0.28, 0.28, 6):
        for by in (-0.242, 0.242):
            mb.cyl((float(bx), by, 1.208), "z", 0.009, 0.016, m_dark, segs=6)
    for by in (-0.15, 0.0, 0.15):
        for bx in (-0.288, 0.288):
            mb.cyl((bx, by, 1.208), "z", 0.009, 0.016, m_dark, segs=6)
    # 四角起吊耳环
    for sx in (-0.27, 0.27):
        for sy in (-0.22, 0.22):
            mb.box(sx - 0.012, sx + 0.012, sy - 0.022, sy + 0.022, 1.20, 1.255, m_dark, bevel=0.003)

    # 3) 左右两侧各 6 片散热翅片 + 上下油路联管 (X 延展至 ±0.38 -> widthX = 0.76m)
    fin_ys = np.linspace(-0.195, 0.195, 6)
    for side in (-1.0, 1.0):
        x_in = side * 0.285
        x_out = side * 0.380
        xa, xb = min(x_in, x_out), max(x_in, x_out)
        # 上下联箱圆管
        for hz in (0.28, 1.00):
            mb.cyl((side * 0.325, 0.0, hz), "y", 0.020, 0.43, m_tank, segs=12)
            mb.cyl((side * 0.295, -0.14, hz), "x", 0.022, 0.045, m_tank, segs=10)
            mb.cyl((side * 0.295, 0.14, hz), "x", 0.022, 0.045, m_tank, segs=10)
        for fy in fin_ys:
            mb.box(xa, xb, float(fy) - 0.010, float(fy) + 0.010, 0.21, 1.07, m_tank, bevel=0.003)

    # 4) 顶部圆柱储油柜 + 支架 + 呼吸器 + 端面油位观察窗
    cons_y, cons_z = 0.115, 1.465
    mb.cyl((0.0, cons_y, cons_z), "x", 0.108, 0.48, m_tank, segs=22)
    # 两端封头法兰
    for ex in (-0.242, 0.242):
        mb.cyl((ex, cons_y, cons_z), "x", 0.114, 0.016, m_dark, segs=22)
    # 两侧斜支架腿
    for sx in (-0.16, 0.16):
        mb.box(sx - 0.016, sx + 0.016, cons_y - 0.022, cons_y + 0.022, 1.20, 1.38, m_dark, bevel=0.003)
        mb.box(sx - 0.024, sx + 0.024, cons_y - 0.08, cons_y + 0.08, 1.355, 1.385, m_dark, bevel=0.002)
    # 储油柜连箱鹅颈油管 + 顶注油口
    mb.tube_path(
        [(0.0, cons_y, 1.36), (0.0, cons_y + 0.04, 1.27), (0.0, cons_y - 0.02, 1.20)],
        0.019,
        m_tank,
        segs=10,
    )
    mb.cyl((0.0, cons_y, 1.588), "z", 0.028, 0.040, m_dark, segs=12)
    mb.cyl((0.0, cons_y, 1.612), "z", 0.036, 0.014, m_brass, segs=12)
    # 端面油位观察窗（正面侧可见的斜向凸窗 + 右端面圆形油位镜）
    mb.cyl((0.252, cons_y, cons_z), "x", 0.046, 0.016, m_brass, segs=16)
    mb.cyl((0.258, cons_y, cons_z), "x", 0.035, 0.008, m_glass, segs=16)
    # 正面油位观察窗（便于正面一眼看到储油柜油位镜）
    mb.cyl((-0.13, cons_y - 0.108, cons_z), "y", 0.038, 0.024, m_brass, segs=16)
    mb.cyl((-0.13, cons_y - 0.118, cons_z), "y", 0.028, 0.008, m_glass, segs=16)
    # 吸湿器管
    mb.tube_path(
        [(-0.24, cons_y, cons_z - 0.02), (-0.28, cons_y, cons_z - 0.04), (-0.28, cons_y, 1.24)],
        0.009,
        m_dark,
        segs=8,
    )
    mb.cyl((-0.28, cons_y, 1.21), "z", 0.022, 0.065, m_glass, segs=12)

    # 5) 3根棕色罗纹陶瓷高压绝缘套管 + 黄铜接线柱 (顶端 Z=1.68m!)
    for bx in (-0.175, 0.0, 0.175):
        by = -0.115
        # 底座固定法兰与螺栓
        mb.cyl((bx, by, 1.215), "z", 0.048, 0.030, m_dark, segs=14)
        # 5片罗纹陶瓷伞裙（车削生成）
        prof = [(0.028, 1.225)]
        z_cur = 1.245
        for _ in range(5):
            prof.extend([
                (0.023, z_cur),
                (0.046, z_cur + 0.022),
                (0.047, z_cur + 0.034),
                (0.024, z_cur + 0.056),
            ])
            z_cur += 0.065
        prof.append((0.026, 1.585))
        mb.lathe((bx, by, 0.0), prof, m_cer, segs=14, cap_bot=True, cap_top=True)
        # 黄铜接线帽 + 螺纹杆 + 铜线耳 (最高点 Z=1.68)
        mb.cyl((bx, by, 1.600), "z", 0.022, 0.028, m_brass, segs=12)
        mb.cyl((bx, by, 1.646), "z", 0.009, 0.068, m_brass, segs=10)
        mb.cyl((bx, by, 1.635), "z", 0.016, 0.014, m_brass, segs=6)
        mb.cyl((bx, by, 1.662), "z", 0.016, 0.014, m_brass, segs=6)
        mb.box(bx - 0.008, bx + 0.008, by - 0.042, by + 0.012, 1.644, 1.656, m_copper, bevel=0.002)

    # 6) 正面嵌入式圆形模拟油温/电压表盘 (X=-0.12, Z=0.96, Y=-0.24..-0.285)
    gx, gz = -0.115, 0.965
    mb.cyl((gx, -0.252, gz), "y", 0.088, 0.034, m_dark, segs=24)
    mb.cyl((gx, -0.268, gz), "y", 0.080, 0.014, m_brass, segs=24)
    # 表盘平贴面 (精确 fit 圆形表盘贴图)
    mb.box(gx - 0.070, gx + 0.070, -0.276, -0.272, gz - 0.070, gz + 0.070, m_dial, fit=(0.0, 1.0, 0.0, 1.0))
    # 突出外环挡住方形贴图四角，呈现完美圆形表盘
    bezel_prof = [
        (0.068, -0.020), (0.084, -0.020), (0.086, 0.006),
        (0.078, 0.012), (0.066, 0.006), (0.066, -0.020),
    ]
    mb.lathe((gx, -0.274, gz), bezel_prof, m_dark, segs=24, axis="y")
    mb.cyl((gx, -0.278, gz), "y", 0.009, 0.010, m_brass, segs=12)

    # 右上角分接开关旋钮与机械铭牌 (X=+0.12, Z=0.965)
    mb.box(0.035, 0.225, -0.252, -0.238, 0.895, 1.035, m_dark, bevel=0.004)
    mb.cyl((0.13, -0.265, 0.965), "y", 0.038, 0.028, m_brass, segs=14)
    mb.box(0.116, 0.144, -0.288, -0.265, 0.925, 1.005, m_dark, bevel=0.003)

    # 7) 复古黄黑「止步 高压危险」闪电警示铭牌 (X=0.0, Z=0.70, 0.38 x 0.19m)
    mb.box(-0.192, 0.192, -0.250, -0.238, 0.608, 0.798, m_dark, bevel=0.003)
    mb.box(-0.186, 0.186, -0.254, -0.249, 0.614, 0.792, m_warn, fit=(0.0, 1.0, 0.0, 1.0))
    for rx in (-0.172, 0.172):
        for rz in (0.628, 0.778):
            mb.cyl((rx, -0.255, rz), "y", 0.005, 0.005, m_brass, segs=8)

    # 8) 下部检修螺栓盖板 + 6片倾斜散热百叶 + 放油阀 (Z=0.14..0.54)
    mb.box(-0.225, 0.225, -0.262, -0.238, 0.145, 0.545, m_tank, bevel=0.006)
    # 检修盖四周8颗螺栓
    for bx in (-0.202, -0.07, 0.07, 0.202):
        for bz in (0.168, 0.522):
            mb.cyl((bx, -0.266, bz), "y", 0.008, 0.012, m_dark, segs=6)
    # 6片倾斜散热百叶
    mb.box(-0.175, 0.175, -0.265, -0.258, 0.21, 0.455, m_dark)  # 百叶暗槽背景
    for k in range(6):
        lz = 0.235 + k * 0.038
        mb.box(-0.165, 0.165, -0.282, -0.258, lz - 0.007, lz + 0.007, m_tank, bevel=0.002, rot=(0.45, 0, 0))
    # 检修盖铁拉手 + 底部放油阀
    mb.tube_path(
        [(-0.06, -0.260, 0.49), (-0.06, -0.290, 0.49), (0.06, -0.290, 0.49), (0.06, -0.260, 0.49)],
        0.007,
        m_dark,
        segs=8,
    )
    mb.cyl((0.18, -0.272, 0.115), "y", 0.016, 0.042, m_brass, segs=10)
    mb.cyl((0.18, -0.285, 0.140), "z", 0.006, 0.028, m_brass, segs=8)
    mb.box(0.155, 0.205, -0.289, -0.281, 0.148, 0.156, m_dark)

    # 后部防撞护栏/接线护框，使整体 depthZ 精确对齐 0.58m (Y=-0.29..+0.29)
    mb.box(-0.22, 0.22, 0.24, 0.29, 0.35, 0.72, m_dark, bevel=0.005)

    obj = mb.finish("Prop_Transformer_90s")
    return [obj]


# =============================================================================
# 7. 模型 3：门厅 12 格老式铁皮信报箱墙 + 上方封楼公告栏 (prop_mailbox_90s.glb)
#    glTF: X in [-0.62, +0.62] (W=1.24m), Y in [0.96, 2.44] (ref floor Y=0), Z in [0.0, 0.22]
#    Blender: X in [-0.62, +0.62], Y in [-0.22, 0.0], Z in [0.96, 2.44]
# =============================================================================
def gen_mailbox_textures():
    n = TEX
    rng = np.random.default_rng(6020)

    # 1) 12格信报箱体工业灰绿铁皮通用贴图 (Albedo + Roughness + Normal)
    m1 = fbm(n, 6, 6, 5, rng)
    m2 = fbm(n, 22, 22, 4, rng)
    metal_c = mix(np.array([0.24, 0.31, 0.28], np.float32), np.array([0.33, 0.41, 0.37], np.float32), m1)
    rust = np.clip((m2 - 0.68) * 3.8, 0.0, 1.0)
    metal_c = mix(metal_c, np.array([0.36, 0.16, 0.075], np.float32), rust * 0.78)
    metal_r = np.clip(0.45 + 0.25 * m1 + 0.38 * rust, 0.26, 0.94)
    metal_n = normal_from_height(m1 * 0.3 + m2 * 0.5 - rust * 0.4, 1.6)

    # 2) 12格独立门板图集贴图 (512x512, 4列 x 3行，带清晰喷字户号 101-602 与边角锈渍)
    atlas = metal_c.copy()
    atlas_r = metal_r.copy()
    units = [
        ["101", "102", "201", "202"],
        ["301", "302", "401", "402"],
        ["501", "502", "601", "602"],
    ]
    cw = n // 4  # 128
    ch = n // 3  # 170
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)

    for r in range(3):
        for c in range(4):
            x0 = c * cw
            y0 = r * ch  # top-down pixel coord
            # 单元格暗边与边缘锈框
            fill_rect_top(atlas, x0, y0, x0 + cw, y0 + 5, (0.28, 0.14, 0.07), alpha=0.65)
            fill_rect_top(atlas, x0, y0 + ch - 7, x0 + cw, y0 + ch, (0.30, 0.14, 0.06), alpha=0.72)
            fill_rect_top(atlas, x0, y0, x0 + 5, y0 + ch, (0.28, 0.15, 0.08), alpha=0.55)
            fill_rect_top(atlas, x0 + cw - 5, y0, x0 + cw, y0 + ch, (0.26, 0.14, 0.07), alpha=0.55)
            # 压印装饰内线框
            fill_rect_top(atlas, x0 + 10, y0 + 14, x0 + cw - 10, y0 + 17, (0.17, 0.23, 0.20), alpha=0.8)
            fill_rect_top(atlas, x0 + 10, y0 + ch - 16, x0 + cw - 10, y0 + ch - 13, (0.17, 0.23, 0.20), alpha=0.8)
            # 户号白色/淡黄油漆喷字（居中偏中下，清晰可读）
            code = units[r][c]
            # 微暗底衬让喷字有 stenciled 边缘层次
            draw_text_5x7(atlas, code, x0 + 21, y0 + 82, 4.4, (0.12, 0.15, 0.13), spacing=1.2, alpha=0.55)
            draw_text_5x7(atlas, code, x0 + 19, y0 + 80, 4.4, (0.86, 0.84, 0.72), spacing=1.2, alpha=0.92)
            # 锁孔周围手汗磨损发暗
            draw_circle_top(atlas, x0 + cw - 24, y0 + ch * 0.56, 15, (0.16, 0.14, 0.11), filled=True, alpha=0.35)

    # 轻微划痕覆盖
    atlas = mix(atlas, np.array([0.45, 0.44, 0.40], np.float32), np.clip((m2 - 0.84) * 5.0, 0.0, 0.4))

    # 3) 深棕旧木框纹理
    u_wood = np.linspace(0, 1, n, dtype=np.float32)[None, :]
    grain = np.sin(u_wood * 85.0 + fbm(n, 4, 16, 3, rng) * 7.0) * 0.5 + 0.5
    wood_c = mix(np.array([0.14, 0.08, 0.045], np.float32), np.array([0.26, 0.15, 0.085], np.float32), grain * 0.65 + m1 * 0.35)
    wood_r = np.clip(0.58 + 0.24 * m1, 0.35, 0.90)
    wood_n = normal_from_height(grain * 0.45 + m2 * 0.25, 1.5)

    # 4) 1999 泛黄「封楼通告」纸 + 鲜红方形公章贴图 (512x512)
    pap = np.full((n, n, 3), np.array([0.85, 0.79, 0.62], np.float32), np.float32)
    pnoise = fbm(n, 8, 8, 4, rng)
    pfine = fbm(n, 26, 26, 3, rng)
    pap *= (0.88 + 0.14 * pnoise)[..., None]
    # 纸边缘受潮发黄褐
    ey = np.minimum(yy / n, 1.0 - yy / n)
    ex = np.minimum(xx / n, 1.0 - xx / n)
    ed = np.minimum(ex, ey)
    age_b = np.clip((0.14 - ed) * 4.5, 0.0, 1.0)
    pap = mix(pap, np.array([0.56, 0.45, 0.28], np.float32), age_b * 0.65)
    # 折痕十字线
    fill_rect_top(pap, 0, n // 2 - 2, n, n // 2 + 2, (0.64, 0.56, 0.40), alpha=0.45)

    # 顶部红头文件抬头线 + 「封楼通告」大红标题
    red_ink = np.array([0.74, 0.09, 0.07], np.float32)
    blk_ink = np.array([0.14, 0.13, 0.11], np.float32)
    fill_rect_top(pap, 36, 118, n - 36, 125, red_ink)
    fill_rect_top(pap, 36, 130, n - 36, 133, red_ink)
    for i, ch in enumerate("封楼通告"):
        draw_cn_glyph(pap, ch, 84 + i * 90, 38, 7.2, red_ink)

    # 模拟铅印正文段落横行（不均匀字块，真实可读排版感）
    rng_txt = np.random.default_rng(199910)
    for line_i in range(9):
        ly = 158 + line_i * 26
        x_cur = 86 if line_i in (0, 4) else 48
        x_end = n - 52 if line_i not in (3, 8) else n - 145
        while x_cur < x_end:
            seg_w = int(rng_txt.integers(14, 46))
            if x_cur + seg_w > x_end:
                seg_w = x_end - x_cur
            fill_rect_top(pap, x_cur, ly, x_cur + seg_w, ly + 9, blk_ink, alpha=0.82)
            x_cur += seg_w + int(rng_txt.integers(5, 11))

    # 落款日期 1999.10.28
    draw_text_5x7(pap, "1999.10.28", 274, 422, 3.0, blk_ink, spacing=1.0, alpha=0.88)

    # 右下角鲜红方形公章（双框 + 内部篆印笔画纹理）
    sx0, sy0, ssz = 338, 344, 116
    seal_col = np.array([0.82, 0.07, 0.06], np.float32)
    fill_rect_top(pap, sx0, sy0, sx0 + ssz, sy0 + 9, seal_col, alpha=0.92)
    fill_rect_top(pap, sx0, sy0 + ssz - 9, sx0 + ssz, sy0 + ssz, seal_col, alpha=0.92)
    fill_rect_top(pap, sx0, sy0, sx0 + 9, sy0 + ssz, seal_col, alpha=0.92)
    fill_rect_top(pap, sx0 + ssz - 9, sy0, sx0 + ssz, sy0 + ssz, seal_col, alpha=0.92)
    # 印章内部四格红字纹
    for ix in range(2):
        for iy in range(2):
            gx0 = sx0 + 18 + ix * 44
            gy0 = sy0 + 18 + iy * 44
            fill_rect_top(pap, gx0, gy0, gx0 + 34, gy0 + 6, seal_col, alpha=0.88)
            fill_rect_top(pap, gx0, gy0 + 14, gx0 + 34, gy0 + 20, seal_col, alpha=0.88)
            fill_rect_top(pap, gx0 + 14, gy0, gx0 + 20, gy0 + 34, seal_col, alpha=0.88)
            fill_rect_top(pap, gx0 + 4, gy0 + 28, gx0 + 32, gy0 + 34, seal_col, alpha=0.88)
    # 印泥微斑驳
    pap = mix(pap, pap * (0.92 + 0.10 * pfine)[..., None], 0.35)

    # 5) 右侧辅助泛黄抄表安排小通告纸 (256x256)
    sl = np.full((256, 256, 3), np.array([0.81, 0.76, 0.60], np.float32), np.float32)
    sl *= (0.88 + 0.14 * fbm(256, 6, 6, 3, rng))[..., None]
    fill_rect_top(sl, 22, 50, 234, 54, (0.16, 0.22, 0.34))
    draw_text_5x7(sl, "404-INFO", 48, 20, 3.2, (0.14, 0.18, 0.28))
    for li in range(8):
        ly = 72 + li * 20
        fill_rect_top(sl, 26, ly, 226 - (li % 3) * 28, ly + 6, (0.18, 0.18, 0.16), alpha=0.78)
    draw_circle_top(sl, 188, 212, 22, (0.76, 0.10, 0.08), filled=False, thickness=4.0, alpha=0.82)

    return {
        "metal_bc": make_image("T_MB_Metal_BC", metal_c),
        "metal_r": make_image("T_MB_Metal_R", metal_r, True),
        "metal_n": make_image("T_MB_Metal_N", metal_n, True),
        "atlas_bc": make_image("T_MB_Doors_BC", atlas),
        "atlas_r": make_image("T_MB_Doors_R", atlas_r, True),
        "wood_bc": make_image("T_MB_Wood_BC", wood_c),
        "wood_r": make_image("T_MB_Wood_R", wood_r, True),
        "wood_n": make_image("T_MB_Wood_N", wood_n, True),
        "notice_bc": make_image("T_MB_Notice_BC", pap),
        "slip_bc": make_image("T_MB_Slip_BC", sl),
    }


def build_mailbox():
    tex = gen_mailbox_textures()
    m_cab = pbr("M_MB_Cabinet", (0.28, 0.36, 0.32), 0.55, 0.62, tex["metal_bc"], tex["metal_r"], tex["metal_n"], 0.65)
    m_door = pbr("M_MB_DoorAtlas", (0.30, 0.38, 0.34), 0.52, 0.58, tex["atlas_bc"], tex["atlas_r"], tex["metal_n"], 0.65)
    m_dark = pbr("M_MB_SlotDark", (0.04, 0.045, 0.045), 0.90, 0.25)
    m_brass = pbr("M_MB_Brass", (0.72, 0.55, 0.22), 0.30, 0.92)
    m_wood = pbr("M_MB_Wood", (0.20, 0.11, 0.06), 0.65, 0.0, tex["wood_bc"], tex["wood_r"], tex["wood_n"], 0.75)
    m_felt = pbr("M_MB_BoardBack", (0.14, 0.20, 0.15), 0.92, 0.0)
    m_notice = pbr("M_MB_NoticePaper", (0.84, 0.78, 0.62), 0.86, 0.0, tex["notice_bc"])
    m_slip = pbr("M_MB_SlipPaper", (0.80, 0.75, 0.59), 0.88, 0.0, tex["slip_bc"])
    # 清透暗底镜面玻璃（零漫反射发白雾化，确保封楼通告与鲜红公章锐利清晰）
    m_glass = pbr("M_MB_Glass", (0.04, 0.07, 0.06), 0.05, 0.02, alpha=0.14, ior=1.5)

    mb = MB([m_cab, m_door, m_dark, m_brass, m_wood, m_felt, m_notice, m_slip, m_glass], uv_scale=1.2)

    # ==============================================================
    # A) 下部 3x4 共 12 格老式灰绿铁皮信报箱体 (Z=0.96..1.80, X=-0.62..+0.62, Y=-0.22..0.0)
    # ==============================================================
    # 外箱壳主体 (背面紧贴 Y=0.0)
    mb.box(-0.62, 0.62, -0.192, 0.0, 0.96, 1.80, m_cab, bevel=0.008)
    # 顶部防雨挑檐斜边
    mb.box(-0.62, 0.62, -0.214, 0.0, 1.786, 1.80, m_cab, bevel=0.003)
    # 前面内凹暗槽背底（形成每扇小门四周清晰暗缝）
    mb.box(-0.596, 0.596, -0.196, -0.188, 0.984, 1.772, m_dark)

    # 3行 x 4列 独立小门 + 防雨投递口唇边 + 黄铜锁孔 + 小合页
    # 注意图集 row=0(顶部 101-202) 对应最高行 Z，v 范围 [2/3, 1.0]
    pad_x, pad_z = 0.028, 0.026
    inner_w = 1.24 - 2 * pad_x
    inner_h = (1.782 - 0.96) - 2 * pad_z
    cell_w = inner_w / 4.0
    cell_h = inner_h / 3.0
    gap = 0.007

    for r in range(3):
        # r=0 为最上排 (101..202)
        z_top = 1.782 - pad_z - r * cell_h
        z_bot = z_top - cell_h
        fv1 = 1.0 - r / 3.0
        fv0 = 1.0 - (r + 1) / 3.0
        for c in range(4):
            x_left = -0.62 + pad_x + c * cell_w
            x_right = x_left + cell_w
            fu0 = c / 4.0
            fu1 = (c + 1) / 4.0

            dx0, dx1 = x_left + gap, x_right - gap
            dz0, dz1 = z_bot + gap, z_top - gap
            # 独立小门板（精确映射该格户号贴图）
            mb.box(
                dx0, dx1, -0.204, -0.194, dz0, dz1,
                m_door, bevel=0.003, wear=m_cab,
                fit=(fu0 + 0.008, fu1 - 0.008, fv0 + 0.008, fv1 - 0.008),
            )
            # 投递口黑色暗槽
            sx0, sx1 = dx0 + 0.036, dx1 - 0.036
            sz1 = dz1 - 0.028
            sz0 = sz1 - 0.022
            mb.box(sx0, sx1, -0.206, -0.198, sz0, sz1, m_dark)
            # 防雨投递口外翘唇边（最前缘达 Y=-0.220 -> glTF Z=+0.22m）
            mb.box(sx0 - 0.008, sx1 + 0.008, -0.220, -0.203, sz1 - 0.004, sz1 + 0.008, m_cab, bevel=0.002, rot=(-0.22, 0, 0))
            # 右侧圆形黄铜锁芯 + 竖向钥匙孔
            lx = dx1 - 0.028
            lz = (dz0 + dz1) * 0.5 - 0.015
            mb.cyl((lx, -0.207, lz), "y", 0.012, 0.008, m_brass, segs=12)
            mb.box(lx - 0.0018, lx + 0.0018, -0.212, -0.209, lz - 0.006, lz + 0.006, m_dark)
            # 左侧两颗小合页转轴
            for hz in (dz0 + 0.042, dz1 - 0.048):
                mb.cyl((dx0 + 0.002, -0.204, hz), "z", 0.004, 0.020, m_cab, segs=8)

            # 401 (r=1,c=2) 与 602 (r=2,c=3) 露出一角泛黄旧信封/水费单
            if (r == 1 and c == 2) or (r == 2 and c == 3):
                mb.box(sx0 + 0.03, sx0 + 0.11, -0.218, -0.200, sz0 + 0.004, sz0 + 0.012, m_slip, rot=(0.18, 0.0, 0.08))

    # ==============================================================
    # B) 上方深棕旧木框玻璃公告栏 (Z=1.90..2.44, X=-0.59..+0.59, Y=-0.095..0.0)
    # ==============================================================
    # 木箱背板与四周深棕木框 (背面贴 Y=0.0)
    mb.box(-0.59, 0.59, -0.022, 0.0, 1.90, 2.44, m_wood, bevel=0.004)
    # 内部暗绿绒布/软木衬板
    mb.box(-0.535, 0.535, -0.028, -0.020, 1.955, 2.385, m_felt)
    # 四周厚木边框 (上/下/左/右)
    mb.box(-0.59, 0.59, -0.092, 0.0, 2.385, 2.44, m_wood, bevel=0.006)
    mb.box(-0.59, 0.59, -0.092, 0.0, 1.90, 1.955, m_wood, bevel=0.006)
    mb.box(-0.59, -0.535, -0.092, 0.0, 1.955, 2.385, m_wood, bevel=0.006)
    mb.box(0.535, 0.59, -0.092, 0.0, 1.955, 2.385, m_wood, bevel=0.006)
    # 顶部装饰木檐线
    mb.box(-0.605, 0.605, -0.102, 0.0, 2.426, 2.44, m_wood, bevel=0.003)
    # 左侧铜合页 + 右侧铜搭扣
    for hz in (2.02, 2.32):
        mb.box(-0.594, -0.584, -0.075, -0.045, hz - 0.025, hz + 0.025, m_brass)
    mb.box(0.584, 0.598, -0.078, -0.050, 2.14, 2.20, m_brass, bevel=0.002)

    # 泛黄微卷边 1999 「封楼通告」纸 (带真实右下角卷翘 3D 网格 + 4颗铜图钉)
    nx0, nx1 = -0.36, 0.14
    nz0, nz1 = 1.98, 2.36
    paper_grid = []
    rows_p, cols_p = 7, 7
    for rr in range(rows_p):
        v = rr / (rows_p - 1)  # 0=bottom, 1=top
        z = nz0 + v * (nz1 - nz0)
        row_pts = []
        for cc in range(cols_p):
            u = cc / (cols_p - 1)  # 0=left, 1=right
            x = nx0 + u * (nx1 - nx0)
            # 右下角 (u->1, v->0) 微微向前卷翘
            curl = (max(0.0, u - 0.45) ** 2) * (max(0.0, 0.55 - v) ** 2) * 0.065
            wave = math.sin(u * math.pi) * math.sin(v * math.pi) * 0.003
            y = -0.032 - curl - wave
            row_pts.append((x, y, z))
        paper_grid.append(row_pts)
    mb.uv_quad_grid(paper_grid, m_notice, smooth=True)
    # 图钉（左上、右上、左下；右下故意脱落形成卷边感！）
    for tx, tz in ((nx0 + 0.018, nz1 - 0.018), (nx1 - 0.018, nz1 - 0.018), (nx0 + 0.018, nz0 + 0.018)):
        mb.cyl((tx, -0.035, tz), "y", 0.006, 0.006, m_brass, segs=10)

    # 右侧附贴一张略倾斜的泛黄旧抄表通知单
    mb.box(0.20, 0.47, -0.034, -0.029, 2.04, 2.33, m_slip, fit=(0.0, 1.0, 0.0, 1.0), rot=(0.0, 0.04, 0.0))
    mb.cyl((0.335, -0.036, 2.312), "y", 0.006, 0.006, m_brass, segs=10)

    # 玻璃护罩（薄透清玻，不遮挡通告文字与红公章）
    mb.box(-0.538, 0.538, -0.078, -0.073, 1.952, 2.388, m_glass)

    obj = mb.finish("Prop_Mailbox_90s")
    return [obj]


# =============================================================================
# 8. 模型 4：老周传达室桌面三件套 (prop_duty_desk_set_90s.glb)
#    glTF: widthX=0.92, heightY=0.42, depthZ=0.42, minY=0, front +Z
#    Blender: X in [-0.46, +0.46], Y in [-0.21, +0.21], Z in [0.0, 0.42]
# =============================================================================
def gen_desk_set_textures():
    n = TEX
    rng = np.random.default_rng(4049)

    # 1) 1990年代老式红漆白花纹保温热水瓶柱面贴图 (512x512, u=0.5 对准正面)
    m1 = fbm(n, 8, 8, 4, rng)
    m2 = fbm(n, 24, 24, 3, rng)
    red_base = mix(np.array([0.56, 0.06, 0.05], np.float32), np.array([0.72, 0.09, 0.07], np.float32), m1)
    cream = np.array([0.92, 0.89, 0.80], np.float32)
    gold = np.array([0.84, 0.67, 0.24], np.float32)
    pink = np.array([0.90, 0.64, 0.62], np.float32)

    # 上下经典金色与白色回纹/细装饰环带
    for y0, y1, col in (
        (24, 34, gold), (42, 48, cream), (54, 58, gold),
        (n - 58, n - 54, gold), (n - 48, n - 42, cream), (n - 34, n - 24, gold),
    ):
        fill_rect_top(red_base, 0, y0, n, y1, col)

    # 正面(cx=256)与背面(cx=0/512)复古白牡丹/月季花纹与枝叶
    for cx_f in (256.0, 64.0, 448.0):
        cy_f = 248.0
        # 白色卷曲叶蔓
        for dx, dy, rad in ((-52, 26, 22), (56, 18, 22), (-36, -54, 18), (44, -48, 18)):
            draw_circle_top(red_base, cx_f + dx, cy_f + dy, rad, cream, filled=False, thickness=4.5, alpha=0.88)
        draw_line_top(red_base, cx_f - 78, cy_f + 46, cx_f + 78, cy_f - 36, cream, thickness=3.5, alpha=0.85)
        # 8瓣大牡丹花朵（中心正面更大）
        sc = 1.0 if abs(cx_f - 256.0) < 10 else 0.72
        for k in range(8):
            ang = k * math.pi / 4.0
            px = cx_f + math.cos(ang) * 34 * sc
            py = cy_f + math.sin(ang) * 30 * sc
            draw_circle_top(red_base, px, py, 22 * sc, cream, filled=True, alpha=0.92)
            draw_circle_top(red_base, px, py, 14 * sc, pink, filled=True, alpha=0.55)
        draw_circle_top(red_base, cx_f, cy_f, 18 * sc, gold, filled=True, alpha=0.95)
        draw_circle_top(red_base, cx_f, cy_f, 10 * sc, cream, filled=True, alpha=0.90)
        # 旁边小花蕾
        draw_circle_top(red_base, cx_f + 62 * sc, cy_f - 66 * sc, 13 * sc, cream, filled=True, alpha=0.9)
        draw_circle_top(red_base, cx_f - 64 * sc, cy_f + 62 * sc, 11 * sc, cream, filled=True, alpha=0.9)

    # 底沿与瓶身微掉漆露马口铁
    yy = np.mgrid[0:n, 0:n][0].astype(np.float32)
    chip = np.clip((0.06 - yy / n) * 14.0 + (m2 - 0.78) * 3.5, 0.0, 1.0)
    red_base = mix(red_base, np.array([0.55, 0.56, 0.57], np.float32), chip * 0.65)
    therm_r = np.clip(0.24 + 0.18 * m1 + 0.35 * chip, 0.16, 0.78)

    # 2) 摊开的泛黄抄表台账登记本双页贴图 (512x512, 左页 u=0..0.5, 右页 u=0.5..1.0)
    led = np.full((n, n, 3), np.array([0.86, 0.80, 0.63], np.float32), np.float32)
    pnoise = fbm(n, 8, 8, 4, rng)
    led *= (0.87 + 0.15 * pnoise)[..., None]
    # 中缝阴影
    xx = np.mgrid[0:n, 0:n][1].astype(np.float32)
    spine_d = np.abs(xx - n * 0.5) / (n * 0.5)
    spine_sh = np.exp(-((spine_d / 0.085) ** 2)) * 0.42
    led *= (1.0 - spine_sh)[..., None]

    grid_g = np.array([0.32, 0.44, 0.35], np.float32)
    ink_b = np.array([0.11, 0.16, 0.34], np.float32)  # 英雄钢笔蓝黑墨水
    ink_r = np.array([0.78, 0.09, 0.07], np.float32)  # 老周红笔批注

    for page_idx, px0 in enumerate((18, 272)):
        pw = 222
        # 页头双红线 + 「抄表台账」抬头
        fill_rect_top(led, px0, 56, px0 + pw, 59, ink_r, alpha=0.85)
        fill_rect_top(led, px0, 63, px0 + pw, 65, ink_r, alpha=0.85)
        for ci, ch in enumerate("抄表台账"):
            draw_cn_glyph(led, ch, px0 + 26 + ci * 46, 18, 3.3, ink_b, alpha=0.85)
        # 外框与列分隔线
        fill_rect_top(led, px0, 74, px0 + pw, 77, grid_g, alpha=0.85)
        fill_rect_top(led, px0, 476, px0 + pw, 479, grid_g, alpha=0.85)
        for lx in (px0, px0 + 54, px0 + 116, px0 + 168, px0 + pw):
            fill_rect_top(led, lx, 74, lx + 2, 479, grid_g, alpha=0.80)
        # 12行表格横线与手写户号/表数
        for row_i in range(12):
            ry = 104 + row_i * 31
            fill_rect_top(led, px0, ry, px0 + pw, ry + 2, grid_g, alpha=0.68)
            room = f"{1 + page_idx * 3 + row_i // 4}0{1 + (row_i % 4)}"
            if page_idx == 1 and row_i == 4:
                room = "404"
            val_w = f"{120 + row_i * 17 + page_idx * 43:03d}"
            val_e = f"{408 + row_i * 23:03d}"
            is_404 = (room == "404")
            col_use = ink_r if is_404 else ink_b
            draw_text_5x7(led, room, px0 + 8, ry - 20, 2.2, col_use, spacing=0.8, alpha=0.88)
            draw_text_5x7(led, val_w, px0 + 62, ry - 20, 2.2, col_use, spacing=0.8, alpha=0.84)
            draw_text_5x7(led, val_e, px0 + 122, ry - 20, 2.2, col_use, spacing=0.8, alpha=0.84)
            # 手写备注波浪笔迹
            draw_line_top(led, px0 + 174, ry - 12, px0 + 212, ry - 14, col_use, thickness=2.0, alpha=0.78)
            if is_404:
                # 红笔重重画圈 + 双下划线批注！
                draw_circle_top(led, px0 + 28, ry - 12, 22, ink_r, filled=False, thickness=3.5, alpha=0.92)
                draw_line_top(led, px0 + 58, ry - 4, px0 + 216, ry - 4, ink_r, thickness=3.0, alpha=0.92)
                draw_line_top(led, px0 + 58, ry + 1, px0 + 216, ry + 1, ink_r, thickness=2.5, alpha=0.85)
        # 左页也加几笔红笔批注勾画
        if page_idx == 0:
            draw_line_top(led, px0 + 174, 212, px0 + 186, 224, ink_r, thickness=3.0, alpha=0.90)
            draw_line_top(led, px0 + 186, 224, px0 + 212, 198, ink_r, thickness=3.0, alpha=0.90)
            draw_circle_top(led, px0 + 88, 344, 24, ink_r, filled=False, thickness=3.0, alpha=0.85)

    # 一小块陈年茶渍圆环
    draw_circle_top(led, 420, 410, 34, (0.48, 0.34, 0.18), filled=False, thickness=6.0, alpha=0.28)

    # 3) 做旧黄铜拉丝粗糙度
    br_r = np.clip(0.22 + 0.24 * m1 + 0.14 * m2, 0.16, 0.62)
    br_n = normal_from_height(m2 * 0.4, 0.8)

    return {
        "therm_bc": make_image("T_Desk_Thermos_BC", red_base),
        "therm_r": make_image("T_Desk_Thermos_R", therm_r, True),
        "ledger_bc": make_image("T_Desk_Ledger_BC", led),
        "brass_r": make_image("T_Desk_Brass_R", br_r, True),
        "brass_n": make_image("T_Desk_Brass_N", br_n, True),
    }


def build_duty_desk_set():
    tex = gen_desk_set_textures()
    m_brass = pbr("M_Desk_Brass", (0.74, 0.56, 0.22), 0.28, 0.92, None, tex["brass_r"], tex["brass_n"], 0.35)
    m_green_glass = pbr(
        "M_Desk_GreenShade",
        (0.015, 0.25, 0.085),
        0.08,
        0.04,
        emit=(0.018, 0.19, 0.065),
        emit_str=0.28,
    )
    m_white_liner = pbr("M_Desk_ShadeLiner", (0.94, 0.90, 0.78), 0.22, 0.0, emit=(1.0, 0.84, 0.54), emit_str=0.75)
    m_bulb = pbr("M_Desk_WarmBulb", (1.0, 0.86, 0.55), 0.10, 0.0, emit=(1.0, 0.76, 0.34), emit_str=4.5)
    m_cord = pbr("M_Desk_BlackCord", (0.06, 0.06, 0.06), 0.72, 0.05)

    m_thermos = pbr("M_Desk_Thermos", (0.65, 0.08, 0.06), 0.26, 0.22, tex["therm_bc"], tex["therm_r"])
    m_tin = pbr("M_Desk_Tin", (0.64, 0.66, 0.67), 0.34, 0.88, None, tex["brass_r"])
    m_cork = pbr("M_Desk_Cork", (0.56, 0.40, 0.22), 0.88, 0.0)
    m_cap_red = pbr("M_Desk_CapRed", (0.58, 0.09, 0.07), 0.34, 0.0)

    m_cover = pbr("M_Desk_LedgerCover", (0.14, 0.19, 0.26), 0.78, 0.0)
    m_pages_edge = pbr("M_Desk_PageEdge", (0.76, 0.70, 0.55), 0.88, 0.0)
    m_ledger = pbr("M_Desk_LedgerOpen", (0.86, 0.80, 0.63), 0.84, 0.0, tex["ledger_bc"])
    m_ribbon = pbr("M_Desk_Ribbon", (0.64, 0.08, 0.08), 0.75, 0.0)

    m_pen_body = pbr("M_Desk_HeroPen", (0.04, 0.16, 0.11), 0.18, 0.08)
    m_ash = pbr("M_Desk_Ash", (0.28, 0.28, 0.27), 0.96, 0.0)
    m_cig_paper = pbr("M_Desk_CigPaper", (0.84, 0.81, 0.74), 0.90, 0.0)
    m_cig_filter = pbr("M_Desk_CigFilter", (0.74, 0.50, 0.24), 0.85, 0.0)

    mb = MB(
        [
            m_brass, m_green_glass, m_white_liner, m_bulb, m_cord,
            m_thermos, m_tin, m_cork, m_cap_red,
            m_cover, m_pages_edge, m_ledger, m_ribbon,
            m_pen_body, m_ash, m_cig_paper, m_cig_filter,
        ],
        uv_scale=1.6,
    )

    # ==============================================================
    # A) 左侧 1999 经典黄铜弯臂绿玻璃罩银行家台灯 (X=-0.335, Y=+0.055, Z=0..0.42)
    # ==============================================================
    lx, ly = -0.335, 0.055
    # 台阶式配重黄铜底座 (Z=0..0.036)
    base_prof = [
        (0.095, 0.000), (0.098, 0.008), (0.094, 0.015),
        (0.082, 0.019), (0.076, 0.028), (0.042, 0.034),
        (0.024, 0.042), (0.016, 0.050),
    ]
    mb.lathe((lx, ly, 0.0), base_prof, m_brass, segs=24, cap_bot=True, cap_top=True)
    # 底座前方船型按键开关
    mb.box(lx - 0.014, lx + 0.014, ly - 0.078, ly - 0.054, 0.020, 0.032, m_cord, bevel=0.002)
    mb.box(lx - 0.009, lx + 0.009, ly - 0.072, ly - 0.058, 0.030, 0.040, m_cap_red, bevel=0.002, rot=(0.22, 0, 0))
    # 后部电源线引出头
    mb.tube_path(
        [(lx, ly + 0.088, 0.010), (lx - 0.02, ly + 0.135, 0.007), (lx - 0.06, ly + 0.150, 0.005)],
        0.0045,
        m_cord,
        segs=8,
    )

    # 优雅弯曲黄铜鹅颈灯臂 (最高处达 Z=0.418m)
    arm_pts = [
        (lx, ly, 0.045),
        (lx - 0.005, ly + 0.030, 0.140),
        (lx - 0.008, ly + 0.052, 0.255),
        (lx - 0.004, ly + 0.042, 0.355),
        (lx + 0.005, ly + 0.008, 0.408),
        (lx + 0.014, ly - 0.032, 0.410),
        (lx + 0.018, ly - 0.052, 0.376),
    ]
    mb.tube_path(arm_pts, 0.0095, m_brass, segs=12)
    # 装饰铜节环
    mb.cyl((lx - 0.006, ly + 0.042, 0.200), "z", 0.015, 0.014, m_brass, segs=14)
    # 灯罩左右支架叉臂与旋紧铜螺母
    sh_c = Vector((lx + 0.022, ly - 0.058, 0.335))
    sh_yaw = math.radians(-18.0)  # 微向台账偏转
    R_sh = Euler((math.radians(12.0), 0.0, sh_yaw), "XYZ").to_matrix()

    mb.cyl(tuple(sh_c + R_sh @ Vector((0, 0, 0.048))), "z", 0.018, 0.026, m_brass, segs=12)
    # 左右侧叉柄
    for sx in (-0.118, 0.118):
        p0 = sh_c + R_sh @ Vector((0.0, 0.0, 0.048))
        p1 = sh_c + R_sh @ Vector((sx * 0.72, 0.0, 0.054))
        p2 = sh_c + R_sh @ Vector((sx, 0.0, 0.015))
        mb.tube_path([p0, p1, p2], 0.0052, m_brass, segs=8)
        mb.sphere(tuple(sh_c + R_sh @ Vector((sx * 1.04, 0.0, 0.012))), 0.010, m_brass, 10, 8)

    # 翡翠绿玻璃银行家弯罩（半拱槽形外壳 + 暖白反光内衬 + 两侧封端）
    sh_w = 0.232
    sh_r_out = 0.072
    sh_r_in = 0.065
    n_arc = 14
    n_len = 5
    out_grid = []
    in_grid = []
    for il in range(n_len):
        tx = -sh_w * 0.5 + sh_w * (il / (n_len - 1))
        row_o = []
        row_i = []
        for ia in range(n_arc):
            ang = math.radians(-18.0) + math.radians(176.0) * (ia / (n_arc - 1))
            # 拱形截面：正面偏低遮眼，背面略高
            yo = -sh_r_out * math.cos(ang) * 0.96
            zo = sh_r_out * math.sin(ang) * 0.88 - 0.015
            yi = -sh_r_in * math.cos(ang) * 0.96
            zi = sh_r_in * math.sin(ang) * 0.88 - 0.015
            row_o.append(sh_c + R_sh @ Vector((tx, yo, zo)))
            row_i.append(sh_c + R_sh @ Vector((tx, yi, zi)))
        out_grid.append(row_o)
        in_grid.append(list(reversed(row_i)))
    mb.uv_quad_grid(out_grid, m_green_glass, smooth=True)
    mb.uv_quad_grid(in_grid, m_white_liner, smooth=True)
    # 灯罩左右弧形玻璃端板（精确贴合拱形轮廓，零方角穿出）
    mi_g = mb.mi(m_green_glass)
    for end_idx in (0, n_len - 1):
        pts_o = out_grid[end_idx]
        pts_i = list(reversed(in_grid[end_idx]))
        # 外端面：沿外拱边缘直接封口形成半拱端面
        vo = [mb.bm.verts.new(Vector(p)) for p in pts_o]
        vi = [mb.bm.verts.new(Vector(p)) for p in pts_i]
        # 外侧封闭拱形面
        mb.nbox += 1
        bid = mb.nbox
        f_end = mb.bm.faces.new(vo if end_idx == n_len - 1 else list(reversed(vo)))
        f_end.material_index = mi_g
        f_end[mb.lbox] = bid
        # 端缘厚度封条（外拱连内拱）
        for ia in range(n_arc - 1):
            quad = [vo[ia], vo[ia + 1], vi[ia + 1], vi[ia]]
            if end_idx == 0:
                quad = list(reversed(quad))
            try:
                fe = mb.bm.faces.new(quad)
                fe.material_index = mi_g
                fe[mb.lbox] = bid
            except ValueError:
                pass
    # 下沿前后两根厚度封条
    for ia in (0, n_arc - 1):
        v_o_strip = [mb.bm.verts.new(Vector(out_grid[il][ia])) for il in range(n_len)]
        v_i_strip = [mb.bm.verts.new(Vector(in_grid[il][n_arc - 1 - ia])) for il in range(n_len)]
        mb.nbox += 1
        bid = mb.nbox
        for il in range(n_len - 1):
            q = [v_o_strip[il], v_o_strip[il + 1], v_i_strip[il + 1], v_i_strip[il]]
            if ia == n_arc - 1:
                q = list(reversed(q))
            try:
                fe = mb.bm.faces.new(q)
                fe.material_index = mi_g
                fe[mb.lbox] = bid
            except ValueError:
                pass

    # 罩内发光暖黄钨丝灯泡 + 垂下黄铜拉链开关
    bulb_pos = sh_c + R_sh @ Vector((0.0, 0.0, -0.005))
    mb.cyl(tuple(bulb_pos + Vector((0, 0, 0.022))), "z", 0.013, 0.024, m_brass, segs=12)
    mb.sphere(tuple(bulb_pos), 0.026, m_bulb, 14, 10, scale=(1.0, 1.0, 1.25))
    # 珠链拉绳 + 黄铜水滴坠
    ch_top = sh_c + R_sh @ Vector((0.055, 0.010, -0.015))
    mb.tube_path([ch_top, ch_top + Vector((0, 0, -0.105))], 0.0022, m_brass, segs=6)
    mb.sphere(tuple(ch_top + Vector((0, 0, -0.114))), 0.0075, m_brass, 10, 8, scale=(0.8, 0.8, 1.4))

    # ==============================================================
    # B) 右后方老式红漆白花纹铁皮保温热水瓶 (X=+0.34, Y=+0.115, Z=0..0.38)
    # ==============================================================
    tx, ty = 0.345, 0.115
    # 底部镀锡底圈 (Z=0..0.026)
    mb.lathe(
        (tx, ty, 0.0),
        [(0.084, 0.000), (0.088, 0.006), (0.088, 0.022), (0.083, 0.027)],
        m_tin,
        segs=24,
        cap_bot=True,
        cap_top=False,
    )
    # 红色白花纹铁皮筒身 (Z=0.026..0.280, 柱面 UV 完整贴合红花纹!)
    body_prof = [
        (0.083, 0.026),
        (0.0835, 0.150),
        (0.083, 0.278),
    ]
    mb.lathe((tx, ty, 0.0), body_prof, m_thermos, segs=26, cap_bot=False, cap_top=False, cyl_uv=True, z_uv_range=(0.026, 0.278))
    # 铝制收口瓶肩 + 倒水鸭嘴 (Z=0.278..0.330)
    sh_prof = [
        (0.085, 0.276), (0.085, 0.286), (0.076, 0.305),
        (0.054, 0.324), (0.044, 0.332), (0.038, 0.332), (0.038, 0.312),
    ]
    mb.lathe((tx, ty, 0.0), sh_prof, m_tin, segs=24, cap_bot=False, cap_top=True)
    # 瓶口倒水小唇嘴（朝前左方向）
    mb.box(tx - 0.068, tx - 0.034, ty - 0.022, ty + 0.002, 0.314, 0.332, m_tin, bevel=0.003, rot=(0.0, -0.25, 0.55))
    # 露出少许的软木塞 + 倒扣红色罗纹塑料盖杯 (Z=0.322..0.382)
    mb.cyl((tx, ty, 0.336), "z", 0.034, 0.024, m_cork, segs=18, r2=0.037)
    cap_prof = [
        (0.044, 0.330), (0.048, 0.335), (0.046, 0.352),
        (0.047, 0.368), (0.044, 0.382), (0.038, 0.384),
    ]
    mb.lathe((tx, ty, 0.0), cap_prof, m_cap_red, segs=22, cap_bot=False, cap_top=True)
    # 右侧红色 C 形手把（伸展至 X=+0.46 -> widthX=0.92m）
    mb.tube_path(
        [
            (tx + 0.080, ty, 0.268),
            (tx + 0.112, ty, 0.256),
            (tx + 0.114, ty, 0.145),
            (tx + 0.106, ty, 0.078),
            (tx + 0.080, ty, 0.072),
        ],
        0.0085,
        m_cap_red,
        segs=10,
    )
    # 金属铁丝提环（从左右瓶肩耳孔跨过瓶肩斜垂）
    for sy in (-0.084, 0.084):
        mb.box(tx - 0.008, tx + 0.008, ty + sy - 0.006, ty + sy + 0.006, 0.278, 0.294, m_tin)
    bail_pts = []
    for k in range(13):
        ang = math.pi * k / 12.0
        bx = tx - 0.082 * math.sin(ang)
        by = ty - 0.085 * math.cos(ang)
        bz = 0.288 + 0.072 * math.sin(ang)
        bail_pts.append((bx, by, bz))
    mb.tube_path(bail_pts, 0.0032, m_tin, segs=8)

    # ==============================================================
    # C) 中央摊开的泛黄抄表台账登记本 (X=-0.18..+0.22, Y=-0.195..+0.115, Z=0..0.034)
    # ==============================================================
    bk_x0, bk_x1 = -0.185, 0.215
    bk_y0, bk_y1 = -0.195, 0.110
    bk_xm = (bk_x0 + bk_x1) * 0.5  # +0.015
    # 蓝灰布面精装硬封皮 + 书脊
    mb.box(bk_x0, bk_x1, bk_y0, bk_y1, 0.0, 0.0055, m_cover, bevel=0.0015)
    mb.cyl((bk_xm, (bk_y0 + bk_y1) * 0.5, 0.004), "y", 0.008, bk_y1 - bk_y0, m_cover, segs=10)
    # 左右厚书页切口砖块
    mb.box(bk_x0 + 0.008, bk_xm - 0.004, bk_y0 + 0.008, bk_y1 - 0.008, 0.005, 0.020, m_pages_edge, bevel=0.001)
    mb.box(bk_xm + 0.004, bk_x1 - 0.008, bk_y0 + 0.008, bk_y1 - 0.008, 0.005, 0.020, m_pages_edge, bevel=0.001)

    # 真实隆起拱曲的摊开双页网格（完整映射 512x512 手写+红笔台账贴图！）
    px0, px1 = bk_x0 + 0.009, bk_x1 - 0.009
    py0, py1 = bk_y0 + 0.009, bk_y1 - 0.009
    pg_rows, pg_cols = 6, 17
    pg_grid = []
    for rr in range(pg_rows):
        v = rr / (pg_rows - 1)  # 0=近人(-Y), 1=远人(+Y)
        y = py0 + v * (py1 - py0)
        row_pts = []
        for cc in range(pg_cols):
            u = cc / (pg_cols - 1)  # 0=左页外沿, 0.5=中缝, 1=右页外沿
            x = px0 + u * (px1 - px0)
            # 每页各自自然向上拱起再回落，中缝下凹
            t_half = abs(u - 0.5) * 2.0  # 0 at spine, 1 at outer edge
            arch = 0.014 + 0.018 * math.sin(math.pow(t_half, 0.72) * math.pi * 0.82)
            # 略微纸页自然起伏
            ripple = 0.0015 * math.sin(v * math.pi * 2.0) * t_half
            row_pts.append((x, y, arch + ripple))
        pg_grid.append(row_pts)
    mb.uv_quad_grid(pg_grid, m_ledger, smooth=True)
    # 红色绸布书签带伸出下沿至 Y=-0.210 (depthZ=0.42m)
    mb.box(bk_xm - 0.005, bk_xm + 0.005, -0.210, py0 + 0.02, 0.001, 0.004, m_ribbon)

    # ==============================================================
    # D) 老式英雄钢笔 (斜放在台账右侧边缘) + 小铁皮烟灰缸 (右前角)
    # ==============================================================
    # 英雄 616 钢笔：笔杆 + 金色笔帽环 + 暗尖金嘴 + 笔夹
    pen_c = Vector((0.235, -0.095, 0.008))
    pen_ang = math.radians(24.0)
    pen_dir = Vector((math.sin(pen_ang), math.cos(pen_ang), 0.0))
    # 笔杆分段扫掠
    p_tail = pen_c - pen_dir * 0.072
    p_mid = pen_c + pen_dir * 0.028
    p_grip = pen_c + pen_dir * 0.056
    p_nib = pen_c + pen_dir * 0.070
    mb.tube_path([p_tail, pen_c - pen_dir * 0.055, p_mid, p_grip], [0.0038, 0.0055, 0.0056, 0.0042], m_pen_body, segs=12)
    mb.tube_path([p_mid - pen_dir * 0.004, p_mid + pen_dir * 0.004], [0.0061, 0.0061], m_brass, segs=12)
    mb.tube_path([p_grip, p_nib], [0.0036, 0.0010], m_brass, segs=10)
    # 笔夹（置于笔尾偏上方）
    up_v = Vector((0, 0, 0.0068))
    mb.tube_path([p_tail + pen_dir * 0.006 + up_v, p_tail + pen_dir * 0.048 + up_v], [0.0015, 0.0018], m_brass, segs=6)

    # 小圆铁皮烟灰缸 (X=+0.345, Y=-0.135, r=0.056m, H=0.026m)
    ax, ay = 0.345, -0.135
    ash_prof = [
        (0.044, 0.000), (0.052, 0.004), (0.055, 0.022),
        (0.057, 0.026), (0.052, 0.027), (0.047, 0.022),
        (0.040, 0.006),
    ]
    mb.lathe((ax, ay, 0.0), ash_prof, m_tin, segs=24, cap_bot=True, cap_top=True)
    # 3处烟槽压耳
    for k in range(3):
        ang = math.radians(30 + k * 120)
        nx = ax + math.cos(ang) * 0.053
        ny = ay + math.sin(ang) * 0.053
        mb.box(nx - 0.007, nx + 0.007, ny - 0.007, ny + 0.007, 0.020, 0.028, m_tin, rot=(0, 0, ang))
    # 缸内烟灰堆
    mb.sphere((ax, ay, 0.007), 0.036, m_ash, 14, 8, scale=(1.0, 1.0, 0.25))
    # 2根按熄的旧烟头（1根架在烟槽上，1根落在烟灰里）
    # 烟头1（架槽）
    c1_a = Vector((ax - 0.056, ay - 0.022, 0.029))
    c1_b = Vector((ax - 0.015, ay - 0.005, 0.016))
    c1_m = c1_a.lerp(c1_b, 0.45)
    mb.tube_path([c1_a, c1_m], 0.0042, m_cig_filter, segs=8)
    mb.tube_path([c1_m, c1_b], 0.0041, m_cig_paper, segs=8)
    mb.sphere(tuple(c1_b), 0.0044, m_ash, 8, 6)
    # 烟头2（缸底）
    c2_a = Vector((ax + 0.028, ay + 0.014, 0.014))
    c2_b = Vector((ax - 0.002, ay + 0.020, 0.013))
    c2_m = c2_a.lerp(c2_b, 0.55)
    mb.tube_path([c2_a, c2_m], 0.0042, m_cig_filter, segs=8)
    mb.tube_path([c2_m, c2_b], 0.0040, m_cig_paper, segs=8)
    mb.sphere(tuple(c2_b), 0.0043, m_ash, 8, 6)

    # 保证所有底部顶点严格 Z >= 0.0（零穿桌面）
    for v in mb.bm.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0

    obj = mb.finish("Prop_DutyDeskSet_90s")
    return [obj]


# =============================================================================
# 9. 主执行流：依次建模、导出 GLB、测量 Y-up 包围盒并渲染 2x2 棚拍验收图
# =============================================================================
def load_png_rgb(path):
    img = bpy.data.images.load(path)
    w, h = img.size[0], img.size[1]
    arr = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(arr)
    bpy.data.images.remove(img)
    return arr.reshape((h, w, 4))[..., :3]


def main():
    specs = [
        (
            "prop_washroom_sink_90s.glb",
            build_washroom_sink,
            dict(cam_loc=(1.08, -2.18, 1.24), target=(0.0, 0.0, 0.66), floor_z=0.0, wall_y=0.35, key_e=230.0),
        ),
        (
            "prop_transformer_90s.glb",
            build_transformer,
            dict(cam_loc=(0.98, -2.62, 1.32), target=(0.0, 0.0, 0.84), floor_z=0.0, wall_y=0.45, key_e=280.0),
        ),
        (
            "prop_mailbox_90s.glb",
            build_mailbox,
            dict(cam_loc=(0.78, -2.65, 1.78), target=(0.0, -0.05, 1.70), floor_z=0.0, wall_y=0.01, key_e=260.0),
        ),
        (
            "prop_duty_desk_set_90s.glb",
            build_duty_desk_set,
            dict(cam_loc=(0.30, -1.08, 0.64), target=(0.01, 0.0, 0.16), floor_z=0.0, wall_y=0.35, key_e=140.0),
        ),
    ]

    tmp_dir = tempfile.mkdtemp(prefix="xingfuli_equip_")
    panel_paths = []
    reports = []

    for glb_name, builder, cam_cfg in specs:
        clear_scene()
        objs = builder()
        tris = count_tris(objs)
        out_glb = os.path.join(MODELS_DIR, glb_name)
        size_b, jpeg_q = export_glb_sized(objs, out_glb, max_kb=440)
        vmin, vmax, vsize = inspect_glb_bbox_yup(out_glb)
        reports.append((glb_name, tris, size_b, jpeg_q, vmin, vmax, vsize))
        print(
            f"GLB_OK {glb_name} | size={size_b / 1024:.1f}KB ({size_b}B) | tris={tris} | q={jpeg_q} | "
            f"ThreeJS_size=({vsize[0]:.3f}, {vsize[1]:.3f}, {vsize[2]:.3f}) | "
            f"min=({vmin[0]:.3f}, {vmin[1]:.3f}, {vmin[2]:.3f}) max=({vmax[0]:.3f}, {vmax[1]:.3f}, {vmax[2]:.3f})"
        )

        p_png = os.path.join(tmp_dir, glb_name.replace(".glb", ".png"))
        render_asset_panel(p_png, **cam_cfg)
        panel_paths.append(p_png)

    # 合成 2x2 棚拍验收图 (1600 x 1200)
    clear_scene()
    imgs = [load_png_rgb(p) for p in panel_paths]
    # Blender 像素行 0 为底部：上面一行放 imgs[0], imgs[1]，下面一行放 imgs[2], imgs[3]
    top_row = np.concatenate([imgs[0], imgs[1]], axis=1)
    bot_row = np.concatenate([imgs[2], imgs[3]], axis=1)
    comp = np.concatenate([bot_row, top_row], axis=0)
    # 细分隔线
    comp[598:602, :, :] = 0.06
    comp[:, 798:802, :] = 0.06

    H, W = comp.shape[:2]
    rgba = np.ones((H, W, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(comp, 0.0, 1.0)
    out_img = bpy.data.images.new("Equipment90sPreview2x2", width=W, height=H, alpha=False)
    out_img.pixels.foreach_set(rgba.ravel())
    out_img.filepath_raw = PREVIEW_OUT
    out_img.file_format = "PNG"
    out_img.save()
    bpy.data.images.remove(out_img)

    for p in panel_paths:
        try:
            os.remove(p)
        except OSError:
            pass
    try:
        os.rmdir(tmp_dir)
    except OSError:
        pass

    print(f"PREVIEW_2X2_SAVED={PREVIEW_OUT}")
    print("SUMMARY_BEGIN")
    for glb_name, tris, size_b, jpeg_q, vmin, vmax, vsize in reports:
        print(
            f"  {glb_name}: {size_b/1024:.1f}KB, {tris} tris, "
            f"W={vsize[0]:.3f}m H={vsize[1]:.3f}m D={vsize[2]:.3f}m "
            f"[X:{vmin[0]:.3f}..{vmax[0]:.3f}, Y:{vmin[1]:.3f}..{vmax[1]:.3f}, Z:{vmin[2]:.3f}..{vmax[2]:.3f}]"
        )
    print("SUMMARY_END")


if __name__ == "__main__":
    main()

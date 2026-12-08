"""1990 年代《幸福里 404》二楼 (2F) 7 件高精度 PBR 场景道具套件（Blender 4.5.17 无头脚本）。

产出 7 个直接入库 public/models/ 的低模写实 PBR GLB 资产（单文件 <450KB，minY=0，X/Z 居中，正面 +Z）：
  1. public/models/prop_tofu_stove_90s.glb       (~1.85m W x 1.55m H x 0.90m D) 203 豆腐作坊砖砌大灶台+铁锅+木锅盖+烧黑偷电铜线
  2. public/models/prop_stone_mill_90s.glb       (~1.05m W x 1.05m H x 0.95m D) 203 传统石磨盘+木架推手+泡豆木桶
  3. public/models/prop_tv_cabinet_90s.glb       (~1.28m W x 1.25m H x 0.56m D) 201 贴皮电视柜+21寸显像管彩电+兔耳天线+蕾丝防尘布
  4. public/models/prop_bath_pool_90s.glb        (~2.10m W x 1.95m H x 1.15m D) 205 公用白绿马赛克浴池+镀锌淋浴铜龙头+木条更衣凳
  5. public/models/prop_sewing_machine_90s.glb   (~1.05m W x 1.08m H x 0.54m D) 202 蝴蝶牌铸铁脚踏缝纫机+折叠木台+布匹卷
  6. public/models/prop_bookshelf_radio_90s.glb  (~1.18m W x 1.88m H x 0.44m D) 204 斑驳玻璃书柜+红灯牌电子管收音机+绿罩台灯+旧书账本
  7. public/models/prop_corridor_clutter_90s.glb (~1.35m W x 0.95m H x 0.62m D) 2F 走廊杂物组：蜂窝煤炉+煤垛+红边搪瓷脸盆架+旧木箱

坐标约定：
  Blender (+X 右, -Y 前, +Z 上) --export_yup=True--> glTF/Three.js (+X 右, +Y 上, +Z 前)
  所有导出模型强制执行 normalize_ground_center()，保证 glTF 中 minY == 0.0 且 X/Z 居中。

运行命令（Windows PowerShell）：
  & "F:\\Blender\\blender-4.5.17-windows-x64\\blender.exe" -b --factory-startup -P "d:\\scare_game\\art-source\\blender\\scripts\\build_floor2_props_90s.py"
"""

import json
import math
import os
import shutil
import struct
import tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

REPO_ROOT = r"D:/scare_game"
MODELS_DIR = os.path.join(REPO_ROOT, "public", "models")
PREVIEW_OUT = os.path.join(REPO_ROOT, "art-source", "references", "floor2_props_preview.png")
BRAIN_PREVIEW_OUT = os.environ.get(
    "FLOOR2_PREVIEW_COPY",
    r"C:\Users\小外套\.gemini\antigravity\brain\9633c20c-6280-4b3b-900a-c7c7d64faba5\floor2_props_preview.png",
)

os.makedirs(MODELS_DIR, exist_ok=True)
os.makedirs(os.path.dirname(PREVIEW_OUT), exist_ok=True)
if BRAIN_PREVIEW_OUT:
    os.makedirs(os.path.dirname(BRAIN_PREVIEW_OUT), exist_ok=True)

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


def normal_from_height(h, strength=1.6):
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
    mask = (d <= rad) if filled else (np.abs(d - rad) <= (thickness * 0.5))
    col_a = np.asarray(col, np.float32)
    if alpha >= 0.999:
        img[mask] = col_a
    else:
        img[mask] = img[mask] * (1.0 - alpha) + col_a * alpha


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
    "K": ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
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
# 2. PBR 材质 & BMesh 几何构建器 (MB)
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
    """支持倒角盒、圆柱、球体、车削回转体、3D圆管扫掠与显式 UV 网格的 BMesh 构建器。"""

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

    def cyl(self, center, axis, radius, length, mat, segs=16, r2=None, cap_ends=True, fit=None, rot_euler=None):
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
        if fit is not None:
            cx, cy, cz = center
            rmax = max(radius, radius if r2 is None else r2)
            self.fits[bid] = (
                (cx - rmax, cx + rmax, cy - rmax, cy + rmax, cz - length * 0.5, cz + length * 0.5),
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
                    for lp, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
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
# 3. 通用导出、居中落地规范化 & Three.js (Y-up) 包围盒精确解析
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
        return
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
# 4. 棚拍单幅渲染辅助（用于合成 4x2 验收图）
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
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.05, 0.054, 0.058, 1.0)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.90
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


def render_asset_panel(out_path, cam_loc, target, floor_z=0.0, wall_y=None, key_e=220.0):
    setup_studio_render(640, 480)
    m_floor = pbr("M_StudioFloor", (0.14, 0.14, 0.135), rough=0.88)
    m_wall = pbr("M_StudioWall", (0.20, 0.21, 0.19), rough=0.92)
    sb = MB([m_floor, m_wall])
    sb.box(-5.0, 5.0, -5.0, 5.0, floor_z - 0.04, floor_z, m_floor)
    if wall_y is not None:
        sb.box(-5.0, 5.0, wall_y, wall_y + 0.08, floor_z, floor_z + 4.5, m_wall)
    sb.finish("StudioStage")

    t = Vector(target)
    add_studio_light("Key", "AREA", (t.x - 1.8, t.y - 2.6, t.z + 1.8), key_e, (1.0, 0.91, 0.78), 1.6, target)
    add_studio_light("Fill", "AREA", (t.x + 2.2, t.y - 2.0, t.z + 1.0), key_e * 0.48, (0.78, 0.87, 1.0), 2.0, target)
    add_studio_light("Rim", "AREA", (t.x + 0.5, t.y + 1.8, t.z + 2.0), key_e * 0.55, (0.96, 0.98, 1.0), 1.4, target)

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
# 5. 资产 1：203 豆腐作坊砖砌大灶台 (prop_tofu_stove_90s.glb)
#    目标尺寸: ~1.85m W x 1.55m H x 0.90m D, minY=0, X/Z centered, front +Z
# =============================================================================
def gen_tofu_stove_textures():
    n = TEX
    rng = np.random.default_rng(2031)

    # 1) 旧红砖砌体 + 灰浆缝 + 烟熏黑渍
    rows, cols = 14, 7
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    row_id = np.floor(yy * rows / n).astype(np.int32)
    stagger = (row_id % 2) * 0.5
    cx = (xx * cols / n + stagger) % 1.0
    cy = (yy * rows / n) % 1.0
    col_id = np.floor(xx * cols / n + stagger).astype(np.int32)

    g1 = fbm(n, 8, 8, 5, rng)
    g2 = fbm(n, 28, 28, 4, rng)
    brick_var = ((row_id * 19 + col_id * 37) % 13) / 13.0
    brick_a = np.array([0.39, 0.17, 0.11], np.float32)
    brick_b = np.array([0.27, 0.13, 0.09], np.float32)
    brick_bc = mix(brick_a, brick_b, brick_var) * (0.78 + 0.35 * g1)[..., None]

    mortar = (cx < 0.055) | (cx > 0.945) | (cy < 0.09) | (cy > 0.91)
    brick_h = np.where(mortar, 0.22, 0.80 + 0.18 * g2)
    brick_bc[mortar] = np.array([0.34, 0.33, 0.30], np.float32) * (0.75 + 0.4 * g2[mortar])[..., None]
    # 顶部烟熏与底部潮湿发黑
    v = yy / n
    soot_top = np.clip((v - 0.52) * 2.2, 0.0, 1.0) * (0.45 + 0.75 * g1)
    damp_bot = np.clip((0.20 - v) * 4.5, 0.0, 1.0) * 0.55
    brick_bc = mix(brick_bc, np.array([0.07, 0.065, 0.06], np.float32), np.clip(soot_top * 0.65 + damp_bot * 0.45, 0.0, 0.85))
    brick_r = np.where(mortar, 0.94, np.clip(0.84 + 0.12 * g2 - damp_bot * 0.2, 0.55, 0.97))
    brick_n = normal_from_height(brick_h, 2.8)

    # 2) 灶台后挡烟墙面（石灰腻子 + 浓重锅烟熏黑 + 偷电铜线烧焦黑痕！）
    p1 = fbm(n, 6, 6, 5, rng)
    p2 = fbm(n, 24, 24, 4, rng)
    wall_bc = mix(np.array([0.52, 0.50, 0.44], np.float32), np.array([0.38, 0.36, 0.31], np.float32), p1)
    u = xx / n
    # 两个大锅上方熏黑烟柱
    soot_l = np.exp(-(((u - 0.32) / 0.22) ** 2)) * np.clip((v - 0.25) * 1.45, 0.0, 1.0)
    soot_r = np.exp(-(((u - 0.73) / 0.18) ** 2)) * np.clip((v - 0.30) * 1.35, 0.0, 1.0)
    soot_mask = np.clip((soot_l + soot_r * 0.85) * (0.55 + 0.7 * p1), 0.0, 0.92)
    wall_bc = mix(wall_bc, np.array([0.08, 0.075, 0.07], np.float32), soot_mask)
    # 沿偷电铜线走向（左下 -> 中上 -> 右上）的电弧烧焦焦黑灼痕
    wire_pts = [(0.10, 0.50), (0.24, 0.62), (0.45, 0.74), (0.66, 0.78), (0.86, 0.90)]
    scorch = np.zeros((n, n), np.float32)
    for (ax, ay), (bx, by) in zip(wire_pts[:-1], wire_pts[1:]):
        dx, dy = bx - ax, by - ay
        l2 = max(1e-6, dx * dx + dy * dy)
        t_seg = np.clip(((u - ax) * dx + (v - ay) * dy) / l2, 0.0, 1.0)
        dist = np.hypot(u - (ax + t_seg * dx), v - (ay + t_seg * dy))
        scorch = np.maximum(scorch, np.exp(-((dist / 0.042) ** 2)))
    scorch *= (0.65 + 0.7 * p2)
    wall_bc = mix(wall_bc, np.array([0.04, 0.032, 0.025], np.float32), np.clip(scorch * 0.92, 0.0, 0.95))
    wall_r = np.clip(0.86 + 0.10 * p2 - soot_mask * 0.10, 0.60, 0.97)
    wall_n = normal_from_height(p1 * 0.45 + p2 * 0.55 - scorch * 0.2, 1.8)

    # 3) 蒸气熏旧松木板（木锅盖与劈柴）
    w1 = fbm(n, 4, 26, 4, rng)
    w2 = fbm(n, 16, 64, 3, rng)
    wood_bc = mix(np.array([0.36, 0.25, 0.14], np.float32), np.array([0.52, 0.39, 0.24], np.float32), w1)
    # 拼板缝（6条）
    plank = (xx * 6 / n) % 1.0
    seam = (plank < 0.035) | (plank > 0.965)
    wood_bc[seam] *= 0.38
    wood_h = np.where(seam, 0.2, 0.72 + 0.25 * w2)
    wood_r = np.clip(0.74 + 0.20 * w2, 0.52, 0.95)
    wood_n = normal_from_height(wood_h, 2.0)

    return {
        "brick_bc": make_image("T_Stove_Brick_BC", brick_bc),
        "brick_r": make_image("T_Stove_Brick_R", brick_r, True),
        "brick_n": make_image("T_Stove_Brick_N", brick_n, True),
        "wall_bc": make_image("T_Stove_Wall_BC", wall_bc),
        "wall_r": make_image("T_Stove_Wall_R", wall_r, True),
        "wall_n": make_image("T_Stove_Wall_N", wall_n, True),
        "wood_bc": make_image("T_Stove_Wood_BC", wood_bc),
        "wood_r": make_image("T_Stove_Wood_R", wood_r, True),
        "wood_n": make_image("T_Stove_Wood_N", wood_n, True),
    }


def build_tofu_stove():
    tex = gen_tofu_stove_textures()
    m_brick = pbr("M_Stove_Brick", (0.35, 0.16, 0.11), 0.88, 0.0, tex["brick_bc"], tex["brick_r"], tex["brick_n"], 0.95)
    m_wall = pbr("M_Stove_Wall", (0.45, 0.43, 0.38), 0.88, 0.0, tex["wall_bc"], tex["wall_r"], tex["wall_n"], 0.75)
    m_wood = pbr("M_Stove_Wood", (0.44, 0.31, 0.18), 0.78, 0.0, tex["wood_bc"], tex["wood_r"], tex["wood_n"], 0.80)
    m_conc = pbr("M_Stove_Cement", (0.21, 0.21, 0.195), 0.88, 0.0)
    m_iron = pbr("M_Stove_CastIron", (0.09, 0.09, 0.095), 0.52, 0.82)
    m_soot = pbr("M_Stove_SootVoid", (0.03, 0.028, 0.026), 0.96, 0.0)
    m_ash = pbr("M_Stove_Ash", (0.26, 0.25, 0.24), 0.95, 0.0)
    m_soy = pbr("M_Stove_SoyMilk", (0.76, 0.73, 0.62), 0.18, 0.0)
    m_wire_blk = pbr("M_Stove_BurntWire", (0.05, 0.045, 0.045), 0.68, 0.15)
    m_copper = pbr("M_Stove_Copper", (0.68, 0.36, 0.18), 0.34, 0.92)
    m_porc = pbr("M_Stove_Porcelain", (0.78, 0.77, 0.72), 0.22, 0.0)
    m_flue = pbr("M_Stove_FlueMetal", (0.20, 0.18, 0.17), 0.62, 0.74)

    mb = MB([m_brick, m_wall, m_wood, m_conc, m_iron, m_soot, m_ash, m_soy, m_wire_blk, m_copper, m_porc, m_flue], uv_scale=1.15)

    # 1) 背面熏黑挡烟背墙 (X=-0.925..+0.925, Y=+0.34..+0.45, Z=0.0..1.55)
    mb.box(-0.925, 0.925, 0.345, 0.450, 0.0, 1.55, m_brick, bevel=0.006)
    # 正面贴合烟熏+偷电焦痕墙面
    mb.box(-0.920, 0.920, 0.338, 0.348, 0.78, 1.545, m_wall, fit=(0.0, 1.0, 0.0, 1.0))
    # 顶压条
    mb.box(-0.925, 0.925, 0.332, 0.450, 1.530, 1.550, m_conc, bevel=0.004)

    # 2) 砖砌双灶台主体 (X=-0.925..+0.925, Y=-0.45..+0.345, Z=0.0..0.77)
    # 底部潮湿水泥踢脚
    mb.box(-0.925, 0.925, -0.450, 0.345, 0.0, 0.06, m_conc, bevel=0.005)
    # 分段砖墙留出左右两个深凹柴火灶膛口！
    # 左段 (-0.925..-0.57), 中隔墩 (-0.17..+0.23), 右段 (+0.57..+0.925)
    mb.box(-0.920, -0.57, -0.445, 0.345, 0.06, 0.75, m_brick, bevel=0.006)
    mb.box(-0.17, 0.23, -0.445, 0.345, 0.06, 0.75, m_brick, bevel=0.006)
    mb.box(0.57, 0.920, -0.445, 0.345, 0.06, 0.75, m_brick, bevel=0.006)
    # 灶膛上方过梁砌体 & 内部后壁
    for fx0, fx1 in ((-0.57, -0.17), (0.23, 0.57)):
        mb.box(fx0, fx1, -0.445, 0.345, 0.47, 0.75, m_brick, bevel=0.005)
        mb.box(fx0, fx1, -0.12, 0.345, 0.06, 0.47, m_soot)  # 深黑灶膛内腔
        # 砖过梁凸缘
        mb.box(fx0 - 0.03, fx1 + 0.03, -0.450, -0.425, 0.45, 0.51, m_brick, bevel=0.004)
        # 底部灰堆与炉箅铁条
        mb.box(fx0 + 0.02, fx1 - 0.02, -0.43, -0.12, 0.06, 0.11, m_ash, bevel=0.008)
        for gx in np.linspace(fx0 + 0.05, fx1 - 0.05, 5):
            mb.box(gx - 0.008, gx + 0.008, -0.42, -0.14, 0.14, 0.16, m_iron)
    # 灶膛里半截烧黑劈柴（收在灶台前沿内，保证总进深 ~0.90m）
    mb.cyl((-0.42, -0.29, 0.21), "y", 0.036, 0.30, m_wood, segs=10, rot_euler=(0.06, 0.0, 0.20))
    mb.cyl((-0.31, -0.28, 0.20), "y", 0.030, 0.28, m_wood, segs=10, rot_euler=(-0.04, 0.0, -0.16))
    mb.cyl((0.39, -0.28, 0.20), "y", 0.032, 0.28, m_wood, segs=10, rot_euler=(0.04, 0.0, 0.12))

    # 3) 水泥抹面灶台台面 (Z=0.75..0.81) + 围边挡沿
    mb.box(-0.925, 0.925, -0.450, 0.345, 0.75, 0.805, m_conc, bevel=0.008)
    # 左侧大灶台水泥锅沿圈 + 焦黑大铁锅 (X=-0.37, Y=-0.04)
    w1x, w1y = -0.37, -0.04
    mb.lathe(
        (w1x, w1y, 0.79),
        [(0.405, 0.0), (0.415, 0.035), (0.375, 0.045), (0.355, 0.0)],
        m_conc,
        segs=24,
        cap_bot=False,
        cap_top=False,
    )
    # 大铁锅（黑铸铁半球锅身 + 外卷锅沿 + 内壁）
    wok_prof = [
        (0.16, 0.02), (0.28, 0.05), (0.365, 0.105), (0.395, 0.145),
        (0.412, 0.155), (0.395, 0.162), (0.378, 0.145), (0.335, 0.095), (0.16, 0.035),
    ]
    mb.lathe((w1x, w1y, 0.76), wok_prof, m_iron, segs=26, cap_bot=True, cap_top=True)
    # 锅内残留豆浆液面
    mb.cyl((w1x, w1y, 0.865), "z", 0.325, 0.006, m_soy, segs=22)
    # 大铁锅两侧锻铁锅耳
    for sx in (-1.0, 1.0):
        mb.tube_path(
            [
                (w1x + sx * 0.39, w1y - 0.06, 0.905),
                (w1x + sx * 0.435, w1y - 0.035, 0.925),
                (w1x + sx * 0.44, w1y + 0.035, 0.925),
                (w1x + sx * 0.39, w1y + 0.06, 0.905),
            ],
            0.011,
            m_iron,
            segs=8,
        )
    # 半盖斜置的木条拼接大锅盖（略偏向右后方露出半边铁锅豆浆！）
    lid_cx, lid_cy, lid_z = w1x - 0.07, w1y + 0.05, 0.935
    mb.cyl((lid_cx, lid_cy, lid_z), "z", 0.365, 0.022, m_wood, segs=24, rot_euler=(0.07, -0.05, 0.3))
    # 锅盖两道横木压条 + 拱形木提手
    mb.box(lid_cx - 0.28, lid_cx + 0.28, lid_cy - 0.12, lid_cy - 0.07, lid_z + 0.010, lid_z + 0.038, m_wood, bevel=0.004, rot=(0.07, -0.05, 0.3))
    mb.box(lid_cx - 0.28, lid_cx + 0.28, lid_cy + 0.07, lid_cy + 0.12, lid_z + 0.010, lid_z + 0.038, m_wood, bevel=0.004, rot=(0.07, -0.05, 0.3))
    mb.box(lid_cx - 0.028, lid_cx + 0.028, lid_cy - 0.11, lid_cy + 0.11, lid_z + 0.036, lid_z + 0.088, m_wood, bevel=0.005, rot=(0.07, -0.05, 0.3))

    # 4) 右侧副灶口铁锅 + 木盖 + 后部黑烟囱铁管
    w2x, w2y = 0.41, -0.06
    wok2_prof = [
        (0.12, 0.02), (0.21, 0.055), (0.275, 0.115), (0.295, 0.130),
        (0.282, 0.136), (0.255, 0.105), (0.12, 0.035),
    ]
    mb.lathe((w2x, w2y, 0.77), wok2_prof, m_iron, segs=22, cap_bot=True, cap_top=True)
    # 副锅盖盖紧
    mb.cyl((w2x, w2y, 0.905), "z", 0.275, 0.020, m_wood, segs=22)
    mb.box(w2x - 0.20, w2x + 0.20, w2y - 0.024, w2y + 0.024, 0.915, 0.945, m_wood, bevel=0.004)
    mb.box(w2x - 0.06, w2x + 0.06, w2y - 0.018, w2y + 0.018, 0.945, 0.985, m_wood, bevel=0.004)

    # 后右角黑铁皮排烟筒（从灶台后方竖直穿顶至 Z=1.55）
    flue_x, flue_y = 0.78, 0.22
    mb.box(flue_x - 0.11, flue_x + 0.11, flue_y - 0.10, 0.345, 0.80, 0.96, m_brick, bevel=0.005)
    mb.cyl((flue_x, flue_y, 1.25), "z", 0.082, 0.59, m_flue, segs=16)
    for fz in (1.06, 1.28, 1.48):
        mb.cyl((flue_x, flue_y, fz), "z", 0.089, 0.016, m_iron, segs=16)

    # 5) 关键叙事道具：绕过电表的「烧黑私接铜线」（沿挡烟墙蛇形攀爬 + 瓷瓶绝缘子 + 裸露铜芯）
    # 左侧简易黑胶木接线盒
    mb.box(-0.84, -0.71, 0.295, 0.342, 1.08, 1.22, m_wire_blk, bevel=0.005)
    # 沿挡烟墙面蛇形布线的烧焦粗黑绝缘皮铜线 (Y=0.315..0.335)
    wire_path = [
        (-0.77, 0.318, 1.15),
        (-0.62, 0.322, 1.21),
        (-0.44, 0.314, 1.29),
        (-0.22, 0.326, 1.24),
        (0.02, 0.316, 1.35),
        (0.26, 0.324, 1.38),
        (0.48, 0.315, 1.43),
        (0.68, 0.322, 1.48),
        (0.86, 0.320, 1.50),
    ]
    mb.tube_path(wire_path, 0.012, m_wire_blk, segs=10)
    # 第二股缠绕裸露氧化铜线（外皮已烧熔碳化，露出金属铜绞线！）
    copper_path = [
        (-0.75, 0.312, 1.13),
        (-0.56, 0.310, 1.24),
        (-0.34, 0.312, 1.28),
        (-0.10, 0.308, 1.29),
        (0.14, 0.312, 1.37),
        (0.38, 0.309, 1.41),
        (0.62, 0.312, 1.46),
    ]
    mb.tube_path(copper_path, 0.0055, m_copper, segs=8)
    # 4 个老式白色陶瓷绝缘瓷瓶固定铜线
    for ix, iz in ((-0.44, 1.29), (-0.02, 1.34), (0.36, 1.40), (0.68, 1.48)):
        mb.cyl((ix, 0.322, iz), "y", 0.018, 0.036, m_porc, segs=12)
        mb.cyl((ix, 0.304, iz), "y", 0.022, 0.010, m_porc, segs=12)

    # 6) 灶台边缘木勺与陶盐罐
    mb.cyl((0.05, -0.26, 0.822), "y", 0.011, 0.34, m_wood, segs=8, rot_euler=(0.0, 0.0, 0.25))
    mb.sphere((0.09, -0.09, 0.835), 0.052, m_wood, 12, 8, scale=(1.0, 1.2, 0.55))
    mb.lathe((-0.82, -0.25, 0.805), [(0.058, 0.0), (0.072, 0.05), (0.068, 0.13), (0.052, 0.155)], m_brick, segs=14)
    mb.cyl((-0.82, -0.25, 0.965), "z", 0.056, 0.014, m_wood, segs=14)

    obj = mb.finish("Prop_TofuStove_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 6. 资产 2：203 传统豆腐石磨盘 + 木架 + 泡豆木桶 (prop_stone_mill_90s.glb)
#    目标尺寸: ~1.05m W x 1.05m H x 0.95m D, minY=0, X/Z centered, front +Z
# =============================================================================
def gen_stone_mill_textures():
    n = TEX
    rng = np.random.default_rng(2032)

    # 1) 凿纹青灰花岗岩石磨 + 豆浆白渍
    s1 = fbm(n, 8, 8, 5, rng)
    s2 = fbm(n, 36, 36, 4, rng)
    stone_bc = mix(np.array([0.36, 0.37, 0.38], np.float32), np.array([0.52, 0.52, 0.50], np.float32), s1)
    # 细麻点花岗岩颗粒
    speck = (s2 > 0.68).astype(np.float32) * 0.25
    stone_bc = mix(stone_bc, np.array([0.22, 0.23, 0.24], np.float32), speck)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    # 凿子斜纹刻痕
    chisel = np.sin((xx * 0.42 + yy * 0.16) + s1 * 4.0) * 0.5 + 0.5
    # 磨盘侧面顺流而下的发白豆浆流挂渍
    v = yy / n
    drip = np.clip((0.72 - v) * 2.2, 0.0, 1.0) * np.clip((fbm(n, 16, 4, 3, rng) - 0.38) * 2.6, 0.0, 1.0)
    stone_bc = mix(stone_bc, np.array([0.78, 0.76, 0.69], np.float32), drip * 0.58)
    stone_r = np.clip(0.84 - drip * 0.28 + 0.12 * s2, 0.42, 0.96)
    stone_n = normal_from_height(s1 * 0.35 + s2 * 0.45 + chisel * 0.20, 2.5)

    # 2) 潮湿深色杉木（石磨架 + 泡豆木桶条板）
    w1 = fbm(n, 5, 24, 5, rng)
    w2 = fbm(n, 18, 56, 3, rng)
    wood_bc = mix(np.array([0.26, 0.18, 0.11], np.float32), np.array([0.42, 0.30, 0.18], np.float32), w1)
    stave = (xx * 10 / n) % 1.0
    seam = (stave < 0.04) | (stave > 0.96)
    wood_bc[seam] *= 0.36
    # 底部浸水发暗
    damp = np.clip((0.35 - v) * 3.0, 0.0, 1.0) * (0.6 + 0.4 * w1)
    wood_bc = mix(wood_bc, np.array([0.13, 0.10, 0.07], np.float32), damp * 0.65)
    wood_r = np.clip(0.80 - damp * 0.35 + 0.16 * w2, 0.35, 0.95)
    wood_h = np.where(seam, 0.22, 0.70 + 0.28 * w2)
    wood_n = normal_from_height(wood_h, 2.2)

    return {
        "stone_bc": make_image("T_Mill_Stone_BC", stone_bc),
        "stone_r": make_image("T_Mill_Stone_R", stone_r, True),
        "stone_n": make_image("T_Mill_Stone_N", stone_n, True),
        "wood_bc": make_image("T_Mill_Wood_BC", wood_bc),
        "wood_r": make_image("T_Mill_Wood_R", wood_r, True),
        "wood_n": make_image("T_Mill_Wood_N", wood_n, True),
    }


def build_stone_mill():
    tex = gen_stone_mill_textures()
    m_stone = pbr("M_Mill_Granite", (0.44, 0.45, 0.44), 0.85, 0.0, tex["stone_bc"], tex["stone_r"], tex["stone_n"], 0.95)
    m_wood = pbr("M_Mill_Wood", (0.32, 0.22, 0.13), 0.78, 0.0, tex["wood_bc"], tex["wood_r"], tex["wood_n"], 0.85)
    m_iron = pbr("M_Mill_RustIron", (0.24, 0.16, 0.12), 0.68, 0.72)
    m_soy = pbr("M_Mill_SoySlurry", (0.80, 0.77, 0.66), 0.16, 0.0)
    m_bean = pbr("M_Mill_Soybean", (0.72, 0.62, 0.34), 0.45, 0.0)
    m_dark = pbr("M_Mill_DarkHole", (0.06, 0.05, 0.04), 0.92, 0.0)

    mb = MB([m_stone, m_wood, m_iron, m_soy, m_bean, m_dark], uv_scale=1.35)

    mx, my = -0.15, 0.04

    # 1) 稳固榫卯石磨四腿木架 (Z=0.0..0.52)
    leg_angles = [math.radians(40), math.radians(140), math.radians(220), math.radians(320)]
    for ang in leg_angles:
        bx = mx + 0.31 * math.cos(ang)
        by = my + 0.31 * math.sin(ang)
        tx = mx + 0.24 * math.cos(ang)
        ty = my + 0.24 * math.sin(ang)
        mb.tube_path([(bx, by, 0.0), (tx, ty, 0.52)], 0.036, m_wood, segs=8)
    # 上下两圈横撑拉档
    for cz, rad in ((0.18, 0.285), (0.45, 0.25)):
        for i in range(4):
            a0, a1 = leg_angles[i], leg_angles[(i + 1) % 4]
            p0 = (mx + rad * math.cos(a0), my + rad * math.sin(a0), cz)
            p1 = (mx + rad * math.cos(a1), my + rad * math.sin(a1), cz)
            mb.tube_path([p0, p1], 0.024, m_wood, segs=6)

    # 2) 石磨承托木盘 + 前伸接浆导流槽 (-Y 方向伸出)
    mb.cyl((mx, my, 0.53), "z", 0.345, 0.042, m_wood, segs=24)
    # 承浆围边木圈
    tray_prof = [(0.315, 0.0), (0.348, 0.0), (0.352, 0.065), (0.325, 0.065), (0.315, 0.015)]
    mb.lathe((mx, my, 0.548), tray_prof, m_wood, segs=24, cap_bot=False, cap_top=False)
    # 托盘积浆薄面
    mb.cyl((mx, my, 0.560), "z", 0.318, 0.005, m_soy, segs=22)
    # 前伸导浆槽嘴 (-Y)
    mb.box(mx - 0.065, mx + 0.065, my - 0.44, my - 0.30, 0.525, 0.552, m_wood, bevel=0.004)
    mb.box(mx - 0.068, mx - 0.048, my - 0.44, my - 0.30, 0.548, 0.592, m_wood, bevel=0.003)
    mb.box(mx + 0.048, mx + 0.068, my - 0.44, my - 0.30, 0.548, 0.592, m_wood, bevel=0.003)
    mb.box(mx - 0.046, mx + 0.046, my - 0.435, my - 0.30, 0.552, 0.558, m_soy)

    # 3) 上下双层青石磨盘 (Z=0.56..0.82)
    # 下磨盘（略粗）
    lo_prof = [(0.278, 0.0), (0.288, 0.015), (0.288, 0.112), (0.274, 0.125)]
    mb.lathe((mx, my, 0.562), lo_prof, m_stone, segs=28, cap_bot=True, cap_top=True)
    # 磨缝处渗出的白色豆浆环
    mb.cyl((mx, my, 0.688), "z", 0.276, 0.008, m_soy, segs=24)
    # 上磨盘（顶面凹沿 + 磨眼）
    up_prof = [
        (0.264, 0.0), (0.270, 0.012), (0.268, 0.128), (0.258, 0.142),
        (0.232, 0.142), (0.222, 0.124), (0.045, 0.122),
    ]
    mb.lathe((mx, my, 0.692), up_prof, m_stone, segs=28, cap_bot=True, cap_top=True)
    # 中心铁轴芯销
    mb.cyl((mx, my, 0.822), "z", 0.022, 0.032, m_iron, segs=12)
    # 偏心添豆磨眼（深孔 + 漏斗边 + 几粒黄豆）
    hx, hy = mx - 0.115, my - 0.045
    mb.cyl((hx, hy, 0.818), "z", 0.042, 0.016, m_dark, segs=14)
    mb.lathe((hx, hy, 0.818), [(0.040, 0.0), (0.056, 0.024), (0.046, 0.024), (0.036, 0.0)], m_stone, segs=14, cap_bot=False, cap_top=False)
    for dx, dy in ((-0.015, 0.01), (0.012, -0.012), (0.0, 0.016), (-0.012, -0.014)):
        mb.sphere((hx + dx, hy + dy, 0.824), 0.011, m_bean, 8, 6, scale=(1.2, 0.9, 0.7))

    # 4) 侧挂木推手（磨拐，升高至 Z=1.05）
    lx, ly = mx - 0.268, my - 0.05
    # 铁箍卡耳与横臂
    mb.box(lx - 0.08, lx + 0.02, ly - 0.028, ly + 0.028, 0.745, 0.795, m_wood, bevel=0.004)
    mb.box(lx - 0.012, lx + 0.012, ly - 0.032, ly + 0.032, 0.740, 0.800, m_iron)
    # 竖直磨光滑的木摇把
    mb.cyl((lx - 0.055, ly, 0.905), "z", 0.020, 0.29, m_wood, segs=12, r2=0.023)
    mb.sphere((lx - 0.055, ly, 1.045), 0.024, m_wood, 10, 8)

    # 5) 导流嘴下方接浆小木盆 (X=mx, Y=my-0.38, Z=0.0..0.24)
    px, py = mx, my - 0.36
    pan_prof = [
        (0.135, 0.0), (0.165, 0.22), (0.172, 0.232),
        (0.158, 0.232), (0.148, 0.215), (0.125, 0.025),
    ]
    mb.lathe((px, py, 0.0), pan_prof, m_wood, segs=20, cap_bot=True, cap_top=True)
    mb.cyl((px, py, 0.16), "z", 0.146, 0.005, m_soy, segs=18)
    for hz, hr in ((0.06, 0.146), (0.18, 0.162)):
        mb.lathe((px, py, hz), [(hr, -0.009), (hr + 0.004, -0.009), (hr + 0.004, 0.009), (hr, 0.009)], m_iron, segs=20, cap_bot=False, cap_top=False)

    # 6) 右侧潮湿泡豆大木桶 (X=+0.34, Y=-0.04, Z=0.0..0.44)
    bx, by = 0.34, -0.04
    buck_prof = [
        (0.165, 0.0), (0.195, 0.42), (0.202, 0.435),
        (0.184, 0.435), (0.178, 0.415), (0.152, 0.030),
    ]
    mb.lathe((bx, by, 0.0), buck_prof, m_wood, segs=22, cap_bot=True, cap_top=True)
    # 两条生锈铁箍
    for hz, hr in ((0.10, 0.175), (0.33, 0.192)):
        mb.lathe((bx, by, hz), [(hr, -0.012), (hr + 0.005, -0.012), (hr + 0.005, 0.012), (hr, 0.012)], m_iron, segs=22, cap_bot=False, cap_top=False)
    # 桶内泡满黄豆的水面 + 漂浮豆粒
    mb.cyl((bx, by, 0.345), "z", 0.174, 0.006, m_soy, segs=18)
    for ang_deg, rr in ((20, 0.07), (75, 0.11), (135, 0.05), (195, 0.10), (255, 0.08), (310, 0.12), (45, 0.02)):
        a = math.radians(ang_deg)
        mb.sphere((bx + rr * math.cos(a), by + rr * math.sin(a), 0.350), 0.016, m_bean, 8, 6, scale=(1.2, 1.0, 0.55))
    # 搭在桶沿的木柄水瓢
    mb.cyl((bx - 0.03, by + 0.04, 0.445), "x", 0.010, 0.30, m_wood, segs=8, rot_euler=(0.0, 0.08, 0.42))
    mb.lathe((bx + 0.08, by + 0.09, 0.40), [(0.042, 0.0), (0.062, 0.05), (0.054, 0.05), (0.038, 0.01)], m_wood, segs=14)

    obj = mb.finish("Prop_StoneMill_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 7. 资产 3：201 老式贴皮电视柜 + 21寸显像管彩电 + 兔耳天线 + 蕾丝布 (prop_tv_cabinet_90s.glb)
#    目标尺寸: ~1.28m W x 1.25m H x 0.56m D, minY=0, X/Z centered, front +Z
# =============================================================================
def gen_tv_cabinet_textures():
    n = TEX
    rng = np.random.default_rng(2013)

    # 1) 90年代红胡桃贴皮三合板木纹（带岁月划痕与灰尘）
    w1 = fbm(n, 4, 28, 5, rng)
    w2 = fbm(n, 16, 64, 3, rng)
    ven_bc = mix(np.array([0.23, 0.10, 0.055], np.float32), np.array([0.39, 0.18, 0.095], np.float32), w1)
    grain_ring = np.sin(w1 * 18.0 + w2 * 3.0) * 0.5 + 0.5
    ven_bc = mix(ven_bc, np.array([0.16, 0.065, 0.035], np.float32), grain_ring * 0.32)
    dust = fbm(n, 10, 10, 4, rng)
    ven_bc = mix(ven_bc, np.array([0.34, 0.31, 0.27], np.float32), np.clip((dust - 0.65) * 2.2, 0.0, 0.35))
    ven_r = np.clip(0.32 + 0.30 * dust + 0.14 * w2, 0.22, 0.78)
    ven_n = normal_from_height(w1 * 0.4 + w2 * 0.6, 1.3)

    # 2) 21寸显像管暗绿灰玻璃屏幕（微弱雪花噪点 + 扫描线 + 四周暗角反光）
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    u = xx / n
    v = yy / n
    rad = np.hypot((u - 0.5) * 1.9, (v - 0.5) * 2.1)
    scr_bc = mix(np.array([0.11, 0.145, 0.135], np.float32), np.array([0.04, 0.052, 0.048], np.float32), np.clip(rad, 0.0, 1.0))
    scan = (np.sin(yy * 1.35) * 0.5 + 0.5) * 0.03
    static = rng.random((n, n)).astype(np.float32) * 0.045
    scr_bc += (scan + static)[..., None] * np.array([0.65, 0.85, 0.78], np.float32)
    # 顶部微弱玻璃高光弧带
    glare = np.exp(-(((u - 0.36) / 0.26) ** 2 + ((v - 0.74) / 0.14) ** 2)) * 0.10
    scr_bc += glare[..., None] * np.array([0.75, 0.86, 0.82], np.float32)
    scr_r = np.full((n, n), 0.12, np.float32) + static * 0.6

    # 3) 90年代泛黄米白钩花蕾丝防尘布
    lace_bc = np.full((n, n, 3), np.array([0.82, 0.78, 0.66], np.float32), np.float32)
    l1 = fbm(n, 10, 10, 4, rng)
    lace_bc *= (0.90 + 0.14 * l1)[..., None]
    # 网格状蕾丝镂空花纹 + 菱形花卉装饰
    gx = np.abs(((xx * 18 / n) % 1.0) - 0.5)
    gy = np.abs(((yy * 18 / n) % 1.0) - 0.5)
    mesh_hole = (gx < 0.28) & (gy < 0.28)
    diamond = (np.abs(((xx * 6 / n) % 1.0) - 0.5) + np.abs(((yy * 6 / n) % 1.0) - 0.5)) < 0.22
    lace_h = np.where(diamond, 0.92, np.where(mesh_hole, 0.25, 0.72))
    lace_bc = mix(lace_bc, np.array([0.46, 0.42, 0.35], np.float32), mesh_hole.astype(np.float32) * 0.52)
    lace_bc = mix(lace_bc, np.array([0.92, 0.89, 0.80], np.float32), diamond.astype(np.float32) * 0.55)
    lace_n = normal_from_height(lace_h, 2.2)

    return {
        "ven_bc": make_image("T_TV_Veneer_BC", ven_bc),
        "ven_r": make_image("T_TV_Veneer_R", ven_r, True),
        "ven_n": make_image("T_TV_Veneer_N", ven_n, True),
        "scr_bc": make_image("T_TV_Screen_BC", scr_bc),
        "scr_r": make_image("T_TV_Screen_R", scr_r, True),
        "lace_bc": make_image("T_TV_Lace_BC", lace_bc),
        "lace_n": make_image("T_TV_Lace_N", lace_n, True),
    }


def build_tv_cabinet():
    tex = gen_tv_cabinet_textures()
    m_ven = pbr("M_TV_Veneer", (0.30, 0.14, 0.08), 0.40, 0.0, tex["ven_bc"], tex["ven_r"], tex["ven_n"], 0.65)
    m_trim = pbr("M_TV_GoldTrim", (0.66, 0.52, 0.22), 0.32, 0.85)
    m_glass = pbr("M_TV_DarkGlass", (0.07, 0.09, 0.09), 0.08, 0.05, alpha=0.62)
    m_abs = pbr("M_TV_BodyPlastic", (0.095, 0.10, 0.105), 0.42, 0.06)
    m_abs_dk = pbr("M_TV_BackPlastic", (0.06, 0.064, 0.068), 0.56, 0.04)
    m_scr = pbr("M_TV_CRTScreen", (0.10, 0.13, 0.12), 0.10, 0.05, tex["scr_bc"], tex["scr_r"])
    m_chrome = pbr("M_TV_Chrome", (0.78, 0.80, 0.82), 0.18, 0.94)
    m_lace = pbr("M_TV_LaceDoily", (0.82, 0.78, 0.66), 0.86, 0.0, tex["lace_bc"], None, tex["lace_n"], 0.85)
    m_led_red = pbr("M_TV_StandbyLED", (0.85, 0.08, 0.05), 0.25, 0.0, emit=(0.95, 0.12, 0.08), emit_str=1.6)
    m_vcr_dig = pbr("M_TV_VCRClock", (0.12, 0.68, 0.42), 0.30, 0.0, emit=(0.15, 0.75, 0.46), emit_str=1.2)
    m_tape = pbr("M_TV_VHSTape", (0.11, 0.11, 0.12), 0.55, 0.05)
    m_paper = pbr("M_TV_BookPaper", (0.72, 0.67, 0.56), 0.84, 0.0)

    mb = MB([m_ven, m_trim, m_glass, m_abs, m_abs_dk, m_scr, m_chrome, m_lace, m_led_red, m_vcr_dig, m_tape, m_paper], uv_scale=1.2)

    # 1) 贴皮电视柜主体 (X=-0.64..+0.64, Y=-0.27..+0.28, Z=0.0..0.57)
    # 底部内收底座踢脚
    mb.box(-0.61, 0.61, -0.24, 0.26, 0.0, 0.055, m_ven, bevel=0.004)
    # 底板、顶板、左右侧板、背板与中间隔板
    mb.box(-0.63, 0.63, -0.265, 0.275, 0.055, 0.082, m_ven, bevel=0.004)
    mb.box(-0.64, 0.64, -0.280, 0.280, 0.542, 0.572, m_ven, bevel=0.005)
    # 顶板前沿经典90年代金边嵌条
    mb.box(-0.641, 0.641, -0.282, -0.276, 0.552, 0.562, m_trim)
    mb.box(-0.63, -0.602, -0.265, 0.275, 0.082, 0.542, m_ven, bevel=0.004)
    mb.box(0.602, 0.63, -0.265, 0.275, 0.082, 0.542, m_ven, bevel=0.004)
    mb.box(-0.61, 0.61, 0.255, 0.275, 0.082, 0.542, m_ven)
    # 内部中隔板（区分左右玻璃门柜与中间录像机开放仓）
    mb.box(-0.245, -0.220, -0.255, 0.255, 0.082, 0.542, m_ven)
    mb.box(0.220, 0.245, -0.255, 0.255, 0.082, 0.542, m_ven)
    mb.box(-0.220, 0.220, -0.250, 0.255, 0.305, 0.328, m_ven)  # 中间层板
    mb.box(-0.602, -0.245, -0.240, 0.255, 0.295, 0.315, m_ven)  # 左柜层板
    mb.box(0.245, 0.602, -0.240, 0.255, 0.295, 0.315, m_ven)    # 右柜层板

    # 柜内物品：中间上层90年代VCD/录像机 + 下层立放录像带 + 左右柜旧杂志叠
    mb.box(-0.195, 0.195, -0.215, 0.08, 0.328, 0.415, m_abs_dk, bevel=0.004)
    mb.box(-0.16, -0.01, -0.218, -0.212, 0.365, 0.388, m_tape)     # 磁带仓门
    mb.box(0.03, 0.11, -0.218, -0.212, 0.368, 0.390, m_vcr_dig)    # 绿色荧光时钟屏
    for bx in (0.13, 0.155, 0.175):
        mb.box(bx - 0.008, bx + 0.008, -0.220, -0.212, 0.345, 0.358, m_chrome)
    for ti in range(5):
        tx = -0.17 + ti * 0.036
        mb.box(tx, tx + 0.028, -0.20, -0.02, 0.082, 0.265, m_tape, bevel=0.002)
    mb.box(-0.54, -0.32, -0.16, 0.08, 0.082, 0.165, m_paper, bevel=0.003)
    mb.box(0.32, 0.54, -0.16, 0.08, 0.082, 0.145, m_paper, bevel=0.003)

    # 左右木框茶色玻璃对开门 + 复古金边拉手
    for sx, x0, x1 in ((-1.0, -0.602, -0.245), (1.0, 0.245, 0.602)):
        frame_w = 0.036
        mb.box(x0, x1, -0.268, -0.246, 0.085, 0.085 + frame_w, m_ven, bevel=0.003)
        mb.box(x0, x1, -0.268, -0.246, 0.538 - frame_w, 0.538, m_ven, bevel=0.003)
        mb.box(x0, x0 + frame_w, -0.268, -0.246, 0.085, 0.538, m_ven, bevel=0.003)
        mb.box(x1 - frame_w, x1, -0.268, -0.246, 0.085, 0.538, m_ven, bevel=0.003)
        mb.box(x0 + frame_w - 0.004, x1 - frame_w + 0.004, -0.260, -0.252, 0.085 + frame_w - 0.004, 0.538 - frame_w + 0.004, m_glass)
        hx = x1 - 0.022 if sx < 0 else x0 + 0.022
        mb.box(hx - 0.007, hx + 0.007, -0.284, -0.266, 0.28, 0.37, m_trim, bevel=0.002)

    # 2) 钩花蕾丝防尘桌布（平铺柜面并自然垂落前沿形成波浪边）
    lace_grid = []
    cols_l = 15
    rows_l = 6
    y_prof = [0.22, 0.06, -0.12, -0.278, -0.286, -0.284]
    z_prof = [0.576, 0.576, 0.576, 0.574, 0.535, 0.482]
    for r in range(rows_l):
        row_pts = []
        for c in range(cols_l):
            t = c / (cols_l - 1)
            lx = -0.56 + t * 1.12
            ly = y_prof[r]
            lz = z_prof[r]
            if r >= 4:
                # 垂落蕾丝自然褶皱波浪
                wave = math.sin(t * math.pi * 8.0) * 0.008 * (r - 3)
                ly -= abs(wave) * 0.5
                lz += wave * 0.9
            row_pts.append((lx, ly, lz))
        lace_grid.append(row_pts)
    mb.uv_quad_grid(lace_grid, m_lace, smooth=True)

    # 3) 21寸显像管大屁股彩电 (X=-0.30..+0.30, Y=-0.24..+0.24, Z=0.576..1.05)
    # 底部旋转底座垫脚
    mb.box(-0.24, 0.24, -0.18, 0.14, 0.576, 0.602, m_abs_dk, bevel=0.005)
    # 主前壳体（含厚重边框）
    mb.box(-0.305, 0.305, -0.215, 0.045, 0.602, 1.050, m_abs, bevel=0.012)
    # 经典阶梯收缩 CRT 显像管大屁股后壳
    mb.box(-0.265, 0.265, 0.040, 0.165, 0.635, 1.010, m_abs_dk, bevel=0.014)
    mb.box(-0.180, 0.180, 0.160, 0.245, 0.700, 0.945, m_abs_dk, bevel=0.012)
    # 后壳散热格栅条
    for vz in np.linspace(0.73, 0.92, 6):
        mb.box(-0.14, 0.14, 0.242, 0.250, vz - 0.005, vz + 0.005, m_abs)
    # 屏幕内凹黑框装饰沿
    mb.box(-0.265, 0.265, -0.222, -0.212, 0.682, 1.015, m_abs_dk, bevel=0.005)

    # 微凸曲面 CRT 显像管玻璃屏幕（uv_quad_grid 向 -Y 微微鼓出！）
    scr_grid = []
    sg_r, sg_c = 7, 9
    for r in range(sg_r):
        tv = r / (sg_r - 1)
        sz = 0.696 + tv * 0.306
        row_pts = []
        for c in range(sg_c):
            tu = c / (sg_c - 1)
            sx = -0.244 + tu * 0.488
            bulge = math.sin(tu * math.pi) * math.sin(tv * math.pi) * 0.026
            sy = -0.216 - bulge
            row_pts.append((sx, sy, sz))
        scr_grid.append(row_pts)
    mb.uv_quad_grid(scr_grid, m_scr, smooth=True)

    # 下方控制面板：左右喇叭格栅 + 电源/频道按键 + 红色待机灯 + 金属铭牌
    for side in (-1.0, 1.0):
        for gi in range(5):
            gz = 0.620 + gi * 0.010
            mb.box(side * 0.265 - 0.025, side * 0.265 + 0.025, -0.220, -0.214, gz, gz + 0.004, m_abs_dk)
    for bi in range(6):
        bx = -0.11 + bi * 0.026
        mb.box(bx - 0.008, bx + 0.008, -0.225, -0.213, 0.625, 0.642, m_abs_dk, bevel=0.002)
    mb.box(0.085, 0.115, -0.226, -0.213, 0.624, 0.646, m_abs_dk, bevel=0.002)  # 电源方键
    mb.cyl((0.140, -0.220, 0.636), "y", 0.0055, 0.008, m_led_red, segs=10)       # 红色待机灯
    mb.box(-0.042, 0.042, -0.222, -0.214, 0.660, 0.674, m_chrome)                # 银色品牌铭牌

    # 电视机顶盖小块钩花蕾丝盖巾
    mb.box(-0.24, 0.24, -0.17, 0.08, 1.051, 1.056, m_lace, fit=(0.15, 0.85, 0.15, 0.85))

    # 4) 兔耳 V 型拉杆天线 + 中央圆环 UHF 天线 (Z=1.05..1.25)
    mb.cyl((0.0, -0.02, 1.066), "z", 0.052, 0.026, m_abs_dk, segs=14, r2=0.038)
    for sx in (-1.0, 1.0):
        p_bot = (sx * 0.022, -0.02, 1.078)
        p_top = (sx * 0.235, -0.05, 1.245)
        mb.tube_path([p_bot, p_top], [0.0048, 0.0028], m_chrome, segs=8)
        mb.sphere(p_top, 0.006, m_chrome, 8, 6)
    # 中央圆环 UHF 偶极环
    ring_pts = []
    for k in range(17):
        ang = 2.0 * math.pi * k / 16.0
        ring_pts.append((0.068 * math.sin(ang), -0.015, 1.148 + 0.068 * math.cos(ang)))
    mb.tube_path(ring_pts, 0.0032, m_abs_dk, segs=6, cap_ends=False)

    # 5) 柜面右侧遥控器与茶杯
    mb.box(0.41, 0.465, -0.18, -0.01, 0.578, 0.598, m_abs_dk, bevel=0.003, rot=(0, 0, 0.22))
    mb.lathe((-0.47, -0.08, 0.576), [(0.036, 0.0), (0.042, 0.095), (0.038, 0.098), (0.032, 0.01)], m_paper, segs=16)

    obj = mb.finish("Prop_TVCabinet_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 8. 资产 4：205 公用白绿马赛克瓷砖浴池 + 镀锌淋浴管 + 木条更衣凳 (prop_bath_pool_90s.glb)
#    目标尺寸: ~2.10m W x 1.95m H x 1.15m D, minY=0, X/Z centered, front +Z
# =============================================================================
def gen_bath_pool_textures():
    n = TEX
    rng = np.random.default_rng(2054)

    # 1) 90年代国营澡堂白绿马赛克/方瓷砖（含潮湿青苔水垢、锈迹、深色勾缝）
    cols, rows = 14, 14
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    cx = (xx * cols / n) % 1.0
    cy = (yy * rows / n) % 1.0
    row_id = np.floor(yy * rows / n).astype(np.int32)
    col_id = np.floor(xx * cols / n).astype(np.int32)

    g1 = fbm(n, 8, 8, 5, rng)
    g2 = fbm(n, 26, 26, 4, rng)
    white_t = np.array([0.76, 0.78, 0.73], np.float32)
    mint_t = np.array([0.42, 0.62, 0.54], np.float32)
    deep_g = np.array([0.23, 0.44, 0.38], np.float32)

    # 经典澡堂拼花：下4行与腰线为白绿棋盘+深绿压线，上部为微泛黄旧白砖间杂薄荷绿马赛克
    checker = ((row_id + col_id) % 2) == 0
    is_dado = (row_id == 4)
    is_lower = (row_id < 4)
    tile_bc = np.where(is_dado[..., None], deep_g, np.where(is_lower[..., None] & checker[..., None], mint_t, white_t))
    # 上部偶发薄荷绿点缀块
    accent = ((row_id * 7 + col_id * 13) % 11 == 0) & (row_id > 4)
    tile_bc = np.where(accent[..., None], mint_t, tile_bc)
    # 砖块微妙色差与旧脏
    tvar = ((row_id * 19 + col_id * 29) % 9) / 9.0 - 0.5
    tile_bc += tvar[..., None] * 0.04
    tile_bc *= (0.84 + 0.18 * g1)[..., None]

    # 勾缝与瓷砖倒角
    edge_d = np.minimum(np.minimum(cx, 1.0 - cx), np.minimum(cy, 1.0 - cy))
    grout = edge_d < 0.065
    tile_h = np.where(grout, 0.16, np.clip(0.68 + (edge_d - 0.065) * 4.0, 0.68, 1.0))
    tile_bc[grout] = np.array([0.22, 0.24, 0.22], np.float32) * (0.7 + 0.5 * g2[grout])[..., None]
    tile_r = np.where(grout, 0.92, np.clip(0.22 + 0.18 * g2, 0.14, 0.55))

    # 淋浴头与水龙头下方垂直黄褐铁锈与碱垢水痕
    v = yy / n
    u = xx / n
    for fu in (0.20, 0.48, 0.72):
        du = np.abs(u - fu)
        drip = np.exp(-((du / 0.036) ** 2)) * np.clip(1.0 - v * 0.92, 0.0, 1.0) * (0.5 + 0.85 * g1)
        drip = np.clip(drip, 0.0, 0.85)
        tile_bc = mix(tile_bc, np.array([0.38, 0.21, 0.10], np.float32), drip * 0.65)
        tile_r = np.clip(tile_r + drip * 0.45, 0.14, 0.94)
    # 底部潮湿发暗与水垢线
    bot_damp = np.clip((0.24 - v) * 3.8, 0.0, 1.0) * (0.55 + 0.45 * g1)
    tile_bc = mix(tile_bc, np.array([0.20, 0.24, 0.19], np.float32), bot_damp * 0.52)
    tile_n = normal_from_height(tile_h + g2 * 0.05, 3.0)

    # 2) 潮湿泡水旧松木条凳纹理
    w1 = fbm(n, 4, 24, 4, rng)
    w2 = fbm(n, 16, 56, 3, rng)
    wood_bc = mix(np.array([0.29, 0.21, 0.14], np.float32), np.array([0.45, 0.34, 0.22], np.float32), w1)
    mold = np.clip((w2 - 0.66) * 2.8, 0.0, 1.0) * 0.45
    wood_bc = mix(wood_bc, np.array([0.16, 0.17, 0.13], np.float32), mold)
    wood_r = np.clip(0.68 - mold * 0.2 + 0.22 * w2, 0.40, 0.95)
    wood_n = normal_from_height(w1 * 0.4 + w2 * 0.6, 1.9)

    # 3) 澡堂池水波纹法线贴图
    r1 = fbm(n, 14, 14, 4, rng)
    r2 = fbm(n, 32, 32, 3, rng)
    wat_n = normal_from_height(r1 * 0.6 + r2 * 0.4, 1.1)

    return {
        "tile_bc": make_image("T_Bath_Tile_BC", tile_bc),
        "tile_r": make_image("T_Bath_Tile_R", tile_r, True),
        "tile_n": make_image("T_Bath_Tile_N", tile_n, True),
        "wood_bc": make_image("T_Bath_Wood_BC", wood_bc),
        "wood_r": make_image("T_Bath_Wood_R", wood_r, True),
        "wood_n": make_image("T_Bath_Wood_N", wood_n, True),
        "wat_n": make_image("T_Bath_Water_N", wat_n, True),
    }


def build_bath_pool():
    tex = gen_bath_pool_textures()
    m_tile = pbr("M_Bath_MosaicTile", (0.68, 0.74, 0.68), 0.26, 0.0, tex["tile_bc"], tex["tile_r"], tex["tile_n"], 0.95)
    m_wood = pbr("M_Bath_BenchWood", (0.36, 0.26, 0.17), 0.72, 0.0, tex["wood_bc"], tex["wood_r"], tex["wood_n"], 0.75)
    m_water = pbr("M_Bath_PoolWater", (0.14, 0.24, 0.21), 0.06, 0.04, None, None, tex["wat_n"], 0.35, alpha=0.84)
    m_galv = pbr("M_Bath_GalvPipe", (0.48, 0.49, 0.49), 0.48, 0.78)
    m_rust = pbr("M_Bath_RustJoint", (0.32, 0.17, 0.10), 0.72, 0.60)
    m_brass = pbr("M_Bath_Brass", (0.60, 0.46, 0.20), 0.34, 0.88)
    m_valve_r = pbr("M_Bath_RedValve", (0.58, 0.12, 0.09), 0.52, 0.22)
    m_valve_b = pbr("M_Bath_BlueValve", (0.12, 0.28, 0.55), 0.52, 0.22)
    m_towel = pbr("M_Bath_Towel", (0.68, 0.62, 0.52), 0.92, 0.0)
    m_soap = pbr("M_Bath_Soap", (0.82, 0.75, 0.48), 0.42, 0.0)
    m_drain = pbr("M_Bath_DrainDark", (0.04, 0.05, 0.05), 0.90, 0.10)

    mb = MB([m_tile, m_wood, m_water, m_galv, m_rust, m_brass, m_valve_r, m_valve_b, m_towel, m_soap, m_drain], uv_scale=0.95)

    # 1) 后侧白绿马赛克挡水墙 (X=-1.05..+1.05, Y=+0.465..+0.575, Z=0.0..1.95)
    mb.box(-1.05, 1.05, 0.465, 0.575, 0.0, 1.95, m_tile, bevel=0.008)
    # 墙顶窄压边沿
    mb.box(-1.05, 1.05, 0.455, 0.575, 1.925, 1.950, m_tile, bevel=0.005)

    # 2) 左侧大号马赛克瓷砖泡澡浴池 (X=-1.05..+0.40, Y=-0.50..+0.465, Z=0.0..0.68)
    # 池底厚实砌体
    mb.box(-1.05, 0.40, -0.50, 0.465, 0.0, 0.10, m_tile, bevel=0.006)
    # 四周厚瓷砖围墙（壁厚 0.13m，留出宽大下沉浴池腔）
    mb.box(-1.05, 0.40, -0.50, -0.37, 0.10, 0.68, m_tile, bevel=0.012)    # 前壁
    mb.box(-1.05, 0.40, 0.34, 0.465, 0.10, 0.68, m_tile, bevel=0.010)     # 后壁
    mb.box(-1.05, -0.92, -0.37, 0.34, 0.10, 0.68, m_tile, bevel=0.012)    # 左壁
    mb.box(0.27, 0.40, -0.37, 0.34, 0.10, 0.68, m_tile, bevel=0.012)      # 右壁
    # 池内后侧坐浴瓷砖台阶
    mb.box(-0.92, 0.27, 0.08, 0.34, 0.10, 0.34, m_tile, bevel=0.008)
    # 池外前方入池瓷砖踏步 (Y=-0.575..-0.50, Z=0.0..0.24)
    mb.box(-0.78, 0.12, -0.575, -0.495, 0.0, 0.24, m_tile, bevel=0.008)
    # 池底黄铜地漏
    mb.cyl((-0.32, -0.14, 0.102), "z", 0.048, 0.008, m_brass, segs=16)
    mb.cyl((-0.32, -0.14, 0.105), "z", 0.032, 0.006, m_drain, segs=14)
    # 池内半透明青绿微涟漪热水液面 (Z=0.53)
    mb.box(-0.918, 0.268, -0.368, 0.338, 0.524, 0.534, m_water)

    # 3) 靠墙生锈镀锌供水管、铜制放水龙头与两套高架莲蓬头淋浴管
    pipe_y = 0.422
    # 两条横向冷热水镀锌总管 (Z=0.92, Z=1.01)
    mb.cyl((-0.25, pipe_y, 0.92), "x", 0.016, 1.56, m_galv, segs=12)
    mb.cyl((-0.25, pipe_y, 1.01), "x", 0.016, 1.56, m_galv, segs=12)
    # 左侧竖向进水总立管
    mb.cyl((-0.98, pipe_y, 0.95), "z", 0.020, 1.90, m_galv, segs=12)
    for clamp_x in (-0.82, -0.32, 0.18, 0.48):
        for pz in (0.92, 1.01):
            mb.cyl((clamp_x, pipe_y, pz), "x", 0.022, 0.018, m_rust, segs=10)
            mb.box(clamp_x - 0.008, clamp_x + 0.008, pipe_y, 0.466, pz - 0.009, pz + 0.009, m_rust)

    # 两套下出水黄铜大龙头 + 红蓝手轮阀（放浴池水）
    for fx in (-0.64, -0.02):
        # 混水三通 & 红蓝手轮
        mb.cyl((fx - 0.08, pipe_y - 0.03, 1.01), "y", 0.010, 0.048, m_brass, segs=10)
        mb.lathe((fx - 0.08, pipe_y - 0.056, 1.01), [(0.028, -0.005), (0.034, -0.005), (0.034, 0.005), (0.028, 0.005)], m_valve_r, segs=14, axis="y")
        mb.cyl((fx + 0.08, pipe_y - 0.03, 0.92), "y", 0.010, 0.048, m_brass, segs=10)
        mb.lathe((fx + 0.08, pipe_y - 0.056, 0.92), [(0.028, -0.005), (0.034, -0.005), (0.034, 0.005), (0.028, 0.005)], m_valve_b, segs=14, axis="y")
        # 弯曲黄铜大嘴龙头
        mb.tube_path(
            [
                (fx, pipe_y, 0.92),
                (fx, pipe_y - 0.08, 0.92),
                (fx, pipe_y - 0.15, 0.90),
                (fx, pipe_y - 0.185, 0.84),
                (fx, pipe_y - 0.19, 0.79),
            ],
            [0.015, 0.014, 0.013, 0.012, 0.014],
            m_brass,
            segs=10,
        )
        # 竖直淋浴镀锌立管 + 鹅颈弯管 + 喇叭形铜制莲蓬头 (Z=1.01..1.90)
        mb.cyl((fx, pipe_y, 1.41), "z", 0.013, 0.82, m_galv, segs=10)
        mb.cyl((fx, pipe_y, 1.01), "z", 0.022, 0.042, m_rust, segs=10)
        mb.tube_path(
            [
                (fx, pipe_y, 1.81),
                (fx, pipe_y - 0.03, 1.88),
                (fx, pipe_y - 0.12, 1.91),
                (fx, pipe_y - 0.22, 1.88),
                (fx, pipe_y - 0.27, 1.82),
            ],
            0.012,
            m_galv,
            segs=10,
        )
        # 喇叭形复古莲蓬头
        mb.lathe(
            (fx, pipe_y - 0.275, 1.775),
            [(0.056, 0.0), (0.048, 0.014), (0.022, 0.042), (0.015, 0.052)],
            m_brass,
            segs=16,
            cap_bot=True,
            cap_top=True,
        )

    # 靠墙小皂盒与一块黄肥皂
    mb.box(-0.39, -0.25, 0.38, 0.465, 1.12, 1.14, m_galv, bevel=0.003)
    mb.box(-0.36, -0.28, 0.40, 0.448, 1.14, 1.168, m_soap, bevel=0.006)

    # 4) 右侧潮湿旧木条更衣长凳 (X=+0.52..+1.04, Y=-0.42..+0.34, Z=0.0..0.46)
    bx0, bx1 = 0.53, 1.04
    by0, by1 = -0.42, 0.34
    # 四条粗木凳腿 + 纵向横撑
    for lx in (bx0 + 0.05, bx1 - 0.05):
        for ly in (by0 + 0.06, by1 - 0.06):
            mb.box(lx - 0.026, lx + 0.026, ly - 0.026, ly + 0.026, 0.0, 0.43, m_wood, bevel=0.004)
    mb.box(bx0 + 0.04, bx1 - 0.04, by0 + 0.045, by0 + 0.075, 0.14, 0.18, m_wood, bevel=0.003)
    mb.box(bx0 + 0.04, bx1 - 0.04, by1 - 0.075, by1 - 0.045, 0.14, 0.18, m_wood, bevel=0.003)
    mb.box(bx0 + 0.04, bx0 + 0.065, by0 + 0.06, by1 - 0.06, 0.37, 0.43, m_wood)
    mb.box(bx1 - 0.065, bx1 - 0.04, by0 + 0.06, by1 - 0.06, 0.37, 0.43, m_wood)
    # 5根留缝木条凳面 (沿 Y 方向纵向排布，方便漏水)
    for si in range(5):
        sx0 = bx0 + 0.01 + si * 0.100
        mb.box(sx0, sx0 + 0.082, by0, by1, 0.43, 0.462, m_wood, bevel=0.004)
    # 凳面上叠放的一块发灰旧毛巾 + 凳下小木澡盆
    mb.box(0.62, 0.94, -0.05, 0.22, 0.462, 0.505, m_towel, bevel=0.010, rot=(0, 0, 0.08))
    mb.lathe((0.78, -0.18, 0.0), [(0.13, 0.0), (0.16, 0.16), (0.15, 0.16), (0.12, 0.02)], m_wood, segs=18)

    obj = mb.finish("Prop_BathPool_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 9. 资产 5：202 蝴蝶牌铸铁脚踏缝纫机 + 折叠木台 + 布匹卷 (prop_sewing_machine_90s.glb)
#    目标尺寸: ~1.05m W x 1.08m H x 0.54m D, minY=0, X/Z centered, front +Z
# =============================================================================
def gen_sewing_machine_textures():
    n = TEX
    rng = np.random.default_rng(2025)

    # 1) 暖琥珀色清漆实木缝纫机台面（带前端刻尺线与旧漆磨痕）
    w1 = fbm(n, 4, 28, 5, rng)
    w2 = fbm(n, 16, 64, 3, rng)
    wood_bc = mix(np.array([0.42, 0.25, 0.11], np.float32), np.array([0.62, 0.40, 0.18], np.float32), w1)
    wear = fbm(n, 12, 12, 4, rng)
    wood_bc = mix(wood_bc, np.array([0.28, 0.16, 0.07], np.float32), np.clip((wear - 0.62) * 2.5, 0.0, 0.45))
    # 桌面刻度线装饰（老式缝纫机台面常带40cm标尺）
    draw_line_top(wood_bc, 36, 448, 476, 448, [0.16, 0.09, 0.04], thickness=2.0)
    for tx in range(44, 476, 18):
        h_tick = 14 if ((tx - 44) % 90 == 0) else 7
        draw_line_top(wood_bc, tx, 448 - h_tick, tx, 448, [0.16, 0.09, 0.04], thickness=1.5)
    wood_r = np.clip(0.28 + 0.26 * wear + 0.12 * w2, 0.18, 0.72)
    wood_n = normal_from_height(w1 * 0.35 + w2 * 0.65, 1.3)

    # 2) 蝴蝶牌亮黑漆铸铁机头 + 描金复古花纹与 BUTTERFLY 字样
    lac_bc = np.full((n, n, 3), np.array([0.045, 0.045, 0.050], np.float32), np.float32)
    m1 = fbm(n, 14, 14, 4, rng)
    lac_bc += (m1 - 0.5)[..., None] * 0.015
    gold = [0.80, 0.64, 0.22]
    # 描金双边框 + 蝴蝶几何金饰 + 经典英文标识
    for pad in (24, 36):
        draw_line_top(lac_bc, pad, pad, n - pad, pad, gold, 3.0)
        draw_line_top(lac_bc, pad, n - pad, n - pad, n - pad, gold, 3.0)
        draw_line_top(lac_bc, pad, pad, pad, n - pad, gold, 3.0)
        draw_line_top(lac_bc, n - pad, pad, n - pad, n - pad, gold, 3.0)
    # 居中复古描金蝴蝶与花蔓
    draw_circle_top(lac_bc, 232, 165, 24, gold, filled=False, thickness=4.0)
    draw_circle_top(lac_bc, 280, 165, 24, gold, filled=False, thickness=4.0)
    draw_circle_top(lac_bc, 238, 198, 16, gold, filled=False, thickness=3.5)
    draw_circle_top(lac_bc, 274, 198, 16, gold, filled=False, thickness=3.5)
    draw_line_top(lac_bc, 256, 138, 256, 218, gold, 4.0)
    draw_text_5x7(lac_bc, "BUTTERFLY", 112, 255, 5.2, gold, spacing=1)
    draw_line_top(lac_bc, 88, 315, 424, 315, gold, 3.0)
    draw_text_5x7(lac_bc, "JA2-1", 190, 345, 4.5, gold, spacing=1)
    lac_r = np.clip(0.18 + 0.16 * m1, 0.12, 0.42)

    # 3) 90年代复古格纹棉布卷纹理
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    c1 = fbm(n, 28, 28, 3, rng)
    cloth_bc = np.full((n, n, 3), np.array([0.22, 0.30, 0.39], np.float32), np.float32)
    stripe_x = ((xx * 10 / n) % 1.0) < 0.18
    stripe_y = ((yy * 10 / n) % 1.0) < 0.18
    thin_x = np.abs(((xx * 10 / n) % 1.0) - 0.55) < 0.04
    thin_y = np.abs(((yy * 10 / n) % 1.0) - 0.55) < 0.04
    cloth_bc = mix(cloth_bc, np.array([0.52, 0.20, 0.18], np.float32), (stripe_x | stripe_y).astype(np.float32) * 0.55)
    cloth_bc = mix(cloth_bc, np.array([0.78, 0.74, 0.62], np.float32), (thin_x | thin_y).astype(np.float32) * 0.70)
    weave = (np.sin(xx * 1.6) * np.sin(yy * 1.6)) * 0.5 + 0.5
    cloth_bc *= (0.88 + 0.16 * c1)[..., None]
    cloth_n = normal_from_height(weave * 0.6 + c1 * 0.4, 1.4)

    return {
        "wood_bc": make_image("T_Sew_Wood_BC", wood_bc),
        "wood_r": make_image("T_Sew_Wood_R", wood_r, True),
        "wood_n": make_image("T_Sew_Wood_N", wood_n, True),
        "lac_bc": make_image("T_Sew_Lac_BC", lac_bc),
        "lac_r": make_image("T_Sew_Lac_R", lac_r, True),
        "cloth_bc": make_image("T_Sew_Cloth_BC", cloth_bc),
        "cloth_n": make_image("T_Sew_Cloth_N", cloth_n, True),
    }


def build_sewing_machine():
    tex = gen_sewing_machine_textures()
    m_wood = pbr("M_Sew_DeskWood", (0.50, 0.31, 0.14), 0.36, 0.0, tex["wood_bc"], tex["wood_r"], tex["wood_n"], 0.65)
    m_lac = pbr("M_Sew_BlackLacquer", (0.05, 0.05, 0.055), 0.22, 0.42, tex["lac_bc"], tex["lac_r"])
    m_cast = pbr("M_Sew_CastIron", (0.08, 0.085, 0.09), 0.54, 0.80)
    m_chrome = pbr("M_Sew_Chrome", (0.80, 0.82, 0.84), 0.16, 0.95)
    m_brass = pbr("M_Sew_Brass", (0.68, 0.53, 0.22), 0.30, 0.88)
    m_belt = pbr("M_Sew_LeatherBelt", (0.32, 0.19, 0.10), 0.72, 0.0)
    m_cloth = pbr("M_Sew_Cloth", (0.28, 0.32, 0.38), 0.90, 0.0, tex["cloth_bc"], None, tex["cloth_n"], 0.75)
    m_cloth2 = pbr("M_Sew_ClothCream", (0.72, 0.66, 0.56), 0.92, 0.0)
    m_spool = pbr("M_Sew_RedThread", (0.68, 0.14, 0.12), 0.80, 0.0)

    mb = MB([m_wood, m_lac, m_cast, m_chrome, m_brass, m_belt, m_cloth, m_cloth2, m_spool], uv_scale=1.25)

    # 1) 铸铁镂空脚踏底座 (X=-0.42..+0.26, Y=-0.22..+0.22, Z=0.0..0.73)
    for lx in (-0.36, 0.22):
        # 底部脚轮小底座
        for ly in (-0.21, 0.21):
            mb.cyl((lx, ly, 0.018), "x", 0.018, 0.022, m_cast, segs=10)
        # 底部横轨与顶部托梁
        mb.box(lx - 0.016, lx + 0.016, -0.225, 0.225, 0.026, 0.055, m_cast, bevel=0.004)
        mb.box(lx - 0.018, lx + 0.018, -0.215, 0.215, 0.700, 0.732, m_cast, bevel=0.004)
        # A 字形铸铁立柱与 X 交叉装饰筋
        mb.tube_path([(lx, -0.20, 0.045), (lx, -0.175, 0.71)], 0.016, m_cast, segs=8)
        mb.tube_path([(lx, 0.20, 0.045), (lx, 0.175, 0.71)], 0.016, m_cast, segs=8)
        mb.tube_path([(lx, -0.185, 0.06), (lx, 0.17, 0.68)], 0.010, m_cast, segs=6)
        mb.tube_path([(lx, 0.185, 0.06), (lx, -0.17, 0.68)], 0.010, m_cast, segs=6)
        # 中央铸铁圆环花饰
        ring = [(lx, 0.095 * math.cos(2 * math.pi * k / 16), 0.37 + 0.095 * math.sin(2 * math.pi * k / 16)) for k in range(17)]
        mb.tube_path(ring, 0.009, m_cast, segs=6, cap_ends=False)

    # 左右侧架连接横杆 + 复古菱形铭牌装饰
    mb.cyl((-0.07, 0.09, 0.50), "x", 0.012, 0.58, m_cast, segs=10)
    mb.cyl((-0.07, 0.0, 0.115), "x", 0.010, 0.58, m_cast, segs=10)  # 踏板枢轴杆
    mb.box(-0.14, 0.0, 0.078, 0.102, 0.455, 0.545, m_cast, bevel=0.005, rot=(0, 0.785, 0))

    # 铸铁镂空脚踏板（略微前倾）
    mb.box(-0.24, 0.06, -0.145, 0.125, 0.105, 0.122, m_cast, bevel=0.004, rot=(0.18, 0, 0))
    for rx in np.linspace(-0.21, 0.03, 5):
        mb.box(rx - 0.008, rx + 0.008, -0.135, 0.115, 0.118, 0.128, m_cast, rot=(0.18, 0, 0))

    # 右内侧铸铁大飞轮 (R=0.165, 居中 X=+0.175, Y=0.02, Z=0.27) + 6根辐条 + 连杆 + 皮带
    fw_x, fw_y, fw_z = 0.175, 0.01, 0.275
    fw_ring = [(fw_x, fw_y + 0.162 * math.cos(2 * math.pi * k / 24), fw_z + 0.162 * math.sin(2 * math.pi * k / 24)) for k in range(25)]
    mb.tube_path(fw_ring, 0.012, m_cast, segs=8, cap_ends=False)
    mb.cyl((fw_x, fw_y, fw_z), "x", 0.028, 0.04, m_cast, segs=12)
    for k in range(6):
        ang = math.pi * k / 3.0
        mb.tube_path([(fw_x, fw_y, fw_z), (fw_x, fw_y + 0.158 * math.cos(ang), fw_z + 0.158 * math.sin(ang))], 0.007, m_cast, segs=6)
    # 踏板曲柄连杆
    mb.tube_path([(0.05, -0.05, 0.12), (0.155, -0.02, 0.23)], 0.008, m_cast, segs=6)
    # 牛皮传动皮带（从大飞轮垂直向上穿过桌面直连缝纫机手轮）
    mb.tube_path([(fw_x, fw_y - 0.055, fw_z + 0.15), (fw_x, -0.04, 0.895)], 0.0045, m_belt, segs=6)
    mb.tube_path([(fw_x, fw_y + 0.055, fw_z + 0.15), (fw_x, 0.04, 0.895)], 0.0045, m_belt, segs=6)

    # 2) 实木折叠缝纫机台面 (X=-0.525..+0.525, Y=-0.27..+0.27, Z=0.73..0.775)
    # 主桌面 + 左侧折叠延展板缝隙
    mb.box(-0.525, -0.34, -0.27, 0.27, 0.732, 0.775, m_wood, bevel=0.005)
    mb.box(-0.338, 0.525, -0.27, 0.27, 0.732, 0.775, m_wood, bevel=0.005, fit=(0.0, 1.0, 0.0, 1.0))
    # 折叠合页两枚
    for hy in (-0.16, 0.16):
        mb.box(-0.352, -0.326, hy - 0.022, hy + 0.022, 0.773, 0.778, m_brass)
    # 台下左右各两个小抽屉
    for dx0, dx1 in ((-0.46, -0.34), (0.25, 0.44)):
        mb.box(dx0, dx1, -0.22, 0.21, 0.565, 0.732, m_wood, bevel=0.004)
        mb.box(dx0 + 0.01, dx1 - 0.01, -0.226, -0.218, 0.652, 0.722, m_wood, bevel=0.003)
        mb.box(dx0 + 0.01, dx1 - 0.01, -0.226, -0.218, 0.575, 0.644, m_wood, bevel=0.003)
        for pz in (0.61, 0.688):
            mb.cyl(((dx0 + dx1) * 0.5, -0.232, pz), "y", 0.008, 0.014, m_brass, segs=10)

    # 3) 蝴蝶牌黑漆描金铸铁缝纫机机头 (X=-0.24..+0.22, Y=-0.10..+0.10, Z=0.775..1.08)
    # 铸铁平底板 + 银色金属针板
    mb.box(-0.235, 0.195, -0.095, 0.095, 0.775, 0.798, m_lac, bevel=0.005)
    mb.box(-0.215, -0.130, -0.045, 0.045, 0.796, 0.802, m_chrome)
    # 经典 C 型弧臂立柱与横向机臂（显式 fit 展示描金蝴蝶花纹！）
    mb.cyl((0.115, 0.0, 0.895), "z", 0.052, 0.195, m_lac, segs=18, r2=0.044)
    mb.box(-0.175, 0.145, -0.042, 0.042, 0.945, 1.028, m_lac, bevel=0.012, fit=(0.0, 1.0, 0.0, 1.0))
    # 左侧机头针杆箱（圆柱+镀铬面板）
    mb.cyl((-0.175, 0.0, 0.955), "z", 0.036, 0.135, m_lac, segs=16)
    mb.cyl((-0.204, 0.0, 0.955), "x", 0.028, 0.016, m_chrome, segs=14)
    # 机针、压脚、夹线器与挑线杆
    mb.cyl((-0.175, 0.0, 0.855), "z", 0.004, 0.095, m_chrome, segs=8)
    mb.box(-0.192, -0.158, -0.012, 0.012, 0.802, 0.812, m_chrome)
    mb.cyl((-0.185, -0.042, 0.925), "y", 0.016, 0.022, m_chrome, segs=12)
    # 机臂顶线轴销 + 红线线团 (达到 Z=1.08)
    mb.cyl((0.065, 0.0, 1.045), "z", 0.004, 0.068, m_chrome, segs=8)
    mb.cyl((0.065, 0.0, 1.052), "z", 0.016, 0.044, m_spool, segs=14)
    mb.cyl((0.065, 0.0, 1.075), "z", 0.018, 0.006, m_wood, segs=14)
    # 右侧镀铬小手轮 (R=0.072, 与传动皮带对齐)
    hw_x, hw_z = 0.182, 0.968
    hw_ring = [(hw_x, 0.068 * math.cos(2 * math.pi * k / 20), hw_z + 0.068 * math.sin(2 * math.pi * k / 20)) for k in range(21)]
    mb.tube_path(hw_ring, 0.010, m_chrome, segs=8, cap_ends=False)
    mb.cyl((hw_x - 0.018, 0.0, hw_z), "x", 0.022, 0.046, m_chrome, segs=12)
    for k in range(4):
        ang = math.pi * k / 2.0
        mb.tube_path([(hw_x, 0.0, hw_z), (hw_x, 0.066 * math.cos(ang), hw_z + 0.066 * math.sin(ang))], 0.006, m_chrome, segs=6)

    # 4) 台面右侧两卷90年代格纹/米白布匹叠放 + 小针插
    mb.box(0.26, 0.505, -0.18, 0.19, 0.775, 0.848, m_cloth, bevel=0.016, rot=(0, 0, -0.06))
    mb.box(0.29, 0.495, -0.14, 0.16, 0.848, 0.905, m_cloth2, bevel=0.014, rot=(0, 0, 0.10))
    # 左侧待缝布料搭在桌面边缘
    mb.box(-0.50, -0.26, -0.18, 0.12, 0.775, 0.794, m_cloth, bevel=0.006, rot=(0, 0, 0.05))
    # 红色小圆针插
    mb.sphere((0.35, -0.21, 0.798), 0.028, m_spool, 12, 8, scale=(1.0, 1.0, 0.72))

    obj = mb.finish("Prop_SewingMachine_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 10. 资产 6：204 斑驳玻璃书柜 + 红灯牌电子管收音机 + 绿罩台灯 + 旧书账本 (prop_bookshelf_radio_90s.glb)
#     目标尺寸: ~1.18m W x 1.88m H x 0.44m D, minY=0, X/Z centered, front +Z
# =============================================================================
def gen_bookshelf_radio_textures():
    n = TEX
    rng = np.random.default_rng(2046)

    # 1) 斑驳深色老木书柜纹理（旧漆剥落 + 划痕灰尘）
    w1 = fbm(n, 4, 24, 5, rng)
    w2 = fbm(n, 18, 60, 3, rng)
    wood_bc = mix(np.array([0.24, 0.14, 0.08], np.float32), np.array([0.38, 0.24, 0.13], np.float32), w1)
    peel = np.clip((fbm(n, 10, 10, 4, rng) - 0.64) * 3.0, 0.0, 1.0)
    wood_bc = mix(wood_bc, np.array([0.46, 0.34, 0.21], np.float32), peel * 0.42)
    wood_r = np.clip(0.45 + 0.32 * peel + 0.14 * w2, 0.28, 0.88)
    wood_n = normal_from_height(w1 * 0.4 + w2 * 0.5 - peel * 0.25, 1.8)

    # 2) 红灯牌 711 电子管收音机正面面板（米金编织喇叭布 + 暖黄调谐刻度玻璃 + 红灯徽标）
    rad_bc = np.full((n, n, 3), np.array([0.22, 0.09, 0.055], np.float32), np.float32)
    # 上半部分：经典米金色编织音箱布
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    weave = (np.sin(xx * 1.1) * 0.5 + 0.5) * 0.5 + (np.sin(yy * 1.1) * 0.5 + 0.5) * 0.5
    fill_rect_top(rad_bc, 26, 26, 486, 285, [0.68, 0.60, 0.44])
    cloth_mask = np.zeros((n, n), dtype=bool)
    cloth_mask[n - 285:n - 26, 26:486] = True
    rad_bc[cloth_mask] *= (0.82 + 0.28 * weave[cloth_mask])[..., None]
    # 金色横装饰条 + 经典“红灯”标志
    fill_rect_top(rad_bc, 24, 24, 488, 34, [0.76, 0.62, 0.26])
    fill_rect_top(rad_bc, 24, 278, 488, 290, [0.76, 0.62, 0.26])
    draw_circle_top(rad_bc, 92, 95, 24, [0.76, 0.10, 0.08], filled=True)
    draw_circle_top(rad_bc, 92, 95, 24, [0.85, 0.70, 0.28], filled=False, thickness=3.0)
    draw_text_5x7(rad_bc, "RED LANTERN", 142, 82, 3.8, [0.78, 0.64, 0.26], spacing=1)
    # 中下部：暖黄背光调谐玻璃刻度盘 (AM/SW 频段)
    fill_rect_top(rad_bc, 30, 300, 482, 415, [0.11, 0.09, 0.07])
    fill_rect_top(rad_bc, 38, 308, 474, 407, [0.74, 0.65, 0.42])
    draw_line_top(rad_bc, 54, 340, 458, 340, [0.12, 0.10, 0.08], 2.0)
    draw_line_top(rad_bc, 54, 376, 458, 376, [0.12, 0.10, 0.08], 2.0)
    for tx in range(62, 458, 16):
        draw_line_top(rad_bc, tx, 332, tx, 348, [0.12, 0.10, 0.08], 1.5)
        draw_line_top(rad_bc, tx, 368, tx, 384, [0.12, 0.10, 0.08], 1.5)
    draw_text_5x7(rad_bc, "530  700  1000  1400  1600", 54, 314, 2.2, [0.12, 0.09, 0.07], spacing=1)
    draw_text_5x7(rad_bc, "SW1   6.0   9.5   12.0  18.0", 54, 388, 2.2, [0.58, 0.12, 0.08], spacing=1)
    # 红色调谐指针
    draw_line_top(rad_bc, 294, 308, 294, 407, [0.85, 0.12, 0.08], 4.5)
    # 底部旋钮区深色木条
    fill_rect_top(rad_bc, 26, 425, 486, 488, [0.16, 0.07, 0.045])
    rad_r = np.full((n, n), 0.55, np.float32)
    rad_r[n - 407:n - 308, 38:474] = 0.12  # 玻璃刻度窗低粗糙度反光

    # 3) 复古旧书与账本书脊合集贴图
    book_bc = np.zeros((n, n, 3), np.float32)
    b_noise = fbm(n, 20, 20, 4, rng)
    palette = [
        [0.48, 0.14, 0.12],  # 暗红账本
        [0.14, 0.24, 0.36],  # 深蓝精装
        [0.58, 0.46, 0.22],  # 泛黄牛皮纸
        [0.18, 0.34, 0.24],  # 墨绿词典
        [0.64, 0.58, 0.44],  # 旧米白平装
        [0.36, 0.22, 0.14],  # 棕褐线装
        [0.54, 0.26, 0.14],  # 砖红技术手册
        [0.24, 0.26, 0.30],  # 灰蓝档案册
    ]
    n_books = 16
    bw = n / n_books
    book_h = np.full((n, n), 0.78, np.float32)
    for i in range(n_books):
        x0 = int(i * bw)
        x1 = int((i + 1) * bw)
        col = np.array(palette[i % len(palette)], np.float32)
        book_bc[:, x0:x1] = col
        # 书脊边缝阴影
        book_bc[:, x0:min(n, x0 + 3)] *= 0.35
        book_h[:, x0:min(n, x0 + 3)] = 0.22
        # 书脊白色/金色纸标签贴条
        lbl_y = 65 + (i % 4) * 35
        fill_rect_top(book_bc, x0 + 5, lbl_y, x1 - 5, lbl_y + 42, [0.80, 0.75, 0.60])
        draw_line_top(book_bc, x0 + 8, lbl_y + 14, x1 - 8, lbl_y + 14, [0.20, 0.18, 0.15], 2.0)
        draw_line_top(book_bc, x0 + 8, lbl_y + 28, x1 - 8, lbl_y + 28, [0.20, 0.18, 0.15], 2.0)
        # 书脊底部编号细线
        fill_rect_top(book_bc, x0 + 4, 420, x1 - 4, 434, [0.76, 0.64, 0.32])
    book_bc *= (0.82 + 0.26 * b_noise)[..., None]
    book_n = normal_from_height(book_h + b_noise * 0.12, 2.0)

    return {
        "wood_bc": make_image("T_Book_Wood_BC", wood_bc),
        "wood_r": make_image("T_Book_Wood_R", wood_r, True),
        "wood_n": make_image("T_Book_Wood_N", wood_n, True),
        "rad_bc": make_image("T_Book_Radio_BC", rad_bc),
        "book_bc": make_image("T_Book_Spines_BC", book_bc),
    }


def build_bookshelf_radio():
    tex = gen_bookshelf_radio_textures()
    m_wood = pbr("M_Book_CaseWood", (0.31, 0.19, 0.10), 0.52, 0.0, tex["wood_bc"], tex["wood_r"], tex["wood_n"], 0.75)
    m_wood_dk = pbr("M_Book_BackWood", (0.14, 0.085, 0.048), 0.76, 0.0)
    m_glass = pbr("M_Book_Glass", (0.28, 0.36, 0.34), 0.08, 0.05, alpha=0.18)
    m_rad_case = pbr("M_Book_RadioCase", (0.24, 0.09, 0.05), 0.32, 0.05)
    m_rad_front = pbr("M_Book_RadioFront", (0.62, 0.55, 0.42), 0.38, 0.05, tex["rad_bc"])
    m_knob = pbr("M_Book_CreamKnob", (0.82, 0.78, 0.66), 0.34, 0.0)
    m_brass = pbr("M_Book_Brass", (0.68, 0.52, 0.22), 0.32, 0.88)
    m_lamp_g = pbr("M_Book_GreenShade", (0.06, 0.38, 0.20), 0.16, 0.08)
    m_lamp_in = pbr("M_Book_ShadeInner", (0.90, 0.86, 0.72), 0.42, 0.0, emit=(0.95, 0.85, 0.55), emit_str=0.45)
    m_books = pbr("M_Book_Spines", (0.45, 0.35, 0.25), 0.78, 0.0, tex["book_bc"])
    m_pages = pbr("M_Book_Pages", (0.76, 0.71, 0.58), 0.88, 0.0)

    mb = MB([m_wood, m_wood_dk, m_glass, m_rad_case, m_rad_front, m_knob, m_brass, m_lamp_g, m_lamp_in, m_books, m_pages], uv_scale=1.15)

    # 1) 书柜主体框架 (X=-0.59..+0.59, Y=-0.22..+0.22, Z=0.0..1.88)
    # 踢脚底座
    mb.box(-0.57, 0.57, -0.195, 0.215, 0.0, 0.07, m_wood, bevel=0.004)
    # 左右侧板、背板与顶冠线
    mb.box(-0.58, -0.548, -0.215, 0.220, 0.07, 1.84, m_wood, bevel=0.004)
    mb.box(0.548, 0.58, -0.215, 0.220, 0.07, 1.84, m_wood, bevel=0.004)
    mb.box(-0.56, 0.56, 0.198, 0.220, 0.07, 1.84, m_wood_dk)
    # 顶板与古典檐口线脚 (Z=1.82..1.88)
    mb.box(-0.59, 0.59, -0.220, 0.220, 1.835, 1.880, m_wood, bevel=0.006)
    mb.box(-0.58, 0.58, -0.215, 0.220, 1.815, 1.838, m_wood, bevel=0.003)

    # 5 层水平隔板（Z=0.07, 0.54, 0.90, 1.32, 1.60）
    for sz in (0.07, 0.54, 0.90, 1.32, 1.60):
        mb.box(-0.55, 0.55, -0.205, 0.200, sz, sz + 0.026, m_wood, bevel=0.003)
    # 下柜中立隔板
    mb.box(-0.012, 0.012, -0.19, 0.20, 0.096, 0.54, m_wood)

    # 2) 下部木柜对开门（左右统一木纹凹框，右门微虚掩 ~5°）
    # 左门
    mb.box(-0.545, -0.006, -0.218, -0.196, 0.080, 0.535, m_wood, bevel=0.004)
    mb.box(-0.495, -0.055, -0.221, -0.215, 0.135, 0.480, m_wood, bevel=0.003)
    mb.cyl((-0.045, -0.228, 0.34), "y", 0.011, 0.022, m_brass, segs=10)
    # 右门微微虚掩
    mb.box(0.010, 0.545, -0.230, -0.208, 0.080, 0.535, m_wood, bevel=0.004, rot=(0, 0, -0.06))
    mb.box(0.060, 0.495, -0.233, -0.227, 0.135, 0.480, m_wood, bevel=0.003, rot=(0, 0, -0.06))
    mb.cyl((0.052, -0.242, 0.34), "y", 0.011, 0.022, m_brass, segs=10)

    # 3) 上部斑驳木框玻璃移门（左扇闭合在 Y=-0.208，右扇拉开错位半露收音机与书脊！）
    def add_glass_door(dx0, dx1, dy, z0, z1):
        fw = 0.032
        mb.box(dx0, dx1, dy - 0.010, dy + 0.010, z0, z0 + fw, m_wood, bevel=0.002)
        mb.box(dx0, dx1, dy - 0.010, dy + 0.010, z1 - fw, z1, m_wood, bevel=0.002)
        mb.box(dx0, dx0 + fw, dy - 0.010, dy + 0.010, z0, z1, m_wood, bevel=0.002)
        mb.box(dx1 - fw, dx1, dy - 0.010, dy + 0.010, z0, z1, m_wood, bevel=0.002)
        mb.box(dx0 + fw - 0.004, dx1 - fw + 0.004, dy - 0.003, dy + 0.003, z0 + fw - 0.004, z1 - fw + 0.004, m_glass)

    # 顶层与上层装左右移门（右门滑向左半边，露出右侧书本与台灯）
    add_glass_door(-0.545, 0.01, -0.202, 1.346, 1.812)
    add_glass_door(-0.18, 0.37, -0.185, 1.346, 1.812)
    # 下开放书层左半扇玻璃门
    add_glass_door(-0.545, 0.01, -0.202, 0.566, 0.898)

    # 4) 中间陈列层 (Z=0.926..1.32)：经典“红灯牌”电子管收音机 + 绿罩台灯！
    # 红灯牌 711 电子管收音机 (X=-0.46..-0.02, Y=-0.12..+0.09, Z=0.926..1.20)
    rx0, rx1, ry0, ry1, rz0, rz1 = -0.46, -0.02, -0.125, 0.095, 0.926, 1.195
    # 橡皮支脚
    for fx in (rx0 + 0.04, rx1 - 0.04):
        for fy in (ry0 + 0.03, ry1 - 0.03):
            mb.cyl((fx, fy, rz0 + 0.008), "z", 0.014, 0.016, m_wood_dk, segs=10)
    # 抛光红棕木/胶木箱体
    mb.box(rx0, rx1, ry0, ry1, rz0 + 0.014, rz1, m_rad_case, bevel=0.010)
    # 正面贴合红灯牌音箱布+刻度盘贴图
    mb.box(rx0 + 0.012, rx1 - 0.012, ry0 - 0.005, ry0 + 0.004, rz0 + 0.022, rz1 - 0.010, m_rad_front, fit=(0.0, 1.0, 0.0, 1.0))
    # 底部 3 个米白镶铜大旋钮 + 中间 5 个琴键式波段开关
    for kx in (-0.39, -0.09):
        mb.cyl((kx, ry0 - 0.016, rz0 + 0.045), "y", 0.017, 0.024, m_knob, segs=14)
        mb.cyl((kx, ry0 - 0.028, rz0 + 0.045), "y", 0.010, 0.004, m_brass, segs=12)
    for pi in range(5):
        px = -0.31 + pi * 0.034
        mb.box(px - 0.012, px + 0.012, ry0 - 0.022, ry0 - 0.002, rz0 + 0.038, rz0 + 0.052, m_knob, bevel=0.002)
    # 收音机顶部复古拉杆天线（斜伸至柜顶下方）
    mb.tube_path([(-0.08, 0.06, rz1), (0.04, 0.07, 1.30)], 0.003, m_brass, segs=6)

    # 右侧经典民国/90年代绿罩台灯 (X=+0.33, Y=-0.02, Z=0.926..1.29)
    lx, ly = 0.33, -0.01
    mb.lathe((lx, ly, 0.926), [(0.082, 0.0), (0.082, 0.016), (0.062, 0.032), (0.024, 0.048)], m_brass, segs=18)
    mb.cyl((lx + 0.035, ly - 0.035, 0.952), "z", 0.008, 0.014, m_knob, segs=10)  # 按钮开关
    # 弯曲黄铜鹅颈灯杆
    mb.tube_path(
        [
            (lx, ly, 0.968),
            (lx, ly + 0.02, 1.08),
            (lx, ly + 0.04, 1.20),
            (lx, ly + 0.01, 1.265),
            (lx, ly - 0.04, 1.250),
        ],
        0.0085,
        m_brass,
        segs=10,
    )
    # 经典祖母绿银行家弯曲玻璃灯罩 + 内侧柔光衬
    mb.box(lx - 0.105, lx + 0.105, ly - 0.105, ly + 0.015, 1.188, 1.248, m_lamp_g, bevel=0.014, rot=(0.24, 0, 0))
    mb.box(lx - 0.095, lx + 0.095, ly - 0.096, ly + 0.006, 1.182, 1.196, m_lamp_in, rot=(0.24, 0, 0))

    # 5) 各层错落有致的旧书、账本与倒伏书叠（带微倾角更真实）
    def add_book_row(z_base, x_start, x_end, heights, lean_last=False):
        cx = x_start
        idx = 0
        while cx < x_end - 0.035:
            bw = 0.026 + (idx % 3) * 0.010
            bh = heights[idx % len(heights)]
            bd = 0.165 + (idx % 4) * 0.018
            if cx + bw > x_end:
                break
            u0 = (idx % 12) / 16.0
            u1 = u0 + 1.0 / 16.0
            rot_y = 0.0
            x_shift = 0.0
            if lean_last and cx + bw > x_end - 0.08:
                rot_y = 0.24
                x_shift = 0.022
            mb.box(cx + x_shift, cx + bw + x_shift, -0.145, -0.145 + bd, z_base, z_base + bh, m_books, bevel=0.0, fit=(u0, u1, 0.0, 1.0), rot=(0, rot_y, 0))
            # 顶部露出米黄书页边
            mb.box(cx + 0.003 + x_shift, cx + bw - 0.003 + x_shift, -0.140, -0.145 + bd - 0.005, z_base + bh - 0.002, z_base + bh + 0.001, m_pages, rot=(0, rot_y, 0))
            cx += bw + 0.003
            idx += 1

    # 顶层 (Z=1.626)：左段竖立旧账本 + 右段平放厚档案叠
    add_book_row(1.626, -0.52, 0.16, [0.165, 0.185, 0.150, 0.195, 0.172], lean_last=True)
    for si in range(4):
        sz = 1.626 + si * 0.034
        mb.box(0.24, 0.50, -0.13, 0.08, sz, sz + 0.030, m_books, bevel=0.003, fit=(si * 0.12, si * 0.12 + 0.08, 0.0, 1.0), rot=(0, 0, (si - 1.5) * 0.04))

    # 上中层 (Z=1.346)：满架高低错落老技术书/平装小说
    add_book_row(1.346, -0.52, -0.02, [0.21, 0.23, 0.18, 0.24, 0.20, 0.22], lean_last=False)
    add_book_row(1.346, 0.04, 0.51, [0.19, 0.22, 0.24, 0.17, 0.21], lean_last=True)

    # 下开放层 (Z=0.566)：左侧大厚精装账本 + 右侧两摞横放旧报纸账册
    add_book_row(0.566, -0.52, -0.06, [0.25, 0.28, 0.24, 0.27, 0.22], lean_last=True)
    for si in range(5):
        sz = 0.566 + si * 0.038
        mb.box(0.05, 0.44, -0.14, 0.12, sz, sz + 0.034, m_books, bevel=0.003, fit=(0.2 + si * 0.1, 0.28 + si * 0.1, 0.0, 1.0), rot=(0, 0, (si % 3 - 1) * 0.05))

    obj = mb.finish("Prop_BookshelfRadio_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 11. 资产 7：2F 走廊杂物组：蜂窝煤炉+煤垛+红边搪瓷脸盆架+旧木箱 (prop_corridor_clutter_90s.glb)
#     目标尺寸: ~1.35m W x 0.95m H x 0.62m D, minY=0, X/Z centered, front +Z
# =============================================================================
def gen_corridor_clutter_textures():
    n = TEX
    rng = np.random.default_rng(2097)

    # 1) 蜂窝煤炉生锈镀锌铁皮（烟熏黑迹+斑驳铁锈）
    m1 = fbm(n, 10, 10, 5, rng)
    m2 = fbm(n, 30, 30, 3, rng)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    v = yy / n
    stove_bc = mix(np.array([0.34, 0.35, 0.36], np.float32), np.array([0.48, 0.49, 0.49], np.float32), m1)
    rust = np.clip((m2 - 0.54) * 3.0, 0.0, 1.0)
    stove_bc = mix(stove_bc, np.array([0.36, 0.17, 0.09], np.float32), rust * 0.72)
    soot = np.clip((v - 0.55) * 2.4, 0.0, 1.0) * (0.5 + 0.6 * m1)
    stove_bc = mix(stove_bc, np.array([0.09, 0.085, 0.08], np.float32), soot * 0.75)
    stove_r = np.clip(0.45 + 0.35 * rust + 0.18 * soot, 0.30, 0.94)
    stove_n = normal_from_height(m1 * 0.4 + m2 * 0.6, 1.8)

    # 2) 12孔蜂窝煤顶面与多孔煤灰质感贴图
    c1 = fbm(n, 18, 18, 5, rng)
    coal_bc = mix(np.array([0.09, 0.09, 0.095], np.float32), np.array([0.19, 0.185, 0.18], np.float32), c1)
    coal_h = 0.65 + 0.30 * c1
    # 居中绘制 12 个经典蜂窝煤圆孔 (内圈4孔 + 外圈8孔)
    cx0, cy0 = n * 0.5, n * 0.5
    for rad_ring, cnt, hr in ((0.14 * n, 4, 0.042 * n), (0.31 * n, 8, 0.042 * n)):
        for k in range(cnt):
            ang = 2.0 * math.pi * k / cnt + 0.25
            hx = cx0 + rad_ring * math.cos(ang)
            hy = cy0 + rad_ring * math.sin(ang)
            d = np.hypot(xx - hx, yy - hy)
            hole = d < hr
            coal_bc[hole] = np.array([0.02, 0.02, 0.022], np.float32)
            coal_h[hole] = 0.05
    coal_n = normal_from_height(coal_h, 2.8)

    # 3) 白底红边复古搪瓷脸盆（盆心大红牡丹剪影 + 掉瓷黑铁锈斑）
    en_bc = np.full((n, n, 3), np.array([0.86, 0.85, 0.80], np.float32), np.float32)
    e1 = fbm(n, 14, 14, 4, rng)
    en_bc *= (0.94 + 0.08 * e1)[..., None]
    # 边缘深红双环 (对应圆盘盆底/盆沿)
    d_cen = np.hypot(xx - cx0, yy - cy0) / (n * 0.5)
    red_rim = (d_cen > 0.86)
    en_bc[red_rim] = np.array([0.68, 0.10, 0.09], np.float32)
    # 盆底复古大红牡丹花纹
    draw_circle_top(en_bc, cx0, cy0, n * 0.14, [0.74, 0.13, 0.12], filled=True, alpha=0.85)
    for k in range(6):
        a = 2.0 * math.pi * k / 6.0
        draw_circle_top(en_bc, cx0 + math.cos(a) * n * 0.11, cy0 + math.sin(a) * n * 0.11, n * 0.075, [0.80, 0.18, 0.16], filled=True, alpha=0.80)
    draw_circle_top(en_bc, cx0, cy0, n * 0.045, [0.86, 0.66, 0.18], filled=True)
    # 几处磕碰掉瓷露出黑铸铁底胎
    for chip_x, chip_y, chip_r in ((0.82 * n, 0.34 * n, 14), (0.20 * n, 0.72 * n, 11), (0.64 * n, 0.86 * n, 16)):
        draw_circle_top(en_bc, chip_x, chip_y, chip_r, [0.16, 0.11, 0.09], filled=True)
    en_r = np.full((n, n), 0.16, np.float32) + (e1 * 0.08)

    # 4) 潮湿旧松木包装板条箱纹理
    w1 = fbm(n, 5, 22, 4, rng)
    w2 = fbm(n, 18, 56, 3, rng)
    cr_bc = mix(np.array([0.34, 0.25, 0.15], np.float32), np.array([0.50, 0.38, 0.23], np.float32), w1)
    damp = np.clip((0.36 - v) * 2.8, 0.0, 1.0) * (0.6 + 0.4 * w1)
    cr_bc = mix(cr_bc, np.array([0.16, 0.13, 0.09], np.float32), damp * 0.65)
    draw_text_5x7(cr_bc, "404-2F", 96, 210, 6.0, [0.16, 0.12, 0.09], spacing=1, alpha=0.65)
    cr_r = np.clip(0.84 - damp * 0.24 + 0.12 * w2, 0.45, 0.96)
    cr_n = normal_from_height(w1 * 0.45 + w2 * 0.55, 2.0)

    return {
        "stove_bc": make_image("T_Clut_Stove_BC", stove_bc),
        "stove_r": make_image("T_Clut_Stove_R", stove_r, True),
        "stove_n": make_image("T_Clut_Stove_N", stove_n, True),
        "coal_bc": make_image("T_Clut_Coal_BC", coal_bc),
        "coal_n": make_image("T_Clut_Coal_N", coal_n, True),
        "en_bc": make_image("T_Clut_Enamel_BC", en_bc),
        "en_r": make_image("T_Clut_Enamel_R", en_r, True),
        "cr_bc": make_image("T_Clut_Crate_BC", cr_bc),
        "cr_r": make_image("T_Clut_Crate_R", cr_r, True),
        "cr_n": make_image("T_Clut_Crate_N", cr_n, True),
    }


def build_corridor_clutter():
    tex = gen_corridor_clutter_textures()
    m_stove = pbr("M_Clut_StoveMetal", (0.38, 0.35, 0.33), 0.60, 0.72, tex["stove_bc"], tex["stove_r"], tex["stove_n"], 0.85)
    m_coal = pbr("M_Clut_Coal", (0.12, 0.12, 0.125), 0.94, 0.0, tex["coal_bc"], None, tex["coal_n"], 0.95)
    m_enamel = pbr("M_Clut_Enamel", (0.85, 0.84, 0.79), 0.16, 0.05, tex["en_bc"], tex["en_r"])
    m_en_white = pbr("M_Clut_EnamelWhite", (0.86, 0.85, 0.80), 0.16, 0.05)
    m_en_red = pbr("M_Clut_EnamelRed", (0.68, 0.10, 0.09), 0.18, 0.05)
    m_crate = pbr("M_Clut_CrateWood", (0.40, 0.30, 0.18), 0.82, 0.0, tex["cr_bc"], tex["cr_r"], tex["cr_n"], 0.80)
    m_iron = pbr("M_Clut_DarkIron", (0.16, 0.15, 0.15), 0.64, 0.78)
    m_stand = pbr("M_Clut_StandGreen", (0.18, 0.34, 0.28), 0.46, 0.55)
    m_alu = pbr("M_Clut_KettleAlu", (0.66, 0.68, 0.69), 0.34, 0.86)
    m_towel = pbr("M_Clut_Towel", (0.66, 0.71, 0.68), 0.92, 0.0)
    m_bottle = pbr("M_Clut_BottleGreen", (0.09, 0.28, 0.12), 0.08, 0.02, alpha=0.76)
    m_clay = pbr("M_Clut_FireClay", (0.46, 0.36, 0.27), 0.92, 0.0)

    mb = MB([m_stove, m_coal, m_enamel, m_en_white, m_en_red, m_crate, m_iron, m_stand, m_alu, m_towel, m_bottle, m_clay], uv_scale=1.35)

    # 1) 左侧：90年代铁皮蜂窝煤炉 + 旧铝水壶 + 煤钳 (X=-0.50, Y=-0.04, Z=0.0..0.72)
    sx, sy = -0.50, -0.04
    # 炉身镀锌铁皮圆筒 + 上下卷边加强筋
    st_prof = [
        (0.162, 0.0), (0.168, 0.015), (0.164, 0.03),
        (0.164, 0.24), (0.170, 0.248), (0.164, 0.256),
        (0.164, 0.49), (0.172, 0.505), (0.160, 0.515),
        (0.115, 0.515), (0.110, 0.46),
    ]
    mb.lathe((sx, sy, 0.0), st_prof, m_stove, segs=22, cap_bot=True, cap_top=True)
    # 顶部耐火泥内胆口 + 铸铁炉口压圈
    mb.cyl((sx, sy, 0.502), "z", 0.112, 0.026, m_clay, segs=18)
    mb.lathe((sx, sy, 0.512), [(0.115, 0.0), (0.162, 0.0), (0.162, 0.018), (0.105, 0.018)], m_iron, segs=20, cap_bot=False, cap_top=False)
    # 底部正面出灰/进风抽拉炉门 (-Y)
    mb.box(sx - 0.065, sx + 0.065, sy - 0.178, sy - 0.156, 0.035, 0.135, m_iron, bevel=0.004)
    mb.box(sx - 0.048, sx + 0.048, sy - 0.184, sy - 0.174, 0.048, 0.118, m_stove, bevel=0.002)
    mb.cyl((sx + 0.028, sy - 0.190, 0.083), "y", 0.007, 0.014, m_iron, segs=8)
    # 炉侧双提耳
    for dx in (-0.172, 0.172):
        mb.box(sx + dx - 0.008, sx + dx + 0.008, sy - 0.022, sy + 0.022, 0.36, 0.43, m_iron)
    # 坐于炉顶的经典旧铝水壶 (Z=0.528..0.75)
    ket_prof = [(0.088, 0.0), (0.108, 0.045), (0.102, 0.115), (0.064, 0.148), (0.056, 0.155)]
    mb.lathe((sx, sy, 0.526), ket_prof, m_alu, segs=18)
    mb.cyl((sx, sy, 0.686), "z", 0.056, 0.012, m_alu, segs=16)
    mb.sphere((sx, sy, 0.702), 0.012, m_iron, 8, 6)  # 黑胶木壶盖钮
    # 壶嘴与拱形提梁
    mb.tube_path([(sx - 0.095, sy, 0.58), (sx - 0.145, sy, 0.64), (sx - 0.165, sy, 0.685)], [0.016, 0.012, 0.009], m_alu, segs=8)
    kh_pts = [(sx + 0.092 * math.cos(math.pi * k / 10.0), sy, 0.655 + 0.095 * math.sin(math.pi * k / 10.0)) for k in range(11)]
    mb.tube_path(kh_pts, 0.0055, m_alu, segs=8)
    # 斜靠炉旁的铁皮火钳
    mb.tube_path([(sx - 0.19, sy - 0.13, 0.0), (sx - 0.175, sy - 0.09, 0.44)], 0.006, m_iron, segs=6)
    mb.tube_path([(sx - 0.17, sy - 0.13, 0.0), (sx - 0.175, sy - 0.09, 0.44)], 0.006, m_iron, segs=6)

    # 2) 中左：码放整齐的蜂窝煤垛 (3摞共10块 + 1块滚落前方, X=-0.24..+0.02, Y=-0.12..+0.26)
    coal_stacks = [
        (-0.21, 0.15, 4),
        (-0.07, 0.18, 4),
        (-0.14, 0.02, 3),
    ]
    for cx, cy, cnt in coal_stacks:
        for k in range(cnt):
            cz = 0.048 + k * 0.096
            jitter_x = ((k * 7) % 3 - 1) * 0.004
            mb.cyl((cx + jitter_x, cy, cz), "z", 0.066, 0.094, m_coal, segs=18, fit=(0.0, 1.0, 0.0, 1.0))
    # 一块略微斜放的蜂窝煤块在前侧
    mb.cyl((-0.24, -0.18, 0.048), "z", 0.065, 0.094, m_coal, segs=18, fit=(0.0, 1.0, 0.0, 1.0))

    # 3) 中右：经典三脚/四脚墨绿钢管搪瓷脸盆架 + 白底红边搪瓷脸盆 + 搭毛巾 (X=+0.19, Y=-0.06, Z=0.0..0.95)
    bx, by = 0.19, -0.06
    # 3根外八字支撑钢管腿 + 中部肥皂托圈 + 上部承盆圈
    for k in range(3):
        ang = math.radians(30 + k * 120)
        p_bot = (bx + 0.195 * math.cos(ang), by + 0.195 * math.sin(ang), 0.0)
        p_top = (bx + 0.165 * math.cos(ang), by + 0.165 * math.sin(ang), 0.72)
        mb.tube_path([p_bot, p_top], 0.0095, m_stand, segs=8)
    for rz, rr in ((0.40, 0.162), (0.715, 0.168)):
        ring = [(bx + rr * math.cos(2 * math.pi * k / 20), by + rr * math.sin(2 * math.pi * k / 20), rz) for k in range(21)]
        mb.tube_path(ring, 0.0085, m_stand, segs=8, cap_ends=False)
    # 肥皂托网横条
    mb.box(bx - 0.15, bx + 0.15, by - 0.012, by + 0.012, 0.396, 0.404, m_stand)
    mb.box(bx - 0.012, bx + 0.012, by - 0.15, by + 0.15, 0.396, 0.404, m_stand)
    # 后侧高耸的拱形毛巾挂架 (升至 Z=0.95)
    arch_pts = [
        (bx - 0.145, by + 0.11, 0.715),
        (bx - 0.145, by + 0.13, 0.90),
        (bx - 0.115, by + 0.14, 0.945),
        (bx + 0.115, by + 0.14, 0.945),
        (bx + 0.145, by + 0.13, 0.90),
        (bx + 0.145, by + 0.11, 0.715),
    ]
    mb.tube_path(arch_pts, 0.009, m_stand, segs=8)
    # 搭在毛巾架上的柔和垂落旧毛巾（曲面折叠垂布，取代生硬方块）
    tw_grid = []
    tw_prof = [
        (by + 0.125, 0.775),
        (by + 0.126, 0.865),
        (by + 0.128, 0.935),
        (by + 0.140, 0.954),
        (by + 0.152, 0.935),
        (by + 0.154, 0.860),
        (by + 0.156, 0.785),
    ]
    for r, (ty, tz) in enumerate(tw_prof):
        row_pts = []
        for c in range(9):
            t = c / 8.0
            tx = bx - 0.082 + t * 0.164
            ripple = math.sin(t * math.pi * 4.0) * 0.004 * (1.0 - abs(r - 3) / 3.5)
            row_pts.append((tx, ty + ripple, tz))
        tw_grid.append(row_pts)
    mb.uv_quad_grid(tw_grid, m_towel, smooth=True)

    # 嵌套在架上的经典白底红边搪瓷大脸盆 (R=0.185, Z=0.655..0.785)
    basin_prof = [
        (0.112, 0.0), (0.148, 0.045), (0.172, 0.098), (0.190, 0.118),
        (0.194, 0.124), (0.184, 0.128), (0.164, 0.102), (0.142, 0.050), (0.106, 0.012),
    ]
    mb.lathe((bx, by, 0.655), basin_prof, m_en_white, segs=26, cap_bot=True, cap_top=True)
    # 盆底显式 fit 呈现红牡丹图案，盆沿加鲜明红边圈！
    mb.cyl((bx, by, 0.669), "z", 0.108, 0.004, m_enamel, segs=22, fit=(0.0, 1.0, 0.0, 1.0))
    rim_ring = [(bx + 0.188 * math.cos(2 * math.pi * k / 24), by + 0.188 * math.sin(2 * math.pi * k / 24), 0.781) for k in range(25)]
    mb.tube_path(rim_ring, 0.008, m_en_red, segs=8, cap_ends=False)

    # 4) 最右侧：潮湿旧松木板条储物箱 + 两个绿玻璃空酒瓶 (X=+0.41..+0.675, Y=-0.16..+0.26, Z=0.0..0.37)
    cx0, cx1, cy0, cy1 = 0.405, 0.675, -0.16, 0.26
    # 四角立木方 + 底部托板
    for lx in (cx0 + 0.015, cx1 - 0.015):
        for ly in (cy0 + 0.015, cy1 - 0.015):
            mb.box(lx - 0.015, lx + 0.015, ly - 0.015, ly + 0.015, 0.0, 0.355, m_crate, bevel=0.002)
    mb.box(cx0, cx1, cy0, cy1, 0.0, 0.022, m_crate, bevel=0.003)
    # 三道留缝侧面木板条
    for sz in (0.025, 0.140, 0.255):
        mb.box(cx0, cx1, cy0, cy0 + 0.016, sz, sz + 0.095, m_crate, bevel=0.002, fit=(0.0, 1.0, 0.0, 1.0))
        mb.box(cx0, cx1, cy1 - 0.016, cy1, sz, sz + 0.095, m_crate, bevel=0.002)
        mb.box(cx0, cx0 + 0.016, cy0, cy1, sz, sz + 0.095, m_crate, bevel=0.002)
        mb.box(cx1 - 0.016, cx1, cy0, cy1, sz, sz + 0.095, m_crate, bevel=0.002)
    # 略微歪斜搭在箱顶的一块木盖板
    mb.box(cx0 - 0.01, cx1 + 0.01, cy0 + 0.12, cy1 + 0.01, 0.355, 0.375, m_crate, bevel=0.003, rot=(0, 0, -0.09))
    # 箱内探出两只90年代绿色玻璃啤酒/酱油瓶
    for btx, bty in ((0.49, -0.06), (0.58, -0.02)):
        bot_prof = [(0.034, 0.0), (0.036, 0.16), (0.016, 0.22), (0.014, 0.285), (0.016, 0.292)]
        mb.lathe((btx, bty, 0.025), bot_prof, m_bottle, segs=12)

    obj = mb.finish("Prop_CorridorClutter_90s")
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 12. 主执行流：依次建模、导出 GLB、测量精确 Y-up 包围盒并渲染 4x2 验收总览图
# =============================================================================
def load_png_rgb(path):
    img = bpy.data.images.load(path)
    w, h = img.size[0], img.size[1]
    arr = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(arr)
    bpy.data.images.remove(img)
    return arr.reshape((h, w, 4))[..., :3]


def build_summary_panel(reports, width=640, height=480):
    panel = np.full((height, width, 3), np.array([0.075, 0.082, 0.092], np.float32), np.float32)
    fill_rect_top(panel, 0, 0, width, 54, [0.13, 0.15, 0.18])
    draw_text_5x7(panel, "2F 90S BLENDER PBR PROPS", 24, 18, 3.0, [0.92, 0.84, 0.62], spacing=1)
    y = 76
    for idx, (glb_name, tris, size_b, jpeg_q, vmin, vmax, vsize) in enumerate(reports, start=1):
        short = glb_name.replace("prop_", "").replace("_90s.glb", "").upper()
        line1 = f"{idx}. {short}"
        line2 = f"   {vsize[0]:.2f}X{vsize[1]:.2f}X{vsize[2]:.2f}M  {size_b/1024:.0f}KB  {tris}T"
        draw_text_5x7(panel, line1, 20, y, 2.2, [0.90, 0.92, 0.94], spacing=1)
        draw_text_5x7(panel, line2, 20, y + 20, 1.9, [0.64, 0.78, 0.70], spacing=1)
        y += 52
    draw_text_5x7(panel, "ALL MINY=0  X/Z CENTERED  FRONT +Z", 20, height - 30, 1.8, [0.85, 0.70, 0.45], spacing=1)
    return panel


def main():
    specs = [
        (
            "prop_tofu_stove_90s.glb",
            build_tofu_stove,
            dict(cam_loc=(1.55, -2.95, 1.58), target=(0.0, 0.0, 0.74), floor_z=0.0, wall_y=0.52, key_e=290.0),
        ),
        (
            "prop_stone_mill_90s.glb",
            build_stone_mill,
            dict(cam_loc=(1.05, -2.05, 1.18), target=(0.0, 0.0, 0.50), floor_z=0.0, wall_y=0.60, key_e=220.0),
        ),
        (
            "prop_tv_cabinet_90s.glb",
            build_tv_cabinet,
            dict(cam_loc=(1.05, -2.35, 1.12), target=(0.0, 0.0, 0.62), floor_z=0.0, wall_y=0.38, key_e=230.0),
        ),
        (
            "prop_bath_pool_90s.glb",
            build_bath_pool,
            dict(cam_loc=(1.85, -3.55, 1.82), target=(0.0, 0.0, 0.90), floor_z=0.0, wall_y=0.62, key_e=340.0),
        ),
        (
            "prop_sewing_machine_90s.glb",
            build_sewing_machine,
            dict(cam_loc=(0.98, -2.05, 1.08), target=(0.0, 0.0, 0.54), floor_z=0.0, wall_y=0.45, key_e=220.0),
        ),
        (
            "prop_bookshelf_radio_90s.glb",
            build_bookshelf_radio,
            dict(cam_loc=(1.15, -3.05, 1.45), target=(0.0, 0.0, 0.96), floor_z=0.0, wall_y=0.32, key_e=280.0),
        ),
        (
            "prop_corridor_clutter_90s.glb",
            build_corridor_clutter,
            dict(cam_loc=(1.10, -2.28, 1.15), target=(0.0, 0.0, 0.48), floor_z=0.0, wall_y=0.45, key_e=220.0),
        ),
    ]

    tmp_dir = tempfile.mkdtemp(prefix="xingfuli_f2_")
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

    # 合成 4x2 棚拍验收图 (2560 x 960)
    clear_scene()
    imgs = [load_png_rgb(p) for p in panel_paths]
    # 在每个单幅左上角加标签方便目检核对
    labels = ["1 TOFU STOVE", "2 STONE MILL", "3 TV CABINET", "4 BATH POOL", "5 SEWING MACHINE", "6 BOOKSHELF RADIO", "7 CORRIDOR CLUTTER"]
    for img_arr, lbl in zip(imgs, labels):
        fill_rect_top(img_arr, 8, 8, 12 + len(lbl) * 14, 34, [0.05, 0.05, 0.06], alpha=0.72)
        draw_text_5x7(img_arr, lbl, 14, 14, 2.2, [0.95, 0.90, 0.72], spacing=1)

    summary_img = build_summary_panel(reports, 640, 480)
    # Blender 图像行 0 在底部：bot_row 放 imgs[4..6] + summary_img，top_row 放 imgs[0..3]
    top_row = np.concatenate([imgs[0], imgs[1], imgs[2], imgs[3]], axis=1)
    bot_row = np.concatenate([imgs[4], imgs[5], imgs[6], summary_img], axis=1)
    comp = np.concatenate([bot_row, top_row], axis=0)
    # 细分隔线
    comp[478:482, :, :] = 0.06
    for cx in (640, 1280, 1920):
        comp[:, cx - 2:cx + 2, :] = 0.06

    H, W = comp.shape[:2]
    rgba = np.ones((H, W, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(comp, 0.0, 1.0)
    out_img = bpy.data.images.new("Floor2PropsPreview4x2", width=W, height=H, alpha=False)
    out_img.pixels.foreach_set(rgba.ravel())
    out_img.filepath_raw = PREVIEW_OUT
    out_img.file_format = "PNG"
    out_img.save()
    bpy.data.images.remove(out_img)

    if BRAIN_PREVIEW_OUT and os.path.abspath(BRAIN_PREVIEW_OUT) != os.path.abspath(PREVIEW_OUT):
        shutil.copy2(PREVIEW_OUT, BRAIN_PREVIEW_OUT)

    for p in panel_paths:
        try:
            os.remove(p)
        except OSError:
            pass
    try:
        os.rmdir(tmp_dir)
    except OSError:
        pass

    print(f"PREVIEW_4X2_SAVED={PREVIEW_OUT}")
    print(f"PREVIEW_4X2_COPY={BRAIN_PREVIEW_OUT}")
    print("SUMMARY_BEGIN")
    for glb_name, tris, size_b, jpeg_q, vmin, vmax, vsize in reports:
        print(
            f"  {glb_name}: {size_b/1024:.1f}KB, {tris} tris, q={jpeg_q}, "
            f"W={vsize[0]:.3f}m H={vsize[1]:.3f}m D={vsize[2]:.3f}m "
            f"[X:{vmin[0]:.3f}..{vmax[0]:.3f}, Y:{vmin[1]:.3f}..{vmax[1]:.3f}, Z:{vmin[2]:.3f}..{vmax[2]:.3f}]"
        )
    print("SUMMARY_END")


if __name__ == "__main__":
    main()

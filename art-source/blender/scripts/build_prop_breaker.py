"""90 年代中国老楼：工业灰绿铁皮配电闸刀箱（GLB + 双状态预览图）。

坐标：Blender X 右 / Y 深（正面朝 -Y）/ Z 上；导出 export_yup=True -> glTF 正面 +Z。
尺寸严格对齐 src/scene/interiorProps.ts L377-L466：
  - 主箱壳 W=0.56m, H=0.72m, D=0.20m，原点在几何中心 (0,0,0)
  - BreakerBody：铁皮箱壳、凹槽瓷质闸刀底座、紫铜刀夹、黄黑警示牌、上下镀锌穿线管与管卡
  - BreakerLeverPivot：glTF (0, -0.04, 0.11)，含连杆臂/紫铜闸刀片与红胶木握把(局部 0,0.21,0.07)
  - BreakerStatusLed：glTF (0.18, 0.25, 0.12)，独立红色自发光材质供游戏切绿灯
运行（PowerShell）：
  & "F:\\Blender\\blender-4.5.17-windows-x64\\blender.exe" -b --factory-startup -P "d:\\scare_game\\art-source\\blender\\scripts\\build_prop_breaker.py"
"""

import bpy
import bmesh
import math
import os
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.environ.get("XINGFULI_ART_ROOT", r"D:/scare_game/art-source")
BLEND_PATH = os.path.join(ROOT, "blender", "scenes", "prop_breaker_90s.blend")
GLB_PATH = os.path.join(ROOT, "exports", "prop_breaker_90s.glb")
PREVIEW = os.path.join(ROOT, "references", "prop_breaker_preview.png")
for p in (BLEND_PATH, GLB_PATH, PREVIEW):
    os.makedirs(os.path.dirname(p), exist_ok=True)

W, H, D = 0.56, 0.72, 0.20
PIVOT_GLTF = (0.0, -0.04, 0.11)
PIVOT_BL = (0.0, -0.11, -0.04)  # Blender (x, -gz, gy)
LED_BL = (0.18, -0.12, 0.25)    # glTF (0.18, 0.25, 0.12)
TEX = 512

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"


# ================================================================ noise & textures
def vnoise(n, cx, cy, rng):
    g = rng.random((cy, cx)).astype(np.float32)
    ys = np.arange(n) * cy / n
    xs = np.arange(n) * cx / n
    y0 = np.floor(ys).astype(int)
    x0 = np.floor(xs).astype(int)
    fy = ys - y0
    fx = xs - x0
    fy = (fy * fy * (3 - 2 * fy))[:, None]
    fx = (fx * fx * (3 - 2 * fx))[None, :]
    y1 = (y0 + 1) % cy
    x1 = (x0 + 1) % cx
    a, b = g[np.ix_(y0, x0)], g[np.ix_(y0, x1)]
    c, d = g[np.ix_(y1, x0)], g[np.ix_(y1, x1)]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm(n, cx, cy, octaves, rng, gain=0.5):
    s = np.zeros((n, n), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        s += vnoise(n, cx * 2 ** o, cy * 2 ** o, rng) * amp
        tot += amp
        amp *= gain
    s /= tot
    return (s - s.min()) / max(1e-6, s.max() - s.min())


def smooth(a, k=1):
    for _ in range(k):
        a = (a + np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 5.0
    return a


def mix(a, b, t):
    t = t[..., None] if np.ndim(t) == 2 else t
    return a * (1 - t) + b * t


def normal_from_height(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    nrm = np.stack([-dx, -dy, np.ones_like(h)], -1)
    nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True)
    return nrm * 0.5 + 0.5


def lines(n, count, rng, lmin, lmax, ang_lo, ang_hi, vmin=0.3):
    m = np.zeros((n, n), np.float32)
    for _ in range(count):
        r, c = rng.integers(0, n, 2)
        ang = rng.uniform(ang_lo, ang_hi)
        L = int(rng.integers(lmin, lmax))
        t = np.arange(L)
        rr = (r + t * math.sin(ang)).astype(int) % n
        cc = (c + t * math.cos(ang)).astype(int) % n
        m[rr, cc] = np.maximum(m[rr, cc], rng.uniform(vmin, 1.0))
    return m


def make_image(name, rgb, data=False):
    h, w = rgb.shape[0], rgb.shape[1]
    if rgb.ndim == 2:
        rgb = np.repeat(rgb[..., None], 3, -1)
    img = bpy.data.images.new(name, w, h, alpha=False)
    if data:
        img.colorspace_settings.name = "Non-Color"
    rgba = np.concatenate([np.clip(rgb, 0, 1), np.ones((h, w, 1), np.float32)], -1).astype(np.float32)
    img.pixels.foreach_set(rgba.ravel())
    img.update()
    img.pack()
    return img


def gen_housing_textures():
    """工业灰绿烤漆铁皮 + 底锈水渍 + 边角掉漆 + 划痕（512×512）。"""
    rng = np.random.default_rng(1998)
    n = TEX
    v = np.tile(np.linspace(0, 1, n, endpoint=False, dtype=np.float32)[:, None], (1, n))
    u = np.tile(np.linspace(0, 1, n, endpoint=False, dtype=np.float32), (n, 1))
    mott = fbm(n, 6, 6, 5, rng)
    peel = fbm(n, 18, 18, 4, rng)
    rn = fbm(n, 14, 14, 4, rng)
    hammer = fbm(n, 48, 48, 3, rng)  # 工业锤纹漆质感

    # 90年代供电工业深灰绿烤漆
    p_dark = np.array([0.21, 0.29, 0.25], np.float32)
    p_mid = np.array([0.30, 0.39, 0.35], np.float32)
    base = mix(p_dark, p_mid, np.clip(0.35 + 0.55 * mott + 0.18 * (hammer - 0.5), 0, 1))

    # 底部与四角重锈 + 竖向锈水渍
    edge_u = np.minimum(u, 1.0 - u)
    rust_bot = np.clip((0.16 - v) / 0.16 + (rn - 0.45) * 0.85, 0, 1)
    rust_edge = np.clip((0.06 - edge_u) / 0.06, 0, 1) * np.clip(rn * 1.4 - 0.35, 0, 1)
    drip = np.zeros((n, n), np.float32)
    for _ in range(30):
        c = int(rng.integers(0, n))
        r0 = int(rng.integers(int(n * 0.25), n))
        L = int(rng.integers(35, 190))
        rr = np.arange(max(0, r0 - L), r0)
        fade = np.linspace(0.0, 1.0, len(rr)) * rng.uniform(0.35, 0.85)
        drip[rr, c] = np.maximum(drip[rr, c], fade)
        drip[rr, (c + 1) % n] = np.maximum(drip[rr, (c + 1) % n], fade * 0.55)
    drip = smooth(drip, 1)
    spots = np.clip((rn - 0.78) * 5.0, 0, 1)
    rust_m = np.clip(rust_bot + rust_edge * 0.7 + drip * 0.85 + spots * 0.8, 0, 1)

    rust_c = mix(np.array([0.40, 0.16, 0.065], np.float32), np.array([0.21, 0.09, 0.045], np.float32), peel)
    chips = np.clip((peel - 0.80) * 6.0, 0, 1)
    scratch = lines(n, 45, rng, 8, 42, -1.3, 1.3, 0.25) * 0.5
    oil = np.clip((0.46 - mott) * 1.6, 0, 1) * 0.28

    base = mix(base, np.array([0.16, 0.17, 0.17], np.float32), chips * 0.85)
    base = mix(base, np.array([0.56, 0.58, 0.56], np.float32), scratch * 0.6)
    base = base * (1.0 - oil[..., None]) * (0.78 + 0.22 * np.clip(v * 2.5, 0, 1))[..., None]
    base = mix(base, rust_c, rust_m)

    rough = np.clip(0.46 + 0.12 * (hammer - 0.5) + 0.42 * rust_m + 0.12 * oil - 0.10 * scratch, 0.28, 0.97)
    height = 0.14 * hammer + 0.55 * rust_m * rn + 0.22 * chips - 0.18 * scratch
    nrm = normal_from_height(height, 2.2)

    # 磨损边角/镀锌钢贴图
    galv = mix(np.array([0.42, 0.44, 0.43], np.float32), np.array([0.58, 0.60, 0.58], np.float32), hammer)
    galv = mix(galv, rust_c, np.clip(rust_m * 0.95, 0, 1))
    return (make_image("T_Breaker_Paint_BC", base),
            make_image("T_Breaker_Paint_R", rough, True),
            make_image("T_Breaker_Paint_N", nrm, True),
            make_image("T_Breaker_Galv_BC", galv))


# 10x10 汉字点阵：配 电 总 闸 / 禁 止 合 闸
GLYPHS = {
    "配": [
        "1111101111",
        "0101000001",
        "1111100001",
        "1010101111",
        "1010101000",
        "1111101000",
        "1000101000",
        "1111101001",
        "1000101001",
        "1111101111",
    ],
    "电": [
        "0000100000",
        "0111111100",
        "0100100100",
        "0111111100",
        "0100100100",
        "0111111100",
        "0000100000",
        "0000100010",
        "0000100010",
        "0000111110",
    ],
    "总": [
        "0010001000",
        "0001010000",
        "0111111100",
        "0100000100",
        "0111111100",
        "0000000000",
        "0101001010",
        "1001000101",
        "0001000010",
        "0001111100",
    ],
    "闸": [
        "0100111110",
        "0010000010",
        "1001111010",
        "1001011010",
        "1001111010",
        "1001011010",
        "1001111010",
        "1000010010",
        "1000010010",
        "1000010110",
    ],
    "禁": [
        "0100100100",
        "1111011110",
        "0100000100",
        "1010001010",
        "0000000000",
        "0011111100",
        "0000000000",
        "1111111111",
        "0010010010",
        "0100010001",
    ],
    "止": [
        "0000100000",
        "0000100000",
        "0000100000",
        "0100111100",
        "0100100000",
        "0100100000",
        "0100100000",
        "0100100000",
        "0100100000",
        "1111111111",
    ],
    "合": [
        "0000100000",
        "0001010000",
        "0010001000",
        "0101111010",
        "1000000001",
        "0011111100",
        "0010000100",
        "0010000100",
        "0010000100",
        "0011111100",
    ],
}


def draw_glyph(img, ch, x0, y0_top, scale, col):
    rows = GLYPHS[ch]
    h = img.shape[0]
    for r, row in enumerate(rows):
        for c, bit in enumerate(row):
            if bit == "1":
                py1 = h - (y0_top + r * scale)
                py0 = py1 - scale
                px0 = x0 + c * scale
                px1 = px0 + scale
                img[max(0, py0):min(h, py1), max(0, px0):min(img.shape[1], px1)] = col


def gen_warn_plate_texture():
    """512×256 黄黑斑驳“配电总闸 / 禁止合闸”闪电警示牌。"""
    rng = np.random.default_rng(380)
    H_px, W_px = 256, 512
    yy, xx = np.mgrid[0:H_px, 0:W_px].astype(np.float32)  # y=0 bottom

    yel = np.array([0.82, 0.62, 0.12], np.float32)
    blk = np.array([0.05, 0.05, 0.045], np.float32)
    red = np.array([0.72, 0.09, 0.06], np.float32)
    img = np.broadcast_to(yel, (H_px, W_px, 3)).copy()

    # 上下黄黑斜纹警示边带
    stripe = (((xx + yy) // 18) % 2) == 0
    border = (yy < 26) | (yy >= H_px - 26)
    img[border & stripe] = blk
    # 内黑框线
    frame = ((yy >= 26) & (yy < 32)) | ((yy >= H_px - 32) & (yy < H_px - 26)) | (xx < 12) | (xx >= W_px - 12)
    img[frame] = blk

    # 左侧红色警示三角 + 黑色高压闪电
    ax, ay = 86.0, 206.0
    bx, by = 24.0, 56.0
    cx, cy = 148.0, 56.0

    def inside_tri(px, py, x1, y1, x2, y2, x3, y3):
        d1 = (px - x2) * (y1 - y2) - (x1 - x2) * (py - y2)
        d2 = (px - x3) * (y2 - y3) - (x2 - x3) * (py - y3)
        d3 = (px - x1) * (y3 - y1) - (x3 - x1) * (py - y1)
        return ((d1 <= 0) & (d2 <= 0) & (d3 <= 0)) | ((d1 >= 0) & (d2 >= 0) & (d3 >= 0))

    outer_t = inside_tri(xx, yy, ax, ay, bx, by, cx, cy)
    inner_t = inside_tri(xx, yy, 86.0, 180.0, 42.0, 70.0, 130.0, 70.0)
    img[outer_t & (~inner_t)] = red
    # 闪电（两段拼合多边形）
    bolt1 = inside_tri(xx, yy, 92.0, 166.0, 68.0, 114.0, 96.0, 118.0)
    bolt2 = inside_tri(xx, yy, 78.0, 124.0, 106.0, 120.0, 80.0, 76.0)
    img[bolt1 | bolt2] = blk

    # 右侧分割线 + “配电总闸”（黑字）+ “禁止合闸”（红字）
    img[(yy >= 122) & (yy <= 128) & (xx >= 166) & (xx <= 490)] = blk
    for i, ch in enumerate("配电总闸"):
        draw_glyph(img, ch, 182 + i * 74, 48, 6, blk)
    for i, ch in enumerate("禁止合闸"):
        draw_glyph(img, ch, 182 + i * 74, 146, 6, red)

    # 做旧：污渍 + 边角掉漆生锈 + 细刮痕
    grime = fbm(H_px, 8, 8, 4, rng)
    grime_w = np.repeat(grime, 2, axis=1)
    edge_d = np.minimum(np.minimum(xx / W_px, 1 - xx / W_px) * 2.0, np.minimum(yy / H_px, 1 - yy / H_px))
    rust_m = np.clip((0.12 - edge_d) * 5.0 + (grime_w - 0.72) * 3.0, 0, 1)
    rust_c = np.array([0.30, 0.13, 0.055], np.float32)
    img = img * (0.76 + 0.24 * grime_w)[..., None]
    img = mix(img, rust_c, rust_m * 0.85)
    return make_image("T_Breaker_WarnPlate_BC", img)


def gen_copper_bakelite_textures():
    """紫铜氧化纹理 + 红胶木做旧纹理（512×512）。"""
    rng = np.random.default_rng(909)
    n = TEX
    m1 = fbm(n, 8, 8, 4, rng)
    m2 = fbm(n, 24, 24, 3, rng)
    # 氧化紫铜 + 局部铜绿斑
    cu = mix(np.array([0.62, 0.30, 0.16], np.float32), np.array([0.36, 0.16, 0.09], np.float32), m1)
    patina = np.clip((m2 - 0.72) * 4.5, 0, 1)
    cu = mix(cu, np.array([0.22, 0.42, 0.32], np.float32), patina * 0.65)
    cu_r = np.clip(0.32 + 0.35 * m1 + 0.35 * patina, 0.22, 0.92)

    # 老式红胶木（深红褐 + 细微磨损高光斑）
    bk = mix(np.array([0.52, 0.075, 0.055], np.float32), np.array([0.74, 0.13, 0.09], np.float32), m1)
    bk = mix(bk, np.array([0.24, 0.04, 0.03], np.float32), np.clip((0.42 - m2) * 2.5, 0, 1) * 0.65)
    bk_r = np.clip(0.34 + 0.22 * m2, 0.22, 0.75)

    # 白瓷绝缘底座（泛黄釉面 + 焦痕油污）
    por = mix(np.array([0.84, 0.81, 0.72], np.float32), np.array([0.66, 0.60, 0.49], np.float32), m1)
    soot = np.clip((m2 - 0.70) * 4.0, 0, 1)
    por = mix(por, np.array([0.22, 0.18, 0.14], np.float32), soot * 0.55)
    return (make_image("T_Copper_Ox_BC", cu), make_image("T_Copper_Ox_R", cu_r, True),
            make_image("T_Bakelite_Red_BC", bk), make_image("T_Bakelite_Red_R", bk_r, True),
            make_image("T_Porcelain_BC", por))


# ================================================================ materials
def pbr(name, color=(0.5, 0.5, 0.5), rough=0.5, metal=0.0, bc=None, rimg=None, nimg=None,
        nstrength=0.6, emit=None, emit_str=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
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
    m.diffuse_color = (*color, 1.0)
    return m


# ================================================================ mesh builder
class MB:
    def __init__(self, mats, uv_scale=1.25, uv_off=(0.5, 0.5), origin=(0.0, 0.0, 0.0)):
        self.bm = bmesh.new()
        self.uvl = self.bm.loops.layers.uv.verify()
        self.lbox = self.bm.faces.layers.int.new("boxid")
        self.mats = mats
        self.uv_scale = uv_scale
        self.uv_off = uv_off
        self.origin = Vector(origin)
        self.fits = {}
        self.nbox = 0

    def mi(self, mat):
        return self.mats.index(mat)

    def box(self, x0, x1, y0, y1, z0, z1, mat, bevel=0.0, wear=None, fit=None, rot_x=0.0):
        bm = self.bm
        self.nbox += 1
        bid = self.nbox
        c = Vector(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
        hx, hy, hz = (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2
        R = Matrix.Rotation(rot_x, 3, "X")
        corners = [(-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1),
                   (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)]
        vs = [bm.verts.new(c + R @ Vector((sx * hx, sy * hy, sz * hz))) for sx, sy, sz in corners]
        idx = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        faces = []
        for f in idx:
            face = bm.faces.new([vs[i] for i in f])
            face.material_index = self.mi(mat)
            face[self.lbox] = bid
            faces.append(face)
        if fit is not None:
            self.fits[bid] = ((x0, x1, y0, y1, z0, z1), fit)
        if bevel > 0:
            edges = list({e for f in faces for e in f.edges})
            bmesh.ops.bevel(bm, geom=edges, offset=bevel, offset_type="OFFSET", segments=1,
                            profile=0.5, affect="EDGES", clamp_overlap=True,
                            material=self.mi(wear) if wear is not None else -1)
        return bid

    def cyl(self, center, axis, radius, length, mat, segs=10, r2=None):
        bm = self.bm
        rot = {"z": Matrix.Identity(4),
               "x": Matrix.Rotation(math.pi / 2, 4, "Y"),
               "y": Matrix.Rotation(math.pi / 2, 4, "X")}[axis]
        mtx = Matrix.Translation(Vector(center)) @ rot
        res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs,
                                    radius1=radius, radius2=radius if r2 is None else r2,
                                    depth=length, matrix=mtx)
        self.nbox += 1
        for f in {f for v in res["verts"] for f in v.link_faces}:
            f.material_index = self.mi(mat)
            f[self.lbox] = self.nbox
            f.smooth = len(f.verts) == 4

    def finish(self, name):
        bm = self.bm
        bm.normal_update()
        S = self.uv_scale
        u0, v0 = self.uv_off
        for f in bm.faces:
            n = f.normal
            ax = max(range(3), key=lambda i: abs(n[i]))
            fit = self.fits.get(f[self.lbox])
            for lp in f.loops:
                co = lp.vert.co
                if fit:
                    (x0, x1, y0, y1, z0, z1), (fu0, fu1, fv0, fv1) = fit
                    if ax == 1:
                        a, b = (co.x - x0) / max(1e-6, x1 - x0), (co.z - z0) / max(1e-6, z1 - z0)
                    elif ax == 0:
                        a, b = (co.y - y0) / max(1e-6, y1 - y0), (co.z - z0) / max(1e-6, z1 - z0)
                    else:
                        a, b = (co.x - x0) / max(1e-6, x1 - x0), (co.y - y0) / max(1e-6, y1 - y0)
                    lp[self.uvl].uv = (fu0 + a * (fu1 - fu0), fv0 + b * (fv1 - fv0))
                    continue
                w = co + self.origin
                if ax == 0:
                    a, b = w.y, w.z
                elif ax == 1:
                    a, b = w.x, w.z
                else:
                    a, b = w.x, w.y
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
        scene.collection.objects.link(obj)
        return obj


# ================================================================ build breaker
def build_breaker():
    p_bc, p_r, p_n, g_bc = gen_housing_textures()
    w_bc = gen_warn_plate_texture()
    cu_bc, cu_r, bk_bc, bk_r, por_bc = gen_copper_bakelite_textures()

    m_paint = pbr("M_Breaker_Paint", (0.28, 0.36, 0.32), 0.54, 0.25, p_bc, p_r, p_n, 0.65)
    m_galv = pbr("M_Breaker_Galv", (0.48, 0.50, 0.49), 0.48, 0.78, g_bc, p_r, p_n, 0.45)
    m_dark = pbr("M_Breaker_DarkIron", (0.12, 0.13, 0.13), 0.52, 0.72)
    m_warn = pbr("M_Breaker_WarnPlate", (0.8, 0.62, 0.15), 0.50, 0.10, w_bc)
    m_porc = pbr("M_Breaker_Porcelain", (0.80, 0.77, 0.68), 0.28, 0.0, por_bc)
    m_copper = pbr("M_Breaker_Copper", (0.55, 0.26, 0.14), 0.40, 0.88, cu_bc, cu_r)
    m_bakelite = pbr("M_Breaker_BakeliteRed", (0.64, 0.10, 0.07), 0.36, 0.08, bk_bc, bk_r)
    m_wire_r = pbr("M_Breaker_WireRed", (0.48, 0.09, 0.07), 0.62, 0.0)
    m_wire_b = pbr("M_Breaker_WireBlack", (0.07, 0.07, 0.075), 0.68, 0.0)
    m_led = pbr("M_Breaker_StatusLed", (0.98, 0.12, 0.08), 0.20, 0.05,
                emit=(1.0, 0.08, 0.05), emit_str=2.2)

    body_mats = [m_paint, m_galv, m_dark, m_warn, m_porc, m_copper, m_wire_r, m_wire_b]
    b = MB(body_mats, uv_scale=1.35, uv_off=(0.5, 0.5))

    # --- 1. 主箱壳 W=0.56 (-0.28..0.28), H=0.72 (-0.36..0.36), D=0.20 (-0.10..0.10)
    # 正面中下段留深凹闸刀腔 x∈[-0.185, 0.185], z∈[-0.275, 0.185], 腔背在 y=+0.025 (glTF z=-0.025)
    # 使拉杆合闸(-0.78 rad)时红胶木握把与铜刀片完全落入凹槽且不穿模！
    b.box(-0.28, 0.28, 0.025, 0.10, -0.36, 0.36, m_paint, 0.005, m_galv)     # 后主体箱壳
    b.box(-0.28, -0.185, -0.10, 0.025, -0.36, 0.36, m_paint, 0.004, m_galv)  # 左侧折边厚柱
    b.box(0.185, 0.28, -0.10, 0.025, -0.36, 0.36, m_paint, 0.004, m_galv)    # 右侧折边厚柱
    b.box(-0.185, 0.185, -0.10, 0.025, 0.185, 0.36, m_paint, 0.004, m_galv)  # 顶部铭牌/指示灯额板
    b.box(-0.185, 0.185, -0.10, 0.025, -0.36, -0.275, m_paint, 0.004, m_galv)  # 底部折边门槛
    # 冲压折边前框压条
    b.box(-0.28, 0.28, -0.104, -0.096, 0.340, 0.360, m_paint)
    b.box(-0.28, 0.28, -0.104, -0.096, -0.360, -0.340, m_paint)
    b.box(-0.28, -0.260, -0.104, -0.096, -0.340, 0.340, m_paint)
    b.box(0.260, 0.28, -0.104, -0.096, -0.340, 0.340, m_paint)
    # 前面板铆钉/六角螺钉
    for rx in (-0.235, 0.235):
        for rz in (-0.315, -0.04, 0.315):
            b.cyl((rx, -0.105, rz), "y", 0.009, 0.008, m_galv, 6)
    # 凹腔暗铁内衬边
    b.box(-0.185, 0.185, 0.015, 0.025, -0.275, 0.185, m_dark)

    # --- 2. 上下明装镀锌穿线铁管 + 螺母锁紧环 + 管卡抱箍（对齐 interiorProps x=±0.14, glTF z=-0.02 -> y=+0.02）
    for side, z0, z1, zc_pipe in ((-1, 0.36, 0.72, 0.54), (1, -0.72, -0.36, -0.54)):
        px = side * 0.14
        py = 0.02
        b.cyl((px, py, zc_pipe), "z", 0.024, 0.36, m_galv, 10)
        # 进箱丝扣锁母
        b.cyl((px, py, z0 if side < 0 else z1), "z", 0.036, 0.028, m_dark, 6)
        # 管卡抱箍 + 固定耳片
        for cz in ((0.48, 0.65) if side < 0 else (-0.48, -0.65)):
            b.cyl((px, py, cz), "z", 0.030, 0.024, m_dark, 8)
            b.box(px - 0.052, px + 0.052, py + 0.018, py + 0.032, cz - 0.012, cz + 0.012, m_dark)
    # 侧面金属敲落孔盖
    for sx in (-0.282, 0.282):
        b.cyl((sx, 0.01, -0.14), "x", 0.022, 0.008, m_galv, 8)

    # --- 3. 顶部黄黑斑驳“配电总闸/禁止合闸”警示牌 + 右上指示灯金属灯座圈
    b.box(-0.245, 0.115, -0.109, -0.100, 0.198, 0.304, m_warn, fit=(0.0, 1.0, 0.0, 1.0))
    for rx in (-0.233, 0.103):
        for rz in (0.210, 0.292):
            b.box(rx - 0.004, rx + 0.004, -0.113, -0.109, rz - 0.004, rz + 0.004, m_galv)
    # 指示灯底座护圈（围绕 BreakerStatusLed at x=0.18, y=-0.12, z=0.25）
    b.cyl((0.18, -0.108, 0.25), "y", 0.044, 0.018, m_dark, 10)
    b.cyl((0.18, -0.118, 0.25), "y", 0.038, 0.010, m_galv, 10)

    # --- 4. 正面凹槽瓷质闸刀底座 + 紫铜刀夹 + 铰链支座 + 老式进出导线
    # 白瓷绝缘主底板（位于凹腔内 y=-0.025..+0.015）
    b.box(-0.155, 0.155, -0.022, 0.015, -0.235, 0.145, m_porc, 0.005)
    # 中央陶瓷隔弧立筋（防双极拉弧）
    b.box(-0.012, 0.012, -0.058, -0.022, -0.17, 0.125, m_porc)
    # 四角瓷座铜螺钉
    for rx in (-0.132, 0.132):
        for rz in (-0.212, 0.122):
            b.box(rx - 0.007, rx + 0.007, -0.029, -0.022, rz - 0.007, rz + 0.007, m_copper)

    for px in (-0.08, 0.08):
        # 上部紫铜 U 型弹性刀夹（接收合闸铜刀片：world z≈0.02 -> y≈-0.02..-0.075, z≈0.04..0.11）
        b.box(px - 0.022, px + 0.022, -0.036, -0.020, 0.042, 0.112, m_copper)
        b.box(px - 0.020, px - 0.011, -0.076, -0.034, 0.045, 0.105, m_copper)  # 左夹片
        b.box(px + 0.011, px + 0.020, -0.076, -0.034, 0.045, 0.105, m_copper)  # 右夹片
        b.cyl((px, -0.032, 0.118), "y", 0.010, 0.016, m_copper, 6)            # 上接线柱螺母

        # 下部闸刀铰链紫铜支座（机械支撑 BreakerLeverPivot at y=-0.11, z=-0.04）
        b.box(px - 0.022, px + 0.022, -0.055, -0.020, -0.072, -0.010, m_copper)
        b.box(px - 0.021, px - 0.012, -0.118, -0.050, -0.062, -0.018, m_copper)
        b.box(px + 0.012, px + 0.021, -0.118, -0.050, -0.062, -0.018, m_copper)
        b.cyl((px, -0.110, -0.040), "x", 0.008, 0.048, m_galv, 6)              # 铰链转轴销

        # 下部陶瓷熔丝座 + 铜接线柱 + 老式橡胶绝缘导线
        b.box(px - 0.024, px + 0.024, -0.048, -0.022, -0.195, -0.125, m_porc)
        b.box(px - 0.016, px + 0.016, -0.054, -0.046, -0.185, -0.135, m_copper)
        wire_m = m_wire_r if px < 0 else m_wire_b
        b.cyl((px, -0.036, -0.232), "z", 0.009, 0.085, wire_m, 6)
        b.cyl((px, -0.036, -0.102), "z", 0.008, 0.062, wire_m, 6)

    body = b.finish("BreakerBody")

    # --- 5. BreakerLeverPivot（glTF 0,-0.04,0.11 -> Blender 0,-0.11,-0.04）
    piv = bpy.data.objects.new("BreakerLeverPivot", None)
    piv.empty_display_type = "ARROWS"
    piv.empty_display_size = 0.12
    piv.location = PIVOT_BL
    scene.collection.objects.link(piv)

    # 枢轴局部坐标：glTF (0, +0.21, +0.07) -> Blender (0, -0.07, +0.21)
    # 绕 Blender X 轴旋转（export_yup=True 保持 X 轴旋转方向一致！验证：glTF +X = Blender +X）
    lm = MB([m_galv, m_copper, m_bakelite, m_dark], uv_scale=2.0, origin=PIVOT_BL)
    for px in (-0.08, 0.08):
        # 紫铜闸刀片（从枢轴向上微向内伸展，合闸 -0.75 时插入上部 U 型紫铜刀夹）
        lm.box(px - 0.0055, px + 0.0055, -0.022, 0.014, -0.008, 0.145, m_copper)
        # 镀锌双连杆臂（从枢轴连至红胶木横握把中心 (0, -0.07, +0.21)）
        lm.box(px - 0.011, px + 0.011, -0.064, -0.036, 0.010, 0.218, m_galv)
        # 枢轴底部转向连接耳
        lm.box(px - 0.011, px + 0.011, -0.064, 0.014, -0.012, 0.022, m_galv)
        # 握把端头金属箍套
        lm.cyl((px, -0.07, 0.21), "x", 0.019, 0.026, m_dark, 8)
    # 绝缘纤维横拉杆（串联双极铜刀）
    lm.box(-0.10, 0.10, -0.038, -0.014, 0.115, 0.140, m_dark)
    # 经典老式红胶木横握把（精确居中在枢轴局部 glTF (0, 0.21, 0.07) -> Blender (0, -0.07, 0.21)）
    lm.cyl((0.0, -0.07, 0.21), "x", 0.027, 0.26, m_bakelite, 12)
    for ex in (-0.132, 0.132):
        lm.cyl((ex, -0.07, 0.21), "x", 0.031, 0.018, m_bakelite, 12)
    lever_mesh = lm.finish("BreakerLever")
    lever_mesh.parent = piv

    # --- 6. BreakerStatusLed（独立节点，glTF (0.18, 0.25, 0.12) -> Blender (0.18, -0.12, 0.25)）
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=0.034)
    for v in bm.verts:
        if v.co.y > 0.01:
            v.co.y = 0.01
    for f in bm.faces:
        f.smooth = True
    led_me = bpy.data.meshes.new("BreakerStatusLed")
    bm.to_mesh(led_me)
    bm.free()
    led_me.materials.append(m_led)
    led_obj = bpy.data.objects.new("BreakerStatusLed", led_me)
    led_obj.location = LED_BL
    scene.collection.objects.link(led_obj)

    return [body, piv, lever_mesh, led_obj], m_led


# ================================================================ export
def tri_count(objs):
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


def export_glb(objs, path, quality=84):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    kw = dict(filepath=path, export_format="GLB", use_selection=True, export_yup=True,
              export_apply=True, export_cameras=False, export_lights=False,
              export_image_format="JPEG", export_materials="EXPORT")
    try:
        bpy.ops.export_scene.gltf(export_image_quality=quality, **kw)
    except TypeError:
        bpy.ops.export_scene.gltf(**kw)
    return os.path.getsize(path)


objs, led_mat = build_breaker()
# 导出前默认拉杆为断电朝下（+0.85 rad），符合 interiorProps.ts 初始状态
piv_off = bpy.data.objects["BreakerLeverPivot"]
piv_off.rotation_euler.x = 0.85
tris = tri_count(objs)
q = 84
size = export_glb(objs, GLB_PATH, q)
while size > 600 * 1024 and q > 42:
    q -= 10
    size = export_glb(objs, GLB_PATH, q)
print(f"GLB_REPORT prop_breaker_90s.glb tris={tris} size={size / 1024:.1f}KB jpegq={q}")

# ================================================================ preview scene (双状态并排)
# 左：OFF 断电（拉杆 +0.85 向下 + 红灯）  右：ON 合闸（拉杆 -0.75 向上 + 绿灯）
def clone_breaker(src_objs, dx, angle_x, green_led=False):
    mapping = {}
    clones = []
    for o in src_objs:
        c = o.copy()
        if o.data:
            c.data = o.data.copy()
        c.name = "ON_" + o.name
        scene.collection.objects.link(c)
        mapping[o] = c
        clones.append(c)
    for o, c in mapping.items():
        if o.parent in mapping:
            c.parent = mapping[o.parent]
        else:
            c.location.x += dx
    mapping[piv_off].rotation_euler.x = angle_x
    if green_led:
        gm = led_mat.copy()
        gm.name = "M_Breaker_StatusLed_Green"
        bsdf = gm.node_tree.nodes["Principled BSDF"]
        bsdf.inputs["Base Color"].default_value = (0.06, 0.84, 0.34, 1.0)
        bsdf.inputs["Emission Color"].default_value = (0.04, 0.78, 0.28, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 2.2
        led_clone = mapping[bpy.data.objects["BreakerStatusLed"]]
        led_clone.data.materials[0] = gm
    return clones


for o in objs:
    if o.parent is None:
        o.location.x -= 0.46
clone_breaker(objs, 0.92, -0.75, green_led=True)

# 90年代老楼混凝土绿墙裙背景墙
wall_lo = pbr("M_PV_WallGreen", (0.26, 0.34, 0.28), 0.86)
wall_hi = pbr("M_PV_WallPlaster", (0.58, 0.55, 0.47), 0.92)
wm = MB([wall_lo, wall_hi])
wm.box(-3.0, 3.0, 0.10, 0.16, -1.6, -0.18, wall_lo)
wm.box(-3.0, 3.0, 0.10, 0.16, -0.18, 1.6, wall_hi)
wm.finish("PREVIEW_Wall")

for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
    try:
        scene.render.engine = eng
        break
    except TypeError:
        pass
scene.render.resolution_x, scene.render.resolution_y = 1280, 720
scene.render.image_settings.file_format = "PNG"
try:
    scene.eevee.taa_render_samples = 64
    scene.eevee.use_shadows = True
except Exception:
    pass
scene.view_settings.view_transform = "AgX"
looks = [i.identifier for i in scene.view_settings.bl_rna.properties["look"].enum_items]
scene.view_settings.look = "AgX - Medium High Contrast" if "AgX - Medium High Contrast" in looks else "None"

world = bpy.data.worlds.new("PreviewWorld")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.015, 0.013, 0.010, 1)
scene.world = world


def add_light(name, kind, loc, energy, color, size=0.2, rot=None):
    ld = bpy.data.lights.new(name, kind)
    ld.energy = energy
    ld.color = color
    if hasattr(ld, "shadow_soft_size"):
        ld.shadow_soft_size = size
    if kind == "AREA":
        ld.size = size
    ob = bpy.data.objects.new(name, ld)
    ob.location = loc
    if rot:
        ob.rotation_euler = rot
    scene.collection.objects.link(ob)


TUNG = (1.0, 0.72, 0.42)
add_light("L_Key", "AREA", (-1.1, -1.7, 0.95), 95, TUNG, 0.8, (math.radians(62), 0, math.radians(-30)))
add_light("L_Fill", "AREA", (1.3, -1.6, 0.5), 40, (0.72, 0.82, 1.0), 1.0, (math.radians(72), 0, math.radians(35)))
add_light("L_Cavity", "POINT", (0.0, -0.75, 0.05), 14, TUNG, 0.25)
add_light("L_RedGlow", "POINT", (-0.46 + 0.18, -0.18, 0.25), 0.9, (1.0, 0.12, 0.06), 0.04)
add_light("L_GreenGlow", "POINT", (0.46 + 0.18, -0.18, 0.25), 0.9, (0.08, 0.95, 0.35), 0.04)

cam_d = bpy.data.cameras.new("PreviewCam")
cam_d.lens = 40
cam = bpy.data.objects.new("PreviewCam", cam_d)
scene.collection.objects.link(cam)
scene.camera = cam
cam.location = (0.28, -2.05, 0.16)
cam.rotation_euler = (Vector((0.0, 0.0, 0.0)) - cam.location).to_track_quat("-Z", "Y").to_euler()

scene.render.filepath = PREVIEW
bpy.ops.render.render(write_still=True)

bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH, compress=True)
print("BREAKER_OK", PREVIEW)

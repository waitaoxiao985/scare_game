"""90 年代中国老楼：中空可躲藏 木百叶大衣柜 + 走廊铁皮储物柜（两套 GLB + 预览）。

坐标：Blender X 右 / Y 深（正面朝 -Y）/ Z 上；导出 export_yup=True -> glTF 正面 +Z。
尺寸严格对齐 src/scene/interiorProps.ts：W=1.04 H=2.08 D=0.68，原点地面正中。
节点：WardrobeBody / LeftDoorPivot(glTF -0.47,0.10,0.32) / RightDoorPivot(+0.47,0.10,0.32)
运行（PowerShell）：
  & "F:\\Blender\\blender-4.5.17-windows-x64\\blender.exe" -b --factory-startup -P "d:\\scare_game\\art-source\\blender\\scripts\\build_prop_wardrobe.py"
贴图全部 numpy 程序化生成（无 PIL），pack 进 .blend，GLB 内以 JPEG 嵌入。
"""

import bpy
import bmesh
import math
import os
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.environ.get("XINGFULI_ART_ROOT", r"D:/scare_game/art-source")
BLEND_PATH = os.path.join(ROOT, "blender", "scenes", "prop_wardrobe_90s.blend")
GLB_WOOD = os.path.join(ROOT, "exports", "prop_wardrobe_wood.glb")
GLB_IRON = os.path.join(ROOT, "exports", "prop_locker_iron.glb")
PREVIEW = os.path.join(ROOT, "references", "prop_wardrobe_preview.png")
for p in (BLEND_PATH, GLB_WOOD, PREVIEW):
    os.makedirs(os.path.dirname(p), exist_ok=True)

W, H, D = 1.04, 2.08, 0.68
PIVOT_X, PIVOT_Z, PIVOT_Y = 0.47, 0.10, -0.32  # Blender coords (glTF z=+0.32 -> Blender y=-0.32)
TEX = 512

# ---------------------------------------------------------------- clean scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"

# ================================================================ textures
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
    a = g[np.ix_(y0, x0)]
    b = g[np.ix_(y0, x1)]
    c = g[np.ix_(y1, x0)]
    d = g[np.ix_(y1, x1)]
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


def lines(n, count, rng, lmin, lmax, ang_lo, ang_hi, vmin=0.4):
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


def make_image(name, rgb, data=False):
    n0, n1 = rgb.shape[0], rgb.shape[1]
    if rgb.ndim == 2:
        rgb = np.repeat(rgb[..., None], 3, -1)
    img = bpy.data.images.new(name, n1, n0, alpha=False)
    if data:
        img.colorspace_settings.name = "Non-Color"
    rgba = np.concatenate([np.clip(rgb, 0, 1), np.ones((n0, n1, 1), np.float32)], -1).astype(np.float32)
    img.pixels.foreach_set(rgba.ravel())
    img.update()
    img.pack()
    return img


def gen_wood_textures():
    rng = np.random.default_rng(1999)
    n = TEX
    u = np.tile(np.linspace(0, 1, n, endpoint=False, dtype=np.float32), (n, 1))
    warp = fbm(n, 6, 1, 4, rng)
    rings = u * 26.0 + warp * 1.6
    ring = 0.5 + 0.5 * np.sin(rings * 2 * math.pi)
    ring = ring ** 3
    fiber = fbm(n, 160, 3, 3, rng)
    pores = fbm(n, 256, 8, 2, rng)
    blot = fbm(n, 4, 4, 4, rng)
    scratch = lines(n, 24, rng, 10, 55, -0.35, 0.35, 0.25) * 0.45
    dark = np.array([0.15, 0.068, 0.036], np.float32)
    mid = np.array([0.29, 0.135, 0.070], np.float32)
    lite = np.array([0.40, 0.215, 0.115], np.float32)
    t = np.clip(0.25 + 0.45 * ring + 0.35 * (fiber - 0.5) + 0.25 * (blot - 0.5), 0, 1)
    base = mix(mix(dark, mid, np.clip(t * 1.4, 0, 1)), lite, np.clip(t * 1.6 - 0.9, 0, 1))
    grime = np.clip((0.55 - blot) * 1.2, 0, 1) * 0.35
    base = base * (1 - grime[..., None])
    base = mix(base, np.array([0.48, 0.36, 0.24], np.float32), scratch * 0.40)
    rough = np.clip(0.42 + 0.18 * (1 - ring) + 0.14 * (pores - 0.5) + 0.22 * scratch + 0.16 * grime, 0.28, 0.94)
    height = 0.50 * ring + 0.35 * fiber + 0.20 * pores - 0.35 * scratch
    nrm = normal_from_height(height, 1.8)
    # worn edge (磨白掉漆)：浅色裸木 + 残漆斑
    chip = fbm(n, 12, 12, 4, rng)
    bare = mix(np.array([0.70, 0.55, 0.38], np.float32), np.array([0.82, 0.70, 0.52], np.float32), fiber)
    worn = mix(base * 1.2, bare * 0.85, np.clip((chip - 0.55) * 3.0, 0, 1))
    worn = worn * (0.85 + 0.15 * pores[..., None])
    worn_r = np.clip(0.72 + 0.15 * (chip - 0.5), 0.4, 0.95)
    return (make_image("T_Wood_Walnut_BC", base), make_image("T_Wood_Walnut_R", rough, True),
            make_image("T_Wood_Walnut_N", nrm, True), make_image("T_Wood_Worn_BC", worn),
            make_image("T_Wood_Worn_R", worn_r, True))


def gen_iron_textures():
    rng = np.random.default_rng(404)
    n = TEX
    v = np.tile(np.linspace(0, 1, n, endpoint=False, dtype=np.float32)[:, None], (1, n))  # row0 = bottom
    u = np.tile(np.linspace(0, 1, n, endpoint=False, dtype=np.float32), (n, 1))
    mott = fbm(n, 6, 6, 5, rng)
    peel = fbm(n, 24, 24, 3, rng)
    rn = fbm(n, 20, 20, 4, rng)
    paint = np.array([0.36, 0.45, 0.41], np.float32)
    paint_fade = np.array([0.50, 0.57, 0.52], np.float32)
    base = mix(paint, paint_fade, np.clip(mott * 1.2 - 0.3, 0, 1) * 0.6)
    # 底部锈蚀带 + 四角加重
    corner = np.exp(-((u - 0.25) / 0.035) ** 2) + np.exp(-((u - 0.75) / 0.035) ** 2)
    rust_m = np.clip((0.10 - v) / 0.10 + (rn - 0.5) * 0.9 + corner * np.clip(0.22 - v, 0, 1) * 4.0, 0, 1)
    # 锈水流痕（自上往下）
    drip = np.zeros((n, n), np.float32)
    for _ in range(26):
        c = int(rng.integers(0, n))
        r0 = int(rng.integers(int(n * 0.15), n))
        L = int(rng.integers(30, 160))
        rr = np.arange(max(0, r0 - L), r0)
        fade = np.linspace(0.0, 1.0, len(rr)) * rng.uniform(0.3, 0.8)
        drip[rr, c] = np.maximum(drip[rr, c], fade)
        drip[rr, (c + 1) % n] = np.maximum(drip[rr, (c + 1) % n], fade * 0.6)
    drip = smooth(drip, 1)
    spots = np.clip((rn - 0.80) * 6.0, 0, 1)
    rust_m = np.clip(rust_m + drip * 0.9 + spots, 0, 1)
    rust_c = mix(np.array([0.38, 0.17, 0.07], np.float32), np.array([0.22, 0.10, 0.05], np.float32), peel)
    chips = np.clip((peel - 0.80) * 5.5, 0, 1) * np.clip(1.2 - v * 0.75, 0, 1)
    scratch = lines(n, 48, rng, 6, 34, -1.4, 1.4, 0.25) * 0.45
    base = mix(base, np.array([0.18, 0.19, 0.19], np.float32), chips)
    base = mix(base, np.array([0.58, 0.60, 0.56], np.float32), scratch * 0.55)
    base = base * (0.80 + 0.20 * np.clip(v * 3.0, 0, 1))[..., None]  # 下部积灰发暗
    base = mix(base, rust_c, rust_m)
    rough = np.clip(0.48 + 0.14 * (mott - 0.5) + 0.42 * rust_m + 0.08 * scratch, 0.30, 0.97)
    orange = fbm(n, 128, 128, 2, rng)
    height = 0.10 * orange + 0.55 * rust_m * rn + 0.22 * chips - 0.16 * scratch
    nrm = normal_from_height(height, 2.0)
    steel = mix(np.array([0.30, 0.31, 0.31], np.float32), np.array([0.45, 0.45, 0.44], np.float32), mott)
    steel = mix(steel, np.array([0.70, 0.70, 0.68], np.float32), scratch)
    steel = mix(steel, rust_c, np.clip(rust_m * 1.2, 0, 1))
    return (make_image("T_Iron_Paint_BC", base), make_image("T_Iron_Paint_R", rough, True),
            make_image("T_Iron_Paint_N", nrm, True), make_image("T_Iron_Scuffed_BC", steel))


SEG = {"0": "abcdef", "4": "bcfg", "5": "acdfg", "7": "abc"}


def gen_plate_texture():
    """256x256：上半 404，下半 405（白搪瓷铁牌 + 红边 + 黑字）。"""
    rng = np.random.default_rng(7)
    n = 256
    img = np.ones((n, n, 3), np.float32) * np.array([0.86, 0.83, 0.72], np.float32)
    img *= (0.88 + 0.12 * fbm(n, 8, 8, 3, rng))[..., None]

    def rect(x0, y0, x1, y1, col):
        img[int(y0):int(y1), int(x0):int(x1)] = col

    red = np.array([0.55, 0.08, 0.06], np.float32)
    ink = np.array([0.06, 0.05, 0.05], np.float32)
    for half, text in ((1, "404"), (0, "405")):
        oy = half * 128
        rect(6, oy + 6, 250, oy + 12, red)
        rect(6, oy + 116, 250, oy + 122, red)
        rect(6, oy + 6, 12, oy + 122, red)
        rect(244, oy + 6, 250, oy + 122, red)
        for i, ch in enumerate(text):
            x = 40 + i * 64
            y = oy + 22
            w, h, t = 40, 84, 9
            segs = SEG[ch]
            if "a" in segs: rect(x, y + h - t, x + w, y + h, ink)
            if "g" in segs: rect(x, y + h / 2 - t / 2, x + w, y + h / 2 + t / 2, ink)
            if "d" in segs: rect(x, y, x + w, y + t, ink)
            if "f" in segs: rect(x, y + h / 2, x + t, y + h, ink)
            if "b" in segs: rect(x + w - t, y + h / 2, x + w, y + h, ink)
            if "e" in segs: rect(x, y, x + t, y + h / 2, ink)
            if "c" in segs: rect(x + w - t, y, x + w, y + h / 2, ink)
    rust = np.clip((fbm(n, 10, 10, 4, rng) - 0.72) * 4, 0, 1)
    img = mix(img, np.array([0.35, 0.18, 0.08], np.float32), rust)
    return make_image("T_NumberPlate_BC", img)


# ================================================================ materials
def pbr(name, color=(0.5, 0.5, 0.5), rough=0.6, metal=0.0, bc=None, rimg=None, nimg=None,
        nstrength=0.6, tint=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    x = -700
    if bc is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bc
        t.location = (x, 300)
        if tint is not None:
            mx = nt.nodes.new("ShaderNodeMix")
            mx.data_type = "RGBA"
            mx.blend_type = "MULTIPLY"
            mx.inputs["Factor"].default_value = 1.0
            mx.inputs[7].default_value = (*tint, 1.0)
            mx.location = (-300, 300)
            nt.links.new(t.outputs["Color"], mx.inputs[6])
            nt.links.new(mx.outputs[2], bsdf.inputs["Base Color"])
        else:
            nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
    if rimg is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = rimg
        t.location = (x, 0)
        nt.links.new(t.outputs["Color"], bsdf.inputs["Roughness"])
    if nimg is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = nimg
        t.location = (x, -300)
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = nstrength
        nm.location = (-300, -300)
        nt.links.new(t.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    m.diffuse_color = (*color, 1.0)
    return m


# ================================================================ mesh builder
class MB:
    """单个 bmesh 内累积盒体/圆柱；世界盒投影 UV（木纹方向可切换）；倒角面可指定磨损材质。"""

    def __init__(self, mats, uv_scale=1.0, uv_off=(0.0, 0.0), origin=(0.0, 0.0, 0.0)):
        self.bm = bmesh.new()
        self.uvl = self.bm.loops.layers.uv.verify()
        self.lmode = self.bm.faces.layers.int.new("uvmode")
        self.lbox = self.bm.faces.layers.int.new("boxid")
        self.mats = mats
        self.uv_scale = uv_scale
        self.uv_off = uv_off
        self.origin = Vector(origin)
        self.fits = {}
        self.nbox = 0

    def mi(self, mat):
        return self.mats.index(mat)

    def box(self, x0, x1, y0, y1, z0, z1, mat, bevel=0.0, wear=None, grain="v", fit=None, rot_x=0.0):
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
        mode = {"v": 0, "h": 1}[grain] if fit is None else 2
        faces = []
        for f in idx:
            face = bm.faces.new([vs[i] for i in f])
            face.material_index = self.mi(mat)
            face[self.lmode] = mode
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

    def cyl(self, center, axis, radius, length, mat, segs=10):
        bm = self.bm
        rot = {"z": Matrix.Identity(4), "x": Matrix.Rotation(math.pi / 2, 4, "Y"),
               "y": Matrix.Rotation(math.pi / 2, 4, "X")}[axis]
        mtx = Matrix.Translation(Vector(center)) @ rot
        res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs,
                                    radius1=radius, radius2=radius, depth=length, matrix=mtx)
        self.nbox += 1
        fs = {f for v in res["verts"] for f in v.link_faces}
        for f in fs:
            f.material_index = self.mi(mat)
            f[self.lmode] = 1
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
            mode = f[self.lmode]
            fit = self.fits.get(f[self.lbox]) if mode == 2 else None
            for lp in f.loops:
                co = lp.vert.co
                if fit:
                    (x0, x1, y0, y1, z0, z1), (fu0, fu1, fv0, fv1) = fit
                    if ax == 1:
                        a, b = (co.x - x0) / (x1 - x0), (co.z - z0) / (z1 - z0)
                    elif ax == 0:
                        a, b = (co.y - y0) / (y1 - y0), (co.z - z0) / (z1 - z0)
                    else:
                        a, b = (co.x - x0) / (x1 - x0), (co.y - y0) / (y1 - y0)
                    lp[self.uvl].uv = (fu0 + a * (fu1 - fu0), fv0 + b * (fv1 - fv0))
                    continue
                w = co + self.origin
                if ax == 0:
                    a, b = w.y, w.z
                elif ax == 1:
                    a, b = w.x, w.z
                else:
                    a, b = w.x, w.y
                if mode == 1:
                    a, b = b, a
                lp[self.uvl].uv = (a * S + u0, b * S + v0)
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        for an in ("uvmode", "boxid"):
            at = me.attributes.get(an)
            if at:
                me.attributes.remove(at)
        for m in self.mats:
            me.materials.append(m)
        obj = bpy.data.objects.new(name, me)
        scene.collection.objects.link(obj)
        return obj


def span(dir_, a, b):
    """门板局部 x 区间映射（左门向 +x 延伸，右门向 -x 延伸）。"""
    return (a, b) if dir_ > 0 else (-b, -a)


def make_pivot(name, side):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = "ARROWS"
    e.empty_display_size = 0.15
    e.location = (side * PIVOT_X, PIVOT_Y, PIVOT_Z)
    scene.collection.objects.link(e)
    return e


# ================================================================ WOOD WARDROBE
def build_wood():
    bc, r, nimg, wbc, wr = gen_wood_textures()
    walnut = pbr("M_Wood_Walnut", (0.35, 0.17, 0.08), 0.6, 0.0, bc, r, nimg, 0.5)
    worn = pbr("M_Wood_WornEdge", (0.7, 0.55, 0.38), 0.75, 0.0, wbc, wr, nimg, 0.5)
    inner = pbr("M_Wood_Interior", (0.1, 0.06, 0.04), 0.9, 0.0, bc, None, None, tint=(0.32, 0.28, 0.26))
    brass = pbr("M_Brass_Tarnished", (0.62, 0.47, 0.22), 0.38, 0.85)
    keyhole = pbr("M_Keyhole_Black", (0.02, 0.018, 0.015), 0.7, 0.3)
    mats = [walnut, worn, inner, brass, keyhole]

    b = MB(mats, uv_scale=0.9)
    # 底座 + 踢脚
    b.box(-0.50, 0.50, -0.30, 0.32, 0.0, 0.085, walnut, 0.004, worn, "h")
    b.box(-0.51, 0.51, -0.33, -0.30, 0.0, 0.088, walnut, 0.008, worn, "h")
    # 左右侧板
    b.box(-0.52, -0.465, -0.30, 0.33, 0.085, 1.985, walnut, 0.005, worn)
    b.box(0.465, 0.52, -0.30, 0.33, 0.085, 1.985, walnut, 0.005, worn)
    # 内壁贴面（暗木，侧板内侧）
    b.box(-0.465, -0.455, -0.29, 0.305, 0.10, 1.965, inner)
    b.box(0.455, 0.465, -0.29, 0.305, 0.10, 1.965, inner)
    # 背板 / 底板 / 顶板
    b.box(-0.465, 0.465, 0.305, 0.33, 0.085, 1.985, inner)
    b.box(-0.465, 0.465, -0.30, 0.305, 0.085, 0.10, inner, grain="h")
    b.box(-0.465, 0.465, -0.30, 0.305, 1.965, 1.985, inner, grain="h")
    # 门洞上下横档
    b.box(-0.465, 0.465, -0.33, -0.30, 1.962, 1.985, walnut, 0.003, worn, "h")
    b.box(-0.465, 0.465, -0.33, -0.30, 0.085, 0.098, walnut, 0.002, worn, "h")
    # 阶梯线脚顶冠：腰线 - 凹槽 - 顶盖 + 装饰压条
    b.box(-0.52, 0.52, -0.335, 0.335, 1.985, 2.015, walnut, 0.006, worn, "h")
    b.box(-0.505, 0.505, -0.322, 0.33, 2.015, 2.036, walnut, 0.004, worn, "h")
    b.box(-0.52, 0.52, -0.34, 0.34, 2.036, 2.08, walnut, 0.010, worn, "h")
    b.box(-0.44, 0.44, -0.34, -0.335, 1.994, 2.006, walnut, 0.002, worn, "h")
    # 帽架隔板 + 木挂衣杆 + 托架
    b.box(-0.455, 0.455, -0.24, 0.305, 1.86, 1.88, inner, 0.003, None, "h")
    b.cyl((0.0, 0.02, 1.78), "x", 0.014, 0.91, walnut, 10)
    b.box(-0.455, -0.435, 0.0, 0.04, 1.75, 1.80, walnut, 0.003, worn)
    b.box(0.435, 0.455, 0.0, 0.04, 1.75, 1.80, walnut, 0.003, worn)
    body = b.finish("WardrobeBody")

    L, HL, T = 0.466, 1.86, 0.035
    t2 = T / 2

    def door(side):
        d = 1 if side < 0 else -1  # 左门(side=-1)向 +x
        name = "LeftDoor" if side < 0 else "RightDoor"
        piv = make_pivot("LeftDoorPivot" if side < 0 else "RightDoorPivot", side)
        m = MB(mats, uv_scale=0.9, origin=(side * PIVOT_X, PIVOT_Y, PIVOT_Z))
        sx = lambda a, bb: span(d, a, bb)
        m.box(*sx(0.0, 0.06), -t2, t2, 0.0, HL, walnut, 0.005, worn)
        m.box(*sx(L - 0.06, L), -t2, t2, 0.0, HL, walnut, 0.005, worn)
        m.box(*sx(0.06, L - 0.06), -t2, t2, 0.0, 0.12, walnut, 0.004, worn, "h")
        m.box(*sx(0.06, L - 0.06), -t2, t2, 0.96, 1.06, walnut, 0.004, worn, "h")
        m.box(*sx(0.06, L - 0.06), -t2, t2, 1.76, HL, walnut, 0.004, worn, "h")
        # 下半凸起芯板
        m.box(*sx(0.06, L - 0.06), -0.004, 0.008, 0.12, 0.96, walnut)
        m.box(*sx(0.10, L - 0.10), -0.013, 0.004, 0.17, 0.91, walnut, 0.012, worn)
        # 上半斜角百叶（真实透视缝）
        n_sl, z0, z1 = 11, 1.06, 1.76
        pitch = (z1 - z0) / n_sl
        for i in range(n_sl):
            zc = z0 + pitch * (i + 0.5)
            m.box(*sx(0.055, L - 0.055), -0.021, 0.021, zc - 0.004, zc + 0.004, walnut,
                  grain="h", rot_x=math.radians(42))
        # 黄铜拉手 + 锁孔片 + 合页
        hx = L - 0.04
        m.cyl((d * hx, -t2 - 0.026, 0.90), "z", 0.0085, 0.17, brass, 8)
        for zz in (0.83, 0.955):
            m.box(*sx(hx - 0.006, hx + 0.006), -t2 - 0.03, -t2, zz, zz + 0.015, brass)
        m.box(*sx(hx - 0.013, hx + 0.013), -t2 - 0.003, -t2, 0.69, 0.77, brass, 0.002)
        m.box(*sx(hx - 0.0025, hx + 0.0025), -t2 - 0.0042, -t2 - 0.002, 0.715, 0.742, keyhole)
        for zz in (0.20, 1.62):
            m.box(*sx(-0.004, 0.006), -0.012, 0.012, zz, zz + 0.08, brass)
        obj = m.finish(name)
        obj.parent = piv
        return piv, obj

    lp, ld = door(-1)
    rp, rd = door(1)
    return [body, lp, ld, rp, rd]


# ================================================================ IRON LOCKER
def build_iron():
    bc, r, nimg, sbc = gen_iron_textures()
    plate_img = gen_plate_texture()
    S, OFF = 1.0 / 2.08, (0.5, 0.0)
    paint = pbr("M_Iron_PaintGreen", (0.36, 0.45, 0.41), 0.55, 0.15, bc, r, nimg, 0.7)
    scuff = pbr("M_Iron_ScuffedSteel", (0.35, 0.35, 0.35), 0.5, 0.65, sbc, r, nimg, 0.7)
    inner = pbr("M_Iron_Interior", (0.07, 0.085, 0.078), 0.82, 0.2)
    steel = pbr("M_Steel_DarkHardware", (0.12, 0.12, 0.12), 0.45, 0.8)
    plate = pbr("M_NumberPlate", (0.8, 0.8, 0.7), 0.45, 0.1, plate_img)
    mats = [paint, scuff, inner, steel, plate]

    b = MB(mats, uv_scale=S, uv_off=OFF)
    # 侧板 + 侧面加强压筋
    b.box(-0.515, -0.49, -0.30, 0.33, 0.07, 2.035, paint, 0.004, scuff)
    b.box(0.49, 0.515, -0.30, 0.33, 0.07, 2.035, paint, 0.004, scuff)
    for s in (-1, 1):
        for y0 in (-0.20, 0.17):
            b.box(*((0.515, 0.52) if s > 0 else (-0.52, -0.515)), y0, y0 + 0.03, 0.30, 1.80, paint)
    # 冲压折边前框
    b.box(-0.515, -0.44, -0.308, -0.293, 0.07, 2.035, paint, 0.003, scuff)
    b.box(0.44, 0.515, -0.308, -0.293, 0.07, 2.035, paint, 0.003, scuff)
    b.box(-0.44, 0.44, -0.308, -0.293, 2.022, 2.035, paint, 0.002)
    b.box(-0.44, 0.44, -0.308, -0.293, 0.07, 0.098, paint, 0.002, scuff)
    # 背板 / 底板 / 顶盖
    b.box(-0.49, 0.49, 0.31, 0.33, 0.07, 2.035, inner)
    b.box(-0.49, 0.49, -0.293, 0.31, 0.07, 0.10, inner)
    b.box(-0.49, 0.49, -0.293, 0.31, 2.015, 2.035, inner)
    b.box(-0.52, 0.52, -0.34, 0.34, 2.035, 2.08, paint, 0.008, scuff)
    # 底裙 + 四脚（锈）
    b.box(-0.50, 0.50, -0.32, 0.32, 0.03, 0.07, paint, 0.003, scuff)
    for x0 in (-0.50, 0.44):
        for y0 in (-0.315, 0.255):
            b.box(x0, x0 + 0.06, y0, y0 + 0.06, 0.0, 0.032, scuff, 0.004)
    # 内部：帽架隔板、挂衣铁杆、托架、衣钩
    b.box(-0.49, 0.49, -0.27, 0.31, 1.84, 1.86, inner, 0.002)
    b.cyl((0.0, 0.02, 1.76), "x", 0.011, 0.98, steel, 10)
    for x0 in (-0.49, 0.47):
        b.box(x0, x0 + 0.02, 0.0, 0.04, 1.73, 1.79, steel)
    for x0 in (-0.20, 0.18):
        b.box(x0, x0 + 0.02, 0.27, 0.31, 1.55, 1.57, steel)
        b.box(x0, x0 + 0.02, 0.25, 0.27, 1.53, 1.57, steel)
    body = b.finish("WardrobeBody")

    L, HL, T = 0.466, 1.92, 0.022
    t2 = T / 2

    def door(side):
        d = 1 if side < 0 else -1
        name = "LeftDoor" if side < 0 else "RightDoor"
        piv = make_pivot("LeftDoorPivot" if side < 0 else "RightDoorPivot", side)
        m = MB(mats, uv_scale=S, uv_off=OFF, origin=(side * PIVOT_X, PIVOT_Y, PIVOT_Z))
        sx = lambda a, bb: span(d, a, bb)
        # 折边门框（顶部留高横档放编号牌，中上段留通透百叶窗口覆盖游戏 1.44m 躲藏眼高）
        m.box(*sx(0.0, 0.035), -t2, t2, 0.0, HL, paint, 0.004, scuff)
        m.box(*sx(L - 0.035, L), -t2, t2, 0.0, HL, paint, 0.004, scuff)
        m.box(*sx(0.035, L - 0.035), -t2, t2, 0.0, 0.07, paint, 0.003, scuff)
        m.box(*sx(0.035, L - 0.035), -t2, t2, 1.74, HL, paint, 0.003, scuff)
        # 中段门芯板（微凹，位于下百叶与上百叶之间）
        m.box(*sx(0.035, L - 0.035), -0.008, 0.008, 0.28, 1.18, paint, 0.003)
        # 上下透视百叶通风槽：上段 z=1.18..1.74（世界 1.28..1.84m，直对躲藏眼高 1.44m）
        for z0, z1, n_sl in ((0.07, 0.28, 5), (1.18, 1.74, 10)):
            pitch = (z1 - z0) / n_sl
            for i in range(n_sl):
                zc = z0 + pitch * (i + 0.5)
                m.box(*sx(0.033, L - 0.033), -0.013, 0.013, zc - 0.002, zc + 0.002, paint,
                      rot_x=math.radians(38))
            m.box(*sx(L / 2 - 0.011, L / 2 + 0.011), -0.009, 0.009, z0, z1, paint)
        # 加强筋压痕：矩形压框 + 横筋
        for a, bb, z0, z1 in ((0.075, L - 0.075, 0.36, 0.382), (0.075, L - 0.075, 1.08, 1.102),
                              (0.075, 0.097, 0.382, 1.08), (L - 0.097, L - 0.075, 0.382, 1.08),
                              (0.12, L - 0.12, 0.72, 0.745)):
            m.box(*sx(a, bb), -0.0125, -0.008, z0, z1, paint, 0.0025)
        # 顶部编号铁牌框（404 / 405）
        cx = L / 2
        m.box(*sx(cx - 0.064, cx + 0.064), -0.0155, -t2, 1.792, 1.868, steel, 0.002)
        m.box(*sx(cx - 0.054, cx + 0.054), -0.0168, -0.0155, 1.800, 1.860, plate,
              fit=(0.0, 1.0, 0.5, 1.0) if side < 0 else (0.0, 1.0, 0.0, 0.5))
        # 铁把手
        hx = L - 0.05
        m.cyl((d * hx, -t2 - 0.024, 0.90), "z", 0.0075, 0.15, steel, 8)
        for zz in (0.835, 0.95):
            m.box(*sx(hx - 0.006, hx + 0.006), -t2 - 0.028, -t2, zz, zz + 0.014, steel)
        # 挂锁鼻
        m.box(*sx(L - 0.045, L - 0.004), -t2 - 0.003, -t2, 1.03, 1.10, steel, 0.002)
        m.box(*sx(L - 0.032, L - 0.027), -t2 - 0.022, -t2 - 0.003, 1.055, 1.075, steel)
        m.box(*sx(L - 0.017, L - 0.012), -t2 - 0.022, -t2 - 0.003, 1.055, 1.075, steel)
        m.box(*sx(L - 0.032, L - 0.012), -t2 - 0.026, -t2 - 0.022, 1.055, 1.075, steel)
        # 外合页
        for zz in (0.15, 1.70):
            m.box(*sx(-0.008, 0.004), -t2 - 0.004, -t2 + 0.008, zz, zz + 0.08, steel)
        obj = m.finish(name)
        obj.parent = piv
        return piv, obj

    lp, ld = door(-1)
    rp, rd = door(1)
    return [body, lp, ld, rp, rd]


# ================================================================ export helpers
def tri_count(objs):
    dg = bpy.context.evaluated_depsgraph_get()
    total = 0
    for o in objs:
        if o.type != "MESH":
            continue
        me = o.evaluated_get(dg).to_mesh()
        me.calc_loop_triangles()
        total += len(me.loop_triangles)
        o.evaluated_get(dg).to_mesh_clear()
    return total


def export_glb(objs, path, quality=80):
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


def rename(objs, prefix):
    for o in objs:
        o.name = prefix + o.name
        if o.type == "MESH":
            o.data.name = o.name


def offset(objs, dx):
    for o in objs:
        if o.parent is None:
            o.location.x += dx


report = []
for builder, path, prefix in ((build_wood, GLB_WOOD, "Wood_"), (build_iron, GLB_IRON, "Iron_")):
    objs = builder()
    tris = tri_count(objs)
    q = 82
    size = export_glb(objs, path, q)
    while size > 800 * 1024 and q > 40:
        q -= 12
        size = export_glb(objs, path, q)
    report.append((os.path.basename(path), tris, size, q))
    rename(objs, prefix)

for name, tris, size, q in report:
    print(f"GLB_REPORT {name} tris={tris} size={size / 1024:.1f}KB jpegq={q}")

# ================================================================ preview scene
wood = [o for o in bpy.data.objects if o.name.startswith("Wood_")]
iron = [o for o in bpy.data.objects if o.name.startswith("Iron_")]
offset(wood, -0.78)
offset(iron, 0.78)
bpy.data.objects["Wood_LeftDoorPivot"].rotation_euler.z = math.radians(-78)  # 左门向外微开
bpy.data.objects["Iron_RightDoorPivot"].rotation_euler.z = math.radians(6)

floor_m = pbr("M_Preview_Terrazzo", (0.33, 0.31, 0.28), 0.7)
wall_m = pbr("M_Preview_WallGreen", (0.30, 0.40, 0.33), 0.85)
wall_up = pbr("M_Preview_WallLime", (0.70, 0.67, 0.58), 0.9)
pv = MB([floor_m, wall_m, wall_up])
pv.box(-4, 4, -5, 1.2, -0.02, 0.0, floor_m)
pv.box(-4, 4, 0.40, 0.45, 0.0, 1.2, wall_m)
pv.box(-4, 4, 0.40, 0.45, 1.2, 3.2, wall_up)
pv.finish("PREVIEW_Room")
bulb_m = bpy.data.materials.new("M_Preview_Bulb")
bulb_m.use_nodes = True
em = bulb_m.node_tree.nodes["Principled BSDF"]
em.inputs["Emission Color"].default_value = (1.0, 0.62, 0.28, 1.0)
em.inputs["Emission Strength"].default_value = 30.0
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.04, location=(0.0, -1.3, 2.75), segments=12, ring_count=8)
bpy.context.active_object.data.materials.append(bulb_m)
bpy.context.active_object.name = "PREVIEW_Bulb"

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
scene.view_settings.look = "AgX - Medium High Contrast" if "AgX - Medium High Contrast" in [
    i.identifier for i in scene.view_settings.bl_rna.properties["look"].enum_items] else "None"
world = bpy.data.worlds.new("PreviewWorld")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.012, 0.010, 0.008, 1)
scene.world = world


def light(name, kind, loc, energy, color, size=0.2, rot=None):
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
    return ob


TUNG = (1.0, 0.68, 0.38)
light("L_Bulb", "POINT", (0.0, -1.3, 2.68), 260, TUNG, 0.06)
light("L_Key", "AREA", (-1.8, -2.6, 2.4), 180, (1.0, 0.75, 0.48), 1.2,
      (math.radians(55), 0, math.radians(-35)))
light("L_InnerFill", "POINT", (-0.95, -0.9, 1.3), 25, TUNG, 0.3)
light("L_Rim", "AREA", (2.4, -1.0, 2.2), 60, (0.75, 0.82, 1.0), 1.0,
      (math.radians(60), 0, math.radians(60)))

cam_d = bpy.data.cameras.new("PreviewCam")
cam_d.lens = 32
cam = bpy.data.objects.new("PreviewCam", cam_d)
scene.collection.objects.link(cam)
scene.camera = cam


def look(cam_obj, loc, target):
    cam_obj.location = loc
    direction = Vector(target) - Vector(loc)
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


look(cam, (0.50, -3.95, 1.42), (-0.02, 0.0, 1.05))
scene.render.filepath = PREVIEW
bpy.ops.render.render(write_still=True)

bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH, compress=True)
print("WARDROBE_OK", PREVIEW)

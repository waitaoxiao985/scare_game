"""《幸福里 404》90 年代老楼房门道具：木门 + 防盗铁门（可复现脚本）。

运行（PowerShell 5.1）：
  & "F:\\Blender\\blender-4.5.17-windows-x64\\blender.exe" -b --factory-startup -P "d:\\scare_game\\art-source\\blender\\scripts\\build_prop_door.py"

产出：
  exports/prop_door_wood.glb、exports/prop_door_iron.glb
  blender/scenes/prop_door_90s.blend
  references/prop_door_preview.png（4 栏：木门正视 / 木门 3/4 半开 / 铁门正视 / 铁门 3/4 半开）

坐标：Blender 建模正面朝 -Y，导出 export_yup=True -> glTF 正面 +Z。
节点：DoorFrame（静态门框+门槛），DoorLeafPivot（空物体，glTF (-0.55, 0, -0.02)），
      DoorLeaf（门扇网格，DoorLeafPivot 子节点）。绕 glTF +Y 正向旋转 = 向室内(-Z)推开。
贴图：numpy 生成 512x512 Base Color / ORM(R=AO,G=Rough,B=Metal) / Normal，pack 进工程，导出转 JPEG。
"""

import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.environ.get("XINGFULI_ART_ROOT", r"D:/scare_game/art-source")
EXPORT_DIR = os.path.join(ROOT, "exports")
SCENE_PATH = os.path.join(ROOT, "blender", "scenes", "prop_door_90s.blend")
PREVIEW_PATH = os.path.join(ROOT, "references", "prop_door_preview.png")
TMP_DIR = os.path.join(ROOT, "references", "_tmp_door")
for d in (EXPORT_DIR, os.path.dirname(SCENE_PATH), TMP_DIR):
    os.makedirs(d, exist_ok=True)

DOOR_W = 1.24
DOOR_H = 2.38
HALF_W = DOOR_W / 2  # 0.62
LEAF_W = DOOR_W - 0.14  # 1.10
PIVOT = Vector((-LEAF_W / 2, 0.02, 0.0))  # Blender; glTF (-0.55, 0, -0.02)
LEAF_Y0, LEAF_Y1 = -0.005, 0.045
LEAF_Z0, LEAF_Z1 = 0.02, 2.31
TEX = 512

# ---------------------------------------------------------------- scene reset
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
try:
    scene.render.engine = "BLENDER_EEVEE_NEXT"
except TypeError:
    scene.render.engine = "BLENDER_EEVEE"
scene.unit_settings.system = "METRIC"

# ================================================================ texture utils
RNG = np.random.default_rng(404)


def vnoise(h, w, cy, cx):
    g = RNG.random((int(cy) + 2, int(cx) + 2))
    ys = np.linspace(0, cy, h, endpoint=False)
    xs = np.linspace(0, cx, w, endpoint=False)
    y0 = ys.astype(int)
    x0 = xs.astype(int)
    fy = ys - y0
    fx = xs - x0
    fy = fy * fy * (3 - 2 * fy)
    fx = fx * fx * (3 - 2 * fx)
    a = g[y0][:, x0]
    b = g[y0][:, x0 + 1]
    c = g[y0 + 1][:, x0]
    d = g[y0 + 1][:, x0 + 1]
    top = a + (b - a) * fx[None, :]
    bot = c + (d - c) * fx[None, :]
    return top + (bot - top) * fy[:, None]


def fbm(h, w, cy, cx, octaves=4, gain=0.5):
    total = np.zeros((h, w))
    amp, norm = 1.0, 0.0
    for o in range(octaves):
        total += amp * vnoise(h, w, cy * 2 ** o, cx * 2 ** o)
        norm += amp
        amp *= gain
    return total / norm


def sstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = t[..., None] if np.ndim(t) == 2 else t
    return np.asarray(a) * (1 - t) + np.asarray(b) * t


def normal_from_height(hgt, strength):
    dy, dx = np.gradient(hgt)
    n = np.dstack((-dx * strength, -dy * strength, np.ones_like(hgt)))
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return n * 0.5 + 0.5


def make_image(name, rgb, non_color=False):
    h, w = rgb.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=False)
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(rgb, 0, 1)
    img.pixels.foreach_set(rgba.ravel())
    img.file_format = "PNG"
    img.pack()
    return img


def door_grid(n=TEX):
    """行 = v（0 底 -> 1 顶）、列 = u；门洞空间：x=u*1.24-0.62, z=v*2.4。"""
    v = np.linspace(0, 1, n)[:, None]
    u = np.linspace(0, 1, n)[None, :]
    return u * DOOR_W - HALF_W, v * 2.4


def gauss(d, s):
    return np.exp(-((d / s) ** 2))


def tex_wood_paint():
    n = TEX
    x, z = door_grid(n)
    ax = np.abs(x)
    grain_w = fbm(n, n, 3, 44, 4)
    grain = 0.5 + 0.5 * np.sin(x * 150 + grain_w * 14 + fbm(n, n, 2, 6, 2) * 6)
    wood = mix((0.54, 0.38, 0.22), (0.34, 0.21, 0.11), grain)
    brush = fbm(n, n, 2, 96, 3)  # 竖向油漆刷痕
    fade = fbm(n, n, 4, 3, 4)
    # 90年代经典猪肝红/深红棕磁漆
    paint = mix((0.31, 0.085, 0.062), (0.43, 0.14, 0.095), sstep(0.40, 0.78, fade))
    paint = paint * (0.88 + 0.24 * brush)[..., None]
    # 克制、自然的边角掉漆露木底：底部踢脚区、门扇/门框边角、执手周遭
    wear = 0.03
    wear = wear + 0.42 * gauss(ax - 0.55, 0.018) + 0.36 * gauss(ax - 0.51, 0.016)
    wear = wear + 0.20 * gauss(ax - 0.42, 0.010)
    for zz in (0.26, 1.12, 1.30, 2.17):
        wear = wear + 0.16 * gauss(z - zz, 0.011)
    wear = wear + 0.62 * np.clip(1 - z / 0.30, 0, 1)
    wear = wear + 0.56 * gauss(np.hypot(x - 0.455, (z - 1.03) * 0.85), 0.095)
    # 非对称噪声打破左右对称感，保留局部露木底剥落
    asym = fbm(n, n, 5, 5, 3)
    chip_n = fbm(n, n, 26, 15, 5)
    val = chip_n * 0.68 + wear * 0.48 + (asym - 0.5) * 0.14
    chip = sstep(0.725, 0.742, val)
    primer = sstep(0.700, 0.718, val) - chip
    grime = np.clip(1 - z / 0.48, 0, 1) * 0.42 + 0.38 * gauss(np.hypot(x - 0.45, z - 1.04), 0.13)
    grime = grime * (0.55 + 0.45 * fbm(n, n, 8, 5, 3))
    col = mix(paint, (0.58, 0.48, 0.36), primer)
    col = mix(col, wood, chip)
    col = col * (1 - 0.42 * grime)[..., None]
    rough = 0.34 + 0.24 * sstep(0.40, 0.80, fade) + 0.26 * grime
    rough = rough * (1 - chip - primer) + 0.84 * chip + 0.72 * primer
    orm = np.dstack((1 - 0.35 * grime, np.clip(rough, 0, 1), np.zeros_like(rough)))
    hgt = 1 - 0.35 * primer - 0.85 * chip + 0.04 * brush + chip * grain * 0.18
    nrm = normal_from_height(hgt, 5.5)
    return (make_image("TEX_WoodPaint_BaseColor", col),
            make_image("TEX_WoodPaint_ORM", orm, True),
            make_image("TEX_WoodPaint_Normal", nrm, True))


def tex_iron_paint():
    n = TEX
    x, z = door_grid(n)
    ax = np.abs(x)
    mott = fbm(n, n, 6, 4, 5)
    paint = mix((0.18, 0.29, 0.22), (0.31, 0.41, 0.34), sstep(0.32, 0.76, mott))
    peel = fbm(n, n, 60, 30, 2)  # 锤纹/橘皮防锈漆
    paint = paint * (0.93 + 0.12 * peel)[..., None]
    # 锈源：焊缝/框角、栅窗下档、把手、底部
    src = np.zeros((n, n))
    for zz in (1.30, 1.24, 0.07, 2.26):
        src += 0.75 * gauss(z - zz, 0.011)
    src += 0.72 * gauss(ax - 0.50, 0.011) * (z > 0.07)
    src += 0.80 * gauss(np.hypot(x - 0.44, z - 1.02), 0.075)
    src += 0.65 * gauss(np.hypot(ax - 0.51, z - 2.28), 0.045)
    spots = fbm(n, n, 30, 15, 4)
    src = np.clip(src * sstep(0.46, 0.66, spots), 0, 1)
    streak_col = sstep(0.46, 0.76, fbm(n, n, 1, 84, 2))
    drip = np.zeros((n, n))
    acc = np.zeros(n)
    for r in range(n - 1, -1, -1):  # 从顶往下流
        acc = np.maximum(src[r], acc * 0.986)
        drip[r] = acc
    drip *= streak_col * 0.72
    stain_top = 0.25 + 0.07 * fbm(n, n, 2, 18, 3)
    stain = sstep(stain_top + 0.03, stain_top - 0.06, z)  # 底部水渍带
    tide = gauss(z - stain_top, 0.012) * 0.75
    rust_n = fbm(n, n, 24, 14, 5)
    rust = np.clip(src * 1.15 + drip * 0.65 + stain * sstep(0.36, 0.62, rust_n) * 0.88, 0, 1)
    rust = sstep(0.26, 0.60, rust * (0.58 + 0.62 * rust_n))
    rust_col = mix((0.46, 0.21, 0.08), (0.24, 0.10, 0.045), fbm(n, n, 40, 20, 3))
    # 露铁刮痕：更细碎，使用浅灰冷钢底色避免在暗走廊变黑洞
    chip = sstep(0.78, 0.80, rust_n * 0.72 + 0.28 * gauss(ax - 0.55, 0.015) + 0.24 * gauss(ax - 0.51, 0.014)
                 + 0.14 * stain) * (1 - rust)
    col = mix(paint, (0.60, 0.58, 0.50), tide * 0.48)  # 泛白碱水线
    col = col * (1 - 0.24 * stain * fbm(n, n, 6, 12, 3))[..., None]
    col = mix(col, rust_col, drip * 0.55)
    col = mix(col, rust_col, rust)
    col = mix(col, (0.50, 0.52, 0.53), chip)
    rough = 0.46 + 0.12 * mott + 0.40 * rust + 0.15 * stain
    rough = rough * (1 - chip) + 0.40 * chip
    metal = 0.25 * (1 - rust) * (1 - stain * 0.6) + 0.55 * chip
    orm = np.dstack((1 - 0.3 * stain, np.clip(rough, 0, 1), np.clip(metal, 0, 1)))
    hgt = 1 + 0.03 * peel + rust * (0.24 * fbm(n, n, 80, 40, 2)) - 0.55 * chip
    nrm = normal_from_height(hgt, 6.5)
    return (make_image("TEX_IronPaint_BaseColor", col),
            make_image("TEX_IronPaint_ORM", orm, True),
            make_image("TEX_IronPaint_Normal", nrm, True))


def tex_concrete():
    n = 256
    base = fbm(n, n, 8, 8, 5)
    speck = (RNG.random((n, n)) > 0.985).astype(float)
    worn = gauss(np.linspace(-1, 1, n)[None, :], 0.55) * gauss(np.linspace(-1, 1, n)[:, None], 0.7)
    col = mix((0.40, 0.39, 0.36), (0.58, 0.57, 0.53), base)
    col = col * (1 - 0.35 * speck)[..., None]
    col = mix(col, (0.30, 0.28, 0.25), worn * 0.35 * fbm(n, n, 10, 10, 2))
    orm = np.dstack((np.ones((n, n)), 0.9 - 0.25 * worn, np.zeros((n, n))))
    return make_image("TEX_Concrete_BaseColor", col), make_image("TEX_Concrete_ORM", orm, True)


def tex_enamel():
    w, h = 256, 128
    v = np.linspace(0, 1, h)[:, None]
    u = np.linspace(0, 1, w)[None, :]
    border = np.minimum(np.minimum(u, 1 - u) * 2, np.minimum(v, 1 - v))
    col = np.zeros((h, w, 3)) + np.array((0.08, 0.22, 0.52))
    ring = (border > 0.06) & (border < 0.10)
    col[ring] = (0.88, 0.88, 0.84)
    chips = (fbm(h, w, 10, 20, 4) + 0.4 * (border < 0.12)) > 0.78
    col[chips] = (0.06, 0.05, 0.05)
    rust = (fbm(h, w, 10, 20, 3) > 0.7) & chips
    col[rust] = (0.30, 0.14, 0.06)
    col *= (0.9 + 0.1 * fbm(h, w, 4, 8, 3))[..., None]
    rough = np.where(chips, 0.85, 0.18)
    orm = np.dstack((np.ones((h, w)), rough, np.zeros((h, w))))
    return make_image("TEX_Enamel_BaseColor", col), make_image("TEX_Enamel_ORM", orm, True)


def tex_brass():
    n = 128
    t = fbm(n, n, 6, 6, 4)
    col = mix((0.78, 0.60, 0.30), (0.32, 0.24, 0.12), sstep(0.4, 0.75, t))
    orm = np.dstack((np.ones((n, n)), 0.28 + 0.4 * sstep(0.4, 0.75, t), np.ones((n, n)) * 0.95))
    return make_image("TEX_Brass_BaseColor", col), make_image("TEX_Brass_ORM", orm, True)


# ================================================================ materials
def make_mat(name, color=(0.5, 0.5, 0.5), rough=0.5, metal=0.0, bc=None, orm=None, nrm=None, nrm_strength=1.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if bc:
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = bc
        n.location = (-500, 300)
        nt.links.new(n.outputs["Color"], bsdf.inputs["Base Color"])
    if orm:
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = orm
        n.location = (-700, 0)
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        sep.location = (-400, 0)
        nt.links.new(n.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    if nrm:
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = nrm
        n.location = (-700, -300)
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.location = (-400, -300)
        nm.inputs["Strength"].default_value = nrm_strength
        nt.links.new(n.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


# ================================================================ mesh builder
class MeshBuilder:
    """累计多个 bmesh 基元 -> 单个网格；按面记录材质、平滑、UV 模式。"""

    def __init__(self, mats):
        self.mats = mats  # list of material names (slot order)
        self.verts, self.faces, self.fmat, self.fsmooth, self.fuv, self.fbox = [], [], [], [], [], []

    def add_bm(self, bm, mat, uv="world", smooth_axis=None, smooth_all=False):
        bm.verts.ensure_lookup_table()
        bm.normal_update()
        off = len(self.verts)
        co = [v.co.copy() for v in bm.verts]
        mn = Vector((min(c.x for c in co), min(c.y for c in co), min(c.z for c in co)))
        mx = Vector((max(c.x for c in co), max(c.y for c in co), max(c.z for c in co)))
        self.verts.extend(co)
        mi = self.mats.index(mat)
        for f in bm.faces:
            self.faces.append([off + v.index for v in f.verts])
            self.fmat.append(mi)
            sm = smooth_all
            if smooth_axis is not None:
                sm = abs(f.normal.dot(smooth_axis)) < 0.5
            self.fsmooth.append(sm)
            self.fuv.append(uv)
            self.fbox.append((mn, mx))
        bm.free()

    def build(self, name, origin=Vector((0, 0, 0))):
        me = bpy.data.meshes.new(name + "_mesh")
        me.from_pydata([tuple(v) for v in self.verts], [], self.faces)
        me.update()
        uvl = me.uv_layers.new(name="UVMap")
        for p in me.polygons:
            nrm = p.normal
            ax = max(range(3), key=lambda i: abs(nrm[i]))
            mode = self.fuv[p.index]
            mn, mx = self.fbox[p.index]
            for li in p.loop_indices:
                c = me.vertices[me.loops[li].vertex_index].co
                if mode == "world":
                    if ax == 1:
                        uv = ((c.x + HALF_W) / DOOR_W, c.z / 2.4)
                    elif ax == 0:
                        uv = ((c.y + 0.12) / DOOR_W, c.z / 2.4)
                    else:
                        uv = ((c.x + HALF_W) / DOOR_W, 0.5 + c.y / 2.4)
                else:
                    s = mx - mn
                    s = Vector((max(s.x, 1e-6), max(s.y, 1e-6), max(s.z, 1e-6)))
                    if ax == 1:
                        uv = ((c.x - mn.x) / s.x, (c.z - mn.z) / s.z)
                    elif ax == 0:
                        uv = ((c.y - mn.y) / s.y, (c.z - mn.z) / s.z)
                    else:
                        uv = ((c.x - mn.x) / s.x, (c.y - mn.y) / s.y)
                uvl.data[li].uv = uv
        for p in me.polygons:
            p.material_index = self.fmat[p.index]
            p.use_smooth = self.fsmooth[p.index]
        if origin.length > 0:
            me.transform(Matrix.Translation(-origin))
        for m in self.mats:
            me.materials.append(bpy.data.materials[m])
        obj = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def _xform(bm, center, rot=None):
    m = Matrix.Translation(Vector(center))
    if rot is not None:
        m = m @ rot
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)


def box(mb, mn, mx, mat, bevel=0.0, seg=1, where=None, uv="world"):
    """where: None=全部边；'front'=-Y 面边；'back'=+Y 面边；'fb'=前后面边。"""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    s = [mx[i] - mn[i] for i in range(3)]
    c = [(mx[i] + mn[i]) / 2 for i in range(3)]
    for v in bm.verts:
        v.co = Vector((v.co.x * s[0] + c[0], v.co.y * s[1] + c[1], v.co.z * s[2] + c[2]))
    if bevel > 0:
        eps = 1e-5
        edges = []
        for e in bm.edges:
            ys = [v.co.y for v in e.verts]
            front = all(abs(y - mn[1]) < eps for y in ys)
            back = all(abs(y - mx[1]) < eps for y in ys)
            if where is None or (where == "front" and front) or (where == "back" and back) or (
                    where == "fb" and (front or back)):
                edges.append(e)
        if edges:
            bmesh.ops.bevel(bm, geom=edges, offset=bevel, offset_type="OFFSET", segments=seg,
                            profile=0.5, affect="EDGES", clamp_overlap=True)
    mb.add_bm(bm, mat, uv=uv)


AXIS_ROT = {
    "Z": None,
    "Y": Matrix.Rotation(math.radians(90), 4, "X"),
    "X": Matrix.Rotation(math.radians(90), 4, "Y"),
}
AXIS_VEC = {"X": Vector((1, 0, 0)), "Y": Vector((0, 1, 0)), "Z": Vector((0, 0, 1))}


def cyl(mb, center, axis, r, depth, mat, seg=12, r2=None, uv="local"):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r,
                          radius2=r if r2 is None else r2, depth=depth)
    _xform(bm, center, AXIS_ROT[axis])
    mb.add_bm(bm, mat, uv=uv, smooth_axis=AXIS_VEC[axis])


def sphere(mb, center, r, mat, scale=(1, 1, 1), useg=10, vseg=6, uv="local"):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=useg, v_segments=vseg, radius=r)
    for v in bm.verts:
        v.co = Vector((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2]))
    _xform(bm, center)
    mb.add_bm(bm, mat, uv=uv, smooth_all=True)


def torus(mb, center, axis, R, r, mat, maj=8, mnr=4, uv="local", smooth=True):
    bm = bmesh.new()
    rings = []
    for i in range(maj):
        a = 2 * math.pi * i / maj
        ring = []
        for j in range(mnr):
            b = 2 * math.pi * j / mnr + (math.pi / mnr)
            rr = R + r * math.cos(b)
            ring.append(bm.verts.new((rr * math.cos(a), rr * math.sin(a), r * math.sin(b))))
        rings.append(ring)
    for i in range(maj):
        for j in range(mnr):
            a, b = rings[i], rings[(i + 1) % maj]
            bm.faces.new((a[j], b[j], b[(j + 1) % mnr], a[(j + 1) % mnr]))
    _xform(bm, center, AXIS_ROT[axis])
    mb.add_bm(bm, mat, uv=uv, smooth_all=smooth)


def raised_panel(mb, x0, x1, z0, z1, yc, t_edge, t_center, inset, mat):
    """双面立体门芯（外缘薄、中心厚的四棱台），yc 为厚度中心。"""
    bm = bmesh.new()

    def rect(xa, xb, za, zb, y):
        return [bm.verts.new((xa, y, za)), bm.verts.new((xb, y, za)), bm.verts.new((xb, y, zb)),
                bm.verts.new((xa, y, zb))]

    fo = rect(x0, x1, z0, z1, yc - t_edge)
    fi = rect(x0 + inset, x1 - inset, z0 + inset, z1 - inset, yc - t_center)
    bo = rect(x0, x1, z0, z1, yc + t_edge)
    bi = rect(x0 + inset, x1 - inset, z0 + inset, z1 - inset, yc + t_center)
    bm.faces.new(fi)  # front center (normal -Y)
    bm.faces.new(list(reversed(bi)))
    for i in range(4):
        j = (i + 1) % 4
        bm.faces.new((fo[i], fo[j], fi[j], fi[i]))
        bm.faces.new((bi[i], bi[j], bo[j], bo[i]))
        bm.faces.new((bo[i], bo[j], fo[j], fo[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mb.add_bm(bm, mat, uv="world")


# ================================================================ door builders
def finish_door(frame_mb, leaf_mb):
    frame = frame_mb.build("DoorFrame")
    pivot = bpy.data.objects.new("DoorLeafPivot", None)
    pivot.empty_display_type = "ARROWS"
    pivot.empty_display_size = 0.2
    pivot.location = PIVOT
    bpy.context.scene.collection.objects.link(pivot)
    leaf = leaf_mb.build("DoorLeaf", origin=PIVOT)
    leaf.parent = pivot
    return frame, pivot, leaf


def build_wood():
    bc, orm, nrm = tex_wood_paint()
    make_mat("MAT_DoorWoodPaint", bc=bc, orm=orm, nrm=nrm, nrm_strength=0.8)
    P, C, B, H, G, E = ("MAT_DoorWoodPaint", "MAT_ConcreteSill", "MAT_AgedBrass", "MAT_HingeIron",
                        "MAT_PeepholeGlass", "MAT_EnamelPlate")
    fr = MeshBuilder([P, C, B, H])
    lf = MeshBuilder([P, B, H, G, E])
    # ---- frame：前挡（线脚倒角）+ 后部让位槽，门扇向 +Y（室内）推开不穿插
    for s in (-1, 1):
        xa, xb = sorted((s * 0.51, s * 0.62))
        box(fr, (xa, -0.112, 0.0), (xb, -0.01, 2.28), P, bevel=0.014, seg=2, where="front")
        xa2, xb2 = sorted((s * 0.58, s * 0.62))
        box(fr, (xa2, -0.01, 0.0), (xb2, 0.12, 2.32), P)
        bx = s * 0.585
        box(fr, (bx - 0.009, -0.12, 0.0), (bx + 0.009, -0.112, 2.30), P, bevel=0.004)  # 线脚圆条
    box(fr, (-HALF_W, -0.112, 2.28), (HALF_W, -0.01, 2.35), P, bevel=0.014, seg=2, where="front")
    box(fr, (-HALF_W, -0.01, 2.32), (HALF_W, 0.12, DOOR_H), P)
    box(fr, (-HALF_W, -0.12, 2.35), (HALF_W, 0.0, DOOR_H), P, bevel=0.006, where="front")  # 门楣饰条
    box(fr, (-0.594, -0.12, 2.291), (0.594, -0.112, 2.309), P, bevel=0.004)  # 横线脚
    # 门槛：薄水泥底 + 走廊侧磨损门槛
    box(fr, (-HALF_W, -0.12, 0.0), (HALF_W, 0.12, 0.012), C, uv="local")
    box(fr, (-0.51, -0.12, 0.0), (0.51, -0.01, 0.032), C, bevel=0.008, uv="local")
    # 锁扣板 + 框侧合页
    box(fr, (0.577, -0.008, 0.94), (0.58, 0.04, 1.08), B, uv="local")
    for z0 in (0.35, 2.02):
        box(fr, (-0.58, 0.0, z0), (-0.577, 0.04, z0 + 0.14), H, uv="local")
        cyl(fr, (PIVOT.x, PIVOT.y, z0 + 0.035), "Z", 0.009, 0.07, H, seg=8)
    # ---- leaf：冒头/梃 + 双立体门芯 + 压线
    y0, y1 = LEAF_Y0, LEAF_Y1
    for s in (-1, 1):
        xa, xb = sorted((s * 0.42, s * 0.55))
        box(lf, (xa, y0, LEAF_Z0), (xb, y1, LEAF_Z1), P, bevel=0.005)
    for z0, z1 in ((2.17, LEAF_Z1), (1.12, 1.30), (LEAF_Z0, 0.26)):
        box(lf, (-0.42, y0, z0), (0.42, y1, z1), P, bevel=0.005)
    for z0, z1 in ((1.30, 2.17), (0.26, 1.12)):
        raised_panel(lf, -0.42, 0.42, z0, z1, 0.02, 0.009, 0.017, 0.07, P)
        # 门芯四周压线（正反面）
        for yy0, yy1 in ((-0.002, 0.012), (0.028, 0.042)):
            box(lf, (-0.42, yy0, z1 - 0.016), (0.42, yy1, z1), P, bevel=0.005)
            box(lf, (-0.42, yy0, z0), (0.42, yy1, z0 + 0.016), P, bevel=0.005)
            for s in (-1, 1):
                xa, xb = sorted((s * 0.404, s * 0.42))
                box(lf, (xa, yy0, z0 + 0.016), (xb, yy1, z1 - 0.016), P, bevel=0.005)
    # 猫眼（老铜，磨损）
    pz = 1.60
    cyl(lf, (0, -0.0015, pz), "Y", 0.021, 0.008, B, seg=12)
    cyl(lf, (0, 0.02, pz), "Y", 0.009, 0.052, B, seg=8)
    cyl(lf, (0, -0.0065, pz), "Y", 0.012, 0.003, G, seg=12)
    cyl(lf, (0, 0.0395, pz), "Y", 0.018, 0.007, B, seg=12)
    # 90年代老式黄铜锁具（长方形底板 + 球形执手 + 上保险锁芯）
    kx, kz = 0.455, 1.02
    for sgn, face in ((-1, y0), (1, y1)):
        pb0, pb1 = sorted((face, face + sgn * 0.008))
        box(lf, (kx - 0.024, pb0, kz - 0.085), (kx + 0.024, pb1, kz + 0.115), B, bevel=0.003, uv="local")
        cyl(lf, (kx, face + sgn * 0.012, kz), "Y", 0.024, 0.008, B, seg=14)
        cyl(lf, (kx, face + sgn * 0.030, kz), "Y", 0.011, 0.032, B, seg=8)
        sphere(lf, (kx, face + sgn * 0.058, kz), 0.030, B, scale=(1, 0.82, 1))
    cyl(lf, (kx, y0 - 0.010, kz + 0.075), "Y", 0.014, 0.006, B, seg=12)
    box(lf, (kx - 0.002, y0 - 0.0145, kz + 0.068), (kx + 0.002, y0 - 0.0125, kz + 0.083), H, uv="local")
    # 锁舌面板 + 锁舌
    box(lf, (0.55, 0.0, 0.92), (0.553, 0.04, 1.24), B, uv="local")
    box(lf, (0.553, 0.012, kz - 0.015), (0.566, 0.028, kz + 0.015), B, bevel=0.003, uv="local")
    box(lf, (0.553, 0.014, kz + 0.065), (0.562, 0.026, kz + 0.085), B, uv="local")
    # 门扇侧合页
    for z0 in (0.35, 2.02):
        box(lf, (-0.553, 0.0, z0 - 0.07), (-0.55, 0.04, z0 + 0.07), H, uv="local")
        cyl(lf, (PIVOT.x, PIVOT.y, z0 - 0.035), "Z", 0.009, 0.07, H, seg=8)
    # 搪瓷门牌背板（门顶冒头）
    box(lf, (-0.10, y0 - 0.005, 2.19), (0.10, y0, 2.29), E, bevel=0.004, uv="local")
    return finish_door(fr, lf)


def build_iron():
    bc, orm, nrm = tex_iron_paint()
    make_mat("MAT_DoorIronPaint", bc=bc, orm=orm, nrm=nrm, nrm_strength=1.0)
    P, C, D = "MAT_DoorIronPaint", "MAT_ConcreteSill", "MAT_IronDark"
    fr = MeshBuilder([P, C, D])
    lf = MeshBuilder([P, D])
    # ---- frame：厚角钢 L 型（面板 + 止口腹板）+ 后部槽钢 + 水泥填缝
    for s in (-1, 1):
        def sx(a, b):
            return sorted((s * a, s * b))
        xa, xb = sx(0.51, 0.62)
        box(fr, (xa, -0.12, 0.0), (xb, -0.106, 2.28), P, bevel=0.003)
        xa, xb = sx(0.51, 0.524)
        box(fr, (xa, -0.106, 0.0), (xb, -0.01, 2.28), P)
        xa, xb = sx(0.524, 0.58)
        box(fr, (xa, -0.106, 0.0), (xb, -0.01, 2.28), C, uv="local")
        xa, xb = sx(0.58, 0.62)
        box(fr, (xa, -0.01, 0.0), (xb, 0.12, 2.32), P)
        for bz in (0.32, 1.20, 2.05):  # 膨胀螺栓圆头
            cyl(fr, (s * 0.590, -0.123, bz), "Y", 0.011, 0.007, D, seg=8)
        sphere(fr, (s * 0.512, -0.108, 2.282), 0.014, P, scale=(1.4, 0.7, 1.0), useg=6, vseg=4)  # 角焊缝
        sphere(fr, (s * 0.512, -0.108, 1.15), 0.012, P, scale=(0.7, 0.7, 2.6), useg=6, vseg=4)
    box(fr, (-HALF_W, -0.12, 2.28), (HALF_W, -0.106, DOOR_H), P, bevel=0.003)
    box(fr, (-0.51, -0.106, 2.28), (0.51, -0.01, 2.294), P)
    box(fr, (-0.58, -0.106, 2.294), (0.58, -0.01, DOOR_H), C, uv="local")
    box(fr, (-HALF_W, -0.01, 2.32), (HALF_W, 0.12, DOOR_H), P)
    box(fr, (-HALF_W, -0.12, 0.0), (HALF_W, 0.12, 0.012), C, uv="local")
    box(fr, (-0.51, -0.12, 0.0), (0.51, -0.01, 0.03), P, bevel=0.004)  # 角钢门槛
    # 框侧鼻环（挂锁扣）
    torus(fr, (0.51, -0.032, 1.27), "Z", 0.02, 0.005, D, maj=8, mnr=4)
    # 框侧合页筒
    for z0 in (0.37, 2.07):
        cyl(fr, (PIVOT.x, PIVOT.y, z0 + 0.04), "Z", 0.012, 0.08, D, seg=8)
        box(fr, (-0.58, 0.016, z0 + 0.01), (-0.562, 0.024, z0 + 0.07), D)
    # ---- leaf：方管外框 + 中档 + 下部压筋门板 + 上部镂空栅窗
    y0, y1 = LEAF_Y0, LEAF_Y1
    for s in (-1, 1):
        xa, xb = sorted((s * 0.50, s * 0.55))
        box(lf, (xa, y0, LEAF_Z0), (xb, y1, LEAF_Z1), P, bevel=0.004)
    box(lf, (-0.50, y0, 2.26), (0.50, y1, LEAF_Z1), P, bevel=0.004)
    box(lf, (-0.50, y0, LEAF_Z0), (0.50, y1, 0.07), P, bevel=0.004)
    box(lf, (-0.50, y0, 1.24), (0.50, y1, 1.30), P, bevel=0.004)
    box(lf, (-0.50, 0.012, 0.07), (0.50, 0.020, 1.24), P)  # 门板
    raised_panel(lf, -0.42, 0.42, 0.68, 1.16, 0.016, 0.004, 0.010, 0.035, P)  # 压筋鼓包
    raised_panel(lf, -0.42, 0.42, 0.15, 0.60, 0.016, 0.004, 0.010, 0.035, P)
    for rz in (0.625, 0.655):
        cyl(lf, (0, 0.012, rz), "X", 0.005, 0.84, P, seg=6, uv="world")  # 横压筋
    for i in range(9):
        bx = -0.40 + i * 0.10
        box(lf, (bx - 0.007, 0.013, 1.30), (bx + 0.007, 0.027, 2.26), P)
    for hz in (1.62, 1.94):
        box(lf, (-0.50, 0.008, hz - 0.006), (0.50, 0.032, hz + 0.006), P)
    for dx in (-0.30, -0.10, 0.10, 0.30):
        torus(lf, (dx, 0.02, 1.78), "Y", 0.10, 0.006, P, maj=4, mnr=4, uv="world", smooth=False)
    for rx in (-0.25, 0.0, 0.25):
        torus(lf, (rx, 0.02, 2.10), "Y", 0.045, 0.006, P, maj=8, mnr=4, uv="world")
    # 合页筒（门扇侧）
    for z0 in (0.37, 2.07):
        cyl(lf, (PIVOT.x, PIVOT.y, z0 - 0.06), "Z", 0.012, 0.12, D, seg=8)
    # 厚重铁把手（正反面）
    hx = 0.44
    for sgn, face in ((-1, y0), (1, y1)):
        cyl(lf, (hx, face + sgn * 0.062, 1.00), "Z", 0.013, 0.24, D, seg=8)
        for sz in (0.91, 1.09):
            cyl(lf, (hx, face + sgn * 0.033, sz), "Y", 0.011, 0.060, D, seg=8)
    cyl(lf, (hx, y0 - 0.004, 1.17), "Y", 0.017, 0.008, D, seg=12)  # 锁芯
    box(lf, (hx - 0.002, y0 - 0.009, 1.163), (hx + 0.002, y0 - 0.007, 1.18), P)
    box(lf, (0.34, y1, 1.04), (0.50, y1 + 0.03, 1.20), D, bevel=0.004)  # 室内侧外装锁盒
    # 挂锁扣：门扇侧厚扣板 + 鼻环
    box(lf, (0.39, y0 - 0.010, 1.242), (0.505, y0, 1.298), D, bevel=0.002)
    torus(lf, (0.475, y0 - 0.012, 1.27), "Z", 0.022, 0.006, D, maj=8, mnr=4)
    return finish_door(fr, lf)


# ================================================================ export helpers
GLTF_PROPS = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())


def export_glb(objs, path):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    kw = dict(filepath=path, export_format="GLB", use_selection=True, export_yup=True,
              export_apply=True, export_animations=False, export_cameras=False, export_lights=False)
    if "export_image_format" in GLTF_PROPS:
        kw["export_image_format"] = "JPEG"
    for k in ("export_jpeg_quality", "export_image_quality"):
        if k in GLTF_PROPS:
            kw[k] = 82
    bpy.ops.export_scene.gltf(**kw)


def tri_count(objs):
    dg = bpy.context.evaluated_depsgraph_get()
    total = 0
    for o in objs:
        if o.type == "MESH":
            me = o.evaluated_get(dg).to_mesh()
            me.calc_loop_triangles()
            total += len(me.loop_triangles)
            o.evaluated_get(dg).to_mesh_clear()
    return total


# 共享材质
cbc, corm = tex_concrete()
make_mat("MAT_ConcreteSill", bc=cbc, orm=corm)
bbc, borm = tex_brass()
make_mat("MAT_AgedBrass", bc=bbc, orm=borm)
make_mat("MAT_HingeIron", color=(0.18, 0.17, 0.16), rough=0.48, metal=0.78)
make_mat("MAT_PeepholeGlass", color=(0.02, 0.025, 0.03), rough=0.06, metal=0.0)
ebc, eorm = tex_enamel()
make_mat("MAT_EnamelPlate", bc=ebc, orm=eorm)
make_mat("MAT_IronDark", color=(0.19, 0.20, 0.195), rough=0.45, metal=0.82)

REPORT = {}
OFFSETS = {"Wood": -1.35, "Iron": 1.35}
DOORS = {}
for variant, builder in (("Wood", build_wood), ("Iron", build_iron)):
    frame, pivot, leaf = builder()
    path = os.path.join(EXPORT_DIR, f"prop_door_{variant.lower()}.glb")
    export_glb([frame, pivot, leaf], path)
    REPORT[variant] = (tri_count([frame, leaf]), os.path.getsize(path), path)
    for o in (frame, pivot, leaf):  # 两套共用节点名，导出后加后缀避免重名
        o.name = f"{o.name}_{variant}"
    frame.location.x += OFFSETS[variant]
    pivot.location.x += OFFSETS[variant]
    DOORS[variant] = (frame, pivot, leaf)

# ================================================================ preview set
def proc_mat(name, build):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    build(mat.node_tree, mat.node_tree.nodes["Principled BSDF"])
    return mat


def wall_nodes(nt, bsdf):
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(geo.outputs["Position"], sep.inputs["Vector"])
    cmp_ = nt.nodes.new("ShaderNodeMath")
    cmp_.operation = "GREATER_THAN"
    cmp_.inputs[1].default_value = 1.2
    nt.links.new(sep.outputs["Z"], cmp_.inputs[0])
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.0
    nt.links.new(geo.outputs["Position"], noise.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeMix")
    ramp.data_type = "RGBA"
    ramp.inputs[6].default_value = (0.20, 0.33, 0.27, 1)  # 墙裙绿
    ramp.inputs[7].default_value = (0.62, 0.60, 0.53, 1)  # 旧白灰
    nt.links.new(cmp_.outputs[0], ramp.inputs[0])
    dirt = nt.nodes.new("ShaderNodeMix")
    dirt.data_type = "RGBA"
    dirt.blend_type = "MULTIPLY"
    dirt.inputs[0].default_value = 0.35
    nt.links.new(ramp.outputs[2], dirt.inputs[6])
    nt.links.new(noise.outputs["Color"], dirt.inputs[7])
    nt.links.new(dirt.outputs[2], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.85


def floor_nodes(nt, bsdf):
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 60.0
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.16, 0.15, 0.14, 1)
    ramp.color_ramp.elements[1].color = (0.32, 0.30, 0.27, 1)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.55


wall_mat = proc_mat("PRV_Wall", wall_nodes)
floor_mat = proc_mat("PRV_Floor", floor_nodes)
dark_mat = make_mat("PRV_Room", color=(0.03, 0.03, 0.035), rough=0.9)
prv = bpy.data.collections.new("PREVIEW_SET")
scene.collection.children.link(prv)


def prv_box(name, mn, mx, mat):
    mb = MeshBuilder([mat.name])
    box(mb, mn, mx, mat.name)
    o = mb.build(name)
    scene.collection.objects.unlink(o)
    prv.objects.link(o)
    return o


wx = [-3.5, -1.35 - HALF_W, -1.35 + HALF_W, 1.35 - HALF_W, 1.35 + HALF_W, 3.5]
prv_box("PRV_Wall_A", (wx[0], -0.12, 0), (wx[1], 0.12, 3.2), wall_mat)
prv_box("PRV_Wall_B", (wx[2], -0.12, 0), (wx[3], 0.12, 3.2), wall_mat)
prv_box("PRV_Wall_C", (wx[4], -0.12, 0), (wx[5], 0.12, 3.2), wall_mat)
prv_box("PRV_Wall_L1", (wx[1], -0.12, DOOR_H), (wx[2], 0.12, 3.2), wall_mat)
prv_box("PRV_Wall_L2", (wx[3], -0.12, DOOR_H), (wx[4], 0.12, 3.2), wall_mat)
prv_box("PRV_Floor", (-6, -6, -0.02), (6, 4, 0.0), floor_mat)
prv_box("PRV_RoomBack", (-3.5, 3.0, 0), (3.5, 3.1, 3.2), dark_mat)
prv_box("PRV_RoomDiv", (-0.1, 0.12, 0), (0.1, 3.0, 3.2), dark_mat)
prv_box("PRV_Ceiling", (-6, -6, 3.2), (6, 4, 3.25), wall_mat)

world = bpy.data.worlds.new("PRV_World")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.012, 0.014, 0.02, 1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
scene.world = world


def add_light(name, kind, loc, energy, color, size=0.3, rot=None):
    ld = bpy.data.lights.new(name, kind)
    ld.energy = energy
    ld.color = color
    if hasattr(ld, "shadow_soft_size"):
        ld.shadow_soft_size = size
    if kind == "AREA":
        ld.size = size
    o = bpy.data.objects.new(name, ld)
    o.location = loc
    if rot:
        o.rotation_euler = rot
    prv.objects.link(o)
    return o


for lx in (-1.35, 1.35):  # 走廊顶 40W 钨丝灯泡
    add_light(f"PRV_Bulb_{lx}", "POINT", (lx + 0.35, -1.35, 2.95), 135, (1.0, 0.70, 0.40), size=0.06)
add_light("PRV_ColdFill", "AREA", (-3.0, -4.0, 1.4), 80, (0.55, 0.70, 1.0), size=2.8,
          rot=(math.radians(80), 0, math.radians(-40)))
add_light("PRV_ColdFillR", "AREA", (3.2, -3.8, 1.5), 55, (0.58, 0.72, 1.0), size=2.4,
          rot=(math.radians(80), 0, math.radians(38)))
add_light("PRV_Bounce", "AREA", (0, -3.0, 0.2), 22, (1.0, 0.82, 0.62), size=3.2, rot=(math.radians(-70), 0, 0))
# 室内弱冷月光反射，凸显铁门镂空栅窗轮廓
add_light("PRV_RoomRim", "POINT", (1.35, 1.8, 2.0), 35, (0.45, 0.58, 0.85), size=0.4)

cam_data = bpy.data.cameras.new("PRV_Cam")
cam_data.sensor_fit = "VERTICAL"
cam_data.sensor_height = 24
cam = bpy.data.objects.new("PRV_Cam", cam_data)
prv.objects.link(cam)
scene.camera = cam

scene.render.resolution_x = 320
scene.render.resolution_y = 720
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGB"
ee = scene.eevee
for attr, val in (("taa_render_samples", 64), ("use_shadows", True), ("use_gtao", True),
                  ("use_raytracing", False), ("shadow_ray_count", 2)):
    try:
        setattr(ee, attr, val)
    except Exception:
        pass
try:
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
except Exception:
    pass
scene.view_settings.exposure = 0.3


def look_at(obj, target):
    d = Vector(target) - obj.location
    obj.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


SHOTS = [
    ("wood_front", "Wood", (-1.35, -4.45, 1.22), (-1.35, 0, 1.19), 34, 0),
    ("wood_34", "Wood", (-1.35 + 2.45, -3.55, 1.50), (-1.35 + 0.02, 0.05, 1.18), 32, 32),
    ("iron_front", "Iron", (1.35, -4.45, 1.22), (1.35, 0, 1.19), 34, 0),
    ("iron_34", "Iron", (1.35 - 2.45, -3.55, 1.50), (1.35 - 0.02, 0.05, 1.18), 32, 26),
]
tiles = []
for tag, variant, cpos, ctgt, lens, ajar in SHOTS:
    for v2, (f, p, l) in DOORS.items():
        p.rotation_euler = (0, 0, math.radians(ajar if v2 == variant else 0))
    cam.location = cpos
    cam_data.lens = lens
    look_at(cam, ctgt)
    out = os.path.join(TMP_DIR, f"{tag}.png")
    scene.render.filepath = out
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(out)
    arr = np.array(img.pixels[:], dtype=np.float32).reshape(720, 320, 4)
    tiles.append(arr)
    bpy.data.images.remove(img)

for f, p, l in DOORS.values():
    p.rotation_euler = (0, 0, 0)

sheet = np.concatenate(tiles, axis=1)
for cx in (320, 640, 960):
    sheet[:, cx - 1:cx + 1, :3] = 0.05
final = bpy.data.images.new("PRV_Sheet", 1280, 720, alpha=False)
final.pixels.foreach_set(sheet.ravel())
final.filepath_raw = PREVIEW_PATH
final.file_format = "PNG"
final.save()
bpy.data.images.remove(final)
for fn in os.listdir(TMP_DIR):
    os.remove(os.path.join(TMP_DIR, fn))
os.rmdir(TMP_DIR)

bpy.ops.wm.save_as_mainfile(filepath=SCENE_PATH, compress=True)
for k, (tris, size, path) in REPORT.items():
    print(f"DOOR_REPORT {k}: tris={tris} glb={size / 1024:.1f}KB -> {path}")
print("PREVIEW ->", PREVIEW_PATH)

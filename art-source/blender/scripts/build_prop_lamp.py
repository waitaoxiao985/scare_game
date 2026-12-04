"""《幸福里 404》90 年代老楼绿白搪瓷声控吊灯（可复现脚本）。

运行（PowerShell 5.1）：
  & "F:\\Blender\\blender-4.5.17-windows-x64\\blender.exe" -b --factory-startup -P "d:\\scare_game\\art-source\\blender\\scripts\\build_prop_lamp.py"

产出：
  exports/prop_lamp_90s.glb
  blender/scenes/prop_lamp_90s.blend
  references/prop_lamp_preview.png（1280x720 双栏：左 3/4 暖黄亮灯全貌，右近景仰斜特写）

坐标：原点在吸顶座顶面中心 (0, 0, 0)，灯体沿 Blender -Z（glTF -Y）下垂约 0.48m。
节点：
  - LampFixture：胶木吸顶座+声控小盒、双股麻花黑吊线、老式白瓷/胶木 E27 灯座与铜灯罩卡口、外墨绿内纯白掉瓷锈边搪瓷锥形灯罩
  - LampBulb：独立节点，原点严格位于 Blender (0, 0, -0.43) -> glTF (0, -0.43, 0)，独立暖黄自发光材质供游戏动态切红/闪烁
"""

import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.environ.get("XINGFULI_ART_ROOT", r"D:/scare_game/art-source")
EXPORT_PATH = os.path.join(ROOT, "exports", "prop_lamp_90s.glb")
SCENE_PATH = os.path.join(ROOT, "blender", "scenes", "prop_lamp_90s.blend")
PREVIEW_PATH = os.path.join(ROOT, "references", "prop_lamp_preview.png")
TMP_DIR = os.path.join(ROOT, "references", "_tmp_lamp")
for d in (os.path.dirname(EXPORT_PATH), os.path.dirname(SCENE_PATH), TMP_DIR):
    os.makedirs(d, exist_ok=True)

TEX = 512
BULB_ORIGIN = Vector((0.0, 0.0, -0.43))  # Blender; glTF (0, -0.43, 0)

# ---------------------------------------------------------------- scene reset
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
try:
    scene.render.engine = "BLENDER_EEVEE_NEXT"
except TypeError:
    scene.render.engine = "BLENDER_EEVEE"
scene.unit_settings.system = "METRIC"

# ================================================================ noise & PBR texture utils
RNG = np.random.default_rng(1994)


def vnoise(h, w, cy, cx, tile_x=False):
    ny, nx = int(cy), int(cx)
    g = RNG.random((ny + 2, nx + 2))
    if tile_x:
        g[:, nx] = g[:, 0]
        g[:, nx + 1] = g[:, 1]
    ys = np.linspace(0, ny, h, endpoint=False)
    xs = np.linspace(0, nx, w, endpoint=False)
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
    return (a + (b - a) * fx[None, :]) * (1 - fy[:, None]) + (c + (d - c) * fx[None, :]) * fy[:, None]


def fbm(h, w, cy, cx, octaves=4, gain=0.5, tile_x=False):
    tot = np.zeros((h, w))
    amp, norm = 1.0, 0.0
    for o in range(octaves):
        tot += amp * vnoise(h, w, cy * 2 ** o, cx * 2 ** o, tile_x=tile_x)
        norm += amp
        amp *= gain
    return tot / norm


def sstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def mix(a, b, t):
    t = t[..., None] if np.ndim(t) == 2 else t
    return np.asarray(a) * (1.0 - t) + np.asarray(b) * t


def gauss(d, s):
    return np.exp(-((d / s) ** 2))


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
    rgba[..., :3] = np.clip(rgb, 0.0, 1.0)
    img.pixels.foreach_set(rgba.ravel())
    img.file_format = "PNG"
    img.pack()
    return img


def tex_enamel_shade():
    """512x512 搪瓷灯罩 UV 图集：
    u = 沿圆周 [0..1]（无缝拼接）；
    v ∈ [0.00..0.48] = 内壁纯白泛黄搪瓷（v=0 靠近灯头，v=0.48 靠近罩口）
    v ∈ [0.48..0.54] = 卷边罩沿（磕碰掉瓷露黑铁锈重灾区）
    v ∈ [0.54..1.00] = 外壁墨绿老搪瓷（v=0.54 靠近罩沿，v=1.0 靠近顶部卡口）
    """
    n = TEX
    v = np.linspace(0, 1, n)[:, None]
    u = np.linspace(0, 1, n)[None, :]
    mott = fbm(n, n, 6, 8, 4, tile_x=True)
    fine = fbm(n, n, 24, 32, 4, tile_x=True)
    dust = fbm(n, n, 10, 12, 3, tile_x=True)

    # 内壁暖白搪瓷（顶部靠近灯泡微烤黄 + 零星老旧蚊虫污点）
    inner_col = mix((0.88, 0.86, 0.79), (0.76, 0.73, 0.65), sstep(0.35, 0.80, mott))
    scorch = np.clip(1.0 - v / 0.22, 0.0, 1.0) * (0.55 + 0.45 * dust)
    inner_col = mix(inner_col, (0.54, 0.45, 0.32), scorch * 0.58)
    specks = sstep(0.84, 0.89, fbm(n, n, 48, 64, 2, tile_x=True)) * (v < 0.46)
    inner_col = mix(inner_col, (0.20, 0.16, 0.12), specks * 0.65)

    # 外壁 90 年代经典深墨绿搪瓷（顶部积灰泛乌）
    outer_col = mix((0.045, 0.20, 0.105), (0.095, 0.30, 0.175), sstep(0.30, 0.78, mott))
    top_dust = sstep(0.76, 0.99, v) * (0.5 + 0.5 * dust)
    outer_col = mix(outer_col, (0.14, 0.15, 0.12), top_dust * 0.55)

    # 内外分界（卷边处过渡）
    is_outer = sstep(0.495, 0.525, v)
    col = mix(inner_col, outer_col, is_outer)

    # 掉瓷露黑铁底与铁锈：集中在罩沿卷边 v≈0.505（呈断续磕碰状，非整圈棕边）、顶部卡口与外壁磕碰点
    rim_mod = sstep(0.28, 0.72, fbm(n, n, 4, 14, 3, tile_x=True))
    rim_band = gauss(v - 0.506, 0.017) * (0.28 + 0.92 * rim_mod)
    neck_band = gauss(v - 0.975, 0.024)
    # 几处不规则磕碰斑块（沿圆周分布）
    knocks = np.zeros((n, n))
    for ku, kv, ks in ((0.12, 0.58, 0.036), (0.36, 0.54, 0.040), (0.64, 0.63, 0.032),
                       (0.84, 0.55, 0.034), (0.26, 0.43, 0.026), (0.70, 0.44, 0.028)):
        du = np.minimum(np.abs(u - ku), 1.0 - np.abs(u - ku))
        knocks += gauss(np.hypot(du * 1.15, (v - kv) * 1.4), ks)
    chip_val = fine * 0.58 + rim_band * 0.68 + neck_band * 0.42 + knocks * 0.46
    chip = sstep(0.735, 0.76, chip_val)
    black_rim = sstep(0.705, 0.735, chip_val) * (1.0 - chip)  # 搪瓷剥落特有的黑蓝底釉边

    rust_n = fbm(n, n, 32, 32, 4, tile_x=True)
    rust_mask = chip * sstep(0.32, 0.66, rust_n + 0.22 * rim_band)
    rust_col = mix((0.40, 0.15, 0.055), (0.20, 0.075, 0.03), fbm(n, n, 40, 40, 3, tile_x=True))
    iron_base = np.array((0.08, 0.085, 0.095))

    col = mix(col, (0.04, 0.045, 0.055), black_rim * 0.92)
    col = mix(col, iron_base, chip)
    col = mix(col, rust_col, rust_mask)

    # 搪瓷本体高光清透（rough 0.22~0.35），积灰/掉瓷锈迹粗糙（0.78~0.92）
    rough = 0.23 + 0.14 * mott + 0.28 * top_dust + 0.15 * scorch
    rough = rough * (1.0 - chip) + (0.68 + 0.24 * rust_mask) * chip
    metal = 0.08 * (1.0 - chip) + 0.45 * chip * (1.0 - rust_mask)
    ao = 1.0 - 0.28 * top_dust - 0.18 * scorch
    orm = np.dstack((np.clip(ao, 0, 1), np.clip(rough, 0, 1), np.clip(metal, 0, 1)))

    hgt = 1.0 - 0.78 * chip - 0.25 * black_rim + 0.04 * mott + rust_mask * (0.22 * rust_n)
    nrm = normal_from_height(hgt, 6.0)
    return (make_image("TEX_LampEnamel_BaseColor", col),
            make_image("TEX_LampEnamel_ORM", orm, True),
            make_image("TEX_LampEnamel_Normal", nrm, True))


def tex_fixture_atlas():
    """512x512 配件图集：
    - 下半 v ∈ [0.00..0.50]：老式黑胶木（u<0.5 吸顶座/声控盒微尘划痕；u>=0.5 编织麻花黑吊线）
    - 上半 v ∈ [0.50..1.00]：u<0.5 泛黄污渍白瓷灯座；u>=0.5 氧化老黄铜卡口/螺钉
    """
    n = TEX
    v = np.linspace(0, 1, n)[:, None]
    u = np.linspace(0, 1, n)[None, :]
    m1 = fbm(n, n, 8, 8, 4)
    m2 = fbm(n, n, 28, 28, 4)

    # 1. 老黑胶木（微暖黑褐 + 灰尘划痕）
    bakelite = mix((0.065, 0.058, 0.052), (0.14, 0.125, 0.11), sstep(0.40, 0.82, m1))
    bakelite = mix(bakelite, (0.24, 0.22, 0.19), sstep(0.75, 0.88, m2) * 0.45)
    bak_r = 0.34 + 0.26 * m1 + 0.18 * sstep(0.75, 0.88, m2)
    bak_m = np.full((n, n), 0.05)
    bak_h = 0.5 + 0.12 * m2

    # 2. 棉布包覆麻花黑吊线（斜向编织纹）
    weave = 0.5 + 0.5 * np.sin((u * 90 + v * 90) * math.pi) * np.sin((u * 90 - v * 90) * math.pi)
    cord = mix((0.05, 0.048, 0.045), (0.13, 0.12, 0.11), weave * 0.65 + m1 * 0.35)
    cord_r = 0.86 + 0.10 * weave
    cord_m = np.zeros((n, n))
    cord_h = 0.5 + 0.35 * weave

    # 3. 老式白瓷 E27 灯座（米白瓷釉 + 油灰污渍）
    porc = mix((0.83, 0.80, 0.73), (0.64, 0.59, 0.50), sstep(0.45, 0.85, m1))
    porc = mix(porc, (0.36, 0.31, 0.24), sstep(0.74, 0.88, m2) * 0.55)
    porc_r = 0.22 + 0.32 * sstep(0.50, 0.88, m1)
    porc_m = np.zeros((n, n))
    porc_h = 0.5 + 0.08 * m2

    # 4. 氧化老铜（灯罩卡口/固定螺钉）
    brass = mix((0.68, 0.52, 0.24), (0.28, 0.22, 0.11), sstep(0.35, 0.78, m1))
    verdigris = sstep(0.76, 0.88, m2)
    brass = mix(brass, (0.20, 0.34, 0.25), verdigris * 0.45)
    brass_r = 0.30 + 0.35 * m1 + 0.25 * verdigris
    brass_m = 0.90 * (1.0 - 0.5 * verdigris)
    brass_h = 0.5 + 0.14 * m2

    top = (v >= 0.5)
    right = (u >= 0.5)
    col = np.where(~top[..., None] & ~right[..., None], bakelite,
          np.where(~top[..., None] & right[..., None], cord,
          np.where(top[..., None] & ~right[..., None], porc, brass)))
    rough = np.where(~top & ~right, bak_r,
            np.where(~top & right, cord_r,
            np.where(top & ~right, porc_r, brass_r)))
    metal = np.where(~top & ~right, bak_m,
            np.where(~top & right, cord_m,
            np.where(top & ~right, porc_m, brass_m)))
    hgt = np.where(~top & ~right, bak_h,
          np.where(~top & right, cord_h,
          np.where(top & ~right, porc_h, brass_h)))

    orm = np.dstack((np.ones((n, n)), np.clip(rough, 0, 1), np.clip(metal, 0, 1)))
    nrm = normal_from_height(hgt, 4.5)
    return (make_image("TEX_LampParts_BaseColor", col),
            make_image("TEX_LampParts_ORM", orm, True),
            make_image("TEX_LampParts_Normal", nrm, True))


# ================================================================ materials
def make_pbr_mat(name, bc=None, orm=None, nrm=None, nrm_strength=0.9):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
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


def make_bulb_mat():
    """独立自发光白炽灯泡材质，与 src/scene/corridorModels.ts L464 对齐，方便游戏切红灯/闪烁。"""
    mat = bpy.data.materials.new("MAT_LampBulb")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (1.0, 0.90, 0.66, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.14
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (0.94, 0.64, 0.24, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 3.2
    elif "Emission" in bsdf.inputs:
        bsdf.inputs["Emission"].default_value = (0.94, 0.64, 0.24, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 3.2
    return mat


# ================================================================ mesh builder
class PartMesh:
    """支持自定义每顶/每环 UV 的轻量多材质网格组装器。"""

    def __init__(self, mats):
        self.mats = mats
        self.verts = []
        self.faces = []
        self.f_uvs = []
        self.f_mat = []
        self.f_smooth = []

    def add_lathe(self, profile, segs, mat, smooth=True, uv_rect=(0, 0, 1, 1),
                  cap_top=False, cap_bot=False, offset=Vector((0, 0, 0))):
        """profile: [(r, z, v_norm), ...], u_norm 沿圆周 [0..1]。"""
        u0, v0, u1, v1 = uv_rect
        mi = self.mats.index(mat)
        rings = []
        for r, z, vn in profile:
            ring = []
            for i in range(segs):
                a = 2.0 * math.pi * i / segs
                ring.append(len(self.verts))
                self.verts.append((r * math.cos(a) + offset.x, r * math.sin(a) + offset.y, z + offset.z))
            rings.append((ring, vn))
        for k in range(len(rings) - 1):
            r_a, va = rings[k]
            r_b, vb = rings[k + 1]
            v_a = v0 + va * (v1 - v0)
            v_b = v0 + vb * (v1 - v0)
            for i in range(segs):
                j = (i + 1) % segs
                ua = u0 + (i / segs) * (u1 - u0)
                ub = u0 + ((i + 1) / segs) * (u1 - u0)
                self.faces.append([r_a[i], r_a[j], r_b[j], r_b[i]])
                self.f_uvs.append([(ua, v_a), (ub, v_a), (ub, v_b), (ua, v_b)])
                self.f_mat.append(mi)
                self.f_smooth.append(smooth)
        if cap_top:
            ring, vn = rings[0]
            vc = v0 + vn * (v1 - v0)
            uc = 0.5 * (u0 + u1)
            self.faces.append(list(reversed(ring)))
            self.f_uvs.append([(uc, vc)] * segs)
            self.f_mat.append(mi)
            self.f_smooth.append(False)
        if cap_bot:
            ring, vn = rings[-1]
            vc = v0 + vn * (v1 - v0)
            uc = 0.5 * (u0 + u1)
            self.faces.append(list(ring))
            self.f_uvs.append([(uc, vc)] * segs)
            self.f_mat.append(mi)
            self.f_smooth.append(False)

    def add_twisted_cord(self, z_top, z_bot, mat, uv_rect, turns=7.5, steps=22,
                         strand_r=0.0044, helix_r=0.0040, tube_segs=5):
        """双股真实麻花黑吊线（极低面、强辨识度）。"""
        u0, v0, u1, v1 = uv_rect
        mi = self.mats.index(mat)
        for phase in (0.0, math.pi):
            rings = []
            for s in range(steps + 1):
                t = s / steps
                z = z_top + (z_bot - z_top) * t
                ang = phase + 2.0 * math.pi * turns * t
                # 螺旋中心点
                cx, cy = helix_r * math.cos(ang), helix_r * math.sin(ang)
                # 切线与径向/副法线
                dz = z_bot - z_top
                tx = -helix_r * 2.0 * math.pi * turns * math.sin(ang)
                ty = helix_r * 2.0 * math.pi * turns * math.cos(ang)
                T = Vector((tx, ty, dz)).normalized()
                R = Vector((math.cos(ang), math.sin(ang), 0.0))
                B = T.cross(R).normalized()
                R = B.cross(T).normalized()
                ring = []
                for k in range(tube_segs):
                    phi = 2.0 * math.pi * k / tube_segs
                    p = Vector((cx, cy, z)) + (R * math.cos(phi) + B * math.sin(phi)) * strand_r
                    ring.append(len(self.verts))
                    self.verts.append((p.x, p.y, p.z))
                rings.append((ring, t))
            for s in range(steps):
                ra, ta = rings[s]
                rb, tb = rings[s + 1]
                va = v0 + ta * (v1 - v0)
                vb = v0 + tb * (v1 - v0)
                for k in range(tube_segs):
                    kn = (k + 1) % tube_segs
                    ua = u0 + (k / tube_segs) * (u1 - u0)
                    ub = u0 + ((k + 1) / tube_segs) * (u1 - u0)
                    self.faces.append([ra[k], ra[kn], rb[kn], rb[k]])
                    self.f_uvs.append([(ua, va), (ub, va), (ub, vb), (ua, vb)])
                    self.f_mat.append(mi)
                    self.f_smooth.append(True)

    def add_box(self, mn, mx, mat, uv_rect, bevel=0.0, seg=1):
        u0, v0, u1, v1 = uv_rect
        mi = self.mats.index(mat)
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        sz = [mx[i] - mn[i] for i in range(3)]
        ct = [(mx[i] + mn[i]) / 2.0 for i in range(3)]
        for v in bm.verts:
            v.co = Vector((v.co.x * sz[0] + ct[0], v.co.y * sz[1] + ct[1], v.co.z * sz[2] + ct[2]))
        if bevel > 0:
            bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, offset_type="OFFSET",
                            segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)
        bm.verts.ensure_lookup_table()
        bm.normal_update()
        off = len(self.verts)
        for v in bm.verts:
            self.verts.append((v.co.x, v.co.y, v.co.z))
        for f in bm.faces:
            ax = max(range(3), key=lambda i: abs(f.normal[i]))
            fverts = [off + v.index for v in f.verts]
            fuv = []
            for v in f.verts:
                c = v.co
                if ax == 2:
                    fu = (c.x - mn[0]) / max(sz[0], 1e-6)
                    fv = (c.y - mn[1]) / max(sz[1], 1e-6)
                elif ax == 1:
                    fu = (c.x - mn[0]) / max(sz[0], 1e-6)
                    fv = (c.z - mn[2]) / max(sz[2], 1e-6)
                else:
                    fu = (c.y - mn[1]) / max(sz[1], 1e-6)
                    fv = (c.z - mn[2]) / max(sz[2], 1e-6)
                fuv.append((u0 + fu * (u1 - u0), v0 + fv * (v1 - v0)))
            self.faces.append(fverts)
            self.f_uvs.append(fuv)
            self.f_mat.append(mi)
            self.f_smooth.append(False)
        bm.free()

    def add_cyl(self, center, axis, r, depth, mat, uv_rect, segs=8):
        u0, v0, u1, v1 = uv_rect
        mi = self.mats.index(mat)
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r, radius2=r, depth=depth)
        rot = {"Z": None, "Y": Matrix.Rotation(math.radians(90), 4, "X"),
               "X": Matrix.Rotation(math.radians(90), 4, "Y")}[axis]
        m = Matrix.Translation(Vector(center))
        if rot:
            m = m @ rot
        bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
        bm.verts.ensure_lookup_table()
        bm.normal_update()
        off = len(self.verts)
        for v in bm.verts:
            self.verts.append((v.co.x, v.co.y, v.co.z))
        axis_v = {"X": Vector((1, 0, 0)), "Y": Vector((0, 1, 0)), "Z": Vector((0, 0, 1))}[axis]
        for f in bm.faces:
            self.faces.append([off + v.index for v in f.verts])
            self.f_uvs.append([(0.5 * (u0 + u1), 0.5 * (v0 + v1))] * len(f.verts))
            self.f_mat.append(mi)
            self.f_smooth.append(abs(f.normal.dot(axis_v)) < 0.5)
        bm.free()

    def build(self, name, origin=Vector((0, 0, 0))):
        me = bpy.data.meshes.new(name + "_mesh")
        me.from_pydata(self.verts, [], self.faces)
        me.update()
        uvl = me.uv_layers.new(name="UVMap")
        for p in me.polygons:
            p.material_index = self.f_mat[p.index]
            p.use_smooth = self.f_smooth[p.index]
            uvs = self.f_uvs[p.index]
            for li, uv in zip(p.loop_indices, uvs):
                uvl.data[li].uv = uv
        if origin.length > 0:
            me.transform(Matrix.Translation(-origin))
        # 修正可能翻转的局部法线（保留自定义朝向，仅确保流形外壳法线朝外）
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
        for m in self.mats:
            me.materials.append(bpy.data.materials[m])
        obj = bpy.data.objects.new(name, me)
        obj.location = origin
        bpy.context.scene.collection.objects.link(obj)
        return obj


# ================================================================ build assets
ebc, eorm, enrm = tex_enamel_shade()
make_pbr_mat("MAT_LampEnamel", bc=ebc, orm=eorm, nrm=enrm, nrm_strength=1.0)

pbc, porm, pnrm = tex_fixture_atlas()
make_pbr_mat("MAT_LampParts", bc=pbc, orm=porm, nrm=pnrm, nrm_strength=0.85)

make_bulb_mat()

UV_BAKELITE = (0.02, 0.02, 0.48, 0.48)
UV_CORD = (0.52, 0.02, 0.98, 0.48)
UV_PORCELAIN = (0.02, 0.52, 0.48, 0.98)
UV_BRASS = (0.52, 0.52, 0.98, 0.98)
UV_ENAMEL = (0.0, 0.0, 1.0, 1.0)


def build_lamp():
    fx = PartMesh(["MAT_LampEnamel", "MAT_LampParts"])

    # 1. 黑色老式胶木吸顶座（顶面紧贴 z=0）
    canopy_prof = [
        (0.068,  0.000, 0.00),
        (0.068, -0.008, 0.18),
        (0.052, -0.024, 0.60),
        (0.022, -0.032, 0.82),
        (0.011, -0.043, 1.00),
    ]
    fx.add_lathe(canopy_prof, 12, "MAT_LampParts", smooth=True, uv_rect=UV_BAKELITE, cap_top=True, cap_bot=True)
    # 吸顶座双铜固定螺钉
    for sx in (-0.056, 0.056):
        fx.add_cyl((sx, 0.0, -0.010), "Z", 0.0045, 0.005, "MAT_LampParts", UV_BRASS, segs=6)

    # 2. 紧贴吸顶座的 90 年代老式声控感应小盒（带声控圆孔凹槽 + 光敏窗口）
    fx.add_box((0.052, -0.022, -0.028), (0.104, 0.022, 0.000), "MAT_LampParts", UV_BAKELITE, bevel=0.0025)
    # 声控小圆孔金属/暗色收音环（朝下斜前方可见）
    fx.add_cyl((0.082, -0.006, -0.029), "Z", 0.0075, 0.003, "MAT_LampParts", UV_BRASS, segs=6)
    fx.add_cyl((0.082, 0.010, -0.029), "Z", 0.0040, 0.003, "MAT_LampParts", UV_PORCELAIN, segs=6)

    # 3. 双股平滑麻花黑吊线（z = -0.042 到 -0.305，每圈约 5 段保证丝滑螺旋）
    fx.add_twisted_cord(-0.042, -0.305, "MAT_LampParts", UV_CORD, turns=3.6, steps=18,
                        strand_r=0.0044, helix_r=0.0034, tube_segs=4)

    # 4. 老式胶木顶帽 + 铜灯罩卡口（带3枚滚花铜螺钉）+ 白瓷 E27 灯座
    cap_prof = [
        (0.012, -0.300, 0.00),
        (0.021, -0.312, 0.45),
        (0.026, -0.326, 1.00),
    ]
    fx.add_lathe(cap_prof, 10, "MAT_LampParts", smooth=True, uv_rect=UV_BAKELITE, cap_top=True)

    # 黄铜灯罩锁紧卡口颈环
    brass_collar = [
        (0.026, -0.322, 0.00),
        (0.036, -0.330, 0.50),
        (0.029, -0.338, 1.00),
    ]
    fx.add_lathe(brass_collar, 10, "MAT_LampParts", smooth=True, uv_rect=UV_BRASS)
    for k in range(3):
        a = math.radians(k * 120 + 30)
        fx.add_cyl((0.038 * math.cos(a), 0.038 * math.sin(a), -0.330),
                   "X" if abs(math.cos(a)) > 0.5 else "Y",
                   0.0032, 0.008, "MAT_LampParts", UV_BRASS, segs=6)

    # 白瓷 E27 灯头主体（挂在灯罩内部上方，向下托住灯泡）
    porc_prof = [
        (0.027, -0.332, 0.00),
        (0.029, -0.350, 0.35),
        (0.024, -0.376, 0.80),
        (0.018, -0.386, 1.00),
    ]
    fx.add_lathe(porc_prof, 10, "MAT_LampParts", smooth=True, uv_rect=UV_PORCELAIN, cap_bot=True)
    # E27 金属螺纹口外露一小截（供灯泡旋入）
    e27_prof = [
        (0.0155, -0.382, 0.00),
        (0.0150, -0.398, 1.00),
    ]
    fx.add_lathe(e27_prof, 10, "MAT_LampParts", smooth=True, uv_rect=UV_BRASS, cap_bot=True)

    # 5. 经典 90 年代外墨绿内纯白搪瓷锥形灯罩（外径 0.42m，实心双面含卷边，微微露出温暖发光灯泡）
    shade_prof = [
        (0.029, -0.332, 0.02),  # 内壁顶部靠近白瓷座
        (0.088, -0.352, 0.18),
        (0.162, -0.388, 0.36),
        (0.205, -0.414, 0.47),  # 罩沿内下角
        (0.211, -0.418, 0.50),  # 卷边最下外缘（掉瓷生锈区）
        (0.212, -0.413, 0.52),  # 卷边外圆珠
        (0.166, -0.383, 0.68),
        (0.092, -0.347, 0.84),
        (0.034, -0.326, 0.97),  # 外壁顶部卡口肩
        (0.029, -0.332, 1.00),  # 闭合回内壁顶部
    ]
    fx.add_lathe(shade_prof, 22, "MAT_LampEnamel", smooth=True, uv_rect=UV_ENAMEL)

    fixture_obj = fx.build("LampFixture")

    # 6. 独立节点 LampBulb：原点严格在 Blender (0, 0, -0.43) -> glTF (0, -0.43, 0)
    #    经典泪滴形白炽灯泡（A60 轮廓），总下垂底端达 z = -0.482m（约 0.48m）
    bb = PartMesh(["MAT_LampBulb"])
    bulb_prof = [
        (0.0135, -0.396, 0.00),  # 旋入灯头的玻璃颈根部
        (0.0165, -0.409, 0.16),
        (0.0275, -0.425, 0.36),
        (0.0365, -0.445, 0.60),  # 泪滴最宽腹围
        (0.0340, -0.462, 0.78),
        (0.0225, -0.474, 0.91),
        (0.0085, -0.481, 0.98),
        (0.0010, -0.482, 1.00),  # 灯泡底部圆尖
    ]
    bb.add_lathe(bulb_prof, 14, "MAT_LampBulb", smooth=True, cap_top=True, cap_bot=True)
    bulb_obj = bb.build("LampBulb", origin=BULB_ORIGIN)

    return fixture_obj, bulb_obj


fixture_obj, bulb_obj = build_lamp()

# ================================================================ export GLB
GLTF_PROPS = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
bpy.ops.object.select_all(action="DESELECT")
for o in (fixture_obj, bulb_obj):
    o.select_set(True)
bpy.context.view_layer.objects.active = fixture_obj
kw = dict(filepath=EXPORT_PATH, export_format="GLB", use_selection=True, export_yup=True,
          export_apply=True, export_animations=False, export_cameras=False, export_lights=False)
if "export_image_format" in GLTF_PROPS:
    kw["export_image_format"] = "JPEG"
for k in ("export_jpeg_quality", "export_image_quality"):
    if k in GLTF_PROPS:
        kw[k] = 84
bpy.ops.export_scene.gltf(**kw)


def tri_count(objs):
    dg = bpy.context.evaluated_depsgraph_get()
    tot = 0
    for o in objs:
        me = o.evaluated_get(dg).to_mesh()
        me.calc_loop_triangles()
        tot += len(me.loop_triangles)
        o.evaluated_get(dg).to_mesh_clear()
    return tot


TRIS = tri_count([fixture_obj, bulb_obj])
GLB_SIZE = os.path.getsize(EXPORT_PATH)

# ================================================================ preview scene (90s corridor ceiling)
prv = bpy.data.collections.new("PREVIEW_SET")
scene.collection.children.link(prv)


def make_env_mat(name, fn):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    fn(mat.node_tree, mat.node_tree.nodes["Principled BSDF"])
    return mat


def ceil_nodes(nt, bsdf):
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 4.5
    noise.inputs["Detail"].default_value = 6.0
    nt.links.new(geo.outputs["Position"], noise.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.34, 0.33, 0.28, 1)
    ramp.color_ramp.elements[1].color = (0.58, 0.56, 0.49, 1)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.90


def wall_nodes(nt, bsdf):
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.0
    nt.links.new(geo.outputs["Position"], noise.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.14, 0.16, 0.14, 1)
    ramp.color_ramp.elements[1].color = (0.28, 0.30, 0.26, 1)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.88


ceil_mat = make_env_mat("PRV_Ceil", ceil_nodes)
wall_mat = make_env_mat("PRV_Wall", wall_nodes)


def prv_box(name, mn, mx, mat):
    pm = PartMesh([mat.name])
    pm.add_box(mn, mx, mat.name, (0, 0, 1, 1))
    o = pm.build(name)
    scene.collection.objects.unlink(o)
    prv.objects.link(o)
    return o


# 天花板底面紧贴 z = 0.000
prv_box("PRV_Ceiling", (-2.4, -2.4, 0.0), (2.4, 2.4, 0.08), ceil_mat)
prv_box("PRV_BackWall", (-2.4, 1.35, -2.6), (2.4, 1.45, 0.05), wall_mat)
prv_box("PRV_LeftWall", (-1.55, -2.4, -2.6), (-1.45, 1.45, 0.05), wall_mat)
prv_box("PRV_RightWall", (1.45, -2.4, -2.6), (1.55, 1.45, 0.05), wall_mat)

world = bpy.data.worlds.new("PRV_World")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.015, 0.018, 0.025, 1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
scene.world = world


def add_light(name, kind, loc, energy, color, size=0.1, rot=None):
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


# 灯泡真实点光源（在灯罩内部下方，照亮内白搪瓷与下方空间）
add_light("PRV_BulbGlow", "POINT", (0.0, 0.0, -0.452), 45, (1.0, 0.68, 0.30), size=0.03)
# 前斜暖黄补光：凸显墨绿搪瓷漆面高光与锈蚀磕碰层次
add_light("PRV_KeyWarm", "AREA", (0.95, -1.15, -0.25), 55, (1.0, 0.82, 0.60), size=0.9,
          rot=(math.radians(82), 0, math.radians(38)))
# 左侧冷调走廊阴影补光：勾勒轮廓与声控盒细节
add_light("PRV_CoolRim", "AREA", (-1.05, -0.80, -0.15), 36, (0.55, 0.72, 1.0), size=1.0,
          rot=(math.radians(84), 0, math.radians(-50)))
# 底部微弱反光：确保特写里能看清内白搪瓷与锈边
add_light("PRV_UnderFill", "AREA", (0.15, -0.65, -0.95), 14, (1.0, 0.78, 0.50), size=0.8,
          rot=(math.radians(-42), 0, 0))

cam_data = bpy.data.cameras.new("PRV_Cam")
cam_data.sensor_fit = "VERTICAL"
cam_data.sensor_height = 24
cam = bpy.data.objects.new("PRV_Cam", cam_data)
prv.objects.link(cam)
scene.camera = cam

scene.render.resolution_x = 640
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
scene.view_settings.exposure = 0.25


def look_at(obj, target):
    d = Vector(target) - obj.location
    obj.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


SHOTS = [
    # 左：暖黄亮灯 3/4 完整视图（含吸顶声控盒、麻花吊线、搪瓷灯罩与发光灯泡）
    ("lamp_full", (0.56, -0.88, -0.26), (0.01, 0.0, -0.24), 38),
    # 右：近景低角度特写（外墨绿+内纯白掉瓷锈边+白瓷灯座+铜卡口+泪滴灯泡）
    ("lamp_closeup", (-0.36, -0.52, -0.56), (0.0, 0.0, -0.40), 46),
]
tiles = []
for tag, cpos, ctgt, lens in SHOTS:
    cam.location = cpos
    cam_data.lens = lens
    look_at(cam, ctgt)
    out = os.path.join(TMP_DIR, f"{tag}.png")
    scene.render.filepath = out
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(out)
    arr = np.array(img.pixels[:], dtype=np.float32).reshape(720, 640, 4)
    tiles.append(arr)
    bpy.data.images.remove(img)

sheet = np.concatenate(tiles, axis=1)
sheet[:, 639:641, :3] = 0.05
final = bpy.data.images.new("PRV_LampSheet", 1280, 720, alpha=False)
final.pixels.foreach_set(sheet.ravel())
final.filepath_raw = PREVIEW_PATH
final.file_format = "PNG"
final.save()
bpy.data.images.remove(final)
for fn in os.listdir(TMP_DIR):
    os.remove(os.path.join(TMP_DIR, fn))
os.rmdir(TMP_DIR)

bpy.ops.wm.save_as_mainfile(filepath=SCENE_PATH, compress=True)
print(f"LAMP_REPORT: tris={TRIS} glb={GLB_SIZE / 1024:.1f}KB -> {EXPORT_PATH}")
print("PREVIEW ->", PREVIEW_PATH)

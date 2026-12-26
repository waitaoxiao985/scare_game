"""《幸福里 404》1999 中国老旧国企筒子楼 1F 叙事化物理阻断（Diegetic Barriers）14 套专属 PBR GLB 构建脚本。

运行（Windows PowerShell 5.1）：
  & "F:\\Blender\\blender-4.5.17-windows-x64\\blender.exe" -b --factory-startup -P "d:\\scare_game\\art-source\\blender\\scripts\\build_1f_barriers_90s.py"

产出目录：
  - `godot-client/assets/models/barrier_*.glb`（14 套无 Draco 压缩自包含 PBR GLB）
  - 预生成中文高清贴图位于 `godot-client/assets/textures/barrier_*.png`（载入并 pack 进 GLB）
  - 4x4 棚拍验收图写入 `art-source/references/barrier_1f_preview_4x4.png`

统一坐标与枢轴契约（Blender 正面 -Y，export_yup=True 导出 Godot/glTF 正面 +Z）：
  1. 4 处切洞封堵门（origin 底面墙中心: minY=0, X居中, Z∈[-D/2,+D/2]）：
     - barrier_unit_gate_sealed.glb        (2.24 x 2.58 x 0.24m)
     - barrier_stair_barricade.glb         (2.06 x 2.58 x 0.28m)
     - barrier_backyard_gate_sealed.glb    (2.14 x 2.54 x 0.22m)
     - barrier_west_wing_sealed_gate.glb   (2.06 x 2.54 x 0.26m)
  2. 危梯后景深暗匣（origin 底前中: minY=0, X居中, Z∈[-2.30,0.0]）：
     - barrier_stair_rubble_backdrop.glb   (2.40 x 3.10 x 2.30m)
  3. 贴墙窗/口/明线（origin 背面中心: X居中, Y居中, Z∈[0.0,+D]）：
     - barrier_steel_window_grille.glb     (1.50 x 1.35 x 0.14m)
     - barrier_steel_window_boarded.glb    (1.50 x 1.35 x 0.16m)
     - barrier_garbage_chute_sealed.glb    (0.86 x 1.15 x 0.16m)
     - barrier_duty_window.glb             (0.92 x 0.78 x 0.16m)
     - barrier_corridor_transom.glb        (1.35 x 0.48 x 0.10m)
     - barrier_porcelain_wire_run.glb      (3.00 x 0.12 x 0.06m)
  4. 贴墙落地件（origin 底背中心: minY=0, X居中, Z∈[0.0,+D]）：
     - barrier_shaft_iron_door.glb         (1.20 x 2.15 x 0.12m)
     - barrier_cast_iron_radiator.glb      (0.96 x 0.62 x 0.16m)
  5. 靠墙落地单车（origin 底中心: minY=0, X居中, Z∈[-0.18,+0.18]）：
     - barrier_rusted_bicycle.glb          (1.78 x 1.04 x 0.36m)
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
from mathutils import Euler, Matrix, Vector

REPO_ROOT = r"D:/scare_game"
MODELS_OUT = os.path.join(REPO_ROOT, "godot-client", "assets", "models")
TEX_DIR = os.path.join(REPO_ROOT, "godot-client", "assets", "textures")
PREVIEW_OUT = os.path.join(REPO_ROOT, "art-source", "references", "barrier_1f_preview_4x4.png")
BRAIN_DIR = r"C:\Users\小外套\.gemini\antigravity\brain\05502b89-8ea6-4638-9875-2f93f82399bf"
BRAIN_PREVIEW = os.path.join(BRAIN_DIR, "barrier_1f_preview_4x4.png")

TEX = 512

os.makedirs(MODELS_OUT, exist_ok=True)
os.makedirs(os.path.dirname(PREVIEW_OUT), exist_ok=True)
os.makedirs(BRAIN_DIR, exist_ok=True)


# =============================================================================
# 1. 纯 NumPy 程序化 PBR 噪声与贴图工具（零 PIL 依赖）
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


def normal_from_height(h, strength=1.8):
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


def load_packed_png(filename, data=False):
    full = os.path.join(TEX_DIR, filename)
    if not os.path.exists(full):
        raise FileNotFoundError(f"Missing pre-generated texture: {full}")
    img = bpy.data.images.load(full, check_existing=False)
    if data:
        img.colorspace_settings.name = "Non-Color"
    img.pack()
    return img


# =============================================================================
# 2. Principled BSDF 材质库 & 90 年代筒子楼程序化 PBR 纹理
# =============================================================================
def pbr(
    name,
    color=(0.5, 0.5, 0.5),
    rough=0.72,
    metal=0.0,
    bc=None,
    rimg=None,
    nimg=None,
    nstrength=0.80,
    emit=None,
    emit_str=0.0,
    emit_img=None,
    alpha=1.0,
    ior=1.48,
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


def gen_painted_steel(name, seed, paint_col=(0.14, 0.28, 0.21), rust_amt=0.38, metal_val=0.45, bot_rust_str=0.55):
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    n1 = fbm(n, 7, 7, 5, rng)
    n2 = fbm(n, 24, 24, 4, rng)
    drip = fbm(n, 26, 4, 4, rng)
    paint = np.array(paint_col, np.float32) * (0.78 + 0.36 * n1)[..., None]
    rust_a = np.array([0.34, 0.14, 0.06], np.float32)
    rust_b = np.array([0.16, 0.08, 0.045], np.float32)
    rust_c = mix(rust_b, rust_a, n2)
    bot_rust = np.clip((0.26 - yy) * 3.4, 0.0, 1.0) * bot_rust_str
    streaks = np.clip((drip - 0.54) * 3.2, 0.0, 1.0) * (1.0 - yy * 0.45) * 0.35
    rmask = np.clip((n1 * 0.68 + n2 * 0.32 + bot_rust + streaks - (1.0 - rust_amt)) * 3.4, 0.0, 1.0)
    bc = mix(paint, rust_c, rmask)
    bc = mix(bc, np.array([0.07, 0.07, 0.065], np.float32), np.clip((n2 - 0.64) * 2.2, 0.0, 0.34))
    h = 0.72 - rmask * 0.38 + n2 * 0.14
    r = np.clip(0.42 + 0.18 * n2 + rmask * 0.44, 0.30, 0.96)
    nrm = normal_from_height(h, 2.6)
    return pbr(
        f"MAT_{name}",
        rough=0.62,
        metal=metal_val,
        bc=make_image(f"T_{name}_BC", bc),
        rimg=make_image(f"T_{name}_R", r, data=True, half=True),
        nimg=make_image(f"T_{name}_N", nrm, data=True, half=True),
        nstrength=0.85,
    )


def gen_dark_rust_iron(name, seed, rust_amt=0.62, metal_val=0.72):
    return gen_painted_steel(name, seed, paint_col=(0.14, 0.14, 0.15), rust_amt=rust_amt, metal_val=metal_val)


def gen_peeling_white_steel(name, seed, rust_amt=0.35):
    return gen_painted_steel(name, seed, paint_col=(0.74, 0.73, 0.68), rust_amt=rust_amt, metal_val=0.28)


def gen_rough_plank_wood(name, seed, dark=(0.24, 0.16, 0.09), light=(0.44, 0.32, 0.19)):
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    grain = fbm(n, 36, 4, 4, rng)
    fine = fbm(n, 64, 14, 3, rng)
    blotch = fbm(n, 7, 7, 4, rng)
    bc = mix(np.array(dark, np.float32), np.array(light, np.float32), grain * 0.7 + fine * 0.3)
    # Dark weathered nail stains & damp spots
    grime = np.clip((blotch - 0.50) * 2.2, 0.0, 1.0)
    bc = mix(bc, np.array([0.09, 0.075, 0.06], np.float32), grime * 0.42)
    h = 0.52 + 0.30 * grain + 0.18 * fine
    r = np.clip(0.76 + 0.18 * blotch, 0.62, 0.98)
    nrm = normal_from_height(h, 2.8)
    return pbr(
        f"MAT_{name}",
        rough=0.84,
        metal=0.0,
        bc=make_image(f"T_{name}_BC", bc),
        rimg=make_image(f"T_{name}_R", r, data=True, half=True),
        nimg=make_image(f"T_{name}_N", nrm, data=True, half=True),
        nstrength=0.90,
    )


def gen_concrete_stone(name, seed, base_col=(0.38, 0.38, 0.36), damp=0.35):
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    n1 = fbm(n, 8, 8, 5, rng)
    n2 = fbm(n, 28, 28, 4, rng)
    bc = np.array(base_col, np.float32) * (0.76 + 0.42 * n1)[..., None]
    bc = mix(bc, np.array([0.16, 0.155, 0.14], np.float32), np.clip((n2 - 0.55) * 2.2, 0.0, 0.42))
    if damp > 0:
        dmask = np.clip((0.35 - yy) * 2.8, 0.0, 1.0) * (0.5 + 0.6 * n1) * damp
        bc = mix(bc, np.array([0.10, 0.10, 0.095], np.float32), np.clip(dmask, 0.0, 0.65))
    h = 0.50 + 0.32 * n1 + 0.18 * n2
    r = np.clip(0.82 + 0.14 * n2 - damp * 0.12 * np.clip(1.0 - yy * 2.2, 0.0, 1.0), 0.55, 0.98)
    nrm = normal_from_height(h, 2.6)
    return pbr(
        f"MAT_{name}",
        rough=0.86,
        metal=0.0,
        bc=make_image(f"T_{name}_BC", bc),
        rimg=make_image(f"T_{name}_R", r, data=True, half=True),
        nimg=make_image(f"T_{name}_N", nrm, data=True, half=True),
        nstrength=0.85,
    )


def gen_red_brick_wall(name, seed):
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    n1 = fbm(n, 8, 8, 4, rng)
    n2 = fbm(n, 32, 32, 4, rng)
    rows = 12.0
    cols = 6.0
    ry = yy * rows
    row_i = np.floor(ry).astype(np.int32)
    rx = xx * cols + (row_i % 2) * 0.5
    fy = ry - np.floor(ry)
    fx = rx - np.floor(rx)
    mortar = ((fy < 0.13) | (fy > 0.94) | (fx < 0.07) | (fx > 0.96)).astype(np.float32)
    # Sloppy trowel mortar spillover
    slop = np.clip((n1 - 0.58) * 3.0, 0.0, 1.0) * 0.45
    mortar_m = np.clip(mortar + slop * 0.55, 0.0, 1.0)
    brick_var = vnoise(n, n, 12, 6, rng)
    brick_a = np.array([0.44, 0.17, 0.12], np.float32)
    brick_b = np.array([0.28, 0.11, 0.085], np.float32)
    brick_col = mix(brick_b, brick_a, brick_var * 0.65 + n2 * 0.35)
    mortar_col = np.array([0.46, 0.45, 0.42], np.float32) * (0.82 + 0.32 * n2)[..., None]
    bc = mix(brick_col, mortar_col, mortar_m)
    bc = mix(bc, np.array([0.12, 0.11, 0.10], np.float32), np.clip((n1 - 0.60) * 1.8, 0.0, 0.35))
    h = (1.0 - mortar * 0.55) * (0.68 + 0.22 * n2) + slop * 0.15
    r = np.clip(0.84 + 0.12 * n2, 0.72, 0.98)
    nrm = normal_from_height(h, 3.2)
    return pbr(
        f"MAT_{name}",
        rough=0.88,
        metal=0.0,
        bc=make_image(f"T_{name}_BC", bc),
        rimg=make_image(f"T_{name}_R", r, data=True, half=True),
        nimg=make_image(f"T_{name}_N", nrm, data=True, half=True),
        nstrength=1.05,
    )


def gen_wire_frosted_glass(name, seed, alpha=0.52, tint=(0.36, 0.44, 0.42), wired=True):
    n = 256
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    f1 = fbm(n, 8, 8, 4, rng)
    drip = fbm(n, 18, 4, 3, rng)
    bc = np.array(tint, np.float32) * (0.76 + 0.34 * f1)[..., None]
    wire = np.zeros_like(f1)
    if wired:
        gx = (np.abs(((xx * 10.0) % 1.0) - 0.5) > 0.455).astype(np.float32)
        gy = (np.abs(((yy * 10.0) % 1.0) - 0.5) > 0.455).astype(np.float32)
        wire = np.clip(gx + gy, 0.0, 1.0)
        bc = mix(bc, np.array([0.12, 0.14, 0.13], np.float32), wire * 0.72)
    grime = np.clip((drip - 0.48) * 2.4, 0.0, 1.0) * 0.48
    bc = mix(bc, np.array([0.16, 0.16, 0.14], np.float32), grime)
    r = np.clip(0.24 + 0.24 * f1 + grime * 0.38, 0.14, 0.82)
    nrm = normal_from_height(0.5 + 0.22 * f1 + 0.18 * wire, 1.6)
    return pbr(
        f"MAT_{name}",
        rough=0.28,
        metal=0.04,
        bc=make_image(f"T_{name}_BC", bc),
        rimg=make_image(f"T_{name}_R", r, data=True),
        nimg=make_image(f"T_{name}_N", nrm, data=True),
        nstrength=0.55,
        alpha=alpha,
        ior=1.52,
    )


def gen_two_tone_plaster(name, seed):
    """老式筒子楼上白灰下暗绿墙裙（用于危梯塌方暗匣内侧墙）。"""
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    n1 = fbm(n, 7, 7, 5, rng)
    n2 = fbm(n, 24, 24, 4, rng)
    dado = (yy < 0.42).astype(np.float32)
    upper = np.array([0.52, 0.51, 0.46], np.float32) * (0.80 + 0.32 * n1)[..., None]
    lower = np.array([0.14, 0.24, 0.18], np.float32) * (0.76 + 0.38 * n1)[..., None]
    bc = mix(upper, lower, dado)
    # Heavy soot, peeling & moisture
    peel = np.clip((n1 * 0.7 + n2 * 0.3 - 0.56) * 3.0, 0.0, 1.0)
    bc = mix(bc, np.array([0.24, 0.23, 0.21], np.float32), peel * 0.55)
    bc = mix(bc, np.array([0.07, 0.07, 0.065], np.float32), np.clip((0.28 - yy) * 3.0, 0.0, 1.0) * 0.6)
    h = 0.65 - peel * 0.32 + n2 * 0.15
    r = np.clip(0.84 + 0.12 * n2, 0.72, 0.98)
    nrm = normal_from_height(h, 2.4)
    return pbr(
        f"MAT_{name}",
        rough=0.88,
        bc=make_image(f"T_{name}_BC", bc),
        rimg=make_image(f"T_{name}_R", r, data=True, half=True),
        nimg=make_image(f"T_{name}_N", nrm, data=True, half=True),
        nstrength=0.85,
    )


def gen_curtain_cloth(name, seed, col=(0.18, 0.27, 0.38)):
    n = 256
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    f1 = fbm(n, 8, 8, 4, rng)
    weave = (np.sin(xx * n * 1.3) * np.sin(yy * n * 1.3)) * 0.5 + 0.5
    bc = np.array(col, np.float32) * (0.82 + 0.26 * f1 + 0.08 * weave)[..., None]
    bc = mix(bc, np.array([0.14, 0.13, 0.11], np.float32), np.clip((0.25 - yy) * 3.5, 0.0, 0.45))
    nrm = normal_from_height(0.5 + 0.3 * weave + 0.2 * f1, 1.8)
    return pbr(
        f"MAT_{name}",
        rough=0.92,
        bc=make_image(f"T_{name}_BC", bc),
        nimg=make_image(f"T_{name}_N", nrm, data=True),
        nstrength=0.55,
    )


# =============================================================================
# 3. 高精度 BMesh 建筑/阻断构建器 (MB)
# =============================================================================
class MB:
    def __init__(self, mats, uv_scale=1.15, uv_off=(0.5, 0.5)):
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

    def sign_plate(self, cx, y_front, cz, w, h, thick, mat_front, mat_back, rot=(0.0, 0.0, 0.0), wave=0.0):
        """构造带真实厚度与正面 (-Y -> glTF +Z) 精确零镜像 UV 的标牌/封条。"""
        bm = self.bm
        R = Euler(rot, "XYZ").to_matrix()
        piv = Vector((cx, y_front, cz))
        # Backing body (only for rigid metal plates; wavy paper uses matching curved back)
        if thick > 0.001 and abs(wave) <= 1e-5:
            self.box(
                cx - w * 0.5, cx + w * 0.5,
                y_front + 0.001, y_front + thick,
                cz - h * 0.5, cz + h * 0.5,
                mat_back,
                rot=rot,
                pivot=(cx, y_front, cz),
            )
        # Front textured mesh (subdivided along X if wavy paper seal; ALWAYS bows toward -Y, never behind backing!)
        segs = 8 if abs(wave) > 1e-5 else 1
        self.nbox += 1
        bid = self.nbox
        mi = self.mi(mat_front)
        mi_back = self.mi(mat_back)
        grid = []
        grid_b = []
        for ix in range(segs + 1):
            u = ix / segs
            lx = (u - 0.5) * w
            # Gentle outward bow + peeled right edge curl (strictly <= 0 in local Y)
            ly = -(0.5 - 0.5 * math.cos(u * math.pi * 2.0)) * wave
            if u > 0.80 and wave > 0:
                ly -= ((u - 0.80) / 0.20) ** 2 * (wave * 1.4)
            p_bot = piv + R @ Vector((lx, ly, -h * 0.5))
            p_top = piv + R @ Vector((lx, ly, h * 0.5))
            grid.append((bm.verts.new(p_bot), bm.verts.new(p_top), u))
            if abs(wave) > 1e-5:
                pb_bot = piv + R @ Vector((lx, ly + max(0.0025, thick), -h * 0.5))
                pb_top = piv + R @ Vector((lx, ly + max(0.0025, thick), h * 0.5))
                grid_b.append((bm.verts.new(pb_bot), bm.verts.new(pb_top)))
        for ix in range(segs):
            v0b, v0t, u0 = grid[ix]
            v1b, v1t, u1 = grid[ix + 1]
            f = bm.faces.new([v0b, v1b, v1t, v0t])
            f.material_index = mi
            f[self.lbox] = bid
            f.smooth = segs > 1
            for lp, uv in zip(f.loops, [(u0, 0.0), (u1, 0.0), (u1, 1.0), (u0, 1.0)]):
                lp[self.uvl].uv = uv
            if abs(wave) > 1e-5:
                b0b, b0t = grid_b[ix]
                b1b, b1t = grid_b[ix + 1]
                fb = bm.faces.new([b1b, b0b, b0t, b1t])
                fb.material_index = mi_back
                fb[self.lbox] = bid
                fb.smooth = True
        self.explicit_uv.add(bid)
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

    def cyl(self, center, axis, radius, length, mat, segs=12, r2=None, cap_ends=True, rot_euler=None):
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

    def lathe(self, center, profile_rz, mat, segs=16, axis="z", cap_bot=True, cap_top=True):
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
                ang = (s / segs) * 2.0 * math.pi
                ring.append(bm.verts.new(c + R @ Vector((r * math.cos(ang), r * math.sin(ang), z))))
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
        if cap_top and profile_rz[-1][0] > 1e-5:
            f = bm.faces.new(rings[-1])
            f.material_index = mi
            f[self.lbox] = bid
        return bid

    def torus(self, center, major_r, minor_r, mat, maj_segs=18, min_segs=8, axis="y", rot_euler=None, scale=(1.0, 1.0, 1.0)):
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
            R = Matrix.Identity(3)
        if rot_euler is not None:
            R = Euler(rot_euler, "XYZ").to_matrix() @ R
        rings = []
        for i in range(maj_segs):
            a = 2.0 * math.pi * i / maj_segs
            ca, sa = math.cos(a), math.sin(a)
            ring = []
            for j in range(min_segs):
                b = 2.0 * math.pi * j / min_segs
                cb, sb = math.cos(b), math.sin(b)
                lx = (major_r + minor_r * cb) * ca * scale[0]
                ly = (major_r + minor_r * cb) * sa * scale[1]
                lz = minor_r * sb * scale[2]
                ring.append(bm.verts.new(c + R @ Vector((lx, ly, lz))))
            rings.append(ring)
        for i in range(maj_segs):
            r0 = rings[i]
            r1 = rings[(i + 1) % maj_segs]
            for j in range(min_segs):
                jn = (j + 1) % min_segs
                f = bm.faces.new([r0[j], r1[j], r1[jn], r0[jn]])
                f.material_index = mi
                f[self.lbox] = bid
                f.smooth = True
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

    def chain_run(self, points, mat, link_r=0.017, wire_r=0.0052):
        """沿路径生成真实交错 3D 椭圆铁链环。"""
        pts = [Vector(p) for p in points]
        # Resample along polyline every ~0.025m
        sampled = [pts[0]]
        step = link_r * 1.45
        carry = 0.0
        for i in range(len(pts) - 1):
            seg = pts[i + 1] - pts[i]
            L = seg.length
            if L < 1e-5:
                continue
            d = seg / L
            dist = step - carry
            while dist <= L:
                sampled.append(pts[i] + d * dist)
                dist += step
            carry = L - (dist - step)
        for i in range(len(sampled) - 1):
            p0, p1 = sampled[i], sampled[i + 1]
            mid = (p0 + p1) * 0.5
            vec = (p1 - p0).normalized()
            yaw = math.atan2(vec.y, vec.x)
            pitch = -math.asin(max(-1.0, min(1.0, vec.z)))
            roll = (math.pi * 0.5) if (i % 2 == 1) else 0.0
            self.torus(
                mid,
                major_r=link_r,
                minor_r=wire_r,
                mat=mat,
                maj_segs=10,
                min_segs=6,
                axis="z",
                rot_euler=(roll, pitch, yaw),
                scale=(1.32, 0.72, 1.0),
            )

    def padlock(self, center, mat_body, mat_shackle, scale=1.0):
        cx, cy, cz = center
        bw, bd, bh = 0.064 * scale, 0.028 * scale, 0.072 * scale
        self.box(cx - bw * 0.5, cx + bw * 0.5, cy - bd * 0.5, cy + bd * 0.5, cz - bh, cz, mat_body, bevel=0.004 * scale)
        # Keyhole recess
        self.box(cx - 0.006 * scale, cx + 0.006 * scale, cy - bd * 0.5 - 0.002, cy - bd * 0.5 + 0.002, cz - bh * 0.68, cz - bh * 0.42, mat_shackle)
        # U-shackle
        arch = []
        for i in range(9):
            ang = math.pi * i / 8.0
            arch.append((cx - math.cos(ang) * 0.020 * scale, cy, cz + 0.016 * scale + math.sin(ang) * 0.024 * scale))
        pts = [(cx - 0.020 * scale, cy, cz - 0.004 * scale)] + arch + [(cx + 0.020 * scale, cy, cz - 0.004 * scale)]
        self.tube_path(pts, 0.0062 * scale, mat_shackle, segs=7)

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
# 4. 枢轴规范化 & GLB 无 Draco 导出 & 严格自动自检
# =============================================================================
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"


def normalize_pivot(objs, mode="bottom_center"):
    """mode:
      - bottom_center:       glTF minY=0, X centered, Z centered
      - bottom_front_center: glTF minY=0, X centered, maxZ=0 (extends into -Z; Blender min_y=0)
      - back_center:         glTF X centered, Y centered, minZ=0 (extends into +Z; Blender max_y=0)
      - bottom_back_center:  glTF minY=0, X centered, minZ=0 (extends into +Z; Blender max_y=0)
    """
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
    sx = -0.5 * (min(xs) + max(xs))
    if mode == "bottom_center":
        sy = -0.5 * (min(ys) + max(ys))
        sz = -min(zs)
    elif mode == "bottom_front_center":
        sy = -min(ys)
        sz = -min(zs)
    elif mode == "back_center":
        sy = -max(ys)
        sz = -0.5 * (min(zs) + max(zs))
    elif mode == "bottom_back_center":
        sy = -max(ys)
        sz = -min(zs)
    else:
        raise ValueError(f"Unknown pivot mode: {mode}")

    shift = Vector((sx, sy, sz))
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


def export_glb(objs, path, jpeg_q=88):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    kw = dict(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_cameras=False,
        export_lights=False,
        export_draco_mesh_compression_enable=False,
        export_image_format="JPEG",
        export_materials="EXPORT",
    )
    try:
        bpy.ops.export_scene.gltf(export_image_quality=jpeg_q, **kw)
    except TypeError:
        bpy.ops.export_scene.gltf(**kw)
    return os.path.getsize(path)


def inspect_glb_strict(glb_path):
    """解析 GLB 二进制：校验零 NaN、零 Draco、零多余光源/相机、材质贴图完整，并返回精确 Y-up AABB。"""
    with open(glb_path, "rb") as f:
        data = f.read()
    magic, ver, total_len = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF", f"Invalid GLB header: {glb_path}"
    assert total_len == len(data), f"GLB truncated: {glb_path}"

    j_len, j_type = struct.unpack_from("<II", data, 12)
    assert j_type == 0x4E4F534A, f"Missing JSON chunk: {glb_path}"
    gltf = json.loads(data[20 : 20 + j_len].decode("utf-8"))

    bin_off = 20 + j_len
    bin_blob = b""
    if bin_off + 8 <= len(data):
        b_len, b_type = struct.unpack_from("<II", data, bin_off)
        if b_type == 0x004E4942:
            bin_blob = data[bin_off + 8 : bin_off + 8 + b_len]

    exts = set(gltf.get("extensionsUsed", [])) | set(gltf.get("extensionsRequired", []))
    assert "KHR_draco_mesh_compression" not in exts, f"Draco forbidden: {glb_path}"
    assert not gltf.get("cameras"), f"Unexpected cameras in {glb_path}"
    assert "KHR_lights_punctual" not in exts, f"Unexpected lights in {glb_path}"
    assert gltf.get("meshes"), f"Zero meshes in {glb_path}"
    assert gltf.get("materials"), f"Zero materials in {glb_path}"

    # Validate all vertex positions & compute exact Y-up AABB
    vmin = [1e9, 1e9, 1e9]
    vmax = [-1e9, -1e9, -1e9]
    accessors = gltf.get("accessors", [])
    bvs = gltf.get("bufferViews", [])
    pos_acc_indices = set()
    for mesh in gltf["meshes"]:
        for prim in mesh.get("primitives", []):
            pidx = prim.get("attributes", {}).get("POSITION")
            if pidx is not None:
                pos_acc_indices.add(pidx)
    assert pos_acc_indices, f"No POSITION attributes in {glb_path}"

    for pidx in pos_acc_indices:
        acc = accessors[pidx]
        bv = bvs[acc["bufferView"]]
        offset = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
        count = acc["count"]
        stride = bv.get("byteStride", 12)
        for i in range(count):
            x, y, z = struct.unpack_from("<3f", bin_blob, offset + i * stride)
            assert math.isfinite(x) and math.isfinite(y) and math.isfinite(z), f"NaN/Inf vertex in {glb_path}"
            if x < vmin[0]: vmin[0] = x
            if y < vmin[1]: vmin[1] = y
            if z < vmin[2]: vmin[2] = z
            if x > vmax[0]: vmax[0] = x
            if y > vmax[1]: vmax[1] = y
            if z > vmax[2]: vmax[2] = z

    vsize = [vmax[i] - vmin[i] for i in range(3)]
    n_imgs = len(gltf.get("images", []))
    n_mats = len(gltf.get("materials", []))
    return vmin, vmax, vsize, n_mats, n_imgs


# =============================================================================
# 5. 14 套 1999 中国本土阻断 GLB 建模函数
# =============================================================================

# --- [1] barrier_unit_gate_sealed.glb (2.24 x 2.58 x 0.24, bottom_center) ---
def build_unit_gate_sealed():
    m_green = gen_painted_steel("UG_Green", 1101, (0.12, 0.27, 0.20), rust_amt=0.38, metal_val=0.42)
    m_rust = gen_dark_rust_iron("UG_Rust", 1102, rust_amt=0.66, metal_val=0.72)
    m_brass = gen_painted_steel("UG_Brass", 1103, (0.48, 0.37, 0.16), rust_amt=0.28, metal_val=0.78)
    m_stone = gen_concrete_stone("UG_Threshold", 1104, (0.34, 0.35, 0.34), damp=0.45)
    m_glass = gen_wire_frosted_glass("UG_WireGlass", 1105, alpha=0.56)
    m_header = pbr("MAT_UG_Header", rough=0.48, metal=0.22, bc=load_packed_png("barrier_header_unit4.png"))
    m_seal = pbr("MAT_UG_Seal", rough=0.90, metal=0.0, bc=load_packed_png("barrier_seal_demolition.png"))
    m_seal_back = pbr("MAT_UG_SealBack", (0.72, 0.66, 0.52), rough=0.92)

    mb = MB([m_green, m_rust, m_brass, m_stone, m_glass, m_header, m_seal, m_seal_back], uv_scale=1.15)
    W, H, D = 2.24, 2.58, 0.24
    hw, hd = W * 0.5, D * 0.5

    # 1. 花岗岩/水磨石门槛石 (y=0..0.045, full depth 0.24m)
    mb.box(-hw, hw, -hd, hd, 0.0, 0.045, m_stone, bevel=0.005)

    # 2. 外框钢门套（包覆 0.18m 墙体切口边缘，深 0.22m）
    frame_y0, frame_y1 = -0.11, 0.11
    jamb_w = 0.075
    mb.box(-hw, -hw + jamb_w, frame_y0, frame_y1, 0.045, H, m_green, bevel=0.004)
    mb.box(hw - jamb_w, hw, frame_y0, frame_y1, 0.045, H, m_green, bevel=0.004)
    mb.box(-hw, hw, frame_y0, frame_y1, H - 0.075, H, m_green, bevel=0.004)
    # 门扇上方横梁 (y=2.10..2.17)
    mb.box(-hw + jamb_w, hw - jamb_w, frame_y0 + 0.01, frame_y1 - 0.01, 2.10, 2.17, m_green, bevel=0.003)

    # 3. 门头亮子 + 「四号楼 · 一单元」搪瓷标牌
    for mx in (-0.52, 0.0, 0.52):
        mb.box(mx - 0.016, mx + 0.016, -0.025, 0.025, 2.17, H - 0.075, m_green)
    mb.box(-hw + jamb_w + 0.01, hw - jamb_w - 0.01, -0.006, 0.006, 2.17, H - 0.075, m_glass)
    mb.sign_plate(0.0, -0.108, 2.34, 1.12, 0.28, 0.018, m_header, m_green)

    # 4. 双扇绿漆铁栅夹丝玻璃门扇 (left: -1.035..-0.008, right: +0.008..+1.035)
    for side in (-1, 1):
        lx0 = -1.035 if side == -1 else 0.008
        lx1 = -0.008 if side == -1 else 1.035
        # 门扇外框立梃与上下冒头
        stile = 0.055
        mb.box(lx0, lx0 + stile, -0.042, 0.042, 0.050, 2.095, m_green, bevel=0.003)
        mb.box(lx1 - stile, lx1, -0.042, 0.042, 0.050, 2.095, m_green, bevel=0.003)
        mb.box(lx0, lx1, -0.042, 0.042, 0.050, 0.115, m_green, bevel=0.003)
        mb.box(lx0, lx1, -0.042, 0.042, 0.720, 0.780, m_green, bevel=0.003)
        mb.box(lx0, lx1, -0.042, 0.042, 1.100, 1.145, m_green, bevel=0.002)
        mb.box(lx0, lx1, -0.042, 0.042, 2.035, 2.095, m_green, bevel=0.003)
        # 底部冲压钢踢脚板 + 凹框线
        mb.box(lx0 + stile, lx1 - stile, -0.022, 0.022, 0.115, 0.720, m_green)
        mb.box(lx0 + stile + 0.06, lx1 - stile - 0.06, -0.032, -0.020, 0.18, 0.65, m_green, bevel=0.003)
        # 上部 6 根圆钢竖栅栏 + 经典菱形/圆环锻铁饰花
        inner_w = (lx1 - stile) - (lx0 + stile)
        for bi in range(1, 7):
            bx = (lx0 + stile) + inner_w * bi / 7.0
            mb.cyl((bx, -0.018, 1.405), "z", 0.009, 1.26, m_green, segs=8)
        # 经典 90s 门心装饰铁环
        mid_x = 0.5 * (lx0 + lx1)
        mb.torus((mid_x, -0.018, 1.56), 0.11, 0.009, m_green, maj_segs=16, min_segs=6, axis="y")
        # 背后夹丝毛玻璃（右扇右上角留一块破损缺口让雨夜冷光直射进门厅！）
        if side == -1:
            mb.box(lx0 + stile, lx1 - stile, 0.014, 0.024, 0.78, 2.035, m_glass)
        else:
            mb.box(lx0 + stile, lx1 - stile, 0.014, 0.024, 0.78, 1.56, m_glass)
            mb.box(lx0 + stile, mid_x, 0.014, 0.024, 1.56, 2.035, m_glass)
            # 破损缺口边缘残玻璃片
            mb.box(mid_x, mid_x + 0.16, 0.014, 0.024, 1.92, 2.035, m_glass, rot=(0.0, 0.18, 0.0))
        # 合页圆筒
        hx = lx0 - 0.006 if side == -1 else lx1 + 0.006
        for hz in (0.36, 1.08, 1.82):
            mb.cyl((hx, -0.044, hz), "z", 0.014, 0.11, m_rust, segs=8)
        # 门中缝拉手（D形焊铁把手）
        hand_x = -0.085 if side == -1 else 0.085
        mb.tube_path(
            [
                (hand_x, -0.042, 0.96),
                (hand_x, -0.095, 0.98),
                (hand_x, -0.098, 1.18),
                (hand_x, -0.042, 1.20),
            ],
            0.010,
            m_rust,
            segs=8,
        )

    # 5. 双道粗生锈铁链 + 沉重挂锁（死死缠住两扇拉手与邻近栏杆）
    mb.chain_run(
        [
            (-0.18, -0.032, 1.16),
            (-0.095, -0.095, 1.13),
            (0.0, -0.106, 1.06),
            (0.095, -0.095, 1.12),
            (0.18, -0.032, 1.15),
        ],
        m_rust,
        link_r=0.016,
        wire_r=0.0052,
    )
    mb.chain_run(
        [
            (-0.14, -0.068, 1.01),
            (-0.05, -0.108, 0.96),
            (0.04, -0.106, 0.95),
            (0.14, -0.072, 1.02),
        ],
        m_rust,
        link_r=0.015,
        wire_r=0.0048,
    )
    mb.padlock((0.012, -0.104, 0.94), m_brass, m_rust, scale=1.18)

    # 6. 两道交叉斜贴「危房拆迁封条 1999.8」（带微卷边纸感）
    mb.sign_plate(-0.02, -0.062, 1.54, 0.98, 0.21, 0.004, m_seal, m_seal_back, rot=(0.0, math.radians(-14.0), 0.0), wave=0.006)
    mb.sign_plate(0.04, -0.074, 1.48, 0.96, 0.20, 0.004, m_seal, m_seal_back, rot=(0.0, math.radians(17.0), 0.0), wave=0.008)

    obj = mb.finish("barrier_unit_gate_sealed")
    normalize_pivot([obj], "bottom_center")
    return [obj]


# --- [2] barrier_stair_barricade.glb (2.06 x 2.58 x 0.28, bottom_center) ---
def build_stair_barricade():
    m_rust = gen_dark_rust_iron("SB_AngleIron", 1201, rust_amt=0.68, metal_val=0.65)
    m_green = gen_painted_steel("SB_OldBar", 1202, (0.14, 0.24, 0.19), rust_amt=0.52, metal_val=0.45)
    m_wood1 = gen_rough_plank_wood("SB_PlankA", 1203, (0.24, 0.17, 0.10), (0.46, 0.34, 0.20))
    m_wood2 = gen_rough_plank_wood("SB_PlankB", 1204, (0.19, 0.14, 0.09), (0.38, 0.28, 0.17))
    m_sign = pbr("MAT_SB_Sign", rough=0.55, metal=0.25, bc=load_packed_png("barrier_sign_danger_stair.png"))
    m_brick = gen_red_brick_wall("SB_Brick", 1205)
    m_conc = gen_concrete_stone("SB_Conc", 1206, (0.36, 0.36, 0.34), damp=0.42)

    mb = MB([m_rust, m_green, m_wood1, m_wood2, m_sign, m_brick, m_conc], uv_scale=1.2)
    rng = np.random.default_rng(1299)
    W, H = 2.06, 2.58
    hw = W * 0.5

    # 1. 角钢外门框（深 0.22m 严密包覆墙洞）
    mb.box(-hw, -hw + 0.07, -0.11, 0.11, 0.0, H, m_rust, bevel=0.004)
    mb.box(hw - 0.07, hw, -0.11, 0.11, 0.0, H, m_rust, bevel=0.004)
    mb.box(-hw, hw, -0.11, 0.11, H - 0.07, H, m_rust, bevel=0.004)
    mb.box(-hw, hw, -0.11, 0.11, 0.0, 0.04, m_conc, bevel=0.004)

    # 2. 焊死竖向钢筋防盗栅（11根方钢，透出背后塌方危梯！）
    for i in range(11):
        bx = -0.84 + i * (1.68 / 10.0)
        mb.box(bx - 0.012, bx + 0.012, -0.022, 0.022, 0.04, H - 0.07, m_green)
    for hz in (0.48, 1.24, 1.98):
        mb.box(-hw + 0.06, hw - 0.06, -0.028, 0.028, hz - 0.02, hz + 0.02, m_rust)

    # 3. X 形交叉钉死粗毛木板 + 2 条水平加固板（朝向走廊侧 -Y）
    # 水平板
    mb.box(-0.98, 0.99, -0.068, -0.036, 0.56, 0.72, m_wood2, bevel=0.003, rot=(0.0, 0.025, 0.0))
    mb.box(-0.99, 0.97, -0.068, -0.036, 1.82, 1.97, m_wood1, bevel=0.003, rot=(0.0, -0.03, 0.0))
    # 大 X 交叉长木板
    mb.box(-1.08, 1.08, -0.104, -0.070, 1.18, 1.35, m_wood1, bevel=0.004, rot=(0.0, math.radians(37.0), 0.0))
    mb.box(-1.08, 1.08, -0.132, -0.098, 1.20, 1.36, m_wood2, bevel=0.004, rot=(0.0, math.radians(-35.0), 0.0))
    # 粗铁钉头
    for nx, nz in [(-0.84, 0.64), (0.84, 0.64), (-0.84, 1.90), (0.84, 1.90), (-0.72, 0.78), (0.72, 1.76), (-0.70, 1.74), (0.70, 0.76)]:
        mb.cyl((nx, -0.105, nz), "y", 0.008, 0.018, m_rust, segs=6)

    # 4. 略微歪斜的红底白字「危梯塌方 禁止通行」铁皮警示牌（铁丝绑在木板前）
    mb.sign_plate(0.02, -0.138, 1.36, 0.86, 0.43, 0.014, m_sign, m_rust, rot=(0.0, math.radians(-3.8), 0.0))
    # 绑牌铁丝
    for wx in (-0.34, 0.38):
        mb.tube_path([(wx, -0.140, 1.54), (wx, -0.080, 1.62), (wx, -0.020, 1.56)], 0.0038, m_rust, segs=6)

    # 5. 门槛底部散落碎砖与塌落水泥块（限制在 D<=0.28m 内）
    rubble_specs = [
        (-0.68, -0.09, 0.07, (0.11, 0.06, 0.055), m_brick),
        (-0.52, -0.10, 0.05, (0.09, 0.055, 0.045), m_conc),
        (-0.24, -0.08, 0.045, (0.08, 0.05, 0.04), m_brick),
        (0.32, -0.10, 0.06, (0.10, 0.055, 0.05), m_brick),
        (0.56, -0.08, 0.08, (0.12, 0.065, 0.06), m_conc),
        (0.74, -0.09, 0.05, (0.085, 0.05, 0.042), m_brick),
    ]
    for rx, ry, rz, sc, mat in rubble_specs:
        mb.icosphere((rx, ry, rz), 1.0, mat, subdiv=1, scale=sc, rot=tuple(rng.uniform(-0.6, 0.6, 3)), jitter=0.25, rng=rng)

    obj = mb.finish("barrier_stair_barricade")
    normalize_pivot([obj], "bottom_center")
    return [obj]


# --- [3] barrier_stair_rubble_backdrop.glb (2.40 x 3.10 x 2.30, bottom_front_center) ---
def build_stair_rubble_backdrop():
    m_wall = gen_two_tone_plaster("SR_Wall", 1301)
    m_conc = gen_concrete_stone("SR_Conc", 1302, (0.34, 0.34, 0.32), damp=0.48)
    m_dark_conc = gen_concrete_stone("SR_DarkConc", 1303, (0.20, 0.20, 0.19), damp=0.55)
    m_brick = gen_red_brick_wall("SR_Brick", 1304)
    m_rust = gen_dark_rust_iron("SR_Rebar", 1305, rust_amt=0.72, metal_val=0.70)
    m_rail = gen_painted_steel("SR_Rail", 1306, (0.14, 0.28, 0.21), rust_amt=0.50, metal_val=0.45)

    mb = MB([m_wall, m_conc, m_dark_conc, m_brick, m_rust, m_rail], uv_scale=0.85)
    rng = np.random.default_rng(1399)
    W, H, D = 2.40, 3.10, 2.30
    hw = W * 0.5
    wt = 0.08

    # 1. 全封闭暗匣壳（Blender y ∈ [0, +2.30] -> glTF Z ∈ [-2.30, 0]，开口朝 -Y / glTF +Z！）
    mb.box(-hw, hw, 0.0, D, 0.0, 0.04, m_dark_conc)             # 底板
    mb.box(-hw, hw, 0.0, D, H - wt, H, m_dark_conc)             # 顶板
    mb.box(-hw, -hw + wt, 0.0, D, 0.04, H - wt, m_wall, fit=(0.0, 1.0, 0.0, 1.0))         # 左墙（单层绿墙裙）
    mb.box(hw - wt, hw, 0.0, D, 0.04, H - wt, m_wall, fit=(0.0, 1.0, 0.0, 1.0))           # 右墙（单层绿墙裙）
    mb.box(-hw + wt, hw - wt, D - wt, D, 0.04, H - wt, m_wall, fit=(0.0, 1.0, 0.0, 1.0))  # 后墙（单层绿墙裙）

    # 2. 4 级向上老式水泥楼梯踏步（第 4 级与半平台断裂露筋）
    step_w0, step_w1 = -hw + wt, hw - wt - 0.12
    for s in range(4):
        sy0 = 0.32 + s * 0.34
        sy1 = sy0 + 0.36
        sz1 = 0.04 + (s + 1) * 0.185
        # Step 4 fractured on right side
        sx1 = step_w1 if s < 3 else 0.42
        mb.box(step_w0, sx1, sy0, sy1, 0.04, sz1, m_conc, bevel=0.006)
        # 踏步防滑黑铁边条
        mb.box(step_w0, sx1, sy0 - 0.008, sy0 + 0.025, sz1 - 0.015, sz1 + 0.004, m_rust)

    # 后段残存半塌平台
    mb.box(step_w0, 0.35, 1.66, D - wt, 0.04, 0.94, m_conc, bevel=0.008)

    # 3. 从右上塌落斜倾的断裂楼板（强剪影！）
    mb.box(-0.55, 1.08, 0.65, 2.08, 1.18, 1.38, m_dark_conc, bevel=0.012, rot=(math.radians(-22.0), math.radians(-26.0), math.radians(8.0)))
    # 断裂楼板边缘扭曲伸出的 6 根锈蚀钢筋
    for i in range(6):
        rx = -0.35 + i * 0.24
        mb.tube_path(
            [
                (rx, 1.32, 1.48 - i * 0.09),
                (rx + rng.uniform(-0.06, 0.06), 0.96, 1.24 - i * 0.08),
                (rx + rng.uniform(-0.10, 0.10), 0.64, 0.98 - i * 0.07),
            ],
            0.0095,
            m_rust,
            segs=6,
        )

    # 4. 折断倾倒的绿漆铁管楼梯扶手（左侧）
    mb.tube_path(
        [
            (-0.88, 0.44, 0.22),
            (-0.88, 0.44, 1.08),
            (-0.86, 1.18, 1.48),
            (-0.74, 1.54, 1.26),
            (-0.56, 1.78, 0.96),
        ],
        0.022,
        m_rail,
        segs=8,
    )
    for py, pz in [(0.44, 0.22), (0.86, 0.42), (1.26, 0.62)]:
        mb.cyl((-0.88, py, pz + 0.42), "z", 0.014, 0.86, m_rail, segs=8)

    # 5. 台阶与地面堆积的塌落砖块、水泥大渣块
    for _ in range(28):
        px = float(rng.uniform(-0.92, 0.95))
        py = float(rng.uniform(0.28, 1.95))
        base_z = 0.08 + max(0.0, min(0.75, (py - 0.30) * 0.48))
        sc = (float(rng.uniform(0.09, 0.24)), float(rng.uniform(0.08, 0.20)), float(rng.uniform(0.06, 0.16)))
        mat = m_brick if rng.random() < 0.45 else m_conc
        mb.icosphere((px, py, base_z + sc[2] * 0.55), 1.0, mat, subdiv=1, scale=sc, rot=tuple(rng.uniform(-1.0, 1.0, 3)), jitter=0.28, rng=rng)

    obj = mb.finish("barrier_stair_rubble_backdrop")
    normalize_pivot([obj], "bottom_front_center")
    return [obj]


# --- [4] barrier_backyard_gate_sealed.glb (2.14 x 2.54 x 0.22, bottom_center) ---
def build_backyard_gate_sealed():
    m_green = gen_painted_steel("BG_Green", 1401, (0.11, 0.24, 0.18), rust_amt=0.48, metal_val=0.46)
    m_rust = gen_dark_rust_iron("BG_Rust", 1402, rust_amt=0.70, metal_val=0.72)
    m_brass = gen_painted_steel("BG_Brass", 1403, (0.46, 0.35, 0.15), rust_amt=0.32, metal_val=0.76)
    m_stone = gen_concrete_stone("BG_Threshold", 1404, (0.35, 0.36, 0.34), damp=0.50)
    m_seal = pbr("MAT_BG_Seal", rough=0.90, bc=load_packed_png("barrier_seal_demolition.png"))
    m_seal_back = pbr("MAT_BG_SealBack", (0.70, 0.64, 0.50), rough=0.92)

    mb = MB([m_green, m_rust, m_brass, m_stone, m_seal, m_seal_back], uv_scale=1.15)
    W, H, D = 2.14, 2.54, 0.22
    hw, hd = W * 0.5, D * 0.5

    # 门槛石与门框
    mb.box(-hw, hw, -hd, hd, 0.0, 0.04, m_stone, bevel=0.005)
    mb.box(-hw, -hw + 0.065, -0.105, 0.105, 0.04, H, m_green, bevel=0.004)
    mb.box(hw - 0.065, hw, -0.105, 0.105, 0.04, H, m_green, bevel=0.004)
    mb.box(-hw, hw, -0.105, 0.105, H - 0.065, H, m_green, bevel=0.004)
    mb.box(-hw + 0.065, hw - 0.065, -0.055, 0.055, 2.12, 2.175, m_green)

    # 顶部通透亮子铁栅
    for i in range(13):
        tx = -0.94 + i * (1.88 / 12.0)
        mb.cyl((tx, 0.0, 2.33), "z", 0.0085, 0.32, m_rust, segs=8)

    # 双扇大镂空通透铁栅后门（让雨夜后院车棚与铁丝网完全可见！）
    for side in (-1, 1):
        lx0 = -0.995 if side == -1 else 0.010
        lx1 = -0.010 if side == -1 else 0.995
        stile = 0.048
        mb.box(lx0, lx0 + stile, -0.036, 0.036, 0.048, 2.11, m_green, bevel=0.003)
        mb.box(lx1 - stile, lx1, -0.036, 0.036, 0.048, 2.11, m_green, bevel=0.003)
        mb.box(lx0, lx1, -0.036, 0.036, 0.048, 0.10, m_green)
        mb.box(lx0, lx1, -0.036, 0.036, 0.38, 0.43, m_green)
        mb.box(lx0, lx1, -0.036, 0.036, 1.06, 1.11, m_green)
        mb.box(lx0, lx1, -0.036, 0.036, 2.06, 2.11, m_green)
        # 矮防溅铁皮踢脚板 (0.10..0.38m)
        mb.box(lx0 + stile, lx1 - stile, -0.014, 0.014, 0.10, 0.38, m_green)
        # 6 根通透竖圆钢条
        iw = (lx1 - stile) - (lx0 + stile)
        for bi in range(1, 7):
            bx = (lx0 + stile) + iw * bi / 7.0
            mb.cyl((bx, 0.0, 1.24), "z", 0.0095, 1.66, m_green, segs=8)
        # 门把手 + 合页
        hx = lx0 - 0.005 if side == -1 else lx1 + 0.005
        for hz in (0.35, 1.10, 1.84):
            mb.cyl((hx, -0.038, hz), "z", 0.013, 0.10, m_rust, segs=8)
        hand_x = -0.075 if side == -1 else 0.075
        mb.tube_path([(hand_x, -0.035, 0.94), (hand_x, -0.088, 0.96), (hand_x, -0.088, 1.16), (hand_x, -0.035, 1.18)], 0.0095, m_rust, segs=7)

    # 重型铁插销 + 铁链挂锁
    mb.box(-0.18, 0.18, -0.054, -0.036, 1.07, 1.105, m_rust)
    mb.chain_run(
        [(-0.16, -0.030, 1.12), (-0.08, -0.095, 1.06), (0.0, -0.102, 1.00), (0.08, -0.095, 1.06), (0.16, -0.030, 1.12)],
        m_rust,
        link_r=0.016,
        wire_r=0.0052,
    )
    mb.padlock((0.0, -0.100, 0.95), m_brass, m_rust, scale=1.15)

    # 右侧残缺歪斜封条
    mb.sign_plate(0.14, -0.056, 1.52, 0.78, 0.18, 0.003, m_seal, m_seal_back, rot=(0.0, math.radians(-22.0), 0.0), wave=0.010)

    obj = mb.finish("barrier_backyard_gate_sealed")
    normalize_pivot([obj], "bottom_center")
    return [obj]


# --- [5] barrier_west_wing_sealed_gate.glb (2.06 x 2.54 x 0.26, bottom_center) ---
def build_west_wing_sealed_gate():
    m_brick = gen_red_brick_wall("WW_Brick", 1501)
    m_conc = gen_concrete_stone("WW_Mortar", 1502, (0.44, 0.43, 0.40), damp=0.35)
    m_rust = gen_dark_rust_iron("WW_Rust", 1503, rust_amt=0.68, metal_val=0.68)
    m_wood = gen_rough_plank_wood("WW_Plank", 1504, (0.22, 0.15, 0.09), (0.44, 0.32, 0.19))
    m_sign = pbr("MAT_WW_Sign", rough=0.56, metal=0.22, bc=load_packed_png("barrier_sign_west_wing.png"))

    mb = MB([m_brick, m_conc, m_rust, m_wood, m_sign], uv_scale=1.15)
    rng = np.random.default_rng(1599)
    W, H = 2.06, 2.54
    hw = W * 0.5

    # 外框包口钢架（深 0.22m）
    mb.box(-hw, -hw + 0.065, -0.11, 0.11, 0.0, H, m_rust, bevel=0.004)
    mb.box(hw - 0.065, hw, -0.11, 0.11, 0.0, H, m_rust, bevel=0.004)
    mb.box(-hw, hw, -0.11, 0.11, H - 0.065, H, m_rust, bevel=0.004)

    # 下半 1.12m 粗糙半砌红砖墙
    mb.box(-hw + 0.06, hw - 0.06, -0.095, 0.095, 0.0, 1.06, m_brick)
    # 顶部错落不齐的实体砖块与厚水泥灰浆层（真实半拉子砌墙感！）
    brick_w = 0.23
    for i in range(8):
        bx0 = -0.94 + i * 0.238
        top_h = 1.13 if (i % 3 != 1) else 1.20
        if i == 5:
            top_h = 1.08
        mb.box(bx0, bx0 + brick_w, -0.10, 0.10, 1.06, top_h, m_brick, bevel=0.004, rot=(0.0, float(rng.uniform(-0.02, 0.02)), float(rng.uniform(-0.03, 0.03))))
        # 砖缝挤出的灰色灰浆
        mb.box(bx0 + 0.02, bx0 + brick_w - 0.02, -0.106, 0.095, 1.045, 1.072, m_conc)

    # 上半部 1.14..2.48m 锈铁竖栅（10根，清晰透出西翼黑暗与废床架）
    for i in range(10):
        bx = -0.84 + i * (1.68 / 9.0)
        mb.cyl((bx, 0.0, 1.80), "z", 0.011, 1.38, m_rust, segs=8)
    for hz in (1.42, 2.08):
        mb.box(-hw + 0.06, hw - 0.06, -0.024, 0.024, hz - 0.018, hz + 0.018, m_rust)

    # 2 根斜钉粗木板
    mb.box(-0.98, 0.98, -0.092, -0.058, 1.62, 1.77, m_wood, bevel=0.003, rot=(0.0, math.radians(20.0), 0.0))
    mb.box(-0.98, 0.98, -0.116, -0.082, 1.68, 1.82, m_wood, bevel=0.003, rot=(0.0, math.radians(-16.0), 0.0))

    # 红牌「西翼危房 拆迁封闭」
    mb.sign_plate(-0.04, -0.126, 1.68, 0.84, 0.42, 0.014, m_sign, m_rust, rot=(0.0, math.radians(3.2), 0.0))

    # 墙脚零散两块余砖（限深 <=0.13m）
    mb.box(-0.74, -0.51, -0.125, -0.085, 0.0, 0.06, m_brick, bevel=0.003, rot=(0.0, 0.0, 0.22))
    mb.box(0.46, 0.69, -0.126, -0.088, 0.0, 0.058, m_brick, bevel=0.003, rot=(0.0, 0.0, -0.18))

    obj = mb.finish("barrier_west_wing_sealed_gate")
    normalize_pivot([obj], "bottom_center")
    return [obj]


# --- [6] & [7] barrier_steel_window_grille / boarded (1.50 x 1.35 x 0.14/0.16, back_center) ---
def build_steel_window(boarded=False):
    tag = "SWB" if boarded else "SWG"
    seed = 1650 if boarded else 1600
    m_green = gen_painted_steel(f"{tag}_Green", seed + 1, (0.12, 0.29, 0.21), rust_amt=0.44, metal_val=0.40)
    m_white = gen_peeling_white_steel(f"{tag}_Grille", seed + 2, rust_amt=0.38)
    m_conc = gen_concrete_stone(f"{tag}_Sill", seed + 3, (0.42, 0.43, 0.40), damp=0.45)
    m_glass = gen_wire_frosted_glass(f"{tag}_Glass", seed + 4, alpha=0.22, tint=(0.14, 0.20, 0.24), wired=False)
    night_img = load_packed_png("barrier_night_glass_backdrop.png")
    m_night = pbr(f"MAT_{tag}_Night", rough=0.85, bc=night_img, emit_img=night_img, emit_str=0.58)
    m_wood = gen_rough_plank_wood(f"{tag}_Wood", seed + 5, (0.24, 0.16, 0.10), (0.46, 0.34, 0.20))
    m_rust = gen_dark_rust_iron(f"{tag}_Rust", seed + 6, rust_amt=0.65, metal_val=0.70)

    mb = MB([m_green, m_white, m_conc, m_glass, m_night, m_wood, m_rust], uv_scale=1.3)
    W, H = 1.50, 1.35
    hw, hh = W * 0.5, H * 0.5

    # 1. 贴墙暗匣背板（y=0 为墙面贴合背，y=-0.012 放深夜冷蓝微光背景）
    mb.box(-hw + 0.04, hw - 0.04, -0.010, 0.0, -hh + 0.07, hh - 0.04, m_rust)
    mb.sign_plate(0.0, -0.014, 0.02, W - 0.10, H - 0.14, 0.0, m_night, m_night)

    # 2. 老式水泥窗台（突出至 y=-0.14，底面留滴水坡感）
    mb.box(-hw, hw, -0.14, 0.0, -hh, -hh + 0.068, m_conc, bevel=0.005)

    # 3. 1990s 绿漆空腹钢窗框 + 3x2 窗格铁梃
    fy0, fy1 = -0.072, 0.0
    fw = 0.052
    mb.box(-hw + 0.02, -hw + 0.02 + fw, fy0, fy1, -hh + 0.068, hh, m_green, bevel=0.003)
    mb.box(hw - 0.02 - fw, hw - 0.02, fy0, fy1, -hh + 0.068, hh, m_green, bevel=0.003)
    mb.box(-hw + 0.02, hw - 0.02, fy0, fy1, hh - fw, hh, m_green, bevel=0.003)
    mb.box(-hw + 0.02, hw - 0.02, fy0, fy1, -hh + 0.068, -hh + 0.068 + fw * 0.85, m_green)
    # 竖中梃（2根分成3列）+ 横中梃（1根分成2行）
    for mx in (-0.23, 0.23):
        mb.box(mx - 0.018, mx + 0.018, -0.065, -0.015, -hh + 0.11, hh - fw, m_green)
    mb.box(-hw + 0.07, hw - 0.07, -0.065, -0.015, 0.06, 0.095, m_green)
    # 中心窗扇执手插销
    mb.box(-0.012, 0.012, -0.088, -0.062, -0.05, 0.05, m_rust)

    # 玻璃片（boarded 变体在右上/左下破损露尖角碎玻璃）
    if not boarded:
        mb.box(-hw + 0.07, hw - 0.07, -0.042, -0.034, -hh + 0.11, hh - fw, m_glass)
    else:
        mb.box(-hw + 0.07, 0.23, -0.042, -0.034, 0.095, hh - fw, m_glass)
        mb.box(-0.23, hw - 0.07, -0.042, -0.034, -hh + 0.11, 0.06, m_glass)
        # 碎玻璃三角残片
        mb.box(0.24, 0.44, -0.042, -0.034, 0.42, 0.56, m_glass, rot=(0.0, 0.45, 0.0))
        mb.box(-0.62, -0.44, -0.042, -0.034, -0.52, -0.36, m_glass, rot=(0.0, -0.52, 0.0))

    # 4. 外焊剥落白漆钢筋防盗网（y=-0.105..-0.085）
    gy = -0.102
    mb.box(-hw + 0.04, hw - 0.04, gy - 0.010, gy + 0.010, hh - 0.045, hh - 0.022, m_white)
    mb.box(-hw + 0.04, hw - 0.04, gy - 0.010, gy + 0.010, -hh + 0.085, -hh + 0.108, m_white)
    mb.box(-hw + 0.04, hw - 0.04, gy - 0.008, gy + 0.008, 0.02, 0.042, m_white)
    for i in range(9):
        bx = -0.64 + i * (1.28 / 8.0)
        mb.cyl((bx, gy, 0.03), "z", 0.0075, H - 0.14, m_white, segs=7)
    # 焊墙固定铁脚
    for fx in (-0.68, 0.68):
        for fz in (-0.52, 0.56):
            mb.box(fx - 0.012, fx + 0.012, gy, 0.0, fz - 0.012, fz + 0.012, m_white)

    # 5. boarded 变体：3 根不规则斜钉粗木板（总深精确控制 0.16m，留板缝微透冷蓝夜光！）
    if boarded:
        mb.box(-0.74, 0.74, -0.145, -0.114, 0.24, 0.40, m_wood, bevel=0.003, rot=(0.0, math.radians(-5.5), 0.0))
        mb.box(-0.74, 0.72, -0.158, -0.127, -0.10, 0.06, m_wood, bevel=0.003, rot=(0.0, math.radians(9.0), 0.0))
        mb.box(-0.72, 0.74, -0.142, -0.112, -0.44, -0.29, m_wood, bevel=0.003, rot=(0.0, math.radians(-3.2), 0.0))
        for nx, nz in [(-0.62, 0.34), (0.62, 0.28), (-0.60, -0.06), (0.60, 0.02), (-0.60, -0.35), (0.60, -0.38)]:
            mb.cyl((nx, -0.159, nz), "y", 0.007, 0.012, m_rust, segs=6)

    name = "barrier_steel_window_boarded" if boarded else "barrier_steel_window_grille"
    obj = mb.finish(name)
    normalize_pivot([obj], "back_center")
    return [obj]


# --- [8] barrier_shaft_iron_door.glb (1.20 x 2.15 x 0.12, bottom_back_center) ---
def build_shaft_iron_door():
    m_steel = gen_painted_steel("SH_Frame", 1801, (0.22, 0.29, 0.26), rust_amt=0.52, metal_val=0.50)
    m_rust = gen_dark_rust_iron("SH_Rust", 1802, rust_amt=0.72, metal_val=0.74)
    m_brass = gen_painted_steel("SH_Brass", 1803, (0.48, 0.38, 0.16), rust_amt=0.35, metal_val=0.76)
    m_front = pbr("MAT_SH_Stencil", rough=0.68, metal=0.42, bc=load_packed_png("barrier_stencil_shaft.png"))

    mb = MB([m_steel, m_rust, m_brass, m_front], uv_scale=1.2)
    W, H = 1.20, 2.15
    hw = W * 0.5

    # 贴墙厚铁外框 (y ∈ [-0.09, 0.0])
    fw = 0.072
    mb.box(-hw, -hw + fw, -0.090, 0.0, 0.0, H, m_steel, bevel=0.004)
    mb.box(hw - fw, hw, -0.090, 0.0, 0.0, H, m_steel, bevel=0.004)
    mb.box(-hw, hw, -0.090, 0.0, H - fw, H, m_steel, bevel=0.004)
    mb.box(-hw, hw, -0.090, 0.0, 0.0, 0.045, m_rust)

    # 双扇检修门实体与「水暖管井 严禁堆物」喷涂门面
    mb.box(-hw + fw, hw - fw, -0.068, -0.010, 0.045, H - fw, m_steel)
    mb.sign_plate(0.0, -0.072, 0.045 + (H - fw - 0.045) * 0.5, W - 2 * fw - 0.008, H - fw - 0.055, 0.0, m_front, m_steel)
    # 中心垂直门缝压条
    mb.box(-0.012, 0.012, -0.082, -0.068, 0.045, H - fw, m_rust)

    # 上下冲压百叶透气格栅（每扇 5 片斜叶）
    for side_x in (-0.26, 0.26):
        for base_z in (0.24, 1.76):
            mb.box(side_x - 0.17, side_x + 0.17, -0.082, -0.070, base_z - 0.015, base_z + 0.16, m_rust)
            for li in range(5):
                lz = base_z + 0.015 + li * 0.028
                mb.box(side_x - 0.15, side_x + 0.15, -0.088, -0.074, lz, lz + 0.016, m_steel, rot=(math.radians(24.0), 0.0, 0.0))

    # 4 枚重型焊死合页圆筒
    for hx in (-hw + fw - 0.008, hw - fw + 0.008):
        for hz in (0.42, 1.72):
            mb.cyl((hx, -0.088, hz), "z", 0.013, 0.11, m_rust, segs=8)

    # 中部焊死铁搭扣 + 重型插销 + 锈死小挂锁（总深 0.12m）
    mb.box(-0.14, 0.14, -0.102, -0.074, 1.06, 1.11, m_rust, bevel=0.003)
    mb.box(-0.018, 0.018, -0.114, -0.082, 0.94, 1.24, m_rust)
    mb.padlock((0.0, -0.105, 1.04), m_brass, m_rust, scale=0.82)

    obj = mb.finish("barrier_shaft_iron_door")
    normalize_pivot([obj], "bottom_back_center")
    return [obj]


# --- [9] barrier_garbage_chute_sealed.glb (0.86 x 1.15 x 0.16, back_center) ---
def build_garbage_chute_sealed():
    m_conc = gen_concrete_stone("GC_Conc", 1901, (0.44, 0.43, 0.40), damp=0.45)
    m_mortar = gen_concrete_stone("GC_Mortar", 1902, (0.34, 0.34, 0.32), damp=0.58)
    m_rust = gen_dark_rust_iron("GC_Rust", 1903, rust_amt=0.74, metal_val=0.68)
    m_plaque = pbr("MAT_GC_Sign", rough=0.65, bc=load_packed_png("barrier_stencil_chute.png"))

    mb = MB([m_conc, m_mortar, m_rust, m_plaque], uv_scale=1.35)
    rng = np.random.default_rng(1999)
    W, H = 0.86, 1.15
    hw, hh = W * 0.5, H * 0.5

    # 1. 嵌墙混凝土垃圾道厚套框
    mb.box(-hw, hw, -0.075, 0.0, -hh, hh, m_conc, bevel=0.008)
    # 上方「垃圾道停用」红字警示牌
    mb.sign_plate(0.0, -0.092, 0.36, 0.64, 0.30, 0.016, m_plaque, m_rust)

    # 2. 下半部倾斜锈铁翻斗口（已关死）
    mb.box(-0.31, 0.31, -0.125, -0.070, -0.44, 0.14, m_rust, bevel=0.005, rot=(math.radians(5.0), 0.0, 0.0))
    # 翻斗底部铰轴 + 弯曲锈拉手
    mb.cyl((0.0, -0.105, -0.44), "x", 0.014, 0.66, m_rust, segs=8)
    mb.tube_path([(-0.11, -0.125, 0.02), (-0.11, -0.155, 0.02), (0.11, -0.155, 0.02), (0.11, -0.125, 0.02)], 0.009, m_rust, segs=7)

    # 3. 粗糙水泥抹死翻斗四周缝隙的灰浆瘤块
    seam_pts = [
        (-0.31, -0.105, -0.30), (-0.31, -0.108, -0.10), (-0.31, -0.105, 0.08),
        (0.31, -0.105, -0.30), (0.31, -0.108, -0.10), (0.31, -0.105, 0.08),
        (-0.18, -0.110, 0.14), (0.0, -0.112, 0.14), (0.18, -0.110, 0.14),
    ]
    for sx, sy, sz in seam_pts:
        mb.icosphere((sx, sy, sz), 1.0, m_mortar, subdiv=1, scale=(0.06, 0.032, 0.055), rot=tuple(rng.uniform(-0.5, 0.5, 3)), jitter=0.28, rng=rng)

    # 4. 交叉焊死的 X 形螺纹钢封条
    mb.box(-0.40, 0.40, -0.148, -0.124, -0.17, -0.135, m_rust, rot=(0.0, math.radians(38.0), 0.0))
    mb.box(-0.40, 0.40, -0.158, -0.134, -0.17, -0.135, m_rust, rot=(0.0, math.radians(-38.0), 0.0))

    obj = mb.finish("barrier_garbage_chute_sealed")
    normalize_pivot([obj], "back_center")
    return [obj]


# --- [10] barrier_duty_window.glb (0.92 x 0.78 x 0.16, back_center) ---
def build_duty_window():
    m_green = gen_painted_steel("DW_GreenWood", 2001, (0.13, 0.30, 0.22), rust_amt=0.28, metal_val=0.05)
    m_ledge = gen_rough_plank_wood("DW_Ledge", 2002, (0.28, 0.18, 0.11), (0.50, 0.36, 0.22))
    m_white = gen_peeling_white_steel("DW_Bars", 2003, rust_amt=0.25)
    m_cloth = gen_curtain_cloth("DW_Curtain", 2004, (0.18, 0.29, 0.42))
    m_glass = gen_wire_frosted_glass("DW_Glass", 2005, alpha=0.18, tint=(0.18, 0.20, 0.18), wired=False)
    back_img = load_packed_png("barrier_duty_curtain_backdrop.png")
    m_back = pbr("MAT_DW_Interior", rough=0.88, bc=back_img, emit_img=back_img, emit_str=0.48)
    m_brass = gen_painted_steel("DW_Rod", 2006, (0.56, 0.44, 0.20), rust_amt=0.20, metal_val=0.80)

    mb = MB([m_green, m_ledge, m_white, m_cloth, m_glass, m_back, m_brass], uv_scale=1.4)
    W, H = 0.92, 0.78
    hw, hh = W * 0.5, H * 0.5

    # 1. 内侧暖暗背板（传达室内部暗景）
    mb.box(-hw + 0.04, hw - 0.04, -0.010, 0.0, -hh + 0.04, hh - 0.04, m_green)
    mb.sign_plate(0.0, -0.014, 0.02, W - 0.10, H - 0.12, 0.0, m_back, m_back)

    # 2. 半拉褪色蓝布帘（右侧 3D 褶皱布幕 + 细铜挂杆）
    mb.cyl((0.0, -0.032, hh - 0.085), "x", 0.005, W - 0.12, m_brass, segs=8)
    for fi in range(5):
        fx = 0.04 + fi * 0.072
        fy = -0.028 - (0.014 if fi % 2 == 0 else 0.002)
        mb.box(fx, fx + 0.068, fy - 0.010, fy + 0.010, -hh + 0.07, hh - 0.085, m_cloth, bevel=0.004, rot=(0.0, 0.0, 0.18 if fi % 2 == 0 else -0.18))

    # 3. 上部积灰移窗玻璃（下部留 16cm 传物口空槽）
    mb.box(-hw + 0.05, hw - 0.05, -0.052, -0.045, -hh + 0.21, hh - 0.05, m_glass)
    mb.box(-hw + 0.05, hw - 0.05, -0.062, -0.040, -hh + 0.19, -hh + 0.22, m_green)

    # 4. 绿漆木窗外框 + 底部 0.16m 深磨损递物木台
    mb.box(-hw, hw, -0.160, 0.0, -hh, -hh + 0.044, m_ledge, bevel=0.005)
    mb.box(-hw + 0.015, -hw + 0.065, -0.088, 0.0, -hh + 0.044, hh, m_green, bevel=0.003)
    mb.box(hw - 0.065, hw - 0.015, -0.088, 0.0, -hh + 0.044, hh, m_green, bevel=0.003)
    mb.box(-hw + 0.015, hw - 0.015, -0.088, 0.0, hh - 0.052, hh, m_green, bevel=0.003)

    # 5. 老式传达室防盗白铁竖条（底部留出半圆递钥匙/登记本空口）
    for i in range(6):
        bx = -0.32 + i * (0.64 / 5.0)
        bot_z = (-hh + 0.19) if (i in (2, 3)) else (-hh + 0.044)
        mb.cyl((bx, -0.076, 0.5 * (bot_z + hh - 0.05)), "z", 0.0065, (hh - 0.05) - bot_z, m_white, segs=7)
    mb.box(-hw + 0.06, hw - 0.06, -0.082, -0.070, 0.06, 0.080, m_white)

    obj = mb.finish("barrier_duty_window")
    normalize_pivot([obj], "back_center")
    return [obj]


# --- [11] barrier_corridor_transom.glb (1.35 x 0.48 x 0.10, back_center) ---
def build_corridor_transom():
    m_green = gen_painted_steel("CT_Green", 2101, (0.13, 0.29, 0.21), rust_amt=0.32, metal_val=0.20)
    m_rust = gen_dark_rust_iron("CT_Latch", 2102, rust_amt=0.60, metal_val=0.72)
    m_glass = gen_wire_frosted_glass("CT_Glass", 2103, alpha=0.32, tint=(0.24, 0.28, 0.26), wired=True)
    # Subtle dim warm-greenish indoor glow backing (never harsh neon, 0 extra lights)
    n = 128
    rng = np.random.default_rng(2104)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    f1 = fbm(n, 6, 6, 4, rng)
    glow = np.exp(-(((xx - 0.46) / 0.48) ** 2 + ((yy - 0.52) / 0.45) ** 2))
    bg = np.array([0.05, 0.06, 0.055], np.float32) + np.array([0.28, 0.20, 0.10], np.float32) * (glow * (0.65 + 0.45 * f1))[..., None]
    bg_img = make_image("T_CT_Glow", bg)
    m_glow = pbr("MAT_CT_Glow", rough=0.85, bc=bg_img, emit_img=bg_img, emit_str=0.38)

    mb = MB([m_green, m_rust, m_glass, m_glow], uv_scale=1.35)
    W, H = 1.35, 0.48
    hw, hh = W * 0.5, H * 0.5

    # 外框 + 3 格磨砂玻璃亮子
    mb.box(-hw, hw, -0.092, 0.0, -hh, -hh + 0.048, m_green, bevel=0.003)
    mb.box(-hw, hw, -0.092, 0.0, hh - 0.048, hh, m_green, bevel=0.003)
    mb.box(-hw, -hw + 0.048, -0.092, 0.0, -hh, hh, m_green, bevel=0.003)
    mb.box(hw - 0.048, hw, -0.092, 0.0, -hh, hh, m_green, bevel=0.003)
    # 2 根竖分格框
    for mx in (-0.21, 0.21):
        mb.box(mx - 0.018, mx + 0.018, -0.078, -0.018, -hh + 0.048, hh - 0.048, m_green)
    # 微光暗背板 + 磨砂前玻璃
    mb.sign_plate(0.0, -0.016, 0.0, W - 0.10, H - 0.10, 0.0, m_glow, m_glow)
    mb.box(-hw + 0.048, hw - 0.048, -0.054, -0.046, -hh + 0.048, hh - 0.048, m_glass)
    # 老式气窗拉钩销杆
    mb.cyl((0.0, -0.092, -hh + 0.018), "z", 0.006, 0.06, m_rust, segs=6)
    mb.torus((0.0, -0.092, -hh - 0.005), 0.014, 0.004, m_rust, maj_segs=10, min_segs=6, axis="y")

    obj = mb.finish("barrier_corridor_transom")
    normalize_pivot([obj], "back_center")
    return [obj]


# --- [12] barrier_cast_iron_radiator.glb (0.96 x 0.62 x 0.16, bottom_back_center) ---
def build_cast_iron_radiator():
    m_enamel = gen_painted_steel("RD_Cream", 2201, (0.72, 0.70, 0.63), rust_amt=0.28, metal_val=0.35, bot_rust_str=0.0)
    m_rust = gen_dark_rust_iron("RD_Pipe", 2202, rust_amt=0.66, metal_val=0.72)
    m_valve = gen_painted_steel("RD_RedWheel", 2203, (0.56, 0.12, 0.10), rust_amt=0.32, metal_val=0.45)

    mb = MB([m_enamel, m_rust, m_valve], uv_scale=1.6)

    # 11 片经典 90s 铸铁四柱暖气片（间距 0.072m，宽 ~0.78m + 右侧进水阀总宽 0.96m）
    n_fins = 11
    fin_x0 = -0.44
    pitch = 0.072
    for i in range(n_fins):
        fx = fin_x0 + i * pitch
        # 上下集水鼓包
        mb.cyl((fx, -0.088, 0.565), "x", 0.036, 0.046, m_enamel, segs=10)
        mb.cyl((fx, -0.088, 0.105), "x", 0.036, 0.046, m_enamel, segs=10)
        # 4 根铸铁散热立柱（前两柱+后两柱，形成标志性空隙光影！）
        for cy in (-0.132, -0.102, -0.074, -0.044):
            mb.box(fx - 0.017, fx + 0.017, cy - 0.011, cy + 0.011, 0.105, 0.565, m_enamel, bevel=0.004)
        # 端片落地铸铁支脚（第 1 片与最后 1 片）
        if i in (0, n_fins - 1):
            mb.box(fx - 0.018, fx + 0.018, -0.145, -0.030, 0.0, 0.105, m_enamel, bevel=0.004)

    # 上下贯通连接总管
    x_first, x_last = fin_x0, fin_x0 + (n_fins - 1) * pitch
    mb.cyl((0.5 * (x_first + x_last), -0.088, 0.565), "x", 0.022, (x_last - x_first) + 0.05, m_enamel, segs=10)
    mb.cyl((0.5 * (x_first + x_last), -0.088, 0.105), "x", 0.022, (x_last - x_first) + 0.05, m_enamel, segs=10)

    # 墙面固定铁托钩 (y -> 0.0)
    for bx in (fin_x0 + pitch, x_last - pitch):
        mb.box(bx - 0.012, bx + 0.012, -0.088, 0.0, 0.545, 0.580, m_rust)
        mb.box(bx - 0.012, bx + 0.012, -0.088, 0.0, 0.095, 0.125, m_rust)

    # 左侧放气铜堵 + 右侧老式铸铁水管与红色手轮截止阀
    mb.cyl((x_first - 0.036, -0.088, 0.565), "x", 0.016, 0.030, m_rust, segs=8)
    vx = x_last + 0.075
    mb.cyl((x_last + 0.045, -0.088, 0.565), "x", 0.017, 0.085, m_rust, segs=8)
    mb.cyl((vx, -0.088, 0.335), "z", 0.016, 0.49, m_rust, segs=8)
    mb.cyl((x_last + 0.045, -0.088, 0.105), "x", 0.017, 0.085, m_rust, segs=8)
    # 红色手轮阀门（突出总高至 0.62m，总宽 0.96m）
    mb.cyl((vx, -0.088, 0.585), "z", 0.012, 0.045, m_rust, segs=8)
    mb.torus((vx, -0.088, 0.610), 0.036, 0.007, m_valve, maj_segs=14, min_segs=6, axis="z")
    mb.box(vx - 0.035, vx + 0.035, -0.094, -0.082, 0.604, 0.616, m_valve)

    obj = mb.finish("barrier_cast_iron_radiator")
    normalize_pivot([obj], "bottom_back_center")
    return [obj]


# --- [13] barrier_rusted_bicycle.glb (1.78 x 1.04 x 0.36, bottom_center) ---
def build_rusted_bicycle():
    m_black = gen_painted_steel("BC_BlackFrame", 2301, (0.08, 0.09, 0.09), rust_amt=0.42, metal_val=0.58)
    m_chrome = gen_painted_steel("BC_RustedChrome", 2302, (0.58, 0.58, 0.56), rust_amt=0.48, metal_val=0.82)
    m_rubber = pbr("MAT_BC_Rubber", (0.08, 0.08, 0.085), rough=0.88, metal=0.0)
    m_leather = gen_rough_plank_wood("BC_Saddle", 2303, (0.20, 0.10, 0.06), (0.36, 0.19, 0.11))
    m_rust = gen_dark_rust_iron("BC_Rust", 2304, rust_amt=0.72, metal_val=0.72)

    mb = MB([m_black, m_chrome, m_rubber, m_leather, m_rust], uv_scale=1.8)

    # 28寸二八大杠核心几何参数（车长 1.78m，车高 1.04m，宽 0.36m）
    R_wheel = 0.335
    x_rear, x_front = -0.54, 0.54
    z_hub = R_wheel + 0.015  # 0.35

    # 1. 前后车轮（轮胎 + 锈镀铬车圈 + 轮毂 + 12 根细辐条 + 半包挡泥板）
    for wx in (x_rear, x_front):
        mb.torus((wx, 0.0, z_hub), R_wheel, 0.022, m_rubber, maj_segs=26, min_segs=8, axis="y")
        mb.torus((wx, 0.0, z_hub), R_wheel - 0.016, 0.011, m_chrome, maj_segs=24, min_segs=6, axis="y")
        mb.cyl((wx, 0.0, z_hub), "y", 0.018, 0.085, m_rust, segs=8)
        for si in range(12):
            ang = 2.0 * math.pi * si / 12.0
            p_end = (wx + math.cos(ang) * (R_wheel - 0.022), 0.0, z_hub + math.sin(ang) * (R_wheel - 0.022))
            mb.tube_path([(wx, 0.0, z_hub), p_end], 0.0028, m_chrome, segs=4, cap_ends=False)
        # 弧形黑铁挡泥板
        f_pts = []
        a0, a1 = (math.radians(35), math.radians(200)) if wx < 0 else (math.radians(-10), math.radians(145))
        for k in range(11):
            a = a0 + (a1 - a0) * k / 10.0
            f_pts.append((wx + math.cos(a) * (R_wheel + 0.028), 0.0, z_hub + math.sin(a) * (R_wheel + 0.028)))
        mb.tube_path(f_pts, 0.018, m_black, segs=6)

    # 2. 经典二八大杠双上管钻石车架
    bb = (-0.06, 0.0, 0.30)      # 五通中轴
    seat_top = (-0.21, 0.0, 0.80)
    head_top = (0.37, 0.0, 0.83)
    head_bot = (0.41, 0.0, 0.67)
    # 主三角与标志性「双横梁大杠」
    mb.tube_path([bb, seat_top], 0.015, m_black, segs=8)
    mb.tube_path([seat_top, head_top], 0.014, m_black, segs=8)                 # 上大杠
    mb.tube_path([(-0.19, 0.0, 0.72), (0.385, 0.0, 0.75)], 0.013, m_black, segs=8)  # 副大杠
    mb.tube_path([bb, head_bot], 0.016, m_black, segs=8)
    mb.tube_path([head_bot, head_top], 0.018, m_black, segs=8)
    # 后下叉与后上叉
    for sy in (-0.042, 0.042):
        mb.tube_path([(x_rear, sy, z_hub), (bb[0], sy * 0.5, bb[2])], 0.010, m_black, segs=6)
        mb.tube_path([(x_rear, sy, z_hub), (seat_top[0], sy * 0.35, seat_top[2] - 0.02)], 0.009, m_black, segs=6)
        # 前叉双臂
        mb.tube_path([(x_front, sy, z_hub), (head_bot[0], sy * 0.35, head_bot[2])], 0.011, m_black, segs=6)

    # 3. 复古燕把车把 + 橡胶握把 + 车铃 + 车头灯架
    stem_top = (0.34, 0.0, 0.99)
    mb.tube_path([head_top, stem_top], 0.012, m_chrome, segs=8)
    for sy in (-1, 1):
        mb.tube_path(
            [stem_top, (0.34, sy * 0.11, 1.01), (0.28, sy * 0.16, 1.01), (0.20, sy * 0.165, 0.99)],
            0.010,
            m_chrome,
            segs=7,
        )
        mb.tube_path([(0.24, sy * 0.163, 1.00), (0.16, sy * 0.166, 0.98)], 0.015, m_rubber, segs=7)
    # 车铃
    mb.cyl((0.30, -0.11, 1.03), "z", 0.024, 0.022, m_chrome, segs=10)

    # 4. 弹簧皮车座 + 全包黑铁链条盒 + 脚踏曲柄
    mb.tube_path([seat_top, (-0.23, 0.0, 0.89)], 0.012, m_chrome, segs=7)
    mb.box(-0.34, -0.13, -0.075, 0.075, 0.89, 0.935, m_leather, bevel=0.014)
    # 全包链盒
    mb.box(-0.56, -0.02, -0.056, -0.024, 0.25, 0.39, m_black, bevel=0.008)
    # 脚踏
    mb.cyl((bb[0], 0.0, bb[2]), "y", 0.016, 0.14, m_rust, segs=8)
    mb.box(bb[0] - 0.03, bb[0] + 0.03, -0.145, -0.075, 0.17, 0.20, m_rubber)
    mb.box(bb[0] - 0.03, bb[0] + 0.03, 0.075, 0.145, 0.39, 0.42, m_rubber)

    # 5. 老式焊铁载重后货架 + 后撑支架
    for sy in (-0.072, 0.072):
        mb.tube_path([(-0.82, sy, 0.72), (-0.28, sy, 0.72)], 0.008, m_black, segs=6)
        mb.tube_path([(-0.78, sy, 0.72), (x_rear, sy * 0.65, z_hub)], 0.008, m_black, segs=6)
        mb.tube_path([(-0.36, sy, 0.72), (x_rear, sy * 0.65, z_hub)], 0.008, m_black, segs=6)
    for rx in (-0.78, -0.60, -0.42):
        mb.tube_path([(rx, -0.072, 0.72), (rx, 0.072, 0.72)], 0.007, m_black, segs=6)
    # 后撑脚架
    mb.tube_path([(x_rear, -0.05, z_hub), (-0.64, -0.11, 0.01)], 0.0075, m_rust, segs=6)

    obj = mb.finish("barrier_rusted_bicycle")
    # 轻微向后墙 (+Y -> glTF -Z) 倾斜 5°，靠墙摆放极自然
    rot_m = Euler((math.radians(-5.0), 0.0, 0.0), "XYZ").to_matrix()
    for v in obj.data.vertices:
        v.co = rot_m @ v.co
    obj.data.update()
    normalize_pivot([obj], "bottom_center")
    return [obj]


# --- [14] barrier_porcelain_wire_run.glb (3.00 x 0.12 x 0.06, back_center) ---
def build_porcelain_wire_run():
    m_ceramic = pbr("MAT_PW_Ceramic", (0.84, 0.82, 0.76), rough=0.22, metal=0.0, ior=1.55)
    m_wire = pbr("MAT_PW_Wire", (0.09, 0.09, 0.095), rough=0.82, metal=0.0)
    m_wood = gen_rough_plank_wood("PW_Cleat", 2401, (0.24, 0.16, 0.10), (0.40, 0.28, 0.17))
    m_rust = gen_dark_rust_iron("PW_Screw", 2402, rust_amt=0.65, metal_val=0.70)

    mb = MB([m_ceramic, m_wire, m_wood, m_rust], uv_scale=2.2)

    # 5 组白陶瓷瓷瓶（间隔 0.60m: -1.20 .. +1.20），每组上下两只瓷瓶 + 木垫板
    ins_xs = [-1.20, -0.60, 0.0, 0.60, 1.20]
    wire_zs = [-0.036, 0.036]
    spool_profile = [
        (0.015, 0.0), (0.015, 0.009), (0.009, 0.015), (0.009, 0.025),
        (0.016, 0.030), (0.016, 0.038), (0.011, 0.042),
    ]
    for ix in ins_xs:
        mb.box(ix - 0.022, ix + 0.022, -0.012, 0.0, -0.060, 0.060, m_wood, bevel=0.002)
        for wz in wire_zs:
            # 瓷瓶垂直于墙面向 -Y 突出（从 y=-0.012 伸至 y=-0.054）
            mb.lathe((ix, -0.012, wz), spool_profile, m_ceramic, segs=12, axis=Matrix.Rotation(math.pi * 0.5, 3, "X"))
            mb.cyl((ix, -0.056, wz), "y", 0.004, 0.008, m_rust, segs=6)

    # 两条平行黑胶双股明线（全长精确 3.00m: x ∈ [-1.50, +1.50]，瓶间自然微垂 7mm）
    anchors = [-1.50] + ins_xs + [1.50]
    for wz in wire_zs:
        pts = []
        for ai in range(len(anchors) - 1):
            x0, x1 = anchors[ai], anchors[ai + 1]
            sub = 4
            for k in range(sub):
                t = k / sub
                px = x0 + (x1 - x0) * t
                sag = math.sin(t * math.pi) * (0.007 if (x1 - x0) > 0.4 else 0.003)
                pts.append((px, -0.034, wz - sag))
        pts.append((1.50, -0.034, wz))
        mb.tube_path(pts, 0.0042, m_wire, segs=6, cap_ends=True)

    obj = mb.finish("barrier_porcelain_wire_run")
    normalize_pivot([obj], "back_center")
    return [obj]


# =============================================================================
# 6. 棚拍验收单帧渲染 + 4x4 合成图（仅在导出 GLB 之后执行，不污染导出资产）
# =============================================================================
def render_panel(out_png, cam_loc, target, key_energy=320.0):
    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    except TypeError:
        scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 480
    scene.render.resolution_y = 360
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"

    world = bpy.data.worlds.new("StudioW")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.04, 0.048, 0.052, 1.0)
        bg.inputs[1].default_value = 0.65

    cam_d = bpy.data.cameras.new("Cam")
    cam_d.lens = 36.0
    cam_o = bpy.data.objects.new("Cam", cam_d)
    scene.collection.objects.link(cam_o)
    cam_o.location = Vector(cam_loc)
    direction = Vector(target) - cam_o.location
    cam_o.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_o

    def add_area(name, loc, aim, energy, color, size):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.color = color
        ld.size = size
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = Vector(loc)
        lo.rotation_euler = (Vector(aim) - lo.location).to_track_quat("-Z", "Y").to_euler()

    add_area("Key", (cam_loc[0] * 0.7 + 1.6, cam_loc[1] - 0.8, cam_loc[2] + 1.4), target, key_energy, (1.0, 0.94, 0.84), 2.0)
    add_area("Fill", (-cam_loc[0] - 1.8, cam_loc[1] - 0.4, cam_loc[2] + 0.6), target, key_energy * 0.42, (0.68, 0.82, 1.0), 2.6)
    add_area("Rim", (0.0, -cam_loc[1] + 1.8, cam_loc[2] + 1.2), target, key_energy * 0.35, (0.55, 0.78, 1.0), 2.2)

    scene.render.filepath = out_png
    bpy.ops.render.render(write_still=True)


def load_png_rgb(path):
    img = bpy.data.images.load(path)
    w, h = img.size[0], img.size[1]
    arr = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(arr)
    bpy.data.images.remove(img)
    return arr.reshape((h, w, 4))[..., :3]


def main():
    specs = [
        ("barrier_unit_gate_sealed", build_unit_gate_sealed, "bottom_center", (2.24, 2.58, 0.24),
         dict(cam_loc=(0.55, -3.75, 1.38), target=(0.0, 0.0, 1.30), key_energy=420.0)),
        ("barrier_stair_barricade", build_stair_barricade, "bottom_center", (2.06, 2.58, 0.28),
         dict(cam_loc=(0.62, -3.35, 1.42), target=(0.0, 0.0, 1.28), key_energy=420.0)),
        ("barrier_stair_rubble_backdrop", build_stair_rubble_backdrop, "bottom_front_center", (2.40, 3.10, 2.30),
         dict(cam_loc=(0.35, -3.10, 1.55), target=(0.0, 1.15, 1.10), key_energy=520.0)),
        ("barrier_backyard_gate_sealed", build_backyard_gate_sealed, "bottom_center", (2.14, 2.54, 0.22),
         dict(cam_loc=(0.58, -3.35, 1.42), target=(0.0, 0.0, 1.28), key_energy=420.0)),
        ("barrier_west_wing_sealed_gate", build_west_wing_sealed_gate, "bottom_center", (2.06, 2.54, 0.26),
         dict(cam_loc=(0.58, -3.35, 1.42), target=(0.0, 0.0, 1.28), key_energy=420.0)),
        ("barrier_steel_window_grille", lambda: build_steel_window(False), "back_center", (1.50, 1.35, 0.14),
         dict(cam_loc=(0.45, -2.15, 0.18), target=(0.0, -0.05, 0.0), key_energy=280.0)),
        ("barrier_steel_window_boarded", lambda: build_steel_window(True), "back_center", (1.50, 1.35, 0.16),
         dict(cam_loc=(0.45, -2.15, 0.18), target=(0.0, -0.05, 0.0), key_energy=280.0)),
        ("barrier_shaft_iron_door", build_shaft_iron_door, "bottom_back_center", (1.20, 2.15, 0.12),
         dict(cam_loc=(0.45, -2.75, 1.18), target=(0.0, -0.05, 1.08), key_energy=340.0)),
        ("barrier_garbage_chute_sealed", build_garbage_chute_sealed, "back_center", (0.86, 1.15, 0.16),
         dict(cam_loc=(0.40, -1.65, 0.15), target=(0.0, -0.06, 0.0), key_energy=240.0)),
        ("barrier_duty_window", build_duty_window, "back_center", (0.92, 0.78, 0.16),
         dict(cam_loc=(0.35, -1.35, 0.14), target=(0.0, -0.06, 0.0), key_energy=220.0)),
        ("barrier_corridor_transom", build_corridor_transom, "back_center", (1.35, 0.48, 0.10),
         dict(cam_loc=(0.35, -1.55, 0.08), target=(0.0, -0.04, 0.0), key_energy=220.0)),
        ("barrier_cast_iron_radiator", build_cast_iron_radiator, "bottom_back_center", (0.96, 0.62, 0.16),
         dict(cam_loc=(0.55, -1.35, 0.45), target=(0.0, -0.08, 0.30), key_energy=240.0)),
        ("barrier_rusted_bicycle", build_rusted_bicycle, "bottom_center", (1.78, 1.04, 0.36),
         dict(cam_loc=(0.45, -2.35, 0.72), target=(0.0, 0.0, 0.52), key_energy=320.0)),
        ("barrier_porcelain_wire_run", build_porcelain_wire_run, "back_center", (3.00, 0.12, 0.06),
         dict(cam_loc=(0.45, -1.65, 0.20), target=(0.0, -0.03, 0.0), key_energy=220.0)),
    ]

    tmp_dir = tempfile.mkdtemp(prefix="xf404_barriers_")
    panels = []
    manifest = {}

    for name, builder, pivot_mode, target_dims, cam_cfg in specs:
        clear_scene()
        objs = builder()
        tris = count_tris(objs)
        out_glb = os.path.join(MODELS_OUT, f"{name}.glb")
        size_b = export_glb(objs, out_glb, jpeg_q=88)
        vmin, vmax, vsize, n_mats, n_imgs = inspect_glb_strict(out_glb)

        # Strict pivot & dimension assertions
        if pivot_mode in ("bottom_center", "bottom_front_center", "bottom_back_center"):
            assert abs(vmin[1]) < 0.002, f"{name}: minY={vmin[1]} != 0"
        if pivot_mode == "bottom_center":
            assert abs(vmin[2] + vmax[2]) < 0.003, f"{name}: Z not centered ({vmin[2]}..{vmax[2]})"
        elif pivot_mode == "bottom_front_center":
            assert abs(vmax[2]) < 0.002, f"{name}: maxZ={vmax[2]} != 0"
        elif pivot_mode in ("back_center", "bottom_back_center"):
            assert abs(vmin[2]) < 0.002, f"{name}: minZ={vmin[2]} != 0"
        assert abs(vmin[0] + vmax[0]) < 0.003, f"{name}: X not centered ({vmin[0]}..{vmax[0]})"
        assert abs(vsize[0] - target_dims[0]) <= 0.10, f"{name}: W={vsize[0]:.3f} vs target {target_dims[0]}"
        assert abs(vsize[1] - target_dims[1]) <= 0.06, f"{name}: H={vsize[1]:.3f} vs target {target_dims[1]}"
        assert abs(vsize[2] - target_dims[2]) <= 0.06, f"{name}: D={vsize[2]:.3f} vs target {target_dims[2]}"

        manifest[name] = {
            "res_path": f"res://assets/models/{name}.glb",
            "pivot": pivot_mode,
            "size": [round(x, 4) for x in vsize],
            "min": [round(x, 4) for x in vmin],
            "max": [round(x, 4) for x in vmax],
            "tris": tris,
            "bytes": size_b,
            "materials": n_mats,
            "images": n_imgs,
        }
        print(
            f"GLB_OK {name}.glb | {size_b/1024:.1f}KB | {tris}T | mats={n_mats} imgs={n_imgs} | "
            f"size=({vsize[0]:.3f}, {vsize[1]:.3f}, {vsize[2]:.3f}) | "
            f"min=({vmin[0]:.3f}, {vmin[1]:.3f}, {vmin[2]:.3f}) max=({vmax[0]:.3f}, {vmax[1]:.3f}, {vmax[2]:.3f}) | pivot={pivot_mode}"
        )

        p_png = os.path.join(tmp_dir, f"{name}.png")
        render_panel(p_png, **cam_cfg)
        panels.append(p_png)

    # Compose 4x4 contact sheet (1920x1440)
    clear_scene()
    imgs = [load_png_rgb(p) for p in panels]
    blank = np.full_like(imgs[0], 0.04)
    while len(imgs) < 16:
        imgs.append(blank)
    rows = []
    # Image rows top-to-bottom (Blender array y=0 is bottom, so stack bottom-to-top)
    for r in range(3, -1, -1):
        rows.append(np.concatenate(imgs[r * 4 : (r + 1) * 4], axis=1))
    comp = np.concatenate(rows, axis=0)
    H_c, W_c = comp.shape[:2]
    rgba = np.ones((H_c, W_c, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(comp, 0.0, 1.0)
    out_img = bpy.data.images.new("Barrier1FPreview4x4", width=W_c, height=H_c, alpha=False)
    out_img.pixels.foreach_set(rgba.ravel())
    out_img.filepath_raw = PREVIEW_OUT
    out_img.file_format = "PNG"
    out_img.save()
    bpy.data.images.remove(out_img)
    shutil.copy2(PREVIEW_OUT, BRAIN_PREVIEW)
    shutil.rmtree(tmp_dir, ignore_errors=True)

    print(f"PREVIEW_4X4_SAVED={PREVIEW_OUT}")
    print(f"PREVIEW_4X4_BRAIN={BRAIN_PREVIEW}")
    print("BARRIER_MANIFEST_JSON_BEGIN")
    print(json.dumps(manifest, indent=2))
    print("BARRIER_MANIFEST_JSON_END")


if __name__ == "__main__":
    main()

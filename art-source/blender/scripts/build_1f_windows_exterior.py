"""《幸福里 404》1999 筒子楼 1F 真透空透明脏玻璃外窗(3套) + 1999 本土外景补强构件(4套) Blender 4.5.17 PBR GLB 构建脚本。

运行（Windows PowerShell 5.1）：
  & "F:\\Blender\\blender-4.5.17-windows-x64\\blender.exe" -b --factory-startup -P "d:\\scare_game\\art-source\\blender\\scripts\\build_1f_windows_exterior.py"

产出目录：
  - `godot-client/assets/models/window_*.glb`（3 套真透空无背板、BLEND 脏玻璃外窗，无 Draco 压缩）
  - `godot-client/assets/models/exterior_*.glb`（4 套轻量化本土外景补强构件，树叶用 ALPHA_SCISSOR / MASK）
  - 棚拍验收合成图写入 `art-source/references/windows_exterior_1f_preview.png` 及本会话 artifact 目录

统一坐标与枢轴契约（Blender 正面 -Y -> export_yup=True 导出 Godot/glTF 正面 +Z）：
  1. 3 套真透空外窗（origin = 墙洞几何中心 X=0, Y=0, Z=0 为墙中心面；正面 +Z 朝室内，-Z 朝室外；绝无不透明背板）：
     - window_steel_grille_through.glb    (适配切洞 1.48x1.34m，包口 1.56x1.42m，总深 ~0.35m，墙体 0.18m 全包覆零漏缝)
     - window_steel_boarded_through.glb   (同包口规格 + 室内侧 3 根斜钉木板留 20~26cm 眼高透缝 + 2 处碎玻璃豁口)
     - window_duty_street_through.glb     (同包口规格 + 右扇外开 22° + 左侧 ≤22% 宽褪色蓝布帘 + 外凸宽距防盗栏)
  2. 4 套 1999 本土外景补强构件：
     - exterior_courtyard_tree_a.glb      (~4.8 x 6.4 x 4.6m，bottom_center minY=0，老槐树，树叶 MASK 剪影)
     - exterior_courtyard_tree_b.glb      (~4.2 x 8.2 x 4.2m，bottom_center minY=0，高挑老梧桐，树叶 MASK 剪影)
     - exterior_unit_canopy.glb           (2.90 x 3.25 x 1.95m，bottom_back_center minY=0 minZ=0 贴墙向 +Z 探出，净顶高 2.72m)
     - exterior_bike_shed.glb             (9.60 x 2.85 x 3.00m，bottom_center minY=0，高檐朝 +Z、低檐朝 -Z，敞开式波纹铁皮单车棚)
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
from mathutils import Euler, Matrix, Vector

REPO_ROOT = r"D:/scare_game"
MODELS_OUT = os.path.join(REPO_ROOT, "godot-client", "assets", "models")
TEX_DIR = os.path.join(REPO_ROOT, "godot-client", "assets", "textures")
PREVIEW_OUT = os.path.join(REPO_ROOT, "art-source", "references", "windows_exterior_1f_preview.png")
BRAIN_DIR = r"C:\Users\小外套\.gemini\antigravity\brain\9fa9e3d3-9a9c-456f-9980-48642bf80ed6"
BRAIN_PREVIEW = os.path.join(BRAIN_DIR, "windows_exterior_1f_preview.png")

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


def make_rgba_image(name, rgba):
    h, w = rgba.shape[0], rgba.shape[1]
    img = bpy.data.images.new(name, w, h, alpha=True)
    img.pixels.foreach_set(np.clip(rgba, 0.0, 1.0).astype(np.float32).ravel())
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
# 2. Principled BSDF 材质库（含真 BLEND 脏玻璃 & 真 MASK 树叶）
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
    alpha_mode="OPAQUE",  # "OPAQUE" | "BLEND" | "MASK"
    alpha_cutoff=0.5,
    double_sided=False,
    ior=1.48,
    spec_level=0.5,
):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.use_backface_culling = not double_sided
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if "IOR" in bsdf.inputs:
        bsdf.inputs["IOR"].default_value = ior
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = spec_level

    bc_node = None
    if bc is not None:
        bc_node = nt.nodes.new("ShaderNodeTexImage")
        bc_node.image = bc
        bc_node.location = (-650, 260)
        nt.links.new(bc_node.outputs["Color"], bsdf.inputs["Base Color"])

    if alpha_mode == "BLEND":
        if hasattr(m, "blend_method"):
            m.blend_method = "BLEND"
        if bc_node is not None:
            nt.links.new(bc_node.outputs["Alpha"], bsdf.inputs["Alpha"])
    elif alpha_mode == "MASK":
        # Blender 4.5 glTF exporter emits alphaMode="MASK" ONLY when Alpha goes through GREATER_THAN!
        if hasattr(m, "blend_method"):
            m.blend_method = "CLIP"
        if hasattr(m, "alpha_threshold"):
            m.alpha_threshold = alpha_cutoff
        if bc_node is not None:
            gt = nt.nodes.new("ShaderNodeMath")
            gt.operation = "GREATER_THAN"
            gt.inputs[1].default_value = alpha_cutoff
            gt.location = (-320, 140)
            nt.links.new(bc_node.outputs["Alpha"], gt.inputs[0])
            nt.links.new(gt.outputs["Value"], bsdf.inputs["Alpha"])

    if rimg is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = rimg
        t.location = (-650, -40)
        nt.links.new(t.outputs["Color"], bsdf.inputs["Roughness"])
    if nimg is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = nimg
        t.location = (-650, -300)
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = nstrength
        nm.location = (-320, -300)
        nt.links.new(t.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])

    m.diffuse_color = (*color, 0.35 if alpha_mode == "BLEND" else 1.0)
    return m


def gen_painted_steel(name, seed, paint_col=(0.13, 0.29, 0.21), rust_amt=0.40, metal_val=0.44, bot_rust_str=0.45):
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
    bot_rust = np.clip((0.26 - yy) * 3.2, 0.0, 1.0) * bot_rust_str
    streaks = np.clip((drip - 0.54) * 3.2, 0.0, 1.0) * (1.0 - yy * 0.45) * 0.35
    rmask = np.clip((n1 * 0.68 + n2 * 0.32 + bot_rust + streaks - (1.0 - rust_amt)) * 3.4, 0.0, 1.0)
    bc = mix(paint, rust_c, rmask)
    bc = mix(bc, np.array([0.07, 0.07, 0.065], np.float32), np.clip((n2 - 0.64) * 2.2, 0.0, 0.34))
    h = 0.72 - rmask * 0.38 + n2 * 0.14
    r = np.clip(0.42 + 0.18 * n2 + rmask * 0.44, 0.28, 0.96)
    nrm = normal_from_height(h, 2.5)
    return pbr(
        f"MAT_{name}",
        rough=0.62,
        metal=metal_val,
        bc=make_image(f"T_{name}_BC", bc),
        rimg=make_image(f"T_{name}_R", r, data=True, half=True),
        nimg=make_image(f"T_{name}_N", nrm, data=True, half=True),
        nstrength=0.85,
    )


def gen_peeling_white_steel(name, seed, rust_amt=0.38):
    return gen_painted_steel(name, seed, paint_col=(0.74, 0.73, 0.67), rust_amt=rust_amt, metal_val=0.30, bot_rust_str=0.30)


def gen_dark_rust_iron(name, seed, rust_amt=0.65, metal_val=0.72):
    return gen_painted_steel(name, seed, paint_col=(0.14, 0.14, 0.15), rust_amt=rust_amt, metal_val=metal_val, bot_rust_str=0.35)


def gen_concrete_stone(name, seed, base_col=(0.40, 0.41, 0.38), damp=0.45):
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    n1 = fbm(n, 8, 8, 5, rng)
    n2 = fbm(n, 28, 28, 4, rng)
    drip = fbm(n, 22, 4, 4, rng)
    bc = np.array(base_col, np.float32) * (0.76 + 0.40 * n1)[..., None]
    bc = mix(bc, np.array([0.16, 0.155, 0.14], np.float32), np.clip((n2 - 0.55) * 2.2, 0.0, 0.40))
    # Rainwater vertical streaks on exterior concrete
    rain_stain = np.clip((drip - 0.52) * 2.5, 0.0, 1.0) * 0.32 * damp
    bc = mix(bc, np.array([0.11, 0.115, 0.105], np.float32), rain_stain)
    if damp > 0:
        dmask = np.clip((0.36 - yy) * 2.6, 0.0, 1.0) * (0.5 + 0.6 * n1) * damp
        bc = mix(bc, np.array([0.10, 0.105, 0.10], np.float32), np.clip(dmask, 0.0, 0.62))
    h = 0.50 + 0.32 * n1 + 0.18 * n2
    r = np.clip(0.80 + 0.14 * n2 - damp * 0.18 * np.clip(rain_stain + (1.0 - yy * 2.0) * 0.3, 0.0, 1.0), 0.42, 0.98)
    nrm = normal_from_height(h, 2.5)
    return pbr(
        f"MAT_{name}",
        rough=0.84,
        metal=0.0,
        bc=make_image(f"T_{name}_BC", bc),
        rimg=make_image(f"T_{name}_R", r, data=True, half=True),
        nimg=make_image(f"T_{name}_N", nrm, data=True, half=True),
        nstrength=0.85,
    )


def gen_rough_plank_wood(name, seed, dark=(0.23, 0.15, 0.09), light=(0.44, 0.32, 0.19)):
    n = TEX
    rng = np.random.default_rng(seed)
    grain = fbm(n, 36, 4, 4, rng)
    fine = fbm(n, 64, 14, 3, rng)
    blotch = fbm(n, 7, 7, 4, rng)
    bc = mix(np.array(dark, np.float32), np.array(light, np.float32), grain * 0.7 + fine * 0.3)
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


def gen_curtain_cloth(name, seed, col=(0.18, 0.29, 0.40)):
    n = 256
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    f1 = fbm(n, 8, 8, 4, rng)
    weave = (np.sin(xx * n * 1.4) * np.sin(yy * n * 1.4)) * 0.5 + 0.5
    # Subtle vintage floral/stripe fade
    stripe = (np.sin(xx * math.pi * 16.0) * 0.5 + 0.5) * 0.08
    bc = np.array(col, np.float32) * (0.80 + 0.28 * f1 + 0.08 * weave + stripe)[..., None]
    bc = mix(bc, np.array([0.14, 0.13, 0.11], np.float32), np.clip((0.22 - yy) * 3.2, 0.0, 0.42))
    nrm = normal_from_height(0.5 + 0.3 * weave + 0.2 * f1, 1.6)
    return pbr(
        f"MAT_{name}",
        rough=0.92,
        bc=make_image(f"T_{name}_BC", bc),
        nimg=make_image(f"T_{name}_N", nrm, data=True),
        nstrength=0.55,
        double_sided=True,
    )


def gen_translucent_dirty_glass(name, seed, base_alpha=0.048, edge_alpha=0.165, tint=(0.03, 0.05, 0.06)):
    """真透空高通透雨夜脏玻璃（alphaMode=BLEND, doubleSided=True）：
    专为 31.0 能量强手电 Forward+ 场景调校——中心压至极暗底色与超低 Alpha(0.04~0.06)、低粗糙度(0.05~0.09)，
    绝不在手电直照下变乳白毛玻璃！仅靠极细雨痕法线微反光与 <=10% 外框边角暗灰尘体现真实玻璃质感。
    """
    n = 256
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    f1 = fbm(n, 8, 8, 4, rng)
    streaks = fbm(n, 28, 3, 4, rng)
    drops = fbm(n, 48, 48, 3, rng)

    # Frame perimeter grime strictly confined to outer <=10% border (center 80% crystal clear!)
    dx = np.minimum(xx, 1.0 - xx)
    dy = np.minimum(yy, 1.0 - yy)
    edge_dist = np.minimum(dx, dy)
    edge_grime = np.clip((0.10 - edge_dist) / 0.10, 0.0, 1.0) ** 1.85 * (0.60 + 0.55 * f1)

    # Delicate vertical rainwater tracks & fine condensation droplets
    rain_track = np.clip((streaks - 0.62) * 3.4, 0.0, 1.0) * (0.45 + 0.55 * (1.0 - yy * 0.45))
    droplet_mask = np.clip((drops - 0.74) * 5.2, 0.0, 1.0)

    # Ultra-dark nocturnal glass albedo so high-energy flashlight never creates white diffuse fog!
    dust_col = np.array([0.13, 0.125, 0.10], np.float32)
    wet_col = np.array([0.12, 0.16, 0.18], np.float32)
    rgb = np.array(tint, np.float32) * (0.85 + 0.25 * f1)[..., None]
    rgb = mix(rgb, dust_col, np.clip(edge_grime * 0.85, 0.0, 0.85))
    rgb = mix(rgb, wet_col, np.clip(rain_track * 0.28 + droplet_mask * 0.22, 0.0, 0.40))

    # Ultra-clear center alpha (0.04..0.06), subtle rain tracks <=0.09, frame corners <=0.18
    alpha = (
        base_alpha * (0.82 + 0.30 * f1)
        + (edge_alpha - base_alpha) * edge_grime
        + rain_track * 0.032
        + droplet_mask * 0.022
    )
    alpha = np.clip(alpha, max(0.03, base_alpha * 0.72), min(0.185, edge_alpha + 0.02))
    rgba = np.concatenate([np.clip(rgb, 0.0, 1.0), alpha[..., None]], axis=-1)

    # Crisp smooth wet glass center (roughness 0.05..0.09) -> tight specular glints, ZERO broad white wash!
    rough = np.clip(0.052 + 0.038 * f1 + edge_grime * 0.34 - rain_track * 0.015 - droplet_mask * 0.015, 0.04, 0.48)
    h = 0.50 + 0.06 * f1 + 0.22 * rain_track + 0.28 * droplet_mask
    nrm = normal_from_height(h, 1.15)

    return pbr(
        f"MAT_{name}",
        rough=0.07,
        metal=0.0,
        bc=make_rgba_image(f"T_{name}_RGBA", rgba),
        rimg=make_image(f"T_{name}_R", rough, data=True),
        nimg=make_image(f"T_{name}_N", nrm, data=True),
        nstrength=0.20,
        alpha_mode="BLEND",
        double_sided=True,
        ior=1.22,
        spec_level=0.20,
    )


def gen_corrugated_iron_roof(name, seed):
    """北后院波纹铁皮单车棚锈蚀镀锌铁皮纹理。"""
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    rib = 0.5 + 0.5 * np.sin(xx * math.pi * 24.0)
    n1 = fbm(n, 7, 7, 5, rng)
    n2 = fbm(n, 24, 24, 4, rng)
    streak = fbm(n, 20, 4, 4, rng)
    galv = np.array([0.36, 0.39, 0.40], np.float32) * (0.78 + 0.36 * n1)[..., None]
    rust_a = np.array([0.36, 0.15, 0.07], np.float32)
    rust_b = np.array([0.19, 0.09, 0.05], np.float32)
    rust_c = mix(rust_b, rust_a, n2)
    rmask = np.clip((n1 * 0.55 + streak * 0.45 + (1.0 - rib) * 0.18 - 0.52) * 3.0, 0.0, 1.0)
    bc = mix(galv, rust_c, rmask)
    bc *= (0.86 + 0.22 * rib)[..., None]
    h = rib * 0.65 + (1.0 - rmask) * 0.22 + n2 * 0.13
    # Wet rainwater sheen on galvanized roof panels
    r = np.clip(0.32 + 0.16 * n2 + rmask * 0.45, 0.22, 0.92)
    nrm = normal_from_height(h, 3.0)
    return pbr(
        f"MAT_{name}",
        rough=0.46,
        metal=0.68,
        bc=make_image(f"T_{name}_BC", bc),
        rimg=make_image(f"T_{name}_R", r, data=True, half=True),
        nimg=make_image(f"T_{name}_N", nrm, data=True, half=True),
        nstrength=0.95,
        double_sided=True,
    )


def gen_tree_bark(name, seed, base_col=(0.16, 0.13, 0.10), mottle_col=None):
    """潮湿雨夜老树皮（槐树深褐裂皮 / 梧桐斑驳灰绿树皮）。"""
    n = TEX
    rng = np.random.default_rng(seed)
    furrow = fbm(n, 28, 5, 5, rng)
    fine = fbm(n, 48, 16, 4, rng)
    patch = fbm(n, 6, 4, 4, rng)
    dark = np.array(base_col, np.float32) * 0.55
    light = np.array(base_col, np.float32) * 1.35
    bc = mix(dark, light, furrow * 0.72 + fine * 0.28)
    if mottle_col is not None:
        mmask = np.clip((patch - 0.48) * 3.6, 0.0, 1.0) * 0.72
        bc = mix(bc, np.array(mottle_col, np.float32) * (0.85 + 0.25 * fine)[..., None], mmask)
    # Damp moss tint near bark crevices
    moss = np.clip((0.42 - furrow) * 2.8, 0.0, 1.0) * 0.28
    bc = mix(bc, np.array([0.08, 0.14, 0.07], np.float32), moss)
    h = furrow * 0.72 + fine * 0.28
    # Rain-wet dark bark reflects subtle moonlight
    r = np.clip(0.56 + 0.26 * (1.0 - furrow) + 0.10 * fine, 0.42, 0.92)
    nrm = normal_from_height(h, 3.6)
    return pbr(
        f"MAT_{name}",
        rough=0.72,
        metal=0.0,
        bc=make_image(f"T_{name}_BC", bc),
        rimg=make_image(f"T_{name}_R", r, data=True, half=True),
        nimg=make_image(f"T_{name}_N", nrm, data=True, half=True),
        nstrength=1.05,
    )


def gen_foliage_cluster_mat(name, seed, style="scholar"):
    """生成 512x512 带真实枝叶剪影的树冠叶片 RGBA 贴图（alphaMode=MASK, doubleSided=True）。
    style:
      - "scholar": 老槐树羽状复叶细密椭圆小叶集群
      - "sycamore": 老梧桐宽大掌状裂叶集群
    """
    n = 512
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n  # 0..1
    rgb = np.zeros((n, n, 3), dtype=np.float32)
    alpha = np.zeros((n, n), dtype=np.float32)
    height = np.zeros((n, n), dtype=np.float32)
    f_var = fbm(n, 16, 16, 4, rng)

    # Background foliage fill color (for mipmap bleed prevention in transparent pixels)
    mean_leaf = np.array([0.09, 0.17, 0.08], np.float32) if style == "scholar" else np.array([0.11, 0.18, 0.09], np.float32)
    rgb[:] = mean_leaf

    def draw_twig(p0, p1, half_w):
        vx, vy = p1[0] - p0[0], p1[1] - p0[1]
        l2 = max(1e-6, vx * vx + vy * vy)
        t = np.clip(((xx - p0[0]) * vx + (yy - p0[1]) * vy) / l2, 0.0, 1.0)
        dx = xx - (p0[0] + t * vx)
        dy = yy - (p0[1] + t * vy)
        dist = np.sqrt(dx * dx + dy * dy)
        mask = dist <= half_w
        alpha[mask] = 1.0
        rgb[mask] = np.array([0.13, 0.10, 0.07], np.float32)
        height[mask] = np.maximum(height[mask], 0.35)

    def draw_leaf(cx, cy, ang, rx, ry, col, lobed=False):
        dx = xx - cx
        dy = yy - cy
        ca, sa = math.cos(ang), math.sin(ang)
        u = (dx * ca + dy * sa) / rx
        v = (-dx * sa + dy * ca) / ry
        if lobed:
            # 5-lobed palmate sycamore leaf shape
            rad = np.sqrt(u * u + v * v)
            theta = np.arctan2(v, u)
            lobe_r = 0.72 + 0.28 * np.cos(theta * 5.0 - 0.5) + 0.10 * np.cos(theta * 10.0)
            inside = rad <= lobe_r
            vein = np.exp(-np.abs(v) * 14.0) * (1.0 - np.clip(rad, 0.0, 1.0))
        else:
            # Pointed oval leaflet (slightly tapered tip)
            taper = 1.0 - 0.22 * np.clip(u, -1.0, 1.0)
            dist = (u * u) + (v / np.maximum(taper, 0.45)) ** 2
            inside = dist <= 1.0
            vein = np.exp(-np.abs(v) * 18.0) * np.clip(1.0 - u * u, 0.0, 1.0)
        if not np.any(inside):
            return
        shade = (0.74 + 0.40 * f_var[inside] + 0.18 * vein[inside])[..., None]
        rgb[inside] = np.clip(col * shade, 0.03, 0.42)
        alpha[inside] = 1.0
        height[inside] = np.maximum(height[inside], 0.55 + 0.35 * vein[inside])

    # Central branching twig stems
    draw_twig((0.50, 0.04), (0.50, 0.88), 0.011)
    for branch_p in [
        ((0.50, 0.22), (0.18, 0.46)),
        ((0.50, 0.28), (0.82, 0.50)),
        ((0.50, 0.48), (0.20, 0.74)),
        ((0.50, 0.52), (0.80, 0.76)),
        ((0.50, 0.68), (0.34, 0.90)),
        ((0.50, 0.70), (0.68, 0.90)),
    ]:
        draw_twig(branch_p[0], branch_p[1], 0.007)

    if style == "scholar":
        # ~78 crisp oval compound leaflets clustered organically along stems
        for _ in range(78):
            # Cluster inside an irregular natural canopy oval leaving sky gaps around edges!
            ang_pos = rng.uniform(0.0, 2.0 * math.pi)
            rad_pos = math.sqrt(rng.uniform(0.0, 1.0)) * rng.uniform(0.30, 0.43)
            cx = 0.50 + math.cos(ang_pos) * rad_pos
            cy = 0.52 + math.sin(ang_pos) * rad_pos * 0.96
            if cx < 0.08 or cx > 0.92 or cy < 0.08 or cy > 0.92:
                continue
            leaf_ang = math.atan2(cy - 0.30, cx - 0.50) + rng.uniform(-0.75, 0.75)
            rx = rng.uniform(0.055, 0.095)
            ry = rx * rng.uniform(0.42, 0.56)
            col = np.array(
                [rng.uniform(0.06, 0.14), rng.uniform(0.14, 0.26), rng.uniform(0.06, 0.12)],
                np.float32,
            )
            draw_leaf(cx, cy, leaf_ang, rx, ry, col, lobed=False)
    else:
        # ~32 broader palmate sycamore leaves with crisp serrated gaps
        for _ in range(34):
            ang_pos = rng.uniform(0.0, 2.0 * math.pi)
            rad_pos = math.sqrt(rng.uniform(0.0, 1.0)) * rng.uniform(0.24, 0.39)
            cx = 0.50 + math.cos(ang_pos) * rad_pos
            cy = 0.52 + math.sin(ang_pos) * rad_pos * 0.95
            if cx < 0.12 or cx > 0.88 or cy < 0.12 or cy > 0.88:
                continue
            leaf_ang = rng.uniform(0.0, 2.0 * math.pi)
            r_sz = rng.uniform(0.095, 0.145)
            col = np.array(
                [rng.uniform(0.08, 0.16), rng.uniform(0.15, 0.26), rng.uniform(0.07, 0.13)],
                np.float32,
            )
            draw_leaf(cx, cy, leaf_ang, r_sz, r_sz * rng.uniform(0.88, 1.08), col, lobed=True)

    # Strict 4px clean transparent border so UV clamp never creates square card seams
    alpha[:4, :] = 0.0
    alpha[-4:, :] = 0.0
    alpha[:, :4] = 0.0
    alpha[:, -4:] = 0.0

    rgba = np.concatenate([rgb, alpha[..., None]], axis=-1)
    # Damp nocturnal leaves: soft satin sheen without harsh flat-card white glare (roughness 0.58..0.80)
    rough = np.clip(0.58 + 0.22 * f_var, 0.52, 0.84)
    nrm = normal_from_height(height + 0.15 * f_var, 1.5)

    return pbr(
        f"MAT_{name}",
        rough=0.68,
        metal=0.0,
        bc=make_rgba_image(f"T_{name}_RGBA", rgba),
        rimg=make_image(f"T_{name}_R", rough, data=True, half=True),
        nimg=make_image(f"T_{name}_N", nrm, data=True, half=True),
        nstrength=0.55,
        alpha_mode="MASK",
        alpha_cutoff=0.5,
        double_sided=True,
    )


# =============================================================================
# 3. 高精度 BMesh 构件构建器 (MB)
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

    def quad_uv(self, p0, p1, p2, p3, mat, uv=(0.0, 1.0, 0.0, 1.0), rot=(0.0, 0.0, 0.0), pivot=None):
        """单层双面四边形（用于单层真透空玻璃片 & 树冠叶簇卡，零双层透明重叠排序 Bug）。"""
        bm = self.bm
        self.nbox += 1
        bid = self.nbox
        mi = self.mi(mat)
        pts = [Vector(p) for p in (p0, p1, p2, p3)]
        if rot != (0.0, 0.0, 0.0):
            R = Euler(rot, "XYZ").to_matrix()
            piv = Vector(pivot) if pivot is not None else sum(pts, Vector((0, 0, 0))) * 0.25
            pts = [piv + R @ (p - piv) for p in pts]
        vs = [bm.verts.new(p) for p in pts]
        f = bm.faces.new(vs)
        f.material_index = mi
        f[self.lbox] = bid
        f.smooth = False
        u0, u1, v0, v1 = uv
        for lp, coord in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
            lp[self.uvl].uv = coord
        self.explicit_uv.add(bid)
        return bid

    def tri_uv(self, p0, p1, p2, mat, uvs=((0.0, 0.0), (1.0, 0.0), (0.0, 1.0))):
        """单层双面三角形（用于破损碎玻璃尖角残片）。"""
        bm = self.bm
        self.nbox += 1
        bid = self.nbox
        mi = self.mi(mat)
        vs = [bm.verts.new(Vector(p)) for p in (p0, p1, p2)]
        f = bm.faces.new(vs)
        f.material_index = mi
        f[self.lbox] = bid
        f.smooth = False
        for lp, coord in zip(f.loops, uvs):
            lp[self.uvl].uv = coord
        self.explicit_uv.add(bid)
        return bid

    def sign_plate(self, cx, y_front, cz, w, h, thick, mat_front, mat_back):
        if thick > 0.001:
            self.box(cx - w * 0.5, cx + w * 0.5, y_front + 0.001, y_front + thick, cz - h * 0.5, cz + h * 0.5, mat_back)
        self.quad_uv(
            (cx - w * 0.5, y_front, cz - h * 0.5),
            (cx + w * 0.5, y_front, cz - h * 0.5),
            (cx + w * 0.5, y_front, cz + h * 0.5),
            (cx - w * 0.5, y_front, cz + h * 0.5),
            mat_front,
        )

    def cyl(self, center, axis, radius, length, mat, segs=10, r2=None, cap_ends=True, rot_euler=None):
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

    def leaf_cluster(self, center, size, rot_euler, mat):
        """2 片相交微穹曲 2x2 叶卡（消除平板反光切面，枝叶剪影更自然蓬松，16 三角面/簇）。"""
        bm = self.bm
        mi = self.mi(mat)
        c = Vector(center)
        R = Euler(rot_euler, "XYZ").to_matrix()
        hs = size * 0.5
        for tilt in (0.0, math.pi * 0.5):
            self.nbox += 1
            bid = self.nbox
            Rt = R @ Euler((0.20 if tilt == 0 else -0.20, 0.0, tilt), "XYZ").to_matrix()
            grid = []
            for iz in range(3):
                vz = iz / 2.0
                lz = (vz - 0.5) * size
                row = []
                for ix in range(3):
                    ux = ix / 2.0
                    lx = (ux - 0.5) * size
                    # Subtle organic pillow dome bulge so lighting wraps softly instead of flat glare
                    bulge = (1.0 - ((ux - 0.5) * 2.0) ** 2) * (1.0 - ((vz - 0.5) * 2.0) ** 2) * (hs * 0.22)
                    v = bm.verts.new(c + Rt @ Vector((lx, bulge, lz)))
                    row.append((v, ux, vz))
                grid.append(row)
            for iz in range(2):
                for ix in range(2):
                    v00, u00, w00 = grid[iz][ix]
                    v10, u10, w10 = grid[iz][ix + 1]
                    v11, u11, w11 = grid[iz + 1][ix + 1]
                    v01, u01, w01 = grid[iz + 1][ix]
                    f = bm.faces.new([v00, v10, v11, v01])
                    f.material_index = mi
                    f[self.lbox] = bid
                    f.smooth = True
                    for lp, uv in zip(f.loops, [(u00, w00), (u10, w10), (u11, w11), (u01, w01)]):
                        lp[self.uvl].uv = uv
            self.explicit_uv.add(bid)

    def pleated_curtain(self, x_anchor, width_top, width_waist, width_bot, y_base, z_bot, z_top, z_waist, mat):
        """连续一体束腰波浪褶皱布帘网格（零横缝，真实下垂褶皱）。"""
        bm = self.bm
        self.nbox += 1
        bid = self.nbox
        mi = self.mi(mat)
        nx, nz = 18, 12
        grid = []
        for iz in range(nz + 1):
            v = iz / nz
            z = z_bot + (z_top - z_bot) * v
            # Smooth pinch curve around z_waist
            waist_t = math.exp(-(((z - z_waist) / 0.24) ** 2))
            lin_w = width_bot * (1.0 - v) + width_top * v
            cur_w = lin_w * (1.0 - waist_t) + width_waist * waist_t
            # Slight drape pull inward toward glass at waist
            y_waist_shift = 0.014 * waist_t
            row = []
            for ix in range(nx + 1):
                u = ix / nx
                x = x_anchor + u * cur_w
                # 4.5 deep sinusoidal cloth folds (deeper when gathered at waist)
                pleat_amp = 0.017 * (0.75 + 0.45 * waist_t) * (0.35 + 0.65 * math.sin(u * math.pi))
                y = y_base + y_waist_shift - math.sin(u * math.pi * 9.0) * pleat_amp
                vert = bm.verts.new(Vector((x, y, z)))
                row.append((vert, u, v))
            grid.append(row)
        for iz in range(nz):
            for ix in range(nx):
                v00, u00, w00 = grid[iz][ix]
                v10, u10, w10 = grid[iz][ix + 1]
                v11, u11, w11 = grid[iz + 1][ix + 1]
                v01, u01, w01 = grid[iz + 1][ix]
                f = bm.faces.new([v00, v10, v11, v01])
                f.material_index = mi
                f[self.lbox] = bid
                f.smooth = True
                for lp, uv in zip(f.loops, [(u00, w00), (u10, w10), (u11, w11), (u01, w01)]):
                    lp[self.uvl].uv = uv
        self.explicit_uv.add(bid)
        return bid

    def finish(self, name):
        bm = self.bm
        non_explicit = [f for f in bm.faces if f[self.lbox] not in self.explicit_uv]
        if non_explicit:
            bmesh.ops.recalc_face_normals(bm, faces=non_explicit)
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
# 4. 枢轴规范化 & GLB 导出 & 严格自检（含透明材质 alphaMode 断言）
# =============================================================================
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"


def normalize_pivot(objs, mode="bottom_center"):
    """mode:
      - wall_center:        保留墙面原定坐标（严禁移动 Y/Z 破坏墙洞 0.18m 居中包口契约）
      - bottom_center:      glTF minY=0, X centered, Z centered
      - bottom_back_center: glTF minY=0, X centered, minZ=0 (extends into +Z; Blender max_y=0)
    """
    if mode == "wall_center":
        return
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
        export_image_format="JPEG",  # Blender 4.5 auto-keeps PNG for RGBA alpha images
        export_materials="EXPORT",
    )
    try:
        bpy.ops.export_scene.gltf(export_image_quality=jpeg_q, **kw)
    except TypeError:
        bpy.ops.export_scene.gltf(**kw)
    return os.path.getsize(path)


def inspect_glb_strict(glb_path, expect_alpha_mode=None):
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
    mats = gltf.get("materials", [])
    assert mats, f"Zero materials in {glb_path}"

    alpha_modes = [m.get("alphaMode", "OPAQUE") for m in mats]
    if expect_alpha_mode is not None:
        assert expect_alpha_mode in alpha_modes, (
            f"{glb_path}: expected material with alphaMode={expect_alpha_mode}, got {alpha_modes}"
        )
        if expect_alpha_mode == "MASK":
            assert "BLEND" not in alpha_modes, f"{glb_path}: tree foliage must NOT use BLEND! got {alpha_modes}"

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
        stride = bv.get("byteStride", 12)
        base = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
        for i in range(acc["count"]):
            x, y, z = struct.unpack_from("<fff", bin_blob, base + i * stride)
            assert math.isfinite(x) and math.isfinite(y) and math.isfinite(z), f"NaN/Inf in {glb_path}"
            vmin[0] = min(vmin[0], x)
            vmin[1] = min(vmin[1], y)
            vmin[2] = min(vmin[2], z)
            vmax[0] = max(vmax[0], x)
            vmax[1] = max(vmax[1], y)
            vmax[2] = max(vmax[2], z)

    vsize = [vmax[i] - vmin[i] for i in range(3)]
    return vmin, vmax, vsize, len(mats), len(gltf.get("images", [])), alpha_modes


# =============================================================================
# 5. 3 套真透空透明脏玻璃 1999 外窗建造函数（绝无不透明背板！）
#    坐标契约：Blender X=0, Y=0, Z=0 为墙洞几何中心（1.48 x 1.34m，墙厚 0.18m ∈ Y[-0.09,+0.09]）
#    Blender -Y = glTF +Z（朝室内），Blender +Y = glTF -Z（朝室外）
# =============================================================================
def _build_common_through_window_frame(mb, m_green, m_conc, m_rust):
    """构建完整包覆 0.18m 墙体切口 (1.48 x 1.34m) 的外翻包口框、深度窗套 (D=0.26m) 与室内外水泥窗台。"""
    # Cutout half-sizes: hw_cut = 0.74, hh_cut = 0.67
    # Outer trim flange overlaps wall cutout by 4cm on all sides -> 1.56 x 1.42m (hw_out=0.78, hh_out=0.71)
    hw_cut, hh_cut = 0.74, 0.67
    hw_out, hh_out = 0.78, 0.71
    jamb_t = 0.052  # inner clear opening: X ∈ [-0.688, +0.688] (1.376m), Z ∈ [-0.630, +0.618] (1.248m)

    # 1. 深 0.26m 贯穿墙洞钢框+包口（Blender Y ∈ [-0.13, +0.13]，彻底包住 0.18m 墙体切口无任何黑缝！）
    # 左右立框
    mb.box(-hw_cut, -hw_cut + jamb_t, -0.130, 0.130, -hh_cut + 0.03, hh_cut, m_green, bevel=0.003)
    mb.box(hw_cut - jamb_t, hw_cut, -0.130, 0.130, -hh_cut + 0.03, hh_cut, m_green, bevel=0.003)
    # 顶框
    mb.box(-hw_cut, hw_cut, -0.130, 0.130, hh_cut - jamb_t, hh_cut, m_green, bevel=0.003)
    # 室内外双侧 4cm 外翻包口压条（彻底遮挡墙面切口接缝，零穿帮漏光！）
    for y0, y1 in ((-0.122, -0.088), (0.088, 0.122)):
        mb.box(-hw_out, -hw_cut + 0.015, y0, y1, -hh_out + 0.06, hh_out, m_green, bevel=0.003)
        mb.box(hw_cut - 0.015, hw_out, y0, y1, -hh_out + 0.06, hh_out, m_green, bevel=0.003)
        mb.box(-hw_out, hw_out, y0, y1, hh_cut - 0.015, hh_out, m_green, bevel=0.003)

    # 2. 室内水泥窗台（glTF +Z 探出至 +0.16m -> Blender Y ∈ [-0.16, +0.06]，厚 7.2cm，底边覆住下墙沿至 -0.71m）
    mb.box(-0.78, 0.78, -0.160, 0.075, -0.710, -0.635, m_conc, bevel=0.006)
    # 室内窗台下沿抹灰托线
    mb.box(-0.76, 0.76, -0.125, -0.088, -0.730, -0.708, m_conc, bevel=0.003)

    # 3. 室外滴水斜坡水泥窗台（glTF -Z 探出至 -0.17m -> Blender Y ∈ [+0.06, +0.17]，轻微向外排水倾斜）
    mb.box(-0.78, 0.78, 0.055, 0.170, -0.720, -0.646, m_conc, bevel=0.005, rot=(math.radians(-4.0), 0.0, 0.0))

    # 4. 内侧底部绿钢窗下槛（坐落在窗台面之上 Z ∈ [-0.635, -0.595]）
    mb.box(-hw_cut + jamb_t, hw_cut - jamb_t, -0.065, 0.065, -0.635, -0.595, m_green, bevel=0.002)

    # 5. 经典 1999 绿漆空腹钢窗 3×2 中梃：
    #    横亮子中梃位于 Z=+0.22（高于玩家眼高 +0.05m 达 17cm，确保平视窗外完全不被横框挡眼！）
    #    两根竖中梃位于 X=-0.228, +0.228（三等分宽 ~0.43m/格）
    z_transom = 0.22
    for mx in (-0.228, 0.228):
        mb.box(mx - 0.015, mx + 0.015, -0.036, 0.036, -0.595, hh_cut - jamb_t, m_green, bevel=0.002)
    mb.box(-hw_cut + jamb_t, hw_cut - jamb_t, -0.036, 0.036, z_transom - 0.015, z_transom + 0.015, m_green, bevel=0.002)

    # 左侧与中格极细内扇压条（不遮挡视野，增强金属层次）
    for x0, x1 in ((-0.688, -0.243), (-0.213, 0.213)):
        mb.box(x0, x0 + 0.014, -0.022, 0.022, -0.595, z_transom - 0.015, m_green)
        mb.box(x1 - 0.014, x1, -0.022, 0.022, -0.595, z_transom - 0.015, m_green)
    # 中心老式生锈铁窗执手插销（朝向室内 -Y）
    mb.box(-0.228 - 0.012, -0.228 + 0.012, -0.058, -0.032, -0.14, -0.03, m_rust, bevel=0.002)
    mb.cyl((-0.228, -0.068, -0.085), "y", 0.007, 0.026, m_rust, segs=6)


def _add_exterior_burglar_grille(mb, m_white, y_bar=0.150, n_bars=8, boxed=False):
    """室外侧（glTF -Z -> Blender +Y）剥落白漆细钢筋防盗网（大间距确保视线通透）。"""
    # 上中下 3 根扁铁横杆（中横杆落在亮子高度 Z=+0.22 避免拦住玩家平视线！）
    for hz in (-0.615, 0.220, 0.618):
        mb.box(-0.74, 0.74, y_bar - 0.008, y_bar + 0.008, hz - 0.011, hz + 0.011, m_white)
    # 竖钢筋立条
    for i in range(n_bars):
        bx = -0.64 + i * (1.28 / max(1, n_bars - 1))
        mb.cyl((bx, y_bar, 0.0), "z", 0.0065, 1.24, m_white, segs=6)
    # 4 处膨胀锚脚焊回室外窗框（Y=0.105 .. y_bar）
    for fx in (-0.72, 0.72):
        for fz in (-0.615, 0.220, 0.618):
            mb.box(fx - 0.011, fx + 0.011, 0.105, y_bar + 0.008, fz - 0.011, fz + 0.011, m_white)
    if boxed:
        # 侧向防盗栏回折立筋（构成经典 1999 微微外凸的防盗窗笼，留出外开窗扇空间）
        for fx in (-0.72, 0.72):
            mb.cyl((fx, 0.5 * (0.115 + y_bar), 0.0), "z", 0.006, 1.24, m_white, segs=6)


def _add_casement_sash(mb, m_green, m_glass, m_rust, x_hinge, x_free, z0, z1, open_deg=0.0, broken=False):
    """构建右扇可外开钢窗扇（绕 x_hinge 沿 Blender +Y / glTF -Z 向室外推开）。"""
    y_plane = 0.005
    rad = math.radians(open_deg)
    # Rotating around +Z at (x_hinge, y_plane): negative angle swings x_free < x_hinge into +Y (outdoors)!
    rot = (0.0, 0.0, -rad) if x_free < x_hinge else (0.0, 0.0, rad)
    piv = (x_hinge, y_plane, 0.5 * (z0 + z1))
    xmin, xmax = min(x_hinge, x_free), max(x_hinge, x_free)
    fw = 0.022

    # 窗扇四边细钢框
    mb.box(xmin, xmin + fw, y_plane - 0.016, y_plane + 0.016, z0, z1, m_green, rot=rot, pivot=piv)
    mb.box(xmax - fw, xmax, y_plane - 0.016, y_plane + 0.016, z0, z1, m_green, rot=rot, pivot=piv)
    mb.box(xmin, xmax, y_plane - 0.016, y_plane + 0.016, z0, z0 + fw, m_green, rot=rot, pivot=piv)
    mb.box(xmin, xmax, y_plane - 0.016, y_plane + 0.016, z1 - fw, z1, m_green, rot=rot, pivot=piv)
    # 老式风钩拉杆（微开时连着下框与窗扇）
    if abs(open_deg) > 1.0:
        mb.box(xmin + 0.03, xmin + 0.14, y_plane - 0.008, y_plane + 0.008, z0 + 0.03, z0 + 0.044, m_rust, rot=rot, pivot=piv)

    gx0, gx1 = xmin + fw, xmax - fw
    gz0, gz1 = z0 + fw, z1 - fw
    if not broken:
        mb.quad_uv(
            (gx0, y_plane, gz0),
            (gx1, y_plane, gz0),
            (gx1, y_plane, gz1),
            (gx0, y_plane, gz1),
            m_glass,
            rot=rot,
            pivot=piv,
        )
    else:
        # 破损豁口：仅留上下两片尖角碎玻璃，中间 100% 实空透景！
        mb.tri_uv((gx0, y_plane, gz1), (gx1, y_plane, gz1), (gx1, y_plane, gz1 - 0.24), m_glass, ((0, 1), (1, 1), (1, 0.6)))
        mb.tri_uv((gx0, y_plane, gz0), (gx0 + 0.19, y_plane, gz0), (gx0, y_plane, gz0 + 0.28), m_glass, ((0, 0), (0.5, 0), (0, 0.5)))


def _add_broken_pane_shards(mb, m_glass, x0, x1, z0, z1, y_plane=0.0):
    """在指定窗格四角留下尖角碎玻璃残片，中间完全透空无阻挡。"""
    w = x1 - x0
    h = z1 - z0
    mb.tri_uv((x0, y_plane, z1), (x0 + w * 0.52, y_plane, z1), (x0, y_plane, z1 - h * 0.44), m_glass, ((0, 1), (0.5, 1), (0, 0.55)))
    mb.tri_uv((x1, y_plane, z0), (x1 - w * 0.46, y_plane, z0), (x1, y_plane, z0 + h * 0.38), m_glass, ((1, 0), (0.5, 0), (1, 0.4)))
    mb.tri_uv((x1, y_plane, z1), (x1, y_plane, z1 - h * 0.26), (x1 - w * 0.30, y_plane, z1), m_glass, ((1, 1), (1, 0.72), (0.7, 1)))


# --- [1] window_steel_grille_through.glb ---
def build_window_steel_grille_through():
    m_green = gen_painted_steel("WSGT_Green", 3101, (0.12, 0.29, 0.21), rust_amt=0.42, metal_val=0.42)
    m_white = gen_peeling_white_steel("WSGT_Grille", 3102, rust_amt=0.36)
    m_conc = gen_concrete_stone("WSGT_Sill", 3103, (0.41, 0.42, 0.39), damp=0.48)
    m_rust = gen_dark_rust_iron("WSGT_Rust", 3104, rust_amt=0.65, metal_val=0.72)
    m_glass = gen_translucent_dirty_glass("WSGT_Glass", 3105, base_alpha=0.050, edge_alpha=0.165)

    mb = MB([m_green, m_white, m_conc, m_rust, m_glass], uv_scale=1.35)
    _build_common_through_window_frame(mb, m_green, m_conc, m_rust)

    # 3 个上亮子窗格（左/中装低透明雨痕脏玻璃，右上格碎角透风！）
    z_top0, z_top1 = 0.235, 0.618
    for x0, x1 in ((-0.688, -0.243), (-0.213, 0.213)):
        mb.quad_uv((x0, 0.0, z_top0), (x1, 0.0, z_top0), (x1, 0.0, z_top1), (x0, 0.0, z_top1), m_glass)
    _add_broken_pane_shards(mb, m_glass, 0.243, 0.688, z_top0, z_top1, y_plane=0.0)

    # 3 个下主窗格（左/中装低透明雨痕脏玻璃，右扇微向外推开 12° 形成真实缝隙层次！）
    z_bot0, z_bot1 = -0.595, 0.205
    for x0, x1 in ((-0.674, -0.243), (-0.213, 0.213)):
        mb.quad_uv((x0, 0.0, z_bot0), (x1, 0.0, z_bot0), (x1, 0.0, z_bot1), (x0, 0.0, z_bot1), m_glass)
    _add_casement_sash(mb, m_green, m_glass, m_rust, x_hinge=0.688, x_free=0.243, z0=z_bot0, z1=z_bot1, open_deg=12.0, broken=False)

    # 室外白漆细防盗网（8 根竖筋，间距 ~18cm，位于 glTF Z=-0.155m / Blender Y=+0.155m，零穿模）
    _add_exterior_burglar_grille(mb, m_white, y_bar=0.155, n_bars=8, boxed=False)

    obj = mb.finish("window_steel_grille_through")
    normalize_pivot([obj], "wall_center")
    return [obj]


# --- [2] window_steel_boarded_through.glb ---
def build_window_steel_boarded_through():
    m_green = gen_painted_steel("WSBT_Green", 3201, (0.11, 0.27, 0.20), rust_amt=0.48, metal_val=0.44)
    m_white = gen_peeling_white_steel("WSBT_Grille", 3202, rust_amt=0.42)
    m_conc = gen_concrete_stone("WSBT_Sill", 3203, (0.39, 0.40, 0.37), damp=0.52)
    m_rust = gen_dark_rust_iron("WSBT_Rust", 3204, rust_amt=0.70, metal_val=0.72)
    m_wood = gen_rough_plank_wood("WSBT_Plank", 3205, (0.22, 0.14, 0.08), (0.44, 0.31, 0.18))
    m_glass = gen_translucent_dirty_glass("WSBT_Glass", 3206, base_alpha=0.052, edge_alpha=0.170)

    mb = MB([m_green, m_white, m_conc, m_rust, m_wood, m_glass], uv_scale=1.35)
    _build_common_through_window_frame(mb, m_green, m_conc, m_rust)

    # 上亮子 3 格（右上格破碎留尖角碎玻璃）
    z_top0, z_top1 = 0.235, 0.618
    for x0, x1 in ((-0.688, -0.243), (-0.213, 0.213)):
        mb.quad_uv((x0, 0.0, z_top0), (x1, 0.0, z_top0), (x1, 0.0, z_top1), (x0, 0.0, z_top1), m_glass)
    _add_broken_pane_shards(mb, m_glass, 0.243, 0.688, z_top0, z_top1, y_plane=0.0)

    # 下主窗 3 格（左下格破碎留碎玻璃豁口，中/右装脏玻璃，全部无背板！）
    z_bot0, z_bot1 = -0.595, 0.205
    _add_broken_pane_shards(mb, m_glass, -0.674, -0.243, z_bot0, z_bot1, y_plane=0.0)
    mb.quad_uv((-0.213, 0.0, z_bot0), (0.213, 0.0, z_bot0), (0.213, 0.0, z_bot1), (-0.213, 0.0, z_bot1), m_glass)
    _add_casement_sash(mb, m_green, m_glass, m_rust, x_hinge=0.688, x_free=0.243, z0=z_bot0, z1=z_bot1, open_deg=0.0, broken=False)

    # 室外白漆防盗网
    _add_exterior_burglar_grille(mb, m_white, y_bar=0.155, n_bars=8, boxed=False)

    # 室内侧（glTF Z ∈ [+0.105, +0.138] -> Blender Y ∈ [-0.138, -0.105]）3 根斜钉粗木板
    # 刻意在玩家眼高 (local Y = +0.05..+0.34) 与中下 (-0.34..-0.12) 留出 22~26cm 宽透景缝！
    planks = [
        (-0.77, 0.76, -0.132, -0.104, 0.36, 0.49, math.radians(-4.2)),
        (-0.76, 0.77, -0.142, -0.112, -0.10, 0.03, math.radians(5.2)),
        (-0.77, 0.75, -0.134, -0.104, -0.52, -0.39, math.radians(-3.0)),
    ]
    for x0, x1, y0, y1, z0, z1, ang in planks:
        mb.box(x0, x1, y0, y1, z0, z1, m_wood, bevel=0.003, rot=(0.0, ang, 0.0))
        cz = 0.5 * (z0 + z1)
        for nx in (-0.70, 0.70):
            nz = cz - math.sin(ang) * nx
            mb.cyl((nx, y0 - 0.004, nz), "y", 0.0065, 0.012, m_rust, segs=6)

    obj = mb.finish("window_steel_boarded_through")
    normalize_pivot([obj], "wall_center")
    return [obj]


# --- [3] window_duty_street_through.glb ---
def build_window_duty_street_through():
    m_green = gen_painted_steel("WDST_Green", 3301, (0.13, 0.31, 0.22), rust_amt=0.34, metal_val=0.38)
    m_white = gen_peeling_white_steel("WDST_Grille", 3302, rust_amt=0.32)
    m_conc = gen_concrete_stone("WDST_Sill", 3303, (0.43, 0.43, 0.40), damp=0.40)
    m_rust = gen_dark_rust_iron("WDST_Rust", 3304, rust_amt=0.58, metal_val=0.70)
    m_brass = gen_painted_steel("WDST_Brass", 3305, (0.56, 0.44, 0.20), rust_amt=0.22, metal_val=0.80)
    m_cloth = gen_curtain_cloth("WDST_Curtain", 3306, (0.17, 0.28, 0.41))
    # 传达室英雄外窗：超高通透暗底雨渍玻璃（中心 alpha ~0.04，手电直照零白雾）
    m_glass = gen_translucent_dirty_glass("WDST_Glass", 3307, base_alpha=0.040, edge_alpha=0.145, tint=(0.03, 0.05, 0.06))

    mb = MB([m_green, m_white, m_conc, m_rust, m_brass, m_cloth, m_glass], uv_scale=1.35)
    _build_common_through_window_frame(mb, m_green, m_conc, m_rust)

    # 上亮子 3 格全装高通透脏玻璃
    z_top0, z_top1 = 0.235, 0.618
    for x0, x1 in ((-0.688, -0.243), (-0.213, 0.213), (0.243, 0.688)):
        mb.quad_uv((x0, 0.0, z_top0), (x1, 0.0, z_top0), (x1, 0.0, z_top1), (x0, 0.0, z_top1), m_glass)

    # 下主窗：左/中装高通透雨痕玻璃；右扇向外推开 22° 畅通直望雨夜南院！
    z_bot0, z_bot1 = -0.595, 0.205
    for x0, x1 in ((-0.674, -0.243), (-0.213, 0.213)):
        mb.quad_uv((x0, 0.0, z_bot0), (x1, 0.0, z_bot0), (x1, 0.0, z_bot1), (x0, 0.0, z_bot1), m_glass)
    _add_casement_sash(mb, m_green, m_glass, m_rust, x_hinge=0.688, x_free=0.243, z0=z_bot0, z1=z_bot1, open_deg=22.0, broken=False)

    # 室外外凸微飘宽距细防盗栏（位于 Blender Y=+0.210 / glTF Z=-0.210，为 22° 外开窗扇留足 3cm 净空！6 根竖筋间距 ~22cm）
    _add_exterior_burglar_grille(mb, m_white, y_bar=0.210, n_bars=6, boxed=True)

    # 室内侧上方细铜挂杆 + 左侧扎起褪色蓝布帘（严格控制在左 22% 窗宽：X ∈ [-0.68, -0.38]，绝不挡中右主视野！）
    y_rod = -0.095
    mb.cyl((0.0, y_rod, 0.615), "x", 0.006, 1.44, m_brass, segs=8)
    for rx in (-0.70, 0.70):
        mb.box(rx - 0.010, rx + 0.010, y_rod - 0.010, -0.060, 0.600, 0.630, m_brass)
    # 连续一体束腰波浪褶皱布帘（零横缝，宽 0.29m 占 1.38m 内口 21%）
    mb.pleated_curtain(
        x_anchor=-0.680,
        width_top=0.295,
        width_waist=0.165,
        width_bot=0.255,
        y_base=-0.092,
        z_bot=-0.605,
        z_top=0.612,
        z_waist=-0.160,
        mat=m_cloth,
    )
    # 束帘布带环绕在束腰处
    mb.box(-0.688, -0.502, -0.114, -0.064, -0.178, -0.145, m_cloth, bevel=0.006)

    obj = mb.finish("window_duty_street_through")
    normalize_pivot([obj], "wall_center")
    return [obj]


# =============================================================================
# 6. 4 套 1999 本土外景补强构件建造函数
# =============================================================================

# --- [4] exterior_courtyard_tree_a.glb (~4.8 x 6.4 x 4.6m, bottom_center, 老槐树) ---
def build_courtyard_tree_a():
    m_bark = gen_tree_bark("TreeA_Bark", 4101, base_col=(0.15, 0.125, 0.10))
    m_leaf = gen_foliage_cluster_mat("TreeA_Leaves", 4102, style="scholar")
    mb = MB([m_bark, m_leaf], uv_scale=0.85)
    rng = np.random.default_rng(4199)

    # 1. 抓地老树根隆起（4 条粗根稳稳踩地 Z=0）
    for i in range(4):
        ang = i * math.pi * 0.5 + 0.35
        ca, sa = math.cos(ang), math.sin(ang)
        mb.tube_path(
            [(ca * 0.10, sa * 0.10, 0.45), (ca * 0.30, sa * 0.30, 0.14), (ca * 0.52, sa * 0.52, 0.0)],
            [0.14, 0.10, 0.05],
            m_bark,
            segs=7,
        )

    # 2. 沧桑微弯主干 (Z=0.0 -> 2.35m，平滑收细衔接分叉，零接口台阶)
    trunk_pts = [
        (0.0, 0.0, 0.0),
        (0.04, -0.03, 0.72),
        (0.09, 0.02, 1.45),
        (0.06, 0.05, 2.05),
        (0.03, 0.04, 2.55),
    ]
    mb.tube_path(trunk_pts, [0.26, 0.22, 0.195, 0.175, 0.135], m_bark, segs=9)

    # 3. 4 条粗壮分叉主枝（自树干内部 Z=1.88 平滑长出，无折角台阶）+ 12 条二级弯枝
    bough_specs = [
        # (yaw_deg, elev_end, reach, r0)
        (20, 5.10, 1.92, 0.148),
        (115, 5.35, 1.82, 0.142),
        (210, 4.95, 1.96, 0.148),
        (305, 5.45, 1.72, 0.138),
    ]
    crown_anchors = []
    for bi, (yaw_d, z_end, reach, r0) in enumerate(bough_specs):
        yaw = math.radians(yaw_d)
        ca, sa = math.cos(yaw), math.sin(yaw)
        p0 = Vector((0.06, 0.04, 1.88))
        p_neck = Vector((0.05 + ca * 0.12, 0.04 + sa * 0.12, 2.28))
        p1 = p_neck + Vector((ca * reach * 0.36, sa * reach * 0.36, (z_end - p_neck.z) * 0.36))
        p2 = p_neck + Vector((ca * reach * 0.72 + rng.uniform(-0.14, 0.14), sa * reach * 0.72 + rng.uniform(-0.14, 0.14), (z_end - p_neck.z) * 0.74))
        p3 = p_neck + Vector((ca * reach, sa * reach, z_end - p_neck.z))
        mb.tube_path([p0, p_neck, p1, p2, p3], [r0, r0 * 0.88, r0 * 0.70, r0 * 0.48, r0 * 0.25], m_bark, segs=7)
        crown_anchors.append((p1 + Vector((0, 0, 0.35)), 1.05))
        crown_anchors.append((p2, 1.12))
        crown_anchors.append((p3, 1.08))

        # 3 secondary twigs per bough
        for ti, (side_ang, dz, ext) in enumerate([(-0.55, 0.85, 0.92), (0.52, 0.65, 0.88), (0.05, 1.05, 0.62)]):
            base_p = p1 if ti == 0 else p2
            syaw = yaw + side_ang
            t_mid = base_p + Vector((math.cos(syaw) * ext * 0.5, math.sin(syaw) * ext * 0.5, dz * 0.55))
            t_end = base_p + Vector((math.cos(syaw) * ext, math.sin(syaw) * ext, dz))
            mb.tube_path([base_p, t_mid, t_end], [r0 * 0.45, r0 * 0.28, 0.022], m_bark, segs=6)
            crown_anchors.append((t_mid, 0.98))
            crown_anchors.append((t_end, 1.06))

    # Central leader stem for top crown silhouette (~5.9m)
    mb.tube_path(
        [trunk_pts[-1], (-0.05, -0.04, 3.65), (0.06, 0.08, 4.85), (-0.04, 0.02, 5.75)],
        [0.132, 0.095, 0.055, 0.024],
        m_bark,
        segs=7,
    )
    crown_anchors.append((Vector((0.0, 0.0, 5.55)), 1.25))
    crown_anchors.append((Vector((0.38, -0.28, 5.15)), 1.15))
    crown_anchors.append((Vector((-0.40, 0.32, 5.20)), 1.15))
    crown_anchors.append((Vector((0.0, 0.0, 4.15)), 1.20))

    # 4. 丰满不规则老槐树冠叶簇（~130 簇 2x2 穹曲叶卡，ALPHA_SCISSOR 锐利枝叶剪影！）
    for anchor, base_sz in crown_anchors:
        for _ in range(4):
            off = Vector((rng.uniform(-0.62, 0.62), rng.uniform(-0.62, 0.62), rng.uniform(-0.32, 0.44)))
            pos = anchor + off
            pos.z = max(2.65, min(5.95, pos.z))
            r_xy = math.hypot(pos.x, pos.y)
            if r_xy > 1.95:
                pos.x *= 1.95 / r_xy
                pos.y *= 1.95 / r_xy
            sz = base_sz * float(rng.uniform(0.80, 1.14))
            rot = (float(rng.uniform(-0.45, 0.45)), float(rng.uniform(-0.45, 0.45)), float(rng.uniform(0.0, 6.28)))
            mb.leaf_cluster(pos, sz, rot, m_leaf)

    obj = mb.finish("exterior_courtyard_tree_a")
    normalize_pivot([obj], "bottom_center")
    return [obj]


# --- [5] exterior_courtyard_tree_b.glb (~4.2 x 8.2 x 4.2m, bottom_center, 高挑老梧桐) ---
def build_courtyard_tree_b():
    m_bark = gen_tree_bark("TreeB_Bark", 4201, base_col=(0.24, 0.23, 0.20), mottle_col=(0.42, 0.41, 0.34))
    m_leaf = gen_foliage_cluster_mat("TreeB_Leaves", 4202, style="sycamore")
    mb = MB([m_bark, m_leaf], uv_scale=0.80)
    rng = np.random.default_rng(4299)

    # 1. 根部抓地隆起
    for i in range(4):
        ang = i * math.pi * 0.5 + 0.72
        ca, sa = math.cos(ang), math.sin(ang)
        mb.tube_path(
            [(ca * 0.08, sa * 0.08, 0.48), (ca * 0.26, sa * 0.26, 0.15), (ca * 0.46, sa * 0.46, 0.0)],
            [0.13, 0.09, 0.045],
            m_bark,
            segs=7,
        )

    # 2. 高挑通直老梧桐主干 (Z=0.0 -> 3.45m，平滑衔接主干分叉)
    trunk_pts = [
        (0.0, 0.0, 0.0),
        (-0.03, 0.04, 1.05),
        (0.04, 0.02, 2.08),
        (0.02, -0.02, 2.95),
        (0.01, -0.02, 3.55),
    ]
    mb.tube_path(trunk_pts, [0.23, 0.20, 0.175, 0.155, 0.125], m_bark, segs=9)

    # 3. 5 条陡斜向上展开主干枝（自 Z=2.75 树干内平滑长出，零台阶）+ 顶梢主枝直达 7.5m
    crown_anchors = []
    bough_specs = [
        (12, 6.75, 1.60, 0.125),
        (86, 7.15, 1.52, 0.120),
        (162, 6.60, 1.66, 0.125),
        (236, 7.00, 1.56, 0.120),
        (308, 6.85, 1.50, 0.115),
    ]
    for yaw_d, z_end, reach, r0 in bough_specs:
        yaw = math.radians(yaw_d)
        ca, sa = math.cos(yaw), math.sin(yaw)
        p0 = Vector((0.02, -0.02, 2.75))
        p_neck = Vector((0.02 + ca * 0.10, -0.02 + sa * 0.10, 3.22))
        p1 = p_neck + Vector((ca * reach * 0.36, sa * reach * 0.36, (z_end - p_neck.z) * 0.36))
        p2 = p_neck + Vector((ca * reach * 0.72, sa * reach * 0.72, (z_end - p_neck.z) * 0.72))
        p3 = p_neck + Vector((ca * reach, sa * reach, z_end - p_neck.z))
        mb.tube_path([p0, p_neck, p1, p2, p3], [r0, r0 * 0.86, r0 * 0.70, r0 * 0.48, 0.028], m_bark, segs=7)
        crown_anchors.append((p1 + Vector((0, 0, 0.45)), 1.05))
        crown_anchors.append((p2, 1.15))
        crown_anchors.append((p3, 1.12))

        for side_ang, dz, ext in [(-0.48, 0.95, 0.80), (0.48, 1.10, 0.74)]:
            syaw = yaw + side_ang
            t_end = p2 + Vector((math.cos(syaw) * ext, math.sin(syaw) * ext, dz))
            mb.tube_path([p2, 0.5 * (p2 + t_end) + Vector((0, 0, 0.12)), t_end], [r0 * 0.44, r0 * 0.25, 0.020], m_bark, segs=6)
            crown_anchors.append((t_end, 1.08))

    # Central crown spire up to 7.65m
    mb.tube_path(
        [trunk_pts[-1], (0.04, 0.05, 4.85), (-0.05, 0.02, 6.25), (0.02, -0.02, 7.45)],
        [0.122, 0.090, 0.055, 0.022],
        m_bark,
        segs=7,
    )
    crown_anchors.append((Vector((0.0, 0.0, 7.55)), 1.25))
    crown_anchors.append((Vector((0.35, 0.28, 6.95)), 1.15))
    crown_anchors.append((Vector((-0.35, -0.25, 7.10)), 1.15))
    crown_anchors.append((Vector((0.0, 0.0, 5.55)), 1.20))

    # 4. 高挑树冠叶片集群（Z ∈ [3.6, 8.2m]，水平直径 ~4.2m）
    for anchor, base_sz in crown_anchors:
        for _ in range(4):
            off = Vector((rng.uniform(-0.55, 0.55), rng.uniform(-0.55, 0.55), rng.uniform(-0.35, 0.48)))
            pos = anchor + off
            pos.z = max(3.65, min(7.72, pos.z))
            r_xy = math.hypot(pos.x, pos.y)
            if r_xy > 1.62:
                pos.x *= 1.62 / r_xy
                pos.y *= 1.62 / r_xy
            sz = base_sz * float(rng.uniform(0.80, 1.12))
            rot = (float(rng.uniform(-0.42, 0.42)), float(rng.uniform(-0.42, 0.42)), float(rng.uniform(0.0, 6.28)))
            mb.leaf_cluster(pos, sz, rot, m_leaf)

    obj = mb.finish("exterior_courtyard_tree_b")
    normalize_pivot([obj], "bottom_center")
    return [obj]


# --- [6] exterior_unit_canopy.glb (2.90 x 3.25 x 1.95m, bottom_back_center, 贴南外墙 z=+8.09 向 +Z 探出) ---
def build_unit_canopy():
    m_conc = gen_concrete_stone("UC_Conc", 4301, (0.43, 0.44, 0.41), damp=0.52)
    m_plaster = gen_concrete_stone("UC_Plaster", 4302, (0.50, 0.50, 0.46), damp=0.38)
    m_green = gen_painted_steel("UC_Dado", 4303, (0.13, 0.28, 0.21), rust_amt=0.36, metal_val=0.18)
    m_rust = gen_dark_rust_iron("UC_Pipe", 4304, rust_amt=0.68, metal_val=0.72)
    m_plaque = pbr("MAT_UC_Plaque", rough=0.58, metal=0.22, bc=load_packed_png("barrier_header_unit4.png"))
    m_lamp_glass = gen_translucent_dirty_glass("UC_LampGlass", 4305, base_alpha=0.22, edge_alpha=0.38, tint=(0.45, 0.38, 0.24))

    mb = MB([m_conc, m_plaster, m_green, m_rust, m_plaque, m_lamp_glass], uv_scale=0.95)
    W, H, D = 2.90, 3.25, 1.95
    hw = W * 0.5  # 1.45

    # Blender Y ∈ [-D, 0.0] -> glTF Z ∈ [0.0, +D] (minZ=0 贴墙面，向 +Z 探出 1.95m！)
    # 1. 两侧敞开混凝土立柱（前端 X = ±1.29m，Y = -1.76m，0.22 x 0.22m 截面，中间净宽 2.36m，侧面全敞开！）
    for sx in (-1, 1):
        cx = sx * 1.29
        cy = -1.76
        # 落地水泥柱基座 (0.0..0.28m)
        mb.box(cx - 0.14, cx + 0.14, cy - 0.14, cy + 0.14, 0.0, 0.28, m_conc, bevel=0.008)
        # 绿漆耐磨下柱裙 (0.28..1.24m)
        mb.box(cx - 0.11, cx + 0.11, cy - 0.11, cy + 0.11, 0.28, 1.24, m_green, bevel=0.005)
        # 斑驳灰浆上柱身 (1.24..2.72m)
        mb.box(cx - 0.11, cx + 0.11, cy - 0.11, cy + 0.11, 1.24, 2.72, m_plaster, bevel=0.005)
        # 柱顶托梁牛腿 (2.56..2.72m)
        mb.box(cx - 0.13, cx + 0.13, cy - 0.13, cy + 0.13, 2.62, 2.72, m_conc, bevel=0.005)
        # 贴墙侧纵向连梁 (Y = -1.86..0.0, Z = 2.66..2.86m)
        mb.box(cx - 0.10, cx + 0.10, -1.86, 0.0, 2.66, 2.86, m_conc, bevel=0.004)

    # 2. 现浇混凝土大门头雨棚顶板（净顶高严格 2.72m，高于单元门 2.58m！）
    # 主顶板 (Z = 2.72..2.92m)
    mb.box(-hw, hw, -D + 0.04, 0.0, 2.72, 2.92, m_conc, bevel=0.006)
    # 四周加高雨棚门头女儿墙/挑檐额枋 (Z = 2.92..3.20m)
    mb.box(-hw, hw, -D, -D + 0.16, 2.78, 3.20, m_plaster, bevel=0.006)          # 前门头额枋
    mb.box(-hw, -hw + 0.15, -D, 0.0, 2.86, 3.20, m_plaster, bevel=0.005)        # 左侧女儿墙
    mb.box(hw - 0.15, hw, -D, 0.0, 2.86, 3.20, m_plaster, bevel=0.005)          # 右侧女儿墙
    # 顶部混凝土压顶挑沿（到达总高 3.25m）
    mb.box(-hw - 0.01, hw + 0.01, -D - 0.01, 0.0, 3.19, H, m_conc, bevel=0.005)

    # 3. 门头正面搪瓷牌匾「幸福里家属院 四号楼 · 一单元」（居中嵌在前额枋，朝南 -Y -> glTF +Z！）
    mb.sign_plate(0.0, -D - 0.016, 2.97, 1.62, 0.32, 0.016, m_plaque, m_rust)

    # 4. 右侧柱内侧镀锌锈蚀落水管（贴右柱外缘，毫不挡正中视线）
    px, py = 1.15, -1.76
    mb.cyl((px, py, 1.50), "z", 0.036, 2.50, m_rust, segs=10)
    mb.cyl((px, py, 2.72), "z", 0.056, 0.14, m_rust, segs=10)  # 承雨斗
    # 底部向外排水弯头
    mb.tube_path([(px, py, 0.30), (px, py - 0.08, 0.16), (px, py - 0.16, 0.12)], 0.036, m_rust, segs=8)
    for cz in (0.65, 1.45, 2.25):
        mb.box(px - 0.045, px + 0.08, py - 0.045, py + 0.045, cz - 0.016, cz + 0.016, m_rust)

    # 5. 雨棚顶底正中老式铁网吸顶门灯壳（Z=2.66..2.72m，供 Godot 门头灯发光）
    mb.cyl((0.0, -0.95, 2.70), "z", 0.11, 0.04, m_rust, segs=12)
    mb.cyl((0.0, -0.95, 2.655), "z", 0.085, 0.055, m_lamp_glass, segs=12)

    obj = mb.finish("exterior_unit_canopy")
    normalize_pivot([obj], "bottom_back_center")
    return [obj]


# --- [7] exterior_bike_shed.glb (9.60 x 2.85 x 3.00m, bottom_center, 敞开式波纹铁皮单车棚) ---
def build_bike_shed():
    m_roof = gen_corrugated_iron_roof("BS_Roof", 4401)
    m_green = gen_painted_steel("BS_Posts", 4402, (0.12, 0.28, 0.20), rust_amt=0.46, metal_val=0.52)
    m_rust = gen_dark_rust_iron("BS_Rust", 4403, rust_amt=0.68, metal_val=0.72)
    m_conc = gen_concrete_stone("BS_Pier", 4404, (0.38, 0.39, 0.36), damp=0.55)

    mb = MB([m_roof, m_green, m_rust, m_conc], uv_scale=0.65)
    W, D = 9.60, 3.00
    hw, hd = W * 0.5, D * 0.5  # 4.80, 1.50

    # 坡屋顶几何：前高檐在 Blender Y = -1.50 (glTF +Z 朝四号楼北窗) Z = 2.85m；
    # 后低檐在 Blender Y = +1.50 (glTF -Z 朝北后院红砖墙) Z = 2.26m。
    z_front = 2.82
    z_back = 2.26
    slope_rad = math.atan2(z_front - z_back, D)  # ~10.5 deg

    def roof_z(y_bl):
        t = (y_bl + hd) / D  # 0 at front (-hd), 1 at back (+hd)
        return z_front * (1.0 - t) + z_back * t

    # 1. 5 榀开放式绿漆圆钢管排架（X = -4.35, -2.175, 0.0, +2.175, +4.35），全敞开无封墙！
    post_xs = [-4.35, -2.175, 0.0, 2.175, 4.35]
    y_fp = -1.16   # front post (glTF +Z)
    y_bp = 1.16    # rear post (glTF -Z)
    zf_top = roof_z(y_fp) - 0.05
    zb_top = roof_z(y_bp) - 0.05

    for px in post_xs:
        # 前后柱混凝土底座 (0.0..0.14m)
        for py, zt in ((y_fp, zf_top), (y_bp, zb_top)):
            mb.box(px - 0.11, px + 0.11, py - 0.11, py + 0.11, 0.0, 0.14, m_conc, bevel=0.008)
            mb.cyl((px, py, 0.14 + (zt - 0.14) * 0.5), "z", 0.040, zt - 0.14, m_green, segs=10)
        # 倾斜屋架斜梁（贯通前檐到后檐）
        mb.box(
            px - 0.032, px + 0.032,
            -hd + 0.08, hd - 0.08,
            0.5 * (z_front + z_back) - 0.09, 0.5 * (z_front + z_back) - 0.03,
            m_green,
            rot=(-slope_rad, 0.0, 0.0),
            pivot=(px, 0.0, 0.5 * (z_front + z_back) - 0.06),
        )
        # 水平桁架拉杆 + 前后焊死斜撑牛腿
        mb.cyl((px, 0.0, zb_top - 0.08), "y", 0.020, y_bp - y_fp, m_green, segs=8)
        mb.tube_path([(px, y_fp, zf_top - 0.42), (px, y_fp + 0.42, roof_z(y_fp + 0.42) - 0.08)], 0.018, m_green, segs=6)
        mb.tube_path([(px, y_bp, zb_top - 0.38), (px, y_bp - 0.38, roof_z(y_bp - 0.38) - 0.08)], 0.018, m_green, segs=6)

    # 2. 纵向檩条（5 根槽钢沿 X 贯通 9.48m）
    for frac in (0.06, 0.28, 0.50, 0.72, 0.94):
        py = -hd + frac * D
        pz = roof_z(py) - 0.035
        mb.box(-hw + 0.06, hw - 0.06, py - 0.024, py + 0.024, pz - 0.022, pz + 0.022, m_rust)

    # 3. 仅在后排立柱间加一条 0.58m 矮锈铁挡车横杠（绝不挡视线！）
    mb.cyl((0.0, y_bp, 0.56), "x", 0.022, post_xs[-1] - post_xs[0], m_rust, segs=8)

    # 4. 真实 3D 凹凸波纹锈蚀铁皮斜屋顶（32 道波峰，低面高立体剪影，精确落至 9.60 x 3.00 x 2.85m！）
    bm = mb.bm
    mi_roof = mb.mi(m_roof)
    mb.nbox += 1
    bid = mb.nbox
    n_waves = 32
    nx_verts = n_waves * 2 + 1  # peaks & troughs along X
    # Build top sheet with 3D corrugation amplitude ±0.022m
    row_front = []
    row_back = []
    for ix in range(nx_verts):
        u = ix / (nx_verts - 1)
        x = -hw + u * W
        wave_z = 0.024 if (ix % 2 == 0) else -0.020
        vf = bm.verts.new(Vector((x, -hd, z_front + wave_z)))
        vb = bm.verts.new(Vector((x, hd, z_back + wave_z)))
        row_front.append((vf, u))
        row_back.append((vb, u))
    for ix in range(nx_verts - 1):
        vf0, u0 = row_front[ix]
        vf1, u1 = row_front[ix + 1]
        vb0, _ = row_back[ix]
        vb1, _ = row_back[ix + 1]
        f = bm.faces.new([vf0, vf1, vb1, vb0])
        f.material_index = mi_roof
        f[mb.lbox] = bid
        f.smooth = True
        for lp, uv in zip(f.loops, [(u0 * 3.0, 0.0), (u1 * 3.0, 0.0), (u1 * 3.0, 1.5), (u0 * 3.0, 1.5)]):
            lp[mb.uvl].uv = uv
    mb.explicit_uv.add(bid)

    # 前后收口铁皮滴水沿板 + 后檐天沟 + 两端落水管
    mb.box(-hw, hw, -hd, -hd + 0.03, z_front - 0.07, z_front + 0.028, m_rust)
    mb.box(-hw, hw, hd - 0.08, hd, z_back - 0.09, z_back - 0.01, m_rust)
    for dx in (-4.42, 4.42):
        mb.cyl((dx, y_bp + 0.14, 1.12), "z", 0.032, 2.24, m_rust, segs=8)

    obj = mb.finish("exterior_bike_shed")
    normalize_pivot([obj], "bottom_center")
    return [obj]


# =============================================================================
# 7. 棚拍验收渲染（透明窗户背后放彩色格子靶板 + 暖光背照，直观核验真透空玻璃！）
# =============================================================================
def add_transparency_backdrop(z_center=0.0):
    """仅用于棚拍自审：在透空窗户室外侧 (+Y) 放置蓝白测试格+暖橘路灯光斑，验证 100% 真透空无背板。"""
    n = 128
    yy, xx = np.mgrid[0:n, 0:n]
    chk = (((xx // 16) + (yy // 16)) % 2).astype(np.float32)
    c1 = np.array([0.12, 0.24, 0.42], np.float32)
    c2 = np.array([0.48, 0.62, 0.78], np.float32)
    rgb = mix(c1, c2, chk)
    # Warm amber streetlight glow orb on right side
    gx = (xx / n - 0.68) ** 2 + (yy / n - 0.58) ** 2
    orb = np.exp(-gx / 0.025)
    rgb = np.clip(rgb + np.array([1.0, 0.62, 0.20], np.float32) * orb[..., None], 0.0, 1.0)
    m_bg = pbr("MAT_StudioBackdrop", rough=0.85, bc=make_image("T_StudioBG", rgb))
    nt = m_bg.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = bpy.data.images["T_StudioBG"]
    nt.links.new(t.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 0.85
    mb = MB([m_bg])
    mb.quad_uv((-1.8, 1.4, z_center - 1.2), (1.8, 1.4, z_center - 1.2), (1.8, 1.4, z_center + 1.2), (-1.8, 1.4, z_center + 1.2), m_bg)
    return mb.finish("StudioBackdropOnly")


def render_panel(out_png, cam_loc, target, key_energy=320.0, with_window_backdrop=False):
    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    except TypeError:
        scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 560
    scene.render.resolution_y = 420
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"

    world = bpy.data.worlds.new("StudioW")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.045, 0.065, 0.105, 1.0)
        bg.inputs[1].default_value = 0.85

    if with_window_backdrop:
        add_transparency_backdrop(target[2])

    cam_d = bpy.data.cameras.new("Cam")
    cam_d.lens = 34.0
    cam_o = bpy.data.objects.new("Cam", cam_d)
    scene.collection.objects.link(cam_o)
    cam_o.location = Vector(cam_loc)
    cam_o.rotation_euler = (Vector(target) - cam_o.location).to_track_quat("-Z", "Y").to_euler()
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

    add_area("Key", (cam_loc[0] * 0.65 + 2.0, cam_loc[1] - 0.8, cam_loc[2] + 2.2), target, key_energy, (1.0, 0.93, 0.82), 2.6)
    add_area("Fill", (-cam_loc[0] - 2.2, cam_loc[1] - 0.5, cam_loc[2] + 1.0), target, key_energy * 0.45, (0.65, 0.82, 1.0), 3.2)
    add_area("Rim", (0.0, -cam_loc[1] + 2.5, cam_loc[2] + 1.8), target, key_energy * 0.40, (0.55, 0.78, 1.0), 3.0)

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
        (
            "window_steel_grille_through",
            build_window_steel_grille_through,
            "wall_center",
            "BLEND",
            dict(cam_loc=(0.38, -2.05, 0.10), target=(0.0, 0.0, 0.0), key_energy=280.0, with_window_backdrop=True),
        ),
        (
            "window_steel_boarded_through",
            build_window_steel_boarded_through,
            "wall_center",
            "BLEND",
            dict(cam_loc=(0.38, -2.05, 0.10), target=(0.0, 0.0, 0.0), key_energy=280.0, with_window_backdrop=True),
        ),
        (
            "window_duty_street_through",
            build_window_duty_street_through,
            "wall_center",
            "BLEND",
            dict(cam_loc=(0.38, -2.05, 0.10), target=(0.0, 0.0, 0.0), key_energy=280.0, with_window_backdrop=True),
        ),
        (
            "exterior_courtyard_tree_a",
            build_courtyard_tree_a,
            "bottom_center",
            "MASK",
            dict(cam_loc=(2.8, -7.8, 3.2), target=(0.0, 0.0, 3.1), key_energy=2200.0, with_window_backdrop=False),
        ),
        (
            "exterior_courtyard_tree_b",
            build_courtyard_tree_b,
            "bottom_center",
            "MASK",
            dict(cam_loc=(3.2, -9.6, 4.2), target=(0.0, 0.0, 4.1), key_energy=2800.0, with_window_backdrop=False),
        ),
        (
            "exterior_unit_canopy",
            build_unit_canopy,
            "bottom_back_center",
            None,
            dict(cam_loc=(2.4, -4.8, 2.1), target=(0.0, -0.9, 1.65), key_energy=950.0, with_window_backdrop=False),
        ),
        (
            "exterior_bike_shed",
            build_bike_shed,
            "bottom_center",
            None,
            dict(cam_loc=(5.6, -8.8, 2.8), target=(0.0, 0.0, 1.35), key_energy=2400.0, with_window_backdrop=False),
        ),
    ]

    tmp_dir = tempfile.mkdtemp(prefix="xf404_win_ext_")
    panels = []
    manifest = {}

    for name, builder, pivot_mode, expect_alpha, cam_cfg in specs:
        clear_scene()
        objs = builder()
        tris = count_tris(objs)
        out_glb = os.path.join(MODELS_OUT, f"{name}.glb")
        size_b = export_glb(objs, out_glb, jpeg_q=88)
        vmin, vmax, vsize, n_mats, n_imgs, alpha_modes = inspect_glb_strict(out_glb, expect_alpha_mode=expect_alpha)

        # Strict pivot assertions
        if pivot_mode in ("bottom_center", "bottom_back_center"):
            assert abs(vmin[1]) < 0.005, f"{name}: minY={vmin[1]} != 0"
            assert abs(vmin[0] + vmax[0]) < 0.005, f"{name}: X not centered ({vmin[0]}..{vmax[0]})"
        if pivot_mode == "bottom_center":
            assert abs(vmin[2] + vmax[2]) < 0.005, f"{name}: Z not centered ({vmin[2]}..{vmax[2]})"
        elif pivot_mode == "bottom_back_center":
            assert abs(vmin[2]) < 0.005, f"{name}: minZ={vmin[2]} != 0"
        elif pivot_mode == "wall_center":
            # Must wrap 0.18m wall (Z ∈ [-0.09, +0.09]) with generous margin!
            assert vmin[2] <= -0.15 and vmax[2] >= 0.15, f"{name}: wall depth wrap too shallow ({vmin[2]}..{vmax[2]})"
            assert abs(vmin[0] + vmax[0]) < 0.02, f"{name}: window X not centered ({vmin[0]}..{vmax[0]})"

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
            "alpha_modes": alpha_modes,
        }
        print(
            f"GLB_OK {name}.glb | {size_b/1024:.1f}KB | {tris}T | mats={n_mats} imgs={n_imgs} alpha={alpha_modes} | "
            f"size=({vsize[0]:.3f}, {vsize[1]:.3f}, {vsize[2]:.3f}) | "
            f"min=({vmin[0]:.3f}, {vmin[1]:.3f}, {vmin[2]:.3f}) max=({vmax[0]:.3f}, {vmax[1]:.3f}, {vmax[2]:.3f}) | pivot={pivot_mode}"
        )

        p_png = os.path.join(tmp_dir, f"{name}.png")
        render_panel(p_png, **cam_cfg)
        panels.append(p_png)

    # Compose 4x2 studio preview sheet (2240 x 840)
    clear_scene()
    imgs = [load_png_rgb(p) for p in panels]
    blank = np.full_like(imgs[0], 0.04)
    while len(imgs) < 8:
        imgs.append(blank)
    row_top = np.concatenate(imgs[0:4], axis=1)
    row_bot = np.concatenate(imgs[4:8], axis=1)
    comp = np.concatenate([row_bot, row_top], axis=0)
    H_c, W_c = comp.shape[:2]
    rgba = np.ones((H_c, W_c, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(comp, 0.0, 1.0)
    out_img = bpy.data.images.new("WinExt1FPreview4x2", width=W_c, height=H_c, alpha=False)
    out_img.pixels.foreach_set(rgba.ravel())
    out_img.filepath_raw = PREVIEW_OUT
    out_img.file_format = "PNG"
    out_img.save()
    bpy.data.images.remove(out_img)
    shutil.copy2(PREVIEW_OUT, BRAIN_PREVIEW)
    shutil.rmtree(tmp_dir, ignore_errors=True)

    print(f"PREVIEW_SAVED={PREVIEW_OUT}")
    print(f"PREVIEW_BRAIN={BRAIN_PREVIEW}")
    print("WIN_EXT_MANIFEST_JSON_BEGIN")
    print(json.dumps(manifest, indent=2))
    print("WIN_EXT_MANIFEST_JSON_END")


if __name__ == "__main__":
    main()

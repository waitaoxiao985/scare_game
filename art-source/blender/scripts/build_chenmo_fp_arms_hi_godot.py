"""
Reproducible Headless Blender 4.5.17 Pipeline for 《幸福里 404》 Godot 4.8 3A First-Person Viewmodel:
  `d:\scare_game\godot-client\assets\models\char_chenmo_fp_arms_hi.glb`

Sources (ZERO overwriting of original 63 GLBs):
  1. Local CC0 MakeHuman/MPFB2 anatomical hands & tailored cuffed sleeves:
     `art-source/opening_cinema/.cache/3d_humans/rigs/chenmo_fp_hand_hi.blend`
  2. Poly Haven 2K CC0 scanned industrial lantern flashlight:
     `godot-client/assets/cc0_models/vintage_flashlight/vintage_flashlight_2k.gltf`
  3. Existing 1999 Wooden Clipboard (`clipboard_left` + readable "夜间抄表与巡楼守则" register):
     extracted cleanly from `godot-client/assets/models/char_chenmo_fp_arms.glb`

Round-2 Visual Polish (QA Audit Fixes):
  - Tailored radial cuff taper on BOTH left & right sleeves (eliminates loose suit balloon cliff)
  - Cycles-baked inter-finger/knuckle/cuff AO + anatomical skin mottling/knuckle warmth + fingernail roughness map + stronger skin micro-crease normal (`0.58`)
  - Compact bottom-left clipboard framing (`scale 0.84x`, top edge `y≈71%–75%`, `x≈15%–35%`), naturally flexed left thumb on wood rim, tailored left navy cuff cleanly visible
  - Sleek bottom-right lantern framing (`scale 0.70x`), 3/4 sculpted knuckle silhouette, curled right thumb resting squarely ON TOP of handle bar behind front bracket (zero bracket poke!)

Usage:
  F:\Blender\blender-4.5.17-windows-x64\blender.exe -b --factory-startup -P \
      d:\scare_game\art-source\blender\scripts\build_chenmo_fp_arms_hi_godot.py -- \
      --preview-dir <dir> [--preview-only]
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import bmesh
import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Euler, Matrix, Vector

REPO_ROOT = Path(r"d:\scare_game")
MPFB_BLEND = REPO_ROOT / "art-source" / "opening_cinema" / ".cache" / "3d_humans" / "rigs" / "chenmo_fp_hand_hi.blend"
FLASHLIGHT_GLTF = REPO_ROOT / "godot-client" / "assets" / "cc0_models" / "vintage_flashlight" / "vintage_flashlight_2k.gltf"
EXISTING_FP_GLB = REPO_ROOT / "godot-client" / "assets" / "models" / "char_chenmo_fp_arms.glb"
OUTPUT_GLB = REPO_ROOT / "godot-client" / "assets" / "models" / "char_chenmo_fp_arms_hi.glb"

FPS = 24

# Exact bones kept in pruned arm/hand skeleton (53 bones total: root + 26 per side)
KEEP_BONES = {"root"}
for _side in ("L", "R"):
    KEEP_BONES.update(
        {
            f"clavicle.{_side}",
            f"shoulder01.{_side}",
            f"upperarm01.{_side}",
            f"upperarm02.{_side}",
            f"lowerarm01.{_side}",
            f"lowerarm02.{_side}",
            f"wrist.{_side}",
            f"metacarpal1.{_side}",
            f"metacarpal2.{_side}",
            f"metacarpal3.{_side}",
            f"metacarpal4.{_side}",
        }
    )
    for _f in range(1, 6):
        for _j in range(1, 4):
            KEEP_BONES.add(f"finger{_f}-{_j}.{_side}")


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--preview-dir", type=str, default="")
    p.add_argument("--preview-only", action="store_true")
    p.add_argument("--output", type=str, default=str(OUTPUT_GLB))
    return p.parse_args(argv)


# -----------------------------------------------------------------------------
# 1. Numpy Image Processing & Clean glTF-2.0 PBR Material Baking
# -----------------------------------------------------------------------------
def img_to_np(img: bpy.types.Image) -> np.ndarray:
    w, h = img.size[0], img.size[1]
    arr = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(arr)
    return arr.reshape((h, w, 4))


def np_to_packed_img(name: str, arr: np.ndarray, colorspace: str = "sRGB") -> bpy.types.Image:
    h, w, _ = arr.shape
    old = bpy.data.images.get(name)
    if old:
        bpy.data.images.remove(old)
    img = bpy.data.images.new(name, width=w, height=h, alpha=True, float_buffer=False)
    img.colorspace_settings.name = colorspace
    clipped = np.clip(arr, 0.0, 1.0).astype(np.float32).ravel()
    img.pixels.foreach_set(clipped)
    img.pack()
    return img


def srgb_to_linear(x: np.ndarray) -> np.ndarray:
    return np.where(x <= 0.04045, x / 12.92, np.power(np.maximum(x + 0.055, 0.0) / 1.055, 2.4))


def linear_to_srgb(x: np.ndarray) -> np.ndarray:
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1.0 / 2.4) - 0.055)


def upsample_2x(arr: np.ndarray) -> np.ndarray:
    """Fast smooth 2x upsample (1024 -> 2048) via repeat + separable 3-tap box filter."""
    up = np.repeat(np.repeat(arr, 2, axis=0), 2, axis=1)
    up = 0.25 * np.roll(up, -1, axis=0) + 0.50 * up + 0.25 * np.roll(up, 1, axis=0)
    up = 0.25 * np.roll(up, -1, axis=1) + 0.50 * up + 0.25 * np.roll(up, 1, axis=1)
    return up


def make_skin_dermis_maps(size: int = 1024, seed: int = 404) -> Tuple[bpy.types.Image, np.ndarray, np.ndarray]:
    """
    Generate realistic multi-scale human skin micro-crease/pore normal map + organic mottling field
    + subtle roughness modulation field so skin reads unmistakably human (never smooth wax/clay).
    """
    rng = np.random.default_rng(seed)

    def tileable_noise(res: int, blurs: int = 2) -> np.ndarray:
        g = rng.random((res, res), dtype=np.float32)
        for _ in range(blurs):
            g = (
                g * 4.0
                + np.roll(g, 1, 0)
                + np.roll(g, -1, 0)
                + np.roll(g, 1, 1)
                + np.roll(g, -1, 1)
            ) / 8.0
        step = size // res
        if step <= 1:
            return g
        up = np.repeat(np.repeat(g, step, axis=0), step, axis=1)
        for _ in range(min(5, step)):
            up = (
                up * 4.0
                + np.roll(up, 1, 0)
                + np.roll(up, -1, 0)
                + np.roll(up, 1, 1)
                + np.roll(up, -1, 1)
            ) / 8.0
        return up

    n_macro = tileable_noise(32, 3)   # organic blood-flow / subtle skin tone mottling
    n_med = tileable_noise(128, 2)    # fine dorsal skin lattice / micro-wrinkle cells
    n_fine = tileable_noise(256, 2)   # micro-skin grain
    n_pore = tileable_noise(512, 1)   # dermis pores

    # Combine fine anisotropic micro-creases (ridged abs around 0.5) + pores
    creases = 1.0 - np.abs(n_med * 2.0 - 1.0)
    creases = np.power(np.clip(creases, 0.0, 1.0), 1.6)
    height = n_macro * 0.16 + creases * 0.42 + n_fine * 0.28 + n_pore * 0.14

    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 4.4
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 4.4
    nz = np.ones_like(height)
    norm = np.sqrt(dx * dx + dy * dy + nz * nz)
    nx = (-dx / norm) * 0.5 + 0.5
    ny = (-dy / norm) * 0.5 + 0.5
    nz_enc = (nz / norm) * 0.5 + 0.5
    nor_rgba = np.stack([nx, ny, nz_enc, np.ones_like(height)], axis=-1)
    nor_img = np_to_packed_img("chenmo_skin_nor_1k.png", nor_rgba, colorspace="Non-Color")

    # Normalize mottling around 0.0 in [-1, 1]
    mottle = (n_macro - float(np.mean(n_macro))) / max(float(np.std(n_macro)), 1e-4)
    # Normalize fine grain around 0.0
    grain = (n_fine - float(np.mean(n_fine))) / max(float(np.std(n_fine)), 1e-4)
    return nor_img, mottle, grain


def bake_mesh_ao_map(
    target_obj: bpy.types.Object,
    occluders: List[bpy.types.Object],
    img_name: str,
    size: int = 1024,
    samples: int = 20,
    distance: float = 0.09,
) -> np.ndarray:
    """Bake real geometric Ambient Occlusion (inter-finger crevices, knuckle folds, palm & cuff shadow) via Cycles CPU."""
    sc = bpy.context.scene
    prev_engine = sc.render.engine

    bake_img = bpy.data.images.new(img_name, width=size, height=size, alpha=False, float_buffer=False)
    bake_img.colorspace_settings.name = "Non-Color"

    # Temporary single-node bake material so Cycles writes AO directly to bake_img
    saved_mats = list(target_obj.data.materials)
    tmp_mat = bpy.data.materials.new("_TmpAOBakeMat")
    tmp_mat.use_nodes = True
    nt = tmp_mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    ao_node = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao_node.samples = 16
    ao_node.inputs["Distance"].default_value = distance
    emit = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(ao_node.outputs["AO"], emit.inputs["Color"])
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    tex_target = nt.nodes.new("ShaderNodeTexImage")
    tex_target.image = bake_img
    nt.nodes.active = tex_target

    target_obj.data.materials.clear()
    target_obj.data.materials.append(tmp_mat)

    # Hide everything except target_obj and requested occluders
    saved_hide = {}
    keep_set = set([target_obj] + list(occluders))
    for o in bpy.data.objects:
        if o.type == "MESH":
            saved_hide[o.name] = (o.hide_render, o.hide_viewport)
            show = o in keep_set
            o.hide_render = not show
            o.hide_viewport = not show

    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = False
    sc.render.bake.margin = 12
    sc.render.bake.use_clear = True

    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = target_obj
    target_obj.select_set(True)
    bpy.ops.object.bake(type="EMIT")
    target_obj.select_set(False)

    ao_arr = img_to_np(bake_img)[:, :, 0].copy()

    # Restore visibility, materials, and engine
    for oname, (hr, hv) in saved_hide.items():
        o = bpy.data.objects.get(oname)
        if o:
            o.hide_render = hr
            o.hide_viewport = hv
    target_obj.data.materials.clear()
    for m in saved_mats:
        target_obj.data.materials.append(m)
    bpy.data.materials.remove(tmp_mat, do_unlink=True)
    bpy.data.images.remove(bake_img, do_unlink=True)
    sc.render.engine = prev_engine
    return ao_arr


def rasterize_vgroup_uv_mask(mesh_obj: bpy.types.Object, vg_name: str, size: int = 1024) -> np.ndarray:
    """Rasterize a vertex group (e.g., `fingernails`) into a clean [0..1] UV mask for material modulation."""
    mask = np.zeros((size, size), dtype=np.float32)
    vg = mesh_obj.vertex_groups.get(vg_name)
    if not vg or not mesh_obj.data.uv_layers.active:
        return mask
    uv_data = mesh_obj.data.uv_layers.active.data
    v_has = set()
    for v in mesh_obj.data.vertices:
        for g in v.groups:
            if g.group == vg.index and g.weight > 0.25:
                v_has.add(v.index)
                break
    if not v_has:
        return mask
    for poly in mesh_obj.data.polygons:
        if any(vi in v_has for vi in poly.vertices):
            us = [uv_data[li].uv.x for li in poly.loop_indices]
            vs = [uv_data[li].uv.y for li in poly.loop_indices]
            u0 = max(0, int(min(us) * size) - 1)
            u1 = min(size - 1, int(max(us) * size) + 2)
            v0 = max(0, int(min(vs) * size) - 1)
            v1 = min(size - 1, int(max(vs) * size) + 2)
            mask[v0:v1, u0:u1] = 1.0
    # Slight soften at cuticle boundary
    for _ in range(2):
        mask = (
            mask * 4.0
            + np.roll(mask, 1, 0)
            + np.roll(mask, -1, 0)
            + np.roll(mask, 1, 1)
            + np.roll(mask, -1, 1)
        ) / 8.0
    return np.clip(mask, 0.0, 1.0)


def downsample_normal_2x(img: bpy.types.Image, out_name: str) -> bpy.types.Image:
    """Downsample 4K tangent normal map to 2K with crisp detail boost & proper unit-vector renormalization."""
    arr = img_to_np(img)
    h, w, _ = arr.shape
    if w > 2048 and h > 2048:
        vec = arr[:, :, :3] * 2.0 - 1.0
        vec2 = 0.25 * (vec[0::2, 0::2] + vec[0::2, 1::2] + vec[1::2, 0::2] + vec[1::2, 1::2])
        # Slightly boost XY normal relief so tailored 1999 cotton weave & folds pop crisply at 2K
        vec2[:, :, 0] *= 1.25
        vec2[:, :, 1] *= 1.25
        length = np.maximum(np.linalg.norm(vec2, axis=-1, keepdims=True), 1e-6)
        vec2 = vec2 / length
        out = np.concatenate([vec2 * 0.5 + 0.5, np.ones((h // 2, w // 2, 1), dtype=np.float32)], axis=-1)
        return np_to_packed_img(out_name, out, colorspace="Non-Color")
    return np_to_packed_img(out_name, arr, colorspace="Non-Color")


def build_clean_skin_material(
    hands_obj: bpy.types.Object,
    sleeves_obj: bpy.types.Object,
    nail_mask_1k: np.ndarray,
) -> bpy.types.Material:
    """
    Bake true 3A anatomical human skin PBR:
      - Cycles-baked inter-finger / knuckle-fold / palm / cuff-edge Ambient Occlusion baked directly into albedo
      - Subtle warm blood-flow mottling + dorsal dermis variation + subtle keratin fingernail tint
      - Multi-scale skin micro-crease/pore tangent normal map (`Strength = 0.58`)
      - Packed ORM texture (G=Roughness: dry dorsum 0.72, palms/knuckles 0.60, fingernails 0.36; B=Metallic 0.0)
    """
    src_img = bpy.data.images.get("young_lightskinned_male_diffuse3.png")
    assert src_img is not None, "Missing young_lightskinned_male_diffuse3.png in MPFB2 blend!"

    # Bake real geometric AO on the posed anatomical hands + tailored sleeve cuffs!
    ao_1k = bake_mesh_ao_map(hands_obj, [sleeves_obj], "_BakeSkinAO", size=1024, samples=20, distance=0.075)
    # Natural warm-shadow S-curve (accents finger webs, knuckles & palm tendons cleanly without soot!)
    ao_shaped = np.clip(np.power(np.clip(ao_1k, 0.10, 1.0), 1.16), 0.38, 1.0)
    ao_2k = upsample_2x(ao_shaped)

    nor_img, mottle_1k, grain_1k = make_skin_dermis_maps(1024, seed=404)
    mottle_2k = upsample_2x(mottle_1k)
    grain_2k = upsample_2x(grain_1k)
    nail_2k = upsample_2x(nail_mask_1k)

    arr = img_to_np(src_img)
    lin = srgb_to_linear(arr[:, :, :3])

    # Warm-neutral East Asian male skin base with organic vascular mottling & micro-variation (never uniform clay!)
    lin = lin * np.array([0.84, 0.78, 0.72], dtype=np.float32)
    # Subtle warm/cool vascular mottling (±5% reddish/ochre micro-variation across dorsum & knuckles)
    mottle_rgb = np.stack(
        [
            1.0 + mottle_2k * 0.055 + grain_2k * 0.028,
            1.0 + mottle_2k * 0.022 + grain_2k * 0.024,
            1.0 - mottle_2k * 0.018 + grain_2k * 0.020,
        ],
        axis=-1,
    )
    lin = lin * mottle_rgb

    # Multiply warm-shifted cavity AO (crevices naturally shift slightly warmer/redder due to skin subsurface scatter!)
    ao_rgb = np.stack(
        [
            0.40 + 0.60 * ao_2k,
            0.30 + 0.70 * ao_2k,
            0.25 + 0.75 * ao_2k,
        ],
        axis=-1,
    )
    lin = lin * ao_rgb

    # Subtle natural keratin fingernail lift & warm-pink nailbed distinction
    nail_tint = lin * np.array([1.14, 1.08, 1.06], dtype=np.float32) + np.array([0.04, 0.03, 0.025], dtype=np.float32)
    lin = lin * (1.0 - nail_2k[:, :, None] * 0.65) + nail_tint * (nail_2k[:, :, None] * 0.65)

    out_rgba = np.concatenate([linear_to_srgb(lin), np.ones_like(arr[:, :, 3:4])], axis=-1)
    diff_img = np_to_packed_img("chenmo_skin_diff_2k.png", out_rgba, colorspace="sRGB")

    # Build 1K glTF ORM map for skin: R=AO, G=Roughness (0.62..0.74 skin, 0.36 fingernails), B=Metallic(0)
    rough_1k = np.clip(0.68 - mottle_1k * 0.045 + grain_1k * 0.025 + (1.0 - ao_shaped) * 0.08, 0.56, 0.78)
    rough_1k = rough_1k * (1.0 - nail_mask_1k) + 0.36 * nail_mask_1k
    orm_1k = np.stack(
        [
            np.clip(ao_shaped, 0.0, 1.0),
            rough_1k,
            np.zeros_like(rough_1k),
            np.ones_like(rough_1k),
        ],
        axis=-1,
    )
    orm_img = np_to_packed_img("chenmo_skin_orm_1k.png", orm_1k, colorspace="Non-Color")

    mat = bpy.data.materials.new("Mat_ChenMo_Hi_Skin")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.24
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.0

    tex_d = nt.nodes.new("ShaderNodeTexImage")
    tex_d.image = diff_img
    tex_orm = nt.nodes.new("ShaderNodeTexImage")
    tex_orm.image = orm_img
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    tex_n = nt.nodes.new("ShaderNodeTexImage")
    tex_n.image = nor_img
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.inputs["Strength"].default_value = 0.58

    nt.links.new(tex_d.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex_orm.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def build_clean_sleeve_material(sleeves_obj: bpy.types.Object, hands_obj: bpy.types.Object) -> bpy.types.Material:
    """
    Bake authentic 1999 dark-navy power-bureau cotton work-jacket sleeves:
      - Higher-contrast cloth AO + Cycles-baked sleeve fold/cuff-interior AO so tailored creases visibly read
      - Lifted legible dark-navy weave (`[0.068, 0.102, 0.154]`) + crisp 2K boosted cloth normal (`Strength = 1.25`)
    """
    src_diff = bpy.data.images.get("male_casualsuit05_diffuse.png")
    src_ao = bpy.data.images.get("male_casualsuit05_ao.png")
    src_nor = bpy.data.images.get("male_casualsuit05_normal.png")
    assert src_diff is not None and src_nor is not None, "Missing male_casualsuit05 textures!"

    # Bake real Cycles AO onto the tailored sleeves (darkens inner cuff rim & deep elbow folds naturally!)
    geo_ao_1k = bake_mesh_ao_map(sleeves_obj, [hands_obj], "_BakeSleeveAO", size=1024, samples=16, distance=0.12)
    geo_ao_2k = upsample_2x(np.clip(np.power(np.clip(geo_ao_1k, 0.14, 1.0), 1.15), 0.36, 1.0))

    d_arr = img_to_np(src_diff)
    lin_d = srgb_to_linear(d_arr[:, :, :3])
    if src_ao is not None:
        ao_arr = img_to_np(src_ao)
        lin_ao = srgb_to_linear(ao_arr[:, :, :3])
        # Crisp fabric fold & cuff seam contrast
        lin_ao = np.clip(np.power(np.clip(lin_ao, 0.08, 1.0), 1.40), 0.24, 1.0)
        lin_d = lin_d * (0.22 + 0.78 * lin_ao)

    # Extract weave micro-contrast from source cloth luminance
    luma = 0.299 * lin_d[:, :, 0:1] + 0.587 * lin_d[:, :, 1:2] + 0.114 * lin_d[:, :, 2:3]
    mean_l = float(np.mean(luma))
    weave_contrast = np.clip(mean_l + (luma - mean_l) * 1.75, 0.10, 1.40)
    desat = weave_contrast * 0.85 + lin_d * 0.15

    # Authentic 1999 power-bureau dark-navy cotton twill (rich navy blue + legible weave & creases!)
    navy_tint = np.array([0.078, 0.118, 0.185], dtype=np.float32)
    tinted = np.clip((desat * 1.65 * navy_tint + navy_tint * 0.20) * (0.35 + 0.65 * geo_ao_2k[:, :, None]), 0.0, 1.0)
    out_rgba = np.concatenate([linear_to_srgb(tinted), np.ones_like(d_arr[:, :, 3:4])], axis=-1)
    diff_img = np_to_packed_img("chenmo_sleeve_diff_2k.png", out_rgba, colorspace="sRGB")
    nor_img = downsample_normal_2x(src_nor, "chenmo_sleeve_nor_2k.png")

    mat = bpy.data.materials.new("Mat_ChenMo_Hi_Sleeve")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.88
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.20
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.0

    tex_d = nt.nodes.new("ShaderNodeTexImage")
    tex_d.image = diff_img
    tex_n = nt.nodes.new("ShaderNodeTexImage")
    tex_n.image = nor_img
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.inputs["Strength"].default_value = 1.25

    nt.links.new(tex_d.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


# -----------------------------------------------------------------------------
# 2. Mesh Cleanup, Tailored Cuff Tapering, Subsurf Level 1 & Bone Pruning
# -----------------------------------------------------------------------------
def clear_shape_keys_keep_current(obj: bpy.types.Object) -> None:
    """Bake active shape-key mix into base mesh geometry and remove all shape keys so modifiers apply cleanly."""
    if not obj.data.shape_keys or not obj.data.shape_keys.key_blocks:
        return
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.shape_key_add(from_mix=True)
    kbs = obj.data.shape_keys.key_blocks
    while len(kbs) > 1:
        obj.active_shape_key_index = 0
        bpy.ops.object.shape_key_remove(all=False)
    obj.active_shape_key_index = 0
    bpy.ops.object.shape_key_remove(all=False)
    obj.select_set(False)


def clean_hands_mesh(hands: bpy.types.Object) -> None:
    """Remove MPFB2 HelperGeometry & JointCubes internal proxy islands, plus deep shoulder-seam interior skin."""
    bm = bmesh.new()
    bm.from_mesh(hands.data)
    bm.verts.ensure_lookup_table()
    dvert_layer = bm.verts.layers.deform.active

    helper_idxs = {
        hands.vertex_groups[n].index
        for n in ("HelperGeometry", "JointCubes", "helper-tights")
        if n in hands.vertex_groups
    }
    upper_hidden_idxs = {
        hands.vertex_groups[n].index
        for n in ("spine01", "spine02", "clavicle.L", "clavicle.R", "shoulder01.L", "shoulder01.R")
        if n in hands.vertex_groups
    }

    to_del = []
    for v in bm.verts:
        dv = v[dvert_layer]
        if any(gi in dv and dv[gi] > 0.001 for gi in helper_idxs):
            to_del.append(v)
            continue
        upper_w = sum(dv[gi] for gi in upper_hidden_idxs if gi in dv)
        if upper_w > 0.85:
            to_del.append(v)

    bmesh.ops.delete(bm, geom=to_del, context="VERTS")
    bm.to_mesh(hands.data)
    bm.free()
    hands.data.update()

    for p in hands.data.polygons:
        p.use_smooth = True


def tailor_sleeve_cuffs(arm: bpy.types.Object, sleeves: bpy.types.Object, hands: bpy.types.Object) -> None:
    """
    Tailor the loose MPFB2 `male_casualsuit05` suit sleeves into realistic 1999 cotton power-bureau
    work-jacket cuffs BEFORE subdivision/solidify:
      1. Strip erroneous MPFB2 thumb (`finger1-1`) & metacarpal (`metacarpal1..4`) weights from the
         sleeve cuff hem and fold them cleanly onto `lowerarm02` (85%) + `wrist` (15%) so bending the
         wrist/thumb NEVER drags the cuff lip upward into a puffy hood!
      2. Smoothly taper radial cuff flare around `lowerarm01 -> lowerarm02 -> wrist` so the sleeve hugs
         the forearm & wrist snugly (~5-6mm clearance above skin all 360°, eliminating any cliff!).
    """
    # Step 1: Fix MPFB2 sleeve skinning so cuff follows the forearm cleanly, never dragged by thumb/metacarpals!
    for side in ("L", "R"):
        dst_l2 = sleeves.vertex_groups.get(f"lowerarm02.{side}") or sleeves.vertex_groups.new(name=f"lowerarm02.{side}")
        dst_wr = sleeves.vertex_groups.get(f"wrist.{side}") or sleeves.vertex_groups.new(name=f"wrist.{side}")
        bad_names = [f"finger1-1.{side}", f"metacarpal1.{side}", f"metacarpal2.{side}", f"metacarpal3.{side}", f"metacarpal4.{side}"]
        for bn in bad_names:
            src_vg = sleeves.vertex_groups.get(bn)
            if not src_vg:
                continue
            for v in sleeves.data.vertices:
                w = 0.0
                for g in v.groups:
                    if g.group == src_vg.index:
                        w = g.weight
                        break
                if w > 0.0001:
                    dst_l2.add([v.index], w * 0.85, "ADD")
                    dst_wr.add([v.index], w * 0.15, "ADD")
            sleeves.vertex_groups.remove(src_vg)
        # Also soften heavy wrist.L/R weight on cuff rim into 75% lowerarm02 + 25% wrist for smooth crease-free bend
        wr_vg = sleeves.vertex_groups.get(f"wrist.{side}")
        if wr_vg:
            for v in sleeves.data.vertices:
                w = 0.0
                for g in v.groups:
                    if g.group == wr_vg.index:
                        w = g.weight
                        break
                if w > 0.25:
                    excess = w - 0.25
                    wr_vg.add([v.index], 0.25, "REPLACE")
                    dst_l2.add([v.index], excess, "ADD")

    hands_pts = [v.co.copy() for v in hands.data.vertices]

    for side in ("L", "R"):
        b_l1 = arm.data.bones[f"lowerarm01.{side}"]
        b_w = arm.data.bones[f"wrist.{side}"]
        p0 = b_l1.head_local.copy()
        p1 = b_w.head_local.copy()
        axis = p1 - p0
        seg_len = axis.length
        if seg_len < 1e-4:
            continue
        axis_dir = axis / seg_len

        # Estimate true forearm/wrist SKIN CENTROID & radius per axial slice (strictly excluding palm/thumb t>0.86!)
        n_bins = 12
        skin_sum = [Vector((0.0, 0.0, 0.0)) for _ in range(n_bins)]
        skin_cnt = [0] * n_bins
        bin_pts: List[List[Vector]] = [[] for _ in range(n_bins)]
        for pt in hands_pts:
            if (side == "L" and pt.x < 0.05) or (side == "R" and pt.x > -0.05):
                continue
            rel = pt - p0
            t = rel.dot(axis_dir) / seg_len
            if -0.05 <= t <= 0.88:
                radial_b = rel - axis_dir * (t * seg_len)
                if radial_b.length < 0.060:
                    bi = max(0, min(n_bins - 1, int(max(0.0, t) * (n_bins - 1))))
                    skin_sum[bi] += pt
                    skin_cnt[bi] += 1
                    bin_pts[bi].append(pt)

        # Compute smooth centroid offset from bone axis & true max radius around that centroid
        skin_center_off = [Vector((0.0, 0.0, 0.0)) for _ in range(n_bins)]
        skin_r = [0.030] * n_bins
        for bi in range(n_bins):
            tf = bi / float(n_bins - 1)
            proj_b = p0 + axis_dir * (tf * seg_len)
            if skin_cnt[bi] > 0:
                c = skin_sum[bi] / float(skin_cnt[bi])
                # Radial-only offset from bone axis
                off = c - proj_b
                off -= axis_dir * off.dot(axis_dir)
                skin_center_off[bi] = off
                rad_max = 0.0
                for pt in bin_pts[bi]:
                    d = pt - (proj_b + off)
                    d -= axis_dir * d.dot(axis_dir)
                    rad_max = max(rad_max, d.length)
                # Use true measured forearm skin radius (never tighter than flesh -> ZERO skin poke-through!)
                skin_r[bi] = max(rad_max, 0.029)
            else:
                anat_cap = 0.044 * (1.0 - tf) + 0.030 * tf
                skin_r[bi] = anat_cap
                if bi > 0:
                    skin_center_off[bi] = skin_center_off[bi - 1]

        # Tailor sleeve around TRUE skin centroid & square off the diagonal suit-blazer cuff peak into a flat 1999 cotton cuff!
        for v in sleeves.data.vertices:
            if (side == "L" and v.co.x < 0.05) or (side == "R" and v.co.x > -0.05):
                continue
            rel = v.co - p0
            t = rel.dot(axis_dir) / seg_len
            if t < 0.05 or t > 1.35:
                continue

            # Flatten any protruding diagonal blazer cuff peak into a clean perpendicular cotton cuff ring right at wristwatch line!
            t_target_cap = 1.01 if side == "L" else 0.98
            if t > t_target_cap - 0.06:
                t_clamped = (t_target_cap - 0.06) + min(0.06, (t - (t_target_cap - 0.06)) * 0.35)
                if t > t_target_cap:
                    t_clamped = t_target_cap + (t - t_target_cap) * 0.08
                t = t_clamped

            bi = max(0, min(n_bins - 1, int(max(0.0, min(1.0, t)) * (n_bins - 1))))
            true_center = p0 + axis_dir * (t * seg_len) + skin_center_off[bi]
            radial = v.co - (p0 + axis_dir * (rel.dot(axis_dir)) + skin_center_off[bi])
            radial -= axis_dir * radial.dot(axis_dir)
            r = radial.length
            if r < 1e-4:
                continue

            base_skin_r = skin_r[bi]
            u = max(0.0, min(1.0, (t - 0.12) / 0.76))
            smooth_u = u * u * (3.0 - 2.0 * u)
            # Tailored cotton clearance: +13.5mm mid-forearm tapering cleanly to snug +7.8mm buttoned cuff (ZERO skin poke!)
            target_r = base_skin_r + (0.0135 * (1.0 - smooth_u) + 0.0078 * smooth_u)
            if r > target_r:
                # Eliminate 95% of loose balloon flare & top hood bulge around true skin centroid!
                new_r = target_r + (r - target_r) * (0.14 - 0.09 * smooth_u)
            else:
                new_r = max(r, base_skin_r + 0.0068)

            v.co = true_center + (radial / r) * new_r

            # Extend tailored cuff hem gently so BOTH left & right dark-navy cuffs enter cleanly into the FPS frame!
            if t > 0.46:
                ext_u = max(0.0, min(1.0, (t - 0.46) / 0.48))
                ext_amt = 0.036 if side == "L" else 0.018
                v.co += axis_dir * (ext_amt * ext_u * ext_u)

    sleeves.data.update()


def apply_subsurf_and_solidify(hands: bpy.types.Object, sleeves: bpy.types.Object) -> None:
    """Apply Subsurf Level 1 on hands + Subsurf Level 1 & sleek Solidify cuff thickness on sleeves."""
    clear_shape_keys_keep_current(hands)
    clear_shape_keys_keep_current(sleeves)

    bpy.ops.object.select_all(action="DESELECT")

    # Hands: Subsurf Level 1 (smooth knuckles, fingernails, palm tendons at ~16.7K quads)
    bpy.context.view_layer.objects.active = hands
    hands.select_set(True)
    for mod in list(hands.modifiers):
        if mod.type == "SUBSURF":
            mod.levels = 1
            mod.render_levels = 1
            bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
            bpy.ops.object.modifier_apply(modifier=mod.name)
    hands.select_set(False)

    # Sleeves: Subsurf Level 1 + refined thin cotton cuff thickness (3.2mm instead of bulky thick suit cuff)
    bpy.context.view_layer.objects.active = sleeves
    sleeves.select_set(True)
    for mod in list(sleeves.modifiers):
        if mod.type == "SUBSURF":
            mod.levels = 1
            mod.render_levels = 1
            bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
            bpy.ops.object.modifier_apply(modifier=mod.name)
    for mod in list(sleeves.modifiers):
        if mod.type == "SOLIDIFY":
            mod.thickness = 0.0032
            bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
            bpy.ops.object.modifier_apply(modifier=mod.name)
    for p in sleeves.data.polygons:
        p.use_smooth = True
    sleeves.select_set(False)


def transfer_deleted_bone_weights(mesh_obj: bpy.types.Object) -> None:
    """Before pruning non-arm bones, fold any stray shoulder-seam weights cleanly into root or clavicle.L/R."""
    remap = {
        "spine01": "root",
        "spine02": "root",
        "spine03": "root",
        "neck01": "root",
        "neck02": "root",
        "breast.L": "clavicle.L",
        "breast.R": "clavicle.R",
    }
    for src_name, dst_name in remap.items():
        src_vg = mesh_obj.vertex_groups.get(src_name)
        if not src_vg:
            continue
        dst_vg = mesh_obj.vertex_groups.get(dst_name) or mesh_obj.vertex_groups.new(name=dst_name)
        for v in mesh_obj.data.vertices:
            w = 0.0
            for g in v.groups:
                if g.group == src_vg.index:
                    w = g.weight
                    break
            if w > 0.0001:
                dst_vg.add([v.index], w, "ADD")
        mesh_obj.vertex_groups.remove(src_vg)

    # Remove non-deforming helper vertex groups so glTF skinning stays clean
    for vg in list(mesh_obj.vertex_groups):
        if vg.name not in KEEP_BONES:
            mesh_obj.vertex_groups.remove(vg)


def prune_armature_bones(arm: bpy.types.Object, meshes: List[bpy.types.Object]) -> None:
    """Keep ONLY root + arm/wrist/metacarpal/finger bones (53 bones), removing all leg/spine/head/face bones."""
    for m in meshes:
        transfer_deleted_bone_weights(m)

    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm.data.edit_bones

    root_eb = eb["root"]
    root_eb.head = Vector((0.0, 0.0, 0.0))
    root_eb.tail = Vector((0.0, 0.14, 0.0))
    root_eb.roll = 0.0

    for side in ("L", "R"):
        cl = eb.get(f"clavicle.{side}")
        if cl:
            cl.use_connect = False
            cl.parent = root_eb

    for b in list(eb):
        if b.name not in KEEP_BONES:
            eb.remove(b)

    bpy.ops.object.mode_set(mode="OBJECT")
    arm.select_set(False)


def transform_rig_into_camera_space(
    arm: bpy.types.Object, meshes: List[bpy.types.Object], offset_xyz: Tuple[float, float, float]
) -> None:
    """Rotate MPFB2 rig 180° around Z (so Chen Mo faces +Y = Godot -Z) and bake offset cleanly into Edit/Mesh space
    while preserving 100% exact per-bone local X/Y/Z axes & bone rolls (avoiding Blender EditBone.transform roll flips!)."""
    rot_m = Matrix.Rotation(math.pi, 4, "Z")
    rot_3 = rot_m.to_3x3()
    trans_m = Matrix.Translation(Vector(offset_xyz))
    xf = trans_m @ rot_m

    for m in meshes:
        m.data.transform(xf)
        m.data.update()
        m.matrix_world = Matrix.Identity(4)

    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    saved = {}
    for b in arm.data.edit_bones:
        saved[b.name] = (b.head.copy(), b.tail.copy(), b.z_axis.copy())
    for b in arm.data.edit_bones:
        h, t, z = saved[b.name]
        b.head = xf @ h
        b.tail = xf @ t
        b.align_roll((rot_3 @ z).normalized())
    bpy.ops.object.mode_set(mode="OBJECT")
    arm.matrix_world = Matrix.Identity(4)
    arm.select_set(False)


# -----------------------------------------------------------------------------
# 3. Prop Extraction & Cleaning (Poly Haven Flashlight + Existing Clipboard)
# -----------------------------------------------------------------------------
def import_vintage_flashlight() -> Tuple[bpy.types.Object, bpy.types.Object]:
    """Import Poly Haven 2K CC0 vintage_flashlight, preserve full 2K PBR maps, scale 0.70x, orient lens +Y."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(FLASHLIGHT_GLTF))
    added = [o for o in bpy.data.objects if o not in before]
    fl_mesh = next((o for o in added if o.type == "MESH"), None)
    assert fl_mesh is not None, "Failed to import vintage_flashlight mesh!"

    for o in added:
        if o != fl_mesh:
            bpy.data.objects.remove(o, do_unlink=True)
    fl_mesh.parent = None
    fl_mesh.name = "flashlight_right"

    for mat in fl_mesh.data.materials:
        if not mat or not mat.use_nodes:
            continue
        nt = mat.node_tree
        for n in nt.nodes:
            if n.type == "TEX_IMAGE" and n.image and not n.image.packed_file:
                n.image.pack()
        if "glass" in mat.name.lower():
            mat.name = "Mat_VintageFlashlight_Glass"
            bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf:
                if "Emission Color" in bsdf.inputs:
                    bsdf.inputs["Emission Color"].default_value = (1.0, 0.87, 0.64, 1.0)
                if "Emission Strength" in bsdf.inputs:
                    bsdf.inputs["Emission Strength"].default_value = 0.48
        else:
            mat.name = "Mat_VintageFlashlight_Body"

    # Sleek realistic compact industrial searchlight scale (0.70 -> 21.4cm length, 2.8cm handle clearance!)
    fl_scale = 0.70
    rot_z = Matrix.Rotation(math.pi, 4, "Z")
    # Center origin at midpoint of black top carry handle bar (after 180Z: open gap y=[-0.108,+0.038], mid=-0.035, z=0.105)
    shift = Matrix.Translation(Vector((0.0, 0.035, -0.105)))
    scl = Matrix.Scale(fl_scale, 4)
    bake_m = scl @ shift @ rot_z
    fl_mesh.data.transform(bake_m)
    fl_mesh.data.update()
    fl_mesh.matrix_world = Matrix.Identity(4)

    lens_local = bake_m @ Vector((0.0, -0.1524, 0.1065))
    anchor = bpy.data.objects.new("flashlight_lens_anchor", None)
    bpy.context.scene.collection.objects.link(anchor)
    anchor.empty_display_type = "PLAIN_AXES"
    anchor.empty_display_size = 0.03
    anchor.parent = fl_mesh
    anchor.location = lens_local
    return fl_mesh, anchor


def extract_existing_clipboard() -> bpy.types.Object:
    """Extract ONLY clipboard_left + its readable '夜间抄表与巡楼守则' texture, scaled 0.84x for sleek bottom-left framing."""
    before_objs = set(bpy.data.objects)
    before_acts = set(bpy.data.actions)
    bpy.ops.import_scene.gltf(filepath=str(EXISTING_FP_GLB))
    added_objs = [o for o in bpy.data.objects if o not in before_objs]
    added_acts = [a for a in bpy.data.actions if a not in before_acts]

    cb = next((o for o in added_objs if o.name.startswith("clipboard_left")), None)
    assert cb is not None, "Could not find clipboard_left in existing char_chenmo_fp_arms.glb!"

    cb_world = cb.matrix_world.copy()
    cb.parent = None
    cb.matrix_world = cb_world
    cb.name = "clipboard_left"

    for o in added_objs:
        if o != cb:
            bpy.data.objects.remove(o, do_unlink=True)
    for a in added_acts:
        bpy.data.actions.remove(a, do_unlink=True)

    # Bake original 0.68 scale * 0.84 trim factor -> crisp compact clipboard (~12.3cm x 18.0cm)
    loc, rot, scl = cb.matrix_world.decompose()
    trim = 0.84
    scl_m = Matrix.Diagonal((scl.x * trim, scl.y * trim, scl.z * trim, 1.0))
    cb.data.transform(scl_m)
    cb.data.update()
    cb.matrix_world = Matrix.Translation(loc) @ rot.to_matrix().to_4x4()

    for mat in cb.data.materials:
        if not mat or not mat.use_nodes:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        for n in nt.nodes:
            if n.type == "TEX_IMAGE" and n.image:
                n.image.name = "chenmo_clipboard_atlas.png"
                if not n.image.packed_file:
                    n.image.pack()
        if "metal" in mat.name.lower():
            mat.name = "Mat_ChenMo_Clipboard_Clip"
            if bsdf:
                bsdf.inputs["Metallic"].default_value = 0.80
                bsdf.inputs["Roughness"].default_value = 0.38
        else:
            mat.name = "Mat_ChenMo_Clipboard_Board"
            if bsdf:
                bsdf.inputs["Metallic"].default_value = 0.0
                bsdf.inputs["Roughness"].default_value = 0.88
                if "Specular IOR Level" in bsdf.inputs:
                    bsdf.inputs["Specular IOR Level"].default_value = 0.16
    return cb


# -----------------------------------------------------------------------------
# 4. Pose Helpers (IK + Natural Finger Curls)
# -----------------------------------------------------------------------------
def pb_rot(arm: bpy.types.Object, bone_name: str, deg_xyz: Tuple[float, float, float]) -> None:
    pb = arm.pose.bones.get(bone_name)
    if pb:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = tuple(math.radians(a) for a in deg_xyz)


def curl_fingers(
    arm: bpy.types.Object,
    side: str,
    curls: Dict[int, Tuple[float, float, float]],
    thumb_extra: Tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    for fnum, (c1, c2, c3) in curls.items():
        if fnum == 1:
            pb_rot(arm, f"finger1-1.{side}", (c1 + thumb_extra[0], thumb_extra[1], thumb_extra[2]))
            pb_rot(arm, f"finger1-2.{side}", (c2, 0.0, 0.0))
            pb_rot(arm, f"finger1-3.{side}", (c3, 0.0, 0.0))
        else:
            pb_rot(arm, f"finger{fnum}-1.{side}", (c1, 0.0, 0.0))
            pb_rot(arm, f"finger{fnum}-2.{side}", (c2, 0.0, 0.0))
            pb_rot(arm, f"finger{fnum}-3.{side}", (c3, 0.0, 0.0))


def attach_wrist_ik(
    arm: bpy.types.Object,
    side: str,
    target_world: Vector,
    chain_count: int = 4,
    wrist_deg: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    stretch: float = 0.10,
) -> bpy.types.Object:
    tgt = bpy.data.objects.new(f"IK_Wrist_{side}", None)
    bpy.context.scene.collection.objects.link(tgt)
    tgt.location = target_world

    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="POSE")
    pb_low = arm.pose.bones.get(f"lowerarm02.{side}")
    if pb_low:
        con = pb_low.constraints.new("IK")
        con.target = tgt
        con.chain_count = chain_count
        con.use_stretch = stretch > 0.0
        for bn in (f"upperarm01.{side}", f"upperarm02.{side}", f"lowerarm01.{side}", f"lowerarm02.{side}"):
            b = arm.pose.bones.get(bn)
            if b:
                b.ik_stretch = stretch
    bpy.ops.object.mode_set(mode="OBJECT")
    arm.select_set(False)

    pb_rot(arm, f"wrist.{side}", wrist_deg)
    return tgt


def pose_hero_first_person(
    arm: bpy.types.Object,
    flashlight: bpy.types.Object,
    clipboard: bpy.types.Object,
) -> List[bpy.types.Object]:
    """
    Round-2 Ergonomic 3A First-Person Posing:
      - LEFT: tucked cleanly into bottom-left corner (clipboard top `y≈71%–75%`, `x≈16%–35%`),
        naturally flexed left thumb pad hugging brown wooden rim (NO stiff straight paddle!),
        all 4 fingers cleanly behind wood, tailored left navy cuff cleanly visible in frame!
      - RIGHT: sleeker 0.70x lantern tucked slightly lower-right (`z≈-0.195`), 3/4 inward hand roll
        showcasing sculpted knuckles & 4 clearly separated curled fingers around black bar inside open gap,
        curled right thumb resting squarely ON TOP of the handle bar cleanly BEHIND front bracket!
    """
    for pb in arm.pose.bones:
        pb.rotation_mode = "XYZ"

    temp_empties: List[bpy.types.Object] = []

    # Pre-bias upper arms down-forward so elbows stay far below camera frustum
    pb_rot(arm, "clavicle.R", (5.0, 0.0, -7.0))
    pb_rot(arm, "clavicle.L", (5.0, 0.0, 7.0))
    pb_rot(arm, "upperarm01.R", (20.0, 12.0, -14.0))
    pb_rot(arm, "upperarm01.L", (20.0, -12.0, 14.0))

    # -------------------------------------------------------------------------
    # RIGHT HAND: Lower-Right Tucked 3/4 Lantern Carry Grip
    # -------------------------------------------------------------------------
    # Drop wrist ~5cm lower & tuck right; roll slightly more inward for dramatic 3/4 knuckle & curled-finger silhouette!
    ik_r = attach_wrist_ik(
        arm,
        "R",
        target_world=Vector((0.262, 0.292, -0.208)),
        wrist_deg=(15.0, 4.0, 8.0),
        stretch=0.12,
    )
    temp_empties.append(ik_r)

    pb_rot(arm, "metacarpal1.R", (2.0, 0.0, 0.0))
    pb_rot(arm, "metacarpal2.R", (4.0, 0.0, 0.0))
    pb_rot(arm, "metacarpal3.R", (6.0, 0.0, 0.0))
    pb_rot(arm, "metacarpal4.R", (8.0, 0.0, 0.0))

    # Curl 4 fingers snugly around the slim 0.70x handle bar (1.5cm x 1.0cm), high enough to clear red box (z=-0.031)!
    # Curl thumb pad cleanly DOWN onto TOP of handle bar, squarely BEHIND front vertical bracket (ZERO poke!)
    curl_fingers(
        arm,
        "R",
        {
            1: (20.0, 38.0, 34.0),   # Flexed natural thumb pad resting ON TOP of bar cleanly behind front bracket!
            2: (76.0, 90.0, 62.0),   # Index wrapped tightly around handle bar
            3: (80.0, 92.0, 64.0),   # Middle wrapped tightly around handle bar
            4: (82.0, 92.0, 64.0),   # Ring wrapped tightly around handle bar
            5: (84.0, 90.0, 64.0),   # Pinky wrapped tightly around handle bar
        },
        thumb_extra=(12.0, -28.0, 22.0),
    )

    # -------------------------------------------------------------------------
    # LEFT HAND: Sleek Bottom-Left Clipboard Cradle w/ Tailored Cuff in Frame
    # -------------------------------------------------------------------------
    # Position wrist cleanly at (-0.348, 0.300, -0.285) so clipboard sits strictly at x=21%..36%, y_top=73%..75%
    # AND the snug tailored dark-navy left cuff enters visibly in the bottom-left frame!
    ik_l = attach_wrist_ik(
        arm,
        "L",
        target_world=Vector((-0.342, 0.302, -0.278)),
        wrist_deg=(14.0, -26.0, 8.0),
        stretch=0.14,
    )
    temp_empties.append(ik_l)

    # Natural curved human thumb pressing with flexed pad onto front-left brown wooden rim (NO stiff straight paddle!)
    # All 4 fingers supporting the wooden back cleanly (ZERO front paper poke-through!)
    curl_fingers(
        arm,
        "L",
        {
            1: (16.0, 36.0, 28.0),   # Flexed thumb pad naturally hugging front-left brown wooden border!
            2: (46.0, 48.0, 26.0),   # Index tucked cleanly BEHIND upper-left wooden back
            3: (38.0, 42.0, 24.0),   # Middle flush BEHIND center-left wooden back
            4: (34.0, 38.0, 22.0),   # Ring flush BEHIND lower-left back
            5: (32.0, 36.0, 20.0),   # Pinky flush BEHIND lower-left back
        },
        thumb_extra=(-12.0, 24.0, -14.0),
    )

    bpy.context.view_layer.update()

    # -------------------------------------------------------------------------
    # MATHEMATICALLY SNAP 0.70x `vintage_flashlight` HANDLE BAR INTO RIGHT FINGER RING!
    # -------------------------------------------------------------------------
    p_palm_r = arm.matrix_world @ arm.pose.bones["metacarpal3.R"].tail
    p_idx_knuck = arm.matrix_world @ arm.pose.bones["finger2-1.R"].head
    p_pnk_mid = arm.matrix_world @ arm.pose.bones["finger5-2.R"].head
    p_idx_mid = arm.matrix_world @ arm.pose.bones["finger2-2.R"].head
    p_mid_mid = arm.matrix_world @ arm.pose.bones["finger3-2.R"].head

    grip_center = p_palm_r * 0.42 + p_mid_mid * 0.34 + p_idx_mid * 0.14 + p_pnk_mid * 0.10
    raw_axis = (p_idx_knuck - p_pnk_mid).normalized()
    # Aim lantern straight ahead along +Y with gentle -4 deg convergence
    fwd_axis = (raw_axis * 0.16 + Vector((-0.07, 0.997, 0.015)).normalized() * 0.84).normalized()
    # 20-deg ergonomic inward carry roll shows 3/4 knuckles + keeps red box/rear knob sleek!
    up_hint = Vector((-0.34, 0.0, 0.940)).normalized()
    right_axis = fwd_axis.cross(up_hint).normalized()
    true_up = right_axis.cross(fwd_axis).normalized()
    fl_rot = Matrix((right_axis, fwd_axis, true_up)).transposed()

    # Center all 4 fingers cleanly between front & rear brackets (y=[-0.051,+0.051]), keeping thumb
    # pad squarely on top of bar/switch & >=3cm behind the front vertical bracket!
    flashlight.location = grip_center + fwd_axis * 0.002 - true_up * 0.004 + right_axis * 0.002
    flashlight.rotation_euler = fl_rot.to_euler("XYZ")

    # -------------------------------------------------------------------------
    # MATHEMATICALLY SNAP 0.84x `clipboard_left` LEFT RIM INTO LEFT THUMB-FINGER CRADLE!
    # -------------------------------------------------------------------------
    clipboard.rotation_euler = Euler((math.radians(-21.0), math.radians(9.0), math.radians(23.0)), "XYZ")
    clipboard.location = Vector((0.0, 0.0, 0.0))
    bpy.context.view_layer.update()

    p_l_thumb = arm.matrix_world @ arm.pose.bones["finger1-2.L"].tail
    p_l_idx = arm.matrix_world @ arm.pose.bones["finger2-2.L"].head
    p_l_mid = arm.matrix_world @ arm.pose.bones["finger3-2.L"].head

    pinch_world = p_l_thumb * 0.44 + p_l_idx * 0.30 + p_l_mid * 0.26
    cb_local_grip = Vector((-0.064, +0.013, -0.022))
    cb_world_now = clipboard.matrix_world @ cb_local_grip
    clipboard.location += (pinch_world - cb_world_now)

    bpy.context.view_layer.update()

    # Exact sub-millimeter grip diagnostics
    fl_inv = flashlight.matrix_world.inverted()
    print("=== RIGHT HAND vs 0.70x FLASHLIGHT LOCAL (bar: x=±0.008, y=[-0.051,+0.051], z=[-0.005,+0.005]; red box top z=-0.0315) ===")
    for bn in ("wrist.R", "metacarpal2.R", "finger1-2.R", "finger1-3.R", "finger2-1.R", "finger2-2.R", "finger2-3.R", "finger3-2.R", "finger3-3.R", "finger5-2.R", "finger5-3.R"):
        pb = arm.pose.bones[bn]
        ht = fl_inv @ (arm.matrix_world @ pb.tail)
        print(f"  {bn:13s} tail in FL local: ({ht.x:+.4f}, {ht.y:+.4f}, {ht.z:+.4f})")

    cb_inv = clipboard.matrix_world.inverted()
    print("=== LEFT HAND vs 0.84x CLIPBOARD LOCAL (board: x=±0.062, y=[-0.010,+0.002], z=[-0.087,+0.092]; front=-Y, back=+Y) ===")
    for bn in ("wrist.L", "metacarpal2.L", "finger1-2.L", "finger1-3.L", "finger2-2.L", "finger2-3.L", "finger3-2.L", "finger3-3.L", "finger5-3.L"):
        pb = arm.pose.bones[bn]
        ht = cb_inv @ (arm.matrix_world @ pb.tail)
        print(f"  {bn:13s} tail in CB local: ({ht.x:+.4f}, {ht.y:+.4f}, {ht.z:+.4f})")

    return temp_empties


# -----------------------------------------------------------------------------
# 5. Lock Hero Pose as Clean Rest Pose & Parent Props to Wrist Bones
# -----------------------------------------------------------------------------
def bake_hero_pose_as_rest(
    arm: bpy.types.Object,
    meshes: List[bpy.types.Object],
    flashlight: bpy.types.Object,
    clipboard: bpy.types.Object,
    temp_empties: List[bpy.types.Object],
) -> None:
    """Convert IK pose cleanly to FK, apply hero holding pose as Armature Rest Pose, and bone-parent props."""
    bpy.context.view_layer.update()
    visual_mats = {pb.name: pb.matrix.copy() for pb in arm.pose.bones}

    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="POSE")
    for pb in arm.pose.bones:
        for con in list(pb.constraints):
            pb.constraints.remove(con)
    for pb in arm.pose.bones:
        pb.matrix = visual_mats[pb.name]
        bpy.context.view_layer.update()
    bpy.ops.object.mode_set(mode="OBJECT")
    arm.select_set(False)

    for o in temp_empties:
        if o and o.name in bpy.data.objects:
            bpy.data.objects.remove(o, do_unlink=True)

    for m in meshes:
        bpy.ops.object.select_all(action="DESELECT")
        bpy.context.view_layer.objects.active = m
        m.select_set(True)
        for mod in list(m.modifiers):
            if mod.type == "ARMATURE":
                bpy.ops.object.modifier_apply(modifier=mod.name)
        m.select_set(False)

    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    arm.select_set(False)

    for m in meshes:
        mod = m.modifiers.new(name="Armature", type="ARMATURE")
        mod.object = arm
        m.parent = arm

    bpy.context.view_layer.update()

    def parent_to_bone(obj: bpy.types.Object, bone_name: str) -> None:
        mw = obj.matrix_world.copy()
        obj.parent = arm
        obj.parent_type = "BONE"
        obj.parent_bone = bone_name
        pb = arm.pose.bones[bone_name]
        parent_m = arm.matrix_world @ pb.matrix @ Matrix.Translation((0.0, pb.length, 0.0))
        obj.matrix_parent_inverse = parent_m.inverted()
        obj.matrix_world = mw

    parent_to_bone(flashlight, "wrist.R")
    parent_to_bone(clipboard, "wrist.L")
    bpy.context.view_layer.update()


# -----------------------------------------------------------------------------
# 6. Bake 7 Clean First-Person Animations (NLA Tracks for Godot AnimationPlayer)
# -----------------------------------------------------------------------------
def _clear_pose(arm: bpy.types.Object) -> None:
    for pb in arm.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def _key_arm_bones(arm: bpy.types.Object, bone_names: List[str], frame: int) -> None:
    for bn in bone_names:
        pb = arm.pose.bones.get(bn)
        if pb:
            pb.keyframe_insert("location", frame=frame)
            pb.keyframe_insert("rotation_euler", frame=frame)


def bake_all_animations(arm: bpy.types.Object) -> None:
    """Create all 7 Godot FP animation clips as NLA tracks: idle, walk, run, knock, sign, pull_breaker, flashlight_on."""
    if not arm.animation_data:
        arm.animation_data_create()

    anim_bones = [
        "root",
        "upperarm01.R",
        "lowerarm01.R",
        "lowerarm02.R",
        "wrist.R",
        "finger1-1.R",
        "finger1-2.R",
        "finger1-3.R",
        "upperarm01.L",
        "lowerarm01.L",
        "lowerarm02.L",
        "wrist.L",
    ]

    def push_clip(name: str, n_frames: int, pose_fn) -> None:
        act = bpy.data.actions.new(name=name)
        arm.animation_data.action = act
        for f in range(0, n_frames + 1):
            u = f / float(n_frames)
            _clear_pose(arm)
            pose_fn(u)
            _key_arm_bones(arm, anim_bones, f)
        for fc in act.fcurves:
            for kp in fc.keyframe_points:
                kp.interpolation = "BEZIER"
                kp.handle_left_type = "AUTO_CLAMPED"
                kp.handle_right_type = "AUTO_CLAMPED"
        track = arm.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, start=0, action=act)
        strip.action_frame_start = 0
        strip.action_frame_end = n_frames
        arm.animation_data.action = None

    def set_r(bn: str, deg: Tuple[float, float, float]) -> None:
        pb = arm.pose.bones.get(bn)
        if pb:
            pb.rotation_euler = tuple(math.radians(a) for a in deg)

    def set_l(bn: str, loc: Tuple[float, float, float]) -> None:
        pb = arm.pose.bones.get(bn)
        if pb:
            pb.location = loc

    def anim_idle(u: float) -> None:
        s = math.sin(u * 2.0 * math.pi)
        c = math.cos(u * 2.0 * math.pi)
        set_l("root", (0.0, 0.0, s * 0.0042))
        set_r("lowerarm01.R", (s * 1.1, 0.0, c * 0.5))
        set_r("wrist.R", (-s * 0.7, c * 0.5, 0.0))
        set_r("lowerarm01.L", (s * 1.2, 0.0, -c * 0.4))
        set_r("wrist.L", (-s * 0.7, -c * 0.4, 0.0))

    def anim_walk(u: float) -> None:
        s1 = math.sin(u * 2.0 * math.pi)
        s2 = math.sin(u * 4.0 * math.pi)
        set_l("root", (s1 * 0.011, 0.0, -abs(s1) * 0.009 + 0.004))
        set_r("upperarm01.R", (s1 * 2.6, 0.0, s2 * 0.9))
        set_r("wrist.R", (-s2 * 1.4, s1 * 1.8, -s1 * 1.2))
        set_r("upperarm01.L", (-s1 * 3.0, 0.0, -s2 * 1.0))
        set_r("wrist.L", (s2 * 1.6, -s1 * 1.5, s1 * 1.6))

    def anim_run(u: float) -> None:
        s1 = math.sin(u * 2.0 * math.pi)
        c1 = math.cos(u * 2.0 * math.pi)
        set_l("root", (s1 * 0.018, -0.012, -abs(s1) * 0.016))
        set_r("upperarm01.R", (s1 * 6.5 - 3.0, 0.0, c1 * 2.5))
        set_r("wrist.R", (-c1 * 3.0, s1 * 3.5, -s1 * 2.5))
        set_r("upperarm01.L", (-s1 * 7.5 - 6.0, 0.0, -c1 * 2.8))
        set_r("wrist.L", (c1 * 3.5 - 5.0, -s1 * 3.0, s1 * 4.0))

    def anim_knock(u: float) -> None:
        tap = math.sin(min(1.0, u * 2.0) * math.pi) * 0.7 + math.sin(max(0.0, (u - 0.45) / 0.55) * math.pi) * 1.0
        set_l("root", (0.0, tap * 0.025, tap * 0.008))
        set_r("upperarm01.L", (tap * 11.0, 0.0, -tap * 4.0))
        set_r("lowerarm01.L", (tap * 9.0, 0.0, 0.0))
        set_r("wrist.L", (-tap * 6.0, 0.0, tap * 5.0))
        set_r("upperarm01.R", (-tap * 2.0, 0.0, 0.0))

    def anim_sign(u: float) -> None:
        e = math.sin(u * math.pi)
        set_l("root", (0.0, e * 0.012, e * 0.014))
        set_r("upperarm01.L", (e * 9.0, e * 6.0, -e * 6.0))
        set_r("lowerarm01.L", (e * 6.0, 0.0, -e * 4.0))
        set_r("wrist.L", (e * 8.0, -e * 6.0, e * 4.0))
        set_r("upperarm01.R", (e * 4.0, -e * 5.0, e * 4.0))
        set_r("wrist.R", (-e * 4.0, e * 6.0, 0.0))

    def anim_pull_breaker(u: float) -> None:
        reach = math.sin(min(1.0, u * 1.6) * math.pi)
        pull = math.sin(max(0.0, (u - 0.30) / 0.70) * math.pi)
        set_l("root", (0.0, reach * 0.022, -pull * 0.028))
        set_r("upperarm01.R", (reach * 10.0 - pull * 14.0, 0.0, -pull * 4.0))
        set_r("lowerarm01.R", (-pull * 10.0, 0.0, 0.0))
        set_r("wrist.R", (-pull * 8.0, 0.0, 0.0))
        set_r("upperarm01.L", (-pull * 6.0, 0.0, 0.0))

    def anim_flashlight_on(u: float) -> None:
        click = math.sin(u * math.pi)
        press = math.sin(min(1.0, u * 1.5) * math.pi)
        set_r("finger1-1.R", (press * 8.0, 0.0, 0.0))
        set_r("finger1-2.R", (press * 14.0, 0.0, 0.0))
        set_r("finger1-3.R", (press * 12.0, 0.0, 0.0))
        set_r("wrist.R", (click * 5.0, -click * 2.5, click * 4.0))
        set_r("lowerarm01.R", (click * 2.5, 0.0, 0.0))

    push_clip("idle", 38, anim_idle)
    push_clip("walk", 22, anim_walk)
    push_clip("run", 14, anim_run)
    push_clip("knock", 11, anim_knock)
    push_clip("sign", 13, anim_sign)
    push_clip("pull_breaker", 12, anim_pull_breaker)
    push_clip("flashlight_on", 9, anim_flashlight_on)

    _clear_pose(arm)
    bpy.context.scene.frame_set(0)
    bpy.context.view_layer.update()


# -----------------------------------------------------------------------------
# 7. Mandatory EEVEE Look-Dev Preview Renders + Exact Screen-Space Framing Audit!
# -----------------------------------------------------------------------------
def compute_screen_bbox(sc: bpy.types.Scene, cam: bpy.types.Object, obj: bpy.types.Object) -> Tuple[float, float, float, float]:
    """Return exact (x_min%, x_max%, y_top%, y_bot%) screen coverage in standard top-down image coords (0%=top, 100%=bottom)."""
    xs, ys = [], []
    mw = obj.matrix_world
    for v in obj.data.vertices:
        co_ndc = world_to_camera_view(sc, cam, mw @ v.co)
        if co_ndc.z > 0.05:
            xs.append(co_ndc.x * 100.0)
            ys.append((1.0 - co_ndc.y) * 100.0)
    if not xs:
        return (0.0, 0.0, 0.0, 0.0)
    return (min(xs), max(xs), min(ys), max(ys))


def render_lookdev_previews(preview_dir: Path, arm: bpy.types.Object, flashlight: bpy.types.Object, clipboard: bpy.types.Object) -> None:
    preview_dir.mkdir(parents=True, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE_NEXT"
    sc.eevee.taa_render_samples = 24
    sc.render.resolution_x = 960
    sc.render.resolution_y = 540
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sc.view_settings.view_transform = "AgX"

    if not sc.world:
        sc.world = bpy.data.worlds.new("PreviewWorld")
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.04, 0.05, 0.06, 1.0)
        bg.inputs[1].default_value = 0.55

    tmp_objs: List[bpy.types.Object] = []

    def add_area(name: str, loc: Tuple[float, float, float], target: Tuple[float, float, float], col: Tuple[float, float, float], energy: float, size: float = 0.8) -> None:
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = energy
        ld.color = col
        ld.size = size
        lo = bpy.data.objects.new(name, ld)
        sc.collection.objects.link(lo)
        lo.location = Vector(loc)
        lo.rotation_euler = (Vector(target) - lo.location).to_track_quat("-Z", "Y").to_euler()
        tmp_objs.append(lo)

    add_area("PrevKey", (0.15, 0.15, 0.75), (0.0, 0.35, -0.20), (0.94, 0.96, 0.92), 20.0, 0.9)
    add_area("PrevBounce", (0.0, 0.05, 0.14), (0.0, 0.38, -0.22), (0.96, 0.91, 0.84), 6.0, 0.5)
    add_area("PrevRim", (0.55, 0.75, 0.15), (0.05, 0.32, -0.18), (0.78, 0.86, 1.0), 10.0, 0.6)

    orig_arm_loc = arm.location.copy()
    arm.location = Vector((0.0, 0.04, -0.02))
    bpy.context.view_layer.update()

    cd = bpy.data.cameras.new("FP_Cam")
    cd.sensor_fit = "VERTICAL"
    cd.lens_unit = "FOV"
    cd.angle = math.radians(72.0)
    cd.clip_start = 0.08
    cd.clip_end = 160.0
    cam = bpy.data.objects.new("FP_Cam", cd)
    sc.collection.objects.link(cam)
    cam.location = (0.0, 0.0, 0.0)
    cam.rotation_euler = (math.radians(90.0), 0.0, 0.0)
    sc.camera = cam
    tmp_objs.append(cam)
    bpy.context.view_layer.update()

    # Print exact screen coverage percentages (matching Godot 72° vertical FOV 16:9!)
    cb_bb = compute_screen_bbox(sc, cam, clipboard)
    fl_bb = compute_screen_bbox(sc, cam, flashlight)
    print(f"[SCREEN-BBOX] clipboard_left:  x=[{cb_bb[0]:.1f}%..{cb_bb[1]:.1f}%] y=[{cb_bb[2]:.1f}%..{cb_bb[3]:.1f}%] (target: x~15-36%, y_top~71-75%)")
    print(f"[SCREEN-BBOX] flashlight_right: x=[{fl_bb[0]:.1f}%..{fl_bb[1]:.1f}%] y=[{fl_bb[2]:.1f}%..{fl_bb[3]:.1f}%]")

    sc.render.filepath = str(preview_dir / "fp_hi_preview.png")
    bpy.ops.render.render(write_still=True)

    # Close-up Right Hand + Vintage Flashlight Grip (inner & outer angles!)
    fl_c = flashlight.matrix_world.translation
    cd.angle = math.radians(40.0)
    cd.clip_start = 0.01
    cam.location = fl_c + Vector((-0.24, 0.06, 0.11))
    cam.rotation_euler = (fl_c - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = str(preview_dir / "fp_hi_qc_right_inner.png")
    bpy.ops.render.render(write_still=True)

    cam.location = fl_c + Vector((0.26, 0.14, 0.12))
    cam.rotation_euler = (fl_c - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = str(preview_dir / "fp_hi_qc_right_outer.png")
    bpy.ops.render.render(write_still=True)

    # Close-up Left Hand + Clipboard Grip (front & back!)
    cb_c = clipboard.matrix_world.translation
    cam.location = cb_c + Vector((0.10, -0.32, 0.12))
    cam.rotation_euler = (cb_c - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = str(preview_dir / "fp_hi_qc_left_front.png")
    bpy.ops.render.render(write_still=True)

    cam.location = cb_c + Vector((-0.20, 0.22, 0.08))
    cam.rotation_euler = (cb_c - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = str(preview_dir / "fp_hi_qc_left_back.png")
    bpy.ops.render.render(write_still=True)

    arm.location = orig_arm_loc
    for o in tmp_objs:
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()


def main() -> None:
    args = parse_args()
    out_glb = Path(args.output)
    assert out_glb.name != "char_chenmo_fp_arms.glb", "NEVER overwrite original char_chenmo_fp_arms.glb!"

    bpy.ops.wm.open_mainfile(filepath=str(MPFB_BLEND))
    arm = bpy.data.objects["chenmo_fp_rig"]
    hands = bpy.data.objects["chenmo_fp_hands_mesh"]
    sleeves = bpy.data.objects["chenmo_fp_sleeves_mesh"]

    for o in list(bpy.data.objects):
        if o not in (arm, hands, sleeves):
            bpy.data.objects.remove(o, do_unlink=True)

    # 1. Bake MPFB2 shape keys, clean helper/internal vertices, tailor cuffs, apply Subsurf L1 + sleek Solidify
    clear_shape_keys_keep_current(hands)
    clear_shape_keys_keep_current(sleeves)
    clean_hands_mesh(hands)
    tailor_sleeve_cuffs(arm, sleeves, hands)
    apply_subsurf_and_solidify(hands, sleeves)

    # Capture fingernail UV mask BEFORE transfer_deleted_bone_weights removes non-bone vertex groups!
    nail_mask_1k = rasterize_vgroup_uv_mask(hands, "fingernails", size=1024)

    # 2. Transform rig & meshes into exact camera-origin FPS space (+Y forward = Godot -Z)
    transform_rig_into_camera_space(arm, [hands, sleeves], offset_xyz=(0.0, -0.09, -1.55))

    # 3. Prune armature to 53 clean arm/hand bones (removing all leg/spine/head/face bones)
    prune_armature_bones(arm, [hands, sleeves])

    # 4. Import 0.70x Poly Haven 2K CC0 vintage_flashlight & extract 0.84x existing wooden clipboard
    flashlight, lens_anchor = import_vintage_flashlight()
    clipboard = extract_existing_clipboard()

    # 5. Pose Chen Mo's anatomical arms & fingers around both props
    temp_empties = pose_hero_first_person(arm, flashlight, clipboard)

    # 6. Lock verified holding pose as Armature Rest Pose & parent props cleanly to wrist.R / wrist.L
    bake_hero_pose_as_rest(arm, [hands, sleeves], flashlight, clipboard, temp_empties)

    # 7. Bake Cycles geometric AO + high-detail skin & tailored dark-navy sleeve PBR materials IN FINAL REST POSE
    #    (so inter-finger crevices, palm tendon folds & snug cuff rim shadows bake with 100% physical accuracy!)
    skin_mat = build_clean_skin_material(hands, sleeves, nail_mask_1k)
    sleeve_mat = build_clean_sleeve_material(sleeves, hands)
    hands.data.materials.clear()
    hands.data.materials.append(skin_mat)
    sleeves.data.materials.clear()
    sleeves.data.materials.append(sleeve_mat)

    # 8. Bake all 7 clean NLA animation clips
    bake_all_animations(arm)

    total_polys = sum(len(o.data.polygons) for o in (hands, sleeves, flashlight, clipboard))
    total_verts = sum(len(o.data.vertices) for o in (hands, sleeves, flashlight, clipboard))
    lens_world = lens_anchor.matrix_world.translation
    print(f"[SUMMARY] Bones: {len(arm.data.bones)} | Total Polys: {total_polys} | Total Verts: {total_verts}")
    print(f"[SUMMARY]   hands={len(hands.data.polygons)}, sleeves={len(sleeves.data.polygons)}, flashlight={len(flashlight.data.polygons)}, clipboard={len(clipboard.data.polygons)}")
    print(f"[SUMMARY]   lens_anchor (Blender): ({lens_world.x:.4f}, {lens_world.y:.4f}, {lens_world.z:.4f}) -> Godot: ({lens_world.x:.4f}, {lens_world.z:.4f}, {-lens_world.y:.4f})")
    print(f"[SUMMARY]   NLA tracks: {[t.name for t in arm.animation_data.nla_tracks]}")

    # 9. Mandatory EEVEE look-dev render audit + exact screen-space bbox check
    if args.preview_dir:
        render_lookdev_previews(Path(args.preview_dir), arm, flashlight, clipboard)

    if args.preview_only:
        print("[PREVIEW-ONLY] Skipping GLB export.")
        return

    # 10. Export clean Godot-ready GLB
    out_glb.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_skins=True,
        export_all_influences=False,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
        export_frame_step=1,
        export_bake_animation=True,
        export_def_bones=False,
    )
    print(f"[EXPORTED] {out_glb} ({out_glb.stat().st_size / (1024*1024):.2f} MB)")


if __name__ == "__main__":
    main()

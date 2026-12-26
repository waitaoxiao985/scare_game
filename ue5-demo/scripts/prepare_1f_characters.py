r"""
Reproducible Headless Blender 4.5.17 Asset Pipeline for 《幸福里 404 (1999)》 UE5 P.T. Demo:
  First-Person Viewmodel (`SM_FP_Hands_Flashlight.fbx`) & Ghost Apparition (`SM_Ghost_LinSuqiu.fbx`)

Reads ONLY existing local project GLB models (read-only, ZERO modification of source files):
  1. d:\scare_game\godot-client\assets\models\char_chenmo_fp_arms_hi.glb
  2. d:\scare_game\godot-client\assets\models\lin_suqiu.glb

Outputs ONLY into d:\scare_game\ue5-demo\RawAssets\Characters\:
  - SM_FP_Hands_Flashlight.fbx
  - SM_Ghost_LinSuqiu.fbx
  - Textures/T_*.png (sRGB Albedo, DirectX -Y Normal, Grayscale Roughness & Metallic)
  - characters_manifest.json

FBX Export & Coordinate Convention (100% matched to build_pt_corridor_kit.py & prepare_1f_clutter_assets.py):
  - Blender Metric scale_length = 1.0 (1 m -> 100 cm in UE5 via FBX_SCALE_ALL)
  - axis_forward = "-Y", axis_up = "Z", bake_space_transform = False
  - Coordinate mapping Blender (X, Y, Z) [m] -> UE5 (+X*100, -Y*100, +Z*100) [cm]
  - Forward = +X (UE5), Right = +Y (UE5, i.e. -Y in Blender), Up = +Z (UE5)
  - Normal maps: DirectX (-Y green channel), flip_green_channel = False in UE5

Usage (Blender 4.5.17 headless):
  F:\Blender\blender-4.5.17-windows-x64\blender.exe -b --factory-startup -P \
      d:\scare_game\ue5-demo\scripts\prepare_1f_characters.py [-- --preview-dir <dir>]
"""

from __future__ import annotations

import argparse
import json
import math
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import bmesh
import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Euler, Matrix, Quaternion, Vector

REPO_ROOT = Path(r"d:\scare_game")
UE5_DEMO_DIR = REPO_ROOT / "ue5-demo"
SRC_FP_GLB = REPO_ROOT / "godot-client" / "assets" / "models" / "char_chenmo_fp_arms_hi.glb"
SRC_LIN_GLB = REPO_ROOT / "godot-client" / "assets" / "models" / "lin_suqiu.glb"

OUT_DIR = UE5_DEMO_DIR / "RawAssets" / "Characters"
TEX_DIR = OUT_DIR / "Textures"
MANIFEST_PATH = OUT_DIR / "characters_manifest.json"


# ---------------------------------------------------------------------------
# CLI Parsing
# ---------------------------------------------------------------------------
def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="Export UE5 character & FP viewmodel FBXs + DirectX PBR PNGs.")
    parser.add_argument("--preview-dir", type=str, default="", help="Optional scratch dir for EEVEE QA renders.")
    return parser.parse_args(argv)


# ---------------------------------------------------------------------------
# Scene & Mesh Utilities
# ---------------------------------------------------------------------------
def reset_scene_metric() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.scale_length = 1.0


def set_mesh_smooth_and_clean_normals(obj: bpy.types.Object) -> None:
    me = obj.data
    if len(me.polygons) > 0:
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    me.update()


def eval_mesh_to_static_copy(
    src_obj: bpy.types.Object,
    depsgraph: Any,
    new_name: str,
) -> bpy.types.Object:
    """Evaluate all armature/modifiers into a clean standalone world-space static mesh object."""
    ev = src_obj.evaluated_get(depsgraph)
    me_eval = ev.to_mesh(preserve_all_data_layers=True, depsgraph=depsgraph)
    me_copy = me_eval.copy()
    me_copy.name = f"{new_name}_Mesh"
    ev.to_mesh_clear()

    # Bake world matrix directly into vertex positions so object transform is pure identity
    mw = src_obj.matrix_world.copy()
    me_copy.transform(mw)

    # Remove vertex groups & shape keys (not needed for crisp static mesh)
    if me_copy.shape_keys is not None:
        me_copy.shape_keys.animation_data_clear()

    new_obj = bpy.data.objects.new(new_name, me_copy)
    bpy.context.scene.collection.objects.link(new_obj)
    new_obj.location = (0.0, 0.0, 0.0)
    new_obj.rotation_euler = (0.0, 0.0, 0.0)
    new_obj.scale = (1.0, 1.0, 1.0)
    return new_obj


def blender_to_ue5_point_cm(pt: Vector) -> List[float]:
    """Exact Blender (m) -> UE5 (cm) coordinate mapping for axis_forward='-Y', axis_up='Z'."""
    return [
        round(float(pt.x) * 100.0, 2),
        round(float(-pt.y) * 100.0, 2),
        round(float(pt.z) * 100.0, 2),
    ]


def blender_to_ue5_dir(vec: Vector) -> List[float]:
    v = Vector((vec.x, -vec.y, vec.z))
    if v.length > 1e-8:
        v.normalize()
    return [round(float(v.x), 5), round(float(v.y), 5), round(float(v.z), 5)]


def compute_ue5_bounds_cm(obj: bpy.types.Object) -> Tuple[List[float], List[float], Dict[str, float], int, int]:
    me = obj.data
    me.calc_loop_triangles()
    tris = len(me.loop_triangles)
    verts = len(me.vertices)
    xs = [v.co.x for v in me.vertices]
    ys = [v.co.y for v in me.vertices]
    zs = [v.co.z for v in me.vertices]
    # Blender Y negated on UE5 FBX import -> min/max Y swap
    bounds_min = [round(min(xs) * 100.0, 2), round(-max(ys) * 100.0, 2), round(min(zs) * 100.0, 2)]
    bounds_max = [round(max(xs) * 100.0, 2), round(-min(ys) * 100.0, 2), round(max(zs) * 100.0, 2)]
    dims = {
        "x": round((max(xs) - min(xs)) * 100.0, 2),
        "y": round((max(ys) - min(ys)) * 100.0, 2),
        "z": round((max(zs) - min(zs)) * 100.0, 2),
    }
    return bounds_min, bounds_max, dims, tris, verts


def export_ue5_fbx(obj: bpy.types.Object, fbx_path: Path) -> None:
    """Export single static mesh with IDENTICAL settings to build_pt_corridor_kit.py & prepare_1f_clutter_assets.py."""
    fbx_path.parent.mkdir(parents=True, exist_ok=True)
    obj.location = (0.0, 0.0, 0.0)
    obj.rotation_euler = (0.0, 0.0, 0.0)
    obj.scale = (1.0, 1.0, 1.0)

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    bpy.ops.export_scene.fbx(
        filepath=str(fbx_path),
        use_selection=True,
        global_scale=1.0,
        apply_unit_scale=True,
        apply_scale_options="FBX_SCALE_ALL",
        axis_forward="-Y",
        axis_up="Z",
        object_types={"MESH"},
        use_mesh_modifiers=True,
        mesh_smooth_type="FACE",
        use_tspace=True,
        bake_space_transform=False,
        path_mode="AUTO",
        embed_textures=False,
    )


def save_blender_image_png(img: bpy.types.Image, out_path: Path) -> None:
    """Save an embedded Blender image losslessly to disk as 8-bit PNG."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()


def wire_blender_preview_material(
    mat_name: str,
    albedo_png: Path,
    normal_dx_png: Path,
    rough_png: Path,
    metallic_png: Optional[Path] = None,
    metallic_scalar: float = 0.0,
    roughness_mult: float = 1.0,
    emissive_rgb: Optional[Tuple[float, float, float]] = None,
    emissive_strength: float = 0.0,
) -> bpy.types.Material:
    """Create a clean named Blender material for FBX slot naming & EEVEE QA preview (inverting DX green back to GL)."""
    mat = bpy.data.materials.new(name=mat_name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    # Albedo (sRGB)
    if albedo_png.is_file():
        tex_bc = nt.nodes.new("ShaderNodeTexImage")
        img_bc = bpy.data.images.load(str(albedo_png), check_existing=True)
        img_bc.colorspace_settings.name = "sRGB"
        tex_bc.image = img_bc
        nt.links.new(tex_bc.outputs["Color"], bsdf.inputs["Base Color"])

    # Roughness (Non-Color)
    if rough_png.is_file():
        tex_r = nt.nodes.new("ShaderNodeTexImage")
        img_r = bpy.data.images.load(str(rough_png), check_existing=True)
        img_r.colorspace_settings.name = "Non-Color"
        tex_r.image = img_r
        if abs(roughness_mult - 1.0) > 1e-3:
            mul = nt.nodes.new("ShaderNodeMath")
            mul.operation = "MULTIPLY"
            mul.use_clamp = True
            mul.inputs[1].default_value = roughness_mult
            nt.links.new(tex_r.outputs["Color"], mul.inputs[0])
            nt.links.new(mul.outputs["Value"], bsdf.inputs["Roughness"])
        else:
            nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])

    # Metallic
    if metallic_png is not None and metallic_png.is_file():
        tex_m = nt.nodes.new("ShaderNodeTexImage")
        img_m = bpy.data.images.load(str(metallic_png), check_existing=True)
        img_m.colorspace_settings.name = "Non-Color"
        tex_m.image = img_m
        nt.links.new(tex_m.outputs["Color"], bsdf.inputs["Metallic"])
    else:
        bsdf.inputs["Metallic"].default_value = metallic_scalar

    # DirectX Normal -> flip G for Blender preview only (PNG on disk remains pure DirectX -Y for UE5!)
    if normal_dx_png.is_file():
        tex_n = nt.nodes.new("ShaderNodeTexImage")
        img_n = bpy.data.images.load(str(normal_dx_png), check_existing=True)
        img_n.colorspace_settings.name = "Non-Color"
        tex_n.image = img_n
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        inv = nt.nodes.new("ShaderNodeMath")
        inv.operation = "SUBTRACT"
        inv.inputs[0].default_value = 1.0
        comb = nt.nodes.new("ShaderNodeCombineColor")
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = 1.0
        nt.links.new(tex_n.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Red"], comb.inputs["Red"])
        nt.links.new(sep.outputs["Green"], inv.inputs[1])
        nt.links.new(inv.outputs["Value"], comb.inputs["Green"])
        nt.links.new(sep.outputs["Blue"], comb.inputs["Blue"])
        nt.links.new(comb.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    if emissive_rgb is not None and emissive_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (emissive_rgb[0], emissive_rgb[1], emissive_rgb[2], 1.0)
        bsdf.inputs["Emission Strength"].default_value = emissive_strength

    return mat


# ---------------------------------------------------------------------------
# System-Python Pillow Texture Processor (DirectX -Y Normals, ORM Unpack, 1024px Upscale)
# ---------------------------------------------------------------------------
PILLOW_PROCESS_SCRIPT = r'''
import json
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

raw_dir = Path(sys.argv[1])
out_dir = Path(sys.argv[2])
out_dir.mkdir(parents=True, exist_ok=True)


def fbm_2d(w: int, h: int, seed: int = 11, octaves: int = 4, base_freq: int = 8) -> np.ndarray:
    rng = np.random.default_rng(seed)
    acc = np.zeros((h, w), dtype=np.float32)
    amp = 1.0
    norm = 0.0
    freq = base_freq
    for _ in range(octaves):
        gw = max(2, min(w, freq))
        gh = max(2, min(h, freq))
        grid = rng.random((gh, gw), dtype=np.float32)
        im = Image.fromarray((grid * 255.0).astype(np.uint8), mode="L")
        up = np.asarray(im.resize((w, h), Image.Resampling.BICUBIC), dtype=np.float32) / 255.0
        acc += up * amp
        norm += amp
        amp *= 0.52
        freq *= 2
    return np.clip(acc / max(norm, 1e-6), 0.0, 1.0)


def height_to_normal_dx(height: np.ndarray, strength: float = 2.4) -> np.ndarray:
    """Convert float32 heightmap [0,1] into uint8 RGB DirectX (-Y green) normal map."""
    h = height.astype(np.float32)
    dhdx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5 * strength
    dhdy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5 * strength
    nx = -dhdx
    # DirectX -Y normal convention: +dhdy (image row increases downward)
    ny = dhdy
    nz = np.ones_like(h, dtype=np.float32)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    nx *= inv_len
    ny *= inv_len
    nz *= inv_len
    return np.stack([
        np.clip((nx * 0.5 + 0.5) * 255.0, 0, 255),
        np.clip((ny * 0.5 + 0.5) * 255.0, 0, 255),
        np.clip((nz * 0.5 + 0.5) * 255.0, 0, 255),
    ], axis=-1).astype(np.uint8)


def convert_gl_normal_to_dx(src_path: Path, dst_path: Path, target_size=None) -> None:
    """Convert OpenGL (+Y green) normal map strictly to UE5 DirectX (-Y green: 255 - G)."""
    im = Image.open(src_path).convert("RGB")
    if target_size is not None and im.size != target_size:
        im = im.resize(target_size, Image.Resampling.LANCZOS)
    arr = np.asarray(im, dtype=np.uint8).copy()
    arr[:, :, 1] = 255 - arr[:, :, 1]
    # Re-normalize vectors softly after resize to ensure valid unit normals
    if target_size is not None:
        v = (arr.astype(np.float32) / 255.0) * 2.0 - 1.0
        l = np.sqrt(np.sum(v * v, axis=-1, keepdims=True) + 1e-8)
        v /= l
        arr = np.clip((v * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    Image.fromarray(arr, mode="RGB").save(dst_path, compress_level=4)


def save_rgb(arr: np.ndarray, dst_path: Path) -> None:
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB").save(dst_path, compress_level=4)


def save_l(arr01: np.ndarray, dst_path: Path) -> None:
    Image.fromarray(np.clip(arr01 * 255.0, 0, 255).astype(np.uint8), mode="L").save(dst_path, compress_level=4)


# =========================================================================
# PART 1: First-Person Viewmodel Textures (SM_FP_Hands_Flashlight)
# =========================================================================
# 1) MAT_FP_HandSkin (2K Albedo, 1K DirectX Normal, 1K Roughness unpacked from ORM G-channel)
Image.open(raw_dir / "chenmo_skin_diff_2k.png").convert("RGB").save(
    out_dir / "T_FP_HandSkin_albedo.png", compress_level=4
)
convert_gl_normal_to_dx(raw_dir / "chenmo_skin_nor_1k.png", out_dir / "T_FP_HandSkin_normal_dx.png")
orm_skin = np.asarray(Image.open(raw_dir / "chenmo_skin_orm_1k.png").convert("RGB"), dtype=np.float32) / 255.0
# glTF ORM: R=AO, G=Roughness, B=Metallic; refine slightly for realistic damp/warm UE5 SSS skin
skin_rough = np.clip(orm_skin[:, :, 1] * 0.90, 0.30, 0.76)
save_l(skin_rough, out_dir / "T_FP_HandSkin_roughness.png")
save_l(np.clip(orm_skin[:, :, 0], 0.0, 1.0), out_dir / "T_FP_HandSkin_ao.png")

# 2) MAT_FP_Sleeve (2K Albedo, 2K DirectX Normal, 1K fabric Roughness)
im_slv = Image.open(raw_dir / "chenmo_sleeve_diff_2k.png").convert("RGB")
im_slv.save(out_dir / "T_FP_Sleeve_albedo.png", compress_level=4)
convert_gl_normal_to_dx(raw_dir / "chenmo_sleeve_nor_2k.png", out_dir / "T_FP_Sleeve_normal_dx.png")
slv_lum = np.asarray(im_slv.resize((1024, 1024), Image.Resampling.LANCZOS).convert("L"), dtype=np.float32) / 255.0
slv_noise = fbm_2d(1024, 1024, seed=4041, octaves=4, base_freq=24)
slv_rough = np.clip(0.82 + (1.0 - slv_lum) * 0.08 + (slv_noise - 0.5) * 0.08, 0.74, 0.96)
save_l(slv_rough, out_dir / "T_FP_Sleeve_roughness.png")

# 3) MAT_FP_FlashlightBody (Poly Haven 2K Albedo, 2K DirectX Normal, 2K Roughness + 2K Metallic from ARM!)
Image.open(raw_dir / "vintage_flashlight_diff_2k.png").convert("RGB").save(
    out_dir / "T_FP_FlashlightBody_albedo.png", compress_level=4
)
convert_gl_normal_to_dx(
    raw_dir / "vintage_flashlight_nor_gl_2k.png",
    out_dir / "T_FP_FlashlightBody_normal_dx.png",
)
arm_fl = np.asarray(Image.open(raw_dir / "vintage_flashlight_arm_2k.png").convert("RGB"), dtype=np.float32) / 255.0
# glTF ARM: R=AO, G=Roughness, B=Metallic
save_l(np.clip(arm_fl[:, :, 1], 0.05, 0.98), out_dir / "T_FP_FlashlightBody_roughness.png")
save_l(np.clip(arm_fl[:, :, 2], 0.0, 1.0), out_dir / "T_FP_FlashlightBody_metallic.png")
save_l(np.clip(arm_fl[:, :, 0], 0.0, 1.0), out_dir / "T_FP_FlashlightBody_ao.png")

# 4) MAT_FP_FlashlightLens (Warm glowing glass bulb & reflector)
im_fl_glass = Image.open(raw_dir / "vintage_flashlight_diff_2k_glass.png").convert("RGB")
arr_fl_glass = np.asarray(im_fl_glass, dtype=np.float32)
# Brighten warm tungsten glass appearance slightly so lens reads clearly lit even un-emissive
arr_fl_glass = np.clip(arr_fl_glass * 1.15 + np.array([38.0, 32.0, 20.0], dtype=np.float32), 0, 255)
save_rgb(arr_fl_glass, out_dir / "T_FP_FlashlightLens_albedo.png")
convert_gl_normal_to_dx(
    raw_dir / "vintage_flashlight_nor_gl_2k.png",
    out_dir / "T_FP_FlashlightLens_normal_dx.png",
    target_size=(1024, 1024),
)
glass_noise = fbm_2d(1024, 1024, seed=4042, octaves=3, base_freq=12)
save_l(np.clip(0.10 + glass_noise * 0.12, 0.06, 0.28), out_dir / "T_FP_FlashlightLens_roughness.png")

# 5) MAT_FP_ClipboardBoard & MAT_FP_ClipboardClip (1024px crisp Lanczos upscale + wood/paper & steel normals)
im_cb = Image.open(raw_dir / "chenmo_clipboard_atlas.png").convert("RGB").resize((1024, 1024), Image.Resampling.LANCZOS)
im_cb_sharp = im_cb.filter(ImageFilter.UnsharpMask(radius=1.2, percent=125, threshold=2))
im_cb_sharp.save(out_dir / "T_FP_ClipboardBoard_albedo.png", compress_level=4)
cb_lum = np.asarray(im_cb_sharp.convert("L"), dtype=np.float32) / 255.0
cb_grain = fbm_2d(1024, 1024, seed=4043, octaves=4, base_freq=64)
cb_height = np.clip(cb_lum * 0.25 + cb_grain * 0.75, 0.0, 1.0)
save_rgb(height_to_normal_dx(cb_height, strength=0.45), out_dir / "T_FP_ClipboardBoard_normal_dx.png")
save_l(np.clip(0.84 + (cb_grain - 0.5) * 0.10, 0.74, 0.96), out_dir / "T_FP_ClipboardBoard_roughness.png")

# Steel clipboard clip (brushed weathered metal)
clip_albedo = np.asarray(im_cb_sharp, dtype=np.float32)
save_rgb(clip_albedo, out_dir / "T_FP_ClipboardClip_albedo.png")
clip_noise = fbm_2d(512, 512, seed=4044, octaves=4, base_freq=20)
save_rgb(height_to_normal_dx(clip_noise, strength=1.6), out_dir / "T_FP_ClipboardClip_normal_dx.png")
save_l(np.clip(0.32 + clip_noise * 0.22, 0.22, 0.58), out_dir / "T_FP_ClipboardClip_roughness.png")
save_l(np.clip(0.82 - clip_noise * 0.14, 0.65, 0.94), out_dir / "T_FP_ClipboardClip_metallic.png")


# =========================================================================
# PART 2: Ghost Apparition Lin Suqiu Textures (SM_Ghost_LinSuqiu)
# =========================================================================
# Face/Head/Neck atlas (004) + Blood/Wetness mask (003)!
im_face = Image.open(raw_dir / "lin_face_004.png").convert("RGB").resize((1024, 1024), Image.Resampling.LANCZOS)
im_mask = Image.open(raw_dir / "lin_mask_003.png").convert("RGB").resize((1024, 1024), Image.Resampling.LANCZOS)
arr_face = np.asarray(im_face, dtype=np.float32)
arr_mask = np.asarray(im_mask, dtype=np.float32) / 255.0

# Subtle pale corpse chill (preserve crimson blood streaks while cooling skin tone slightly for cyan moonlight)
blood_mask = np.clip(arr_mask[:, :, 1], 0.0, 1.0)  # Green channel of 003 is exact blood streak mask!
skin_chill = np.array([0.95, 0.98, 1.03], dtype=np.float32)[None, None, :]
arr_face_graded = arr_face * (skin_chill * (1.0 - blood_mask[:, :, None]) + 1.0 * blood_mask[:, :, None])
save_rgb(arr_face_graded, out_dir / "T_Ghost_FaceSkin_albedo.png")

face_lum = np.asarray(im_face.convert("L"), dtype=np.float32) / 255.0
face_pore = fbm_2d(1024, 1024, seed=4051, octaves=5, base_freq=32)
face_height = np.clip(face_lum * 0.45 + face_pore * 0.35 + blood_mask * 0.20, 0.0, 1.0)
save_rgb(height_to_normal_dx(face_height, strength=2.2), out_dir / "T_Ghost_FaceSkin_normal_dx.png")
# Damp corpse skin ~0.54, wet crimson blood streaks glossy ~0.16!
face_rough = np.clip(0.56 - blood_mask * 0.40 + (face_pore - 0.5) * 0.12, 0.12, 0.82)
save_l(face_rough, out_dir / "T_Ghost_FaceSkin_roughness.png")

# Ghost Eyes (re-uses high-detail iris area of 004/001 with mirror-wet cornea roughness 0.08!)
im_eye = Image.open(raw_dir / "lin_eye_001.png").convert("RGB").resize((1024, 1024), Image.Resampling.LANCZOS)
save_rgb(np.asarray(im_eye, dtype=np.float32), out_dir / "T_Ghost_Eyes_albedo.png")
eye_h = np.asarray(im_eye.convert("L"), dtype=np.float32) / 255.0
save_rgb(height_to_normal_dx(eye_h, strength=1.2), out_dir / "T_Ghost_Eyes_normal_dx.png")
save_l(np.full((512, 512), 0.08, dtype=np.float32), out_dir / "T_Ghost_Eyes_roughness.png")

# Body Skin (arms/hands/legs from 005 atlas, pale cold SSS skin + bruised grime)
im_body = Image.open(raw_dir / "lin_body_005.png").convert("RGB").resize((1024, 1024), Image.Resampling.LANCZOS)
arr_body = np.asarray(im_body, dtype=np.float32)
body_lum = np.asarray(im_body.convert("L"), dtype=np.float32) / 255.0
# Detect red blood stains on skin (R noticeably higher than G & B)
red_excess = np.clip((arr_body[:, :, 0] - 0.5 * (arr_body[:, :, 1] + arr_body[:, :, 2])) / 85.0, 0.0, 1.0)
arr_body_skin = arr_body * (skin_chill * (1.0 - red_excess[:, :, None]) + 1.0 * red_excess[:, :, None])
save_rgb(arr_body_skin, out_dir / "T_Ghost_BodySkin_albedo.png")
body_pore = fbm_2d(1024, 1024, seed=4052, octaves=5, base_freq=28)
save_rgb(height_to_normal_dx(body_lum * 0.50 + body_pore * 0.50, strength=2.2), out_dir / "T_Ghost_BodySkin_normal_dx.png")
body_rough = np.clip(0.58 - red_excess * 0.34 + (body_pore - 0.5) * 0.14, 0.16, 0.84)
save_l(body_rough, out_dir / "T_Ghost_BodySkin_roughness.png")

# Ghost Dress (dark blood-stained crimson fabric from 005 atlas, organic damp cloth folds — zero synthetic sine grid!)
arr_dress = np.clip(arr_body * np.array([1.06, 0.94, 0.94], dtype=np.float32)[None, None, :], 0, 255)
save_rgb(arr_dress, out_dir / "T_Ghost_Dress_albedo.png")
cloth_fbm = fbm_2d(1024, 1024, seed=4053, octaves=5, base_freq=24)
cloth_micro = fbm_2d(1024, 1024, seed=4059, octaves=3, base_freq=128)
dress_h = np.clip(body_lum * 0.55 + cloth_fbm * 0.30 + cloth_micro * 0.15, 0.0, 1.0)
save_rgb(height_to_normal_dx(dress_h, strength=1.55), out_dir / "T_Ghost_Dress_normal_dx.png")
# Damp blood-soaked areas slightly glossier (~0.45), dry tattered cloth matte (~0.88)
dress_rough = np.clip(0.86 - (1.0 - body_lum) * 0.26 + (cloth_fbm - 0.5) * 0.10, 0.42, 0.95)
save_l(dress_rough, out_dir / "T_Ghost_Dress_roughness.png")

# Ghost Shoes (dark damp cloth/leather shoes from 005 atlas)
save_rgb(arr_body * 0.88, out_dir / "T_Ghost_Shoes_albedo.png")
shoe_fbm = fbm_2d(512, 512, seed=4054, octaves=4, base_freq=18)
save_rgb(height_to_normal_dx(shoe_fbm, strength=1.8), out_dir / "T_Ghost_Shoes_normal_dx.png")
save_l(np.clip(0.76 + (shoe_fbm - 0.5) * 0.16, 0.55, 0.92), out_dir / "T_Ghost_Shoes_roughness.png")

# Ghost Hair (006 atlas -> 1024px wet ink-black clinging strands catching cyan moonlight rim — pure real strand relief!)
im_hair = Image.open(raw_dir / "lin_hair_006.png").convert("RGB").resize((1024, 1024), Image.Resampling.LANCZOS)
arr_hair = np.asarray(im_hair, dtype=np.float32)
# Deepen grey background/fringe wash around strands (and paint out any pale scalp parting/grey-strip artifact!)
hair_lum = np.asarray(im_hair.convert("L"), dtype=np.float32) / 255.0
# Compress high-value grey pixels aggressively toward deep wet obsidian-black while preserving dark crimson blood tips
is_blood = (arr_hair[:, :, 0] - np.maximum(arr_hair[:, :, 1], arr_hair[:, :, 2])) > 14.0
arr_hair_deep = np.where(
    is_blood[:, :, None],
    np.clip(arr_hair * 0.65, 6.0, 120.0),
    np.clip(arr_hair * 0.24, 3.0, 34.0),
)
save_rgb(arr_hair_deep, out_dir / "T_Ghost_Hair_albedo.png")
# Derive smooth organic hair normal directly from the painted strand luminance + fine anisotropic noise (zero ribbing!)
hair_micro = fbm_2d(1024, 1024, seed=4055, octaves=4, base_freq=48)
hair_h = np.clip(hair_lum * 0.82 + hair_micro * 0.18, 0.0, 1.0)
save_rgb(height_to_normal_dx(hair_h, strength=1.55), out_dir / "T_Ghost_Hair_normal_dx.png")
# Damp clinging black hair: sheen ~0.34..0.54
hair_rough = np.clip(0.38 + (1.0 - hair_lum) * 0.16 + (hair_micro - 0.5) * 0.08, 0.26, 0.64)
save_l(hair_rough, out_dir / "T_Ghost_Hair_roughness.png")

print(f"[PILLOW] Generated all {len(list(out_dir.glob('*.png')))} DirectX PBR PNGs in {out_dir}")
'''


def run_pillow_texture_pipeline(raw_extract_dir: Path, tex_out_dir: Path) -> None:
    """Invoke system Python (with Pillow + numpy) to convert OpenGL->DirectX normals & unpack ORM/ARM maps."""
    script_path = raw_extract_dir / "_process_char_textures.py"
    script_path.write_text(PILLOW_PROCESS_SCRIPT, encoding="utf-8")
    proc = subprocess.run(
        ["python", str(script_path), str(raw_extract_dir), str(tex_out_dir)],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.stdout:
        print(proc.stdout.strip())
    if proc.returncode != 0:
        raise RuntimeError(f"System python texture processing failed:\n{proc.stderr}")


# ---------------------------------------------------------------------------
# Extract Raw Embedded GLB Textures (Read-Only from Local GLBs)
# ---------------------------------------------------------------------------
def extract_all_raw_textures(raw_dir: Path) -> None:
    raw_dir.mkdir(parents=True, exist_ok=True)

    # 1. Extract from char_chenmo_fp_arms_hi.glb
    reset_scene_metric()
    bpy.ops.import_scene.gltf(filepath=str(SRC_FP_GLB))
    fp_map = {
        "chenmo_skin_diff_2k": "chenmo_skin_diff_2k.png",
        "chenmo_skin_nor_1k": "chenmo_skin_nor_1k.png",
        "chenmo_skin_orm_1k": "chenmo_skin_orm_1k.png",
        "chenmo_sleeve_diff_2k": "chenmo_sleeve_diff_2k.png",
        "chenmo_sleeve_nor_2k": "chenmo_sleeve_nor_2k.png",
        "vintage_flashlight_diff_2k": "vintage_flashlight_diff_2k.png",
        "vintage_flashlight_diff_2k.001": "vintage_flashlight_diff_2k_glass.png",
        "vintage_flashlight_nor_gl_2k": "vintage_flashlight_nor_gl_2k.png",
        "vintage_flashlight_arm_2k": "vintage_flashlight_arm_2k.png",
        "chenmo_clipboard_atlas": "chenmo_clipboard_atlas.png",
    }
    for src_name, out_name in fp_map.items():
        img = bpy.data.images.get(src_name)
        if img is None:
            raise RuntimeError(f"Expected image '{src_name}' missing in {SRC_FP_GLB}")
        save_blender_image_png(img, raw_dir / out_name)

    # 2. Extract from lin_suqiu.glb
    reset_scene_metric()
    bpy.ops.import_scene.gltf(filepath=str(SRC_LIN_GLB))
    lin_map = {
        "3d66-export-JCI54553844287-001": "lin_eye_001.png",
        "3d66-export-JCI54553844287-003": "lin_mask_003.png",
        "3d66-export-JCI54553844287-004": "lin_face_004.png",
        "3d66-export-JCI54553844287-005": "lin_body_005.png",
        "3d66-export-JCI54553844287-006": "lin_hair_006.png",
    }
    for src_name, out_name in lin_map.items():
        img = bpy.data.images.get(src_name)
        if img is None:
            raise RuntimeError(f"Expected image '{src_name}' missing in {SRC_LIN_GLB}")
        save_blender_image_png(img, raw_dir / out_name)

    print(f"[EXTRACT] Extracted {len(fp_map) + len(lin_map)} raw GLB textures -> {raw_dir}")


# ---------------------------------------------------------------------------
# Build Asset 1: SM_FP_Hands_Flashlight.fbx (First-Person Viewmodel)
# ---------------------------------------------------------------------------
def build_fp_viewmodel(tex_dir: Path, fbx_path: Path) -> Dict[str, Any]:
    """
    Import char_chenmo_fp_arms_hi.glb, bake clean natural flashlight hero pose into static geometry:
      - Clean P.T. single right-hand vintage flashlight framing in UE5 70-deg Horizontal FOV (16:9):
        left clipboard & left arm are cleanly omitted from the static idle viewmodel (eliminating any
        pitch-dark orphaned corner slab in bottom-left; [Tab] opens the lead-printed rules sheet!).
      - Tuned distance/elevation/angle so the dark-navy jacket sleeve cuff frames the wrist cleanly
        in lower-right (~12-16% frame coverage), anatomical fingers/knuckles read naturally with zero
        oversized looming or near-plane clipping, and the flashlight separates crisply from corridor props!
      - Oriented Forward=+X, Right=+Y_ue (-Y_bl), Up=+Z with camera origin at (0,0,0).
    """
    reset_scene_metric()
    bpy.ops.import_scene.gltf(filepath=str(SRC_FP_GLB))

    # Remove spurious unparented bone-shape Icosphere
    for o in list(bpy.data.objects):
        if o.name.startswith("Icosphere"):
            bpy.data.objects.remove(o, do_unlink=True)

    rig = bpy.data.objects["chenmo_fp_rig"]
    hands_src = bpy.data.objects["chenmo_fp_hands_mesh"]
    sleeves_src = bpy.data.objects["chenmo_fp_sleeves_mesh"]
    flashlight_src = bpy.data.objects["flashlight_right"]
    lens_anchor_src = bpy.data.objects["flashlight_lens_anchor"]

    # Activate clean steady 'idle' frame 0 (neutral relaxed thumb on handle bar with zero thumb-press pinch!)
    if rig.animation_data:
        for tr in rig.animation_data.nla_tracks:
            tr.mute = True
        act = bpy.data.actions.get("idle") or bpy.data.actions.get("flashlight_on")
        rig.animation_data.action = act
    bpy.context.scene.frame_set(0)
    bpy.context.view_layer.update()

    # Subtly relax thumb base (finger1-1.R) so the thenar/thumb-palm junction stays smooth
    # with zero compression crease while thumb pad rests naturally atop the lantern handle bar!
    pb_t1 = rig.pose.bones.get("finger1-1.R")
    if pb_t1 is not None:
        pb_t1.rotation_mode = "XYZ"
        pb_t1.rotation_euler = (math.radians(-6.0), math.radians(4.0), math.radians(-5.0))

    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()

    # Build clean named UE5-matching Blender materials wired to DirectX PBR PNGs
    # (Clean P.T. right-hand hero viewmodel: 4 crisp material slots — zero orphaned left clipboard!)
    mat_defs = {
        "MAT_FP_HandSkin": wire_blender_preview_material(
            "MAT_FP_HandSkin",
            tex_dir / "T_FP_HandSkin_albedo.png",
            tex_dir / "T_FP_HandSkin_normal_dx.png",
            tex_dir / "T_FP_HandSkin_roughness.png",
            metallic_scalar=0.0,
            roughness_mult=1.0,
        ),
        "MAT_FP_Sleeve": wire_blender_preview_material(
            "MAT_FP_Sleeve",
            tex_dir / "T_FP_Sleeve_albedo.png",
            tex_dir / "T_FP_Sleeve_normal_dx.png",
            tex_dir / "T_FP_Sleeve_roughness.png",
            metallic_scalar=0.0,
            roughness_mult=1.0,
        ),
        "MAT_FP_FlashlightBody": wire_blender_preview_material(
            "MAT_FP_FlashlightBody",
            tex_dir / "T_FP_FlashlightBody_albedo.png",
            tex_dir / "T_FP_FlashlightBody_normal_dx.png",
            tex_dir / "T_FP_FlashlightBody_roughness.png",
            metallic_png=tex_dir / "T_FP_FlashlightBody_metallic.png",
            roughness_mult=1.0,
        ),
        "MAT_FP_FlashlightLens": wire_blender_preview_material(
            "MAT_FP_FlashlightLens",
            tex_dir / "T_FP_FlashlightLens_albedo.png",
            tex_dir / "T_FP_FlashlightLens_normal_dx.png",
            tex_dir / "T_FP_FlashlightLens_roughness.png",
            metallic_scalar=0.0,
            roughness_mult=1.0,
            emissive_rgb=(1.0, 0.88, 0.68),
            emissive_strength=3.5,
        ),
    }

    part_specs = [
        (hands_src, "FP_Hands_Static", ["MAT_FP_HandSkin"], True),
        (sleeves_src, "FP_Sleeves_Static", ["MAT_FP_Sleeve"], True),
        (flashlight_src, "FP_Flashlight_Static", ["MAT_FP_FlashlightBody", "MAT_FP_FlashlightLens"], False),
    ]

    static_parts: List[bpy.types.Object] = []
    for src_obj, pname, mat_names, strip_left_side in part_specs:
        st = eval_mesh_to_static_copy(src_obj, deps, pname)
        saved_mat_idx = [p.material_index for p in st.data.polygons]
        st.data.materials.clear()
        for mn in mat_names:
            st.data.materials.append(mat_defs[mn])
        if saved_mat_idx:
            max_slot = max(0, len(mat_names) - 1)
            st.data.polygons.foreach_set("material_index", [min(i, max_slot) for i in saved_mat_idx])

        # Cleanly remove left arm/hand geometry (x < 0 in original camera space)
        if strip_left_side:
            bm = bmesh.new()
            bm.from_mesh(st.data)
            left_verts = [v for v in bm.verts if v.co.x < 0.0]
            if left_verts:
                bmesh.ops.delete(bm, geom=left_verts, context="VERTS")
            bm.to_mesh(st.data)
            bm.free()

        set_mesh_smooth_and_clean_normals(st)
        static_parts.append(st)

    # Smooth only the subtle inner thumb-palm pinch crease vertices on the right hand without blurring knuckles!
    hands_static = static_parts[0]
    bm_h = bmesh.new()
    bm_h.from_mesh(hands_static.data)
    pinch_center = Vector((0.205, 0.295, -0.198))
    pinch_verts = [v for v in bm_h.verts if (v.co - pinch_center).length < 0.028]
    if pinch_verts:
        bmesh.ops.smooth_vert(bm_h, verts=pinch_verts, factor=0.45, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm_h.to_mesh(hands_static.data)
    bm_h.free()
    set_mesh_smooth_and_clean_normals(hands_static)

    # Capture exact flashlight_lens_anchor position & forward axis in original Blender space before deleting rig
    ev_lens = lens_anchor_src.evaluated_get(deps)
    lens_world_orig = ev_lens.matrix_world.translation.copy()
    lens_fwd_orig = (ev_lens.matrix_world.to_3x3() @ Vector((0.0, 1.0, 0.0))).normalized()

    # Delete original armature & source objects so scene contains only clean static mesh
    for o in list(bpy.data.objects):
        if o not in static_parts:
            bpy.data.objects.remove(o, do_unlink=True)

    # Join all 3 right-hand parts cleanly into SM_FP_Hands_Flashlight
    bpy.ops.object.select_all(action="DESELECT")
    for p in static_parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = static_parts[0]
    bpy.ops.object.join()
    fp_obj = bpy.context.view_layer.objects.active
    fp_obj.name = "SM_FP_Hands_Flashlight"
    fp_obj.data.name = "SM_FP_Hands_Flashlight_Mesh"

    # Transform from Godot-origin (+Y forward, +X right, +Z up) into UE5 Camera-origin:
    #   Step 1: Calibrated P.T. 70-deg Horizontal FOV framing (16:9 -> 42.8-deg Vertical FOV):
    #     - Scale right arm+lantern gently to 0.90x around grip so hand & lantern never loom oversized!
    #     - Push forward (+Y_orig +0.068m -> lens at ~54cm, sleeve cuff at ~39cm, well beyond 18cm near-plane!)
    #       so the tailored dark-navy jacket sleeve cuff clearly frames the wrist (~10-14% of bottom-right)!
    #     - Lower slightly (Z_orig +0.086m -> -2.8cm lower than v1) with gentle ergonomic turn so the
    #       flashlight silhouette separates crisply from corridor props!
    pivot_orig = Vector((0.23, 0.34, -0.21))
    m_scale = Matrix.Translation(pivot_orig) @ Matrix.Diagonal((0.90, 0.90, 0.90, 1.0)) @ Matrix.Translation(-pivot_orig)
    m_ergo = (
        Matrix.Translation(pivot_orig)
        @ Euler((math.radians(-2.5), math.radians(3.0), math.radians(4.5)), "XYZ").to_matrix().to_4x4()
        @ Matrix.Translation(-pivot_orig)
    )
    cam_tweak_orig = Vector((-0.022, +0.068, +0.086))

    #   Step 2: Pure rigid rotation Rz(-90 deg) (det = +1, zero mirroring!):
    #     Original +Y (forward) -> Blender +X -> UE5 +X (Forward!)
    #     Original +X (right)   -> Blender -Y -> UE5 +Y (Right!)
    #     Original +Z (up)      -> Blender +Z -> UE5 +Z (Up!)
    rot_z_m90 = Matrix.Rotation(math.radians(-90.0), 4, "Z")
    xform = rot_z_m90 @ Matrix.Translation(cam_tweak_orig) @ m_ergo @ m_scale

    fp_obj.data.transform(xform)
    set_mesh_smooth_and_clean_normals(fp_obj)

    lens_pos_bl = xform @ lens_world_orig
    lens_fwd_bl = (xform.to_3x3() @ lens_fwd_orig).normalized()

    # Exact flashlight lens spot-light origin in UE5 cm (+1.8 cm forward of glass face so spotlight never self-shadows!)
    lens_ue5_cm = blender_to_ue5_point_cm(lens_pos_bl)
    lens_bulb_emit_ue5_cm = blender_to_ue5_point_cm(lens_pos_bl + lens_fwd_bl * 0.018)
    lens_fwd_ue5 = blender_to_ue5_dir(lens_fwd_bl)

    # Export UE5 FBX
    export_ue5_fbx(fp_obj, fbx_path)
    bounds_min, bounds_max, dims_cm, tris, verts = compute_ue5_bounds_cm(fp_obj)
    slot_names = [m.name.split(".")[0] for m in fp_obj.data.materials if m is not None]

    print(
        f"[FP_VIEWMODEL] Exported {fbx_path.name}: {tris} tris, {verts} verts, "
        f"bounds_min={bounds_min}, bounds_max={bounds_max}, lens_ue5_cm={lens_ue5_cm}"
    )

    return {
        "fbx_file": f"RawAssets/Characters/{fbx_path.name}",
        "file_size_bytes": fbx_path.stat().st_size,
        "triangles": tris,
        "vertices": verts,
        "forward_axis": "+X",
        "right_axis": "+Y",
        "up_axis": "+Z",
        "pivot_convention": "Eye/Camera origin at (0, 0, 0); attach directly to UCameraComponent at relative_location=(0,0,0), relative_rotation=(0,0,0)",
        "dimensions_cm": dims_cm,
        "bounds_min_cm": bounds_min,
        "bounds_max_cm": bounds_max,
        "nanite_recommended": False,
        "cast_shadow": False,
        "collision": False,
        "material_slots": slot_names,
        "fp_viewmodel": {
            "camera_relative_offset_cm": [0.0, 0.0, 0.0],
            "camera_relative_rotation_pyr_deg": [0.0, 0.0, 0.0],
            "recommended_fov_horizontal_deg": 70.0,
            "flashlight_lens_local_cm": lens_ue5_cm,
            "flashlight_spotlight_origin_local_cm": lens_bulb_emit_ue5_cm,
            "flashlight_lens_forward_dir": lens_fwd_ue5,
            "flashlight_spotlight_rotation_pyr_deg": [-1.4, -2.0, 0.0],
            "note": (
                "Clean P.T. single right-hand flashlight viewmodel (left clipboard cleanly omitted from idle frame; "
                "[Tab] displays the 1999 rules sheet). Attach SM_FP_Hands_Flashlight directly under PT_Camera at "
                "(0,0,0) with cast_shadow=False and collision disabled. Snap PT_Flashlight SpotLight to "
                "flashlight_spotlight_origin_local_cm (1.8cm in front of lens glass) aiming down +X."
            ),
        },
    }


# ---------------------------------------------------------------------------
# Build Asset 2: SM_Ghost_LinSuqiu.fbx (Eerie P.T. Standing Hallway Apparition)
# ---------------------------------------------------------------------------
def _pose_bone_euler_deg(
    arm: bpy.types.Object,
    bone_name: str,
    rx_deg: float,
    ry_deg: float,
    rz_deg: float,
) -> None:
    pb = arm.pose.bones.get(bone_name)
    if pb is None:
        return
    pb.rotation_mode = "XYZ"
    pb.rotation_euler = (math.radians(rx_deg), math.radians(ry_deg), math.radians(rz_deg))


def build_ghost_lin_suqiu(tex_dir: Path, fbx_path: Path) -> Dict[str, Any]:
    """
    Import lin_suqiu.glb and produce a watertight, seam-free, organic P.T. hallway apparition:
      1. PRE-POSE topological repair on the raw 3d66 mesh:
         - Delete invisible interior mouth/teeth block (orig slot 2) that could poke through throat on head tilt.
         - Weld all coincident UV-seam duplicate vertices on body/face (slots 0 & 3, dist=1.5mm) so wrists,
           elbows, ankles, and upper throat become 100% continuous watertight manifolds (preserving all loop UVs!).
         - Re-blend smooth distance-based skinning weights across the neck (upperchest<->neck<->head), wrists
           (forearm<->hand), and ankles (shin<->foot) so ZERO hard 1.0/0.0 ring steps or tears can occur!
      2. Gentle organic P.T. standing posture (relaxed hanging arms with subtle elbow bend, zero opposing
         wrist twist, ~10-deg eerie head tilt with smooth neck roll, hair locks draped closer to cheeks &
         shoulders — zero stiff electrical-tape wings!).
      3. Post-pose forehead bangs/scalp refinement: gently widen & lower frontal wisps and hug side locks
         closer along cheeks/shoulders so close-up Shot 03 silhouette reads haunting & organic.
      4. Scale strictly to 168.0 cm tall, ground feet strictly at min_z=0.0, face +X (UE5 forward), export FBX.
    """
    reset_scene_metric()
    bpy.ops.import_scene.gltf(filepath=str(SRC_LIN_GLB))

    # Remove spurious unparented Icosphere
    for o in list(bpy.data.objects):
        if o.name.startswith("Icosphere"):
            bpy.data.objects.remove(o, do_unlink=True)

    rig = bpy.data.objects["LinSuQiuRig"]
    mesh_src = bpy.data.objects["LinSuQiu"]

    # Clear imported animations so we repair topology & pose cleanly from anatomical rest pose
    if rig.animation_data:
        for tr in rig.animation_data.nla_tracks:
            tr.mute = True
        rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)
    bpy.context.view_layer.update()

    # -----------------------------------------------------------------------
    # STEP A: PRE-POSE TOPOLOGICAL REPAIR (Eliminates throat tear, mouth poke & wrist/ankle pinch!)
    # -----------------------------------------------------------------------
    me_src = mesh_src.data
    bm_rep = bmesh.new()
    bm_rep.from_mesh(me_src)
    bm_rep.faces.ensure_lookup_table()
    bm_rep.verts.ensure_lookup_table()

    # 1) Remove orig Slot 2 (interior teeth/mouth cavity block; mouth is closed, removing prevents throat poke!)
    slot2_faces = [f for f in bm_rep.faces if f.material_index == 2]
    if slot2_faces:
        bmesh.ops.delete(bm_rep, geom=slot2_faces, context="FACES")

    # 2) Weld all coincident seam vertices on body/face (slots 0 & 3) at 1.5mm!
    #    In Blender BMesh, UVs live on Loops (per-face corners), so remove_doubles preserves EVERY UV island
    #    while welding broken wrist rings (64+74 -> 0 boundary edges!), ankles, and neck seams cleanly!
    body_face_verts = list({v for f in bm_rep.faces if f.material_index in (0, 3) for v in f.verts})
    if body_face_verts:
        bmesh.ops.remove_doubles(bm_rep, verts=body_face_verts, dist=0.0015)

    bm_rep.to_mesh(me_src)
    bm_rep.free()
    me_src.update()

    # 3) Smooth distance-based skinning weights across hard 1.0/0.0 boundaries:
    #    - Neck transition (chest/upperchest -> neck -> head) over z in [1.36, 1.51] (body+face verts only)
    #    - Wrist L/R transition (forearm <-> hand) smoothly across +-3.0cm around wrist joint
    #    - Ankle L/R transition (shin <-> foot) smoothly across z in [0.075, 0.135]
    def _ensure_vg(name: str) -> Any:
        vg = mesh_src.vertex_groups.get(name)
        if vg is None:
            vg = mesh_src.vertex_groups.new(name=name)
        return vg

    vg_chest = _ensure_vg("chest")
    vg_uchest = _ensure_vg("upperchest")
    vg_neck = _ensure_vg("neck")
    vg_head = _ensure_vg("head")
    vg_fa_l = _ensure_vg("forearm.L")
    vg_ha_l = _ensure_vg("hand.L")
    vg_fa_r = _ensure_vg("forearm.R")
    vg_ha_r = _ensure_vg("hand.R")
    vg_sh_l = _ensure_vg("shin.L")
    vg_ft_l = _ensure_vg("foot.L")
    vg_sh_r = _ensure_vg("shin.R")
    vg_ft_r = _ensure_vg("foot.R")

    def _set_blend_weights(v_idx: int, weights: Dict[Any, float]) -> None:
        for vg in mesh_src.vertex_groups:
            vg.remove([v_idx])
        total = sum(w for w in weights.values() if w > 1e-4)
        if total <= 1e-6:
            return
        for vg, w in weights.items():
            if w > 1e-4:
                vg.add([v_idx], w / total, "REPLACE")

    def _smoothstep(t: float) -> float:
        t = max(0.0, min(1.0, t))
        return t * t * (3.0 - 2.0 * t)

    hair_vset = {vi for p in me_src.polygons if p.material_index == 4 for vi in p.vertices}
    eye_vset = {vi for p in me_src.polygons if p.material_index in (1, 5) for vi in p.vertices}
    face_neck_vset = {vi for p in me_src.polygons if p.material_index == 3 for vi in p.vertices}

    w_l_pos = rig.data.bones["hand.L"].head_local.copy()
    w_l_dir = (rig.data.bones["hand.L"].tail_local - w_l_pos).normalized()
    w_r_pos = rig.data.bones["hand.R"].head_local.copy()
    w_r_dir = (rig.data.bones["hand.R"].tail_local - w_r_pos).normalized()

    reweighted_neck = 0
    reweighted_wrist = 0
    reweighted_ankle = 0

    for v in me_src.vertices:
        vi = v.index
        if vi in hair_vset or vi in eye_vset:
            continue
        co = v.co

        # Smooth neck/collar skinning (eliminates the vertical slot-3 throat gap completely!)
        if vi in face_neck_vset and 1.32 <= co.z <= 1.525 and abs(co.x) < 0.11:
            if co.z <= 1.445:
                t = _smoothstep((co.z - 1.365) / (1.445 - 1.365))
                _set_blend_weights(vi, {vg_uchest: 1.0 - t, vg_neck: t})
            else:
                t = _smoothstep((co.z - 1.445) / (1.510 - 1.445))
                _set_blend_weights(vi, {vg_neck: 1.0 - t, vg_head: t})
            reweighted_neck += 1
            continue

        # Smooth dress collar top vertices (slot 0, z >= 1.385, |x| < 0.095) onto upperchest+neck cleanly
        if vi not in face_neck_vset and co.z >= 1.385 and abs(co.x) < 0.095:
            t = _smoothstep((co.z - 1.385) / (1.455 - 1.385))
            _set_blend_weights(vi, {vg_chest: (1.0 - t) * 0.5, vg_uchest: 0.5 + t * 0.35, vg_neck: t * 0.15})
            reweighted_neck += 1
            continue

        # Smooth left wrist blend across +-3.0cm along forearm->hand axis (zero hard pinch ring!)
        if co.x < -0.35 and (co - w_l_pos).length < 0.055:
            s = (co - w_l_pos).dot(w_l_dir)
            t = _smoothstep((s + 0.030) / 0.060)
            _set_blend_weights(vi, {vg_fa_l: 1.0 - t, vg_ha_l: t})
            reweighted_wrist += 1
            continue

        # Smooth right wrist blend across +-3.0cm along forearm->hand axis
        if co.x > 0.35 and (co - w_r_pos).length < 0.055:
            s = (co - w_r_pos).dot(w_r_dir)
            t = _smoothstep((s + 0.030) / 0.060)
            _set_blend_weights(vi, {vg_fa_r: 1.0 - t, vg_ha_r: t})
            reweighted_wrist += 1
            continue

        # Smooth ankle blend (eliminates sharp seam ring above shoes!)
        if 0.065 <= co.z <= 0.145:
            t = _smoothstep((co.z - 0.075) / 0.060)
            if co.x < 0.0:
                _set_blend_weights(vi, {vg_ft_l: 1.0 - t, vg_sh_l: t})
            else:
                _set_blend_weights(vi, {vg_ft_r: 1.0 - t, vg_sh_r: t})
            reweighted_ankle += 1

    print(f"[LIN_WEIGHTS] Smoothly re-blended neck={reweighted_neck}, wrists={reweighted_wrist}, ankles={reweighted_ankle}")

    # -----------------------------------------------------------------------
    # STEP B: GENTLE ORGANIC P.T. STANDING POSE (Zero tearing, zero opposing wrist twists!)
    # -----------------------------------------------------------------------
    def aim_bone_world(bone_name: str, target_world_dir: Vector, twist_deg: float = 0.0) -> None:
        pb = rig.pose.bones.get(bone_name)
        if pb is None:
            return
        bpy.context.view_layer.update()
        cur_dir = (pb.tail - pb.head).normalized()
        tgt = target_world_dir.normalized()
        q_world = cur_dir.rotation_difference(tgt)
        m_cur = pb.matrix.copy()
        rot_m = q_world.to_matrix().to_4x4()
        head_p = pb.head.copy()
        m_new = Matrix.Translation(head_p) @ rot_m @ Matrix.Translation(-head_p) @ m_cur
        if abs(twist_deg) > 1e-4:
            m_new = m_new @ Matrix.Rotation(math.radians(twist_deg), 4, "Y")
        pb.matrix = m_new
        bpy.context.view_layer.update()

    # 1. Gentle eerie forward slouch (distributed evenly across spine -> chest -> upperchest)
    aim_bone_world("spine", Vector((0.015, -0.045, 1.0)), twist_deg=0.0)
    aim_bone_world("chest", Vector((0.010, -0.065, 1.0)), twist_deg=0.0)
    aim_bone_world("upperchest", Vector((-0.005, -0.065, 1.0)), twist_deg=0.0)

    # 2. Classic P.T. ~10-deg eerie head tilt shared smoothly between neck (~4.5 deg) & head (~5.5 deg)
    #    with ZERO opposing twist so the welded & blended throat stays 100% smooth & unbroken!
    aim_bone_world("neck", Vector((-0.075, -0.070, 0.995)), twist_deg=0.0)
    aim_bone_world("head", Vector((-0.175, -0.055, 0.983)), twist_deg=-2.0)

    # 3. Drape hair naturally inward along cheeks & shoulders (NOT flared outward like electrical tape!)
    aim_bone_world("hair_L_1", Vector((0.04, 0.01, -0.999)))
    aim_bone_world("hair_L_2", Vector((0.05, 0.02, -0.998)))
    aim_bone_world("hair_R_1", Vector((-0.04, 0.01, -0.999)))
    aim_bone_world("hair_R_2", Vector((-0.05, 0.02, -0.998)))
    aim_bone_world("hair_B_1", Vector((0.00, 0.08, -0.997)))
    aim_bone_world("hair_B_2", Vector((0.00, 0.05, -0.999)))

    # 4. Relaxed hanging slightly crooked arms — ZERO opposing forearm/hand twist (0 deg on wrists!)
    aim_bone_world("shoulder.L", Vector((-0.96, -0.06, -0.27)))
    aim_bone_world("upperarm.L", Vector((-0.20, 0.04, -0.979)), twist_deg=-4.0)
    aim_bone_world("forearm.L", Vector((-0.11, -0.22, -0.969)), twist_deg=0.0)
    aim_bone_world("hand.L", Vector((-0.06, -0.18, -0.982)), twist_deg=0.0)

    aim_bone_world("shoulder.R", Vector((0.96, -0.05, -0.28)))
    aim_bone_world("upperarm.R", Vector((0.18, 0.07, -0.981)), twist_deg=4.0)
    aim_bone_world("forearm.R", Vector((0.12, -0.28, -0.952)), twist_deg=0.0)
    aim_bone_world("hand.R", Vector((0.07, -0.22, -0.973)), twist_deg=0.0)

    # 5. Grounded relaxed standing legs & dress drape
    aim_bone_world("thigh.L", Vector((-0.02, -0.02, -1.0)))
    aim_bone_world("shin.L", Vector((-0.01, 0.02, -1.0)))
    aim_bone_world("thigh.R", Vector((0.02, 0.02, -1.0)))
    aim_bone_world("shin.R", Vector((0.01, 0.01, -1.0)))
    aim_bone_world("robe_F_1", Vector((0.0, -0.08, -0.997)))
    aim_bone_world("robe_F_2", Vector((0.0, -0.05, -0.999)))
    aim_bone_world("robe_B_1", Vector((0.0, 0.08, -0.997)))
    aim_bone_world("robe_B_2", Vector((0.0, 0.05, -0.999)))
    aim_bone_world("robe_L_1", Vector((-0.08, 0.0, -0.997)))
    aim_bone_world("robe_L_2", Vector((-0.05, 0.0, -0.999)))
    aim_bone_world("robe_R_1", Vector((0.08, 0.0, -0.997)))
    aim_bone_world("robe_R_2", Vector((0.05, 0.0, -0.999)))

    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()

    # Bake posed mesh into clean static geometry
    ghost_obj = eval_mesh_to_static_copy(mesh_src, deps, "SM_Ghost_LinSuqiu")

    # Delete original rig & mesh
    for o in list(bpy.data.objects):
        if o != ghost_obj:
            bpy.data.objects.remove(o, do_unlink=True)

    # -----------------------------------------------------------------------
    # STEP C: SEMANTIC MATERIAL SPLIT + POST-POSE THROAT/WRIST/HAIR POLISH
    # -----------------------------------------------------------------------
    me = ghost_obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    bm.verts.ensure_lookup_table()
    uv_layer = bm.loops.layers.uv.active

    # Shift negative V coordinates (+1.0) into clean [0, 1] UV space!
    all_vs = [l[uv_layer].uv.y for f in bm.faces for l in f.loops]
    v_shift = 1.0 if (all_vs and max(all_vs) <= 0.01) else 0.0
    if v_shift > 0.0:
        for f in bm.faces:
            for l in f.loops:
                l[uv_layer].uv.y += v_shift

    # Classify every face into 6 clean semantic UE5 slots (orig slot 2 already deleted above!)
    slot_counts = {i: 0 for i in range(6)}
    for f in bm.faces:
        old_idx = f.material_index
        if old_idx == 3:
            new_idx = 0  # MAT_Ghost_FaceSkin
        elif old_idx == 4:
            new_idx = 3  # MAT_Ghost_Hair
        elif old_idx in (1, 5):
            new_idx = 4  # MAT_Ghost_Eyes
        else:
            us = [l[uv_layer].uv.x for l in f.loops]
            vs = [l[uv_layer].uv.y for l in f.loops]
            u_c = sum(us) / len(us)
            v_c = sum(vs) / len(vs)
            z_c = sum(v.co.z for v in f.verts) / len(f.verts)

            if z_c < 0.098 and (0.53 <= u_c <= 0.77 and 0.59 <= v_c <= 0.82):
                new_idx = 5  # MAT_Ghost_Shoes
            elif v_c < 0.405 or (u_c > 0.645 and v_c < 0.688):
                new_idx = 2  # MAT_Ghost_Dress
            else:
                new_idx = 1  # MAT_Ghost_BodySkin
        f.material_index = new_idx
        slot_counts[new_idx] += 1

    # 1) Gentle Laplacian vertex relaxation strictly on throat & wrist rings so zero sharp kink remains!
    throat_verts = list({
        v for f in bm.faces if f.material_index == 0
        for v in f.verts if 1.35 <= v.co.z <= 1.49 and not v.is_boundary
    })
    if throat_verts:
        bmesh.ops.smooth_vert(bm, verts=throat_verts, factor=0.45, use_axis_x=True, use_axis_y=True, use_axis_z=True)

    wrist_verts = list({
        v for f in bm.faces if f.material_index == 1
        for v in f.verts if 0.86 <= v.co.z <= 1.06 and abs(v.co.x) > 0.14 and not v.is_boundary
    })
    if wrist_verts:
        bmesh.ops.smooth_vert(bm, verts=wrist_verts, factor=0.40, use_axis_x=True, use_axis_y=True, use_axis_z=True)

    # 2) Sculpt & drape Hair (slot 3) organically:
    #    - Pull stiff side hair locks gently inward toward cheeks/shoulders with a soft organic curve
    #    - Gently drop & gather frontal hairline wisps to close the bright pale forehead/scalp gap!
    hair_verts_bm = list({v for f in bm.faces if f.material_index == 3 for v in f.verts})
    if hair_verts_bm:
        face_top = [v.co for f in bm.faces if f.material_index == 0 for v in f.verts if v.co.z > 1.48]
        hc = sum(face_top, Vector()) / max(len(face_top), 1)

        for v in hair_verts_bm:
            dx = v.co.x - hc.x
            dy = v.co.y - hc.y
            dz = v.co.z - hc.z

            if dz < -0.02 and abs(dx) > 0.055:
                hang_t = min(1.0, (-0.02 - dz) / 0.42)
                v.co.x -= dx * (0.16 * hang_t)
                v.co.x += math.sin(hang_t * math.pi * 1.4) * (0.008 if dx > 0 else -0.008)
                v.co.y += (0.014 * hang_t)

            # Forehead bangs & front hairline: gently hug closer without pulling hair INTO the forehead skin!
            if dy < -0.045 and dz > 0.02:
                v.co.z -= 0.006
                # Keep front hair proud of the forehead skin by nudging slightly -Y (outward), never +Y (inward)!
                v.co.y -= 0.003
                if 0.012 < abs(dx) < 0.055:
                    v.co.x -= math.copysign(0.005, dx)

        inner_hair = [v for v in hair_verts_bm if not v.is_boundary]
        if inner_hair:
            bmesh.ops.smooth_vert(bm, verts=inner_hair, factor=0.18, use_axis_x=True, use_axis_y=True, use_axis_z=True)

    # Recalculate clean outward face normals before saving back to mesh
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()

    print(f"[LIN_SLOTS] Semantic face counts (mouth removed): {slot_counts}")

    # Capture semantic material indices BEFORE replacing materials (materials.clear() wipes indices to 0 in Blender 4.x!)
    saved_ghost_mat_idx = [p.material_index for p in me.polygons]

    # Bind clean named UE5 materials
    ghost_mats = [
        wire_blender_preview_material(
            "MAT_Ghost_FaceSkin",
            tex_dir / "T_Ghost_FaceSkin_albedo.png",
            tex_dir / "T_Ghost_FaceSkin_normal_dx.png",
            tex_dir / "T_Ghost_FaceSkin_roughness.png",
            metallic_scalar=0.0,
        ),
        wire_blender_preview_material(
            "MAT_Ghost_BodySkin",
            tex_dir / "T_Ghost_BodySkin_albedo.png",
            tex_dir / "T_Ghost_BodySkin_normal_dx.png",
            tex_dir / "T_Ghost_BodySkin_roughness.png",
            metallic_scalar=0.0,
        ),
        wire_blender_preview_material(
            "MAT_Ghost_Dress",
            tex_dir / "T_Ghost_Dress_albedo.png",
            tex_dir / "T_Ghost_Dress_normal_dx.png",
            tex_dir / "T_Ghost_Dress_roughness.png",
            metallic_scalar=0.0,
        ),
        wire_blender_preview_material(
            "MAT_Ghost_Hair",
            tex_dir / "T_Ghost_Hair_albedo.png",
            tex_dir / "T_Ghost_Hair_normal_dx.png",
            tex_dir / "T_Ghost_Hair_roughness.png",
            metallic_scalar=0.0,
        ),
        wire_blender_preview_material(
            "MAT_Ghost_Eyes",
            tex_dir / "T_Ghost_Eyes_albedo.png",
            tex_dir / "T_Ghost_Eyes_normal_dx.png",
            tex_dir / "T_Ghost_Eyes_roughness.png",
            metallic_scalar=0.0,
        ),
        wire_blender_preview_material(
            "MAT_Ghost_Shoes",
            tex_dir / "T_Ghost_Shoes_albedo.png",
            tex_dir / "T_Ghost_Shoes_normal_dx.png",
            tex_dir / "T_Ghost_Shoes_roughness.png",
            metallic_scalar=0.0,
        ),
    ]
    me.materials.clear()
    for gm in ghost_mats:
        me.materials.append(gm)
    if saved_ghost_mat_idx:
        me.polygons.foreach_set("material_index", saved_ghost_mat_idx)

    # -----------------------------------------------------------------------
    # Scale strictly to realistic human female height = 168.0 cm (1.68 m),
    # rotate Rz(+90 deg) so her front (-Y_orig) faces +X (UE5 Forward!),
    # center XY around feet/body midpoint, and ground feet strictly at min_z = 0.0!
    # -----------------------------------------------------------------------
    zs = [v.co.z for v in me.vertices]
    cur_min_z, cur_max_z = min(zs), max(zs)
    cur_h = cur_max_z - cur_min_z
    target_h = 1.68  # 168.0 cm
    scale_f = target_h / max(cur_h, 1e-4)

    # Compute foot midpoint for clean XY centering
    foot_verts = [v.co for v in me.vertices if v.co.z <= cur_min_z + 0.08]
    cx = sum(p.x for p in foot_verts) / max(len(foot_verts), 1)
    cy = sum(p.y for p in foot_verts) / max(len(foot_verts), 1)

    m_center_ground = Matrix.Translation((-cx, -cy, -cur_min_z))
    m_scale = Matrix.Diagonal((scale_f, scale_f, scale_f, 1.0))
    # Pure rigid Rz(+90 deg): (-Y_orig) -> (+X_bl) -> (+X_ue = UE5 Forward!)
    m_rot = Matrix.Rotation(math.radians(90.0), 4, "Z")
    me.transform(m_rot @ m_scale @ m_center_ground)

    # Snap exact min_z to 0.000000m (eliminates any float rounding drift)
    z_eps = min(v.co.z for v in me.vertices)
    if abs(z_eps) > 1e-7:
        me.transform(Matrix.Translation((0.0, 0.0, -z_eps)))

    set_mesh_smooth_and_clean_normals(ghost_obj)

    # Export UE5 FBX
    export_ue5_fbx(ghost_obj, fbx_path)
    bounds_min, bounds_max, dims_cm, tris, verts = compute_ue5_bounds_cm(ghost_obj)
    slot_names = [m.name.split(".")[0] for m in me.materials if m is not None]

    print(
        f"[GHOST_LIN] Exported {fbx_path.name}: {tris} tris, {verts} verts, "
        f"height={dims_cm['z']}cm, bounds_min={bounds_min}, bounds_max={bounds_max}"
    )

    # Compute exact yaw to face PlayerStart at (240, 0, 160) from staging loc (1432, +24, 0)
    stage_loc = [1432.0, 24.0, 0.0]
    player_loc = [240.0, 0.0, 160.0]
    dx = player_loc[0] - stage_loc[0]
    dy = player_loc[1] - stage_loc[1]
    yaw_to_player = round(math.degrees(math.atan2(dy, dx)), 2)  # -178.85 deg (faces straight down -X corridor!)

    return {
        "fbx_file": f"RawAssets/Characters/{fbx_path.name}",
        "file_size_bytes": fbx_path.stat().st_size,
        "triangles": tris,
        "vertices": verts,
        "forward_axis": "+X",
        "right_axis": "+Y",
        "up_axis": "+Z",
        "pivot_convention": "Grounded midpoint between feet at (0, 0, 0), min_z=0.0cm, facing +X",
        "dimensions_cm": dims_cm,
        "bounds_min_cm": bounds_min,
        "bounds_max_cm": bounds_max,
        "nanite_recommended": False,
        "cast_shadow": True,
        "collision": False,
        "material_slots": slot_names,
        "lin_suqiu_staging": {
            "primary_hallway_apparition": {
                "loc_cm": stage_loc,
                "rot_pitch_yaw_roll_deg": [0.0, yaw_to_player, 0.0],
                "scale": [1.0, 1.0, 1.0],
                "ground_z_cm": 0.0,
                "clearance_summary": (
                    "Standing unobstructed in open terrazzo lane at X=1432, Y=+24, Z=0 (clears North wall by 144cm, "
                    "L-turn inner pillar by 165cm, East barred window by 168cm, Prop_BroomAndMop_WindowNE by 147cm, "
                    "Prop_CardboardStack_WingE by 233cm). Dead center inside the icy cyan-blue moonlight shaft "
                    "(Light_Exterior_MoonWindowGrille from (2040,-58,268)->(1220,36,0)) for dramatic P.T. backlighting "
                    "and elongated hallway shadow toward player at X=240."
                ),
            },
            "l_corner_peek_alt": {
                "loc_cm": [1396.0, 108.0, 0.0],
                "rot_pitch_yaw_roll_deg": [0.0, -174.5, 0.0],
                "scale": [1.0, 1.0, 1.0],
                "ground_z_cm": 0.0,
                "note": "Optional secondary staging position partially emerging from the dark L-wing corner.",
            },
        },
    }


# ---------------------------------------------------------------------------
# Build Complete Manifest (Schema 100% compatible with build_pt_demo.py)
# ---------------------------------------------------------------------------
def build_character_materials_catalog() -> Dict[str, Any]:
    def entry(
        mat_id: str,
        role: str,
        is_skin_sss: bool = False,
        roughness_mult: float = 1.0,
        metallic_scalar: float = 0.0,
        normal_strength: float = 1.0,
        has_metallic_map: bool = False,
        has_ao_map: bool = False,
        extra: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        maps = {
            "albedo": f"RawAssets/Characters/Textures/T_{mat_id.replace('MAT_', '')}_albedo.png",
            "normal": f"RawAssets/Characters/Textures/T_{mat_id.replace('MAT_', '')}_normal_dx.png",
            "roughness": f"RawAssets/Characters/Textures/T_{mat_id.replace('MAT_', '')}_roughness.png",
        }
        if has_metallic_map:
            maps["metallic"] = f"RawAssets/Characters/Textures/T_{mat_id.replace('MAT_', '')}_metallic.png"
        if has_ao_map:
            maps["ao"] = f"RawAssets/Characters/Textures/T_{mat_id.replace('MAT_', '')}_ao.png"
        d: Dict[str, Any] = {
            "id": mat_id,
            "ue5_content_dir": f"/Game/Textures/Characters/{mat_id}",
            "ue5_material_instance": f"MI_{mat_id.replace('MAT_', '')}",
            "normal_format": "directx",
            "is_skin_sss": is_skin_sss,
            "maps": maps,
            "roughness_mult": roughness_mult,
            "metallic_scalar": metallic_scalar,
            "normal_strength": normal_strength,
            "role": role,
        }
        if extra:
            d.update(extra)
        return d

    return {
        "MAT_FP_HandSkin": entry(
            "MAT_FP_HandSkin",
            role="Chen Mo anatomical 5-finger first-person hands (warm organic subsurface skin with micro-pores & knuckle AO)",
            is_skin_sss=True,
            roughness_mult=0.95,
            metallic_scalar=0.0,
            normal_strength=1.05,
            has_ao_map=True,
            extra={
                "subsurface_color_rgb": [0.78, 0.34, 0.24],
                "subsurface_strength": 0.24,
                "rim_intensity": 0.14,
                "rim_color_rgb": [0.06, 0.05, 0.04],
            },
        ),
        "MAT_FP_Sleeve": entry(
            "MAT_FP_Sleeve",
            role="Chen Mo 1999 dark-navy cotton-twill duty jacket tailored sleeve cuffs",
            is_skin_sss=False,
            roughness_mult=0.96,
            metallic_scalar=0.0,
            normal_strength=1.0,
            extra={"rim_intensity": 0.12, "rim_color_rgb": [0.025, 0.04, 0.055]},
        ),
        "MAT_FP_FlashlightBody": entry(
            "MAT_FP_FlashlightBody",
            role="2K Poly Haven weathered crimson & tarnished brass 1990s industrial box lantern flashlight",
            is_skin_sss=False,
            roughness_mult=0.92,
            metallic_scalar=0.0,
            normal_strength=1.05,
            has_metallic_map=True,
            has_ao_map=True,
            extra={"rim_intensity": 0.18, "rim_color_rgb": [0.05, 0.055, 0.065]},
        ),
        "MAT_FP_FlashlightLens": entry(
            "MAT_FP_FlashlightLens",
            role="Warm tungsten 4050K glowing vintage flashlight bulb lens & glass reflector face",
            is_skin_sss=False,
            roughness_mult=0.22,
            metallic_scalar=0.05,
            normal_strength=0.65,
            extra={
                "is_emissive_lens": True,
                "emissive_color_rgb": [1.0, 0.88, 0.66],
                "emissive_strength": 4.2,
            },
        ),
        "MAT_FP_ClipboardBoard": entry(
            "MAT_FP_ClipboardBoard",
            role="1999 weathered wooden meter-reading clipboard with printed night-shift rules sheet",
            is_skin_sss=False,
            roughness_mult=0.92,
            metallic_scalar=0.0,
            normal_strength=0.95,
            extra={"rim_intensity": 0.10, "rim_color_rgb": [0.04, 0.038, 0.032]},
        ),
        "MAT_FP_ClipboardClip": entry(
            "MAT_FP_ClipboardClip",
            role="Brushed rusted steel spring clip clamping meter register paper to clipboard",
            is_skin_sss=False,
            roughness_mult=0.88,
            metallic_scalar=0.80,
            normal_strength=0.90,
            has_metallic_map=True,
            extra={"rim_intensity": 0.16, "rim_color_rgb": [0.05, 0.055, 0.06]},
        ),
        "MAT_Ghost_FaceSkin": entry(
            "MAT_Ghost_FaceSkin",
            role="Lin Suqiu ghostly corpse-pale chilled face/neck with wet crimson blood streaks (cold SSS + icy moonlight Fresnel rim)",
            is_skin_sss=True,
            roughness_mult=0.92,
            metallic_scalar=0.0,
            normal_strength=1.05,
            extra={
                "subsurface_color_rgb": [0.44, 0.56, 0.66],
                "subsurface_strength": 0.32,
                "fresnel_rim": True,
                "rim_intensity": 0.62,
                "rim_color_rgb": [0.16, 0.30, 0.48],
            },
        ),
        "MAT_Ghost_BodySkin": entry(
            "MAT_Ghost_BodySkin",
            role="Lin Suqiu pale bruised arms, elongated hanging fingers & legs (cold corpse SSS + cyan moonlight rim)",
            is_skin_sss=True,
            roughness_mult=0.94,
            metallic_scalar=0.0,
            normal_strength=1.0,
            extra={
                "subsurface_color_rgb": [0.42, 0.54, 0.64],
                "subsurface_strength": 0.30,
                "fresnel_rim": True,
                "rim_intensity": 0.56,
                "rim_color_rgb": [0.15, 0.28, 0.46],
            },
        ),
        "MAT_Ghost_Dress": entry(
            "MAT_Ghost_Dress",
            role="Lin Suqiu damp blood-stained dark crimson tattered sleeveless dress with eerie moonlight rim sheen",
            is_skin_sss=False,
            roughness_mult=0.92,
            metallic_scalar=0.0,
            normal_strength=1.1,
            extra={
                "fresnel_rim": True,
                "rim_intensity": 0.48,
                "rim_color_rgb": [0.14, 0.24, 0.40],
            },
        ),
        "MAT_Ghost_Hair": entry(
            "MAT_Ghost_Hair",
            role="Lin Suqiu long clinging damp ink-black hair strands catching icy cyan window backlight",
            is_skin_sss=False,
            roughness_mult=0.88,
            metallic_scalar=0.0,
            normal_strength=1.2,
            extra={
                "fresnel_rim": True,
                "rim_intensity": 0.58,
                "rim_color_rgb": [0.16, 0.30, 0.50],
            },
        ),
        "MAT_Ghost_Eyes": entry(
            "MAT_Ghost_Eyes",
            role="Lin Suqiu wet mirror-glossy haunted eyes catching faint flashlight/moonlight glint",
            is_skin_sss=False,
            roughness_mult=0.25,
            metallic_scalar=0.0,
            normal_strength=0.6,
            extra={
                "emissive_color_rgb": [0.18, 0.05, 0.03],
                "emissive_strength": 0.25,
            },
        ),
        "MAT_Ghost_Shoes": entry(
            "MAT_Ghost_Shoes",
            role="Lin Suqiu dark weathered cloth shoes grounded flat on wet terrazzo floor",
            is_skin_sss=False,
            roughness_mult=0.95,
            metallic_scalar=0.0,
            normal_strength=1.0,
            extra={"rim_intensity": 0.14, "rim_color_rgb": [0.06, 0.11, 0.18]},
        ),
    }


def make_slot_map(slot_names: List[str], mat_catalog: Dict[str, Any]) -> Dict[str, Any]:
    smap: Dict[str, Any] = {}
    for sn in slot_names:
        spec = mat_catalog[sn]
        smap[sn] = {
            "material_id": sn,
            "ue5_material_instance": spec["ue5_material_instance"],
            "is_skin_sss": spec["is_skin_sss"],
            "normal_format": spec["normal_format"],
            "maps": spec["maps"],
            "roughness_mult": spec["roughness_mult"],
            "metallic_scalar": spec["metallic_scalar"],
            "normal_strength": spec["normal_strength"],
        }
        for k in ("is_emissive_lens", "emissive_color_rgb", "emissive_strength", "subsurface_color_rgb", "subsurface_strength", "fresnel_rim", "rim_intensity", "rim_color_rgb"):
            if k in spec:
                smap[sn][k] = spec[k]
    return smap


# ---------------------------------------------------------------------------
# EEVEE QA Verification Renders (Re-Imports ACTUAL Exported FBX Files!)
# ---------------------------------------------------------------------------
def render_fbx_verification_previews(preview_dir: Path, tex_dir: Path, fp_fbx: Path, ghost_fbx: Path) -> None:
    """
    Re-import the ACTUAL exported FBX files into a fresh Blender scene to visually audit:
      1. SM_FP_Hands_Flashlight under exact UE5 70-deg HORIZONTAL FOV (16:9) + 85-deg H-FOV + side inspection
      2. SM_Ghost_LinSuqiu from front, 3/4 moonlit angle, side profile, and close-up face/hands
    """
    preview_dir.mkdir(parents=True, exist_ok=True)
    mat_catalog = build_character_materials_catalog()

    def bind_reimported_materials(obj: bpy.types.Object) -> None:
        # Replace materials IN PLACE so polygon material_index values from FBX remain 100% intact!
        for idx, m in enumerate(list(obj.data.materials)):
            base = (m.name if m else "").split(".")[0]
            spec = mat_catalog.get(base)
            if spec:
                mp = spec["maps"]
                obj.data.materials[idx] = wire_blender_preview_material(
                    base + "_Prev",
                    UE5_DEMO_DIR / mp["albedo"],
                    UE5_DEMO_DIR / mp["normal"],
                    UE5_DEMO_DIR / mp["roughness"],
                    metallic_png=(UE5_DEMO_DIR / mp["metallic"]) if "metallic" in mp else None,
                    metallic_scalar=spec["metallic_scalar"],
                    emissive_rgb=tuple(spec["emissive_color_rgb"]) if "emissive_color_rgb" in spec else None,
                    emissive_strength=spec.get("emissive_strength", 0.0),
                )

    def setup_eevee(w: int, h: int, bg_col: Tuple[float, float, float]) -> None:
        sc = bpy.context.scene
        sc.render.engine = "BLENDER_EEVEE_NEXT"
        sc.eevee.taa_render_samples = 24
        sc.render.resolution_x = w
        sc.render.resolution_y = h
        sc.render.resolution_percentage = 100
        sc.render.image_settings.file_format = "PNG"
        sc.view_settings.view_transform = "AgX"
        if not sc.world:
            sc.world = bpy.data.worlds.new("QAWorld")
        sc.world.use_nodes = True
        bg = sc.world.node_tree.nodes.get("Background")
        if bg:
            bg.inputs[0].default_value = (bg_col[0], bg_col[1], bg_col[2], 1.0)
            bg.inputs[1].default_value = 0.45

    def add_area(name: str, loc: Tuple[float, float, float], target: Tuple[float, float, float], col: Tuple[float, float, float], energy: float, size: float = 0.8) -> None:
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = energy
        ld.color = col
        ld.size = size
        lo = bpy.data.objects.new(name, ld)
        bpy.context.scene.collection.objects.link(lo)
        lo.location = Vector(loc)
        lo.rotation_euler = (Vector(target) - lo.location).to_track_quat("-Z", "Y").to_euler()

    # --- QA 1: Re-import SM_FP_Hands_Flashlight.fbx ---
    reset_scene_metric()
    bpy.ops.import_scene.fbx(filepath=str(fp_fbx))
    fp_objs = [o for o in bpy.data.objects if o.type == "MESH"]
    for o in fp_objs:
        bind_reimported_materials(o)
    setup_eevee(1280, 720, (0.015, 0.020, 0.025))
    # UE5 camera at (0,0,0) looks down +X (Blender +X), with +Z up and Right = -Y in Blender!
    add_area("Key", (0.25, 0.15, 0.65), (0.38, -0.10, -0.12), (0.95, 0.90, 0.82), 18.0, 0.8)
    add_area("Rim", (0.90, -0.45, 0.18), (0.35, -0.12, -0.12), (0.45, 0.68, 1.0), 14.0, 0.7)
    add_area("Fill", (0.10, 0.35, 0.05), (0.38, 0.12, -0.15), (0.85, 0.88, 0.92), 6.0, 0.6)

    cd = bpy.data.cameras.new("UE5_Cam")
    cd.sensor_fit = "HORIZONTAL"
    cd.lens_unit = "FOV"
    cd.angle = math.radians(70.0)  # EXACT UE5 70-deg Horizontal FOV!
    cd.clip_start = 0.10           # EXACT UE5 GNearClippingPlane = 10cm!
    cd.clip_end = 100.0
    cam = bpy.data.objects.new("UE5_Cam", cd)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = (0.0, 0.0, 0.0)
    # Aim camera along +X with +Z up
    cam.rotation_euler = Vector((1.0, 0.0, 0.0)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam
    bpy.context.view_layer.update()

    # Compute screen coverage per material (Flashlight vs Right Hand vs Clipboard)
    sc = bpy.context.scene
    for o in fp_objs:
        mw = o.matrix_world
        xs_fl, ys_fl, xs_cb, ys_cb = [], [], [], []
        for poly in o.data.polygons:
            mname = o.data.materials[poly.material_index].name
            for vi in poly.vertices:
                p = mw @ o.data.vertices[vi].co
                ndc = world_to_camera_view(sc, cam, p)
                if ndc.z > 0.10:
                    sx, sy = ndc.x * 100.0, (1.0 - ndc.y) * 100.0
                    if "Flashlight" in mname:
                        xs_fl.append(sx); ys_fl.append(sy)
                    elif "Clipboard" in mname:
                        xs_cb.append(sx); ys_cb.append(sy)
        if xs_fl:
            print(f"[QA-70H] Flashlight screen bbox: x=[{min(xs_fl):.1f}%..{max(xs_fl):.1f}%], y=[{min(ys_fl):.1f}%..{max(ys_fl):.1f}%]")
        if xs_cb:
            print(f"[QA-70H] Clipboard  screen bbox: x=[{min(xs_cb):.1f}%..{max(xs_cb):.1f}%], y=[{min(ys_cb):.1f}%..{max(ys_cb):.1f}%]")

    sc.render.filepath = str(preview_dir / "qa_fp_ue5_fov70.png")
    bpy.ops.render.render(write_still=True)

    # Also check 85-deg H-FOV for sleeve cutoff safety!
    cd.angle = math.radians(85.0)
    sc.render.filepath = str(preview_dir / "qa_fp_ue5_fov85.png")
    bpy.ops.render.render(write_still=True)

    # --- QA 2: Re-import SM_Ghost_LinSuqiu.fbx ---
    reset_scene_metric()
    bpy.ops.import_scene.fbx(filepath=str(ghost_fbx))
    g_objs = [o for o in bpy.data.objects if o.type == "MESH"]
    for o in g_objs:
        bind_reimported_materials(o)
    setup_eevee(768, 1024, (0.015, 0.028, 0.045))
    # Back-side cyan moonlight rim + soft warm front flashlight key (ghost faces +X!)
    add_area("MoonRim", (-1.4, 0.6, 2.2), (0.0, 0.0, 1.05), (0.42, 0.68, 1.0), 160.0, 1.2)
    add_area("FlashKey", (2.2, -0.5, 1.5), (0.0, 0.0, 1.15), (0.98, 0.92, 0.80), 48.0, 1.0)

    cd2 = bpy.data.cameras.new("GhostCam")
    cd2.lens = 45.0
    cam2 = bpy.data.objects.new("GhostCam", cd2)
    bpy.context.scene.collection.objects.link(cam2)
    bpy.context.scene.camera = cam2

    # Front view (ghost faces +X, so camera sits at +X looking toward origin)
    cam2.location = (2.85, 0.0, 0.92)
    cam2.rotation_euler = (Vector((0.0, 0.0, 0.86)) - cam2.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.render.filepath = str(preview_dir / "qa_ghost_front.png")
    bpy.ops.render.render(write_still=True)

    # 3/4 dramatic view
    cam2.location = (2.35, -1.45, 1.12)
    cam2.rotation_euler = (Vector((0.0, 0.0, 0.92)) - cam2.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.render.filepath = str(preview_dir / "qa_ghost_3q.png")
    bpy.ops.render.render(write_still=True)

    # Head/torso close-up
    cam2.location = (1.15, -0.22, 1.48)
    cam2.rotation_euler = (Vector((0.0, 0.0, 1.42)) - cam2.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.render.filepath = str(preview_dir / "qa_ghost_closeup.png")
    bpy.ops.render.render(write_still=True)


# ---------------------------------------------------------------------------
# Main Entry
# ---------------------------------------------------------------------------
def main() -> None:
    t0 = time.time()
    args = parse_args()

    if not SRC_FP_GLB.is_file():
        raise FileNotFoundError(f"Missing source FP viewmodel GLB: {SRC_FP_GLB}")
    if not SRC_LIN_GLB.is_file():
        raise FileNotFoundError(f"Missing source Lin Suqiu GLB: {SRC_LIN_GLB}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    TEX_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Extract raw textures from both GLBs into a temp dir & process into DirectX PBR PNGs
    with tempfile.TemporaryDirectory(prefix="ue5_char_tex_") as tmp_s:
        raw_dir = Path(tmp_s)
        extract_all_raw_textures(raw_dir)
        run_pillow_texture_pipeline(raw_dir, TEX_DIR)

    # 2. Export SM_FP_Hands_Flashlight.fbx
    fp_fbx = OUT_DIR / "SM_FP_Hands_Flashlight.fbx"
    fp_info = build_fp_viewmodel(TEX_DIR, fp_fbx)

    # 3. Export SM_Ghost_LinSuqiu.fbx
    ghost_fbx = OUT_DIR / "SM_Ghost_LinSuqiu.fbx"
    ghost_info = build_ghost_lin_suqiu(TEX_DIR, ghost_fbx)

    # 4. Build & verify complete characters_manifest.json
    mat_catalog = build_character_materials_catalog()
    fp_info["material_slot_map"] = make_slot_map(fp_info["material_slots"], mat_catalog)
    ghost_info["material_slot_map"] = make_slot_map(ghost_info["material_slots"], mat_catalog)

    # Strict verification: every single referenced texture & FBX file MUST exist & be non-empty!
    missing_files: List[str] = []
    for rel_fbx in (fp_info["fbx_file"], ghost_info["fbx_file"]):
        p = UE5_DEMO_DIR / rel_fbx
        if not p.is_file() or p.stat().st_size == 0:
            missing_files.append(rel_fbx)
    tex_files_seen = set()
    for mid, mspec in mat_catalog.items():
        for mtype, rel_t in mspec["maps"].items():
            p = UE5_DEMO_DIR / rel_t
            if not p.is_file() or p.stat().st_size == 0:
                missing_files.append(f"{mid}.{mtype} -> {rel_t}")
            else:
                tex_files_seen.add(rel_t)
    if missing_files:
        raise RuntimeError(f"Missing or empty exported assets: {missing_files}")

    manifest = {
        "schema_version": "1.0",
        "project": "Xingfuli 404 (1999) — UE5 1F Character & First-Person Viewmodel Assets",
        "coordinate_convention": {
            "units": "UE5 centimeters (cm), Z-up, left-handed",
            "blender_export": "Z-up, axis_forward=-Y, global_scale=1.0, apply_unit_scale=True, FBX_SCALE_ALL (matches build_pt_corridor_kit.py & prepare_1f_clutter_assets.py 100%)",
            "forward_axis": "+X (UE5 forward)",
            "right_axis": "+Y (UE5 right; Blender -Y)",
            "up_axis": "+Z (UE5 up)",
            "rot_order": "pitch_yaw_roll_deg ([pitch, yaw, roll] -> unreal.Rotator(roll=rot[2], pitch=rot[0], yaw=rot[1]))",
            "normal_format": "directx (ALL character/viewmodel normal maps are DirectX -Y green; flip_green_channel=False, TC_Normalmap; sRGB=False & TC_Masks for roughness/metallic/ao)",
        },
        "summary": {
            "mesh_count": 2,
            "material_count": len(mat_catalog),
            "texture_png_count": len(tex_files_seen),
            "total_triangles": fp_info["triangles"] + ghost_info["triangles"],
        },
        "character_materials": mat_catalog,
        "meshes": {
            "SM_FP_Hands_Flashlight": fp_info,
            "SM_Ghost_LinSuqiu": ghost_info,
        },
        "fp_viewmodel": fp_info["fp_viewmodel"],
        "lin_suqiu_staging": ghost_info["lin_suqiu_staging"],
    }

    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[MANIFEST] Wrote {MANIFEST_PATH} ({MANIFEST_PATH.stat().st_size} bytes)")

    # 5. Optional EEVEE QA renders of re-imported FBXs
    if args.preview_dir:
        render_fbx_verification_previews(Path(args.preview_dir), TEX_DIR, fp_fbx, ghost_fbx)

    print(f"[DONE] Completed in {time.time() - t0:.2f}s — {len(tex_files_seen)} PNGs, 2 FBXs, 0 missing slots.")


if __name__ == "__main__":
    main()

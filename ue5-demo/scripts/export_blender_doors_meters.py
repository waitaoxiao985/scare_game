#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
Xingfuli 404 (1999) — Headless Blender 4.5.17 Exporter for 1F Real Doors, Fake Resident Doors & Meter Boxes.

Extracts, calibrates, upgrades textures (1K PNG + unpacked Roughness/AO/Metallic + DirectX -Y Normal),
and exports triangulated UE 5.9 FBX meshes from our authentic 1990s Blender scenes:
  - d:\scare_game\art-source\blender\scenes\prop_door_90s.blend
  - d:\scare_game\art-source\blender\scenes\prop_meterbox_90s.blend

Outputs to:
  d:\scare_game\ue5-demo\RawAssets\BlenderProps_1F\
    ├── SM_Blender_Door_Wood_Leaf.fbx     (124x5x238cm, hinge-bottom pivot (0,0,0), leaf +X_ue, front +Y_ue)
    ├── SM_Blender_Door_Iron_Leaf.fbx     (124x5x238cm, hinge-bottom pivot (0,0,0), leaf +X_ue, front +Y_ue,
    │                                      w/ recessed dark 90s frosted wired-glass backing behind upper grille
    │                                      so dead/sealed Resident Doors 103-106 have zero wall bleed)
    ├── SM_Blender_Door_Iron_OpenGrille.fbx (124x5x238cm, exact same pivot/bounds/scale as Iron_Leaf,
    │                                      genuinely see-through upper 3D iron security grille + thin translucent
    │                                      dirty glass slot M_Blender_Door_ClearDirtyGlass for enterable doors!)
    ├── SM_Blender_Door_Iron_Frame.fbx    (matching 90s angle-steel L-frame, exact same hinge-bottom pivot (0,0,0))
    ├── SM_Blender_MeterBox_90s.fbx       (cabinet ~46.4x20.4x58.0cm w/ latch ~21.8cm + wall-flush conduits,
    │                                      back-wall center pivot (0,0,0), front +X_ue matching BP_MeterBox_1F!)
    ├── SM_Blender_MeterBox_Led.fbx       (top-right 10-sided ruby indicator dome for BP_MeterBox_1F StatusLedMesh)
    ├── Textures/*.png                    (1K/512 PNG Albedo sRGB, DirectX Normal -Y, unpacked Roughness/AO/Metallic)
    ├── manifest.json                     (dimensions, tri counts, material bindings, BP/World placement contracts)
    └── preview_verify_1f_props.png       (Eevee Next verification render of exported calibrated meshes)

Run (Windows PowerShell 5.1):
  & "F:\Blender\blender-4.5.17-windows-x64\blender.exe" -b --factory-startup -P "d:\scare_game\ue5-demo\scripts\export_blender_doors_meters.py"
"""

from __future__ import annotations

import json
import math
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector


# ==============================================================================
# 0. PATHS & ARCHITECTURAL TARGET CONTRACTS (MATCHING UE5 1F EXACTLY)
# ==============================================================================
SCRIPT_PATH = Path(__file__).resolve()
UE5_DEMO_DIR = SCRIPT_PATH.parent.parent
REPO_ROOT = UE5_DEMO_DIR.parent

DOOR_BLEND_PATH = REPO_ROOT / "art-source" / "blender" / "scenes" / "prop_door_90s.blend"
METER_BLEND_PATH = REPO_ROOT / "art-source" / "blender" / "scenes" / "prop_meterbox_90s.blend"

OUT_DIR = UE5_DEMO_DIR / "RawAssets" / "BlenderProps_1F"
TEX_DIR = OUT_DIR / "Textures"
MANIFEST_PATH = OUT_DIR / "manifest.json"
PREVIEW_PATH = OUT_DIR / "preview_verify_1f_props.png"

# 1F Door clear opening constants (from build_1f_original_level.py)
TARGET_DOOR_WIDTH_M = 1.24   # 124.0 cm along +X_ue (hinge X=0 -> latch X=124)
TARGET_DOOR_HEIGHT_M = 2.38  # 238.0 cm along +Z_ue (bottom Z=0 -> top Z=238)
# Original prop_door_90s.blend leaf slab spans 1.10m wide x 2.29m tall x 0.05m thick
SRC_DOOR_LEAF_W_M = 1.10
SRC_DOOR_LEAF_H_M = 2.29
SRC_DOOR_LEAF_Z0_M = 0.02
SRC_DOOR_LEAF_YC_M = 0.02    # slab Y in [-0.005, +0.045] -> center 0.02m

# 1F MeterBox target cabinet shell dimensions (matching BP_MeterBox_1F ~46x22x58cm)
# Original prop_meterbox_90s.blend cabinet shell: W=0.80m (X), D=0.268m (Y, +0.13 back .. -0.138 front), H=0.94m (Z)
TARGET_METER_WIDTH_M = 0.464   # 46.4 cm along Y_ue (-23.2 .. +23.2)
TARGET_METER_DEPTH_M = 0.200   # 20.0 cm cabinet shell along +X_ue (~21.8 cm incl. latch handle)
TARGET_METER_HEIGHT_M = 0.580  # 58.0 cm cabinet box along Z_ue (-29.0 .. +29.0)
SRC_METER_CAB_W_M = 0.800
SRC_METER_CAB_D_M = 0.268
SRC_METER_CAB_H_M = 0.940
SRC_METER_BACK_Y_M = 0.130     # back wall plane in Blender

# BP_MeterBox_1F spawns 6.0cm in front of the 18cm-wall inner face
BP_METER_WALL_OFFSET_CM = -6.0


# ==============================================================================
# 1. BLENDER IMAGE -> NUMPY + DIRECTX NORMAL + PILLOW LANCZOS HELPERS
# ==============================================================================
def _image_to_topdown_float(img: bpy.types.Image) -> np.ndarray:
    """Read a packed Blender image into top-down float32 array (H, W, 4) in [0, 1]."""
    w, h = int(img.size[0]), int(img.size[1])
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    # Blender stores row 0 at BOTTOM -> flip vertically to standard top-down image layout
    return px.reshape((h, w, 4))[::-1, :, :].copy()


def _save_topdown_png_via_blender(arr_topdown: np.ndarray, out_path: Path, is_color: bool = True) -> None:
    """Save a top-down float32 [0..1] array (H, W) or (H, W, 3/4) to 8-bit PNG via Blender image API."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if arr_topdown.ndim == 2:
        h, w = arr_topdown.shape
        rgb = np.stack([arr_topdown, arr_topdown, arr_topdown], axis=-1)
    else:
        h, w = arr_topdown.shape[:2]
        rgb = arr_topdown[..., :3]
    # Flip back to Blender bottom-up row order
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(rgb[::-1, :, :], 0.0, 1.0)
    tmp_name = f"_TMP_EXPORT_{out_path.stem}"
    old = bpy.data.images.get(tmp_name)
    if old is not None:
        bpy.data.images.remove(old, do_unlink=True)
    im = bpy.data.images.new(tmp_name, width=w, height=h, alpha=False, float_buffer=False)
    try:
        im.colorspace_settings.name = "sRGB" if is_color else "Non-Color"
    except Exception:
        pass
    im.pixels.foreach_set(rgba.ravel())
    im.filepath_raw = str(out_path)
    im.file_format = "PNG"
    im.save()
    bpy.data.images.remove(im, do_unlink=True)


def _height_topdown_to_normal_dx(height_topdown: np.ndarray, strength: float = 2.4) -> np.ndarray:
    """
    Convert a top-down float32 heightmap [0..1] (row 0 = top) into DirectX (-Y green) tangent normal [0..1].
    Proof: At the TOP of a raised bump, moving down (+row) goes UP the bump -> dh/drow > 0 ->
    OpenGL normal points UP (+V, G>0.5), so DirectX normal (-V) has G < 0.5 => ny_dx = -dh/drow!
    """
    dhdx = (np.roll(height_topdown, -1, axis=1) - np.roll(height_topdown, 1, axis=1)) * 0.5 * strength
    dhdy = (np.roll(height_topdown, -1, axis=0) - np.roll(height_topdown, 1, axis=0)) * 0.5 * strength
    nx = -dhdx
    ny = -dhdy
    nz = np.ones_like(height_topdown, dtype=np.float32)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    return np.stack([
        np.clip(nx * inv_len * 0.5 + 0.5, 0.0, 1.0),
        np.clip(ny * inv_len * 0.5 + 0.5, 0.0, 1.0),
        np.clip(nz * inv_len * 0.5 + 0.5, 0.0, 1.0),
    ], axis=-1).astype(np.float32)


def _gl_normal_to_dx(nrm_topdown: np.ndarray) -> np.ndarray:
    """Convert OpenGL (+Y green) tangent normal [0..1] to UE5 DirectX (-Y green) normal [0..1]."""
    out = nrm_topdown[..., :3].copy()
    out[..., 1] = np.clip(1.0 - out[..., 1], 0.0, 1.0)
    return out


def _fbm_2d(h: int, w: int, seed: int, octaves: int = 4, base_freq: int = 8) -> np.ndarray:
    rng = np.random.default_rng(seed)
    acc = np.zeros((h, w), dtype=np.float32)
    amp = 1.0
    norm = 0.0
    for oct_idx in range(octaves):
        freq = base_freq * (2 ** oct_idx)
        gh = max(2, min(h, freq))
        gw = max(2, min(w, freq))
        grid = rng.random((gh, gw), dtype=np.float32)
        ys = np.linspace(0.0, gh - 1.0001, h, dtype=np.float32)
        xs = np.linspace(0.0, gw - 1.0001, w, dtype=np.float32)
        y0 = np.floor(ys).astype(np.int32)
        x0 = np.floor(xs).astype(np.int32)
        y1 = np.minimum(y0 + 1, gh - 1)
        x1 = np.minimum(x0 + 1, gw - 1)
        fy = (ys - y0)[:, None]
        fx = (xs - x0)[None, :]
        fy = fy * fy * (3.0 - 2.0 * fy)
        fx = fx * fx * (3.0 - 2.0 * fx)
        v00 = grid[y0[:, None], x0[None, :]]
        v10 = grid[y0[:, None], x1[None, :]]
        v01 = grid[y1[:, None], x0[None, :]]
        v11 = grid[y1[:, None], x1[None, :]]
        top = v00 * (1.0 - fx) + v10 * fx
        bot = v01 * (1.0 - fx) + v11 * fx
        acc += (top * (1.0 - fy) + bot * fy) * amp
        norm += amp
        amp *= 0.52
    return np.clip(acc / max(norm, 1e-6), 0.0, 1.0)


def _generate_neutral_and_wired_glass_textures() -> Dict[str, str]:
    """Generate shared 64x64 neutral maps + 1024x1024 dark 1990s frosted wired-glass PBR set."""
    TEX_DIR.mkdir(parents=True, exist_ok=True)
    files: Dict[str, str] = {}

    # Shared neutral 64x64 maps for solid-color M_Arch_Master instances
    white64 = np.ones((64, 64, 3), dtype=np.float32)
    flat_n64 = np.zeros((64, 64, 3), dtype=np.float32)
    flat_n64[..., 0] = 0.5
    flat_n64[..., 1] = 0.5
    flat_n64[..., 2] = 1.0
    _save_topdown_png_via_blender(white64, TEX_DIR / "T_Blender_White_albedo.png", is_color=True)
    _save_topdown_png_via_blender(flat_n64, TEX_DIR / "T_Blender_Flat_normal_dx.png", is_color=False)
    _save_topdown_png_via_blender(white64[..., 0], TEX_DIR / "T_Blender_White_mask.png", is_color=False)
    files["white_albedo"] = "Textures/T_Blender_White_albedo.png"
    files["flat_normal"] = "Textures/T_Blender_Flat_normal_dx.png"
    files["white_mask"] = "Textures/T_Blender_White_mask.png"

    # 1024x1024 Dark 1990s Frosted Wired-Glass (opaque interior backing behind upper iron door grille!)
    # Prevents any wall bleed on Resident Fake Doors 103-106 while making Tool Room door 100% identical.
    S = 1024
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / float(S)
    n_coarse = _fbm_2d(S, S, seed=1999, octaves=5, base_freq=8)
    n_fine = _fbm_2d(S, S, seed=4040, octaves=4, base_freq=42)

    # Subtle internal square wire-mesh embedded inside vintage Chinese wired glass (夹丝毛玻璃)
    grid_freq = 24.0
    gx = np.abs(np.sin(xx * math.pi * grid_freq))
    gy = np.abs(np.sin(yy * math.pi * grid_freq))
    wire_mask = np.clip((0.055 - np.minimum(gx, gy)) / 0.055, 0.0, 1.0) ** 1.4

    # Heavy damp grime clinging along the perimeter & bottom sash edge
    edge_x = np.minimum(xx, 1.0 - xx)
    edge_y = np.minimum(yy, 1.0 - yy)
    edge_d = np.minimum(edge_x, edge_y)
    corner_grime = np.clip((0.14 - edge_d) / 0.14 + (n_coarse - 0.45) * 0.65, 0.0, 1.0)
    bottom_grime = np.clip((yy - 0.72) / 0.28 + (n_coarse - 0.5) * 0.4, 0.0, 1.0)
    grime = np.clip(np.maximum(corner_grime * 0.85, bottom_grime * 0.75), 0.0, 1.0)

    # Dark smoked green-charcoal indoor reflection tone (never bright, never flat black)
    albedo = np.zeros((S, S, 3), dtype=np.float32)
    albedo[..., 0] = 0.032 + 0.022 * n_coarse + 0.014 * wire_mask + 0.028 * grime
    albedo[..., 1] = 0.048 + 0.028 * n_coarse + 0.016 * wire_mask + 0.030 * grime
    albedo[..., 2] = 0.044 + 0.024 * n_coarse + 0.015 * wire_mask + 0.022 * grime
    # Subtle soft interior silhouette depth vignette (darker toward edges behind frame)
    vign = 1.0 - 0.42 * np.clip(np.hypot((xx - 0.5) * 1.35, (yy - 0.5) * 1.35), 0.0, 1.0)
    albedo = np.clip(albedo * (0.65 + 0.35 * vign[..., None]), 0.012, 0.14)

    # Frosted ripple height + embedded wire bulge
    ripple = _fbm_2d(S, S, seed=7788, octaves=4, base_freq=26)
    height = np.clip(0.50 + (ripple - 0.5) * 0.35 + (n_fine - 0.5) * 0.18 + wire_mask * 0.16, 0.0, 1.0)
    normal_dx = _height_topdown_to_normal_dx(height, strength=1.8)

    # Glossy frosted glass center (0.20..0.34) transitioning to matte dusty corners (0.68)
    rough = np.clip(0.22 + n_fine * 0.12 + grime * 0.44 + wire_mask * 0.10, 0.14, 0.86)

    _save_topdown_png_via_blender(albedo, TEX_DIR / "T_Blender_Door_IronGrilleGlass_albedo.png", is_color=True)
    _save_topdown_png_via_blender(normal_dx, TEX_DIR / "T_Blender_Door_IronGrilleGlass_normal_dx.png", is_color=False)
    _save_topdown_png_via_blender(rough, TEX_DIR / "T_Blender_Door_IronGrilleGlass_roughness.png", is_color=False)
    files["iron_glass_albedo"] = "Textures/T_Blender_Door_IronGrilleGlass_albedo.png"
    files["iron_glass_normal"] = "Textures/T_Blender_Door_IronGrilleGlass_normal_dx.png"
    files["iron_glass_roughness"] = "Textures/T_Blender_Door_IronGrilleGlass_roughness.png"
    return files


def _postprocess_upscale_textures(jobs: List[Dict[str, Any]]) -> None:
    """
    Use system Python + Pillow (Lanczos + subtle unsharp mask for text/paint) to upscale
    selected PNGs cleanly to 1K/512 and keep grayscale masks compact. Falls back silently
    if system Python/Pillow is unavailable.
    """
    if not jobs:
        return
    helper_code = r"""
import json, sys
from pathlib import Path
from PIL import Image, ImageFilter

jobs = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
for j in jobs:
    p = Path(j['path'])
    if not p.is_file():
        continue
    tw, th = int(j['w']), int(j['h'])
    mode = j.get('mode', 'RGB')
    im = Image.open(p).convert(mode)
    if im.size != (tw, th):
        im = im.resize((tw, th), Image.Resampling.LANCZOS)
    if j.get('sharpen', False):
        im = im.filter(ImageFilter.UnsharpMask(radius=1.1, percent=65, threshold=2))
    im.save(p, compress_level=4)
print(f"PILLOW_UPSCALE_OK:{len(jobs)}")
"""
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as jf:
        json.dump(jobs, jf)
        jobs_file = jf.name
    try:
        proc = subprocess.run(
            ["python", "-c", helper_code, jobs_file],
            capture_output=True,
            text=True,
            timeout=60,
        )
        if proc.returncode == 0 and "PILLOW_UPSCALE_OK" in (proc.stdout or ""):
            print(f"[TEX] {proc.stdout.strip()}")
        else:
            print(f"[TEX WARN] Pillow upscale fallback ({proc.returncode}): {(proc.stderr or proc.stdout).strip()[:200]}")
    except Exception as exc:
        print(f"[TEX WARN] Pillow upscale skipped: {exc}")
    finally:
        try:
            os.remove(jobs_file)
        except OSError:
            pass


# ==============================================================================
# 2. MESH NORMALIZATION, TRIANGULATION & UE5 FBX EXPORT HELPERS
# ==============================================================================
def _ue5_bounds_cm(obj: bpy.types.Object) -> Tuple[List[float], List[float], List[float], int, int]:
    """Exact UE5 (cm) bounds for Blender export (axis_forward='-Y', axis_up='Z'): (X, -Y, Z)*100."""
    me = obj.data
    me.calc_loop_triangles()
    tris = len(me.loop_triangles)
    verts = len(me.vertices)
    xs = [v.co.x for v in me.vertices]
    ys = [v.co.y for v in me.vertices]
    zs = [v.co.z for v in me.vertices]
    mn = [round(min(xs) * 100.0, 2), round(-max(ys) * 100.0, 2), round(min(zs) * 100.0, 2)]
    mx = [round(max(xs) * 100.0, 2), round(-min(ys) * 100.0, 2), round(max(zs) * 100.0, 2)]
    sz = [round(mx[i] - mn[i], 2) for i in range(3)]
    return mn, mx, sz, tris, verts


def _material_bounds_ue5_cm(obj: bpy.types.Object, slot_name: str) -> Optional[Dict[str, List[float]]]:
    me = obj.data
    mi = next((i for i, m in enumerate(me.materials) if m and m.name == slot_name), None)
    if mi is None:
        return None
    vids = set()
    for p in me.polygons:
        if p.material_index == mi:
            vids.update(p.vertices)
    if not vids:
        return None
    xs = [me.vertices[i].co.x for i in vids]
    ys = [me.vertices[i].co.y for i in vids]
    zs = [me.vertices[i].co.z for i in vids]
    mn = [round(min(xs) * 100.0, 2), round(-max(ys) * 100.0, 2), round(min(zs) * 100.0, 2)]
    mx = [round(max(xs) * 100.0, 2), round(-min(ys) * 100.0, 2), round(max(zs) * 100.0, 2)]
    sz = [round(mx[i] - mn[i], 2) for i in range(3)]
    return {"min_cm": mn, "max_cm": mx, "size_cm": sz}


def _rename_material_slots(obj: bpy.types.Object, slot_rename_map: Dict[str, str]) -> List[str]:
    """Replace each mesh material slot with a clean deterministic material name for UE5 FBX matching."""
    names: List[str] = []
    me = obj.data
    for idx, orig in enumerate(list(me.materials)):
        old_name = orig.name if orig else f"Slot_{idx}"
        new_name = slot_rename_map.get(old_name, old_name)
        mat = bpy.data.materials.get(new_name)
        if mat is None:
            mat = bpy.data.materials.new(name=new_name)
            mat.use_nodes = True
        me.materials[idx] = mat
        names.append(new_name)
    return names


def _ensure_single_uv_and_triangulate(obj: bpy.types.Object) -> None:
    """Guarantee a single clean 'UVMap' and triangulate geometry cleanly for UE5 FBX tangent space."""
    me = obj.data
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    else:
        me.uv_layers[0].name = "UVMap"
        while len(me.uv_layers) > 1:
            me.uv_layers.remove(me.uv_layers[-1])

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    mod = obj.modifiers.new(name="TriangulateUE5", type="TRIANGULATE")
    mod.quad_method = "BEAUTY"
    mod.ngon_method = "BEAUTY"
    bpy.ops.object.modifier_apply(modifier=mod.name)
    me.update()


def _export_single_ue5_fbx(obj: bpy.types.Object, fbx_path: Path) -> None:
    """Export one triangulated StaticMesh with proven UE5 project FBX settings."""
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


def _clone_world_mesh(src_obj: bpy.types.Object, new_name: str) -> bpy.types.Object:
    """Clone a mesh object with its full matrix_world baked into vertices and identity transform."""
    bpy.context.view_layer.update()
    me = src_obj.data.copy()
    me.name = f"{new_name}_Mesh"
    me.transform(src_obj.matrix_world)
    me.update()
    new_obj = bpy.data.objects.new(new_name, me)
    bpy.context.scene.collection.objects.link(new_obj)
    new_obj.matrix_world = Matrix.Identity(4)
    return new_obj


# ==============================================================================
# 3. EXTRACT & EXPORT DOORS (WOOD LEAF, IRON LEAF + WIRED GLASS, IRON FRAME)
# ==============================================================================
def extract_doors(upscale_jobs: List[Dict[str, Any]], shared_files: Dict[str, str]) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Open prop_door_90s.blend, unpack/export textures, calibrate & export Door FBXs."""
    if not DOOR_BLEND_PATH.is_file():
        raise FileNotFoundError(f"Missing door blend source: {DOOR_BLEND_PATH}")

    bpy.ops.wm.open_mainfile(filepath=str(DOOR_BLEND_PATH))
    bpy.context.view_layer.update()

    # --- 3A. Extract & unpack Door textures (ORM -> AO/Roughness/Metallic; GL Normal -> DX Normal) ---
    def _unpack_door_tex(
        bc_name: str,
        orm_name: Optional[str],
        nrm_name: Optional[str],
        prefix: str,
        target_wh: Tuple[int, int],
        has_metallic: bool = False,
        sharpen_bc: bool = True,
    ) -> Dict[str, str]:
        maps: Dict[str, str] = {}
        im_bc = bpy.data.images.get(bc_name)
        if im_bc is not None:
            bc_arr = _image_to_topdown_float(im_bc)[..., :3]
            p_bc = TEX_DIR / f"{prefix}_albedo.png"
            _save_topdown_png_via_blender(bc_arr, p_bc, is_color=True)
            upscale_jobs.append({"path": str(p_bc), "w": target_wh[0], "h": target_wh[1], "mode": "RGB", "sharpen": sharpen_bc})
            maps["albedo"] = f"Textures/{p_bc.name}"

        if orm_name:
            im_orm = bpy.data.images.get(orm_name)
            if im_orm is not None:
                orm_arr = _image_to_topdown_float(im_orm)
                # ORM: R=AO, G=Roughness, B=Metallic
                p_r = TEX_DIR / f"{prefix}_roughness.png"
                _save_topdown_png_via_blender(orm_arr[..., 1], p_r, is_color=False)
                upscale_jobs.append({"path": str(p_r), "w": target_wh[0], "h": target_wh[1], "mode": "L", "sharpen": False})
                maps["roughness"] = f"Textures/{p_r.name}"

                p_ao = TEX_DIR / f"{prefix}_ao.png"
                _save_topdown_png_via_blender(orm_arr[..., 0], p_ao, is_color=False)
                upscale_jobs.append({"path": str(p_ao), "w": target_wh[0], "h": target_wh[1], "mode": "L", "sharpen": False})
                maps["ao"] = f"Textures/{p_ao.name}"

                if has_metallic:
                    p_m = TEX_DIR / f"{prefix}_metallic.png"
                    _save_topdown_png_via_blender(orm_arr[..., 2], p_m, is_color=False)
                    upscale_jobs.append({"path": str(p_m), "w": target_wh[0], "h": target_wh[1], "mode": "L", "sharpen": False})
                    maps["metallic"] = f"Textures/{p_m.name}"

        if nrm_name:
            im_n = bpy.data.images.get(nrm_name)
            if im_n is not None:
                n_dx = _gl_normal_to_dx(_image_to_topdown_float(im_n))
                p_n = TEX_DIR / f"{prefix}_normal_dx.png"
                _save_topdown_png_via_blender(n_dx, p_n, is_color=False)
                upscale_jobs.append({"path": str(p_n), "w": target_wh[0], "h": target_wh[1], "mode": "RGB", "sharpen": False})
                maps["normal"] = f"Textures/{p_n.name}"
        return maps

    wood_maps = _unpack_door_tex("TEX_WoodPaint_BaseColor", "TEX_WoodPaint_ORM", "TEX_WoodPaint_Normal", "T_Blender_Door_WoodPaint", (1024, 1024), has_metallic=False)
    iron_maps = _unpack_door_tex("TEX_IronPaint_BaseColor", "TEX_IronPaint_ORM", "TEX_IronPaint_Normal", "T_Blender_Door_IronPaint", (1024, 1024), has_metallic=True)
    brass_maps = _unpack_door_tex("TEX_Brass_BaseColor", "TEX_Brass_ORM", None, "T_Blender_Door_AgedBrass", (512, 512), has_metallic=True, sharpen_bc=False)
    enamel_maps = _unpack_door_tex("TEX_Enamel_BaseColor", "TEX_Enamel_ORM", None, "T_Blender_Door_EnamelPlate", (512, 256), has_metallic=False, sharpen_bc=True)
    concrete_maps = _unpack_door_tex("TEX_Concrete_BaseColor", "TEX_Concrete_ORM", None, "T_Blender_Door_ConcreteSill", (512, 512), has_metallic=False, sharpen_bc=False)

    # Door material specs for UE5 blender_1f_props.py
    door_materials: Dict[str, Any] = {
        "M_Blender_Door_WoodPaint": {
            "master": "arch",
            "maps": wood_maps,
            "base_tint": [1.0, 1.0, 1.0],
            "tint_strength": 0.0,
            "roughness_mult": 0.94,
            "ao_strength": 0.55,
            "normal_strength": 1.05,
            "metallic": 0.0,
            "rim_intensity": 0.08,
            "rim_color": [0.014, 0.018, 0.020],
            "role": "1990s pig-liver-red mahogany painted wood door with chipped raw-wood bottom & brass wear",
        },
        "M_Blender_Door_IronPaint": {
            "master": "arch",
            "maps": iron_maps,
            "base_tint": [1.0, 1.0, 1.0],
            "tint_strength": 0.0,
            "roughness_mult": 0.92,
            "ao_strength": 0.55,
            "normal_strength": 1.10,
            "metallic": 0.0,
            "rim_intensity": 0.14,
            "rim_color": [0.016, 0.028, 0.026],
            "role": "1990s mottled dark-green anti-rust hammered iron security door with rust drips & tide stains",
        },
        "M_Blender_Door_AgedBrass": {
            "master": "arch",
            "maps": {
                **brass_maps,
                "normal": shared_files["flat_normal"],
            },
            "base_tint": [1.0, 1.0, 1.0],
            "tint_strength": 0.0,
            "roughness_mult": 0.85,
            "ao_strength": 0.0,
            "normal_strength": 0.0,
            "metallic": 0.0,
            "rim_intensity": 0.15,
            "rim_color": [0.028, 0.022, 0.012],
            "role": "Tarnished 1990s solid brass doorknob, lockplate, peephole rim & latch tongue",
        },
        "M_Blender_Door_HingeIron": {
            "master": "arch",
            "maps": {
                "albedo": shared_files["white_albedo"],
                "normal": shared_files["flat_normal"],
                "roughness": shared_files["white_mask"],
            },
            "base_tint": [0.16, 0.155, 0.15],
            "tint_strength": 1.0,
            "roughness_mult": 0.48,
            "ao_strength": 0.0,
            "normal_strength": 0.0,
            "metallic": 0.78,
            "rim_intensity": 0.12,
            "rim_color": [0.015, 0.020, 0.022],
            "role": "Dark forged steel door hinges & lock keyhole plate",
        },
        "M_Blender_Door_IronDark": {
            "master": "arch",
            "maps": {
                "albedo": shared_files["white_albedo"],
                "normal": shared_files["flat_normal"],
                "roughness": shared_files["white_mask"],
            },
            "base_tint": [0.17, 0.18, 0.175],
            "tint_strength": 1.0,
            "roughness_mult": 0.44,
            "ao_strength": 0.0,
            "normal_strength": 0.0,
            "metallic": 0.82,
            "rim_intensity": 0.14,
            "rim_color": [0.016, 0.022, 0.024],
            "role": "Heavy forged dark iron pull handle, lockbox, barrel hinges & padlock hasp",
        },
        "M_Blender_Door_PeepholeGlass": {
            "master": "arch",
            "maps": {
                "albedo": shared_files["white_albedo"],
                "normal": shared_files["flat_normal"],
                "roughness": shared_files["white_mask"],
            },
            "base_tint": [0.02, 0.026, 0.032],
            "tint_strength": 1.0,
            "roughness_mult": 0.06,
            "ao_strength": 0.0,
            "normal_strength": 0.0,
            "metallic": 0.10,
            "rim_intensity": 0.18,
            "rim_color": [0.02, 0.03, 0.04],
            "role": "Dark glossy optical peephole lens on wood apartment doors",
        },
        "M_Blender_Door_EnamelPlate": {
            "master": "arch",
            "maps": {
                **enamel_maps,
                "normal": shared_files["flat_normal"],
            },
            "base_tint": [1.0, 1.0, 1.0],
            "tint_strength": 0.0,
            "roughness_mult": 0.85,
            "ao_strength": 0.0,
            "normal_strength": 0.0,
            "metallic": 0.06,
            "rim_intensity": 0.08,
            "rim_color": [0.012, 0.018, 0.026],
            "role": "Chipped vintage cobalt-blue vitreous enamel door number backing plate",
        },
        "M_Blender_Door_ConcreteSill": {
            "master": "arch",
            "maps": {
                **concrete_maps,
                "normal": shared_files["flat_normal"],
            },
            "base_tint": [1.0, 1.0, 1.0],
            "tint_strength": 0.0,
            "roughness_mult": 0.92,
            "ao_strength": 0.0,
            "normal_strength": 0.0,
            "metallic": 0.0,
            "rim_intensity": 0.0,
            "rim_color": [0.0, 0.0, 0.0],
            "role": "Worn cement threshold sill & frame mortar fill",
        },
        "M_Blender_Door_IronGrilleGlass": {
            "master": "arch",
            "maps": {
                "albedo": shared_files["iron_glass_albedo"],
                "normal": shared_files["iron_glass_normal"],
                "roughness": shared_files["iron_glass_roughness"],
            },
            "base_tint": [1.0, 1.0, 1.0],
            "tint_strength": 0.0,
            "roughness_mult": 0.88,
            "ao_strength": 0.0,
            "normal_strength": 0.95,
            "metallic": 0.08,
            "rim_intensity": 0.22,
            "rim_color": [0.020, 0.038, 0.042],
            "role": "Opaque dark 1990s dusty frosted wired-glass backing behind upper iron security grille (zero wall bleed on sealed/dead doors)",
        },
        "M_Blender_Door_ClearDirtyGlass": {
            "master": "glass",
            "maps": {},
            "glass_tint": [0.06, 0.09, 0.085],
            "glass_specular": 0.58,
            "grime_scale": 0.012,
            "glass_opacity_min": 0.05,
            "glass_opacity_max": 0.12,
            "glass_roughness_min": 0.04,
            "glass_roughness_max": 0.11,
            "rain_sheen_intensity": 0.0,
            "role": "Thin dusty translucent glass behind upper iron grille on enterable iron doors (clear room interior view through real 3D bars)",
        },
    }

    sx = TARGET_DOOR_WIDTH_M / SRC_DOOR_LEAF_W_M   # 1.24 / 1.10 = 1.1272727
    sz = TARGET_DOOR_HEIGHT_M / SRC_DOOR_LEAF_H_M  # 2.38 / 2.29 = 1.0393013
    door_meshes_info: Dict[str, Any] = {}

    # --- 3B. SM_Blender_Door_Wood_Leaf ---
    src_wood = bpy.data.objects["DoorLeaf_Wood"]
    wood_obj = _clone_world_mesh(src_wood, "SM_Blender_Door_Wood_Leaf")
    # Original world hinge-bottom of leaf slab: (-1.90, 0.02, 0.02)
    wood_origin = Vector((-1.90, SRC_DOOR_LEAF_YC_M, SRC_DOOR_LEAF_Z0_M))
    xform_wood = Matrix.Diagonal((sx, 1.0, sz, 1.0)) @ Matrix.Translation(-wood_origin)
    wood_obj.data.transform(xform_wood)
    wood_obj.data.update()

    wood_slots = _rename_material_slots(wood_obj, {
        "MAT_DoorWoodPaint": "M_Blender_Door_WoodPaint",
        "MAT_AgedBrass": "M_Blender_Door_AgedBrass",
        "MAT_HingeIron": "M_Blender_Door_HingeIron",
        "MAT_PeepholeGlass": "M_Blender_Door_PeepholeGlass",
        "MAT_EnamelPlate": "M_Blender_Door_EnamelPlate",
    })
    _ensure_single_uv_and_triangulate(wood_obj)
    wood_fbx = OUT_DIR / "SM_Blender_Door_Wood_Leaf.fbx"
    _export_single_ue5_fbx(wood_obj, wood_fbx)
    mn, mx, sz_cm, tris, verts = _ue5_bounds_cm(wood_obj)
    slab_b = _material_bounds_ue5_cm(wood_obj, "M_Blender_Door_WoodPaint")
    door_meshes_info["SM_Blender_Door_Wood_Leaf"] = {
        "fbx": wood_fbx.name,
        "source": "art-source/blender/scenes/prop_door_90s.blend::DoorLeaf_Wood",
        "role": "1999 painted wooden interior room door leaf (real hinged doors: 101/102/Duty/Washroom)",
        "tris": tris,
        "verts": verts,
        "nanite": False,
        "collision_mode": "simple_box",
        "pivot_contract": "Hinge-side bottom (0, 0, 0); leaf spans +X_ue [0..124cm], thickness Y_ue [-2.5..+2.5cm], height +Z_ue [0..238cm]; corridor front faces +Y_ue; swings into room (-Y_ue) with negative Yaw (OpenDeltaYaw ~ -96.26 deg).",
        "bounds_min_cm": mn,
        "bounds_max_cm": mx,
        "total_size_cm": sz_cm,
        "slab_bounds_cm": slab_b,
        "material_slots": wood_slots,
        "has_builtin_handles": True,
        "bp_relative_location_cm": [0.0, 0.0, 0.0],
        "bp_relative_rotation_pyr": [0.0, 0.0, 0.0],
        "bp_relative_scale": [1.0, 1.0, 1.0],
    }
    print(f"[EXPORT] SM_Blender_Door_Wood_Leaf: tris={tris}, slab={slab_b['size_cm'] if slab_b else sz_cm}, total={sz_cm}")

    # --- 3C. SM_Blender_Door_Iron_Leaf (with recessed opaque dark frosted wired-glass behind grille!) ---
    src_iron = bpy.data.objects["DoorLeaf_Iron"]
    iron_obj = _clone_world_mesh(src_iron, "SM_Blender_Door_Iron_Leaf")

    # Add recessed dark frosted wired-glass backing pane inside upper grille frame BEFORE transform
    # In DoorLeaf_Iron world coords (center X=1.35): grille opening X in [1.35-0.50, 1.35+0.50], Z in [1.30, 2.26],
    # grille bars occupy Y in [0.008, 0.032], rear rail extends to Y=0.045 -> place glass pane Y in [0.033, 0.043]
    glass_mat = bpy.data.materials.get("M_Blender_Door_IronGrilleGlass")
    if glass_mat is None:
        glass_mat = bpy.data.materials.new("M_Blender_Door_IronGrilleGlass")
        glass_mat.use_nodes = True
    iron_obj.data.materials.append(glass_mat)
    glass_mat_idx = len(iron_obj.data.materials) - 1

    bm = bmesh.new()
    bm.from_mesh(iron_obj.data)
    uv_layer = bm.loops.layers.uv.active or bm.loops.layers.uv.new("UVMap")
    gx0, gx1 = 1.35 - 0.503, 1.35 + 0.503
    gy0, gy1 = 0.033, 0.043
    gz0, gz1 = 1.297, 2.263
    g_mat = (
        Matrix.Translation(((gx0 + gx1) * 0.5, (gy0 + gy1) * 0.5, (gz0 + gz1) * 0.5))
        @ Matrix.Diagonal((gx1 - gx0, gy1 - gy0, gz1 - gz0, 1.0))
    )
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=g_mat)
    g_verts = set(ret["verts"])
    g_faces = [f for f in bm.faces if all(v in g_verts for v in f.verts)]
    for f in g_faces:
        f.material_index = glass_mat_idx
        f.smooth = False
        for loop in f.loops:
            co = loop.vert.co
            u = (co.x - gx0) / max(gx1 - gx0, 1e-5)
            v = (co.z - gz0) / max(gz1 - gz0, 1e-5)
            loop[uv_layer].uv = (u, v)
    bmesh.ops.recalc_face_normals(bm, faces=g_faces)
    bm.to_mesh(iron_obj.data)
    bm.free()

    # Original world hinge-bottom of iron leaf slab: (0.80, 0.02, 0.02)
    iron_origin = Vector((0.80, SRC_DOOR_LEAF_YC_M, SRC_DOOR_LEAF_Z0_M))
    xform_iron = Matrix.Diagonal((sx, 1.0, sz, 1.0)) @ Matrix.Translation(-iron_origin)
    iron_obj.data.transform(xform_iron)
    iron_obj.data.update()

    iron_slots = _rename_material_slots(iron_obj, {
        "MAT_DoorIronPaint": "M_Blender_Door_IronPaint",
        "MAT_IronDark": "M_Blender_Door_IronDark",
        "M_Blender_Door_IronGrilleGlass": "M_Blender_Door_IronGrilleGlass",
    })
    _ensure_single_uv_and_triangulate(iron_obj)
    iron_fbx = OUT_DIR / "SM_Blender_Door_Iron_Leaf.fbx"
    _export_single_ue5_fbx(iron_obj, iron_fbx)
    mn, mx, sz_cm, tris, verts = _ue5_bounds_cm(iron_obj)
    slab_b = _material_bounds_ue5_cm(iron_obj, "M_Blender_Door_IronPaint")
    door_meshes_info["SM_Blender_Door_Iron_Leaf"] = {
        "fbx": iron_fbx.name,
        "source": "art-source/blender/scenes/prop_door_90s.blend::DoorLeaf_Iron + frosted wired-glass backing",
        "role": "1999 dark-green rusted security iron door leaf — shared by real Tool Room door (door-1f-tool) AND all 4 fake Resident Doors (103-106) for 100% zero-tell parity!",
        "tris": tris,
        "verts": verts,
        "nanite": False,
        "collision_mode": "simple_box",
        "pivot_contract": "IDENTICAL to SM_Blender_Door_Wood_Leaf: hinge-side bottom (0, 0, 0); leaf spans +X_ue [0..124cm], thickness Y_ue [-2.5..+2.5cm], height +Z_ue [0..238cm]; corridor front faces +Y_ue.",
        "bounds_min_cm": mn,
        "bounds_max_cm": mx,
        "total_size_cm": sz_cm,
        "slab_bounds_cm": slab_b,
        "material_slots": iron_slots,
        "has_builtin_handles": True,
        "bp_relative_location_cm": [0.0, 0.0, 0.0],
        "bp_relative_rotation_pyr": [0.0, 0.0, 0.0],
        "bp_relative_scale": [1.0, 1.0, 1.0],
    }
    print(f"[EXPORT] SM_Blender_Door_Iron_Leaf: tris={tris}, slab={slab_b['size_cm'] if slab_b else sz_cm}, total={sz_cm}")
    iron_leaf_mn, iron_leaf_mx, iron_leaf_slab = mn, mx, slab_b

    # --- 3C-2. SM_Blender_Door_Iron_OpenGrille (enterable variant: real open 3D bars + thin translucent dirty glass!) ---
    open_iron_obj = _clone_world_mesh(src_iron, "SM_Blender_Door_Iron_OpenGrille")

    # Add a single-layer two-sided translucent glass quad recessed behind the 3D iron bars (Y=0.038, behind bars Y<=0.032)
    # Single quad avoids double-layer translucency sorting artifacts while preserving exact outer bounds!
    clear_glass_mat = bpy.data.materials.get("M_Blender_Door_ClearDirtyGlass")
    if clear_glass_mat is None:
        clear_glass_mat = bpy.data.materials.new("M_Blender_Door_ClearDirtyGlass")
        clear_glass_mat.use_nodes = True
    open_iron_obj.data.materials.append(clear_glass_mat)
    clear_glass_idx = len(open_iron_obj.data.materials) - 1

    bm_og = bmesh.new()
    bm_og.from_mesh(open_iron_obj.data)
    uv_og = bm_og.loops.layers.uv.active or bm_og.loops.layers.uv.new("UVMap")
    og_x0, og_x1 = 1.35 - 0.501, 1.35 + 0.501
    og_y = 0.038
    og_z0, og_z1 = 1.299, 2.261
    v00 = bm_og.verts.new((og_x0, og_y, og_z0))
    v10 = bm_og.verts.new((og_x1, og_y, og_z0))
    v11 = bm_og.verts.new((og_x1, og_y, og_z1))
    v01 = bm_og.verts.new((og_x0, og_y, og_z1))
    # Normal faces -Y (corridor front -> +Y_ue); M_Glass_Dirty is two_sided=True so both sides render cleanly!
    f_og = bm_og.faces.new((v00, v10, v11, v01))
    f_og.material_index = clear_glass_idx
    f_og.smooth = False
    for lp, uv_c in zip(f_og.loops, ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))):
        lp[uv_og].uv = uv_c
    bm_og.to_mesh(open_iron_obj.data)
    bm_og.free()

    open_iron_obj.data.transform(xform_iron)
    open_iron_obj.data.update()

    open_iron_slots = _rename_material_slots(open_iron_obj, {
        "MAT_DoorIronPaint": "M_Blender_Door_IronPaint",
        "MAT_IronDark": "M_Blender_Door_IronDark",
        "M_Blender_Door_ClearDirtyGlass": "M_Blender_Door_ClearDirtyGlass",
    })
    _ensure_single_uv_and_triangulate(open_iron_obj)
    open_iron_fbx = OUT_DIR / "SM_Blender_Door_Iron_OpenGrille.fbx"
    _export_single_ue5_fbx(open_iron_obj, open_iron_fbx)
    og_mn, og_mx, og_sz, og_tris, og_verts = _ue5_bounds_cm(open_iron_obj)
    og_slab = _material_bounds_ue5_cm(open_iron_obj, "M_Blender_Door_IronPaint")

    assert og_mn == iron_leaf_mn and og_mx == iron_leaf_mx, (
        f"OpenGrille bounds mismatch vs Iron_Leaf: {og_mn}..{og_mx} vs {iron_leaf_mn}..{iron_leaf_mx}"
    )
    door_meshes_info["SM_Blender_Door_Iron_OpenGrille"] = {
        "fbx": open_iron_fbx.name,
        "source": "art-source/blender/scenes/prop_door_90s.blend::DoorLeaf_Iron + single-layer translucent M_Blender_Door_ClearDirtyGlass",
        "role": "1999 dark-green rusted security iron door leaf with genuinely see-through upper 3D iron grille + thin dusty translucent glass (for enterable rooms: 1F Tool Room, 6F 404, enterable 2F iron doors)",
        "tris": og_tris,
        "verts": og_verts,
        "nanite": False,
        "collision_mode": "simple_box",
        "pivot_contract": "IDENTICAL to SM_Blender_Door_Iron_Leaf: hinge-side bottom (0, 0, 0); leaf spans +X_ue [0..124cm], thickness Y_ue [-2.5..+2.5cm], height +Z_ue [0..238cm]; corridor front faces +Y_ue.",
        "bounds_min_cm": og_mn,
        "bounds_max_cm": og_mx,
        "total_size_cm": og_sz,
        "slab_bounds_cm": og_slab,
        "grille_opening_bounds_cm": {
            "min_cm": [5.52, -1.8, 132.93],
            "max_cm": [118.48, 1.2, 232.91],
        },
        "material_slots": open_iron_slots,
        "has_builtin_handles": True,
        "bp_relative_location_cm": [0.0, 0.0, 0.0],
        "bp_relative_rotation_pyr": [0.0, 0.0, 0.0],
        "bp_relative_scale": [1.0, 1.0, 1.0],
    }
    print(f"[EXPORT] SM_Blender_Door_Iron_OpenGrille: tris={og_tris}, slab={og_slab['size_cm'] if og_slab else og_sz}, total={og_sz}")

    # --- 3D. SM_Blender_Door_Iron_Frame (matching wall-safe angle-steel frame for Resident Fake Doors 103-106) ---
    src_frame = bpy.data.objects["DoorFrame_Iron"]
    frame_obj = _clone_world_mesh(src_frame, "SM_Blender_Door_Iron_Frame")
    # Transform frame using EXACT SAME hinge-bottom origin (0.80, 0.02, 0.02) & X/Z scales,
    # while trimming rear Y_b > 0.050 (behind door leaf) to 0.048 and gently tapering front Y_b < -0.005
    # so the frame mounts flush on any 18cm corridor wall (Y_ue in [-2.8, +10.2] cm) with crisp recessed reveal!
    me_f = frame_obj.data
    for v in me_f.vertices:
        x_new = (v.co.x - 0.80) * sx
        # Compress bottom threshold z <= 0.032 cleanly to [0.0, 0.018]; upper jambs/header align to 2.38m opening
        if v.co.z <= 0.032:
            z_new = max(0.0, (v.co.z / 0.032) * 0.018)
        else:
            z_new = (v.co.z - SRC_DOOR_LEAF_Z0_M) * sz
        # Y relative to leaf center (0.02): leaf occupies [-0.025, +0.025]
        y_rel = v.co.y - SRC_DOOR_LEAF_YC_M
        if y_rel > 0.028:
            # Clamp rear channel cleanly just behind leaf back (+0.028m => Y_ue = -2.8cm)
            y_new = 0.028
        elif y_rel < -0.025:
            # Scale front reveal cleanly by 0.65 so frame projects ~10.2cm into corridor (7.7cm proud of leaf front)
            y_new = -0.025 + (y_rel + 0.025) * 0.65
        else:
            y_new = y_rel
        v.co = Vector((x_new, y_new, z_new))
    me_f.update()

    frame_slots = _rename_material_slots(frame_obj, {
        "MAT_DoorIronPaint": "M_Blender_Door_IronPaint",
        "MAT_ConcreteSill": "M_Blender_Door_ConcreteSill",
        "MAT_IronDark": "M_Blender_Door_IronDark",
    })
    _ensure_single_uv_and_triangulate(frame_obj)
    frame_fbx = OUT_DIR / "SM_Blender_Door_Iron_Frame.fbx"
    _export_single_ue5_fbx(frame_obj, frame_fbx)
    mn, mx, sz_cm, tris, verts = _ue5_bounds_cm(frame_obj)
    door_meshes_info["SM_Blender_Door_Iron_Frame"] = {
        "fbx": frame_fbx.name,
        "source": "art-source/blender/scenes/prop_door_90s.blend::DoorFrame_Iron (wall-flush calibrated)",
        "role": "Companion 1999 bolted angle-steel iron door frame sharing exact hinge-bottom pivot (0,0,0) with SM_Blender_Door_Iron_Leaf (used on Resident Fake Doors 103-106)",
        "tris": tris,
        "verts": verts,
        "nanite": False,
        "collision_mode": "complex_as_simple",
        "pivot_contract": "IDENTICAL to SM_Blender_Door_Iron_Leaf: hinge-side bottom (0, 0, 0); wraps outside [0..124cm] x [0..238cm] clear opening; back sits at Y_ue=-2.8cm (wall flush), front rebate frame projects to Y_ue=+10.2cm.",
        "bounds_min_cm": mn,
        "bounds_max_cm": mx,
        "total_size_cm": sz_cm,
        "material_slots": frame_slots,
    }
    print(f"[EXPORT] SM_Blender_Door_Iron_Frame: tris={tris}, bounds={mn}..{mx}, size={sz_cm}")

    return door_meshes_info, door_materials


# ==============================================================================
# 4. EXTRACT & EXPORT METER BOX (SM_Blender_MeterBox_90s + SM_Blender_MeterBox_Led)
# ==============================================================================
def extract_meterbox(upscale_jobs: List[Dict[str, Any]], shared_files: Dict[str, str]) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Open prop_meterbox_90s.blend, unpack/upgrade textures, orient +X_ue front, back-wall center pivot (0,0,0)."""
    if not METER_BLEND_PATH.is_file():
        raise FileNotFoundError(f"Missing meterbox blend source: {METER_BLEND_PATH}")

    bpy.ops.wm.open_mainfile(filepath=str(METER_BLEND_PATH))
    bpy.context.view_layer.update()

    # --- 4A. Extract & upgrade MeterBox textures (1K PNG + DirectX Normal from Bump) ---
    def _export_img(im_name: str, out_name: str, target_wh: Tuple[int, int], is_color: bool, sharpen: bool = False) -> str:
        im = bpy.data.images.get(im_name)
        if im is None:
            raise KeyError(f"Missing packed image '{im_name}' in {METER_BLEND_PATH}")
        arr = _image_to_topdown_float(im)
        p = TEX_DIR / out_name
        _save_topdown_png_via_blender(arr[..., :3] if is_color else arr[..., 0], p, is_color=is_color)
        upscale_jobs.append({
            "path": str(p),
            "w": target_wh[0],
            "h": target_wh[1],
            "mode": "RGB" if is_color else "L",
            "sharpen": sharpen,
        })
        return f"Textures/{out_name}"

    cab_alb = _export_img("Tex_MeterCab_Albedo", "T_Blender_MeterBox_Cabinet_albedo.png", (1024, 1024), True, sharpen=True)
    cab_rgh = _export_img("Tex_MeterCab_Rough", "T_Blender_MeterBox_Cabinet_roughness.png", (1024, 1024), False)
    # Convert Tex_MeterCab_Bump -> DirectX normal map!
    im_bump = bpy.data.images["Tex_MeterCab_Bump"]
    bump_h = _image_to_topdown_float(im_bump)[..., 0]
    cab_nrm_arr = _height_topdown_to_normal_dx(bump_h, strength=2.6)
    p_cab_n = TEX_DIR / "T_Blender_MeterBox_Cabinet_normal_dx.png"
    _save_topdown_png_via_blender(cab_nrm_arr, p_cab_n, is_color=False)
    upscale_jobs.append({"path": str(p_cab_n), "w": 1024, "h": 1024, "mode": "RGB", "sharpen": False})
    cab_nrm = f"Textures/{p_cab_n.name}"

    galv_alb = _export_img("Tex_GalvPipe_Albedo", "T_Blender_MeterBox_Galv_albedo.png", (1024, 1024), True, sharpen=False)
    im_galv = bpy.data.images["Tex_GalvPipe_Albedo"]
    galv_lum = _image_to_topdown_float(im_galv)[..., :3].mean(axis=-1)
    p_galv_n = TEX_DIR / "T_Blender_MeterBox_Galv_normal_dx.png"
    _save_topdown_png_via_blender(_height_topdown_to_normal_dx(galv_lum, strength=1.4), p_galv_n, is_color=False)
    upscale_jobs.append({"path": str(p_galv_n), "w": 1024, "h": 1024, "mode": "RGB", "sharpen": False})
    p_galv_r = TEX_DIR / "T_Blender_MeterBox_Galv_roughness.png"
    _save_topdown_png_via_blender(np.clip(0.32 + (1.0 - galv_lum) * 0.28, 0.22, 0.62), p_galv_r, is_color=False)
    upscale_jobs.append({"path": str(p_galv_r), "w": 1024, "h": 1024, "mode": "L", "sharpen": False})

    dd862_alb = _export_img("Tex_DD862_FaceAtlas", "T_Blender_MeterBox_DD862Face_albedo.png", (1024, 1024), True, sharpen=True)
    plaque_alb = _export_img("Tex_MeterPlaque_Atlas", "T_Blender_MeterBox_Plaque_albedo.png", (1024, 1024), True, sharpen=True)
    im_plq = bpy.data.images["Tex_MeterPlaque_Atlas"]
    plq_lum = _image_to_topdown_float(im_plq)[..., :3].mean(axis=-1)
    p_plq_n = TEX_DIR / "T_Blender_MeterBox_Plaque_normal_dx.png"
    _save_topdown_png_via_blender(_height_topdown_to_normal_dx(plq_lum, strength=1.1), p_plq_n, is_color=False)
    upscale_jobs.append({"path": str(p_plq_n), "w": 1024, "h": 1024, "mode": "RGB", "sharpen": False})
    p_plq_r = TEX_DIR / "T_Blender_MeterBox_Plaque_roughness.png"
    _save_topdown_png_via_blender(np.clip(0.38 + (1.0 - plq_lum) * 0.36, 0.26, 0.85), p_plq_r, is_color=False)
    upscale_jobs.append({"path": str(p_plq_r), "w": 1024, "h": 1024, "mode": "L", "sharpen": False})

    disc_alb = _export_img("Tex_MeterDisc_Albedo", "T_Blender_MeterBox_Disc_albedo.png", (512, 512), True, sharpen=True)

    def _solid_mat(rgb: List[float], rough: float, metal: float, role: str) -> Dict[str, Any]:
        return {
            "master": "arch",
            "maps": {
                "albedo": shared_files["white_albedo"],
                "normal": shared_files["flat_normal"],
                "roughness": shared_files["white_mask"],
            },
            "base_tint": rgb,
            "tint_strength": 1.0,
            "roughness_mult": rough,
            "ao_strength": 0.0,
            "normal_strength": 0.0,
            "metallic": metal,
            "rim_intensity": 0.06,
            "rim_color": [0.012, 0.016, 0.018],
            "role": role,
        }

    meter_materials: Dict[str, Any] = {
        "M_Blender_MeterBox_Cabinet": {
            "master": "arch",
            "maps": {"albedo": cab_alb, "normal": cab_nrm, "roughness": cab_rgh},
            "base_tint": [1.0, 1.0, 1.0],
            "tint_strength": 0.0,
            "roughness_mult": 0.90,
            "ao_strength": 0.0,
            "normal_strength": 1.0,
            "metallic": 0.36,
            "rim_intensity": 0.14,
            "rim_color": [0.016, 0.028, 0.026],
            "role": "1990s dark gray-green painted steel meter box shell with rusted edges & rain streaks",
        },
        "M_Blender_MeterBox_Galv": {
            "master": "arch",
            "maps": {
                "albedo": galv_alb,
                "normal": f"Textures/{p_galv_n.name}",
                "roughness": f"Textures/{p_galv_r.name}",
            },
            "base_tint": [1.0, 1.0, 1.0],
            "tint_strength": 0.0,
            "roughness_mult": 0.88,
            "ao_strength": 0.0,
            "normal_strength": 0.85,
            "metallic": 0.82,
            "rim_intensity": 0.16,
            "rim_color": [0.022, 0.028, 0.032],
            "role": "Galvanized steel conduit pipes, wall clamps, door hinges & latch handle",
        },
        "M_Blender_MeterBox_Backplate": _solid_mat([0.07, 0.075, 0.072], 0.78, 0.25, "Dark steel interior mounting backplate"),
        "M_Blender_MeterBox_Bakelite": _solid_mat([0.055, 0.052, 0.050], 0.44, 0.04, "Black bakelite DD862 housings & terminal block"),
        "M_Blender_MeterBox_DD862Face": {
            "master": "arch",
            "maps": {
                "albedo": dd862_alb,
                "normal": shared_files["flat_normal"],
                "roughness": shared_files["white_mask"],
            },
            "base_tint": [1.0, 1.0, 1.0],
            "tint_strength": 0.0,
            "roughness_mult": 0.62,
            "ao_strength": 0.0,
            "normal_strength": 0.0,
            "metallic": 0.08,
            "rim_intensity": 0.08,
            "rim_color": [0.02, 0.022, 0.02],
            "role": "Crisp 1990s DD862-4 220V 50Hz mechanical kWh meter dial & nameplate atlas",
        },
        "M_Blender_MeterBox_Porcelain": _solid_mat([0.82, 0.80, 0.75], 0.18, 0.0, "Glazed white RC1A porcelain fuse holders"),
        "M_Blender_MeterBox_Brass": _solid_mat([0.62, 0.46, 0.18], 0.34, 0.88, "Tarnished brass fuse clamps & lead-seal screws"),
        "M_Blender_MeterBox_WireRed": _solid_mat([0.52, 0.075, 0.055], 0.48, 0.04, "Red PVC phase insulated electrical wire"),
        "M_Blender_MeterBox_WireBlue": _solid_mat([0.055, 0.145, 0.34], 0.48, 0.04, "Blue PVC neutral insulated electrical wire"),
        "M_Blender_MeterBox_WireBlack": _solid_mat([0.032, 0.034, 0.038], 0.50, 0.04, "Black PVC main feeder cable"),
        "M_Blender_MeterBox_WireYellow": _solid_mat([0.54, 0.40, 0.08], 0.48, 0.04, "Yellow PVC earth wire"),
        "M_Blender_MeterBox_Glass": {
            "master": "glass",
            "maps": {},
            "glass_tint": [0.14, 0.20, 0.17],
            "glass_opacity_min": 0.10,
            "glass_opacity_max": 0.18,
            "glass_roughness_min": 0.06,
            "glass_roughness_max": 0.14,
            "rain_sheen_intensity": 0.0,
            "role": "Dusty clear indoor viewing window glass & DD862 meter glass covers (translucent)",
        },
        "M_Blender_MeterBox_Disc": {
            "master": "arch",
            "maps": {
                "albedo": disc_alb,
                "normal": shared_files["flat_normal"],
                "roughness": shared_files["white_mask"],
            },
            "base_tint": [1.0, 1.0, 1.0],
            "tint_strength": 0.0,
            "roughness_mult": 0.24,
            "ao_strength": 0.0,
            "normal_strength": 0.0,
            "metallic": 0.88,
            "rim_intensity": 0.12,
            "rim_color": [0.025, 0.025, 0.025],
            "role": "Brushed aluminum spinning kWh disc with black/red marker",
        },
        "M_Blender_MeterBox_Plaque": {
            "master": "arch",
            "maps": {
                "albedo": plaque_alb,
                "normal": f"Textures/{p_plq_n.name}",
                "roughness": f"Textures/{p_plq_r.name}",
            },
            "base_tint": [1.0, 1.0, 1.0],
            "tint_strength": 0.0,
            "roughness_mult": 0.88,
            "ao_strength": 0.0,
            "normal_strength": 0.80,
            "metallic": 0.12,
            "rim_intensity": 0.08,
            "rim_color": [0.02, 0.018, 0.010],
            "role": "Weathered yellow/black '止步 高压危险' high-voltage lightning plaque & inner 404 reading card",
        },
        "M_Blender_MeterBox_Rubber": _solid_mat([0.032, 0.034, 0.034], 0.86, 0.0, "Viewing window black rubber gasket seal"),
        "M_Blender_MeterBox_Led": {
            "master": "emissive",
            "maps": {},
            "emissive_tint": [1.0, 0.08, 0.05],
            "emissive_intensity": 6.5,
            "roughness": 0.14,
            "role": "Top-right ruby warning indicator dome (red default; BP_MeterBox_1F swaps to green DoneLedMat)",
        },
    }

    # --- 4B. Calibration Transform: shift back wall Y=+0.13 -> 0, scale to ~46.4x20x58cm, rotate +90 deg Z ---
    # Proof of rotation Rz(+90 deg) + UE5 FBX export (X_ue=X_b, Y_ue=-Y_b, Z_ue=Z_b):
    #   Blender original front (-Y_b) -> Rz(+90) -> (+X_b) -> UE5 (+X_ue)  [MATCHES BP_MeterBox_1F!]
    #   Blender original back  (+Y_b) -> Rz(+90) -> (-X_b) -> UE5 (-X_ue)  [back sits at X_ue = 0.0!]
    #   Blender viewer's right (+X_b) -> Rz(+90) -> (+Y_b) -> UE5 (-Y_ue)  [UE5 viewer facing -X has Right = -Y_ue -> ZERO MIRRORING!]
    sx = TARGET_METER_WIDTH_M / SRC_METER_CAB_W_M   # 0.464 / 0.800 = 0.5800
    sy = TARGET_METER_DEPTH_M / SRC_METER_CAB_D_M   # 0.200 / 0.268 = 0.7463
    sz = TARGET_METER_HEIGHT_M / SRC_METER_CAB_H_M  # 0.580 / 0.940 = 0.6170

    rot_z90 = Matrix.Rotation(math.radians(90.0), 4, "Z")
    meter_xform = (
        rot_z90
        @ Matrix.Diagonal((sx, sy, sz, 1.0))
        @ Matrix.Translation(Vector((0.0, -SRC_METER_BACK_Y_M, 0.0)))
    )

    # Ensure door is closed before cloning
    door_pivot = bpy.data.objects.get("MeterDoorPivot")
    if door_pivot is not None:
        door_pivot.rotation_euler = (0.0, 0.0, 0.0)
    bpy.context.view_layer.update()

    part_names = [
        "MeterCabinet",
        "MeterCabinet_Glass",
        "MeterDoorPivot",
        "MeterDoor_Glass",
        "MeterDisc_0",
        "MeterDisc_1",
        "MeterDisc_2",
        "MeterDisc_3",
    ]
    clones: List[bpy.types.Object] = []
    for pname in part_names:
        o = bpy.data.objects.get(pname)
        if o is None or o.type != "MESH":
            raise KeyError(f"Missing expected mesh '{pname}' in {METER_BLEND_PATH}")
        c = _clone_world_mesh(o, f"_Tmp_{pname}")
        c.data.transform(meter_xform)
        c.data.update()
        clones.append(c)

    bpy.ops.object.select_all(action="DESELECT")
    for c in clones:
        c.select_set(True)
    bpy.context.view_layer.objects.active = clones[0]
    bpy.ops.object.join()
    meter_obj = bpy.context.view_layer.objects.active
    meter_obj.name = "SM_Blender_MeterBox_90s"

    meter_slot_rename = {
        "Mat_CabinetSteel": "M_Blender_MeterBox_Cabinet",
        "Mat_GalvanizedSteel": "M_Blender_MeterBox_Galv",
        "Mat_InnerBackplate": "M_Blender_MeterBox_Backplate",
        "Mat_BakeliteBlack": "M_Blender_MeterBox_Bakelite",
        "Mat_DD862Face": "M_Blender_MeterBox_DD862Face",
        "Mat_PorcelainFuse": "M_Blender_MeterBox_Porcelain",
        "Mat_TarnishedBrass": "M_Blender_MeterBox_Brass",
        "Mat_wire_red": "M_Blender_MeterBox_WireRed",
        "Mat_wire_blue": "M_Blender_MeterBox_WireBlue",
        "Mat_wire_black": "M_Blender_MeterBox_WireBlack",
        "Mat_wire_yellow": "M_Blender_MeterBox_WireYellow",
        "Mat_DustyGlass": "M_Blender_MeterBox_Glass",
        "Mat_AluminumDisc": "M_Blender_MeterBox_Disc",
        "Mat_HazardPlaque": "M_Blender_MeterBox_Plaque",
        "Mat_RubberGasket": "M_Blender_MeterBox_Rubber",
    }
    meter_slots = _rename_material_slots(meter_obj, meter_slot_rename)
    _ensure_single_uv_and_triangulate(meter_obj)
    meter_fbx = OUT_DIR / "SM_Blender_MeterBox_90s.fbx"
    _export_single_ue5_fbx(meter_obj, meter_fbx)
    mn, mx, sz_cm, tris, verts = _ue5_bounds_cm(meter_obj)
    cab_b = _material_bounds_ue5_cm(meter_obj, "M_Blender_MeterBox_Cabinet")

    # --- 4C. Companion SM_Blender_MeterBox_Led (pivot at dome base (0,0,0), exact offset recorded!) ---
    src_led = bpy.data.objects["MeterLed"]
    led_obj = _clone_world_mesh(src_led, "SM_Blender_MeterBox_Led")
    led_obj.data.transform(meter_xform)
    led_obj.data.update()
    # Compute exact base center of dome in SM_Blender_MeterBox_90s local space BEFORE centering LED to (0,0,0)
    l_xs = [v.co.x for v in led_obj.data.vertices]
    l_ys = [v.co.y for v in led_obj.data.vertices]
    l_zs = [v.co.z for v in led_obj.data.vertices]
    led_base_b = Vector(((min(l_xs) + max(l_xs)) * 0.5, (min(l_ys) + max(l_ys)) * 0.5, min(l_zs)))
    led_offset_ue_cm = [
        round(led_base_b.x * 100.0, 2),
        round(-led_base_b.y * 100.0, 2),
        round(led_base_b.z * 100.0, 2),
    ]
    led_bp_loc_cm = [
        round(BP_METER_WALL_OFFSET_CM + led_offset_ue_cm[0], 2),
        led_offset_ue_cm[1],
        led_offset_ue_cm[2],
    ]
    # Shift LED mesh so its own pivot is at dome base (0,0,0)
    led_obj.data.transform(Matrix.Translation(-led_base_b))
    led_obj.data.update()
    led_slots = _rename_material_slots(led_obj, {"Mat_WarningLedRed": "M_Blender_MeterBox_Led"})
    _ensure_single_uv_and_triangulate(led_obj)
    led_fbx = OUT_DIR / "SM_Blender_MeterBox_Led.fbx"
    _export_single_ue5_fbx(led_obj, led_fbx)
    l_mn, l_mx, l_sz, l_tris, l_verts = _ue5_bounds_cm(led_obj)

    meter_meshes_info: Dict[str, Any] = {
        "SM_Blender_MeterBox_90s": {
            "fbx": meter_fbx.name,
            "source": "art-source/blender/scenes/prop_meterbox_90s.blend::MeterCabinet+Door+Glass+4xDD862+Discs",
            "role": "1999 Chinese power-station iron meter cabinet with viewing window, 4 internal DD862 kWh meters, '止步 高压危险' plaque & wall-flush conduit pipes",
            "tris": tris,
            "verts": verts,
            "nanite": False,
            "collision_mode": "simple_box",
            "pivot_contract": "Back wall-flush center (0, 0, 0); back sits at X_ue=0.0, cabinet & front door face +X_ue [0..~21.8cm], width along Y_ue [-23.2..+23.2cm], cabinet box Z_ue [-29..+29cm] (conduits [-54..+56.5cm]). Exact match with BP_MeterBox_1F (+X front).",
            "bounds_min_cm": mn,
            "bounds_max_cm": mx,
            "total_size_with_conduit_cm": sz_cm,
            "cabinet_box_bounds_cm": cab_b,
            "material_slots": meter_slots,
            "bp_cabinet_relative_location_cm": [BP_METER_WALL_OFFSET_CM, 0.0, 0.0],
            "bp_cabinet_relative_rotation_pyr": [0.0, 0.0, 0.0],
            "bp_cabinet_relative_scale": [1.0, 1.0, 1.0],
            "bp_led_relative_location_cm": led_bp_loc_cm,
            "led_offset_from_cabinet_pivot_cm": led_offset_ue_cm,
            "bp_spark_light_location_cm": [round(BP_METER_WALL_OFFSET_CM + mx[0] + 6.0, 2), 0.0, 6.0],
            "hide_legacy_glass_cube": True,
        },
        "SM_Blender_MeterBox_Led": {
            "fbx": led_fbx.name,
            "source": "art-source/blender/scenes/prop_meterbox_90s.blend::MeterLed",
            "role": "Top-right 10-sided ruby warning indicator dome for BP_MeterBox_1F StatusLedMesh (material slot 0 swaps Red->Green on check)",
            "tris": l_tris,
            "verts": l_verts,
            "nanite": False,
            "collision_mode": "none",
            "pivot_contract": "Dome base center (0, 0, 0); place at bp_led_relative_location_cm inside BP_MeterBox_1F.",
            "bounds_min_cm": l_mn,
            "bounds_max_cm": l_mx,
            "total_size_cm": l_sz,
            "material_slots": led_slots,
            "bp_relative_location_cm": led_bp_loc_cm,
            "bp_relative_scale": [1.0, 1.0, 1.0],
        },
    }
    print(
        f"[EXPORT] SM_Blender_MeterBox_90s: tris={tris}, cab={cab_b['size_cm'] if cab_b else sz_cm}, "
        f"total={sz_cm}, front_max_x={mx[0]}cm, led_bp_loc={led_bp_loc_cm}"
    )
    print(f"[EXPORT] SM_Blender_MeterBox_Led: tris={l_tris}, size={l_sz}")
    return meter_meshes_info, meter_materials


# ==============================================================================
# 5. VERIFICATION RENDER OF THE ACTUAL EXPORTED FBX MESHES (EEVEE NEXT)
# ==============================================================================
def render_verification_sheet(manifest: Dict[str, Any]) -> None:
    """Re-import our freshly exported FBX meshes & 1K PNG textures in a clean scene and render 3-panel verify PNG."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    except TypeError:
        scene.render.engine = "BLENDER_EEVEE"

    # Build preview materials directly from exported PNGs & manifest specs
    mat_specs = manifest["materials"]
    mat_cache: Dict[str, bpy.types.Material] = {}

    def _build_preview_mat(mname: str) -> bpy.types.Material:
        if mname in mat_cache:
            return mat_cache[mname]
        spec = mat_specs.get(mname, {})
        mat = bpy.data.materials.new(name=mname)
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = nt.nodes["Principled BSDF"]
        master = spec.get("master", "arch")
        maps = spec.get("maps", {})

        if master == "glass":
            gt = spec.get("glass_tint", [0.14, 0.20, 0.17])
            bsdf.inputs["Base Color"].default_value = (gt[0], gt[1], gt[2], 1.0)
            bsdf.inputs["Roughness"].default_value = 0.08
            bsdf.inputs["Alpha"].default_value = 0.16
            try:
                mat.surface_render_method = "BLENDED"
            except Exception:
                pass
            mat_cache[mname] = mat
            return mat

        if master == "emissive":
            et = spec.get("emissive_tint", [1.0, 0.08, 0.05])
            bsdf.inputs["Base Color"].default_value = (et[0] * 0.6, et[1] * 0.6, et[2] * 0.6, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.14
            if "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = (et[0], et[1], et[2], 1.0)
                bsdf.inputs["Emission Strength"].default_value = 3.2
            mat_cache[mname] = mat
            return mat

        tint = spec.get("base_tint", [1.0, 1.0, 1.0])
        t_str = float(spec.get("tint_strength", 0.0))
        alb_rel = maps.get("albedo")
        if alb_rel and t_str < 0.99:
            im = bpy.data.images.load(str(OUT_DIR / alb_rel), check_existing=True)
            tn = nt.nodes.new("ShaderNodeTexImage")
            tn.image = im
            nt.links.new(tn.outputs["Color"], bsdf.inputs["Base Color"])
        else:
            bsdf.inputs["Base Color"].default_value = (tint[0], tint[1], tint[2], 1.0)

        rgh_rel = maps.get("roughness")
        if rgh_rel and "White_mask" not in rgh_rel:
            im_r = bpy.data.images.load(str(OUT_DIR / rgh_rel), check_existing=True)
            im_r.colorspace_settings.name = "Non-Color"
            tn_r = nt.nodes.new("ShaderNodeTexImage")
            tn_r.image = im_r
            nt.links.new(tn_r.outputs["Color"], bsdf.inputs["Roughness"])
        else:
            bsdf.inputs["Roughness"].default_value = float(spec.get("roughness_mult", 0.6))

        met_rel = maps.get("metallic")
        if met_rel:
            im_m = bpy.data.images.load(str(OUT_DIR / met_rel), check_existing=True)
            im_m.colorspace_settings.name = "Non-Color"
            tn_m = nt.nodes.new("ShaderNodeTexImage")
            tn_m.image = im_m
            nt.links.new(tn_m.outputs["Color"], bsdf.inputs["Metallic"])
        else:
            bsdf.inputs["Metallic"].default_value = float(spec.get("metallic", 0.0))

        mat_cache[mname] = mat
        return mat

    def _import_fbx(mesh_id: str) -> bpy.types.Object:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.fbx(filepath=str(OUT_DIR / f"{mesh_id}.fbx"))
        added = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
        obj = added[0]
        obj.name = f"PRV_{mesh_id}"
        for idx, m in enumerate(list(obj.data.materials)):
            if m is not None:
                base_n = m.name.split(".")[0]
                obj.data.materials[idx] = _build_preview_mat(base_n)
        return obj

    wood = _import_fbx("SM_Blender_Door_Wood_Leaf")
    iron = _import_fbx("SM_Blender_Door_Iron_Leaf")
    iron_open = _import_fbx("SM_Blender_Door_Iron_OpenGrille")
    frame = _import_fbx("SM_Blender_Door_Iron_Frame")
    meter = _import_fbx("SM_Blender_MeterBox_90s")
    led = _import_fbx("SM_Blender_MeterBox_Led")

    # Place Wood door, opaque Iron_Leaf (+frame), see-through Iron_OpenGrille, and MeterBox+Led side by side
    # Note: FBX re-imported back into Blender has Door front along -Y, MeterBox front along +X -> rotate MeterBox -90 Z so front faces -Y camera!
    wood.location = Vector((-3.20, 0.0, 0.0))
    iron.location = Vector((-1.55, 0.0, 0.0))
    frame.location = Vector((-1.55, 0.0, 0.0))
    iron_open.location = Vector((0.15, 0.0, 0.0))
    meter.location = Vector((2.20, 0.0, 1.48))
    meter.rotation_euler = (0.0, 0.0, math.radians(-90.0))
    led_off = manifest["meshes"]["SM_Blender_MeterBox_90s"]["led_offset_from_cabinet_pivot_cm"]
    # Convert UE5 local cm offset back into Blender rotated meterbox space:
    # In MeterBox Blender local before -90 Z: (x_b, y_b, z_b) = (off_x/100, -off_y/100, off_z/100)
    led.parent = meter
    led.location = Vector((led_off[0] / 100.0, -led_off[1] / 100.0, led_off[2] / 100.0))

    # Bright pale plaster corridor backdrop behind Wood & opaque Iron_Leaf (proving zero bleed through Iron_Leaf),
    # plus a lit warm interior shelving box behind Iron_OpenGrille (proving genuine see-through upper grille!).
    wall_mat = bpy.data.materials.new("PRV_CorridorWall")
    wall_mat.use_nodes = True
    wall_mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.68, 0.66, 0.58, 1.0)
    wall_mat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.88
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-2.0, 0.08, 1.6))
    wall_l = bpy.context.active_object
    wall_l.scale = (4.2, 0.10, 3.4)
    wall_l.data.materials.append(wall_mat)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(2.25, 0.08, 1.6))
    wall_r = bpy.context.active_object
    wall_r.scale = (1.6, 0.10, 3.4)
    wall_r.data.materials.append(wall_mat)

    # Warm lit interior room wall + shelf behind SM_Blender_Door_Iron_OpenGrille (X in [0.15..1.39], Y > 0.5)
    room_mat = bpy.data.materials.new("PRV_LitRoom")
    room_mat.use_nodes = True
    room_bsdf = room_mat.node_tree.nodes["Principled BSDF"]
    room_bsdf.inputs["Base Color"].default_value = (0.78, 0.58, 0.34, 1.0)
    room_bsdf.inputs["Roughness"].default_value = 0.75
    if "Emission Color" in room_bsdf.inputs:
        room_bsdf.inputs["Emission Color"].default_value = (0.95, 0.68, 0.36, 1.0)
        room_bsdf.inputs["Emission Strength"].default_value = 0.55
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.77, 1.25, 1.75))
    room_back = bpy.context.active_object
    room_back.scale = (1.6, 0.08, 2.6)
    room_back.data.materials.append(room_mat)
    shelf_mat = bpy.data.materials.new("PRV_Shelf")
    shelf_mat.use_nodes = True
    shelf_mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.24, 0.16, 0.10, 1.0)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.77, 0.85, 1.78))
    shelf = bpy.context.active_object
    shelf.scale = (1.1, 0.32, 0.06)
    shelf.data.materials.append(shelf_mat)

    floor_mat = bpy.data.materials.new("PRV_Floor")
    floor_mat.use_nodes = True
    floor_mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.24, 0.23, 0.21, 1.0)
    floor_mat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.50
    bpy.ops.mesh.primitive_plane_add(size=10.0, location=(0.0, -1.5, 0.0))
    bpy.context.active_object.data.materials.append(floor_mat)

    world = bpy.data.worlds.new("PRV_World")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.04, 0.05, 0.055, 1.0)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
    scene.world = world

    def _add_light(name: str, loc: Tuple[float, float, float], target: Tuple[float, float, float], energy: float, color: Tuple[float, float, float], size: float) -> None:
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = energy
        ld.color = color
        ld.size = size
        lo = bpy.data.objects.new(name, ld)
        lo.location = Vector(loc)
        lo.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lo)

    _add_light("KeyL", (-1.5, -3.2, 2.5), (-0.5, 0.0, 1.2), 240.0, (1.0, 0.92, 0.80), 2.4)
    _add_light("KeyR", (2.2, -2.8, 2.1), (1.75, 0.0, 1.48), 160.0, (1.0, 0.94, 0.84), 1.4)
    _add_light("Fill", (0.0, -4.0, 1.2), (0.0, 0.0, 1.2), 110.0, (0.72, 0.86, 1.0), 3.6)

    cd = bpy.data.cameras.new("PRV_Cam")
    cam = bpy.data.objects.new("PRV_Cam", cd)
    scene.collection.objects.link(cam)
    scene.camera = cam

    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    try:
        scene.eevee.taa_render_samples = 32
    except Exception:
        pass
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass

    cam.location = Vector((-0.20, -5.85, 1.38))
    cd.lens = 35.0
    cam.rotation_euler = (Vector((-0.20, 0.0, 1.26)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(PREVIEW_PATH)
    bpy.ops.render.render(write_still=True)
    print(f"[PREVIEW] Rendered verification sheet -> {PREVIEW_PATH}")


# ==============================================================================
# 6. MAIN ENTRYPOINT
# ==============================================================================
def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    TEX_DIR.mkdir(parents=True, exist_ok=True)

    shared_files = _generate_neutral_and_wired_glass_textures()
    upscale_jobs: List[Dict[str, Any]] = []

    door_meshes, door_mats = extract_doors(upscale_jobs, shared_files)
    meter_meshes, meter_mats = extract_meterbox(upscale_jobs, shared_files)

    _postprocess_upscale_textures(upscale_jobs)

    all_meshes = {}
    all_meshes.update(door_meshes)
    all_meshes.update(meter_meshes)

    all_mats = {}
    all_mats.update(door_mats)
    all_mats.update(meter_mats)

    manifest = {
        "schemaVersion": 1,
        "blender_export": "Blender 4.5.17 headless, Z-up, axis_forward=-Y, axis_up=Z, FBX_SCALE_ALL (m -> UE5 cm), DirectX (-Y) normals, unpacked R/AO/M grayscale masks",
        "ue5_content_dirs": {
            "meshes": "/Game/Meshes/BlenderProps_1F",
            "textures": "/Game/Textures/BlenderProps_1F",
            "materials": "/Game/Materials/BlenderProps_1F",
        },
        "contracts": {
            "door_leaf": {
                "width_cm": round(TARGET_DOOR_WIDTH_M * 100.0, 1),
                "height_cm": round(TARGET_DOOR_HEIGHT_M * 100.0, 1),
                "thickness_cm": 5.0,
                "pivot": "hinge_bottom_0_0_0",
                "leaf_span_axis": "+X_ue",
                "front_normal_axis": "+Y_ue",
                "swing_open_direction": "-Y_ue (into room via negative Yaw OpenDeltaYaw ~ -96.26 deg)",
                "bp_relative_location_cm": [0.0, 0.0, 0.0],
                "bp_relative_scale": [1.0, 1.0, 1.0],
                "has_builtin_handles": True,
                "wood_mesh_id": "SM_Blender_Door_Wood_Leaf",
                "iron_mesh_id": "SM_Blender_Door_Iron_Leaf",
                "iron_open_grille_mesh_id": "SM_Blender_Door_Iron_OpenGrille",
                "iron_frame_mesh_id": "SM_Blender_Door_Iron_Frame",
            },
            "resident_fake_door": {
                "leaf_mesh_id": "SM_Blender_Door_Iron_Leaf",
                "frame_mesh_id": "SM_Blender_Door_Iron_Frame",
                "wall_standoff_from_inner_face_cm": 2.5,
                "default_wall_cm_offset_from_inner_face_cm": 5.5,
                "plaque_z_cm": 258.0,
                "couplet_lateral_offset_cm": 80.0,
                "fu_z_cm": 92.0,
                "fu_standoff_from_inner_face_cm": 5.6,
                "blackout_indicator_z_cm": 254.0,
                "zero_tell_guarantee": "Uses exact SM_Blender_Door_Iron_Leaf (with opaque dark frosted wired-glass backing behind upper bars) + SM_Blender_Door_Iron_Frame so fake Resident Doors 103-106 are indistinguishable from Tool Room door-1f-tool.",
            },
            "meter_box": {
                "cabinet_mesh_id": "SM_Blender_MeterBox_90s",
                "led_mesh_id": "SM_Blender_MeterBox_Led",
                "cabinet_size_cm": meter_meshes["SM_Blender_MeterBox_90s"]["cabinet_box_bounds_cm"]["size_cm"],
                "pivot": "back_wall_center_0_0_0",
                "front_normal_axis": "+X_ue",
                "bp_cabinet_relative_location_cm": meter_meshes["SM_Blender_MeterBox_90s"]["bp_cabinet_relative_location_cm"],
                "bp_cabinet_relative_scale": [1.0, 1.0, 1.0],
                "bp_led_relative_location_cm": meter_meshes["SM_Blender_MeterBox_90s"]["bp_led_relative_location_cm"],
                "bp_spark_light_location_cm": meter_meshes["SM_Blender_MeterBox_90s"]["bp_spark_light_location_cm"],
                "hide_legacy_glass_cube": True,
            },
        },
        "meshes": all_meshes,
        "materials": all_mats,
    }

    MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[MANIFEST] Wrote {MANIFEST_PATH} ({len(all_meshes)} meshes, {len(all_mats)} materials)")

    render_verification_sheet(manifest)
    print("EXPORT_BLENDER_DOORS_METERS_OK")


if __name__ == "__main__":
    main()

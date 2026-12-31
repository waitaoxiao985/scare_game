r"""
Reproducible Headless Blender 4.5.17 SkeletalMesh & Hair Pipeline for 《幸福里 404 (1999)》:
  Lin Suqiu (`SK_Ghost_LinSuqiu.fbx`, `SM_Ghost_LinSuqiu.fbx`, `lin_suqiu_sk_master.blend`,
  2K `MAT_Ghost_*` DirectX PBR textures + `MAT_Ghost_Hair` masked alpha-card atlas,
  and `lin_suqiu_skeletal_manifest.json`).

READ-ONLY INPUTS (NEVER MODIFIED):
  1. d:\scare_game\ue5-demo\RawAssets\SourceModels\lin_suqiu.glb (35-bone LinSuQiuRig + mesh + 4 actions)
  2. d:\scare_game\build\lin_suqiu_full.glb (2048x2048 source textures 001..005; fallback to lin_suqiu.glb)
  3. d:\scare_game\ue5-demo\RawAssets\ExternalHair\hair01_cc0.zip -> hair/culturalibre_hair_01/ (CC0-1.0)
  4. d:\scare_game\ue5-demo\RawAssets\ExternalHair\hair03_ccby.zip -> hair/punkduck_alpha7_long2/ (CC-BY-4.0)

OUTPUTS:
  - ue5-demo/RawAssets/Characters/work/lin_suqiu_sk_master.blend
  - ue5-demo/RawAssets/Characters/SK_Ghost_LinSuqiu.fbx
  - ue5-demo/RawAssets/Characters/SM_Ghost_LinSuqiu.fbx
  - ue5-demo/RawAssets/Characters/Textures/MAT_Ghost_*/T_MAT_Ghost_*.png
  - ue5-demo/RawAssets/Characters/Textures/T_Ghost_*.png (2K upgraded legacy mirrors)
  - ue5-demo/RawAssets/Characters/lin_suqiu_skeletal_manifest.json

COORDINATE CONVENTION (100% matched to UE5 build_pt_demo.py & prepare_1f_characters.py):
  - Master .blend & SM_Ghost_LinSuqiu.fbx: Blender Metric scale_length = 1.0 (1 m -> 100 cm)
  - SK_Ghost_LinSuqiu.fbx: native FBX centimeters (scale_length = 0.01, EditBones & Mesh scaled 100x with
    identity transforms, apply_unit_scale = True, apply_scale_options = "FBX_SCALE_NONE") -> writes
    GlobalSettings.UnitScaleFactor = 1.0 & Armature Lcl Scaling = (1,1,1) so UE 5.9 FbxMainImport
    bIsBlenderArmatureBone stripping NEVER shrinks skeleton bones 100x!
  - axis_forward = "-Y", axis_up = "Z", bake_space_transform = False
  - Baked character height = 168.0 cm, grounded min_z = 0.0 cm, front facing UE5 +X (Blender +X)
  - Armature object named strictly "Armature" so Blender FBX does NOT inject a dummy wrapper root bone above "root"
  - All normal maps exported in UE5 DirectX (-Y green) tangent space

Usage (Blender 4.5.17 headless):
  F:\Blender\blender-4.5.17-windows-x64\blender.exe -b --factory-startup -P ^
      d:\scare_game\ue5-demo\scripts\prepare_lin_suqiu_skeletal.py -- --qa-dir <dir>
"""

from __future__ import annotations

import argparse
import json
import math
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import bmesh
import bpy
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

REPO_ROOT = Path(r"d:\scare_game")
UE5_DEMO_DIR = REPO_ROOT / "ue5-demo"

SRC_LIN_RIG_GLB = UE5_DEMO_DIR / "RawAssets" / "SourceModels" / "lin_suqiu.glb"
SRC_LIN_2K_GLB = REPO_ROOT / "build" / "lin_suqiu_full.glb"
EXT_HAIR_DIR = UE5_DEMO_DIR / "RawAssets" / "ExternalHair"

OUT_CHAR_DIR = UE5_DEMO_DIR / "RawAssets" / "Characters"
OUT_WORK_DIR = OUT_CHAR_DIR / "work"
OUT_TEX_DIR = OUT_CHAR_DIR / "Textures"
OUT_MASTER_BLEND = OUT_WORK_DIR / "lin_suqiu_sk_master.blend"
OUT_SK_FBX = OUT_CHAR_DIR / "SK_Ghost_LinSuqiu.fbx"
OUT_SM_FBX = OUT_CHAR_DIR / "SM_Ghost_LinSuqiu.fbx"
OUT_MANIFEST = OUT_CHAR_DIR / "lin_suqiu_skeletal_manifest.json"

TARGET_HEIGHT_M = 1.68  # 168.0 cm

HAIR_LAYERS_META = [
    {
        "layer": "base_inner_curtain",
        "style": "culturalibre_hair_01",
        "archive": "hair01_cc0.zip",
        "archive_url": "https://files.makehumancommunity.org/asset_packs/hair01/hair01_cc0.zip",
        "source_url": "http://www.makehumancommunity.org/node/2893",
        "author": "culturalibre (MakeHuman Community)",
        "spdx_license": "CC0-1.0",
        "commercial_ok": True,
        "attribution": (
            '"culturalibre_hair_01" by culturalibre (MakeHuman Community, '
            'http://www.makehumancommunity.org/node/2893), CC0-1.0.'
        ),
    },
    {
        "layer": "outer_wispy_alpha_cards",
        "style": "punkduck_alpha7_long2",
        "archive": "hair03_ccby.zip",
        "archive_url": "https://files.makehumancommunity.org/asset_packs/hair03/hair03_ccby.zip",
        "source_url": "http://www.makehumancommunity.org/node/492",
        "author": "MakeHuman Team (adaptation by punkduck)",
        "spdx_license": "CC-BY-4.0",
        "commercial_ok": True,
        "attribution": (
            '"punkduck_alpha7_long2" by MakeHuman Team, adaptation by punkduck '
            '(MakeHuman Community, http://www.makehumancommunity.org/node/492), '
            'licensed under CC-BY-4.0.'
        ),
    },
]


# ---------------------------------------------------------------------------
# CLI Parsing & Helpers
# ---------------------------------------------------------------------------
def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="Build Lin Suqiu SkeletalMesh, Master Blend, Static Copy & 2K PBR Textures.")
    parser.add_argument("--qa-dir", type=str, default="", help="Optional output directory for BEFORE vs AFTER EEVEE QA renders.")
    parser.add_argument("--skip-static", action="store_true", help="Skip regenerating SM_Ghost_LinSuqiu.fbx.")
    return parser.parse_args(argv)


def reset_scene_metric() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.scale_length = 1.0


def smoothstep(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def ensure_hair_extracted() -> Tuple[Path, Path]:
    """Ensure culturalibre_hair_01 and punkduck_alpha7_long2 are extracted from the local MakeHuman zips."""
    cand_dir = EXT_HAIR_DIR / "candidates"
    specs = [
        ("hair01_cc0.zip", "culturalibre_hair_01"),
        ("hair03_ccby.zip", "punkduck_alpha7_long2"),
    ]
    out_paths: List[Path] = []
    for zname, style in specs:
        sub = cand_dir / style
        if not sub.is_dir() or not list(sub.glob("*.obj")):
            zp = EXT_HAIR_DIR / zname
            if not zp.is_file():
                raise FileNotFoundError(f"Missing MakeHuman hair pack: {zp}")
            sub.mkdir(parents=True, exist_ok=True)
            prefix = f"hair/{style}/"
            with zipfile.ZipFile(zp) as zf:
                for n in zf.namelist():
                    if n.startswith(prefix) and not n.endswith("/"):
                        dst = sub / n[len(prefix) :]
                        dst.parent.mkdir(parents=True, exist_ok=True)
                        dst.write_bytes(zf.read(n))
        out_paths.append(sub)
    return out_paths[0], out_paths[1]


def save_blender_image_png(img: bpy.types.Image, out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()


def extract_lin_source_textures(raw_dir: Path) -> Tuple[str, int]:
    """Extract 001, 003, 004, 005 from 2K build/lin_suqiu_full.glb (fallback to lin_suqiu.glb)."""
    raw_dir.mkdir(parents=True, exist_ok=True)
    src_glb = SRC_LIN_2K_GLB if SRC_LIN_2K_GLB.is_file() else SRC_LIN_RIG_GLB
    reset_scene_metric()
    bpy.ops.import_scene.gltf(filepath=str(src_glb))
    lin_map = {
        "3d66-export-JCI54553844287-001": "lin_eye_001.png",
        "3d66-export-JCI54553844287-003": "lin_mask_003.png",
        "3d66-export-JCI54553844287-004": "lin_face_004.png",
        "3d66-export-JCI54553844287-005": "lin_body_005.png",
    }
    max_res = 0
    for src_name, out_name in lin_map.items():
        img = bpy.data.images.get(src_name)
        if img is None:
            raise RuntimeError(f"Expected image '{src_name}' missing in {src_glb}")
        max_res = max(max_res, int(img.size[0]), int(img.size[1]))
        save_blender_image_png(img, raw_dir / out_name)
    print(f"[EXTRACT] Extracted 4 Lin Suqiu textures (max {max_res}px) from {src_glb.name}")
    return str(src_glb), max_res


# ---------------------------------------------------------------------------
# System-Python Pillow 2K PBR & Hair Atlas Generator (DirectX -Y Normals)
# ---------------------------------------------------------------------------
PILLOW_TEX_SCRIPT = r'''
import shutil
import sys
from pathlib import Path
import numpy as np
from PIL import Image

raw_dir = Path(sys.argv[1])
cult_dir = Path(sys.argv[2])
long2_dir = Path(sys.argv[3])
out_tex_dir = Path(sys.argv[4])
out_tex_dir.mkdir(parents=True, exist_ok=True)


def fbm_2d(w: int, h: int, seed: int = 11, octaves: int = 4, base_freq: int = 16) -> np.ndarray:
    rng = np.random.default_rng(seed)
    acc = np.zeros((h, w), dtype=np.float32)
    amp, norm, freq = 1.0, 0.0, base_freq
    for _ in range(octaves):
        gw, gh = max(2, min(w, freq)), max(2, min(h, freq))
        grid = rng.random((gh, gw), dtype=np.float32)
        up = np.asarray(
            Image.fromarray((grid * 255.0).astype(np.uint8), "L").resize((w, h), Image.Resampling.BICUBIC),
            dtype=np.float32,
        ) / 255.0
        acc += up * amp
        norm += amp
        amp *= 0.52
        freq *= 2
    return np.clip(acc / max(norm, 1e-6), 0.0, 1.0)


def height_to_normal_dx(height: np.ndarray, strength: float = 2.0) -> np.ndarray:
    """Float32 height [0,1] -> uint8 RGB DirectX (-Y green) tangent normal."""
    h = height.astype(np.float32)
    dhdx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5 * strength
    dhdy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5 * strength
    nx, ny, nz = -dhdx, dhdy, np.ones_like(h, dtype=np.float32)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    return np.stack([
        np.clip((nx * inv * 0.5 + 0.5) * 255.0, 0, 255),
        np.clip((ny * inv * 0.5 + 0.5) * 255.0, 0, 255),
        np.clip((nz * inv * 0.5 + 0.5) * 255.0, 0, 255),
    ], axis=-1).astype(np.uint8)


def save_rgb(arr: np.ndarray, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB").save(dst, compress_level=4)


def save_l(arr01: np.ndarray, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(arr01 * 255.0, 0, 255).astype(np.uint8), mode="L").save(dst, compress_level=4)


def write_dual_mat_maps(mat_id: str, albedo: np.ndarray, normal_dx: np.ndarray, rough01: np.ndarray, alpha01=None) -> None:
    """Write BOTH MAT_Ghost_*/T_MAT_Ghost_* (UE5 build_pt_demo.py preferred subfolder) AND legacy T_Ghost_* mirrors."""
    sub = out_tex_dir / mat_id
    sub.mkdir(parents=True, exist_ok=True)
    short = mat_id.replace("MAT_", "")

    p_alb = sub / f"T_{mat_id}_albedo.png"
    p_nrm = sub / f"T_{mat_id}_normal.png"
    p_rgh = sub / f"T_{mat_id}_roughness.png"
    save_rgb(albedo, p_alb)
    save_rgb(normal_dx, p_nrm)
    save_l(rough01, p_rgh)

    shutil.copy2(p_alb, out_tex_dir / f"T_{short}_albedo.png")
    shutil.copy2(p_nrm, out_tex_dir / f"T_{short}_normal_dx.png")
    shutil.copy2(p_rgh, out_tex_dir / f"T_{short}_roughness.png")

    if alpha01 is not None:
        p_alp = sub / f"T_{mat_id}_alpha.png"
        save_l(alpha01, p_alp)
        shutil.copy2(p_alp, out_tex_dir / f"T_{short}_alpha.png")


# =========================================================================
# 1. Upgrade Body / Face / Dress / Eyes / Shoes to native 2K DirectX PBR
# =========================================================================
skin_chill = np.array([0.95, 0.98, 1.03], dtype=np.float32)[None, None, :]

# FaceSkin (2048x2048)
im_face = Image.open(raw_dir / "lin_face_004.png").convert("RGB").resize((2048, 2048), Image.Resampling.LANCZOS)
im_mask = Image.open(raw_dir / "lin_mask_003.png").convert("RGB").resize((2048, 2048), Image.Resampling.LANCZOS)
arr_face = np.asarray(im_face, dtype=np.float32)
blood_mask = np.clip(np.asarray(im_mask, dtype=np.float32)[:, :, 1] / 255.0, 0.0, 1.0)
arr_face_graded = arr_face * (skin_chill * (1.0 - blood_mask[:, :, None]) + 1.0 * blood_mask[:, :, None])
face_lum = np.asarray(im_face.convert("L"), dtype=np.float32) / 255.0
face_pore = fbm_2d(2048, 2048, seed=4051, octaves=5, base_freq=48)
face_nrm = height_to_normal_dx(np.clip(face_lum * 0.45 + face_pore * 0.35 + blood_mask * 0.20, 0.0, 1.0), strength=2.2)
face_rgh = np.clip(0.56 - blood_mask * 0.40 + (face_pore - 0.5) * 0.12, 0.12, 0.82)
write_dual_mat_maps("MAT_Ghost_FaceSkin", arr_face_graded, face_nrm, face_rgh)

# Eyes (1024x1024)
im_eye = Image.open(raw_dir / "lin_eye_001.png").convert("RGB").resize((1024, 1024), Image.Resampling.LANCZOS)
eye_lum = np.asarray(im_eye.convert("L"), dtype=np.float32) / 255.0
write_dual_mat_maps(
    "MAT_Ghost_Eyes",
    np.asarray(im_eye, dtype=np.float32),
    height_to_normal_dx(eye_lum, strength=1.2),
    np.full((512, 512), 0.08, dtype=np.float32),
)

# BodySkin (2048x2048)
im_body = Image.open(raw_dir / "lin_body_005.png").convert("RGB").resize((2048, 2048), Image.Resampling.LANCZOS)
arr_body = np.asarray(im_body, dtype=np.float32)
body_lum = np.asarray(im_body.convert("L"), dtype=np.float32) / 255.0
red_excess = np.clip((arr_body[:, :, 0] - 0.5 * (arr_body[:, :, 1] + arr_body[:, :, 2])) / 85.0, 0.0, 1.0)
arr_body_skin = arr_body * (skin_chill * (1.0 - red_excess[:, :, None]) + 1.0 * red_excess[:, :, None])
body_pore = fbm_2d(2048, 2048, seed=4052, octaves=5, base_freq=40)
body_nrm = height_to_normal_dx(body_lum * 0.50 + body_pore * 0.50, strength=2.2)
body_rgh = np.clip(0.58 - red_excess * 0.34 + (body_pore - 0.5) * 0.14, 0.16, 0.84)
write_dual_mat_maps("MAT_Ghost_BodySkin", arr_body_skin, body_nrm, body_rgh)

# Dress (2048x2048)
arr_dress = np.clip(arr_body * np.array([1.06, 0.94, 0.94], dtype=np.float32)[None, None, :], 0, 255)
cloth_fbm = fbm_2d(2048, 2048, seed=4053, octaves=5, base_freq=32)
cloth_micro = fbm_2d(2048, 2048, seed=4059, octaves=3, base_freq=192)
dress_nrm = height_to_normal_dx(np.clip(body_lum * 0.55 + cloth_fbm * 0.30 + cloth_micro * 0.15, 0.0, 1.0), strength=1.55)
dress_rgh = np.clip(0.86 - (1.0 - body_lum) * 0.26 + (cloth_fbm - 0.5) * 0.10, 0.42, 0.95)
write_dual_mat_maps("MAT_Ghost_Dress", arr_dress, dress_nrm, dress_rgh)

# Shoes (1024x1024)
im_body_1k = im_body.resize((1024, 1024), Image.Resampling.LANCZOS)
shoe_fbm = fbm_2d(1024, 1024, seed=4054, octaves=4, base_freq=24)
write_dual_mat_maps(
    "MAT_Ghost_Shoes",
    np.asarray(im_body_1k, dtype=np.float32) * 0.88,
    height_to_normal_dx(shoe_fbm, strength=1.8),
    np.clip(0.76 + (shoe_fbm - 0.5) * 0.16, 0.55, 0.92),
)

# =========================================================================
# 2. Unified 2048x1024 2-Layer MakeHuman Hair Atlas (MAT_Ghost_Hair)
#    Left half  (U in [0.003..0.497]): culturalibre_hair_01 (CC0 inner curtain)
#    Right half (U in [0.503..0.997]): punkduck_alpha7_long2 (CC-BY outer wispy cards)
# =========================================================================
def build_hair_tile(
    diff_path: Path,
    norm_path: Path | None,
    size: int = 1024,
    alpha_gamma: float = 0.85,
    alpha_boost: float = 1.05,
    seed: int = 4041,
    serrate_tips: bool = False,
):
    from PIL import ImageFilter

    im_d = Image.open(diff_path).convert("RGBA").resize((size, size), Image.Resampling.LANCZOS)
    arr = np.asarray(im_d, dtype=np.float32)
    rgb = arr[..., :3] / 255.0
    alpha = arr[..., 3] / 255.0

    lum = rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114
    mask = alpha > 0.18
    if np.any(mask):
        p10, p94 = np.percentile(lum[mask], 10), np.percentile(lum[mask], 94)
        strand_t = np.clip((lum - p10) / max(p94 - p10, 0.04), 0.0, 1.0)
    else:
        strand_t = lum

    # Deep damp 1990s Asian jet-black / obsidian hair albedo (~40% deeper than charcoal, sRGB 1.5..9.5):
    # Matches the pitch-black horror tone of Lin Suqiu while preserving subtle wet strand depth under lumen lighting!
    micro = fbm_2d(size, size, seed=seed, octaves=4, base_freq=48)
    st_soft = np.clip(strand_t, 0.0, 1.0) ** 1.55
    r = 2.0 + st_soft * 5.6 + (micro - 0.5) * 1.0
    g = 1.9 + st_soft * 5.2 + (micro - 0.5) * 1.0
    b = 2.2 + st_soft * 5.8 + (micro - 0.5) * 1.0
    albedo = np.clip(np.stack([r, g, b], axis=-1), 1.0, 10.5)

    # Crisp grayscale opacity mask (tuned cleanly for UE5 M_Ghost_Hair_Masked OpacityMaskClipValue=0.33)
    alpha_out = np.clip((alpha ** alpha_gamma) * alpha_boost, 0.0, 1.0)

    # For culturalibre_hair_01 (inner curtain): softly feather & serrate the outer/bottom ~15% edge near
    # transparent boundaries into fine wispy hair needles so NO blunt rectangular edge shows over the collarbone!
    if serrate_tips:
        # Compute smooth inward proximity to transparent boundaries (alpha < 0.30) via wide Gaussian blur
        solid_u8 = ((alpha > 0.30).astype(np.uint8) * 255)
        blur_near = np.asarray(
            Image.fromarray(solid_u8, "L").filter(ImageFilter.GaussianBlur(radius=size * 0.022)),
            dtype=np.float32,
        ) / 255.0
        blur_wide = np.asarray(
            Image.fromarray(solid_u8, "L").filter(ImageFilter.GaussianBlur(radius=size * 0.048)),
            dtype=np.float32,
        ) / 255.0
        # Core interior (scalp/crown/mid-shaft far from any alpha border) has blur_wide >= 0.96 -> 100% protected!
        # Tip fringe zone (0..~48px inward from transparent border) gets serrated into fine directional strand wisps!
        edge_zone = np.clip((0.97 - blur_wide) / 0.55, 0.0, 1.0)
        # Fine anisotropic strand teeth aligned vertically + radially to break up any straight bottom contour
        yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
        cx_uv, cy_uv = size * 0.52, size * 0.50  # radial crown center of culturalibre_hair_01's main bell UV
        ang = np.arctan2(yy - cy_uv, xx - cx_uv)
        tooth_rad = (
            0.50
            + 0.28 * np.sin(ang * 92.0 + 0.6)
            + 0.16 * np.sin(ang * 197.0 - 1.3)
            + 0.12 * np.cos(ang * 343.0 + 2.1)
        )
        tooth_vert = (
            0.50
            + 0.30 * np.sin((xx / size) * 260.0 + 0.4)
            + 0.20 * np.cos((xx / size) * 510.0 - 0.9)
        )
        # Lower half of PNG (y > size*0.42) is the radial bell curtain; upper half is vertical strip strands
        is_bell = np.clip((yy - size * 0.38) / (size * 0.08), 0.0, 1.0)
        teeth = tooth_rad * is_bell + tooth_vert * (1.0 - is_bell)
        wisp_field = np.clip(0.55 * strand_t + 0.30 * teeth + 0.15 * micro, 0.0, 1.0)
        # Progressive feathered fade approaching boundary, serrated by fine strand needles
        feather_mult = np.clip((blur_near - 0.22) / 0.52 + (wisp_field - 0.46) * 0.85, 0.0, 1.0)
        alpha_out = alpha_out * (1.0 - edge_zone * (1.0 - feather_mult))
        # Extra crisp feather on the front-collarbone bottom corners (lower-left & lower-right bell edges!)
        # Front bottom UVs sit at U in [0.04..0.24] & [0.84..0.99], V in [0.22..0.52] (row y in [0.48..0.78]*size)
        u_n = xx / size
        v_n = 1.0 - (yy / size)
        front_l_mask = np.clip((0.23 - u_n) / 0.12, 0.0, 1.0) * np.clip((0.50 - v_n) / 0.18, 0.0, 1.0) * np.clip((v_n - 0.18) / 0.10, 0.0, 1.0)
        front_r_mask = np.clip((u_n - 0.85) / 0.12, 0.0, 1.0) * np.clip((0.50 - v_n) / 0.18, 0.0, 1.0) * np.clip((v_n - 0.18) / 0.10, 0.0, 1.0)
        front_corner = np.clip(front_l_mask + front_r_mask, 0.0, 1.0)
        corner_serrate = np.clip((wisp_field - 0.38) * 2.2, 0.0, 1.0)
        alpha_out = alpha_out * (1.0 - front_corner * 0.65 * (1.0 - corner_serrate))
        alpha_out = np.clip(alpha_out, 0.0, 1.0)

    # DirectX (-Y green) tangent normal map
    if norm_path is not None and norm_path.exists():
        im_n = Image.open(norm_path).convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
        narr = np.asarray(im_n, dtype=np.uint8).copy()
        narr[..., 1] = 255 - narr[..., 1]  # OpenGL +Y -> DirectX -Y
        n_h = height_to_normal_dx(strand_t * 0.72 + alpha_out * 0.28, strength=1.5)
        v1 = (narr.astype(np.float32) / 255.0) * 2.0 - 1.0
        v2 = (n_h.astype(np.float32) / 255.0) * 2.0 - 1.0
        vm = v1 * 0.72 + v2 * 0.28
        vm /= np.sqrt(np.sum(vm * vm, axis=-1, keepdims=True) + 1e-8)
        normal_dx = np.clip((vm * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    else:
        normal_dx = height_to_normal_dx(strand_t * 0.68 + alpha_out * 0.32, strength=2.2)

    # Roughness tuned for UE5 M_Ghost_Hair_Masked remap [RoughnessMin=0.26 .. RoughnessMax=0.74]:
    # Values in [0.66 .. 0.98] map to effective roughness [0.58 .. 0.73] -> deep damp jet-black sheen!
    rough01 = np.clip(0.95 - st_soft * 0.26 + (micro - 0.5) * 0.06, 0.64, 0.99)
    return albedo, alpha_out, normal_dx, rough01


a1, m1, n1, r1 = build_hair_tile(
    cult_dir / "diffuse_black.png",
    cult_dir / "normals.png",
    size=1024,
    alpha_gamma=0.92,
    alpha_boost=1.02,
    seed=4061,
    serrate_tips=True,
)
a2, m2, n2, r2 = build_hair_tile(
    long2_dir / "long2_alpha7.png",
    None,
    size=1024,
    alpha_gamma=0.84,
    alpha_boost=1.10,
    seed=4062,
    serrate_tips=False,
)

hair_albedo = np.concatenate([a1, a2], axis=1)
hair_alpha = np.concatenate([m1, m2], axis=1)
hair_normal = np.concatenate([n1, n2], axis=1)
hair_rough = np.concatenate([r1, r2], axis=1)
write_dual_mat_maps("MAT_Ghost_Hair", hair_albedo, hair_normal, hair_rough, alpha01=hair_alpha)

print(f"[PILLOW] Generated all 2K MAT_Ghost_* PBR maps + 2048x1024 MAT_Ghost_Hair masked atlas in {out_tex_dir}")
'''


def run_pillow_texture_generation(raw_dir: Path, cult_dir: Path, long2_dir: Path) -> None:
    script_path = raw_dir / "_gen_lin_2k_textures.py"
    script_path.write_text(PILLOW_TEX_SCRIPT, encoding="utf-8")
    proc = subprocess.run(
        ["python", str(script_path), str(raw_dir), str(cult_dir), str(long2_dir), str(OUT_TEX_DIR)],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.stdout:
        print(proc.stdout.strip())
    if proc.returncode != 0:
        raise RuntimeError(f"Pillow texture generation failed:\n{proc.stderr}")


# ---------------------------------------------------------------------------
# Preview Material Wiring (for Master .blend & EEVEE QA Renders)
# ---------------------------------------------------------------------------
def wire_ghost_preview_material(mat_id: str) -> bpy.types.Material:
    sub = OUT_TEX_DIR / mat_id
    albedo_p = sub / f"T_{mat_id}_albedo.png"
    normal_p = sub / f"T_{mat_id}_normal.png"
    rough_p = sub / f"T_{mat_id}_roughness.png"
    alpha_p = sub / f"T_{mat_id}_alpha.png"

    mat = bpy.data.materials.new(name=mat_id)
    mat.use_nodes = True
    is_hair = mat_id == "MAT_Ghost_Hair"
    mat.use_backface_culling = not is_hair
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    if is_hair:
        bsdf.inputs["Specular IOR Level"].default_value = 0.10
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if albedo_p.is_file():
        t_bc = nt.nodes.new("ShaderNodeTexImage")
        img = bpy.data.images.load(str(albedo_p), check_existing=True)
        img.colorspace_settings.name = "sRGB"
        t_bc.image = img
        nt.links.new(t_bc.outputs["Color"], bsdf.inputs["Base Color"])

    if rough_p.is_file():
        t_r = nt.nodes.new("ShaderNodeTexImage")
        img_r = bpy.data.images.load(str(rough_p), check_existing=True)
        img_r.colorspace_settings.name = "Non-Color"
        t_r.image = img_r
        if is_hair:
            # Match UE5 M_Ghost_Hair_Masked remap [0.26 .. 0.74]
            mr = nt.nodes.new("ShaderNodeMapRange")
            mr.inputs["From Min"].default_value = 0.0
            mr.inputs["From Max"].default_value = 1.0
            mr.inputs["To Min"].default_value = 0.26
            mr.inputs["To Max"].default_value = 0.74
            nt.links.new(t_r.outputs["Color"], mr.inputs["Value"])
            nt.links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])
        else:
            nt.links.new(t_r.outputs["Color"], bsdf.inputs["Roughness"])

    if is_hair and alpha_p.is_file():
        t_a = nt.nodes.new("ShaderNodeTexImage")
        img_a = bpy.data.images.load(str(alpha_p), check_existing=True)
        img_a.colorspace_settings.name = "Non-Color"
        t_a.image = img_a
        gt = nt.nodes.new("ShaderNodeMath")
        gt.operation = "GREATER_THAN"
        gt.inputs[1].default_value = 0.33
        nt.links.new(t_a.outputs["Color"], gt.inputs[0])
        nt.links.new(gt.outputs["Value"], bsdf.inputs["Alpha"])

    if normal_p.is_file():
        t_n = nt.nodes.new("ShaderNodeTexImage")
        img_n = bpy.data.images.load(str(normal_p), check_existing=True)
        img_n.colorspace_settings.name = "Non-Color"
        t_n.image = img_n
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        inv = nt.nodes.new("ShaderNodeMath")
        inv.operation = "SUBTRACT"
        inv.inputs[0].default_value = 1.0
        cmb = nt.nodes.new("ShaderNodeCombineColor")
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = 1.0
        nt.links.new(t_n.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Red"], cmb.inputs["Red"])
        nt.links.new(sep.outputs["Green"], inv.inputs[1])
        nt.links.new(inv.outputs["Value"], cmb.inputs["Green"])
        nt.links.new(sep.outputs["Blue"], cmb.inputs["Blue"])
        nt.links.new(cmb.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


# ---------------------------------------------------------------------------
# Topology, Skinning Repair & 2-Layer MakeHuman Hair Integration
# ---------------------------------------------------------------------------
def repair_base_body_topology_and_weights(rig: bpy.types.Object, mesh_obj: bpy.types.Object) -> Dict[str, Any]:
    """
    In source 1.72m rest-pose space (-Y forward, +Z up):
      1. Delete interior mouth block (slot 2) & old sparse hair (slot 4).
      2. Weld 1.5mm coincident UV-seam duplicates on body/face/dress (slots 0 & 3) preserving all loop UVs.
      3. Shift negative UV V (+1.0) into [0, 1].
      4. Assign clean 6-slot semantic material indices (0..5; slot 3 reserved for new hair).
      5. Smoothstep skinning across neck, spine/chest/upperchest, shoulder.L/R, elbows, wrists, knees, ankles.
    """
    me = mesh_obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    bm.verts.ensure_lookup_table()

    # 1) Remove interior mouth block (slot 2) and legacy hair strips (slot 4)
    del_faces = [f for f in bm.faces if f.material_index in (2, 4)]
    if del_faces:
        bmesh.ops.delete(bm, geom=del_faces, context="FACES")

    # 2) Weld 1.5mm UV seams on body/face/dress (slots 0 & 3) preserving loop UVs
    bf_verts = list({v for f in bm.faces if f.material_index in (0, 3) for v in f.verts})
    if bf_verts:
        bmesh.ops.remove_doubles(bm, verts=bf_verts, dist=0.0015)

    # 3) Shift negative UV V (+1.0) -> [0, 1]
    uv_layer = bm.loops.layers.uv.active
    all_vs = [l[uv_layer].uv.y for f in bm.faces for l in f.loops]
    if all_vs and max(all_vs) <= 0.01:
        for f in bm.faces:
            for l in f.loops:
                l[uv_layer].uv.y += 1.0

    # 4) Semantic 6-slot classification
    slot_counts = {i: 0 for i in range(6)}
    for f in bm.faces:
        old_idx = f.material_index
        if old_idx == 3:
            new_idx = 0  # MAT_Ghost_FaceSkin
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

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.update()

    # 4b) Ensure sleeveless MAT_Ghost_Dress shoulder cap sits cleanly proud of MAT_Ghost_BodySkin deltoids
    #     (raw lin_suqiu.glb had shoulder dress vertices up to 8.6mm INSIDE the upper-arm skin at rest!)
    bm_body_sh = bmesh.new()
    bm_body_sh.from_mesh(me)
    del_non_body = [f for f in bm_body_sh.faces if f.material_index != 1]
    if del_non_body:
        bmesh.ops.delete(bm_body_sh, geom=del_non_body, context="FACES")
    bvh_body_sh = BVHTree.FromBMesh(bm_body_sh)
    bm_body_sh.free()

    dress_vset_pre = {vi for p in me.polygons if p.material_index == 2 for vi in p.vertices}
    sh_pushed = 0
    for vi in dress_vset_pre:
        v = me.vertices[vi]
        if 1.24 <= v.co.z <= 1.44 and abs(v.co.x) >= 0.088:
            loc, nrm, _idx, dist = bvh_body_sh.find_nearest(v.co)
            if loc is not None and dist < 0.032:
                signed = (v.co - loc).dot(nrm)
                if signed < 0.0065:
                    v.co = loc + nrm.normalized() * 0.0075
                    sh_pushed += 1
    if sh_pushed:
        me.update()
        print(f"[DRESS_FIT] Pushed {sh_pushed} shoulder-cap dress vertices cleanly proud of deltoid skin.")

    # 4c) Prevent ANY hidden interior upper-thigh skin from poking through the opaque red dress skirt:
    #     BodySkin leg rings at z >= 0.56m (source space: rings at 0.585m, 0.672m, 0.765m) live strictly INSIDE
    #     the opaque red dress skirt! Recess their anterior/radial surface inward toward each thigh bone axis by
    #     -3.0 cm (keeping lower knee/calf rings z <= 0.555m 100% untouched so legs under the ragged hem stay solid!),
    #     AND gently flare the front red dress skirt (+1.2 cm forward in -Y) for generous stride clearance!
    body_vset_pre = {vi for p in me.polygons if p.material_index == 1 for vi in p.vertices}
    th_l_x = rig.data.bones["thigh.L"].head_local.x
    th_r_x = rig.data.bones["thigh.R"].head_local.x
    thigh_recessed = 0
    for vi in body_vset_pre:
        v = me.vertices[vi]
        if abs(v.co.x) < 0.22 and 0.565 <= v.co.z <= 0.85:
            # Taper recess smoothly: 100% at z >= 0.58m, 0% below z = 0.56m (knee/lower thigh untouched!)
            t_rec = smoothstep((v.co.z - 0.560) / 0.045)
            axis_x = th_l_x if v.co.x < 0.0 else th_r_x
            # Shrink thigh ring radially 52% toward bone axis AND pull anterior (-Y) face +2.0cm back (+Y)
            v.co.x = axis_x + (v.co.x - axis_x) * (1.0 - 0.52 * t_rec)
            v.co.y = v.co.y * (1.0 - 0.52 * t_rec) + 0.016 * t_rec
            thigh_recessed += 1

    skirt_flared = 0
    for vi in dress_vset_pre:
        v = me.vertices[vi]
        if 0.46 <= v.co.z <= 0.80 and v.co.y < -0.02:
            # Gently flare front skirt panel outward (-Y) by +1.2cm tapering smoothly to 0 at pelvis z=0.80
            t_fl = smoothstep((0.80 - v.co.z) / 0.16) * smoothstep((-0.02 - v.co.y) / 0.05)
            v.co.y -= 0.012 * t_fl
            skirt_flared += 1

    if thigh_recessed or skirt_flared:
        me.update()
        print(f"[DRESS_FIT] Recessed {thigh_recessed} hidden inner-thigh verts & flared {skirt_flared} front skirt verts.")

    # Capture head metrics BEFORE joining hair
    hvs = [me.vertices[vi].co for p in me.polygons if p.material_index == 0 for vi in p.vertices if me.vertices[vi].co.z > 1.49]
    head_info = {
        "cx": (min(v.x for v in hvs) + max(v.x for v in hvs)) * 0.5,
        "cy": (min(v.y for v in hvs) + max(v.y for v in hvs)) * 0.5,
        "crown": max(v.z for v in hvs),
        "ymin": min(v.y for v in hvs),
        "ymax": max(v.y for v in hvs),
    }

    # 5) Full smoothstep skinning weight repair across all major body joints
    def _vg(name: str):
        vg = mesh_obj.vertex_groups.get(name)
        if vg is None:
            vg = mesh_obj.vertex_groups.new(name=name)
        return vg

    vg = {b.name: _vg(b.name) for b in rig.data.bones}

    def _set_weights(v_idx: int, wmap: Dict[str, float]) -> None:
        for g in mesh_obj.vertex_groups:
            g.remove([v_idx])
        filtered = {k: float(w) for k, w in wmap.items() if w > 1e-4}
        # Enforce max 4 influences per vertex (UE5 skeletal skinning best practice)
        if len(filtered) > 4:
            top4 = sorted(filtered.items(), key=lambda kv: kv[1], reverse=True)[:4]
            filtered = dict(top4)
        total = sum(filtered.values())
        if total <= 1e-6:
            return
        for k, w in filtered.items():
            vg[k].add([v_idx], w / total, "REPLACE")

    face_vset = {vi for p in me.polygons if p.material_index == 0 for vi in p.vertices}
    body_vset = {vi for p in me.polygons if p.material_index == 1 for vi in p.vertices}
    dress_vset = {vi for p in me.polygons if p.material_index == 2 for vi in p.vertices}
    eye_vset = {vi for p in me.polygons if p.material_index == 4 for vi in p.vertices}
    shoe_vset = {vi for p in me.polygons if p.material_index == 5 for vi in p.vertices}

    # Joint positions & axes from LinSuQiuRig
    b_ua_l = rig.data.bones["upperarm.L"]
    b_fa_l = rig.data.bones["forearm.L"]
    b_ha_l = rig.data.bones["hand.L"]
    b_ua_r = rig.data.bones["upperarm.R"]
    b_fa_r = rig.data.bones["forearm.R"]
    b_ha_r = rig.data.bones["hand.R"]

    elbow_l_pos = b_fa_l.head_local.copy()
    elbow_l_dir = (b_fa_l.tail_local - b_fa_l.head_local).normalized()
    elbow_r_pos = b_fa_r.head_local.copy()
    elbow_r_dir = (b_fa_r.tail_local - b_fa_r.head_local).normalized()

    wrist_l_pos = b_ha_l.head_local.copy()
    wrist_l_dir = (b_ha_l.tail_local - b_ha_l.head_local).normalized()
    wrist_r_pos = b_ha_r.head_local.copy()
    wrist_r_dir = (b_ha_r.tail_local - b_ha_r.head_local).normalized()

    stats = {"neck": 0, "torso": 0, "shoulder": 0, "skirt": 0, "elbow": 0, "wrist": 0, "knee": 0, "calf_fix": 0, "ankle": 0}

    for v in me.vertices:
        vi = v.index
        co = v.co
        if vi in eye_vset:
            _set_weights(vi, {"head": 1.0})
            continue

        # A) Neck & Throat (FaceSkin slot 0) — eliminates 0-weight throat tear!
        if vi in face_vset:
            if co.z > 1.525:
                _set_weights(vi, {"head": 1.0})
            elif 1.32 <= co.z <= 1.525:
                if co.z <= 1.445:
                    t = smoothstep((co.z - 1.360) / (1.445 - 1.360))
                    _set_weights(vi, {"upperchest": 1.0 - t, "neck": t})
                else:
                    t = smoothstep((co.z - 1.445) / (1.515 - 1.445))
                    _set_weights(vi, {"neck": 1.0 - t, "head": t})
                stats["neck"] += 1
            continue

        # B) Wrists (forearm <-> hand)
        if co.x < -0.34 and (co - wrist_l_pos).length < 0.060:
            s = (co - wrist_l_pos).dot(wrist_l_dir)
            t = smoothstep((s + 0.032) / 0.064)
            _set_weights(vi, {"forearm.L": 1.0 - t, "hand.L": t})
            stats["wrist"] += 1
            continue
        if co.x > 0.34 and (co - wrist_r_pos).length < 0.060:
            s = (co - wrist_r_pos).dot(wrist_r_dir)
            t = smoothstep((s + 0.032) / 0.064)
            _set_weights(vi, {"forearm.R": 1.0 - t, "hand.R": t})
            stats["wrist"] += 1
            continue

        # C) Elbows (upperarm <-> forearm)
        if co.x < -0.20 and (co - elbow_l_pos).length < 0.055:
            s = (co - elbow_l_pos).dot(elbow_l_dir)
            t = smoothstep((s + 0.036) / 0.072)
            _set_weights(vi, {"upperarm.L": 1.0 - t, "forearm.L": t})
            stats["elbow"] += 1
            continue
        if co.x > 0.20 and (co - elbow_r_pos).length < 0.055:
            s = (co - elbow_r_pos).dot(elbow_r_dir)
            t = smoothstep((s + 0.036) / 0.072)
            _set_weights(vi, {"upperarm.R": 1.0 - t, "forearm.R": t})
            stats["elbow"] += 1
            continue

        # D) Shoulders / Deltoids (UNIFIED matching smooth weights for BOTH BodySkin & overlapping Dress cap!
        #    Keeping dress cap & underlying deltoid skin identically weighted eliminates shoulder skin poke-through!)
        if 1.24 <= co.z <= 1.445 and 0.068 <= abs(co.x) <= 0.195:
            side = "L" if co.x < 0.0 else "R"
            ax = abs(co.x)
            z_arm_w = smoothstep((co.z - 1.24) / 0.11)
            if ax <= 0.118:
                t_sh = smoothstep((ax - 0.068) / (0.118 - 0.068)) * z_arm_w
                t_uc = smoothstep((co.z - 1.32) / 0.08)
                w_sh = t_sh * 0.78
                w_rem = 1.0 - w_sh
                _set_weights(vi, {
                    "chest": w_rem * (1.0 - t_uc),
                    "upperchest": w_rem * t_uc,
                    f"shoulder.{side}": w_sh,
                })
            else:
                t_ua = smoothstep((ax - 0.118) / (0.190 - 0.118))
                w_ua = t_ua * z_arm_w
                w_sh = (1.0 - t_ua) * 0.72 * z_arm_w
                w_torso = max(0.0, 1.0 - w_ua - w_sh)
                _set_weights(vi, {
                    f"upperarm.{side}": w_ua,
                    f"shoulder.{side}": w_sh,
                    "upperchest": w_torso * 0.65,
                    "chest": w_torso * 0.35,
                })
            stats["shoulder"] += 1
            continue

        # D2) Dress Skirt (MAT_Ghost_Dress over thighs 0.45 <= co.z < 0.86):
        #     Ensure front/side skirt panels follow thigh.L/thigh.R tightly (plus modest robe_*_1 drape ONLY;
        #     ZERO weight on below-hem robe_*_2!) so even an aggressive 35-deg stride NEVER pokes thigh skin
        #     through the front of the red dress!
        if vi in dress_vset and 0.45 <= co.z < 0.86:
            # Drop hips influence rapidly below pelvis (by z=0.68 -> 96% dynamic!) so upper/mid thigh is 100% covered!
            t_drop = smoothstep((0.855 - co.z) / (0.855 - 0.640))
            w_hips = 1.0 - t_drop * 0.96
            w_dyn = 1.0 - w_hips

            # Smooth directional quadrant weights strictly onto upper robe_*_1 bones (pivot Z=0.72m > hem Z=0.49m!)
            dx_p = co.x - 0.003
            r_len = math.hypot(dx_p, co.y)
            nx_p = dx_p / max(r_len, 1e-4)
            ny_p = co.y / max(r_len, 1e-4)
            q_f = max(0.0, -ny_p) ** 1.5
            q_b = max(0.0, ny_p) ** 1.5
            q_l = max(0.0, -nx_p) ** 1.5
            q_r = max(0.0, nx_p) ** 1.5
            q_sum = max(q_f + q_b + q_l + q_r, 1e-4)

            # Front skirt follows thighs tightly (~96% thigh + 4% robe_F_1) so even 35-deg ChaseLunge strides NEVER
            # let thigh skin overtake the front red dress; sides/back keep soft robe sway (82% thigh + 18% robe_*_1)
            front_fac = max(0.0, -ny_p)
            thigh_share = 0.82 + 0.15 * front_fac
            w_thigh_tot = w_dyn * thigh_share
            w_robe_tot = w_dyn * (1.0 - thigh_share)

            # Crisp L/R split right across the thigh centerline (narrow 4cm transition at center gap) so left thigh
            # front panel tracks thigh.L ~100% instead of being held back by the trailing right thigh!
            lr_t = smoothstep((dx_p + 0.022) / 0.044)  # 0 = pure L, 0.5 = center seam, 1 = pure R
            w_th_l = w_thigh_tot * (1.0 - lr_t)
            w_th_r = w_thigh_tot * lr_t

            _set_weights(vi, {
                "hips": w_hips,
                "thigh.L": w_th_l,
                "thigh.R": w_th_r,
                "robe_F_1": w_robe_tot * (q_f / q_sum),
                "robe_B_1": w_robe_tot * (q_b / q_sum),
                "robe_L_1": w_robe_tot * (q_l / q_sum),
                "robe_R_1": w_robe_tot * (q_r / q_sum),
            })
            stats["skirt"] += 1
            continue

        # E) Torso smooth gradient (hips -> spine -> chest -> upperchest -> collar neck)
        #    Strictly above waist/pelvis z >= 0.88 and inside central torso |x| < 0.155 so hips/robe_*/arms stay pristine!
        if (vi in dress_vset or vi in body_vset) and 0.88 <= co.z <= 1.46 and abs(co.x) < 0.155:
            if co.z < 1.08:
                t = smoothstep((co.z - 0.90) / (1.08 - 0.90))
                _set_weights(vi, {"hips": 1.0 - t, "spine": t})
            elif co.z < 1.28:
                t = smoothstep((co.z - 1.12) / (1.28 - 1.12))
                _set_weights(vi, {"spine": 1.0 - t, "chest": t})
            elif co.z < 1.395:
                t = smoothstep((co.z - 1.31) / (1.395 - 1.31))
                _set_weights(vi, {"chest": 1.0 - t, "upperchest": t})
            else:
                t = smoothstep((co.z - 1.395) / (1.455 - 1.395))
                _set_weights(vi, {"upperchest": 1.0 - t * 0.25, "neck": t * 0.25})
            stats["torso"] += 1
            continue

        # F) Knees (BodySkin legs only — NEVER touches MAT_Ghost_Dress robe_F/B/L/R!)
        if vi in body_vset and 0.43 <= co.z <= 0.55:
            t = smoothstep((co.z - 0.44) / (0.54 - 0.44))
            side = "L" if co.x < 0.0 else "R"
            _set_weights(vi, {f"shin.{side}": 1.0 - t, f"thigh.{side}": t})
            stats["knee"] += 1
            continue

        # G) Lower calves & Ankles (BodySkin & Shoes):
        #    Fixes the 18 mis-weighted raw lin_suqiu.glb -X calf/ankle vertices assigned thigh.L=1.0 (z=0.094..0.185)!
        if (vi in body_vset or vi in shoe_vset) and co.z < 0.43:
            side = "L" if co.x < 0.0 else "R"
            if co.z < 0.070:
                _set_weights(vi, {f"foot.{side}": 1.0})
                stats["ankle"] += 1
            elif co.z <= 0.140:
                t = smoothstep((co.z - 0.075) / (0.135 - 0.075))
                _set_weights(vi, {f"foot.{side}": 1.0 - t, f"shin.{side}": t})
                stats["ankle"] += 1
            else:
                _set_weights(vi, {f"shin.{side}": 1.0})
                stats["calf_fix"] += 1

    # Hard verification: zero lower-leg vertices (z < 0.40) may carry stray thigh.L or thigh.R weights!
    vg_idx_to_name = {g.index: g.name for g in mesh_obj.vertex_groups}
    bad_calf = [
        v.index for v in me.vertices
        if (v.index in body_vset or v.index in shoe_vset) and v.co.z < 0.40
        and any(vg_idx_to_name[g.group] in ("thigh.L", "thigh.R") and g.weight > 1e-4 for g in v.groups)
    ]
    if bad_calf:
        raise RuntimeError(f"Stray thigh weights remained on lower legs (z<0.40): {bad_calf[:10]}")

    print(f"[WEIGHTS] Repaired body/face/dress weights: {stats} (bad_calf=0)")
    return {"head_info": head_info, "slot_counts_pre_hair": slot_counts, "weight_repair_stats": stats}


def build_and_attach_makehuman_hair(
    rig: bpy.types.Object,
    base_mesh: bpy.types.Object,
    head_info: Dict[str, float],
    cult_dir: Path,
    long2_dir: Path,
) -> Dict[str, Any]:
    """
    Fit our 2-layer MakeHuman hair cleanly onto Lin Suqiu in 1.72m rest-pose space:
      - Layer 0 (U in [0.003..0.497]): culturalibre_hair_01 (CC0) — sleek straight Asian inner curtain & full scalp cap,
        gently extended past shoulder blades with soft asymmetric organic hem taper (zero bald spots, zero chest clip).
      - Layer 1 (U in [0.503..0.997]): punkduck_alpha7_long2 (CC-BY) — layered ragged alpha-card outer strands,
        with central eye-obscuring fringe cards pruned cleanly so BOTH haunted bloody eyes glare through damp temple wisps!
    Joins into base_mesh under material slot 3 (MAT_Ghost_Hair) and applies smooth progressive skinning onto
    head + hair_L_1/2, hair_R_1/2, hair_B_1/2.
    """
    # Build BVH of base body+head for strict anti-clipping clearance
    bm_body = bmesh.new()
    bm_body.from_mesh(base_mesh.data)
    bvh_body = BVHTree.FromBMesh(bm_body)
    bm_body.free()

    hx = head_info["cx"]
    hy = head_info["cy"]
    hcrown = head_info["crown"]
    skull_c = Vector((hx, hy + 0.010, hcrown - 0.095))

    def _import_mh_obj(obj_path: Path, name: str) -> bpy.types.Object:
        before = set(bpy.data.objects)
        bpy.ops.wm.obj_import(filepath=str(obj_path))
        ho = [o for o in bpy.data.objects if o not in before and o.type == "MESH"][0]
        ho.name = name
        ho.data.transform(ho.matrix_world)
        ho.matrix_world = Matrix.Identity(4)
        ho.data.transform(Matrix.Scale(0.1, 4))  # MakeHuman dm -> meters
        return ho

    def _fit_to_skull(me: bpy.types.Mesh, sx: float, sy: float, sz: float, dx: float, dy: float, dz: float) -> None:
        zs = [v.co.z for v in me.vertices]
        z_max = max(zs)
        cap_vs = [v.co for v in me.vertices if v.co.z >= z_max - 0.12]
        cx = (min(v.x for v in cap_vs) + max(v.x for v in cap_vs)) * 0.5
        cy = (min(v.y for v in cap_vs) + max(v.y for v in cap_vs)) * 0.5
        me.transform(Matrix.Translation((-cx, -cy, -z_max)))
        me.transform(Matrix.Diagonal((sx, sy, sz, 1.0)))
        me.transform(Matrix.Translation((hx + dx, hy + 0.012 + dy, hcrown + 0.012 + dz)))

    def _push_clearance(me: bpy.types.Mesh, clr_head: float, clr_torso: float) -> int:
        pushed = 0
        for v in me.vertices:
            loc, norm, _idx, dist = bvh_body.find_nearest(v.co)
            if loc is None:
                continue
            signed = (v.co - loc).dot(norm)
            is_head_zone = v.co.z > 1.465
            clr = clr_head if is_head_zone else clr_torso
            if signed < clr and dist < 0.036:
                if is_head_zone:
                    rad = (v.co - skull_c).normalized()
                    pdir = (norm * 0.72 + rad * 0.28).normalized()
                else:
                    # Keep torso/shoulder clearance pushing gently outward & slightly away from chest
                    pdir = norm.normalized()
                v.co = loc + pdir * (clr + 0.0015)
                pushed += 1
        return pushed

    # -----------------------------------------------------------------------
    # Layer 0: culturalibre_hair_01 (inner straight curtain + full scalp cap)
    # -----------------------------------------------------------------------
    h0 = _import_mh_obj(cult_dir / "fhair01.obj", "Hair_Layer0_Base")
    me0 = h0.data
    # Snug anatomical fit shifted slightly forward (-0.002) to seal upper forehead hairline completely!
    _fit_to_skull(me0, sx=1.01, sy=1.03, sz=1.02, dx=0.0, dy=-0.001, dz=-0.004)

    # Seal top-center forehead hairline cleanly (prevents tiny pale forehead dot at center part)
    for v in me0.vertices:
        if v.co.z > 1.615 and v.co.y < hy - 0.010 and abs(v.co.x - hx) < 0.048:
            t_hl = smoothstep((v.co.z - 1.615) / 0.06) * (1.0 - abs(v.co.x - hx) / 0.048)
            v.co.y -= 0.007 * t_hl
            v.co.z -= 0.005 * t_hl

    # Smooth organic drape extension past shoulder blades (Z ~ 1.13m) with soft natural wide U-hem
    # AND tapered/tucked front-collarbone bottom corners so zero boxy inner corner shows during WardrobeSniff!
    for v in me0.vertices:
        if v.co.z < 1.50:
            t = min(1.0, (1.50 - v.co.z) / 0.26)
            rx = (v.co.x - hx) / 0.14
            u_curve = max(0.58, 1.0 - 0.14 * (rx * rx))
            is_back = smoothstep((v.co.y - (hy - 0.02)) / 0.09)
            wisp_var = 1.0 + 0.045 * math.sin(v.co.x * 54.0 + 0.4) + 0.038 * math.cos(v.co.x * 91.0 - 1.1)
            drop = (0.042 + 0.093 * is_back) * u_curve * wisp_var
            v.co.z -= drop * (t ** 1.15)
            if v.co.y > hy + 0.005:
                v.co.y += 0.018 * t
            else:
                # Taper & tuck inner front collarbone bottom corners slightly upward/outward into Layer 1's wisps!
                front_t = smoothstep(((hy + 0.005) - v.co.y) / 0.075)
                inner_corner = smoothstep((0.105 - abs(v.co.x - hx)) / 0.055)
                v.co.z += 0.026 * (t ** 1.2) * front_t * inner_corner
                v.co.y += (0.008 + 0.008 * inner_corner) * t
                v.co.x += math.copysign(0.010 * t * front_t * inner_corner, v.co.x - hx)

    p0 = _push_clearance(me0, clr_head=0.0038, clr_torso=0.0085)

    # Remap Layer 0 UVs -> left atlas tile [0.003 .. 0.497]
    if me0.uv_layers.active:
        for lp in me0.uv_layers.active.data:
            lp.uv.x = 0.003 + lp.uv.x * 0.494

    # -----------------------------------------------------------------------
    # Layer 1: punkduck_alpha7_long2 (layered ragged outer alpha-card strands)
    # -----------------------------------------------------------------------
    h1 = _import_mh_obj(long2_dir / "long2_alpha7.obj", "Hair_Layer1_Outer")
    me1 = h1.data

    # Prune ONLY the 3-4 thick central eye-blocking bang cards; KEEP scalp cap (n>150) seated snugly over crown
    # so the upper forehead hairline has 100% continuous opaque dark hair root coverage!
    bm1 = bmesh.new()
    bm1.from_mesh(me1)
    bm1.verts.ensure_lookup_table()
    z_max1 = max(v.co.z for v in bm1.verts)

    visited = set()
    pruned_islands = 0
    pruned_verts = []
    temple_sweep_islands = []
    for v in bm1.verts:
        if v in visited:
            continue
        st = [v]
        comp = []
        visited.add(v)
        while st:
            cur = st.pop()
            comp.append(cur)
            for e in cur.link_edges:
                nb = e.other_vert(cur)
                if nb not in visited:
                    visited.add(nb)
                    st.append(nb)
        xs = [c.co.x for c in comp]
        ys = [c.co.y for c in comp]
        zs = [c.co.z for c in comp]
        avg_x = sum(xs) / len(xs)
        min_y = min(ys)
        dz_min = min(zs) - z_max1
        height_span = max(zs) - min(zs)

        # Keep scalp cap (n > 150) strictly recessed ABOVE the forehead hairline so it seals the crown part
        # cleanly WITHOUT protruding across the forehead like a flat headband!
        if len(comp) > 150:
            for c in comp:
                if c.co.y < 0.0:
                    front_t = min(1.0, (-c.co.y) / 0.14)
                    c.co.z += 0.022 * front_t
                    c.co.y += 0.014 * front_t
            continue

        # Remove thick central bang cards hanging directly over BOTH eyes/nose bridge,
        # while keeping ONE thin asymmetric diagonal temple wisp (avg_x > 0.018) to break up the forehead hairline organically!
        if min_y < -0.135 and height_span < 0.27 and abs(avg_x) < 0.050 and dz_min > -0.29:
            if avg_x > 0.018:
                # Sweep this thin asymmetric wisp diagonally toward right temple so eyes remain 100% clear!
                temple_sweep_islands.append((comp, +0.028))
            else:
                pruned_verts.extend(comp)
                pruned_islands += 1
            continue

        # Gently sweep close-in forehead/cheek cards outward toward temples
        if min_y < -0.125 and abs(avg_x) < 0.085:
            direction = -1.0 if avg_x < 0.0 else 1.0
            temple_sweep_islands.append((comp, direction * 0.024))

    for comp, shift_x in temple_sweep_islands:
        z_top_c = max(c.co.z for c in comp)
        z_bot_c = min(c.co.z for c in comp)
        span_c = max(z_top_c - z_bot_c, 0.05)
        for c in comp:
            t_hang = smoothstep((z_top_c - c.co.z) / (span_c * 0.65))
            c.co.x += shift_x * t_hang
            c.co.z += 0.008 * t_hang

    if pruned_verts:
        bmesh.ops.delete(bm1, geom=pruned_verts, context="VERTS")
    bm1.to_mesh(me1)
    bm1.free()
    me1.update()
    print(f"[HAIR] Pruned {pruned_islands} eye-blocking islands ({len(pruned_verts)} verts) & temple-framed {len(temple_sweep_islands)} wisps.")

    # Snug outer layer fit right outside Layer 0
    _fit_to_skull(me1, sx=0.94, sy=0.98, sz=0.99, dx=0.0, dy=0.003, dz=-0.002)

    # Gently elongate Layer 1 rear/lower wisps slightly so they layer seamlessly over Layer 0's mid-back tips
    for v in me1.vertices:
        if v.co.z < 1.46:
            t = min(1.0, (1.46 - v.co.z) / 0.25)
            v.co.z -= 0.060 * (t ** 1.1)
            if v.co.y > hy + 0.01:
                v.co.y += 0.012 * t
            rx = v.co.x - hx
            if abs(rx) > 0.10:
                v.co.x -= math.copysign((abs(rx) - 0.10) * 0.28 * t, rx)

    p1 = _push_clearance(me1, clr_head=0.0055, clr_torso=0.0110)

    # Remap Layer 1 UVs -> right atlas tile [0.503 .. 0.997]
    if me1.uv_layers.active:
        for lp in me1.uv_layers.active.data:
            lp.uv.x = 0.503 + lp.uv.x * 0.494

    # Orient EVERY open hair-card face normal radially OUTWARD from skull/neck centerline!
    # (NEVER use bmesh.ops.recalc_face_normals on open single-sided ribbons — it flips half the cards inside-out!)
    target_uv_name = base_mesh.data.uv_layers.active.name if base_mesh.data.uv_layers.active else "UVMap"
    hair_tris_each = []
    for ho in (h0, h1):
        me_h = ho.data
        if me_h.uv_layers.active:
            me_h.uv_layers.active.name = target_uv_name
        bm_n = bmesh.new()
        bm_n.from_mesh(me_h)
        bm_n.normal_update()
        flipped = 0
        for f in bm_n.faces:
            fc = f.calc_center_median()
            axis_z = min(fc.z, hcrown - 0.075)
            out_dir = fc - Vector((hx, hy + 0.010, axis_z))
            if out_dir.length > 1e-5 and f.normal.dot(out_dir) < 0.0:
                f.normal_flip()
                flipped += 1
        bm_n.to_mesh(me_h)
        bm_n.free()
        print(f"[HAIR_NORMALS] {ho.name}: oriented {flipped} inward hair-card faces outward.")
        me_h.polygons.foreach_set("use_smooth", [True] * len(me_h.polygons))
        # Match 6-slot material list on hair object so join preserves slot index 3 cleanly!
        me_h.materials.clear()
        for m in base_mesh.data.materials:
            me_h.materials.append(m)
        while len(me_h.materials) < 6:
            me_h.materials.append(None)
        me_h.polygons.foreach_set("material_index", [3] * len(me_h.polygons))
        me_h.calc_loop_triangles()
        hair_tris_each.append(len(me_h.loop_triangles))
        me_h.update()

    # Join Layer 0 + Layer 1 into base_mesh
    base_vert_count_before = len(base_mesh.data.vertices)
    bpy.ops.object.select_all(action="DESELECT")
    base_mesh.select_set(True)
    h0.select_set(True)
    h1.select_set(True)
    bpy.context.view_layer.objects.active = base_mesh
    bpy.ops.object.join()

    # -----------------------------------------------------------------------
    # Smooth Progressive Skinning of ALL new hair vertices (indices >= base_vert_count_before)
    #   - Scalp & crown (z >= 1.560): 100% locked to 'head' (zero scalp detachment!)
    #   - Below z = 1.560: smooth fade from 'head' -> hair_L/R/B_1 -> hair_L/R/B_2
    # -----------------------------------------------------------------------
    me = base_mesh.data
    vg = {b.name: (base_mesh.vertex_groups.get(b.name) or base_mesh.vertex_groups.new(name=b.name)) for b in rig.data.bones}

    hair_verts_total = len(me.vertices) - base_vert_count_before
    for vi in range(base_vert_count_before, len(me.vertices)):
        co = me.vertices[vi].co
        dx = co.x - hx
        dy = co.y - (hy + 0.010)
        z = co.z

        # Clear any stray groups first
        for g in base_mesh.vertex_groups:
            g.remove([vi])

        if z >= 1.560:
            vg["head"].add([vi], 1.0, "REPLACE")
            continue

        # Vertical blend: head -> upper hair bone (_1) -> lower tip hair bone (_2)
        t_drop = smoothstep((1.560 - z) / (1.560 - 1.365))  # 0 at ear/scalp -> 1 by shoulder
        w_head = 1.0 - t_drop * 0.92  # keep gentle 8% head anchor at upper-mid, fading to 0 below z=1.32
        if z < 1.365:
            w_head *= 1.0 - smoothstep((1.365 - z) / 0.12)
        w_phys = 1.0 - w_head

        t_seg2 = smoothstep((1.375 - z) / (1.375 - 1.135)) * 0.85
        w_s1 = w_phys * (1.0 - t_seg2)
        w_s2 = w_phys * t_seg2

        # Smooth azimuthal directional blend across Left (-X), Right (+X), Back (+Y)
        # Angle theta=0 at +Y (pure back), -pi/2 at -X (left), +pi/2 at +X (right), ±pi at -Y (front)
        theta = math.atan2(dx, dy)
        # Back weight peaks at theta=0, smoothly drops to 0 by |theta| >= 95 deg
        w_back_dir = (max(0.0, math.cos(theta)) ** 1.6) if abs(theta) < math.radians(95.0) else 0.0
        # Left weight peaks for dx < 0, Right weight peaks for dx > 0
        side_rem = max(0.0, 1.0 - w_back_dir)
        # Smooth left/right split across central plane |dx| < 0.035 so center front/back has zero seam!
        lr_t = smoothstep((dx + 0.035) / 0.070)  # 0 = pure L, 1 = pure R
        w_left_dir = side_rem * (1.0 - lr_t)
        w_right_dir = side_rem * lr_t

        wmap = {
            "head": w_head,
            "hair_L_1": w_s1 * w_left_dir,
            "hair_L_2": w_s2 * w_left_dir,
            "hair_R_1": w_s1 * w_right_dir,
            "hair_R_2": w_s2 * w_right_dir,
            "hair_B_1": w_s1 * w_back_dir,
            "hair_B_2": w_s2 * w_back_dir,
        }
        # Keep top 4 influences and normalize strictly to 1.0
        top4 = [(k, w) for k, w in sorted(wmap.items(), key=lambda kv: kv[1], reverse=True) if w > 1e-4][:4]
        tot = sum(w for _, w in top4)
        for k, w in top4:
            vg[k].add([vi], w / tot, "REPLACE")

    print(
        f"[HAIR] Attached 2-layer MakeHuman hair: {hair_verts_total} verts, "
        f"tris={sum(hair_tris_each)} (layer0={hair_tris_each[0]}, layer1={hair_tris_each[1]}), "
        f"pushed=({p0}, {p1})"
    )
    return {
        "hair_vertices": hair_verts_total,
        "hair_triangles": sum(hair_tris_each),
        "layer0_triangles": hair_tris_each[0],
        "layer1_triangles": hair_tris_each[1],
        "pruned_bang_islands": pruned_islands,
    }


# ---------------------------------------------------------------------------
# Coordinate Bake (168cm, +X Forward, Grounded, Identity, Armature Rename, Quat Hygiene)
# ---------------------------------------------------------------------------
def bake_rig_and_mesh_to_ue5_space(rig: bpy.types.Object, mesh_obj: bpy.types.Object) -> Dict[str, Any]:
    """
    Bake scale (168.0cm tall), grounded min_z=0.0, XY foot centering, and Rz(+90 deg) (-Y -> +X UE5 Forward)
    directly into BOTH EditBones (preserving exact bone roll!) and Mesh vertices, leaving pure Identity object
    transforms. Also scales location fcurves & hemisphere-aligns all antipodal quaternion fcurves in actions!
    """
    me = mesh_obj.data

    # Ensure pure rest pose before measuring
    for pb in rig.pose.bones:
        pb.location = (0, 0, 0)
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()

    zs = [v.co.z for v in me.vertices]
    cur_min_z, cur_max_z = min(zs), max(zs)
    cur_h = cur_max_z - cur_min_z
    scale_f = TARGET_HEIGHT_M / max(cur_h, 1e-4)

    foot_verts = [v.co for v in me.vertices if v.co.z <= cur_min_z + 0.08]
    cx = sum(p.x for p in foot_verts) / max(len(foot_verts), 1)
    cy = sum(p.y for p in foot_verts) / max(len(foot_verts), 1)

    m_center = Matrix.Translation((-cx, -cy, -cur_min_z))
    m_scale = Matrix.Diagonal((scale_f, scale_f, scale_f, 1.0))
    m_rot = Matrix.Rotation(math.radians(90.0), 4, "Z")  # -Y -> +X (UE5 forward!)
    xform = m_rot @ m_scale @ m_center
    rot_3x3 = m_rot.to_3x3()

    # 1) Transform mesh vertices & verify exact min_z = 0.000000
    me.transform(xform)
    z_eps = min(v.co.z for v in me.vertices)
    if abs(z_eps) > 1e-7:
        me.transform(Matrix.Translation((0.0, 0.0, -z_eps)))
        xform = Matrix.Translation((0.0, 0.0, -z_eps)) @ xform

    # 2) Transform ALL 35 EditBones with exact roll preservation!
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for eb in rig.data.edit_bones:
        # Capture original local Z-axis to preserve exact bone roll after rotation
        old_z_axis = eb.matrix.to_3x3().col[2].copy()
        new_head = xform @ eb.head
        new_tail = xform @ eb.tail
        new_z_axis = (rot_3x3 @ old_z_axis).normalized()
        eb.head = new_head
        eb.tail = new_tail
        eb.align_roll(new_z_axis)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Ensure identity object transforms & exact naming ("Armature" -> no wrapper bone in UE5 FBX!)
    rig.location = (0.0, 0.0, 0.0)
    rig.rotation_euler = (0.0, 0.0, 0.0)
    rig.scale = (1.0, 1.0, 1.0)
    mesh_obj.location = (0.0, 0.0, 0.0)
    mesh_obj.rotation_euler = (0.0, 0.0, 0.0)
    mesh_obj.scale = (1.0, 1.0, 1.0)

    # Re-parent cleanly with identity parent inverse
    mesh_obj.parent = rig
    mesh_obj.matrix_parent_inverse = Matrix.Identity(4)

    # Ensure single active Armature modifier targeting rig
    for mod in list(mesh_obj.modifiers):
        if mod.type == "ARMATURE":
            mesh_obj.modifiers.remove(mod)
    arm_mod = mesh_obj.modifiers.new(name="Armature", type="ARMATURE")
    arm_mod.object = rig

    rig.name = "Armature"
    rig.data.name = "LinSuQiuRig"
    mesh_obj.name = "SK_Ghost_LinSuqiu"
    mesh_obj.data.name = "SK_Ghost_LinSuqiu_Mesh"

    # 3) Clean all embedded actions: scale location fcurves by scale_f & hemisphere-align antipodal quaternions!
    quat_flips_fixed = 0
    for act in bpy.data.actions:
        # Group quaternion fcurves by data_path
        quat_groups: Dict[str, Dict[int, Any]] = {}
        for fc in act.fcurves:
            if fc.data_path.endswith("location"):
                for kp in fc.keyframe_points:
                    kp.co.y *= scale_f
                    kp.handle_left.y *= scale_f
                    kp.handle_right.y *= scale_f
                fc.update()
            elif fc.data_path.endswith("rotation_quaternion"):
                quat_groups.setdefault(fc.data_path, {})[fc.array_index] = fc

        for dpath, idx_map in quat_groups.items():
            if len(idx_map) != 4:
                continue
            fcs = [idx_map[i] for i in range(4)]
            # Sample sorted frame set across all 4 channels
            frames = sorted({round(kp.co.x, 4) for fc in fcs for kp in fc.keyframe_points})
            prev_q: Optional[Quaternion] = None
            for fr in frames:
                vals = [fc.evaluate(fr) for fc in fcs]
                q = Quaternion(vals)
                if q.magnitude > 1e-6:
                    q.normalize()
                else:
                    q = Quaternion((1.0, 0.0, 0.0, 0.0))
                # First frame: enforce positive W hemisphere (+1,0,0,0 rather than -1,0,0,0)
                # Subsequent frames: align to previous frame hemisphere (prev_q.dot(q) >= 0)
                flip = (q.w < 0.0) if prev_q is None else (prev_q.dot(q) < 0.0)
                if flip:
                    q = -q
                    quat_flips_fixed += 1
                for ci in range(4):
                    for kp in fcs[ci].keyframe_points:
                        if abs(kp.co.x - fr) < 1e-3:
                            kp.co.y = q[ci]
                            kp.handle_left.y = q[ci]
                            kp.handle_right.y = q[ci]
                prev_q = q
            for fc in fcs:
                fc.update()

    # Clear active action on rig so master blend opens cleanly in rest pose
    if rig.animation_data:
        for tr in rig.animation_data.nla_tracks:
            tr.mute = True
        rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.location = (0, 0, 0)
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()

    # Verify zero unweighted & <= 4 influences across entire mesh
    unweighted = 0
    over4 = 0
    max_w_err = 0.0
    for v in me.vertices:
        nz = [g.weight for g in v.groups if g.weight > 1e-5]
        if not nz:
            unweighted += 1
        if len(nz) > 4:
            over4 += 1
        max_w_err = max(max_w_err, abs(sum(nz) - 1.0))

    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    me.calc_loop_triangles()
    xs = [v.co.x for v in me.vertices]
    ys = [v.co.y for v in me.vertices]
    zs = [v.co.z for v in me.vertices]
    bmin_ue = [round(min(xs) * 100.0, 2), round(-max(ys) * 100.0, 2), round(min(zs) * 100.0, 2)]
    bmax_ue = [round(max(xs) * 100.0, 2), round(-min(ys) * 100.0, 2), round(max(zs) * 100.0, 2)]
    dims_ue = {
        "x": round((max(xs) - min(xs)) * 100.0, 2),
        "y": round((max(ys) - min(ys)) * 100.0, 2),
        "z": round((max(zs) - min(zs)) * 100.0, 2),
    }

    print(
        f"[BAKE] Scaled {scale_f:.5f}x -> height={dims_ue['z']}cm, min_z={bmin_ue[2]}cm, "
        f"bones={len(rig.data.bones)}, verts={len(me.vertices)}, tris={len(me.loop_triangles)}, "
        f"unweighted={unweighted}, over4={over4}, max_w_err={max_w_err:.5f}, quat_flips_fixed={quat_flips_fixed}"
    )
    if unweighted > 0 or over4 > 0:
        raise RuntimeError(f"Skinning hygiene violation: unweighted={unweighted}, over4={over4}")

    return {
        "scale_factor": round(scale_f, 6),
        "vertices": len(me.vertices),
        "triangles": len(me.loop_triangles),
        "bone_count": len(rig.data.bones),
        "bones": [b.name for b in rig.data.bones],
        "bounds_min_cm": bmin_ue,
        "bounds_max_cm": bmax_ue,
        "dimensions_cm": dims_ue,
        "unweighted_verts": unweighted,
        "over4_influence_verts": over4,
        "antipodal_quat_keys_fixed": quat_flips_fixed,
    }


# ---------------------------------------------------------------------------
# Exports: Master .blend, SK_Ghost_LinSuqiu.fbx, SM_Ghost_LinSuqiu.fbx
# ---------------------------------------------------------------------------
def export_skeletal_fbx(rig: bpy.types.Object, mesh_obj: bpy.types.Object, fbx_path: Path) -> Dict[str, Any]:
    """
    Export SK_Ghost_LinSuqiu.fbx in NATIVE FBX CENTIMETERS (UnitScaleFactor = 1.0, Armature Lcl Scaling = (1,1,1)):
      - Converts scene scale_length to 0.01 and directly scales EditBones (preserving exact bone roll!)
        and Mesh vertices by 100x while keeping pure Identity object transforms.
      - Exports with apply_unit_scale=True, apply_scale_options="FBX_SCALE_NONE" so Blender writes
        UnitScaleFactor=1.0, bone Lcl Translations in cm (hips ~82.71 cm, head ~5.85 cm, foot.L ~38.43 cm),
        mesh verts Z in [0, 168] cm, and BindPose/Cluster matrices at scale=1.0 in cm.
      - Eliminates UE 5.9 FbxMainImport.cpp:1574/2625 bIsBlenderArmatureBone 100x skeleton shrink bug!
      - Verifies the exported FBX binary directly via io_scene_fbx.parse_fbx, then cleanly restores meter space.
    """
    import io_scene_fbx.parse_fbx as parse_fbx

    fbx_path.parent.mkdir(parents=True, exist_ok=True)
    sc = bpy.context.scene
    prev_scale_length = sc.unit_settings.scale_length

    # 1) Convert live rig + mesh to native centimeters (exact 100x, preserving exact bone rolls)
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.scale_length = 0.01
    mesh_obj.data.transform(Matrix.Scale(100.0, 4))

    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for eb in rig.data.edit_bones:
        old_z = eb.matrix.to_3x3().col[2].copy()
        eb.head = eb.head * 100.0
        eb.tail = eb.tail * 100.0
        eb.align_roll(old_z)
    bpy.ops.object.mode_set(mode="OBJECT")

    rig.location = (0.0, 0.0, 0.0)
    rig.rotation_euler = (0.0, 0.0, 0.0)
    rig.scale = (1.0, 1.0, 1.0)
    mesh_obj.location = (0.0, 0.0, 0.0)
    mesh_obj.rotation_euler = (0.0, 0.0, 0.0)
    mesh_obj.scale = (1.0, 1.0, 1.0)
    mesh_obj.matrix_parent_inverse = Matrix.Identity(4)
    bpy.context.view_layer.update()

    # 2) Export native-cm SkeletalMesh FBX
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.export_scene.fbx(
        filepath=str(fbx_path),
        use_selection=True,
        global_scale=1.0,
        apply_unit_scale=True,
        apply_scale_options="FBX_SCALE_NONE",
        axis_forward="-Y",
        axis_up="Z",
        object_types={"ARMATURE", "MESH"},
        use_mesh_modifiers=False,  # Keep live Armature skinning; do NOT bake armature into static mesh!
        mesh_smooth_type="FACE",
        use_tspace=True,
        armature_nodetype="NULL",
        add_leaf_bones=False,
        primary_bone_axis="Y",
        secondary_bone_axis="X",
        use_armature_deform_only=True,
        bake_anim=False,
        bake_space_transform=False,
        path_mode="AUTO",
        embed_textures=False,
    )

    # 3) Restore live scene cleanly back to meters (scale_length=1.0)
    mesh_obj.data.transform(Matrix.Scale(0.01, 4))
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for eb in rig.data.edit_bones:
        old_z = eb.matrix.to_3x3().col[2].copy()
        eb.head = eb.head * 0.01
        eb.tail = eb.tail * 0.01
        eb.align_roll(old_z)
    bpy.ops.object.mode_set(mode="OBJECT")
    sc.unit_settings.scale_length = prev_scale_length
    bpy.context.view_layer.update()

    # 4) Hard binary FBX self-audit: assert UnitScaleFactor==1.0, Armature scale==(1,1,1), cm bone & mesh coords!
    elem, fbx_ver = parse_fbx.parse(str(fbx_path))
    unit_sf = None
    arm_scale = (1.0, 1.0, 1.0)
    bone_lcl_t: Dict[str, Tuple[float, float, float]] = {}
    vert_z_range = (0.0, 0.0)
    for ch in elem.elems:
        if ch.id == b"GlobalSettings":
            for p70 in ch.elems:
                if p70.id == b"Properties70":
                    for prop in p70.elems:
                        if prop.props and prop.props[0] == b"UnitScaleFactor":
                            unit_sf = float(prop.props[-1])
        elif ch.id == b"Objects":
            for obj in ch.elems:
                if obj.id == b"Model":
                    name = obj.props[1].decode(errors="ignore").split("\x00")[0]
                    for sub in obj.elems:
                        if sub.id == b"Properties70":
                            for prop in sub.elems:
                                k = prop.props[0].decode(errors="ignore")
                                if name == "Armature" and k == "Lcl Scaling":
                                    arm_scale = tuple(float(x) for x in prop.props[-3:])
                                elif name in ("hips", "head", "foot.L") and k == "Lcl Translation":
                                    bone_lcl_t[name] = tuple(round(float(x), 4) for x in prop.props[-3:])
                elif obj.id == b"Geometry":
                    for sub in obj.elems:
                        if sub.id == b"Vertices":
                            zs = sub.props[0][2::3]
                            vert_z_range = (round(float(min(zs)), 3), round(float(max(zs)), 3))

    print(
        f"[EXPORT_SK] Exported {fbx_path} ({fbx_path.stat().st_size:,} bytes, ver={fbx_ver}, "
        f"UnitScaleFactor={unit_sf}, ArmatureScale={arm_scale}, vertZ={vert_z_range}, bones_cm={bone_lcl_t})"
    )
    if unit_sf is None or abs(unit_sf - 1.0) > 1e-4:
        raise RuntimeError(f"FBX UnitScaleFactor must be 1.0 (cm), got {unit_sf}")
    if any(abs(s - 1.0) > 1e-4 for s in arm_scale):
        raise RuntimeError(f"FBX Armature Lcl Scaling must be (1,1,1), got {arm_scale}")
    if not (167.5 <= vert_z_range[1] <= 168.5 and abs(vert_z_range[0]) < 0.1):
        raise RuntimeError(f"FBX mesh Z bounds must be [0, 168] cm, got {vert_z_range}")
    if not (78.0 <= bone_lcl_t.get("hips", (0, 0, 0))[1] <= 86.0):
        raise RuntimeError(f"FBX hips Lcl Translation must be ~82.7 cm, got {bone_lcl_t.get('hips')}")
    if not (36.0 <= bone_lcl_t.get("foot.L", (0, 0, 0))[1] <= 41.0):
        raise RuntimeError(f"FBX foot.L Lcl Translation must be ~38.43 cm, got {bone_lcl_t.get('foot.L')}")

    return {
        "fbx_version": fbx_ver,
        "unit_scale_factor": unit_sf,
        "armature_lcl_scaling": list(arm_scale),
        "geometry_vert_z_cm": list(vert_z_range),
        "sample_bone_lcl_translation_cm": {k: list(v) for k, v in bone_lcl_t.items()},
    }


def export_static_posed_copy(rig: bpy.types.Object, mesh_obj: bpy.types.Object, fbx_path: Path) -> Dict[str, Any]:
    """
    Pose Lin Suqiu into her classic subtle eerie P.T. standing hallway pose (in +X forward space!),
    bake evaluated static copy -> SM_Ghost_LinSuqiu.fbx (keeps MainMenu & legacy Scare matching SK hair!),
    then restore rest pose cleanly.
    """
    def aim_bone_world(bone_name: str, target_world_dir: Vector, twist_deg: float = 0.0) -> None:
        pb = rig.pose.bones.get(bone_name)
        if pb is None:
            return
        bpy.context.view_layer.update()
        cur_dir = (pb.tail - pb.head).normalized()
        tgt = target_world_dir.normalized()
        q_world = cur_dir.rotation_difference(tgt)
        m_cur = pb.matrix.copy()
        head_p = pb.head.copy()
        m_new = Matrix.Translation(head_p) @ q_world.to_matrix().to_4x4() @ Matrix.Translation(-head_p) @ m_cur
        if abs(twist_deg) > 1e-4:
            m_new = m_new @ Matrix.Rotation(math.radians(twist_deg), 4, "Y")
        pb.matrix = m_new
        bpy.context.view_layer.update()

    # NOTE: Rig is now +X Forward, +Y = Char Right (-X_orig -> +Y_new? Wait: Rz(+90):
    #   orig (-Y fwd) -> +X fwd; orig (-X left) -> -Y (UE5 +Y Right? Wait: Rz(+90)*(x,y,z)=(-y, x, z)):
    #   orig Left (-X) -> -Y; orig Right (+X) -> +Y! Let's respect exact transformed bone directions!)
    # Forward slouch (+X), eerie ~9-deg head tilt toward her left (-Y), relaxed hanging crooked arms:
    aim_bone_world("spine", Vector((0.045, 0.015, 1.0)))
    aim_bone_world("chest", Vector((0.060, 0.010, 1.0)))
    aim_bone_world("upperchest", Vector((0.055, -0.005, 1.0)))
    aim_bone_world("neck", Vector((0.065, -0.070, 0.995)))
    aim_bone_world("head", Vector((0.050, -0.165, 0.985)), twist_deg=-2.0)

    # Relaxed hanging arms (shoulder.L is along -Y, shoulder.R is along +Y!)
    aim_bone_world("shoulder.L", Vector((0.05, -0.96, -0.26)))
    aim_bone_world("upperarm.L", Vector((-0.03, -0.20, -0.979)), twist_deg=-3.0)
    aim_bone_world("forearm.L", Vector((0.20, -0.11, -0.973)))
    aim_bone_world("hand.L", Vector((0.16, -0.06, -0.985)))

    aim_bone_world("shoulder.R", Vector((0.04, 0.96, -0.27)))
    aim_bone_world("upperarm.R", Vector((-0.06, 0.18, -0.982)), twist_deg=3.0)
    aim_bone_world("forearm.R", Vector((0.26, 0.11, -0.959)))
    aim_bone_world("hand.R", Vector((0.20, 0.07, -0.977)))

    # Subtle natural hair gravity drape
    aim_bone_world("hair_L_1", Vector((0.02, 0.03, -0.999)))
    aim_bone_world("hair_L_2", Vector((0.02, 0.04, -0.999)))
    aim_bone_world("hair_R_1", Vector((0.02, -0.03, -0.999)))
    aim_bone_world("hair_R_2", Vector((0.02, -0.04, -0.999)))
    aim_bone_world("hair_B_1", Vector((-0.08, 0.0, -0.997)))
    aim_bone_world("hair_B_2", Vector((-0.05, 0.0, -0.999)))

    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    ev = mesh_obj.evaluated_get(deps)
    me_eval = ev.to_mesh(preserve_all_data_layers=True, depsgraph=deps)
    me_copy = me_eval.copy()
    me_copy.name = "SM_Ghost_LinSuqiu_Mesh"
    ev.to_mesh_clear()

    # Ground exact min_z to 0.000
    z_min = min(v.co.z for v in me_copy.vertices)
    if abs(z_min) > 1e-6:
        me_copy.transform(Matrix.Translation((0.0, 0.0, -z_min)))
    me_copy.polygons.foreach_set("use_smooth", [True] * len(me_copy.polygons))

    sm_obj = bpy.data.objects.new("SM_Ghost_LinSuqiu", me_copy)
    bpy.context.scene.collection.objects.link(sm_obj)

    fbx_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    sm_obj.select_set(True)
    bpy.context.view_layer.objects.active = sm_obj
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
    me_copy.calc_loop_triangles()
    sm_info = {
        "fbx_file": f"RawAssets/Characters/{fbx_path.name}",
        "file_size_bytes": fbx_path.stat().st_size,
        "vertices": len(me_copy.vertices),
        "triangles": len(me_copy.loop_triangles),
    }
    print(f"[EXPORT_SM] Exported {fbx_path} ({sm_info['triangles']} tris, {sm_info['file_size_bytes']:,} bytes)")

    # Remove temp static copy & restore clean rest pose on rig
    bpy.data.objects.remove(sm_obj, do_unlink=True)
    bpy.data.meshes.remove(me_copy, do_unlink=True)
    for pb in rig.pose.bones:
        pb.location = (0, 0, 0)
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()
    return sm_info


# ---------------------------------------------------------------------------
# BEFORE vs AFTER + Forward-Bend QA Verification Renders
# ---------------------------------------------------------------------------
def render_qa_verification_sheets(qa_dir: Path, sk_fbx: Path) -> Dict[str, str]:
    """
    1. Render BEFORE (original lin_suqiu.glb with 309-tri hair) from Front, 3/4, Side, Back.
    2. Re-import ACTUAL exported SK_Ghost_LinSuqiu.fbx into a fresh Blender scene to verify:
       - Exact 35 bones, root = 'root' (no wrapper 'Armature' bone!)
       - Exact 168cm height, +X forward, 6 material slots
       - AFTER renders: Front, 3/4, Side, Back (rest pose) + Forward-Bowed WardrobeSniff pose + Head-Tilt pose!
    3. Stitch crisp labeled BEFORE vs AFTER and POSED QA sheets with Pillow!
    """
    qa_dir.mkdir(parents=True, exist_ok=True)
    tmp_dir = qa_dir / "_qa_frames"
    tmp_dir.mkdir(parents=True, exist_ok=True)

    def setup_eevee_and_lights(fwd_axis: str = "+X"):
        sc = bpy.context.scene
        sc.render.engine = "BLENDER_EEVEE_NEXT"
        sc.eevee.taa_render_samples = 24
        sc.render.resolution_x = 512
        sc.render.resolution_y = 580
        sc.render.image_settings.file_format = "PNG"
        sc.view_settings.view_transform = "AgX"
        if not sc.world:
            sc.world = bpy.data.worlds.new("QAWorld")
        sc.world.use_nodes = True
        bg = sc.world.node_tree.nodes.get("Background")
        if bg:
            bg.inputs[0].default_value = (0.025, 0.036, 0.052, 1.0)
            bg.inputs[1].default_value = 0.35

        def add_area(name, loc, tgt, col, energy, size=0.9):
            ld = bpy.data.lights.new(name, "AREA")
            ld.energy = energy
            ld.color = col
            ld.size = size
            lo = bpy.data.objects.new(name, ld)
            sc.collection.objects.link(lo)
            lo.location = Vector(loc)
            lo.rotation_euler = (Vector(tgt) - lo.location).to_track_quat("-Z", "Y").to_euler()

        if fwd_axis == "+X":
            add_area("KeyFront", (1.72, -0.52, 1.78), (0, 0, 1.42), (1.0, 0.94, 0.84), 76.0, 0.85)
            add_area("FillSide", (0.72, +1.15, 1.52), (0, 0, 1.40), (0.58, 0.78, 1.0), 32.0, 1.0)
            add_area("MoonRim",  (-1.52, -0.10, 1.92), (0, 0, 1.42), (0.45, 0.74, 1.0), 120.0, 1.0)
        else:
            add_area("KeyFront", (0.52, -1.72, 1.78), (0, 0, 1.42), (1.0, 0.94, 0.84), 76.0, 0.85)
            add_area("FillSide", (-1.15, -0.72, 1.52), (0, 0, 1.40), (0.58, 0.78, 1.0), 32.0, 1.0)
            add_area("MoonRim",  (0.10, +1.52, 1.92), (0, 0, 1.42), (0.45, 0.74, 1.0), 120.0, 1.0)

        cd = bpy.data.cameras.new("QACam")
        cd.lens = 50.0
        cam = bpy.data.objects.new("QACam", cd)
        sc.collection.objects.link(cam)
        sc.camera = cam
        return sc, cam

    # --- 1) BEFORE: Original lin_suqiu.glb (scaled to 168cm, -Y forward) ---
    reset_scene_metric()
    bpy.ops.import_scene.gltf(filepath=str(SRC_LIN_RIG_GLB))
    for o in list(bpy.data.objects):
        if o.name.startswith("Icosphere"):
            bpy.data.objects.remove(o, do_unlink=True)
    rig_b = bpy.data.objects["LinSuQiuRig"]
    if rig_b.animation_data:
        for tr in rig_b.animation_data.nla_tracks: tr.mute = True
        rig_b.animation_data.action = None
    for pb in rig_b.pose.bones:
        pb.location=(0,0,0); pb.rotation_mode="XYZ"; pb.rotation_euler=(0,0,0); pb.scale=(1,1,1)
    bpy.context.view_layer.update()
    m_b = bpy.data.objects["LinSuQiu"]
    bm_b = bmesh.new(); bm_b.from_mesh(m_b.data)
    uv_b = bm_b.loops.layers.uv.active
    for f in bm_b.faces:
        for l in f.loops: l[uv_b].uv.y += 1.0
    bm_b.to_mesh(m_b.data); bm_b.free()
    m_b.data.polygons.foreach_set("use_smooth", [True]*len(m_b.data.polygons))

    sc, cam = setup_eevee_and_lights("-Y")
    before_views = [
        ("front", (0.0, -1.14, 1.50), (0.0, 0.0, 1.44)),
        ("3q",    (-0.76, -0.88, 1.52), (0.0, 0.0, 1.44)),
        ("side",  (-1.14, -0.04, 1.50), (0.0, 0.0, 1.43)),
        ("back",  (0.0, +1.22, 1.48), (0.0, 0.0, 1.40)),
    ]
    before_paths = []
    for vn, loc, tgt in before_views:
        cam.location = Vector(loc)
        cam.rotation_euler = (Vector(tgt) - cam.location).to_track_quat("-Z", "Y").to_euler()
        p = tmp_dir / f"before_{vn}.png"
        sc.render.filepath = str(p)
        bpy.ops.render.render(write_still=True)
        before_paths.append(str(p))

    # --- 2) AFTER: Re-import ACTUAL exported SK_Ghost_LinSuqiu.fbx (+X forward, native cm!) ---
    reset_scene_metric()
    bpy.ops.import_scene.fbx(filepath=str(sk_fbx))
    sk_arm = [o for o in bpy.data.objects if o.type == "ARMATURE"][0]
    sk_mesh = [o for o in bpy.data.objects if o.type == "MESH"][0]

    # Verify re-imported FBX skeleton & world-space height (~1.68 m in metric scene!)
    roots = [b.name for b in sk_arm.data.bones if b.parent is None]
    mw_m = sk_mesh.matrix_world
    zs_reimp = [(mw_m @ v.co).z for v in sk_mesh.data.vertices]
    print(
        f"[QA_FBX_REIMPORT] armature={sk_arm.name}, scale={tuple(round(s,4) for s in sk_arm.scale)}, "
        f"bones={len(sk_arm.data.bones)}, roots={roots}, world_z=[{min(zs_reimp):.3f},{max(zs_reimp):.3f}]m, "
        f"slots={[m.name for m in sk_mesh.data.materials]}"
    )
    if roots != ["root"] or len(sk_arm.data.bones) != 35:
        raise RuntimeError(f"FBX skeleton verification failed: bones={len(sk_arm.data.bones)}, roots={roots}")
    if not (1.66 <= max(zs_reimp) <= 1.70):
        raise RuntimeError(f"Re-imported FBX world height mismatch: {max(zs_reimp):.3f}m (expected 1.68m)")

    # Re-bind our exact DirectX PBR preview materials in-place (preserving FBX slot order!)
    for idx, m in enumerate(list(sk_mesh.data.materials)):
        base = (m.name if m else "").split(".")[0]
        if base.startswith("MAT_Ghost_"):
            sk_mesh.data.materials[idx] = wire_ghost_preview_material(base)

    sc, cam = setup_eevee_and_lights("+X")
    after_views = [
        ("front", (1.12, 0.0, 1.46), (0.0, 0.0, 1.40)),
        ("3q",    (0.86, +0.74, 1.49), (0.0, 0.0, 1.40)),
        ("side",  (0.04, +1.12, 1.46), (0.0, 0.0, 1.39)),
        ("back",  (-1.20, 0.0, 1.44), (0.0, 0.0, 1.36)),
    ]
    after_paths = []
    for vn, loc, tgt in after_views:
        cam.location = Vector(loc)
        cam.rotation_euler = (Vector(tgt) - cam.location).to_track_quat("-Z", "Y").to_euler()
        p = tmp_dir / f"after_{vn}.png"
        sc.render.filepath = str(p)
        bpy.ops.render.render(write_still=True)
        after_paths.append(str(p))

    # --- 3) POSED DEFORMATION QA TESTS (Head Tilt, Forward-Bow Sniff, Full Standing) ---
    def aim_world(bone_name, tgt_dir, twist_deg=0.0):
        pb = sk_arm.pose.bones.get(bone_name)
        if pb is None:
            return
        bpy.context.view_layer.update()
        cur = (pb.tail - pb.head).normalized()
        q = cur.rotation_difference(tgt_dir.normalized())
        hp = pb.head.copy()
        m_new = Matrix.Translation(hp) @ q.to_matrix().to_4x4() @ Matrix.Translation(-hp) @ pb.matrix.copy()
        if abs(twist_deg) > 1e-4:
            m_new = m_new @ Matrix.Rotation(math.radians(twist_deg), 4, "Y")
        pb.matrix = m_new
        bpy.context.view_layer.update()

    def clear_pose():
        for pb in sk_arm.pose.bones:
            pb.location=(0,0,0); pb.rotation_mode="QUATERNION"; pb.rotation_quaternion=(1,0,0,0); pb.scale=(1,1,1)
        bpy.context.view_layer.update()

    posed_paths = []

    # Pose A: Eerie 22-deg Head Tilt + Relaxed Hanging Arms (verifies ZERO neck tear & smooth shoulders/wrists!)
    clear_pose()
    aim_world("spine", Vector((0.06, 0.0, 1.0)))
    aim_world("chest", Vector((0.08, 0.0, 1.0)))
    aim_world("neck", Vector((0.10, -0.18, 0.98)))
    aim_world("head", Vector((0.10, -0.36, 0.93)), twist_deg=-4.0)
    aim_world("shoulder.L", Vector((0.05, -0.96, -0.26)))
    aim_world("upperarm.L", Vector((-0.03, -0.20, -0.98)))
    aim_world("forearm.L", Vector((0.20, -0.10, -0.97)))
    aim_world("shoulder.R", Vector((0.05, 0.96, -0.26)))
    aim_world("upperarm.R", Vector((-0.04, 0.18, -0.98)))
    aim_world("forearm.R", Vector((0.24, 0.10, -0.96)))
    # Natural gravity hair follow
    aim_world("hair_L_1", Vector((0.02, 0.08, -0.996)))
    aim_world("hair_L_2", Vector((0.02, 0.05, -0.998)))
    aim_world("hair_R_1", Vector((0.02, 0.04, -0.999)))
    aim_world("hair_R_2", Vector((0.02, 0.02, -0.999)))
    aim_world("hair_B_1", Vector((-0.08, 0.04, -0.996)))
    aim_world("hair_B_2", Vector((-0.05, 0.02, -0.998)))
    cam.location = Vector((1.05, -0.22, 1.44))
    cam.rotation_euler = (Vector((0.0, 0.0, 1.38)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    p_tilt = tmp_dir / "pose_head_tilt_closeup.png"
    sc.render.filepath = str(p_tilt)
    bpy.ops.render.render(write_still=True)
    posed_paths.append(("Head-Tilt 22deg Close-Up (Throat/Shoulder Check)", str(p_tilt)))

    # Pose B: Stride / Left-Knee Bend Full-Body Check (verifies 168cm silhouette + ZERO left-calf ankle spike!)
    aim_world("thigh.L", Vector((0.36, -0.02, -0.93)))
    aim_world("shin.L", Vector((-0.38, -0.02, -0.92)))
    aim_world("thigh.R", Vector((-0.18, 0.02, -0.98)))
    aim_world("shin.R", Vector((-0.26, 0.02, -0.96)))
    cam.location = Vector((2.55, +1.05, 0.90))
    cam.rotation_euler = (Vector((0.0, 0.0, 0.82)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    p_full = tmp_dir / "pose_full_standing.png"
    sc.render.filepath = str(p_full)
    bpy.ops.render.render(write_still=True)
    posed_paths.append(("Stride + Left-Knee Bend (Zero Calf Spike!)", str(p_full)))

    # Pose C & D: Extreme Forward-Bowed WardrobeSniff pose (30-deg spine + 20-deg chest + head crane + gravity hair drape!)
    clear_pose()
    aim_world("spine", Vector((0.38, 0.0, 0.925)))
    aim_world("chest", Vector((0.54, 0.0, 0.842)))
    aim_world("upperchest", Vector((0.58, 0.0, 0.815)))
    aim_world("neck", Vector((0.46, 0.04, 0.887)))
    aim_world("head", Vector((0.34, 0.06, 0.938)))
    aim_world("upperarm.L", Vector((0.35, -0.22, -0.91)))
    aim_world("forearm.L", Vector((0.68, -0.14, -0.72)))
    aim_world("upperarm.R", Vector((0.52, 0.20, -0.83)))
    aim_world("forearm.R", Vector((0.82, 0.12, -0.56)))
    # Gravity-draped hair hanging forward off shoulders without chest clipping!
    aim_world("hair_L_1", Vector((0.12, -0.06, -0.991)))
    aim_world("hair_L_2", Vector((0.06, -0.04, -0.997)))
    aim_world("hair_R_1", Vector((0.12, 0.06, -0.991)))
    aim_world("hair_R_2", Vector((0.06, 0.04, -0.997)))
    aim_world("hair_B_1", Vector((-0.24, 0.0, -0.971)))
    aim_world("hair_B_2", Vector((-0.12, 0.0, -0.993)))

    # 3/4 view of forward bow
    cam.location = Vector((1.28, +0.92, 1.38))
    cam.rotation_euler = (Vector((0.20, 0.0, 1.25)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    p_bow3q = tmp_dir / "pose_forward_bow_3q.png"
    sc.render.filepath = str(p_bow3q)
    bpy.ops.render.render(write_still=True)
    posed_paths.append(("Forward-Bow WardrobeSniff (3/4 Clip Check)", str(p_bow3q)))

    # Side view of forward bow
    cam.location = Vector((0.30, +1.55, 1.32))
    cam.rotation_euler = (Vector((0.20, 0.0, 1.22)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    p_bowside = tmp_dir / "pose_forward_bow_side.png"
    sc.render.filepath = str(p_bowside)
    bpy.ops.render.render(write_still=True)
    posed_paths.append(("Forward-Bow WardrobeSniff (Side Drape Check)", str(p_bowside)))

    # Stitch BOTH QA sheets cleanly with system Python Pillow
    before_after_png = qa_dir / "lin_suqiu_before_vs_after_qa.png"
    posed_qa_png = qa_dir / "lin_suqiu_posed_deformation_qa.png"
    stitch_code = r'''
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw

payload = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))

# 1. BEFORE vs AFTER 2x4 comparison
cw, ch, hdr, pad = 440, 498, 36, 10
w = cw * 4 + 6 + pad * 2
h = 2 * (ch + hdr + pad) + pad
im1 = Image.new("RGB", (w, h), (14, 16, 22))
d1 = ImageDraw.Draw(im1)
rows = [
    ("BEFORE: Original lin_suqiu.glb (309-tri opaque hair, 512px tex)   [Front | 3/4 | Side | Back]", payload["before"]),
    ("AFTER: SK_Ghost_LinSuqiu.fbx (2-Layer MakeHuman Hair + 2K PBR)   [Front | 3/4 | Side | Back]", payload["after"]),
]
for ri, (title, ps) in enumerate(rows):
    y0 = pad + ri * (ch + hdr + pad)
    d1.rectangle([pad, y0, w - pad, y0 + hdr], fill=(30, 36, 50))
    d1.text((pad + 12, y0 + 10), title, fill=(242, 246, 255))
    for ci, p in enumerate(ps):
        im1.paste(Image.open(p).convert("RGB").resize((cw, ch), Image.Resampling.LANCZOS), (pad + ci * (cw + 2), y0 + hdr))
im1.save(payload["out_ba"])

# 2. Posed Deformation QA (1x4 strip)
im2 = Image.new("RGB", (w, ch + hdr + pad * 2), (14, 16, 22))
d2 = ImageDraw.Draw(im2)
for ci, (lbl, p) in enumerate(payload["posed"]):
    x0 = pad + ci * (cw + 2)
    d2.rectangle([x0, pad, x0 + cw, pad + hdr], fill=(30, 36, 50))
    d2.text((x0 + 8, pad + 10), lbl, fill=(242, 246, 255))
    im2.paste(Image.open(p).convert("RGB").resize((cw, ch), Image.Resampling.LANCZOS), (x0, pad + hdr))
im2.save(payload["out_posed"])
print("Stitched QA sheets successfully.")
'''
    stitch_py = tmp_dir / "_stitch_qa.py"
    stitch_json = tmp_dir / "_stitch_qa.json"
    stitch_py.write_text(stitch_code, encoding="utf-8")
    stitch_json.write_text(
        json.dumps(
            {
                "before": before_paths,
                "after": after_paths,
                "posed": posed_paths,
                "out_ba": str(before_after_png),
                "out_posed": str(posed_qa_png),
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    proc = subprocess.run(["python", str(stitch_py), str(stitch_json)], capture_output=True, text=True, check=False)
    if proc.stdout:
        print(proc.stdout.strip())
    if proc.returncode != 0:
        raise RuntimeError(f"QA stitch failed:\n{proc.stderr}")
    return {"before_vs_after": str(before_after_png), "posed_qa": str(posed_qa_png)}


# ---------------------------------------------------------------------------
# Main Pipeline
# ---------------------------------------------------------------------------
def main() -> None:
    t0 = time.time()
    args = parse_args()

    if not SRC_LIN_RIG_GLB.is_file():
        raise FileNotFoundError(f"Missing rigged source GLB: {SRC_LIN_RIG_GLB}")

    OUT_CHAR_DIR.mkdir(parents=True, exist_ok=True)
    OUT_WORK_DIR.mkdir(parents=True, exist_ok=True)
    OUT_TEX_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Ensure MakeHuman hair assets are extracted from local zips
    cult_dir, long2_dir = ensure_hair_extracted()

    # 2. Extract 2K source textures from build/lin_suqiu_full.glb & generate DirectX PBR + Hair Masked Atlas
    with tempfile.TemporaryDirectory(prefix="lin_sk_tex_") as tmp_s:
        raw_dir = Path(tmp_s)
        tex_src_path, tex_max_res = extract_lin_source_textures(raw_dir)
        run_pillow_texture_generation(raw_dir, cult_dir, long2_dir)

    # 3. Load rigged 35-bone Lin Suqiu working copy
    reset_scene_metric()
    bpy.ops.import_scene.gltf(filepath=str(SRC_LIN_RIG_GLB))
    for o in list(bpy.data.objects):
        if o.name.startswith("Icosphere"):
            bpy.data.objects.remove(o, do_unlink=True)

    rig = bpy.data.objects["LinSuQiuRig"]
    mesh_obj = bpy.data.objects["LinSuQiu"]

    # Reset pose cleanly while keeping embedded actions intact in bpy.data.actions
    if rig.animation_data:
        for tr in rig.animation_data.nla_tracks:
            tr.mute = True
        rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.location = (0, 0, 0)
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()

    # 4. Repair topology, weld 1.5mm seams, shift UV V+1, smoothstep weights across all joints
    rep_info = repair_base_body_topology_and_weights(rig, mesh_obj)

    # 5. Fit & attach 2-layer MakeHuman hair with progressive physics-bone skinning
    hair_info = build_and_attach_makehuman_hair(rig, mesh_obj, rep_info["head_info"], cult_dir, long2_dir)

    # 6. Bind exact 6 UE5 material slots in-place
    slot_names = [
        "MAT_Ghost_FaceSkin",
        "MAT_Ghost_BodySkin",
        "MAT_Ghost_Dress",
        "MAT_Ghost_Hair",
        "MAT_Ghost_Eyes",
        "MAT_Ghost_Shoes",
    ]
    saved_mat_indices = [p.material_index for p in mesh_obj.data.polygons]
    mesh_obj.data.materials.clear()
    for sn in slot_names:
        mesh_obj.data.materials.append(wire_ghost_preview_material(sn))
    mesh_obj.data.polygons.foreach_set("material_index", saved_mat_indices)

    # 7. Bake scale strictly to 168.0 cm, grounded min_z=0.0, +X forward, rename Armature -> "Armature", normalize quats
    bake_info = bake_rig_and_mesh_to_ue5_space(rig, mesh_obj)

    # 8. Save master .blend atomically (shared read-only with anim-builder — 100% identical bone rest transforms!)
    import os
    tmp_blend = OUT_MASTER_BLEND.with_suffix(".blend.tmp")
    bpy.ops.wm.save_as_mainfile(filepath=str(tmp_blend), compress=True)
    os.replace(tmp_blend, OUT_MASTER_BLEND)
    print(f"[MASTER_BLEND] Atomically saved {OUT_MASTER_BLEND} ({OUT_MASTER_BLEND.stat().st_size:,} bytes)")

    # 9. Export SK_Ghost_LinSuqiu.fbx (SkeletalMesh + 35-bone Armature in native FBX cm, UnitScaleFactor=1.0)
    sk_fbx_audit = export_skeletal_fbx(rig, mesh_obj, OUT_SK_FBX)

    # 10. Export updated SM_Ghost_LinSuqiu.fbx (posed static copy with matching hair for MainMenu & legacy Scare)
    sm_info = None
    if not args.skip_static:
        sm_info = export_static_posed_copy(rig, mesh_obj, OUT_SM_FBX)

    # 11. Write lin_suqiu_skeletal_manifest.json
    mat_maps = {}
    for sn in slot_names:
        m = {
            "albedo": f"RawAssets/Characters/Textures/{sn}/T_{sn}_albedo.png",
            "normal": f"RawAssets/Characters/Textures/{sn}/T_{sn}_normal.png",
            "roughness": f"RawAssets/Characters/Textures/{sn}/T_{sn}_roughness.png",
        }
        if sn == "MAT_Ghost_Hair":
            m["alpha"] = f"RawAssets/Characters/Textures/{sn}/T_{sn}_alpha.png"
        for k, rel in m.items():
            fp = UE5_DEMO_DIR / rel
            if not fp.is_file() or fp.stat().st_size == 0:
                raise RuntimeError(f"Missing exported texture: {fp}")
        mat_maps[sn] = m

    manifest = {
        "schema_version": "1.0",
        "asset_id": "SK_Ghost_LinSuqiu",
        "source_rig_glb": "RawAssets/SourceModels/lin_suqiu.glb",
        "source_2k_textures_glb": tex_src_path,
        "source_texture_resolution_px": tex_max_res,
        "master_blend": "RawAssets/Characters/work/lin_suqiu_sk_master.blend",
        "skeletal_fbx": "RawAssets/Characters/SK_Ghost_LinSuqiu.fbx",
        "skeletal_fbx_bytes": OUT_SK_FBX.stat().st_size,
        "skeletal_fbx_cm_audit": sk_fbx_audit,
        "static_fbx": sm_info,
        "coordinate_convention": {
            "units": "Native FBX cm (scale_length=0.01, UnitScaleFactor=1.0, apply_scale_options=FBX_SCALE_NONE, Armature Lcl Scaling=(1,1,1); master .blend stays metric scale_length=1.0)",
            "forward_axis": "+X",
            "up_axis": "+Z",
            "armature_object_name": "Armature",
            "root_bone_name": "root",
            "height_cm": bake_info["dimensions_cm"]["z"],
            "min_z_cm": bake_info["bounds_min_cm"][2],
            "normal_format": "directx",
        },
        "geometry_and_rig": {
            "vertices": bake_info["vertices"],
            "triangles": bake_info["triangles"],
            "bone_count": bake_info["bone_count"],
            "bones": bake_info["bones"],
            "bounds_min_cm": bake_info["bounds_min_cm"],
            "bounds_max_cm": bake_info["bounds_max_cm"],
            "dimensions_cm": bake_info["dimensions_cm"],
            "unweighted_verts": bake_info["unweighted_verts"],
            "over4_influence_verts": bake_info["over4_influence_verts"],
            "antipodal_quat_keys_fixed": bake_info["antipodal_quat_keys_fixed"],
            "weight_repair_stats": rep_info["weight_repair_stats"],
        },
        "hair": {
            "hair_replaced": True,
            "strategy": "2-layer MakeHuman Community hair-card integration (inner straight curtain + outer ragged alpha-card strands)",
            "hair_vertices": hair_info["hair_vertices"],
            "hair_triangles": hair_info["hair_triangles"],
            "layer0_triangles": hair_info["layer0_triangles"],
            "layer1_triangles": hair_info["layer1_triangles"],
            "pruned_eye_blocking_islands": hair_info["pruned_bang_islands"],
            "material_slot": "MAT_Ghost_Hair",
            "ue5_master_material": "/Game/Materials/Master/M_Ghost_Hair_Masked",
            "alpha_clip_value": 0.33,
            "two_sided": True,
            "atlas_resolution": "2048x1024",
            "sources_and_licenses": HAIR_LAYERS_META,
            "required_credits": [m["attribution"] for m in HAIR_LAYERS_META],
        },
        "material_slots": slot_names,
        "textures": mat_maps,
    }
    OUT_MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[MANIFEST] Wrote {OUT_MANIFEST} ({OUT_MANIFEST.stat().st_size:,} bytes)")

    # 12. Optional QA Verification Renders (re-imports actual exported FBX!)
    if args.qa_dir:
        qa_out = render_qa_verification_sheets(Path(args.qa_dir), OUT_SK_FBX)
        print(f"[QA] Rendered verification sheets: {qa_out}")

    print(f"[DONE] Lin Suqiu Skeletal pipeline completed in {time.time() - t0:.2f}s.")


if __name__ == "__main__":
    main()

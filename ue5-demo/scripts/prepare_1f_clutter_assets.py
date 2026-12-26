#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
Xingfuli 404 (1999) — UE5 1F Corridor Clutter Props & Folk-Horror Chinese Decal Pipeline.

Produces:
  1. 13 high-detail, scale-calibrated UE5 FBX props in:
       d:\scare_game\ue5-demo\RawAssets\Props\SM_Prop_*.fbx
  2. Clean 1024x1024 PBR texture sets (Albedo sRGB, DirectX Normal -Y, Roughness, optional Metallic) in:
       d:\scare_game\ue5-demo\RawAssets\Props\Textures\
  3. 8 crisp 1999 Chinese folk-horror RGBA decal PNGs in:
       d:\scare_game\ue5-demo\RawAssets\Decals_CN\
  4. Complete UE5 placement & material manifest:
       d:\scare_game\ue5-demo\RawAssets\Props\clutter_manifest.json

Usage (Blender 4.5.17 headless — auto-invokes system Python with Pillow for high-res 2D textures & decals):
  F:\Blender\blender-4.5.17-windows-x64\blender.exe -b --factory-startup -P d:\scare_game\ue5-demo\scripts\prepare_1f_clutter_assets.py

Standalone texture/decal generation (system Python with Pillow + NumPy):
  python d:\scare_game\ue5-demo\scripts\prepare_1f_clutter_assets.py --textures-only [--glb-tex-dir <dir>]
"""

from __future__ import annotations

import argparse
import json
import math
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


# ==============================================================================
# 0. PATHS & SHARED CONSTANTS
# ==============================================================================

SCRIPT_PATH = Path(__file__).resolve()
DEMO_ROOT = SCRIPT_PATH.parent.parent
REPO_ROOT = DEMO_ROOT.parent
RAW_ASSETS_DIR = DEMO_ROOT / "RawAssets"
PROPS_DIR = RAW_ASSETS_DIR / "Props"
PROPS_TEX_DIR = PROPS_DIR / "Textures"
DECALS_CN_DIR = RAW_ASSETS_DIR / "Decals_CN"
MANIFEST_OUT_PATH = PROPS_DIR / "clutter_manifest.json"

GODOT_MODELS_DIR = REPO_ROOT / "godot-client" / "assets" / "models"
BICYCLE_GLB_PATH = GODOT_MODELS_DIR / "barrier_rusted_bicycle.glb"
COAL_CRATE_GLB_PATH = GODOT_MODELS_DIR / "prop_402_coal_crate_90s.glb"

WINDOWS_FONTS_DIR = Path(r"C:\Windows\Fonts")

# Existing architectural MI_* materials built by build_pt_demo.py
ARCH_MI_SLOTS = {
    "MI_Metal_RustedIron",
    "MI_Metal_GalvanizedPipe",
    "MI_Metal_GreenPaintedRust",
    "MI_Brass_Hardware",
    "MI_Wood_AgedDoor",
    "MI_Wood_PeelingPaint",
    "MI_Ceramic_Porcelain",
}


# ==============================================================================
# 1. SYSTEM PYTHON (PILLOW + NUMPY) TEXTURE & 1999 CHINESE DECAL GENERATOR
# ==============================================================================

def _pick_font(candidates: List[str], size: int) -> Any:
    from PIL import ImageFont  # type: ignore

    for name in candidates:
        p = WINDOWS_FONTS_DIR / name
        if p.is_file():
            try:
                return ImageFont.truetype(str(p), size)
            except Exception:
                pass
    return ImageFont.load_default()


def _fbm_noise_2d(h: int, w: int, seed: int = 1, octaves: int = 5, base_freq: int = 4) -> Any:
    """Deterministic multi-octave smooth value noise in [0, 1] using pure NumPy + Pillow Bicubic."""
    import numpy as np  # type: ignore
    from PIL import Image  # type: ignore

    rng = np.random.default_rng(seed)
    acc = np.zeros((h, w), dtype=np.float32)
    amp = 1.0
    norm = 0.0
    freq = base_freq
    for _ in range(octaves):
        gh = max(2, min(h, freq))
        gw = max(2, min(w, freq))
        grid = rng.random((gh, gw), dtype=np.float32)
        im = Image.fromarray((grid * 255.0).astype(np.uint8), mode="L")
        up = np.asarray(im.resize((w, h), Image.Resampling.BICUBIC), dtype=np.float32) / 255.0
        acc += up * amp
        norm += amp
        amp *= 0.52
        freq *= 2
    return np.clip(acc / max(norm, 1e-6), 0.0, 1.0)


def _height_to_normal_dx(height: Any, strength: float = 2.5) -> Any:
    """
    Convert a float32 heightmap [0, 1] into an RGB uint8 DirectX normal map (-Y green channel).
    UE5 expects DirectX normal maps (flip_green_channel=False):
      +X -> Red > 128, +Y (down in image space for DX) -> Green > 128.
    """
    import numpy as np  # type: ignore

    # Tileable roll gradients
    dhdx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5 * strength
    dhdy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5 * strength
    nx = -dhdx
    # DirectX: down in texture V (+row) corresponds to -Y in OpenGL -> +dhdy in DX normal G
    ny = dhdy
    nz = np.ones_like(height, dtype=np.float32)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    nx *= inv_len
    ny *= inv_len
    nz *= inv_len
    rgb = np.stack([
        np.clip((nx * 0.5 + 0.5) * 255.0, 0, 255),
        np.clip((ny * 0.5 + 0.5) * 255.0, 0, 255),
        np.clip((nz * 0.5 + 0.5) * 255.0, 0, 255),
    ], axis=-1).astype(np.uint8)
    return rgb


def _save_pbr_set(
    out_dir: Path,
    prefix: str,
    albedo_rgb: Any,
    height_map: Any,
    rough_map: Any,
    normal_strength: float = 2.4,
    metallic_map: Any = None,
) -> Dict[str, str]:
    import numpy as np  # type: ignore
    from PIL import Image  # type: ignore

    out_dir.mkdir(parents=True, exist_ok=True)
    alb_path = out_dir / f"{prefix}_albedo.png"
    nor_path = out_dir / f"{prefix}_normal_dx.png"
    rgh_path = out_dir / f"{prefix}_roughness.png"

    Image.fromarray(np.clip(albedo_rgb, 0, 255).astype(np.uint8), mode="RGB").save(alb_path, compress_level=4)
    nor_rgb = _height_to_normal_dx(height_map.astype(np.float32), strength=normal_strength)
    Image.fromarray(nor_rgb, mode="RGB").save(nor_path, compress_level=4)
    Image.fromarray(np.clip(rough_map * 255.0, 0, 255).astype(np.uint8), mode="L").save(rgh_path, compress_level=4)

    maps = {
        "albedo": f"RawAssets/Props/Textures/{alb_path.name}",
        "normal": f"RawAssets/Props/Textures/{nor_path.name}",
        "roughness": f"RawAssets/Props/Textures/{rgh_path.name}",
    }
    if metallic_map is not None:
        met_path = out_dir / f"{prefix}_metallic.png"
        Image.fromarray(np.clip(metallic_map * 255.0, 0, 255).astype(np.uint8), mode="L").save(met_path, compress_level=4)
        maps["metallic"] = f"RawAssets/Props/Textures/{met_path.name}"
    return maps


def _convert_glb_tex_set(
    glb_tex_dir: Optional[Path],
    out_dir: Path,
    prefix: str,
    bc_name: str,
    n_name: Optional[str],
    r_name: Optional[str],
    fallback_rgb: Tuple[int, int, int],
    fallback_rough: float,
    metallic_val: Optional[float] = None,
    seed: int = 10,
    size: int = 1024,
) -> Dict[str, str]:
    """
    Upgrade extracted GLB textures to 1024x1024 PNGs and convert glTF OpenGL normal (+Y)
    strictly to UE5 DirectX normal (-Y by inverting green channel!).
    """
    import numpy as np  # type: ignore
    from PIL import Image, ImageFilter  # type: ignore

    out_dir.mkdir(parents=True, exist_ok=True)
    fine = _fbm_noise_2d(size, size, seed=seed, octaves=5, base_freq=16)

    bc_src = (glb_tex_dir / bc_name) if (glb_tex_dir and bc_name) else None
    if bc_src and bc_src.is_file():
        im_bc = Image.open(bc_src).convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
        arr_bc = np.asarray(im_bc, dtype=np.float32)
        # Add subtle high-frequency micro-grime variation so 512px->1024px reads razor sharp in UE5
        arr_bc = np.clip(arr_bc * (0.90 + 0.20 * fine[:, :, None]), 0, 255)
    else:
        base = np.array(fallback_rgb, dtype=np.float32)[None, None, :]
        arr_bc = np.clip(base * (0.78 + 0.44 * fine[:, :, None]), 0, 255)

    n_src = (glb_tex_dir / n_name) if (glb_tex_dir and n_name) else None
    if n_src and n_src.is_file():
        im_n = Image.open(n_src).convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
        arr_n = np.asarray(im_n, dtype=np.uint8).copy()
        # CRITICAL: glTF 2.0 normal maps are OpenGL (+Y green); UE5 expects DirectX (-Y green)!
        arr_n[:, :, 1] = 255 - arr_n[:, :, 1]
    else:
        arr_n = _height_to_normal_dx(fine, strength=2.2)

    r_src = (glb_tex_dir / r_name) if (glb_tex_dir and r_name) else None
    if r_src and r_src.is_file():
        im_r = Image.open(r_src).convert("L").resize((size, size), Image.Resampling.LANCZOS)
        arr_r = np.asarray(im_r, dtype=np.float32) / 255.0
        arr_r = np.clip(arr_r * 0.92 + fine * 0.08, 0.06, 0.98)
    else:
        arr_r = np.clip(fallback_rough + (fine - 0.5) * 0.26, 0.08, 0.98)

    alb_path = out_dir / f"{prefix}_albedo.png"
    nor_path = out_dir / f"{prefix}_normal_dx.png"
    rgh_path = out_dir / f"{prefix}_roughness.png"
    Image.fromarray(arr_bc.astype(np.uint8), mode="RGB").save(alb_path, compress_level=4)
    Image.fromarray(arr_n, mode="RGB").save(nor_path, compress_level=4)
    Image.fromarray((arr_r * 255.0).astype(np.uint8), mode="L").save(rgh_path, compress_level=4)

    maps = {
        "albedo": f"RawAssets/Props/Textures/{alb_path.name}",
        "normal": f"RawAssets/Props/Textures/{nor_path.name}",
        "roughness": f"RawAssets/Props/Textures/{rgh_path.name}",
    }
    if metallic_val is not None:
        # Modulate metallic slightly by inverse rust/roughness
        met = np.clip(metallic_val * (1.15 - arr_r * 0.55), 0.0, 1.0)
        met_path = out_dir / f"{prefix}_metallic.png"
        Image.fromarray((met * 255.0).astype(np.uint8), mode="L").save(met_path, compress_level=4)
        maps["metallic"] = f"RawAssets/Props/Textures/{met_path.name}"
    return maps


def generate_all_prop_textures(glb_tex_dir: Optional[Path] = None) -> Dict[str, Dict[str, Any]]:
    """Generate crisp 1024x1024 PBR texture sets (DirectX normals!) for all 13 props."""
    import numpy as np  # type: ignore
    from PIL import Image, ImageDraw, ImageFilter  # type: ignore

    PROPS_TEX_DIR.mkdir(parents=True, exist_ok=True)
    S = 1024
    catalog: Dict[str, Dict[str, Any]] = {}

    # ------------------------------------------------------------------
    # 1-5. Rusted 28-inch Bicycle PBR sets (extracted + DX-inverted + enhanced)
    # ------------------------------------------------------------------
    catalog["MI_Prop_BicycleFrame"] = {
        "maps": _convert_glb_tex_set(
            glb_tex_dir, PROPS_TEX_DIR, "T_Prop_BicycleFrame",
            "T_BC_BlackFrame_BC.png", "T_BC_BlackFrame_N.png", "T_BC_BlackFrame_R.png",
            fallback_rgb=(28, 30, 32), fallback_rough=0.46, metallic_val=0.72, seed=101,
        ),
        "roughness_mult": 0.88, "metallic_scalar": 0.65, "normal_strength": 1.0,
        "role": "1999 chipped black-lacquer steel 28-inch bicycle frame with rust flecks",
    }
    catalog["MI_Prop_BicycleChrome"] = {
        "maps": _convert_glb_tex_set(
            glb_tex_dir, PROPS_TEX_DIR, "T_Prop_BicycleChrome",
            "T_BC_RustedChrome_BC.png", "T_BC_RustedChrome_N.png", "T_BC_RustedChrome_R.png",
            fallback_rgb=(156, 148, 138), fallback_rough=0.38, metallic_val=0.88, seed=102,
        ),
        "roughness_mult": 0.78, "metallic_scalar": 0.85, "normal_strength": 1.05,
        "role": "Pitted oxidized chrome rims, handlebars, and spokes",
    }
    catalog["MI_Prop_BicycleSaddle"] = {
        "maps": _convert_glb_tex_set(
            glb_tex_dir, PROPS_TEX_DIR, "T_Prop_BicycleSaddle",
            "T_BC_Saddle_BC.png", "T_BC_Saddle_N.png", "T_BC_Saddle_R.png",
            fallback_rgb=(68, 42, 26), fallback_rough=0.68, metallic_val=None, seed=103,
        ),
        "roughness_mult": 0.92, "metallic_scalar": 0.0, "normal_strength": 1.0,
        "role": "Cracked vintage dark-brown cowhide spring saddle",
    }
    catalog["MI_Prop_BicycleRust"] = {
        "maps": _convert_glb_tex_set(
            glb_tex_dir, PROPS_TEX_DIR, "T_Prop_BicycleRust",
            "T_BC_Rust_BC.png", "T_BC_Rust_N.png", "T_BC_Rust_R.png",
            fallback_rgb=(96, 52, 32), fallback_rough=0.76, metallic_val=0.42, seed=104,
        ),
        "roughness_mult": 0.95, "metallic_scalar": 0.40, "normal_strength": 1.15,
        "role": "Heavy rust corrosion on bicycle chain, crankset, and luggage rack",
    }
    # Aged bicycle rubber tires with fine ribbed tread
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
    n_rub = _fbm_noise_2d(S, S, seed=105, octaves=5, base_freq=14)
    tread = 0.5 + 0.5 * np.sin(xx * 2.0 * math.pi * 64.0 + np.sin(yy * 2.0 * math.pi * 16.0) * 1.4)
    h_rub = np.clip(tread * 0.65 + n_rub * 0.35, 0.0, 1.0)
    dust = np.clip((n_rub - 0.55) * 1.8, 0.0, 1.0)
    alb_rub = np.zeros((S, S, 3), dtype=np.float32)
    alb_rub[:, :, 0] = 24 + dust * 42 + tread * 6
    alb_rub[:, :, 1] = 24 + dust * 39 + tread * 6
    alb_rub[:, :, 2] = 26 + dust * 34 + tread * 6
    rgh_rub = np.clip(0.80 + dust * 0.14 - tread * 0.06, 0.55, 0.96)
    catalog["MI_Prop_BicycleRubber"] = {
        "maps": _save_pbr_set(PROPS_TEX_DIR, "T_Prop_BicycleRubber", alb_rub, h_rub, rgh_rub, normal_strength=3.0),
        "roughness_mult": 0.95, "metallic_scalar": 0.0, "normal_strength": 1.1,
        "role": "Dusty weathered vulcanized rubber tires and handlebar grips",
    }

    # ------------------------------------------------------------------
    # 6. Galvanized/Enamel Water Bucket (galvanized zinc spangle + rust rim + damp waterline)
    # ------------------------------------------------------------------
    n_b1 = _fbm_noise_2d(S, S, seed=201, octaves=6, base_freq=10)
    n_b2 = _fbm_noise_2d(S, S, seed=202, octaves=4, base_freq=28)
    spangle = np.floor(n_b2 * 5.0) / 5.0
    # Horizontal rolled strengthening ribs & damp stain band near bottom (v near 0/1)
    ribs = np.exp(-((yy - 0.25) / 0.018) ** 2) + np.exp(-((yy - 0.72) / 0.018) ** 2)
    rust_mask = np.clip((n_b1 - 0.62) * 3.8 + np.exp(-((yy - 0.94) / 0.05) ** 2) * 0.8 + np.exp(-((yy - 0.04) / 0.04) ** 2) * 0.7, 0.0, 1.0)
    alb_b = np.zeros((S, S, 3), dtype=np.float32)
    base_z = 112.0 + spangle * 36.0 + n_b1 * 20.0
    alb_b[:, :, 0] = base_z * (1 - rust_mask) + (98 + n_b2 * 30) * rust_mask
    alb_b[:, :, 1] = (base_z + 4) * (1 - rust_mask) + (52 + n_b2 * 18) * rust_mask
    alb_b[:, :, 2] = (base_z + 8) * (1 - rust_mask) + (30 + n_b2 * 12) * rust_mask
    # Wet streaks trickling down side
    streaks = np.clip(_fbm_noise_2d(S, S, seed=203, octaves=4, base_freq=24) - 0.52, 0.0, 1.0)
    alb_b *= (1.0 - streaks[:, :, None] * 0.28)
    h_b = np.clip(0.5 + ribs * 0.35 + n_b2 * 0.14 - rust_mask * 0.18, 0.0, 1.0)
    rgh_b = np.clip(0.38 + rust_mask * 0.44 - streaks * 0.16 + spangle * 0.12, 0.15, 0.92)
    met_b = np.clip(0.84 * (1.0 - rust_mask * 0.82), 0.05, 0.92)
    catalog["MI_Prop_EnamelBucket"] = {
        "maps": _save_pbr_set(PROPS_TEX_DIR, "T_Prop_EnamelBucket", alb_b, h_b, rgh_b, normal_strength=2.4, metallic_map=met_b),
        "roughness_mult": 0.90, "metallic_scalar": 0.75, "normal_strength": 1.05,
        "role": "Weathered galvanized steel leak-catching bucket with spangle patina and rim rust",
    }

    # ------------------------------------------------------------------
    # 7. Glossy Dark Rainwater Surface inside Bucket (concentric drip ripples!)
    # ------------------------------------------------------------------
    dx = xx - 0.48
    dy = yy - 0.51
    dist = np.sqrt(dx * dx + dy * dy)
    ripples = np.sin(dist * 72.0) * np.exp(-dist * 5.2) * 0.5 + np.sin(dist * 128.0) * np.exp(-dist * 8.5) * 0.25
    n_w = _fbm_noise_2d(S, S, seed=204, octaves=3, base_freq=8)
    h_w = np.clip(0.5 + ripples * 0.38 + (n_w - 0.5) * 0.06, 0.0, 1.0)
    alb_w = np.zeros((S, S, 3), dtype=np.float32)
    # Murky rusty-greenish dark rainwater (catches bright specular Lumen reflection!)
    alb_w[:, :, 0] = 16 + n_w * 10
    alb_w[:, :, 1] = 22 + n_w * 12
    alb_w[:, :, 2] = 18 + n_w * 10
    rgh_w = np.full((S, S), 0.032, dtype=np.float32)
    catalog["MI_Prop_DarkRippleWater"] = {
        "maps": _save_pbr_set(PROPS_TEX_DIR, "T_Prop_DarkRippleWater", alb_w, h_w, rgh_w, normal_strength=3.6),
        "roughness_mult": 0.85, "metallic_scalar": 0.02, "normal_strength": 1.25,
        "role": "Mirror-glossy dark standing rainwater with concentric drip ripples inside leak bucket",
    }

    # ------------------------------------------------------------------
    # 8. Battered 1999 Cardboard Moving Box (kraft paper + damp base + Chinese stencil!)
    # ------------------------------------------------------------------
    n_c1 = _fbm_noise_2d(S, S, seed=301, octaves=6, base_freq=10)
    n_c2 = _fbm_noise_2d(S, S, seed=302, octaves=4, base_freq=36)
    corrug = 0.5 + 0.5 * np.sin(yy * 2.0 * math.pi * 88.0)
    damp_bot = np.clip((yy - 0.72) / 0.28 + (n_c1 - 0.5) * 0.35, 0.0, 1.0)
    alb_c = np.zeros((S, S, 3), dtype=np.float32)
    alb_c[:, :, 0] = (146 + n_c1 * 28 - n_c2 * 14) * (1.0 - damp_bot * 0.42)
    alb_c[:, :, 1] = (114 + n_c1 * 22 - n_c2 * 12) * (1.0 - damp_bot * 0.44)
    alb_c[:, :, 2] = (76 + n_c1 * 16 - n_c2 * 10) * (1.0 - damp_bot * 0.45)

    im_cb = Image.fromarray(np.clip(alb_c, 0, 255).astype(np.uint8), mode="RGB")
    dr_cb = ImageDraw.Draw(im_cb)
    f_stencil_lg = _pick_font(["simhei.ttf", "simsun.ttc", "msyhbd.ttc"], 66)
    f_stencil_sm = _pick_font(["simhei.ttf", "simsun.ttc", "msyh.ttc"], 34)
    # 1999 factory shipping carton markings & black ink box outline
    dr_cb.rectangle([90, 180, 934, 640], outline=(42, 34, 28), width=6)
    dr_cb.text((140, 225), "幸福里四号楼 · 搬迁杂物", fill=(36, 30, 24), font=f_stencil_lg)
    dr_cb.line([135, 325, 890, 325], fill=(42, 34, 28), width=4)
    dr_cb.text((145, 365), "轻拿轻放   防潮防压   1999.08", fill=(48, 38, 30), font=f_stencil_sm)
    dr_cb.text((145, 440), "品名：旧衣物 / 书籍 / 搪瓷器皿", fill=(54, 44, 34), font=f_stencil_sm)
    # Small red fragile stamp
    dr_cb.rectangle([670, 505, 890, 595], outline=(138, 38, 32), width=5)
    dr_cb.text((700, 528), "易碎防潮", fill=(138, 38, 32), font=f_stencil_sm)
    # Weather the ink slightly with noise
    arr_cb = np.asarray(im_cb, dtype=np.float32) * (0.86 + 0.22 * n_c1[:, :, None])
    h_cb = np.clip(0.48 + corrug * 0.16 + n_c2 * 0.22 + n_c1 * 0.14, 0.0, 1.0)
    rgh_cb = np.clip(0.86 - damp_bot * 0.22 + (n_c2 - 0.5) * 0.14, 0.45, 0.97)
    catalog["MI_Prop_CardboardBox"] = {
        "maps": _save_pbr_set(PROPS_TEX_DIR, "T_Prop_CardboardBox", arr_cb, h_cb, rgh_cb, normal_strength=2.0),
        "roughness_mult": 0.96, "metallic_scalar": 0.0, "normal_strength": 1.0,
        "role": "Battered damp-bottom 1999 corrugated cardboard moving box with Chinese stencil markings",
    }

    # Packing tape + twine cord (shared clean light-tan/amber weathered tape)
    n_tp = _fbm_noise_2d(S, S, seed=303, octaves=4, base_freq=18)
    alb_tp = np.zeros((S, S, 3), dtype=np.float32)
    alb_tp[:, :, 0] = 158 + n_tp * 34
    alb_tp[:, :, 1] = 134 + n_tp * 28
    alb_tp[:, :, 2] = 84 + n_tp * 20
    rgh_tp = np.clip(0.28 + n_tp * 0.18, 0.18, 0.55)
    catalog["MI_Prop_PackingTape"] = {
        "maps": _save_pbr_set(PROPS_TEX_DIR, "T_Prop_PackingTape", alb_tp, n_tp, rgh_tp, normal_strength=1.1),
        "roughness_mult": 0.85, "metallic_scalar": 0.0, "normal_strength": 0.8,
        "role": "Yellowed semi-gloss packing tape and sisal twine on moving cartons",
    }

    # ------------------------------------------------------------------
    # 9-10. Coal Crate Wood & 12-Hole Honeycomb Coal Briquettes (蜂窝煤)
    # ------------------------------------------------------------------
    n_cw = _fbm_noise_2d(S, S, seed=401, octaves=5, base_freq=8)
    grain_x = _fbm_noise_2d(S, S, seed=402, octaves=4, base_freq=32)
    wood_str = 0.5 + 0.5 * np.sin((yy * 28.0 + n_cw * 5.0) * math.pi)
    soot = np.clip((n_cw - 0.45) * 1.6, 0.0, 0.72)
    alb_cw = np.zeros((S, S, 3), dtype=np.float32)
    alb_cw[:, :, 0] = (104 + wood_str * 24 + grain_x * 16) * (1.0 - soot * 0.58)
    alb_cw[:, :, 1] = (84 + wood_str * 18 + grain_x * 12) * (1.0 - soot * 0.58)
    alb_cw[:, :, 2] = (60 + wood_str * 12 + grain_x * 10) * (1.0 - soot * 0.56)
    h_cw = np.clip(wood_str * 0.45 + grain_x * 0.40 + n_cw * 0.15, 0.0, 1.0)
    rgh_cw = np.clip(0.84 + soot * 0.10 - wood_str * 0.06, 0.65, 0.98)
    catalog["MI_Prop_CrateWood"] = {
        "maps": _save_pbr_set(PROPS_TEX_DIR, "T_Prop_CrateWood", alb_cw, h_cw, rgh_cw, normal_strength=2.6),
        "roughness_mult": 0.96, "metallic_scalar": 0.0, "normal_strength": 1.1,
        "role": "Coal-dusted weathered pine planks for 1999 honeycomb coal storage crate",
    }

    n_co = _fbm_noise_2d(S, S, seed=403, octaves=6, base_freq=22)
    alb_co = np.zeros((S, S, 3), dtype=np.float32)
    alb_co[:, :, 0] = 28 + n_co * 28
    alb_co[:, :, 1] = 27 + n_co * 26
    alb_co[:, :, 2] = 29 + n_co * 25
    rgh_co = np.clip(0.90 + (n_co - 0.5) * 0.12, 0.78, 0.99)
    catalog["MI_Prop_CoalBriquette"] = {
        "maps": _save_pbr_set(PROPS_TEX_DIR, "T_Prop_CoalBriquette", alb_co, n_co, rgh_co, normal_strength=3.2),
        "roughness_mult": 1.0, "metallic_scalar": 0.0, "normal_strength": 1.2,
        "role": "Porous charcoal-black 1999 honeycomb coal briquettes (蜂窝煤)",
    }

    # ------------------------------------------------------------------
    # 11. Worn Wooden Folding Stool (dark chestnut aged lacquered hardwood)
    # ------------------------------------------------------------------
    n_st = _fbm_noise_2d(S, S, seed=501, octaves=5, base_freq=8)
    g_st = 0.5 + 0.5 * np.sin((xx * 34.0 + n_st * 4.5) * math.pi)
    wear = np.clip((n_st - 0.58) * 2.4, 0.0, 1.0)
    alb_st = np.zeros((S, S, 3), dtype=np.float32)
    alb_st[:, :, 0] = 74 + g_st * 22 + wear * 34
    alb_st[:, :, 1] = 44 + g_st * 15 + wear * 26
    alb_st[:, :, 2] = 26 + g_st * 10 + wear * 18
    h_st = np.clip(g_st * 0.5 + n_st * 0.5, 0.0, 1.0)
    rgh_st = np.clip(0.46 + wear * 0.34 + (g_st - 0.5) * 0.10, 0.30, 0.90)
    catalog["MI_Prop_WornStoolWood"] = {
        "maps": _save_pbr_set(PROPS_TEX_DIR, "T_Prop_WornStoolWood", alb_st, h_st, rgh_st, normal_strength=2.0),
        "roughness_mult": 0.92, "metallic_scalar": 0.0, "normal_strength": 1.0,
        "role": "Scuffed dark-varnished hardwood of worn 1999 Chinese wooden stool",
    }

    # ------------------------------------------------------------------
    # 12. Chipped 1999 Peony Enamel Washbasin (cream white + blue rim + crimson peony + rust chips!)
    # ------------------------------------------------------------------
    im_eb = Image.new("RGB", (S, S), (222, 216, 202))
    dr_eb = ImageDraw.Draw(im_eb)
    # UV layout: radial polar unwrap where center (0.5, 0.5) is basin bottom center, outer ring r>0.42 is rim!
    cx, cy = S // 2, S // 2
    # Subtle water-stain rings inside basin
    for rr, col in [(460, (206, 200, 186)), (380, (214, 208, 194)), (290, (204, 196, 178))]:
        dr_eb.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], outline=col, width=10)
    # Cobalt-blue classic enamel rim band
    dr_eb.ellipse([cx - 492, cy - 492, cx + 492, cy + 492], outline=(34, 62, 118), width=42)
    dr_eb.ellipse([cx - 446, cy - 446, cx + 446, cy + 446], outline=(42, 74, 132), width=10)
    # Classic 1990s crimson peony flower & emerald leaves in center bottom
    for ang_deg in range(0, 360, 45):
        a = math.radians(ang_deg)
        lx = cx + int(math.cos(a) * 112)
        ly = cy + int(math.sin(a) * 112)
        dr_eb.ellipse([lx - 42, ly - 24, lx + 42, ly + 24], fill=(46, 98, 56))
    for ring_r, p_sz, p_col in [(68, 44, (164, 34, 38)), (42, 34, (192, 48, 50)), (18, 22, (214, 168, 58))]:
        for ang_deg in range(0, 360, 60):
            a = math.radians(ang_deg + ring_r)
            px = cx + int(math.cos(a) * ring_r)
            py = cy + int(math.sin(a) * ring_r)
            dr_eb.ellipse([px - p_sz, py - p_sz, px + p_sz, py + p_sz], fill=p_col)
    dr_eb.ellipse([cx - 22, cy - 22, cx + 22, cy + 22], fill=(216, 174, 62))

    # Realistic chipped-enamel dark steel/rust patches along rim & bottom
    n_eb = _fbm_noise_2d(S, S, seed=601, octaves=5, base_freq=14)
    rad = np.sqrt((xx - 0.5) ** 2 + (yy - 0.5) ** 2)
    rim_band = np.exp(-((rad - 0.46) / 0.045) ** 2)
    chip_mask = np.clip(((n_eb - 0.67) * 8.0) * (0.35 + rim_band * 1.4), 0.0, 1.0)
    arr_eb = np.asarray(im_eb, dtype=np.float32) * (0.86 + 0.18 * n_eb[:, :, None])
    # Dark rusty iron exposed under chipped enamel
    arr_eb[:, :, 0] = arr_eb[:, :, 0] * (1.0 - chip_mask) + 64.0 * chip_mask
    arr_eb[:, :, 1] = arr_eb[:, :, 1] * (1.0 - chip_mask) + 38.0 * chip_mask
    arr_eb[:, :, 2] = arr_eb[:, :, 2] * (1.0 - chip_mask) + 28.0 * chip_mask
    h_eb = np.clip(0.55 - chip_mask * 0.35 + (n_eb - 0.5) * 0.08, 0.0, 1.0)
    rgh_eb = np.clip(0.22 + chip_mask * 0.62 + n_eb * 0.14, 0.14, 0.94)
    catalog["MI_Prop_EnamelBasin"] = {
        "maps": _save_pbr_set(PROPS_TEX_DIR, "T_Prop_EnamelBasin", arr_eb, h_eb, rgh_eb, normal_strength=2.2),
        "roughness_mult": 0.85, "metallic_scalar": 0.05, "normal_strength": 1.0,
        "role": "Chipped cream-white 1999 Chinese peony enamel washbasin with cobalt rim and rust chips",
    }

    # ------------------------------------------------------------------
    # 13. Vintage Red/Floral Glass-Lined Thermos Flask (老式暖水瓶)
    # ------------------------------------------------------------------
    im_th = Image.new("RGB", (S, S), (146, 32, 30))
    dr_th = ImageDraw.Draw(im_th)
    # Vintage decorative gold bands + floral medallion pattern
    for y_band, w_b in [(140, 16), (174, 8), (830, 8), (860, 16)]:
        dr_th.rectangle([0, y_band, S, y_band + w_b], fill=(198, 164, 82))
    # Cream floral panel band in middle
    dr_th.rectangle([0, 290, S, 710], fill=(168, 42, 36))
    for k in range(3):
        fx = 170 + k * 340
        fy = 500
        dr_th.ellipse([fx - 95, fy - 95, fx + 95, fy + 95], outline=(212, 178, 92), width=6)
        dr_th.ellipse([fx - 52, fy - 52, fx + 52, fy + 52], fill=(210, 68, 62))
        dr_th.ellipse([fx - 26, fy - 26, fx + 26, fy + 26], fill=(224, 182, 86))
        dr_th.ellipse([fx + 38, fy + 26, fx + 84, fy + 62], fill=(54, 102, 58))
        dr_th.ellipse([fx - 84, fy - 62, fx - 38, fy - 26], fill=(54, 102, 58))
    n_th = _fbm_noise_2d(S, S, seed=602, octaves=5, base_freq=14)
    rust_th = np.clip((n_th - 0.68) * 5.0 + np.exp(-((yy - 0.94) / 0.06) ** 2) * 0.75, 0.0, 1.0)
    arr_th = np.asarray(im_th, dtype=np.float32) * (0.82 + 0.24 * n_th[:, :, None])
    arr_th[:, :, 0] = arr_th[:, :, 0] * (1.0 - rust_th) + 74 * rust_th
    arr_th[:, :, 1] = arr_th[:, :, 1] * (1.0 - rust_th) + 46 * rust_th
    arr_th[:, :, 2] = arr_th[:, :, 2] * (1.0 - rust_th) + 32 * rust_th
    h_th = np.clip(0.55 - rust_th * 0.28 + n_th * 0.10, 0.0, 1.0)
    rgh_th = np.clip(0.28 + rust_th * 0.56 + n_th * 0.14, 0.18, 0.92)
    met_th = np.clip(0.35 + rust_th * 0.15, 0.10, 0.65)
    catalog["MI_Prop_ThermosBody"] = {
        "maps": _save_pbr_set(PROPS_TEX_DIR, "T_Prop_ThermosBody", arr_th, h_th, rgh_th, normal_strength=1.8, metallic_map=met_th),
        "roughness_mult": 0.88, "metallic_scalar": 0.30, "normal_strength": 0.95,
        "role": "1999 crimson painted tin thermos flask body with golden peony medallion and age scuffs",
    }

    # ------------------------------------------------------------------
    # 14-16. Bamboo Pole, Sorghum Broom Bristles, Damp Cotton Mop
    # ------------------------------------------------------------------
    n_bm = _fbm_noise_2d(S, S, seed=701, octaves=4, base_freq=12)
    nodes = sum(np.exp(-((yy - ny_pos) / 0.014) ** 2) for ny_pos in (0.18, 0.44, 0.70, 0.92))
    fibers = 0.5 + 0.5 * np.sin(xx * 2.0 * math.pi * 72.0 + n_bm * 2.0)
    alb_bm = np.zeros((S, S, 3), dtype=np.float32)
    alb_bm[:, :, 0] = (146 + fibers * 18 + n_bm * 18) * (1.0 - nodes * 0.38)
    alb_bm[:, :, 1] = (122 + fibers * 16 + n_bm * 14) * (1.0 - nodes * 0.42)
    alb_bm[:, :, 2] = (74 + fibers * 10 + n_bm * 10) * (1.0 - nodes * 0.45)
    h_bm = np.clip(0.48 + nodes * 0.38 + fibers * 0.12, 0.0, 1.0)
    rgh_bm = np.clip(0.46 + nodes * 0.25 + n_bm * 0.16, 0.30, 0.88)
    catalog["MI_Prop_BambooPole"] = {
        "maps": _save_pbr_set(PROPS_TEX_DIR, "T_Prop_BambooPole", alb_bm, h_bm, rgh_bm, normal_strength=2.2),
        "roughness_mult": 0.92, "metallic_scalar": 0.0, "normal_strength": 1.0,
        "role": "Aged bamboo broom and wooden mop handle poles with dark node rings",
    }

    n_br = _fbm_noise_2d(S, S, seed=702, octaves=5, base_freq=20)
    straw = 0.5 + 0.5 * np.sin(xx * 2.0 * math.pi * 110.0 + n_br * 6.0)
    alb_br = np.zeros((S, S, 3), dtype=np.float32)
    alb_br[:, :, 0] = 128 + straw * 44 - n_br * 28
    alb_br[:, :, 1] = 104 + straw * 36 - n_br * 24
    alb_br[:, :, 2] = 66 + straw * 22 - n_br * 18
    h_br = np.clip(straw * 0.65 + n_br * 0.35, 0.0, 1.0)
    rgh_br = np.clip(0.86 + (n_br - 0.5) * 0.16, 0.70, 0.98)
    catalog["MI_Prop_SorghumBristle"] = {
        "maps": _save_pbr_set(PROPS_TEX_DIR, "T_Prop_SorghumBristle", alb_br, h_br, rgh_br, normal_strength=3.4),
        "roughness_mult": 0.98, "metallic_scalar": 0.0, "normal_strength": 1.15,
        "role": "Dusty splayed sorghum straw bristles of traditional Chinese broom",
    }

    n_mp = _fbm_noise_2d(S, S, seed=703, octaves=5, base_freq=18)
    yarn = 0.5 + 0.5 * np.sin(xx * 2.0 * math.pi * 92.0 + np.sin(yy * 2.0 * math.pi * 24.0) * 2.0)
    damp_m = np.clip(yy * 1.15, 0.0, 1.0)
    alb_mp = np.zeros((S, S, 3), dtype=np.float32)
    alb_mp[:, :, 0] = (128 + yarn * 26) * (1.0 - damp_m * 0.48)
    alb_mp[:, :, 1] = (122 + yarn * 24) * (1.0 - damp_m * 0.48)
    alb_mp[:, :, 2] = (108 + yarn * 22) * (1.0 - damp_m * 0.46)
    h_mp = np.clip(yarn * 0.6 + n_mp * 0.4, 0.0, 1.0)
    rgh_mp = np.clip(0.92 - damp_m * 0.28, 0.52, 0.98)
    catalog["MI_Prop_CottonMop"] = {
        "maps": _save_pbr_set(PROPS_TEX_DIR, "T_Prop_CottonMop", alb_mp, h_mp, rgh_mp, normal_strength=3.0),
        "roughness_mult": 0.95, "metallic_scalar": 0.0, "normal_strength": 1.1,
        "role": "Damp grey-brown soaked cotton string mop head",
    }

    # ------------------------------------------------------------------
    # 17. Vintage Dusty Fiberboard/Faux-Leather Suitcase
    # ------------------------------------------------------------------
    n_sc1 = _fbm_noise_2d(S, S, seed=801, octaves=6, base_freq=12)
    n_sc2 = _fbm_noise_2d(S, S, seed=802, octaves=4, base_freq=48)
    dust_sc = np.clip((n_sc1 - 0.54) * 1.7, 0.0, 1.0)
    alb_sc = np.zeros((S, S, 3), dtype=np.float32)
    alb_sc[:, :, 0] = 74 + n_sc2 * 22 + dust_sc * 44
    alb_sc[:, :, 1] = 48 + n_sc2 * 16 + dust_sc * 38
    alb_sc[:, :, 2] = 32 + n_sc2 * 12 + dust_sc * 32
    h_sc = np.clip(n_sc2 * 0.65 + n_sc1 * 0.35, 0.0, 1.0)
    rgh_sc = np.clip(0.56 + dust_sc * 0.34 + (n_sc2 - 0.5) * 0.14, 0.38, 0.95)
    catalog["MI_Prop_SuitcaseLeather"] = {
        "maps": _save_pbr_set(PROPS_TEX_DIR, "T_Prop_SuitcaseLeather", alb_sc, h_sc, rgh_sc, normal_strength=2.2),
        "roughness_mult": 0.92, "metallic_scalar": 0.0, "normal_strength": 1.05,
        "role": "Dusty weathered 1999 walnut-brown faux-leather/fiberboard suitcase",
    }

    # ------------------------------------------------------------------
    # 18. Rusted 1999 Domestic LPG Gas Cylinder (老式蓝灰煤气罐)
    # ------------------------------------------------------------------
    n_gc = _fbm_noise_2d(S, S, seed=851, octaves=6, base_freq=10)
    im_gc = Image.new("RGB", (S, S), (78, 96, 108))
    dr_gc = ImageDraw.Draw(im_gc)
    # Classic faded red/orange belly band + Chinese LPG stencil
    dr_gc.rectangle([0, 430, S, 555], fill=(138, 52, 40))
    f_gc = _pick_font(["simhei.ttf", "simsun.ttc"], 76)
    dr_gc.text((130, 452), "液 化 石 油 气", fill=(214, 206, 190), font=f_gc)
    arr_gc = np.asarray(im_gc, dtype=np.float32) * (0.78 + 0.34 * n_gc[:, :, None])
    # Heavy corrosion along bottom foot-ring & weld seams
    rust_gc = np.clip((n_gc - 0.58) * 3.6 + np.exp(-((yy - 0.88) / 0.10) ** 2) * 0.85 + np.exp(-((yy - 0.50) / 0.02) ** 2) * 0.45, 0.0, 1.0)
    arr_gc[:, :, 0] = arr_gc[:, :, 0] * (1.0 - rust_gc) + (96 + n_gc * 30) * rust_gc
    arr_gc[:, :, 1] = arr_gc[:, :, 1] * (1.0 - rust_gc) + (50 + n_gc * 18) * rust_gc
    arr_gc[:, :, 2] = arr_gc[:, :, 2] * (1.0 - rust_gc) + (30 + n_gc * 12) * rust_gc
    h_gc = np.clip(0.55 - rust_gc * 0.25 + n_gc * 0.18 + np.exp(-((yy - 0.50) / 0.012) ** 2) * 0.30, 0.0, 1.0)
    rgh_gc = np.clip(0.46 + rust_gc * 0.44 + (n_gc - 0.5) * 0.14, 0.26, 0.94)
    met_gc = np.clip(0.58 * (1.0 - rust_gc * 0.55), 0.12, 0.78)
    catalog["MI_Prop_GasCylinder"] = {
        "maps": _save_pbr_set(PROPS_TEX_DIR, "T_Prop_GasCylinder", arr_gc, h_gc, rgh_gc, normal_strength=2.6, metallic_map=met_gc),
        "roughness_mult": 0.90, "metallic_scalar": 0.55, "normal_strength": 1.1,
        "role": "Rusted 1999 blue-grey steel domestic LPG cylinder (煤气罐) with stenciled warning band",
    }

    # ------------------------------------------------------------------
    # 19-21. HORROR HERO: Weathered Crimson Red Embroidered Cloth Shoes (红绣花鞋)
    # ------------------------------------------------------------------
    im_rs = Image.new("RGB", (S, S), (128, 12, 16))
    dr_rs = ImageDraw.Draw(im_rs)
    # Deep folk-horror crimson silk satin with sparse, refined traditional Chinese gold-thread peony sprigs!
    for y_st in range(0, S, 256):
        for x_st in range(0, S, 256):
            fx, fy = x_st + 128, y_st + 128
            # Subtle dark-emerald embroidered leaves flanking a delicate gold floral sprig
            dr_rs.ellipse([fx - 54, fy - 12, fx - 18, fy + 10], fill=(32, 68, 38))
            dr_rs.ellipse([fx + 18, fy - 10, fx + 54, fy + 12], fill=(32, 68, 38))
            dr_rs.ellipse([fx - 10, fy - 48, fx + 10, fy - 18], fill=(32, 68, 38))
            # Fine gold-thread embroidered lotus/peony blossom
            for ang in range(0, 360, 60):
                a = math.radians(ang)
                px = fx + int(math.cos(a) * 18)
                py = fy + int(math.sin(a) * 18)
                dr_rs.ellipse([px - 9, py - 9, px + 9, py + 9], fill=(202, 158, 60), outline=(146, 24, 22), width=2)
            dr_rs.ellipse([fx - 7, fy - 7, fx + 7, fy + 7], fill=(224, 182, 78))
            # Delicate thin gold vine tendrils
            dr_rs.arc([fx - 72, fy - 56, fx + 72, fy + 56], 25, 130, fill=(182, 138, 52), width=3)
            dr_rs.arc([fx - 72, fy - 56, fx + 72, fy + 56], 210, 315, fill=(182, 138, 52), width=3)

    n_rs = _fbm_noise_2d(S, S, seed=901, octaves=5, base_freq=14)
    weave = 0.5 + 0.5 * np.sin(xx * 2.0 * math.pi * 140.0) * np.sin(yy * 2.0 * math.pi * 140.0)
    # Damp muddied dark hem & subtle aged weathering
    arr_rs = np.asarray(im_rs, dtype=np.float32) * (0.78 + 0.28 * n_rs[:, :, None])
    # Extract embroidery brightness to raise embroidery stitch relief in normal map!
    emb_lum = (arr_rs[:, :, 1] + arr_rs[:, :, 2]) / 510.0
    h_rs = np.clip(0.40 + emb_lum * 0.48 + weave * 0.08 + n_rs * 0.06, 0.0, 1.0)
    # Silk satin catches low-roughness eerie crimson glint, gold embroidery slightly glossier, damp grime darker
    rgh_rs = np.clip(0.36 - emb_lum * 0.14 + n_rs * 0.22, 0.18, 0.72)
    catalog["MI_Prop_RedShoeSatin"] = {
        "maps": _save_pbr_set(PROPS_TEX_DIR, "T_Prop_RedShoeSatin", arr_rs, h_rs, rgh_rs, normal_strength=2.8),
        "roughness_mult": 0.85, "metallic_scalar": 0.08, "normal_strength": 1.15,
        "role": "Weathered crimson silk satin with gold/emerald Chinese floral embroidery (红绣花鞋)",
    }

    # White hand-stitched multi-layer cloth sole (千层底) with wet grey floor grime
    n_sl = _fbm_noise_2d(S, S, seed=902, octaves=5, base_freq=18)
    layers = 0.5 + 0.5 * np.sin(yy * 2.0 * math.pi * 46.0)
    grime = np.clip(n_sl * 0.6 + (1.0 - yy) * 0.45, 0.0, 1.0)
    alb_sl = np.zeros((S, S, 3), dtype=np.float32)
    alb_sl[:, :, 0] = (196 + layers * 16) * (1.0 - grime * 0.46)
    alb_sl[:, :, 1] = (190 + layers * 16) * (1.0 - grime * 0.48)
    alb_sl[:, :, 2] = (176 + layers * 14) * (1.0 - grime * 0.50)
    h_sl = np.clip(layers * 0.55 + n_sl * 0.45, 0.0, 1.0)
    rgh_sl = np.clip(0.84 - grime * 0.16, 0.55, 0.96)
    catalog["MI_Prop_ShoeClothSole"] = {
        "maps": _save_pbr_set(PROPS_TEX_DIR, "T_Prop_ShoeClothSole", alb_sl, h_sl, rgh_sl, normal_strength=2.2),
        "roughness_mult": 0.96, "metallic_scalar": 0.0, "normal_strength": 1.0,
        "role": "Damp-stained off-white layered hand-stitched cloth sole (千层底)",
    }

    # Dark interior cloth lining of shoes
    n_in = _fbm_noise_2d(S, S, seed=903, octaves=4, base_freq=16)
    alb_in = np.zeros((S, S, 3), dtype=np.float32)
    alb_in[:, :, 0] = 36 + n_in * 14
    alb_in[:, :, 1] = 16 + n_in * 10
    alb_in[:, :, 2] = 16 + n_in * 10
    rgh_in = np.full((S, S), 0.90, dtype=np.float32)
    catalog["MI_Prop_ShoeInnerDark"] = {
        "maps": _save_pbr_set(PROPS_TEX_DIR, "T_Prop_ShoeInnerDark", alb_in, n_in, rgh_in, normal_strength=1.2),
        "roughness_mult": 0.98, "metallic_scalar": 0.0, "normal_strength": 0.8,
        "role": "Dark weathered interior cloth lining of embroidered shoes",
    }

    # ------------------------------------------------------------------
    # 22. Yellowed Fallen/Crumpled Notice Paper Sheets (for scattered floor notices & mailbox slip)
    # ------------------------------------------------------------------
    n_pp = _fbm_noise_2d(S, S, seed=951, octaves=6, base_freq=10)
    edge_d = np.minimum(np.minimum(xx, 1.0 - xx), np.minimum(yy, 1.0 - yy))
    damp_edge = np.clip((0.14 - edge_d) / 0.14 + (n_pp - 0.55) * 0.7, 0.0, 1.0)
    im_pp = Image.new("RGB", (S, S), (204, 190, 152))
    dr_pp = ImageDraw.Draw(im_pp)
    f_pt = _pick_font(["simhei.ttf", "simsun.ttc"], 74)
    f_pb = _pick_font(["simsun.ttc", "simfang.ttf"], 34)
    dr_pp.rectangle([58, 58, S - 58, S - 58], outline=(126, 36, 32), width=6)
    dr_pp.text((290, 108), "夜 间 抄 表 守 则", fill=(134, 30, 26), font=f_pt)
    dr_pp.line([96, 206, S - 96, 206], fill=(134, 30, 26), width=5)
    lines = [
        "一、幸福里四号楼已列入危房封存待拆范围。",
        "二、夜间值守抄表仅核对走道公共表箱底数。",
        "三、若见门缝渗水或红鞋置于门外，切勿触碰。",
        "四、严禁在零点后回应门内叩门声与呼唤声。",
        "五、抄表完毕立即加锁退出一单元铁门。",
        "                —— 幸福里房管所  1999年8月",
    ]
    for i, ln in enumerate(lines):
        dr_pp.text((104, 255 + i * 96), ln, fill=(38, 34, 30), font=f_pb)
    # Faint red circular stamp bottom right
    dr_pp.ellipse([700, 720, 880, 900], outline=(162, 34, 30), width=7)
    dr_pp.ellipse([712, 732, 868, 888], outline=(162, 34, 30), width=2)
    arr_pp = np.asarray(im_pp, dtype=np.float32) * (0.84 + 0.24 * n_pp[:, :, None])
    arr_pp *= (1.0 - damp_edge[:, :, None] * 0.42)
    # Diagonal crease fold lines
    crease = np.exp(-((yy - 0.50) / 0.012) ** 2) * 0.35 + np.exp(-((xx - 0.52) / 0.015) ** 2) * 0.25
    h_pp = np.clip(0.5 + (n_pp - 0.5) * 0.35 - crease, 0.0, 1.0)
    rgh_pp = np.clip(0.84 - damp_edge * 0.30 + n_pp * 0.12, 0.42, 0.96)
    catalog["MI_Prop_YellowedPaper"] = {
        "maps": _save_pbr_set(PROPS_TEX_DIR, "T_Prop_YellowedPaper", arr_pp, h_pp, rgh_pp, normal_strength=1.8),
        "roughness_mult": 0.92, "metallic_scalar": 0.0, "normal_strength": 0.95,
        "role": "Yellowed damp-edged 1999 Chinese meter-reading notice paper sheets",
    }

    return catalog


def _draw_five_point_star(draw: Any, cx: float, cy: float, r_outer: float, r_inner: float, fill: Tuple[int, ...]) -> None:
    pts = []
    for i in range(10):
        ang = -math.pi * 0.5 + i * math.pi / 5.0
        r = r_outer if (i % 2 == 0) else r_inner
        pts.append((cx + math.cos(ang) * r, cy + math.sin(ang) * r))
    draw.polygon(pts, fill=fill)


def _make_enamel_door_plate(number_str: str, out_path: Path, seed: int) -> Tuple[int, int]:
    """Generate authentic 1999 dark-green & white vitreous enamel door plaque (1024x640 RGBA)."""
    import numpy as np  # type: ignore
    from PIL import Image, ImageDraw, ImageFilter  # type: ignore

    W, H = 1024, 640
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)

    # Rounded enamel steel plate silhouette (deep 1999 institutional bottle-green)
    pad = 28
    dr.rounded_rectangle([pad, pad, W - pad, H - pad], radius=48, fill=(24, 72, 48, 255))
    # Outer white enamel rim + inner double hairline border
    dr.rounded_rectangle([pad + 18, pad + 18, W - pad - 18, H - pad - 18], radius=36, outline=(228, 224, 212, 245), width=12)
    dr.rounded_rectangle([pad + 40, pad + 40, W - pad - 40, H - pad - 40], radius=24, outline=(218, 214, 200, 190), width=4)

    # Header micro-label ("幸福里四号楼")
    f_hdr = _pick_font(["simsun.ttc", "simhei.ttf"], 54)
    f_num = _pick_font(["simhei.ttf", "arialbd.ttf", "msyhbd.ttc"], 300)
    hdr_text = "幸福里 · 四号楼"
    hb = dr.textbbox((0, 0), hdr_text, font=f_hdr)
    hw_t = hb[2] - hb[0]
    dr.text(((W - hw_t) // 2, 92), hdr_text, fill=(224, 220, 206, 245), font=f_hdr)

    # Crisp bold 1999 door number centered
    nb = dr.textbbox((0, 0), number_str, font=f_num)
    nw_t, nh_t = nb[2] - nb[0], nb[3] - nb[1]
    dr.text(((W - nw_t) // 2 - nb[0], 218 + (280 - nh_t) // 2 - nb[1]), number_str, fill=(238, 234, 220, 255), font=f_num)

    # Left & right rusted mounting nail holes + soft organic vertical rust drip streaks
    drip_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ddr = ImageDraw.Draw(drip_layer)
    for hx in (pad + 64, W - pad - 64):
        hy = H // 2
        ddr.polygon([(hx - 9, hy + 10), (hx + 9, hy + 10), (hx + 3, hy + 115), (hx - 5, hy + 128)], fill=(112, 46, 20, 145))
        ddr.ellipse([hx - 24, hy - 24, hx + 24, hy + 24], fill=(96, 44, 22, 165))
    drip_layer = drip_layer.filter(ImageFilter.GaussianBlur(radius=6))
    im = Image.alpha_composite(im, drip_layer)
    dr = ImageDraw.Draw(im)
    for hx in (pad + 64, W - pad - 64):
        hy = H // 2
        dr.ellipse([hx - 18, hy - 18, hx + 18, hy + 18], fill=(64, 34, 20, 255))
        dr.ellipse([hx - 10, hy - 10, hx + 10, hy + 10], fill=(22, 16, 14, 255))

    # Apply realistic weathering: enamel edge chips exposing dark rusty steel + dust film
    arr = np.asarray(im, dtype=np.float32)
    n1 = _fbm_noise_2d(H, W, seed=seed, octaves=5, base_freq=10)
    n2 = _fbm_noise_2d(H, W, seed=seed + 37, octaves=4, base_freq=26)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    xx /= W
    yy /= H
    edge_dist = np.minimum(np.minimum(xx, 1.0 - xx), np.minimum(yy, 1.0 - yy))
    chip = np.clip((n2 - 0.68) * 7.5 * (0.30 + np.clip((0.14 - edge_dist) / 0.14, 0.0, 1.0) * 1.8), 0.0, 1.0)
    inside = arr[:, :, 3] > 20
    # Grime modulation
    arr[:, :, :3] *= (0.82 + 0.24 * n1[:, :, None])
    # Rust chips
    arr[:, :, 0] = np.where(inside, arr[:, :, 0] * (1.0 - chip) + (78 + n1 * 28) * chip, 0)
    arr[:, :, 1] = np.where(inside, arr[:, :, 1] * (1.0 - chip) + (42 + n1 * 18) * chip, 0)
    arr[:, :, 2] = np.where(inside, arr[:, :, 2] * (1.0 - chip) + (28 + n1 * 12) * chip, 0)
    # Slight chipped alpha on extreme corner edges
    edge_erode = np.clip((chip - 0.72) * 3.0 * np.clip((0.06 - edge_dist) / 0.06, 0.0, 1.0), 0.0, 1.0)
    arr[:, :, 3] = np.clip(arr[:, :, 3] * (1.0 - edge_erode * 0.75), 0, 255)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr.astype(np.uint8), mode="RGBA").save(out_path, compress_level=4)
    return (W, H)


def _make_peeling_couplet(out_path: Path) -> Tuple[int, int]:
    """Generate faded peeling 1999 Spring Festival vertical crimson couplet strip (384x1536 RGBA)."""
    import numpy as np  # type: ignore
    from PIL import Image, ImageDraw  # type: ignore

    W, H = 384, 1536
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)

    # Slightly faded sun-bleached crimson paper body with delicate gold flecks (洒金红纸)
    dr.rectangle([28, 30, W - 28, H - 36], fill=(142, 28, 24, 248))
    dr.rectangle([42, 46, W - 42, H - 52], outline=(188, 146, 62, 150), width=4)

    rng = np.random.default_rng(1999)
    for _ in range(150):
        gx = int(rng.integers(48, W - 48))
        gy = int(rng.integers(56, H - 64))
        gs = int(rng.integers(2, 6))
        dr.polygon([(gx, gy), (gx + gs, gy + 1), (gx + gs - 1, gy + gs), (gx - 1, gy + gs - 1)], fill=(196, 158, 72, 72))

    # Traditional Chinese vertical calligraphy (ironically eerie: 岁岁平安门户静)
    f_cal = _pick_font(["STXINGKA.TTF", "simkai.ttf", "STKAITI.TTF", "simsun.ttc"], 148)
    chars = list("岁岁平安门户静")
    y_start = 108
    step = 186
    for idx, ch in enumerate(chars):
        bb = dr.textbbox((0, 0), ch, font=f_cal)
        cw, ch_h = bb[2] - bb[0], bb[3] - bb[1]
        tx = (W - cw) // 2 - bb[0]
        ty = y_start + idx * step - bb[1]
        dr.text((tx, ty), ch, fill=(24, 18, 16, 232), font=f_cal)

    arr = np.asarray(im, dtype=np.float32)
    n1 = _fbm_noise_2d(H, W, seed=611, octaves=5, base_freq=8)
    n2 = _fbm_noise_2d(H, W, seed=612, octaves=4, base_freq=22)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    xx /= W
    yy /= H

    # Water bleaching / damp fading blotches
    bleach = np.clip((n1 - 0.56) * 2.1, 0.0, 0.72)
    arr[:, :, 0] = arr[:, :, 0] * (1.0 - bleach * 0.28) + 158 * bleach * 0.25
    arr[:, :, 1] = arr[:, :, 1] * (1.0 - bleach * 0.15) + 112 * bleach * 0.28
    arr[:, :, 2] = arr[:, :, 2] * (1.0 - bleach * 0.15) + 88 * bleach * 0.25
    damp_bot = np.clip((yy - 0.74) / 0.26 + (n1 - 0.5) * 0.4, 0.0, 1.0)
    arr[:, :, :3] *= (1.0 - damp_bot[:, :, None] * 0.45)

    # Organic torn/peeling bottom-right corner & curved organic side rip (zero straight rectangular cuts!)
    tear_line = 0.84 + 0.14 * (1.0 - xx) + (n2 - 0.5) * 0.12
    torn_mask = yy > tear_line
    side_dist = np.sqrt(((xx - 0.02) / 0.18) ** 2 + ((yy - 0.41) / 0.055) ** 2)
    nick = side_dist < (0.88 + (n2 - 0.5) * 0.42)
    arr[:, :, 3] = np.where(torn_mask | nick, 0.0, arr[:, :, 3])
    # Exposed pale paper backing lip right along tear seams
    near_tear = (((yy > tear_line - 0.014) & (~torn_mask)) | ((side_dist < (0.96 + (n2 - 0.5) * 0.42)) & (~nick))) & (arr[:, :, 3] > 20)
    arr[:, :, 0] = np.where(near_tear, 178, arr[:, :, 0])
    arr[:, :, 1] = np.where(near_tear, 162, arr[:, :, 1])
    arr[:, :, 2] = np.where(near_tear, 134, arr[:, :, 2])

    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGBA").save(out_path, compress_level=4)
    return (W, H)


def _make_upside_down_fu(out_path: Path) -> Tuple[int, int]:
    """Generate faded diamond-rotated crimson paper with strictly vertical upside-down Fu (倒福, 1024x1024 RGBA)."""
    import numpy as np  # type: ignore
    from PIL import Image, ImageDraw  # type: ignore

    S = 1024
    # Build red diamond paper FIRST (rotate 45 deg), THEN composite strictly vertical 180-deg inverted '福'!
    sq = 660
    paper = Image.new("RGBA", (sq, sq), (146, 26, 24, 250))
    dr = ImageDraw.Draw(paper)
    dr.rectangle([20, 20, sq - 20, sq - 20], outline=(198, 158, 68, 200), width=8)
    dr.rectangle([38, 38, sq - 38, sq - 38], outline=(198, 158, 68, 145), width=3)
    for cx_c in (56, sq - 96):
        for cy_c in (56, sq - 96):
            dr.rectangle([cx_c, cy_c, cx_c + 40, cy_c + 40], outline=(198, 158, 68, 170), width=4)

    rot_sq = paper.rotate(45, expand=True, resample=Image.Resampling.BICUBIC)
    canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ox = (S - rot_sq.width) // 2
    oy = (S - rot_sq.height) // 2
    canvas.paste(rot_sq, (ox, oy), rot_sq)

    # Render strictly upright '福', invert 180 deg (倒福 = vertical upside-down!), composite centered on diamond!
    glyph = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gdr = ImageDraw.Draw(glyph)
    f_fu = _pick_font(["STXINGKA.TTF", "simkai.ttf", "STKAITI.TTF", "simsun.ttc"], 430)
    bb = gdr.textbbox((0, 0), "福", font=f_fu)
    gw, gh = bb[2] - bb[0], bb[3] - bb[1]
    gdr.text(((S - gw) // 2 - bb[0], (S - gh) // 2 - bb[1]), "福", fill=(24, 16, 14, 238), font=f_fu)
    glyph_inv = glyph.rotate(180, resample=Image.Resampling.BICUBIC)
    canvas = Image.alpha_composite(canvas, glyph_inv)

    # Weathering: damp fading, water ring stains, organic diagonal corner tear (no straight vertical cut!)
    arr = np.asarray(canvas, dtype=np.float32)
    n1 = _fbm_noise_2d(S, S, seed=621, octaves=5, base_freq=10)
    n2 = _fbm_noise_2d(S, S, seed=622, octaves=4, base_freq=24)
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
    bleach = np.clip((n1 - 0.54) * 1.9, 0.0, 0.65)
    inside = arr[:, :, 3] > 20
    arr[:, :, 0] = np.where(inside, arr[:, :, 0] * (1.0 - bleach * 0.25) + 148 * bleach * 0.22, 0)
    arr[:, :, 1] = np.where(inside, arr[:, :, 1] * (1.0 - bleach * 0.15) + 106 * bleach * 0.26, 0)
    arr[:, :, 2] = np.where(inside, arr[:, :, 2] * (1.0 - bleach * 0.15) + 84 * bleach * 0.22, 0)
    # Organic curved diagonal tear clipping just a subtle piece off the upper-right diamond edge
    tear_d = (xx * 0.85 - yy * 0.72) + (n2 - 0.5) * 0.09
    tear = tear_d > 0.42
    near_t = (tear_d > 0.405) & (~tear) & inside
    arr[:, :, 0] = np.where(near_t, 176, arr[:, :, 0])
    arr[:, :, 1] = np.where(near_t, 160, arr[:, :, 1])
    arr[:, :, 2] = np.where(near_t, 132, arr[:, :, 2])
    arr[:, :, 3] = np.where(tear, 0.0, arr[:, :, 3])

    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGBA").save(out_path, compress_level=4)
    return (S, S)


def _make_1999_notice(out_path: Path) -> Tuple[int, int]:
    """Generate yellowed weathered 1999 official demolition & nighttime meter-reading notice (1024x1408 RGBA)."""
    import numpy as np  # type: ignore
    from PIL import Image, ImageDraw  # type: ignore

    W, H = 1024, 1408
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)

    # Paper sheet margin inside RGBA canvas for torn edges & damp halo
    m = 36
    dr.rectangle([m, m, W - m, H - m], fill=(208, 194, 156, 252))
    # Official red double border
    dr.rectangle([m + 34, m + 34, W - m - 34, H - m - 34], outline=(146, 30, 26, 225), width=6)
    dr.rectangle([m + 46, m + 46, W - m - 46, H - m - 46], outline=(146, 30, 26, 165), width=2)

    f_title = _pick_font(["simhei.ttf", "simsun.ttc"], 96)
    f_sub = _pick_font(["simsun.ttc", "simhei.ttf"], 42)
    f_body = _pick_font(["simfang.ttf", "simsun.ttc", "STFANGSO.TTF"], 36)
    f_sign = _pick_font(["simsun.ttc", "simfang.ttf"], 36)
    f_stamp = _pick_font(["simsun.ttc", "simhei.ttf"], 28)

    # Red header title (红头文件风格)
    t_str = "紧  急  通  告"
    tb = dr.textbbox((0, 0), t_str, font=f_title)
    dr.text(((W - (tb[2] - tb[0])) // 2 - tb[0], 118), t_str, fill=(148, 26, 24, 240), font=f_title)

    sub_str = "幸福里四号楼夜间抄表及封存待拆通知"
    sb = dr.textbbox((0, 0), sub_str, font=f_sub)
    dr.text(((W - (sb[2] - sb[0])) // 2 - sb[0], 246), sub_str, fill=(44, 34, 28, 240), font=f_sub)

    # Official red header divider line
    dr.line([112, 314, W - 112, 314], fill=(152, 30, 26, 230), width=7)
    dr.line([112, 326, W - 112, 326], fill=(152, 30, 26, 170), width=2)

    body_lines = [
        "各住户及夜间值守抄表员：",
        "",
        "  一、本楼已列入市房管局危房拆迁封存待拆",
        "范围，自一九九九年八月十四日起全面停水、",
        "局部断电，原住户须按期迁出，严禁滞留。",
        "",
        "  二、夜间值守抄表须按一至七层电表底数",
        "逐一登记核验，严禁撕毁单元门及各户封条。",
        "",
        "  三、夜间廊道若遇灯泡频闪、门内叩门或",
        "电表铝盘倒转等异常情况，切勿应答开门，",
        "请保持手电常亮并立即原路退出一单元大门。",
    ]
    y_cur = 368
    for ln in body_lines:
        if ln:
            dr.text((118, y_cur), ln, fill=(36, 32, 28, 236), font=f_body)
            y_cur += 56
        else:
            y_cur += 26

    # Signature block
    dr.text((530, 1110), "幸福里家属院房管所", fill=(36, 32, 28, 238), font=f_sign)
    dr.text((560, 1168), "一九九九年八月十四日", fill=(36, 32, 28, 238), font=f_sign)

    # Authentic circular crimson official rubber stamp with 5-point star!
    scx, scy = 715, 1140
    sr = 104
    dr.ellipse([scx - sr, scy - sr, scx + sr, scy + sr], outline=(168, 28, 24, 205), width=8)
    dr.ellipse([scx - sr + 12, scy - sr + 12, scx + sr - 12, scy + sr - 12], outline=(168, 28, 24, 145), width=2)
    _draw_five_point_star(dr, scx, scy - 6, 38, 15, fill=(168, 28, 24, 205))
    dr.text((scx - 74, scy + 38), "危房封存专用", fill=(168, 28, 24, 195), font=f_stamp)

    # Top-left & top-right rusty thumbtacks / damp paste spots
    for tx in (110, W - 110):
        dr.ellipse([tx - 14, 72, tx + 14, 100], fill=(96, 54, 30, 210))
        dr.ellipse([tx - 6, 80, tx + 6, 92], fill=(42, 28, 22, 235))

    # Weathering: damp dark brown mildew borders, horizontal fold crease, subtle torn bottom corner
    arr = np.asarray(im, dtype=np.float32)
    n1 = _fbm_noise_2d(H, W, seed=631, octaves=6, base_freq=8)
    n2 = _fbm_noise_2d(H, W, seed=632, octaves=4, base_freq=22)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    xx /= W
    yy /= H

    # Water stain blotches & darkened damp edges
    edge_d = np.minimum(np.minimum(xx - 0.035, 0.965 - xx), np.minimum(yy - 0.025, 0.975 - yy))
    damp_border = np.clip((0.11 - edge_d) / 0.11 + (n1 - 0.52) * 0.75, 0.0, 1.0)
    mildew = np.clip((n1 - 0.62) * 2.5, 0.0, 0.55)
    crease_h = np.exp(-((yy - 0.50) / 0.008) ** 2) * 0.18 + np.exp(-((yy - 0.25) / 0.007) ** 2) * 0.12
    inside = arr[:, :, 3] > 20

    arr[:, :, :3] *= (0.86 + 0.20 * n1[:, :, None])
    # Warm-brown damp darkening around perimeter
    arr[:, :, 0] = np.where(inside, arr[:, :, 0] * (1.0 - damp_border * 0.42 - crease_h), 0)
    arr[:, :, 1] = np.where(inside, arr[:, :, 1] * (1.0 - damp_border * 0.48 - mildew * 0.28 - crease_h), 0)
    arr[:, :, 2] = np.where(inside, arr[:, :, 2] * (1.0 - damp_border * 0.56 - mildew * 0.35 - crease_h), 0)

    # Subtle ragged torn bottom-right corner
    tear_br = (xx + yy > 1.79 + (n2 - 0.5) * 0.06)
    arr[:, :, 3] = np.where(tear_br, 0.0, arr[:, :, 3])

    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGBA").save(out_path, compress_level=4)
    return (W, H)


def _make_floor_wet_footprints(out_path: Path) -> Tuple[int, int]:
    """Generate subtle dark wet floor puddle grime + eerie damp cloth-shoe footprint smudges (1024x1536 RGBA)."""
    import numpy as np  # type: ignore
    from PIL import Image, ImageDraw, ImageFilter  # type: ignore

    W, H = 1024, 1536
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))

    # 5 subtle staggered damp Chinese cloth-shoe footprints (small slender almond-toe sole silhouettes!)
    steps = [
        (415, 1260, -10, 155),
        (600, 1020, 6, 146),
        (420, 770, -8, 132),
        (590, 520, 5, 118),
        (435, 280, -6, 98),
    ]
    for sx, sy, ang_deg, alpha_val in steps:
        foot = Image.new("RGBA", (220, 340), (0, 0, 0, 0))
        fdr = ImageDraw.Draw(foot)
        fdr.ellipse([54, 34, 166, 198], fill=(18, 17, 16, alpha_val))
        fdr.polygon([(74, 172), (146, 172), (138, 228), (82, 228)], fill=(18, 17, 16, int(alpha_val * 0.78)))
        fdr.ellipse([68, 212, 152, 306], fill=(18, 17, 16, int(alpha_val * 0.92)))
        foot_rot = foot.rotate(ang_deg, expand=True, resample=Image.Resampling.BICUBIC)
        im.alpha_composite(foot_rot, (sx - foot_rot.width // 2, sy - foot_rot.height // 2))

    # Blur footprints softly + blend pure organic FBM wet puddle grime (zero geometric ellipse borders!)
    im = im.filter(ImageFilter.GaussianBlur(radius=10))
    arr = np.asarray(im, dtype=np.float32)
    n1 = _fbm_noise_2d(H, W, seed=641, octaves=5, base_freq=8)
    n2 = _fbm_noise_2d(H, W, seed=642, octaves=4, base_freq=18)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    xx /= W
    yy /= H
    rad_fade = np.clip(1.0 - (((xx - 0.5) / 0.45) ** 2 + ((yy - 0.5) / 0.46) ** 2), 0.0, 1.0)
    rad_fade = rad_fade ** 1.8
    puddle_grime = np.clip((n1 - 0.38) * 1.9, 0.0, 1.0) * 85.0 * rad_fade
    fp_alpha = arr[:, :, 3] * (0.72 + 0.45 * n2) * rad_fade
    arr[:, :, 0] = 18 + n1 * 18
    arr[:, :, 1] = 20 + n1 * 16
    arr[:, :, 2] = 18 + n1 * 14
    arr[:, :, 3] = np.clip(np.maximum(fp_alpha, puddle_grime), 0, 210)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr.astype(np.uint8), mode="RGBA").save(out_path, compress_level=4)
    return (W, H)


def generate_all_chinese_decals() -> Dict[str, Dict[str, Any]]:
    """Generate all 8 crisp 1999 Chinese folk-horror RGBA decal PNGs in RawAssets/Decals_CN/."""
    DECALS_CN_DIR.mkdir(parents=True, exist_ok=True)
    specs: Dict[str, Dict[str, Any]] = {}

    for idx, num in enumerate(("101", "102", "103", "104")):
        did = f"Decal_CN_DoorPlate_{num}"
        p = DECALS_CN_DIR / f"{did}.png"
        w, h = _make_enamel_door_plate(num, p, seed=710 + idx * 17)
        specs[did] = {
            "png_path": f"RawAssets/Decals_CN/{p.name}",
            "width": w,
            "height": h,
            "has_alpha": True,
            "is_subsurface_paper": False,
            "roughness": 0.28,
            "metallic": 0.15,
            "role": f"1999 dark-green & white vitreous enamel door number plaque ({num})",
        }

    p_cpl = DECALS_CN_DIR / "Decal_CN_Couplet_Door101.png"
    w, h = _make_peeling_couplet(p_cpl)
    specs["Decal_CN_Couplet_Door101"] = {
        "png_path": f"RawAssets/Decals_CN/{p_cpl.name}",
        "width": w,
        "height": h,
        "has_alpha": True,
        "is_subsurface_paper": True,
        "roughness": 0.86,
        "metallic": 0.0,
        "role": "Faded peeling 1999 Spring Festival vertical crimson couplet strip (岁岁平安门户静)",
    }

    p_fu = DECALS_CN_DIR / "Decal_CN_Fu_UpsideDown.png"
    w, h = _make_upside_down_fu(p_fu)
    specs["Decal_CN_Fu_UpsideDown"] = {
        "png_path": f"RawAssets/Decals_CN/{p_fu.name}",
        "width": w,
        "height": h,
        "has_alpha": True,
        "is_subsurface_paper": True,
        "roughness": 0.86,
        "metallic": 0.0,
        "role": "Weathered faded crimson diamond upside-down Fu (倒福) paper pasted beside corridor door",
    }

    p_not = DECALS_CN_DIR / "Decal_CN_Notice_1999.png"
    w, h = _make_1999_notice(p_not)
    specs["Decal_CN_Notice_1999"] = {
        "png_path": f"RawAssets/Decals_CN/{p_not.name}",
        "width": w,
        "height": h,
        "has_alpha": True,
        "is_subsurface_paper": True,
        "roughness": 0.82,
        "metallic": 0.0,
        "role": "Yellowed damp 1999 official demolition & nighttime meter-reading notice with crimson star stamp",
    }

    p_fp = DECALS_CN_DIR / "Decal_CN_Floor_WetFootprints.png"
    w, h = _make_floor_wet_footprints(p_fp)
    specs["Decal_CN_Floor_WetFootprints"] = {
        "png_path": f"RawAssets/Decals_CN/{p_fp.name}",
        "width": w,
        "height": h,
        "has_alpha": True,
        "is_subsurface_paper": False,
        "roughness": 0.08,
        "metallic": 0.0,
        "role": "Subtle dark wet floor puddle grime and damp cloth-shoe footprint trail mask",
    }

    return specs


# ==============================================================================
# 2. BLENDER 4.5.17 HIGH-DETAIL 1999 PROP SCULPTING & FBX EXPORTER
# ==============================================================================

def _run_blender_pipeline(render_preview_path: Optional[str] = None, skip_textures: bool = False) -> None:
    import bpy  # type: ignore
    import bmesh  # type: ignore
    from mathutils import Euler, Matrix, Vector  # type: ignore

    t_start = time.time()
    PROPS_DIR.mkdir(parents=True, exist_ok=True)
    PROPS_TEX_DIR.mkdir(parents=True, exist_ok=True)
    DECALS_CN_DIR.mkdir(parents=True, exist_ok=True)

    # ------------------------------------------------------------------
    # Step A & B: Unpack GLB textures & generate 1024px PBR maps + 8 Chinese decals
    # ------------------------------------------------------------------
    tex_cache_meta = Path(tempfile.gettempdir()) / "xfl404_prop_tex_decal_cache.json"
    if skip_textures and tex_cache_meta.is_file():
        print(f"[TEX] Reusing cached texture/decal metadata from {tex_cache_meta}")
        with tex_cache_meta.open("r", encoding="utf-8") as f:
            tex_meta = json.load(f)
    else:
        tmp_glb_tex = Path(tempfile.mkdtemp(prefix="xfl404_glb_tex_"))
        if BICYCLE_GLB_PATH.is_file():
            bpy.ops.wm.read_factory_settings(use_empty=True)
            bpy.ops.import_scene.gltf(filepath=str(BICYCLE_GLB_PATH))
            for img in bpy.data.images:
                if img.size[0] > 0 and img.size[1] > 0:
                    safe_name = img.name.replace("/", "_").replace("\\", "_")
                    if not safe_name.lower().endswith(".png"):
                        safe_name += ".png"
                    img.filepath_raw = str(tmp_glb_tex / safe_name)
                    img.file_format = "PNG"
                    try:
                        img.save()
                    except Exception as exc:
                        print(f"[WARN] Could not unpack {img.name}: {exc}")

        cmd = [
            "python",
            str(SCRIPT_PATH),
            "--textures-only",
            "--glb-tex-dir", str(tmp_glb_tex),
            "--meta-out", str(tex_cache_meta),
        ]
        print(f"[TEX] Generating 1024px prop PBR maps & 8 Chinese decals via system Python...")
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0:
            print(res.stdout)
            print(res.stderr)
            raise RuntimeError(f"Texture/decal generation subprocess failed with rc={res.returncode}")
        if res.stdout.strip():
            print(res.stdout.strip())

        with tex_cache_meta.open("r", encoding="utf-8") as f:
            tex_meta = json.load(f)
    prop_mat_catalog: Dict[str, Dict[str, Any]] = tex_meta["prop_materials"]
    decal_catalog: Dict[str, Dict[str, Any]] = tex_meta["chinese_decals"]

    # ------------------------------------------------------------------
    # Step C: Reset Blender Scene (Metric 1.0m -> UE5 100cm via FBX_SCALE_ALL)
    # ------------------------------------------------------------------
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0

    # Build Blender materials wired cleanly to generated PNGs (with DX G-inversion for Cycles previews!)
    mat_cache: Dict[str, Any] = {}

    def get_mat(slot_name: str) -> Any:
        if slot_name in mat_cache:
            return mat_cache[slot_name]
        mat = bpy.data.materials.new(name=slot_name)
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        spec = prop_mat_catalog.get(slot_name)
        if spec:
            maps = spec.get("maps", {})
            alb_rel = maps.get("albedo")
            if alb_rel and (DEMO_ROOT / alb_rel).is_file():
                t_a = nt.nodes.new("ShaderNodeTexImage")
                t_a.image = bpy.data.images.load(str(DEMO_ROOT / alb_rel), check_existing=True)
                t_a.image.colorspace_settings.name = "sRGB"
                nt.links.new(t_a.outputs["Color"], bsdf.inputs["Base Color"])
            rgh_rel = maps.get("roughness")
            if rgh_rel and (DEMO_ROOT / rgh_rel).is_file():
                t_r = nt.nodes.new("ShaderNodeTexImage")
                t_r.image = bpy.data.images.load(str(DEMO_ROOT / rgh_rel), check_existing=True)
                t_r.image.colorspace_settings.name = "Non-Color"
                nt.links.new(t_r.outputs["Color"], bsdf.inputs["Roughness"])
            met_rel = maps.get("metallic")
            if met_rel and (DEMO_ROOT / met_rel).is_file():
                t_m = nt.nodes.new("ShaderNodeTexImage")
                t_m.image = bpy.data.images.load(str(DEMO_ROOT / met_rel), check_existing=True)
                t_m.image.colorspace_settings.name = "Non-Color"
                nt.links.new(t_m.outputs["Color"], bsdf.inputs["Metallic"])
            else:
                bsdf.inputs["Metallic"].default_value = float(spec.get("metallic_scalar", 0.0))
            nor_rel = maps.get("normal")
            if nor_rel and (DEMO_ROOT / nor_rel).is_file():
                t_n = nt.nodes.new("ShaderNodeTexImage")
                t_n.image = bpy.data.images.load(str(DEMO_ROOT / nor_rel), check_existing=True)
                t_n.image.colorspace_settings.name = "Non-Color"
                sep = nt.nodes.new("ShaderNodeSeparateColor")
                inv = nt.nodes.new("ShaderNodeMath")
                inv.operation = "SUBTRACT"
                inv.inputs[0].default_value = 1.0
                comb = nt.nodes.new("ShaderNodeCombineColor")
                nmap = nt.nodes.new("ShaderNodeNormalMap")
                nmap.inputs["Strength"].default_value = float(spec.get("normal_strength", 1.0))
                nt.links.new(t_n.outputs["Color"], sep.inputs["Color"])
                nt.links.new(sep.outputs["Red"], comb.inputs["Red"])
                nt.links.new(sep.outputs["Green"], inv.inputs[1])
                nt.links.new(inv.outputs["Value"], comb.inputs["Green"])
                nt.links.new(sep.outputs["Blue"], comb.inputs["Blue"])
                nt.links.new(comb.outputs["Color"], nmap.inputs["Color"])
                nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
        else:
            # Architectural MI_* fallback look for Blender Cycles preview
            arch_defaults = {
                "MI_Metal_RustedIron": ((0.22, 0.14, 0.10, 1.0), 0.68, 0.72),
                "MI_Metal_GalvanizedPipe": ((0.44, 0.46, 0.47, 1.0), 0.38, 0.85),
                "MI_Metal_GreenPaintedRust": ((0.14, 0.24, 0.18, 1.0), 0.54, 0.45),
                "MI_Brass_Hardware": ((0.62, 0.46, 0.18, 1.0), 0.28, 0.90),
                "MI_Wood_AgedDoor": ((0.26, 0.17, 0.11, 1.0), 0.58, 0.0),
                "MI_Wood_PeelingPaint": ((0.30, 0.32, 0.28, 1.0), 0.66, 0.0),
                "MI_Ceramic_Porcelain": ((0.76, 0.74, 0.68, 1.0), 0.22, 0.0),
            }
            col, rgh, met = arch_defaults.get(slot_name, ((0.5, 0.5, 0.5, 1.0), 0.6, 0.0))
            bsdf.inputs["Base Color"].default_value = col
            bsdf.inputs["Roughness"].default_value = rgh
            bsdf.inputs["Metallic"].default_value = met

        mat_cache[slot_name] = mat
        return mat

    # ------------------------------------------------------------------
    # Shared BMesh Sculpting Helpers
    # ------------------------------------------------------------------
    def add_box(bm, center, size, mat_idx, bevel=0.004, segs=2, rot=(0.0, 0.0, 0.0)):
        sx, sy, sz = size
        mat = (
            Matrix.Translation(center)
            @ Euler(rot, "XYZ").to_matrix().to_4x4()
            @ Matrix.Diagonal((sx, sy, sz, 1.0))
        )
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
        vset = set(ret["verts"])
        faces = [f for f in bm.faces if all(v in vset for v in f.verts)]
        for f in faces:
            f.material_index = mat_idx
        if bevel > 0.0:
            bw = min(bevel, min(sx, sy, sz) * 0.35)
            edges = list({e for f in faces for e in f.edges})
            bev = bmesh.ops.bevel(
                bm, geom=edges, offset=bw, offset_type="OFFSET",
                segments=segs, profile=0.5, affect="EDGES", clamp_overlap=True,
            )
            for f in bev.get("faces", []):
                f.material_index = mat_idx
        return ret["verts"]

    def add_cyl(bm, p0, p1, r1, r2, mat_idx, segs=20, cap=True):
        v0, v1 = Vector(p0), Vector(p1)
        d = v1 - v0
        L = d.length
        if L < 1e-6:
            return []
        mid = (v0 + v1) * 0.5
        q = Vector((0.0, 0.0, 1.0)).rotation_difference(d.normalized())
        mat = Matrix.Translation(mid) @ q.to_matrix().to_4x4()
        ret = bmesh.ops.create_cone(
            bm, cap_ends=cap, cap_tris=False, segments=segs,
            radius1=r1, radius2=r2, depth=L, matrix=mat,
        )
        vset = set(ret["verts"])
        for f in bm.faces:
            if all(v in vset for v in f.verts):
                f.material_index = mat_idx
        return ret["verts"]

    def add_lathe(bm, profile_rz, mat_idx, segs=40, center=(0.0, 0.0, 0.0), cap_bottom=False, cap_top=False, uv_mode="cyl"):
        """Revolve a list of (radius, z) points around Z axis with clean UVs."""
        cx, cy, cz = center
        uv_layer = bm.loops.layers.uv.verify()
        rings = []
        # Compute cumulative arc length for clean V coordinate
        arc = [0.0]
        for i in range(1, len(profile_rz)):
            dr = profile_rz[i][0] - profile_rz[i - 1][0]
            dz = profile_rz[i][1] - profile_rz[i - 1][1]
            arc.append(arc[-1] + math.hypot(dr, dz))
        total_arc = max(arc[-1], 1e-5)

        for ri, (rad, z) in enumerate(profile_rz):
            ring = []
            for si in range(segs):
                a = 2.0 * math.pi * si / segs
                ring.append(bm.verts.new((cx + rad * math.cos(a), cy + rad * math.sin(a), cz + z)))
            rings.append((ring, arc[ri] / total_arc, rad))

        max_r = max(max(p[0] for p in profile_rz), 1e-5)
        for ri in range(len(rings) - 1):
            r0, v0, rad0 = rings[ri]
            r1, v1, rad1 = rings[ri + 1]
            for si in range(segs):
                sn = (si + 1) % segs
                try:
                    f = bm.faces.new((r0[si], r0[sn], r1[sn], r1[si]))
                    f.material_index = mat_idx
                    if uv_mode == "polar":
                        for loop in f.loops:
                            co = loop.vert.co
                            u = 0.5 + (co.x - cx) / (2.0 * max_r) * 0.96
                            v = 0.5 + (co.y - cy) / (2.0 * max_r) * 0.96
                            loop[uv_layer].uv = (u, v)
                    else:
                        u0 = si / segs
                        u1 = (si + 1) / segs
                        for loop, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                            loop[uv_layer].uv = uv
                except ValueError:
                    pass

        if cap_bottom and len(rings) > 0:
            ring0, _, _ = rings[0]
            try:
                f = bm.faces.new(list(reversed(ring0)))
                f.material_index = mat_idx
                for loop in f.loops:
                    co = loop.vert.co
                    loop[uv_layer].uv = (0.5 + (co.x - cx) / (2.0 * max_r) * 0.94, 0.5 + (co.y - cy) / (2.0 * max_r) * 0.94)
            except ValueError:
                pass
        if cap_top and len(rings) > 0:
            ringN, _, _ = rings[-1]
            try:
                f = bm.faces.new(ringN)
                f.material_index = mat_idx
                for loop in f.loops:
                    co = loop.vert.co
                    loop[uv_layer].uv = (0.5 + (co.x - cx) / (2.0 * max_r) * 0.94, 0.5 + (co.y - cy) / (2.0 * max_r) * 0.94)
            except ValueError:
                pass

    def add_tube(bm, points, radius, mat_idx, segs=10, cap=True):
        pts = [Vector(p) for p in points]
        if len(pts) < 2:
            return
        rings = []
        prev_up = Vector((0.0, 0.0, 1.0))
        for i, p in enumerate(pts):
            t = (pts[1] - pts[0]) if i == 0 else ((pts[-1] - pts[-2]) if i == len(pts) - 1 else (pts[i + 1] - pts[i - 1]))
            if t.length < 1e-6:
                t = Vector((1.0, 0.0, 0.0))
            else:
                t.normalize()
            if abs(t.dot(prev_up)) > 0.95:
                prev_up = Vector((1.0, 0.0, 0.0))
            side = t.cross(prev_up).normalized()
            up = side.cross(t).normalized()
            prev_up = up
            ring = []
            for k in range(segs):
                a = 2.0 * math.pi * k / segs
                ring.append(bm.verts.new(p + (side * math.cos(a) + up * math.sin(a)) * radius))
            rings.append(ring)
        for i in range(len(rings) - 1):
            for k in range(segs):
                kn = (k + 1) % segs
                try:
                    f = bm.faces.new((rings[i][k], rings[i][kn], rings[i + 1][kn], rings[i + 1][k]))
                    f.material_index = mat_idx
                except ValueError:
                    pass
        if cap:
            try:
                f0 = bm.faces.new(list(reversed(rings[0])))
                f0.material_index = mat_idx
                f1 = bm.faces.new(rings[-1])
                f1.material_index = mat_idx
            except ValueError:
                pass

    def apply_box_uv_missing(bm, scale=2.2):
        """Assign box UVs ONLY to faces that still have zero/default UVs (preserves custom lathe/sheet UVs!)."""
        uv_layer = bm.loops.layers.uv.verify()
        for f in bm.faces:
            # Check if face already has non-degenerate UVs
            uvs = [loop[uv_layer].uv for loop in f.loops]
            du = max(u.x for u in uvs) - min(u.x for u in uvs)
            dv = max(u.y for u in uvs) - min(u.y for u in uvs)
            if du > 1e-4 or dv > 1e-4:
                continue
            n = f.normal
            ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
            for loop in f.loops:
                co = loop.vert.co
                if az >= ax and az >= ay:
                    loop[uv_layer].uv = (co.x * scale, co.y * scale)
                elif ay >= ax:
                    loop[uv_layer].uv = (co.x * scale, co.z * scale)
                else:
                    loop[uv_layer].uv = (co.y * scale, co.z * scale)

    def finalize_prop(bm, name: str, slot_names: List[str], uv_scale=2.2, sharp_deg=42.0, ground_z=True, wall_back_y=False):
        ngons = [f for f in bm.faces if len(f.verts) > 4]
        if ngons:
            bmesh.ops.triangulate(bm, faces=ngons)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        apply_box_uv_missing(bm, scale=uv_scale)

        # Ground pivot strictly at Z=0 (or back-flush Y=0 for wall-mounted props)
        if bm.verts:
            if ground_z:
                min_z = min(v.co.z for v in bm.verts)
                if abs(min_z) > 1e-6:
                    bmesh.ops.translate(bm, verts=bm.verts, vec=(0.0, 0.0, -min_z))
            if wall_back_y:
                max_y = max(v.co.y for v in bm.verts)
                if abs(max_y) > 1e-6:
                    bmesh.ops.translate(bm, verts=bm.verts, vec=(0.0, -max_y, 0.0))

        # Smooth shading + sharp edges for crisp UE5 normal groups
        thresh = math.radians(sharp_deg)
        for f in bm.faces:
            f.smooth = True
        for e in bm.edges:
            if len(e.link_faces) == 2:
                e.smooth = (e.calc_face_angle(0.0) < thresh)
            else:
                e.smooth = False

        # Prune unused slots
        used = sorted(set(f.material_index for f in bm.faces))
        if not used:
            used = [0]
        remap = {old_i: new_i for new_i, old_i in enumerate(used)}
        for f in bm.faces:
            f.material_index = remap[f.material_index]

        mesh = bpy.data.meshes.new(name + "_Mesh")
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
        for old_i in used:
            mesh.materials.append(get_mat(slot_names[old_i]))

        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj

    # ------------------------------------------------------------------
    # PROP 1: SM_Prop_RustedBicycle_28 (adapted from barrier_rusted_bicycle.glb)
    # ------------------------------------------------------------------
    def build_prop_bicycle():
        if not BICYCLE_GLB_PATH.is_file():
            raise FileNotFoundError(f"Missing source GLB: {BICYCLE_GLB_PATH}")
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(BICYCLE_GLB_PATH))
        imported_meshes = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
        imported_others = [o for o in bpy.data.objects if o not in before and o.type != "MESH"]

        # Join imported bicycle meshes cleanly & bake world transforms
        bpy.ops.object.select_all(action="DESELECT")
        for o in imported_meshes:
            o.select_set(True)
        bpy.context.view_layer.objects.active = imported_meshes[0]
        if len(imported_meshes) > 1:
            bpy.ops.object.join()
        obj = bpy.context.view_layer.objects.active
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        for o in imported_others:
            bpy.data.objects.remove(o, do_unlink=True)

        # Apply subtle authentic 7.5-deg wall lean toward +Y (North wall in Blender = +Y -> UE5 -Y!)
        # and re-center XY + strictly ground min_z = 0.0!
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0.0, 0.0, 0.0), matrix=Matrix.Rotation(math.radians(-7.5), 3, "X"))
        xs = [v.co.x for v in bm.verts]
        ys = [v.co.y for v in bm.verts]
        zs = [v.co.z for v in bm.verts]
        bmesh.ops.translate(bm, verts=bm.verts, vec=(-(min(xs) + max(xs)) * 0.5, -(min(ys) + max(ys)) * 0.5, -min(zs)))
        ngons = [f for f in bm.faces if len(f.verts) > 4]
        if ngons:
            bmesh.ops.triangulate(bm, faces=ngons)
        bm.to_mesh(obj.data)
        bm.free()

        # Remap GLB material names to our clean UE5 MI_Prop_Bicycle* slots!
        glb_remap = {
            "MAT_BC_BlackFrame": "MI_Prop_BicycleFrame",
            "MAT_BC_RustedChrome": "MI_Prop_BicycleChrome",
            "MAT_BC_Rubber": "MI_Prop_BicycleRubber",
            "MAT_BC_Saddle": "MI_Prop_BicycleSaddle",
            "MAT_BC_Rust": "MI_Prop_BicycleRust",
        }
        new_mats = []
        for m in obj.data.materials:
            clean = m.name.split(".")[0] if m else ""
            target_name = glb_remap.get(clean, "MI_Prop_BicycleRust")
            new_mats.append(get_mat(target_name))
        obj.data.materials.clear()
        for nm in new_mats:
            obj.data.materials.append(nm)
        obj.name = "SM_Prop_RustedBicycle_28"
        obj.data.name = "SM_Prop_RustedBicycle_28_Mesh"
        obj.data.update()
        return obj

    # ------------------------------------------------------------------
    # PROP 2: SM_Prop_LeakBucket_Water (galvanized bucket + glossy rippled dark rainwater!)
    # ------------------------------------------------------------------
    def build_prop_leak_bucket():
        slots = ["MI_Prop_EnamelBucket", "MI_Prop_DarkRippleWater", "MI_Metal_RustedIron", "MI_Wood_AgedDoor"]
        bm = bmesh.new()
        # Tapered 1999 galvanized bucket (bottom R=0.115m, top R=0.158m, height=0.31m) with rolled rim & recessed bottom foot
        prof = [
            (0.114, 0.000),
            (0.116, 0.018),
            (0.128, 0.095),
            (0.132, 0.102),  # stamped rib 1
            (0.129, 0.109),
            (0.145, 0.220),
            (0.149, 0.227),  # stamped rib 2
            (0.146, 0.234),
            (0.158, 0.304),
            (0.165, 0.310),  # rolled wire rim outer
            (0.163, 0.318),
            (0.155, 0.318),  # rolled wire rim inner
            (0.151, 0.304),
            (0.112, 0.022),  # inner wall down to recessed bottom
            (0.001, 0.022),
        ]
        add_lathe(bm, prof, 0, segs=44, cap_bottom=True, cap_top=False, uv_mode="cyl")

        # Glossy dark standing rainwater surface inside at Z=0.238m (with subtle concentric 3D ripple geometry!)
        water_prof = []
        r_water = 0.145
        for k in range(18):
            frac = k / 17.0
            r = max(0.001, frac * r_water)
            rip_z = 0.238 + 0.0022 * math.sin(frac * 18.0) * math.exp(-frac * 2.4)
            water_prof.append((r, rip_z))
        add_lathe(bm, water_prof, 1, segs=44, cap_bottom=False, cap_top=False, uv_mode="polar")

        # 2 Riveted lug ears on left & right rim
        for sx in (-1, 1):
            add_box(bm, (sx * 0.162, 0.0, 0.302), (0.016, 0.036, 0.044), 2, bevel=0.003, segs=1)
            add_cyl(bm, (sx * 0.152, 0.0, 0.314), (sx * 0.174, 0.0, 0.314), 0.005, 0.005, 2, segs=10)

        # Draped wire bail handle resting at a natural 52-deg angle over one side + wooden grip sleeve
        bail_pts = []
        tilt = math.radians(52.0)
        for k in range(25):
            a = math.pi * k / 24.0
            bx = -0.166 * math.cos(a)
            by_local = 0.0
            bz_local = 0.185 * math.sin(a)
            by = by_local * math.cos(tilt) - bz_local * math.sin(tilt)
            bz = 0.314 + by_local * math.sin(tilt) + bz_local * math.cos(tilt)
            bail_pts.append((bx, by, bz))
        add_tube(bm, bail_pts, 0.0035, 2, segs=8)
        # Wooden hand grip around middle of bail wire
        g_y = -0.185 * math.sin(tilt)
        g_z = 0.314 + 0.185 * math.cos(tilt)
        add_cyl(bm, (-0.045, g_y, g_z), (0.045, g_y, g_z), 0.011, 0.011, 3, segs=14)

        return finalize_prop(bm, "SM_Prop_LeakBucket_Water", slots, uv_scale=2.6, sharp_deg=44.0)

    # ------------------------------------------------------------------
    # PROP 3: SM_Prop_CardboardBoxStack (2 battered 1999 moving cartons + open flaps + tape/twine)
    # ------------------------------------------------------------------
    def build_prop_cardboard_stack():
        slots = ["MI_Prop_CardboardBox", "MI_Prop_PackingTape"]
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.verify()

        def add_uv_box_cardboard(center, size, rot_z=0.0, mat_i=0, sag=0.006):
            sx, sy, sz = size
            cx, cy, cz = center
            m_rot = Matrix.Translation((cx, cy, cz)) @ Matrix.Rotation(rot_z, 4, "Z")
            # Subdivided slight damp-sagging carton
            ret = bmesh.ops.create_cube(bm, size=1.0)
            verts = ret["verts"]
            vset = set(verts)
            for v in verts:
                # Slight organic damp bulge near bottom
                bulge = 1.0 + (sag if v.co.z < 0 else -sag * 0.4)
                v.co = m_rot @ Vector((v.co.x * sx * bulge, v.co.y * sy * bulge, v.co.z * sz))
            faces = [f for f in bm.faces if all(v in vset for v in f.verts)]
            edges = list({e for f in faces for e in f.edges})
            bev = bmesh.ops.bevel(bm, geom=edges, offset=0.007, segments=2, affect="EDGES", clamp_overlap=True)
            all_f = [f for f in (set(faces) | set(bev.get("faces", []))) if f.is_valid]
            for f in all_f:
                f.material_index = mat_i
                # Clean [0..1] face UV for crisp readable Chinese stencil on vertical faces!
                n = f.normal
                for loop in f.loops:
                    lp = m_rot.inverted() @ loop.vert.co
                    if abs(n.z) > 0.7:
                        loop[uv_layer].uv = (lp.x / max(sx, 0.01) + 0.5, lp.y / max(sy, 0.01) + 0.5)
                    elif abs(n.y) >= abs(n.x):
                        loop[uv_layer].uv = (lp.x / max(sx, 0.01) + 0.5, lp.z / max(sz, 0.01) + 0.5)
                    else:
                        loop[uv_layer].uv = (lp.y / max(sy, 0.01) + 0.5, lp.z / max(sz, 0.01) + 0.5)

        # Bottom large taped moving box (56x40x36 cm)
        add_uv_box_cardboard((0.0, 0.0, 0.18), (0.56, 0.40, 0.36), rot_z=0.0, mat_i=0, sag=0.018)
        # Packing tape cross strip on top & front lip of bottom box
        add_box(bm, (0.0, 0.0, 0.362), (0.565, 0.055, 0.004), 1, bevel=0.001, segs=1)
        add_box(bm, (0.0, -0.203, 0.330), (0.055, 0.004, 0.068), 1, bevel=0.001, segs=1)
        # Sisal twine binding loops around bottom box
        for tx in (-0.17, 0.17):
            pts = [(tx, -0.206, 0.004), (tx, -0.206, 0.364), (tx, 0.206, 0.364), (tx, 0.206, 0.004), (tx, -0.206, 0.004)]
            add_tube(bm, pts, 0.0038, 1, segs=6, cap=False)

        # Upper slightly smaller askew box (44x32x28 cm) sitting at Z=0.36..0.64m with half-open crooked flaps!
        ux, uy, uz = -0.03, 0.015, 0.36
        urot = math.radians(11.0)
        # Hollow upper box walls (left, right, front, back, bottom) so open top shows dark interior!
        w_t = 0.010
        m_u = Matrix.Translation((ux, uy, uz)) @ Matrix.Rotation(urot, 4, "Z")
        for loc_c, loc_s in [
            ((0.0, 0.0, 0.006), (0.44, 0.32, 0.012)),
            ((0.0, -0.155, 0.14), (0.44, w_t, 0.28)),
            ((0.0,  0.155, 0.14), (0.44, w_t, 0.28)),
            ((-0.215, 0.0, 0.14), (w_t, 0.31, 0.28)),
            (( 0.215, 0.0, 0.14), (w_t, 0.31, 0.28)),
        ]:
            wc = m_u @ Vector(loc_c)
            add_box(bm, wc, loc_s, 0, bevel=0.002, segs=1, rot=(0.0, 0.0, urot))
        # 2 crooked folded-back cardboard flaps on upper box
        flap1_m = m_u @ Matrix.Translation((0.0, -0.155, 0.28)) @ Matrix.Rotation(math.radians(-118.0), 4, "X") @ Matrix.Translation((0.0, 0.075, 0.0))
        ret1 = bmesh.ops.create_cube(bm, size=1.0, matrix=flap1_m @ Matrix.Diagonal((0.43, 0.15, 0.008, 1.0)))
        vset1 = set(ret1["verts"])
        for f in bm.faces:
            if all(v in vset1 for v in f.verts):
                f.material_index = 0
        flap2_m = m_u @ Matrix.Translation((0.0, 0.155, 0.28)) @ Matrix.Rotation(math.radians(38.0), 4, "X") @ Matrix.Translation((0.0, -0.075, 0.0))
        ret2 = bmesh.ops.create_cube(bm, size=1.0, matrix=flap2_m @ Matrix.Diagonal((0.43, 0.15, 0.008, 1.0)))
        vset2 = set(ret2["verts"])
        for f in bm.faces:
            if all(v in vset2 for v in f.verts):
                f.material_index = 0

        return finalize_prop(bm, "SM_Prop_CardboardBoxStack", slots, uv_scale=2.2, sharp_deg=40.0)

    # ------------------------------------------------------------------
    # PROP 4: SM_Prop_CoalCrate_90s (slatted wooden crate + stacked 12-hole honeycomb coal briquettes + iron tongs!)
    # ------------------------------------------------------------------
    def build_prop_coal_crate():
        slots = ["MI_Prop_CrateWood", "MI_Prop_CoalBriquette", "MI_Metal_RustedIron"]
        bm = bmesh.new()
        # Sturdy slatted wooden coal crate (68x44x38 cm)
        W_c, D_c, H_c = 0.68, 0.44, 0.36
        # 4 corner posts
        for sx in (-1, 1):
            for sy in (-1, 1):
                add_box(bm, (sx * (W_c * 0.5 - 0.022), sy * (D_c * 0.5 - 0.022), H_c * 0.5), (0.040, 0.040, H_c), 0, bevel=0.003, segs=1)
        # Bottom deck planks
        for yi in range(4):
            py = -D_c * 0.375 + yi * (D_c * 0.25)
            add_box(bm, (0.0, py, 0.018), (W_c - 0.02, 0.092, 0.018), 0, bevel=0.002, segs=1)
        # Horizontal side slats (3 tiers with authentic gaps!)
        for hz in (0.075, 0.185, 0.295):
            for sy in (-1, 1):
                add_box(bm, (0.0, sy * (D_c * 0.5 - 0.008), hz), (W_c, 0.016, 0.082), 0, bevel=0.0025, segs=1)
            for sx in (-1, 1):
                add_box(bm, (sx * (W_c * 0.5 - 0.008), 0.0, hz), (0.016, D_c - 0.03, 0.082), 0, bevel=0.0025, segs=1)

        # Packed 1999 cylindrical honeycomb coal briquettes (蜂窝煤: D=12cm, H=9.5cm) stacked 2-3 high!
        def add_honeycomb_briquette(cx, cy, cz, tilt_x=0.0, tilt_y=0.0):
            r_out = 0.060
            h_br = 0.094
            m_br = Matrix.Translation((cx, cy, cz + h_br * 0.5)) @ Euler((tilt_x, tilt_y, 0.0), "XYZ").to_matrix().to_4x4()
            ret = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=18, radius1=r_out, radius2=r_out * 0.98, depth=h_br, matrix=m_br)
            vset = set(ret["verts"])
            for f in bm.faces:
                if all(v in vset for v in f.verts):
                    f.material_index = 1
            # 7 dark recessed honeycomb air-hole dimples stamped on top face
            top_pts = [(0.0, 0.0)] + [(0.032 * math.cos(k * math.pi / 3.0), 0.032 * math.sin(k * math.pi / 3.0)) for k in range(6)]
            for hx, hy in top_pts:
                p_top = m_br @ Vector((hx, hy, h_br * 0.5 + 0.001))
                p_bot = m_br @ Vector((hx, hy, h_br * 0.5 - 0.018))
                add_cyl(bm, p_bot, p_top, 0.0085, 0.0085, 2, segs=8)

        # Bottom & second layer inside crate + 2 extra briquettes stacked neatly on top
        xs_b = (-0.21, -0.07, 0.07, 0.21)
        ys_b = (-0.11, 0.02, 0.13)
        for ix, bx in enumerate(xs_b):
            for iy, by in enumerate(ys_b):
                if (ix + iy) % 2 == 0 or iy < 2:
                    add_honeycomb_briquette(bx, by, 0.028)
                    add_honeycomb_briquette(bx + 0.004 * (ix - 1), by, 0.123)
                    if (ix in (0, 1, 2) and iy in (0, 1)):
                        add_honeycomb_briquette(bx - 0.003, by + 0.004, 0.218)
        # Crown top layer peeking above rim
        add_honeycomb_briquette(-0.14, -0.04, 0.313, tilt_x=0.04)
        add_honeycomb_briquette(0.02, -0.05, 0.313, tilt_y=-0.05)

        # Rusted iron coal tongs (火钳) resting diagonally across right edge of crate
        add_tube(bm, [(0.24, -0.22, 0.02), (0.31, -0.18, 0.24), (0.33, -0.04, 0.44)], 0.006, 2, segs=8)
        add_tube(bm, [(0.27, -0.22, 0.02), (0.31, -0.18, 0.24), (0.37, 0.02, 0.42)], 0.006, 2, segs=8)

        return finalize_prop(bm, "SM_Prop_CoalCrate_90s", slots, uv_scale=2.4, sharp_deg=42.0)

    # ------------------------------------------------------------------
    # PROP 5: SM_Prop_WoodenStool_90s (worn 1999 Chinese mortise-and-tenon stool, exact height 42.0cm!)
    # ------------------------------------------------------------------
    def build_prop_wooden_stool():
        slots = ["MI_Prop_WornStoolWood", "MI_Metal_RustedIron"]
        bm = bmesh.new()
        H_s = 0.420  # EXACT 42.0cm top surface so thermos rests flush with 0.0mm gap!
        seat_t = 0.026
        # Beveled solid plank seat (34x25 cm) with slight center finger-slot cutout style groove
        add_box(bm, (0.0, 0.0, H_s - seat_t * 0.5), (0.34, 0.25, seat_t), 0, bevel=0.006, segs=2)
        # Apron rails under seat
        for sy in (-0.088, 0.088):
            add_box(bm, (0.0, sy, H_s - seat_t - 0.026), (0.26, 0.020, 0.052), 0, bevel=0.003, segs=1)
        for sx in (-0.122, 0.122):
            add_box(bm, (sx, 0.0, H_s - seat_t - 0.026), (0.020, 0.175, 0.052), 0, bevel=0.003, segs=1)
        # 4 splayed tapered wooden legs
        for sx in (-1, 1):
            for sy in (-1, 1):
                p_top = (sx * 0.118, sy * 0.082, H_s - seat_t)
                p_bot = (sx * 0.156, sy * 0.118, 0.0)
                add_cyl(bm, p_bot, p_top, 0.015, 0.019, 0, segs=8)
        # Lower mortised stretcher rungs
        for sy in (-1, 1):
            add_cyl(bm, (-0.142, sy * 0.104, 0.135), (0.142, sy * 0.104, 0.135), 0.010, 0.010, 0, segs=8)
        for sx in (-1, 1):
            add_cyl(bm, (sx * 0.142, -0.104, 0.155), (sx * 0.142, 0.104, 0.155), 0.010, 0.010, 0, segs=8)
        # Tiny rusted corner reinforcement brackets
        for sx in (-0.116, 0.116):
            add_box(bm, (sx, -0.088, H_s - seat_t - 0.030), (0.016, 0.024, 0.016), 1, bevel=0.002, segs=1)

        return finalize_prop(bm, "SM_Prop_WoodenStool_90s", slots, uv_scale=2.8, sharp_deg=42.0)

    # ------------------------------------------------------------------
    # PROP 6: SM_Prop_EnamelWashbasin (classic 1999 Chinese peony white/blue enamel washbasin)
    # ------------------------------------------------------------------
    def build_prop_enamel_washbasin():
        slots = ["MI_Prop_EnamelBasin"]
        bm = bmesh.new()
        # Authentic 36cm diameter x 10.8cm tall 1999 enamel washbasin with rolled rim & polar UV!
        prof = [
            (0.001, 0.004),
            (0.112, 0.004),  # outer bottom
            (0.116, 0.000),  # foot contact ring
            (0.122, 0.004),
            (0.148, 0.042),
            (0.168, 0.088),
            (0.184, 0.102),  # flared rim
            (0.188, 0.108),  # rolled bead outer
            (0.184, 0.112),
            (0.178, 0.107),  # rolled bead inner
            (0.163, 0.088),
            (0.142, 0.042),
            (0.114, 0.010),
            (0.001, 0.009),  # inner bottom center (peony flower!)
        ]
        add_lathe(bm, prof, 0, segs=48, cap_bottom=False, cap_top=False, uv_mode="polar")
        return finalize_prop(bm, "SM_Prop_EnamelWashbasin", slots, uv_scale=1.0, sharp_deg=48.0)

    # ------------------------------------------------------------------
    # PROP 7: SM_Prop_VintageThermos (1999 crimson peony tin-cased glass-lined thermos flask!)
    # ------------------------------------------------------------------
    def build_prop_vintage_thermos():
        slots = ["MI_Prop_ThermosBody", "MI_Metal_GalvanizedPipe", "MI_Brass_Hardware"]
        bm = bmesh.new()
        # Main tin cylindrical body (D=14.4cm, body H=28.5cm)
        body_prof = [
            (0.068, 0.000),
            (0.072, 0.014),
            (0.072, 0.278),
            (0.070, 0.285),
        ]
        add_lathe(bm, body_prof, 0, segs=40, cap_bottom=True, cap_top=False, uv_mode="cyl")
        # Aluminum shoulder collar + ribbed screw cup lid (Z=0.285..0.382m)
        top_prof = [
            (0.072, 0.282),
            (0.074, 0.289),
            (0.056, 0.312),
            (0.048, 0.318),
            (0.050, 0.324),  # screw cup bottom bead
            (0.049, 0.376),
            (0.044, 0.383),
            (0.001, 0.384),
        ]
        add_lathe(bm, top_prof, 1, segs=40, cap_bottom=False, cap_top=False, uv_mode="cyl")
        # Bottom aluminum rim ring
        add_lathe(bm, [(0.073, 0.002), (0.073, 0.018), (0.070, 0.018)], 1, segs=40, uv_mode="cyl")
        # Classic side D-handle (baked painted/brass grip bracket)
        h_pts = [
            (0.071, 0.0, 0.268),
            (0.112, 0.0, 0.258),
            (0.118, 0.0, 0.190),
            (0.112, 0.0, 0.122),
            (0.071, 0.0, 0.112),
        ]
        add_tube(bm, h_pts, 0.0075, 2, segs=10)
        # Riveted brass spout collar lip on opposite side
        add_box(bm, (-0.068, 0.0, 0.296), (0.022, 0.026, 0.018), 2, bevel=0.004, segs=1)
        return finalize_prop(bm, "SM_Prop_VintageThermos", slots, uv_scale=2.4, sharp_deg=44.0)

    # ------------------------------------------------------------------
    # PROP 8: SM_Prop_BroomAndMop (leaning sorghum twig broom + damp cotton mop pair!)
    # ------------------------------------------------------------------
    def build_prop_broom_and_mop():
        slots = ["MI_Prop_BambooPole", "MI_Prop_SorghumBristle", "MI_Prop_CottonMop", "MI_Metal_RustedIron"]
        bm = bmesh.new()

        # --- A. Sorghum Twig Broom (高粱扫帚, tilted slightly back toward +Y wall!) ---
        b_tilt = Matrix.Translation((-0.09, 0.0, 0.0)) @ Euler((math.radians(-11.0), math.radians(5.0), math.radians(8.0)), "XYZ").to_matrix().to_4x4()
        # Bamboo pole (Z=0.38..1.38m)
        add_cyl(bm, b_tilt @ Vector((0.0, 0.0, 0.38)), b_tilt @ Vector((0.0, 0.0, 1.38)), 0.013, 0.012, 0, segs=12)
        # Bound broom neck collar with iron wire wraps
        for wz in (0.34, 0.39, 0.44):
            add_cyl(bm, b_tilt @ Vector((0.0, 0.0, wz - 0.005)), b_tilt @ Vector((0.0, 0.0, wz + 0.005)), 0.026, 0.024, 3, segs=14)
        # Splayed multi-bundle sorghum bristle fan (15 tapered organic twig clusters from Z=0.0..0.44m!)
        for bi in range(15):
            frac = (bi / 14.0) - 0.5
            bx_bot = frac * 0.28
            by_bot = 0.022 * math.sin(bi * 2.1)
            bx_top = frac * 0.036
            by_top = 0.012 * math.cos(bi * 1.7)
            r_b = 0.018 - abs(frac) * 0.006
            add_cyl(bm, b_tilt @ Vector((bx_bot, by_bot, 0.005)), b_tilt @ Vector((bx_top, by_top, 0.43)), r_b, 0.010, 1, segs=7)
        # Horizontal twine stitch binding across mid fan
        add_tube(bm, [b_tilt @ Vector((-0.095, -0.020, 0.24)), b_tilt @ Vector((0.0, -0.026, 0.24)), b_tilt @ Vector((0.095, -0.020, 0.24))], 0.0045, 3, segs=6)

        # --- B. Wooden-Handle Cotton String Mop (棉线拖把, leaning alongside broom!) ---
        m_tilt = Matrix.Translation((0.10, 0.02, 0.0)) @ Euler((math.radians(-13.0), math.radians(-7.0), math.radians(-12.0)), "XYZ").to_matrix().to_4x4()
        add_cyl(bm, m_tilt @ Vector((0.0, 0.0, 0.14)), m_tilt @ Vector((0.0, 0.0, 1.32)), 0.014, 0.013, 0, segs=12)
        # Rusted iron T-clamp holding cotton mop head
        add_box(bm, m_tilt @ Vector((0.0, 0.0, 0.145)), (0.145, 0.032, 0.026), 3, bevel=0.004, segs=1, rot=(math.radians(-13.0), math.radians(-7.0), math.radians(-12.0)))
        # 24 draped damp cotton mop rope strands pooling organically on floor!
        for mi in range(24):
            ang = 2.0 * math.pi * mi / 24.0
            rx_t = 0.068 * math.cos(ang)
            ry_t = 0.024 * math.sin(ang)
            rx_b = 0.115 * math.cos(ang + 0.18 * math.sin(mi))
            ry_b = 0.085 * math.sin(ang + 0.18 * math.cos(mi))
            p0 = m_tilt @ Vector((rx_t, ry_t, 0.14))
            p1 = m_tilt @ Vector((rx_b * 0.72, ry_b * 0.72, 0.065))
            p2 = m_tilt @ Vector((rx_b, ry_b, 0.014))
            p2.z = max(0.009, p2.z)
            add_tube(bm, [p0, p1, p2], 0.0085, 2, segs=6)

        return finalize_prop(bm, "SM_Prop_BroomAndMop", slots, uv_scale=2.6, sharp_deg=44.0)

    # ------------------------------------------------------------------
    # PROP 9: SM_Prop_VintageSuitcase (dusty 1999 brown fiberboard suitcase + brass corners & straps)
    # ------------------------------------------------------------------
    def build_prop_vintage_suitcase():
        slots = ["MI_Prop_SuitcaseLeather", "MI_Brass_Hardware", "MI_Metal_RustedIron"]
        bm = bmesh.new()
        # Standing upright suitcase (62cm wide x 20cm deep x 44cm tall)
        W_s, D_s, H_s = 0.62, 0.20, 0.44
        # Main body & lid split with subtle seam groove
        add_box(bm, (0.0, 0.026, H_s * 0.5), (W_s, D_s * 0.66, H_s), 0, bevel=0.016, segs=3)
        add_box(bm, (0.0, -0.062, H_s * 0.5), (W_s - 0.004, D_s * 0.34, H_s - 0.004), 0, bevel=0.014, segs=3)
        # Seam trim strip
        add_box(bm, (0.0, -0.036, H_s * 0.5), (W_s + 0.004, 0.010, H_s + 0.004), 2, bevel=0.002, segs=1)
        # 8 Riveted brass corner protectors
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (0.026, H_s - 0.026):
                    add_box(bm, (sx * (W_s * 0.5 - 0.014), sy * (D_s * 0.5 - 0.014), sz), (0.048, 0.048, 0.052), 1, bevel=0.006, segs=2)
        # Twin vertical leather cinch straps + brass buckles
        for bx in (-0.175, 0.175):
            add_box(bm, (bx, 0.0, H_s * 0.5), (0.030, D_s + 0.010, H_s + 0.008), 0, bevel=0.003, segs=1)
            add_box(bm, (bx, -D_s * 0.5 - 0.008, H_s * 0.55), (0.040, 0.012, 0.044), 1, bevel=0.003, segs=1)
        # Dual brass snap latches on top edge
        for lx in (-0.195, 0.195):
            add_box(bm, (lx, -0.036, H_s + 0.008), (0.046, 0.036, 0.022), 1, bevel=0.003, segs=1)
        # Molded curved top leather handle + metal D-rings
        for rx in (-0.072, 0.072):
            add_box(bm, (rx, -0.015, H_s + 0.012), (0.020, 0.026, 0.024), 1, bevel=0.003, segs=1)
        h_pts = [(-0.072, -0.015, H_s + 0.016), (-0.062, -0.015, H_s + 0.068), (0.0, -0.015, H_s + 0.078), (0.062, -0.015, H_s + 0.068), (0.072, -0.015, H_s + 0.016)]
        add_tube(bm, h_pts, 0.012, 0, segs=10)
        # Bottom metal feet studs
        for fx in (-0.21, 0.21):
            for fy in (-0.055, 0.055):
                add_cyl(bm, (fx, fy, 0.0), (fx, fy, 0.012), 0.011, 0.011, 2, segs=10)

        return finalize_prop(bm, "SM_Prop_VintageSuitcase", slots, uv_scale=2.2, sharp_deg=42.0)

    # ------------------------------------------------------------------
    # PROP 10: SM_Prop_GasCylinder_90s (iconic 1999 15kg domestic LPG cylinder 煤气罐!)
    # ------------------------------------------------------------------
    def build_prop_gas_cylinder():
        slots = ["MI_Prop_GasCylinder", "MI_Brass_Hardware", "MI_Metal_RustedIron"]
        bm = bmesh.new()
        # Authentic 15kg Chinese LPG cylinder (D=32cm, H=62cm)
        tank_prof = [
            (0.118, 0.000),  # bottom steel foot-ring contact
            (0.124, 0.000),
            (0.124, 0.052),
            (0.145, 0.072),
            (0.160, 0.105),  # lower dome curve
            (0.160, 0.285),  # center weld bead
            (0.163, 0.292),
            (0.160, 0.299),
            (0.160, 0.445),  # upper shoulder
            (0.148, 0.482),
            (0.115, 0.514),
            (0.062, 0.534),
            (0.026, 0.542),
            (0.026, 0.556),
        ]
        add_lathe(bm, tank_prof, 0, segs=40, cap_bottom=True, cap_top=True, uv_mode="cyl")

        # Protective top steel collar shroud (护罩 with 2 hand-carry side slots!)
        # Build collar as 2 curved arc segments leaving carry openings
        col_r_out, col_r_in = 0.098, 0.091
        for arc_idx in range(2):
            a0 = arc_idx * math.pi + 0.36
            a1 = (arc_idx + 1) * math.pi - 0.36
            steps = 14
            for k in range(steps):
                t0 = a0 + (a1 - a0) * (k / steps)
                t1 = a0 + (a1 - a0) * ((k + 1) / steps)
                tm = (t0 + t1) * 0.5
                seg_w = col_r_out * (t1 - t0) * 1.06
                add_box(bm, (col_r_out * math.cos(tm), col_r_out * math.sin(tm), 0.562), (0.008, seg_w, 0.112), 0, bevel=0.002, segs=1, rot=(0.0, 0.0, tm))
        # Continuous top rolled lip ring of protective shroud
        lip_pts = [(col_r_out * math.cos(2 * math.pi * k / 32), col_r_out * math.sin(2 * math.pi * k / 32), 0.618) for k in range(33)]
        add_tube(bm, lip_pts, 0.007, 0, segs=8, cap=False)

        # Brass top pressure valve + threaded outlet + iron spoked handwheel
        add_cyl(bm, (0.0, 0.0, 0.542), (0.0, 0.0, 0.592), 0.017, 0.016, 1, segs=12)
        add_cyl(bm, (0.0, 0.0, 0.576), (0.052, 0.0, 0.576), 0.011, 0.011, 1, segs=10)
        add_cyl(bm, (0.0, 0.0, 0.590), (0.0, 0.0, 0.612), 0.007, 0.007, 1, segs=8)
        w_pts = [(0.038 * math.cos(2 * math.pi * k / 16), 0.038 * math.sin(2 * math.pi * k / 16), 0.614) for k in range(17)]
        add_tube(bm, w_pts, 0.006, 2, segs=6, cap=False)
        for sa in (0, 120, 240):
            rad_a = math.radians(sa)
            add_cyl(bm, (0.0, 0.0, 0.614), (0.038 * math.cos(rad_a), 0.038 * math.sin(rad_a), 0.614), 0.0045, 0.0045, 2, segs=6)

        return finalize_prop(bm, "SM_Prop_GasCylinder_90s", slots, uv_scale=2.2, sharp_deg=44.0)

    # ------------------------------------------------------------------
    # PROP 11: SM_Prop_RedEmbroideredShoes (HORROR FOCAL HERO: Pair of 红绣花鞋!)
    # ------------------------------------------------------------------
    def build_prop_red_embroidered_shoes():
        slots = ["MI_Prop_RedShoeSatin", "MI_Prop_ShoeClothSole", "MI_Prop_ShoeInnerDark"]
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.verify()

        def sculpt_single_cloth_shoe(offset_xy, yaw_rad, mirror_x=1.0):
            """
            Sculpt an authentic Chinese almond-toe embroidered cloth shoe (24.5cm long x 8.4cm wide x 7.4cm tall):
              - Layered white cloth sole (千层底, 1.4cm thick, curved subtly upward at toe tip!)
              - Crimson silk embroidered vamp with open scooped oval collar & upturned pointed almond toe
              - Recessed dark lined interior cavity + delicate fabric collar trim piping!
            """
            m_shoe = Matrix.Translation((offset_xy[0], offset_xy[1], 0.0)) @ Matrix.Rotation(yaw_rad, 4, "Z")

            def footprint_pt(theta, z_frac=0.0):
                """Parametric authentic Chinese cloth-shoe silhouette (theta in [0, 2pi], +Y = toe, -Y = heel)."""
                c = math.cos(theta)
                s = math.sin(theta)
                # Length: heel at y=-0.115, toe at y=+0.132 (total ~24.7cm)
                if s >= 0.0:
                    y = 0.132 * (s ** 0.92)
                    # Almond taper toward toe tip
                    half_w = 0.043 * (1.0 - 0.58 * (s ** 1.65))
                else:
                    y = -0.114 * ((-s) ** 0.96)
                    # Narrow arch waist transitioning to rounded heel
                    half_w = 0.034 - 0.006 * math.sin(min(1.0, -s * 1.4) * math.pi)
                # Slight organic left/right foot asymmetry
                asym = 0.004 * math.sin(s * math.pi) * mirror_x
                x = (c * half_w + asym) * (1.0 - 0.10 * z_frac)
                # Subtle upturned Chinese cloth-shoe toe rocker!
                toe_lift = 0.011 * (max(0.0, s) ** 2.6)
                return (x, y, toe_lift)

            N_ang = 32
            # 1. Layered Cloth Sole (Z = 0.000 .. 0.015m)
            sole_rings = []
            for z_off, rad_sc in [(0.000, 0.96), (0.005, 1.02), (0.013, 1.01), (0.015, 0.98)]:
                ring = []
                for k in range(N_ang):
                    th = 2.0 * math.pi * k / N_ang
                    px, py, tl = footprint_pt(th, 0.0)
                    v = bm.verts.new(m_shoe @ Vector((px * rad_sc, py * rad_sc, z_off + tl)))
                    ring.append(v)
                sole_rings.append(ring)

            for ri in range(len(sole_rings) - 1):
                for k in range(N_ang):
                    kn = (k + 1) % N_ang
                    f = bm.faces.new((sole_rings[ri][k], sole_rings[ri][kn], sole_rings[ri + 1][kn], sole_rings[ri + 1][k]))
                    f.material_index = 1
                    u0, u1 = k / N_ang, (k + 1) / N_ang
                    v0, v1 = ri / 3.0, (ri + 1) / 3.0
                    for lp, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                        lp[uv_layer].uv = uv
            # Cap sole bottom & inner insole floor
            f_bot = bm.faces.new(list(reversed(sole_rings[0])))
            f_bot.material_index = 1
            f_in = bm.faces.new(sole_rings[-1])
            f_in.material_index = 2

            # 2. Crimson Embroidered Satin Vamp (outer shell + closed toe dome + scooped collar opening!)
            vamp_rings = []
            # Collar height varies around perimeter: tall at heel (6.8cm), low scooped sides (4.4cm), domed closed toe!
            n_z = 6
            for iz in range(n_z):
                zf = iz / (n_z - 1)  # 0 at sole junction -> 1 at collar rim
                ring = []
                for k in range(N_ang):
                    th = 2.0 * math.pi * k / N_ang
                    s = math.sin(th)
                    px, py, tl = footprint_pt(th, zf)
                    # Height profile of traditional embroidered cloth shoe
                    if s > 0.15:
                        # Toe dome rises and arches cleanly over forefoot, closing at zf=1!
                        max_h = 0.050 - 0.022 * max(0.0, s - 0.25)
                        z = 0.014 + tl + max_h * math.sin(zf * math.pi * 0.5)
                        # Pull top ring inward over toe box
                        inward = 1.0 - (0.36 + 0.56 * max(0.0, s)) * (zf ** 1.7)
                    else:
                        # Heel cup and dipped arch collar
                        heel_h = 0.064 if s < -0.55 else (0.046 + 0.018 * (-s / 0.55))
                        z = 0.014 + tl + heel_h * zf
                        inward = 1.0 - 0.14 * (zf ** 1.5)
                    v = bm.verts.new(m_shoe @ Vector((px * inward, py * (1.0 - 0.12 * (zf ** 2) * max(0.0, s)), z)))
                    ring.append(v)
                vamp_rings.append(ring)

            for ri in range(len(vamp_rings) - 1):
                for k in range(N_ang):
                    kn = (k + 1) % N_ang
                    f = bm.faces.new((vamp_rings[ri][k], vamp_rings[ri][kn], vamp_rings[ri + 1][kn], vamp_rings[ri + 1][k]))
                    f.material_index = 0
                    u0, u1 = (k / N_ang) * 2.0, ((k + 1) / N_ang) * 2.0
                    v0, v1 = (ri / (n_z - 1)) * 0.85, ((ri + 1) / (n_z - 1)) * 0.85
                    for lp, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                        lp[uv_layer].uv = uv

            # Close front toe-vamp roof cleanly from collar front edge (s > 0.18) down to recessed opening
            top_ring = vamp_rings[-1]
            # Inner lining rim slightly inset & descending down to insole (creates real hollow dark shoe opening!)
            inner_rim = []
            inner_bot = []
            for k in range(N_ang):
                th = 2.0 * math.pi * k / N_ang
                s = math.sin(th)
                co_top = m_shoe.inverted() @ top_ring[k].co
                # Inset collar rim 5mm for satin lip thickness
                v_r = bm.verts.new(m_shoe @ Vector((co_top.x * 0.86, co_top.y * 0.90, co_top.z - 0.002)))
                v_b = bm.verts.new(m_shoe @ Vector((co_top.x * 0.78, co_top.y * 0.84, 0.017 + 0.006 * max(0.0, s))))
                inner_rim.append(v_r)
                inner_bot.append(v_b)

            for k in range(N_ang):
                kn = (k + 1) % N_ang
                f_lip = bm.faces.new((top_ring[k], top_ring[kn], inner_rim[kn], inner_rim[k]))
                f_lip.material_index = 0
                f_wall = bm.faces.new((inner_rim[k], inner_rim[kn], inner_bot[kn], inner_bot[k]))
                f_wall.material_index = 2
            # Cap dark insole floor inside shoe cavity
            f_cav = bm.faces.new(inner_bot)
            f_cav.material_index = 2

            # Delicate embroidered vamp front-toe bridge / piping cord around shoe opening
            pipe_pts = [top_ring[k].co for k in range(N_ang)] + [top_ring[0].co]
            add_tube(bm, pipe_pts, 0.0028, 0, segs=6, cap=False)

        # Left shoe straight, right shoe subtly offset forward 5.5cm & rotated 17 deg askew (eerie!)
        sculpt_single_cloth_shoe((-0.072, -0.025), math.radians(-5.0), mirror_x=1.0)
        sculpt_single_cloth_shoe((0.078, 0.032), math.radians(17.0), mirror_x=-1.0)

        return finalize_prop(bm, "SM_Prop_RedEmbroideredShoes", slots, uv_scale=4.0, sharp_deg=55.0)

    # ------------------------------------------------------------------
    # PROP 12: SM_Prop_ScatteredNotices (3 curled damp yellowed notice paper sheets on wet floor!)
    # ------------------------------------------------------------------
    def build_prop_scattered_notices():
        slots = ["MI_Prop_YellowedPaper"]
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.verify()

        def add_curled_sheet(cx, cy, w, h, yaw_rad, seed=1):
            m_s = Matrix.Translation((cx, cy, 0.0)) @ Matrix.Rotation(yaw_rad, 4, "Z")
            nu, nv = 10, 12
            grid = []
            for iv in range(nv + 1):
                v = iv / nv
                row = []
                for iu in range(nu + 1):
                    u = iu / nu
                    lx = (u - 0.5) * w
                    ly = (v - 0.5) * h
                    # Subtle damp floor ripple + gently curled upturned corners (min Z >= 0.001m!)
                    ripple = 0.0018 * math.sin(u * 9.0 + seed) * math.cos(v * 7.0 - seed)
                    corner_curl = 0.011 * ((u * v) ** 3.2) + 0.008 * (((1.0 - u) * (1.0 - v)) ** 3.5)
                    lz = 0.0015 + abs(ripple) + corner_curl
                    row.append((bm.verts.new(m_s @ Vector((lx, ly, lz))), u, v))
                grid.append(row)
            new_f = []
            for iv in range(nv):
                for iu in range(nu):
                    v00, u00, w00 = grid[iv][iu]
                    v10, u10, w10 = grid[iv][iu + 1]
                    v11, u11, w11 = grid[iv + 1][iu + 1]
                    v01, u01, w01 = grid[iv + 1][iu]
                    f = bm.faces.new((v00, v10, v11, v01))
                    f.material_index = 0
                    for lp, uv in zip(f.loops, [(u00, w00), (u10, w10), (u11, w11), (u01, w01)]):
                        lp[uv_layer].uv = uv
                    new_f.append(f)
            bmesh.ops.solidify(bm, geom=new_f, thickness=0.0008)

        # 3 organically scattered yellowed A4/B5 sheets
        add_curled_sheet(-0.14, -0.05, 0.21, 0.29, math.radians(18.0), seed=1)
        add_curled_sheet(0.15, 0.08, 0.20, 0.28, math.radians(-34.0), seed=4)
        add_curled_sheet(0.02, -0.18, 0.19, 0.26, math.radians(74.0), seed=9)

        return finalize_prop(bm, "SM_Prop_ScatteredNotices", slots, uv_scale=1.0, sharp_deg=60.0)

    # ------------------------------------------------------------------
    # PROP 13: SM_Prop_IronMailbox_90s (1999 wall-mounted green iron unit mailbox + utility slip!)
    # ------------------------------------------------------------------
    def build_prop_iron_mailbox():
        slots = ["MI_Metal_GreenPaintedRust", "MI_Metal_RustedIron", "MI_Prop_YellowedPaper"]
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.verify()
        # Compact wall-mounted sheet-iron box (38cm W x 14cm D x 46cm H), back flush at Y=0, front at Y=-0.14!
        add_box(bm, (0.0, -0.070, 0.230), (0.38, 0.140, 0.44), 0, bevel=0.005, segs=2)
        # Slanted sheet-metal rain hood on top
        add_box(bm, (0.0, -0.078, 0.455), (0.405, 0.175, 0.016), 0, bevel=0.003, segs=1, rot=(math.radians(11.0), 0.0, 0.0))
        # Mail slot bezel & dark recessed slot + hinged front door outline
        add_box(bm, (0.0, -0.144, 0.365), (0.24, 0.012, 0.036), 1, bevel=0.003, segs=1)
        add_box(bm, (0.0, -0.142, 0.175), (0.33, 0.008, 0.27), 0, bevel=0.003, segs=1)
        # Padlock hasp on right edge
        add_box(bm, (0.145, -0.150, 0.175), (0.026, 0.018, 0.044), 1, bevel=0.002, segs=1)
        # Yellowed overdue utility slip peeking half-way out of mail slot!
        slip_m = Matrix.Translation((-0.02, -0.165, 0.358)) @ Euler((math.radians(26.0), 0.0, math.radians(-8.0)), "XYZ").to_matrix().to_4x4()
        ret_s = bmesh.ops.create_cube(bm, size=1.0, matrix=slip_m @ Matrix.Diagonal((0.12, 0.085, 0.002, 1.0)))
        vset_s = set(ret_s["verts"])
        for f in bm.faces:
            if all(v in vset_s for v in f.verts):
                f.material_index = 2
                for lp in f.loops:
                    lp_l = slip_m.inverted() @ lp.vert.co
                    lp[uv_layer].uv = (lp_l.x / 0.12 + 0.5, lp_l.y / 0.085 + 0.5)

        return finalize_prop(bm, "SM_Prop_IronMailbox_90s", slots, uv_scale=2.2, sharp_deg=42.0, ground_z=True, wall_back_y=True)

    # ------------------------------------------------------------------
    # Step D: Build all 13 props & Export UE5 FBX files
    # ------------------------------------------------------------------
    builders = [
        ("SM_Prop_RustedBicycle_28",     build_prop_bicycle,            True,  True),
        ("SM_Prop_LeakBucket_Water",     build_prop_leak_bucket,        True,  True),
        ("SM_Prop_CardboardBoxStack",    build_prop_cardboard_stack,    True,  True),
        ("SM_Prop_CoalCrate_90s",        build_prop_coal_crate,         True,  True),
        ("SM_Prop_WoodenStool_90s",      build_prop_wooden_stool,       True,  True),
        ("SM_Prop_EnamelWashbasin",      build_prop_enamel_washbasin,   True,  True),
        ("SM_Prop_VintageThermos",       build_prop_vintage_thermos,    True,  True),
        ("SM_Prop_BroomAndMop",          build_prop_broom_and_mop,      True,  True),
        ("SM_Prop_VintageSuitcase",      build_prop_vintage_suitcase,   True,  True),
        ("SM_Prop_GasCylinder_90s",      build_prop_gas_cylinder,       True,  True),
        ("SM_Prop_RedEmbroideredShoes",  build_prop_red_embroidered_shoes, False, True),
        ("SM_Prop_ScatteredNotices",     build_prop_scattered_notices,  False, False),
        ("SM_Prop_IronMailbox_90s",      build_prop_iron_mailbox,       True,  True),
    ]

    prop_objs: Dict[str, Any] = {}
    manifest_props: Dict[str, Any] = {}

    for prop_id, fn, want_collision, nanite_ok in builders:
        t0 = time.time()
        obj = fn()
        prop_objs[prop_id] = obj

        # Ensure clean zero transform at origin before FBX export
        obj.location = (0.0, 0.0, 0.0)
        obj.rotation_euler = (0.0, 0.0, 0.0)
        obj.scale = (1.0, 1.0, 1.0)

        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj

        fbx_path = PROPS_DIR / f"{prop_id}.fbx"
        # EXACT SAME FBX EXPORT CONVENTION as build_pt_corridor_kit.py!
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

        mesh = obj.data
        mesh.calc_loop_triangles()
        tris = len(mesh.loop_triangles)
        verts = len(mesh.vertices)
        xs = [v.co.x for v in mesh.vertices]
        ys = [v.co.y for v in mesh.vertices]
        zs = [v.co.z for v in mesh.vertices]
        # Note UE5 cm dimensions (Blender Y negated -> bounds min/max Y swapped, extents identical)
        dims_cm = {
            "x": round((max(xs) - min(xs)) * 100.0, 2),
            "y": round((max(ys) - min(ys)) * 100.0, 2),
            "z": round((max(zs) - min(zs)) * 100.0, 2),
        }
        bounds_min_cm = [round(min(xs) * 100.0, 2), round(-max(ys) * 100.0, 2), round(min(zs) * 100.0, 2)]
        bounds_max_cm = [round(max(xs) * 100.0, 2), round(-min(ys) * 100.0, 2), round(max(zs) * 100.0, 2)]

        slot_names = [m.name.split(".")[0] for m in mesh.materials if m is not None]
        slot_map: Dict[str, Any] = {}
        for sname in slot_names:
            if sname in prop_mat_catalog:
                slot_map[sname] = {
                    "type": "prop_pbr",
                    "material_id": sname,
                    "maps": prop_mat_catalog[sname]["maps"],
                    "normal_format": "directx",
                    "roughness_mult": prop_mat_catalog[sname]["roughness_mult"],
                    "metallic_scalar": prop_mat_catalog[sname]["metallic_scalar"],
                    "normal_strength": prop_mat_catalog[sname]["normal_strength"],
                }
            elif sname in ARCH_MI_SLOTS:
                slot_map[sname] = {
                    "type": "arch_mi_ref",
                    "existing_mi": sname,
                    "ue5_asset_path": f"/Game/Materials/Instances/{sname}",
                }
            else:
                slot_map[sname] = {
                    "type": "arch_mi_ref",
                    "existing_mi": "MI_Metal_RustedIron",
                    "ue5_asset_path": "/Game/Materials/Instances/MI_Metal_RustedIron",
                }

        file_bytes = fbx_path.stat().st_size if fbx_path.is_file() else 0
        manifest_props[prop_id] = {
            "fbx_file": f"RawAssets/Props/{fbx_path.name}",
            "file_size_bytes": file_bytes,
            "triangles": tris,
            "vertices": verts,
            "dimensions_cm": dims_cm,
            "bounds_min_cm": bounds_min_cm,
            "bounds_max_cm": bounds_max_cm,
            "collision": want_collision,
            "nanite_recommended": nanite_ok,
            "material_slots": slot_names,
            "material_slot_map": slot_map,
        }
        print(f"[EXPORT] {fbx_path.name}: {tris:,} tris, {dims_cm} cm, {file_bytes/1024:.1f} KB, slots={slot_names} ({time.time()-t0:.2f}s)")

    # Read exact stool height dynamically so the thermos sits with 0.0mm precision!
    stool_top_z = manifest_props["SM_Prop_WoodenStool_90s"]["bounds_max_cm"][2]

    # ------------------------------------------------------------------
    # Step E: Grounded Corridor Prop Instances & Chinese Decal Placements (UE5 cm!)
    # ------------------------------------------------------------------
    # Corridor clear space:
    #   Main: X in [0, 1600], Y in [-120 (North), +120 (South)], Z = 0 floor (center clear lane >= 130cm!)
    #   Wing: X in [1320 (West), 1560 (East)], Y in [144, 784], Z = 0 floor (center clear lane >= 180cm!)
    # Rotation convention: rot = [pitch, yaw, roll] in degrees -> unreal.Rotator(roll=rot[2], pitch=rot[0], yaw=rot[1])
    prop_instances = [
        # --- HERO MIDGROUND LEFT (Bay 3 North Wall under warm amber pool!) ---
        {
            "id": "Prop_Bicycle_Bay3N",
            "prop_id": "SM_Prop_RustedBicycle_28",
            "loc": [832.0, -90.0, 0.0],
            "rot": [0.0, 2.0, 0.0],
            "scale": [1.0, 1.0, 1.0],
            "cast_shadow": True,
            "collision": True,
            "zone": "Main_Bay3_North",
            "note": "Hero rusted 28-inch bicycle leaning against North wall under Bay 3 warm light; clears center lane (Y <= -72)",
        },
        {
            "id": "Prop_LeakBucket_Bay3N",
            "prop_id": "SM_Prop_LeakBucket_Water",
            "loc": [644.0, -93.0, 0.0],
            "rot": [0.0, 26.0, 0.0],
            "scale": [1.0, 1.0, 1.0],
            "cast_shadow": True,
            "collision": True,
            "zone": "Main_Bay3_North",
            "note": "Galvanized leak bucket with glossy rippled dark water placed directly under Decal_PipeDripN_03",
        },
        # --- HORROR FOCAL HERO (Foreground Left outside Door 101, visible in Shot 1!) ---
        {
            "id": "Prop_RedShoes_Door101",
            "prop_id": "SM_Prop_RedEmbroideredShoes",
            "loc": [588.0, -82.0, 0.0],
            "rot": [0.0, 28.0, 0.0],
            "scale": [1.0, 1.0, 1.0],
            "cast_shadow": True,
            "collision": False,
            "zone": "Main_Bay2_Door101",
            "note": "Chinese folk-horror focal detail: weathered crimson embroidered cloth shoes subtly placed on wet terrazzo outside Door 101",
        },
        # --- FOREGROUND RIGHT (Bay 2 South Wall, clear of Cam_02 at X=555!) ---
        {
            "id": "Prop_CardboardStack_Bay2S",
            "prop_id": "SM_Prop_CardboardBoxStack",
            "loc": [618.0, 91.0, 0.0],
            "rot": [0.0, 175.0, 0.0],
            "scale": [1.0, 1.0, 1.0],
            "cast_shadow": True,
            "collision": True,
            "zone": "Main_Bay2_South",
            "note": "Battered 1999 cardboard moving cartons tucked against South wall baseboard",
        },
        {
            "id": "Prop_CoalCrate_Bay2S",
            "prop_id": "SM_Prop_CoalCrate_90s",
            "loc": [692.0, 92.0, 0.0],
            "rot": [0.0, 182.0, 0.0],
            "scale": [0.92, 0.92, 0.92],
            "cast_shadow": True,
            "collision": True,
            "zone": "Main_Bay2_South",
            "note": "Slatted wooden coal crate filled with 12-hole honeycomb coal briquettes & iron tongs",
        },
        # --- MIDGROUND RIGHT BESIDE DOOR 102 (Stool + Thermos on top + Peony Washbasin!) ---
        {
            "id": "Prop_WoodenStool_Bay4S",
            "prop_id": "SM_Prop_WoodenStool_90s",
            "loc": [922.0, 96.0, 0.0],
            "rot": [0.0, 168.0, 0.0],
            "scale": [1.0, 1.0, 1.0],
            "cast_shadow": True,
            "collision": True,
            "zone": "Main_Bay4_South",
            "note": "Worn wooden Chinese stool beside Door 102",
        },
        {
            "id": "Prop_VintageThermos_Bay4S",
            "prop_id": "SM_Prop_VintageThermos",
            "loc": [924.0, 96.0, stool_top_z],
            "rot": [0.0, 215.0, 0.0],
            "scale": [1.0, 1.0, 1.0],
            "cast_shadow": True,
            "collision": False,
            "zone": "Main_Bay4_South",
            "note": f"Vintage crimson peony thermos resting flush on top of Prop_WoodenStool_Bay4S (Z={stool_top_z}cm)",
        },
        {
            "id": "Prop_EnamelWashbasin_Bay4S",
            "prop_id": "SM_Prop_EnamelWashbasin",
            "loc": [968.0, 93.0, 0.0],
            "rot": [0.0, 145.0, 0.0],
            "scale": [1.0, 1.0, 1.0],
            "cast_shadow": True,
            "collision": True,
            "zone": "Main_Bay4_South",
            "note": "Chipped white/cobalt peony enamel washbasin resting beside wooden stool",
        },
        # --- FAR MIDGROUND RIGHT (Vintage Suitcase + Rusted 1999 LPG Gas Cylinder near L-Corner!) ---
        {
            "id": "Prop_VintageSuitcase_Bay4S",
            "prop_id": "SM_Prop_VintageSuitcase",
            "loc": [1132.0, 99.0, 0.0],
            "rot": [0.0, 177.0, 0.0],
            "scale": [1.0, 1.0, 1.0],
            "cast_shadow": True,
            "collision": True,
            "zone": "Main_Bay4_South",
            "note": "Dusty vintage brown fiberboard suitcase tucked flush near South wall",
        },
        {
            "id": "Prop_GasCylinder_Bay4S",
            "prop_id": "SM_Prop_GasCylinder_90s",
            "loc": [1214.0, 94.0, 0.0],
            "rot": [0.0, 152.0, 0.0],
            "scale": [1.0, 1.0, 1.0],
            "cast_shadow": True,
            "collision": True,
            "zone": "Main_Bay4_South",
            "note": "Rusted 1999 domestic blue-grey LPG gas cylinder tucked near inner corner pillar",
        },
        # --- FAR END NEAR RADIATOR & BARRED WINDOW ---
        {
            "id": "Prop_BroomAndMop_WindowNE",
            "prop_id": "SM_Prop_BroomAndMop",
            "loc": [1525.0, -90.0, 0.0],
            "rot": [0.0, 12.0, 0.0],
            "scale": [1.0, 1.0, 1.0],
            "cast_shadow": True,
            "collision": True,
            "zone": "Main_Bay5_WindowCorner",
            "note": "Sorghum twig broom & damp cotton string mop leaning cleanly in North-East corner beside barred window & radiator (clears pillar X=1560 & wall Y=-120)",
        },
        # --- BAY 1 NEAR METER BOX & SEALED UNIT GATE (Visible in Shot 2 & Shot 4!) ---
        {
            "id": "Prop_WoodenStool_Bay1N",
            "prop_id": "SM_Prop_WoodenStool_90s",
            "loc": [248.0, -95.0, 0.0],
            "rot": [0.0, -16.0, 0.0],
            "scale": [1.0, 1.0, 1.0],
            "cast_shadow": True,
            "collision": True,
            "zone": "Main_Bay1_Meter",
            "note": "Worn step-stool tucked beside meter alcove (visible in Shot 2)",
        },
        {
            "id": "Prop_VintageThermos_Bay1N",
            "prop_id": "SM_Prop_VintageThermos",
            "loc": [278.0, -99.0, 0.0],
            "rot": [0.0, 22.0, 0.0],
            "scale": [1.0, 1.0, 1.0],
            "cast_shadow": True,
            "collision": False,
            "zone": "Main_Bay1_Meter",
            "note": "Abandoned vintage thermos flask on floor next to meter-reader stool (Shot 2)",
        },
        {
            "id": "Prop_IronMailbox_Bay1S",
            "prop_id": "SM_Prop_IronMailbox_90s",
            "loc": [112.0, 119.5, 132.0],
            "rot": [0.0, 180.0, 0.0],
            "scale": [1.0, 1.0, 1.0],
            "cast_shadow": True,
            "collision": False,
            "zone": "Main_Bay1_Gate",
            "note": "Wall-mounted 1999 green iron unit mailbox with protruding yellowed slip on South wall beside sealed gate (Shot 4)",
        },
        {
            "id": "Prop_CoalCrate_Bay1S",
            "prop_id": "SM_Prop_CoalCrate_90s",
            "loc": [132.0, 94.0, 0.0],
            "rot": [0.0, 178.0, 0.0],
            "scale": [0.82, 0.82, 0.82],
            "cast_shadow": True,
            "collision": True,
            "zone": "Main_Bay1_Gate",
            "note": "Secondary coal crate tucked along Bay 1 South wall beside sealed gate (Shot 4)",
        },
        # --- RIGHT-TURN L-WING (Visible in Shot 3!) ---
        {
            "id": "Prop_CardboardStack_WingE",
            "prop_id": "SM_Prop_CardboardBoxStack",
            "loc": [1528.0, 236.0, 0.0],
            "rot": [0.0, 94.0, 0.0],
            "scale": [0.92, 0.92, 0.92],
            "cast_shadow": True,
            "collision": True,
            "zone": "Wing_East1",
            "note": "Damp moving boxes tucked against Wing East wall (visible in Shot 3)",
        },
        {
            "id": "Prop_LeakBucket_WingE",
            "prop_id": "SM_Prop_LeakBucket_Water",
            "loc": [1530.0, 355.0, 0.0],
            "rot": [0.0, 112.0, 0.0],
            "scale": [1.0, 1.0, 1.0],
            "cast_shadow": True,
            "collision": True,
            "zone": "Wing_East1",
            "note": "Second leak-catching bucket with glossy water in dark L-wing (visible in Shot 3)",
        },
        # --- SCATTERED YELLOWED NOTICE PAPER SHEETS (Flat walkable floor detail, collision=False!) ---
        {
            "id": "Prop_ScatteredNotices_Mid",
            "prop_id": "SM_Prop_ScatteredNotices",
            "loc": [686.0, -34.0, 0.15],
            "rot": [0.0, 18.0, 0.0],
            "scale": [1.0, 1.0, 1.0],
            "cast_shadow": False,
            "collision": False,
            "zone": "Main_Bay3_Floor",
            "note": "Fallen curled yellowed 1999 meter-reading notice sheets on wet terrazzo (Shot 1)",
        },
        {
            "id": "Prop_ScatteredNotices_Door103",
            "prop_id": "SM_Prop_ScatteredNotices",
            "loc": [1095.0, -56.0, 0.15],
            "rot": [0.0, -44.0, 0.0],
            "scale": [0.92, 0.92, 1.0],
            "cast_shadow": False,
            "collision": False,
            "zone": "Main_Bay4_Door103",
            "note": "Scattered notice sheets drifted outside ominous ajar Door 103 (Shot 1)",
        },
        {
            "id": "Prop_ScatteredNotices_Corner",
            "prop_id": "SM_Prop_ScatteredNotices",
            "loc": [1468.0, 168.0, 0.15],
            "rot": [0.0, 126.0, 0.0],
            "scale": [1.0, 1.0, 1.0],
            "cast_shadow": False,
            "collision": False,
            "zone": "Wing_Corner",
            "note": "Fallen notice sheets near L-corner wet terrazzo (Shot 3)",
        },
    ]

    # 11 Chinese Folk-Horror Decal Placements referencing the 8 RGBA PNGs in RawAssets/Decals_CN/
    # Note:
    #   - rot = [pitch, yaw, roll] using UE5 DecalActor projection convention (projects along local -X):
    #       North wall (Y=-120, normal +Y): rot = [0, 90, 0]
    #       South wall (Y=+120, normal -Y): rot = [0, -90, 0]
    #       Wing West wall (X=1320, normal +X): rot = [0, 0, 0]
    #       Wing East wall (X=1560, normal -X): rot = [0, 180, 0]
    #       Floor (Z=0, normal +Z): rot = [-90, yaw, 0]
    #   - size = [depth_half_cm, width_half_cm, height_half_cm] for UE5 DecalComponent.decal_size!
    #   - dimensions_cm = [full_width_cm, full_height_cm] & wall_normal = [nx, ny, nz] provided so
    #     is_subsurface_paper=True items (notices/couplets/Fu) can be mounted cleanly on masked
    #     MSM_Subsurface paper planes flush with the wall (offset +0.4cm along wall_normal) with zero text mirroring!
    chinese_decal_placements = [
        {
            "id": "CN_DoorPlate_101",
            "decal_id": "Decal_CN_DoorPlate_101",
            "png_path": decal_catalog["Decal_CN_DoorPlate_101"]["png_path"],
            "loc": [393.0, -119.3, 182.0],
            "rot": [0.0, 90.0, 0.0],
            "size": [6.0, 9.0, 5.6],
            "dimensions_cm": [18.0, 11.2],
            "wall_normal": [0.0, 1.0, 0.0],
            "is_subsurface_paper": False,
            "roughness": 0.28,
            "metallic": 0.15,
            "opacity": 0.96,
            "note": "Enamel door plaque 101 mounted cleanly beside Door 101 architrave (visible in Shot 2 & Shot 1)",
        },
        {
            "id": "CN_Couplet_Door101_Left",
            "decal_id": "Decal_CN_Couplet_Door101",
            "png_path": decal_catalog["Decal_CN_Couplet_Door101"]["png_path"],
            "loc": [415.0, -119.3, 170.0],
            "rot": [0.0, 90.0, 0.0],
            "size": [4.0, 6.8, 37.5],
            "dimensions_cm": [13.6, 75.0],
            "wall_normal": [0.0, 1.0, 0.0],
            "is_subsurface_paper": True,
            "roughness": 0.86,
            "metallic": 0.0,
            "opacity": 0.94,
            "note": "Faded peeling vertical crimson couplet flanking Door 101 above dado rail (Z=132.5..207.5, Shot 2)",
        },
        {
            "id": "CN_Fu_Door101_Right",
            "decal_id": "Decal_CN_Fu_UpsideDown",
            "png_path": decal_catalog["Decal_CN_Fu_UpsideDown"]["png_path"],
            "loc": [552.0, -119.3, 180.0],
            "rot": [0.0, 90.0, 0.0],
            "size": [4.0, 13.5, 13.5],
            "dimensions_cm": [27.0, 27.0],
            "wall_normal": [0.0, 1.0, 0.0],
            "is_subsurface_paper": True,
            "roughness": 0.86,
            "metallic": 0.0,
            "opacity": 0.92,
            "note": "Faded upside-down Fu diamond pasted beside Door 101 above doorbell/switch (Shot 1)",
        },
        {
            "id": "CN_Notice_1999_MeterWall",
            "decal_id": "Decal_CN_Notice_1999",
            "png_path": decal_catalog["Decal_CN_Notice_1999"]["png_path"],
            "loc": [314.0, -119.3, 162.0],
            "rot": [0.0, 90.0, 0.0],
            "size": [4.0, 19.5, 26.8],
            "dimensions_cm": [39.0, 53.6],
            "wall_normal": [0.0, 1.0, 0.0],
            "is_subsurface_paper": True,
            "roughness": 0.82,
            "metallic": 0.0,
            "opacity": 0.96,
            "note": "Hero 1999 yellowed official meter-reading & demolition notice between Meter Box and Door 101 (Shot 2 center!)",
        },
        {
            "id": "CN_DoorPlate_102",
            "decal_id": "Decal_CN_DoorPlate_102",
            "png_path": decal_catalog["Decal_CN_DoorPlate_102"]["png_path"],
            "loc": [874.0, 119.3, 178.0],
            "rot": [0.0, -90.0, 0.0],
            "size": [6.0, 9.0, 5.6],
            "dimensions_cm": [18.0, 11.2],
            "wall_normal": [0.0, -1.0, 0.0],
            "is_subsurface_paper": False,
            "roughness": 0.28,
            "metallic": 0.15,
            "opacity": 0.96,
            "note": "Enamel door plaque 102 mounted cleanly beside Door 102 on South wall (Shot 1)",
        },
        {
            "id": "CN_Fu_Door102",
            "decal_id": "Decal_CN_Fu_UpsideDown",
            "png_path": decal_catalog["Decal_CN_Fu_UpsideDown"]["png_path"],
            "loc": [874.0, 119.3, 148.0],
            "rot": [0.0, -90.0, 0.0],
            "size": [4.0, 12.5, 12.5],
            "dimensions_cm": [25.0, 25.0],
            "wall_normal": [0.0, -1.0, 0.0],
            "is_subsurface_paper": True,
            "roughness": 0.86,
            "metallic": 0.0,
            "opacity": 0.90,
            "note": "Weathered upside-down Fu diamond beside Door 102 above dado rail (Shot 1)",
        },
        {
            "id": "CN_DoorPlate_103",
            "decal_id": "Decal_CN_DoorPlate_103",
            "png_path": decal_catalog["Decal_CN_DoorPlate_103"]["png_path"],
            "loc": [1046.0, -119.3, 178.0],
            "rot": [0.0, 90.0, 0.0],
            "size": [6.0, 9.0, 5.6],
            "dimensions_cm": [18.0, 11.2],
            "wall_normal": [0.0, 1.0, 0.0],
            "is_subsurface_paper": False,
            "roughness": 0.30,
            "metallic": 0.15,
            "opacity": 0.96,
            "note": "Enamel door plaque 103 mounted beside ominous ajar Door 103 (Shot 1)",
        },
        {
            "id": "CN_DoorPlate_104",
            "decal_id": "Decal_CN_DoorPlate_104",
            "png_path": decal_catalog["Decal_CN_DoorPlate_104"]["png_path"],
            "loc": [1320.7, 378.0, 178.0],
            "rot": [0.0, 0.0, 0.0],
            "size": [6.0, 9.0, 5.6],
            "dimensions_cm": [18.0, 11.2],
            "wall_normal": [1.0, 0.0, 0.0],
            "is_subsurface_paper": False,
            "roughness": 0.32,
            "metallic": 0.15,
            "opacity": 0.96,
            "note": "Enamel door plaque 104 mounted beside ajar Door 104 in dark L-wing",
        },
        {
            "id": "CN_Notice_1999_WingE",
            "decal_id": "Decal_CN_Notice_1999",
            "png_path": decal_catalog["Decal_CN_Notice_1999"]["png_path"],
            "loc": [1559.3, 290.0, 162.0],
            "rot": [0.0, 180.0, 0.0],
            "size": [4.0, 18.5, 25.4],
            "dimensions_cm": [37.0, 50.8],
            "wall_normal": [-1.0, 0.0, 0.0],
            "is_subsurface_paper": True,
            "roughness": 0.84,
            "metallic": 0.0,
            "opacity": 0.92,
            "note": "Second weathered 1999 demolition notice on damp L-Wing East wall (visible in Shot 3)",
        },
        {
            "id": "CN_Floor_WetFootprints_101",
            "decal_id": "Decal_CN_Floor_WetFootprints",
            "png_path": decal_catalog["Decal_CN_Floor_WetFootprints"]["png_path"],
            "loc": [642.0, -48.0, 1.0],
            "rot": [-90.0, 32.0, 0.0],
            "size": [12.0, 52.0, 82.0],
            "dimensions_cm": [104.0, 164.0],
            "wall_normal": [0.0, 0.0, 1.0],
            "is_subsurface_paper": False,
            "roughness": 0.06,
            "metallic": 0.0,
            "opacity": 0.72,
            "note": "Subtle dark wet floor puddle grime + damp cloth-shoe footprint smudges leading away from Door 101 red shoes (Shot 1)",
        },
        {
            "id": "CN_Floor_WetFootprints_Corner",
            "decal_id": "Decal_CN_Floor_WetFootprints",
            "png_path": decal_catalog["Decal_CN_Floor_WetFootprints"]["png_path"],
            "loc": [1442.0, 118.0, 1.0],
            "rot": [-90.0, 84.0, 0.0],
            "size": [12.0, 48.0, 76.0],
            "dimensions_cm": [96.0, 152.0],
            "wall_normal": [0.0, 0.0, 1.0],
            "is_subsurface_paper": False,
            "roughness": 0.06,
            "metallic": 0.0,
            "opacity": 0.68,
            "note": "Wet floor grime & faint footprint trail turning into the dark L-wing (Shot 3)",
        },
    ]

    # ------------------------------------------------------------------
    # Step F: Write clutter_manifest.json
    # ------------------------------------------------------------------
    manifest = {
        "schema_version": "1.0",
        "project": "Xingfuli 404 (1999) — UE5 1F Corridor Clutter Props & Folk-Horror Chinese Decals",
        "coordinate_convention": {
            "units": "UE5 centimeters (cm), Z-up, left-handed",
            "blender_export": "Z-up, axis_forward=-Y, global_scale=1.0, apply_unit_scale=True, FBX_SCALE_ALL (matches build_pt_corridor_kit.py 100%)",
            "rot_order": "pitch_yaw_roll_deg ([pitch, yaw, roll] -> unreal.Rotator(roll=rot[2], pitch=rot[0], yaw=rot[1]))",
            "normal_format": "directx (all prop normal maps are DirectX -Y green; flip_green_channel=False, TC_Normalmap; sRGB=False & TC_MASKS for roughness/metallic)",
            "min_clear_walking_lane_cm": 130.0,
            "ground_plane_z_cm": 0.0,
        },
        "summary": {
            "prop_mesh_count": len(manifest_props),
            "prop_instance_count": len(prop_instances),
            "prop_material_count": len(prop_mat_catalog),
            "chinese_decal_png_count": len(decal_catalog),
            "chinese_decal_placement_count": len(chinese_decal_placements),
            "total_prop_triangles": sum(p["triangles"] for p in manifest_props.values()),
        },
        "architectural_mi_refs": sorted(ARCH_MI_SLOTS),
        "prop_materials": {
            mat_id: {
                "id": mat_id,
                "ue5_content_dir": f"/Game/Textures/Props/{mat_id}",
                "ue5_material_instance": mat_id,
                "normal_format": "directx",
                "maps": spec["maps"],
                "roughness_mult": spec["roughness_mult"],
                "metallic_scalar": spec["metallic_scalar"],
                "normal_strength": spec["normal_strength"],
                "role": spec["role"],
            }
            for mat_id, spec in prop_mat_catalog.items()
        },
        "props": manifest_props,
        "prop_instances": prop_instances,
        "chinese_decals": decal_catalog,
        "chinese_decal_placements": chinese_decal_placements,
    }

    with MANIFEST_OUT_PATH.open("w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print(
        f"[MANIFEST] Wrote {MANIFEST_OUT_PATH} "
        f"({manifest['summary']['prop_mesh_count']} props, "
        f"{manifest['summary']['prop_instance_count']} instances, "
        f"{manifest['summary']['chinese_decal_png_count']} CN decals, "
        f"{manifest['summary']['total_prop_triangles']:,} tris) in {time.time()-t_start:.1f}s"
    )

    # ------------------------------------------------------------------
    # Optional Cycles Turntable/Lineup QA Preview (written to scratch path if requested)
    # ------------------------------------------------------------------
    if render_preview_path:
        _render_prop_lineup_preview(prop_objs, render_preview_path)


def _render_prop_lineup_preview(prop_objs: Dict[str, Any], out_png: str) -> None:
    """Arrange all 13 props in a clean 2-row studio lineup and render a quick Cycles QA contact sheet."""
    import bpy  # type: ignore
    import bmesh  # type: ignore
    from mathutils import Vector  # type: ignore

    # Lay out props in 2 rows (back row tall props, front row small/medium hero props!)
    positions = {
        "SM_Prop_RustedBicycle_28":    (-1.55,  0.65, 0.0, 0.0),
        "SM_Prop_BroomAndMop":         (-0.20,  0.75, 0.0, 0.0),
        "SM_Prop_GasCylinder_90s":     ( 0.35,  0.65, 0.0, 0.0),
        "SM_Prop_VintageSuitcase":     ( 0.95,  0.65, 0.0, 0.0),
        "SM_Prop_IronMailbox_90s":     ( 1.55,  0.70, 0.25, 0.0),
        "SM_Prop_CardboardBoxStack":   (-1.60, -0.45, 0.0, 0.15),
        "SM_Prop_CoalCrate_90s":       (-0.85, -0.45, 0.0, -0.10),
        "SM_Prop_LeakBucket_Water":    (-0.20, -0.45, 0.0, 0.25),
        "SM_Prop_WoodenStool_90s":     ( 0.30, -0.45, 0.0, -0.20),
        "SM_Prop_VintageThermos":      ( 0.30, -0.45, 0.42, 0.35),
        "SM_Prop_EnamelWashbasin":     ( 0.80, -0.48, 0.0, 0.0),
        "SM_Prop_RedEmbroideredShoes": ( 1.30, -0.52, 0.0, -0.25),
        "SM_Prop_ScatteredNotices":    ( 1.75, -0.48, 0.01, 0.10),
    }
    for pid, obj in prop_objs.items():
        if pid in positions:
            x, y, z, rz = positions[pid]
            obj.location = (x, y, z)
            obj.rotation_euler = (0.0, 0.0, rz)

    # Matte dark-grey cyclorama floor
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=6.0)
    fl_m = bpy.data.meshes.new("PreviewFloor")
    bm.to_mesh(fl_m)
    bm.free()
    fmat = bpy.data.materials.new("PreviewFloorMat")
    fmat.use_nodes = True
    bsdf = fmat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.09, 0.095, 0.09, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.55
    fl_m.materials.append(fmat)
    fl_o = bpy.data.objects.new("PreviewFloor", fl_m)
    bpy.context.scene.collection.objects.link(fl_o)

    # Studio warm key + cool rim lighting
    for lname, loc, energy, col, rad in [
        ("KeyLight", (0.5, -2.6, 2.4), 260.0, (1.0, 0.90, 0.76), 0.7),
        ("FillLight", (-2.4, -1.8, 1.6), 95.0, (0.68, 0.82, 1.0), 0.9),
        ("RimLight", (0.0, 2.2, 2.0), 120.0, (0.78, 0.88, 1.0), 0.6),
    ]:
        ld = bpy.data.lights.new(lname, type="POINT")
        ld.energy = energy
        ld.color = col
        ld.shadow_soft_size = rad
        lo = bpy.data.objects.new(lname, ld)
        lo.location = loc
        bpy.context.scene.collection.objects.link(lo)

    cam_d = bpy.data.cameras.new("PreviewCam")
    cam_d.lens = 36.0
    cam_o = bpy.data.objects.new("PreviewCam", cam_d)
    cam_o.location = (0.05, -3.55, 1.55)
    cam_o.rotation_euler = (Vector((0.05, 0.05, 0.36)) - cam_o.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(cam_o)
    bpy.context.scene.camera = cam_o

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "OPTIX"
        prefs.refresh_devices()
        for d in prefs.get_devices_for_type("OPTIX"):
            d.use = (d.type != "CPU")
        scene.cycles.device = "GPU"
    except Exception:
        scene.cycles.device = "CPU"
    scene.cycles.samples = 40
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 640
    scene.render.filepath = out_png
    scene.view_settings.view_transform = "AgX"
    os.makedirs(os.path.dirname(out_png), exist_ok=True)
    bpy.ops.render.render(write_still=True)
    print(f"[PREVIEW] Rendered prop lineup QA contact sheet -> {out_png}")


# ==============================================================================
# 3. ENTRYPOINT
# ==============================================================================

def _parse_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = argv[1:]
    parser = argparse.ArgumentParser(description="Xingfuli 404 1F Props & Chinese Decal Generator")
    parser.add_argument("--textures-only", action="store_true", help="Run under system Python (Pillow+NumPy) to craft prop PBR maps & Chinese decals.")
    parser.add_argument("--glb-tex-dir", type=str, default="", help="Optional folder containing unpacked GLB textures.")
    parser.add_argument("--meta-out", type=str, default="", help="Optional JSON path to dump generated texture/decal metadata.")
    parser.add_argument("--skip-textures", action="store_true", help="Reuse cached textures & metadata if already generated.")
    parser.add_argument("--render-preview", type=str, default="", help="Optional PNG path for Cycles QA lineup preview.")
    args, _ = parser.parse_known_args(argv)
    return args


def main() -> int:
    args = _parse_args()
    if args.textures_only:
        glb_dir = Path(args.glb_tex_dir) if args.glb_tex_dir else None
        prop_mats = generate_all_prop_textures(glb_dir)
        cn_decals = generate_all_chinese_decals()
        payload = {"prop_materials": prop_mats, "chinese_decals": cn_decals}
        if args.meta_out:
            Path(args.meta_out).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"[TEX] Generated {len(prop_mats)} prop PBR material sets & {len(cn_decals)} Chinese RGBA decals.")
        return 0

    _run_blender_pipeline(render_preview_path=args.render_preview or None, skip_textures=args.skip_textures)
    return 0


if __name__ == "__main__":
    rc = main()
    # Don't call sys.exit inside Blender if zero
    if rc != 0:
        sys.exit(rc)

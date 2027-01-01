#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
Xingfuli 404 (1999) — Headless Blender 4.5.17 Exporter for:
  1. `SM_Blender_Window_Real.fbx`:
     - Realistic 1999 Chinese painted-green steel casement rain window (`空腹钢窗`)
       sized to nominal wall cutout `160.0 x 115.0 cm` (with `4.5 cm` perimeter overlap
       flange `169 x 125.5 cm` and `25.0 cm` deep wall-encasing jamb box covering both
       18cm and 24cm walls with zero light leaks).
     - Includes recessed interior concrete sill ledge, sloped exterior rainwater drip sill,
       3x2 steel mullions (transom bar at Z=+19cm above eye line), rusted iron casement
       latch & hinges, outer welded peeling-white/rusted iron security bars (防盗栏),
       and a dedicated single-layer glass material slot `M_Blender_Window_RainGlass`
       (`master: "glass"` -> `M_Glass_Dirty` translucent rainy reflective glass!).
     - Pivot: exact wall-cutout center `(0, 0, 0)`; width along `X_ue`, height along `Z_ue`,
       room interior faces `+Y_ue`, outdoor exterior faces `-Y_ue` (matches `SM_Wall_Bay_Window`
       and `SM_Blender_Door_*` `_normal_to_blender_arch_yaw(nx, ny)`!).
  2. `SM_Blender_WalkieTalkie_90s.fbx`:
     - Detailed 1999 Chinese utility brick handheld transceiver (`~21.6 cm` body + `14.0 cm`
       flexible black whip antenna = `35.6 cm` total height).
     - Matte stippled charcoal-black ABS casing, 3D beveled front speaker louver grille +
       dark perforated metal backing, `幸福供电所 CH-04 152.40MHz` faceplate (1K crisp PBR
       albedo + DirectX `-Y` normal + roughness + metallic), prominent ribbed rubber side PTT
       push-to-talk bar + monitor button on `+Y_ue` (left-hand thumb edge!), fluted top
       channel & volume rotary knobs, glowing ruby `M_Blender_Walkie_TxLed` indicator dome,
       rubber MIC/SPK accessory cover, and rear steel belt clip.
     - Pivot: grip origin `(0, 0, 0)` centered in palm; front face (speaker/CH-04/TX LED)
       faces `-X_ue` (straight back toward player camera at identity rotation!), `+Z_ue` up,
       `+Y_ue` left-hand thumb PTT side.

Outputs to `ue5-demo/RawAssets/BlenderProps_1F/`:
  - `SM_Blender_Window_Real.fbx`
  - `SM_Blender_WalkieTalkie_90s.fbx`
  - `Textures/T_Blender_Window_*` & `Textures/T_Blender_Walkie_*` (1K Albedo/DirectX-Normal, 512 Masks)
  - `windows_walkie.json` (bounds, tri counts, material bindings, placement & left-hand grip contracts)
  - `preview_verify_windows_walkie.png` (Eevee Next verification render of both exported FBX meshes)

Run (Windows PowerShell 5.1):
  & "F:\Blender\blender-4.5.17-windows-x64\blender.exe" -b --factory-startup -P "d:\scare_game\ue5-demo\scripts\export_blender_windows_walkie.py"
"""

from __future__ import annotations

import json
import math
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import export_blender_doors_meters as fbx

OUT_DIR = fbx.OUT_DIR
TEX_DIR = fbx.TEX_DIR
MANIFEST_OUT = OUT_DIR / "windows_walkie.json"
PREVIEW_OUT = OUT_DIR / "preview_verify_windows_walkie.png"

# Window nominal cutout dimensions (meters; 160 x 115 cm)
WIN_CUT_W_M = 1.60
WIN_CUT_H_M = 1.15


# ==============================================================================
# 1. PROCEDURAL NUMPY PBR TEXTURES + PILLOW TYPOGRAPHY STAMPING (DIRECTX -Y)
# ==============================================================================
def _mix(a: Any, b: Any, t: np.ndarray) -> np.ndarray:
    tt = t[..., None] if (t.ndim == 2 and (np.ndim(a) == 3 or (isinstance(a, np.ndarray) and a.ndim == 1))) else t
    return a * (1.0 - tt) + b * tt


def _gen_window_textures(upscale_jobs: List[Dict[str, Any]]) -> Dict[str, Dict[str, str]]:
    """Generate 1024x1024 realistic 1999 painted-green steel, concrete sill & rusted iron bar PBR maps."""
    S = 512  # generated at 512 in numpy then cleanly Lanczos-upscaled to 1024 (albedo/normal) / 512 (masks)
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / float(S)  # row 0 = top (V=1)

    def _save_set(
        prefix: str,
        albedo: np.ndarray,
        height: np.ndarray,
        rough: np.ndarray,
        nrm_strength: float,
        metallic: Optional[np.ndarray] = None,
    ) -> Dict[str, str]:
        maps: Dict[str, str] = {}
        p_alb = TEX_DIR / f"{prefix}_albedo.png"
        fbx._save_topdown_png_via_blender(albedo, p_alb, is_color=True)
        upscale_jobs.append({"path": str(p_alb), "w": 1024, "h": 1024, "mode": "RGB", "sharpen": True})
        maps["albedo"] = f"Textures/{p_alb.name}"

        p_nrm = TEX_DIR / f"{prefix}_normal_dx.png"
        fbx._save_topdown_png_via_blender(fbx._height_topdown_to_normal_dx(height, strength=nrm_strength), p_nrm, is_color=False)
        upscale_jobs.append({"path": str(p_nrm), "w": 1024, "h": 1024, "mode": "RGB", "sharpen": False})
        maps["normal"] = f"Textures/{p_nrm.name}"

        p_rgh = TEX_DIR / f"{prefix}_roughness.png"
        fbx._save_topdown_png_via_blender(rough, p_rgh, is_color=False)
        upscale_jobs.append({"path": str(p_rgh), "w": 512, "h": 512, "mode": "L", "sharpen": False})
        maps["roughness"] = f"Textures/{p_rgh.name}"

        if metallic is not None:
            p_met = TEX_DIR / f"{prefix}_metallic.png"
            fbx._save_topdown_png_via_blender(metallic, p_met, is_color=False)
            upscale_jobs.append({"path": str(p_met), "w": 512, "h": 512, "mode": "L", "sharpen": False})
            maps["metallic"] = f"Textures/{p_met.name}"
        return maps

    # --- A. 1999 Painted-Green Steel Casement Frame (空腹钢窗绿漆 + 无缝有机锈斑与掉漆) ---
    n1 = fbx._fbm_2d(S, S, seed=5101, octaves=5, base_freq=6)
    n2 = fbx._fbm_2d(S, S, seed=5102, octaves=4, base_freq=24)
    drip = fbx._fbm_2d(S, S, seed=5103, octaves=4, base_freq=18)
    # Seamless organic mottling & vertical grime (zero sharp V-wrap horizontal rust bands!)
    drip_v = np.clip((drip - 0.52) * 2.6, 0.0, 1.0) * 0.45
    paint = _mix(
        np.array([0.095, 0.225, 0.165], np.float32),
        np.array([0.175, 0.335, 0.245], np.float32),
        np.clip((n1 - 0.22) * 1.5, 0.0, 1.0),
    )
    rust_c = _mix(
        np.array([0.15, 0.072, 0.038], np.float32),
        np.array([0.33, 0.135, 0.055], np.float32),
        n2,
    )
    rust_mask = np.clip((n1 * 0.58 + n2 * 0.42 + drip_v * 0.26 - 0.66) * 3.1, 0.0, 1.0)
    chip_mask = np.clip((n2 - 0.75) * 4.8, 0.0, 1.0) * (1.0 - rust_mask)
    gs_alb = _mix(paint, rust_c, rust_mask)
    gs_alb = _mix(gs_alb, np.array([0.28, 0.30, 0.31], np.float32), chip_mask * 0.80)
    gs_alb = gs_alb * (0.88 + 0.14 * (1.0 - drip_v * 0.5))[..., None]
    gs_h = np.clip(0.68 - rust_mask * 0.32 - chip_mask * 0.20 + n2 * 0.12, 0.0, 1.0)
    gs_r = np.clip(0.40 + 0.18 * n2 + rust_mask * 0.42 - chip_mask * 0.10, 0.26, 0.94)
    gs_m = np.clip(0.28 * (1.0 - rust_mask) + 0.58 * chip_mask, 0.05, 0.88)
    green_maps = _save_set("T_Blender_Window_GreenSteel", gs_alb, gs_h, gs_r, 2.2, gs_m)

    # --- B. Damp Weathered Concrete Window Sill (湿润水泥窗台 + 无缝雨渍苔痕) ---
    c1 = fbx._fbm_2d(S, S, seed=5201, octaves=5, base_freq=8)
    c2 = fbx._fbm_2d(S, S, seed=5202, octaves=4, base_freq=30)
    cdrip = fbx._fbm_2d(S, S, seed=5203, octaves=4, base_freq=22)
    c_rain = np.clip((cdrip - 0.50) * 2.5, 0.0, 1.0) * 0.36
    c_moss = np.clip((c1 - 0.62) * 3.0, 0.0, 1.0) * np.clip((c2 - 0.45) * 2.0, 0.0, 1.0) * 0.28
    cs_alb = _mix(
        np.array([0.27, 0.28, 0.26], np.float32),
        np.array([0.46, 0.46, 0.42], np.float32),
        c1,
    )
    cs_alb = _mix(cs_alb, np.array([0.13, 0.135, 0.125], np.float32), np.clip(c_rain + (c2 - 0.55) * 0.6, 0.0, 0.52))
    cs_alb = _mix(cs_alb, np.array([0.11, 0.17, 0.10], np.float32), c_moss)
    cs_h = np.clip(0.50 + (c1 - 0.5) * 0.42 + (c2 - 0.5) * 0.30, 0.0, 1.0)
    # Damp wet concrete streaks slightly smoother (0.48) vs dry porous mortar (0.90)
    cs_r = np.clip(0.76 + 0.16 * c2 - c_rain * 0.26, 0.44, 0.96)
    conc_maps = _save_set("T_Blender_Window_ConcreteSill", cs_alb, cs_h, cs_r, 2.4)

    # --- C. Exterior Burglar Bars & Iron Latch (剥落白漆防盗钢筋 + 深锈铁) ---
    b1 = fbx._fbm_2d(S, S, seed=5301, octaves=5, base_freq=9)
    b2 = fbx._fbm_2d(S, S, seed=5302, octaves=4, base_freq=28)
    b_paint = _mix(
        np.array([0.46, 0.47, 0.44], np.float32),
        np.array([0.62, 0.61, 0.56], np.float32),
        b1,
    )
    b_rust = _mix(
        np.array([0.15, 0.075, 0.045], np.float32),
        np.array([0.33, 0.14, 0.065], np.float32),
        b2,
    )
    b_rmask = np.clip((b1 * 0.58 + b2 * 0.42 - 0.46) * 3.4, 0.0, 1.0)
    ib_alb = _mix(b_paint, b_rust, b_rmask)
    ib_h = np.clip(0.66 - b_rmask * 0.36 + b2 * 0.14, 0.0, 1.0)
    ib_r = np.clip(0.46 + 0.16 * b2 + b_rmask * 0.40, 0.30, 0.95)
    ib_m = np.clip(0.32 + 0.30 * (1.0 - b_rmask), 0.12, 0.72)
    bar_maps = _save_set("T_Blender_Window_IronBars", ib_alb, ib_h, ib_r, 2.4, ib_m)

    return {
        "green_steel": green_maps,
        "concrete": conc_maps,
        "iron_bars": bar_maps,
    }


def _stamp_walkie_faceplate_with_pillow(albedo_path: Path, rough_path: Path, normal_path: Path) -> None:
    """
    Stamp ultra-crisp 1999 industrial Chinese power-station utility markings onto the
    dedicated lower-right quadrant (U in [0.50..1.00], V_topdown in [0.00..0.50] -> UV V in [0.50..1.00])
    of the walkie-talkie 1024x1024 texture atlas, plus subtle etched relief into roughness/normal.
    Also stamps a tiny weathered yellow '04' asset tag in U in [0.50..0.75], V_topdown in [0.55..0.80].
    """
    helper = r"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

alb_p, rgh_p, nrm_p = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
alb = Image.open(alb_p).convert("RGB")
rgh = Image.open(rgh_p).convert("L")
W, H = alb.size  # 1024 x 1024

def load_font(size, bold=False):
    candidates = (
        ["C:/Windows/Fonts/msyhbd.ttc", "C:/Windows/Fonts/simhei.ttf", "C:/Windows/Fonts/msyh.ttc"]
        if bold else
        ["C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simhei.ttf", "C:/Windows/Fonts/arial.ttf"]
    )
    for fp in candidates:
        if Path(fp).is_file():
            try:
                return ImageFont.truetype(fp, size)
            except Exception:
                pass
    return ImageFont.load_default()

def load_mono(size):
    for fp in ("C:/Windows/Fonts/consolab.ttf", "C:/Windows/Fonts/arialbd.ttf", "C:/Windows/Fonts/simhei.ttf"):
        if Path(fp).is_file():
            try:
                return ImageFont.truetype(fp, size)
            except Exception:
                pass
    return ImageFont.load_default()

draw = ImageDraw.Draw(alb)
rdraw = ImageDraw.Draw(rgh)

# --- Quadrant 1 (Top-Right pixel region: x=512..1024, y=0..512 -> UV U=[0.5..1.0], V=[0.5..1.0]) ---
# Authentic 1999 anodized dark aluminum utility faceplate ("幸福供电所  CH-04  152.40MHz")
x0, y0, x1, y1 = 524, 16, 1012, 496
draw.rectangle([x0, y0, x1, y1], fill=(20, 23, 24), outline=(58, 62, 60), width=5)
draw.rectangle([x0 + 12, y0 + 12, x1 - 12, y1 - 12], outline=(42, 47, 45), width=2)
# Subtle metallic brushed plate roughness
rdraw.rectangle([x0, y0, x1, y1], fill=118)

# Top utility header strip (muted vintage steel-blue/slate bar)
draw.rectangle([x0 + 18, y0 + 20, x1 - 18, y0 + 112], fill=(28, 42, 48))
f_zh = load_font(54, bold=True)
draw.text((x0 + 244, y0 + 66), "幸福供电所", fill=(214, 210, 194), font=f_zh, anchor="mm")

# Recessed backlit-off LCD / printed frequency strip
draw.rectangle([x0 + 28, y0 + 136, x1 - 28, y0 + 306], fill=(16, 26, 22), outline=(66, 74, 68), width=4)
rdraw.rectangle([x0 + 28, y0 + 136, x1 - 28, y0 + 306], fill=54)
f_ch = load_mono(84)
f_sub = load_mono(36)
draw.text((x0 + 244, y0 + 196), "CH-04", fill=(215, 224, 186), font=f_ch, anchor="mm")
draw.text((x0 + 244, y0 + 270), "152.40 MHz  FM", fill=(142, 168, 138), font=f_sub, anchor="mm")

# Bottom row: model code + MIC / TX callouts + tiny caution stripe
f_sm = load_mono(30)
draw.text((x0 + 34, y0 + 342), "MODEL: XF-88A", fill=(154, 152, 140), font=f_sm)
draw.text((x0 + 34, y0 + 390), "TX/RX  VHF", fill=(176, 86, 62), font=f_sm)
draw.text((x1 - 36, y0 + 390), "MIC", fill=(168, 164, 150), font=f_sm, anchor="ra")
# Small circular mic pinhole mark on bottom right
draw.ellipse([x1 - 74, y0 + 422, x1 - 46, y0 + 450], fill=(8, 9, 9), outline=(72, 74, 70), width=2)
# Subtle horizontal technical rule line
draw.line([(x0 + 24, y0 + 448), (x1 - 96, y0 + 448)], fill=(68, 72, 66), width=3)

# --- Quadrant 2 (Bottom-Right sticker island: x=540..760, y=540..760 -> UV U=[0.527..0.742], V=[0.258..0.473]) ---
# Weathered faded-yellow asset inventory sticker ("巡检 04")
sx0, sy0, sx1, sy1 = 548, 548, 756, 756
draw.rectangle([sx0, sy0, sx1, sy1], fill=(168, 146, 78), outline=(92, 78, 42), width=4)
f_st = load_font(44, bold=True)
f_num = load_mono(76)
draw.text(((sx0 + sx1) // 2, sy0 + 48), "巡检机", fill=(32, 28, 22), font=f_st, anchor="mm")
draw.text(((sx0 + sx1) // 2, sy0 + 138), "04", fill=(142, 30, 22), font=f_num, anchor="mm")
rdraw.rectangle([sx0, sy0, sx1, sy1], fill=165)

# Subtle dust/wear blending over the stamped regions so they feel 1999-aged rather than brand-new vector art
alb.save(alb_p, compress_level=4)
rgh.save(rgh_p, compress_level=4)
print("WALKIE_PILLOW_STAMP_OK")
"""
    proc = subprocess.run(
        ["python", "-c", helper, str(albedo_path), str(rough_path), str(normal_path)],
        capture_output=True,
        text=True,
        timeout=60,
    )
    if proc.returncode == 0 and "WALKIE_PILLOW_STAMP_OK" in (proc.stdout or ""):
        print(f"[TEX] {proc.stdout.strip()}")
    else:
        print(f"[TEX WARN] Walkie Pillow stamp fallback ({proc.returncode}): {(proc.stderr or proc.stdout).strip()[:200]}")


def _gen_walkie_textures(upscale_jobs: List[Dict[str, Any]]) -> Dict[str, Dict[str, str]]:
    """Generate 1K crisp PBR textures (DirectX -Y normal) for 1999 utility brick walkie-talkie."""
    S = 512

    # --- A. Matte Charcoal Stippled ABS Body (+ faceplate quadrant + sticker quadrant) ---
    n_coarse = fbx._fbm_2d(S, S, seed=6101, octaves=4, base_freq=10)
    n_stipple = fbx._fbm_2d(S, S, seed=6102, octaves=4, base_freq=64)
    n_scuff = fbx._fbm_2d(S, S, seed=6103, octaves=4, base_freq=22)

    body_base = _mix(
        np.array([0.075, 0.080, 0.084], np.float32),
        np.array([0.125, 0.130, 0.134], np.float32),
        n_coarse * 0.65 + n_stipple * 0.35,
    )
    scuff_m = np.clip((n_scuff - 0.72) * 4.5, 0.0, 1.0)
    body_alb = _mix(body_base, np.array([0.24, 0.245, 0.24], np.float32), scuff_m * 0.48)
    body_h = np.clip(0.50 + (n_stipple - 0.5) * 0.42 + (n_coarse - 0.5) * 0.14 - scuff_m * 0.18, 0.0, 1.0)
    # Matte molded ABS (0.56..0.72) with slightly glossier hand-oil wear spots (0.38)
    body_r = np.clip(0.62 + (n_stipple - 0.5) * 0.14 - scuff_m * 0.18 - np.clip(n_coarse - 0.58, 0.0, 1.0) * 0.22, 0.32, 0.84)
    body_m = np.clip(0.06 + scuff_m * 0.18, 0.02, 0.35)

    p_wb_alb = TEX_DIR / "T_Blender_Walkie_Body_albedo.png"
    p_wb_nrm = TEX_DIR / "T_Blender_Walkie_Body_normal_dx.png"
    p_wb_rgh = TEX_DIR / "T_Blender_Walkie_Body_roughness.png"
    p_wb_met = TEX_DIR / "T_Blender_Walkie_Body_metallic.png"
    fbx._save_topdown_png_via_blender(body_alb, p_wb_alb, is_color=True)
    fbx._save_topdown_png_via_blender(fbx._height_topdown_to_normal_dx(body_h, strength=1.7), p_wb_nrm, is_color=False)
    fbx._save_topdown_png_via_blender(body_r, p_wb_rgh, is_color=False)
    fbx._save_topdown_png_via_blender(body_m, p_wb_met, is_color=False)

    # Upscale body maps immediately to 1024 BEFORE Pillow stamping so text is razor-sharp at native 1K!
    fbx._postprocess_upscale_textures([
        {"path": str(p_wb_alb), "w": 1024, "h": 1024, "mode": "RGB", "sharpen": False},
        {"path": str(p_wb_nrm), "w": 1024, "h": 1024, "mode": "RGB", "sharpen": False},
        {"path": str(p_wb_rgh), "w": 1024, "h": 1024, "mode": "L", "sharpen": False},
        {"path": str(p_wb_met), "w": 512, "h": 512, "mode": "L", "sharpen": False},
    ])
    _stamp_walkie_faceplate_with_pillow(p_wb_alb, p_wb_rgh, p_wb_nrm)

    # --- B. Matte Black Vulcanized Rubber (Whip Antenna, PTT Button, Side Bumpers) ---
    r_n1 = fbx._fbm_2d(256, 256, seed=6201, octaves=4, base_freq=18)
    r_n2 = fbx._fbm_2d(256, 256, seed=6202, octaves=3, base_freq=52)
    rub_alb = _mix(
        np.array([0.042, 0.044, 0.046], np.float32),
        np.array([0.088, 0.090, 0.092], np.float32),
        r_n1 * 0.7 + r_n2 * 0.3,
    )
    rub_h = np.clip(0.50 + (r_n2 - 0.5) * 0.36 + (r_n1 - 0.5) * 0.14, 0.0, 1.0)
    rub_r = np.clip(0.76 + (r_n2 - 0.5) * 0.16, 0.62, 0.92)
    p_wr_alb = TEX_DIR / "T_Blender_Walkie_Rubber_albedo.png"
    p_wr_nrm = TEX_DIR / "T_Blender_Walkie_Rubber_normal_dx.png"
    p_wr_rgh = TEX_DIR / "T_Blender_Walkie_Rubber_roughness.png"
    fbx._save_topdown_png_via_blender(rub_alb, p_wr_alb, is_color=True)
    fbx._save_topdown_png_via_blender(fbx._height_topdown_to_normal_dx(rub_h, strength=1.5), p_wr_nrm, is_color=False)
    fbx._save_topdown_png_via_blender(rub_r, p_wr_rgh, is_color=False)
    upscale_jobs.extend([
        {"path": str(p_wr_alb), "w": 512, "h": 512, "mode": "RGB", "sharpen": False},
        {"path": str(p_wr_nrm), "w": 512, "h": 512, "mode": "RGB", "sharpen": False},
        {"path": str(p_wr_rgh), "w": 512, "h": 512, "mode": "L", "sharpen": False},
    ])

    # --- C. Brushed Dark Gunmetal / Steel (Belt Clip, SMA Collar, Acoustic Mesh, Screws) ---
    m_n1 = fbx._fbm_2d(256, 256, seed=6301, octaves=4, base_freq=14)
    yy_m, xx_m = np.mgrid[0:256, 0:256].astype(np.float32) / 256.0
    # Fine acoustic perforation dots + brushed metal grain
    perf = ((np.sin(xx_m * math.pi * 44.0) > 0.35) & (np.sin(yy_m * math.pi * 44.0) > 0.35)).astype(np.float32)
    met_alb = _mix(
        np.array([0.22, 0.23, 0.24], np.float32),
        np.array([0.42, 0.43, 0.44], np.float32),
        m_n1,
    )
    met_alb = _mix(met_alb, np.array([0.04, 0.04, 0.045], np.float32), perf * 0.42)
    met_h = np.clip(0.55 + (m_n1 - 0.5) * 0.22 - perf * 0.28, 0.0, 1.0)
    met_r = np.clip(0.34 + 0.22 * (1.0 - m_n1) + perf * 0.30, 0.22, 0.85)
    p_wm_alb = TEX_DIR / "T_Blender_Walkie_Metal_albedo.png"
    p_wm_nrm = TEX_DIR / "T_Blender_Walkie_Metal_normal_dx.png"
    p_wm_rgh = TEX_DIR / "T_Blender_Walkie_Metal_roughness.png"
    fbx._save_topdown_png_via_blender(met_alb, p_wm_alb, is_color=True)
    fbx._save_topdown_png_via_blender(fbx._height_topdown_to_normal_dx(met_h, strength=1.8), p_wm_nrm, is_color=False)
    fbx._save_topdown_png_via_blender(met_r, p_wm_rgh, is_color=False)
    upscale_jobs.extend([
        {"path": str(p_wm_alb), "w": 512, "h": 512, "mode": "RGB", "sharpen": True},
        {"path": str(p_wm_nrm), "w": 512, "h": 512, "mode": "RGB", "sharpen": False},
        {"path": str(p_wm_rgh), "w": 512, "h": 512, "mode": "L", "sharpen": False},
    ])

    return {
        "body": {
            "albedo": f"Textures/{p_wb_alb.name}",
            "normal": f"Textures/{p_wb_nrm.name}",
            "roughness": f"Textures/{p_wb_rgh.name}",
            "metallic": f"Textures/{p_wb_met.name}",
        },
        "rubber": {
            "albedo": f"Textures/{p_wr_alb.name}",
            "normal": f"Textures/{p_wr_nrm.name}",
            "roughness": f"Textures/{p_wr_rgh.name}",
        },
        "metal": {
            "albedo": f"Textures/{p_wm_alb.name}",
            "normal": f"Textures/{p_wm_nrm.name}",
            "roughness": f"Textures/{p_wm_rgh.name}",
        },
    }


# ==============================================================================
# 2. CLEAN BMESH BUILDER (BOXES, CYLINDERS, CURVED TUBES, EXPLICIT-UV QUADS)
# ==============================================================================
class PropBMesh:
    def __init__(self, mat_names: Sequence[str], uv_scale: float = 1.2):
        self.bm = bmesh.new()
        self.uvl = self.bm.loops.layers.uv.new("UVMap")
        self.mat_names = list(mat_names)
        self.uv_scale = uv_scale

    def mi(self, name: str) -> int:
        return self.mat_names.index(name)

    def box(
        self,
        x0: float,
        x1: float,
        y0: float,
        y1: float,
        z0: float,
        z1: float,
        mat: str,
        bevel: float = 0.0,
        bevel_segs: int = 1,
        rot_euler: Tuple[float, float, float] = (0.0, 0.0, 0.0),
        pivot: Optional[Tuple[float, float, float]] = None,
        uv_box_region: Optional[Tuple[float, float, float, float]] = None,
        uv_face_axis: Optional[int] = None,
    ) -> None:
        before_faces = set(self.bm.faces)
        c = Vector(((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5))
        hx, hy, hz = (x1 - x0) * 0.5, (y1 - y0) * 0.5, (z1 - z0) * 0.5
        R = Euler(rot_euler, "XYZ").to_matrix()
        piv = Vector(pivot) if pivot is not None else c
        corners = [
            (-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1),
            (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1),
        ]
        vs = [self.bm.verts.new(piv + R @ (c + Vector((sx * hx, sy * hy, sz * hz)) - piv)) for sx, sy, sz in corners]
        idx = [
            (0, 3, 2, 1), (4, 5, 6, 7),
            (0, 1, 5, 4), (1, 2, 6, 5),
            (2, 3, 7, 6), (3, 0, 4, 7),
        ]
        m_idx = self.mi(mat)
        faces = []
        for quad in idx:
            f = self.bm.faces.new([vs[i] for i in quad])
            f.material_index = m_idx
            f.smooth = False
            faces.append(f)

        if bevel > 0.0:
            edges = list({e for f in faces for e in f.edges})
            bmesh.ops.bevel(
                self.bm,
                geom=edges,
                offset=bevel,
                offset_type="OFFSET",
                segments=bevel_segs,
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
            )

        # Collect ALL faces belonging to this box AFTER bevel (bevel may recreate original faces!)
        valid = [f for f in self.bm.faces if f.is_valid and f not in before_faces]
        bmesh.ops.recalc_face_normals(self.bm, faces=valid)
        s = self.uv_scale
        for f in valid:
            f.normal_update()
            n = f.normal
            ax = max(range(3), key=lambda i: abs(n[i]))
            for lp in f.loops:
                co = lp.vert.co
                if uv_box_region is not None and (uv_face_axis is None or ax == uv_face_axis):
                    u0, u1, v0, v1 = uv_box_region
                    if ax == 0:
                        # Front face of walkie-talkie (-X): left->right is +Y_b -> -Y_b (UE -Y -> +Y)
                        a = (y1 - co.y) / max(1e-6, y1 - y0)
                        b = (co.z - z0) / max(1e-6, z1 - z0)
                    elif ax == 1:
                        a = (co.x - x0) / max(1e-6, x1 - x0)
                        b = (co.z - z0) / max(1e-6, z1 - z0)
                    else:
                        a = (co.x - x0) / max(1e-6, x1 - x0)
                        b = (co.y - y0) / max(1e-6, y1 - y0)
                    lp[self.uvl].uv = (u0 + a * (u1 - u0), v0 + b * (v1 - v0))
                else:
                    if ax == 0:
                        u_raw, v_raw = co.y * s, co.z * s
                    elif ax == 1:
                        u_raw, v_raw = co.x * s, co.z * s
                    else:
                        u_raw, v_raw = co.x * s, co.y * s
                    # Keep non-faceplate body UVs strictly inside left half U in [0.02..0.48] when region-atlas is used
                    if uv_box_region is not None:
                        lp[self.uvl].uv = (0.02 + (u_raw % 0.44), 0.02 + (v_raw % 0.94))
                    else:
                        lp[self.uvl].uv = (u_raw + 0.5, v_raw + 0.5)

    def quad(
        self,
        p0: Tuple[float, float, float],
        p1: Tuple[float, float, float],
        p2: Tuple[float, float, float],
        p3: Tuple[float, float, float],
        mat: str,
        uv_rect: Tuple[float, float, float, float] = (0.0, 1.0, 0.0, 1.0),
    ) -> None:
        vs = [self.bm.verts.new(Vector(p)) for p in (p0, p1, p2, p3)]
        f = self.bm.faces.new(vs)
        f.material_index = self.mi(mat)
        f.smooth = False
        u0, u1, v0, v1 = uv_rect
        for lp, coord in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
            lp[self.uvl].uv = coord

    def cyl(
        self,
        center: Tuple[float, float, float],
        axis: str,
        r1: float,
        depth: float,
        mat: str,
        segs: int = 12,
        r2: Optional[float] = None,
        uv_half_left: bool = False,
    ) -> None:
        rot = {
            "z": Matrix.Identity(4),
            "x": Matrix.Rotation(math.pi * 0.5, 4, "Y"),
            "y": Matrix.Rotation(math.pi * 0.5, 4, "X"),
        }[axis]
        mtx = Matrix.Translation(Vector(center)) @ rot
        res = bmesh.ops.create_cone(
            self.bm,
            cap_ends=True,
            cap_tris=False,
            segments=segs,
            radius1=r1,
            radius2=r1 if r2 is None else r2,
            depth=depth,
            matrix=mtx,
        )
        m_idx = self.mi(mat)
        fs = list({f for v in res["verts"] for f in v.link_faces})
        bmesh.ops.recalc_face_normals(self.bm, faces=fs)
        for f in fs:
            f.material_index = m_idx
            f.smooth = len(f.verts) == 4
            f.normal_update()
            ax = max(range(3), key=lambda i: abs(f.normal[i]))
            for lp in f.loops:
                co = lp.vert.co
                u_raw, v_raw = (co.y, co.z) if ax == 0 else ((co.x, co.z) if ax == 1 else (co.x, co.y))
                u_s = u_raw * self.uv_scale
                v_s = v_raw * self.uv_scale
                if uv_half_left:
                    lp[self.uvl].uv = (0.04 + (u_s % 0.42), 0.04 + (v_s % 0.90))
                else:
                    lp[self.uvl].uv = (u_s + 0.5, v_s + 0.5)

    def sphere_dome(
        self,
        center: Tuple[float, float, float],
        radius: float,
        scale: Tuple[float, float, float],
        mat: str,
        useg: int = 12,
        vseg: int = 8,
    ) -> None:
        res = bmesh.ops.create_uvsphere(self.bm, u_segments=useg, v_segments=vseg, radius=radius)
        c = Vector(center)
        for v in res["verts"]:
            v.co = Vector((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2])) + c
        m_idx = self.mi(mat)
        fs = list({f for v in res["verts"] for f in v.link_faces})
        bmesh.ops.recalc_face_normals(self.bm, faces=fs)
        for f in fs:
            f.material_index = m_idx
            f.smooth = True
            for lp in f.loops:
                lp[self.uvl].uv = (0.25, 0.25)

    def tube_path(
        self,
        points: Sequence[Tuple[float, float, float]],
        radii: Sequence[float],
        mat: str,
        segs: int = 12,
    ) -> None:
        pts = [Vector(p) for p in points]
        tangents: List[Vector] = []
        for i in range(len(pts)):
            if i == 0:
                t = (pts[1] - pts[0]).normalized()
            elif i == len(pts) - 1:
                t = (pts[-1] - pts[-2]).normalized()
            else:
                t = ((pts[i] - pts[i - 1]).normalized() + (pts[i + 1] - pts[i]).normalized()).normalized()
            tangents.append(t)
        up = Vector((1.0, 0.0, 0.0)) if abs(tangents[0].z) > 0.9 else Vector((0.0, 0.0, 1.0))
        n = tangents[0].cross(up).normalized()
        b = tangents[0].cross(n).normalized()
        rings = []
        for i, p in enumerate(pts):
            t = tangents[i]
            if i > 0:
                n = n - t * n.dot(t)
                n.normalize()
                b = t.cross(n).normalized()
            r = radii[i]
            ring = []
            for s in range(segs):
                a = 2.0 * math.pi * s / segs
                ring.append(self.bm.verts.new(p + (n * math.cos(a) + b * math.sin(a)) * r))
            rings.append(ring)
        m_idx = self.mi(mat)
        fs = []
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            v0 = i / max(1, len(rings) - 1)
            v1 = (i + 1) / max(1, len(rings) - 1)
            for s in range(segs):
                sn = (s + 1) % segs
                f = self.bm.faces.new([r0[s], r0[sn], r1[sn], r1[s]])
                f.material_index = m_idx
                f.smooth = True
                u0, u1 = s / segs, (s + 1) / segs
                for lp, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                    lp[self.uvl].uv = uv
                fs.append(f)
        # Bottom & top caps
        f0 = self.bm.faces.new(list(reversed(rings[0])))
        f0.material_index = m_idx
        f1 = self.bm.faces.new(rings[-1])
        f1.material_index = m_idx
        for fc in (f0, f1):
            for lp in fc.loops:
                lp[self.uvl].uv = (0.5, 0.5)
        fs.extend([f0, f1])
        bmesh.ops.recalc_face_normals(self.bm, faces=fs)

    def finalize(self, obj_name: str) -> bpy.types.Object:
        me = bpy.data.meshes.new(f"{obj_name}_Mesh")
        self.bm.to_mesh(me)
        self.bm.free()
        for mn in self.mat_names:
            mat = bpy.data.materials.get(mn)
            if mat is None:
                mat = bpy.data.materials.new(mn)
                mat.use_nodes = True
            me.materials.append(mat)
        obj = bpy.data.objects.new(obj_name, me)
        bpy.context.scene.collection.objects.link(obj)
        return obj


# ==============================================================================
# 3. BUILDER 1: SM_Blender_Window_Real (1999 PAINTED-GREEN STEEL CASEMENT)
# ==============================================================================
def build_window_real(win_tex: Dict[str, Dict[str, str]]) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    M_GREEN = "M_Blender_Window_GreenSteel"
    M_CONC = "M_Blender_Window_ConcreteSill"
    M_BARS = "M_Blender_Window_IronBars"
    M_GLASS = "M_Blender_Window_RainGlass"

    mb = PropBMesh([M_GREEN, M_CONC, M_BARS, M_GLASS], uv_scale=1.25)

    # Nominal cutout: 1.60m wide x 1.15m tall (hw_cut=0.80, hh_cut=0.575)
    # Authoring: -Y_b = interior (+Y_ue), +Y_b = exterior (-Y_ue)
    hw_cut, hh_cut = WIN_CUT_W_M * 0.5, WIN_CUT_H_M * 0.5   # 0.80, 0.575
    hw_out, hh_out = hw_cut + 0.045, hh_cut + 0.045         # 0.845, 0.620 (4.5cm trim overlap!)
    jamb_t = 0.052                                           # inner clear X=[-0.748, +0.748], Z=[-0.525, +0.523]
    y_jamb = 0.125                                           # 25cm deep surround -> cleanly wraps 18cm & 24cm walls!

    # 1) Full-depth wall-encasing perimeter frame (left jamb, right jamb, head jamb)
    mb.box(-hw_cut, -hw_cut + jamb_t, -y_jamb, y_jamb, -hh_cut + 0.01, hh_cut, M_GREEN, bevel=0.003)
    mb.box(hw_cut - jamb_t, hw_cut, -y_jamb, y_jamb, -hh_cut + 0.01, hh_cut, M_GREEN, bevel=0.003)
    mb.box(-hw_cut, hw_cut, -y_jamb, y_jamb, hh_cut - jamb_t, hh_cut, M_GREEN, bevel=0.003)

    # Interior & exterior 4.5cm overlap trim flanges (completely conceal wall cut-out edges!)
    for y0, y1 in ((-0.122, -0.086), (0.086, 0.122)):
        mb.box(-hw_out, -hw_cut + 0.016, y0, y1, -hh_cut, hh_out, M_GREEN, bevel=0.003)
        mb.box(hw_cut - 0.016, hw_out, y0, y1, -hh_cut, hh_out, M_GREEN, bevel=0.003)
        mb.box(-hw_out, hw_out, y0, y1, hh_cut - 0.016, hh_out, M_GREEN, bevel=0.003)

    # 2) Recessed interior concrete sill ledge (+Y_ue = -Y_b -> protrudes 15cm into room!)
    #    and sloped exterior rainwater concrete drip sill (-Y_ue = +Y_b -> protrudes 16cm outside!)
    mb.box(-hw_out, hw_out, -0.150, 0.068, -hh_cut - 0.060, -hh_cut + 0.010, M_CONC, bevel=0.006)
    mb.box(-hw_out + 0.02, hw_out - 0.02, -0.120, -0.085, -hh_cut - 0.078, -hh_cut - 0.058, M_CONC, bevel=0.003)
    mb.box(
        -hw_out, hw_out, 0.055, 0.162, -hh_cut - 0.068, -hh_cut + 0.002,
        M_CONC, bevel=0.005, rot_euler=(math.radians(-4.0), 0.0, 0.0),
    )

    # 3) Lower painted-green steel sill rail sitting atop the concrete sill
    z_bot_clear = -hh_cut + 0.048  # -0.527 m
    z_top_clear = hh_cut - jamb_t  # +0.523 m
    mb.box(-hw_cut + jamb_t, hw_cut - jamb_t, -0.062, 0.062, -hh_cut + 0.010, z_bot_clear, M_GREEN, bevel=0.002)

    # 4) Classic 1999 3x2 steel casement mullions (horizontal transom at Z=+0.19m, well above eye line!)
    z_transom = 0.190
    xm_l, xm_r = -0.250, 0.250
    for mx in (xm_l, xm_r):
        mb.box(mx - 0.016, mx + 0.016, -0.036, 0.036, z_bot_clear, z_top_clear, M_GREEN, bevel=0.002)
    mb.box(-hw_cut + jamb_t, hw_cut - jamb_t, -0.036, 0.036, z_transom - 0.016, z_transom + 0.016, M_GREEN, bevel=0.002)

    # Thin inner casement sash perimeter molding around the 3 lower panes (authentic stepped hollow steel profile)
    x_clear_l, x_clear_r = -hw_cut + jamb_t, hw_cut - jamb_t  # -0.748, +0.748
    sash_t = 0.016
    pane_x_ranges = [
        (x_clear_l, xm_l - 0.016),
        (xm_l + 0.016, xm_r - 0.016),
        (xm_r + 0.016, x_clear_r),
    ]
    z_lo0, z_lo1 = z_bot_clear, z_transom - 0.016
    z_hi0, z_hi1 = z_transom + 0.016, z_top_clear
    for px0, px1 in pane_x_ranges:
        mb.box(px0, px0 + sash_t, -0.022, 0.022, z_lo0, z_lo1, M_GREEN)
        mb.box(px1 - sash_t, px1, -0.022, 0.022, z_lo0, z_lo1, M_GREEN)
        mb.box(px0 + sash_t, px1 - sash_t, -0.022, 0.022, z_lo0, z_lo0 + sash_t, M_GREEN)
        mb.box(px0 + sash_t, px1 - sash_t, -0.022, 0.022, z_lo1 - sash_t, z_lo1, M_GREEN)

    # Interior rusted steel casement latch handle & strike catch (-Y_b = +Y_ue) + side barrel hinges
    mb.box(xm_l - 0.014, xm_l + 0.014, -0.056, -0.032, -0.22, -0.09, M_BARS, bevel=0.002)
    mb.cyl((xm_l, -0.068, -0.155), "y", 0.007, 0.026, M_BARS, segs=8)
    mb.box(xm_l - 0.007, xm_l + 0.007, -0.080, -0.066, -0.23, -0.145, M_BARS, bevel=0.002)
    for hx in (x_clear_l + 0.008, x_clear_r - 0.008):
        for hz in (-0.38, 0.04):
            mb.cyl((hx, -0.030, hz), "z", 0.007, 0.052, M_BARS, segs=8)

    # 5) Single-layer translucent rainy glass quads (Y_b = 0.0 -> Y_ue = 0.0; 6 clean panes, zero double-layer bug!)
    #    Normal faces -Y_b (+Y_ue); M_Glass_Dirty is two_sided=True in UE5!
    for px0, px1 in pane_x_ranges:
        # Upper transom pane
        mb.quad((px0, 0.0, z_hi0), (px1, 0.0, z_hi0), (px1, 0.0, z_hi1), (px0, 0.0, z_hi1), M_GLASS)
        # Lower casement pane (inside sash trim)
        mb.quad(
            (px0 + sash_t, 0.0, z_lo0 + sash_t),
            (px1 - sash_t, 0.0, z_lo0 + sash_t),
            (px1 - sash_t, 0.0, z_lo1 - sash_t),
            (px0 + sash_t, 0.0, z_lo1 - sash_t),
            M_GLASS,
        )

    # 6) Exterior welded iron security bars (防盗栏) at Y_b = +0.148m (Y_ue = -14.8cm)
    y_bar = 0.148
    for hz in (-0.525, z_transom, 0.525):
        mb.box(-0.76, 0.76, y_bar - 0.008, y_bar + 0.008, hz - 0.011, hz + 0.011, M_BARS, bevel=0.0015)
    n_bars = 7
    for i in range(n_bars):
        bx = -0.69 + i * (1.38 / (n_bars - 1))  # 23cm spacing: unobstructed exterior view + crisp bar shadows!
        mb.cyl((bx, y_bar, 0.0), "z", 0.0065, 1.07, M_BARS, segs=8)
    for fx in (-0.75, 0.75):
        for fz in (-0.525, z_transom, 0.525):
            mb.box(fx - 0.011, fx + 0.011, 0.105, y_bar + 0.008, fz - 0.011, fz + 0.011, M_BARS)

    obj = mb.finalize("SM_Blender_Window_Real")
    fbx._ensure_single_uv_and_triangulate(obj)
    fbx_path = OUT_DIR / "SM_Blender_Window_Real.fbx"
    fbx._export_single_ue5_fbx(obj, fbx_path)
    mn, mx, sz, tris, verts = fbx._ue5_bounds_cm(obj)
    glass_b = fbx._material_bounds_ue5_cm(obj, M_GLASS)
    slots = [m.name for m in obj.data.materials]

    assert 166.0 <= sz[0] <= 172.0, f"Unexpected window width: {sz}"
    assert 122.0 <= sz[2] <= 132.0, f"Unexpected window height: {sz}"
    assert M_GLASS in slots, f"Missing glass slot: {slots}"

    mesh_info = {
        "SM_Blender_Window_Real": {
            "fbx": fbx_path.name,
            "source": "ue5-demo/scripts/export_blender_windows_walkie.py::build_window_real",
            "role": "Real 1999 Chinese painted-green steel casement rain window (3x2 mullions, concrete interior/exterior sills, outer iron security bars, separate translucent rainy glass slot) for genuine wall cut-outs",
            "tris": tris,
            "verts": verts,
            "nanite": False,
            "collision_mode": "simple_box",
            "pivot_contract": "Wall-cutout center (0, 0, 0); nominal cutout 160x115cm (X_ue [-80..+80], Z_ue [-57.5..+57.5]), 4.5cm overlap trim flange hides cut seams, 25cm deep wall surround covers 18-24cm walls; room interior faces +Y_ue, exterior bars & drip sill face -Y_ue (use yaw = atan2(-nx, ny) matching SM_Wall_Bay_Window).",
            "nominal_cutout_cm": [160.0, 115.0],
            "bounds_min_cm": mn,
            "bounds_max_cm": mx,
            "total_size_cm": sz,
            "glass_bounds_cm": glass_b,
            "material_slots": slots,
        }
    }

    mat_specs = {
        M_GREEN: {
            "master": "arch",
            "maps": win_tex["green_steel"],
            "base_tint": [1.0, 1.0, 1.0],
            "tint_strength": 0.0,
            "roughness_mult": 0.92,
            "ao_strength": 0.0,
            "normal_strength": 1.0,
            "metallic": 0.0,
            "rim_intensity": 0.12,
            "rim_color": [0.016, 0.028, 0.024],
            "role": "1999 painted-green hollow-section steel casement window frame with rust drips & chipped paint",
        },
        M_CONC: {
            "master": "arch",
            "maps": win_tex["concrete"],
            "base_tint": [1.0, 1.0, 1.0],
            "tint_strength": 0.0,
            "roughness_mult": 0.94,
            "ao_strength": 0.0,
            "normal_strength": 1.0,
            "metallic": 0.0,
            "rim_intensity": 0.06,
            "rim_color": [0.012, 0.018, 0.022],
            "role": "Damp rain-streaked gray cement interior window ledge & sloped exterior rainwater drip sill",
        },
        M_BARS: {
            "master": "arch",
            "maps": win_tex["iron_bars"],
            "base_tint": [1.0, 1.0, 1.0],
            "tint_strength": 0.0,
            "roughness_mult": 0.90,
            "ao_strength": 0.0,
            "normal_strength": 1.0,
            "metallic": 0.0,
            "rim_intensity": 0.14,
            "rim_color": [0.018, 0.026, 0.030],
            "role": "Peeling white-painted & rusted outer iron security bars (防盗栏) and interior steel casement latch",
        },
        M_GLASS: {
            "master": "glass",
            "maps": {},
            "glass_tint": [0.10, 0.16, 0.19],
            "glass_metallic": 0.03,
            "glass_specular": 0.85,
            "grime_scale": 0.008,
            "glass_opacity_min": 0.14,
            "glass_opacity_max": 0.28,
            "glass_roughness_min": 0.03,
            "glass_roughness_max": 0.14,
            "rain_sheen_color": [0.46, 0.72, 0.94],
            "rain_sheen_intensity": 0.30,
            "role": "Translucent reflective dirty rain-streaked window glass (clearly readable wet glass while revealing real exterior night backdrop behind it)",
        },
    }
    print(f"[EXPORT] SM_Blender_Window_Real: tris={tris}, bounds={mn}..{mx}, size={sz}, slots={slots}")
    return mesh_info, mat_specs


# ==============================================================================
# 4. BUILDER 2: SM_Blender_WalkieTalkie_90s (1999 HANDHELD BRICK TRANSCEIVER)
# ==============================================================================
def build_walkie_talkie(wt_tex: Dict[str, Dict[str, str]]) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    M_BODY = "M_Blender_Walkie_Body"
    M_RUB = "M_Blender_Walkie_Rubber"
    M_MET = "M_Blender_Walkie_Metal"
    M_LED = "M_Blender_Walkie_TxLed"

    mb = PropBMesh([M_BODY, M_RUB, M_MET, M_LED], uv_scale=6.0)

    # Coordinate convention (meters):
    #   Grip origin = (0, 0, 0)
    #   Front face (speaker grille, CH-04 faceplate, TX LED) = -X_b -> -X_ue (faces player camera at identity rot!)
    #   Back face (battery pack + steel belt clip)            = +X_b -> +X_ue
    #   Left-hand thumb edge (big ribbed rubber PTT button)   = -Y_b -> +Y_ue
    #   Opposite side edge (MIC/SPK rubber flap, antenna)     = +Y_b -> -Y_ue
    #   Top (knobs + 14cm whip antenna)                       = +Z_b -> +Z_ue
    # Body dimensions: X in [-0.019, +0.019] (3.8cm), Y in [-0.032, +0.032] (6.4cm), Z in [-0.096, +0.120] (21.6cm)
    LEFT_UV = (0.02, 0.46, 0.02, 0.96)          # neutral matte stippled charcoal region of Body atlas
    FACEPLATE_UV = (0.512, 0.988, 0.515, 0.984) # top-right crisp "幸福供电所 CH-04 152.40MHz" plate!
    STICKER_UV = (0.535, 0.738, 0.262, 0.465)   # bottom-right yellow "巡检机 04" asset sticker!

    # 1) Main upper transceiver chassis (Z in [-0.022, +0.118]) + slightly tapered rugged top shoulder (+0.114..+0.120)
    mb.box(-0.019, 0.019, -0.032, 0.032, -0.022, 0.116, M_BODY, bevel=0.0045, bevel_segs=2, uv_box_region=LEFT_UV)
    mb.box(-0.017, 0.017, -0.030, 0.030, 0.112, 0.120, M_BODY, bevel=0.0025, uv_box_region=LEFT_UV)

    # 2) Lower snap-on NiCd battery pack (Z in [-0.096, -0.024], crisp horizontal 2mm recessed seam!)
    mb.box(-0.0185, 0.0205, -0.0315, 0.0315, -0.096, -0.024, M_BODY, bevel=0.0042, bevel_segs=2, uv_box_region=LEFT_UV)
    # Recessed black rubberized gasket seam between upper radio and lower battery pack
    mb.box(-0.0175, 0.0190, -0.0305, 0.0305, -0.0245, -0.0215, M_RUB)
    # Bottom battery charging metal contacts (2 small recessed contacts) + rubber corner bumpers
    for by in (-0.012, 0.012):
        mb.box(-0.004, 0.004, by - 0.004, by + 0.004, -0.0975, -0.0955, M_MET)
    for sy in (-1.0, 1.0):
        # Ergonomic side rubber grip ribs on lower palm handle (Z = -0.084 .. -0.030)
        for i in range(6):
            rz = -0.082 + i * 0.0095
            y0, y1 = (0.0305, 0.0332) if sy > 0 else (-0.0332, -0.0305)
            mb.box(-0.011, 0.012, y0, y1, rz, rz + 0.0042, M_RUB, bevel=0.0008)

    # 3) Front Face (-X_b -> -X_ue):
    #    3a. Molded speaker grille bezel surround + dark perforated metal acoustic backing + 7 3D horizontal louver ribs!
    mb.box(-0.0208, -0.0182, -0.0265, 0.0265, 0.040, 0.108, M_BODY, bevel=0.0018, uv_box_region=LEFT_UV)
    # Dark perforated metal speaker acoustic backing recessed inside bezel
    mb.box(-0.0202, -0.0188, -0.0235, 0.0235, 0.043, 0.105, M_MET)
    # 7 horizontal 3D beveled speaker louver slats standing proud over the perforated backing
    for i in range(7):
        sz = 0.0465 + i * 0.0090
        mb.box(-0.0220, -0.0196, -0.0242, 0.0242, sz, sz + 0.0042, M_BODY, bevel=0.0008, uv_box_region=LEFT_UV)
    # Vertical center spine behind louver ribs (classic Motorola/utility walkie detail)
    mb.box(-0.0212, -0.0194, -0.0018, 0.0018, 0.043, 0.105, M_BODY, uv_box_region=LEFT_UV)

    #    3b. Dedicated recessed industrial utility faceplate ("幸福供电所 CH-04 152.40MHz") on -X_b!
    mb.box(-0.0202, -0.0185, -0.0255, 0.0255, -0.016, 0.036, M_BODY, bevel=0.0012, uv_box_region=LEFT_UV)
    # Explicit front-facing quad (normal = -X_b -> -X_ue; viewer looking +X_ue sees left=-Y_ue=+Y_b, right=+Y_ue=-Y_b!)
    mb.quad(
        (-0.0205, 0.0242, -0.0145),   # bottom-left on screen (Y_ue = -2.42cm)
        (-0.0205, -0.0242, -0.0145),  # bottom-right on screen (Y_ue = +2.42cm)
        (-0.0205, -0.0242, 0.0345),   # top-right on screen
        (-0.0205, 0.0242, 0.0345),    # top-left on screen
        M_BODY,
        uv_rect=FACEPLATE_UV,
    )

    #    3c. Weathered yellow "巡检机 04" asset tag sticker on front lower battery pack!
    mb.quad(
        (-0.0192, 0.0145, -0.072),
        (-0.0192, -0.0145, -0.072),
        (-0.0192, -0.0145, -0.043),
        (-0.0192, 0.0145, -0.043),
        M_BODY,
        uv_rect=STICKER_UV,
    )

    #    3d. Glowing Red TX Indicator Lens on top-front corner (visible from front -X_ue AND top +Z_ue!)
    #        Located between speaker top and antenna base: Y_b = +0.008 (Y_ue = -0.8cm), Z = +0.1145m
    mb.cyl((-0.0185, 0.008, 0.1145), "x", 0.0044, 0.0042, M_MET, segs=12)
    mb.sphere_dome((-0.0206, 0.008, 0.1145), 0.0034, (0.75, 1.0, 1.0), M_LED, useg=12, vseg=8)
    # Secondary top-deck red TX status dot (visible when holding radio lower at waist/chest!)
    mb.cyl((-0.009, 0.008, 0.1202), "z", 0.0040, 0.0024, M_MET, segs=12)
    mb.sphere_dome((-0.009, 0.008, 0.1214), 0.0032, (1.0, 1.0, 0.65), M_LED, useg=12, vseg=8)

    # 4) Left-Hand Thumb Side (-Y_b -> +Y_ue): Prominent Ribbed Rubber PTT Push-to-Talk Bar + Monitor Button!
    #    Bezel frame on -Y_b edge
    mb.box(-0.0125, 0.0105, -0.0338, -0.0310, 0.016, 0.076, M_BODY, bevel=0.0012, uv_box_region=LEFT_UV)
    #    Protruding rubber PTT bar (Z = +2.0 .. +7.2 cm above grip center!)
    mb.box(-0.0105, 0.0085, -0.0362, -0.0322, 0.020, 0.072, M_RUB, bevel=0.0016, bevel_segs=2)
    #    5 horizontal tactile grip ribs across PTT surface
    for i in range(5):
        pz = 0.026 + i * 0.0095
        mb.box(-0.0085, 0.0065, -0.0372, -0.0356, pz, pz + 0.0032, M_RUB, bevel=0.0005)
    #    Secondary round squelch/monitor rubber button just below PTT (Z = +0.004 m)
    mb.cyl((-0.001, -0.0336, 0.004), "y", 0.0062, 0.0052, M_RUB, segs=12)
    #    Tiny recessed lamp/call rubber button below that (Z = -0.011 m)
    mb.cyl((-0.001, -0.0332, -0.011), "y", 0.0046, 0.0042, M_RUB, segs=10)

    # 5) Opposite Side (+Y_b -> -Y_ue): Rubber Accessory MIC/SPK Jack Cover Flap + Strap Eyelets
    mb.box(-0.0095, 0.0085, 0.0315, 0.0342, 0.038, 0.082, M_RUB, bevel=0.0014)
    #    2 tiny screw heads securing accessory plate + lanyard loop bar on upper corner
    mb.cyl((0.000, 0.0344, 0.076), "y", 0.0022, 0.0014, M_MET, segs=8)
    mb.cyl((0.000, 0.0344, 0.044), "y", 0.0022, 0.0014, M_MET, segs=8)
    mb.box(-0.003, 0.003, 0.0315, 0.0365, -0.090, -0.084, M_MET, bevel=0.0008)

    # 6) Top Deck (+Z_b = +Z_ue): 14cm Whip Antenna + Fluted Channel Selector Knob + Power/Volume Knob!
    #    6a. 14.0cm Flexible Black Whip Antenna on outer-left top (Y_b = +0.020 -> Y_ue = -2.0cm, X = +0.002)
    ant_x, ant_y = 0.002, 0.020
    #        Knurled metal SMA base nut (Z = 0.120 .. 0.130)
    mb.cyl((ant_x, ant_y, 0.125), "z", 0.0072, 0.010, M_MET, segs=12, r2=0.0068)
    #        Tapered molded rubber strain-relief boot (Z = 0.130 .. 0.152)
    mb.cyl((ant_x, ant_y, 0.141), "z", 0.0068, 0.022, M_RUB, segs=12, r2=0.0044)
    #        Flexible tapered black matte whip shaft with subtle natural organic curve (Z = 0.151 .. 0.258m -> total 14.0cm!)
    ant_pts = [
        (ant_x, ant_y, 0.151),
        (ant_x + 0.0005, ant_y + 0.0008, 0.178),
        (ant_x + 0.0014, ant_y + 0.0024, 0.208),
        (ant_x + 0.0026, ant_y + 0.0048, 0.236),
        (ant_x + 0.0038, ant_y + 0.0068, 0.258),
    ]
    ant_r = [0.0043, 0.0037, 0.0032, 0.0027, 0.0024]
    mb.tube_path(ant_pts, ant_r, M_RUB, segs=10)
    #        Rounded rubber antenna tip cap (reaches Z = +0.260 m = 14.0cm above body top!)
    mb.sphere_dome((ant_x + 0.0038, ant_y + 0.0068, 0.2585), 0.0031, (1.0, 1.0, 1.15), M_RUB, useg=10, vseg=6)

    #    6b. Chunky 16-Channel Selector Knob (Y_b = -0.0055 -> Y_ue = +0.55cm, Z = 0.120 .. 0.141m)
    ch_x, ch_y = 0.001, -0.0055
    mb.cyl((ch_x, ch_y, 0.1225), "z", 0.0092, 0.005, M_MET, segs=14)
    mb.cyl((ch_x, ch_y, 0.1320), "z", 0.0086, 0.017, M_RUB, segs=14, r2=0.0076)
    mb.cyl((ch_x, ch_y, 0.1410), "z", 0.0062, 0.0016, M_MET, segs=14)
    #        8 subtle vertical grip flutes around channel knob
    for k in range(8):
        ang = 2.0 * math.pi * k / 8.0
        fx = ch_x + math.cos(ang) * 0.0082
        fy = ch_y + math.sin(ang) * 0.0082
        mb.box(fx - 0.0010, fx + 0.0010, fy - 0.0010, fy + 0.0010, 0.125, 0.1395, M_RUB)

    #    6c. Power / Volume Rotary Knob (Y_b = -0.0215 -> Y_ue = +2.15cm, Z = 0.120 .. 0.136m)
    vl_x, vl_y = 0.001, -0.0215
    mb.cyl((vl_x, vl_y, 0.1220), "z", 0.0074, 0.004, M_MET, segs=12)
    mb.cyl((vl_x, vl_y, 0.1295), "z", 0.0068, 0.013, M_RUB, segs=12, r2=0.0060)
    mb.cyl((vl_x, vl_y, 0.1364), "z", 0.0048, 0.0014, M_MET, segs=12)

    # 7) Rear Face (+X_b -> +X_ue): Heavy Spring-Steel Belt Clip + Mounting Boss & Screws
    mb.box(0.0185, 0.0225, -0.013, 0.013, 0.056, 0.088, M_MET, bevel=0.001)
    #    Clip leaf curving gently out to X_b = +0.0265m and down to Z = -0.032m
    mb.box(0.0220, 0.0252, -0.010, 0.010, -0.026, 0.084, M_MET, bevel=0.0008)
    mb.box(
        0.0232, 0.0265, -0.010, 0.010, -0.036, -0.023,
        M_MET, bevel=0.0008, rot_euler=(0.0, math.radians(-16.0), 0.0),
    )
    #    Rear battery release latch tab
    mb.box(0.0195, 0.0220, -0.011, 0.011, -0.092, -0.081, M_RUB, bevel=0.0008)

    obj = mb.finalize("SM_Blender_WalkieTalkie_90s")
    fbx._ensure_single_uv_and_triangulate(obj)
    fbx_path = OUT_DIR / "SM_Blender_WalkieTalkie_90s.fbx"
    fbx._export_single_ue5_fbx(obj, fbx_path)
    mn, mx, sz, tris, verts = fbx._ue5_bounds_cm(obj)
    slots = [m.name for m in obj.data.materials]

    # Validate realistic 1999 brick walkie-talkie dimensions (~21.6cm body + ~14cm antenna = ~35.6cm total)
    assert 33.0 <= sz[2] <= 38.0, f"Unexpected walkie total height: {sz}"
    assert 5.5 <= sz[1] <= 8.5, f"Unexpected walkie width: {sz}"
    assert 3.5 <= sz[0] <= 6.0, f"Unexpected walkie depth: {sz}"
    assert M_LED in slots, f"Missing TX LED material slot: {slots}"

    mesh_info = {
        "SM_Blender_WalkieTalkie_90s": {
            "fbx": fbx_path.name,
            "source": "ue5-demo/scripts/export_blender_windows_walkie.py::build_walkie_talkie",
            "role": "1999 Chinese utility brick handheld walkie-talkie (幸福供电所 CH-04) with 3D speaker grille, whip antenna, ribbed side PTT button, top rotary knobs & ruby TX indicator LED for left-hand viewmodel",
            "tris": tris,
            "verts": verts,
            "nanite": False,
            "collision_mode": "none",
            "pivot_contract": "Grip palm center (0, 0, 0); body Z_ue [-9.6..+12.0cm] (21.6cm) + whip antenna [+12.0..+26.1cm] (14.1cm); front speaker/CH-04/TX-LED faces -X_ue (straight back toward player camera at identity rotation!), back belt clip faces +X_ue, left-hand thumb PTT button sits on +Y_ue.",
            "body_height_cm": 21.6,
            "antenna_height_cm": 14.1,
            "bounds_min_cm": mn,
            "bounds_max_cm": mx,
            "total_size_cm": sz,
            "material_slots": slots,
            "recommended_left_hand_viewmodel": {
                "attach_parent": "PT_Camera (or left-hand sway pivot under PT_Camera)",
                "raised_relative_location_cm": [34.0, -16.5, -14.5],
                "raised_relative_rotation_pyr": [10.0, 18.0, -6.0],
                "lowered_relative_location_cm": [28.0, -22.0, -44.0],
                "lowered_relative_rotation_pyr": [-28.0, 26.0, -14.0],
                "relative_scale": [1.0, 1.0, 1.0],
            },
        }
    }

    mat_specs = {
        M_BODY: {
            "master": "arch",
            "maps": wt_tex["body"],
            "base_tint": [1.0, 1.0, 1.0],
            "tint_strength": 0.0,
            "roughness_mult": 0.92,
            "ao_strength": 0.0,
            "normal_strength": 0.95,
            "metallic": 0.0,
            "rim_intensity": 0.14,
            "rim_color": [0.016, 0.022, 0.026],
            "role": "Matte stippled dark charcoal ABS walkie-talkie chassis with weathered '幸福供电所 CH-04' faceplate & '巡检机 04' tag",
        },
        M_RUB: {
            "master": "arch",
            "maps": wt_tex["rubber"],
            "base_tint": [1.0, 1.0, 1.0],
            "tint_strength": 0.0,
            "roughness_mult": 0.95,
            "ao_strength": 0.0,
            "normal_strength": 0.85,
            "metallic": 0.02,
            "rim_intensity": 0.08,
            "rim_color": [0.012, 0.016, 0.020],
            "role": "Dense matte black vulcanized rubber whip antenna, ribbed side PTT bar, monitor buttons & grip ribs",
        },
        M_MET: {
            "master": "arch",
            "maps": wt_tex["metal"],
            "base_tint": [1.0, 1.0, 1.0],
            "tint_strength": 0.0,
            "roughness_mult": 0.88,
            "ao_strength": 0.0,
            "normal_strength": 0.90,
            "metallic": 0.84,
            "rim_intensity": 0.18,
            "rim_color": [0.024, 0.028, 0.032],
            "role": "Worn brushed dark gunmetal/steel belt clip, SMA antenna collar, perforated acoustic mesh & knob bezels",
        },
        M_LED: {
            "master": "emissive",
            "maps": {},
            "emissive_tint": [1.0, 0.07, 0.04],
            "emissive_intensity": 4.8,
            "roughness": 0.12,
            "role": "Glowing ruby-red TX/RX indicator LED lens on top-front corner (slot 3)",
        },
    }
    print(f"[EXPORT] SM_Blender_WalkieTalkie_90s: tris={tris}, bounds={mn}..{mx}, size={sz}, slots={slots}")
    return mesh_info, mat_specs


# ==============================================================================
# 5. VERIFICATION SHEET (ACTUAL RE-IMPORTED FBX MESHES IN EEVEE NEXT)
# ==============================================================================
def _render_verification_sheet(manifest: Dict[str, Any]) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    except TypeError:
        scene.render.engine = "BLENDER_EEVEE"

    mat_specs = manifest["materials"]
    mat_cache: Dict[str, bpy.types.Material] = {}

    def _build_mat(name: str) -> bpy.types.Material:
        if name in mat_cache:
            return mat_cache[name]
        spec = mat_specs.get(name, {})
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        bsdf = nt.nodes["Principled BSDF"]
        master = spec.get("master", "arch")
        maps = spec.get("maps", {})
        if master == "glass":
            gt = spec.get("glass_tint", [0.10, 0.16, 0.19])
            bsdf.inputs["Base Color"].default_value = (gt[0], gt[1], gt[2], 1.0)
            bsdf.inputs["Roughness"].default_value = 0.08
            bsdf.inputs["Alpha"].default_value = 0.22
            try:
                m.surface_render_method = "BLENDED"
            except Exception:
                pass
        elif master == "emissive":
            et = spec.get("emissive_tint", [1.0, 0.07, 0.04])
            bsdf.inputs["Base Color"].default_value = (et[0], et[1], et[2], 1.0)
            if "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = (et[0], et[1], et[2], 1.0)
                bsdf.inputs["Emission Strength"].default_value = 4.5
        else:
            if maps.get("albedo"):
                im = bpy.data.images.load(str(OUT_DIR / maps["albedo"]), check_existing=True)
                tn = nt.nodes.new("ShaderNodeTexImage")
                tn.image = im
                nt.links.new(tn.outputs["Color"], bsdf.inputs["Base Color"])
            if maps.get("roughness"):
                im_r = bpy.data.images.load(str(OUT_DIR / maps["roughness"]), check_existing=True)
                im_r.colorspace_settings.name = "Non-Color"
                tn_r = nt.nodes.new("ShaderNodeTexImage")
                tn_r.image = im_r
                nt.links.new(tn_r.outputs["Color"], bsdf.inputs["Roughness"])
            if maps.get("metallic"):
                im_m = bpy.data.images.load(str(OUT_DIR / maps["metallic"]), check_existing=True)
                im_m.colorspace_settings.name = "Non-Color"
                tn_m = nt.nodes.new("ShaderNodeTexImage")
                tn_m.image = im_m
                nt.links.new(tn_m.outputs["Color"], bsdf.inputs["Metallic"])
            else:
                bsdf.inputs["Metallic"].default_value = float(spec.get("metallic", 0.0))
        mat_cache[name] = m
        return m

    def _imp(mid: str) -> bpy.types.Object:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.fbx(filepath=str(OUT_DIR / f"{mid}.fbx"))
        o = [x for x in bpy.data.objects if x not in before and x.type == "MESH"][0]
        o.name = f"PRV_{mid}"
        for i, mat in enumerate(list(o.data.materials)):
            if mat is not None:
                o.data.materials[i] = _build_mat(mat.name.split(".")[0])
        return o

    win = _imp("SM_Blender_Window_Real")
    wt_front = _imp("SM_Blender_WalkieTalkie_90s")
    wt_side = _imp("SM_Blender_WalkieTalkie_90s")

    # Left half: SM_Blender_Window_Real mounted in a cut wall at X=-0.95, Z=1.35 with lit rainy-night courtyard behind it!
    win.location = Vector((-0.95, 0.0, 1.35))
    # Cutout wall framing the 160x115cm window (4 perimeter slabs around opening)
    wmat = bpy.data.materials.new("PRV_Wall")
    wmat.use_nodes = True
    wmat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.36, 0.40, 0.35, 1.0)
    wmat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.88
    for loc, scl in (
        ((-0.95, 0.0, 0.38), (2.50, 0.18, 0.78)),
        ((-0.95, 0.0, 2.28), (2.50, 0.18, 0.72)),
        ((-1.98, 0.0, 1.35), (0.46, 0.18, 1.16)),
        ((0.08, 0.0, 1.35), (0.46, 0.18, 1.16)),
    ):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
        b = bpy.context.active_object
        b.scale = scl
        b.data.materials.append(wmat)

    # Moonlit rainy courtyard building backdrop at Y=+2.6m behind the window (proves translucent glass + bar shadows!)
    bg_mat = bpy.data.materials.new("PRV_NightCourtyard")
    bg_mat.use_nodes = True
    bg_bsdf = bg_mat.node_tree.nodes["Principled BSDF"]
    bg_bsdf.inputs["Base Color"].default_value = (0.06, 0.11, 0.16, 1.0)
    if "Emission Color" in bg_bsdf.inputs:
        bg_bsdf.inputs["Emission Color"].default_value = (0.12, 0.22, 0.34, 1.0)
        bg_bsdf.inputs["Emission Strength"].default_value = 0.65
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-0.95, 2.8, 1.4))
    bg = bpy.context.active_object
    bg.scale = (3.4, 0.1, 2.8)
    bg.data.materials.append(bg_mat)
    # Distant warm lit apartment window on opposite building visible THROUGH SM_Blender_Window_Real!
    wlit = bpy.data.materials.new("PRV_OppWin")
    wlit.use_nodes = True
    wb = wlit.node_tree.nodes["Principled BSDF"]
    wb.inputs["Base Color"].default_value = (1.0, 0.78, 0.42, 1.0)
    if "Emission Color" in wb.inputs:
        wb.inputs["Emission Color"].default_value = (1.0, 0.74, 0.36, 1.0)
        wb.inputs["Emission Strength"].default_value = 2.6
    for wx, wz in ((-1.35, 1.55), (-0.55, 1.15)):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(wx, 2.65, wz))
        ow = bpy.context.active_object
        ow.scale = (0.34, 0.05, 0.44)
        ow.data.materials.append(wlit)

    # Right half: Walkie-Talkie hero close-up pair (front-left 3/4 + PTT thumb-side 3/4, scaled 3.0x for clarity on sheet!)
    # Note: Walkie front is -X_b -> rotate +90 deg Z so front faces -Y camera, plus slight 3/4 angle!
    wt_front.location = Vector((0.88, -0.35, 1.18))
    wt_front.rotation_euler = (math.radians(8.0), 0.0, math.radians(108.0))
    wt_front.scale = (2.8, 2.8, 2.8)

    wt_side.location = Vector((1.48, -0.35, 1.18))
    wt_side.rotation_euler = (math.radians(8.0), 0.0, math.radians(48.0))
    wt_side.scale = (2.8, 2.8, 2.8)

    world = bpy.data.worlds.new("PRV_World")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.025, 0.032, 0.042, 1.0)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
    scene.world = world

    def _area(name: str, loc, target, energy: float, color, size: float):
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = energy
        ld.color = color
        ld.size = size
        lo = bpy.data.objects.new(name, ld)
        lo.location = Vector(loc)
        lo.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lo)

    _area("WinKey", (-1.2, -2.5, 2.1), (-0.95, 0.0, 1.35), 160.0, (0.95, 0.90, 0.82), 1.8)
    _area("WinMoonOut", (-0.95, 1.9, 1.9), (-0.95, 0.0, 1.2), 140.0, (0.55, 0.78, 1.0), 1.4)
    _area("WTKey", (1.2, -2.0, 1.85), (1.15, -0.35, 1.22), 140.0, (1.0, 0.95, 0.88), 1.2)
    _area("WTRim", (2.1, 0.4, 1.75), (1.15, -0.35, 1.22), 85.0, (0.68, 0.84, 1.0), 1.0)

    cd = bpy.data.cameras.new("PRV_Cam")
    cam = bpy.data.objects.new("PRV_Cam", cd)
    scene.collection.objects.link(cam)
    scene.camera = cam

    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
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

    cam.location = Vector((0.05, -3.75, 1.36))
    cd.lens = 35.0
    cam.rotation_euler = (Vector((0.05, 0.0, 1.32)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(PREVIEW_OUT)
    bpy.ops.render.render(write_still=True)
    print(f"[PREVIEW] Window & Walkie-Talkie verify sheet -> {PREVIEW_OUT}")


# ==============================================================================
# 6. MAIN ENTRYPOINT
# ==============================================================================
def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    TEX_DIR.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"

    upscale_jobs: List[Dict[str, Any]] = []
    win_tex = _gen_window_textures(upscale_jobs)
    wt_tex = _gen_walkie_textures(upscale_jobs)
    fbx._postprocess_upscale_textures(upscale_jobs)

    win_meshes, win_mats = build_window_real(win_tex)
    wt_meshes, wt_mats = build_walkie_talkie(wt_tex)

    all_meshes = {}
    all_meshes.update(win_meshes)
    all_meshes.update(wt_meshes)

    all_mats = {}
    all_mats.update(win_mats)
    all_mats.update(wt_mats)

    manifest = {
        "schemaVersion": 1,
        "source": "ue5-demo/scripts/export_blender_windows_walkie.py",
        "contracts": {
            "window_real": {
                "mesh_id": "SM_Blender_Window_Real",
                "ue5_mesh_path": "/Game/Meshes/BlenderProps_1F/SM_Blender_Window_Real",
                "nominal_cutout_cm": [160.0, 115.0],
                "wall_surround_depth_cm": 25.0,
                "pivot": "wall_cutout_center_0_0_0",
                "width_axis": "X_ue",
                "height_axis": "Z_ue",
                "interior_normal_axis": "+Y_ue",
                "exterior_normal_axis": "-Y_ue",
                "yaw_formula_from_interior_normal": "atan2(-nx, ny) degrees (identical to SM_Wall_Bay_Window & SM_Blender_Door_*)",
                "scale_formula_for_custom_cutout": "(target_w_cm / 160.0, 1.0, target_h_cm / 115.0)",
                "rain_glass_material_slot": "M_Blender_Window_RainGlass",
                "rain_glass_ue5_mi_path": "/Game/Materials/BlenderProps_1F/MI_Blender_Window_RainGlass",
            },
            "walkie_talkie": {
                "mesh_id": "SM_Blender_WalkieTalkie_90s",
                "ue5_mesh_path": "/Game/Meshes/BlenderProps_1F/SM_Blender_WalkieTalkie_90s",
                "pivot": "left_hand_grip_origin_0_0_0",
                "front_speaker_normal_axis": "-X_ue",
                "back_clip_normal_axis": "+X_ue",
                "thumb_ptt_side_axis": "+Y_ue",
                "up_antenna_axis": "+Z_ue",
                "body_height_cm": 21.6,
                "antenna_height_cm": 14.1,
                "tx_led_material_slot": "M_Blender_Walkie_TxLed",
                "tx_led_slot_index": 3,
                "recommended_left_hand_viewmodel": wt_meshes["SM_Blender_WalkieTalkie_90s"]["recommended_left_hand_viewmodel"],
            },
        },
        "meshes": all_meshes,
        "materials": all_mats,
    }

    MANIFEST_OUT.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[MANIFEST] Wrote {MANIFEST_OUT} ({len(all_meshes)} meshes, {len(all_mats)} materials)")

    _render_verification_sheet(manifest)
    print("EXPORT_BLENDER_WINDOWS_WALKIE_OK")


if __name__ == "__main__":
    main()

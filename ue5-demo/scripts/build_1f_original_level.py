#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Xingfuli 404 (1999) — UE 5.9 Data-Driven 1F Architectural & World Builder.

Single Source of Truth:
  d:\\scare_game\\godot-client\\data\\singleplayer_floors.json  (floors[0], floorNumber == 1)

Coordinate Conversion Contract (Three.js RH Y-Up meters -> UE5 LH Z-Up centimeters):
  - three_to_ue(x_m, z_m, y_m=0.0) -> (X_cm, Y_cm, Z_cm):
      X_cm = -z_m * 100.0   (Three.js North -Z  -> UE5 Forward +X)
      Y_cm =  x_m * 100.0   (Three.js East  +X  -> UE5 Right   +Y)
      Z_cm =  y_m * 100.0   (Three.js Up    +Y  -> UE5 Up      +Z)
  - Handedness proof: At spawn=(0, 6.4, yaw=0), facing North (-Z_three / +X_ue),
    East (+X_three / +Y_ue) is on the player's RIGHT in BOTH Three.js (RH) and UE5 (LH).
    Zero mirroring: 101/102/Duty Office stay on the LEFT (-Y), Tool Room/Foyer Meter stay
    on the RIGHT (+Y), matching directional wall signs 100%.
  - Yaw conversion:
      * Camera / player / peek look yaw (Three.js 0 = North -Z -> UE5 0 deg = +X):
          three_yaw_to_ue_yaw(rad, is_object_rot_y=False) = normalize_deg(-degrees(rad))
      * Object front-normal rotY (Three.js local +Z = (sin r, cos r) -> UE5 (-cos r, sin r)):
          three_rot_y_to_ue_yaw(rad) = normalize_deg(180.0 - degrees(rad))
          three_rot_y_to_ue_normal(rad) = (-cos(rad), sin(rad), 0.0)
  - Vertical constants:
      FLOOR_HEIGHT_CM      =   0.0
      PLAYER_EYE_HEIGHT_CM = 160.0
      DOOR_CLEAR_WIDTH_CM  = 124.0
      DOOR_CLEAR_HEIGHT_CM = 238.0
      CEILING_HEIGHT_CM    = 320.0

Public API (callable from build_pt_demo.py / build_1f_mechanics.py):
  - load_original_1f_data() -> dict
  - generate_1f_sign_pngs(force=False) -> dict
  - ensure_1f_sign_assets(ctx) -> dict
  - populate_1f_original_world(ctx, world, bps, imported, sign_mis, ...) -> dict

Standalone CLI (zero GPU / zero Unreal Editor needed):
  python scripts/build_1f_original_level.py --generate-signs --self-test
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

try:
    import unreal  # type: ignore

    IN_UNREAL = True
except ImportError:
    unreal = None  # type: ignore
    IN_UNREAL = False


# ---------------------------------------------------------------------------
# Paths & Architectural Constants
# ---------------------------------------------------------------------------
SCRIPT_PATH = Path(__file__).resolve()
UE5_DEMO_DIR = Path(os.environ.get("PT_DEMO_PROJECT_DIR", str(SCRIPT_PATH.parent.parent))).resolve()
REPO_ROOT = UE5_DEMO_DIR.parent.resolve()
SINGLEPLAYER_FLOORS_PATH = UE5_DEMO_DIR / "Data" / "story_floors.json"
WALL_BRUSH_FONT_PATH = UE5_DEMO_DIR / "Data" / "fonts" / "WallPaintBrush.woff2"
SIGNS_RAW_DIR = UE5_DEMO_DIR / "RawAssets" / "Floor1F_Signs"
SIGNS_MANIFEST_PATH = SIGNS_RAW_DIR / "1F_signs_manifest.json"

SIGNS_TEX_DEST_DIR = "/Game/Textures/Floor1F_Signs"
SIGNS_MAT_DEST_DIR = "/Game/Materials/Floor1F_Signs"
MAT_MASTER_DIR = "/Game/Materials/Master"
MAT_INST_DIR = "/Game/Materials/Instances"
MAT_DECAL_DIR = "/Game/Materials/Decals"
MAT_DECAL_CN_DIR = "/Game/Materials/Decals_CN"
MESH_DEST_DIR = "/Game/Meshes"
PROP_MESH_DEST_DIR = "/Game/Meshes/Props"
PROP_MESH_ALT_DIR = "/Game/Props"

FLOOR_HEIGHT_CM = 0.0
CEILING_HEIGHT_CM = 320.0
PLAYER_EYE_HEIGHT_CM = 160.0
DOOR_CLEAR_WIDTH_CM = 124.0
DOOR_CLEAR_HEIGHT_CM = 238.0
DADO_HEIGHT_CM = 124.0
WALL_THICKNESS_CM = 18.0
MIN_CLEARANCE_CM = 110.0

# Hero Shot 1 framing inside the 28.8m Main Corridor looking West toward barred moonlit window:
# Shows locked Tool Room iron door + giant crimson brush wall sign (sign-1f-mid) on right foreground,
# open foyer T-junction on left, washroom & 101 doorways + red shoes + wet puddles + clutter midground,
# and cold cyan moonlight + distant Lin Suqiu patrol silhouette near West barred window!
HERO_CAMERA_1F: Dict[str, Any] = {
    "name": "Cam_01_1F_OriginalCorridor",
    "filename": "01_ue5_lumen_long_corridor.png",
    "location_cm": (-95.0, 465.0, 148.0),
    "target_cm": (28.0, -1420.0, 118.0),
    "focal_length_mm": 17.4,
    "aperture": 16.0,
    "focus_distance_cm": 680.0,
    "disable_dof": True,
}

SECONDARY_CAMERAS_1F: List[Dict[str, Any]] = [
    {
        "name": "Cam_02_MeterAndDoor101",
        "filename": "02_ue5_lumen_meter_door101.png",
        "location_cm": (-430.0, -70.0, 148.0),
        "target_cm": (-225.0, 195.0, 142.0),
        "focal_length_mm": 21.0,
        "aperture": 11.0,
        "focus_distance_cm": 260.0,
        "disable_dof": True,
    },
    {
        "name": "Cam_02_1F_FoyerEntry",
        "filename": "02_ue5_1f_foyer_entry.png",
        "location_cm": (-615.0, -14.0, 152.0),
        "target_cm": (147.0, -6.0, 148.0),
        "focal_length_mm": 18.5,
        "aperture": 8.0,
        "focus_distance_cm": 560.0,
        "disable_dof": False,
    },
    {
        "name": "Cam_03_1F_DutyOffice",
        "filename": "03_ue5_1f_duty_office.png",
        "location_cm": (355.0, -565.0, 146.0),
        "target_cm": (215.0, -960.0, 88.0),
        "focal_length_mm": 22.0,
        "aperture": 5.6,
        "focus_distance_cm": 420.0,
        "disable_dof": True,
    },
    {
        "name": "Cam_04_1F_RearBikeCorridor",
        "filename": "04_ue5_1f_rear_bike_corridor.png",
        "location_cm": (940.0, 360.0, 148.0),
        "target_cm": (1060.0, -960.0, 130.0),
        "focal_length_mm": 18.0,
        "aperture": 8.0,
        "focus_distance_cm": 680.0,
        "disable_dof": False,
    },
]

# Exterior wall IDs upgraded to high-detail Blender hero openings (zero gap, scale-matched to 320x320cm)
EXTERIOR_HERO_WALL_OVERRIDES: Dict[str, Dict[str, Any]] = {
    "wall-f1-5,7|5,8": {
        "mesh": "SM_Door_UnitGate_Sealed",
        "label": "Hero_1F_SouthUnitGate_Sealed",
        "interior_normal": (1.0, 0.0, 0.0),
        "center_cm": (-800.0, 0.0, 0.0),
    },
    "wall-f1-0,5|1,5": {
        "mesh": "SM_Wall_Bay_Window",
        "label": "Hero_1F_WestCorridorWindow",
        "interior_normal": (0.0, 1.0, 0.0),
        "center_cm": (0.0, -1440.0, 0.0),
    },
    "wall-f1-9,5|10,5": {
        "mesh": "SM_Wall_Bay_Window",
        "label": "Hero_1F_EastCorridorWindow",
        "interior_normal": (0.0, -1.0, 0.0),
        "center_cm": (0.0, 1440.0, 0.0),
    },
    "wall-f1-5,1|5,2": {
        "mesh": "SM_Wall_Bay_Window",
        "label": "Hero_1F_NorthRearWindow",
        "interior_normal": (-1.0, 0.0, 0.0),
        "center_cm": (1120.0, 0.0, 0.0),
    },
}

# Verified genuine exterior room walls (VOID on exterior side) pierced with REAL see-through windows
# + layered 1999 rainy-night courtyard/lightwell backdrops + shadow-casting exterior rain lights.
EXTERIOR_CUTOUT_WINDOWS_1F: Dict[str, Dict[str, Any]] = {
    "wall-f1-0,7|1,7": {
        "label": "RealWin_1F_102Storage",
        "interior_normal": (0.0, 1.0, 0.0),
        "win_width_cm": 160.0,
        "sill_z_cm": 110.0,
        "lintel_z_cm": 225.0,
        "is_lightwell": False,
        "backdrop_dist_cm": 520.0,
        "light_cd": 360.0,
        "light_radius_cm": 720.0,
    },
    "wall-f1-4,7|4,8": {
        "label": "RealWin_1F_DutyOffice",
        "interior_normal": (1.0, 0.0, 0.0),
        "win_width_cm": 160.0,
        "sill_z_cm": 110.0,
        "lintel_z_cm": 225.0,
        "is_lightwell": False,
        "backdrop_dist_cm": 520.0,
        "light_cd": 320.0,
        "light_radius_cm": 700.0,
    },
    "wall-f1-7,4|8,4": {
        "label": "RealWin_1F_ToolRoom",
        "interior_normal": (0.0, -1.0, 0.0),
        "win_width_cm": 148.0,
        "sill_z_cm": 112.0,
        "lintel_z_cm": 227.0,
        "is_lightwell": True,
        "backdrop_dist_cm": 255.0,
        "light_cd": 220.0,
        "light_radius_cm": 520.0,
    },
}


# ---------------------------------------------------------------------------
# Deterministic Coordinate Conversion Contract
# ---------------------------------------------------------------------------
def _normalize_deg(angle_deg: float) -> float:
    a = (float(angle_deg) + 180.0) % 360.0 - 180.0
    if a == -180.0:
        a = 180.0
    return round(a, 4)


def three_to_ue(x_m: float, z_m: float, y_m: float = 0.0) -> Tuple[float, float, float]:
    """
    Convert Three.js meters (x_m, z_m, y_m) -> UE5 centimeters (X_cm, Y_cm, Z_cm).
      X_cm = -z_m * 100.0  (North -Z -> Forward +X)
      Y_cm =  x_m * 100.0  (East  +X -> Right   +Y)
      Z_cm =  y_m * 100.0  (Up    +Y -> Up      +Z)
    """
    return (round(-float(z_m) * 100.0, 2), round(float(x_m) * 100.0, 2), round(float(y_m) * 100.0, 2))


def ue_to_three(x_cm: float, y_cm: float, z_cm: float = 0.0) -> Tuple[float, float, float]:
    """Inverse of three_to_ue: returns Three.js meters (x_m, z_m, y_m)."""
    return (round(float(y_cm) / 100.0, 4), round(-float(x_cm) / 100.0, 4), round(float(z_cm) / 100.0, 4))


def three_rot_y_to_ue_normal(rot_y_rad: float) -> Tuple[float, float, float]:
    """Convert Three.js object rotY (front = local +Z) into UE5 unit normal (NX, NY, 0)."""
    r = float(rot_y_rad)
    return (round(-math.cos(r), 6), round(math.sin(r), 6), 0.0)


def three_rot_y_to_ue_yaw(rot_y_rad: float) -> float:
    """Convert Three.js object rotY (front = local +Z) into UE5 front-facing Yaw (deg, +X front)."""
    return _normalize_deg(180.0 - math.degrees(float(rot_y_rad)))


def three_yaw_to_ue_yaw(three_yaw_rad: float, is_object_rot_y: bool = False) -> float:
    """
    Convert Three.js yaw (radians) -> UE5 Yaw (degrees).
      - is_object_rot_y=False (camera / spawn / peek yaw; Three.js 0 = North -Z -> UE5 0 deg = +X):
            yaw_ue = normalize_deg(-degrees(three_yaw_rad))
      - is_object_rot_y=True (object facing rotY; Three.js local +Z -> UE5 +X front):
            yaw_ue = normalize_deg(180.0 - degrees(three_yaw_rad))
    """
    if is_object_rot_y:
        return three_rot_y_to_ue_yaw(three_yaw_rad)
    return _normalize_deg(-math.degrees(float(three_yaw_rad)))


def _normal_to_blender_arch_yaw(nx: float, ny: float) -> float:
    """
    Compute UE5 Yaw for Blender-exported corridor hero meshes (SM_Wall_Bay_Window,
    SM_Door_UnitGate_Sealed, SM_Door_1999_Security, SM_Exterior_Building_Facade)
    whose interior front normal is local +Y_ue.
    """
    return _normalize_deg(math.degrees(math.atan2(-float(nx), float(ny))))


def _look_at_pyr(loc: Sequence[float], target: Sequence[float]) -> Tuple[float, float, float]:
    dx = float(target[0]) - float(loc[0])
    dy = float(target[1]) - float(loc[1])
    dz = float(target[2]) - float(loc[2])
    horiz = math.hypot(dx, dy)
    yaw = _normalize_deg(math.degrees(math.atan2(dy, dx)))
    pitch = round(math.degrees(math.atan2(dz, max(horiz, 1e-4))), 4)
    return (pitch, yaw, 0.0)


# ---------------------------------------------------------------------------
# Sign & Door Plaque Definitions + Pillow Generator
# ---------------------------------------------------------------------------
SIGN_RENDERER_VERSION = "v2_nav_contrast"

SIGN_ASSET_SPECS: List[Dict[str, Any]] = [
    # 4 Giant Corridor Brush-Paint Signs (3 from 1F.signs + 1F West Link turn landmark)
    {
        "asset_id": "Sign_1F_Entry",
        "anchor_id": "sign-1f-entry",
        "kind": "brush_sign",
        "filename": "Sign_1F_Entry.png",
        "headline": "1F 幸福里四号楼",
        "subtext": "传达室 · 门厅表 · 主廊 →",
        "style": "entry_crimson",
        "size_px": (1600, 720),
        "dims_cm": (188.0, 84.0),
        "seed": 101,
    },
    {
        "asset_id": "Sign_1F_Mid",
        "anchor_id": "sign-1f-mid",
        "kind": "brush_sign",
        "filename": "Sign_1F_Mid.png",
        "headline": "← 101 室 · 102 杂物间",
        "subtext": "← 公共水房 · 物业工具房 →",
        "style": "directional_crimson",
        "size_px": (1760, 760),
        "dims_cm": (214.0, 92.0),
        "seed": 102,
    },
    {
        "asset_id": "Sign_1F_Rear",
        "anchor_id": "sign-1f-rear",
        "kind": "brush_sign",
        "filename": "Sign_1F_Rear.png",
        "headline": "← 西连廊 · 102 杂物间",
        "subtext": "水房后门 · 东段回廊 →",
        "style": "directional_crimson",
        "size_px": (1720, 740),
        "dims_cm": (204.0, 88.0),
        "seed": 103,
    },
    {
        "asset_id": "Sign_1F_WestCorner",
        "anchor_id": "sign-1f-west-corner",
        "kind": "brush_sign",
        "filename": "Sign_1F_WestCorner.png",
        "headline": "西连廊转角 · 1F",
        "subtext": "← 102 杂物间 · 101 · 门厅",
        "style": "directional_crimson",
        "size_px": (1720, 740),
        "dims_cm": (192.0, 84.0),
        "seed": 104,
    },
    # 7 Pushable Room Door Enamel Plaques (1:1 with 1F.doors plaqueCode)
    {
        "asset_id": "Plaque_Door_Duty",
        "anchor_id": "door-1f-duty",
        "kind": "door_plaque",
        "filename": "Plaque_Door_Duty.png",
        "label": "传达室",
        "sublabel": "值班 · 1F",
        "variant": "green_enamel",
        "size_px": (768, 384),
        "dims_cm": (40.0, 20.0),
        "seed": 201,
    },
    {
        "asset_id": "Plaque_Door_101",
        "anchor_id": "door-1f-101",
        "kind": "door_plaque",
        "filename": "Plaque_Door_101.png",
        "label": "101 室",
        "sublabel": "幸福里四号楼",
        "variant": "green_enamel",
        "size_px": (768, 384),
        "dims_cm": (40.0, 20.0),
        "seed": 202,
    },
    {
        "asset_id": "Plaque_Door_101Inner",
        "anchor_id": "door-1f-101-inner",
        "kind": "door_plaque",
        "filename": "Plaque_Door_101Inner.png",
        "label": "里屋",
        "sublabel": "101 · 卧室",
        "variant": "green_enamel",
        "size_px": (768, 384),
        "dims_cm": (36.0, 18.0),
        "seed": 203,
    },
    {
        "asset_id": "Plaque_Door_102",
        "anchor_id": "door-1f-102",
        "kind": "door_plaque",
        "filename": "Plaque_Door_102.png",
        "label": "102 杂物间",
        "sublabel": "物业杂物 · 1F",
        "variant": "teal_enamel_hi",
        "size_px": (768, 384),
        "dims_cm": (42.0, 21.0),
        "seed": 204,
    },
    {
        "asset_id": "Plaque_Door_WashS",
        "anchor_id": "door-1f-wash-s",
        "kind": "door_plaque",
        "filename": "Plaque_Door_WashS.png",
        "label": "公共水房",
        "sublabel": "节约用水",
        "variant": "green_enamel",
        "size_px": (768, 384),
        "dims_cm": (40.0, 20.0),
        "seed": 205,
    },
    {
        "asset_id": "Plaque_Door_WashN",
        "anchor_id": "door-1f-wash-n",
        "kind": "door_plaque",
        "filename": "Plaque_Door_WashN.png",
        "label": "水房后门",
        "sublabel": "通往后院",
        "variant": "green_enamel",
        "size_px": (768, 384),
        "dims_cm": (40.0, 20.0),
        "seed": 206,
    },
    {
        "asset_id": "Plaque_Door_Tool",
        "anchor_id": "door-1f-tool",
        "kind": "door_plaque",
        "filename": "Plaque_Door_Tool.png",
        "label": "工具房",
        "sublabel": "物业重地 · 闲人免进",
        "variant": "crimson_industrial",
        "size_px": (768, 384),
        "dims_cm": (42.0, 21.0),
        "seed": 207,
    },
    # 6 Resident Door Enamel Plaques (101-104 + 105-106 covering all 4 knockable 1F resident doors 103..106)
    {
        "asset_id": "Plaque_Res_101",
        "anchor_id": "res-101",
        "kind": "resident_plaque",
        "filename": "Plaque_Res_101.png",
        "unit_code": "101",
        "size_px": (768, 480),
        "dims_cm": (26.0, 16.25),
        "seed": 301,
    },
    {
        "asset_id": "Plaque_Res_102",
        "anchor_id": "res-102",
        "kind": "resident_plaque",
        "filename": "Plaque_Res_102.png",
        "unit_code": "102",
        "size_px": (768, 480),
        "dims_cm": (26.0, 16.25),
        "seed": 302,
    },
    {
        "asset_id": "Plaque_Res_103",
        "anchor_id": "res-f1-03",
        "kind": "resident_plaque",
        "filename": "Plaque_Res_103.png",
        "unit_code": "103",
        "size_px": (768, 480),
        "dims_cm": (26.0, 16.25),
        "seed": 303,
    },
    {
        "asset_id": "Plaque_Res_104",
        "anchor_id": "res-f1-04",
        "kind": "resident_plaque",
        "filename": "Plaque_Res_104.png",
        "unit_code": "104",
        "size_px": (768, 480),
        "dims_cm": (26.0, 16.25),
        "seed": 304,
    },
    {
        "asset_id": "Plaque_Res_105",
        "anchor_id": "res-f1-05",
        "kind": "resident_plaque",
        "filename": "Plaque_Res_105.png",
        "unit_code": "105",
        "size_px": (768, 480),
        "dims_cm": (26.0, 16.25),
        "seed": 305,
    },
    {
        "asset_id": "Plaque_Res_106",
        "anchor_id": "res-f1-06",
        "kind": "resident_plaque",
        "filename": "Plaque_Res_106.png",
        "unit_code": "106",
        "size_px": (768, 480),
        "dims_cm": (26.0, 16.25),
        "seed": 306,
    },
]


def _pick_font(candidates: Sequence[str], size: int) -> Any:
    from PIL import ImageFont  # type: ignore

    win_fonts = Path(os.environ.get("WINDIR", r"C:\Windows")) / "Fonts"
    for cand in candidates:
        p = Path(cand)
        if not p.is_file():
            p = win_fonts / cand
        if p.is_file():
            try:
                return ImageFont.truetype(str(p), size)
            except Exception:
                continue
    return ImageFont.load_default()


def _fbm_2d(h: int, w: int, seed: int, octaves: int = 4, base_freq: int = 6) -> Any:
    import numpy as np  # type: ignore

    rng = np.random.default_rng(seed)
    acc = np.zeros((h, w), dtype=np.float32)
    amp = 1.0
    amp_sum = 0.0
    for oct_idx in range(octaves):
        freq = base_freq * (2 ** oct_idx)
        gh = max(2, freq)
        gw = max(2, max(2, int(round(freq * (w / max(h, 1))))))
        grid = rng.random((gh, gw), dtype=np.float32)
        ys = np.linspace(0, gh - 1, h, dtype=np.float32)
        xs = np.linspace(0, gw - 1, w, dtype=np.float32)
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
        amp_sum += amp
        amp *= 0.52
    return acc / max(amp_sum, 1e-5)


def _draw_brush_line_with_symbols(
    draw: Any,
    text: str,
    center_x: int,
    center_y: int,
    brush_font: Any,
    symbol_font: Any,
    fill: Tuple[int, int, int, int],
    brush_size: int,
    letter_spacing: int = 8,
) -> Tuple[int, int, int, int]:
    """
    Draw a Chinese brush-paint text line using WallPaintBrush.woff2 for all CJK/alphanumeric glyphs,
    while drawing authentic hand-brushed arrows (<- / ->) and middle dot (·) directly as thick
    calligraphic strokes so ZERO missing-glyph tofu boxes ever appear!
    Returns bounding box (x0, y0, x1, y1).
    """
    # Measure each token
    tokens: List[Tuple[str, int, int]] = []
    for ch in text:
        if ch in ("←", "→"):
            w = int(brush_size * 0.92)
            h = int(brush_size * 0.56)
            tokens.append((ch, w, h))
        elif ch == "↑":
            w = int(brush_size * 0.58)
            h = int(brush_size * 0.90)
            tokens.append((ch, w, h))
        elif ch == "·":
            w = int(brush_size * 0.34)
            h = int(brush_size * 0.34)
            tokens.append((ch, w, h))
        elif ch == " ":
            tokens.append((ch, int(brush_size * 0.24), brush_size))
        else:
            f = brush_font
            bb = draw.textbbox((0, 0), ch, font=f)
            tw = max(12, bb[2] - bb[0])
            th = max(12, bb[3] - bb[1])
            tokens.append((ch, tw, th))

    total_w = sum(t[1] for t in tokens) + letter_spacing * max(0, len(tokens) - 1)
    cur_x = int(center_x - total_w // 2)
    min_x, min_y = cur_x, center_y - brush_size
    max_x, max_y = cur_x + total_w, center_y + brush_size

    for ch, tw, _th in tokens:
        if ch == " ":
            cur_x += tw + letter_spacing
            continue
        if ch == "·":
            r = max(6, int(brush_size * 0.085))
            cx = cur_x + tw // 2
            cy = center_y + int(brush_size * 0.02)
            draw.ellipse([cx - r, cy - r, cx + r + 2, cy + r], fill=fill)
            cur_x += tw + letter_spacing
            continue
        if ch == "↑":
            cx = cur_x + tw // 2
            shaft_w = max(9, int(brush_size * 0.10))
            y0 = center_y - int(brush_size * 0.42)
            y1 = center_y + int(brush_size * 0.42)
            head_h = int((y1 - y0) * 0.42)
            head_w = int(brush_size * 0.24)
            draw.polygon(
                [
                    (cx, y0),
                    (cx - head_w, y0 + head_h),
                    (cx - shaft_w // 2, y0 + head_h - 4),
                    (cx - shaft_w // 2 - 2, y1),
                    (cx + shaft_w // 2 + 1, y1 - 4),
                    (cx + shaft_w // 2, y0 + head_h - 4),
                    (cx + head_w, y0 + head_h + 2),
                ],
                fill=fill,
            )
            cur_x += tw + letter_spacing
            continue
        if ch in ("←", "→"):
            # Hand-brushed tapered arrow matching Zhi Mang Xing brush weight
            cy = center_y + int(brush_size * 0.02)
            shaft_w = max(9, int(brush_size * 0.10))
            head_len = int(tw * 0.42)
            head_h = int(brush_size * 0.24)
            x0 = cur_x + 4
            x1 = cur_x + tw - 4
            if ch == "←":
                draw.polygon(
                    [
                        (x0, cy),
                        (x0 + head_len, cy - head_h),
                        (x0 + head_len - 4, cy - shaft_w // 2),
                        (x1, cy - shaft_w // 2 - 2),
                        (x1 - 4, cy + shaft_w // 2 + 1),
                        (x0 + head_len - 4, cy + shaft_w // 2),
                        (x0 + head_len + 2, cy + head_h),
                    ],
                    fill=fill,
                )
            else:
                draw.polygon(
                    [
                        (x1, cy),
                        (x1 - head_len, cy - head_h),
                        (x1 - head_len + 4, cy - shaft_w // 2),
                        (x0, cy - shaft_w // 2 - 2),
                        (x0 + 4, cy + shaft_w // 2 + 1),
                        (x1 - head_len + 4, cy + shaft_w // 2),
                        (x1 - head_len - 2, cy + head_h),
                    ],
                    fill=fill,
                )
            cur_x += tw + letter_spacing
            continue

        # Standard CJK / ASCII glyph in WallPaintBrush.woff2
        bb = draw.textbbox((0, 0), ch, font=brush_font)
        gw = bb[2] - bb[0]
        gh = bb[3] - bb[1]
        gx = cur_x - bb[0] + (tw - gw) // 2
        gy = center_y - gh // 2 - bb[1]
        # Slight hand-painted double-pass fullness (gives authentic coarse bristle thickness)
        draw.text((gx, gy), ch, fill=fill, font=brush_font)
        draw.text((gx + 2, gy + 1), ch, fill=fill, font=brush_font)
        cur_x += tw + letter_spacing

    return (min_x, min_y, max_x, max_y)


def _render_brush_wall_sign(spec: Dict[str, Any], out_path: Path) -> Tuple[int, int]:
    """
    Generate transparent RGBA 1999 hand-painted wall brush sign directly onto damp lime plaster:
      - Zero soft drop-shadow halo (stays razor-sharp under UE5 BLEND_MASKED & 540p Bayer dithering!)
      - Deep aged crimson oil-paint headline (WallPaintBrush.woff2) with subtle organic brush drips
        from the calligraphy characters themselves
      - High-contrast dark ink-umber / dried-crimson weathered subtext legible against pale plaster
    """
    import numpy as np  # type: ignore
    from PIL import Image, ImageDraw  # type: ignore

    W, H = spec["size_px"]
    seed = int(spec.get("seed", 101))
    rng = np.random.default_rng(seed)

    brush_candidates = [str(WALL_BRUSH_FONT_PATH), "STXINGKA.TTF", "SIMLI.TTF", "simhei.ttf"]
    sym_candidates = ["simhei.ttf", "msyhbd.ttc"]

    headline = str(spec["headline"])
    subtext = str(spec["subtext"])
    head_size = 204 if len(headline) <= 9 else (178 if len(headline) <= 12 else 156)
    sub_size = 116 if len(subtext) <= 13 else 100

    # Auto-clamp brush font sizes so directional arrows never clip PNG side margins
    probe_dr = ImageDraw.Draw(Image.new("RGBA", (W, H), (0, 0, 0, 0)))

    def _measure_brush_width(txt: str, sz: int, spc: int) -> Tuple[Any, int]:
        f = _pick_font(brush_candidates, sz)
        tot = 0
        for idx_c, ch in enumerate(txt):
            if ch in ("←", "→"):
                tot += int(sz * 0.92)
            elif ch == "↑":
                tot += int(sz * 0.58)
            elif ch == "·":
                tot += int(sz * 0.34)
            elif ch == " ":
                tot += int(sz * 0.24)
            else:
                bb = probe_dr.textbbox((0, 0), ch, font=f)
                tot += max(12, bb[2] - bb[0])
            if idx_c > 0:
                tot += spc
        return f, tot

    head_spacing = 12
    f_head, hw_est = _measure_brush_width(headline, head_size, head_spacing)
    while hw_est > int(W * 0.90) and head_size > 110:
        head_size -= 10
        head_spacing = max(6, head_spacing - 1)
        f_head, hw_est = _measure_brush_width(headline, head_size, head_spacing)

    sub_spacing = 9
    f_sub, sw_est = _measure_brush_width(subtext, sub_size, sub_spacing)
    while sw_est > int(W * 0.90) and sub_size > 74:
        sub_size -= 8
        sub_spacing = max(5, sub_spacing - 1)
        f_sub, sw_est = _measure_brush_width(subtext, sub_size, sub_spacing)

    f_sym = _pick_font(sym_candidates, sub_size)

    # Layer 1: Primary crimson-rust headline drawn on its own buffer so drips originate from real brush strokes
    head_im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    hdr = ImageDraw.Draw(head_im)
    crimson = (144, 22, 20, 255)
    _draw_brush_line_with_symbols(
        hdr, headline, W // 2, int(H * 0.31), f_head, f_sym, crimson, head_size, letter_spacing=head_spacing
    )
    # Reinforce brush body thickness slightly for crisp masked cutouts at distance
    _draw_brush_line_with_symbols(
        hdr, headline, W // 2 + 2, int(H * 0.31) + 2, f_head, f_sym, crimson, head_size, letter_spacing=head_spacing
    )

    # Layer 2: Subtle organic paint drips originating from heavy strokes of the headline characters
    head_arr = np.asarray(head_im, dtype=np.uint8)
    drip_im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ddr = ImageDraw.Draw(drip_im)
    head_mask = head_arr[:, :, 3] > 200
    cand_cols = np.where(head_mask.any(axis=0))[0]
    if len(cand_cols) > 40:
        # Spread 9 natural drips spaced across the headline width
        chosen = rng.choice(cand_cols, size=min(9, len(cand_cols)), replace=False)
        for cx in chosen:
            ys = np.where(head_mask[:, cx])[0]
            if len(ys) < 12:
                continue
            y_start = int(ys[-1])
            drip_len = int(rng.integers(24, 78))
            drip_w = float(rng.uniform(3.0, 5.4))
            y_end = min(int(H * 0.56), y_start + drip_len)
            wiggle = float(rng.uniform(-2.5, 2.5))
            mid_y = (y_start + y_end) * 0.55
            ddr.polygon(
                [
                    (cx - drip_w, y_start - 4),
                    (cx + drip_w, y_start - 4),
                    (cx + wiggle + drip_w * 0.55, mid_y),
                    (cx + wiggle * 1.2 + drip_w * 0.42, y_end - 5),
                    (cx + wiggle * 1.2, y_end),
                    (cx + wiggle * 1.2 - drip_w * 0.42, y_end - 5),
                    (cx + wiggle - drip_w * 0.55, mid_y),
                ],
                fill=(124, 18, 16, 245),
            )
            ddr.ellipse(
                [
                    cx + wiggle * 1.2 - drip_w * 0.72,
                    y_end - drip_w * 1.0,
                    cx + wiggle * 1.2 + drip_w * 0.72,
                    y_end + drip_w * 0.45,
                ],
                fill=(112, 16, 14, 248),
            )

    # Layer 3: Raw hand-brushed divider bar + bold weathered charcoal-crimson subtext (high contrast on plaster!)
    sub_im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sdr = ImageDraw.Draw(sub_im)
    rule_y = int(H * 0.565)
    rule_x0 = int(W * 0.08)
    rule_x1 = int(W * 0.92)
    pts_top: List[Tuple[float, float]] = []
    pts_bot: List[Tuple[float, float]] = []
    steps = 36
    for i in range(steps + 1):
        t = i / steps
        x = rule_x0 + (rule_x1 - rule_x0) * t
        taper = math.sin(t * math.pi) ** 0.35
        half_h = (6.0 + float(rng.uniform(-1.8, 2.4))) * taper
        wobble = float(rng.uniform(-2.6, 2.6))
        pts_top.append((x, rule_y + wobble - half_h))
        pts_bot.append((x, rule_y + wobble + half_h))
    sdr.polygon(pts_top + list(reversed(pts_bot)), fill=(128, 20, 18, 250))

    # Rich dark charcoal-sepia ink (reads crisply against damp pale yellowish plaster & survives 540p!)
    ink_dark = (34, 24, 20, 255)
    _draw_brush_line_with_symbols(
        sdr, subtext, W // 2, int(H * 0.74), f_sub, f_sym, ink_dark, sub_size, letter_spacing=sub_spacing
    )
    _draw_brush_line_with_symbols(
        sdr, subtext, W // 2 + 2, int(H * 0.74) + 1, f_sub, f_sym, ink_dark, sub_size, letter_spacing=sub_spacing
    )

    comp = Image.alpha_composite(drip_im, head_im)
    comp = Image.alpha_composite(comp, sub_im)

    # Subtle authentic dry-brush texture modulation (keeps high alpha > 140 on strokes for clean masked edges)
    arr = np.asarray(comp, dtype=np.float32)
    n_coarse = _fbm_2d(H, W, seed=seed + 13, octaves=4, base_freq=10)
    n_fine = _fbm_2d(H, W, seed=seed + 41, octaves=4, base_freq=34)
    bristle = _fbm_2d(H, max(16, W // 6), seed=seed + 77, octaves=3, base_freq=18)
    bristle_full = np.repeat(bristle, int(math.ceil(W / bristle.shape[1])), axis=1)[:, :W]

    tone_mod = 0.80 + 0.28 * n_coarse
    arr[:, :, :3] = np.clip(arr[:, :, :3] * tone_mod[:, :, None], 0, 255)

    # Localized dry-brush flaking voids without eroding core readability
    peel = np.clip((n_fine * 0.65 + bristle_full * 0.35 - 0.73) * 4.5, 0.0, 0.85)
    arr[:, :, 3] = np.where(arr[:, :, 3] > 30, np.clip(arr[:, :, 3] * (1.0 - peel * 0.65), 0, 255), 0)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr.astype(np.uint8), mode="RGBA").save(out_path, compress_level=4)
    return (W, H)


def _render_door_enamel_plaque(spec: Dict[str, Any], out_path: Path) -> Tuple[int, int]:
    """Generate authentic 1999 baked-enamel Chinese room door plaque (768x384 RGBA)."""
    import numpy as np  # type: ignore
    from PIL import Image, ImageDraw, ImageFilter  # type: ignore

    W, H = spec["size_px"]
    seed = int(spec.get("seed", 201))
    variant = str(spec.get("variant", "green_enamel"))
    label = str(spec["label"])
    sublabel = str(spec.get("sublabel", "幸福里四号楼"))

    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)

    pad = 18
    if variant == "crimson_industrial":
        bg_col = (102, 24, 22, 255)
        rim_col = (242, 232, 210, 250)
        text_col = (252, 248, 236, 255)
        sub_col = (232, 226, 210, 242)
    elif variant == "teal_enamel_hi":
        # High-contrast 1999 institutional deep-teal vitreous enamel (102 杂物间 / 601 室 key landmarks)
        bg_col = (16, 76, 66, 255)
        rim_col = (246, 244, 234, 255)
        text_col = (255, 252, 244, 255)
        sub_col = (234, 238, 226, 246)
    else:
        bg_col = (22, 72, 48, 255)
        rim_col = (238, 234, 222, 250)
        text_col = (248, 245, 234, 255)
        sub_col = (228, 224, 212, 240)

    dr.rounded_rectangle([pad, pad, W - pad, H - pad], radius=32, fill=bg_col)
    dr.rounded_rectangle([pad + 12, pad + 12, W - pad - 12, H - pad - 12], radius=24, outline=rim_col, width=8)
    dr.rounded_rectangle(
        [pad + 26, pad + 26, W - pad - 26, H - pad - 26], radius=16, outline=(rim_col[0], rim_col[1], rim_col[2], 195), width=3
    )

    main_size = 134 if len(label) <= 3 else (112 if len(label) <= 4 else 98)
    f_main = _pick_font(["simhei.ttf", "msyhbd.ttc", "STXINGKA.TTF"], main_size)
    # Clamp main label width cleanly inside mounting screw holes (x in [pad+78 .. W-pad-78])
    max_label_w = W - 2 * (pad + 78)
    mb = dr.textbbox((0, 0), label, font=f_main)
    while (mb[2] - mb[0]) > max_label_w and main_size > 62:
        main_size -= 6
        f_main = _pick_font(["simhei.ttf", "msyhbd.ttc", "STXINGKA.TTF"], main_size)
        mb = dr.textbbox((0, 0), label, font=f_main)
    f_sub = _pick_font(["simsun.ttc", "simhei.ttf"], 38)

    sb = dr.textbbox((0, 0), sublabel, font=f_sub)
    sw = sb[2] - sb[0]
    dr.text(((W - sw) // 2 - sb[0], 56 - sb[1]), sublabel, fill=sub_col, font=f_sub)

    mw, mh = mb[2] - mb[0], mb[3] - mb[1]
    dr.text(((W - mw) // 2 - mb[0], 124 + (200 - mh) // 2 - mb[1]), label, fill=text_col, font=f_main)

    # Rusted mounting screw holes & rust drip streaks
    drip = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ddr = ImageDraw.Draw(drip)
    for hx in (pad + 46, W - pad - 46):
        hy = H // 2
        ddr.polygon([(hx - 7, hy + 8), (hx + 7, hy + 8), (hx + 2, hy + 82), (hx - 4, hy + 90)], fill=(110, 44, 18, 145))
        ddr.ellipse([hx - 18, hy - 18, hx + 18, hy + 18], fill=(92, 40, 20, 165))
    drip = drip.filter(ImageFilter.GaussianBlur(radius=4))
    im = Image.alpha_composite(im, drip)
    dr = ImageDraw.Draw(im)
    for hx in (pad + 46, W - pad - 46):
        hy = H // 2
        dr.ellipse([hx - 12, hy - 12, hx + 12, hy + 12], fill=(64, 34, 20, 255))
        dr.ellipse([hx - 6, hy - 6, hx + 6, hy + 6], fill=(20, 14, 12, 255))

    # Realistic edge enamel chipping + lighter grime for dark-corridor flashlight legibility
    arr = np.asarray(im, dtype=np.float32)
    n1 = _fbm_2d(H, W, seed=seed, octaves=4, base_freq=8)
    n2 = _fbm_2d(H, W, seed=seed + 29, octaves=4, base_freq=22)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    xx /= W
    yy /= H
    edge_dist = np.minimum(np.minimum(xx, 1.0 - xx), np.minimum(yy, 1.0 - yy))
    chip = np.clip((n2 - 0.69) * 6.4 * (0.24 + np.clip((0.14 - edge_dist) / 0.14, 0.0, 1.0) * 1.6), 0.0, 1.0)
    inside = arr[:, :, 3] > 20
    grime_base = 0.90 if variant == "teal_enamel_hi" else 0.86
    arr[:, :, :3] = np.clip(arr[:, :, :3] * (grime_base + 0.18 * n1[:, :, None]), 0.0, 255.0)
    arr[:, :, 0] = np.where(inside, arr[:, :, 0] * (1.0 - chip) + (78 + n1 * 26) * chip, 0)
    arr[:, :, 1] = np.where(inside, arr[:, :, 1] * (1.0 - chip) + (42 + n1 * 16) * chip, 0)
    arr[:, :, 2] = np.where(inside, arr[:, :, 2] * (1.0 - chip) + (28 + n1 * 12) * chip, 0)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr.astype(np.uint8), mode="RGBA").save(out_path, compress_level=4)
    return (W, H)


def _render_resident_door_plaque(spec: Dict[str, Any], out_path: Path) -> Tuple[int, int]:
    """Generate authentic 1999 dark-green & white vitreous enamel resident door plaque (768x480 RGBA)."""
    import numpy as np  # type: ignore
    from PIL import Image, ImageDraw, ImageFilter  # type: ignore

    W, H = spec["size_px"]
    seed = int(spec.get("seed", 301))
    unit_code = str(spec["unit_code"])

    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)

    pad = 22
    dr.rounded_rectangle([pad, pad, W - pad, H - pad], radius=38, fill=(24, 72, 48, 255))
    dr.rounded_rectangle([pad + 14, pad + 14, W - pad - 14, H - pad - 14], radius=28, outline=(228, 224, 212, 245), width=9)
    dr.rounded_rectangle([pad + 30, pad + 30, W - pad - 30, H - pad - 30], radius=18, outline=(218, 214, 200, 185), width=3)

    f_hdr = _pick_font(["simsun.ttc", "simhei.ttf"], 42)
    f_num = _pick_font(["simhei.ttf", "msyhbd.ttc"], 226)
    hdr_text = "幸福里 · 四号楼"
    hb = dr.textbbox((0, 0), hdr_text, font=f_hdr)
    hw = hb[2] - hb[0]
    dr.text(((W - hw) // 2 - hb[0], 70 - hb[1]), hdr_text, fill=(224, 220, 206, 245), font=f_hdr)

    nb = dr.textbbox((0, 0), unit_code, font=f_num)
    nw, nh = nb[2] - nb[0], nb[3] - nb[1]
    dr.text(((W - nw) // 2 - nb[0], 162 + (220 - nh) // 2 - nb[1]), unit_code, fill=(240, 236, 222, 255), font=f_num)

    drip = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ddr = ImageDraw.Draw(drip)
    for hx in (pad + 48, W - pad - 48):
        hy = H // 2
        ddr.polygon([(hx - 7, hy + 8), (hx + 7, hy + 8), (hx + 2, hy + 88), (hx - 4, hy + 96)], fill=(112, 46, 20, 145))
        ddr.ellipse([hx - 18, hy - 18, hx + 18, hy + 18], fill=(96, 44, 22, 165))
    drip = drip.filter(ImageFilter.GaussianBlur(radius=5))
    im = Image.alpha_composite(im, drip)
    dr = ImageDraw.Draw(im)
    for hx in (pad + 48, W - pad - 48):
        hy = H // 2
        dr.ellipse([hx - 13, hy - 13, hx + 13, hy + 13], fill=(64, 34, 20, 255))
        dr.ellipse([hx - 7, hy - 7, hx + 7, hy + 7], fill=(22, 16, 14, 255))

    arr = np.asarray(im, dtype=np.float32)
    n1 = _fbm_2d(H, W, seed=seed, octaves=4, base_freq=9)
    n2 = _fbm_2d(H, W, seed=seed + 37, octaves=4, base_freq=24)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    xx /= W
    yy /= H
    edge_dist = np.minimum(np.minimum(xx, 1.0 - xx), np.minimum(yy, 1.0 - yy))
    chip = np.clip((n2 - 0.68) * 7.2 * (0.28 + np.clip((0.14 - edge_dist) / 0.14, 0.0, 1.0) * 1.8), 0.0, 1.0)
    inside = arr[:, :, 3] > 20
    arr[:, :, :3] *= (0.82 + 0.24 * n1[:, :, None])
    arr[:, :, 0] = np.where(inside, arr[:, :, 0] * (1.0 - chip) + (78 + n1 * 28) * chip, 0)
    arr[:, :, 1] = np.where(inside, arr[:, :, 1] * (1.0 - chip) + (42 + n1 * 18) * chip, 0)
    arr[:, :, 2] = np.where(inside, arr[:, :, 2] * (1.0 - chip) + (28 + n1 * 12) * chip, 0)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr.astype(np.uint8), mode="RGBA").save(out_path, compress_level=4)
    return (W, H)


def _sign_spec_hash(spec: Dict[str, Any]) -> str:
    payload = {"renderer": SIGN_RENDERER_VERSION, "spec": spec}
    return hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()[:16]


def generate_1f_sign_pngs(force: bool = False) -> Dict[str, Any]:
    """
    Generate all 17 transparent RGBA PNGs (4 giant corridor brush-paint signs + 7 room door plaques
    + 6 resident door plaques 101-106) and write RawAssets/Floor1F_Signs/1F_signs_manifest.json.
    Automatically regenerates any PNG whose spec_hash changed since the previous manifest.
    """
    SIGNS_RAW_DIR.mkdir(parents=True, exist_ok=True)
    prev_signs: Dict[str, Dict[str, Any]] = {}
    if SIGNS_MANIFEST_PATH.is_file():
        try:
            prev_signs = json.loads(SIGNS_MANIFEST_PATH.read_text(encoding="utf-8")).get("signs", {})
        except Exception:
            prev_signs = {}

    entries: Dict[str, Dict[str, Any]] = {}
    generated_count = 0

    for spec in SIGN_ASSET_SPECS:
        asset_id = spec["asset_id"]
        spec_hash = _sign_spec_hash(spec)
        prev_hash = str((prev_signs.get(asset_id) or {}).get("spec_hash", ""))
        out_path = SIGNS_RAW_DIR / spec["filename"]
        if force or not out_path.is_file() or out_path.stat().st_size == 0 or prev_hash != spec_hash:
            if spec["kind"] == "brush_sign":
                w, h = _render_brush_wall_sign(spec, out_path)
            elif spec["kind"] == "door_plaque":
                w, h = _render_door_enamel_plaque(spec, out_path)
            else:
                w, h = _render_resident_door_plaque(spec, out_path)
            generated_count += 1
        else:
            w, h = spec["size_px"]

        entries[asset_id] = {
            "asset_id": asset_id,
            "anchor_id": spec["anchor_id"],
            "kind": spec["kind"],
            "spec_hash": spec_hash,
            "png_rel": f"RawAssets/Floor1F_Signs/{spec['filename']}",
            "width_px": int(w),
            "height_px": int(h),
            "dims_cm": list(spec["dims_cm"]),
            "ue5_texture_path": f"{SIGNS_TEX_DEST_DIR}/T_{asset_id}",
            "ue5_material_path": f"{SIGNS_MAT_DEST_DIR}/MI_{asset_id}",
            "roughness": 0.86 if spec["kind"] == "brush_sign" else 0.22,
            "metallic": 0.0 if spec["kind"] == "brush_sign" else 0.16,
            "tint_rgba": [0.94, 0.92, 0.90, 1.0] if spec["kind"] == "brush_sign" else [0.95, 0.94, 0.92, 1.0],
        }

    manifest = {
        "schema_version": 2,
        "renderer_version": SIGN_RENDERER_VERSION,
        "font_primary": str(WALL_BRUSH_FONT_PATH),
        "asset_count": len(entries),
        "signs": entries,
    }
    SIGNS_MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return {"manifest": manifest, "generated": generated_count, "manifest_path": str(SIGNS_MANIFEST_PATH)}


# ---------------------------------------------------------------------------
# Data Loader: Exact 1F Topology & Global Gameplay Metadata in UE5 cm
# ---------------------------------------------------------------------------
def _compute_door_anchor(dr: Dict[str, Any]) -> Dict[str, Any]:
    """Convert a single 1F door record from Three.js into exact UE5 hinge/swing geometry."""
    rot_y = float(dr.get("rotY", 0.0))
    open_angle_rad = float(dr.get("openAngle", 1.68))
    center_cm = three_to_ue(dr["x"], dr["z"], 0.0)
    interact_cm = three_to_ue(dr.get("interactX", dr["x"]), dr.get("interactZ", dr["z"]), 0.0)
    front_normal = three_rot_y_to_ue_normal(rot_y)
    front_yaw = three_rot_y_to_ue_yaw(rot_y)

    # Door local +X (wall tangent) in Three.js = (cos rotY, -sin rotY)
    # Converted to UE5 (X=-z, Y=+x): tangent_ue = (sin rotY, cos rotY, 0)
    tx, ty = math.sin(rot_y), math.cos(rot_y)
    half_w = DOOR_CLEAR_WIDTH_CM * 0.5  # 62.0 cm
    hinge_cm = (
        round(center_cm[0] - tx * half_w, 2),
        round(center_cm[1] - ty * half_w, 2),
        0.0,
    )
    closed_leaf_yaw = _normalize_deg(math.degrees(math.atan2(ty, tx)))
    # In UE5 LH Z-up, positive yaw rotates CW from above; swinging from +tangent into -front_normal
    # (into the room) is universally -degrees(open_angle_rad) (~ -96.26 deg) for every rotY!
    open_delta_yaw = round(-math.degrees(open_angle_rad), 3)

    return {
        "id": dr["id"],
        "label": dr.get("label", ""),
        "plaque_code": dr.get("plaqueCode", ""),
        "room_key": dr.get("roomKey", ""),
        "orientation": dr.get("orientation", "horizontal"),
        "center_cm": center_cm,
        "hinge_cm": hinge_cm,
        "interact_cm": (interact_cm[0], interact_cm[1], 125.0),
        "front_normal": front_normal,
        "front_yaw_deg": front_yaw,
        "closed_leaf_yaw_deg": closed_leaf_yaw,
        "open_delta_yaw_deg": open_delta_yaw,
        "clear_width_cm": DOOR_CLEAR_WIDTH_CM,
        "clear_height_cm": DOOR_CLEAR_HEIGHT_CM,
        "is_iron": bool(dr.get("isIron", False)),
        "locked_by_key_id": dr.get("lockedByKeyId"),
        "required_key_label": dr.get("requiredKeyLabel"),
        "is_door_404": bool(dr.get("isDoor404", False)),
        "three_rot_y": rot_y,
    }


def _curated_1f_clutter_placements() -> List[Dict[str, Any]]:
    """
    Curated 1999 clutter & room-support placements across 1F (foyer, 28.8m main corridor,
    all 6 rooms, west link, and north bike corridor).
    Every item is grounded (Z=0 or explicit tabletop surface) and keeps >= 110cm clearance
    from all 7 doors, 4 meters, 4 wardrobes, and patrol corridor centerlines.
    """
    return [
        # --- South Foyer (X in [-800, -160], Y in [-160, +160]) ---
        # Wall-mounted green iron mailbox on East foyer wall (clear of meter at X=-320)
        {
            "id": "Prop_1F_FoyerMailbox",
            "prop_id": "SM_Prop_IronMailbox_90s",
            "loc_cm": (-640.0, 148.0, 108.0),
            "rot_pyr": (0.0, 180.0, 0.0),
            "scale": (1.15, 1.15, 1.15),
            "collision": False,
            "wall_mounted": True,
        },
        {
            "id": "Prop_1F_FoyerNotices",
            "prop_id": "SM_Prop_ScatteredNotices",
            "loc_cm": (-525.0, 92.0, 0.2),
            "rot_pyr": (0.0, 24.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": False,
        },
        {
            "id": "Prop_1F_FoyerBroom",
            "prop_id": "SM_Prop_BroomAndMop",
            "loc_cm": (-730.0, -124.0, 0.0),
            "rot_pyr": (0.0, 78.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": False,
        },
        # --- 28.8m Main Corridor (X in [-160, +160], Y in [-1440, +1440]) ---
        # Keep patrol centerline (X=0) & all doorways (Y=-960,-640,-320,+320) >= 110cm clear!
        # Leak bucket tucked under South corridor wall between Foyer & 103
        {
            "id": "Prop_1F_MainCorridorLeakBucket",
            "prop_id": "SM_Prop_LeakBucket_Water",
            "loc_cm": (-124.0, -495.0, 0.0),
            "rot_pyr": (0.0, 18.0, 0.0),
            "scale": (1.05, 1.05, 1.05),
            "collision": True,
            "is_primary_bucket": True,
        },
        # Iconic 1999 Red Embroidered Shoes on wet puddle edge near 101 doorway (outside 110cm door swing!)
        {
            "id": "Prop_1F_RedShoes_Near101",
            "prop_id": "SM_Prop_RedEmbroideredShoes",
            "loc_cm": (118.0, -495.0, 0.0),
            "rot_pyr": (0.0, -135.0, 0.0),
            "scale": (1.05, 1.05, 1.05),
            "collision": False,
        },
        # Rusted 28-inch bicycle parked flush against North corridor wall west of 101 (between Y=-1100 and -900)
        {
            "id": "Prop_1F_MainCorridorBike",
            "prop_id": "SM_Prop_RustedBicycle_28",
            "loc_cm": (122.0, -1040.0, 0.0),
            "rot_pyr": (0.0, 92.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        # Moving boxes stacked neatly against South corridor wall at Y=-260 (clear of T-junction & washroom)
        {
            "id": "Prop_1F_MainCorridorBoxesW",
            "prop_id": "SM_Prop_CardboardBoxStack",
            "loc_cm": (-122.0, -255.0, 0.0),
            "rot_pyr": (0.0, 6.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        # Coal briquette crate tucked against North corridor wall between Tool Room (Y=320) & 106 (Y=960)
        {
            "id": "Prop_1F_MainCorridorCoalCrate",
            "prop_id": "SM_Prop_CoalCrate_90s",
            "loc_cm": (124.0, 640.0, 0.0),
            "rot_pyr": (0.0, 88.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        # Scattered damp notices on main corridor terrazzo
        {
            "id": "Prop_1F_MainCorridorNotices",
            "prop_id": "SM_Prop_ScatteredNotices",
            "loc_cm": (-52.0, -780.0, 0.2),
            "rot_pyr": (0.0, -32.0, 0.0),
            "scale": (1.05, 1.05, 1.0),
            "collision": False,
        },
        # --- Room A: Lao Zhou Duty Office (X in [-800, -160], Y in [-800, -160]) ---
        # Thermos resting on Lao Zhou's main desk (X=-615, Y=-218, top Z=76)
        {
            "id": "Prop_1F_DutyThermos",
            "prop_id": "SM_Prop_VintageThermos",
            "loc_cm": (-568.0, -214.0, 76.0),
            "rot_pyr": (0.0, 42.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": False,
            "on_table": True,
        },
        {
            "id": "Prop_1F_DutyStool",
            "prop_id": "SM_Prop_WoodenStool_90s",
            "loc_cm": (-615.0, -292.0, 0.0),
            "rot_pyr": (0.0, 15.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        # Wooden stool pulled up beside Lao Zhou's ledger table
        {
            "id": "Prop_1F_DutyNoteChair",
            "prop_id": "SM_Prop_WoodenStool_90s",
            "loc_cm": (-426.0, -668.0, 0.0),
            "rot_pyr": (0.0, -14.0, 0.0),
            "scale": (1.04, 1.04, 1.04),
            "collision": True,
        },
        # Stacked archival moving boxes tucked in Duty Office NW corner
        {
            "id": "Prop_1F_DutyBoxes",
            "prop_id": "SM_Prop_CardboardBoxStack",
            "loc_cm": (-238.0, -728.0, 0.0),
            "rot_pyr": (0.0, -8.0, 0.0),
            "scale": (1.02, 1.02, 1.02),
            "collision": True,
        },
        # Wall-mounted duty iron mailbox/ledger box on Duty Office North wall
        {
            "id": "Prop_1F_DutyWallMailbox",
            "prop_id": "SM_Prop_IronMailbox_90s",
            "loc_cm": (-172.0, -495.0, 146.0),
            "rot_pyr": (0.0, -90.0, 0.0),
            "scale": (1.05, 1.05, 1.05),
            "collision": False,
            "wall_mounted": True,
        },
        {
            "id": "Prop_1F_DutySuitcase",
            "prop_id": "SM_Prop_VintageSuitcase",
            "loc_cm": (-735.0, -455.0, 0.0),
            "rot_pyr": (0.0, 4.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        # --- Room B & F: 101 Chinese Parlor & Inner Bedroom ---
        {
            "id": "Prop_1F_101ParlorStool",
            "prop_id": "SM_Prop_WoodenStool_90s",
            "loc_cm": (244.0, -860.0, 0.0),
            "rot_pyr": (0.0, -28.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        {
            "id": "Prop_1F_101ParlorStool2",
            "prop_id": "SM_Prop_WoodenStool_90s",
            "loc_cm": (316.0, -782.0, 0.0),
            "rot_pyr": (0.0, 162.0, 0.0),
            "scale": (0.98, 0.98, 0.98),
            "collision": True,
        },
        {
            "id": "Prop_1F_101ParlorSuitcase",
            "prop_id": "SM_Prop_VintageSuitcase",
            "loc_cm": (228.0, -1048.0, 0.0),
            "rot_pyr": (0.0, 12.0, 0.0),
            "scale": (1.02, 1.02, 1.02),
            "collision": True,
        },
        {
            "id": "Prop_1F_101ParlorNotices",
            "prop_id": "SM_Prop_ScatteredNotices",
            "loc_cm": (356.0, -732.0, 0.2),
            "rot_pyr": (0.0, 38.0, 0.0),
            "scale": (1.02, 1.02, 1.0),
            "collision": False,
        },
        {
            "id": "Prop_1F_101ParlorThermos",
            "prop_id": "SM_Prop_VintageThermos",
            "loc_cm": (438.0, -605.0, 80.0),
            "rot_pyr": (0.0, 110.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": False,
            "on_table": True,
        },
        {
            "id": "Prop_1F_101BedroomSuitcase",
            "prop_id": "SM_Prop_VintageSuitcase",
            "loc_cm": (745.0, -518.0, 0.0),
            "rot_pyr": (0.0, 88.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        {
            "id": "Prop_1F_101BedroomNotices",
            "prop_id": "SM_Prop_ScatteredNotices",
            "loc_cm": (628.0, -792.0, 0.2),
            "rot_pyr": (0.0, -48.0, 0.0),
            "scale": (0.96, 0.96, 1.0),
            "collision": False,
        },
        # --- Room C: 102 Storage Room (X in [-800, -160], Y in [-1440, -800]) ---
        {
            "id": "Prop_1F_102StorageBoxes1",
            "prop_id": "SM_Prop_CardboardBoxStack",
            "loc_cm": (-265.0, -1355.0, 0.0),
            "rot_pyr": (0.0, 16.0, 0.0),
            "scale": (1.12, 1.12, 1.12),
            "collision": True,
        },
        {
            "id": "Prop_1F_102StorageBoxes2",
            "prop_id": "SM_Prop_CardboardBoxStack",
            "loc_cm": (-445.0, -1365.0, 0.0),
            "rot_pyr": (0.0, -12.0, 0.0),
            "scale": (1.05, 1.05, 1.05),
            "collision": True,
        },
        {
            "id": "Prop_1F_102StorageCoal",
            "prop_id": "SM_Prop_CoalCrate_90s",
            "loc_cm": (-525.0, -868.0, 0.0),
            "rot_pyr": (0.0, -8.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        {
            "id": "Prop_1F_102StorageGas",
            "prop_id": "SM_Prop_GasCylinder_90s",
            "loc_cm": (-730.0, -1370.0, 0.0),
            "rot_pyr": (0.0, 35.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        {
            "id": "Prop_1F_102StorageBroomMop",
            "prop_id": "SM_Prop_BroomAndMop",
            "loc_cm": (-218.0, -1195.0, 0.0),
            "rot_pyr": (0.0, -148.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": False,
        },
        {
            "id": "Prop_1F_102StorageNotices",
            "prop_id": "SM_Prop_ScatteredNotices",
            "loc_cm": (-482.0, -1218.0, 0.2),
            "rot_pyr": (0.0, 18.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": False,
        },
        # --- Room D: Public Washroom (X in [+160, +800], Y in [-480, +160]) ---
        {
            "id": "Prop_1F_WashroomBasin1",
            "prop_id": "SM_Prop_EnamelWashbasin",
            "loc_cm": (268.0, 88.0, 0.0),
            "rot_pyr": (0.0, 22.0, 0.0),
            "scale": (1.05, 1.05, 1.05),
            "collision": False,
        },
        {
            "id": "Prop_1F_WashroomStool",
            "prop_id": "SM_Prop_WoodenStool_90s",
            "loc_cm": (420.0, -415.0, 0.0),
            "rot_pyr": (0.0, 14.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        {
            "id": "Prop_1F_WashroomBasinOnStool",
            "prop_id": "SM_Prop_EnamelWashbasin",
            "loc_cm": (420.0, -415.0, 44.5),
            "rot_pyr": (0.0, -30.0, 0.0),
            "scale": (0.96, 0.96, 0.96),
            "collision": False,
            "on_table": True,
        },
        {
            "id": "Prop_1F_WashroomBucket",
            "prop_id": "SM_Prop_LeakBucket_Water",
            "loc_cm": (540.0, 108.0, 0.0),
            "rot_pyr": (0.0, -45.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        {
            "id": "Prop_1F_WashroomBucketPipe",
            "prop_id": "SM_Prop_LeakBucket_Water",
            "loc_cm": (375.0, 112.0, 0.0),
            "rot_pyr": (0.0, 28.0, 0.0),
            "scale": (0.94, 0.94, 0.94),
            "collision": True,
        },
        {
            "id": "Prop_1F_WashroomMop",
            "prop_id": "SM_Prop_BroomAndMop",
            "loc_cm": (735.0, -425.0, 0.0),
            "rot_pyr": (0.0, 132.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": False,
        },
        # --- Room E: Locked Tool Room (X in [+160, +800], Y in [+160, +800]) ---
        {
            "id": "Prop_1F_ToolGasCylinder",
            "prop_id": "SM_Prop_GasCylinder_90s",
            "loc_cm": (245.0, 725.0, 0.0),
            "rot_pyr": (0.0, -20.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        {
            "id": "Prop_1F_ToolStool",
            "prop_id": "SM_Prop_WoodenStool_90s",
            "loc_cm": (675.0, 455.0, 0.0),
            "rot_pyr": (0.0, 180.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        {
            "id": "Prop_1F_ToolBoxes",
            "prop_id": "SM_Prop_CardboardBoxStack",
            "loc_cm": (385.0, 235.0, 0.0),
            "rot_pyr": (0.0, 84.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        {
            "id": "Prop_1F_ToolBoxes2",
            "prop_id": "SM_Prop_CardboardBoxStack",
            "loc_cm": (535.0, 225.0, 0.0),
            "rot_pyr": (0.0, 96.0, 0.0),
            "scale": (1.06, 1.06, 1.06),
            "collision": True,
        },
        {
            "id": "Prop_1F_ToolCoalCrate",
            "prop_id": "SM_Prop_CoalCrate_90s",
            "loc_cm": (465.0, 725.0, 0.0),
            "rot_pyr": (0.0, -6.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        # --- North Rear Bike Corridor (X in [+800, +1120], Y in [-1440, +1440]) ---
        {
            "id": "Prop_1F_RearCorridorBike1",
            "prop_id": "SM_Prop_RustedBicycle_28",
            "loc_cm": (1076.0, -640.0, 0.0),
            "rot_pyr": (0.0, 86.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        {
            "id": "Prop_1F_RearCorridorBike2",
            "prop_id": "SM_Prop_RustedBicycle_28",
            "loc_cm": (1076.0, -960.0, 0.0),
            "rot_pyr": (0.0, 94.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        {
            "id": "Prop_1F_RearCorridorCoal",
            "prop_id": "SM_Prop_CoalCrate_90s",
            "loc_cm": (842.0, 320.0, 0.0),
            "rot_pyr": (0.0, 90.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
    ]


def _curated_1f_built_furniture() -> List[Dict[str, Any]]:
    """
    Grounded architectural room furniture silhouettes (tables, desks, washroom trough,
    storage shelf under the brass key, and Lao Zhou's ledger table under the 1F story note).
    All boxes rest strictly at Z=0 and leave >= 110cm clearance from doors/meters/wardrobes.
    """
    return [
        # Lao Zhou's main Duty Office desk (Room A, East wall)
        {
            "id": "Furn_1F_DutyMainDesk",
            "center_cm": (-615.0, -218.0, 38.0),
            "size_cm": (164.0, 56.0, 76.0),
            "mat": "MI_Wood_AgedDoor",
            "room_key": "A",
            "is_support_surface": True,
        },
        # Lao Zhou's Ledger Table right underneath storyNotePos (-344, -672, Z=78)
        {
            "id": "Furn_1F_DutyNoteTable",
            "center_cm": (-344.0, -672.0, 38.0),
            "size_cm": (96.0, 76.0, 76.0),
            "mat": "MI_Wood_AgedDoor",
            "room_key": "A",
            "is_support_surface": True,
        },
        # 102 Storage shelf-table right underneath key-1f-tool (-665, -1245, Z=88)
        {
            "id": "Furn_1F_102KeyTable",
            "center_cm": (-665.0, -1245.0, 43.0),
            "size_cm": (88.0, 72.0, 86.0),
            "mat": "MI_Wood_PeelingPaint",
            "room_key": "C",
            "is_support_surface": True,
        },
        # 101 Parlor console table along North wall of Room B
        {
            "id": "Furn_1F_101ConsoleTable",
            "center_cm": (438.0, -635.0, 40.0),
            "size_cm": (44.0, 180.0, 80.0),
            "mat": "MI_Wood_AgedDoor",
            "room_key": "B",
            "style": "table",
            "is_support_surface": False,
        },
        # 101 Parlor square wooden eight-immortal dining table (clear >= 140cm of both 101 doors)
        {
            "id": "Furn_1F_101ParlorTable",
            "center_cm": (314.0, -860.0, 38.0),
            "size_cm": (84.0, 84.0, 76.0),
            "mat": "MI_Wood_AgedDoor",
            "room_key": "B",
            "style": "table",
            "is_support_surface": True,
        },
        # 101 Inner Bedroom low bed frame along South wall of Room F (clear >= 114cm of wardrobe at X=668 & meter at Y=-1025)
        {
            "id": "Furn_1F_101LuohanBed",
            "center_cm": (522.0, -625.0, 26.0),
            "size_cm": (64.0, 166.0, 52.0),
            "mat": "MI_Wood_AgedDoor",
            "room_key": "F",
            "style": "bed",
            "is_support_surface": False,
        },
        # Washroom concrete sink trough along South wall of Room D (clear of South door Y=-320 & North door Y=0)
        {
            "id": "Furn_1F_WashroomConcreteSink",
            "center_cm": (212.0, 20.0, 42.0),
            "size_cm": (64.0, 128.0, 84.0),
            "mat": "MI_Concrete_StructuralDamp",
            "room_key": "D",
            "style": "wash_sink",
            "is_support_surface": False,
        },
        # Tool Room workbench along North wall of Room E (clear of meter at X=640, Y=785)
        {
            "id": "Furn_1F_ToolWorkbench",
            "center_cm": (752.0, 455.0, 40.0),
            "size_cm": (52.0, 196.0, 80.0),
            "mat": "MI_Wood_PeelingPaint",
            "room_key": "E",
            "style": "workbench",
            "is_support_surface": False,
        },
    ]


def load_original_1f_data() -> Dict[str, Any]:
    """
    Load singleplayer_floors.json (1F + global gameplay rules/anomalies/notes/walkie/taboos/deathCopy)
    and return deterministic UE5 cm coordinates, normals, and rotations for every 1F object.
    """
    if not SINGLEPLAYER_FLOORS_PATH.is_file():
        raise FileNotFoundError(f"Missing singleplayer_floors.json: {SINGLEPLAYER_FLOORS_PATH}")
    raw = json.loads(SINGLEPLAYER_FLOORS_PATH.read_text(encoding="utf-8"))
    floors = raw.get("floors", [])
    f1_list = [f for f in floors if int(f.get("floorNumber", 0)) == 1]
    if not f1_list:
        raise ValueError("singleplayer_floors.json does not contain floorNumber == 1")
    f1 = f1_list[0]

    # Spawn
    sp = f1["spawn"]
    spawn_floor_cm = three_to_ue(sp["x"], sp["z"], 0.0)
    spawn_eye_cm = (spawn_floor_cm[0], spawn_floor_cm[1], PLAYER_EYE_HEIGHT_CM)
    spawn_ue = {
        "location_cm": spawn_floor_cm,
        "eye_location_cm": spawn_eye_cm,
        "yaw_deg": three_yaw_to_ue_yaw(sp.get("yaw", 0.0), is_object_rot_y=False),
        "pitch_deg": round(math.degrees(float(sp.get("pitch", 0.0))), 3),
    }

    # Slabs (44 cells of 320x320cm)
    slabs_ue: List[Dict[str, Any]] = []
    for s in f1.get("slabs", []):
        cx, cy, _ = three_to_ue(s["centerX"], s["centerZ"], 0.0)
        w_cm = round(float(s["depth"]) * 100.0, 2)  # Three.js Z -> UE5 X
        d_cm = round(float(s["width"]) * 100.0, 2)  # Three.js X -> UE5 Y
        slabs_ue.append(
            {
                "id": s["id"],
                "col": int(s["col"]),
                "row": int(s["row"]),
                "center_cm": (cx, cy, 0.0),
                "size_x_cm": w_cm,
                "size_y_cm": d_cm,
                "min_x_cm": round(cx - w_cm * 0.5, 2),
                "max_x_cm": round(cx + w_cm * 0.5, 2),
                "min_y_cm": round(cy - d_cm * 0.5, 2),
                "max_y_cm": round(cy + d_cm * 0.5, 2),
                "material": s.get("material", "corridor_terrazzo"),
                "is_room": bool(s.get("isRoom", False)),
                "room_key": s.get("roomKey"),
                "has_ceiling": bool(s.get("hasCeiling", True)),
            }
        )

    # Walls (78 segments: 71 full-height + 7 doorway lintels)
    walls_ue: List[Dict[str, Any]] = []
    for w in f1.get("walls", []):
        p1 = three_to_ue(w["x1"], w["z1"], 0.0)
        p2 = three_to_ue(w["x2"], w["z2"], 0.0)
        dx = p2[0] - p1[0]
        dy = p2[1] - p1[1]
        length_cm = round(math.hypot(dx, dy), 2)
        thickness_cm = round(float(w.get("thickness", 0.18)) * 100.0, 2)
        height_cm = round(float(w.get("height", 3.2)) * 100.0, 2)
        z_bottom_cm = round(float(w.get("yOffset", 0.0)) * 100.0, 2)
        cx = round((p1[0] + p2[0]) * 0.5, 2)
        cy = round((p1[1] + p2[1]) * 0.5, 2)
        is_x_aligned = abs(dx) >= abs(dy)  # runs along UE5 X (North-South)
        walls_ue.append(
            {
                "id": w["id"],
                "p1_cm": (p1[0], p1[1]),
                "p2_cm": (p2[0], p2[1]),
                "center_xy_cm": (cx, cy),
                "length_cm": length_cm,
                "thickness_cm": thickness_cm,
                "height_cm": height_cm,
                "z_bottom_cm": z_bottom_cm,
                "z_top_cm": round(z_bottom_cm + height_cm, 2),
                "is_x_aligned": is_x_aligned,
                "is_room_wall": bool(w.get("isRoomWall", False)),
                "is_lintel": bool(w.get("isLintel", False)),
                "wall_theme": w.get("wallTheme", "corridor"),
            }
        )

    # Doors (7 pushable doors)
    doors_ue = [_compute_door_anchor(dr) for dr in f1.get("doors", [])]

    # Keys (1 brass key in 102 Storage)
    keys_ue: List[Dict[str, Any]] = []
    for k in f1.get("keys", []):
        keys_ue.append(
            {
                "id": k["id"],
                "label": k.get("label", ""),
                "description": k.get("description", ""),
                "room_key": k.get("roomKey", ""),
                "location_cm": three_to_ue(k["x"], k["z"], k.get("y", 0.88)),
                "support_table_top_z_cm": 86.0,
            }
        )

    # Meters (4 meter boxes)
    meters_ue: List[Dict[str, Any]] = []
    for m in f1.get("meters", []):
        rot_y = float(m.get("rotY", 0.0))
        meters_ue.append(
            {
                "id": m["id"],
                "label": m.get("label", ""),
                "zone": m.get("zone", ""),
                "location_cm": three_to_ue(m["x"], m["z"], m.get("y", 1.54)),
                "interact_cm": three_to_ue(m.get("interactX", m["x"]), m.get("interactZ", m["z"]), 0.0),
                "front_normal": three_rot_y_to_ue_normal(rot_y),
                "front_yaw_deg": three_rot_y_to_ue_yaw(rot_y),
                "reading_text": m.get("readingText", ""),
                "manifest": m.get("manifest", {}),
            }
        )

    # Wardrobes (4 hideable wardrobes)
    wardrobes_ue: List[Dict[str, Any]] = []
    for wb in f1.get("wardrobes", []):
        rot_y = float(wb.get("rotY", 0.0))
        peek_yaw = float(wb.get("peekYaw", 0.0))
        wardrobes_ue.append(
            {
                "id": wb["id"],
                "label": wb.get("label", ""),
                "room_key": wb.get("roomKey", ""),
                "location_cm": three_to_ue(wb["x"], wb["z"], 0.0),
                "inside_cm": three_to_ue(wb.get("insideX", wb["x"]), wb.get("insideZ", wb["z"]), 0.0),
                "interact_cm": three_to_ue(wb.get("interactX", wb["x"]), wb.get("interactZ", wb["z"]), 0.0),
                "front_normal": three_rot_y_to_ue_normal(rot_y),
                "front_yaw_deg": three_rot_y_to_ue_yaw(rot_y),
                "peek_yaw_deg": three_yaw_to_ue_yaw(peek_yaw, is_object_rot_y=False),
            }
        )

    # Batteries (6 pickups)
    batteries_ue: List[Dict[str, Any]] = []
    for bat in f1.get("batteries", []):
        loc = three_to_ue(bat["x"], bat["z"], 0.0)
        batteries_ue.append(
            {
                "id": bat["id"],
                "label": bat.get("label", ""),
                "zone": bat.get("zone", ""),
                "location_cm": (loc[0], loc[1], 12.0),
                "floor_cm": loc,
            }
        )

    # Knockable Resident Doors (4: 103, 104, 105, 106)
    resident_doors_ue: List[Dict[str, Any]] = []
    for rd in f1.get("residentDoors", []):
        rot_y = float(rd.get("rotY", 0.0))
        resident_doors_ue.append(
            {
                "id": rd["id"],
                "unit_suffix": rd.get("unitSuffix", ""),
                "unit_code": rd.get("unitCode", ""),
                "label": rd.get("label", ""),
                "wall": rd.get("wall", ""),
                "stand_cm": three_to_ue(rd["x"], rd["z"], 0.0),
                "wall_cm": three_to_ue(rd["wallX"], rd["wallZ"], 0.0),
                "front_normal": three_rot_y_to_ue_normal(rot_y),
                "front_yaw_deg": three_rot_y_to_ue_yaw(rot_y),
                "is_iron": bool(rd.get("isIron", True)),
                "plaque_asset_id": f"Plaque_Res_{rd.get('unitCode', '103')}",
            }
        )

    # Corridor Brush-Paint Signs (3 JSON signs + 1F West Link turn landmark sign)
    sign_spec_by_anchor = {s["anchor_id"]: s for s in SIGN_ASSET_SPECS if s["kind"] == "brush_sign"}
    signs_ue: List[Dict[str, Any]] = []
    for sg in f1.get("signs", []):
        rot_y = float(sg.get("rotY", 0.0))
        spec = sign_spec_by_anchor.get(sg["id"], {})
        loc_raw = three_to_ue(sg["x"], sg["z"], sg.get("y", 1.9))
        # Keep giant corridor signs cleanly at eye-to-upper-eye band (Z=182..186cm, >18cm above dado 124cm)
        loc_z = min(float(loc_raw[2]), 186.0)
        signs_ue.append(
            {
                "id": sg["id"],
                "asset_id": spec.get("asset_id", ""),
                "kind": sg.get("kind", "directional"),
                "text": spec.get("headline", sg.get("text", "")),
                "subtext": spec.get("subtext", sg.get("subtext", "")),
                "location_cm": (loc_raw[0], loc_raw[1], loc_z),
                "front_normal": three_rot_y_to_ue_normal(rot_y),
                "front_yaw_deg": three_rot_y_to_ue_yaw(rot_y),
                "dims_cm": tuple(spec.get("dims_cm", (200.0, 88.0))),
            }
        )
    wc_spec = sign_spec_by_anchor.get("sign-1f-west-corner")
    if wc_spec is not None:
        signs_ue.append(
            {
                "id": "sign-1f-west-corner",
                "asset_id": wc_spec["asset_id"],
                "kind": "directional",
                "text": wc_spec["headline"],
                "subtext": wc_spec["subtext"],
                "location_cm": (-147.0, -1280.0, 184.0),
                "front_normal": (1.0, 0.0, 0.0),
                "front_yaw_deg": 0.0,
                "dims_cm": tuple(wc_spec["dims_cm"]),
            }
        )

    # Lamps (23 ceiling fixtures)
    lamps_ue: List[Dict[str, Any]] = []
    for lp in f1.get("lamps", []):
        lamps_ue.append(
            {
                "id": lp["id"],
                "location_cm": three_to_ue(lp["x"], lp["z"], 3.04),
                "is_room": bool(lp.get("isRoom", False)),
                "is_stairwell": bool(lp.get("isStairwell", False)),
            }
        )

    # Ghost Anchors + Verified Zero-Wall-Clipping Patrol Loop
    ghost_anchors_ue: List[Dict[str, Any]] = []
    for ga in f1.get("ghostAnchors", []):
        ghost_anchors_ue.append(
            {
                "id": ga["id"],
                "label": ga.get("label", ""),
                "zone": ga.get("zone", ""),
                "hide_cm": three_to_ue(ga["hideX"], ga["hideZ"], 0.0),
                "peek_cm": three_to_ue(ga["peekX"], ga["peekZ"], 0.0),
                "face_yaw_deg": three_yaw_to_ue_yaw(ga.get("faceYaw", 0.0), is_object_rot_y=False),
                "lean_sign": int(ga.get("leanSign", 1)),
            }
        )
    # 5-point closed patrol loop following corridor centerlines (100% obstacle-free straight segments!)
    patrol_loop_cm: List[Tuple[float, float, float]] = [
        (0.0, -1280.0, 0.0),    # Main Corridor West corner (ghost-f1-1-5; visible in Hero Shot 1!)
        (0.0, 0.0, 0.0),        # Main Corridor Center T-junction (ghost-f1-5-5)
        (0.0, 1280.0, 0.0),     # Main Corridor East corner
        (960.0, 1280.0, 0.0),   # North Rear Corridor East corner (ghost-f1-9-2)
        (960.0, -1280.0, 0.0),  # North Rear Corridor West corner (ghost-f1-1-2)
    ]

    # Lao Zhou 1F Handwritten Story Note (resting on Furn_1F_DutyNoteTable at Z=78cm)
    note_pos = f1["storyNotePos"]
    note_meta = f1.get("storyNote") or (raw.get("storyNotes") or [{}])[0]
    note_xy = three_to_ue(note_pos["x"], note_pos["z"], 0.78)
    story_note_ue = {
        "id": note_meta.get("id", "note-1f"),
        "floor": 1,
        "title": note_meta.get("title", "老周的台账页 · 其一"),
        "date_stamp": note_meta.get("dateStamp", "1999-11-24 00:40"),
        "author": note_meta.get("author", "前任抄表员 · 老周"),
        "short_label": note_meta.get("shortLabel", "值班室桌上的泛黄台账页"),
        "room_label": note_pos.get("roomLabel", "老周传达室"),
        "location_cm": note_xy,
        "table_top_z_cm": 76.0,
        "paragraphs": list(note_meta.get("paragraphs", [])),
        "margin_note": note_meta.get("marginNote", "红笔批注：只签正常的表。"),
    }

    # Spatial Audio
    spatial_audio_ue: List[Dict[str, Any]] = []
    for sa in f1.get("spatialAudio", []):
        spatial_audio_ue.append(
            {
                "id": sa["id"],
                "ogg": sa.get("ogg", ""),
                "location_cm": three_to_ue(sa["x"], sa["z"], sa.get("y", 1.4)),
                "max_distance_cm": round(float(sa.get("maxDistance", 12.0)) * 100.0, 1),
                "volume_db": float(sa.get("volumeDb", -9.0)),
                "door_id": sa.get("doorId", ""),
            }
        )

    # Decals (1F posters/notices from JSON)
    decals_ue: List[Dict[str, Any]] = []
    for dc in f1.get("decals", []):
        rot_y = float(dc.get("rotY", 0.0))
        decals_ue.append(
            {
                "id": dc["id"],
                "texture": dc.get("texture", ""),
                "kind": dc.get("kind", "notice"),
                "location_cm": three_to_ue(dc["x"], dc["z"], dc.get("y", 1.5)),
                "front_normal": three_rot_y_to_ue_normal(rot_y),
                "front_yaw_deg": three_rot_y_to_ue_yaw(rot_y),
                "width_cm": round(float(dc.get("width", 0.6)) * 100.0, 1),
                "height_cm": round(float(dc.get("height", 0.8)) * 100.0, 1),
            }
        )

    # Tutorial Visual Landmark Anchors (exact UE5 cm coordinates for onboarding cues & Step 5 drill)
    duty_door = next((d for d in doors_ue if d["id"] == "door-1f-duty"), None)
    if duty_door is not None:
        dd_c = duty_door["center_cm"]
        dd_n = duty_door["front_normal"]
        duty_door_beacon_cm = (
            round(dd_c[0] + dd_n[0] * 70.0, 2),
            round(dd_c[1] + dd_n[1] * 70.0, 2),
            0.0,
        )
    else:
        duty_door_beacon_cm = (-320.0, -90.0, 0.0)

    key_table_cm = tuple(keys_ue[0]["location_cm"]) if keys_ue else (-665.0, -1245.0, 88.0)
    foyer_meter = next((m for m in meters_ue if m["id"] == "meter-1f-foyer"), None)
    foyer_meter_cm = tuple(foyer_meter["interact_cm"]) if foyer_meter is not None else (-320.0, 65.0, 0.0)
    # Closest unlocked 1F wardrobe to main corridor T-junction (0, 0): Duty Office wardrobe (-668, -640, 0)
    nearest_wb = (
        min(wardrobes_ue, key=lambda wb: math.hypot(wb["interact_cm"][0], wb["interact_cm"][1]))
        if wardrobes_ue
        else None
    )
    nearest_wardrobe_cm = tuple(nearest_wb["interact_cm"]) if nearest_wb is not None else (-668.0, -640.0, 0.0)
    # Main corridor moonlit spot ~9.2m West of T-junction for Step 5 safe tutorial apparition
    ghost_demo_spawn_cm = (0.0, -920.0, 0.0)

    tutorial_cues = {
        "duty_door_beacon_cm": duty_door_beacon_cm,
        "key_table_cm": key_table_cm,
        "foyer_meter_cm": foyer_meter_cm,
        "nearest_wardrobe_cm": nearest_wardrobe_cm,
        "ghost_demo_spawn_cm": ghost_demo_spawn_cm,
    }

    return {
        "schema_version": 1,
        "floor_number": 1,
        "topology_title": f1.get("topologyTitle", "一字筒子主长廊"),
        "topology_subtitle": f1.get("topologySubtitle", ""),
        "coordinate_contract": {
            "three_to_ue": "X_cm = -z_m * 100, Y_cm = x_m * 100, Z_cm = y_m * 100",
            "camera_yaw": "ue_yaw_deg = normalize_deg(-degrees(three_yaw_rad))",
            "object_rot_y": "ue_front_yaw_deg = normalize_deg(180 - degrees(rotY)); normal = (-cos(rotY), sin(rotY), 0)",
            "floor_z_cm": FLOOR_HEIGHT_CM,
            "ceiling_z_cm": CEILING_HEIGHT_CM,
            "player_eye_z_cm": PLAYER_EYE_HEIGHT_CM,
            "door_clear_width_cm": DOOR_CLEAR_WIDTH_CM,
            "door_clear_height_cm": DOOR_CLEAR_HEIGHT_CM,
        },
        "spawn": spawn_ue,
        "slabs": slabs_ue,
        "walls": walls_ue,
        "doors": doors_ue,
        "keys": keys_ue,
        "meters": meters_ue,
        "wardrobes": wardrobes_ue,
        "batteries": batteries_ue,
        "resident_doors": resident_doors_ue,
        "signs": signs_ue,
        "lamps": lamps_ue,
        "ghost_anchors": ghost_anchors_ue,
        "patrol_loop_cm": patrol_loop_cm,
        "story_note": story_note_ue,
        "spatial_audio": spatial_audio_ue,
        "decals": decals_ue,
        "tutorial_cues": tutorial_cues,
        "clutter_placements": _curated_1f_clutter_placements(),
        "built_furniture": _curated_1f_built_furniture(),
        "hero_camera": dict(HERO_CAMERA_1F),
        "secondary_cameras": [dict(c) for c in SECONDARY_CAMERAS_1F],
        "gameplay_data": {
            "meta": raw.get("meta", {}),
            "rules": raw.get("rules", []),
            "anomalies": raw.get("anomalies", []),
            "story_note_1f": (raw.get("storyNotes") or [{}])[0],
            "walkie_config": raw.get("walkieConfig", {}),
            "walkie_script": raw.get("walkieScript", {}),
            "walkie_beats_1f": f1.get("walkieBeats", []),
            "death_copy": raw.get("deathCopy", {}),
            "fake_door_reactions": raw.get("fakeDoorReactions", {}),
            "rule_taboo_config": raw.get("ruleTabooConfig", {}),
            "heartbeat_config": raw.get("heartbeatConfig", {}),
            "battery_config": raw.get("batteryConfig", {}),
        },
    }


# ---------------------------------------------------------------------------
# UE 5.9 Asset Import & Material Builder for 1F Signs / Plaques
# ---------------------------------------------------------------------------
def _ensure_masked_card_master(ctx: Any, fallback_tex: Any) -> Any:
    """Reuse existing M_Enamel_Plaque_Card (BLEND_MASKED, MSM_DEFAULT_LIT, two-sided) or build fallback."""
    existing = ctx.asset_load(f"{MAT_MASTER_DIR}/M_Enamel_Plaque_Card")
    if existing is not None:
        return existing
    if hasattr(ctx, "build_master_enamel_card_material"):
        return ctx.build_master_enamel_card_material(fallback_tex)
    raise RuntimeError("Missing master material /Game/Materials/Master/M_Enamel_Plaque_Card")


def ensure_1f_sign_assets(ctx: Any) -> Dict[str, Any]:
    """
    Incrementally import RawAssets/Floor1F_Signs/*.png via build_cache.json and build
    masked wall-sign & vitreous-enamel plaque MaterialInstances under /Game/Materials/Floor1F_Signs/.

    Returns a lookup dict indexed by BOTH asset_id (e.g. 'Sign_1F_Mid', 'Plaque_Door_Tool',
    'Plaque_Res_103') AND anchor_id (e.g. 'sign-1f-mid', 'door-1f-tool', 'res-f1-03'),
    plus 'textures' sub-dict.
    """
    generate_1f_sign_pngs(force=False)

    manifest = json.loads(SIGNS_MANIFEST_PATH.read_text(encoding="utf-8"))
    sign_entries = manifest.get("signs", {})

    ctx.ensure_dir(SIGNS_TEX_DEST_DIR)
    ctx.ensure_dir(SIGNS_MAT_DEST_DIR)

    textures: Dict[str, Any] = {}
    any_tex_reimported = False
    cache = getattr(ctx, "_ACTIVE_BUILD_CACHE", None)

    for asset_id, entry in sign_entries.items():
        src_png = (UE5_DEMO_DIR / entry["png_rel"]).resolve()
        tex_name = f"T_{asset_id}"
        tex = ctx.run_import_task(src_png, SIGNS_TEX_DEST_DIR, tex_name)
        if tex is not None:
            was_hit = bool(cache is not None and getattr(cache, "_last_was_hit", False))
            if not was_hit:
                any_tex_reimported = True
            # Giant corridor brush signs stay razor-sharp at 2048; compact door plaques cap at 1024, streamable
            sign_cap = 2048 if asset_id.startswith("Sign_") else 1024
            ctx.configure_imported_texture(tex, "albedo", "directx", max_size_override=sign_cap)
            textures[asset_id] = tex

    first_tex = next(iter(textures.values()), None)
    master_card = _ensure_masked_card_master(ctx, first_tex)

    mi_paths = [f"{SIGNS_MAT_DEST_DIR}/MI_{aid}" for aid in sign_entries.keys()]
    fp = hashlib.sha256(json.dumps(sign_entries, sort_keys=True).encode("utf-8")).hexdigest()
    sign_mis: Dict[str, Any] = {"textures": textures, "manifest": manifest}

    if (
        cache is not None
        and not any_tex_reimported
        and cache.is_mi_group_cached("floor1f_signs", fp, mi_paths)
    ):
        for asset_id, entry in sign_entries.items():
            mi = ctx.asset_load(f"{SIGNS_MAT_DEST_DIR}/MI_{asset_id}")
            if mi is not None:
                sign_mis[asset_id] = mi
                sign_mis[entry["anchor_id"]] = mi
        cache.stats["mis_skipped"] += len(sign_entries)
        ctx.log_info(f"Cache HIT: loaded {len(sign_entries)} 1F wall-sign & door-plaque MIs.")
        return sign_mis

    mel = unreal.MaterialEditingLibrary
    rebuilt = 0
    for asset_id, entry in sign_entries.items():
        tex = textures.get(asset_id)
        if tex is None:
            continue
        mi_name = f"MI_{asset_id}"
        mic = ctx.create_material_instance(mi_name, SIGNS_MAT_DEST_DIR, master_card)
        mel.set_material_instance_texture_parameter_value(mic, "PlaqueAlbedo", tex)
        tint = entry.get("tint_rgba", [0.9, 0.9, 0.9, 1.0])
        mel.set_material_instance_vector_parameter_value(
            mic,
            "PlaqueTint",
            unreal.LinearColor(float(tint[0]), float(tint[1]), float(tint[2]), float(tint[3])),
        )
        mel.set_material_instance_scalar_parameter_value(mic, "PlaqueRoughness", float(entry.get("roughness", 0.5)))
        mel.set_material_instance_scalar_parameter_value(mic, "PlaqueMetallic", float(entry.get("metallic", 0.0)))
        mel.update_material_instance(mic)
        ctx.asset_save_loaded(mic, only_if_is_dirty=False)
        sign_mis[asset_id] = mic
        sign_mis[entry["anchor_id"]] = mic
        rebuilt += 1

    if cache is not None:
        cache.record_mi_group("floor1f_signs", fp)
        cache.stats["mis_rebuilt"] += rebuilt
    ctx.log_info(f"Built {rebuilt} 1F brush-paint wall-sign & enamel-plaque MaterialInstances.")
    return sign_mis


# ---------------------------------------------------------------------------
# UE 5.9 Level Assembly Helpers
# ---------------------------------------------------------------------------
def _resolve_mi_lookup(ctx: Any, mi_lookup: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    out = dict(mi_lookup or {})
    needed = [
        "MI_Floor_TerrazzoWorn",
        "MI_Floor_ConcreteWorn",
        "MI_Wood_AgedDoor",
        "MI_Wood_PeelingPaint",
        "MI_Concrete_StructuralDamp",
        "MI_Wall_PlasterUpper",
        "MI_Wall_PlasterDamaged",
        "MI_Wall_WainscotDamp",
        "MI_Brick_WeatheredRed",
        "MI_Ceiling_ConcreteMold",
        "MI_Metal_GreenPaintedRust",
        "MI_Metal_RustedIron",
        "MI_Metal_GalvanizedPipe",
        "MI_Brass_Hardware",
        "MI_Terrazzo_BrassStrip",
        "MI_Ceramic_Porcelain",
        "MI_Glass_Dirty",
        "MI_Exterior_WindowDark",
        "MI_Paper_Seal",
        "MI_Emissive_Bulb_Dead",
        "MI_Emissive_Bulb_WarmPool",
        "MI_Emissive_Bulb_Flicker",
        "MI_Rain_Streak_Near",
        "MI_Rain_Streak_Mid",
        "MI_Rain_Streak_Far",
    ]
    for name in needed:
        if out.get(name) is None:
            loaded = ctx.asset_load(f"{MAT_INST_DIR}/{name}")
            if loaded is not None:
                out[name] = loaded
    # Aliases for readability / cross-script compatibility
    if out.get("MI_Wood_DoorAged") is None and out.get("MI_Wood_AgedDoor") is not None:
        out["MI_Wood_DoorAged"] = out["MI_Wood_AgedDoor"]
    if out.get("MI_Wall_PlasterDado") is None and out.get("MI_Wall_WainscotDamp") is not None:
        out["MI_Wall_PlasterDado"] = out["MI_Wall_WainscotDamp"]
    if out.get("MI_Wall_BrickExposed") is None and out.get("MI_Brick_WeatheredRed") is not None:
        out["MI_Wall_BrickExposed"] = out["MI_Brick_WeatheredRed"]
    return out


def _resolve_decal_mi_lookup(ctx: Any, decal_mi_lookup: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    out = dict(decal_mi_lookup or {})
    for dec_id in ("Leaking001", "Leaking003", "Leaking006", "Leaking009", "Leaking012A", "Leaking016A", "Leaking018A", "Leaking019A"):
        if out.get(dec_id) is None:
            loaded = ctx.asset_load(f"{MAT_DECAL_DIR}/MI_Decal_{dec_id}")
            if loaded is not None:
                out[dec_id] = loaded
    return out


def _resolve_prop_meshes(ctx: Any, clutter_assets: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    out = dict((clutter_assets or {}).get("prop_meshes", {}))
    prop_ids = [
        "SM_Prop_RustedBicycle_28",
        "SM_Prop_LeakBucket_Water",
        "SM_Prop_CardboardBoxStack",
        "SM_Prop_CoalCrate_90s",
        "SM_Prop_WoodenStool_90s",
        "SM_Prop_EnamelWashbasin",
        "SM_Prop_VintageThermos",
        "SM_Prop_BroomAndMop",
        "SM_Prop_VintageSuitcase",
        "SM_Prop_GasCylinder_90s",
        "SM_Prop_RedEmbroideredShoes",
        "SM_Prop_ScatteredNotices",
        "SM_Prop_IronMailbox_90s",
    ]
    for pid in prop_ids:
        if out.get(pid) is None:
            sm = ctx.asset_load(f"{PROP_MESH_DEST_DIR}/{pid}") or ctx.asset_load(f"{PROP_MESH_ALT_DIR}/{pid}")
            if sm is not None:
                out[pid] = sm
    return out


def _resolve_arch_meshes(ctx: Any, meshes: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    out = dict(meshes or {})
    for mid in (
        "SM_Wall_Bay_Window",
        "SM_Door_UnitGate_Sealed",
        "SM_Door_1999_Security",
        "SM_Exterior_Building_Facade",
        "SM_Ceiling_Bay_Beam",
        "SM_Floor_Bay_Terrazzo",
        "SM_Corridor_Corner_Pillar",
    ):
        if out.get(mid) is None:
            sm = ctx.asset_load(f"{MESH_DEST_DIR}/{mid}")
            if sm is not None:
                out[mid] = sm
    return out


def _ensure_wet_puddle_terrazzo_mi(ctx: Any, mis: Dict[str, Any]) -> Any:
    """
    Create or load MI_Floor_TerrazzoWetPuddle derived from MI_Floor_TerrazzoWorn with organic
    capillary wet mirror-puddle edges (PuddleContrast=6.5, WetRoughness=0.035, WetNormalFlatten=0.96)
    so UE5 Lumen throws clean specular reflections under leaks & windows without hard tile-seam jumps.
    """
    base_mi = mis.get("MI_Floor_TerrazzoWorn")
    if base_mi is None:
        return None
    mi_name = "MI_Floor_TerrazzoWetPuddle"
    try:
        mel = unreal.MaterialEditingLibrary
        mic = ctx.create_material_instance(mi_name, MAT_INST_DIR, base_mi)
        if mic is None:
            return base_mi
        if hasattr(mel, "set_material_instance_static_switch_parameter_value"):
            mel.set_material_instance_static_switch_parameter_value(mic, "bUseWetPuddle", True)
        mel.set_material_instance_scalar_parameter_value(mic, "PuddleStrength", 1.0)
        mel.set_material_instance_scalar_parameter_value(mic, "PuddleScale", 0.0028)
        mel.set_material_instance_scalar_parameter_value(mic, "PuddleBias", -0.22)
        mel.set_material_instance_scalar_parameter_value(mic, "PuddleContrast", 6.5)
        mel.set_material_instance_scalar_parameter_value(mic, "WetRoughness", 0.085)
        mel.set_material_instance_scalar_parameter_value(mic, "WetAlbedoDarken", 0.44)
        mel.set_material_instance_scalar_parameter_value(mic, "WetNormalFlatten", 0.90)
        mel.update_material_instance(mic)
        ctx.asset_save_loaded(mic, only_if_is_dirty=False)
        return mic
    except Exception:
        return base_mi


def _apply_static_mesh_component_hygiene(
    ctx: Any,
    comp: Any,
    *,
    cast_shadow: bool = True,
    collision: bool = True,
    affect_sdf: Optional[bool] = None,
    can_step_up: Optional[bool] = None,
    max_draw_distance: float = 0.0,
    hidden_in_game: bool = False,
    ignore_visibility_trace: bool = False,
) -> None:
    """Apply uniform UE 5.9 static-mesh physics, Lumen SDF, visibility-trace, and draw-distance culling hygiene."""
    if comp is None:
        return
    if hasattr(unreal, "ComponentMobility"):
        ctx.safe_set_prop(comp, "mobility", unreal.ComponentMobility.STATIC)
    ctx.safe_set_prop(comp, "cast_shadow", bool(cast_shadow) and not bool(hidden_in_game))
    ctx.safe_set_prop(comp, "generate_overlap_events", False)
    if hidden_in_game:
        ctx.safe_set_prop(comp, "hidden_in_game", True)
        if hasattr(comp, "set_hidden_in_game"):
            try:
                comp.set_hidden_in_game(True)
            except Exception:
                pass
    if affect_sdf is not None:
        ctx.safe_set_prop(comp, "affect_distance_field_lighting", bool(affect_sdf) and not bool(hidden_in_game))
    if hasattr(unreal, "CanBeCharacterBase"):
        allow_step = bool(collision) if can_step_up is None else bool(can_step_up)
        ctx.safe_set_prop(
            comp,
            "can_character_step_up_on",
            unreal.CanBeCharacterBase.ECB_YES if allow_step else unreal.CanBeCharacterBase.ECB_NO,
        )
    if not collision and hasattr(unreal, "CollisionEnabled"):
        try:
            comp.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
            comp.set_collision_profile_name("NoCollision", False)
        except Exception:
            pass
        ctx.safe_set_prop(comp, "can_ever_affect_navigation", False)
    elif collision and hasattr(unreal, "CollisionEnabled"):
        try:
            comp.set_collision_enabled(unreal.CollisionEnabled.QUERY_AND_PHYSICS)
            comp.set_collision_profile_name("BlockAll", False)
        except Exception:
            pass
        if ignore_visibility_trace and hasattr(unreal, "CollisionChannel") and hasattr(unreal, "CollisionResponseType"):
            try:
                comp.set_collision_response_to_channel(
                    unreal.CollisionChannel.ECC_VISIBILITY, unreal.CollisionResponseType.ECR_IGNORE
                )
                comp.set_collision_response_to_channel(
                    unreal.CollisionChannel.ECC_CAMERA, unreal.CollisionResponseType.ECR_IGNORE
                )
            except Exception:
                pass
    if max_draw_distance > 0.0:
        ctx.safe_set_prop(comp, "ld_max_draw_distance", float(max_draw_distance))
        if hasattr(comp, "set_cull_distance"):
            try:
                comp.set_cull_distance(float(max_draw_distance))
            except Exception:
                pass


class _StaticInstanceBatcher:
    """
    UE 5.9 ISM / HISM static geometry batcher for L_1F_PTDemo.

    Partitions instances strictly by:
      (mesh, material_overrides, collision, cast_shadow, affect_sdf, can_step_up,
       start_cull_cm, end_cull_cm, prefer_ism)
    so BlockAll vs NoCollision, shadow casting, Lumen SDF participation, and material
    overrides are NEVER mixed. Uses InstancedStaticMeshComponent for Nanite meshes (GPU
    per-instance culling + Lumen Surface Cache) and HierarchicalInstancedStaticMeshComponent
    for non-Nanite meshes (per-cluster BVH frustum & distance culling).
    """

    def __init__(self) -> None:
        self.groups: Dict[str, Dict[str, Any]] = {}
        self.unbatched_fallbacks: List[Dict[str, Any]] = []

    @staticmethod
    def _asset_key(obj: Any) -> str:
        if obj is None:
            return "None"
        if hasattr(obj, "get_path_name"):
            try:
                return str(obj.get_path_name())
            except Exception:
                pass
        return str(obj)

    @staticmethod
    def _short_name(obj: Any, fallback: str = "Asset") -> str:
        raw = _StaticInstanceBatcher._asset_key(obj)
        tail = raw.rsplit("/", 1)[-1].split(".")[0]
        cleaned = "".join(ch if (ch.isalnum() or ch == "_") else "_" for ch in tail)
        return (cleaned or fallback)[:28]

    def add_instance(
        self,
        group_label: str,
        folder: str,
        mesh: Any,
        loc_cm: Tuple[float, float, float],
        rot_pyr: Tuple[float, float, float],
        scale_xyz: Tuple[float, float, float],
        *,
        material_overrides: Optional[Dict[int, Any]] = None,
        collision: bool = True,
        cast_shadow: bool = True,
        affect_sdf: bool = True,
        can_step_up: bool = False,
        start_cull_cm: int = 0,
        end_cull_cm: int = 0,
        prefer_ism: bool = False,
        fallback_label: str = "",
        hidden_in_game: bool = False,
        ignore_visibility_trace: bool = False,
    ) -> None:
        if mesh is None:
            return
        sx, sy, sz = float(scale_xyz[0]), float(scale_xyz[1]), float(scale_xyz[2])
        ov_clean: Dict[int, Any] = {
            int(k): v for k, v in (material_overrides or {}).items() if v is not None
        }
        entry = {
            "mesh": mesh,
            "loc_cm": (float(loc_cm[0]), float(loc_cm[1]), float(loc_cm[2])),
            "rot_pyr": (float(rot_pyr[0]), float(rot_pyr[1]), float(rot_pyr[2])),
            "scale_xyz": (sx, sy, sz),
            "material_overrides": ov_clean,
            "collision": bool(collision),
            "cast_shadow": bool(cast_shadow) and not bool(hidden_in_game),
            "affect_sdf": bool(affect_sdf) and not bool(hidden_in_game),
            "can_step_up": bool(can_step_up),
            "start_cull_cm": int(max(0, start_cull_cm)),
            "end_cull_cm": int(max(0, end_cull_cm)),
            "prefer_ism": bool(prefer_ism),
            "hidden_in_game": bool(hidden_in_game),
            "ignore_visibility_trace": bool(ignore_visibility_trace),
            "folder": folder,
            "fallback_label": fallback_label or f"{group_label}_Fallback",
        }
        # Negative scale breaks ISM winding in some passes; route safely to individual StaticMeshActor
        if sx <= 0.0 or sy <= 0.0 or sz <= 0.0:
            self.unbatched_fallbacks.append(entry)
            return

        grp = self.groups.setdefault(group_label, {"folder": folder, "buckets": {}})
        ov_key = tuple((k, self._asset_key(ov_clean[k])) for k in sorted(ov_clean.keys()))
        bkey = (
            self._asset_key(mesh),
            ov_key,
            entry["collision"],
            entry["cast_shadow"],
            entry["affect_sdf"],
            entry["can_step_up"],
            entry["start_cull_cm"],
            entry["end_cull_cm"],
            entry["prefer_ism"],
            entry["hidden_in_game"],
            entry["ignore_visibility_trace"],
        )
        bucket = grp["buckets"].get(bkey)
        if bucket is None:
            bucket = {
                "mesh": mesh,
                "material_overrides": ov_clean,
                "collision": entry["collision"],
                "cast_shadow": entry["cast_shadow"],
                "affect_sdf": entry["affect_sdf"],
                "can_step_up": entry["can_step_up"],
                "start_cull_cm": entry["start_cull_cm"],
                "end_cull_cm": entry["end_cull_cm"],
                "prefer_ism": entry["prefer_ism"],
                "hidden_in_game": entry["hidden_in_game"],
                "ignore_visibility_trace": entry["ignore_visibility_trace"],
                "instances": [],
            }
            grp["buckets"][bkey] = bucket
        bucket["instances"].append(entry)

    def _spawn_fallback_entries(self, ctx: Any, entries: Sequence[Dict[str, Any]]) -> int:
        spawned = 0
        for idx, e in enumerate(entries):
            rot = unreal.Rotator(roll=e["rot_pyr"][2], pitch=e["rot_pyr"][0], yaw=e["rot_pyr"][1])
            act = ctx.spawn_actor(
                unreal.StaticMeshActor,
                e["loc_cm"],
                rot,
                label=f"{e['fallback_label']}_{idx + 1}",
                folder=e["folder"],
            )
            if act is None:
                continue
            if hasattr(act, "set_actor_tick_enabled"):
                try:
                    act.set_actor_tick_enabled(False)
                except Exception:
                    pass
            smc = ctx.safe_get_prop(act, "static_mesh_component")
            if smc is not None:
                smc.set_static_mesh(e["mesh"])
                for s_idx, mat in e["material_overrides"].items():
                    try:
                        smc.set_material(s_idx, mat)
                    except Exception:
                        pass
                _apply_static_mesh_component_hygiene(
                    ctx,
                    smc,
                    cast_shadow=e["cast_shadow"],
                    collision=e["collision"],
                    affect_sdf=e["affect_sdf"],
                    can_step_up=e["can_step_up"],
                    max_draw_distance=float(e["end_cull_cm"]),
                    hidden_in_game=bool(e.get("hidden_in_game", False)),
                    ignore_visibility_trace=bool(e.get("ignore_visibility_trace", False)),
                )
            if e.get("hidden_in_game", False) and hasattr(act, "set_actor_hidden_in_game"):
                try:
                    act.set_actor_hidden_in_game(True)
                except Exception:
                    pass
            act.set_actor_scale3d(unreal.Vector(*e["scale_xyz"]))
            spawned += 1
        return spawned

    def flush(self, ctx: Any) -> Dict[str, int]:
        stats = {
            "batch_actors": 0,
            "ism_components": 0,
            "hism_components": 0,
            "instances_batched": 0,
            "fallback_actors": 0,
        }
        sub_sys = ctx.get_subsystem("SubobjectDataSubsystem") if hasattr(ctx, "get_subsystem") else None
        data_lib = getattr(unreal, "SubobjectDataBlueprintFunctionLibrary", None)
        ism_cls = getattr(unreal, "InstancedStaticMeshComponent", None)
        hism_cls = getattr(unreal, "HierarchicalInstancedStaticMeshComponent", ism_cls)

        for group_label, ginfo in self.groups.items():
            buckets = [b for b in ginfo["buckets"].values() if b["instances"]]
            if not buckets:
                continue
            if sub_sys is None or data_lib is None or ism_cls is None:
                for b in buckets:
                    stats["fallback_actors"] += self._spawn_fallback_entries(ctx, b["instances"])
                continue

            actor = ctx.spawn_actor(
                unreal.Actor,
                (0.0, 0.0, 0.0),
                unreal.Rotator(roll=0.0, pitch=0.0, yaw=0.0),
                label=group_label,
                folder=ginfo["folder"],
            )
            if actor is None:
                for b in buckets:
                    stats["fallback_actors"] += self._spawn_fallback_entries(ctx, b["instances"])
                continue
            if hasattr(actor, "set_actor_tick_enabled"):
                try:
                    actor.set_actor_tick_enabled(False)
                except Exception:
                    pass

            handles = list(sub_sys.k2_gather_subobject_data_for_instance(actor) or [])
            if not handles:
                for b in buckets:
                    stats["fallback_actors"] += self._spawn_fallback_entries(ctx, b["instances"])
                continue

            # Ensure container Actor has a STATIC SceneComponent root BEFORE adding child ISM/HISM components!
            root_h = None
            for h in handles:
                try:
                    sd = data_lib.get_data(h)
                    if data_lib.is_root_component(sd):
                        root_h = h
                        rc = data_lib.get_object(sd)
                        if rc is not None and hasattr(unreal, "ComponentMobility"):
                            ctx.safe_set_prop(rc, "mobility", unreal.ComponentMobility.STATIC)
                        break
                except Exception:
                    pass
            if root_h is None:
                p_root = unreal.AddNewSubobjectParams()
                ctx.safe_set_prop(p_root, "parent_handle", handles[0])
                ctx.safe_set_prop(p_root, "new_class", unreal.SceneComponent)
                ctx.safe_set_prop(p_root, "blueprint_context", None)
                root_h, _fail = sub_sys.add_new_subobject(p_root)
                try:
                    sub_sys.rename_subobject(root_h, unreal.Text("BatchRoot"))
                except Exception:
                    pass
                try:
                    rc = data_lib.get_object(data_lib.get_data(root_h))
                    if rc is not None and hasattr(unreal, "ComponentMobility"):
                        ctx.safe_set_prop(rc, "mobility", unreal.ComponentMobility.STATIC)
                except Exception:
                    pass

            group_comp_ok = 0
            for b_idx, b in enumerate(buckets):
                use_ism = bool(b["prefer_ism"]) or hism_cls is None
                comp_cls = ism_cls if use_ism else hism_cls
                p_comp = unreal.AddNewSubobjectParams()
                ctx.safe_set_prop(p_comp, "parent_handle", root_h)
                ctx.safe_set_prop(p_comp, "new_class", comp_cls)
                ctx.safe_set_prop(p_comp, "blueprint_context", None)
                new_h, fail_reason = sub_sys.add_new_subobject(p_comp)
                comp = None
                try:
                    if new_h is not None and data_lib.is_handle_valid(new_h):
                        comp = data_lib.get_object(data_lib.get_data(new_h))
                except Exception:
                    comp = None
                if comp is None:
                    ctx.log_warn(
                        f"[1F_Batch] Failed adding {comp_cls.__name__} on {group_label}: {fail_reason}; falling back."
                    )
                    stats["fallback_actors"] += self._spawn_fallback_entries(ctx, b["instances"])
                    continue

                mesh_tag = self._short_name(b["mesh"], "Mesh")
                first_mat = next(iter(b["material_overrides"].values()), None)
                mat_tag = self._short_name(first_mat, "DefMat") if first_mat is not None else "DefMat"
                cname = f"{'ISM' if use_ism else 'HISM'}_{b_idx:02d}_{mesh_tag}_{mat_tag}"
                try:
                    sub_sys.rename_subobject(new_h, unreal.Text(cname))
                except Exception:
                    pass

                # Configure mesh, material overrides, mobility, collision, SDF, and culling BEFORE add_instances!
                comp.set_static_mesh(b["mesh"])
                for s_idx, mat in b["material_overrides"].items():
                    try:
                        comp.set_material(s_idx, mat)
                    except Exception:
                        pass
                _apply_static_mesh_component_hygiene(
                    ctx,
                    comp,
                    cast_shadow=b["cast_shadow"],
                    collision=b["collision"],
                    affect_sdf=b["affect_sdf"],
                    can_step_up=b["can_step_up"],
                    max_draw_distance=0.0,  # Per-instance culling uses set_cull_distances below
                    hidden_in_game=bool(b.get("hidden_in_game", False)),
                    ignore_visibility_trace=bool(b.get("ignore_visibility_trace", False)),
                )
                if b["end_cull_cm"] > 0:
                    try:
                        comp.set_cull_distances(int(b["start_cull_cm"]), int(b["end_cull_cm"]))
                    except Exception:
                        ctx.safe_set_prop(comp, "instance_start_cull_distance", int(b["start_cull_cm"]))
                        ctx.safe_set_prop(comp, "instance_end_cull_distance", int(b["end_cull_cm"]))

                transforms = [
                    unreal.Transform(
                        location=unreal.Vector(*e["loc_cm"]),
                        rotation=unreal.Rotator(roll=e["rot_pyr"][2], pitch=e["rot_pyr"][0], yaw=e["rot_pyr"][1]),
                        scale=unreal.Vector(*e["scale_xyz"]),
                    )
                    for e in b["instances"]
                ]
                added_ok = False
                if hasattr(comp, "add_instances"):
                    try:
                        comp.add_instances(transforms, False, True, False)
                        added_ok = True
                    except Exception:
                        added_ok = False
                if not added_ok:
                    for tr in transforms:
                        comp.add_instance(tr, True)

                group_comp_ok += 1
                if use_ism:
                    stats["ism_components"] += 1
                else:
                    stats["hism_components"] += 1
                stats["instances_batched"] += len(transforms)

            if group_comp_ok > 0:
                stats["batch_actors"] += 1

        if self.unbatched_fallbacks:
            stats["fallback_actors"] += self._spawn_fallback_entries(ctx, self.unbatched_fallbacks)
        return stats


def _spawn_meter_conduit_extensions(
    ctx: Any,
    cube_sm: Any,
    cyl_sm: Any,
    meters: Sequence[Dict[str, Any]],
    mis: Dict[str, Any],
    folder: str,
    batcher: Optional[_StaticInstanceBatcher] = None,
) -> int:
    """
    Seamlessly extend SM_Blender_MeterBox_90s's exact twin top conduits up to the ceiling slab (Z=320cm)
    and cap its single bottom conduit cleanly into a wall junction box.
    Exact calibrated Blender->UE5 transform proof (sx=0.58, sy=0.7463, sz=0.617, back_offset=-6.0cm):
      - Local +X_ue = front_normal, local +Y_ue = right-hand tangent (-ny, nx)
      - Twin top pipes sit at local (X_ue = +4.63cm from back, Y_ue = +10.44cm & +4.64cm, top Z = +56.46cm)
      - Bottom single pipe sits at local (X_ue = +4.63cm from back, Y_ue = 0.0cm, bottom Z = -53.99cm)
    All decorative pieces use cast_shadow=False, NO_COLLISION, affect_sdf=False (zero VSM / SDF / physics cost).
    """
    if cyl_sm is None or cube_sm is None:
        return 0
    pipe_mat = mis.get("MI_Metal_GalvanizedPipe") or mis.get("MI_Metal_RustedIron")
    iron_mat = mis.get("MI_Metal_RustedIron") or pipe_mat
    count = 0
    for m in meters:
        mx, my, mz = m["location_cm"]
        nx, ny, _ = m["front_normal"]
        # Exact UE5 local +Y_ue axis matching yaw = atan2(ny, nx): (-ny, nx)
        ly_x, ly_y = -ny, nx
        # Cabinet back is at loc - normal * 6.0cm; conduit centers sit at +4.63cm in front of back -> -1.37cm from loc!
        bx = mx - nx * 1.37
        by = my - ny * 1.37
        # Twin top pipes on SM_Blender_MeterBox_90s reach mz + 56.46cm; overlap 4cm down (mz + 52.5cm) to ceiling (320cm)
        z_top_start = mz + 52.5
        z_top_len = max(20.0, CEILING_HEIGHT_CM - z_top_start + 2.0)
        z_top_mid = z_top_start + z_top_len * 0.5
        mid = str(m["id"])
        for c_idx, lat_y_cm in enumerate((10.44, 4.64)):
            px = bx + ly_x * lat_y_cm
            py = by + ly_y * lat_y_cm
            _spawn_shape(
                ctx,
                cyl_sm,
                (px, py, z_top_mid),
                (0.025, 0.025, z_top_len / 100.0),
                pipe_mat,
                f"MeterConduitTop_{mid}_{c_idx + 1}",
                folder,
                cast_shadow=False,
                collision=False,
                batcher=batcher,
                batch_group="Batch_1F_TrimAndConduit",
                affect_sdf=False,
                start_cull_cm=1550,
                end_cull_cm=1850,
            )
        # Galvanized twin-pipe wall-saddle strap + ceiling flange centered cleanly on the twin pipes (Y_ue = +7.54cm)
        mid_y_cm = 7.54
        cx_top = bx + ly_x * mid_y_cm
        cy_top = by + ly_y * mid_y_cm
        is_x_norm = abs(nx) > 0.5
        strap_size = (4.6, 13.0, 2.8) if is_x_norm else (13.0, 4.6, 2.8)
        flange_size = (6.0, 15.0, 4.2) if is_x_norm else (15.0, 6.0, 4.2)
        _spawn_box(ctx, cube_sm, (cx_top, cy_top, z_top_mid), strap_size, iron_mat, f"MeterStrapTop_{mid}", folder, False, False, batcher=batcher, batch_group="Batch_1F_TrimAndConduit", affect_sdf=False, start_cull_cm=1550, end_cull_cm=1850)
        _spawn_box(ctx, cube_sm, (cx_top, cy_top, CEILING_HEIGHT_CM - 2.1), flange_size, iron_mat, f"MeterCeilFlange_{mid}", folder, False, False, batcher=batcher, batch_group="Batch_1F_TrimAndConduit", affect_sdf=False, start_cull_cm=1550, end_cull_cm=1850)
        # Neat wall-entry junction collar at bottom single pipe termination (Y_ue = 0.0, Z = mz - 53.5cm)
        junc_size = (5.4, 9.5, 8.0) if is_x_norm else (9.5, 5.4, 8.0)
        _spawn_box(ctx, cube_sm, (bx, by, mz - 53.5), junc_size, iron_mat, f"MeterBotJunction_{mid}", folder, False, False, batcher=batcher, batch_group="Batch_1F_TrimAndConduit", affect_sdf=False, start_cull_cm=1550, end_cull_cm=1850)

        # Restrained 1999 visual discovery landmarks above every meter box (ZERO shadow-light / VSM overhead!):
        # 1) Brushed brass specular visor header seated cleanly above cabinet roof (Z = mz + 31.5cm = 185.5cm)
        #    so flashlight beams catch a crisp metallic glint down dark corridors.
        brass_mat = mis.get("MI_Terrazzo_BrassStrip") or pipe_mat
        pilot_mat = mis.get("MI_Emissive_Bulb_WarmPool") or brass_mat
        hx = mx + nx * 11.4
        hy = my + ny * 11.4
        hood_size = (2.4, 44.0, 4.4) if is_x_norm else (44.0, 2.4, 4.4)
        bar_size = (2.2, 41.0, 2.8) if is_x_norm else (41.0, 2.2, 2.8)
        _spawn_box(ctx, cube_sm, (hx - nx * 1.4, hy - ny * 1.4, mz + 31.8), hood_size, iron_mat, f"MeterHeaderHood_{mid}", folder, False, False, batcher=batcher, batch_group="Batch_1F_TrimAndConduit", affect_sdf=False, start_cull_cm=1550, end_cull_cm=1850)
        _spawn_box(ctx, cube_sm, (hx, hy, mz + 31.8), bar_size, brass_mat, f"MeterReflectorBar_{mid}", folder, False, False, batcher=batcher, batch_group="Batch_1F_TrimAndConduit", affect_sdf=False, start_cull_cm=1550, end_cull_cm=1850)
        # 2) Tiny recessed 1999 power-pilot indicator lamp on upper-left wall above cabinet (Y_ue = -14.0cm, clear of twin pipes)
        pil_x = mx - nx * 3.0 + ly_x * (-14.0)
        pil_y = my - ny * 3.0 + ly_y * (-14.0)
        bezel_size = (3.2, 5.8, 5.8) if is_x_norm else (5.8, 3.2, 5.8)
        jewel_size = (2.4, 2.6, 2.6) if is_x_norm else (2.6, 2.4, 2.6)
        _spawn_box(ctx, cube_sm, (pil_x, pil_y, mz + 39.0), bezel_size, iron_mat, f"MeterPilotBezel_{mid}", folder, False, False, batcher=batcher, batch_group="Batch_1F_TrimAndConduit", affect_sdf=False, start_cull_cm=1550, end_cull_cm=1850)
        _spawn_box(
            ctx,
            cube_sm,
            (pil_x + nx * 1.2, pil_y + ny * 1.2, mz + 39.0),
            jewel_size,
            pilot_mat,
            f"MeterPilotJewel_{mid}",
            folder,
            False,
            False,
            batcher=batcher,
            batch_group="Batch_1F_TrimAndConduit",
            affect_sdf=False,
            start_cull_cm=1550,
            end_cull_cm=1850,
        )
        count += 1
    return count


def _spawn_shape(
    ctx: Any,
    mesh: Any,
    loc_cm: Tuple[float, float, float],
    scale_xyz: Tuple[float, float, float],
    mat: Any,
    label: str,
    folder: str,
    rot_pyr: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    cast_shadow: bool = True,
    collision: bool = False,
    *,
    batcher: Optional[_StaticInstanceBatcher] = None,
    batch_group: str = "Batch_1F_TrimAndConduit",
    affect_sdf: Optional[bool] = None,
    can_step_up: bool = False,
    start_cull_cm: int = 0,
    end_cull_cm: int = 0,
) -> Optional[Any]:
    """Spawn or batch a basic UE5 primitive StaticMesh (Cube/Cylinder/Cone/Sphere) with clean transform."""
    if mesh is None:
        return None
    sdf_flag = bool(collision) if affect_sdf is None else bool(affect_sdf)
    if batcher is not None:
        batcher.add_instance(
            batch_group,
            folder,
            mesh,
            loc_cm,
            rot_pyr,
            scale_xyz,
            material_overrides={0: mat} if mat is not None else None,
            collision=collision,
            cast_shadow=cast_shadow,
            affect_sdf=sdf_flag,
            can_step_up=can_step_up,
            start_cull_cm=start_cull_cm,
            end_cull_cm=end_cull_cm,
            prefer_ism=False,
            fallback_label=label,
        )
        return None
    rot = unreal.Rotator(roll=float(rot_pyr[2]), pitch=float(rot_pyr[0]), yaw=float(rot_pyr[1]))
    act = ctx.spawn_actor(unreal.StaticMeshActor, loc_cm, rot, label=label, folder=folder)
    if act is None:
        return None
    if hasattr(act, "set_actor_tick_enabled"):
        try:
            act.set_actor_tick_enabled(False)
        except Exception:
            pass
    smc = ctx.safe_get_prop(act, "static_mesh_component")
    if smc is not None:
        smc.set_static_mesh(mesh)
        if mat is not None:
            smc.set_material(0, mat)
        _apply_static_mesh_component_hygiene(
            ctx,
            smc,
            cast_shadow=cast_shadow,
            collision=collision,
            affect_sdf=sdf_flag,
            can_step_up=can_step_up,
            max_draw_distance=float(end_cull_cm),
        )
    act.set_actor_scale3d(unreal.Vector(float(scale_xyz[0]), float(scale_xyz[1]), float(scale_xyz[2])))
    return act


def _spawn_sculpted_furniture_piece(
    ctx: Any,
    cube_sm: Any,
    cyl_sm: Any,
    fn: Dict[str, Any],
    mis: Dict[str, Any],
    batcher: Optional[_StaticInstanceBatcher] = None,
) -> None:
    """
    Build multi-part grounded 1999 architectural furniture silhouettes strictly within each item's
    validated AABB (legs, tabletop, apron rails, drawers, washroom concrete trough + plumbing risers,
    101 Chinese low bed frame, Tool Room workbench) — zero monolithic Minecraft blocks!
    """
    cx, cy, cz = fn["center_cm"]
    sx, sy, sz = fn["size_cm"]
    style = fn.get("style", "table")
    fid = fn["id"]
    folder = "02_1F_ClutterProps/Furniture"
    main_mat = mis.get(fn["mat"]) or mis.get("MI_Wood_AgedDoor")
    trim_mat = mis.get("MI_Wood_PeelingPaint") or main_mat
    brass_mat = mis.get("MI_Brass_Hardware") or mis.get("MI_Metal_RustedIron")
    pipe_mat = mis.get("MI_Metal_GalvanizedPipe") or mis.get("MI_Metal_RustedIron")
    conc_mat = mis.get("MI_Concrete_StructuralDamp") or main_mat
    wet_mat = mis.get("MI_Night_BasinWater") or mis.get("MI_Exterior_WindowDark") or conc_mat
    bgrp = "Batch_1F_Furniture"

    # Full-height Z=[0..190cm] invisible pawn blocker so BP_PTPlayerPawn (Z=160, R=28cm sphere) cannot clip through furniture,
    # while ignoring ECC_Visibility/ECC_Camera so crosshair [E] traces to keys/notes/meters pass unobstructed!
    add_prop_pawn_blocker(
        ctx,
        cube_sm,
        batcher,
        "Batch_1F_PawnBlockers",
        "02_1F_ClutterProps/Collision",
        None,
        (cx, cy, 0.0),
        0.0,
        (1.0, 1.0, 1.0),
        fallback_dims_cm=(max(16.0, sx - 2.0), max(16.0, sy - 2.0), 190.0),
        label=f"PawnBlocker_{fid}",
    )

    if style == "wash_sink":
        # Hollowed 1999 concrete public washroom sink trough resting on two concrete piers + riser pipes
        pier_h = sz - 26.0
        for side_tag, y_off in (("L", -sy * 0.36), ("R", sy * 0.36)):
            _spawn_box(ctx, cube_sm, (cx, cy + y_off, pier_h * 0.5), (sx - 8.0, 14.0, pier_h), conc_mat, f"{fid}_Pier{side_tag}", folder, True, True, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1700, end_cull_cm=2000)
        # Trough bottom slab + 4 raised rim walls + standing animated ripple water surface (Z=75.5cm, realistic half-filled basin!)
        base_z = pier_h + 4.0
        _spawn_box(ctx, cube_sm, (cx, cy, base_z), (sx, sy, 8.0), conc_mat, f"{fid}_BasinFloor", folder, True, True, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1700, end_cull_cm=2000)
        water_z = pier_h + 8.0 + 9.5
        _spawn_box(ctx, cube_sm, (cx, cy, water_z), (sx - 13.6, sy - 13.6, 1.2), wet_mat, f"{fid}_WetSheen", folder, False, False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1750)
        rim_h = 18.0
        rim_z = pier_h + 8.0 + rim_h * 0.5
        _spawn_box(ctx, cube_sm, (cx - sx * 0.5 + 3.5, cy, rim_z), (7.0, sy, rim_h), conc_mat, f"{fid}_RimS", folder, True, True, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1700, end_cull_cm=2000)
        _spawn_box(ctx, cube_sm, (cx + sx * 0.5 - 3.5, cy, rim_z), (7.0, sy, rim_h), conc_mat, f"{fid}_RimN", folder, True, True, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1700, end_cull_cm=2000)
        _spawn_box(ctx, cube_sm, (cx, cy - sy * 0.5 + 3.5, rim_z), (sx - 14.0, 7.0, rim_h), conc_mat, f"{fid}_RimW", folder, True, True, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1700, end_cull_cm=2000)
        _spawn_box(ctx, cube_sm, (cx, cy + sy * 0.5 - 3.5, rim_z), (sx - 14.0, 7.0, rim_h), conc_mat, f"{fid}_RimE", folder, True, True, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1700, end_cull_cm=2000)
        # Galvanized wall supply pipe + twin brass spigots above the basin
        if cyl_sm is not None:
            _spawn_shape(ctx, cyl_sm, (cx - sx * 0.5 + 4.0, cy, sz + 24.0), (0.026, 0.026, (sy - 12.0) / 100.0), pipe_mat, f"{fid}_SupplyPipe", folder, (0.0, 0.0, 90.0), False, False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1650)
            for sp_idx, y_off in enumerate((-sy * 0.24, sy * 0.24)):
                _spawn_shape(ctx, cyl_sm, (cx - sx * 0.5 + 11.0, cy + y_off, sz + 22.0), (0.020, 0.020, 0.14), brass_mat, f"{fid}_Faucet_{sp_idx + 1}", folder, (90.0, 0.0, 0.0), False, False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1650)
        return

    if style == "bed":
        # 101 Inner Bedroom low wooden Luohan bed frame (4 sturdy corner legs + slatted base + low rail)
        leg_h = sz - 12.0
        hx, hy = sx * 0.5 - 4.5, sy * 0.5 - 4.5
        for lx_tag, lx in (("S", -hx), ("N", hx)):
            for ly_tag, ly in (("W", -hy), ("E", hy)):
                _spawn_box(ctx, cube_sm, (cx + lx, cy + ly, leg_h * 0.5), (7.0, 7.0, leg_h), main_mat, f"{fid}_Leg_{lx_tag}{ly_tag}", folder, True, True, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1700, end_cull_cm=2000)
        _spawn_box(ctx, cube_sm, (cx, cy, leg_h + 6.0), (sx, sy, 12.0), main_mat, f"{fid}_Deck", folder, True, True, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1700, end_cull_cm=2000)
        # Raised back & side wooden bed railings (stays within AABB footprint)
        _spawn_box(ctx, cube_sm, (cx - sx * 0.5 + 3.0, cy, sz + 14.0), (5.5, sy, 28.0), trim_mat, f"{fid}_BackRail", folder, True, False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1550, end_cull_cm=1850)
        for side_tag, y_off in (("W", -sy * 0.5 + 3.0), ("E", sy * 0.5 - 3.0)):
            _spawn_box(ctx, cube_sm, (cx, cy + y_off, sz + 9.0), (sx, 5.0, 18.0), trim_mat, f"{fid}_SideRail_{side_tag}", folder, True, False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1550, end_cull_cm=1850)
        return

    # Standard 1999 Wooden Desk / Table / Workbench (beveled top + apron + 4 legs + stretchers + drawer!)
    top_t = 4.6
    leg_h = sz - top_t
    _spawn_box(ctx, cube_sm, (cx, cy, sz - top_t * 0.5), (sx, sy, top_t), main_mat, f"{fid}_Top", folder, True, True, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1700, end_cull_cm=2000)
    # Recessed apron skirt under tabletop
    apron_h = 11.0 if style != "workbench" else 9.0
    _spawn_box(ctx, cube_sm, (cx, cy, sz - top_t - apron_h * 0.5), (sx - 8.0, sy - 8.0, apron_h), trim_mat, f"{fid}_Apron", folder, True, True, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1700, end_cull_cm=2000)
    # 4 corner wooden legs
    leg_w = 6.2 if style == "workbench" else 5.2
    hx, hy = sx * 0.5 - 5.5, sy * 0.5 - 5.5
    for lx_tag, lx in (("S", -hx), ("N", hx)):
        for ly_tag, ly in (("W", -hy), ("E", hy)):
            _spawn_box(ctx, cube_sm, (cx + lx, cy + ly, leg_h * 0.5), (leg_w, leg_w, leg_h), main_mat, f"{fid}_Leg_{lx_tag}{ly_tag}", folder, True, True, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1700, end_cull_cm=2000)
    # Lower horizontal stretcher bars or workbench storage shelf
    if style == "workbench":
        _spawn_box(ctx, cube_sm, (cx, cy, 20.0), (sx - 10.0, sy - 10.0, 3.6), trim_mat, f"{fid}_LowerShelf", folder, True, True, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1700, end_cull_cm=2000)
    else:
        _spawn_box(ctx, cube_sm, (cx - hx, cy, 16.0), (3.5, sy - 11.0, 3.8), trim_mat, f"{fid}_StrS", folder, False, False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1650)
        _spawn_box(ctx, cube_sm, (cx + hx, cy, 16.0), (3.5, sy - 11.0, 3.8), trim_mat, f"{fid}_StrN", folder, False, False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1650)
        # Subtle brass drawer pull knob on front apron of Duty Office desks
        if fn.get("room_key") == "A" and cyl_sm is not None:
            _spawn_shape(ctx, cyl_sm, (cx, cy - sy * 0.5 + 2.0, sz - top_t - apron_h * 0.5), (0.026, 0.026, 0.032), brass_mat, f"{fid}_DrawerKnob", folder, (0.0, 0.0, 90.0), False, False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1650)


def _spawn_duty_desk_storytelling(
    ctx: Any,
    cube_sm: Any,
    cyl_sm: Any,
    cone_sm: Any,
    sph_sm: Any,
    note_loc_cm: Tuple[float, float, float],
    mis: Dict[str, Any],
    batcher: Optional[_StaticInstanceBatcher] = None,
) -> None:
    """
    Dress Lao Zhou's 1F Duty Office ledger table with a sculpted 1999 vintage green-shaded desk lamp
    and a classic white porcelain enamel cup beside the handwritten ledger page.
    """
    folder = "02_1F_ClutterProps/DutyOfficeStory"
    bgrp = "Batch_1F_Furniture"
    nx, ny = float(note_loc_cm[0]), float(note_loc_cm[1])
    table_z = 76.0
    iron_mat = mis.get("MI_Metal_RustedIron")
    brass_mat = mis.get("MI_Brass_Hardware") or iron_mat
    green_mat = mis.get("MI_Metal_GreenPaintedRust")
    porc_mat = mis.get("MI_Ceramic_Porcelain") or mis.get("MI_Wall_PlasterUpper")
    bulb_mat = mis.get("MI_Emissive_Bulb_WarmPool")

    # 1. Vintage green-enamel banker/utility desk lamp at corner of ledger table (+22, -22)
    lx, ly = nx + 24.0, ny - 22.0
    _spawn_shape(ctx, cyl_sm, (lx, ly, table_z + 1.4), (0.15, 0.15, 0.028), iron_mat, "DutyLamp_Base", folder, cast_shadow=True, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1650)
    _spawn_shape(ctx, cyl_sm, (lx, ly, table_z + 17.0), (0.018, 0.018, 0.30), brass_mat, "DutyLamp_Stem", folder, (0.0, 0.0, 0.0), cast_shadow=False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1650)
    _spawn_shape(ctx, cyl_sm, (lx - 4.0, ly + 4.0, table_z + 32.5), (0.016, 0.016, 0.14), brass_mat, "DutyLamp_Arm", folder, (48.0, 135.0, 0.0), cast_shadow=False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1650)
    _spawn_shape(ctx, cone_sm, (lx - 8.5, ly + 8.5, table_z + 30.5), (0.21, 0.21, 0.12), green_mat, "DutyLamp_Shade", folder, (-24.0, 135.0, 0.0), cast_shadow=True, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1650)
    _spawn_shape(ctx, sph_sm, (lx - 9.5, ly + 9.5, table_z + 25.2), (0.055, 0.055, 0.055), bulb_mat, "DutyLamp_Bulb", folder, cast_shadow=False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1650)

    # 2. Classic 1999 white porcelain enamel tea mug (搪瓷缸) resting beside ledger page (-24, +20)
    mx, my = nx - 24.0, ny + 20.0
    _spawn_shape(ctx, cyl_sm, (mx, my, table_z + 5.2), (0.088, 0.088, 0.104), porc_mat, "DutyCup_Body", folder, cast_shadow=True, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1650)
    _spawn_shape(ctx, cyl_sm, (mx, my, table_z + 10.3), (0.092, 0.092, 0.012), green_mat, "DutyCup_Rim", folder, cast_shadow=False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1650)
    _spawn_box(ctx, cube_sm, (mx - 5.4, my, table_z + 5.4), (3.6, 1.4, 5.6), porc_mat, "DutyCup_Handle", folder, cast_shadow=False, collision=False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1650)


def _clear_level_actors(ctx: Any) -> int:
    """Idempotently remove all non-system actors from the active level."""
    actor_sub = ctx.get_subsystem("EditorActorSubsystem")
    ell = getattr(unreal, "EditorLevelLibrary", None)
    existing: List[Any] = []
    if actor_sub is not None and hasattr(actor_sub, "get_all_level_actors"):
        existing = list(actor_sub.get_all_level_actors() or [])
    elif ell is not None and hasattr(ell, "get_all_level_actors"):
        existing = list(ell.get_all_level_actors() or [])

    skip_cls = {
        "WorldSettings",
        "Brush",
        "DefaultPhysicsVolume",
        "GameNetworkManager",
        "AbstractNavData",
        "GameplayDebuggerPlayerManager",
        "ChaosDebugDrawActor",
    }
    cleared = 0
    for act in existing:
        try:
            if act.get_class().get_name() in skip_cls:
                continue
            if actor_sub is not None and hasattr(actor_sub, "destroy_actor"):
                if actor_sub.destroy_actor(act):
                    cleared += 1
            elif ell is not None and hasattr(ell, "destroy_actor"):
                if ell.destroy_actor(act):
                    cleared += 1
        except Exception:
            pass
    return cleared


def _spawn_box(
    ctx: Any,
    cube_mesh: Any,
    center_cm: Tuple[float, float, float],
    size_cm: Tuple[float, float, float],
    mat: Any,
    label: str,
    folder: str,
    cast_shadow: bool = True,
    collision: bool = True,
    yaw_deg: float = 0.0,
    *,
    batcher: Optional[_StaticInstanceBatcher] = None,
    batch_group: str = "Batch_1F_ArchStatic",
    affect_sdf: Optional[bool] = None,
    can_step_up: bool = False,
    start_cull_cm: int = 0,
    end_cull_cm: int = 0,
) -> Optional[Any]:
    """Spawn or batch a scaled /Engine/BasicShapes/Cube (100cm unit cube) at exact world cm bounds."""
    scale_xyz = (
        max(0.005, float(size_cm[0]) / 100.0),
        max(0.005, float(size_cm[1]) / 100.0),
        max(0.005, float(size_cm[2]) / 100.0),
    )
    sdf_flag = bool(collision) if affect_sdf is None else bool(affect_sdf)
    if batcher is not None:
        batcher.add_instance(
            batch_group,
            folder,
            cube_mesh,
            center_cm,
            (0.0, float(yaw_deg), 0.0),
            scale_xyz,
            material_overrides={0: mat} if mat is not None else None,
            collision=collision,
            cast_shadow=cast_shadow,
            affect_sdf=sdf_flag,
            can_step_up=can_step_up,
            start_cull_cm=start_cull_cm,
            end_cull_cm=end_cull_cm,
            prefer_ism=False,
            fallback_label=label,
        )
        return None
    rot = unreal.Rotator(roll=0.0, pitch=0.0, yaw=float(yaw_deg))
    act = ctx.spawn_actor(unreal.StaticMeshActor, center_cm, rot, label=label, folder=folder)
    if act is None:
        return None
    if hasattr(act, "set_actor_tick_enabled"):
        try:
            act.set_actor_tick_enabled(False)
        except Exception:
            pass
    smc = ctx.safe_get_prop(act, "static_mesh_component")
    if smc is not None:
        smc.set_static_mesh(cube_mesh)
        if mat is not None:
            smc.set_material(0, mat)
        _apply_static_mesh_component_hygiene(
            ctx,
            smc,
            cast_shadow=cast_shadow,
            collision=collision,
            affect_sdf=sdf_flag,
            can_step_up=can_step_up,
            max_draw_distance=float(end_cull_cm),
        )
    act.set_actor_scale3d(unreal.Vector(*scale_xyz))
    return act


def add_prop_pawn_blocker(
    ctx: Any,
    cube_mesh: Any,
    batcher: Optional[_StaticInstanceBatcher],
    batch_group: str,
    folder: str,
    sm: Any,
    loc_cm: Tuple[float, float, float],
    yaw_deg: float,
    scale_xyz: Tuple[float, float, float] = (1.0, 1.0, 1.0),
    *,
    fallback_dims_cm: Optional[Tuple[float, float, float]] = None,
    label: str = "PawnBlocker",
    blocker_height_cm: float = 190.0,
) -> Optional[Any]:
    """
    Create or batch a tight rotated Z=[0..190cm] invisible blocking volume matching a floor prop's exact XY
    bounding footprint so BP_PTPlayerPawn (DefaultPawn sphere R=28cm constrained at Z=160cm) stops cleanly
    against tables, stools, bicycles, suitcases, crates, cabinets, and PalmetroCity trash bags!
    Sets ECC_Visibility=IGNORE & ECC_Camera=IGNORE so crosshair [E] traces to keys/notes/meters never jam.
    """
    if cube_mesh is None:
        return None
    sx_s, sy_s, _sz_s = float(scale_xyz[0]), float(scale_xyz[1]), float(scale_xyz[2])
    local_cx, local_cy = 0.0, 0.0
    dim_x, dim_y = 0.0, 0.0
    if sm is not None and hasattr(sm, "get_bounding_box"):
        try:
            bb = sm.get_bounding_box()
            bmin, bmax = bb.min, bb.max
            dim_x = max(12.0, float(bmax.x - bmin.x) * abs(sx_s))
            dim_y = max(12.0, float(bmax.y - bmin.y) * abs(sy_s))
            local_cx = float(bmin.x + bmax.x) * 0.5 * sx_s
            local_cy = float(bmin.y + bmax.y) * 0.5 * sy_s
        except Exception:
            dim_x, dim_y = 0.0, 0.0
    if (dim_x <= 0.0 or dim_y <= 0.0) and fallback_dims_cm is not None:
        dim_x = max(12.0, float(fallback_dims_cm[0]) * abs(sx_s))
        dim_y = max(12.0, float(fallback_dims_cm[1]) * abs(sy_s))
    if dim_x <= 0.0 or dim_y <= 0.0:
        return None

    # Trim 4% margin (max 2.5cm) for tight natural feel without invisible air cushioning
    dim_x = max(14.0, dim_x - min(2.5, dim_x * 0.04))
    dim_y = max(14.0, dim_y - min(2.5, dim_y * 0.04))
    rad = math.radians(float(yaw_deg))
    wx = float(loc_cm[0]) + local_cx * math.cos(rad) - local_cy * math.sin(rad)
    wy = float(loc_cm[1]) + local_cx * math.sin(rad) + local_cy * math.cos(rad)
    wz = float(blocker_height_cm) * 0.5
    b_scale = (dim_x / 100.0, dim_y / 100.0, float(blocker_height_cm) / 100.0)

    if batcher is not None:
        batcher.add_instance(
            batch_group,
            folder,
            cube_mesh,
            (wx, wy, wz),
            (0.0, float(yaw_deg), 0.0),
            b_scale,
            material_overrides=None,
            collision=True,
            cast_shadow=False,
            affect_sdf=False,
            can_step_up=False,
            prefer_ism=False,
            fallback_label=label,
            hidden_in_game=True,
            ignore_visibility_trace=True,
        )
        return None

    act = ctx.spawn_actor(
        unreal.StaticMeshActor,
        (wx, wy, wz),
        unreal.Rotator(roll=0.0, pitch=0.0, yaw=float(yaw_deg)),
        label=label,
        folder=folder,
    )
    if act is None:
        return None
    if hasattr(act, "set_actor_tick_enabled"):
        try:
            act.set_actor_tick_enabled(False)
        except Exception:
            pass
    if hasattr(act, "set_actor_hidden_in_game"):
        try:
            act.set_actor_hidden_in_game(True)
        except Exception:
            pass
    smc = ctx.safe_get_prop(act, "static_mesh_component")
    if smc is not None:
        smc.set_static_mesh(cube_mesh)
        _apply_static_mesh_component_hygiene(
            ctx,
            smc,
            cast_shadow=False,
            collision=True,
            affect_sdf=False,
            can_step_up=False,
            hidden_in_game=True,
            ignore_visibility_trace=True,
        )
    act.set_actor_scale3d(unreal.Vector(*b_scale))
    return act


def spawn_exterior_courtyard_backdrop(
    ctx: Any,
    plane_sm: Any,
    plane_u: Tuple[float, float, float],
    plane_v: Tuple[float, float, float],
    wall_center_cm: Tuple[float, float, float],
    in_normal: Tuple[float, float, float],
    mis: Dict[str, Any],
    label: str,
    folder: str,
    *,
    is_lightwell: bool = False,
    backdrop_dist_cm: float = 520.0,
    dims_cm: Optional[Tuple[float, float]] = None,
    add_rain_curtain: bool = True,
    rain_dims_cm: Tuple[float, float] = (240.0, 220.0),
) -> None:
    """Place a moody 1999 rainy-night courtyard or lightwell exterior panorama + optional falling rain curtain."""
    if plane_sm is None:
        return
    nx, ny = float(in_normal[0]), float(in_normal[1])
    ox, oy = -nx, -ny
    wx, wy = float(wall_center_cm[0]), float(wall_center_cm[1])
    bg_mi = mis.get("MI_Night_LightwellBackdrop" if is_lightwell else "MI_Night_CourtyardBackdrop")
    if bg_mi is not None:
        bg_dims = dims_cm if dims_cm is not None else ((360.0, 320.0) if is_lightwell else (780.0, 560.0))
        bg_z = 165.0 if is_lightwell else 192.0
        bg_loc = (wx + ox * float(backdrop_dist_cm), wy + oy * float(backdrop_dist_cm), bg_z)
        _spawn_wall_card(
            ctx,
            plane_sm,
            plane_u,
            plane_v,
            bg_loc,
            (nx, ny, 0.0),
            bg_dims,
            bg_mi,
            f"{label}_Backdrop",
            folder,
            standoff_cm=0.0,
            end_cull_cm=2800,
        )
    if add_rain_curtain:
        rain_mi = mis.get("MI_Rain_Streak_Near") or mis.get("MI_Rain_Streak_Mid")
        if rain_mi is not None:
            r_loc = (wx + ox * 46.0, wy + oy * 46.0, 170.0)
            _spawn_wall_card(
                ctx,
                plane_sm,
                plane_u,
                plane_v,
                r_loc,
                (nx, ny, 0.0),
                rain_dims_cm,
                rain_mi,
                f"{label}_Rain",
                folder,
                standoff_cm=0.0,
                end_cull_cm=2200,
            )


def build_real_exterior_window(
    ctx: Any,
    cube_sm: Any,
    plane_sm: Any,
    plane_u: Tuple[float, float, float],
    plane_v: Tuple[float, float, float],
    *,
    wall_center_xy: Tuple[float, float],
    wall_length_cm: float,
    wall_thick_cm: float,
    is_x_aligned: bool,
    in_normal: Tuple[float, float, float],
    dado_mat: Any,
    upper_mat: Any,
    rail_mat: Any,
    mis: Dict[str, Any],
    spec: Dict[str, Any],
    arch_folder: str,
    ext_folder: str,
    light_folder: str,
    batcher: Optional[_StaticInstanceBatcher] = None,
    arch_batch_group: str = "Batch_1F_ArchStatic",
    trim_batch_group: str = "Batch_1F_TrimAndConduit",
    blocker_batch_group: str = "Batch_1F_PawnBlockers",
    light_prefix: str = "Light_RealWin_",
) -> None:
    """
    Physically pierce a genuine exterior wall segment (outside == VOID) with a real see-through
    window opening (below-sill wall + above-lintel wall + left/right piers), mount SM_Blender_Window_Real
    (pivot=cutout center, nominal 160x115cm, interior +Y_ue, yaw=atan2(-nx, ny)) with rainy translucent glass,
    place a layered 1999 rainy-night courtyard/lightwell backdrop + rain curtain outside, and spawn ONE
    shadow-casting exterior rain-night SpotLight OUTSIDE shooting IN through the real opening!
    """
    cx, cy = float(wall_center_xy[0]), float(wall_center_xy[1])
    nx, ny = float(in_normal[0]), float(in_normal[1])
    ox, oy = -nx, -ny
    label = str(spec["label"])
    win_w = min(float(spec.get("win_width_cm", 160.0)), wall_length_cm - 56.0)
    sill_z = float(spec.get("sill_z_cm", 110.0))
    lintel_z = float(spec.get("lintel_z_cm", 225.0))
    win_h = max(60.0, lintel_z - sill_z)
    win_mid_z = (sill_z + lintel_z) * 0.5
    pier_w = max(24.0, (wall_length_cm - win_w) * 0.5)
    pier_off = (win_w + pier_w) * 0.5

    def _wbox(x: float, y: float, z: float, along: float, across: float, height: float, mat: Any, tag: str, col: bool = True, shd: bool = True, grp: str = arch_batch_group, sdf: bool = True) -> None:
        sx = along if is_x_aligned else across
        sy = across if is_x_aligned else along
        _spawn_box(
            ctx, cube_sm, (x, y, z), (sx, sy, height), mat, f"{label}_{tag}", arch_folder,
            cast_shadow=shd, collision=col, batcher=batcher, batch_group=grp, affect_sdf=sdf,
        )

    # 1) Pierced solid masonry wall around the real opening: below sill, above lintel, left & right piers
    _wbox(cx, cy, sill_z * 0.5, wall_length_cm, wall_thick_cm, sill_z, dado_mat, "BelowSill")
    top_h = max(12.0, CEILING_HEIGHT_CM - lintel_z)
    _wbox(cx, cy, lintel_z + top_h * 0.5, wall_length_cm, wall_thick_cm, top_h, upper_mat, "AboveLintel")
    for side_tag, sgn in (("L", -1.0), ("R", 1.0)):
        px = cx + (sgn * pier_off if is_x_aligned else 0.0)
        py = cy + (0.0 if is_x_aligned else sgn * pier_off)
        if sill_z < DADO_HEIGHT_CM:
            dado_rem = DADO_HEIGHT_CM - sill_z
            _wbox(px, py, sill_z + dado_rem * 0.5, pier_w, wall_thick_cm, dado_rem, dado_mat, f"PierDado{side_tag}")
            up_rem = lintel_z - DADO_HEIGHT_CM
            if up_rem > 1.0:
                _wbox(px, py, DADO_HEIGHT_CM + up_rem * 0.5, pier_w, wall_thick_cm, up_rem, upper_mat, f"PierUp{side_tag}")
        else:
            _wbox(px, py, win_mid_z, pier_w, wall_thick_cm, win_h, upper_mat, f"Pier{side_tag}")
        # Dado rail & skirt trim strictly on solid wall sections (never across opening!)
        if rail_mat is not None and pier_w >= 30.0:
            _wbox(px, py, DADO_HEIGHT_CM, pier_w - 2.0, wall_thick_cm + 3.2, 4.4, rail_mat, f"PierRail{side_tag}", col=False, shd=False, grp=trim_batch_group, sdf=False)
    # Continuous baseboard skirt & ceiling cornice (outside vertical opening range!)
    _wbox(cx, cy, 6.0, wall_length_cm - 4.0, wall_thick_cm + 2.6, 12.0, mis.get("MI_Concrete_StructuralDamp"), "Skirt", col=False, shd=False, grp=trim_batch_group, sdf=False)
    _wbox(cx, cy, CEILING_HEIGHT_CM - 6.5, wall_length_cm - 4.0, wall_thick_cm + 4.6, 13.0, mis.get("MI_Concrete_StructuralDamp"), "Cornice", col=False, shd=False, grp=trim_batch_group, sdf=False)

    # Invisible full-height window glass collision barrier so player cannot pass through the opening
    add_prop_pawn_blocker(
        ctx, cube_sm, batcher, blocker_batch_group, arch_folder, None,
        (cx, cy, 0.0), 0.0, (1.0, 1.0, 1.0),
        fallback_dims_cm=((win_w, wall_thick_cm + 2.0, 260.0) if is_x_aligned else (wall_thick_cm + 2.0, win_w, 260.0)),
        label=f"{label}_GlassBlock", blocker_height_cm=260.0,
    )

    # 2) Mount Blender SM_Blender_Window_Real (160x115cm cutout center pivot, interior=+Y_ue, yaw=atan2(-nx, ny))
    win_sm = ctx.asset_load("/Game/Meshes/BlenderProps_1F/SM_Blender_Window_Real")
    win_yaw = _normal_to_blender_arch_yaw(nx, ny)
    if win_sm is not None:
        w_act = ctx.spawn_actor(
            unreal.StaticMeshActor,
            (cx, cy, win_mid_z),
            unreal.Rotator(roll=0.0, pitch=0.0, yaw=win_yaw),
            label=label,
            folder=arch_folder,
        )
        if w_act is not None:
            if hasattr(w_act, "set_actor_tick_enabled"):
                try:
                    w_act.set_actor_tick_enabled(False)
                except Exception:
                    pass
            smc = ctx.safe_get_prop(w_act, "static_mesh_component")
            if smc is not None:
                smc.set_static_mesh(win_sm)
                _apply_static_mesh_component_hygiene(
                    ctx, smc, cast_shadow=True, collision=False, affect_sdf=False, can_step_up=False, max_draw_distance=2600.0
                )
                # Ensure translucent rainy glass slot is crisp & clearly recognizable
                rain_glass_mi = mis.get("MI_Night_RainWindowGlass")
                if rain_glass_mi is not None:
                    for s_idx in range(smc.get_num_materials()):
                        m_cur = smc.get_material(s_idx)
                        if m_cur is not None and ("RainGlass" in m_cur.get_name() or "Glass_Dirty" in m_cur.get_name()):
                            smc.set_material(s_idx, rain_glass_mi)
            w_act.set_actor_scale3d(unreal.Vector(win_w / 160.0, 1.0, win_h / 115.0))
    else:
        # Clean sculpted 3D fallback if SM_Blender_Window_Real is absent: green steel sash + iron security bars + translucent rainy glass!
        steel_m = mis.get("MI_Metal_GreenPaintedRust") or mis.get("MI_Metal_RustedIron")
        iron_m = mis.get("MI_Metal_RustedIron") or steel_m
        conc_m = mis.get("MI_Concrete_StructuralDamp")
        glass_m = mis.get("MI_Night_RainWindowGlass") or mis.get("MI_Glass_Dirty")
        _wbox(cx, cy, sill_z - 2.0, win_w + 14.0, wall_thick_cm + 10.0, 5.0, conc_m, "Sill", col=False, shd=True, grp=trim_batch_group, sdf=False)
        _wbox(cx, cy, sill_z + 2.0, win_w, 6.0, 4.0, steel_m, "FrameB", col=False, shd=True, grp=trim_batch_group, sdf=False)
        _wbox(cx, cy, lintel_z - 2.0, win_w, 6.0, 4.0, steel_m, "FrameT", col=False, shd=True, grp=trim_batch_group, sdf=False)
        _wbox(cx, cy, win_mid_z, 4.0, 6.0, win_h, steel_m, "MullionC", col=False, shd=True, grp=trim_batch_group, sdf=False)
        _wbox(cx, cy, sill_z + win_h * 0.68, win_w, 6.0, 3.6, steel_m, "Transom", col=False, shd=True, grp=trim_batch_group, sdf=False)
        for bi in range(-3, 4):
            bx = cx + ox * 7.5 + (bi * (win_w / 8.0) if is_x_aligned else 0.0)
            by = cy + oy * 7.5 + (0.0 if is_x_aligned else bi * (win_w / 8.0))
            _wbox(bx, by, win_mid_z, 1.6, 1.6, win_h, iron_m, f"Bar{bi+4}", col=False, shd=True, grp=trim_batch_group, sdf=False)
        if glass_m is not None:
            _spawn_wall_card(ctx, plane_sm, plane_u, plane_v, (cx, cy, win_mid_z), (nx, ny, 0.0), (win_w - 4.0, win_h - 4.0), glass_m, f"{label}_Glass", arch_folder, standoff_cm=0.0)

    # 3) Layered 1999 rainy-night exterior backdrop + falling rain streaks outside the opening
    is_lw = bool(spec.get("is_lightwell", False))
    bg_dist = float(spec.get("backdrop_dist_cm", 255.0 if is_lw else 520.0))
    spawn_exterior_courtyard_backdrop(
        ctx, plane_sm, plane_u, plane_v, (cx, cy, 0.0), (nx, ny, 0.0), mis, label, ext_folder,
        is_lightwell=is_lw, backdrop_dist_cm=bg_dist, add_rain_curtain=True,
        rain_dims_cm=(win_w + 80.0, win_h + 75.0),
    )

    # 4) Physically grounded exterior rain-night SpotLight OUTSIDE shooting IN through the real cut-out opening (cast_shadows=True!)
    light_cd = float(spec.get("light_cd", 260.0))
    if light_cd > 0.0:
        ext_off = 195.0 if is_lw else 310.0
        l_loc = (cx + ox * ext_off, cy + oy * ext_off, lintel_z + (42.0 if is_lw else 58.0))
        l_tgt = (cx + nx * 185.0, cy + ny * 185.0, 20.0)
        l_rot = ctx.compute_look_at_rotator(l_loc, l_tgt)
        sp = ctx.spawn_actor(unreal.SpotLight, l_loc, l_rot, label=f"{light_prefix}{label}", folder=light_folder)
        if sp is not None:
            if hasattr(sp, "set_actor_tick_enabled"):
                try:
                    sp.set_actor_tick_enabled(False)
                except Exception:
                    pass
            c = ctx.safe_get_prop(sp, "spot_light_component")
            if hasattr(unreal, "ComponentMobility"):
                ctx.safe_set_prop(c, "mobility", unreal.ComponentMobility.MOVABLE)
            units_cd = getattr(unreal.LightUnits, "CANDELAS", None) if hasattr(unreal, "LightUnits") else None
            if units_cd is not None:
                ctx.safe_set_prop(c, "intensity_units", units_cd)
            ctx.safe_set_prop(c, "intensity", light_cd)
            ctx.safe_set_prop(c, "use_temperature", False)
            ctx.safe_set_prop(c, "light_color", ctx.make_rgb_color(114, 166, 214))
            ctx.safe_set_prop(c, "inner_cone_angle", 16.0)
            ctx.safe_set_prop(c, "outer_cone_angle", 38.0 if is_lw else 36.0)
            ctx.safe_set_prop(c, "attenuation_radius", float(spec.get("light_radius_cm", 540.0 if is_lw else 720.0)))
            ctx.safe_set_prop(c, "source_radius", 2.0)
            ctx.safe_set_prop(c, "specular_scale", 0.58)
            ctx.safe_set_prop(c, "cast_shadows", True)
            ctx.safe_set_prop(c, "volumetric_scattering_intensity", 2.6 if not is_lw else 1.8)
            ctx.safe_set_prop(c, "max_draw_distance", 1750.0)
            ctx.safe_set_prop(c, "max_distance_fade_range", 350.0)
            ctx.safe_set_prop(c, "affect_translucent_lighting", False)
            ctx.safe_set_prop(c, "cast_volumetric_shadow", False)


def _spawn_wall_card(
    ctx: Any,
    plane_sm: Any,
    plane_u: Tuple[float, float, float],
    plane_v: Tuple[float, float, float],
    loc_cm: Tuple[float, float, float],
    normal: Tuple[float, float, float],
    dims_cm: Tuple[float, float],
    mat: Any,
    label: str,
    folder: str,
    standoff_cm: float = 0.65,
    *,
    batcher: Optional[_StaticInstanceBatcher] = None,
    batch_group: str = "Batch_1F_FolkCards",
    start_cull_cm: int = 0,
    end_cull_cm: int = 0,
) -> Optional[Any]:
    """Mount or batch an upright, right-reading Plane quad slightly proud along wall_normal (zero Z-fighting)."""
    if plane_sm is None or mat is None:
        return None
    nx, ny, nz = float(normal[0]), float(normal[1]), float(normal[2])
    card_loc = (
        float(loc_cm[0]) + nx * standoff_cm,
        float(loc_cm[1]) + ny * standoff_cm,
        float(loc_cm[2]) + nz * standoff_cm,
    )
    card_rot, card_scale = ctx._compute_wall_card_transform((nx, ny, nz), dims_cm, plane_u, plane_v)
    if batcher is not None:
        batcher.add_instance(
            batch_group,
            folder,
            plane_sm,
            card_loc,
            (float(card_rot.pitch), float(card_rot.yaw), float(card_rot.roll)),
            (float(card_scale[0]), float(card_scale[1]), float(card_scale[2])),
            material_overrides={0: mat},
            collision=False,
            cast_shadow=False,
            affect_sdf=False,
            can_step_up=False,
            start_cull_cm=start_cull_cm,
            end_cull_cm=end_cull_cm,
            prefer_ism=False,
            fallback_label=label,
        )
        return None
    act = ctx.spawn_actor(unreal.StaticMeshActor, card_loc, card_rot, label=label, folder=folder)
    if act is not None:
        if hasattr(act, "set_actor_tick_enabled"):
            try:
                act.set_actor_tick_enabled(False)
            except Exception:
                pass
        smc = ctx.safe_get_prop(act, "static_mesh_component")
        if smc is not None:
            smc.set_static_mesh(plane_sm)
            smc.set_material(0, mat)
            _apply_static_mesh_component_hygiene(
                ctx,
                smc,
                cast_shadow=False,
                collision=False,
                affect_sdf=False,
                can_step_up=False,
                max_draw_distance=float(end_cull_cm),
            )
        act.set_actor_scale3d(unreal.Vector(*card_scale))
    return act


# ---------------------------------------------------------------------------
# Main UE 5.9 1F Original World Populator
# ---------------------------------------------------------------------------
def populate_1f_original_world(
    ctx: Any,
    world: Any,
    bps: Dict[str, Any],
    imported: Dict[str, Any],
    sign_mis: Dict[str, Any],
    mi_lookup: Optional[Dict[str, Any]] = None,
    decal_mi_lookup: Optional[Dict[str, Any]] = None,
    clutter_assets: Optional[Dict[str, Any]] = None,
    meshes: Optional[Dict[str, Any]] = None,
    char_manifest: Optional[Dict[str, Any]] = None,
    blender_props: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Build the complete 6-room + multi-corridor Original 1F Tenement level inside UE 5.9:
      1. Idempotently clears existing level actors.
      2. Spawns 44 floor & ceiling slabs + 78 architectural walls (two-tone green dado + plaster +
         trim rails + ceiling beams + corner light-seal pillars + 7 unobstructed framed doorways
         + 4 hero exterior window/gate openings).
      3. Mounts all 3 giant brush-paint corridor signs, 7 room door enamel plaques, 4 knockable
         resident iron doors with enamel plaques & faded couplets/Fu, and 1999 wall notices.
      4. Places grounded room furniture supports + 26 curated 1999 Blender clutter prop instances
         + 18 damp leak/mold decals (every prop grounded Z=0 and >= 110cm clear of doors/meters/wardrobes).
      5. Places exterior rainy-night facades, pouring additive rain curtains, P.T. warm-vs-cyan
         chiaroscuro lighting (w/ live BP_FlickerLamp), Volumetric Fog, ACES PPV, PlayerStart,
         4 spatial AmbientSound cues, and Hero Capture Camera (Cam_01_1F_OriginalCorridor).
      6. Returns structured world_anchors dict for build_1f_mechanics.py.
    """
    data = load_original_1f_data()
    mis = _resolve_mi_lookup(ctx, mi_lookup)
    try:
        import patrol_night as _pn
        _pn_mats = _pn.prepare()
        for _k, _dest in (
            ("BasinWater", "MI_Night_BasinWater"),
            ("CourtyardBackdrop", "MI_Night_CourtyardBackdrop"),
            ("LightwellBackdrop", "MI_Night_LightwellBackdrop"),
            ("RainWindowGlass", "MI_Night_RainWindowGlass"),
        ):
            if _pn_mats.get(_k) is not None:
                mis[_dest] = _pn_mats[_k]
    except Exception as _pn_exc:
        ctx.log_warn(f"[1F_Orig] Early patrol_night material prepare skipped: {_pn_exc}")
    decal_mis = _resolve_decal_mi_lookup(ctx, decal_mi_lookup)
    prop_meshes = _resolve_prop_meshes(ctx, clutter_assets)
    arch_meshes = _resolve_arch_meshes(ctx, meshes)

    cn_decal_mis = dict((clutter_assets or {}).get("cn_decal_mis", {}))
    for cn_id in ("Decal_CN_Couplet_Door101", "Decal_CN_Fu_UpsideDown", "Decal_CN_Notice_1999", "Decal_CN_Floor_WetFootprints"):
        if cn_decal_mis.get(cn_id) is None:
            loaded = ctx.asset_load(f"{MAT_DECAL_CN_DIR}/MI_{cn_id}")
            if loaded is not None:
                cn_decal_mis[cn_id] = loaded

    cube_sm = ctx.asset_load("/Engine/BasicShapes/Cube")
    plane_sm = ctx.asset_load("/Engine/BasicShapes/Plane")
    cyl_sm = ctx.asset_load("/Engine/BasicShapes/Cylinder")
    cone_sm = ctx.asset_load("/Engine/BasicShapes/Cone")
    sph_sm = ctx.asset_load("/Engine/BasicShapes/Sphere")
    if cube_sm is None:
        raise RuntimeError("Missing /Engine/BasicShapes/Cube")
    plane_u, plane_v = ctx._detect_plane_uv_axes(plane_sm)

    # 1. Clear old actors cleanly (idempotent) & initialize ISM/HISM static batcher
    cleared = _clear_level_actors(ctx)
    ctx.log_info(f"[1F_Orig] Cleared {cleared} existing level actors for idempotent 1F rebuild.")
    batcher = _StaticInstanceBatcher()

    # 2. Floor & Ceiling Slabs (44 + 44) — High-Detail Blender Terrazzo Bays + Wet Puddle Reflection Zones
    #    + Real Wire-Caged Blender Ceiling Bays (SM_Ceiling_Bay_Beam) + Sculpted Room Crossbeams!
    wet_terrazzo_mi = _ensure_wet_puddle_terrazzo_mi(ctx, mis)
    floor_bay_sm = arch_meshes.get("SM_Floor_Bay_Terrazzo")
    ceil_bay_sm = arch_meshes.get("SM_Ceiling_Bay_Beam")
    corner_pillar_sm = arch_meshes.get("SM_Corridor_Corner_Pillar")

    # Pre-resolve multi-material slot indices once for batched floor & ceiling bays
    floor_terrazzo_slot_idx: Optional[int] = None
    if floor_bay_sm is not None:
        for s_idx, sm_slot in enumerate(list(ctx.safe_get_prop(floor_bay_sm, "static_materials") or [])):
            s_name = str(ctx.safe_get_prop(sm_slot, "material_slot_name", "") or "")
            if "Terrazzo" in s_name and "Brass" not in s_name:
                floor_terrazzo_slot_idx = s_idx
                break

    ceil_bulb_slot_idx: Optional[int] = None
    if ceil_bay_sm is not None:
        for s_idx, sm_slot in enumerate(list(ctx.safe_get_prop(ceil_bay_sm, "static_materials") or [])):
            s_name = str(ctx.safe_get_prop(sm_slot, "material_slot_name", "") or "")
            if "Emissive_Bulb" in s_name:
                ceil_bulb_slot_idx = s_idx
                break

    # Wet specular puddle reflection zones: Washroom shortcut, West/East/North rain windows,
    # ceiling leak zone, outside 101 doorway (red shoes), and outside Duty Office doorway!
    WET_PUDDLE_SLABS = {
        "slab-f1-1-5",  # West Main Corridor barred window rain seepage
        "slab-f1-3-5",  # Main Corridor outside Door 101 & under dying flicker lamp
        "slab-f1-4-5",  # Main Corridor under ceiling leak bucket & Washroom approach
        "slab-f1-5-6",  # South Foyer right outside Duty Office doorway & foyer meter
        "slab-f1-9-5",  # East Main Corridor barred window seepage
        "slab-f1-5-2",  # North Rear Bike Corridor barred window seepage
        "slab-f1-4-3",  # Public Washroom (Room D) glossy wet floor
        "slab-f1-5-3",  # Public Washroom (Room D) glossy wet floor
        "slab-f1-4-4",  # Public Washroom (Room D) glossy wet floor
        "slab-f1-5-4",  # Public Washroom (Room D) glossy wet floor
    }

    # Asymmetric broken-tenement wire-caged bulb state per corridor bay (SM_Ceiling_Bay_Beam)
    CORRIDOR_CEILING_BULB_MAP: Dict[str, str] = {
        "slab-f1-5-6": "MI_Emissive_Bulb_WarmPool",  # South Foyer warm sodium pool
        "slab-f1-5-5": "MI_Emissive_Bulb_WarmPool",  # Main Corridor Center T-junction (grazes sign-1f-mid)
        "slab-f1-3-5": "MI_Emissive_Bulb_Flicker",   # Main Corridor West Mid (synced w/ BP_FlickerLamp)
        "slab-f1-6-5": "MI_Emissive_Bulb_WarmPool",  # Main Corridor East (Tool Room door & 103-105)
        "slab-f1-1-4": "MI_Emissive_Bulb_WarmPool",  # West Link Corridor amber bulb
        "slab-f1-3-2": "MI_Emissive_Bulb_WarmPool",  # North Rear Bike Corridor West (sign-1f-rear)
        "slab-f1-7-2": "MI_Emissive_Bulb_WarmPool",  # North Rear Bike Corridor East
    }

    floor_mat_map = {
        "corridor_terrazzo": mis.get("MI_Floor_TerrazzoWorn"),
        "room_tile": wet_terrazzo_mi or mis.get("MI_Floor_TerrazzoWorn"),
        "room_wood": mis.get("MI_Wood_AgedDoor"),
        "room_concrete": mis.get("MI_Floor_ConcreteWorn"),
    }
    ceil_mat = mis.get("MI_Ceiling_ConcreteMold") or mis.get("MI_Concrete_StructuralDamp")
    beam_mat = mis.get("MI_Concrete_StructuralDamp")

    slab_count = 0
    for sl in data["slabs"]:
        cx, cy, _ = sl["center_cm"]
        sx, sy = sl["size_x_cm"], sl["size_y_cm"]
        sid = sl["id"]
        is_wet_zone = sid in WET_PUDDLE_SLABS
        is_ew_corridor = (not sl["is_room"]) and (sl["row"] in (2, 5))

        # Floor: Batch Nanite SM_Floor_Bay_Terrazzo (ISM) & room floor slabs (HISM) into Batch_1F_ArchStatic
        # with BlockAll collision, CanStepUp=ECB_YES, AffectSDF=True, CastShadow=False.
        if floor_bay_sm is not None and sl["material"] in ("corridor_terrazzo", "room_tile"):
            f_yaw = 90.0 if is_ew_corridor else 0.0
            f_ov = (
                {floor_terrazzo_slot_idx: wet_terrazzo_mi}
                if (is_wet_zone and wet_terrazzo_mi is not None and floor_terrazzo_slot_idx is not None)
                else None
            )
            batcher.add_instance(
                "Batch_1F_ArchStatic",
                "01_1F_Architecture/Batched",
                floor_bay_sm,
                (cx, cy, 0.0),
                (0.0, f_yaw, 0.0),
                (1.002, (320.0 / 288.0) + 0.002, 1.0),
                material_overrides=f_ov,
                collision=True,
                cast_shadow=False,
                affect_sdf=True,
                can_step_up=True,
                prefer_ism=True,
                fallback_label=f"Floor_{sid}",
            )
        else:
            f_mat = wet_terrazzo_mi if (is_wet_zone and wet_terrazzo_mi is not None) else (floor_mat_map.get(sl["material"]) or mis.get("MI_Floor_TerrazzoWorn"))
            _spawn_box(
                ctx,
                cube_sm,
                (cx, cy, -10.0),
                (sx + 0.4, sy + 0.4, 20.0),
                f_mat,
                f"Floor_{sid}",
                "01_1F_Architecture/Batched",
                cast_shadow=False,
                collision=True,
                batcher=batcher,
                batch_group="Batch_1F_ArchStatic",
                affect_sdf=True,
                can_step_up=True,
            )

        # Ceiling: Batch SM_Ceiling_Bay_Beam (HISM partitioned by bulb MI: Dead/WarmPool/Flicker) & room ceilings/beams!
        if sl["has_ceiling"]:
            if (not sl["is_room"]) and ceil_bay_sm is not None:
                c_yaw = 90.0 if is_ew_corridor else 0.0
                bulb_key = CORRIDOR_CEILING_BULB_MAP.get(sid, "MI_Emissive_Bulb_Dead")
                bulb_mi = mis.get(bulb_key)
                c_ov = (
                    {ceil_bulb_slot_idx: bulb_mi}
                    if (bulb_mi is not None and ceil_bulb_slot_idx is not None)
                    else None
                )
                batcher.add_instance(
                    "Batch_1F_ArchStatic",
                    "01_1F_Architecture/Batched",
                    ceil_bay_sm,
                    (cx, cy, 0.0),
                    (0.0, c_yaw, 0.0),
                    (1.002, (320.0 / 288.0) + 0.002, CEILING_HEIGHT_CM / 310.0),
                    material_overrides=c_ov,
                    collision=True,
                    cast_shadow=True,
                    affect_sdf=True,
                    can_step_up=False,
                    prefer_ism=False,
                    fallback_label=f"CeilBay_{sid}",
                )
            else:
                _spawn_box(
                    ctx,
                    cube_sm,
                    (cx, cy, CEILING_HEIGHT_CM + 10.0),
                    (sx + 0.4, sy + 0.4, 20.0),
                    ceil_mat,
                    f"Ceil_{sid}",
                    "01_1F_Architecture/Batched",
                    cast_shadow=True,
                    collision=True,
                    batcher=batcher,
                    batch_group="Batch_1F_ArchStatic",
                    affect_sdf=True,
                    can_step_up=False,
                )
                # Exposed structural concrete cross-beams in all 6 rooms (breaks up flat ceiling planes!)
                _spawn_box(
                    ctx,
                    cube_sm,
                    (cx, cy - 150.0, CEILING_HEIGHT_CM - 12.0),
                    (318.0, 22.0, 24.0),
                    beam_mat,
                    f"RoomBeamX_{sid}",
                    "01_1F_Architecture/Batched",
                    cast_shadow=True,
                    collision=False,
                    batcher=batcher,
                    batch_group="Batch_1F_ArchStatic",
                    affect_sdf=True,
                    can_step_up=False,
                )
                if sl["is_room"] and (sl["col"] % 2 == 0):
                    _spawn_box(
                        ctx,
                        cube_sm,
                        (cx - 150.0, cy, CEILING_HEIGHT_CM - 9.0),
                        (18.0, 318.0, 18.0),
                        beam_mat,
                        f"RoomBeamY_{sid}",
                        "01_1F_Architecture/Batched",
                        cast_shadow=True,
                        collision=False,
                        batcher=batcher,
                        batch_group="Batch_1F_ArchStatic",
                        affect_sdf=True,
                        can_step_up=False,
                    )
        slab_count += 1

    # 3. 78 Wall Segments (Two-tone Dado + Upper Plaster + Trim + 7 Lintels + 4 Hero Exterior Openings)
    wall_theme_mats = {
        "corridor": (
            mis.get("MI_Wall_WainscotDamp") or mis.get("MI_Concrete_StructuralDamp"),
            mis.get("MI_Wall_PlasterUpper"),
            mis.get("MI_Metal_GreenPaintedRust") or mis.get("MI_Wood_PeelingPaint"),
        ),
        "concrete": (
            mis.get("MI_Concrete_StructuralDamp"),
            mis.get("MI_Wall_PlasterDamaged") or mis.get("MI_Wall_PlasterUpper"),
            mis.get("MI_Concrete_StructuralDamp"),
        ),
        "plaster": (
            mis.get("MI_Wall_PlasterDamaged") or mis.get("MI_Wall_PlasterUpper"),
            mis.get("MI_Wall_PlasterUpper"),
            mis.get("MI_Wood_PeelingPaint") or mis.get("MI_Wood_AgedDoor"),
        ),
    }

    wall_count = 0
    door_jamb_pts = set()
    for dr in data["doors"]:
        # Record exact jamb endpoints so corner pillars never encroach on 124cm clear doorways
        cx, cy, _ = dr["center_cm"]
        if dr["orientation"] == "horizontal":
            door_jamb_pts.add((round(cx, 1), round(cy - 62.0, 1)))
            door_jamb_pts.add((round(cx, 1), round(cy + 62.0, 1)))
        else:
            door_jamb_pts.add((round(cx - 62.0, 1), round(cy, 1)))
            door_jamb_pts.add((round(cx + 62.0, 1), round(cy, 1)))

    corner_candidates: Dict[Tuple[float, float], int] = {}

    for w in data["walls"]:
        wid = w["id"]
        # Check if this wall is upgraded to a high-detail Blender hero exterior window / sealed gate
        hero_ov = EXTERIOR_HERO_WALL_OVERRIDES.get(wid)
        if hero_ov is not None and arch_meshes.get(hero_ov["mesh"]) is not None:
            h_sm = arch_meshes[hero_ov["mesh"]]
            nx, ny, _ = hero_ov["interior_normal"]
            h_yaw = _normal_to_blender_arch_yaw(nx, ny)
            h_loc = hero_ov["center_cm"]
            h_act = ctx.spawn_actor(
                unreal.StaticMeshActor,
                h_loc,
                unreal.Rotator(roll=0.0, pitch=0.0, yaw=h_yaw),
                label=hero_ov["label"],
                folder="01_1F_Architecture/ExteriorOpenings",
            )
            if h_act is not None:
                if hasattr(h_act, "set_actor_tick_enabled"):
                    try:
                        h_act.set_actor_tick_enabled(False)
                    except Exception:
                        pass
                smc = ctx.safe_get_prop(h_act, "static_mesh_component")
                if smc is not None:
                    smc.set_static_mesh(h_sm)
                    _apply_static_mesh_component_hygiene(
                        ctx,
                        smc,
                        cast_shadow=True,
                        collision=True,
                        affect_sdf=True,
                        can_step_up=False,
                    )
                # Scale 288x310cm hero bay seamlessly to 320x320cm 1F grid cell (zero seams/gaps!)
                h_act.set_actor_scale3d(unreal.Vector(320.0 / 288.0, 1.0, 320.0 / 310.0))
                if hero_ov["mesh"] == "SM_Wall_Bay_Window":
                    # Upgrade window glass to clearly recognizable rainy translucent glass + add layered courtyard night panorama
                    if smc is not None and mis.get("MI_Night_RainWindowGlass") is not None:
                        for s_idx in range(smc.get_num_materials()):
                            m_cur = smc.get_material(s_idx)
                            if m_cur is not None and "Glass_Dirty" in m_cur.get_name():
                                smc.set_material(s_idx, mis["MI_Night_RainWindowGlass"])
                    spawn_exterior_courtyard_backdrop(
                        ctx, plane_sm, plane_u, plane_v, h_loc, (nx, ny, 0.0), mis,
                        hero_ov["label"], "01_1F_Exterior/Backdrops",
                        is_lightwell=False, backdrop_dist_cm=620.0, dims_cm=(920.0, 620.0), add_rain_curtain=False,
                    )
                wall_count += 1
            continue

        # Check if this genuine exterior room wall should be pierced with a REAL see-through window!
        cut_ov = EXTERIOR_CUTOUT_WINDOWS_1F.get(wid)
        if cut_ov is not None:
            dado_mat, upper_mat, rail_mat = wall_theme_mats.get(w["wall_theme"], wall_theme_mats["corridor"])
            build_real_exterior_window(
                ctx, cube_sm, plane_sm, plane_u, plane_v,
                wall_center_xy=w["center_xy_cm"],
                wall_length_cm=w["length_cm"],
                wall_thick_cm=w["thickness_cm"],
                is_x_aligned=w["is_x_aligned"],
                in_normal=cut_ov["interior_normal"],
                dado_mat=dado_mat,
                upper_mat=upper_mat,
                rail_mat=rail_mat,
                mis=mis,
                spec=cut_ov,
                arch_folder="01_1F_Architecture/ExteriorOpenings",
                ext_folder="01_1F_Exterior/Backdrops",
                light_folder="03_1F_Lighting/Exterior",
                batcher=batcher,
                arch_batch_group="Batch_1F_ArchStatic",
                trim_batch_group="Batch_1F_TrimAndConduit",
                blocker_batch_group="Batch_1F_PawnBlockers",
                light_prefix="Light_1F_RealWin_",
            )
            for pt in (w["p1_cm"], w["p2_cm"]):
                key = (round(pt[0], 1), round(pt[1], 1))
                if key not in door_jamb_pts:
                    corner_candidates[key] = corner_candidates.get(key, 0) + 1
            wall_count += 1
            continue

        cx, cy = w["center_xy_cm"]
        length = w["length_cm"]
        thick = w["thickness_cm"]
        sx = length if w["is_x_aligned"] else thick
        sy = thick if w["is_x_aligned"] else length
        dado_mat, upper_mat, rail_mat = wall_theme_mats.get(w["wall_theme"], wall_theme_mats["corridor"])

        if w["is_lintel"]:
            # Doorway header strictly above Z=238cm (never blocks 124x238cm clear doorway!)
            h_cm = w["height_cm"]
            cz = w["z_bottom_cm"] + h_cm * 0.5
            _spawn_box(
                ctx,
                cube_sm,
                (cx, cy, cz),
                (sx, sy, h_cm),
                upper_mat,
                f"WallLintel_{wid}",
                "01_1F_Architecture/Batched",
                cast_shadow=True,
                collision=True,
                batcher=batcher,
                batch_group="Batch_1F_ArchStatic",
                affect_sdf=True,
                can_step_up=False,
            )
        else:
            # Full-height 320cm wall split into damp wainscot dado (0..124cm) + aged plaster (124..320cm)
            _spawn_box(
                ctx,
                cube_sm,
                (cx, cy, DADO_HEIGHT_CM * 0.5),
                (sx, sy, DADO_HEIGHT_CM),
                dado_mat,
                f"WallDado_{wid}",
                "01_1F_Architecture/Batched",
                cast_shadow=True,
                collision=True,
                batcher=batcher,
                batch_group="Batch_1F_ArchStatic",
                affect_sdf=True,
                can_step_up=False,
            )
            upper_h = CEILING_HEIGHT_CM - DADO_HEIGHT_CM
            _spawn_box(
                ctx,
                cube_sm,
                (cx, cy, DADO_HEIGHT_CM + upper_h * 0.5),
                (sx, sy, upper_h),
                upper_mat,
                f"WallUpper_{wid}",
                "01_1F_Architecture/Batched",
                cast_shadow=True,
                collision=True,
                batcher=batcher,
                batch_group="Batch_1F_ArchStatic",
                affect_sdf=True,
                can_step_up=False,
            )
            # Sculpted 3D architectural moldings batched into Batch_1F_TrimAndConduit (NoCollision, AffectSDF=False!):
            if length >= 36.0:
                trim_len = max(12.0, length - 4.0)
                rail_sx = trim_len if w["is_x_aligned"] else (thick + 3.6)
                rail_sy = (thick + 3.6) if w["is_x_aligned"] else trim_len
                _spawn_box(
                    ctx,
                    cube_sm,
                    (cx, cy, DADO_HEIGHT_CM),
                    (rail_sx, rail_sy, 4.6),
                    rail_mat,
                    f"WallRail_{wid}",
                    "01_1F_Architecture/Batched",
                    cast_shadow=False,
                    collision=False,
                    batcher=batcher,
                    batch_group="Batch_1F_TrimAndConduit",
                    affect_sdf=False,
                    start_cull_cm=2200,
                    end_cull_cm=2600,
                )
                under_sx = trim_len if w["is_x_aligned"] else (thick + 2.0)
                under_sy = (thick + 2.0) if w["is_x_aligned"] else trim_len
                _spawn_box(
                    ctx,
                    cube_sm,
                    (cx, cy, DADO_HEIGHT_CM - 3.0),
                    (under_sx, under_sy, 1.8),
                    mis.get("MI_Concrete_StructuralDamp"),
                    f"WallRailUnder_{wid}",
                    "01_1F_Architecture/Batched",
                    cast_shadow=False,
                    collision=False,
                    batcher=batcher,
                    batch_group="Batch_1F_TrimAndConduit",
                    affect_sdf=False,
                    start_cull_cm=2200,
                    end_cull_cm=2600,
                )
                skirt_sx = trim_len if w["is_x_aligned"] else (thick + 2.6)
                skirt_sy = (thick + 2.6) if w["is_x_aligned"] else trim_len
                _spawn_box(
                    ctx,
                    cube_sm,
                    (cx, cy, 6.0),
                    (skirt_sx, skirt_sy, 12.0),
                    mis.get("MI_Concrete_StructuralDamp"),
                    f"WallSkirt_{wid}",
                    "01_1F_Architecture/Batched",
                    cast_shadow=False,
                    collision=False,
                    batcher=batcher,
                    batch_group="Batch_1F_TrimAndConduit",
                    affect_sdf=False,
                    start_cull_cm=2200,
                    end_cull_cm=2600,
                )
                cap_sx = trim_len if w["is_x_aligned"] else (thick + 3.4)
                cap_sy = (thick + 3.4) if w["is_x_aligned"] else trim_len
                _spawn_box(
                    ctx,
                    cube_sm,
                    (cx, cy, 12.8),
                    (cap_sx, cap_sy, 2.0),
                    rail_mat,
                    f"WallSkirtCap_{wid}",
                    "01_1F_Architecture/Batched",
                    cast_shadow=False,
                    collision=False,
                    batcher=batcher,
                    batch_group="Batch_1F_TrimAndConduit",
                    affect_sdf=False,
                    start_cull_cm=2200,
                    end_cull_cm=2600,
                )
                cornice_sx = trim_len if w["is_x_aligned"] else (thick + 4.8)
                cornice_sy = (thick + 4.8) if w["is_x_aligned"] else trim_len
                _spawn_box(
                    ctx,
                    cube_sm,
                    (cx, cy, CEILING_HEIGHT_CM - 6.5),
                    (cornice_sx, cornice_sy, 13.0),
                    mis.get("MI_Concrete_StructuralDamp"),
                    f"WallCornice_{wid}",
                    "01_1F_Architecture/Batched",
                    cast_shadow=False,
                    collision=False,
                    batcher=batcher,
                    batch_group="Batch_1F_TrimAndConduit",
                    affect_sdf=False,
                    start_cull_cm=2200,
                    end_cull_cm=2600,
                )
                if cyl_sm is not None and length >= 140.0 and w["wall_theme"] in ("corridor", "concrete"):
                    pipe_mat = mis.get("MI_Metal_GalvanizedPipe")
                    for side_sign in (-1.0, 1.0):
                        px_c = cx if w["is_x_aligned"] else (cx + side_sign * (thick * 0.5 + 1.8))
                        py_c = (cy + side_sign * (thick * 0.5 + 1.8)) if w["is_x_aligned"] else cy
                        p_rot = (90.0, 0.0, 0.0) if w["is_x_aligned"] else (0.0, 0.0, 90.0)
                        _spawn_shape(
                            ctx,
                            cyl_sm,
                            (px_c, py_c, 282.0),
                            (0.020, 0.020, (length - 20.0) / 100.0),
                            pipe_mat,
                            f"WallConduit_{wid}_{'P' if side_sign > 0 else 'N'}",
                            "01_1F_Architecture/Batched",
                            rot_pyr=p_rot,
                            cast_shadow=False,
                            collision=False,
                            batcher=batcher,
                            batch_group="Batch_1F_TrimAndConduit",
                            affect_sdf=False,
                            start_cull_cm=2200,
                            end_cull_cm=2600,
                        )

            # Collect non-jamb wall endpoints for light-tight corner seam pillars
            for pt in (w["p1_cm"], w["p2_cm"]):
                key = (round(pt[0], 1), round(pt[1], 1))
                if key not in door_jamb_pts:
                    corner_candidates[key] = corner_candidates.get(key, 0) + 1
        wall_count += 1

    # Batch all 52 sculpted Blender corner pillars (Nanite SM_Corridor_Corner_Pillar -> 1 single ISM on Batch_1F_ArchStatic!)
    pillar_count = 0
    for (px, py), deg_cnt in corner_candidates.items():
        if deg_cnt >= 2:
            if corner_pillar_sm is not None:
                p_yaw = float(((abs(int(px)) + abs(int(py))) // 160) % 4) * 90.0
                batcher.add_instance(
                    "Batch_1F_ArchStatic",
                    "01_1F_Architecture/Batched",
                    corner_pillar_sm,
                    (px, py, 0.0),
                    (0.0, p_yaw, 0.0),
                    (0.58, 0.58, CEILING_HEIGHT_CM / 310.0),
                    collision=True,
                    cast_shadow=True,
                    affect_sdf=True,
                    can_step_up=False,
                    prefer_ism=True,
                    fallback_label=f"Pillar_Corner_{int(px)}_{int(py)}",
                )
            else:
                _spawn_box(
                    ctx,
                    cube_sm,
                    (px, py, CEILING_HEIGHT_CM * 0.5),
                    (22.0, 22.0, CEILING_HEIGHT_CM),
                    mis.get("MI_Concrete_StructuralDamp"),
                    f"Pillar_Corner_{int(px)}_{int(py)}",
                    "01_1F_Architecture/Batched",
                    cast_shadow=True,
                    collision=True,
                    batcher=batcher,
                    batch_group="Batch_1F_ArchStatic",
                    affect_sdf=True,
                    can_step_up=False,
                )
            pillar_count += 1

    # 4. Recessed 3D Door Jambs, Double-Stepped Architraves, Headers, Glazed Transoms & Thresholds
    #    for all 7 Pushable Doors (strictly OUTSIDE the 124x238cm clear doorway opening -> ZERO blockage!)
    plaque_count = 0
    for dr in data["doors"]:
        cx, cy, _ = dr["center_cm"]
        nx, ny, _ = dr["front_normal"]
        frame_mat = mis.get("MI_Metal_GreenPaintedRust") if dr["is_iron"] else mis.get("MI_Wood_AgedDoor")
        arch_mat = mis.get("MI_Metal_RustedIron") if dr["is_iron"] else (mis.get("MI_Wood_PeelingPaint") or frame_mat)
        sill_mat = mis.get("MI_Terrazzo_BrassStrip") if dr["is_iron"] else mis.get("MI_Concrete_StructuralDamp")
        is_horiz = dr["orientation"] == "horizontal"  # wall runs along UE5 Y, normal along UE5 X
        # Inner recessed jamb liner (at +-65.5cm, inner face exact at +-62.0cm) + proud outer architrave molding (+-69.5cm)
        for side_tag, sign in (("L", -1.0), ("R", 1.0)):
            if is_horiz:
                jloc = (cx, cy + sign * 65.5, DOOR_CLEAR_HEIGHT_CM * 0.5)
                jsize = (WALL_THICKNESS_CM + 3.2, 7.0, DOOR_CLEAR_HEIGHT_CM + 3.0)
                aloc = (cx, cy + sign * 69.8, (DOOR_CLEAR_HEIGHT_CM + 10.0) * 0.5)
                asize = (WALL_THICKNESS_CM + 7.2, 5.2, DOOR_CLEAR_HEIGHT_CM + 10.0)
            else:
                jloc = (cx + sign * 65.5, cy, DOOR_CLEAR_HEIGHT_CM * 0.5)
                jsize = (7.0, WALL_THICKNESS_CM + 3.2, DOOR_CLEAR_HEIGHT_CM + 3.0)
                aloc = (cx + sign * 69.8, cy, (DOOR_CLEAR_HEIGHT_CM + 10.0) * 0.5)
                asize = (5.2, WALL_THICKNESS_CM + 7.2, DOOR_CLEAR_HEIGHT_CM + 10.0)
            _spawn_box(
                ctx,
                cube_sm,
                jloc,
                jsize,
                frame_mat,
                f"DoorJamb_{dr['id']}_{side_tag}",
                "01_1F_Architecture/Batched",
                cast_shadow=True,
                collision=False,
                batcher=batcher,
                batch_group="Batch_1F_TrimAndConduit",
                affect_sdf=False,
                start_cull_cm=2200,
                end_cull_cm=2600,
            )
            _spawn_box(
                ctx,
                cube_sm,
                aloc,
                asize,
                arch_mat,
                f"DoorArchitrave_{dr['id']}_{side_tag}",
                "01_1F_Architecture/Batched",
                cast_shadow=False,
                collision=False,
                batcher=batcher,
                batch_group="Batch_1F_TrimAndConduit",
                affect_sdf=False,
                start_cull_cm=2200,
                end_cull_cm=2600,
            )
        # Recessed header lintel + stepped proud overhead architrave cornice strictly above Z=238cm!
        hsize = (WALL_THICKNESS_CM + 3.6, 138.0, 6.8) if is_horiz else (138.0, WALL_THICKNESS_CM + 3.6, 6.8)
        _spawn_box(
            ctx,
            cube_sm,
            (cx, cy, DOOR_CLEAR_HEIGHT_CM + 3.4),
            hsize,
            frame_mat,
            f"DoorHeader_{dr['id']}",
            "01_1F_Architecture/Batched",
            cast_shadow=True,
            collision=False,
            batcher=batcher,
            batch_group="Batch_1F_TrimAndConduit",
            affect_sdf=False,
            start_cull_cm=2200,
            end_cull_cm=2600,
        )
        csize = (WALL_THICKNESS_CM + 8.4, 148.0, 5.2) if is_horiz else (148.0, WALL_THICKNESS_CM + 8.4, 5.2)
        _spawn_box(
            ctx,
            cube_sm,
            (cx, cy, DOOR_CLEAR_HEIGHT_CM + 9.2),
            csize,
            arch_mat,
            f"DoorCornice_{dr['id']}",
            "01_1F_Architecture/Batched",
            cast_shadow=False,
            collision=False,
            batcher=batcher,
            batch_group="Batch_1F_TrimAndConduit",
            affect_sdf=False,
            start_cull_cm=2200,
            end_cull_cm=2600,
        )
        # Decorative 1999 dark-glazed transom light frame (亮子窗) nestled in the lintel zone (Z=250..274cm)
        if not dr["is_iron"] and mis.get("MI_Exterior_WindowDark") is not None:
            tsize = (WALL_THICKNESS_CM + 2.4, 114.0, 22.0) if is_horiz else (114.0, WALL_THICKNESS_CM + 2.4, 22.0)
            _spawn_box(
                ctx,
                cube_sm,
                (cx, cy, 260.0),
                tsize,
                mis["MI_Exterior_WindowDark"],
                f"DoorTransom_{dr['id']}",
                "01_1F_Architecture/Batched",
                cast_shadow=False,
                collision=False,
                batcher=batcher,
                batch_group="Batch_1F_TrimAndConduit",
                affect_sdf=False,
                start_cull_cm=2200,
                end_cull_cm=2600,
            )
            msize = (WALL_THICKNESS_CM + 4.4, 4.0, 24.0) if is_horiz else (4.0, WALL_THICKNESS_CM + 4.4, 24.0)
            _spawn_box(
                ctx,
                cube_sm,
                (cx, cy, 260.0),
                msize,
                frame_mat,
                f"DoorTransomMullion_{dr['id']}",
                "01_1F_Architecture/Batched",
                cast_shadow=False,
                collision=False,
                batcher=batcher,
                batch_group="Batch_1F_TrimAndConduit",
                affect_sdf=False,
                start_cull_cm=2200,
                end_cull_cm=2600,
            )
        # Low beveled floor threshold sill (门槛石, flush 1.4cm, NO_COLLISION)
        sill_size = (WALL_THICKNESS_CM + 6.0, 126.0, 1.4) if is_horiz else (126.0, WALL_THICKNESS_CM + 6.0, 1.4)
        _spawn_box(
            ctx,
            cube_sm,
            (cx, cy, 0.7),
            sill_size,
            sill_mat,
            f"DoorThreshold_{dr['id']}",
            "01_1F_Architecture/Batched",
            cast_shadow=False,
            collision=False,
            batcher=batcher,
            batch_group="Batch_1F_TrimAndConduit",
            affect_sdf=False,
            start_cull_cm=1750,
            end_cull_cm=2050,
        )

        # Mount crisp baked-enamel room plaque beside door architrave at eye-level-above height (Z=214..216cm)
        # Verified clear of door swing (tangent offset 98cm > 72.4cm architrave), couplets (top Z=178cm),
        # corridor signs, Foyer RedPayphone & 101 Parlor WallIronFan!
        plaque_mi = sign_mis.get(dr["id"])
        if plaque_mi is not None:
            pl_loc, pl_dims = _compute_1f_door_plaque_placement(dr)
            _spawn_wall_card(
                ctx,
                plane_sm,
                plane_u,
                plane_v,
                pl_loc,
                (nx, ny, 0.0),
                pl_dims,
                plaque_mi,
                f"Plaque_{dr['id']}",
                "02_1F_Signage/DoorPlaques",
                standoff_cm=0.6,
                end_cull_cm=1800,
            )
            plaque_count += 1

    # 5. 3 Giant Corridor Brush-Paint Wall Signs (1.8cm proud so wall decals never occlude lower strokes!)
    sign_count = 0
    for sg in data["signs"]:
        smi = sign_mis.get(sg["id"]) or sign_mis.get(sg["asset_id"])
        if smi is not None:
            _spawn_wall_card(
                ctx,
                plane_sm,
                plane_u,
                plane_v,
                sg["location_cm"],
                sg["front_normal"],
                sg["dims_cm"],
                smi,
                f"BrushSign_{sg['id']}",
                "02_1F_Signage/WallBrushSigns",
                standoff_cm=1.8,
            )
            sign_count += 1

    # 6. 4 Knockable Resident Iron Doors (Unified Blender SM_Blender_Door_Iron_Leaf + Frame + Plaques + Couplets/Fu)
    import blender_1f_props  # type: ignore

    if blender_props is None:
        try:
            blender_props = blender_1f_props.ensure_blender_1f_props_assets(ctx)
        except Exception as exc:
            ctx.log_warn(f"[1F_Orig] Blender 1F props load failed (fallback to legacy): {exc}")
            blender_props = None
    use_blender_res_doors = bool(
        blender_props and (blender_props.get("meshes") or {}).get(blender_1f_props.DOOR_IRON_MESH_ID) is not None
    )
    res_door_sm = arch_meshes.get("SM_Door_1999_Security")
    couplet_mi = cn_decal_mis.get("Decal_CN_Couplet_Door101")
    fu_mi = cn_decal_mis.get("Decal_CN_Fu_UpsideDown")
    res_count = 0
    for rd in data["resident_doors"]:
        wx, wy, _ = rd["wall_cm"]
        nx, ny, _ = rd["front_normal"]
        pl: Optional[Dict[str, Any]] = None
        if use_blender_res_doors and blender_props is not None:
            pl = blender_1f_props.compute_resident_door_placement(
                rd["wall_cm"], rd["front_normal"], manifest=blender_props.get("manifest")
            )
            res_leaf_sm = (blender_props.get("meshes") or {}).get(blender_1f_props.DOOR_IRON_MESH_ID)
            res_frame_sm = (blender_props.get("meshes") or {}).get(blender_1f_props.DOOR_IRON_FRAME_MESH_ID)
            if res_leaf_sm is not None:
                batcher.add_instance(
                    "Batch_1F_ArchStatic",
                    "01_1F_Architecture/Batched",
                    res_leaf_sm,
                    pl["hinge_location_cm"],
                    (0.0, float(pl["yaw_deg"]), 0.0),
                    (1.0, 1.0, 1.0),
                    collision=True,
                    cast_shadow=True,
                    affect_sdf=True,
                    can_step_up=False,
                    prefer_ism=False,
                    fallback_label=f"ResidentIronDoor_{rd['unit_code']}",
                )
            if res_frame_sm is not None:
                batcher.add_instance(
                    "Batch_1F_TrimAndConduit",
                    "01_1F_Architecture/Batched",
                    res_frame_sm,
                    pl["hinge_location_cm"],
                    (0.0, float(pl["yaw_deg"]), 0.0),
                    (1.0, 1.0, 1.0),
                    collision=False,
                    cast_shadow=True,
                    affect_sdf=False,
                    can_step_up=False,
                    start_cull_cm=1950,
                    end_cull_cm=2200,
                    prefer_ism=False,
                    fallback_label=f"ResidentIronDoorFrame_{rd['unit_code']}",
                )
        elif res_door_sm is not None:
            # SM_Door_1999_Security width=88.65cm along +X (centered at X=+43.3cm), front=+Y_ue
            d_yaw = _normal_to_blender_arch_yaw(nx, ny)
            rad = math.radians(d_yaw)
            tx, ty = math.cos(rad), math.sin(rad)
            d_loc = (
                wx - tx * 43.3 - nx * 4.5,
                wy - ty * 43.3 - ny * 4.5,
                2.0,
            )
            batcher.add_instance(
                "Batch_1F_ArchStatic",
                "01_1F_Architecture/Batched",
                res_door_sm,
                d_loc,
                (0.0, d_yaw, 0.0),
                (1.08, 1.0, 1.06),
                collision=True,
                cast_shadow=True,
                affect_sdf=True,
                can_step_up=False,
                prefer_ism=True,
                fallback_label=f"ResidentIronDoor_{rd['unit_code']}",
            )
        else:
            is_x_norm = abs(nx) > 0.5
            d_size = (8.0, 96.0, 214.0) if is_x_norm else (96.0, 8.0, 214.0)
            _spawn_box(
                ctx,
                cube_sm,
                (wx + nx * 2.0, wy + ny * 2.0, 107.0),
                d_size,
                mis.get("MI_Metal_GreenPaintedRust"),
                f"ResidentIronDoor_{rd['unit_code']}",
                "01_1F_Architecture/Batched",
                cast_shadow=False,
                collision=False,
                batcher=batcher,
                batch_group="Batch_1F_TrimAndConduit",
                affect_sdf=False,
            )

        # Crisp enamel unit plaque (103..106) beside iron frame at eye-level-above Z=216cm
        # (approach West/-Y side, cleanly clear of +-70cm frame, couplets top Z=175cm & Z=254cm blackout indicator)
        r_plaque = sign_mis.get(rd["id"]) or sign_mis.get(rd["plaque_asset_id"])
        if r_plaque is not None:
            if pl is not None:
                face_w = pl["wall_inner_face_cm"]
                fx_w, fy_w = float(face_w[0]), float(face_w[1])
                pl_loc = (round(fx_w + nx * 1.4, 2), round(fy_w - 94.0, 2), 216.0)
            else:
                pl_loc = (wx + nx * 5.0, wy - 94.0, 216.0)
            _spawn_wall_card(
                ctx,
                plane_sm,
                plane_u,
                plane_v,
                pl_loc,
                (nx, ny, 0.0),
                (26.0, 16.25),
                r_plaque,
                f"Plaque_Res_{rd['unit_code']}",
                "02_1F_Signage/DoorPlaques",
                standoff_cm=0.6,
                end_cull_cm=1800,
            )
        # Traditional faded crimson couplet + upside-down Fu batched into Batch_1F_FolkCards
        right_x, right_y = ny, -nx
        if couplet_mi is not None:
            couplet_pairs = (
                (("L", pl["couplet_left_cm"]), ("R", pl["couplet_right_cm"]))
                if pl is not None
                else (
                    ("L", (wx - right_x * 62.0 + nx * 5.2, wy - right_y * 62.0 + ny * 5.2, 134.0)),
                    ("R", (wx + right_x * 62.0 + nx * 5.2, wy + right_y * 62.0 + ny * 5.2, 134.0)),
                )
            )
            for side, cloc in couplet_pairs:
                _spawn_wall_card(
                    ctx,
                    plane_sm,
                    plane_u,
                    plane_v,
                    cloc,
                    (nx, ny, 0.0),
                    (18.0, 82.0),
                    couplet_mi,
                    f"Couplet_Res_{rd['unit_code']}_{side}",
                    "02_1F_Signage/Batched",
                    standoff_cm=0.5,
                    batcher=batcher,
                    batch_group="Batch_1F_FolkCards",
                    start_cull_cm=1550,
                    end_cull_cm=1850,
                )
        if fu_mi is not None and rd["unit_code"] in ("103", "106"):
            fu_loc = pl["fu_location_cm"] if pl is not None else (wx + nx * 6.5, wy + ny * 6.5, 148.0)
            _spawn_wall_card(
                ctx,
                plane_sm,
                plane_u,
                plane_v,
                fu_loc,
                (nx, ny, 0.0),
                (28.0, 28.0),
                fu_mi,
                f"Fu_Res_{rd['unit_code']}",
                "02_1F_Signage/Batched",
                standoff_cm=0.6,
                batcher=batcher,
                batch_group="Batch_1F_FolkCards",
                start_cull_cm=1550,
                end_cull_cm=1850,
            )
        res_count += 1

    # Also dress Door 101 exterior jamb with iconic faded couplet + 1999 demolition notice in foyer!
    if couplet_mi is not None:
        _spawn_wall_card(
            ctx,
            plane_sm,
            plane_u,
            plane_v,
            (150.5, -562.0, 136.0),
            (-1.0, 0.0, 0.0),
            (18.0, 84.0),
            couplet_mi,
            "Couplet_Door101_Right",
            "02_1F_Signage/Batched",
            standoff_cm=0.6,
            batcher=batcher,
            batch_group="Batch_1F_FolkCards",
            start_cull_cm=1550,
            end_cull_cm=1850,
        )
    notice_mi = cn_decal_mis.get("Decal_CN_Notice_1999")
    if notice_mi is not None:
        _spawn_wall_card(
            ctx,
            plane_sm,
            plane_u,
            plane_v,
            (-470.0, 150.5, 156.0),
            (0.0, -1.0, 0.0),
            (54.0, 74.0),
            notice_mi,
            "Notice_1999_FoyerEast",
            "02_1F_Signage/Batched",
            standoff_cm=0.6,
            batcher=batcher,
            batch_group="Batch_1F_FolkCards",
            start_cull_cm=1550,
            end_cull_cm=1850,
        )
        _spawn_wall_card(
            ctx,
            plane_sm,
            plane_u,
            plane_v,
            (-150.5, -320.0, 156.0),
            (1.0, 0.0, 0.0),
            (52.0, 70.0),
            notice_mi,
            "Notice_1999_MainCorridorS",
            "02_1F_Signage/Batched",
            standoff_cm=0.6,
            batcher=batcher,
            batch_group="Batch_1F_FolkCards",
            start_cull_cm=1550,
            end_cull_cm=1850,
        )
        # Duty Office pinned safety/meter schedule notice & Tool Room industrial warning sheet
        _spawn_wall_card(
            ctx,
            plane_sm,
            plane_u,
            plane_v,
            (-169.5, -620.0, 154.0),
            (-1.0, 0.0, 0.0),
            (46.0, 62.0),
            notice_mi,
            "Notice_1999_DutyOfficeWall",
            "02_1F_Signage/Batched",
            standoff_cm=0.6,
            batcher=batcher,
            batch_group="Batch_1F_FolkCards",
            start_cull_cm=1550,
            end_cull_cm=1850,
        )
        _spawn_wall_card(
            ctx,
            plane_sm,
            plane_u,
            plane_v,
            (515.0, 789.5, 160.0),
            (0.0, -1.0, 0.0),
            (48.0, 66.0),
            notice_mi,
            "Notice_1999_ToolRoomMeterWarn",
            "02_1F_Signage/Batched",
            standoff_cm=0.6,
            batcher=batcher,
            batch_group="Batch_1F_FolkCards",
            start_cull_cm=1550,
            end_cull_cm=1850,
        )

    # 7. Sculpted Multi-Part Grounded Room Furniture + Lao Zhou Desk Lamp & Enamel Cup + Washroom Pipes
    furn_count = 0
    for fn in data["built_furniture"]:
        _spawn_sculpted_furniture_piece(ctx, cube_sm, cyl_sm, fn, mis, batcher=batcher)
        furn_count += 1
    _spawn_duty_desk_storytelling(ctx, cube_sm, cyl_sm, cone_sm, sph_sm, data["story_note"]["location_cm"], mis, batcher=batcher)

    # Exposed vertical galvanized plumbing risers inside Room D Public Washroom over the leak buckets
    # + clean ceiling conduit risers & lower wall collars for all 4 1F MeterBoxes (batched into Batch_1F_TrimAndConduit!)
    _spawn_meter_conduit_extensions(ctx, cube_sm, cyl_sm, data["meters"], mis, "01_1F_Architecture/Batched", batcher=batcher)
    if cyl_sm is not None:
        pipe_mat = mis.get("MI_Metal_GalvanizedPipe")
        for p_idx, px_pipe in enumerate((375.0, 540.0)):
            _spawn_shape(
                ctx,
                cyl_sm,
                (px_pipe, 145.0, 160.0),
                (0.036, 0.036, 3.20),
                pipe_mat,
                f"Washroom_RiserPipe_{p_idx + 1}",
                "01_1F_Architecture/Batched",
                cast_shadow=True,
                collision=False,
                batcher=batcher,
                batch_group="Batch_1F_TrimAndConduit",
                affect_sdf=False,
                start_cull_cm=1600,
                end_cull_cm=1900,
            )
        _spawn_shape(
            ctx,
            cyl_sm,
            (460.0, 144.0, 276.0),
            (0.032, 0.032, 3.80),
            pipe_mat,
            "Washroom_OverheadPipe",
            "01_1F_Architecture/Batched",
            rot_pyr=(90.0, 0.0, 0.0),
            cast_shadow=False,
            collision=False,
            batcher=batcher,
            batch_group="Batch_1F_TrimAndConduit",
            affect_sdf=False,
            start_cull_cm=1600,
            end_cull_cm=1900,
        )

    # 8. Curated Grounded 1999 Blender Clutter FBX Props (Batched ISM/HISM!) + Purchased Millennium Dream Furniture & Street Trash
    try:
        import millennium_assets as _ma
        _ma.spawn_1f_millennium_purchased_props(ctx)
    except Exception as _ma_exc:
        ctx.log_warn(f"[MillenniumAssets] 1F purchased dressing skipped: {_ma_exc}")
    SMALL_CLUTTER_PROPS = {
        "SM_Prop_ScatteredNotices",
        "SM_Prop_VintageThermos",
        "SM_Prop_EnamelWashbasin",
        "SM_Prop_BroomAndMop",
        "SM_Prop_IronMailbox_90s",
        "SM_Prop_RedEmbroideredShoes",
    }
    NON_BLOCKING_CLUTTER_PROPS = {
        "SM_Prop_ScatteredNotices",
        "SM_Prop_RedEmbroideredShoes",
        "SM_Prop_IronMailbox_90s",
        "SM_Prop_VintageThermos",
    }
    NON_NANITE_CLUTTER_PROPS = {"SM_Prop_ScatteredNotices"}
    prop_count = 0
    primary_bucket_loc: Tuple[float, float, float] = (-124.0, -495.0, 28.0)
    for p in data["clutter_placements"]:
        pid = p["prop_id"]
        sm = prop_meshes.get(pid)
        if sm is None:
            continue
        loc = p["loc_cm"]
        pyr = p["rot_pyr"]
        scl = p.get("scale", (1.0, 1.0, 1.0))
        should_block = (
            pid not in NON_BLOCKING_CLUTTER_PROPS
            and not p.get("on_table")
            and not p.get("wall_mounted")
        )
        col_flag = bool(p.get("collision", True)) or should_block
        is_small = pid in SMALL_CLUTTER_PROPS
        batcher.add_instance(
            "Batch_1F_ClutterProps",
            "02_1F_ClutterProps/Batched",
            sm,
            loc,
            pyr,
            scl,
            collision=col_flag,
            cast_shadow=col_flag and (not is_small),
            affect_sdf=False,
            can_step_up=False,
            start_cull_cm=1400 if is_small else 1650,
            end_cull_cm=1650 if is_small else 1900,
            prefer_ism=(pid not in NON_NANITE_CLUTTER_PROPS),
            fallback_label=p["id"],
        )
        if should_block:
            add_prop_pawn_blocker(
                ctx, cube_sm, batcher, "Batch_1F_PawnBlockers", "02_1F_ClutterProps/Collision",
                sm, loc, pyr[1], scl, label=f"PawnBlocker_{p['id']}",
            )
        prop_count += 1
        if p.get("is_primary_bucket"):
            primary_bucket_loc = (float(loc[0]), float(loc[1]), float(loc[2]) + 28.0)

    # 9. Wet/Mold Deferred Decals across corridors, foyer, washroom & puddles
    decal_placements = [
        # Main Corridor North wall (shifted to Y=-220 so it never overlaps center brush sign-1f-mid at Y=[-107..+107]!)
        ("Decal_1F_MainN_01", "Leaking012A", (150.0, -220.0, 108.0), (0.0, 0.0, 180.0), (24.0, 96.0, 96.0)),
        ("Decal_1F_MainN_02", "Leaking006", (150.0, -480.0, 175.0), (0.0, 0.0, 180.0), (24.0, 42.0, 130.0)),
        ("Decal_1F_MainN_03", "Leaking019A", (150.0, -820.0, 185.0), (0.0, 0.0, 180.0), (24.0, 105.0, 105.0)),
        ("Decal_1F_MainN_04", "Leaking016A", (150.0, 520.0, 155.0), (0.0, 0.0, 180.0), (24.0, 96.0, 96.0)),
        # Main Corridor South wall (X=-150, projects onto -X wall -> Yaw=0)
        ("Decal_1F_MainS_05", "Leaking001", (-150.0, -460.0, 46.0), (0.0, 0.0, 0.0), (24.0, 130.0, 62.0)),
        ("Decal_1F_MainS_06", "Leaking018A", (-150.0, -760.0, 145.0), (0.0, 0.0, 0.0), (24.0, 105.0, 105.0)),
        ("Decal_1F_MainS_07", "Leaking009", (-150.0, 480.0, 272.0), (0.0, 0.0, 0.0), (24.0, 145.0, 42.0)),
        # South Foyer walls
        ("Decal_1F_FoyerE_08", "Leaking012A", (-340.0, 150.0, 96.0), (0.0, 0.0, -90.0), (24.0, 95.0, 95.0)),
        ("Decal_1F_FoyerW_09", "Leaking003", (-520.0, -150.0, 48.0), (0.0, 0.0, 90.0), (24.0, 125.0, 58.0)),
        # Washroom & North Rear Corridor damp stains
        ("Decal_1F_Wash_10", "Leaking019A", (480.0, 150.0, 165.0), (0.0, 0.0, -90.0), (24.0, 115.0, 115.0)),
        ("Decal_1F_Wash_10B", "Leaking012A", (345.0, 150.0, 118.0), (0.0, 0.0, -90.0), (24.0, 108.0, 128.0)),
        ("Decal_1F_RearN_11", "Leaking016A", (1110.0, -480.0, 155.0), (0.0, 0.0, 180.0), (24.0, 110.0, 110.0)),
        ("Decal_1F_RearN_12", "Leaking001", (1110.0, 420.0, 48.0), (0.0, 0.0, 180.0), (24.0, 130.0, 62.0)),
        # Room B & F (101 Parlor & Bedroom) damp corner mold decals
        ("Decal_1F_101Parlor_Corner", "Leaking018A", (470.0, -505.0, 136.0), (0.0, 0.0, 180.0), (24.0, 105.0, 118.0)),
        ("Decal_1F_101Bedroom_Corner", "Leaking019A", (790.0, -515.0, 148.0), (0.0, 0.0, 180.0), (24.0, 115.0, 120.0)),
        # Room C (102 Storage) & Room E (Tool Room) industrial damp/grime corner decals
        ("Decal_1F_102Storage_Wall", "Leaking016A", (-790.0, -1240.0, 138.0), (0.0, 0.0, 0.0), (24.0, 120.0, 110.0)),
        ("Decal_1F_ToolRoom_MeterWall", "Leaking019A", (640.0, 790.0, 152.0), (0.0, 0.0, -90.0), (24.0, 128.0, 124.0)),
        # Floor seepage & wet specular puddle decals under leaks, barred windows, Duty Office & 101 doors, and Washroom
        ("Decal_1F_FloorMain_13", "Leaking003", (-15.0, -490.0, 2.0), (0.0, -90.0, 0.0), (16.0, 165.0, 105.0)),
        ("Decal_1F_FloorMain_14", "Leaking003", (18.0, -1120.0, 2.0), (0.0, -90.0, 20.0), (16.0, 160.0, 98.0)),
        ("Decal_1F_FloorMain_101Door", "Leaking012A", (82.0, -610.0, 2.0), (0.0, -90.0, -14.0), (16.0, 140.0, 96.0)),
        ("Decal_1F_FloorFoyer_15", "Leaking003", (-460.0, 12.0, 2.0), (0.0, -90.0, 90.0), (16.0, 145.0, 92.0)),
        ("Decal_1F_FloorDutyDoor", "Leaking012A", (-320.0, -96.0, 2.0), (0.0, -90.0, 82.0), (16.0, 132.0, 88.0)),
        ("Decal_1F_FloorWash_South", "Leaking003", (325.0, -245.0, 2.0), (0.0, -90.0, 35.0), (16.0, 185.0, 122.0)),
        ("Decal_1F_FloorWash_North", "Leaking012A", (625.0, -68.0, 2.0), (0.0, -90.0, -22.0), (16.0, 180.0, 118.0)),
        ("Decal_1F_FloorWestWin", "Leaking016A", (0.0, -1350.0, 2.0), (0.0, -90.0, 12.0), (16.0, 175.0, 125.0)),
    ]
    decal_count = 0
    for d_label, d_id, d_loc, d_rpy, d_size in decal_placements:
        dmi = decal_mis.get(d_id)
        if dmi is None:
            continue
        act = ctx.spawn_actor(
            unreal.DecalActor,
            d_loc,
            unreal.Rotator(roll=d_rpy[0], pitch=d_rpy[1], yaw=d_rpy[2]),
            label=d_label,
            folder="02_1F_Decals",
        )
        if act is not None:
            if hasattr(act, "set_actor_tick_enabled"):
                try:
                    act.set_actor_tick_enabled(False)
                except Exception:
                    pass
            comp = ctx.safe_get_prop(act, "decal")
            if comp is not None:
                ctx.safe_set_prop(comp, "decal_material", dmi)
                ctx.safe_set_prop(comp, "decal_size", unreal.Vector(*d_size))
                # Graceful screen-size fade (~1500cm room / ~1800cm corridor): eliminates through-wall decal overdraw
                is_room_decal = any(k in d_label for k in ("101Parlor", "101Bedroom", "102Storage", "ToolRoom", "Wash_"))
                fade_sz = 0.018 if is_room_decal else 0.012
                ctx.safe_set_prop(comp, "fade_screen_size", fade_sz)
            decal_count += 1

    # Wet cloth-shoe footprints leading down the main corridor toward 101 & West window
    fp_mi = cn_decal_mis.get("Decal_CN_Floor_WetFootprints")
    if fp_mi is not None:
        for idx, (fx, fy, fyaw) in enumerate(
            [(22.0, -240.0, -90.0), (16.0, -560.0, -86.0), (-8.0, -920.0, -92.0)]
        ):
            act = ctx.spawn_actor(
                unreal.DecalActor,
                (fx, fy, 2.0),
                unreal.Rotator(roll=0.0, pitch=-90.0, yaw=fyaw),
                label=f"Decal_1F_WetFootprints_{idx + 1}",
                folder="02_1F_Decals",
            )
            if act is not None:
                if hasattr(act, "set_actor_tick_enabled"):
                    try:
                        act.set_actor_tick_enabled(False)
                    except Exception:
                        pass
                comp = ctx.safe_get_prop(act, "decal")
                if comp is not None:
                    ctx.safe_set_prop(comp, "decal_material", fp_mi)
                    ctx.safe_set_prop(comp, "decal_size", unreal.Vector(14.0, 95.0, 145.0))
                    ctx.safe_set_prop(comp, "fade_screen_size", 0.012)
                decal_count += 1

    # 10. Exterior Rainy-Night Opposite Facades (Batched Nanite ISM, AffectSDF=False) & Pouring Additive Rain Curtains
    ext_facade_sm = arch_meshes.get("SM_Exterior_Building_Facade")
    if ext_facade_sm is not None:
        for f_label, f_loc, f_norm in (
            ("Ext_1F_OppositeBlock_West", (0.0, -2340.0, 0.0), (0.0, 1.0, 0.0)),
            ("Ext_1F_OppositeBlock_East", (0.0, 2340.0, 0.0), (0.0, -1.0, 0.0)),
            ("Ext_1F_OppositeBlock_North", (2020.0, 0.0, 0.0), (-1.0, 0.0, 0.0)),
        ):
            f_yaw = _normal_to_blender_arch_yaw(f_norm[0], f_norm[1])
            batcher.add_instance(
                "Batch_1F_Exterior",
                "01_1F_Exterior/Batched",
                ext_facade_sm,
                f_loc,
                (0.0, f_yaw, 0.0),
                (1.0, 1.0, 1.0),
                collision=False,
                cast_shadow=False,
                affect_sdf=False,
                can_step_up=False,
                prefer_ism=True,
                fallback_label=f_label,
            )

    rain_curtains = [
        # West Main Corridor barred window (Y < -1465) — HERO SHOT backdrop rain!
        ("FX_1F_Rain_WestNear", "MI_Rain_Streak_Near", (0.0, -1488.0, 176.0), (0.0, 1.0, 0.0), (360.0, 300.0)),
        ("FX_1F_Rain_WestMid", "MI_Rain_Streak_Mid", (12.0, -1630.0, 192.0), (0.0, 1.0, 0.0), (480.0, 360.0)),
        ("FX_1F_Rain_WestFar", "MI_Rain_Streak_Far", (-20.0, -1860.0, 210.0), (0.0, 1.0, 0.0), (660.0, 440.0)),
        # East Main Corridor barred window (Y > +1465)
        ("FX_1F_Rain_EastNear", "MI_Rain_Streak_Near", (0.0, 1488.0, 176.0), (0.0, -1.0, 0.0), (360.0, 300.0)),
        ("FX_1F_Rain_EastMid", "MI_Rain_Streak_Mid", (0.0, 1640.0, 194.0), (0.0, -1.0, 0.0), (480.0, 360.0)),
        # North Rear Corridor barred window (X > +1145)
        ("FX_1F_Rain_NorthNear", "MI_Rain_Streak_Near", (1168.0, 0.0, 176.0), (-1.0, 0.0, 0.0), (360.0, 300.0)),
        ("FX_1F_Rain_NorthMid", "MI_Rain_Streak_Mid", (1320.0, 0.0, 194.0), (-1.0, 0.0, 0.0), (480.0, 360.0)),
        # South Foyer sealed unit gate (X < -835)
        ("FX_1F_Rain_SouthNear", "MI_Rain_Streak_Mid", (-875.0, 0.0, 180.0), (1.0, 0.0, 0.0), (340.0, 300.0)),
        ("FX_1F_Rain_SouthFar", "MI_Rain_Streak_Far", (-995.0, 0.0, 198.0), (1.0, 0.0, 0.0), (440.0, 350.0)),
    ]
    rain_count = 0
    for r_label, r_mi_key, r_loc, r_norm, r_dims in rain_curtains:
        rmi = mis.get(r_mi_key)
        if rmi is None:
            continue
        _spawn_wall_card(
            ctx,
            plane_sm,
            plane_u,
            plane_v,
            r_loc,
            r_norm,
            r_dims,
            rmi,
            r_label,
            "01_1F_Exterior/Rain",
            standoff_cm=0.0,
            end_cull_cm=2600,
        )
        rain_count += 1

    # 11. P.T. Warm-Tungsten vs Icy-Cyan Chiaroscuro Lighting, SkyLight, Volumetric Fog & ACES PPV
    units_cd = getattr(unreal.LightUnits, "CANDELAS", None) if hasattr(unreal, "LightUnits") else None

    def _set_mov(comp: Any) -> None:
        if hasattr(unreal, "ComponentMobility"):
            ctx.safe_set_prop(comp, "mobility", unreal.ComponentMobility.MOVABLE)

    def _spawn_caged_pendant_fixture(
        loc_cm: Tuple[float, float, float],
        bulb_mi_key: str,
        label_prefix: str,
        is_fluorescent: bool = False,
        cast_cage_shadow: bool = False,
    ) -> None:
        """
        Batch a sculpted multi-part 1999 ceiling luminaire into Batch_1F_Fixtures (NoCollision, AffectSDF=False,
        cull=1750..2050cm): eliminates 54+ individual StaticMeshActors with identical fixture silhouettes!
        """
        folder = "03_1F_Lighting/Batched"
        bgrp = "Batch_1F_Fixtures"
        x, y = float(loc_cm[0]), float(loc_cm[1])
        iron_mat = mis.get("MI_Metal_RustedIron")
        pipe_mat = mis.get("MI_Metal_GalvanizedPipe") or iron_mat
        green_mat = mis.get("MI_Metal_GreenPaintedRust") or iron_mat
        porc_mat = mis.get("MI_Ceramic_Porcelain") or mis.get("MI_Wall_PlasterUpper")
        bmi = mis.get(bulb_mi_key) or mis.get("MI_Emissive_Bulb_WarmPool")

        if is_fluorescent:
            # 1999 industrial damp twin-tube fluorescent batten mounted cleanly at ceiling Z=314..304cm
            _spawn_box(ctx, cube_sm, (x, y, CEILING_HEIGHT_CM - 3.5), (124.0, 14.0, 6.5), pipe_mat, f"FixFluoroBody_{label_prefix}", folder, True, False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1750, end_cull_cm=2050)
            for end_tag, dx in (("A", -58.0), ("B", 58.0)):
                _spawn_box(ctx, cube_sm, (x + dx, y, CEILING_HEIGHT_CM - 8.5), (3.6, 11.0, 4.8), porc_mat, f"FixFluoroCap_{label_prefix}_{end_tag}", folder, False, False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1750, end_cull_cm=2050)
            _spawn_shape(ctx, cyl_sm, (x, y - 3.0, CEILING_HEIGHT_CM - 9.2), (0.030, 0.030, 1.14), bmi, f"FixFluoroTube1_{label_prefix}", folder, (90.0, 0.0, 0.0), False, False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1750, end_cull_cm=2050)
            _spawn_shape(ctx, cyl_sm, (x, y + 3.0, CEILING_HEIGHT_CM - 9.2), (0.030, 0.030, 1.14), mis.get("MI_Glass_Dirty") or bmi, f"FixFluoroTube2_{label_prefix}", folder, (90.0, 0.0, 0.0), False, False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1750, end_cull_cm=2050)
            # Wire guard ribs flanking tubes
            for g_tag, dy in (("L", -7.2), ("R", 7.2)):
                _spawn_box(ctx, cube_sm, (x, y + dy, CEILING_HEIGHT_CM - 11.5), (122.0, 0.9, 0.9), iron_mat, f"FixFluoroGuard_{label_prefix}_{g_tag}", folder, False, False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1750, end_cull_cm=2050)
            return

        # Sculpted vintage green-enamel pendant w/ explosion-proof wire cage (Z=320 down to Z=265cm)
        _spawn_shape(ctx, cyl_sm, (x, y, CEILING_HEIGHT_CM - 2.0), (0.14, 0.14, 0.04), iron_mat, f"FixCanopy_{label_prefix}", folder, cast_shadow=False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1750, end_cull_cm=2050)
        _spawn_shape(ctx, cyl_sm, (x, y, CEILING_HEIGHT_CM - 14.0), (0.022, 0.022, 0.24), pipe_mat, f"FixStem_{label_prefix}", folder, cast_shadow=False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1750, end_cull_cm=2050)
        _spawn_shape(ctx, cyl_sm, (x, y, CEILING_HEIGHT_CM - 27.5), (0.068, 0.068, 0.06), porc_mat, f"FixSocket_{label_prefix}", folder, cast_shadow=False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1750, end_cull_cm=2050)
        # Flared vintage green-enamel cone shade + rolled iron rim (casts real downward light cone!)
        _spawn_shape(ctx, cone_sm, (x, y, CEILING_HEIGHT_CM - 35.0), (0.36, 0.36, 0.11), green_mat, f"FixShade_{label_prefix}", folder, cast_shadow=True, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1750, end_cull_cm=2050)
        _spawn_shape(ctx, cyl_sm, (x, y, CEILING_HEIGHT_CM - 40.4), (0.37, 0.37, 0.012), iron_mat, f"FixShadeRim_{label_prefix}", folder, cast_shadow=False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1750, end_cull_cm=2050)
        # Glowing incandescent bulb sphere
        _spawn_shape(ctx, sph_sm, (x, y, CEILING_HEIGHT_CM - 45.0), (0.082, 0.082, 0.095), bmi, f"FixBulb_{label_prefix}", folder, cast_shadow=False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1750, end_cull_cm=2050)
        # 4-rib welded wire cage + lower protective collar ring
        for rib_idx in range(4):
            ang = rib_idx * (math.pi * 0.5)
            rx = x + math.cos(ang) * 7.8
            ry = y + math.sin(ang) * 7.8
            _spawn_box(ctx, cube_sm, (rx, ry, CEILING_HEIGHT_CM - 46.5), (0.9, 0.9, 14.0), iron_mat, f"FixCageRib_{label_prefix}_{rib_idx + 1}", folder, cast_cage_shadow, False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1750, end_cull_cm=2050)
        _spawn_shape(ctx, cyl_sm, (x, y, CEILING_HEIGHT_CM - 53.5), (0.165, 0.165, 0.010), iron_mat, f"FixCageRing_{label_prefix}", folder, cast_shadow=False, batcher=batcher, batch_group=bgrp, affect_sdf=False, start_cull_cm=1750, end_cull_cm=2050)

    def _apply_light_culling(
        comp: Any,
        *,
        max_draw_distance: float = 0.0,
        fade_range: float = 350.0,
        affect_translucent: bool = True,
        cast_volumetric_shadow: bool = True,
    ) -> None:
        if comp is None:
            return
        if max_draw_distance > 0.0:
            ctx.safe_set_prop(comp, "max_draw_distance", float(max_draw_distance))
            ctx.safe_set_prop(comp, "max_distance_fade_range", float(min(fade_range, max_draw_distance * 0.45)))
            if hasattr(comp, "set_max_draw_distance"):
                try:
                    comp.set_max_draw_distance(float(max_draw_distance))
                except Exception:
                    pass
            if hasattr(comp, "set_max_distance_fade_range"):
                try:
                    comp.set_max_distance_fade_range(float(min(fade_range, max_draw_distance * 0.45)))
                except Exception:
                    pass
        if not affect_translucent:
            ctx.safe_set_prop(comp, "affect_translucent_lighting", False)
            if hasattr(comp, "set_affect_translucent_lighting"):
                try:
                    comp.set_affect_translucent_lighting(False)
                except Exception:
                    pass
        if not cast_volumetric_shadow:
            ctx.safe_set_prop(comp, "cast_volumetric_shadow", False)

    corridor_lights: List[Dict[str, Any]] = []
    # Millennium Dream (《千禧梦》) 1999 calibrated lighting balance (UE 5.9 RTX 4060 8GB):
    # - Never double-warm (use neutral white RGB when use_temperature=True -> eliminates R/B>3.2 orange wash!)
    # - Use downward shadow-casting SpotLights (1 VSM face vs 6-face PointLight -> ~60% VSM savings & ZERO
    #   upward wire-cage spider-shadows on the ceiling!) paired with optional cheap non-shadow ceiling bounce.
    LIGHT_SCALE = 0.72
    SPOT_SCALE = 0.80
    NEUTRAL_WARM_RGB = (255, 250, 242)
    NEUTRAL_COOL_RGB = (232, 248, 242)

    def _add_point_light(
        label: str,
        loc_cm: Tuple[float, float, float],
        intensity: float,
        temp_k: float,
        rgb: Tuple[int, int, int],
        radius_cm: float,
        cast_shadows: bool = False,
        vol_scatter: float = 1.4,
        is_room: bool = False,
        add_fixture: bool = True,
        is_fluorescent: bool = False,
        bulb_mi_key: str = "MI_Emissive_Bulb_WarmPool",
        register_flicker: bool = True,
        max_draw_distance: float = 0.0,
        fade_range: float = 350.0,
        affect_translucent: bool = False,
        cast_volumetric_shadow: bool = False,
    ) -> Optional[Any]:
        if add_fixture:
            _spawn_caged_pendant_fixture(loc_cm, bulb_mi_key, label, is_fluorescent=is_fluorescent)
        act = ctx.spawn_actor(unreal.PointLight, loc_cm, label=label, folder="03_1F_Lighting")
        if act is not None:
            if hasattr(act, "set_actor_tick_enabled"):
                try:
                    act.set_actor_tick_enabled(False)
                except Exception:
                    pass
            c = ctx.safe_get_prop(act, "point_light_component")
            _set_mov(c)
            if units_cd is not None:
                ctx.safe_set_prop(c, "intensity_units", units_cd)
            ctx.safe_set_prop(c, "intensity", float(intensity) * LIGHT_SCALE)
            ctx.safe_set_prop(c, "use_temperature", temp_k > 0.0)
            if temp_k > 0.0:
                ctx.safe_set_prop(c, "temperature", float(temp_k))
            ctx.safe_set_prop(c, "light_color", ctx.make_rgb_color(rgb[0], rgb[1], rgb[2]))
            ctx.safe_set_prop(c, "attenuation_radius", float(radius_cm))
            ctx.safe_set_prop(c, "source_radius", 2.6)
            ctx.safe_set_prop(c, "cast_shadows", bool(cast_shadows))
            ctx.safe_set_prop(c, "volumetric_scattering_intensity", float(vol_scatter))
            _apply_light_culling(
                c,
                max_draw_distance=max_draw_distance,
                fade_range=fade_range,
                affect_translucent=affect_translucent,
                cast_volumetric_shadow=cast_volumetric_shadow,
            )
            if register_flicker:
                corridor_lights.append(
                    {
                        "label": label,
                        "location_cm": loc_cm,
                        "is_room": is_room,
                        "is_flicker": False,
                        "base_intensity": float(intensity) * LIGHT_SCALE,
                        "actor": act,
                    }
                )
        return act

    def _add_pendant_spot(
        label: str,
        loc_cm: Tuple[float, float, float],
        intensity: float,
        temp_k: float,
        rgb: Tuple[int, int, int],
        radius_cm: float,
        cast_shadows: bool = True,
        vol_scatter: float = 2.6,
        inner_deg: float = 34.0,
        outer_deg: float = 74.0,
        is_room: bool = False,
        add_fixture: bool = False,
        is_fluorescent: bool = False,
        bulb_mi_key: str = "MI_Emissive_Bulb_WarmPool",
        target_offset_xy: Tuple[float, float] = (0.0, 0.0),
        max_draw_distance: float = 0.0,
        fade_range: float = 350.0,
        affect_translucent: bool = True,
        cast_volumetric_shadow: bool = True,
    ) -> Optional[Any]:
        """Downward enamel-shade ceiling SpotLight (1 VSM face vs 6, zero upward cage spider-shadow), registered in corridor_lights."""
        if add_fixture:
            _spawn_caged_pendant_fixture(loc_cm, bulb_mi_key, label, is_fluorescent=is_fluorescent)
        # Drop emission origin cleanly to Z=256cm (below wire-cage bottom ring) aimed downward into the corridor/room
        src_loc = (loc_cm[0], loc_cm[1], min(loc_cm[2], 256.0))
        tgt_loc = (loc_cm[0] + target_offset_xy[0], loc_cm[1] + target_offset_xy[1], 0.0)
        rot = ctx.compute_look_at_rotator(src_loc, tgt_loc)
        act = ctx.spawn_actor(unreal.SpotLight, src_loc, rot, label=label, folder="03_1F_Lighting")
        if act is not None:
            if hasattr(act, "set_actor_tick_enabled"):
                try:
                    act.set_actor_tick_enabled(False)
                except Exception:
                    pass
            c = ctx.safe_get_prop(act, "spot_light_component")
            _set_mov(c)
            if units_cd is not None:
                ctx.safe_set_prop(c, "intensity_units", units_cd)
            ctx.safe_set_prop(c, "intensity", float(intensity) * SPOT_SCALE)
            ctx.safe_set_prop(c, "use_temperature", temp_k > 0.0)
            if temp_k > 0.0:
                ctx.safe_set_prop(c, "temperature", float(temp_k))
            ctx.safe_set_prop(c, "light_color", ctx.make_rgb_color(rgb[0], rgb[1], rgb[2]))
            ctx.safe_set_prop(c, "inner_cone_angle", float(inner_deg))
            ctx.safe_set_prop(c, "outer_cone_angle", float(outer_deg))
            ctx.safe_set_prop(c, "attenuation_radius", float(radius_cm))
            ctx.safe_set_prop(c, "source_radius", 2.6)
            ctx.safe_set_prop(c, "cast_shadows", bool(cast_shadows))
            ctx.safe_set_prop(c, "volumetric_scattering_intensity", float(vol_scatter))
            _apply_light_culling(
                c,
                max_draw_distance=max_draw_distance,
                fade_range=fade_range,
                affect_translucent=affect_translucent,
                cast_volumetric_shadow=cast_volumetric_shadow,
            )
            corridor_lights.append(
                {
                    "label": label,
                    "location_cm": src_loc,
                    "is_room": is_room,
                    "is_flicker": False,
                    "base_intensity": float(intensity) * SPOT_SCALE,
                    "actor": act,
                }
            )
        return act

    def _add_accent_spot(
        label: str,
        loc_cm: Tuple[float, float, float],
        target_cm: Tuple[float, float, float],
        intensity: float,
        temp_k: float,
        rgb: Tuple[int, int, int],
        inner_deg: float,
        outer_deg: float,
        radius_cm: float,
        cast_shadows: bool = True,
        vol_scatter: float = 2.2,
        folder: str = "03_1F_Lighting/Accents",
        max_draw_distance: float = 0.0,
        fade_range: float = 350.0,
        affect_translucent: bool = False,
        cast_volumetric_shadow: bool = False,
    ) -> Optional[Any]:
        """Spawn a localized directional storytelling SpotLight (kept outside 16-slot corridor_lights array)."""
        rot = ctx.compute_look_at_rotator(loc_cm, target_cm)
        act = ctx.spawn_actor(unreal.SpotLight, loc_cm, rot, label=label, folder=folder)
        if act is not None:
            if hasattr(act, "set_actor_tick_enabled"):
                try:
                    act.set_actor_tick_enabled(False)
                except Exception:
                    pass
            c = ctx.safe_get_prop(act, "spot_light_component")
            _set_mov(c)
            if units_cd is not None:
                ctx.safe_set_prop(c, "intensity_units", units_cd)
            ctx.safe_set_prop(c, "intensity", float(intensity) * SPOT_SCALE)
            ctx.safe_set_prop(c, "use_temperature", temp_k > 0.0)
            if temp_k > 0.0:
                ctx.safe_set_prop(c, "temperature", float(temp_k))
            ctx.safe_set_prop(c, "light_color", ctx.make_rgb_color(rgb[0], rgb[1], rgb[2]))
            ctx.safe_set_prop(c, "inner_cone_angle", float(inner_deg))
            ctx.safe_set_prop(c, "outer_cone_angle", float(outer_deg))
            ctx.safe_set_prop(c, "attenuation_radius", float(radius_cm))
            ctx.safe_set_prop(c, "source_radius", 1.6)
            ctx.safe_set_prop(c, "specular_scale", 0.22)
            ctx.safe_set_prop(c, "cast_shadows", bool(cast_shadows))
            ctx.safe_set_prop(c, "volumetric_scattering_intensity", float(vol_scatter))
            _apply_light_culling(
                c,
                max_draw_distance=max_draw_distance,
                fade_range=fade_range,
                affect_translucent=affect_translucent,
                cast_volumetric_shadow=cast_volumetric_shadow,
            )
        return act

    # Asymmetric broken-tenement practical corridor & room lights (16 dimmable slots, 100% synced with flicker/blackout!):
    # - Hero Main Corridor lights & all 4 Cold Moonlight shafts stay full-distance visible (max_draw_distance=0)
    # - Non-hero enclosed room lights, secondary bounces, rear corridor & room accents fade gracefully over 350cm
    #   at attenuation_radius + 1000..1200cm to eliminate through-wall lighting & VSM evaluation with zero pop!
    need_corridor_fix = ceil_bay_sm is None
    # 1) South Foyer warm tungsten pool (Hero corridor -> full distance)
    _add_pendant_spot("Light_1F_Foyer_Sodium", (-308.0, 0.0, 256.0), 134.0, 3050.0, NEUTRAL_WARM_RGB, 420.0, True, 2.8, 34.0, 74.0, False, add_fixture=need_corridor_fix)
    # 2) Main Corridor Center T-Junction (Hero corridor -> full distance, grazes sign-1f-mid!)
    _add_pendant_spot("Light_1F_MainCorridor_Center", (0.0, 12.0, 256.0), 148.0, 3000.0, NEUTRAL_WARM_RGB, 440.0, True, 3.0, 36.0, 76.0, False, add_fixture=need_corridor_fix, target_offset_xy=(26.0, 0.0))
    # 3) Main Corridor West Mid — LIVE BP_FlickerLamp (Hero corridor -> full distance!)
    if need_corridor_fix:
        _spawn_caged_pendant_fixture((0.0, -628.0, 264.0), "MI_Emissive_Bulb_Flicker", "Light_1F_MainCorridor_Flicker")
    flicker_bp = bps.get("flicker")
    if flicker_bp is not None:
        fl_act = ctx.spawn_actor(
            flicker_bp.generated_class(),
            (0.0, -628.0, 256.0),
            label="Light_1F_MainCorridor_BP_FlickerLamp",
            folder="03_1F_Lighting",
        )
        if fl_act is not None:
            fl_lc = ctx.safe_get_prop(fl_act, "flicker_light")
            if fl_lc is not None:
                ctx.safe_set_prop(fl_lc, "cast_shadows", False)
                ctx.safe_set_prop(fl_lc, "attenuation_radius", 360.0)
                ctx.safe_set_prop(fl_lc, "source_radius", 2.4)
                ctx.safe_set_prop(fl_lc, "specular_scale", 0.55)
            try:
                import corridor_flicker_director as _cfd

                _cfd.optimize_flicker_lamp_actor(
                    ctx,
                    fl_act,
                    cast_shadows=False,
                    max_draw_distance=0.0,
                    max_distance_fade_range=0.0,
                )
            except Exception as _cfd_exc:
                ctx.log_warn(f"[1F_Lighting] BP_FlickerLamp optimize skipped: {_cfd_exc}")
            corridor_lights.append(
                {
                    "label": "Light_1F_MainCorridor_BP_FlickerLamp",
                    "location_cm": (0.0, -628.0, 256.0),
                    "is_room": False,
                    "is_flicker": True,
                    "base_intensity": 42.0,
                    "actor": fl_act,
                }
            )
    else:
        _add_pendant_spot("Light_1F_MainCorridor_WestDim", (0.0, -628.0, 256.0), 66.0, 4700.0, NEUTRAL_COOL_RGB, 360.0, True, 2.0, 32.0, 72.0, False, add_fixture=False)
    if need_corridor_fix:
        _spawn_caged_pendant_fixture((0.0, -308.0, 264.0), "MI_Emissive_Bulb_Dead", "Dead_MainW1")
        _spawn_caged_pendant_fixture((0.0, -948.0, 264.0), "MI_Emissive_Bulb_Dead", "Dead_MainW2")
        _spawn_caged_pendant_fixture((0.0, 652.0, 264.0), "MI_Emissive_Bulb_Dead", "Dead_MainE1")
    # 4) Main Corridor East warm pool (Hero corridor -> full distance)
    _add_pendant_spot("Light_1F_MainCorridor_East", (0.0, 332.0, 256.0), 104.0, 2980.0, NEUTRAL_WARM_RGB, 410.0, True, 2.4, 34.0, 74.0, False, add_fixture=need_corridor_fix)
    # 5) West Link Corridor dim warm pool (downward shade SpotLight prevents cross-wall bleed into 101 Parlor!)
    _add_pendant_spot("Light_1F_WestLink", (332.0, -1280.0, 256.0), 76.0, 3000.0, NEUTRAL_WARM_RGB, 340.0, False, 1.4, 30.0, 66.0, False, add_fixture=need_corridor_fix, max_draw_distance=1480.0, fade_range=350.0, affect_translucent=False, cast_volumetric_shadow=False)
    # 6) North Rear Bike Corridor warm tungsten pools (downward SpotLights prevent bleed into Tool Room!)
    _add_pendant_spot("Light_1F_RearCorridor_W", (960.0, -628.0, 256.0), 100.0, 3020.0, NEUTRAL_WARM_RGB, 420.0, True, 2.4, 34.0, 74.0, False, add_fixture=need_corridor_fix, max_draw_distance=1630.0, fade_range=350.0)
    _add_pendant_spot("Light_1F_RearCorridor_E", (960.0, 652.0, 256.0), 74.0, 2950.0, NEUTRAL_WARM_RGB, 340.0, False, 1.4, 30.0, 66.0, False, add_fixture=need_corridor_fix, max_draw_distance=1510.0, fade_range=350.0, affect_translucent=False, cast_volumetric_shadow=False)
    # 7) Room Lights — physically grounded to real ceiling fixtures with tight downward cones (zero cross-wall light leak!)
    _add_point_light("Light_1F_DutyOffice_DeskLamp", (-590.0, -245.0, 132.0), 34.0, 2900.0, NEUTRAL_WARM_RGB, 210.0, False, 1.0, True, add_fixture=False, max_draw_distance=1360.0, fade_range=350.0)
    _add_pendant_spot("Light_1F_DutyOffice_NoteSpill", (-445.0, -485.0, 256.0), 92.0, 3050.0, NEUTRAL_WARM_RGB, 350.0, True, 1.4, 34.0, 72.0, True, add_fixture=True, is_fluorescent=False, max_draw_distance=1440.0, fade_range=350.0, affect_translucent=False)
    _add_pendant_spot("Light_1F_101Parlor_Lantern", (315.0, -830.0, 256.0), 124.0, 3300.0, NEUTRAL_WARM_RGB, 390.0, True, 1.8, 36.0, 76.0, True, add_fixture=True, is_fluorescent=False, max_draw_distance=1500.0, fade_range=350.0, affect_translucent=False)
    _add_pendant_spot("Light_1F_101Bedroom_Dim", (640.0, -800.0, 256.0), 58.0, 3100.0, NEUTRAL_WARM_RGB, 320.0, False, 0.9, 32.0, 66.0, True, add_fixture=True, is_fluorescent=False, max_draw_distance=1440.0, fade_range=350.0, affect_translucent=False, cast_volumetric_shadow=False)
    _add_pendant_spot("Light_1F_Washroom_Cold", (480.0, -160.0, 286.0), 94.0, 4900.0, NEUTRAL_COOL_RGB, 400.0, True, 2.0, 36.0, 74.0, True, add_fixture=True, is_fluorescent=True, bulb_mi_key="MI_Emissive_Bulb_Flicker", max_draw_distance=1510.0, fade_range=350.0, affect_translucent=False)
    # Room C (102 Storage) & Room E (Tool Room): real downward shadow-casting ceiling fluorescents (zero corridor leak!)
    _add_pendant_spot("Light_1F_102Storage_Dim", (-480.0, -1120.0, 286.0), 74.0, 5000.0, NEUTRAL_COOL_RGB, 360.0, True, 1.1, 34.0, 72.0, True, add_fixture=True, is_fluorescent=True, bulb_mi_key="MI_Emissive_Bulb_Flicker", max_draw_distance=1490.0, fade_range=350.0, affect_translucent=False)
    _add_pendant_spot("Light_1F_ToolRoom_Cold", (480.0, 480.0, 286.0), 84.0, 4700.0, NEUTRAL_COOL_RGB, 360.0, True, 1.4, 34.0, 72.0, True, add_fixture=True, is_fluorescent=True, bulb_mi_key="MI_Emissive_Bulb_Flicker", max_draw_distance=1490.0, fade_range=350.0, affect_translucent=False)

    # Flush all ISM/HISM batched static geometry Actors now that architecture, trim, furniture, clutter, blockers & fixtures are queued!
    batch_stats = batcher.flush(ctx)
    ctx.log_info(
        f"[1F_Batch] Flushed static ISM/HISM batches: batch_actors={batch_stats['batch_actors']}, "
        f"ism_comps={batch_stats['ism_components']}, hism_comps={batch_stats['hism_components']}, "
        f"instances_batched={batch_stats['instances_batched']}, fallbacks={batch_stats['fallback_actors']}."
    )

    # Room-by-Room Storytelling Accent Spotlights (physically bounded inside rooms; zero through-door shadowless spills!):
    note_c = data["story_note"]["location_cm"]
    _add_accent_spot("Spot_1F_DutyNote_DeskLamp", (note_c[0] + 15.0, note_c[1] - 13.0, 102.0), (note_c[0], note_c[1], 76.0), 76.0, 2850.0, NEUTRAL_WARM_RGB, 18.0, 44.0, 195.0, False, 1.6, max_draw_distance=1200.0, fade_range=350.0)
    key_c = data["tutorial_cues"]["key_table_cm"]
    _add_accent_spot("Spot_1F_102Key_Glint", (key_c[0] + 46.0, key_c[1] + 34.0, 226.0), (key_c[0], key_c[1], 86.0), 92.0, 5200.0, NEUTRAL_COOL_RGB, 12.0, 26.0, 260.0, False, 1.6, max_draw_distance=1280.0, fade_range=350.0)
    _add_accent_spot("Spot_1F_ToolMeter_Frame", (640.0, 625.0, 252.0), (640.0, 785.0, 154.0), 98.0, 4800.0, NEUTRAL_COOL_RGB, 16.0, 38.0, 270.0, False, 1.8, max_draw_distance=1280.0, fade_range=350.0)

    # Cold Rainy-Night Moonlight Shafts pouring through genuine exterior barred window openings (cast_shadows=True!)
    moon_shafts = [
        # West Main Corridor Barred Window (HERO SHOT 1 signature cold moonlight beam!)
        ("Light_1F_Moon_WestWindow", (48.0, -1890.0, 264.0), (-26.0, -1040.0, 0.0), 1280.0, (112, 166, 226), 14.0, 34.0, 1400.0, True, 5.8),
        # East Main Corridor Barred Window
        ("Light_1F_Moon_EastWindow", (-42.0, 1890.0, 264.0), (20.0, 1080.0, 0.0), 980.0, (112, 166, 226), 14.0, 34.0, 1280.0, True, 4.8),
        # North Rear Corridor Barred Window
        ("Light_1F_Moon_NorthWindow", (1560.0, 42.0, 264.0), (760.0, -24.0, 0.0), 920.0, (112, 166, 226), 15.0, 36.0, 1220.0, True, 4.4),
        # South Foyer Sealed Unit Gate cold streetlamp backlight
        ("Light_1F_Streetlamp_SouthGate", (-1120.0, 0.0, 235.0), (-560.0, 0.0, 68.0), 132.0, (112, 166, 226), 18.0, 42.0, 740.0, True, 2.0),
    ]
    for m_label, m_loc, m_tgt, m_int, m_rgb, m_in, m_out, m_rad, m_sh, m_vol in moon_shafts:
        m_rot = ctx.compute_look_at_rotator(m_loc, m_tgt)
        sp_act = ctx.spawn_actor(unreal.SpotLight, m_loc, m_rot, label=m_label, folder="03_1F_Lighting/Exterior")
        if sp_act is not None:
            c = ctx.safe_get_prop(sp_act, "spot_light_component")
            _set_mov(c)
            if units_cd is not None:
                ctx.safe_set_prop(c, "intensity_units", units_cd)
            ctx.safe_set_prop(c, "intensity", float(m_int))
            ctx.safe_set_prop(c, "use_temperature", False)
            ctx.safe_set_prop(c, "light_color", ctx.make_rgb_color(m_rgb[0], m_rgb[1], m_rgb[2]))
            ctx.safe_set_prop(c, "inner_cone_angle", float(m_in))
            ctx.safe_set_prop(c, "outer_cone_angle", float(m_out))
            ctx.safe_set_prop(c, "attenuation_radius", float(m_rad))
            ctx.safe_set_prop(c, "source_radius", 2.0)
            ctx.safe_set_prop(c, "specular_scale", 0.72)
            ctx.safe_set_prop(c, "cast_shadows", bool(m_sh))
            ctx.safe_set_prop(c, "volumetric_scattering_intensity", float(m_vol))

    # Hero Shot 1 Volumetric Flashlight Cone aligned to Cam_01_1F_OriginalCorridor (tagged CaptureOnlyViewmodel)
    hc_loc = HERO_CAMERA_1F["location_cm"]
    hc_tgt = HERO_CAMERA_1F["target_cm"]
    hero_fl_loc = (hc_loc[0] + 10.0, hc_loc[1] - 58.0, hc_loc[2] - 13.0)
    hero_fl_rot = ctx.compute_look_at_rotator(hero_fl_loc, (68.0, -340.0, 92.0))
    hero_fl = ctx.spawn_actor(
        unreal.SpotLight,
        hero_fl_loc,
        hero_fl_rot,
        label="Light_Hero_1F_CaptureFlashlight",
        folder="03_1F_Lighting",
    )
    if hero_fl is not None:
        ctx.safe_set_prop(hero_fl, "tags", [unreal.Name("CaptureOnlyViewmodel")])
        c = ctx.safe_get_prop(hero_fl, "spot_light_component")
        _set_mov(c)
        if units_cd is not None:
            ctx.safe_set_prop(c, "intensity_units", units_cd)
        ctx.safe_set_prop(c, "intensity", 230.0)
        ctx.safe_set_prop(c, "use_temperature", True)
        ctx.safe_set_prop(c, "temperature", 5100.0)
        ctx.safe_set_prop(c, "light_color", ctx.make_rgb_color(255, 252, 246))
        ctx.safe_set_prop(c, "inner_cone_angle", 9.0)
        ctx.safe_set_prop(c, "outer_cone_angle", 25.0)
        ctx.safe_set_prop(c, "attenuation_radius", 1280.0)
        ctx.safe_set_prop(c, "source_radius", 2.0)
        ctx.safe_set_prop(c, "cast_shadows", True)
        ctx.safe_set_prop(c, "volumetric_scattering_intensity", 5.2)

    # SkyLight (low rainy-night fill with black lower hemisphere so corridor horror shadows stay anchored!)
    sky_act = ctx.spawn_actor(unreal.SkyLight, (0.0, 0.0, 700.0), label="SkyLight_1F_RainyNight", folder="03_1F_Lighting")
    if sky_act is not None:
        sc = ctx.safe_get_prop(sky_act, "light_component")
        _set_mov(sc)
        hdri_tex = (imported or {}).get("hdris", {}).get("kloppenheim_07_puresky")
        if hdri_tex is not None and hasattr(unreal, "SkyLightSourceType"):
            ctx.safe_set_prop(sc, "source_type", unreal.SkyLightSourceType.SLS_SPECIFIED_CUBEMAP)
            ctx.safe_set_prop(sc, "cubemap", hdri_tex)
        else:
            ctx.safe_set_prop(sc, "real_time_capture", True)
        ctx.safe_set_prop(sc, "intensity", 0.07)
        ctx.safe_set_prop(sc, "light_color", ctx.make_rgb_color(142, 178, 224))
        ctx.safe_set_prop(sc, "lower_hemisphere_is_black", True)

    # Volumetric ExponentialHeightFog (dreamcore liminal air haze — hazy 1999 humid corridor depth)
    fog_act = ctx.spawn_actor(
        unreal.ExponentialHeightFog,
        (0.0, 0.0, 120.0),
        label="Fog_1F_RainyNightVolumetric",
        folder="03_1F_Lighting",
    )
    if fog_act is not None:
        fc = ctx.safe_get_prop(fog_act, "component")
        ctx.safe_set_prop(fc, "fog_density", 0.022)
        ctx.safe_set_prop(fc, "fog_height_falloff", 0.18)
        ctx.safe_set_prop(fc, "start_distance", 130.0)
        ctx.safe_set_prop(fc, "fog_max_opacity", 0.72)
        ctx.safe_set_prop(fc, "fog_inscattering_color", unreal.LinearColor(0.028, 0.038, 0.054, 1.0))
        ctx.safe_set_prop(fc, "volumetric_fog", True)
        ctx.safe_set_prop(fc, "volumetric_fog_scattering_distribution", 0.58)
        ctx.safe_set_prop(fc, "volumetric_fog_albedo", ctx.make_rgb_color(188, 200, 210))
        ctx.safe_set_prop(fc, "volumetric_fog_extinction_scale", 1.02)
        ctx.safe_set_prop(fc, "volumetric_fog_view_distance", 3600.0)

    # Unbound ACES Filmic Millennium Dream PostProcessVolume (locked horror EV + Local Exposure + restrained bloom)
    ppv = ctx.spawn_actor(
        unreal.PostProcessVolume,
        (0.0, 0.0, 160.0),
        label="PPV_1F_HorrorGrade",
        folder="03_1F_Lighting",
    )
    if ppv is not None:
        ctx.safe_set_prop(ppv, "unbound", True)
        ctx.safe_set_prop(ppv, "priority", 10.0)
    import patrol_night
    patrol_night.apply(1)

    # 12. Balanced 1F Spatial Mono Point Cues + Stereo Tenement Room Bed (via audio_mix_director)
    import audio_mix_director  # type: ignore

    audio_count = audio_mix_director.spawn_1f_ambient_audio(ctx, imported, primary_bucket_loc)

    # 13. PlayerStart at exact converted 1F.spawn + Hero Capture Camera + Inspection Cameras
    sp = data["spawn"]
    ctx.spawn_actor(
        unreal.PlayerStart,
        sp["eye_location_cm"],
        unreal.Rotator(roll=0.0, pitch=0.0, yaw=sp["yaw_deg"]),
        label="PlayerStart_1F_OriginalSpawn",
        folder="05_1F_Gameplay",
    )

    cine_cls = getattr(unreal, "CineCameraActor", unreal.CameraActor)
    cam_actors: Dict[str, Any] = {}
    for cspec in [HERO_CAMERA_1F] + SECONDARY_CAMERAS_1F:
        cloc = cspec["location_cm"]
        ctgt = cspec["target_cm"]
        crot = ctx.compute_look_at_rotator(cloc, ctgt)
        cam = ctx.spawn_actor(cine_cls, cloc, crot, label=cspec["name"], folder="06_CaptureCameras")
        if cam is not None:
            comp = ctx.safe_get_prop(cam, "camera_component")
            if comp is not None:
                ctx.safe_set_prop(comp, "current_focal_length", float(cspec["focal_length_mm"]))
                ctx.safe_set_prop(comp, "current_aperture", float(cspec["aperture"]))
                ctx.safe_set_prop(comp, "constrain_aspect_ratio", True)
                ctx.safe_set_prop(comp, "aspect_ratio", 16.0 / 9.0)
                focus = ctx.safe_get_prop(comp, "focus_settings")
                if focus is not None:
                    if hasattr(unreal, "CameraFocusMethod"):
                        if cspec.get("disable_dof", False) and hasattr(unreal.CameraFocusMethod, "DISABLE"):
                            ctx.safe_set_prop(focus, "focus_method", unreal.CameraFocusMethod.DISABLE)
                        else:
                            ctx.safe_set_prop(focus, "focus_method", unreal.CameraFocusMethod.MANUAL)
                    ctx.safe_set_prop(focus, "manual_focus_distance", float(cspec.get("focus_distance_cm", 600.0)))
                    ctx.safe_set_prop(comp, "focus_settings", focus)
            cam_actors[cspec["name"]] = cam

    # Point Editor viewport at Hero Shot 1
    u_sub = ctx.get_subsystem("UnrealEditorSubsystem")
    if u_sub is not None and hasattr(u_sub, "set_level_viewport_camera_info"):
        try:
            u_sub.set_level_viewport_camera_info(
                unreal.Vector(*HERO_CAMERA_1F["location_cm"]),
                ctx.compute_look_at_rotator(HERO_CAMERA_1F["location_cm"], HERO_CAMERA_1F["target_cm"]),
            )
        except Exception:
            pass

    hero_cam_out = dict(HERO_CAMERA_1F)
    hero_cam_out["rotation_pyr_deg"] = _look_at_pyr(HERO_CAMERA_1F["location_cm"], HERO_CAMERA_1F["target_cm"])
    hero_cam_out["actor"] = cam_actors.get(HERO_CAMERA_1F["name"])

    ctx.log_info(
        f"[1F_Orig] Populated complete 6-room 1F tenement: slabs={slab_count}, walls={wall_count}, "
        f"pillars={pillar_count}, doors_framed={len(data['doors'])}, plaques={plaque_count}, "
        f"brush_signs={sign_count}, res_doors={res_count}, furniture={furn_count}, props={prop_count}, "
        f"decals={decal_count}, rain={rain_count}, lights={len(corridor_lights)}, audio={audio_count}."
    )

    return {
        "schema_version": 1,
        "floor_number": 1,
        "coordinate_contract": data["coordinate_contract"],
        "spawn": data["spawn"],
        "doors": data["doors"],
        "keys": data["keys"],
        "meters": data["meters"],
        "wardrobes": data["wardrobes"],
        "batteries": data["batteries"],
        "resident_doors": data["resident_doors"],
        "story_note": data["story_note"],
        "ghost_anchors": data["ghost_anchors"],
        "patrol_loop_cm": data["patrol_loop_cm"],
        "signs": data["signs"],
        "lamps": data["lamps"],
        "tutorial_cues": data["tutorial_cues"],
        "corridor_lights": corridor_lights,
        "ppv_actor": ppv,
        "hero_camera": hero_cam_out,
        "secondary_cameras": [
            dict(c, rotation_pyr_deg=_look_at_pyr(c["location_cm"], c["target_cm"]), actor=cam_actors.get(c["name"]))
            for c in SECONDARY_CAMERAS_1F
        ],
        "gameplay_data": data["gameplay_data"],
    }


# ---------------------------------------------------------------------------
# Offline Pure-Python Geometry, Clearance & Signage Self-Test (Zero GPU!)
# ---------------------------------------------------------------------------
# Verified wall-side enamel plaque offsets (+1 = right/+R tangent, -1 = left/-R tangent when facing door)
# Every placement sits cleanly on a 98cm solid wall segment at Z=214..216cm (eye-level-above),
# clear of architraves (+-72.4cm), couplets (top Z=178cm), wall signs, payphones & wall fans.
DOOR_PLAQUE_SIDE_1F: Dict[str, float] = {
    "door-1f-duty": 1.0,       # (-222, -160, 214) — 246cm clear of Foyer RedPayphone
    "door-1f-wash-s": 1.0,     # (160, -222, 214)  — approach side from T-junction, 95cm clear of Sign_1F_Mid
    "door-1f-101": 1.0,        # (160, -542, 214)  — approach side, 26cm above Couplet_Door101_Right
    "door-1f-101-inner": -1.0, # (480, -1058, 214) — 228cm clear of 101 Parlor WallIronFan
    "door-1f-102": -1.0,       # (-160, -862, 214) — approach side walking West from 101/Main Corridor
    "door-1f-tool": -1.0,      # (160, 222, 216)   — approach side from T-junction, 95cm clear of Sign_1F_Mid
    "door-1f-wash-n": 1.0,     # (800, -98, 214)   — approach side from Rear Corridor West
}


def _compute_1f_door_plaque_placement(dr: Dict[str, Any]) -> Tuple[Tuple[float, float, float], Tuple[float, float]]:
    cx, cy, _ = dr["center_cm"]
    nx, ny, _ = dr["front_normal"]
    # Viewer facing door looks along (-nx, -ny); UE5 left-handed Right tangent is (ny, -nx)
    rx, ry = ny, -nx
    side_sign = float(DOOR_PLAQUE_SIDE_1F.get(dr["id"], 1.0))
    tangent_offset = 98.0
    pl_z = 216.0 if dr["is_iron"] else 214.0
    pl_loc = (
        round(cx + rx * side_sign * tangent_offset + nx * (WALL_THICKNESS_CM * 0.5 + 0.8), 2),
        round(cy + ry * side_sign * tangent_offset + ny * (WALL_THICKNESS_CM * 0.5 + 0.8), 2),
        pl_z,
    )
    spec = next((s for s in SIGN_ASSET_SPECS if s["anchor_id"] == dr["id"]), None)
    pl_dims = tuple(spec["dims_cm"]) if spec is not None else (40.0, 20.0)
    return pl_loc, (float(pl_dims[0]), float(pl_dims[1]))


def _point_in_any_slab(x: float, y: float, slabs: Sequence[Dict[str, Any]], eps: float = 0.5) -> Optional[Dict[str, Any]]:
    for sl in slabs:
        if (sl["min_x_cm"] - eps) <= x <= (sl["max_x_cm"] + eps) and (sl["min_y_cm"] - eps) <= y <= (sl["max_y_cm"] + eps):
            return sl
    return None


def _point_to_segment_dist(px: float, py: float, x1: float, y1: float, x2: float, y2: float) -> float:
    dx, dy = x2 - x1, y2 - y1
    l2 = dx * dx + dy * dy
    if l2 <= 1e-6:
        return math.hypot(px - x1, py - y1)
    t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / l2))
    return math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))


def _dist_to_solid_wall_surface(px: float, py: float, full_walls: Sequence[Dict[str, Any]]) -> float:
    """Signed minimum distance from (px, py) to nearest solid full-height wall surface (>=0 means not embedded)."""
    best = 1e9
    for w in full_walls:
        d_center = _point_to_segment_dist(px, py, w["p1_cm"][0], w["p1_cm"][1], w["p2_cm"][0], w["p2_cm"][1])
        d_surf = d_center - w["thickness_cm"] * 0.5
        if d_surf < best:
            best = d_surf
    return round(best, 2)


def simulate_1f_static_batch_plan(data: Dict[str, Any]) -> Dict[str, Any]:
    """
    Pure-Python dry-run audit of the 1F ISM/HISM batching partition (zero UE5 dependency).
    Verifies collision bucketing isolation (BlockAll vs NoCollision), SDF separation, and
    exact before/after StaticMeshActor & component counts.
    """
    b = _StaticInstanceBatcher()
    wet_slabs = {
        "slab-f1-1-5", "slab-f1-3-5", "slab-f1-4-5", "slab-f1-5-6", "slab-f1-9-5",
        "slab-f1-5-2", "slab-f1-4-3", "slab-f1-5-3", "slab-f1-4-4", "slab-f1-5-4",
    }
    bulb_map = {
        "slab-f1-5-6": "MI_Emissive_Bulb_WarmPool",
        "slab-f1-5-5": "MI_Emissive_Bulb_WarmPool",
        "slab-f1-3-5": "MI_Emissive_Bulb_Flicker",
        "slab-f1-6-5": "MI_Emissive_Bulb_WarmPool",
        "slab-f1-1-4": "MI_Emissive_Bulb_WarmPool",
        "slab-f1-3-2": "MI_Emissive_Bulb_WarmPool",
        "slab-f1-7-2": "MI_Emissive_Bulb_WarmPool",
    }
    floor_mat_map = {
        "corridor_terrazzo": "MI_Floor_TerrazzoWorn",
        "room_tile": "MI_Floor_TerrazzoWetPuddle",
        "room_wood": "MI_Wood_AgedDoor",
        "room_concrete": "MI_Floor_ConcreteWorn",
    }
    wall_theme_mats = {
        "corridor": ("MI_Wall_WainscotDamp", "MI_Wall_PlasterUpper", "MI_Metal_GreenPaintedRust"),
        "concrete": ("MI_Concrete_StructuralDamp", "MI_Wall_PlasterDamaged", "MI_Concrete_StructuralDamp"),
        "plaster": ("MI_Wall_PlasterDamaged", "MI_Wall_PlasterUpper", "MI_Wood_PeelingPaint"),
    }

    for sl in data["slabs"]:
        sid = sl["id"]
        is_wet = sid in wet_slabs
        if sl["material"] in ("corridor_terrazzo", "room_tile"):
            ov = {0: "MI_Floor_TerrazzoWetPuddle"} if is_wet else None
            b.add_instance("Batch_1F_ArchStatic", "F", "SM_Floor_Bay_Terrazzo", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides=ov, collision=True, cast_shadow=False, affect_sdf=True, can_step_up=True, prefer_ism=True)
        else:
            fm = "MI_Floor_TerrazzoWetPuddle" if is_wet else floor_mat_map.get(sl["material"], "MI_Floor_TerrazzoWorn")
            b.add_instance("Batch_1F_ArchStatic", "F", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: fm}, collision=True, cast_shadow=False, affect_sdf=True, can_step_up=True)
        if sl["has_ceiling"]:
            if not sl["is_room"]:
                bm = bulb_map.get(sid, "MI_Emissive_Bulb_Dead")
                b.add_instance("Batch_1F_ArchStatic", "C", "SM_Ceiling_Bay_Beam", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={2: bm}, collision=True, cast_shadow=True, affect_sdf=True, can_step_up=False)
            else:
                b.add_instance("Batch_1F_ArchStatic", "C", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "MI_Ceiling_ConcreteMold"}, collision=True, cast_shadow=True, affect_sdf=True, can_step_up=False)
                b.add_instance("Batch_1F_ArchStatic", "B", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "MI_Concrete_StructuralDamp"}, collision=False, cast_shadow=True, affect_sdf=True, can_step_up=False)
                if sl["is_room"] and (sl["col"] % 2 == 0):
                    b.add_instance("Batch_1F_ArchStatic", "B", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "MI_Concrete_StructuralDamp"}, collision=False, cast_shadow=True, affect_sdf=True, can_step_up=False)

    door_jamb_pts = set()
    for dr in data["doors"]:
        cx, cy, _ = dr["center_cm"]
        if dr["orientation"] == "horizontal":
            door_jamb_pts.add((round(cx, 1), round(cy - 62.0, 1)))
            door_jamb_pts.add((round(cx, 1), round(cy + 62.0, 1)))
        else:
            door_jamb_pts.add((round(cx - 62.0, 1), round(cy, 1)))
            door_jamb_pts.add((round(cx + 62.0, 1), round(cy, 1)))

    corner_cands: Dict[Tuple[float, float], int] = {}
    unbatched_count = 0
    for w in data["walls"]:
        if w["id"] in EXTERIOR_HERO_WALL_OVERRIDES:
            unbatched_count += 1
            continue
        dado_m, upper_m, rail_m = wall_theme_mats.get(w["wall_theme"], wall_theme_mats["corridor"])
        if w["is_lintel"]:
            b.add_instance("Batch_1F_ArchStatic", "W", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: upper_m}, collision=True, cast_shadow=True, affect_sdf=True)
        else:
            b.add_instance("Batch_1F_ArchStatic", "W", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: dado_m}, collision=True, cast_shadow=True, affect_sdf=True)
            b.add_instance("Batch_1F_ArchStatic", "W", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: upper_m}, collision=True, cast_shadow=True, affect_sdf=True)
            if w["length_cm"] >= 36.0:
                for tm in (rail_m, "MI_Concrete_StructuralDamp", "MI_Concrete_StructuralDamp", rail_m, "MI_Concrete_StructuralDamp"):
                    b.add_instance("Batch_1F_TrimAndConduit", "T", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: tm}, collision=False, cast_shadow=False, affect_sdf=False, start_cull_cm=2200, end_cull_cm=2600)
                if w["length_cm"] >= 140.0 and w["wall_theme"] in ("corridor", "concrete"):
                    for _ in range(2):
                        b.add_instance("Batch_1F_TrimAndConduit", "T", "Cylinder", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "MI_Metal_GalvanizedPipe"}, collision=False, cast_shadow=False, affect_sdf=False, start_cull_cm=2200, end_cull_cm=2600)
            for pt in (w["p1_cm"], w["p2_cm"]):
                key = (round(pt[0], 1), round(pt[1], 1))
                if key not in door_jamb_pts:
                    corner_cands[key] = corner_cands.get(key, 0) + 1

    for _k, deg in corner_cands.items():
        if deg >= 2:
            b.add_instance("Batch_1F_ArchStatic", "P", "SM_Corridor_Corner_Pillar", (0, 0, 0), (0, 0, 0), (1, 1, 1), collision=True, cast_shadow=True, affect_sdf=True, prefer_ism=True)

    for dr in data["doors"]:
        fm = "MI_Metal_GreenPaintedRust" if dr["is_iron"] else "MI_Wood_AgedDoor"
        am = "MI_Metal_RustedIron" if dr["is_iron"] else "MI_Wood_PeelingPaint"
        sm = "MI_Terrazzo_BrassStrip" if dr["is_iron"] else "MI_Concrete_StructuralDamp"
        for _ in range(3):
            b.add_instance("Batch_1F_TrimAndConduit", "DF", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: fm}, collision=False, cast_shadow=True, affect_sdf=False, start_cull_cm=2200, end_cull_cm=2600)
        for _ in range(3):
            b.add_instance("Batch_1F_TrimAndConduit", "DF", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: am}, collision=False, cast_shadow=False, affect_sdf=False, start_cull_cm=2200, end_cull_cm=2600)
        if not dr["is_iron"]:
            b.add_instance("Batch_1F_TrimAndConduit", "DF", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "MI_Exterior_WindowDark"}, collision=False, cast_shadow=False, affect_sdf=False, start_cull_cm=2200, end_cull_cm=2600)
            b.add_instance("Batch_1F_TrimAndConduit", "DF", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: fm}, collision=False, cast_shadow=False, affect_sdf=False, start_cull_cm=2200, end_cull_cm=2600)
        b.add_instance("Batch_1F_TrimAndConduit", "DF", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: sm}, collision=False, cast_shadow=False, affect_sdf=False, start_cull_cm=1750, end_cull_cm=2050)
        unbatched_count += 1  # Unique door plaque

    unbatched_count += len(data["signs"])  # 4 unique brush signs
    for rd in data["resident_doors"]:
        b.add_instance("Batch_1F_ArchStatic", "RD", "SM_Blender_Door_Iron_Leaf", (0, 0, 0), (0, 0, 0), (1, 1, 1), collision=True, cast_shadow=True, affect_sdf=True)
        b.add_instance("Batch_1F_TrimAndConduit", "RD", "SM_Blender_Door_Iron_Frame", (0, 0, 0), (0, 0, 0), (1, 1, 1), collision=False, cast_shadow=True, affect_sdf=False, start_cull_cm=1950, end_cull_cm=2200)
        unbatched_count += 1  # Unique resident plaque
        for _ in range(2):
            b.add_instance("Batch_1F_FolkCards", "FC", "Plane", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "Decal_CN_Couplet_Door101"}, collision=False, cast_shadow=False, affect_sdf=False, start_cull_cm=1550, end_cull_cm=1850)
        if rd["unit_code"] in ("103", "106"):
            b.add_instance("Batch_1F_FolkCards", "FC", "Plane", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "Decal_CN_Fu_UpsideDown"}, collision=False, cast_shadow=False, affect_sdf=False, start_cull_cm=1550, end_cull_cm=1850)
    b.add_instance("Batch_1F_FolkCards", "FC", "Plane", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "Decal_CN_Couplet_Door101"}, collision=False, cast_shadow=False, affect_sdf=False, start_cull_cm=1550, end_cull_cm=1850)
    for _ in range(4):
        b.add_instance("Batch_1F_FolkCards", "FC", "Plane", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "Decal_CN_Notice_1999"}, collision=False, cast_shadow=False, affect_sdf=False, start_cull_cm=1550, end_cull_cm=1850)

    for fn in data["built_furniture"]:
        st = fn.get("style", "table")
        mm = fn["mat"]
        if st == "wash_sink":
            for _ in range(7):
                b.add_instance("Batch_1F_Furniture", "FN", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "MI_Concrete_StructuralDamp"}, collision=True, cast_shadow=True, affect_sdf=False, start_cull_cm=1700, end_cull_cm=2000)
            b.add_instance("Batch_1F_Furniture", "FN", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "MI_Exterior_WindowDark"}, collision=False, cast_shadow=False, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1650)
            b.add_instance("Batch_1F_Furniture", "FN", "Cylinder", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "MI_Metal_GalvanizedPipe"}, collision=False, cast_shadow=False, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1650)
            for _ in range(2):
                b.add_instance("Batch_1F_Furniture", "FN", "Cylinder", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "MI_Brass_Hardware"}, collision=False, cast_shadow=False, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1650)
        elif st == "bed":
            for _ in range(5):
                b.add_instance("Batch_1F_Furniture", "FN", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: mm}, collision=True, cast_shadow=True, affect_sdf=False, start_cull_cm=1700, end_cull_cm=2000)
            for _ in range(3):
                b.add_instance("Batch_1F_Furniture", "FN", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "MI_Wood_PeelingPaint"}, collision=False, cast_shadow=True, affect_sdf=False, start_cull_cm=1550, end_cull_cm=1850)
        else:
            for _ in range(5):
                b.add_instance("Batch_1F_Furniture", "FN", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: mm}, collision=True, cast_shadow=True, affect_sdf=False, start_cull_cm=1700, end_cull_cm=2000)
            b.add_instance("Batch_1F_Furniture", "FN", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "MI_Wood_PeelingPaint"}, collision=True, cast_shadow=True, affect_sdf=False, start_cull_cm=1700, end_cull_cm=2000)
            if st == "workbench":
                b.add_instance("Batch_1F_Furniture", "FN", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "MI_Wood_PeelingPaint"}, collision=True, cast_shadow=True, affect_sdf=False, start_cull_cm=1700, end_cull_cm=2000)
            else:
                for _ in range(2):
                    b.add_instance("Batch_1F_Furniture", "FN", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "MI_Wood_PeelingPaint"}, collision=False, cast_shadow=False, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1650)
                if fn.get("room_key") == "A":
                    b.add_instance("Batch_1F_Furniture", "FN", "Cylinder", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "MI_Brass_Hardware"}, collision=False, cast_shadow=False, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1650)

    # Duty desk storytelling (8 parts)
    for sh, mt, cs in (
        ("Cylinder", "MI_Metal_RustedIron", True), ("Cylinder", "MI_Brass_Hardware", False), ("Cylinder", "MI_Brass_Hardware", False),
        ("Cone", "MI_Metal_GreenPaintedRust", True), ("Sphere", "MI_Emissive_Bulb_WarmPool", False),
        ("Cylinder", "MI_Ceramic_Porcelain", True), ("Cylinder", "MI_Metal_GreenPaintedRust", False), ("Cube", "MI_Ceramic_Porcelain", False),
    ):
        b.add_instance("Batch_1F_Furniture", "FN", sh, (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: mt}, collision=False, cast_shadow=cs, affect_sdf=False, start_cull_cm=1400, end_cull_cm=1650)

    # Meter conduits (4 * 9) + washroom pipes (3)
    for _ in data["meters"]:
        for _ in range(2):
            b.add_instance("Batch_1F_TrimAndConduit", "M", "Cylinder", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "MI_Metal_GalvanizedPipe"}, collision=False, cast_shadow=False, affect_sdf=False, start_cull_cm=1550, end_cull_cm=1850)
        for mt in ("MI_Metal_RustedIron", "MI_Metal_RustedIron", "MI_Metal_RustedIron", "MI_Metal_RustedIron", "MI_Terrazzo_BrassStrip", "MI_Metal_RustedIron", "MI_Emissive_Bulb_WarmPool"):
            b.add_instance("Batch_1F_TrimAndConduit", "M", "Cube", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: mt}, collision=False, cast_shadow=False, affect_sdf=False, start_cull_cm=1550, end_cull_cm=1850)
    for cs in (True, True, False):
        b.add_instance("Batch_1F_TrimAndConduit", "WP", "Cylinder", (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: "MI_Metal_GalvanizedPipe"}, collision=False, cast_shadow=cs, affect_sdf=False, start_cull_cm=1600, end_cull_cm=1900)

    # Clutter FBX props (42)
    small_clut = {"SM_Prop_ScatteredNotices", "SM_Prop_VintageThermos", "SM_Prop_EnamelWashbasin", "SM_Prop_BroomAndMop", "SM_Prop_IronMailbox_90s", "SM_Prop_RedEmbroideredShoes"}
    for p in data["clutter_placements"]:
        pid = p["prop_id"]
        col_flag = bool(p.get("collision", True))
        is_sm = pid in small_clut
        b.add_instance("Batch_1F_ClutterProps", "CL", pid, (0, 0, 0), (0, 0, 0), (1, 1, 1), collision=col_flag, cast_shadow=col_flag, affect_sdf=False, start_cull_cm=1400 if is_sm else 1650, end_cull_cm=1650 if is_sm else 1900, prefer_ism=(pid != "SM_Prop_ScatteredNotices"))

    # Exterior facades (3) + Rain curtains (9 unbatched) + Millennium purchased props (25 unbatched)
    for _ in range(3):
        b.add_instance("Batch_1F_Exterior", "EX", "SM_Exterior_Building_Facade", (0, 0, 0), (0, 0, 0), (1, 1, 1), collision=False, cast_shadow=False, affect_sdf=False, prefer_ism=True)
    unbatched_count += 9 + 25

    # Room luminaires (3 pendant * 11 + 3 fluoro * 7 = 54)
    for _ in range(3):
        for sh, mt, cs in (
            ("Cylinder", "MI_Metal_RustedIron", False), ("Cylinder", "MI_Metal_GalvanizedPipe", False), ("Cylinder", "MI_Ceramic_Porcelain", False),
            ("Cone", "MI_Metal_GreenPaintedRust", True), ("Cylinder", "MI_Metal_RustedIron", False), ("Sphere", "MI_Emissive_Bulb_WarmPool", False),
            ("Cube", "MI_Metal_RustedIron", False), ("Cube", "MI_Metal_RustedIron", False), ("Cube", "MI_Metal_RustedIron", False), ("Cube", "MI_Metal_RustedIron", False),
            ("Cylinder", "MI_Metal_RustedIron", False),
        ):
            b.add_instance("Batch_1F_Fixtures", "FX", sh, (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: mt}, collision=False, cast_shadow=cs, affect_sdf=False, start_cull_cm=1750, end_cull_cm=2050)
    for _ in range(3):
        for sh, mt, cs in (
            ("Cube", "MI_Metal_GalvanizedPipe", True), ("Cube", "MI_Ceramic_Porcelain", False), ("Cube", "MI_Ceramic_Porcelain", False),
            ("Cylinder", "MI_Emissive_Bulb_Flicker", False), ("Cylinder", "MI_Glass_Dirty", False),
            ("Cube", "MI_Metal_RustedIron", False), ("Cube", "MI_Metal_RustedIron", False),
        ):
            b.add_instance("Batch_1F_Fixtures", "FX", sh, (0, 0, 0), (0, 0, 0), (1, 1, 1), material_overrides={0: mt}, collision=False, cast_shadow=cs, affect_sdf=False, start_cull_cm=1750, end_cull_cm=2050)

    total_batched_instances = 0
    total_buckets = 0
    ism_buckets = 0
    hism_buckets = 0
    mixed_collision_buckets = 0
    colliding_instances = 0
    non_colliding_instances = 0
    sdf_disabled_instances = 0
    group_summary: Dict[str, Dict[str, int]] = {}
    for gname, ginfo in b.groups.items():
        g_inst = 0
        g_comp = len(ginfo["buckets"])
        for bkt in ginfo["buckets"].values():
            insts = bkt["instances"]
            cols = {bool(e["collision"]) for e in insts}
            if len(cols) > 1:
                mixed_collision_buckets += 1
            if bkt["collision"]:
                colliding_instances += len(insts)
            else:
                non_colliding_instances += len(insts)
            if not bkt["affect_sdf"]:
                sdf_disabled_instances += len(insts)
            if bkt["prefer_ism"]:
                ism_buckets += 1
            else:
                hism_buckets += 1
            g_inst += len(insts)
            total_batched_instances += len(insts)
            total_buckets += 1
        group_summary[gname] = {"components": g_comp, "instances": g_inst}

    legacy_total = total_batched_instances + unbatched_count
    batched_actor_total = len(b.groups) + unbatched_count
    return {
        "legacy_static_mesh_actors": legacy_total,
        "batched_static_actors": batched_actor_total,
        "actors_eliminated": legacy_total - batched_actor_total,
        "actor_reduction_pct": round(100.0 * (legacy_total - batched_actor_total) / max(1, legacy_total), 1),
        "batch_container_actors": len(b.groups),
        "total_ism_hism_components": total_buckets,
        "ism_components": ism_buckets,
        "hism_components": hism_buckets,
        "instances_batched": total_batched_instances,
        "unbatched_unique_actors": unbatched_count,
        "colliding_batched_instances": colliding_instances,
        "non_colliding_batched_instances": non_colliding_instances,
        "sdf_disabled_batched_instances": sdf_disabled_instances,
        "mixed_collision_buckets": mixed_collision_buckets,
        "groups": group_summary,
    }


def run_offline_self_test() -> Dict[str, Any]:
    """
    Pure-Python geometric & asset audit verifying:
      1) Coordinate conversion round-trip & handedness (zero mirroring).
      2) All 7 doorways are 100% unobstructed by any full-height wall segment.
      3) All 4 meters, 4 wardrobes, 1 key, 6 batteries, 1 story note, 4 resident door stand points,
         spawn, and 5 patrol loop vertices sit inside walkable slabs with min_dist_to_wall >= 0.
      4) All 5 patrol loop corridor segments are 100% wall-free straight lines.
      5) Every clutter prop & built furniture piece is grounded (Z >= 0), sits inside walkable slabs,
         and maintains >= 110cm clearance from all 7 doorways, 4 meter interact spots, and 4 wardrobe interact spots.
      6) All 16 RGBA PNG sign/plaque files exist, are non-empty, and match 1F_signs_manifest.json.
    """
    errors: List[str] = []
    data = load_original_1f_data()
    slabs = data["slabs"]
    full_walls = [w for w in data["walls"] if not w["is_lintel"]]
    lintels = [w for w in data["walls"] if w["is_lintel"]]

    # 1. Coordinate conversion sanity & handedness check
    sp = data["spawn"]
    if sp["location_cm"] != (-640.0, 0.0, 0.0) or sp["yaw_deg"] != 0.0:
        errors.append(f"Unexpected spawn conversion: {sp}")
    # Verify non-mirrored layout: 101 (-Y) is LEFT of spawn forward (+X), Tool Room (+Y) is RIGHT
    d101 = next(d for d in data["doors"] if d["id"] == "door-1f-101")
    dtool = next(d for d in data["doors"] if d["id"] == "door-1f-tool")
    if not (d101["center_cm"][1] < 0.0 and dtool["center_cm"][1] > 0.0):
        errors.append(f"Mirrored layout detected! 101={d101['center_cm']}, tool={dtool['center_cm']}")

    # 2. Verify all 7 doorways are 100% unobstructed by full-height walls & have matching lintels
    for dr in data["doors"]:
        cx, cy, _ = dr["center_cm"]
        d_surf = _dist_to_solid_wall_surface(cx, cy, full_walls)
        # Clear width is 124cm, so nearest jamb wall segment endpoint is at 62cm from center -> d_surf >= 52cm!
        if d_surf < 50.0:
            errors.append(f"Doorway '{dr['id']}' obstructed by solid wall! min_dist={d_surf}cm")
        has_lintel = any(
            abs(ln["center_xy_cm"][0] - cx) < 2.0
            and abs(ln["center_xy_cm"][1] - cy) < 2.0
            and ln["z_bottom_cm"] >= 237.0
            for ln in lintels
        )
        if not has_lintel:
            errors.append(f"Doorway '{dr['id']}' missing lintel above 238cm!")

    # 3. Verify all gameplay anchors lie inside walkable slabs and not embedded in solid walls
    anchor_checks: List[Tuple[str, Tuple[float, float, float], float]] = [
        ("spawn", sp["location_cm"], 100.0),
        ("story_note", data["story_note"]["location_cm"], 20.0),
    ]
    for k in data["keys"]:
        anchor_checks.append((f"key:{k['id']}", k["location_cm"], 20.0))
    for m in data["meters"]:
        anchor_checks.append((f"meter:{m['id']}", m["location_cm"], 0.0))
        anchor_checks.append((f"meter_interact:{m['id']}", m["interact_cm"], 40.0))
    for wb in data["wardrobes"]:
        anchor_checks.append((f"wardrobe:{wb['id']}", wb["location_cm"], 0.0))
        anchor_checks.append((f"wardrobe_interact:{wb['id']}", wb["interact_cm"], 40.0))
    for bat in data["batteries"]:
        anchor_checks.append((f"battery:{bat['id']}", bat["floor_cm"], 15.0))
    for rd in data["resident_doors"]:
        anchor_checks.append((f"res_door_stand:{rd['id']}", rd["stand_cm"], 80.0))
    for idx, wp in enumerate(data["patrol_loop_cm"]):
        anchor_checks.append((f"patrol_wp_{idx}", wp, 100.0))

    # Validate all 5 Tutorial Visual Landmark Anchors
    required_tutorial_keys = (
        "duty_door_beacon_cm",
        "key_table_cm",
        "foyer_meter_cm",
        "nearest_wardrobe_cm",
        "ghost_demo_spawn_cm",
    )
    tcues = data.get("tutorial_cues") or {}
    for tkey in required_tutorial_keys:
        if tkey not in tcues:
            errors.append(f"Missing tutorial_cues['{tkey}']!")
        else:
            anchor_checks.append((f"tutorial_cue:{tkey}", tcues[tkey], 20.0))

    min_anchor_wall_dist = 1e9
    for tag, loc, req_dist in anchor_checks:
        if _point_in_any_slab(loc[0], loc[1], slabs) is None:
            errors.append(f"Anchor '{tag}' at {loc} is OUTSIDE walkable 1F slabs!")
        d_w = _dist_to_solid_wall_surface(loc[0], loc[1], full_walls)
        min_anchor_wall_dist = min(min_anchor_wall_dist, d_w)
        if d_w < req_dist:
            errors.append(f"Anchor '{tag}' at {loc} too close to wall: {d_w}cm < {req_dist}cm")

    # 4. Verify all 5 patrol loop segments never cross any solid wall
    pts = data["patrol_loop_cm"]
    for i in range(len(pts)):
        a, b = pts[i], pts[(i + 1) % len(pts)]
        steps = max(4, int(math.hypot(b[0] - a[0], b[1] - a[1]) / 40.0))
        for s in range(steps + 1):
            t = s / steps
            px = a[0] + (b[0] - a[0]) * t
            py = a[1] + (b[1] - a[1]) * t
            if _point_in_any_slab(px, py, slabs) is None:
                errors.append(f"Patrol loop edge {i} leaves walkable slab at ({px:.1f},{py:.1f})")
                break
            if _dist_to_solid_wall_surface(px, py, full_walls) < 60.0:
                errors.append(f"Patrol loop edge {i} clips wall at ({px:.1f},{py:.1f})")
                break

    # 5. Verify clutter props & built furniture groundedness + >= 110cm clearance from key interactive points
    clearance_targets: List[Tuple[str, float, float]] = []
    for dr in data["doors"]:
        clearance_targets.append((f"door:{dr['id']}", dr["center_cm"][0], dr["center_cm"][1]))
    for m in data["meters"]:
        clearance_targets.append((f"meter:{m['id']}", m["interact_cm"][0], m["interact_cm"][1]))
    for wb in data["wardrobes"]:
        clearance_targets.append((f"wardrobe:{wb['id']}", wb["interact_cm"][0], wb["interact_cm"][1]))

    min_prop_clearance = 1e9
    for p in data["clutter_placements"]:
        x, y, z = p["loc_cm"]
        if z < 0.0:
            errors.append(f"Prop '{p['id']}' sinks below floor Z={z}")
        if _point_in_any_slab(x, y, slabs) is None:
            errors.append(f"Prop '{p['id']}' at ({x},{y}) is outside walkable slabs!")
        if not p.get("wall_mounted") and not p.get("on_table"):
            for tname, tx, ty in clearance_targets:
                dist = math.hypot(x - tx, y - ty)
                min_prop_clearance = min(min_prop_clearance, dist)
                if dist < MIN_CLEARANCE_CM:
                    errors.append(
                        f"Prop '{p['id']}' at ({x},{y}) violates >=110cm clearance from {tname} ({tx},{ty}): {dist:.1f}cm"
                    )

    for fn in data["built_furniture"]:
        cx, cy, cz = fn["center_cm"]
        sx, sy, sz = fn["size_cm"]
        if abs((cz - sz * 0.5) - 0.0) > 0.5:
            errors.append(f"Furniture '{fn['id']}' not grounded at Z=0 (bottom={cz - sz * 0.5})")
        if _point_in_any_slab(cx, cy, slabs) is None:
            errors.append(f"Furniture '{fn['id']}' center outside walkable slabs!")
        for tname, tx, ty in clearance_targets:
            # Edge-to-point distance from furniture footprint AABB
            dx = max(0.0, abs(tx - cx) - sx * 0.5)
            dy = max(0.0, abs(ty - cy) - sy * 0.5)
            edge_dist = math.hypot(dx, dy)
            if edge_dist < MIN_CLEARANCE_CM:
                errors.append(
                    f"Furniture '{fn['id']}' violates >=110cm clearance from {tname}: edge_dist={edge_dist:.1f}cm"
                )

    # 6. Verify all 17 PNG signs exist, are non-empty, and valid RGBA + verify door plaque & wall-sign mounting
    for dr in data["doors"]:
        pl_loc, pl_dims = _compute_1f_door_plaque_placement(dr)
        if not (208.0 <= pl_loc[2] <= 226.0):
            errors.append(f"Door plaque '{dr['id']}' Z={pl_loc[2]} outside target 208..226cm band!")
        nx, ny, _ = dr["front_normal"]
        wx = pl_loc[0] - nx * (WALL_THICKNESS_CM * 0.5 + 0.8)
        wy = pl_loc[1] - ny * (WALL_THICKNESS_CM * 0.5 + 0.8)
        if _dist_to_solid_wall_surface(wx, wy, full_walls) > 1.0:
            errors.append(f"Door plaque '{dr['id']}' wall backing ({wx},{wy}) not on solid wall!")
        if _point_in_any_slab(pl_loc[0] + nx * 24.0, pl_loc[1] + ny * 24.0, slabs) is None:
            errors.append(f"Door plaque '{dr['id']}' corridor face not in walkable slab!")

    for sg in data["signs"]:
        nx, ny, _ = sg["front_normal"]
        sx, sy, _sz = sg["location_cm"]
        if _point_in_any_slab(sx + nx * 36.0, sy + ny * 36.0, slabs) is None:
            errors.append(f"Corridor sign '{sg['id']}' corridor face not in walkable slab!")

    png_checked = 0
    if not SIGNS_MANIFEST_PATH.is_file():
        errors.append(f"Missing signs manifest: {SIGNS_MANIFEST_PATH}")
    else:
        from PIL import Image  # type: ignore

        sman = json.loads(SIGNS_MANIFEST_PATH.read_text(encoding="utf-8"))
        for aid, entry in sman.get("signs", {}).items():
            p = (UE5_DEMO_DIR / entry["png_rel"]).resolve()
            if not p.is_file() or p.stat().st_size < 1024:
                errors.append(f"Missing or tiny sign PNG [{aid}]: {p}")
                continue
            with Image.open(p) as im:
                if im.mode != "RGBA":
                    errors.append(f"Sign PNG [{aid}] is {im.mode}, expected RGBA")
                if im.size != (entry["width_px"], entry["height_px"]):
                    errors.append(f"Sign PNG [{aid}] size {im.size} != manifest {(entry['width_px'], entry['height_px'])}")
            png_checked += 1

    batch_plan = simulate_1f_static_batch_plan(data)
    if batch_plan["mixed_collision_buckets"] != 0:
        errors.append(f"Batch collision bucket contamination: {batch_plan['mixed_collision_buckets']}")
    if batch_plan["instances_batched"] < 900:
        errors.append(f"Expected >=900 batched static instances, got {batch_plan['instances_batched']}")

    return {
        "ok": len(errors) == 0,
        "errors": errors,
        "counts": {
            "slabs": len(slabs),
            "walls_total": len(data["walls"]),
            "walls_full": len(full_walls),
            "walls_lintel": len(lintels),
            "doors": len(data["doors"]),
            "keys": len(data["keys"]),
            "meters": len(data["meters"]),
            "wardrobes": len(data["wardrobes"]),
            "batteries": len(data["batteries"]),
            "resident_doors": len(data["resident_doors"]),
            "signs": len(data["signs"]),
            "ghost_anchors": len(data["ghost_anchors"]),
            "patrol_loop_waypoints": len(data["patrol_loop_cm"]),
            "clutter_props": len(data["clutter_placements"]),
            "built_furniture": len(data["built_furniture"]),
            "sign_pngs_verified": png_checked,
        },
        "metrics": {
            "min_anchor_wall_dist_cm": round(min_anchor_wall_dist, 2),
            "min_prop_clearance_cm": round(min_prop_clearance, 2),
        },
        "batch_optimization": batch_plan,
        "tutorial_cues": data.get("tutorial_cues", {}),
    }


def _cli(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Xingfuli 404 UE5 1F Original Level Builder & Offline Validator")
    parser.add_argument("--generate-signs", action="store_true", help="Generate 16 RGBA 1F brush signs & door plaques")
    parser.add_argument("--force", action="store_true", help="Force regenerate sign PNGs even if already present")
    parser.add_argument("--self-test", action="store_true", help="Run offline geometry, clearance & PNG self-test")
    args = parser.parse_args(argv)

    if args.generate_signs:
        res = generate_1f_sign_pngs(force=args.force)
        print(
            f"[1F_Signs] Generated={res['generated']} / Total={res['manifest']['asset_count']} "
            f"-> {res['manifest_path']}"
        )

    if args.self_test or not args.generate_signs:
        report = run_offline_self_test()
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0 if report["ok"] else 1
    return 0


if __name__ == "__main__":
    raise SystemExit(_cli())

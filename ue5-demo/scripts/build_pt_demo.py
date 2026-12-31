#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Xingfuli 404 (1999) - UE5 Lumen + Nanite P.T.-Style 1F Corridor Auto-Assembler.

Runs inside Unreal Engine 5.3 – 5.9+ Python Editor Script Plugin:
  1. Reads RawAssets/asset_manifest.json and RawAssets/Meshes/mesh_manifest.json.
  2. Imports all 2K/4K PBR textures (DirectX / OpenGL normal channel handling,
     sRGB=False & TC_MASKS for Roughness/AO/Metallic/Displacement), 8 RGBA Decals,
     2K night sky HDRIs, 10 Nanite-ready FBX corridor modules (supports both UE 5.5–5.9+
     Interchange Generic Assets Pipeline and legacy FbxImportUI fallback), and 15x 48kHz WAVs.
  3. Procedurally constructs 4 master materials via MaterialEditingLibrary:
     - M_Arch_Master (Albedo+TintLerp, Normal, Roughness, AO, Metallic, World-Space Puddles)
     - M_Glass_Dirty (Surface-lit Translucent rain-streaked dirty glass)
     - M_Emissive_Bulb (Warm bulb / exterior lit window emissive)
     - M_Decal_Leak (Deferred Decal with BaseColor, Normal, Roughness, Opacity)
     plus all 22 architectural MaterialInstanceConstants & 8 Decal instances,
     and binds every slot of all 10 FBX StaticMeshes with Nanite enabled.
  4. Assembles /Game/Maps/L_1F_PTDemo (40-instance seamless L-shaped 1999 corridor
     + exterior opposite red-brick block), P.T.-inspired restrained volumetric lighting,
     14 damp leak decals, ACES Filmic horror PostProcessVolume, 4 ambient WAV sources,
     4 CineCameraActors, PlayerStart, and playable first-person BP_PTPlayerPawn
     (camera + attached warm vintage flashlight) with GM_PTDemo.
  5. Supports --capture / PT_DEMO_MODE=capture to tick Lumen convergence and capture
     4x 1280x720 HighResShot PNGs automatically before quitting cleanly.

Also supports standalone offline validation with system Python:
  python Scripts/build_pt_demo.py --validate-manifests
"""

from __future__ import annotations

import argparse
import hashlib
import importlib
import inspect
import json
import math
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

_THIS_DIR = str(Path(__file__).resolve().parent)
if _THIS_DIR not in sys.path:
    sys.path.insert(0, _THIS_DIR)
import build_game_framework  # type: ignore
import build_1f_original_level  # type: ignore
import build_6f_prologue_level  # type: ignore
import build_1f_mechanics  # type: ignore
import build_tape_desk  # type: ignore
import build_transition  # type: ignore
import corridor_flicker_director  # type: ignore
import hm_player_rig  # type: ignore
import blender_1f_props  # type: ignore
import audio_mix_director  # type: ignore
for _mod in (
    build_game_framework,
    build_1f_original_level,
    build_6f_prologue_level,
    build_1f_mechanics,
    build_tape_desk,
    build_transition,
    corridor_flicker_director,
    hm_player_rig,
    blender_1f_props,
    audio_mix_director,
):
    try:
        importlib.reload(_mod)
    except Exception:
        pass


class _LiveGlobalsProxy:
    def __init__(self, ns: Dict[str, Any]) -> None:
        self._ns = ns

    def __getattr__(self, name: str) -> Any:
        try:
            return self._ns[name]
        except KeyError as exc:
            raise AttributeError(f"build_pt_demo globals has no attribute '{name}'") from exc


def _fw_ctx() -> Any:
    return _LiveGlobalsProxy(globals())

try:
    import unreal  # type: ignore

    IN_UNREAL = True
except ImportError:
    unreal = None  # type: ignore
    IN_UNREAL = False


# ---------------------------------------------------------------------------
# Constants & Paths
# ---------------------------------------------------------------------------
SCRIPT_PATH = Path(__file__).resolve()
PROJECT_DIR = Path(os.environ.get("PT_DEMO_PROJECT_DIR", str(SCRIPT_PATH.parent.parent))).resolve()
RAW_ASSETS_DIR = PROJECT_DIR / "RawAssets"
ASSET_MANIFEST_PATH = RAW_ASSETS_DIR / "asset_manifest.json"
MESH_MANIFEST_PATH = RAW_ASSETS_DIR / "Meshes" / "mesh_manifest.json"
CLUTTER_MANIFEST_PATH = RAW_ASSETS_DIR / "Props" / "clutter_manifest.json"
CHARACTERS_MANIFEST_PATH = RAW_ASSETS_DIR / "Characters" / "characters_manifest.json"
HUD_SRC_DIR = PROJECT_DIR / "Saved" / "HUD_Src"
FX_SRC_DIR = PROJECT_DIR / "Saved" / "FX_Src"
AUDIO_R4_CACHE_DIR = PROJECT_DIR / "Saved" / "Audio_Round4"
BUILD_CACHE_PATH = PROJECT_DIR / "Saved" / "build_cache.json"
COLAB_DROPS_DIR = RAW_ASSETS_DIR / "ColabDrops"
COLAB_DROPS_CONTENT_ROOT = "/Game/ColabDrops"
DEFAULT_SHOTS_DIR = Path(
    os.environ.get("PT_DEMO_SHOTS_DIR", str(PROJECT_DIR / "Saved" / "PTDemoShots"))
).resolve()

CONTENT_ROOT = "/Game"
MAP_PATH = "/Game/Maps/L_1F_PTDemo"
MAP_6F_PATH = "/Game/Maps/L_6F_Prologue"
MAT_MASTER_DIR = "/Game/Materials/Master"
MAT_INST_DIR = "/Game/Materials/Instances"
MAT_DECAL_DIR = "/Game/Materials/Decals"
MAT_PROP_DIR = "/Game/Materials/Props"
MAT_CHAR_DIR = "/Game/Materials/Characters"
MAT_DECAL_CN_DIR = "/Game/Materials/Decals_CN"
MESH_DEST_DIR = "/Game/Meshes"
PROP_MESH_DEST_DIR = "/Game/Meshes/Props"
PROP_TEX_DEST_DIR = "/Game/Textures/Props"
CHAR_MESH_DEST_DIR = "/Game/Meshes/Characters"
CHAR_ANIM_DEST_DIR = "/Game/Meshes/Characters/Anims"
CHAR_TEX_DEST_DIR = "/Game/Textures/Characters"
HUD_TEX_DEST_DIR = "/Game/Textures/HUD"
FX_TEX_DEST_DIR = "/Game/Textures/FX"
DECAL_CN_TEX_DEST_DIR = "/Game/Textures/Decals_CN"
HDRI_DEST_DIR = "/Game/HDRI"
AUDIO_DEST_DIR = "/Game/Audio"
BP_DEST_DIR = "/Game/Blueprints"
INTERCHANGE_DEST_DIR = "/Game/Interchange"

# Localized world-space wet rain puddle mask (enabled on MI_Floor_TerrazzoWorn ONLY)
# slot_name: (PuddleStrength, PuddleScale, PuddleBias, PuddleContrast, WetRoughness, WetAlbedoDarken, WetNormalFlatten)
PUDDLE_PRESETS: Dict[str, Tuple[float, float, float, float, float, float, float]] = {
    "MI_Floor_TerrazzoWorn": (1.0, 0.0024, -0.49, 14.0, 0.015, 0.44, 0.96),
}

# Subtle Fresnel grazing rim sheen (specular boost + whisper cool-teal damp glint without lifting blacks)
# slot_name: (RimIntensity, (r, g, b))
FRESNEL_RIM_PRESETS: Dict[str, Tuple[float, Tuple[float, float, float]]] = {
    "MI_Metal_RustedIron": (0.38, (0.018, 0.038, 0.050)),
    "MI_Metal_GreenPaintedRust": (0.34, (0.015, 0.036, 0.044)),
    "MI_Metal_GalvanizedPipe": (0.40, (0.020, 0.042, 0.054)),
    "MI_Brass_Hardware": (0.34, (0.024, 0.036, 0.040)),
    "MI_Terrazzo_BrassStrip": (0.28, (0.022, 0.034, 0.038)),
    "MI_Wall_WainscotDamp": (0.24, (0.014, 0.032, 0.038)),
    "MI_Wood_AgedDoor": (0.20, (0.014, 0.026, 0.034)),
    "MI_Wood_PeelingPaint": (0.18, (0.014, 0.026, 0.034)),
    "MI_Floor_TerrazzoWorn": (0.18, (0.014, 0.028, 0.040)),
    "MI_Floor_ConcreteWorn": (0.12, (0.012, 0.024, 0.034)),
    "MI_Concrete_StructuralDamp": (0.04, (0.008, 0.014, 0.020)),
    "MI_Ceramic_Porcelain": (0.22, (0.018, 0.034, 0.042)),
    "MI_Wall_PlasterUpper": (0.03, (0.010, 0.020, 0.028)),
    "MI_Wall_PlasterDamaged": (0.04, (0.010, 0.020, 0.028)),
    "MI_Brick_WeatheredRed": (0.05, (0.010, 0.020, 0.028)),
}

# Per-bay asymmetric broken corridor ceiling bulb material assignments
CEILING_BULB_OVERRIDES: Dict[str, str] = {
    "Ceil_Main_1": "MI_Emissive_Bulb_Dead",      # Bay 1 foreground: extinguished dead lamp (deep tension)
    "Ceil_Main_2": "MI_Emissive_Bulb_Dead",      # Bay 2: dark shadow cut by hero flashlight beam
    "Ceil_Main_3": "MI_Emissive_Bulb_WarmPool",  # Bay 3: sickly warm sodium-tungsten pool over puddles/bucket
    "Ceil_Main_4": "MI_Emissive_Bulb_Flicker",   # Bay 4: dying cold-flickering lamp (synced w/ BP_FlickerLamp)
    "Ceil_Main_5": "MI_Emissive_Bulb_Dead",      # Bay 5: dead lamp so cold cyan moonlight owns window end
    "Ceil_Wing_1": "MI_Emissive_Bulb_WarmPool",  # L-Wing: eerie dim warm bulb pulling eye around corner
    "Ceil_Wing_2": "MI_Emissive_Bulb_Dead",
}

# Meshes that need accurate complex-as-simple collision (open doorways/windows/floors)
COMPLEX_COLLISION_MESHES = {
    "SM_Wall_Bay_Main",
    "SM_Wall_Bay_Doorway",
    "SM_Wall_Bay_Window",
    "SM_Wall_Bay_Alcove_Meter",
    "SM_Floor_Bay_Terrazzo",
    "SM_Ceiling_Bay_Beam",
    "SM_Door_UnitGate_Sealed",
    "SM_Corridor_Corner_Pillar",
}

# Hero meshes with true translucent glass panels (MI_Glass_Dirty):
# Keep natively non-Nanite (100% undecimated source triangles — preserves all 36 steel chain links,
# padlock shackle, ceiling lamp wire cages, crisp meter dials & tight window sash seams, with 0 warnings).
NON_NANITE_GLASS_MESHES = {
    "SM_Door_UnitGate_Sealed",
    "SM_Wall_Bay_Window",
    "SM_Wall_Bay_Alcove_Meter",
    "SM_Ceiling_Bay_Beam",
}

# Repeated doorway/door meshes whose minor glass slot (transom/peephole) maps to opaque dark reflective glass
# (MI_Exterior_WindowDark) so all 11+ instances stay 100% pure hardware Nanite with 0 translucent warnings.
OPAQUE_GLASS_REMAP_MESHES = {
    "SM_Wall_Bay_Doorway",
    "SM_Door_1999_Security",
}

# 4 curated 1280x720 cinematic cameras (location_cm, target_cm, focal_length_mm, aperture, focus_distance_cm)
# Note: CineCamera default 23.76mm filmback -> focal_length 17.5mm ~= 68.4 deg H-FOV (matching 70 deg PIE player camera
# so the MPFB2 right hand + flashlight + subtle left clipboard frame identically in Shot 1 and PIE!)
CAPTURE_CAMERAS: List[Dict[str, Any]] = [
    {
        "name": "Cam_01_1F_OriginalCorridor",
        "filename": "01_ue5_lumen_long_corridor.png",
        "location": (-95.0, 465.0, 148.0),
        "target": (28.0, -1420.0, 118.0),
        "focal_length_mm": 17.4,
        "aperture": 16.0,
        "focus_distance_cm": 680.0,
        "disable_dof": True,
    },
    {
        "name": "Cam_02_MeterAndDoor101",
        "filename": "02_ue5_lumen_meter_door101.png",
        "location": (-430.0, -70.0, 148.0),
        "target": (-225.0, 195.0, 142.0),
        "focal_length_mm": 21.0,
        "aperture": 11.0,
        "focus_distance_cm": 260.0,
        "disable_dof": True,
    },
    {
        "name": "Cam_03_1F_DutyOffice",
        "filename": "03_ue5_1f_101_millennium_room.png",
        "location": (355.0, -565.0, 146.0),
        "target": (215.0, -960.0, 88.0),
        "focal_length_mm": 22.0,
        "aperture": 5.6,
        "focus_distance_cm": 420.0,
        "disable_dof": True,
    },
    {
        "name": "Cam_04_SealedUnitGate",
        "filename": "04_ue5_lumen_sealed_unit_gate.png",
        "location": (358.0, 18.0, 138.0),
        "target": (0.0, 0.0, 116.0),
        "focal_length_mm": 22.0,
        "aperture": 5.6,
        "focus_distance_cm": 360.0,
    },
    {
        "name": "Cam_05_GameplayHorror",
        "filename": "05_ue5_round4_gameplay_horror.png",
        "location": (248.0, -20.0, 146.0),
        "target": (1540.0, 6.0, 114.0),
        "focal_length_mm": 17.4,
        "aperture": 16.0,
        "focus_distance_cm": 680.0,
        "disable_dof": True,
    },
    {
        # 3D darkroom Tape Desk (own map /Game/Maps/L_TapeDesk; camera is spawned on demand)
        "name": "Cam_06_TapeDesk",
        "filename": "06_ue5_tape_desk.png",
        **build_tape_desk.TAPE_DESK_CAMERA_SPEC,
        "map": "/Game/Maps/L_TapeDesk",
        "spawn_camera": True,
    },
    {
        "name": "Cam_MainMenu_Hero",
        "filename": "07_ue5_main_menu_millennium.png",
        "location": (240.0, -34.0, 148.0),
        "target": (1445.0, 46.0, 128.0),
        "focal_length_mm": 28.0,
        "aperture": 5.6,
        "focus_distance_cm": 650.0,
        "disable_dof": True,
        "map": "/Game/Maps/L_MainMenu",
    },
    {
        "name": "Cam_08_6F_PrologueCorridor",
        "filename": "08_ue5_6f_prologue_corridor.png",
        "location": (565.0, -560.0, 148.0),
        "target": (765.0, 110.0, 125.0),
        "focal_length_mm": 17.8,
        "aperture": 16.0,
        "focus_distance_cm": 640.0,
        "disable_dof": True,
        "map": "/Game/Maps/L_6F_Prologue",
    },
]


# ---------------------------------------------------------------------------
# Logging & Safe Compatibility Helpers
# ---------------------------------------------------------------------------
def log_info(msg: str) -> None:
    text = f"[PTDemo] {msg}"
    if IN_UNREAL:
        unreal.log(text)
    else:
        print(text)


def log_warn(msg: str) -> None:
    text = f"[PTDemo][WARN] {msg}"
    if IN_UNREAL:
        unreal.log_warning(text)
    else:
        print(text, file=sys.stderr)


def log_err(msg: str) -> None:
    text = f"[PTDemo][ERROR] {msg}"
    if IN_UNREAL:
        unreal.log_error(text)
    else:
        print(text, file=sys.stderr)


def safe_set_prop(obj: Any, prop_name: str, value: Any) -> bool:
    """Safely set an Unreal editor property with UE 5.3-5.9+ version guard."""
    if obj is None:
        return False
    try:
        obj.set_editor_property(prop_name, value)
        return True
    except Exception:
        try:
            if hasattr(obj, prop_name):
                setattr(obj, prop_name, value)
                return True
        except Exception:
            pass
    return False


def safe_get_prop(obj: Any, prop_name: str, default: Any = None) -> Any:
    if obj is None:
        return default
    try:
        return obj.get_editor_property(prop_name)
    except Exception:
        return getattr(obj, prop_name, default)


def get_subsystem(cls_name: str) -> Any:
    """Resolve an Editor or Engine subsystem (e.g., SubobjectDataSubsystem is an EngineSubsystem)."""
    cls = getattr(unreal, cls_name, None)
    if cls is None:
        return None
    for getter_name in ("get_editor_subsystem", "get_engine_subsystem"):
        getter = getattr(unreal, getter_name, None)
        if getter is not None:
            try:
                inst = getter(cls)
                if inst is not None:
                    return inst
            except Exception:
                pass
    return None


def get_asset_api() -> Any:
    """Prefer modern EditorAssetSubsystem (UE 5.0-5.9+), falling back to EditorAssetLibrary."""
    sub = get_subsystem("EditorAssetSubsystem")
    if sub is not None:
        return sub
    return getattr(unreal, "EditorAssetLibrary", None)


def asset_exists(asset_path: str) -> bool:
    api = get_asset_api()
    if api is not None and hasattr(api, "does_asset_exist"):
        return bool(api.does_asset_exist(asset_path))
    return False


def asset_load(asset_path: str) -> Optional[Any]:
    api = get_asset_api()
    if api is not None and hasattr(api, "load_asset"):
        try:
            obj = api.load_asset(asset_path)
            if obj is not None:
                return obj
        except Exception:
            pass
    if "." in asset_path:
        base_path = asset_path.split(".", 1)[0]
        if api is not None and hasattr(api, "load_asset"):
            try:
                return api.load_asset(base_path)
            except Exception:
                pass
    if hasattr(unreal, "load_asset"):
        try:
            return unreal.load_asset(asset_path)
        except Exception:
            pass
    return None


def asset_delete(asset_path: str) -> bool:
    api = get_asset_api()
    if api is not None and hasattr(api, "delete_asset"):
        return bool(api.delete_asset(asset_path))
    return False


def asset_save_loaded(asset: Any, only_if_is_dirty: bool = False) -> bool:
    if asset is None:
        return False
    api = get_asset_api()
    if api is not None and hasattr(api, "save_loaded_asset"):
        try:
            return bool(api.save_loaded_asset(asset, only_if_is_dirty))
        except Exception:
            pass
    eal = getattr(unreal, "EditorAssetLibrary", None)
    if eal is not None and hasattr(eal, "save_loaded_asset"):
        try:
            return bool(eal.save_loaded_asset(asset, only_if_is_dirty))
        except Exception:
            pass
    return False


def asset_save_directory(
    dir_path: str, only_if_is_dirty: bool = False, recursive: bool = True
) -> bool:
    api = get_asset_api()
    if api is not None and hasattr(api, "save_directory"):
        try:
            return bool(api.save_directory(dir_path, only_if_is_dirty, recursive))
        except Exception:
            pass
    eal = getattr(unreal, "EditorAssetLibrary", None)
    if eal is not None and hasattr(eal, "save_directory"):
        try:
            return bool(eal.save_directory(dir_path, only_if_is_dirty, recursive))
        except Exception:
            pass
    return False


def asset_list(dir_path: str, recursive: bool = True) -> List[str]:
    api = get_asset_api()
    if api is not None and hasattr(api, "list_assets"):
        try:
            return list(api.list_assets(dir_path, recursive, False) or [])
        except Exception:
            pass
    eal = getattr(unreal, "EditorAssetLibrary", None)
    if eal is not None and hasattr(eal, "list_assets"):
        try:
            return list(eal.list_assets(dir_path, recursive, False) or [])
        except Exception:
            pass
    return []


def is_interchange_fbx_enabled() -> bool:
    """Detect whether UE 5.5-5.9+ Interchange FBX importer is currently active."""
    if not hasattr(unreal, "InterchangeManager"):
        return False
    sys_lib = getattr(unreal, "SystemLibrary", None)
    if sys_lib is not None and hasattr(sys_lib, "get_console_variable_bool_value"):
        try:
            return bool(
                sys_lib.get_console_variable_bool_value("Interchange.FeatureFlags.Import.FBX")
            )
        except Exception:
            pass
    return False


def make_rgb_color(r: int, g: int, b: int, a: int = 255) -> Any:
    """Create an unreal.Color from explicit R,G,B,A (avoids UE FColor positional BGRA trap!)."""
    col = unreal.Color()
    col.r = int(r)
    col.g = int(g)
    col.b = int(b)
    col.a = int(a)
    return col


def compute_look_at_rotator(
    loc: Tuple[float, float, float], target: Tuple[float, float, float]
) -> Any:
    dx = target[0] - loc[0]
    dy = target[1] - loc[1]
    dz = target[2] - loc[2]
    horiz = math.hypot(dx, dy)
    yaw = math.degrees(math.atan2(dy, dx))
    pitch = math.degrees(math.atan2(dz, max(horiz, 1e-4)))
    if IN_UNREAL:
        return unreal.Rotator(roll=0.0, pitch=pitch, yaw=yaw)
    return (0.0, pitch, yaw)


def resolve_raw_path(rel_path: str, base_is_project: bool = False) -> Path:
    norm = rel_path.replace("\\", "/")
    if base_is_project or norm.startswith("RawAssets/"):
        return (PROJECT_DIR / norm).resolve()
    return (RAW_ASSETS_DIR / norm).resolve()


# ---------------------------------------------------------------------------
# Manifest Loading & Offline Validation
# ---------------------------------------------------------------------------
def load_manifests() -> Tuple[Dict[str, Any], Dict[str, Any]]:
    if not ASSET_MANIFEST_PATH.is_file():
        raise FileNotFoundError(f"Missing asset manifest: {ASSET_MANIFEST_PATH}")
    if not MESH_MANIFEST_PATH.is_file():
        raise FileNotFoundError(f"Missing mesh manifest: {MESH_MANIFEST_PATH}")
    with ASSET_MANIFEST_PATH.open("r", encoding="utf-8") as f:
        asset_manifest = json.load(f)
    with MESH_MANIFEST_PATH.open("r", encoding="utf-8") as f:
        mesh_manifest = json.load(f)
    return asset_manifest, mesh_manifest


def load_clutter_manifest() -> Optional[Dict[str, Any]]:
    if not CLUTTER_MANIFEST_PATH.is_file():
        log_warn(f"Optional clutter manifest not found: {CLUTTER_MANIFEST_PATH}")
        return None
    with CLUTTER_MANIFEST_PATH.open("r", encoding="utf-8") as f:
        return json.load(f)


def load_characters_manifest() -> Optional[Dict[str, Any]]:
    if not CHARACTERS_MANIFEST_PATH.is_file():
        log_warn(f"Optional characters manifest not found: {CHARACTERS_MANIFEST_PATH}")
        return None
    with CHARACTERS_MANIFEST_PATH.open("r", encoding="utf-8") as f:
        return json.load(f)


def validate_manifests_offline() -> Tuple[bool, Dict[str, int], List[str]]:
    """Verify every path referenced in asset, mesh, clutter, and character manifests exists on disk."""
    errors: List[str] = []
    counts: Dict[str, int] = {
        "pbr_materials": 0,
        "pbr_textures": 0,
        "decals": 0,
        "decal_textures": 0,
        "hdris": 0,
        "audio_wavs": 0,
        "fbx_meshes": 0,
        "material_catalog_entries": 0,
        "layout_instances": 0,
        "prop_meshes": 0,
        "prop_materials": 0,
        "prop_textures": 0,
        "prop_instances": 0,
        "cn_decals": 0,
        "cn_decal_placements": 0,
        "character_meshes": 0,
        "character_materials": 0,
        "character_textures": 0,
    }
    asset_manifest, mesh_manifest = load_manifests()

    materials = asset_manifest.get("materials", {})
    counts["pbr_materials"] = len(materials)
    for mat_id, mat in materials.items():
        for map_key, rel in mat.get("maps", {}).items():
            p = resolve_raw_path(rel)
            if not p.is_file() or p.stat().st_size <= 0:
                errors.append(f"Missing/empty PBR texture [{mat_id}.{map_key}]: {p}")
            else:
                counts["pbr_textures"] += 1

    decals = asset_manifest.get("decals", {})
    counts["decals"] = len(decals)
    for dec_id, dec in decals.items():
        for map_key, rel in dec.get("maps", {}).items():
            p = resolve_raw_path(rel)
            if not p.is_file() or p.stat().st_size <= 0:
                errors.append(f"Missing/empty decal texture [{dec_id}.{map_key}]: {p}")
            else:
                counts["decal_textures"] += 1

    hdris = asset_manifest.get("hdris", {})
    counts["hdris"] = len(hdris)
    for hdri_id, hdri in hdris.items():
        p = resolve_raw_path(hdri["file"])
        if not p.is_file() or p.stat().st_size <= 0:
            errors.append(f"Missing/empty HDRI [{hdri_id}]: {p}")

    audios = asset_manifest.get("audio", {})
    counts["audio_wavs"] = len(audios)
    for aud_id, aud in audios.items():
        p = resolve_raw_path(aud["file"])
        if not p.is_file() or p.stat().st_size <= 0:
            errors.append(f"Missing/empty WAV [{aud_id}]: {p}")

    meshes = mesh_manifest.get("meshes", {})
    counts["fbx_meshes"] = len(meshes)
    for mesh_id, m in meshes.items():
        p = resolve_raw_path(m["fbx_file"], base_is_project=True)
        if not p.is_file() or p.stat().st_size <= 0:
            errors.append(f"Missing/empty FBX [{mesh_id}]: {p}")

    catalog = mesh_manifest.get("material_catalog", {})
    counts["material_catalog_entries"] = len(catalog)
    special_pbr_ids = {"glass_dirty", "emissive_bulb", "emissive_window"}
    for slot_name, entry in catalog.items():
        pbr_id = entry.get("pbr_asset_id", "")
        if pbr_id not in materials and pbr_id not in special_pbr_ids:
            errors.append(f"Material catalog slot [{slot_name}] references unknown pbr_asset_id '{pbr_id}'")

    layout = mesh_manifest.get("corridor_layout_ue5_cm", [])
    counts["layout_instances"] = len(layout)
    for inst in layout:
        mesh_id = inst.get("mesh", "")
        if mesh_id not in meshes:
            errors.append(f"Layout instance [{inst.get('id')}] references unknown mesh '{mesh_id}'")

    clutter = load_clutter_manifest()
    if clutter is not None:
        prop_mats = clutter.get("prop_materials", {})
        counts["prop_materials"] = len(prop_mats)
        for pm_id, pm in prop_mats.items():
            for map_key, rel in pm.get("maps", {}).items():
                p = resolve_raw_path(rel, base_is_project=True)
                if not p.is_file() or p.stat().st_size <= 0:
                    errors.append(f"Missing/empty prop texture [{pm_id}.{map_key}]: {p}")
                else:
                    counts["prop_textures"] += 1

        props = clutter.get("props", {})
        counts["prop_meshes"] = len(props)
        for prop_id, pr in props.items():
            p = resolve_raw_path(pr["fbx_file"], base_is_project=True)
            if not p.is_file() or p.stat().st_size <= 0:
                errors.append(f"Missing/empty prop FBX [{prop_id}]: {p}")

        prop_insts = clutter.get("prop_instances", [])
        counts["prop_instances"] = len(prop_insts)
        for inst in prop_insts:
            if inst.get("prop_id") not in props:
                errors.append(f"Prop instance [{inst.get('id')}] references unknown prop '{inst.get('prop_id')}'")

        cn_decals = clutter.get("chinese_decals", {})
        counts["cn_decals"] = len(cn_decals)
        for dec_id, dec in cn_decals.items():
            p = resolve_raw_path(dec["png_path"], base_is_project=True)
            if not p.is_file() or p.stat().st_size <= 0:
                errors.append(f"Missing/empty CN decal PNG [{dec_id}]: {p}")

        cn_places = clutter.get("chinese_decal_placements", [])
        counts["cn_decal_placements"] = len(cn_places)
        for pl in cn_places:
            if pl.get("decal_id") not in cn_decals:
                errors.append(f"CN decal placement [{pl.get('id')}] references unknown decal '{pl.get('decal_id')}'")

    chars = load_characters_manifest()
    if chars is not None:
        cmats = chars.get("character_materials", {})
        counts["character_materials"] = len(cmats)
        for cm_id, cm in cmats.items():
            for map_key, rel in cm.get("maps", {}).items():
                p = resolve_raw_path(rel, base_is_project=True)
                if not p.is_file() or p.stat().st_size <= 0:
                    errors.append(f"Missing/empty character texture [{cm_id}.{map_key}]: {p}")
                else:
                    counts["character_textures"] += 1
        cmeshes = chars.get("meshes", {})
        counts["character_meshes"] = len(cmeshes)
        for ch_id, ch in cmeshes.items():
            p = resolve_raw_path(ch["fbx_file"], base_is_project=True)
            if not p.is_file() or p.stat().st_size <= 0:
                errors.append(f"Missing/empty character FBX [{ch_id}]: {p}")

    return (len(errors) == 0, counts, errors)


# ---------------------------------------------------------------------------
# Incremental Build Cache (Saved/build_cache.json) — Zero Redundant Reimports!
# ---------------------------------------------------------------------------
class BuildCache:
    """
    Persistent stat + SHA-256 build cache persisted at Saved/build_cache.json.
    Skips re-importing unchanged textures/decals/HDRIs/WAVs/FBXs and skips
    recompiling unchanged Master Materials & MaterialInstances across runs.
    """

    def __init__(self, cache_path: Path, force_reimport: bool = False) -> None:
        self.cache_path = cache_path
        self.force_reimport = force_reimport
        self.data: Dict[str, Any] = {
            "schema_version": 1,
            "assets": {},
            "masters": {},
            "mi_groups": {},
        }
        self.stats: Dict[str, int] = {
            "assets_skipped": 0,
            "assets_imported": 0,
            "masters_skipped": 0,
            "masters_rebuilt": 0,
            "mis_skipped": 0,
            "mis_rebuilt": 0,
            "colab_packs": 0,
            "colab_assets": 0,
        }
        self._last_was_hit: bool = False
        self._load()

    def _load(self) -> None:
        if not self.cache_path.is_file():
            return
        try:
            loaded = json.loads(self.cache_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict) and loaded.get("schema_version") == 1:
                self.data["assets"] = dict(loaded.get("assets") or {})
                self.data["masters"] = dict(loaded.get("masters") or {})
                self.data["mi_groups"] = dict(loaded.get("mi_groups") or {})
        except Exception as exc:
            log_warn(f"Failed to load build cache {self.cache_path}: {exc}")

    def save(self) -> None:
        try:
            self.cache_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.cache_path.with_suffix(".tmp")
            tmp.write_text(
                json.dumps(self.data, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
                encoding="utf-8",
            )
            tmp.replace(self.cache_path)
        except Exception as exc:
            log_warn(f"Failed to save build cache {self.cache_path}: {exc}")

    @staticmethod
    def sha256_file(path: Path) -> str:
        h = hashlib.sha256()
        with path.open("rb") as f:
            while True:
                chunk = f.read(262144)
                if not chunk:
                    break
                h.update(chunk)
        return h.hexdigest()

    @staticmethod
    def sha256_text(text: str) -> str:
        return hashlib.sha256(text.encode("utf-8")).hexdigest()

    @staticmethod
    def content_path_to_uasset(ue5_path: str) -> Path:
        rel = ue5_path.strip()
        if rel.startswith("/Game/"):
            rel = rel[len("/Game/") :]
        return PROJECT_DIR / "Content" / (rel.replace("/", os.sep) + ".uasset")

    def is_asset_cached(self, src_path: Path, ue5_path: str) -> bool:
        if self.force_reimport:
            return False
        if not src_path.is_file():
            return False
        uasset_file = self.content_path_to_uasset(ue5_path)
        if not uasset_file.is_file() or not asset_exists(ue5_path):
            return False
        st = src_path.stat()
        src_norm = str(src_path.resolve())
        entry = self.data["assets"].get(ue5_path)
        if isinstance(entry, dict) and entry.get("src_path") == src_norm and entry.get("size") == st.st_size:
            if entry.get("mtime_ns") == st.st_mtime_ns:
                return True
            # mtime shifted (e.g. re-generated identical PNG or git checkout): verify via sha256!
            digest = self.sha256_file(src_path)
            if entry.get("sha256") == digest:
                entry["mtime_ns"] = st.st_mtime_ns
                return True
            return False
        # First-time bootstrap: if .uasset ALREADY exists on disk and is at least as new as source,
        # seed cache with real size + mtime_ns + sha256 and skip redundant re-import!
        if entry is None:
            try:
                if uasset_file.stat().st_mtime_ns >= st.st_mtime_ns:
                    self.record_asset(src_path, ue5_path)
                    return True
            except Exception:
                pass
        return False

    def record_asset(self, src_path: Path, ue5_path: str) -> None:
        if not src_path.is_file():
            return
        st = src_path.stat()
        self.data["assets"][ue5_path] = {
            "src_path": str(src_path.resolve()),
            "size": st.st_size,
            "mtime_ns": st.st_mtime_ns,
            "sha256": self.sha256_file(src_path),
            "uasset_exists": self.content_path_to_uasset(ue5_path).is_file(),
        }

    def is_master_cached(self, mat_name: str, ue5_path: str, fingerprint: str) -> bool:
        if self.force_reimport:
            return False
        uasset_file = self.content_path_to_uasset(ue5_path)
        if not uasset_file.is_file() or not asset_exists(ue5_path):
            return False
        entry = self.data["masters"].get(mat_name)
        if isinstance(entry, dict) and entry.get("fingerprint") == fingerprint:
            return True
        # First-time cache bootstrap: existing compiled Master Material .uasset already on disk
        if entry is None:
            self.record_master(mat_name, ue5_path, fingerprint)
            return True
        return False

    def record_master(self, mat_name: str, ue5_path: str, fingerprint: str) -> None:
        self.data["masters"][mat_name] = {
            "asset_path": ue5_path,
            "fingerprint": fingerprint,
        }

    def is_mi_group_cached(self, group_name: str, fingerprint: str, expected_paths: List[str]) -> bool:
        if self.force_reimport:
            return False
        for ep in expected_paths:
            if not self.content_path_to_uasset(ep).is_file() or not asset_exists(ep):
                return False
        entry = self.data["mi_groups"].get(group_name)
        if isinstance(entry, dict) and entry.get("fingerprint") == fingerprint:
            return True
        if entry is None:
            self.record_mi_group(group_name, fingerprint)
            return True
        return False

    def record_mi_group(self, group_name: str, fingerprint: str) -> None:
        self.data["mi_groups"][group_name] = {"fingerprint": fingerprint}


_ACTIVE_BUILD_CACHE: Optional[BuildCache] = None


def _master_builder_fingerprint(fn: Any, extra: str = "") -> str:
    try:
        src = inspect.getsource(fn)
    except Exception:
        src = getattr(fn, "__name__", str(fn))
    return BuildCache.sha256_text(src + "|" + extra)


def _set_material_usage_flags(
    mat: Any,
    nanite: bool = True,
    instanced_static_meshes: bool = True,
    skeletal_mesh: bool = False,
) -> bool:
    """
    Ensure a UMaterial has MATUSAGE_NANITE (opaque/masked only),
    MATUSAGE_INSTANCED_STATIC_MESHES, and optionally MATUSAGE_SKELETAL_MESH
    enabled before compilation/save.
    Returns True if any usage flag was newly enabled.
    """
    if mat is None or not IN_UNREAL:
        return False
    mel = unreal.MaterialEditingLibrary
    changed = False
    usage_pairs: List[Tuple[str, str, bool]] = [
        ("MATUSAGE_NANITE", "used_with_nanite", bool(nanite)),
        ("MATUSAGE_INSTANCED_STATIC_MESHES", "used_with_instanced_static_meshes", bool(instanced_static_meshes)),
        ("MATUSAGE_SKELETAL_MESH", "used_with_skeletal_mesh", bool(skeletal_mesh)),
    ]
    for enum_name, prop_name, want in usage_pairs:
        if not want:
            continue
        usage_val = getattr(unreal.MaterialUsage, enum_name, None) if hasattr(unreal, "MaterialUsage") else None
        already = False
        if usage_val is not None and hasattr(mel, "has_material_usage"):
            try:
                already = bool(mel.has_material_usage(mat, usage_val))
            except Exception:
                already = bool(safe_get_prop(mat, prop_name, False))
        else:
            already = bool(safe_get_prop(mat, prop_name, False))
        if already:
            continue
        if usage_val is not None and hasattr(mel, "set_base_material_usage"):
            try:
                mel.set_base_material_usage(mat, usage_val, True)
            except Exception as exc:
                log_warn(f"set_base_material_usage({mat.get_name()}, {enum_name}) warn: {exc}")
        safe_set_prop(mat, prop_name, True)
        changed = True
    return changed


def ensure_project_master_usage_flags(masters: Optional[Dict[str, Any]] = None) -> int:
    """
    Audit all project master materials so opaque/masked masters always carry MATUSAGE_NANITE,
    static-mesh masters carry MATUSAGE_INSTANCED_STATIC_MESHES, and character masters
    (M_Arch_Master, M_Skin_SSS, M_Ghost_Hair_Masked) carry MATUSAGE_SKELETAL_MESH so
    SK_Ghost_LinSuqiu never renders default checkerboard in editor or cooked Shipping builds.
    Zero-write fast no-op when flags are already present.
    """
    if not IN_UNREAL:
        return 0
    specs: Tuple[Tuple[str, str, bool, bool, bool], ...] = (
        ("arch", f"{MAT_MASTER_DIR}/M_Arch_Master", True, True, True),
        ("skin_sss", f"{MAT_MASTER_DIR}/M_Skin_SSS", True, True, True),
        ("ghost_hair", f"{MAT_MASTER_DIR}/M_Ghost_Hair_Masked", True, True, True),
        ("paper_sss", f"{MAT_MASTER_DIR}/M_Paper_Subsurface", True, True, False),
        ("paper_card", f"{MAT_MASTER_DIR}/M_Paper_Subsurface_Card", True, True, False),
        ("enamel_card", f"{MAT_MASTER_DIR}/M_Enamel_Plaque_Card", True, True, False),
        ("glass_opaque", f"{MAT_MASTER_DIR}/M_Glass_OpaqueDark", True, True, False),
        ("emissive", f"{MAT_MASTER_DIR}/M_Emissive_Bulb", True, True, False),
        ("emissive_flicker", f"{MAT_MASTER_DIR}/M_Emissive_Bulb_Flicker", True, True, False),
        ("glass", f"{MAT_MASTER_DIR}/M_Glass_Dirty", False, True, False),
    )
    m_map = masters or {}
    fixed = 0
    for key, mat_path, want_nanite, want_ism, want_skel in specs:
        mat = m_map.get(key)
        if mat is None and asset_exists(mat_path):
            mat = asset_load(mat_path)
        if mat is None or not isinstance(mat, unreal.Material):
            continue
        if _set_material_usage_flags(
            mat,
            nanite=want_nanite,
            instanced_static_meshes=want_ism,
            skeletal_mesh=want_skel,
        ):
            _safe_recompile_material(mat)
            asset_save_loaded(mat, only_if_is_dirty=False)
            fixed += 1
    if fixed:
        log_info(f"Updated Nanite/ISM/SkeletalMesh material usage flags on {fixed} project master material(s).")
    return fixed


def _safe_recompile_material(mat: Any) -> None:
    """Recompile a UE5 Material when a GPU renderer is active; under -NullRHI, defer shader compile cleanly."""
    mel = unreal.MaterialEditingLibrary
    try:
        mel.recompile_material(mat)
    except RuntimeError as exc:
        if "no renderer" in str(exc).lower() or "nullrhi" in str(exc).lower():
            log_info(
                f"Deferred GPU shader compile under -NullRHI for {mat.get_name()} (graph saved; compiles on Editor/GPU launch)."
            )
        else:
            raise


def _build_or_load_master(mat_name: str, builder_fn: Any, *args: Any, extra_fp: str = "", **kwargs: Any) -> Any:
    ue5_path = f"{MAT_MASTER_DIR}/{mat_name}"
    cache = _ACTIVE_BUILD_CACHE
    fp = _master_builder_fingerprint(builder_fn, extra_fp)
    if cache is not None and cache.is_master_cached(mat_name, ue5_path, fp):
        existing = asset_load(ue5_path)
        if existing is not None:
            cache.stats["masters_skipped"] += 1
            return existing
    mat = builder_fn(*args, **kwargs)
    if cache is not None and mat is not None:
        cache.record_master(mat_name, ue5_path, fp)
        cache.stats["masters_rebuilt"] += 1
    return mat


# ---------------------------------------------------------------------------
# Stage 1: Asset Import (Textures, Decals, HDRI, Audio, Nanite FBX)
# ---------------------------------------------------------------------------
def ensure_dir(content_path: str) -> None:
    api = get_asset_api()
    if api is not None and hasattr(api, "does_directory_exist") and hasattr(api, "make_directory"):
        if not api.does_directory_exist(content_path):
            api.make_directory(content_path)


def run_import_task(
    source_file: Path,
    dest_path: str,
    dest_name: str,
    options: Any = None,
    expected_class: Any = None,
) -> Optional[Any]:
    ue5_path = f"{dest_path}/{dest_name}"
    cache = _ACTIVE_BUILD_CACHE
    if cache is not None and cache.is_asset_cached(source_file, ue5_path):
        existing = asset_load(ue5_path)
        if existing is not None and (expected_class is None or isinstance(existing, expected_class)):
            cache.stats["assets_skipped"] += 1
            cache._last_was_hit = True
            return existing
    if cache is not None:
        cache._last_was_hit = False

    ensure_dir(dest_path)
    task = unreal.AssetImportTask()
    task.filename = str(source_file)
    task.destination_path = dest_path
    task.destination_name = dest_name
    task.replace_existing = True
    task.automated = True
    task.save = True
    if options is not None:
        task.options = options

    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])

    def _matches(obj: Any) -> bool:
        if obj is None:
            return False
        if expected_class is not None:
            try:
                return isinstance(obj, expected_class)
            except Exception:
                return True
        return True

    def _finish(obj: Any) -> Any:
        if cache is not None and obj is not None:
            cache.record_asset(source_file, ue5_path)
            cache.stats["assets_imported"] += 1
        return obj

    # 1. Check direct object list if available (UE 5.4-5.9+)
    if hasattr(task, "get_objects"):
        try:
            for obj in list(task.get_objects() or []):
                if _matches(obj):
                    return _finish(obj)
        except Exception:
            pass

    # 2. Check imported_object_paths
    imported = list(getattr(task, "imported_object_paths", []) or [])
    for imp_path in imported:
        asset = asset_load(imp_path)
        if _matches(asset):
            return _finish(asset)

    # 3. Fallback by requested dest_name or source stem (handles Interchange ignoring destination_name)
    for cand_name in (dest_name, source_file.stem):
        cand_path = f"{dest_path}/{cand_name}"
        if asset_exists(cand_path):
            asset = asset_load(cand_path)
            if _matches(asset):
                return _finish(asset)

    return None


def configure_imported_texture(
    tex: Any,
    map_type: str,
    normal_format: str = "directx",
    max_size_override: int = 0,
    lod_group: Optional[Any] = None,
    allow_stream: bool = True,
    audit_existing: bool = True,
) -> None:
    if tex is None:
        return
    was_cache_hit = bool(_ACTIVE_BUILD_CACHE is not None and _ACTIVE_BUILD_CACHE._last_was_hit)
    if was_cache_hit and not audit_existing:
        return

    tcs = unreal.TextureCompressionSettings
    tg = getattr(unreal, "TextureGroup", None)
    tmgs = getattr(unreal, "TextureMipGenSettings", None)

    want_srgb = False
    want_comp = None
    want_flip_g: Optional[bool] = None
    want_max_size = 0
    want_lod_group = lod_group

    if map_type == "albedo":
        want_srgb = True
        want_comp = tcs.TC_DEFAULT
        want_max_size = max_size_override if max_size_override > 0 else 2048
        if want_lod_group is None and tg is not None:
            want_lod_group = tg.TEXTUREGROUP_WORLD
    elif map_type == "normal":
        want_srgb = False
        want_comp = tcs.TC_NORMALMAP
        want_flip_g = normal_format.strip().lower() == "opengl"
        want_max_size = max_size_override if max_size_override > 0 else 2048
        if want_lod_group is None and tg is not None:
            want_lod_group = tg.TEXTUREGROUP_WORLD_NORMAL_MAP
    elif map_type in ("roughness", "ao", "metallic", "displacement", "mask"):
        # Unified TC_MASKS + sRGB=False matches SAMPLERTYPE_MASKS across all MI overrides;
        # cap linear masks at 1024 (or 512 for small props/decals) for RTX 4060 8GB VRAM hygiene.
        want_srgb = False
        want_comp = tcs.TC_MASKS
        want_max_size = max_size_override if max_size_override > 0 else 1024
        if want_lod_group is None and tg is not None:
            want_lod_group = tg.TEXTUREGROUP_WORLD_SPECULAR
    else:
        want_srgb = False
        want_max_size = max_size_override if max_size_override > 0 else 0

    want_never_stream = not bool(allow_stream)
    want_mip_gen = (
        tmgs.TMGS_FROM_TEXTURE_GROUP
        if (tmgs is not None and allow_stream)
        else (tmgs.TMGS_NO_MIPMAPS if (tmgs is not None and not allow_stream) else None)
    )

    if was_cache_hit:
        # Fast no-op audit on cached textures: only mutate & save when a setting violates our budget.
        needs_update = False
        if bool(safe_get_prop(tex, "srgb", want_srgb)) != want_srgb:
            needs_update = True
        if want_comp is not None and safe_get_prop(tex, "compression_settings") != want_comp:
            needs_update = True
        if want_flip_g is not None and bool(safe_get_prop(tex, "flip_green_channel", want_flip_g)) != want_flip_g:
            needs_update = True
        cur_max = int(safe_get_prop(tex, "max_texture_size", 0) or 0)
        if want_max_size > 0 and (cur_max == 0 or cur_max > want_max_size):
            needs_update = True
        if bool(safe_get_prop(tex, "never_stream", False)) != want_never_stream:
            needs_update = True
        if want_lod_group is not None and safe_get_prop(tex, "lod_group") != want_lod_group:
            needs_update = True
        if want_mip_gen is not None and safe_get_prop(tex, "mip_gen_settings") != want_mip_gen:
            needs_update = True
        if not needs_update:
            return

    safe_set_prop(tex, "srgb", want_srgb)
    if want_comp is not None:
        safe_set_prop(tex, "compression_settings", want_comp)
    if want_flip_g is not None:
        safe_set_prop(tex, "flip_green_channel", want_flip_g)
    if want_max_size > 0:
        safe_set_prop(tex, "max_texture_size", int(want_max_size))
    safe_set_prop(tex, "never_stream", want_never_stream)
    if want_mip_gen is not None:
        safe_set_prop(tex, "mip_gen_settings", want_mip_gen)
    if want_lod_group is not None:
        safe_set_prop(tex, "lod_group", want_lod_group)

    if hasattr(tex, "post_edit_change"):
        try:
            tex.post_edit_change()
        except Exception:
            pass
    asset_save_loaded(tex, only_if_is_dirty=False)


def import_all_textures_and_media(
    asset_manifest: Dict[str, Any],
) -> Dict[str, Any]:
    """Import 12 PBR sets (skipping unused 4K displacement maps), 8 RGBA decals, 2 HDRIs, and WAV audio."""
    imported: Dict[str, Any] = {
        "pbr": {},      # mat_id -> {map_type: Texture2D}
        "decals": {},   # dec_id -> {map_type: Texture2D}
        "hdris": {},    # hdri_id -> TextureCube
        "audio": {},    # audio_id -> SoundWave
    }

    # 1. 12 PBR material sets (skip unused 4K displacement maps -> saves ~450-650 MB VRAM & cook bloat)
    skipped_disp = 0
    for mat_id, mat in asset_manifest.get("materials", {}).items():
        dest_dir = mat.get("ue5_content_dir", f"/Game/Textures/{mat_id}")
        normal_fmt = mat.get("normal_format", "directx")
        mat_texs: Dict[str, Any] = {}
        for map_type, rel_path in mat.get("maps", {}).items():
            if map_type == "displacement":
                skipped_disp += 1
                continue
            src = resolve_raw_path(rel_path)
            if not src.is_file():
                log_warn(f"Skipping missing texture {src}")
                continue
            asset_name = f"T_{mat_id}_{map_type}"
            tex = run_import_task(src, dest_dir, asset_name)
            if tex is not None:
                configure_imported_texture(tex, map_type, normal_fmt)
                mat_texs[map_type] = tex
        imported["pbr"][mat_id] = mat_texs
        log_info(f"Imported PBR set '{mat_id}' ({len(mat_texs)} maps, normal={normal_fmt})")
    if skipped_disp:
        log_info(f"Skipped {skipped_disp} unused 4K displacement texture(s) for RTX 4060 8GB VRAM hygiene.")

    # 2. 8 RGBA leak decals (albedo/normal capped at 1024, roughness mask capped at 512 for VRAM hygiene)
    for dec_id, dec in asset_manifest.get("decals", {}).items():
        dest_dir = dec.get("ue5_content_dir", "/Game/Textures/Decals")
        normal_fmt = dec.get("normal_format", "directx")
        dec_texs: Dict[str, Any] = {}
        for map_type, rel_path in dec.get("maps", {}).items():
            src = resolve_raw_path(rel_path)
            if not src.is_file():
                continue
            asset_name = f"T_Decal_{dec_id}_{map_type}"
            tex = run_import_task(src, dest_dir, asset_name)
            if tex is not None:
                dec_cap = 512 if map_type in ("roughness", "ao", "metallic", "mask") else 1024
                configure_imported_texture(tex, map_type, normal_fmt, max_size_override=dec_cap)
                dec_texs[map_type] = tex
        imported["decals"][dec_id] = dec_texs
    log_info(f"Imported {len(imported['decals'])} decal texture sets.")

    # 3. Night Sky HDRIs (streamable, capped at 1024 for dim 0.07 interior SkyLight fill)
    ensure_dir(HDRI_DEST_DIR)
    for hdri_id, hdri in asset_manifest.get("hdris", {}).items():
        src = resolve_raw_path(hdri["file"])
        if not src.is_file():
            continue
        dest_name = Path(hdri["file"]).stem
        tex_cube = run_import_task(src, HDRI_DEST_DIR, dest_name)
        if tex_cube is not None:
            was_hit = bool(_ACTIVE_BUILD_CACHE is not None and _ACTIVE_BUILD_CACHE._last_was_hit)
            cur_max = int(safe_get_prop(tex_cube, "max_texture_size", 0) or 0)
            if (not was_hit) or cur_max == 0 or cur_max > 1024 or bool(safe_get_prop(tex_cube, "never_stream", False)):
                safe_set_prop(tex_cube, "srgb", False)
                safe_set_prop(tex_cube, "max_texture_size", 1024)
                safe_set_prop(tex_cube, "never_stream", False)
                if hasattr(tex_cube, "post_edit_change"):
                    try:
                        tex_cube.post_edit_change()
                    except Exception:
                        pass
                asset_save_loaded(tex_cube, only_if_is_dirty=False)
            imported["hdris"][hdri_id] = tex_cube
    log_info(f"Imported/cached {len(imported['hdris'])} night sky HDRIs.")

    # 4. 15x 48kHz PCM WAV audio assets
    ensure_dir(AUDIO_DEST_DIR)
    for aud_id, aud in asset_manifest.get("audio", {}).items():
        src = resolve_raw_path(aud["file"])
        if not src.is_file():
            continue
        sound = run_import_task(src, AUDIO_DEST_DIR, aud_id)
        if sound is not None:
            if not (_ACTIVE_BUILD_CACHE is not None and _ACTIVE_BUILD_CACHE._last_was_hit):
                if aud.get("loop", False):
                    safe_set_prop(sound, "looping", True)
                asset_save_loaded(sound, only_if_is_dirty=False)
            imported["audio"][aud_id] = sound
    log_info(f"Imported/cached {len(imported['audio'])} WAV audio assets.")

    # 5. Non-generative ffmpeg transcode of additional existing Flow Music OGGs from public/audio/sfx/
    #    (STRICTLY post-processing existing repo Flow Music clips; ZERO hand-synthesized audio!)
    import_round4_flowmusic_audio(imported)
    build_game_framework.import_framework_audio(_fw_ctx(), imported)

    return imported


def import_round4_flowmusic_audio(imported: Dict[str, Any]) -> None:
    """
    Non-generatively transcode existing repo Flow Music SFX OGGs (heartbeat_lub/dub,
    sign_check, red_pen_scratch, rule_violation_buzz, walkie_squelch) via ffmpeg into
    Saved/Audio_Round4/*.wav (48kHz PCM16) and import into /Game/Audio/.
    Falls back to existing RawAssets/Audio WAVs if ffmpeg or source OGGs are unavailable.
    """
    sfx_src_dir = PROJECT_DIR / "SourceAudio" / "sfx"
    AUDIO_R4_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    ensure_dir(AUDIO_DEST_DIR)
    ffmpeg_exe = shutil.which("ffmpeg")
    audio_map = imported["audio"]

    # 5a) Seamless heartbeat loop packaged directly from existing heartbeat_lub.ogg + heartbeat_dub.ogg
    lub_ogg = sfx_src_dir / "heartbeat_lub.ogg"
    dub_ogg = sfx_src_dir / "heartbeat_dub.ogg"
    hb_wav = AUDIO_R4_CACHE_DIR / "SFX_Heartbeat.wav"
    if ffmpeg_exe and lub_ogg.is_file() and dub_ogg.is_file():
        if not hb_wav.is_file() or hb_wav.stat().st_size < 4096:
            try:
                cmd = [
                    ffmpeg_exe,
                    "-y",
                    "-i",
                    str(lub_ogg),
                    "-i",
                    str(dub_ogg),
                    "-filter_complex",
                    "[0:a]aformat=sample_rates=48000:channel_layouts=mono[a0];"
                    "[1:a]aformat=sample_rates=48000:channel_layouts=mono,adelay=220|220[a1];"
                    "[a0][a1]amix=inputs=2:duration=longest:normalize=0,apad=whole_dur=0.92[out]",
                    "-map",
                    "[out]",
                    "-t",
                    "0.92",
                    "-c:a",
                    "pcm_s16le",
                    "-ar",
                    "48000",
                    "-ac",
                    "1",
                    str(hb_wav),
                ]
                proc = subprocess.run(cmd, capture_output=True, text=True, timeout=25)
                if proc.returncode != 0:
                    log_warn(f"ffmpeg heartbeat package warning: {proc.stderr.strip()[:220]}")
            except Exception as exc:
                log_warn(f"ffmpeg heartbeat package exception: {exc}")
    if hb_wav.is_file() and hb_wav.stat().st_size > 1024:
        snd = run_import_task(hb_wav, AUDIO_DEST_DIR, "SFX_Heartbeat")
        if snd is not None:
            if not (_ACTIVE_BUILD_CACHE is not None and _ACTIVE_BUILD_CACHE._last_was_hit):
                safe_set_prop(snd, "looping", True)
                asset_save_loaded(snd, only_if_is_dirty=False)
            audio_map["SFX_Heartbeat"] = snd

    # 5b) Single-shot gameplay SFX transcoded from existing Flow Music OGGs
    single_specs = [
        ("SFX_Sign_Check", "sign_check.ogg", "SFX_Flashlight_Click"),
        ("SFX_RedPen_Scratch", "red_pen_scratch.ogg", "SFX_Door_Creak"),
        ("SFX_Rule_Violation", "rule_violation_buzz.ogg", "SFX_Meter_ArcJolt"),
        ("SFX_Walkie_Squelch", "walkie_squelch.ogg", "SFX_Door_LockedIron"),
    ]
    for aud_id, ogg_name, fallback_id in single_specs:
        src_ogg = sfx_src_dir / ogg_name
        dst_wav = AUDIO_R4_CACHE_DIR / f"{aud_id}.wav"
        if ffmpeg_exe and src_ogg.is_file():
            if not dst_wav.is_file() or dst_wav.stat().st_size < 1024:
                try:
                    cmd = [
                        ffmpeg_exe,
                        "-y",
                        "-i",
                        str(src_ogg),
                        "-c:a",
                        "pcm_s16le",
                        "-ar",
                        "48000",
                        "-ac",
                        "1",
                        str(dst_wav),
                    ]
                    subprocess.run(cmd, capture_output=True, text=True, timeout=20)
                except Exception as exc:
                    log_warn(f"ffmpeg transcode warning for {aud_id}: {exc}")
        if dst_wav.is_file() and dst_wav.stat().st_size > 1024:
            snd = run_import_task(dst_wav, AUDIO_DEST_DIR, aud_id)
            if snd is not None:
                if not (_ACTIVE_BUILD_CACHE is not None and _ACTIVE_BUILD_CACHE._last_was_hit):
                    asset_save_loaded(snd, only_if_is_dirty=False)
                audio_map[aud_id] = snd
                continue
        if fallback_id in audio_map:
            audio_map[aud_id] = audio_map[fallback_id]

    if "SFX_Heartbeat" not in audio_map and "SFX_Horror_SubImpact" in audio_map:
        audio_map["SFX_Heartbeat"] = audio_map["SFX_Horror_SubImpact"]


def build_fbx_import_options(build_nanite: bool = True) -> Any:
    options = unreal.FbxImportUI()
    safe_set_prop(options, "import_mesh", True)
    safe_set_prop(options, "import_textures", False)
    safe_set_prop(options, "import_materials", False)
    safe_set_prop(options, "import_as_skeletal", False)
    if hasattr(unreal, "FBXImportType"):
        safe_set_prop(options, "mesh_type_to_import", unreal.FBXImportType.FBXIT_STATIC_MESH)

    sm_data = safe_get_prop(options, "static_mesh_import_data")
    if sm_data is not None:
        safe_set_prop(sm_data, "combine_meshes", True)
        safe_set_prop(sm_data, "auto_generate_collision", True)
        safe_set_prop(sm_data, "generate_lightmap_u_vs", False)
        safe_set_prop(sm_data, "convert_scene", True)
        safe_set_prop(sm_data, "convert_scene_unit", True)
        safe_set_prop(sm_data, "import_uniform_scale", 1.0)
        safe_set_prop(sm_data, "build_nanite", bool(build_nanite))
        if hasattr(unreal, "FBXNormalImportMethod"):
            safe_set_prop(
                sm_data,
                "normal_import_method",
                unreal.FBXNormalImportMethod.FBXNIM_IMPORT_NORMALS_AND_TANGENTS,
            )
    return options


def build_fbx_skeletal_import_options(skeleton: Any = None) -> Any:
    """Build deterministic UE 5.9 legacy FbxImportUI options for SkeletalMesh import (no materials/textures/physics)."""
    options = unreal.FbxImportUI()
    safe_set_prop(options, "import_mesh", True)
    safe_set_prop(options, "import_as_skeletal", True)
    safe_set_prop(options, "import_materials", False)
    safe_set_prop(options, "import_textures", False)
    safe_set_prop(options, "import_animations", False)
    safe_set_prop(options, "create_physics_asset", False)
    safe_set_prop(options, "import_rigid_mesh", False)
    safe_set_prop(options, "automated_import_should_detect_type", False)
    if hasattr(unreal, "FBXImportType"):
        safe_set_prop(options, "mesh_type_to_import", unreal.FBXImportType.FBXIT_SKELETAL_MESH)
    if skeleton is not None:
        safe_set_prop(options, "skeleton", skeleton)

    sk_data = safe_get_prop(options, "skeletal_mesh_import_data")
    if sk_data is not None:
        safe_set_prop(sk_data, "import_morph_targets", False)
        safe_set_prop(sk_data, "update_skeleton_reference_pose", True)
        safe_set_prop(sk_data, "use_t0_as_ref_pose", False)
        safe_set_prop(sk_data, "preserve_smoothing_groups", True)
        safe_set_prop(sk_data, "import_meshes_in_bone_hierarchy", True)
        safe_set_prop(sk_data, "convert_scene", True)
        safe_set_prop(sk_data, "convert_scene_unit", True)
        safe_set_prop(sk_data, "import_uniform_scale", 1.0)
        if hasattr(unreal, "FBXNormalImportMethod"):
            safe_set_prop(
                sk_data,
                "normal_import_method",
                unreal.FBXNormalImportMethod.FBXNIM_IMPORT_NORMALS_AND_TANGENTS,
            )
    return options


def build_fbx_anim_import_options(skeleton: Any) -> Any:
    """Build deterministic UE 5.9 legacy FbxImportUI options for AnimSequence FBX import bound to a Skeleton."""
    options = unreal.FbxImportUI()
    safe_set_prop(options, "import_mesh", False)
    safe_set_prop(options, "import_as_skeletal", False)
    safe_set_prop(options, "import_materials", False)
    safe_set_prop(options, "import_textures", False)
    safe_set_prop(options, "import_animations", True)
    safe_set_prop(options, "create_physics_asset", False)
    safe_set_prop(options, "automated_import_should_detect_type", False)
    if hasattr(unreal, "FBXImportType"):
        safe_set_prop(options, "mesh_type_to_import", unreal.FBXImportType.FBXIT_ANIMATION)
    if skeleton is not None:
        safe_set_prop(options, "skeleton", skeleton)

    anim_data = safe_get_prop(options, "anim_sequence_import_data")
    if anim_data is not None:
        if hasattr(unreal, "FBXAnimationLengthImportType"):
            safe_set_prop(
                anim_data,
                "animation_length",
                unreal.FBXAnimationLengthImportType.FBXALIT_EXPORTED_TIME,
            )
        safe_set_prop(anim_data, "import_meshes_in_bone_hierarchy", False)
        safe_set_prop(anim_data, "import_custom_attribute", False)
        safe_set_prop(anim_data, "import_bone_tracks", True)
        safe_set_prop(anim_data, "remove_redundant_keys", False)
        safe_set_prop(anim_data, "convert_scene", True)
        safe_set_prop(anim_data, "convert_scene_unit", True)
        safe_set_prop(anim_data, "import_uniform_scale", 1.0)
        safe_set_prop(anim_data, "use_default_sample_rate", False)
    return options


def build_interchange_skeletal_pipeline(import_anims_only: bool = False, skeleton: Any = None) -> Optional[Any]:
    """
    Create or configure an InterchangeGenericAssetsPipeline asset for UE 5.5-5.9+
    SkeletalMesh or AnimSequence FBX import (fallback if Interchange.FeatureFlags.Import.FBX is enabled).
    """
    pipeline_cls = getattr(unreal, "InterchangeGenericAssetsPipeline", None)
    if pipeline_cls is None:
        return None

    pipeline: Optional[Any] = None
    ensure_dir(INTERCHANGE_DEST_DIR)
    pipe_name = "PTDemo_FBXAnimPipeline" if import_anims_only else "PTDemo_FBXSkeletalPipeline"
    pipe_path = f"{INTERCHANGE_DEST_DIR}/{pipe_name}"
    if asset_exists(pipe_path):
        pipeline = asset_load(pipe_path)

    if pipeline is None:
        api = get_asset_api()
        default_engine_pipe = "/Interchange/Pipelines/DefaultAssetsPipeline"
        if api is not None and hasattr(api, "duplicate_asset") and asset_exists(default_engine_pipe):
            try:
                pipeline = api.duplicate_asset(default_engine_pipe, pipe_path)
            except Exception:
                pipeline = None

    if pipeline is None:
        try:
            pipeline = pipeline_cls()
        except Exception:
            return None

    safe_set_prop(pipeline, "asset_type_sub_folders", False)
    safe_set_prop(pipeline, "import_offset_uniform_scale", 1.0)

    common_meshes = safe_get_prop(pipeline, "common_meshes_properties")
    if common_meshes is not None:
        safe_set_prop(common_meshes, "auto_detect_mesh_type", False)
        force_enum = getattr(unreal, "InterchangeForceMeshType", None)
        if force_enum is not None:
            sk_val = getattr(force_enum, "IFMT_SKELETAL_MESH", None) or getattr(force_enum, "SKELETAL_MESH", None)
            if sk_val is not None:
                safe_set_prop(common_meshes, "force_all_mesh_as_type", sk_val)
        safe_set_prop(common_meshes, "recompute_normals", False)
        safe_set_prop(common_meshes, "recompute_tangents", False)
        safe_set_prop(common_meshes, "use_mikk_t_space", True)

    common_sk = safe_get_prop(pipeline, "common_skeletal_meshes_and_animations_properties")
    if common_sk is not None:
        safe_set_prop(common_sk, "import_only_animations", bool(import_anims_only))
        safe_set_prop(common_sk, "update_skeleton_reference_pose", not bool(import_anims_only))
        if skeleton is not None:
            safe_set_prop(common_sk, "skeleton", skeleton)

    mesh_pipe = safe_get_prop(pipeline, "mesh_pipeline")
    if mesh_pipe is not None:
        safe_set_prop(mesh_pipe, "import_static_meshes", False)
        safe_set_prop(mesh_pipe, "import_skeletal_meshes", not bool(import_anims_only))
        safe_set_prop(mesh_pipe, "create_physics_asset", False)
        safe_set_prop(mesh_pipe, "import_morph_targets", False)

    mat_pipe = safe_get_prop(pipeline, "material_pipeline")
    if mat_pipe is not None:
        safe_set_prop(mat_pipe, "import_materials", False)
        nested_tex_pipe = safe_get_prop(mat_pipe, "texture_pipeline")
        if nested_tex_pipe is not None:
            safe_set_prop(nested_tex_pipe, "import_textures", False)

    top_tex_pipe = safe_get_prop(pipeline, "texture_pipeline")
    if top_tex_pipe is not None:
        safe_set_prop(top_tex_pipe, "import_textures", False)

    anim_pipe = safe_get_prop(pipeline, "animation_pipeline")
    if anim_pipe is not None:
        safe_set_prop(anim_pipe, "import_animations", bool(import_anims_only))
        safe_set_prop(anim_pipe, "import_bone_tracks", bool(import_anims_only))
        safe_set_prop(anim_pipe, "remove_redundant_keys", False)

    asset_save_loaded(pipeline, only_if_is_dirty=False)
    return pipeline


def _import_typed_fbx_via_interchange(
    src: Path,
    dest_dir: str,
    dest_name: str,
    pipeline: Optional[Any],
    expected_class: Any,
) -> Optional[Any]:
    """Import a SkeletalMesh or AnimSequence FBX via UE 5.5-5.9+ InterchangeManager."""
    ic_cls = getattr(unreal, "InterchangeManager", None)
    params_cls = getattr(unreal, "ImportAssetParameters", None)
    if ic_cls is None or params_cls is None:
        return None

    ensure_dir(dest_dir)
    before_assets = set(asset_list(dest_dir, recursive=True))

    source_data = ic_cls.create_source_data(str(src))
    if source_data is None:
        return None

    params = params_cls()
    safe_set_prop(params, "is_automated", True)
    safe_set_prop(params, "replace_existing", True)
    safe_set_prop(params, "destination_name", dest_name)

    if pipeline is not None:
        attached = False
        try:
            pipe_path = pipeline.get_path_name()
            if pipe_path and not pipe_path.startswith("/Engine/Transient"):
                params.override_pipelines.append(unreal.SoftObjectPath(pipe_path))
                attached = True
        except Exception:
            attached = False
        if not attached:
            try:
                params.override_pipelines.append(pipeline)
            except Exception:
                pass

    ic_mgr = ic_cls.get_interchange_manager_scripted()
    if ic_mgr is None:
        return None

    ok = ic_mgr.import_asset(dest_dir, source_data, params)
    if not ok:
        log_warn(f"Interchange import_asset returned False for '{dest_name}'.")

    for cp in (f"{dest_dir}/{dest_name}", f"{dest_dir}/{src.stem}"):
        if asset_exists(cp):
            obj = asset_load(cp)
            if obj is not None and isinstance(obj, expected_class):
                return obj

    after_assets = asset_list(dest_dir, recursive=True)
    for ap in after_assets:
        if ap in before_assets:
            continue
        obj = asset_load(ap)
        if obj is not None and isinstance(obj, expected_class):
            return obj

    for ap in after_assets:
        if dest_name.lower() in ap.lower() or src.stem.lower() in ap.lower():
            obj = asset_load(ap)
            if obj is not None and isinstance(obj, expected_class):
                return obj
    return None


def _normalize_imported_asset_path(obj: Any, expected_path: str) -> Any:
    """If UE's FBX factory suffixed a take/mesh name (e.g. AS_Lin_PatrolWalk_Anim), rename to exact expected_path."""
    if obj is None or not IN_UNREAL:
        return obj
    try:
        actual_pkg = str(obj.get_path_name()).split(".", 1)[0]
    except Exception:
        return obj
    if actual_pkg == expected_path:
        return obj
    api = get_asset_api()
    if api is not None and hasattr(api, "rename_asset"):
        try:
            if asset_exists(expected_path):
                asset_delete(expected_path)
            if api.rename_asset(actual_pkg, expected_path):
                reloaded = asset_load(expected_path)
                if reloaded is not None:
                    return reloaded
        except Exception as exc:
            log_warn(f"Failed to normalize imported asset path '{actual_pkg}' -> '{expected_path}': {exc}")
    return obj
    """
    Create or configure an InterchangeGenericAssetsPipeline asset for UE 5.5-5.9+
    so FBX static meshes import cleanly (combined, Nanite enabled, no extra materials/textures,
    no sub-folders, no interactive modal dialog).
    """
    pipeline_cls = getattr(unreal, "InterchangeGenericAssetsPipeline", None)
    if pipeline_cls is None:
        return None

    pipeline: Optional[Any] = None
    ensure_dir(INTERCHANGE_DEST_DIR)
    pipe_path = f"{INTERCHANGE_DEST_DIR}/PTDemo_FBXMeshPipeline"
    if asset_exists(pipe_path):
        pipeline = asset_load(pipe_path)

    if pipeline is None:
        # Duplicate engine DefaultAssetsPipeline if available (gives a valid saved SoftObjectPath)
        api = get_asset_api()
        default_engine_pipe = "/Interchange/Pipelines/DefaultAssetsPipeline"
        if api is not None and hasattr(api, "duplicate_asset") and asset_exists(default_engine_pipe):
            try:
                pipeline = api.duplicate_asset(default_engine_pipe, pipe_path)
            except Exception:
                pipeline = None

    if pipeline is None:
        try:
            pipeline = pipeline_cls()
        except Exception:
            return None

    # General asset pipeline settings
    safe_set_prop(pipeline, "asset_type_sub_folders", False)
    safe_set_prop(pipeline, "import_offset_uniform_scale", 1.0)

    # Common meshes properties (force StaticMesh, keep Blender authored normals/tangents)
    common_meshes = safe_get_prop(pipeline, "common_meshes_properties")
    if common_meshes is not None:
        safe_set_prop(common_meshes, "auto_detect_mesh_type", False)
        force_enum = getattr(unreal, "InterchangeForceMeshType", None)
        if force_enum is not None:
            sm_val = getattr(force_enum, "IFMT_STATIC_MESH", None) or getattr(force_enum, "STATIC_MESH", None)
            if sm_val is not None:
                safe_set_prop(common_meshes, "force_all_mesh_as_type", sm_val)
        safe_set_prop(common_meshes, "recompute_normals", False)
        safe_set_prop(common_meshes, "recompute_tangents", False)
        safe_set_prop(common_meshes, "use_mikk_t_space", True)

    # Static mesh sub-pipeline (combine meshes, enable Nanite, keep UVs, generate collision)
    mesh_pipe = safe_get_prop(pipeline, "mesh_pipeline")
    if mesh_pipe is not None:
        safe_set_prop(mesh_pipe, "import_static_meshes", True)
        safe_set_prop(mesh_pipe, "import_skeletal_meshes", False)
        safe_set_prop(mesh_pipe, "combine_static_meshes", True)
        safe_set_prop(mesh_pipe, "build_nanite", True)
        safe_set_prop(mesh_pipe, "generate_lightmap_u_vs", False)
        safe_set_prop(mesh_pipe, "collision", True)
        safe_set_prop(mesh_pipe, "auto_generate_collision", True)
        safe_set_prop(mesh_pipe, "recompute_normals", False)
        safe_set_prop(mesh_pipe, "recompute_tangents", False)

    # Disable auto material/texture/animation generation (we bind our own 4K PBR MI_* instances)
    mat_pipe = safe_get_prop(pipeline, "material_pipeline")
    if mat_pipe is not None:
        safe_set_prop(mat_pipe, "import_materials", False)
        nested_tex_pipe = safe_get_prop(mat_pipe, "texture_pipeline")
        if nested_tex_pipe is not None:
            safe_set_prop(nested_tex_pipe, "import_textures", False)

    top_tex_pipe = safe_get_prop(pipeline, "texture_pipeline")
    if top_tex_pipe is not None:
        safe_set_prop(top_tex_pipe, "import_textures", False)

    anim_pipe = safe_get_prop(pipeline, "animation_pipeline")
    if anim_pipe is not None:
        safe_set_prop(anim_pipe, "import_animations", False)

    asset_save_loaded(pipeline, only_if_is_dirty=False)
    return pipeline


def import_fbx_via_interchange(
    src: Path,
    dest_dir: str,
    mesh_id: str,
    pipeline: Optional[Any],
) -> Optional[Any]:
    """Import a single FBX StaticMesh via UE 5.5-5.9+ InterchangeManager."""
    ic_cls = getattr(unreal, "InterchangeManager", None)
    params_cls = getattr(unreal, "ImportAssetParameters", None)
    if ic_cls is None or params_cls is None:
        return None

    ensure_dir(dest_dir)
    before_assets = set(asset_list(dest_dir, recursive=True))

    source_data = ic_cls.create_source_data(str(src))
    if source_data is None:
        return None

    params = params_cls()
    safe_set_prop(params, "is_automated", True)
    safe_set_prop(params, "replace_existing", True)
    safe_set_prop(params, "destination_name", mesh_id)

    if pipeline is not None:
        attached = False
        try:
            pipe_path = pipeline.get_path_name()
            if pipe_path and not pipe_path.startswith("/Engine/Transient"):
                params.override_pipelines.append(unreal.SoftObjectPath(pipe_path))
                attached = True
        except Exception:
            attached = False
        if not attached:
            try:
                params.override_pipelines.append(pipeline)
            except Exception:
                pass

    ic_mgr = ic_cls.get_interchange_manager_scripted()
    if ic_mgr is None:
        return None

    ok = ic_mgr.import_asset(dest_dir, source_data, params)
    if not ok:
        log_warn(f"Interchange import_asset returned False for '{mesh_id}'.")

    # Resolve imported StaticMesh across direct path, stem path, or StaticMeshes subfolder
    candidate_paths = [
        f"{dest_dir}/{mesh_id}",
        f"{dest_dir}/{src.stem}",
        f"{dest_dir}/StaticMeshes/{mesh_id}",
        f"{dest_dir}/StaticMeshes/{src.stem}",
    ]
    for cp in candidate_paths:
        if asset_exists(cp):
            obj = asset_load(cp)
            if obj is not None and isinstance(obj, unreal.StaticMesh):
                return obj

    # Fallback: scan newly created StaticMesh assets inside dest_dir
    after_assets = asset_list(dest_dir, recursive=True)
    for ap in after_assets:
        if ap in before_assets:
            continue
        obj = asset_load(ap)
        if obj is not None and isinstance(obj, unreal.StaticMesh):
            return obj

    # Final scan by name substring
    for ap in after_assets:
        if mesh_id.lower() in ap.lower() or src.stem.lower() in ap.lower():
            obj = asset_load(ap)
            if obj is not None and isinstance(obj, unreal.StaticMesh):
                return obj
    return None


def enable_nanite_and_collision(mesh_id: str, sm: Any) -> None:
    if sm is None:
        return

    # Canonical UE 5.4-5.9+ path: StaticMeshEditorSubsystem.get_nanite_settings / set_nanite_settings
    sm_sub = get_subsystem("StaticMeshEditorSubsystem")
    nanite_settings = None
    if sm_sub is not None and hasattr(sm_sub, "get_nanite_settings"):
        try:
            nanite_settings = sm_sub.get_nanite_settings(sm)
        except Exception:
            nanite_settings = None
    if nanite_settings is None:
        nanite_settings = safe_get_prop(sm, "nanite_settings")
    if nanite_settings is None and hasattr(unreal, "MeshNaniteSettings"):
        try:
            nanite_settings = unreal.MeshNaniteSettings()
        except Exception:
            nanite_settings = None

    if nanite_settings is not None:
        want_nanite = mesh_id not in NON_NANITE_GLASS_MESHES
        safe_set_prop(nanite_settings, "enabled", want_nanite)
        if want_nanite:
            if hasattr(unreal, "NaniteFallbackTarget"):
                safe_set_prop(
                    nanite_settings,
                    "fallback_target",
                    unreal.NaniteFallbackTarget.PERCENT_TRIANGLES,
                )
            safe_set_prop(nanite_settings, "fallback_percent_triangles", 1.0)
        if sm_sub is not None and hasattr(sm_sub, "set_nanite_settings"):
            try:
                sm_sub.set_nanite_settings(sm, nanite_settings, True)
            except Exception:
                safe_set_prop(sm, "nanite_settings", nanite_settings)
        else:
            safe_set_prop(sm, "nanite_settings", nanite_settings)

    # Complex-as-simple collision for modular doorways/windows/floors so player never hits sealed doorway hulls
    if mesh_id in COMPLEX_COLLISION_MESHES and hasattr(unreal, "CollisionTraceFlag"):
        body_setup = safe_get_prop(sm, "body_setup")
        if body_setup is not None:
            safe_set_prop(
                body_setup,
                "collision_trace_flag",
                unreal.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE,
            )

    if hasattr(sm, "post_edit_change"):
        try:
            sm.post_edit_change()
        except Exception:
            pass
    asset_save_loaded(sm, only_if_is_dirty=False)


def import_all_meshes(mesh_manifest: Dict[str, Any]) -> Dict[str, Any]:
    ensure_dir(MESH_DEST_DIR)
    use_interchange = is_interchange_fbx_enabled()
    fbx_options_nanite = build_fbx_import_options(build_nanite=True)
    fbx_options_standard = build_fbx_import_options(build_nanite=False)
    interchange_pipeline = build_interchange_fbx_pipeline() if use_interchange else None
    log_info(
        f"FBX import strategy: {'Interchange (UE 5.5-5.9+)' if use_interchange else 'Legacy FbxImportUI (deterministic)'}"
    )

    meshes_out: Dict[str, Any] = {}
    cache = _ACTIVE_BUILD_CACHE
    for mesh_id, info in mesh_manifest.get("meshes", {}).items():
        src = resolve_raw_path(info["fbx_file"], base_is_project=True)
        if not src.is_file():
            log_warn(f"Missing FBX: {src}")
            continue

        ue5_mesh_path = f"{MESH_DEST_DIR}/{mesh_id}"
        if cache is not None and cache.is_asset_cached(src, ue5_mesh_path):
            existing_sm = asset_load(ue5_mesh_path)
            if existing_sm is not None:
                cache.stats["assets_skipped"] += 1
                meshes_out[mesh_id] = existing_sm
                continue

        want_nanite = mesh_id not in NON_NANITE_GLASS_MESHES
        fbx_options = fbx_options_nanite if want_nanite else fbx_options_standard

        sm = None
        if use_interchange:
            sm = import_fbx_via_interchange(src, MESH_DEST_DIR, mesh_id, interchange_pipeline)
            if sm is not None and cache is not None:
                cache.record_asset(src, ue5_mesh_path)
                cache.stats["assets_imported"] += 1
            if sm is None:
                log_warn(f"Interchange returned no StaticMesh for '{mesh_id}'; falling back to AssetImportTask.")
                sm = run_import_task(
                    src, MESH_DEST_DIR, mesh_id, options=fbx_options, expected_class=unreal.StaticMesh
                )
        else:
            sm = run_import_task(
                src, MESH_DEST_DIR, mesh_id, options=fbx_options, expected_class=unreal.StaticMesh
            )
            if sm is None and hasattr(unreal, "InterchangeManager"):
                log_warn(f"Legacy FbxImportUI returned no StaticMesh for '{mesh_id}'; trying Interchange fallback.")
                if interchange_pipeline is None:
                    interchange_pipeline = build_interchange_fbx_pipeline()
                sm = import_fbx_via_interchange(src, MESH_DEST_DIR, mesh_id, interchange_pipeline)
                if sm is not None and cache is not None:
                    cache.record_asset(src, ue5_mesh_path)
                    cache.stats["assets_imported"] += 1

        if sm is not None:
            enable_nanite_and_collision(mesh_id, sm)
            meshes_out[mesh_id] = sm
            mode_label = "Nanite" if want_nanite else "Full-Mesh (Translucent Glass)"
            log_info(
                f"Imported {mode_label} StaticMesh '{mesh_id}' ({info.get('triangles', 0)} tris)"
            )
        else:
            log_err(f"Failed to import StaticMesh '{mesh_id}' from {src}")
    return meshes_out


# ---------------------------------------------------------------------------
# Stage 2: Procedural PBR Master Materials & MaterialInstanceConstants
# ---------------------------------------------------------------------------
def get_or_create_asset(asset_name: str, package_path: str, asset_class: Any, factory: Any) -> Any:
    ensure_dir(package_path)
    full_path = f"{package_path}/{asset_name}"
    if asset_exists(full_path):
        existing = asset_load(full_path)
        if existing is not None:
            return existing
    asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
    return asset_tools.create_asset(asset_name, package_path, asset_class, factory)


def create_scalar_param(mat: Any, name: str, default: float, x: int, y: int) -> Any:
    mel = unreal.MaterialEditingLibrary
    node = mel.create_material_expression(
        mat, unreal.MaterialExpressionScalarParameter, x, y
    )
    safe_set_prop(node, "parameter_name", name)
    safe_set_prop(node, "default_value", float(default))
    return node


def create_vector_param(
    mat: Any, name: str, rgba: Tuple[float, float, float, float], x: int, y: int
) -> Any:
    mel = unreal.MaterialEditingLibrary
    node = mel.create_material_expression(
        mat, unreal.MaterialExpressionVectorParameter, x, y
    )
    safe_set_prop(node, "parameter_name", name)
    safe_set_prop(
        node,
        "default_value",
        unreal.LinearColor(rgba[0], rgba[1], rgba[2], rgba[3]),
    )
    return node


def create_tex_param(
    mat: Any,
    name: str,
    default_tex: Any,
    sampler_type: Any,
    x: int,
    y: int,
) -> Any:
    mel = unreal.MaterialEditingLibrary
    node = mel.create_material_expression(
        mat, unreal.MaterialExpressionTextureSampleParameter2D, x, y
    )
    safe_set_prop(node, "parameter_name", name)
    if default_tex is not None:
        safe_set_prop(node, "texture", default_tex)
    if sampler_type is not None:
        safe_set_prop(node, "sampler_type", sampler_type)
    return node


def build_master_arch_material(default_texs: Dict[str, Any]) -> Any:
    """
    Build M_Arch_Master with:
      - 4K PBR maps (Albedo+TintLerp, Normal, Roughness, AO, Metallic dual-mode)
      - Localized world-space Wet Puddle Mask (PuddleStrength, enabled on MI_Floor_TerrazzoWorn only)
      - Scalar-controlled Fresnel grazing rim sheen (exp=4.5 -> Specular boost + subtle cool-teal glint)
    """
    mel = unreal.MaterialEditingLibrary
    mat = get_or_create_asset(
        "M_Arch_Master",
        MAT_MASTER_DIR,
        unreal.Material,
        unreal.MaterialFactoryNew(),
    )
    mel.delete_all_material_expressions(mat)
    safe_set_prop(mat, "blend_mode", unreal.BlendMode.BLEND_OPAQUE)
    safe_set_prop(mat, "shading_model", unreal.MaterialShadingModel.MSM_DEFAULT_LIT)

    mst = unreal.MaterialSamplerType

    # --- UV Tiling (independent U, V) ---
    uv_coord = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -1500, 0)
    uv_u = create_scalar_param(mat, "UV_Tiling_U", 1.0, -1500, 120)
    uv_v = create_scalar_param(mat, "UV_Tiling_V", 1.0, -1500, 220)
    uv_append = mel.create_material_expression(mat, unreal.MaterialExpressionAppendVector, -1300, 150)
    mel.connect_material_expressions(uv_u, "", uv_append, "A")
    mel.connect_material_expressions(uv_v, "", uv_append, "B")
    uv_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -1120, 40)
    mel.connect_material_expressions(uv_coord, "", uv_mul, "A")
    mel.connect_material_expressions(uv_append, "", uv_mul, "B")

    # --- Texture Samplers ---
    tex_albedo = create_tex_param(mat, "AlbedoTex", default_texs.get("albedo"), mst.SAMPLERTYPE_COLOR, -900, -320)
    tex_normal = create_tex_param(mat, "NormalTex", default_texs.get("normal"), mst.SAMPLERTYPE_NORMAL, -900, 0)
    tex_rough = create_tex_param(mat, "RoughnessTex", default_texs.get("roughness"), mst.SAMPLERTYPE_MASKS, -900, 300)
    tex_ao = create_tex_param(mat, "AOTex", default_texs.get("ao"), mst.SAMPLERTYPE_MASKS, -900, 600)
    tex_metal = create_tex_param(mat, "MetallicTex", default_texs.get("metallic"), mst.SAMPLERTYPE_MASKS, -900, 900)

    for sampler in (tex_albedo, tex_normal, tex_rough, tex_ao, tex_metal):
        mel.connect_material_expressions(uv_mul, "", sampler, "UVs")

    # --- Localized World-Space Wet Puddle Mask (Static-switched OFF by default -> saves ~120 ALU/px on >92% of pixels!) ---
    # Only MI_Floor_TerrazzoWorn & MI_Floor_TerrazzoWetPuddle flip bUseWetPuddle=True; all walls/ceilings/props compile out Noise!
    use_wet_puddle = mel.create_material_expression(mat, unreal.MaterialExpressionStaticBoolParameter, -1420, 1080)
    safe_set_prop(use_wet_puddle, "parameter_name", "bUseWetPuddle")
    safe_set_prop(use_wet_puddle, "default_value", False)

    world_pos = mel.create_material_expression(mat, unreal.MaterialExpressionWorldPosition, -1420, 1180)
    puddle_scale = create_scalar_param(mat, "PuddleScale", 0.0020, -1420, 1300)
    puddle_pos = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -1200, 1200)
    mel.connect_material_expressions(world_pos, "", puddle_pos, "A")
    mel.connect_material_expressions(puddle_scale, "", puddle_pos, "B")

    noise_node = mel.create_material_expression(mat, unreal.MaterialExpressionNoise, -980, 1200)
    safe_set_prop(noise_node, "scale", 1.0)
    safe_set_prop(noise_node, "levels", 3)
    safe_set_prop(noise_node, "turbulence", False)
    safe_set_prop(noise_node, "output_min", 0.0)
    safe_set_prop(noise_node, "output_max", 1.0)
    if hasattr(unreal, "NoiseFunction") and hasattr(unreal.NoiseFunction, "NOISEFUNCTION_GRADIENT_TEX3D"):
        safe_set_prop(noise_node, "noise_function", unreal.NoiseFunction.NOISEFUNCTION_GRADIENT_TEX3D)
    mel.connect_material_expressions(puddle_pos, "", noise_node, "Position")

    puddle_bias = create_scalar_param(mat, "PuddleBias", -0.52, -980, 1360)
    puddle_add = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, -760, 1220)
    mel.connect_material_expressions(noise_node, "", puddle_add, "A")
    mel.connect_material_expressions(puddle_bias, "", puddle_add, "B")

    puddle_contrast = create_scalar_param(mat, "PuddleContrast", 10.0, -760, 1360)
    puddle_mul_c = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -580, 1220)
    mel.connect_material_expressions(puddle_add, "", puddle_mul_c, "A")
    mel.connect_material_expressions(puddle_contrast, "", puddle_mul_c, "B")

    puddle_sat = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, -420, 1220)
    mel.connect_material_expressions(puddle_mul_c, "", puddle_sat, "")

    puddle_strength = create_scalar_param(mat, "PuddleStrength", 0.0, -420, 1360)
    wet_mask = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -240, 1220)
    mel.connect_material_expressions(puddle_sat, "", wet_mask, "A")
    mel.connect_material_expressions(puddle_strength, "", wet_mask, "B")

    # --- Base Color: Lerp(Albedo, Albedo * BaseColorTint, TintStrength) + Static-Switched Wet Puddle Darkening ---
    base_tint = create_vector_param(mat, "BaseColorTint", (1.0, 1.0, 1.0, 1.0), -640, -520)
    tint_strength = create_scalar_param(mat, "TintStrength", 0.5, -640, -340)
    albedo_tinted = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -440, -420)
    mel.connect_material_expressions(tex_albedo, "RGB", albedo_tinted, "A")
    mel.connect_material_expressions(base_tint, "RGB", albedo_tinted, "B")

    dry_albedo = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -240, -360)
    mel.connect_material_expressions(tex_albedo, "RGB", dry_albedo, "A")
    mel.connect_material_expressions(albedo_tinted, "", dry_albedo, "B")
    mel.connect_material_expressions(tint_strength, "", dry_albedo, "Alpha")

    wet_darken = create_scalar_param(mat, "WetAlbedoDarken", 0.62, -240, -180)
    wet_albedo = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -60, -280)
    mel.connect_material_expressions(dry_albedo, "", wet_albedo, "A")
    mel.connect_material_expressions(wet_darken, "", wet_albedo, "B")

    wet_lerp_albedo = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, 120, -320)
    mel.connect_material_expressions(dry_albedo, "", wet_lerp_albedo, "A")
    mel.connect_material_expressions(wet_albedo, "", wet_lerp_albedo, "B")
    mel.connect_material_expressions(wet_mask, "", wet_lerp_albedo, "Alpha")

    final_albedo = mel.create_material_expression(mat, unreal.MaterialExpressionStaticSwitch, 280, -320)
    safe_set_prop(final_albedo, "default_value", False)
    mel.connect_material_expressions(wet_lerp_albedo, "", final_albedo, "True")
    mel.connect_material_expressions(dry_albedo, "", final_albedo, "False")
    mel.connect_material_expressions(use_wet_puddle, "", final_albedo, "Value")
    mel.connect_material_property(final_albedo, "", unreal.MaterialProperty.MP_BASE_COLOR)

    # --- Normal: Lerp(Flat(0,0,1), NormalTex, NormalStrength) -> Static-Switched Wet Puddle Normal ---
    flat_normal = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -600, -80)
    safe_set_prop(flat_normal, "constant", unreal.LinearColor(0.0, 0.0, 1.0, 1.0))
    norm_strength = create_scalar_param(mat, "NormalStrength", 1.0, -600, 100)
    dry_normal = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -340, 0)
    mel.connect_material_expressions(flat_normal, "", dry_normal, "A")
    mel.connect_material_expressions(tex_normal, "RGB", dry_normal, "B")
    mel.connect_material_expressions(norm_strength, "", dry_normal, "Alpha")

    wet_norm_factor = create_scalar_param(mat, "WetNormalFlatten", 0.94, -220, 140)
    wet_norm_alpha = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -60, 100)
    mel.connect_material_expressions(wet_mask, "", wet_norm_alpha, "A")
    mel.connect_material_expressions(wet_norm_factor, "", wet_norm_alpha, "B")

    wet_lerp_normal = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, 120, 0)
    mel.connect_material_expressions(dry_normal, "", wet_lerp_normal, "A")
    mel.connect_material_expressions(flat_normal, "", wet_lerp_normal, "B")
    mel.connect_material_expressions(wet_norm_alpha, "", wet_lerp_normal, "Alpha")

    final_normal = mel.create_material_expression(mat, unreal.MaterialExpressionStaticSwitch, 280, 0)
    safe_set_prop(final_normal, "default_value", False)
    mel.connect_material_expressions(wet_lerp_normal, "", final_normal, "True")
    mel.connect_material_expressions(dry_normal, "", final_normal, "False")
    mel.connect_material_expressions(use_wet_puddle, "", final_normal, "Value")
    mel.connect_material_property(final_normal, "", unreal.MaterialProperty.MP_NORMAL)

    # --- Roughness: Saturate(RoughTex.R * RoughnessMult + RoughnessAdd) -> Static-Switched Wet Puddle ---
    rough_mult = create_scalar_param(mat, "RoughnessMult", 1.0, -640, 380)
    rough_add = create_scalar_param(mat, "RoughnessAdd", 0.0, -480, 460)
    rough_m = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -480, 310)
    mel.connect_material_expressions(tex_rough, "R", rough_m, "A")
    mel.connect_material_expressions(rough_mult, "", rough_m, "B")
    rough_a = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, -300, 340)
    mel.connect_material_expressions(rough_m, "", rough_a, "A")
    mel.connect_material_expressions(rough_add, "", rough_a, "B")
    dry_rough = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, -140, 340)
    mel.connect_material_expressions(rough_a, "", dry_rough, "")

    wet_rough = create_scalar_param(mat, "WetRoughness", 0.025, -140, 440)
    wet_lerp_rough = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, 120, 340)
    mel.connect_material_expressions(dry_rough, "", wet_lerp_rough, "A")
    mel.connect_material_expressions(wet_rough, "", wet_lerp_rough, "B")
    mel.connect_material_expressions(wet_mask, "", wet_lerp_rough, "Alpha")

    final_rough = mel.create_material_expression(mat, unreal.MaterialExpressionStaticSwitch, 280, 340)
    safe_set_prop(final_rough, "default_value", False)
    mel.connect_material_expressions(wet_lerp_rough, "", final_rough, "True")
    mel.connect_material_expressions(dry_rough, "", final_rough, "False")
    mel.connect_material_expressions(use_wet_puddle, "", final_rough, "Value")
    mel.connect_material_property(final_rough, "", unreal.MaterialProperty.MP_ROUGHNESS)

    # --- Ambient Occlusion: Lerp(1.0, AOTex.R, AOStrength) ---
    ao_one = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -560, 560)
    safe_set_prop(ao_one, "r", 1.0)
    ao_str = create_scalar_param(mat, "AOStrength", 0.85, -560, 680)
    final_ao = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -240, 600)
    mel.connect_material_expressions(ao_one, "", final_ao, "A")
    mel.connect_material_expressions(tex_ao, "R", final_ao, "B")
    mel.connect_material_expressions(ao_str, "", final_ao, "Alpha")
    mel.connect_material_property(final_ao, "", unreal.MaterialProperty.MP_AMBIENT_OCCLUSION)

    # --- Metallic: Static-Switched MetallicTex (skips VRAM texture fetch on ~90% dielectric surfaces!) ---
    use_metal_map = create_scalar_param(mat, "UseMetallicMap", 0.0, -640, 960)
    metal_scalar = create_scalar_param(mat, "Metallic", 0.0, -460, 1020)
    metal_tex_m = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -460, 900)
    mel.connect_material_expressions(tex_metal, "R", metal_tex_m, "A")
    mel.connect_material_expressions(use_metal_map, "", metal_tex_m, "B")
    metal_add = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, -260, 930)
    mel.connect_material_expressions(metal_tex_m, "", metal_add, "A")
    mel.connect_material_expressions(metal_scalar, "", metal_add, "B")
    metal_mapped = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, -80, 930)
    mel.connect_material_expressions(metal_add, "", metal_mapped, "")
    metal_scalar_sat = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, -80, 1030)
    mel.connect_material_expressions(metal_scalar, "", metal_scalar_sat, "")

    final_metal = mel.create_material_expression(mat, unreal.MaterialExpressionStaticSwitchParameter, 120, 950)
    safe_set_prop(final_metal, "parameter_name", "bUseMetallicMap")
    safe_set_prop(final_metal, "default_value", False)
    mel.connect_material_expressions(metal_mapped, "", final_metal, "True")
    mel.connect_material_expressions(metal_scalar_sat, "", final_metal, "False")
    mel.connect_material_property(final_metal, "", unreal.MaterialProperty.MP_METALLIC)

    # --- Fresnel Grazing Rim Sheen (exp=4.5 -> subtle specular boost + whisper cool-teal damp glint) ---
    fresnel_node = mel.create_material_expression(mat, unreal.MaterialExpressionFresnel, -680, 1520)
    safe_set_prop(fresnel_node, "exponent", 4.5)
    safe_set_prop(fresnel_node, "base_reflect_fraction", 0.02)
    rim_intensity = create_scalar_param(mat, "RimIntensity", 0.0, -680, 1660)
    rim_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -460, 1560)
    mel.connect_material_expressions(fresnel_node, "", rim_mul, "A")
    mel.connect_material_expressions(rim_intensity, "", rim_mul, "B")
    rim_sat = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, -300, 1560)
    mel.connect_material_expressions(rim_mul, "", rim_sat, "")

    # Specular boost on grazing silhouettes (0.5 base + up to +0.45 at grazing edge)
    base_spec = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -300, 1440)
    safe_set_prop(base_spec, "r", 0.5)
    spec_gain = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -300, 1680)
    safe_set_prop(spec_gain, "r", 0.45)
    spec_delta = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -140, 1560)
    mel.connect_material_expressions(rim_sat, "", spec_delta, "A")
    mel.connect_material_expressions(spec_gain, "", spec_delta, "B")
    spec_sum = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, 10, 1500)
    mel.connect_material_expressions(base_spec, "", spec_sum, "A")
    mel.connect_material_expressions(spec_delta, "", spec_sum, "B")
    final_spec = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, 140, 1500)
    mel.connect_material_expressions(spec_sum, "", final_spec, "")
    mel.connect_material_property(final_spec, "", unreal.MaterialProperty.MP_SPECULAR)

    # Tiny cool-teal damp grazing edge glint (zero at facing angles -> never lifts dark black levels)
    rim_color = create_vector_param(mat, "RimColor", (0.016, 0.034, 0.044, 1.0), -320, 1800)
    rim_emissive = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, 40, 1720)
    mel.connect_material_expressions(rim_sat, "", rim_emissive, "A")
    mel.connect_material_expressions(rim_color, "RGB", rim_emissive, "B")
    mel.connect_material_property(rim_emissive, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)

    mel.layout_material_expressions(mat)
    _set_material_usage_flags(mat, nanite=True, instanced_static_meshes=True, skeletal_mesh=True)
    _safe_recompile_material(mat)
    asset_save_loaded(mat, only_if_is_dirty=False)
    log_info("Built master material: /Game/Materials/Master/M_Arch_Master (StaticSwitch Puddles/Metallic + Nanite/ISM/SkeletalMesh)")
    return mat


def build_master_paper_subsurface_material(default_texs: Dict[str, Any]) -> Any:
    """
    Build M_Paper_Subsurface (MSM_SUBSURFACE, two-sided) for crimson demolition seal strips
    (MI_Paper_Seal) and opaque paper/cloth props so flashlight & backlit streetlamps transmit warm glow.
    """
    mel = unreal.MaterialEditingLibrary
    mat = get_or_create_asset(
        "M_Paper_Subsurface",
        MAT_MASTER_DIR,
        unreal.Material,
        unreal.MaterialFactoryNew(),
    )
    mel.delete_all_material_expressions(mat)
    safe_set_prop(mat, "blend_mode", unreal.BlendMode.BLEND_OPAQUE)
    safe_set_prop(mat, "shading_model", unreal.MaterialShadingModel.MSM_SUBSURFACE)
    safe_set_prop(mat, "two_sided", True)

    mst = unreal.MaterialSamplerType

    uv_coord = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -1200, 0)
    uv_u = create_scalar_param(mat, "UV_Tiling_U", 1.0, -1200, 120)
    uv_v = create_scalar_param(mat, "UV_Tiling_V", 1.0, -1200, 220)
    uv_app = mel.create_material_expression(mat, unreal.MaterialExpressionAppendVector, -1000, 150)
    mel.connect_material_expressions(uv_u, "", uv_app, "A")
    mel.connect_material_expressions(uv_v, "", uv_app, "B")
    uv_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -840, 40)
    mel.connect_material_expressions(uv_coord, "", uv_mul, "A")
    mel.connect_material_expressions(uv_app, "", uv_mul, "B")

    tex_albedo = create_tex_param(mat, "AlbedoTex", default_texs.get("albedo"), mst.SAMPLERTYPE_COLOR, -640, -240)
    tex_normal = create_tex_param(mat, "NormalTex", default_texs.get("normal"), mst.SAMPLERTYPE_NORMAL, -640, 40)
    tex_rough = create_tex_param(mat, "RoughnessTex", default_texs.get("roughness"), mst.SAMPLERTYPE_MASKS, -640, 320)
    for sampler in (tex_albedo, tex_normal, tex_rough):
        mel.connect_material_expressions(uv_mul, "", sampler, "UVs")

    base_tint = create_vector_param(mat, "BaseColorTint", (0.24, 0.015, 0.012, 1.0), -420, -440)
    tint_str = create_scalar_param(mat, "TintStrength", 0.96, -420, -260)
    albedo_tinted = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -220, -340)
    mel.connect_material_expressions(tex_albedo, "RGB", albedo_tinted, "A")
    mel.connect_material_expressions(base_tint, "RGB", albedo_tinted, "B")

    final_albedo = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -40, -280)
    mel.connect_material_expressions(tex_albedo, "RGB", final_albedo, "A")
    mel.connect_material_expressions(albedo_tinted, "", final_albedo, "B")
    mel.connect_material_expressions(tint_str, "", final_albedo, "Alpha")
    mel.connect_material_property(final_albedo, "", unreal.MaterialProperty.MP_BASE_COLOR)

    flat_n = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -420, -40)
    safe_set_prop(flat_n, "constant", unreal.LinearColor(0.0, 0.0, 1.0, 1.0))
    norm_str = create_scalar_param(mat, "NormalStrength", 0.65, -420, 100)
    final_norm = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -120, 20)
    mel.connect_material_expressions(flat_n, "", final_norm, "A")
    mel.connect_material_expressions(tex_normal, "RGB", final_norm, "B")
    mel.connect_material_expressions(norm_str, "", final_norm, "Alpha")
    mel.connect_material_property(final_norm, "", unreal.MaterialProperty.MP_NORMAL)

    rough_mult = create_scalar_param(mat, "RoughnessMult", 0.92, -420, 380)
    rough_m = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -220, 340)
    mel.connect_material_expressions(tex_rough, "R", rough_m, "A")
    mel.connect_material_expressions(rough_mult, "", rough_m, "B")
    final_rough = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, -40, 340)
    mel.connect_material_expressions(rough_m, "", final_rough, "")
    mel.connect_material_property(final_rough, "", unreal.MaterialProperty.MP_ROUGHNESS)

    # Subsurface warm paper transmission (SubsurfaceColor + Opacity density control)
    sss_color = create_vector_param(mat, "SubsurfaceColor", (0.92, 0.16, 0.08, 1.0), -260, 560)
    sss_str = create_scalar_param(mat, "SubsurfaceStrength", 0.68, -260, 740)
    sss_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -20, 620)
    mel.connect_material_expressions(sss_color, "RGB", sss_mul, "A")
    mel.connect_material_expressions(sss_str, "", sss_mul, "B")
    mel.connect_material_property(sss_mul, "", unreal.MaterialProperty.MP_SUBSURFACE_COLOR)

    sss_opac = create_scalar_param(mat, "SubsurfaceOpacity", 0.38, -20, 780)
    mel.connect_material_property(sss_opac, "", unreal.MaterialProperty.MP_OPACITY)

    mel.layout_material_expressions(mat)
    _set_material_usage_flags(mat, nanite=True, instanced_static_meshes=True)
    _safe_recompile_material(mat)
    asset_save_loaded(mat, only_if_is_dirty=False)
    log_info("Built master material: /Game/Materials/Master/M_Paper_Subsurface (MSM_SUBSURFACE + Nanite/ISM)")
    return mat


def build_master_skin_sss_material(default_texs: Dict[str, Any]) -> Any:
    """
    Build M_Skin_SSS (MSM_SUBSURFACE) for next-gen photoreal skin rendering:
      - Albedo + BaseColorTint Lerp (warm human skin for Chen Mo hands / cold bloodless corpse for Lin Suqiu)
      - DirectX -Y Normal map + NormalStrength
      - Roughness map * RoughnessMult + RoughnessAdd (micro-pore skin sheen without plastic gloss)
      - Optional knuckle/crease AO map (AOStrength)
      - Real MSM_SUBSURFACE SubsurfaceColor * SubsurfaceStrength + SubsurfaceOpacity scatter density
      - Subtle Fresnel grazing damp/moonlight rim (Specular boost + restrained grazing edge glint)
    """
    mel = unreal.MaterialEditingLibrary
    mat = get_or_create_asset(
        "M_Skin_SSS",
        MAT_MASTER_DIR,
        unreal.Material,
        unreal.MaterialFactoryNew(),
    )
    mel.delete_all_material_expressions(mat)
    safe_set_prop(mat, "blend_mode", unreal.BlendMode.BLEND_OPAQUE)
    safe_set_prop(mat, "shading_model", unreal.MaterialShadingModel.MSM_SUBSURFACE)
    safe_set_prop(mat, "two_sided", False)

    mst = unreal.MaterialSamplerType
    tex_albedo = create_tex_param(mat, "AlbedoTex", default_texs.get("albedo"), mst.SAMPLERTYPE_COLOR, -760, -320)
    tex_normal = create_tex_param(mat, "NormalTex", default_texs.get("normal"), mst.SAMPLERTYPE_NORMAL, -760, -20)
    tex_rough = create_tex_param(mat, "RoughnessTex", default_texs.get("roughness"), mst.SAMPLERTYPE_MASKS, -760, 260)
    tex_ao = create_tex_param(mat, "AOTex", default_texs.get("ao") or default_texs.get("roughness"), mst.SAMPLERTYPE_MASKS, -760, 540)

    # BaseColor: Lerp(Albedo, Albedo * BaseColorTint, TintStrength)
    base_tint = create_vector_param(mat, "BaseColorTint", (1.0, 0.96, 0.92, 1.0), -520, -480)
    tint_str = create_scalar_param(mat, "TintStrength", 0.15, -520, -300)
    albedo_tinted = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -300, -380)
    mel.connect_material_expressions(tex_albedo, "RGB", albedo_tinted, "A")
    mel.connect_material_expressions(base_tint, "RGB", albedo_tinted, "B")
    final_albedo = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -80, -320)
    mel.connect_material_expressions(tex_albedo, "RGB", final_albedo, "A")
    mel.connect_material_expressions(albedo_tinted, "", final_albedo, "B")
    mel.connect_material_expressions(tint_str, "", final_albedo, "Alpha")
    mel.connect_material_property(final_albedo, "", unreal.MaterialProperty.MP_BASE_COLOR)

    # Normal: Lerp(Flat(0,0,1), NormalTex, NormalStrength)
    flat_n = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -520, -100)
    safe_set_prop(flat_n, "constant", unreal.LinearColor(0.0, 0.0, 1.0, 1.0))
    norm_str = create_scalar_param(mat, "NormalStrength", 1.0, -520, 60)
    final_norm = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -140, -20)
    mel.connect_material_expressions(flat_n, "", final_norm, "A")
    mel.connect_material_expressions(tex_normal, "RGB", final_norm, "B")
    mel.connect_material_expressions(norm_str, "", final_norm, "Alpha")
    mel.connect_material_property(final_norm, "", unreal.MaterialProperty.MP_NORMAL)

    # Roughness: Saturate(RoughnessTex.R * RoughnessMult + RoughnessAdd)
    rough_mult = create_scalar_param(mat, "RoughnessMult", 0.94, -520, 320)
    rough_add = create_scalar_param(mat, "RoughnessAdd", 0.04, -360, 400)
    rough_m = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -360, 260)
    mel.connect_material_expressions(tex_rough, "R", rough_m, "A")
    mel.connect_material_expressions(rough_mult, "", rough_m, "B")
    rough_a = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, -200, 280)
    mel.connect_material_expressions(rough_m, "", rough_a, "A")
    mel.connect_material_expressions(rough_add, "", rough_a, "B")
    final_rough = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, -40, 280)
    mel.connect_material_expressions(rough_a, "", final_rough, "")
    mel.connect_material_property(final_rough, "", unreal.MaterialProperty.MP_ROUGHNESS)

    # Ambient Occlusion: Lerp(1.0, AOTex.R, AOStrength)
    ao_one = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -520, 500)
    safe_set_prop(ao_one, "r", 1.0)
    ao_str = create_scalar_param(mat, "AOStrength", 0.65, -520, 620)
    final_ao = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -180, 540)
    mel.connect_material_expressions(ao_one, "", final_ao, "A")
    mel.connect_material_expressions(tex_ao, "R", final_ao, "B")
    mel.connect_material_expressions(ao_str, "", final_ao, "Alpha")
    mel.connect_material_property(final_ao, "", unreal.MaterialProperty.MP_AMBIENT_OCCLUSION)

    # Subsurface Scattering: SubsurfaceColor * SubsurfaceStrength + Opacity scatter density
    sss_color = create_vector_param(mat, "SubsurfaceColor", (0.78, 0.28, 0.20, 1.0), -420, 760)
    sss_str = create_scalar_param(mat, "SubsurfaceStrength", 0.36, -420, 940)
    sss_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -140, 820)
    mel.connect_material_expressions(sss_color, "RGB", sss_mul, "A")
    mel.connect_material_expressions(sss_str, "", sss_mul, "B")
    mel.connect_material_property(sss_mul, "", unreal.MaterialProperty.MP_SUBSURFACE_COLOR)

    sss_opac = create_scalar_param(mat, "SubsurfaceOpacity", 0.78, -140, 980)
    mel.connect_material_property(sss_opac, "", unreal.MaterialProperty.MP_OPACITY)

    # Fresnel damp/moonlight grazing rim (exp=4.2 -> Specular sheen + subtle cold/warm silhouette glint)
    fresnel = mel.create_material_expression(mat, unreal.MaterialExpressionFresnel, -680, 1140)
    safe_set_prop(fresnel, "exponent", 4.2)
    safe_set_prop(fresnel, "base_reflect_fraction", 0.025)
    rim_int = create_scalar_param(mat, "RimIntensity", 0.16, -680, 1280)
    rim_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -460, 1180)
    mel.connect_material_expressions(fresnel, "", rim_mul, "A")
    mel.connect_material_expressions(rim_int, "", rim_mul, "B")
    rim_sat = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, -300, 1180)
    mel.connect_material_expressions(rim_mul, "", rim_sat, "")

    base_spec = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -300, 1080)
    safe_set_prop(base_spec, "r", 0.46)
    spec_gain = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -300, 1300)
    safe_set_prop(spec_gain, "r", 0.36)
    spec_delta = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -140, 1180)
    mel.connect_material_expressions(rim_sat, "", spec_delta, "A")
    mel.connect_material_expressions(spec_gain, "", spec_delta, "B")
    spec_sum = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, 10, 1140)
    mel.connect_material_expressions(base_spec, "", spec_sum, "A")
    mel.connect_material_expressions(spec_delta, "", spec_sum, "B")
    final_spec = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, 140, 1140)
    mel.connect_material_expressions(spec_sum, "", final_spec, "")
    mel.connect_material_property(final_spec, "", unreal.MaterialProperty.MP_SPECULAR)

    rim_col = create_vector_param(mat, "RimColor", (0.014, 0.012, 0.010, 1.0), -320, 1420)
    rim_em = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, 40, 1340)
    mel.connect_material_expressions(rim_sat, "", rim_em, "A")
    mel.connect_material_expressions(rim_col, "RGB", rim_em, "B")
    mel.connect_material_property(rim_em, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)

    mel.layout_material_expressions(mat)
    _set_material_usage_flags(mat, nanite=True, instanced_static_meshes=True, skeletal_mesh=True)
    _safe_recompile_material(mat)
    asset_save_loaded(mat, only_if_is_dirty=False)
    log_info("Built master material: /Game/Materials/Master/M_Skin_SSS (MSM_SUBSURFACE + Fresnel Rim + Nanite/ISM/SkeletalMesh)")
    return mat


def build_master_ghost_hair_material(default_texs: Dict[str, Any]) -> Any:
    """
    Build M_Ghost_Hair_Masked (/Game/Materials/Master/M_Ghost_Hair_Masked) for Lin Suqiu's
    layered alpha-card hair on SK_Ghost_LinSuqiu & SM_Ghost_LinSuqiu:
      - BLEND_MASKED, two_sided=True, used_with_skeletal_mesh=True, opacity_mask_clip_value=0.33
      - AlbedoTex (BaseColor * TintColor), AlphaTex.R (grayscale OpacityMask safe under BC compression),
        NormalTex (scaled by NormalStrength), RoughnessTex.R (remapped [RoughnessMin..RoughnessMax])
      - Subtle Fresnel wet cold-cyan/pale rim light so dark ink-black hair stays readable against
        dark 1F/6F corridors without glowing artificially.
    """
    mel = unreal.MaterialEditingLibrary
    mat = get_or_create_asset(
        "M_Ghost_Hair_Masked",
        MAT_MASTER_DIR,
        unreal.Material,
        unreal.MaterialFactoryNew(),
    )
    mel.delete_all_material_expressions(mat)
    safe_set_prop(mat, "blend_mode", unreal.BlendMode.BLEND_MASKED)
    safe_set_prop(mat, "shading_model", unreal.MaterialShadingModel.MSM_DEFAULT_LIT)
    safe_set_prop(mat, "two_sided", True)
    safe_set_prop(mat, "opacity_mask_clip_value", 0.33)

    mst = unreal.MaterialSamplerType
    default_mask_tex = default_texs.get("roughness") or default_texs.get("ao")
    tex_albedo = create_tex_param(mat, "AlbedoTex", default_texs.get("albedo"), mst.SAMPLERTYPE_COLOR, -760, -340)
    tex_alpha = create_tex_param(mat, "AlphaTex", default_mask_tex, mst.SAMPLERTYPE_MASKS, -760, -40)
    tex_normal = create_tex_param(mat, "NormalTex", default_texs.get("normal"), mst.SAMPLERTYPE_NORMAL, -760, 260)
    tex_rough = create_tex_param(mat, "RoughnessTex", default_mask_tex, mst.SAMPLERTYPE_MASKS, -760, 560)

    # BaseColor: AlbedoTex.RGB * TintColor.RGB
    tint_col = create_vector_param(mat, "TintColor", (1.0, 1.0, 1.0, 1.0), -500, -480)
    base_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -240, -360)
    mel.connect_material_expressions(tex_albedo, "RGB", base_mul, "A")
    mel.connect_material_expressions(tint_col, "RGB", base_mul, "B")
    mel.connect_material_property(base_mul, "", unreal.MaterialProperty.MP_BASE_COLOR)

    # OpacityMask: Saturate(AlphaTex.R * AlphaScale) using R channel of grayscale mask texture
    alpha_scale = create_scalar_param(mat, "AlphaScale", 1.0, -500, 40)
    alpha_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -300, -20)
    mel.connect_material_expressions(tex_alpha, "R", alpha_mul, "A")
    mel.connect_material_expressions(alpha_scale, "", alpha_mul, "B")
    alpha_sat = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, -120, -20)
    mel.connect_material_expressions(alpha_mul, "", alpha_sat, "")
    mel.connect_material_property(alpha_sat, "", unreal.MaterialProperty.MP_OPACITY_MASK)

    # Normal: Lerp(Flat(0,0,1), NormalTex.RGB, NormalStrength)
    flat_n = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -500, 200)
    safe_set_prop(flat_n, "constant", unreal.LinearColor(0.0, 0.0, 1.0, 1.0))
    norm_str = create_scalar_param(mat, "NormalStrength", 1.0, -500, 340)
    final_norm = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -180, 260)
    mel.connect_material_expressions(flat_n, "", final_norm, "A")
    mel.connect_material_expressions(tex_normal, "RGB", final_norm, "B")
    mel.connect_material_expressions(norm_str, "", final_norm, "Alpha")
    mel.connect_material_property(final_norm, "", unreal.MaterialProperty.MP_NORMAL)

    # Roughness: Lerp(RoughnessMin, RoughnessMax, Saturate(RoughnessTex.R))
    r_min = create_scalar_param(mat, "RoughnessMin", 0.34, -500, 480)
    r_max = create_scalar_param(mat, "RoughnessMax", 0.56, -500, 580)
    r_sat = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, -500, 680)
    mel.connect_material_expressions(tex_rough, "R", r_sat, "")
    final_rough = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -180, 560)
    mel.connect_material_expressions(r_min, "", final_rough, "A")
    mel.connect_material_expressions(r_max, "", final_rough, "B")
    mel.connect_material_expressions(r_sat, "", final_rough, "Alpha")
    mel.connect_material_property(final_rough, "", unreal.MaterialProperty.MP_ROUGHNESS)

    # Restrained Fresnel wet cold-cyan silhouette rim + low BaseSpecular so hair stays
    # deep obsidian jet-black under direct flashlight (zero ashy grey-brown dielectric blowout!)
    fresnel = mel.create_material_expression(mat, unreal.MaterialExpressionFresnel, -680, 880)
    safe_set_prop(fresnel, "exponent", 5.0)
    safe_set_prop(fresnel, "base_reflect_fraction", 0.012)
    rim_int = create_scalar_param(mat, "RimIntensity", 0.34, -680, 1020)
    rim_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -460, 920)
    mel.connect_material_expressions(fresnel, "", rim_mul, "A")
    mel.connect_material_expressions(rim_int, "", rim_mul, "B")
    rim_sat = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, -300, 920)
    mel.connect_material_expressions(rim_mul, "", rim_sat, "")

    base_spec = create_scalar_param(mat, "BaseSpecular", 0.10, -320, 800)
    spec_gain = create_scalar_param(mat, "SpecularRimGain", 0.08, -320, 1040)
    spec_delta = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -140, 920)
    mel.connect_material_expressions(rim_sat, "", spec_delta, "A")
    mel.connect_material_expressions(spec_gain, "", spec_delta, "B")
    spec_sum = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, 10, 880)
    mel.connect_material_expressions(base_spec, "", spec_sum, "A")
    mel.connect_material_expressions(spec_delta, "", spec_sum, "B")
    final_spec = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, 140, 880)
    mel.connect_material_expressions(spec_sum, "", final_spec, "")
    mel.connect_material_property(final_spec, "", unreal.MaterialProperty.MP_SPECULAR)

    rim_col = create_vector_param(mat, "RimColor", (0.016, 0.032, 0.048, 1.0), -320, 1140)
    rim_em = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, 40, 1060)
    mel.connect_material_expressions(rim_sat, "", rim_em, "A")
    mel.connect_material_expressions(rim_col, "RGB", rim_em, "B")
    mel.connect_material_property(rim_em, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)

    mel.layout_material_expressions(mat)
    _set_material_usage_flags(mat, nanite=True, instanced_static_meshes=True, skeletal_mesh=True)
    _safe_recompile_material(mat)
    asset_save_loaded(mat, only_if_is_dirty=False)
    log_info("Built master material: /Game/Materials/Master/M_Ghost_Hair_Masked (BLEND_MASKED + TwoSided + Wet Rim + SkeletalMesh)")
    return mat


def build_master_paper_card_material(default_tex: Any) -> Any:
    """
    Build M_Paper_Subsurface_Card (BLEND_MASKED + MSM_TWO_SIDED_FOLIAGE) for thin yellowed Chinese
    wall notices, faded Spring Festival couplets & upside-down Fu cards with real backlit paper glow.
    """
    mel = unreal.MaterialEditingLibrary
    mat = get_or_create_asset(
        "M_Paper_Subsurface_Card",
        MAT_MASTER_DIR,
        unreal.Material,
        unreal.MaterialFactoryNew(),
    )
    mel.delete_all_material_expressions(mat)
    safe_set_prop(mat, "blend_mode", unreal.BlendMode.BLEND_MASKED)
    safe_set_prop(mat, "shading_model", unreal.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE)
    safe_set_prop(mat, "two_sided", True)
    safe_set_prop(mat, "opacity_mask_clip_value", 0.35)

    mst = unreal.MaterialSamplerType
    tex_albedo = create_tex_param(mat, "PaperAlbedo", default_tex, mst.SAMPLERTYPE_COLOR, -640, -120)
    paper_tint = create_vector_param(mat, "PaperTint", (0.86, 0.84, 0.80, 1.0), -640, 140)
    paper_rough = create_scalar_param(mat, "PaperRoughness", 0.84, -420, 320)

    col_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -280, -80)
    mel.connect_material_expressions(tex_albedo, "RGB", col_mul, "A")
    mel.connect_material_expressions(paper_tint, "RGB", col_mul, "B")

    sss_tint = create_vector_param(mat, "SubsurfaceTint", (0.95, 0.72, 0.42, 1.0), -420, 480)
    sss_str = create_scalar_param(mat, "SubsurfaceStrength", 0.45, -420, 660)
    sss_col = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -180, 440)
    mel.connect_material_expressions(col_mul, "", sss_col, "A")
    mel.connect_material_expressions(sss_tint, "RGB", sss_col, "B")
    sss_final = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, 20, 500)
    mel.connect_material_expressions(sss_col, "", sss_final, "A")
    mel.connect_material_expressions(sss_str, "", sss_final, "B")

    mel.connect_material_property(col_mul, "", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(tex_albedo, "A", unreal.MaterialProperty.MP_OPACITY_MASK)
    mel.connect_material_property(paper_rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.connect_material_property(sss_final, "", unreal.MaterialProperty.MP_SUBSURFACE_COLOR)

    mel.layout_material_expressions(mat)
    _set_material_usage_flags(mat, nanite=True, instanced_static_meshes=True)
    _safe_recompile_material(mat)
    asset_save_loaded(mat, only_if_is_dirty=False)
    log_info("Built master material: /Game/Materials/Master/M_Paper_Subsurface_Card (MSM_TWO_SIDED_FOLIAGE + Nanite/ISM)")
    return mat


def build_master_enamel_card_material(default_tex: Any) -> Any:
    """Build M_Enamel_Plaque_Card (BLEND_MASKED glossy baked enamel) for 1999 door number plaques (101-104)."""
    mel = unreal.MaterialEditingLibrary
    mat = get_or_create_asset(
        "M_Enamel_Plaque_Card",
        MAT_MASTER_DIR,
        unreal.Material,
        unreal.MaterialFactoryNew(),
    )
    mel.delete_all_material_expressions(mat)
    safe_set_prop(mat, "blend_mode", unreal.BlendMode.BLEND_MASKED)
    safe_set_prop(mat, "shading_model", unreal.MaterialShadingModel.MSM_DEFAULT_LIT)
    safe_set_prop(mat, "two_sided", True)
    safe_set_prop(mat, "opacity_mask_clip_value", 0.35)

    mst = unreal.MaterialSamplerType
    tex_albedo = create_tex_param(mat, "PlaqueAlbedo", default_tex, mst.SAMPLERTYPE_COLOR, -620, -120)
    plaque_tint = create_vector_param(mat, "PlaqueTint", (0.82, 0.82, 0.80, 1.0), -620, 120)
    plaque_rough = create_scalar_param(mat, "PlaqueRoughness", 0.24, -400, 300)
    plaque_metal = create_scalar_param(mat, "PlaqueMetallic", 0.18, -400, 400)

    col_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -240, -80)
    mel.connect_material_expressions(tex_albedo, "RGB", col_mul, "A")
    mel.connect_material_expressions(plaque_tint, "RGB", col_mul, "B")

    mel.connect_material_property(col_mul, "", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(tex_albedo, "A", unreal.MaterialProperty.MP_OPACITY_MASK)
    mel.connect_material_property(plaque_rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.connect_material_property(plaque_metal, "", unreal.MaterialProperty.MP_METALLIC)

    mel.layout_material_expressions(mat)
    _set_material_usage_flags(mat, nanite=True, instanced_static_meshes=True)
    _safe_recompile_material(mat)
    asset_save_loaded(mat, only_if_is_dirty=False)
    log_info("Built master material: /Game/Materials/Master/M_Enamel_Plaque_Card (Nanite/ISM)")
    return mat


def _build_flicker_wave_graph(mat: Any, mel: Any, x0: int = -1100, y0: int = 0) -> Any:
    """Construct a deterministic multi-frequency dying-ballast flicker wave clamped to [0.22, 1.0]."""
    time_node = mel.create_material_expression(mat, unreal.MaterialExpressionTime, x0, y0)

    def _sine_term(freq: float, amp: float, y_off: int) -> Any:
        c_freq = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, x0 + 160, y_off + 60)
        safe_set_prop(c_freq, "r", freq)
        mul_t = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, x0 + 320, y_off)
        mel.connect_material_expressions(time_node, "", mul_t, "A")
        mel.connect_material_expressions(c_freq, "", mul_t, "B")
        sin_n = mel.create_material_expression(mat, unreal.MaterialExpressionSine, x0 + 480, y_off)
        mel.connect_material_expressions(mul_t, "", sin_n, "")
        c_amp = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, x0 + 480, y_off + 80)
        safe_set_prop(c_amp, "r", amp)
        mul_a = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, x0 + 640, y_off)
        mel.connect_material_expressions(sin_n, "", mul_a, "A")
        mel.connect_material_expressions(c_amp, "", mul_a, "B")
        return mul_a

    s1 = _sine_term(0.45, 0.20, y0 - 160)
    s2 = _sine_term(2.35, 0.18, y0)
    s3 = _sine_term(7.80, 0.26, y0 + 160)

    add12 = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, x0 + 820, y0 - 80)
    mel.connect_material_expressions(s1, "", add12, "A")
    mel.connect_material_expressions(s2, "", add12, "B")

    add123 = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, x0 + 960, y0)
    mel.connect_material_expressions(add12, "", add123, "A")
    mel.connect_material_expressions(s3, "", add123, "B")

    bias = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, x0 + 960, y0 + 140)
    safe_set_prop(bias, "r", 0.84)
    wave_raw = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, x0 + 1120, y0 + 40)
    mel.connect_material_expressions(add123, "", wave_raw, "A")
    mel.connect_material_expressions(bias, "", wave_raw, "B")

    clamp_node = mel.create_material_expression(mat, unreal.MaterialExpressionClamp, x0 + 1280, y0 + 40)
    safe_set_prop(clamp_node, "min_default", 0.22)
    safe_set_prop(clamp_node, "max_default", 1.0)
    mel.connect_material_expressions(wave_raw, "", clamp_node, "")
    return clamp_node


def build_master_flicker_light_function() -> Any:
    """Build M_LightFunction_Flicker (MD_LIGHT_FUNCTION) for live dying-fluorescent PIE flicker."""
    mel = unreal.MaterialEditingLibrary
    mat = get_or_create_asset(
        "M_LightFunction_Flicker",
        MAT_MASTER_DIR,
        unreal.Material,
        unreal.MaterialFactoryNew(),
    )
    mel.delete_all_material_expressions(mat)
    safe_set_prop(mat, "material_domain", unreal.MaterialDomain.MD_LIGHT_FUNCTION)

    wave = _build_flicker_wave_graph(mat, mel, x0=-1400, y0=0)
    mel.connect_material_property(wave, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)

    mel.layout_material_expressions(mat)
    _safe_recompile_material(mat)
    asset_save_loaded(mat, only_if_is_dirty=False)
    log_info("Built light function material: /Game/Materials/Master/M_LightFunction_Flicker")
    return mat


MPC_CORRIDOR_LIGHTING_NAME = "MPC_CorridorLighting"


def ensure_corridor_lighting_mpc() -> Any:
    """
    Create or load /Game/Materials/Master/MPC_CorridorLighting with:
      - Scalar 'CeilingEmissiveMult' (default 1.0): global corridor dim/blackout sync
      - Vector 'GhostProxFlicker' (default (0, 0, -99999, 0)): RGB = GhostWorldLoc.XYZ, A = active_strength (0..1)
        for zero-draw-call HISM-safe GPU proximity ceiling bulb flicker.
    """
    ensure_dir(MAT_MASTER_DIR)
    mpc_path = f"{MAT_MASTER_DIR}/{MPC_CORRIDOR_LIGHTING_NAME}"
    mpc = asset_load(mpc_path) if asset_exists(mpc_path) else None
    if mpc is None:
        mpc = get_or_create_asset(
            MPC_CORRIDOR_LIGHTING_NAME,
            MAT_MASTER_DIR,
            unreal.MaterialParameterCollection,
            unreal.MaterialParameterCollectionFactoryNew(),
        )
    if mpc is not None:
        dirty = False
        existing_scalars = list(safe_get_prop(mpc, "scalar_parameters") or [])
        has_scalar = any(
            str(safe_get_prop(sp_ex, "parameter_name") or "") == "CeilingEmissiveMult"
            for sp_ex in existing_scalars
        )
        if not has_scalar:
            sp = unreal.CollectionScalarParameter()
            safe_set_prop(sp, "parameter_name", "CeilingEmissiveMult")
            safe_set_prop(sp, "default_value", 1.0)
            existing_scalars.append(sp)
            safe_set_prop(mpc, "scalar_parameters", existing_scalars)
            dirty = True

        existing_vecs = list(safe_get_prop(mpc, "vector_parameters") or [])
        has_vec = any(
            str(safe_get_prop(vp_ex, "parameter_name") or "") == "GhostProxFlicker"
            for vp_ex in existing_vecs
        )
        if not has_vec:
            vp = unreal.CollectionVectorParameter()
            safe_set_prop(vp, "parameter_name", "GhostProxFlicker")
            safe_set_prop(vp, "default_value", unreal.LinearColor(0.0, 0.0, -99999.0, 0.0))
            existing_vecs.append(vp)
            safe_set_prop(mpc, "vector_parameters", existing_vecs)
            dirty = True

        if dirty:
            if hasattr(mpc, "post_edit_change"):
                try:
                    mpc.post_edit_change()
                except Exception:
                    pass
            asset_save_loaded(mpc, only_if_is_dirty=False)
            log_info(
                f"Updated MaterialParameterCollection: {mpc_path} (CeilingEmissiveMult=1.0, GhostProxFlicker=(0,0,-99999,0))"
            )
    return mpc


def _wire_ceiling_power_gate(mat: Any, mel: Any, em_node: Any, mpc: Any, x0: int = -120, y0: int = 160) -> Any:
    """
    Gate emissive by UseCeilingPower (default 0.0 so LEDs/flashlight lens stay unaffected):
      - Global corridor power via MPC_CorridorLighting.CeilingEmissiveMult
      - Zero-draw-call HISM-safe GPU proximity flicker via MPC_CorridorLighting.GhostProxFlicker:
          dist = length(AbsoluteWorldPosition.XY - GhostProxFlicker.RG)
          prox = saturate(1.0 - dist / 420.0) * saturate(GhostProxFlicker.A)
          phase = dot(floor((AbsoluteWorldPosition.XY + (80,80)) / 160.0), (12.9898, 78.233))
          wave = sin(t*19.3 + ph) * sin(t*43.7 + ph*1.7) + sin(t*7.9 + ph*0.6)
          chase (A > 0.85) dips sharper [0.08..1.12]; patrol dips milder [0.25..1.05]
          prox_mult = lerp(1.0, wave_dip, prox)
        When GhostProxFlicker.A == 0 or dist >= 420, prox_mult == 1.0 (100% identical to before).
    """
    if mpc is None:
        return em_node

    def _const(val: float, cx: int, cy: int) -> Any:
        n = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, cx, cy)
        safe_set_prop(n, "r", float(val))
        return n

    def _mask(src: Any, r: bool, g: bool, b: bool, a: bool, cx: int, cy: int) -> Any:
        m = mel.create_material_expression(mat, unreal.MaterialExpressionComponentMask, cx, cy)
        safe_set_prop(m, "r", r)
        safe_set_prop(m, "g", g)
        safe_set_prop(m, "b", b)
        safe_set_prop(m, "a", a)
        mel.connect_material_expressions(src, "", m, "")
        return m

    def _rad_sine(in_expr: Any, cx: int, cy: int) -> Any:
        sn = mel.create_material_expression(mat, unreal.MaterialExpressionSine, cx, cy)
        # UE MaterialExpressionSine defaults to period=1.0 (2*pi*x); set 2*pi so input is standard radians.
        safe_set_prop(sn, "period", 2.0 * math.pi)
        mel.connect_material_expressions(in_expr, "", sn, "")
        return sn

    # 1) Global corridor power multiplier (CeilingEmissiveMult)
    cp_ceil = mel.create_material_expression(mat, unreal.MaterialExpressionCollectionParameter, x0 - 260, y0 + 20)
    safe_set_prop(cp_ceil, "collection", mpc)
    safe_set_prop(cp_ceil, "parameter_name", "CeilingEmissiveMult")
    if hasattr(cp_ceil, "post_edit_change"):
        try:
            cp_ceil.post_edit_change()
        except Exception:
            pass

    # 2) Ghost proximity vector parameter (RGB = GhostWorldLoc.XYZ, A = active_strength 0..1)
    py = y0 + 320
    cp_ghost = mel.create_material_expression(mat, unreal.MaterialExpressionCollectionParameter, x0 - 1500, py + 120)
    safe_set_prop(cp_ghost, "collection", mpc)
    safe_set_prop(cp_ghost, "parameter_name", "GhostProxFlicker")
    if hasattr(cp_ghost, "post_edit_change"):
        try:
            cp_ghost.post_edit_change()
        except Exception:
            pass

    world_pos = mel.create_material_expression(mat, unreal.MaterialExpressionWorldPosition, x0 - 1500, py - 40)
    wp_xy = _mask(world_pos, True, True, False, False, x0 - 1320, py - 40)
    ghost_xy = _mask(cp_ghost, True, True, False, False, x0 - 1320, py + 100)
    ghost_a_raw = _mask(cp_ghost, False, False, False, True, x0 - 1320, py + 220)
    ghost_a = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, x0 - 1160, py + 220)
    mel.connect_material_expressions(ghost_a_raw, "", ghost_a, "")

    # 2D horizontal distance dist = sqrt(dx^2 + dy^2 + 1e-4)
    delta_xy = mel.create_material_expression(mat, unreal.MaterialExpressionSubtract, x0 - 1140, py + 20)
    mel.connect_material_expressions(wp_xy, "", delta_xy, "A")
    mel.connect_material_expressions(ghost_xy, "", delta_xy, "B")
    delta_sq = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, x0 - 1000, py + 20)
    mel.connect_material_expressions(delta_xy, "", delta_sq, "A")
    mel.connect_material_expressions(delta_xy, "", delta_sq, "B")
    dx2 = _mask(delta_sq, True, False, False, False, x0 - 860, py - 10)
    dy2 = _mask(delta_sq, False, True, False, False, x0 - 860, py + 70)
    dist_sq = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, x0 - 720, py + 20)
    mel.connect_material_expressions(dx2, "", dist_sq, "A")
    mel.connect_material_expressions(dy2, "", dist_sq, "B")
    dist_sq_safe = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, x0 - 580, py + 20)
    mel.connect_material_expressions(dist_sq, "", dist_sq_safe, "A")
    mel.connect_material_expressions(_const(0.0001, x0 - 720, py + 110), "", dist_sq_safe, "B")
    dist_node = mel.create_material_expression(mat, unreal.MaterialExpressionSquareRoot, x0 - 440, py + 20)
    mel.connect_material_expressions(dist_sq_safe, "", dist_node, "")

    # prox = saturate(1.0 - dist / 420.0) * saturate(GhostProxFlicker.A)
    dist_norm = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, x0 - 300, py + 20)
    mel.connect_material_expressions(dist_node, "", dist_norm, "A")
    mel.connect_material_expressions(_const(1.0 / 420.0, x0 - 440, py + 110), "", dist_norm, "B")
    dist_inv = mel.create_material_expression(mat, unreal.MaterialExpressionOneMinus, x0 - 160, py + 20)
    mel.connect_material_expressions(dist_norm, "", dist_inv, "")
    dist_falloff = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, x0 - 40, py + 20)
    mel.connect_material_expressions(dist_inv, "", dist_falloff, "")
    prox = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, x0 + 100, py + 60)
    mel.connect_material_expressions(dist_falloff, "", prox, "A")
    mel.connect_material_expressions(ghost_a, "", prox, "B")

    # 3) Quantized per-fixture phase offset (half-cell biased 160cm grid aligns cleanly with 320cm corridor bays & 114cm tubes)
    wy = py + 360
    cell_bias = mel.create_material_expression(mat, unreal.MaterialExpressionConstant2Vector, x0 - 1500, wy)
    safe_set_prop(cell_bias, "r", 80.0)
    safe_set_prop(cell_bias, "g", 80.0)
    wp_biased = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, x0 - 1320, wy)
    mel.connect_material_expressions(wp_xy, "", wp_biased, "A")
    mel.connect_material_expressions(cell_bias, "", wp_biased, "B")
    wp_cell_f = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, x0 - 1180, wy)
    mel.connect_material_expressions(wp_biased, "", wp_cell_f, "A")
    mel.connect_material_expressions(_const(1.0 / 160.0, x0 - 1320, wy + 90), "", wp_cell_f, "B")
    wp_cell = mel.create_material_expression(mat, unreal.MaterialExpressionFloor, x0 - 1040, wy)
    mel.connect_material_expressions(wp_cell_f, "", wp_cell, "")
    cell_x = _mask(wp_cell, True, False, False, False, x0 - 900, wy - 40)
    cell_y = _mask(wp_cell, False, True, False, False, x0 - 900, wy + 50)
    ph_x = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, x0 - 740, wy - 40)
    mel.connect_material_expressions(cell_x, "", ph_x, "A")
    mel.connect_material_expressions(_const(12.9898, x0 - 900, wy - 120), "", ph_x, "B")
    ph_y = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, x0 - 740, wy + 50)
    mel.connect_material_expressions(cell_y, "", ph_y, "A")
    mel.connect_material_expressions(_const(78.233, x0 - 900, wy + 130), "", ph_y, "B")
    ph = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, x0 - 580, wy)
    mel.connect_material_expressions(ph_x, "", ph, "A")
    mel.connect_material_expressions(ph_y, "", ph, "B")

    # 4) Multi-frequency irregular flicker wave: sin(t*19.3 + ph) * sin(t*43.7 + ph*1.7) + sin(t*7.9 + ph*0.6)
    t_node = mel.create_material_expression(mat, unreal.MaterialExpressionTime, x0 - 1040, wy + 240)

    def _wave_term(t_freq: float, ph_scale: float, ty: int) -> Any:
        tm = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, x0 - 740, ty)
        mel.connect_material_expressions(t_node, "", tm, "A")
        mel.connect_material_expressions(_const(t_freq, x0 - 900, ty + 50), "", tm, "B")
        if abs(ph_scale - 1.0) > 1e-4:
            pm = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, x0 - 580, ty + 60)
            mel.connect_material_expressions(ph, "", pm, "A")
            mel.connect_material_expressions(_const(ph_scale, x0 - 740, ty + 90), "", pm, "B")
        else:
            pm = ph
        arg = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, x0 - 420, ty)
        mel.connect_material_expressions(tm, "", arg, "A")
        mel.connect_material_expressions(pm, "", arg, "B")
        return _rad_sine(arg, x0 - 280, ty)

    s_a = _wave_term(19.3, 1.0, wy + 180)
    s_b = _wave_term(43.7, 1.7, wy + 310)
    s_c = _wave_term(7.9, 0.6, wy + 440)

    s_ab = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, x0 - 120, wy + 240)
    mel.connect_material_expressions(s_a, "", s_ab, "A")
    mel.connect_material_expressions(s_b, "", s_ab, "B")
    wave_raw = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, x0 + 20, wy + 300)
    mel.connect_material_expressions(s_ab, "", wave_raw, "A")
    mel.connect_material_expressions(s_c, "", wave_raw, "B")

    # Normalize wave_raw [-2..+2] -> wave_norm [0..1]
    w_scale = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, x0 + 160, wy + 300)
    mel.connect_material_expressions(wave_raw, "", w_scale, "A")
    mel.connect_material_expressions(_const(0.28, x0 + 20, wy + 390), "", w_scale, "B")
    w_bias = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, x0 + 300, wy + 300)
    mel.connect_material_expressions(w_scale, "", w_bias, "A")
    mel.connect_material_expressions(_const(0.50, x0 + 160, wy + 390), "", w_bias, "B")
    wave_norm = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, x0 + 440, wy + 300)
    mel.connect_material_expressions(w_bias, "", wave_norm, "")

    # 5) Remap wave_norm to patrol [0.25..1.05] vs chase (A > 0.85) [0.08..1.12]
    chase_sub = mel.create_material_expression(mat, unreal.MaterialExpressionSubtract, x0 - 80, py + 240)
    mel.connect_material_expressions(ghost_a, "", chase_sub, "A")
    mel.connect_material_expressions(_const(0.82, x0 - 220, py + 290), "", chase_sub, "B")
    chase_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, x0 + 60, py + 240)
    mel.connect_material_expressions(chase_sub, "", chase_mul, "A")
    mel.connect_material_expressions(_const(12.0, x0 - 80, py + 310), "", chase_mul, "B")
    chase_t = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, x0 + 200, py + 240)
    mel.connect_material_expressions(chase_mul, "", chase_t, "")

    dip_min = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, x0 + 360, py + 170)
    mel.connect_material_expressions(_const(0.25, x0 + 200, py + 140), "", dip_min, "A")
    mel.connect_material_expressions(_const(0.08, x0 + 200, py + 200), "", dip_min, "B")
    mel.connect_material_expressions(chase_t, "", dip_min, "Alpha")

    dip_max = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, x0 + 360, py + 290)
    mel.connect_material_expressions(_const(1.05, x0 + 200, py + 280), "", dip_max, "A")
    mel.connect_material_expressions(_const(1.12, x0 + 200, py + 340), "", dip_max, "B")
    mel.connect_material_expressions(chase_t, "", dip_max, "Alpha")

    wave_dip = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, x0 + 540, py + 240)
    mel.connect_material_expressions(dip_min, "", wave_dip, "A")
    mel.connect_material_expressions(dip_max, "", wave_dip, "B")
    mel.connect_material_expressions(wave_norm, "", wave_dip, "Alpha")

    prox_mult = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, x0 + 700, py + 120)
    mel.connect_material_expressions(_const(1.0, x0 + 540, py + 60), "", prox_mult, "A")
    mel.connect_material_expressions(wave_dip, "", prox_mult, "B")
    mel.connect_material_expressions(prox, "", prox_mult, "Alpha")

    # 6) Combine CeilingEmissiveMult * prox_mult and gate by UseCeilingPower
    ceil_combined = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, x0 + 20, y0 + 20)
    mel.connect_material_expressions(cp_ceil, "", ceil_combined, "A")
    mel.connect_material_expressions(prox_mult, "", ceil_combined, "B")

    c_one = _const(1.0, x0 - 220, y0 - 80)
    use_cp = create_scalar_param(mat, "UseCeilingPower", 0.0, x0 - 220, y0 + 130)
    lerp_p = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, x0 + 180, y0)
    mel.connect_material_expressions(c_one, "", lerp_p, "A")
    mel.connect_material_expressions(ceil_combined, "", lerp_p, "B")
    mel.connect_material_expressions(use_cp, "", lerp_p, "Alpha")

    gated = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, x0 + 350, y0 - 80)
    mel.connect_material_expressions(em_node, "", gated, "A")
    mel.connect_material_expressions(lerp_p, "", gated, "B")
    return gated


def build_master_emissive_flicker_material() -> Any:
    """Build M_Emissive_Bulb_Flicker synced in real-time to M_LightFunction_Flicker & MPC_CorridorLighting."""
    mel = unreal.MaterialEditingLibrary
    mpc = ensure_corridor_lighting_mpc()
    mat = get_or_create_asset(
        "M_Emissive_Bulb_Flicker",
        MAT_MASTER_DIR,
        unreal.Material,
        unreal.MaterialFactoryNew(),
    )
    mel.delete_all_material_expressions(mat)
    safe_set_prop(mat, "blend_mode", unreal.BlendMode.BLEND_OPAQUE)

    wave = _build_flicker_wave_graph(mat, mel, x0=-1500, y0=200)
    tint = create_vector_param(mat, "EmissiveTint", (0.74, 0.90, 0.80, 1.0), -620, -180)
    intensity = create_scalar_param(mat, "EmissiveIntensity", 6.0, -620, -20)
    rough = create_scalar_param(mat, "Roughness", 0.18, -620, 80)

    em_base = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -340, -100)
    mel.connect_material_expressions(tint, "RGB", em_base, "A")
    mel.connect_material_expressions(intensity, "", em_base, "B")

    em_flicker = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -100, 0)
    mel.connect_material_expressions(em_base, "", em_flicker, "A")
    mel.connect_material_expressions(wave, "", em_flicker, "B")
    em_final = _wire_ceiling_power_gate(mat, mel, em_flicker, mpc, x0=120, y0=120)

    mel.connect_material_property(tint, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.connect_material_property(em_final, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)

    mel.layout_material_expressions(mat)
    _set_material_usage_flags(mat, nanite=True, instanced_static_meshes=True)
    _safe_recompile_material(mat)
    asset_save_loaded(mat, only_if_is_dirty=False)
    log_info("Built master material: /Game/Materials/Master/M_Emissive_Bulb_Flicker (MPC_CorridorLighting + Nanite/ISM)")
    return mat


def generate_and_import_rain_texture() -> Optional[Any]:
    """
    Generate a crisp, tileable 512x1024 diagonal raindrop-streak texture on PURE #000000 black
    (zero milky haze) for additive exterior rain curtains (M_Rain_Streak) and window raindrop sheen.
    """
    FX_SRC_DIR.mkdir(parents=True, exist_ok=True)
    rain_png = FX_SRC_DIR / "T_FX_RainStreaks.png"
    gen_script = r'''
import math, random, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

out_path = Path(sys.argv[1])
out_path.parent.mkdir(parents=True, exist_ok=True)
W, H = 512, 1024
rng = random.Random(19990404)

# Pure black background: under BLEND_ADDITIVE, 0 contributes EXACTLY 0 (no milky white cards!)
img = Image.new("RGB", (W, H), (0, 0, 0))
draw = ImageDraw.Draw(img)

def draw_streak_wrapped(x0, y0, length, dx, peak, width):
    steps = max(12, int(length // 3))
    for i in range(steps):
        t0 = i / steps
        t1 = (i + 1) / steps
        # Bright droplet head near bottom (t ~ 0.88), soft tapered motion trail above
        if t0 < 0.85:
            intensity = (t0 / 0.85) ** 1.9
        else:
            intensity = max(0.0, (1.0 - t0) / 0.15)
        val = int(max(0, min(255, peak * intensity)))
        if val < 4:
            continue
        xa = x0 + dx * t0
        ya = y0 + length * t0
        xb = x0 + dx * t1
        yb = y0 + length * t1
        # Tile seamlessly across both X and Y boundaries
        for ox in (-W, 0, W):
            for oy in (-H, 0, H):
                x1, y1 = xa + ox, ya + oy
                x2, y2 = xb + ox, yb + oy
                if -8 <= x1 <= W + 8 and -8 <= y1 <= H + 8:
                    draw.line([(x1, y1), (x2, y2)], fill=(val, val, val), width=width)

# Crisp slender moonlight-catching rain streaks (3-4px wide so they resolve cleanly down the 16m hall!)
for _ in range(155):
    x0 = rng.uniform(0, W)
    y0 = rng.uniform(0, H)
    length = rng.uniform(68, 195)
    dx = -length * rng.uniform(0.06, 0.11)  # wind-blown rain slant
    peak = rng.uniform(155, 255)
    width = 3 if rng.random() < 0.70 else 4
    draw_streak_wrapped(x0, y0, length, dx, peak, width)

# Subtle 0.7px Gaussian antialias so streaks shimmer cleanly through TSR without jaggedness
img = img.filter(ImageFilter.GaussianBlur(radius=0.7))
import io
buf = io.BytesIO()
img.save(buf, format="PNG")
new_bytes = buf.getvalue()
if not out_path.is_file() or out_path.read_bytes() != new_bytes:
    out_path.write_bytes(new_bytes)
print("RAIN_TEX_OK")
'''
    try:
        proc = subprocess.run(
            ["python", "-c", gen_script, str(rain_png)],
            capture_output=True,
            text=True,
            timeout=25,
        )
        if proc.returncode != 0:
            log_warn(f"Rain texture generation stderr: {proc.stderr.strip()}")
    except Exception as exc:
        log_warn(f"Rain texture generation failed: {exc}")

    if not rain_png.is_file():
        return None

    ensure_dir(FX_TEX_DEST_DIR)
    tex = run_import_task(rain_png, FX_TEX_DEST_DIR, "T_FX_RainStreaks")
    if tex is not None and not (_ACTIVE_BUILD_CACHE is not None and _ACTIVE_BUILD_CACHE._last_was_hit):
        safe_set_prop(tex, "srgb", True)
        if hasattr(unreal, "TextureCompressionSettings"):
            safe_set_prop(tex, "compression_settings", unreal.TextureCompressionSettings.TC_DEFAULT)
        if hasattr(unreal, "TextureGroup"):
            safe_set_prop(tex, "lod_group", unreal.TextureGroup.TEXTUREGROUP_EFFECTS)
        if hasattr(tex, "post_edit_change"):
            try:
                tex.post_edit_change()
            except Exception:
                pass
        asset_save_loaded(tex, only_if_is_dirty=False)
        log_info(f"Imported crisp additive rain streak texture: {FX_TEX_DEST_DIR}/T_FX_RainStreaks")
    return tex


def build_master_rain_streak_material(rain_tex: Optional[Any]) -> Any:
    """
    Build M_Rain_Streak: pure-additive unlit dual-layer scrolling diagonal rain curtain
    with silky UV edge falloff (ZERO milky white alpha cards, ZERO hard rectangular borders!).
    """
    mel = unreal.MaterialEditingLibrary
    mat = get_or_create_asset(
        "M_Rain_Streak",
        MAT_MASTER_DIR,
        unreal.Material,
        unreal.MaterialFactoryNew(),
    )
    mel.delete_all_material_expressions(mat)
    safe_set_prop(mat, "blend_mode", unreal.BlendMode.BLEND_ADDITIVE)
    safe_set_prop(mat, "shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    safe_set_prop(mat, "two_sided", True)

    uv_raw = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -1460, 0)

    # Layer 1: fast primary pouring streaks
    t1_u = create_scalar_param(mat, "TileU1", 3.8, -1460, -240)
    t1_v = create_scalar_param(mat, "TileV1", 1.7, -1460, -150)
    t1_vec = mel.create_material_expression(mat, unreal.MaterialExpressionAppendVector, -1260, -200)
    mel.connect_material_expressions(t1_u, "", t1_vec, "A")
    mel.connect_material_expressions(t1_v, "", t1_vec, "B")
    uv1 = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -1100, -160)
    mel.connect_material_expressions(uv_raw, "", uv1, "A")
    mel.connect_material_expressions(t1_vec, "", uv1, "B")
    pan1 = mel.create_material_expression(mat, unreal.MaterialExpressionPanner, -920, -160)
    safe_set_prop(pan1, "speed_x", -0.09)
    safe_set_prop(pan1, "speed_y", -2.15)
    mel.connect_material_expressions(uv1, "", pan1, "Coordinate")
    smp1 = create_tex_param(mat, "RainStreakTex", rain_tex, unreal.MaterialSamplerType.SAMPLERTYPE_COLOR, -700, -180)
    mel.connect_material_expressions(pan1, "", smp1, "UVs")

    # Layer 2: secondary parallax rain streaks (slightly slower, finer)
    t2_u = create_scalar_param(mat, "TileU2", 6.2, -1460, 120)
    t2_v = create_scalar_param(mat, "TileV2", 2.6, -1460, 210)
    t2_vec = mel.create_material_expression(mat, unreal.MaterialExpressionAppendVector, -1260, 160)
    mel.connect_material_expressions(t2_u, "", t2_vec, "A")
    mel.connect_material_expressions(t2_v, "", t2_vec, "B")
    uv2 = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -1100, 140)
    mel.connect_material_expressions(uv_raw, "", uv2, "A")
    mel.connect_material_expressions(t2_vec, "", uv2, "B")
    pan2 = mel.create_material_expression(mat, unreal.MaterialExpressionPanner, -920, 140)
    safe_set_prop(pan2, "speed_x", -0.05)
    safe_set_prop(pan2, "speed_y", -1.35)
    mel.connect_material_expressions(uv2, "", pan2, "Coordinate")
    smp2 = create_tex_param(mat, "RainStreakTex2", rain_tex, unreal.MaterialSamplerType.SAMPLERTYPE_COLOR, -700, 140)
    mel.connect_material_expressions(pan2, "", smp2, "UVs")

    l2_w = create_scalar_param(mat, "Layer2Weight", 0.55, -700, 340)
    l2_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -480, 180)
    mel.connect_material_expressions(smp2, "R", l2_mul, "A")
    mel.connect_material_expressions(l2_w, "", l2_mul, "B")

    combined = mel.create_material_expression(mat, unreal.MaterialExpressionAdd, -320, 0)
    mel.connect_material_expressions(smp1, "R", combined, "A")
    mel.connect_material_expressions(l2_mul, "", combined, "B")
    comb_sat = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, -180, 0)
    mel.connect_material_expressions(combined, "", comb_sat, "")

    # Smooth UV edge fade: Saturate((0.5 - Abs(u - 0.5)) * 4.5) * Saturate((0.5 - Abs(v - 0.5)) * 4.5)
    c_half = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -1260, 440)
    safe_set_prop(c_half, "r", 0.5)
    c_sharp = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -920, 560)
    safe_set_prop(c_sharp, "r", 4.5)

    mask_u = mel.create_material_expression(mat, unreal.MaterialExpressionComponentMask, -1260, 360)
    safe_set_prop(mask_u, "r", True)
    safe_set_prop(mask_u, "g", False)
    safe_set_prop(mask_u, "b", False)
    safe_set_prop(mask_u, "a", False)
    mel.connect_material_expressions(uv_raw, "", mask_u, "")

    mask_v = mel.create_material_expression(mat, unreal.MaterialExpressionComponentMask, -1260, 520)
    safe_set_prop(mask_v, "r", False)
    safe_set_prop(mask_v, "g", True)
    safe_set_prop(mask_v, "b", False)
    safe_set_prop(mask_v, "a", False)
    mel.connect_material_expressions(uv_raw, "", mask_v, "")

    def _edge_fade(comp_node: Any, y_off: int) -> Any:
        sub1 = mel.create_material_expression(mat, unreal.MaterialExpressionSubtract, -1100, y_off)
        mel.connect_material_expressions(comp_node, "", sub1, "A")
        mel.connect_material_expressions(c_half, "", sub1, "B")
        ab = mel.create_material_expression(mat, unreal.MaterialExpressionAbs, -980, y_off)
        mel.connect_material_expressions(sub1, "", ab, "")
        sub2 = mel.create_material_expression(mat, unreal.MaterialExpressionSubtract, -860, y_off)
        mel.connect_material_expressions(c_half, "", sub2, "A")
        mel.connect_material_expressions(ab, "", sub2, "B")
        mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -720, y_off)
        mel.connect_material_expressions(sub2, "", mul, "A")
        mel.connect_material_expressions(c_sharp, "", mul, "B")
        sat = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, -580, y_off)
        mel.connect_material_expressions(mul, "", sat, "")
        return sat

    eu = _edge_fade(mask_u, 360)
    ev = _edge_fade(mask_v, 520)
    edge_uv = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -440, 440)
    mel.connect_material_expressions(eu, "", edge_uv, "A")
    mel.connect_material_expressions(ev, "", edge_uv, "B")

    # Combine streaks * edge_mask * RainTint * RainIntensity -> Emissive
    streak_masked = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -180, 220)
    mel.connect_material_expressions(comb_sat, "", streak_masked, "A")
    mel.connect_material_expressions(edge_uv, "", streak_masked, "B")

    rain_tint = create_vector_param(mat, "RainTint", (0.50, 0.78, 1.0, 1.0), -440, -300)
    rain_int = create_scalar_param(mat, "RainIntensity", 1.75, -440, -140)
    tint_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -200, -240)
    mel.connect_material_expressions(rain_tint, "RGB", tint_mul, "A")
    mel.connect_material_expressions(rain_int, "", tint_mul, "B")

    final_em = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, 20, 0)
    mel.connect_material_expressions(tint_mul, "", final_em, "A")
    mel.connect_material_expressions(streak_masked, "", final_em, "B")

    mel.connect_material_property(final_em, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    mel.connect_material_property(streak_masked, "", unreal.MaterialProperty.MP_OPACITY)

    mel.layout_material_expressions(mat)
    _safe_recompile_material(mat)
    asset_save_loaded(mat, only_if_is_dirty=False)
    log_info("Built master material: /Game/Materials/Master/M_Rain_Streak (pure-additive, zero white card)")
    return mat


def build_master_glass_material(rain_tex: Optional[Any] = None) -> Any:
    """Build M_Glass_Dirty: thin translucent surface-lit glass with grime + downward animated raindrop sheen."""
    mel = unreal.MaterialEditingLibrary
    mat = get_or_create_asset(
        "M_Glass_Dirty",
        MAT_MASTER_DIR,
        unreal.Material,
        unreal.MaterialFactoryNew(),
    )
    mel.delete_all_material_expressions(mat)
    safe_set_prop(mat, "blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    safe_set_prop(mat, "two_sided", True)
    if hasattr(unreal, "TranslucencyLightingMode"):
        safe_set_prop(
            mat,
            "translucency_lighting_mode",
            unreal.TranslucencyLightingMode.TLM_SURFACE,
        )

    glass_tint = create_vector_param(mat, "GlassTint", (0.16, 0.22, 0.20, 1.0), -600, -240)
    glass_metal = create_scalar_param(mat, "GlassMetallic", 0.02, -600, -60)
    glass_spec = create_scalar_param(mat, "GlassSpecular", 0.65, -600, 40)

    # Low-frequency smooth damp/grime variation (avoids high-frequency translucent stipple grain)
    wpos = mel.create_material_expression(mat, unreal.MaterialExpressionWorldPosition, -960, 220)
    gscale = create_scalar_param(mat, "GrimeScale", 0.0045, -960, 340)
    gpos = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -780, 240)
    mel.connect_material_expressions(wpos, "", gpos, "A")
    mel.connect_material_expressions(gscale, "", gpos, "B")

    gnoise = mel.create_material_expression(mat, unreal.MaterialExpressionNoise, -580, 240)
    safe_set_prop(gnoise, "scale", 1.0)
    safe_set_prop(gnoise, "levels", 2)
    safe_set_prop(gnoise, "output_min", 0.0)
    safe_set_prop(gnoise, "output_max", 1.0)
    if hasattr(unreal, "NoiseFunction") and hasattr(unreal.NoiseFunction, "NOISEFUNCTION_GRADIENT_TEX3D"):
        safe_set_prop(gnoise, "noise_function", unreal.NoiseFunction.NOISEFUNCTION_GRADIENT_TEX3D)
    mel.connect_material_expressions(gpos, "", gnoise, "Position")

    rough_min = create_scalar_param(mat, "GlassRoughnessMin", 0.03, -420, 120)
    rough_max = create_scalar_param(mat, "GlassRoughnessMax", 0.10, -420, 220)
    rough_lerp = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -180, 160)
    mel.connect_material_expressions(rough_min, "", rough_lerp, "A")
    mel.connect_material_expressions(rough_max, "", rough_lerp, "B")
    mel.connect_material_expressions(gnoise, "", rough_lerp, "Alpha")

    opac_min = create_scalar_param(mat, "GlassOpacityMin", 0.10, -420, 360)
    opac_max = create_scalar_param(mat, "GlassOpacityMax", 0.20, -420, 460)
    opac_lerp = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -180, 380)
    mel.connect_material_expressions(opac_min, "", opac_lerp, "A")
    mel.connect_material_expressions(opac_max, "", opac_lerp, "B")
    mel.connect_material_expressions(gnoise, "", opac_lerp, "Alpha")

    final_rough = rough_lerp
    if rain_tex is not None:
        # Subtle animated downward raindrop streak sheen on dirty exterior glass panes
        uv_g = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -980, 560)
        c_gtile = mel.create_material_expression(mat, unreal.MaterialExpressionConstant2Vector, -980, 660)
        safe_set_prop(c_gtile, "r", 2.8)
        safe_set_prop(c_gtile, "g", 1.5)
        uv_gs = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -820, 580)
        mel.connect_material_expressions(uv_g, "", uv_gs, "A")
        mel.connect_material_expressions(c_gtile, "", uv_gs, "B")
        g_pan = mel.create_material_expression(mat, unreal.MaterialExpressionPanner, -660, 580)
        safe_set_prop(g_pan, "speed_x", 0.0)
        safe_set_prop(g_pan, "speed_y", -0.26)
        mel.connect_material_expressions(uv_gs, "", g_pan, "Coordinate")
        g_rain_smp = create_tex_param(
            mat, "GlassRainTex", rain_tex, unreal.MaterialSamplerType.SAMPLERTYPE_COLOR, -460, 580
        )
        mel.connect_material_expressions(g_pan, "", g_rain_smp, "UVs")

        # Wet rain rivulets drop roughness cleanly to 0.012 and emit a whisper cyan raindrop sheen
        c_wet_r = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -220, 520)
        safe_set_prop(c_wet_r, "r", 0.012)
        c_rw = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -220, 620)
        safe_set_prop(c_rw, "r", 0.65)
        r_alpha = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -120, 580)
        mel.connect_material_expressions(g_rain_smp, "R", r_alpha, "A")
        mel.connect_material_expressions(c_rw, "", r_alpha, "B")
        final_rough = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, 20, 220)
        mel.connect_material_expressions(rough_lerp, "", final_rough, "A")
        mel.connect_material_expressions(c_wet_r, "", final_rough, "B")
        mel.connect_material_expressions(r_alpha, "", final_rough, "Alpha")

        sheen_col = create_vector_param(mat, "RainSheenColor", (0.44, 0.72, 0.98, 1.0), -220, 720)
        sheen_int = create_scalar_param(mat, "RainSheenIntensity", 0.14, -220, 860)
        sh_m1 = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -40, 740)
        mel.connect_material_expressions(sheen_col, "RGB", sh_m1, "A")
        mel.connect_material_expressions(sheen_int, "", sh_m1, "B")
        sh_m2 = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, 100, 680)
        mel.connect_material_expressions(sh_m1, "", sh_m2, "A")
        mel.connect_material_expressions(g_rain_smp, "R", sh_m2, "B")
        mel.connect_material_property(sh_m2, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)

    mel.connect_material_property(glass_tint, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(glass_metal, "", unreal.MaterialProperty.MP_METALLIC)
    mel.connect_material_property(glass_spec, "", unreal.MaterialProperty.MP_SPECULAR)
    mel.connect_material_property(final_rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.connect_material_property(opac_lerp, "", unreal.MaterialProperty.MP_OPACITY)

    mel.layout_material_expressions(mat)
    # Translucent glass MUST stay non-Nanite, but needs ISM flag for batched SM_Ceiling_Bay_Beam HISMs!
    _set_material_usage_flags(mat, nanite=False, instanced_static_meshes=True)
    _safe_recompile_material(mat)
    asset_save_loaded(mat, only_if_is_dirty=False)
    log_info("Built master material: /Game/Materials/Master/M_Glass_Dirty (raindrop sheen + ISM)")
    return mat


def build_master_opaque_glass_material() -> Any:
    """Build M_Glass_OpaqueDark: Nanite-compatible opaque glossy dark exterior night windows."""
    mel = unreal.MaterialEditingLibrary
    mat = get_or_create_asset(
        "M_Glass_OpaqueDark",
        MAT_MASTER_DIR,
        unreal.Material,
        unreal.MaterialFactoryNew(),
    )
    mel.delete_all_material_expressions(mat)
    safe_set_prop(mat, "blend_mode", unreal.BlendMode.BLEND_OPAQUE)
    safe_set_prop(mat, "shading_model", unreal.MaterialShadingModel.MSM_DEFAULT_LIT)

    glass_tint = create_vector_param(mat, "GlassTint", (0.015, 0.022, 0.032, 1.0), -600, -240)
    glass_metal = create_scalar_param(mat, "GlassMetallic", 0.08, -600, -60)
    glass_spec = create_scalar_param(mat, "GlassSpecular", 0.90, -600, 40)

    wpos = mel.create_material_expression(mat, unreal.MaterialExpressionWorldPosition, -960, 220)
    gscale = create_scalar_param(mat, "GrimeScale", 0.018, -960, 340)
    gpos = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -780, 240)
    mel.connect_material_expressions(wpos, "", gpos, "A")
    mel.connect_material_expressions(gscale, "", gpos, "B")

    gnoise = mel.create_material_expression(mat, unreal.MaterialExpressionNoise, -580, 240)
    safe_set_prop(gnoise, "scale", 1.0)
    safe_set_prop(gnoise, "levels", 2)
    safe_set_prop(gnoise, "output_min", 0.0)
    safe_set_prop(gnoise, "output_max", 1.0)
    if hasattr(unreal, "NoiseFunction") and hasattr(unreal.NoiseFunction, "NOISEFUNCTION_GRADIENT_TEX3D"):
        safe_set_prop(gnoise, "noise_function", unreal.NoiseFunction.NOISEFUNCTION_GRADIENT_TEX3D)
    mel.connect_material_expressions(gpos, "", gnoise, "Position")

    rough_min = create_scalar_param(mat, "GlassRoughnessMin", 0.05, -420, 120)
    rough_max = create_scalar_param(mat, "GlassRoughnessMax", 0.16, -420, 220)
    rough_lerp = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -180, 160)
    mel.connect_material_expressions(rough_min, "", rough_lerp, "A")
    mel.connect_material_expressions(rough_max, "", rough_lerp, "B")
    mel.connect_material_expressions(gnoise, "", rough_lerp, "Alpha")

    mel.connect_material_property(glass_tint, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(glass_metal, "", unreal.MaterialProperty.MP_METALLIC)
    mel.connect_material_property(glass_spec, "", unreal.MaterialProperty.MP_SPECULAR)
    mel.connect_material_property(rough_lerp, "", unreal.MaterialProperty.MP_ROUGHNESS)

    mel.layout_material_expressions(mat)
    _set_material_usage_flags(mat, nanite=True, instanced_static_meshes=True)
    _safe_recompile_material(mat)
    asset_save_loaded(mat, only_if_is_dirty=False)
    log_info("Built master material: /Game/Materials/Master/M_Glass_OpaqueDark (Fast 2-oct LUT + Nanite/ISM)")
    return mat


def build_master_emissive_material() -> Any:
    """Build M_Emissive_Bulb for warm caged corridor bulbs (opt-in MPC_CorridorLighting dimming) & indicator LEDs."""
    mel = unreal.MaterialEditingLibrary
    mpc = ensure_corridor_lighting_mpc()
    mat = get_or_create_asset(
        "M_Emissive_Bulb",
        MAT_MASTER_DIR,
        unreal.Material,
        unreal.MaterialFactoryNew(),
    )
    mel.delete_all_material_expressions(mat)
    safe_set_prop(mat, "blend_mode", unreal.BlendMode.BLEND_OPAQUE)

    tint = create_vector_param(mat, "EmissiveTint", (1.0, 0.78, 0.48, 1.0), -520, -100)
    intensity = create_scalar_param(mat, "EmissiveIntensity", 12.0, -520, 80)
    rough = create_scalar_param(mat, "Roughness", 0.16, -520, 180)
    em_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -240, 0)
    mel.connect_material_expressions(tint, "RGB", em_mul, "A")
    mel.connect_material_expressions(intensity, "", em_mul, "B")
    em_final = _wire_ceiling_power_gate(mat, mel, em_mul, mpc, x0=0, y0=120)

    mel.connect_material_property(tint, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.connect_material_property(em_final, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)

    mel.layout_material_expressions(mat)
    _set_material_usage_flags(mat, nanite=True, instanced_static_meshes=True)
    _safe_recompile_material(mat)
    asset_save_loaded(mat, only_if_is_dirty=False)
    log_info("Built master material: /Game/Materials/Master/M_Emissive_Bulb (MPC_CorridorLighting + Nanite/ISM)")
    return mat


def build_master_decal_material(default_decal_texs: Dict[str, Any]) -> Any:
    """Build M_Decal_Leak for wet seepage stains and ceiling/baseboard mold decals."""
    mel = unreal.MaterialEditingLibrary
    mat = get_or_create_asset(
        "M_Decal_Leak",
        MAT_MASTER_DIR,
        unreal.Material,
        unreal.MaterialFactoryNew(),
    )
    mel.delete_all_material_expressions(mat)
    # Set BLEND_TRANSLUCENT before MD_DEFERRED_DECAL to avoid transient UE 5.9 compile warning;
    # decal_blend_mode is deprecated in UE 5.9 (DBuffer channels are inferred from connected pins).
    safe_set_prop(mat, "blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    safe_set_prop(mat, "material_domain", unreal.MaterialDomain.MD_DEFERRED_DECAL)

    # UE DeferredDecal maps UV=(DecalLocal.z, DecalLocal.y), which rotates wall textures 90 deg sideways.
    # Remap UV -> (V, 1 - U) so vertical water-leak textures drip naturally top-to-bottom on walls.
    uv_coord = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -1380, 80)
    mask_u = mel.create_material_expression(mat, unreal.MaterialExpressionComponentMask, -1180, 0)
    safe_set_prop(mask_u, "r", True)
    safe_set_prop(mask_u, "g", False)
    safe_set_prop(mask_u, "b", False)
    safe_set_prop(mask_u, "a", False)
    mel.connect_material_expressions(uv_coord, "", mask_u, "")

    mask_v = mel.create_material_expression(mat, unreal.MaterialExpressionComponentMask, -1180, 140)
    safe_set_prop(mask_v, "r", False)
    safe_set_prop(mask_v, "g", True)
    safe_set_prop(mask_v, "b", False)
    safe_set_prop(mask_v, "a", False)
    mel.connect_material_expressions(uv_coord, "", mask_v, "")

    inv_u = mel.create_material_expression(mat, unreal.MaterialExpressionOneMinus, -1020, 0)
    mel.connect_material_expressions(mask_u, "", inv_u, "")

    uv_fixed = mel.create_material_expression(mat, unreal.MaterialExpressionAppendVector, -880, 80)
    mel.connect_material_expressions(mask_v, "", uv_fixed, "A")
    mel.connect_material_expressions(inv_u, "", uv_fixed, "B")

    mst = unreal.MaterialSamplerType
    tex_albedo = create_tex_param(mat, "DecalAlbedo", default_decal_texs.get("albedo"), mst.SAMPLERTYPE_COLOR, -680, -200)
    tex_normal = create_tex_param(mat, "DecalNormal", default_decal_texs.get("normal"), mst.SAMPLERTYPE_NORMAL, -680, 80)
    tex_rough = create_tex_param(mat, "DecalRoughness", default_decal_texs.get("roughness"), mst.SAMPLERTYPE_MASKS, -680, 360)
    for sampler in (tex_albedo, tex_normal, tex_rough):
        mel.connect_material_expressions(uv_fixed, "", sampler, "UVs")

    tint = create_vector_param(mat, "DecalTint", (0.64, 0.60, 0.54, 1.0), -440, -320)
    opac = create_scalar_param(mat, "DecalOpacity", 0.48, -440, -60)
    rough_mult = create_scalar_param(mat, "DecalRoughnessMult", 0.55, -440, 420)

    col_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -200, -240)
    mel.connect_material_expressions(tex_albedo, "RGB", col_mul, "A")
    mel.connect_material_expressions(tint, "RGB", col_mul, "B")

    op_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -200, -60)
    mel.connect_material_expressions(tex_albedo, "A", op_mul, "A")
    mel.connect_material_expressions(opac, "", op_mul, "B")

    flat_n = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -440, 140)
    safe_set_prop(flat_n, "constant", unreal.LinearColor(0.0, 0.0, 1.0, 1.0))
    norm_str = create_scalar_param(mat, "DecalNormalStrength", 0.40, -440, 260)
    norm_lerp = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -200, 100)
    mel.connect_material_expressions(flat_n, "", norm_lerp, "A")
    mel.connect_material_expressions(tex_normal, "RGB", norm_lerp, "B")
    mel.connect_material_expressions(norm_str, "", norm_lerp, "Alpha")

    r_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -200, 360)
    mel.connect_material_expressions(tex_rough, "R", r_mul, "A")
    mel.connect_material_expressions(rough_mult, "", r_mul, "B")
    r_sat = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, -40, 360)
    mel.connect_material_expressions(r_mul, "", r_sat, "")

    mel.connect_material_property(col_mul, "", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(op_mul, "", unreal.MaterialProperty.MP_OPACITY)
    mel.connect_material_property(norm_lerp, "", unreal.MaterialProperty.MP_NORMAL)
    mel.connect_material_property(r_sat, "", unreal.MaterialProperty.MP_ROUGHNESS)

    mel.layout_material_expressions(mat)
    _safe_recompile_material(mat)
    asset_save_loaded(mat, only_if_is_dirty=False)
    log_info("Built master material: /Game/Materials/Master/M_Decal_Leak")
    return mat


def create_material_instance(name: str, dest_dir: str, parent_mat: Any) -> Any:
    mel = unreal.MaterialEditingLibrary
    mic = get_or_create_asset(
        name,
        dest_dir,
        unreal.MaterialInstanceConstant,
        unreal.MaterialInstanceConstantFactoryNew(),
    )
    mel.set_material_instance_parent(mic, parent_mat)
    return mic


def build_all_material_instances(
    asset_manifest: Dict[str, Any],
    mesh_manifest: Dict[str, Any],
    imported: Dict[str, Any],
) -> Tuple[Dict[str, Any], Dict[str, Any], Dict[str, Any]]:
    """Build master materials (Arch/SSS Paper/Glass/Emissive/Flicker/Decal), architectural MIs & Decal MIs."""
    mel = unreal.MaterialEditingLibrary
    pbr_map = imported["pbr"]
    decal_map = imported["decals"]

    # Pick valid default textures for master materials so every sampler type matches 100%
    first_pbr = pbr_map.get("wall_plaster_upper") or next(iter(pbr_map.values()))
    metal_pbr = pbr_map.get("metal_rusted_iron") or first_pbr
    default_arch_texs = {
        "albedo": first_pbr.get("albedo"),
        "normal": first_pbr.get("normal"),
        "roughness": first_pbr.get("roughness"),
        "ao": first_pbr.get("ao") or first_pbr.get("roughness"),
        "metallic": metal_pbr.get("metallic") or first_pbr.get("roughness"),
    }
    first_decal = next(iter(decal_map.values())) if decal_map else {}

    rain_tex = generate_and_import_rain_texture()
    ensure_corridor_lighting_mpc()
    m_arch = _build_or_load_master("M_Arch_Master", build_master_arch_material, default_arch_texs)
    m_skin_sss = _build_or_load_master("M_Skin_SSS", build_master_skin_sss_material, default_arch_texs)
    m_ghost_hair = _build_or_load_master("M_Ghost_Hair_Masked", build_master_ghost_hair_material, default_arch_texs)
    m_paper_sss = _build_or_load_master("M_Paper_Subsurface", build_master_paper_subsurface_material, default_arch_texs)
    m_paper_card = _build_or_load_master(
        "M_Paper_Subsurface_Card",
        build_master_paper_card_material,
        first_decal.get("albedo") or first_pbr.get("albedo"),
    )
    m_enamel_card = _build_or_load_master(
        "M_Enamel_Plaque_Card",
        build_master_enamel_card_material,
        first_decal.get("albedo") or first_pbr.get("albedo"),
    )
    m_glass = _build_or_load_master("M_Glass_Dirty", build_master_glass_material, rain_tex=rain_tex)
    m_glass_opaque = _build_or_load_master("M_Glass_OpaqueDark", build_master_opaque_glass_material)
    m_rain_streak = _build_or_load_master("M_Rain_Streak", build_master_rain_streak_material, rain_tex)
    m_emissive = _build_or_load_master("M_Emissive_Bulb", build_master_emissive_material, extra_fp="corridor_mpc_v2_ghost_prox")
    m_flicker_lf = _build_or_load_master("M_LightFunction_Flicker", build_master_flicker_light_function)
    m_emissive_flicker = _build_or_load_master("M_Emissive_Bulb_Flicker", build_master_emissive_flicker_material, extra_fp="corridor_mpc_v2_ghost_prox")
    m_decal = _build_or_load_master("M_Decal_Leak", build_master_decal_material, first_decal)

    masters: Dict[str, Any] = {
        "arch": m_arch,
        "skin_sss": m_skin_sss,
        "ghost_hair": m_ghost_hair,
        "paper_sss": m_paper_sss,
        "paper_card": m_paper_card,
        "enamel_card": m_enamel_card,
        "glass": m_glass,
        "glass_opaque": m_glass_opaque,
        "rain_streak": m_rain_streak,
        "emissive": m_emissive,
        "flicker_lf": m_flicker_lf,
        "emissive_flicker": m_emissive_flicker,
        "decal": m_decal,
    }

    ensure_project_master_usage_flags(masters)

    pbr_meta_table = asset_manifest.get("materials", {})
    catalog = mesh_manifest.get("material_catalog", {})
    mi_lookup: Dict[str, Any] = {}

    extra_mi_names = [
        "MI_Emissive_Bulb_Dead",
        "MI_Emissive_Bulb_WarmPool",
        "MI_Emissive_Bulb_Flicker",
        "MI_Breaker_Indicator_Red",
        "MI_Breaker_Indicator_Green",
        "MI_Rain_Streak_Near",
        "MI_Rain_Streak_Mid",
        "MI_Rain_Streak_Far",
    ]
    all_arch_mi_names = list(catalog.keys()) + extra_mi_names
    all_decal_mi_names = [f"MI_Decal_{dec_id}" for dec_id in decal_map.keys()]
    cache = _ACTIVE_BUILD_CACHE
    arch_mi_fp = BuildCache.sha256_text(
        json.dumps(
            {
                "catalog": catalog,
                "puddles": PUDDLE_PRESETS,
                "rim": FRESNEL_RIM_PRESETS,
                "rain_v": 3,
                "corridor_mpc_v": 1,
                "wet_decal_rough_v": 1,
                "static_switch_opt_v": 2,
                "masters_rebuilt": cache.stats["masters_rebuilt"] if cache else 1,
                "assets_imported": cache.stats["assets_imported"] if cache else 1,
            },
            sort_keys=True,
        )
    )
    if (
        cache is not None
        and cache.stats["masters_rebuilt"] == 0
        and cache.stats["assets_imported"] == 0
        and cache.is_mi_group_cached(
            "arch_and_decals",
            arch_mi_fp,
            [f"{MAT_INST_DIR}/{n}" for n in all_arch_mi_names]
            + [f"{MAT_DECAL_DIR}/{n}" for n in all_decal_mi_names],
        )
    ):
        for n in all_arch_mi_names:
            mi_lookup[n] = asset_load(f"{MAT_INST_DIR}/{n}")
        decal_mi_lookup = {dec_id: asset_load(f"{MAT_DECAL_DIR}/MI_Decal_{dec_id}") for dec_id in decal_map.keys()}
        cache.stats["mis_skipped"] += len(mi_lookup) + len(decal_mi_lookup)
        log_info(
            f"Cache HIT: loaded {len(mi_lookup)} arch MIs + {len(decal_mi_lookup)} decal MIs without recompile."
        )
        return mi_lookup, decal_mi_lookup, masters

    for slot_name, spec in catalog.items():
        pbr_id = spec.get("pbr_asset_id", "")
        tint = spec.get("tint_rgb", [1.0, 1.0, 1.0])
        tint_strength = float(spec.get("tint_strength", 0.4))
        target_rough = float(spec.get("roughness", 0.75))
        target_metal = float(spec.get("metallic", 0.0))
        uv_tile = float(spec.get("uv_tiling", 1.0))

        # Special glass slots
        if pbr_id == "glass_dirty":
            if slot_name == "MI_Exterior_WindowDark":
                mic = create_material_instance(slot_name, MAT_INST_DIR, m_glass_opaque)
                mel.set_material_instance_vector_parameter_value(
                    mic, "GlassTint", unreal.LinearColor(0.012, 0.018, 0.028, 1.0)
                )
                mel.set_material_instance_scalar_parameter_value(mic, "GlassMetallic", 0.08)
                mel.set_material_instance_scalar_parameter_value(mic, "GlassRoughnessMin", 0.04)
                mel.set_material_instance_scalar_parameter_value(mic, "GlassRoughnessMax", 0.14)
            else:
                mic = create_material_instance(slot_name, MAT_INST_DIR, m_glass)
                mel.set_material_instance_vector_parameter_value(
                    mic, "GlassTint", unreal.LinearColor(0.14, 0.20, 0.22, 1.0)
                )
                mel.set_material_instance_scalar_parameter_value(mic, "GlassMetallic", target_metal)
                mel.set_material_instance_scalar_parameter_value(mic, "GrimeScale", 0.0045)
                mel.set_material_instance_scalar_parameter_value(mic, "GlassRoughnessMin", 0.03)
                mel.set_material_instance_scalar_parameter_value(mic, "GlassRoughnessMax", 0.10)
                mel.set_material_instance_scalar_parameter_value(mic, "GlassOpacityMin", 0.09)
                mel.set_material_instance_scalar_parameter_value(mic, "GlassOpacityMax", 0.19)
            mel.update_material_instance(mic)
            asset_save_loaded(mic, only_if_is_dirty=False)
            mi_lookup[slot_name] = mic
            continue

        # Special emissive slots (bulb & exterior distant warm window)
        if pbr_id in ("emissive_bulb", "emissive_window"):
            mic = create_material_instance(slot_name, MAT_INST_DIR, m_emissive)
            mel.set_material_instance_vector_parameter_value(
                mic, "EmissiveTint", unreal.LinearColor(tint[0], tint[1], tint[2], 1.0)
            )
            intensity = 14.0 if pbr_id == "emissive_bulb" else 12.0
            mel.set_material_instance_scalar_parameter_value(mic, "EmissiveIntensity", intensity)
            mel.set_material_instance_scalar_parameter_value(mic, "Roughness", target_rough)
            mel.update_material_instance(mic)
            asset_save_loaded(mic, only_if_is_dirty=False)
            mi_lookup[slot_name] = mic
            continue

        # Subsurface paper demolition seal strips ("封条") -> M_Paper_Subsurface (MSM_SUBSURFACE)
        if slot_name == "MI_Paper_Seal":
            mic = create_material_instance(slot_name, MAT_INST_DIR, m_paper_sss)
            tex_set = pbr_map.get(pbr_id, first_pbr)
            if tex_set.get("albedo") is not None:
                mel.set_material_instance_texture_parameter_value(mic, "AlbedoTex", tex_set["albedo"])
            if tex_set.get("normal") is not None:
                mel.set_material_instance_texture_parameter_value(mic, "NormalTex", tex_set["normal"])
            if tex_set.get("roughness") is not None:
                mel.set_material_instance_texture_parameter_value(mic, "RoughnessTex", tex_set["roughness"])
            mel.set_material_instance_vector_parameter_value(
                mic, "BaseColorTint", unreal.LinearColor(0.18, 0.010, 0.008, 1.0)
            )
            mel.set_material_instance_scalar_parameter_value(mic, "TintStrength", 0.97)
            mel.set_material_instance_scalar_parameter_value(mic, "NormalStrength", 0.72)
            mel.set_material_instance_scalar_parameter_value(mic, "RoughnessMult", 0.94)
            mel.set_material_instance_scalar_parameter_value(mic, "UV_Tiling_U", uv_tile)
            mel.set_material_instance_scalar_parameter_value(mic, "UV_Tiling_V", uv_tile)
            # Subtle eerie crimson backlit paper translucency (never over-bright/neon under backlight)
            mel.set_material_instance_vector_parameter_value(
                mic, "SubsurfaceColor", unreal.LinearColor(0.38, 0.018, 0.014, 1.0)
            )
            mel.set_material_instance_scalar_parameter_value(mic, "SubsurfaceStrength", 0.22)
            mel.set_material_instance_scalar_parameter_value(mic, "SubsurfaceOpacity", 0.72)
            mel.update_material_instance(mic)
            asset_save_loaded(mic, only_if_is_dirty=False)
            mi_lookup[slot_name] = mic
            continue

        # Standard photoscanned PBR instance derived from M_Arch_Master
        mic = create_material_instance(slot_name, MAT_INST_DIR, m_arch)
        tex_set = pbr_map.get(pbr_id, first_pbr)
        meta = pbr_meta_table.get(pbr_id, {})

        if tex_set.get("albedo") is not None:
            mel.set_material_instance_texture_parameter_value(mic, "AlbedoTex", tex_set["albedo"])
        if tex_set.get("normal") is not None:
            mel.set_material_instance_texture_parameter_value(mic, "NormalTex", tex_set["normal"])
        if tex_set.get("roughness") is not None:
            mel.set_material_instance_texture_parameter_value(mic, "RoughnessTex", tex_set["roughness"])

        if tex_set.get("ao") is not None:
            mel.set_material_instance_texture_parameter_value(mic, "AOTex", tex_set["ao"])
            mel.set_material_instance_scalar_parameter_value(mic, "AOStrength", 0.90)
        else:
            # e.g., floor_terrazzo_worn has no AO map -> disable AO to avoid wrong texture reuse
            mel.set_material_instance_scalar_parameter_value(mic, "AOStrength", 0.0)

        if tex_set.get("metallic") is not None and slot_name == "MI_Metal_RustedIron":
            mel.set_material_instance_texture_parameter_value(mic, "MetallicTex", tex_set["metallic"])
            mel.set_material_instance_scalar_parameter_value(mic, "UseMetallicMap", 1.0)
            mel.set_material_instance_scalar_parameter_value(mic, "Metallic", 0.15)
            if hasattr(mel, "set_material_instance_static_switch_parameter_value"):
                mel.set_material_instance_static_switch_parameter_value(mic, "bUseMetallicMap", True)
        else:
            mel.set_material_instance_scalar_parameter_value(mic, "UseMetallicMap", 0.0)
            mel.set_material_instance_scalar_parameter_value(mic, "Metallic", target_metal)
            if hasattr(mel, "set_material_instance_static_switch_parameter_value"):
                mel.set_material_instance_static_switch_parameter_value(mic, "bUseMetallicMap", False)

        # Art-directed overrides for P.T. / 1999 damp Chinese tenement tonal contrast
        rough_mult = float(meta.get("suggested_roughness_mult", 1.0))
        rough_add = 0.0
        if target_rough < 0.45:
            rough_mult = min(rough_mult, max(0.35, target_rough * 1.15))

        if slot_name == "MI_Floor_TerrazzoWorn":
            # Dusty matte worn terrazzo (Roughness ~0.62-0.75) contrasting dramatically against 0.015 dark mirror puddles
            tint = [0.38, 0.40, 0.39]
            tint_strength = 0.66
            uv_tile = 1.05
            rough_mult = 0.90
            rough_add = 0.28
        elif slot_name == "MI_Wall_PlasterUpper":
            # Aged damp yellowish-gray tenement lime plaster (deepens foreground tunnel chiaroscuro)
            tint = [0.68, 0.66, 0.60]
            tint_strength = 0.56
        elif slot_name == "MI_Wall_WainscotDamp":
            # Deep institutional 1999 damp oil-paint green dado
            tint = [0.22, 0.35, 0.26]
            tint_strength = 0.90
            rough_mult = 0.68

        mel.set_material_instance_vector_parameter_value(
            mic, "BaseColorTint", unreal.LinearColor(tint[0], tint[1], tint[2], 1.0)
        )
        mel.set_material_instance_scalar_parameter_value(mic, "TintStrength", tint_strength)
        mel.set_material_instance_scalar_parameter_value(
            mic, "NormalStrength", float(meta.get("normal_strength", 1.0))
        )
        mel.set_material_instance_scalar_parameter_value(mic, "RoughnessMult", rough_mult)
        mel.set_material_instance_scalar_parameter_value(mic, "RoughnessAdd", rough_add)
        mel.set_material_instance_scalar_parameter_value(mic, "UV_Tiling_U", uv_tile)
        mel.set_material_instance_scalar_parameter_value(mic, "UV_Tiling_V", uv_tile)

        # Localized Wet Puddle Mask (enabled on MI_Floor_TerrazzoWorn ONLY via StaticSwitch -> 0 noise cost elsewhere!)
        if slot_name in PUDDLE_PRESETS:
            p_str, p_scale, p_bias, p_contrast, wet_r, wet_dark, wet_nflat = PUDDLE_PRESETS[slot_name]
            if hasattr(mel, "set_material_instance_static_switch_parameter_value"):
                mel.set_material_instance_static_switch_parameter_value(mic, "bUseWetPuddle", p_str > 0.0)
            mel.set_material_instance_scalar_parameter_value(mic, "PuddleStrength", p_str)
            mel.set_material_instance_scalar_parameter_value(mic, "PuddleScale", p_scale)
            mel.set_material_instance_scalar_parameter_value(mic, "PuddleBias", p_bias)
            mel.set_material_instance_scalar_parameter_value(mic, "PuddleContrast", p_contrast)
            mel.set_material_instance_scalar_parameter_value(mic, "WetRoughness", wet_r)
            mel.set_material_instance_scalar_parameter_value(mic, "WetAlbedoDarken", wet_dark)
            mel.set_material_instance_scalar_parameter_value(mic, "WetNormalFlatten", wet_nflat)
        else:
            if hasattr(mel, "set_material_instance_static_switch_parameter_value"):
                mel.set_material_instance_static_switch_parameter_value(mic, "bUseWetPuddle", False)
            mel.set_material_instance_scalar_parameter_value(mic, "PuddleStrength", 0.0)

        # Fresnel grazing rim sheen (chains, iron bars, wet green dado, doorways legible in P.T. darkness)
        if slot_name in FRESNEL_RIM_PRESETS:
            rim_i, rim_rgb = FRESNEL_RIM_PRESETS[slot_name]
            mel.set_material_instance_scalar_parameter_value(mic, "RimIntensity", rim_i)
            mel.set_material_instance_vector_parameter_value(
                mic, "RimColor", unreal.LinearColor(rim_rgb[0], rim_rgb[1], rim_rgb[2], 1.0)
            )
        else:
            mel.set_material_instance_scalar_parameter_value(mic, "RimIntensity", 0.0)

        mel.update_material_instance(mic)
        asset_save_loaded(mic, only_if_is_dirty=False)
        mi_lookup[slot_name] = mic

    # Asymmetric broken-corridor ceiling bulb state variants (dead / sickly warm sodium / dying cold flicker)
    bulb_dead = create_material_instance("MI_Emissive_Bulb_Dead", MAT_INST_DIR, m_emissive)
    mel.set_material_instance_vector_parameter_value(
        bulb_dead, "EmissiveTint", unreal.LinearColor(0.05, 0.055, 0.052, 1.0)
    )
    mel.set_material_instance_scalar_parameter_value(bulb_dead, "EmissiveIntensity", 0.0)
    mel.set_material_instance_scalar_parameter_value(bulb_dead, "Roughness", 0.28)
    mel.update_material_instance(bulb_dead)
    asset_save_loaded(bulb_dead, only_if_is_dirty=False)
    mi_lookup["MI_Emissive_Bulb_Dead"] = bulb_dead

    bulb_warm = create_material_instance("MI_Emissive_Bulb_WarmPool", MAT_INST_DIR, m_emissive)
    mel.set_material_instance_vector_parameter_value(
        bulb_warm, "EmissiveTint", unreal.LinearColor(1.0, 0.86, 0.64, 1.0)
    )
    mel.set_material_instance_scalar_parameter_value(bulb_warm, "EmissiveIntensity", 9.5)
    mel.set_material_instance_scalar_parameter_value(bulb_warm, "Roughness", 0.16)
    mel.set_material_instance_scalar_parameter_value(bulb_warm, "UseCeilingPower", 1.0)
    mel.update_material_instance(bulb_warm)
    asset_save_loaded(bulb_warm, only_if_is_dirty=False)
    mi_lookup["MI_Emissive_Bulb_WarmPool"] = bulb_warm

    bulb_flicker = create_material_instance("MI_Emissive_Bulb_Flicker", MAT_INST_DIR, m_emissive_flicker)
    mel.set_material_instance_vector_parameter_value(
        bulb_flicker, "EmissiveTint", unreal.LinearColor(0.80, 0.94, 0.86, 1.0)
    )
    mel.set_material_instance_scalar_parameter_value(bulb_flicker, "EmissiveIntensity", 6.0)
    mel.set_material_instance_scalar_parameter_value(bulb_flicker, "Roughness", 0.18)
    mel.set_material_instance_scalar_parameter_value(bulb_flicker, "UseCeilingPower", 1.0)
    mel.update_material_instance(bulb_flicker)
    asset_save_loaded(bulb_flicker, only_if_is_dirty=False)
    mi_lookup["MI_Emissive_Bulb_Flicker"] = bulb_flicker

    # L-Wing Breaker indicator bulbs (locked crimson -> restored emerald green)
    brk_red = create_material_instance("MI_Breaker_Indicator_Red", MAT_INST_DIR, m_emissive)
    mel.set_material_instance_vector_parameter_value(
        brk_red, "EmissiveTint", unreal.LinearColor(0.95, 0.10, 0.08, 1.0)
    )
    mel.set_material_instance_scalar_parameter_value(brk_red, "EmissiveIntensity", 11.0)
    mel.set_material_instance_scalar_parameter_value(brk_red, "Roughness", 0.14)
    mel.update_material_instance(brk_red)
    asset_save_loaded(brk_red, only_if_is_dirty=False)
    mi_lookup["MI_Breaker_Indicator_Red"] = brk_red

    brk_green = create_material_instance("MI_Breaker_Indicator_Green", MAT_INST_DIR, m_emissive)
    mel.set_material_instance_vector_parameter_value(
        brk_green, "EmissiveTint", unreal.LinearColor(0.18, 0.96, 0.44, 1.0)
    )
    mel.set_material_instance_scalar_parameter_value(brk_green, "EmissiveIntensity", 11.0)
    mel.set_material_instance_scalar_parameter_value(brk_green, "Roughness", 0.14)
    mel.update_material_instance(brk_green)
    asset_save_loaded(brk_green, only_if_is_dirty=False)
    mi_lookup["MI_Breaker_Indicator_Green"] = brk_green

    # Layered additive exterior rain-curtain MaterialInstances (strictly outside window & sealed gate)
    rain_specs = [
        ("MI_Rain_Streak_Near", (0.60, 0.86, 1.0), 7.5, 3.2, 1.5, 5.2, 2.3),
        ("MI_Rain_Streak_Mid", (0.50, 0.78, 1.0), 5.0, 4.0, 1.9, 6.4, 2.8),
        ("MI_Rain_Streak_Far", (0.40, 0.68, 0.96), 3.4, 5.0, 2.3, 7.6, 3.3),
    ]
    for r_name, r_rgb, r_int, u1, v1, u2, v2 in rain_specs:
        rmic = create_material_instance(r_name, MAT_INST_DIR, m_rain_streak)
        if rain_tex is not None:
            mel.set_material_instance_texture_parameter_value(rmic, "RainStreakTex", rain_tex)
            mel.set_material_instance_texture_parameter_value(rmic, "RainStreakTex2", rain_tex)
        mel.set_material_instance_vector_parameter_value(
            rmic, "RainTint", unreal.LinearColor(r_rgb[0], r_rgb[1], r_rgb[2], 1.0)
        )
        mel.set_material_instance_scalar_parameter_value(rmic, "RainIntensity", r_int)
        mel.set_material_instance_scalar_parameter_value(rmic, "TileU1", u1)
        mel.set_material_instance_scalar_parameter_value(rmic, "TileV1", v1)
        mel.set_material_instance_scalar_parameter_value(rmic, "TileU2", u2)
        mel.set_material_instance_scalar_parameter_value(rmic, "TileV2", v2)
        mel.update_material_instance(rmic)
        asset_save_loaded(rmic, only_if_is_dirty=False)
        mi_lookup[r_name] = rmic

    log_info(f"Created {len(mi_lookup)} architectural MaterialInstanceConstants (+bulb/breaker/rain variants).")

    # Build 8 Decal MaterialInstanceConstants
    decal_mi_lookup: Dict[str, Any] = {}
    for dec_id, dec_texs in decal_map.items():
        mi_name = f"MI_Decal_{dec_id}"
        mic = create_material_instance(mi_name, MAT_DECAL_DIR, m_decal)
        if dec_texs.get("albedo") is not None:
            mel.set_material_instance_texture_parameter_value(mic, "DecalAlbedo", dec_texs["albedo"])
        if dec_texs.get("normal") is not None:
            mel.set_material_instance_texture_parameter_value(mic, "DecalNormal", dec_texs["normal"])
        if dec_texs.get("roughness") is not None:
            mel.set_material_instance_texture_parameter_value(mic, "DecalRoughness", dec_texs["roughness"])
        dec_opacity = 0.44 if dec_id == "Leaking012A" else 0.56
        # Wet floor seepage decals get low roughness (~0.10-0.18) so UE5 Lumen traces sharp reflections below 0.40 cutoff
        dec_rough = 0.18 if dec_id in ("Leaking003", "Leaking012A", "Leaking016A") else 0.42
        mel.set_material_instance_scalar_parameter_value(mic, "DecalOpacity", dec_opacity)
        mel.set_material_instance_scalar_parameter_value(mic, "DecalRoughnessMult", dec_rough)
        mel.update_material_instance(mic)
        asset_save_loaded(mic, only_if_is_dirty=False)
        decal_mi_lookup[dec_id] = mic

    log_info(f"Created {len(decal_mi_lookup)} Decal MaterialInstanceConstants.")
    if cache is not None:
        cache.record_mi_group("arch_and_decals", arch_mi_fp)
        cache.stats["mis_rebuilt"] += len(mi_lookup) + len(decal_mi_lookup)
    return mi_lookup, decal_mi_lookup, masters


def bind_materials_to_meshes(
    mesh_manifest: Dict[str, Any],
    meshes: Dict[str, Any],
    mi_lookup: Dict[str, Any],
) -> None:
    """Bind every StaticMesh material slot precisely to its matching MI_* instance."""
    cache = _ACTIVE_BUILD_CACHE
    if (
        cache is not None
        and not cache.force_reimport
        and cache.stats["assets_imported"] == 0
        and cache.stats["mis_rebuilt"] == 0
    ):
        log_info("Cache HIT: skipped StaticMesh material slot re-binding (meshes & MIs unchanged).")
        return
    sorted_mi_names = sorted(mi_lookup.keys(), key=len, reverse=True)
    for mesh_id, sm in meshes.items():
        manifest_slots: List[str] = mesh_manifest["meshes"][mesh_id].get("material_slots", [])
        static_mats = list(safe_get_prop(sm, "static_materials") or [])
        bound_count = 0

        for idx, sm_slot in enumerate(static_mats):
            slot_name = str(safe_get_prop(sm_slot, "material_slot_name", "") or "")
            # 1) Exact match -> 2) strip .001 -> 3) substring match (Interchange prefix/suffix) -> 4) index order
            chosen_mi = mi_lookup.get(slot_name)
            if chosen_mi is None:
                clean_name = slot_name.split(".")[0]
                chosen_mi = mi_lookup.get(clean_name)
            if chosen_mi is None and slot_name:
                for cand_key in sorted_mi_names:
                    if cand_key in slot_name:
                        chosen_mi = mi_lookup[cand_key]
                        break
            if chosen_mi is None and idx < len(manifest_slots):
                chosen_mi = mi_lookup.get(manifest_slots[idx])

            # Keep repeated doorway/door meshes 100% pure Nanite by binding opaque dark reflective glass
            # to their minor transom/peephole glass slot (eliminates UE 5.9 Nanite+Translucent warnings).
            if (
                mesh_id in OPAQUE_GLASS_REMAP_MESHES
                and (slot_name.split(".")[0] == "MI_Glass_Dirty" or chosen_mi == mi_lookup.get("MI_Glass_Dirty"))
                and mi_lookup.get("MI_Exterior_WindowDark") is not None
            ):
                chosen_mi = mi_lookup["MI_Exterior_WindowDark"]

            if chosen_mi is not None:
                try:
                    sm.set_material(idx, chosen_mi)
                    bound_count += 1
                except Exception:
                    safe_set_prop(sm_slot, "material_interface", chosen_mi)
                    bound_count += 1
            else:
                log_warn(f"Unmatched slot [{idx}] '{slot_name}' on {mesh_id}")

        if hasattr(sm, "post_edit_change"):
            try:
                sm.post_edit_change()
            except Exception:
                pass
        asset_save_loaded(sm, only_if_is_dirty=False)
        log_info(f"Bound {bound_count}/{len(static_mats)} material slots on '{mesh_id}'.")


# ---------------------------------------------------------------------------
# Stage 2B: 1999 Clutter Props & Chinese Folk-Horror Decals (clutter_manifest.json)
# ---------------------------------------------------------------------------
def build_master_floor_cn_decal_material(default_tex: Any) -> Any:
    """Build M_Decal_CN_Floor (Deferred Decal) for dark wet floor puddle grime & cloth-shoe footprints."""
    mel = unreal.MaterialEditingLibrary
    mat = get_or_create_asset(
        "M_Decal_CN_Floor",
        MAT_MASTER_DIR,
        unreal.Material,
        unreal.MaterialFactoryNew(),
    )
    mel.delete_all_material_expressions(mat)
    safe_set_prop(mat, "blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    safe_set_prop(mat, "material_domain", unreal.MaterialDomain.MD_DEFERRED_DECAL)

    mst = unreal.MaterialSamplerType
    tex_albedo = create_tex_param(mat, "DecalAlbedo", default_tex, mst.SAMPLERTYPE_COLOR, -620, -140)
    tint = create_vector_param(mat, "DecalTint", (0.72, 0.72, 0.72, 1.0), -620, 120)
    opac = create_scalar_param(mat, "DecalOpacity", 0.72, -400, 260)
    rough = create_scalar_param(mat, "DecalRoughness", 0.06, -400, 380)

    col_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -220, -80)
    mel.connect_material_expressions(tex_albedo, "RGB", col_mul, "A")
    mel.connect_material_expressions(tint, "RGB", col_mul, "B")

    op_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -220, 120)
    mel.connect_material_expressions(tex_albedo, "A", op_mul, "A")
    mel.connect_material_expressions(opac, "", op_mul, "B")

    mel.connect_material_property(col_mul, "", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(op_mul, "", unreal.MaterialProperty.MP_OPACITY)
    mel.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)

    mel.layout_material_expressions(mat)
    _safe_recompile_material(mat)
    asset_save_loaded(mat, only_if_is_dirty=False)
    log_info("Built master material: /Game/Materials/Master/M_Decal_CN_Floor")
    return mat


def import_and_build_clutter_assets(
    clutter_manifest: Optional[Dict[str, Any]],
    masters: Dict[str, Any],
    arch_mi_lookup: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Import all 13 curated 1999 FBX clutter props, 23 prop PBR material sets (75 PNGs),
    and 8 crisp Chinese folk-horror RGBA decals, create all MaterialInstanceConstants
    (with Fresnel rim, glossy dark bucket water, and SSS paper cards), and bind every slot.
    """
    result: Dict[str, Any] = {
        "prop_meshes": {},
        "prop_mis": {},
        "cn_decal_mis": {},
        "cn_decal_textures": {},
    }
    if clutter_manifest is None:
        return result

    mel = unreal.MaterialEditingLibrary
    m_arch = masters["arch"]
    m_paper_sss = masters["paper_sss"]
    m_paper_card = masters["paper_card"]
    m_enamel_card = masters["enamel_card"]

    # 1. Import 23 Prop PBR texture sets & create MaterialInstanceConstants
    prop_rim_overrides: Dict[str, Tuple[float, Tuple[float, float, float]]] = {
        "MI_Prop_BicycleFrame": (0.52, (0.028, 0.054, 0.070)),
        "MI_Prop_BicycleChrome": (0.48, (0.026, 0.050, 0.066)),
        "MI_Prop_BicycleRust": (0.36, (0.020, 0.036, 0.044)),
        "MI_Prop_EnamelBucket": (0.38, (0.022, 0.044, 0.056)),
        "MI_Prop_DarkRippleWater": (0.42, (0.022, 0.048, 0.064)),
        "MI_Prop_EnamelBasin": (0.30, (0.018, 0.038, 0.048)),
        "MI_Prop_ThermosBody": (0.34, (0.028, 0.024, 0.028)),
        "MI_Prop_GasCylinder": (0.36, (0.020, 0.040, 0.052)),
        "MI_Prop_RedShoeSatin": (0.44, (0.065, 0.014, 0.016)),
        "MI_Prop_CardboardBox": (0.12, (0.012, 0.022, 0.028)),
        "MI_Prop_CrateWood": (0.14, (0.012, 0.022, 0.028)),
        "MI_Prop_WornStoolWood": (0.18, (0.014, 0.024, 0.030)),
        "MI_Prop_SuitcaseLeather": (0.20, (0.016, 0.026, 0.032)),
    }

    ensure_dir(MAT_PROP_DIR)
    cache = _ACTIVE_BUILD_CACHE
    prop_mi_names = list(clutter_manifest.get("prop_materials", {}).keys())
    prop_mesh_names = list(clutter_manifest.get("props", {}).keys())
    cn_decal_names = list(clutter_manifest.get("chinese_decals", {}).keys())
    clutter_fp = BuildCache.sha256_text(
        json.dumps(
            {
                "props": sorted(prop_mesh_names),
                "mats": sorted(prop_mi_names),
                "cn": sorted(cn_decal_names),
                "tex_budget_opt_v": 2,
                "masters_rebuilt": cache.stats["masters_rebuilt"] if cache else 1,
            },
            sort_keys=True,
        )
    )
    if cache is not None and not cache.force_reimport and cache.stats["masters_rebuilt"] == 0:
        all_clutter_ok = True
        for mat_id, spec in clutter_manifest.get("prop_materials", {}).items():
            dest_dir = spec.get("ue5_content_dir", f"{PROP_TEX_DEST_DIR}/{mat_id}")
            for map_type, rel_path in spec.get("maps", {}).items():
                src = resolve_raw_path(rel_path, base_is_project=True)
                if src.is_file() and not cache.is_asset_cached(src, f"{dest_dir}/T_{mat_id}_{map_type}"):
                    all_clutter_ok = False
                    break
            if not all_clutter_ok:
                break
        if all_clutter_ok:
            for prop_id, pspec in clutter_manifest.get("props", {}).items():
                src = resolve_raw_path(pspec["fbx_file"], base_is_project=True)
                if src.is_file() and not cache.is_asset_cached(src, f"{PROP_MESH_DEST_DIR}/{prop_id}"):
                    all_clutter_ok = False
                    break
        if all_clutter_ok:
            for dec_id, dspec in clutter_manifest.get("chinese_decals", {}).items():
                src = resolve_raw_path(dspec["png_path"], base_is_project=True)
                if src.is_file() and not cache.is_asset_cached(src, f"{DECAL_CN_TEX_DEST_DIR}/T_{dec_id}"):
                    all_clutter_ok = False
                    break
        expected_clutter_mis = (
            [f"{MAT_PROP_DIR}/{m}" for m in prop_mi_names]
            + [f"{MAT_DECAL_CN_DIR}/MI_{d}" for d in cn_decal_names]
            + [f"{PROP_MESH_DEST_DIR}/{p}" for p in prop_mesh_names]
        )
        if all_clutter_ok and cache.is_mi_group_cached("clutter_all", clutter_fp, expected_clutter_mis):
            for m in prop_mi_names:
                result["prop_mis"][m] = asset_load(f"{MAT_PROP_DIR}/{m}")
            for p in prop_mesh_names:
                result["prop_meshes"][p] = asset_load(f"{PROP_MESH_DEST_DIR}/{p}")
            for d in cn_decal_names:
                result["cn_decal_textures"][d] = asset_load(f"{DECAL_CN_TEX_DEST_DIR}/T_{d}")
                result["cn_decal_mis"][d] = asset_load(f"{MAT_DECAL_CN_DIR}/MI_{d}")
            skipped_tex = sum(len(s.get("maps", {})) for s in clutter_manifest.get("prop_materials", {}).values())
            cache.stats["assets_skipped"] += skipped_tex + len(prop_mesh_names) + len(cn_decal_names)
            cache.stats["mis_skipped"] += len(prop_mi_names) + len(cn_decal_names)
            cache.stats["masters_skipped"] += 1
            log_info(
                f"Cache HIT: loaded {len(result['prop_meshes'])} props, {len(result['prop_mis'])} prop MIs & {len(result['cn_decal_mis'])} CN decals (0 reimports)."
            )
            return result

    prop_tex_total = 0
    for mat_id, spec in clutter_manifest.get("prop_materials", {}).items():
        dest_dir = spec.get("ue5_content_dir", f"{PROP_TEX_DEST_DIR}/{mat_id}")
        normal_fmt = spec.get("normal_format", "directx")
        tex_set: Dict[str, Any] = {}
        for map_type, rel_path in spec.get("maps", {}).items():
            src = resolve_raw_path(rel_path, base_is_project=True)
            if not src.is_file():
                log_warn(f"Missing prop texture {src}")
                continue
            tex = run_import_task(src, dest_dir, f"T_{mat_id}_{map_type}")
            if tex is not None:
                # Small 1999 clutter props: cap albedo/normal at 1024 and linear masks at 512 for 8GB VRAM hygiene
                prop_cap = 512 if map_type in ("roughness", "ao", "metallic", "mask") else 1024
                configure_imported_texture(tex, map_type, normal_fmt, max_size_override=prop_cap)
                tex_set[map_type] = tex
                prop_tex_total += 1

        # Yellowed fallen notice paper sheets -> M_Paper_Subsurface (MSM_SUBSURFACE warm paper glow!)
        if mat_id == "MI_Prop_YellowedPaper":
            mic = create_material_instance(mat_id, MAT_PROP_DIR, m_paper_sss)
            if tex_set.get("albedo") is not None:
                mel.set_material_instance_texture_parameter_value(mic, "AlbedoTex", tex_set["albedo"])
            if tex_set.get("normal") is not None:
                mel.set_material_instance_texture_parameter_value(mic, "NormalTex", tex_set["normal"])
            if tex_set.get("roughness") is not None:
                mel.set_material_instance_texture_parameter_value(mic, "RoughnessTex", tex_set["roughness"])
            mel.set_material_instance_vector_parameter_value(
                mic, "BaseColorTint", unreal.LinearColor(0.92, 0.90, 0.86, 1.0)
            )
            mel.set_material_instance_scalar_parameter_value(mic, "TintStrength", 0.20)
            mel.set_material_instance_scalar_parameter_value(
                mic, "NormalStrength", float(spec.get("normal_strength", 0.95))
            )
            mel.set_material_instance_scalar_parameter_value(
                mic, "RoughnessMult", float(spec.get("roughness_mult", 0.92))
            )
            mel.set_material_instance_scalar_parameter_value(mic, "UV_Tiling_U", 1.0)
            mel.set_material_instance_scalar_parameter_value(mic, "UV_Tiling_V", 1.0)
            mel.set_material_instance_vector_parameter_value(
                mic, "SubsurfaceColor", unreal.LinearColor(0.75, 0.56, 0.30, 1.0)
            )
            mel.set_material_instance_scalar_parameter_value(mic, "SubsurfaceStrength", 0.28)
            mel.set_material_instance_scalar_parameter_value(mic, "SubsurfaceOpacity", 0.70)
            mel.update_material_instance(mic)
            asset_save_loaded(mic, only_if_is_dirty=False)
            result["prop_mis"][mat_id] = mic
            continue

        mic = create_material_instance(mat_id, MAT_PROP_DIR, m_arch)
        if tex_set.get("albedo") is not None:
            mel.set_material_instance_texture_parameter_value(mic, "AlbedoTex", tex_set["albedo"])
        if tex_set.get("normal") is not None:
            mel.set_material_instance_texture_parameter_value(mic, "NormalTex", tex_set["normal"])
        if tex_set.get("roughness") is not None:
            mel.set_material_instance_texture_parameter_value(mic, "RoughnessTex", tex_set["roughness"])

        mel.set_material_instance_scalar_parameter_value(mic, "AOStrength", 0.0)
        mel.set_material_instance_scalar_parameter_value(mic, "PuddleStrength", 0.0)
        mel.set_material_instance_scalar_parameter_value(mic, "UV_Tiling_U", 1.0)
        mel.set_material_instance_scalar_parameter_value(mic, "UV_Tiling_V", 1.0)

        # Preserve authentic hand-painted prop albedo (only slight atmospheric dust damping where bright)
        tint_rgb = (1.0, 1.0, 1.0)
        tint_str = 0.0
        rough_mult = float(spec.get("roughness_mult", 0.92))
        rough_add = 0.0
        if mat_id == "MI_Prop_DarkRippleWater":
            # Mirror-glossy ink-dark standing rainwater inside leak bucket
            tint_rgb = (0.35, 0.42, 0.44)
            tint_str = 0.45
            rough_mult = 0.14
            rough_add = 0.0
        elif mat_id == "MI_Prop_RedShoeSatin":
            # Haunting rich crimson embroidered silk shoes (stand out clearly on wet puddle edge)
            tint_rgb = (1.0, 0.90, 0.90)
            tint_str = 0.08
            rough_mult = 0.56
        elif mat_id == "MI_Prop_BicycleFrame":
            # Catch subtle specular glint on leaning black-lacquer steel tubes & spokes in shadow
            rough_mult = 0.68

        mel.set_material_instance_vector_parameter_value(
            mic, "BaseColorTint", unreal.LinearColor(tint_rgb[0], tint_rgb[1], tint_rgb[2], 1.0)
        )
        mel.set_material_instance_scalar_parameter_value(mic, "TintStrength", tint_str)
        mel.set_material_instance_scalar_parameter_value(
            mic, "NormalStrength", float(spec.get("normal_strength", 1.0))
        )
        mel.set_material_instance_scalar_parameter_value(mic, "RoughnessMult", rough_mult)
        mel.set_material_instance_scalar_parameter_value(mic, "RoughnessAdd", rough_add)

        if tex_set.get("metallic") is not None:
            mel.set_material_instance_texture_parameter_value(mic, "MetallicTex", tex_set["metallic"])
            mel.set_material_instance_scalar_parameter_value(mic, "UseMetallicMap", 1.0)
            mel.set_material_instance_scalar_parameter_value(mic, "Metallic", 0.0)
            if hasattr(mel, "set_material_instance_static_switch_parameter_value"):
                mel.set_material_instance_static_switch_parameter_value(mic, "bUseMetallicMap", True)
        else:
            mel.set_material_instance_scalar_parameter_value(mic, "UseMetallicMap", 0.0)
            mel.set_material_instance_scalar_parameter_value(
                mic, "Metallic", float(spec.get("metallic_scalar", 0.0))
            )
            if hasattr(mel, "set_material_instance_static_switch_parameter_value"):
                mel.set_material_instance_static_switch_parameter_value(mic, "bUseMetallicMap", False)
        if hasattr(mel, "set_material_instance_static_switch_parameter_value"):
            mel.set_material_instance_static_switch_parameter_value(mic, "bUseWetPuddle", False)

        rim_i, rim_rgb = prop_rim_overrides.get(mat_id, (0.10, (0.012, 0.022, 0.030)))
        mel.set_material_instance_scalar_parameter_value(mic, "RimIntensity", rim_i)
        mel.set_material_instance_vector_parameter_value(
            mic, "RimColor", unreal.LinearColor(rim_rgb[0], rim_rgb[1], rim_rgb[2], 1.0)
        )

        mel.update_material_instance(mic)
        asset_save_loaded(mic, only_if_is_dirty=False)
        result["prop_mis"][mat_id] = mic

    log_info(
        f"Imported {prop_tex_total} prop PBR PNGs & built {len(result['prop_mis'])} prop MaterialInstanceConstants."
    )

    # 2. Import 13 FBX clutter prop meshes & bind every material slot cleanly
    ensure_dir(PROP_MESH_DEST_DIR)
    use_interchange = is_interchange_fbx_enabled()
    fbx_opt_nanite = build_fbx_import_options(build_nanite=True)
    fbx_opt_std = build_fbx_import_options(build_nanite=False)
    interchange_pipeline = build_interchange_fbx_pipeline() if use_interchange else None

    combined_mi = dict(arch_mi_lookup)
    combined_mi.update(result["prop_mis"])
    sorted_mi_keys = sorted(combined_mi.keys(), key=len, reverse=True)

    for prop_id, pspec in clutter_manifest.get("props", {}).items():
        src = resolve_raw_path(pspec["fbx_file"], base_is_project=True)
        if not src.is_file():
            log_warn(f"Missing prop FBX: {src}")
            continue
        want_nanite = bool(pspec.get("nanite_recommended", True))
        opts = fbx_opt_nanite if want_nanite else fbx_opt_std
        sm = None
        if use_interchange:
            sm = import_fbx_via_interchange(src, PROP_MESH_DEST_DIR, prop_id, interchange_pipeline)
        if sm is None:
            sm = run_import_task(
                src, PROP_MESH_DEST_DIR, prop_id, options=opts, expected_class=unreal.StaticMesh
            )
        if sm is None:
            log_err(f"Failed to import prop StaticMesh '{prop_id}' from {src}")
            continue

        # Configure Nanite with zero decimation fallback (1.0)
        sm_sub = get_subsystem("StaticMeshEditorSubsystem")
        nanite_settings = None
        if sm_sub is not None and hasattr(sm_sub, "get_nanite_settings"):
            try:
                nanite_settings = sm_sub.get_nanite_settings(sm)
            except Exception:
                nanite_settings = None
        if nanite_settings is None:
            nanite_settings = safe_get_prop(sm, "nanite_settings")
        if nanite_settings is not None:
            safe_set_prop(nanite_settings, "enabled", want_nanite)
            if want_nanite:
                if hasattr(unreal, "NaniteFallbackTarget"):
                    safe_set_prop(
                        nanite_settings,
                        "fallback_target",
                        unreal.NaniteFallbackTarget.PERCENT_TRIANGLES,
                    )
                safe_set_prop(nanite_settings, "fallback_percent_triangles", 1.0)
            if sm_sub is not None and hasattr(sm_sub, "set_nanite_settings"):
                try:
                    sm_sub.set_nanite_settings(sm, nanite_settings, True)
                except Exception:
                    safe_set_prop(sm, "nanite_settings", nanite_settings)
            else:
                safe_set_prop(sm, "nanite_settings", nanite_settings)

        # Bind all material slots from clutter_manifest.material_slot_map / material_slots
        slot_map: Dict[str, Any] = pspec.get("material_slot_map", {})
        manifest_slots: List[str] = pspec.get("material_slots", [])
        static_mats = list(safe_get_prop(sm, "static_materials") or [])
        bound = 0
        for idx, sm_slot in enumerate(static_mats):
            sname = str(safe_get_prop(sm_slot, "material_slot_name", "") or "")
            clean_name = sname.split(".")[0]
            chosen = combined_mi.get(sname) or combined_mi.get(clean_name)
            if chosen is None and clean_name in slot_map:
                entry = slot_map[clean_name]
                ref_key = entry.get("material_id") or entry.get("existing_mi")
                if ref_key:
                    chosen = combined_mi.get(ref_key)
            if chosen is None and sname:
                for cand in sorted_mi_keys:
                    if cand in sname:
                        chosen = combined_mi[cand]
                        break
            if chosen is None and idx < len(manifest_slots):
                chosen = combined_mi.get(manifest_slots[idx])

            if chosen is not None:
                try:
                    sm.set_material(idx, chosen)
                    bound += 1
                except Exception:
                    safe_set_prop(sm_slot, "material_interface", chosen)
                    bound += 1
            else:
                log_warn(f"Unmatched prop material slot [{idx}] '{sname}' on '{prop_id}'")

        if hasattr(sm, "post_edit_change"):
            try:
                sm.post_edit_change()
            except Exception:
                pass
        asset_save_loaded(sm, only_if_is_dirty=False)
        result["prop_meshes"][prop_id] = sm
        log_info(f"Imported prop '{prop_id}' ({pspec.get('triangles', 0)} tris), bound {bound}/{len(static_mats)} slots.")

    # 3. Import 8 Chinese Folk-Horror RGBA decals & build SSS Paper / Glossy Enamel / Floor Decal MIs
    ensure_dir(DECAL_CN_TEX_DEST_DIR)
    ensure_dir(MAT_DECAL_CN_DIR)
    cn_decals = clutter_manifest.get("chinese_decals", {})
    floor_decal_master = None
    for dec_id, dspec in cn_decals.items():
        src = resolve_raw_path(dspec["png_path"], base_is_project=True)
        if not src.is_file():
            log_warn(f"Missing CN decal PNG: {src}")
            continue
        tex = run_import_task(src, DECAL_CN_TEX_DEST_DIR, f"T_{dec_id}")
        if tex is None:
            continue
        # Cap CN folk wall notices/couplets/footprints at 1024 (razor sharp CJK text, trims 1536 bloat)
        configure_imported_texture(tex, "albedo", "directx", max_size_override=1024)
        result["cn_decal_textures"][dec_id] = tex

        is_paper = bool(dspec.get("is_subsurface_paper", False))
        is_floor = "Floor" in dec_id or "Footprint" in dec_id
        mi_name = f"MI_{dec_id}"

        if is_floor:
            if floor_decal_master is None:
                floor_decal_master = _build_or_load_master(
                    "M_Decal_CN_Floor", build_master_floor_cn_decal_material, tex
                )
            mic = create_material_instance(mi_name, MAT_DECAL_CN_DIR, floor_decal_master)
            mel.set_material_instance_texture_parameter_value(mic, "DecalAlbedo", tex)
            mel.set_material_instance_vector_parameter_value(
                mic, "DecalTint", unreal.LinearColor(0.58, 0.60, 0.62, 1.0)
            )
            mel.set_material_instance_scalar_parameter_value(mic, "DecalOpacity", 0.72)
            mel.set_material_instance_scalar_parameter_value(
                mic, "DecalRoughness", float(dspec.get("roughness", 0.06))
            )
        elif is_paper:
            # Real backlit paper/couplet SSS via M_Paper_Subsurface_Card (MSM_TWO_SIDED_FOLIAGE)
            mic = create_material_instance(mi_name, MAT_DECAL_CN_DIR, m_paper_card)
            mel.set_material_instance_texture_parameter_value(mic, "PaperAlbedo", tex)
            if "Couplet" in dec_id or "Fu" in dec_id:
                mel.set_material_instance_vector_parameter_value(
                    mic, "PaperTint", unreal.LinearColor(0.76, 0.72, 0.70, 1.0)
                )
                mel.set_material_instance_vector_parameter_value(
                    mic, "SubsurfaceTint", unreal.LinearColor(0.72, 0.14, 0.08, 1.0)
                )
                mel.set_material_instance_scalar_parameter_value(mic, "SubsurfaceStrength", 0.34)
            else:
                # Yellowed 1999 demolition notice paper
                mel.set_material_instance_vector_parameter_value(
                    mic, "PaperTint", unreal.LinearColor(0.78, 0.76, 0.72, 1.0)
                )
                mel.set_material_instance_vector_parameter_value(
                    mic, "SubsurfaceTint", unreal.LinearColor(0.88, 0.68, 0.38, 1.0)
                )
                mel.set_material_instance_scalar_parameter_value(mic, "SubsurfaceStrength", 0.36)
            mel.set_material_instance_scalar_parameter_value(
                mic, "PaperRoughness", float(dspec.get("roughness", 0.84))
            )
        else:
            # Crisp 1999 glossy baked enamel door number plaques (101/102/103/104)
            mic = create_material_instance(mi_name, MAT_DECAL_CN_DIR, m_enamel_card)
            mel.set_material_instance_texture_parameter_value(mic, "PlaqueAlbedo", tex)
            mel.set_material_instance_vector_parameter_value(
                mic, "PlaqueTint", unreal.LinearColor(0.78, 0.80, 0.78, 1.0)
            )
            mel.set_material_instance_scalar_parameter_value(
                mic, "PlaqueRoughness", float(dspec.get("roughness", 0.28))
            )
            mel.set_material_instance_scalar_parameter_value(
                mic, "PlaqueMetallic", float(dspec.get("metallic", 0.15))
            )

        mel.update_material_instance(mic)
        asset_save_loaded(mic, only_if_is_dirty=False)
        result["cn_decal_mis"][dec_id] = mic

    if cache is not None:
        cache.record_mi_group("clutter_all", clutter_fp)
        cache.stats["mis_rebuilt"] += len(result["prop_mis"]) + len(result["cn_decal_mis"])
    log_info(f"Built {len(result['cn_decal_mis'])} Chinese folk-horror decal/card MaterialInstanceConstants.")
    return result


def _detect_plane_uv_axes(plane_sm: Any) -> Tuple[Tuple[float, float, float], Tuple[float, float, float]]:
    """
    Query /Engine/BasicShapes/Plane mesh description to determine exact local axes for +U (image right)
    and +V (image down). Falls back to UE5 standard Plane layout: +U=(0,1,0), +V=(-1,0,0).
    """
    default_u = (0.0, 1.0, 0.0)
    default_v = (-1.0, 0.0, 0.0)
    if plane_sm is None or not hasattr(plane_sm, "get_static_mesh_description"):
        return default_u, default_v
    try:
        desc = plane_sm.get_static_mesh_description(0)
        if desc is None:
            return default_u, default_v
        verts: List[Tuple[Tuple[float, float, float], Tuple[float, float]]] = []
        v_count = desc.get_vertex_count()
        for vi in range(v_count):
            vid = unreal.VertexID(vi)
            pos = desc.get_vertex_position(vid)
            insts = list(desc.get_vertex_vertex_instances(vid) or [])
            if not insts:
                continue
            uv = desc.get_vertex_instance_uv(insts[0], 0)
            verts.append(((float(pos.x), float(pos.y), float(pos.z)), (float(uv.x), float(uv.y))))
        if len(verts) >= 3:
            # Find pair with dU > 0.5, |dV| < 0.2 and pair with dV > 0.5, |dU| < 0.2
            u_vec = None
            v_vec = None
            for i in range(len(verts)):
                for j in range(len(verts)):
                    if i == j:
                        continue
                    (x0, y0, z0), (u0, v0) = verts[i]
                    (x1, y1, z1), (u1, v1) = verts[j]
                    du, dv = u1 - u0, v1 - v0
                    dx, dy, dz = x1 - x0, y1 - y0, z1 - z0
                    mag = math.sqrt(dx * dx + dy * dy + dz * dz)
                    if mag < 1.0:
                        continue
                    if du > 0.5 and abs(dv) < 0.2 and u_vec is None:
                        u_vec = (round(dx / mag), round(dy / mag), round(dz / mag))
                    if dv > 0.5 and abs(du) < 0.2 and v_vec is None:
                        v_vec = (round(dx / mag), round(dy / mag), round(dz / mag))
            if u_vec is not None and v_vec is not None:
                log_info(f"Detected BasicShapes/Plane UV axes: +U={u_vec}, +V={v_vec}")
                return (float(u_vec[0]), float(u_vec[1]), float(u_vec[2])), (
                    float(v_vec[0]),
                    float(v_vec[1]),
                    float(v_vec[2]),
                )
    except Exception as exc:
        log_warn(f"BasicShapes/Plane UV inspection fallback ({exc}); using standard UE5 Plane UV axes.")
    return default_u, default_v


def _compute_wall_card_transform(
    wall_normal: Tuple[float, float, float],
    dims_cm: Tuple[float, float],
    plane_u_axis: Tuple[float, float, float],
    plane_v_axis: Tuple[float, float, float],
) -> Tuple[Any, Tuple[float, float, float]]:
    """
    Compute exact Rotator and Scale for /Engine/BasicShapes/Plane (100x100cm, normal +Z) so that:
      - Front face (+Z) points along wall_normal (out into corridor)
      - Image +U (left->right) aligns with viewer's RIGHT = (ny, -nx, 0)
      - Image -V (bottom->top) aligns with world UP = (0, 0, 1)
    Guarantees 100% upright, right-reading Chinese text on North/South/East/West walls!
    """
    nx, ny, nz = wall_normal
    n_len = max(math.sqrt(nx * nx + ny * ny + nz * nz), 1e-4)
    nx, ny, nz = nx / n_len, ny / n_len, nz / n_len

    w_right = (ny, -nx, 0.0)     # Viewer's right when facing wall (-N)
    w_down = (0.0, 0.0, -1.0)    # World down (+V in texture coordinates)
    w_norm = (nx, ny, 0.0)       # Outward wall normal (+Z of Plane)

    # Map local X, Y axes of Plane to world space via dot product with plane_u_axis and plane_v_axis
    # local_axis = (ax, ay, 0) -> world_dir = dot(local_axis, u)*w_right + dot(local_axis, v)*w_down
    def _local_to_world(lx: float, ly: float) -> Tuple[float, float, float]:
        cu = lx * plane_u_axis[0] + ly * plane_u_axis[1]
        cv = lx * plane_v_axis[0] + ly * plane_v_axis[1]
        return (
            cu * w_right[0] + cv * w_down[0],
            cu * w_right[1] + cv * w_down[1],
            cu * w_right[2] + cv * w_down[2],
        )

    wx = _local_to_world(1.0, 0.0)
    wy = _local_to_world(0.0, 1.0)
    # Verify handedness: wx x wy should equal +w_norm; if opposite, plane is viewed from back (two_sided handles it)
    cx = wx[1] * wy[2] - wx[2] * wy[1]
    cy = wx[2] * wy[0] - wx[0] * wy[2]
    cz = wx[0] * wy[1] - wx[1] * wy[0]
    dot_n = cx * w_norm[0] + cy * w_norm[1] + cz * w_norm[2]

    width_cm, height_cm = float(dims_cm[0]), float(dims_cm[1])
    # Width scales along whichever local axis carries U; height scales along whichever carries V
    sx = (width_cm if abs(plane_u_axis[0]) > 0.5 else height_cm) / 100.0
    sy = (width_cm if abs(plane_u_axis[1]) > 0.5 else height_cm) / 100.0

    if dot_n >= 0.0:
        rot = unreal.MathLibrary.make_rot_from_xy(
            unreal.Vector(wx[0], wx[1], wx[2]),
            unreal.Vector(wy[0], wy[1], wy[2]),
        )
    else:
        # Mirror-safe fallback using Z=w_norm and X=wx (rarely hit unless Plane UVs were mirrored)
        rot = unreal.MathLibrary.make_rot_from_xz(
            unreal.Vector(wx[0], wx[1], wx[2]),
            unreal.Vector(w_norm[0], w_norm[1], w_norm[2]),
        )
        sy = -sy

    return rot, (sx, sy, 1.0)


def spawn_clutter_and_cn_decals(
    clutter_manifest: Optional[Dict[str, Any]],
    clutter_assets: Dict[str, Any],
) -> Tuple[int, int, Tuple[float, float, float]]:
    """
    Spawn all 20 grounded 1999 clutter prop instances and 11 Chinese folk-horror decals/cards
    (enamel door plaques 101-104, SSS crimson couplets/Fu/1999 demolition notices, wet footprints).
    Returns (props_spawned, cn_decals_spawned, primary_leak_bucket_location).
    """
    bucket_loc: Tuple[float, float, float] = (644.0, -93.0, 28.0)
    if clutter_manifest is None:
        return 0, 0, bucket_loc

    prop_meshes = clutter_assets.get("prop_meshes", {})
    cn_decal_mis = clutter_assets.get("cn_decal_mis", {})

    # 1. Spawn grounded 1999 clutter prop instances
    prop_count = 0
    for inst in clutter_manifest.get("prop_instances", []):
        prop_id = inst.get("prop_id", "")
        sm = prop_meshes.get(prop_id)
        if sm is None:
            log_warn(f"Skipping prop instance '{inst.get('id')}': missing StaticMesh '{prop_id}'")
            continue
        loc = list(inst["loc"])
        rot_pyr = list(inst["rot"])  # [pitch, yaw, roll] per clutter_manifest coordinate_convention
        scale = inst.get("scale", [1.0, 1.0, 1.0])
        # Art-direction hero framing nudge: pull red embroidered shoes onto the flashlight puddle edge
        # outside Door 101 so they read chillingly in Shot 1 (still keeps >120cm center walking lane clear!)
        if inst["id"] == "Prop_RedShoes_Door101":
            loc = [612.0, -56.0, 0.0]
            rot_pyr = [0.0, 38.0, 0.0]
        rot = unreal.Rotator(roll=float(rot_pyr[2]), pitch=float(rot_pyr[0]), yaw=float(rot_pyr[1]))
        actor = spawn_actor(
            unreal.StaticMeshActor,
            (float(loc[0]), float(loc[1]), float(loc[2])),
            rot,
            label=inst["id"],
            folder="02_ClutterProps",
        )
        if actor is not None:
            smc = safe_get_prop(actor, "static_mesh_component")
            if smc is not None:
                smc.set_static_mesh(sm)
                if hasattr(unreal, "ComponentMobility"):
                    safe_set_prop(smc, "mobility", unreal.ComponentMobility.STATIC)
                safe_set_prop(smc, "cast_shadow", bool(inst.get("cast_shadow", True)))
                safe_set_prop(smc, "affect_distance_field_lighting", False)
                safe_set_prop(smc, "generate_overlap_events", False)
                if hasattr(unreal, "CanBeCharacterBase"):
                    safe_set_prop(smc, "can_character_step_up_on", unreal.CanBeCharacterBase.ECB_NO)
                safe_set_prop(smc, "ld_max_draw_distance", 1800.0)
                if hasattr(smc, "set_cull_distance"):
                    try:
                        smc.set_cull_distance(1800.0)
                    except Exception:
                        pass
                if not bool(inst.get("collision", True)) and hasattr(unreal, "CollisionEnabled"):
                    try:
                        smc.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
                        smc.set_collision_profile_name("NoCollision", False)
                    except Exception:
                        pass
                    safe_set_prop(smc, "can_ever_affect_navigation", False)
            actor.set_actor_scale3d(unreal.Vector(float(scale[0]), float(scale[1]), float(scale[2])))
            prop_count += 1
            if inst["id"] == "Prop_LeakBucket_Bay3N":
                bucket_loc = (float(loc[0]), float(loc[1]), float(loc[2]) + 28.0)

    log_info(f"Spawned {prop_count} grounded 1999 clutter prop instances.")

    # 2. Spawn 11 Chinese folk-horror decals (wall plaques/SSS paper cards on Plane + floor wet footprints on DecalActor)
    plane_sm = asset_load("/Engine/BasicShapes/Plane")
    plane_u, plane_v = _detect_plane_uv_axes(plane_sm)
    cn_count = 0

    for pl in clutter_manifest.get("chinese_decal_placements", []):
        dec_id = pl.get("decal_id", "")
        mi = cn_decal_mis.get(dec_id)
        if mi is None:
            continue
        loc = pl["loc"]
        wn = pl.get("wall_normal", [0.0, 0.0, 1.0])
        is_floor = abs(float(wn[2])) > 0.5

        if is_floor:
            rot_pyr = pl["rot"]
            size = pl["size"]
            rot = unreal.Rotator(roll=float(rot_pyr[2]), pitch=float(rot_pyr[0]), yaw=float(rot_pyr[1]))
            actor = spawn_actor(
                unreal.DecalActor,
                (float(loc[0]), float(loc[1]), float(loc[2])),
                rot,
                label=pl["id"],
                folder="02_Decals_CN",
            )
            if actor is not None:
                comp = safe_get_prop(actor, "decal")
                if comp is not None:
                    safe_set_prop(comp, "decal_material", mi)
                    safe_set_prop(comp, "decal_size", unreal.Vector(float(size[0]), float(size[1]), float(size[2])))
                    safe_set_prop(comp, "fade_screen_size", 0.012)
                cn_count += 1
        elif plane_sm is not None:
            # Mount crisp wall-flush quad 0.45cm proud along wall_normal (zero Z-fighting, upright text, real SSS!)
            nx, ny, nz = float(wn[0]), float(wn[1]), float(wn[2])
            dims = pl.get("dimensions_cm", [24.0, 24.0])
            loc_adj = [float(loc[0]), float(loc[1]), float(loc[2])]
            # Shift L-Wing notice onto intact damp plaster clear of recessed brick spall cavity in Shot 3
            if pl["id"] == "CN_Notice_1999_WingE":
                loc_adj[1] = 336.0
                loc_adj[2] = 158.0
            card_loc = (
                loc_adj[0] + nx * 0.45,
                loc_adj[1] + ny * 0.45,
                loc_adj[2] + nz * 0.45,
            )
            card_rot, card_scale = _compute_wall_card_transform(
                (nx, ny, nz), (float(dims[0]), float(dims[1])), plane_u, plane_v
            )
            actor = spawn_actor(
                unreal.StaticMeshActor,
                card_loc,
                card_rot,
                label=pl["id"],
                folder="02_Decals_CN",
            )
            if actor is not None:
                smc = safe_get_prop(actor, "static_mesh_component")
                if smc is not None:
                    smc.set_static_mesh(plane_sm)
                    smc.set_material(0, mi)
                    if hasattr(unreal, "ComponentMobility"):
                        safe_set_prop(smc, "mobility", unreal.ComponentMobility.STATIC)
                    safe_set_prop(smc, "cast_shadow", False)
                    safe_set_prop(smc, "affect_distance_field_lighting", False)
                    safe_set_prop(smc, "generate_overlap_events", False)
                    if hasattr(unreal, "CanBeCharacterBase"):
                        safe_set_prop(smc, "can_character_step_up_on", unreal.CanBeCharacterBase.ECB_NO)
                    safe_set_prop(smc, "ld_max_draw_distance", 1800.0)
                    if hasattr(smc, "set_cull_distance"):
                        try:
                            smc.set_cull_distance(1800.0)
                        except Exception:
                            pass
                    if hasattr(unreal, "CollisionEnabled"):
                        try:
                            smc.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
                            smc.set_collision_profile_name("NoCollision", False)
                        except Exception:
                            pass
                        safe_set_prop(smc, "can_ever_affect_navigation", False)
                actor.set_actor_scale3d(unreal.Vector(*card_scale))
                cn_count += 1

    log_info(f"Placed {cn_count} Chinese folk-horror plaques, SSS paper notices/couplets & floor decals.")
    return prop_count, cn_count, bucket_loc


# ---------------------------------------------------------------------------
# Stage 3: Playable First-Person Pawn Blueprint + GameMode (Zero C++ Needed)
# ---------------------------------------------------------------------------
def add_blueprint_component(
    sub_sys: Any,
    bp: Any,
    parent_handle: Any,
    comp_class: Any,
    comp_name: str,
) -> Tuple[Any, Any]:
    """Add a component to a Blueprint via UE5 SubobjectDataSubsystem."""
    params = unreal.AddNewSubobjectParams()
    safe_set_prop(params, "parent_handle", parent_handle)
    safe_set_prop(params, "new_class", comp_class)
    safe_set_prop(params, "blueprint_context", bp)
    new_handle, fail_reason = sub_sys.add_new_subobject(params)
    if fail_reason and str(fail_reason).strip():
        log_warn(f"Subobject '{comp_name}' warning: {fail_reason}")
    if hasattr(sub_sys, "rename_subobject"):
        try:
            sub_sys.rename_subobject(new_handle, unreal.Text(comp_name))
        except Exception:
            pass

    comp_obj = None
    data_lib = getattr(unreal, "SubobjectDataBlueprintFunctionLibrary", None)
    if data_lib is not None:
        try:
            data = data_lib.get_data(new_handle)
            comp_obj = data_lib.get_object_for_blueprint(data, bp)
            if comp_obj is None:
                comp_obj = data_lib.get_object(data)
        except Exception:
            comp_obj = None
    return new_handle, comp_obj


# ---------------------------------------------------------------------------
# Stage 2C: Character & First-Person Viewmodel Assets (characters_manifest.json)
# ---------------------------------------------------------------------------
def generate_and_import_hud_textures() -> Dict[str, Any]:
    """
    Generate crisp 1999 Chinese folk-horror RGBA HUD PNGs via Pillow and import into
    /Game/Textures/HUD/ for razor-sharp zero-tofu CJK typography in BP_PTHorrorHUD:
      - REC badge, [Tab] Rule Card, 4 Household Meter Inspection Cards (101..104)
      - 0/4..4/4 Progress + Battery trough strips, Red-Lamp Taboo warning banner
      - 5 [E] interaction prompts, 10 Chinese feedback toasts, Death & 1F Complete cards
    """
    HUD_SRC_DIR.mkdir(parents=True, exist_ok=True)

    gen_script = r'''
import io, os, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

out_dir = Path(sys.argv[1])
out_dir.mkdir(parents=True, exist_ok=True)

def save_if_changed(pil_img, path):
    buf = io.BytesIO()
    pil_img.save(buf, format="PNG")
    data = buf.getvalue()
    p = Path(path)
    if not p.is_file() or p.read_bytes() != data:
        p.write_bytes(data)

Image.Image._orig_save = Image.Image.save
def _smart_save(self, fp, *a, **kw):
    if isinstance(fp, (str, Path)) and str(fp).lower().endswith(".png") and not a and not kw:
        save_if_changed(self, fp)
    else:
        Image.Image._orig_save(self, fp, *a, **kw)
Image.Image.save = _smart_save

def load_font(size, bold=False):
    candidates = [
        "C:/Windows/Fonts/msyhbd.ttc" if bold else "C:/Windows/Fonts/msyh.ttc",
        "C:/Windows/Fonts/simsun.ttc",
        "C:/Windows/Fonts/simhei.ttf",
        "C:/Windows/Fonts/arial.ttf",
    ]
    for fp in candidates:
        if os.path.isfile(fp):
            try:
                return ImageFont.truetype(fp, size)
            except Exception:
                pass
    return ImageFont.load_default()

def draw_centered_text(draw, cx, y, text, font, fill):
    bbox = draw.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    draw.text((cx - tw / 2, y), text, font=font, fill=fill)

# 1. Top-left 1999 Camcorder / Duty REC Badge (580x110 RGBA)
img = Image.new("RGBA", (580, 110), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle([4, 4, 575, 105], radius=4, fill=(8, 10, 14, 168), outline=(176, 162, 136, 125), width=1)
d.ellipse([20, 20, 38, 38], fill=(214, 30, 26, 240), outline=(255, 118, 100, 195), width=1)
d.text((50, 13), "REC · 1F 幸福里404", font=load_font(26, bold=True), fill=(240, 232, 212, 244))
d.text((386, 20), "1999-11-27 00:14", font=load_font(16, bold=False), fill=(182, 174, 154, 215))
d.line([(20, 56), (558, 56)], fill=(176, 162, 136, 78), width=1)
d.text((20, 66), "[F] 手电  [E] 调查  [1/2] 抄表  [Tab] 守则  [P/Esc] 暂停", font=load_font(16, bold=False), fill=(204, 196, 176, 222))
img.save(str(out_dir / "T_HUD_RecBadge.png"))

# 2. Top-right 1F Progress + Battery Trough Strips (420x104 RGBA, 0..4)
prog_subtitles = [
    "前往左侧总电表箱核销四户",
    "已完成 1 户 · 继续查验电表",
    "已完成 2 户 · 警惕红灯异动",
    "仅剩 1 户 · 切勿核销异常表",
    "全部核销 · 前往 L拐角拉合配电闸",
]
for n in range(5):
    p = Image.new("RGBA", (420, 104), (0, 0, 0, 0))
    pd = ImageDraw.Draw(p)
    border = (102, 212, 134, 185) if n == 4 else (176, 162, 136, 128)
    pd.rounded_rectangle([4, 4, 415, 99], radius=4, fill=(8, 10, 14, 172), outline=border, width=1)
    title_col = (144, 236, 168, 246) if n == 4 else (240, 230, 206, 244)
    pd.text((18, 12), f"1F 抄表进度：{n} / 4", font=load_font(22, bold=True), fill=title_col)
    pd.text((18, 43), prog_subtitles[n], font=load_font(14, bold=False), fill=(196, 186, 164, 218))
    # Battery label + dark recessed trough (live bar drawn dynamically via HUD.DrawRect!)
    pd.text((18, 70), "手电电量", font=load_font(14, bold=True), fill=(214, 198, 162, 225))
    pd.rectangle([92, 72, 398, 88], fill=(24, 24, 26, 220), outline=(146, 136, 114, 160), width=1)
    p.save(str(out_dir / f"T_HUD_Progress_{n}.png"))

# 3. 4 Authentic 1999 Household Meter Inspection Cards (620x440 RGBA)
meters = [
    {
        "file": "T_HUD_Meter_101.png",
        "room": "101 室",
        "tag": "户表查验（1 / 4）",
        "digits": "0 1 8 4 . 2",
        "anomaly": False,
        "disc_note": "铝盘缓慢正转 · 铅封完好无破损",
        "status_lines": [
            "表壳状态：铁壳干燥，玻璃洁净无水雾渗灰",
            "台账核对：上月余度 0162.8，本月读数吻合",
        ],
        "zhou_note": "老周笔迹：慢转才是活电，按常规核销即可。",
    },
    {
        "file": "T_HUD_Meter_102.png",
        "room": "102 室",
        "tag": "户表查验（2 / 4）",
        "digits": "0 4 0 4 . 4",
        "anomaly": True,
        "disc_note": "【异常】指针倒转 · 表壳渗出湿冷黑灰！",
        "status_lines": [
            "表壳状态：玻璃内壁凝结暗红水珠，表盘逆向疾转",
            "台账核对：读数锁死 0404.4，与住户迁空记录严重冲突",
        ],
        "zhou_note": "老周红批：指针倒转渗灰之表绝不能落笔核销！",
    },
    {
        "file": "T_HUD_Meter_103.png",
        "room": "103 室",
        "tag": "户表查验（3 / 4）",
        "digits": "0 2 1 9 . 6",
        "anomaly": False,
        "disc_note": "铝盘匀速正转 · 指示灯熄灭正常",
        "status_lines": [
            "表壳状态：接线端子牢固，无焦糊味与放电火花",
            "台账核对：读数 0219.6 与城南所底册一致",
        ],
        "zhou_note": "老周笔迹：数字规整，无异响，正常签字画勾。",
    },
    {
        "file": "T_HUD_Meter_104.png",
        "room": "104 室",
        "tag": "户表查验（4 / 4）",
        "digits": "跳闸 / 电弧",
        "anomaly": True,
        "disc_note": "【异常】老周已红笔签字 · 接线桩迸溅蓝白电弧！",
        "status_lines": [
            "表壳状态：焦黑烧蚀，空气开关频繁跳闸伴高压电弧",
            "台账核对：销户单栏已被涂满红字“老周已签”，严禁复签",
        ],
        "zhou_note": "老周红批：已签字又跳闸的表，碰笔就认账！快标异常！",
    },
]
for m in meters:
    mc = Image.new("RGBA", (620, 440), (0, 0, 0, 0))
    md = ImageDraw.Draw(mc)
    is_abn = m["anomaly"]
    outer_col = (182, 42, 34, 215) if is_abn else (152, 134, 102, 195)
    md.rounded_rectangle([2, 2, 617, 437], radius=6, fill=(14, 14, 16, 224), outline=outer_col, width=2)
    # Aged 1999 paper sheet inset
    md.rectangle([14, 14, 605, 425], fill=(212, 200, 172, 240), outline=(74, 58, 42, 220), width=2)
    md.rectangle([20, 20, 599, 419], outline=(104, 86, 62, 130), width=1)
    # Header bar
    md.rectangle([20, 20, 599, 72], fill=(42, 34, 28, 232))
    md.text((34, 30), f"城南供电所 · {m['room']} 机械电表", font=load_font(24, bold=True), fill=(242, 232, 206, 250))
    md.text((434, 36), m["tag"], font=load_font(16, bold=False), fill=(214, 196, 158, 228))

    # Analog 1999 mechanical kWh dial housing
    dial_bg = (30, 18, 18, 242) if is_abn else (26, 30, 28, 240)
    dial_out = (178, 36, 30, 230) if is_abn else (78, 86, 76, 220)
    md.rounded_rectangle([36, 88, 584, 202], radius=4, fill=dial_bg, outline=dial_out, width=2)
    md.text((52, 98), "DD28 型单相电度表  220V 5(10)A  50Hz", font=load_font(13, bold=False), fill=(176, 174, 164, 205))
    # Mechanical drum digit window
    md.rectangle([52, 122, 386, 168], fill=(12, 12, 12, 252), outline=(120, 114, 98, 195), width=2)
    dig_col = (255, 86, 72, 252) if is_abn else (238, 234, 214, 252)
    md.text((68, 129), f"{m['digits']}   kWh", font=load_font(25, bold=True), fill=dig_col)
    # Rotating aluminum disc window
    md.rectangle([404, 126, 566, 164], fill=(44, 46, 46, 245), outline=(116, 112, 98, 180), width=1)
    disc_col = (224, 54, 46, 245) if is_abn else (178, 186, 174, 235)
    md.rectangle([414, 141, 556, 149], fill=disc_col)
    md.text((414, 170), "<< 逆转/跳闸" if is_abn else ">> 匀速正转", font=load_font(14, bold=True), fill=(246, 98, 84, 245) if is_abn else (152, 216, 166, 240))
    # Disc status bar
    md.text((52, 173), m["disc_note"], font=load_font(15, bold=True), fill=(252, 112, 96, 248) if is_abn else (188, 224, 192, 242))

    # Inspection notes
    y_ln = 218
    for sl in m["status_lines"]:
        md.text((38, y_ln), "• " + sl, font=load_font(17, bold=False), fill=(36, 28, 22, 246))
        y_ln += 30
    # Handwritten note box
    note_col = (168, 24, 20, 246) if is_abn else (32, 66, 124, 240)
    md.line([(36, 286), (584, 286)], fill=(120, 98, 74, 140), width=1)
    md.text((38, 298), m["zhou_note"], font=load_font(18, bold=True), fill=note_col)

    # Crisp bottom judgment key boxes ([1] 正常核销 / [2] 标记异常)
    md.rounded_rectangle([38, 346, 272, 400], radius=4, fill=(38, 66, 48, 236), outline=(126, 186, 140, 220), width=2)
    draw_centered_text(md, 155, 360, "[1] 正常核销", load_font(21, bold=True), (236, 246, 232, 252))
    md.rounded_rectangle([292, 346, 526, 400], radius=4, fill=(116, 24, 22, 236), outline=(228, 102, 92, 225), width=2)
    draw_centered_text(md, 409, 360, "[2] 标记异常", load_font(21, bold=True), (252, 232, 226, 252))
    md.text((536, 364), "[E] 收起", font=load_font(14, bold=True), fill=(86, 68, 50, 225))

    mc.save(str(out_dir / m["file"]))

# 4. Red-Lamp Taboo Emergency Warning Banner (780x96 RGBA)
rb = Image.new("RGBA", (780, 96), (0, 0, 0, 0))
rbd = ImageDraw.Draw(rb)
rbd.rounded_rectangle([4, 4, 775, 91], radius=5, fill=(68, 8, 10, 218), outline=(232, 44, 38, 238), width=2)
rbd.rectangle([10, 10, 769, 85], outline=(255, 118, 104, 120), width=1)
draw_centered_text(rbd, 390, 14, "【红灯禁令】立刻关手电 [F] 并原地屏息勿动！", load_font(26, bold=True), (255, 224, 216, 252))
draw_centered_text(rbd, 390, 56, "第三条守则：红光之下，光即是眼，动即是名。坚持至红灯自行熄灭。", load_font(16, bold=False), (242, 168, 156, 235))
rb.save(str(out_dir / "T_HUD_RedLampBanner.png"))

# 5. Context [E] Interaction Prompts (440x56 RGBA, IDs 1..5)
prompts = [
    (1, "[E] 查验 1F 四户总电表箱"),
    (2, "[E] 拉合 1F L拐角配电总闸"),
    (3, "[E] 查验 101 室防盗门"),
    (4, "[E] 查验门前红绣花鞋"),
    (5, "[E] 查验封存单元铁门"),
]
for pid, ptxt in prompts:
    pr = Image.new("RGBA", (440, 56), (0, 0, 0, 0))
    prd = ImageDraw.Draw(pr)
    prd.rounded_rectangle([4, 4, 435, 51], radius=4, fill=(10, 12, 15, 204), outline=(206, 184, 138, 190), width=1)
    draw_centered_text(prd, 220, 15, ptxt, load_font(20, bold=True), (246, 236, 210, 248))
    pr.save(str(out_dir / f"T_HUD_Prompt_{pid}.png"))

# 6. Chinese Feedback Toasts (720x72 RGBA, IDs 1..10)
toasts = [
    (1, "已按守则登记该户电表台账 — 请继续查验下一户", (24, 44, 30, 215), (126, 206, 146, 205), (232, 248, 234, 250)),
    (2, "守则警告：异常表严禁强行核销！（高压电弧反噬）", (74, 12, 14, 232), (240, 62, 52, 235), (255, 224, 216, 252)),
    (3, "台账核对有误：该户表盘正常，请按 [1] 正常核销", (58, 38, 12, 224), (228, 174, 78, 220), (252, 238, 202, 250)),
    (4, "红灯已熄灭 — 屏息守则生效，可重新开手电继续巡楼", (16, 36, 46, 220), (118, 186, 228, 210), (224, 242, 252, 250)),
    (5, "配电闸已闭锁：尚有住户电表未核销，不能拉闸！", (64, 22, 16, 226), (226, 118, 72, 225), (252, 228, 208, 250)),
    (6, "1F 四户电表已全部核销！请前往走廊尽头 L拐角拉合配电闸", (34, 48, 24, 228), (186, 216, 116, 225), (246, 248, 212, 252)),
    (7, "101 室反锁……黑暗的门板后传来三声缓慢敲击", (16, 16, 20, 216), (176, 158, 132, 175), (236, 228, 208, 246)),
    (8, "门前红绣花鞋湿冷渗水，鞋尖笔直指向 101 室门缝", (34, 14, 16, 220), (194, 78, 74, 195), (244, 222, 214, 248)),
    (9, "单元铁门缠满生锈铁链与封条——天亮前无路可退", (16, 18, 22, 218), (156, 152, 142, 180), (234, 228, 212, 246)),
    (10, "铁窗下的人影骤然消失……只剩窗外冷雨敲打铁栅", (14, 22, 34, 224), (112, 166, 220, 205), (222, 236, 250, 250)),
]
for tid, ttxt, bg, bd, fg in toasts:
    ts = Image.new("RGBA", (720, 72), (0, 0, 0, 0))
    tsd = ImageDraw.Draw(ts)
    tsd.rounded_rectangle([4, 4, 715, 67], radius=5, fill=bg, outline=bd, width=2)
    draw_centered_text(tsd, 360, 21, ttxt, load_font(20, bold=True), fg)
    ts.save(str(out_dir / f"T_HUD_Toast_{tid}.png"))

# 7. 1999 Lead-Printed Night Meter-Reading Rules Card (760x540 RGBA)
card = Image.new("RGBA", (760, 540), (0, 0, 0, 0))
cd = ImageDraw.Draw(card)
cd.rectangle([0, 0, 759, 539], fill=(14, 14, 16, 224), outline=(146, 128, 98, 185), width=2)
cd.rectangle([14, 14, 745, 525], fill=(214, 202, 174, 242), outline=(72, 58, 42, 220), width=2)
cd.rectangle([22, 22, 737, 517], outline=(98, 78, 56, 140), width=1)
draw_centered_text(cd, 380, 38, "幸福里四号楼 · 夜间抄表守则", load_font(30, bold=True), (32, 24, 18, 252))
draw_centered_text(cd, 380, 80, "城南供电所 · 一九九九年十一月铅印本 · 供南字第 044 号", load_font(16, bold=False), (128, 34, 26, 235))
cd.line([(48, 112), (712, 112)], fill=(72, 58, 42, 190), width=2)
rules = [
    "一、常规核销：于 1F 四户总电表箱逐户核验（101~104），正常表按 [1] 核销。",
    "二、异常拒签：见指针倒转渗灰或老周已签字/电弧跳闸者，严禁核销，按 [2] 标记。",
    "三、红灯屏息：若头顶走廊灯骤转血红，立刻按 [F] 关手电并原地站定至红灯熄灭。",
    "四、铁窗异影：尽头铁窗外若见静止人影，勿呼喊，留神门前红绣花鞋切勿挪动。",
    "五、拉闸归档：四户核销完毕后，赴走廊尽头 L拐角拉合配电总闸完成 1F 归档。",
]
y = 136
for line in rules:
    cd.text((44, y), line, font=load_font(20, bold=False), fill=(36, 28, 22, 248))
    y += 58
cd.text((46, 434), "老周红笔：照着木夹板上写的做，别自己拿主意。", font=load_font(19, bold=True), fill=(168, 24, 20, 240))
cd.ellipse([596, 404, 696, 504], outline=(168, 28, 24, 195), width=3)
cd.text((612, 442), "封存有效", font=load_font(18, bold=True), fill=(168, 28, 24, 205))
draw_centered_text(cd, 350, 480, "— 按 [Tab] 键收起守则 —", load_font(17, bold=False), (92, 74, 52, 225))
card.save(str(out_dir / "T_HUD_RuleCard.png"))

# 8. Red-Lamp Rule Violation / Death Review Overlay (780x440 RGBA)
dc = Image.new("RGBA", (780, 440), (0, 0, 0, 0))
dcd = ImageDraw.Draw(dc)
dcd.rounded_rectangle([4, 4, 775, 435], radius=6, fill=(22, 6, 8, 242), outline=(210, 32, 28, 232), width=3)
dcd.rectangle([16, 16, 763, 423], outline=(156, 36, 30, 145), width=1)
draw_centered_text(dcd, 390, 56, "违 背 守 则 · 巡 楼 中 止", load_font(38, bold=True), (242, 68, 56, 252))
dcd.line([(90, 126), (690, 126)], fill=(186, 46, 38, 175), width=2)
draw_centered_text(dcd, 390, 158, "违背守则：红灯亮起时开手电 / 惊动走廊异物", load_font(24, bold=True), (246, 232, 220, 250))
draw_centered_text(dcd, 390, 214, "第三条红灯屏息：红光之下，光即是眼，动即是名。", load_font(19, bold=False), (218, 172, 162, 232))
draw_centered_text(dcd, 390, 254, "老周红笔：那是火光的颜色。她跑的时候，你站住。", load_font(19, bold=True), (232, 92, 80, 240))
dcd.rounded_rectangle([140, 326, 640, 384], radius=5, fill=(104, 18, 18, 235), outline=(242, 108, 96, 225), width=2)
draw_centered_text(dcd, 390, 341, "按 [R] 重试本层   ·   按 [M] 返回主菜单", load_font(22, bold=True), (255, 240, 232, 252))
dc.save(str(out_dir / "T_HUD_DeathCard.png"))

# 9. 1F Patrol Complete Archival Overlay (780x440 RGBA)
cc = Image.new("RGBA", (780, 440), (0, 0, 0, 0))
ccd = ImageDraw.Draw(cc)
ccd.rounded_rectangle([4, 4, 775, 435], radius=6, fill=(14, 18, 16, 238), outline=(146, 198, 142, 220), width=3)
ccd.rectangle([16, 16, 763, 423], fill=(214, 204, 178, 244), outline=(62, 78, 56, 220), width=2)
draw_centered_text(ccd, 390, 46, "幸福里 404 · 1F 抄表归档完成", load_font(34, bold=True), (28, 44, 30, 252))
ccd.line([(86, 106), (694, 106)], fill=(78, 86, 68, 190), width=2)
draw_centered_text(ccd, 390, 134, "四户电表（101~104）已按守则核销 / 标记完毕", load_font(22, bold=True), (36, 32, 26, 248))
draw_centered_text(ccd, 390, 178, "红灯禁令已安全度过 · L拐角配电总闸已拉合通电", load_font(20, bold=False), (52, 46, 38, 242))
draw_centered_text(ccd, 390, 226, "城南供电所 1999年11月27日 · 1F 夜间抄表回执有效", load_font(18, bold=False), (112, 34, 28, 232))
ccd.ellipse([604, 254, 714, 364], outline=(176, 30, 26, 205), width=3)
ccd.text((624, 296), "归档有效", font=load_font(19, bold=True), fill=(176, 30, 26, 215))
ccd.rounded_rectangle([140, 316, 640, 376], radius=5, fill=(36, 68, 46, 238), outline=(118, 188, 134, 225), width=2)
draw_centered_text(ccd, 390, 332, "按 [R] 重新开始   ·   按 [M] 返回主菜单", load_font(22, bold=True), (242, 248, 238, 252))
cc.save(str(out_dir / "T_HUD_CompleteCard.png"))

print("HUD_PNGS_OK")
'''
    try:
        proc = subprocess.run(
            ["python", "-c", gen_script, str(HUD_SRC_DIR)],
            capture_output=True,
            text=True,
            timeout=35,
        )
        if proc.returncode != 0:
            log_warn(f"HUD PNG generation stderr: {proc.stderr.strip()}")
    except Exception as exc:
        log_warn(f"HUD PNG subprocess failed: {exc}")

    ensure_dir(HUD_TEX_DEST_DIR)
    hud_manifest: List[Tuple[str, str]] = [
        ("rec_badge", "T_HUD_RecBadge.png"),
        ("rule_card", "T_HUD_RuleCard.png"),
        ("red_banner", "T_HUD_RedLampBanner.png"),
        ("death_card", "T_HUD_DeathCard.png"),
        ("complete_card", "T_HUD_CompleteCard.png"),
        ("meter_0", "T_HUD_Meter_101.png"),
        ("meter_1", "T_HUD_Meter_102.png"),
        ("meter_2", "T_HUD_Meter_103.png"),
        ("meter_3", "T_HUD_Meter_104.png"),
    ]
    for n in range(5):
        hud_manifest.append((f"prog_{n}", f"T_HUD_Progress_{n}.png"))
    for pid in range(1, 6):
        hud_manifest.append((f"prompt_{pid}", f"T_HUD_Prompt_{pid}.png"))
    for tid in range(1, 11):
        hud_manifest.append((f"toast_{tid}", f"T_HUD_Toast_{tid}.png"))

    hud_texs: Dict[str, Any] = {}
    for key, fname in hud_manifest:
        png_path = HUD_SRC_DIR / fname
        if not png_path.is_file():
            log_warn(f"Missing generated HUD PNG: {png_path}")
            continue
        asset_name = png_path.stem
        tex = run_import_task(png_path, HUD_TEX_DEST_DIR, asset_name)
        if tex is not None:
            if not (_ACTIVE_BUILD_CACHE is not None and _ACTIVE_BUILD_CACHE._last_was_hit):
                safe_set_prop(tex, "srgb", True)
                if hasattr(unreal, "TextureCompressionSettings"):
                    safe_set_prop(tex, "compression_settings", unreal.TextureCompressionSettings.TC_DEFAULT)
                if hasattr(unreal, "TextureGroup"):
                    safe_set_prop(tex, "lod_group", unreal.TextureGroup.TEXTUREGROUP_UI)
                if hasattr(tex, "post_edit_change"):
                    try:
                        tex.post_edit_change()
                    except Exception:
                        pass
                asset_save_loaded(tex, only_if_is_dirty=False)
            hud_texs[key] = tex
    log_info(f"Imported/cached {len(hud_texs)}/{len(hud_manifest)} crisp 1999 Chinese HUD textures into {HUD_TEX_DEST_DIR}.")
    return hud_texs


def import_and_build_character_assets(
    char_manifest: Optional[Dict[str, Any]],
    masters: Dict[str, Any],
    arch_mi_lookup: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Import SM_FP_Hands_Flashlight.fbx, SM_Ghost_LinSuqiu.fbx (natively NON-NANITE),
    plus optional SK_Ghost_LinSuqiu.fbx (SkeletalMesh) and Anims/AS_Lin_*.fbx (AnimSequences).
    Builds M_Skin_SSS (Chen Mo & Lin Suqiu skin), M_Ghost_Hair_Masked (two-sided masked alpha hair
    when T_MAT_Ghost_Hair_alpha.png exists, graceful M_Arch_Master fallback otherwise), and
    M_Arch_Master / M_Emissive_Bulb instances, binding every StaticMesh & SkeletalMesh slot cleanly.
    """
    result: Dict[str, Any] = {
        "meshes": {},
        "mis": {},
        "skeletal_meshes": {},
        "anims": {},
    }
    if char_manifest is None:
        return result

    mel = unreal.MaterialEditingLibrary
    m_arch = masters["arch"]
    m_skin_sss = masters["skin_sss"]
    m_emissive = masters["emissive"]
    m_ghost_hair = masters.get("ghost_hair") or asset_load(f"{MAT_MASTER_DIR}/M_Ghost_Hair_Masked")

    ensure_dir(MAT_CHAR_DIR)
    ensure_dir(CHAR_TEX_DEST_DIR)
    ensure_dir(CHAR_MESH_DEST_DIR)

    def _resolve_char_map_sources(mat_id: str, spec: Dict[str, Any]) -> Dict[str, Path]:
        resolved: Dict[str, Path] = {}
        for m_type, rel_p in spec.get("maps", {}).items():
            resolved[m_type] = resolve_raw_path(rel_p, base_is_project=True)
        mat_subdir = RAW_ASSETS_DIR / "Characters" / "Textures" / mat_id
        if mat_subdir.is_dir():
            for m_type in ("albedo", "alpha", "normal", "roughness", "ao", "metallic"):
                cands = [mat_subdir / f"T_{mat_id}_{m_type}.png"]
                if m_type == "normal":
                    cands.append(mat_subdir / f"T_{mat_id}_normal_dx.png")
                for cand in cands:
                    if cand.is_file():
                        resolved[m_type] = cand
                        break
        if mat_id == "MAT_Ghost_Hair" and "alpha" not in resolved:
            alt_alpha = RAW_ASSETS_DIR / "Characters" / "Textures" / "T_Ghost_Hair_alpha.png"
            if alt_alpha.is_file():
                resolved["alpha"] = alt_alpha
        return resolved

    cache = _ACTIVE_BUILD_CACHE
    char_mat_items = list(char_manifest.get("character_materials", {}).items())
    char_mesh_items = list(char_manifest.get("meshes", {}).items())
    resolved_maps_by_mat: Dict[str, Dict[str, Path]] = {
        mat_id: _resolve_char_map_sources(mat_id, spec) for mat_id, spec in char_mat_items
    }
    hair_alpha_src = resolved_maps_by_mat.get("MAT_Ghost_Hair", {}).get("alpha")
    has_hair_alpha = bool(hair_alpha_src is not None and hair_alpha_src.is_file() and m_ghost_hair is not None)

    sk_ghost_fbx = RAW_ASSETS_DIR / "Characters" / "SK_Ghost_LinSuqiu.fbx"
    has_sk_ghost = sk_ghost_fbx.is_file()
    anims_raw_dir = RAW_ASSETS_DIR / "Characters" / "Anims"
    anim_fbx_files: List[Path] = (
        sorted(anims_raw_dir.glob("AS_Lin_*.fbx")) if (has_sk_ghost and anims_raw_dir.is_dir()) else []
    )

    char_fp = BuildCache.sha256_text(
        json.dumps(
            {
                "mats": sorted(k for k, _ in char_mat_items),
                "meshes": sorted(k for k, _ in char_mesh_items),
                "masters_rebuilt": cache.stats["masters_rebuilt"] if cache else 1,
                "ghost_rim_v": 3,
                "tex_budget_opt_v": 3,
                "has_hair_alpha": has_hair_alpha,
                "has_sk_ghost": has_sk_ghost,
                "anim_stems": [p.stem for p in anim_fbx_files],
                "sk_ghost_pipeline_v": 2,
            },
            sort_keys=True,
        )
    )
    if cache is not None and not cache.force_reimport and cache.stats["masters_rebuilt"] == 0:
        all_char_ok = True
        for mat_id, spec in char_mat_items:
            dest_dir = spec.get("ue5_content_dir", f"{CHAR_TEX_DEST_DIR}/{mat_id}")
            for map_type, src in resolved_maps_by_mat.get(mat_id, {}).items():
                if src.is_file() and not cache.is_asset_cached(src, f"{dest_dir}/T_{mat_id}_{map_type}"):
                    all_char_ok = False
                    break
            if not all_char_ok:
                break
        if all_char_ok:
            for mesh_id, mspec in char_mesh_items:
                src = resolve_raw_path(mspec["fbx_file"], base_is_project=True)
                if src.is_file() and not cache.is_asset_cached(src, f"{CHAR_MESH_DEST_DIR}/{mesh_id}"):
                    all_char_ok = False
                    break
        if all_char_ok and has_sk_ghost:
            if not cache.is_asset_cached(sk_ghost_fbx, f"{CHAR_MESH_DEST_DIR}/SK_Ghost_LinSuqiu"):
                all_char_ok = False
        if all_char_ok and anim_fbx_files:
            for anim_fbx in anim_fbx_files:
                if not cache.is_asset_cached(anim_fbx, f"{CHAR_ANIM_DEST_DIR}/{anim_fbx.stem}"):
                    all_char_ok = False
                    break

        expected_char_paths = [
            f"{MAT_CHAR_DIR}/{spec.get('ue5_material_instance', f'MI_{mat_id}')}"
            for mat_id, spec in char_mat_items
        ] + [f"{CHAR_MESH_DEST_DIR}/{mesh_id}" for mesh_id, _ in char_mesh_items]
        if has_sk_ghost:
            expected_char_paths.append(f"{CHAR_MESH_DEST_DIR}/SK_Ghost_LinSuqiu")
        for anim_fbx in anim_fbx_files:
            expected_char_paths.append(f"{CHAR_ANIM_DEST_DIR}/{anim_fbx.stem}")

        if all_char_ok and cache.is_mi_group_cached("characters_all", char_fp, expected_char_paths):
            for mat_id, spec in char_mat_items:
                mi_name = spec.get("ue5_material_instance", f"MI_{mat_id}")
                mic = asset_load(f"{MAT_CHAR_DIR}/{mi_name}")
                result["mis"][mat_id] = mic
                result["mis"][mi_name] = mic
            for mesh_id, _ in char_mesh_items:
                result["meshes"][mesh_id] = asset_load(f"{CHAR_MESH_DEST_DIR}/{mesh_id}")
            if has_sk_ghost:
                sk_cached = asset_load(f"{CHAR_MESH_DEST_DIR}/SK_Ghost_LinSuqiu")
                if sk_cached is not None:
                    result["skeletal_meshes"]["SK_Ghost_LinSuqiu"] = sk_cached
            for anim_fbx in anim_fbx_files:
                anim_cached = asset_load(f"{CHAR_ANIM_DEST_DIR}/{anim_fbx.stem}")
                if anim_cached is not None:
                    result["anims"][anim_fbx.stem] = anim_cached
            skipped_ctex = sum(len(m) for m in resolved_maps_by_mat.values())
            cache.stats["assets_skipped"] += (
                skipped_ctex + len(char_mesh_items) + (1 if has_sk_ghost else 0) + len(anim_fbx_files)
            )
            cache.stats["mis_skipped"] += len(char_mat_items)
            log_info(
                f"Cache HIT: loaded {len(result['meshes'])} character SMs, "
                f"{len(result['skeletal_meshes'])} SKs, {len(result['anims'])} anims & "
                f"{len(char_mat_items)} character MIs (0 reimports)."
            )
            return result

    tex_total = 0
    for mat_id, spec in char_manifest.get("character_materials", {}).items():
        dest_dir = spec.get("ue5_content_dir", f"{CHAR_TEX_DEST_DIR}/{mat_id}")
        normal_fmt = spec.get("normal_format", "directx")
        mi_name = spec.get("ue5_material_instance", f"MI_{mat_id}")
        tex_set: Dict[str, Any] = {}
        for map_type, src in resolved_maps_by_mat.get(mat_id, {}).items():
            if not src.is_file():
                log_warn(f"Missing character texture: {src}")
                continue
            tex = run_import_task(src, dest_dir, f"T_{mat_id}_{map_type}")
            if tex is not None:
                # Keep close-up FP viewmodel & upgraded 2K Lin Suqiu hero maps sharp (2048); trim minor parts (512-1024)
                tg = getattr(unreal, "TextureGroup", None)
                char_lod = None
                if tg is not None:
                    if map_type == "albedo":
                        char_lod = tg.TEXTUREGROUP_CHARACTER
                    elif map_type == "normal":
                        char_lod = tg.TEXTUREGROUP_CHARACTER_NORMAL_MAP
                    else:
                        char_lod = tg.TEXTUREGROUP_CHARACTER_SPECULAR
                small_char_slot = mat_id in ("MAT_FP_ClipboardClip", "MAT_Ghost_Eyes", "MAT_Ghost_Shoes")
                cfg_map_type = "mask" if map_type == "alpha" else map_type
                if map_type == "alpha":
                    char_cap = 2048
                elif small_char_slot:
                    char_cap = 512
                elif map_type in ("roughness", "ao", "metallic", "mask"):
                    char_cap = (
                        1024
                        if mat_id in ("MAT_FP_HandSkin", "MAT_FP_FlashlightBody", "MAT_Ghost_FaceSkin", "MAT_Ghost_Hair")
                        else 512
                    )
                else:
                    char_cap = (
                        2048
                        if mat_id
                        in (
                            "MAT_FP_HandSkin",
                            "MAT_FP_Sleeve",
                            "MAT_FP_FlashlightBody",
                            "MAT_Ghost_FaceSkin",
                            "MAT_Ghost_BodySkin",
                            "MAT_Ghost_Dress",
                            "MAT_Ghost_Hair",
                        )
                        else 1024
                    )
                configure_imported_texture(tex, cfg_map_type, normal_fmt, max_size_override=char_cap, lod_group=char_lod)
                tex_set[map_type] = tex
                tex_total += 1

        # 1) Glowing vintage flashlight bulb lens -> M_Emissive_Bulb (restrained so it doesn't bloom white!)
        if spec.get("is_emissive_lens", False):
            mic = create_material_instance(mi_name, MAT_CHAR_DIR, m_emissive)
            em_rgb = spec.get("emissive_color_rgb", [1.0, 0.86, 0.62])
            mel.set_material_instance_vector_parameter_value(
                mic, "EmissiveTint", unreal.LinearColor(em_rgb[0], em_rgb[1], em_rgb[2], 1.0)
            )
            mel.set_material_instance_scalar_parameter_value(mic, "EmissiveIntensity", 1.8)
            mel.set_material_instance_scalar_parameter_value(mic, "Roughness", 0.16)
            mel.update_material_instance(mic)
            asset_save_loaded(mic, only_if_is_dirty=False)
            result["mis"][mat_id] = mic
            result["mis"][mi_name] = mic
            continue

        # 2) Two-Sided Masked Alpha Hair (M_Ghost_Hair_Masked) when T_MAT_Ghost_Hair_alpha.png exists
        if mat_id == "MAT_Ghost_Hair" and tex_set.get("alpha") is not None and m_ghost_hair is not None:
            mic = create_material_instance(mi_name, MAT_CHAR_DIR, m_ghost_hair)
            if tex_set.get("albedo") is not None:
                mel.set_material_instance_texture_parameter_value(mic, "AlbedoTex", tex_set["albedo"])
            mel.set_material_instance_texture_parameter_value(mic, "AlphaTex", tex_set["alpha"])
            if tex_set.get("normal") is not None:
                mel.set_material_instance_texture_parameter_value(mic, "NormalTex", tex_set["normal"])
            if tex_set.get("roughness") is not None:
                mel.set_material_instance_texture_parameter_value(mic, "RoughnessTex", tex_set["roughness"])
            mel.set_material_instance_vector_parameter_value(
                mic, "TintColor", unreal.LinearColor(0.55, 0.58, 0.64, 1.0)
            )
            mel.set_material_instance_scalar_parameter_value(mic, "AlphaScale", 1.0)
            mel.set_material_instance_scalar_parameter_value(
                mic, "NormalStrength", float(spec.get("normal_strength", 1.15))
            )
            mel.set_material_instance_scalar_parameter_value(mic, "RoughnessMin", 0.34)
            mel.set_material_instance_scalar_parameter_value(mic, "RoughnessMax", 0.56)
            mel.set_material_instance_scalar_parameter_value(mic, "BaseSpecular", 0.10)
            mel.set_material_instance_scalar_parameter_value(mic, "SpecularRimGain", 0.08)
            mel.set_material_instance_scalar_parameter_value(mic, "RimIntensity", 0.34)
            mel.set_material_instance_vector_parameter_value(
                mic, "RimColor", unreal.LinearColor(0.016, 0.032, 0.048, 1.0)
            )
            mel.update_material_instance(mic)
            asset_save_loaded(mic, only_if_is_dirty=False)
            result["mis"][mat_id] = mic
            result["mis"][mi_name] = mic
            log_info(
                f"Wired {mi_name} -> M_Ghost_Hair_Masked (two-sided masked alpha hair + wet cold-cyan rim)."
            )
            continue

        # 3) Photoreal Subsurface Scattering Skin (M_Skin_SSS)
        if spec.get("is_skin_sss", False):
            mic = create_material_instance(mi_name, MAT_CHAR_DIR, m_skin_sss)
            if tex_set.get("albedo") is not None:
                mel.set_material_instance_texture_parameter_value(mic, "AlbedoTex", tex_set["albedo"])
            if tex_set.get("normal") is not None:
                mel.set_material_instance_texture_parameter_value(mic, "NormalTex", tex_set["normal"])
            if tex_set.get("roughness") is not None:
                mel.set_material_instance_texture_parameter_value(mic, "RoughnessTex", tex_set["roughness"])
            if tex_set.get("ao") is not None:
                mel.set_material_instance_texture_parameter_value(mic, "AOTex", tex_set["ao"])
                mel.set_material_instance_scalar_parameter_value(mic, "AOStrength", 0.78)
            else:
                mel.set_material_instance_scalar_parameter_value(mic, "AOStrength", 0.0)

            is_ghost = "Ghost" in mat_id
            if is_ghost:
                # Cold pale bloodless skin; keep TintStrength moderate on FaceSkin so crimson blood streaks stay crisp!
                if mat_id == "MAT_Ghost_FaceSkin":
                    mel.set_material_instance_vector_parameter_value(
                        mic, "BaseColorTint", unreal.LinearColor(0.56, 0.62, 0.68, 1.0)
                    )
                    mel.set_material_instance_scalar_parameter_value(mic, "TintStrength", 0.36)
                else:
                    mel.set_material_instance_vector_parameter_value(
                        mic, "BaseColorTint", unreal.LinearColor(0.48, 0.56, 0.64, 1.0)
                    )
                    mel.set_material_instance_scalar_parameter_value(mic, "TintStrength", 0.48)
                mel.set_material_instance_scalar_parameter_value(
                    mic, "NormalStrength", float(spec.get("normal_strength", 1.15))
                )
                mel.set_material_instance_scalar_parameter_value(
                    mic, "RoughnessMult", 0.94
                )
                mel.set_material_instance_scalar_parameter_value(mic, "RoughnessAdd", 0.05)
                sss_rgb = spec.get("subsurface_color_rgb", [0.28, 0.42, 0.56])
                mel.set_material_instance_vector_parameter_value(
                    mic, "SubsurfaceColor", unreal.LinearColor(sss_rgb[0] * 0.48, sss_rgb[1] * 0.48, sss_rgb[2] * 0.48, 1.0)
                )
                mel.set_material_instance_scalar_parameter_value(mic, "SubsurfaceStrength", 0.14)
                mel.set_material_instance_scalar_parameter_value(mic, "SubsurfaceOpacity", 0.88)
                rim_rgb = spec.get("rim_color_rgb", [0.16, 0.30, 0.48])
                # Grounded bloodless silhouette rim (toned down from 0.44 so Lin Suqiu's face never glows neon-cyan!)
                mel.set_material_instance_scalar_parameter_value(mic, "RimIntensity", 0.18)
                mel.set_material_instance_vector_parameter_value(
                    mic,
                    "RimColor",
                    unreal.LinearColor(rim_rgb[0] * 0.08, rim_rgb[1] * 0.09, rim_rgb[2] * 0.11, 1.0),
                )
            else:
                # Warm natural human MPFB2 skin for Chen Mo's hands (authentic dermal tone & knuckle texture)
                mel.set_material_instance_vector_parameter_value(
                    mic, "BaseColorTint", unreal.LinearColor(0.72, 0.60, 0.52, 1.0)
                )
                mel.set_material_instance_scalar_parameter_value(mic, "TintStrength", 0.46)
                mel.set_material_instance_scalar_parameter_value(
                    mic, "NormalStrength", 1.25
                )
                mel.set_material_instance_scalar_parameter_value(mic, "RoughnessMult", 0.94)
                mel.set_material_instance_scalar_parameter_value(mic, "RoughnessAdd", 0.06)
                sss_rgb = spec.get("subsurface_color_rgb", [0.74, 0.28, 0.18])
                mel.set_material_instance_vector_parameter_value(
                    mic, "SubsurfaceColor", unreal.LinearColor(sss_rgb[0] * 0.68, sss_rgb[1] * 0.68, sss_rgb[2] * 0.68, 1.0)
                )
                mel.set_material_instance_scalar_parameter_value(mic, "SubsurfaceStrength", 0.22)
                mel.set_material_instance_scalar_parameter_value(mic, "SubsurfaceOpacity", 0.82)
                mel.set_material_instance_scalar_parameter_value(mic, "RimIntensity", 0.12)
                mel.set_material_instance_vector_parameter_value(
                    mic,
                    "RimColor",
                    unreal.LinearColor(0.008, 0.006, 0.005, 1.0),
                )

            mel.update_material_instance(mic)
            asset_save_loaded(mic, only_if_is_dirty=False)
            result["mis"][mat_id] = mic
            result["mis"][mi_name] = mic
            continue

        # 3) Cloth, sleeves, flashlight metal, clipboard, ghost dress/hair/eyes/shoes -> M_Arch_Master
        mic = create_material_instance(mi_name, MAT_CHAR_DIR, m_arch)
        if tex_set.get("albedo") is not None:
            mel.set_material_instance_texture_parameter_value(mic, "AlbedoTex", tex_set["albedo"])
        if tex_set.get("normal") is not None:
            mel.set_material_instance_texture_parameter_value(mic, "NormalTex", tex_set["normal"])
        if tex_set.get("roughness") is not None:
            mel.set_material_instance_texture_parameter_value(mic, "RoughnessTex", tex_set["roughness"])
        if tex_set.get("ao") is not None:
            mel.set_material_instance_texture_parameter_value(mic, "AOTex", tex_set["ao"])
            mel.set_material_instance_scalar_parameter_value(mic, "AOStrength", 0.85)
        else:
            mel.set_material_instance_scalar_parameter_value(mic, "AOStrength", 0.0)

        mel.set_material_instance_scalar_parameter_value(mic, "PuddleStrength", 0.0)
        mel.set_material_instance_scalar_parameter_value(mic, "UV_Tiling_U", 1.0)
        mel.set_material_instance_scalar_parameter_value(mic, "UV_Tiling_V", 1.0)
        mel.set_material_instance_vector_parameter_value(
            mic, "BaseColorTint", unreal.LinearColor(1.0, 1.0, 1.0, 1.0)
        )
        mel.set_material_instance_scalar_parameter_value(mic, "TintStrength", 0.0)
        mel.set_material_instance_scalar_parameter_value(
            mic, "NormalStrength", float(spec.get("normal_strength", 1.0))
        )
        mel.set_material_instance_scalar_parameter_value(
            mic, "RoughnessMult", float(spec.get("roughness_mult", 0.92))
        )
        mel.set_material_instance_scalar_parameter_value(mic, "RoughnessAdd", 0.0)

        if tex_set.get("metallic") is not None:
            mel.set_material_instance_texture_parameter_value(mic, "MetallicTex", tex_set["metallic"])
            mel.set_material_instance_scalar_parameter_value(mic, "UseMetallicMap", 1.0)
            mel.set_material_instance_scalar_parameter_value(mic, "Metallic", 0.0)
            if hasattr(mel, "set_material_instance_static_switch_parameter_value"):
                mel.set_material_instance_static_switch_parameter_value(mic, "bUseMetallicMap", True)
        else:
            mel.set_material_instance_scalar_parameter_value(mic, "UseMetallicMap", 0.0)
            mel.set_material_instance_scalar_parameter_value(
                mic, "Metallic", float(spec.get("metallic_scalar", 0.0))
            )
            if hasattr(mel, "set_material_instance_static_switch_parameter_value"):
                mel.set_material_instance_static_switch_parameter_value(mic, "bUseMetallicMap", False)
        if hasattr(mel, "set_material_instance_static_switch_parameter_value"):
            mel.set_material_instance_static_switch_parameter_value(mic, "bUseWetPuddle", False)

        is_ghost = "Ghost" in mat_id
        rim_i = float(spec.get("rim_intensity", 0.14))
        rim_rgb = spec.get("rim_color_rgb", [0.04, 0.05, 0.06])
        rim_scale = 0.10 if is_ghost else 0.10
        if mat_id == "MAT_FP_FlashlightBody":
            # Deepen weathered crimson lantern paint & knock down specular harshness so brass/paint read richly
            mel.set_material_instance_vector_parameter_value(
                mic, "BaseColorTint", unreal.LinearColor(0.58, 0.56, 0.54, 1.0)
            )
            mel.set_material_instance_scalar_parameter_value(mic, "TintStrength", 0.48)
            mel.set_material_instance_scalar_parameter_value(mic, "RoughnessAdd", 0.12)
            rim_i = 0.10
        elif mat_id == "MAT_FP_ClipboardBoard":
            mel.set_material_instance_vector_parameter_value(
                mic, "BaseColorTint", unreal.LinearColor(0.68, 0.66, 0.62, 1.0)
            )
            mel.set_material_instance_scalar_parameter_value(mic, "TintStrength", 0.35)
        elif mat_id == "MAT_Ghost_Dress":
            # Lift damp blood-stained crimson dress cloth folds so it reads as wet tattered dark-red fabric (not flat black!)
            mel.set_material_instance_vector_parameter_value(
                mic, "BaseColorTint", unreal.LinearColor(2.6, 1.9, 1.9, 1.0)
            )
            mel.set_material_instance_scalar_parameter_value(mic, "TintStrength", 0.90)
            mel.set_material_instance_scalar_parameter_value(mic, "RoughnessMult", 0.56)
            mel.set_material_instance_scalar_parameter_value(mic, "NormalStrength", 1.35)
            rim_i = 0.62
            rim_rgb = [0.16, 0.24, 0.36]
            rim_scale = 0.26
        elif mat_id == "MAT_Ghost_Hair":
            mel.set_material_instance_scalar_parameter_value(mic, "RoughnessMult", 0.72)
            rim_i = 0.54
            rim_scale = 0.18
        elif mat_id == "MAT_Ghost_Eyes":
            # Sunken, wet mirror-dark haunted eyes (zero reddish-orange LED dot!)
            mel.set_material_instance_vector_parameter_value(
                mic, "BaseColorTint", unreal.LinearColor(0.28, 0.30, 0.34, 1.0)
            )
            mel.set_material_instance_scalar_parameter_value(mic, "TintStrength", 0.55)
            mel.set_material_instance_scalar_parameter_value(mic, "RoughnessMult", 0.16)
            rim_i = 0.10
            rim_rgb = [0.06, 0.10, 0.15]
            rim_scale = 0.12
        mel.set_material_instance_scalar_parameter_value(mic, "RimIntensity", rim_i)
        mel.set_material_instance_vector_parameter_value(
            mic,
            "RimColor",
            unreal.LinearColor(rim_rgb[0] * rim_scale, rim_rgb[1] * rim_scale, rim_rgb[2] * rim_scale, 1.0),
        )

        mel.update_material_instance(mic)
        asset_save_loaded(mic, only_if_is_dirty=False)
        result["mis"][mat_id] = mic
        result["mis"][mi_name] = mic

    log_info(
        f"Imported {tex_total} character PBR PNGs & built {len(char_manifest.get('character_materials', {}))} character MIs (with M_Skin_SSS)."
    )

    # Import both FBXs strictly NON-NANITE (zero decimation on fingers, hair, dress, SSS compatibility)
    fbx_opt_non_nanite = build_fbx_import_options(build_nanite=False)
    combined_mi = dict(arch_mi_lookup)
    combined_mi.update(result["mis"])
    sorted_keys = sorted(combined_mi.keys(), key=len, reverse=True)

    for mesh_id, mspec in char_manifest.get("meshes", {}).items():
        src = resolve_raw_path(mspec["fbx_file"], base_is_project=True)
        if not src.is_file():
            log_warn(f"Missing character FBX: {src}")
            continue
        sm = run_import_task(
            src,
            CHAR_MESH_DEST_DIR,
            mesh_id,
            options=fbx_opt_non_nanite,
            expected_class=unreal.StaticMesh,
        )
        if sm is None:
            log_err(f"Failed to import character StaticMesh '{mesh_id}' from {src}")
            continue

        # Explicitly force Nanite disabled for crisp undecimated character geometry & SSS compatibility
        sm_sub = get_subsystem("StaticMeshEditorSubsystem")
        nanite_settings = None
        if sm_sub is not None and hasattr(sm_sub, "get_nanite_settings"):
            try:
                nanite_settings = sm_sub.get_nanite_settings(sm)
            except Exception:
                nanite_settings = None
        if nanite_settings is None:
            nanite_settings = safe_get_prop(sm, "nanite_settings")
        if nanite_settings is not None:
            safe_set_prop(nanite_settings, "enabled", False)
            if sm_sub is not None and hasattr(sm_sub, "set_nanite_settings"):
                try:
                    sm_sub.set_nanite_settings(sm, nanite_settings, True)
                except Exception:
                    safe_set_prop(sm, "nanite_settings", nanite_settings)
            else:
                safe_set_prop(sm, "nanite_settings", nanite_settings)

        slot_map = mspec.get("material_slot_map", {})
        manifest_slots = mspec.get("material_slots", [])
        static_mats = list(safe_get_prop(sm, "static_materials") or [])
        bound = 0
        for idx, sm_slot in enumerate(static_mats):
            sname = str(safe_get_prop(sm_slot, "material_slot_name", "") or "")
            clean = sname.split(".")[0]
            chosen = combined_mi.get(sname) or combined_mi.get(clean)
            if chosen is None and clean in slot_map:
                ref_key = slot_map[clean].get("ue5_material_instance") or slot_map[clean].get("material_id")
                if ref_key:
                    chosen = combined_mi.get(ref_key)
            if chosen is None and sname:
                for cand in sorted_keys:
                    if cand in sname:
                        chosen = combined_mi[cand]
                        break
            if chosen is None and idx < len(manifest_slots):
                chosen = combined_mi.get(manifest_slots[idx])
            if chosen is not None:
                try:
                    sm.set_material(idx, chosen)
                    bound += 1
                except Exception:
                    safe_set_prop(sm_slot, "material_interface", chosen)
                    bound += 1
            else:
                log_warn(f"Unmatched character slot [{idx}] '{sname}' on '{mesh_id}'")

        if hasattr(sm, "post_edit_change"):
            try:
                sm.post_edit_change()
            except Exception:
                pass
        asset_save_loaded(sm, only_if_is_dirty=False)
        result["meshes"][mesh_id] = sm
        log_info(
            f"Imported non-Nanite character mesh '{mesh_id}' ({mspec.get('triangles', 0)} tris), bound {bound}/{len(static_mats)} slots."
        )

    # Import rigged SK_Ghost_LinSuqiu.fbx (SkeletalMesh) + Anims/AS_Lin_*.fbx (AnimSequences) when present
    if has_sk_ghost:
        use_interchange = is_interchange_fbx_enabled()
        sk_name = "SK_Ghost_LinSuqiu"
        sk_ue5_path = f"{CHAR_MESH_DEST_DIR}/{sk_name}"
        existing_skel = None
        existing_skel_path = f"{CHAR_MESH_DEST_DIR}/{sk_name}_Skeleton"
        if asset_exists(existing_skel_path):
            cand_skel = asset_load(existing_skel_path)
            if cand_skel is not None and isinstance(cand_skel, unreal.Skeleton):
                existing_skel = cand_skel
        # Pass existing_skel + update_skeleton_reference_pose=True so FbxSkeletalMeshImport.cpp:2286
        # calls Skeleton->UpdateReferencePoseFromMesh(SkeletalMesh) cleanly on incremental reimport!
        sk_opts = build_fbx_skeletal_import_options(skeleton=existing_skel)
        sk_mesh = None
        sk_reimported = False

        prev_char_entry = cache.data.get("mi_groups", {}).get("characters_all") if cache is not None else None
        char_fp_changed = not (isinstance(prev_char_entry, dict) and prev_char_entry.get("fingerprint") == char_fp)
        if char_fp_changed and cache is not None:
            cache.data.get("assets", {}).pop(sk_ue5_path, None)

        if cache is not None and cache.is_asset_cached(sk_ghost_fbx, sk_ue5_path):
            cand_sk = asset_load(sk_ue5_path)
            if cand_sk is not None and isinstance(cand_sk, unreal.SkeletalMesh):
                sk_mesh = cand_sk
                cache.stats["assets_skipped"] += 1

        if sk_mesh is None:
            before_sk = set(asset_list(CHAR_MESH_DEST_DIR, recursive=False))
            sk_imported_by_task = False
            if use_interchange:
                sk_pipe = build_interchange_skeletal_pipeline(import_anims_only=False, skeleton=existing_skel)
                sk_mesh = _import_typed_fbx_via_interchange(
                    sk_ghost_fbx, CHAR_MESH_DEST_DIR, sk_name, sk_pipe, unreal.SkeletalMesh
                )
                if sk_mesh is None:
                    log_warn(f"Interchange returned no SkeletalMesh for '{sk_name}'; falling back to FbxImportUI.")
                    sk_mesh = run_import_task(
                        sk_ghost_fbx,
                        CHAR_MESH_DEST_DIR,
                        sk_name,
                        options=sk_opts,
                        expected_class=unreal.SkeletalMesh,
                    )
                    sk_imported_by_task = sk_mesh is not None
            else:
                sk_mesh = run_import_task(
                    sk_ghost_fbx,
                    CHAR_MESH_DEST_DIR,
                    sk_name,
                    options=sk_opts,
                    expected_class=unreal.SkeletalMesh,
                )
                sk_imported_by_task = sk_mesh is not None
                if sk_mesh is None:
                    for ap in asset_list(CHAR_MESH_DEST_DIR, recursive=False):
                        if ap in before_sk:
                            continue
                        obj = asset_load(ap)
                        if obj is not None and isinstance(obj, unreal.SkeletalMesh):
                            sk_mesh = obj
                            break
                if sk_mesh is None and hasattr(unreal, "InterchangeManager"):
                    log_warn(f"Legacy FbxImportUI returned no SkeletalMesh for '{sk_name}'; trying Interchange fallback.")
                    sk_pipe = build_interchange_skeletal_pipeline(import_anims_only=False, skeleton=existing_skel)
                    sk_mesh = _import_typed_fbx_via_interchange(
                        sk_ghost_fbx, CHAR_MESH_DEST_DIR, sk_name, sk_pipe, unreal.SkeletalMesh
                    )
            if sk_mesh is not None:
                sk_mesh = _normalize_imported_asset_path(sk_mesh, sk_ue5_path)
                sk_reimported = True
                if cache is not None:
                    cache.record_asset(sk_ghost_fbx, sk_ue5_path)
                    if not sk_imported_by_task:
                        cache.stats["assets_imported"] += 1

        if sk_mesh is not None:
            ghost_sk_slot_map = {
                "MAT_Ghost_FaceSkin": "MI_Ghost_FaceSkin",
                "MAT_Ghost_BodySkin": "MI_Ghost_BodySkin",
                "MAT_Ghost_Dress": "MI_Ghost_Dress",
                "MAT_Ghost_Hair": "MI_Ghost_Hair",
                "MAT_Ghost_Eyes": "MI_Ghost_Eyes",
                "MAT_Ghost_Shoes": "MI_Ghost_Shoes",
            }
            sk_mats = list(safe_get_prop(sk_mesh, "materials") or [])
            updated_sk_mats = []
            sk_bound = 0
            for idx, sk_slot in enumerate(sk_mats):
                sname = str(safe_get_prop(sk_slot, "material_slot_name", "") or "")
                imp_name = str(safe_get_prop(sk_slot, "imported_material_slot_name", "") or "")
                clean = sname.split(".")[0]
                clean_imp = imp_name.split(".")[0]
                chosen = None
                for key_cand in (sname, clean, imp_name, clean_imp):
                    if not key_cand:
                        continue
                    mapped_mi = ghost_sk_slot_map.get(key_cand)
                    if mapped_mi and combined_mi.get(mapped_mi) is not None:
                        chosen = combined_mi[mapped_mi]
                        break
                    if combined_mi.get(key_cand) is not None:
                        chosen = combined_mi[key_cand]
                        break
                if chosen is None:
                    probe = f"{sname} {imp_name}"
                    for gslot, gmi in ghost_sk_slot_map.items():
                        if gslot in probe and combined_mi.get(gmi) is not None:
                            chosen = combined_mi[gmi]
                            break
                if chosen is not None:
                    safe_set_prop(sk_slot, "material_interface", chosen)
                    sk_bound += 1
                else:
                    log_warn(f"Unmatched SkeletalMesh slot [{idx}] '{sname}' (imp='{imp_name}') on '{sk_name}'")
                updated_sk_mats.append(sk_slot)
            if updated_sk_mats:
                safe_set_prop(sk_mesh, "materials", updated_sk_mats)

            # Generous bounds extension so skeletal frustum culling never pops Lin Suqiu at screen edges
            pos_ext = unreal.Vector(45.0, 45.0, 45.0)
            neg_ext = unreal.Vector(45.0, 45.0, 20.0)
            if not safe_set_prop(sk_mesh, "positive_bounds_extension", pos_ext):
                if hasattr(sk_mesh, "set_positive_bounds_extension"):
                    try:
                        sk_mesh.set_positive_bounds_extension(pos_ext)
                    except Exception:
                        pass
            if not safe_set_prop(sk_mesh, "negative_bounds_extension", neg_ext):
                if hasattr(sk_mesh, "set_negative_bounds_extension"):
                    try:
                        sk_mesh.set_negative_bounds_extension(neg_ext)
                    except Exception:
                        pass

            if hasattr(sk_mesh, "post_edit_change"):
                try:
                    sk_mesh.post_edit_change()
                except Exception:
                    pass
            asset_save_loaded(sk_mesh, only_if_is_dirty=False)

            sk_skeleton = safe_get_prop(sk_mesh, "skeleton")
            if sk_skeleton is None:
                for skel_cand in (
                    f"{CHAR_MESH_DEST_DIR}/{sk_name}_Skeleton",
                    f"{CHAR_MESH_DEST_DIR}/SK_Ghost_LinSuqiu_Skeleton",
                ):
                    if asset_exists(skel_cand):
                        skel_obj = asset_load(skel_cand)
                        if skel_obj is not None and isinstance(skel_obj, unreal.Skeleton):
                            sk_skeleton = skel_obj
                            break
            if sk_skeleton is not None:
                asset_save_loaded(sk_skeleton, only_if_is_dirty=False)

            result["skeletal_meshes"][sk_name] = sk_mesh
            log_info(
                f"Imported SkeletalMesh '{sk_name}' (bound {sk_bound}/{len(sk_mats)} slots, "
                f"skeleton={sk_skeleton.get_name() if sk_skeleton else 'None'}, "
                f"strategy={'Interchange' if use_interchange else 'Legacy FbxImportUI'})."
            )

            # Import all AS_Lin_*.fbx AnimSequences bound to SK_Ghost_LinSuqiu_Skeleton
            if anim_fbx_files and sk_skeleton is not None:
                ensure_dir(CHAR_ANIM_DEST_DIR)
                anim_opts = build_fbx_anim_import_options(sk_skeleton)
                anim_pipe = (
                    build_interchange_skeletal_pipeline(import_anims_only=True, skeleton=sk_skeleton)
                    if use_interchange
                    else None
                )
                for anim_fbx in anim_fbx_files:
                    anim_name = anim_fbx.stem
                    anim_ue5_path = f"{CHAR_ANIM_DEST_DIR}/{anim_name}"
                    anim_seq = None

                    if (
                        not sk_reimported
                        and cache is not None
                        and cache.is_asset_cached(anim_fbx, anim_ue5_path)
                    ):
                        cand_anim = asset_load(anim_ue5_path)
                        if cand_anim is not None and isinstance(cand_anim, unreal.AnimSequence):
                            anim_seq = cand_anim
                            cache.stats["assets_skipped"] += 1

                    if anim_seq is None:
                        before_anims = set(asset_list(CHAR_ANIM_DEST_DIR, recursive=False))
                        anim_imported_by_task = False
                        if use_interchange:
                            anim_seq = _import_typed_fbx_via_interchange(
                                anim_fbx, CHAR_ANIM_DEST_DIR, anim_name, anim_pipe, unreal.AnimSequence
                            )
                            if anim_seq is None:
                                log_warn(f"Interchange returned no AnimSequence for '{anim_name}'; trying FbxImportUI.")
                                anim_seq = run_import_task(
                                    anim_fbx,
                                    CHAR_ANIM_DEST_DIR,
                                    anim_name,
                                    options=anim_opts,
                                    expected_class=unreal.AnimSequence,
                                )
                                anim_imported_by_task = anim_seq is not None
                        else:
                            # Direct AssetImportTask when sk_reimported forces fresh bind even if FBX hash unchanged
                            if sk_reimported and cache is not None:
                                cache.data.get("assets", {}).pop(anim_ue5_path, None)
                            anim_seq = run_import_task(
                                anim_fbx,
                                CHAR_ANIM_DEST_DIR,
                                anim_name,
                                options=anim_opts,
                                expected_class=unreal.AnimSequence,
                            )
                            anim_imported_by_task = anim_seq is not None
                            if anim_seq is None:
                                for ap in asset_list(CHAR_ANIM_DEST_DIR, recursive=False):
                                    if ap in before_anims:
                                        continue
                                    obj = asset_load(ap)
                                    if obj is not None and isinstance(obj, unreal.AnimSequence):
                                        anim_seq = obj
                                        break
                            if anim_seq is None and hasattr(unreal, "InterchangeManager"):
                                log_warn(
                                    f"Legacy FbxImportUI returned no AnimSequence for '{anim_name}'; trying Interchange fallback."
                                )
                                if anim_pipe is None:
                                    anim_pipe = build_interchange_skeletal_pipeline(
                                        import_anims_only=True, skeleton=sk_skeleton
                                    )
                                anim_seq = _import_typed_fbx_via_interchange(
                                    anim_fbx, CHAR_ANIM_DEST_DIR, anim_name, anim_pipe, unreal.AnimSequence
                                )

                        if anim_seq is not None:
                            anim_seq = _normalize_imported_asset_path(anim_seq, anim_ue5_path)
                            asset_save_loaded(anim_seq, only_if_is_dirty=False)
                            if cache is not None:
                                cache.record_asset(anim_fbx, anim_ue5_path)
                                if not anim_imported_by_task:
                                    cache.stats["assets_imported"] += 1

                    if anim_seq is not None:
                        result["anims"][anim_name] = anim_seq
                    else:
                        log_err(f"Failed to import AnimSequence '{anim_name}' from {anim_fbx}")

                log_info(
                    f"Imported/loaded {len(result['anims'])}/{len(anim_fbx_files)} Lin Suqiu AnimSequences into {CHAR_ANIM_DEST_DIR}."
                )
            elif anim_fbx_files:
                log_warn("Skipped AnimSequence import: SK_Ghost_LinSuqiu skeleton could not be resolved.")
        else:
            log_err(f"Failed to import SkeletalMesh '{sk_name}' from {sk_ghost_fbx}")

    if cache is not None:
        cache.record_mi_group("characters_all", char_fp)
        cache.stats["mis_rebuilt"] += len(char_mat_items)
    return result


# ---------------------------------------------------------------------------
# Stage 3: Native UE 5.9 Playable Blueprints (0 compile errors, 0 warnings)
# ---------------------------------------------------------------------------
def _bp_wire(out_pin: Any, in_pin: Any, label: str = "") -> bool:
    pl = unreal.BlueprintGraphPinLibrary
    if out_pin is None or in_pin is None or not pl.is_valid(out_pin) or not pl.is_valid(in_pin):
        log_warn(f"BP wire skipped (invalid pin): {label}")
        return False
    ok = bool(pl.try_create_connection(out_pin, in_pin))
    if not ok:
        log_warn(f"BP wire failed: {label} ({pl.get_pin_name(out_pin)} -> {pl.get_pin_name(in_pin)})")
    return ok


def _bp_set_pin(node: Any, pin_name: str, value: str) -> bool:
    bel = unreal.BlueprintEditorLibrary
    pl = unreal.BlueprintGraphPinLibrary
    pin = bel.find_input_pin(node, pin_name)
    if pin is None or not pl.is_valid(pin):
        log_warn(f"BP pin '{pin_name}' not found on {bel.get_node_title(node)}")
        return False
    return bool(pl.set_pin_value(pin, value))


def _bp_cast_obj_pin(cast_node: Any) -> Any:
    """Locale-safe lookup for a K2Node_DynamicCast output object pin (handles Chinese UE5 'As浮动pawn移动')."""
    bel = unreal.BlueprintEditorLibrary
    pl = unreal.BlueprintGraphPinLibrary
    for p in bel.list_output_pins(cast_node):
        pname = str(pl.get_pin_name(p))
        if pname not in ("then", "CastFailed"):
            return p
    return None


def _bp_assert_clean_compile(bp: Any, bp_name: str) -> None:
    bel = unreal.BlueprintEditorLibrary
    bge = unreal.BlueprintGraphEditor
    ok = bool(bel.compile_blueprint(bp))
    err_nodes = []
    warn_nodes = []
    graphs = list(bel.list_graphs(bp) or []) if hasattr(bel, "list_graphs") else []
    if not graphs:
        eg = bel.find_event_graph(bp)
        if eg is not None:
            graphs = [eg]
    for gr in graphs:
        ed = bge.get_graph_editor(gr)
        if ed is not None:
            err_nodes.extend(list(ed.list_nodes_with_errors() or []))
            warn_nodes.extend(list(ed.list_nodes_with_warnings() or []))
    if not ok or err_nodes or warn_nodes:
        for n in err_nodes:
            log_err(f"{bp_name} node ERROR: {bel.get_node_title(n)} -> {safe_get_prop(n, 'error_msg', '')}")
        for n in warn_nodes:
            log_warn(f"{bp_name} node WARNING: {bel.get_node_title(n)} -> {safe_get_prop(n, 'error_msg', '')}")
        raise RuntimeError(
            f"Blueprint '{bp_name}' failed clean compile check (ok={ok}, errors={len(err_nodes)}, warnings={len(warn_nodes)})"
        )
    log_info(f"Verified clean compile: {bp_name} (0 errors, 0 warnings)")


def _bp_wire_all(out_pins: List[Any], in_pin: Any, label: str = "") -> None:
    for idx, op in enumerate(out_pins):
        if op is not None:
            _bp_wire(op, in_pin, f"{label}[{idx}]")


def _bp_hud_draw_tex(
    hed: Any,
    bel: Any,
    tex_var: str,
    sx: Any,
    sy: Any,
    sw: str,
    sh: str,
    tint: str = "(R=1.0,G=1.0,B=1.0,A=0.95)",
) -> Any:
    n_gt = hed.add_get_member_variable_node(tex_var)
    n_dt = hed.add_call_function_node("/Script/Engine.HUD.DrawTexture")
    _bp_wire(bel.find_result_pin(n_gt), bel.find_input_pin(n_dt, "Texture"), f"{tex_var}->DrawTex")
    if isinstance(sx, str):
        _bp_set_pin(n_dt, "ScreenX", sx)
    else:
        _bp_wire(sx, bel.find_input_pin(n_dt, "ScreenX"), f"{tex_var}.SX")
    if isinstance(sy, str):
        _bp_set_pin(n_dt, "ScreenY", sy)
    else:
        _bp_wire(sy, bel.find_input_pin(n_dt, "ScreenY"), f"{tex_var}.SY")
    _bp_set_pin(n_dt, "ScreenW", sw)
    _bp_set_pin(n_dt, "ScreenH", sh)
    _bp_set_pin(n_dt, "TextureU", "0.0")
    _bp_set_pin(n_dt, "TextureV", "0.0")
    _bp_set_pin(n_dt, "TextureUWidth", "1.0")
    _bp_set_pin(n_dt, "TextureVHeight", "1.0")
    _bp_set_pin(n_dt, "TintColor", tint)
    return n_dt


def _bp_hud_draw_by_int_id(
    hed: Any,
    bel: Any,
    in_execs: List[Any],
    id_pin: Any,
    id_var_pairs: List[Tuple[int, str]],
    sx: Any,
    sy: Any,
    sw: str,
    sh: str,
    tint: str = "(R=1.0,G=1.0,B=1.0,A=0.95)",
    tag: str = "IdTex",
) -> List[Any]:
    """Chain EqualEqual_IntInt -> Branch -> DrawTexture for each (id, var); returns all outgoing exec pins."""
    cur_execs = list(in_execs)
    out_execs: List[Any] = []
    for target_id, tex_var in id_var_pairs:
        n_eq = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        _bp_wire(id_pin, bel.find_input_pin(n_eq, "A"), f"{tag}.{target_id}.A")
        _bp_set_pin(n_eq, "B", str(target_id))
        n_br = hed.add_branch_node()
        _bp_wire_all(cur_execs, bel.find_execute_pin(n_br), f"{tag}.{target_id}.Br")
        _bp_wire(bel.find_result_pin(n_eq), bel.find_condition_pin(n_br), f"{tag}.{target_id}.Cond")
        n_dt = _bp_hud_draw_tex(hed, bel, tex_var, sx, sy, sw, sh, tint=tint)
        _bp_wire(bel.find_then_pin(n_br), bel.find_execute_pin(n_dt), f"{tag}.{target_id}.Draw")
        out_execs.append(bel.find_then_pin(n_dt))
        cur_execs = [bel.find_else_pin(n_br)]
    out_execs.extend(cur_execs)
    return out_execs


def build_playable_pawn_and_gamemode(
    masters: Optional[Dict[str, Any]] = None,
    imported: Optional[Dict[str, Any]] = None,
    char_manifest: Optional[Dict[str, Any]] = None,
    char_assets: Optional[Dict[str, Any]] = None,
    hud_texs: Optional[Dict[str, Any]] = None,
    mi_lookup: Optional[Dict[str, Any]] = None,
    menu_texs: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Create & compile 11 native UE 5.9 playable horror Blueprints (0 errors, 0 warnings):
      1) BP_PTPlayerPawn (WASD+Mouse+Collision+Shift sprint+F flashlight w/ battery drain & low-battery flicker
         +E context interact+1/2 4-meter judgment+R patrol replay+Tab rules+breathing/walking head-bob & hand sway
         +dynamic PT_HeartbeatAudio)
      2) BP_MeterBox_1F (4-meter alcove overlap + real cyan electric arc PointLight flash on wrong anomaly sign)
      3) BP_RedLampTaboo (corridor blood-red emergency lights + 7s [F] off & hold-still survival / violation reset)
      4) BP_BreakerSwitch_1F (modeled L-wing industrial breaker cabinet + animated brass lever + red->green indicator)
      5) BP_StoryInteractSpot (Door 101 w/ red-lamp hook, Red Shoes, Sealed Unit Gate)
      6) BP_LinSuqiuScare (grounded Lin Suqiu apparition + 4.8m P.T. blackout/flicker/sting vanish scare)
      7) BP_StormLightning (14-22s periodic exterior double-flash lightning + distant thunder rumble)
      8) BP_PTHorrorHUD (crisp zero-tofu Chinese 1999 HUD textures + live battery bar + red-lamp crimson vignette)
      9) BP_CaptureViewmodelRig (foreground MPFB2 hands rig for capture shots, auto-hidden on PIE BeginPlay)
     10) GM_PTDemo (binds BP_PTPlayerPawn + BP_PTHorrorHUD)
     11) BP_FlickerLamp (runtime dying-fluorescent flicker + spatial 50Hz ballast buzz)
    """
    ensure_dir(BP_DEST_DIR)
    asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
    bel = unreal.BlueprintEditorLibrary
    bge = unreal.BlueprintGraphEditor
    audio_map = (imported or {}).get("audio", {})
    char_meshes = (char_assets or {}).get("meshes", {})
    fp_meta = (char_manifest or {}).get("fp_viewmodel", {})
    mi_map = mi_lookup or {}

    fp_offset = [
        float(fp_meta.get("camera_relative_offset_cm", [0.0, 0.0, 0.0])[0]),
        float(fp_meta.get("camera_relative_offset_cm", [0.0, 0.0, 0.0])[1]),
        float(fp_meta.get("camera_relative_offset_cm", [0.0, 0.0, 0.0])[2]),
    ]
    fp_rot = fp_meta.get("camera_relative_rotation_pyr_deg", [0.0, 0.0, 0.0])
    fl_origin = [
        float(fp_meta.get("flashlight_spotlight_origin_local_cm", [55.68, 15.17, -13.31])[0]),
        float(fp_meta.get("flashlight_spotlight_origin_local_cm", [55.68, 15.17, -13.31])[1]),
        float(fp_meta.get("flashlight_spotlight_origin_local_cm", [55.68, 15.17, -13.31])[2]),
    ]
    fl_rot = fp_meta.get("flashlight_spotlight_rotation_pyr_deg", [-1.2, -1.5, 0.0])

    # Clear any level actors in the currently open map FIRST (without creating any temp .umap),
    # then force-delete all 17 Blueprints cleanly as a single batch so zero cross-BP references linger!
    actor_sub = get_subsystem("EditorActorSubsystem")
    if actor_sub is not None and hasattr(actor_sub, "get_all_level_actors"):
        skip_cls = {
            "WorldSettings",
            "Brush",
            "DefaultPhysicsVolume",
            "GameNetworkManager",
            "AbstractNavData",
            "GameplayDebuggerPlayerManager",
            "ChaosDebugDrawActor",
        }
        for act in list(actor_sub.get_all_level_actors() or []):
            try:
                if act.get_class().get_name() not in skip_cls:
                    actor_sub.destroy_actor(act)
            except Exception:
                pass
    try:
        u_sub = get_subsystem("UnrealEditorSubsystem")
        cur_w = u_sub.get_editor_world() if u_sub and hasattr(u_sub, "get_editor_world") else None
        if cur_w is not None:
            ws = cur_w.get_world_settings()
            if ws is not None:
                safe_set_prop(ws, "default_game_mode", None)
    except Exception:
        pass

    bp_delete_order = (
        "GM_MainMenu",
        "HUD_MainMenu",
        "PC_MainMenu",
        "GM_PTDemo",
        "BP_PTHorrorHUD",
        "PC_PTGameController",
        "BP_StoryInteractSpot",
        "BP_MeterBox_1F",
        "BP_RedLampTaboo",
        "BP_BreakerSwitch_1F",
        "BP_StormLightning",
        "BP_LinSuqiuScare",
        "BP_CaptureViewmodelRig",
        "BP_PTPlayerPawn",
        "BP_FlickerLamp",
        "GI_XingfuliGameInstance",
        "SG_XingfuliSave",
    )
    loaded_old_bps: List[Any] = []
    for old_name in bp_delete_order:
        old_p = f"{BP_DEST_DIR}/{old_name}"
        if asset_exists(old_p):
            obj = asset_load(old_p)
            if obj is not None:
                loaded_old_bps.append(obj)
    if loaded_old_bps:
        api = get_asset_api()
        if api is not None and hasattr(api, "delete_loaded_assets"):
            api.delete_loaded_assets(loaded_old_bps)
    for old_name in bp_delete_order:
        old_p = f"{BP_DEST_DIR}/{old_name}"
        if asset_exists(old_p):
            asset_delete(old_p)
    if hasattr(unreal, "SystemLibrary") and hasattr(unreal.SystemLibrary, "collect_garbage"):
        try:
            unreal.SystemLibrary.collect_garbage()
        except Exception:
            pass
    # Fallback: if any BP package stayed alive in memory despite batch delete, force-delete it individually once more
    for old_name in bp_delete_order:
        old_p = f"{BP_DEST_DIR}/{old_name}"
        if asset_exists(old_p):
            obj = asset_load(old_p)
            api = get_asset_api()
            if obj is not None and api is not None and hasattr(api, "delete_loaded_asset"):
                api.delete_loaded_asset(obj)
            if asset_exists(old_p):
                asset_delete(old_p)
    # Remove any leftover on-disk .uasset whose package was unloaded
    for old_name in bp_delete_order:
        old_p = f"{BP_DEST_DIR}/{old_name}"
        if not asset_exists(old_p):
            ufile = PROJECT_DIR / "Content" / "Blueprints" / f"{old_name}.uasset"
            if ufile.is_file():
                try:
                    ufile.unlink()
                except Exception:
                    pass

    bps: Dict[str, Any] = {}

    # ------------------------------------------------------------------
    # 0. SG_XingfuliSave + GI_XingfuliGameInstance (Cross-Level Save & Settings)
    # ------------------------------------------------------------------
    fw_core = build_game_framework.build_save_and_game_instance(_fw_ctx())
    bps.update(fw_core)
    sg_cls_path = bps["save_game"].generated_class().get_path_name()
    gi_cls_path = bps["game_instance"].generated_class().get_path_name()

    # ------------------------------------------------------------------
    # 1. BP_PTPlayerPawn (Full Round 4 Core Loop + Head-Bob + Battery + Heartbeat)
    # ------------------------------------------------------------------
    pawn_factory = unreal.BlueprintFactory()
    safe_set_prop(pawn_factory, "parent_class", unreal.DefaultPawn)
    pawn_bp = asset_tools.create_asset("BP_PTPlayerPawn", BP_DEST_DIR, unreal.Blueprint, pawn_factory)

    if pawn_bp is not None:
        try:
            gen_cls = pawn_bp.generated_class()
            cdo = unreal.get_default_object(gen_cls)
            safe_set_prop(cdo, "base_eye_height", 0.0)
            safe_set_prop(cdo, "add_default_movement_bindings", True)
            move_comp = safe_get_prop(cdo, "movement_component")
            if move_comp is not None:
                safe_set_prop(move_comp, "max_speed", 172.0)
                safe_set_prop(move_comp, "acceleration", 860.0)
                safe_set_prop(move_comp, "deceleration", 1900.0)
                safe_set_prop(move_comp, "constrain_to_plane", True)
                safe_set_prop(move_comp, "plane_constraint_normal", unreal.Vector(0.0, 0.0, 1.0))
                safe_set_prop(move_comp, "plane_constraint_origin", unreal.Vector(0.0, 0.0, 160.0))
            coll_comp = safe_get_prop(cdo, "collision_component")
            if coll_comp is not None:
                safe_set_prop(coll_comp, "sphere_radius", 28.0)
                safe_set_prop(coll_comp, "generate_overlap_events", True)
            mesh_comp = safe_get_prop(cdo, "mesh_component")
            if mesh_comp is not None:
                safe_set_prop(mesh_comp, "visible", False)
                safe_set_prop(mesh_comp, "hidden_in_game", True)
        except Exception as exc:
            log_warn(f"BP_PTPlayerPawn CDO tuning partial: {exc}")

        sub_sys = get_subsystem("SubobjectDataSubsystem")
        if sub_sys is not None and hasattr(sub_sys, "k2_gather_subobject_data_for_blueprint"):
            handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(pawn_bp))
            if handles:
                root_handle = handles[0]
                cam_handle, cam_obj = add_blueprint_component(
                    sub_sys, pawn_bp, root_handle, unreal.CameraComponent, "PT_Camera"
                )
                if cam_obj is not None:
                    safe_set_prop(cam_obj, "use_pawn_control_rotation", True)
                    safe_set_prop(cam_obj, "field_of_view", float(fp_meta.get("recommended_fov_horizontal_deg", 70.0)))

                fp_sm = char_meshes.get("SM_FP_Hands_Flashlight")
                if fp_sm is not None:
                    _, fp_comp = add_blueprint_component(
                        sub_sys, pawn_bp, cam_handle, unreal.StaticMeshComponent, "PT_FPHandsMesh"
                    )
                    if fp_comp is not None:
                        safe_set_prop(fp_comp, "static_mesh", fp_sm)
                        safe_set_prop(
                            fp_comp,
                            "relative_location",
                            unreal.Vector(float(fp_offset[0]), float(fp_offset[1]), float(fp_offset[2])),
                        )
                        safe_set_prop(
                            fp_comp,
                            "relative_rotation",
                            unreal.Rotator(roll=float(fp_rot[2]), pitch=float(fp_rot[0]), yaw=float(fp_rot[1])),
                        )
                        safe_set_prop(fp_comp, "cast_shadow", False)
                        safe_set_prop(fp_comp, "generate_overlap_events", False)
                        if hasattr(unreal, "CollisionEnabled"):
                            fp_comp.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)

                _, flash_obj = add_blueprint_component(
                    sub_sys, pawn_bp, cam_handle, unreal.SpotLightComponent, "PT_Flashlight"
                )
                if flash_obj is not None:
                    safe_set_prop(
                        flash_obj,
                        "relative_location",
                        unreal.Vector(float(fl_origin[0]), float(fl_origin[1]), float(fl_origin[2])),
                    )
                    safe_set_prop(
                        flash_obj,
                        "relative_rotation",
                        unreal.Rotator(roll=float(fl_rot[2]), pitch=float(fl_rot[0]), yaw=float(fl_rot[1])),
                    )
                    if hasattr(unreal, "LightUnits"):
                        safe_set_prop(flash_obj, "intensity_units", unreal.LightUnits.CANDELAS)
                    safe_set_prop(flash_obj, "intensity", 340.0)
                    safe_set_prop(flash_obj, "use_temperature", True)
                    safe_set_prop(flash_obj, "temperature", 4100.0)
                    safe_set_prop(flash_obj, "light_color", make_rgb_color(255, 242, 218))
                    safe_set_prop(flash_obj, "inner_cone_angle", 8.5)
                    safe_set_prop(flash_obj, "outer_cone_angle", 22.5)
                    safe_set_prop(flash_obj, "attenuation_radius", 1750.0)
                    safe_set_prop(flash_obj, "source_radius", 1.8)
                    safe_set_prop(flash_obj, "cast_shadows", True)
                    safe_set_prop(flash_obj, "volumetric_scattering_intensity", 3.6)

                _, spill_obj = add_blueprint_component(
                    sub_sys, pawn_bp, cam_handle, unreal.SpotLightComponent, "PT_FlashlightSpill"
                )
                if spill_obj is not None:
                    safe_set_prop(
                        spill_obj,
                        "relative_location",
                        unreal.Vector(float(fl_origin[0]) - 2.0, float(fl_origin[1]), float(fl_origin[2])),
                    )
                    safe_set_prop(
                        spill_obj,
                        "relative_rotation",
                        unreal.Rotator(roll=float(fl_rot[2]), pitch=float(fl_rot[0]), yaw=float(fl_rot[1])),
                    )
                    if hasattr(unreal, "LightUnits"):
                        safe_set_prop(spill_obj, "intensity_units", unreal.LightUnits.CANDELAS)
                    safe_set_prop(spill_obj, "intensity", 18.0)
                    safe_set_prop(spill_obj, "use_temperature", True)
                    safe_set_prop(spill_obj, "temperature", 3800.0)
                    safe_set_prop(spill_obj, "inner_cone_angle", 18.0)
                    safe_set_prop(spill_obj, "outer_cone_angle", 44.0)
                    safe_set_prop(spill_obj, "attenuation_radius", 680.0)
                    safe_set_prop(spill_obj, "cast_shadows", False)
                    safe_set_prop(spill_obj, "volumetric_scattering_intensity", 0.35)

                _, hand_bounce = add_blueprint_component(
                    sub_sys, pawn_bp, cam_handle, unreal.PointLightComponent, "PT_HandBounceLight"
                )
                if hand_bounce is not None:
                    safe_set_prop(hand_bounce, "relative_location", unreal.Vector(46.0, 8.0, 2.0))
                    if hasattr(unreal, "LightUnits"):
                        safe_set_prop(hand_bounce, "intensity_units", unreal.LightUnits.CANDELAS)
                    safe_set_prop(hand_bounce, "intensity", 0.28)
                    safe_set_prop(hand_bounce, "use_temperature", True)
                    safe_set_prop(hand_bounce, "temperature", 3250.0)
                    safe_set_prop(hand_bounce, "light_color", make_rgb_color(255, 218, 174))
                    safe_set_prop(hand_bounce, "attenuation_radius", 68.0)
                    safe_set_prop(hand_bounce, "source_radius", 11.0)
                    safe_set_prop(hand_bounce, "cast_shadows", False)
                    safe_set_prop(hand_bounce, "volumetric_scattering_intensity", 0.0)

                # Dynamic looping heartbeat audio (volume & pitch modulated by Lin Suqiu proximity / Red-Lamp / Arc Shock)
                _, hb_comp = add_blueprint_component(
                    sub_sys, pawn_bp, root_handle, unreal.AudioComponent, "PT_HeartbeatAudio"
                )
                if hb_comp is not None:
                    hb_wav = audio_map.get("SFX_Heartbeat") or audio_map.get("SFX_Horror_SubImpact")
                    if hb_wav is not None:
                        safe_set_prop(hb_comp, "sound", hb_wav)
                    safe_set_prop(hb_comp, "volume_multiplier", 0.0)
                    safe_set_prop(hb_comp, "pitch_multiplier", 0.95)
                    safe_set_prop(hb_comp, "auto_activate", True)
                    safe_set_prop(hb_comp, "allow_spatialization", False)

        # Register gameplay state & audio member variables
        eg = bel.find_event_graph(pawn_bp)
        ed = bge.get_graph_editor(eg)
        t_bool = bel.get_basic_type_by_name("bool")
        t_int = bel.get_basic_type_by_name("int")
        t_str = bel.get_basic_type_by_name("string")
        t_float = bel.get_basic_type_by_name("float")
        t_sound = bel.get_object_reference_type(unreal.SoundBase)

        for vname, vtype, vdef in (
            ("bFlashlightOn", t_bool, "true"),
            ("FlashlightBattery", t_float, "100.0"),
            ("bShowRules", t_bool, "false"),
            ("bInspectingMeter", t_bool, "false"),
            ("CurrentMeterIndex", t_int, "0"),
            ("MetersChecked", t_int, "0"),
            ("bTriggerRedLamp", t_bool, "false"),
            ("bRedLampActive", t_bool, "false"),
            ("bRedLampDone", t_bool, "false"),
            ("bBreakerPulled", t_bool, "false"),
            ("bRuleFailed", t_bool, "false"),
            ("bPatrolComplete", t_bool, "false"),
            ("HeartRatePulse", t_float, "0.0"),
            ("ArcFlashTimer", t_float, "0.0"),
            ("NearInteractKind", t_int, "0"),
            ("ActivePromptId", t_int, "0"),
            ("ActiveToastId", t_int, "0"),
            ("ToastTimer", t_float, "0.0"),
            ("PendingStoryToastId", t_int, "0"),
            ("PendingStoryTriggerRedLamp", t_bool, "false"),
            ("bHasInteractTarget", t_bool, "false"),
            ("InteractPrompt", t_str, ""),
            ("PendingSubtitle", t_str, ""),
            ("ActiveSubtitle", t_str, ""),
            ("SubtitleTimer", t_float, "0.0"),
            ("PendingSoundVolume", t_float, "0.9"),
            ("PendingSoundPitch", t_float, "1.0"),
            ("MouseSensitivity", t_float, "1.0"),
            ("FieldOfView", t_float, "70.0"),
            ("bInvertY", t_bool, "false"),
            ("bIsPaused", t_bool, "false"),
            ("bShowFPS", t_bool, "false"),
            ("SmoothedFPS", t_float, "60.0"),
            ("FlashlightClickSound", t_sound, ""),
            ("SignCheckSound", t_sound, ""),
            ("RedPenSound", t_sound, ""),
            ("ArcJoltSound", t_sound, ""),
            ("RuleViolationSound", t_sound, ""),
            ("LockedIronSound", t_sound, ""),
            ("BreakerThrowSound", t_sound, ""),
            ("PendingInteractSound", t_sound, ""),
        ):
            ed.add_member_variable(vname, vtype, vdef)
        bel.compile_blueprint(pawn_bp)

        cdo = unreal.get_default_object(pawn_bp.generated_class())
        sound_bindings = (
            ("FlashlightClickSound", "SFX_Flashlight_Click"),
            ("SignCheckSound", "SFX_Sign_Check"),
            ("RedPenSound", "SFX_RedPen_Scratch"),
            ("ArcJoltSound", "SFX_Meter_ArcJolt"),
            ("RuleViolationSound", "SFX_Rule_Violation"),
            ("LockedIronSound", "SFX_Door_LockedIron"),
            ("BreakerThrowSound", "SFX_Breaker_Throw"),
        )
        for prop_n, aud_k in sound_bindings:
            if audio_map.get(aud_k) is not None:
                safe_set_prop(cdo, prop_n, audio_map[aud_k])

        # --- EventGraph 0: ApplySettingsFromGI + ReceiveBeginPlay (Live Settings & Save Progress Restore) ---
        n_ce_apply = ed.add_custom_event_node("ApplySettingsFromGI")
        bel.compile_blueprint(pawn_bp)
        pawn_self_cls_path = pawn_bp.generated_class().get_path_name()

        t_gi_a, _f_gi_a, as_gi_a = build_game_framework._wire_cast_gi(
            eg, ed, bel, gi_cls_path, bel.find_then_pin(n_ce_apply), "PawnApply", _fw_ctx()
        )
        n_g_sda = ed.add_get_member_variable_node("SaveData", gi_cls_path)
        _bp_wire(as_gi_a, bel.find_self_pin(n_g_sda), "PawnApply.SD")
        sda_pin = bel.find_result_pin(n_g_sda)
        n_va = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        n_bva = ed.add_branch_node()
        _bp_wire(t_gi_a, bel.find_execute_pin(n_bva), "PawnApply.BrV")
        _bp_wire(sda_pin, bel.find_input_pin(n_va, "Object"), "PawnApply.VObj")
        _bp_wire(bel.find_result_pin(n_va), bel.find_condition_pin(n_bva), "PawnApply.VC")

        n_sg_sens = ed.add_get_member_variable_node("MouseSensitivity", sg_cls_path)
        n_sg_fov = ed.add_get_member_variable_node("FieldOfView", sg_cls_path)
        n_sg_inv = ed.add_get_member_variable_node("InvertY", sg_cls_path)
        n_sg_fps = ed.add_get_member_variable_node("ShowFPS", sg_cls_path)
        for ng_sg in (n_sg_sens, n_sg_fov, n_sg_inv, n_sg_fps):
            _bp_wire(sda_pin, bel.find_self_pin(ng_sg), "PawnApply.SG")

        n_s_sens = ed.add_set_member_variable_node("MouseSensitivity")
        n_s_fov = ed.add_set_member_variable_node("FieldOfView")
        n_s_inv = ed.add_set_member_variable_node("bInvertY")
        n_s_fps = ed.add_set_member_variable_node("bShowFPS")
        n_g_cam0 = ed.add_get_member_variable_node("PT_Camera")
        n_set_fov = ed.add_call_function_node("/Script/Engine.CameraComponent.SetFieldOfView")

        _bp_wire(bel.find_then_pin(n_bva), bel.find_execute_pin(n_s_sens), "PA->Sens")
        _bp_wire(bel.find_result_pin(n_sg_sens), bel.find_input_pin(n_s_sens, "MouseSensitivity"), "PA.SensV")
        _bp_wire(bel.find_then_pin(n_s_sens), bel.find_execute_pin(n_s_fov), "PA->Fov")
        _bp_wire(bel.find_result_pin(n_sg_fov), bel.find_input_pin(n_s_fov, "FieldOfView"), "PA.FovV")
        _bp_wire(bel.find_then_pin(n_s_fov), bel.find_execute_pin(n_s_inv), "PA->Inv")
        _bp_wire(bel.find_result_pin(n_sg_inv), bel.find_input_pin(n_s_inv, "bInvertY"), "PA.InvV")
        _bp_wire(bel.find_then_pin(n_s_inv), bel.find_execute_pin(n_s_fps), "PA->FPS")
        _bp_wire(bel.find_result_pin(n_sg_fps), bel.find_input_pin(n_s_fps, "bShowFPS"), "PA.FPSV")
        _bp_wire(bel.find_then_pin(n_s_fps), bel.find_execute_pin(n_set_fov), "PA->CamFOV")
        _bp_wire(bel.find_result_pin(n_g_cam0), bel.find_self_pin(n_set_fov), "PA.CamSelf")
        _bp_wire(bel.find_output_pin(n_s_fov, "Output_Get"), bel.find_input_pin(n_set_fov, "InFieldOfView"), "PA.CamFOVV")

        # ReceiveBeginPlay: ApplySettingsFromGI + restore saved MetersChecked (1..3) on ContinuePatrol
        n_pbp = bel.create_entry_point(eg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, -320))
        n_call_app = ed.add_call_function_node(f"{pawn_self_cls_path}.ApplySettingsFromGI")
        _bp_wire(bel.find_then_pin(n_pbp), bel.find_execute_pin(n_call_app), "PBP->Apply")
        t_gi_bp, _f_gi_bp, as_gi_bp = build_game_framework._wire_cast_gi(
            eg, ed, bel, gi_cls_path, bel.find_then_pin(n_call_app), "PBP.GI", _fw_ctx()
        )
        n_g_sdb = ed.add_get_member_variable_node("SaveData", gi_cls_path)
        _bp_wire(as_gi_bp, bel.find_self_pin(n_g_sdb), "PBP.SD")
        sdb_pin = bel.find_result_pin(n_g_sdb)
        n_vb = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        n_bvb = ed.add_branch_node()
        _bp_wire(t_gi_bp, bel.find_execute_pin(n_bvb), "PBP.BrV")
        _bp_wire(sdb_pin, bel.find_input_pin(n_vb, "Object"), "PBP.VObj")
        _bp_wire(bel.find_result_pin(n_vb), bel.find_condition_pin(n_bvb), "PBP.VC")

        n_g_smc = ed.add_get_member_variable_node("SavedMetersChecked", sg_cls_path)
        _bp_wire(sdb_pin, bel.find_self_pin(n_g_smc), "PBP.SMC")
        smc_pin = bel.find_result_pin(n_g_smc)
        n_gt0_m = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Greater_IntInt")
        n_lt4_m = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Less_IntInt")
        n_and_m = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
        n_br_res = ed.add_branch_node()
        _bp_wire(smc_pin, bel.find_input_pin(n_gt0_m, "A"), "PBP.GT0")
        _bp_set_pin(n_gt0_m, "B", "0")
        _bp_wire(smc_pin, bel.find_input_pin(n_lt4_m, "A"), "PBP.LT4")
        _bp_set_pin(n_lt4_m, "B", "4")
        _bp_wire(bel.find_result_pin(n_gt0_m), bel.find_input_pin(n_and_m, "A"), "PBP.MA")
        _bp_wire(bel.find_result_pin(n_lt4_m), bel.find_input_pin(n_and_m, "B"), "PBP.MB")
        _bp_wire(bel.find_then_pin(n_bvb), bel.find_execute_pin(n_br_res), "PBP.BrRes")
        _bp_wire(bel.find_result_pin(n_and_m), bel.find_condition_pin(n_br_res), "PBP.ResC")

        n_s_rmc = ed.add_set_member_variable_node("MetersChecked")
        n_s_rcmi = ed.add_set_member_variable_node("CurrentMeterIndex")
        n_ge2_r = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_IntInt")
        n_s_rrld = ed.add_set_member_variable_node("bRedLampDone")
        _bp_wire(bel.find_then_pin(n_br_res), bel.find_execute_pin(n_s_rmc), "PBP.SetMC")
        _bp_wire(smc_pin, bel.find_input_pin(n_s_rmc, "MetersChecked"), "PBP.MCV")
        _bp_wire(bel.find_then_pin(n_s_rmc), bel.find_execute_pin(n_s_rcmi), "PBP.SetCMI")
        _bp_wire(smc_pin, bel.find_input_pin(n_s_rcmi, "CurrentMeterIndex"), "PBP.CMIV")
        _bp_wire(smc_pin, bel.find_input_pin(n_ge2_r, "A"), "PBP.GE2")
        _bp_set_pin(n_ge2_r, "B", "2")
        _bp_wire(bel.find_then_pin(n_s_rcmi), bel.find_execute_pin(n_s_rrld), "PBP.SetRLD")
        _bp_wire(bel.find_result_pin(n_ge2_r), bel.find_input_pin(n_s_rrld, "bRedLampDone"), "PBP.RLDV")

        # Helper to toggle all 3 flashlight light components to a bool pin/value
        def _wire_set_flashlight_vis(prev_then: Any, vis_pin_or_lit: Any, tag: str) -> Any:
            n_gs = ed.add_get_member_variable_node("PT_Flashlight")
            n_vs = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
            n_gp = ed.add_get_member_variable_node("PT_FlashlightSpill")
            n_vp = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
            n_gb = ed.add_get_member_variable_node("PT_HandBounceLight")
            n_vb = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
            _bp_wire(prev_then, bel.find_execute_pin(n_vs), f"{tag}->Spot")
            _bp_wire(bel.find_result_pin(n_gs), bel.find_self_pin(n_vs), f"{tag}.SpotSelf")
            _bp_wire(bel.find_then_pin(n_vs), bel.find_execute_pin(n_vp), f"{tag}->Spill")
            _bp_wire(bel.find_result_pin(n_gp), bel.find_self_pin(n_vp), f"{tag}.SpillSelf")
            _bp_wire(bel.find_then_pin(n_vp), bel.find_execute_pin(n_vb), f"{tag}->Bounce")
            _bp_wire(bel.find_result_pin(n_gb), bel.find_self_pin(n_vb), f"{tag}.BounceSelf")
            for vn in (n_vs, n_vp, n_vb):
                if isinstance(vis_pin_or_lit, str):
                    _bp_set_pin(vn, "bNewVisibility", vis_pin_or_lit)
                else:
                    _bp_wire(vis_pin_or_lit, bel.find_input_pin(vn, "bNewVisibility"), f"{tag}.Vis")
            return bel.find_then_pin(n_vb)

        # --- EventGraph 1: [F] Flashlight Toggle (respects FlashlightBattery > 0) ---
        n_key_f = bel.create_entry_point(eg, "entry Key|F", unreal.Vector2D(0, 0))
        n_get_fl = ed.add_get_member_variable_node("bFlashlightOn")
        n_not_fl = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
        n_get_bat = ed.add_get_member_variable_node("FlashlightBattery")
        n_bat_gt = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Greater_DoubleDouble")
        n_want_on = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
        n_set_fl = ed.add_set_member_variable_node("bFlashlightOn")
        n_get_click = ed.add_get_member_variable_node("FlashlightClickSound")
        n_play_click = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")

        _bp_wire(bel.find_output_pin(n_key_f, "Pressed"), bel.find_execute_pin(n_set_fl), "F->SetFL")
        _bp_wire(bel.find_result_pin(n_get_fl), bel.find_input_pin(n_not_fl, "A"), "GetFL->Not")
        _bp_wire(bel.find_result_pin(n_get_bat), bel.find_input_pin(n_bat_gt, "A"), "Bat->GT0")
        _bp_set_pin(n_bat_gt, "B", "0.0")
        _bp_wire(bel.find_result_pin(n_not_fl), bel.find_input_pin(n_want_on, "A"), "NotFL->And")
        _bp_wire(bel.find_result_pin(n_bat_gt), bel.find_input_pin(n_want_on, "B"), "BatGT->And")
        _bp_wire(bel.find_result_pin(n_want_on), bel.find_input_pin(n_set_fl, "bFlashlightOn"), "WantOn->SetFL")
        f_vis_done = _wire_set_flashlight_vis(bel.find_then_pin(n_set_fl), bel.find_output_pin(n_set_fl, "Output_Get"), "FKey")
        _bp_wire(f_vis_done, bel.find_execute_pin(n_play_click), "FVis->Click")
        _bp_wire(bel.find_result_pin(n_get_click), bel.find_input_pin(n_play_click, "Sound"), "ClickSnd->Play2D")
        _bp_set_pin(n_play_click, "VolumeMultiplier", "0.85")

        # --- EventGraph 2: [LeftShift] Sprint (275 cm/s / 172 cm/s) ---
        n_key_sh = bel.create_entry_point(eg, "entry Key|LeftShift", unreal.Vector2D(0, 320))
        n_get_mv1 = ed.add_call_function_node("/Script/Engine.Pawn.GetMovementComponent")
        n_cast_mv1 = bel.create_node_from_reference(eg, "cast FloatingPawnMovement", unreal.Vector2D(260, 300))
        n_set_spd1 = bel.create_node_from_reference(eg, "set FloatingPawnMovement.MaxSpeed", unreal.Vector2D(540, 300))
        _bp_wire(bel.find_output_pin(n_key_sh, "Pressed"), bel.find_execute_pin(n_cast_mv1), "ShiftP->CastMv")
        _bp_wire(bel.find_result_pin(n_get_mv1), bel.find_input_pin(n_cast_mv1, "Object"), "GetMv->CastMv")
        _bp_wire(bel.find_then_pin(n_cast_mv1), bel.find_execute_pin(n_set_spd1), "CastMv->SetSpd1")
        _bp_wire(_bp_cast_obj_pin(n_cast_mv1), bel.find_self_pin(n_set_spd1), "AsMv->SetSpd1")
        _bp_set_pin(n_set_spd1, "MaxSpeed", "275.0")

        n_get_mv2 = ed.add_call_function_node("/Script/Engine.Pawn.GetMovementComponent")
        n_cast_mv2 = bel.create_node_from_reference(eg, "cast FloatingPawnMovement", unreal.Vector2D(260, 440))
        n_set_spd2 = bel.create_node_from_reference(eg, "set FloatingPawnMovement.MaxSpeed", unreal.Vector2D(540, 440))
        _bp_wire(bel.find_output_pin(n_key_sh, "Released"), bel.find_execute_pin(n_cast_mv2), "ShiftR->CastMv2")
        _bp_wire(bel.find_result_pin(n_get_mv2), bel.find_input_pin(n_cast_mv2, "Object"), "GetMv2->CastMv2")
        _bp_wire(bel.find_then_pin(n_cast_mv2), bel.find_execute_pin(n_set_spd2), "CastMv2->SetSpd2")
        _bp_wire(_bp_cast_obj_pin(n_cast_mv2), bel.find_self_pin(n_set_spd2), "AsMv2->SetSpd2")
        _bp_set_pin(n_set_spd2, "MaxSpeed", "172.0")

        # --- EventGraph 3: [Tab] Toggle 1999 Rule Reference Sheet ---
        n_key_tab = bel.create_entry_point(eg, "entry Key|Tab", unreal.Vector2D(0, 620))
        n_get_rl = ed.add_get_member_variable_node("bShowRules")
        n_not_rl = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
        n_set_rl = ed.add_set_member_variable_node("bShowRules")
        _bp_wire(bel.find_output_pin(n_key_tab, "Pressed"), bel.find_execute_pin(n_set_rl), "Tab->SetRules")
        _bp_wire(bel.find_result_pin(n_get_rl), bel.find_input_pin(n_not_rl, "A"), "GetRules->Not")
        _bp_wire(bel.find_result_pin(n_not_rl), bel.find_input_pin(n_set_rl, "bShowRules"), "Not->SetRules")

        # --- EventGraph 4: [E] Context Interact (1=MeterBox, 2=L-Wing Breaker, else StorySpot) ---
        n_key_e = bel.create_entry_point(eg, "entry Key|E", unreal.Vector2D(0, 820))
        n_g_end1 = ed.add_get_member_variable_node("bRuleFailed")
        n_g_end2 = ed.add_get_member_variable_node("bPatrolComplete")
        n_or_end = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanOR")
        n_not_end = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
        n_br_alive = ed.add_branch_node()
        _bp_wire(bel.find_output_pin(n_key_e, "Pressed"), bel.find_execute_pin(n_br_alive), "E->BrAlive")
        _bp_wire(bel.find_result_pin(n_g_end1), bel.find_input_pin(n_or_end, "A"), "Fail->OrEnd")
        _bp_wire(bel.find_result_pin(n_g_end2), bel.find_input_pin(n_or_end, "B"), "Comp->OrEnd")
        _bp_wire(bel.find_result_pin(n_or_end), bel.find_input_pin(n_not_end, "A"), "OrEnd->Not")
        _bp_wire(bel.find_result_pin(n_not_end), bel.find_condition_pin(n_br_alive), "NotEnd->BrAlive")

        # Branch A: NearInteractKind == 1 (1F 4-Meter Box)
        n_g_kind = ed.add_get_member_variable_node("NearInteractKind")
        n_eq_m = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        _bp_wire(bel.find_result_pin(n_g_kind), bel.find_input_pin(n_eq_m, "A"), "Kind->Eq1")
        _bp_set_pin(n_eq_m, "B", "1")
        n_br_m = ed.add_branch_node()
        _bp_wire(bel.find_then_pin(n_br_alive), bel.find_execute_pin(n_br_m), "Alive->BrMeter")
        _bp_wire(bel.find_result_pin(n_eq_m), bel.find_condition_pin(n_br_m), "Eq1->BrMeter")

        n_g_mc1 = ed.add_get_member_variable_node("MetersChecked")
        n_lt4 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Less_IntInt")
        _bp_wire(bel.find_result_pin(n_g_mc1), bel.find_input_pin(n_lt4, "A"), "MC->LT4")
        _bp_set_pin(n_lt4, "B", "4")
        n_br_mlt = ed.add_branch_node()
        _bp_wire(bel.find_then_pin(n_br_m), bel.find_execute_pin(n_br_mlt), "BrM->LT4")
        _bp_wire(bel.find_result_pin(n_lt4), bel.find_condition_pin(n_br_mlt), "LT4->Cond")

        # True (<4): toggle bInspectingMeter & sync CurrentMeterIndex = MetersChecked
        n_g_insp = ed.add_get_member_variable_node("bInspectingMeter")
        n_not_insp = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
        n_set_insp = ed.add_set_member_variable_node("bInspectingMeter")
        n_set_cmi = ed.add_set_member_variable_node("CurrentMeterIndex")
        n_pl_mclk = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
        _bp_wire(bel.find_then_pin(n_br_mlt), bel.find_execute_pin(n_set_insp), "LT4T->SetInsp")
        _bp_wire(bel.find_result_pin(n_g_insp), bel.find_input_pin(n_not_insp, "A"), "Insp->Not")
        _bp_wire(bel.find_result_pin(n_not_insp), bel.find_input_pin(n_set_insp, "bInspectingMeter"), "NotInsp->Set")
        _bp_wire(bel.find_then_pin(n_set_insp), bel.find_execute_pin(n_set_cmi), "SetInsp->SetCMI")
        _bp_wire(bel.find_result_pin(n_g_mc1), bel.find_input_pin(n_set_cmi, "CurrentMeterIndex"), "MC->CMI")
        _bp_wire(bel.find_then_pin(n_set_cmi), bel.find_execute_pin(n_pl_mclk), "SetCMI->Clk")
        _bp_wire(bel.find_result_pin(n_get_click), bel.find_input_pin(n_pl_mclk, "Sound"), "Clk->Play")
        _bp_set_pin(n_pl_mclk, "VolumeMultiplier", "0.65")
        _bp_set_pin(n_pl_mclk, "PitchMultiplier", "1.12")

        # False (>=4): toast 6 ("all 4 meters verified, go pull L-wing breaker")
        n_set_t6 = ed.add_set_member_variable_node("ActiveToastId")
        n_set_tt6 = ed.add_set_member_variable_node("ToastTimer")
        _bp_wire(bel.find_else_pin(n_br_mlt), bel.find_execute_pin(n_set_t6), "LT4F->Toast6")
        _bp_set_pin(n_set_t6, "ActiveToastId", "6")
        _bp_wire(bel.find_then_pin(n_set_t6), bel.find_execute_pin(n_set_tt6), "T6->TT6")
        _bp_set_pin(n_set_tt6, "ToastTimer", "4.5")

        # Branch B: NearInteractKind == 2 (L-Wing Breaker Switch)
        n_eq_b = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        _bp_wire(bel.find_result_pin(n_g_kind), bel.find_input_pin(n_eq_b, "A"), "Kind->Eq2")
        _bp_set_pin(n_eq_b, "B", "2")
        n_br_b = ed.add_branch_node()
        _bp_wire(bel.find_else_pin(n_br_m), bel.find_execute_pin(n_br_b), "BrMF->BrBrk")
        _bp_wire(bel.find_result_pin(n_eq_b), bel.find_condition_pin(n_br_b), "Eq2->BrBrk")

        n_ge4 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_IntInt")
        _bp_wire(bel.find_result_pin(n_g_mc1), bel.find_input_pin(n_ge4, "A"), "MC->GE4")
        _bp_set_pin(n_ge4, "B", "4")
        n_br_bge = ed.add_branch_node()
        _bp_wire(bel.find_then_pin(n_br_b), bel.find_execute_pin(n_br_bge), "BrBrkT->GE4")
        _bp_wire(bel.find_result_pin(n_ge4), bel.find_condition_pin(n_br_bge), "GE4->Cond")

        # Breaker unlocked (>=4): throw breaker & complete 1F patrol!
        n_set_bpul = ed.add_set_member_variable_node("bBreakerPulled")
        n_set_comp = ed.add_set_member_variable_node("bPatrolComplete")
        n_g_brks = ed.add_get_member_variable_node("BreakerThrowSound")
        n_pl_brk = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
        _bp_wire(bel.find_then_pin(n_br_bge), bel.find_execute_pin(n_set_bpul), "GE4T->Pulled")
        _bp_set_pin(n_set_bpul, "bBreakerPulled", "true")
        _bp_wire(bel.find_then_pin(n_set_bpul), bel.find_execute_pin(n_set_comp), "Pulled->Comp")
        _bp_set_pin(n_set_comp, "bPatrolComplete", "true")
        _bp_wire(bel.find_then_pin(n_set_comp), bel.find_execute_pin(n_pl_brk), "Comp->BrkSnd")
        _bp_wire(bel.find_result_pin(n_g_brks), bel.find_input_pin(n_pl_brk, "Sound"), "BrkSnd->Play")
        _bp_set_pin(n_pl_brk, "VolumeMultiplier", "1.0")
        t_gi_clr, _f_gi_clr, as_gi_clr = build_game_framework._wire_cast_gi(
            eg, ed, bel, gi_cls_path, bel.find_then_pin(n_pl_brk), "BrkClearGI", _fw_ctx()
        )
        n_rec_clr = ed.add_call_function_node(f"{gi_cls_path}.Record1FClear")
        _bp_wire(t_gi_clr, bel.find_execute_pin(n_rec_clr), "Brk->RecClear")
        _bp_wire(as_gi_clr, bel.find_self_pin(n_rec_clr), "GI->RecClear")

        # Breaker locked (<4): locked iron sound + toast 5
        n_g_lks = ed.add_get_member_variable_node("LockedIronSound")
        n_pl_lk = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
        n_set_t5 = ed.add_set_member_variable_node("ActiveToastId")
        n_set_tt5 = ed.add_set_member_variable_node("ToastTimer")
        _bp_wire(bel.find_else_pin(n_br_bge), bel.find_execute_pin(n_pl_lk), "GE4F->LkSnd")
        _bp_wire(bel.find_result_pin(n_g_lks), bel.find_input_pin(n_pl_lk, "Sound"), "LkSnd->Play")
        _bp_set_pin(n_pl_lk, "VolumeMultiplier", "0.9")
        _bp_wire(bel.find_then_pin(n_pl_lk), bel.find_execute_pin(n_set_t5), "LkSnd->Toast5")
        _bp_set_pin(n_set_t5, "ActiveToastId", "5")
        _bp_wire(bel.find_then_pin(n_set_t5), bel.find_execute_pin(n_set_tt5), "T5->TT5")
        _bp_set_pin(n_set_tt5, "ToastTimer", "3.8")

        # Branch C: Generic Story Spot (Door 101 / Red Shoes / Sealed Unit Gate)
        n_get_has = ed.add_get_member_variable_node("bHasInteractTarget")
        n_br_e = ed.add_branch_node()
        n_get_isnd = ed.add_get_member_variable_node("PendingInteractSound")
        n_get_ivol = ed.add_get_member_variable_node("PendingSoundVolume")
        n_get_ipit = ed.add_get_member_variable_node("PendingSoundPitch")
        n_play_int = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
        n_get_psub = ed.add_get_member_variable_node("PendingSubtitle")
        n_set_asub = ed.add_set_member_variable_node("ActiveSubtitle")
        n_set_tmr = ed.add_set_member_variable_node("SubtitleTimer")
        n_g_ptid = ed.add_get_member_variable_node("PendingStoryToastId")
        n_s_atid = ed.add_set_member_variable_node("ActiveToastId")
        n_s_attm = ed.add_set_member_variable_node("ToastTimer")
        # Door 101 optional Red-Lamp trigger if patrol already started (MetersChecked >= 1 & !bRedLampDone)
        n_g_str_rl = ed.add_get_member_variable_node("PendingStoryTriggerRedLamp")
        n_g_rldone = ed.add_get_member_variable_node("bRedLampDone")
        n_not_rld = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
        n_mc_ge1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_IntInt")
        n_and_rl1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
        n_and_rl2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
        n_br_srl = ed.add_branch_node()
        n_s_trig_rl = ed.add_set_member_variable_node("bTriggerRedLamp")

        _bp_wire(bel.find_else_pin(n_br_b), bel.find_execute_pin(n_br_e), "BrBF->StoryBr")
        _bp_wire(bel.find_result_pin(n_get_has), bel.find_condition_pin(n_br_e), "HasTarget->Cond")
        _bp_wire(bel.find_then_pin(n_br_e), bel.find_execute_pin(n_play_int), "StoryT->PlayInt")
        _bp_wire(bel.find_result_pin(n_get_isnd), bel.find_input_pin(n_play_int, "Sound"), "IntSnd->PlayInt")
        _bp_wire(bel.find_result_pin(n_get_ivol), bel.find_input_pin(n_play_int, "VolumeMultiplier"), "Vol->PlayInt")
        _bp_wire(bel.find_result_pin(n_get_ipit), bel.find_input_pin(n_play_int, "PitchMultiplier"), "Pitch->PlayInt")
        _bp_wire(bel.find_then_pin(n_play_int), bel.find_execute_pin(n_set_asub), "PlayInt->SetSub")
        _bp_wire(bel.find_result_pin(n_get_psub), bel.find_input_pin(n_set_asub, "ActiveSubtitle"), "PSub->ASub")
        _bp_wire(bel.find_then_pin(n_set_asub), bel.find_execute_pin(n_set_tmr), "SetSub->SetTmr")
        _bp_set_pin(n_set_tmr, "SubtitleTimer", "4.5")
        _bp_wire(bel.find_then_pin(n_set_tmr), bel.find_execute_pin(n_s_atid), "SetTmr->SetTid")
        _bp_wire(bel.find_result_pin(n_g_ptid), bel.find_input_pin(n_s_atid, "ActiveToastId"), "PTid->ATid")
        _bp_wire(bel.find_then_pin(n_s_atid), bel.find_execute_pin(n_s_attm), "SetTid->SetTT")
        _bp_set_pin(n_s_attm, "ToastTimer", "4.5")
        _bp_wire(bel.find_then_pin(n_s_attm), bel.find_execute_pin(n_br_srl), "SetTT->BrSRL")
        _bp_wire(bel.find_result_pin(n_g_rldone), bel.find_input_pin(n_not_rld, "A"), "RLDone->Not")
        _bp_wire(bel.find_result_pin(n_g_mc1), bel.find_input_pin(n_mc_ge1, "A"), "MC->GE1")
        _bp_set_pin(n_mc_ge1, "B", "1")
        _bp_wire(bel.find_result_pin(n_g_str_rl), bel.find_input_pin(n_and_rl1, "A"), "SRL->And1")
        _bp_wire(bel.find_result_pin(n_not_rld), bel.find_input_pin(n_and_rl1, "B"), "NotRLD->And1")
        _bp_wire(bel.find_result_pin(n_and_rl1), bel.find_input_pin(n_and_rl2, "A"), "And1->And2")
        _bp_wire(bel.find_result_pin(n_mc_ge1), bel.find_input_pin(n_and_rl2, "B"), "GE1->And2")
        _bp_wire(bel.find_result_pin(n_and_rl2), bel.find_condition_pin(n_br_srl), "And2->BrSRL")
        _bp_wire(bel.find_then_pin(n_br_srl), bel.find_execute_pin(n_s_trig_rl), "BrSRLT->TrigRL")
        _bp_set_pin(n_s_trig_rl, "bTriggerRedLamp", "true")

        # --- EventGraph 5: [1] Verify Normal (101=0 & 103=2 correct; 102=1 & 104=3 trigger electric arc shock!) ---
        n_key_1 = bel.create_entry_point(eg, "entry Key|One", unreal.Vector2D(0, 1460))
        n_g_in1 = ed.add_get_member_variable_node("bInspectingMeter")
        n_br_in1 = ed.add_branch_node()
        _bp_wire(bel.find_output_pin(n_key_1, "Pressed"), bel.find_execute_pin(n_br_in1), "K1->BrInsp")
        _bp_wire(bel.find_result_pin(n_g_in1), bel.find_condition_pin(n_br_in1), "Insp->K1")

        n_g_cmi1 = ed.add_get_member_variable_node("CurrentMeterIndex")
        n_mod1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Percent_IntInt")
        n_eq_ev = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        n_br_k1ok = ed.add_branch_node()
        _bp_wire(bel.find_result_pin(n_g_cmi1), bel.find_input_pin(n_mod1, "A"), "CMI->Mod2")
        _bp_set_pin(n_mod1, "B", "2")
        _bp_wire(bel.find_result_pin(n_mod1), bel.find_input_pin(n_eq_ev, "A"), "Mod2->Eq0")
        _bp_set_pin(n_eq_ev, "B", "0")
        _bp_wire(bel.find_then_pin(n_br_in1), bel.find_execute_pin(n_br_k1ok), "BrIn1T->K1Ok")
        _bp_wire(bel.find_result_pin(n_eq_ev), bel.find_condition_pin(n_br_k1ok), "Eq0->K1Ok")

        # K1 True (Correct Normal 101/103): MetersChecked++, CurrentMeterIndex=MC, SignCheckSound, toast
        n_g_mc_k1 = ed.add_get_member_variable_node("MetersChecked")
        n_add_k1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_IntInt")
        n_set_mc_k1 = ed.add_set_member_variable_node("MetersChecked")
        n_set_cmi_k1 = ed.add_set_member_variable_node("CurrentMeterIndex")
        n_g_sgn = ed.add_get_member_variable_node("SignCheckSound")
        n_pl_sgn = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
        n_ge4_k1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_IntInt")
        n_br_k1done = ed.add_branch_node()
        n_cls_in1 = ed.add_set_member_variable_node("bInspectingMeter")
        n_t6_k1 = ed.add_set_member_variable_node("ActiveToastId")
        n_tt6_k1 = ed.add_set_member_variable_node("ToastTimer")
        n_t1_k1 = ed.add_set_member_variable_node("ActiveToastId")
        n_tt1_k1 = ed.add_set_member_variable_node("ToastTimer")

        _bp_wire(bel.find_then_pin(n_br_k1ok), bel.find_execute_pin(n_set_mc_k1), "K1OkT->IncMC")
        _bp_wire(bel.find_result_pin(n_g_mc_k1), bel.find_input_pin(n_add_k1, "A"), "MC->Add1")
        _bp_set_pin(n_add_k1, "B", "1")
        _bp_wire(bel.find_result_pin(n_add_k1), bel.find_input_pin(n_set_mc_k1, "MetersChecked"), "Add1->SetMC")
        _bp_wire(bel.find_then_pin(n_set_mc_k1), bel.find_execute_pin(n_set_cmi_k1), "SetMC->SetCMI")
        _bp_wire(bel.find_output_pin(n_set_mc_k1, "Output_Get"), bel.find_input_pin(n_set_cmi_k1, "CurrentMeterIndex"), "MC->CMI")
        _bp_wire(bel.find_then_pin(n_set_cmi_k1), bel.find_execute_pin(n_pl_sgn), "SetCMI->Sgn")
        _bp_wire(bel.find_result_pin(n_g_sgn), bel.find_input_pin(n_pl_sgn, "Sound"), "Sgn->Play")
        _bp_set_pin(n_pl_sgn, "VolumeMultiplier", "0.95")
        _bp_wire(bel.find_then_pin(n_pl_sgn), bel.find_execute_pin(n_br_k1done), "Sgn->Done?")
        _bp_wire(bel.find_output_pin(n_set_mc_k1, "Output_Get"), bel.find_input_pin(n_ge4_k1, "A"), "MC->GE4")
        _bp_set_pin(n_ge4_k1, "B", "4")
        _bp_wire(bel.find_result_pin(n_ge4_k1), bel.find_condition_pin(n_br_k1done), "GE4->Done?")
        _bp_wire(bel.find_then_pin(n_br_k1done), bel.find_execute_pin(n_cls_in1), "DoneT->Close")
        _bp_set_pin(n_cls_in1, "bInspectingMeter", "false")
        _bp_wire(bel.find_then_pin(n_cls_in1), bel.find_execute_pin(n_t6_k1), "Close->T6")
        _bp_set_pin(n_t6_k1, "ActiveToastId", "6")
        _bp_wire(bel.find_then_pin(n_t6_k1), bel.find_execute_pin(n_tt6_k1), "T6->TT6")
        _bp_set_pin(n_tt6_k1, "ToastTimer", "5.0")
        _bp_wire(bel.find_else_pin(n_br_k1done), bel.find_execute_pin(n_t1_k1), "DoneF->T1")
        _bp_set_pin(n_t1_k1, "ActiveToastId", "1")
        _bp_wire(bel.find_then_pin(n_t1_k1), bel.find_execute_pin(n_tt1_k1), "T1->TT1")
        _bp_set_pin(n_tt1_k1, "ToastTimer", "3.2")
        # Persist meter 101 (MC==1) or 103 (MC==3) progress to SG_XingfuliSave
        t_gi_k1, _f_gi_k1, as_gi_k1 = build_game_framework._wire_cast_gi(
            eg, ed, bel, gi_cls_path, bel.find_then_pin(n_tt1_k1), "K1SaveGI", _fw_ctx()
        )
        n_k1_eq1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        _bp_wire(bel.find_output_pin(n_set_mc_k1, "Output_Get"), bel.find_input_pin(n_k1_eq1, "A"), "K1S.Eq1")
        _bp_set_pin(n_k1_eq1, "B", "1")
        n_k1_b1 = ed.add_branch_node()
        _bp_wire(t_gi_k1, bel.find_execute_pin(n_k1_b1), "K1S.Br1")
        _bp_wire(bel.find_result_pin(n_k1_eq1), bel.find_condition_pin(n_k1_b1), "K1S.C1")
        n_sp1_call = ed.add_call_function_node(f"{gi_cls_path}.SaveProgress1")
        n_sp3_call = ed.add_call_function_node(f"{gi_cls_path}.SaveProgress3")
        _bp_wire(bel.find_then_pin(n_k1_b1), bel.find_execute_pin(n_sp1_call), "K1S.P1")
        _bp_wire(as_gi_k1, bel.find_self_pin(n_sp1_call), "K1S.P1Self")
        _bp_wire(bel.find_else_pin(n_k1_b1), bel.find_execute_pin(n_sp3_call), "K1S.P3")
        _bp_wire(as_gi_k1, bel.find_self_pin(n_sp3_call), "K1S.P3Self")

        # K1 False (WRONG on Anomaly 102/104!): Electric Arc Jolt + SparkLight flash + HeartRatePulse=1.0 + Toast 2
        n_g_arc = ed.add_get_member_variable_node("ArcJoltSound")
        n_pl_arc = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
        n_s_aft = ed.add_set_member_variable_node("ArcFlashTimer")
        n_s_hrp = ed.add_set_member_variable_node("HeartRatePulse")
        n_s_t2 = ed.add_set_member_variable_node("ActiveToastId")
        n_s_tt2 = ed.add_set_member_variable_node("ToastTimer")
        _bp_wire(bel.find_else_pin(n_br_k1ok), bel.find_execute_pin(n_pl_arc), "K1OkF->Arc")
        _bp_wire(bel.find_result_pin(n_g_arc), bel.find_input_pin(n_pl_arc, "Sound"), "Arc->Play")
        _bp_set_pin(n_pl_arc, "VolumeMultiplier", "1.0")
        _bp_wire(bel.find_then_pin(n_pl_arc), bel.find_execute_pin(n_s_aft), "Arc->Flash")
        _bp_set_pin(n_s_aft, "ArcFlashTimer", "0.65")
        _bp_wire(bel.find_then_pin(n_s_aft), bel.find_execute_pin(n_s_hrp), "Flash->HR")
        _bp_set_pin(n_s_hrp, "HeartRatePulse", "1.0")
        _bp_wire(bel.find_then_pin(n_s_hrp), bel.find_execute_pin(n_s_t2), "HR->T2")
        _bp_set_pin(n_s_t2, "ActiveToastId", "2")
        _bp_wire(bel.find_then_pin(n_s_t2), bel.find_execute_pin(n_s_tt2), "T2->TT2")
        _bp_set_pin(n_s_tt2, "ToastTimer", "4.2")

        # --- EventGraph 6: [2] Mark Anomaly (102=1 & 104=3 correct; triggers Red-Lamp Taboo after 2nd meter!) ---
        n_key_2 = bel.create_entry_point(eg, "entry Key|Two", unreal.Vector2D(0, 1980))
        n_g_in2 = ed.add_get_member_variable_node("bInspectingMeter")
        n_br_in2 = ed.add_branch_node()
        _bp_wire(bel.find_output_pin(n_key_2, "Pressed"), bel.find_execute_pin(n_br_in2), "K2->BrInsp")
        _bp_wire(bel.find_result_pin(n_g_in2), bel.find_condition_pin(n_br_in2), "Insp->K2")

        n_g_cmi2 = ed.add_get_member_variable_node("CurrentMeterIndex")
        n_mod2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Percent_IntInt")
        n_eq_od = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        n_br_k2ok = ed.add_branch_node()
        _bp_wire(bel.find_result_pin(n_g_cmi2), bel.find_input_pin(n_mod2, "A"), "CMI2->Mod2")
        _bp_set_pin(n_mod2, "B", "2")
        _bp_wire(bel.find_result_pin(n_mod2), bel.find_input_pin(n_eq_od, "A"), "Mod2->Eq1")
        _bp_set_pin(n_eq_od, "B", "1")
        _bp_wire(bel.find_then_pin(n_br_in2), bel.find_execute_pin(n_br_k2ok), "BrIn2T->K2Ok")
        _bp_wire(bel.find_result_pin(n_eq_od), bel.find_condition_pin(n_br_k2ok), "Eq1->K2Ok")

        # K2 True (Correct Anomaly 102/104)
        n_g_mc_k2 = ed.add_get_member_variable_node("MetersChecked")
        n_add_k2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_IntInt")
        n_set_mc_k2 = ed.add_set_member_variable_node("MetersChecked")
        n_set_cmi_k2 = ed.add_set_member_variable_node("CurrentMeterIndex")
        n_g_pen = ed.add_get_member_variable_node("RedPenSound")
        n_pl_pen = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
        _bp_wire(bel.find_then_pin(n_br_k2ok), bel.find_execute_pin(n_set_mc_k2), "K2OkT->IncMC")
        _bp_wire(bel.find_result_pin(n_g_mc_k2), bel.find_input_pin(n_add_k2, "A"), "MC2->Add1")
        _bp_set_pin(n_add_k2, "B", "1")
        _bp_wire(bel.find_result_pin(n_add_k2), bel.find_input_pin(n_set_mc_k2, "MetersChecked"), "Add1->SetMC2")
        _bp_wire(bel.find_then_pin(n_set_mc_k2), bel.find_execute_pin(n_set_cmi_k2), "SetMC2->SetCMI2")
        _bp_wire(bel.find_output_pin(n_set_mc_k2, "Output_Get"), bel.find_input_pin(n_set_cmi_k2, "CurrentMeterIndex"), "MC2->CMI2")
        _bp_wire(bel.find_then_pin(n_set_cmi_k2), bel.find_execute_pin(n_pl_pen), "SetCMI2->Pen")
        _bp_wire(bel.find_result_pin(n_g_pen), bel.find_input_pin(n_pl_pen, "Sound"), "Pen->Play")
        _bp_set_pin(n_pl_pen, "VolumeMultiplier", "0.95")

        # Check if MetersChecked == 2 && !bRedLampDone -> Trigger Red-Lamp Taboo!
        n_eq2_rl = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        n_g_rld2 = ed.add_get_member_variable_node("bRedLampDone")
        n_not_rld2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
        n_and_rlk2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
        n_br_rlk2 = ed.add_branch_node()
        n_cls_in2a = ed.add_set_member_variable_node("bInspectingMeter")
        n_s_trig2 = ed.add_set_member_variable_node("bTriggerRedLamp")
        _bp_wire(bel.find_then_pin(n_pl_pen), bel.find_execute_pin(n_br_rlk2), "Pen->RL?")
        _bp_wire(bel.find_output_pin(n_set_mc_k2, "Output_Get"), bel.find_input_pin(n_eq2_rl, "A"), "MC2->Eq2")
        _bp_set_pin(n_eq2_rl, "B", "2")
        _bp_wire(bel.find_result_pin(n_g_rld2), bel.find_input_pin(n_not_rld2, "A"), "RLD2->Not")
        _bp_wire(bel.find_result_pin(n_eq2_rl), bel.find_input_pin(n_and_rlk2, "A"), "Eq2->And")
        _bp_wire(bel.find_result_pin(n_not_rld2), bel.find_input_pin(n_and_rlk2, "B"), "NotRLD2->And")
        _bp_wire(bel.find_result_pin(n_and_rlk2), bel.find_condition_pin(n_br_rlk2), "And->BrRL")
        _bp_wire(bel.find_then_pin(n_br_rlk2), bel.find_execute_pin(n_cls_in2a), "BrRLT->Close")
        _bp_set_pin(n_cls_in2a, "bInspectingMeter", "false")
        _bp_wire(bel.find_then_pin(n_cls_in2a), bel.find_execute_pin(n_s_trig2), "Close->TrigRL")
        _bp_set_pin(n_s_trig2, "bTriggerRedLamp", "true")
        # Unlock 102 Anomaly in SG_XingfuliSave
        t_gi_102, _f_gi_102, as_gi_102 = build_game_framework._wire_cast_gi(
            eg, ed, bel, gi_cls_path, bel.find_then_pin(n_s_trig2), "K2U102GI", _fw_ctx()
        )
        n_u102 = ed.add_call_function_node(f"{gi_cls_path}.UnlockAnomaly102")
        _bp_wire(t_gi_102, bel.find_execute_pin(n_u102), "K2->U102")
        _bp_wire(as_gi_102, bel.find_self_pin(n_u102), "GI->U102")

        # Else check if MetersChecked >= 4 -> All 4 done!
        n_ge4_k2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_IntInt")
        n_br_k2done = ed.add_branch_node()
        n_cls_in2b = ed.add_set_member_variable_node("bInspectingMeter")
        n_t6_k2 = ed.add_set_member_variable_node("ActiveToastId")
        n_tt6_k2 = ed.add_set_member_variable_node("ToastTimer")
        n_t1_k2 = ed.add_set_member_variable_node("ActiveToastId")
        n_tt1_k2 = ed.add_set_member_variable_node("ToastTimer")
        _bp_wire(bel.find_else_pin(n_br_rlk2), bel.find_execute_pin(n_br_k2done), "BrRLF->Done?")
        _bp_wire(bel.find_output_pin(n_set_mc_k2, "Output_Get"), bel.find_input_pin(n_ge4_k2, "A"), "MC2->GE4")
        _bp_set_pin(n_ge4_k2, "B", "4")
        _bp_wire(bel.find_result_pin(n_ge4_k2), bel.find_condition_pin(n_br_k2done), "GE4->Done2?")
        _bp_wire(bel.find_then_pin(n_br_k2done), bel.find_execute_pin(n_cls_in2b), "Done2T->Close")
        _bp_set_pin(n_cls_in2b, "bInspectingMeter", "false")
        _bp_wire(bel.find_then_pin(n_cls_in2b), bel.find_execute_pin(n_t6_k2), "Close->T6")
        _bp_set_pin(n_t6_k2, "ActiveToastId", "6")
        _bp_wire(bel.find_then_pin(n_t6_k2), bel.find_execute_pin(n_tt6_k2), "T6->TT6")
        _bp_set_pin(n_tt6_k2, "ToastTimer", "5.0")
        # Unlock 104 Anomaly in SG_XingfuliSave
        t_gi_104, _f_gi_104, as_gi_104 = build_game_framework._wire_cast_gi(
            eg, ed, bel, gi_cls_path, bel.find_then_pin(n_tt6_k2), "K2U104GI", _fw_ctx()
        )
        n_u104 = ed.add_call_function_node(f"{gi_cls_path}.UnlockAnomaly104")
        _bp_wire(t_gi_104, bel.find_execute_pin(n_u104), "K2->U104")
        _bp_wire(as_gi_104, bel.find_self_pin(n_u104), "GI->U104")
        _bp_wire(bel.find_else_pin(n_br_k2done), bel.find_execute_pin(n_t1_k2), "Done2F->T1")
        _bp_set_pin(n_t1_k2, "ActiveToastId", "1")
        _bp_wire(bel.find_then_pin(n_t1_k2), bel.find_execute_pin(n_tt1_k2), "T1->TT1")
        _bp_set_pin(n_tt1_k2, "ToastTimer", "3.2")

        # K2 False (Wrong on Normal 101/103): RuleViolationSound + Toast 3
        n_g_rv = ed.add_get_member_variable_node("RuleViolationSound")
        n_pl_rv = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
        n_s_t3 = ed.add_set_member_variable_node("ActiveToastId")
        n_s_tt3 = ed.add_set_member_variable_node("ToastTimer")
        _bp_wire(bel.find_else_pin(n_br_k2ok), bel.find_execute_pin(n_pl_rv), "K2OkF->RV")
        _bp_wire(bel.find_result_pin(n_g_rv), bel.find_input_pin(n_pl_rv, "Sound"), "RV->Play")
        _bp_set_pin(n_pl_rv, "VolumeMultiplier", "0.85")
        _bp_wire(bel.find_then_pin(n_pl_rv), bel.find_execute_pin(n_s_t3), "RV->T3")
        _bp_set_pin(n_s_t3, "ActiveToastId", "3")
        _bp_wire(bel.find_then_pin(n_s_t3), bel.find_execute_pin(n_s_tt3), "T3->TT3")
        _bp_set_pin(n_s_tt3, "ToastTimer", "3.6")

        # --- EventGraph 7: [R] Clean Patrol Retry / Replay Reset ---
        n_key_r = bel.create_entry_point(eg, "entry Key|R", unreal.Vector2D(0, 2560))
        r_resets = [
            ("bRuleFailed", "false"),
            ("bPatrolComplete", "false"),
            ("bInspectingMeter", "false"),
            ("bRedLampActive", "false"),
            ("bTriggerRedLamp", "false"),
            ("bRedLampDone", "false"),
            ("bBreakerPulled", "false"),
            ("bShowRules", "false"),
            ("MetersChecked", "0"),
            ("CurrentMeterIndex", "0"),
            ("FlashlightBattery", "100.0"),
            ("bFlashlightOn", "true"),
            ("HeartRatePulse", "0.0"),
            ("ArcFlashTimer", "0.0"),
            ("ActiveToastId", "0"),
            ("ToastTimer", "0.0"),
            ("ActiveSubtitle", ""),
            ("SubtitleTimer", "0.0"),
        ]
        prev_r = bel.find_output_pin(n_key_r, "Pressed")
        for rvar, rval in r_resets:
            ns = ed.add_set_member_variable_node(rvar)
            _bp_wire(prev_r, bel.find_execute_pin(ns), f"R->{rvar}")
            _bp_set_pin(ns, rvar, rval)
            prev_r = bel.find_then_pin(ns)
        prev_r = _wire_set_flashlight_vis(prev_r, "true", "RVis")
        n_r_gsp = ed.add_get_member_variable_node("PT_Flashlight")
        n_r_int = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
        _bp_wire(prev_r, bel.find_execute_pin(n_r_int), "RVis->SetInt")
        _bp_wire(bel.find_result_pin(n_r_gsp), bel.find_self_pin(n_r_int), "Spot->SetInt")
        _bp_set_pin(n_r_int, "NewIntensity", "340.0")
        n_r_vec = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeVector")
        _bp_set_pin(n_r_vec, "X", "175.0")
        _bp_set_pin(n_r_vec, "Y", "0.0")
        _bp_set_pin(n_r_vec, "Z", "160.0")
        n_r_tp = ed.add_call_function_node("/Script/Engine.Actor.K2_SetActorLocation")
        _bp_wire(bel.find_then_pin(n_r_int), bel.find_execute_pin(n_r_tp), "SetInt->TP")
        _bp_wire(bel.find_result_pin(n_r_vec), bel.find_input_pin(n_r_tp, "NewLocation"), "Vec->TP")
        _bp_set_pin(n_r_tp, "bSweep", "false")
        _bp_set_pin(n_r_tp, "bTeleport", "true")
        n_r_clk = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
        _bp_wire(bel.find_then_pin(n_r_tp), bel.find_execute_pin(n_r_clk), "TP->Clk")
        _bp_wire(bel.find_result_pin(n_get_click), bel.find_input_pin(n_r_clk, "Sound"), "Clk->RPlay")
        _bp_set_pin(n_r_clk, "VolumeMultiplier", "0.75")

        # --- EventGraph 7b: [M] Return to Main Menu on Death or 1F Complete ---
        n_key_m = bel.create_entry_point(eg, "entry Key|M", unreal.Vector2D(0, 2860))
        n_m_or = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanOR")
        n_m_br = ed.add_branch_node()
        _bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bRuleFailed")), bel.find_input_pin(n_m_or, "A"), "M.Fail")
        _bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bPatrolComplete")), bel.find_input_pin(n_m_or, "B"), "M.Comp")
        _bp_wire(bel.find_output_pin(n_key_m, "Pressed"), bel.find_execute_pin(n_m_br), "M->Br")
        _bp_wire(bel.find_result_pin(n_m_or), bel.find_condition_pin(n_m_br), "M->Cond")
        t_gi_m, _f_gi_m, as_gi_m = build_game_framework._wire_cast_gi(
            eg, ed, bel, gi_cls_path, bel.find_then_pin(n_m_br), "MRetGI", _fw_ctx()
        )
        n_m_ret = ed.add_call_function_node(f"{gi_cls_path}.ReturnToTapeDesk")
        _bp_wire(t_gi_m, bel.find_execute_pin(n_m_ret), "M->Menu")
        _bp_wire(as_gi_m, bel.find_self_pin(n_m_ret), "M.GISelf")

        # --- EventGraph 8: ReceiveTick (Timers + Smooth Head-Bob/Sway + Battery Drain/Flicker + Heartbeat) ---
        n_tick = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 3040))
        dt_pin = bel.find_output_pin(n_tick, "DeltaSeconds")

        # 8a) SubtitleTimer auto-fade
        n_get_t1 = ed.add_get_member_variable_node("SubtitleTimer")
        n_gt0 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Greater_DoubleDouble")
        n_br_t1 = ed.add_branch_node()
        n_sub_t = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        n_set_t2 = ed.add_set_member_variable_node("SubtitleTimer")
        n_le0 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.LessEqual_DoubleDouble")
        n_br_t2 = ed.add_branch_node()
        n_clr_sub = ed.add_set_member_variable_node("ActiveSubtitle")
        _bp_wire(bel.find_then_pin(n_tick), bel.find_execute_pin(n_br_t1), "Tick->BrT1")
        _bp_wire(bel.find_result_pin(n_get_t1), bel.find_input_pin(n_gt0, "A"), "Tmr->GT0")
        _bp_set_pin(n_gt0, "B", "0.0")
        _bp_wire(bel.find_result_pin(n_gt0), bel.find_condition_pin(n_br_t1), "GT0->BrT1")
        _bp_wire(bel.find_then_pin(n_br_t1), bel.find_execute_pin(n_set_t2), "BrT1->SetT2")
        _bp_wire(bel.find_result_pin(n_get_t1), bel.find_input_pin(n_sub_t, "A"), "Tmr->Sub")
        _bp_wire(dt_pin, bel.find_input_pin(n_sub_t, "B"), "Dt->Sub")
        _bp_wire(bel.find_result_pin(n_sub_t), bel.find_input_pin(n_set_t2, "SubtitleTimer"), "Sub->SetT2")
        _bp_wire(bel.find_then_pin(n_set_t2), bel.find_execute_pin(n_br_t2), "SetT2->BrT2")
        _bp_wire(bel.find_output_pin(n_set_t2, "Output_Get"), bel.find_input_pin(n_le0, "A"), "Tmr2->LE0")
        _bp_set_pin(n_le0, "B", "0.0")
        _bp_wire(bel.find_result_pin(n_le0), bel.find_condition_pin(n_br_t2), "LE0->BrT2")
        _bp_wire(bel.find_then_pin(n_br_t2), bel.find_execute_pin(n_clr_sub), "BrT2->ClrSub")
        _bp_set_pin(n_clr_sub, "ActiveSubtitle", "")
        after_sub = [bel.find_else_pin(n_br_t1), bel.find_else_pin(n_br_t2), bel.find_then_pin(n_clr_sub)]

        # 8b) ToastTimer auto-clear ActiveToastId
        n_g_tt = ed.add_get_member_variable_node("ToastTimer")
        n_tt_gt = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Greater_DoubleDouble")
        n_br_tt1 = ed.add_branch_node()
        n_sub_tt = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        n_s_tt = ed.add_set_member_variable_node("ToastTimer")
        n_tt_le = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.LessEqual_DoubleDouble")
        n_br_tt2 = ed.add_branch_node()
        n_clr_tid = ed.add_set_member_variable_node("ActiveToastId")
        _bp_wire_all(after_sub, bel.find_execute_pin(n_br_tt1), "Sub->ToastBr")
        _bp_wire(bel.find_result_pin(n_g_tt), bel.find_input_pin(n_tt_gt, "A"), "TT->GT0")
        _bp_set_pin(n_tt_gt, "B", "0.0")
        _bp_wire(bel.find_result_pin(n_tt_gt), bel.find_condition_pin(n_br_tt1), "TTGT->Br")
        _bp_wire(bel.find_then_pin(n_br_tt1), bel.find_execute_pin(n_s_tt), "TTBr->Set")
        _bp_wire(bel.find_result_pin(n_g_tt), bel.find_input_pin(n_sub_tt, "A"), "TT->Sub")
        _bp_wire(dt_pin, bel.find_input_pin(n_sub_tt, "B"), "Dt->TTSub")
        _bp_wire(bel.find_result_pin(n_sub_tt), bel.find_input_pin(n_s_tt, "ToastTimer"), "Sub->TT")
        _bp_wire(bel.find_then_pin(n_s_tt), bel.find_execute_pin(n_br_tt2), "SetTT->Br2")
        _bp_wire(bel.find_output_pin(n_s_tt, "Output_Get"), bel.find_input_pin(n_tt_le, "A"), "TT2->LE0")
        _bp_set_pin(n_tt_le, "B", "0.0")
        _bp_wire(bel.find_result_pin(n_tt_le), bel.find_condition_pin(n_br_tt2), "TTLE->Br2")
        _bp_wire(bel.find_then_pin(n_br_tt2), bel.find_execute_pin(n_clr_tid), "Br2T->ClrTid")
        _bp_set_pin(n_clr_tid, "ActiveToastId", "0")
        after_toast = [bel.find_else_pin(n_br_tt1), bel.find_else_pin(n_br_tt2), bel.find_then_pin(n_clr_tid)]

        # 8c) Decay ArcFlashTimer & HeartRatePulse smoothly
        n_g_af = ed.add_get_member_variable_node("ArcFlashTimer")
        n_sub_af = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        n_clp_af = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FClamp")
        n_s_af = ed.add_set_member_variable_node("ArcFlashTimer")
        _bp_wire_all(after_toast, bel.find_execute_pin(n_s_af), "Toast->ArcDecay")
        _bp_wire(bel.find_result_pin(n_g_af), bel.find_input_pin(n_sub_af, "A"), "AF->Sub")
        _bp_wire(dt_pin, bel.find_input_pin(n_sub_af, "B"), "Dt->AFSub")
        _bp_wire(bel.find_result_pin(n_sub_af), bel.find_input_pin(n_clp_af, "Value"), "AFSub->Clamp")
        _bp_set_pin(n_clp_af, "Min", "0.0")
        _bp_set_pin(n_clp_af, "Max", "5.0")
        _bp_wire(bel.find_result_pin(n_clp_af), bel.find_input_pin(n_s_af, "ArcFlashTimer"), "AFClp->Set")

        n_g_hr = ed.add_get_member_variable_node("HeartRatePulse")
        n_hr_dt = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_sub_hr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        n_clp_hr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FClamp")
        n_s_hr = ed.add_set_member_variable_node("HeartRatePulse")
        _bp_wire(bel.find_then_pin(n_s_af), bel.find_execute_pin(n_s_hr), "ArcDecay->HRDecay")
        _bp_wire(dt_pin, bel.find_input_pin(n_hr_dt, "A"), "Dt->HRDt")
        _bp_set_pin(n_hr_dt, "B", "0.24")
        _bp_wire(bel.find_result_pin(n_g_hr), bel.find_input_pin(n_sub_hr, "A"), "HR->Sub")
        _bp_wire(bel.find_result_pin(n_hr_dt), bel.find_input_pin(n_sub_hr, "B"), "HRDt->Sub")
        _bp_wire(bel.find_result_pin(n_sub_hr), bel.find_input_pin(n_clp_hr, "Value"), "HRSub->Clamp")
        _bp_set_pin(n_clp_hr, "Min", "0.0")
        _bp_set_pin(n_clp_hr, "Max", "1.0")
        _bp_wire(bel.find_result_pin(n_clp_hr), bel.find_input_pin(n_s_hr, "HeartRatePulse"), "HRClp->Set")

        # 8d) Smooth First-Person Breathing + Walking Head-Bob & Flashlight Sway
        n_gt_sec = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.GetGameTimeInSeconds")
        t_pin = bel.find_result_pin(n_gt_sec)
        n_gvel = ed.add_call_function_node("/Script/Engine.Actor.GetVelocity")
        n_vsz = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.VSize")
        n_mv_div = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Divide_DoubleDouble")
        n_mv_clp = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FClamp")
        _bp_wire(bel.find_result_pin(n_gvel), bel.find_input_pin(n_vsz, "A"), "Vel->VSize")
        _bp_wire(bel.find_result_pin(n_vsz), bel.find_input_pin(n_mv_div, "A"), "Spd->Div")
        _bp_set_pin(n_mv_div, "B", "172.0")
        _bp_wire(bel.find_result_pin(n_mv_div), bel.find_input_pin(n_mv_clp, "Value"), "Div->MvClp")
        _bp_set_pin(n_mv_clp, "Min", "0.0")
        _bp_set_pin(n_mv_clp, "Max", "1.45")
        mv_pin = bel.find_result_pin(n_mv_clp)

        # Idle breath: Sin(t * 2.1) * 0.72
        n_t_br = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_sin_br = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
        n_br_z = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        _bp_wire(t_pin, bel.find_input_pin(n_t_br, "A"), "T->Br")
        _bp_set_pin(n_t_br, "B", "2.1")
        _bp_wire(bel.find_result_pin(n_t_br), bel.find_input_pin(n_sin_br, "A"), "TBr->Sin")
        _bp_wire(bel.find_result_pin(n_sin_br), bel.find_input_pin(n_br_z, "A"), "SinBr->Amp")
        _bp_set_pin(n_br_z, "B", "0.72")

        # Walk bob: mv * Sin(t * 9.0) * 2.2
        n_t_wk = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_sin_wk = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
        n_wk_m1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_wk_z = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        _bp_wire(t_pin, bel.find_input_pin(n_t_wk, "A"), "T->Wk")
        _bp_set_pin(n_t_wk, "B", "9.0")
        _bp_wire(bel.find_result_pin(n_t_wk), bel.find_input_pin(n_sin_wk, "A"), "TWk->Sin")
        _bp_wire(bel.find_result_pin(n_sin_wk), bel.find_input_pin(n_wk_m1, "A"), "SinWk->Mv")
        _bp_wire(mv_pin, bel.find_input_pin(n_wk_m1, "B"), "Mv->WkM1")
        _bp_wire(bel.find_result_pin(n_wk_m1), bel.find_input_pin(n_wk_z, "A"), "WkM1->Amp")
        _bp_set_pin(n_wk_z, "B", "2.2")

        n_cam_z = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_DoubleDouble")
        _bp_wire(bel.find_result_pin(n_br_z), bel.find_input_pin(n_cam_z, "A"), "BrZ->CamZ")
        _bp_wire(bel.find_result_pin(n_wk_z), bel.find_input_pin(n_cam_z, "B"), "WkZ->CamZ")
        n_cam_vec = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeVector")
        _bp_set_pin(n_cam_vec, "X", "0.0")
        _bp_set_pin(n_cam_vec, "Y", "0.0")
        _bp_wire(bel.find_result_pin(n_cam_z), bel.find_input_pin(n_cam_vec, "Z"), "CamZ->Vec")
        n_g_cam = ed.add_get_member_variable_node("PT_Camera")
        n_set_cam = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_SetRelativeLocation")
        _bp_wire(bel.find_then_pin(n_s_hr), bel.find_execute_pin(n_set_cam), "HRDecay->CamBob")
        _bp_wire(bel.find_result_pin(n_g_cam), bel.find_self_pin(n_set_cam), "Cam->SetLoc")
        _bp_wire(bel.find_result_pin(n_cam_vec), bel.find_input_pin(n_set_cam, "NewLocation"), "CamVec->SetLoc")
        _bp_set_pin(n_set_cam, "bSweep", "false")
        _bp_set_pin(n_set_cam, "bTeleport", "true")
        after_bob = bel.find_then_pin(n_set_cam)

        # Hands / Flashlight sway (only if PT_FPHandsMesh exists)
        if char_meshes.get("SM_FP_Hands_Flashlight") is not None:
            n_t_sw = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
            n_cos_sw = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Cos")
            n_sw_m1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
            n_sw_y_d = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
            n_sw_y = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_DoubleDouble")
            _bp_wire(t_pin, bel.find_input_pin(n_t_sw, "A"), "T->Sw")
            _bp_set_pin(n_t_sw, "B", "4.5")
            _bp_wire(bel.find_result_pin(n_t_sw), bel.find_input_pin(n_cos_sw, "A"), "TSw->Cos")
            _bp_wire(bel.find_result_pin(n_cos_sw), bel.find_input_pin(n_sw_m1, "A"), "CosSw->Mv")
            _bp_wire(mv_pin, bel.find_input_pin(n_sw_m1, "B"), "Mv->SwM1")
            _bp_wire(bel.find_result_pin(n_sw_m1), bel.find_input_pin(n_sw_y_d, "A"), "SwM1->AmpY")
            _bp_set_pin(n_sw_y_d, "B", "1.1")
            _bp_wire(bel.find_result_pin(n_sw_y_d), bel.find_input_pin(n_sw_y, "A"), "SwYd->AddY")
            _bp_set_pin(n_sw_y, "B", f"{fp_offset[1]:.3f}")

            n_sw_z_d = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
            n_sw_z = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_DoubleDouble")
            _bp_wire(bel.find_result_pin(n_cam_z), bel.find_input_pin(n_sw_z_d, "A"), "CamZ->SwZ")
            _bp_set_pin(n_sw_z_d, "B", "0.45")
            _bp_wire(bel.find_result_pin(n_sw_z_d), bel.find_input_pin(n_sw_z, "A"), "SwZd->AddZ")
            _bp_set_pin(n_sw_z, "B", f"{fp_offset[2]:.3f}")

            n_fp_vec = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeVector")
            _bp_set_pin(n_fp_vec, "X", f"{fp_offset[0]:.3f}")
            _bp_wire(bel.find_result_pin(n_sw_y), bel.find_input_pin(n_fp_vec, "Y"), "SwY->Vec")
            _bp_wire(bel.find_result_pin(n_sw_z), bel.find_input_pin(n_fp_vec, "Z"), "SwZ->Vec")
            n_g_fpm = ed.add_get_member_variable_node("PT_FPHandsMesh")
            n_set_fpm = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_SetRelativeLocation")
            _bp_wire(after_bob, bel.find_execute_pin(n_set_fpm), "CamBob->FPSway")
            _bp_wire(bel.find_result_pin(n_g_fpm), bel.find_self_pin(n_set_fpm), "FPM->SetLoc")
            _bp_wire(bel.find_result_pin(n_fp_vec), bel.find_input_pin(n_set_fpm, "NewLocation"), "FPVec->SetLoc")
            _bp_set_pin(n_set_fpm, "bSweep", "false")
            _bp_set_pin(n_set_fpm, "bTeleport", "true")
            after_bob = bel.find_then_pin(n_set_fpm)

        # 8e) Flashlight Battery Drain (100 -> 0) + Low-Battery Flicker (<15%)
        n_g_fl2 = ed.add_get_member_variable_node("bFlashlightOn")
        n_br_fl2 = ed.add_branch_node()
        _bp_wire(after_bob, bel.find_execute_pin(n_br_fl2), "Bob->BatBr")
        _bp_wire(bel.find_result_pin(n_g_fl2), bel.find_condition_pin(n_br_fl2), "FLOn->BatBr")

        n_g_bat2 = ed.add_get_member_variable_node("FlashlightBattery")
        n_bat_d = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_bat_sub = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        n_bat_clp = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FClamp")
        n_s_bat2 = ed.add_set_member_variable_node("FlashlightBattery")
        _bp_wire(bel.find_then_pin(n_br_fl2), bel.find_execute_pin(n_s_bat2), "FLOnT->Drain")
        _bp_wire(dt_pin, bel.find_input_pin(n_bat_d, "A"), "Dt->BatD")
        _bp_set_pin(n_bat_d, "B", "0.52")
        _bp_wire(bel.find_result_pin(n_g_bat2), bel.find_input_pin(n_bat_sub, "A"), "Bat->Sub")
        _bp_wire(bel.find_result_pin(n_bat_d), bel.find_input_pin(n_bat_sub, "B"), "BatD->Sub")
        _bp_wire(bel.find_result_pin(n_bat_sub), bel.find_input_pin(n_bat_clp, "Value"), "BatSub->Clp")
        _bp_set_pin(n_bat_clp, "Min", "0.0")
        _bp_set_pin(n_bat_clp, "Max", "100.0")
        _bp_wire(bel.find_result_pin(n_bat_clp), bel.find_input_pin(n_s_bat2, "FlashlightBattery"), "BatClp->Set")
        bat_cur = bel.find_output_pin(n_s_bat2, "Output_Get")

        # Battery empty? -> force flashlight OFF
        n_bat_le0 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.LessEqual_DoubleDouble")
        n_br_empty = ed.add_branch_node()
        n_s_floff = ed.add_set_member_variable_node("bFlashlightOn")
        _bp_wire(bel.find_then_pin(n_s_bat2), bel.find_execute_pin(n_br_empty), "Drain->Empty?")
        _bp_wire(bat_cur, bel.find_input_pin(n_bat_le0, "A"), "Bat->LE0")
        _bp_set_pin(n_bat_le0, "B", "0.0")
        _bp_wire(bel.find_result_pin(n_bat_le0), bel.find_condition_pin(n_br_empty), "LE0->Empty")
        _bp_wire(bel.find_then_pin(n_br_empty), bel.find_execute_pin(n_s_floff), "EmptyT->Off")
        _bp_set_pin(n_s_floff, "bFlashlightOn", "false")
        empty_off_done = _wire_set_flashlight_vis(bel.find_then_pin(n_s_floff), "false", "EmptyOff")

        # Low battery (<15%) flicker vs steady 340 cd
        n_bat_lt15 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Less_DoubleDouble")
        n_br_low = ed.add_branch_node()
        _bp_wire(bel.find_else_pin(n_br_empty), bel.find_execute_pin(n_br_low), "EmptyF->Low?")
        _bp_wire(bat_cur, bel.find_input_pin(n_bat_lt15, "A"), "Bat->LT15")
        _bp_set_pin(n_bat_lt15, "B", "15.0")
        _bp_wire(bel.find_result_pin(n_bat_lt15), bel.find_condition_pin(n_br_low), "LT15->Low")

        n_t_fk1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_s_fk1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
        n_t_fk2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_c_fk2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Cos")
        n_fk_mul = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_fk_amp = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_fk_val = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_DoubleDouble")
        n_g_sp_l = ed.add_get_member_variable_node("PT_Flashlight")
        n_set_sp_low = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
        n_set_sp_ok = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
        _bp_wire(t_pin, bel.find_input_pin(n_t_fk1, "A"), "T->Fk1")
        _bp_set_pin(n_t_fk1, "B", "27.0")
        _bp_wire(bel.find_result_pin(n_t_fk1), bel.find_input_pin(n_s_fk1, "A"), "Fk1->Sin")
        _bp_wire(t_pin, bel.find_input_pin(n_t_fk2, "A"), "T->Fk2")
        _bp_set_pin(n_t_fk2, "B", "11.3")
        _bp_wire(bel.find_result_pin(n_t_fk2), bel.find_input_pin(n_c_fk2, "A"), "Fk2->Cos")
        _bp_wire(bel.find_result_pin(n_s_fk1), bel.find_input_pin(n_fk_mul, "A"), "SinFk->Mul")
        _bp_wire(bel.find_result_pin(n_c_fk2), bel.find_input_pin(n_fk_mul, "B"), "CosFk->Mul")
        _bp_wire(bel.find_result_pin(n_fk_mul), bel.find_input_pin(n_fk_amp, "A"), "FkMul->Amp")
        _bp_set_pin(n_fk_amp, "B", "160.0")
        _bp_wire(bel.find_result_pin(n_fk_amp), bel.find_input_pin(n_fk_val, "A"), "FkAmp->Add")
        _bp_set_pin(n_fk_val, "B", "175.0")
        _bp_wire(bel.find_then_pin(n_br_low), bel.find_execute_pin(n_set_sp_low), "LowT->FkInt")
        _bp_wire(bel.find_result_pin(n_g_sp_l), bel.find_self_pin(n_set_sp_low), "Sp->FkInt")
        _bp_wire(bel.find_result_pin(n_fk_val), bel.find_input_pin(n_set_sp_low, "NewIntensity"), "FkVal->Int")
        _bp_wire(bel.find_else_pin(n_br_low), bel.find_execute_pin(n_set_sp_ok), "LowF->OkInt")
        _bp_wire(bel.find_result_pin(n_g_sp_l), bel.find_self_pin(n_set_sp_ok), "Sp->OkInt")
        _bp_set_pin(n_set_sp_ok, "NewIntensity", "340.0")
        after_bat = [
            bel.find_else_pin(n_br_fl2),
            empty_off_done,
            bel.find_then_pin(n_set_sp_low),
            bel.find_then_pin(n_set_sp_ok),
        ]

        # 8f) Dynamic Heartbeat Audio modulation (Lin Suqiu proximity + Red-Lamp + Arc Shock)
        n_gloc = ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")
        n_ghost_v = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeVector")
        _bp_set_pin(n_ghost_v, "X", "1442.0")
        _bp_set_pin(n_ghost_v, "Y", "16.0")
        _bp_set_pin(n_ghost_v, "Z", "160.0")
        n_vdiff = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_VectorVector")
        n_gdist = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.VSize")
        n_d_neg = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_d_inv = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_DoubleDouble")
        n_d_nrm = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Divide_DoubleDouble")
        n_d_clp = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FClamp")
        n_g_hr2 = ed.add_get_member_variable_node("HeartRatePulse")
        n_ten = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FMax")
        n_hb_vol = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_hb_pm = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_hb_pit = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_DoubleDouble")
        n_g_hba = ed.add_get_member_variable_node("PT_HeartbeatAudio")
        n_set_hbv = ed.add_call_function_node("/Script/Engine.AudioComponent.SetVolumeMultiplier")
        n_set_hbp = ed.add_call_function_node("/Script/Engine.AudioComponent.SetPitchMultiplier")

        _bp_wire(bel.find_result_pin(n_gloc), bel.find_input_pin(n_vdiff, "A"), "Loc->Diff")
        _bp_wire(bel.find_result_pin(n_ghost_v), bel.find_input_pin(n_vdiff, "B"), "Ghost->Diff")
        _bp_wire(bel.find_result_pin(n_vdiff), bel.find_input_pin(n_gdist, "A"), "Diff->Dist")
        _bp_wire(bel.find_result_pin(n_gdist), bel.find_input_pin(n_d_neg, "A"), "Dist->Neg")
        _bp_set_pin(n_d_neg, "B", "-1.0")
        _bp_wire(bel.find_result_pin(n_d_neg), bel.find_input_pin(n_d_inv, "A"), "Neg->Add740")
        _bp_set_pin(n_d_inv, "B", "740.0")
        _bp_wire(bel.find_result_pin(n_d_inv), bel.find_input_pin(n_d_nrm, "A"), "Inv->Nrm")
        _bp_set_pin(n_d_nrm, "B", "540.0")
        _bp_wire(bel.find_result_pin(n_d_nrm), bel.find_input_pin(n_d_clp, "Value"), "Nrm->Clp")
        _bp_set_pin(n_d_clp, "Min", "0.0")
        _bp_set_pin(n_d_clp, "Max", "0.88")
        _bp_wire(bel.find_result_pin(n_g_hr2), bel.find_input_pin(n_ten, "A"), "HR->Max")
        _bp_wire(bel.find_result_pin(n_d_clp), bel.find_input_pin(n_ten, "B"), "Prox->Max")
        _bp_wire(bel.find_result_pin(n_ten), bel.find_input_pin(n_hb_vol, "A"), "Ten->Vol")
        _bp_set_pin(n_hb_vol, "B", "0.78")
        _bp_wire(bel.find_result_pin(n_ten), bel.find_input_pin(n_hb_pm, "A"), "Ten->PM")
        _bp_set_pin(n_hb_pm, "B", "0.34")
        _bp_wire(bel.find_result_pin(n_hb_pm), bel.find_input_pin(n_hb_pit, "A"), "PM->Pit")
        _bp_set_pin(n_hb_pit, "B", "0.92")

        _bp_wire_all(after_bat, bel.find_execute_pin(n_set_hbv), "Bat->HBVol")
        _bp_wire(bel.find_result_pin(n_g_hba), bel.find_self_pin(n_set_hbv), "HBA->Vol")
        _bp_wire(bel.find_result_pin(n_hb_vol), bel.find_input_pin(n_set_hbv, "NewVolumeMultiplier"), "Vol->HBA")
        _bp_wire(bel.find_then_pin(n_set_hbv), bel.find_execute_pin(n_set_hbp), "HBVol->HBPit")
        _bp_wire(bel.find_result_pin(n_g_hba), bel.find_self_pin(n_set_hbp), "HBA->Pit")
        _bp_wire(bel.find_result_pin(n_hb_pit), bel.find_input_pin(n_set_hbp, "NewPitchMultiplier"), "Pit->HBA")

        # 8g) Smoothed FPS estimator (for ShowFPS HUD readout: SafeDivide(1.0, max(dt, 0.001)))
        n_dt_max = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FMax")
        n_fps_inv = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SafeDivide")
        n_fps_lrp = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Lerp")
        n_s_sfps = ed.add_set_member_variable_node("SmoothedFPS")
        _bp_wire(dt_pin, bel.find_input_pin(n_dt_max, "A"), "FPS.Dt")
        _bp_set_pin(n_dt_max, "B", "0.001")
        _bp_set_pin(n_fps_inv, "A", "1.0")
        _bp_wire(bel.find_result_pin(n_dt_max), bel.find_input_pin(n_fps_inv, "B"), "FPS.Div")
        _bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("SmoothedFPS")), bel.find_input_pin(n_fps_lrp, "A"), "FPS.Prev")
        _bp_wire(bel.find_result_pin(n_fps_inv), bel.find_input_pin(n_fps_lrp, "B"), "FPS.Cur")
        _bp_set_pin(n_fps_lrp, "Alpha", "0.12")
        _bp_wire(bel.find_then_pin(n_set_hbp), bel.find_execute_pin(n_s_sfps), "HB->FPS")
        _bp_wire(bel.find_result_pin(n_fps_lrp), bel.find_input_pin(n_s_sfps, "SmoothedFPS"), "FPS.Val")

        # 8h) Live Sensitivity & InvertY Mouse Look (driven from SG_XingfuliSave; frozen when paused/ended!)
        n_lk_o1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanOR")
        n_lk_o2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanOR")
        n_lk_not = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
        n_lk_br = ed.add_branch_node()
        _bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsPaused")), bel.find_input_pin(n_lk_o1, "A"), "Lk.P")
        _bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bRuleFailed")), bel.find_input_pin(n_lk_o1, "B"), "Lk.F")
        _bp_wire(bel.find_result_pin(n_lk_o1), bel.find_input_pin(n_lk_o2, "A"), "Lk.O1")
        _bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bPatrolComplete")), bel.find_input_pin(n_lk_o2, "B"), "Lk.C")
        _bp_wire(bel.find_result_pin(n_lk_o2), bel.find_input_pin(n_lk_not, "A"), "Lk.Not")
        _bp_wire(bel.find_then_pin(n_s_sfps), bel.find_execute_pin(n_lk_br), "FPS->LookBr")
        _bp_wire(bel.find_result_pin(n_lk_not), bel.find_condition_pin(n_lk_br), "LookCond")

        n_gpc_l = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerController")
        _bp_set_pin(n_gpc_l, "PlayerIndex", "0")
        n_md = ed.add_call_function_node("/Script/Engine.PlayerController.GetInputMouseDelta")
        _bp_wire(bel.find_result_pin(n_gpc_l), bel.find_self_pin(n_md), "PC->MD")
        sens_p = bel.find_result_pin(ed.add_get_member_variable_node("MouseSensitivity"))
        n_yaw1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_yaw2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_add_y = ed.add_call_function_node("/Script/Engine.Pawn.AddControllerYawInput")
        _bp_wire(bel.find_output_pin(n_md, "DeltaX"), bel.find_input_pin(n_yaw1, "A"), "MDX->Y1")
        _bp_set_pin(n_yaw1, "B", "0.65")
        _bp_wire(bel.find_result_pin(n_yaw1), bel.find_input_pin(n_yaw2, "A"), "Y1->Y2")
        _bp_wire(sens_p, bel.find_input_pin(n_yaw2, "B"), "Sens->Y2")
        _bp_wire(bel.find_then_pin(n_lk_br), bel.find_execute_pin(n_add_y), "LookT->Yaw")
        _bp_wire(bel.find_result_pin(n_yaw2), bel.find_input_pin(n_add_y, "Val"), "YawVal")

        n_pit_base = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_pit_s = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        _bp_wire(bel.find_output_pin(n_md, "DeltaY"), bel.find_input_pin(n_pit_base, "A"), "MDY->P1")
        _bp_set_pin(n_pit_base, "B", "0.65")
        _bp_wire(bel.find_result_pin(n_pit_base), bel.find_input_pin(n_pit_s, "A"), "P1->P2")
        _bp_wire(sens_p, bel.find_input_pin(n_pit_s, "B"), "Sens->P2")
        n_pit_neg = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        _bp_wire(bel.find_result_pin(n_pit_s), bel.find_input_pin(n_pit_neg, "A"), "P2->Neg")
        _bp_set_pin(n_pit_neg, "B", "-1.0")
        n_br_inv = ed.add_branch_node()
        n_add_pi = ed.add_call_function_node("/Script/Engine.Pawn.AddControllerPitchInput")
        n_add_pn = ed.add_call_function_node("/Script/Engine.Pawn.AddControllerPitchInput")
        _bp_wire(bel.find_then_pin(n_add_y), bel.find_execute_pin(n_br_inv), "Yaw->InvBr")
        _bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bInvertY")), bel.find_condition_pin(n_br_inv), "InvC")
        _bp_wire(bel.find_then_pin(n_br_inv), bel.find_execute_pin(n_add_pi), "InvT->Pit+")
        _bp_wire(bel.find_result_pin(n_pit_s), bel.find_input_pin(n_add_pi, "Val"), "Pit+")
        _bp_wire(bel.find_else_pin(n_br_inv), bel.find_execute_pin(n_add_pn), "InvF->Pit-")
        _bp_wire(bel.find_result_pin(n_pit_neg), bel.find_input_pin(n_add_pn, "Val"), "Pit-")

        _bp_assert_clean_compile(pawn_bp, "BP_PTPlayerPawn")
        asset_save_loaded(pawn_bp, only_if_is_dirty=False)
        bps["pawn"] = pawn_bp

    pawn_cls_path = pawn_bp.generated_class().get_path_name() if pawn_bp else ""

    # ------------------------------------------------------------------
    # 2. BP_MeterBox_1F (1F 4-Meter Alcove Overlap + Real Electric Arc SparkLight)
    # ------------------------------------------------------------------
    mbox_fac = unreal.BlueprintFactory()
    safe_set_prop(mbox_fac, "parent_class", unreal.Actor)
    mbox_bp = asset_tools.create_asset("BP_MeterBox_1F", BP_DEST_DIR, unreal.Blueprint, mbox_fac)
    if mbox_bp is not None and pawn_bp is not None:
        sub_sys = get_subsystem("SubobjectDataSubsystem")
        m_sphere = None
        if sub_sys is not None:
            handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(mbox_bp))
            if handles:
                root_h = handles[0]
                _, m_sphere = add_blueprint_component(
                    sub_sys, mbox_bp, root_h, unreal.SphereComponent, "MeterTriggerSphere"
                )
                if m_sphere is not None:
                    safe_set_prop(m_sphere, "sphere_radius", 160.0)
                    safe_set_prop(m_sphere, "generate_overlap_events", True)
                    safe_set_prop(m_sphere, "hidden_in_game", True)
                    if hasattr(m_sphere, "set_collision_profile_name"):
                        m_sphere.set_collision_profile_name("OverlapAllDynamic")

                _, spk_light = add_blueprint_component(
                    sub_sys, mbox_bp, root_h, unreal.PointLightComponent, "SparkLight"
                )
                if spk_light is not None:
                    safe_set_prop(spk_light, "relative_location", unreal.Vector(-4.0, -8.0, 12.0))
                    if hasattr(unreal, "ComponentMobility"):
                        safe_set_prop(spk_light, "mobility", unreal.ComponentMobility.MOVABLE)
                    if hasattr(unreal, "LightUnits"):
                        safe_set_prop(spk_light, "intensity_units", unreal.LightUnits.CANDELAS)
                    safe_set_prop(spk_light, "intensity", 0.0)
                    safe_set_prop(spk_light, "use_temperature", False)
                    safe_set_prop(spk_light, "light_color", make_rgb_color(134, 214, 255))
                    safe_set_prop(spk_light, "attenuation_radius", 460.0)
                    safe_set_prop(spk_light, "source_radius", 4.0)
                    safe_set_prop(spk_light, "cast_shadows", False)
                    safe_set_prop(spk_light, "volumetric_scattering_intensity", 3.2)

        meg = bel.find_event_graph(mbox_bp)
        med = bge.get_graph_editor(meg)
        bel.compile_blueprint(mbox_bp)

        if m_sphere is not None:
            # BeginOverlap -> NearInteractKind=1, ActivePromptId=1
            n_mbov = med.add_component_bound_event_node(m_sphere, "OnComponentBeginOverlap")
            n_mcp1 = bel.create_node_from_reference(meg, f"cast {pawn_cls_path}", unreal.Vector2D(280, 0))
            _bp_wire(bel.find_then_pin(n_mbov), bel.find_execute_pin(n_mcp1), "MBov->Cast")
            _bp_wire(bel.find_output_pin(n_mbov, "OtherActor"), bel.find_input_pin(n_mcp1, "Object"), "Other->Cast")
            as_mp1 = _bp_cast_obj_pin(n_mcp1)
            n_ms_k = med.add_set_member_variable_node("NearInteractKind", pawn_cls_path)
            n_ms_p = med.add_set_member_variable_node("ActivePromptId", pawn_cls_path)
            n_ms_t = med.add_set_member_variable_node("InteractPrompt", pawn_cls_path)
            _bp_wire(bel.find_then_pin(n_mcp1), bel.find_execute_pin(n_ms_k), "Cast->Kind1")
            _bp_wire(as_mp1, bel.find_self_pin(n_ms_k), "P->Kind1")
            _bp_set_pin(n_ms_k, "NearInteractKind", "1")
            _bp_wire(bel.find_then_pin(n_ms_k), bel.find_execute_pin(n_ms_p), "Kind1->Pr1")
            _bp_wire(as_mp1, bel.find_self_pin(n_ms_p), "P->Pr1")
            _bp_set_pin(n_ms_p, "ActivePromptId", "1")
            _bp_wire(bel.find_then_pin(n_ms_p), bel.find_execute_pin(n_ms_t), "Pr1->Txt")
            _bp_wire(as_mp1, bel.find_self_pin(n_ms_t), "P->Txt")
            _bp_set_pin(n_ms_t, "InteractPrompt", "[E] INSPECT 1F 4-METER BOX")

            # EndOverlap -> clear Kind, PromptId, bInspectingMeter
            n_meov = med.add_component_bound_event_node(m_sphere, "OnComponentEndOverlap")
            n_mcp2 = bel.create_node_from_reference(meg, f"cast {pawn_cls_path}", unreal.Vector2D(280, 320))
            _bp_wire(bel.find_then_pin(n_meov), bel.find_execute_pin(n_mcp2), "MEov->Cast")
            _bp_wire(bel.find_output_pin(n_meov, "OtherActor"), bel.find_input_pin(n_mcp2, "Object"), "Other2->Cast")
            as_mp2 = _bp_cast_obj_pin(n_mcp2)
            n_mc_k = med.add_set_member_variable_node("NearInteractKind", pawn_cls_path)
            n_mc_p = med.add_set_member_variable_node("ActivePromptId", pawn_cls_path)
            n_mc_t = med.add_set_member_variable_node("InteractPrompt", pawn_cls_path)
            n_mc_i = med.add_set_member_variable_node("bInspectingMeter", pawn_cls_path)
            _bp_wire(bel.find_then_pin(n_mcp2), bel.find_execute_pin(n_mc_k), "Cast2->ClrK")
            _bp_wire(as_mp2, bel.find_self_pin(n_mc_k), "P2->ClrK")
            _bp_set_pin(n_mc_k, "NearInteractKind", "0")
            _bp_wire(bel.find_then_pin(n_mc_k), bel.find_execute_pin(n_mc_p), "ClrK->ClrP")
            _bp_wire(as_mp2, bel.find_self_pin(n_mc_p), "P2->ClrP")
            _bp_set_pin(n_mc_p, "ActivePromptId", "0")
            _bp_wire(bel.find_then_pin(n_mc_p), bel.find_execute_pin(n_mc_t), "ClrP->ClrT")
            _bp_wire(as_mp2, bel.find_self_pin(n_mc_t), "P2->ClrT")
            _bp_set_pin(n_mc_t, "InteractPrompt", "")
            _bp_wire(bel.find_then_pin(n_mc_t), bel.find_execute_pin(n_mc_i), "ClrT->ClrI")
            _bp_wire(as_mp2, bel.find_self_pin(n_mc_i), "P2->ClrI")
            _bp_set_pin(n_mc_i, "bInspectingMeter", "false")

        # Tick: flash SparkLight wildly whenever Pawn.ArcFlashTimer > 0
        n_mtk = bel.create_entry_point(meg, "entry self.ReceiveTick", unreal.Vector2D(0, 640))
        n_mgp = med.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerPawn")
        _bp_set_pin(n_mgp, "PlayerIndex", "0")
        n_mcpt = bel.create_node_from_reference(meg, f"cast {pawn_cls_path}", unreal.Vector2D(260, 640))
        _bp_wire(bel.find_then_pin(n_mtk), bel.find_execute_pin(n_mcpt), "MTk->Cast")
        _bp_wire(bel.find_result_pin(n_mgp), bel.find_input_pin(n_mcpt, "Object"), "GP->Cast")
        as_mpt = _bp_cast_obj_pin(n_mcpt)
        n_g_aft = med.add_get_member_variable_node("ArcFlashTimer", pawn_cls_path)
        _bp_wire(as_mpt, bel.find_self_pin(n_g_aft), "P->AFT")
        n_aft_gt = med.add_call_function_node("/Script/Engine.KismetMathLibrary.Greater_DoubleDouble")
        _bp_wire(bel.find_result_pin(n_g_aft), bel.find_input_pin(n_aft_gt, "A"), "AFT->GT0")
        _bp_set_pin(n_aft_gt, "B", "0.0")
        n_br_spk = med.add_branch_node()
        _bp_wire(bel.find_then_pin(n_mcpt), bel.find_execute_pin(n_br_spk), "Cast->BrSpk")
        _bp_wire(bel.find_result_pin(n_aft_gt), bel.find_condition_pin(n_br_spk), "GT0->BrSpk")

        n_g_spk = med.add_get_member_variable_node("SparkLight")
        n_mt_sec = med.add_call_function_node("/Script/Engine.KismetSystemLibrary.GetGameTimeInSeconds")
        n_mt_m = med.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_mt_s = med.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
        n_mt_a = med.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_mt_v = med.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_DoubleDouble")
        n_spk_on = med.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
        n_spk_off = med.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
        _bp_wire(bel.find_result_pin(n_mt_sec), bel.find_input_pin(n_mt_m, "A"), "T->Spk")
        _bp_set_pin(n_mt_m, "B", "64.0")
        _bp_wire(bel.find_result_pin(n_mt_m), bel.find_input_pin(n_mt_s, "A"), "Spk->Sin")
        _bp_wire(bel.find_result_pin(n_mt_s), bel.find_input_pin(n_mt_a, "A"), "Sin->Amp")
        _bp_set_pin(n_mt_a, "B", "175.0")
        _bp_wire(bel.find_result_pin(n_mt_a), bel.find_input_pin(n_mt_v, "A"), "Amp->Add")
        _bp_set_pin(n_mt_v, "B", "245.0")
        _bp_wire(bel.find_then_pin(n_br_spk), bel.find_execute_pin(n_spk_on), "SpkT->On")
        _bp_wire(bel.find_result_pin(n_g_spk), bel.find_self_pin(n_spk_on), "Spk->On")
        _bp_wire(bel.find_result_pin(n_mt_v), bel.find_input_pin(n_spk_on, "NewIntensity"), "Val->On")
        _bp_wire(bel.find_else_pin(n_br_spk), bel.find_execute_pin(n_spk_off), "SpkF->Off")
        _bp_wire(bel.find_result_pin(n_g_spk), bel.find_self_pin(n_spk_off), "Spk->Off")
        _bp_set_pin(n_spk_off, "NewIntensity", "0.0")

        _bp_assert_clean_compile(mbox_bp, "BP_MeterBox_1F")
        asset_save_loaded(mbox_bp, only_if_is_dirty=False)
        bps["meter_box"] = mbox_bp

    # ------------------------------------------------------------------
    # 3. BP_RedLampTaboo (Blood-Red Corridor Glow + 7s [F] Off Survival / Violation Reset)
    # ------------------------------------------------------------------
    taboo_fac = unreal.BlueprintFactory()
    safe_set_prop(taboo_fac, "parent_class", unreal.Actor)
    taboo_bp = asset_tools.create_asset("BP_RedLampTaboo", BP_DEST_DIR, unreal.Blueprint, taboo_fac)
    if taboo_bp is not None and pawn_bp is not None:
        sub_sys = get_subsystem("SubobjectDataSubsystem")
        if sub_sys is not None:
            handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(taboo_bp))
            if handles:
                root_h = handles[0]
                for lname, rel_xyz, rad in (
                    ("RedTabooLight", (0.0, 0.0, 0.0), 1150.0),
                    ("RedTabooLightNear", (-440.0, 0.0, 0.0), 920.0),
                    ("RedTabooLightFar", (500.0, 0.0, 0.0), 920.0),
                ):
                    _, rlc = add_blueprint_component(
                        sub_sys, taboo_bp, root_h, unreal.PointLightComponent, lname
                    )
                    if rlc is not None:
                        safe_set_prop(rlc, "relative_location", unreal.Vector(*rel_xyz))
                        if hasattr(unreal, "ComponentMobility"):
                            safe_set_prop(rlc, "mobility", unreal.ComponentMobility.MOVABLE)
                        if hasattr(unreal, "LightUnits"):
                            safe_set_prop(rlc, "intensity_units", unreal.LightUnits.CANDELAS)
                        safe_set_prop(rlc, "intensity", 0.0)
                        safe_set_prop(rlc, "use_temperature", False)
                        safe_set_prop(rlc, "light_color", make_rgb_color(184, 20, 20))  # #B81414
                        safe_set_prop(rlc, "attenuation_radius", rad)
                        safe_set_prop(rlc, "source_radius", 10.0)
                        safe_set_prop(rlc, "cast_shadows", False)
                        safe_set_prop(rlc, "volumetric_scattering_intensity", 3.2)

        teg = bel.find_event_graph(taboo_bp)
        ted = bge.get_graph_editor(teg)
        t_bool = bel.get_basic_type_by_name("bool")
        t_float = bel.get_basic_type_by_name("float")
        t_actor = bel.get_object_reference_type(unreal.Actor)
        t_sound = bel.get_object_reference_type(unreal.SoundBase)
        for vn, vt, vd in (
            ("bTabooActive", t_bool, "false"),
            ("bTabooCompleted", t_bool, "false"),
            ("TabooElapsed", t_float, "0.0"),
            ("ViolationAccum", t_float, "0.0"),
            ("TargetCorridorLight", t_actor, ""),
            ("TargetFlickerLight", t_actor, ""),
            ("TabooRadioSound", t_sound, ""),
            ("TabooKnockSound", t_sound, ""),
            ("TabooImpactSound", t_sound, ""),
            ("TabooClearSound", t_sound, ""),
        ):
            ted.add_member_variable(vn, vt, vd)
        bel.set_blueprint_variable_instance_editable(taboo_bp, "TargetCorridorLight", True)
        bel.set_blueprint_variable_instance_editable(taboo_bp, "TargetFlickerLight", True)
        bel.compile_blueprint(taboo_bp)

        tcdo = unreal.get_default_object(taboo_bp.generated_class())
        for p_n, a_k in (
            ("TabooRadioSound", "SFX_Walkie_Squelch"),
            ("TabooKnockSound", "SFX_Knock_Wood"),
            ("TabooImpactSound", "SFX_Horror_SubImpact"),
            ("TabooClearSound", "SFX_Breaker_Throw"),
        ):
            if audio_map.get(a_k) is not None:
                safe_set_prop(tcdo, p_n, audio_map[a_k])

        def _wire_red_lights(prev_exec: Any, val_pin_or_str: Any, tag: str) -> Any:
            cur = prev_exec
            for lname in ("RedTabooLight", "RedTabooLightNear", "RedTabooLightFar"):
                ng = ted.add_get_member_variable_node(lname)
                ns = ted.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
                _bp_wire(cur, bel.find_execute_pin(ns), f"{tag}->{lname}")
                _bp_wire(bel.find_result_pin(ng), bel.find_self_pin(ns), f"{lname}->Set")
                if isinstance(val_pin_or_str, str):
                    _bp_set_pin(ns, "NewIntensity", val_pin_or_str)
                else:
                    _bp_wire(val_pin_or_str, bel.find_input_pin(ns, "NewIntensity"), f"{tag}.Int")
                cur = bel.find_then_pin(ns)
            return cur

        def _wire_corridor_hidden(prev_exec: Any, hidden_str: str, tag: str) -> Any:
            cur = prev_exec
            for ref_name in ("TargetCorridorLight", "TargetFlickerLight"):
                ng = ted.add_get_member_variable_node(ref_name)
                nh = ted.add_call_function_node("/Script/Engine.Actor.SetActorHiddenInGame")
                _bp_wire(cur, bel.find_execute_pin(nh), f"{tag}->{ref_name}")
                _bp_wire(bel.find_result_pin(ng), bel.find_self_pin(nh), f"{ref_name}->Hide")
                _bp_set_pin(nh, "bNewHidden", hidden_str)
                cur = bel.find_then_pin(nh)
            return cur

        n_ttk = bel.create_entry_point(teg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
        tdt = bel.find_output_pin(n_ttk, "DeltaSeconds")
        n_tgp = ted.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerPawn")
        _bp_set_pin(n_tgp, "PlayerIndex", "0")
        n_tcp = bel.create_node_from_reference(teg, f"cast {pawn_cls_path}", unreal.Vector2D(260, 0))
        _bp_wire(bel.find_then_pin(n_ttk), bel.find_execute_pin(n_tcp), "TTk->Cast")
        _bp_wire(bel.find_result_pin(n_tgp), bel.find_input_pin(n_tcp, "Object"), "GP->TCast")
        as_tp = _bp_cast_obj_pin(n_tcp)

        # Step 1: Allow [R] replay to reset bTabooCompleted when Pawn.MetersChecked == 0 & !bTabooActive
        n_t_pmc = ted.add_get_member_variable_node("MetersChecked", pawn_cls_path)
        _bp_wire(as_tp, bel.find_self_pin(n_t_pmc), "TP->MC")
        n_mc0 = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        _bp_wire(bel.find_result_pin(n_t_pmc), bel.find_input_pin(n_mc0, "A"), "MC->Eq0")
        _bp_set_pin(n_mc0, "B", "0")
        n_g_tact0 = ted.add_get_member_variable_node("bTabooActive")
        n_not_ta0 = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
        n_and_rst = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
        n_br_rst = ted.add_branch_node()
        n_clr_tc = ted.add_set_member_variable_node("bTabooCompleted")
        _bp_wire(bel.find_result_pin(n_g_tact0), bel.find_input_pin(n_not_ta0, "A"), "Act->Not")
        _bp_wire(bel.find_result_pin(n_mc0), bel.find_input_pin(n_and_rst, "A"), "MC0->And")
        _bp_wire(bel.find_result_pin(n_not_ta0), bel.find_input_pin(n_and_rst, "B"), "NotAct->And")
        _bp_wire(bel.find_then_pin(n_tcp), bel.find_execute_pin(n_br_rst), "Cast->RstBr")
        _bp_wire(bel.find_result_pin(n_and_rst), bel.find_condition_pin(n_br_rst), "AndRst->Br")
        _bp_wire(bel.find_then_pin(n_br_rst), bel.find_execute_pin(n_clr_tc), "RstT->ClrComp")
        _bp_set_pin(n_clr_tc, "bTabooCompleted", "false")
        after_rst = [bel.find_then_pin(n_clr_tc), bel.find_else_pin(n_br_rst)]

        # Step 2: Check trigger (Pawn.bTriggerRedLamp && !bTabooActive && !bTabooCompleted)
        n_t_ptrg = ted.add_get_member_variable_node("bTriggerRedLamp", pawn_cls_path)
        _bp_wire(as_tp, bel.find_self_pin(n_t_ptrg), "TP->Trg")
        n_g_tcomp = ted.add_get_member_variable_node("bTabooCompleted")
        n_not_tc = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
        n_and_tr1 = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
        n_and_tr2 = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
        n_br_start = ted.add_branch_node()
        _bp_wire(bel.find_result_pin(n_g_tcomp), bel.find_input_pin(n_not_tc, "A"), "Comp->Not")
        _bp_wire(bel.find_result_pin(n_t_ptrg), bel.find_input_pin(n_and_tr1, "A"), "Trg->And1")
        _bp_wire(bel.find_result_pin(n_not_ta0), bel.find_input_pin(n_and_tr1, "B"), "NotAct->And1")
        _bp_wire(bel.find_result_pin(n_and_tr1), bel.find_input_pin(n_and_tr2, "A"), "And1->And2")
        _bp_wire(bel.find_result_pin(n_not_tc), bel.find_input_pin(n_and_tr2, "B"), "NotComp->And2")
        _bp_wire_all(after_rst, bel.find_execute_pin(n_br_start), "Rst->StartBr")
        _bp_wire(bel.find_result_pin(n_and_tr2), bel.find_condition_pin(n_br_start), "And2->StartBr")

        # Activate Red-Lamp Taboo!
        n_st_clr_tr = ted.add_set_member_variable_node("bTriggerRedLamp", pawn_cls_path)
        n_st_act = ted.add_set_member_variable_node("bTabooActive")
        n_st_el0 = ted.add_set_member_variable_node("TabooElapsed")
        n_st_va0 = ted.add_set_member_variable_node("ViolationAccum")
        n_st_prl = ted.add_set_member_variable_node("bRedLampActive", pawn_cls_path)
        n_st_pin = ted.add_set_member_variable_node("bInspectingMeter", pawn_cls_path)
        n_g_rad = ted.add_get_member_variable_node("TabooRadioSound")
        n_pl_rad = ted.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
        n_g_knk = ted.add_get_member_variable_node("TabooKnockSound")
        n_pl_knk = ted.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")

        _bp_wire(bel.find_then_pin(n_br_start), bel.find_execute_pin(n_st_clr_tr), "StartT->ClrTrg")
        _bp_wire(as_tp, bel.find_self_pin(n_st_clr_tr), "TP->ClrTrg")
        _bp_set_pin(n_st_clr_tr, "bTriggerRedLamp", "false")
        _bp_wire(bel.find_then_pin(n_st_clr_tr), bel.find_execute_pin(n_st_act), "ClrTrg->Act")
        _bp_set_pin(n_st_act, "bTabooActive", "true")
        _bp_wire(bel.find_then_pin(n_st_act), bel.find_execute_pin(n_st_el0), "Act->El0")
        _bp_set_pin(n_st_el0, "TabooElapsed", "0.0")
        _bp_wire(bel.find_then_pin(n_st_el0), bel.find_execute_pin(n_st_va0), "El0->Va0")
        _bp_set_pin(n_st_va0, "ViolationAccum", "0.0")
        _bp_wire(bel.find_then_pin(n_st_va0), bel.find_execute_pin(n_st_prl), "Va0->PRL")
        _bp_wire(as_tp, bel.find_self_pin(n_st_prl), "TP->PRL")
        _bp_set_pin(n_st_prl, "bRedLampActive", "true")
        _bp_wire(bel.find_then_pin(n_st_prl), bel.find_execute_pin(n_st_pin), "PRL->CloseInsp")
        _bp_wire(as_tp, bel.find_self_pin(n_st_pin), "TP->CloseInsp")
        _bp_set_pin(n_st_pin, "bInspectingMeter", "false")
        st_hid = _wire_corridor_hidden(bel.find_then_pin(n_st_pin), "true", "StartHide")
        _bp_wire(st_hid, bel.find_execute_pin(n_pl_rad), "Hide->Rad")
        _bp_wire(bel.find_result_pin(n_g_rad), bel.find_input_pin(n_pl_rad, "Sound"), "Rad->Play")
        _bp_set_pin(n_pl_rad, "VolumeMultiplier", "0.9")
        _bp_wire(bel.find_then_pin(n_pl_rad), bel.find_execute_pin(n_pl_knk), "Rad->Knk")
        _bp_wire(bel.find_result_pin(n_g_knk), bel.find_input_pin(n_pl_knk, "Sound"), "Knk->Play")
        _bp_set_pin(n_pl_knk, "VolumeMultiplier", "0.92")
        _bp_set_pin(n_pl_knk, "PitchMultiplier", "0.82")

        # Step 3: While bTabooActive (runs on else branch of Start so activation happens cleanly first frame)
        n_br_act = ted.add_branch_node()
        _bp_wire(bel.find_else_pin(n_br_start), bel.find_execute_pin(n_br_act), "StartF->BrAct")
        _bp_wire(bel.find_result_pin(n_g_tact0), bel.find_condition_pin(n_br_act), "Act->BrAct")

        # Check if player hit [R] mid-taboo (Pawn.bRedLampActive became false externally)
        n_g_prl_now = ted.add_get_member_variable_node("bRedLampActive", pawn_cls_path)
        _bp_wire(as_tp, bel.find_self_pin(n_g_prl_now), "TP->PRLNow")
        n_br_still = ted.add_branch_node()
        _bp_wire(bel.find_then_pin(n_br_act), bel.find_execute_pin(n_br_still), "ActT->Still?")
        _bp_wire(bel.find_result_pin(n_g_prl_now), bel.find_condition_pin(n_br_still), "PRLNow->Still")

        # Aborted externally by [R]: silence red lights & restore corridor
        n_ab_act = ted.add_set_member_variable_node("bTabooActive")
        _bp_wire(bel.find_else_pin(n_br_still), bel.find_execute_pin(n_ab_act), "StillF->Abort")
        _bp_set_pin(n_ab_act, "bTabooActive", "false")
        ab_zero = _wire_red_lights(bel.find_then_pin(n_ab_act), "0.0", "AbortZero")
        _wire_corridor_hidden(ab_zero, "false", "AbortShow")

        # Still active: pulse blood-red lights + set Pawn.HeartRatePulse=0.92 + advance TabooElapsed
        n_tt_sec = ted.add_call_function_node("/Script/Engine.KismetSystemLibrary.GetGameTimeInSeconds")
        n_tp_m = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_tp_s = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
        n_tp_a = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_tp_v = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_DoubleDouble")
        _bp_wire(bel.find_result_pin(n_tt_sec), bel.find_input_pin(n_tp_m, "A"), "T->RP")
        _bp_set_pin(n_tp_m, "B", "5.2")
        _bp_wire(bel.find_result_pin(n_tp_m), bel.find_input_pin(n_tp_s, "A"), "RP->Sin")
        _bp_wire(bel.find_result_pin(n_tp_s), bel.find_input_pin(n_tp_a, "A"), "Sin->Amp")
        _bp_set_pin(n_tp_a, "B", "52.0")
        _bp_wire(bel.find_result_pin(n_tp_a), bel.find_input_pin(n_tp_v, "A"), "Amp->Add")
        _bp_set_pin(n_tp_v, "B", "108.0")
        after_pulse = _wire_red_lights(bel.find_then_pin(n_br_still), bel.find_result_pin(n_tp_v), "Pulse")

        n_s_phr = ted.add_set_member_variable_node("HeartRatePulse", pawn_cls_path)
        _bp_wire(after_pulse, bel.find_execute_pin(n_s_phr), "Pulse->HR")
        _bp_wire(as_tp, bel.find_self_pin(n_s_phr), "TP->HR")
        _bp_set_pin(n_s_phr, "HeartRatePulse", "0.92")

        n_g_el = ted.add_get_member_variable_node("TabooElapsed")
        n_add_el = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_DoubleDouble")
        n_s_el = ted.add_set_member_variable_node("TabooElapsed")
        _bp_wire(bel.find_then_pin(n_s_phr), bel.find_execute_pin(n_s_el), "HR->IncEl")
        _bp_wire(bel.find_result_pin(n_g_el), bel.find_input_pin(n_add_el, "A"), "El->Add")
        _bp_wire(tdt, bel.find_input_pin(n_add_el, "B"), "Dt->ElAdd")
        _bp_wire(bel.find_result_pin(n_add_el), bel.find_input_pin(n_s_el, "TabooElapsed"), "ElAdd->Set")
        el_now = bel.find_output_pin(n_s_el, "Output_Get")

        # Violation check after 1.8s grace: bFlashlightOn || Speed > 55
        n_el_gr = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.Greater_DoubleDouble")
        _bp_wire(el_now, bel.find_input_pin(n_el_gr, "A"), "El->GT1.8")
        _bp_set_pin(n_el_gr, "B", "1.8")
        n_g_pfl = ted.add_get_member_variable_node("bFlashlightOn", pawn_cls_path)
        _bp_wire(as_tp, bel.find_self_pin(n_g_pfl), "TP->FL")
        n_pvel = ted.add_call_function_node("/Script/Engine.Actor.GetVelocity")
        _bp_wire(as_tp, bel.find_self_pin(n_pvel), "TP->Vel")
        n_pspd = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.VSize")
        _bp_wire(bel.find_result_pin(n_pvel), bel.find_input_pin(n_pspd, "A"), "Vel->Spd")
        n_spd_gt = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.Greater_DoubleDouble")
        _bp_wire(bel.find_result_pin(n_pspd), bel.find_input_pin(n_spd_gt, "A"), "Spd->GT55")
        _bp_set_pin(n_spd_gt, "B", "55.0")
        n_or_vio = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanOR")
        _bp_wire(bel.find_result_pin(n_g_pfl), bel.find_input_pin(n_or_vio, "A"), "FL->OrVio")
        _bp_wire(bel.find_result_pin(n_spd_gt), bel.find_input_pin(n_or_vio, "B"), "Spd->OrVio")
        n_is_vio = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
        _bp_wire(bel.find_result_pin(n_el_gr), bel.find_input_pin(n_is_vio, "A"), "Gr->AndVio")
        _bp_wire(bel.find_result_pin(n_or_vio), bel.find_input_pin(n_is_vio, "B"), "OrVio->AndVio")
        n_br_vio = ted.add_branch_node()
        _bp_wire(bel.find_then_pin(n_s_el), bel.find_execute_pin(n_br_vio), "SetEl->BrVio")
        _bp_wire(bel.find_result_pin(n_is_vio), bel.find_condition_pin(n_br_vio), "IsVio->BrVio")

        # Violating: accumulate ViolationAccum -> fail if >= 1.5s!
        n_g_va = ted.add_get_member_variable_node("ViolationAccum")
        n_add_va = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_DoubleDouble")
        n_s_va = ted.add_set_member_variable_node("ViolationAccum")
        n_va_ge = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_DoubleDouble")
        n_br_fail = ted.add_branch_node()
        _bp_wire(bel.find_then_pin(n_br_vio), bel.find_execute_pin(n_s_va), "VioT->IncVA")
        _bp_wire(bel.find_result_pin(n_g_va), bel.find_input_pin(n_add_va, "A"), "VA->Add")
        _bp_wire(tdt, bel.find_input_pin(n_add_va, "B"), "Dt->VAAdd")
        _bp_wire(bel.find_result_pin(n_add_va), bel.find_input_pin(n_s_va, "ViolationAccum"), "VAAdd->Set")
        _bp_wire(bel.find_then_pin(n_s_va), bel.find_execute_pin(n_br_fail), "SetVA->Fail?")
        _bp_wire(bel.find_output_pin(n_s_va, "Output_Get"), bel.find_input_pin(n_va_ge, "A"), "VA->GE1.5")
        _bp_set_pin(n_va_ge, "B", "1.5")
        _bp_wire(bel.find_result_pin(n_va_ge), bel.find_condition_pin(n_br_fail), "GE1.5->Fail")

        # FAIL: blackout + impact sting + reset player to entrance + show DeathCard
        n_fl_act = ted.add_set_member_variable_node("bTabooActive")
        _bp_wire(bel.find_then_pin(n_br_fail), bel.find_execute_pin(n_fl_act), "FailT->OffAct")
        _bp_set_pin(n_fl_act, "bTabooActive", "false")
        fl_zero = _wire_red_lights(bel.find_then_pin(n_fl_act), "0.0", "FailZero")
        fl_show = _wire_corridor_hidden(fl_zero, "false", "FailShow")
        n_g_imp = ted.add_get_member_variable_node("TabooImpactSound")
        n_pl_imp = ted.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
        _bp_wire(fl_show, bel.find_execute_pin(n_pl_imp), "Show->Imp")
        _bp_wire(bel.find_result_pin(n_g_imp), bel.find_input_pin(n_pl_imp, "Sound"), "Imp->Play")
        _bp_set_pin(n_pl_imp, "VolumeMultiplier", "1.0")
        _bp_set_pin(n_pl_imp, "PitchMultiplier", "0.86")
        n_f_prl = ted.add_set_member_variable_node("bRedLampActive", pawn_cls_path)
        n_f_pfail = ted.add_set_member_variable_node("bRuleFailed", pawn_cls_path)
        n_f_pfl = ted.add_set_member_variable_node("bFlashlightOn", pawn_cls_path)
        n_f_vec = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeVector")
        _bp_set_pin(n_f_vec, "X", "175.0")
        _bp_set_pin(n_f_vec, "Y", "0.0")
        _bp_set_pin(n_f_vec, "Z", "160.0")
        n_f_tp = ted.add_call_function_node("/Script/Engine.Actor.K2_SetActorLocation")
        _bp_wire(bel.find_then_pin(n_pl_imp), bel.find_execute_pin(n_f_prl), "Imp->PRLF")
        _bp_wire(as_tp, bel.find_self_pin(n_f_prl), "TP->PRLF")
        _bp_set_pin(n_f_prl, "bRedLampActive", "false")
        _bp_wire(bel.find_then_pin(n_f_prl), bel.find_execute_pin(n_f_pfail), "PRLF->Fail")
        _bp_wire(as_tp, bel.find_self_pin(n_f_pfail), "TP->Fail")
        _bp_set_pin(n_f_pfail, "bRuleFailed", "true")
        _bp_wire(bel.find_then_pin(n_f_pfail), bel.find_execute_pin(n_f_pfl), "Fail->FLOff")
        _bp_wire(as_tp, bel.find_self_pin(n_f_pfl), "TP->FLOff")
        _bp_set_pin(n_f_pfl, "bFlashlightOn", "false")
        _bp_wire(bel.find_then_pin(n_f_pfl), bel.find_execute_pin(n_f_tp), "FLOff->TP")
        _bp_wire(as_tp, bel.find_self_pin(n_f_tp), "TP->SetLoc")
        _bp_wire(bel.find_result_pin(n_f_vec), bel.find_input_pin(n_f_tp, "NewLocation"), "Vec->TP")
        _bp_set_pin(n_f_tp, "bSweep", "false")
        _bp_set_pin(n_f_tp, "bTeleport", "true")

        # Not violating: check TabooElapsed >= 7.0 -> SURVIVED!
        n_el_ge7 = ted.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_DoubleDouble")
        n_br_surv = ted.add_branch_node()
        _bp_wire(bel.find_else_pin(n_br_vio), bel.find_execute_pin(n_br_surv), "VioF->Surv?")
        _bp_wire(el_now, bel.find_input_pin(n_el_ge7, "A"), "El->GE7")
        _bp_set_pin(n_el_ge7, "B", "7.0")
        _bp_wire(bel.find_result_pin(n_el_ge7), bel.find_condition_pin(n_br_surv), "GE7->Surv")

        n_sv_act = ted.add_set_member_variable_node("bTabooActive")
        n_sv_cmp = ted.add_set_member_variable_node("bTabooCompleted")
        _bp_wire(bel.find_then_pin(n_br_surv), bel.find_execute_pin(n_sv_act), "SurvT->OffAct")
        _bp_set_pin(n_sv_act, "bTabooActive", "false")
        _bp_wire(bel.find_then_pin(n_sv_act), bel.find_execute_pin(n_sv_cmp), "OffAct->Comp")
        _bp_set_pin(n_sv_cmp, "bTabooCompleted", "true")
        sv_zero = _wire_red_lights(bel.find_then_pin(n_sv_cmp), "0.0", "SurvZero")
        sv_show = _wire_corridor_hidden(sv_zero, "false", "SurvShow")
        n_g_clr = ted.add_get_member_variable_node("TabooClearSound")
        n_pl_clr = ted.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
        _bp_wire(sv_show, bel.find_execute_pin(n_pl_clr), "Show->ClrSnd")
        _bp_wire(bel.find_result_pin(n_g_clr), bel.find_input_pin(n_pl_clr, "Sound"), "ClrSnd->Play")
        _bp_set_pin(n_pl_clr, "VolumeMultiplier", "0.85")
        n_sv_prl = ted.add_set_member_variable_node("bRedLampActive", pawn_cls_path)
        n_sv_prd = ted.add_set_member_variable_node("bRedLampDone", pawn_cls_path)
        n_sv_t4 = ted.add_set_member_variable_node("ActiveToastId", pawn_cls_path)
        n_sv_tt4 = ted.add_set_member_variable_node("ToastTimer", pawn_cls_path)
        _bp_wire(bel.find_then_pin(n_pl_clr), bel.find_execute_pin(n_sv_prl), "Clr->PRLF")
        _bp_wire(as_tp, bel.find_self_pin(n_sv_prl), "TP->PRLF2")
        _bp_set_pin(n_sv_prl, "bRedLampActive", "false")
        _bp_wire(bel.find_then_pin(n_sv_prl), bel.find_execute_pin(n_sv_prd), "PRLF->Done")
        _bp_wire(as_tp, bel.find_self_pin(n_sv_prd), "TP->Done")
        _bp_set_pin(n_sv_prd, "bRedLampDone", "true")
        _bp_wire(bel.find_then_pin(n_sv_prd), bel.find_execute_pin(n_sv_t4), "Done->T4")
        _bp_wire(as_tp, bel.find_self_pin(n_sv_t4), "TP->T4")
        _bp_set_pin(n_sv_t4, "ActiveToastId", "4")
        _bp_wire(bel.find_then_pin(n_sv_t4), bel.find_execute_pin(n_sv_tt4), "T4->TT4")
        _bp_wire(as_tp, bel.find_self_pin(n_sv_tt4), "TP->TT4")
        _bp_set_pin(n_sv_tt4, "ToastTimer", "4.8")

        _bp_assert_clean_compile(taboo_bp, "BP_RedLampTaboo")
        asset_save_loaded(taboo_bp, only_if_is_dirty=False)
        bps["red_lamp_taboo"] = taboo_bp

    # ------------------------------------------------------------------
    # 4. BP_BreakerSwitch_1F (L-Wing Industrial Breaker Cabinet + Lever + Red/Green Indicator)
    # ------------------------------------------------------------------
    brk_fac = unreal.BlueprintFactory()
    safe_set_prop(brk_fac, "parent_class", unreal.Actor)
    brk_bp = asset_tools.create_asset("BP_BreakerSwitch_1F", BP_DEST_DIR, unreal.Blueprint, brk_fac)
    if brk_bp is not None and pawn_bp is not None:
        cube_sm = asset_load("/Engine/BasicShapes/Cube")
        cyl_sm = asset_load("/Engine/BasicShapes/Cylinder")
        sph_sm = asset_load("/Engine/BasicShapes/Sphere")
        sub_sys = get_subsystem("SubobjectDataSubsystem")
        brk_sphere = None
        if sub_sys is not None:
            handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(brk_bp))
            if handles:
                root_h = handles[0]

                def _add_brk_part(name: str, sm: Any, loc: Tuple[float, float, float], rot: Tuple[float, float, float], scl: Tuple[float, float, float], mat_key: str, shadow: bool = True) -> Any:
                    _, comp = add_blueprint_component(sub_sys, brk_bp, root_h, unreal.StaticMeshComponent, name)
                    if comp is not None:
                        if sm is not None:
                            safe_set_prop(comp, "static_mesh", sm)
                        safe_set_prop(comp, "relative_location", unreal.Vector(*loc))
                        safe_set_prop(comp, "relative_rotation", unreal.Rotator(roll=rot[2], pitch=rot[0], yaw=rot[1]))
                        safe_set_prop(comp, "relative_scale3d", unreal.Vector(*scl))
                        safe_set_prop(comp, "cast_shadow", shadow)
                        if mi_map.get(mat_key) is not None:
                            comp.set_material(0, mi_map[mat_key])
                    return comp

                # Industrial 1999 steel wall-mounted breaker box (faces -X into L-Wing when placed at X=1552)
                _add_brk_part("CabinetBox", cube_sm, (0.0, 0.0, 0.0), (0.0, 0.0, 0.0), (0.16, 0.36, 0.48), "MI_Metal_GreenPaintedRust", True)
                _add_brk_part("CabinetFacePlate", cube_sm, (-8.5, 0.0, 0.0), (0.0, 0.0, 0.0), (0.025, 0.30, 0.40), "MI_Metal_RustedIron", False)
                _add_brk_part("ConduitTop", cyl_sm, (1.5, 0.0, 94.0), (0.0, 0.0, 0.0), (0.042, 0.042, 1.42), "MI_Metal_GalvanizedPipe", False)
                _add_brk_part("ConduitBottom", cyl_sm, (1.5, 0.0, -86.0), (0.0, 0.0, 0.0), (0.042, 0.042, 1.24), "MI_Metal_GalvanizedPipe", False)
                _add_brk_part("LeverHandle", cyl_sm, (-11.0, 14.0, -2.0), (-35.0, 0.0, 0.0), (0.032, 0.032, 0.28), "MI_Brass_Hardware", True)
                _add_brk_part("IndicatorBulb", sph_sm, (-9.8, -8.5, 13.5), (0.0, 0.0, 0.0), (0.058, 0.058, 0.058), "MI_Breaker_Indicator_Red", False)

                _, brk_light = add_blueprint_component(
                    sub_sys, brk_bp, root_h, unreal.PointLightComponent, "BreakerLight"
                )
                if brk_light is not None:
                    safe_set_prop(brk_light, "relative_location", unreal.Vector(-24.0, -8.5, 14.0))
                    if hasattr(unreal, "ComponentMobility"):
                        safe_set_prop(brk_light, "mobility", unreal.ComponentMobility.MOVABLE)
                    if hasattr(unreal, "LightUnits"):
                        safe_set_prop(brk_light, "intensity_units", unreal.LightUnits.CANDELAS)
                    safe_set_prop(brk_light, "intensity", 24.0)
                    safe_set_prop(brk_light, "use_temperature", False)
                    safe_set_prop(brk_light, "light_color", make_rgb_color(240, 38, 32))
                    safe_set_prop(brk_light, "attenuation_radius", 230.0)
                    safe_set_prop(brk_light, "source_radius", 3.5)
                    safe_set_prop(brk_light, "cast_shadows", False)
                    safe_set_prop(brk_light, "volumetric_scattering_intensity", 1.2)

                _, brk_sphere = add_blueprint_component(
                    sub_sys, brk_bp, root_h, unreal.SphereComponent, "BreakerTriggerSphere"
                )
                if brk_sphere is not None:
                    safe_set_prop(brk_sphere, "relative_location", unreal.Vector(-48.0, 0.0, 0.0))
                    safe_set_prop(brk_sphere, "sphere_radius", 170.0)
                    safe_set_prop(brk_sphere, "generate_overlap_events", True)
                    safe_set_prop(brk_sphere, "hidden_in_game", True)
                    if hasattr(brk_sphere, "set_collision_profile_name"):
                        brk_sphere.set_collision_profile_name("OverlapAllDynamic")

        beg = bel.find_event_graph(brk_bp)
        bed = bge.get_graph_editor(beg)
        t_bool = bel.get_basic_type_by_name("bool")
        t_mat = bel.get_object_reference_type(unreal.MaterialInterface)
        bed.add_member_variable("bLocalPulled", t_bool, "false")
        bed.add_member_variable("RedBulbMat", t_mat, "")
        bed.add_member_variable("GreenBulbMat", t_mat, "")
        bel.compile_blueprint(brk_bp)

        bcdo = unreal.get_default_object(brk_bp.generated_class())
        if mi_map.get("MI_Breaker_Indicator_Red") is not None:
            safe_set_prop(bcdo, "RedBulbMat", mi_map["MI_Breaker_Indicator_Red"])
        if mi_map.get("MI_Breaker_Indicator_Green") is not None:
            safe_set_prop(bcdo, "GreenBulbMat", mi_map["MI_Breaker_Indicator_Green"])

        if brk_sphere is not None:
            # BeginOverlap -> NearInteractKind=2, ActivePromptId=2
            n_bbov = bed.add_component_bound_event_node(brk_sphere, "OnComponentBeginOverlap")
            n_bcp1 = bel.create_node_from_reference(beg, f"cast {pawn_cls_path}", unreal.Vector2D(280, 0))
            _bp_wire(bel.find_then_pin(n_bbov), bel.find_execute_pin(n_bcp1), "BBov->Cast")
            _bp_wire(bel.find_output_pin(n_bbov, "OtherActor"), bel.find_input_pin(n_bcp1, "Object"), "Other->BCast")
            as_bp1 = _bp_cast_obj_pin(n_bcp1)
            n_bs_k = bed.add_set_member_variable_node("NearInteractKind", pawn_cls_path)
            n_bs_p = bed.add_set_member_variable_node("ActivePromptId", pawn_cls_path)
            n_bs_t = bed.add_set_member_variable_node("InteractPrompt", pawn_cls_path)
            _bp_wire(bel.find_then_pin(n_bcp1), bel.find_execute_pin(n_bs_k), "BCast->Kind2")
            _bp_wire(as_bp1, bel.find_self_pin(n_bs_k), "BP->Kind2")
            _bp_set_pin(n_bs_k, "NearInteractKind", "2")
            _bp_wire(bel.find_then_pin(n_bs_k), bel.find_execute_pin(n_bs_p), "Kind2->Pr2")
            _bp_wire(as_bp1, bel.find_self_pin(n_bs_p), "BP->Pr2")
            _bp_set_pin(n_bs_p, "ActivePromptId", "2")
            _bp_wire(bel.find_then_pin(n_bs_p), bel.find_execute_pin(n_bs_t), "Pr2->Txt")
            _bp_wire(as_bp1, bel.find_self_pin(n_bs_t), "BP->Txt")
            _bp_set_pin(n_bs_t, "InteractPrompt", "[E] PULL 1F L-WING BREAKER")

            # EndOverlap -> clear
            n_beov = bed.add_component_bound_event_node(brk_sphere, "OnComponentEndOverlap")
            n_bcp2 = bel.create_node_from_reference(beg, f"cast {pawn_cls_path}", unreal.Vector2D(280, 300))
            _bp_wire(bel.find_then_pin(n_beov), bel.find_execute_pin(n_bcp2), "BEov->Cast")
            _bp_wire(bel.find_output_pin(n_beov, "OtherActor"), bel.find_input_pin(n_bcp2, "Object"), "Other2->BCast")
            as_bp2 = _bp_cast_obj_pin(n_bcp2)
            n_bc_k = bed.add_set_member_variable_node("NearInteractKind", pawn_cls_path)
            n_bc_p = bed.add_set_member_variable_node("ActivePromptId", pawn_cls_path)
            n_bc_t = bed.add_set_member_variable_node("InteractPrompt", pawn_cls_path)
            _bp_wire(bel.find_then_pin(n_bcp2), bel.find_execute_pin(n_bc_k), "BCast2->ClrK")
            _bp_wire(as_bp2, bel.find_self_pin(n_bc_k), "BP2->ClrK")
            _bp_set_pin(n_bc_k, "NearInteractKind", "0")
            _bp_wire(bel.find_then_pin(n_bc_k), bel.find_execute_pin(n_bc_p), "ClrK->ClrP")
            _bp_wire(as_bp2, bel.find_self_pin(n_bc_p), "BP2->ClrP")
            _bp_set_pin(n_bc_p, "ActivePromptId", "0")
            _bp_wire(bel.find_then_pin(n_bc_p), bel.find_execute_pin(n_bc_t), "ClrP->ClrT")
            _bp_wire(as_bp2, bel.find_self_pin(n_bc_t), "BP2->ClrT")
            _bp_set_pin(n_bc_t, "InteractPrompt", "")

        # Tick: react visually to Pawn.bBreakerPulled (throw lever + flip bulb red <-> green + light color)
        n_btk = bel.create_entry_point(beg, "entry self.ReceiveTick", unreal.Vector2D(0, 620))
        n_bgp = bed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerPawn")
        _bp_set_pin(n_bgp, "PlayerIndex", "0")
        n_bcpt = bel.create_node_from_reference(beg, f"cast {pawn_cls_path}", unreal.Vector2D(260, 620))
        _bp_wire(bel.find_then_pin(n_btk), bel.find_execute_pin(n_bcpt), "BTk->Cast")
        _bp_wire(bel.find_result_pin(n_bgp), bel.find_input_pin(n_bcpt, "Object"), "GP->BCastT")
        as_bpt = _bp_cast_obj_pin(n_bcpt)

        n_g_ppul = bed.add_get_member_variable_node("bBreakerPulled", pawn_cls_path)
        _bp_wire(as_bpt, bel.find_self_pin(n_g_ppul), "BPT->Pulled")
        n_g_lpul = bed.add_get_member_variable_node("bLocalPulled")
        n_not_lp = bed.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
        n_and_on = bed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
        n_br_bon = bed.add_branch_node()
        _bp_wire(bel.find_result_pin(n_g_lpul), bel.find_input_pin(n_not_lp, "A"), "LP->Not")
        _bp_wire(bel.find_result_pin(n_g_ppul), bel.find_input_pin(n_and_on, "A"), "PP->AndOn")
        _bp_wire(bel.find_result_pin(n_not_lp), bel.find_input_pin(n_and_on, "B"), "NotLP->AndOn")
        _bp_wire(bel.find_then_pin(n_bcpt), bel.find_execute_pin(n_br_bon), "Cast->BrOn")
        _bp_wire(bel.find_result_pin(n_and_on), bel.find_condition_pin(n_br_bon), "AndOn->BrOn")

        def _wire_breaker_state(start_exec: Any, pulled_str: str, pitch_str: str, mat_var: str, col_str: str, int_str: str, tag: str) -> None:
            n_sl = bed.add_set_member_variable_node("bLocalPulled")
            n_glv = bed.add_get_member_variable_node("LeverHandle")
            n_mrot = bed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
            n_srot = bed.add_call_function_node("/Script/Engine.SceneComponent.K2_SetRelativeRotation")
            n_gblb = bed.add_get_member_variable_node("IndicatorBulb")
            n_gmat = bed.add_get_member_variable_node(mat_var)
            n_smat = bed.add_call_function_node("/Script/Engine.PrimitiveComponent.SetMaterial")
            n_glgt = bed.add_get_member_variable_node("BreakerLight")
            n_scol = bed.add_call_function_node("/Script/Engine.LightComponent.SetLightColor")
            n_sint = bed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
            _bp_wire(start_exec, bel.find_execute_pin(n_sl), f"{tag}->SetLP")
            _bp_set_pin(n_sl, "bLocalPulled", pulled_str)
            _bp_wire(bel.find_then_pin(n_sl), bel.find_execute_pin(n_srot), f"{tag}->Rot")
            _bp_wire(bel.find_result_pin(n_glv), bel.find_self_pin(n_srot), f"{tag}.Lv")
            _bp_set_pin(n_mrot, "Roll", "0.0")
            _bp_set_pin(n_mrot, "Pitch", pitch_str)
            _bp_set_pin(n_mrot, "Yaw", "0.0")
            _bp_wire(bel.find_result_pin(n_mrot), bel.find_input_pin(n_srot, "NewRotation"), f"{tag}.RotVal")
            _bp_set_pin(n_srot, "bSweep", "false")
            _bp_set_pin(n_srot, "bTeleport", "true")
            _bp_wire(bel.find_then_pin(n_srot), bel.find_execute_pin(n_smat), f"{tag}->Mat")
            _bp_wire(bel.find_result_pin(n_gblb), bel.find_self_pin(n_smat), f"{tag}.Blb")
            _bp_set_pin(n_smat, "ElementIndex", "0")
            _bp_wire(bel.find_result_pin(n_gmat), bel.find_input_pin(n_smat, "Material"), f"{tag}.MatVal")
            _bp_wire(bel.find_then_pin(n_smat), bel.find_execute_pin(n_scol), f"{tag}->Col")
            _bp_wire(bel.find_result_pin(n_glgt), bel.find_self_pin(n_scol), f"{tag}.Lgt1")
            _bp_set_pin(n_scol, "NewLightColor", col_str)
            _bp_set_pin(n_scol, "bSRGB", "true")
            _bp_wire(bel.find_then_pin(n_scol), bel.find_execute_pin(n_sint), f"{tag}->Int")
            _bp_wire(bel.find_result_pin(n_glgt), bel.find_self_pin(n_sint), f"{tag}.Lgt2")
            _bp_set_pin(n_sint, "NewIntensity", int_str)

        _wire_breaker_state(bel.find_then_pin(n_br_bon), "true", "38.0", "GreenBulbMat", "(R=0.18,G=0.96,B=0.46,A=1.0)", "38.0", "BrkPull")

        n_not_pp = bed.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
        n_and_off = bed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
        n_br_boff = bed.add_branch_node()
        _bp_wire(bel.find_result_pin(n_g_ppul), bel.find_input_pin(n_not_pp, "A"), "PP->Not")
        _bp_wire(bel.find_result_pin(n_not_pp), bel.find_input_pin(n_and_off, "A"), "NotPP->AndOff")
        _bp_wire(bel.find_result_pin(n_g_lpul), bel.find_input_pin(n_and_off, "B"), "LP->AndOff")
        _bp_wire(bel.find_else_pin(n_br_bon), bel.find_execute_pin(n_br_boff), "BrOnF->BrOff")
        _bp_wire(bel.find_result_pin(n_and_off), bel.find_condition_pin(n_br_boff), "AndOff->BrOff")
        _wire_breaker_state(bel.find_then_pin(n_br_boff), "false", "-35.0", "RedBulbMat", "(R=0.95,G=0.14,B=0.12,A=1.0)", "24.0", "BrkReset")

        _bp_assert_clean_compile(brk_bp, "BP_BreakerSwitch_1F")
        asset_save_loaded(brk_bp, only_if_is_dirty=False)
        bps["breaker"] = brk_bp

    # ------------------------------------------------------------------
    # 5. BP_StoryInteractSpot (Door 101 w/ Red-Lamp Hook, Red Shoes, Sealed Unit Gate)
    # ------------------------------------------------------------------
    spot_fac = unreal.BlueprintFactory()
    safe_set_prop(spot_fac, "parent_class", unreal.Actor)
    spot_bp = asset_tools.create_asset("BP_StoryInteractSpot", BP_DEST_DIR, unreal.Blueprint, spot_fac)
    if spot_bp is not None and pawn_bp is not None:
        sub_sys = get_subsystem("SubobjectDataSubsystem")
        sphere_comp = None
        if sub_sys is not None:
            handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(spot_bp))
            if handles:
                _, sphere_comp = add_blueprint_component(
                    sub_sys, spot_bp, handles[0], unreal.SphereComponent, "TriggerSphere"
                )
                if sphere_comp is not None:
                    safe_set_prop(sphere_comp, "sphere_radius", 150.0)
                    safe_set_prop(sphere_comp, "generate_overlap_events", True)
                    safe_set_prop(sphere_comp, "hidden_in_game", True)
                    if hasattr(sphere_comp, "set_collision_profile_name"):
                        sphere_comp.set_collision_profile_name("OverlapAllDynamic")

        seg = bel.find_event_graph(spot_bp)
        sed = bge.get_graph_editor(seg)
        t_bool = bel.get_basic_type_by_name("bool")
        t_int = bel.get_basic_type_by_name("int")
        t_str = bel.get_basic_type_by_name("string")
        t_float = bel.get_basic_type_by_name("float")
        t_sound = bel.get_object_reference_type(unreal.SoundBase)
        for vname, vtype, vdef in (
            ("PromptText", t_str, "[E] INSPECT"),
            ("InspectSubtitle", t_str, ""),
            ("InspectSound", t_sound, ""),
            ("SoundVolume", t_float, "0.9"),
            ("SoundPitch", t_float, "1.0"),
            ("PromptId", t_int, "3"),
            ("ToastId", t_int, "7"),
            ("bTriggerRedLampIfPatrolStarted", t_bool, "false"),
        ):
            sed.add_member_variable(vname, vtype, vdef)
            bel.set_blueprint_variable_instance_editable(spot_bp, vname, True)
        bel.compile_blueprint(spot_bp)

        if sphere_comp is not None:
            n_bov = sed.add_component_bound_event_node(sphere_comp, "OnComponentBeginOverlap")
            n_cp1 = bel.create_node_from_reference(seg, f"cast {pawn_cls_path}", unreal.Vector2D(320, 0))
            _bp_wire(bel.find_then_pin(n_bov), bel.find_execute_pin(n_cp1), "SpotBov->Cast")
            _bp_wire(bel.find_output_pin(n_bov, "OtherActor"), bel.find_input_pin(n_cp1, "Object"), "Other->Cast")
            as_p1 = _bp_cast_obj_pin(n_cp1)

            chain = [
                (sed.add_set_member_variable_node("InteractPrompt", pawn_cls_path), "InteractPrompt", bel.find_result_pin(sed.add_get_member_variable_node("PromptText")), None),
                (sed.add_set_member_variable_node("PendingSubtitle", pawn_cls_path), "PendingSubtitle", bel.find_result_pin(sed.add_get_member_variable_node("InspectSubtitle")), None),
                (sed.add_set_member_variable_node("PendingInteractSound", pawn_cls_path), "PendingInteractSound", bel.find_result_pin(sed.add_get_member_variable_node("InspectSound")), None),
                (sed.add_set_member_variable_node("PendingSoundVolume", pawn_cls_path), "PendingSoundVolume", bel.find_result_pin(sed.add_get_member_variable_node("SoundVolume")), None),
                (sed.add_set_member_variable_node("PendingSoundPitch", pawn_cls_path), "PendingSoundPitch", bel.find_result_pin(sed.add_get_member_variable_node("SoundPitch")), None),
                (sed.add_set_member_variable_node("ActivePromptId", pawn_cls_path), "ActivePromptId", bel.find_result_pin(sed.add_get_member_variable_node("PromptId")), None),
                (sed.add_set_member_variable_node("PendingStoryToastId", pawn_cls_path), "PendingStoryToastId", bel.find_result_pin(sed.add_get_member_variable_node("ToastId")), None),
                (sed.add_set_member_variable_node("PendingStoryTriggerRedLamp", pawn_cls_path), "PendingStoryTriggerRedLamp", bel.find_result_pin(sed.add_get_member_variable_node("bTriggerRedLampIfPatrolStarted")), None),
                (sed.add_set_member_variable_node("bHasInteractTarget", pawn_cls_path), "bHasInteractTarget", None, "true"),
            ]
            prev_then = bel.find_then_pin(n_cp1)
            for snode, pin_n, src_pin, lit in chain:
                _bp_wire(prev_then, bel.find_execute_pin(snode), f"Chain->{pin_n}")
                _bp_wire(as_p1, bel.find_self_pin(snode), f"Pawn->{pin_n}")
                if src_pin is not None:
                    _bp_wire(src_pin, bel.find_input_pin(snode, pin_n), f"Val->{pin_n}")
                elif lit is not None:
                    _bp_set_pin(snode, pin_n, lit)
                prev_then = bel.find_then_pin(snode)

            n_eov = sed.add_component_bound_event_node(sphere_comp, "OnComponentEndOverlap")
            n_cp2 = bel.create_node_from_reference(seg, f"cast {pawn_cls_path}", unreal.Vector2D(320, 480))
            _bp_wire(bel.find_then_pin(n_eov), bel.find_execute_pin(n_cp2), "SpotEov->Cast")
            _bp_wire(bel.find_output_pin(n_eov, "OtherActor"), bel.find_input_pin(n_cp2, "Object"), "Other2->Cast")
            as_p2 = _bp_cast_obj_pin(n_cp2)

            prev_e = bel.find_then_pin(n_cp2)
            for clr_n, clr_v in (
                ("bHasInteractTarget", "false"),
                ("InteractPrompt", ""),
                ("ActivePromptId", "0"),
                ("PendingStoryTriggerRedLamp", "false"),
            ):
                cn = sed.add_set_member_variable_node(clr_n, pawn_cls_path)
                _bp_wire(prev_e, bel.find_execute_pin(cn), f"Clr->{clr_n}")
                _bp_wire(as_p2, bel.find_self_pin(cn), f"P2->{clr_n}")
                _bp_set_pin(cn, clr_n, clr_v)
                prev_e = bel.find_then_pin(cn)

        _bp_assert_clean_compile(spot_bp, "BP_StoryInteractSpot")
        asset_save_loaded(spot_bp, only_if_is_dirty=False)
        bps["interact_spot"] = spot_bp

    # ------------------------------------------------------------------
    # 6. BP_LinSuqiuScare (4.8m P.T. Hallway Apparition Vanish + Blackout Pulse + Sting)
    # ------------------------------------------------------------------
    scare_fac = unreal.BlueprintFactory()
    safe_set_prop(scare_fac, "parent_class", unreal.Actor)
    scare_bp = asset_tools.create_asset("BP_LinSuqiuScare", BP_DEST_DIR, unreal.Blueprint, scare_fac)
    if scare_bp is not None and pawn_bp is not None:
        sub_sys = get_subsystem("SubobjectDataSubsystem")
        scare_sphere = None
        if sub_sys is not None:
            handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(scare_bp))
            if handles:
                root_h = handles[0]
                ghost_sm = char_meshes.get("SM_Ghost_LinSuqiu")
                _, gmesh_comp = add_blueprint_component(
                    sub_sys, scare_bp, root_h, unreal.StaticMeshComponent, "GhostMesh"
                )
                if gmesh_comp is not None:
                    if ghost_sm is not None:
                        safe_set_prop(gmesh_comp, "static_mesh", ghost_sm)
                    safe_set_prop(gmesh_comp, "cast_shadow", True)
                    safe_set_prop(gmesh_comp, "generate_overlap_events", False)
                    if hasattr(unreal, "CollisionEnabled"):
                        gmesh_comp.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)

                _, scare_sphere = add_blueprint_component(
                    sub_sys, scare_bp, root_h, unreal.SphereComponent, "ScareTrigger"
                )
                if scare_sphere is not None:
                    safe_set_prop(scare_sphere, "relative_location", unreal.Vector(0.0, 0.0, 120.0))
                    safe_set_prop(scare_sphere, "sphere_radius", 480.0)
                    safe_set_prop(scare_sphere, "generate_overlap_events", True)
                    safe_set_prop(scare_sphere, "hidden_in_game", True)
                    if hasattr(scare_sphere, "set_collision_profile_name"):
                        scare_sphere.set_collision_profile_name("OverlapAllDynamic")

        geg = bel.find_event_graph(scare_bp)
        ged = bge.get_graph_editor(geg)
        t_bool = bel.get_basic_type_by_name("bool")
        t_actor = bel.get_object_reference_type(unreal.Actor)
        t_sound = bel.get_object_reference_type(unreal.SoundBase)
        ged.add_member_variable("bScareTriggered", t_bool, "false")
        ged.add_member_variable("TargetCorridorLight", t_actor, "")
        ged.add_member_variable("TargetMoonLight", t_actor, "")
        ged.add_member_variable("StingSound", t_sound, "")
        ged.add_member_variable("BreakerSound", t_sound, "")
        bel.set_blueprint_variable_instance_editable(scare_bp, "TargetCorridorLight", True)
        bel.set_blueprint_variable_instance_editable(scare_bp, "TargetMoonLight", True)
        bel.compile_blueprint(scare_bp)

        scare_cdo = unreal.get_default_object(scare_bp.generated_class())
        if audio_map.get("SFX_Horror_SubImpact") is not None:
            safe_set_prop(scare_cdo, "StingSound", audio_map["SFX_Horror_SubImpact"])
        if audio_map.get("SFX_Breaker_Throw") is not None:
            safe_set_prop(scare_cdo, "BreakerSound", audio_map["SFX_Breaker_Throw"])

        if scare_sphere is not None:
            n_gov = ged.add_component_bound_event_node(scare_sphere, "OnComponentBeginOverlap")
            n_gcp = bel.create_node_from_reference(geg, f"cast {pawn_cls_path}", unreal.Vector2D(260, 0))
            n_g_tr = ged.add_get_member_variable_node("bScareTriggered")
            n_not_tr = ged.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
            n_br_tr = ged.add_branch_node()
            n_set_tr = ged.add_set_member_variable_node("bScareTriggered")

            n_g_sting = ged.add_get_member_variable_node("StingSound")
            n_play_st = ged.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
            n_g_brk = ged.add_get_member_variable_node("BreakerSound")
            n_play_bk = ged.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")

            n_g_l1 = ged.add_get_member_variable_node("TargetCorridorLight")
            n_g_l2 = ged.add_get_member_variable_node("TargetMoonLight")
            n_hide_l1a = ged.add_call_function_node("/Script/Engine.Actor.SetActorHiddenInGame")
            n_hide_l2a = ged.add_call_function_node("/Script/Engine.Actor.SetActorHiddenInGame")
            n_d1 = ged.add_call_function_node("/Script/Engine.KismetSystemLibrary.Delay")
            n_g_mesh = ged.add_get_member_variable_node("GhostMesh")
            n_hide_gm = ged.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
            n_d2 = ged.add_call_function_node("/Script/Engine.KismetSystemLibrary.Delay")
            n_show_l1a = ged.add_call_function_node("/Script/Engine.Actor.SetActorHiddenInGame")
            n_d3 = ged.add_call_function_node("/Script/Engine.KismetSystemLibrary.Delay")
            n_hide_l1b = ged.add_call_function_node("/Script/Engine.Actor.SetActorHiddenInGame")
            n_d4 = ged.add_call_function_node("/Script/Engine.KismetSystemLibrary.Delay")
            n_show_l1b = ged.add_call_function_node("/Script/Engine.Actor.SetActorHiddenInGame")
            n_show_l2b = ged.add_call_function_node("/Script/Engine.Actor.SetActorHiddenInGame")
            n_set_sc_tid = ged.add_set_member_variable_node("ActiveToastId", pawn_cls_path)
            n_set_sc_ttm = ged.add_set_member_variable_node("ToastTimer", pawn_cls_path)

            _bp_wire(bel.find_then_pin(n_gov), bel.find_execute_pin(n_gcp), "ScareOv->Cast")
            _bp_wire(bel.find_output_pin(n_gov, "OtherActor"), bel.find_input_pin(n_gcp, "Object"), "Other->ScareCast")
            as_gp = _bp_cast_obj_pin(n_gcp)

            _bp_wire(bel.find_then_pin(n_gcp), bel.find_execute_pin(n_br_tr), "Cast->BrTr")
            _bp_wire(bel.find_result_pin(n_g_tr), bel.find_input_pin(n_not_tr, "A"), "Tr->Not")
            _bp_wire(bel.find_result_pin(n_not_tr), bel.find_condition_pin(n_br_tr), "Not->BrTr")
            _bp_wire(bel.find_then_pin(n_br_tr), bel.find_execute_pin(n_set_tr), "BrTr->SetTr")
            _bp_set_pin(n_set_tr, "bScareTriggered", "true")

            _bp_wire(bel.find_then_pin(n_set_tr), bel.find_execute_pin(n_play_st), "SetTr->Sting")
            _bp_wire(bel.find_result_pin(n_g_sting), bel.find_input_pin(n_play_st, "Sound"), "Sting->Play")
            _bp_set_pin(n_play_st, "VolumeMultiplier", "1.0")
            _bp_set_pin(n_play_st, "PitchMultiplier", "0.92")

            _bp_wire(bel.find_then_pin(n_play_st), bel.find_execute_pin(n_play_bk), "Sting->Brk")
            _bp_wire(bel.find_result_pin(n_g_brk), bel.find_input_pin(n_play_bk, "Sound"), "Brk->Play")
            _bp_set_pin(n_play_bk, "VolumeMultiplier", "0.85")

            _bp_wire(bel.find_then_pin(n_play_bk), bel.find_execute_pin(n_hide_l1a), "Brk->HideL1a")
            _bp_wire(bel.find_result_pin(n_g_l1), bel.find_self_pin(n_hide_l1a), "L1->HideL1a")
            _bp_set_pin(n_hide_l1a, "bNewHidden", "true")

            _bp_wire(bel.find_then_pin(n_hide_l1a), bel.find_execute_pin(n_hide_l2a), "HideL1a->HideL2a")
            _bp_wire(bel.find_result_pin(n_g_l2), bel.find_self_pin(n_hide_l2a), "L2->HideL2a")
            _bp_set_pin(n_hide_l2a, "bNewHidden", "true")

            _bp_wire(bel.find_then_pin(n_hide_l2a), bel.find_execute_pin(n_d1), "HideL2a->D1")
            _bp_set_pin(n_d1, "Duration", "0.16")

            _bp_wire(bel.find_then_pin(n_d1), bel.find_execute_pin(n_hide_gm), "D1->HideGhost")
            _bp_wire(bel.find_result_pin(n_g_mesh), bel.find_self_pin(n_hide_gm), "GMesh->HideGhost")
            _bp_set_pin(n_hide_gm, "bNewVisibility", "false")
            _bp_set_pin(n_hide_gm, "bPropagateToChildren", "true")

            _bp_wire(bel.find_then_pin(n_hide_gm), bel.find_execute_pin(n_d2), "HideGhost->D2")
            _bp_set_pin(n_d2, "Duration", "0.14")

            _bp_wire(bel.find_then_pin(n_d2), bel.find_execute_pin(n_show_l1a), "D2->ShowL1a")
            _bp_wire(bel.find_result_pin(n_g_l1), bel.find_self_pin(n_show_l1a), "L1->ShowL1a")
            _bp_set_pin(n_show_l1a, "bNewHidden", "false")

            _bp_wire(bel.find_then_pin(n_show_l1a), bel.find_execute_pin(n_d3), "ShowL1a->D3")
            _bp_set_pin(n_d3, "Duration", "0.08")

            _bp_wire(bel.find_then_pin(n_d3), bel.find_execute_pin(n_hide_l1b), "D3->HideL1b")
            _bp_wire(bel.find_result_pin(n_g_l1), bel.find_self_pin(n_hide_l1b), "L1->HideL1b")
            _bp_set_pin(n_hide_l1b, "bNewHidden", "true")

            _bp_wire(bel.find_then_pin(n_hide_l1b), bel.find_execute_pin(n_d4), "HideL1b->D4")
            _bp_set_pin(n_d4, "Duration", "0.12")

            _bp_wire(bel.find_then_pin(n_d4), bel.find_execute_pin(n_show_l1b), "D4->ShowL1b")
            _bp_wire(bel.find_result_pin(n_g_l1), bel.find_self_pin(n_show_l1b), "L1->ShowL1b")
            _bp_set_pin(n_show_l1b, "bNewHidden", "false")

            _bp_wire(bel.find_then_pin(n_show_l1b), bel.find_execute_pin(n_show_l2b), "ShowL1b->ShowL2b")
            _bp_wire(bel.find_result_pin(n_g_l2), bel.find_self_pin(n_show_l2b), "L2->ShowL2b")
            _bp_set_pin(n_show_l2b, "bNewHidden", "false")

            _bp_wire(bel.find_then_pin(n_show_l2b), bel.find_execute_pin(n_set_sc_tid), "ShowL2b->ScTid")
            _bp_wire(as_gp, bel.find_self_pin(n_set_sc_tid), "Pawn->ScTid")
            _bp_set_pin(n_set_sc_tid, "ActiveToastId", "10")
            _bp_wire(bel.find_then_pin(n_set_sc_tid), bel.find_execute_pin(n_set_sc_ttm), "ScTid->ScTtm")
            _bp_wire(as_gp, bel.find_self_pin(n_set_sc_ttm), "Pawn->ScTtm")
            _bp_set_pin(n_set_sc_ttm, "ToastTimer", "5.0")

            # Unlock 1F Lin Suqiu Ghost Archive entry in SG_XingfuliSave
            t_gi_gh, _f_gi_gh, as_gi_gh = build_game_framework._wire_cast_gi(
                geg, ged, bel, gi_cls_path, bel.find_then_pin(n_set_sc_ttm), "GhostUnlockGI", _fw_ctx()
            )
            n_ugh = ged.add_call_function_node(f"{gi_cls_path}.UnlockGhost1F")
            _bp_wire(t_gi_gh, bel.find_execute_pin(n_ugh), "Ghost->Unlock")
            _bp_wire(as_gi_gh, bel.find_self_pin(n_ugh), "GI->UnlockGhost")

        _bp_assert_clean_compile(scare_bp, "BP_LinSuqiuScare")
        asset_save_loaded(scare_bp, only_if_is_dirty=False)
        bps["scare"] = scare_bp

    # ------------------------------------------------------------------
    # 7. BP_StormLightning (14-22s Periodic Distant Double-Flash + Low Thunder Rumble)
    # ------------------------------------------------------------------
    storm_fac = unreal.BlueprintFactory()
    safe_set_prop(storm_fac, "parent_class", unreal.Actor)
    storm_bp = asset_tools.create_asset("BP_StormLightning", BP_DEST_DIR, unreal.Blueprint, storm_fac)
    if storm_bp is not None:
        sub_sys = get_subsystem("SubobjectDataSubsystem")
        if sub_sys is not None:
            handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(storm_bp))
            if handles:
                root_h = handles[0]
                _, s_spot = add_blueprint_component(
                    sub_sys, storm_bp, root_h, unreal.SpotLightComponent, "LightningWindowSpot"
                )
                if s_spot is not None:
                    if hasattr(unreal, "ComponentMobility"):
                        safe_set_prop(s_spot, "mobility", unreal.ComponentMobility.MOVABLE)
                    if hasattr(unreal, "LightUnits"):
                        safe_set_prop(s_spot, "intensity_units", unreal.LightUnits.CANDELAS)
                    safe_set_prop(s_spot, "intensity", 0.0)
                    safe_set_prop(s_spot, "use_temperature", False)
                    safe_set_prop(s_spot, "light_color", make_rgb_color(208, 232, 255))
                    safe_set_prop(s_spot, "inner_cone_angle", 20.0)
                    safe_set_prop(s_spot, "outer_cone_angle", 48.0)
                    safe_set_prop(s_spot, "attenuation_radius", 2800.0)
                    safe_set_prop(s_spot, "source_radius", 3.5)
                    safe_set_prop(s_spot, "cast_shadows", True)
                    safe_set_prop(s_spot, "volumetric_scattering_intensity", 5.5)

                _, s_pt = add_blueprint_component(
                    sub_sys, storm_bp, root_h, unreal.PointLightComponent, "LightningFacadePoint"
                )
                if s_pt is not None:
                    safe_set_prop(s_pt, "relative_location", unreal.Vector(140.0, 40.0, -60.0))
                    if hasattr(unreal, "ComponentMobility"):
                        safe_set_prop(s_pt, "mobility", unreal.ComponentMobility.MOVABLE)
                    if hasattr(unreal, "LightUnits"):
                        safe_set_prop(s_pt, "intensity_units", unreal.LightUnits.CANDELAS)
                    safe_set_prop(s_pt, "intensity", 0.0)
                    safe_set_prop(s_pt, "use_temperature", False)
                    safe_set_prop(s_pt, "light_color", make_rgb_color(184, 218, 255))
                    safe_set_prop(s_pt, "attenuation_radius", 1900.0)
                    safe_set_prop(s_pt, "source_radius", 24.0)
                    safe_set_prop(s_pt, "cast_shadows", False)
                    safe_set_prop(s_pt, "volumetric_scattering_intensity", 1.5)

        leg = bel.find_event_graph(storm_bp)
        led = bge.get_graph_editor(leg)
        t_sound = bel.get_object_reference_type(unreal.SoundBase)
        led.add_member_variable("ThunderSound", t_sound, "")
        bel.compile_blueprint(storm_bp)

        lcdo = unreal.get_default_object(storm_bp.generated_class())
        # Reuses existing verified RawAssets/Audio/SFX_Horror_SubImpact pitched down to 0.42 (ZERO synthesis!)
        if audio_map.get("SFX_Horror_SubImpact") is not None:
            safe_set_prop(lcdo, "ThunderSound", audio_map["SFX_Horror_SubImpact"])

        n_lbp = bel.create_entry_point(leg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, 0))
        n_rnd = led.add_call_function_node("/Script/Engine.KismetMathLibrary.RandomFloatInRange")
        _bp_set_pin(n_rnd, "Min", "14.0")
        _bp_set_pin(n_rnd, "Max", "22.0")
        n_ld0 = led.add_call_function_node("/Script/Engine.KismetSystemLibrary.Delay")
        _bp_wire(bel.find_then_pin(n_lbp), bel.find_execute_pin(n_ld0), "StormBP->Wait")
        _bp_wire(bel.find_result_pin(n_rnd), bel.find_input_pin(n_ld0, "Duration"), "Rnd->Wait")

        def _storm_pulse(prev_exec: Any, spot_i: str, pt_i: str, dur: str, tag: str) -> Any:
            ng1 = led.add_get_member_variable_node("LightningWindowSpot")
            ns1 = led.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
            ng2 = led.add_get_member_variable_node("LightningFacadePoint")
            ns2 = led.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
            nd = led.add_call_function_node("/Script/Engine.KismetSystemLibrary.Delay")
            _bp_wire(prev_exec, bel.find_execute_pin(ns1), f"{tag}->Sp")
            _bp_wire(bel.find_result_pin(ng1), bel.find_self_pin(ns1), f"{tag}.Sp")
            _bp_set_pin(ns1, "NewIntensity", spot_i)
            _bp_wire(bel.find_then_pin(ns1), bel.find_execute_pin(ns2), f"{tag}->Pt")
            _bp_wire(bel.find_result_pin(ng2), bel.find_self_pin(ns2), f"{tag}.Pt")
            _bp_set_pin(ns2, "NewIntensity", pt_i)
            _bp_wire(bel.find_then_pin(ns2), bel.find_execute_pin(nd), f"{tag}->D")
            _bp_set_pin(nd, "Duration", dur)
            return bel.find_then_pin(nd)

        cur_l = bel.find_then_pin(n_ld0)
        cur_l = _storm_pulse(cur_l, "1950.0", "1600.0", "0.07", "Flash1")
        cur_l = _storm_pulse(cur_l, "120.0", "90.0", "0.09", "Gap1")
        cur_l = _storm_pulse(cur_l, "2850.0", "2300.0", "0.11", "Flash2")
        cur_l = _storm_pulse(cur_l, "420.0", "320.0", "0.08", "Decay")
        cur_l = _storm_pulse(cur_l, "0.0", "0.0", "0.62", "OffLag")

        n_g_th = led.add_get_member_variable_node("ThunderSound")
        n_pl_th = led.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
        _bp_wire(cur_l, bel.find_execute_pin(n_pl_th), "Lag->Thunder")
        _bp_wire(bel.find_result_pin(n_g_th), bel.find_input_pin(n_pl_th, "Sound"), "Th->Play")
        _bp_set_pin(n_pl_th, "VolumeMultiplier", "0.56")
        _bp_set_pin(n_pl_th, "PitchMultiplier", "0.42")
        # Loop cleanly back to random wait Delay!
        _bp_wire(bel.find_then_pin(n_pl_th), bel.find_execute_pin(n_ld0), "Thunder->LoopWait")

        _bp_assert_clean_compile(storm_bp, "BP_StormLightning")
        asset_save_loaded(storm_bp, only_if_is_dirty=False)
        bps["storm_lightning"] = storm_bp

    # ------------------------------------------------------------------
    # 7b. PC_PTGameController (Live Settings + P/Esc Pause Menu)
    # ------------------------------------------------------------------
    pc_game_bp = build_game_framework.build_pt_game_controller(_fw_ctx(), bps, imported or {})
    if pc_game_bp is not None:
        bps["pc_game"] = pc_game_bp
    pc_game_cls_path = pc_game_bp.generated_class().get_path_name() if pc_game_bp else ""

    # ------------------------------------------------------------------
    # 8. BP_PTHorrorHUD (Crisp Chinese 1999 HUD Textures + Live Battery Bar + Red-Lamp Vignette + Pause/FPS)
    # ------------------------------------------------------------------
    hud_fac = unreal.BlueprintFactory()
    safe_set_prop(hud_fac, "parent_class", unreal.HUD)
    hud_bp = asset_tools.create_asset("BP_PTHorrorHUD", BP_DEST_DIR, unreal.Blueprint, hud_fac)
    if hud_bp is not None and pawn_bp is not None:
        heg = bel.find_event_graph(hud_bp)
        hed = bge.get_graph_editor(heg)
        t_tex = bel.get_object_reference_type(unreal.Texture2D)

        hud_var_map: List[Tuple[str, str]] = [
            ("RecBadgeTex", "rec_badge"),
            ("RuleCardTex", "rule_card"),
            ("RedBannerTex", "red_banner"),
            ("DeathCardTex", "death_card"),
            ("CompleteCardTex", "complete_card"),
            ("MeterTex_0", "meter_0"),
            ("MeterTex_1", "meter_1"),
            ("MeterTex_2", "meter_2"),
            ("MeterTex_3", "meter_3"),
        ]
        for n in range(5):
            hud_var_map.append((f"ProgTex_{n}", f"prog_{n}"))
        for pid in range(1, 6):
            hud_var_map.append((f"PromptTex_{pid}", f"prompt_{pid}"))
        for tid in range(1, 11):
            hud_var_map.append((f"ToastTex_{tid}", f"toast_{tid}"))

        for vname, _tkey in hud_var_map:
            hed.add_member_variable(vname, t_tex, "")
        hed.add_member_variable("PausePanelTex", t_tex, "")
        pause_set_vars = build_game_framework.add_settings_hud_texture_vars(hed, bel)
        bel.compile_blueprint(hud_bp)

        hud_cdo = unreal.get_default_object(hud_bp.generated_class())
        tex_src = hud_texs or {}
        for vname, tkey in hud_var_map:
            if tex_src.get(tkey) is not None:
                safe_set_prop(hud_cdo, vname, tex_src[tkey])
        mtex_src = menu_texs or {}
        if mtex_src.get("pause_panel") is not None:
            safe_set_prop(hud_cdo, "PausePanelTex", mtex_src["pause_panel"])
        for vname, tkey in pause_set_vars:
            if mtex_src.get(tkey) is not None:
                safe_set_prop(hud_cdo, vname, mtex_src[tkey])

        n_draw = bel.create_entry_point(heg, "entry self.ReceiveDrawHUD", unreal.Vector2D(0, 0))
        n_fx = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Conv_IntToDouble")
        n_fy = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Conv_IntToDouble")
        _bp_wire(bel.find_output_pin(n_draw, "SizeX"), bel.find_input_pin(n_fx, "InInt"), "SX->Dbl")
        _bp_wire(bel.find_output_pin(n_draw, "SizeY"), bel.find_input_pin(n_fy, "InInt"), "SY->Dbl")
        fx_pin = bel.find_result_pin(n_fx)
        fy_pin = bel.find_result_pin(n_fy)

        n_hx = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        n_hy = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        _bp_wire(fx_pin, bel.find_input_pin(n_hx, "A"), "FX->HX")
        _bp_set_pin(n_hx, "B", "0.5")
        _bp_wire(fy_pin, bel.find_input_pin(n_hy, "A"), "FY->HY")
        _bp_set_pin(n_hy, "B", "0.5")
        hx_pin = bel.find_result_pin(n_hx)
        hy_pin = bel.find_result_pin(n_hy)

        # 8a) Top-left REC · 1F 幸福里404 badge
        n_d_rec = _bp_hud_draw_tex(hed, bel, "RecBadgeTex", "24.0", "20.0", "424.0", "80.0", "(R=1.0,G=1.0,B=1.0,A=0.93)")
        _bp_wire(bel.find_then_pin(n_draw), bel.find_execute_pin(n_d_rec), "DrawHUD->RecBadge")

        # 8b) Center 3x3 bone-white dot
        n_dot_x = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        n_dot_y = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        _bp_wire(hx_pin, bel.find_input_pin(n_dot_x, "A"), "HX->DotX")
        _bp_set_pin(n_dot_x, "B", "1.5")
        _bp_wire(hy_pin, bel.find_input_pin(n_dot_y, "A"), "HY->DotY")
        _bp_set_pin(n_dot_y, "B", "1.5")
        n_d_dot = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
        _bp_wire(bel.find_then_pin(n_d_rec), bel.find_execute_pin(n_d_dot), "Rec->Dot")
        _bp_wire(bel.find_result_pin(n_dot_x), bel.find_input_pin(n_d_dot, "ScreenX"), "DotX")
        _bp_wire(bel.find_result_pin(n_dot_y), bel.find_input_pin(n_d_dot, "ScreenY"), "DotY")
        _bp_set_pin(n_d_dot, "ScreenW", "3.0")
        _bp_set_pin(n_d_dot, "ScreenH", "3.0")
        _bp_set_pin(n_d_dot, "RectColor", "(R=0.92,G=0.90,B=0.84,A=0.72)")

        # 8c) Cast Owning Pawn -> BP_PTPlayerPawn
        n_own = hed.add_call_function_node("/Script/Engine.HUD.GetOwningPawn")
        n_hcp = bel.create_node_from_reference(heg, f"cast {pawn_cls_path}", unreal.Vector2D(520, 0))
        _bp_wire(bel.find_then_pin(n_d_dot), bel.find_execute_pin(n_hcp), "Dot->CastPawn")
        _bp_wire(bel.find_result_pin(n_own), bel.find_input_pin(n_hcp, "Object"), "Own->Cast")
        as_hp = _bp_cast_obj_pin(n_hcp)

        # 8d) Top-right Progress Strip (0/4 .. 4/4) + Live Flashlight Battery Fill Bar
        n_px = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        _bp_wire(fx_pin, bel.find_input_pin(n_px, "A"), "FX->ProgX")
        _bp_set_pin(n_px, "B", "364.0")
        n_gp_mc = hed.add_get_member_variable_node("MetersChecked", pawn_cls_path)
        _bp_wire(as_hp, bel.find_self_pin(n_gp_mc), "P->MC")
        cur_execs = _bp_hud_draw_by_int_id(
            hed,
            bel,
            [bel.find_then_pin(n_hcp)],
            bel.find_result_pin(n_gp_mc),
            [(i, f"ProgTex_{i}") for i in range(5)],
            bel.find_result_pin(n_px),
            "20.0",
            "340.0",
            "84.0",
            tint="(R=1.0,G=1.0,B=1.0,A=0.94)",
            tag="Prog",
        )

        # Live Flashlight Battery gauge inside the top-right progress trough
        n_gp_bat = hed.add_get_member_variable_node("FlashlightBattery", pawn_cls_path)
        _bp_wire(as_hp, bel.find_self_pin(n_gp_bat), "P->Bat")
        n_bx = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        _bp_wire(fx_pin, bel.find_input_pin(n_bx, "A"), "FX->BatX")
        _bp_set_pin(n_bx, "B", "288.0")
        n_bw = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        _bp_wire(bel.find_result_pin(n_gp_bat), bel.find_input_pin(n_bw, "A"), "Bat->W")
        _bp_set_pin(n_bw, "B", "2.44")
        n_bat_lo = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Less_DoubleDouble")
        _bp_wire(bel.find_result_pin(n_gp_bat), bel.find_input_pin(n_bat_lo, "A"), "Bat->Lo")
        _bp_set_pin(n_bat_lo, "B", "15.0")
        n_br_blo = hed.add_branch_node()
        _bp_wire_all(cur_execs, bel.find_execute_pin(n_br_blo), "Prog->BatBar")
        _bp_wire(bel.find_result_pin(n_bat_lo), bel.find_condition_pin(n_br_blo), "Lo->BatBar")
        n_bbar_r = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
        n_bbar_g = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
        for bnode, bcol, br_pin in (
            (n_bbar_r, "(R=0.94,G=0.18,B=0.16,A=0.92)", bel.find_then_pin(n_br_blo)),
            (n_bbar_g, "(R=0.86,G=0.74,B=0.42,A=0.90)", bel.find_else_pin(n_br_blo)),
        ):
            _bp_wire(br_pin, bel.find_execute_pin(bnode), "BatBar->Draw")
            _bp_wire(bel.find_result_pin(n_bx), bel.find_input_pin(bnode, "ScreenX"), "BX")
            _bp_set_pin(bnode, "ScreenY", "79.0")
            _bp_wire(bel.find_result_pin(n_bw), bel.find_input_pin(bnode, "ScreenW"), "BW")
            _bp_set_pin(bnode, "ScreenH", "11.0")
            _bp_set_pin(bnode, "RectColor", bcol)
        cur_execs = [bel.find_then_pin(n_bbar_r), bel.find_then_pin(n_bbar_g)]

        # 8e) Conditional Red-Lamp Taboo Crimson Vignette Strips + Warning Banner
        n_gp_rl = hed.add_get_member_variable_node("bRedLampActive", pawn_cls_path)
        _bp_wire(as_hp, bel.find_self_pin(n_gp_rl), "P->RL")
        n_br_rlv = hed.add_branch_node()
        _bp_wire_all(cur_execs, bel.find_execute_pin(n_br_rlv), "Bat->RLV")
        _bp_wire(bel.find_result_pin(n_gp_rl), bel.find_condition_pin(n_br_rlv), "RL->RLV")

        # 4 subtle blood-red edge strips + top-center RedBannerTex
        n_rb_x = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        _bp_wire(hx_pin, bel.find_input_pin(n_rb_x, "A"), "HX->RBX")
        _bp_set_pin(n_rb_x, "B", "320.0")
        n_rx_r = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        _bp_wire(fx_pin, bel.find_input_pin(n_rx_r, "A"), "FX->RxR")
        _bp_set_pin(n_rx_r, "B", "16.0")
        n_ry_b = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        _bp_wire(fy_pin, bel.find_input_pin(n_ry_b, "A"), "FY->RyB")
        _bp_set_pin(n_ry_b, "B", "16.0")
        rl_col = "(R=0.72,G=0.05,B=0.05,A=0.42)"
        rl_prev = bel.find_then_pin(n_br_rlv)
        for sx_v, sy_v, sw_v, sh_v in (
            ("0.0", "0.0", fx_pin, "16.0"),
            ("0.0", bel.find_result_pin(n_ry_b), fx_pin, "16.0"),
            ("0.0", "0.0", "16.0", fy_pin),
            (bel.find_result_pin(n_rx_r), "0.0", "16.0", fy_pin),
        ):
            ndv = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
            _bp_wire(rl_prev, bel.find_execute_pin(ndv), "RLVig->Rect")
            if isinstance(sx_v, str):
                _bp_set_pin(ndv, "ScreenX", sx_v)
            else:
                _bp_wire(sx_v, bel.find_input_pin(ndv, "ScreenX"), "VigSX")
            if isinstance(sy_v, str):
                _bp_set_pin(ndv, "ScreenY", sy_v)
            else:
                _bp_wire(sy_v, bel.find_input_pin(ndv, "ScreenY"), "VigSY")
            if isinstance(sw_v, str):
                _bp_set_pin(ndv, "ScreenW", sw_v)
            else:
                _bp_wire(sw_v, bel.find_input_pin(ndv, "ScreenW"), "VigSW")
            if isinstance(sh_v, str):
                _bp_set_pin(ndv, "ScreenH", sh_v)
            else:
                _bp_wire(sh_v, bel.find_input_pin(ndv, "ScreenH"), "VigSH")
            _bp_set_pin(ndv, "RectColor", rl_col)
            rl_prev = bel.find_then_pin(ndv)
        n_d_rb = _bp_hud_draw_tex(hed, bel, "RedBannerTex", bel.find_result_pin(n_rb_x), "112.0", "640.0", "78.0", "(R=1.0,G=1.0,B=1.0,A=0.96)")
        _bp_wire(rl_prev, bel.find_execute_pin(n_d_rb), "Vig->RBan")
        cur_execs = [bel.find_then_pin(n_d_rb), bel.find_else_pin(n_br_rlv)]

        # 8f) Conditional 4-Meter Inspection Card (mid-left so corridor & Lin Suqiu stay visible!)
        n_gp_mi = hed.add_get_member_variable_node("bInspectingMeter", pawn_cls_path)
        _bp_wire(as_hp, bel.find_self_pin(n_gp_mi), "P->Insp")
        n_br_mi = hed.add_branch_node()
        _bp_wire_all(cur_execs, bel.find_execute_pin(n_br_mi), "RL->BrInsp")
        _bp_wire(bel.find_result_pin(n_gp_mi), bel.find_condition_pin(n_br_mi), "Insp->Br")
        n_my = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        _bp_wire(hy_pin, bel.find_input_pin(n_my, "A"), "HY->MY")
        _bp_set_pin(n_my, "B", "162.0")
        n_gp_cmi = hed.add_get_member_variable_node("CurrentMeterIndex", pawn_cls_path)
        _bp_wire(as_hp, bel.find_self_pin(n_gp_cmi), "P->CMI")
        mi_outs = _bp_hud_draw_by_int_id(
            hed,
            bel,
            [bel.find_then_pin(n_br_mi)],
            bel.find_result_pin(n_gp_cmi),
            [(i, f"MeterTex_{i}") for i in range(4)],
            "26.0",
            bel.find_result_pin(n_my),
            "454.0",
            "322.0",
            tint="(R=1.0,G=1.0,B=1.0,A=0.96)",
            tag="MeterCard",
        )
        cur_execs = mi_outs + [bel.find_else_pin(n_br_mi)]

        # 8g) Conditional Crisp Chinese [E] Context Prompt (IDs 1..5)
        n_pr_x = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        n_pr_y = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        _bp_wire(hx_pin, bel.find_input_pin(n_pr_x, "A"), "HX->PrX")
        _bp_set_pin(n_pr_x, "B", "190.0")
        _bp_wire(fy_pin, bel.find_input_pin(n_pr_y, "A"), "FY->PrY")
        _bp_set_pin(n_pr_y, "B", "0.74")
        n_gp_pid = hed.add_get_member_variable_node("ActivePromptId", pawn_cls_path)
        _bp_wire(as_hp, bel.find_self_pin(n_gp_pid), "P->PID")
        cur_execs = _bp_hud_draw_by_int_id(
            hed,
            bel,
            cur_execs,
            bel.find_result_pin(n_gp_pid),
            [(i, f"PromptTex_{i}") for i in range(1, 6)],
            bel.find_result_pin(n_pr_x),
            bel.find_result_pin(n_pr_y),
            "380.0",
            "48.0",
            tint="(R=1.0,G=1.0,B=1.0,A=0.95)",
            tag="Prompt",
        )

        # 8h) Conditional Crisp Chinese Feedback Toast (IDs 1..10)
        n_ts_x = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        n_ts_y = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        _bp_wire(hx_pin, bel.find_input_pin(n_ts_x, "A"), "HX->TsX")
        _bp_set_pin(n_ts_x, "B", "310.0")
        _bp_wire(fy_pin, bel.find_input_pin(n_ts_y, "A"), "FY->TsY")
        _bp_set_pin(n_ts_y, "B", "0.84")
        n_gp_tid = hed.add_get_member_variable_node("ActiveToastId", pawn_cls_path)
        _bp_wire(as_hp, bel.find_self_pin(n_gp_tid), "P->TID")
        cur_execs = _bp_hud_draw_by_int_id(
            hed,
            bel,
            cur_execs,
            bel.find_result_pin(n_gp_tid),
            [(i, f"ToastTex_{i}") for i in range(1, 11)],
            bel.find_result_pin(n_ts_x),
            bel.find_result_pin(n_ts_y),
            "620.0",
            "62.0",
            tint="(R=1.0,G=1.0,B=1.0,A=0.96)",
            tag="Toast",
        )

        # 8i) Conditional [Tab] 1999 Rule Reference Card
        n_gp_rlc = hed.add_get_member_variable_node("bShowRules", pawn_cls_path)
        _bp_wire(as_hp, bel.find_self_pin(n_gp_rlc), "P->Rules")
        n_br_rlc = hed.add_branch_node()
        _bp_wire_all(cur_execs, bel.find_execute_pin(n_br_rlc), "Toast->Rules")
        _bp_wire(bel.find_result_pin(n_gp_rlc), bel.find_condition_pin(n_br_rlc), "Rules->Br")
        n_rl_x = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        n_rl_y = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        _bp_wire(hx_pin, bel.find_input_pin(n_rl_x, "A"), "HX->RlX")
        _bp_set_pin(n_rl_x, "B", "340.0")
        _bp_wire(hy_pin, bel.find_input_pin(n_rl_y, "A"), "HY->RlY")
        _bp_set_pin(n_rl_y, "B", "242.0")
        n_d_rl = _bp_hud_draw_tex(hed, bel, "RuleCardTex", bel.find_result_pin(n_rl_x), bel.find_result_pin(n_rl_y), "680.0", "484.0", "(R=1.0,G=1.0,B=1.0,A=0.97)")
        _bp_wire(bel.find_then_pin(n_br_rlc), bel.find_execute_pin(n_d_rl), "RulesT->Draw")
        cur_execs = [bel.find_then_pin(n_d_rl), bel.find_else_pin(n_br_rlc)]

        # 8j) Conditional Rule Violation / Death Review Overlay (bRuleFailed)
        n_gp_df = hed.add_get_member_variable_node("bRuleFailed", pawn_cls_path)
        _bp_wire(as_hp, bel.find_self_pin(n_gp_df), "P->Fail")
        n_br_df = hed.add_branch_node()
        _bp_wire_all(cur_execs, bel.find_execute_pin(n_br_df), "Rules->Fail")
        _bp_wire(bel.find_result_pin(n_gp_df), bel.find_condition_pin(n_br_df), "Fail->Br")
        n_dc_bg = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
        _bp_wire(bel.find_then_pin(n_br_df), bel.find_execute_pin(n_dc_bg), "FailT->Bg")
        _bp_set_pin(n_dc_bg, "ScreenX", "0.0")
        _bp_set_pin(n_dc_bg, "ScreenY", "0.0")
        _bp_wire(fx_pin, bel.find_input_pin(n_dc_bg, "ScreenW"), "FX->BgW")
        _bp_wire(fy_pin, bel.find_input_pin(n_dc_bg, "ScreenH"), "FY->BgH")
        _bp_set_pin(n_dc_bg, "RectColor", "(R=0.08,G=0.01,B=0.01,A=0.72)")
        n_ov_x = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        n_ov_y = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        _bp_wire(hx_pin, bel.find_input_pin(n_ov_x, "A"), "HX->OvX")
        _bp_set_pin(n_ov_x, "B", "360.0")
        _bp_wire(hy_pin, bel.find_input_pin(n_ov_y, "A"), "HY->OvY")
        _bp_set_pin(n_ov_y, "B", "205.0")
        n_d_dc = _bp_hud_draw_tex(hed, bel, "DeathCardTex", bel.find_result_pin(n_ov_x), bel.find_result_pin(n_ov_y), "720.0", "410.0", "(R=1.0,G=1.0,B=1.0,A=0.98)")
        _bp_wire(bel.find_then_pin(n_dc_bg), bel.find_execute_pin(n_d_dc), "Bg->DeathCard")
        cur_execs = [bel.find_then_pin(n_d_dc), bel.find_else_pin(n_br_df)]

        # 8k) Conditional 1F Patrol Complete Overlay (bPatrolComplete)
        n_gp_cp = hed.add_get_member_variable_node("bPatrolComplete", pawn_cls_path)
        _bp_wire(as_hp, bel.find_self_pin(n_gp_cp), "P->Comp")
        n_br_cp = hed.add_branch_node()
        _bp_wire_all(cur_execs, bel.find_execute_pin(n_br_cp), "Fail->Comp")
        _bp_wire(bel.find_result_pin(n_gp_cp), bel.find_condition_pin(n_br_cp), "Comp->Br")
        n_cc_bg = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
        _bp_wire(bel.find_then_pin(n_br_cp), bel.find_execute_pin(n_cc_bg), "CompT->Bg")
        _bp_set_pin(n_cc_bg, "ScreenX", "0.0")
        _bp_set_pin(n_cc_bg, "ScreenY", "0.0")
        _bp_wire(fx_pin, bel.find_input_pin(n_cc_bg, "ScreenW"), "FX->CBgW")
        _bp_wire(fy_pin, bel.find_input_pin(n_cc_bg, "ScreenH"), "FY->CBgH")
        _bp_set_pin(n_cc_bg, "RectColor", "(R=0.02,G=0.04,B=0.03,A=0.68)")
        n_d_cc = _bp_hud_draw_tex(hed, bel, "CompleteCardTex", bel.find_result_pin(n_ov_x), bel.find_result_pin(n_ov_y), "720.0", "410.0", "(R=1.0,G=1.0,B=1.0,A=0.98)")
        _bp_wire(bel.find_then_pin(n_cc_bg), bel.find_execute_pin(n_d_cc), "CBg->CompCard")

        # 8l) Top-right FPS readout (when ShowFPS) + In-Game Pause & Settings Overlay
        if pc_game_cls_path:
            build_game_framework.wire_ingame_hud_fps_and_pause(
                _fw_ctx(),
                heg,
                hed,
                bel,
                [bel.find_then_pin(n_d_cc), bel.find_else_pin(n_br_cp)],
                as_hp,
                fx_pin,
                fy_pin,
                pawn_cls_path,
                pc_game_cls_path,
                gi_cls_path,
                sg_cls_path,
            )

        _bp_assert_clean_compile(hud_bp, "BP_PTHorrorHUD")
        asset_save_loaded(hud_bp, only_if_is_dirty=False)
        bps["hud"] = hud_bp

    # ------------------------------------------------------------------
    # 9. BP_CaptureViewmodelRig (Shot 1 & 5 MPFB2 hands + warm bounce; auto-hides on PIE BeginPlay!)
    # ------------------------------------------------------------------
    rig_bp = None
    rig_path = f"{BP_DEST_DIR}/BP_CaptureViewmodelRig"
    if asset_exists(rig_path):
        rig_bp = asset_load(rig_path)
        if rig_bp is not None:
            _bp_assert_clean_compile(rig_bp, "BP_CaptureViewmodelRig")
            bps["capture_rig"] = rig_bp
    if rig_bp is None:
        rig_fac = unreal.BlueprintFactory()
        safe_set_prop(rig_fac, "parent_class", unreal.Actor)
        rig_bp = asset_tools.create_asset("BP_CaptureViewmodelRig", BP_DEST_DIR, unreal.Blueprint, rig_fac)
        if rig_bp is not None:
            sub_sys = get_subsystem("SubobjectDataSubsystem")
            if sub_sys is not None:
                handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(rig_bp))
                if handles:
                    root_h = handles[0]
                    fp_sm = char_meshes.get("SM_FP_Hands_Flashlight")
                    _, vm_mesh = add_blueprint_component(
                        sub_sys, rig_bp, root_h, unreal.StaticMeshComponent, "ViewmodelHands"
                    )
                    if vm_mesh is not None:
                        if fp_sm is not None:
                            safe_set_prop(vm_mesh, "static_mesh", fp_sm)
                        safe_set_prop(
                            vm_mesh,
                            "relative_location",
                            unreal.Vector(float(fp_offset[0]), float(fp_offset[1]), float(fp_offset[2])),
                        )
                        safe_set_prop(
                            vm_mesh,
                            "relative_rotation",
                            unreal.Rotator(roll=float(fp_rot[2]), pitch=float(fp_rot[0]), yaw=float(fp_rot[1])),
                        )
                        safe_set_prop(vm_mesh, "cast_shadow", False)
                        safe_set_prop(vm_mesh, "generate_overlap_events", False)
                        if hasattr(unreal, "CollisionEnabled"):
                            vm_mesh.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)

                    _, vm_light = add_blueprint_component(
                        sub_sys, rig_bp, root_h, unreal.PointLightComponent, "HandBounceLight"
                    )
                    if vm_light is not None:
                        safe_set_prop(vm_light, "relative_location", unreal.Vector(46.0, 8.0, 2.0))
                        if hasattr(unreal, "LightUnits"):
                            safe_set_prop(vm_light, "intensity_units", unreal.LightUnits.CANDELAS)
                        safe_set_prop(vm_light, "intensity", 0.28)
                        safe_set_prop(vm_light, "use_temperature", True)
                        safe_set_prop(vm_light, "temperature", 3250.0)
                        safe_set_prop(vm_light, "light_color", make_rgb_color(255, 218, 174))
                        safe_set_prop(vm_light, "attenuation_radius", 68.0)
                        safe_set_prop(vm_light, "source_radius", 11.0)
                        safe_set_prop(vm_light, "cast_shadows", False)
                        safe_set_prop(vm_light, "volumetric_scattering_intensity", 0.0)

            reg = bel.find_event_graph(rig_bp)
            red = bge.get_graph_editor(reg)
            bel.compile_blueprint(rig_bp)
            n_bp = bel.create_entry_point(reg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, 0))
            n_hd = red.add_call_function_node("/Script/Engine.Actor.SetActorHiddenInGame")
            n_gl = red.add_get_member_variable_node("HandBounceLight")
            n_vl = red.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
            _bp_wire(bel.find_then_pin(n_bp), bel.find_execute_pin(n_hd), "RigBP->Hide")
            _bp_set_pin(n_hd, "bNewHidden", "true")
            _bp_wire(bel.find_then_pin(n_hd), bel.find_execute_pin(n_vl), "RigHide->OffLight")
            _bp_wire(bel.find_result_pin(n_gl), bel.find_self_pin(n_vl), "Bounce->OffLight")
            _bp_set_pin(n_vl, "bNewVisibility", "false")

            _bp_assert_clean_compile(rig_bp, "BP_CaptureViewmodelRig")
            asset_save_loaded(rig_bp, only_if_is_dirty=False)
            bps["capture_rig"] = rig_bp

    # ------------------------------------------------------------------
    # 10. GM_PTDemo (binds BP_PTPlayerPawn + BP_PTHorrorHUD)
    # ------------------------------------------------------------------
    gm_factory = unreal.BlueprintFactory()
    safe_set_prop(gm_factory, "parent_class", unreal.GameModeBase)
    gm_bp = asset_tools.create_asset("GM_PTDemo", BP_DEST_DIR, unreal.Blueprint, gm_factory)
    if gm_bp is not None and pawn_bp is not None:
        gm_cdo = unreal.get_default_object(gm_bp.generated_class())
        safe_set_prop(gm_cdo, "default_pawn_class", pawn_bp.generated_class())
        if pc_game_bp is not None:
            safe_set_prop(gm_cdo, "player_controller_class", pc_game_bp.generated_class())
        if hud_bp is not None:
            safe_set_prop(gm_cdo, "hud_class", hud_bp.generated_class())
        _bp_assert_clean_compile(gm_bp, "GM_PTDemo")
        asset_save_loaded(gm_bp, only_if_is_dirty=False)
        bps["gamemode"] = gm_bp

    # ------------------------------------------------------------------
    # 11. BP_FlickerLamp (dynamic runtime dying-fluorescent flicker + spatial 50Hz buzz)
    # ------------------------------------------------------------------
    flicker_factory = unreal.BlueprintFactory()
    safe_set_prop(flicker_factory, "parent_class", unreal.Actor)
    flicker_bp = asset_tools.create_asset("BP_FlickerLamp", BP_DEST_DIR, unreal.Blueprint, flicker_factory)
    if flicker_bp is not None:
        sub_sys = get_subsystem("SubobjectDataSubsystem")
        if sub_sys is not None and hasattr(sub_sys, "k2_gather_subobject_data_for_blueprint"):
            handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(flicker_bp))
            if handles:
                root_handle = handles[0]
                light_handle, light_obj = add_blueprint_component(
                    sub_sys, flicker_bp, root_handle, unreal.PointLightComponent, "FlickerLight"
                )
                if light_obj is not None:
                    if hasattr(unreal, "ComponentMobility"):
                        safe_set_prop(light_obj, "mobility", unreal.ComponentMobility.MOVABLE)
                    if hasattr(unreal, "LightUnits"):
                        safe_set_prop(light_obj, "intensity_units", unreal.LightUnits.CANDELAS)
                    safe_set_prop(light_obj, "intensity", 42.0)
                    safe_set_prop(light_obj, "use_temperature", True)
                    safe_set_prop(light_obj, "temperature", 4700.0)
                    safe_set_prop(light_obj, "light_color", make_rgb_color(232, 248, 238))
                    safe_set_prop(light_obj, "attenuation_radius", 460.0)
                    safe_set_prop(light_obj, "source_radius", 6.0)
                    safe_set_prop(light_obj, "soft_source_radius", 10.0)
                    safe_set_prop(light_obj, "cast_shadows", True)
                    safe_set_prop(light_obj, "volumetric_scattering_intensity", 1.8)
                    lf_mat = masters.get("flicker_lf") if masters else None
                    if lf_mat is not None:
                        safe_set_prop(light_obj, "light_function_material", lf_mat)

                _, aud_obj = add_blueprint_component(
                    sub_sys, flicker_bp, light_handle or root_handle, unreal.AudioComponent, "BallastBuzzAudio"
                )
                if aud_obj is not None:
                    hum_wav = audio_map.get("AMB_FluorescentHum_Loop")
                    if hum_wav is not None:
                        safe_set_prop(aud_obj, "sound", hum_wav)
                    audio_mix_director.configure_flicker_lamp_audio(
                        _fw_ctx(), aud_obj, (imported or {}).get("audio_mix")
                    )

        _bp_assert_clean_compile(flicker_bp, "BP_FlickerLamp")
        asset_save_loaded(flicker_bp, only_if_is_dirty=False)
        bps["flicker"] = flicker_bp

    # ------------------------------------------------------------------
    # 12. Main Menu Blueprints (PC_MainMenu, HUD_MainMenu, GM_MainMenu)
    # ------------------------------------------------------------------
    menu_bps = build_game_framework.build_main_menu_blueprints(
        _fw_ctx(), bps, imported or {}, menu_texs or {}
    )
    bps.update(menu_bps)

    return bps


# ---------------------------------------------------------------------------
# Stage 4: Level Assembly (/Game/Maps/L_1F_PTDemo)
# ---------------------------------------------------------------------------
def spawn_actor(
    actor_class: Any,
    location: Tuple[float, float, float],
    rotation: Any = None,
    label: str = "",
    folder: str = "",
) -> Any:
    loc_vec = unreal.Vector(float(location[0]), float(location[1]), float(location[2]))
    rot = rotation if rotation is not None else unreal.Rotator(roll=0.0, pitch=0.0, yaw=0.0)

    actor_sub = get_subsystem("EditorActorSubsystem")
    actor = None
    if actor_sub is not None and hasattr(actor_sub, "spawn_actor_from_class"):
        actor = actor_sub.spawn_actor_from_class(actor_class, loc_vec, rot)
    else:
        ell = getattr(unreal, "EditorLevelLibrary", None)
        if ell is not None and hasattr(ell, "spawn_actor_from_class"):
            actor = ell.spawn_actor_from_class(actor_class, loc_vec, rot)

    if actor is not None:
        if label:
            actor.set_actor_label(label)
        if folder and hasattr(actor, "set_folder_path"):
            try:
                actor.set_folder_path(folder)
            except Exception:
                pass
    return actor


def spawn_corridor_architecture(
    mesh_manifest: Dict[str, Any],
    meshes: Dict[str, Any],
    mi_lookup: Optional[Dict[str, Any]] = None,
) -> int:
    layout = mesh_manifest.get("corridor_layout_ue5_cm", [])
    spawned = 0
    for item in layout:
        mesh_id = item["mesh"]
        sm = meshes.get(mesh_id)
        if sm is None:
            log_warn(f"Missing StaticMesh '{mesh_id}' for layout instance '{item.get('id')}'")
            continue
        loc = list(item["location_cm"])
        rot_deg = item["rotation_deg"]
        scale_xyz = (1.0, 1.0, 1.0)
        # Embed chamfered L-corner outer pillar cleanly into both window & east wing wall to seal light slit
        if item["id"] == "Pillar_Turn_OuterSouth":
            loc = [1582.0, 128.0, 0.0]
            scale_xyz = (1.08, 1.08, 1.0)
        # mesh_manifest rotation_deg is [roll_x, pitch_y, yaw_z]
        rot = unreal.Rotator(
            roll=float(rot_deg[0]),
            pitch=float(rot_deg[1]),
            yaw=float(rot_deg[2]),
        )
        folder = "01_Exterior" if "Exterior" in item["id"] else "01_Architecture"
        actor = spawn_actor(unreal.StaticMeshActor, (loc[0], loc[1], loc[2]), rot, item["id"], folder)
        if actor is not None:
            smc = safe_get_prop(actor, "static_mesh_component")
            if smc is not None:
                smc.set_static_mesh(sm)
                if hasattr(unreal, "ComponentMobility"):
                    safe_set_prop(smc, "mobility", unreal.ComponentMobility.STATIC)
                # Asymmetric broken-corridor ceiling bulb state per bay (dead / warm sodium / dying flicker)
                override_key = CEILING_BULB_OVERRIDES.get(item["id"])
                if override_key and mi_lookup and mi_lookup.get(override_key) is not None:
                    static_mats = list(safe_get_prop(sm, "static_materials") or [])
                    for s_idx, sm_slot in enumerate(static_mats):
                        s_name = str(safe_get_prop(sm_slot, "material_slot_name", "") or "")
                        if "Emissive_Bulb" in s_name:
                            smc.set_material(s_idx, mi_lookup[override_key])
                            break
            if scale_xyz != (1.0, 1.0, 1.0):
                actor.set_actor_scale3d(unreal.Vector(*scale_xyz))
            spawned += 1

    # Structural light-seal backers (completely eliminate corner & L-turn ceiling sky-leak cracks)
    cube_mesh = asset_load("/Engine/BasicShapes/Cube")
    if cube_mesh is not None:
        seals = [
            # Outer-south L-corner vertical backing behind Window_East_End / Pillar_Turn_OuterSouth / Wall_Wing_E1
            (
                "Seal_Corner_OuterSouth",
                (1606.0, 148.0, 155.0),
                (0.36, 0.42, 3.20),
                "MI_Concrete_StructuralDamp",
            ),
            # Opaque ceiling slab cap directly above Ceil_Main_5 / Ceil_Wing_1 / Pillar_Turn_Inner seam
            (
                "Seal_Ceiling_LTurnCap",
                (1445.0, 144.0, 320.0),
                (4.00, 1.40, 0.24),
                "MI_Ceiling_ConcreteMold",
            ),
            # Unit gate jamb vertical light-seals (eliminate hairline rear streetlamp slivers along gate edges)
            (
                "Seal_UnitGate_NorthJamb",
                (-12.0, -118.0, 155.0),
                (0.28, 0.30, 3.16),
                "MI_Concrete_StructuralDamp",
            ),
            (
                "Seal_UnitGate_SouthJamb",
                (-12.0, 118.0, 155.0),
                (0.28, 0.30, 3.16),
                "MI_Concrete_StructuralDamp",
            ),
            (
                "Seal_UnitGate_InnerGapN",
                (-6.0, -93.0, 155.0),
                (0.08, 0.08, 2.50),
                "MI_Metal_GreenPaintedRust",
            ),
            (
                "Seal_UnitGate_InnerGapS",
                (-6.0, 93.0, 155.0),
                (0.08, 0.08, 2.50),
                "MI_Metal_GreenPaintedRust",
            ),
        ]
        for s_label, s_loc, s_scale, s_mat_key in seals:
            s_act = spawn_actor(unreal.StaticMeshActor, s_loc, label=s_label, folder="01_Architecture")
            if s_act is not None:
                smc = safe_get_prop(s_act, "static_mesh_component")
                if smc is not None:
                    smc.set_static_mesh(cube_mesh)
                    if mi_lookup and mi_lookup.get(s_mat_key) is not None:
                        smc.set_material(0, mi_lookup[s_mat_key])
                    if hasattr(unreal, "ComponentMobility"):
                        safe_set_prop(smc, "mobility", unreal.ComponentMobility.STATIC)
                s_act.set_actor_scale3d(unreal.Vector(*s_scale))

    log_info(f"Spawned {spawned}/{len(layout)} architectural corridor instances (+2 seam light-seals).")
    return spawned


def spawn_leak_decals(decal_mi_lookup: Dict[str, Any]) -> int:
    """Place 14 wet seepage, baseboard mold & ceiling crack decals across the L-corridor."""
    # (label, decal_id, loc_cm, rot_rpy_deg, decal_size_xyz_cm)
    # Note: DecalActor projects along local -X axis; Yaw=90 projects onto -Y wall (north),
    # Yaw=-90 projects onto +Y wall (south), Pitch=-90 projects onto floor/ceiling.
    placements: List[Tuple[str, str, Tuple[float, float, float], Tuple[float, float, float], Tuple[float, float, float]]] = [
        # North wall (-Y = -120) stains & vertical seepage
        ("Decal_MeterSeep_01", "Leaking012A", (160.0, -118.0, 96.0), (0.0, 0.0, 90.0), (24.0, 95.0, 95.0)),
        ("Decal_BaseboardN_02", "Leaking001", (330.0, -118.0, 42.0), (0.0, 0.0, 90.0), (24.0, 120.0, 56.0)),
        ("Decal_PipeDripN_03", "Leaking006", (640.0, -118.0, 185.0), (0.0, 0.0, 90.0), (24.0, 32.0, 125.0)),
        ("Decal_WallLeakN_04", "Leaking019A", (820.0, -118.0, 210.0), (0.0, 0.0, 90.0), (24.0, 100.0, 100.0)),
        ("Decal_Door103Mold_05", "Leaking016A", (1240.0, -118.0, 165.0), (0.0, 0.0, 90.0), (24.0, 92.0, 92.0)),
        ("Decal_CornerMoldN_06", "Leaking018A", (1470.0, -118.0, 190.0), (0.0, 0.0, 90.0), (24.0, 105.0, 105.0)),
        # South wall (+Y = +120) stains & skirting mold
        ("Decal_BaseboardS_07", "Leaking003", (240.0, 118.0, 48.0), (0.0, 0.0, -90.0), (24.0, 125.0, 62.0)),
        ("Decal_CeilingSeamS_08", "Leaking009", (560.0, 118.0, 278.0), (0.0, 0.0, -90.0), (24.0, 150.0, 38.0)),
        ("Decal_Door102Seep_09", "Leaking012A", (950.0, 118.0, 145.0), (0.0, 0.0, -90.0), (24.0, 90.0, 90.0)),
        ("Decal_PillarLeak_10", "Leaking018A", (1285.0, 118.0, 130.0), (0.0, 0.0, -90.0), (28.0, 75.0, 110.0)),
        # Below end window sill (X = 1600, projecting +X -> Yaw=180)
        ("Decal_WindowSill_11", "Leaking019A", (1596.0, 0.0, 78.0), (0.0, 0.0, 180.0), (28.0, 110.0, 75.0)),
        # Right L-wing dark corner damp streaks
        ("Decal_WingW_12", "Leaking016A", (1322.0, 460.0, 155.0), (0.0, 0.0, 0.0), (24.0, 95.0, 95.0)),
        ("Decal_WingE_13", "Leaking001", (1558.0, 380.0, 52.0), (0.0, 0.0, 180.0), (24.0, 120.0, 58.0)),
        # Wet floor seepage patch near center puddle
        ("Decal_FloorGrime_14", "Leaking003", (790.0, -12.0, 2.0), (0.0, -90.0, 0.0), (16.0, 145.0, 82.0)),
    ]

    count = 0
    for label, dec_id, loc, rpy, size in placements:
        mi = decal_mi_lookup.get(dec_id)
        if mi is None:
            continue
        rot = unreal.Rotator(roll=rpy[0], pitch=rpy[1], yaw=rpy[2])
        actor = spawn_actor(unreal.DecalActor, loc, rot, label, "02_Decals")
        if actor is not None:
            comp = safe_get_prop(actor, "decal")
            if comp is not None:
                safe_set_prop(comp, "decal_material", mi)
                safe_set_prop(comp, "decal_size", unreal.Vector(size[0], size[1], size[2]))
                safe_set_prop(comp, "fade_screen_size", 0.001)
            count += 1
    log_info(f"Placed {count} wet leak & mold Deferred Decals.")
    return count


def spawn_lighting_and_atmosphere(
    imported: Dict[str, Any],
    flicker_bp: Optional[Any] = None,
    char_manifest: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    True P.T. / Sweet Home chiaroscuro horror lighting:
      - Locked dark EV100 exposure (auto-exposure can NEVER wash out dark shadow tension)
      - Asymmetric broken practical bulbs: Bay 1 & 2 DEAD, Bay 3 sickly warm sodium pool,
        Bay 4 live dynamic flickering BP_FlickerLamp, Bay 5 DEAD for moonlight dominance
      - Razor-sharp cold rainy-night moonlight shaft (#6E9ED6) through barred end window
      - Dramatic volumetric vintage flashlight cone aligned right onto FP flashlight lens!
      - Deep ACES Filmic horror grade, cool-slate shadows, moody vignette, chromatic fringe & grain
    """
    light_refs: Dict[str, Any] = {}
    units_cd = getattr(unreal.LightUnits, "CANDELAS", None) if hasattr(unreal, "LightUnits") else None

    def set_movable(comp: Any) -> None:
        if hasattr(unreal, "ComponentMobility"):
            safe_set_prop(comp, "mobility", unreal.ComponentMobility.MOVABLE)

    # 1. Bay 1 & Bay 2 overhead ceiling bulbs intentionally DEAD / EXTINGUISHED for deep foreground tension!
    # Restrained dim bounce near Door 101 so Door 101 diamond grille, enamel plate 101 & red shoes stay readable in Shot 2
    pt2_dim = spawn_actor(
        unreal.PointLight,
        (455.0, 18.0, 212.0),
        label="Light_Bay2_Door101SoftFill",
        folder="03_Lighting",
    )
    if pt2_dim is not None:
        c = safe_get_prop(pt2_dim, "point_light_component")
        set_movable(c)
        if units_cd is not None:
            safe_set_prop(c, "intensity_units", units_cd)
        safe_set_prop(c, "intensity", 24.0)
        safe_set_prop(c, "use_temperature", True)
        safe_set_prop(c, "temperature", 3000.0)
        safe_set_prop(c, "light_color", make_rgb_color(255, 250, 242))
        safe_set_prop(c, "attenuation_radius", 410.0)
        safe_set_prop(c, "source_radius", 16.0)
        safe_set_prop(c, "cast_shadows", False)
        safe_set_prop(c, "volumetric_scattering_intensity", 0.35)

    # 2. Bay 3 (Center Corridor): Dim sickly warm sodium-tungsten pool (#FFD296) over wet puddles, bicycle & bucket
    pt3 = spawn_actor(
        unreal.PointLight,
        (800.0, 0.0, 258.0),
        label="Light_Ceil_Bay3_SodiumPool",
        folder="03_Lighting",
    )
    if pt3 is not None:
        light_refs["bay3_sodium"] = pt3
        c = safe_get_prop(pt3, "point_light_component")
        set_movable(c)
        if units_cd is not None:
            safe_set_prop(c, "intensity_units", units_cd)
        safe_set_prop(c, "intensity", 72.0)
        safe_set_prop(c, "use_temperature", True)
        safe_set_prop(c, "temperature", 2950.0)
        safe_set_prop(c, "light_color", make_rgb_color(255, 250, 242))
        safe_set_prop(c, "attenuation_radius", 435.0)
        safe_set_prop(c, "source_radius", 6.0)
        safe_set_prop(c, "soft_source_radius", 9.0)
        safe_set_prop(c, "cast_shadows", True)
        safe_set_prop(c, "volumetric_scattering_intensity", 3.4)

    # 3. Bay 4: Real dynamic flickering dying cold-greenish lamp (BP_FlickerLamp w/ LightFunction + 50Hz buzz)
    if flicker_bp is not None:
        fl_cls = flicker_bp.generated_class()
        fl_act = spawn_actor(
            fl_cls,
            (1120.0, 0.0, 258.0),
            label="Light_Ceil_Bay4_BP_FlickerLamp",
            folder="03_Lighting",
        )
        if fl_act is not None:
            light_refs["bay4_flicker"] = fl_act
            log_info("Spawned live runtime BP_FlickerLamp at Bay 4 (1120, 0, 258).")
    else:
        pt4 = spawn_actor(
            unreal.PointLight,
            (1120.0, 0.0, 258.0),
            label="Light_Ceil_Bay4_DyingCold",
            folder="03_Lighting",
        )
        if pt4 is not None:
            c = safe_get_prop(pt4, "point_light_component")
            set_movable(c)
            if units_cd is not None:
                safe_set_prop(c, "intensity_units", units_cd)
            safe_set_prop(c, "intensity", 40.0)
            safe_set_prop(c, "use_temperature", True)
            safe_set_prop(c, "temperature", 4500.0)
            safe_set_prop(c, "light_color", make_rgb_color(194, 226, 206))
            safe_set_prop(c, "attenuation_radius", 420.0)
            safe_set_prop(c, "source_radius", 6.0)
            safe_set_prop(c, "cast_shadows", True)
            safe_set_prop(c, "volumetric_scattering_intensity", 1.8)

    # 4. L-Wing dark corner: Eerie dying warm amber glow contained inside L-wing (does NOT bleed orange onto window bay!)
    pt_wing = spawn_actor(
        unreal.PointLight,
        (1440.0, 470.0, 256.0),
        label="Light_Ceil_Wing_DyingAmber",
        folder="03_Lighting",
    )
    if pt_wing is not None:
        c = safe_get_prop(pt_wing, "point_light_component")
        set_movable(c)
        if units_cd is not None:
            safe_set_prop(c, "intensity_units", units_cd)
        safe_set_prop(c, "intensity", 56.0)
        safe_set_prop(c, "use_temperature", True)
        safe_set_prop(c, "temperature", 2300.0)
        safe_set_prop(c, "light_color", make_rgb_color(255, 178, 108))
        safe_set_prop(c, "attenuation_radius", 390.0)
        safe_set_prop(c, "source_radius", 8.0)
        safe_set_prop(c, "cast_shadows", True)
        safe_set_prop(c, "volumetric_scattering_intensity", 1.6)

    # 5. Hero Long-Corridor Volumetric Vintage Flashlight Beam snapped right onto Cam_01 FP flashlight lens!
    hero_cam_loc = CAPTURE_CAMERAS[0]["location"]
    fl_local = (char_manifest or {}).get("fp_viewmodel", {}).get(
        "flashlight_spotlight_origin_local_cm", [55.68, 15.17, -13.31]
    )
    # Place spotlight 6cm ahead of lens glass so it NEVER hits the front edge of the viewmodel flashlight rim,
    # projecting a clean warm volumetric cone forward from the aligned lens down the corridor (stops before Lin Suqiu)
    hero_fl_loc = (
        float(hero_cam_loc[0]) + float(fl_local[0]) + 6.0,
        float(hero_cam_loc[1]) + float(fl_local[1]),
        float(hero_cam_loc[2]) + float(fl_local[2]) - 1.0,
    )
    hero_fl_rot = compute_look_at_rotator(hero_fl_loc, (820.0, -26.0, 44.0))
    hero_fl = spawn_actor(
        unreal.SpotLight,
        hero_fl_loc,
        hero_fl_rot,
        label="Light_Hero_CorridorFlashlight",
        folder="03_Lighting",
    )
    if hero_fl is not None:
        c = safe_get_prop(hero_fl, "spot_light_component")
        set_movable(c)
        if units_cd is not None:
            safe_set_prop(c, "intensity_units", units_cd)
        safe_set_prop(c, "intensity", 345.0)
        safe_set_prop(c, "use_temperature", True)
        safe_set_prop(c, "temperature", 4200.0)
        safe_set_prop(c, "light_color", make_rgb_color(255, 246, 224))
        safe_set_prop(c, "inner_cone_angle", 7.2)
        safe_set_prop(c, "outer_cone_angle", 19.0)
        safe_set_prop(c, "attenuation_radius", 1180.0)
        safe_set_prop(c, "source_radius", 1.8)
        safe_set_prop(c, "cast_shadows", True)
        safe_set_prop(c, "volumetric_scattering_intensity", 7.8)

    # Restrained flashlight reflector halo (keeps foreground walls dark P.T. chiaroscuro without crushing clutter)
    hero_spill = spawn_actor(
        unreal.SpotLight,
        hero_fl_loc,
        hero_fl_rot,
        label="Light_Hero_FlashlightSpill",
        folder="03_Lighting",
    )
    if hero_spill is not None:
        c = safe_get_prop(hero_spill, "spot_light_component")
        set_movable(c)
        if units_cd is not None:
            safe_set_prop(c, "intensity_units", units_cd)
        safe_set_prop(c, "intensity", 10.0)
        safe_set_prop(c, "use_temperature", True)
        safe_set_prop(c, "temperature", 3900.0)
        safe_set_prop(c, "light_color", make_rgb_color(255, 238, 210))
        safe_set_prop(c, "inner_cone_angle", 15.0)
        safe_set_prop(c, "outer_cone_angle", 34.0)
        safe_set_prop(c, "attenuation_radius", 520.0)
        safe_set_prop(c, "cast_shadows", False)
        safe_set_prop(c, "volumetric_scattering_intensity", 0.35)

    # 6. Duty-inspector flashlight aimed across open 4-meter alcove, 1999 notice & Door 101 (Shot 2 focal lighting)
    fl_meter_loc = (445.0, 92.0, 146.0)
    fl_meter_rot = compute_look_at_rotator(fl_meter_loc, (290.0, -118.0, 128.0))
    fl_meter = spawn_actor(
        unreal.SpotLight,
        fl_meter_loc,
        fl_meter_rot,
        label="Light_Flashlight_MeterInspect",
        folder="03_Lighting",
    )
    if fl_meter is not None:
        c = safe_get_prop(fl_meter, "spot_light_component")
        set_movable(c)
        if units_cd is not None:
            safe_set_prop(c, "intensity_units", units_cd)
        safe_set_prop(c, "intensity", 96.0)
        safe_set_prop(c, "use_temperature", True)
        safe_set_prop(c, "temperature", 4000.0)
        safe_set_prop(c, "light_color", make_rgb_color(255, 238, 210))
        safe_set_prop(c, "inner_cone_angle", 16.0)
        safe_set_prop(c, "outer_cone_angle", 54.0)
        safe_set_prop(c, "attenuation_radius", 680.0)
        safe_set_prop(c, "source_radius", 4.5)
        safe_set_prop(c, "cast_shadows", True)
        safe_set_prop(c, "volumetric_scattering_intensity", 1.1)

    # 7. Grazing vintage flashlight accent on Sealed Unit Gate chains, mailbox, padlock & crimson SSS seal strips (Shot 4)
    fl_gate_loc = (218.0, 20.0, 130.0)
    fl_gate_rot = compute_look_at_rotator(fl_gate_loc, (4.0, 0.0, 114.0))
    fl_gate = spawn_actor(
        unreal.SpotLight,
        fl_gate_loc,
        fl_gate_rot,
        label="Light_Flashlight_GateInspect",
        folder="03_Lighting",
    )
    if fl_gate is not None:
        c = safe_get_prop(fl_gate, "spot_light_component")
        set_movable(c)
        if units_cd is not None:
            safe_set_prop(c, "intensity_units", units_cd)
        safe_set_prop(c, "intensity", 172.0)
        safe_set_prop(c, "use_temperature", True)
        safe_set_prop(c, "temperature", 3900.0)
        safe_set_prop(c, "light_color", make_rgb_color(255, 236, 204))
        safe_set_prop(c, "inner_cone_angle", 18.0)
        safe_set_prop(c, "outer_cone_angle", 54.0)
        safe_set_prop(c, "attenuation_radius", 540.0)
        safe_set_prop(c, "source_radius", 3.5)
        safe_set_prop(c, "cast_shadows", False)
        safe_set_prop(c, "volumetric_scattering_intensity", 1.2)

    # 8. Cold Rainy-Night Moonlight Shaft (icy cyan-blue #6E9ED6) through End Barred Window (razor-sharp blue bar shadows!)
    moon_loc = (2040.0, -58.0, 268.0)
    moon_rot = compute_look_at_rotator(moon_loc, (1220.0, 36.0, 0.0))
    moon_spot = spawn_actor(
        unreal.SpotLight,
        moon_loc,
        moon_rot,
        label="Light_Exterior_MoonWindowGrille",
        folder="03_Lighting",
    )
    if moon_spot is not None:
        c = safe_get_prop(moon_spot, "spot_light_component")
        set_movable(c)
        if units_cd is not None:
            safe_set_prop(c, "intensity_units", units_cd)
        safe_set_prop(c, "intensity", 960.0)
        safe_set_prop(c, "use_temperature", False)
        safe_set_prop(c, "light_color", make_rgb_color(94, 154, 232))
        safe_set_prop(c, "inner_cone_angle", 14.0)
        safe_set_prop(c, "outer_cone_angle", 34.0)
        safe_set_prop(c, "attenuation_radius", 1850.0)
        safe_set_prop(c, "source_radius", 2.0)  # razor-sharp blue window-bar shadows on radiator & mirror puddles!
        safe_set_prop(c, "cast_shadows", True)
        safe_set_prop(c, "volumetric_scattering_intensity", 7.2)

    # Cool moonlight interior spill positioned forward of radiator (1482, -18, 118) with tight attenuation (310cm)
    # so cast-iron fins, wet terrazzo & Lin Suqiu's front dress folds gleam cold stormy blue WITHOUT lighting
    # the L-corner pillar concrete rebar cutout at (1582, 128) behind her!
    moon_bounce = spawn_actor(
        unreal.PointLight,
        (1482.0, -18.0, 118.0),
        label="Light_Window_MoonBounce",
        folder="03_Lighting",
    )
    if moon_bounce is not None:
        light_refs["window_moon_bounce"] = moon_bounce
        c = safe_get_prop(moon_bounce, "point_light_component")
        set_movable(c)
        if units_cd is not None:
            safe_set_prop(c, "intensity_units", units_cd)
        safe_set_prop(c, "intensity", 20.0)
        safe_set_prop(c, "use_temperature", False)
        safe_set_prop(c, "light_color", make_rgb_color(84, 146, 228))
        safe_set_prop(c, "attenuation_radius", 310.0)
        safe_set_prop(c, "source_radius", 18.0)
        safe_set_prop(c, "cast_shadows", True)
        safe_set_prop(c, "volumetric_scattering_intensity", 0.75)

    # Cold rainy-night exterior moonlight wash on opposite 1999 red-brick tenement facade
    ext_loc = (2040.0, -210.0, 440.0)
    ext_rot = compute_look_at_rotator(ext_loc, (2500.0, -40.0, 170.0))
    ext_spot = spawn_actor(
        unreal.SpotLight,
        ext_loc,
        ext_rot,
        label="Light_Exterior_OppositeBlockWash",
        folder="03_Lighting",
    )
    if ext_spot is not None:
        c = safe_get_prop(ext_spot, "spot_light_component")
        set_movable(c)
        if units_cd is not None:
            safe_set_prop(c, "intensity_units", units_cd)
        safe_set_prop(c, "intensity", 620.0)
        safe_set_prop(c, "use_temperature", False)
        safe_set_prop(c, "light_color", make_rgb_color(94, 146, 224))
        safe_set_prop(c, "inner_cone_angle", 26.0)
        safe_set_prop(c, "outer_cone_angle", 60.0)
        safe_set_prop(c, "attenuation_radius", 2400.0)
        safe_set_prop(c, "cast_shadows", False)
        safe_set_prop(c, "volumetric_scattering_intensity", 1.6)

    # Cold streetlamp backlighting wired glass, forged iron chains & subtle crimson SSS seals on rear Unit Gate
    gate_loc = (-320.0, 0.0, 235.0)
    gate_rot = compute_look_at_rotator(gate_loc, (220.0, 0.0, 68.0))
    gate_spot = spawn_actor(
        unreal.SpotLight,
        gate_loc,
        gate_rot,
        label="Light_Exterior_UnitGateBacklight",
        folder="03_Lighting",
    )
    if gate_spot is not None:
        c = safe_get_prop(gate_spot, "spot_light_component")
        set_movable(c)
        if units_cd is not None:
            safe_set_prop(c, "intensity_units", units_cd)
        safe_set_prop(c, "intensity", 82.0)
        safe_set_prop(c, "use_temperature", False)
        safe_set_prop(c, "light_color", make_rgb_color(96, 156, 230))
        safe_set_prop(c, "inner_cone_angle", 16.0)
        safe_set_prop(c, "outer_cone_angle", 40.0)
        safe_set_prop(c, "attenuation_radius", 840.0)
        safe_set_prop(c, "source_radius", 5.0)
        safe_set_prop(c, "cast_shadows", True)
        safe_set_prop(c, "volumetric_scattering_intensity", 2.0)

    # 9. SkyLight (ultra-low dark rainy night fill so true horror blacks are NEVER lifted!)
    sky_actor = spawn_actor(unreal.SkyLight, (800.0, 0.0, 600.0), label="SkyLight_RainyNight", folder="03_Lighting")
    if sky_actor is not None:
        sc = safe_get_prop(sky_actor, "light_component")
        set_movable(sc)
        hdri_tex = imported.get("hdris", {}).get("kloppenheim_07_puresky")
        if hdri_tex is not None and hasattr(unreal, "SkyLightSourceType"):
            safe_set_prop(sc, "source_type", unreal.SkyLightSourceType.SLS_SPECIFIED_CUBEMAP)
            safe_set_prop(sc, "cubemap", hdri_tex)
        else:
            safe_set_prop(sc, "real_time_capture", True)
        safe_set_prop(sc, "intensity", 0.05)
        safe_set_prop(sc, "light_color", make_rgb_color(116, 156, 218))
        safe_set_prop(sc, "lower_hemisphere_is_black", True)

    # 10. ExponentialHeightFog with Volumetric Fog (moody rainy-night depth without milky washout)
    fog_actor = spawn_actor(
        unreal.ExponentialHeightFog,
        (800.0, 0.0, 120.0),
        label="Fog_RainyNightVolumetric",
        folder="03_Lighting",
    )
    if fog_actor is not None:
        fc = safe_get_prop(fog_actor, "component")
        safe_set_prop(fc, "fog_density", 0.022)
        safe_set_prop(fc, "fog_height_falloff", 0.22)
        safe_set_prop(fc, "start_distance", 90.0)
        safe_set_prop(fc, "fog_max_opacity", 0.78)
        safe_set_prop(fc, "fog_inscattering_color", unreal.LinearColor(0.012, 0.020, 0.036, 1.0))
        safe_set_prop(fc, "volumetric_fog", True)
        safe_set_prop(fc, "volumetric_fog_scattering_distribution", 0.65)
        safe_set_prop(fc, "volumetric_fog_albedo", make_rgb_color(158, 182, 212))
        safe_set_prop(fc, "volumetric_fog_extinction_scale", 1.15)
        safe_set_prop(fc, "volumetric_fog_view_distance", 3200.0)

    # 11. Unbound PostProcessVolume: Locked Horror Exposure + Deep ACES Filmic Contrast + Cool-Slate Shadows
    ppv = spawn_actor(
        unreal.PostProcessVolume,
        (800.0, 0.0, 150.0),
        label="PPV_PT_HorrorGrade",
        folder="03_Lighting",
    )
    if ppv is not None:
        safe_set_prop(ppv, "unbound", True)
        safe_set_prop(ppv, "priority", 10.0)
        settings = safe_get_prop(ppv, "settings")
        if settings is not None:
            # Tightly locked EV100 range so auto-exposure NEVER brightens dark P.T. shadows into a showcase!
            safe_set_prop(settings, "override_auto_exposure_method", True)
            if hasattr(unreal, "AutoExposureMethod"):
                safe_set_prop(settings, "auto_exposure_method", unreal.AutoExposureMethod.AEM_HISTOGRAM)
            safe_set_prop(settings, "override_auto_exposure_min_brightness", True)
            safe_set_prop(settings, "auto_exposure_min_brightness", 1.85)
            safe_set_prop(settings, "override_auto_exposure_max_brightness", True)
            safe_set_prop(settings, "auto_exposure_max_brightness", 2.25)
            safe_set_prop(settings, "override_auto_exposure_bias", True)
            safe_set_prop(settings, "auto_exposure_bias", -0.25)

            # Deep ACES Filmic horror contrast, cool-slate dark shadows & muted 1999 patina
            safe_set_prop(settings, "override_film_slope", True)
            safe_set_prop(settings, "film_slope", 0.96)
            safe_set_prop(settings, "override_film_toe", True)
            safe_set_prop(settings, "film_toe", 0.58)
            safe_set_prop(settings, "override_film_shoulder", True)
            safe_set_prop(settings, "film_shoulder", 0.25)
            safe_set_prop(settings, "override_color_saturation", True)
            safe_set_prop(settings, "color_saturation", unreal.Vector4(0.82, 0.84, 0.88, 1.0))
            safe_set_prop(settings, "override_color_contrast", True)
            safe_set_prop(settings, "color_contrast", unreal.Vector4(1.10, 1.10, 1.12, 1.0))
            safe_set_prop(settings, "override_color_gain_shadows", True)
            safe_set_prop(settings, "color_gain_shadows", unreal.Vector4(0.86, 0.93, 1.05, 1.0))
            safe_set_prop(settings, "override_color_gain_highlights", True)
            safe_set_prop(settings, "color_gain_highlights", unreal.Vector4(1.03, 1.00, 0.95, 1.0))

            # Moody Bloom, tunnel-vision vignette (0.55), chromatic fringe (0.35), fine analog grain (0.20)
            safe_set_prop(settings, "override_bloom_intensity", True)
            safe_set_prop(settings, "bloom_intensity", 0.36)
            safe_set_prop(settings, "override_bloom_threshold", True)
            safe_set_prop(settings, "bloom_threshold", 1.20)
            safe_set_prop(settings, "override_vignette_intensity", True)
            safe_set_prop(settings, "vignette_intensity", 0.42)
            safe_set_prop(settings, "override_scene_fringe_intensity", True)
            safe_set_prop(settings, "scene_fringe_intensity", 0.0)
            safe_set_prop(settings, "override_film_grain_intensity", True)
            safe_set_prop(settings, "film_grain_intensity", 0.03)
            safe_set_prop(settings, "override_motion_blur_amount", True)
            safe_set_prop(settings, "motion_blur_amount", 0.0)
            safe_set_prop(settings, "override_ambient_occlusion_intensity", True)
            safe_set_prop(settings, "ambient_occlusion_intensity", 0.62)
            safe_set_prop(settings, "override_ambient_occlusion_radius", True)
            safe_set_prop(settings, "ambient_occlusion_radius", 110.0)

            # RTX 4060 8GB balanced Lumen GI & reflection quality (scales with Settings presets)
            safe_set_prop(settings, "override_lumen_reflection_quality", True)
            safe_set_prop(settings, "lumen_reflection_quality", 1.0)
            safe_set_prop(settings, "override_lumen_scene_lighting_quality", True)
            safe_set_prop(settings, "lumen_scene_lighting_quality", 1.0)

            safe_set_prop(ppv, "settings", settings)

    log_info("Configured P.T. chiaroscuro horror lighting, locked EV100 exposure, volumetric fog & ACES PPV.")
    return light_refs


def spawn_audio_actors(
    imported: Dict[str, Any],
    bucket_loc: Tuple[float, float, float] = (760.0, -76.0, 32.0),
) -> int:
    """
    Spawn 4 attenuated looping spatial AmbientSound cues:
      1) Rain on end barred window
      2) Subtle electrical 50Hz hum near 4-meter alcove box
      3) Water drip into leak bucket
      4) Deep 1F basement corridor room-tone ambience
    """
    audio_map = imported.get("audio", {})
    placements = [
        ("AMB_WindowRain", "AMB_RainCourtyard_Loop", (1660.0, 0.0, 170.0), 0.85, True, 240.0, 1650.0),
        ("AMB_MeterBox50HzHum", "AMB_FluorescentHum_Loop", (160.0, -112.0, 155.0), 0.44, True, 110.0, 540.0),
        ("AMB_BucketWaterDrip", "AMB_DampCorridor_Loop", bucket_loc, 0.68, True, 130.0, 840.0),
        ("AMB_1F_CorridorAmbience", "AMB_1F_DutyTenement_Loop", (800.0, 0.0, 160.0), 0.54, True, 1400.0, 2800.0),
    ]
    count = 0
    for label, aud_id, loc, vol, spatial, inner_r, falloff_r in placements:
        sound = audio_map.get(aud_id)
        if sound is None:
            continue
        safe_set_prop(sound, "looping", True)
        actor = spawn_actor(unreal.AmbientSound, loc, label=label, folder="04_Audio")
        if actor is not None:
            ac = safe_get_prop(actor, "audio_component")
            if ac is not None:
                ac.set_sound(sound)
                safe_set_prop(ac, "volume_multiplier", vol)
                safe_set_prop(ac, "auto_activate", True)
                safe_set_prop(ac, "allow_spatialization", spatial)
                if spatial:
                    safe_set_prop(ac, "override_attenuation", True)
                    att = safe_get_prop(ac, "attenuation_overrides")
                    if att is not None:
                        safe_set_prop(att, "spatialize", True)
                        safe_set_prop(att, "attenuation_shape_extents", unreal.Vector(inner_r, 0.0, 0.0))
                        safe_set_prop(att, "falloff_distance", falloff_r)
                        safe_set_prop(ac, "attenuation_overrides", att)
            count += 1
    log_info(f"Placed {count} spatial looping AmbientSound cues (48kHz PCM WAV).")
    return count


def spawn_storm_rain_curtains(mi_lookup: Dict[str, Any]) -> int:
    """
    Mount layered pure-additive pouring rain-curtain planes strictly OUTSIDE exterior openings:
      - 3 layers outside the barred end window (X > 1630: 1668, 1815, 2055)
      - 2 layers behind the sealed unit gate (X < -30: -72, -175)
    Uses _compute_wall_card_transform so rain streaks fall strictly vertically downward with
    zero milky white alpha cards, zero rectangular borders, and zero shadow/collision interference.
    """
    plane_sm = asset_load("/Engine/BasicShapes/Plane")
    if plane_sm is None:
        return 0
    plane_u, plane_v = _detect_plane_uv_axes(plane_sm)

    curtains = [
        # Outside barred end window (X > 1630) — facing -X into the corridor
        ("FX_RainCurtain_WindowNear", "MI_Rain_Streak_Near", (1668.0, 0.0, 178.0), (-1.0, 0.0, 0.0), (340.0, 290.0), 0.0),
        ("FX_RainCurtain_WindowMid", "MI_Rain_Streak_Mid", (1815.0, -8.0, 195.0), (-1.0, 0.0, 0.0), (460.0, 360.0), 6.0),
        ("FX_RainCurtain_WindowFar", "MI_Rain_Streak_Far", (2055.0, -24.0, 215.0), (-1.0, 0.0, 0.0), (640.0, 440.0), -5.0),
        # Behind sealed unit gate (X < -30) — facing +X into the entrance
        ("FX_RainCurtain_GateNear", "MI_Rain_Streak_Mid", (-72.0, 0.0, 182.0), (1.0, 0.0, 0.0), (310.0, 290.0), 0.0),
        ("FX_RainCurtain_GateFar", "MI_Rain_Streak_Far", (-175.0, 0.0, 198.0), (1.0, 0.0, 0.0), (420.0, 350.0), 7.0),
    ]
    count = 0
    for label, mi_key, loc, normal, dims, yaw_jitter in curtains:
        mi = mi_lookup.get(mi_key)
        if mi is None:
            continue
        rot, scale = _compute_wall_card_transform(normal, dims, plane_u, plane_v)
        rot_adj = unreal.Rotator(roll=rot.roll, pitch=rot.pitch, yaw=rot.yaw + yaw_jitter)
        act = spawn_actor(unreal.StaticMeshActor, loc, rot_adj, label=label, folder="01_Exterior")
        if act is not None:
            smc = safe_get_prop(act, "static_mesh_component")
            if smc is not None:
                smc.set_static_mesh(plane_sm)
                smc.set_material(0, mi)
                if hasattr(unreal, "ComponentMobility"):
                    safe_set_prop(smc, "mobility", unreal.ComponentMobility.STATIC)
                safe_set_prop(smc, "cast_shadow", False)
                safe_set_prop(smc, "generate_overlap_events", False)
                if hasattr(unreal, "CollisionEnabled"):
                    try:
                        smc.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
                    except Exception:
                        pass
            act.set_actor_scale3d(unreal.Vector(*scale))
            count += 1
    log_info(f"Mounted {count} exterior additive rain-curtain planes outside window (X>1630) & sealed gate (X<-30).")
    return count


def spawn_characters_and_gameplay_actors(
    bps: Dict[str, Any],
    imported: Dict[str, Any],
    char_manifest: Optional[Dict[str, Any]],
    light_refs: Dict[str, Any],
) -> None:
    """
    Spawn all Round 4 playable 1F horror loop & storm actors:
      1) BP_CaptureViewmodelRig matched to Cam_01_LongCorridor (auto-hides on PIE BeginPlay!)
      2) BP_LinSuqiuScare grounded at Z=0 in the far moonlit shaft (4.8m P.T. vanish scare!)
      3) BP_MeterBox_1F (interactive 4-meter alcove w/ real cyan electric arc SparkLight)
      4) BP_RedLampTaboo (corridor blood-red emergency survival event)
      5) BP_BreakerSwitch_1F (grounded L-wing industrial breaker box w/ animated lever & red/green indicator)
      6) BP_StormLightning (14-22s periodic exterior double-flash lightning + distant thunder)
      7) 3 interactive BP_StoryInteractSpot actors (Door 101, Red Shoes, Sealed Unit Gate)
    """
    audio_map = imported.get("audio", {})

    # 1. Foreground FP Hands + Flashlight rig matched 1:1 to Cam_01_LongCorridor
    rig_bp = bps.get("capture_rig")
    if rig_bp is not None:
        cam1 = CAPTURE_CAMERAS[0]
        cam1_rot = compute_look_at_rotator(cam1["location"], cam1["target"])
        rig_actor = spawn_actor(
            rig_bp.generated_class(),
            cam1["location"],
            cam1_rot,
            label="Hero_FP_CaptureViewmodelRig",
            folder="05_Gameplay",
        )
        if rig_actor is not None:
            safe_set_prop(rig_actor, "tags", [unreal.Name("CaptureOnlyViewmodel")])
            log_info("Spawned Hero_FP_CaptureViewmodelRig aligned to Cam_01_LongCorridor (auto-hidden in PIE).")

    # 2. Lin Suqiu Hallway Apparition + 4.8m P.T. Vanish Scare
    scare_bp = bps.get("scare")
    if scare_bp is not None:
        loc = [1442.0, 16.0, 0.0]
        rot = [0.0, -176.5, 0.0]
        scare_actor = spawn_actor(
            scare_bp.generated_class(),
            (float(loc[0]), float(loc[1]), float(loc[2])),
            unreal.Rotator(roll=float(rot[2]), pitch=float(rot[0]), yaw=float(rot[1])),
            label="BP_LinSuqiuScare_1F_Hallway",
            folder="05_Gameplay",
        )
        if scare_actor is not None:
            if light_refs.get("bay4_flicker") is not None:
                safe_set_prop(scare_actor, "TargetCorridorLight", light_refs["bay4_flicker"])
            elif light_refs.get("bay3_sodium") is not None:
                safe_set_prop(scare_actor, "TargetCorridorLight", light_refs["bay3_sodium"])
            if light_refs.get("window_moon_bounce") is not None:
                safe_set_prop(scare_actor, "TargetMoonLight", light_refs["window_moon_bounce"])
            log_info(f"Spawned BP_LinSuqiuScare at {loc} facing player (4.8m vanish trigger wired).")

        ghost_skim_loc = (1388.0, 2.0, 186.0)
        ghost_skim_rot = compute_look_at_rotator(ghost_skim_loc, (1442.0, 16.0, 112.0))
        ghost_skim = spawn_actor(
            unreal.SpotLight,
            ghost_skim_loc,
            ghost_skim_rot,
            label="Light_Ghost_MoonlightSkim",
            folder="03_Lighting",
        )
        if ghost_skim is not None:
            c = safe_get_prop(ghost_skim, "spot_light_component")
            if hasattr(unreal, "ComponentMobility"):
                safe_set_prop(c, "mobility", unreal.ComponentMobility.MOVABLE)
            if hasattr(unreal, "LightUnits"):
                safe_set_prop(c, "intensity_units", unreal.LightUnits.CANDELAS)
            safe_set_prop(c, "intensity", 12.0)
            safe_set_prop(c, "use_temperature", False)
            safe_set_prop(c, "light_color", make_rgb_color(118, 174, 240))
            safe_set_prop(c, "inner_cone_angle", 8.0)
            safe_set_prop(c, "outer_cone_angle", 18.0)
            safe_set_prop(c, "attenuation_radius", 135.0)
            safe_set_prop(c, "source_radius", 6.0)
            safe_set_prop(c, "cast_shadows", True)
            safe_set_prop(c, "volumetric_scattering_intensity", 0.35)

    # 3. Interactive 1F 4-Meter Alcove (BP_MeterBox_1F w/ SparkLight electric arc)
    mbox_bp = bps.get("meter_box")
    if mbox_bp is not None:
        spawn_actor(
            mbox_bp.generated_class(),
            (180.0, -96.0, 140.0),
            label="Interact_MeterBox_1F",
            folder="05_Gameplay",
        )
        log_info("Spawned BP_MeterBox_1F (Interact_MeterBox_1F) at 1F 4-meter alcove (180, -96, 140).")

    # 4. Red-Lamp Taboo Survival Event (BP_RedLampTaboo)
    taboo_bp = bps.get("red_lamp_taboo")
    if taboo_bp is not None:
        taboo_actor = spawn_actor(
            taboo_bp.generated_class(),
            (720.0, 0.0, 252.0),
            label="BP_RedLampTaboo_1F",
            folder="05_Gameplay",
        )
        if taboo_actor is not None:
            if light_refs.get("bay3_sodium") is not None:
                safe_set_prop(taboo_actor, "TargetCorridorLight", light_refs["bay3_sodium"])
            if light_refs.get("bay4_flicker") is not None:
                safe_set_prop(taboo_actor, "TargetFlickerLight", light_refs["bay4_flicker"])
            log_info("Spawned BP_RedLampTaboo_1F wired to Bay3 sodium & Bay4 flicker corridor lights.")

    # 5. Interactive L-Wing Power Breaker (BP_BreakerSwitch_1F flush on L-Wing East wall X=1560, clear of Notice Y=336!)
    brk_bp = bps.get("breaker")
    if brk_bp is not None:
        spawn_actor(
            brk_bp.generated_class(),
            (1552.0, 378.0, 148.0),
            unreal.Rotator(roll=0.0, pitch=0.0, yaw=0.0),
            label="BP_BreakerSwitch_1F_LWing",
            folder="05_Gameplay",
        )
        log_info("Spawned BP_BreakerSwitch_1F_LWing at (1552, 378, 148) flush on L-Wing East wall (zero clipping).")

    # 6. Periodic Distant Thunderstorm Lightning (BP_StormLightning outside barred end window)
    storm_bp = bps.get("storm_lightning")
    if storm_bp is not None:
        st_loc = (2160.0, -120.0, 400.0)
        st_rot = compute_look_at_rotator(st_loc, (1380.0, 10.0, 90.0))
        spawn_actor(
            storm_bp.generated_class(),
            st_loc,
            st_rot,
            label="BP_StormLightning_1F",
            folder="03_Lighting",
        )
        log_info("Spawned BP_StormLightning_1F outside barred end window (14-22s double-flash + low thunder).")

    # 7. 3 Interactive Story Spots (Door 101 w/ Red-Lamp hook, Red Shoes, Sealed Unit Gate)
    spot_bp = bps.get("interact_spot")
    if spot_bp is not None:
        spots = [
            (
                "Interact_Door101",
                (475.0, -96.0, 130.0),
                "[E] KNOCK ON DOOR 101",
                "DOOR 101: DEADBOLTED FROM INSIDE... FAINT KNOCKING ANSWERS BACK.",
                "SFX_Knock_Wood",
                0.95,
                0.95,
                3,
                7,
                True,
            ),
            (
                "Interact_RedEmbroideredShoes",
                (588.0, -76.0, 60.0),
                "[E] EXAMINE RED EMBROIDERED SHOES",
                "RED EMBROIDERED SHOES: SOAKED COLD, POINTING STRAIGHT AT DOOR 101.",
                "SFX_Door_Creak",
                0.78,
                0.72,
                4,
                8,
                False,
            ),
            (
                "Interact_SealedUnitGate",
                (56.0, 0.0, 130.0),
                "[E] CHECK SEALED UNIT GATE",
                "SEALED UNIT GATE: 36 RUSTED IRON CHAIN LINKS. NO WAY OUT.",
                "SFX_Door_LockedIron",
                0.95,
                0.96,
                5,
                9,
                False,
            ),
        ]
        for label, loc, prompt, sub, snd_key, vol, pitch, pid, tid, trig_rl in spots:
            s_act = spawn_actor(
                spot_bp.generated_class(),
                loc,
                label=label,
                folder="05_Gameplay",
            )
            if s_act is not None:
                safe_set_prop(s_act, "PromptText", prompt)
                safe_set_prop(s_act, "InspectSubtitle", sub)
                if audio_map.get(snd_key) is not None:
                    safe_set_prop(s_act, "InspectSound", audio_map[snd_key])
                safe_set_prop(s_act, "SoundVolume", float(vol))
                safe_set_prop(s_act, "SoundPitch", float(pitch))
                safe_set_prop(s_act, "PromptId", int(pid))
                safe_set_prop(s_act, "ToastId", int(tid))
                safe_set_prop(s_act, "bTriggerRedLampIfPatrolStarted", bool(trig_rl))
        log_info("Placed 3 interactive BP_StoryInteractSpot actors (Door 101, Red Shoes, Sealed Unit Gate).")


def spawn_player_start_and_cameras() -> List[Any]:
    """Spawn PlayerStart at eye height facing down the 16m corridor + 4 CineCameraActors."""
    # Eye height 160cm inside 310cm corridor, facing +X toward end window
    spawn_actor(
        unreal.PlayerStart,
        (175.0, 0.0, 160.0),
        unreal.Rotator(roll=0.0, pitch=0.0, yaw=0.0),
        label="PlayerStart_1F_Corridor",
        folder="05_Gameplay",
    )

    cams: List[Any] = []
    cine_cls = getattr(unreal, "CineCameraActor", unreal.CameraActor)
    for spec in CAPTURE_CAMERAS:
        loc = spec["location"]
        rot = compute_look_at_rotator(loc, spec["target"])
        cam = spawn_actor(cine_cls, loc, rot, label=spec["name"], folder="06_CaptureCameras")
        if cam is not None:
            comp = safe_get_prop(cam, "camera_component")
            if comp is not None:
                safe_set_prop(comp, "current_focal_length", float(spec["focal_length_mm"]))
                safe_set_prop(comp, "current_aperture", float(spec["aperture"]))
                safe_set_prop(comp, "constrain_aspect_ratio", True)
                safe_set_prop(comp, "aspect_ratio", 16.0 / 9.0)
                focus_dist = spec.get("focus_distance_cm")
                if focus_dist is None:
                    dx = spec["target"][0] - loc[0]
                    dy = spec["target"][1] - loc[1]
                    dz = spec["target"][2] - loc[2]
                    focus_dist = math.sqrt(dx * dx + dy * dy + dz * dz)
                focus = safe_get_prop(comp, "focus_settings")
                if focus is not None:
                    if hasattr(unreal, "CameraFocusMethod"):
                        if spec.get("disable_dof", False) and hasattr(unreal.CameraFocusMethod, "DISABLE"):
                            safe_set_prop(focus, "focus_method", unreal.CameraFocusMethod.DISABLE)
                        else:
                            safe_set_prop(focus, "focus_method", unreal.CameraFocusMethod.MANUAL)
                    safe_set_prop(focus, "manual_focus_distance", float(focus_dist))
                    safe_set_prop(comp, "focus_settings", focus)
            cams.append(cam)
    log_info(f"Placed PlayerStart and {len(cams)} CineCameraActors.")
    return cams


def import_colab_drops_incremental(
    masters: Dict[str, Any],
    arch_mi_lookup: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Scan RawAssets/ColabDrops/*/colab_drop_manifest.json and incrementally import any dropped
    Colab FBX meshes + DirectX PBR textures into /Game/ColabDrops/<pack_name>/ without
    re-importing base corridor assets. Honors BuildCache (Saved/build_cache.json).
    """
    result: Dict[str, Any] = {"packs": {}, "meshes": {}, "placements": []}
    if not COLAB_DROPS_DIR.is_dir():
        log_info(f"ColabDrops: 0 pack(s) found under {COLAB_DROPS_DIR} (ready for Colab drops).")
        return result

    manifests = sorted(COLAB_DROPS_DIR.glob("*/colab_drop_manifest.json"))
    if not manifests:
        log_info(f"ColabDrops: 0 pack(s) found under {COLAB_DROPS_DIR} (ready for Colab drops).")
        return result

    mel = unreal.MaterialEditingLibrary
    m_arch = masters.get("arch") or asset_load(f"{MAT_MASTER_DIR}/M_Arch_Master")
    m_skin_sss = masters.get("skin_sss") or asset_load(f"{MAT_MASTER_DIR}/M_Skin_SSS")
    m_paper_sss = masters.get("paper_sss") or asset_load(f"{MAT_MASTER_DIR}/M_Paper_Subsurface")
    fbx_opt_nanite = build_fbx_import_options(build_nanite=True)
    fbx_opt_std = build_fbx_import_options(build_nanite=False)
    cache = _ACTIVE_BUILD_CACHE

    for mpath in manifests:
        pack_dir = mpath.parent
        try:
            manifest = json.loads(mpath.read_text(encoding="utf-8"))
        except Exception as exc:
            log_warn(f"ColabDrops: failed to parse {mpath}: {exc}")
            continue
        pack_name = str(manifest.get("pack_name") or pack_dir.name).strip()
        normal_conv = str(manifest.get("normal_convention") or "directx_minus_y").strip().lower()
        normal_fmt = "opengl" if "opengl" in normal_conv else "directx"

        pack_root = f"{COLAB_DROPS_CONTENT_ROOT}/{pack_name}"
        mesh_dir = f"{pack_root}/Meshes"
        tex_dir = f"{pack_root}/Textures"
        mat_dir = f"{pack_root}/Materials"
        ensure_dir(mesh_dir)
        ensure_dir(tex_dir)
        ensure_dir(mat_dir)

        pack_meshes: Dict[str, Any] = {}
        for asset_spec in manifest.get("assets", []):
            asset_id = str(asset_spec.get("id") or "").strip()
            fbx_rel = str(asset_spec.get("fbx_rel") or "").strip()
            if not asset_id or not fbx_rel:
                continue
            fbx_src = (pack_dir / fbx_rel).resolve()
            if not fbx_src.is_file():
                log_warn(f"ColabDrops [{pack_name}]: missing FBX {fbx_src}")
                continue

            # 1) Import/cache material PBR textures & build MaterialInstances
            slot_mis: Dict[str, Any] = {}
            any_sss = False
            any_tex_reimported = False
            for mspec in asset_spec.get("materials", []):
                slot_name = str(mspec.get("slot_name") or f"MAT_{asset_id}").strip()
                is_skin = bool(mspec.get("is_skin_sss", False))
                is_paper = bool(mspec.get("is_paper_sss", False))
                if is_skin or is_paper:
                    any_sss = True
                mi_name = f"MI_{pack_name}_{slot_name}"
                mi_path = f"{mat_dir}/{mi_name}"

                tex_set: Dict[str, Any] = {}
                for map_type, rel_key in (
                    ("albedo", "albedo_rel"),
                    ("normal", "normal_rel"),
                    ("roughness", "roughness_rel"),
                    ("metallic", "metallic_rel"),
                    ("ao", "ao_rel"),
                ):
                    t_rel = str(mspec.get(rel_key) or "").strip()
                    if not t_rel:
                        continue
                    t_src = (pack_dir / t_rel).resolve()
                    if not t_src.is_file():
                        continue
                    t_name = f"T_{asset_id}_{slot_name}_{map_type}"
                    tex = run_import_task(t_src, tex_dir, t_name)
                    if tex is not None:
                        configure_imported_texture(tex, map_type, normal_fmt)
                        if cache is not None and not cache._last_was_hit:
                            any_tex_reimported = True
                        tex_set[map_type] = tex

                if not any_tex_reimported and cache is not None and not cache.force_reimport and asset_exists(mi_path):
                    mic = asset_load(mi_path)
                    if mic is not None:
                        cache.stats["mis_skipped"] += 1
                        slot_mis[slot_name] = mic
                        continue

                parent_mat = m_skin_sss if is_skin else (m_paper_sss if is_paper else m_arch)
                mic = create_material_instance(mi_name, mat_dir, parent_mat)
                if tex_set.get("albedo") is not None:
                    mel.set_material_instance_texture_parameter_value(mic, "AlbedoTex", tex_set["albedo"])
                if tex_set.get("normal") is not None:
                    mel.set_material_instance_texture_parameter_value(mic, "NormalTex", tex_set["normal"])
                if tex_set.get("roughness") is not None:
                    mel.set_material_instance_texture_parameter_value(mic, "RoughnessTex", tex_set["roughness"])
                if not is_paper:
                    if tex_set.get("ao") is not None:
                        mel.set_material_instance_texture_parameter_value(mic, "AOTex", tex_set["ao"])
                        mel.set_material_instance_scalar_parameter_value(mic, "AOStrength", 0.85)
                    else:
                        mel.set_material_instance_scalar_parameter_value(mic, "AOStrength", 0.0)
                if not is_skin and not is_paper:
                    if tex_set.get("metallic") is not None:
                        mel.set_material_instance_texture_parameter_value(mic, "MetallicTex", tex_set["metallic"])
                        mel.set_material_instance_scalar_parameter_value(mic, "UseMetallicMap", 1.0)
                        if hasattr(mel, "set_material_instance_static_switch_parameter_value"):
                            mel.set_material_instance_static_switch_parameter_value(mic, "bUseMetallicMap", True)
                    else:
                        mel.set_material_instance_scalar_parameter_value(mic, "UseMetallicMap", 0.0)
                        if hasattr(mel, "set_material_instance_static_switch_parameter_value"):
                            mel.set_material_instance_static_switch_parameter_value(mic, "bUseMetallicMap", False)
                    if hasattr(mel, "set_material_instance_static_switch_parameter_value"):
                        mel.set_material_instance_static_switch_parameter_value(mic, "bUseWetPuddle", False)
                    mel.set_material_instance_scalar_parameter_value(mic, "PuddleStrength", 0.0)
                    mel.set_material_instance_scalar_parameter_value(mic, "UV_Tiling_U", 1.0)
                    mel.set_material_instance_scalar_parameter_value(mic, "UV_Tiling_V", 1.0)
                    mel.set_material_instance_scalar_parameter_value(mic, "TintStrength", 0.0)
                mel.update_material_instance(mic)
                asset_save_loaded(mic, only_if_is_dirty=False)
                if cache is not None:
                    cache.stats["mis_rebuilt"] += 1
                slot_mis[slot_name] = mic

            # 2) Import/cache StaticMesh FBX
            want_nanite = bool(asset_spec.get("nanite", True)) and not any_sss
            opts = fbx_opt_nanite if want_nanite else fbx_opt_std
            sm = run_import_task(fbx_src, mesh_dir, asset_id, options=opts, expected_class=unreal.StaticMesh)
            if sm is None:
                log_warn(f"ColabDrops [{pack_name}]: failed to import {fbx_src}")
                continue
            was_hit = cache is not None and cache._last_was_hit
            if not was_hit or any_tex_reimported:
                sm_sub = get_subsystem("StaticMeshEditorSubsystem")
                nanite_settings = safe_get_prop(sm, "nanite_settings")
                if sm_sub is not None and hasattr(sm_sub, "get_nanite_settings"):
                    try:
                        nanite_settings = sm_sub.get_nanite_settings(sm)
                    except Exception:
                        pass
                if nanite_settings is not None:
                    safe_set_prop(nanite_settings, "enabled", want_nanite)
                    if sm_sub is not None and hasattr(sm_sub, "set_nanite_settings"):
                        try:
                            sm_sub.set_nanite_settings(sm, nanite_settings, True)
                        except Exception:
                            safe_set_prop(sm, "nanite_settings", nanite_settings)
                    else:
                        safe_set_prop(sm, "nanite_settings", nanite_settings)
                combined_mi = dict(arch_mi_lookup)
                combined_mi.update(slot_mis)
                static_mats = list(safe_get_prop(sm, "static_materials") or [])
                for s_idx, sm_slot in enumerate(static_mats):
                    sname = str(safe_get_prop(sm_slot, "material_slot_name", "") or "")
                    clean = sname.split(".")[0]
                    chosen = combined_mi.get(sname) or combined_mi.get(clean)
                    if chosen is None and len(slot_mis) == 1:
                        chosen = next(iter(slot_mis.values()))
                    if chosen is not None:
                        try:
                            sm.set_material(s_idx, chosen)
                        except Exception:
                            safe_set_prop(sm_slot, "material_interface", chosen)
                if hasattr(sm, "post_edit_change"):
                    try:
                        sm.post_edit_change()
                    except Exception:
                        pass
                asset_save_loaded(sm, only_if_is_dirty=False)

            pack_meshes[asset_id] = sm
            result["meshes"][asset_id] = sm
            if cache is not None:
                cache.stats["colab_assets"] += 1
            for pl in asset_spec.get("placements", []):
                if isinstance(pl, dict):
                    result["placements"].append({"asset_id": asset_id, "pack": pack_name, "spec": pl})

        result["packs"][pack_name] = pack_meshes
        if cache is not None:
            cache.stats["colab_packs"] += 1
        log_info(f"ColabDrops: synced pack '{pack_name}' ({len(pack_meshes)} asset(s)) -> {pack_root}")

    return result


def spawn_colab_drop_placements(colab_assets: Optional[Dict[str, Any]]) -> int:
    if not colab_assets:
        return 0
    meshes = colab_assets.get("meshes", {})
    count = 0
    for item in colab_assets.get("placements", []):
        sm = meshes.get(item["asset_id"])
        if sm is None:
            continue
        sp = item["spec"]
        loc = sp.get("loc") or sp.get("location_cm") or [0.0, 0.0, 0.0]
        rot = sp.get("rot") or sp.get("rotation_deg") or [0.0, 0.0, 0.0]
        scl = sp.get("scale") or [1.0, 1.0, 1.0]
        label = str(sp.get("id") or f"Colab_{item['asset_id']}_{count + 1}")
        act = spawn_actor(
            unreal.StaticMeshActor,
            (float(loc[0]), float(loc[1]), float(loc[2])),
            unreal.Rotator(roll=float(rot[2]), pitch=float(rot[0]), yaw=float(rot[1])),
            label=label,
            folder="02_ColabDrops",
        )
        if act is not None:
            smc = safe_get_prop(act, "static_mesh_component")
            if smc is not None:
                smc.set_static_mesh(sm)
                if hasattr(unreal, "ComponentMobility"):
                    safe_set_prop(smc, "mobility", unreal.ComponentMobility.STATIC)
            act.set_actor_scale3d(unreal.Vector(float(scl[0]), float(scl[1]), float(scl[2])))
            count += 1
    if count > 0:
        log_info(f"Placed {count} ColabDrops hero asset(s) in folder 02_ColabDrops.")
    return count


def build_pt_demo_level(
    asset_manifest: Dict[str, Any],
    mesh_manifest: Dict[str, Any],
    imported: Dict[str, Any],
    meshes: Dict[str, Any],
    mi_lookup: Dict[str, Any],
    decal_mi_lookup: Dict[str, Any],
    bps: Dict[str, Any],
    clutter_manifest: Optional[Dict[str, Any]] = None,
    clutter_assets: Optional[Dict[str, Any]] = None,
    char_manifest: Optional[Dict[str, Any]] = None,
    colab_assets: Optional[Dict[str, Any]] = None,
    dirty_only_save: bool = True,
    retro_mat: Optional[Any] = None,
    blender_props: Optional[Dict[str, Any]] = None,
) -> None:
    """Create /Game/Maps/L_1F_PTDemo using Full Original 6-Room 1F Topology + Full 1F Mechanics + 540p Retro Pass."""
    ensure_dir("/Game/Maps")
    level_sub = get_subsystem("LevelEditorSubsystem")
    ell = getattr(unreal, "EditorLevelLibrary", None)
    new_level_ok = False
    if not asset_exists(MAP_PATH):
        if level_sub is not None and hasattr(level_sub, "new_level"):
            new_level_ok = bool(level_sub.new_level(MAP_PATH))
        elif ell is not None and hasattr(ell, "new_level"):
            new_level_ok = bool(ell.new_level(MAP_PATH))

    if not new_level_ok:
        if level_sub is not None and hasattr(level_sub, "load_level") and asset_exists(MAP_PATH):
            level_sub.load_level(MAP_PATH)

    u_sub = get_subsystem("UnrealEditorSubsystem")
    world = None
    if u_sub is not None and hasattr(u_sub, "get_editor_world"):
        world = u_sub.get_editor_world()
    elif ell is not None and hasattr(ell, "get_editor_world"):
        world = ell.get_editor_world()

    # 0) Guarantee Nanite + ISM usage flags on all project master materials (fast no-op if already set)
    ensure_project_master_usage_flags()

    # 1) Build/import 1F giant brush-paint signs & room/resident enamel plaques
    sign_mis = build_1f_original_level.ensure_1f_sign_assets(_fw_ctx())

    # 2) Populate complete 6-room + multi-corridor 1F Tenement Architecture, Lighting, Atmosphere & Clutter
    world_anchors = build_1f_original_level.populate_1f_original_world(
        _fw_ctx(),
        world,
        bps,
        imported,
        sign_mis,
        mi_lookup=mi_lookup,
        decal_mi_lookup=decal_mi_lookup,
        clutter_assets=clutter_assets,
        meshes=meshes,
        char_manifest=char_manifest,
        blender_props=blender_props,
    )

    # 3) Spawn all Full Original 1F Interactive Gameplay Blueprints (7 Doors, Key, 6 Batteries, Note, 4 Meters,
    #    4 Wardrobes, 4 Knock Doors, AI Lin Suqiu, Taboo Director) + attach M_PP_Retro540p to PPV!
    build_1f_mechanics.spawn_1f_mechanics_actors(
        _fw_ctx(),
        world_anchors,
        bps,
        imported,
        mi_lookup,
        retro_mat=retro_mat,
    )

    # 4) Bind GM_PTDemo to level WorldSettings
    gm_bp = bps.get("gamemode")
    if gm_bp is not None and world is not None:
        try:
            ws = world.get_world_settings()
            if ws is not None:
                safe_set_prop(ws, "default_game_mode", gm_bp.generated_class())
                log_info("Bound GM_PTDemo to L_1F_PTDemo WorldSettings.")
        except Exception as exc:
            log_warn(f"Failed to bind WorldSettings GameMode: {exc}")

    # 5) Position default editor viewport camera along the hero 1F corridor perspective
    if u_sub is not None and hasattr(u_sub, "set_level_viewport_camera_info"):
        try:
            hcam = world_anchors.get("hero_camera") or {}
            hloc = tuple(hcam.get("location_cm", CAPTURE_CAMERAS[0]["location"]))
            htgt = tuple(hcam.get("target_cm", CAPTURE_CAMERAS[0]["target"]))
            u_sub.set_level_viewport_camera_info(
                unreal.Vector(*hloc),
                compute_look_at_rotator(hloc, htgt),
            )
        except Exception:
            pass

    if level_sub is not None and hasattr(level_sub, "save_current_level"):
        level_sub.save_current_level()
    elif ell is not None and hasattr(ell, "save_current_level"):
        ell.save_current_level()

    asset_save_directory(CONTENT_ROOT, only_if_is_dirty=dirty_only_save, recursive=True)
    log_info(f"Saved Full Original 1F level {MAP_PATH} (dirty_only_save={dirty_only_save}).")


def build_6f_prologue_level_map(
    imported: Dict[str, Any],
    meshes: Dict[str, Any],
    mi_lookup: Dict[str, Any],
    decal_mi_lookup: Dict[str, Any],
    bps: Dict[str, Any],
    clutter_assets: Optional[Dict[str, Any]] = None,
    char_manifest: Optional[Dict[str, Any]] = None,
    dirty_only_save: bool = True,
    retro_mat: Optional[Any] = None,
    blender_props: Optional[Dict[str, Any]] = None,
) -> None:
    """Create /Game/Maps/L_6F_Prologue using Original 6F Double-Ring Topology + Tutorial & Full Mechanics."""
    ensure_dir("/Game/Maps")
    level_sub = get_subsystem("LevelEditorSubsystem")
    ell = getattr(unreal, "EditorLevelLibrary", None)
    new_level_ok = False
    if not asset_exists(MAP_6F_PATH):
        if level_sub is not None and hasattr(level_sub, "new_level"):
            new_level_ok = bool(level_sub.new_level(MAP_6F_PATH))
        elif ell is not None and hasattr(ell, "new_level"):
            new_level_ok = bool(ell.new_level(MAP_6F_PATH))

    if not new_level_ok:
        if level_sub is not None and hasattr(level_sub, "load_level") and asset_exists(MAP_6F_PATH):
            level_sub.load_level(MAP_6F_PATH)

    u_sub = get_subsystem("UnrealEditorSubsystem")
    world = None
    if u_sub is not None and hasattr(u_sub, "get_editor_world"):
        world = u_sub.get_editor_world()
    elif ell is not None and hasattr(ell, "get_editor_world"):
        world = ell.get_editor_world()

    sign_mis_6f = build_6f_prologue_level.ensure_6f_sign_assets(_fw_ctx())
    world_anchors_6f = build_6f_prologue_level.populate_6f_prologue_world(
        _fw_ctx(),
        world,
        bps,
        imported,
        sign_mis_6f,
        mi_lookup=mi_lookup,
        decal_mi_lookup=decal_mi_lookup,
        clutter_assets=clutter_assets,
        meshes=meshes,
        char_manifest=char_manifest,
        blender_props=blender_props,
    )
    build_1f_mechanics.spawn_1f_mechanics_actors(
        _fw_ctx(),
        world_anchors_6f,
        bps,
        imported,
        mi_lookup,
        retro_mat=retro_mat,
    )
    gm_bp = bps.get("gamemode")
    if gm_bp is not None and world is not None:
        try:
            ws = world.get_world_settings()
            if ws is not None:
                safe_set_prop(ws, "default_game_mode", gm_bp.generated_class())
                log_info("Bound GM_PTDemo to L_6F_Prologue WorldSettings.")
        except Exception as exc:
            log_warn(f"Failed to bind L_6F_Prologue WorldSettings GameMode: {exc}")

    if level_sub is not None and hasattr(level_sub, "save_current_level"):
        level_sub.save_current_level()
    elif ell is not None and hasattr(ell, "save_current_level"):
        ell.save_current_level()

    asset_save_directory(CONTENT_ROOT, only_if_is_dirty=dirty_only_save, recursive=True)
    log_info(f"Saved Original 6F Prologue level {MAP_6F_PATH} (dirty_only_save={dirty_only_save}).")


# ---------------------------------------------------------------------------
# Stage 5: Non-Blocking Slate-Tick 4-Camera Lumen HighResShot Capture
# ---------------------------------------------------------------------------
_CAPTURE_STATE: Dict[str, Any] = {}


def _composite_round4_gameplay_hud(shot_path: Path) -> None:
    """
    Composite the exact BP_PTHorrorHUD 1999 Chinese RGBA textures onto Shot 5's 1280x720 UE5 Lumen
    frame at the identical pixel layout drawn by BP_PTHorrorHUD::ReceiveDrawHUD (since UE5 editor
    HighResShot intentionally omits live Canvas HUD layers).
    """
    if not shot_path.is_file() or not HUD_SRC_DIR.is_dir():
        return
    comp_script = r'''
import sys
from pathlib import Path
from PIL import Image, ImageDraw

shot_p = Path(sys.argv[1])
hud_dir = Path(sys.argv[2])
base = Image.open(str(shot_p)).convert("RGBA")
W, H = base.size

# 1. Subtle crimson Red-Lamp edge vignette border (matches BP_PTHorrorHUD DrawRect edge frame)
ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
od = ImageDraw.Draw(ov)
for i in range(18):
    a = int(102 * ((18 - i) / 18.0) ** 1.6)
    od.rectangle([i, i, W - 1 - i, H - 1 - i], outline=(188, 16, 16, a), width=1)
base = Image.alpha_composite(base, ov)

def paste_hud(fname, x, y, w, h, alpha_scale=0.96):
    fp = hud_dir / fname
    if not fp.is_file():
        return
    im = Image.open(str(fp)).convert("RGBA").resize((w, h), Image.Resampling.LANCZOS)
    if alpha_scale < 0.99:
        r, g, b, a = im.split()
        a = a.point(lambda p: int(p * alpha_scale))
        im = Image.merge("RGBA", (r, g, b, a))
    base.alpha_composite(im, (x, y))

# 2. Exact BP_PTHorrorHUD layout (1280x720)
paste_hud("T_HUD_RecBadge.png", 24, 20, 424, 80, 0.93)
paste_hud("T_HUD_Progress_2.png", W - 364, 20, 340, 84, 0.94)
# Dynamic 74% flashlight battery bar inside top-right trough
bar_ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
bd = ImageDraw.Draw(bar_ov)
bd.rectangle([W - 288, 79, W - 288 + int(74.0 * 2.44), 90], fill=(224, 192, 108, 232))
# Center 3x3 bone-white crosshair dot
cx, cy = W // 2, H // 2
bd.rectangle([cx - 1, cy - 1, cx + 1, cy + 1], fill=(235, 230, 214, 185))
base = Image.alpha_composite(base, bar_ov)

# 3. Red-Lamp Taboo warning strip (top-center, clears top HUD bars cleanly)
paste_hud("T_HUD_RedLampBanner.png", cx - 310, 108, 620, 74, 0.96)

# 4. Compact 1999 102 Anomaly Meter Inspection Card (mid-left, leaves center Lin Suqiu + pouring rain + right hand 100% clear!)
paste_hud("T_HUD_Meter_102.png", 24, 206, 412, 292, 0.94)

base.convert("RGB").save(str(shot_p))
print("SHOT5_HUD_COMPOSITED")
'''
    try:
        proc = subprocess.run(
            ["python", "-c", comp_script, str(shot_path), str(HUD_SRC_DIR)],
            capture_output=True,
            text=True,
            timeout=25,
        )
        if proc.returncode == 0:
            log_info(f"Composited crisp 1999 Chinese HUD onto {shot_path.name}")
        else:
            log_warn(f"Shot 5 HUD composite stderr: {proc.stderr.strip()}")
    except Exception as exc:
        log_warn(f"Shot 5 HUD composite failed: {exc}")


def start_lumen_capture_sequence(shots_dir: Path) -> None:
    """
    Tick the live GPU editor viewport so Lumen GI/reflections and TSR converge cleanly,
    then capture 5x 1280x720 HighResShot PNGs (including Round 4 active horror Shot 5) and quit cleanly.
    """
    shots_dir.mkdir(parents=True, exist_ok=True)
    level_sub = get_subsystem("LevelEditorSubsystem")
    ell = getattr(unreal, "EditorLevelLibrary", None)
    # Alternate-map shots (e.g. Cam_06_TapeDesk -> /Game/Maps/L_TapeDesk): load that map instead of L_1F_PTDemo.
    shot_filter = os.environ.get("PT_DEMO_SHOTS", "1").strip()
    alt_spec: Optional[Dict[str, Any]] = None
    _tokens = [t.strip().lower() for t in shot_filter.split(",") if t.strip()]
    for _ci, _spec in enumerate(CAPTURE_CAMERAS):
        if not _spec.get("map"):
            continue
        _one = str(_ci + 1)
        _cn = _spec["name"].lower()
        _fn = _spec["filename"].lower()
        if any((tok == _one if tok.isdigit() else (tok in _cn or tok in _fn)) for tok in _tokens):
            alt_spec = _spec
            break
    if alt_spec is not None and level_sub is not None and hasattr(level_sub, "load_level") and asset_exists(alt_spec["map"]):
        log_info(f"Alternate-map capture: loading {alt_spec['map']} for {alt_spec['name']}")
        level_sub.load_level(alt_spec["map"])
    elif alt_spec is not None:
        log_warn(f"Alternate-map shot '{alt_spec['name']}' requested but {alt_spec['map']} does not exist yet.")
    if level_sub is not None and hasattr(level_sub, "load_level"):
        if alt_spec is None and asset_exists(MAP_PATH):
            level_sub.load_level(MAP_PATH)
    if level_sub is not None and hasattr(level_sub, "editor_set_game_view"):
        try:
            level_sub.editor_set_game_view(True)
        except Exception:
            pass

    actor_sub = get_subsystem("EditorActorSubsystem")
    if actor_sub is not None and hasattr(actor_sub, "get_all_level_actors"):
        all_actors = list(actor_sub.get_all_level_actors())
    elif ell is not None and hasattr(ell, "get_all_level_actors"):
        all_actors = list(ell.get_all_level_actors())
    else:
        all_actors = []
    actor_by_name = {a.get_actor_label(): a for a in all_actors if hasattr(a, "get_actor_label")}
    # Legacy native capture is only for corridor shots. Tape Desk always shows its real Retro volume.
    if (os.environ.get("PT_CAPTURE_NATIVE", "0").strip() == "1"
            and (alt_spec is None or alt_spec.get("map") != build_tape_desk.TAPE_MAP_PATH)):
        _disabled_ppv = 0
        for _a in all_actors:
            try:
                _lbl = _a.get_actor_label() if hasattr(_a, "get_actor_label") else ""
            except Exception:
                _lbl = ""
            if not _lbl:
                continue
            if _lbl.startswith("PPV_Retro540p") or "HorrorGrade" in _lbl:
                if safe_set_prop(_a, "enabled", False):
                    _disabled_ppv += 1
        log_info(f"PT_CAPTURE_NATIVE=1 -> disabled {_disabled_ppv} retro PostProcessVolume(s) for this capture.")
    if alt_spec is not None and alt_spec["name"] not in actor_by_name:
        _cam_rot = compute_look_at_rotator(alt_spec["location"], alt_spec["target"])
        _cam = spawn_actor(
            getattr(unreal, "CineCameraActor", unreal.CameraActor),
            alt_spec["location"],
            _cam_rot,
            label=alt_spec["name"],
        )
        if _cam is not None:
            build_tape_desk.configure_tape_desk_camera(_fw_ctx(), safe_get_prop(_cam, "camera_component"), alt_spec)
            actor_by_name[alt_spec["name"]] = _cam
    capture_only_rigs = [
        a for a in all_actors if hasattr(a, "get_actor_label") and a.get_actor_label() == "Hero_FP_CaptureViewmodelRig"
    ]

    ue_default_shots_dir = PROJECT_DIR / "Saved" / "Screenshots" / "WindowsEditor"
    # Filter shots via PT_DEMO_SHOTS (e.g. "1", "5", "1,5", "long_corridor", or "all").
    # Default when unset: Shot 1 ONLY (protects laptop GPU from unnecessary multi-shot sweeps!).
    shot_filter = os.environ.get("PT_DEMO_SHOTS", "1").strip()
    selected_indices: List[int] = []
    if shot_filter.lower() == "all":
        selected_indices = list(range(len(CAPTURE_CAMERAS)))
    else:
        tokens = [t.strip().lower() for t in shot_filter.split(",") if t.strip()]
        for cam_i, spec in enumerate(CAPTURE_CAMERAS):
            one_based = str(cam_i + 1)
            cname = spec["name"].lower()
            fname = spec["filename"].lower()
            if any(
                (tok == one_based if tok.isdigit() else (tok in cname or tok in fname))
                for tok in tokens
            ):
                selected_indices.append(cam_i)
        if not selected_indices:
            selected_indices = [0]

    queue: List[Dict[str, Any]] = []
    for cam_i in selected_indices:
        spec = CAPTURE_CAMERAS[cam_i]
        queue.append({
            "shot_idx": cam_i,
            "spec": spec,
            "actor": actor_by_name.get(spec["name"]),
            "out_file": str((shots_dir / spec["filename"]).resolve()),
            "ue_alt_file": str((ue_default_shots_dir / spec["filename"]).resolve()),
        })
    log_info(f"Lumen capture filter PT_DEMO_SHOTS='{shot_filter}' -> {len(queue)} shot(s): {[q['spec']['filename'] for q in queue]}")

    _CAPTURE_STATE.clear()
    _CAPTURE_STATE.update({
        "queue": queue,
        "index": 0,
        "phase": "warmup",
        "ticks": 0,
        "handle": None,
        "task": None,
        "level_sub": level_sub,
        "u_sub": get_subsystem("UnrealEditorSubsystem"),
        "ue_default_shots_dir": ue_default_shots_dir,
        "pre_existing_alt": set(),
        "capture_only_rigs": capture_only_rigs,
        "actor_by_name": actor_by_name,
    })

    def _set_bp_light_intensity(actor_label: str, comp_substr: str, intensity_val: float) -> None:
        act = _CAPTURE_STATE.get("actor_by_name", {}).get(actor_label)
        if act is None:
            return
        try:
            for lc in act.get_components_by_class(unreal.LightComponent):
                if comp_substr.lower() in lc.get_name().lower():
                    lc.set_intensity(float(intensity_val))
        except Exception as exc:
            log_warn(f"Capture light tune skipped ({actor_label}.{comp_substr}): {exc}")

    def _apply_shot_lighting(shot_idx: int) -> None:
        # Shots 0..3: baseline dark rainy-night chiaroscuro (zero storm flash / zero red-lamp / zero arc)
        # Shot 4 (Shot 5): true dark P.T. Red-Lamp Taboo vs icy exterior Storm Lightning contrast (zero blown-out hand!)
        is_horror_shot = shot_idx == 4
        _set_bp_light_intensity("BP_StormLightning_1F", "LightningWindowSpot", 1350.0 if is_horror_shot else 0.0)
        _set_bp_light_intensity("BP_StormLightning_1F", "LightningFacadePoint", 1100.0 if is_horror_shot else 0.0)
        _set_bp_light_intensity("BP_RedLampTaboo_1F", "RedTabooLightNear", 44.0 if is_horror_shot else 0.0)
        _set_bp_light_intensity("BP_RedLampTaboo_1F", "RedTabooLight", 48.0 if is_horror_shot else 0.0)
        _set_bp_light_intensity("Interact_MeterBox_1F", "SparkLight", 55.0 if is_horror_shot else 0.0)
        _set_bp_light_intensity("Light_Ceil_Bay3_SodiumPool", "PointLight", 0.0 if is_horror_shot else 82.0)
        _set_bp_light_intensity("Light_Bay2_Door101SoftFill", "PointLight", 0.0 if is_horror_shot else 24.0)
        _set_bp_light_intensity("Light_Hero_CorridorFlashlight", "SpotLight", 95.0 if is_horror_shot else 345.0)

    def _find_written_screenshot(item: Dict[str, Any]) -> Optional[Path]:
        out_path = Path(item["out_file"])
        if out_path.is_file() and out_path.stat().st_size > 1024:
            return out_path
        alt_path = Path(item["ue_alt_file"])
        if alt_path.is_file() and alt_path.stat().st_size > 1024:
            return alt_path
        alt_dir = _CAPTURE_STATE["ue_default_shots_dir"]
        if alt_dir.is_dir():
            stem = Path(item["spec"]["filename"]).stem.lower()
            for p in sorted(alt_dir.glob("*.png"), key=lambda x: x.stat().st_mtime, reverse=True):
                if p.stat().st_size > 1024 and (
                    stem in p.name.lower() or str(p) not in _CAPTURE_STATE["pre_existing_alt"]
                ):
                    return p
        return None

    def on_slate_tick(_delta_seconds: float) -> None:
        st = _CAPTURE_STATE
        st["ticks"] += 1
        idx = st["index"]
        if idx >= len(st["queue"]):
            finish_capture()
            return

        item = st["queue"][idx]
        spec = item["spec"]
        cam_shot_idx = int(item.get("shot_idx", idx))

        if st["phase"] == "warmup":
            if st["ticks"] == 1:
                _apply_shot_lighting(cam_shot_idx)
                show_rig = cam_shot_idx in (0, 4)
                cam_rot = compute_look_at_rotator(spec["location"], spec["target"])
                for rig_act in st.get("capture_only_rigs", []):
                    try:
                        if show_rig:
                            rig_act.set_actor_location_and_rotation(
                                unreal.Vector(*spec["location"]), cam_rot, False, True
                            )
                        rig_act.set_actor_hidden_in_game(not show_rig)
                        if hasattr(rig_act, "set_is_temporarily_hidden_in_editor"):
                            rig_act.set_is_temporarily_hidden_in_editor(not show_rig)
                    except Exception:
                        pass
                if st["level_sub"] is not None:
                    try:
                        if hasattr(st["level_sub"], "eject_pilot_level_actor"):
                            st["level_sub"].eject_pilot_level_actor()
                        if item["actor"] is not None and hasattr(st["level_sub"], "pilot_level_actor"):
                            st["level_sub"].pilot_level_actor(item["actor"])
                        if hasattr(st["level_sub"], "editor_set_game_view"):
                            st["level_sub"].editor_set_game_view(True)
                    except Exception as exc:
                        log_warn(f"Pilot camera warning for {spec['name']}: {exc}")
                if st["u_sub"] is not None and hasattr(st["u_sub"], "set_level_viewport_camera_info"):
                    try:
                        st["u_sub"].set_level_viewport_camera_info(
                            unreal.Vector(*spec["location"]),
                            cam_rot,
                        )
                    except Exception:
                        pass
            needed = 75 if idx == 0 else 48
            if st["ticks"] >= needed:
                alt_dir = st["ue_default_shots_dir"]
                st["pre_existing_alt"] = (
                    {str(p) for p in alt_dir.glob("*.png")} if alt_dir.is_dir() else set()
                )
                out_path = Path(item["out_file"])
                if out_path.is_file():
                    try:
                        out_path.unlink()
                    except Exception:
                        pass
                log_info(f"Capturing [{idx + 1}/{len(st['queue'])}] {spec['name']} -> {item['out_file']}")
                st["task"] = None
                try:
                    auto_lib = getattr(unreal, "AutomationLibrary", None)
                    if auto_lib is not None and hasattr(auto_lib, "take_high_res_screenshot"):
                        if item["actor"] is not None:
                            st["task"] = auto_lib.take_high_res_screenshot(
                                1280,
                                720,
                                item["out_file"],
                                camera=item["actor"],
                                force_game_view=True,
                            )
                        else:
                            st["task"] = auto_lib.take_high_res_screenshot(
                                1280,
                                720,
                                item["out_file"],
                                force_game_view=True,
                            )
                    else:
                        world = st["u_sub"].get_editor_world() if st["u_sub"] is not None else None
                        unreal.SystemLibrary.execute_console_command(world, "HighResShot 1280x720")
                except Exception as exc:
                    log_err(f"Screenshot trigger failed for {spec['name']}: {exc}")
                st["phase"] = "wait_write"
                st["ticks"] = 0
        elif st["phase"] == "wait_write":
            task_done = True
            if st["task"] is not None and hasattr(st["task"], "is_task_done"):
                try:
                    task_done = bool(st["task"].is_task_done())
                except Exception:
                    task_done = True
            found = _find_written_screenshot(item)
            out_path = Path(item["out_file"])
            if found is not None and found.resolve() != out_path.resolve():
                try:
                    shutil.copy2(str(found), str(out_path))
                except Exception as exc:
                    log_warn(f"Failed to copy screenshot {found} -> {out_path}: {exc}")
            has_file = out_path.is_file() and out_path.stat().st_size > 1024
            if (has_file and task_done and st["ticks"] >= 10) or st["ticks"] >= 120:
                if has_file:
                    if cam_shot_idx == 4:
                        _composite_round4_gameplay_hud(out_path)
                    log_info(
                        f"Saved [{idx + 1}/{len(st['queue'])}] {out_path.name} ({out_path.stat().st_size // 1024} KB)"
                    )
                else:
                    log_warn(f"Timed out waiting for screenshot {out_path.name} after {st['ticks']} ticks.")
                st["index"] += 1
                st["phase"] = "warmup"
                st["ticks"] = 0

    def finish_capture() -> None:
        _apply_shot_lighting(0)
        handle = _CAPTURE_STATE.get("handle")
        if handle is not None and hasattr(unreal, "unregister_slate_post_tick_callback"):
            try:
                unreal.unregister_slate_post_tick_callback(handle)
            except Exception:
                pass
            _CAPTURE_STATE["handle"] = None
        lvl = _CAPTURE_STATE.get("level_sub")
        if lvl is not None and hasattr(lvl, "eject_pilot_level_actor"):
            try:
                lvl.eject_pilot_level_actor()
            except Exception:
                pass
        log_info(f"5-angle 1280x720 Lumen capture finished -> {shots_dir}")
        if hasattr(unreal, "SystemLibrary") and hasattr(unreal.SystemLibrary, "quit_editor"):
            unreal.SystemLibrary.quit_editor()

    if hasattr(unreal, "register_slate_post_tick_callback"):
        _CAPTURE_STATE["handle"] = unreal.register_slate_post_tick_callback(on_slate_tick)
        log_info("Registered Slate post-tick Lumen capture state machine (5 cameras, 1280x720).")
    else:
        log_warn("register_slate_post_tick_callback unavailable; attempting direct screenshot fallback.")
        auto_lib = getattr(unreal, "AutomationLibrary", None)
        if auto_lib is not None:
            for item in queue:
                auto_lib.take_high_res_screenshot(1280, 720, item["out_file"], camera=item["actor"])


# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------
def parse_args(argv: List[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Xingfuli 404 UE5 P.T. Corridor Auto-Assembler")
    parser.add_argument(
        "--scope",
        type=str,
        default="",
        choices=["", "incremental", "gameplay-only", "level-only", "materials-only", "full"],
        help="Granular build scope (default: incremental via PT_DEMO_BUILD_SCOPE).",
    )
    parser.add_argument(
        "--force-reimport",
        action="store_true",
        help="Bypass Saved/build_cache.json and force reimport/recompile.",
    )
    parser.add_argument(
        "--shot",
        type=str,
        default="",
        help="Single or comma-separated shot index/name for capture (e.g. 1, 5, all).",
    )
    parser.add_argument(
        "--capture",
        action="store_true",
        help="After building, capture 1280x720 UE5 Lumen HighResShot PNG(s).",
    )
    parser.add_argument(
        "--capture-only",
        action="store_true",
        help="Skip asset/level build and only capture Lumen shot(s) of L_1F_PTDemo.",
    )
    parser.add_argument(
        "--shots-dir",
        type=str,
        default=str(DEFAULT_SHOTS_DIR),
        help="Output folder for 1280x720 Lumen HighResShot PNGs.",
    )
    parser.add_argument(
        "--validate-manifests",
        action="store_true",
        help="Offline check (standard Python): validate all manifest paths exist and are non-empty.",
    )
    args, _unknown = parser.parse_known_args(argv)
    return args


def _load_existing_assets_fast(
    asset_manifest: Dict[str, Any],
    mesh_manifest: Dict[str, Any],
    clutter_manifest: Optional[Dict[str, Any]],
    char_manifest: Optional[Dict[str, Any]],
) -> Tuple[Dict[str, Any], Dict[str, Any], Dict[str, Any], Dict[str, Any], Dict[str, Any], Dict[str, Any], Dict[str, Any]]:
    """Load already-imported /Game/ assets directly without touching source files or recompiling shaders."""
    imported: Dict[str, Any] = {"pbr": {}, "decals": {}, "hdris": {}, "audio": {}}
    for mat_id, mat in asset_manifest.get("materials", {}).items():
        dest_dir = mat.get("ue5_content_dir", f"/Game/Textures/{mat_id}")
        imported["pbr"][mat_id] = {
            mt: asset_load(f"{dest_dir}/T_{mat_id}_{mt}")
            for mt in mat.get("maps", {}).keys()
            if mt != "displacement"
        }
    for dec_id, dec in asset_manifest.get("decals", {}).items():
        dest_dir = dec.get("ue5_content_dir", "/Game/Textures/Decals")
        imported["decals"][dec_id] = {
            mt: asset_load(f"{dest_dir}/T_Decal_{dec_id}_{mt}") for mt in dec.get("maps", {}).keys()
        }
    for hdri_id, hdri in asset_manifest.get("hdris", {}).items():
        imported["hdris"][hdri_id] = asset_load(f"{HDRI_DEST_DIR}/{Path(hdri['file']).stem}")
    for aud_id in list(asset_manifest.get("audio", {}).keys()) + [
        "SFX_Heartbeat",
        "SFX_Sign_Check",
        "SFX_RedPen_Scratch",
        "SFX_Rule_Violation",
        "SFX_Walkie_Squelch",
        "SFX_Title_BGM_404",
    ] + [spec[0] for spec in build_1f_mechanics.AUDIO_1F_SPECS]:
        snd = asset_load(f"{AUDIO_DEST_DIR}/{aud_id}")
        if snd is not None:
            imported["audio"][aud_id] = snd

    meshes = {mid: asset_load(f"{MESH_DEST_DIR}/{mid}") for mid in mesh_manifest.get("meshes", {}).keys()}
    masters = {
        "arch": asset_load(f"{MAT_MASTER_DIR}/M_Arch_Master"),
        "skin_sss": asset_load(f"{MAT_MASTER_DIR}/M_Skin_SSS"),
        "ghost_hair": asset_load(f"{MAT_MASTER_DIR}/M_Ghost_Hair_Masked"),
        "paper_sss": asset_load(f"{MAT_MASTER_DIR}/M_Paper_Subsurface"),
        "paper_card": asset_load(f"{MAT_MASTER_DIR}/M_Paper_Subsurface_Card"),
        "enamel_card": asset_load(f"{MAT_MASTER_DIR}/M_Enamel_Plaque_Card"),
        "glass": asset_load(f"{MAT_MASTER_DIR}/M_Glass_Dirty"),
        "glass_opaque": asset_load(f"{MAT_MASTER_DIR}/M_Glass_OpaqueDark"),
        "rain_streak": asset_load(f"{MAT_MASTER_DIR}/M_Rain_Streak"),
        "emissive": asset_load(f"{MAT_MASTER_DIR}/M_Emissive_Bulb"),
        "flicker_lf": asset_load(f"{MAT_MASTER_DIR}/M_LightFunction_Flicker"),
        "emissive_flicker": asset_load(f"{MAT_MASTER_DIR}/M_Emissive_Bulb_Flicker"),
        "decal": asset_load(f"{MAT_MASTER_DIR}/M_Decal_Leak"),
    }
    mi_names = list(mesh_manifest.get("material_catalog", {}).keys()) + [
        "MI_Emissive_Bulb_Dead",
        "MI_Emissive_Bulb_WarmPool",
        "MI_Emissive_Bulb_Flicker",
        "MI_Breaker_Indicator_Red",
        "MI_Breaker_Indicator_Green",
        "MI_Rain_Streak_Near",
        "MI_Rain_Streak_Mid",
        "MI_Rain_Streak_Far",
    ]
    mi_lookup = {n: asset_load(f"{MAT_INST_DIR}/{n}") for n in mi_names}
    decal_mi_lookup = {
        dec_id: asset_load(f"{MAT_DECAL_DIR}/MI_Decal_{dec_id}")
        for dec_id in asset_manifest.get("decals", {}).keys()
    }

    clutter_assets: Dict[str, Any] = {"prop_meshes": {}, "prop_mis": {}, "cn_decal_mis": {}, "cn_decal_textures": {}}
    if clutter_manifest:
        for pid in clutter_manifest.get("props", {}).keys():
            clutter_assets["prop_meshes"][pid] = asset_load(f"{PROP_MESH_DEST_DIR}/{pid}")
        for mid in clutter_manifest.get("prop_materials", {}).keys():
            clutter_assets["prop_mis"][mid] = asset_load(f"{MAT_PROP_DIR}/{mid}")
        for did in clutter_manifest.get("chinese_decals", {}).keys():
            clutter_assets["cn_decal_mis"][did] = asset_load(f"{MAT_DECAL_CN_DIR}/MI_{did}")
            clutter_assets["cn_decal_textures"][did] = asset_load(f"{DECAL_CN_TEX_DEST_DIR}/T_{did}")

    char_assets: Dict[str, Any] = {"meshes": {}, "mis": {}, "skeletal_meshes": {}, "anims": {}}
    if char_manifest:
        for mid in char_manifest.get("meshes", {}).keys():
            char_assets["meshes"][mid] = asset_load(f"{CHAR_MESH_DEST_DIR}/{mid}")
        for cid, cspec in char_manifest.get("character_materials", {}).items():
            mname = cspec.get("ue5_material_instance", f"MI_{cid}")
            mobj = asset_load(f"{MAT_CHAR_DIR}/{mname}")
            char_assets["mis"][cid] = mobj
            char_assets["mis"][mname] = mobj
    sk_ghost_path = f"{CHAR_MESH_DEST_DIR}/SK_Ghost_LinSuqiu"
    if asset_exists(sk_ghost_path):
        sk_obj = asset_load(sk_ghost_path)
        if sk_obj is not None:
            char_assets["skeletal_meshes"]["SK_Ghost_LinSuqiu"] = sk_obj
    for anim_path in asset_list(CHAR_ANIM_DEST_DIR, recursive=False):
        anim_stem = str(anim_path).split(".", 1)[0].rsplit("/", 1)[-1]
        if anim_stem.startswith("AS_Lin_"):
            anim_obj = asset_load(anim_path)
            if anim_obj is not None:
                char_assets["anims"][anim_stem] = anim_obj

    return imported, meshes, masters, mi_lookup, decal_mi_lookup, clutter_assets, char_assets


def _load_existing_blueprints_fast() -> Dict[str, Any]:
    mapping = {
        "save_game": "SG_XingfuliSave",
        "game_instance": "GI_XingfuliGameInstance",
        "pc_game": "PC_PTGameController",
        "pc_main_menu": "PC_MainMenu",
        "hud_main_menu": "HUD_MainMenu",
        "gm_main_menu": "GM_MainMenu",
        "pawn": "BP_PTPlayerPawn",
        "door_1f": "BP_Door_1F",
        "key_1f": "BP_KeyPickup_1F",
        "battery_1f": "BP_BatteryPickup_1F",
        "story_note_1f": "BP_StoryNote_1F",
        "meter_box": "BP_MeterBox_1F",
        "wardrobe_1f": "BP_Wardrobe_1F",
        "knock_door_1f": "BP_KnockDoor_1F",
        "lin_suqiu_ai": "BP_LinSuqiuAI",
        "taboo_director": "BP_TabooDirector_1F",
        "tutorial_director": "BP_TutorialDirector_1F",
        "hud": "BP_PTHorrorHUD",
        "capture_rig": "BP_CaptureViewmodelRig",
        "gamemode": "GM_PTDemo",
        "flicker": "BP_FlickerLamp",
    }
    return {k: asset_load(f"{BP_DEST_DIR}/{bn}") for k, bn in mapping.items()}


def run_build_pipeline(scope: str = "incremental", force_reimport: bool = False) -> None:
    global _ACTIVE_BUILD_CACHE
    t0 = time.perf_counter()
    scope = (scope or "incremental").strip().lower()
    if scope == "full":
        force_reimport = True

    engine_ver = "unknown"
    sys_lib = getattr(unreal, "SystemLibrary", None)
    if sys_lib is not None and hasattr(sys_lib, "get_engine_version"):
        try:
            engine_ver = str(sys_lib.get_engine_version())
        except Exception:
            pass
    log_info(
        f"Starting Xingfuli 404 UE5 assembly (Engine={engine_ver}, Scope={scope}, ForceReimport={force_reimport}) from: {PROJECT_DIR}"
    )
    ok, counts, errors = validate_manifests_offline()
    if not ok:
        for err in errors:
            log_err(err)
        raise RuntimeError(f"Manifest validation failed with {len(errors)} error(s).")
    log_info(f"Manifest validation passed: {counts}")

    cache = BuildCache(BUILD_CACHE_PATH, force_reimport=force_reimport)
    _ACTIVE_BUILD_CACHE = cache
    try:
        asset_manifest, mesh_manifest = load_manifests()
        clutter_manifest = load_clutter_manifest()
        char_manifest = load_characters_manifest()

        if scope == "level-only":
            log_info("[Scope=level-only] Skipping all asset/material/Blueprint reimports; loading existing /Game/ assets...")
            imported, meshes, masters, mi_lookup, decal_mi_lookup, clutter_assets, char_assets = (
                _load_existing_assets_fast(asset_manifest, mesh_manifest, clutter_manifest, char_manifest)
            )
            audio_mix_director.run_audio_mix_pass(_fw_ctx(), imported)
            bps = _load_existing_blueprints_fast()
            blender_props = blender_1f_props.ensure_blender_1f_props_assets(_fw_ctx(), masters=masters)
            _retro_mpc, retro_mat = build_1f_mechanics.build_retro540p_postprocess_assets(_fw_ctx())
            colab_assets = import_colab_drops_incremental(masters, mi_lookup)
            build_pt_demo_level(
                asset_manifest,
                mesh_manifest,
                imported,
                meshes,
                mi_lookup,
                decal_mi_lookup,
                bps,
                clutter_manifest=clutter_manifest,
                clutter_assets=clutter_assets,
                char_manifest=char_manifest,
                colab_assets=colab_assets,
                dirty_only_save=True,
                retro_mat=retro_mat,
                blender_props=blender_props,
            )
            build_6f_prologue_level_map(
                imported,
                meshes,
                mi_lookup,
                decal_mi_lookup,
                bps,
                clutter_assets=clutter_assets,
                char_manifest=char_manifest,
                dirty_only_save=True,
                retro_mat=retro_mat,
                blender_props=blender_props,
            )
            build_game_framework.build_main_menu_level(
                _fw_ctx(), mesh_manifest, imported, meshes, mi_lookup, bps, char_assets=char_assets
            )
        elif scope == "gameplay-only":
            log_info("[Scope=gameplay-only] Skipping all base textures/meshes/materials; rebuilding HUD, Retro540p, Blueprints & Levels...")
            imported, meshes, masters, mi_lookup, decal_mi_lookup, clutter_assets, char_assets = (
                _load_existing_assets_fast(asset_manifest, mesh_manifest, clutter_manifest, char_manifest)
            )
            build_game_framework.import_framework_audio(_fw_ctx(), imported)
            build_1f_mechanics.import_1f_full_audio(_fw_ctx(), imported)
            audio_mix_director.run_audio_mix_pass(_fw_ctx(), imported)
            blender_props = blender_1f_props.ensure_blender_1f_props_assets(_fw_ctx(), masters=masters)
            _retro_mpc, retro_mat = build_1f_mechanics.build_retro540p_postprocess_assets(_fw_ctx())
            hud_texs = build_1f_mechanics.generate_and_import_1f_full_hud_textures(_fw_ctx())
            menu_texs = build_game_framework.generate_and_import_menu_hud_textures(_fw_ctx())
            bps = build_1f_mechanics.build_1f_mechanics_blueprints(
                _fw_ctx(),
                masters=masters,
                imported=imported,
                char_manifest=char_manifest,
                char_assets=char_assets,
                hud_texs=hud_texs,
                mi_lookup=mi_lookup,
                menu_texs=menu_texs,
                blender_props=blender_props,
            )
            colab_assets = import_colab_drops_incremental(masters, mi_lookup)
            build_pt_demo_level(
                asset_manifest,
                mesh_manifest,
                imported,
                meshes,
                mi_lookup,
                decal_mi_lookup,
                bps,
                clutter_manifest=clutter_manifest,
                clutter_assets=clutter_assets,
                char_manifest=char_manifest,
                colab_assets=colab_assets,
                dirty_only_save=True,
                retro_mat=retro_mat,
                blender_props=blender_props,
            )
            build_6f_prologue_level_map(
                imported,
                meshes,
                mi_lookup,
                decal_mi_lookup,
                bps,
                clutter_assets=clutter_assets,
                char_manifest=char_manifest,
                dirty_only_save=True,
                retro_mat=retro_mat,
                blender_props=blender_props,
            )
            build_game_framework.build_main_menu_level(
                _fw_ctx(), mesh_manifest, imported, meshes, mi_lookup, bps, char_assets=char_assets
            )
            build_tape_desk.build_tape_desk_all(
                _fw_ctx(), bps, imported, mi_lookup=mi_lookup, retro_mat=retro_mat
            )
        elif scope == "materials-only":
            log_info("[Scope=materials-only] Loading existing textures/meshes; updating changed materials only...")
            imported, meshes, _masters, _mi, _dmi, _clut, _char = _load_existing_assets_fast(
                asset_manifest, mesh_manifest, clutter_manifest, char_manifest
            )
            mi_lookup, _decal_mi_lookup, masters = build_all_material_instances(
                asset_manifest, mesh_manifest, imported
            )
            build_1f_mechanics.build_retro540p_postprocess_assets(_fw_ctx())
            bind_materials_to_meshes(mesh_manifest, meshes, mi_lookup)
            asset_save_directory(CONTENT_ROOT, only_if_is_dirty=True, recursive=True)
        else:
            # incremental (default) or full
            imported = import_all_textures_and_media(asset_manifest)
            build_1f_mechanics.import_1f_full_audio(_fw_ctx(), imported)
            audio_mix_director.run_audio_mix_pass(_fw_ctx(), imported)
            meshes = import_all_meshes(mesh_manifest)
            mi_lookup, decal_mi_lookup, masters = build_all_material_instances(
                asset_manifest, mesh_manifest, imported
            )
            _retro_mpc, retro_mat = build_1f_mechanics.build_retro540p_postprocess_assets(_fw_ctx())
            bind_materials_to_meshes(mesh_manifest, meshes, mi_lookup)
            clutter_assets = import_and_build_clutter_assets(clutter_manifest, masters, mi_lookup)
            char_assets = import_and_build_character_assets(char_manifest, masters, mi_lookup)
            blender_props = blender_1f_props.ensure_blender_1f_props_assets(_fw_ctx(), masters=masters)
            colab_assets = import_colab_drops_incremental(masters, mi_lookup)
            hud_texs = build_1f_mechanics.generate_and_import_1f_full_hud_textures(_fw_ctx())
            menu_texs = build_game_framework.generate_and_import_menu_hud_textures(_fw_ctx())
            bps = build_1f_mechanics.build_1f_mechanics_blueprints(
                _fw_ctx(),
                masters=masters,
                imported=imported,
                char_manifest=char_manifest,
                char_assets=char_assets,
                hud_texs=hud_texs,
                mi_lookup=mi_lookup,
                menu_texs=menu_texs,
                blender_props=blender_props,
            )
            build_pt_demo_level(
                asset_manifest,
                mesh_manifest,
                imported,
                meshes,
                mi_lookup,
                decal_mi_lookup,
                bps,
                clutter_manifest=clutter_manifest,
                clutter_assets=clutter_assets,
                char_manifest=char_manifest,
                colab_assets=colab_assets,
                dirty_only_save=(scope != "full"),
                retro_mat=retro_mat,
                blender_props=blender_props,
            )
            build_6f_prologue_level_map(
                imported,
                meshes,
                mi_lookup,
                decal_mi_lookup,
                bps,
                clutter_assets=clutter_assets,
                char_manifest=char_manifest,
                dirty_only_save=(scope != "full"),
                retro_mat=retro_mat,
                blender_props=blender_props,
            )
            build_game_framework.build_main_menu_level(
                _fw_ctx(), mesh_manifest, imported, meshes, mi_lookup, bps, char_assets=char_assets
            )
            # 102s Opening Cinema + 3D darkroom Tape Desk (own module, incremental cache aware)
            build_tape_desk.build_tape_desk_all(
                _fw_ctx(), bps, imported, mi_lookup=mi_lookup, retro_mat=retro_mat
            )

        # Level-transition phosphor curtain (L_Loading). Must run after the
        # framework (GI.GotoLoading) and all maps exist.
        if scope in ("incremental", "full", "gameplay-only", "level-only"):
            import build_case02
            build_case02.assemble()
            try:
                build_transition.build_transition(_fw_ctx())
            except Exception as exc:
                log_err(f"Loading curtain build failed (non-fatal): {exc}")

        cache.save()
        elapsed = time.perf_counter() - t0
        log_info(
            f"CACHE SUMMARY (scope={scope}, elapsed={elapsed:.1f}s): "
            f"assets_skipped={cache.stats['assets_skipped']}, assets_imported={cache.stats['assets_imported']}, "
            f"masters_skipped={cache.stats['masters_skipped']}, masters_rebuilt={cache.stats['masters_rebuilt']}, "
            f"mis_skipped={cache.stats['mis_skipped']}, mis_rebuilt={cache.stats['mis_rebuilt']}, "
            f"colab_packs={cache.stats['colab_packs']}, colab_assets={cache.stats['colab_assets']} "
            f"(cache -> {BUILD_CACHE_PATH})"
        )
        log_info("ALL DONE! /Game/Maps/L_MainMenu and /Game/Maps/L_1F_PTDemo are ready to play.")
    finally:
        _ACTIVE_BUILD_CACHE = None


def main() -> int:
    args = parse_args(sys.argv[1:])
    env_mode = os.environ.get("PT_DEMO_MODE", "").strip().lower()
    env_scope = os.environ.get("PT_DEMO_BUILD_SCOPE", "incremental").strip().lower()
    scope = (args.scope or env_scope or "incremental").strip().lower()
    force_reimport = bool(args.force_reimport) or os.environ.get("PT_DEMO_FORCE_REIMPORT", "").strip().lower() in (
        "1",
        "true",
        "yes",
    )
    if args.shot:
        os.environ["PT_DEMO_SHOTS"] = args.shot.strip()
    shots_dir = Path(args.shots_dir).resolve()

    if args.validate_manifests or not IN_UNREAL:
        ok, counts, errors = validate_manifests_offline()
        print(json.dumps({"ok": ok, "counts": counts, "errors": errors}, ensure_ascii=False, indent=2))
        return 0 if ok else 1

    if args.capture_only or env_mode == "capture":
        start_lumen_capture_sequence(shots_dir)
        return 0

    run_build_pipeline(scope=scope, force_reimport=force_reimport)

    if args.capture or env_mode == "build_and_capture":
        start_lumen_capture_sequence(shots_dir)

    return 0


if __name__ == "__main__":
    rc = main()
    if not IN_UNREAL:
        sys.exit(rc)

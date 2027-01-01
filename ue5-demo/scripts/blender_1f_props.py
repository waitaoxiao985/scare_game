#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
Xingfuli 404 (1999) — UE 5.9 Incremental Importer, Material Binder & Placement Contract
for 1F Blender Doors (Wood + Iron Real/Fake Unified) & 90s DD862 Meter Box.

Consumes:
  d:\scare_game\ue5-demo\RawAssets\BlenderProps_1F\manifest.json
  (produced by export_blender_doors_meters.py via Blender 4.5.17 headless)

UE5 Content Destinations:
  - StaticMeshes : /Game/Meshes/BlenderProps_1F/
      * SM_Blender_Door_Wood_Leaf       (124x5x238cm, pivot=(0,0,0) hinge-bottom, leaf +X, front +Y)
      * SM_Blender_Door_Iron_Leaf       (124x5x238cm, pivot=(0,0,0) hinge-bottom, leaf +X, front +Y,
                                         opaque frosted wired-glass behind upper bars for dead/sealed doors)
      * SM_Blender_Door_Iron_OpenGrille (124x5x238cm, identical pivot/bounds/scale, genuinely see-through
                                         upper 3D iron bars + thin translucent M_Blender_Door_ClearDirtyGlass)
      * SM_Blender_Door_Iron_Frame      (matching 90s angle-steel L-frame, exact same hinge-bottom pivot (0,0,0))
      * SM_Blender_MeterBox_90s         (cabinet ~46.4x20x58cm + conduits, pivot=(0,0,0) back-wall center, front +X)
      * SM_Blender_MeterBox_Led         (top-right ruby dome for BP_MeterBox_1F StatusLedMesh Red->Green swap)
      * SM_Blender_Wardrobe_Body/Left/Right (hollow wooden interior + true open 3D louver slats at Z=118..184cm)
      * SM_Blender_Window_Real          (160x115cm 1999 painted-green steel casement rain window w/ bars & M_Blender_Window_RainGlass)
      * SM_Blender_WalkieTalkie_90s     (1999 utility brick walkie-talkie, grip pivot (0,0,0), front -X_ue, PTT +Y_ue)
  - Textures     : /Game/Textures/BlenderProps_1F/
  - Materials    : /Game/Materials/BlenderProps_1F/

Public API (for build_pt_demo.py / build_1f_mechanics.py / build_1f_original_level.py):
  - load_blender_1f_props_manifest() -> dict
  - ensure_blender_1f_props_assets(ctx, masters=None) -> dict
  - get_door_leaf_spec(is_iron=False) -> dict
  - get_meter_box_spec() -> dict
  - compute_resident_door_placement(wall_cm, front_normal, wall_cm_offset_from_face_cm=5.5) -> dict
  - spawn_blender_resident_door(ctx, props_bundle, rd, folder="01_1F_Architecture/ResidentDoors")
  - apply_blender_door_to_bp_components(ctx, props_bundle, leaf_comp, handle_comps=()) -> dict
  - apply_blender_meterbox_to_bp_components(ctx, props_bundle, box_comp, glass_comp=None, led_comp=None, spark_light_comp=None) -> bool

Standalone offline self-test:
  python d:\scare_game\ue5-demo\scripts\blender_1f_props.py --self-test
"""

from __future__ import annotations

import argparse
import json
import math
import os
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

try:
    import unreal  # type: ignore

    IN_UNREAL = True
except ImportError:
    unreal = None  # type: ignore
    IN_UNREAL = False


# ==============================================================================
# 0. PATHS & UE5 DESTINATION CONSTANTS
# ==============================================================================
SCRIPT_PATH = Path(__file__).resolve()
UE5_DEMO_DIR = Path(os.environ.get("PT_DEMO_PROJECT_DIR", str(SCRIPT_PATH.parent.parent))).resolve()
BLENDER_PROPS_RAW_DIR = UE5_DEMO_DIR / "RawAssets" / "BlenderProps_1F"
BLENDER_PROPS_MANIFEST_PATH = BLENDER_PROPS_RAW_DIR / "manifest.json"

BLENDER_PROPS_MESH_DIR = "/Game/Meshes/BlenderProps_1F"
BLENDER_PROPS_TEX_DIR = "/Game/Textures/BlenderProps_1F"
BLENDER_PROPS_MAT_DIR = "/Game/Materials/BlenderProps_1F"

DOOR_WOOD_MESH_ID = "SM_Blender_Door_Wood_Leaf"
DOOR_IRON_MESH_ID = "SM_Blender_Door_Iron_Leaf"
DOOR_IRON_OPEN_GRILLE_MESH_ID = "SM_Blender_Door_Iron_OpenGrille"
DOOR_IRON_FRAME_MESH_ID = "SM_Blender_Door_Iron_Frame"
METER_BOX_MESH_ID = "SM_Blender_MeterBox_90s"
METER_LED_MESH_ID = "SM_Blender_MeterBox_Led"
WARDROBE_BODY_MESH_ID = "SM_Blender_Wardrobe_Body"
WARDROBE_LEFT_MESH_ID = "SM_Blender_Wardrobe_Left"
WARDROBE_RIGHT_MESH_ID = "SM_Blender_Wardrobe_Right"
WINDOW_REAL_MESH_ID = "SM_Blender_Window_Real"
WALKIE_TALKIE_MESH_ID = "SM_Blender_WalkieTalkie_90s"

ALL_MESH_IDS = (
    DOOR_WOOD_MESH_ID,
    DOOR_IRON_MESH_ID,
    DOOR_IRON_OPEN_GRILLE_MESH_ID,
    DOOR_IRON_FRAME_MESH_ID,
    METER_BOX_MESH_ID,
    METER_LED_MESH_ID,
    WARDROBE_BODY_MESH_ID,
    WARDROBE_LEFT_MESH_ID,
    WARDROBE_RIGHT_MESH_ID,
    WINDOW_REAL_MESH_ID,
    WALKIE_TALKIE_MESH_ID,
)


# ==============================================================================
# 1. PURE-PYTHON MANIFEST & COORDINATE CONTRACT HELPERS (ZERO UNREAL DEPENDENCY)
# ==============================================================================
def _normalize_deg(angle_deg: float) -> float:
    a = (float(angle_deg) + 180.0) % 360.0 - 180.0
    if a == -180.0:
        a = 180.0
    return round(a, 4)


def load_blender_1f_props_manifest() -> Dict[str, Any]:
    """Load RawAssets/BlenderProps_1F/manifest.json merged with wardrobe.json & windows_walkie.json."""
    if not BLENDER_PROPS_MANIFEST_PATH.is_file():
        raise FileNotFoundError(
            f"Missing Blender 1F props manifest: {BLENDER_PROPS_MANIFEST_PATH}. "
            "Run export_blender_doors_meters.py via Blender 4.5.17 headless first."
        )
    props = json.loads(BLENDER_PROPS_MANIFEST_PATH.read_text(encoding="utf-8"))
    props.setdefault("contracts", {})
    # Modular sidecar manifests (wardrobe + windows/walkie) refresh independently of doors/meters.
    for sidecar_name in ("wardrobe.json", "windows_walkie.json"):
        sidecar = BLENDER_PROPS_RAW_DIR / sidecar_name
        if sidecar.exists():
            extra = json.loads(sidecar.read_text(encoding="utf-8"))
            for category in ("materials", "meshes", "contracts"):
                if isinstance(extra.get(category), dict):
                    props.setdefault(category, {}).update(extra[category])
    return props


def get_door_leaf_spec(
    is_iron: bool = False,
    open_grille: bool = False,
    manifest: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Return exact UE5 dimensions, pivot, axes, and BP_Door_1F relative transform for Wood, sealed Iron, or OpenGrille Iron leaf."""
    mf = manifest if manifest is not None else load_blender_1f_props_manifest()
    if is_iron:
        mesh_id = DOOR_IRON_OPEN_GRILLE_MESH_ID if open_grille else DOOR_IRON_MESH_ID
    else:
        mesh_id = DOOR_WOOD_MESH_ID
    mesh_info = mf["meshes"][mesh_id]
    contract = mf["contracts"]["door_leaf"]
    return {
        "mesh_id": mesh_id,
        "ue5_mesh_path": f"{BLENDER_PROPS_MESH_DIR}/{mesh_id}",
        "is_iron": bool(is_iron),
        "is_open_grille": bool(is_iron and open_grille),
        "width_cm": float(contract["width_cm"]),
        "height_cm": float(contract["height_cm"]),
        "thickness_cm": float(contract["thickness_cm"]),
        "pivot": contract["pivot"],
        "leaf_span_axis": contract["leaf_span_axis"],
        "front_normal_axis": contract["front_normal_axis"],
        "relative_location_cm": list(mesh_info.get("bp_relative_location_cm", [0.0, 0.0, 0.0])),
        "relative_rotation_pyr": list(mesh_info.get("bp_relative_rotation_pyr", [0.0, 0.0, 0.0])),
        "relative_scale": list(mesh_info.get("bp_relative_scale", [1.0, 1.0, 1.0])),
        "has_builtin_handles": bool(mesh_info.get("has_builtin_handles", True)),
        "tris": int(mesh_info.get("tris", 0)),
        "bounds_min_cm": list(mesh_info.get("bounds_min_cm", [])),
        "bounds_max_cm": list(mesh_info.get("bounds_max_cm", [])),
    }


def get_wardrobe_spec(manifest: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Return exact UE5 paths, interior camera origin, open 3D louver slit bounds & look clamps for BP_Wardrobe_1F."""
    mf = manifest if manifest is not None else load_blender_1f_props_manifest()
    wc = mf.get("contracts", {}).get("wardrobe", {})
    return {
        "body_ue5_path": f"{BLENDER_PROPS_MESH_DIR}/{WARDROBE_BODY_MESH_ID}",
        "left_ue5_path": f"{BLENDER_PROPS_MESH_DIR}/{WARDROBE_LEFT_MESH_ID}",
        "right_ue5_path": f"{BLENDER_PROPS_MESH_DIR}/{WARDROBE_RIGHT_MESH_ID}",
        "camera_origin_local_cm": list(wc.get("camera_origin_local_cm", [6.0, 0.0, 148.0])),
        "slit_eye_height_z_cm": list(wc.get("slit_eye_height_z_cm", [128.0, 168.0])),
        "slit_full_z_range_cm": list(wc.get("slit_full_z_range_cm", [118.0, 184.0])),
        "interior_cavity_min_cm": list(wc.get("interior_cavity_min_cm", [-29.7, -45.0, 10.5])),
        "interior_cavity_max_cm": list(wc.get("interior_cavity_max_cm", [29.8, 45.0, 185.5])),
        "door_inner_face_x_cm": float(wc.get("door_inner_face_x_cm", 30.25)),
        "recommended_look_clamp_deg": dict(wc.get("recommended_look_clamp_deg", {})),
        "keep_doors_visible_when_hiding": bool(wc.get("keep_doors_visible_when_hiding", True)),
    }


def get_window_real_spec(manifest: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Return exact UE5 path, cutout bounds, material slots & custom cutout scale helper for SM_Blender_Window_Real."""
    mf = manifest if manifest is not None else load_blender_1f_props_manifest()
    wc = mf.get("contracts", {}).get("window_real", {})
    winfo = mf["meshes"][WINDOW_REAL_MESH_ID]
    return {
        "mesh_id": WINDOW_REAL_MESH_ID,
        "ue5_mesh_path": f"{BLENDER_PROPS_MESH_DIR}/{WINDOW_REAL_MESH_ID}",
        "nominal_cutout_cm": list(wc.get("nominal_cutout_cm", [160.0, 115.0])),
        "wall_surround_depth_cm": float(wc.get("wall_surround_depth_cm", 25.0)),
        "pivot": wc.get("pivot", "wall_cutout_center_0_0_0"),
        "interior_normal_axis": wc.get("interior_normal_axis", "+Y_ue"),
        "rain_glass_ue5_mi_path": wc.get("rain_glass_ue5_mi_path", f"{BLENDER_PROPS_MAT_DIR}/MI_Blender_Window_RainGlass"),
        "material_slots": list(winfo.get("material_slots", [])),
        "bounds_min_cm": list(winfo.get("bounds_min_cm", [])),
        "bounds_max_cm": list(winfo.get("bounds_max_cm", [])),
        "tris": int(winfo.get("tris", 0)),
    }


def get_walkie_talkie_spec(manifest: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Return exact UE5 path, grip pivot, material slots & recommended left-hand viewmodel transform."""
    mf = manifest if manifest is not None else load_blender_1f_props_manifest()
    wc = mf.get("contracts", {}).get("walkie_talkie", {})
    winfo = mf["meshes"][WALKIE_TALKIE_MESH_ID]
    return {
        "mesh_id": WALKIE_TALKIE_MESH_ID,
        "ue5_mesh_path": f"{BLENDER_PROPS_MESH_DIR}/{WALKIE_TALKIE_MESH_ID}",
        "pivot": wc.get("pivot", "left_hand_grip_origin_0_0_0"),
        "front_speaker_normal_axis": wc.get("front_speaker_normal_axis", "-X_ue"),
        "thumb_ptt_side_axis": wc.get("thumb_ptt_side_axis", "+Y_ue"),
        "tx_led_material_slot": wc.get("tx_led_material_slot", "M_Blender_Walkie_TxLed"),
        "tx_led_slot_index": int(wc.get("tx_led_slot_index", 3)),
        "material_slots": list(winfo.get("material_slots", [])),
        "bounds_min_cm": list(winfo.get("bounds_min_cm", [])),
        "bounds_max_cm": list(winfo.get("bounds_max_cm", [])),
        "tris": int(winfo.get("tris", 0)),
        "recommended_left_hand_viewmodel": dict(wc.get("recommended_left_hand_viewmodel", {})),
    }


def get_meter_box_spec(manifest: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Return exact UE5 dimensions, pivot, +X front contract, and BP_MeterBox_1F component offsets."""
    mf = manifest if manifest is not None else load_blender_1f_props_manifest()
    mb_info = mf["meshes"][METER_BOX_MESH_ID]
    led_info = mf["meshes"][METER_LED_MESH_ID]
    contract = mf["contracts"]["meter_box"]
    return {
        "cabinet_mesh_id": METER_BOX_MESH_ID,
        "cabinet_ue5_path": f"{BLENDER_PROPS_MESH_DIR}/{METER_BOX_MESH_ID}",
        "led_mesh_id": METER_LED_MESH_ID,
        "led_ue5_path": f"{BLENDER_PROPS_MESH_DIR}/{METER_LED_MESH_ID}",
        "cabinet_size_cm": list(contract["cabinet_size_cm"]),
        "total_size_with_conduit_cm": list(mb_info.get("total_size_with_conduit_cm", [])),
        "pivot": contract["pivot"],
        "front_normal_axis": contract["front_normal_axis"],
        "bp_cabinet_relative_location_cm": list(contract["bp_cabinet_relative_location_cm"]),
        "bp_cabinet_relative_rotation_pyr": [0.0, 0.0, 0.0],
        "bp_cabinet_relative_scale": list(contract.get("bp_cabinet_relative_scale", [1.0, 1.0, 1.0])),
        "bp_led_relative_location_cm": list(contract["bp_led_relative_location_cm"]),
        "bp_led_relative_scale": list(led_info.get("bp_relative_scale", [1.0, 1.0, 1.0])),
        "bp_spark_light_location_cm": list(contract["bp_spark_light_location_cm"]),
        "hide_legacy_glass_cube": bool(contract.get("hide_legacy_glass_cube", True)),
        "tris": int(mb_info.get("tris", 0)),
        "led_tris": int(led_info.get("tris", 0)),
    }


def compute_resident_door_placement(
    wall_cm: Sequence[float],
    front_normal: Sequence[float],
    wall_cm_offset_from_face_cm: float = 5.5,
    manifest: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Compute exact UE5 world placement for a fake Resident Door (103..106) using
    SM_Blender_Door_Iron_Leaf + SM_Blender_Door_Iron_Frame so it sits flush against
    the solid corridor wall face (zero gap, zero wall bleed, 100% identical to door-1f-tool!).

    Math verification:
      - Door leaf & frame share hinge-bottom pivot (0,0,0), span X_local in [0..124cm],
        corridor front faces +Y_local, back sits at Y_local=-2.5cm (leaf) / -2.8cm (frame).
      - Setting UE5 yaw = atan2(-nx, ny):
          local +X = (cos yaw, sin yaw, 0) = (ny, -nx, 0)  [wall tangent, left->right across door]
          local +Y = (-sin yaw, cos yaw, 0) = (nx, ny, 0)  [front_normal, into corridor!]
      - In 1F story_floors.json, rd['wall_cm'] lies 5.5cm into the corridor from the 18cm wall's inner face.
        So inner_wall_face = wall_cm - normal * wall_cm_offset_from_face_cm.
        Placing door center at inner_wall_face + normal * 2.5cm seats the leaf back (-2.5cm) flush on the wall
        and embeds the frame rear lip (-2.8cm) 0.3cm into the wall for a light-tight seam!
    """
    mf = manifest if manifest is not None else load_blender_1f_props_manifest()
    res_c = mf["contracts"]["resident_fake_door"]
    door_w = float(mf["contracts"]["door_leaf"]["width_cm"])
    half_w = door_w * 0.5  # 62.0 cm

    wx, wy = float(wall_cm[0]), float(wall_cm[1])
    nx, ny = float(front_normal[0]), float(front_normal[1])
    n_len = math.hypot(nx, ny)
    if n_len > 1e-6:
        nx /= n_len
        ny /= n_len

    # Yaw aligning local +Y -> (nx, ny) and local +X -> (ny, -nx)
    yaw_deg = _normalize_deg(math.degrees(math.atan2(-nx, ny)))
    rad = math.radians(yaw_deg)
    tx, ty = math.cos(rad), math.sin(rad)

    standoff = float(res_c.get("wall_standoff_from_inner_face_cm", 2.5))
    face_x = wx - nx * float(wall_cm_offset_from_face_cm)
    face_y = wy - ny * float(wall_cm_offset_from_face_cm)

    center_x = face_x + nx * standoff
    center_y = face_y + ny * standoff

    hinge_x = round(center_x - tx * half_w, 2)
    hinge_y = round(center_y - ty * half_w, 2)

    plaque_z = float(res_c.get("plaque_z_cm", 258.0))
    couplet_lat = float(res_c.get("couplet_lateral_offset_cm", 80.0))
    fu_z = float(res_c.get("fu_z_cm", 92.0))
    fu_standoff = float(res_c.get("fu_standoff_from_inner_face_cm", 5.6))

    # Wall-mounted signage & couplets cleanly outside the 140x246cm iron frame perimeter
    plaque_loc = (round(face_x + nx * 1.4, 2), round(face_y + ny * 1.4, 2), plaque_z)
    couplet_l = (
        round(face_x - tx * couplet_lat + nx * 1.0, 2),
        round(face_y - ty * couplet_lat + ny * 1.0, 2),
        134.0,
    )
    couplet_r = (
        round(face_x + tx * couplet_lat + nx * 1.0, 2),
        round(face_y + ty * couplet_lat + ny * 1.0, 2),
        134.0,
    )
    # Upside-down Fu sits cleanly on the lower solid iron panel front face (Z=92cm, standoff 5.6cm from wall face)
    fu_loc = (round(face_x + nx * fu_standoff, 2), round(face_y + ny * fu_standoff, 2), fu_z)

    return {
        "leaf_mesh_id": DOOR_IRON_MESH_ID,
        "frame_mesh_id": DOOR_IRON_FRAME_MESH_ID,
        "hinge_location_cm": (hinge_x, hinge_y, 0.0),
        "yaw_deg": yaw_deg,
        "scale": (1.0, 1.0, 1.0),
        "wall_inner_face_cm": (round(face_x, 2), round(face_y, 2), 0.0),
        "door_center_cm": (round(center_x, 2), round(center_y, 2), 0.0),
        "plaque_location_cm": plaque_loc,
        "couplet_left_cm": couplet_l,
        "couplet_right_cm": couplet_r,
        "fu_location_cm": fu_loc,
        "blackout_indicator_z_cm": float(res_c.get("blackout_indicator_z_cm", 254.0)),
    }


# ==============================================================================
# 2. UE 5.9 INCREMENTAL IMPORTER & MATERIAL BINDER
# ==============================================================================
def _resolve_master_materials(ctx: Any, masters: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    mat_dir = getattr(ctx, "MAT_MASTER_DIR", "/Game/Materials/Master")
    m_map = dict(masters) if isinstance(masters, dict) else {}
    for key, asset_name in (
        ("arch", "M_Arch_Master"),
        ("glass", "M_Glass_Dirty"),
        ("glass_opaque", "M_Glass_OpaqueDark"),
        ("emissive", "M_Emissive_Bulb"),
    ):
        if m_map.get(key) is None:
            path = f"{mat_dir}/{asset_name}"
            if ctx.asset_exists(path):
                m_map[key] = ctx.asset_load(path)
    return m_map


def _disable_nanite_and_configure_collision(ctx: Any, sm: Any, collision_mode: str) -> None:
    """Disable Nanite on lightweight (<2.5k tri) door/meter props (clean translucent glass!) and set collision."""
    if sm is None or not IN_UNREAL:
        return

    sm_sub = ctx.get_subsystem("StaticMeshEditorSubsystem") if hasattr(ctx, "get_subsystem") else None
    nanite_settings = None
    if sm_sub is not None and hasattr(sm_sub, "get_nanite_settings"):
        try:
            nanite_settings = sm_sub.get_nanite_settings(sm)
        except Exception:
            nanite_settings = None
    if nanite_settings is None:
        nanite_settings = ctx.safe_get_prop(sm, "nanite_settings")
    if nanite_settings is not None:
        ctx.safe_set_prop(nanite_settings, "enabled", False)
        if sm_sub is not None and hasattr(sm_sub, "set_nanite_settings"):
            try:
                sm_sub.set_nanite_settings(sm, nanite_settings, True)
            except Exception:
                ctx.safe_set_prop(sm, "nanite_settings", nanite_settings)
        else:
            ctx.safe_set_prop(sm, "nanite_settings", nanite_settings)

    if collision_mode == "complex_as_simple" and hasattr(unreal, "CollisionTraceFlag"):
        body_setup = ctx.safe_get_prop(sm, "body_setup")
        if body_setup is not None:
            ctx.safe_set_prop(
                body_setup,
                "collision_trace_flag",
                unreal.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE,
            )


def _import_single_fbx_incremental(ctx: Any, fbx_path: Path, mesh_id: str, collision_mode: str) -> Tuple[Optional[Any], bool]:
    """Incrementally import one triangulated FBX StaticMesh; returns (StaticMesh, was_cache_hit)."""
    ue5_path = f"{BLENDER_PROPS_MESH_DIR}/{mesh_id}"
    cache = getattr(ctx, "_ACTIVE_BUILD_CACHE", None)
    if cache is not None and hasattr(cache, "is_asset_cached") and cache.is_asset_cached(fbx_path, ue5_path):
        existing = ctx.asset_load(ue5_path)
        if existing is not None:
            cache.stats["assets_skipped"] = cache.stats.get("assets_skipped", 0) + 1
            return existing, True

    sm = None
    use_ic = bool(hasattr(ctx, "is_interchange_fbx_enabled") and ctx.is_interchange_fbx_enabled())
    if use_ic and hasattr(ctx, "import_fbx_via_interchange") and hasattr(ctx, "build_interchange_fbx_pipeline"):
        pipe = ctx.build_interchange_fbx_pipeline()
        sm = ctx.import_fbx_via_interchange(fbx_path, BLENDER_PROPS_MESH_DIR, mesh_id, pipe)
    if sm is None:
        opts = ctx.build_fbx_import_options(build_nanite=False)
        sm = ctx.run_import_task(
            fbx_path,
            BLENDER_PROPS_MESH_DIR,
            mesh_id,
            options=opts,
            expected_class=unreal.StaticMesh,
        )

    if sm is not None:
        _disable_nanite_and_configure_collision(ctx, sm, collision_mode)
        if cache is not None and hasattr(cache, "record_asset"):
            cache.record_asset(fbx_path, ue5_path)
            cache.stats["assets_imported"] = cache.stats.get("assets_imported", 0) + 1
    return sm, False


def _ensure_material_instance(
    ctx: Any,
    mel: Any,
    mat_id: str,
    spec: Dict[str, Any],
    masters: Dict[str, Any],
    tex_cache: Dict[str, Any],
) -> Optional[Any]:
    mi_name = f"MI_{mat_id[2:]}" if mat_id.startswith("M_") else f"MI_{mat_id}"
    master_key = str(spec.get("master", "arch"))
    parent_mat = masters.get(master_key) or masters.get("arch")
    if parent_mat is None:
        ctx.log_warn(f"[BlenderProps1F] Missing master material '{master_key}' for {mat_id}")
        return None

    mic = ctx.create_material_instance(mi_name, BLENDER_PROPS_MAT_DIR, parent_mat)
    if mic is None:
        return None

    if master_key == "glass":
        gt = spec.get("glass_tint", [0.14, 0.20, 0.17])
        mel.set_material_instance_vector_parameter_value(
            mic, "GlassTint", unreal.LinearColor(float(gt[0]), float(gt[1]), float(gt[2]), 1.0)
        )
        if "glass_metallic" in spec:
            mel.set_material_instance_scalar_parameter_value(
                mic, "GlassMetallic", float(spec["glass_metallic"])
            )
        if "glass_specular" in spec:
            mel.set_material_instance_scalar_parameter_value(
                mic, "GlassSpecular", float(spec["glass_specular"])
            )
        if "grime_scale" in spec:
            mel.set_material_instance_scalar_parameter_value(
                mic, "GrimeScale", float(spec["grime_scale"])
            )
        mel.set_material_instance_scalar_parameter_value(
            mic, "GlassOpacityMin", float(spec.get("glass_opacity_min", 0.10))
        )
        mel.set_material_instance_scalar_parameter_value(
            mic, "GlassOpacityMax", float(spec.get("glass_opacity_max", 0.18))
        )
        mel.set_material_instance_scalar_parameter_value(
            mic, "GlassRoughnessMin", float(spec.get("glass_roughness_min", 0.06))
        )
        mel.set_material_instance_scalar_parameter_value(
            mic, "GlassRoughnessMax", float(spec.get("glass_roughness_max", 0.14))
        )
        if "rain_sheen_color" in spec:
            rsc = spec["rain_sheen_color"]
            mel.set_material_instance_vector_parameter_value(
                mic, "RainSheenColor", unreal.LinearColor(float(rsc[0]), float(rsc[1]), float(rsc[2]), 1.0)
            )
        mel.set_material_instance_scalar_parameter_value(
            mic, "RainSheenIntensity", float(spec.get("rain_sheen_intensity", 0.0))
        )
    elif master_key == "emissive":
        et = spec.get("emissive_tint", [1.0, 0.08, 0.05])
        mel.set_material_instance_vector_parameter_value(
            mic, "EmissiveTint", unreal.LinearColor(float(et[0]), float(et[1]), float(et[2]), 1.0)
        )
        mel.set_material_instance_scalar_parameter_value(
            mic, "EmissiveIntensity", float(spec.get("emissive_intensity", 6.5))
        )
        mel.set_material_instance_scalar_parameter_value(
            mic, "Roughness", float(spec.get("roughness", 0.14))
        )
    else:
        # M_Arch_Master PBR binding (DirectX normal, unpacked R-channel Roughness/AO/Metallic)
        maps = spec.get("maps", {})
        if maps.get("albedo") and tex_cache.get(maps["albedo"]) is not None:
            mel.set_material_instance_texture_parameter_value(mic, "AlbedoTex", tex_cache[maps["albedo"]])
        if maps.get("normal") and tex_cache.get(maps["normal"]) is not None:
            mel.set_material_instance_texture_parameter_value(mic, "NormalTex", tex_cache[maps["normal"]])
        if maps.get("roughness") and tex_cache.get(maps["roughness"]) is not None:
            mel.set_material_instance_texture_parameter_value(mic, "RoughnessTex", tex_cache[maps["roughness"]])
        if maps.get("ao") and tex_cache.get(maps["ao"]) is not None:
            mel.set_material_instance_texture_parameter_value(mic, "AOTex", tex_cache[maps["ao"]])

        tint = spec.get("base_tint", [1.0, 1.0, 1.0])
        mel.set_material_instance_vector_parameter_value(
            mic, "BaseColorTint", unreal.LinearColor(float(tint[0]), float(tint[1]), float(tint[2]), 1.0)
        )
        mel.set_material_instance_scalar_parameter_value(mic, "TintStrength", float(spec.get("tint_strength", 0.0)))
        mel.set_material_instance_scalar_parameter_value(mic, "NormalStrength", float(spec.get("normal_strength", 1.0)))
        mel.set_material_instance_scalar_parameter_value(mic, "RoughnessMult", float(spec.get("roughness_mult", 0.92)))
        mel.set_material_instance_scalar_parameter_value(mic, "RoughnessAdd", 0.0)
        mel.set_material_instance_scalar_parameter_value(
            mic, "AOStrength", float(spec.get("ao_strength", 0.0)) if maps.get("ao") else 0.0
        )
        mel.set_material_instance_scalar_parameter_value(mic, "PuddleStrength", 0.0)
        mel.set_material_instance_scalar_parameter_value(mic, "UV_Tiling_U", 1.0)
        mel.set_material_instance_scalar_parameter_value(mic, "UV_Tiling_V", 1.0)

        if maps.get("metallic") and tex_cache.get(maps["metallic"]) is not None:
            mel.set_material_instance_texture_parameter_value(mic, "MetallicTex", tex_cache[maps["metallic"]])
            mel.set_material_instance_scalar_parameter_value(mic, "UseMetallicMap", 1.0)
            mel.set_material_instance_scalar_parameter_value(mic, "Metallic", 0.0)
            if hasattr(mel, "set_material_instance_static_switch_parameter_value"):
                mel.set_material_instance_static_switch_parameter_value(mic, "bUseMetallicMap", True)
        else:
            mel.set_material_instance_scalar_parameter_value(mic, "UseMetallicMap", 0.0)
            mel.set_material_instance_scalar_parameter_value(mic, "Metallic", float(spec.get("metallic", 0.0)))
            if hasattr(mel, "set_material_instance_static_switch_parameter_value"):
                mel.set_material_instance_static_switch_parameter_value(mic, "bUseMetallicMap", False)
        if hasattr(mel, "set_material_instance_static_switch_parameter_value"):
            mel.set_material_instance_static_switch_parameter_value(mic, "bUseWetPuddle", False)

        rim_c = spec.get("rim_color", [0.014, 0.022, 0.026])
        mel.set_material_instance_scalar_parameter_value(mic, "RimIntensity", float(spec.get("rim_intensity", 0.08)))
        mel.set_material_instance_vector_parameter_value(
            mic, "RimColor", unreal.LinearColor(float(rim_c[0]), float(rim_c[1]), float(rim_c[2]), 1.0)
        )

    mel.update_material_instance(mic)
    ctx.asset_save_loaded(mic, only_if_is_dirty=False)
    return mic


def ensure_blender_1f_props_assets(ctx: Any, masters: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """
    Incrementally import all Blender 1F Door & MeterBox FBX meshes and 1K PBR textures,
    build/update MaterialInstanceConstants, bind every mesh slot cleanly, and return bundle dict.
    """
    if not IN_UNREAL:
        raise RuntimeError("ensure_blender_1f_props_assets must be called inside Unreal Editor Python.")

    manifest = load_blender_1f_props_manifest()
    ctx.ensure_dir(BLENDER_PROPS_MESH_DIR)
    ctx.ensure_dir(BLENDER_PROPS_TEX_DIR)
    ctx.ensure_dir(BLENDER_PROPS_MAT_DIR)

    resolved_masters = _resolve_master_materials(ctx, masters)
    mel = unreal.MaterialEditingLibrary

    # 1) Import unique PNG textures incrementally (with DirectX normal & TC_MASKS setup)
    tex_cache: Dict[str, Any] = {}
    tex_imported_cnt = 0
    for _mat_id, spec in manifest.get("materials", {}).items():
        for map_type, rel_path in spec.get("maps", {}).items():
            if not rel_path or rel_path in tex_cache:
                continue
            src_png = (BLENDER_PROPS_RAW_DIR / rel_path).resolve()
            if not src_png.is_file():
                ctx.log_warn(f"[BlenderProps1F] Missing texture file: {src_png}")
                continue
            tex = ctx.run_import_task(src_png, BLENDER_PROPS_TEX_DIR, src_png.stem)
            if tex is not None:
                # Door/meter albedo & normal stay crisp at 1024; linear roughness/ao/metallic masks cap at 512!
                bp_cap = 512 if map_type in ("roughness", "ao", "metallic", "mask") else 1024
                cache = getattr(ctx, "_ACTIVE_BUILD_CACHE", None)
                was_hit = bool(cache is not None and getattr(cache, "_last_was_hit", False))
                ctx.configure_imported_texture(tex, map_type, "directx", max_size_override=bp_cap)
                if not was_hit:
                    tex_imported_cnt += 1
                tex_cache[rel_path] = tex

    # 2) Build/update all MaterialInstanceConstants
    mat_lookup: Dict[str, Any] = {}
    for mat_id, spec in manifest.get("materials", {}).items():
        mic = _ensure_material_instance(ctx, mel, mat_id, spec, resolved_masters, tex_cache)
        if mic is not None:
            mat_lookup[mat_id] = mic

    # 3) Import FBX StaticMeshes and bind every material slot deterministically
    mesh_lookup: Dict[str, Any] = {}
    for mesh_id, mspec in manifest.get("meshes", {}).items():
        fbx_path = (BLENDER_PROPS_RAW_DIR / mspec["fbx"]).resolve()
        if not fbx_path.is_file():
            ctx.log_warn(f"[BlenderProps1F] Missing FBX: {fbx_path}")
            continue
        col_mode = str(mspec.get("collision_mode", "simple_box"))
        sm, was_hit = _import_single_fbx_incremental(ctx, fbx_path, mesh_id, col_mode)
        if sm is None:
            ctx.log_warn(f"[BlenderProps1F] Failed to import StaticMesh '{mesh_id}' from {fbx_path}")
            continue

        # Ensure Nanite disabled & slots bound to /Game/Materials/BlenderProps_1F/*
        manifest_slots: List[str] = list(mspec.get("material_slots", []))
        static_mats = list(ctx.safe_get_prop(sm, "static_materials") or [])
        need_rebind = not was_hit
        if not need_rebind:
            for idx, _sm_slot in enumerate(static_mats):
                try:
                    cur_m = sm.get_material(idx)
                    if cur_m is None or BLENDER_PROPS_MAT_DIR not in cur_m.get_path_name():
                        need_rebind = True
                        break
                except Exception:
                    need_rebind = True
                    break

        if need_rebind:
            _disable_nanite_and_configure_collision(ctx, sm, col_mode)
            bound = 0
            for idx, sm_slot in enumerate(static_mats):
                sname = str(ctx.safe_get_prop(sm_slot, "material_slot_name", "") or "")
                clean_name = sname.split(".")[0]
                chosen = mat_lookup.get(sname) or mat_lookup.get(clean_name)
                if chosen is None and idx < len(manifest_slots):
                    chosen = mat_lookup.get(manifest_slots[idx])
                if chosen is not None:
                    try:
                        sm.set_material(idx, chosen)
                        bound += 1
                    except Exception:
                        ctx.safe_set_prop(sm_slot, "material_interface", chosen)
                        bound += 1
                else:
                    ctx.log_warn(f"[BlenderProps1F] Unmatched slot [{idx}] '{sname}' on {mesh_id}")
            if hasattr(sm, "post_edit_change"):
                try:
                    sm.post_edit_change()
                except Exception:
                    pass
            ctx.asset_save_loaded(sm, only_if_is_dirty=False)
            ctx.log_info(
                f"[BlenderProps1F] Bound {mesh_id} ({mspec.get('tris', 0)} tris): {bound}/{len(static_mats)} slots."
            )

        mesh_lookup[mesh_id] = sm

    ctx.log_info(
        f"[BlenderProps1F] Ready: {len(mesh_lookup)}/{len(ALL_MESH_IDS)} meshes, "
        f"{len(mat_lookup)} MIs, {len(tex_cache)} textures ({tex_imported_cnt} fresh)."
    )
    return {
        "meshes": mesh_lookup,
        "materials": mat_lookup,
        "textures": tex_cache,
        "manifest": manifest,
        "door_wood_spec": get_door_leaf_spec(is_iron=False, manifest=manifest),
        "door_iron_spec": get_door_leaf_spec(is_iron=True, open_grille=False, manifest=manifest),
        "door_iron_open_grille_spec": get_door_leaf_spec(is_iron=True, open_grille=True, manifest=manifest),
        "meter_spec": get_meter_box_spec(manifest=manifest),
        "wardrobe_spec": get_wardrobe_spec(manifest=manifest),
        "window_real_spec": get_window_real_spec(manifest=manifest),
        "walkie_talkie_spec": get_walkie_talkie_spec(manifest=manifest),
    }


def create_translucent_dirty_rain_glass_mi(
    ctx: Any,
    mi_name: str = "MI_Blender_Window_RainGlass",
    masters: Optional[Dict[str, Any]] = None,
    *,
    glass_tint: Sequence[float] = (0.10, 0.16, 0.19),
    opacity_min: float = 0.14,
    opacity_max: float = 0.28,
    roughness_min: float = 0.03,
    roughness_max: float = 0.14,
    specular: float = 0.85,
    grime_scale: float = 0.008,
    rain_sheen_color: Sequence[float] = (0.46, 0.72, 0.94),
    rain_sheen_intensity: float = 0.30,
) -> Optional[Any]:
    """Create or update a translucent dirty rain-glass MaterialInstanceConstant under BLENDER_PROPS_MAT_DIR."""
    if not IN_UNREAL:
        raise RuntimeError("create_translucent_dirty_rain_glass_mi must be called inside Unreal Editor Python.")
    ctx.ensure_dir(BLENDER_PROPS_MAT_DIR)
    resolved = _resolve_master_materials(ctx, masters)
    spec = {
        "master": "glass",
        "glass_tint": list(glass_tint),
        "glass_specular": float(specular),
        "grime_scale": float(grime_scale),
        "glass_opacity_min": float(opacity_min),
        "glass_opacity_max": float(opacity_max),
        "glass_roughness_min": float(roughness_min),
        "glass_roughness_max": float(roughness_max),
        "rain_sheen_color": list(rain_sheen_color),
        "rain_sheen_intensity": float(rain_sheen_intensity),
    }
    mat_id = mi_name[3:] if mi_name.startswith("MI_") else mi_name
    return _ensure_material_instance(ctx, unreal.MaterialEditingLibrary, f"M_{mat_id}", spec, resolved, {})


# ==============================================================================
# 3. ERGONOMIC BLUEPRINT & WORLD WIRING HELPERS (FOR VERIFIER INTEGRATION)
# ==============================================================================
def apply_blender_door_to_bp_components(
    ctx: Any,
    props_bundle: Dict[str, Any],
    leaf_comp: Any,
    handle_comps: Iterable[Any] = (),
) -> Dict[str, Any]:
    """
    Configure BP_Door_1F's DoorLeafMesh component to use SM_Blender_Door_Wood_Leaf at
    pivot (0,0,0), scale (1,1,1), hide legacy cylinder handles (since Blender doors have
    real 3D brass/iron handles baked in), and return {'wood_mesh', 'iron_mesh'} for BeginPlay swap.
    """
    meshes = props_bundle.get("meshes", {})
    wood_sm = meshes.get(DOOR_WOOD_MESH_ID)
    iron_sm = meshes.get(DOOR_IRON_MESH_ID)
    iron_open_sm = meshes.get(DOOR_IRON_OPEN_GRILLE_MESH_ID)
    if leaf_comp is not None and wood_sm is not None:
        ctx.safe_set_prop(leaf_comp, "static_mesh", wood_sm)
        ctx.safe_set_prop(leaf_comp, "relative_location", unreal.Vector(0.0, 0.0, 0.0))
        ctx.safe_set_prop(leaf_comp, "relative_rotation", unreal.Rotator(roll=0.0, pitch=0.0, yaw=0.0))
        ctx.safe_set_prop(leaf_comp, "relative_scale3d", unreal.Vector(1.0, 1.0, 1.0))
        ctx.safe_set_prop(leaf_comp, "cast_shadow", True)
        ctx.safe_set_prop(leaf_comp, "generate_overlap_events", False)
        if hasattr(unreal, "CanBeCharacterBase"):
            ctx.safe_set_prop(leaf_comp, "can_character_step_up_on", unreal.CanBeCharacterBase.ECB_NO)
        # Clear any legacy override materials so the StaticMesh's own Blender PBR slots render cleanly
        if hasattr(leaf_comp, "override_materials"):
            ctx.safe_set_prop(leaf_comp, "override_materials", [])
    for hc in handle_comps:
        if hc is not None:
            ctx.safe_set_prop(hc, "visible", False)
            ctx.safe_set_prop(hc, "hidden_in_game", True)
    return {"wood_mesh": wood_sm, "iron_mesh": iron_sm, "iron_open_grille_mesh": iron_open_sm}


def apply_blender_meterbox_to_bp_components(
    ctx: Any,
    props_bundle: Dict[str, Any],
    box_comp: Any,
    glass_comp: Optional[Any] = None,
    led_comp: Optional[Any] = None,
    spark_light_comp: Optional[Any] = None,
) -> bool:
    """
    Configure BP_MeterBox_1F components to use SM_Blender_MeterBox_90s (back flush on wall via X=-6cm)
    and SM_Blender_MeterBox_Led (top-right hex socket dome, material 0 swaps Red->Green on check),
    hiding the legacy black Cube MeterGlassWindow.
    """
    meshes = props_bundle.get("meshes", {})
    meter_sm = meshes.get(METER_BOX_MESH_ID)
    led_sm = meshes.get(METER_LED_MESH_ID)
    spec = props_bundle.get("meter_spec") or get_meter_box_spec(props_bundle.get("manifest"))
    if meter_sm is None or box_comp is None:
        return False

    cab_loc = spec["bp_cabinet_relative_location_cm"]
    ctx.safe_set_prop(box_comp, "static_mesh", meter_sm)
    ctx.safe_set_prop(box_comp, "relative_location", unreal.Vector(float(cab_loc[0]), float(cab_loc[1]), float(cab_loc[2])))
    ctx.safe_set_prop(box_comp, "relative_rotation", unreal.Rotator(roll=0.0, pitch=0.0, yaw=0.0))
    ctx.safe_set_prop(box_comp, "relative_scale3d", unreal.Vector(1.0, 1.0, 1.0))
    ctx.safe_set_prop(box_comp, "cast_shadow", True)
    ctx.safe_set_prop(box_comp, "affect_distance_field_lighting", False)
    ctx.safe_set_prop(box_comp, "generate_overlap_events", False)
    if hasattr(unreal, "CanBeCharacterBase"):
        ctx.safe_set_prop(box_comp, "can_character_step_up_on", unreal.CanBeCharacterBase.ECB_NO)
    if hasattr(box_comp, "override_materials"):
        ctx.safe_set_prop(box_comp, "override_materials", [])

    if glass_comp is not None and spec.get("hide_legacy_glass_cube", True):
        ctx.safe_set_prop(glass_comp, "visible", False)
        ctx.safe_set_prop(glass_comp, "hidden_in_game", True)
        ctx.safe_set_prop(glass_comp, "affect_distance_field_lighting", False)
        ctx.safe_set_prop(glass_comp, "generate_overlap_events", False)
        if hasattr(unreal, "CollisionEnabled"):
            try:
                glass_comp.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
            except Exception:
                pass

    if led_comp is not None:
        led_loc = spec["bp_led_relative_location_cm"]
        if led_sm is not None:
            ctx.safe_set_prop(led_comp, "static_mesh", led_sm)
            ctx.safe_set_prop(led_comp, "relative_scale3d", unreal.Vector(1.0, 1.0, 1.0))
        ctx.safe_set_prop(led_comp, "relative_location", unreal.Vector(float(led_loc[0]), float(led_loc[1]), float(led_loc[2])))
        ctx.safe_set_prop(led_comp, "cast_shadow", False)
        ctx.safe_set_prop(led_comp, "affect_distance_field_lighting", False)
        ctx.safe_set_prop(led_comp, "generate_overlap_events", False)
        if hasattr(unreal, "CanBeCharacterBase"):
            ctx.safe_set_prop(led_comp, "can_character_step_up_on", unreal.CanBeCharacterBase.ECB_NO)
        ctx.safe_set_prop(led_comp, "ld_max_draw_distance", 1800.0)
        if hasattr(unreal, "CollisionEnabled"):
            try:
                led_comp.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
            except Exception:
                pass

    if spark_light_comp is not None:
        spk = spec["bp_spark_light_location_cm"]
        ctx.safe_set_prop(spark_light_comp, "relative_location", unreal.Vector(float(spk[0]), float(spk[1]), float(spk[2])))

    return True


def spawn_blender_resident_door(
    ctx: Any,
    props_bundle: Dict[str, Any],
    rd: Dict[str, Any],
    folder: str = "01_1F_Architecture/ResidentDoors",
) -> Tuple[Optional[Any], Optional[Any], Dict[str, Any]]:
    """
    Spawn one wall-flush 1999 Resident Fake Door (103..106) using SM_Blender_Door_Iron_Leaf
    + SM_Blender_Door_Iron_Frame at the exact same hinge-bottom pivot & yaw, returning
    (leaf_actor, frame_actor, placement_dict) with updated plaque/couplet/Fu coordinates.
    """
    manifest = props_bundle.get("manifest")
    placement = compute_resident_door_placement(rd["wall_cm"], rd["front_normal"], manifest=manifest)
    meshes = props_bundle.get("meshes", {})
    leaf_sm = meshes.get(DOOR_IRON_MESH_ID)
    frame_sm = meshes.get(DOOR_IRON_FRAME_MESH_ID)
    unit_code = str(rd.get("unit_code", "103"))
    loc = placement["hinge_location_cm"]
    rot = unreal.Rotator(roll=0.0, pitch=0.0, yaw=float(placement["yaw_deg"]))

    leaf_act = None
    if leaf_sm is not None:
        leaf_act = ctx.spawn_actor(
            unreal.StaticMeshActor,
            loc,
            rot,
            label=f"ResidentIronDoor_{unit_code}",
            folder=folder,
        )
        if leaf_act is not None:
            smc = ctx.safe_get_prop(leaf_act, "static_mesh_component")
            if smc is not None:
                smc.set_static_mesh(leaf_sm)
                if hasattr(unreal, "ComponentMobility"):
                    ctx.safe_set_prop(smc, "mobility", unreal.ComponentMobility.STATIC)
                ctx.safe_set_prop(smc, "cast_shadow", True)
                ctx.safe_set_prop(smc, "generate_overlap_events", False)
                if hasattr(unreal, "CanBeCharacterBase"):
                    ctx.safe_set_prop(smc, "can_character_step_up_on", unreal.CanBeCharacterBase.ECB_NO)
            leaf_act.set_actor_scale3d(unreal.Vector(1.0, 1.0, 1.0))

    frame_act = None
    if frame_sm is not None:
        frame_act = ctx.spawn_actor(
            unreal.StaticMeshActor,
            loc,
            rot,
            label=f"ResidentIronDoorFrame_{unit_code}",
            folder=folder,
        )
        if frame_act is not None:
            smc = ctx.safe_get_prop(frame_act, "static_mesh_component")
            if smc is not None:
                smc.set_static_mesh(frame_sm)
                if hasattr(unreal, "ComponentMobility"):
                    ctx.safe_set_prop(smc, "mobility", unreal.ComponentMobility.STATIC)
                ctx.safe_set_prop(smc, "cast_shadow", True)
                ctx.safe_set_prop(smc, "affect_distance_field_lighting", False)
                ctx.safe_set_prop(smc, "generate_overlap_events", False)
                if hasattr(unreal, "CanBeCharacterBase"):
                    ctx.safe_set_prop(smc, "can_character_step_up_on", unreal.CanBeCharacterBase.ECB_NO)
                ctx.safe_set_prop(smc, "ld_max_draw_distance", 2200.0)
                if hasattr(smc, "set_cull_distance"):
                    try:
                        smc.set_cull_distance(2200.0)
                    except Exception:
                        pass
                if hasattr(unreal, "CollisionEnabled"):
                    try:
                        smc.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
                        smc.set_collision_profile_name("NoCollision", False)
                    except Exception:
                        pass
                    ctx.safe_set_prop(smc, "can_ever_affect_navigation", False)
            frame_act.set_actor_scale3d(unreal.Vector(1.0, 1.0, 1.0))

    return leaf_act, frame_act, placement


# ==============================================================================
# 4. STANDALONE OFFLINE SELF-TEST CLI
# ==============================================================================
def run_self_test() -> int:
    mf = load_blender_1f_props_manifest()
    missing_files: List[str] = []

    for mesh_id in ALL_MESH_IDS:
        assert mesh_id in mf["meshes"], f"Missing mesh entry in manifest: {mesh_id}"
        fbx = BLENDER_PROPS_RAW_DIR / mf["meshes"][mesh_id]["fbx"]
        if not fbx.is_file() or fbx.stat().st_size < 1024:
            missing_files.append(str(fbx))

    for mat_id, spec in mf["materials"].items():
        for mtype, rel in spec.get("maps", {}).items():
            p = BLENDER_PROPS_RAW_DIR / rel
            if not p.is_file() or p.stat().st_size < 128:
                missing_files.append(f"{mat_id}.{mtype}:{p}")

    assert not missing_files, f"Missing/empty exported files: {missing_files}"

    wood_spec = get_door_leaf_spec(is_iron=False, manifest=mf)
    iron_spec = get_door_leaf_spec(is_iron=True, open_grille=False, manifest=mf)
    iron_open_spec = get_door_leaf_spec(is_iron=True, open_grille=True, manifest=mf)
    meter_spec = get_meter_box_spec(manifest=mf)
    wardrobe_spec = get_wardrobe_spec(manifest=mf)
    window_spec = get_window_real_spec(manifest=mf)
    walkie_spec = get_walkie_talkie_spec(manifest=mf)

    assert abs(wood_spec["width_cm"] - 124.0) < 0.5
    assert abs(wood_spec["height_cm"] - 238.0) < 0.5
    assert abs(iron_spec["width_cm"] - 124.0) < 0.5
    assert abs(iron_spec["height_cm"] - 238.0) < 0.5
    assert iron_open_spec["bounds_min_cm"] == iron_spec["bounds_min_cm"]
    assert iron_open_spec["bounds_max_cm"] == iron_spec["bounds_max_cm"]
    assert wood_spec["pivot"] == "hinge_bottom_0_0_0"
    assert iron_spec["pivot"] == "hinge_bottom_0_0_0"
    assert meter_spec["pivot"] == "back_wall_center_0_0_0"
    assert meter_spec["front_normal_axis"] == "+X_ue"

    # Verify wardrobe camera origin sits cleanly inside hollow cavity & eye-height louver range
    cam = wardrobe_spec["camera_origin_local_cm"]
    cmin = wardrobe_spec["interior_cavity_min_cm"]
    cmax = wardrobe_spec["interior_cavity_max_cm"]
    assert cmin[0] < cam[0] < cmax[0] and cmin[1] < cam[1] < cmax[1] and cmin[2] < cam[2] < cmax[2]
    assert wardrobe_spec["slit_eye_height_z_cm"][0] <= cam[2] <= wardrobe_spec["slit_eye_height_z_cm"][1]

    # Verify real rain window & walkie-talkie contracts
    assert "M_Blender_Window_RainGlass" in window_spec["material_slots"]
    assert window_spec["nominal_cutout_cm"] == [160.0, 115.0]
    assert "M_Blender_Walkie_TxLed" in walkie_spec["material_slots"]
    assert walkie_spec["front_speaker_normal_axis"] == "-X_ue"

    # Verify resident door placement math for 103 (South wall, +X normal) and 106 (North wall, -X normal)
    p103 = compute_resident_door_placement((-145.5, 320.0, 0.0), (1.0, 0.0, 0.0), manifest=mf)
    p106 = compute_resident_door_placement((145.5, 960.0, 0.0), (-1.0, 0.0, 0.0), manifest=mf)
    assert p103["yaw_deg"] == -90.0, f"Unexpected 103 yaw: {p103['yaw_deg']}"
    assert p106["yaw_deg"] == 90.0, f"Unexpected 106 yaw: {p106['yaw_deg']}"
    # Inner face at X=-151.0 -> door center at X=-148.5 (leaf back at -151.0 flush on wall!)
    assert abs(p103["door_center_cm"][0] - (-148.5)) < 0.1, f"Unexpected 103 center: {p103['door_center_cm']}"
    assert abs(p106["door_center_cm"][0] - 148.5) < 0.1, f"Unexpected 106 center: {p106['door_center_cm']}"

    print(
        f"[BLENDER_1F_PROPS_SELF_TEST_OK] "
        f"meshes={len(ALL_MESH_IDS)}, mats={len(mf['materials'])}, "
        f"wood={wood_spec['tris']}t, iron={iron_spec['tris']}t, open_grille={iron_open_spec['tris']}t, "
        f"meter={meter_spec['tris']}t, win={window_spec['tris']}t, walkie={walkie_spec['tris']}t, "
        f"wardrobe_cam={cam}"
    )
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--self-test", action="store_true")
    args = ap.parse_args()
    if args.self_test:
        raise SystemExit(run_self_test())
    print("Use --self-test or import from UE5 build scripts.")

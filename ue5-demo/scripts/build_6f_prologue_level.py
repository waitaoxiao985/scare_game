#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Xingfuli 404 (1999) — UE 5.9 Data-Driven 6F Prologue / Tutorial Architectural & World Builder.

Single Source of Truth:
  ue5-demo/Data/story_floors.json  (floorNumber == 6: "8 字错位双环 · 404 室开放")

Architecture:
  - Reuses the exact coordinate conversion contract, sign/plaque Pillow renderers, sculpted
    architectural trim/frame builders, Blender 1F/6F props, and Millennium Dream (《千禧梦》)
    lighting/post-process discipline from build_1f_original_level.py.
  - Preserves the original 6F topology (67 slabs, 113 walls, 5 pushable doors incl. locked 404 iron
    door, 4 meters, 4 wardrobes, 6 batteries, 1 charred 404 brass key in 603 fire origin, 3 giant
    brush-paint wall signs, 5 enamel door plaques, Lao Zhou's shift slip).
  - Carefully respects linkedDoorId on 6F residentDoors (res-f6-01 -> door-6f-601,
    res-f6-404 -> door-6f-404) so flanking couplets/Fu/red shoes dress the doorway without blocking
    the pushable BP_Door_1F leaf.
  - Wires 6F tutorial_cues cleanly into BP_TutorialDirector_1F and up to 16 corridor/room lights
    into BP_TabooDirector_1F (so double-flash physics corridor flicker works on 6F too).

Standalone offline validation (zero GPU / zero Unreal Editor):
  python ue5-demo/scripts/build_6f_prologue_level.py --generate-signs --self-test
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

try:
    import unreal  # type: ignore

    IN_UNREAL = True
except ImportError:
    unreal = None  # type: ignore
    IN_UNREAL = False

import build_1f_original_level as f1lib  # type: ignore


# ---------------------------------------------------------------------------
# Paths & Constants
# ---------------------------------------------------------------------------
UE5_DEMO_DIR = f1lib.UE5_DEMO_DIR
SINGLEPLAYER_FLOORS_PATH = f1lib.SINGLEPLAYER_FLOORS_PATH
WALL_BRUSH_FONT_PATH = f1lib.WALL_BRUSH_FONT_PATH

SIGNS_6F_RAW_DIR = UE5_DEMO_DIR / "RawAssets" / "Floor6F_Signs"
SIGNS_6F_MANIFEST_PATH = SIGNS_6F_RAW_DIR / "6F_signs_manifest.json"
SIGNS_6F_TEX_DEST_DIR = "/Game/Textures/Floor6F_Signs"
SIGNS_6F_MAT_DEST_DIR = "/Game/Materials/Floor6F_Signs"
MAT_DECAL_CN_DIR = f1lib.MAT_DECAL_CN_DIR

FLOOR_HEIGHT_CM = f1lib.FLOOR_HEIGHT_CM
CEILING_HEIGHT_CM = f1lib.CEILING_HEIGHT_CM
PLAYER_EYE_HEIGHT_CM = f1lib.PLAYER_EYE_HEIGHT_CM
DOOR_CLEAR_WIDTH_CM = f1lib.DOOR_CLEAR_WIDTH_CM
DOOR_CLEAR_HEIGHT_CM = f1lib.DOOR_CLEAR_HEIGHT_CM
DADO_HEIGHT_CM = f1lib.DADO_HEIGHT_CM
WALL_THICKNESS_CM = f1lib.WALL_THICKNESS_CM
MIN_CLEARANCE_CM = f1lib.MIN_CLEARANCE_CM

# Hero Shot 8 framing down the iconic 6F 404 Corridor (Row 3, X=640, Y in [-640..+640]):
# Frames the locked Blender 404 Iron Door + crimson "404 室" plaque + faded couplets + red shoes on
# wet terrazzo puddles, wardrobe-6f-corridor & distant Lin Suqiu silhouette!
HERO_CAMERA_6F: Dict[str, Any] = {
    "name": "Cam_08_6F_PrologueCorridor",
    "filename": "08_ue5_6f_prologue_corridor.png",
    "location_cm": (565.0, -560.0, 148.0),
    "target_cm": (765.0, 110.0, 125.0),
    "focal_length_mm": 17.8,
    "aperture": 16.0,
    "focus_distance_cm": 640.0,
    "disable_dof": True,
}

SECONDARY_CAMERAS_6F: List[Dict[str, Any]] = [
    {
        "name": "Cam_08B_6F_SouthEntry",
        "filename": "08b_ue5_6f_south_entry.png",
        "location_cm": (-1275.0, 210.0, 150.0),
        "target_cm": (-1280.0, -1380.0, 128.0),
        "focal_length_mm": 18.0,
        "aperture": 11.0,
        "focus_distance_cm": 620.0,
        "disable_dof": True,
    },
    {
        "name": "Cam_08C_6F_LaoZhouRoom",
        "filename": "08c_ue5_6f_laozhou_room.png",
        "location_cm": (-415.0, -535.0, 146.0),
        "target_cm": (-225.0, -760.0, 96.0),
        "focal_length_mm": 21.0,
        "aperture": 8.0,
        "focus_distance_cm": 340.0,
        "disable_dof": True,
    },
]

# 4 Corner Corridor End Walls upgraded to Blender hero barred rain windows (ZERO signs on these 4 walls!)
EXTERIOR_HERO_WALL_OVERRIDES_6F: Dict[str, Dict[str, Any]] = {
    "wall-f6-0,9|1,9": {
        "mesh": "SM_Wall_Bay_Window",
        "label": "Hero_6F_SouthWestWindow",
        "interior_normal": (0.0, 1.0, 0.0),
        "center_cm": (-1280.0, -1440.0, 0.0),
    },
    "wall-f6-9,9|10,9": {
        "mesh": "SM_Wall_Bay_Window",
        "label": "Hero_6F_SouthEastWindow",
        "interior_normal": (0.0, -1.0, 0.0),
        "center_cm": (-1280.0, 1440.0, 0.0),
    },
    "wall-f6-1,0|1,1": {
        "mesh": "SM_Wall_Bay_Window",
        "label": "Hero_6F_NorthWestWindow",
        "interior_normal": (-1.0, 0.0, 0.0),
        "center_cm": (1440.0, -1280.0, 0.0),
    },
    "wall-f6-9,0|9,1": {
        "mesh": "SM_Wall_Bay_Window",
        "label": "Hero_6F_NorthEastWindow",
        "interior_normal": (-1.0, 0.0, 0.0),
        "center_cm": (1440.0, 1280.0, 0.0),
    },
}

# Verified genuine 6F exterior walls (VOID on exterior side) pierced with REAL see-through windows
EXTERIOR_CUTOUT_WINDOWS_6F: Dict[str, Dict[str, Any]] = {
    "wall-f6-7,3|8,3": {
        "label": "RealWin_6F_404Landing",
        "interior_normal": (0.0, -1.0, 0.0),
        "win_width_cm": 156.0,
        "sill_z_cm": 110.0,
        "lintel_z_cm": 225.0,
        "is_lightwell": True,
        "backdrop_dist_cm": 255.0,
        "light_cd": 240.0,
        "light_radius_cm": 540.0,
    },
    "wall-f6-2,6|2,7": {
        "label": "RealWin_6F_ZhouRoom",
        "interior_normal": (1.0, 0.0, 0.0),
        "win_width_cm": 156.0,
        "sill_z_cm": 110.0,
        "lintel_z_cm": 225.0,
        "is_lightwell": False,
        "backdrop_dist_cm": 440.0,
        "light_cd": 300.0,
        "light_radius_cm": 640.0,
    },
    "wall-f6-2,3|2,4": {
        "label": "RealWin_6F_603FireRoom",
        "interior_normal": (-1.0, 0.0, 0.0),
        "win_width_cm": 156.0,
        "sill_z_cm": 110.0,
        "lintel_z_cm": 225.0,
        "is_lightwell": False,
        "backdrop_dist_cm": 440.0,
        "light_cd": 300.0,
        "light_radius_cm": 640.0,
    },
    "wall-f6-4,0|4,1": {
        "label": "RealWin_6F_404Outer",
        "interior_normal": (-1.0, 0.0, 0.0),
        "win_width_cm": 160.0,
        "sill_z_cm": 110.0,
        "lintel_z_cm": 225.0,
        "is_lightwell": False,
        "backdrop_dist_cm": 520.0,
        "light_cd": 340.0,
        "light_radius_cm": 700.0,
    },
}

SIGN_ASSET_SPECS_6F: List[Dict[str, Any]] = [
    # 5 Giant Corridor Brush-Paint Signs (3 JSON signs + Spawn North Directory + Row 7 Cross-Corridor Guide)
    {
        "asset_id": "Sign_6F_Entry",
        "anchor_id": "sign-6f-entry",
        "kind": "brush_sign",
        "filename": "Sign_6F_Entry.png",
        "headline": "6F 404 错位双环",
        "subtext": "← 601 暗间 · 老周留宿间 →",
        "style": "entry_crimson",
        "size_px": (1760, 760),
        "dims_cm": (212.0, 90.0),
        "seed": 601,
    },
    {
        "asset_id": "Sign_6F_EntryNorth",
        "anchor_id": "sign-6f-entry-north",
        "kind": "brush_sign",
        "filename": "Sign_6F_EntryNorth.png",
        "headline": "← 老周留宿间 · 603",
        "subtext": "601 暗间电表 · 水表室 →",
        "style": "directional_crimson",
        "size_px": (1760, 760),
        "dims_cm": (204.0, 88.0),
        "seed": 604,
    },
    {
        "asset_id": "Sign_6F_MidCross",
        "anchor_id": "sign-6f-mid-cross",
        "kind": "brush_sign",
        "filename": "Sign_6F_MidCross.png",
        "headline": "← 老周留宿间 · 603",
        "subtext": "601 暗间电表 · 404 →",
        "style": "directional_crimson",
        "size_px": (1760, 760),
        "dims_cm": (204.0, 88.0),
        "seed": 605,
    },
    {
        "asset_id": "Sign_6F_West",
        "anchor_id": "sign-6f-w",
        "kind": "brush_sign",
        "filename": "Sign_6F_West.png",
        "headline": "← 老周留宿间 · 南廊",
        "subtext": "603 起火点 · 404 室 →",
        "style": "directional_crimson",
        "size_px": (1760, 760),
        "dims_cm": (214.0, 92.0),
        "seed": 602,
    },
    {
        "asset_id": "Sign_6F_East",
        "anchor_id": "sign-6f-e",
        "kind": "brush_sign",
        "filename": "Sign_6F_East.png",
        "headline": "← 水表控制室 · 404",
        "subtext": "601 猫眼暗间 · 南廊 →",
        "style": "directional_crimson",
        "size_px": (1720, 740),
        "dims_cm": (204.0, 88.0),
        "seed": 603,
    },
    # 5 Pushable Room Door Enamel Plaques (1:1 with 6F.doors)
    {
        "asset_id": "Plaque_6F_404",
        "anchor_id": "door-6f-404",
        "kind": "door_plaque",
        "filename": "Plaque_6F_404.png",
        "label": "404 室",
        "sublabel": "已封存 · 禁入",
        "variant": "crimson_industrial",
        "size_px": (768, 384),
        "dims_cm": (42.0, 21.0),
        "seed": 611,
    },
    {
        "asset_id": "Plaque_6F_603",
        "anchor_id": "door-6f-603",
        "kind": "door_plaque",
        "filename": "Plaque_6F_603.png",
        "label": "603 起火点",
        "sublabel": "幸福里四号楼 · 6F",
        "variant": "crimson_industrial",
        "size_px": (768, 384),
        "dims_cm": (40.0, 20.0),
        "seed": 612,
    },
    {
        "asset_id": "Plaque_6F_Water",
        "anchor_id": "door-6f-water",
        "kind": "door_plaque",
        "filename": "Plaque_6F_Water.png",
        "label": "水表控制室",
        "sublabel": "物业重地 · 6F",
        "variant": "crimson_industrial",
        "size_px": (768, 384),
        "dims_cm": (40.0, 20.0),
        "seed": 613,
    },
    {
        "asset_id": "Plaque_6F_Zhou",
        "anchor_id": "door-6f-zhou",
        "kind": "door_plaque",
        "filename": "Plaque_6F_Zhou.png",
        "label": "留宿间",
        "sublabel": "值班 · 老周",
        "variant": "green_enamel",
        "size_px": (768, 384),
        "dims_cm": (40.0, 20.0),
        "seed": 614,
    },
    {
        "asset_id": "Plaque_6F_601",
        "anchor_id": "door-6f-601",
        "kind": "door_plaque",
        "filename": "Plaque_6F_601.png",
        "label": "601 室",
        "sublabel": "猫眼暗间 · 分电表",
        "variant": "teal_enamel_hi",
        "size_px": (768, 384),
        "dims_cm": (42.0, 21.0),
        "seed": 615,
    },
]

# Verified wall-side enamel plaque offsets (+1 = right/+R tangent, -1 = left/-R tangent when facing door)
# Every plaque sits on a solid 98cm wall segment at Z=214..216cm (above couplets Z<=178cm, clear of +-72.4cm architrave).
DOOR_PLAQUE_SIDE_6F: Dict[str, float] = {
    "door-6f-zhou": 1.0,   # (-480, -542, 214) — visible from Col 3 & Row 7
    "door-6f-601": -1.0,   # (-480, 542, 214)  — approach side walking East along Row 7, 26cm above couplet
    "door-6f-603": 1.0,    # (160, -542, 214)  — approach side from center Col 4
    "door-6f-water": -1.0, # (160, 542, 216)   — approach side from center Col 6
    "door-6f-404": -1.0,   # (800, -98, 216)   — West/Hero Shot 8 side, 28cm above couplet & red shoes
}


def _compute_6f_door_plaque_placement(dr: Dict[str, Any]) -> Tuple[Tuple[float, float, float], Tuple[float, float]]:
    cx, cy, _ = dr["center_cm"]
    nx, ny, _ = dr["front_normal"]
    rx, ry = ny, -nx
    side_sign = float(DOOR_PLAQUE_SIDE_6F.get(dr["id"], 1.0))
    tangent_offset = 98.0
    pl_z = 216.0 if dr["is_iron"] else 214.0
    pl_loc = (
        round(cx + rx * side_sign * tangent_offset + nx * (WALL_THICKNESS_CM * 0.5 + 0.8), 2),
        round(cy + ry * side_sign * tangent_offset + ny * (WALL_THICKNESS_CM * 0.5 + 0.8), 2),
        pl_z,
    )
    spec = next((s for s in SIGN_ASSET_SPECS_6F if s["anchor_id"] == dr["id"]), None)
    pl_dims = tuple(spec["dims_cm"]) if spec is not None else (40.0, 20.0)
    return pl_loc, (float(pl_dims[0]), float(pl_dims[1]))


# ---------------------------------------------------------------------------
# Sign & Plaque Pillow Generator + UE5 Incremental Asset Import
# ---------------------------------------------------------------------------
def generate_6f_sign_pngs(force: bool = False) -> Dict[str, Any]:
    SIGNS_6F_RAW_DIR.mkdir(parents=True, exist_ok=True)
    prev_signs: Dict[str, Dict[str, Any]] = {}
    if SIGNS_6F_MANIFEST_PATH.is_file():
        try:
            prev_signs = json.loads(SIGNS_6F_MANIFEST_PATH.read_text(encoding="utf-8")).get("signs", {})
        except Exception:
            prev_signs = {}

    entries: Dict[str, Dict[str, Any]] = {}
    generated_count = 0

    for spec in SIGN_ASSET_SPECS_6F:
        asset_id = spec["asset_id"]
        spec_hash = f1lib._sign_spec_hash(spec)
        prev_hash = str((prev_signs.get(asset_id) or {}).get("spec_hash", ""))
        out_path = SIGNS_6F_RAW_DIR / spec["filename"]
        if force or not out_path.is_file() or out_path.stat().st_size == 0 or prev_hash != spec_hash:
            if spec["kind"] == "brush_sign":
                w, h = f1lib._render_brush_wall_sign(spec, out_path)
            else:
                w, h = f1lib._render_door_enamel_plaque(spec, out_path)
            generated_count += 1
        else:
            w, h = spec["size_px"]

        entries[asset_id] = {
            "asset_id": asset_id,
            "anchor_id": spec["anchor_id"],
            "kind": spec["kind"],
            "spec_hash": spec_hash,
            "png_rel": f"RawAssets/Floor6F_Signs/{spec['filename']}",
            "width_px": int(w),
            "height_px": int(h),
            "dims_cm": list(spec["dims_cm"]),
            "ue5_texture_path": f"{SIGNS_6F_TEX_DEST_DIR}/T_{asset_id}",
            "ue5_material_path": f"{SIGNS_6F_MAT_DEST_DIR}/MI_{asset_id}",
            "roughness": 0.86 if spec["kind"] == "brush_sign" else 0.22,
            "metallic": 0.0 if spec["kind"] == "brush_sign" else 0.16,
            "tint_rgba": [0.94, 0.92, 0.90, 1.0] if spec["kind"] == "brush_sign" else [0.95, 0.94, 0.92, 1.0],
        }

    manifest = {
        "schema_version": 2,
        "renderer_version": f1lib.SIGN_RENDERER_VERSION,
        "floor": 6,
        "font_primary": str(WALL_BRUSH_FONT_PATH),
        "asset_count": len(entries),
        "signs": entries,
    }
    SIGNS_6F_MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return {"manifest": manifest, "generated": generated_count, "manifest_path": str(SIGNS_6F_MANIFEST_PATH)}


def ensure_6f_sign_assets(ctx: Any) -> Dict[str, Any]:
    generate_6f_sign_pngs(force=False)

    manifest = json.loads(SIGNS_6F_MANIFEST_PATH.read_text(encoding="utf-8"))
    sign_entries = manifest.get("signs", {})

    ctx.ensure_dir(SIGNS_6F_TEX_DEST_DIR)
    ctx.ensure_dir(SIGNS_6F_MAT_DEST_DIR)

    textures: Dict[str, Any] = {}
    any_tex_reimported = False
    cache = getattr(ctx, "_ACTIVE_BUILD_CACHE", None)

    for asset_id, entry in sign_entries.items():
        src_png = (UE5_DEMO_DIR / entry["png_rel"]).resolve()
        tex_name = f"T_{asset_id}"
        tex = ctx.run_import_task(src_png, SIGNS_6F_TEX_DEST_DIR, tex_name)
        if tex is not None:
            was_hit = bool(cache is not None and getattr(cache, "_last_was_hit", False))
            if not was_hit:
                any_tex_reimported = True
                ctx.configure_imported_texture(tex, "albedo", "directx")
                ctx.safe_set_prop(tex, "srgb", True)
                ctx.asset_save_loaded(tex, only_if_is_dirty=False)
            textures[asset_id] = tex

    first_tex = next(iter(textures.values()), None)
    master_card = f1lib._ensure_masked_card_master(ctx, first_tex)

    mi_paths = [f"{SIGNS_6F_MAT_DEST_DIR}/MI_{aid}" for aid in sign_entries.keys()]
    fp = hashlib.sha256(json.dumps(sign_entries, sort_keys=True).encode("utf-8")).hexdigest()
    sign_mis: Dict[str, Any] = {"textures": textures, "manifest": manifest}

    if (
        cache is not None
        and not any_tex_reimported
        and cache.is_mi_group_cached("floor6f_signs", fp, mi_paths)
    ):
        for asset_id, entry in sign_entries.items():
            mi = ctx.asset_load(f"{SIGNS_6F_MAT_DEST_DIR}/MI_{asset_id}")
            if mi is not None:
                sign_mis[asset_id] = mi
                sign_mis[entry["anchor_id"]] = mi
        cache.stats["mis_skipped"] += len(sign_entries)
        ctx.log_info(f"Cache HIT: loaded {len(sign_entries)} 6F wall-sign & door-plaque MIs.")
        return sign_mis

    mel = unreal.MaterialEditingLibrary
    rebuilt = 0
    for asset_id, entry in sign_entries.items():
        tex = textures.get(asset_id)
        if tex is None:
            continue
        mi_name = f"MI_{asset_id}"
        mic = ctx.create_material_instance(mi_name, SIGNS_6F_MAT_DEST_DIR, master_card)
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
        cache.record_mi_group("floor6f_signs", fp)
        cache.stats["mis_rebuilt"] += rebuilt
    ctx.log_info(f"Built {rebuilt} 6F brush-paint wall-sign & enamel-plaque MaterialInstances.")
    return sign_mis


# ---------------------------------------------------------------------------
# Curated 6F Furniture & Grounded Clutter (Clearance-Verified >= 110cm)
# ---------------------------------------------------------------------------
def _curated_6f_built_furniture() -> List[Dict[str, Any]]:
    """
    Grounded 6F room furniture aligned with original 6F room functions:
      - Room A (老周留宿间, X=[-480,-160], Y=[-1120,-480]): Desk under story note + low bed
      - Room B (601 猫眼暗间, X=[-480,-160], Y=[480,1120]): Low wooden bed frame
      - Room C (603 起火点, X=[160,480], Y=[-1120,-480]): Compact charred support shelf under key-6f-404 + workbench
      - Room D (水表控制室, X=[160,480], Y=[480,1120]): Concrete utility sink / valve trough
      - Room E (404 室内部, X=[800,1440], Y=[-480,480]): Central wooden altar/table + charred bed along East wall
    """
    return [
        # Room A: Lao Zhou's Desk right against North wall (supports 6F Story Note at (-205, -640, 78))
        {
            "id": "Furn_6F_ZhouDesk",
            "center_cm": (-205.0, -640.0, 38.0),
            "size_cm": (64.0, 156.0, 76.0),
            "mat": "MI_Wood_AgedDoor",
            "room_key": "A",
            "style": "table",
            "is_support_surface": True,
        },
        # Room B (601): Wooden low bed along North-West interior corner (clear of door Y=640 & wardrobe Y=960)
        {
            "id": "Furn_6F_601Bed",
            "center_cm": (-225.0, 620.0, 26.0),
            "size_cm": (78.0, 178.0, 52.0),
            "mat": "MI_Wood_AgedDoor",
            "room_key": "B",
            "style": "bed",
            "is_support_surface": False,
        },
        # Room C (603 起火点): Compact support table directly beneath key-6f-404 at (295, -925, 88)
        {
            "id": "Furn_6F_603KeyShelf",
            "center_cm": (295.0, -925.0, 43.0),
            "size_cm": (54.0, 58.0, 86.0),
            "mat": "MI_Wood_PeelingPaint",
            "room_key": "C",
            "style": "workbench",
            "is_support_surface": True,
        },
        # Room C (603 起火点): Charred workbench along North wall (38cm+ clear of shot_room603 camera!)
        {
            "id": "Furn_6F_603Workbench",
            "center_cm": (438.0, -770.0, 40.0),
            "size_cm": (54.0, 144.0, 80.0),
            "mat": "MI_Wood_PeelingPaint",
            "room_key": "C",
            "style": "workbench",
            "is_support_surface": False,
        },
        # Room D (水表控制室): Concrete valve/wash trough along East wall (clear of door Y=640 & meter X=465,Y=640)
        {
            "id": "Furn_6F_WaterSink",
            "center_cm": (320.0, 1058.0, 42.0),
            "size_cm": (150.0, 64.0, 84.0),
            "mat": "MI_Concrete_StructuralDamp",
            "room_key": "D",
            "style": "wash_sink",
            "is_support_surface": False,
        },
        # Room E (404 室内部): Iconic central ritual/living table (clear >= 190cm from 404 door, wardrobe & meter)
        {
            "id": "Furn_6F_404CenterTable",
            "center_cm": (1115.0, 0.0, 38.0),
            "size_cm": (96.0, 106.0, 76.0),
            "mat": "MI_Wood_AgedDoor",
            "room_key": "E",
            "style": "table",
            "is_support_surface": True,
        },
        # Room E (404 室内部): Charred Luohan bed frame along East wall
        {
            "id": "Furn_6F_404CharredBed",
            "center_cm": (1260.0, 415.0, 26.0),
            "size_cm": (176.0, 76.0, 52.0),
            "mat": "MI_Wood_PeelingPaint",
            "room_key": "E",
            "style": "bed",
            "is_support_surface": False,
        },
    ]


def _curated_6f_clutter_placements() -> List[Dict[str, Any]]:
    """
    Grounded 1999 Blender clutter props across 6F corridors & all 5 rooms.
    Every floor prop maintains >= 110cm clearance from all 5 doors, 4 meters, and 4 wardrobes.
    """
    return [
        # --- Iconic Red Embroidered Shoes outside 404 Iron Door (Hero Shot 8 signature detail!) ---
        {
            "id": "Prop_6F_404RedShoes",
            "prop_id": "SM_Prop_RedEmbroideredShoes",
            "loc_cm": (726.0, -118.0, 0.0),
            "rot_pyr": (0.0, -168.0, 0.0),
            "scale": (1.08, 1.08, 1.08),
            "collision": False,
        },
        # --- Row 3: 404 Front Corridor (X=[480..800], Y=[-800..+800]) ---
        {
            "id": "Prop_6F_404CorrBucket",
            "prop_id": "SM_Prop_LeakBucket_Water",
            "loc_cm": (526.0, -245.0, 0.0),
            "rot_pyr": (0.0, 24.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
            "is_primary_bucket": True,
        },
        {
            "id": "Prop_6F_404CorrNotices",
            "prop_id": "SM_Prop_ScatteredNotices",
            "loc_cm": (638.0, -195.0, 0.2),
            "rot_pyr": (0.0, -26.0, 0.0),
            "scale": (1.04, 1.04, 1.0),
            "collision": False,
        },
        {
            "id": "Prop_6F_404CorrCoalCrate",
            "prop_id": "SM_Prop_CoalCrate_90s",
            "loc_cm": (748.0, -455.0, 0.0),
            "rot_pyr": (0.0, 90.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        # --- Row 9: South Entry Corridor (X=[-1440..-1120], Y=[-1440..+1440]) ---
        {
            "id": "Prop_6F_SouthEntryBike1",
            "prop_id": "SM_Prop_RustedBicycle_28",
            "loc_cm": (-1395.0, -460.0, 0.0),
            "rot_pyr": (0.0, 88.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        {
            "id": "Prop_6F_SouthEntryBoxes",
            "prop_id": "SM_Prop_CardboardBoxStack",
            "loc_cm": (-1382.0, 480.0, 0.0),
            "rot_pyr": (0.0, -12.0, 0.0),
            "scale": (1.06, 1.06, 1.06),
            "collision": True,
        },
        {
            "id": "Prop_6F_SouthEntryNotices",
            "prop_id": "SM_Prop_ScatteredNotices",
            "loc_cm": (-1240.0, -260.0, 0.2),
            "rot_pyr": (0.0, 18.0, 0.0),
            "scale": (1.02, 1.02, 1.0),
            "collision": False,
        },
        # --- West & East Outer Corridors ---
        {
            "id": "Prop_6F_WestCorrBike",
            "prop_id": "SM_Prop_RustedBicycle_28",
            "loc_cm": (320.0, -1395.0, 0.0),
            "rot_pyr": (0.0, 4.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        {
            "id": "Prop_6F_WestCorrSuitcase",
            "prop_id": "SM_Prop_VintageSuitcase",
            "loc_cm": (1360.0, -1020.0, 0.0),
            "rot_pyr": (0.0, 84.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        {
            "id": "Prop_6F_EastCorrBoxes",
            "prop_id": "SM_Prop_CardboardBoxStack",
            "loc_cm": (-640.0, 1385.0, 0.0),
            "rot_pyr": (0.0, 82.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        # --- Room A (老周留宿间) ---
        {
            "id": "Prop_6F_ZhouStool",
            "prop_id": "SM_Prop_WoodenStool_90s",
            "loc_cm": (-272.0, -640.0, 0.0),
            "rot_pyr": (0.0, 165.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        {
            "id": "Prop_6F_ZhouThermos",
            "prop_id": "SM_Prop_VintageThermos",
            "loc_cm": (-200.0, -582.0, 76.0),
            "rot_pyr": (0.0, 32.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": False,
            "on_table": True,
        },
        {
            "id": "Prop_6F_ZhouSuitcase",
            "prop_id": "SM_Prop_VintageSuitcase",
            "loc_cm": (-225.0, -845.0, 0.0),
            "rot_pyr": (0.0, 10.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        # --- Room B (601 猫眼暗间) ---
        {
            "id": "Prop_6F_601Stool",
            "prop_id": "SM_Prop_WoodenStool_90s",
            "loc_cm": (-330.0, 790.0, 0.0),
            "rot_pyr": (0.0, -35.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        {
            "id": "Prop_6F_601Notices",
            "prop_id": "SM_Prop_ScatteredNotices",
            "loc_cm": (-355.0, 620.0, 0.2),
            "rot_pyr": (0.0, 44.0, 0.0),
            "scale": (0.98, 0.98, 1.0),
            "collision": False,
        },
        # --- Room C (603 起火点) ---
        {
            "id": "Prop_6F_603Coal",
            "prop_id": "SM_Prop_CoalCrate_90s",
            "loc_cm": (385.0, -555.0, 0.0),
            "rot_pyr": (0.0, -14.0, 0.0),
            "scale": (1.04, 1.04, 1.04),
            "collision": True,
        },
        {
            "id": "Prop_6F_603GasCylinder",
            "prop_id": "SM_Prop_GasCylinder_90s",
            "loc_cm": (432.0, -945.0, 0.0),
            "rot_pyr": (0.0, 28.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        # --- Room D (水表控制室) ---
        {
            "id": "Prop_6F_WaterBucket",
            "prop_id": "SM_Prop_LeakBucket_Water",
            "loc_cm": (235.0, 960.0, 0.0),
            "rot_pyr": (0.0, -38.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        {
            "id": "Prop_6F_WaterBasin",
            "prop_id": "SM_Prop_EnamelWashbasin",
            "loc_cm": (415.0, 930.0, 0.0),
            "rot_pyr": (0.0, 16.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": False,
        },
        {
            "id": "Prop_6F_WaterMop",
            "prop_id": "SM_Prop_BroomAndMop",
            "loc_cm": (425.0, 525.0, 0.0),
            "rot_pyr": (0.0, 138.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": False,
        },
        # --- Room E (404 室内部) ---
        {
            "id": "Prop_6F_404Thermos",
            "prop_id": "SM_Prop_VintageThermos",
            "loc_cm": (1110.0, 22.0, 76.0),
            "rot_pyr": (0.0, -40.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": False,
            "on_table": True,
        },
        {
            "id": "Prop_6F_404Stool",
            "prop_id": "SM_Prop_WoodenStool_90s",
            "loc_cm": (1015.0, 25.0, 0.0),
            "rot_pyr": (0.0, 14.0, 0.0),
            "scale": (1.0, 1.0, 1.0),
            "collision": True,
        },
        {
            "id": "Prop_6F_404Suitcase",
            "prop_id": "SM_Prop_VintageSuitcase",
            "loc_cm": (950.0, -395.0, 0.0),
            "rot_pyr": (0.0, 6.0, 0.0),
            "scale": (1.02, 1.02, 1.02),
            "collision": True,
        },
        {
            "id": "Prop_6F_404Notices",
            "prop_id": "SM_Prop_ScatteredNotices",
            "loc_cm": (950.0, 195.0, 0.2),
            "rot_pyr": (0.0, -22.0, 0.0),
            "scale": (1.06, 1.06, 1.0),
            "collision": False,
        },
    ]


def _spawn_6f_millennium_purchased_props(ctx: Any) -> Dict[str, int]:
    """Dress 6F with purchased 1999 CN Furniture (C4D pack) + LP Street Trash props."""
    try:
        import millennium_assets as ma  # type: ignore
    except Exception:
        return {"cn90s_spawned": 0, "trash_spawned": 0}

    cn90s_meshes = ma.import_cn90s_furniture_assets(ctx)
    cn90s_spawned = 0
    trash_spawned = 0
    cube_sm = ctx.asset_load("/Engine/BasicShapes/Cube")
    blocker_batcher = f1lib._StaticInstanceBatcher()

    cn90s_placements = [
        # South Entry Corridor red payphone (visible immediately on 6F spawn!)
        ("CN90s_6F_Entry_RedPayphone", "SM_CN90s_RedPayphone", (-1424.0, -255.0, 148.0), -90.0, 1.05, True, False),
        # 404 Corridor red payphone (visible in Hero Shot 8!)
        ("CN90s_6F_404Corr_RedPayphone", "SM_CN90s_RedPayphone", (784.0, -255.0, 148.0), 90.0, 1.05, True, False),
        # Room A (老周留宿间): Retro olive fridge seated flush on West wall (keeps X=-480 real exterior window clear!)
        ("CN90s_6F_Zhou_RetroFridge", "SM_CN90s_RetroFridge", (-335.0, -1072.0, 0.0), 0.0, 0.98, True, True),
        ("CN90s_6F_Zhou_WallFan", "SM_CN90s_WallIronFan", (-174.0, -820.0, 214.0), 90.0, 0.95, False, False),
        ("CN90s_6F_Zhou_PhotoFrames", "SM_CN90s_PhotoFrames", (-174.0, -640.0, 174.0), 90.0, 0.95, False, False),
        # Room B (601 室): Sideboard + B&W CRT TV + Butterfly sewing machine
        ("CN90s_6F_601_CabinetTV", "SM_CN90s_CabinetTVSet", (-436.0, 910.0, 0.0), -90.0, 0.96, True, True),
        ("CN90s_6F_601_PhotoFrames", "SM_CN90s_PhotoFrames", (-462.0, 910.0, 184.0), -90.0, 0.95, False, False),
        # Room D (水表控制室): Bamboo washbasin stand
        ("CN90s_6F_Water_WashbasinStand", "SM_CN90s_WashbasinStand", (215.0, 825.0, 0.0), -90.0, 0.95, True, True),
        # Room E (404 室内部): Sideboard + CRT TV + sewing machine + framed family photos + wall fan
        ("CN90s_6F_404_CabinetTV", "SM_CN90s_CabinetTVSet", (842.0, -290.0, 0.0), -90.0, 1.0, True, True),
        ("CN90s_6F_404_SewingMachine", "SM_CN90s_SewingMachine", (1040.0, 430.0, 0.0), 180.0, 1.0, True, True),
        ("CN90s_6F_404_PhotoFrames", "SM_CN90s_PhotoFrames", (822.0, -290.0, 186.0), -90.0, 1.0, False, False),
        ("CN90s_6F_404_WallFan", "SM_CN90s_WallIronFan", (1412.0, 240.0, 214.0), 90.0, 0.95, False, False),
    ]
    for label, mesh_id, loc, yaw, scl, shd, col in cn90s_placements:
        sm = cn90s_meshes.get(mesh_id)
        if (
            ma.spawn_prop_with_pawn_blocker(
                ctx, sm, loc, yaw, scl, label, "02_6F_MillenniumFurniture", shd, col,
                blocker_batcher=blocker_batcher, blocker_group="Batch_6F_MillenniumPawnBlockers", cube_sm=cube_sm,
            )
            is not None
        ):
            cn90s_spawned += 1

    lp = ma.PALMETRO_LP_DIR
    trash_placements = [
        # 404 Corridor baseboard debris (Hero Shot 8 grounded realism — bulky bags/CRTs block player!)
        ("Trash_6F_404Corr_Bag01a", f"{lp}/SM_Trashbags_01a", (520.0, 210.0, 0.0), 32.0, 0.92, False, True),
        ("Trash_6F_404Corr_Scatter01a", f"{lp}/SM_Trash_Scatter_01a", (610.0, 95.0, 0.5), -18.0, 1.0, False, False),
        ("Trash_6F_404Corr_OldCRT", f"{lp}/SM_Trash_Tech_02a", (525.0, -420.0, 0.0), 14.0, 0.92, True, True),
        # South Entry Corridor debris along baseboards
        ("Trash_6F_Entry_Bag01b", f"{lp}/SM_Trashbags_01b", (-1395.0, -780.0, 0.0), -64.0, 0.90, False, True),
        ("Trash_6F_Entry_Scatter01c", f"{lp}/SM_Trash_Scatter_01c", (-1235.0, 155.0, 0.5), 28.0, 1.0, False, False),
        ("Trash_6F_Entry_Box03a", f"{lp}/SM_Trash_03a", (-1392.0, 820.0, 0.0), 140.0, 0.92, True, True),
        # Room C (603 起火点): Scorched discarded electronics & trash bag (clear of gas cylinder!)
        ("Trash_6F_603_Tech03a", f"{lp}/SM_Trash_Tech_03a", (225.0, -545.0, 0.0), -110.0, 0.92, True, True),
        ("Trash_6F_603_Bag01d", f"{lp}/SM_Trashbags_01d", (425.0, -1045.0, 0.0), 42.0, 0.88, False, True),
        # Room E (404 室内部): Abandoned dust/debris
        ("Trash_6F_404_Tech04a", f"{lp}/SM_Trash_Tech_04a", (855.0, 360.0, 0.0), -35.0, 0.90, True, True),
        ("Trash_6F_404_Scatter01a", f"{lp}/SM_Trash_Scatter_01a", (1185.0, -165.0, 0.5), 55.0, 1.0, False, False),
    ]
    for label, asset_path, loc, yaw, scl, shd, col in trash_placements:
        if not ctx.asset_exists(asset_path):
            continue
        sm = ctx.asset_load(asset_path)
        if (
            ma.spawn_prop_with_pawn_blocker(
                ctx, sm, loc, yaw, scl, label, "02_6F_StreetTrash", shd, col,
                blocker_batcher=blocker_batcher, blocker_group="Batch_6F_MillenniumPawnBlockers", cube_sm=cube_sm,
            )
            is not None
        ):
            trash_spawned += 1

    b_stats = blocker_batcher.flush(ctx)
    ctx.log_info(
        f"[6F_Prologue] Dressed 6F with {cn90s_spawned} 90s CN furniture + {trash_spawned} Street Trash props "
        f"(pawn_blockers={b_stats['instances_batched']})."
    )
    return {"cn90s_spawned": cn90s_spawned, "trash_spawned": trash_spawned}


# ---------------------------------------------------------------------------
# Data Loader: Exact 6F Topology in UE5 cm
# ---------------------------------------------------------------------------
def load_original_6f_data() -> Dict[str, Any]:
    if not SINGLEPLAYER_FLOORS_PATH.is_file():
        raise FileNotFoundError(f"Missing story_floors.json: {SINGLEPLAYER_FLOORS_PATH}")
    raw = json.loads(SINGLEPLAYER_FLOORS_PATH.read_text(encoding="utf-8"))
    f6_list = [f for f in raw.get("floors", []) if int(f.get("floorNumber", 0)) == 6]
    if not f6_list:
        raise ValueError("story_floors.json does not contain floorNumber == 6")
    f6 = f6_list[0]

    # Spawn
    sp = f6["spawn"]
    spawn_floor_cm = f1lib.three_to_ue(sp["x"], sp["z"], 0.0)
    spawn_ue = {
        "location_cm": spawn_floor_cm,
        "eye_location_cm": (spawn_floor_cm[0], spawn_floor_cm[1], PLAYER_EYE_HEIGHT_CM),
        "yaw_deg": f1lib.three_yaw_to_ue_yaw(sp.get("yaw", 0.0), is_object_rot_y=False),
        "pitch_deg": round(math.degrees(float(sp.get("pitch", 0.0))), 3),
    }

    # Slabs (67 cells)
    slabs_ue: List[Dict[str, Any]] = []
    for s in f6.get("slabs", []):
        cx, cy, _ = f1lib.three_to_ue(s["centerX"], s["centerZ"], 0.0)
        w_cm = round(float(s["depth"]) * 100.0, 2)
        d_cm = round(float(s["width"]) * 100.0, 2)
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

    # Walls (113 segments)
    walls_ue: List[Dict[str, Any]] = []
    for w in f6.get("walls", []):
        p1 = f1lib.three_to_ue(w["x1"], w["z1"], 0.0)
        p2 = f1lib.three_to_ue(w["x2"], w["z2"], 0.0)
        dx, dy = p2[0] - p1[0], p2[1] - p1[1]
        length_cm = round(math.hypot(dx, dy), 2)
        thickness_cm = round(float(w.get("thickness", 0.18)) * 100.0, 2)
        height_cm = round(float(w.get("height", 3.2)) * 100.0, 2)
        z_bottom_cm = round(float(w.get("yOffset", 0.0)) * 100.0, 2)
        cx = round((p1[0] + p2[0]) * 0.5, 2)
        cy = round((p1[1] + p2[1]) * 0.5, 2)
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
                "is_x_aligned": abs(dx) >= abs(dy),
                "is_room_wall": bool(w.get("isRoomWall", False)),
                "is_lintel": bool(w.get("isLintel", False)),
                "wall_theme": w.get("wallTheme", "corridor"),
            }
        )

    # Doors (5 pushable doors)
    doors_ue = [f1lib._compute_door_anchor(dr) for dr in f6.get("doors", [])]

    # Keys (1 charred 404 brass key in Room C 603 fire origin)
    keys_ue: List[Dict[str, Any]] = []
    for k in f6.get("keys", []):
        keys_ue.append(
            {
                "id": k["id"],
                "label": k.get("label", ""),
                "description": k.get("description", ""),
                "room_key": k.get("roomKey", ""),
                "location_cm": f1lib.three_to_ue(k["x"], k["z"], k.get("y", 0.88)),
                "support_table_top_z_cm": 86.0,
            }
        )

    # Meters (4 meter boxes: 601[Normal], 603[Anomaly], water[Normal], 404[Anomaly])
    meters_ue: List[Dict[str, Any]] = []
    for m in f6.get("meters", []):
        rot_y = float(m.get("rotY", 0.0))
        meters_ue.append(
            {
                "id": m["id"],
                "label": m.get("label", ""),
                "zone": m.get("zone", ""),
                "location_cm": f1lib.three_to_ue(m["x"], m["z"], m.get("y", 1.54)),
                "interact_cm": f1lib.three_to_ue(m.get("interactX", m["x"]), m.get("interactZ", m["z"]), 0.0),
                "front_normal": f1lib.three_rot_y_to_ue_normal(rot_y),
                "front_yaw_deg": f1lib.three_rot_y_to_ue_yaw(rot_y),
                "reading_text": m.get("readingText", ""),
                "manifest": m.get("manifest", {}),
            }
        )

    # Wardrobes (4 hideable wardrobes)
    wardrobes_ue: List[Dict[str, Any]] = []
    for wb in f6.get("wardrobes", []):
        rot_y = float(wb.get("rotY", 0.0))
        peek_yaw = float(wb.get("peekYaw", 0.0))
        wardrobes_ue.append(
            {
                "id": wb["id"],
                "label": wb.get("label", ""),
                "room_key": wb.get("roomKey", ""),
                "location_cm": f1lib.three_to_ue(wb["x"], wb["z"], 0.0),
                "inside_cm": f1lib.three_to_ue(wb.get("insideX", wb["x"]), wb.get("insideZ", wb["z"]), 0.0),
                "interact_cm": f1lib.three_to_ue(wb.get("interactX", wb["x"]), wb.get("interactZ", wb["z"]), 0.0),
                "front_normal": f1lib.three_rot_y_to_ue_normal(rot_y),
                "front_yaw_deg": f1lib.three_rot_y_to_ue_yaw(rot_y),
                "peek_yaw_deg": f1lib.three_yaw_to_ue_yaw(peek_yaw, is_object_rot_y=False),
            }
        )

    # Batteries (6 pickups)
    batteries_ue: List[Dict[str, Any]] = []
    for bat in f6.get("batteries", []):
        loc = f1lib.three_to_ue(bat["x"], bat["z"], 0.0)
        batteries_ue.append(
            {
                "id": bat["id"],
                "label": bat.get("label", ""),
                "zone": bat.get("zone", ""),
                "location_cm": (loc[0], loc[1], 12.0),
                "floor_cm": loc,
            }
        )

    # Resident Doors (601 & 404 — linkedDoorId means pushable BP_Door_1F occupies the doorway;
    # BP_KnockDoor_1F adds knockable trigger + blackout indicator without blocking collision!)
    resident_doors_ue: List[Dict[str, Any]] = []
    for rd in f6.get("residentDoors", []):
        rot_y = float(rd.get("rotY", 0.0))
        ucode = str(rd.get("unitCode", ""))
        resident_doors_ue.append(
            {
                "id": rd["id"],
                "unit_suffix": rd.get("unitSuffix", ""),
                "unit_code": ucode,
                "label": rd.get("label", ""),
                "wall": rd.get("wall", ""),
                "stand_cm": f1lib.three_to_ue(rd["x"], rd["z"], 0.0),
                "wall_cm": f1lib.three_to_ue(rd["wallX"], rd["wallZ"], 0.0),
                "front_normal": f1lib.three_rot_y_to_ue_normal(rot_y),
                "front_yaw_deg": f1lib.three_rot_y_to_ue_yaw(rot_y),
                "is_iron": bool(rd.get("isIron", True)),
                "linked_door_id": rd.get("linkedDoorId"),
                "has_red_shoes": bool(rd.get("hasRedShoes", False)),
                "is_blackout_target": ucode == "601",
                "plaque_asset_id": f"Plaque_6F_{ucode}",
            }
        )

    # Signs (3 JSON signs + Spawn North Directory + Row 7 Cross-Corridor Guide)
    sign_spec_by_anchor = {s["anchor_id"]: s for s in SIGN_ASSET_SPECS_6F if s["kind"] == "brush_sign"}
    signs_ue: List[Dict[str, Any]] = []
    for sg in f6.get("signs", []):
        rot_y = float(sg.get("rotY", 0.0))
        spec = sign_spec_by_anchor.get(sg["id"], {})
        loc_raw = f1lib.three_to_ue(sg["x"], sg["z"], sg.get("y", 1.9))
        loc_z = min(float(loc_raw[2]), 186.0)
        signs_ue.append(
            {
                "id": sg["id"],
                "asset_id": spec.get("asset_id", ""),
                "kind": sg.get("kind", "directional"),
                "text": spec.get("headline", sg.get("text", "")),
                "subtext": spec.get("subtext", sg.get("subtext", "")),
                "location_cm": (loc_raw[0], loc_raw[1], loc_z),
                "front_normal": f1lib.three_rot_y_to_ue_normal(rot_y),
                "front_yaw_deg": f1lib.three_rot_y_to_ue_yaw(rot_y),
                "dims_cm": tuple(spec.get("dims_cm", (204.0, 88.0))),
            }
        )
    for extra_id, extra_loc, extra_norm, extra_yaw in (
        ("sign-6f-entry-north", (-1133.0, 0.0, 182.0), (-1.0, 0.0, 0.0), 180.0),
        ("sign-6f-mid-cross", (-493.0, 0.0, 182.0), (-1.0, 0.0, 0.0), 180.0),
    ):
        espec = sign_spec_by_anchor.get(extra_id)
        if espec is not None:
            signs_ue.append(
                {
                    "id": extra_id,
                    "asset_id": espec["asset_id"],
                    "kind": "directional",
                    "text": espec["headline"],
                    "subtext": espec["subtext"],
                    "location_cm": extra_loc,
                    "front_normal": extra_norm,
                    "front_yaw_deg": extra_yaw,
                    "dims_cm": tuple(espec["dims_cm"]),
                }
            )

    # Lamps
    lamps_ue: List[Dict[str, Any]] = []
    for lp in f6.get("lamps", []):
        lamps_ue.append(
            {
                "id": lp["id"],
                "location_cm": f1lib.three_to_ue(lp["x"], lp["z"], 3.04),
                "is_room": bool(lp.get("isRoom", False)),
                "is_stairwell": bool(lp.get("isStairwell", False)),
            }
        )

    # Ghost Anchors + 100% Wall-Free 5-Point Central Inner-Ring Patrol Loop (passes right outside 404!)
    ghost_anchors_ue: List[Dict[str, Any]] = []
    for ga in f6.get("ghostAnchors", []):
        ghost_anchors_ue.append(
            {
                "id": ga["id"],
                "label": ga.get("label", ""),
                "zone": ga.get("zone", ""),
                "hide_cm": f1lib.three_to_ue(ga["hideX"], ga["hideZ"], 0.0),
                "peek_cm": f1lib.three_to_ue(ga["peekX"], ga["peekZ"], 0.0),
                "face_yaw_deg": f1lib.three_yaw_to_ue_yaw(ga.get("faceYaw", 0.0), is_object_rot_y=False),
                "lean_sign": int(ga.get("leanSign", 1)),
            }
        )
    patrol_loop_cm: List[Tuple[float, float, float]] = [
        (640.0, -320.0, 0.0),   # Row 3 Col 4 (404 Front Corridor West)
        (640.0, 0.0, 0.0),      # Row 3 Col 5 (Directly outside 404 Iron Door!)
        (640.0, 320.0, 0.0),    # Row 3 Col 6 (404 Front Corridor East)
        (-640.0, 320.0, 0.0),   # Row 7 Col 6 (Lower Cross Corridor East)
        (-640.0, -320.0, 0.0),  # Row 7 Col 4 (Lower Cross Corridor West)
    ]

    # TAPE-00 takes place before the sixth confession page was written.
    note_meta = raw["prologue"]["dutySlip"]
    story_note_ue = {
        "id": "note-6f",
        "floor": 6,
        "title": note_meta["title"],
        "date_stamp": note_meta["dateStamp"],
        "author": note_meta["author"],
        "short_label": "夜班交接单",
        "room_label": (f6.get("storyNotePos") or {}).get("roomLabel", "老周留宿间"),
        "location_cm": (-205.0, -640.0, 78.0),
        "table_top_z_cm": 76.0,
        "paragraphs": list(note_meta.get("paragraphs", [])),
        "margin_note": note_meta["marginNote"],
    }

    # 6F Tutorial Visual Landmark Anchors (wired into BP_TutorialDirector_1F!)
    zhou_door = next((d for d in doors_ue if d["id"] == "door-6f-zhou"), None)
    if zhou_door is not None:
        zc = zhou_door["center_cm"]
        zn = zhou_door["front_normal"]
        duty_door_beacon_cm = (round(zc[0] + zn[0] * 70.0, 2), round(zc[1] + zn[1] * 70.0, 2), 0.0)
    else:
        duty_door_beacon_cm = (-550.0, -640.0, 0.0)

    key_table_cm = tuple(keys_ue[0]["location_cm"]) if keys_ue else (295.0, -925.0, 88.0)
    # Closest unlocked normal meter from both Spawn (6 steps, 2 turns) and Lao Zhou Room (straight East along Row 7)
    m601 = next((m for m in meters_ue if m["id"] == "meter-6f-601"), None)
    foyer_meter_cm = tuple(m601["interact_cm"]) if m601 is not None else (-320.0, 1025.0, 0.0)
    # Align Step 5 wardrobe directly beside Step 3's 601 meter (wardrobe-6f-601 is only 71cm away inside Room B!)
    w_601 = next((w for w in wardrobes_ue if w["id"] == "wardrobe-6f-601"), None)
    nearest_wardrobe_cm = tuple(w_601["interact_cm"]) if w_601 is not None else (-292.0, 960.0, 0.0)
    ghost_demo_spawn_cm = (640.0, 320.0, 0.0)

    tutorial_cues = {
        "duty_door_beacon_cm": duty_door_beacon_cm,
        "key_table_cm": key_table_cm,
        "foyer_meter_cm": foyer_meter_cm,
        "nearest_wardrobe_cm": nearest_wardrobe_cm,
        "ghost_demo_spawn_cm": ghost_demo_spawn_cm,
    }

    return {
        "schema_version": 1,
        "floor_number": 6,
        "topology_title": f6.get("topologyTitle", "8 字错位双环 · 404 室开放"),
        "topology_subtitle": f6.get("topologySubtitle", ""),
        "coordinate_contract": {
            "three_to_ue": "X_cm = -z_m * 100, Y_cm = x_m * 100, Z_cm = y_m * 100",
            "floor_z_cm": FLOOR_HEIGHT_CM,
            "ceiling_z_cm": CEILING_HEIGHT_CM,
            "player_eye_z_cm": PLAYER_EYE_HEIGHT_CM,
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
        "ghost_initial_cm": (640.0, 420.0, 0.0),
        "ghost_initial_yaw_deg": -90.0,
        "story_note": story_note_ue,
        "tutorial_cues": tutorial_cues,
        "clutter_placements": _curated_6f_clutter_placements(),
        "built_furniture": _curated_6f_built_furniture(),
        "hero_camera": dict(HERO_CAMERA_6F),
        "secondary_cameras": [dict(c) for c in SECONDARY_CAMERAS_6F],
        "gameplay_data": {
            "meta": raw.get("meta", {}),
            "rules": raw.get("rules", []),
            "anomalies": raw.get("anomalies", []),
            "story_note_6f": note_meta,
            "walkie_beats_6f": f6.get("walkieBeats", []),
        },
    }


# ---------------------------------------------------------------------------
# UE 5.9 6F Prologue World Populator
# ---------------------------------------------------------------------------
def populate_6f_prologue_world(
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
    data = load_original_6f_data()
    mis = f1lib._resolve_mi_lookup(ctx, mi_lookup)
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
        ctx.log_warn(f"[6F_Prologue] Early patrol_night material prepare skipped: {_pn_exc}")
    decal_mis = f1lib._resolve_decal_mi_lookup(ctx, decal_mi_lookup)
    prop_meshes = f1lib._resolve_prop_meshes(ctx, clutter_assets)
    arch_meshes = f1lib._resolve_arch_meshes(ctx, meshes)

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

    # 1. Idempotent clear + batcher for 6F pawn blockers & pierced window sub-walls
    cleared = f1lib._clear_level_actors(ctx)
    ctx.log_info(f"[6F_Prologue] Cleared {cleared} existing actors for idempotent 6F rebuild.")
    batcher_6f = f1lib._StaticInstanceBatcher()

    # 2. 67 Floor & Ceiling Slabs
    wet_terrazzo_mi = f1lib._ensure_wet_puddle_terrazzo_mi(ctx, mis)
    floor_bay_sm = arch_meshes.get("SM_Floor_Bay_Terrazzo")
    ceil_bay_sm = arch_meshes.get("SM_Ceiling_Bay_Beam")
    corner_pillar_sm = arch_meshes.get("SM_Corridor_Corner_Pillar")

    WET_PUDDLE_SLABS_6F = {
        "slab-f6-5-3",  # Directly outside 404 Iron Door!
        "slab-f6-4-3",  # 404 Corridor West (Hero Shot 8 reflections!)
        "slab-f6-6-3",  # 404 Corridor East
        "slab-f6-1-9",  # South-West window seepage
        "slab-f6-9-9",  # South-East window seepage
        "slab-f6-1-1",  # North-West window seepage
        "slab-f6-9-1",  # North-East window seepage
        "slab-f6-7-4",  # Water Meter Control Room (Room D) wet concrete
        "slab-f6-8-4",  # Water Meter Control Room (Room D) wet concrete
    }
    CORRIDOR_CEILING_BULB_MAP_6F: Dict[str, str] = {
        "slab-f6-5-9": "MI_Emissive_Bulb_WarmPool",  # South Entry Spawn
        "slab-f6-3-9": "MI_Emissive_Bulb_WarmPool",  # South Entry West
        "slab-f6-7-9": "MI_Emissive_Bulb_WarmPool",  # South Entry East
        "slab-f6-3-7": "MI_Emissive_Bulb_WarmPool",  # Outside 老周留宿间
        "slab-f6-7-7": "MI_Emissive_Bulb_WarmPool",  # Outside 601 室
        "slab-f6-1-5": "MI_Emissive_Bulb_WarmPool",  # West Sign Corridor
        "slab-f6-9-5": "MI_Emissive_Bulb_WarmPool",  # East Sign Corridor
        "slab-f6-5-3": "MI_Emissive_Bulb_Flicker",   # Directly outside 404 Iron Door (BP_FlickerLamp!)
        "slab-f6-3-3": "MI_Emissive_Bulb_WarmPool",  # 404 Corridor West
        "slab-f6-7-3": "MI_Emissive_Bulb_WarmPool",  # 404 Corridor East
    }

    floor_mat_map = {
        "corridor_terrazzo": mis.get("MI_Floor_TerrazzoWorn"),
        "room_wood": mis.get("MI_Wood_AgedDoor"),
        "room_concrete": mis.get("MI_Floor_ConcreteWorn"),
        "room_burnt": mis.get("MI_Concrete_StructuralDamp") or mis.get("MI_Floor_ConcreteWorn"),
    }
    ceil_mat = mis.get("MI_Ceiling_ConcreteMold") or mis.get("MI_Concrete_StructuralDamp")
    beam_mat = mis.get("MI_Concrete_StructuralDamp")

    slab_count = 0
    for sl in data["slabs"]:
        cx, cy, _ = sl["center_cm"]
        sx, sy = sl["size_x_cm"], sl["size_y_cm"]
        sid = sl["id"]
        is_wet_zone = sid in WET_PUDDLE_SLABS_6F
        is_ew_corridor = (not sl["is_room"]) and (sl["row"] in (1, 3, 5, 7, 9))

        if floor_bay_sm is not None and sl["material"] == "corridor_terrazzo":
            f_yaw = 90.0 if is_ew_corridor else 0.0
            f_act = ctx.spawn_actor(
                unreal.StaticMeshActor,
                (cx, cy, 0.0),
                unreal.Rotator(roll=0.0, pitch=0.0, yaw=f_yaw),
                label=f"Floor_{sid}",
                folder="01_6F_Architecture/Floors",
            )
            if f_act is not None:
                smc = ctx.safe_get_prop(f_act, "static_mesh_component")
                if smc is not None:
                    smc.set_static_mesh(floor_bay_sm)
                    if hasattr(unreal, "ComponentMobility"):
                        ctx.safe_set_prop(smc, "mobility", unreal.ComponentMobility.STATIC)
                    ctx.safe_set_prop(smc, "cast_shadow", False)
                    if is_wet_zone and wet_terrazzo_mi is not None:
                        static_mats = list(ctx.safe_get_prop(floor_bay_sm, "static_materials") or [])
                        for s_idx, sm_slot in enumerate(static_mats):
                            s_name = str(ctx.safe_get_prop(sm_slot, "material_slot_name", "") or "")
                            if "Terrazzo" in s_name and "Brass" not in s_name:
                                smc.set_material(s_idx, wet_terrazzo_mi)
                                break
                f_act.set_actor_scale3d(unreal.Vector(1.002, (320.0 / 288.0) + 0.002, 1.0))
        else:
            f_mat = wet_terrazzo_mi if (is_wet_zone and wet_terrazzo_mi is not None) else (
                floor_mat_map.get(sl["material"]) or mis.get("MI_Floor_TerrazzoWorn")
            )
            f1lib._spawn_box(
                ctx,
                cube_sm,
                (cx, cy, -10.0),
                (sx + 0.4, sy + 0.4, 20.0),
                f_mat,
                f"Floor_{sid}",
                "01_6F_Architecture/Floors",
                cast_shadow=False,
                collision=True,
            )

        if sl["has_ceiling"]:
            if (not sl["is_room"]) and ceil_bay_sm is not None:
                c_yaw = 90.0 if is_ew_corridor else 0.0
                c_act = ctx.spawn_actor(
                    unreal.StaticMeshActor,
                    (cx, cy, 0.0),
                    unreal.Rotator(roll=0.0, pitch=0.0, yaw=c_yaw),
                    label=f"CeilBay_{sid}",
                    folder="01_6F_Architecture/Ceilings",
                )
                if c_act is not None:
                    smc = ctx.safe_get_prop(c_act, "static_mesh_component")
                    if smc is not None:
                        smc.set_static_mesh(ceil_bay_sm)
                        if hasattr(unreal, "ComponentMobility"):
                            ctx.safe_set_prop(smc, "mobility", unreal.ComponentMobility.STATIC)
                        ctx.safe_set_prop(smc, "cast_shadow", True)
                        bulb_key = CORRIDOR_CEILING_BULB_MAP_6F.get(sid, "MI_Emissive_Bulb_Dead")
                        bulb_mi = mis.get(bulb_key)
                        if bulb_mi is not None:
                            static_mats = list(ctx.safe_get_prop(ceil_bay_sm, "static_materials") or [])
                            for s_idx, sm_slot in enumerate(static_mats):
                                s_name = str(ctx.safe_get_prop(sm_slot, "material_slot_name", "") or "")
                                if "Emissive_Bulb" in s_name:
                                    smc.set_material(s_idx, bulb_mi)
                                    break
                    c_act.set_actor_scale3d(unreal.Vector(1.002, (320.0 / 288.0) + 0.002, CEILING_HEIGHT_CM / 310.0))
            else:
                f1lib._spawn_box(
                    ctx,
                    cube_sm,
                    (cx, cy, CEILING_HEIGHT_CM + 10.0),
                    (sx + 0.4, sy + 0.4, 20.0),
                    ceil_mat,
                    f"Ceil_{sid}",
                    "01_6F_Architecture/Ceilings",
                    cast_shadow=True,
                    collision=True,
                )
                f1lib._spawn_box(
                    ctx,
                    cube_sm,
                    (cx, cy - 150.0, CEILING_HEIGHT_CM - 12.0),
                    (318.0, 22.0, 24.0),
                    beam_mat,
                    f"RoomBeamX_{sid}",
                    "01_6F_Architecture/Beams",
                    cast_shadow=True,
                    collision=False,
                )
        slab_count += 1

    # 3. 113 Wall Segments (including burnt 603/404 theme, dado, cornice, conduits & 4 Hero Windows)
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
        "burnt": (
            mis.get("MI_Concrete_StructuralDamp"),
            mis.get("MI_Wall_PlasterDamaged") or mis.get("MI_Concrete_StructuralDamp"),
            mis.get("MI_Metal_RustedIron") or mis.get("MI_Concrete_StructuralDamp"),
        ),
    }

    door_jamb_pts = set()
    for dr in data["doors"]:
        cx, cy, _ = dr["center_cm"]
        if dr["orientation"] == "horizontal":
            door_jamb_pts.add((round(cx, 1), round(cy - 62.0, 1)))
            door_jamb_pts.add((round(cx, 1), round(cy + 62.0, 1)))
        else:
            door_jamb_pts.add((round(cx - 62.0, 1), round(cy, 1)))
            door_jamb_pts.add((round(cx + 62.0, 1), round(cy, 1)))

    corner_candidates: Dict[Tuple[float, float], int] = {}
    wall_count = 0

    for w in data["walls"]:
        wid = w["id"]
        hero_ov = EXTERIOR_HERO_WALL_OVERRIDES_6F.get(wid)
        if hero_ov is not None and arch_meshes.get(hero_ov["mesh"]) is not None:
            h_sm = arch_meshes[hero_ov["mesh"]]
            nx, ny, _ = hero_ov["interior_normal"]
            h_yaw = f1lib._normal_to_blender_arch_yaw(nx, ny)
            h_act = ctx.spawn_actor(
                unreal.StaticMeshActor,
                hero_ov["center_cm"],
                unreal.Rotator(roll=0.0, pitch=0.0, yaw=h_yaw),
                label=hero_ov["label"],
                folder="01_6F_Architecture/ExteriorOpenings",
            )
            if h_act is not None:
                smc = ctx.safe_get_prop(h_act, "static_mesh_component")
                if smc is not None:
                    smc.set_static_mesh(h_sm)
                    if hasattr(unreal, "ComponentMobility"):
                        ctx.safe_set_prop(smc, "mobility", unreal.ComponentMobility.STATIC)
                    if mis.get("MI_Night_RainWindowGlass") is not None:
                        for s_idx in range(smc.get_num_materials()):
                            m_cur = smc.get_material(s_idx)
                            if m_cur is not None and "Glass_Dirty" in m_cur.get_name():
                                smc.set_material(s_idx, mis["MI_Night_RainWindowGlass"])
                h_act.set_actor_scale3d(unreal.Vector(320.0 / 288.0, 1.0, 320.0 / 310.0))
                f1lib.spawn_exterior_courtyard_backdrop(
                    ctx, plane_sm, plane_u, plane_v, hero_ov["center_cm"], (nx, ny, 0.0), mis,
                    hero_ov["label"], "01_6F_Exterior/Backdrops",
                    is_lightwell=False, backdrop_dist_cm=620.0, dims_cm=(920.0, 620.0), add_rain_curtain=False,
                )
                wall_count += 1
            continue

        cut_ov = EXTERIOR_CUTOUT_WINDOWS_6F.get(wid)
        if cut_ov is not None:
            dado_mat, upper_mat, rail_mat = wall_theme_mats.get(w["wall_theme"], wall_theme_mats["corridor"])
            f1lib.build_real_exterior_window(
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
                arch_folder="01_6F_Architecture/ExteriorOpenings",
                ext_folder="01_6F_Exterior/Backdrops",
                light_folder="03_6F_Lighting/Exterior",
                batcher=batcher_6f,
                arch_batch_group="Batch_6F_WindowWalls",
                trim_batch_group="Batch_6F_WindowTrim",
                blocker_batch_group="Batch_6F_PawnBlockers",
                light_prefix="Light_6F_RealWin_",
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
            h_cm = w["height_cm"]
            cz = w["z_bottom_cm"] + h_cm * 0.5
            f1lib._spawn_box(
                ctx, cube_sm, (cx, cy, cz), (sx, sy, h_cm), upper_mat,
                f"WallLintel_{wid}", "01_6F_Architecture/Walls", cast_shadow=True, collision=True,
            )
        else:
            f1lib._spawn_box(
                ctx, cube_sm, (cx, cy, DADO_HEIGHT_CM * 0.5), (sx, sy, DADO_HEIGHT_CM), dado_mat,
                f"WallDado_{wid}", "01_6F_Architecture/Walls", cast_shadow=True, collision=True,
            )
            upper_h = CEILING_HEIGHT_CM - DADO_HEIGHT_CM
            f1lib._spawn_box(
                ctx, cube_sm, (cx, cy, DADO_HEIGHT_CM + upper_h * 0.5), (sx, sy, upper_h), upper_mat,
                f"WallUpper_{wid}", "01_6F_Architecture/Walls", cast_shadow=True, collision=True,
            )
            if length >= 36.0:
                trim_len = max(12.0, length - 4.0)
                rail_sx = trim_len if w["is_x_aligned"] else (thick + 3.6)
                rail_sy = (thick + 3.6) if w["is_x_aligned"] else trim_len
                f1lib._spawn_box(
                    ctx, cube_sm, (cx, cy, DADO_HEIGHT_CM), (rail_sx, rail_sy, 4.6), rail_mat,
                    f"WallRail_{wid}", "01_6F_Architecture/Trim", cast_shadow=False, collision=False,
                )
                skirt_sx = trim_len if w["is_x_aligned"] else (thick + 2.6)
                skirt_sy = (thick + 2.6) if w["is_x_aligned"] else trim_len
                f1lib._spawn_box(
                    ctx, cube_sm, (cx, cy, 6.0), (skirt_sx, skirt_sy, 12.0), mis.get("MI_Concrete_StructuralDamp"),
                    f"WallSkirt_{wid}", "01_6F_Architecture/Trim", cast_shadow=False, collision=False,
                )
                cornice_sx = trim_len if w["is_x_aligned"] else (thick + 4.8)
                cornice_sy = (thick + 4.8) if w["is_x_aligned"] else trim_len
                f1lib._spawn_box(
                    ctx, cube_sm, (cx, cy, CEILING_HEIGHT_CM - 6.5), (cornice_sx, cornice_sy, 13.0),
                    mis.get("MI_Concrete_StructuralDamp"),
                    f"WallCornice_{wid}", "01_6F_Architecture/Trim", cast_shadow=False, collision=False,
                )
                if cyl_sm is not None and length >= 140.0 and w["wall_theme"] in ("corridor", "concrete", "burnt"):
                    pipe_mat = mis.get("MI_Metal_GalvanizedPipe")
                    for side_sign in (-1.0, 1.0):
                        px_c = cx if w["is_x_aligned"] else (cx + side_sign * (thick * 0.5 + 1.8))
                        py_c = (cy + side_sign * (thick * 0.5 + 1.8)) if w["is_x_aligned"] else cy
                        p_rot = (90.0, 0.0, 0.0) if w["is_x_aligned"] else (0.0, 0.0, 90.0)
                        f1lib._spawn_shape(
                            ctx, cyl_sm, (px_c, py_c, 282.0), (0.020, 0.020, (length - 20.0) / 100.0),
                            pipe_mat, f"WallConduit_{wid}_{'P' if side_sign > 0 else 'N'}",
                            "01_6F_Architecture/Trim", rot_pyr=p_rot, cast_shadow=False, collision=False,
                        )

            for pt in (w["p1_cm"], w["p2_cm"]):
                key = (round(pt[0], 1), round(pt[1], 1))
                if key not in door_jamb_pts:
                    corner_candidates[key] = corner_candidates.get(key, 0) + 1
        wall_count += 1

    # Corner light-seal pilasters
    pillar_count = 0
    for (px, py), deg_cnt in corner_candidates.items():
        if deg_cnt >= 2:
            if corner_pillar_sm is not None:
                p_yaw = float(((abs(int(px)) + abs(int(py))) // 160) % 4) * 90.0
                p_act = ctx.spawn_actor(
                    unreal.StaticMeshActor,
                    (px, py, 0.0),
                    unreal.Rotator(roll=0.0, pitch=0.0, yaw=p_yaw),
                    label=f"Pillar_6F_{int(px)}_{int(py)}",
                    folder="01_6F_Architecture/Pillars",
                )
                if p_act is not None:
                    smc = ctx.safe_get_prop(p_act, "static_mesh_component")
                    if smc is not None:
                        smc.set_static_mesh(corner_pillar_sm)
                        if hasattr(unreal, "ComponentMobility"):
                            ctx.safe_set_prop(smc, "mobility", unreal.ComponentMobility.STATIC)
                        ctx.safe_set_prop(smc, "cast_shadow", True)
                    p_act.set_actor_scale3d(unreal.Vector(0.58, 0.58, CEILING_HEIGHT_CM / 310.0))
            else:
                f1lib._spawn_box(
                    ctx, cube_sm, (px, py, CEILING_HEIGHT_CM * 0.5), (22.0, 22.0, CEILING_HEIGHT_CM),
                    mis.get("MI_Concrete_StructuralDamp"),
                    f"Pillar_6F_{int(px)}_{int(py)}", "01_6F_Architecture/Pillars", cast_shadow=True, collision=True,
                )
            pillar_count += 1

    # 4. Recessed Door Jambs, Architraves, Transoms, Thresholds & Enamel Plaques for all 5 6F Doors
    plaque_count = 0
    couplet_mi = cn_decal_mis.get("Decal_CN_Couplet_Door101")
    for dr in data["doors"]:
        cx, cy, _ = dr["center_cm"]
        nx, ny, _ = dr["front_normal"]
        frame_mat = mis.get("MI_Metal_GreenPaintedRust") if dr["is_iron"] else mis.get("MI_Wood_AgedDoor")
        arch_mat = mis.get("MI_Metal_RustedIron") if dr["is_iron"] else (mis.get("MI_Wood_PeelingPaint") or frame_mat)
        sill_mat = mis.get("MI_Terrazzo_BrassStrip") if dr["is_iron"] else mis.get("MI_Concrete_StructuralDamp")
        is_horiz = dr["orientation"] == "horizontal"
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
            f1lib._spawn_box(ctx, cube_sm, jloc, jsize, frame_mat, f"DoorJamb_{dr['id']}_{side_tag}", "01_6F_Architecture/DoorFrames", True, False)
            f1lib._spawn_box(ctx, cube_sm, aloc, asize, arch_mat, f"DoorArch_{dr['id']}_{side_tag}", "01_6F_Architecture/DoorFrames", False, False)

        hsize = (WALL_THICKNESS_CM + 3.6, 138.0, 6.8) if is_horiz else (138.0, WALL_THICKNESS_CM + 3.6, 6.8)
        f1lib._spawn_box(ctx, cube_sm, (cx, cy, DOOR_CLEAR_HEIGHT_CM + 3.4), hsize, frame_mat, f"DoorHeader_{dr['id']}", "01_6F_Architecture/DoorFrames", True, False)
        csize = (WALL_THICKNESS_CM + 8.4, 148.0, 5.2) if is_horiz else (148.0, WALL_THICKNESS_CM + 8.4, 5.2)
        f1lib._spawn_box(ctx, cube_sm, (cx, cy, DOOR_CLEAR_HEIGHT_CM + 9.2), csize, arch_mat, f"DoorCornice_{dr['id']}", "01_6F_Architecture/DoorFrames", False, False)
        if not dr["is_iron"] and mis.get("MI_Exterior_WindowDark") is not None:
            tsize = (WALL_THICKNESS_CM + 2.4, 114.0, 22.0) if is_horiz else (114.0, WALL_THICKNESS_CM + 2.4, 22.0)
            f1lib._spawn_box(ctx, cube_sm, (cx, cy, 260.0), tsize, mis["MI_Exterior_WindowDark"], f"DoorTransom_{dr['id']}", "01_6F_Architecture/DoorFrames", False, False)
        sill_size = (WALL_THICKNESS_CM + 6.0, 126.0, 1.4) if is_horiz else (126.0, WALL_THICKNESS_CM + 6.0, 1.4)
        f1lib._spawn_box(ctx, cube_sm, (cx, cy, 0.7), sill_size, sill_mat, f"DoorThreshold_{dr['id']}", "01_6F_Architecture/DoorFrames", False, False)

        plaque_mi = sign_mis.get(dr["id"])
        if plaque_mi is not None:
            pl_loc, dims = _compute_6f_door_plaque_placement(dr)
            f1lib._spawn_wall_card(ctx, plane_sm, plane_u, plane_v, pl_loc, (nx, ny, 0.0), dims, plaque_mi, f"Plaque_{dr['id']}", "02_6F_Signage/DoorPlaques", standoff_cm=0.6)
            plaque_count += 1

        # Flanking couplets on 404 & 601 doors (strictly outside 124cm clear doorway, never blocking!)
        if couplet_mi is not None and dr["id"] in ("door-6f-404", "door-6f-601"):
            rx, ry = ny, -nx
            for side_tag, sgn in (("L", -1.0), ("R", 1.0)):
                cloc = (
                    cx + rx * (84.0 * sgn) + nx * (WALL_THICKNESS_CM * 0.5 + 1.0),
                    cy + ry * (84.0 * sgn) + ny * (WALL_THICKNESS_CM * 0.5 + 1.0),
                    136.0,
                )
                f1lib._spawn_wall_card(ctx, plane_sm, plane_u, plane_v, cloc, (nx, ny, 0.0), (18.0, 84.0), couplet_mi, f"Couplet_{dr['id']}_{side_tag}", "02_6F_Signage/FolkDecals", standoff_cm=0.5)

    # 5. 3 Giant Brush-Paint Corridor Wall Signs + 1999 Notices (1.8cm standoff prevents wall decal overlap)
    sign_count = 0
    for sg in data["signs"]:
        smi = sign_mis.get(sg["id"]) or sign_mis.get(sg["asset_id"])
        if smi is not None:
            f1lib._spawn_wall_card(ctx, plane_sm, plane_u, plane_v, sg["location_cm"], sg["front_normal"], sg["dims_cm"], smi, f"BrushSign_{sg['id']}", "02_6F_Signage/WallBrushSigns", standoff_cm=1.8)
            sign_count += 1

    notice_mi = cn_decal_mis.get("Decal_CN_Notice_1999")
    if notice_mi is not None:
        for n_lbl, n_loc, n_norm in (
            ("Notice_6F_SouthEntry", (-1130.5, -260.0, 156.0), (-1.0, 0.0, 0.0)),
            ("Notice_6F_404Corridor", (789.5, 190.0, 156.0), (-1.0, 0.0, 0.0)),
            ("Notice_6F_ZhouRoom", (-170.5, -780.0, 154.0), (-1.0, 0.0, 0.0)),
        ):
            f1lib._spawn_wall_card(ctx, plane_sm, plane_u, plane_v, n_loc, n_norm, (50.0, 68.0), notice_mi, n_lbl, "02_6F_Signage/FolkDecals", standoff_cm=0.6)

    # 6. Sculpted Built Furniture + Lao Zhou's Desk Lamp/Mug + Purchased Millennium Props + Meter Conduits + Clutter
    f1lib._spawn_meter_conduit_extensions(ctx, cube_sm, cyl_sm, data["meters"], mis, "01_6F_Architecture/Trim")
    furn_count = 0
    for fn in data["built_furniture"]:
        f1lib._spawn_sculpted_furniture_piece(ctx, cube_sm, cyl_sm, fn, mis, batcher=batcher_6f)
        furn_count += 1
    f1lib._spawn_duty_desk_storytelling(ctx, cube_sm, cyl_sm, cone_sm, sph_sm, data["story_note"]["location_cm"], mis)
    _spawn_6f_millennium_purchased_props(ctx)

    NON_BLOCKING_CLUTTER_6F = {
        "SM_Prop_ScatteredNotices",
        "SM_Prop_RedEmbroideredShoes",
        "SM_Prop_IronMailbox_90s",
        "SM_Prop_VintageThermos",
    }
    prop_count = 0
    primary_bucket_loc: Tuple[float, float, float] = (526.0, -245.0, 28.0)
    for p in data["clutter_placements"]:
        pid = p["prop_id"]
        sm = prop_meshes.get(pid)
        if sm is None:
            continue
        should_block = (
            pid not in NON_BLOCKING_CLUTTER_6F
            and not p.get("on_table")
            and not p.get("wall_mounted")
        )
        col_flag = bool(p.get("collision", True)) or should_block
        act = ctx.spawn_actor(
            unreal.StaticMeshActor,
            p["loc_cm"],
            unreal.Rotator(roll=float(p["rot_pyr"][2]), pitch=float(p["rot_pyr"][0]), yaw=float(p["rot_pyr"][1])),
            label=p["id"],
            folder="02_6F_ClutterProps",
        )
        if act is not None:
            smc = ctx.safe_get_prop(act, "static_mesh_component")
            if smc is not None:
                smc.set_static_mesh(sm)
                f1lib._apply_static_mesh_component_hygiene(
                    ctx, smc, cast_shadow=col_flag, collision=col_flag, affect_sdf=False, can_step_up=False,
                )
            scl = p.get("scale", (1.0, 1.0, 1.0))
            act.set_actor_scale3d(unreal.Vector(float(scl[0]), float(scl[1]), float(scl[2])))
            if should_block:
                f1lib.add_prop_pawn_blocker(
                    ctx, cube_sm, batcher_6f, "Batch_6F_PawnBlockers", "02_6F_ClutterProps/Collision",
                    sm, p["loc_cm"], float(p["rot_pyr"][1]), scl, label=f"PawnBlocker_{p['id']}",
                )
            prop_count += 1
            if p.get("is_primary_bucket"):
                primary_bucket_loc = (float(p["loc_cm"][0]), float(p["loc_cm"][1]), float(p["loc_cm"][2]) + 28.0)
    b6_stats = batcher_6f.flush(ctx)
    ctx.log_info(f"[6F_Batch] Flushed 6F windows/furniture/blockers: {b6_stats}")

    # 7. Wet/Mold/Charred Decals + Wet Footprints leading toward 404 Iron Door
    decal_placements = [
        ("Decal_6F_404FloorPuddle", "Leaking003", (665.0, -25.0, 2.0), (0.0, -90.0, 15.0), (16.0, 185.0, 125.0)),
        ("Decal_6F_404CorrWallN", "Leaking019A", (790.0, -140.0, 155.0), (0.0, 0.0, 180.0), (24.0, 118.0, 118.0)),
        ("Decal_6F_404CorrWallS", "Leaking016A", (490.0, -210.0, 138.0), (0.0, 0.0, 0.0), (24.0, 115.0, 110.0)),
        ("Decal_6F_603CharredWall", "Leaking019A", (470.0, -820.0, 148.0), (0.0, 0.0, 180.0), (24.0, 135.0, 135.0)),
        ("Decal_6F_404InnerAsh", "Leaking018A", (1430.0, -140.0, 142.0), (0.0, 0.0, 180.0), (24.0, 135.0, 125.0)),
        ("Decal_6F_EntryFloor", "Leaking003", (-1280.0, -340.0, 2.0), (0.0, -90.0, 90.0), (16.0, 150.0, 100.0)),
        ("Decal_6F_WaterFloor", "Leaking012A", (320.0, 740.0, 2.0), (0.0, -90.0, 22.0), (16.0, 170.0, 115.0)),
    ]
    decal_count = 0
    for d_label, d_id, d_loc, d_rpy, d_size in decal_placements:
        dmi = decal_mis.get(d_id)
        if dmi is None:
            continue
        act = ctx.spawn_actor(
            unreal.DecalActor, d_loc, unreal.Rotator(roll=d_rpy[0], pitch=d_rpy[1], yaw=d_rpy[2]),
            label=d_label, folder="02_6F_Decals",
        )
        if act is not None:
            comp = ctx.safe_get_prop(act, "decal")
            if comp is not None:
                ctx.safe_set_prop(comp, "decal_material", dmi)
                ctx.safe_set_prop(comp, "decal_size", unreal.Vector(*d_size))
                ctx.safe_set_prop(comp, "fade_screen_size", 0.001)
            decal_count += 1

    fp_mi = cn_decal_mis.get("Decal_CN_Floor_WetFootprints")
    if fp_mi is not None:
        for idx, (fx, fy, fyaw) in enumerate([(625.0, -360.0, 90.0), (640.0, -140.0, 82.0), (705.0, -20.0, 8.0)]):
            act = ctx.spawn_actor(
                unreal.DecalActor, (fx, fy, 2.0), unreal.Rotator(roll=0.0, pitch=-90.0, yaw=fyaw),
                label=f"Decal_6F_WetFootprints_{idx + 1}", folder="02_6F_Decals",
            )
            if act is not None:
                comp = ctx.safe_get_prop(act, "decal")
                if comp is not None:
                    ctx.safe_set_prop(comp, "decal_material", fp_mi)
                    ctx.safe_set_prop(comp, "decal_size", unreal.Vector(14.0, 95.0, 145.0))
                    ctx.safe_set_prop(comp, "fade_screen_size", 0.0005)
                decal_count += 1

    # 8. Exterior Opposite Facades + Pouring Rain Curtains outside the 4 corner barred windows
    ext_facade_sm = arch_meshes.get("SM_Exterior_Building_Facade")
    if ext_facade_sm is not None:
        for f_label, f_loc, f_norm in (
            ("Ext_6F_Block_SW", (-1280.0, -2340.0, 0.0), (0.0, 1.0, 0.0)),
            ("Ext_6F_Block_SE", (-1280.0, 2340.0, 0.0), (0.0, -1.0, 0.0)),
            ("Ext_6F_Block_NW", (2340.0, -1280.0, 0.0), (-1.0, 0.0, 0.0)),
            ("Ext_6F_Block_NE", (2340.0, 1280.0, 0.0), (-1.0, 0.0, 0.0)),
        ):
            f_yaw = f1lib._normal_to_blender_arch_yaw(f_norm[0], f_norm[1])
            act = ctx.spawn_actor(unreal.StaticMeshActor, f_loc, unreal.Rotator(roll=0.0, pitch=0.0, yaw=f_yaw), label=f_label, folder="01_6F_Exterior")
            if act is not None:
                smc = ctx.safe_get_prop(act, "static_mesh_component")
                if smc is not None:
                    smc.set_static_mesh(ext_facade_sm)
                    if hasattr(unreal, "ComponentMobility"):
                        ctx.safe_set_prop(smc, "mobility", unreal.ComponentMobility.STATIC)

    for r_label, r_mi_key, r_loc, r_norm, r_dims in (
        ("FX_6F_Rain_SWNear", "MI_Rain_Streak_Near", (-1280.0, -1492.0, 176.0), (0.0, 1.0, 0.0), (360.0, 300.0)),
        ("FX_6F_Rain_SENear", "MI_Rain_Streak_Near", (-1280.0, 1492.0, 176.0), (0.0, -1.0, 0.0), (360.0, 300.0)),
        ("FX_6F_Rain_NWNear", "MI_Rain_Streak_Near", (1492.0, -1280.0, 176.0), (-1.0, 0.0, 0.0), (360.0, 300.0)),
        ("FX_6F_Rain_NENear", "MI_Rain_Streak_Near", (1492.0, 1280.0, 176.0), (-1.0, 0.0, 0.0), (360.0, 300.0)),
    ):
        rmi = mis.get(r_mi_key)
        if rmi is not None:
            f1lib._spawn_wall_card(ctx, plane_sm, plane_u, plane_v, r_loc, r_norm, r_dims, rmi, r_label, "01_6F_Exterior/Rain", standoff_cm=0.0)

    # 9. Millennium Dream (《千禧梦》) 6F Lighting (15 dimmable practical lights <= 16-slot TabooDirector cap!)
    units_cd = getattr(unreal.LightUnits, "CANDELAS", None) if hasattr(unreal, "LightUnits") else None

    def _set_mov(comp: Any) -> None:
        if hasattr(unreal, "ComponentMobility"):
            ctx.safe_set_prop(comp, "mobility", unreal.ComponentMobility.MOVABLE)

    corridor_lights: List[Dict[str, Any]] = []
    LIGHT_SCALE = 0.72
    SPOT_SCALE = 0.80
    NEUTRAL_WARM_RGB = (255, 250, 242)
    NEUTRAL_COOL_RGB = (232, 248, 242)

    def _add_pt(
        label: str,
        loc_cm: Tuple[float, float, float],
        intensity: float,
        temp_k: float,
        rgb: Tuple[int, int, int],
        radius_cm: float,
        cast_shadows: bool = False,
        vol_scatter: float = 1.4,
        is_room: bool = False,
    ) -> Optional[Any]:
        act = ctx.spawn_actor(unreal.PointLight, loc_cm, label=label, folder="03_6F_Lighting")
        if act is not None:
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
        vol_scatter: float = 2.4,
        inner_deg: float = 34.0,
        outer_deg: float = 74.0,
        is_room: bool = False,
        target_cm: Optional[Tuple[float, float, float]] = None,
    ) -> Optional[Any]:
        """Downward 1-face VSM ceiling SpotLight (no upward wire-cage spider-shadows), synced in corridor_lights."""
        src_loc = (loc_cm[0], loc_cm[1], min(loc_cm[2], 256.0))
        tgt_loc = target_cm if target_cm is not None else (loc_cm[0], loc_cm[1], 0.0)
        rot = ctx.compute_look_at_rotator(src_loc, tgt_loc)
        act = ctx.spawn_actor(unreal.SpotLight, src_loc, rot, label=label, folder="03_6F_Lighting")
        if act is not None:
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

    def _add_spot(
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
        vol_scatter: float = 2.4,
        folder: str = "03_6F_Lighting/Accents",
        register_flicker: bool = False,
    ) -> Optional[Any]:
        rot = ctx.compute_look_at_rotator(loc_cm, target_cm)
        act = ctx.spawn_actor(unreal.SpotLight, loc_cm, rot, label=label, folder=folder)
        if act is not None:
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
            if register_flicker:
                corridor_lights.append(
                    {
                        "label": label,
                        "location_cm": loc_cm,
                        "is_room": False,
                        "is_flicker": False,
                        "base_intensity": float(intensity) * SPOT_SCALE,
                        "actor": act,
                    }
                )
        return act

    # 16 dimmable practical lights (<= 16 TabooDirector slots, 100% synced to physics double-flash flicker!):
    # Downward 1-face SpotLights eliminate upward ceiling spider-shadows & cut VSM shadow cost ~60%;
    # neutral RGB when use_temperature=True prevents double-warming orange monochrome wash!
    # VSM One Pass Projection budget calibration: radii strictly bounded to corridor/room envelopes so
    # peak overlapping local lights <= 4 (shadow-casting <= 3) across the entire 6F floorplan!
    _add_pendant_spot("Light_6F_SouthEntry_Center", (-1280.0, 12.0, 256.0), 168.0, 3100.0, NEUTRAL_WARM_RGB, 460.0, True, 2.8, 38.0, 78.0, False)
    _add_pendant_spot("Light_6F_SouthEntry_West", (-1280.0, -628.0, 256.0), 104.0, 3050.0, NEUTRAL_WARM_RGB, 420.0, True, 2.2, 34.0, 74.0, False)
    _add_pendant_spot("Light_6F_SouthEntry_East", (-1280.0, 652.0, 256.0), 82.0, 3000.0, NEUTRAL_WARM_RGB, 360.0, False, 1.4, 32.0, 68.0, False)
    _add_pendant_spot("Light_6F_LowerCross_West", (-640.0, -628.0, 256.0), 102.0, 3050.0, NEUTRAL_WARM_RGB, 410.0, True, 2.4, 34.0, 74.0, False)
    _add_pendant_spot("Light_6F_LowerCross_East", (-640.0, 652.0, 256.0), 84.0, 3000.0, NEUTRAL_WARM_RGB, 360.0, False, 1.5, 32.0, 68.0, False)
    _add_pendant_spot("Light_6F_WestMid_Sign", (0.0, -1268.0, 256.0), 96.0, 3020.0, NEUTRAL_WARM_RGB, 410.0, True, 2.2, 34.0, 74.0, False)
    _add_pendant_spot("Light_6F_EastMid_Sign", (0.0, 1292.0, 256.0), 82.0, 3020.0, NEUTRAL_WARM_RGB, 360.0, False, 1.5, 32.0, 68.0, False)
    _add_pendant_spot("Light_6F_404Corr_West", (640.0, -628.0, 256.0), 96.0, 2980.0, NEUTRAL_WARM_RGB, 420.0, True, 2.4, 32.0, 72.0, False)
    # 6F 404 Payoff: keep far East corridor wall behind Lin Suqiu dim & moody so 404 doorway & silhouette pop!
    _add_pendant_spot("Light_6F_404Corr_East", (640.0, 652.0, 256.0), 54.0, 2920.0, NEUTRAL_WARM_RGB, 340.0, False, 1.1, 30.0, 66.0, False)

    # Live BP_FlickerLamp directly outside 404 Iron Door! (Slot 10/16)
    flicker_bp = bps.get("flicker")
    if flicker_bp is not None:
        fl_act = ctx.spawn_actor(
            flicker_bp.generated_class(),
            (640.0, 12.0, 256.0),
            label="Light_6F_404Door_BP_FlickerLamp",
            folder="03_6F_Lighting",
        )
        if fl_act is not None:
            fl_lc = ctx.safe_get_prop(fl_act, "flicker_light")
            if fl_lc is not None:
                ctx.safe_set_prop(fl_lc, "cast_shadows", False)
                ctx.safe_set_prop(fl_lc, "attenuation_radius", 360.0)
                ctx.safe_set_prop(fl_lc, "source_radius", 2.4)
                ctx.safe_set_prop(fl_lc, "specular_scale", 0.55)
            corridor_lights.append(
                {
                    "label": "Light_6F_404Door_BP_FlickerLamp",
                    "location_cm": (640.0, 12.0, 256.0),
                    "is_room": False,
                    "is_flicker": True,
                    "base_intensity": 42.0,
                    "actor": fl_act,
                }
            )
    else:
        _add_pendant_spot("Light_6F_404Door_Dim", (640.0, 12.0, 256.0), 82.0, 4700.0, NEUTRAL_COOL_RGB, 380.0, True, 2.2, 32.0, 72.0, False)

    # 5 Distinct Room Lights (Slots 11..15/16 — tight downward cones prevent cross-wall light leak!)
    _add_pendant_spot("Light_6F_RoomA_ZhouHaven", (-320.0, -760.0, 256.0), 102.0, 2980.0, NEUTRAL_WARM_RGB, 390.0, True, 1.8, 36.0, 74.0, True)
    _add_pendant_spot("Light_6F_RoomB_601Parlor", (-320.0, 800.0, 256.0), 84.0, 3200.0, NEUTRAL_WARM_RGB, 350.0, True, 1.2, 34.0, 70.0, True)
    _add_pendant_spot("Light_6F_RoomC_603Ember", (320.0, -800.0, 256.0), 86.0, 2650.0, (255, 224, 198), 390.0, True, 2.0, 34.0, 72.0, True)
    _add_pendant_spot("Light_6F_RoomD_WaterCold", (320.0, 800.0, 286.0), 94.0, 4950.0, NEUTRAL_COOL_RGB, 380.0, True, 1.8, 36.0, 72.0, True)
    _add_pendant_spot("Light_6F_RoomE_404Interior", (1120.0, 0.0, 256.0), 108.0, 2750.0, (255, 226, 206), 480.0, True, 2.4, 36.0, 74.0, True)

    # Slot 16/16: Tight deep-amber/crimson 404 Iron Door threshold grazing pool (dims & blackouts in sync with corridor!)
    _add_spot("Spot_6F_404Door_CrimsonPool", (640.0, 0.0, 266.0), (795.0, 0.0, 125.0), 124.0, 0.0, (242, 134, 96), 16.0, 42.0, 350.0, True, 3.0, register_flicker=True)

    # Focused storytelling accent spotlights (zero floating doorway spills; low specular prevents floor orbs)
    _add_spot("Spot_6F_ZhouNote_DeskLamp", (-190.0, -655.0, 102.0), (-205.0, -640.0, 76.0), 78.0, 2850.0, NEUTRAL_WARM_RGB, 18.0, 44.0, 195.0, False, 1.6)
    _add_spot("Spot_6F_603Key_Glint", (335.0, -890.0, 224.0), (295.0, -925.0, 86.0), 94.0, 5200.0, NEUTRAL_COOL_RGB, 12.0, 26.0, 250.0, False, 1.6)
    _add_spot("Spot_6F_404MasterMeter", (1280.0, 0.0, 250.0), (1425.0, 0.0, 154.0), 98.0, 4800.0, NEUTRAL_COOL_RGB, 16.0, 38.0, 270.0, False, 1.8)

    # Cold Rainy-Night Moonlight Shafts through 4 barred windows (tightened 1850->1320cm to stop cross-room VSM overlap!)
    for m_label, m_loc, m_tgt, m_int in (
        ("Light_6F_Moon_SWWindow", (-1255.0, -1890.0, 264.0), (-1295.0, -980.0, 0.0), 1220.0),
        ("Light_6F_Moon_SEWindow", (-1255.0, 1890.0, 264.0), (-1295.0, 980.0, 0.0), 940.0),
        ("Light_6F_Moon_NWWindow", (1890.0, -1255.0, 264.0), (980.0, -1295.0, 0.0), 980.0),
        ("Light_6F_Moon_NEWindow", (1890.0, 1255.0, 264.0), (980.0, 1295.0, 0.0), 940.0),
    ):
        m_rot = ctx.compute_look_at_rotator(m_loc, m_tgt)
        sp_act = ctx.spawn_actor(unreal.SpotLight, m_loc, m_rot, label=m_label, folder="03_6F_Lighting/Exterior")
        if sp_act is not None:
            c = ctx.safe_get_prop(sp_act, "spot_light_component")
            _set_mov(c)
            if units_cd is not None:
                ctx.safe_set_prop(c, "intensity_units", units_cd)
            ctx.safe_set_prop(c, "intensity", float(m_int))
            ctx.safe_set_prop(c, "use_temperature", False)
            ctx.safe_set_prop(c, "light_color", ctx.make_rgb_color(108, 168, 240))
            ctx.safe_set_prop(c, "inner_cone_angle", 14.0)
            ctx.safe_set_prop(c, "outer_cone_angle", 34.0)
            ctx.safe_set_prop(c, "attenuation_radius", 1320.0)
            ctx.safe_set_prop(c, "source_radius", 2.4)
            ctx.safe_set_prop(c, "cast_shadows", True)
            ctx.safe_set_prop(c, "volumetric_scattering_intensity", 5.6)

    # CaptureOnly Volumetric Flashlight for Shot 8 (tagged CaptureOnlyViewmodel -> auto-hidden on PIE BeginPlay!)
    hc_loc = HERO_CAMERA_6F["location_cm"]
    hc_tgt = HERO_CAMERA_6F["target_cm"]
    hero_fl_loc = (hc_loc[0] + 18.0, hc_loc[1] + 45.0, hc_loc[2] - 13.0)
    hero_fl_rot = ctx.compute_look_at_rotator(hero_fl_loc, hc_tgt)
    hero_fl = ctx.spawn_actor(unreal.SpotLight, hero_fl_loc, hero_fl_rot, label="Light_Hero_6F_CaptureFlashlight", folder="03_6F_Lighting")
    if hero_fl is not None:
        ctx.safe_set_prop(hero_fl, "tags", [unreal.Name("CaptureOnlyViewmodel")])
        c = ctx.safe_get_prop(hero_fl, "spot_light_component")
        _set_mov(c)
        if units_cd is not None:
            ctx.safe_set_prop(c, "intensity_units", units_cd)
        ctx.safe_set_prop(c, "intensity", 220.0)
        ctx.safe_set_prop(c, "use_temperature", True)
        ctx.safe_set_prop(c, "temperature", 5100.0)
        ctx.safe_set_prop(c, "light_color", ctx.make_rgb_color(255, 252, 246))
        ctx.safe_set_prop(c, "inner_cone_angle", 9.0)
        ctx.safe_set_prop(c, "outer_cone_angle", 25.0)
        ctx.safe_set_prop(c, "attenuation_radius", 1250.0)
        ctx.safe_set_prop(c, "source_radius", 2.0)
        ctx.safe_set_prop(c, "cast_shadows", True)
        ctx.safe_set_prop(c, "volumetric_scattering_intensity", 5.0)

    # SkyLight (black lower hemisphere anchors 6F mourning-hall horror shadow depth) + Volumetric Fog + ACES PPV
    sky_act = ctx.spawn_actor(unreal.SkyLight, (0.0, 0.0, 700.0), label="SkyLight_6F_RainyNight", folder="03_6F_Lighting")
    if sky_act is not None:
        sc = ctx.safe_get_prop(sky_act, "light_component")
        _set_mov(sc)
        hdri_tex = (imported or {}).get("hdris", {}).get("kloppenheim_07_puresky")
        if hdri_tex is not None and hasattr(unreal, "SkyLightSourceType"):
            ctx.safe_set_prop(sc, "source_type", unreal.SkyLightSourceType.SLS_SPECIFIED_CUBEMAP)
            ctx.safe_set_prop(sc, "cubemap", hdri_tex)
        else:
            ctx.safe_set_prop(sc, "real_time_capture", True)
        ctx.safe_set_prop(sc, "intensity", 0.06)
        ctx.safe_set_prop(sc, "light_color", ctx.make_rgb_color(134, 172, 224))
        ctx.safe_set_prop(sc, "lower_hemisphere_is_black", True)

    fog_act = ctx.spawn_actor(unreal.ExponentialHeightFog, (0.0, 0.0, 120.0), label="Fog_6F_RainyNightVolumetric", folder="03_6F_Lighting")
    if fog_act is not None:
        fc = ctx.safe_get_prop(fog_act, "component")
        ctx.safe_set_prop(fc, "fog_density", 0.022)
        ctx.safe_set_prop(fc, "fog_height_falloff", 0.18)
        ctx.safe_set_prop(fc, "start_distance", 130.0)
        ctx.safe_set_prop(fc, "fog_max_opacity", 0.72)
        ctx.safe_set_prop(fc, "fog_inscattering_color", unreal.LinearColor(0.024, 0.034, 0.050, 1.0))
        ctx.safe_set_prop(fc, "volumetric_fog", True)
        ctx.safe_set_prop(fc, "volumetric_fog_scattering_distribution", 0.58)
        ctx.safe_set_prop(fc, "volumetric_fog_albedo", ctx.make_rgb_color(184, 198, 210))
        ctx.safe_set_prop(fc, "volumetric_fog_extinction_scale", 1.04)
        ctx.safe_set_prop(fc, "volumetric_fog_view_distance", 3600.0)

    ppv = ctx.spawn_actor(unreal.PostProcessVolume, (0.0, 0.0, 160.0), label="PPV_6F_HorrorGrade", folder="03_6F_Lighting")
    if ppv is not None:
        ctx.safe_set_prop(ppv, "unbound", True)
        ctx.safe_set_prop(ppv, "priority", 10.0)
    import patrol_night
    patrol_night.apply(6)

    # 10. Distinct 6F Spatial Looping Ambient Audio (Mourning Hall bed + occluded mono 404 Peking-opera radio!)
    import audio_mix_director  # type: ignore

    audio_count = audio_mix_director.spawn_6f_ambient_audio(ctx, imported, primary_bucket_loc)

    # 11. PlayerStart + Capture Cameras
    sp = data["spawn"]
    ctx.spawn_actor(
        unreal.PlayerStart,
        sp["eye_location_cm"],
        unreal.Rotator(roll=0.0, pitch=0.0, yaw=sp["yaw_deg"]),
        label="PlayerStart_6F_PrologueSpawn",
        folder="05_6F_Gameplay",
    )

    cine_cls = getattr(unreal, "CineCameraActor", unreal.CameraActor)
    cam_actors: Dict[str, Any] = {}
    for cspec in [HERO_CAMERA_6F] + SECONDARY_CAMERAS_6F:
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

    u_sub = ctx.get_subsystem("UnrealEditorSubsystem")
    if u_sub is not None and hasattr(u_sub, "set_level_viewport_camera_info"):
        try:
            u_sub.set_level_viewport_camera_info(
                unreal.Vector(*HERO_CAMERA_6F["location_cm"]),
                ctx.compute_look_at_rotator(HERO_CAMERA_6F["location_cm"], HERO_CAMERA_6F["target_cm"]),
            )
        except Exception:
            pass

    hero_cam_out = dict(HERO_CAMERA_6F)
    hero_cam_out["rotation_pyr_deg"] = f1lib._look_at_pyr(HERO_CAMERA_6F["location_cm"], HERO_CAMERA_6F["target_cm"])
    hero_cam_out["actor"] = cam_actors.get(HERO_CAMERA_6F["name"])

    ctx.log_info(
        f"[6F_Prologue] Populated original 6F double-ring tenement: slabs={slab_count}, walls={wall_count}, "
        f"pillars={pillar_count}, doors_framed={len(data['doors'])}, plaques={plaque_count}, "
        f"signs={sign_count}, furniture={furn_count}, props={prop_count}, decals={decal_count}, "
        f"lights={len(corridor_lights)}, audio={audio_count}."
    )

    return {
        "schema_version": 1,
        "floor_number": 6,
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
        "ghost_initial_cm": data["ghost_initial_cm"],
        "ghost_initial_yaw_deg": data["ghost_initial_yaw_deg"],
        "signs": data["signs"],
        "lamps": data["lamps"],
        "tutorial_cues": data["tutorial_cues"],
        "corridor_lights": corridor_lights,
        "ppv_actor": ppv,
        "hero_camera": hero_cam_out,
        "secondary_cameras": [
            dict(c, rotation_pyr_deg=f1lib._look_at_pyr(c["location_cm"], c["target_cm"]), actor=cam_actors.get(c["name"]))
            for c in SECONDARY_CAMERAS_6F
        ],
        "gameplay_data": data["gameplay_data"],
    }


# ---------------------------------------------------------------------------
# Offline Pure-Python Geometry, Clearance & Signage Self-Test (Zero GPU!)
# ---------------------------------------------------------------------------
def run_offline_self_test() -> Dict[str, Any]:
    errors: List[str] = []
    data = load_original_6f_data()
    slabs = data["slabs"]
    full_walls = [w for w in data["walls"] if not w["is_lintel"]]
    lintels = [w for w in data["walls"] if w["is_lintel"]]

    # 1. Verify all 5 doorways are unobstructed + have lintels
    for dr in data["doors"]:
        cx, cy, _ = dr["center_cm"]
        d_surf = f1lib._dist_to_solid_wall_surface(cx, cy, full_walls)
        if d_surf < 50.0:
            errors.append(f"6F Doorway '{dr['id']}' obstructed by solid wall! min_dist={d_surf}cm")
        has_lintel = any(
            abs(ln["center_xy_cm"][0] - cx) < 2.0
            and abs(ln["center_xy_cm"][1] - cy) < 2.0
            and ln["z_bottom_cm"] >= 237.0
            for ln in lintels
        )
        if not has_lintel:
            errors.append(f"6F Doorway '{dr['id']}' missing lintel above 238cm!")

    # 2. Verify all gameplay anchors lie inside walkable slabs & not embedded in walls
    anchor_checks: List[Tuple[str, Tuple[float, float, float], float]] = [
        ("spawn", data["spawn"]["location_cm"], 100.0),
        ("story_note", data["story_note"]["location_cm"], 20.0),
        ("ghost_initial", data["ghost_initial_cm"], 80.0),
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
    for idx, wp in enumerate(data["patrol_loop_cm"]):
        anchor_checks.append((f"patrol_wp_{idx}", wp, 100.0))
    for tkey, tloc in (data.get("tutorial_cues") or {}).items():
        anchor_checks.append((f"tutorial_cue:{tkey}", tloc, 20.0))

    min_anchor_wall_dist = 1e9
    for tag, loc, req_dist in anchor_checks:
        if f1lib._point_in_any_slab(loc[0], loc[1], slabs) is None:
            errors.append(f"6F Anchor '{tag}' at {loc} is OUTSIDE walkable 6F slabs!")
        d_w = f1lib._dist_to_solid_wall_surface(loc[0], loc[1], full_walls)
        min_anchor_wall_dist = min(min_anchor_wall_dist, d_w)
        if d_w < req_dist:
            errors.append(f"6F Anchor '{tag}' at {loc} too close to wall: {d_w}cm < {req_dist}cm")

    # 3. Verify all 5 patrol loop edges never leave walkable slabs or clip walls
    pts = data["patrol_loop_cm"]
    for i in range(len(pts)):
        a, b = pts[i], pts[(i + 1) % len(pts)]
        steps = max(4, int(math.hypot(b[0] - a[0], b[1] - a[1]) / 40.0))
        for s in range(steps + 1):
            t = s / steps
            px = a[0] + (b[0] - a[0]) * t
            py = a[1] + (b[1] - a[1]) * t
            if f1lib._point_in_any_slab(px, py, slabs) is None:
                errors.append(f"6F Patrol loop edge {i} leaves walkable slab at ({px:.1f},{py:.1f})")
                break
            if f1lib._dist_to_solid_wall_surface(px, py, full_walls) < 60.0:
                errors.append(f"6F Patrol loop edge {i} clips wall at ({px:.1f},{py:.1f})")
                break

    # 4. Verify clutter props & non-support built furniture >= 110cm clear of doors/meters/wardrobes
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
            errors.append(f"6F Prop '{p['id']}' sinks below floor Z={z}")
        if f1lib._point_in_any_slab(x, y, slabs) is None:
            errors.append(f"6F Prop '{p['id']}' at ({x},{y}) is outside walkable 6F slabs!")
        if not p.get("wall_mounted") and not p.get("on_table"):
            for tname, tx, ty in clearance_targets:
                dist = math.hypot(x - tx, y - ty)
                min_prop_clearance = min(min_prop_clearance, dist)
                if dist < MIN_CLEARANCE_CM:
                    errors.append(f"6F Prop '{p['id']}' at ({x},{y}) violates >=110cm clearance from {tname}: {dist:.1f}cm")

    for fn in data["built_furniture"]:
        cx, cy, cz = fn["center_cm"]
        sx, sy, sz = fn["size_cm"]
        if abs((cz - sz * 0.5) - 0.0) > 0.5:
            errors.append(f"6F Furniture '{fn['id']}' not grounded at Z=0")
        if f1lib._point_in_any_slab(cx, cy, slabs) is None:
            errors.append(f"6F Furniture '{fn['id']}' center outside walkable 6F slabs!")
        if not fn.get("is_support_surface"):
            for tname, tx, ty in clearance_targets:
                dx = max(0.0, abs(tx - cx) - sx * 0.5)
                dy = max(0.0, abs(ty - cy) - sy * 0.5)
                edge_dist = math.hypot(dx, dy)
                if edge_dist < MIN_CLEARANCE_CM:
                    errors.append(f"6F Furniture '{fn['id']}' violates >=110cm clearance from {tname}: {edge_dist:.1f}cm")

    # 5. Verify all 10 6F PNG signs/plaques exist & are RGBA + verify door plaque & corridor sign mounting
    for dr in data["doors"]:
        pl_loc, _dims = _compute_6f_door_plaque_placement(dr)
        if not (208.0 <= pl_loc[2] <= 226.0):
            errors.append(f"6F Door plaque '{dr['id']}' Z={pl_loc[2]} outside target 208..226cm band!")
        nx, ny, _ = dr["front_normal"]
        wx = pl_loc[0] - nx * (WALL_THICKNESS_CM * 0.5 + 0.8)
        wy = pl_loc[1] - ny * (WALL_THICKNESS_CM * 0.5 + 0.8)
        if f1lib._dist_to_solid_wall_surface(wx, wy, full_walls) > 1.0:
            errors.append(f"6F Door plaque '{dr['id']}' wall backing ({wx},{wy}) not on solid wall!")
        if f1lib._point_in_any_slab(pl_loc[0] + nx * 24.0, pl_loc[1] + ny * 24.0, slabs) is None:
            errors.append(f"6F Door plaque '{dr['id']}' corridor face not in walkable slab!")

    for sg in data["signs"]:
        nx, ny, _ = sg["front_normal"]
        sx, sy, _sz = sg["location_cm"]
        if f1lib._point_in_any_slab(sx + nx * 36.0, sy + ny * 36.0, slabs) is None:
            errors.append(f"6F Corridor sign '{sg['id']}' corridor face not in walkable slab!")

    png_checked = 0
    if not SIGNS_6F_MANIFEST_PATH.is_file():
        errors.append(f"Missing 6F signs manifest: {SIGNS_6F_MANIFEST_PATH}")
    else:
        from PIL import Image  # type: ignore

        sman = json.loads(SIGNS_6F_MANIFEST_PATH.read_text(encoding="utf-8"))
        for aid, entry in sman.get("signs", {}).items():
            p = (UE5_DEMO_DIR / entry["png_rel"]).resolve()
            if not p.is_file() or p.stat().st_size < 1024:
                errors.append(f"Missing or tiny 6F sign PNG [{aid}]: {p}")
                continue
            with Image.open(p) as im:
                if im.mode != "RGBA":
                    errors.append(f"6F Sign PNG [{aid}] is {im.mode}, expected RGBA")
            png_checked += 1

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
            "patrol_loop_waypoints": len(data["patrol_loop_cm"]),
            "clutter_props": len(data["clutter_placements"]),
            "built_furniture": len(data["built_furniture"]),
            "sign_pngs_verified": png_checked,
        },
        "metrics": {
            "min_anchor_wall_dist_cm": round(min_anchor_wall_dist, 2),
            "min_prop_clearance_cm": round(min_prop_clearance, 2),
        },
        "tutorial_cues": data.get("tutorial_cues", {}),
    }


def _cli(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Xingfuli 404 UE5 6F Prologue Level Builder & Offline Validator")
    parser.add_argument("--generate-signs", action="store_true", help="Generate 8 RGBA 6F brush signs & door plaques")
    parser.add_argument("--force", action="store_true", help="Force regenerate sign PNGs")
    parser.add_argument("--self-test", action="store_true", help="Run offline geometry, clearance & PNG self-test")
    args = parser.parse_args(argv)

    if args.generate_signs:
        res = generate_6f_sign_pngs(force=args.force)
        print(
            f"[6F_Signs] Generated={res['generated']} / Total={res['manifest']['asset_count']} "
            f"-> {res['manifest_path']}"
        )

    if args.self_test or not args.generate_signs:
        report = run_offline_self_test()
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0 if report["ok"] else 1
    return 0


if __name__ == "__main__":
    raise SystemExit(_cli())

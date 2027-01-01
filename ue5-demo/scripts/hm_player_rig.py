#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
HorrorMechanics True First-Person Full-Body + Handheld Flashlight Rig Module
for Xingfuli 404 (1999) — UE 5.9 Blueprint Assembly (V2 Visual Polish).

Replaces legacy static viewmodel (`SM_FP_Hands_Flashlight`) with purchased
`/Game/HorrorMechanics` SkeletalMesh + Flashlight assets:
  1. `HM_BodyMesh` (`SK_PlayerCharacterH`, 58k-vert smooth full body on Pawn root,
     Yaw-only, `owner_no_see=False`, scaled 0.90 and positioned at `X=-14.0, Z=-160.0`
     with `head`/`neck_01`/`upperarm_r` hidden via `HideBoneByName` so looking down
     -55°..-80° cleanly reveals Chen Mo's 1999 dark-navy duty jacket torso, left arm,
     charcoal trousers, legs & dark work shoes with zero chest-blocking or low-poly facets).
  2. `PT_FPHandsMesh` (camera-space sway pivot at `(0,0,0)` keeping 100%
     compatibility with `build_1f_mechanics.py`'s existing Tick sway node) ->
     `HM_FPArmsMesh` (`SK_PlayerCharacterH` 58k-vert FP right arm in restrained 3A
     proportions with weathered matte skin + 1999 dark-navy sleeve cuff on forearm UV,
     playing `AS_Flashlight_Forward_Idle`, non-right-arm bones hidden) ->
     `HM_FlashlightMesh` (`SM_Flashlight` in weathered dark gunmetal + tarnished steel
     bezel MIs, snapped to `wieldable_socket` on `hand_r` in `UserConstructionScript`
     and leveled cleanly straight ahead at Pitch=-1.5°, Yaw=0.0°).
  3. Re-aligns `PT_Flashlight` (`SpotLightComponent`) and `PT_FlashlightSpill` cleanly
     6.5–8.0 cm IN FRONT OF the new flashlight glass lens (preventing back-collar
     specular blowout) and dials `PT_HandBounceLight` to subtle chiaroscuro fill.

Public Idempotent API:
  - attach_hm_body_and_flashlight(ctx, bp_pawn, camera_comp_name="PT_Camera", flashlight_comp_name="PT_Flashlight") -> dict
  - setup_hm_capture_rig(ctx, bp_cap_rig) -> dict
"""
from __future__ import annotations

import shutil
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

try:
    import unreal  # type: ignore
except ImportError:  # pragma: no cover - syntax check outside UE5
    unreal = None  # type: ignore


# ---------------------------------------------------------------------------
# Verified /Game/HorrorMechanics Asset Paths (UE 5.9 probed)
# ---------------------------------------------------------------------------
HM_BODY_SKELETAL_MESH = (
    "/Game/HorrorMechanics/ExampleAssets/Characters/Player/Meshes/SK_PlayerCharacterH"
)
HM_BODY_SKELETAL_MESH_FALLBACK = (
    "/Game/HorrorMechanics/ExampleAssets/Characters/Player/Meshes/SK_PlayerCharacter"
)
HM_FP_ARMS_SKELETAL_MESH = (
    "/Game/HorrorMechanics/ExampleAssets/Characters/Player/Meshes/SK_PlayerCharacterH"
)
HM_FLASHLIGHT_STATIC_MESH = (
    "/Game/HorrorMechanics/ExampleAssets/Wieldables/Flashlight/Meshes/SM_Flashlight"
)
HM_FLASHLIGHT_IDLE_ANIM = (
    "/Game/HorrorMechanics/ExampleAssets/Wieldables/Flashlight/Animations/AS_Flashlight_Forward_Idle"
)
HM_FLASHLIGHT_WALK_ANIM = (
    "/Game/HorrorMechanics/ExampleAssets/Wieldables/Flashlight/Animations/AS_Flashlight_Walk"
)
HM_FLASHLIGHT_JOG_ANIM = (
    "/Game/HorrorMechanics/ExampleAssets/Wieldables/Flashlight/Animations/AS_Flashlight_Jog"
)
HM_BODY_IDLE_ANIM = (
    "/Game/HorrorMechanics/ExampleAssets/Characters/Player/Animations/Locomotion/Idle/AS_Arms_Down_Idle"
)
HM_BODY_WALK_ANIM = (
    "/Game/HorrorMechanics/ExampleAssets/Characters/Player/Animations/Locomotion/Walk/AS_Walk_Fwd"
)
HM_FLASHLIGHT_IES_PROFILE = (
    "/Game/HorrorMechanics/ExampleAssets/Wieldables/Flashlight/IES/Flashlight_IES"
)
HM_WIELDABLE_SOCKET = "wieldable_socket"

# HorrorMechanics parent materials (never mutated on disk; overridden via dedicated MIs under HM_RIG_MAT_DIR)
HM_PARENT_ARMS = "/Game/HorrorMechanics/ExampleAssets/Characters/Player/Materials/MI_PlayerArms"
HM_PARENT_ARMS_TEX = "/Game/HorrorMechanics/ExampleAssets/Characters/Player/Textures/T_PlayerArms_BC"
HM_PARENT_GREY = "/Game/HorrorMechanics/ExampleAssets/MaterialInstances/MI_Grey"
HM_PARENT_BLACK = "/Game/HorrorMechanics/ExampleAssets/MaterialInstances/MI_Black"
HM_PARENT_FL_BODY = "/Game/HorrorMechanics/ExampleAssets/Wieldables/Flashlight/Materials/MI_FlashlightBody"
HM_PARENT_FL_CHROME = "/Game/HorrorMechanics/ExampleAssets/Wieldables/Flashlight/Materials/MI_FlashlightChrome"
HM_PARENT_FL_GLASS = "/Game/HorrorMechanics/ExampleAssets/Wieldables/Flashlight/Materials/MI_FlashlightGlass"
HM_PARENT_CLEAR_GLASS = "/Game/HorrorMechanics/ExampleAssets/MaterialInstances/MI_ClearGlass"

# Dedicated generated MaterialInstance & Texture destination (outside /Game/HorrorMechanics/)
HM_RIG_MAT_DIR = "/Game/Materials/Characters/HM_Rig"

# Component variable names exposed to callers & Blueprint graphs
BODY_MESH_VAR = "HM_BodyMesh"
FP_SWAY_PIVOT_VAR = "PT_FPHandsMesh"
FP_ARMS_MESH_VAR = "HM_FPArmsMesh"
FLASHLIGHT_MESH_VAR = "HM_FlashlightMesh"
WALKIE_PIVOT_VAR = "PT_WalkiePivot"
WALKIE_MESH_VAR = "HM_WalkieMesh"
WALKIE_FILL_VAR = "PT_WalkieFillLight"

# 1999 Handheld Brick Walkie-Talkie (left-hand foreground viewmodel; independent of right-hand flashlight!)
WALKIE_MESH_ASSET = "/Game/Meshes/BlenderProps_1F/SM_Blender_WalkieTalkie_90s"
WALKIE_RAISED_LOC: Tuple[float, float, float] = (34.0, -16.5, -14.5)
WALKIE_RAISED_ROT: Tuple[float, float, float] = (10.0, 18.0, -6.0)      # (Pitch, Yaw, Roll)
WALKIE_LOWERED_LOC: Tuple[float, float, float] = (28.0, -22.0, -44.0)
WALKIE_LOWERED_ROT: Tuple[float, float, float] = (-28.0, 26.0, -14.0)   # (Pitch, Yaw, Roll)

# Calibrated transforms (UE5 cm, Z-up, +X forward, +Y right, Rotator(pitch, yaw, roll))
# Full body uses 58k-vert SK_PlayerCharacterH scaled 0.90: X=-17.5 places the matte dark work shoes
# cleanly at bottom-center (~0.80–0.94 screen Y) when looking down -70..-76 deg while keeping the
# upper chest completely behind the camera frustum & flashlight cone apex (zero white-dome clipping!).
BODY_REL_LOC_PAWN: Tuple[float, float, float] = (-17.5, 0.0, -161.0)
BODY_REL_LOC_CAPTURE: Tuple[float, float, float] = (-24.0, 0.0, -162.0)  # Kept off-frame & hidden on Shot 1 level capture
BODY_REL_ROT: Tuple[float, float, float] = (0.0, -90.0, 0.0)  # Mesh +Y -> Actor +X
BODY_REL_SCALE: Tuple[float, float, float] = (0.90, 0.90, 0.90)

# Exact native HorrorMechanics FirstPersonArms pose from CH_PlayerCharacter + BP_Flashlight_WieldableActor:
#   CH_PlayerCharacter.FirstPersonArms: loc=(0.0, 0.0, -49.50), rot=(0.0, -90.0, 0.0), scale=(0.30, 0.30, 0.30)
#   at Camera FOV=90 deg.
#   BP_Flashlight_WieldableActor.AttachmentTransform on `wieldable_socket`:
#     loc=(1.1873, 0.0300, -1.0034), rot=(Pitch=-20.1883, Yaw=-15.2114, Roll=-25.2472)
#   We preserve HorrorMechanics's exact native rot=(0,-90,0), scale=(0.30,0.30,0.30), and attachment_transform,
#   applying optical X (+5.45cm) plus restrained lower-right framing (Y=+2.35cm, Z=-49.85cm) so the
#   flashlight bezel sits naturally in the lower-right corner without overlapping CH-04 Walkie-Talkie HUD.
FP_ARMS_REL_LOC: Tuple[float, float, float] = (5.45, 2.35, -49.85)
FP_ARMS_REL_ROT: Tuple[float, float, float] = (0.0, -90.0, 0.0)
FP_ARMS_REL_SCALE: Tuple[float, float, float] = (0.30, 0.30, 0.30)

# Desired camera-space SpotLight beam direction (dead straight down corridor, gentle -1.5 deg pitch)
FLASHLIGHT_AIM_PITCH_DEG = -1.5
FLASHLIGHT_AIM_YAW_DEG = 0.0

# Exact native BP_Flashlight_WieldableActor.AttachmentTransform on `wieldable_socket` (UE5 CDO probed)
HM_FLASHLIGHT_WIELDABLE_BP = (
    "/Game/HorrorMechanics/ExampleAssets/Blueprint/Wieldable/BP_Flashlight_WieldableActor"
)
FLASHLIGHT_SOCKET_REL_LOC: Tuple[float, float, float] = (1.1873, 0.0300, -1.0034)
FLASHLIGHT_SOCKET_REL_ROT: Tuple[float, float, float] = (-20.1883, -15.2114, -25.2472)
# Fallback component-space transform before UCS socket snap executes
FLASHLIGHT_FALLBACK_LOC: Tuple[float, float, float] = (-20.06, 42.292, 140.822)
FLASHLIGHT_FALLBACK_ROT: Tuple[float, float, float] = (5.741, 22.393, 27.974)

# Exact mesh-space transform of `wieldable_socket` at AS_Flashlight_Forward_Idle t=0 (UE5 FK verified)
_WS_MESH_LOC: Tuple[float, float, float] = (-20.06, 42.292, 140.822)
_WS_MESH_ROT: Tuple[float, float, float] = (5.741, 22.393, 27.974)

# Subtle natural fill light on hand & gunmetal barrel so fingers read cleanly in dark corridors without blowout
HAND_BOUNCE_LOC: Tuple[float, float, float] = (20.0, 8.0, 1.0)
HAND_BOUNCE_INTENSITY_CD = 0.065
HAND_BOUNCE_ATTEN_CM = 42.0

# SpotLight / Spill clearance ahead of flashlight glass lens (never inside or grazing collar!)
SPOTLIGHT_CLEARANCE_CM = 8.0
SPILL_CLEARANCE_CM = 6.5

# Bones hidden via HideBoneByName in UserConstructionScript
BODY_HIDDEN_BONES: Tuple[str, ...] = ("head", "neck_01", "upperarm_r")
FP_ARMS_HIDDEN_BONES: Tuple[str, ...] = ("head", "neck_01", "clavicle_l", "thigh_l", "thigh_r")


# ---------------------------------------------------------------------------
# Internal Helpers (ctx-safe & standalone-safe)
# ---------------------------------------------------------------------------
def _log_info(ctx: Any, msg: str) -> None:
    if ctx is not None and hasattr(ctx, "log_info"):
        ctx.log_info(f"[HMPlayerRig] {msg}")
    elif unreal is not None:
        unreal.log(f"[HMPlayerRig] {msg}")


def _log_warn(ctx: Any, msg: str) -> None:
    if ctx is not None and hasattr(ctx, "log_warn"):
        ctx.log_warn(f"[HMPlayerRig] {msg}")
    elif unreal is not None:
        unreal.log_warning(f"[HMPlayerRig] {msg}")


def _safe_set(ctx: Any, obj: Any, prop: str, val: Any) -> bool:
    if obj is None:
        return False
    if ctx is not None and hasattr(ctx, "safe_set_prop"):
        return bool(ctx.safe_set_prop(obj, prop, val))
    try:
        obj.set_editor_property(prop, val)
        return True
    except Exception:
        try:
            setattr(obj, prop, val)
            return True
        except Exception:
            return False


def _safe_get(ctx: Any, obj: Any, prop: str, default: Any = None) -> Any:
    if obj is None:
        return default
    if ctx is not None and hasattr(ctx, "safe_get_prop"):
        val = ctx.safe_get_prop(obj, prop)
        return default if val is None else val
    try:
        return obj.get_editor_property(prop)
    except Exception:
        return getattr(obj, prop, default)


def _asset_exists(ctx: Any, path: str) -> bool:
    if ctx is not None and hasattr(ctx, "asset_exists"):
        return bool(ctx.asset_exists(path))
    return bool(unreal.EditorAssetLibrary.does_asset_exist(path))


def _load_asset(ctx: Any, path: str) -> Any:
    if not _asset_exists(ctx, path):
        return None
    if ctx is not None and hasattr(ctx, "asset_load"):
        return ctx.asset_load(path)
    return unreal.EditorAssetLibrary.load_asset(path)


def _save_asset(ctx: Any, obj: Any) -> None:
    if obj is None:
        return
    if ctx is not None and hasattr(ctx, "asset_save_loaded"):
        ctx.asset_save_loaded(obj, only_if_is_dirty=False)
    else:
        try:
            unreal.EditorAssetLibrary.save_loaded_asset(obj, only_if_is_dirty=False)
        except Exception:
            pass


def _project_dir(ctx: Any) -> Path:
    if ctx is not None and hasattr(ctx, "PROJECT_DIR"):
        return Path(ctx.PROJECT_DIR).resolve()
    return Path(unreal.Paths.project_dir()).resolve()


def _get_subobject_subsystem(ctx: Any) -> Any:
    if ctx is not None and hasattr(ctx, "get_subsystem"):
        ss = ctx.get_subsystem("SubobjectDataSubsystem")
        if ss is not None:
            return ss
    return unreal.get_engine_subsystem(unreal.SubobjectDataSubsystem)


# ---------------------------------------------------------------------------
# Exact Camera-Space Flashlight Aim & Lens Tip Computation (UE5 MathLibrary)
# ---------------------------------------------------------------------------
def _read_native_hm_attachment_transform(
    ctx: Any = None,
) -> Tuple[Tuple[float, float, float], Tuple[float, float, float]]:
    """Read exact `attachment_transform` (loc, rot) directly from HorrorMechanics `BP_Flashlight_WieldableActor` CDO."""
    try:
        bp = _load_asset(ctx, HM_FLASHLIGHT_WIELDABLE_BP)
        if bp is not None and hasattr(bp, "generated_class"):
            cdo = unreal.get_default_object(bp.generated_class())
            att = cdo.get_editor_property("attachment_transform")
            if att is not None:
                tr = att.translation
                rt = att.rotation.rotator()
                return (
                    (round(float(tr.x), 4), round(float(tr.y), 4), round(float(tr.z), 4)),
                    (round(float(rt.pitch), 4), round(float(rt.yaw), 4), round(float(rt.roll), 4)),
                )
    except Exception:
        pass
    return FLASHLIGHT_SOCKET_REL_LOC, FLASHLIGHT_SOCKET_REL_ROT


def _compute_flashlight_socket_rot_and_tip(
    ctx: Any = None,
) -> Tuple[
    Tuple[float, float, float],
    Tuple[float, float, float],
    Tuple[float, float, float],
    Tuple[float, float, float],
]:
    """
    Compute:
      1) Exact native HorrorMechanics socket-local `(loc, rot)` from `BP_Flashlight_WieldableActor.attachment_transform`.
      2) Exact camera-space `(x, y, z)` of the front glass lens tip (`Y = +18.55` on `SM_Flashlight`).
      3) Exact camera-space `(x, y, z)` of `PT_Flashlight` SpotLight (cleared `+8cm` ahead of lens).
    """
    arm_tf = unreal.Transform(
        location=unreal.Vector(*FP_ARMS_REL_LOC),
        rotation=unreal.Rotator(
            pitch=FP_ARMS_REL_ROT[0], yaw=FP_ARMS_REL_ROT[1], roll=FP_ARMS_REL_ROT[2]
        ),
        scale=unreal.Vector(*FP_ARMS_REL_SCALE),
    )
    ws_mesh_tf = unreal.Transform(
        location=unreal.Vector(*_WS_MESH_LOC),
        rotation=unreal.Rotator(
            pitch=_WS_MESH_ROT[0], yaw=_WS_MESH_ROT[1], roll=_WS_MESH_ROT[2]
        ),
        scale=unreal.Vector(1.0, 1.0, 1.0),
    )
    ws_cam = unreal.MathLibrary.compose_transforms(ws_mesh_tf, arm_tf)

    aim_rot = unreal.Rotator(
        pitch=FLASHLIGHT_AIM_PITCH_DEG, yaw=FLASHLIGHT_AIM_YAW_DEG, roll=0.0
    )
    aim_fwd = aim_rot.get_forward_vector()
    sock_loc, sock_rot = _read_native_hm_attachment_transform(ctx)
    rel_r = unreal.Rotator(pitch=sock_rot[0], yaw=sock_rot[1], roll=sock_rot[2])

    # Compute exact lens tip position in PT_Camera space under HorrorMechanics native attachment_transform
    fl_local_tf = unreal.Transform(
        location=unreal.Vector(*sock_loc),
        rotation=rel_r,
        scale=unreal.Vector(1.0, 1.0, 1.0),
    )
    fl_cam_tf = unreal.MathLibrary.compose_transforms(fl_local_tf, ws_cam)
    tip_cam = fl_cam_tf.transform_location(unreal.Vector(0.0, 18.55, 0.0))
    tip_xyz = (round(float(tip_cam.x), 2), round(float(tip_cam.y), 2), round(float(tip_cam.z), 2))
    spot_xyz = (
        round(float(tip_cam.x + aim_fwd.x * SPOTLIGHT_CLEARANCE_CM), 2),
        round(float(tip_cam.y + aim_fwd.y * SPOTLIGHT_CLEARANCE_CM), 2),
        round(float(tip_cam.z + aim_fwd.z * SPOTLIGHT_CLEARANCE_CM), 2),
    )
    return sock_loc, sock_rot, tip_xyz, spot_xyz


# ---------------------------------------------------------------------------
# Dedicated Realistic 1999 Material Instances + Forearm Duty Cuff Texture
# ---------------------------------------------------------------------------
def _ensure_arms_cuff_texture(ctx: Any) -> Any:
    """
    Create `/Game/Materials/Characters/HM_Rig/T_HM_PlayerArms_1999Cuff` from HorrorMechanics's
    `T_PlayerArms_BC` via system Python + Pillow:
      - Keeps hand/finger UVs (y < 0.56) with realistic matte skin tone + micro-pore grain
      - Paints Chen Mo's 1999 dark-navy cotton-twill duty jacket sleeve cuff + seam on
        the lower forearm UV (y >= 0.565) with soft wrist occlusion shadow.
    Never modifies the original HorrorMechanics texture; falls back cleanly to None on error.
    """
    tex_asset_path = f"{HM_RIG_MAT_DIR}/T_HM_PlayerArms_1999Cuff"
    existing = _load_asset(ctx, tex_asset_path)
    if existing is not None:
        return existing

    src_tex = _load_asset(ctx, HM_PARENT_ARMS_TEX)
    if src_tex is None:
        return None

    py_exe = shutil.which("python") or shutil.which("python3")
    if not py_exe:
        _log_warn(ctx, "System python not found; skipping 1999 cuff texture composite.")
        return None

    work_dir = _project_dir(ctx) / "Saved" / "HM_Rig"
    work_dir.mkdir(parents=True, exist_ok=True)
    raw_png = work_dir / "T_PlayerArms_BC_raw.png"
    out_png = work_dir / "T_HM_PlayerArms_1999Cuff.png"

    try:
        if not raw_png.is_file():
            exp_task = unreal.AssetExportTask()
            exp_task.object = src_tex
            exp_task.filename = str(raw_png)
            exp_task.automated = True
            exp_task.prompt = False
            exp_task.replace_identical = True
            if not unreal.Exporter.run_asset_export_task(exp_task) or not raw_png.is_file():
                _log_warn(ctx, "Could not export T_PlayerArms_BC for cuff compositing.")
                return None

        pil_code = r"""
import sys, math
from PIL import Image, ImageEnhance, ImageFilter
import numpy as np

src_path, dst_path = sys.argv[1], sys.argv[2]
im = Image.open(src_path).convert("RGB")
w, h = im.size
arr = np.asarray(im, dtype=np.float32)

# 1. Realistic weathered night-shift skin tone (reduce cartoon peach saturation & brightness)
#    plus subtle deterministic skin-pore micro-grain (kills plastic mannequin look!)
rng = np.random.default_rng(19990404)
lum = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
sat_blend = 0.78
skin = lum[:, :, None] * (1.0 - sat_blend) + arr * sat_blend
# Warm gritty tone shift (slightly darker, cooler shadow undertones)
skin[:, :, 0] *= 0.84
skin[:, :, 1] *= 0.80
skin[:, :, 2] *= 0.76
grain = rng.normal(0.0, 3.8, size=(h, w, 1)).astype(np.float32)
skin = np.clip(skin + grain, 0.0, 255.0)

# 2. Paint 1999 dark-navy cotton-twill duty jacket sleeve cuff onto lower forearm UV (y >= 0.565*h)
yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
yn = yy / float(h)
xn = xx / float(w)

# Slight natural curve across wrist cuff line
cuff_y = 0.562 + 0.006 * np.sin(xn * math.pi * 4.0)

# Soft wrist AO shadow on bare skin just above cuff edge
ao_band = np.exp(-((yn - (cuff_y - 0.014)) / 0.016) ** 2) * (yn < cuff_y)
skin *= (1.0 - 0.34 * ao_band[:, :, None])

# Diagonal cotton-twill weave + subtle weathered fabric folds
twill = 0.5 + 0.5 * np.sin((xx + yy) * 0.85)
folds = 0.5 + 0.5 * np.sin(xn * 34.0 + 0.8 * np.sin(yn * 20.0))
cloth_noise = rng.normal(0.0, 2.6, size=(h, w)).astype(np.float32)

# Deep 1999 dark-navy cotton twill base (RGB ~ 22, 32, 48)
navy_r = 22.0 + 5.0 * twill + 4.5 * folds + cloth_noise
navy_g = 32.0 + 6.0 * twill + 5.5 * folds + cloth_noise
navy_b = 48.0 + 8.0 * twill + 7.5 * folds + cloth_noise
cloth = np.stack([navy_r, navy_g, navy_b], axis=-1)

# Subtle worn cotton highlight along cuff lip (0.565..0.576) & stitched double hem seam (~0.602)
edge_hi = np.exp(-((yn - (cuff_y + 0.006)) / 0.004) ** 2)
cloth += edge_hi[:, :, None] * np.array([10.0, 12.0, 15.0], dtype=np.float32)
seam_dark = np.exp(-((yn - (cuff_y + 0.036)) / 0.0022) ** 2)
cloth *= (1.0 - 0.32 * seam_dark[:, :, None])
stitch_dash = ((xx.astype(np.int32) // 6) % 2 == 0).astype(np.float32)
stitch_band = np.exp(-((yn - (cuff_y + 0.033)) / 0.0014) ** 2) * stitch_dash
cloth += stitch_band[:, :, None] * np.array([18.0, 22.0, 28.0], dtype=np.float32)

# Smooth 3px transition mask at cuff edge
mask = np.clip((yn - cuff_y) / 0.004, 0.0, 1.0)[:, :, None]
out = np.clip(skin * (1.0 - mask) + cloth * mask, 0.0, 255.0).astype(np.uint8)
Image.fromarray(out, mode="RGB").save(dst_path, format="PNG")
"""
        proc = subprocess.run(
            [py_exe, "-c", pil_code, str(raw_png), str(out_png)],
            capture_output=True,
            text=True,
            timeout=30,
        )
        if proc.returncode != 0 or not out_png.is_file():
            _log_warn(ctx, f"Cuff texture Pillow composite failed: {proc.stderr.strip()[:200]}")
            return None

        # Import into UE5 Content
        imp = unreal.AssetImportTask()
        imp.filename = str(out_png)
        imp.destination_path = HM_RIG_MAT_DIR
        imp.destination_name = "T_HM_PlayerArms_1999Cuff"
        imp.replace_existing = True
        imp.automated = True
        imp.save = True
        unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([imp])
        imported_tex = _load_asset(ctx, tex_asset_path)
        if imported_tex is not None:
            _safe_set(ctx, imported_tex, "srgb", True)
            _save_asset(ctx, imported_tex)
            _log_info(ctx, f"Imported 1999 cuff texture: {tex_asset_path}")
        return imported_tex
    except Exception as exc:
        _log_warn(ctx, f"Cuff texture creation skipped: {exc}")
        return None


def _get_or_create_mi(ctx: Any, name: str, parent_path: str) -> Any:
    asset_path = f"{HM_RIG_MAT_DIR}/{name}"
    parent_mat = _load_asset(ctx, parent_path)
    if parent_mat is None:
        return None
    mic = _load_asset(ctx, asset_path)
    if mic is None:
        at = unreal.AssetToolsHelpers.get_asset_tools()
        mic = at.create_asset(
            name, HM_RIG_MAT_DIR, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew()
        )
    if mic is not None:
        mel = unreal.MaterialEditingLibrary
        mel.set_material_instance_parent(mic, parent_mat)
    return mic


def _ensure_invisible_mask_material(ctx: Any) -> Any:
    """Create a NullRHI-safe fully transparent MaterialInstanceConstant (parent=MI_ClearGlass, already SK-compatible) to hide non-arm slots on HM_FPArmsMesh."""
    mic = _get_or_create_mi(ctx, "MI_HM_Invisible", HM_PARENT_CLEAR_GLASS)
    if mic is None:
        return None
    mel = unreal.MaterialEditingLibrary
    mel.set_material_instance_scalar_parameter_value(mic, "Opacity", 0.0)
    mel.set_material_instance_scalar_parameter_value(mic, "Specular", 0.0)
    mel.set_material_instance_scalar_parameter_value(mic, "Roughness", 1.0)
    mel.set_material_instance_vector_parameter_value(
        mic, "Color", unreal.LinearColor(0.0, 0.0, 0.0, 0.0)
    )
    mel.update_material_instance(mic)
    _save_asset(ctx, mic)
    return mic


def _ensure_hm_rig_materials(ctx: Any) -> Dict[str, Any]:
    """
    Create/update dedicated cohesive 1999 MaterialInstanceConstants under
    `/Game/Materials/Characters/HM_Rig/` (never modifying `/Game/HorrorMechanics/`):
      - `MI_HM_PlayerArms`: matte weathered skin + 1999 dark-navy cuff texture
      - `MI_HM_DutyJacket`: deep 1999 dark-navy matte twill (for `shirt`, `shirt_02`)
      - `MI_HM_DutyPants`: deep matte charcoal trousers (for `pants`)
      - `MI_HM_DutyShoes`: dark matte leather work shoes (for `shoes`)
      - `MI_HM_NeckSkin`: muted matte skin (for `skin`)
      - `MI_HM_FlashlightBody`: dark weathered gunmetal barrel (fixes 2.0 over-white blowout!)
      - `MI_HM_FlashlightChrome`: tarnished brushed steel collar (fixes blinding white dish glare!)
    """
    mel = unreal.MaterialEditingLibrary
    mats: Dict[str, Any] = {}

    def _finish(mic: Any, key: str) -> None:
        if mic is not None:
            mel.update_material_instance(mic)
            _save_asset(ctx, mic)
            mats[key] = mic

    # 1) Hands + 1999 navy forearm cuff
    mi_arms = _get_or_create_mi(ctx, "MI_HM_PlayerArms", HM_PARENT_ARMS)
    if mi_arms is not None:
        cuff_tex = _ensure_arms_cuff_texture(ctx)
        if cuff_tex is not None:
            mel.set_material_instance_texture_parameter_value(mi_arms, "BaseColor", cuff_tex)
        mel.set_material_instance_vector_parameter_value(
            mi_arms, "Color", unreal.LinearColor(0.34, 0.30, 0.27, 1.0)
        )
        mel.set_material_instance_scalar_parameter_value(mi_arms, "Roughness", 0.96)
        mel.set_material_instance_scalar_parameter_value(mi_arms, "Specular", 0.05)
        _finish(mi_arms, "arms")

    # 2) 1999 dark-navy matte duty jacket (inherits MI_Grey -> M_BaseAllTexturesParameters)
    mi_jacket = _get_or_create_mi(ctx, "MI_HM_DutyJacket", HM_PARENT_GREY)
    if mi_jacket is not None:
        mel.set_material_instance_vector_parameter_value(
            mi_jacket, "Color", unreal.LinearColor(0.016, 0.026, 0.044, 1.0)
        )
        mel.set_material_instance_scalar_parameter_value(mi_jacket, "Metallic", 0.0)
        mel.set_material_instance_scalar_parameter_value(mi_jacket, "Roughness", 0.96)
        mel.set_material_instance_scalar_parameter_value(mi_jacket, "Specular", 0.05)
        _finish(mi_jacket, "shirt")

    # 3) Dark charcoal duty trousers
    mi_pants = _get_or_create_mi(ctx, "MI_HM_DutyPants", HM_PARENT_GREY)
    if mi_pants is not None:
        mel.set_material_instance_vector_parameter_value(
            mi_pants, "Color", unreal.LinearColor(0.012, 0.014, 0.019, 1.0)
        )
        mel.set_material_instance_scalar_parameter_value(mi_pants, "Metallic", 0.0)
        mel.set_material_instance_scalar_parameter_value(mi_pants, "Roughness", 0.96)
        mel.set_material_instance_scalar_parameter_value(mi_pants, "Specular", 0.04)
        _finish(mi_pants, "pants")

    # 4) Dark matte worn work shoes (ultra-low specular kills look-down flashlight pearl-white blowout)
    mi_shoes = _get_or_create_mi(ctx, "MI_HM_DutyShoes", HM_PARENT_GREY)
    if mi_shoes is not None:
        mel.set_material_instance_vector_parameter_value(
            mi_shoes, "Color", unreal.LinearColor(0.008, 0.008, 0.010, 1.0)
        )
        mel.set_material_instance_scalar_parameter_value(mi_shoes, "Metallic", 0.0)
        mel.set_material_instance_scalar_parameter_value(mi_shoes, "Roughness", 0.92)
        mel.set_material_instance_scalar_parameter_value(mi_shoes, "Specular", 0.04)
        _finish(mi_shoes, "shoes")

    # 5) Muted matte collar/neck skin
    mi_skin = _get_or_create_mi(ctx, "MI_HM_NeckSkin", HM_PARENT_GREY)
    if mi_skin is not None:
        mel.set_material_instance_vector_parameter_value(
            mi_skin, "Color", unreal.LinearColor(0.16, 0.125, 0.10, 1.0)
        )
        mel.set_material_instance_scalar_parameter_value(mi_skin, "Metallic", 0.0)
        mel.set_material_instance_scalar_parameter_value(mi_skin, "Roughness", 0.96)
        mel.set_material_instance_scalar_parameter_value(mi_skin, "Specular", 0.04)
        _finish(mi_skin, "skin")

    # 6) Dark weathered gunmetal flashlight body (replaces 2.0 over-white Color!)
    mi_fl_body = _get_or_create_mi(ctx, "MI_HM_FlashlightBody", HM_PARENT_FL_BODY)
    if mi_fl_body is not None:
        mel.set_material_instance_vector_parameter_value(
            mi_fl_body, "Color", unreal.LinearColor(0.048, 0.053, 0.064, 1.0)
        )
        mel.set_material_instance_scalar_parameter_value(mi_fl_body, "Metallic", 0.72)
        mel.set_material_instance_scalar_parameter_value(mi_fl_body, "Roughness", 0.62)
        mel.set_material_instance_scalar_parameter_value(mi_fl_body, "Specular", 0.16)
        _finish(mi_fl_body, "fl_body")

    # 7) Tarnished brushed steel flashlight collar/bezel (kills blinding mirror-white blowout!)
    mi_fl_chrome = _get_or_create_mi(ctx, "MI_HM_FlashlightChrome", HM_PARENT_FL_CHROME)
    if mi_fl_chrome is not None:
        mel.set_material_instance_vector_parameter_value(
            mi_fl_chrome, "Color", unreal.LinearColor(0.11, 0.115, 0.125, 1.0)
        )
        mel.set_material_instance_scalar_parameter_value(mi_fl_chrome, "Metallic", 0.80)
        mel.set_material_instance_scalar_parameter_value(mi_fl_chrome, "Roughness", 0.50)
        mel.set_material_instance_scalar_parameter_value(mi_fl_chrome, "Specular", 0.12)
        _finish(mi_fl_chrome, "fl_chrome")

    # 8) Hardware-discarded invisible mask material (hides collar/torso/legs on camera-attached HM_FPArmsMesh)
    m_invis = _ensure_invisible_mask_material(ctx)
    if m_invis is not None:
        mats["invisible"] = m_invis

    return mats


# ---------------------------------------------------------------------------
# Subobject Helpers
# ---------------------------------------------------------------------------
def _gather_subobjects(sub_sys: Any, bp: Any) -> List[Dict[str, Any]]:
    data_lib = unreal.SubobjectDataBlueprintFunctionLibrary
    handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(bp) or [])
    items: List[Dict[str, Any]] = []
    for h in handles:
        d = data_lib.get_data(h)
        obj = data_lib.get_object_for_blueprint(d, bp)
        if obj is None:
            obj = data_lib.get_object(d)
        var_name = str(data_lib.get_variable_name(d)) if hasattr(data_lib, "get_variable_name") else ""
        disp_name = str(data_lib.get_display_name(d)) if hasattr(data_lib, "get_display_name") else ""
        is_root = bool(data_lib.is_root_component(d)) if hasattr(data_lib, "is_root_component") else False
        items.append({
            "handle": h,
            "data": d,
            "obj": obj,
            "var_name": var_name,
            "display_name": disp_name,
            "class_name": obj.get_class().get_name() if obj is not None else "",
            "is_root": is_root,
        })
    return items


def _find_subobject(items: List[Dict[str, Any]], var_name: str) -> Optional[Dict[str, Any]]:
    target_low = var_name.strip().lower()
    for it in items:
        if it["var_name"].strip().lower() == target_low:
            return it
    for it in items:
        dn = it["display_name"].replace("_GEN_VARIABLE", "").strip().lower()
        if dn == target_low:
            return it
    return None


def _find_root_subobject(items: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    for it in items:
        if it["is_root"]:
            return it
    for pref in ("CollisionComponent", "DefaultSceneRoot"):
        found = _find_subobject(items, pref)
        if found is not None:
            return found
    for it in items:
        if it["obj"] is not None and isinstance(it["obj"], unreal.SceneComponent):
            return it
    return items[0] if items else None


def _delete_subobject_if_exists(sub_sys: Any, bp: Any, root_h: Any, var_name: str) -> bool:
    items = _gather_subobjects(sub_sys, bp)
    found = _find_subobject(items, var_name)
    if found is None:
        return False
    try:
        sub_sys.delete_subobject(root_h, found["handle"], bp)
        return True
    except Exception:
        return False


def _ensure_component(
    ctx: Any,
    sub_sys: Any,
    bp: Any,
    root_h: Any,
    parent_h: Any,
    comp_cls: Any,
    comp_name: str,
) -> Tuple[Any, Any]:
    """Idempotently find or create a Blueprint component with exact class & parent."""
    items = _gather_subobjects(sub_sys, bp)
    existing = _find_subobject(items, comp_name)
    expected_cls_name = (
        comp_cls.static_class().get_name() if hasattr(comp_cls, "static_class") else comp_cls.__name__
    )
    if existing is not None:
        if existing["class_name"] == expected_cls_name:
            try:
                data_lib = unreal.SubobjectDataBlueprintFunctionLibrary
                cur_parent_h = data_lib.get_parent_handle(existing["data"])
                cur_parent_var = str(data_lib.get_variable_name(data_lib.get_data(cur_parent_h)))
                want_parent_var = str(data_lib.get_variable_name(data_lib.get_data(parent_h)))
                if cur_parent_var != want_parent_var and hasattr(sub_sys, "reparent_subobject"):
                    rp = unreal.ReparentSubobjectParams()
                    _safe_set(ctx, rp, "blueprint_context", bp)
                    _safe_set(ctx, rp, "new_parent_handle", parent_h)
                    sub_sys.reparent_subobject(rp, existing["handle"])
            except Exception:
                pass
            return existing["handle"], existing["obj"]
        _delete_subobject_if_exists(sub_sys, bp, root_h, comp_name)

    if ctx is not None and hasattr(ctx, "add_blueprint_component"):
        return ctx.add_blueprint_component(sub_sys, bp, parent_h, comp_cls, comp_name)

    params = unreal.AddNewSubobjectParams()
    _safe_set(ctx, params, "parent_handle", parent_h)
    _safe_set(ctx, params, "new_class", comp_cls)
    _safe_set(ctx, params, "blueprint_context", bp)
    new_h, fail_reason = sub_sys.add_new_subobject(params)
    if fail_reason and str(fail_reason).strip():
        _log_warn(ctx, f"add_new_subobject '{comp_name}' warning: {fail_reason}")
    if hasattr(sub_sys, "rename_subobject"):
        try:
            sub_sys.rename_subobject(new_h, unreal.Text(comp_name))
        except Exception:
            pass
    data_lib = unreal.SubobjectDataBlueprintFunctionLibrary
    d = data_lib.get_data(new_h)
    obj = data_lib.get_object_for_blueprint(d, bp) or data_lib.get_object(d)
    return new_h, obj


def _resolve_character_slot_materials(
    ctx: Any, sk_mesh: Any, rig_mats: Dict[str, Any], arms_only: bool = False
) -> Dict[int, Any]:
    """Map SK_PlayerCharacter / SK_PlayerCharacterH slots by slot name to cohesive 1999 duty uniform MIs."""
    if sk_mesh is None:
        return {}
    mi_arms = rig_mats.get("arms") or _load_asset(ctx, HM_PARENT_ARMS)
    if arms_only:
        m_invis = rig_mats.get("invisible")
        slot_lookup = {
            "arms": mi_arms,
            "shirt": m_invis,
            "shirt_02": m_invis,
            "pants": m_invis,
            "shoes": m_invis,
            "skin": m_invis,
            "head": m_invis,
        }
    else:
        mi_black = _load_asset(ctx, HM_PARENT_BLACK)
        mi_jacket = rig_mats.get("shirt") or mi_black
        mi_pants = rig_mats.get("pants") or mi_black
        mi_shoes = rig_mats.get("shoes") or mi_black
        mi_skin = rig_mats.get("skin") or mi_arms
        slot_lookup = {
            "arms": mi_arms,
            "shirt": mi_jacket,
            "shirt_02": mi_jacket,
            "pants": mi_pants,
            "shoes": mi_shoes,
            "skin": mi_skin,
        }
    overrides: Dict[int, Any] = {}
    mats = _safe_get(ctx, sk_mesh, "materials", []) or []
    for idx, entry in enumerate(mats):
        slot_name = str(_safe_get(ctx, entry, "material_slot_name", "")).strip().lower()
        mat = slot_lookup.get(slot_name)
        if mat is not None:
            overrides[idx] = mat
    return overrides


def _resolve_flashlight_slot_materials(ctx: Any, sm_fl: Any, rig_mats: Dict[str, Any]) -> Dict[int, Any]:
    """Map SM_Flashlight slots by slot name to dark weathered gunmetal + tarnished steel MIs."""
    if sm_fl is None:
        return {}
    slot_lookup = {
        "flashlight": rig_mats.get("fl_body"),
        "chrome": rig_mats.get("fl_chrome"),
    }
    overrides: Dict[int, Any] = {}
    mats = _safe_get(ctx, sm_fl, "static_materials", []) or []
    for idx, entry in enumerate(mats):
        slot_name = str(_safe_get(ctx, entry, "material_slot_name", "")).strip().lower()
        mat = slot_lookup.get(slot_name)
        if mat is not None:
            overrides[idx] = mat
    return overrides


def _configure_skeletal_mesh_comp(
    ctx: Any,
    comp: Any,
    sk_mesh: Any,
    anim_seq: Any,
    rig_mats: Dict[str, Any],
    rel_loc: Tuple[float, float, float],
    rel_rot: Tuple[float, float, float],
    rel_scale: Tuple[float, float, float] = (1.0, 1.0, 1.0),
    arms_only: bool = False,
    visible: bool = True,
) -> None:
    if comp is None:
        return
    if sk_mesh is not None:
        _safe_set(ctx, comp, "skeletal_mesh_asset", sk_mesh)
        if hasattr(comp, "set_skeletal_mesh_asset"):
            try:
                comp.set_skeletal_mesh_asset(sk_mesh)
            except Exception:
                pass
    _safe_set(ctx, comp, "relative_location", unreal.Vector(*rel_loc))
    _safe_set(
        ctx,
        comp,
        "relative_rotation",
        unreal.Rotator(pitch=float(rel_rot[0]), yaw=float(rel_rot[1]), roll=float(rel_rot[2])),
    )
    _safe_set(ctx, comp, "relative_scale3d", unreal.Vector(*rel_scale))
    _safe_set(ctx, comp, "visible", bool(visible))
    _safe_set(ctx, comp, "hidden_in_game", not bool(visible))
    _safe_set(ctx, comp, "owner_no_see", False)
    _safe_set(ctx, comp, "only_owner_see", False)
    # Camera-attached props must not leave a second copy in the world lighting or shadow passes.
    _safe_set(ctx, comp, "visible_in_reflection_captures", False)
    _safe_set(ctx, comp, "visible_in_real_time_sky_captures", False)
    _safe_set(ctx, comp, "visible_in_ray_tracing", False)
    _safe_set(ctx, comp, "affect_distance_field_lighting", False)
    _safe_set(ctx, comp, "affect_dynamic_indirect_lighting", False)
    _safe_set(ctx, comp, "cast_shadow", False)
    _safe_set(ctx, comp, "cast_dynamic_shadow", False)
    _safe_set(ctx, comp, "cast_static_shadow", False)
    _safe_set(ctx, comp, "cast_contact_shadow", False)
    _safe_set(ctx, comp, "cast_hidden_shadow", False)
    _safe_set(ctx, comp, "cast_capsule_direct_shadow", False)
    _safe_set(ctx, comp, "cast_capsule_indirect_shadow", False)
    _safe_set(ctx, comp, "receives_decals", False)
    _safe_set(ctx, comp, "generate_overlap_events", False)
    _safe_set(ctx, comp, "always_create_physics_state", False)
    _safe_set(ctx, comp, "should_update_physics_volume", False)
    _safe_set(ctx, comp, "enable_auto_lod_generation", False)
    if hasattr(unreal, "CanBeCharacterBase"):
        _safe_set(ctx, comp, "can_character_step_up_on", unreal.CanBeCharacterBase.ECB_NO)
    if hasattr(unreal, "CollisionEnabled") and hasattr(comp, "set_collision_enabled"):
        try:
            comp.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
        except Exception:
            pass
    # Dual-58k SK_PlayerCharacterH CPU/GPU skinning & bounds optimization:
    # - Fixed skeletal bounds eliminate per-frame 58k-vert/PhysicsAsset bounds recomputation
    #   (slight bounds_scale margin prevents near-plane or steep look-down frustum culling).
    # - ONLY_TICK_POSE_WHEN_RENDERED skips pose & bone-transform evaluation completely when
    #   HM_BodyMesh is outside the forward camera frustum or hidden inside a wardrobe.
    # - URO + skip kinematic/bounds updates + disable cloth/morph/per-bone velocity skinning
    #   trim wasted GameThread & GPU vertex buffer churn without changing visuals.
    _safe_set(ctx, comp, "component_use_fixed_skel_bounds", True)
    _safe_set(ctx, comp, "bounds_scale", 1.15 if arms_only else 1.05)
    _safe_set(ctx, comp, "enable_update_rate_optimizations", True)
    _safe_set(ctx, comp, "skip_kinematic_update_when_interpolating", True)
    _safe_set(ctx, comp, "skip_bounds_update_when_interpolating", True)
    _safe_set(ctx, comp, "per_bone_motion_blur", False)
    _safe_set(ctx, comp, "disable_cloth_simulation", True)
    _safe_set(ctx, comp, "disable_morph_target", True)
    if hasattr(unreal, "VisibilityBasedAnimTickOption"):
        _safe_set(
            ctx,
            comp,
            "visibility_based_anim_tick_option",
            unreal.VisibilityBasedAnimTickOption.ONLY_TICK_POSE_WHEN_RENDERED,
        )

    if anim_seq is not None and hasattr(unreal, "AnimationMode"):
        _safe_set(ctx, comp, "animation_mode", unreal.AnimationMode.ANIMATION_SINGLE_NODE)
        anim_data = _safe_get(ctx, comp, "animation_data")
        if anim_data is not None:
            _safe_set(ctx, anim_data, "anim_to_play", anim_seq)
            _safe_set(ctx, anim_data, "saved_looping", True)
            _safe_set(ctx, anim_data, "saved_playing", True)
            _safe_set(ctx, anim_data, "saved_position", 0.0)
            _safe_set(ctx, anim_data, "saved_play_rate", 1.0)
            _safe_set(ctx, comp, "animation_data", anim_data)

    slot_overrides = _resolve_character_slot_materials(ctx, sk_mesh, rig_mats, arms_only=arms_only)
    for slot_idx, mat in slot_overrides.items():
        try:
            comp.set_material(slot_idx, mat)
        except Exception:
            pass


def _configure_flashlight_mesh_comp(
    ctx: Any, comp: Any, sm_flashlight: Any, rig_mats: Dict[str, Any]
) -> None:
    if comp is None:
        return
    if sm_flashlight is not None:
        _safe_set(ctx, comp, "static_mesh", sm_flashlight)
    _safe_set(ctx, comp, "relative_location", unreal.Vector(*FLASHLIGHT_FALLBACK_LOC))
    _safe_set(
        ctx,
        comp,
        "relative_rotation",
        unreal.Rotator(
            pitch=FLASHLIGHT_FALLBACK_ROT[0],
            yaw=FLASHLIGHT_FALLBACK_ROT[1],
            roll=FLASHLIGHT_FALLBACK_ROT[2],
        ),
    )
    _safe_set(ctx, comp, "relative_scale3d", unreal.Vector(1.0, 1.0, 1.0))
    _safe_set(ctx, comp, "visible", True)
    _safe_set(ctx, comp, "hidden_in_game", False)
    _safe_set(ctx, comp, "owner_no_see", False)
    _safe_set(ctx, comp, "only_owner_see", False)
    # Camera-attached props must not leave a second copy in the world lighting or shadow passes.
    _safe_set(ctx, comp, "visible_in_reflection_captures", False)
    _safe_set(ctx, comp, "visible_in_real_time_sky_captures", False)
    _safe_set(ctx, comp, "visible_in_ray_tracing", False)
    _safe_set(ctx, comp, "affect_distance_field_lighting", False)
    _safe_set(ctx, comp, "affect_dynamic_indirect_lighting", False)
    _safe_set(ctx, comp, "cast_shadow", False)
    _safe_set(ctx, comp, "cast_dynamic_shadow", False)
    _safe_set(ctx, comp, "cast_static_shadow", False)
    _safe_set(ctx, comp, "cast_contact_shadow", False)
    _safe_set(ctx, comp, "receives_decals", False)
    _safe_set(ctx, comp, "generate_overlap_events", False)
    _safe_set(ctx, comp, "always_create_physics_state", False)
    _safe_set(ctx, comp, "should_update_physics_volume", False)
    _safe_set(ctx, comp, "evaluate_world_position_offset", False)
    _safe_set(ctx, comp, "enable_auto_lod_generation", False)
    if hasattr(unreal, "CanBeCharacterBase"):
        _safe_set(ctx, comp, "can_character_step_up_on", unreal.CanBeCharacterBase.ECB_NO)
    if hasattr(unreal, "CollisionEnabled") and hasattr(comp, "set_collision_enabled"):
        try:
            comp.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
        except Exception:
            pass
    slot_overrides = _resolve_flashlight_slot_materials(ctx, sm_flashlight, rig_mats)
    for slot_idx, mat in slot_overrides.items():
        try:
            comp.set_material(slot_idx, mat)
        except Exception:
            pass


def _configure_walkie_mesh_comp(ctx: Any, comp: Any, sm_walkie: Any) -> None:
    if comp is None:
        return
    if sm_walkie is not None:
        _safe_set(ctx, comp, "static_mesh", sm_walkie)
    _safe_set(ctx, comp, "relative_location", unreal.Vector(0.0, 0.0, 0.0))
    _safe_set(ctx, comp, "relative_rotation", unreal.Rotator(pitch=0.0, yaw=0.0, roll=0.0))
    _safe_set(ctx, comp, "relative_scale3d", unreal.Vector(1.0, 1.0, 1.0))
    # Hidden when idle; raised & revealed during Chief He calls!
    _safe_set(ctx, comp, "visible", False)
    _safe_set(ctx, comp, "hidden_in_game", False)
    _safe_set(ctx, comp, "owner_no_see", False)
    _safe_set(ctx, comp, "only_owner_see", False)
    _safe_set(ctx, comp, "visible_in_reflection_captures", False)
    _safe_set(ctx, comp, "visible_in_real_time_sky_captures", False)
    _safe_set(ctx, comp, "visible_in_ray_tracing", False)
    _safe_set(ctx, comp, "affect_distance_field_lighting", False)
    _safe_set(ctx, comp, "affect_dynamic_indirect_lighting", False)
    _safe_set(ctx, comp, "cast_shadow", False)
    _safe_set(ctx, comp, "cast_dynamic_shadow", False)
    _safe_set(ctx, comp, "cast_static_shadow", False)
    _safe_set(ctx, comp, "cast_contact_shadow", False)
    _safe_set(ctx, comp, "receives_decals", False)
    _safe_set(ctx, comp, "generate_overlap_events", False)
    _safe_set(ctx, comp, "always_create_physics_state", False)
    _safe_set(ctx, comp, "should_update_physics_volume", False)
    _safe_set(ctx, comp, "evaluate_world_position_offset", False)
    _safe_set(ctx, comp, "enable_auto_lod_generation", False)
    if hasattr(unreal, "CanBeCharacterBase"):
        _safe_set(ctx, comp, "can_character_step_up_on", unreal.CanBeCharacterBase.ECB_NO)
    if hasattr(unreal, "CollisionEnabled") and hasattr(comp, "set_collision_enabled"):
        try:
            comp.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
        except Exception:
            pass


def _wire_pin(ctx: Any, out_pin: Any, in_pin: Any, label: str) -> bool:
    if ctx is not None and hasattr(ctx, "_bp_wire"):
        return bool(ctx._bp_wire(out_pin, in_pin, label))
    pl = unreal.BlueprintGraphPinLibrary
    if out_pin is None or in_pin is None or not pl.is_valid(out_pin) or not pl.is_valid(in_pin):
        _log_warn(ctx, f"Pin wire skipped (invalid pin): {label}")
        return False
    return bool(pl.try_create_connection(out_pin, in_pin))


def _set_pin(ctx: Any, node: Any, pin_name: str, value: str) -> bool:
    if ctx is not None and hasattr(ctx, "_bp_set_pin"):
        return bool(ctx._bp_set_pin(node, pin_name, value))
    bel = unreal.BlueprintEditorLibrary
    pl = unreal.BlueprintGraphPinLibrary
    pin = bel.find_input_pin(node, pin_name)
    if pin is None or not pl.is_valid(pin):
        _log_warn(ctx, f"Pin '{pin_name}' not found on {bel.get_node_title(node)}")
        return False
    return bool(pl.set_pin_value(pin, value))


def _wire_ucs_rig_setup(
    ctx: Any,
    bp: Any,
    body_var: Optional[str],
    fp_arms_var: str,
    flashlight_var: str,
    socket_rel_rot: Tuple[float, float, float],
    socket_rel_loc: Tuple[float, float, float] = FLASHLIGHT_SOCKET_REL_LOC,
    body_hidden_bones: Sequence[str] = BODY_HIDDEN_BONES,
    fp_arms_hidden_bones: Sequence[str] = FP_ARMS_HIDDEN_BONES,
) -> bool:
    """
    Idempotently wire `UserConstructionScript` so BOTH Editor capture AND PIE/Standalone:
      1. Snap `HM_FlashlightMesh` to `HM_FPArmsMesh`'s `wieldable_socket` (`hand_r`)
         and level its `+Y` lens axis straight ahead down the corridor.
      2. Hide `head`, `neck_01`, `upperarm_r` on `HM_BodyMesh`.
      3. Hide `head`, `neck_01`, `clavicle_l`, `thigh_l`, `thigh_r` on `HM_FPArmsMesh`.
    """
    bel = unreal.BlueprintEditorLibrary
    bge = unreal.BlueprintGraphEditor

    bel.compile_blueprint(bp)

    ucs = bel.find_graph(bp, "UserConstructionScript") if hasattr(bel, "find_graph") else None
    if ucs is None:
        for g in (bel.list_graphs(bp) or []):
            if g.get_name() == "UserConstructionScript":
                ucs = g
                break
    if ucs is None:
        _log_warn(ctx, f"UserConstructionScript graph not found on {bp.get_name()}")
        return False

    ued = bge.get_graph_editor(ucs)
    if ued is None:
        _log_warn(ctx, f"BlueprintGraphEditor unavailable for UserConstructionScript on {bp.get_name()}")
        return False

    all_nodes = list(ued.list_nodes_of_class(unreal.K2Node) or [])
    entry_node = None
    stale_nodes = []
    for n in all_nodes:
        cls_name = n.get_class().get_name()
        if cls_name == "K2Node_FunctionEntry" and entry_node is None:
            entry_node = n
        else:
            stale_nodes.append(n)

    if entry_node is None:
        _log_warn(ctx, f"Entry node missing in UserConstructionScript on {bp.get_name()}")
        return False

    if stale_nodes:
        ued.remove_nodes(stale_nodes)

    cur_exec = bel.find_then_pin(entry_node)

    # 1) Snap HM_FlashlightMesh -> HM_FPArmsMesh @ wieldable_socket
    n_att = ued.add_call_function_node("/Script/Engine.SceneComponent.K2_AttachToComponent")
    g_fl = ued.add_get_member_variable_node(flashlight_var)
    g_arms = ued.add_get_member_variable_node(fp_arms_var)
    _wire_pin(ctx, cur_exec, bel.find_execute_pin(n_att), "UCS.AttachFL")
    _wire_pin(ctx, bel.find_result_pin(g_fl), bel.find_self_pin(n_att), "UCS.AttachFL.Self")
    _wire_pin(ctx, bel.find_result_pin(g_arms), bel.find_input_pin(n_att, "Parent"), "UCS.AttachFL.Parent")
    _set_pin(ctx, n_att, "SocketName", HM_WIELDABLE_SOCKET)
    _set_pin(ctx, n_att, "LocationRule", "SnapToTarget")
    _set_pin(ctx, n_att, "RotationRule", "SnapToTarget")
    _set_pin(ctx, n_att, "ScaleRule", "KeepRelative")
    _set_pin(ctx, n_att, "bWeldSimulatedBodies", "false")
    cur_exec = bel.find_then_pin(n_att)

    # 2) Apply HorrorMechanics native BP_Flashlight_WieldableActor.AttachmentTransform on wieldable_socket
    n_rot = ued.add_call_function_node("/Script/Engine.SceneComponent.K2_SetRelativeLocationAndRotation")
    n_fl_loc = ued.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeVector")
    _set_pin(ctx, n_fl_loc, "X", f"{socket_rel_loc[0]:.4f}")
    _set_pin(ctx, n_fl_loc, "Y", f"{socket_rel_loc[1]:.4f}")
    _set_pin(ctx, n_fl_loc, "Z", f"{socket_rel_loc[2]:.4f}")
    n_fl_rot = ued.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
    _set_pin(ctx, n_fl_rot, "Roll", f"{socket_rel_rot[2]:.4f}")
    _set_pin(ctx, n_fl_rot, "Pitch", f"{socket_rel_rot[0]:.4f}")
    _set_pin(ctx, n_fl_rot, "Yaw", f"{socket_rel_rot[1]:.4f}")
    g_fl2 = ued.add_get_member_variable_node(flashlight_var)
    _wire_pin(ctx, cur_exec, bel.find_execute_pin(n_rot), "UCS.AimFL")
    _wire_pin(ctx, bel.find_result_pin(g_fl2), bel.find_self_pin(n_rot), "UCS.AimFL.Self")
    _wire_pin(ctx, bel.find_result_pin(n_fl_loc), bel.find_input_pin(n_rot, "NewLocation"), "UCS.AimFL.Loc")
    _wire_pin(ctx, bel.find_result_pin(n_fl_rot), bel.find_input_pin(n_rot, "NewRotation"), "UCS.AimFL.Rot")
    _set_pin(ctx, n_rot, "bSweep", "false")
    _set_pin(ctx, n_rot, "bTeleport", "true")
    cur_exec = bel.find_then_pin(n_rot)

    # 3) Hide head / neck_01 / upperarm_r on HM_BodyMesh
    if body_var:
        g_body = ued.add_get_member_variable_node(body_var)
        body_pin = bel.find_result_pin(g_body)
        for bone_name in body_hidden_bones:
            n_hb = ued.add_call_function_node("/Script/Engine.SkinnedMeshComponent.HideBoneByName")
            _wire_pin(ctx, cur_exec, bel.find_execute_pin(n_hb), f"UCS.HideBody.{bone_name}")
            _wire_pin(ctx, body_pin, bel.find_self_pin(n_hb), f"UCS.HideBody.{bone_name}.Self")
            _set_pin(ctx, n_hb, "BoneName", bone_name)
            _set_pin(ctx, n_hb, "PhysBodyOption", "PBO_None")
            cur_exec = bel.find_then_pin(n_hb)

    # 4) Hide head / neck_01 / clavicle_l / thigh_l / thigh_r on HM_FPArmsMesh
    g_arms2 = ued.add_get_member_variable_node(fp_arms_var)
    arms_pin = bel.find_result_pin(g_arms2)
    for bone_name in fp_arms_hidden_bones:
        n_ha = ued.add_call_function_node("/Script/Engine.SkinnedMeshComponent.HideBoneByName")
        _wire_pin(ctx, cur_exec, bel.find_execute_pin(n_ha), f"UCS.HideArms.{bone_name}")
        _wire_pin(ctx, arms_pin, bel.find_self_pin(n_ha), f"UCS.HideArms.{bone_name}.Self")
        _set_pin(ctx, n_ha, "BoneName", bone_name)
        _set_pin(ctx, n_ha, "PhysBodyOption", "PBO_None")
        cur_exec = bel.find_then_pin(n_ha)

    return True


def _align_pawn_flashlight_lights(
    ctx: Any,
    items: List[Dict[str, Any]],
    flashlight_comp_name: str,
    spot_loc: Tuple[float, float, float],
    tip_loc: Tuple[float, float, float],
) -> None:
    """
    Align PT_Flashlight & PT_FlashlightSpill cleanly AHEAD of the flashlight glass lens
    so neither cone back-illuminates the metallic collar, and dial PT_HandBounceLight to
    subtle moody fill so skin/metal never blow out white.
    """
    aim_rot = unreal.Rotator(
        pitch=FLASHLIGHT_AIM_PITCH_DEG, yaw=FLASHLIGHT_AIM_YAW_DEG, roll=0.0
    )
    aim_fwd = aim_rot.get_forward_vector()
    spill_loc = (
        round(float(tip_loc[0] + aim_fwd.x * SPILL_CLEARANCE_CM), 2),
        round(float(tip_loc[1] + aim_fwd.y * SPILL_CLEARANCE_CM), 2),
        round(float(tip_loc[2] + aim_fwd.z * SPILL_CLEARANCE_CM), 2),
    )

    fl_entry = _find_subobject(items, flashlight_comp_name)
    if fl_entry is not None and fl_entry["obj"] is not None:
        _safe_set(ctx, fl_entry["obj"], "relative_location", unreal.Vector(*spot_loc))
        _safe_set(ctx, fl_entry["obj"], "relative_rotation", aim_rot)
        ies_tex = _load_asset(ctx, HM_FLASHLIGHT_IES_PROFILE)
        if ies_tex is not None:
            _safe_set(ctx, fl_entry["obj"], "ies_texture", ies_tex)
            _safe_set(ctx, fl_entry["obj"], "use_ies_brightness", False)

    spill_entry = _find_subobject(items, "PT_FlashlightSpill")
    if spill_entry is not None and spill_entry["obj"] is not None:
        _safe_set(ctx, spill_entry["obj"], "relative_location", unreal.Vector(*spill_loc))
        _safe_set(ctx, spill_entry["obj"], "relative_rotation", aim_rot)
        _safe_set(ctx, spill_entry["obj"], "cast_shadows", False)

    bounce_entry = _find_subobject(items, "PT_HandBounceLight")
    if bounce_entry is not None and bounce_entry["obj"] is not None:
        _safe_set(ctx, bounce_entry["obj"], "relative_location", unreal.Vector(*HAND_BOUNCE_LOC))
        _safe_set(ctx, bounce_entry["obj"], "intensity", HAND_BOUNCE_INTENSITY_CD)
        _safe_set(ctx, bounce_entry["obj"], "attenuation_radius", HAND_BOUNCE_ATTEN_CM)
        _safe_set(ctx, bounce_entry["obj"], "cast_shadows", False)
        _safe_set(ctx, bounce_entry["obj"], "volumetric_scattering_intensity", 0.0)
        _safe_set(ctx, bounce_entry["obj"], "affect_global_illumination", False)


def _load_hm_assets(ctx: Any) -> Tuple[Any, Any, Any, Any, Any]:
    sk_body = _load_asset(ctx, HM_BODY_SKELETAL_MESH) or _load_asset(ctx, HM_BODY_SKELETAL_MESH_FALLBACK)
    sk_arms = _load_asset(ctx, HM_FP_ARMS_SKELETAL_MESH) or sk_body
    sm_fl = _load_asset(ctx, HM_FLASHLIGHT_STATIC_MESH)
    anim_fl = _load_asset(ctx, HM_FLASHLIGHT_IDLE_ANIM)
    anim_body = _load_asset(ctx, HM_BODY_IDLE_ANIM) or anim_fl

    missing = []
    if sk_body is None:
        missing.append(HM_BODY_SKELETAL_MESH)
    if sm_fl is None:
        missing.append(HM_FLASHLIGHT_STATIC_MESH)
    if anim_fl is None:
        missing.append(HM_FLASHLIGHT_IDLE_ANIM)
    if missing:
        raise RuntimeError(f"HorrorMechanics required asset(s) missing: {missing}")

    return sk_body, sk_arms, sm_fl, anim_fl, anim_body


# ---------------------------------------------------------------------------
# Public API 1: BP_PTPlayerPawn Full-Body + Handheld Flashlight Rig
# ---------------------------------------------------------------------------
def attach_hm_body_and_flashlight(
    ctx: Any,
    bp_pawn: Any,
    camera_comp_name: str = "PT_Camera",
    flashlight_comp_name: str = "PT_Flashlight",
) -> Dict[str, Any]:
    """
    Idempotently replace legacy `SM_FP_Hands_Flashlight` in `BP_PTPlayerPawn` with
    HorrorMechanics smooth full-body SkeletalMesh (`HM_BodyMesh`) + restrained high-res
    FP right arm with 1999 dark-navy cuff (`HM_FPArmsMesh` under `PT_FPHandsMesh` sway
    pivot) + right-hand socketed dark gunmetal flashlight (`HM_FlashlightMesh` ->
    `wieldable_socket`) and align `SpotLight`/`Spill` cleanly ahead of the glass lens.
    """
    if unreal is None:
        raise RuntimeError("attach_hm_body_and_flashlight must run inside Unreal Engine Python.")
    if bp_pawn is None:
        raise ValueError("bp_pawn must not be None")

    sk_body, sk_arms, sm_fl, anim_fl, anim_body = _load_hm_assets(ctx)
    rig_mats = _ensure_hm_rig_materials(ctx)
    sock_loc, sock_rot, tip_xyz, spot_xyz = _compute_flashlight_socket_rot_and_tip(ctx)

    # 1) Configure Pawn CDO: turn full body on Yaw, keep upright on Pitch so looking down shows body/legs!
    try:
        bel = unreal.BlueprintEditorLibrary
        bel.compile_blueprint(bp_pawn)
        gen_cls = bp_pawn.generated_class()
        if gen_cls is not None:
            cdo = unreal.get_default_object(gen_cls)
            _safe_set(ctx, cdo, "use_controller_rotation_yaw", True)
            _safe_set(ctx, cdo, "use_controller_rotation_pitch", False)
            _safe_set(ctx, cdo, "use_controller_rotation_roll", False)
            mc = _safe_get(ctx, cdo, "mesh_component")
            if mc is not None:
                _safe_set(ctx, mc, "visible", False)
                _safe_set(ctx, mc, "hidden_in_game", True)
    except Exception as exc:
        _log_warn(ctx, f"BP_PTPlayerPawn CDO Yaw config partial: {exc}")

    # 2) Gather existing components & locate root + camera
    sub_sys = _get_subobject_subsystem(ctx)
    if sub_sys is None:
        raise RuntimeError("SubobjectDataSubsystem unavailable")

    items = _gather_subobjects(sub_sys, bp_pawn)
    root_entry = _find_root_subobject(items)
    if root_entry is None:
        raise RuntimeError("Root component not found in bp_pawn")
    root_h = root_entry["handle"]

    cam_entry = _find_subobject(items, camera_comp_name)
    if cam_entry is None:
        cam_h, cam_obj = _ensure_component(
            ctx, sub_sys, bp_pawn, root_h, root_h, unreal.CameraComponent, camera_comp_name
        )
        if cam_obj is not None:
            _safe_set(ctx, cam_obj, "use_pawn_control_rotation", True)
    else:
        cam_h = cam_entry["handle"]
        if cam_entry["obj"] is not None:
            _safe_set(ctx, cam_entry["obj"], "use_pawn_control_rotation", True)

    # 3) Attach / update smooth 58k-vert full-body HM_BodyMesh on Pawn root
    _body_h, body_obj = _ensure_component(
        ctx, sub_sys, bp_pawn, root_h, root_h, unreal.SkeletalMeshComponent, BODY_MESH_VAR
    )
    _configure_skeletal_mesh_comp(
        ctx,
        body_obj,
        sk_body,
        anim_body,
        rig_mats,
        rel_loc=BODY_REL_LOC_PAWN,
        rel_rot=BODY_REL_ROT,
        rel_scale=BODY_REL_SCALE,
    )

    # 4) Replace legacy StaticMeshComponent PT_FPHandsMesh with SceneComponent sway pivot at (0,0,0)
    pivot_h, pivot_obj = _ensure_component(
        ctx, sub_sys, bp_pawn, root_h, cam_h, unreal.SceneComponent, FP_SWAY_PIVOT_VAR
    )
    if pivot_obj is not None:
        _safe_set(ctx, pivot_obj, "relative_location", unreal.Vector(0.0, 0.0, 0.0))
        _safe_set(ctx, pivot_obj, "relative_rotation", unreal.Rotator(0.0, 0.0, 0.0))
        _safe_set(ctx, pivot_obj, "relative_scale3d", unreal.Vector(1.0, 1.0, 1.0))
        _safe_set(ctx, pivot_obj, "should_update_physics_volume", False)

    # 5) Attach / update restrained high-res FP arms HM_FPArmsMesh under sway pivot (arms slot ONLY, collar/torso masked out!)
    arms_h, arms_obj = _ensure_component(
        ctx, sub_sys, bp_pawn, root_h, pivot_h, unreal.SkeletalMeshComponent, FP_ARMS_MESH_VAR
    )
    _configure_skeletal_mesh_comp(
        ctx,
        arms_obj,
        sk_arms,
        anim_fl,
        rig_mats,
        rel_loc=FP_ARMS_REL_LOC,
        rel_rot=FP_ARMS_REL_ROT,
        rel_scale=FP_ARMS_REL_SCALE,
        arms_only=True,
    )

    # 6) Attach / update dark gunmetal HorrorMechanics flashlight HM_FlashlightMesh under HM_FPArmsMesh
    _fl_h, fl_obj = _ensure_component(
        ctx, sub_sys, bp_pawn, root_h, arms_h, unreal.StaticMeshComponent, FLASHLIGHT_MESH_VAR
    )
    _configure_flashlight_mesh_comp(ctx, fl_obj, sm_fl, rig_mats)

    # 6b) Attach left-hand 1999 brick walkie-talkie viewmodel under PT_Camera (hidden when idle;
    #     independent of right-hand flashlight so both hands work cleanly together!)
    walkie_raised_loc = WALKIE_RAISED_LOC
    walkie_raised_rot = WALKIE_RAISED_ROT
    walkie_lowered_loc = WALKIE_LOWERED_LOC
    walkie_lowered_rot = WALKIE_LOWERED_ROT
    walkie_asset_path = WALKIE_MESH_ASSET
    try:
        import blender_1f_props  # type: ignore

        wspec = blender_1f_props.get_walkie_talkie_spec()
        if isinstance(wspec, dict):
            walkie_asset_path = str(wspec.get("ue5_mesh_path") or walkie_asset_path)
            vm = wspec.get("recommended_left_hand_viewmodel") or {}
            if len(vm.get("raised_relative_location_cm") or []) == 3:
                walkie_raised_loc = tuple(float(v) for v in vm["raised_relative_location_cm"])
            if len(vm.get("raised_relative_rotation_pyr") or []) == 3:
                walkie_raised_rot = tuple(float(v) for v in vm["raised_relative_rotation_pyr"])
            if len(vm.get("lowered_relative_location_cm") or []) == 3:
                walkie_lowered_loc = tuple(float(v) for v in vm["lowered_relative_location_cm"])
            if len(vm.get("lowered_relative_rotation_pyr") or []) == 3:
                walkie_lowered_rot = tuple(float(v) for v in vm["lowered_relative_rotation_pyr"])
    except Exception:
        pass

    wk_piv_h, wk_piv_obj = _ensure_component(
        ctx, sub_sys, bp_pawn, root_h, cam_h, unreal.SceneComponent, WALKIE_PIVOT_VAR
    )
    if wk_piv_obj is not None:
        _safe_set(ctx, wk_piv_obj, "relative_location", unreal.Vector(*walkie_lowered_loc))
        _safe_set(
            ctx,
            wk_piv_obj,
            "relative_rotation",
            unreal.Rotator(pitch=walkie_lowered_rot[0], yaw=walkie_lowered_rot[1], roll=walkie_lowered_rot[2]),
        )
        _safe_set(ctx, wk_piv_obj, "relative_scale3d", unreal.Vector(1.0, 1.0, 1.0))
        _safe_set(ctx, wk_piv_obj, "visible", False)
        _safe_set(ctx, wk_piv_obj, "should_update_physics_volume", False)

    sm_walkie = _load_asset(ctx, walkie_asset_path)
    _wk_m_h, wk_m_obj = _ensure_component(
        ctx, sub_sys, bp_pawn, root_h, wk_piv_h, unreal.StaticMeshComponent, WALKIE_MESH_VAR
    )
    _configure_walkie_mesh_comp(ctx, wk_m_obj, sm_walkie)

    _wk_l_h, wk_l_obj = _ensure_component(
        ctx, sub_sys, bp_pawn, root_h, wk_piv_h, unreal.PointLightComponent, WALKIE_FILL_VAR
    )
    if wk_l_obj is not None:
        _safe_set(ctx, wk_l_obj, "relative_location", unreal.Vector(-14.0, 5.0, 4.0))
        if hasattr(unreal, "LightUnits"):
            _safe_set(ctx, wk_l_obj, "intensity_units", unreal.LightUnits.CANDELAS)
        _safe_set(ctx, wk_l_obj, "intensity", 0.055)
        _safe_set(ctx, wk_l_obj, "use_temperature", True)
        _safe_set(ctx, wk_l_obj, "temperature", 4200.0)
        _safe_set(ctx, wk_l_obj, "attenuation_radius", 34.0)
        _safe_set(ctx, wk_l_obj, "cast_shadows", False)
        _safe_set(ctx, wk_l_obj, "volumetric_scattering_intensity", 0.0)
        _safe_set(ctx, wk_l_obj, "affect_global_illumination", False)
        _safe_set(ctx, wk_l_obj, "visible", False)

    # 7) Reparent PT_Flashlight / PT_FlashlightSpill / PT_HandBounceLight under PT_FPHandsMesh sway pivot
    #    so handheld beam naturally tracks walking sway, mouse-look lag & stress tremor, then align ahead of lens!
    items_after = _gather_subobjects(sub_sys, bp_pawn)
    if hasattr(sub_sys, "reparent_subobject"):
        for light_var in (flashlight_comp_name, "PT_FlashlightSpill", "PT_HandBounceLight"):
            le = _find_subobject(items_after, light_var)
            if le is not None:
                try:
                    rp = unreal.ReparentSubobjectParams()
                    _safe_set(ctx, rp, "blueprint_context", bp_pawn)
                    _safe_set(ctx, rp, "new_parent_handle", pivot_h)
                    sub_sys.reparent_subobject(rp, le["handle"])
                except Exception:
                    pass
        items_after = _gather_subobjects(sub_sys, bp_pawn)
    _align_pawn_flashlight_lights(ctx, items_after, flashlight_comp_name, spot_xyz, tip_xyz)

    # 8) Wire UserConstructionScript (socket snap + HorrorMechanics native AttachmentTransform + bone hides)
    _wire_ucs_rig_setup(
        ctx,
        bp_pawn,
        body_var=BODY_MESH_VAR,
        fp_arms_var=FP_ARMS_MESH_VAR,
        flashlight_var=FLASHLIGHT_MESH_VAR,
        socket_rel_rot=sock_rot,
        socket_rel_loc=sock_loc,
    )

    if ctx is not None and hasattr(ctx, "_bp_assert_clean_compile"):
        ctx._bp_assert_clean_compile(bp_pawn, bp_pawn.get_name())
    else:
        unreal.BlueprintEditorLibrary.compile_blueprint(bp_pawn)

    _log_info(
        ctx,
        f"Attached V2 HorrorMechanics TFP rig ({BODY_MESH_VAR} + {FP_ARMS_MESH_VAR} + "
        f"{FLASHLIGHT_MESH_VAR}@{HM_WIELDABLE_SOCKET}, lens={tip_xyz}, spot={spot_xyz}) to {bp_pawn.get_name()}.",
    )
    return {
        "body_mesh_var": BODY_MESH_VAR,
        "fp_sway_pivot_var": FP_SWAY_PIVOT_VAR,
        "fp_arms_var": FP_ARMS_MESH_VAR,
        "flashlight_mesh_var": FLASHLIGHT_MESH_VAR,
        "flashlight_socket": HM_WIELDABLE_SOCKET,
        "body_mesh_asset": HM_BODY_SKELETAL_MESH,
        "fp_arms_asset": HM_FP_ARMS_SKELETAL_MESH,
        "flashlight_asset": HM_FLASHLIGHT_STATIC_MESH,
        "body_idle_anim": HM_BODY_IDLE_ANIM,
        "body_walk_anim": HM_BODY_WALK_ANIM,
        "flashlight_idle_anim": HM_FLASHLIGHT_IDLE_ANIM,
        "flashlight_walk_anim": HM_FLASHLIGHT_WALK_ANIM,
        "flashlight_jog_anim": HM_FLASHLIGHT_JOG_ANIM,
        "flashlight_ies_profile": HM_FLASHLIGHT_IES_PROFILE,
        "flashlight_lens_cam_cm": list(tip_xyz),
        "flashlight_spot_loc_cm": list(spot_xyz),
        "flashlight_spot_rot_deg": [FLASHLIGHT_AIM_PITCH_DEG, FLASHLIGHT_AIM_YAW_DEG, 0.0],
        "hand_bounce_loc_cm": list(HAND_BOUNCE_LOC),
        "walkie_pivot_var": WALKIE_PIVOT_VAR,
        "walkie_mesh_var": WALKIE_MESH_VAR,
        "walkie_fill_var": WALKIE_FILL_VAR,
        "walkie_asset": walkie_asset_path,
        "walkie_raised_loc_cm": list(walkie_raised_loc),
        "walkie_raised_rot_pyr": list(walkie_raised_rot),
        "walkie_lowered_loc_cm": list(walkie_lowered_loc),
        "walkie_lowered_rot_pyr": list(walkie_lowered_rot),
    }


# ---------------------------------------------------------------------------
# Public API 2: BP_CaptureViewmodelRig (Hero Shot 1 Editor Capture Rig)
# ---------------------------------------------------------------------------
def setup_hm_capture_rig(ctx: Any, bp_cap_rig: Any) -> Dict[str, Any]:
    """
    Idempotently update `BP_CaptureViewmodelRig` so Hero Shot 1 (`Cam_01_1F_OriginalCorridor`)
    showcases the V2 HorrorMechanics restrained right forearm/cuff/hand + smooth grounded body +
    dark gunmetal `SM_Flashlight` while preserving `HandBounceLight` and PIE auto-hide behavior.
    """
    if unreal is None:
        raise RuntimeError("setup_hm_capture_rig must run inside Unreal Engine Python.")
    if bp_cap_rig is None:
        raise ValueError("bp_cap_rig must not be None")

    sk_body, sk_arms, sm_fl, anim_fl, anim_body = _load_hm_assets(ctx)
    rig_mats = _ensure_hm_rig_materials(ctx)
    sock_loc, sock_rot, tip_xyz, _spot_xyz = _compute_flashlight_socket_rot_and_tip(ctx)

    sub_sys = _get_subobject_subsystem(ctx)
    if sub_sys is None:
        raise RuntimeError("SubobjectDataSubsystem unavailable")

    items = _gather_subobjects(sub_sys, bp_cap_rig)
    root_entry = _find_root_subobject(items)
    if root_entry is None:
        raise RuntimeError("Root component not found in bp_cap_rig")
    root_h = root_entry["handle"]

    _delete_subobject_if_exists(sub_sys, bp_cap_rig, root_h, "ViewmodelHands")

    # 1) Keep HM_BodyMesh component for API symmetry but hidden on level Hero Shot 1 (zero collar clip!)
    _body_h, body_obj = _ensure_component(
        ctx, sub_sys, bp_cap_rig, root_h, root_h, unreal.SkeletalMeshComponent, BODY_MESH_VAR
    )
    _configure_skeletal_mesh_comp(
        ctx,
        body_obj,
        sk_body,
        anim_body,
        rig_mats,
        rel_loc=BODY_REL_LOC_CAPTURE,
        rel_rot=BODY_REL_ROT,
        rel_scale=BODY_REL_SCALE,
        visible=False,
    )

    # 2) Restrained foreground high-res HorrorMechanics right arm + 1999 cuff + hand (arms slot only!)
    arms_h, arms_obj = _ensure_component(
        ctx, sub_sys, bp_cap_rig, root_h, root_h, unreal.SkeletalMeshComponent, FP_ARMS_MESH_VAR
    )
    _configure_skeletal_mesh_comp(
        ctx,
        arms_obj,
        sk_arms,
        anim_fl,
        rig_mats,
        rel_loc=FP_ARMS_REL_LOC,
        rel_rot=FP_ARMS_REL_ROT,
        rel_scale=FP_ARMS_REL_SCALE,
        arms_only=True,
    )

    # 3) Socketed dark gunmetal HorrorMechanics flashlight
    _fl_h, fl_obj = _ensure_component(
        ctx, sub_sys, bp_cap_rig, root_h, arms_h, unreal.StaticMeshComponent, FLASHLIGHT_MESH_VAR
    )
    _configure_flashlight_mesh_comp(ctx, fl_obj, sm_fl, rig_mats)

    # 4) Preserve/align subtle HandBounceLight so existing BeginPlay SetVisibility(false) stays valid
    _hb_h, hb_obj = _ensure_component(
        ctx, sub_sys, bp_cap_rig, root_h, root_h, unreal.PointLightComponent, "HandBounceLight"
    )
    if hb_obj is not None:
        _safe_set(ctx, hb_obj, "relative_location", unreal.Vector(*HAND_BOUNCE_LOC))
        if hasattr(unreal, "LightUnits"):
            _safe_set(ctx, hb_obj, "intensity_units", unreal.LightUnits.CANDELAS)
        _safe_set(ctx, hb_obj, "intensity", HAND_BOUNCE_INTENSITY_CD)
        _safe_set(ctx, hb_obj, "use_temperature", True)
        _safe_set(ctx, hb_obj, "temperature", 3200.0)
        if ctx is not None and hasattr(ctx, "make_rgb_color"):
            _safe_set(ctx, hb_obj, "light_color", ctx.make_rgb_color(255, 218, 174))
        _safe_set(ctx, hb_obj, "attenuation_radius", HAND_BOUNCE_ATTEN_CM)
        _safe_set(ctx, hb_obj, "source_radius", 10.0)
        _safe_set(ctx, hb_obj, "cast_shadows", False)
        _safe_set(ctx, hb_obj, "volumetric_scattering_intensity", 0.0)
        _safe_set(ctx, hb_obj, "affect_global_illumination", False)

    # 5) Wire UserConstructionScript (runs in Editor viewport for Hero Shot 1 capture!)
    _wire_ucs_rig_setup(
        ctx,
        bp_cap_rig,
        body_var=BODY_MESH_VAR,
        fp_arms_var=FP_ARMS_MESH_VAR,
        flashlight_var=FLASHLIGHT_MESH_VAR,
        socket_rel_rot=sock_rot,
        socket_rel_loc=sock_loc,
    )

    if ctx is not None and hasattr(ctx, "_bp_assert_clean_compile"):
        ctx._bp_assert_clean_compile(bp_cap_rig, bp_cap_rig.get_name())
    else:
        unreal.BlueprintEditorLibrary.compile_blueprint(bp_cap_rig)

    _log_info(
        ctx,
        f"Configured V2 HorrorMechanics capture rig ({BODY_MESH_VAR} + {FP_ARMS_MESH_VAR} + "
        f"{FLASHLIGHT_MESH_VAR}@{HM_WIELDABLE_SOCKET}, lens={tip_xyz}) on {bp_cap_rig.get_name()}.",
    )
    return {
        "body_mesh_var": BODY_MESH_VAR,
        "fp_arms_var": FP_ARMS_MESH_VAR,
        "flashlight_mesh_var": FLASHLIGHT_MESH_VAR,
        "flashlight_socket": HM_WIELDABLE_SOCKET,
        "hand_bounce_var": "HandBounceLight",
        "flashlight_lens_cam_cm": list(tip_xyz),
    }

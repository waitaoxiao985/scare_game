"""
Shared True-3D Buckshot-Roulette Cinema Helpers for 《幸福里 404》 102s Opening Film.

Builds cleanly on our user-approved Rev 2 Look-Dev (`lookdev_v2/set_common_and_frame01.py` &
`lookdev_v2/render_lookdev_v2_all.py`) and `@oss-scout`'s 4 upgraded MPFB2 anatomical rigs (#65):
  - Exact WAV RMS lip-sync envelope loader (`load_speech_envelope`) for Lao Zhou & Director He
  - Smooth easing / handheld camera / breathing / blinking / finger-curl / world-space IK solvers
  - Uncompressed `art-source/exports/*.glb` loader (`prop_door_iron`, `prop_door_wood`, `prop_locker_iron`,
    `prop_breaker_90s`, `prop_meterbox_90s`)
  - Fast EEVEE Next animation setup (`960×540` @ `24fps`, `16` samples — matches `buckshot_post_540p.py` 1:1!)
  - Unified `--mode preview` (renders 1 hero frame per shot in ~2s for visual QC) vs `--mode render` (full animation!)
"""

from __future__ import annotations

import math
import sys
import wave
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

LOOKDEV_DIR = Path(r"d:\scare_game\art-source\opening_cinema\lookdev_v2")
if str(LOOKDEV_DIR) not in sys.path:
    sys.path.insert(0, str(LOOKDEV_DIR))

from set_common_and_frame01 import (
    DECALS_DIR,
    DESK_TEX_DIR,
    GAME_TEX_DIR,
    OPENING_ROOT,
    REPO_ROOT,
    SET_TEX_DIR,
    add_box,
    add_cone,
    add_cylinder,
    add_light,
    add_plane,
    build_banker_lamp,
    build_iron_flashlight,
    build_red_lantern_radio,
    build_red_shoes,
    build_wood_clipboard,
    clear_scene,
    load_image,
    make_camera,
    make_emissive_particle_mat,
    make_pbr_mat,
    make_soft_smoke_mat,
    make_terrazzo_mat,
    make_wall_plaster_dado_mat,
    setup_buckshot_eevee,
)
from render_lookdev_v2_all import (
    EXPORTS_DIR,
    RIGS_DIR,
    add_decal,
    append_mpfb_rig,
    attach_wrist_ik,
    build_archive_box_prop,
    build_office_shell,
    curl_fingers,
    hide_arm_side,
    import_export_glb,
    pb_rot,
    pose_seated_legs,
    solve_bone_tip_to_world,
    t2b,
)

FPS = 24
VOICES_DIR = OPENING_ROOT / "audio" / "voices"
RENDERS_3D_DIR = OPENING_ROOT / "renders_3d_v2"
PREVIEW_3D_DIR = OPENING_ROOT / "preview_3d_v2"


def clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def smoothstep(a: float, b: float, x: float) -> float:
    if abs(b - a) < 1e-9:
        return 1.0 if x >= b else 0.0
    t = clamp01((x - a) / (b - a))
    return t * t * (3.0 - 2.0 * t)


def smootherstep(a: float, b: float, x: float) -> float:
    if abs(b - a) < 1e-9:
        return 1.0 if x >= b else 0.0
    t = clamp01((x - a) / (b - a))
    return t * t * t * (t * (t * 6.0 - 15.0) + 10.0)


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def lerp_vec(a: Vector, b: Vector, t: float) -> Vector:
    return a.lerp(b, t)


def set_linear_fcurves(obj: bpy.types.Object) -> None:
    if not obj or not obj.animation_data or not obj.animation_data.action:
        return
    for fc in obj.animation_data.action.fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = "LINEAR"


def setup_cinema_scene(
    num_frames: int,
    samples: int = 16,
    exposure: float = 0.14,
    world_strength: float = 0.03,
    vol_density: float = 0.015,
    vol_color: Tuple[float, float, float] = (0.85, 0.80, 0.68),
    vol_end: float = 11.0,
) -> None:
    """Configure local Blender 4.5 EEVEE Next for fast, razor-sharp 960×540 @ 24fps Buckshot-Roulette rendering."""
    setup_buckshot_eevee(
        width=960,
        height=540,
        samples=samples,
        exposure=exposure,
        world_strength=world_strength,
        vol_density=vol_density,
        vol_color=vol_color,
        vol_end=vol_end,
    )
    sc = bpy.context.scene
    sc.render.fps = FPS
    sc.render.fps_base = 1.0
    sc.frame_start = 1
    sc.frame_end = num_frames
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGB"
    sc.render.image_settings.compression = 15  # Fast PNG encode!


def load_speech_envelope(wav_path: Path, shot_start_sec: float, voice_start_sec: float, num_frames: int) -> np.ndarray:
    """Extract normalized 24fps speech RMS envelope [0..1] directly from actual WAV voice track for accurate jaw lip-sync!"""
    env = np.zeros(num_frames, dtype=np.float32)
    if not wav_path.exists():
        return env
    with wave.open(str(wav_path), "rb") as wf:
        sr = wf.getframerate()
        nch = wf.getnchannels()
        sw = wf.getsampwidth()
        raw = wf.readframes(wf.getnframes())
    if sw == 2:
        data = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    else:
        data = np.frombuffer(raw, dtype=np.float32)
    if nch > 1:
        data = data.reshape(-1, nch).mean(axis=1)

    for fi in range(num_frames):
        t_global = shot_start_sec + fi / float(FPS)
        t_wav = t_global - voice_start_sec
        if t_wav < 0.0:
            continue
        i0 = int(t_wav * sr)
        i1 = int((t_wav + 1.0 / float(FPS)) * sr)
        if i0 >= len(data):
            continue
        seg = data[max(0, i0) : min(len(data), i1)]
        if len(seg) > 0:
            rms = float(np.sqrt(np.mean(seg * seg)))
            env[fi] = min(1.0, rms * 5.2)

    # Smooth slightly with 3-tap kernel so jaw motion feels organic and never jitters
    if num_frames >= 3:
        sm = env.copy()
        sm[1:-1] = 0.25 * env[:-2] + 0.50 * env[1:-1] + 0.25 * env[2:]
        return sm
    return env


def animate_camera_path(
    cam: bpy.types.Object,
    num_frames: int,
    loc_fn,
    look_fn,
    roll_fn=None,
    focus_fn=None,
    lens_fn=None,
) -> None:
    """Bake per-frame smooth cinematic camera position, target orientation, roll, DoF focus, and optional lens."""
    for f in range(1, num_frames + 1):
        u = (f - 1) / float(max(1, num_frames - 1))
        t_sec = (f - 1) / float(FPS)
        loc = Vector(loc_fn(t_sec, u))
        look = Vector(look_fn(t_sec, u))
        roll_deg = float(roll_fn(t_sec, u)) if roll_fn else 0.0
        direction = look - loc
        rot_q = direction.to_track_quat("-Z", "Y")
        if abs(roll_deg) > 1e-4:
            rot_q = rot_q @ Euler((0.0, 0.0, math.radians(roll_deg)), "XYZ").to_quaternion()
        cam.location = loc
        cam.rotation_euler = rot_q.to_euler("XYZ")
        cam.keyframe_insert("location", frame=f)
        cam.keyframe_insert("rotation_euler", frame=f)
        if focus_fn is not None:
            cam.data.dof.focus_distance = float(focus_fn(t_sec, u, direction.length))
            cam.data.dof.keyframe_insert("focus_distance", frame=f)
        if lens_fn is not None:
            cam.data.lens = float(lens_fn(t_sec, u))
            cam.data.keyframe_insert("lens", frame=f)
    set_linear_fcurves(cam)


def animate_breathing_and_speech(
    arm: bpy.types.Object,
    num_frames: int,
    base_spine03_deg: Tuple[float, float, float] = (6.0, 0.0, 0.0),
    base_head_deg: Tuple[float, float, float] = (4.0, 0.0, 0.0),
    breath_amp: float = 1.4,
    breath_hz: float = 0.28,
    head_sway_deg: Tuple[float, float, float] = (1.2, 0.8, 1.5),
    speech_env: Optional[np.ndarray] = None,
    jaw_closed_rad: float = -0.045,
    jaw_open_max_rad: float = 0.135,
) -> None:
    """Animate natural chest breathing, subtle micro head life, and WAV-synced realistic jaw speech!"""
    pb_sp = arm.pose.bones.get("spine03")
    pb_hd = arm.pose.bones.get("head")
    pb_jaw = arm.pose.bones.get("jaw")
    for f in range(1, num_frames + 1):
        t = (f - 1) / float(FPS)
        br = math.sin(t * 2.0 * math.pi * breath_hz)
        if pb_sp:
            pb_sp.rotation_euler = (
                math.radians(base_spine03_deg[0] + br * breath_amp),
                math.radians(base_spine03_deg[1]),
                math.radians(base_spine03_deg[2] + math.sin(t * 0.7) * 0.4),
            )
            pb_sp.keyframe_insert("rotation_euler", frame=f)
        if pb_hd:
            sp_nod = (float(speech_env[f - 1]) * 1.8) if speech_env is not None else 0.0
            pb_hd.rotation_euler = (
                math.radians(base_head_deg[0] + math.sin(t * 1.1) * head_sway_deg[0] + sp_nod),
                math.radians(base_head_deg[1] + math.sin(t * 0.85 + 0.8) * head_sway_deg[1]),
                math.radians(base_head_deg[2] + math.sin(t * 0.65 + 1.5) * head_sway_deg[2]),
            )
            pb_hd.keyframe_insert("rotation_euler", frame=f)
        if pb_jaw:
            amp = float(speech_env[f - 1]) if speech_env is not None else 0.0
            pb_jaw.rotation_euler = (jaw_closed_rad + amp * (jaw_open_max_rad - jaw_closed_rad), 0.0, 0.0)
            pb_jaw.keyframe_insert("rotation_euler", frame=f)
    set_linear_fcurves(arm)


def render_shot_output(shot_id: str, mode: str, preview_frame: Optional[int] = None) -> None:
    """Render either a single QC preview frame (`--mode preview`) or full animation (`--mode render`)."""
    sc = bpy.context.scene
    if mode == "preview":
        PREVIEW_3D_DIR.mkdir(parents=True, exist_ok=True)
        pf = preview_frame if preview_frame is not None else max(1, sc.frame_end // 2)
        sc.frame_set(pf)
        out_p = PREVIEW_3D_DIR / f"{shot_id}_raw.png"
        sc.render.filepath = str(out_p)
        bpy.ops.render.render(write_still=True)
        print(f"[cinema_3d] PREVIEW {shot_id} (F{pf:03d}/{sc.frame_end}) -> {out_p}", flush=True)
    else:
        shot_dir = RENDERS_3D_DIR / shot_id
        shot_dir.mkdir(parents=True, exist_ok=True)
        sc.render.filepath = str(shot_dir / "f_")
        bpy.ops.render.render(animation=True)
        print(f"[cinema_3d] RENDERED {shot_id} ({sc.frame_end} frames) -> {shot_dir}", flush=True)


def fix_lin_standing_waist(lin_objs: Sequence[bpy.types.Object]) -> None:
    """Close standing-pose lower-back blouse/trouser gap cleanly (verified in Rev 2 Frame 03!)."""
    for o in lin_objs:
        if o.type != "MESH":
            continue
        nm = o.name.lower()
        if "clothes_01" in nm:
            for v in o.data.vertices:
                if v.co.z > 0.78:
                    v.co.z += 0.048 * min(1.0, (v.co.z - 0.78) / 0.08)
            o.data.update()
        elif "clothes_00" in nm:
            for v in o.data.vertices:
                if v.co.z < 0.90:
                    v.co.z -= 0.036 * min(1.0, (0.90 - v.co.z) / 0.05)
            o.data.update()

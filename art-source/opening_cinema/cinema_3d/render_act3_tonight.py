"""
Act 3 (`顶班` · 52.0–76.0s, Frames 1249–1824, Shots 12–16) — 100% 1ST-PERSON CHEN MO POV!

Uses `@oss-scout`'s Rev 2 `chenmo_fp_hand_hi.blend` & `director_he_hi.blend` (#65) — ZERO 3rd-person Chen Mo,
ZERO old low-poly arms!

Shots:
  - shot_12 (`52.0–56.0s`, 96f): 1st-person anatomical cuffed RIGHT hand grasping brass lever (`52.3s` clunk) and pushing
      open weathered `prop_door_wood.glb` office door (`52.7s` creak), spilling warm tungsten desk light & Director He's silhouette.
  - shot_13 (`56.0–61.5s`, 132f): Approved Rev 2 Buckshot-Roulette across-desk confrontation! Director He (centered glasses,
      relaxed bent elbows, dark-emerald banker's lamp, steel lockers & wallchart) speaking with WAV-synced jaw motion
      (`shot13_director_he.wav` @ `56.72–61.07s`) while sliding the wooden clipboard & `城南供电所 · 销户单` forward (`58.2s`)!
  - shot_14 (`61.5–66.5s`, 120f): 1st-person tilt-down & slow macro push-in onto `城南供电所 · 销户单` (`抄表员：陈默` +
      crimson official round seal) while Director He's cold gaze behind glinting glasses watches unblinkingly above!
  - shot_15 (`66.5–71.5s`, 120f): 1st-person looking down as BOTH anatomical cuffed hands ergonomically grip the LEFT & RIGHT
      outer side walls of the weathered corrugated kraft box (`幸福里四号楼 · 00-07`) and lift its heavy weight off the desk
      during `shot15_director_he.wav` (`67.30–70.63s`)!
  - shot_16 (`71.5–76.0s`, 108f): 1st-person rainy midnight archway as heavy rusted iron bar gate slams violently shut
      w/ camera impact shake (`72.30s`), followed by tarnished brass padlock snapping locked (`73.45s`) in pouring cold rain!
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

CINEMA_DIR = Path(r"d:\scare_game\art-source\opening_cinema\cinema_3d")
if str(CINEMA_DIR) not in sys.path:
    sys.path.insert(0, str(CINEMA_DIR))

from cinema_common import (
    EXPORTS_DIR,
    FPS,
    RIGS_DIR,
    SET_TEX_DIR,
    VOICES_DIR,
    add_box,
    add_cylinder,
    add_light,
    add_plane,
    animate_breathing_and_speech,
    animate_camera_path,
    append_mpfb_rig,
    attach_wrist_ik,
    build_archive_box_prop,
    build_banker_lamp,
    build_office_shell,
    build_wood_clipboard,
    clear_scene,
    curl_fingers,
    hide_arm_side,
    import_export_glb,
    lerp,
    load_image,
    load_speech_envelope,
    make_camera,
    make_emissive_particle_mat,
    make_pbr_mat,
    make_terrazzo_mat,
    make_wall_plaster_dado_mat,
    pb_rot,
    pose_seated_legs,
    render_shot_output,
    setup_cinema_scene,
    smootherstep,
)


def _add_office_desk_props() -> None:
    build_banker_lamp(loc=(-0.60, 0.84, 0.752), yaw_deg=-30.0, lit=True)
    mug_mat = make_pbr_mat("EnamelMug", (0.82, 0.80, 0.74, 1.0), roughness=0.28, coat_weight=0.5)
    add_cylinder("EnamelMug", (-0.36, 0.74, 0.805), 0.042, 0.10, mug_mat)
    add_cylinder("InkPad", (0.36, 0.78, 0.762), 0.042, 0.018, make_pbr_mat("RedTin", (0.54, 0.07, 0.05, 1.0), 0.5))
    phone_mat = make_pbr_mat("RotaryPhone", (0.04, 0.045, 0.05, 1.0), roughness=0.38, coat_weight=0.4)
    add_box("PhoneBase", (0.58, 0.88, 0.795), (0.16, 0.18, 0.08), phone_mat, bevel=0.014)
    add_cylinder("PhoneHandset", (0.58, 0.88, 0.855), 0.022, 0.21, phone_mat, rot=(0, math.pi * 0.5, math.radians(-12)))


# =============================================================================
# SHOT 12 (52.0–56.0s, 96f) — 1st-Person Right Hand Pushing Open Office Door!
# =============================================================================
def build_shot_12(mode: str, samples: int = 16) -> None:
    nf = 96
    clear_scene()
    setup_cinema_scene(nf, samples=samples, exposure=0.18, world_strength=0.02, vol_density=0.020, vol_color=(0.94, 0.78, 0.52), vol_end=10.0)

    # Outer dim station corridor (y < -0.75) opening into warm tungsten-lit duty office (y > -0.75)!
    build_office_shell()
    _add_office_desk_props()

    wall_cor = make_wall_plaster_dado_mat("OffCorWall", uv_scale=(3.0, 1.0), dado_height=0.42, lower_col=(0.04, 0.10, 0.07, 1.0), upper_col=(0.20, 0.19, 0.15, 1.0))
    floor_m = make_terrazzo_mat("OffCorFloor", uv_scale=(2.0, 3.0), wetness=0.22)
    add_plane("CorFloor", (0.0, -2.0, 0.0), (4.0, 3.0), floor_m)
    add_plane("CorCeil", (0.0, -2.0, 2.85), (4.0, 3.0), make_pbr_mat("CorCeilM", (0.03, 0.035, 0.03, 1.0)), rot=(math.pi, 0, 0))
    # Partition wall at y = -0.82 separating corridor from duty office
    add_box("PartL", (-1.52, -0.82, 1.425), (1.92, 0.16, 2.85), wall_cor)
    add_box("PartR", (1.52, -0.82, 1.425), (1.92, 0.16, 2.85), wall_cor)
    add_box("PartTop", (0.0, -0.82, 2.58), (1.20, 0.16, 0.54), wall_cor)

    # Real weathered `prop_door_wood.glb` hinged on RIGHT (`x=+0.52`) swinging -74° INWARD so RIGHT hand pushes cleanly
    # on the right side while opening 100% unobstructed view of Director He & smoky tungsten office on left/center!
    _, door_objs = import_export_glb(EXPORTS_DIR / "prop_door_wood.glb", "OfficeEntryDoor", loc=(0.0, -0.82, 0.0), rot_deg=(0, 0, 0), scale=(0.96, 0.96, 0.96))
    leaf = next((o for o in door_objs if "leaf" in o.name.lower()), None)
    hinge = bpy.data.objects.new("DoorHingePivot", None)
    bpy.context.scene.collection.objects.link(hinge)
    hinge.location = (0.52, -0.82, 0.0)
    if leaf:
        bpy.context.view_layer.update()
        wm = leaf.matrix_world.copy()
        leaf.parent = hinge
        leaf.matrix_world = wm

    # Silhouette of Director He waiting silently behind the desk inside!
    he_h, he_arm, _ = append_mpfb_rig(RIGS_DIR / "director_he_hi.blend", "DirectorHeWait", is_director_he=True)
    he_h.location = (0.0, 1.32, -0.34)
    pose_seated_legs(he_arm)
    attach_wrist_ik(he_arm, "L", Vector((0.23, 0.96, 0.795)), wrist_deg=(12, -10, -14), stretch=0.0)
    attach_wrist_ik(he_arm, "R", Vector((-0.23, 0.96, 0.795)), wrist_deg=(12, 10, 14), stretch=0.0)

    # Chen Mo's anatomical cuffed RIGHT hand strictly on RIGHT edge (`x = +0.28..+0.42`) pushing the right-hinged door!
    fp_h, fp_arm, _ = append_mpfb_rig(RIGS_DIR / "chenmo_fp_hand_hi.blend", "ChenMoPushDoor")
    fp_h.location = (0.28, -1.58, -0.10)
    fp_h.rotation_euler = (0.0, 0.0, math.radians(180.0))
    hide_arm_side(fp_arm, "L")
    bpy.context.view_layer.update()

    tgt_r = attach_wrist_ik(fp_arm, "R", Vector((0.24, -0.96, 1.30)), wrist_deg=(36.0, 14.0, -8.0), stretch=0.14)
    curl_fingers(fp_arm, "R", {1: (14, 10, 6), 2: (10, 12, 8), 3: (12, 14, 8), 4: (14, 16, 10), 5: (16, 18, 12)})

    # Warm smoky office spill lights (raised above sightline so no floating orb!) + crisp rim lighting sculpted 5-finger hand!
    add_light("OfficeWarmSpill", "SPOT", (-0.42, 0.84, 2.25), (1.0, 0.72, 0.34), 240.0, target=(0.0, -0.80, 1.05), spot_deg=86.0, spot_blend=0.72, radius=0.18)
    add_light("HeDeskKey", "SPOT", (-0.65, 0.55, 1.40), (1.0, 0.74, 0.40), 75.0, target=(0.0, 1.28, 1.22), spot_deg=48.0, spot_blend=0.75)
    add_light("CorDimHandLight", "SPOT", (0.20, -2.05, 2.15), (0.86, 0.84, 0.72), 115.0, target=(0.24, -0.80, 1.30), spot_deg=64.0, spot_blend=0.72)

    cam = make_camera("Cam12s", loc=(-0.06, -1.42, 1.50), look=(0.02, 0.95, 1.18), lens_mm=28.0, fstop=4.5, focus_dist=1.0)
    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        # Right-hinged door swings cleanly -12° -> -76° INWARD (`t = 0.35..2.65s`) opening left/center straight onto Director He!
        open_u = smootherstep(0.35, 2.65, t)
        ang_abs = math.radians(12.0 + 64.0 * open_u)
        hinge.rotation_euler = (0.0, 0.0, -ang_abs)
        hinge.keyframe_insert("rotation_euler", frame=f)

        walk_u = smootherstep(1.15, 3.95, t)
        cam_y = lerp(-1.42, -0.58, walk_u)
        bob = math.sin(walk_u * 2.0 * math.pi) * 0.016 * (1.0 - abs(2.0 * walk_u - 1.0))
        cam.location = (lerp(-0.06, 0.0, walk_u), cam_y, 1.50 + bob)
        d_look = Vector((0.0, 1.28, lerp(1.20, 1.16, walk_u))) - cam.location
        cam.rotation_euler = d_look.to_track_quat("-Z", "Y").to_euler("XYZ")
        cam.keyframe_insert("location", frame=f)
        cam.keyframe_insert("rotation_euler", frame=f)
        cam.data.dof.focus_distance = lerp(0.85, 2.00, smootherstep(1.1, 3.2, t))
        cam.data.dof.keyframe_insert("focus_distance", frame=f)

        # Open 5-finger right palm pushes cleanly on the RIGHT side of the swinging wood door, NEVER crossing center!
        withdraw = smootherstep(1.90, 2.90, t)
        fp_h.location = (lerp(0.28, 1.05, withdraw), cam_y - 0.16, lerp(-0.10, -0.90, withdraw) + bob)
        fp_h.keyframe_insert("location", frame=f)
        door_pt = Vector((0.52 - 0.44 * math.cos(ang_abs) - 0.08 * math.sin(ang_abs), -0.82 + 0.44 * math.sin(ang_abs) - 0.12 * math.cos(ang_abs), 1.30))
        tgt_r.location = door_pt.lerp(Vector((1.05, cam_y - 0.16, 0.55)), withdraw)
        tgt_r.keyframe_insert("location", frame=f)

    render_shot_output("shot_12", mode, preview_frame=44)


# =============================================================================
# SHOT 13 (56.0–61.5s, 132f) — Director He Across-Desk Confrontation + WAV Jaw Sync + Slide!
# =============================================================================
def build_shot_13(mode: str, samples: int = 16) -> None:
    nf = 132
    clear_scene()
    setup_cinema_scene(nf, samples=samples, exposure=0.14, world_strength=0.03, vol_density=0.014, vol_color=(0.92, 0.80, 0.58), vol_end=9.0)
    build_office_shell()
    _add_office_desk_props()

    # Wooden clipboard + `城南供电所 · 销户单` slides smoothly forward toward Chen Mo at `58.2–59.4s` (`t=2.2..3.4s`)!
    clip = build_wood_clipboard(loc=(0.0, 0.90, 0.754), rot_deg=(0, 0, -4.0), form_tex=SET_TEX_DIR / "cancellation_form_chenmo.png")

    holder, arm, _ = append_mpfb_rig(RIGS_DIR / "director_he_hi.blend", "DirectorHe", is_director_he=True)
    holder.location = (0.0, 1.32, -0.34)
    pose_seated_legs(arm)
    pb_rot(arm, "spine03", (4.0, 0.0, 0.0))
    pb_rot(arm, "spine01", (4.0, 0.0, 0.0))
    pb_rot(arm, "head", (3.0, 0.0, 0.0))
    pb_rot(arm, "clavicle.L", (0.0, 0.0, 8.0))
    pb_rot(arm, "clavicle.R", (0.0, 0.0, -8.0))
    bpy.context.view_layer.update()

    attach_wrist_ik(arm, "L", Vector((0.23, 0.96, 0.795)), wrist_deg=(12, -10, -14), stretch=0.0)
    tgt_r = attach_wrist_ik(arm, "R", Vector((-0.23, 0.96, 0.795)), wrist_deg=(12, 10, 14), stretch=0.0)
    relaxed = {1: (18, 12, 8), 2: (22, 18, 12), 3: (24, 20, 14), 4: (26, 22, 14), 5: (28, 22, 16)}
    curl_fingers(arm, "L", relaxed)
    curl_fingers(arm, "R", relaxed)

    # WAV-synced realistic speech animation (`shot13_director_he.wav`, `56.72–61.07s`)!
    speech_env = load_speech_envelope(VOICES_DIR / "shot13_director_he.wav", shot_start_sec=56.0, voice_start_sec=56.72, num_frames=nf)
    animate_breathing_and_speech(
        arm,
        nf,
        base_spine03_deg=(4.0, 0.0, 0.0),
        base_head_deg=(3.0, 0.0, 0.0),
        breath_amp=1.0,
        breath_hz=0.25,
        head_sway_deg=(0.8, 0.5, 1.0),
        speech_env=speech_env,
        jaw_closed_rad=-0.045,
        jaw_open_max_rad=0.115,
    )

    # Animate Director He's right hand sliding clipboard smoothly forward (`y = 0.90 -> 0.74`) at `t = 2.0..3.6s` (`58.0..59.6s`)!
    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        sl = smootherstep(2.05, 3.45, t)
        ret = smootherstep(3.65, 4.65, t)
        clip.location = (0.0, lerp(0.90, 0.74, sl), 0.754)
        clip.keyframe_insert("location", frame=f)
        # Right hand reaches lightly onto clipboard edge, pushes it forward, then rests calmly back
        reach = smootherstep(1.65, 2.05, t) * (1.0 - ret)
        rx = lerp(-0.23, -0.11, reach)
        ry = lerp(0.96, lerp(0.92, 0.79, sl), reach)
        tgt_r.location = Vector((rx, ry, 0.796))
        tgt_r.keyframe_insert("location", frame=f)

    add_light("HeDeskSpot", "SPOT", (-0.44, 0.84, 1.15), (1.0, 0.72, 0.34), 26.0, target=(0.0, 0.78, 0.76), spot_deg=76.0, spot_blend=0.70, radius=0.10)
    add_light("HeFaceKey", "SPOT", (-0.68, 0.55, 1.38), (1.0, 0.76, 0.44), 42.0, target=(0.0, 1.28, 1.24), spot_deg=44.0, spot_blend=0.75, radius=0.14)
    add_light("HeRimBack", "SPOT", (0.85, 2.25, 1.95), (0.38, 0.64, 0.92), 95.0, target=(0.0, 1.30, 1.26), spot_deg=48.0, spot_blend=0.7, shadow=False)
    add_light("BackWallGraze", "SPOT", (-0.25, 1.85, 2.35), (0.64, 0.76, 0.66), 46.0, target=(0.15, 2.68, 1.55), spot_deg=70.0, spot_blend=0.80, shadow=False)

    cam = make_camera("Cam13s", loc=(0.0, -0.26, 1.24), look=(0.0, 1.10, 0.94), lens_mm=30.0, fstop=3.5, focus_dist=1.42)
    animate_camera_path(
        cam,
        nf,
        loc_fn=lambda t, u: (math.sin(t * 0.7) * 0.008, lerp(-0.26, -0.14, u), 1.24 + math.sin(t * 1.1) * 0.005),
        look_fn=lambda t, u: (0.0, 1.10, lerp(0.95, 0.91, u)),
        focus_fn=lambda t, u, d: lerp(1.48, 1.32, u),
    )
    render_shot_output("shot_13", mode, preview_frame=74)


# =============================================================================
# SHOT 14 (61.5–66.5s, 120f) — 1st-Person Tilt-Down Macro on `抄表员：陈默`!
# =============================================================================
def build_shot_14(mode: str, samples: int = 16) -> None:
    nf = 120
    clear_scene()
    setup_cinema_scene(nf, samples=samples, exposure=0.14, world_strength=0.03, vol_density=0.013, vol_color=(0.92, 0.80, 0.58), vol_end=9.0)
    build_office_shell()
    _add_office_desk_props()
    build_wood_clipboard(loc=(0.0, 0.74, 0.754), rot_deg=(0, 0, -4.0), form_tex=SET_TEX_DIR / "cancellation_form_chenmo.png")

    holder, arm, _ = append_mpfb_rig(RIGS_DIR / "director_he_hi.blend", "DirectorHeWatch", is_director_he=True)
    holder.location = (0.0, 1.32, -0.34)
    pose_seated_legs(arm)
    pb_rot(arm, "spine03", (4.0, 0.0, 0.0))
    pb_rot(arm, "head", (5.0, 0.0, 0.0))
    pb_rot(arm, "clavicle.L", (0.0, 0.0, 8.0))
    pb_rot(arm, "clavicle.R", (0.0, 0.0, -8.0))
    bpy.context.view_layer.update()
    attach_wrist_ik(arm, "L", Vector((0.24, 0.96, 0.795)), wrist_deg=(12, -10, -14), stretch=0.0)
    attach_wrist_ik(arm, "R", Vector((-0.24, 0.96, 0.795)), wrist_deg=(12, 10, 14), stretch=0.0)
    animate_breathing_and_speech(arm, nf, base_spine03_deg=(4.0, 0.0, 0.0), base_head_deg=(5.0, 0.0, 0.0), breath_amp=0.7, breath_hz=0.22, head_sway_deg=(0.4, 0.2, 0.4))

    add_light("HeDeskSpot", "SPOT", (-0.44, 0.84, 1.15), (1.0, 0.72, 0.34), 24.0, target=(0.0, 0.74, 0.76), spot_deg=76.0, spot_blend=0.70, radius=0.10)
    add_light("HeFaceKey", "SPOT", (-0.68, 0.55, 1.38), (1.0, 0.76, 0.44), 38.0, target=(0.0, 1.28, 1.24), spot_deg=44.0, spot_blend=0.75, radius=0.14)
    add_light("HeRimBack", "SPOT", (0.85, 2.25, 1.95), (0.38, 0.64, 0.92), 90.0, target=(0.0, 1.30, 1.26), spot_deg=48.0, spot_blend=0.7, shadow=False)

    # Tilt down & slow push-in onto `城南供电所 · 销户单 / 抄表员：陈默` while Director He watches coldly above in shallow DoF!
    cam = make_camera("Cam14s", loc=(0.0, 0.14, 1.22), look=(0.0, 0.80, 0.82), lens_mm=38.0, fstop=2.2, focus_dist=0.74)
    animate_camera_path(
        cam,
        nf,
        loc_fn=lambda t, u: (lerp(0.0, 0.01, u), lerp(0.10, 0.26, smootherstep(0.0, 4.8, t)), lerp(1.24, 1.12, u)),
        look_fn=lambda t, u: (0.0, lerp(0.84, 0.76, u), lerp(0.86, 0.78, smootherstep(0.0, 4.4, t))),
        focus_fn=lambda t, u, d: d,
    )
    render_shot_output("shot_14", mode, preview_frame=72)


# =============================================================================
# SHOT 15 (66.5–71.5s, 120f) — 1st-Person BOTH Hands Ergonomically Lifting Weathered Box!
# =============================================================================
def build_shot_15(mode: str, samples: int = 16) -> None:
    nf = 120
    clear_scene()
    setup_cinema_scene(nf, samples=samples, exposure=0.16, world_strength=0.03, vol_density=0.014, vol_color=(0.94, 0.80, 0.56), vol_end=9.0)
    build_office_shell()
    _add_office_desk_props()

    # Director He behind desk delivering `shot15_director_he.wav` (`67.30–70.63s`)!
    he_h, he_arm, _ = append_mpfb_rig(RIGS_DIR / "director_he_hi.blend", "DirectorHeOrder", is_director_he=True)
    he_h.location = (0.0, 1.36, -0.34)
    pose_seated_legs(he_arm)
    attach_wrist_ik(he_arm, "L", Vector((0.26, 1.00, 0.795)), wrist_deg=(12, -10, -14), stretch=0.0)
    attach_wrist_ik(he_arm, "R", Vector((-0.26, 1.00, 0.795)), wrist_deg=(12, 10, 14), stretch=0.0)
    speech_env = load_speech_envelope(VOICES_DIR / "shot15_director_he.wav", shot_start_sec=66.5, voice_start_sec=67.30, num_frames=nf)
    animate_breathing_and_speech(he_arm, nf, base_spine03_deg=(4.0, 0.0, 0.0), base_head_deg=(6.0, 0.0, 0.0), breath_amp=0.8, speech_env=speech_env)

    # Weathered corrugated archive box (`幸福里四号楼 · 00-07`) sitting on front-center of desk (`z = 0.752`), lifted smoothly upward!
    box_scale = 0.88
    box_w = 0.34 * box_scale  # 0.299m wide -> outer walls at x = ±0.150m!
    box = build_archive_box_prop(loc=(0.0, 0.74, 0.754), rot_deg=(0.0, 0.0, 0.0), scale=box_scale, weathered=True)

    # Chen Mo's anatomical cuffed BOTH hands (`rot_z = 180°`, palms naturally facing INWARD toward box side walls!)
    fp_h, fp_arm, _ = append_mpfb_rig(RIGS_DIR / "chenmo_fp_hand_hi.blend", "ChenMoLiftBox")
    fp_h.location = (0.0, 0.14, -0.22)
    fp_h.rotation_euler = (0.0, 0.0, math.radians(180.0))
    bpy.context.view_layer.update()

    # Exact Rev 2 ergonomic side-wall palms-inward grip on BOTH left & right walls of the weathered kraft box!
    tgt_l = attach_wrist_ik(fp_arm, "L", Vector((-0.185, 0.58, 0.855)), wrist_deg=(10.0, -28.0, 6.0), stretch=0.14)
    tgt_r = attach_wrist_ik(fp_arm, "R", Vector((0.185, 0.58, 0.855)), wrist_deg=(10.0, 28.0, -6.0), stretch=0.14)
    grip_side = {
        1: (22.0, 24.0, 14.0),  # Thumb hooked cleanly over upper side lip
        2: (22.0, 28.0, 16.0),  # Index flat on outer side wall
        3: (24.0, 30.0, 18.0),  # Middle flat on outer side wall
        4: (24.0, 28.0, 16.0),  # Ring flat on outer side wall (ZERO poke-through!)
        5: (20.0, 22.0, 12.0),  # Pinky flat on lower outer side wall
    }
    curl_fingers(fp_arm, "L", grip_side, thumb_extra=(-4.0, 18.0, -12.0))
    curl_fingers(fp_arm, "R", grip_side, thumb_extra=(-4.0, -18.0, 12.0))

    add_light("HeDeskSpot", "SPOT", (-0.44, 0.84, 1.25), (1.0, 0.74, 0.36), 44.0, target=(0.0, 0.72, 0.88), spot_deg=76.0, spot_blend=0.70, radius=0.12)
    add_light("BoxHandsFill", "POINT", (0.0, 0.25, 1.38), (1.0, 0.82, 0.56), 16.0, radius=0.22, shadow=False)
    add_light("HeRimBack", "SPOT", (0.85, 2.25, 1.95), (0.38, 0.64, 0.92), 85.0, target=(0.0, 1.32, 1.24), spot_deg=48.0, spot_blend=0.7, shadow=False)

    cam = make_camera("Cam15s", loc=(0.0, 0.12, 1.34), look=(0.0, 0.76, 0.84), lens_mm=28.0, fstop=4.5, focus_dist=0.78)
    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        # 0.0..0.7s: hands glide smoothly inward onto box walls -> 0.7..4.0s: heavy weight lift & pull toward chest!
        grab = smootherstep(0.05, 0.75, t)
        lift = smootherstep(0.85, 3.80, t)
        sway_x = math.sin(t * 2.2) * 0.012 * lift
        box_z = lerp(0.754, 1.035, lift)
        box_y = lerp(0.74, 0.56, lift)
        tilt_x = math.radians(-16.0 * lift)
        box.location = (sway_x, box_y, box_z)
        box.rotation_euler = (tilt_x, 0.0, math.radians(math.sin(t * 1.8) * 1.5 * lift))
        box.keyframe_insert("location", frame=f)
        box.keyframe_insert("rotation_euler", frame=f)

        # Wrists grip outside walls (`±(box_w/2 + 0.036)` = `±0.186m` — zero poke-through!) and rise cleanly with box!
        hx = lerp(0.265, box_w * 0.5 + 0.042, grab)
        hy = box_y - 0.145
        hz = box_z + 0.105
        tgt_l.location = Vector((-hx + sway_x, hy, hz))
        tgt_r.location = Vector((hx + sway_x, hy, hz))
        tgt_l.keyframe_insert("location", frame=f)
        tgt_r.keyframe_insert("location", frame=f)

        # Camera rises subtly with lifting body weight!
        cam.location = (sway_x * 0.4, lerp(0.10, 0.02, lift), lerp(1.34, 1.44, lift))
        d_lk = Vector((sway_x * 0.5, box_y + 0.06, lerp(0.84, 1.10, lift))) - cam.location
        cam.rotation_euler = d_lk.to_track_quat("-Z", "Y").to_euler("XYZ")
        cam.keyframe_insert("location", frame=f)
        cam.keyframe_insert("rotation_euler", frame=f)
        fp_h.location = (sway_x * 0.4, cam.location.y + 0.02, lerp(-0.22, -0.06, lift))
        fp_h.keyframe_insert("location", frame=f)

    render_shot_output("shot_15", mode, preview_frame=68)


# =============================================================================
# SHOT 16 (71.5–76.0s, 108f) — Rusted Iron Gate Slam (`72.3s`) + Brass Padlock Snap (`73.45s`)!
# =============================================================================
def build_shot_16(mode: str, samples: int = 16) -> None:
    nf = 108
    clear_scene()
    setup_cinema_scene(nf, samples=samples, exposure=0.22, world_strength=0.05, vol_density=0.022, vol_color=(0.38, 0.54, 0.70), vol_end=16.0)

    wall_mat = make_wall_plaster_dado_mat("GateArchWall", uv_scale=(3.0, 1.0), dado_height=0.38, lower_col=(0.05, 0.08, 0.07, 1.0), upper_col=(0.16, 0.17, 0.16, 1.0))
    floor_mat = make_terrazzo_mat("GateFloor", uv_scale=(2.0, 4.0), wetness=0.78)
    iron_mat = make_pbr_mat("GateRustGreen", (0.04, 0.10, 0.075, 1.0), roughness=0.58, metallic=0.78)
    brass_mat = make_pbr_mat("TarnishedBrass", (0.58, 0.43, 0.16, 1.0), roughness=0.34, metallic=0.88)
    steel_mat = make_pbr_mat("ShackleSteel", (0.34, 0.36, 0.38, 1.0), roughness=0.32, metallic=0.92)

    add_plane("Floor", (0.0, 3.0, 0.0), (5.0, 12.0), floor_mat)
    add_box("ArchL", (-1.15, 2.0, 1.4), (0.90, 0.60, 2.8), wall_mat)
    add_box("ArchR", (1.15, 2.0, 1.4), (0.90, 0.60, 2.8), wall_mat)
    add_box("ArchTop", (0.0, 2.0, 2.52), (1.80, 0.60, 0.56), wall_mat)

    # Heavy rusted dark-green iron security bar gate hinged on left (`x = -0.70, y = 1.95`) slamming shut at EXACT `72.30s` (`t=0.80s`)!
    gate_pivot = bpy.data.objects.new("IronGatePivot", None)
    bpy.context.scene.collection.objects.link(gate_pivot)
    gate_pivot.location = (-0.70, 1.95, 0.0)
    add_box("GateFrameTop", (0.70, 0.0, 2.18), (1.40, 0.055, 0.065), iron_mat, parent=gate_pivot)
    add_box("GateFrameMid", (0.70, 0.0, 1.12), (1.40, 0.055, 0.065), iron_mat, parent=gate_pivot)
    add_box("GateFrameBot", (0.70, 0.0, 0.10), (1.40, 0.055, 0.065), iron_mat, parent=gate_pivot)
    add_box("GateFrameL", (0.03, 0.0, 1.14), (0.06, 0.055, 2.12), iron_mat, parent=gate_pivot)
    add_box("GateFrameR", (1.37, 0.0, 1.14), (0.06, 0.055, 2.12), iron_mat, parent=gate_pivot)
    for k in range(1, 10):
        add_box(f"Bar_{k}", (k * 0.14, 0.0, 1.14), (0.022, 0.022, 2.06), iron_mat, parent=gate_pivot)
    # Lock hasp plate on right edge of gate & doorframe
    add_box("HaspGate", (1.36, -0.04, 1.12), (0.08, 0.014, 0.042), iron_mat, parent=gate_pivot)
    add_box("HaspWall", (0.68, 1.91, 1.12), (0.08, 0.014, 0.042), iron_mat)

    # Heavy tarnished brass padlock (`PadlockRoot`) snapping locked across the hasp at EXACT `73.45s` (`t=1.95s`)!
    lock_root = bpy.data.objects.new("BrassPadlockRoot", None)
    bpy.context.scene.collection.objects.link(lock_root)
    lock_root.location = (0.66, 1.88, 1.07)
    add_box("LockBody", (0.0, 0.0, -0.042), (0.068, 0.028, 0.082), brass_mat, parent=lock_root, bevel=0.005)
    add_cylinder("LockKeyhole", (0.0, -0.015, -0.046), 0.011, 0.005, make_pbr_mat("KeyDark", (0.02, 0.02, 0.02, 1.0)), parent=lock_root, rot=(math.pi * 0.5, 0, 0))
    # U-shaped shackle closing sharply down onto brass body at `t = 1.95s`!
    shackle = bpy.data.objects.new("LockShackle", None)
    bpy.context.scene.collection.objects.link(shackle)
    shackle.parent = lock_root
    add_cylinder("ShackL", (-0.020, 0.0, 0.022), 0.006, 0.048, steel_mat, parent=shackle)
    add_cylinder("ShackR", (0.020, 0.0, 0.022), 0.006, 0.048, steel_mat, parent=shackle)
    add_cylinder("ShackTop", (0.0, 0.0, 0.044), 0.006, 0.044, steel_mat, parent=shackle, rot=(0, math.pi * 0.5, 0))

    # Pouring cold night rain visible outside the iron bars
    rain_mat = make_emissive_particle_mat("GateRain", (0.65, 0.80, 0.96), strength=2.2, alpha=0.40)
    rng = np.random.default_rng(1616)
    rain_bank = bpy.data.objects.new("GateRainBank", None)
    bpy.context.scene.collection.objects.link(rain_bank)
    for i in range(75):
        add_plane(f"GR_{i:02d}", (float(rng.uniform(-1.8, 1.8)), float(rng.uniform(2.3, 5.5)), float(rng.uniform(0.0, 3.4))), (0.006, 0.34), rain_mat, parent=rain_bank, rot=(math.pi * 0.5, math.radians(12.0), 0))

    add_light("RainMoonBack", "SPOT", (-0.4, 5.2, 3.2), (0.32, 0.58, 0.94), 950.0, target=(0.2, 1.8, 1.1), spot_deg=64.0, spot_blend=0.72, radius=0.35)
    add_light("LockBrassRim", "SPOT", (0.25, 1.10, 1.65), (1.0, 0.78, 0.44), 52.0, target=(0.66, 1.88, 1.06), spot_deg=44.0, spot_blend=0.75, radius=0.12)

    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        # Heavy iron gate slams from 78° open -> 0° closed with violent metallic rebound at EXACT `t=0.80s` (`72.30s`)!
        if t < 0.80:
            ang = 78.0 * (1.0 - (t / 0.80) ** 2.4)
        else:
            dt = t - 0.80
            ang = 4.5 * math.exp(-dt * 9.0) * abs(math.sin(dt * 24.0))
        gate_pivot.rotation_euler = (0.0, 0.0, math.radians(ang))
        gate_pivot.keyframe_insert("rotation_euler", frame=f)

        # Padlock swings in & snaps shackle shut at EXACT `t=1.95s` (`73.45s`)!
        lock_in = smootherstep(1.10, 1.75, t)
        snap = smootherstep(1.88, 1.98, t)
        lock_root.location = (lerp(0.95, 0.66, lock_in), lerp(1.75, 1.88, lock_in), lerp(1.02, 1.07, lock_in))
        lock_root.rotation_euler = (0.0, math.radians(lerp(-35.0, 0.0, lock_in) + (3.5 * math.exp(-max(0, t - 1.96) * 8.0) * math.sin(max(0, t - 1.96) * 26.0))), 0.0)
        lock_root.keyframe_insert("location", frame=f)
        lock_root.keyframe_insert("rotation_euler", frame=f)
        shackle.location = (0.0, 0.0, lerp(0.032, 0.0, snap))
        shackle.keyframe_insert("location", frame=f)

        drop = (t * 4.5) % 2.4
        rain_bank.location = (-drop * 0.2, 0.0, -drop)
        rain_bank.keyframe_insert("location", frame=f)

    # Impact jolt on gate slam (`0.80s`), then smooth push-in onto the snapping tarnished brass padlock (`1.95s`)!
    cam = make_camera("Cam16s", loc=(0.15, 0.45, 1.34), look=(0.32, 1.95, 1.18), lens_mm=30.0, fstop=2.8, focus_dist=1.45)
    animate_camera_path(
        cam,
        nf,
        loc_fn=lambda t, u: (
            lerp(0.10, 0.44, smootherstep(0.85, 2.4, t)) + (math.sin(t * 58.0) * 0.035 * math.exp(-abs(t - 0.82) * 14.0)),
            lerp(0.45, 1.16, smootherstep(0.85, 3.2, t)),
            lerp(1.34, 1.12, smootherstep(0.85, 2.6, t)) + (math.cos(t * 52.0) * 0.028 * math.exp(-abs(t - 0.82) * 14.0)),
        ),
        look_fn=lambda t, u: (lerp(0.24, 0.65, smootherstep(0.85, 2.2, t)), 1.88, lerp(1.22, 1.05, smootherstep(0.85, 2.2, t))),
        roll_fn=lambda t, u: math.sin(t * 44.0) * 2.5 * math.exp(-abs(t - 0.82) * 12.0),
        focus_fn=lambda t, u, d: d,
    )
    render_shot_output("shot_16", mode, preview_frame=60)


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--mode", choices=["preview", "render"], default="preview")
    p.add_argument("--shots", default="12-16")
    p.add_argument("--samples", type=int, default=16)
    args = p.parse_args(argv)

    wanted = set()
    for part in args.shots.split(","):
        if "-" in part:
            a, b = part.split("-", 1)
            wanted.update(range(int(a), int(b) + 1))
        else:
            wanted.add(int(part))

    jobs = {12: build_shot_12, 13: build_shot_13, 14: build_shot_14, 15: build_shot_15, 16: build_shot_16}
    for s in sorted(wanted):
        if s in jobs:
            jobs[s](args.mode, samples=args.samples)


if __name__ == "__main__":
    main()

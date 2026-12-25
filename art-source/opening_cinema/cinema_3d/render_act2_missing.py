"""
Act 2 (`失联` · 28.0–52.0s, Frames 673–1248, Shots 07–11) — True-3D Buckshot-Roulette Cinema.

Shots:
  - shot_07 (`28.0–33.5s`, 132f): Duty office push-in on weary Lao Zhou (Rev 2 hair/bent elbows/steel lockers/wallchart),
      WAV-synced jaw speech (`shot07_lao_zhou.wav` @ `29.40–32.54s`), LEFT hand tapping red pen on `6月30日 303 √` (`30.8s`),
      curling cigarette smoke wisps.
  - shot_08 (`33.5–38.0s`, 108f): OTS tracking of Lao Zhou stepping past peeling `封条` through `prop_door_iron.glb` into
      Building 4's damp midnight stairwell (door opens `34.0s`, flashlight clicks ON at `35.1s`, stride steps `35.8/36.8s`).
  - shot_09 (`38.0–42.5s`, 108f): Handheld flashlight beam sweeping across damp green-dado corridor, illuminating dripping
      blood-red `福` & gently fluttering white funeral couplets (`白事挽联`) flanking rusted `prop_door_iron.glb`.
  - shot_10 (`42.5–47.5s`, 120f): Approved Rev 2 Corridor Dread + Sculpted Red Embroidered Shoes (`红绣花鞋`): slow low diagonal
      dread dolly as Lao Zhou stands frozen in cold sweat (trembling beam, breathing, clipboard tucked snugly at left hip).
  - shot_11 (`47.5–52.0s`, 108f): Cold blue-grey rainy dawn on wet concrete steps of `城南供电所`, slow crane-down onto
      Lao Zhou's abandoned weathered wooden clipboard with jagged torn paper stubs fluttering softly in dawn rain.
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

CINEMA_DIR = Path(r"d:\scare_game\art-source\opening_cinema\cinema_3d")
if str(CINEMA_DIR) not in sys.path:
    sys.path.insert(0, str(CINEMA_DIR))

from cinema_common import (
    DECALS_DIR,
    DESK_TEX_DIR,
    EXPORTS_DIR,
    FPS,
    RIGS_DIR,
    SET_TEX_DIR,
    VOICES_DIR,
    add_box,
    add_cylinder,
    add_decal,
    add_light,
    add_plane,
    animate_breathing_and_speech,
    animate_camera_path,
    append_mpfb_rig,
    attach_wrist_ik,
    build_banker_lamp,
    build_iron_flashlight,
    build_office_shell,
    build_red_shoes,
    build_wood_clipboard,
    clear_scene,
    curl_fingers,
    import_export_glb,
    lerp,
    load_image,
    load_speech_envelope,
    make_camera,
    make_emissive_particle_mat,
    make_pbr_mat,
    make_soft_smoke_mat,
    make_terrazzo_mat,
    make_wall_plaster_dado_mat,
    pb_rot,
    pose_seated_legs,
    render_shot_output,
    set_linear_fcurves,
    setup_cinema_scene,
    smootherstep,
)


# =============================================================================
# SHOT 07 (28.0–33.5s, 132f) — Duty Office: Lao Zhou + WAV Jaw Lip-Sync + Red Pen
# =============================================================================
def build_shot_07(mode: str, samples: int = 16) -> None:
    nf = 132
    clear_scene()
    setup_cinema_scene(nf, samples=samples, exposure=0.14, world_strength=0.03, vol_density=0.014, vol_color=(0.76, 0.88, 0.76), vol_end=9.5)
    build_office_shell()
    build_banker_lamp(loc=(-0.60, 0.86, 0.752), yaw_deg=-26.0, lit=True)

    ledger_img = load_image(SET_TEX_DIR / "lao_zhou_ledger_page.png", "sRGB")
    ledger_mat = make_pbr_mat("LedgerPage", color_img=ledger_img, roughness=0.92, specular_ior=0.06)
    add_box("LedgerBase", (0.04, 0.84, 0.760), (0.46, 0.34, 0.016), make_pbr_mat("LedgerCover", (0.12, 0.16, 0.22, 1.0)), rot=(0, 0, math.radians(-5.0)))
    add_plane("LedgerOpenPrint", (0.04, 0.84, 0.770), (0.44, 0.32), ledger_mat, rot=(0, 0, math.radians(-5.0)))

    cig_img = load_image(SET_TEX_DIR / "red_pagoda_pack.png", "sRGB")
    add_box("RedPagodaPack", (-0.45, 0.68, 0.768), (0.062, 0.092, 0.024), make_pbr_mat("CigPack", color_img=cig_img, roughness=0.75), rot=(0, 0, math.radians(22.0)))
    add_cylinder("Ashtray", (-0.34, 0.75, 0.768), 0.052, 0.026, make_pbr_mat("AshtrayCeramic", (0.58, 0.56, 0.52, 1.0), 0.35), verts=20)
    add_cylinder("Cigarette", (-0.31, 0.75, 0.786), 0.004, 0.072, make_pbr_mat("CigPaper", (0.86, 0.84, 0.80, 1.0)), rot=(math.radians(82), 0, math.radians(-35)), verts=10)
    add_cylinder("CigEmber", (-0.286, 0.733, 0.792), 0.0042, 0.008, make_pbr_mat("CigCoal", (1.0, 0.25, 0.05, 1.0), emissive_color=(1.0, 0.22, 0.04, 1.0), emissive_strength=14.0), rot=(math.radians(82), 0, math.radians(-35)), verts=10)

    # Rising curling cigarette smoke wisps
    cig_smoke = make_soft_smoke_mat("CigSmoke", (0.76, 0.82, 0.80), opacity=0.22)
    wisps = []
    for i in range(4):
        w = add_plane(f"CigWisp_{i}", (-0.28 + i * 0.02, 0.73, 0.88 + i * 0.14), (0.14 + i * 0.05, 0.24), cig_smoke, rot=(math.pi * 0.5, 0, 0))
        wisps.append(w)
    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        for i, w in enumerate(wisps):
            cyc = (t * 0.32 + i * 0.25) % 1.0
            w.location = (-0.285 + math.sin(t * 1.4 + i) * 0.035 + cyc * 0.04, 0.73, 0.82 + cyc * 0.62)
            w.keyframe_insert("location", frame=f)

    # Lao Zhou Rev 2 rig (natural flat salt-and-pepper hair, relaxed bent elbows!)
    holder, arm, _ = append_mpfb_rig(RIGS_DIR / "lao_zhou_hi.blend", "LaoZhou", is_lao_zhou=True)
    holder.location = (0.04, 1.30, -0.34)
    holder.rotation_euler = (0.0, 0.0, math.radians(-6.0))
    pose_seated_legs(arm)
    pb_rot(arm, "spine03", (7.0, 0.0, 0.0))
    pb_rot(arm, "spine01", (6.0, 0.0, -3.0))
    pb_rot(arm, "neck01", (5.0, 0.0, -3.0))
    pb_rot(arm, "head", (9.0, 2.0, -4.0))
    pb_rot(arm, "clavicle.L", (0.0, 0.0, 8.0))
    pb_rot(arm, "clavicle.R", (0.0, 0.0, -8.0))
    bpy.context.view_layer.update()

    tgt_l = attach_wrist_ik(arm, "L", Vector((0.26, 0.94, 0.805)), wrist_deg=(14, -18, -22), stretch=0.0)
    attach_wrist_ik(arm, "R", Vector((-0.18, 0.95, 0.806)), wrist_deg=(8, 10, 14), stretch=0.0)
    curl_fingers(arm, "L", {1: (36, 30, 22), 2: (40, 48, 32), 3: (48, 56, 38), 4: (62, 68, 44), 5: (68, 72, 48)}, thumb_extra=(0, 22, -16))
    curl_fingers(arm, "R", {1: (12, 10, 6), 2: (14, 12, 8), 3: (16, 14, 10), 4: (18, 16, 10), 5: (20, 18, 12)})

    # WAV-synced speech jaw animation (`29.40–32.54s`) + weary breathing!
    speech_env = load_speech_envelope(VOICES_DIR / "shot07_lao_zhou.wav", shot_start_sec=28.0, voice_start_sec=29.40, num_frames=nf)
    animate_breathing_and_speech(
        arm,
        nf,
        base_spine03_deg=(7.0, 0.0, 0.0),
        base_head_deg=(9.0, 2.0, -4.0),
        breath_amp=1.3,
        breath_hz=0.26,
        head_sway_deg=(1.2, 0.8, 1.4),
        speech_env=speech_env,
        jaw_closed_rad=-0.045,
        jaw_open_max_rad=0.115,
    )

    # Red ballpoint pen animated gently scratching/marking near `6月30日 303 √` at `30.8s` (`t=2.8s`)!
    bpy.context.view_layer.update()
    p_pen_base = arm.matrix_world @ arm.pose.bones["finger2-2.L"].head
    red_pen_mat = make_pbr_mat("RedPenPlastic", (0.82, 0.04, 0.03, 1.0), roughness=0.28)
    pen = add_cylinder("RedPen", (p_pen_base.x - 0.004, p_pen_base.y - 0.018, p_pen_base.z + 0.012), 0.0050, 0.155, red_pen_mat, rot=(math.radians(46), math.radians(32), math.radians(-24)), verts=12)
    base_l = Vector((0.26, 0.94, 0.805))
    base_pen_loc = pen.location.copy()
    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        # Subtle hesitant tap/scratch stroke at t=2.5..3.4s (`30.5..31.4s`)
        scratch = math.sin(max(0.0, min(1.0, (t - 2.4) / 1.1)) * math.pi)
        dx = -0.022 * scratch + math.sin(t * 9.0) * 0.003 * scratch
        dy = -0.014 * scratch
        dz = -0.006 * scratch
        tgt_l.location = base_l + Vector((dx, dy, dz))
        tgt_l.keyframe_insert("location", frame=f)
        pen.location = base_pen_loc + Vector((dx, dy, dz))
        pen.keyframe_insert("location", frame=f)

    # Subtle fluorescent overhead micro-flicker + Rev 2 balanced lighting
    add_light("DeskWarmSpot", "SPOT", (-0.46, 0.88, 1.14), (1.0, 0.72, 0.34), 25.0, target=(0.04, 0.90, 0.78), spot_deg=76.0, spot_blend=0.70, radius=0.10)
    add_light("FaceSideKey", "SPOT", (-0.65, 0.55, 1.32), (1.0, 0.76, 0.42), 48.0, target=(0.04, 1.26, 1.18), spot_deg=44.0, spot_blend=0.75, radius=0.14)
    fl_light = add_light("OverheadSickGreen", "AREA", (0.0, 1.18, 2.55), (0.48, 0.92, 0.68), 32.0, target=(0.04, 1.24, 1.16), size_xy=(1.2, 0.25))
    add_light("BackWallGraze", "SPOT", (-0.20, 1.85, 2.40), (0.58, 0.78, 0.66), 44.0, target=(0.15, 2.68, 1.55), spot_deg=68.0, spot_blend=0.80, shadow=False)
    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        flick = 32.0 * (0.86 if (f in (42, 43, 98)) else (1.0 + 0.04 * math.sin(t * 23.0)))
        fl_light.data.energy = flick
        fl_light.data.keyframe_insert("energy", frame=f)

    cam = make_camera("Cam07s", loc=(-0.22, -0.40, 1.24), look=(0.02, 1.10, 0.98), lens_mm=34.0, fstop=3.2, focus_dist=1.55)
    animate_camera_path(
        cam,
        nf,
        loc_fn=lambda t, u: (lerp(-0.24, -0.14, u), lerp(-0.42, -0.18, u), lerp(1.24, 1.20, u) + math.sin(t * 0.9) * 0.005),
        look_fn=lambda t, u: (lerp(0.02, 0.04, u), lerp(1.08, 1.18, u), lerp(0.97, 1.04, u)),
        focus_fn=lambda t, u, d: d * 0.96,
    )
    render_shot_output("shot_07", mode, preview_frame=68)


# =============================================================================
# SHOT 08 (33.5–38.0s, 108f) — Building 4 Midnight Entrance: Lao Zhou Enters!
# =============================================================================
def build_shot_08(mode: str, samples: int = 16) -> None:
    nf = 108
    clear_scene()
    setup_cinema_scene(nf, samples=samples, exposure=0.20, world_strength=0.03, vol_density=0.026, vol_color=(0.45, 0.60, 0.56), vol_end=13.0)

    wall_ext = make_wall_plaster_dado_mat("EntWallExt", uv_scale=(3.0, 1.2), dado_height=0.35, lower_col=(0.05, 0.08, 0.07, 1.0), upper_col=(0.14, 0.15, 0.14, 1.0))
    wall_in = make_wall_plaster_dado_mat("EntWallIn", uv_scale=(4.0, 1.0), dado_height=0.42, lower_col=(0.04, 0.12, 0.08, 1.0), upper_col=(0.24, 0.22, 0.18, 1.0))
    floor_mat = make_terrazzo_mat("EntFloor", uv_scale=(2.0, 6.0), wetness=0.58)
    ceil_mat = make_pbr_mat("EntCeil", (0.03, 0.035, 0.03, 1.0), 0.95)

    # Outer rainy stoop + yawning dark emerald Building 4 hallway inside
    add_plane("Floor", (0.0, 3.5, 0.0), (4.0, 12.0), floor_mat)
    add_plane("CeilIn", (0.0, 5.8, 2.75), (2.8, 7.6), ceil_mat, rot=(math.pi, 0, 0))
    add_plane("WallInL", (-1.35, 5.8, 1.375), (7.6, 2.75), wall_in, rot=(math.pi * 0.5, 0, -math.pi * 0.5))
    add_plane("WallInR", (1.35, 5.8, 1.375), (7.6, 2.75), wall_in, rot=(math.pi * 0.5, 0, math.pi * 0.5))
    add_plane("WallEnd", (0.0, 9.5, 1.375), (2.8, 2.75), wall_in, rot=(math.pi * 0.5, 0, 0))
    # Front facade dividing exterior (y < 2.0) and dark building hallway (y > 2.0)
    add_box("FrontWallL", (-1.28, 2.0, 1.45), (1.36, 0.24, 2.90), wall_ext)
    add_box("FrontWallR", (1.28, 2.0, 1.45), (1.36, 0.24, 2.90), wall_ext)
    add_box("FrontLintel", (0.0, 2.0, 2.60), (1.30, 0.24, 0.62), wall_ext)
    sign_img = load_image(SET_TEX_DIR / "building_sign_4.png", "sRGB")
    add_plane("BldgSign4", (-0.82, 1.86, 1.82), (0.34, 0.44), make_pbr_mat("Sign4M", color_img=sign_img, roughness=0.55), rot=(math.pi * 0.5, 0, 0))

    # Real weathered `prop_door_iron.glb` pivoted cleanly on its LEFT hinge (`x=-0.56`) swinging +78° INWARD!
    _, door_objs = import_export_glb(EXPORTS_DIR / "prop_door_iron.glb", "EntIronDoor", loc=(0.0, 2.0, 0.0), rot_deg=(0, 0, 0), scale=(1.0, 1.0, 0.96))
    leaf = next((o for o in door_objs if "leaf" in o.name.lower()), None)
    ent_hinge = bpy.data.objects.new("EntDoorHinge", None)
    bpy.context.scene.collection.objects.link(ent_hinge)
    ent_hinge.location = (-0.56, 2.0, 0.0)
    if leaf:
        bpy.context.view_layer.update()
        wm = leaf.matrix_world.copy()
        leaf.parent = ent_hinge
        leaf.matrix_world = wm
    seal_img = load_image(SET_TEX_DIR / "door_seal_strip.png", "sRGB")
    seal_m = make_pbr_mat("EntSeal", color_img=seal_img, roughness=0.90)
    seal_l = add_plane("SealHalfL", (-0.42, 1.87, 1.36), (0.28, 0.09), seal_m, rot=(math.pi * 0.5, math.radians(-22), 0))
    seal_r = add_plane("SealHalfR", (0.42, 1.87, 1.34), (0.26, 0.09), seal_m, rot=(math.pi * 0.5, math.radians(28), 0))

    # Lao Zhou rear-side OTS walking cleanly through the OPEN doorway (`rot_z = 180°` facing `+Y` into dark stairwell!)
    holder, arm, _ = append_mpfb_rig(RIGS_DIR / "lao_zhou_hi.blend", "LaoZhouEnter", is_lao_zhou=True)
    holder.rotation_euler = (0.0, 0.0, math.radians(174.0))
    bpy.context.view_layer.update()

    # Right hand holds slim iron flashlight, left hand carries wooden clipboard at hip
    torch = build_iron_flashlight(loc=(0.24, 1.65, 1.02), rot_deg=(0, 0, 0), lit=True)
    clip = build_wood_clipboard(loc=(-0.28, 1.50, 0.94), rot_deg=(82, 0, 80))
    tgt_r = attach_wrist_ik(arm, "R", Vector((0.22, 1.56, 1.00)), wrist_deg=(6, 0, 0), stretch=0.06)
    tgt_l = attach_wrist_ik(arm, "L", Vector((-0.26, 1.48, 0.96)), wrist_deg=(12, -16, 12), stretch=0.06)
    curl_fingers(arm, "R", {1: (32, 28, 18), 2: (66, 74, 48), 3: (70, 76, 52), 4: (72, 78, 52), 5: (74, 80, 54)})
    curl_fingers(arm, "L", {1: (22, 18, 12), 2: (46, 54, 36), 3: (48, 56, 38), 4: (50, 56, 38), 5: (52, 58, 40)})

    # Volumetric flashlight spotlight clicks ON at EXACT `35.1s` (`t = 1.6s`)!
    torch_spot = add_light("LaoZhouEntBeam", "SPOT", (0.24, 1.78, 1.02), (1.0, 0.86, 0.62), 0.0, target=(0.05, 8.5, 1.25), spot_deg=44.0, spot_blend=0.62, radius=0.04)
    add_light("ColdStreetRim", "SPOT", (-1.2, -1.6, 3.0), (0.36, 0.60, 0.94), 680.0, target=(-0.05, 2.0, 1.25), spot_deg=72.0, spot_blend=0.72, radius=0.25)
    add_light("SodiumCourtyard", "SPOT", (2.2, -1.0, 2.9), (1.0, 0.68, 0.30), 260.0, target=(-0.10, 2.1, 1.35), spot_deg=66.0, spot_blend=0.78, radius=0.25)
    add_light("HallwayEerieGreen", "POINT", (0.0, 5.2, 2.35), (0.20, 0.52, 0.36), 46.0, radius=0.35, shadow=False)

    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        # Door swings cleanly +78° INWARD (`t = 0.2..1.5s`) clearing the doorway before Lao Zhou enters!
        open_t = smootherstep(0.15, 1.55, t)
        ent_hinge.rotation_euler = (0.0, 0.0, math.radians(78.0 * open_t))
        ent_hinge.keyframe_insert("rotation_euler", frame=f)
        # Torn seal halves hang/flutter on frame sides
        seal_r.rotation_euler = (math.pi * 0.5, math.radians(28 + 38 * open_t), 0.0)
        seal_r.keyframe_insert("rotation_euler", frame=f)

        # Lao Zhou walks slowly from y=1.15 -> y=3.55 through the open gate!
        wy = lerp(1.15, 3.55, smootherstep(0.3, 4.4, t))
        step_ph = t * 2.1 * math.pi
        bob = abs(math.sin(step_ph)) * 0.025 * smootherstep(0.25, 0.9, t)
        holder.location = (0.02, wy, bob)
        holder.keyframe_insert("location", frame=f)

        sw = math.sin(step_ph) * 18.0 * smootherstep(0.25, 0.9, t)
        pb_rot(arm, "upperleg01.L", (sw, 0.0, 0.0))
        pb_rot(arm, "upperleg01.R", (-sw, 0.0, 0.0))
        pb_rot(arm, "lowerleg01.L", (max(0.0, -sw * 1.1), 0.0, 0.0))
        pb_rot(arm, "lowerleg01.R", (max(0.0, sw * 1.1), 0.0, 0.0))
        for bn in ("upperleg01.L", "upperleg01.R", "lowerleg01.L", "lowerleg01.R"):
            pb = arm.pose.bones.get(bn)
            if pb:
                pb.keyframe_insert("rotation_euler", frame=f)

        t_pos = Vector((0.26, wy + 0.36, 1.02 + bob))
        tgt_r.location = t_pos + Vector((0.0, -0.07, -0.01))
        tgt_r.keyframe_insert("location", frame=f)
        torch.location = t_pos
        torch.keyframe_insert("location", frame=f)
        torch_spot.location = t_pos + Vector((0.0, 0.14, 0.0))
        torch_spot.keyframe_insert("location", frame=f)
        on_val = 620.0 if t >= 1.58 else 0.0
        torch_spot.data.energy = on_val
        torch_spot.data.keyframe_insert("energy", frame=f)

        c_pos = Vector((-0.24, wy + 0.18, 0.96 + bob))
        tgt_l.location = c_pos
        tgt_l.keyframe_insert("location", frame=f)
        clip.location = c_pos + Vector((-0.02, 0.02, 0.0))
        clip.keyframe_insert("location", frame=f)

    # Clear OTS tracking behind-right of Lao Zhou following him through the wide-open iron door!
    cam = make_camera("Cam08s", loc=(0.46, -0.35, 1.48), look=(0.0, 2.8, 1.24), lens_mm=30.0, fstop=3.2, focus_dist=2.2)
    animate_camera_path(
        cam,
        nf,
        loc_fn=lambda t, u: (lerp(0.52, 0.34, u), lerp(-0.35, 1.65, smootherstep(0.0, 4.5, t)), 1.48 + math.sin(t * 2.1) * 0.016),
        look_fn=lambda t, u: (0.0, lerp(2.2, 5.2, u), lerp(1.28, 1.20, u)),
        focus_fn=lambda t, u, d: 2.1,
    )
    render_shot_output("shot_08", mode, preview_frame=74)


# =============================================================================
# SHOT 09 (38.0–42.5s, 108f) — Flashlight Sweep: Blood `福` & White Funeral Couplets!
# =============================================================================
def build_shot_09(mode: str, samples: int = 16) -> None:
    nf = 108
    clear_scene()
    setup_cinema_scene(nf, samples=samples, exposure=0.22, world_strength=0.015, vol_density=0.028, vol_color=(0.76, 0.80, 0.68), vol_end=10.0)

    wall_mat = make_wall_plaster_dado_mat("S09Wall", uv_scale=(4.0, 1.0), dado_height=0.42, lower_col=(0.04, 0.13, 0.085, 1.0), upper_col=(0.28, 0.25, 0.19, 1.0))
    floor_mat = make_terrazzo_mat("S09Floor", uv_scale=(1.8, 5.0), wetness=0.65)
    ceil_mat = make_pbr_mat("S09Ceil", (0.03, 0.035, 0.03, 1.0), 0.95)

    add_plane("Floor", (0.0, 3.0, 0.0), (2.6, 10.0), floor_mat)
    add_plane("Ceil", (0.0, 3.0, 2.75), (2.6, 10.0), ceil_mat, rot=(math.pi, 0, 0))
    add_plane("WallL", (-1.3, 3.0, 1.375), (10.0, 2.75), wall_mat, rot=(math.pi * 0.5, 0, -math.pi * 0.5))
    add_plane("WallR", (1.3, 3.0, 1.375), (10.0, 2.75), wall_mat, rot=(math.pi * 0.5, 0, math.pi * 0.5))
    add_plane("WallEnd", (0.0, 7.8, 1.375), (2.6, 2.75), wall_mat, rot=(math.pi * 0.5, 0, 0))

    # Real weathered `prop_door_iron.glb` mounted on right-angled corridor focal wall (`y=4.2`) + Blood `福` + White Funeral Couplets!
    import_export_glb(EXPORTS_DIR / "prop_door_iron.glb", "CoupletIronDoor", loc=(0.15, 4.15, 0.0), rot_deg=(0, 0, 0), scale=(0.94, 0.94, 0.94))
    # Dripping blood-red `福` mounted on the iron door face!
    add_decal("DoorFuBlood", DECALS_DIR / "fu_blood.png", (0.15, 4.00, 1.48), (math.pi * 0.5, math.radians(4.0), 0.0), (0.42, 0.42))
    # Weathered white funeral couplets (`白事挽联`) flanking the doorframe — fluttering subtly in cold corridor draft!
    cl_img = load_image(SET_TEX_DIR / "funeral_couplet_L.png", "sRGB")
    cr_img = load_image(SET_TEX_DIR / "funeral_couplet_R.png", "sRGB")
    cl_mat = make_pbr_mat("CoupletLM", color_img=cl_img, roughness=0.92)
    cr_mat = make_pbr_mat("CoupletRM", color_img=cr_img, roughness=0.92)
    cp_l = add_plane("CoupletL", (-0.64, 4.02, 1.36), (0.24, 1.24), cl_mat, rot=(math.pi * 0.5, 0, 0))
    cp_r = add_plane("CoupletR", (0.94, 4.02, 1.36), (0.24, 1.24), cr_mat, rot=(math.pi * 0.5, 0, 0))
    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        cp_l.rotation_euler = (math.pi * 0.5 + math.sin(t * 2.2) * 0.06, math.sin(t * 1.4) * 0.025, 0.0)
        cp_r.rotation_euler = (math.pi * 0.5 + math.sin(t * 2.5 + 1.1) * 0.07, math.cos(t * 1.6) * 0.025, 0.0)
        cp_l.keyframe_insert("rotation_euler", frame=f)
        cp_r.keyframe_insert("rotation_euler", frame=f)

    # Dynamic sweeping handheld flashlight spot sweeping from left couplet -> dripping Blood `福` -> right couplet!
    beam = add_light("SweepBeam", "SPOT", (-0.35, 1.55, 1.32), (1.0, 0.88, 0.66), 540.0, target=(-0.60, 4.05, 1.38), spot_deg=34.0, spot_blend=0.58, radius=0.05)
    add_light("AmbientDampCold", "POINT", (0.0, 2.8, 2.2), (0.14, 0.30, 0.24), 14.0, radius=0.5, shadow=False)

    cam = make_camera("Cam09s", loc=(-0.22, 1.40, 1.42), look=(-0.45, 4.05, 1.40), lens_mm=30.0, fstop=3.2, focus_dist=2.65)
    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        u = (f - 1) / float(nf - 1)
        # Sweep smoothly across left couplet -> blood `福` -> right couplet, lingering hauntingly on `福`!
        tx = lerp(-0.72, 0.88, smootherstep(0.15, 4.1, t)) + math.sin(t * 3.1) * 0.04
        tz = lerp(1.22, 1.56, smootherstep(0.2, 2.4, t)) - 0.14 * smootherstep(2.6, 4.2, t) + math.cos(t * 2.7) * 0.03
        d_beam = (Vector((tx, 4.02, tz)) - beam.location).normalized()
        beam.rotation_euler = d_beam.to_track_quat("-Z", "Y").to_euler("XYZ")
        beam.keyframe_insert("rotation_euler", frame=f)

    animate_camera_path(
        cam,
        nf,
        loc_fn=lambda t, u: (lerp(-0.24, 0.08, u) + math.sin(t * 1.9) * 0.02, lerp(1.38, 1.82, u), 1.42 + math.cos(t * 2.2) * 0.015),
        look_fn=lambda t, u: (lerp(-0.55, 0.58, smootherstep(0.2, 4.2, t)), 4.02, lerp(1.32, 1.46, u)),
        roll_fn=lambda t, u: math.sin(t * 1.2) * 1.6,
        focus_fn=lambda t, u, d: d * 0.96,
    )
    render_shot_output("shot_09", mode, preview_frame=56)


# =============================================================================
# SHOT 10 (42.5–47.5s, 120f) — Corridor Dread: Lao Zhou Trembling Beam on Red Shoes!
# =============================================================================
def build_shot_10(mode: str, samples: int = 16) -> None:
    nf = 120
    clear_scene()
    setup_cinema_scene(nf, samples=samples, exposure=0.22, world_strength=0.02, vol_density=0.018, vol_color=(0.88, 0.78, 0.58), vol_end=12.0)

    wall_mat = make_wall_plaster_dado_mat("ShoesCorrWall", uv_scale=(4.5, 1.0), dado_height=0.42, lower_col=(0.05, 0.13, 0.09, 1.0), upper_col=(0.30, 0.26, 0.20, 1.0))
    floor_mat = make_terrazzo_mat("ShoesCorrFloor", uv_scale=(1.8, 6.5), wetness=0.72)
    ceil_mat = make_pbr_mat("ShoesCeil", (0.03, 0.035, 0.03, 1.0), 0.95)

    add_plane("S_Floor", (0.0, 4.5, 0.0), (2.6, 12.0), floor_mat)
    add_plane("S_Ceil", (0.0, 4.5, 2.85), (2.6, 12.0), ceil_mat, rot=(math.pi, 0, 0))
    add_plane("S_WallL", (-1.3, 4.5, 1.425), (12.0, 2.85), wall_mat, rot=(math.pi * 0.5, 0, -math.pi * 0.5))
    add_plane("S_WallR", (1.3, 4.5, 1.425), (12.0, 2.85), wall_mat, rot=(math.pi * 0.5, 0, math.pi * 0.5))
    add_plane("S_WallEnd", (0.0, 10.4, 1.425), (2.6, 2.85), wall_mat, rot=(math.pi * 0.5, 0, 0))
    add_decal("FuBloodWall", DECALS_DIR / "fu_blood.png", (-1.27, 4.6, 1.48), (math.pi * 0.5, 0, -math.pi * 0.5), (0.38, 0.38))

    shoes_loc = (0.36, 2.20, 0.0)
    build_red_shoes(loc=shoes_loc, yaw_deg=18.0, scale=1.35)
    puddle_mat = make_pbr_mat("WetPuddle", base_color=(0.018, 0.022, 0.020, 1.0), roughness=0.22, coat_weight=0.0, specular_ior=0.45)
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.48, depth=0.002, location=(shoes_loc[0] - 0.04, shoes_loc[1] + 0.08, 0.001))
    pud = bpy.context.active_object
    pud.scale = (1.15, 1.45, 1.0)
    pud.data.materials.append(puddle_mat)

    holder, arm, _ = append_mpfb_rig(RIGS_DIR / "lao_zhou_hi.blend", "LaoZhouCorridor", is_lao_zhou=True)
    holder.location = (-0.42, 4.15, 0.0)
    holder.rotation_euler = (0.0, 0.0, math.radians(18.0))
    pb_rot(arm, "spine03", (6.0, 0.0, 4.0))
    pb_rot(arm, "neck01", (14.0, 0.0, 6.0))
    pb_rot(arm, "head", (18.0, 0.0, 8.0))
    pb_rot(arm, "jaw", (2.5, 0.0, 0.0))
    bpy.context.view_layer.update()

    torch_origin = Vector((-0.36, 3.70, 0.94))
    tgt_r = attach_wrist_ik(arm, "R", torch_origin + Vector((-0.03, 0.08, 0.02)))
    attach_wrist_ik(arm, "L", Vector((-0.24, 3.96, 0.96)), wrist_deg=(12, -24, 18))
    curl_fingers(arm, "R", {1: (36, 32, 22), 2: (68, 76, 48), 3: (72, 78, 52), 4: (72, 78, 52), 5: (74, 80, 54)})
    curl_fingers(arm, "L", {1: (24, 18, 12), 2: (46, 54, 36), 3: (48, 56, 38), 4: (50, 56, 38), 5: (52, 58, 40)})
    animate_breathing_and_speech(arm, nf, base_spine03_deg=(6.0, 0.0, 4.0), base_head_deg=(18.0, 0.0, 8.0), breath_amp=2.2, breath_hz=0.55, head_sway_deg=(1.0, 0.6, 0.8), jaw_closed_rad=0.03)

    t_dir = (Vector((shoes_loc[0], shoes_loc[1], 0.04)) - torch_origin).normalized()
    torch = build_iron_flashlight(loc=tuple(torch_origin), lit=True)
    torch.rotation_euler = t_dir.to_track_quat("Y", "Z").to_euler("XYZ")
    build_wood_clipboard(loc=(-0.22, 3.96, 0.98), rot_deg=(82, -16, 78))

    beam = add_light("LaoZhouBeam", "SPOT", tuple(torch_origin + t_dir * 0.22), (1.0, 0.86, 0.62), 340.0, target=(shoes_loc[0], shoes_loc[1], 0.04), spot_deg=32.0, spot_blend=0.55, radius=0.04)
    add_light("ShoeHeroPool", "SPOT", (shoes_loc[0] - 0.12, shoes_loc[1] - 0.25, 1.15), (1.0, 0.84, 0.62), 88.0, target=(shoes_loc[0], shoes_loc[1], 0.03), spot_deg=44.0, spot_blend=0.72, radius=0.45, shadow=False)
    add_light("FaceDreadRim", "SPOT", (0.28, 2.55, 0.96), (1.0, 0.82, 0.58), 96.0, target=(-0.42, 4.12, 1.48), spot_deg=40.0, spot_blend=0.78, shadow=False)
    add_light("LeftWallGraze", "POINT", (-0.75, 2.6, 1.45), (0.24, 0.42, 0.34), 14.0, radius=0.35, shadow=False)
    add_light("CorridorDistantRed", "POINT", (0.0, 8.8, 2.3), (0.95, 0.12, 0.07), 85.0, radius=0.25, shadow=False)

    # Trembling flashlight jitter synced to heartbeat dread!
    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        jx = math.sin(t * 17.0) * 0.025 + math.cos(t * 29.0) * 0.015
        jy = math.sin(t * 19.0) * 0.020
        aim = Vector((shoes_loc[0] + jx, shoes_loc[1] + jy, 0.04))
        nd = (aim - torch_origin).normalized()
        beam.rotation_euler = nd.to_track_quat("-Z", "Y").to_euler("XYZ")
        beam.keyframe_insert("rotation_euler", frame=f)
        torch.rotation_euler = nd.to_track_quat("Y", "Z").to_euler("XYZ")
        torch.keyframe_insert("rotation_euler", frame=f)
        tgt_r.location = torch_origin + Vector((-0.03 + jx * 0.2, 0.08, 0.02 + jy * 0.2))
        tgt_r.keyframe_insert("location", frame=f)

    cam = make_camera("Cam10s", loc=(0.62, 0.12, 1.06), look=(-0.06, 2.75, 0.66), lens_mm=26.0, roll_deg=-3.5, fstop=3.5, focus_dist=2.25)
    animate_camera_path(
        cam,
        nf,
        loc_fn=lambda t, u: (lerp(0.64, 0.48, u), lerp(0.08, 0.48, u), lerp(1.10, 0.78, u)),
        look_fn=lambda t, u: (lerp(-0.10, 0.06, u), lerp(2.85, 2.40, u), lerp(0.76, 0.42, u)),
        roll_fn=lambda t, u: lerp(-2.5, -5.0, u),
        focus_fn=lambda t, u, d: lerp(2.6, 1.85, u),
    )
    render_shot_output("shot_10", mode, preview_frame=72)


# =============================================================================
# SHOT 11 (47.5–52.0s, 108f) — Rainy Dawn Concrete Steps: Abandoned Torn Clipboard!
# =============================================================================
def build_shot_11(mode: str, samples: int = 16) -> None:
    nf = 108
    clear_scene()
    setup_cinema_scene(nf, samples=samples, exposure=0.22, world_strength=0.14, vol_density=0.014, vol_color=(0.45, 0.56, 0.72), vol_end=15.0)

    step_mat = make_terrazzo_mat("DawnWetSteps", uv_scale=(2.0, 2.0), wetness=0.82)
    wall_mat = make_wall_plaster_dado_mat("DawnStationWall", uv_scale=(2.5, 1.0), dado_height=0.30, lower_col=(0.08, 0.10, 0.12, 1.0), upper_col=(0.24, 0.26, 0.28, 1.0))

    # 3 broad wet concrete entrance steps of Chengnan Power Supply Station
    for s in range(4):
        add_box(f"Step_{s}", (0.0, 0.8 + s * 0.48, -0.16 + s * 0.15), (4.6, 0.52, 0.30), step_mat, bevel=0.008)
    add_box("Landing", (0.0, 3.2, 0.29), (4.6, 2.6, 0.30), step_mat)
    add_box("PillarL", (-1.55, 2.2, 1.65), (0.48, 0.48, 2.8), wall_mat, bevel=0.01)
    add_box("PillarR", (1.55, 2.2, 1.65), (0.48, 0.48, 2.8), wall_mat, bevel=0.01)
    add_plane("BackFacade", (0.0, 4.2, 1.65), (5.0, 3.2), wall_mat, rot=(math.pi * 0.5, 0, 0))
    import_export_glb(EXPORTS_DIR / "prop_door_iron.glb", "StationDoor", loc=(0.0, 4.05, 0.44), rot_deg=(0, 0, 0), scale=(1.05, 1.0, 1.0))

    # Abandoned battered wooden clipboard resting on middle wet step (`z=0.142`) with jagged torn paper stubs!
    clip = build_wood_clipboard(loc=(0.02, 1.28, 0.142), rot_deg=(0.0, 0.0, -24.0))
    stub_img = load_image(SET_TEX_DIR / "torn_clipboard_stubs.png", "sRGB")
    stub_mat = make_pbr_mat("TornStubsMat", color_img=stub_img, alpha_img=stub_img, roughness=0.88)
    # 3 slightly layered ragged torn paper stubs fluttering delicately in the cold dawn rain wind!
    stubs = []
    for k in range(3):
        st = add_plane(f"TornStub_{k}", (0.0, -0.01, 0.010 + k * 0.0018), (0.205, 0.275), stub_mat, parent=clip, rot=(0.0, 0.0, math.radians(-1.5 + k * 1.4)))
        stubs.append(st)
    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        for k, st in enumerate(stubs):
            gust = 0.045 * (1 + k * 0.45) * max(0.0, math.sin(t * 2.4 + k * 0.9))
            st.rotation_euler = (-gust, math.sin(t * 3.1 + k) * 0.02, math.radians(-1.5 + k * 1.4))
            st.keyframe_insert("rotation_euler", frame=f)

    # Gentle cold dawn rain streaks falling diagonally across foreground
    rain_mat = make_emissive_particle_mat("DawnRainStreak", (0.66, 0.78, 0.94), strength=1.8, alpha=0.35)
    rng = np.random.default_rng(1111)
    rain_planes = []
    for i in range(42):
        rx = float(rng.uniform(-1.3, 1.3))
        ry = float(rng.uniform(0.3, 2.4))
        rz = float(rng.uniform(0.2, 2.0))
        rp = add_plane(f"Rain_{i:02d}", (rx, ry, rz), (0.004, 0.22), rain_mat, rot=(math.pi * 0.5, math.radians(10.0), 0))
        rain_planes.append((rp, rx, ry, rz))
    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        for i, (rp, rx, ry, rz0) in enumerate(rain_planes):
            z = ((rz0 - t * 2.8) % 2.0) + 0.05
            rp.location = (rx - (2.0 - z) * 0.14, ry, z)
            rp.keyframe_insert("location", frame=f)

    # Cold blue-grey dawn overcast sky key + subtle pale warm station porch lamp overhead
    add_light("DawnSkyKey", "AREA", (-1.0, -0.6, 3.2), (0.48, 0.68, 0.96), 240.0, target=(0.02, 1.30, 0.15), size_xy=(3.5, 2.5))
    add_light("PorchWarmDim", "POINT", (0.0, 2.6, 2.45), (0.95, 0.72, 0.40), 28.0, radius=0.25, shadow=False)

    cam = make_camera("Cam11s", loc=(-0.28, 0.25, 1.32), look=(0.02, 1.32, 0.16), lens_mm=34.0, fstop=2.8, focus_dist=1.45)
    animate_camera_path(
        cam,
        nf,
        loc_fn=lambda t, u: (lerp(-0.30, -0.06, u), lerp(0.18, 0.78, u), lerp(1.34, 0.62, u)),
        look_fn=lambda t, u: (0.02, lerp(1.36, 1.27, u), lerp(0.20, 0.15, u)),
        focus_fn=lambda t, u, d: d,
    )
    render_shot_output("shot_11", mode, preview_frame=68)


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--mode", choices=["preview", "render"], default="preview")
    p.add_argument("--shots", default="7-11")
    p.add_argument("--samples", type=int, default=16)
    args = p.parse_args(argv)

    wanted = set()
    for part in args.shots.split(","):
        if "-" in part:
            a, b = part.split("-", 1)
            wanted.update(range(int(a), int(b) + 1))
        else:
            wanted.add(int(part))

    jobs = {7: build_shot_07, 8: build_shot_08, 9: build_shot_09, 10: build_shot_10, 11: build_shot_11}
    for s in sorted(wanted):
        if s in jobs:
            jobs[s](args.mode, samples=args.samples)


if __name__ == "__main__":
    main()

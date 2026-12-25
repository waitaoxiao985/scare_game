"""
Act 4 (`暗室落座` · 76.0–102.0s, Frames 1825–2448, Shots 17–22) — 100% 1ST-PERSON CHEN MO POV!

Uses `@oss-scout`'s Rev 2 `chenmo_fp_hand_hi.blend` (#65) + exact Rev 2 ergonomic hands (side-wall box grip,
slim 3.7cm flashlight wrapped inside 4 curled right fingers w/ thumb on red switch, and <0.5mm IK-calibrated
left index fingertip pressing the white brass desk lamp switch at EXACT `96.20s` / Global Frame `2309`!).
ZERO old low-poly `char_chenmo_fp_arms.glb`!

Shots:
  - shot_17 (`76.0–81.5s`, 132f): Approved Rev 2 Subterranean Corridor walk w/ 5 natural footstep bobs (`76.6..80.2s`),
      exact Rev 2 left side-wall grip cradling weathered `幸福里四号楼 · 00-07` box & right 4-finger grip around slim 3.7cm
      flashlight sweeping volumetric beam onto `prop_door_wood.glb` & crooked paper `封条`.
  - shot_18 (`81.5–86.0s`, 108f): Close 1st-person right hand pushing open `prop_door_wood.glb` (`81.8s` door creak, torn
      `封条` parting), stepping into pitch-black archive room silhouetting desk lamp & glowing red CRT standby LED (`83.8s`).
  - shot_19_22 (`86.0–102.0s`, 384f — ONE CONTINUOUS 3D SHOT!):
      * Shot 19 (`86.0–90.5s`, F1..F108): Walk from `CAM_WALK_START_POS (0.04, 0.96, 1.82)`, set weathered kraft box on side
        crate (thud EXACT `88.4s` / F59), step behind wooden chair & pull chair smoothly (scrape EXACT `89.6s` / F87).
      * Shot 20 (`90.5–94.5s`, F109..F204): Sit smoothly into EXACT `tapeDeskScene.ts` `CAM_REST_POS (0, 0.76, 1.04)` ->
        `CAM_REST_LOOK (0, 0.12, -0.10)`, `fov=38` (creak settle `91.4s`), hands clear in dark CRT standby glow.
      * Shot 21 (`94.5–98.0s`, F205..F288): Camera LOCKED 1:1 at `CAM_REST_POS`; Rev 2 anatomical LEFT hand glides smoothly in
        from lower-left, presses extended index fingertip (<0.5mm!) onto the white ivory switch button on the brass lamp base
        at EXACT `96.20s` (Local F246 = Global Frame `2309`) -> SNAP! Warm tungsten lamp ignites CRT, VCR, `01..07`, and hero
        `00 · 序章 老周 11.24 失联实录` at `(-0.04, 0, 0.25, rotY=-0.04)`; hand withdraws cleanly (`96.65–97.90s`).
      * Shot 22 (`98.0–102.0s`, F289..F384): Hands 100% withdrawn; camera pixel-locked to `TapeDeskOverlay` w/ drifting warm
        dust motes through exact final frame `F384` (Global Frame `2448`) -> `opening_cinema_endframe.webp`!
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
    EXPORTS_DIR,
    FPS,
    OPENING_ROOT,
    RIGS_DIR,
    SET_TEX_DIR,
    add_box,
    add_cylinder,
    add_light,
    add_plane,
    append_mpfb_rig,
    attach_wrist_ik,
    build_archive_box_prop,
    build_iron_flashlight,
    clear_scene,
    curl_fingers,
    hide_arm_side,
    import_export_glb,
    lerp,
    lerp_vec,
    load_image,
    make_camera,
    make_pbr_mat,
    make_terrazzo_mat,
    make_wall_plaster_dado_mat,
    render_shot_output,
    set_linear_fcurves,
    setup_cinema_scene,
    smootherstep,
    solve_bone_tip_to_world,
    t2b,
)


def _build_subterranean_tunnel() -> Tuple[bpy.types.Object, bpy.types.Object, bpy.types.Object]:
    """Build Rev 2 damp subterranean corridor + `prop_door_wood.glb` + crooked `封条` + glowing red darkroom LED."""
    wall_mat = make_wall_plaster_dado_mat("SubWall", uv_scale=(4.0, 1.0), dado_height=0.45, lower_col=(0.05, 0.12, 0.08, 1.0), upper_col=(0.24, 0.23, 0.19, 1.0))
    floor_mat = make_terrazzo_mat("SubFloor", uv_scale=(1.6, 5.5), wetness=0.55)
    ceil_mat = make_pbr_mat("SubCeil", (0.035, 0.04, 0.038, 1.0), 0.94)
    pipe_mat = make_pbr_mat("SubPipe", (0.09, 0.07, 0.055, 1.0), 0.52, metallic=0.65)

    add_plane("T_Floor", (0, 3.6, 0), (2.2, 8.5), floor_mat)
    add_plane("T_Ceil", (0, 3.6, 2.55), (2.2, 8.5), ceil_mat, rot=(math.pi, 0, 0))
    add_plane("T_WallL", (-1.1, 3.6, 1.275), (8.5, 2.55), wall_mat, rot=(math.pi * 0.5, 0, -math.pi * 0.5))
    add_plane("T_WallR", (1.1, 3.6, 1.275), (8.5, 2.55), wall_mat, rot=(math.pi * 0.5, 0, math.pi * 0.5))
    add_box("T_EndWallL", (-0.82, 6.8, 1.275), (0.60, 0.14, 2.55), wall_mat)
    add_box("T_EndWallR", (0.82, 6.8, 1.275), (0.60, 0.14, 2.55), wall_mat)
    add_box("T_EndLintel", (0.0, 6.8, 2.38), (1.16, 0.14, 0.36), wall_mat)
    # Darkroom interior silhouette behind doorway (pitch-dark walls + silhouetted desk + CRT + glowing red LED!)
    add_box("T_AbyssBack", (0.0, 9.6, 1.25), (3.4, 0.2, 2.6), make_pbr_mat("AbyssW", (0.012, 0.014, 0.015, 1.0)))
    add_plane("T_AbyssFloor", (0.0, 8.2, 0.0), (3.4, 3.0), floor_mat)
    add_box("SilDesk", (0.0, 8.55, 0.72), (1.65, 0.85, 0.06), make_pbr_mat("SilWood", (0.04, 0.025, 0.015, 1.0)))
    add_box("SilVcr", (0.02, 8.70, 0.80), (0.44, 0.30, 0.095), make_pbr_mat("SilDark", (0.02, 0.022, 0.024, 1.0)))
    add_box("SilCrt", (0.02, 8.72, 1.03), (0.40, 0.34, 0.36), make_pbr_mat("SilCrtM", (0.025, 0.026, 0.028, 1.0)))
    add_cylinder("SilLampStem", (-0.54, 8.64, 0.94), 0.012, 0.38, make_pbr_mat("SilBrass", (0.28, 0.20, 0.08, 1.0), 0.4, 0.8))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.012, location=(0.17, 8.53, 0.90))
    dot = bpy.context.active_object
    dot.data.materials.append(make_pbr_mat("FarRedLed", (1.0, 0.08, 0.05, 1.0), emissive_color=(1.0, 0.08, 0.05, 1.0), emissive_strength=36.0))
    add_light("SilRedGlow", "POINT", (0.17, 8.45, 0.90), (1.0, 0.08, 0.05), 2.8, radius=0.06, shadow=False)

    for py in (1.5, 3.8, 6.1):
        add_box(f"T_Beam_{py}", (0, py, 2.44), (2.2, 0.22, 0.22), ceil_mat)
    add_cylinder("PipeL", (-0.98, 3.6, 2.22), 0.032, 8.2, pipe_mat, rot=(math.pi * 0.5, 0, 0))
    add_cylinder("PipeR", (0.98, 3.6, 2.26), 0.026, 8.2, pipe_mat, rot=(math.pi * 0.5, 0, 0))

    _, door_objs = import_export_glb(EXPORTS_DIR / "prop_door_wood.glb", "DarkroomWoodDoor", loc=(0.0, 6.76, 0.0), rot_deg=(0, 0, 0), scale=(0.94, 0.94, 0.94))
    leaf = next((o for o in door_objs if "leaf" in o.name.lower()), None)
    hinge = bpy.data.objects.new("DarkroomDoorHinge", None)
    bpy.context.scene.collection.objects.link(hinge)
    hinge.location = (0.50, 6.76, 0.0)
    if leaf:
        bpy.context.view_layer.update()
        wm = leaf.matrix_world.copy()
        leaf.parent = hinge
        leaf.matrix_world = wm

    seal_img = load_image(SET_TEX_DIR / "door_seal_strip.png", "sRGB")
    seal_m = make_pbr_mat("SealM", color_img=seal_img, roughness=0.92)
    seal = add_plane("DoorSealStrip", (0.04, 6.64, 1.44), (0.44, 0.11), seal_m, rot=(math.pi * 0.5, math.radians(-9.0), 0))
    return hinge, seal, dot


# =============================================================================
# SHOT 17 (76.0–81.5s, 132f) — Approved Rev 2 Subterranean Walk w/ Both Hands!
# =============================================================================
def build_shot_17(mode: str, samples: int = 16) -> None:
    nf = 132
    clear_scene()
    setup_cinema_scene(nf, samples=samples, exposure=0.22, world_strength=0.02, vol_density=0.028, vol_color=(0.82, 0.84, 0.74), vol_end=11.0)
    hinge, _, _ = _build_subterranean_tunnel()
    hinge.rotation_euler = (0.0, 0.0, math.radians(10.0))

    # Build a clean moving FP rig parented under `WalkRigRoot` so camera, hands, box, flashlight, and spotlight stride seamlessly!
    walk_root = bpy.data.objects.new("FPWalkRoot", None)
    bpy.context.scene.collection.objects.link(walk_root)

    cam = make_camera("Cam17s", loc=(0.0, 0.0, 1.54), look=(0.0, 6.8, 1.24), lens_mm=28.0, fstop=6.3, focus_dist=0.92)
    cam.parent = walk_root

    holder, arm, _ = append_mpfb_rig(RIGS_DIR / "chenmo_fp_hand_hi.blend", "ChenMoTunnel")
    holder.location = (0.0, -0.05, 0.20)
    holder.rotation_euler = (0.0, 0.0, math.radians(180.0))
    holder.parent = walk_root
    bpy.context.view_layer.update()

    # Exact Rev 2 RIGHT hand gripping slim 3.7cm flashlight + LEFT hand side-wall carrying weathered box!
    tgt_r = attach_wrist_ik(arm, "R", Vector((0.235, 0.44, 1.395)), wrist_deg=(12.0, -14.0, 16.0), stretch=0.14)
    tgt_r.parent = walk_root
    curl_fingers(arm, "R", {1: (18, 14, 8), 2: (72, 86, 58), 3: (76, 88, 62), 4: (78, 88, 62), 5: (80, 88, 62)}, thumb_extra=(-8.0, -14.0, 14.0))

    tgt_l = attach_wrist_ik(arm, "L", Vector((-0.268, 0.445, 1.375)), wrist_deg=(12.0, -32.0, 6.0), stretch=0.14)
    tgt_l.parent = walk_root
    curl_fingers(arm, "L", {1: (22, 24, 14), 2: (24, 32, 20), 3: (28, 38, 24), 4: (26, 32, 20), 5: (22, 24, 14)}, thumb_extra=(-4.0, 20.0, -12.0))
    bpy.context.view_layer.update()

    # Exact Rev 2 mathematical alignment of slim flashlight inside curled right fingers!
    p_palm_r = arm.matrix_world @ arm.pose.bones["metacarpal3.R"].tail
    p_idx_knuck = arm.matrix_world @ arm.pose.bones["finger2-1.R"].head
    p_idx_mid = arm.matrix_world @ arm.pose.bones["finger2-2.R"].head
    p_mid_mid = arm.matrix_world @ arm.pose.bones["finger3-2.R"].head
    p_pnk_mid = arm.matrix_world @ arm.pose.bones["finger5-2.R"].head
    p_thumb_tip = arm.matrix_world @ arm.pose.bones["finger1-3.R"].tail
    grip_center = (p_palm_r * 0.42 + p_mid_mid * 0.34 + p_idx_mid * 0.14 + p_pnk_mid * 0.10)
    raw_axis = (p_idx_knuck - p_pnk_mid).normalized()
    fwd_axis = (raw_axis * 0.62 + Vector((-0.18, 0.97, -0.04)).normalized() * 0.38).normalized()
    up_hint = (p_thumb_tip - grip_center).normalized()
    right_axis = fwd_axis.cross(up_hint).normalized()
    true_up = right_axis.cross(fwd_axis).normalized()
    rot_mat = Matrix((right_axis, fwd_axis, true_up)).transposed()
    thumb_along = (p_thumb_tip - grip_center).dot(fwd_axis)
    torch_loc = grip_center + fwd_axis * (thumb_along - 0.042)
    torch = build_iron_flashlight(loc=tuple(torch_loc), lit=True)
    torch.rotation_euler = rot_mat.to_euler("XYZ")
    torch.parent = walk_root
    for obj in bpy.data.objects:
        if obj.name.startswith(("TorchLens", "TorchBezel", "TorchFlange")):
            obj.visible_shadow = False

    # Exact Rev 2 mathematical alignment of weathered kraft box against inward left palm (ZERO poke-through, 100% crisp text!)
    p_l_palm = arm.matrix_world @ arm.pose.bones["metacarpal3.L"].tail
    p_l_thumb = arm.matrix_world @ arm.pose.bones["finger1-2.L"].tail
    box = build_archive_box_prop(loc=(0.0, 0.0, 0.0), rot_deg=(-10.0, 6.0, 10.0), scale=0.68, weathered=True)
    bpy.context.view_layer.update()
    local_side_grip = Vector((-0.34 * 0.50, -0.24 * 0.28, 0.19 * 0.78))
    world_side_now = box.matrix_world @ local_side_grip
    desired_side = Vector((p_l_palm.x + 0.036, p_l_palm.y + 0.028, p_l_thumb.z - 0.016))
    box.location += (desired_side - world_side_now)
    box.parent = walk_root
    bpy.context.view_layer.update()

    # Mount flashlight spotlight & warm hand fill onto walk_root so they move naturally with every footstep!
    cone_start = torch.matrix_world @ Vector((0.0, 0.129, 0.0))
    aim_world = cone_start + fwd_axis * 6.5
    spot = add_light("FP_TorchCone", "SPOT", tuple(cone_start), (1.0, 0.86, 0.62), 720.0, target=tuple(aim_world), spot_deg=50.0, spot_blend=0.72, radius=0.045)
    spot.parent = walk_root
    h_key = add_light("FP_HandWarmKey", "SPOT", (0.0, 0.06, 2.25), (1.0, 0.84, 0.60), 110.0, target=(0.0, 0.54, 1.38), spot_deg=68.0, spot_blend=0.72, radius=0.16)
    h_key.parent = walk_root
    l_rim = add_light("FP_LeftHandRim", "POINT", (-0.34, 0.28, 1.56), (1.0, 0.84, 0.60), 8.0, radius=0.14, shadow=False)
    l_rim.parent = walk_root
    r_rim = add_light("FP_RightHandRim", "POINT", (0.34, 0.30, 1.56), (1.0, 0.84, 0.60), 7.5, radius=0.14, shadow=False)
    r_rim.parent = walk_root
    add_light("TunnelBackCool", "POINT", (0.0, 5.2, 2.15), (0.34, 0.58, 0.54), 38.0, radius=0.35, shadow=False)
    add_light("TunnelNearFill", "POINT", (0.0, 2.4, 2.15), (0.28, 0.44, 0.40), 14.0, radius=0.45, shadow=False)

    # Animate 5 natural heavy footsteps (`76.6, 77.5, 78.4, 79.3, 80.2s` -> stride period 0.90s!) down the damp tunnel!
    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        u = (f - 1) / float(nf - 1)
        ph = (t - 0.15) * (2.0 * math.pi / 1.80)  # 0.90s per footstep!
        bob_z = abs(math.sin(ph)) * 0.028 - 0.012
        sway_x = math.sin(ph) * 0.022
        roll = math.sin(ph) * 0.016
        walk_root.location = (sway_x, lerp(0.0, 3.65, u), bob_z)
        walk_root.rotation_euler = (math.sin(ph * 2.0) * 0.008, roll, math.sin(t * 0.85) * 0.025)
        walk_root.keyframe_insert("location", frame=f)
        walk_root.keyframe_insert("rotation_euler", frame=f)

    set_linear_fcurves(walk_root)
    render_shot_output("shot_17", mode, preview_frame=55)


# =============================================================================
# SHOT 18 (81.5–86.0s, 108f) — 1st-Person Right Hand Pushing Open Darkroom Door!
# =============================================================================
def build_shot_18(mode: str, samples: int = 16) -> None:
    nf = 108
    clear_scene()
    setup_cinema_scene(nf, samples=samples, exposure=0.20, world_strength=0.015, vol_density=0.022, vol_color=(0.74, 0.78, 0.72), vol_end=10.0)
    hinge, seal, _ = _build_subterranean_tunnel()

    # Right-hinged door swings inward (`-14° -> -78°`), so Chen Mo's cuffed RIGHT hand stays cleanly on the RIGHT edge
    # pushing open the weathered wood panel while the glowing red CRT standby LED shines dead-center inside!
    fp_h, fp_arm, _ = append_mpfb_rig(RIGS_DIR / "chenmo_fp_hand_hi.blend", "ChenMoPushDarkDoor")
    fp_h.location = (0.28, 6.00, -0.10)
    fp_h.rotation_euler = (0.0, 0.0, math.radians(180.0))
    hide_arm_side(fp_arm, "L")
    bpy.context.view_layer.update()

    tgt_r = attach_wrist_ik(fp_arm, "R", Vector((0.24, 6.62, 1.30)), wrist_deg=(36.0, 14.0, -8.0), stretch=0.14)
    curl_fingers(fp_arm, "R", {1: (14, 10, 6), 2: (10, 12, 8), 3: (12, 14, 8), 4: (14, 16, 10), 5: (16, 18, 12)})

    add_light("TunnelBackCool", "POINT", (0.0, 5.2, 2.25), (0.34, 0.56, 0.52), 48.0, radius=0.35, shadow=False)
    add_light("DoorHandGraze", "SPOT", (0.20, 5.2, 2.15), (0.90, 0.84, 0.70), 115.0, target=(0.24, 6.68, 1.28), spot_deg=58.0, spot_blend=0.72)
    add_light("DarkroomRimSubtle", "POINT", (-0.30, 8.20, 1.45), (0.32, 0.46, 0.40), 10.5, radius=0.35, shadow=False)

    cam = make_camera("Cam18s", loc=(-0.06, 6.16, 1.50), look=(0.04, 8.65, 1.02), lens_mm=28.0, fstop=4.5, focus_dist=1.05)
    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        open_u = smootherstep(0.25, 2.65, t)
        ang_abs = math.radians(14.0 + 64.0 * open_u)
        hinge.rotation_euler = (0.0, 0.0, -ang_abs)
        hinge.keyframe_insert("rotation_euler", frame=f)
        # Keep torn seal cleanly dangling on left jamb side framing the glowing red CRT LED inside!
        seal.location = (-0.28 - 0.14 * open_u, 6.64 + 0.08 * open_u, 1.44 - 0.14 * open_u)
        seal.rotation_euler = (math.pi * 0.5, math.radians(14.0 + 42.0 * open_u), 0.0)
        seal.keyframe_insert("location", frame=f)
        seal.keyframe_insert("rotation_euler", frame=f)

        step_u = smootherstep(1.35, 4.45, t)
        cam_y = lerp(6.16, 7.12, step_u)
        bob = math.sin(step_u * 2.0 * math.pi) * 0.016 * (1.0 - abs(2.0 * step_u - 1.0))
        cam.location = (lerp(-0.06, 0.0, step_u), cam_y, 1.50 + bob)
        d_lk = Vector((0.04, 8.70, lerp(1.12, 0.96, step_u))) - cam.location
        cam.rotation_euler = d_lk.to_track_quat("-Z", "Y").to_euler("XYZ")
        cam.keyframe_insert("location", frame=f)
        cam.keyframe_insert("rotation_euler", frame=f)
        cam.data.dof.focus_distance = lerp(0.95, 1.90, smootherstep(1.1, 3.4, t))
        cam.data.dof.keyframe_insert("focus_distance", frame=f)

        withdraw = smootherstep(1.90, 2.95, t)
        fp_h.location = (lerp(0.28, 1.05, withdraw), cam_y - 0.16, lerp(-0.10, -0.90, withdraw) + bob)
        fp_h.keyframe_insert("location", frame=f)
        door_pt = Vector((0.50 - 0.44 * math.cos(ang_abs) - 0.08 * math.sin(ang_abs), 6.76 + 0.44 * math.sin(ang_abs) - 0.12 * math.cos(ang_abs), 1.30))
        tgt_r.location = door_pt.lerp(Vector((1.05, cam_y - 0.16, 0.55)), withdraw)
        tgt_r.keyframe_insert("location", frame=f)

    render_shot_output("shot_18", mode, preview_frame=48)


# =============================================================================
# SHOTS 19–22 (86.0–102.0s, 384f) — CONTINUOUS 3D SIT-DOWN + EXACT `96.20s` LAMP CLICK!
# =============================================================================
def build_shot_19_22(mode: str, samples: int = 16) -> None:
    nf = 384  # 16.000s @ 24fps (global 86.000s .. 102.000s, frames 2065 .. 2448)
    clear_scene()
    setup_cinema_scene(nf, samples=samples, exposure=0.14, world_strength=0.03, vol_density=0.018, vol_color=(0.96, 0.84, 0.66), vol_end=7.5)

    scripts_dir = OPENING_ROOT / "scripts"
    if str(scripts_dir) not in sys.path:
        sys.path.insert(0, str(scripts_dir))
    import render_act4_desk as act4

    arch = act4.build_darkroom_architecture()
    props = act4.build_desk_and_hero_props()
    lights = act4.setup_lights()

    # Upgrade ivory lamp switch button cleanly (matching Rev 2 Frame 08!)
    lamp_btn = props["lamp_switch_btn"]  # type: ignore
    lamp_btn.scale = (1.28, 1.28, 1.25)
    if lamp_btn.data.materials:
        btn_bsdf = next((n for n in lamp_btn.data.materials[0].node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if btn_bsdf:
            btn_bsdf.inputs["Base Color"].default_value = (0.95, 0.91, 0.82, 1.0)
            btn_bsdf.inputs["Roughness"].default_value = 0.32

    # Swap weathered kraft box texture onto act4's `box_root` so it matches Shot 15 & Shot 17 seamlessly!
    weath_side = load_image(SET_TEX_DIR / "archive_box_side_weathered.png", "sRGB")
    weath_top = load_image(SET_TEX_DIR / "archive_box_top_weathered.png", "sRGB")
    for o in bpy.data.objects:
        if o.parent == props["box_root"] and o.type == "MESH" and o.data.materials:
            mat = o.data.materials[0]
            if mat and mat.use_nodes:
                tex_n = next((n for n in mat.node_tree.nodes if n.type == "TEX_IMAGE"), None)
                if tex_n:
                    if "Top" in o.name and weath_top:
                        tex_n.image = weath_top
                    elif weath_side:
                        tex_n.image = weath_side

    # Exact `tapeDeskScene.ts` vertical FOV = 38° camera!
    cam_data = bpy.data.cameras.new("Cam19_22")
    cam_data.sensor_fit = "VERTICAL"
    cam_data.sensor_height = 24.0
    cam_data.lens = 12.0 / math.tan(math.radians(38.0 * 0.5))
    cam_data.clip_start = 0.02
    cam_data.clip_end = 25.0
    cam_data.dof.use_dof = True
    cam_data.dof.aperture_fstop = 6.3
    cam = bpy.data.objects.new("Cam19_22", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam

    cam_walk_start = t2b(0.04, 0.96, 1.82)
    look_walk_start = t2b(0.0, 0.19, -0.22)
    cam_setdown = t2b(0.42, 0.94, 1.24)
    look_setdown = t2b(0.88, -0.06, 0.36)
    cam_stand_chair = t2b(0.0, 0.99, 1.19)
    look_stand_chair = t2b(0.0, 0.16, -0.15)
    cam_rest = t2b(0.0, 0.76, 1.04)
    look_rest = t2b(0.0, 0.12, -0.10)

    switch_pos: Vector = props["switch_world_pos"]  # type: ignore
    chair_root: bpy.types.Object = arch["chair_root"]  # type: ignore
    box_root: bpy.types.Object = props["box_root"]  # type: ignore

    # Chen Mo's Rev 2 anatomical LEFT hand (`chenmo_fp_hand_hi.blend`, ZERO old low-poly arm!)
    holder, arm, _ = append_mpfb_rig(RIGS_DIR / "chenmo_fp_hand_hi.blend", "ChenMoDeskSwitch")
    holder.location = (-0.42, -0.84, -0.96)
    holder.rotation_euler = (0.0, 0.0, math.radians(180.0))
    hide_arm_side(arm, "R")
    bpy.context.view_layer.update()

    # First calibrate the EXACT world-space wrist IK target that puts `finger2-3.L.tail` <0.5mm on `LampSwitchButton`!
    tgt_l = attach_wrist_ik(arm, "L", switch_pos + Vector((-0.08, -0.15, 0.08)), chain_count=4, wrist_deg=(16.0, 58.0, 8.0), stretch=0.14)
    curl_fingers(
        arm,
        "L",
        {1: (22, 18, 12), 2: (18, 24, 16), 3: (64, 74, 48), 4: (70, 78, 52), 5: (74, 80, 54)},
        thumb_extra=(0.0, 14.0, -8.0),
    )
    button_top = switch_pos + Vector((0.0, 0.0, 0.004))
    err_m = solve_bone_tip_to_world(arm, tgt_l, "finger2-3.L", button_top, use_tail=True, iters=10, damping=0.85)
    wrist_press_exact = tgt_l.location.copy()
    print(f"[Shot19-22-QC] Exact lamp switch wrist={tuple(round(c,4) for c in wrist_press_exact)} err={err_m*1000:.2f}mm", flush=True)

    # Hand rim lights (igniting cleanly with desk lamp at 96.20s -> fading as hand withdraws!)
    knuckle_rim = add_light("HandKnuckleRim", "POINT", (switch_pos.x + 0.02, switch_pos.y - 0.14, 0.22), (1.0, 0.80, 0.50), 0.0, radius=0.12, shadow=False)
    switch_bounce = add_light("SwitchContactBounce", "POINT", (switch_pos.x + 0.07, switch_pos.y - 0.12, 0.09), (1.0, 0.78, 0.46), 0.0, radius=0.07, shadow=False)

    # Pre-fetch BSDF emission inputs for fast animation loop
    em_nodes = {
        k: next(n for n in props[k].node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Emission Strength"]  # type: ignore
        for k in ("enamel_outer_mat", "enamel_inner_mat", "bulb_mat", "crt_screen_mat")
    }
    dust_fac = props["dust_mix_node"].inputs["Fac"]  # type: ignore
    dust_motes = [o for o in bpy.data.objects if "dust" in o.name.lower()]
    dust_base_locs = [(o, o.location.copy(), idx) for idx, o in enumerate(dust_motes)]

    # Exact timing anchors (local sec = global_sec - 86.0):
    #   - Box thud on crate:   2.40s (F59,  global 88.40s)
    #   - Chair scrape pull:   3.60s (F87,  global 89.60s)
    #   - Chair sit settle:    5.40s (F131, global 91.40s)
    #   - Seated CAM_REST:     6.60s (F159, global 92.60s)
    #   - Left hand enter:     8.80s (F212, global 94.80s)
    #   - LAMP CLICK EXACT:   10.20s (F246, global 96.20s = Global Frame 2309!)
    #   - Hand withdraw done: 11.90s (F287, global 97.90s)
    #   - Endframe hold:      12.00..16.00s (F289..F384, global 98.0..102.0s)
    wrist_hidden = wrist_press_exact + Vector((-0.44, -0.34, -0.18))
    wrist_hover = wrist_press_exact + Vector((-0.02, -0.02, 0.048))
    wrist_depressed = wrist_press_exact + Vector((0.0, 0.0, -0.004))

    for f in range(1, nf + 1):
        sec = (f - 1) / float(FPS)

        # 1. CONTINUOUS 1ST-PERSON CAMERA PATH (`86.0..102.0s`)
        if sec < 2.40:
            su = smootherstep(0.0, 2.40, sec)
            pos = lerp_vec(cam_walk_start, cam_setdown, su)
            pos.z += math.sin(su * 2.0 * math.pi) * 0.020 * (1.0 - su * 0.6)
            look = lerp_vec(look_walk_start, look_setdown, smootherstep(0.35, 2.35, sec))
            dof_d = (look - pos).length
        elif sec < 3.60:
            su = smootherstep(2.40, 3.60, sec)
            pos = lerp_vec(cam_setdown, cam_stand_chair, su)
            look = lerp_vec(look_setdown, look_stand_chair, su)
            dof_d = (look - pos).length
        elif sec < 6.60:
            su = smootherstep(3.60, 6.60, sec)
            pos = lerp_vec(cam_stand_chair, cam_rest, su)
            # Natural seated weight dip settling at `5.40s` (`91.40s`)
            dip = -0.018 * math.sin(smootherstep(4.6, 6.2, sec) * math.pi)
            pos.z += dip
            look = lerp_vec(look_stand_chair, look_rest, su)
            dof_d = (look - pos).length
        else:
            # LOCKED 1:1 to `tapeDeskScene.ts` `CAM_REST_POS (0, 0.76, 1.04)` -> `CAM_REST_LOOK (0, 0.12, -0.10)`!
            pos = cam_rest.copy()
            look = look_rest.copy()
            dof_d = (switch_pos - cam_rest).length if sec < 11.4 else (look_rest - cam_rest).length

        cam.location = pos
        cam.rotation_euler = (look - pos).to_track_quat("-Z", "Y").to_euler("XYZ")
        cam.keyframe_insert("location", frame=f)
        cam.keyframe_insert("rotation_euler", frame=f)
        cam_data.dof.focus_distance = dof_d
        cam_data.dof.keyframe_insert("focus_distance", frame=f)

        # 2. ARCHIVE BOX SETDOWN ON SIDE CRATE (thud EXACT `2.40s` / `88.40s`)
        if sec < 2.40:
            su = smootherstep(0.0, 2.40, sec)
            b_start = cam_walk_start + Vector((-0.02, 0.42, -0.34))
            b_end = Vector((1.32, -0.46, -0.30))
            box_root.location = lerp_vec(b_start, b_end, su) + Vector((0.0, 0.0, math.sin(su * math.pi) * 0.12))
            box_root.rotation_euler = (0.0, 0.0, math.radians(lerp(6.0, -18.0, su)))
        else:
            box_root.location = Vector((1.32, -0.46, -0.30))
            box_root.rotation_euler = (0.0, 0.0, math.radians(-18.0))
        box_root.keyframe_insert("location", frame=f)
        box_root.keyframe_insert("rotation_euler", frame=f)

        # 3. WOODEN CHAIR PULL (`3.60s`) & CLEAN HIDE BELOW FRAME ONCE SEATED (`sec >= 6.40s`)!
        if sec < 6.40:
            cpull = smootherstep(3.35, 4.25, sec) * (1.0 - 0.55 * smootherstep(4.45, 5.75, sec))
            chair_root.location = (0.0, -0.96 - cpull * 0.18, act4.FLOOR_Z)
            chair_root.rotation_euler = (0.0, 0.0, math.radians(-5.0 * cpull))
        else:
            chair_root.location = (0.0, -3.5, -2.0)  # Zero chair-backrest intrusion in seated frames!
        chair_root.keyframe_insert("location", frame=f)
        chair_root.keyframe_insert("rotation_euler", frame=f)

        # 4. REV 2 ANATOMICAL LEFT HAND LAMP-SWITCH PRESS AT EXACT `10.20s` (F246 = GLOBAL F2309)!
        if sec < 8.65 or sec > 11.95:
            # Move BOTH holder & IK target completely behind the back wall (`y=-3.0, z=-3.0`) -> ZERO stray fingertips on edge!
            holder.location = (-2.60, -3.00, -3.00)
            tgt_l.location = Vector((-2.60, -3.00, -3.00))
        else:
            holder.location = (-0.42, -0.84, -0.96)
            if sec < 9.85:
                u_in = smootherstep(8.75, 9.85, sec)
                tgt_l.location = lerp_vec(wrist_hidden, wrist_hover, u_in)
            elif sec < 10.20:
                u_pr = smootherstep(9.85, 10.20, sec)
                tgt_l.location = lerp_vec(wrist_hover, wrist_depressed, u_pr)
            elif sec < 10.58:
                u_rel = smootherstep(10.24, 10.58, sec)
                tgt_l.location = lerp_vec(wrist_depressed, wrist_press_exact + Vector((0.0, 0.0, 0.015)), u_rel)
            else:
                # Withdraw cleanly further left-down so hand clears frustum 100% by `11.85s`!
                u_out = smootherstep(10.58, 11.85, sec)
                tgt_l.location = lerp_vec(wrist_press_exact + Vector((0.0, 0.0, 0.015)), wrist_press_exact + Vector((-0.62, -0.46, -0.24)), u_out)
        holder.keyframe_insert("location", frame=f)
        tgt_l.keyframe_insert("location", frame=f)

        # Ivory switch button physically depresses 3.5mm at EXACT `10.20s`!
        btn_dep = smootherstep(10.12, 10.20, sec) * (1.0 - 0.55 * smootherstep(10.28, 10.48, sec))
        lamp_btn.location.z = 0.034 - 0.004 * btn_dep
        lamp_btn.keyframe_insert("location", frame=f)

        # 5. WARM TUNGSTEN LAMP SNAP-ON AT EXACT `10.20s` (F246 = GLOBAL FRAME 2309)!
        # Instant crisp tungsten filament warm-up (`10.20..10.34s` = 3 frames!) matching mechanical click SFX!
        lamp_on = 0.0 if sec < 10.19 else smootherstep(10.19, 10.34, sec)
        lights["lamp_spot"].data.energy = 42.0 * lamp_on
        lights["lamp_bounce"].data.energy = 8.5 * lamp_on
        lights["lamp_rim"].data.energy = 4.6 * lamp_on
        lights["hero_fill"].data.energy = 5.6 * lamp_on
        lights["crt_light"].data.energy = lerp(1.6, 2.8, lamp_on)
        lights["door_spill"].data.energy = lerp(3.4, 2.5, lamp_on)
        lights["setdown_rim"].data.energy = 6.5 * (1.0 - smootherstep(2.6, 4.2, sec))
        lights["ambient_fill"].data.energy = lerp(0.95, 2.8, lamp_on)
        for lk in lights.values():
            lk.data.keyframe_insert("energy", frame=f)

        # Subtle hand knuckle rim active only while hand is visible in frame (`8.7..11.8s`)!
        hand_vis = smootherstep(8.7, 9.3, sec) * (1.0 - smootherstep(11.1, 11.85, sec))
        knuckle_rim.data.energy = (0.6 + 1.8 * lamp_on) * hand_vis
        switch_bounce.data.energy = (0.3 + 0.8 * lamp_on) * hand_vis
        knuckle_rim.data.keyframe_insert("energy", frame=f)
        switch_bounce.data.keyframe_insert("energy", frame=f)

        em_nodes["enamel_outer_mat"].default_value = 0.34 * lamp_on
        em_nodes["enamel_inner_mat"].default_value = 3.8 * lamp_on
        em_nodes["bulb_mat"].default_value = 16.0 * lamp_on
        em_nodes["crt_screen_mat"].default_value = lerp(0.32, 0.96, lamp_on)
        for sock in em_nodes.values():
            sock.keyframe_insert("default_value", frame=f)

        dust_fac.default_value = 0.28 * lamp_on
        dust_fac.keyframe_insert("default_value", frame=f)
        # Gentle slow floating tungsten dust motes across the warm lamp cone!
        for dm, dloc0, didx in dust_base_locs:
            dm.location = dloc0 + Vector((math.sin(sec * 0.55 + didx) * 0.012, math.cos(sec * 0.48 + didx * 0.7) * 0.010, math.sin(sec * 0.65 + didx * 1.3) * 0.008))
            dm.keyframe_insert("location", frame=f)

    # Preview mode renders TWO hero proofs for Act 4 finale: F246 (exact lamp-switch click!) AND F384 (final handoff endframe!)
    if mode == "preview":
        render_shot_output("shot_21_lampclick", "preview", preview_frame=246)
        render_shot_output("shot_22_endframe", "preview", preview_frame=384)
    else:
        render_shot_output("shot_19_22", "render")


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--mode", choices=["preview", "render"], default="preview")
    p.add_argument("--shots", default="17-22")
    p.add_argument("--samples", type=int, default=16)
    args = p.parse_args(argv)

    wanted = set()
    for part in args.shots.split(","):
        if "-" in part:
            a, b = part.split("-", 1)
            wanted.update(range(int(a), int(b) + 1))
        else:
            wanted.add(int(part))

    if 17 in wanted:
        build_shot_17(args.mode, samples=args.samples)
    if 18 in wanted:
        build_shot_18(args.mode, samples=args.samples)
    if any(s in wanted for s in (19, 20, 21, 22)):
        build_shot_19_22(args.mode, samples=args.samples)


if __name__ == "__main__":
    main()

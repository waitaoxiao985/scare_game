"""
Act 1 (`封楼` · 0.0–28.0s, Frames 1–672, Shots 01–06) — True-3D Buckshot-Roulette Cinema.

Shots:
  - shot_01 (`0.0–5.0s`, 120f): Approved Set A 24mm Rainstorm Xingfuli Building 4 w/ animated falling rain streaks,
      distant lightning pulse (`1.1s`), billowing smoke, pulsing Room 404 fire glow, and slow upward crane push-in.
  - shot_02 (`5.0–10.0s`, 120f): Approved Rev 2 Room 404 Lin Suqiu (zero-clip blouse, recessed window + pleated curtains,
      sculpted red embroidered shoes) gently wiping glowing Red Lantern radio with animated hand/cloth & soft breathing.
  - shot_03 (`10.0–14.0s`, 96f): Damp concrete electrical utility shaft (`prop_meterbox_90s.glb`, copper bypass wires,
      rusted conduits) erupting in blinding blue-white electric arcs at `10.15s` w/ camera shake jolt & surging fire (`11.0s`).
  - shot_04 (`14.0–19.5s`, 132f): Approved Rev 2 Firelit Smoke Corridor w/ weathered `prop_door_iron.glb` & brass peephole,
      Dutch-angle urgent handheld drift as Lin Suqiu frantically pounds the iron door with flying embers & billowing smoke.
  - shot_05 (`19.5–23.5s`, 96f): Soot-dusted wooden tabletop with 3D draped singed yellow-black cordon tape & 1999 Fire
      Investigation Report stamped starkly `线路老化`, slow pan-down & rack focus w/ drifting gray ash flakes.
  - shot_06 (`23.5–28.0s`, 108f): Dead-silent midnight sealed green-dado corridor under micro-flickering amber bulb,
      rusted `404` enamel doorplate, `prop_door_iron.glb`, and 1999 electric meter whose aluminum disc spins eerily by itself!
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Euler, Vector

CINEMA_DIR = Path(r"d:\scare_game\art-source\opening_cinema\cinema_3d")
if str(CINEMA_DIR) not in sys.path:
    sys.path.insert(0, str(CINEMA_DIR))

from cinema_common import (
    DECALS_DIR,
    EXPORTS_DIR,
    FPS,
    GAME_TEX_DIR,
    RIGS_DIR,
    SET_TEX_DIR,
    add_box,
    add_cylinder,
    add_decal,
    add_light,
    add_plane,
    animate_breathing_and_speech,
    animate_camera_path,
    append_mpfb_rig,
    attach_wrist_ik,
    build_red_lantern_radio,
    build_red_shoes,
    clear_scene,
    curl_fingers,
    fix_lin_standing_waist,
    import_export_glb,
    lerp,
    load_image,
    make_camera,
    make_emissive_particle_mat,
    make_pbr_mat,
    make_soft_smoke_mat,
    make_terrazzo_mat,
    make_wall_plaster_dado_mat,
    pb_rot,
    pose_seated_legs,
    render_shot_output,
    setup_cinema_scene,
    smootherstep,
)

LOOKDEV_DIR = Path(r"d:\scare_game\art-source\opening_cinema\lookdev_v2")
if str(LOOKDEV_DIR) not in sys.path:
    sys.path.insert(0, str(LOOKDEV_DIR))
from set_common_and_frame01 import add_cylinder_between


# =============================================================================
# SHOT 01 (0.0–5.0s, 120f) — Rain-Lashed 7-Story Building 4 + Room 404 Fire!
# =============================================================================
def build_shot_01(mode: str, samples: int = 16) -> None:
    nf = 120
    clear_scene()
    setup_cinema_scene(nf, samples=samples, exposure=0.22, world_strength=0.10, vol_density=0.011, vol_color=(0.45, 0.58, 0.72), vol_end=44.0)

    wall_albedo = load_image(GAME_TEX_DIR / "wall_plaster_albedo.jpg", "sRGB")
    wall_norm = load_image(GAME_TEX_DIR / "wall_plaster_normal.jpg", "Non-Color")
    wall_rough = load_image(GAME_TEX_DIR / "wall_plaster_roughness.jpg", "Non-Color")

    concrete_mat = make_pbr_mat(
        "TenementConcrete",
        base_color=(0.16, 0.17, 0.15, 1.0),
        roughness=0.88,
        color_img=wall_albedo,
        rough_img=wall_rough,
        normal_img=wall_norm,
        bump_strength=0.85,
        uv_scale=(6.0, 5.0),
        color_mult=(0.30, 0.32, 0.28),
    )
    trim_concrete = make_pbr_mat("TrimConcrete", base_color=(0.08, 0.085, 0.078, 1.0), roughness=0.82)
    rust_iron = make_pbr_mat("RustyIron", base_color=(0.075, 0.048, 0.036, 1.0), roughness=0.68, metallic=0.65)
    brick_mat = make_pbr_mat("WetBrick", base_color=(0.095, 0.055, 0.042, 1.0), roughness=0.72)
    asphalt_mat = make_terrazzo_mat("WetAsphalt", uv_scale=(6.0, 10.0), wetness=0.78)
    win_dark = make_pbr_mat("WinDark", base_color=(0.012, 0.018, 0.024, 1.0), roughness=0.14, coat_weight=0.8)
    win_amber = make_pbr_mat("WinAmber", (1.0, 0.68, 0.32, 1.0), emissive_color=(1.0, 0.62, 0.24, 1.0), emissive_strength=5.2, roughness=0.25)
    win_fire = make_pbr_mat("WinFire", (1.0, 0.22, 0.04, 1.0), emissive_color=(1.0, 0.16, 0.03, 1.0), emissive_strength=9.5, roughness=0.2)
    lamp_bulb = make_pbr_mat("SodiumBulb", (1.0, 0.80, 0.42, 1.0), emissive_color=(1.0, 0.64, 0.22, 1.0), emissive_strength=16.0)

    add_plane("WetStreet", (0.0, 12.0, 0.0), (42.0, 42.0), asphalt_mat)
    add_box("SidewalkCurb", (0.0, 12.6, 0.08), (28.0, 2.2, 0.16), trim_concrete)

    bldg = bpy.data.objects.new("XingfuliBuilding4", None)
    bpy.context.scene.collection.objects.link(bldg)
    bldg.location = (-1.6, 17.5, 0.0)
    bldg.rotation_euler = (0.0, 0.0, math.radians(-22.0))

    b_w, b_d, floor_h, floors = 22.0, 9.5, 3.05, 7
    total_h = floor_h * floors
    add_box("BldgCore", (0.0, b_d * 0.5, total_h * 0.5), (b_w, b_d, total_h), concrete_mat, parent=bldg)
    add_box("RoofParapet", (0.0, 0.25, total_h + 0.55), (b_w + 0.3, 0.5, 1.1), trim_concrete, parent=bldg)
    add_box("RoofWaterTank", (-4.2, 2.6, total_h + 1.8), (3.8, 3.0, 2.6), trim_concrete, parent=bldg)
    add_cylinder("RoofAntenna", (4.5, 1.5, total_h + 2.4), 0.04, 4.8, rust_iron, parent=bldg)

    for fl in range(floors):
        fz = fl * floor_h
        add_box(f"Ledge_{fl}", (0.0, -0.14, fz + 0.12), (b_w + 0.2, 0.32, 0.22), trim_concrete, parent=bldg)
        for bay in range(6):
            bx = -8.6 + bay * 3.45
            if fl == 0 and bay == 2:
                add_box("UnitArch", (bx, -0.25, 1.35), (2.2, 0.65, 2.7), trim_concrete, parent=bldg)
                add_box("UnitAbyss", (bx, -0.05, 1.25), (1.7, 0.2, 2.45), win_dark, parent=bldg)
                sign_img = load_image(SET_TEX_DIR / "building_sign_4.png", "sRGB")
                add_plane("Sign4Plate", (bx + 1.65, -0.16, 2.35), (0.95, 0.42), make_pbr_mat("Sign4Mat", color_img=sign_img, roughness=0.45), parent=bldg, rot=(math.pi * 0.5, 0.0, 0.0))
                continue
            is_fire = (fl == 3 and bay == 2)
            is_amber = (fl == 1 and bay == 1) or (fl == 2 and bay == 4)
            w_mat = win_fire if is_fire else (win_amber if is_amber else win_dark)
            add_box(f"WinFrame_{fl}_{bay}", (bx, -0.08, fz + 1.55), (1.72, 0.22, 1.52), trim_concrete, parent=bldg)
            add_plane(f"WinGlass_{fl}_{bay}", (bx, -0.20, fz + 1.55), (1.52, 1.34), w_mat, parent=bldg, rot=(math.pi * 0.5, 0.0, 0.0))
            add_box(f"MullV_{fl}_{bay}", (bx, -0.22, fz + 1.55), (0.06, 0.04, 1.38), rust_iron, parent=bldg)
            add_box(f"MullH_{fl}_{bay}", (bx, -0.22, fz + 1.68), (1.54, 0.04, 0.06), rust_iron, parent=bldg)
            if fl >= 1 and bay in (1, 3, 5):
                add_box(f"BalcSlab_{fl}_{bay}", (bx, -0.62, fz + 0.14), (2.75, 1.25, 0.18), trim_concrete, parent=bldg)
                add_box(f"BalcTopRail_{fl}_{bay}", (bx, -1.18, fz + 1.08), (2.75, 0.06, 0.06), rust_iron, parent=bldg)
                for p in range(-4, 5):
                    add_box(f"BalcBar_{fl}_{bay}_{p}", (bx + p * 0.31, -1.18, fz + 0.62), (0.032, 0.032, 0.92), rust_iron, parent=bldg)

    add_box("NeighborLeft", (-17.5, 22.0, 10.0), (10.0, 14.0, 20.0), trim_concrete)
    add_box("NeighborRight", (16.5, 26.0, 9.0), (11.0, 12.0, 18.0), trim_concrete)

    for side, gx in [("L", -4.4), ("R", 4.6)]:
        add_box(f"GatePillar_{side}", (gx, 5.2, 1.35), (0.72, 0.72, 2.7), brick_mat, bevel=0.015)
        add_box(f"GateCap_{side}", (gx, 5.2, 2.76), (0.86, 0.86, 0.14), trim_concrete)
        wing = bpy.data.objects.new(f"GateWing_{side}", None)
        bpy.context.scene.collection.objects.link(wing)
        wing.location = (gx + (0.38 if side == "L" else -0.38), 5.2, 0.0)
        wing.rotation_euler = (0.0, 0.0, math.radians(-28.0 if side == "L" else 34.0))
        w_dir = 1.0 if side == "L" else -1.0
        for rz in (2.25, 1.15, 0.25):
            add_box(f"WingRail_{side}_{rz}", (w_dir * 1.05, 0.0, rz), (2.1, 0.06, 0.07), rust_iron, parent=wing)
        for k in range(11):
            add_box(f"WingBar_{side}_{k}", (w_dir * (0.1 + k * 0.19), 0.0, 1.25), (0.028, 0.028, 2.15), rust_iron, parent=wing)

    pole_x, pole_y = 3.8, 10.6
    add_cylinder("UtilityPole", (pole_x, pole_y, 4.4), 0.13, 8.8, trim_concrete, verts=12)
    add_cylinder_between("LampArm", Vector((pole_x, pole_y, 7.6)), Vector((pole_x - 1.45, pole_y - 0.35, 8.15)), 0.045, 0.032, rust_iron)
    add_box("LampHood", (pole_x - 1.55, pole_y - 0.38, 8.18), (0.55, 0.28, 0.16), rust_iron, bevel=0.01)
    add_plane("LampGlowFace", (pole_x - 1.55, pole_y - 0.38, 8.08), (0.44, 0.20), lamp_bulb, rot=(math.pi, 0.0, 0.0))

    wire_mat = make_pbr_mat("PowerWire", base_color=(0.015, 0.015, 0.018, 1.0), roughness=0.7)
    for wz, w_end_z in [(6.8, 8.4), (6.45, 7.95), (6.1, 7.5)]:
        pts = [Vector((-7.5 + t * 14.0, 7.2 + t * 3.6, wz + t * (w_end_z - wz) - math.sin(t * math.pi) * 0.72)) for t in np.linspace(0, 1, 9)]
        for a, b in zip(pts[:-1], pts[1:]):
            add_cylinder_between(f"Wire_{wz}_{a.x:.1f}", a, b, 0.014, 0.014, wire_mat, verts=6)

    bpy.context.view_layer.update()
    fire_world = bldg.matrix_world @ Vector((-1.7, -1.0, 10.7))

    add_light("SodiumCone", "SPOT", (pole_x - 1.55, pole_y - 0.38, 7.95), (1.0, 0.68, 0.26), 2400.0, target=(1.2, 8.2, 0.0), spot_deg=64.0, spot_blend=0.68, radius=0.18)
    add_light("SodiumHalo", "POINT", (pole_x - 1.55, pole_y - 0.38, 7.85), (1.0, 0.62, 0.20), 180.0, radius=0.35, shadow=False)
    fire_l = add_light("FireGlow404", "POINT", tuple(fire_world), (1.0, 0.16, 0.03), 1350.0, radius=0.65, shadow=False)
    moon_l = add_light("RainMoonRim", "SPOT", (-12.5, 1.0, 17.5), (0.30, 0.56, 0.88), 7200.0, target=(-1.2, 14.5, 5.2), spot_deg=76.0, spot_blend=0.72, radius=1.0)
    add_light("StreetSkim", "SPOT", (4.5, 14.0, 3.8), (0.42, 0.62, 0.85), 1100.0, target=(0.0, 5.0, 0.0), spot_deg=70.0, spot_blend=0.8, shadow=False)

    smoke_mat = make_soft_smoke_mat("FireSmokeExt", (0.28, 0.08, 0.04), opacity=0.28)
    smokes = []
    for i in range(4):
        sm = add_plane(f"ExtSmoke_{i}", (fire_world.x + (i - 1.5) * 0.7, fire_world.y - 0.7, fire_world.z + 1.0 + i * 0.9), (2.6 + i * 0.5, 2.2 + i * 0.4), smoke_mat, rot=(math.pi * 0.5, 0.0, math.radians(-18.0)))
        smokes.append(sm)

    # Animated 3D slanted pouring rain streaks (grouped into 3 falling banks for blazing-fast keyframing!)
    rain_mat = make_emissive_particle_mat("ExtRainMat", (0.72, 0.86, 1.0), strength=1.25, alpha=0.34)
    rng = np.random.default_rng(19990826)
    rain_banks = []
    for b_idx in range(3):
        bank = bpy.data.objects.new(f"RainBank_{b_idx}", None)
        bpy.context.scene.collection.objects.link(bank)
        for i in range(68):
            rx = float(rng.uniform(-7.5, 8.0))
            ry = float(rng.uniform(2.0, 14.5))
            rz = float(rng.uniform(0.0, 14.0))
            add_plane(f"R_{b_idx}_{i:02d}", (rx, ry, rz), (0.014, 0.68), rain_mat, parent=bank, rot=(math.pi * 0.5, math.radians(12.0), 0.0))
        rain_banks.append(bank)

    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        # Pulsing crimson Room 404 fire + distant lightning double-flash right before thunder (`1.1s`)!
        fire_l.data.energy = 1250.0 + 380.0 * math.sin(t * 7.5) + 220.0 * math.cos(t * 13.0)
        fire_l.data.keyframe_insert("energy", frame=f)
        lightning = 2.6 if (f in (22, 23, 26)) else (1.5 if f in (24, 27) else 1.0)
        moon_l.data.energy = 7200.0 * lightning
        moon_l.data.keyframe_insert("energy", frame=f)
        for i, sm in enumerate(smokes):
            cyc = (t * 0.22 + i * 0.25) % 1.0
            sm.location = (fire_world.x - 0.6 + cyc * 1.4, fire_world.y - 0.7, fire_world.z + 0.8 + cyc * 3.4)
            sm.keyframe_insert("location", frame=f)
        for b_idx, bank in enumerate(rain_banks):
            drop = ((t * 9.5 + b_idx * 4.5) % 12.0) - 4.0
            bank.location = (-drop * 0.21, 0.0, -drop)
            bank.keyframe_insert("location", frame=f)

    cam = make_camera("Cam01s", loc=(0.55, -2.10, 1.85), look=(-0.60, 14.5, 7.6), lens_mm=24.0, fstop=4.0, focus_dist=16.5)
    animate_camera_path(
        cam,
        nf,
        loc_fn=lambda t, u: (lerp(0.65, 0.15, u), lerp(-2.25, 0.85, u), lerp(1.78, 2.38, u)),
        look_fn=lambda t, u: (lerp(-0.55, -1.15, u), lerp(14.5, 16.0, u), lerp(7.2, 9.8, u)),
        focus_fn=lambda t, u, d: 16.0,
    )
    render_shot_output("shot_01", mode, preview_frame=60)


# =============================================================================
# SHOT 02 (5.0–10.0s, 120f) — Room 404: Lin Suqiu Wiping Red Lantern Radio!
# =============================================================================
def build_shot_02(mode: str, samples: int = 16) -> None:
    nf = 120
    clear_scene()
    setup_cinema_scene(nf, samples=samples, exposure=0.14, world_strength=0.04, vol_density=0.007, vol_color=(0.72, 0.78, 0.86), vol_end=9.0)

    wall_mat = make_wall_plaster_dado_mat("R404Wall", uv_scale=(3.2, 1.0), dado_height=0.40, lower_col=(0.08, 0.14, 0.10, 1.0), upper_col=(0.40, 0.35, 0.25, 1.0))
    floor_mat = make_terrazzo_mat("R404Floor", uv_scale=(2.0, 2.0), wetness=0.18)
    wood_mat = make_pbr_mat("R404Wood", base_color=(0.14, 0.082, 0.042, 1.0), roughness=0.72)
    iron_bed_mat = make_pbr_mat("IronBedGreen", base_color=(0.05, 0.11, 0.075, 1.0), roughness=0.65, metallic=0.55)
    quilt_mat = make_pbr_mat("QuiltCloth", base_color=(0.40, 0.32, 0.25, 1.0), roughness=0.95)
    curtain_mat = make_pbr_mat("CurtainCloth", base_color=(0.24, 0.21, 0.17, 1.0), roughness=0.94)
    win_night = make_pbr_mat("NightWin", base_color=(0.012, 0.028, 0.062, 1.0), emissive_color=(0.055, 0.13, 0.26, 1.0), emissive_strength=1.1, roughness=0.18)

    add_plane("R404_Floor", (0.0, 1.2, 0.0), (4.6, 4.6), floor_mat)
    add_plane("R404_Ceil", (0.0, 1.2, 2.85), (4.6, 4.6), make_pbr_mat("Ceil", (0.05, 0.05, 0.04, 1.0)), rot=(math.pi, 0, 0))
    add_plane("R404_BackWall", (0.0, 2.85, 1.425), (4.6, 2.85), wall_mat, rot=(math.pi * 0.5, 0, 0))
    add_plane("R404_LeftWall", (-2.1, 1.2, 1.425), (4.6, 2.85), wall_mat, rot=(math.pi * 0.5, 0, -math.pi * 0.5))
    add_plane("R404_RightWall", (2.1, 1.2, 1.425), (4.6, 2.85), wall_mat, rot=(math.pi * 0.5, 0, math.pi * 0.5))

    add_plane("WinPane", (-0.65, 2.82, 1.62), (1.18, 1.10), win_night, rot=(math.pi * 0.5, 0, 0))
    add_box("WinFrameTop", (-0.65, 2.78, 2.20), (1.32, 0.12, 0.08), wood_mat)
    add_box("WinFrameBot", (-0.65, 2.78, 1.04), (1.32, 0.14, 0.08), wood_mat)
    add_box("WinFrameL", (-1.27, 2.78, 1.62), (0.08, 0.12, 1.24), wood_mat)
    add_box("WinFrameR", (-0.03, 2.78, 1.62), (0.08, 0.12, 1.24), wood_mat)
    add_box("WinMullV", (-0.65, 2.76, 1.62), (0.045, 0.06, 1.12), wood_mat)
    add_box("WinMullH", (-0.65, 2.76, 1.62), (1.18, 0.06, 0.045), wood_mat)
    add_cylinder("CurtainRod", (-0.65, 2.66, 2.34), 0.012, 1.72, wood_mat, rot=(0, math.pi * 0.5, 0))
    for i in range(4):
        add_cylinder(f"CurtL_{i}", (-1.36 + i * 0.065, 2.66, 1.62), 0.038, 1.44, curtain_mat, verts=12)
        add_cylinder(f"CurtR_{i}", (-0.08 + i * 0.065, 2.66, 1.62), 0.038, 1.44, curtain_mat, verts=12)

    cal_img = load_image(SET_TEX_DIR / "calendar_1999.png", "sRGB")
    add_plane("WallCalendar", (1.06, 2.81, 1.56), (0.28, 0.42), make_pbr_mat("CalMat", color_img=cal_img, roughness=0.9), rot=(math.pi * 0.5, 0, 0))

    add_box("BedMattress", (-1.34, 1.55, 0.44), (1.02, 1.88, 0.16), quilt_mat, bevel=0.03)
    add_box("BedQuiltFold", (-1.34, 1.94, 0.58), (0.84, 0.54, 0.16), make_pbr_mat("FoldQuilt", (0.48, 0.34, 0.24, 1.0), 0.95), bevel=0.04)
    add_box("BedHeadRail", (-1.34, 2.48, 0.65), (1.06, 0.04, 1.12), iron_bed_mat)
    add_box("BedFootRail", (-1.34, 0.62, 0.45), (1.06, 0.04, 0.86), iron_bed_mat)
    build_red_shoes(loc=(-0.38, 1.04, 0.0), yaw_deg=-22.0, scale=1.18)

    add_box("RadioTableTop", (0.68, 1.18, 0.66), (0.78, 0.52, 0.042), wood_mat, bevel=0.005)
    for lx in (0.34, 1.02):
        for ly in (0.96, 1.40):
            add_box(f"TableLeg_{lx:.2f}_{ly:.2f}", (lx, ly, 0.32), (0.045, 0.045, 0.64), wood_mat)
    build_red_lantern_radio(loc=(0.64, 1.16, 0.682), yaw_deg=-36.0)
    cloth = add_box("WipeCloth", (0.46, 1.10, 0.976), (0.11, 0.09, 0.012), make_pbr_mat("ClothRag", (0.76, 0.72, 0.64, 1.0), 0.95), rot=(0, 0, math.radians(-24)), bevel=0.004)

    add_box("StoolTop", (0.06, 1.38, 0.39), (0.34, 0.34, 0.032), wood_mat, bevel=0.004)
    for sx in (-0.13, 0.13):
        for sy in (-0.13, 0.13):
            add_box(f"StoolLeg_{sx:.2f}_{sy:.2f}", (0.06 + sx, 1.38 + sy, 0.19), (0.035, 0.035, 0.38), wood_mat)

    holder, arm, _ = append_mpfb_rig(RIGS_DIR / "lin_suqiu_hi.blend", "LinSuqiu", is_lin_seated=True)
    holder.location = (0.06, 1.36, -0.16)
    holder.rotation_euler = (0.0, 0.0, math.radians(34.0))
    pose_seated_legs(arm)
    pb_rot(arm, "spine03", (6.0, 0.0, 4.0))
    pb_rot(arm, "spine01", (6.0, 0.0, 6.0))
    pb_rot(arm, "neck01", (5.0, 0.0, 8.0))
    pb_rot(arm, "head", (6.0, -2.0, 10.0))
    bpy.context.view_layer.update()

    tgt_l = attach_wrist_ik(arm, "L", Vector((0.38, 1.10, 0.96)), wrist_deg=(12, 10, -18))
    attach_wrist_ik(arm, "R", Vector((0.02, 1.04, 0.71)), wrist_deg=(10, -8, 12))
    curl_fingers(arm, "L", {1: (22, 16, 10), 2: (28, 22, 14), 3: (30, 24, 14), 4: (32, 26, 16), 5: (34, 26, 16)})
    curl_fingers(arm, "R", {1: (18, 12, 8), 2: (24, 18, 12), 3: (26, 20, 14), 4: (28, 22, 14), 5: (30, 22, 16)})

    animate_breathing_and_speech(arm, nf, base_spine03_deg=(6.0, 0.0, 4.0), base_head_deg=(6.0, -2.0, 10.0), breath_amp=1.1, breath_hz=0.25, head_sway_deg=(1.4, 1.0, 2.2))

    # Gentle circular wiping motion of Lin Suqiu's left hand & cloth across the wooden Red Lantern radio top!
    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        wx = math.sin(t * 1.6) * 0.075
        wy = math.cos(t * 1.6) * 0.032
        tgt_l.location = Vector((0.40 + wx, 1.10 + wy, 0.962))
        tgt_l.keyframe_insert("location", frame=f)
        cloth.location = Vector((0.48 + wx * 1.08, 1.11 + wy, 0.976))
        cloth.keyframe_insert("location", frame=f)

    add_light("R404_WarmKey", "SPOT", (0.52, 0.55, 2.25), (1.0, 0.72, 0.36), 110.0, target=(0.10, 1.24, 1.00), spot_deg=66.0, spot_blend=0.70, radius=0.18)
    rad_l = add_light("R404_RadioWarm", "POINT", (0.50, 0.90, 0.84), (1.0, 0.58, 0.20), 3.6, radius=0.22, shadow=False)
    add_light("R404_WindowSoftFill", "AREA", (-0.65, 2.38, 1.62), (0.28, 0.54, 0.92), 34.0, target=(0.06, 1.30, 1.02), size_xy=(1.55, 1.30), shadow=False)
    add_light("R404_WindowRim", "SPOT", (-0.85, 2.35, 1.85), (0.34, 0.62, 0.96), 46.0, target=(0.06, 1.36, 1.15), spot_deg=60.0, spot_blend=0.85, radius=0.45, shadow=False)
    add_light("R404_ShoePool", "SPOT", (-0.18, 0.35, 1.35), (1.0, 0.72, 0.42), 54.0, target=(-0.38, 1.04, 0.04), spot_deg=34.0, spot_blend=0.75, shadow=False)
    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        rad_l.data.energy = 3.5 + 0.45 * math.sin(t * 9.0)
        rad_l.data.keyframe_insert("energy", frame=f)

    cam = make_camera("Cam02s", loc=(-0.26, -1.16, 1.06), look=(0.04, 1.20, 0.68), lens_mm=30.0, fstop=3.2, focus_dist=2.36)
    animate_camera_path(
        cam,
        nf,
        loc_fn=lambda t, u: (lerp(-0.26, -0.08, u), lerp(-1.18, -0.68, u), lerp(1.04, 1.12, u)),
        look_fn=lambda t, u: (lerp(0.02, 0.14, u), lerp(1.18, 1.24, u), lerp(0.64, 0.88, u)),
        focus_fn=lambda t, u, d: d * 0.96,
    )
    render_shot_output("shot_02", mode, preview_frame=55)


# =============================================================================
# SHOT 03 (10.0–14.0s, 96f) — Electrical Utility Shaft: Electric Arc (`10.15s`) -> Fire!
# =============================================================================
def build_shot_03(mode: str, samples: int = 16) -> None:
    nf = 96
    clear_scene()
    setup_cinema_scene(nf, samples=samples, exposure=0.18, world_strength=0.015, vol_density=0.042, vol_color=(0.68, 0.56, 0.46), vol_end=7.0)

    wall_mat = make_wall_plaster_dado_mat("ShaftConcrete", uv_scale=(2.2, 2.2), dado_height=0.35, lower_col=(0.05, 0.06, 0.055, 1.0), upper_col=(0.14, 0.13, 0.11, 1.0))
    rust_pipe = make_pbr_mat("ShaftRustPipe", (0.11, 0.065, 0.045, 1.0), roughness=0.58, metallic=0.72)
    copper_mat = make_pbr_mat("BypassCopper", (0.72, 0.34, 0.14, 1.0), roughness=0.32, metallic=0.92)
    char_wood = make_pbr_mat("ShaftTimber", (0.045, 0.032, 0.020, 1.0), roughness=0.94)

    # Tight claustrophobic damp concrete electrical utility shaft (`1.6m × 1.4m × 3.2m`)
    add_plane("ShaftBack", (0.0, 1.85, 1.4), (2.0, 3.2), wall_mat, rot=(math.pi * 0.5, 0, 0))
    add_plane("ShaftL", (-0.85, 1.1, 1.4), (2.2, 3.2), wall_mat, rot=(math.pi * 0.5, 0, -math.pi * 0.5))
    add_plane("ShaftR", (0.85, 1.1, 1.4), (2.2, 3.2), wall_mat, rot=(math.pi * 0.5, 0, math.pi * 0.5))
    add_box("TimberCross1", (0.0, 1.72, 1.05), (1.68, 0.12, 0.14), char_wood, bevel=0.005)
    add_box("TimberCross2", (0.0, 1.72, 1.82), (1.68, 0.12, 0.14), char_wood, bevel=0.005)

    # Real weathered 90s meter/breaker boxes + vertical rusted steel conduit risers!
    import_export_glb(EXPORTS_DIR / "prop_meterbox_90s.glb", "ShaftMeterBox", loc=(-0.22, 1.74, 1.24), rot_deg=(0, 0, 180), scale=(0.82, 0.82, 0.82))
    import_export_glb(EXPORTS_DIR / "prop_breaker_90s.glb", "ShaftBreaker", loc=(0.36, 1.74, 1.28), rot_deg=(0, 0, 180), scale=(0.82, 0.82, 0.82))
    for px in (-0.64, -0.52, 0.56, 0.66):
        add_cylinder(f"Conduit_{px:.2f}", (px, 1.70, 1.40), 0.026, 3.0, rust_pipe, verts=12)

    # Illegal tangled exposed copper bypass wires bridging meter box -> breaker!
    rng = np.random.default_rng(4040303)
    for w_idx in range(9):
        p0 = Vector((-0.10 + rng.uniform(-0.12, 0.12), 1.60, 1.20 + rng.uniform(-0.22, 0.25)))
        p1 = Vector((0.12 + rng.uniform(-0.08, 0.08), 1.50, 1.28 + rng.uniform(-0.18, 0.18)))
        p2 = Vector((0.30 + rng.uniform(-0.10, 0.10), 1.62, 1.22 + rng.uniform(-0.22, 0.25)))
        add_cylinder_between(f"CopperA_{w_idx}", p0, p1, 0.005, 0.005, copper_mat, verts=8)
        add_cylinder_between(f"CopperB_{w_idx}", p1, p2, 0.005, 0.005, copper_mat, verts=8)

    # Blinding electric arc spark burst (`t = 0.15..1.4s`, EXACT `10.15s`!) + surging crimson fire glow (`t = 0.9..4.0s`)!
    arc_mat = make_emissive_particle_mat("ArcSpark", (0.55, 0.90, 1.0), strength=24.0, alpha=0.95)
    ember_mat = make_emissive_particle_mat("ShaftEmber", (1.0, 0.42, 0.08), strength=14.0, alpha=0.88)
    sparks = []
    for i in range(44):
        sp = add_plane(f"Spark_{i:02d}", (0.10, 1.48, 1.28), (0.012, 0.065), arc_mat if i < 20 else ember_mat, rot=(math.pi * 0.5, float(rng.uniform(-0.8, 0.8)), 0))
        vel = Vector((float(rng.uniform(-0.9, 0.9)), float(rng.uniform(-0.6, 0.1)), float(rng.uniform(-0.3, 1.4))))
        sparks.append((sp, vel, i < 20, float(rng.uniform(0.0, 0.6))))

    fire_haze_mat = make_soft_smoke_mat("ShaftFireHaze", (1.0, 0.22, 0.03), opacity=0.58)
    smoke_mat = make_soft_smoke_mat("ShaftSootSmoke", (0.12, 0.04, 0.02), opacity=0.52)
    flames = [add_plane(f"Flame_{i}", (0.05 + (i - 1.5) * 0.22, 1.45, 0.95 + i * 0.24), (0.85, 1.15), fire_haze_mat, rot=(math.pi * 0.5, 0, 0)) for i in range(4)]
    smokes = [add_plane(f"SSmoke_{i}", ((i - 1.5) * 0.28, 1.32, 1.45 + i * 0.22), (1.2, 1.0), smoke_mat, rot=(math.pi * 0.5, 0, 0)) for i in range(4)]

    arc_light = add_light("ArcFlashCyan", "POINT", (0.10, 1.42, 1.28), (0.42, 0.86, 1.0), 0.0, radius=0.06)
    fire_light = add_light("ShaftFireLight", "POINT", (0.08, 1.36, 1.22), (1.0, 0.22, 0.04), 18.0, radius=0.22)
    add_light("ShaftDimKey", "SPOT", (-0.35, 0.20, 2.2), (0.55, 0.52, 0.44), 38.0, target=(0.06, 1.68, 1.26), spot_deg=60.0, spot_blend=0.75, shadow=False)

    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        # Blinding electric arc jolt at EXACT t=0.15s (`10.15s`) + violent crackling bursts through t=1.2s!
        arc_e = 0.0
        if 0.12 <= t <= 1.25:
            burst = 1.0 if (f in (4, 5, 6, 10, 11, 16, 22, 23, 28)) else (0.35 if f % 3 == 0 else 0.05)
            arc_e = 620.0 * burst * (1.0 - 0.55 * smootherstep(0.6, 1.25, t))
        arc_light.data.energy = arc_e
        arc_light.data.keyframe_insert("energy", frame=f)

        # Surging crimson fire roar igniting at t=0.85..1.1s (`10.85..11.1s`) -> raging inferno!
        ign = smootherstep(0.70, 1.45, t)
        fire_light.data.energy = 18.0 + ign * (440.0 + 140.0 * math.sin(t * 14.0) + 90.0 * math.cos(t * 21.0))
        fire_light.data.keyframe_insert("energy", frame=f)

        for sp, vel, is_arc, ph in sparks:
            if is_arc:
                dt = max(0.0, t - 0.12 - ph * 0.5)
                vis = 1.0 if (0.12 <= t <= 1.45 and dt < 0.55) else 0.0
                sp.location = Vector((0.10, 1.48, 1.28)) + vel * dt + Vector((0.0, 0.0, -2.2 * dt * dt))
                sp.scale = (vis, vis, vis)
            else:
                dt = ((t + ph * 2.0) % 1.1)
                vis = ign
                sp.location = Vector((0.08 + vel.x * 0.25, 1.44 + vel.y * 0.2, 0.85 + dt * 1.35))
                sp.scale = (vis, vis, vis)
            sp.keyframe_insert("location", frame=f)
            sp.keyframe_insert("scale", frame=f)

        for i, fl in enumerate(flames):
            sc = ign * (0.75 + 0.35 * math.sin(t * 11.0 + i * 1.7))
            fl.location = (0.04 + (i - 1.5) * 0.18 + math.sin(t * 8.0 + i) * 0.06, 1.42, 0.85 + ((t * 0.8 + i * 0.25) % 0.85))
            fl.scale = (sc, sc, 1.0)
            fl.keyframe_insert("location", frame=f)
            fl.keyframe_insert("scale", frame=f)
        for i, sm in enumerate(smokes):
            sm.location = ((i - 1.5) * 0.25, 1.26, 1.10 + ((t * 0.55 + i * 0.25) % 1.2))
            sm.keyframe_insert("location", frame=f)

    cam = make_camera("Cam03s", loc=(-0.12, 0.12, 1.26), look=(0.08, 1.66, 1.28), lens_mm=32.0, fstop=2.8, focus_dist=1.55)
    animate_camera_path(
        cam,
        nf,
        loc_fn=lambda t, u: (
            lerp(-0.14, 0.04, u) + (math.sin(t * 52.0) * 0.045 * max(0.0, 1.0 - abs(t - 0.30) * 2.5)),
            lerp(0.10, 0.52, u),
            1.26 + (math.cos(t * 48.0) * 0.035 * max(0.0, 1.0 - abs(t - 0.30) * 2.5)),
        ),
        look_fn=lambda t, u: (0.08, 1.66, lerp(1.26, 1.34, u)),
        roll_fn=lambda t, u: lerp(-2.0, 4.5, u) + math.sin(t * 36.0) * 2.2 * max(0.0, 1.0 - abs(t - 0.30) * 2.2),
        focus_fn=lambda t, u, d: d * 0.95,
    )
    render_shot_output("shot_03", mode, preview_frame=34)


# =============================================================================
# SHOT 04 (14.0–19.5s, 132f) — Firelit Smoke Corridor: Lin Suqiu Pounding Iron Door!
# =============================================================================
def build_shot_04(mode: str, samples: int = 16) -> None:
    nf = 132
    clear_scene()
    setup_cinema_scene(nf, samples=samples, exposure=0.16, world_strength=0.02, vol_density=0.034, vol_color=(0.76, 0.24, 0.10), vol_end=12.0)

    wall_mat = make_wall_plaster_dado_mat("CorrWall", uv_scale=(5.0, 1.0), dado_height=0.42, lower_col=(0.055, 0.14, 0.095, 1.0), upper_col=(0.34, 0.29, 0.21, 1.0))
    floor_mat = make_terrazzo_mat("CorrFloor", uv_scale=(1.8, 7.0), wetness=0.48)
    ceil_mat = make_pbr_mat("CorrCeil", (0.04, 0.042, 0.038, 1.0), 0.94)
    brass_mat = make_pbr_mat("PeepBrass", (0.82, 0.64, 0.26, 1.0), roughness=0.25, metallic=0.90)
    eye_glint = make_pbr_mat("PeepEye", (1.0, 0.94, 0.82, 1.0), emissive_color=(1.0, 0.84, 0.56, 1.0), emissive_strength=5.5)

    add_plane("C_Floor", (0.0, 5.0, 0.0), (2.5, 13.0), floor_mat)
    add_plane("C_Ceil", (0.0, 5.0, 2.85), (2.5, 13.0), ceil_mat, rot=(math.pi, 0, 0))
    add_plane("C_WallL", (-1.25, 5.0, 1.425), (13.0, 2.85), wall_mat, rot=(math.pi * 0.5, 0, -math.pi * 0.5))
    add_plane("C_WallR", (1.25, 5.0, 1.425), (13.0, 2.85), wall_mat, rot=(math.pi * 0.5, 0, math.pi * 0.5))
    add_plane("C_WallEnd", (0.0, 11.4, 1.425), (2.5, 2.85), wall_mat, rot=(math.pi * 0.5, 0, 0))
    for by in (1.5, 4.5, 7.5, 10.5):
        add_box(f"C_Beam_{by}", (0.0, by, 2.72), (2.5, 0.24, 0.26), ceil_mat)

    import_export_glb(EXPORTS_DIR / "prop_door_iron.glb", "ResIronDoor", loc=(1.19, 2.60, 0.0), rot_deg=(0, 0, -90), scale=(0.92, 0.92, 0.92))
    add_cylinder("PeepRing", (1.125, 2.52, 1.46), 0.024, 0.026, brass_mat, rot=(0.0, math.pi * 0.5, 0.0), verts=18)
    add_cylinder("PeepGlass", (1.114, 2.52, 1.46), 0.014, 0.006, eye_glint, rot=(0.0, math.pi * 0.5, 0.0), verts=14)
    add_decal("Door404Num", DECALS_DIR / "doorplate_404.png", (-1.22, 5.8, 1.85), (math.pi * 0.5, 0, -math.pi * 0.5), (0.34, 0.17))

    char_mat = make_pbr_mat("CharredWood", (0.025, 0.015, 0.012, 1.0), 0.96)
    add_box("Door404JambF", (-1.20, 5.55, 1.08), (0.12, 0.14, 2.16), char_mat)
    add_box("Door404JambB", (-1.20, 6.75, 1.08), (0.12, 0.14, 2.16), char_mat)
    add_box("Door404Lintel", (-1.20, 6.15, 2.18), (0.14, 1.34, 0.14), char_mat)

    smoke_mat = make_soft_smoke_mat("FireSmokeCorr", (0.14, 0.04, 0.02), opacity=0.45)
    smokes = [add_plane(f"Smoke_{i}", (-0.36 + (i % 2) * 0.52, 3.8 + i * 0.86, 1.72 + (i % 3) * 0.32), (2.2, 1.6), smoke_mat, rot=(math.pi * 0.5, 0, 0)) for i in range(7)]
    fire_smoke = make_soft_smoke_mat("FireFlameHaze", (1.0, 0.22, 0.03), opacity=0.46)
    for i, (fx, fy, fz, sc) in enumerate([(-1.05, 6.1, 0.75, 1.4), (-0.85, 6.9, 1.25, 1.9), (-0.65, 7.8, 0.95, 2.1)]):
        add_plane(f"FireHaze_{i}", (fx, fy, fz), (sc, sc * 1.15), fire_smoke, rot=(math.pi * 0.5, 0, 0))

    ember_mat = make_emissive_particle_mat("CorrEmbers", (1.0, 0.44, 0.10), strength=10.0, alpha=0.82)
    rng = np.random.default_rng(40403)
    emb_bank = bpy.data.objects.new("EmberBank", None)
    bpy.context.scene.collection.objects.link(emb_bank)
    for i in range(55):
        add_plane(f"Emb_{i:02d}", (float(rng.uniform(-1.1, 1.1)), float(rng.uniform(1.2, 7.2)), float(rng.uniform(0.2, 2.4))), (0.011, 0.026), ember_mat, parent=emb_bank, rot=(math.pi * 0.5, float(rng.uniform(-0.4, 0.4)), 0))

    holder, arm, lin_objs = append_mpfb_rig(RIGS_DIR / "lin_suqiu_hi.blend", "LinSuqiuFire")
    fix_lin_standing_waist(lin_objs)
    holder.location = (0.72, 2.66, 0.0)
    holder.rotation_euler = (0.0, 0.0, math.radians(78.0))
    pb_rot(arm, "spine03", (10.0, 0.0, -6.0))
    pb_rot(arm, "spine01", (8.0, 0.0, -6.0))
    pb_rot(arm, "neck01", (-10.0, 0.0, -8.0))
    pb_rot(arm, "head", (-10.0, -6.0, -14.0))
    pb_rot(arm, "jaw", (5.5, 0.0, 0.0))
    pb_rot(arm, "upperleg01.R", (-14.0, 0.0, 0.0))
    pb_rot(arm, "lowerleg01.R", (18.0, 0.0, 0.0))
    pb_rot(arm, "upperleg01.L", (12.0, 0.0, 0.0))
    bpy.context.view_layer.update()

    tgt_l = attach_wrist_ik(arm, "L", Vector((1.07, 2.74, 1.34)), wrist_deg=(0, 0, 0))
    tgt_r = attach_wrist_ik(arm, "R", Vector((1.07, 2.46, 1.14)), wrist_deg=(0, 0, 0))
    fist = {1: (48, 42, 30), 2: (78, 86, 62), 3: (82, 88, 65), 4: (82, 88, 65), 5: (82, 88, 65)}
    curl_fingers(arm, "L", fist)
    curl_fingers(arm, "R", fist)

    fire_k = add_light("FireInfernoKey", "SPOT", (-1.12, 6.25, 1.25), (1.0, 0.22, 0.04), 1550.0, target=(0.86, 2.68, 1.18), spot_deg=86.0, spot_blend=0.65, radius=0.35)
    add_light("FireFloorGlow", "AREA", (-1.08, 6.50, 0.72), (1.0, 0.26, 0.05), 460.0, target=(0.65, 4.40, 0.90), size_xy=(1.4, 1.2))
    add_light("PeepholeRim", "SPOT", (0.15, 1.35, 2.05), (0.95, 0.74, 0.44), 105.0, target=(1.02, 2.55, 1.36), spot_deg=48.0, spot_blend=0.72, shadow=False)

    # Frantic rhythmic door-pounding animation synced to `14.2s+` metal door pounding + coughing heaves!
    pb_sp = arm.pose.bones.get("spine03")
    pb_hd = arm.pose.bones.get("head")
    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        # Alternating urgent fists slamming the iron door (~2.6 hits/sec)
        p_l = max(0.0, math.sin(t * 2.6 * math.pi)) ** 2
        p_r = max(0.0, math.sin(t * 2.6 * math.pi + math.pi * 0.85)) ** 2
        tgt_l.location = Vector((1.09 - 0.13 * (1.0 - p_l), 2.74, 1.34 + 0.04 * (1.0 - p_l)))
        tgt_r.location = Vector((1.09 - 0.14 * (1.0 - p_r), 2.46, 1.14 + 0.04 * (1.0 - p_r)))
        tgt_l.keyframe_insert("location", frame=f)
        tgt_r.keyframe_insert("location", frame=f)
        if pb_sp:
            pb_sp.rotation_euler = (math.radians(10.0 + 4.0 * (p_l + p_r) * 0.5), 0.0, math.radians(-6.0 + 3.0 * (p_l - p_r)))
            pb_sp.keyframe_insert("rotation_euler", frame=f)
        if pb_hd:
            pb_hd.rotation_euler = (math.radians(-10.0 + math.sin(t * 3.8) * 3.0), math.radians(-6.0), math.radians(-14.0 + math.sin(t * 1.4) * 5.0))
            pb_hd.keyframe_insert("rotation_euler", frame=f)
        fire_k.data.energy = 1450.0 + 380.0 * math.sin(t * 11.0) + 210.0 * math.cos(t * 19.0)
        fire_k.data.keyframe_insert("energy", frame=f)
        emb_bank.location = (math.sin(t * 2.1) * 0.12, -t * 0.35, (t * 0.25) % 0.8)
        emb_bank.keyframe_insert("location", frame=f)
        for i, sm in enumerate(smokes):
            sm.location = (-0.36 + (i % 2) * 0.52 + math.sin(t * 0.9 + i) * 0.18, 3.8 + i * 0.86 - t * 0.14, 1.72 + (i % 3) * 0.32)
            sm.keyframe_insert("location", frame=f)

    cam = make_camera("Cam04s", loc=(-0.40, 0.22, 1.34), look=(0.46, 3.10, 1.20), lens_mm=30.0, roll_deg=-7.5, fstop=2.8, focus_dist=2.45)
    animate_camera_path(
        cam,
        nf,
        loc_fn=lambda t, u: (lerp(-0.42, -0.18, u) + math.sin(t * 4.5) * 0.018, lerp(0.18, 0.88, u), lerp(1.34, 1.38, u) + math.cos(t * 5.2) * 0.015),
        look_fn=lambda t, u: (lerp(0.42, 0.78, u), lerp(3.25, 2.66, u), lerp(1.18, 1.36, u)),
        roll_fn=lambda t, u: lerp(-6.5, -9.5, u) + math.sin(t * 3.2) * 1.0,
        focus_fn=lambda t, u, d: d * 0.92,
    )
    render_shot_output("shot_04", mode, preview_frame=64)


# =============================================================================
# SHOT 05 (19.5–23.5s, 96f) — Tabletop Fire Report (`线路老化`) & Singed Cordon Tape!
# =============================================================================
def build_shot_05(mode: str, samples: int = 16) -> None:
    nf = 96
    clear_scene()
    setup_cinema_scene(nf, samples=samples, exposure=0.16, world_strength=0.02, vol_density=0.014, vol_color=(0.76, 0.68, 0.56), vol_end=6.0)

    from set_common_and_frame01 import DESK_TEX_DIR
    wood_alb = load_image(DESK_TEX_DIR / "wood_desk_albedo.png", "sRGB")
    wood_rgh = load_image(DESK_TEX_DIR / "wood_desk_rough.png", "Non-Color")
    desk_mat = make_pbr_mat("RepDesk", color_img=wood_alb, rough_img=wood_rgh, roughness=0.84, specular_ior=0.16)
    add_box("RepTable", (0.0, 0.0, -0.03), (2.2, 1.4, 0.06), desk_mat)

    # 1999 Typewritten Fire Investigation Report (`火调报告` stamped starkly `线路老化`)
    rep_img = load_image(SET_TEX_DIR / "fire_report_1999.png", "sRGB")
    rep_mat = make_pbr_mat("FireReportMat", color_img=rep_img, roughness=0.92, specular_ior=0.05)
    add_box("ReportStack", (0.04, 0.02, 0.004), (0.31, 0.41, 0.008), make_pbr_mat("StackEdge", (0.68, 0.64, 0.54, 1.0)), rot=(0, 0, math.radians(-5.0)))
    add_plane("ReportTop", (0.04, 0.02, 0.009), (0.30, 0.40), rep_mat, rot=(0, 0, math.radians(-5.0)))

    # Singed draped yellow-black cordon tape (`火场警戒`) crossing upper-left corner of desk & report!
    tape_img = load_image(SET_TEX_DIR / "cordon_tape_1999.png", "sRGB")
    tape_mat = make_pbr_mat("CordonTapeMat", color_img=tape_img, roughness=0.68)
    # Build gently undulating 3D ribbon strip across left/top edge of table
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=24, y_subdivisions=2, size=1.0, location=(-0.18, 0.16, 0.015), rotation=(0.0, 0.0, math.radians(-28.0)))
    tape = bpy.context.active_object
    tape.scale = (0.88, 0.075, 1.0)
    bpy.ops.object.transform_apply(scale=True)
    for v in tape.data.vertices:
        v.co.z += 0.006 * (0.5 + 0.5 * math.sin(v.co.x * 16.0))
    tape.data.update()
    tape.data.materials.append(tape_mat)
    bpy.ops.object.shade_smooth()

    # Brass official ink stamp & red stamp pad beside report
    add_cylinder("RedInkPad", (0.30, 0.14, 0.012), 0.044, 0.022, make_pbr_mat("PadRed", (0.52, 0.07, 0.05, 1.0), 0.45))
    add_cylinder("StampHandle", (0.28, -0.04, 0.036), 0.016, 0.070, make_pbr_mat("StampWood", (0.18, 0.09, 0.04, 1.0), 0.55), rot=(math.radians(82), 0, math.radians(32)))

    # Drifting gray ash flakes floating slowly across the warm tungsten cone
    ash_mat = make_emissive_particle_mat("AshFlake", (0.68, 0.64, 0.58), strength=1.4, alpha=0.55)
    rng = np.random.default_rng(50505)
    ashes = []
    for i in range(28):
        ax, ay, az = float(rng.uniform(-0.45, 0.45)), float(rng.uniform(-0.35, 0.35)), float(rng.uniform(0.05, 0.55))
        af = add_plane(f"Ash_{i:02d}", (ax, ay, az), (0.008, 0.011), ash_mat, rot=(float(rng.uniform(0, 3)), float(rng.uniform(0, 3)), 0))
        ashes.append((af, ax, ay, az, float(rng.uniform(0.6, 1.4))))
    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        for i, (af, ax, ay, az0, spd) in enumerate(ashes):
            z = ((az0 - t * 0.075 * spd) % 0.52) + 0.02
            af.location = (ax + math.sin(t * 1.5 + i) * 0.03, ay + math.cos(t * 1.2 + i) * 0.02, z)
            af.keyframe_insert("location", frame=f)

    key_l = add_light("ReportTungsten", "SPOT", (-0.32, -0.22, 0.92), (1.0, 0.74, 0.38), 32.0, target=(0.04, 0.0, 0.01), spot_deg=56.0, spot_blend=0.72, radius=0.14)
    add_light("ReportCoolRim", "AREA", (0.55, 0.55, 0.65), (0.32, 0.48, 0.64), 12.0, target=(0.0, 0.0, 0.01), size_xy=(0.8, 0.6), shadow=False)
    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        key_l.data.energy = 32.0 * (1.0 + 0.05 * math.sin(t * 17.0))
        key_l.data.keyframe_insert("energy", frame=f)

    # Slow dramatic glide from singed cordon tape & top header DOWN onto stark red stamp `线路老化`!
    cam = make_camera("Cam05s", loc=(-0.10, -0.36, 0.54), look=(-0.02, 0.10, 0.01), lens_mm=42.0, fstop=2.4, focus_dist=0.68)
    animate_camera_path(
        cam,
        nf,
        loc_fn=lambda t, u: (lerp(-0.14, 0.04, u), lerp(-0.34, -0.26, u), lerp(0.56, 0.36, u)),
        look_fn=lambda t, u: (lerp(-0.04, 0.06, u), lerp(0.12, -0.07, u), 0.01),
        roll_fn=lambda t, u: lerp(-4.0, 2.0, u),
        focus_fn=lambda t, u, d: d,
    )
    render_shot_output("shot_05", mode, preview_frame=62)


# =============================================================================
# SHOT 06 (23.5–28.0s, 108f) — Midnight Corridor: `404` Door & Self-Spinning Meter!
# =============================================================================
def build_shot_06(mode: str, samples: int = 16) -> None:
    nf = 108
    clear_scene()
    setup_cinema_scene(nf, samples=samples, exposure=0.18, world_strength=0.015, vol_density=0.024, vol_color=(0.85, 0.72, 0.42), vol_end=11.0)

    wall_mat = make_wall_plaster_dado_mat("S06Wall", uv_scale=(4.5, 1.0), dado_height=0.42, lower_col=(0.045, 0.13, 0.085, 1.0), upper_col=(0.28, 0.24, 0.18, 1.0))
    floor_mat = make_terrazzo_mat("S06Floor", uv_scale=(1.6, 5.5), wetness=0.35)
    ceil_mat = make_pbr_mat("S06Ceil", (0.03, 0.035, 0.03, 1.0), 0.94)

    add_plane("Floor", (0.0, 3.0, 0.0), (2.4, 10.0), floor_mat)
    add_plane("Ceil", (0.0, 3.0, 2.75), (2.4, 10.0), ceil_mat, rot=(math.pi, 0, 0))
    add_plane("WallL", (-1.2, 3.0, 1.375), (10.0, 2.75), wall_mat, rot=(math.pi * 0.5, 0, -math.pi * 0.5))
    add_plane("WallR", (1.2, 3.0, 1.375), (10.0, 2.75), wall_mat, rot=(math.pi * 0.5, 0, math.pi * 0.5))
    add_plane("WallEnd", (0.0, 7.6, 1.375), (2.4, 2.75), wall_mat, rot=(math.pi * 0.5, 0, 0))

    # Real weathered `prop_door_iron.glb` (`404`) + enamel doorplate `404` + hero 1999 Mechanical Electric Meter beside it!
    import_export_glb(EXPORTS_DIR / "prop_door_iron.glb", "Door404Sealed", loc=(-0.38, 3.85, 0.0), rot_deg=(0, 0, 0), scale=(0.90, 0.90, 0.90))
    add_decal("Plate404", DECALS_DIR / "doorplate_404.png", (-0.38, 3.70, 1.88), (math.pi * 0.5, 0, 0), (0.34, 0.17))
    seal_img = load_image(SET_TEX_DIR / "door_seal_strip.png", "sRGB")
    add_plane("Door404Seal", (-0.38, 3.70, 1.34), (0.50, 0.11), make_pbr_mat("Seal404", color_img=seal_img, roughness=0.92), rot=(math.pi * 0.5, math.radians(-10.0), 0))

    # Hero 1999 Mechanical Electric Meter Box (`x=0.52, y=3.74, z=1.42`) with REAL SPINNING ALUMINUM DISC & PULSING RED LED!
    import_export_glb(EXPORTS_DIR / "prop_meterbox_90s.glb", "MeterBox404", loc=(0.56, 3.78, 1.38), rot_deg=(0, 0, 180), scale=(0.76, 0.76, 0.76))
    m_root = bpy.data.objects.new("HeroMeterUnit", None)
    bpy.context.scene.collection.objects.link(m_root)
    m_root.location = (0.56, 3.64, 1.44)
    bakelite = make_pbr_mat("MeterBakelite", (0.03, 0.032, 0.034, 1.0), roughness=0.36)
    alum_disc = make_pbr_mat("MeterAlumDisc", (0.72, 0.74, 0.76, 1.0), roughness=0.28, metallic=0.90)
    red_mark = make_pbr_mat("MeterRedMark", (0.92, 0.08, 0.05, 1.0), emissive_color=(0.95, 0.10, 0.06, 1.0), emissive_strength=2.5)
    led_mat = make_pbr_mat("MeterRedLed", (1.0, 0.10, 0.06, 1.0), emissive_color=(1.0, 0.08, 0.04, 1.0), emissive_strength=24.0)
    add_box("MeterCase", (0.0, 0.0, 0.0), (0.24, 0.12, 0.30), bakelite, parent=m_root, bevel=0.006)
    add_box("MeterWindowBack", (0.0, -0.052, 0.01), (0.18, 0.02, 0.16), make_pbr_mat("MeterFace", (0.12, 0.13, 0.11, 1.0), 0.7), parent=m_root)
    # Spinning horizontal aluminum wheel + visible red revolution stripe!
    disc_pivot = bpy.data.objects.new("MeterDiscPivot", None)
    bpy.context.scene.collection.objects.link(disc_pivot)
    disc_pivot.parent = m_root
    disc_pivot.location = (0.0, -0.064, -0.015)
    add_cylinder("AlumDisc", (0.0, 0.0, 0.0), 0.072, 0.005, alum_disc, parent=disc_pivot, verts=28)
    add_box("RedTickStripe", (0.0, -0.072, 0.0), (0.018, 0.006, 0.007), red_mark, parent=disc_pivot)
    # Pulsing red pulse LED on upper-right of meter face
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.007, location=(0.065, -0.066, 0.072))
    led = bpy.context.active_object
    led.data.materials.append(led_mat)
    led.parent = m_root

    # Sickly overhead caged corridor bulb micro-flickering!
    bulb_mat = make_pbr_mat("SicklyBulb", (1.0, 0.78, 0.36, 1.0), emissive_color=(1.0, 0.72, 0.28, 1.0), emissive_strength=14.0)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.045, location=(0.0, 2.9, 2.66))
    bpy.context.active_object.data.materials.append(bulb_mat)
    bulb_l = add_light("SicklyCorrBulb", "POINT", (0.0, 2.9, 2.52), (1.0, 0.72, 0.30), 68.0, radius=0.14)
    led_l = add_light("MeterLedPulse", "POINT", (0.62, 3.50, 1.51), (1.0, 0.10, 0.05), 3.5, radius=0.04, shadow=False)

    for f in range(1, nf + 1):
        t = (f - 1) / float(FPS)
        # Aluminum disc spins eerily at ~1.6 revolutions/sec!
        disc_pivot.rotation_euler = (0.0, 0.0, t * 2.0 * math.pi * 1.65)
        disc_pivot.keyframe_insert("rotation_euler", frame=f)
        flick = 68.0 * (0.45 if f in (28, 29, 71, 73, 94) else (1.0 + 0.06 * math.sin(t * 21.0)))
        bulb_l.data.energy = flick
        bulb_l.data.keyframe_insert("energy", frame=f)
        led_l.data.energy = 1.2 + 5.5 * (0.5 + 0.5 * math.sin(t * 2.0 * math.pi * 1.65)) ** 4
        led_l.data.keyframe_insert("energy", frame=f)

    # Slow eerie creep push-in from full corridor + 404 door onto the self-spinning meter disc!
    cam = make_camera("Cam06s", loc=(-0.10, 1.25, 1.52), look=(0.08, 3.72, 1.50), lens_mm=34.0, fstop=2.8, focus_dist=2.45)
    animate_camera_path(
        cam,
        nf,
        loc_fn=lambda t, u: (lerp(-0.14, 0.36, smootherstep(0.0, 4.5, t)), lerp(1.15, 2.76, smootherstep(0.0, 4.5, t)), lerp(1.52, 1.46, u)),
        look_fn=lambda t, u: (lerp(-0.04, 0.52, smootherstep(0.2, 4.5, t)), 3.68, lerp(1.56, 1.44, u)),
        focus_fn=lambda t, u, d: d * 0.97,
    )
    render_shot_output("shot_06", mode, preview_frame=68)


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--mode", choices=["preview", "render"], default="preview")
    p.add_argument("--shots", default="1-6")
    p.add_argument("--samples", type=int, default=16)
    args = p.parse_args(argv)

    wanted = set()
    for part in args.shots.split(","):
        if "-" in part:
            a, b = part.split("-", 1)
            wanted.update(range(int(a), int(b) + 1))
        else:
            wanted.add(int(part))

    jobs = {1: build_shot_01, 2: build_shot_02, 3: build_shot_03, 4: build_shot_04, 5: build_shot_05, 6: build_shot_06}
    for s in sorted(wanted):
        if s in jobs:
            jobs[s](args.mode, samples=args.samples)


if __name__ == "__main__":
    main()

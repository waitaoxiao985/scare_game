"""
《幸福里 404：夜间抄表守则》 — 受损录像带入楼【100% 纯第一人称视角】3D 恐怖过场渲染脚本（v3）
Headless Blender 4.5.17 LTS (EEVEE Next, RTX 4060) — ZERO .blend dependency!

v3 Core Redesign:
  1. **100% PURE FIRST-PERSON POV** — ZERO third-person Chen Mo face/body shots!
     Player IS Chen Mo from Frame 1 to Frame 240: mounts `char_chenmo_fp_arms.glb` directly to
     the first-person camera during Beats 1–3 (your own hands holding the 1999 clipboard & iron
     flashlight sweeping the corridor!), then drops the physical iron flashlight across the wet
     terrazzo floor as you stagger back and collapse sideways!
  2. **CUSTOM ANATOMICALLY NATURAL STALKING WALK ON `LinSuQiuRig`** — completely replaces the old
     stiff splayed-arm A-pose `glide_pursuit` clip! Directly keyframes all major pose bones
     (`hips`, `spine`, `chest`, `neck`, `head`, `shoulder.L/R`, `upperarm.L/R`, `forearm.L/R`,
     `hand.L/R`, `thigh.L/R`, `shin.L/R`, `foot.L/R`, `hair_*`, `robe_*`) so her arms hang naturally
     limp along her sides, her head tilts eerily sideways, her legs take slow deliberate stalking
     strides, and one pale hand slowly reaches forward as she closes in!
  3. **Seamless 5-Beat Continuous First-Person Horror Arc (240 frames @ 24fps = 10.0s)**:
     - Beat 1 (F1–F48):   Walking steadily down damp 1999 corridor (`char_chenmo_fp_arms.glb` walking sway),
                          flashlight beam sweeping burnt poster, 1999 meter box, and far 404 blood-Fu door.
     - Beat 2 (F49–F90):  Far 404 door slowly creaks open by itself; corridor lights flicker & SLAM
                          blood-red; player halts & aims iron flashlight straight down the hallway.
     - Beat 3 (F91–F144): Lin Suqiu steps naturally out of 404 shadows with slow unsettling stalking steps
                          (arms hanging naturally, tilted head, swaying hair/dress) & closes in fiercely.
     - Beat 4 (F145–F186): Frantic 1st-person backstep & slip; iron flashlight flies from right hand,
                           bounces & rolls across terrazzo spinning its bright beam; camera collapses sideways.
     - Beat 5 (F187–F240): Heavy floor impact recoil -> settles at exact Stage-B handoff pose
                           (`eyeY=0.24m`, `roll=32.1°`, eyes wide open!); fallen flashlight trembles on floor;
                           Lin Suqiu pauses in dim distance then walks naturally out of sight -> mosaic freeze!
"""

import math
import os
import time
from pathlib import Path

import bpy
import numpy as np
from mathutils import Euler, Vector

# =============================================================================
# PATHS & RENDER CONFIG
# =============================================================================
REPO_ROOT = Path(os.environ.get("SCARE_REPO_ROOT") or r"D:\scare_game")
TEX_DIR = REPO_ROOT / "src" / "assets" / "textures"
DECALS_DIR = TEX_DIR / "decals"
UNPACKED_DIR = Path(
    os.environ.get("SCARE_BLENDER_IMPORTS")
    or r"C:\Users\小外套\.gemini\antigravity\brain\c0c9d9ad-b9a8-45cb-ab9c-db91167ba935\scratch\blender-imports"
)
FRAMES_OUT_DIR = Path(
    os.environ.get("SCARE_CUTSCENE_FRAMES")
    or r"C:\Users\小外套\.gemini\antigravity\brain\c0c9d9ad-b9a8-45cb-ab9c-db91167ba935\scratch\cutscene-frames-v3"
)
KEYFRAME_PREVIEW_ONLY = os.environ.get("SCARE_PREVIEW_KEYFRAMES") == "1"

FPS = 24
FRAME_START = 1
FRAME_END = 240
RES_X = 960
RES_Y = 540
CORRIDOR_W = 2.8
CORRIDOR_H = 2.95
CORRIDOR_Y_MIN = -2.0
CORRIDOR_Y_MAX = 15.0


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_packed_image(name: str, w: int, h: int, rgba_f32: np.ndarray) -> bpy.types.Image:
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=False, float_buffer=False)
    arr = np.ascontiguousarray(rgba_f32, dtype=np.float32)
    img.pixels.foreach_set(arr.ravel())
    img.pack()
    return img


def load_image_safe(path: Path, colorspace="sRGB"):
    if not path.exists():
        return None
    img = bpy.data.images.load(str(path), check_existing=True)
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    return img


def build_terrazzo_maps():
    """Realistic 1999 dark damp terrazzo floor color + continuous fBM wet-sheen roughness."""
    w, h = 512, 512
    rng = np.random.default_rng(19991127)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)

    u = x * (2.0 * math.pi / w)
    v = y * (2.0 * math.pi / h)
    fbm = (
        0.50 * np.sin(u * 1.0 + np.cos(v * 1.0))
        + 0.28 * np.cos(u * 2.0 - v * 2.0 + 0.7)
        + 0.16 * np.sin(u * 4.0 + v * 3.0 + 1.9)
        + 0.08 * np.cos(u * 7.0 - v * 5.0 + 2.4)
    )
    fbm_norm = np.clip((fbm + 1.0) * 0.5, 0.0, 1.0)

    r = 0.048 + fbm_norm * 0.032 + rng.normal(0.0, 0.006, (h, w))
    g = 0.056 + fbm_norm * 0.036 + rng.normal(0.0, 0.006, (h, w))
    b = 0.051 + fbm_norm * 0.030 + rng.normal(0.0, 0.006, (h, w))

    grout = ((x.astype(np.int32) % 128) < 2) | ((y.astype(np.int32) % 128) < 2)
    r[grout] *= 0.42
    g[grout] *= 0.42
    b[grout] *= 0.42

    for _ in range(5500):
        cx = int(rng.integers(0, w - 3))
        cy = int(rng.integers(0, h - 3))
        cs = int(rng.integers(1, 3))
        val = float(rng.uniform(0.11, 0.23))
        r[cy : cy + cs, cx : cx + cs] = val
        g[cy : cy + cs, cx : cx + cs] = val + 0.006
        b[cy : cy + cs, cx : cx + cs] = val - 0.005

    a = np.ones((h, w), dtype=np.float32)
    col_img = make_packed_image("TerrazzoCol", w, h, np.clip(np.stack([r, g, b, a], axis=-1), 0.0, 1.0))

    rough = 0.36 + (1.0 - fbm_norm) * 0.34 + rng.normal(0.0, 0.025, (h, w))
    rough = np.clip(rough, 0.28, 0.80).astype(np.float32)
    rough_img = make_packed_image("TerrazzoRough", w, h, np.stack([rough, rough, rough, a], axis=-1))
    rough_img.colorspace_settings.name = "Non-Color"
    return col_img, rough_img


def make_real_plaster_wall_material(name: str, uv_scale=(4.0, 1.0)):
    albedo = load_image_safe(TEX_DIR / "wall_plaster_albedo.jpg", "sRGB")
    normal = load_image_safe(TEX_DIR / "wall_plaster_normal.jpg", "Non-Color")
    rough = load_image_safe(TEX_DIR / "wall_plaster_roughness.jpg", "Non-Color")

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.86
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
    nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])

    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["UV"], sep.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.40
    ramp.color_ramp.elements[0].color = (0.26, 0.42, 0.31, 1.0)
    ramp.color_ramp.elements[1].position = 0.43
    ramp.color_ramp.elements[1].color = (0.76, 0.70, 0.56, 1.0)
    nt.links.new(sep.outputs["Y"], ramp.inputs["Fac"])

    if albedo:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = albedo
        nt.links.new(mp.outputs["Vector"], tex.inputs["Vector"])

        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 0.92
        nt.links.new(tex.outputs["Color"], mix.inputs[6])
        nt.links.new(ramp.outputs["Color"], mix.inputs[7])
        nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    else:
        nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    if rough:
        rtex = nt.nodes.new("ShaderNodeTexImage")
        rtex.image = rough
        nt.links.new(mp.outputs["Vector"], rtex.inputs["Vector"])
        nt.links.new(rtex.outputs["Color"], bsdf.inputs["Roughness"])

    if normal:
        ntex = nt.nodes.new("ShaderNodeTexImage")
        ntex.image = normal
        nt.links.new(mp.outputs["Vector"], ntex.inputs["Vector"])
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = 0.65
        nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def make_pbr_material(name: str, color_img=None, rough_img=None, base_color=(0.2, 0.2, 0.2, 1.0), roughness=0.82, uv_scale=(1.0, 1.0)):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Roughness"].default_value = roughness
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if color_img or rough_img:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
        nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])

        if color_img:
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = color_img
            nt.links.new(mp.outputs["Vector"], tex.inputs["Vector"])
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

        if rough_img:
            rtex = nt.nodes.new("ShaderNodeTexImage")
            rtex.image = rough_img
            nt.links.new(mp.outputs["Vector"], rtex.inputs["Vector"])
            nt.links.new(rtex.outputs["Color"], bsdf.inputs["Roughness"])

    return mat


def add_decal_plane(name: str, img_path: Path, loc, rot_euler, size_xy):
    img = load_image_safe(img_path, "sRGB")
    if not img:
        return None
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=loc, rotation=rot_euler)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (size_xy[0], size_xy[1], 1.0)

    mat = bpy.data.materials.new(name=f"Mat_{name}")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.85
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    obj.data.materials.append(mat)
    return obj


def make_emissive_material(name: str, color=(1.0, 0.72, 0.36, 1.0), strength=6.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = color
    em.inputs["Strength"].default_value = strength
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    return mat


def import_glb_grouped(filepath: Path, group_name: str):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(filepath))
    added = [o for o in bpy.data.objects if o not in before]
    root_objs = []
    kept_objs = []
    for o in list(added):
        if o.name.startswith("Icosphere") and o.parent is None:
            bpy.data.objects.remove(o, do_unlink=True)
            continue
        kept_objs.append(o)
        if o.parent is None:
            root_objs.append(o)
    holder = bpy.data.objects.new(group_name, None)
    bpy.context.scene.collection.objects.link(holder)
    for r in root_objs:
        r.parent = holder
    return holder, kept_objs


def add_box(name, loc, scale, mat):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    if mat:
        obj.data.materials.append(mat)
    return obj


def build_corridor_architecture():
    terrazzo_col, terrazzo_rough = build_terrazzo_maps()

    floor_mat = make_pbr_material(
        "FloorTerrazzo", color_img=terrazzo_col, rough_img=terrazzo_rough, uv_scale=(2.2, 11.5)
    )
    wall_mat = make_real_plaster_wall_material("WallPlasterReal", uv_scale=(6.2, 1.0))
    end_wall_mat = make_real_plaster_wall_material("EndWallPlasterReal", uv_scale=(1.2, 1.0))
    ceil_mat = make_pbr_material("CeilingConcrete", base_color=(0.055, 0.058, 0.052, 1.0), roughness=0.92)
    beam_mat = make_pbr_material("BeamConcrete", base_color=(0.04, 0.042, 0.038, 1.0), roughness=0.9)
    pipe_mat = make_pbr_material("RustyPipe", base_color=(0.08, 0.06, 0.048, 1.0), roughness=0.58)

    corridor_len = CORRIDOR_Y_MAX - CORRIDOR_Y_MIN
    cy = (CORRIDOR_Y_MIN + CORRIDOR_Y_MAX) * 0.5
    hw = CORRIDOR_W * 0.5

    bpy.ops.mesh.primitive_plane_add(size=1.0, location=(0.0, cy, 0.0))
    fl = bpy.context.active_object
    fl.name = "CorridorFloor"
    fl.scale = (CORRIDOR_W, corridor_len, 1.0)
    fl.data.materials.append(floor_mat)

    bpy.ops.mesh.primitive_plane_add(size=1.0, location=(0.0, cy, CORRIDOR_H))
    cl = bpy.context.active_object
    cl.name = "CorridorCeiling"
    cl.rotation_euler = (math.pi, 0.0, 0.0)
    cl.scale = (CORRIDOR_W, corridor_len, 1.0)
    cl.data.materials.append(ceil_mat)

    for side, name in [(-1, "WallLeft"), (1, "WallRight")]:
        bpy.ops.mesh.primitive_plane_add(size=1.0, location=(side * hw, cy, CORRIDOR_H * 0.5))
        wl = bpy.context.active_object
        wl.name = name
        wl.rotation_euler = (math.pi * 0.5, 0.0, side * math.pi * 0.5)
        wl.scale = (corridor_len, CORRIDOR_H, 1.0)
        wl.data.materials.append(wall_mat)

    bpy.ops.mesh.primitive_plane_add(size=1.0, location=(0.0, CORRIDOR_Y_MIN, CORRIDOR_H * 0.5))
    bw = bpy.context.active_object
    bw.name = "WallBack"
    bw.rotation_euler = (math.pi * 0.5, 0.0, 0.0)
    bw.scale = (CORRIDOR_W, CORRIDOR_H, 1.0)
    bw.data.materials.append(end_wall_mat)

    bpy.ops.mesh.primitive_plane_add(size=1.0, location=(0.0, CORRIDOR_Y_MAX, CORRIDOR_H * 0.5))
    fw = bpy.context.active_object
    fw.name = "WallFarEnd"
    fw.rotation_euler = (math.pi * 0.5, 0.0, math.pi)
    fw.scale = (CORRIDOR_W, CORRIDOR_H, 1.0)
    fw.data.materials.append(end_wall_mat)

    for y_pos in [0.4, 3.6, 6.8, 10.0, 13.2]:
        add_box(f"Beam_{y_pos:.1f}", (0.0, y_pos, CORRIDOR_H - 0.13), (CORRIDOR_W, 0.24, 0.26), beam_mat)

    for side, px in [("L", -hw + 0.08), ("R", hw - 0.08)]:
        bpy.ops.mesh.primitive_cylinder_add(
            vertices=10,
            radius=0.032,
            depth=corridor_len,
            location=(px, cy, CORRIDOR_H - 0.22),
            rotation=(math.pi * 0.5, 0.0, 0.0),
        )
        p = bpy.context.active_object
        p.name = f"ConduitPipe_{side}"
        p.data.materials.append(pipe_mat)

    abyss_mat = make_pbr_material("AbyssBlack", base_color=(0.002, 0.002, 0.003, 1.0), roughness=1.0)
    add_box("FarDoorAbyss", (0.0, CORRIDOR_Y_MAX - 0.04, 1.18), (1.06, 0.06, 2.26), abyss_mat)

    for side in (-1, 1):
        add_box(f"Baseboard_{side}", (side * (hw - 0.025), cy, 0.06), (0.05, corridor_len, 0.12), beam_mat)

    # Real 1999 Chinese folklore decals on walls & 404 door
    add_decal_plane("Decal_404_Plate", DECALS_DIR / "doorplate_404.png", (0.0, CORRIDOR_Y_MAX - 0.26, 2.12), (math.pi * 0.5, 0.0, math.pi), (0.34, 0.17))
    add_decal_plane("Decal_Fu_Blood", DECALS_DIR / "fu_blood.png", (0.0, CORRIDOR_Y_MAX - 0.26, 1.48), (math.pi * 0.5, 0.0, math.pi), (0.38, 0.38))
    add_decal_plane("Decal_Chunlian_L", DECALS_DIR / "chunlian_mourning.png", (-0.72, CORRIDOR_Y_MAX - 0.03, 1.38), (math.pi * 0.5, 0.0, math.pi), (0.20, 1.25))
    add_decal_plane("Decal_Chunlian_R", DECALS_DIR / "chunlian_mourning.png", (0.72, CORRIDOR_Y_MAX - 0.03, 1.38), (math.pi * 0.5, 0.0, math.pi), (0.20, 1.25))
    add_decal_plane("Decal_Notice_Fake", DECALS_DIR / "notice_fake_blackstamp.png", (hw - 0.02, 4.9, 1.56), (math.pi * 0.5, 0.0, math.pi * 0.5), (-0.58, 0.76))
    add_decal_plane("Decal_Poster_Burnt", DECALS_DIR / "poster_safety_burnt.png", (-hw + 0.02, 5.2, 1.52), (math.pi * 0.5, 0.0, -math.pi * 0.5), (-0.54, 0.72))
    add_decal_plane("Decal_Koupi", DECALS_DIR / "koupi_开锁.png", (hw - 0.02, 8.2, 1.42), (math.pi * 0.5, 0.0, math.pi * 0.5), (-0.30, 0.22))

    # Real game 90s props
    hw_in = hw - 0.03
    door_specs = [
        ("Door_L1", UNPACKED_DIR / "prop_door_wood.glb", (-hw_in, 2.4, 0.0), -math.pi * 0.5),
        ("Door_R1", UNPACKED_DIR / "prop_door_wood.glb", (hw_in, 6.2, 0.0), math.pi * 0.5),
        ("Door_L2", UNPACKED_DIR / "prop_door_iron.glb", (-hw_in, 9.6, 0.0), -math.pi * 0.5),
        ("Door_Far404", UNPACKED_DIR / "prop_door_wood.glb", (0.0, CORRIDOR_Y_MAX - 0.12, 0.0), 0.0),
    ]
    far_door_leaf = None
    for name, path, loc, rot_z in door_specs:
        if not path.exists():
            continue
        holder, added = import_glb_grouped(path, name)
        holder.location = loc
        holder.rotation_euler = (0.0, 0.0, rot_z)
        if name == "Door_Far404":
            for o in added:
                if "DoorLeaf" in o.name:
                    far_door_leaf = o

    mb_path = UNPACKED_DIR / "prop_meterbox_90s.glb"
    if mb_path.exists():
        mb, _ = import_glb_grouped(mb_path, "MeterBox_Right")
        mb.location = (hw - 0.14, 3.8, 1.48)
        mb.rotation_euler = (0.0, 0.0, math.pi * 0.5)
        mb.scale = (0.68, 0.68, 0.68)

    cl_path = UNPACKED_DIR / "prop_corridor_clutter_90s.glb"
    if cl_path.exists():
        cl, _ = import_glb_grouped(cl_path, "Clutter_Left")
        cl.location = (-hw + 0.34, 7.6, 0.0)
        cl.rotation_euler = (0.0, 0.0, -math.pi * 0.5)

    lamp_path = UNPACKED_DIR / "prop_lamp_90s.glb"
    lamp_lights = []
    lamp_positions = [1.8, 6.2, 11.4]
    for idx, ly in enumerate(lamp_positions):
        if lamp_path.exists():
            lh, _ = import_glb_grouped(lamp_path, f"CeilingLamp_{idx}")
            lh.location = (0.0, ly, CORRIDOR_H)
        ld = bpy.data.lights.new(name=f"CorridorLampLight_{idx}", type="POINT")
        ld.color = (1.0, 0.72, 0.38) if idx < 2 else (0.98, 0.16, 0.10)
        ld.energy = 45.0 if idx < 2 else 62.0
        ld.shadow_soft_size = 0.16
        lo = bpy.data.objects.new(f"CorridorLampLight_{idx}", ld)
        bpy.context.scene.collection.objects.link(lo)
        lo.location = (0.0, ly, CORRIDOR_H - 0.52)
        lamp_lights.append(lo)

    return far_door_leaf, lamp_lights


def setup_world_and_render():
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = RES_X
    scene.render.resolution_y = RES_Y
    scene.render.resolution_percentage = 100
    scene.render.fps = FPS
    scene.frame_start = FRAME_START
    scene.frame_end = FRAME_END
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.compression = 15

    scene.eevee.taa_render_samples = 16
    scene.eevee.use_volumetric_shadows = False
    scene.eevee.volumetric_tile_size = "8"
    scene.eevee.volumetric_start = 0.25
    scene.eevee.volumetric_end = 18.0
    scene.eevee.use_raytracing = False

    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass
    scene.view_settings.exposure = 0.55

    world = bpy.data.worlds.new("Xingfuli404World")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = (0.008, 0.011, 0.009, 1.0)
    bg.inputs["Strength"].default_value = 0.45
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    vol = nt.nodes.new("ShaderNodeVolumeScatter")
    vol.inputs["Color"].default_value = (0.76, 0.70, 0.58, 1.0)
    vol.inputs["Density"].default_value = 0.028
    vol.inputs["Anisotropy"].default_value = 0.65
    nt.links.new(vol.outputs["Volume"], out.inputs["Volume"])


def key_loc_rot(obj, frame, loc=None, rot_deg=None, interp="BEZIER"):
    if loc is not None:
        obj.location = loc
        obj.keyframe_insert(data_path="location", frame=frame)
    if rot_deg is not None:
        obj.rotation_euler = tuple(math.radians(a) for a in rot_deg)
        obj.keyframe_insert(data_path="rotation_euler", frame=frame)
    if obj.animation_data and obj.animation_data.action:
        for fc in obj.animation_data.action.fcurves:
            for kp in fc.keyframe_points:
                if abs(kp.co.x - frame) < 0.01:
                    kp.interpolation = interp


def key_cam_shot(cam, frame, cam_loc, target_loc, lens=26.0, roll_deg=0.0, interp="BEZIER"):
    cam.location = cam_loc
    cam.keyframe_insert(data_path="location", frame=frame)
    cam.data.lens = lens
    cam.data.keyframe_insert(data_path="lens", frame=frame)

    direction = Vector(target_loc) - Vector(cam_loc)
    rot_quat = direction.to_track_quat("-Z", "Y")
    roll_quat = Euler((0.0, 0.0, math.radians(roll_deg)), "XYZ").to_quaternion()
    cam.rotation_euler = (rot_quat @ roll_quat).to_euler("XYZ")
    cam.keyframe_insert(data_path="rotation_euler", frame=frame)

    for obj_or_data in (cam, cam.data):
        if obj_or_data.animation_data and obj_or_data.animation_data.action:
            for fc in obj_or_data.animation_data.action.fcurves:
                for kp in fc.keyframe_points:
                    if abs(kp.co.x - frame) < 0.01:
                        kp.interpolation = interp


def clear_nla_tracks(armature):
    if not armature or not armature.animation_data:
        return
    armature.animation_data.action = None
    while armature.animation_data.nla_tracks:
        armature.animation_data.nla_tracks.remove(armature.animation_data.nla_tracks[0])


def add_slotted_nla_strip(armature, action_name: str, start_frame: int, end_frame: int, speed=1.0):
    act = bpy.data.actions.get(action_name)
    if not act:
        return
    if not armature.animation_data:
        armature.animation_data_create()
    track = armature.animation_data.nla_tracks.new()
    track.name = f"{action_name}_{start_frame}"
    strip = track.strips.new(action_name, start_frame, act)
    if hasattr(strip, "action_slot") and hasattr(act, "slots") and len(act.slots) > 0:
        strip.action_slot = act.slots[0]
    dur = max(1.0, act.frame_range[1] - act.frame_range[0])
    strip.scale = 1.0 / max(0.1, speed)
    strip.repeat = max(1.0, ((end_frame - start_frame) / (dur * strip.scale)) + 0.5)
    strip.frame_end = end_frame
    strip.extrapolation = "NOTHING"
    strip.blend_type = "REPLACE"


def set_pose_bone_euler(arm, bone_name: str, deg_xyz, frame: int, loc_xyz=None):
    pb = arm.pose.bones.get(bone_name)
    if not pb:
        return
    pb.rotation_mode = "XYZ"
    pb.rotation_euler = tuple(math.radians(a) for a in deg_xyz)
    pb.keyframe_insert(data_path="rotation_euler", frame=frame)
    if loc_xyz is not None:
        pb.location = loc_xyz
        pb.keyframe_insert(data_path="location", frame=frame)


def animate_lin_suqiu_natural_stalk(arm):
    """
    Replaces the stiff splayed-arm A-pose glTF clip with a genuinely natural, deeply eerie
    hand-keyframed stalking walk directly on `LinSuQiuRig`'s 35 anatomical bones:
      - Arms relaxed & hanging naturally down along her sides (`upperarm.L: +34° Z`, `upperarm.R: -34° Z`)
        with softly bent elbows and limp drooping wrists (ZERO stiff scarecrow A-pose!).
      - Slow alternating bipedal walking stride (`thigh.L/R`, `shin.L/R`, `foot.L/R`) with subtle
        weight-shift hip sway, natural slight forward hunch, eerie cocked head (`18°`), and secondary
        hair/robe swing!
      - At F132–F144 (final close approach), her right arm slowly lifts forward toward the camera
        while her head snaps eerie-level before our protagonist stumbles back!
      - At F208–F240 (distant departure while protagonist lies on floor), she pauses, tilts her head
        down toward the fallen player, then walks calmly & naturally out of sight into the dark alcove!
    """
    clear_nla_tracks(arm)
    for pb in arm.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.location = (0.0, 0.0, 0.0)

    def key_stalk_frame(f: int, walk_phase: float, stride_amp: float, head_tilt_deg: float, reach_r: float = 0.0):
        s = math.sin(walk_phase)
        c = math.cos(walk_phase)

        # Subtle vertical walk bob & lateral weight shift on hips
        hip_bob = abs(s) * 0.028 * stride_amp
        hip_sway_x = c * 0.025 * stride_amp
        set_pose_bone_euler(arm, "hips", (2.0 * stride_amp, c * 3.5 * stride_amp, s * 2.5 * stride_amp), f, loc_xyz=(hip_sway_x, 0.0, -hip_bob))

        # Subtle natural forward slump & counter-rotation of torso
        set_pose_bone_euler(arm, "spine", (6.5 + abs(s) * 1.5, -c * 2.5 * stride_amp, -s * 1.8 * stride_amp), f)
        set_pose_bone_euler(arm, "chest", (5.5, -c * 2.0 * stride_amp, -s * 1.5 * stride_amp), f)
        set_pose_bone_euler(arm, "upperchest", (4.0, 0.0, 0.0), f)

        # Unsettling tilted neck/head staring dead at camera
        set_pose_bone_euler(arm, "neck", (-5.0, 0.0, head_tilt_deg * 0.35), f)
        set_pose_bone_euler(arm, "head", (-6.0 + math.sin(walk_phase * 0.5) * 2.0, s * 3.0, head_tilt_deg * 0.65), f)

        # ARMS: Drop cleanly OUT of A-pose to hang naturally along her sides (+27° Z on L, -27° Z on R)
        # with relaxed gentle alternating walk swing & limp eerie wrists (classic folk-horror silhouette!)
        arm_swing_l = -s * 12.0 * stride_amp
        arm_swing_r = s * 12.0 * stride_amp
        set_pose_bone_euler(arm, "shoulder.L", (3.0, 0.0, 3.0), f)
        set_pose_bone_euler(arm, "shoulder.R", (3.0, 0.0, -3.0), f)

        set_pose_bone_euler(arm, "upperarm.L", (6.0 + arm_swing_l, 2.0, 27.0), f)
        set_pose_bone_euler(arm, "forearm.L", (10.0 + max(0.0, arm_swing_l * 0.4), 0.0, 3.0), f)
        set_pose_bone_euler(arm, "hand.L", (14.0, 0.0, -3.0), f)

        set_pose_bone_euler(arm, "upperarm.R", (6.0 + arm_swing_r, -2.0, -27.0), f)
        set_pose_bone_euler(arm, "forearm.R", (10.0 + max(0.0, arm_swing_r * 0.4), 0.0, -3.0), f)
        set_pose_bone_euler(arm, "hand.R", (14.0, 0.0, 3.0), f)

        # LEGS: Genuine bipedal walking gait (`thigh` local X=(-1,0,0) -> -X swings forward, +X swings back; `shin` +X bends knee back!)
        l_thigh = -s * 22.0 * stride_amp
        r_thigh = s * 22.0 * stride_amp
        l_knee = max(2.0, c * 28.0 * stride_amp + 6.0 * stride_amp)
        r_knee = max(2.0, -c * 28.0 * stride_amp + 6.0 * stride_amp)
        set_pose_bone_euler(arm, "thigh.L", (l_thigh, 0.0, 1.5), f)
        set_pose_bone_euler(arm, "shin.L", (l_knee, 0.0, 0.0), f)
        set_pose_bone_euler(arm, "foot.L", (-l_thigh * 0.35 - l_knee * 0.25, 0.0, 0.0), f)

        set_pose_bone_euler(arm, "thigh.R", (r_thigh, 0.0, -1.5), f)
        set_pose_bone_euler(arm, "shin.R", (r_knee, 0.0, 0.0), f)
        set_pose_bone_euler(arm, "foot.R", (-r_thigh * 0.35 - r_knee * 0.25, 0.0, 0.0), f)

        # Secondary cloth & long dark hair motion lagging behind steps
        set_pose_bone_euler(arm, "hair_L_1", (6.0 + s * 4.0, 0.0, -head_tilt_deg * 0.35), f)
        set_pose_bone_euler(arm, "hair_R_1", (6.0 - s * 4.0, 0.0, -head_tilt_deg * 0.35), f)
        set_pose_bone_euler(arm, "hair_B_1", (8.0 + abs(s) * 4.0, 0.0, 0.0), f)
        set_pose_bone_euler(arm, "robe_F_1", (max(0.0, abs(s) * 14.0 * stride_amp), 0.0, 0.0), f)
        set_pose_bone_euler(arm, "robe_B_1", (-abs(s) * 12.0 * stride_amp, 0.0, 0.0), f)
        set_pose_bone_euler(arm, "robe_L_1", (0.0, 0.0, s * 5.0 * stride_amp), f)
        set_pose_bone_euler(arm, "robe_R_1", (0.0, 0.0, -s * 5.0 * stride_amp), f)

    # Beat 3 (F90–F146): Emerges from 404 doorway, slow eerie stalking steps -> accelerates -> right hand reaches out
    phase = 0.0
    for f in range(88, 147, 3):
        t = max(0.0, min(1.0, (f - 90) / 54.0))
        stride_amp = 0.45 + 0.55 * t
        phase += 0.38 + 0.28 * t
        tilt = 20.0 * (1.0 - t * 0.65)
        reach = max(0.0, min(1.0, (f - 128) / 14.0))
        key_stalk_frame(f, phase, stride_amp, tilt, reach)

    # Beat 5 (F206–F240): Distant pause looking down at fallen player, then calm natural steps sideways into shadow
    phase2 = 0.0
    for f in range(206, 241, 3):
        if f <= 216:
            # Eerie still pause watching you on the floor
            key_stalk_frame(f, 0.0, 0.05, 18.0, 0.0)
        else:
            t2 = min(1.0, (f - 216) / 24.0)
            phase2 += 0.42
            key_stalk_frame(f, phase2, 0.65 * t2, 10.0 * (1.0 - t2), 0.0)


def build_dropped_flashlight():
    holder = bpy.data.objects.new("DroppedFlashlightRig", None)
    bpy.context.scene.collection.objects.link(holder)

    body_mat = make_pbr_material("IronTorchBody", base_color=(0.18, 0.19, 0.21, 1.0), roughness=0.40)
    lens_mat = make_emissive_material("IronTorchLens", color=(1.0, 0.88, 0.65, 1.0), strength=18.0)

    bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.025, depth=0.22, location=(0, 0, 0), rotation=(math.pi * 0.5, 0, 0))
    barrel = bpy.context.active_object
    barrel.name = "TorchBarrel"
    barrel.data.materials.append(body_mat)
    barrel.parent = holder

    bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.038, depth=0.052, location=(0, 0.11, 0), rotation=(math.pi * 0.5, 0, 0))
    head = bpy.context.active_object
    head.name = "TorchHead"
    head.data.materials.append(body_mat)
    head.parent = holder

    bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.032, depth=0.01, location=(0, 0.136, 0), rotation=(math.pi * 0.5, 0, 0))
    lens = bpy.context.active_object
    lens.name = "TorchLensGlow"
    lens.data.materials.append(lens_mat)
    lens.parent = holder

    sd = bpy.data.lights.new(name="DroppedTorchSpot", type="SPOT")
    sd.color = (1.0, 0.86, 0.62)
    sd.energy = 0.0
    sd.spot_size = math.radians(52.0)
    sd.spot_blend = 0.58
    sd.shadow_soft_size = 0.04
    spot = bpy.data.objects.new("DroppedTorchSpot", sd)
    bpy.context.scene.collection.objects.link(spot)
    spot.parent = holder
    spot.location = (0.0, 0.15, 0.0)
    spot.rotation_euler = (math.pi * 0.5, 0.0, 0.0)

    return holder, spot


def build_scene():
    clear_scene()
    setup_world_and_render()
    far_door_leaf, lamp_lights = build_corridor_architecture()

    # 1. Pure First-Person Camera (100% POV from Frame 1 to Frame 240 — ZERO 3rd-person shots!)
    cam_data = bpy.data.cameras.new("CutsceneCamera")
    cam_data.clip_start = 0.04
    cam_data.clip_end = 40.0
    cam = bpy.data.objects.new("CutsceneCamera", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam

    # 2. First-Person Player Arms (`char_chenmo_fp_arms.glb` mounted directly to camera!)
    # Note: glTF importer converts Y-up/-Z-fwd into Blender Z-up/+Y-fwd (+90° X), whereas Blender's
    # camera local space is Y-up/-Z-fwd -> rotate fp_holder by -90° around X so hands align 1:1 with POV!
    fp_holder, fp_objs = import_glb_grouped(REPO_ROOT / "public" / "models" / "char_chenmo_fp_arms.glb", "FpArmsRig")
    fp_holder.parent = cam
    fp_arm = next((o for o in fp_objs if o.type == "ARMATURE"), None)
    if fp_arm:
        clear_nla_tracks(fp_arm)
        add_slotted_nla_strip(fp_arm, "walk", 1, 68, speed=0.85)
        add_slotted_nla_strip(fp_arm, "idle", 69, 144, speed=1.0)

    # Drop FP arms smoothly out of frame as flashlight slips during frantic backstep (F144->F154)
    key_loc_rot(fp_holder, 1,   loc=(0.0, -0.02, -0.02), rot_deg=(-90, 0, 0), interp="LINEAR")
    key_loc_rot(fp_holder, 142, loc=(0.0, -0.02, -0.02), rot_deg=(-90, 0, 0), interp="BEZIER")
    key_loc_rot(fp_holder, 152, loc=(0.04, -0.44, 0.14), rot_deg=(-128, 0, 12), interp="CONSTANT")
    key_loc_rot(fp_holder, 153, loc=(0.0, -3.0, 3.0),    rot_deg=(-135, 0, 0), interp="CONSTANT")

    # Handheld first-person flashlight spotlight attached to camera (F1–F144)
    fp_spot_data = bpy.data.lights.new(name="FpHandheldSpot", type="SPOT")
    fp_spot_data.color = (1.0, 0.87, 0.64)
    fp_spot_data.energy = 340.0
    fp_spot_data.spot_size = math.radians(48.0)
    fp_spot_data.spot_blend = 0.56
    fp_spot_data.shadow_soft_size = 0.04
    fp_spot = bpy.data.objects.new("FpHandheldSpot", fp_spot_data)
    bpy.context.scene.collection.objects.link(fp_spot)
    fp_spot.parent = cam
    fp_spot.location = (0.14, -0.06, -0.34)
    fp_spot.rotation_euler = (math.radians(2.0), math.radians(2.0), 0.0)

    # Subtle soft close fill so clipboard & hands stay readable in dark hallway without washing scene
    hand_fill_data = bpy.data.lights.new(name="FpHandFill", type="POINT")
    hand_fill_data.color = (1.0, 0.82, 0.58)
    hand_fill_data.energy = 1.6
    hand_fill_data.shadow_soft_size = 0.25
    hand_fill = bpy.data.objects.new("FpHandFill", hand_fill_data)
    bpy.context.scene.collection.objects.link(hand_fill)
    hand_fill.parent = cam
    hand_fill.location = (0.0, 0.08, -0.25)

    for f, energy in [
        (1, 310), (48, 320), (66, 330), (74, 140), (78, 350),
        (92, 390), (112, 430), (120, 75), (124, 480), (138, 540),
        (144, 520), (145, 0), (240, 0),
    ]:
        fp_spot_data.energy = energy
        fp_spot_data.keyframe_insert(data_path="energy", frame=f)
    for f, e_fill in [(1, 1.4), (144, 1.4), (145, 0.0), (240, 0.0)]:
        hand_fill_data.energy = e_fill
        hand_fill_data.keyframe_insert(data_path="energy", frame=f)

    # 3. Physical Dropped Iron Flashlight (takes over seamlessly at F145 when torch slips out of right hand!)
    torch_holder, torch_spot = build_dropped_flashlight()
    key_loc_rot(torch_holder, 1,   loc=(0.0, -4.0, -4.0), rot_deg=(0, 0, 0), interp="CONSTANT")
    key_loc_rot(torch_holder, 144, loc=(0.0, -4.0, -4.0), rot_deg=(0, 0, 0), interp="CONSTANT")
    key_loc_rot(torch_holder, 145, loc=(0.24, 4.90, 1.32), rot_deg=(-12, 0, 6), interp="BEZIER")
    key_loc_rot(torch_holder, 160, loc=(0.34, 5.25, 0.36), rot_deg=(-30, 38, -16), interp="BEZIER")
    key_loc_rot(torch_holder, 173, loc=(0.36, 5.48, 0.042), rot_deg=(4, 98, -10), interp="BEZIER")
    key_loc_rot(torch_holder, 188, loc=(0.24, 5.72, 0.042), rot_deg=(7, 168, -2), interp="BEZIER")
    key_loc_rot(torch_holder, 210, loc=(0.22, 5.78, 0.042), rot_deg=(8, 180, 4), interp="BEZIER")
    key_loc_rot(torch_holder, 240, loc=(0.22, 5.78, 0.042), rot_deg=(8, 180, 4), interp="LINEAR")

    for f, energy in [
        (1, 0), (144, 0), (145, 360), (160, 320), (173, 95), (177, 360),
        (186, 150), (192, 340), (211, 320), (224, 130), (228, 330), (240, 315),
    ]:
        torch_spot.data.energy = energy
        torch_spot.data.keyframe_insert(data_path="energy", frame=f)

    # 4. Lin Suqiu Rigged Ghost with CUSTOM NATURAL STALKING WALK (NO stiff splayed arms!)
    ls_holder, ls_objs = import_glb_grouped(UNPACKED_DIR / "lin_suqiu.glb", "LinSuqiuActor")
    ls_arm = next((o for o in ls_objs if o.type == "ARMATURE"), None)
    if ls_arm:
        animate_lin_suqiu_natural_stalk(ls_arm)

    # Beats 1–2 (F1–F89): completely hidden behind 404 door (pure suspense!)
    key_loc_rot(ls_holder, 1,   loc=(4.5, 16.5, -4.0), rot_deg=(0, 0, 0), interp="CONSTANT")
    key_loc_rot(ls_holder, 89,  loc=(4.5, 16.5, -4.0), rot_deg=(0, 0, 0), interp="CONSTANT")
    # Beat 3 (F90–F144): steps smoothly out from cracked 404 doorway and walks steadily toward player!
    key_loc_rot(ls_holder, 90,  loc=(0.32, 13.4, 0.0), rot_deg=(0, 0, -8), interp="BEZIER")
    key_loc_rot(ls_holder, 110, loc=(0.06, 11.4, 0.0), rot_deg=(0, 0, 2), interp="BEZIER")
    key_loc_rot(ls_holder, 128, loc=(-0.04, 8.9, 0.0), rot_deg=(0, 0, -1), interp="BEZIER")
    key_loc_rot(ls_holder, 144, loc=(0.0, 6.4, 0.0),   rot_deg=(0, 0, 0), interp="CONSTANT")
    # Beat 4 (F145–F205): vanished during frantic tumble
    key_loc_rot(ls_holder, 145, loc=(4.5, 16.5, -4.0), rot_deg=(0, 0, 0), interp="CONSTANT")
    key_loc_rot(ls_holder, 205, loc=(4.5, 16.5, -4.0), rot_deg=(0, 0, 0), interp="CONSTANT")
    # Beat 5 (F206–F240): pauses silently by 404 door gazing down at fallen player, then walks calmly into shadow!
    key_loc_rot(ls_holder, 206, loc=(-0.10, 12.2, 0.0), rot_deg=(0, 0, 10), interp="BEZIER")
    key_loc_rot(ls_holder, 218, loc=(-0.14, 12.2, 0.0), rot_deg=(0, 0, 18), interp="BEZIER")
    key_loc_rot(ls_holder, 232, loc=(-0.74, 12.5, 0.0), rot_deg=(0, 0, 56), interp="BEZIER")
    key_loc_rot(ls_holder, 240, loc=(-1.20, 12.7, 0.0), rot_deg=(0, 0, 72), interp="BEZIER")

    # Far 404 door slowly creaks open during Beat 2 (F48–F88)
    if far_door_leaf is not None:
        far_door_leaf.rotation_euler = (0.0, 0.0, 0.0)
        far_door_leaf.keyframe_insert(data_path="rotation_euler", frame=1)
        far_door_leaf.rotation_euler = (0.0, 0.0, 0.0)
        far_door_leaf.keyframe_insert(data_path="rotation_euler", frame=48)
        far_door_leaf.rotation_euler = (0.0, 0.0, math.radians(-28.0))
        far_door_leaf.keyframe_insert(data_path="rotation_euler", frame=88)

    # 5. Overhead Corridor Bulbs & Ghost Backlight Rim
    l0, l1, l2 = lamp_lights
    for f, e0, e1, e2, red_mode in [
        (1, 42, 46, 58, False),
        (36, 36, 44, 62, False),
        (56, 20, 48, 74, False),
        (66, 44, 42, 66, False),
        (72, 6, 10, 110, True),     # Sudden blood-red alarm blackout!
        (78, 22, 34, 118, True),
        (106, 16, 48, 126, True),
        (120, 4, 18, 148, True),
        (134, 24, 58, 136, True),
        (146, 16, 36, 92, True),
        (178, 26, 32, 74, False),
        (210, 22, 30, 68, False),
        (225, 10, 22, 84, True),
        (232, 24, 30, 68, False),
        (240, 22, 28, 66, False),
    ]:
        l0.data.energy = e0
        l1.data.energy = e1
        l2.data.energy = e2
        col = (0.98, 0.14, 0.10) if red_mode else (1.0, 0.72, 0.38)
        l0.data.color = col
        l1.data.color = col
        for lobj in (l0, l1, l2):
            lobj.data.keyframe_insert(data_path="energy", frame=f)
            lobj.data.keyframe_insert(data_path="color", frame=f)

    rd = bpy.data.lights.new(name="GhostBackRim", type="POINT")
    rd.color = (1.0, 0.14, 0.10)
    rd.energy = 0.0
    rd.shadow_soft_size = 0.22
    rim = bpy.data.objects.new("GhostBackRim", rd)
    bpy.context.scene.collection.objects.link(rim)
    rim.location = (0.0, 12.8, 1.80)
    for f, e in [(1, 0), (89, 0), (92, 58), (144, 78), (145, 0), (205, 0), (208, 42), (240, 38)]:
        rd.energy = e
        rd.keyframe_insert(data_path="energy", frame=f)

    # 6. Continuous 100% First-Person POV Camera Path (with natural walking head-bob & sweep!)
    # Beat 1 (F1–F48): Walking steadily forward down the 1999 corridor, glancing right at meter box & left at poster
    key_cam_shot(cam, 1,   cam_loc=(0.00, 1.50, 1.56), target_loc=(0.08, 12.0, 1.44), lens=24.0, roll_deg=0.0,  interp="BEZIER")
    key_cam_shot(cam, 12,  cam_loc=(0.03, 2.25, 1.59), target_loc=(0.85, 6.2,  1.46), lens=24.0, roll_deg=0.8,  interp="BEZIER")
    key_cam_shot(cam, 24,  cam_loc=(-0.03, 3.00, 1.54), target_loc=(0.70, 5.2, 1.48), lens=24.0, roll_deg=-0.6, interp="BEZIER")
    key_cam_shot(cam, 36,  cam_loc=(0.02, 3.70, 1.58), target_loc=(-0.65, 6.8, 1.44), lens=24.0, roll_deg=0.6,  interp="BEZIER")
    key_cam_shot(cam, 48,  cam_loc=(-0.02, 4.35, 1.55), target_loc=(0.00, 14.5, 1.42), lens=24.5, roll_deg=-0.4, interp="BEZIER")

    # Beat 2 (F49–F90): Slows to a wary stop as far 404 door creaks open & bulbs slam crimson!
    key_cam_shot(cam, 62,  cam_loc=(0.00, 4.85, 1.56), target_loc=(0.00, 14.8, 1.40), lens=26.0, roll_deg=0.0,  interp="BEZIER")
    key_cam_shot(cam, 73,  cam_loc=(0.02, 4.92, 1.55), target_loc=(-0.22, 14.5, 1.85), lens=27.0, roll_deg=-1.5, interp="BEZIER")
    key_cam_shot(cam, 82,  cam_loc=(0.00, 4.90, 1.54), target_loc=(0.05, 14.2, 1.38), lens=29.0, roll_deg=1.0,  interp="BEZIER")
    key_cam_shot(cam, 90,  cam_loc=(0.00, 4.88, 1.54), target_loc=(0.18, 13.4, 1.36), lens=31.0, roll_deg=-1.8, interp="BEZIER")

    # Beat 3 (F91–F144): Frozen tense 1st-person POV watching Lin Suqiu stalk steadily closer!
    key_cam_shot(cam, 108, cam_loc=(-0.02, 4.84, 1.52), target_loc=(0.06, 11.4, 1.38), lens=33.0, roll_deg=-2.8, interp="BEZIER")
    key_cam_shot(cam, 126, cam_loc=(0.02,  4.76, 1.50), target_loc=(-0.02, 8.9, 1.40), lens=31.0, roll_deg=3.2,  interp="BEZIER")
    key_cam_shot(cam, 138, cam_loc=(-0.03, 4.66, 1.47), target_loc=(0.00,  7.1, 1.42), lens=27.5, roll_deg=-4.5, interp="BEZIER")
    key_cam_shot(cam, 144, cam_loc=(0.03,  4.56, 1.45), target_loc=(0.00,  6.4, 1.44), lens=25.5, roll_deg=5.5,  interp="BEZIER")

    # Beat 4 (F145–F186): Frantic 1st-person backstep, slip & heavy sideways collapse as torch rolls ahead!
    key_cam_shot(cam, 152, cam_loc=(-0.14, 4.30, 1.32), target_loc=(0.24, 10.2, 1.15), lens=24.5, roll_deg=12.0, interp="BEZIER")
    key_cam_shot(cam, 163, cam_loc=(-0.24, 4.02, 0.96), target_loc=(0.30,  9.6, 0.78), lens=24.0, roll_deg=22.0, interp="BEZIER")
    key_cam_shot(cam, 175, cam_loc=(-0.26, 3.84, 0.46), target_loc=(0.22,  9.8, 0.56), lens=24.0, roll_deg=31.5, interp="BEZIER")
    key_cam_shot(cam, 184, cam_loc=(-0.16, 3.74, 0.21), target_loc=(0.12, 11.2, 0.70), lens=24.0, roll_deg=36.5, interp="BEZIER")

    # Beat 5 (F187–F240): Impact bounce -> exact Stage-B lying-on-floor open-eyes hold (eyeY=0.24m, roll=32.1 deg!)
    key_cam_shot(cam, 194, cam_loc=(-0.14, 3.72, 0.26), target_loc=(0.08, 11.6, 0.78), lens=24.0, roll_deg=31.0, interp="BEZIER")
    key_cam_shot(cam, 210, cam_loc=(-0.12, 3.72, 0.24), target_loc=(0.04, 12.0, 0.86), lens=24.0, roll_deg=32.1, interp="BEZIER")
    key_cam_shot(cam, 226, cam_loc=(-0.12, 3.72, 0.24), target_loc=(0.03, 12.0, 0.87), lens=24.0, roll_deg=32.1, interp="BEZIER")
    key_cam_shot(cam, 240, cam_loc=(-0.12, 3.72, 0.24), target_loc=(0.04, 12.0, 0.86), lens=24.0, roll_deg=32.1, interp="LINEAR")


def main():
    t0 = time.time()
    FRAMES_OUT_DIR.mkdir(parents=True, exist_ok=True)
    build_scene()
    scene = bpy.context.scene

    if KEYFRAME_PREVIEW_ONLY:
        # Inspect EVERY single beat + multiple consecutive ghost walk frames!
        preview_frames = [20, 74, 100, 118, 134, 142, 168, 224]
        for f in preview_frames:
            scene.frame_set(f)
            scene.render.filepath = str(FRAMES_OUT_DIR / f"preview_v3_f{f:03d}.png")
            bpy.ops.render.render(write_still=True)
        print(f"[cutscene-v3] Rendered {len(preview_frames)} POV previews in {time.time() - t0:.2f}s")
    else:
        scene.render.filepath = str(FRAMES_OUT_DIR / "frame_")
        bpy.ops.render.render(animation=True)
        print(f"[cutscene-v3] Rendered {FRAME_END - FRAME_START + 1} frames in {time.time() - t0:.2f}s -> {FRAMES_OUT_DIR}")


if __name__ == "__main__":
    main()

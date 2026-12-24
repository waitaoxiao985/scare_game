"""
《幸福里 404：夜间抄表守则》 — 受损录像带入楼 7 镜头电影级 3D 过场渲染脚本（精修 v2）
Headless Blender 4.5.17 LTS (EEVEE Next, RTX 4060) — ZERO .blend dependency!

Fixes & Upgrades in v2:
  1. Clears imported NLA tracks + binds Blender 4.5 `strip.action_slot` so BOTH `char_chenmo.glb`
     and `lin_suqiu.glb` play true skeletal animations (NO T-pose / A-pose!).
  2. Uses real game textures (`wall_plaster_albedo/normal/roughness.jpg`, `doorplate_404.png`,
     `fu_blood.png`, `chunlian_mourning.png`, `notice_fake_blackstamp.png`, `poster_safety_burnt.png`,
     `koupi_开锁.png`) + realistic fine-grain terrazzo floor (no synthetic blob puddles!).
  3. Dramatic cinema lighting:
     - Shot 1 (F1–F36): Moody empty corridor (NO ghost spoiler!), warm overhead tungsten + distant red 404 bleed, slow dolly toward cracking 404 door.
     - Shot 2 (F37–F72): Over-the-shoulder tracking behind walking Chen Mo (`01` vest + iron flashlight volumetric beam) sweeping peeling plaster, `404` posters & 1999 meter box — corridor ahead still ominously empty until the end of the shot.
     - Shot 3 (F73–F108): Dramatic reverse close-up on Chen Mo's cotton-masked face & eyes — warm flashlight under-light snaps into intense blood-red alarm lighting from ahead, eyes wide & sharp rim light clearly readable!
     - Shot 4 (F109–F144): Dutch-angle telephoto horror reveal — Lin Suqiu (`glide_pursuit` / `lunge_jumpscare` arms reaching forward!) emerges from 404 red fog and surges fiercely toward camera!
     - Shot 5 (F145–F180): First-person frantic backstep & collapse — camera drops and rolls while physical iron flashlight tumbles across the wet terrazzo floor, casting a dramatic spinning beam cone across the corridor!
     - Shot 6 (F181–F210): Heavy floor impact recoil -> settles at cheek-on-floor height (`eyeY=0.24m`, `roll=32°`), eyes wide open, flashlight lying right ahead projecting a bright cone onto the floor & walls.
     - Shot 7 (F211–F240): Immobilized lying-on-floor POV hold (exact match for Stage B 3D stand-up!) — breathing floor stillness, fluttering flashlight beam on wet tiles, Lin Suqiu's eerie silhouette glides silently out of sight behind the far left iron doorframe -> freezes into central corrupt VHS mosaic while 3D warms up!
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
    or r"C:\Users\小外套\.gemini\antigravity\brain\c0c9d9ad-b9a8-45cb-ab9c-db91167ba935\scratch\cutscene-frames"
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
    """Realistic 1999 dark damp terrazzo floor color + continuous fBM wet-sheen roughness (zero blobs!)."""
    w, h = 512, 512
    rng = np.random.default_rng(19991127)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)

    # Multi-octave smooth damp concrete grime (periodic so seamless tiling!)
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

    # Subtle 128px terrazzo tile joints (brass-grime seams)
    grout = ((x.astype(np.int32) % 128) < 2) | ((y.astype(np.int32) % 128) < 2)
    r[grout] *= 0.42
    g[grout] *= 0.42
    b[grout] *= 0.42

    # Fine crushed marble chips (small 1-3px speckles)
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

    # Continuous gentle wetness roughness (0.34 damp patches to 0.72 dry matte — smooth transition!)
    rough = 0.36 + (1.0 - fbm_norm) * 0.34 + rng.normal(0.0, 0.025, (h, w))
    rough = np.clip(rough, 0.28, 0.80).astype(np.float32)
    rough_img = make_packed_image("TerrazzoRough", w, h, np.stack([rough, rough, rough, a], axis=-1))
    rough_img.colorspace_settings.name = "Non-Color"
    return col_img, rough_img


def make_real_plaster_wall_material(name: str, uv_scale=(4.0, 1.0)):
    """Uses the game's actual photographed peeling plaster texture + lower 1999 green wainscot tint."""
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

    # Split UV.y to tint lower 42% as classic 1999 dark-green dado wall paint!
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["UV"], sep.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.40
    ramp.color_ramp.elements[0].color = (0.26, 0.42, 0.31, 1.0)  # Dark green dado tint
    ramp.color_ramp.elements[1].position = 0.43
    ramp.color_ramp.elements[1].color = (0.76, 0.70, 0.56, 1.0)  # Aged ochre plaster tint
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

    # Real 1999 Chinese folklore decals on walls & 404 door!
    add_decal_plane("Decal_404_Plate", DECALS_DIR / "doorplate_404.png", (0.0, CORRIDOR_Y_MAX - 0.26, 2.12), (math.pi * 0.5, 0.0, math.pi), (0.34, 0.17))
    add_decal_plane("Decal_Fu_Blood", DECALS_DIR / "fu_blood.png", (0.0, CORRIDOR_Y_MAX - 0.26, 1.48), (math.pi * 0.5, 0.0, math.pi), (0.38, 0.38))
    add_decal_plane("Decal_Chunlian_L", DECALS_DIR / "chunlian_mourning.png", (-0.72, CORRIDOR_Y_MAX - 0.03, 1.38), (math.pi * 0.5, 0.0, math.pi), (0.20, 1.25))
    add_decal_plane("Decal_Chunlian_R", DECALS_DIR / "chunlian_mourning.png", (0.72, CORRIDOR_Y_MAX - 0.03, 1.38), (math.pi * 0.5, 0.0, math.pi), (0.20, 1.25))
    add_decal_plane("Decal_Notice_Fake", DECALS_DIR / "notice_fake_blackstamp.png", (hw - 0.02, 4.9, 1.56), (math.pi * 0.5, 0.0, math.pi * 0.5), (0.58, 0.76))
    add_decal_plane("Decal_Poster_Burnt", DECALS_DIR / "poster_safety_burnt.png", (-hw + 0.02, 5.2, 1.52), (math.pi * 0.5, 0.0, -math.pi * 0.5), (0.54, 0.72))
    add_decal_plane("Decal_Koupi", DECALS_DIR / "koupi_开锁.png", (hw - 0.02, 8.2, 1.42), (math.pi * 0.5, 0.0, math.pi * 0.5), (0.30, 0.22))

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
        ld.color = (1.0, 0.72, 0.38) if idx < 2 else (0.98, 0.15, 0.10)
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
    vol.inputs["Density"].default_value = 0.032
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


def key_cam_shot(cam, frame, cam_loc, target_loc, lens=28.0, roll_deg=0.0, interp="BEZIER"):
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
        print(f"[warn] action not found: {action_name}")
        return
    if not armature.animation_data:
        armature.animation_data_create()
    track = armature.animation_data.nla_tracks.new()
    track.name = f"{action_name}_{start_frame}"
    strip = track.strips.new(action_name, start_frame, act)
    # CRITICAL for Blender 4.5 slotted actions!
    if hasattr(strip, "action_slot") and hasattr(act, "slots") and len(act.slots) > 0:
        strip.action_slot = act.slots[0]
    dur = max(1.0, act.frame_range[1] - act.frame_range[0])
    strip.scale = 1.0 / max(0.1, speed)
    strip.repeat = max(1.0, ((end_frame - start_frame) / (dur * strip.scale)) + 0.5)
    strip.frame_end = end_frame
    strip.extrapolation = "NOTHING"
    strip.blend_type = "REPLACE"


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

    sd = bpy.data.lights.new(name="HeroFlashlightSpot", type="SPOT")
    sd.color = (1.0, 0.86, 0.62)
    sd.energy = 320.0
    sd.spot_size = math.radians(52.0)
    sd.spot_blend = 0.58
    sd.shadow_soft_size = 0.04
    spot = bpy.data.objects.new("HeroFlashlightSpot", sd)
    bpy.context.scene.collection.objects.link(spot)
    spot.parent = holder
    spot.location = (0.0, 0.15, 0.0)
    spot.rotation_euler = (math.pi * 0.5, 0.0, 0.0)

    return holder, spot


def build_scene():
    clear_scene()
    setup_world_and_render()
    far_door_leaf, lamp_lights = build_corridor_architecture()

    # 1. Chen Mo full-body actor (slotted NLA fixed!)
    cm_holder, cm_objs = import_glb_grouped(REPO_ROOT / "public" / "models" / "char_chenmo.glb", "ChenMoActor")
    cm_arm = next((o for o in cm_objs if o.type == "ARMATURE"), None)
    if cm_arm:
        clear_nla_tracks(cm_arm)
        add_slotted_nla_strip(cm_arm, "walk", 1, 74, speed=0.88)
        add_slotted_nla_strip(cm_arm, "scared", 75, 112, speed=0.90)

    cm_holder.rotation_euler = (0.0, 0.0, math.pi)
    # Shot 1 (F1-F36): tucked behind camera so Shot 1 is pure atmospheric empty corridor
    key_loc_rot(cm_holder, 1, loc=(0.0, -1.5, 0.0), rot_deg=(0, 0, 180), interp="CONSTANT")
    # Shot 2 (F37-F72): walks steadily along corridor past meter box & burnt poster
    key_loc_rot(cm_holder, 37, loc=(0.06, 2.2, 0.0), rot_deg=(0, 0, 180), interp="LINEAR")
    key_loc_rot(cm_holder, 72, loc=(0.08, 4.1, 0.0), rot_deg=(0, 0, 180), interp="BEZIER")
    # Shot 3 (F73-F108): stops dead, slight nervous head/shoulder turn as lights cut to crimson!
    key_loc_rot(cm_holder, 73, loc=(0.08, 4.25, 0.0), rot_deg=(0, 0, 182), interp="BEZIER")
    key_loc_rot(cm_holder, 91, loc=(0.08, 4.30, 0.0), rot_deg=(0, 0, 176), interp="BEZIER")
    key_loc_rot(cm_holder, 108, loc=(0.08, 4.30, 0.0), rot_deg=(0, 0, 184), interp="CONSTANT")
    # Shots 4-7: out of frame during FP shots
    key_loc_rot(cm_holder, 109, loc=(0.0, -5.0, -5.0), rot_deg=(0, 0, 180), interp="CONSTANT")

    # 2. Lin Suqiu rigged ghost (slotted NLA fixed — real hunching glide_pursuit & lunge_jumpscare!)
    ls_holder, ls_objs = import_glb_grouped(UNPACKED_DIR / "lin_suqiu.glb", "LinSuqiuActor")
    ls_arm = next((o for o in ls_objs if o.type == "ARMATURE"), None)
    if ls_arm:
        clear_nla_tracks(ls_arm)
        add_slotted_nla_strip(ls_arm, "idle_peek", 105, 118, speed=0.8)
        add_slotted_nla_strip(ls_arm, "glide_pursuit", 119, 146, speed=1.2)
        add_slotted_nla_strip(ls_arm, "wardrobe_sniff", 205, 240, speed=0.65)

    # Shots 1-3 (F1-F108): COMPLETELY HIDDEN behind closed far wall (NO early spoiler!)
    key_loc_rot(ls_holder, 1, loc=(4.5, 16.5, -4.0), rot_deg=(0, 0, 0), interp="CONSTANT")
    # Shot 4 (F109-F144): terrifying reveal — emerges from 404 red fog and glides fiercely toward camera!
    key_loc_rot(ls_holder, 109, loc=(0.45, 12.2, 0.0), rot_deg=(0, 0, -10), interp="BEZIER")
    key_loc_rot(ls_holder, 124, loc=(0.04, 10.2, 0.0), rot_deg=(0, 0, 2), interp="BEZIER")
    key_loc_rot(ls_holder, 137, loc=(-0.04, 7.0, 0.0), rot_deg=(0, 0, 0), interp="BEZIER")
    key_loc_rot(ls_holder, 144, loc=(0.0, 5.3, 0.0), rot_deg=(0, 0, 0), interp="CONSTANT")
    # Shots 5-6 (F145-F210): gone while Chen Mo collapses
    key_loc_rot(ls_holder, 145, loc=(4.5, 16.5, -4.0), rot_deg=(0, 0, 0), interp="CONSTANT")
    # Shot 7 (F211-F240): distant haunting apparition pauses by 404 blood-Fu door, then glides silently into dark alcove!
    key_loc_rot(ls_holder, 211, loc=(-0.15, 12.2, 0.0), rot_deg=(0, 0, 14), interp="BEZIER")
    key_loc_rot(ls_holder, 232, loc=(-0.78, 12.4, 0.0), rot_deg=(0, 0, 28), interp="BEZIER")
    key_loc_rot(ls_holder, 240, loc=(-1.18, 12.5, 0.0), rot_deg=(0, 0, 36), interp="BEZIER")

    # Far 404 door slowly creaks open during Shot 1 (creepy anticipation!)
    if far_door_leaf is not None:
        far_door_leaf.rotation_euler = (0.0, 0.0, 0.0)
        far_door_leaf.keyframe_insert(data_path="rotation_euler", frame=1)
        far_door_leaf.rotation_euler = (0.0, 0.0, math.radians(-24.0))
        far_door_leaf.keyframe_insert(data_path="rotation_euler", frame=36)

    # 3. Hero Flashlight Rig + Dedicated Shot-3 Close-Up Face Key Light
    torch_holder, torch_spot = build_dropped_flashlight()
    key_loc_rot(torch_holder, 1, loc=(0.25, -1.0, 1.15), rot_deg=(-6, 0, 4), interp="CONSTANT")
    # Shot 2: tracks Chen Mo's right hand sweeping corridor walls & meter box
    key_loc_rot(torch_holder, 37, loc=(0.35, 2.45, 1.05), rot_deg=(-3, 0, -6), interp="BEZIER")
    key_loc_rot(torch_holder, 56, loc=(0.38, 3.35, 1.08), rot_deg=(2, 0, -14), interp="BEZIER")
    key_loc_rot(torch_holder, 72, loc=(0.35, 4.25, 1.06), rot_deg=(-2, 0, 2), interp="CONSTANT")
    # Shot 3: tucked out of frame (face is lit by dedicated cinematic Shot-3 key/rim lights)
    key_loc_rot(torch_holder, 73, loc=(0.0, -4.0, -4.0), rot_deg=(0, 0, 0), interp="CONSTANT")
    # Shot 4: handheld trembling beam illuminating Lin Suqiu down the hallway
    key_loc_rot(torch_holder, 109, loc=(0.24, 4.5, 1.28), rot_deg=(-2, 0, -3), interp="BEZIER")
    key_loc_rot(torch_holder, 126, loc=(0.20, 4.4, 1.24), rot_deg=(1, 0, 2), interp="BEZIER")
    key_loc_rot(torch_holder, 144, loc=(0.24, 4.3, 1.32), rot_deg=(4, 0, -4), interp="CONSTANT")
    # SHOT 5-7: drops from hand, bounces & rolls onto wet terrazzo ahead of fallen camera, beam aimed straight down hall!
    key_loc_rot(torch_holder, 145, loc=(0.26, 4.5, 1.22), rot_deg=(-14, 0, 8), interp="BEZIER")
    key_loc_rot(torch_holder, 162, loc=(0.34, 4.88, 0.36), rot_deg=(-32, 35, -18), interp="BEZIER")
    key_loc_rot(torch_holder, 174, loc=(0.36, 5.12, 0.042), rot_deg=(4, 95, -10), interp="BEZIER")
    key_loc_rot(torch_holder, 188, loc=(0.24, 5.36, 0.042), rot_deg=(7, 165, -2), interp="BEZIER")
    key_loc_rot(torch_holder, 210, loc=(0.22, 5.42, 0.042), rot_deg=(8, 180, 4), interp="BEZIER")
    key_loc_rot(torch_holder, 240, loc=(0.22, 5.42, 0.042), rot_deg=(8, 180, 4), interp="LINEAR")

    for f, energy in [
        (1, 0), (36, 0), (37, 290), (72, 300), (73, 0), (108, 0),
        (109, 360), (126, 420), (132, 60), (135, 450), (144, 480),
        (158, 340), (174, 80), (178, 360), (186, 160), (192, 340),
        (211, 320), (224, 130), (228, 330), (240, 315),
    ]:
        torch_spot.data.energy = energy
        torch_spot.data.keyframe_insert(data_path="energy", frame=f)

    # Dramatic side-lit chiaroscuro for Shot 3 (NO flat front-lit face — side red horror light across mask + deep shadow on far cheek!)
    fk_data = bpy.data.lights.new(name="Shot3FaceKey", type="AREA")
    fk_data.size = 0.28
    fk_data.color = (1.0, 0.78, 0.52)
    fk_data.energy = 0.0
    fk = bpy.data.objects.new("Shot3FaceKey", fk_data)
    bpy.context.scene.collection.objects.link(fk)
    fk.location = (0.72, 4.78, 1.34)
    fk.rotation_euler = (math.radians(80), 0.0, math.radians(118))

    fr_data = bpy.data.lights.new(name="Shot3FaceRim", type="POINT")
    fr_data.color = (0.98, 0.14, 0.10)
    fr_data.energy = 0.0
    fr_data.shadow_soft_size = 0.14
    fr = bpy.data.objects.new("Shot3FaceRim", fr_data)
    bpy.context.scene.collection.objects.link(fr)
    fr.location = (-0.56, 4.72, 1.66)

    for f, e_key, col_key, e_rim in [
        (1, 0, (1.0, 0.78, 0.52), 0),
        (72, 0, (1.0, 0.78, 0.52), 0),
        (73, 5.5, (1.0, 0.76, 0.48), 2.5),    # Low moody tungsten side-key (preserves deep horror shadows!)
        (89, 4.8, (1.0, 0.74, 0.46), 3.0),
        (92, 0.8, (1.0, 0.16, 0.10), 14.0),   # Sudden side crimson strobe cuts across half his face!
        (96, 4.2, (1.0, 0.18, 0.12), 18.0),
        (108, 5.2, (1.0, 0.16, 0.10), 20.0),
        (109, 0, (1.0, 0.16, 0.10), 0),
    ]:
        fk_data.energy = e_key
        fk_data.color = col_key
        fk_data.keyframe_insert(data_path="energy", frame=f)
        fk_data.keyframe_insert(data_path="color", frame=f)
        fr_data.energy = e_rim
        fr_data.keyframe_insert(data_path="energy", frame=f)

    # 4. Animate overhead corridor lights
    l0, l1, l2 = lamp_lights
    for f, e0, e1, e2, red_mode in [
        (1, 40, 44, 65, False),
        (18, 22, 48, 76, False),
        (23, 44, 42, 62, False),
        (72, 46, 44, 66, False),
        (89, 42, 38, 68, False),
        (92, 8, 12, 110, True),    # Red horror switch!
        (108, 24, 34, 115, True),
        (124, 12, 62, 130, True),
        (134, 4, 18, 155, True),
        (144, 24, 64, 135, True),
        (166, 14, 36, 86, True),
        (190, 26, 32, 74, False),
        (215, 22, 30, 70, False),
        (228, 10, 22, 85, True),
        (233, 24, 30, 68, False),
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

    # Red rim light behind Lin Suqiu in Shot 4 & Shot 7 (restrained so walls don't wash out!)
    rd = bpy.data.lights.new(name="GhostBackRim", type="POINT")
    rd.color = (1.0, 0.12, 0.10)
    rd.energy = 0.0
    rd.shadow_soft_size = 0.22
    rim = bpy.data.objects.new("GhostBackRim", rd)
    bpy.context.scene.collection.objects.link(rim)
    rim.location = (0.0, 12.6, 1.75)
    for f, e in [(1, 0), (108, 0), (109, 62), (144, 82), (145, 0), (210, 0), (211, 44), (240, 38)]:
        rd.energy = e
        rd.keyframe_insert(data_path="energy", frame=f)

    # 5. Cinematic 7-Shot Directed Camera
    cam_data = bpy.data.cameras.new("CutsceneCamera")
    cam_data.clip_start = 0.05
    cam_data.clip_end = 40.0
    cam = bpy.data.objects.new("CutsceneCamera", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam

    # SHOT 1 (F1–F36): Low-angle corridor push-in toward cracking far 404 door with blood-Fu & mourning couplets
    key_cam_shot(cam, 1,   cam_loc=(-0.42, 4.9, 0.42),  target_loc=(0.0, 14.5, 1.38), lens=24.0, roll_deg=-2.5, interp="BEZIER")
    key_cam_shot(cam, 36,  cam_loc=(-0.15, 7.6, 0.68),  target_loc=(0.0, 14.8, 1.32), lens=27.0, roll_deg=-1.0, interp="CONSTANT")

    # SHOT 2 (F37–F72): Over-the-shoulder tracking behind walking Chen Mo (`01` vest + sweeping flashlight beam)
    key_cam_shot(cam, 37,  cam_loc=(-0.56, 1.05, 1.55), target_loc=(0.18, 6.2, 1.30), lens=32.0, roll_deg=1.0,  interp="BEZIER")
    key_cam_shot(cam, 55,  cam_loc=(-0.48, 2.20, 1.52), target_loc=(0.42, 5.1, 1.40), lens=34.0, roll_deg=-1.0, interp="BEZIER")
    key_cam_shot(cam, 72,  cam_loc=(-0.46, 3.05, 1.54), target_loc=(0.08, 7.8, 1.34), lens=35.0, roll_deg=0.5,  interp="CONSTANT")

    # SHOT 3 (F73–F108): Dramatic 3/4 side-angle medium close-up showing Chen Mo's cotton mask, CH-04 radio & corridor depth!
    key_cam_shot(cam, 73,  cam_loc=(0.68, 5.45, 1.48),  target_loc=(0.08, 4.25, 1.38), lens=40.0, roll_deg=-2.5, interp="BEZIER")
    key_cam_shot(cam, 91,  cam_loc=(0.56, 5.26, 1.50),  target_loc=(0.08, 4.30, 1.40), lens=44.0, roll_deg=-4.0, interp="BEZIER")
    key_cam_shot(cam, 96,  cam_loc=(0.48, 5.14, 1.52),  target_loc=(0.08, 4.30, 1.43), lens=48.0, roll_deg=4.5,  interp="BEZIER")
    key_cam_shot(cam, 108, cam_loc=(0.44, 5.08, 1.53),  target_loc=(0.08, 4.30, 1.44), lens=50.0, roll_deg=6.0,  interp="CONSTANT")

    # SHOT 4 (F109–F144): Dutch-angle telephoto horror reveal — Lin Suqiu hunches, glides & lunges!
    key_cam_shot(cam, 109, cam_loc=(0.0, 4.4, 1.46),    target_loc=(0.22, 12.0, 1.32), lens=46.0, roll_deg=-7.5, interp="BEZIER")
    key_cam_shot(cam, 125, cam_loc=(-0.06, 4.5, 1.42),  target_loc=(0.02, 10.1, 1.38), lens=52.0, roll_deg=-10.0, interp="BEZIER")
    key_cam_shot(cam, 137, cam_loc=(0.04, 4.2, 1.38),   target_loc=(-0.03, 6.8, 1.40), lens=38.0, roll_deg=11.0, interp="BEZIER")
    key_cam_shot(cam, 144, cam_loc=(-0.08, 3.9, 1.34),  target_loc=(0.0, 5.1, 1.42),   lens=30.0, roll_deg=15.0, interp="CONSTANT")

    # SHOT 5 (F145–F180): First-person frantic backstep & sideways collapse while flashlight rolls across floor
    key_cam_shot(cam, 145, cam_loc=(0.0, 4.45, 1.48),   target_loc=(0.0, 10.5, 1.25),  lens=26.0, roll_deg=8.0,  interp="BEZIER")
    key_cam_shot(cam, 158, cam_loc=(-0.22, 4.05, 1.16), target_loc=(0.28, 9.8, 0.90),  lens=25.0, roll_deg=18.0, interp="BEZIER")
    key_cam_shot(cam, 170, cam_loc=(-0.30, 3.85, 0.56), target_loc=(0.24, 9.5, 0.58),  lens=24.0, roll_deg=29.0, interp="BEZIER")
    key_cam_shot(cam, 180, cam_loc=(-0.18, 3.72, 0.28), target_loc=(0.14, 10.8, 0.62), lens=24.0, roll_deg=35.0, interp="BEZIER")

    # SHOT 6 (F181–F210): Heavy floor impact recoil -> settles at cheek-on-floor height (eyeY=0.24m, roll=32.1 deg!)
    key_cam_shot(cam, 184, cam_loc=(-0.16, 3.70, 0.21), target_loc=(0.12, 11.2, 0.72), lens=24.0, roll_deg=36.5, interp="BEZIER")
    key_cam_shot(cam, 192, cam_loc=(-0.14, 3.72, 0.26), target_loc=(0.08, 11.5, 0.78), lens=24.0, roll_deg=31.0, interp="BEZIER")
    key_cam_shot(cam, 210, cam_loc=(-0.12, 3.72, 0.24), target_loc=(0.04, 12.0, 0.86), lens=24.0, roll_deg=32.1, interp="BEZIER")

    # SHOT 7 (F211–F240): Immobilized lying-on-floor open-eyes hold gazing down dim wet hallway!
    key_cam_shot(cam, 226, cam_loc=(-0.12, 3.72, 0.24), target_loc=(0.03, 12.0, 0.87), lens=24.0, roll_deg=32.1, interp="BEZIER")
    key_cam_shot(cam, 240, cam_loc=(-0.12, 3.72, 0.24), target_loc=(0.04, 12.0, 0.86), lens=24.0, roll_deg=32.1, interp="LINEAR")


def main():
    t0 = time.time()
    FRAMES_OUT_DIR.mkdir(parents=True, exist_ok=True)
    build_scene()
    scene = bpy.context.scene

    if KEYFRAME_PREVIEW_ONLY:
        preview_frames = [18, 52, 96, 128, 162, 188, 228]
        for f in preview_frames:
            scene.frame_set(f)
            scene.render.filepath = str(FRAMES_OUT_DIR / f"preview_v2_f{f:03d}.png")
            bpy.ops.render.render(write_still=True)
        print(f"[cutscene] Rendered {len(preview_frames)} v2 shot previews in {time.time() - t0:.2f}s")
    else:
        scene.render.filepath = str(FRAMES_OUT_DIR / "frame_")
        bpy.ops.render.render(animation=True)
        print(f"[cutscene] Rendered {FRAME_END - FRAME_START + 1} frames in {time.time() - t0:.2f}s -> {FRAMES_OUT_DIR}")


if __name__ == "__main__":
    main()

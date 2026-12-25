"""
《幸福里 404》开场电影 Act 4 · 真 3D 第一人称暗室落座开灯 (Shots 19–22, 86.0s–102.0s = 16.0s / 384f @ 24fps)
Headless Blender 4.5.17 LTS (EEVEE Next, RTX 4060) — ZERO .blend dependency!

Locked 1:1 with `storyboard.json` (Shots 19–22) & `src/scene/tapeDeskScene.ts`:
  - Shot 19 (0.0–4.5s, F1–F108):   Walk in carrying heavy archive box (steps F11, F32), lean right to set box
                                    on side crate (thud EXACT F59 = 88.4s), pull wooden chair (scrape EXACT F87 = 89.6s).
  - Shot 20 (4.5–8.5s, F109–F204): Sit down smoothly into exact CAM_REST_POS (creak F131 = 91.4s, settle F159 = 92.6s),
                                    tense silent pause in dim CRT glow & red standby LED.
  - Shot 21 (8.5–12.0s, F205–F288): Right 5-finger forearm (`char_chenmo_fp_arms.glb`) glides low over desk to vintage
                                    brass lamp switch on left -> SNAP! EXACT LAMP CLICK AT F246 (96.20s, global F2309)!
                                    Warm tungsten surge floods desk, CRT, VCR, 01–07, and hero `00 · 序章` front-center!
  - Shot 22 (12.0–16.0s, F289–F384): Right hand cleanly withdrawn; 4.0s unobstructed hero hold locked 1:1 at
                                    `CAM_REST_POS (0, 0.76, 1.04)` -> `CAM_REST_LOOK (0, 0.12, -0.10)`, `fov=38`.
                                    Frame 384 exported as `opening_cinema_endframe.webp`!

Usage:
  F:\Blender\blender-4.5.17-windows-x64\blender.exe -b --factory-startup -P render_act4_desk.py -- --preview
  F:\Blender\blender-4.5.17-windows-x64\blender.exe -b --factory-startup -P render_act4_desk.py -- --full --width 1920 --height 1080
"""

from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import sys
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import bpy
import numpy as np
from mathutils import Euler, Vector

REPO_ROOT = Path(os.environ.get("SCARE_REPO_ROOT") or r"d:\scare_game")
OPENING_ROOT = REPO_ROOT / "art-source" / "opening_cinema"
DESK_TEX_DIR = OPENING_ROOT / "textures" / "desk"
GAME_TEX_DIR = REPO_ROOT / "src" / "assets" / "textures"
FP_ARMS_GLB = REPO_ROOT / "public" / "models" / "char_chenmo_fp_arms.glb"
RENDERS_DIR = OPENING_ROOT / "renders" / "act4"
PREVIEW_DIR = OPENING_ROOT / "renders" / "act4_preview"
ENDFRAME_PNG = OPENING_ROOT / "renders" / "act4_endframe.png"
TIMING_JSON = OPENING_ROOT / "renders" / "act4_timing.json"

# Locked 1:1 desk coordinates from swarm #8/#9/#10 (`tapeDeskScene.ts` Three.js coords)
LOCKED_DESK_SLOTS = [
    {"floor": 0, "x": -0.04, "z": 0.25, "rotY": -0.04, "poke": 0.020},
    {"floor": 1, "x": -0.46, "z": -0.05, "rotY": 0.04, "poke": 0.014},
    {"floor": 2, "x": -0.25, "z": -0.06, "rotY": -0.03, "poke": 0.014},
    {"floor": 3, "x": -0.04, "z": -0.05, "rotY": 0.02, "poke": 0.014},
    {"floor": 4, "x": 0.17, "z": -0.04, "rotY": -0.03, "poke": 0.014},
    {"floor": 5, "x": -0.36, "z": 0.105, "rotY": 0.03, "poke": 0.014},
    {"floor": 6, "x": -0.15, "z": 0.115, "rotY": -0.02, "poke": 0.014},
    {"floor": 7, "x": 0.06, "z": 0.105, "rotY": 0.03, "poke": 0.014},
]

FLOOR_Z = -0.74
ACT4_GLOBAL_OFFSET_SEC = 86.0


def t2b(x: float, y: float, z: float) -> Vector:
    """Exact orthonormal Three.js (+X right, +Y up, +Z toward viewer) -> Blender (+X right, +Y fwd, +Z up)."""
    return Vector((x, -z, y))


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    p = argparse.ArgumentParser()
    p.add_argument("--preview", action="store_true", help="Render 8 diagnostic keyframes only")
    p.add_argument("--full", action="store_true", help="Render all 384 frames")
    p.add_argument("--fps", type=int, default=24)
    p.add_argument("--duration", type=float, default=16.0)
    p.add_argument("--width", type=int, default=1920)
    p.add_argument("--height", type=int, default=1080)
    p.add_argument("--samples", type=int, default=24)
    p.add_argument("--start-frame", type=int, default=1)
    p.add_argument("--end-frame", type=int, default=0)
    return p.parse_args(argv)


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def load_image(path: Path, colorspace: str = "sRGB") -> Optional[bpy.types.Image]:
    if not path.exists():
        print(f"[WARN] Missing image: {path}")
        return None
    img = bpy.data.images.load(str(path), check_existing=True)
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    return img


def make_pbr_mat(
    name: str,
    base_color=(0.15, 0.15, 0.15, 1.0),
    roughness: float = 0.85,
    metallic: float = 0.0,
    color_img: Optional[bpy.types.Image] = None,
    rough_img: Optional[bpy.types.Image] = None,
    bump_img: Optional[bpy.types.Image] = None,
    normal_img: Optional[bpy.types.Image] = None,
    bump_strength: float = 0.18,
    uv_scale: Tuple[float, float] = (1.0, 1.0),
    emissive_color=None,
    emissive_strength: float = 0.0,
    emissive_img: Optional[bpy.types.Image] = None,
    coat_weight: float = 0.0,
    specular_ior: float = 0.5,
    color_mult: Tuple[float, float, float] = (1.0, 1.0, 1.0),
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    if hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "BLENDED"
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = specular_ior
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat_weight
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    need_uv = any([color_img, rough_img, bump_img, normal_img, emissive_img])
    uv_vec = None
    if need_uv:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
        nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])
        uv_vec = mp.outputs["Vector"]

    if color_img:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = color_img
        nt.links.new(uv_vec, tex.inputs["Vector"])
        if color_mult != (1.0, 1.0, 1.0):
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            mix.inputs[7].default_value = (*color_mult, 1.0)
            nt.links.new(tex.outputs["Color"], mix.inputs[6])
            nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
        else:
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

    if rough_img:
        rtex = nt.nodes.new("ShaderNodeTexImage")
        rtex.image = rough_img
        nt.links.new(uv_vec, rtex.inputs["Vector"])
        nt.links.new(rtex.outputs["Color"], bsdf.inputs["Roughness"])

    if normal_img:
        ntex = nt.nodes.new("ShaderNodeTexImage")
        ntex.image = normal_img
        nt.links.new(uv_vec, ntex.inputs["Vector"])
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = bump_strength
        nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    elif bump_img:
        btex = nt.nodes.new("ShaderNodeTexImage")
        btex.image = bump_img
        nt.links.new(uv_vec, btex.inputs["Vector"])
        bmp = nt.nodes.new("ShaderNodeBump")
        bmp.inputs["Strength"].default_value = bump_strength
        bmp.inputs["Distance"].default_value = 0.004
        nt.links.new(btex.outputs["Color"], bmp.inputs["Height"])
        nt.links.new(bmp.outputs["Normal"], bsdf.inputs["Normal"])

    if emissive_img:
        etex = nt.nodes.new("ShaderNodeTexImage")
        etex.image = emissive_img
        nt.links.new(uv_vec, etex.inputs["Vector"])
        nt.links.new(etex.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = emissive_strength
    elif emissive_color is not None:
        bsdf.inputs["Emission Color"].default_value = emissive_color
        bsdf.inputs["Emission Strength"].default_value = emissive_strength

    return mat


def make_soft_dust_mat(name: str) -> Tuple[bpy.types.Material, bpy.types.ShaderNode]:
    """Soft translucent warm dust-mote material (never harsh opaque snow dots)."""
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    if hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "BLENDED"
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (1.0, 0.80, 0.48, 1.0)
    em.inputs["Strength"].default_value = 0.9
    transp = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    mix.inputs["Fac"].default_value = 0.0  # animated to 0.28 when lamp is ON
    nt.links.new(transp.outputs["BSDF"], mix.inputs[1])
    nt.links.new(em.outputs["Emission"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])
    return mat, mix


def add_bevel(obj: bpy.types.Object, width: float = 0.003, segments: int = 2) -> None:
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.shade_smooth()


def add_box(
    name: str,
    loc: Tuple[float, float, float],
    size: Tuple[float, float, float],
    mat: Optional[bpy.types.Material] = None,
    parent: Optional[bpy.types.Object] = None,
    rot: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if mat:
        obj.data.materials.append(mat)
    if bevel > 0:
        add_bevel(obj, bevel, 2)
    if parent:
        obj.parent = parent
    return obj


def add_plane(
    name: str,
    loc: Tuple[float, float, float],
    size_xy: Tuple[float, float],
    mat: bpy.types.Material,
    parent: Optional[bpy.types.Object] = None,
    rot: Tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (size_xy[0], size_xy[1], 1.0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    return obj


def add_cylinder(
    name: str,
    loc: Tuple[float, float, float],
    radius: float,
    depth: float,
    mat: bpy.types.Material,
    parent: Optional[bpy.types.Object] = None,
    rot: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    verts: int = 24,
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    if parent:
        obj.parent = parent
    return obj


def add_cone(
    name: str,
    loc: Tuple[float, float, float],
    r1: float,
    r2: float,
    depth: float,
    mat: bpy.types.Material,
    parent: Optional[bpy.types.Object] = None,
    rot: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    verts: int = 28,
    end_fill: str = "NOTHING",
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cone_add(
        vertices=verts,
        radius1=r1,
        radius2=r2,
        depth=depth,
        end_fill_type=end_fill,
        location=loc,
        rotation=rot,
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    if parent:
        obj.parent = parent
    return obj


def add_cylinder_between(
    name: str,
    p0: Vector,
    p1: Vector,
    r1: float,
    r2: float,
    mat: bpy.types.Material,
    parent: bpy.types.Object,
    verts: int = 16,
) -> bpy.types.Object:
    vec = p1 - p0
    length = vec.length
    mid = (p0 + p1) * 0.5
    quat = Vector((0, 0, 1)).rotation_difference(vec.normalized())
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=length, location=mid)
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_euler = quat.to_euler("XYZ")
    obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    obj.parent = parent
    return obj


def setup_render_engine(width: int, height: int, fps: int, total_frames: int, samples: int) -> None:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.fps = fps
    scene.frame_start = 1
    scene.frame_end = total_frames
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.compression = 15

    scene.eevee.taa_render_samples = samples
    scene.eevee.use_volumetric_shadows = True
    scene.eevee.volumetric_tile_size = "4"
    scene.eevee.volumetric_start = 0.12
    scene.eevee.volumetric_end = 7.5
    scene.eevee.use_raytracing = False
    scene.eevee.shadow_resolution_scale = 1.0

    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass
    scene.view_settings.exposure = 0.12

    world = bpy.data.worlds.new("DarkroomWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = (0.003, 0.0035, 0.005, 1.0)
    bg.inputs["Strength"].default_value = 0.12
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    vol = nt.nodes.new("ShaderNodeVolumeScatter")
    vol.inputs["Color"].default_value = (0.96, 0.84, 0.66, 1.0)
    vol.inputs["Density"].default_value = 0.020
    vol.inputs["Anisotropy"].default_value = 0.64
    nt.links.new(vol.outputs["Volume"], out.inputs["Volume"])


def build_darkroom_architecture() -> Dict[str, bpy.types.Object]:
    wall_albedo = load_image(GAME_TEX_DIR / "wall_plaster_albedo.jpg", "sRGB")
    wall_normal = load_image(GAME_TEX_DIR / "wall_plaster_normal.jpg", "Non-Color")
    wall_rough = load_image(GAME_TEX_DIR / "wall_plaster_roughness.jpg", "Non-Color")

    back_wall_mat = make_pbr_mat(
        "DarkroomWallMat",
        base_color=(0.012, 0.013, 0.016, 1.0),
        roughness=0.95,
        color_img=wall_albedo,
        rough_img=wall_rough,
        normal_img=wall_normal,
        bump_strength=0.60,
        uv_scale=(3.2, 1.8),
        color_mult=(0.042, 0.048, 0.054),
    )
    floor_mat = make_pbr_mat(
        "DarkroomFloorMat",
        base_color=(0.018, 0.020, 0.019, 1.0),
        roughness=0.55,
        color_img=wall_albedo,
        normal_img=wall_normal,
        bump_strength=0.35,
        uv_scale=(4.0, 4.0),
        color_mult=(0.065, 0.072, 0.065),
    )
    ceil_mat = make_pbr_mat("DarkroomCeilMat", base_color=(0.010, 0.011, 0.012, 1.0), roughness=0.96)
    pipe_mat = make_pbr_mat("DarkroomPipeMat", base_color=(0.04, 0.032, 0.028, 1.0), roughness=0.62, metallic=0.45)

    room_w = 3.8
    room_y_back = 0.95
    room_y_front = -3.15
    room_d = room_y_back - room_y_front
    room_cy = (room_y_back + room_y_front) * 0.5
    room_h = 2.75
    ceil_z = FLOOR_Z + room_h

    add_plane("RoomFloor", (0.0, room_cy, FLOOR_Z), (room_w, room_d), floor_mat)
    add_plane("RoomCeiling", (0.0, room_cy, ceil_z), (room_w, room_d), ceil_mat, rot=(math.pi, 0.0, 0.0))
    add_plane(
        "RoomBackWall",
        (0.0, room_y_back, FLOOR_Z + room_h * 0.5),
        (room_w, room_h),
        back_wall_mat,
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    add_plane(
        "RoomLeftWall",
        (-room_w * 0.5, room_cy, FLOOR_Z + room_h * 0.5),
        (room_d, room_h),
        back_wall_mat,
        rot=(math.pi * 0.5, 0.0, -math.pi * 0.5),
    )
    add_plane(
        "RoomRightWall",
        (room_w * 0.5, room_cy, FLOOR_Z + room_h * 0.5),
        (room_d, room_h),
        back_wall_mat,
        rot=(math.pi * 0.5, 0.0, math.pi * 0.5),
    )

    add_box("EntryWallLeft", (-1.22, room_y_front + 0.08, FLOOR_Z + room_h * 0.5), (1.36, 0.16, room_h), back_wall_mat)
    add_box("EntryWallRight", (1.22, room_y_front + 0.08, FLOOR_Z + room_h * 0.5), (1.36, 0.16, room_h), back_wall_mat)
    add_box("EntryWallLintel", (0.0, room_y_front + 0.08, FLOOR_Z + 2.42), (1.10, 0.16, 0.66), back_wall_mat)
    add_cylinder("BackConduit1", (0.0, room_y_back - 0.04, 1.38), 0.018, room_w, pipe_mat, rot=(0.0, math.pi * 0.5, 0.0), verts=12)
    add_cylinder("BackConduit2", (-1.15, room_y_back - 0.04, 0.45), 0.016, 2.2, pipe_mat, verts=12)

    crate_mat = make_pbr_mat("SideCrateMat", base_color=(0.11, 0.075, 0.048, 1.0), roughness=0.86)
    side_crate = add_box("ArchiveSideCrate", (1.32, -0.46, FLOOR_Z + 0.22), (0.48, 0.44, 0.44), crate_mat, bevel=0.005)

    chair_root = bpy.data.objects.new("WoodenChairRoot", None)
    bpy.context.scene.collection.objects.link(chair_root)
    chair_root.location = (0.0, -0.96, FLOOR_Z)
    chair_mat = make_pbr_mat("ChairWoodMat", base_color=(0.10, 0.065, 0.040, 1.0), roughness=0.78)
    add_box("ChairSeat", (0.0, 0.0, 0.45), (0.44, 0.42, 0.038), chair_mat, parent=chair_root, bevel=0.006)
    for lx in (-0.18, 0.18):
        for ly in (-0.17, 0.17):
            add_box(f"ChairLeg_{lx:.2f}_{ly:.2f}", (lx, ly, 0.22), (0.036, 0.036, 0.44), chair_mat, parent=chair_root)
    add_box("ChairBackPostL", (-0.18, -0.18, 0.68), (0.034, 0.034, 0.44), chair_mat, parent=chair_root)
    add_box("ChairBackPostR", (0.18, -0.18, 0.68), (0.034, 0.034, 0.44), chair_mat, parent=chair_root)
    add_box("ChairBackSlat1", (0.0, -0.18, 0.82), (0.40, 0.022, 0.09), chair_mat, parent=chair_root, bevel=0.004)
    add_box("ChairBackSlat2", (0.0, -0.18, 0.67), (0.40, 0.022, 0.07), chair_mat, parent=chair_root, bevel=0.004)

    return {"chair_root": chair_root, "side_crate": side_crate}


def build_desk_and_hero_props() -> Dict[str, object]:
    wood_albedo = load_image(DESK_TEX_DIR / "wood_desk_albedo.png", "sRGB")
    wood_rough = load_image(DESK_TEX_DIR / "wood_desk_rough.png", "Non-Color")
    wood_bump = load_image(DESK_TEX_DIR / "wood_desk_bump.png", "Non-Color")

    desk_top_mat = make_pbr_mat(
        "DeskWoodTopMat",
        base_color=(0.14, 0.09, 0.055, 1.0),
        roughness=0.84,
        specular_ior=0.25,
        color_img=wood_albedo,
        rough_img=wood_rough,
        bump_img=wood_bump,
        bump_strength=0.24,
    )
    desk_leg_mat = make_pbr_mat("DeskLegWoodMat", base_color=(0.068, 0.044, 0.028, 1.0), roughness=0.86)

    desk_root = bpy.data.objects.new("DeskRoot", None)
    bpy.context.scene.collection.objects.link(desk_root)

    add_box("DeskTopBody", tuple(t2b(0.0, -0.0285, 0.02)), (2.05, 1.24, 0.053), desk_leg_mat, parent=desk_root, bevel=0.004)
    add_plane("DeskTopSurface", tuple(t2b(0.0, 0.0, 0.02)), (2.044, 1.234), desk_top_mat, parent=desk_root)

    leg_h = abs(FLOOR_Z) - 0.055
    leg_cz = FLOOR_Z + leg_h * 0.5
    for lx in (-0.95, 0.95):
        for ly in (-0.54, 0.52):
            add_box(f"DeskLeg_{lx:.2f}_{ly:.2f}", (lx, ly, leg_cz), (0.065, 0.065, leg_h), desk_leg_mat, parent=desk_root)
    add_box("DeskApronBack", (0.0, 0.44, -0.22), (1.84, 0.03, 0.34), desk_leg_mat, parent=desk_root)
    add_box("DeskDrawerPedestalL", (-0.74, -0.02, -0.34), (0.42, 0.92, 0.58), desk_leg_mat, parent=desk_root)

    ink_mat = make_pbr_mat("InkTinMat", base_color=(0.24, 0.055, 0.042, 1.0), roughness=0.62, metallic=0.22)
    add_cylinder("InkTin", tuple(t2b(0.56, 0.009, -0.18)), 0.037, 0.018, ink_mat, parent=desk_root, verts=20)
    pencil_mat = make_pbr_mat("PencilMat", base_color=(0.64, 0.44, 0.12, 1.0), roughness=0.78)
    add_cylinder(
        "Pencil",
        tuple(t2b(-0.56, 0.004, 0.22)),
        0.004,
        0.16,
        pencil_mat,
        parent=desk_root,
        rot=(0.0, math.pi * 0.5, 0.28),
        verts=8,
    )

    # Top-Left Vintage Brass & Green-Enamel Desk Lamp (-0.58, 0, -0.24)
    lamp_group = bpy.data.objects.new("VintageDeskLamp", None)
    bpy.context.scene.collection.objects.link(lamp_group)
    lamp_group.location = t2b(-0.58, 0.0, -0.24)

    brass_mat = make_pbr_mat("LampBrassMat", base_color=(0.48, 0.35, 0.16, 1.0), roughness=0.40, metallic=0.78)
    enamel_outer_mat = make_pbr_mat(
        "LampEnamelOuter",
        base_color=(0.062, 0.195, 0.122, 1.0),
        roughness=0.28,
        metallic=0.06,
        coat_weight=0.50,
        emissive_color=(0.05, 0.14, 0.08, 1.0),
        emissive_strength=0.02,
    )
    enamel_inner_mat = make_pbr_mat(
        "LampEnamelInner",
        base_color=(0.95, 0.85, 0.65, 1.0),
        roughness=0.74,
        emissive_color=(1.0, 0.72, 0.34, 1.0),
        emissive_strength=0.0,
    )
    bulb_mat = make_pbr_mat(
        "LampBulbMat",
        base_color=(1.0, 0.94, 0.80, 1.0),
        roughness=0.25,
        emissive_color=(1.0, 0.78, 0.42, 1.0),
        emissive_strength=0.0,
    )
    switch_btn_mat = make_pbr_mat("LampSwitchBtnMat", base_color=(0.86, 0.78, 0.62, 1.0), roughness=0.45)

    add_cone("LampBase", (0.0, 0.0, 0.013), 0.088, 0.070, 0.026, brass_mat, parent=lamp_group, end_fill="NGON")
    add_cylinder("LampSwitchBezel", (0.044, -0.042, 0.026), 0.013, 0.008, brass_mat, parent=lamp_group, verts=16)
    lamp_switch_btn = add_cylinder("LampSwitchButton", (0.044, -0.042, 0.034), 0.0085, 0.014, switch_btn_mat, parent=lamp_group, verts=16)

    stem_base = t2b(0.0, 0.022, 0.0)
    elbow_pt = t2b(-0.022, 0.285, -0.012)
    socket_pt = t2b(0.095, 0.435, 0.068)
    add_cylinder_between("LampLowerStem", stem_base, elbow_pt, 0.011, 0.009, brass_mat, lamp_group)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.0155, location=elbow_pt)
    ej = bpy.context.active_object
    ej.name = "LampElbowJoint"
    ej.data.materials.append(brass_mat)
    ej.parent = lamp_group

    add_cylinder_between("LampUpperStem", elbow_pt, socket_pt, 0.0095, 0.0085, brass_mat, lamp_group)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.014, location=socket_pt)
    sj = bpy.context.active_object
    sj.name = "LampSwivelJoint"
    sj.data.materials.append(brass_mat)
    sj.parent = lamp_group

    lamp_head = bpy.data.objects.new("LampHead", None)
    bpy.context.scene.collection.objects.link(lamp_head)
    lamp_head.parent = lamp_group
    lamp_head.location = t2b(0.118, 0.415, 0.086)
    head_world = lamp_group.location + lamp_head.location
    aim_dir = (t2b(-0.02, 0.02, 0.04) - head_world).normalized()
    lamp_head.rotation_euler = Vector((0, 0, -1)).rotation_difference(aim_dir).to_euler("XYZ")

    add_cone("LampCap", (0.0, 0.0, 0.068), 0.034, 0.024, 0.042, brass_mat, parent=lamp_head, end_fill="NGON")
    add_cone("LampShadeOuter", (0.0, 0.0, 0.0), 0.112, 0.028, 0.132, enamel_outer_mat, parent=lamp_head, end_fill="NOTHING")
    add_cone("LampShadeInner", (0.0, 0.0, -0.002), 0.107, 0.025, 0.128, enamel_inner_mat, parent=lamp_head, end_fill="NOTHING")
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.111, minor_radius=0.004, major_segments=28, minor_segments=10, location=(0.0, 0.0, -0.065)
    )
    rim = bpy.context.active_object
    rim.name = "LampShadeRim"
    rim.data.materials.append(brass_mat)
    rim.parent = lamp_head

    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=0.028, location=(0.0, 0.0, -0.032))
    bulb = bpy.context.active_object
    bulb.name = "LampBulb"
    bulb.data.materials.append(bulb_mat)
    bulb.parent = lamp_head

    # 1999 Black VHS VCR Deck (0.02, 0, -0.34)
    vcr_group = bpy.data.objects.new("VcrDeck", None)
    bpy.context.scene.collection.objects.link(vcr_group)
    vcr_group.location = t2b(0.02, 0.0, -0.34)

    vcr_body_mat = make_pbr_mat("VcrBodyMat", base_color=(0.038, 0.042, 0.048, 1.0), roughness=0.62, metallic=0.32)
    vcr_front_img = load_image(DESK_TEX_DIR / "vcr_front_fascia.png", "sRGB")
    vcr_front_mat = make_pbr_mat(
        "VcrFrontMat",
        base_color=(0.1, 0.1, 0.1, 1.0),
        roughness=0.58,
        metallic=0.22,
        specular_ior=0.25,
        color_img=vcr_front_img,
        emissive_img=vcr_front_img,
        emissive_strength=0.06,
    )
    add_box("VcrChassis", (0.0, 0.0, 0.048), (0.45, 0.28, 0.096), vcr_body_mat, parent=vcr_group, bevel=0.003)
    add_plane(
        "VcrFrontFascia",
        (0.0, -0.1415, 0.048),
        (0.444, 0.092),
        vcr_front_mat,
        parent=vcr_group,
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    slot_mat = make_pbr_mat("VcrSlotFlapMat", base_color=(0.055, 0.06, 0.07, 1.0), roughness=0.58, metallic=0.22)
    add_box("VcrSlotFlap", (-0.05, -0.142, 0.055), (0.182, 0.005, 0.029), slot_mat, parent=vcr_group)

    play_led_mat = make_pbr_mat(
        "VcrPlayLed", base_color=(0.1, 0.4, 0.2, 1.0), emissive_color=(0.18, 0.92, 0.48, 1.0), emissive_strength=2.2
    )
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.0055, location=(0.082, -0.143, 0.072))
    pled = bpy.context.active_object
    pled.data.materials.append(play_led_mat)
    pled.parent = vcr_group

    # 14-inch Vintage CRT Monitor (0.02, 0.096, -0.37) — MATTE emissive screen (ZERO area-light glare circle!)
    crt_group = bpy.data.objects.new("CrtMonitor", None)
    bpy.context.scene.collection.objects.link(crt_group)
    crt_group.location = t2b(0.02, 0.096, -0.37)

    crt_plastic_mat = make_pbr_mat("CrtPlasticMat", base_color=(0.050, 0.054, 0.060, 1.0), roughness=0.76, metallic=0.06)
    crt_bezel_mat = make_pbr_mat("CrtBezelMat", base_color=(0.020, 0.023, 0.028, 1.0), roughness=0.72)
    crt_screen_img = load_image(DESK_TEX_DIR / "crt_standby_screen.png", "sRGB")
    crt_screen_mat = make_pbr_mat(
        "CrtScreenMat",
        base_color=(0.012, 0.015, 0.018, 1.0),
        roughness=0.96,
        specular_ior=0.0,
        coat_weight=0.0,
        emissive_img=crt_screen_img,
        emissive_strength=0.42,
    )

    add_box("CrtFrontHousing", (0.0, -0.04, 0.1725), (0.42, 0.22, 0.345), crt_plastic_mat, parent=crt_group, bevel=0.009)
    add_box("CrtRearBox", (0.0, 0.12, 0.165), (0.28, 0.16, 0.24), crt_plastic_mat, parent=crt_group, bevel=0.008)
    add_box("CrtBezel", (0.0, -0.148, 0.19), (0.365, 0.018, 0.27), crt_bezel_mat, parent=crt_group, bevel=0.004)
    add_plane(
        "CrtScreen",
        (0.0, -0.159, 0.19),
        (0.335, 0.246),
        crt_screen_mat,
        parent=crt_group,
        rot=(math.pi * 0.5, 0.0, 0.0),
    )

    crt_led_mat = make_pbr_mat(
        "CrtStandbyLedMat",
        base_color=(0.4, 0.05, 0.05, 1.0),
        emissive_color=(1.0, 0.14, 0.10, 1.0),
        emissive_strength=10.0,
    )
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.0058, location=(0.165, -0.153, 0.032))
    cled = bpy.context.active_object
    cled.name = "CrtRedLed"
    cled.data.materials.append(crt_led_mat)
    cled.parent = crt_group

    knob_mat = make_pbr_mat("CrtKnobMat", base_color=(0.14, 0.15, 0.17, 1.0), roughness=0.58, metallic=0.25)
    for k in range(3):
        add_cylinder(
            f"CrtKnob_{k}",
            (-0.15 + k * 0.025, -0.153, 0.032),
            0.007,
            0.008,
            knob_mat,
            parent=crt_group,
            rot=(math.pi * 0.5, 0.0, 0.0),
            verts=12,
        )

    # Cleared Archive Tray (0.49, 0, 0.07, rotY=-0.09)
    tray_group = bpy.data.objects.new("ClearedArchiveTray", None)
    bpy.context.scene.collection.objects.link(tray_group)
    tray_group.location = t2b(0.49, 0.0, 0.07)
    tray_group.rotation_euler = (0.0, 0.0, -0.09)

    tray_wood_mat = make_pbr_mat("TrayWoodMat", base_color=(0.10, 0.062, 0.038, 1.0), roughness=0.82)
    tray_felt_mat = make_pbr_mat("TrayFeltMat", base_color=(0.045, 0.11, 0.078, 1.0), roughness=0.96, specular_ior=0.1)
    tray_plate_img = load_image(DESK_TEX_DIR / "cleared_tray_plate.png", "sRGB")
    tray_plate_mat = make_pbr_mat("TrayPlateMat", roughness=0.82, specular_ior=0.15, color_img=tray_plate_img)

    add_box("TrayBase", (0.0, 0.0, 0.007), (0.24, 0.34, 0.014), tray_wood_mat, parent=tray_group, bevel=0.002)
    add_box("TrayFelt", (0.0, 0.0, 0.015), (0.214, 0.312, 0.004), tray_felt_mat, parent=tray_group)
    add_box("TrayRimL", (-0.114, 0.0, 0.016), (0.012, 0.34, 0.024), tray_wood_mat, parent=tray_group, bevel=0.002)
    add_box("TrayRimR", (0.114, 0.0, 0.016), (0.012, 0.34, 0.024), tray_wood_mat, parent=tray_group, bevel=0.002)
    add_box("TrayRimB", (0.0, 0.164, 0.016), (0.24, 0.012, 0.024), tray_wood_mat, parent=tray_group, bevel=0.002)
    add_box("TrayRimF", (0.0, -0.164, 0.016), (0.24, 0.012, 0.024), tray_wood_mat, parent=tray_group, bevel=0.002)
    add_plane("TrayPlate", (0.0, -0.12, 0.0185), (0.19, 0.058), tray_plate_mat, parent=tray_group)

    # All 8 Physical VHS Cassettes + Hollow Kraft Sleeves (`00 · 序章` + `01..07`) — matte archival cardstock!
    sleeve_side_mat = make_pbr_mat("KraftSleeveSide", base_color=(0.36, 0.25, 0.135, 1.0), roughness=0.94, specular_ior=0.1)
    sleeve_inner_mat = make_pbr_mat("KraftSleeveInner", base_color=(0.10, 0.068, 0.04, 1.0), roughness=0.96)
    vhs_shell_mat = make_pbr_mat("VhsShellMat", base_color=(0.032, 0.035, 0.042, 1.0), roughness=0.56, metallic=0.08)
    vhs_guard_mat = make_pbr_mat("VhsGuardMat", base_color=(0.06, 0.065, 0.075, 1.0), roughness=0.50, metallic=0.14)
    reel_mat = make_pbr_mat("VhsReelMat", base_color=(0.76, 0.72, 0.64, 1.0), roughness=0.72)
    win_mat = make_pbr_mat("VhsWindowMat", base_color=(0.015, 0.018, 0.022, 1.0), roughness=0.28)

    for slot in LOCKED_DESK_SLOTS:
        fl = slot["floor"]
        sg = bpy.data.objects.new(f"TapeSlot_{fl:02d}", None)
        bpy.context.scene.collection.objects.link(sg)
        sg.location = t2b(slot["x"], 0.0, slot["z"])
        sg.rotation_euler = (0.0, 0.0, slot["rotY"])

        add_box(f"SleeveTopCore_{fl:02d}", (0.0, 0.0, 0.0252), (0.168, 0.104, 0.0024), sleeve_side_mat, parent=sg)
        sleeve_img = load_image(DESK_TEX_DIR / f"sleeve_{fl:02d}.png", "sRGB")
        # High roughness + low specular ensures zero blown highlights on 01/02 labels under the lamp!
        sleeve_top_mat = make_pbr_mat(f"SleeveTopMat_{fl:02d}", roughness=0.95, specular_ior=0.08, color_img=sleeve_img)
        add_plane(f"SleeveTopPrint_{fl:02d}", (0.0, 0.0, 0.0268), (0.168, 0.104), sleeve_top_mat, parent=sg)

        add_box(f"SleeveBottom_{fl:02d}", (0.0, 0.0, 0.00125), (0.168, 0.104, 0.0025), sleeve_inner_mat, parent=sg)
        add_box(f"SleeveBack_{fl:02d}", (0.0, 0.0506, 0.013), (0.168, 0.0028, 0.024), sleeve_side_mat, parent=sg)
        add_box(f"SleeveFront_{fl:02d}", (0.0, -0.0506, 0.013), (0.168, 0.0028, 0.024), sleeve_side_mat, parent=sg)
        add_box(f"SleeveSpineL_{fl:02d}", (-0.0826, 0.0, 0.013), (0.0028, 0.104, 0.024), sleeve_side_mat, parent=sg)

        poke = slot["poke"]
        cg = bpy.data.objects.new(f"VhsCassette_{fl:02d}", None)
        bpy.context.scene.collection.objects.link(cg)
        cg.parent = sg
        cg.location = (poke, 0.0, 0.0135)

        add_box(f"VhsShell_{fl:02d}", (0.0, 0.0, 0.0), (0.162, 0.096, 0.020), vhs_shell_mat, parent=cg, bevel=0.0015)
        add_box(f"VhsGuard_{fl:02d}", (0.0, 0.046, 0.0), (0.162, 0.008, 0.018), vhs_guard_mat, parent=cg)
        add_cylinder(f"VhsReelL_{fl:02d}", (-0.043, 0.019, 0.0085), 0.0135, 0.004, reel_mat, parent=cg, verts=14)
        add_cylinder(f"VhsReelR_{fl:02d}", (0.043, 0.019, 0.0085), 0.0135, 0.004, reel_mat, parent=cg, verts=14)
        add_plane(f"VhsWinL_{fl:02d}", (-0.043, 0.019, 0.0108), (0.030, 0.030), win_mat, parent=cg)
        add_plane(f"VhsWinR_{fl:02d}", (0.043, 0.019, 0.0108), (0.030, 0.030), win_mat, parent=cg)

        lbl_img = load_image(DESK_TEX_DIR / f"cassette_label_{fl:02d}.png", "sRGB")
        lbl_mat = make_pbr_mat(f"VhsLblMat_{fl:02d}", roughness=0.92, specular_ior=0.08, color_img=lbl_img)
        add_plane(f"VhsTopLabel_{fl:02d}", (0.0, -0.021, 0.0106), (0.132, 0.042), lbl_mat, parent=cg)

        if fl == 0:
            crimson_tag_mat = make_pbr_mat("CrimsonTag00Mat", base_color=(0.56, 0.09, 0.075, 1.0), roughness=0.88)
            add_box("CrimsonRibbon00", (0.088, -0.038, 0.002), (0.036, 0.016, 0.0012), crimson_tag_mat, parent=sg, rot=(0.0, 0.0, -0.18))

    # Heavy Corrugated Kraft Archive Box
    box_root = bpy.data.objects.new("ArchiveBoxRoot", None)
    bpy.context.scene.collection.objects.link(box_root)

    box_top_img = load_image(DESK_TEX_DIR / "archive_box_top.png", "sRGB")
    box_side_img = load_image(DESK_TEX_DIR / "archive_box_side.png", "sRGB")
    box_kraft_mat = make_pbr_mat("BoxKraftMat", base_color=(0.30, 0.21, 0.125, 1.0), roughness=0.92, specular_ior=0.08)
    box_top_mat = make_pbr_mat("BoxTopMat", roughness=0.92, specular_ior=0.08, color_img=box_top_img)
    box_side_mat = make_pbr_mat("BoxSideMat", roughness=0.92, specular_ior=0.08, color_img=box_side_img)

    bw, bd, bh = 0.34, 0.24, 0.19
    add_box("ArchiveBoxBody", (0.0, 0.0, bh * 0.5), (bw, bd, bh), box_kraft_mat, parent=box_root, bevel=0.004)
    add_plane("ArchiveBoxTopPrint", (0.0, 0.0, bh + 0.0015), (bw - 0.004, bd - 0.004), box_top_mat, parent=box_root)
    add_plane(
        "ArchiveBoxFrontPrint",
        (0.0, -bd * 0.5 - 0.0015, bh * 0.5),
        (bw - 0.004, bh - 0.004),
        box_side_mat,
        parent=box_root,
        rot=(math.pi * 0.5, 0.0, 0.0),
    )
    add_plane(
        "ArchiveBoxBackPrint",
        (0.0, bd * 0.5 + 0.0015, bh * 0.5),
        (bw - 0.004, bh - 0.004),
        box_side_mat,
        parent=box_root,
        rot=(math.pi * 0.5, 0.0, math.pi),
    )

    # Subtle, delicate floating dust motes confined strictly inside the warm lamp cone!
    dust_mat, dust_mix_node = make_soft_dust_mat("LampDustMat")
    dust_objs: List[Tuple[bpy.types.Object, Vector, float]] = []
    rng = np.random.default_rng(40499)
    for i in range(28):
        # Conical distribution from lamp shade (-0.44, 0.13, 0.39) down toward desk center (-0.05, -0.05, 0.04)
        h_frac = float(rng.uniform(0.15, 0.92))
        cx = -0.44 + (1.0 - h_frac) * 0.36
        cy = 0.13 - (1.0 - h_frac) * 0.18
        spread = 0.10 + (1.0 - h_frac) * 0.22
        dx = cx + float(rng.uniform(-spread, spread))
        dy = cy + float(rng.uniform(-spread * 0.85, spread * 0.85))
        dz = 0.05 + h_frac * 0.32
        r = float(rng.uniform(0.0007, 0.0014))
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=r, location=(dx, dy, dz))
        dm = bpy.context.active_object
        dm.name = f"DustMote_{i:02d}"
        dm.data.materials.append(dust_mat)
        dust_objs.append((dm, Vector((dx, dy, dz)), float(rng.uniform(0.0, 6.28))))

    return {
        "lamp_group": lamp_group,
        "lamp_switch_btn": lamp_switch_btn,
        "enamel_outer_mat": enamel_outer_mat,
        "enamel_inner_mat": enamel_inner_mat,
        "bulb_mat": bulb_mat,
        "crt_screen_mat": crt_screen_mat,
        "box_root": box_root,
        "dust_mix_node": dust_mix_node,
        "dust_objs": dust_objs,
        "switch_world_pos": lamp_group.location + Vector((0.044, -0.042, 0.038)),
    }


def setup_lights() -> Dict[str, bpy.types.Object]:
    # 1. Warm Tungsten Desk Lamp Spotlight (balanced so 01/02 labels stay razor sharp with zero blow-out!)
    spot_data = bpy.data.lights.new("DeskLampSpot", type="SPOT")
    spot_data.color = (1.0, 0.76, 0.42)
    spot_data.energy = 0.0
    spot_data.spot_size = math.radians(104.0)
    spot_data.spot_blend = 0.72
    spot_data.shadow_soft_size = 0.055
    spot_data.use_shadow = True
    spot_obj = bpy.data.objects.new("DeskLampSpot", spot_data)
    bpy.context.scene.collection.objects.link(spot_obj)
    spot_pos = t2b(-0.44, 0.395, -0.13)
    spot_target = t2b(-0.02, 0.02, 0.04)
    spot_obj.location = spot_pos
    spot_obj.rotation_euler = (spot_target - spot_pos).to_track_quat("-Z", "Y").to_euler("XYZ")

    bounce_data = bpy.data.lights.new("LampBounce", type="POINT")
    bounce_data.color = (1.0, 0.72, 0.38)
    bounce_data.energy = 0.0
    bounce_data.shadow_soft_size = 0.24
    bounce_data.use_shadow = False
    bounce_obj = bpy.data.objects.new("LampBounce", bounce_data)
    bpy.context.scene.collection.objects.link(bounce_obj)
    bounce_obj.location = t2b(-0.45, 0.34, -0.10)

    rim_data = bpy.data.lights.new("LampShadeRim", type="POINT")
    rim_data.color = (1.0, 0.80, 0.48)
    rim_data.energy = 0.0
    rim_data.shadow_soft_size = 0.18
    rim_data.use_shadow = False
    rim_obj = bpy.data.objects.new("LampShadeRim", rim_data)
    bpy.context.scene.collection.objects.link(rim_obj)
    rim_obj.location = t2b(-0.34, 0.54, 0.10)

    # Focused subtle warm pool illuminating front-center `00 · 序章`!
    hero_fill_data = bpy.data.lights.new("HeroTapePool", type="POINT")
    hero_fill_data.color = (1.0, 0.82, 0.55)
    hero_fill_data.energy = 0.0
    hero_fill_data.shadow_soft_size = 0.20
    hero_fill_data.use_shadow = False
    hero_fill_obj = bpy.data.objects.new("HeroTapePool", hero_fill_data)
    bpy.context.scene.collection.objects.link(hero_fill_obj)
    hero_fill_obj.location = t2b(-0.04, 0.34, 0.25)

    crt_data = bpy.data.lights.new("CrtGlowLight", type="POINT")
    crt_data.color = (0.48, 0.72, 0.78)
    crt_data.energy = 2.0
    crt_data.shadow_soft_size = 0.22
    crt_data.use_shadow = False
    crt_obj = bpy.data.objects.new("CrtGlowLight", crt_data)
    bpy.context.scene.collection.objects.link(crt_obj)
    crt_obj.location = t2b(0.02, 0.30, -0.04)

    # Atmospheric doorway corridor spill (makes darkroom walk-in & box setdown readable yet brooding!)
    door_spill_data = bpy.data.lights.new("DoorwaySpillLight", type="AREA")
    door_spill_data.color = (0.62, 0.76, 0.64)
    door_spill_data.energy = 32.0
    door_spill_data.size = 1.0
    door_spill_data.size_y = 2.0
    door_spill_obj = bpy.data.objects.new("DoorwaySpillLight", door_spill_data)
    bpy.context.scene.collection.objects.link(door_spill_obj)
    door_spill_obj.location = (0.05, -2.95, 0.65)
    door_spill_obj.rotation_euler = (math.radians(88.0), 0.0, 0.0)

    # Subtle side crate moon/corridor rim light during box setdown (fades off before sit!)
    setdown_rim_data = bpy.data.lights.new("SetdownRimLight", type="POINT")
    setdown_rim_data.color = (0.68, 0.72, 0.66)
    setdown_rim_data.energy = 4.5
    setdown_rim_data.shadow_soft_size = 0.35
    setdown_rim_data.use_shadow = False
    setdown_rim_obj = bpy.data.objects.new("SetdownRimLight", setdown_rim_data)
    bpy.context.scene.collection.objects.link(setdown_rim_obj)
    setdown_rim_obj.location = (0.65, -0.95, 0.35)

    fill_data = bpy.data.lights.new("AmbientRimFill", type="POINT")
    fill_data.color = (0.36, 0.44, 0.58)
    fill_data.energy = 2.2
    fill_data.shadow_soft_size = 0.45
    fill_data.use_shadow = False
    fill_obj = bpy.data.objects.new("AmbientRimFill", fill_data)
    bpy.context.scene.collection.objects.link(fill_obj)
    fill_obj.location = (0.0, -0.55, 1.45)

    return {
        "lamp_spot": spot_obj,
        "lamp_bounce": bounce_obj,
        "lamp_rim": rim_obj,
        "hero_fill": hero_fill_obj,
        "crt_light": crt_obj,
        "door_spill": door_spill_obj,
        "setdown_rim": setdown_rim_obj,
        "ambient_fill": fill_obj,
    }


def setup_chenmo_fp_arms() -> Dict[str, object]:
    """Import real 5-finger `char_chenmo_fp_arms.glb` with clean 2-bone IK + natural finger curl."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(FP_ARMS_GLB))
    added = [o for o in bpy.data.objects if o not in before]

    arm_obj = None
    for o in list(added):
        if o.name.startswith("Icosphere") and o.parent is None:
            bpy.data.objects.remove(o, do_unlink=True)
            continue
        if o.type == "ARMATURE":
            arm_obj = o
        elif o.name in ("clipboard_left", "flashlight_right"):
            o.hide_viewport = True
            o.hide_render = True

    assert arm_obj is not None, "Armature_ChenMo_FP not found"

    # Smooth low-poly 5-finger hand & cuff geometry (flat-smooth normals without Subsurf = 4x faster EEVEE Next!)
    fp_mesh = bpy.data.objects.get("fp_arms")
    if fp_mesh and fp_mesh.type == "MESH":
        bpy.context.view_layer.objects.active = fp_mesh
        bpy.ops.object.shade_smooth()

    if arm_obj.animation_data:
        arm_obj.animation_data.action = None
        while arm_obj.animation_data.nla_tracks:
            arm_obj.animation_data.nla_tracks.remove(arm_obj.animation_data.nla_tracks[0])

    for mat in bpy.data.materials:
        if mat.name == "Mat_ChenMo_Cloth" and mat.use_nodes:
            bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf:
                bsdf.inputs["Roughness"].default_value = 0.88
        elif mat.name == "Mat_ChenMo_Skin" and mat.use_nodes:
            bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf:
                bsdf.inputs["Roughness"].default_value = 0.54
                if "Subsurface Weight" in bsdf.inputs:
                    bsdf.inputs["Subsurface Weight"].default_value = 0.14

    ik_r = bpy.data.objects.new("IK_Target_R", None)
    ik_l = bpy.data.objects.new("IK_Target_L", None)
    pole_r = bpy.data.objects.new("IK_Pole_R", None)
    pole_l = bpy.data.objects.new("IK_Pole_L", None)
    for o in (ik_r, ik_l, pole_r, pole_l):
        bpy.context.scene.collection.objects.link(o)

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    # Keep 5-finger hand exact 1:1 anatomical scale even when sleeve lengthens to reach across the desk!
    for side in ("R", "L"):
        for bname in (f"forearm_{side}", f"hand_{side}"):
            eb = arm_obj.data.edit_bones.get(bname)
            if eb:
                eb.inherit_scale = "NONE"
    bpy.ops.object.mode_set(mode="POSE")
    for side, tgt, _pole in [("R", ik_r, pole_r), ("L", ik_l, pole_l)]:
        pb = arm_obj.pose.bones[f"forearm_{side}"]
        con = pb.constraints.new("IK")
        con.target = tgt
        con.chain_count = 2
        con.use_stretch = False
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"
    bpy.ops.object.mode_set(mode="OBJECT")

    return {"arm": arm_obj, "ik_r": ik_r, "ik_l": ik_l, "pole_r": pole_r, "pole_l": pole_l}


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - edge0) / max(1e-6, edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def smootherstep(edge0: float, edge1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - edge0) / max(1e-6, edge1 - edge0)))
    return t * t * t * (t * (t * 6.0 - 15.0) + 10.0)


def lerp_vec(a: Vector, b: Vector, t: float) -> Vector:
    return a.lerp(b, max(0.0, min(1.0, t)))


def key_cam(cam: bpy.types.Object, frame: int, pos: Vector, look: Vector, roll_deg: float = 0.0, dof_dist: float = 1.15) -> None:
    cam.location = pos
    cam.keyframe_insert(data_path="location", frame=frame)
    direction = look - pos
    rot_q = direction.to_track_quat("-Z", "Y")
    roll_q = Euler((0.0, 0.0, math.radians(roll_deg)), "XYZ").to_quaternion()
    cam.rotation_euler = (rot_q @ roll_q).to_euler("XYZ")
    cam.keyframe_insert(data_path="rotation_euler", frame=frame)
    cam.data.dof.focus_distance = dof_dist
    cam.data.dof.keyframe_insert(data_path="focus_distance", frame=frame)


def animate_act4(
    cam: bpy.types.Object,
    arch: Dict[str, bpy.types.Object],
    props: Dict[str, object],
    lights: Dict[str, bpy.types.Object],
    fp: Dict[str, object],
    total_frames: int,
    fps: int,
) -> Dict[str, object]:
    """
    Frame-accurate alignment to `storyboard.json` Shots 19–22 (86.0s–102.0s, local 0.0s–16.0s):
      - Walk approach steps: 0.4s (F11), 1.3s (F32)
      - Box thud on crate:   2.4s (F59, global 88.4s)
      - Chair scrape:        3.6s (F87, global 89.6s)
      - Chair creak sit:     5.4s (F131, global 91.4s)
      - Cloth settle:        6.6s (F159, global 92.6s)
      - Desk lamp CLICK ON:  10.20s (EXACT local F246, global 96.20s / F2309!)
      - Hand fully clear:    11.85s (F285)
      - Clean hero hold:     12.0s–16.0s (F289–F384), settling rock-solid on 14.8s–16.0s (F356–F384)
    """
    chair_root = arch["chair_root"]
    box_root: bpy.types.Object = props["box_root"]  # type: ignore
    lamp_btn: bpy.types.Object = props["lamp_switch_btn"]  # type: ignore
    switch_world: Vector = props["switch_world_pos"]  # type: ignore
    arm: bpy.types.Object = fp["arm"]  # type: ignore
    ik_r: bpy.types.Object = fp["ik_r"]  # type: ignore
    ik_l: bpy.types.Object = fp["ik_l"]  # type: ignore
    pole_r: bpy.types.Object = fp["pole_r"]  # type: ignore
    pole_l: bpy.types.Object = fp["pole_l"]  # type: ignore

    cam_walk_start = Vector((0.04, -2.02, 0.98))
    look_walk_start = t2b(0.0, 0.20, -0.26)
    cam_setdown = Vector((0.36, -1.32, 0.94))
    look_setdown = Vector((1.16, -0.46, -0.22))
    cam_stand_chair = t2b(0.0, 0.99, 1.19)  # (0.0, -1.19, 0.99)
    look_stand_chair = t2b(0.0, 0.16, -0.15)  # (0.0, 0.15, 0.16)
    cam_rest = t2b(0.0, 0.76, 1.04)  # (0.0, -1.04, 0.76)
    look_rest = t2b(0.0, 0.12, -0.10)  # (0.0, 0.10, 0.12)
    # Restrained gentle head lean toward lamp (NEVER dives into desk or lets forearm obscure lens!)
    cam_lean_lamp = Vector((-0.07, -0.90, 0.71))
    look_lean_lamp = Vector((-0.22, 0.14, 0.11))

    crate_rest_pos = Vector((1.32, -0.46, FLOOR_Z + 0.44))
    tape00_world = t2b(-0.04, 0.015, 0.25)

    # Exact storyboard.json cues (local seconds -> 1-based frames)
    def sec_to_f(s: float) -> int:
        return max(1, min(total_frames, int(round(s * fps)) + 1))

    box_thud_frame = sec_to_f(2.40)        # global 88.40s
    chair_scrape_frame = sec_to_f(3.60)    # global 89.60s
    sit_settle_frame = sec_to_f(5.40)      # global 91.40s
    lamp_click_frame = sec_to_f(10.20)     # global 96.20s (frame 2309!)

    enamel_outer_bsdf = next(n for n in props["enamel_outer_mat"].node_tree.nodes if n.type == "BSDF_PRINCIPLED")  # type: ignore
    enamel_inner_bsdf = next(n for n in props["enamel_inner_mat"].node_tree.nodes if n.type == "BSDF_PRINCIPLED")  # type: ignore
    bulb_bsdf = next(n for n in props["bulb_mat"].node_tree.nodes if n.type == "BSDF_PRINCIPLED")  # type: ignore
    crt_bsdf = next(n for n in props["crt_screen_mat"].node_tree.nodes if n.type == "BSDF_PRINCIPLED")  # type: ignore
    dust_mix: bpy.types.ShaderNode = props["dust_mix_node"]  # type: ignore
    dust_objs: List[Tuple[bpy.types.Object, Vector, float]] = props["dust_objs"]  # type: ignore

    # 4. CHEN MO 5-FINGER FIRST-PERSON ARMS (SLEEK ANATOMICAL POSING — ZERO SHOULDER INTRUSION!)
    pb_arm_l = arm.pose.bones["upper_arm_L"]
    pb_arm_r = arm.pose.bones["upper_arm_R"]
    pb_fore_r = arm.pose.bones["forearm_R"]
    pb_hand_l = arm.pose.bones["hand_L"]
    pb_hand_r = arm.pose.bones["hand_R"]
    pb_fing_l = arm.pose.bones["fingers_L"]
    pb_fing_r = arm.pose.bones["fingers_R"]

    for f in range(1, total_frames + 1):
        sec = (f - 1) / float(fps)

        # ---- 1. CAMERA POSITION, GAZE, ROLL & 35MM DOF ----
        roll_deg = 0.0
        dof_dist = 1.20

        if sec < 1.65:
            # Shot 19a: Walk steadily into darkroom carrying heavy box (steps at 0.4s & 1.3s)
            wu = smootherstep(0.0, 1.65, sec)
            step_ph = (sec / 1.65) * math.pi * 2.4
            bob_z = abs(math.sin(step_ph)) * 0.020
            sway_x = math.sin(step_ph) * 0.015
            pos = lerp_vec(cam_walk_start, Vector((0.12, -1.42, 0.96)), wu)
            pos.x += sway_x
            pos.z += bob_z
            look = lerp_vec(look_walk_start, t2b(0.06, 0.15, -0.18), wu)
            roll_deg = math.sin(step_ph) * 0.65
            dof_dist = (look - pos).length * 0.85
        elif sec < 3.60:
            # Shot 19b: Turn right to set archive box onto side crate (thud 2.40s) -> step behind chair (3.60s)
            if sec < 2.40:
                su = smootherstep(1.65, 2.40, sec)
                pos = lerp_vec(Vector((0.12, -1.42, 0.96)), cam_setdown, su)
                look = lerp_vec(t2b(0.06, 0.15, -0.18), look_setdown, su)
                roll_deg = -1.4 * su
                dof_dist = 1.05
            else:
                thud = math.exp(-((sec - 2.40) * 10.0)) * math.sin((sec - 2.40) * 28.0) * 0.008
                su = smootherstep(2.58, 3.60, sec)
                pos = lerp_vec(cam_setdown, cam_stand_chair, su)
                pos.z -= abs(thud)
                look = lerp_vec(look_setdown, look_stand_chair, su)
                roll_deg = -1.4 * (1.0 - su)
                dof_dist = 1.15
        elif sec < 6.75:
            # Shot 19c + Shot 20a: Pull chair (3.6s) & sit smoothly into exact CAM_REST_POS (creak 5.4s, settle 6.6s)
            su = smootherstep(4.20, 6.20, sec)
            dip = -0.016 * math.sin(smootherstep(5.25, 6.45, sec) * math.pi)
            pos = lerp_vec(cam_stand_chair, cam_rest, su)
            pos.z += dip
            look = lerp_vec(look_stand_chair, look_rest, su)
            roll_deg = math.sin(su * math.pi) * 0.65
            dof_dist = (look - pos).length
        elif sec < 8.55:
            # Shot 20b: Tense darkroom seated stillness facing dim CRT standby screen & red LED
            breathe = math.sin((sec - 6.75) * 1.4) * 0.004
            pos = Vector((cam_rest.x, cam_rest.y, cam_rest.z + breathe))
            look = Vector((look_rest.x, look_rest.y, look_rest.z + breathe * 0.35))
            dof_dist = (look - pos).length
        elif sec < 10.55:
            # Shot 21a: Gentle subtle lean-left as right hand glides low to vintage brass lamp switch (CLICK at 10.20s!)
            lu = smootherstep(8.55, 9.85, sec)
            pos = lerp_vec(cam_rest, cam_lean_lamp, lu)
            look = lerp_vec(look_rest, look_lean_lamp, lu)
            roll_deg = 0.9 * lu
            dof_dist = (switch_world - pos).length
        elif sec < 12.10:
            # Shot 21b: Warm tungsten lamp just lit! Lean back smoothly into EXACT CAM_REST_POS!
            bu = smootherstep(10.55, 12.10, sec)
            pos = lerp_vec(cam_lean_lamp, cam_rest, bu)
            look = lerp_vec(look_lean_lamp, look_rest, bu)
            roll_deg = 0.9 * (1.0 - bu)
            d_sw = (switch_world - pos).length
            d_t0 = (tape00_world - pos).length
            dof_dist = d_sw * (1.0 - bu) + d_t0 * bu
        else:
            # Shot 22 (12.10s–16.0s): Pristine unobstructed warm-lit hero hold -> locks rock-steady at 14.8s–16.0s!
            damp = 1.0 - smootherstep(13.8, 14.8, sec)
            breathe_z = math.sin(sec * 1.05) * 0.0038 * damp
            breathe_x = math.cos(sec * 0.52) * 0.0028 * damp
            pos = Vector((cam_rest.x + breathe_x, cam_rest.y, cam_rest.z + breathe_z))
            look = Vector((look_rest.x, look_rest.y, look_rest.z + breathe_z * 0.3))
            roll_deg = 0.0
            dof_dist = (tape00_world - pos).length

        key_cam(cam, f, pos, look, roll_deg=roll_deg, dof_dist=dof_dist)

        # ---- 2. WOODEN CHAIR PULL & SETTLE (scrape at 3.6s) ----
        chair_pull = smootherstep(3.45, 4.30, sec) * (1.0 - 0.55 * smootherstep(4.50, 5.80, sec))
        chair_root.location = (0.0, -0.96 - chair_pull * 0.18, FLOOR_Z)
        chair_root.rotation_euler = (0.0, 0.0, math.radians(-5.0 * chair_pull))
        chair_root.keyframe_insert(data_path="location", frame=f)
        chair_root.keyframe_insert(data_path="rotation_euler", frame=f)

        # ---- 3. ARCHIVE BOX MOTION (tilted gently so top archival stencil catches CRT glow!) ----
        if sec < 1.65:
            step_ph = (sec / 1.65) * math.pi * 2.4
            box_pos = Vector((
                pos.x + math.sin(step_ph) * 0.012,
                pos.y + 0.56,
                pos.z - 0.40 + abs(math.sin(step_ph)) * 0.012,
            ))
            box_rot = (math.radians(-14.0), math.radians(math.sin(step_ph) * 1.8), math.radians(3.0))
        elif sec < 2.40:
            su = smootherstep(1.65, 2.40, sec)
            carry_end = Vector((0.12, -0.86, 0.54))
            mid_arc = lerp_vec(carry_end, crate_rest_pos, su)
            mid_arc.z += math.sin(su * math.pi) * 0.06
            box_pos = mid_arc
            box_rot = (
                math.radians(-14.0 * (1.0 - su)),
                math.radians(2.0 * (1.0 - su)),
                math.radians(3.0 - 20.0 * su),
            )
        else:
            box_pos = crate_rest_pos.copy()
            box_rot = (0.0, 0.0, math.radians(-17.0))

        box_root.location = box_pos
        box_root.rotation_euler = box_rot
        box_root.keyframe_insert(data_path="location", frame=f)
        box_root.keyframe_insert(data_path="rotation_euler", frame=f)

        # ---- 4. CHEN MO 5-FINGER FIRST-PERSON ARMS (CLEAN NATURAL IK — ZERO FLIPPED ELBOWS!) ----
        if sec < 2.85:
            # Cradling heavy archive box cleanly from left & right sides (natural first-person distance)
            arm.scale = (1.0, 1.0, 1.0)
            arm.location = Vector((pos.x, pos.y + 0.04, pos.z - 0.10))
            yaw_f = math.radians(-26.0 * smootherstep(1.65, 2.40, sec))
            arm.rotation_euler = (math.radians(-16.0), 0.0, yaw_f)

            pb_arm_l.scale = (1.0, 1.0, 1.0)
            pb_arm_r.scale = (1.0, 1.0, 1.0)
            pb_fore_r.scale = (1.0, 1.0, 1.0)
            pb_hand_l.rotation_euler = (0.0, 0.0, math.radians(-18.0))
            pb_fing_l.rotation_euler = (math.radians(32.0), 0.0, 0.0)
            pb_hand_r.rotation_euler = (0.0, 0.0, math.radians(18.0))
            pb_fing_r.rotation_euler = (math.radians(32.0), 0.0, 0.0)

            rel = smootherstep(2.40, 2.85, sec)
            box_mat = Euler(box_rot, "XYZ").to_matrix()
            left_grip = box_pos + box_mat @ Vector((-0.185, -0.06, 0.055))
            right_grip = box_pos + box_mat @ Vector((0.185, -0.06, 0.055))
            rest_l = Vector((pos.x - 0.36, pos.y - 0.12, pos.z - 0.65))
            rest_r = Vector((pos.x + 0.36, pos.y - 0.12, pos.z - 0.65))
            ik_l.location = lerp_vec(left_grip, rest_l, rel)
            ik_r.location = lerp_vec(right_grip, rest_r, rel)
        elif sec < 8.55:
            arm.scale = (1.0, 1.0, 1.0)
            arm.location = Vector((pos.x, pos.y - 0.22, pos.z - 0.85))
            arm.rotation_euler = (0.0, 0.0, 0.0)
            pb_arm_l.scale = (1.0, 1.0, 1.0)
            pb_arm_r.scale = (1.0, 1.0, 1.0)
            pb_fore_r.scale = (1.0, 1.0, 1.0)
            pb_hand_l.rotation_euler = (0.0, 0.0, 0.0)
            pb_fing_l.rotation_euler = (0.0, 0.0, 0.0)
            pb_hand_r.rotation_euler = (0.0, 0.0, 0.0)
            pb_fing_r.rotation_euler = (0.0, 0.0, 0.0)
            ik_l.location = Vector((pos.x - 0.50, pos.y - 0.25, pos.z - 1.05))
            ik_r.location = Vector((pos.x + 0.50, pos.y - 0.25, pos.z - 1.05))
        elif sec < 11.95:
            # HERO LAMP-SWITCH REACH: Shoulder stays cleanly OFF-SCREEN bottom-right while natural-width
            # full-sleeve arm (`forearm_R` & `hand_R` inherit_scale=NONE -> ZERO compounding!) lands
            # Chen Mo's 5-finger hand dead onto the brass push-button!
            arm.scale = (1.0, 1.0, 1.0)
            arm.location = Vector((0.14, -0.60, 0.36))
            arm.rotation_euler = (math.radians(-6.0), 0.0, math.radians(36.0))

            pb_arm_l.scale = (0.001, 0.001, 0.001)
            pb_arm_r.scale = (0.94, 5.8, 0.94)
            pb_fore_r.scale = (1.0, 1.0, 1.0)
            pb_hand_r.rotation_euler = (math.radians(-6.0), math.radians(-10.0), math.radians(6.0))
            pb_fing_r.rotation_euler = (math.radians(-8.0), 0.0, 0.0)

            tuck_r = Vector((0.46, -0.62, -0.10))
            hover_btn = switch_world + Vector((0.068, -0.052, 0.058))
            press_btn = switch_world + Vector((0.054, -0.040, 0.022))

            if sec < 9.85:
                ru = smootherstep(8.55, 9.85, sec)
                arc = lerp_vec(tuck_r, hover_btn, ru)
                arc.z += math.sin(ru * math.pi) * 0.045
                ik_r.location = arc
            elif sec < 10.45:
                pu = smootherstep(9.85, 10.20, sec)
                up_r = smootherstep(10.20, 10.45, sec)
                ik_r.location = lerp_vec(hover_btn, press_btn, pu * (1.0 - 0.55 * up_r))
            else:
                ret_u = smootherstep(10.45, 11.90, sec)
                retract_goal = Vector((0.58, -0.82, -0.28))
                arc = lerp_vec(hover_btn, retract_goal, ret_u)
                arc.z += math.sin(ret_u * math.pi) * 0.025
                ik_r.location = arc

            ik_l.location = Vector((-0.85, -1.05, -0.75))
        else:
            arm.scale = (1.0, 1.0, 1.0)
            arm.location = Vector((0.0, -1.65, -1.05))
            arm.rotation_euler = (0.0, 0.0, 0.0)
            pb_arm_l.scale = (0.001, 0.001, 0.001)
            pb_arm_r.scale = (1.0, 1.0, 1.0)
            pb_fore_r.scale = (1.0, 1.0, 1.0)
            pb_hand_r.rotation_euler = (0.0, 0.0, 0.0)
            pb_fing_r.rotation_euler = (0.0, 0.0, 0.0)
            ik_l.location = Vector((-0.6, -1.75, -1.3))
            ik_r.location = Vector((0.6, -1.75, -1.3))
            pole_l.location = Vector((-0.8, -1.6, -1.3))
            pole_r.location = Vector((0.8, -1.6, -1.3))

        for o in (arm, ik_r, ik_l, pole_r, pole_l):
            o.keyframe_insert(data_path="location", frame=f)
        arm.keyframe_insert(data_path="rotation_euler", frame=f)
        arm.keyframe_insert(data_path="scale", frame=f)
        for pb_s in (pb_arm_l, pb_arm_r, pb_fore_r):
            pb_s.keyframe_insert(data_path="scale", frame=f)
        for pb in (pb_hand_l, pb_hand_r, pb_fing_l, pb_fing_r):
            pb.keyframe_insert(data_path="rotation_euler", frame=f)

        # Physical push-button depression on lamp base at exact F246 (10.20s)
        btn_press = 1.0 if f >= lamp_click_frame else smootherstep(lamp_click_frame - 4, lamp_click_frame, f)
        lamp_btn.location = (0.044, -0.042, 0.034 - 0.0045 * btn_press)
        lamp_btn.keyframe_insert(data_path="location", frame=f)

        # ---- 5. TUNGSTEN LAMP IGNITION AT EXACT F246 (96.20s) ----
        if f < lamp_click_frame:
            lamp_power = 0.0
        else:
            df = f - lamp_click_frame
            if df <= 4:
                base_p = 0.50 + (df / 4.0) * 0.72
            elif df <= 14:
                base_p = 1.22 - ((df - 4) / 10.0) * 0.22
            else:
                base_p = 1.0
            end_damp = 1.0 - smootherstep(14.5, 15.6, sec)
            flicker = 1.0 + (math.sin(sec * 1.55) * 0.022 + math.sin(sec * 6.4) * 0.009) * end_damp
            lamp_power = base_p * flicker

        lights["lamp_spot"].data.energy = 62.0 * lamp_power
        lights["lamp_bounce"].data.energy = 10.5 * lamp_power
        lights["lamp_rim"].data.energy = 5.4 * lamp_power
        lights["hero_fill"].data.energy = 5.2 * lamp_power
        lights["crt_light"].data.energy = 2.0 + 0.8 * min(1.0, lamp_power)
        spill_fade = 1.0 - 0.90 * smootherstep(2.8, 6.2, sec)
        lights["door_spill"].data.energy = 32.0 * spill_fade
        lights["setdown_rim"].data.energy = 5.0 * (1.0 - smootherstep(2.6, 4.2, sec))
        lights["ambient_fill"].data.energy = 1.8 + 1.8 * min(1.0, lamp_power)

        for key in ("lamp_spot", "lamp_bounce", "lamp_rim", "hero_fill", "crt_light", "door_spill", "setdown_rim", "ambient_fill"):
            lights[key].data.keyframe_insert(data_path="energy", frame=f)

        enamel_outer_bsdf.inputs["Emission Strength"].default_value = 0.02 + 0.32 * min(1.0, lamp_power)
        enamel_outer_bsdf.inputs["Emission Strength"].keyframe_insert(data_path="default_value", frame=f)
        enamel_inner_bsdf.inputs["Emission Strength"].default_value = 3.8 * lamp_power
        enamel_inner_bsdf.inputs["Emission Strength"].keyframe_insert(data_path="default_value", frame=f)
        bulb_bsdf.inputs["Emission Strength"].default_value = 15.0 * lamp_power
        bulb_bsdf.inputs["Emission Strength"].keyframe_insert(data_path="default_value", frame=f)
        crt_bsdf.inputs["Emission Strength"].default_value = 0.42 + 0.56 * min(1.0, lamp_power)
        crt_bsdf.inputs["Emission Strength"].keyframe_insert(data_path="default_value", frame=f)
        dust_mix.inputs["Fac"].default_value = 0.28 * min(1.0, lamp_power)
        dust_mix.inputs["Fac"].keyframe_insert(data_path="default_value", frame=f)

        for dm, base_loc, ph in dust_objs:
            dm.location = (
                base_loc.x + math.sin(sec * 0.35 + ph) * 0.010,
                base_loc.y + math.cos(sec * 0.28 + ph * 1.3) * 0.008,
                base_loc.z + math.sin(sec * 0.48 + ph * 0.7) * 0.014,
            )
            dm.keyframe_insert(data_path="location", frame=f)

    return {
        "fps": fps,
        "total_frames": total_frames,
        "duration_sec": round(total_frames / float(fps), 4),
        "global_offset_sec": ACT4_GLOBAL_OFFSET_SEC,
        "box_thud_frame": box_thud_frame,
        "box_thud_global_sec": round(ACT4_GLOBAL_OFFSET_SEC + (box_thud_frame - 1) / float(fps), 3),
        "chair_scrape_frame": chair_scrape_frame,
        "chair_scrape_global_sec": round(ACT4_GLOBAL_OFFSET_SEC + (chair_scrape_frame - 1) / float(fps), 3),
        "sit_settle_frame": sit_settle_frame,
        "sit_settle_global_sec": round(ACT4_GLOBAL_OFFSET_SEC + (sit_settle_frame - 1) / float(fps), 3),
        "lamp_click_frame": lamp_click_frame,
        "lamp_click_local_sec": round((lamp_click_frame - 1) / float(fps), 3),
        "lamp_click_global_sec": round(ACT4_GLOBAL_OFFSET_SEC + (lamp_click_frame - 1) / float(fps), 3),
        "lamp_click_global_frame": int(round(ACT4_GLOBAL_OFFSET_SEC * fps)) + lamp_click_frame - 1,
        "endframe_frame": total_frames,
    }


def main() -> None:
    args = parse_args()
    t0 = time.time()
    total_frames = max(48, int(round(args.duration * args.fps)))

    clear_scene()
    setup_render_engine(args.width, args.height, args.fps, total_frames, args.samples)

    arch = build_darkroom_architecture()
    props = build_desk_and_hero_props()
    lights = setup_lights()
    fp = setup_chenmo_fp_arms()

    cam_data = bpy.data.cameras.new("Act4Camera")
    cam_data.sensor_fit = "VERTICAL"
    cam_data.sensor_height = 24.0
    cam_data.lens = 12.0 / math.tan(math.radians(38.0 * 0.5))  # 34.8505mm -> EXACT 38 deg VFOV!
    cam_data.clip_start = 0.02
    cam_data.clip_end = 25.0
    cam_data.dof.use_dof = True
    cam_data.dof.aperture_fstop = 4.5
    cam = bpy.data.objects.new("Act4Camera", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam

    timing = animate_act4(cam, arch, props, lights, fp, total_frames, args.fps)

    TIMING_JSON.parent.mkdir(parents=True, exist_ok=True)
    TIMING_JSON.write_text(json.dumps(timing, indent=2, ensure_ascii=False), encoding="utf-8")
    print(
        f"[act4] Timing synced -> lamp_click=F{timing['lamp_click_frame']} "
        f"(local {timing['lamp_click_local_sec']}s / global {timing['lamp_click_global_sec']}s / F{timing['lamp_click_global_frame']})"
    )

    scene = bpy.context.scene
    if args.preview:
        PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
        lc = timing["lamp_click_frame"]
        sample_frames = [1, 30, timing["box_thud_frame"], 175, max(1, lc - 2), lc, min(total_frames, lc + 4), total_frames]
        for fr in sample_frames:
            scene.frame_set(fr)
            out_path = PREVIEW_DIR / f"v2_f{fr:04d}.png"
            scene.render.filepath = str(out_path)
            bpy.ops.render.render(write_still=True)
            print(f"[act4] Rendered preview F{fr:04d} -> {out_path.name}")
        print(f"[act4] Preview complete in {time.time() - t0:.1f}s")
        return

    RENDERS_DIR.mkdir(parents=True, exist_ok=True)
    f_start = max(1, args.start_frame)
    f_end = total_frames if args.end_frame <= 0 else min(total_frames, args.end_frame)
    for fr in range(f_start, f_end + 1):
        scene.frame_set(fr)
        out_path = RENDERS_DIR / f"frame_{fr:04d}.png"
        scene.render.filepath = str(out_path)
        bpy.ops.render.render(write_still=True)
        if fr % 24 == 0 or fr == f_end:
            print(f"[act4] Frame {fr}/{f_end} ({time.time() - t0:.1f}s elapsed)", flush=True)

    final_frame_path = RENDERS_DIR / f"frame_{total_frames:04d}.png"
    if final_frame_path.exists():
        shutil.copy2(final_frame_path, ENDFRAME_PNG)
        print(f"[act4] Saved exact endframe PNG -> {ENDFRAME_PNG}")


if __name__ == "__main__":
    main()

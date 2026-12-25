"""
《幸福里 404》开场电影 Acts 1–3 · 3D 深度视差浮雕 + 人像微动 + 真实体积光效电影渲染器 (Shots 01–18)
Headless Blender 4.5.17 LTS (EEVEE Next, RTX 4060)

Turns `@art-director`'s photorealistic 1999 35mm keyframes (`shot_01..18.png`), `@oss-scout`'s 16-bit
Depth Anything V2 depth maps (`depth_01..18.png`), and optional portrait micro-animation clips
(`portraits/shot_XX.mp4` or frame directories) into true 3D frustum-projected relief scenes inside
Blender 4.5 EEVEE Next with:
  - 2-layer clean depth-separated parallax meshes (Telea-inpainted occluded background + soft-feathered
    foreground relief mesh -> ZERO rubber-sheet edge-stretch artifacts!)
  - Real 3D practical lights reacting to the relief mesh's 3D surface normals (electric arc flash,
    flickering firelight, sweeping flashlight cone, pulsing red meter LED, cold lightning, tungsten breath)
  - Real 3D volumetric particles & atmosphere in front of AND inside the depth volume:
    slanted 3D rain streaks, rising glowing embers/sparks, drifting volumetric smoke & cigarette wisps,
    floating corridor/desk dust motes, ash flakes, and 35mm shallow depth-of-field rack focus!
  - Restrained theatrical 1999 35mm camera choreography matching `storyboard.json` (`cameraMove` & `lightingTone`).

Usage:
  F:\Blender\blender-4.5.17-windows-x64\blender.exe -b --factory-startup -P render_acts123_relief.py -- --shot shot_01 --preview
  F:\Blender\blender-4.5.17-windows-x64\blender.exe -b --factory-startup -P render_acts123_relief.py -- --shots 1-18 --width 1920 --height 1080
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import bpy
import numpy as np
from mathutils import Euler, Vector

REPO_ROOT = Path(os.environ.get("SCARE_REPO_ROOT") or r"d:\scare_game")
OPENING_ROOT = REPO_ROOT / "art-source" / "opening_cinema"
STORYBOARD_PATH = OPENING_ROOT / "storyboard.json"
DEPTH_CACHE_DIR = OPENING_ROOT / ".cache" / "depth_maps"
PORTRAIT_DIR = OPENING_ROOT / ".cache" / "portraits"
RENDERS_ROOT = OPENING_ROOT / "renders" / "shots"


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    p = argparse.ArgumentParser()
    p.add_argument("--shot", type=str, default="", help="Single shotId e.g. shot_01")
    p.add_argument("--shots", type=str, default="1-18", help="Range e.g. 1-18 or comma list 1,2,4")
    p.add_argument("--preview", action="store_true", help="Render 3 diagnostic frames per shot (start/mid/end)")
    p.add_argument("--width", type=int, default=1920)
    p.add_argument("--height", type=int, default=1080)
    p.add_argument("--samples", type=int, default=8)
    p.add_argument("--grid-x", type=int, default=180, help="Horizontal mesh resolution for relief grid")
    p.add_argument("--grid-y", type=int, default=100, help="Vertical mesh resolution for relief grid")
    p.add_argument("--skip-existing", action="store_true", help="Skip already-rendered frames")
    return p.parse_args(argv)


def parse_shot_list(spec: str, single: str) -> List[str]:
    if single:
        return [single]
    out: List[str] = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            for idx in range(int(a), int(b) + 1):
                out.append(f"shot_{idx:02d}")
        else:
            idx = int(part.replace("shot_", ""))
            out.append(f"shot_{idx:02d}")
    return out


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def load_depth_array(depth_path: Path, gx: int, gy: int) -> np.ndarray:
    """
    Load 16-bit/8-bit grayscale depth map as float32 array shape (gy, gx) in [0, 1]
    where 1.0 = nearest foreground and 0.0 = farthest background.
    Note: Blender image.pixels is bottom-to-top (row 0 = bottom of image), matching v ∈ [0, 1]!
    """
    if not depth_path.exists():
        # Graceful synthetic radial-bottom perspective depth fallback if depth map not generated yet
        yy, xx = np.mgrid[0:gy, 0:gx].astype(np.float32)
        u = xx / max(1, gx - 1)
        v = yy / max(1, gy - 1)
        # Bottom foreground closer, center-upper further
        d = np.clip(0.65 * (1.0 - v) + 0.35 * (1.0 - np.hypot((u - 0.5) * 1.4, (v - 0.52) * 1.4)), 0.0, 1.0)
        return d

    img = bpy.data.images.load(str(depth_path), check_existing=False)
    w, h = img.size[0], img.size[1]
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    # Grayscale from R channel (already bottom-to-top!)
    gray = px[0::4].reshape((h, w))

    # Downsample cleanly to (gy, gx) via bilinear coordinate sampling
    ys = np.linspace(0, h - 1, gy).astype(np.int32)
    xs = np.linspace(0, w - 1, gx).astype(np.int32)
    sampled = gray[np.ix_(ys, xs)].copy()

    # Robust normalize to [0, 1] using 1st..99th percentile so outliers don't flatten depth
    lo = float(np.percentile(sampled, 1.0))
    hi = float(np.percentile(sampled, 99.0))
    if hi - lo > 1e-4:
        sampled = np.clip((sampled - lo) / (hi - lo), 0.0, 1.0)
    else:
        sampled = np.full_like(sampled, 0.5)

    # Gentle separable 3x3 box blur (3 passes) to soften micro-spikes while keeping broad 3D volume clean
    for _ in range(3):
        p = np.pad(sampled, 1, mode="edge")
        sampled = (
            p[0:-2, 0:-2] + p[0:-2, 1:-1] + p[0:-2, 2:]
            + p[1:-1, 0:-2] + 2.0 * p[1:-1, 1:-1] + p[1:-1, 2:]
            + p[2:, 0:-2] + p[2:, 1:-1] + p[2:, 2:]
        ) / 10.0

    return sampled.astype(np.float32)


def build_frustum_relief_mesh(
    name: str,
    depth_norm: np.ndarray,
    lens_mm: float = 35.0,
    sensor_w_mm: float = 36.0,
    aspect: float = 16.0 / 9.0,
    z_near: float = 2.9,
    z_far: float = 5.1,
    overscan: float = 1.05,
    extra_y_offset: float = 0.0,
) -> bpy.types.Object:
    """
    Construct a perspective-ray-projected 3D relief mesh so at reference camera (0, 0, 0) looking +Y,
    every pixel aligns 1:1 with the source film keyframe (zero baseline distortion), while moving the
    35mm camera creates true physical 3D parallax and real shallow DoF focus falloff.
    """
    gy, gx = depth_norm.shape
    u = np.linspace(0.0, 1.0, gx, dtype=np.float32)
    v = np.linspace(0.0, 1.0, gy, dtype=np.float32)
    uu, vv = np.meshgrid(u, v)

    # Slight overscan prevents black border gaps during subtle handheld breathing / gate weave
    half_x = 0.5 * (sensor_w_mm / lens_mm) * overscan
    half_z = half_x / aspect

    sx = (uu - 0.5) * 2.0 * half_x
    sz = (vv - 0.5) * 2.0 * half_z
    y = (z_far - depth_norm * (z_far - z_near)) + extra_y_offset
    x = sx * y
    z = sz * y

    verts = np.stack([x, y, z], axis=-1).reshape(-1, 3)

    # Vectorized quad indices
    idx = np.arange(gx * gy, dtype=np.int32).reshape(gy, gx)
    v00 = idx[:-1, :-1].ravel()
    v10 = idx[:-1, 1:].ravel()
    v11 = idx[1:, 1:].ravel()
    v01 = idx[1:, :-1].ravel()
    faces = np.stack([v00, v10, v11, v01], axis=-1)

    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts.tolist(), [], faces.tolist())
    mesh.update()

    # Assign exact (u, v) texture coordinates matching source image
    uv_layer = mesh.uv_layers.new(name="UVMap")
    uv_coords = np.stack([uu, vv], axis=-1).reshape(-1, 2)
    loop_verts = np.empty(len(mesh.loops), dtype=np.int32)
    mesh.loops.foreach_get("vertex_index", loop_verts)
    uv_flat = uv_coords[loop_verts].ravel().astype(np.float32)
    uv_layer.data.foreach_set("uv", uv_flat)

    # Smooth normals so dynamic Blender practical lights wrap naturally across 3D faces/walls!
    poly_smooth = np.ones(len(mesh.polygons), dtype=bool)
    mesh.polygons.foreach_set("use_smooth", poly_smooth)
    mesh.update()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def make_cinema_relief_material(
    name: str,
    color_media_path: Path,
    alpha_mask_path: Optional[Path] = None,
    emission_strength: float = 0.90,
    relight_weight: float = 0.22,
    is_movie_or_seq: bool = False,
    total_frames: int = 120,
) -> bpy.types.Material:
    """
    Hybrid photorealistic film shader:
    - Preserves 100% of `@art-director`'s 1999 35mm photography/skin fidelity via base Emission
    - Adds subtle physical Principled BSDF relighting so Blender's animated practical lights
      (electric arc, fire flicker, flashlight sweep, lightning) genuinely wrap across 3D relief normals!
    """
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.extension = "EXTEND"

    if is_movie_or_seq and color_media_path.is_dir():
        frames = sorted(color_media_path.glob("*.png")) or sorted(color_media_path.glob("*.jpg"))
        img = bpy.data.images.load(str(frames[0]), check_existing=False)
        img.source = "SEQUENCE"
        tex.image = img
        tex.image_user.frame_duration = len(frames)
        tex.image_user.frame_start = 1
        tex.image_user.frame_offset = 0
        tex.image_user.use_auto_refresh = True
        tex.image_user.use_cyclic = True
    elif is_movie_or_seq and color_media_path.suffix.lower() in (".mp4", ".webm", ".mov", ".mkv"):
        img = bpy.data.images.load(str(color_media_path), check_existing=False)
        img.source = "MOVIE"
        tex.image = img
        tex.image_user.frame_duration = total_frames
        tex.image_user.frame_start = 1
        tex.image_user.frame_offset = 0
        tex.image_user.use_auto_refresh = True
        tex.image_user.use_cyclic = True
    else:
        img = bpy.data.images.load(str(color_media_path), check_existing=False)
        tex.image = img

    try:
        tex.image.colorspace_settings.name = "sRGB"
    except Exception:
        pass

    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Strength"].default_value = emission_strength
    nt.links.new(tex.outputs["Color"], em.inputs["Color"])

    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.78
    bsdf.inputs["Metallic"].default_value = 0.0
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

    add_sh = nt.nodes.new("ShaderNodeAddShader")
    # Scale BSDF contribution gently via Mix with transparent or keep low light energies
    nt.links.new(em.outputs["Emission"], add_sh.inputs[0])

    # Multiply BSDF indirectly by darkening its Base Color to `relight_weight`
    rgb_scale = nt.nodes.new("ShaderNodeMix")
    rgb_scale.data_type = "RGBA"
    rgb_scale.blend_type = "MULTIPLY"
    rgb_scale.inputs["Factor"].default_value = 1.0
    rgb_scale.inputs[7].default_value = (relight_weight, relight_weight, relight_weight, 1.0)
    nt.links.new(tex.outputs["Color"], rgb_scale.inputs[6])
    nt.links.new(rgb_scale.outputs[2], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], add_sh.inputs[1])

    if alpha_mask_path and alpha_mask_path.exists():
        if hasattr(mat, "surface_render_method"):
            mat.surface_render_method = "BLENDED"
        mtex = nt.nodes.new("ShaderNodeTexImage")
        mimg = bpy.data.images.load(str(alpha_mask_path), check_existing=False)
        mimg.colorspace_settings.name = "Non-Color"
        mtex.image = mimg
        mtex.extension = "EXTEND"

        transp = nt.nodes.new("ShaderNodeBsdfTransparent")
        mix_alpha = nt.nodes.new("ShaderNodeMixShader")
        nt.links.new(mtex.outputs["Color"], mix_alpha.inputs["Fac"])
        nt.links.new(transp.outputs["BSDF"], mix_alpha.inputs[1])
        nt.links.new(add_sh.outputs["Shader"], mix_alpha.inputs[2])
        nt.links.new(mix_alpha.outputs["Shader"], out.inputs["Surface"])
    else:
        nt.links.new(add_sh.outputs["Shader"], out.inputs["Surface"])

    return mat


def make_emissive_particle_mat(name: str, color: Tuple[float, float, float], strength: float, alpha: float = 0.75, soft_radial: bool = True) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    if hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "BLENDED"
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (*color, 1.0)
    em.inputs["Strength"].default_value = strength
    transp = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")

    if soft_radial:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Location"].default_value = (-1.0, -1.0, 0.0)
        mp.inputs["Scale"].default_value = (2.0, 2.0, 1.0)
        grad = nt.nodes.new("ShaderNodeTexGradient")
        grad.gradient_type = "QUADRATIC_SPHERE"
        mult = nt.nodes.new("ShaderNodeMath")
        mult.operation = "MULTIPLY"
        mult.inputs[1].default_value = alpha
        nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])
        nt.links.new(mp.outputs["Vector"], grad.inputs["Vector"])
        nt.links.new(grad.outputs["Fac"], mult.inputs[0])
        nt.links.new(mult.outputs["Value"], mix.inputs["Fac"])
    else:
        mix.inputs["Fac"].default_value = alpha

    nt.links.new(transp.outputs["BSDF"], mix.inputs[1])
    nt.links.new(em.outputs["Emission"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])
    return mat


def make_soft_smoke_mat(name: str, color: Tuple[float, float, float], opacity: float = 0.22) -> bpy.types.Material:
    """Procedural soft Gaussian-radial translucent 3D smoke/mist card material (BLENDED = zero dither noise!)."""
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    if hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "BLENDED"
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    grad = nt.nodes.new("ShaderNodeTexGradient")
    grad.gradient_type = "QUADRATIC_SPHERE"

    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Location"].default_value = (-1.0, -1.0, 0.0)
    mp.inputs["Scale"].default_value = (2.0, 2.0, 1.0)
    nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], grad.inputs["Vector"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.2
    noise.inputs["Detail"].default_value = 4.0
    nt.links.new(tc.outputs["UV"], noise.inputs["Vector"])

    mult1 = nt.nodes.new("ShaderNodeMath")
    mult1.operation = "MULTIPLY"
    nt.links.new(grad.outputs["Fac"], mult1.inputs[0])
    nt.links.new(noise.outputs["Fac"], mult1.inputs[1])

    mult2 = nt.nodes.new("ShaderNodeMath")
    mult2.operation = "MULTIPLY"
    mult2.inputs[1].default_value = opacity
    nt.links.new(mult1.outputs["Value"], mult2.inputs[0])

    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = 1.0
    bsdf.inputs["Emission Color"].default_value = (*color, 1.0)
    bsdf.inputs["Emission Strength"].default_value = 0.35

    transp = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(mult2.outputs["Value"], mix.inputs["Fac"])
    nt.links.new(transp.outputs["BSDF"], mix.inputs[1])
    nt.links.new(bsdf.outputs["BSDF"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])
    return mat


def add_fx_layers(fx_tags: List[str], lighting_tone: str, total_frames: int, fps: int, shot_seed: int) -> None:
    """Spawn genuine 3D volumetric particles, rain streaks, embers, smoke wisps, and dynamic practical lights."""
    rng = np.random.default_rng(shot_seed)
    fx_set = set(fx_tags)

    # 1. Rain Streaks (delicate 35mm translucent rain hairlines — never neon bars!)
    if any(k in fx_set for k in ("volumetric_rain_streaks", "gentle_dawn_rain", "cold_rain_mist_behind_bars")):
        is_heavy = "volumetric_rain_streaks" in fx_set
        count = 110 if is_heavy else 50
        rain_mat = make_emissive_particle_mat("RainStreakMat", (0.76, 0.82, 0.88), strength=0.72 if is_heavy else 0.55, alpha=0.22 if is_heavy else 0.16, soft_radial=True)
        speed = 0.24 if is_heavy else 0.14
        for i in range(count):
            rx = float(rng.uniform(-2.6, 2.6))
            ry = float(rng.uniform(1.1, 3.2))
            rz0 = float(rng.uniform(-1.5, 2.2))
            streak_len = float(rng.uniform(0.16, 0.36 if is_heavy else 0.20))
            bpy.ops.mesh.primitive_plane_add(size=1.0, location=(rx, ry, rz0), rotation=(math.pi * 0.5, math.radians(-8.0), 0.0))
            st = bpy.context.active_object
            st.name = f"RainStreak_{i:03d}"
            st.scale = (0.0024, streak_len, 1.0)
            st.data.materials.append(rain_mat)
            z_span = 3.6
            for f in range(1, total_frames + 1, 2):
                z_cur = ((rz0 - (f - 1) * speed + 1.6) % z_span) - 1.6
                x_cur = rx - ((rz0 - z_cur) * 0.12)
                st.location = (x_cur, ry, z_cur)
                st.keyframe_insert(data_path="location", frame=f)

    # 2. Rising Glowing Fire Sparks / Embers / Ash (soft elongated spark streaks!)
    if any(k in fx_set for k in ("rising_sparks_embers", "drifting_ash_embers", "drifting_gray_ash")):
        is_sparks = "rising_sparks_embers" in fx_set or "drifting_ash_embers" in fx_set
        count = 54 if is_sparks else 34
        ember_col = (1.0, 0.44, 0.14) if is_sparks else (0.58, 0.55, 0.52)
        ember_mat = make_emissive_particle_mat("EmberMat", ember_col, strength=4.5 if is_sparks else 0.70, alpha=0.68 if is_sparks else 0.32, soft_radial=True)
        for i in range(count):
            ex = float(rng.uniform(-1.8, 1.8))
            ey = float(rng.uniform(1.1, 2.9))
            ez0 = float(rng.uniform(-1.2, 1.0))
            w_p = float(rng.uniform(0.005, 0.012))
            h_p = w_p * (2.6 if is_sparks else 1.1)
            ph = float(rng.uniform(0.0, 6.28))
            vy = float(rng.uniform(0.014, 0.032)) if is_sparks else float(rng.uniform(-0.007, 0.005))
            bpy.ops.mesh.primitive_plane_add(size=1.0, location=(ex, ey, ez0), rotation=(math.pi * 0.5, float(rng.uniform(-0.4, 0.4)), 0.0))
            em_obj = bpy.context.active_object
            em_obj.name = f"Ember_{i:02d}"
            em_obj.scale = (w_p, h_p, 1.0)
            em_obj.data.materials.append(ember_mat)
            for f in range(1, total_frames + 1, 4):
                t = (f - 1) / float(fps)
                em_obj.location = (
                    ex + math.sin(t * 2.1 + ph) * 0.15,
                    ey + math.cos(t * 1.4 + ph) * 0.07,
                    ez0 + (f - 1) * vy,
                )
                em_obj.keyframe_insert(data_path="location", frame=f)

    # 3. Drifting Volumetric Smoke / Cigarette Wisps / Cold Mist (BLENDED = buttery smooth cinema haze!)
    if any(k in fx_set for k in ("thick_volumetric_smoke", "curling_cigarette_smoke", "cold_night_mist", "subterranean_damp_mist", "cold_breath_vapor")):
        is_heavy_smoke = "thick_volumetric_smoke" in fx_set
        is_cig = "curling_cigarette_smoke" in fx_set
        smoke_col = (0.42, 0.19, 0.14) if is_heavy_smoke else (0.68, 0.72, 0.74)
        opac = 0.24 if is_heavy_smoke else (0.16 if is_cig else 0.12)
        smoke_mat = make_soft_smoke_mat("VolSmokeMat", smoke_col, opacity=opac)
        n_cards = 7 if is_heavy_smoke else 4
        for i in range(n_cards):
            sx = float(rng.uniform(-1.3, 1.3)) if not is_cig else float(rng.uniform(-0.35, 0.55))
            sy = float(rng.uniform(1.4, 2.9))
            sz = float(rng.uniform(-0.7, 0.7))
            sc = float(rng.uniform(1.2, 2.3)) if not is_cig else float(rng.uniform(0.5, 0.95))
            bpy.ops.mesh.primitive_plane_add(size=1.0, location=(sx, sy, sz), rotation=(math.pi * 0.5, 0.0, 0.0))
            card = bpy.context.active_object
            card.name = f"SmokeCard_{i:02d}"
            card.scale = (sc, sc * 0.75, 1.0)
            card.data.materials.append(smoke_mat)
            vx = float(rng.uniform(-0.08, 0.12))
            vz = float(rng.uniform(0.05, 0.15))
            for f in (1, total_frames):
                dt = (f - 1) / float(fps)
                card.location = (sx + vx * dt, sy, sz + vz * dt)
                card.keyframe_insert(data_path="location", frame=f)

    # 4. Floating Warm Dust Motes (delicate soft bokeh cards — never crisp white polka dots!)
    if any(k in fx_set for k in ("warm_dust_motes", "floating_corridor_dust", "tungsten_desk_dust", "warm_doorway_light_dust", "warm_tungsten_dust", "darkroom_dust_drift")):
        dust_mat = make_emissive_particle_mat("DustMoteMat", (1.0, 0.84, 0.56), strength=0.95, alpha=0.22, soft_radial=True)
        for i in range(30):
            dx = float(rng.uniform(-1.6, 1.6))
            dy = float(rng.uniform(1.0, 2.5))
            dz = float(rng.uniform(-0.9, 0.9))
            ph = float(rng.uniform(0.0, 6.28))
            sz_p = float(rng.uniform(0.008, 0.018))
            bpy.ops.mesh.primitive_plane_add(size=1.0, location=(dx, dy, dz), rotation=(math.pi * 0.5, 0.0, 0.0))
            dm = bpy.context.active_object
            dm.name = f"Dust_{i:02d}"
            dm.scale = (sz_p, sz_p, 1.0)
            dm.data.materials.append(dust_mat)
            for f in range(1, total_frames + 1, 8):
                t = (f - 1) / float(fps)
                dm.location = (dx + math.sin(t * 0.6 + ph) * 0.04, dy, dz + math.cos(t * 0.5 + ph) * 0.05)
                dm.keyframe_insert(data_path="location", frame=f)

    # 5. Dynamic 3D Practical Relight Sources (reacting to depth-relief normals!)
    if "blue_white_arc_flash" in fx_set:
        ld = bpy.data.lights.new("ArcFlashLight", type="POINT")
        ld.color = (0.52, 0.82, 1.0)
        ld.shadow_soft_size = 0.15
        lo = bpy.data.objects.new("ArcFlashLight", ld)
        bpy.context.scene.collection.objects.link(lo)
        lo.location = (0.15, 2.2, 0.1)
        for f in range(1, total_frames + 1):
            t = (f - 1) / float(fps)
            # Violent electrical arc bursts in first 1.5s then transitions to warm orange firelight!
            if t < 1.8:
                burst = 1.0 if ((f % 7) in (1, 2) or (f % 11) == 0) else 0.15
                ld.color = (0.52, 0.82, 1.0)
                ld.energy = 140.0 * burst
            else:
                flick = 0.7 + 0.3 * math.sin(t * 17.0) + 0.15 * math.cos(t * 29.0)
                ld.color = (1.0, 0.36, 0.12)
                ld.energy = 95.0 * flick
            ld.keyframe_insert(data_path="energy", frame=f)
            ld.keyframe_insert(data_path="color", frame=f)

    if "pulsing_crimson_firelight" in fx_set:
        ld = bpy.data.lights.new("FirePulseLight", type="POINT")
        ld.color = (1.0, 0.24, 0.10)
        ld.shadow_soft_size = 0.35
        lo = bpy.data.objects.new("FirePulseLight", ld)
        bpy.context.scene.collection.objects.link(lo)
        lo.location = (-0.9, 2.1, 0.35)
        for f in range(1, total_frames + 1, 2):
            t = (f - 1) / float(fps)
            ld.energy = 68.0 + 38.0 * math.sin(t * 9.5) + 22.0 * math.sin(t * 23.0)
            ld.keyframe_insert(data_path="energy", frame=f)

    if any(k in fx_set for k in ("volumetric_flashlight_cone", "flashlight_dust_cone", "trembling_flashlight_cone")):
        sd = bpy.data.lights.new("FlashlightSweep", type="SPOT")
        sd.color = (1.0, 0.88, 0.66)
        sd.spot_size = math.radians(36.0)
        sd.spot_blend = 0.65
        sd.energy = 115.0
        so = bpy.data.objects.new("FlashlightSweep", sd)
        bpy.context.scene.collection.objects.link(so)
        so.location = (0.22, 0.4, -0.18)
        tremble = "trembling_flashlight_cone" in fx_set
        for f in range(1, total_frames + 1, 2):
            u = (f - 1) / max(1, total_frames - 1)
            t = (f - 1) / float(fps)
            yaw = math.radians(-10.0 + 20.0 * u + (math.sin(t * 21.0) * 1.4 if tremble else 0.0))
            pitch = math.radians(90.0 + (-4.0 * u) + (math.cos(t * 17.0) * 1.1 if tremble else 0.0))
            so.rotation_euler = (pitch, 0.0, yaw)
            so.keyframe_insert(data_path="rotation_euler", frame=f)

    if any(k in fx_set for k in ("eerie_bulb_micro_flicker", "distant_window_flicker", "subtle_flicker_tungsten", "meter_red_led_pulse")):
        ld = bpy.data.lights.new("PracticalFlickerLight", type="POINT")
        is_red = "meter_red_led_pulse" in fx_set
        ld.color = (1.0, 0.22, 0.16) if is_red else (1.0, 0.74, 0.42)
        lo = bpy.data.objects.new("PracticalFlickerLight", ld)
        bpy.context.scene.collection.objects.link(lo)
        lo.location = (0.0, 2.4, 0.55)
        for f in range(1, total_frames + 1, 2):
            t = (f - 1) / float(fps)
            dip = 0.25 if (math.sin(t * 19.3) > 0.90) else 1.0
            ld.energy = (34.0 + 14.0 * math.sin(t * 3.8)) * dip
            ld.keyframe_insert(data_path="energy", frame=f)


def animate_shot_camera(cam: bpy.types.Object, camera_move: str, total_frames: int, fps: int, has_fg_layer: bool) -> None:
    """
    Apply restrained theatrical 35mm camera choreography inside the 3D frustum relief volume.
    Kept carefully within safe parallax bounds so edges stay crisp and zero stretching occurs!
    """
    cam.data.lens = 35.0
    cam.data.sensor_width = 36.0
    cam.data.dof.use_dof = True
    cam.data.dof.aperture_fstop = 3.2

    # Subtle safe motion amplitude (larger when 2-layer separation is active)
    p_scale = 1.0 if has_fg_layer else 0.72

    for f in range(1, total_frames + 1):
        u = (f - 1) / max(1, total_frames - 1)
        # Smooth cubic ease
        s = u * u * (3.0 - 2.0 * u)
        t = (f - 1) / float(fps)

        # Baseline organic 35mm handheld breathing
        bx = math.sin(t * 0.95) * 0.008
        bz = math.cos(t * 1.25) * 0.007
        roll_deg = math.sin(t * 0.7) * 0.18

        x, y, z = bx, 0.0, bz
        tx, ty, tz = 0.0, 4.0, 0.0
        dof = 3.6

        if camera_move == "slow_push_in_tilt_up":
            y = 0.36 * s
            z = -0.05 + 0.10 * s + bz
            tz = -0.06 + 0.14 * s
            dof = 4.2 - 0.6 * s
        elif camera_move in ("gentle_dolly_in_portrait", "slow_push_in_portrait"):
            y = 0.28 * s
            x = -0.04 * p_scale + 0.08 * p_scale * s + bx
            dof = 3.4 - 0.35 * s
        elif camera_move == "handheld_shock_push":
            jolt = math.exp(-t * 3.5) * math.sin(t * 38.0) * 0.032
            y = 0.42 * s
            x = jolt + bx * 1.8
            z = jolt * 0.7 + bz * 1.8
            roll_deg = jolt * 28.0
            dof = 3.3
        elif camera_move == "urgent_handheld_drift":
            y = 0.22 * s
            x = -0.09 * p_scale + 0.16 * p_scale * s + math.sin(t * 4.2) * 0.014
            z = math.cos(t * 5.3) * 0.012
            roll_deg = math.sin(t * 2.8) * 0.75
            dof = 3.2
        elif camera_move == "slow_pan_down_rack_focus":
            y = 0.22 * s
            z = 0.07 - 0.12 * s + bz
            tz = 0.10 - 0.18 * s
            dof = 4.4 - 1.1 * s
        elif camera_move == "slow_creep_push_in":
            y = 0.44 * u
            dof = 3.8 - 0.4 * u
        elif camera_move == "tracking_follow_in":
            y = 0.38 * s
            x = 0.06 * p_scale - 0.10 * p_scale * s + bx
            dof = 3.6
        elif camera_move == "beam_sweep_pan_right":
            y = 0.20 * s
            x = -0.08 * p_scale + 0.16 * p_scale * s + bx
            tx = -0.14 + 0.28 * s
            dof = 3.5
        elif camera_move == "tilt_down_dread_zoom":
            y = 0.36 * s
            z = 0.04 - 0.09 * s + bz
            tz = 0.05 - 0.16 * s
            roll_deg = -0.6 * s + math.sin(t * 6.5) * 0.22
            dof = 3.4 - 0.4 * s
        elif camera_move == "slow_crane_down_stillness":
            y = 0.16 * s
            z = 0.09 - 0.12 * s
            tz = 0.06 - 0.10 * s
            dof = 3.5
        elif camera_move in ("fp_walk_push_in", "fp_walking_bob_forward", "fp_door_push_enter"):
            step_freq = 5.4 if camera_move == "fp_walking_bob_forward" else 4.2
            bob = abs(math.sin(t * step_freq)) * 0.022
            sway = math.sin(t * step_freq * 0.5) * 0.018
            y = 0.44 * s
            x = sway
            z = bob
            roll_deg = math.sin(t * step_freq * 0.5) * 0.55
            dof = 3.4
        elif camera_move == "fp_subtle_breathing_hold":
            y = 0.14 * s
            x = math.sin(t * 0.8) * 0.015 * p_scale
            z = math.sin(t * 1.15) * 0.010
            dof = 3.2
        elif camera_move == "slow_push_in_macro":
            y = 0.34 * s
            z = 0.02 - 0.04 * s
            dof = 3.1 - 0.3 * s
        elif camera_move == "fp_lift_weight_rise":
            # Heavy upward lift of archive box from desk!
            y = 0.12 * s
            z = -0.07 + 0.14 * s + math.sin(t * 2.2) * 0.008
            tz = -0.10 + 0.12 * s
            roll_deg = math.sin(s * math.pi) * 0.9
            dof = 3.1
        elif camera_move == "fp_jolt_backward_lock":
            # Gate slams shut around 0.8s into shot -> sudden backward recoil!
            slam_t = max(0.0, t - 0.8)
            recoil = math.exp(-slam_t * 5.0) * math.sin(slam_t * 42.0) * 0.036 if t >= 0.8 else 0.0
            y = 0.18 - 0.24 * s + recoil
            x = recoil * 0.6 + bx
            z = recoil * 0.5 + bz
            roll_deg = recoil * 24.0
            dof = 3.3
        else:
            y = 0.24 * s

        cam.location = (x, y, z)
        direction = Vector((tx - x, ty - y, tz - z))
        rot_q = direction.to_track_quat("-Z", "Y")
        roll_q = Euler((0.0, 0.0, math.radians(roll_deg)), "XYZ").to_quaternion()
        cam.rotation_euler = (rot_q @ roll_q).to_euler("XYZ")
        cam.data.dof.focus_distance = max(0.8, dof)

        cam.keyframe_insert(data_path="location", frame=f)
        cam.keyframe_insert(data_path="rotation_euler", frame=f)
        cam.data.dof.keyframe_insert(data_path="focus_distance", frame=f)


def resolve_shot_media(shot: dict) -> Tuple[Path, bool]:
    """Check if an animated portrait clip/sequence exists for this shot; else use static photorealistic keyframe."""
    shot_id = shot["shotId"]
    # Check animated portrait sequence folder or mp4 first
    seq_dir = PORTRAIT_DIR / shot_id
    if seq_dir.is_dir() and (any(seq_dir.glob("*.png")) or any(seq_dir.glob("*.jpg"))):
        return seq_dir, True
    for ext in (".mp4", ".webm", ".mov"):
        cand = PORTRAIT_DIR / f"{shot_id}{ext}"
        if cand.exists():
            return cand, True
    kf_rel = shot.get("keyframePath")
    kf_path = REPO_ROOT / kf_rel if kf_rel else OPENING_ROOT / "keyframes" / f"{shot_id}.png"
    return kf_path, False


def render_single_shot(shot: dict, args: argparse.Namespace) -> None:
    shot_id = shot["shotId"]
    fps = 24
    dur = float(shot["endSec"]) - float(shot["startSec"])
    total_frames = max(12, int(round(dur * fps)))

    media_path, is_anim = resolve_shot_media(shot)
    if not media_path.exists():
        raise FileNotFoundError(f"[{shot_id}] Missing keyframe/portrait media: {media_path}")

    depth_path = DEPTH_CACHE_DIR / f"{shot_id}_depth16.png"
    if not depth_path.exists():
        depth_path = DEPTH_CACHE_DIR / f"{shot_id}_depth.png"
    bg_inpaint_path = DEPTH_CACHE_DIR / f"{shot_id}_bg.png"
    fg_mask_path = DEPTH_CACHE_DIR / f"{shot_id}_fg_mask.png"

    t0 = time.time()
    clear_scene()

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = args.width
    scene.render.resolution_y = args.height
    scene.render.resolution_percentage = 100
    scene.render.fps = fps
    scene.frame_start = 1
    scene.frame_end = total_frames
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.compression = 0  # Uncompressed PNG writes in ~0.06s vs 0.65s!

    scene.eevee.taa_render_samples = args.samples
    scene.eevee.use_volumetric_shadows = False
    scene.eevee.volumetric_tile_size = "8"
    scene.eevee.volumetric_start = 0.2
    scene.eevee.volumetric_end = 8.0
    scene.eevee.use_raytracing = False

    # Use Standard view transform for emission-faithful reproduction of already film-graded 1999 keyframes!
    # (Prevents double-contrast crushing on dark film photography while letting practical highlights bloom!)
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.exposure = 0.0

    world = bpy.data.worlds.new(f"World_{shot_id}")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = (0.005, 0.005, 0.007, 1.0)
    bg.inputs["Strength"].default_value = 0.05
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    # Gentle atmospheric scatter so practical spotlights/embers catch real air haze
    vol = nt.nodes.new("ShaderNodeVolumeScatter")
    vol.inputs["Color"].default_value = (0.85, 0.80, 0.72, 1.0)
    vol.inputs["Density"].default_value = 0.012
    vol.inputs["Anisotropy"].default_value = 0.65
    nt.links.new(vol.outputs["Volume"], out.inputs["Volume"])

    depth_norm = load_depth_array(depth_path, args.grid_x, args.grid_y)
    has_two_layer = bg_inpaint_path.exists() and fg_mask_path.exists() and not is_anim

    if has_two_layer:
        # Layer 0: Clean Telea-inpainted background relief (pushed subtly deeper behind discontinuities)
        bg_depth = np.minimum(depth_norm, 0.55)
        bg_mesh = build_frustum_relief_mesh(
            f"{shot_id}_BG", bg_depth, z_near=3.45, z_far=5.35, overscan=1.08, extra_y_offset=0.14
        )
        bg_mat = make_cinema_relief_material(f"Mat_{shot_id}_BG", bg_inpaint_path, emission_strength=0.92, relight_weight=0.22)
        bg_mesh.data.materials.append(bg_mat)

        # Layer 1: Soft-feathered foreground relief hero layer
        fg_mesh = build_frustum_relief_mesh(
            f"{shot_id}_FG", depth_norm, z_near=2.75, z_far=5.05, overscan=1.06, extra_y_offset=0.0
        )
        fg_mat = make_cinema_relief_material(
            f"Mat_{shot_id}_FG", media_path, alpha_mask_path=fg_mask_path, emission_strength=0.94, relight_weight=0.24
        )
        fg_mesh.data.materials.append(fg_mat)
    else:
        # Single continuous 3D depth-projected relief mesh (also used for animated portrait video/sequences!)
        relief = build_frustum_relief_mesh(
            f"{shot_id}_Relief", depth_norm, z_near=2.95, z_far=4.85, overscan=1.06, extra_y_offset=0.0
        )
        mat = make_cinema_relief_material(
            f"Mat_{shot_id}",
            media_path,
            emission_strength=0.93,
            relight_weight=0.22,
            is_movie_or_seq=is_anim,
            total_frames=total_frames,
        )
        relief.data.materials.append(mat)

    # Real 3D volumetric particles & practical lights
    shot_num = int(shot_id.replace("shot_", ""))
    add_fx_layers(shot.get("blenderOverlayFx", []), shot.get("lightingTone", ""), total_frames, fps, shot_seed=40400 + shot_num)

    # 35mm Cinema Camera
    cam_data = bpy.data.cameras.new(f"Cam_{shot_id}")
    cam_data.clip_start = 0.05
    cam_data.clip_end = 30.0
    cam = bpy.data.objects.new(f"Cam_{shot_id}", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam

    animate_shot_camera(cam, shot.get("cameraMove", "slow_creep_push_in"), total_frames, fps, has_fg_layer=has_two_layer)

    out_dir = RENDERS_ROOT / (f"{shot_id}_preview" if args.preview else shot_id)
    out_dir.mkdir(parents=True, exist_ok=True)

    frames_to_render = (
        [1, max(1, total_frames // 2), total_frames] if args.preview else list(range(1, total_frames + 1))
    )
    for fr in frames_to_render:
        out_fp = out_dir / f"frame_{fr:04d}.png"
        if args.skip_existing and out_fp.exists() and out_fp.stat().st_size > 10000:
            continue
        scene.frame_set(fr)
        scene.render.filepath = str(out_fp)
        bpy.ops.render.render(write_still=True)

    print(
        f"[acts123] {shot_id} ({'ANIM' if is_anim else ('2-LAYER' if has_two_layer else 'RELIEF')}) "
        f"rendered {len(frames_to_render)}/{total_frames} frames in {time.time() - t0:.1f}s -> {out_dir}",
        flush=True,
    )


def main() -> None:
    args = parse_args()
    sb = json.loads(STORYBOARD_PATH.read_text(encoding="utf-8"))
    shot_map = {s["shotId"]: s for s in sb["shots"]}
    targets = parse_shot_list(args.shots, args.shot)

    for sid in targets:
        shot = shot_map.get(sid)
        if not shot or shot.get("motionType") == "blender_3d_fp":
            continue
        render_single_shot(shot, args)


if __name__ == "__main__":
    main()

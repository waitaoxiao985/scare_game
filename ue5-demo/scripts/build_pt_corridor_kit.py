# -*- coding: utf-8 -*-
r"""
Xingfuli 404 (1999) — UE5 Nanite/Lumen P.T.-Grade Modular Corridor Kit
Blender 4.5.17 headless builder + FBX exporter + Cycles RTX 4060 Look-Dev Renderer.

Run:
  F:\Blender\blender-4.5.17-windows-x64\blender.exe -b --factory-startup -P d:\scare_game\ue5-demo\scripts\build_pt_corridor_kit.py -- [options]

Options:
  --geometry-only         Build all 10 modular meshes, export FBX + mesh_manifest.json, skip Cycles renders
  --render-only           Build meshes & assemble L-corridor, skip FBX export, render Look-Dev shots
  --samples <N>           Cycles sample count (default: 112)
  --render-dir <path>     Output directory for 1280x720 Cycles Look-Dev PNG screenshots
"""

import os
import sys
import json
import math
import time
import glob
import random
import argparse

import bpy
import bmesh
from mathutils import Vector, Matrix, Euler


# ==============================================================================
# 0. PATHS & MODULAR ARCHITECTURAL CONSTANTS
# ==============================================================================

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
DEMO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
RAW_ASSETS_DIR = os.path.join(DEMO_ROOT, "RawAssets")
MESH_OUT_DIR = os.path.join(RAW_ASSETS_DIR, "Meshes")
ASSET_MANIFEST_PATH = os.path.join(RAW_ASSETS_DIR, "asset_manifest.json")
MESH_MANIFEST_PATH = os.path.join(MESH_OUT_DIR, "mesh_manifest.json")

# Core Architectural Dimensions (meters; exported to UE5 centimeters via FBX_SCALE_ALL)
BAY_W = 3.20            # Standard side wall / floor / ceiling module length
END_W = 2.40            # Clear corridor width (claustrophobic P.T. / 1999 SOE dorm proportion)
END_OUTER_W = 2.88      # End bay outer span covering 2x0.24m side wall thickness
WALL_H = 3.10           # Clear ceiling slab underside height
WALL_T = 0.24           # Real 240mm Chinese brick masonry wall ("二四墙")
FLOOR_W = 2.88          # Floor & ceiling slab width (2.40m clear + 2x0.24m wall tuck)
BASEBOARD_H = 0.16      # Stepped cement baseboard height
DADO_H = 1.25           # 1999 green oil-paint wainscot height
CORNICE_H = 2.94        # Ceiling crown molding start Z
BEAM_DROP = 0.28        # Dropped reinforced concrete beam depth (soffit at Z=2.82m)

# Unified Semantic Material Slot Catalog (21 slots aligned 1:1 with asset_manifest.json!)
# Tuple: (slot_name, pbr_asset_id, tint_rgb, tint_strength, base_rough, base_metal, default_tile)
MATERIAL_SLOTS = [
    ("MI_Wall_PlasterUpper",      "wall_plaster_upper",       (0.88, 0.85, 0.78), 0.35, 0.86, 0.00, 0.50),
    ("MI_Wall_PlasterDamaged",    "wall_plaster_damaged",     (0.84, 0.80, 0.75), 0.30, 0.90, 0.00, 0.65),
    ("MI_Wall_WainscotDamp",      "wall_wainscot_damp",       (0.28, 0.42, 0.32), 0.88, 0.44, 0.00, 0.55),
    ("MI_Brick_WeatheredRed",     "brick_weathered_red",      (0.82, 0.74, 0.70), 0.25, 0.86, 0.00, 0.85),
    ("MI_Concrete_StructuralDamp","concrete_structural_damp", (0.68, 0.67, 0.63), 0.35, 0.78, 0.00, 0.55),
    ("MI_Ceiling_ConcreteMold",   "ceiling_concrete_mold",    (0.74, 0.73, 0.67), 0.38, 0.88, 0.00, 0.50),
    ("MI_Floor_TerrazzoWorn",     "floor_terrazzo_worn",      (0.58, 0.58, 0.54), 0.55, 0.36, 0.00, 0.68),
    ("MI_Floor_ConcreteWorn",     "floor_concrete_worn",      (0.66, 0.66, 0.62), 0.38, 0.58, 0.00, 0.60),
    ("MI_Terrazzo_BrassStrip",    "metal_rusted_iron",        (0.64, 0.50, 0.22), 0.85, 0.34, 0.88, 1.50),
    ("MI_Wood_AgedDoor",          "wood_aged_door",           (0.56, 0.44, 0.34), 0.45, 0.58, 0.00, 0.75),
    ("MI_Wood_PeelingPaint",      "wood_peeling_paint",       (0.54, 0.56, 0.50), 0.45, 0.66, 0.00, 0.75),
    ("MI_Metal_GreenPaintedRust", "metal_green_painted_rust", (0.58, 0.72, 0.60), 0.32, 0.54, 0.55, 0.90),
    ("MI_Metal_RustedIron",       "metal_rusted_iron",        (0.74, 0.66, 0.60), 0.28, 0.68, 0.75, 1.25),
    ("MI_Metal_GalvanizedPipe",   "metal_rusted_iron",        (0.62, 0.65, 0.66), 0.78, 0.40, 0.84, 1.35),
    ("MI_Brass_Hardware",         "metal_rusted_iron",        (0.76, 0.58, 0.24), 0.90, 0.28, 0.92, 1.80),
    ("MI_Ceramic_Porcelain",      "wall_plaster_upper",       (0.84, 0.82, 0.76), 0.72, 0.20, 0.00, 1.40),
    ("MI_Glass_Dirty",            "glass_dirty",              (0.56, 0.64, 0.60), 0.00, 0.22, 0.00, 1.00),
    ("MI_Paper_Seal",             "wall_plaster_upper",       (0.86, 0.80, 0.66), 0.35, 0.86, 0.00, 1.60),
    ("MI_Emissive_Bulb",          "emissive_bulb",            (1.00, 0.70, 0.34), 0.00, 0.14, 0.00, 1.00),
    ("MI_Exterior_Brick",         "brick_weathered_red",      (0.62, 0.55, 0.52), 0.40, 0.88, 0.00, 0.45),
    ("MI_Exterior_WindowDark",    "glass_dirty",              (0.02, 0.03, 0.05), 0.00, 0.09, 0.12, 1.00),
    ("MI_Exterior_WindowWarm",    "emissive_window",          (0.98, 0.62, 0.26), 0.00, 0.25, 0.00, 1.00),
]

MAT_IDX = {item[0]: i for i, item in enumerate(MATERIAL_SLOTS)}
# Backwards-compatible aliases used inside geometry builders
MAT_IDX["MI_Wall_Plaster_Upper"]    = MAT_IDX["MI_Wall_PlasterUpper"]
MAT_IDX["MI_Wall_Wainscot_Green"]   = MAT_IDX["MI_Wall_WainscotDamp"]
MAT_IDX["MI_Wall_ExposedBrick"]     = MAT_IDX["MI_Brick_WeatheredRed"]
MAT_IDX["MI_Concrete_Structural"]   = MAT_IDX["MI_Concrete_StructuralDamp"]
MAT_IDX["MI_Ceiling_MoldyConcrete"] = MAT_IDX["MI_Ceiling_ConcreteMold"]
MAT_IDX["MI_Terrazzo_Floor"]        = MAT_IDX["MI_Floor_TerrazzoWorn"]
MAT_IDX["MI_Metal_GreenSteel"]      = MAT_IDX["MI_Metal_GreenPaintedRust"]


# ==============================================================================
# 1. DETERMINISTIC PROCEDURAL NOISE & BMESH CRAFT PRIMITIVES
# ==============================================================================

def hash3(x, y, z, seed=0):
    n = math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 19.19) * 43758.5453123
    return n - math.floor(n)


def smooth_noise_3d(x, y, z, seed=0):
    """Deterministic multi-frequency smooth organic displacement in [-1, 1]."""
    v1 = math.sin(x * 2.13 + y * 1.71 + z * 2.47 + seed * 1.3) * math.cos(x * 1.37 - z * 1.93 + seed)
    v2 = math.sin(x * 5.73 - y * 4.21 + z * 6.19 + seed * 2.7) * 0.5
    v3 = math.cos(x * 11.4 + y * 9.83 - z * 12.7 + seed * 4.1) * 0.25
    return (v1 + v2 + v3) / 1.75


def seam_weight_1d(val, v_min, v_max, margin=0.08):
    """Returns 0 at exact boundary seams (v_min, v_max), smoothly ramps to 1 inside."""
    d = min(abs(val - v_min), abs(v_max - val))
    if d <= 0.0:
        return 0.0
    t = min(1.0, d / margin)
    return t * t * (3.0 - 2.0 * t)


def ensure_bmesh_uv_layer(bm):
    uv_layer = bm.loops.layers.uv.active
    if uv_layer is None:
        uv_layer = bm.loops.layers.uv.new("UVMap")
    return uv_layer


def apply_metric_box_uv(bm, uv_scale=1.0):
    """
    Assign clean world/local-metric triplanar box UVs (1.0 UV = 1.0 meter * uv_scale).
    Ensures seamless 2K/4K PBR texture density across all modular bays with zero stretch.
    """
    uv_layer = ensure_bmesh_uv_layer(bm)
    bm.faces.ensure_lookup_table()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        if az >= ax and az >= ay:
            # Horizontal surfaces (floor, ceiling, sills, tops)
            for loop in f.loops:
                co = loop.vert.co
                loop[uv_layer].uv = (co.x * uv_scale, co.y * uv_scale)
        elif ay >= ax:
            # Front/back walls (normal along Y)
            for loop in f.loops:
                co = loop.vert.co
                loop[uv_layer].uv = (co.x * uv_scale, co.z * uv_scale)
        else:
            # Side walls/reveals (normal along X)
            for loop in f.loops:
                co = loop.vert.co
                loop[uv_layer].uv = (co.y * uv_scale, co.z * uv_scale)


def apply_auto_sharp_smoothing(bm, angle_deg=38.0):
    """Blender 4.5 smooth shading + sharp edge marking for crisp UE5 smoothing groups."""
    thresh = math.radians(angle_deg)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if len(e.link_faces) == 2:
            ang = e.calc_face_angle(0.0)
            e.smooth = (ang < thresh)
        else:
            e.smooth = False


def finalize_bmesh_to_object(bm, name, materials, uv_scale=1.0, sharp_deg=38.0):
    """Triangulate N-gons (for 100% FBX tangent space export), compute normals & UVs, prune unused slots."""
    ngons = [f for f in bm.faces if len(f.verts) > 4]
    if ngons:
        bmesh.ops.triangulate(bm, faces=ngons)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    apply_metric_box_uv(bm, uv_scale=uv_scale)
    apply_auto_sharp_smoothing(bm, angle_deg=sharp_deg)

    # Prune unused material indices to keep UE5 Material Slots clean & minimal!
    used_indices = sorted(set(f.material_index for f in bm.faces))
    if not used_indices:
        used_indices = [0]
    remap = {old_i: new_i for new_i, old_i in enumerate(used_indices)}
    for f in bm.faces:
        f.material_index = remap[f.material_index]

    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()

    for old_i in used_indices:
        mesh.materials.append(materials[old_i])

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def add_beveled_box(
    bm, center, size, mat_idx,
    bevel_width=0.006, segments=2, rot_euler=(0.0, 0.0, 0.0)
):
    """Create a solid box with real chamfered bevels (no razor 90-degree edges)."""
    sx, sy, sz = size
    cx, cy, cz = center
    mat = (
        Matrix.Translation((cx, cy, cz))
        @ Euler(rot_euler, 'XYZ').to_matrix().to_4x4()
        @ Matrix.Diagonal((sx, sy, sz, 1.0))
    )
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    verts = ret["verts"]
    vset = set(verts)
    faces = [f for f in bm.faces if all(v in vset for v in f.verts)]
    for f in faces:
        f.material_index = mat_idx

    if bevel_width > 0.0:
        max_b = min(sx, sy, sz) * 0.38
        bw = min(bevel_width, max_b)
        edges = list({e for f in faces for e in f.edges})
        bev = bmesh.ops.bevel(
            bm, geom=edges, offset=bw, offset_type='OFFSET',
            segments=segments, profile=0.5, affect='EDGES', clamp_overlap=True
        )
        for f in bev.get("faces", []):
            f.material_index = mat_idx
    return verts


def add_profile_extrusion_x(bm, profile_yz, x0, x1, mat_idx, bevel_ends=False):
    """
    Extrude a closed 2D (y, z) polygon profile along X from x0 to x1.
    Perfect for stepped baseboards, 3-step dado rails, concrete crown moldings, and sills.
    """
    n = len(profile_yz)
    v_start = [bm.verts.new((x0, y, z)) for (y, z) in profile_yz]
    v_end = [bm.verts.new((x1, y, z)) for (y, z) in profile_yz]
    new_faces = []
    for i in range(n):
        j = (i + 1) % n
        try:
            f = bm.faces.new((v_start[i], v_start[j], v_end[j], v_end[i]))
            f.material_index = mat_idx
            new_faces.append(f)
        except ValueError:
            pass
    try:
        f0 = bm.faces.new(list(reversed(v_start)))
        f0.material_index = mat_idx
        new_faces.append(f0)
    except ValueError:
        pass
    try:
        f1 = bm.faces.new(v_end)
        f1.material_index = mat_idx
        new_faces.append(f1)
    except ValueError:
        pass
    bmesh.ops.recalc_face_normals(bm, faces=new_faces)
    return new_faces


def add_cylinder_segment(bm, p0, p1, radius, mat_idx, segments=12, cap=True):
    """Create a cylinder between any 2 3D points (pipes, rebar, burglar bars, hinges)."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    diff = v1 - v0
    length = diff.length
    if length < 1e-5:
        return []
    mid = (v0 + v1) * 0.5
    z_axis = Vector((0.0, 0.0, 1.0))
    quat = z_axis.rotation_difference(diff.normalized())
    mat = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    ret = bmesh.ops.create_cone(
        bm, cap_ends=cap, cap_tris=False, segments=segments,
        radius1=radius, radius2=radius, depth=length, matrix=mat
    )
    vset = set(ret["verts"])
    for f in bm.faces:
        if all(v in vset for v in f.verts):
            f.material_index = mat_idx
    return ret["verts"]


def add_tube_along_points(bm, points, radius, mat_idx, segments=8, cap=True):
    """Sweep a smooth 3D tube along a polyline (sagging cloth wires, copper wire loops, bent stirrups)."""
    pts = [Vector(p) for p in points]
    if len(pts) < 2:
        return
    rings = []
    prev_up = Vector((0.0, 0.0, 1.0))
    for i, p in enumerate(pts):
        if i == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif i == len(pts) - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            tangent = (pts[i + 1] - pts[i - 1]).normalized()
        if abs(tangent.dot(prev_up)) > 0.96:
            prev_up = Vector((1.0, 0.0, 0.0))
        side = tangent.cross(prev_up).normalized()
        up = side.cross(tangent).normalized()
        prev_up = up

        ring = []
        for s in range(segments):
            ang = (2.0 * math.pi * s) / segments
            offset = (side * math.cos(ang) + up * math.sin(ang)) * radius
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)

    new_faces = []
    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(segments):
            sn = (s + 1) % segments
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.material_index = mat_idx
            new_faces.append(f)
    if cap:
        f0 = bm.faces.new(list(reversed(rings[0])))
        f0.material_index = mat_idx
        f1 = bm.faces.new(rings[-1])
        f1.material_index = mat_idx
        new_faces.extend([f0, f1])
    bmesh.ops.recalc_face_normals(bm, faces=new_faces)


def add_pipe_clamp(bm, pos, horizontal_x=True, pipe_r=0.011, mat_idx=None):
    """3D galvanized saddle pipe clamp with flange ears and screw heads."""
    if mat_idx is None:
        mat_idx = MAT_IDX["MI_Metal_RustedIron"]
    px, py, pz = pos
    # Curved strap collar
    if horizontal_x:
        add_cylinder_segment(bm, (px - 0.010, py, pz), (px + 0.010, py, pz), pipe_r + 0.0035, mat_idx, segments=10)
        # Top & bottom wall anchor ears
        add_beveled_box(bm, (px, py + pipe_r * 0.75, pz + pipe_r + 0.010), (0.018, 0.006, 0.018), mat_idx, 0.0015, 1)
        add_beveled_box(bm, (px, py + pipe_r * 0.75, pz - pipe_r - 0.010), (0.018, 0.006, 0.018), mat_idx, 0.0015, 1)
    else:
        add_cylinder_segment(bm, (px, py, pz - 0.010), (px, py, pz + 0.010), pipe_r + 0.0035, mat_idx, segments=10)
        add_beveled_box(bm, (px + pipe_r + 0.010, py + pipe_r * 0.75, pz), (0.018, 0.006, 0.018), mat_idx, 0.0015, 1)
        add_beveled_box(bm, (px - pipe_r - 0.010, py + pipe_r * 0.75, pz), (0.018, 0.006, 0.018), mat_idx, 0.0015, 1)


def add_porcelain_cleat(bm, pos, mat_ceramic, mat_screw):
    """Vintage Chinese corridor glazed porcelain wire cleat (瓷瓶绝缘子)."""
    x, y, z = pos
    # Fluted barrel body protruding along -Y
    add_cylinder_segment(bm, (x, y, z), (x, y - 0.018, z), 0.014, mat_ceramic, segments=12)
    add_cylinder_segment(bm, (x, y - 0.014, z), (x, y - 0.024, z), 0.010, mat_ceramic, segments=12)
    add_cylinder_segment(bm, (x, y - 0.022, z), (x, y - 0.030, z), 0.0135, mat_ceramic, segments=12)
    # Center rusted nail/screw head
    add_cylinder_segment(bm, (x, y - 0.029, z), (x, y - 0.033, z), 0.004, mat_screw, segments=8)


def add_distressed_wall_panel_with_spalling(
    bm, x0, x1, z0, z1, y_front, y_back,
    mat_surface, mat_brick, mat_mortar,
    spall_patches=None, seed=1,
    grid_step=0.055, noise_amp=0.0028,
    lock_x_min=None, lock_x_max=None
):
    """
    Build a high-detail subdivided masonry wall segment (front + back + closed perimeter)
    featuring:
      - Organic hand-troweled plaster/concrete undulation (locked smoothly at bay seams)
      - REAL 3D jagged spalled plaster cavities with raised curling plaster lips
      - Individual 3D beveled red clay bricks in running-bond courses recessed inside every cavity!
    """
    if spall_patches is None:
        spall_patches = []
    if lock_x_min is None:
        lock_x_min = x0
    if lock_x_max is None:
        lock_x_max = x1

    nx = max(6, int(round((x1 - x0) / grid_step)))
    nz = max(4, int(round((z1 - z0) / grid_step)))

    def eval_spall(x, z):
        """Return (depth_into_wall, is_inside_cavity) for spall relief."""
        best_val = -1.0
        for (px, pz, rx, rz, pseed) in spall_patches:
            dx = (x - px) / max(rx, 0.01)
            dz = (z - pz) / max(rz, 0.01)
            # Jagged organic contour via angular harmonic perturbation
            ang = math.atan2(dz, dx)
            jitter = (
                0.22 * math.sin(ang * 3.0 + pseed)
                + 0.14 * math.cos(ang * 5.0 - pseed * 1.7)
                + 0.09 * math.sin(ang * 9.0 + pseed * 2.3)
            )
            r = math.sqrt(dx * dx + dz * dz) + jitter
            val = 1.0 - r
            if val > best_val:
                best_val = val
        if best_val > 0.0:
            # Inside cavity: sharp step inward to recessed mortar bed (+22mm)
            t = min(1.0, best_val / 0.14)
            return 0.022 * t, True
        elif best_val > -0.15:
            # Right along rim: raised curled peeling plaster edge (-4.5mm outward!)
            rim_t = 1.0 - abs(best_val + 0.065) / 0.085
            rim_t = max(0.0, rim_t)
            return -0.0052 * (rim_t * rim_t), False
        return 0.0, False

    # Build dense subdivided front face grid
    grid = []
    inside_flags = []
    for iz in range(nz + 1):
        z = z0 + (z1 - z0) * (iz / nz)
        row = []
        row_in = []
        for ix in range(nx + 1):
            x = x0 + (x1 - x0) * (ix / nx)
            sw = seam_weight_1d(x, lock_x_min, lock_x_max, margin=0.09)
            sw_z = seam_weight_1d(z, z0, z1, margin=0.05)
            undul = smooth_noise_3d(x, y_front, z, seed=seed) * noise_amp * sw * sw_z
            sp_depth, is_in = eval_spall(x, z)
            sp_depth *= sw * sw_z
            y = y_front + undul + sp_depth
            row.append(bm.verts.new((x, y, z)))
            row_in.append(is_in and (sw * sw_z > 0.35))
        grid.append(row)
        inside_flags.append(row_in)

    new_faces = []
    for iz in range(nz):
        for ix in range(nx):
            v00 = grid[iz][ix]
            v10 = grid[iz][ix + 1]
            v11 = grid[iz + 1][ix + 1]
            v01 = grid[iz + 1][ix]
            # Normal faces -Y when ordered (v00, v10, v11, v01)
            f = bm.faces.new((v00, v10, v11, v01))
            in_cnt = (
                int(inside_flags[iz][ix]) + int(inside_flags[iz][ix + 1])
                + int(inside_flags[iz + 1][ix + 1]) + int(inside_flags[iz + 1][ix])
            )
            f.material_index = mat_mortar if in_cnt >= 3 else mat_surface
            new_faces.append(f)

    # Back face + perimeter side walls for watertight masonry thickness (zero light leaks!)
    b00 = bm.verts.new((x0, y_back, z0))
    b10 = bm.verts.new((x1, y_back, z0))
    b11 = bm.verts.new((x1, y_back, z1))
    b01 = bm.verts.new((x0, y_back, z1))
    f_back = bm.faces.new((b00, b01, b11, b10))
    f_back.material_index = mat_mortar
    new_faces.append(f_back)

    # Stitch bottom, top, left, right strips cleanly to back corners
    for ix in range(nx):
        # Bottom strip
        tb0 = bm.verts.new((x0 + (x1 - x0) * (ix / nx), y_back, z0)) if ix > 0 else b00
        tb1 = bm.verts.new((x0 + (x1 - x0) * ((ix + 1) / nx), y_back, z0)) if ix < nx - 1 else b10
        f_bot = bm.faces.new((grid[0][ix], tb0, tb1, grid[0][ix + 1]))
        f_bot.material_index = mat_mortar
        new_faces.append(f_bot)

    # Simpler clean perimeter caps using single quad strips per edge
    # Left edge (ix = 0)
    left_back = [b00] + [bm.verts.new((x0, y_back, z0 + (z1 - z0) * (iz / nz))) for iz in range(1, nz)] + [b01]
    right_back = [b10] + [bm.verts.new((x1, y_back, z0 + (z1 - z0) * (iz / nz))) for iz in range(1, nz)] + [b11]
    top_back = [b01] + [bm.verts.new((x0 + (x1 - x0) * (ix / nx), y_back, z1)) for ix in range(1, nx)] + [b11]
    for iz in range(nz):
        f_l = bm.faces.new((left_back[iz], grid[iz][0], grid[iz + 1][0], left_back[iz + 1]))
        f_l.material_index = mat_mortar
        f_r = bm.faces.new((grid[iz][nx], right_back[iz], right_back[iz + 1], grid[iz + 1][nx]))
        f_r.material_index = mat_mortar
        new_faces.extend([f_l, f_r])
    for ix in range(nx):
        f_t = bm.faces.new((grid[nz][ix], grid[nz][ix + 1], top_back[ix + 1], top_back[ix]))
        f_t.material_index = mat_mortar
        new_faces.append(f_t)

    bmesh.ops.recalc_face_normals(bm, faces=new_faces)

    # Populate REAL 3D individual beveled red bricks in running-bond courses inside each spall cavity!
    brick_w = 0.225
    brick_h = 0.053
    mortar_g = 0.010
    course_h = brick_h + mortar_g
    course_w = brick_w + mortar_g

    placed_bricks = set()
    for (px, pz, rx, rz, pseed) in spall_patches:
        row_start = int(math.floor((pz - rz - z0) / course_h))
        row_end = int(math.ceil((pz + rz - z0) / course_h))
        for row_idx in range(row_start, row_end + 1):
            bz = z0 + (row_idx + 0.5) * course_h
            if bz - brick_h * 0.5 < z0 + 0.04 or bz + brick_h * 0.5 > z1 - 0.04:
                continue
            stagger = (course_w * 0.5) if (row_idx % 2 == 1) else 0.0
            col_start = int(math.floor((px - rx - stagger - x0) / course_w))
            col_end = int(math.ceil((px + rx - stagger - x0) / course_w))
            for col_idx in range(col_start, col_end + 1):
                key = (row_idx, col_idx)
                if key in placed_bricks:
                    continue
                bx = x0 + stagger + (col_idx + 0.5) * course_w
                if bx - brick_w * 0.5 < x0 + 0.06 or bx + brick_w * 0.5 > x1 - 0.06:
                    continue
                # Strict containment check so bricks stay 100% RECESSED inside the plaster cavity (never poking out!)
                _, in_c  = eval_spall(bx, bz)
                _, in_l  = eval_spall(bx - brick_w * 0.44, bz)
                _, in_r  = eval_spall(bx + brick_w * 0.44, bz)
                _, in_t  = eval_spall(bx, bz + brick_h * 0.44)
                _, in_b  = eval_spall(bx, bz - brick_h * 0.44)
                if not (in_c and in_l and in_r and in_t and in_b):
                    continue
                placed_bricks.add(key)
                # Slight natural brick misalignment & true recessed seating inside the 22mm plaster thickness
                h1 = hash3(col_idx, row_idx, 1, pseed) - 0.5
                h2 = hash3(col_idx, row_idx, 2, pseed) - 0.5
                h3 = hash3(col_idx, row_idx, 3, pseed) - 0.5
                depth_y = y_front + 0.0195 + h1 * 0.0038
                add_beveled_box(
                    bm,
                    center=(bx + h2 * 0.0025, depth_y, bz + h3 * 0.0018),
                    size=(brick_w * (0.95 + 0.04 * abs(h1)), 0.016, brick_h * 0.94),
                    mat_idx=mat_brick,
                    bevel_width=0.0042,
                    segments=2,
                    rot_euler=(h1 * 0.020, h2 * 0.018, h3 * 0.022),
                )


def add_wall_baseboard_dado_cornice_conduits(
    bm, x0, x1, add_conduits=True, conduit_drop_x=None, seed=1
):
    """Add unified 1999 stepped cement baseboard, 3-step dado rail, concrete crown cornice,
    and surface-mounted galvanized conduit pipes + porcelain wire cleats + sagging twisted wire."""
    mat_conc = MAT_IDX["MI_Concrete_Structural"]
    mat_wood = MAT_IDX["MI_Wood_PeelingPaint"]
    mat_pipe = MAT_IDX["MI_Metal_GalvanizedPipe"]
    mat_iron = MAT_IDX["MI_Metal_RustedIron"]
    mat_cer  = MAT_IDX["MI_Ceramic_Porcelain"]

    # 1. Stepped cement baseboard (Z=0.00..0.16m, beveled sloped dust-cap top)
    base_prof = [
        (0.010, 0.000),
        (-0.022, 0.000),
        (-0.022, 0.138),
        (-0.014, 0.152),
        (0.000, 0.162),
        (0.010, 0.162),
    ]
    add_profile_extrusion_x(bm, base_prof, x0, x1, mat_conc)

    # 2. 3-Step 1999 Wood/Paint Dado Parting Rail (Z=1.242..1.298m)
    dado_prof = [
        (0.008, 1.242),
        (-0.012, 1.242),
        (-0.022, 1.250),
        (-0.024, 1.270),
        (-0.022, 1.286),
        (-0.012, 1.294),
        (0.008, 1.298),
    ]
    add_profile_extrusion_x(bm, dado_prof, x0, x1, mat_wood)

    # 3. Stepped Concrete Ceiling Cove / Cornice Frieze (Z=2.94..3.10m)
    cornice_prof = [
        (0.010, 2.940),
        (-0.014, 2.948),
        (-0.018, 2.972),
        (-0.032, 2.990),
        (-0.044, 3.040),
        (-0.048, 3.095),
        (0.010, 3.100),
    ]
    add_profile_extrusion_x(bm, cornice_prof, x0, x1, mat_conc)

    if not add_conduits:
        return

    # 4. Twin Horizontal Galvanized Electrical Conduit Pipes (Z=2.76m & Z=2.70m)
    for cz, r in ((2.765, 0.0105), (2.710, 0.0085)):
        add_cylinder_segment(bm, (x0, -0.018, cz), (x1, -0.018, cz), r, mat_pipe, segments=10, cap=False)
        # Pipe clamps every ~0.75m
        n_clamps = max(2, int((x1 - x0) / 0.78))
        for ci in range(n_clamps):
            cx = x0 + (x1 - x0) * (ci + 0.5) / n_clamps
            add_pipe_clamp(bm, (cx, -0.018, cz), horizontal_x=True, pipe_r=r, mat_idx=mat_iron)

    # 5. Round Cast-Iron Junction Box + optional vertical drop
    if conduit_drop_x is not None:
        add_cylinder_segment(bm, (conduit_drop_x, 0.002, 2.74), (conduit_drop_x, -0.042, 2.74), 0.044, mat_pipe, segments=16)
        add_cylinder_segment(bm, (conduit_drop_x, -0.042, 2.74), (conduit_drop_x, -0.048, 2.74), 0.048, mat_iron, segments=16)

    # 6. Vintage Porcelain Insulator Cleats (瓷瓶) + Sagging Catenary Cloth Wire at Z=2.55m
    span = x1 - x0
    n_cleats = max(2, int(round(span / 0.78)))
    cleat_xs = [x0 + span * (i + 0.5) / n_cleats for i in range(n_cleats)]
    for cx in cleat_xs:
        add_porcelain_cleat(bm, (cx, 0.002, 2.55), mat_cer, mat_iron)
        add_porcelain_cleat(bm, (cx, 0.002, 2.51), mat_cer, mat_iron)

    # Build sagging wire curve spanning x0..x1 passing through every cleat
    anchor_xs = [x0 + 0.003] + cleat_xs + [x1 - 0.003]
    for wz, sag_scale in ((2.55, 0.012), (2.51, 0.015)):
        wire_pts = []
        for si in range(len(anchor_xs) - 1):
            ax0, ax1 = anchor_xs[si], anchor_xs[si + 1]
            segs = 6
            for k in range(segs + (1 if si == len(anchor_xs) - 2 else 0)):
                t = k / segs
                wx = ax0 + (ax1 - ax0) * t
                sag = -4.0 * t * (1.0 - t) * sag_scale * min(1.0, (ax1 - ax0) / 0.75)
                wy = -0.019 + math.sin(wx * 14.0 + seed) * 0.0018
                wire_pts.append((wx, wy, wz + sag))
        add_tube_along_points(bm, wire_pts, 0.0032, mat_iron, segments=6, cap=False)


# ==============================================================================
# 2. TEN HIGH-DETAIL NANITE-READY MODULAR ARCHITECTURAL BUILDERS
# ==============================================================================

def build_sm_wall_bay_main(materials):
    """
    1. SM_Wall_Bay_Main.fbx (3.20m x 0.24m x 3.10m)
    Hero distressed 1999 corridor wall bay: stepped cement baseboard, damp mossy-green oil
    wainscot, 3-step wooden dado rail, upper peeling limewash plaster with 3D sculpted
    spalling cavities exposing recessed individual 3D red clay bricks, concrete crown cornice,
    and surface-mounted galvanized electrical conduits + porcelain insulator cleats.
    """
    bm = bmesh.new()
    hw = BAY_W * 0.5

    # Lower damp green oil-paint wainscot (Z=0.16..1.25m) with lower corner plaster spall
    add_distressed_wall_panel_with_spalling(
        bm, -hw, hw, BASEBOARD_H, DADO_H, 0.0, WALL_T,
        mat_surface=MAT_IDX["MI_Wall_Wainscot_Green"],
        mat_brick=MAT_IDX["MI_Wall_ExposedBrick"],
        mat_mortar=MAT_IDX["MI_Wall_PlasterDamaged"],
        spall_patches=[
            (1.05, 0.42, 0.30, 0.19, 11),
            (-1.12, 0.30, 0.22, 0.14, 17),
        ],
        seed=101, grid_step=0.06, noise_amp=0.0026,
        lock_x_min=-hw, lock_x_max=hw,
    )

    # Upper distressed limewash plaster (Z=1.29..2.94m) with 2 hero brick-exposing spall patches
    add_distressed_wall_panel_with_spalling(
        bm, -hw, hw, 1.29, CORNICE_H, 0.0, WALL_T,
        mat_surface=MAT_IDX["MI_Wall_Plaster_Upper"],
        mat_brick=MAT_IDX["MI_Wall_ExposedBrick"],
        mat_mortar=MAT_IDX["MI_Wall_PlasterDamaged"],
        spall_patches=[
            (-0.48, 1.94, 0.46, 0.28, 23),
            (0.86, 2.38, 0.36, 0.22, 37),
        ],
        seed=102, grid_step=0.055, noise_amp=0.0032,
        lock_x_min=-hw, lock_x_max=hw,
    )

    # Solid structural masonry backing behind baseboard & cornice zones (watertight Z=0..3.10)
    add_beveled_box(bm, (0.0, WALL_T * 0.5, BASEBOARD_H * 0.5), (BAY_W, WALL_T, BASEBOARD_H),
                    MAT_IDX["MI_Concrete_Structural"], bevel_width=0.0)
    add_beveled_box(bm, (0.0, WALL_T * 0.5, (CORNICE_H + WALL_H) * 0.5), (BAY_W, WALL_T, WALL_H - CORNICE_H),
                    MAT_IDX["MI_Concrete_Structural"], bevel_width=0.0)
    add_beveled_box(bm, (0.0, WALL_T * 0.5, (DADO_H + 1.29) * 0.5), (BAY_W, WALL_T, 0.042),
                    MAT_IDX["MI_Concrete_Structural"], bevel_width=0.0)

    # Molding, baseboard, cornice, twin conduits, junction box, porcelain cleats
    add_wall_baseboard_dado_cornice_conduits(bm, -hw, hw, add_conduits=True, conduit_drop_x=-0.95, seed=11)

    # Vertical galvanized conduit spur dropping down to an old capped wall socket box
    add_cylinder_segment(bm, (-0.95, -0.018, 2.71), (-0.95, -0.018, 1.38), 0.0085,
                         MAT_IDX["MI_Metal_GalvanizedPipe"], segments=10)
    add_pipe_clamp(bm, (-0.95, -0.018, 2.25), horizontal_x=False, pipe_r=0.0085)
    add_pipe_clamp(bm, (-0.95, -0.018, 1.72), horizontal_x=False, pipe_r=0.0085)
    # Vintage Bakelite inspection/socket box at Z=1.36m
    add_beveled_box(bm, (-0.95, -0.018, 1.36), (0.082, 0.036, 0.082), MAT_IDX["MI_Ceramic_Porcelain"], 0.004, 2)
    add_cylinder_segment(bm, (-0.95, -0.034, 1.36), (-0.95, -0.041, 1.36), 0.022, MAT_IDX["MI_Metal_RustedIron"], segments=12)

    return finalize_bmesh_to_object(bm, "SM_Wall_Bay_Main", materials)


def build_sm_wall_bay_doorway(materials):
    """
    2. SM_Wall_Bay_Doorway.fbx (3.20m x 0.24m x 3.10m)
    True 0.24m deep perforated doorway (0.96m x 2.06m clear) + overhead frosted transom window
    (亮子气窗), granite threshold, multi-step molded wooden/iron door casing, surface-mounted
    Bakelite light switch + vertical conduit, and cast-iron vintage doorbell button.
    """
    bm = bmesh.new()
    hw = BAY_W * 0.5
    # Doorway opening X in [-0.48, +0.48], Z in [0.032, 2.08]
    # Transom opening X in [-0.48, +0.48], Z in [2.16, 2.58]
    dx0, dx1 = -0.48, 0.48
    dz_top = 2.08
    tz0, tz1 = 2.16, 2.58

    mat_plaster = MAT_IDX["MI_Wall_Plaster_Upper"]
    mat_dado    = MAT_IDX["MI_Wall_Wainscot_Green"]
    mat_brick   = MAT_IDX["MI_Wall_ExposedBrick"]
    mat_conc    = MAT_IDX["MI_Concrete_Structural"]
    mat_wood    = MAT_IDX["MI_Wood_PeelingPaint"]
    mat_thresh  = MAT_IDX["MI_Floor_ConcreteWorn"]
    mat_steel   = MAT_IDX["MI_Metal_GreenSteel"]
    mat_iron    = MAT_IDX["MI_Metal_RustedIron"]
    mat_pipe    = MAT_IDX["MI_Metal_GalvanizedPipe"]
    mat_brass   = MAT_IDX["MI_Brass_Hardware"]
    mat_cer     = MAT_IDX["MI_Ceramic_Porcelain"]
    mat_glass   = MAT_IDX["MI_Glass_Dirty"]

    # Left & Right Flanking Masonry Wall Piers
    for side_idx, (sx0, sx1, sp_up, sp_lo) in enumerate([
        (-hw, dx0, [(-1.02, 2.15, 0.26, 0.18, 41)], []),
        (dx1, hw,  [(1.08, 1.88, 0.28, 0.19, 53)], [(1.14, 0.44, 0.24, 0.15, 59)]),
    ]):
        add_distressed_wall_panel_with_spalling(
            bm, sx0, sx1, BASEBOARD_H, DADO_H, 0.0, WALL_T,
            mat_dado, mat_brick, mat_conc, spall_patches=sp_lo,
            seed=200 + side_idx, grid_step=0.06, noise_amp=0.0024,
            lock_x_min=sx0, lock_x_max=sx1,
        )
        add_distressed_wall_panel_with_spalling(
            bm, sx0, sx1, 1.29, CORNICE_H, 0.0, WALL_T,
            mat_plaster, mat_brick, mat_conc, spall_patches=sp_up,
            seed=210 + side_idx, grid_step=0.055, noise_amp=0.0028,
            lock_x_min=sx0, lock_x_max=sx1,
        )
        # Baseboard & dado & cornice on flanking piers
        add_beveled_box(bm, ((sx0 + sx1) * 0.5, WALL_T * 0.5, BASEBOARD_H * 0.5),
                        (sx1 - sx0, WALL_T, BASEBOARD_H), mat_conc, 0.0)
        add_beveled_box(bm, ((sx0 + sx1) * 0.5, WALL_T * 0.5, (DADO_H + 1.29) * 0.5),
                        (sx1 - sx0, WALL_T, 0.042), mat_conc, 0.0)
        add_wall_baseboard_dado_cornice_conduits(bm, sx0, sx1, add_conduits=False)

    # Header masonry wall above transom (Z=2.58..3.10m)
    add_distressed_wall_panel_with_spalling(
        bm, dx0, dx1, tz1, CORNICE_H, 0.0, WALL_T,
        mat_plaster, mat_brick, mat_conc, spall_patches=[],
        seed=220, grid_step=0.06, noise_amp=0.002,
        lock_x_min=dx0, lock_x_max=dx1,
    )
    add_beveled_box(bm, (0.0, WALL_T * 0.5, (CORNICE_H + WALL_H) * 0.5), (BAY_W, WALL_T, WALL_H - CORNICE_H),
                    mat_conc, 0.0)

    # Continuous full-bay cornice + horizontal conduits across top (Z=2.71..3.10m)
    cornice_prof = [
        (0.010, 2.940), (-0.014, 2.948), (-0.018, 2.972),
        (-0.032, 2.990), (-0.044, 3.040), (-0.048, 3.095), (0.010, 3.100),
    ]
    add_profile_extrusion_x(bm, cornice_prof, dx0, dx1, mat_conc)
    for cz, r in ((2.765, 0.0105), (2.710, 0.0085)):
        add_cylinder_segment(bm, (-hw, -0.018, cz), (hw, -0.018, cz), r, mat_pipe, segments=10, cap=False)
        for cx in (-1.25, -0.58, 0.58, 1.25):
            add_pipe_clamp(bm, (cx, -0.018, cz), horizontal_x=True, pipe_r=r, mat_idx=mat_iron)

    # 1. Raised Concrete/Terrazzo Door Threshold (门槛石, Z=0.00..0.034m)
    add_beveled_box(bm, (0.0, WALL_T * 0.5 - 0.01, 0.017), (1.06, WALL_T + 0.05, 0.034),
                    mat_thresh, bevel_width=0.006, segments=2)

    # 2. Deep 0.24m Stepped Timber/Iron Door Jamb Lining (门套) + Transom Frame
    jamb_t = 0.042
    # Left & right vertical jamb linings spanning door + transom (Z=0.032..2.58)
    for jx in (dx0 + jamb_t * 0.5, dx1 - jamb_t * 0.5):
        add_beveled_box(bm, (jx, WALL_T * 0.5, (0.032 + tz1) * 0.5), (jamb_t, WALL_T + 0.016, tz1 - 0.032),
                        mat_wood, bevel_width=0.005, segments=2)
        # Inner door-stop rabbet strip (门档条)
        stop_x = jx + (0.024 if jx < 0 else -0.024)
        add_beveled_box(bm, (stop_x, 0.115, (0.032 + dz_top) * 0.5), (0.016, 0.026, dz_top - 0.032),
                        mat_wood, bevel_width=0.003, segments=1)

    # Transom horizontal dividing rail (中横挺, Z=2.08..2.16m)
    add_beveled_box(bm, (0.0, WALL_T * 0.5, (dz_top + tz0) * 0.5), (dx1 - dx0, WALL_T + 0.022, tz0 - dz_top),
                    mat_wood, bevel_width=0.006, segments=2)
    # Transom top head jamb (Z=2.54..2.59m)
    add_beveled_box(bm, (0.0, WALL_T * 0.5, tz1 - 0.02), (dx1 - dx0, WALL_T + 0.016, 0.042),
                    mat_wood, bevel_width=0.005, segments=2)

    # Protruding 2-step molded outer architrave trim (corridor face Y < 0)
    trim_w = 0.082
    # Left & right architrave casings
    for side in (-1, 1):
        ax = side * (abs(dx0) + trim_w * 0.5 - 0.012)
        add_beveled_box(bm, (ax, -0.014, (0.03 + tz1 + 0.065) * 0.5), (trim_w, 0.028, tz1 + 0.035),
                        mat_wood, bevel_width=0.005, segments=2)
        # Stepped inner molding bead
        bx = side * (abs(dx0) + 0.012)
        add_beveled_box(bm, (bx, -0.028, (0.03 + tz1 + 0.025) * 0.5), (0.026, 0.014, tz1 - 0.005),
                        mat_wood, bevel_width=0.003, segments=2)
    # Top header architrave crown above transom
    add_beveled_box(bm, (0.0, -0.016, tz1 + 0.038), ((dx1 - dx0) + trim_w * 2.0 - 0.02, 0.032, 0.078),
                    mat_wood, bevel_width=0.006, segments=2)
    add_beveled_box(bm, (0.0, -0.030, tz1 + 0.074), ((dx1 - dx0) + trim_w * 2.0 + 0.02, 0.034, 0.024),
                    mat_wood, bevel_width=0.005, segments=2)

    # 3. 1999 Divided Frosted Transom Window (亮子气窗, Z=2.16..2.54m)
    # Recessed green steel/wood sash frame
    sash_y = 0.095
    sash_h = (tz1 - 0.04) - tz0
    sash_z_mid = (tz0 + tz1 - 0.04) * 0.5
    inner_w = (dx1 - dx0) - jamb_t * 2.0
    # Outer sash rails
    add_beveled_box(bm, (0.0, sash_y, tz0 + 0.016), (inner_w, 0.032, 0.028), mat_steel, 0.003, 1)
    add_beveled_box(bm, (0.0, sash_y, tz1 - 0.056), (inner_w, 0.032, 0.028), mat_steel, 0.003, 1)
    for sx in (-inner_w * 0.5 + 0.014, inner_w * 0.5 - 0.014):
        add_beveled_box(bm, (sx, sash_y, sash_z_mid), (0.028, 0.032, sash_h), mat_steel, 0.003, 1)
    # 2 interior vertical muntin glazing bars (3-pane vintage亮子)
    for mx in (-inner_w / 6.0, inner_w / 6.0):
        add_beveled_box(bm, (mx, sash_y, sash_z_mid), (0.018, 0.026, sash_h - 0.03), mat_steel, 0.0025, 1)
    # Translucent dirty frosted glass pane
    add_beveled_box(bm, (0.0, sash_y + 0.004, sash_z_mid), (inner_w - 0.03, 0.006, sash_h - 0.03), mat_glass, 0.0)
    # Tiny brass transom pull-latch
    add_beveled_box(bm, (0.0, sash_y - 0.018, tz1 - 0.068), (0.034, 0.012, 0.022), mat_brass, 0.002, 1)

    # 4. Surface-Mounted Vintage Bakelite Switch Box + Vertical Conduit (X=+0.74m, Z=1.38m)
    sw_x = 0.74
    add_cylinder_segment(bm, (sw_x, -0.016, 2.71), (sw_x, -0.016, 1.44), 0.008, mat_pipe, segments=10)
    add_cylinder_segment(bm, (sw_x, 0.002, 2.71), (sw_x, -0.036, 2.71), 0.036, mat_pipe, segments=14)
    add_pipe_clamp(bm, (sw_x, -0.016, 2.25), horizontal_x=False, pipe_r=0.008)
    add_pipe_clamp(bm, (sw_x, -0.016, 1.78), horizontal_x=False, pipe_r=0.008)
    # Bakelite housing + beveled faceplate + toggle rocker
    add_beveled_box(bm, (sw_x, -0.016, 1.38), (0.076, 0.032, 0.114), mat_cer, 0.005, 2)
    add_beveled_box(bm, (sw_x, -0.032, 1.38), (0.056, 0.008, 0.088), mat_cer, 0.002, 1)
    add_beveled_box(bm, (sw_x, -0.040, 1.385), (0.018, 0.016, 0.032), mat_iron, 0.0025, 1, rot_euler=(0.25, 0.0, 0.0))

    # 5. Cast-Iron Vintage Doorbell Button (X=+0.61m, Z=1.46m)
    db_x, db_z = 0.61, 1.46
    add_cylinder_segment(bm, (db_x, 0.002, db_z), (db_x, -0.020, db_z), 0.028, mat_iron, segments=16)
    add_cylinder_segment(bm, (db_x, -0.018, db_z), (db_x, -0.026, db_z), 0.022, mat_iron, segments=16)
    add_cylinder_segment(bm, (db_x, -0.024, db_z), (db_x, -0.034, db_z), 0.011, mat_brass, segments=12)

    return finalize_bmesh_to_object(bm, "SM_Wall_Bay_Doorway", materials)


def build_sm_wall_bay_window(materials):
    """
    3. SM_Wall_Bay_Window.fbx (2.40m clear / 2.88m outer x 0.24m wall x 3.10m tall)
    Corridor-end hero window module:
      - True 0.24m deep perforated window opening (1.64m wide x 1.66m tall)
      - Sloped exterior rainwater drip concrete sill + interior sill apron
      - Exterior welded rusted round-bar burglar cage (防盗网) casting bar shadows
      - 1999 green-painted divided steel casement window (one sash slightly cracked open + 2 jagged broken panes!)
      - Recessed wall niche below window housing a 10-fin cast-iron column radiator + rusted pipes & handwheel valve!
    """
    bm = bmesh.new()
    inner_hw = END_W * 0.5      # 1.20m
    outer_hw = END_OUTER_W * 0.5 # 1.44m
    wx0, wx1 = -0.82, 0.82
    wz0, wz1 = 0.92, 2.58

    mat_plaster = MAT_IDX["MI_Wall_Plaster_Upper"]
    mat_dado    = MAT_IDX["MI_Wall_Wainscot_Green"]
    mat_brick   = MAT_IDX["MI_Wall_ExposedBrick"]
    mat_conc    = MAT_IDX["MI_Concrete_Structural"]
    mat_steel   = MAT_IDX["MI_Metal_GreenSteel"]
    mat_iron    = MAT_IDX["MI_Metal_RustedIron"]
    mat_brass   = MAT_IDX["MI_Brass_Hardware"]
    mat_glass   = MAT_IDX["MI_Glass_Dirty"]

    # Side flanking piers (X in [-1.44, -0.82] and [+0.82, +1.44])
    for side_idx, (sx0, sx1) in enumerate([(-outer_hw, wx0), (wx1, outer_hw)]):
        add_distressed_wall_panel_with_spalling(
            bm, sx0, sx1, BASEBOARD_H, DADO_H, 0.0, WALL_T,
            mat_dado, mat_brick, mat_conc, spall_patches=[],
            seed=300 + side_idx, grid_step=0.06, noise_amp=0.0022,
        )
        add_distressed_wall_panel_with_spalling(
            bm, sx0, sx1, 1.29, CORNICE_H, 0.0, WALL_T,
            mat_plaster, mat_brick, mat_conc,
            spall_patches=[(sx0 + (sx1 - sx0) * 0.5, 2.18, 0.16, 0.16, 71 + side_idx)],
            seed=310 + side_idx, grid_step=0.055, noise_amp=0.0028,
        )
        add_beveled_box(bm, ((sx0 + sx1) * 0.5, WALL_T * 0.5, BASEBOARD_H * 0.5),
                        (sx1 - sx0, WALL_T, BASEBOARD_H), mat_conc, 0.0)
        add_beveled_box(bm, ((sx0 + sx1) * 0.5, WALL_T * 0.5, (DADO_H + 1.29) * 0.5),
                        (sx1 - sx0, WALL_T, 0.042), mat_conc, 0.0)
        add_wall_baseboard_dado_cornice_conduits(bm, sx0, sx1, add_conduits=False)

    # Lower wall beneath window with a RECESSED RADIATOR NICHE (X in [-0.62, +0.62], Z in [0.12, 0.84], recess 0.07m)
    # Niche left & right cheeks under window
    for cx0, cx1 in ((wx0, -0.62), (0.62, wx1)):
        add_beveled_box(bm, ((cx0 + cx1) * 0.5, WALL_T * 0.5, wz0 * 0.5), (cx1 - cx0, WALL_T, wz0),
                        mat_dado, bevel_width=0.005, segments=2)
    # Recessed radiator niche back wall (Y in [0.07, 0.24])
    add_distressed_wall_panel_with_spalling(
        bm, -0.62, 0.62, 0.08, 0.86, 0.07, WALL_T,
        mat_dado, mat_brick, mat_conc,
        spall_patches=[(0.0, 0.45, 0.24, 0.16, 79)],
        seed=315, grid_step=0.06, noise_amp=0.002,
    )
    add_beveled_box(bm, (0.0, WALL_T * 0.5, 0.04), (1.28, WALL_T, 0.08), mat_conc, 0.004, 1)
    add_beveled_box(bm, (0.0, WALL_T * 0.5, 0.89), (wx1 - wx0, WALL_T, 0.06), mat_conc, 0.004, 1)

    # Header masonry wall above window (Z=2.58..3.10m)
    add_distressed_wall_panel_with_spalling(
        bm, wx0, wx1, wz1, CORNICE_H, 0.0, WALL_T,
        mat_plaster, mat_brick, mat_conc, spall_patches=[],
        seed=320, grid_step=0.06, noise_amp=0.0022,
    )
    add_beveled_box(bm, (0.0, WALL_T * 0.5, (CORNICE_H + WALL_H) * 0.5),
                    (END_OUTER_W, WALL_T, WALL_H - CORNICE_H), mat_conc, 0.0)
    cornice_prof = [
        (0.010, 2.940), (-0.014, 2.948), (-0.018, 2.972),
        (-0.032, 2.990), (-0.044, 3.040), (-0.048, 3.095), (0.010, 3.100),
    ]
    add_profile_extrusion_x(bm, cornice_prof, wx0, wx1, mat_conc)

    # 1. Beveled Plastered Window Reveal Linings (left, right, top)
    for rx in (wx0 + 0.008, wx1 - 0.008):
        add_beveled_box(bm, (rx, WALL_T * 0.5, (wz0 + wz1) * 0.5), (0.018, WALL_T + 0.008, wz1 - wz0),
                        mat_conc, bevel_width=0.006, segments=2)
    add_beveled_box(bm, (0.0, WALL_T * 0.5, wz1 - 0.008), (wx1 - wx0, WALL_T + 0.008, 0.020),
                    mat_conc, bevel_width=0.006, segments=2)

    # 2. Sloped Rainwater Drip Concrete Sill (Interior apron + sloped exterior drip sill!)
    sill_prof = [
        (-0.052, 0.880),   # interior overhanging lip
        (-0.052, 0.922),   # interior sill top
        (0.140,  0.922),   # beneath steel window frame
        (0.365,  0.888),   # exterior sloped rainwater shed
        (0.365,  0.858),   # exterior front drip nose
        (0.335,  0.858),   # drip notch
        (0.325,  0.870),   # drip throat groove (滴水槽)
        (0.240,  0.870),   # exterior wall junction
        (0.240,  0.855),
        (-0.020, 0.855),
        (-0.020, 0.880),
    ]
    add_profile_extrusion_x(bm, sill_prof, wx0 - 0.07, wx1 + 0.07, mat_conc)

    # 3. 1999 Green-Painted Divided Steel Casement Window (绿漆分格钢窗, Y=0.14m)
    wy = 0.145
    ww = wx1 - wx0 - 0.02
    wh = wz1 - wz0 - 0.02
    w_zmid = (wz0 + wz1) * 0.5
    transom_z = 2.14

    # Outer welded steel perimeter frame
    add_beveled_box(bm, (0.0, wy, wz0 + 0.022), (ww, 0.044, 0.036), mat_steel, 0.004, 1)
    add_beveled_box(bm, (0.0, wy, wz1 - 0.022), (ww, 0.044, 0.036), mat_steel, 0.004, 1)
    for fx in (wx0 + 0.024, wx1 - 0.024):
        add_beveled_box(bm, (fx, wy, w_zmid), (0.036, 0.044, wh), mat_steel, 0.004, 1)
    # Heavy horizontal transom bar & vertical center mullion
    add_beveled_box(bm, (0.0, wy, transom_z), (ww - 0.04, 0.044, 0.038), mat_steel, 0.004, 1)
    add_beveled_box(bm, (0.0, wy, (wz0 + transom_z) * 0.5), (0.036, 0.044, transom_z - wz0 - 0.03), mat_steel, 0.004, 1)

    # Upper transom steel grid (3 panes) + dirty glass (center pane broken!)
    up_h = (wz1 - 0.038) - (transom_z + 0.018)
    up_zm = (wz1 - 0.038 + transom_z + 0.018) * 0.5
    for ux in (-ww / 6.0, ww / 6.0):
        add_beveled_box(bm, (ux, wy, up_zm), (0.020, 0.028, up_h), mat_steel, 0.0025, 1)
    # Left & right intact upper glass panes
    pane_w_up = (ww - 0.08) / 3.0
    add_beveled_box(bm, (-ww / 3.0 + 0.01, wy + 0.004, up_zm), (pane_w_up, 0.005, up_h - 0.01), mat_glass, 0.0)
    add_beveled_box(bm, (ww / 3.0 - 0.01, wy + 0.004, up_zm), (pane_w_up, 0.005, up_h - 0.01), mat_glass, 0.0)

    # Lower Left Sash (closed, 2x3 panes, 1 pane shattered with jagged shards!)
    sash_w = (ww * 0.5) - 0.048
    sash_h = (transom_z - 0.022) - (wz0 + 0.042)
    sash_zm = (wz0 + 0.042 + transom_z - 0.022) * 0.5

    def add_steel_casement_sash(cx, pivot_x, open_angle_rad, broken_cell=None):
        """Build a detailed green steel casement sash with muntin grid, latch, and optional broken glass."""
        p_mat = Matrix.Translation((pivot_x, wy, sash_zm)) @ Matrix.Rotation(open_angle_rad, 4, 'Z')
        local_cx = cx - pivot_x
        sash_bm = bmesh.new()
        # Perimeter steel sash bars
        add_beveled_box(sash_bm, (local_cx, 0.0, -sash_h * 0.5 + 0.014), (sash_w, 0.032, 0.028), mat_steel, 0.003, 1)
        add_beveled_box(sash_bm, (local_cx, 0.0,  sash_h * 0.5 - 0.014), (sash_w, 0.032, 0.028), mat_steel, 0.003, 1)
        add_beveled_box(sash_bm, (local_cx - sash_w * 0.5 + 0.014, 0.0, 0.0), (0.028, 0.032, sash_h), mat_steel, 0.003, 1)
        add_beveled_box(sash_bm, (local_cx + sash_w * 0.5 - 0.014, 0.0, 0.0), (0.028, 0.032, sash_h), mat_steel, 0.003, 1)
        # 1 vertical + 2 horizontal glazing bars -> 2x3 glass grid
        add_beveled_box(sash_bm, (local_cx, 0.0, 0.0), (0.016, 0.024, sash_h - 0.03), mat_steel, 0.002, 1)
        for rz in (-sash_h / 6.0, sash_h / 6.0):
            add_beveled_box(sash_bm, (local_cx, 0.0, rz), (sash_w - 0.03, 0.024, 0.016), mat_steel, 0.002, 1)

        # Brass casement handle (执手)
        hx = local_cx + (sash_w * 0.5 - 0.022 if local_cx > 0 else -sash_w * 0.5 + 0.022)
        add_beveled_box(sash_bm, (hx, -0.022, -0.06), (0.018, 0.016, 0.072), mat_brass, 0.003, 1)
        add_cylinder_segment(sash_bm, (hx, -0.026, -0.06), (hx, -0.056, -0.09), 0.006, mat_brass, segments=8)

        # Individual glass panes (skip broken cell -> replace with jagged shards!)
        cw = (sash_w - 0.05) / 2.0
        ch = (sash_h - 0.06) / 3.0
        for ci in range(2):
            for ri in range(3):
                gx = local_cx + (-0.5 + ci) * cw
                gz = (-1.0 + ri) * ch
                if broken_cell == (ci, ri):
                    # Sharp triangular glass shards clinging to frame edges!
                    shards = [
                        [(gx - cw * 0.48, 0.0, gz - ch * 0.48), (gx - cw * 0.06, 0.0, gz - ch * 0.48), (gx - cw * 0.34, 0.0, gz - ch * 0.08)],
                        [(gx + cw * 0.48, 0.0, gz + ch * 0.48), (gx + cw * 0.04, 0.0, gz + ch * 0.48), (gx + cw * 0.48, 0.0, gz + ch * 0.02)],
                        [(gx - cw * 0.48, 0.0, gz + ch * 0.48), (gx - cw * 0.48, 0.0, gz + ch * 0.14), (gx - cw * 0.18, 0.0, gz + ch * 0.48)],
                    ]
                    for tri in shards:
                        vs_f = [sash_bm.verts.new((p[0], -0.0025, p[2])) for p in tri]
                        vs_b = [sash_bm.verts.new((p[0],  0.0025, p[2])) for p in tri]
                        f1 = sash_bm.faces.new(vs_f)
                        f2 = sash_bm.faces.new(list(reversed(vs_b)))
                        f1.material_index = mat_glass
                        f2.material_index = mat_glass
                        for k in range(3):
                            kn = (k + 1) % 3
                            fe = sash_bm.faces.new((vs_f[k], vs_b[k], vs_b[kn], vs_f[kn]))
                            fe.material_index = mat_glass
                else:
                    add_beveled_box(sash_bm, (gx, 0.003, gz), (cw - 0.012, 0.005, ch - 0.012), mat_glass, 0.0)

        bmesh.ops.transform(sash_bm, matrix=p_mat, verts=sash_bm.verts)
        # Merge sash_bm into main bm
        vert_map = {}
        for v in sash_bm.verts:
            vert_map[v.index] = bm.verts.new(v.co)
        for f in sash_bm.faces:
            nf = bm.faces.new([vert_map[v.index] for v in f.verts])
            nf.material_index = f.material_index
        sash_bm.free()

    # Left sash closed with middle-right pane shattered; Right sash slightly ajar (+11 deg inward/outward) with lower-left shattered
    add_steel_casement_sash(-ww * 0.25 - 0.005, wx0 + 0.044, 0.0, broken_cell=(1, 1))
    add_steel_casement_sash( ww * 0.25 + 0.005, wx1 - 0.044, math.radians(-11.0), broken_cell=(0, 0))

    # 4. Exterior Welded Rusted Round-Bar Burglar Cage (防盗网, Y=0.25..0.44m)
    cage_y_out = 0.43
    cage_x0, cage_x1 = wx0 - 0.06, wx1 + 0.06
    cage_z0, cage_z1 = wz0 - 0.04, wz1 + 0.05
    # Perimeter flat-bar cage frame (front rectangle + 4 side return frames bolted to exterior brick)
    for hz in (cage_z0, cage_z0 + 0.56, cage_z1 - 0.56, cage_z1):
        add_beveled_box(bm, (0.0, cage_y_out, hz), (cage_x1 - cage_x0, 0.014, 0.026), mat_iron, 0.002, 1)
        # Side return struts to exterior masonry
        for sx in (cage_x0, cage_x1):
            add_beveled_box(bm, (sx, (WALL_T + cage_y_out) * 0.5, hz), (0.014, cage_y_out - WALL_T + 0.02, 0.026), mat_iron, 0.002, 1)
            # Wall anchor bracket plate
            add_beveled_box(bm, (sx, WALL_T + 0.006, hz), (0.052, 0.012, 0.052), mat_iron, 0.002, 1)

    # Vertical Ø14mm rusted round steel burglar bars every ~11.5cm across front + side returns
    n_bars = 15
    for bi in range(n_bars):
        bx = cage_x0 + (cage_x1 - cage_x0) * (bi / (n_bars - 1))
        # Subtle aged slight bend on one bar
        bend = 0.006 if bi == 7 else 0.0
        add_cylinder_segment(bm, (bx, cage_y_out + bend, cage_z0), (bx, cage_y_out, cage_z1), 0.0072, mat_iron, segments=8)
    # Side return vertical bars
    for sx in (cage_x0, cage_x1):
        add_cylinder_segment(bm, (sx, (WALL_T + cage_y_out) * 0.5, cage_z0), (sx, (WALL_T + cage_y_out) * 0.5, cage_z1), 0.0068, mat_iron, segments=8)
    # Top & bottom cage cover bars
    for bx in (-0.60, -0.30, 0.0, 0.30, 0.60):
        add_cylinder_segment(bm, (bx, WALL_T, cage_z1), (bx, cage_y_out, cage_z1), 0.0065, mat_iron, segments=8)
        add_cylinder_segment(bm, (bx, WALL_T, cage_z0), (bx, cage_y_out, cage_z0), 0.0065, mat_iron, segments=8)

    # 5. Recessed 10-Fin Cast-Iron Column Radiator + Pipes & Handwheel Valve (Z=0.14..0.76m)
    rad_y = -0.025  # half-recessed into the 70mm niche, projecting realistically into corridor
    rad_z0, rad_z1 = 0.16, 0.74
    rad_zm = (rad_z0 + rad_z1) * 0.5
    n_fins = 10
    fin_pitch = 0.064
    rad_start_x = -(n_fins - 1) * fin_pitch * 0.5

    for fi in range(n_fins):
        fx = rad_start_x + fi * fin_pitch
        # Twin vertical cast-iron columns per fin (front & back column)
        for cy_off in (-0.036, 0.036):
            add_cylinder_segment(bm, (fx, rad_y + cy_off, rad_z0 + 0.03), (fx, rad_y + cy_off, rad_z1 - 0.03), 0.017, mat_iron, segments=10)
        # Center cast web connecting front & back columns
        add_beveled_box(bm, (fx, rad_y, rad_zm), (0.016, 0.068, rad_z1 - rad_z0 - 0.08), mat_iron, 0.004, 1)
        # Top & bottom bulbous cast-iron manifold heads
        add_beveled_box(bm, (fx, rad_y, rad_z1 - 0.028), (0.044, 0.112, 0.056), mat_iron, 0.012, 2)
        add_beveled_box(bm, (fx, rad_y, rad_z0 + 0.028), (0.044, 0.112, 0.056), mat_iron, 0.012, 2)

    # Horizontal connecting threaded manifolds + end plugs
    rad_end_x = -rad_start_x
    add_cylinder_segment(bm, (rad_start_x - 0.035, rad_y, rad_z1 - 0.028), (rad_end_x + 0.035, rad_y, rad_z1 - 0.028), 0.022, mat_iron, segments=12)
    add_cylinder_segment(bm, (rad_start_x - 0.035, rad_y, rad_z0 + 0.028), (rad_end_x + 0.035, rad_y, rad_z0 + 0.028), 0.022, mat_iron, segments=12)
    # 2 Heavy wall mounting brackets holding radiator into niche
    for bx in (-0.24, 0.24):
        add_beveled_box(bm, (bx, 0.03, rad_z1 - 0.05), (0.026, 0.11, 0.024), mat_iron, 0.003, 1)
        add_beveled_box(bm, (bx, 0.03, rad_z0 + 0.05), (0.026, 0.11, 0.024), mat_iron, 0.003, 1)

    # Supply & Return Pipes on Left Side + Brass Handwheel Globe Valve
    px_pipe = rad_start_x - 0.18
    # Upper supply pipe from side wall/floor riser into top manifold with brass valve
    add_cylinder_segment(bm, (px_pipe, rad_y, 0.00), (px_pipe, rad_y, rad_z1 - 0.028), 0.015, mat_iron, segments=10)
    add_cylinder_segment(bm, (px_pipe, rad_y, rad_z1 - 0.028), (rad_start_x - 0.03, rad_y, rad_z1 - 0.028), 0.015, mat_iron, segments=10)
    # Elbow fitting & hex union nut
    add_beveled_box(bm, (px_pipe, rad_y, rad_z1 - 0.028), (0.044, 0.044, 0.044), mat_iron, 0.008, 1)
    # Vintage Globe Valve + Spoked Handwheel
    vx = rad_start_x - 0.105
    vz = rad_z1 - 0.028
    add_beveled_box(bm, (vx, rad_y, vz), (0.048, 0.044, 0.044), mat_brass, 0.008, 2)
    add_cylinder_segment(bm, (vx, rad_y, vz + 0.02), (vx, rad_y, vz + 0.068), 0.007, mat_brass, segments=8)
    # Valve handwheel ring (octagonal torus approximation) + spokes
    wheel_z = vz + 0.068
    w_pts = [(vx + 0.036 * math.cos(2 * math.pi * k / 12), rad_y + 0.036 * math.sin(2 * math.pi * k / 12), wheel_z) for k in range(13)]
    add_tube_along_points(bm, w_pts, 0.0055, mat_iron, segments=6, cap=False)
    add_cylinder_segment(bm, (vx - 0.036, rad_y, wheel_z), (vx + 0.036, rad_y, wheel_z), 0.004, mat_iron, segments=6)
    add_cylinder_segment(bm, (vx, rad_y - 0.036, wheel_z), (vx, rad_y + 0.036, wheel_z), 0.004, mat_iron, segments=6)

    # Lower return pipe into floor
    rx_pipe = rad_end_x + 0.16
    add_cylinder_segment(bm, (rad_end_x + 0.03, rad_y, rad_z0 + 0.028), (rx_pipe, rad_y, rad_z0 + 0.028), 0.015, mat_iron, segments=10)
    add_cylinder_segment(bm, (rx_pipe, rad_y, rad_z0 + 0.028), (rx_pipe, rad_y, 0.00), 0.015, mat_iron, segments=10)
    add_beveled_box(bm, (rx_pipe, rad_y, rad_z0 + 0.028), (0.044, 0.044, 0.044), mat_iron, 0.008, 1)

    return finalize_bmesh_to_object(bm, "SM_Wall_Bay_Window", materials)


def add_electric_meter_dd28(bm, center, mat_body, mat_metal, mat_glass, mat_brass, mat_cer):
    """High-detail 1999 DD28 Mechanical Rotating-Disc Electric Meter (单相机械电表)."""
    cx, cy, cz = center
    # Bakelite stepped rear housing
    add_beveled_box(bm, (cx, cy + 0.025, cz), (0.116, 0.042, 0.168), mat_body, 0.006, 2)
    # Stamped sheet-steel upper dome cover
    add_beveled_box(bm, (cx, cy - 0.012, cz + 0.018), (0.106, 0.044, 0.124), mat_metal, 0.009, 2)
    # White/ivory interior dial face plate inside window
    add_beveled_box(bm, (cx, cy - 0.033, cz + 0.026), (0.078, 0.006, 0.072), mat_cer, 0.001, 1)
    # 5-digit roller register bar
    add_beveled_box(bm, (cx, cy - 0.036, cz + 0.044), (0.062, 0.006, 0.016), mat_body, 0.001, 1)
    # Iconic horizontal aluminum rotating disc (铝盘) protruding slightly through slot!
    add_cylinder_segment(bm, (cx, cy - 0.032, cz + 0.012), (cx, cy - 0.032, cz + 0.016), 0.036, mat_brass, segments=18)
    # Glazed window bezel + dirty glass cover
    add_beveled_box(bm, (cx, cy - 0.039, cz + 0.026), (0.082, 0.004, 0.076), mat_glass, 0.0)
    # Bottom terminal block cover + 4 brass terminal screws
    add_beveled_box(bm, (cx, cy - 0.004, cz - 0.068), (0.098, 0.036, 0.042), mat_body, 0.004, 1)
    for tx in (-0.030, -0.010, 0.010, 0.030):
        add_cylinder_segment(bm, (cx + tx, cy - 0.020, cz - 0.072), (cx + tx, cy - 0.026, cz - 0.072), 0.0045, mat_brass, segments=8)


def build_sm_wall_bay_alcove_meter(materials):
    """
    4. SM_Wall_Bay_Alcove_Meter.fbx (3.20m x 0.24m x 3.10m)
    Iconic 1999 centralized 4-meter electrical box recessed in a wall alcove:
      - True 0.14m deep semi-recessed wall niche (0.92m x 0.84m)
      - Chipped green steel cabinet housing + ajar hinged door (~24 deg open!) with louvers & 4 glass viewing windows
      - 4 full-3D DD28 rotating-disc electric meters + ceramic fuse carriers + Bakelite knife switch
      - Swept 3D copper/cloth wire harnesses looping between meters, fuses, and overhead cast-iron junction box!
    """
    bm = bmesh.new()
    hw = BAY_W * 0.5
    ax0, ax1 = -0.46, 0.46
    az0, az1 = 1.32, 2.16

    mat_plaster = MAT_IDX["MI_Wall_Plaster_Upper"]
    mat_dado    = MAT_IDX["MI_Wall_Wainscot_Green"]
    mat_brick   = MAT_IDX["MI_Wall_ExposedBrick"]
    mat_conc    = MAT_IDX["MI_Concrete_Structural"]
    mat_steel   = MAT_IDX["MI_Metal_GreenSteel"]
    mat_iron    = MAT_IDX["MI_Metal_RustedIron"]
    mat_pipe    = MAT_IDX["MI_Metal_GalvanizedPipe"]
    mat_brass   = MAT_IDX["MI_Brass_Hardware"]
    mat_cer     = MAT_IDX["MI_Ceramic_Porcelain"]
    mat_wood    = MAT_IDX["MI_Wood_AgedDoor"]
    mat_glass   = MAT_IDX["MI_Glass_Dirty"]
    mat_paper   = MAT_IDX["MI_Paper_Seal"]

    # Lower wall below dado (continuous across full 3.20m bay)
    add_distressed_wall_panel_with_spalling(
        bm, -hw, hw, BASEBOARD_H, DADO_H, 0.0, WALL_T,
        mat_dado, mat_brick, mat_conc,
        spall_patches=[(-1.05, 0.46, 0.28, 0.17, 83)],
        seed=401, grid_step=0.06, noise_amp=0.0024,
        lock_x_min=-hw, lock_x_max=hw,
    )
    add_beveled_box(bm, (0.0, WALL_T * 0.5, BASEBOARD_H * 0.5), (BAY_W, WALL_T, BASEBOARD_H), mat_conc, 0.0)
    add_beveled_box(bm, (0.0, WALL_T * 0.5, (DADO_H + 1.29) * 0.5), (BAY_W, WALL_T, 0.042), mat_conc, 0.0)

    # Upper wall left & right of alcove + strip above alcove
    for idx, (sx0, sx1) in enumerate([(-hw, ax0), (ax1, hw)]):
        add_distressed_wall_panel_with_spalling(
            bm, sx0, sx1, 1.29, CORNICE_H, 0.0, WALL_T,
            mat_plaster, mat_brick, mat_conc,
            spall_patches=[(sx0 + (sx1 - sx0) * 0.5, 2.20, 0.25, 0.17, 91 + idx)] if idx == 1 else [],
            seed=410 + idx, grid_step=0.055, noise_amp=0.0028,
            lock_x_min=sx0, lock_x_max=sx1,
        )
    # Strip directly above alcove (Z=2.16..2.94m)
    add_distressed_wall_panel_with_spalling(
        bm, ax0, ax1, az1, CORNICE_H, 0.0, WALL_T,
        mat_plaster, mat_brick, mat_conc, spall_patches=[],
        seed=415, grid_step=0.06, noise_amp=0.0022,
    )
    # Strip between dado rail (1.29) and alcove bottom (1.32)
    add_beveled_box(bm, (0.0, WALL_T * 0.5, 1.305), (ax1 - ax0, WALL_T, 0.032), mat_plaster, 0.0)
    # Alcove recessed concrete back wall (Y in [0.14, 0.24]) & surround cheeks
    add_beveled_box(bm, (0.0, 0.19, (az0 + az1) * 0.5), (ax1 - ax0 + 0.02, 0.10, az1 - az0 + 0.02), mat_conc, 0.0)
    add_beveled_box(bm, (0.0, WALL_T * 0.5, (CORNICE_H + WALL_H) * 0.5), (BAY_W, WALL_T, WALL_H - CORNICE_H), mat_conc, 0.0)

    # Baseboard, dado rail, cornice, conduits
    add_wall_baseboard_dado_cornice_conduits(bm, -hw, hw, add_conduits=True, conduit_drop_x=None, seed=41)

    # 1. Heavy Semi-Recessed Steel Meter Cabinet Housing (0.88m x 0.80m x 0.21m, Y from -0.075 to +0.135)
    bx_w, bx_h = 0.86, 0.78
    bx_z = (az0 + az1) * 0.5   # 1.74m
    box_y_front = -0.068
    box_y_back = 0.135
    box_d = box_y_back - box_y_front
    box_yc = (box_y_front + box_y_back) * 0.5
    wt = 0.016

    # Cabinet top, bottom, left, right steel walls + rear wooden/phenolic mounting backboard
    add_beveled_box(bm, (0.0, box_yc, bx_z + bx_h * 0.5 - wt * 0.5), (bx_w, box_d, wt), mat_steel, 0.003, 1)
    add_beveled_box(bm, (0.0, box_yc, bx_z - bx_h * 0.5 + wt * 0.5), (bx_w, box_d, wt), mat_steel, 0.003, 1)
    add_beveled_box(bm, (-bx_w * 0.5 + wt * 0.5, box_yc, bx_z), (wt, box_d, bx_h), mat_steel, 0.003, 1)
    add_beveled_box(bm, ( bx_w * 0.5 - wt * 0.5, box_yc, bx_z), (wt, box_d, bx_h), mat_steel, 0.003, 1)
    # Recessed dark backing board
    add_beveled_box(bm, (0.0, box_y_back - 0.016, bx_z), (bx_w - 0.036, 0.022, bx_h - 0.036), mat_wood, 0.003, 1)
    # Outer flanged steel trim collar overlapping masonry recess
    for tx, tz, tw, th in [
        (0.0, bx_z + bx_h * 0.5 + 0.012, bx_w + 0.056, 0.032),
        (0.0, bx_z - bx_h * 0.5 - 0.012, bx_w + 0.056, 0.032),
        (-bx_w * 0.5 - 0.012, bx_z, 0.032, bx_h + 0.016),
        ( bx_w * 0.5 + 0.012, bx_z, 0.032, bx_h + 0.016),
    ]:
        add_beveled_box(bm, (tx, -0.008, tz), (tw, 0.018, th), mat_steel, 0.003, 1)

    # 2. Four Full-3D DD28 Mechanical Rotating-Disc Electric Meters inside Cabinet!
    meter_coords = [
        (-0.27, bx_z + 0.16),
        (-0.09, bx_z + 0.16),
        ( 0.09, bx_z + 0.16),
        ( 0.27, bx_z + 0.16),
    ]
    board_y = box_y_back - 0.035
    for mx, mz in meter_coords:
        add_electric_meter_dd28(bm, (mx, board_y - 0.025, mz), mat_iron, mat_pipe, mat_glass, mat_brass, mat_cer)
        # Ceramic blade fuse carrier directly below each meter
        add_beveled_box(bm, (mx, board_y - 0.018, mz - 0.19), (0.044, 0.038, 0.072), mat_cer, 0.004, 2)
        add_beveled_box(bm, (mx, board_y - 0.038, mz - 0.19), (0.028, 0.016, 0.048), mat_cer, 0.003, 1)

    # Bottom Main Porcelain Knife Switch (胶盖刀开关) & Brass Busbar Rail
    add_beveled_box(bm, (-0.18, board_y - 0.022, bx_z - 0.24), (0.14, 0.044, 0.11), mat_iron, 0.005, 2)
    add_beveled_box(bm, ( 0.14, board_y - 0.014, bx_z - 0.24), (0.34, 0.014, 0.024), mat_brass, 0.002, 1)

    # 3. Swept 3D Coiled Copper Wire Harness inside Box!
    for idx, (mx, mz) in enumerate(meter_coords):
        # Wire from meter bottom terminal -> ceramic fuse -> main busbar
        w1 = [
            (mx - 0.020, board_y - 0.042, mz - 0.088),
            (mx - 0.028, board_y - 0.056, mz - 0.125),
            (mx - 0.008, board_y - 0.044, mz - 0.155),
        ]
        add_tube_along_points(bm, w1, 0.0042, mat_brass, segments=6)
        w2 = [
            (mx + 0.018, board_y - 0.042, mz - 0.088),
            (mx + 0.032, board_y - 0.058, mz - 0.145),
            (mx + 0.015, board_y - 0.038, bx_z - 0.228),
        ]
        add_tube_along_points(bm, w2, 0.0042, mat_iron, segments=6)
        # Overhead feeder bundle dropping from top conduit glands into each meter
        w_top = [
            (-0.08 + idx * 0.055, board_y - 0.012, bx_z + bx_h * 0.5 - 0.015),
            (mx * 0.85, board_y - 0.030, bx_z + 0.30),
            (mx, board_y - 0.036, mz + 0.072),
        ]
        add_tube_along_points(bm, w_top, 0.0045, mat_brass if idx % 2 == 0 else mat_iron, segments=6)

    # 4. Slightly Ajar Hinged Sheet-Steel Meter Box Door (-38 deg -> swings OUTWARD toward corridor -Y, revealing all 4 meters!)
    pivot = Vector((-bx_w * 0.5 + 0.008, box_y_front, bx_z))
    open_ang = math.radians(-38.0)
    door_mat = Matrix.Translation(pivot) @ Matrix.Rotation(open_ang, 4, 'Z')
    dbm = bmesh.new()
    dw, dh = bx_w - 0.012, bx_h - 0.012
    # Perforated front sheet with 4 horizontal viewing window cutouts (built from frame rails + dividers)
    win_z0, win_z1 = 0.07, 0.22
    # Top solid strip above viewing windows
    add_beveled_box(dbm, (dw * 0.5, -0.008, (win_z1 + dh * 0.5) * 0.5), (dw, 0.016, dh * 0.5 - win_z1), mat_steel, 0.003, 1)
    # Bottom solid door section below viewing windows
    add_beveled_box(dbm, (dw * 0.5, -0.008, (-dh * 0.5 + win_z0) * 0.5), (dw, 0.016, win_z0 + dh * 0.5), mat_steel, 0.003, 1)
    # Vertical mullions dividing the 4 meter viewing windows
    mullion_xs = [0.04, 0.23, 0.425, 0.62, dw - 0.04]
    for mx_d in mullion_xs:
        add_beveled_box(dbm, (mx_d, -0.008, (win_z0 + win_z1) * 0.5), (0.046, 0.016, win_z1 - win_z0 + 0.01), mat_steel, 0.002, 1)
    # Dirty glass strip behind viewing windows
    add_beveled_box(dbm, (dw * 0.5, 0.002, (win_z0 + win_z1) * 0.5), (dw - 0.08, 0.004, win_z1 - win_z0), mat_glass, 0.0)
    # Stamped ventilation louvers on lower door face
    for lv in range(5):
        lz = -0.14 - lv * 0.032
        add_beveled_box(dbm, (dw * 0.5, -0.018, lz), (0.42, 0.010, 0.012), mat_steel, 0.002, 1, rot_euler=(-0.38, 0.0, 0.0))
    # Slightly crooked enamel warning notice plate on lower-left door
    add_beveled_box(dbm, (0.20, -0.019, -0.03), (0.16, 0.005, 0.095), mat_paper, 0.001, 1, rot_euler=(0.0, 0.04, 0.0))
    # Latch hasp + cylindrical handle on right edge
    add_beveled_box(dbm, (dw - 0.038, -0.022, -0.02), (0.036, 0.018, 0.074), mat_iron, 0.003, 1)
    add_cylinder_segment(dbm, (dw - 0.038, -0.034, -0.05), (dw - 0.038, -0.034, 0.01), 0.006, mat_brass, segments=8)

    bmesh.ops.transform(dbm, matrix=door_mat, verts=dbm.verts)
    vmap = {v.index: bm.verts.new(v.co) for v in dbm.verts}
    for f in dbm.faces:
        nf = bm.faces.new([vmap[v.index] for v in f.verts])
        nf.material_index = f.material_index
    dbm.free()

    # 2 Heavy Barrel Pin Hinges on cabinet left edge
    for hz in (bx_z - 0.24, bx_z + 0.24):
        add_cylinder_segment(bm, (-bx_w * 0.5 + 0.006, box_y_front - 0.008, hz - 0.032),
                             (-bx_w * 0.5 + 0.006, box_y_front - 0.008, hz + 0.032), 0.009, mat_iron, segments=10)

    # 5. Overhead Surface-Mounted Distribution Junction Box (分线盒) & 3 Steel Pipe Risers!
    jb_z = 2.46
    add_beveled_box(bm, (0.0, -0.034, jb_z), (0.28, 0.072, 0.16), mat_pipe, 0.006, 2)
    add_beveled_box(bm, (0.0, -0.072, jb_z), (0.295, 0.010, 0.172), mat_iron, 0.003, 1)
    # 3 vertical conduit risers from meter box top -> junction box -> ceiling trunking
    for rx in (-0.085, 0.0, 0.085):
        add_cylinder_segment(bm, (rx, -0.024, bx_z + bx_h * 0.5), (rx, -0.024, 2.77), 0.013, mat_pipe, segments=10)
        # Locknut collars entering meter box & junction box
        add_cylinder_segment(bm, (rx, -0.024, bx_z + bx_h * 0.5), (rx, -0.024, bx_z + bx_h * 0.5 + 0.018), 0.019, mat_brass, segments=6)
        add_pipe_clamp(bm, (rx, -0.024, 2.28), horizontal_x=False, pipe_r=0.013)

    return finalize_bmesh_to_object(bm, "SM_Wall_Bay_Alcove_Meter", materials)


def build_sm_floor_bay_terrazzo(materials):
    """
    5. SM_Floor_Bay_Terrazzo.fbx (3.20m x 2.88m x 0.12m)
    1999 institutional terrazzo floor with real inlaid 3D brass divider strips (0.80m grid),
    subtle mortar recess along strips, realistic concrete settling undulation, and 3 sculpted
    shallow damp puddle basins catching grazing window & lamp reflections!
    """
    bm = bmesh.new()
    hw = BAY_W * 0.5       # 1.60m
    hd = FLOOR_W * 0.5     # 1.44m
    slab_t = 0.12

    mat_terrazzo = MAT_IDX["MI_Terrazzo_Floor"]
    mat_brass    = MAT_IDX["MI_Terrazzo_BrassStrip"]
    mat_conc     = MAT_IDX["MI_Concrete_Structural"]

    # Subdivided top walking surface (grid ~8cm) with shallow puddle depressions & brass-line grooves
    nx, ny = 40, 36
    puddles = [
        (-0.55,  0.18, 0.58, 0.44, 0.0048),
        ( 0.72, -0.22, 0.52, 0.36, 0.0042),
        ( 0.08,  0.48, 0.42, 0.32, 0.0036),
    ]
    brass_xs = [-0.80, 0.0, 0.80]
    brass_ys = [-0.80, 0.0, 0.80]

    grid = []
    for iy in range(ny + 1):
        y = -hd + (2.0 * hd) * (iy / ny)
        row = []
        for ix in range(nx + 1):
            x = -hw + (2.0 * hw) * (ix / nx)
            sw = seam_weight_1d(x, -hw, hw, margin=0.10) * seam_weight_1d(y, -hd, hd, margin=0.10)
            z = smooth_noise_3d(x * 0.9, y * 0.9, 0.0, seed=501) * 0.0024 * sw

            # Shallow wear / puddle basins
            for (px, py, rx, ry, depth) in puddles:
                d2 = ((x - px) / rx) ** 2 + ((y - py) / ry) ** 2
                if d2 < 1.0:
                    w = (1.0 - d2) ** 2
                    z -= depth * w * sw

            # Micro-groove depression right along inlaid brass divider seams
            min_dx = min(abs(x - bx) for bx in brass_xs)
            min_dy = min(abs(y - by) for by in brass_ys)
            if min_dx < 0.025 or min_dy < 0.025:
                z -= 0.0014 * sw

            row.append(bm.verts.new((x, y, z)))
        grid.append(row)

    new_faces = []
    for iy in range(ny):
        for ix in range(nx):
            f = bm.faces.new((grid[iy][ix], grid[iy][ix + 1], grid[iy + 1][ix + 1], grid[iy + 1][ix]))
            f.material_index = mat_terrazzo
            new_faces.append(f)

    # Bottom slab face & perimeter edges (solid 0.12m floor slab, zero light leaks)
    b00 = bm.verts.new((-hw, -hd, -slab_t))
    b10 = bm.verts.new(( hw, -hd, -slab_t))
    b11 = bm.verts.new(( hw,  hd, -slab_t))
    b01 = bm.verts.new((-hw,  hd, -slab_t))
    f_bot = bm.faces.new((b00, b01, b11, b10))
    f_bot.material_index = mat_conc
    new_faces.append(f_bot)

    # Perimeter skirt
    bot_s = [b00] + [bm.verts.new((-hw + 2 * hw * (ix / nx), -hd, -slab_t)) for ix in range(1, nx)] + [b10]
    bot_n = [b01] + [bm.verts.new((-hw + 2 * hw * (ix / nx),  hd, -slab_t)) for ix in range(1, nx)] + [b11]
    bot_w = [b00] + [bm.verts.new((-hw, -hd + 2 * hd * (iy / ny), -slab_t)) for iy in range(1, ny)] + [b01]
    bot_e = [b10] + [bm.verts.new(( hw, -hd + 2 * hd * (iy / ny), -slab_t)) for iy in range(1, ny)] + [b11]
    for ix in range(nx):
        f1 = bm.faces.new((bot_s[ix], bot_s[ix + 1], grid[0][ix + 1], grid[0][ix]))
        f2 = bm.faces.new((grid[ny][ix], grid[ny][ix + 1], bot_n[ix + 1], bot_n[ix]))
        f1.material_index = mat_conc
        f2.material_index = mat_conc
        new_faces.extend([f1, f2])
    for iy in range(ny):
        f1 = bm.faces.new((grid[iy][0], grid[iy + 1][0], bot_w[iy + 1], bot_w[iy]))
        f2 = bm.faces.new((bot_e[iy], bot_e[iy + 1], grid[iy + 1][nx], grid[iy][nx]))
        f1.material_index = mat_conc
        f2.material_index = mat_conc
        new_faces.extend([f1, f2])
    bmesh.ops.recalc_face_normals(bm, faces=new_faces)

    # Real 3D Inlaid Brass Terrazzo Divider Strips (4.5mm wide, catching thin golden glints!)
    for bx in brass_xs:
        add_beveled_box(bm, (bx, 0.0, 0.0004), (0.0048, FLOOR_W - 0.02, 0.0032), mat_brass, 0.001, 1)
    for by in brass_ys:
        add_beveled_box(bm, (0.0, by, 0.0004), (BAY_W - 0.01, 0.0048, 0.0032), mat_brass, 0.001, 1)
    # Edge seam strips at X = +-1.596
    for bx in (-hw + 0.003, hw - 0.003):
        add_beveled_box(bm, (bx, 0.0, 0.0003), (0.0042, FLOOR_W - 0.02, 0.0030), mat_brass, 0.001, 1)

    return finalize_bmesh_to_object(bm, "SM_Floor_Bay_Terrazzo", materials)


def build_sm_ceiling_bay_beam(materials):
    """
    6. SM_Ceiling_Bay_Beam.fbx (3.20m x 2.88m, clear soffit Z=3.10m, dropped beam Z=2.82m)
    Heavy dropped 0.28m reinforced concrete cross-beams + side longitudinal haunches,
    damp peeling/sagging ceiling concrete soffit, exposed ceiling conduit pipe, AND
    a sculpted 1999 industrial wire-caged enamel bulkhead pendant lamp + weathered
    twin-tube fluorescent batten frame!
    """
    bm = bmesh.new()
    hw = BAY_W * 0.5
    hd = FLOOR_W * 0.5
    z_soffit = WALL_H      # 3.10m
    z_top = WALL_H + 0.16  # 3.26m

    mat_ceil  = MAT_IDX["MI_Ceiling_MoldyConcrete"]
    mat_conc  = MAT_IDX["MI_Concrete_Structural"]
    mat_steel = MAT_IDX["MI_Metal_GreenSteel"]
    mat_iron  = MAT_IDX["MI_Metal_RustedIron"]
    mat_pipe  = MAT_IDX["MI_Metal_GalvanizedPipe"]
    mat_cer   = MAT_IDX["MI_Ceramic_Porcelain"]
    mat_glass = MAT_IDX["MI_Glass_Dirty"]
    mat_bulb  = MAT_IDX["MI_Emissive_Bulb"]

    # 1. Subdivided Damp Concrete Ceiling Soffit with Water-Damage Peeling Blisters (Z=3.10m)
    nx, ny = 28, 24
    grid = []
    for iy in range(ny + 1):
        y = -hd + 2.0 * hd * (iy / ny)
        row = []
        for ix in range(nx + 1):
            x = -hw + 2.0 * hw * (ix / nx)
            sw = seam_weight_1d(x, -hw, hw, margin=0.10) * seam_weight_1d(y, -hd, hd, margin=0.10)
            sag = smooth_noise_3d(x * 1.1, y * 1.1, 3.1, seed=601) * 0.0055 * sw
            # Subtle damp peeling bulge near one corner of the coffer
            d_blister = math.hypot((x - 0.55) / 0.45, (y + 0.35) / 0.38)
            if d_blister < 1.0:
                sag -= 0.0075 * ((1.0 - d_blister) ** 2) * sw
            row.append(bm.verts.new((x, y, z_soffit + sag)))
        grid.append(row)

    new_faces = []
    for iy in range(ny):
        for ix in range(nx):
            # Face downward (-Z)
            f = bm.faces.new((grid[iy][ix], grid[iy + 1][ix], grid[iy + 1][ix + 1], grid[iy][ix + 1]))
            f.material_index = mat_ceil
            new_faces.append(f)

    # Top structural slab lid (watertight against sky/sun light leaks!)
    t00 = bm.verts.new((-hw, -hd, z_top))
    t10 = bm.verts.new(( hw, -hd, z_top))
    t11 = bm.verts.new(( hw,  hd, z_top))
    t01 = bm.verts.new((-hw,  hd, z_top))
    f_top = bm.faces.new((t00, t10, t11, t01))
    f_top.material_index = mat_conc
    new_faces.append(f_top)
    # Close perimeter edges of top slab
    add_beveled_box(bm, (0.0, 0.0, z_top - 0.07), (BAY_W, FLOOR_W, 0.14), mat_conc, 0.0)
    bmesh.ops.recalc_face_normals(bm, faces=new_faces)

    # 2. Dropped 0.28m Concrete Structural Cross-Beam (X=-1.47m, spanning across corridor!)
    beam_w = 0.26
    beam_x = -hw + beam_w * 0.5
    add_beveled_box(
        bm, (beam_x, 0.0, z_soffit - BEAM_DROP * 0.5),
        (beam_w, FLOOR_W, BEAM_DROP), mat_conc, bevel_width=0.012, segments=3
    )
    # Formwork timber seam ribs along beam bottom for authentic cast-in-place 1990s concrete texture
    for fy in (-0.65, 0.0, 0.65):
        add_beveled_box(bm, (beam_x, fy, z_soffit - BEAM_DROP - 0.001), (beam_w - 0.02, 0.008, 0.004), mat_conc, 0.001, 1)

    # Side longitudinal haunch beams above walls (Y = +-1.16m)
    for hy in (-1.18, 1.18):
        add_beveled_box(bm, (0.0, hy, z_soffit - 0.065), (BAY_W, 0.16, 0.13), mat_conc, bevel_width=0.008, segments=2)

    # 3. Exposed Ceiling Conduit Running Across Coffer into Lamp Canopy
    add_cylinder_segment(bm, (-hw, 0.0, z_soffit - 0.022), (hw, 0.0, z_soffit - 0.022), 0.0095, mat_pipe, segments=10, cap=False)
    for cx in (-0.90, -0.45, 0.45, 0.90):
        add_beveled_box(bm, (cx, 0.0, z_soffit - 0.015), (0.018, 0.036, 0.022), mat_iron, 0.002, 1)

    # 4. Sculpted 1999 Industrial Wire-Caged Enamel Pendant Lamp (center X=+0.12, Y=0.0)
    lx, ly = 0.12, 0.0
    # Cast-iron ceiling rose + hanging conduit stem + chain links (drops below beam soffit for P.T. rhythm!)
    add_cylinder_segment(bm, (lx, ly, z_soffit), (lx, ly, z_soffit - 0.036), 0.056, mat_iron, segments=16)
    add_cylinder_segment(bm, (lx, ly, z_soffit - 0.036), (lx, ly, z_soffit - 0.25), 0.009, mat_pipe, segments=10)
    # Porcelain socket cap
    add_cylinder_segment(bm, (lx, ly, z_soffit - 0.24), (lx, ly, z_soffit - 0.285), 0.032, mat_cer, segments=14)
    # Classic flared green-enamel industrial shade (spun frustum cone)
    shade_z_top = z_soffit - 0.275
    shade_z_bot = z_soffit - 0.345
    ret_shade = bmesh.ops.create_cone(
        bm, cap_ends=False, cap_tris=False, segments=24,
        radius1=0.165, radius2=0.042, depth=0.070,
        matrix=Matrix.Translation((lx, ly, (shade_z_top + shade_z_bot) * 0.5))
    )
    vset = set(ret_shade["verts"])
    shade_faces = [f for f in bm.faces if all(v in vset for v in f.verts)]
    for f in shade_faces:
        f.material_index = mat_steel
    # Thicken enamel shade with rolled bottom rim ring
    rim_pts = [(lx + 0.165 * math.cos(2 * math.pi * k / 24), ly + 0.165 * math.sin(2 * math.pi * k / 24), shade_z_bot) for k in range(25)]
    add_tube_along_points(bm, rim_pts, 0.0055, mat_iron, segments=6, cap=False)

    # Inner Glowing Bulb + Frosted/Dirty Protective Glass Bell Dome
    bulb_z = shade_z_bot - 0.038
    ret_bulb = bmesh.ops.create_uvsphere(
        bm, u_segments=14, v_segments=10, radius=0.034,
        matrix=Matrix.Translation((lx, ly, bulb_z))
    )
    bset = set(ret_bulb["verts"])
    for f in bm.faces:
        if all(v in bset for v in f.verts):
            f.material_index = mat_bulb

    # Protective glass bell dome around bulb
    ret_dome = bmesh.ops.create_uvsphere(
        bm, u_segments=16, v_segments=12, radius=0.068,
        matrix=Matrix.Translation((lx, ly, bulb_z - 0.010)) @ Matrix.Diagonal((1.0, 1.0, 1.25, 1.0))
    )
    dset = set(ret_dome["verts"])
    for f in bm.faces:
        if all(v in dset for v in f.verts):
            f.material_index = mat_glass

    # REAL 3D Welded Wire Explosion-Proof Protective Cage (铁丝防爆网罩: 8 curved ribs + 2 rings!)
    cage_top_z = shade_z_bot - 0.005
    cage_bot_z = bulb_z - 0.112
    for rib_i in range(8):
        ang = (2.0 * math.pi * rib_i) / 8.0
        ca, sa = math.cos(ang), math.sin(ang)
        rib_pts = []
        for s in range(9):
            t = s / 8.0
            r = 0.088 * math.sin(t * math.pi * 0.55 + 0.42) if t < 0.75 else 0.088 * (1.0 - (t - 0.75) * 3.1)
            r = max(0.018, r)
            rz = cage_top_z + (cage_bot_z - cage_top_z) * t
            rib_pts.append((lx + ca * r, ly + sa * r, rz))
        add_tube_along_points(bm, rib_pts, 0.0026, mat_iron, segments=5, cap=False)
    for ring_z, ring_r in ((cage_top_z - 0.025, 0.086), (bulb_z - 0.045, 0.088), (cage_bot_z + 0.006, 0.032)):
        r_pts = [(lx + ring_r * math.cos(2 * math.pi * k / 18), ly + ring_r * math.sin(2 * math.pi * k / 18), ring_z) for k in range(19)]
        add_tube_along_points(bm, r_pts, 0.0028, mat_iron, segments=5, cap=False)

    # 5. Secondary Derelict Twin-Tube Fluorescent Batten Bracket (offset along ceiling beside beam)
    fx_c, fy_c = 0.88, 0.0
    add_beveled_box(bm, (fx_c, fy_c, z_soffit - 0.032), (1.18, 0.11, 0.056), mat_pipe, 0.005, 1)
    # End tombstone socket caps + one intact unlit dusty glass fluorescent tube + one missing/sagging tube!
    for end_x in (fx_c - 0.56, fx_c + 0.56):
        add_beveled_box(bm, (end_x, fy_c - 0.028, z_soffit - 0.072), (0.026, 0.022, 0.038), mat_cer, 0.002, 1)
        add_beveled_box(bm, (end_x, fy_c + 0.028, z_soffit - 0.072), (0.026, 0.022, 0.038), mat_cer, 0.002, 1)
    add_cylinder_segment(bm, (fx_c - 0.55, fy_c - 0.028, z_soffit - 0.076), (fx_c + 0.55, fy_c - 0.028, z_soffit - 0.076),
                         0.015, mat_glass, segments=12)
    # Crooked partially detached second tube
    add_cylinder_segment(bm, (fx_c - 0.55, fy_c + 0.028, z_soffit - 0.076), (fx_c + 0.52, fy_c + 0.036, z_soffit - 0.118),
                         0.015, mat_glass, segments=12)

    return finalize_bmesh_to_object(bm, "SM_Ceiling_Bay_Beam", materials)


def build_sm_door_1999_security(materials):
    """
    7. SM_Door_1999_Security.fbx (0.88m x 0.14m x 2.04m)
    Pivot at bottom-left hinge (0, 0, 0), leaf extends +X in [0.0, 0.88], Z in [0.0, 2.04],
    corridor-facing front toward -Y so it drops directly into SM_Wall_Bay_Doorway and rotates cleanly!
    Double-layer 1999 Chinese apartment door:
      - Recessed 5-panel solid aged timber inner door + brass peephole + brass lever handle + deadbolt + warped enamel unit plate
      - Outer green-painted wrought-iron security grille gate (防盗铁栅外门) with geometric diamond bars, welded lockbox, & louvered lower steel kickplate!
    """
    bm = bmesh.new()
    dw = 0.876
    dh = 2.042
    cx = dw * 0.5

    mat_wood  = MAT_IDX["MI_Wood_AgedDoor"]
    mat_steel = MAT_IDX["MI_Metal_GreenSteel"]
    mat_iron  = MAT_IDX["MI_Metal_RustedIron"]
    mat_brass = MAT_IDX["MI_Brass_Hardware"]
    mat_glass = MAT_IDX["MI_Glass_Dirty"]
    mat_paper = MAT_IDX["MI_Paper_Seal"]

    # ===== PART A: SOLID 5-PANEL AGED TIMBER INNER DOOR (Y in [0.045, 0.090]) =====
    wood_y = 0.068
    wood_t = 0.044
    # Center recessed core slab
    add_beveled_box(bm, (cx, wood_y, dh * 0.5), (dw - 0.02, 0.022, dh - 0.02), mat_wood, 0.002, 1)

    # Raised perimeter stiles & horizontal rails (creating deep 12mm recessed panels!)
    stile_w = 0.112
    add_beveled_box(bm, (stile_w * 0.5, wood_y, dh * 0.5), (stile_w, wood_t, dh), mat_wood, 0.005, 2)
    add_beveled_box(bm, (dw - stile_w * 0.5, wood_y, dh * 0.5), (stile_w, wood_t, dh), mat_wood, 0.005, 2)
    # Center mullion stile
    add_beveled_box(bm, (cx, wood_y, dh * 0.5), (0.084, wood_t, dh - 0.24), mat_wood, 0.005, 2)
    # Horizontal rails: bottom kick rail, middle lock rail, upper cross rail, top rail
    for rz, rh in ((0.095, 0.19), (0.98, 0.16), (1.42, 0.085), (dh - 0.075, 0.15)):
        add_beveled_box(bm, (cx, wood_y, rz), (dw - 0.01, wood_t, rh), mat_wood, 0.005, 2)

    # Raised beveled panel inserts inside the 4 recessed panel bays
    for px in (cx - 0.195, cx + 0.195):
        for pz, ph in ((0.54, 0.60), (1.68, 0.36)):
            add_beveled_box(bm, (px, wood_y - 0.003, pz), (0.23, 0.032, ph), mat_wood, 0.008, 2)

    # Turned Brass Peephole (黄铜猫眼) at Z=1.54m
    add_cylinder_segment(bm, (cx, wood_y - 0.028, 1.54), (cx, wood_y + 0.026, 1.54), 0.014, mat_brass, segments=14)
    add_cylinder_segment(bm, (cx, wood_y - 0.030, 1.54), (cx, wood_y - 0.024, 1.54), 0.009, mat_glass, segments=12)

    # Vintage Brass Mortise Lockset, Lever Handle & Upper Slide Deadbolt
    lx = dw - 0.072
    add_beveled_box(bm, (lx, wood_y - 0.025, 0.98), (0.044, 0.008, 0.185), mat_brass, 0.002, 1)
    add_cylinder_segment(bm, (lx, wood_y - 0.025, 1.01), (lx, wood_y - 0.068, 1.01), 0.010, mat_brass, segments=10)
    add_cylinder_segment(bm, (lx + 0.008, wood_y - 0.068, 1.01), (lx - 0.098, wood_y - 0.068, 1.01), 0.009, mat_brass, segments=10)
    # Deadbolt cylinder
    add_cylinder_segment(bm, (lx, wood_y - 0.022, 0.92), (lx, wood_y - 0.032, 0.92), 0.014, mat_brass, segments=12)

    # Slightly Warped Enamel Room Number Plate (微翘门牌底板) at Z=1.70m
    p_bm = bmesh.new()
    pw, ph = 0.155, 0.092
    nx_p, nz_p = 6, 4
    p_grid = []
    for iz in range(nz_p + 1):
        row = []
        for ix in range(nx_p + 1):
            u = ix / nx_p
            v = iz / nz_p
            # Curl the top-right corner slightly outward for 1999 aged wear!
            curl = -0.012 * ((u * v) ** 2.2)
            row.append(p_bm.verts.new((cx - pw * 0.5 + u * pw, wood_y - 0.026 + curl, 1.70 - ph * 0.5 + v * ph)))
        p_grid.append(row)
    for iz in range(nz_p):
        for ix in range(nx_p):
            f = p_bm.faces.new((p_grid[iz][ix], p_grid[iz][ix + 1], p_grid[iz + 1][ix + 1], p_grid[iz + 1][ix]))
            f.material_index = mat_paper
    # Solidify enamel plate slightly (2.5mm)
    bmesh.ops.solidify(p_bm, geom=list(p_bm.faces), thickness=0.0028)
    vmap = {v.index: bm.verts.new(v.co) for v in p_bm.verts}
    for f in p_bm.faces:
        nf = bm.faces.new([vmap[v.index] for v in f.verts])
        nf.material_index = mat_paper
    p_bm.free()
    # 2 rusty mounting nails on left/right of enamel plate
    for nx_nail in (cx - pw * 0.42, cx + pw * 0.42):
        add_cylinder_segment(bm, (nx_nail, wood_y - 0.024, 1.70), (nx_nail, wood_y - 0.030, 1.70), 0.0035, mat_iron, segments=8)

    # ===== PART B: OUTER GREEN WROUGHT-IRON SECURITY GRILLE GATE (Y in [-0.018, +0.018]) =====
    gy = 0.0
    frame_t = 0.032
    # Welded square-tube perimeter frame
    add_beveled_box(bm, (frame_t * 0.5, gy, dh * 0.5), (frame_t, 0.034, dh), mat_steel, 0.003, 1)
    add_beveled_box(bm, (dw - frame_t * 0.5, gy, dh * 0.5), (frame_t, 0.034, dh), mat_steel, 0.003, 1)
    add_beveled_box(bm, (cx, gy, frame_t * 0.5), (dw, 0.034, frame_t), mat_steel, 0.003, 1)
    add_beveled_box(bm, (cx, gy, dh - frame_t * 0.5), (dw, 0.034, frame_t), mat_steel, 0.003, 1)
    # Horizontal security crossbars
    for hz in (0.78, 1.18, 1.74):
        add_beveled_box(bm, (cx, gy, hz), (dw - frame_t, 0.026, 0.024), mat_steel, 0.003, 1)

    # Lower pressed-steel kick panel with stamped horizontal ribs (Z=0.03..0.77m)
    add_beveled_box(bm, (cx, gy + 0.004, 0.40), (dw - frame_t * 1.8, 0.008, 0.74), mat_steel, 0.001, 1)
    for rib_z in (0.14, 0.25, 0.36, 0.47, 0.58, 0.69):
        add_beveled_box(bm, (cx, gy - 0.005, rib_z), (dw - 0.10, 0.012, 0.024), mat_steel, 0.003, 1)

    # Vertical Ø12mm security iron bars across upper opening (Z=0.78..2.01m)
    n_vbars = 7
    for bi in range(1, n_vbars):
        bx = dw * (bi / n_vbars)
        add_cylinder_segment(bm, (bx, gy, 0.78), (bx, gy, dh - 0.03), 0.0062, mat_steel, segments=8)

    # Classic 1990s Geometric Wrought-Iron Diamond Grille Band (Z=1.18..1.74m)
    for bi in range(n_vbars - 1):
        bx0 = dw * ((bi + 0.5) / n_vbars)
        bx1 = dw * ((bi + 1.5) / n_vbars)
        if bx1 > dw - 0.04:
            continue
        zm = 1.46
        zh = 0.24
        # Diamond diagonals
        add_cylinder_segment(bm, (bx0, gy - 0.004, zm), ((bx0 + bx1) * 0.5, gy - 0.004, zm + zh), 0.005, mat_iron, segments=6)
        add_cylinder_segment(bm, ((bx0 + bx1) * 0.5, gy - 0.004, zm + zh), (bx1, gy - 0.004, zm), 0.005, mat_iron, segments=6)
        add_cylinder_segment(bm, (bx1, gy - 0.004, zm), ((bx0 + bx1) * 0.5, gy - 0.004, zm - zh), 0.005, mat_iron, segments=6)
        add_cylinder_segment(bm, ((bx0 + bx1) * 0.5, gy - 0.004, zm - zh), (bx0, gy - 0.004, zm), 0.005, mat_iron, segments=6)

    # Welded Steel Security Lockbox + Heavy D-Pull Handle + Padlock Hasp on Right Edge
    add_beveled_box(bm, (dw - 0.115, gy, 0.98), (0.165, 0.044, 0.155), mat_steel, 0.004, 1)
    add_cylinder_segment(bm, (dw - 0.085, gy - 0.022, 0.98), (dw - 0.085, gy - 0.032, 0.98), 0.015, mat_brass, segments=12)
    # Welded iron pull handle
    hp_pts = [
        (dw - 0.165, gy - 0.018, 1.07),
        (dw - 0.165, gy - 0.056, 1.06),
        (dw - 0.165, gy - 0.058, 0.90),
        (dw - 0.165, gy - 0.018, 0.89),
    ]
    add_tube_along_points(bm, hp_pts, 0.0075, mat_iron, segments=8)

    # 3 Heavy Barrel Hinges along Left Edge (X=0.0)
    for hz in (0.32, 1.02, 1.76):
        add_cylinder_segment(bm, (0.0, gy - 0.018, hz - 0.045), (0.0, gy - 0.018, hz + 0.045), 0.011, mat_iron, segments=10)

    return finalize_bmesh_to_object(bm, "SM_Door_1999_Security", materials)


def add_torus_chain_link(bm, center, rot_euler, major_r=0.024, minor_r=0.0065, stretch=1.45, mat_idx=0):
    """Single forged 3D oval iron chain link."""
    pts = []
    segs = 14
    rot_m = Euler(rot_euler, 'XYZ').to_matrix()
    c_vec = Vector(center)
    for i in range(segs + 1):
        a = (2.0 * math.pi * i) / segs
        lp = Vector((math.cos(a) * major_r * stretch, math.sin(a) * major_r, 0.0))
        pts.append(c_vec + rot_m @ lp)
    add_tube_along_points(bm, pts, minor_r, mat_idx, segments=6, cap=False)


def add_wrinkled_paper_seal(bm, p0, p1, width, normal_y=-1.0, mat_idx=0, seed=1):
    """Subdivided 3D official paper seal strip (封条) with organic wrinkles, crease fold, and curled ends."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    axis = v1 - v0
    length = axis.length
    tangent = axis.normalized()
    n_vec = Vector((0.0, normal_y, 0.0))
    side = tangent.cross(n_vec).normalized()

    nu, nv = 24, 4
    grid = []
    for iv in range(nv + 1):
        sv = (iv / nv - 0.5) * width
        row = []
        for iu in range(nu + 1):
            u = iu / nu
            base = v0 + axis * u + side * sv
            # Wrinkle ripples + central sag over door seam + curled loose ends!
            wrinkle = (
                0.0038 * math.sin(u * 19.0 + seed) * math.cos(sv * 35.0)
                + 0.0022 * math.sin(u * 37.0 - seed * 2.1)
            )
            end_curl = 0.0
            if u < 0.12:
                end_curl = 0.011 * ((0.12 - u) / 0.12) ** 2
            elif u > 0.88:
                end_curl = 0.014 * ((u - 0.88) / 0.12) ** 2
            pos = base + n_vec * (wrinkle + end_curl)
            row.append(bm.verts.new(pos))
        grid.append(row)

    new_faces = []
    for iv in range(nv):
        for iu in range(nu):
            f = bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            f.material_index = mat_idx
            new_faces.append(f)
    bmesh.ops.solidify(bm, geom=new_faces, thickness=0.0018)


def build_sm_door_unit_gate_sealed(materials):
    """
    8. SM_Door_UnitGate_Sealed.fbx (2.40m clear / 2.88m outer x 0.24m wall + 1.1m exterior canopy x 3.10m tall)
    Corridor-start sealed South Unit Entrance Gate:
      - Molded concrete portal frame + flanking masonry piers + overhead transom
      - Double-leaf 1999 green-painted steel & wired-glass iron grille entrance doors
      - Heavy 3D forged linked steel chain wrapped tightly around both center handles + chunky padlock
      - Crossed 3D wrinkled/peeling official paper seal strips (封条)
      - Cantilevered exterior concrete rain canopy (门头雨棚) with sloped corbel brackets!
    """
    bm = bmesh.new()
    outer_hw = END_OUTER_W * 0.5   # 1.44m
    gx0, gx1 = -0.86, 0.86         # 1.72m wide double gate opening
    gz_top = 2.32
    tz0, tz1 = 2.40, 2.84

    mat_plaster = MAT_IDX["MI_Wall_Plaster_Upper"]
    mat_dado    = MAT_IDX["MI_Wall_Wainscot_Green"]
    mat_brick   = MAT_IDX["MI_Wall_ExposedBrick"]
    mat_conc    = MAT_IDX["MI_Concrete_Structural"]
    mat_steel   = MAT_IDX["MI_Metal_GreenSteel"]
    mat_iron    = MAT_IDX["MI_Metal_RustedIron"]
    mat_brass   = MAT_IDX["MI_Brass_Hardware"]
    mat_glass   = MAT_IDX["MI_Glass_Dirty"]
    mat_paper   = MAT_IDX["MI_Paper_Seal"]

    # Flanking masonry side piers
    for idx, (sx0, sx1) in enumerate([(-outer_hw, gx0), (gx1, outer_hw)]):
        add_distressed_wall_panel_with_spalling(
            bm, sx0, sx1, BASEBOARD_H, DADO_H, 0.0, WALL_T,
            mat_dado, mat_brick, mat_conc, spall_patches=[], seed=800 + idx, grid_step=0.06
        )
        add_distressed_wall_panel_with_spalling(
            bm, sx0, sx1, 1.29, CORNICE_H, 0.0, WALL_T,
            mat_plaster, mat_brick, mat_conc, spall_patches=[], seed=810 + idx, grid_step=0.06
        )
        add_beveled_box(bm, ((sx0 + sx1) * 0.5, WALL_T * 0.5, BASEBOARD_H * 0.5), (sx1 - sx0, WALL_T, BASEBOARD_H), mat_conc, 0.0)
        add_beveled_box(bm, ((sx0 + sx1) * 0.5, WALL_T * 0.5, (DADO_H + 1.29) * 0.5), (sx1 - sx0, WALL_T, 0.042), mat_conc, 0.0)
        add_wall_baseboard_dado_cornice_conduits(bm, sx0, sx1, add_conduits=False)

    # Header masonry above transom (Z=2.84..3.10m)
    add_beveled_box(bm, (0.0, WALL_T * 0.5, (tz1 + WALL_H) * 0.5), (END_OUTER_W, WALL_T, WALL_H - tz1), mat_conc, 0.004, 1)
    # Concrete threshold step
    add_beveled_box(bm, (0.0, WALL_T * 0.5, 0.020), (gx1 - gx0 + 0.12, WALL_T + 0.14, 0.040), mat_conc, 0.006, 2)

    # Molded Concrete Portal Frame + Heavy Steel Outer Frame
    for fx in (gx0 + 0.03, gx1 - 0.03):
        add_beveled_box(bm, (fx, WALL_T * 0.5, (0.04 + tz1) * 0.5), (0.062, WALL_T + 0.04, tz1 - 0.04), mat_conc, 0.007, 2)
    add_beveled_box(bm, (0.0, WALL_T * 0.5, (gz_top + tz0) * 0.5), (gx1 - gx0, WALL_T + 0.04, tz0 - gz_top), mat_conc, 0.007, 2)

    # Overhead Wired-Glass Transom Window (Z=2.40..2.84m, 4 panes)
    ty = 0.12
    th = tz1 - tz0 - 0.02
    tzm = (tz0 + tz1) * 0.5
    add_beveled_box(bm, (0.0, ty, tz0 + 0.018), (gx1 - gx0 - 0.10, 0.04, 0.032), mat_steel, 0.003, 1)
    add_beveled_box(bm, (0.0, ty, tz1 - 0.018), (gx1 - gx0 - 0.10, 0.04, 0.032), mat_steel, 0.003, 1)
    for mx in (-0.40, 0.0, 0.40):
        add_beveled_box(bm, (mx, ty, tzm), (0.024, 0.036, th), mat_steel, 0.003, 1)
    add_beveled_box(bm, (0.0, ty + 0.004, tzm), (gx1 - gx0 - 0.14, 0.007, th - 0.04), mat_glass, 0.0)

    # Double-Leaf Green-Steel & Wired-Glass Iron Grille Unit Doors (Y=0.095)
    dy = 0.095
    leaf_w = (gx1 - gx0 - 0.14) * 0.5   # ~0.79m each
    leaf_h = gz_top - 0.045             # ~2.275m
    leaf_zm = 0.045 + leaf_h * 0.5

    for side in (-1, 1):
        lx = side * (leaf_w * 0.5 + 0.006)
        # Outer welded steel tube leaf frame
        add_beveled_box(bm, (lx - leaf_w * 0.5 + 0.022, dy, leaf_zm), (0.044, 0.048, leaf_h), mat_steel, 0.004, 1)
        add_beveled_box(bm, (lx + leaf_w * 0.5 - 0.022, dy, leaf_zm), (0.044, 0.048, leaf_h), mat_steel, 0.004, 1)
        add_beveled_box(bm, (lx, dy, 0.045 + 0.024), (leaf_w, 0.048, 0.048), mat_steel, 0.004, 1)
        add_beveled_box(bm, (lx, dy, gz_top - 0.024), (leaf_w, 0.048, 0.048), mat_steel, 0.004, 1)
        # Mid rail separating steel kickplate from glazed grille
        add_beveled_box(bm, (lx, dy, 0.96), (leaf_w, 0.048, 0.052), mat_steel, 0.004, 1)
        add_beveled_box(bm, (lx, dy, 1.62), (leaf_w - 0.06, 0.030, 0.026), mat_steel, 0.003, 1)

        # Lower ribbed steel kick panel (Z=0.08..0.94m)
        add_beveled_box(bm, (lx, dy + 0.004, 0.51), (leaf_w - 0.08, 0.014, 0.86), mat_steel, 0.002, 1)
        for rz in (0.20, 0.34, 0.48, 0.62, 0.76):
            add_beveled_box(bm, (lx, dy - 0.008, rz), (leaf_w - 0.14, 0.012, 0.028), mat_steel, 0.003, 1)

        # Upper wired-glass panel + 5 vertical security iron bars
        add_beveled_box(bm, (lx, dy + 0.008, 1.62), (leaf_w - 0.09, 0.007, 1.28), mat_glass, 0.0)
        for bi in range(1, 6):
            bx = (lx - leaf_w * 0.5) + leaf_w * (bi / 6.0)
            add_cylinder_segment(bm, (bx, dy - 0.010, 0.96), (bx, dy - 0.010, gz_top - 0.04), 0.007, mat_steel, segments=8)

        # Heavy U-Shaped Welded Pull Handle near Center Seam (X = +-0.095, Z=0.98..1.24)
        hx = side * 0.095
        h_pts = [
            (hx, dy - 0.022, 1.24),
            (hx, dy - 0.082, 1.23),
            (hx, dy - 0.086, 0.98),
            (hx, dy - 0.022, 0.97),
        ]
        add_tube_along_points(bm, h_pts, 0.011, mat_iron, segments=8)

    # ===== HEAVY 3D FORGED STEEL CHAIN WRAPPED AROUND BOTH HANDLES + CHUNKY PADLOCK =====
    # Horizontal wrapped chain coils looping tightly around X in [-0.11, +0.11] at Z=1.08..1.16
    chain_y = dy - 0.092
    for row_idx, cz in enumerate((1.155, 1.105, 1.055)):
        n_links = 7
        for li in range(n_links):
            t = li / (n_links - 1)
            cx_l = -0.105 + 0.210 * t
            cy_l = chain_y - 0.014 * math.sin(t * math.pi)
            alt_rot = (math.pi * 0.5 if (li + row_idx) % 2 == 0 else 0.0)
            add_torus_chain_link(bm, (cx_l, cy_l, cz), (alt_rot, 0.08 * (row_idx - 1), 0.0),
                                 major_r=0.018, minor_r=0.0055, stretch=1.35, mat_idx=mat_iron)
    # Hanging catenary chain loop dropping from both handles down to Z=0.78m!
    n_hang = 15
    for hi in range(n_hang):
        t = hi / (n_hang - 1)
        cx_h = -0.095 + 0.190 * t
        cz_h = 1.04 - 0.26 * math.sin(t * math.pi)
        cy_h = chain_y - 0.012
        slope = math.atan2(-0.26 * math.pi * math.cos(t * math.pi), 0.190)
        alt_r = math.pi * 0.5 if hi % 2 == 0 else 0.0
        add_torus_chain_link(bm, (cx_h, cy_h, cz_h), (alt_r, -slope, 0.0),
                             major_r=0.019, minor_r=0.0058, stretch=1.38, mat_idx=mat_iron)

    # Heavy Brass/Iron Shackle Padlock hanging right at center of chain!
    add_beveled_box(bm, (0.0, chain_y - 0.022, 0.99), (0.068, 0.032, 0.078), mat_brass, 0.006, 2)
    shackle_pts = [
        (-0.020, chain_y - 0.022, 1.028),
        (-0.020, chain_y - 0.022, 1.068),
        ( 0.000, chain_y - 0.022, 1.084),
        ( 0.020, chain_y - 0.022, 1.068),
        ( 0.020, chain_y - 0.022, 1.028),
    ]
    add_tube_along_points(bm, shackle_pts, 0.0075, mat_iron, segments=8)

    # ===== TWO CROSSED 3D WRINKLED OFFICIAL PAPER SEAL STRIPS (立体褶皱封条) =====
    add_wrinkled_paper_seal(bm, (-0.44, dy - 0.038, 1.56), (0.44, dy - 0.038, 1.24),
                            width=0.088, normal_y=-1.0, mat_idx=mat_paper, seed=19)
    add_wrinkled_paper_seal(bm, (-0.42, dy - 0.044, 1.22), (0.44, dy - 0.044, 1.58),
                            width=0.088, normal_y=-1.0, mat_idx=mat_paper, seed=29)

    # ===== EXTERIOR CONCRETE RAIN CANOPY (门头雨棚, Y=+0.24..+1.34m) =====
    add_beveled_box(bm, (0.0, 0.78, 2.94), (2.46, 1.12, 0.16), mat_conc, bevel_width=0.012, segments=2)
    # Side rainwater upturned curb lips on canopy
    for sx in (-1.19, 1.19):
        add_beveled_box(bm, (sx, 0.78, 3.04), (0.08, 1.12, 0.08), mat_conc, 0.006, 1)
    # 2 Sloped Reinforced Concrete Corbel Brackets supporting canopy
    for sx in (-0.98, 0.98):
        corb_prof = [
            (0.24, 2.86), (1.18, 2.86), (1.18, 2.74), (0.24, 2.42)
        ]
        add_profile_extrusion_x(bm, corb_prof, sx - 0.07, sx + 0.07, mat_conc)

    return finalize_bmesh_to_object(bm, "SM_Door_UnitGate_Sealed", materials)


def build_sm_corridor_corner_pillar(materials):
    """
    9. SM_Corridor_Corner_Pillar.fbx (0.40m x 0.40m x 3.10m)
    Reinforced concrete structural corridor column with matching baseboard, damp green wainscot,
    dado trim collar, cornice collar, AND a hero deeply spalled/broken concrete corner cavity
    exposing 2 rusted deformed steel rebars (露筋) + 3 bent stirrup ties (箍筋)!
    """
    bm = bmesh.new()
    hs = 0.20  # 0.40m x 0.40m footprint

    mat_plaster = MAT_IDX["MI_Wall_Plaster_Upper"]
    mat_dado    = MAT_IDX["MI_Wall_Wainscot_Green"]
    mat_conc    = MAT_IDX["MI_Concrete_Structural"]
    mat_wood    = MAT_IDX["MI_Wood_AgedDoor"]
    mat_iron    = MAT_IDX["MI_Metal_RustedIron"]

    # Baseboard concrete collar (Z=0.0..0.16m)
    add_beveled_box(bm, (0.0, 0.0, 0.08), (0.44, 0.44, 0.16), mat_conc, bevel_width=0.010, segments=2)

    # Build subdivided 4-sided column shaft with DEEP CHIPPED/SPALLED CORNER BREAK at (+X, +Y) corner!
    # Wait: the corner facing into the corridor turn at (13.0, -1.24) is (+X, +Y) and (-X, +Y).
    # Let's chip BOTH the (+X, +Y) corner (Z=0.82..1.48m) and (-X, +Y) upper edge (Z=2.18..2.62m)
    # so whichever way the column is rotated, a dramatic damaged rebar corner is always visible!
    nz = 64
    n_side = 12

    def perimeter_point(side, t):
        # CCW around square [-hs, +hs] x [-hs, +hs]
        if side == 0:   return (-hs + 2 * hs * t, -hs)
        elif side == 1: return ( hs, -hs + 2 * hs * t)
        elif side == 2: return ( hs - 2 * hs * t,  hs)
        else:           return (-hs,  hs - 2 * hs * t)

    # Ring of 32 perimeter points per Z level
    rings = []
    ring_spalled = []
    for iz in range(nz + 1):
        z = BASEBOARD_H + (CORNICE_H - BASEBOARD_H) * (iz / nz)
        ring = []
        r_sp = []
        for side in range(4):
            for k in range(n_side):
                t = k / n_side
                x, y = perimeter_point(side, t)
                # Natural chamfer on all 4 vertical corners (12mm)
                rad = math.hypot(x, y)
                if abs(x) > hs - 0.02 and abs(y) > hs - 0.02:
                    x *= 0.96
                    y *= 0.96

                # Hero deep concrete spall on (+X, +Y) corner around Z in [0.76, 1.54]
                spalled = False
                d_c1 = math.hypot(x - hs, y - hs)
                dz1 = (z - 1.15) / 0.36
                if d_c1 < 0.165 and abs(dz1) < 1.0:
                    jag = 0.018 * smooth_noise_3d(x * 12.0, y * 12.0, z * 9.0, seed=901)
                    factor = (1.0 - d_c1 / 0.165) * (1.0 - dz1 * dz1)
                    if factor > 0.08:
                        spalled = True
                        pull = min(0.082, 0.095 * factor + abs(jag))
                        x -= pull * 0.72
                        y -= pull * 0.72

                # Secondary chipped corner on (-X, +Y) around Z in [2.16, 2.66]
                d_c2 = math.hypot(x + hs, y - hs)
                dz2 = (z - 2.41) / 0.24
                if d_c2 < 0.135 and abs(dz2) < 1.0:
                    jag = 0.015 * smooth_noise_3d(x * 14.0, y * 14.0, z * 11.0, seed=902)
                    factor = (1.0 - d_c2 / 0.135) * (1.0 - dz2 * dz2)
                    if factor > 0.10:
                        spalled = True
                        pull = min(0.064, 0.075 * factor + abs(jag))
                        x += pull * 0.72
                        y -= pull * 0.72

                # Subtle overall plaster/concrete undulation
                if not spalled:
                    u_n = smooth_noise_3d(x * 5.0, y * 5.0, z * 3.0, seed=903) * 0.0028
                    if rad > 1e-4:
                        x += (x / rad) * u_n
                        y += (y / rad) * u_n

                ring.append(bm.verts.new((x, y, z)))
                r_sp.append(spalled)
        rings.append(ring)
        ring_spalled.append(r_sp)

    n_ring = 4 * n_side
    new_faces = []
    for iz in range(nz):
        z_mid = BASEBOARD_H + (CORNICE_H - BASEBOARD_H) * ((iz + 0.5) / nz)
        base_mat = mat_dado if z_mid < DADO_H else mat_plaster
        for i in range(n_ring):
            inext = (i + 1) % n_ring
            f = bm.faces.new((rings[iz][i], rings[iz][inext], rings[iz + 1][inext], rings[iz + 1][i]))
            sp_cnt = (
                int(ring_spalled[iz][i]) + int(ring_spalled[iz][inext])
                + int(ring_spalled[iz + 1][inext]) + int(ring_spalled[iz + 1][i])
            )
            f.material_index = mat_conc if sp_cnt >= 2 else base_mat
            new_faces.append(f)
    bmesh.ops.recalc_face_normals(bm, faces=new_faces)

    # Dado trim collar (interrupted cleanly around spalled (+X,+Y) corner!)
    add_beveled_box(bm, (0.0, -hs - 0.008, 1.27), (0.43, 0.022, 0.052), mat_wood, 0.004, 1)
    add_beveled_box(bm, (-hs - 0.008, 0.0, 1.27), (0.022, 0.43, 0.052), mat_wood, 0.004, 1)
    add_beveled_box(bm, (-0.07, hs + 0.008, 1.27), (0.28, 0.022, 0.052), mat_wood, 0.004, 1)
    add_beveled_box(bm, (hs + 0.008, -0.07, 1.27), (0.022, 0.28, 0.052), mat_wood, 0.004, 1)

    # Top Concrete Capital / Cornice Collar (Z=2.94..3.10m)
    add_beveled_box(bm, (0.0, 0.0, 3.02), (0.46, 0.46, 0.16), mat_conc, bevel_width=0.010, segments=2)

    # ===== EXPOSED RUSTED STEEL REBARS (露筋) & HORIZONTAL STIRRUP TIES (箍筋) =====
    # Hero cavity (+X, +Y) at Z in [0.80, 1.50]
    add_cylinder_segment(bm, (0.155, 0.155, 0.78), (0.160, 0.158, 1.52), 0.0088, mat_iron, segments=10)
    add_cylinder_segment(bm, (0.118, 0.162, 0.84), (0.122, 0.164, 1.46), 0.0072, mat_iron, segments=8)
    for sz in (0.94, 1.15, 1.36):
        stirrup_pts = [
            (0.06, 0.168, sz),
            (0.164, 0.168, sz),
            (0.168, 0.164, sz),
            (0.168, 0.06, sz),
        ]
        add_tube_along_points(bm, stirrup_pts, 0.0045, mat_iron, segments=6)

    # Secondary upper cavity (-X, +Y) at Z in [2.18, 2.62]
    add_cylinder_segment(bm, (-0.158, 0.158, 2.16), (-0.156, 0.156, 2.64), 0.0082, mat_iron, segments=10)
    for sz in (2.30, 2.50):
        st2 = [(-0.07, 0.166, sz), (-0.166, 0.166, sz), (-0.166, 0.07, sz)]
        add_tube_along_points(bm, st2, 0.0042, mat_iron, segments=6)

    # Galvanized Steel Corner Bumper Angle-Iron Guard near base on (-X, +Y)
    add_beveled_box(bm, (-hs - 0.002, hs - 0.022, 0.62), (0.008, 0.056, 0.88), mat_iron, 0.002, 1)
    add_beveled_box(bm, (-hs + 0.022, hs + 0.002, 0.62), (0.056, 0.008, 0.88), mat_iron, 0.002, 1)

    # Small fallen spalled concrete rubble chunks scattered right below the broken rebar corner!
    rubble_specs = [
        ((0.26, 0.24, 0.014), (0.052, 0.038, 0.026), (0.2, -0.3, 0.5)),
        ((0.31, 0.18, 0.010), (0.036, 0.028, 0.018), (-0.4, 0.2, 1.1)),
        ((0.22, 0.30, 0.008), (0.028, 0.022, 0.014), (0.1, 0.4, 2.0)),
    ]
    for rc, rs, rrot in rubble_specs:
        add_beveled_box(bm, rc, rs, mat_conc, bevel_width=0.005, segments=1, rot_euler=rrot)

    return finalize_bmesh_to_object(bm, "SM_Corridor_Corner_Pillar", materials)


def build_sm_exterior_building_facade(materials):
    """
    10. SM_Exterior_Building_Facade.fbx (12.0m wide x 1.8m deep x 11.2m tall)
    Opposite 1999 Red-Brick State-Owned Residential Block (3 stories x 3 bays) seen across
    the rainy courtyard through the corridor end window:
      - Weathered red brick masonry walls + concrete floor-slab stringcourses
      - 9 Deep recessed concrete balconies (1.1m deep) with rusted iron vertical railings & laundry poles
      - Multi-pane residential windows (dark rainy reflections + 1 eerie dimly warm lit 2F window!)
      - Corrugated metal rain awnings (铁皮雨棚), cast-iron exterior rainwater downpipes, & 4 detailed 1990s AC outdoor units!
    """
    bm = bmesh.new()
    n_bays = 3
    bay_w = 3.80
    total_w = n_bays * bay_w    # 11.40m
    n_stories = 3
    story_h = 3.20
    z_base = -3.00              # Starts 1 story below 1F corridor view for grounding

    mat_brick   = MAT_IDX["MI_Exterior_Brick"]
    mat_conc    = MAT_IDX["MI_Concrete_Structural"]
    mat_iron    = MAT_IDX["MI_Metal_RustedIron"]
    mat_steel   = MAT_IDX["MI_Metal_GreenSteel"]
    mat_pipe    = MAT_IDX["MI_Metal_GalvanizedPipe"]
    mat_win_dk  = MAT_IDX["MI_Exterior_WindowDark"]
    mat_win_wm  = MAT_IDX["MI_Exterior_WindowWarm"]
    mat_cer     = MAT_IDX["MI_Ceramic_Porcelain"]

    # Main Rear Brick Building Mass (Y in [0.95, 1.85], solid behind recessed balconies)
    total_h = n_stories * story_h + 1.2
    add_beveled_box(bm, (0.0, 1.40, z_base + total_h * 0.5), (total_w + 0.6, 0.90, total_h), mat_brick, 0.015, 1)

    # Roof Parapet Cornice & Coping
    z_roof = z_base + n_stories * story_h
    add_beveled_box(bm, (0.0, 0.72, z_roof + 0.35), (total_w + 0.8, 1.65, 0.70), mat_brick, 0.012, 1)
    add_beveled_box(bm, (0.0, 0.68, z_roof + 0.76), (total_w + 0.95, 1.76, 0.14), mat_conc, 0.012, 2)

    # Vertical Brick Separating Piers between the 3 bays (Y in [0.0, 1.05])
    for pi in range(n_bays + 1):
        px = -total_w * 0.5 + pi * bay_w
        add_beveled_box(bm, (px, 0.50, z_base + total_h * 0.5), (0.48, 1.04, total_h), mat_brick, 0.012, 2)

    # Build Each Story x Bay: Balcony Slab, Parapet + Rusted Iron Railings, Windows, Awnings, AC Units!
    for si in range(n_stories):
        sz = z_base + si * story_h
        # Horizontal Concrete Floor Slab Stringcourse (protruding all across facade)
        add_beveled_box(bm, (0.0, 0.44, sz + 0.09), (total_w + 0.68, 1.18, 0.18), mat_conc, 0.010, 2)

        for bi in range(n_bays):
            bx = -total_w * 0.5 + (bi + 0.5) * bay_w
            inner_w = bay_w - 0.52

            # Balcony Front Low Concrete Curb + Rusted Iron Railing (Z = sz+0.18 .. sz+1.14)
            add_beveled_box(bm, (bx, 0.04, sz + 0.34), (inner_w, 0.14, 0.32), mat_conc, 0.008, 2)
            # Top & bottom horizontal iron handrails
            add_beveled_box(bm, (bx, 0.04, sz + 1.12), (inner_w, 0.048, 0.036), mat_iron, 0.004, 1)
            add_beveled_box(bm, (bx, 0.04, sz + 0.56), (inner_w, 0.026, 0.024), mat_iron, 0.003, 1)
            # 16 vertical iron railing pickets
            for rk in range(16):
                rx = (bx - inner_w * 0.48) + inner_w * 0.96 * (rk / 15.0)
                add_cylinder_segment(bm, (rx, 0.04, sz + 0.48), (rx, 0.04, sz + 1.11), 0.008, mat_iron, segments=6)

            # Deep Recessed Interior Balcony Wall Window + Balcony Door (at Y = 0.92m)
            # Lit eerie warm amber window at Center Bay on Story 1 (si==1, bi==1 -> right at eye level across the alley!)
            is_lit = (si == 1 and bi == 1)
            w_mat = mat_win_wm if is_lit else mat_win_dk

            # Recessed apartment window frame + panes
            wx_c = bx - 0.45
            wz_c = sz + 1.72
            add_beveled_box(bm, (wx_c, 0.90, wz_c), (1.46, 0.12, 1.38), mat_steel, 0.006, 1)
            add_beveled_box(bm, (wx_c, 0.93, wz_c), (1.32, 0.03, 1.24), w_mat, 0.0)
            # Window mullions (creates unmistakable silhouette against the warm lit window!)
            add_beveled_box(bm, (wx_c, 0.89, wz_c), (0.045, 0.06, 1.32), mat_steel, 0.003, 1)
            add_beveled_box(bm, (wx_c, 0.89, wz_c + 0.24), (1.38, 0.06, 0.042), mat_steel, 0.003, 1)
            # Concrete window sill
            add_beveled_box(bm, (wx_c, 0.84, wz_c - 0.72), (1.56, 0.18, 0.08), mat_conc, 0.006, 1)

            # Balcony entry glazed door (right half of balcony)
            dx_c = bx + 0.88
            add_beveled_box(bm, (dx_c, 0.91, sz + 1.22), (0.86, 0.10, 2.04), mat_steel, 0.005, 1)
            add_beveled_box(bm, (dx_c, 0.93, sz + 1.56), (0.72, 0.03, 1.12), mat_win_dk, 0.0)

            # Sloped Corrugated Metal Rain Awning (铁皮雨棚) on select bays
            if (si + bi) % 2 == 0:
                aw_z = sz + 2.86
                add_beveled_box(bm, (bx, -0.22, aw_z), (inner_w + 0.12, 0.78, 0.036), mat_pipe, 0.004, 1,
                                rot_euler=(math.radians(17.0), 0.0, 0.0))
                # Corrugated ribs across awning
                for cr in range(11):
                    cx_r = (bx - inner_w * 0.48) + inner_w * 0.96 * (cr / 10.0)
                    add_beveled_box(bm, (cx_r, -0.22, aw_z + 0.018), (0.022, 0.76, 0.022), mat_iron, 0.002, 1,
                                    rot_euler=(math.radians(17.0), 0.0, 0.0))

            # 1990s Outdoor AC Compressor Unit mounted on rusted L-brackets (4 units across facade)
            if (si, bi) in ((1, 0), (1, 2), (2, 1), (0, 1)):
                ac_x = bx + inner_w * 0.5 + 0.02
                ac_y = -0.24
                ac_z = sz + 0.82
                # Weathered cream/beige boxy outdoor compressor casing
                add_beveled_box(bm, (ac_x, ac_y, ac_z), (0.74, 0.30, 0.52), mat_cer, 0.010, 2)
                # Recessed circular dark fan cavity + protective wire grille
                add_cylinder_segment(bm, (ac_x - 0.12, ac_y - 0.145, ac_z), (ac_x - 0.12, ac_y - 0.158, ac_z), 0.185, mat_iron, segments=18)
                for gr in (0.06, 0.12, 0.175):
                    g_pts = [(ac_x - 0.12 + gr * math.cos(2 * math.pi * k / 16), ac_y - 0.162, ac_z + gr * math.sin(2 * math.pi * k / 16)) for k in range(17)]
                    add_tube_along_points(bm, g_pts, 0.0035, mat_pipe, segments=5, cap=False)
                # 2 Rusted Angle-Iron Mounting Brackets
                for bk_x in (ac_x - 0.24, ac_x + 0.24):
                    add_beveled_box(bm, (bk_x, ac_y + 0.06, ac_z - 0.28), (0.036, 0.42, 0.036), mat_iron, 0.003, 1)
                    add_beveled_box(bm, (bk_x, 0.02, ac_z - 0.44), (0.036, 0.036, 0.36), mat_iron, 0.003, 1)
                # Copper/insulated refrigerant pipe curving into brick pier
                add_tube_along_points(bm, [
                    (ac_x + 0.36, ac_y, ac_z - 0.10),
                    (ac_x + 0.44, ac_y + 0.10, ac_z - 0.18),
                    (ac_x + 0.34, 0.12, ac_z - 0.05),
                ], 0.016, mat_iron, segments=6)

    # Vertical Exterior Cast-Iron Rainwater Downpipes along Left & Right Facade Piers
    for px in (-total_w * 0.5 + 0.18, total_w * 0.5 - 0.18):
        add_cylinder_segment(bm, (px, -0.08, z_base), (px, -0.08, z_roof + 0.55), 0.052, mat_iron, segments=12)
        for sz in range(n_stories):
            add_pipe_clamp(bm, (px, -0.08, z_base + sz * story_h + 1.5), horizontal_x=False, pipe_r=0.052, mat_idx=mat_iron)

    return finalize_bmesh_to_object(bm, "SM_Exterior_Building_Facade", materials)


# ==============================================================================
# 3. PBR SHADER BUILDER (READS @ue5-pbr-scout's 2K/4K ASSET MANIFEST!)
# ==============================================================================

def load_asset_manifest():
    if os.path.isfile(ASSET_MANIFEST_PATH):
        with open(ASSET_MANIFEST_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    return None


def resolve_texture_path(rel_or_abs):
    if not rel_or_abs:
        return None
    if os.path.isabs(rel_or_abs) and os.path.isfile(rel_or_abs):
        return rel_or_abs
    for base in (RAW_ASSETS_DIR, DEMO_ROOT, os.path.join(RAW_ASSETS_DIR, "Textures")):
        cand = os.path.normpath(os.path.join(base, rel_or_abs))
        if os.path.isfile(cand):
            return cand
    return None


def discover_pbr_sets(manifest):
    """
    Map @ue5-pbr-scout's asset_manifest.json directly by exact PBR asset ID (all 12 PBR sets),
    plus primary 2K night sky HDRI and all 8 RGBA AmbientCG leaking decals (albedo + normal_dx + roughness).
    """
    sets = {}
    hdri_path = None
    decals = []

    if manifest:
        # 1. All 12 PBR Materials keyed directly by exact ID
        for mid, entry in (manifest.get("materials") or {}).items():
            if not isinstance(entry, dict):
                continue
            raw_maps = entry.get("maps") or {}
            maps = {}
            for mk, mv in raw_maps.items():
                p = resolve_texture_path(mv)
                if p:
                    maps[mk.lower()] = p
            nf = str(entry.get("normal_format", "directx")).lower()
            maps["normal_format"] = "directx" if ("dx" in nf or "directx" in nf) else "opengl"
            phys = entry.get("physical_size_m")
            if isinstance(phys, (int, float)) and phys > 0.05:
                maps["uv_tiling"] = round(1.0 / float(phys), 4)
            maps["normal_strength"] = float(entry.get("normal_strength", 1.0))
            maps["roughness_mult"] = float(entry.get("suggested_roughness_mult", 1.0))
            sets[mid] = maps

        # 2. Primary 2K Rainy Overcast Moonlit HDRI (prefer kloppenheim_07_puresky)
        hdris = manifest.get("hdris") or {}
        if isinstance(hdris, dict):
            for pref_key in ("kloppenheim_07_puresky", "dikhololo_night"):
                if pref_key in hdris:
                    hp = resolve_texture_path(hdris[pref_key].get("file"))
                    if hp:
                        hdri_path = hp
                        break
            if not hdri_path:
                for hv in hdris.values():
                    hp = resolve_texture_path(hv.get("file"))
                    if hp:
                        hdri_path = hp
                        break

        # 3. All 8 RGBA Leaking Decals with full maps + aspect ratio
        dec_dict = manifest.get("decals") or {}
        if isinstance(dec_dict, dict):
            for did, dentry in dec_dict.items():
                if not isinstance(dentry, dict):
                    continue
                dmaps = dentry.get("maps") or {}
                alb = resolve_texture_path(dmaps.get("albedo"))
                if not alb:
                    continue
                decals.append({
                    "id": did,
                    "kind": dentry.get("kind", "wet_drip"),
                    "aspect": float(dentry.get("aspect", 1.0)),
                    "normal_format": str(dentry.get("normal_format", "directx")).lower(),
                    "albedo": alb,
                    "normal": resolve_texture_path(dmaps.get("normal")),
                    "roughness": resolve_texture_path(dmaps.get("roughness")),
                })

    if not hdri_path:
        for pat in ("*.hdr", "*.exr"):
            hits = glob.glob(os.path.join(RAW_ASSETS_DIR, "HDRI", pat))
            if hits:
                hdri_path = hits[0]
                break

    return sets, hdri_path, decals


def load_image_cached(filepath, colorspace="sRGB"):
    if not filepath or not os.path.isfile(filepath):
        return None
    norm = os.path.abspath(filepath)
    for img in bpy.data.images:
        if os.path.abspath(bpy.path.abspath(img.filepath)) == norm:
            return img
    img = bpy.data.images.load(norm)
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    return img


def build_dx_corrected_normal_node(nt, tex_nor_node, normal_format, strength, x_off=0, y_off=-420):
    """Connect Normal texture to ShaderNodeNormalMap, flipping G channel (1-G) when DirectX."""
    nor_color_out = tex_nor_node.outputs["Color"]
    if "dx" in normal_format or "directx" in normal_format:
        sep_n = nt.nodes.new("ShaderNodeSeparateColor")
        sep_n.location = (x_off - 160, y_off)
        inv_g = nt.nodes.new("ShaderNodeMath")
        inv_g.operation = 'SUBTRACT'
        inv_g.inputs[0].default_value = 1.0
        inv_g.location = (x_off + 10, y_off)
        comb_n = nt.nodes.new("ShaderNodeCombineColor")
        comb_n.location = (x_off + 180, y_off)
        nt.links.new(tex_nor_node.outputs["Color"], sep_n.inputs["Color"])
        nt.links.new(sep_n.outputs["Red"], comb_n.inputs["Red"])
        nt.links.new(sep_n.outputs["Green"], inv_g.inputs[1])
        nt.links.new(inv_g.outputs["Value"], comb_n.inputs["Green"])
        nt.links.new(sep_n.outputs["Blue"], comb_n.inputs["Blue"])
        nor_color_out = comb_n.outputs["Color"]

    nor_map = nt.nodes.new("ShaderNodeNormalMap")
    nor_map.location = (x_off + 340, y_off)
    nor_map.inputs["Strength"].default_value = strength
    nt.links.new(nor_color_out, nor_map.inputs["Color"])
    return nor_map


def build_pbr_materials(pbr_sets):
    """
    Create all 22 semantic Cycles materials wired directly to @ue5-pbr-scout's 12 2K/4K PBR sets:
      - Automatic DirectX G-channel inversion (1-G) for Cycles OpenGL Normal compatibility
      - Real Metallic map support on metal_rusted_iron
      - Architectural glass Light-Path shadow bypass so exterior moonlight & ceiling bulbs shine through cleanly
      - World-space wet-puddle roughness & clearcoat on 4K Terrazzo floor + damp oil-paint sheen on 4K green wainscot
    """
    materials = []
    for (slot_name, pbr_id, base_tint, tint_fac, base_rough, base_metal, default_tile) in MATERIAL_SLOTS:
        mat = bpy.data.materials.new(name=slot_name)
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()

        out = nt.nodes.new("ShaderNodeOutputMaterial")
        out.location = (960, 0)
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.location = (520, 0)

        # --- SPECIAL CASE 1: DIRTY ARCHITECTURAL GLASS (Shadow-Ray Transparent for Crisp Moonlight & Bulbs!) ---
        if slot_name == "MI_Glass_Dirty":
            bsdf.inputs["Base Color"].default_value = (0.72, 0.78, 0.75, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.14
            bsdf.inputs["IOR"].default_value = 1.48
            bsdf.inputs["Transmission Weight"].default_value = 0.92
            bsdf.inputs["Alpha"].default_value = 0.32

            tc = nt.nodes.new("ShaderNodeTexCoord")
            noise = nt.nodes.new("ShaderNodeTexNoise")
            noise.inputs["Scale"].default_value = 26.0
            noise.inputs["Detail"].default_value = 9.0
            noise.inputs["Roughness"].default_value = 0.58
            ramp = nt.nodes.new("ShaderNodeValToRGB")
            ramp.color_ramp.elements[0].position = 0.36
            ramp.color_ramp.elements[0].color = (0.06, 0.06, 0.06, 1.0)
            ramp.color_ramp.elements[1].position = 0.80
            ramp.color_ramp.elements[1].color = (0.34, 0.34, 0.34, 1.0)
            nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])
            nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
            nt.links.new(ramp.outputs["Color"], bsdf.inputs["Roughness"])

            # Let shadow rays pass through glass cleanly so moonlight & porch light cast crisp iron bar shadows!
            lp = nt.nodes.new("ShaderNodeLightPath")
            transp = nt.nodes.new("ShaderNodeBsdfTransparent")
            transp.inputs["Color"].default_value = (0.90, 0.93, 0.92, 1.0)
            mix_sh = nt.nodes.new("ShaderNodeMixShader")
            mix_sh.location = (760, 0)
            nt.links.new(lp.outputs["Is Shadow Ray"], mix_sh.inputs["Fac"])
            nt.links.new(bsdf.outputs["BSDF"], mix_sh.inputs[1])
            nt.links.new(transp.outputs["BSDF"], mix_sh.inputs[2])
            nt.links.new(mix_sh.outputs["Shader"], out.inputs["Surface"])
            materials.append(mat)
            continue

        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        if slot_name == "MI_Exterior_WindowDark":
            bsdf.inputs["Base Color"].default_value = (0.014, 0.020, 0.030, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.08
            bsdf.inputs["Metallic"].default_value = 0.12
            bsdf.inputs["Coat Weight"].default_value = 0.90
            bsdf.inputs["Coat Roughness"].default_value = 0.04
            materials.append(mat)
            continue

        if slot_name == "MI_Emissive_Bulb":
            bsdf.inputs["Base Color"].default_value = (1.0, 0.80, 0.48, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.14
            bsdf.inputs["Emission Color"].default_value = (1.0, 0.68, 0.30, 1.0)
            bsdf.inputs["Emission Strength"].default_value = 22.0
            materials.append(mat)
            continue

        if slot_name == "MI_Exterior_WindowWarm":
            bsdf.inputs["Base Color"].default_value = (0.88, 0.56, 0.24, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.30
            bsdf.inputs["Emission Color"].default_value = (1.00, 0.58, 0.20, 1.0)
            bsdf.inputs["Emission Strength"].default_value = 4.5
            materials.append(mat)
            continue

        if slot_name == "MI_Paper_Seal":
            # Crisp weathered aged cream-yellow official seal paper (cleanly readable without muddy dark plaster blotches!)
            bsdf.inputs["Base Color"].default_value = (0.76, 0.68, 0.50, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.84
            tc = nt.nodes.new("ShaderNodeTexCoord")
            pn = nt.nodes.new("ShaderNodeTexNoise")
            pn.inputs["Scale"].default_value = 18.0
            pn.inputs["Detail"].default_value = 6.0
            pr = nt.nodes.new("ShaderNodeValToRGB")
            pr.color_ramp.elements[0].position = 0.25
            pr.color_ramp.elements[0].color = (0.58, 0.50, 0.36, 1.0)
            pr.color_ramp.elements[1].position = 0.75
            pr.color_ramp.elements[1].color = (0.82, 0.75, 0.58, 1.0)
            nt.links.new(tc.outputs["Object"], pn.inputs["Vector"])
            nt.links.new(pn.outputs["Fac"], pr.inputs["Fac"])
            nt.links.new(pr.outputs["Color"], bsdf.inputs["Base Color"])
            materials.append(mat)
            continue

        # --- STANDARD 2K/4K PHOTOSCAN PBR MATERIAL ---
        tex_set = pbr_sets.get(pbr_id, {})
        tile = default_tile if slot_name in (
            "MI_Metal_GreenPaintedRust", "MI_Metal_RustedIron", "MI_Metal_GalvanizedPipe",
            "MI_Brass_Hardware", "MI_Terrazzo_BrassStrip", "MI_Brick_WeatheredRed", "MI_Exterior_Brick"
        ) else tex_set.get("uv_tiling", default_tile)

        tc = nt.nodes.new("ShaderNodeTexCoord")
        tc.location = (-950, 0)
        mapping = nt.nodes.new("ShaderNodeMapping")
        mapping.location = (-740, 0)
        mapping.inputs["Scale"].default_value = (tile, tile, tile)
        nt.links.new(tc.outputs["UV"], mapping.inputs["Vector"])

        bsdf.inputs["Metallic"].default_value = base_metal
        bsdf.inputs["Roughness"].default_value = base_rough

        # 1. ALBEDO + TINT + TEXTURE AO + GEOMETRY CREVICE AO
        albedo_img = load_image_cached(tex_set.get("albedo"), "sRGB")
        ao_img = load_image_cached(tex_set.get("ao"), "Non-Color")

        color_src_socket = None
        if albedo_img:
            tex_alb = nt.nodes.new("ShaderNodeTexImage")
            tex_alb.location = (-440, 320)
            tex_alb.image = albedo_img
            nt.links.new(mapping.outputs["Vector"], tex_alb.inputs["Vector"])

            mix_tint = nt.nodes.new("ShaderNodeMix")
            mix_tint.data_type = 'RGBA'
            mix_tint.blend_type = 'MULTIPLY'
            mix_tint.location = (-120, 320)
            mix_tint.inputs[0].default_value = tint_fac
            mix_tint.inputs[7].default_value = (base_tint[0], base_tint[1], base_tint[2], 1.0)
            nt.links.new(tex_alb.outputs["Color"], mix_tint.inputs[6])
            color_src_socket = mix_tint.outputs[2]
        else:
            bsdf.inputs["Base Color"].default_value = (base_tint[0], base_tint[1], base_tint[2], 1.0)

        if color_src_socket is not None:
            if ao_img:
                tex_ao = nt.nodes.new("ShaderNodeTexImage")
                tex_ao.location = (-440, 60)
                tex_ao.image = ao_img
                nt.links.new(mapping.outputs["Vector"], tex_ao.inputs["Vector"])
                mix_ao = nt.nodes.new("ShaderNodeMix")
                mix_ao.data_type = 'RGBA'
                mix_ao.blend_type = 'MULTIPLY'
                mix_ao.location = (90, 260)
                mix_ao.inputs[0].default_value = 0.65
                nt.links.new(color_src_socket, mix_ao.inputs[6])
                nt.links.new(tex_ao.outputs["Color"], mix_ao.inputs[7])
                color_src_socket = mix_ao.outputs[2]

            # Cycles Geometry Ambient Occlusion crevice grime
            geom_ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
            geom_ao.samples = 8
            geom_ao.inputs["Distance"].default_value = 0.26
            geom_ao.location = (90, 480)
            ao_ramp = nt.nodes.new("ShaderNodeValToRGB")
            ao_ramp.location = (270, 480)
            ao_ramp.color_ramp.elements[0].position = 0.16
            ao_ramp.color_ramp.elements[0].color = (0.30, 0.28, 0.25, 1.0)
            ao_ramp.color_ramp.elements[1].position = 0.84
            ao_ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
            nt.links.new(geom_ao.outputs["AO"], ao_ramp.inputs["Fac"])

            mix_dirt = nt.nodes.new("ShaderNodeMix")
            mix_dirt.data_type = 'RGBA'
            mix_dirt.blend_type = 'MULTIPLY'
            mix_dirt.location = (360, 280)
            mix_dirt.inputs[0].default_value = 0.70
            nt.links.new(color_src_socket, mix_dirt.inputs[6])
            nt.links.new(ao_ramp.outputs["Color"], mix_dirt.inputs[7])
            nt.links.new(mix_dirt.outputs[2], bsdf.inputs["Base Color"])

        # 2. METALLIC MAP (wired directly for metal_rusted_iron!)
        metal_img = load_image_cached(tex_set.get("metallic"), "Non-Color")
        if metal_img and slot_name == "MI_Metal_RustedIron":
            tex_met = nt.nodes.new("ShaderNodeTexImage")
            tex_met.location = (-440, -60)
            tex_met.image = metal_img
            nt.links.new(mapping.outputs["Vector"], tex_met.inputs["Vector"])
            nt.links.new(tex_met.outputs["Color"], bsdf.inputs["Metallic"])

        # 3. ROUGHNESS + WET PUDDLES ON 4K TERRAZZO + DAMP SHEEN ON 4K GREEN WAINSCOT
        rough_img = load_image_cached(tex_set.get("roughness"), "Non-Color")
        if rough_img:
            tex_rgh = nt.nodes.new("ShaderNodeTexImage")
            tex_rgh.location = (-440, -220)
            tex_rgh.image = rough_img
            nt.links.new(mapping.outputs["Vector"], tex_rgh.inputs["Vector"])

            mr = nt.nodes.new("ShaderNodeMapRange")
            mr.location = (120, -180)
            if slot_name == "MI_Floor_TerrazzoWorn":
                # Damp worn 4K terrazzo + mirror-wet puddle basins catching window & warm ceiling reflections!
                mr.inputs["To Min"].default_value = 0.20
                mr.inputs["To Max"].default_value = 0.54
                nt.links.new(tex_rgh.outputs["Color"], mr.inputs["Value"])

                p_noise = nt.nodes.new("ShaderNodeTexNoise")
                p_noise.location = (-320, -520)
                p_noise.inputs["Scale"].default_value = 0.38
                p_noise.inputs["Detail"].default_value = 5.0
                p_noise.inputs["Roughness"].default_value = 0.56
                nt.links.new(tc.outputs["Object"], p_noise.inputs["Vector"])

                p_ramp = nt.nodes.new("ShaderNodeValToRGB")
                p_ramp.location = (-80, -520)
                p_ramp.color_ramp.elements[0].position = 0.44
                p_ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
                p_ramp.color_ramp.elements[1].position = 0.60
                p_ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
                nt.links.new(p_noise.outputs["Fac"], p_ramp.inputs["Fac"])

                mix_wet_r = nt.nodes.new("ShaderNodeMix")
                mix_wet_r.data_type = 'FLOAT'
                mix_wet_r.location = (340, -180)
                mix_wet_r.inputs[3].default_value = 0.028  # Mirror-wet water puddles!
                nt.links.new(p_ramp.outputs["Color"], mix_wet_r.inputs[0])
                nt.links.new(mr.outputs["Result"], mix_wet_r.inputs[2])
                nt.links.new(mix_wet_r.outputs[0], bsdf.inputs["Roughness"])
                nt.links.new(p_ramp.outputs["Color"], bsdf.inputs["Coat Weight"])
                bsdf.inputs["Coat Roughness"].default_value = 0.025
            elif slot_name == "MI_Wall_WainscotDamp":
                # 1999 glossy/damp mossy-green oil-paint dado catching dramatic grazing flashlight sheen!
                mr.inputs["To Min"].default_value = 0.22
                mr.inputs["To Max"].default_value = 0.58
                nt.links.new(tex_rgh.outputs["Color"], mr.inputs["Value"])
                nt.links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])
                bsdf.inputs["Coat Weight"].default_value = 0.32
                bsdf.inputs["Coat Roughness"].default_value = 0.30
            else:
                r_lo = max(0.12, base_rough - 0.24)
                r_hi = min(0.96, base_rough + 0.16)
                mr.inputs["To Min"].default_value = r_lo
                mr.inputs["To Max"].default_value = r_hi
                nt.links.new(tex_rgh.outputs["Color"], mr.inputs["Value"])
                nt.links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])

        # 4. NORMAL MAP (AUTO DIRECTX GREEN-CHANNEL INVERSION!) + MICRO-BUMP
        normal_img = load_image_cached(tex_set.get("normal"), "Non-Color")
        disp_img = load_image_cached(tex_set.get("displacement"), "Non-Color")
        if normal_img:
            tex_nor = nt.nodes.new("ShaderNodeTexImage")
            tex_nor.location = (-440, -420)
            tex_nor.image = normal_img
            nt.links.new(mapping.outputs["Vector"], tex_nor.inputs["Vector"])

            n_str = (
                1.30 if slot_name in ("MI_Wall_PlasterUpper", "MI_Wall_PlasterDamaged", "MI_Brick_WeatheredRed", "MI_Exterior_Brick")
                else 0.65 if slot_name == "MI_Floor_TerrazzoWorn"
                else 1.05
            )
            nor_map = build_dx_corrected_normal_node(
                nt, tex_nor, tex_set.get("normal_format", "directx"), n_str, x_off=0, y_off=-420
            )
            nt.links.new(nor_map.outputs["Normal"], bsdf.inputs["Normal"])

            if disp_img and slot_name in (
                "MI_Wall_PlasterUpper", "MI_Wall_PlasterDamaged", "MI_Brick_WeatheredRed",
                "MI_Ceiling_ConcreteMold", "MI_Wood_PeelingPaint"
            ):
                tex_dsp = nt.nodes.new("ShaderNodeTexImage")
                tex_dsp.location = (-440, -680)
                tex_dsp.image = disp_img
                nt.links.new(mapping.outputs["Vector"], tex_dsp.inputs["Vector"])
                bump = nt.nodes.new("ShaderNodeBump")
                bump.location = (410, -560)
                bump.inputs["Strength"].default_value = 0.24
                bump.inputs["Distance"].default_value = 0.008
                nt.links.new(tex_dsp.outputs["Color"], bump.inputs["Height"])
                nt.links.new(nor_map.outputs["Normal"], bump.inputs["Normal"])
                nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

        materials.append(mat)
    return materials


# ==============================================================================
# 4. FBX EXPORTER & MESH MANIFEST GENERATOR (UE5 NANITE-READY)
# ==============================================================================

def export_ue5_fbx_and_manifest(module_objs, pbr_sets):
    os.makedirs(MESH_OUT_DIR, exist_ok=True)
    manifest_meshes = {}

    for name, obj in module_objs.items():
        # Ensure clean transform at origin for modular FBX export
        obj.location = (0.0, 0.0, 0.0)
        obj.rotation_euler = (0.0, 0.0, 0.0)
        obj.scale = (1.0, 1.0, 1.0)

        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj

        fbx_filename = f"{name}.fbx"
        fbx_path = os.path.join(MESH_OUT_DIR, fbx_filename)
        bpy.ops.export_scene.fbx(
            filepath=fbx_path,
            use_selection=True,
            global_scale=1.0,
            apply_unit_scale=True,
            apply_scale_options='FBX_SCALE_ALL',
            axis_forward='-Y',
            axis_up='Z',
            object_types={'MESH'},
            use_mesh_modifiers=True,
            mesh_smooth_type='FACE',
            use_tspace=True,
            bake_space_transform=False,
            path_mode='AUTO',
            embed_textures=False,
        )

        # Compute exact metrics (tri count, vertex count, UE5 cm bounds, material slot mapping)
        mesh = obj.data
        mesh.calc_loop_triangles()
        tris = len(mesh.loop_triangles)
        verts = len(mesh.vertices)

        xs = [v.co.x for v in mesh.vertices]
        ys = [v.co.y for v in mesh.vertices]
        zs = [v.co.z for v in mesh.vertices]
        size_cm = [
            round((max(xs) - min(xs)) * 100.0, 2),
            round((max(ys) - min(ys)) * 100.0, 2),
            round((max(zs) - min(zs)) * 100.0, 2),
        ]
        bounds_min_cm = [round(min(xs) * 100.0, 2), round(min(ys) * 100.0, 2), round(min(zs) * 100.0, 2)]
        bounds_max_cm = [round(max(xs) * 100.0, 2), round(max(ys) * 100.0, 2), round(max(zs) * 100.0, 2)]

        slot_names = [m.name for m in mesh.materials]
        slot_map = {}
        for sname in slot_names:
            meta = next((item for item in MATERIAL_SLOTS if item[0] == sname), None)
            if meta:
                slot_map[sname] = {
                    "pbr_asset_id": meta[1],
                    "tint_rgb": list(meta[2]),
                    "tint_strength": meta[3],
                    "roughness": meta[4],
                    "metallic": meta[5],
                    "uv_tiling": meta[6],
                }

        file_bytes = os.path.getsize(fbx_path) if os.path.isfile(fbx_path) else 0
        manifest_meshes[name] = {
            "fbx_file": f"RawAssets/Meshes/{fbx_filename}",
            "file_size_bytes": file_bytes,
            "triangles": tris,
            "vertices": verts,
            "dimensions_cm": {"x": size_cm[0], "y": size_cm[1], "z": size_cm[2]},
            "bounds_min_cm": bounds_min_cm,
            "bounds_max_cm": bounds_max_cm,
            "nanite_recommended": True,
            "material_slots": slot_names,
            "material_slot_hints": slot_map,
        }
        print(f"[EXPORT] {fbx_filename}: {tris:,} tris, {verts:,} verts, {size_cm} cm, {file_bytes/1024:.1f} KB, slots={len(slot_names)}")

    # Include exact L-corridor layout recipe (in meters AND UE5 centimeters!)
    layout_spec = get_corridor_layout_spec()
    manifest = {
        "schema_version": "1.0",
        "project": "Xingfuli 404 (1999) — UE5 P.T. Modular Corridor Kit",
        "coordinate_convention": {
            "blender_export": "Z-up, axis_forward=-Y, global_scale=1.0, apply_unit_scale=True, FBX_SCALE_ALL (meters -> UE5 cm)",
            "wall_bay_origin": "Centered X in [-160,+160] cm, interior front face at Y=0 facing -Y (Blender) / +Y (UE5), Z in [0, 310] cm",
            "door_pivot": "Bottom-left hinge at (0,0,0), extends +X 87.6 cm, +Z 204.2 cm; drops into SM_Wall_Bay_Doorway at local (-44.0, +4.0, +3.4) cm",
            "bay_length_cm": 320.0,
            "corridor_clear_width_cm": 240.0,
            "corridor_clear_height_cm": 310.0,
            "wall_thickness_cm": 24.0,
        },
        "total_meshes": len(manifest_meshes),
        "total_triangles": sum(m["triangles"] for m in manifest_meshes.values()),
        "meshes": manifest_meshes,
        "material_catalog": {
            item[0]: {
                "pbr_asset_id": item[1],
                "tint_rgb": list(item[2]),
                "tint_strength": item[3],
                "roughness": item[4],
                "metallic": item[5],
                "uv_tiling": item[6],
            }
            for item in MATERIAL_SLOTS
        },
        "corridor_layout_blender_m": layout_spec,
        "corridor_layout_ue5_cm": [
            {
                "id": inst["id"],
                "mesh": inst["mesh"],
                # Blender (X, Y, Z) -> UE5 FBX-imported (X*100, -Y*100, Z*100), rotZ negated
                "location_cm": [
                    round(inst["location_m"][0] * 100.0, 2),
                    round(-inst["location_m"][1] * 100.0, 2),
                    round(inst["location_m"][2] * 100.0, 2),
                ],
                "rotation_deg": [0.0, 0.0, round(-inst["rot_z_deg"], 2)],
            }
            for inst in layout_spec
        ],
    }

    with open(MESH_MANIFEST_PATH, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print(f"[MANIFEST] Wrote {MESH_MANIFEST_PATH} ({manifest['total_meshes']} meshes, {manifest['total_triangles']:,} total tris)")
    return manifest


# ==============================================================================
# 5. L-SHAPED 1999 P.T. CORRIDOR ASSEMBLY & LOOK-DEV SCENE
# ==============================================================================

def get_corridor_layout_spec():
    """
    Exact mathematically watertight L-shaped 1999 corridor layout (Blender metric coords):
      - Main Corridor: 5 x 3.20m bays = 16.00m along +X (X in [0.0, 16.0], Y in [-1.20, +1.20])
      - Corridor Start (X=0.0): SM_Door_UnitGate_Sealed facing +X
      - Corridor Far End (X=16.0): SM_Wall_Bay_Window facing -X (overlooking rainy courtyard & opposite red-brick building!)
      - L-Turn Corner Pillars at (13.00, -1.24), (15.80, -1.24), (15.80, +1.24)
      - Right-Turn Dark Wing: 2 x 3.20m bays = 6.40m along -Y (Y in [-1.44, -7.84], X in [13.20, 15.60])
      - Opposite 1999 Red-Brick Building Facade at X=25.2m facing -X toward the corridor end window!
    """
    layout = []

    def add_inst(inst_id, mesh_name, loc, rot_z_deg=0.0):
        layout.append({"id": inst_id, "mesh": mesh_name, "location_m": list(loc), "rot_z_deg": rot_z_deg})

    # 1. Main Corridor Floors & Ceilings (5 bays, X = 1.6..14.4)
    for i in range(5):
        cx = 1.60 + i * BAY_W
        add_inst(f"Floor_Main_{i+1}", "SM_Floor_Bay_Terrazzo", (cx, 0.0, 0.0), 0.0)
        add_inst(f"Ceil_Main_{i+1}", "SM_Ceiling_Bay_Beam", (cx, 0.0, 0.0), 0.0)

    # 2. Main North Wall (Y = +1.20, facing -Y, rotZ = 0 deg)
    north_bays = [
        ("Wall_N_1_Meter",  "SM_Wall_Bay_Alcove_Meter"),
        ("Wall_N_2_Door101","SM_Wall_Bay_Doorway"),
        ("Wall_N_3_Main",   "SM_Wall_Bay_Main"),
        ("Wall_N_4_Door103","SM_Wall_Bay_Doorway"),
        ("Wall_N_5_Main",   "SM_Wall_Bay_Main"),
    ]
    for i, (wid, mname) in enumerate(north_bays):
        cx = 1.60 + i * BAY_W
        add_inst(wid, mname, (cx, 1.20, 0.0), 0.0)
    # Doors fitted precisely inside North doorways (local hinge at (-0.438, +0.036, +0.034))
    add_inst("Door_101", "SM_Door_1999_Security", (4.80 - 0.438, 1.20 + 0.036, 0.034), 0.0)
    # Room 103 door ominously cracked ajar 10 degrees inward into dark room!
    add_inst("Door_103_Ajar", "SM_Door_1999_Security", (11.20 - 0.438, 1.20 + 0.036, 0.034), 10.0)

    # 3. Main South Wall (4 bays, X = 1.6..11.2, Y = -1.20, facing +Y, rotZ = 180 deg)
    south_bays = [
        ("Wall_S_1_Main",   "SM_Wall_Bay_Main"),
        ("Wall_S_2_Main",   "SM_Wall_Bay_Main"),
        ("Wall_S_3_Door102","SM_Wall_Bay_Doorway"),
        ("Wall_S_4_Main",   "SM_Wall_Bay_Main"),
    ]
    for i, (wid, mname) in enumerate(south_bays):
        cx = 1.60 + i * BAY_W
        add_inst(wid, mname, (cx, -1.20, 0.0), 180.0)
    # Door 102 fitted precisely inside South doorway (rotZ = 180 -> hinge offset (+0.438, -0.036, +0.034))
    add_inst("Door_102", "SM_Door_1999_Security", (8.00 + 0.438, -1.20 - 0.036, 0.034), 180.0)

    # 4. Corridor Start: Sealed South Unit Gate (X = 0.0, facing +X -> rotZ = +90 deg)
    # Wait: Wall front faces -Y. Rotating +90 deg around Z sends (0, -1) -> (+1, 0) = +X!
    add_inst("UnitGate_South_Sealed", "SM_Door_UnitGate_Sealed", (0.0, 0.0, 0.0), 90.0)

    # 5. Corridor Far End: Hero 1999 Steel Casement Window (X = 16.0, facing -X -> rotZ = -90 deg)
    # Rotating -90 deg around Z sends (0, -1) -> (-1, 0) = -X!
    add_inst("Window_East_End", "SM_Wall_Bay_Window", (16.00, 0.0, 0.0), -90.0)

    # 6. Structural Reinforced Concrete Corner Pillars (400x400mm with exposed rebar!)
    add_inst("Pillar_Turn_Inner",      "SM_Corridor_Corner_Pillar", (13.00, -1.24, 0.0), 0.0)
    add_inst("Pillar_Turn_OuterSouth", "SM_Corridor_Corner_Pillar", (15.80, -1.24, 0.0), 90.0)
    add_inst("Pillar_Turn_OuterNorth", "SM_Corridor_Corner_Pillar", (15.80,  1.24, 0.0), 180.0)

    # 7. Right-Turn Dark L-Wing (2 bays along -Y: Y in [-1.44, -7.84], X in [13.20, 15.60], center X = 14.40)
    for j in range(2):
        cy = -3.04 - j * BAY_W
        add_inst(f"Floor_Wing_{j+1}", "SM_Floor_Bay_Terrazzo", (14.40, cy, 0.0), -90.0)
        add_inst(f"Ceil_Wing_{j+1}",  "SM_Ceiling_Bay_Beam",   (14.40, cy, 0.0), -90.0)
    # Wing West Wall (X = 13.20, facing +X -> rotZ = +90 deg)
    add_inst("Wall_Wing_W1_Door104", "SM_Wall_Bay_Doorway", (13.20, -3.04, 0.0), 90.0)
    add_inst("Wall_Wing_W2_Main",    "SM_Wall_Bay_Main",    (13.20, -6.24, 0.0), 90.0)
    # Door 104 (rotZ = +90 -> local (-0.438, +0.036) rotates to (-0.036, -0.438))
    add_inst("Door_104_Ajar", "SM_Door_1999_Security", (13.20 - 0.036, -3.04 - 0.438, 0.034), 98.0)

    # Wing East Wall (X = 15.60, facing -X -> rotZ = -90 deg)
    add_inst("Wall_Wing_E1_Main",    "SM_Wall_Bay_Main",    (15.60, -3.04, 0.0), -90.0)
    add_inst("Wall_Wing_E2_Door105", "SM_Wall_Bay_Doorway", (15.60, -6.24, 0.0), -90.0)
    add_inst("Door_105", "SM_Door_1999_Security", (15.60 + 0.036, -6.24 + 0.438, 0.034), -90.0)

    # Wing Far South Dead-End Doorway (Y = -7.84, facing +Y -> rotZ = 180 deg)
    add_inst("Wall_Wing_SouthEnd_Door", "SM_Wall_Bay_Doorway", (14.40, -7.84, 0.0), 180.0)
    add_inst("Door_Wing_End", "SM_Door_1999_Security", (14.40 + 0.438, -7.84 - 0.036, 0.034), 180.0)

    # 8. Opposite 1999 Red-Brick Residential Facade across Rainy Alley (X = 25.0, facing -X -> rotZ = -90 deg)
    add_inst("Exterior_Opposite_Block", "SM_Exterior_Building_Facade", (25.0, 0.4, 0.0), -90.0)

    return layout


def add_dark_room_backing_boxes(layout_spec):
    """Add pitch-black opaque backing boxes behind every doorway so looking through ajar doors/transoms
    shows authentic pitch-black apartment interiors and ZERO sky light leaks."""
    mat_dark = bpy.data.materials.new("Mat_PitchBlackRoomInterior")
    mat_dark.use_nodes = True
    bsdf = mat_dark.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.012, 0.012, 0.011, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.95

    for inst in layout_spec:
        if inst["mesh"] != "SM_Wall_Bay_Doorway":
            continue
        loc = Vector(inst["location_m"])
        rz = math.radians(inst["rot_z_deg"])
        # Behind wall is local +Y (from Y=+0.24 to Y=+1.60)
        rot_m = Matrix.Rotation(rz, 4, 'Z')
        center_world = loc + rot_m @ Vector((0.0, 0.92, 1.45))

        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((1.8, 1.35, 2.9, 1.0)))
        # Flip normals inward so interior walls block outside sky light AND catch subtle bounce!
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
        mesh = bpy.data.meshes.new(inst["id"] + "_RoomBack")
        bm.to_mesh(mesh)
        bm.free()
        mesh.materials.append(mat_dark)
        obj = bpy.data.objects.new(inst["id"] + "_RoomBack", mesh)
        obj.location = center_world
        obj.rotation_euler = (0.0, 0.0, rz)
        bpy.context.scene.collection.objects.link(obj)


def add_wall_leak_decals(decal_entries):
    """Place aspect-accurate RGBA AmbientCG water-leak & mold decals (with DX-flipped Normal + Roughness!)
    onto corridor walls, window reveals, & ceiling coves, with shadow casting disabled to prevent quad artifacts."""
    if not decal_entries:
        return
    by_id = {d["id"]: d for d in decal_entries if isinstance(d, dict) and d.get("id")}

    # Curated placements matching each decal's real aspect ratio & architectural motivation!
    placements = [
        ("Leaking019A", (3.15,  1.188, 2.24), (math.radians(90), 0, 0),            (1.35, 1.35), 0.72),
        ("Leaking016A", (7.10,  1.188, 2.18), (math.radians(90), 0, 0),            (1.45, 1.45), 0.78),
        ("Leaking018A", (13.70, 1.188, 2.22), (math.radians(90), 0, 0),            (1.40, 1.40), 0.75),
        ("Leaking009",  (8.00,  1.188, 2.84), (math.radians(90), 0, 0),            (2.80, 0.70), 0.65),
        ("Leaking006",  (2.75,  1.188, 1.85), (math.radians(90), 0, 0),            (0.42, 1.55), 0.68),
        ("Leaking012A", (5.85, -1.188, 2.16), (math.radians(90), 0, math.pi),      (1.35, 1.35), 0.74),
        ("Leaking003",  (10.50,-1.188, 2.10), (math.radians(90), 0, math.pi),      (1.80, 0.90), 0.70),
        ("Leaking001",  (14.30,-1.188, 0.62), (math.radians(90), 0, math.pi),      (1.40, 0.70), 0.68),
        ("Leaking018A", (15.98, 0.85,  2.26), (math.radians(90), 0, math.radians(-90)), (0.95, 0.95), 0.76),
        ("Leaking012A", (15.98,-0.80,  0.65), (math.radians(90), 0, math.radians(-90)), (0.90, 0.90), 0.78),
    ]

    for idx, (did, loc, rot, sz, opacity) in enumerate(placements):
        d = by_id.get(did) or decal_entries[idx % len(decal_entries)]
        img = load_image_cached(d.get("albedo"), "sRGB")
        if not img:
            continue
        mat = bpy.data.materials.new(f"Mat_LeakDecal_{idx}_{did}")
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        bsdf.inputs["Roughness"].default_value = 0.28
        bsdf.inputs["Coat Weight"].default_value = 0.22
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

        alpha_mul = nt.nodes.new("ShaderNodeMath")
        alpha_mul.operation = 'MULTIPLY'
        alpha_mul.inputs[1].default_value = opacity
        nt.links.new(tex.outputs["Alpha"], alpha_mul.inputs[0])
        nt.links.new(alpha_mul.outputs["Value"], bsdf.inputs["Alpha"])

        rgh_img = load_image_cached(d.get("roughness"), "Non-Color")
        if rgh_img:
            t_r = nt.nodes.new("ShaderNodeTexImage")
            t_r.image = rgh_img
            nt.links.new(t_r.outputs["Color"], bsdf.inputs["Roughness"])

        nor_img = load_image_cached(d.get("normal"), "Non-Color")
        if nor_img:
            t_n = nt.nodes.new("ShaderNodeTexImage")
            t_n.image = nor_img
            nmap = build_dx_corrected_normal_node(nt, t_n, d.get("normal_format", "directx"), 0.85, x_off=0, y_off=-320)
            nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        bm = bmesh.new()
        w, h = sz[0] * 0.5, sz[1] * 0.5
        v0 = bm.verts.new((-w, -h, 0.0))
        v1 = bm.verts.new(( w, -h, 0.0))
        v2 = bm.verts.new(( w,  h, 0.0))
        v3 = bm.verts.new((-w,  h, 0.0))
        f = bm.faces.new((v0, v1, v2, v3))
        uv_l = bm.loops.layers.uv.new("UVMap")
        for loop, uv in zip(f.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
            loop[uv_l].uv = uv
        mesh = bpy.data.meshes.new(f"LeakDecal_{idx}")
        bm.to_mesh(mesh)
        bm.free()
        mesh.materials.append(mat)
        obj = bpy.data.objects.new(f"LeakDecal_{idx}", mesh)
        obj.location = loc
        obj.rotation_euler = rot
        obj.visible_shadow = False  # Never cast phantom plane shadows onto underlying walls!
        bpy.context.scene.collection.objects.link(obj)


def add_exterior_atmosphere_props(materials):
    """Add rain-wet courtyard ground slab + eerie bare winter tree silhouette outside end window
    and exterior porch floor behind South Unit Gate."""
    mat_conc = materials[MAT_IDX["MI_Concrete_Structural"]]
    mat_wood = materials[MAT_IDX["MI_Wood_AgedDoor"]]

    # Wet courtyard asphalt/concrete plane outside east window (X=16..34) and south gate porch (X=-12..0)
    for name, cx, cy, sx, sy, cz in [
        ("Courtyard_WetGround", 21.5, 0.0, 14.0, 22.0, -0.40),
        ("UnitGate_ExteriorPorch", -3.0, 0.0, 6.5, 8.0, -0.06),
    ]:
        bm = bmesh.new()
        add_beveled_box(bm, (0.0, 0.0, 0.0), (sx, sy, 0.12), 0, 0.0)
        apply_metric_box_uv(bm, 0.5)
        mesh = bpy.data.meshes.new(name)
        bm.to_mesh(mesh)
        bm.free()
        mesh.materials.append(mat_conc)
        obj = bpy.data.objects.new(name, mesh)
        obj.location = (cx, cy, cz)
        bpy.context.scene.collection.objects.link(obj)

    # Silhouetted Winter Tree Branches right outside the end window (X=19.8, Y=-1.45) casting shadows!
    bm = bmesh.new()
    trunk_pts = [(19.8, -1.45, -0.4), (19.6, -1.25, 1.3), (19.3, -0.95, 2.8), (19.0, -0.55, 4.4)]
    add_tube_along_points(bm, trunk_pts, 0.11, 0, segments=8)
    branches = [
        [(19.5, -1.18, 1.7), (18.9, -0.35, 2.15), (18.3, 0.25, 2.45)],
        [(19.4, -1.05, 2.2), (18.7,  0.45, 2.55), (18.2, 1.05, 2.80)],
        [(19.2, -0.82, 3.0), (18.6, -0.15, 3.45), (18.1, 0.55, 3.70)],
        [(19.6, -1.25, 1.4), (20.2,  0.10, 1.85), (20.6, 0.80, 2.25)],
    ]
    for br in branches:
        add_tube_along_points(bm, br, 0.036, 0, segments=6)
    apply_metric_box_uv(bm, 1.0)
    mesh = bpy.data.meshes.new("Exterior_SilhouetteTree")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat_wood)
    obj = bpy.data.objects.new("Exterior_SilhouetteTree", mesh)
    bpy.context.scene.collection.objects.link(obj)


def assemble_lookdev_scene(module_objs, materials, hdri_path, decal_paths):
    """Hide prototype meshes at origin and instance the complete L-corridor + P.T. cinematic lighting."""
    # Move original module prototypes to a hidden collection so they don't render at (0,0,0)
    proto_col = bpy.data.collections.new("Modular_Prototypes")
    bpy.context.scene.collection.children.link(proto_col)
    for obj in module_objs.values():
        bpy.context.scene.collection.objects.unlink(obj)
        proto_col.objects.link(obj)
    proto_col.hide_render = True
    proto_col.hide_viewport = True

    # Instance the L-corridor layout
    scene_col = bpy.data.collections.new("L_Corridor_Assembly")
    bpy.context.scene.collection.children.link(scene_col)
    layout_spec = get_corridor_layout_spec()
    for inst in layout_spec:
        proto = module_objs[inst["mesh"]]
        dup = bpy.data.objects.new(inst["id"], proto.data)
        dup.location = inst["location_m"]
        dup.rotation_euler = (0.0, 0.0, math.radians(inst["rot_z_deg"]))
        scene_col.objects.link(dup)

    add_dark_room_backing_boxes(layout_spec)
    add_wall_leak_decals(decal_paths)
    add_exterior_atmosphere_props(materials)

    # ===== WORLD: 2K RAINY NIGHT HDRI + SUBTLE VOLUMETRIC CORRIDOR HAZE =====
    world = bpy.data.worlds.new("World_1999_RainyNight")
    bpy.context.scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    w_out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = 0.22  # Deep dark rainy night sky (zero over-bright exterior wash!)
    nt.links.new(bg.outputs["Background"], w_out.inputs["Surface"])

    if hdri_path and os.path.isfile(hdri_path):
        env_tex = nt.nodes.new("ShaderNodeTexEnvironment")
        env_tex.image = load_image_cached(hdri_path, "Linear Rec.709")
        tc = nt.nodes.new("ShaderNodeTexCoord")
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Rotation"].default_value = (0.0, 0.0, math.radians(45.0))
        # Cool rainy-night blue grade on HDRI
        hue = nt.nodes.new("ShaderNodeMix")
        hue.data_type = 'RGBA'
        hue.blend_type = 'MULTIPLY'
        hue.inputs[0].default_value = 0.72
        hue.inputs[7].default_value = (0.28, 0.44, 0.78, 1.0)
        nt.links.new(tc.outputs["Generated"], mp.inputs["Vector"])
        nt.links.new(mp.outputs["Vector"], env_tex.inputs["Vector"])
        nt.links.new(env_tex.outputs["Color"], hue.inputs[6])
        nt.links.new(hue.outputs[2], bg.inputs["Color"])
    else:
        bg.inputs["Color"].default_value = (0.015, 0.028, 0.055, 1.0)

    # Subtle bounded Volumetric Haze box inside the corridor + exterior alley (avoids infinite world volume blackout!)
    vol_mat = bpy.data.materials.new("Mat_CorridorVolumetricHaze")
    vol_mat.use_nodes = True
    vnt = vol_mat.node_tree
    vnt.nodes.clear()
    vout = vnt.nodes.new("ShaderNodeOutputMaterial")
    vscat = vnt.nodes.new("ShaderNodeVolumeScatter")
    vscat.inputs["Color"].default_value = (0.76, 0.84, 0.96, 1.0)
    vscat.inputs["Density"].default_value = 0.016
    vscat.inputs["Anisotropy"].default_value = 0.62
    vnt.links.new(vscat.outputs["Volume"], vout.inputs["Volume"])

    bm_vol = bmesh.new()
    bmesh.ops.create_cube(bm_vol, size=1.0, matrix=Matrix.Diagonal((30.0, 18.0, 6.0, 1.0)))
    vol_mesh = bpy.data.meshes.new("Corridor_VolumetricBox")
    bm_vol.to_mesh(vol_mesh)
    bm_vol.free()
    vol_mesh.materials.append(vol_mat)
    vol_obj = bpy.data.objects.new("Corridor_VolumetricBox", vol_mesh)
    vol_obj.location = (12.0, -2.5, 2.0)
    bpy.context.scene.collection.objects.link(vol_obj)

    # ===== RESTRAINED P.T.-STYLE CINEMATIC LIGHTING =====
    def add_point_light(name, loc, energy, color, radius=0.06):
        ld = bpy.data.lights.new(name=name, type='POINT')
        ld.energy = energy
        ld.color = color
        ld.shadow_soft_size = radius
        lo = bpy.data.objects.new(name=name, object_data=ld)
        lo.location = loc
        bpy.context.scene.collection.objects.link(lo)
        return lo

    def add_spot_light(name, loc, target, energy, color, spot_deg=42.0, blend=0.45, radius=0.08):
        ld = bpy.data.lights.new(name=name, type='SPOT')
        ld.energy = energy
        ld.color = color
        ld.spot_size = math.radians(spot_deg)
        ld.spot_blend = blend
        ld.shadow_soft_size = radius
        lo = bpy.data.objects.new(name=name, object_data=ld)
        lo.location = loc
        direction = Vector(target) - Vector(loc)
        lo.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
        bpy.context.scene.collection.objects.link(lo)
        return lo

    # 1. Restrained Warm Tungsten Ceiling Pendant Bulbs (placed right below wire-cage bulbs at Z=2.62m!)
    # Not all 5 bays lit equally! Real P.T. rhythm: Bay 1 dim warm, Bay 2 dead/dark, Bay 3 hero warm amber pool,
    # Bay 4 dead/dark creating looming shadow gap, Bay 5 faint flickering amber near L-corner, Wing dark!
    add_point_light("Light_Bay1_DimWarm",     (1.72,  0.0, 2.61), energy=28.0, color=(1.00, 0.62, 0.28), radius=0.036)
    add_point_light("Light_Bay3_HeroWarm",    (8.12,  0.0, 2.61), energy=52.0, color=(1.00, 0.66, 0.32), radius=0.042)
    add_point_light("Light_Bay5_CornerFaint", (14.52, 0.0, 2.61), energy=16.0, color=(1.00, 0.56, 0.24), radius=0.036)
    # Faint ghostly practical bounce in the dark right-turn wing so geometry silhouettes read cleanly
    add_point_light("Light_Wing2_EerieDim",   (14.40, -6.12, 2.61), energy=10.0, color=(0.82, 0.62, 0.42), radius=0.05)

    # 2. HERO EXTERIOR COLD BLUE STREETLIGHT / MOONLIGHT SLICING THROUGH END WINDOW & BURGLAR BARS!
    # Casts razor-sharp steel burglar-bar grid shadows across wet terrazzo puddles down the main corridor!
    add_spot_light(
        "Light_Ext_ColdBlue_WindowKey",
        loc=(21.2, 0.85, 3.65),
        target=(13.2, -0.10, 0.20),
        energy=2200.0,
        color=(0.36, 0.62, 1.00),
        spot_deg=44.0,
        blend=0.35,
        radius=0.045,  # Crisp burglar-bar shadow edges!
    )
    # Secondary wide soft cool exterior sky/alley wash illuminating the opposite 1999 red-brick facade
    add_spot_light(
        "Light_Ext_OppositeFacade_Fill",
        loc=(18.5, -4.2, 5.2),
        target=(25.0, 0.2, 1.8),
        energy=3200.0,
        color=(0.34, 0.56, 0.92),
        spot_deg=82.0,
        blend=0.65,
        radius=0.80,
    )
    # Warm interior glow spilling faintly from the 1 lit apartment window on opposite building
    add_point_light("Light_Ext_OppositeWarmWin", (23.7, 0.0, 1.85), energy=140.0, color=(1.00, 0.58, 0.20), radius=0.35)

    # 3. Cold Rainy Night Porch Backlight behind the Sealed South Unit Gate (glows through wired glass & chains!)
    add_spot_light(
        "Light_Ext_UnitGate_Backlight",
        loc=(-3.8, -0.45, 2.65),
        target=(1.8, 0.05, 0.90),
        energy=680.0,
        color=(0.34, 0.58, 0.98),
        spot_deg=48.0,
        blend=0.45,
        radius=0.09,
    )

    # 4. Old-School Warm-White Handheld Flashlight Beam (attached per-camera when rendering!)
    # Created dynamically per camera angle below for genuine first-person horror Look-Dev.


def configure_cycles_rtx4060(samples=112, res_x=1280, res_y=720):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'

    # Activate RTX 4060 OPTIX (fallback CUDA)
    prefs = bpy.context.preferences.addons['cycles'].preferences
    device_activated = False
    for backend in ('OPTIX', 'CUDA'):
        try:
            prefs.compute_device_type = backend
            prefs.refresh_devices()
            devs = prefs.get_devices_for_type(backend)
            gpus = [d for d in devs if d.type != 'CPU']
            if gpus:
                for d in devs:
                    d.use = (d.type != 'CPU')
                scene.cycles.device = 'GPU'
                print(f"[CYCLES] Activated {backend} GPU: {[g.name for g in gpus]}")
                device_activated = True
                break
        except Exception as e:
            print(f"[CYCLES] {backend} unavailable: {e}")
    if not device_activated:
        scene.cycles.device = 'CPU'
        print("[CYCLES] Fallback to CPU")

    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.015
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = 'OPENIMAGEDENOISE'
    scene.cycles.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 4
    scene.cycles.transmission_bounces = 6
    scene.cycles.volume_bounces = 1
    scene.cycles.transparent_max_bounces = 6
    scene.cycles.sample_clamp_direct = 10.0
    scene.cycles.sample_clamp_indirect = 4.5

    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'

    # Filmic AgX High-Contrast P.T. Horror Color Pipeline
    scene.view_settings.view_transform = 'AgX'
    for look_cand in ('AgX - Medium High Contrast', 'AgX - Punchy', 'AgX - High Contrast', 'None'):
        try:
            scene.view_settings.look = look_cand
            break
        except Exception:
            continue
    scene.view_settings.exposure = 0.15
    scene.view_settings.gamma = 1.0


def render_lookdev_shots(render_dir, samples=112):
    os.makedirs(render_dir, exist_ok=True)
    configure_cycles_rtx4060(samples=samples, res_x=1280, res_y=720)

    # Create reusable Camera & Flashlight Rig
    cam_data = bpy.data.cameras.new("LookDev_Cam")
    cam_data.clip_start = 0.05
    cam_data.clip_end = 120.0
    cam_data.dof.use_dof = True
    cam_data.dof.aperture_fstop = 4.0
    cam_obj = bpy.data.objects.new("LookDev_Cam", cam_data)
    bpy.context.scene.collection.objects.link(cam_obj)
    bpy.context.scene.camera = cam_obj

    fl_data = bpy.data.lights.new("LookDev_Flashlight", type='SPOT')
    fl_data.color = (1.00, 0.90, 0.74)
    fl_data.spot_size = math.radians(34.0)
    fl_data.spot_blend = 0.55
    fl_data.shadow_soft_size = 0.032
    fl_obj = bpy.data.objects.new("LookDev_Flashlight", fl_data)
    bpy.context.scene.collection.objects.link(fl_obj)

    # 4 Hero Cinematographic P.T.-Grade Look-Dev Shots (1280x720)
    shots = [
        {
            "filename": "01_pt_corridor_long_perspective.png",
            "desc": "16m主长廊P.T.透视：昏黄防爆吊灯、剥落露红砖墙皮、湿润水磨石反光与尽头雨夜钢窗",
            "cam_pos": (2.35, -0.18, 1.56),
            "target": (15.80, 0.06, 1.48),
            "lens": 28.0,
            "focus_dist": 7.5,
            "fl_pos": (2.52, -0.40, 1.38),
            "fl_target": (8.60, 0.45, 1.32),
            "fl_energy": 68.0,
            "fl_spot_deg": 32.0,
        },
        {
            "filename": "02_meter_box_and_door101_closeup.png",
            "desc": "近景细雕：半嵌入式4表电表箱外开铁门、DD28电表铜线束与101双层防盗铁栅门",
            "cam_pos": (3.25, -0.88, 1.54),
            "target": (2.65, 1.20, 1.58),
            "lens": 28.0,
            "focus_dist": 2.35,
            "fl_pos": (3.45, -0.62, 1.42),
            "fl_target": (2.25, 1.20, 1.66),
            "fl_energy": 64.0,
            "fl_spot_deg": 42.0,
        },
        {
            "filename": "03_end_window_radiator_and_l_corner.png",
            "desc": "尽头透空钢窗防盗网、10片铸铁暖气片、露筋转角柱、右拐暗廊与窗外雨夜红砖楼",
            "cam_pos": (11.35, 0.46, 1.52),
            "target": (16.10, -0.58, 1.38),
            "lens": 25.0,
            "focus_dist": 5.0,
            "fl_pos": (11.50, 0.15, 1.38),
            "fl_target": (15.40, -1.10, 1.18),
            "fl_energy": 62.0,
            "fl_spot_deg": 40.0,
        },
        {
            "filename": "04_sealed_unit_gate_chains_seals.png",
            "desc": "走廊起点回头望：双扇夹丝玻璃铁栅单元大门、粗铁链挂锁与交叉立体褶皱封条",
            "cam_pos": (3.25, 0.18, 1.48),
            "target": (0.00, -0.02, 1.34),
            "lens": 30.0,
            "focus_dist": 3.2,
            "fl_pos": (3.05, 0.42, 1.34),
            "fl_target": (0.00, -0.02, 1.18),
            "fl_energy": 92.0,
            "fl_spot_deg": 36.0,
        },
    ]

    rendered = []
    for s in shots:
        cam_obj.location = s["cam_pos"]
        cam_dir = Vector(s["target"]) - Vector(s["cam_pos"])
        cam_obj.rotation_euler = cam_dir.to_track_quat('-Z', 'Y').to_euler()
        cam_data.lens = s["lens"]
        cam_data.dof.focus_distance = s["focus_dist"]

        fl_obj.location = s["fl_pos"]
        fl_dir = Vector(s["fl_target"]) - Vector(s["fl_pos"])
        fl_obj.rotation_euler = fl_dir.to_track_quat('-Z', 'Y').to_euler()
        fl_data.energy = s["fl_energy"]
        fl_data.spot_size = math.radians(s["fl_spot_deg"])

        out_path = os.path.join(render_dir, s["filename"])
        bpy.context.scene.render.filepath = out_path
        t0 = time.time()
        print(f"[RENDER] Starting {s['filename']} ({samples} spp)...")
        bpy.ops.render.render(write_still=True)
        dt = time.time() - t0
        print(f"[RENDER] Finished {s['filename']} in {dt:.1f}s -> {out_path}")
        rendered.append((out_path, s["desc"]))
    return rendered


# ==============================================================================
# 6. MAIN ENTRYPOINT
# ==============================================================================

def parse_cli_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
    parser = argparse.ArgumentParser()
    parser.add_argument("--geometry-only", action="store_true")
    parser.add_argument("--render-only", action="store_true")
    parser.add_argument("--samples", type=int, default=112)
    parser.add_argument("--render-dir", type=str, default=os.path.join(DEMO_ROOT, "Renders"))
    return parser.parse_args(argv)


def main():
    args = parse_cli_args()
    t_start = time.time()

    # Clean empty Blender scene with Metric meters (1.0)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0

    # Discover @ue5-pbr-scout's 2K/4K PBR assets
    manifest = load_asset_manifest()
    pbr_sets, hdri_path, decal_paths = discover_pbr_sets(manifest)
    print(f"[PBR] Loaded manifest={manifest is not None}, families={sorted(pbr_sets.keys())}, hdri={hdri_path}, decals={len(decal_paths)}")

    # Create all 19 semantic PBR materials
    materials = build_pbr_materials(pbr_sets)

    # Sculpt all 10 high-detail Nanite-ready modular architectural meshes
    builders = [
        build_sm_wall_bay_main,
        build_sm_wall_bay_doorway,
        build_sm_wall_bay_window,
        build_sm_wall_bay_alcove_meter,
        build_sm_floor_bay_terrazzo,
        build_sm_ceiling_bay_beam,
        build_sm_door_1999_security,
        build_sm_door_unit_gate_sealed,
        build_sm_corridor_corner_pillar,
        build_sm_exterior_building_facade,
    ]
    module_objs = {}
    for fn in builders:
        t0 = time.time()
        obj = fn(materials)
        module_objs[obj.name] = obj
        print(f"[BUILD] {obj.name}: {len(obj.data.polygons):,} polys, {len(obj.data.vertices):,} verts ({time.time()-t0:.2f}s)")

    # Export all 10 FBX files + mesh_manifest.json
    if not args.render_only:
        export_ue5_fbx_and_manifest(module_objs, pbr_sets)

    # Assemble L-corridor & render RTX 4060 Cycles Look-Dev previews
    if not args.geometry_only:
        assemble_lookdev_scene(module_objs, materials, hdri_path, decal_paths)
        render_lookdev_shots(args.render_dir, samples=args.samples)

    print(f"[DONE] Total elapsed: {time.time() - t_start:.1f}s")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
Xingfuli 404 (1999) — Headless Blender 4.5.17 Exporter for 3D Hollow Slatted Hiding Wardrobe.

Never saves or modifies the source .blend scene (`art-source/blender/scenes/prop_wardrobe_90s.blend`).

Upgrades & verifies in memory before exporting UE 5.9 FBX:
  1. `SM_Blender_Wardrobe_Body.fbx`:
     - Complete closed realistic 3D hollow wooden interior (back wall w/ vertical tongue-and-groove
       battens, inner side panels, shelf support cleats, inner floor, inner ceiling, hat shelf,
       wooden hanging rod, and perimeter front door-stop jamb returns sealing all 2.5mm side seams!).
     - Mathematically verified inward-facing normals from inside the cavity (zero back-face culling
       holes in 360° spherical raycast validation!).
  2. `SM_Blender_Wardrobe_Left.fbx` & `SM_Blender_Wardrobe_Right.fbx`:
     - Identical outer footprint, pivot, raised lower panels, tarnished brass handles, keyhole & hinges
       as `prop_wardrobe_90s.blend`, upgraded with slim 3.0cm meeting stiles and 11 true open 3D
       beveled wooden louver slats spanning Z=118..184cm (6.0cm pitch, 26 deg slant -> 3.88cm clear
       horizontal open gap per pitch = 65% open visibility through real 3D wooden slats!).
     - Exact eye-height camera origin `(6.0, 0.0, 148.0)` cm sits dead-center in the open gap between
       Slat 4 (Z=145cm) and Slat 5 (Z=151cm), 24.3cm behind the closed doors (>2.4x UE5 near clip!).
  3. High-res 1K walnut/worn textures (DirectX -Y normal) + `wardrobe.json` camera/slit contract
     + Eevee Next verification sheet (`preview_verify_wardrobe.png`: exterior 3/4 + REAL inside-closet
       first-person 90-deg FOV view looking straight through closed 3D slats into a lit corridor!).

Run (Windows PowerShell 5.1):
  & "F:\Blender\blender-4.5.17-windows-x64\blender.exe" -b --factory-startup -P "d:\scare_game\ue5-demo\scripts\export_blender_wardrobe.py"
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any, Dict, List, Tuple

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
import export_blender_doors_meters as fbx

SOURCE = "art-source/blender/scenes/prop_wardrobe_90s.blend"
PREVIEW_PATH = fbx.OUT_DIR / "preview_verify_wardrobe.png"
PREVIEW_INSIDE_PATH = fbx.OUT_DIR / "preview_verify_wardrobe_inside.png"

SLOTS = {
    "M_Wood_Walnut": "M_Blender_Wardrobe_Walnut",
    "M_Wood_WornEdge": "M_Blender_Wardrobe_Worn",
    "M_Wood_Interior": "M_Blender_Wardrobe_Inside",
    "M_Brass_Tarnished": "M_Blender_Door_AgedBrass",
    "M_Keyhole_Black": "M_Blender_Door_IronDark",
}

# Wardrobe authoring constants (meters, matching build_prop_wardrobe.py: W=1.04, H=2.08, D=0.68, front=-Y)
PIVOT_X = 0.47
PIVOT_Y = -0.32
PIVOT_Z = 0.10
DOOR_W = 0.466
DOOR_H = 1.86
DOOR_T = 0.035

# Louver band in door-local Z (meters) -> world Z = PIVOT_Z + [1.08..1.74] = [1.18..1.84] m (118..184 cm)
LOUVER_Z0_LOCAL = 1.08
LOUVER_Z1_LOCAL = 1.74
LOUVER_COUNT = 11          # pitch = 0.66 / 11 = 0.060 m (6.0 cm)
LOUVER_SLAT_DEPTH = 0.034  # 3.4 cm slat blade depth (stays inside 3.5cm door thickness!)
LOUVER_SLAT_THICK = 0.007  # 0.7 cm slat thickness
LOUVER_TILT_DEG = 26.0     # +26 deg around +X: inside edge higher, outside edge slopes down-and-out

# Verified UE5 interior first-person camera contract (wardrobe local UE5 cm, +X front, +Y right, +Z up)
# Back inner face = -30.5 cm, doors inner face = +30.25 cm, inner walls = ±45.5 cm, hanging rod = (-2.0, y, 178.0) cm
# Slat 4 center = 145.0 cm, Slat 5 center = 151.0 cm -> Z = 148.0 cm is dead-center of the 3.88cm open slit!
CAMERA_ORIGIN_UE_CM = [6.0, 0.0, 148.0]
SLIT_EYE_HEIGHT_RANGE_CM = [128.0, 168.0]
SLIT_FULL_Z_RANGE_CM = [118.0, 184.0]
INTERIOR_CAVITY_MIN_CM = [-29.7, -45.0, 10.5]
INTERIOR_CAVITY_MAX_CM = [29.8, 45.0, 185.5]
RECOMMENDED_LOOK_CLAMP_DEG = {
    "yaw_min": -46.0,
    "yaw_max": 46.0,
    "pitch_min": -24.0,
    "pitch_max": 20.0,
}


# ==============================================================================
# 1. BMESH HELPERS (CLEAN UV-MAPPED SOLID CARPENTRY, OUTWARD NORMALS GUARANTEED)
# ==============================================================================
def _add_uv_box(
    bm: bmesh.types.BMesh,
    uvl: Any,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z0: float,
    z1: float,
    mat_idx: int,
    bevel: float = 0.0,
    wear_idx: int = -1,
    grain: str = "v",
    rot_x_rad: float = 0.0,
    uv_scale: float = 0.9,
    uv_origin: Tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> List[bmesh.types.BMFace]:
    before_faces = set(bm.faces)
    c = Vector(((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5))
    hx, hy, hz = (x1 - x0) * 0.5, (y1 - y0) * 0.5, (z1 - z0) * 0.5
    rot = Matrix.Rotation(rot_x_rad, 3, "X")
    corners = [
        (-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1),
        (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1),
    ]
    vs = [bm.verts.new(c + rot @ Vector((sx * hx, sy * hy, sz * hz))) for sx, sy, sz in corners]
    idx = [
        (0, 3, 2, 1), (4, 5, 6, 7),
        (0, 1, 5, 4), (1, 2, 6, 5),
        (2, 3, 7, 6), (3, 0, 4, 7),
    ]
    faces: List[bmesh.types.BMFace] = []
    for quad in idx:
        f = bm.faces.new([vs[i] for i in quad])
        f.material_index = mat_idx
        f.smooth = False
        faces.append(f)

    if bevel > 0.0:
        edges = list({e for f in faces for e in f.edges})
        bmesh.ops.bevel(
            bm,
            geom=edges,
            offset=bevel,
            offset_type="OFFSET",
            segments=1,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
            material=wear_idx if wear_idx >= 0 else -1,
        )

    # Collect ALL faces belonging to this box AFTER bevel (bevel may recreate original faces!)
    touched_faces = [f for f in bm.faces if f.is_valid and f not in before_faces]
    bmesh.ops.recalc_face_normals(bm, faces=touched_faces)
    orig = Vector(uv_origin)
    for f in touched_faces:
        f.normal_update()
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for lp in f.loops:
            w = lp.vert.co + orig
            if ax == 0:
                a, b = w.y, w.z
            elif ax == 1:
                a, b = w.x, w.z
            else:
                a, b = w.x, w.y
            if grain == "h":
                a, b = b, a
            lp[uvl].uv = (a * uv_scale, b * uv_scale)
    return touched_faces


def _add_uv_cyl(
    bm: bmesh.types.BMesh,
    uvl: Any,
    center: Tuple[float, float, float],
    axis: str,
    radius: float,
    length: float,
    mat_idx: int,
    segs: int = 10,
    uv_scale: float = 0.9,
) -> None:
    rot = {
        "z": Matrix.Identity(4),
        "x": Matrix.Rotation(math.pi * 0.5, 4, "Y"),
        "y": Matrix.Rotation(math.pi * 0.5, 4, "X"),
    }[axis]
    mtx = Matrix.Translation(Vector(center)) @ rot
    res = bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=radius,
        radius2=radius,
        depth=length,
        matrix=mtx,
    )
    fs = list({f for v in res["verts"] for f in v.link_faces})
    bmesh.ops.recalc_face_normals(bm, faces=fs)
    for f in fs:
        f.material_index = mat_idx
        f.smooth = len(f.verts) == 4
        f.normal_update()
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for lp in f.loops:
            w = lp.vert.co
            a, b = (w.y, w.z) if ax == 0 else ((w.x, w.z) if ax == 1 else (w.x, w.y))
            lp[uvl].uv = (b * uv_scale, a * uv_scale)


def _upgrade_wardrobe_body_interior(body_local_obj: bpy.types.Object) -> None:
    """
    Seal perimeter front-jamb light leaks & enrich hollow wooden interior joinery on the
    cloned WardrobeBody (in authoring local space before Rz+90 transform: front=-Y, back=+Y).
    Every added piece is a closed solid box with outward normals, guaranteeing 100% inward-facing
    interior walls with zero back-face culling holes.
    """
    me = body_local_obj.data
    mat_names = [m.name for m in me.materials]
    idx_walnut = mat_names.index("M_Wood_Walnut")
    idx_worn = mat_names.index("M_Wood_WornEdge")
    idx_inner = mat_names.index("M_Wood_Interior")

    bm = bmesh.new()
    bm.from_mesh(me)
    uvl = bm.loops.layers.uv.active or bm.loops.layers.uv.new("UVMap")

    # 1. Outer front side-stile returns (extend side panels from y=-0.30 forward to y=-0.330 flush with
    #    top/bottom front trim so closed doors sit inside a light-tight wooden rabbet with zero 2.5mm gap!)
    _add_uv_box(bm, uvl, -0.520, -0.466, -0.330, -0.296, 0.085, 1.985, idx_walnut, 0.004, idx_worn, "v")
    _add_uv_box(bm, uvl, 0.466, 0.520, -0.330, -0.296, 0.085, 1.985, idx_walnut, 0.004, idx_worn, "v")

    # 2. Interior perimeter door-stop cleats (just behind closed doors y=-0.3025, sealing left/right/top/bottom!)
    _add_uv_box(bm, uvl, -0.466, -0.448, -0.303, -0.280, 0.098, 1.968, idx_inner, 0.002, -1, "v")
    _add_uv_box(bm, uvl, 0.448, 0.466, -0.303, -0.280, 0.098, 1.968, idx_inner, 0.002, -1, "v")
    _add_uv_box(bm, uvl, -0.456, 0.456, -0.303, -0.282, 1.948, 1.968, idx_inner, 0.002, -1, "h")
    _add_uv_box(bm, uvl, -0.456, 0.456, -0.303, -0.282, 0.098, 1.114 - 1.0, idx_inner, 0.002, -1, "h")

    # 3. Authentic 1999 interior carpentry: back-wall vertical board battens + rear corner gussets + shelf cleats
    for bx in (-0.23, 0.0, 0.23):
        _add_uv_box(bm, uvl, bx - 0.011, bx + 0.011, 0.296, 0.307, 0.100, 1.862, idx_inner, 0.002, -1, "v")
    # Rear corner sealing battens (eliminates any micro seam between back wall and inner side liners)
    _add_uv_box(bm, uvl, -0.460, -0.444, 0.292, 0.308, 0.100, 1.966, idx_inner, 0.002, -1, "v")
    _add_uv_box(bm, uvl, 0.444, 0.460, 0.292, 0.308, 0.100, 1.966, idx_inner, 0.002, -1, "v")
    # Under-shelf wooden side cleats supporting the hat shelf at z=1.86
    _add_uv_box(bm, uvl, -0.456, -0.436, -0.235, 0.305, 1.836, 1.861, idx_walnut, 0.002, idx_worn, "h")
    _add_uv_box(bm, uvl, 0.436, 0.456, -0.235, 0.305, 1.836, 1.861, idx_walnut, 0.002, idx_worn, "h")

    # Ensure every single face of the body has consistent outward solid normals
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.update()


def _build_slatted_wardrobe_door(
    name: str,
    side: int,
    materials: List[bpy.types.Material],
) -> bpy.types.Object:
    """
    Build a precision 1999 walnut louvered wardrobe door in authoring body-local space
    (front=-Y, back=+Y, matching prop_wardrobe_90s.blend bounds & materials) with:
      - Slim 3.0cm inner meeting stile (so centered inside-closet view has iconic slim center
        divider + wide unobstructed view through BOTH left & right louvered panels!)
      - 11 crisp 3D beveled wooden louver slats spanning world Z=118..184cm (6.0cm pitch,
        26 deg outward-down slant -> 3.88cm clear horizontal sightline gap per pitch, with
        eye height Z=148.0cm centered squarely inside the open gap between Slat 4 & Slat 5!)
      - Authentic raised lower walnut panel, tarnished brass pull handle, keyhole & hinges.
    """
    d = 1 if side < 0 else -1  # Left door (side=-1) spans from x=-0.47 toward center (-0.004)
    ox, oy, oz = side * PIVOT_X, PIVOT_Y, PIVOT_Z
    L, HL, T = DOOR_W, DOOR_H, DOOR_T
    t2 = T * 0.5

    mat_names = [m.name for m in materials]
    i_wal = mat_names.index("M_Wood_Walnut")
    i_wrn = mat_names.index("M_Wood_WornEdge")
    i_brs = mat_names.index("M_Brass_Tarnished")
    i_key = mat_names.index("M_Keyhole_Black")

    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")

    def sx(a: float, b: float) -> Tuple[float, float]:
        return (ox + a, ox + b) if d > 0 else (ox - b, ox - a)

    def add_b(x0: float, x1: float, y0: float, y1: float, z0: float, z1: float, mi: int, bev: float = 0.0,
              wmi: int = -1, gr: str = "v", rx: float = 0.0) -> None:
        _add_uv_box(
            bm, uvl,
            x0, x1, oy + y0, oy + y1, oz + z0, oz + z1,
            mi, bev, wmi, gr, rx,
            uv_scale=0.9,
        )

    outer_stile = 0.056
    inner_stile = 0.030  # slim vintage center meeting stile (3.0cm each = 6.0cm total divider + 0.8cm crack)

    # Outer hinge stile, inner meeting stile, bottom rail, mid lock rail, top rail
    add_b(*sx(0.0, outer_stile), -t2, t2, 0.0, HL, i_wal, 0.005, i_wrn, "v")
    add_b(*sx(L - inner_stile, L), -t2, t2, 0.0, HL, i_wal, 0.005, i_wrn, "v")
    add_b(*sx(outer_stile, L - inner_stile), -t2, t2, 0.0, 0.12, i_wal, 0.004, i_wrn, "h")
    add_b(*sx(outer_stile, L - inner_stile), -t2, t2, 0.96, LOUVER_Z0_LOCAL, i_wal, 0.004, i_wrn, "h")
    add_b(*sx(outer_stile, L - inner_stile), -t2, t2, LOUVER_Z1_LOCAL, HL, i_wal, 0.004, i_wrn, "h")

    # Lower raised wood panel (solid wooden backing + beveled front boss)
    add_b(*sx(outer_stile, L - inner_stile), -0.004, 0.009, 0.12, 0.96, i_wal, 0.0, -1, "v")
    add_b(*sx(outer_stile + 0.038, L - inner_stile - 0.034), -0.013, 0.004, 0.17, 0.91, i_wal, 0.012, i_wrn, "v")

    # Upper TRUE OPEN 3D LOUVER SLATS (world Z = 118.0 .. 184.0 cm, 11 slats, 6.0 cm pitch, 26 deg slant)
    # Slat centers: 121, 127, 133, 139, 145, 151, 157, 163, 169, 175, 181 cm
    # Open horizontal gap centers: 124, 130, 136, 142, 148 (EYE!), 154, 160, 166, 172, 178 cm
    pitch = (LOUVER_Z1_LOCAL - LOUVER_Z0_LOCAL) / float(LOUVER_COUNT)
    half_d = LOUVER_SLAT_DEPTH * 0.5
    half_t = LOUVER_SLAT_THICK * 0.5
    tilt_rad = math.radians(LOUVER_TILT_DEG)
    slat_x0, slat_x1 = sx(outer_stile - 0.004, L - inner_stile + 0.004)
    for i in range(LOUVER_COUNT):
        zc = LOUVER_Z0_LOCAL + pitch * (i + 0.5)
        add_b(
            slat_x0, slat_x1,
            -half_d, half_d,
            zc - half_t, zc + half_t,
            i_wal, 0.0012, i_wrn, "h", tilt_rad,
        )

    # Tarnished brass pull handle + keyhole escutcheon (exterior -Y) + exterior brass barrel hinges
    hx = L - 0.018
    _add_uv_cyl(bm, uvl, (ox + d * hx, oy - t2 - 0.026, oz + 0.90), "z", 0.0085, 0.17, i_brs, 8)
    for zz in (0.83, 0.955):
        add_b(*sx(hx - 0.006, hx + 0.006), -t2 - 0.030, -t2, zz, zz + 0.015, i_brs)
    add_b(*sx(hx - 0.011, hx + 0.011), -t2 - 0.003, -t2, 0.69, 0.77, i_brs, 0.002)
    add_b(*sx(hx - 0.0025, hx + 0.0025), -t2 - 0.0042, -t2 - 0.002, 0.715, 0.742, i_key)
    for zz in (0.20, 1.62):
        add_b(*sx(-0.004, 0.006), -0.012, 0.012, zz, zz + 0.08, i_brs)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(me)
    bm.free()
    for m in materials:
        me.materials.append(m)
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    return obj


# ==============================================================================
# 2. 360-DEG INTERIOR RAYCAST & LOUVER SIGHTLINE VALIDATION
# ==============================================================================
def _validate_interior_and_slits(
    body_obj: bpy.types.Object,
    left_obj: bpy.types.Object,
    right_obj: bpy.types.Object,
) -> Dict[str, Any]:
    """
    Build BVHTrees directly from the exported UE5-oriented Blender meshes (meters; X_ue=X_b, Y_ue=-Y_b, Z_ue=Z_b)
    and verify from CAMERA_ORIGIN_UE_CM:
      1. ZERO back-facing hits anywhere inside the wardrobe (every hit surface normal faces the interior camera!)
      2. 100% enclosed back/sides/floor/ceiling (zero stray leaks except forward through closed doors)
      3. Clear open sightlines straight through the 3D louver slits into the corridor!
    """
    cam_b = Vector((
        CAMERA_ORIGIN_UE_CM[0] / 100.0,
        -CAMERA_ORIGIN_UE_CM[1] / 100.0,
        CAMERA_ORIGIN_UE_CM[2] / 100.0,
    ))

    trees: List[Tuple[str, BVHTree]] = []
    for tag, obj in (("Body", body_obj), ("Left", left_obj), ("Right", right_obj)):
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bm.normal_update()
        trees.append((tag, BVHTree.FromBMesh(bm)))
        bm.free()

    def _raycast_all(origin: Vector, direction: Vector):
        best_dist = 1e9
        best_hit = None
        for tag, tr in trees:
            loc, nrm, idx, dist = tr.ray_cast(origin, direction, 5.0)
            if loc is not None and dist < best_dist:
                best_dist = dist
                best_hit = (tag, loc, nrm, dist)
        return best_hit

    # 1. 360-deg spherical Fibonacci sampling for back-face culling & back/side/top/bottom enclosure
    n_sphere = 256
    golden = math.pi * (3.0 - math.sqrt(5.0))
    backface_hits = 0
    rear_leaks = 0
    min_clearance_m = 1e9
    for i in range(n_sphere):
        z = 1.0 - (2.0 * (i + 0.5)) / n_sphere
        r = math.sqrt(max(0.0, 1.0 - z * z))
        th = golden * i
        d = Vector((math.cos(th) * r, math.sin(th) * r, z)).normalized()
        hit = _raycast_all(cam_b, d)
        if hit is None:
            # Rays are ONLY allowed to escape forward (+X_b > 0.35) through the front louver slits/center seam!
            if d.x <= 0.35:
                rear_leaks += 1
        else:
            tag, _loc, nrm, dist = hit
            min_clearance_m = min(min_clearance_m, dist)
            # Front-facing hit has dot(d, nrm) < 0 (normal opposes ray direction!)
            if d.dot(nrm) > 1e-3:
                backface_hits += 1

    assert backface_hits == 0, f"Wardrobe interior has {backface_hits} back-facing triangles!"
    assert rear_leaks == 0, f"Wardrobe interior leaked {rear_leaks} non-forward rays (gap in body enclosure)!"

    # 2. Forward eye-level louver visibility grid (yaw -45..+45 deg, pitch -18..+14 deg)
    total_fwd = 0
    open_fwd = 0
    center_slit_open = 0
    center_slit_total = 0
    for yaw_deg in range(-44, 45, 2):
        for pitch_deg in range(-18, 15, 2):
            ry = math.radians(yaw_deg)
            rp = math.radians(pitch_deg)
            d = Vector((math.cos(rp) * math.cos(ry), math.cos(rp) * math.sin(ry), math.sin(rp))).normalized()
            hit = _raycast_all(cam_b, d)
            total_fwd += 1
            if hit is None:
                open_fwd += 1
            if abs(pitch_deg) <= 2 and 10 <= abs(yaw_deg) <= 36:
                center_slit_total += 1
                if hit is None:
                    center_slit_open += 1

    open_pct = round(100.0 * open_fwd / max(total_fwd, 1), 1)
    eye_slit_pct = round(100.0 * center_slit_open / max(center_slit_total, 1), 1)
    assert open_pct >= 35.0, f"Wardrobe louver forward visibility too low: {open_pct}%"
    assert eye_slit_pct >= 75.0, f"Eye-height slit at Z={CAMERA_ORIGIN_UE_CM[2]}cm blocked! ({eye_slit_pct}%)"

    stats = {
        "sphere_rays_tested": n_sphere,
        "backface_hits": backface_hits,
        "non_forward_leaks": rear_leaks,
        "min_camera_wall_clearance_cm": round(min_clearance_m * 100.0, 2),
        "forward_fov_open_pct": open_pct,
        "eye_level_slit_open_pct": eye_slit_pct,
    }
    print(f"[WARDROBE VERIFY] {stats}")
    return stats


# ==============================================================================
# 3. VERIFICATION RENDERS (EXTERIOR 3/4 + REAL INSIDE-WARDROBE 90-DEG FOV VIEW)
# ==============================================================================
def _render_wardrobe_verification(result: Dict[str, Any]) -> None:
    """Re-import exported wardrobe FBX meshes and render both exterior 3/4 and TRUE inside-closet POV!"""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    except TypeError:
        scene.render.engine = "BLENDER_EEVEE"

    mat_specs = result["materials"]
    mat_cache: Dict[str, bpy.types.Material] = {}

    def _get_mat(name: str) -> bpy.types.Material:
        if name in mat_cache:
            return mat_cache[name]
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        bsdf = nt.nodes["Principled BSDF"]
        spec = mat_specs.get(name, {})
        maps = spec.get("maps", {})
        if name == "M_Blender_Door_AgedBrass":
            bsdf.inputs["Base Color"].default_value = (0.58, 0.44, 0.20, 1.0)
            bsdf.inputs["Metallic"].default_value = 0.85
            bsdf.inputs["Roughness"].default_value = 0.35
        elif name == "M_Blender_Door_IronDark":
            bsdf.inputs["Base Color"].default_value = (0.04, 0.04, 0.04, 1.0)
            bsdf.inputs["Metallic"].default_value = 0.75
            bsdf.inputs["Roughness"].default_value = 0.45
        elif maps.get("albedo"):
            im = bpy.data.images.load(str(fbx.OUT_DIR / maps["albedo"]), check_existing=True)
            tn = nt.nodes.new("ShaderNodeTexImage")
            tn.image = im
            if spec.get("tint_strength", 0.0) > 0.01 and spec.get("base_tint"):
                bt = spec["base_tint"]
                mx = nt.nodes.new("ShaderNodeMix")
                mx.data_type = "RGBA"
                mx.blend_type = "MULTIPLY"
                mx.inputs["Factor"].default_value = float(spec["tint_strength"])
                mx.inputs[7].default_value = (bt[0], bt[1], bt[2], 1.0)
                nt.links.new(tn.outputs["Color"], mx.inputs[6])
                nt.links.new(mx.outputs[2], bsdf.inputs["Base Color"])
            else:
                nt.links.new(tn.outputs["Color"], bsdf.inputs["Base Color"])
            if maps.get("roughness"):
                im_r = bpy.data.images.load(str(fbx.OUT_DIR / maps["roughness"]), check_existing=True)
                im_r.colorspace_settings.name = "Non-Color"
                tn_r = nt.nodes.new("ShaderNodeTexImage")
                tn_r.image = im_r
                nt.links.new(tn_r.outputs["Color"], bsdf.inputs["Roughness"])
        mat_cache[name] = m
        return m

    objs: List[bpy.types.Object] = []
    for mid in ("SM_Blender_Wardrobe_Body", "SM_Blender_Wardrobe_Left", "SM_Blender_Wardrobe_Right"):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.fbx(filepath=str(fbx.OUT_DIR / f"{mid}.fbx"))
        o = [x for x in bpy.data.objects if x not in before and x.type == "MESH"][0]
        o.name = f"PRV_{mid}"
        for idx, m in enumerate(list(o.data.materials)):
            if m is not None:
                o.data.materials[idx] = _get_mat(m.name.split(".")[0])
        objs.append(o)

    # Mock 1999 corridor in front of wardrobe (+X direction) so inside-closet view proves real 3D slat sightline!
    cor_mat = bpy.data.materials.new("PRV_Corridor")
    cor_mat.use_nodes = True
    cor_mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.34, 0.42, 0.36, 1.0)
    cor_mat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.80
    flr_mat = bpy.data.materials.new("PRV_Floor")
    flr_mat.use_nodes = True
    flr_mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.20, 0.19, 0.18, 1.0)
    flr_mat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.45

    bpy.ops.mesh.primitive_plane_add(size=10.0, location=(2.0, 0.0, 0.0))
    bpy.context.active_object.data.materials.append(flr_mat)
    # Opposite corridor wall + warm doorway cue at X=+3.2m
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(3.2, 0.0, 1.6))
    w_opp = bpy.context.active_object
    w_opp.scale = (0.12, 8.0, 3.2)
    w_opp.data.materials.append(cor_mat)

    # Silhouette proxy standing in the corridor at X=+2.1m to prove visibility through closed slats!
    sil_mat = bpy.data.materials.new("PRV_GhostProxy")
    sil_mat.use_nodes = True
    sil_mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.72, 0.14, 0.14, 1.0)
    bpy.ops.mesh.primitive_cylinder_add(radius=0.18, depth=1.65, location=(2.1, 0.45, 0.825))
    bpy.context.active_object.data.materials.append(sil_mat)

    world = bpy.data.worlds.new("PRV_World")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.018, 0.024, 0.028, 1.0)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
    scene.world = world

    # Corridor tungsten bulb + soft cold exterior fill + faint interior bounce
    def _pt(name: str, loc: Tuple[float, float, float], energy: float, col: Tuple[float, float, float], r: float = 0.15):
        ld = bpy.data.lights.new(name, "POINT")
        ld.energy = energy
        ld.color = col
        ld.shadow_soft_size = r
        lo = bpy.data.objects.new(name, ld)
        lo.location = Vector(loc)
        scene.collection.objects.link(lo)

    _pt("CorridorBulb", (2.2, -0.3, 2.55), 180.0, (1.0, 0.78, 0.52), 0.12)
    _pt("CorridorCool", (2.5, 1.5, 1.65), 75.0, (0.55, 0.76, 1.0), 0.35)
    _pt("ExtKey", (1.8, -1.6, 2.0), 120.0, (1.0, 0.88, 0.72), 0.4)
    _pt("InsideBounce", (0.0, 0.0, 1.15), 2.2, (0.75, 0.65, 0.55), 0.20)

    cd = bpy.data.cameras.new("PRV_Cam")
    cam = bpy.data.objects.new("PRV_Cam", cd)
    scene.collection.objects.link(cam)
    scene.camera = cam

    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.image_settings.file_format = "PNG"
    try:
        scene.eevee.taa_render_samples = 32
    except Exception:
        pass
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass

    # Shot 1: REAL FIRST-PERSON INSIDE-WARDROBE POV (90-deg horizontal FOV, camera at exact CAMERA_ORIGIN_UE_CM!)
    cd.sensor_fit = "HORIZONTAL"
    cd.sensor_width = 36.0
    cd.lens = 18.0  # 90 deg horizontal FOV matching UE5 FirstPerson camera!
    cd.clip_start = 0.08
    cam_in = Vector((CAMERA_ORIGIN_UE_CM[0] / 100.0, -CAMERA_ORIGIN_UE_CM[1] / 100.0, CAMERA_ORIGIN_UE_CM[2] / 100.0))
    cam.location = cam_in
    cam.rotation_euler = Vector((1.0, 0.0, 0.0)).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(PREVIEW_INSIDE_PATH)
    bpy.ops.render.render(write_still=True)
    print(f"[PREVIEW] Inside-wardrobe 90-deg POV -> {PREVIEW_INSIDE_PATH}")

    # Shot 2: Exterior 3/4 view verifying closed slatted double doors + cabinet silhouette
    cd.lens = 35.0
    cam.location = Vector((2.35, -1.65, 1.32))
    cam.rotation_euler = (Vector((0.0, 0.0, 1.05)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(PREVIEW_PATH)
    bpy.ops.render.render(write_still=True)
    print(f"[PREVIEW] Exterior 3/4 wardrobe -> {PREVIEW_PATH}")


# ==============================================================================
# 4. MAIN EXPORT PIPELINE
# ==============================================================================
def export() -> None:
    fbx.OUT_DIR.mkdir(parents=True, exist_ok=True)
    fbx.TEX_DIR.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.open_mainfile(filepath=str(fbx.REPO_ROOT / SOURCE))
    for side in ("Left", "Right"):
        bpy.data.objects[f"Wood_{side}DoorPivot"].rotation_euler.z = 0.0
    bpy.context.view_layer.update()

    src_body = bpy.data.objects["Wood_WardrobeBody"]
    base = src_body.matrix_world.translation.copy()
    # Authoring front -Y becomes UE5 +X via Rz(+90 deg)
    rot_z90 = Matrix.Rotation(math.pi * 0.5, 4, "Z")

    # 1) Clone body into local space, upgrade hollow interior + seal seams, then transform to UE5 +X front
    body_obj = fbx._clone_world_mesh(src_body, "SM_Blender_Wardrobe_Body")
    body_obj.data.transform(Matrix.Translation(-base))
    body_obj.data.update()
    _upgrade_wardrobe_body_interior(body_obj)
    body_obj.data.transform(rot_z90)
    body_obj.data.update()

    # 2) Build precision slatted Left & Right doors using the exact source materials, then transform to UE5 +X front
    door_mats = list(src_body.data.materials)
    left_obj = _build_slatted_wardrobe_door("SM_Blender_Wardrobe_Left", side=-1, materials=door_mats)
    left_obj.data.transform(rot_z90)
    left_obj.data.update()

    right_obj = _build_slatted_wardrobe_door("SM_Blender_Wardrobe_Right", side=1, materials=door_mats)
    right_obj.data.transform(rot_z90)
    right_obj.data.update()

    result: Dict[str, Any] = {
        "source": SOURCE,
        "meshes": {},
        "materials": {},
        "contracts": {},
    }

    exported_objs: Dict[str, bpy.types.Object] = {}
    for dest, obj in (("Body", body_obj), ("Left", left_obj), ("Right", right_obj)):
        key = "SM_Blender_Wardrobe_" + dest
        fbx._ensure_single_uv_and_triangulate(obj)
        names = fbx._rename_material_slots(obj, SLOTS)
        for nm in names:
            if nm not in SLOTS.values():
                raise ValueError(f"Unexpected wardrobe material {nm}")
        lo, hi, size, tris, verts = fbx._ue5_bounds_cm(obj)
        if dest == "Body":
            assert abs(lo[2]) < 1.0 and 200.0 < hi[2] < 212.0 and 100.0 < size[1] < 110.0, (lo, hi, size)
        else:
            assert lo[0] > 23.0 and 45.0 < size[1] < 50.0, (lo, hi, size)
        result["meshes"][key] = {
            "fbx": key + ".fbx",
            "source": f"{SOURCE}::Wood_{dest} (upgraded hollow interior & open 3D louver slats)",
            "material_slots": names,
            "tris": tris,
            "verts": verts,
            "nanite": False,
            "bounds_min_cm": lo,
            "bounds_max_cm": hi,
            "total_size_cm": size,
            "collision_mode": "none",
        }
        fbx._export_single_ue5_fbx(obj, fbx.OUT_DIR / (key + ".fbx"))
        exported_objs[dest] = obj
        print(f"[EXPORT] {key}: tris={tris}, bounds={lo}..{hi}, size={size}")

    # 3) Run 360-deg interior backface + leak + eye-slit raycast validation!
    verify_stats = _validate_interior_and_slits(
        exported_objs["Body"], exported_objs["Left"], exported_objs["Right"]
    )

    # 4) Export & upscale wardrobe textures to 1K (crisp walnut wood at 24cm close-up inside closet!)
    upscale_jobs: List[Dict[str, Any]] = []

    def save_tex(tag: str, kind: str) -> str:
        arr = fbx._image_to_topdown_float(bpy.data.images["T_Wood_" + tag])
        if kind == "normal":
            arr = fbx._gl_normal_to_dx(arr)
        elif kind == "roughness":
            arr = arr[..., 0]
        else:
            arr = arr[..., :3]
        name = f"Textures/T_Wardrobe_{tag}.png"
        out_p = fbx.OUT_DIR / name
        fbx._save_topdown_png_via_blender(arr, out_p, is_color=(kind == "albedo"))
        upscale_jobs.append({
            "path": str(out_p),
            "w": 1024 if kind != "roughness" else 512,
            "h": 1024 if kind != "roughness" else 512,
            "mode": "L" if kind == "roughness" else "RGB",
            "sharpen": (kind == "albedo"),
        })
        return name

    normal = save_tex("Walnut_N", "normal")
    for wood in ("Walnut", "Worn"):
        maps = {
            "normal": normal,
            "albedo": save_tex(wood + "_BC", "albedo"),
            "roughness": save_tex(wood + "_R", "roughness"),
        }
        result["materials"]["M_Blender_Wardrobe_" + wood] = {
            "master": "arch",
            "maps": maps,
            "base_tint": [1.0, 1.0, 1.0],
            "tint_strength": 0.0,
            "normal_strength": 0.60,
            "roughness_mult": 0.96,
            "ao_strength": 0.0,
            "metallic": 0.0,
            "rim_intensity": 0.06,
            "rim_color": [0.014, 0.016, 0.018],
        }
    # Weathered dark walnut interior (readable wood grain inside closet, zero pitch-black void!)
    result["materials"]["M_Blender_Wardrobe_Inside"] = {
        **result["materials"]["M_Blender_Wardrobe_Walnut"],
        "base_tint": [0.46, 0.40, 0.36],
        "tint_strength": 1.0,
        "normal_strength": 0.65,
        "roughness_mult": 0.98,
        "rim_intensity": 0.04,
    }

    fbx._postprocess_upscale_textures(upscale_jobs)

    # 5) Exact interior camera & louver slit contract for gameplay-horror (BP_Wardrobe_1F)
    slat_centers_cm = [
        round((PIVOT_Z + LOUVER_Z0_LOCAL + (LOUVER_Z1_LOCAL - LOUVER_Z0_LOCAL) / LOUVER_COUNT * (i + 0.5)) * 100.0, 2)
        for i in range(LOUVER_COUNT)
    ]
    open_gap_centers_cm = [
        round(0.5 * (slat_centers_cm[i] + slat_centers_cm[i + 1]), 2)
        for i in range(len(slat_centers_cm) - 1)
    ]
    result["contracts"]["wardrobe"] = {
        "pivot": "floor_center_0_0_0",
        "front_normal_axis": "+X_ue",
        "body_mesh_id": "SM_Blender_Wardrobe_Body",
        "left_door_mesh_id": "SM_Blender_Wardrobe_Left",
        "right_door_mesh_id": "SM_Blender_Wardrobe_Right",
        "keep_doors_visible_when_hiding": True,
        "camera_origin_local_cm": CAMERA_ORIGIN_UE_CM,
        "camera_look_forward_axis": "+X_ue",
        "slit_eye_height_z_cm": SLIT_EYE_HEIGHT_RANGE_CM,
        "slit_full_z_range_cm": SLIT_FULL_Z_RANGE_CM,
        "slat_count": LOUVER_COUNT,
        "slat_pitch_cm": round(((LOUVER_Z1_LOCAL - LOUVER_Z0_LOCAL) / LOUVER_COUNT) * 100.0, 2),
        "slat_tilt_deg": LOUVER_TILT_DEG,
        "slat_clear_horizontal_gap_cm": round(
            ((LOUVER_Z1_LOCAL - LOUVER_Z0_LOCAL) / LOUVER_COUNT
             - (LOUVER_SLAT_DEPTH * math.sin(math.radians(LOUVER_TILT_DEG))
                + LOUVER_SLAT_THICK * math.cos(math.radians(LOUVER_TILT_DEG)))) * 100.0,
            2,
        ),
        "slat_centers_z_cm": slat_centers_cm,
        "open_gap_centers_z_cm": open_gap_centers_cm,
        "interior_cavity_min_cm": INTERIOR_CAVITY_MIN_CM,
        "interior_cavity_max_cm": INTERIOR_CAVITY_MAX_CM,
        "door_inner_face_x_cm": 30.25,
        "hanging_rod_local_cm": [-2.0, 0.0, 178.0],
        "recommended_look_clamp_deg": RECOMMENDED_LOOK_CLAMP_DEG,
        "raycast_verification": verify_stats,
    }

    (fbx.OUT_DIR / "wardrobe.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[MANIFEST] Wrote {fbx.OUT_DIR / 'wardrobe.json'}")

    _render_wardrobe_verification(result)
    print("EXPORT_BLENDER_WARDROBE_OK")


if __name__ == "__main__":
    export()

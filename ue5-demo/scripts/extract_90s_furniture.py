#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Headless Blender 4.5.17 extractor for purchased 1999 Chinese nostalgic furniture packs
(E:\\UE_Builds\\_FurnitureRaw\\{01,05,06}\\*.blend) -> UE 5.9 Nanite-ready FBX + 1K/2K textures + manifest.

Run:
  F:\\Blender\\blender-4.5.17-windows-x64\\blender.exe -b --factory-startup -P d:\\scare_game\\ue5-demo\\scripts\\extract_90s_furniture.py
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import bpy
from mathutils import Matrix, Vector

RAW_ROOT = Path(os.environ.get("FURNITURE_RAW_DIR", r"E:\UE_Builds\_FurnitureRaw"))
UE5_DEMO_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = UE5_DEMO_DIR / "RawAssets" / "Props_90s_CN"
TEX_DIR = OUT_DIR / "Textures"
MANIFEST_PATH = OUT_DIR / "furniture_90s_manifest.json"


SPECS = [
    {
        "id": "SM_CN90s_CabinetTVSet",
        "pack": "01",
        "blend": "01.blend",
        "match_prefix": "Obj3d66-1193827",
        "max_z": 1.58,
        "target_height_m": 1.44,
        "wall_mount": False,
        "max_polys": 90000,
        "max_tex": 2048,
        "role": "1999 wooden 3-door sideboard cabinet + B&W CRT TV + green thermos + alarm clock",
    },
    {
        "id": "SM_CN90s_SewingMachine",
        "pack": "01",
        "blend": "01.blend",
        "match_prefix": "Obj3d66-1241162",
        "target_height_m": 0.96,
        "wall_mount": False,
        "max_polys": 65000,
        "max_tex": 1024,
        "role": "1999 vintage Butterfly treadle sewing machine",
    },
    {
        "id": "SM_CN90s_WashbasinStand",
        "pack": "01",
        "blend": "01.blend",
        "match_prefix": "arch68",
        "target_height_m": 1.56,
        "wall_mount": False,
        "max_polys": 45000,
        "max_tex": 1024,
        "role": "1999 bamboo/wood washstand with red-floral enamel washbasin",
    },
    {
        "id": "SM_CN90s_PhotoFrames",
        "pack": "01",
        "blend": "01.blend",
        "match_prefix": "Obj3d66-1187621",
        "target_height_m": 0.74,
        "wall_mount": True,
        "max_polys": 5000,
        "max_tex": 2048,
        "role": "1999 trio of framed vintage B&W family & group photographs",
    },
    {
        "id": "SM_CN90s_WallIronFan",
        "pack": "01",
        "blend": "01.blend",
        "match_prefix": "_",
        "target_height_m": 0.62,
        "wall_mount": True,
        "max_polys": 45000,
        "max_tex": 1024,
        "role": "1999 wall-mounted iron wire-cage electric fan",
    },
    {
        "id": "SM_CN90s_RetroFridge",
        "pack": "05",
        "blend": "05.blend",
        "match_prefix": "yingli",
        "max_x": -0.02,
        "target_height_m": 1.48,
        "wall_mount": False,
        "max_polys": 30000,
        "max_tex": 2048,
        "role": "1999 olive-green refrigerator with upside-down Fu & vintage posters + rice cooker",
    },
    {
        "id": "SM_CN90s_RedPayphone",
        "pack": "06",
        "blend": "06.blend",
        "match_prefix": "obj_97",
        "target_height_m": 0.54,
        "wall_mount": True,
        "max_polys": 20000,
        "max_tex": 1024,
        "role": "1999 wall-mounted red rotary public payphone",
    },
]


def safe_name(raw: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_]+", "_", raw).strip("_")
    return cleaned[:44] or "Slot"


def world_bbox(obj: bpy.types.Object) -> Tuple[Vector, Vector]:
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx


def resolve_image_file(img: bpy.types.Image, blend_dir: Path) -> Optional[Path]:
    if img is None:
        return None
    fp = (img.filepath or "").strip()
    candidates: List[Path] = []
    if fp:
        rel = fp[2:] if fp.startswith("//") else fp
        rel = rel.replace("\\", os.sep).replace("/", os.sep)
        p = Path(rel)
        if p.is_absolute():
            candidates.append(p)
        else:
            candidates.append(blend_dir / rel)
        candidates.append(blend_dir / "maps" / Path(rel).name)
        candidates.append(blend_dir / "C4D" / "tex" / Path(rel).name)
    for c in candidates:
        if c.is_file():
            return c
    # Try matching basename inside blend_dir
    if fp:
        bn = Path(fp.replace("\\", "/")).name
        for found in blend_dir.rglob(bn):
            if found.is_file():
                return found
    return None


def find_material_diffuse(mat: Optional[bpy.types.Material], blend_dir: Path) -> Tuple[Optional[Path], List[float], float]:
    base_rgb = [0.42, 0.38, 0.33]
    roughness = 0.72
    if mat is None:
        return None, base_rgb, roughness
    if not mat.use_nodes or mat.node_tree is None:
        c = mat.diffuse_color
        return None, [round(float(c[0]), 3), round(float(c[1]), 3), round(float(c[2]), 3)], roughness

    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is not None:
        bc_in = bsdf.inputs.get("Base Color")
        if bc_in is not None:
            if not bc_in.is_linked:
                val = bc_in.default_value
                base_rgb = [round(float(val[0]), 3), round(float(val[1]), 3), round(float(val[2]), 3)]
            else:
                # Walk upstream to find first TEX_IMAGE
                visited = set()
                stack = [bc_in.links[0].from_node]
                while stack:
                    cur = stack.pop()
                    if cur in visited:
                        continue
                    visited.add(cur)
                    if cur.type == "TEX_IMAGE" and cur.image:
                        resolved = resolve_image_file(cur.image, blend_dir)
                        if resolved:
                            return resolved, base_rgb, roughness
                    for inp in cur.inputs:
                        for lk in inp.links:
                            stack.append(lk.from_node)
        r_in = bsdf.inputs.get("Roughness")
        if r_in is not None and not r_in.is_linked:
            roughness = round(max(0.15, min(0.95, float(r_in.default_value))), 3)

    # Fallback: pick a Diffuse/Diff texture node if any exist in the tree
    tex_nodes = [n for n in nt.nodes if n.type == "TEX_IMAGE" and n.image]
    for tn in tex_nodes:
        low = (tn.image.filepath or tn.image.name or "").lower()
        if any(k in low for k in ("bump", "norm", "nrm", "gloss", "refl", "alpha", "opac", "rough")):
            continue
        resolved = resolve_image_file(tn.image, blend_dir)
        if resolved:
            return resolved, base_rgb, roughness
    return None, base_rgb, roughness


def export_texture_clean(src_path: Path, prefix: str, max_dim: int) -> str:
    TEX_DIR.mkdir(parents=True, exist_ok=True)
    h = hashlib.sha1(str(src_path).encode("utf-8")).hexdigest()[:8]
    dst_name = f"T_{prefix}_{h}.png"
    dst_path = TEX_DIR / dst_name
    if dst_path.is_file() and dst_path.stat().st_size > 1024:
        return dst_name

    # Load & resize inside Blender image API (zero external PIL needed inside Blender Python!)
    img = bpy.data.images.load(str(src_path), check_existing=False)
    try:
        w, h_px = int(img.size[0]), int(img.size[1])
        if w <= 0 or h_px <= 0:
            shutil.copy2(src_path, dst_path)
            return dst_name
        scale = min(1.0, float(max_dim) / float(max(w, h_px)))
        if scale < 0.999:
            nw = max(64, int(round(w * scale)))
            nh = max(64, int(round(h_px * scale)))
            img.scale(nw, nh)
        img.filepath_raw = str(dst_path)
        img.file_format = "PNG"
        img.save()
    finally:
        bpy.data.images.remove(img, do_unlink=True)
    return dst_name


def extract_one(spec: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    asset_id = spec["id"]
    blend_dir = RAW_ROOT / spec["pack"]
    blend_path = blend_dir / spec["blend"]
    if not blend_path.is_file():
        print(f"[SKIP] Missing {blend_path}")
        return None

    bpy.ops.wm.open_mainfile(filepath=str(blend_path))

    # Select target mesh objects
    selected: List[bpy.types.Object] = []
    pref = spec["match_prefix"]
    for obj in bpy.data.objects:
        if obj.type != "MESH" or obj.data is None or len(obj.data.polygons) == 0:
            continue
        if not obj.name.startswith(pref):
            continue
        mn, mx = world_bbox(obj)
        c = (mn + mx) * 0.5
        if "max_z" in spec and c.z > float(spec["max_z"]):
            continue
        if "min_z" in spec and c.z < float(spec["min_z"]):
            continue
        if "max_x" in spec and c.x > float(spec["max_x"]):
            continue
        if "min_x" in spec and c.x < float(spec["min_x"]):
            continue
        selected.append(obj)

    if not selected:
        print(f"[WARN] No meshes matched for {asset_id}")
        return None

    # Delete everything else cleanly
    sel_set = set(selected)
    for obj in list(bpy.data.objects):
        if obj not in sel_set:
            bpy.data.objects.remove(obj, do_unlink=True)

    # Ensure all selected objects are linked to active view_layer, selectable & visible
    vl = bpy.context.view_layer
    col = bpy.context.scene.collection
    for obj in selected:
        if obj.name not in col.objects:
            col.objects.link(obj)
        obj.hide_viewport = False
        obj.hide_set(False)
        obj.hide_select = False

    # Clear parent keeping world transform & convert instances to unique data
    bpy.ops.object.select_all(action="DESELECT")
    for obj in selected:
        obj.select_set(True)
    vl.objects.active = selected[0]
    bpy.ops.object.make_single_user(object=True, obdata=True, material=False)
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Join into a single clean StaticMesh
    if len(selected) > 1:
        bpy.ops.object.join()
    mesh_obj = vl.objects.active
    mesh_obj.name = asset_id

    # Normalize material slot names & export clean diffuse textures
    slot_infos: List[Dict[str, Any]] = []
    used_slot_names: Dict[str, int] = {}
    for idx, slot in enumerate(mesh_obj.material_slots):
        orig_mat = slot.material
        diff_path, base_rgb, rough = find_material_diffuse(orig_mat, blend_dir)
        raw_slot = f"M_{asset_id}_{idx:02d}"
        if orig_mat is not None and orig_mat.name:
            raw_slot = f"M_{safe_name(asset_id)}_{idx:02d}"
        cnt = used_slot_names.get(raw_slot, 0)
        used_slot_names[raw_slot] = cnt + 1
        slot_name = raw_slot if cnt == 0 else f"{raw_slot}_{cnt}"

        tex_rel = ""
        if diff_path is not None:
            tex_file = export_texture_clean(diff_path, f"{asset_id}_{idx:02d}", int(spec.get("max_tex", 1024)))
            tex_rel = f"Textures/{tex_file}"

        # Replace with a clean renamed material so FBX material slot names match 100% deterministically
        clean_mat = bpy.data.materials.new(name=slot_name)
        clean_mat.use_nodes = True
        bsdf = clean_mat.node_tree.nodes.get("Principled BSDF")
        if bsdf is not None:
            bsdf.inputs["Base Color"].default_value = (base_rgb[0], base_rgb[1], base_rgb[2], 1.0)
            bsdf.inputs["Roughness"].default_value = rough
        slot.material = clean_mat
        slot_infos.append({
            "index": idx,
            "slot_name": slot_name,
            "diffuse_tex": tex_rel,
            "base_color_rgb": base_rgb,
            "roughness": rough,
        })

    # Compute world bounds, scale to exact real-world target height, center X/Y and ground Z=0 (or center Z for wall mounts)
    mn, mx = world_bbox(mesh_obj)
    sz = mx - mn
    cur_h = max(0.001, float(sz.z))
    scale_f = float(spec["target_height_m"]) / cur_h
    center_x = (mn.x + mx.x) * 0.5
    center_y = (mn.y + mx.y) * 0.5
    anchor_z = ((mn.z + mx.z) * 0.5) if spec.get("wall_mount") else mn.z

    # Bake translation + uniform scale directly into vertices
    xform = Matrix.Scale(scale_f, 4) @ Matrix.Translation(Vector((-center_x, -center_y, -anchor_z)))
    mesh_obj.data.transform(xform)
    mesh_obj.matrix_world = Matrix.Identity(4)
    mesh_obj.data.update()

    # Optional gentle decimate ONLY if excessive cinema polycount (> max_polys)
    poly_before = len(mesh_obj.data.polygons)
    max_polys = int(spec.get("max_polys", 60000))
    if poly_before > max_polys:
        ratio = max(0.10, min(0.95, float(max_polys) / float(poly_before)))
        mod = mesh_obj.modifiers.new(name="DecimateUE5", type="DECIMATE")
        mod.ratio = ratio
        bpy.ops.object.modifier_apply(modifier=mod.name)

    # Triangulate cleanly for deterministic UE5 Nanite import
    tri_mod = mesh_obj.modifiers.new(name="TriangulateUE5", type="TRIANGULATE")
    tri_mod.quad_method = "BEAUTY"
    bpy.ops.object.modifier_apply(modifier=tri_mod.name)

    mn2, mx2 = world_bbox(mesh_obj)
    sz2 = mx2 - mn2
    tris = len(mesh_obj.data.polygons)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    fbx_path = OUT_DIR / f"{asset_id}.fbx"
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    vl.objects.active = mesh_obj

    bpy.ops.export_scene.fbx(
        filepath=str(fbx_path),
        use_selection=True,
        object_types={"MESH"},
        use_mesh_modifiers=True,
        mesh_smooth_type="FACE",
        add_leaf_bones=False,
        bake_anim=False,
        path_mode="AUTO",
        axis_forward="-Y",
        axis_up="Z",
        apply_scale_options="FBX_SCALE_ALL",
    )

    print(
        f"[OK] {asset_id}: tris={tris} (from {poly_before}), "
        f"size_cm=({sz2.x*100:.1f}, {sz2.y*100:.1f}, {sz2.z*100:.1f}), "
        f"slots={len(slot_infos)}, textured={sum(1 for s in slot_infos if s['diffuse_tex'])}"
    )
    return {
        "id": asset_id,
        "fbx": f"{asset_id}.fbx",
        "role": spec["role"],
        "wall_mount": bool(spec.get("wall_mount", False)),
        "tris": tris,
        "size_cm": [round(sz2.x * 100.0, 1), round(sz2.y * 100.0, 1), round(sz2.z * 100.0, 1)],
        "min_cm": [round(mn2.x * 100.0, 1), round(mn2.y * 100.0, 1), round(mn2.z * 100.0, 1)],
        "max_cm": [round(mx2.x * 100.0, 1), round(mx2.y * 100.0, 1), round(mx2.z * 100.0, 1)],
        "materials": slot_infos,
    }


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    TEX_DIR.mkdir(parents=True, exist_ok=True)
    items = []
    for spec in SPECS:
        res = extract_one(spec)
        if res is not None:
            items.append(res)
    manifest = {
        "schemaVersion": 1,
        "source": str(RAW_ROOT),
        "count": len(items),
        "props": items,
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[EXTRACT_90S_OK] Exported {len(items)}/{len(SPECS)} hero 1999 furniture assets -> {MANIFEST_PATH}")


if __name__ == "__main__":
    main()

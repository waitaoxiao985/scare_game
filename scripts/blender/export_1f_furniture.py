"""Split and normalize the 3d66 antique Chinese furniture FBX into 10 runtime GLBs.

Usage (Blender 4.5 headless — runs export, Pillow 512px JPEG compression, verification & catalog render):
    F:\\Blender\\blender-4.5.17-windows-x64\\blender.exe -b --factory-startup -P scripts/blender/export_1f_furniture.py

Optional standalone texture compression pass (system Python with Pillow):
    python scripts/blender/export_1f_furniture.py --shrink
"""

import io
import json
import math
import os
import struct
import subprocess
import sys

FBX_PATH = r"D:\scare_game\models\furniture_raw\3d66.com_JJI54559219892.fbx"
OUT_DIR = r"D:\scare_game\public\models"
CATALOG_IMG = os.environ.get(
    "FURN_CATALOG_OUT",
    r"C:\Users\小外套\.gemini\antigravity\brain\7a69b4c8-ce16-494b-94dc-7e041f89438a\furniture_catalog.png",
)

# 10 furniture asset definitions:
# - key: output filename stem (public/models/<key>.glb)
# - prefixes: FBX mesh name UUID prefixes belonging to this rigid unit
# - angle_primary_only: compute min-area yaw on prefixes[0] only (avoids ajar doors/drawers skewing yaw)
# - flip_180: add +180 deg around Z after min-area alignment so the front faces Blender -Y (glTF +Z)
# - scale_axis: 'x' (width) or 'z' (Blender height = glTF Y)
# - target_size: target dimension in meters along scale_axis (uniform scaling)
# - decimate_prefix: optional prefix of sub-mesh to lightly decimate, and target ratio
# - roughness: Principled BSDF roughness override (FBX imports wood with metallic=1.0 bug)
ASSETS = [
    {
        "key": "furn_luohan_bed",
        "label": "Luohan Bed",
        "prefixes": ["7dbfe9c0"],
        "angle_primary_only": True,
        "flip_180": False,
        "scale_axis": "x",
        "target_size": 1.90,
        "decimate": None,
        "roughness": 0.62,
    },
    {
        "key": "furn_console_table",
        "label": "Console Table",
        "prefixes": ["c5440b18"],
        "angle_primary_only": True,
        "flip_180": False,
        "scale_axis": "z",
        "target_size": 0.80,
        "decimate": ("c5440b18", 0.34),
        "roughness": 0.60,
    },
    {
        "key": "furn_desk",
        "label": "Desk",
        "prefixes": [
            "886e5b29",
            "681821c3",
            "6db44c87",
            "8979cf81",
            "30fd8e68",
            "89dee971",
            "cba21299",
        ],
        "angle_primary_only": True,
        "flip_180": True,
        "scale_axis": "z",
        "target_size": 0.785,
        "decimate": None,
        "roughness": 0.62,
    },
    {
        "key": "furn_shelf_cabinet",
        "label": "Shelf Cabinet",
        "prefixes": [
            "7f7d9b71",
            "d6327bd1",
            "60d082c9",
            "2a1de62f",
            "7aa2a51f",
        ],
        "angle_primary_only": True,
        "flip_180": True,
        "scale_axis": "z",
        "target_size": 2.10,
        "decimate": ("7f7d9b71", 0.28),
        "roughness": 0.62,
    },
    {
        "key": "furn_armchair",
        "label": "Armchair",
        "prefixes": ["2394aa05"],
        "angle_primary_only": True,
        "flip_180": False,
        "scale_axis": "z",
        "target_size": 1.08,
        "decimate": None,
        "roughness": 0.60,
    },
    {
        "key": "furn_tea_table",
        "label": "Tea Table",
        "prefixes": ["40c6ad94"],
        "angle_primary_only": True,
        "flip_180": False,
        "scale_axis": "x",
        "target_size": 0.72,
        "decimate": None,
        "roughness": 0.62,
    },
    {
        "key": "furn_stool",
        "label": "Stool",
        "prefixes": ["7b46ef47"],
        "angle_primary_only": True,
        "flip_180": False,
        "scale_axis": "z",
        "target_size": 0.45,
        "decimate": None,
        "roughness": 0.64,
    },
    {
        "key": "furn_screen",
        "label": "Folding Screen",
        "prefixes": ["6967a9e4", "aa3a68bc"],
        "angle_primary_only": False,
        "flip_180": False,
        "scale_axis": "z",
        "target_size": 1.92,
        "decimate": None,
        "roughness": 0.48,
    },
    {
        "key": "furn_rug",
        "label": "Folk Rug",
        "prefixes": ["7086b3e8"],
        "angle_primary_only": True,
        "flip_180": False,
        "scale_axis": "x",
        "target_size": 2.20,
        "decimate": None,
        "roughness": 0.92,
    },
    {
        "key": "furn_lantern",
        "label": "Hanging Lantern",
        "prefixes": ["ab145a42"],
        "angle_primary_only": True,
        "flip_180": False,
        "scale_axis": "x",
        "target_size": 0.55,
        "decimate": ("ab145a42", 0.39),
        "roughness": 0.62,
    },
]


# ---------------------------------------------------------------------------
# System Python pass: Pillow 512px JPEG compression for exported GLBs
# ---------------------------------------------------------------------------

def _load_glb(path):
    with open(path, "rb") as f:
        data = f.read()
    magic, _version, total = struct.unpack("<III", data[:12])
    if magic != 0x46546C67:
        raise RuntimeError(f"Not a GLB: {path}")
    pos = 12
    js = None
    bin_chunk = None
    while pos < total:
        clen, ctype = struct.unpack("<II", data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + clen]
        if ctype == 0x4E4F534A:
            js = json.loads(body.decode("utf-8"))
        elif ctype == 0x004E4942:
            bin_chunk = body
        pos += 8 + clen + ((4 - clen % 4) % 4)
    if js is None or bin_chunk is None:
        raise RuntimeError(f"Corrupt GLB (missing JSON/BIN): {path}")
    return js, bin_chunk


def _save_glb(path, js, bin_chunk):
    js_bytes = json.dumps(js, separators=(",", ":")).encode("utf-8")
    js_bytes += b" " * ((4 - len(js_bytes) % 4) % 4)
    if len(bin_chunk) % 4:
        bin_chunk = bytes(bin_chunk) + b"\x00" * (4 - len(bin_chunk) % 4)
    glb = bytearray()
    glb += struct.pack("<III", 0x46546C67, 2, 0)
    glb += struct.pack("<II", len(js_bytes), 0x4E4F534A) + js_bytes
    glb += struct.pack("<II", len(bin_chunk), 0x004E4942) + bytes(bin_chunk)
    struct.pack_into("<I", glb, 8, len(glb))
    with open(path, "wb") as f:
        f.write(glb)
    return len(glb)


def shrink_all_glbs(target_size=512, colour_quality=80, normal_quality=84):
    from PIL import Image

    total_bytes = 0
    print("\n=== TEXTURE COMPRESSION (Pillow 512px JPEG) ===")
    for cfg in ASSETS:
        path = os.path.join(OUT_DIR, f"{cfg['key']}.glb")
        js, bin_chunk = _load_glb(path)
        view_to_image = {
            img["bufferView"]: i
            for i, img in enumerate(js.get("images", []))
            if "bufferView" in img
        }
        normal_imgs = set()
        for mat in js.get("materials", []):
            nt = mat.get("normalTexture")
            if nt and "index" in nt:
                tex = js["textures"][nt["index"]]
                normal_imgs.add(tex.get("source"))

        new_bin = bytearray()
        for idx, bv in enumerate(js["bufferViews"]):
            start = bv.get("byteOffset", 0)
            blob = bytes(bin_chunk[start:start + bv["byteLength"]])
            if idx in view_to_image:
                img_idx = view_to_image[idx]
                img_meta = js["images"][img_idx]
                is_normal = img_idx in normal_imgs
                with Image.open(io.BytesIO(blob)) as im:
                    w, h = im.size
                    rgb = im.convert("RGB")
                    if w > target_size or h > target_size:
                        rgb = rgb.resize((target_size, target_size), Image.LANCZOS)
                    out = io.BytesIO()
                    q = normal_quality if is_normal else colour_quality
                    rgb.save(
                        out,
                        format="JPEG",
                        quality=q,
                        optimize=True,
                        progressive=False,
                    )
                    blob = out.getvalue()
                    img_meta["mimeType"] = "image/jpeg"
            pad = (4 - len(new_bin) % 4) % 4
            if pad:
                new_bin += b"\x00" * pad
            bv["byteOffset"] = len(new_bin)
            bv["byteLength"] = len(blob)
            new_bin += blob

        js["buffers"][0]["byteLength"] = len(new_bin)
        size = _save_glb(path, js, new_bin)
        total_bytes += size
        print(
            f"  {cfg['key']:20s} | imgs={len(js.get('images', []))} "
            f"| mats={len(js.get('materials', []))} | {size / 1024.0:6.1f} KB"
        )
    print(f"TOTAL 10 GLBs: {total_bytes / 1024.0:.1f} KB ({total_bytes / 1048576.0:.2f} MB)")


# ---------------------------------------------------------------------------
# Blender pass: import FBX, normalize, decimate, export GLBs, render catalog
# ---------------------------------------------------------------------------

def _min_area_angle(pts_2d):
    """Exact minimum-area bounding box yaw (deg around Z) so widest axis aligns with +X."""
    pts = sorted(set((round(x, 5), round(y, 5)) for x, y in pts_2d))
    if len(pts) < 3:
        return 0.0

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower = []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    upper = []
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    hull = lower[:-1] + upper[:-1]

    best_area = 1e18
    best_deg = 0.0
    for i in range(len(hull)):
        x1, y1 = hull[i]
        x2, y2 = hull[(i + 1) % len(hull)]
        ang = -math.atan2(y2 - y1, x2 - x1)
        c, s = math.cos(ang), math.sin(ang)
        xs = [c * x - s * y for x, y in hull]
        ys = [s * x + c * y for x, y in hull]
        dx = max(xs) - min(xs)
        dy = max(ys) - min(ys)
        area = dx * dy
        if area < best_area:
            best_area = area
            ang2 = ang + math.pi / 2.0 if dx < dy else ang
            best_deg = ((math.degrees(ang2) + 180.0) % 360.0) - 180.0
    return best_deg


def _fix_materials(obj, roughness):
    for mat in obj.data.materials:
        if not mat or not mat.use_nodes:
            continue
        if hasattr(mat, "blend_method"):
            mat.blend_method = "OPAQUE"
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf:
            bsdf.inputs["Metallic"].default_value = 0.0
            # Silk lantern panels (da14bb4e) are slightly more matte than carved wood frame
            if mat.name.startswith("da14bb4e"):
                bsdf.inputs["Roughness"].default_value = 0.80
            else:
                bsdf.inputs["Roughness"].default_value = roughness
            bsdf.inputs["Alpha"].default_value = 1.0
        for n in mat.node_tree.nodes:
            if n.type == "NORMAL_MAP":
                n.inputs["Strength"].default_value = 0.85


def _decimate_obj(bpy, obj, ratio):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    mod = obj.modifiers.new(name="Decimate", type="DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    mod.delimit = {"MATERIAL"}
    bpy.ops.object.modifier_apply(modifier=mod.name)


def run_blender_pipeline():
    import bpy
    from mathutils import Matrix, Vector

    os.makedirs(OUT_DIR, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=FBX_PATH)

    def find_obj(prefix):
        for o in bpy.data.objects:
            if o.type == "MESH" and o.name.startswith(prefix):
                return o
        raise RuntimeError(f"Missing FBX mesh with prefix {prefix}")

    print("\n=== EXPORTING 10 NORMALIZED FURNITURE GLBs ===")
    for cfg in ASSETS:
        objs = [find_obj(p) for p in cfg["prefixes"]]

        # 1. Compute exact baked yaw angle in world XY
        ang_objs = [objs[0]] if cfg["angle_primary_only"] else objs
        pts = []
        for o in ang_objs:
            mw = o.matrix_world
            for v in o.data.vertices:
                w = mw @ v.co
                pts.append((w.x, w.y))
        yaw_deg = _min_area_angle(pts)
        if cfg["flip_180"]:
            yaw_deg = ((yaw_deg + 360.0) % 360.0) - 180.0
        rz = Matrix.Rotation(math.radians(yaw_deg), 4, "Z")

        # 2. Compute rigid-unit world bounding box after yaw alignment
        all_w = []
        for o in objs:
            m = rz @ o.matrix_world
            for v in o.data.vertices:
                all_w.append(m @ v.co)
        min_x = min(v.x for v in all_w)
        max_x = max(v.x for v in all_w)
        min_y = min(v.y for v in all_w)
        max_y = max(v.y for v in all_w)
        min_z = min(v.z for v in all_w)
        max_z = max(v.z for v in all_w)

        cx = (min_x + max_x) * 0.5
        cy = (min_y + max_y) * 0.5
        raw_dx = max_x - min_x
        raw_dz = max_z - min_z
        denom = raw_dx if cfg["scale_axis"] == "x" else raw_dz
        scale = cfg["target_size"] / denom

        # 3. Duplicate sub-meshes into a clean rigid unit, bake transform & normalize UV layer name
        clones = []
        for o in objs:
            co = o.copy()
            co.data = o.data.copy()
            bpy.context.scene.collection.objects.link(co)
            if co.data.uv_layers:
                co.data.uv_layers[0].name = "UVMap"
            m = rz @ o.matrix_world
            co.matrix_world = Matrix.Identity(4)
            for v in co.data.vertices:
                w = m @ v.co
                v.co = Vector((
                    (w.x - cx) * scale,
                    (w.y - cy) * scale,
                    (w.z - min_z) * scale,
                ))
            co.data.update()

            # Optional light decimation on target sub-mesh
            if cfg["decimate"] and o.name.startswith(cfg["decimate"][0]):
                _decimate_obj(bpy, co, cfg["decimate"][1])

            _fix_materials(co, cfg["roughness"])
            clones.append(co)

        # 4. Join multi-mesh rigid unit into one clean grounded mesh
        bpy.ops.object.select_all(action="DESELECT")
        for co in clones:
            co.select_set(True)
        bpy.context.view_layer.objects.active = clones[0]
        if len(clones) > 1:
            bpy.ops.object.join()
        merged = bpy.context.view_layer.objects.active
        merged.name = cfg["key"]
        merged.data.name = cfg["key"]
        merged.location = (0.0, 0.0, 0.0)
        merged.rotation_euler = (0.0, 0.0, 0.0)
        merged.scale = (1.0, 1.0, 1.0)

        # Re-ground minZ=0 & center X/Y after decimation (in case decimation shifted a boundary vertex)
        xs = [v.co.x for v in merged.data.vertices]
        ys = [v.co.y for v in merged.data.vertices]
        zs = [v.co.z for v in merged.data.vertices]
        dx_fix = (min(xs) + max(xs)) * 0.5
        dy_fix = (min(ys) + max(ys)) * 0.5
        dz_fix = min(zs)
        for v in merged.data.vertices:
            v.co.x -= dx_fix
            v.co.y -= dy_fix
            v.co.z -= dz_fix
        merged.data.update()

        # 5. Export only the merged object as GLB (Y-up glTF)
        out_glb = os.path.join(OUT_DIR, f"{cfg['key']}.glb")
        bpy.ops.object.select_all(action="DESELECT")
        merged.select_set(True)
        bpy.context.view_layer.objects.active = merged
        bpy.ops.export_scene.gltf(
            filepath=out_glb,
            export_format="GLB",
            use_selection=True,
            export_yup=True,
            export_apply=True,
            export_texcoords=True,
            export_normals=True,
            export_materials="EXPORT",
        )

        # Clean up temporary clone
        mesh_data = merged.data
        bpy.data.objects.remove(merged, do_unlink=True)
        bpy.data.meshes.remove(mesh_data, do_unlink=True)

    # 6. Run Pillow 512px JPEG compression pass via system Python
    proc = subprocess.run(
        ["python", os.path.abspath(__file__), "--shrink"],
        check=True,
        capture_output=True,
        text=True,
    )
    print(proc.stdout.strip())
    if proc.stderr.strip():
        print(proc.stderr.strip())

    # 7. Re-import all 10 final compressed GLBs to verify exact Three.js dimensions,
    #    tri counts, file sizes, and render the contact-sheet catalog image!
    verify_and_render_catalog(bpy)


def verify_and_render_catalog(bpy):
    from mathutils import Vector

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    print("\n=== FINAL EXPORTED GLB VERIFICATION (Three.js Y-up coords: W=X, H=Y, D=Z) ===")
    loaded_groups = []

    for idx, cfg in enumerate(ASSETS):
        path = os.path.join(OUT_DIR, f"{cfg['key']}.glb")
        before_objs = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=path)
        new_objs = [o for o in bpy.data.objects if o not in before_objs and o.type == "MESH"]

        all_w = []
        tris = 0
        for o in new_objs:
            mw = o.matrix_world
            for v in o.data.vertices:
                all_w.append(mw @ v.co)
            tris += sum(len(p.vertices) - 2 for p in o.data.polygons)

        # In Blender Z-up after glTF import: X=Three.js X, Z=Three.js Y, -Y=Three.js Z
        min_x = min(v.x for v in all_w)
        max_x = max(v.x for v in all_w)
        min_y = min(v.y for v in all_w)
        max_y = max(v.y for v in all_w)
        min_z = min(v.z for v in all_w)
        max_z = max(v.z for v in all_w)

        w_x = max_x - min_x
        h_y = max_z - min_z
        d_z = max_y - min_y
        kb = os.path.getsize(path) / 1024.0

        # Also check desk flat desktop Y
        extra = ""
        if cfg["key"] == "furn_desk":
            top_zs = []
            for o in new_objs:
                mw = o.matrix_world
                for p in o.data.polygons:
                    if p.normal.z > 0.95:
                        c = mw @ p.center
                        if c.z > 0.65:
                            top_zs.append((round(c.z, 4), p.area))
            by_z = {}
            for z, a in top_zs:
                by_z[z] = by_z.get(z, 0.0) + a
            best_z = max(by_z.items(), key=lambda kv: kv[1])[0]
            extra = f" | flat_desktop_Y={best_z:.3f}m"

        print(
            f"  {idx+1:2d}. {cfg['key']:20s} | "
            f"{w_x:.3f} x {h_y:.3f} x {d_z:.3f} m | "
            f"minY={min_z:+.4f} cx={(min_x+max_x)/2:+.4f} cz={-(min_y+max_y)/2:+.4f} | "
            f"tris={tris:5d} | {kb:6.1f} KB{extra}"
        )
        loaded_groups.append((cfg, new_objs, w_x, h_y, d_z))

    # Arrange all 10 GLBs side-by-side in 2 clean rows of 5 on a studio floor (real human scale!)
    # Row 0 (back/top, Y=+1.6, Z=0): 1..5 (luohan_bed, console_table, desk, shelf_cabinet, armchair)
    # Row 1 (front/bottom, Y=-1.6, Z=0): 6..10 (tea_table, stool, screen, rug, lantern)
    # Wait: even clearer for a contact-sheet catalog — 2 elevated shelves or 2 horizontal rows stacked in Z
    # so front row NEVER occludes back row, with a crisp studio backdrop and 3/4-front angle!
    x_positions_row0 = [-4.6, -2.1, 0.2, 2.0, 3.4]
    x_positions_row1 = [-4.0, -2.6, -1.0, 1.4, 3.4]

    for idx, (cfg, objs, w_x, h_y, d_z) in enumerate(loaded_groups):
        if idx < 5:
            tx = x_positions_row0[idx]
            tz = 2.65
        else:
            tx = x_positions_row1[idx - 5]
            tz = 0.0
        for o in objs:
            o.location.x += tx
            o.location.z += tz

    # Add subtle ground strips under each row so grounded minY=0 is visually unmistakable
    for rz_floor in (0.0, 2.65):
        bpy.ops.mesh.primitive_plane_add(size=1.0, location=(-0.5, 0.0, rz_floor - 0.002))
        plane = bpy.context.active_object
        plane.scale = (11.5, 2.5, 1.0)
        pmat = bpy.data.materials.new("StudioFloor")
        pmat.use_nodes = True
        pbsdf = pmat.node_tree.nodes["Principled BSDF"]
        pbsdf.inputs["Base Color"].default_value = (0.16, 0.15, 0.14, 1.0)
        pbsdf.inputs["Roughness"].default_value = 0.88
        plane.data.materials.append(pmat)

    # Studio lighting
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = 1920
    scene.render.resolution_y = 1080
    scene.view_settings.view_transform = "AgX"

    world = bpy.data.worlds.new("CatalogWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (0.12, 0.12, 0.13, 1.0)
    bg.inputs[1].default_value = 1.0

    for name, rot, energy, color in [
        ("KeySun", (math.radians(48), 0, math.radians(-28)), 3.2, (1.0, 0.96, 0.90)),
        ("FillSun", (math.radians(35), 0, math.radians(40)), 1.4, (0.85, 0.90, 1.0)),
        ("RimSun", (math.radians(60), 0, math.radians(170)), 1.2, (1.0, 0.92, 0.82)),
    ]:
        ld = bpy.data.lights.new(name, type="SUN")
        ld.energy = energy
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        lo.rotation_euler = rot
        scene.collection.objects.link(lo)

    cam_data = bpy.data.cameras.new("CatalogCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 11.4
    cam_obj = bpy.data.objects.new("CatalogCam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    # Camera in front (-Y looking +Y) elevated slightly (~20 deg) so rug, tabletops, and front faces all show clearly
    target = Vector((-0.55, 0.0, 2.25))
    cam_obj.location = Vector((-0.55, -14.0, 2.25 + 4.8))
    cam_obj.rotation_euler = (target - cam_obj.location).to_track_quat("-Z", "Y").to_euler()

    os.makedirs(os.path.dirname(CATALOG_IMG), exist_ok=True)
    scene.render.filepath = CATALOG_IMG
    bpy.ops.render.render(write_still=True)
    print(f"Saved catalog contact sheet: {CATALOG_IMG}")


if __name__ == "__main__":
    if "--shrink" in sys.argv:
        shrink_all_glbs()
    else:
        run_blender_pipeline()

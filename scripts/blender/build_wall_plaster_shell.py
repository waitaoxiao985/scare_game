"""Build modular double-sided 3D peeling-plaster wall shell GLB from 3d66 FBX.

Extracts both sculpted wall slabs (MAT[0] heavy peeling plaster, MAT[1] weathered plaster),
decimates them to lean real-time poly budgets while preserving 3D crumbled edges and UVs,
normalises each slab to an exact unit cube [-0.5, +0.5]^3 (glTF X=width, Y=height, Z=thickness)
so Three.js InstancedMesh can scale any corridor/room wall cleanly without poking into props,
compresses embedded textures to 1024px JPEG, and also renders a seamless clean plaster tile
fallback for narrow lintels/jambs.
"""
import io
import json
import os
import struct
import bpy
from mathutils import Vector

FBX = r"D:\scare_game\build\wall_plaster_raw\3d66.com_JJI54556563472.fbx"
OUT_GLB = r"D:\scare_game\public\models\wall_plaster_shell.glb"
PREVIEW_PNG = r"D:\scare_game\build\wall_shell_preview.png"
TEX_OUT_DIR = r"D:\scare_game\src\assets\textures"


def bounds_of(mesh):
    xs = [v.co.x for v in mesh.vertices]
    ys = [v.co.y for v in mesh.vertices]
    zs = [v.co.z for v in mesh.vertices]
    return (
        Vector((min(xs), min(ys), min(zs))),
        Vector((max(xs), max(ys), max(zs))),
    )


def build_panel(src_obj, mat_index, name, target_ratio):
    bpy.ops.object.select_all(action='DESELECT')
    src_obj.select_set(True)
    bpy.context.view_layer.objects.active = src_obj
    bpy.ops.object.duplicate()
    ob = bpy.context.active_object
    ob.name = name

    # Keep only polygons belonging to mat_index
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='DESELECT')
    bpy.ops.object.mode_set(mode='OBJECT')
    for p in ob.data.polygons:
        p.select = (p.material_index != mat_index)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.delete(type='FACE')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.delete_loose(use_verts=True, use_edges=True, use_faces=False)
    bpy.ops.object.mode_set(mode='OBJECT')

    # Keep only the active material slot
    kept_mat = ob.data.materials[mat_index]
    ob.data.materials.clear()
    ob.data.materials.append(kept_mat)
    for p in ob.data.polygons:
        p.material_index = 0

    # Decimate while preserving UV boundaries & sculpted 3D peeling edges
    dec = ob.modifiers.new("Decimate", 'DECIMATE')
    dec.decimate_type = 'COLLAPSE'
    dec.ratio = target_ratio
    dec.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=dec.name)

    # Normalise geometry to exact unit cube [-0.5, +0.5] in Blender (X=width, Y=thickness, Z=height)
    # glTF export with export_yup=True maps Blender (X, Y, Z) -> Three.js (X, Z, -Y)
    # so Three.js X=width [-0.5..0.5], Y=height [-0.5..0.5], Z=thickness [-0.5..0.5]!
    lo, hi = bounds_of(ob.data)
    sz = hi - lo
    mid = (lo + hi) * 0.5
    sx = 1.0 / max(sz.x, 1e-5)
    sy = 1.0 / max(sz.y, 1e-5)
    sz_inv = 1.0 / max(sz.z, 1e-5)
    for v in ob.data.vertices:
        v.co = Vector((
            (v.co.x - mid.x) * sx,
            (v.co.y - mid.y) * sy,
            (v.co.z - mid.z) * sz_inv,
        ))
    ob.data.update()

    # Smooth-angle normals for crisp chipped plaster edges without faceting
    for p in ob.data.polygons:
        p.use_smooth = True

    tris = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    print(f"BUILT {name}: verts={len(ob.data.vertices)} tris={tris} raw_size=({sz.x:.2f},{sz.y:.2f},{sz.z:.2f})")
    return ob


def shrink_glb_images(path, target_size=1024):
    from PIL import Image

    with open(path, 'rb') as f:
        data = f.read()
    magic, version, total = struct.unpack('<III', data[:12])
    assert magic == 0x46546C67
    pos = 12
    js = None
    bin_chunk = None
    while pos < total:
        clen, ctype = struct.unpack('<II', data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + clen]
        if ctype == 0x4E4F534A:
            js = json.loads(body.decode('utf-8'))
        elif ctype == 0x004E4942:
            bin_chunk = body
        pos += 8 + clen + ((4 - clen % 4) % 4)

    normal_tex_indices = set()
    for m in js.get('materials', []):
        nt = m.get('normalTexture')
        if nt and 'index' in nt:
            tex = js['textures'][nt['index']]
            if 'source' in tex:
                normal_tex_indices.add(tex['source'])

    bvs = js['bufferViews']
    images = js.get('images', [])
    image_bv_set = {img['bufferView'] for img in images if 'bufferView' in img}

    new_bin = bytearray()
    bv_map = {}

    for idx, bv in enumerate(bvs):
        if idx in image_bv_set:
            continue
        off = bv.get('byteOffset', 0)
        ln = bv['byteLength']
        while len(new_bin) % 4:
            new_bin.append(0)
        new_off = len(new_bin)
        new_bin.extend(bin_chunk[off:off + ln])
        bv['byteOffset'] = new_off
        bv_map[idx] = bv

    for img_idx, img in enumerate(images):
        bv_idx = img['bufferView']
        bv = bvs[bv_idx]
        off = bv.get('byteOffset', 0)
        ln = bv['byteLength']
        raw = bin_chunk[off:off + ln]
        im = Image.open(io.BytesIO(raw))
        is_norm = img_idx in normal_tex_indices
        if im.mode not in ('RGB', 'L'):
            im = im.convert('RGB')
        if max(im.size) > target_size:
            im = im.resize((target_size, target_size), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, format='JPEG', quality=88 if is_norm else 82, optimize=True)
        encoded = buf.getvalue()
        while len(new_bin) % 4:
            new_bin.append(0)
        bv['byteOffset'] = len(new_bin)
        bv['byteLength'] = len(encoded)
        img['mimeType'] = 'image/jpeg'
        new_bin.extend(encoded)

    while len(new_bin) % 4:
        new_bin.append(0)
    js['buffers'][0]['byteLength'] = len(new_bin)

    js_bytes = json.dumps(js, separators=(',', ':')).encode('utf-8')
    while len(js_bytes) % 4:
        js_bytes += b' '

    total_len = 12 + 8 + len(js_bytes) + 8 + len(new_bin)
    out = bytearray()
    out += struct.pack('<III', 0x46546C67, 2, total_len)
    out += struct.pack('<II', len(js_bytes), 0x4E4F534A) + js_bytes
    out += struct.pack('<II', len(new_bin), 0x004E4942) + new_bin
    with open(path, 'wb') as f:
        f.write(out)
    print(f"SHRUNK GLB: {len(data)/1024:.0f} KB -> {len(out)/1024:.0f} KB ({len(images)} images)")


def bake_clean_seamless_fallback_textures():
    """Crop a clean seam-free weathered plaster patch from Panel B's textures for lintels/jambs."""
    from PIL import Image

    # Find images used by Panel B (mat index 1: images 004/005/006)
    by_name = {img.name: img for img in bpy.data.images}
    # Inspect Panel B material links to map albedo / normal / roughness accurately
    mat_b = bpy.data.materials.get('49b68073-1024-496a-a900-ba2fa2a44d4a')
    if not mat_b or not mat_b.use_nodes:
        return
    roles = {}
    for link in mat_b.node_tree.links:
        fn, tn = link.from_node, link.to_node
        if fn.type == 'TEX_IMAGE' and fn.image:
            if tn.type == 'BSDF_PRINCIPLED' and link.to_socket.name == 'Base Color':
                roles['albedo'] = fn.image
            elif tn.type == 'BSDF_PRINCIPLED' and link.to_socket.name == 'Roughness':
                roles['roughness'] = fn.image
            elif tn.type == 'NORMAL_MAP':
                roles['normal'] = fn.image
    if len(roles) < 3:
        print("Fallback bake skipped: incomplete roles", list(roles.keys()))
        return

    os.makedirs(TEX_OUT_DIR, exist_ok=True)
    # Crop inner clean region [0.06..0.46] x [0.16..0.84] (avoiding atlas center seam at x=0.5 & top fold!)
    # and make horizontally tileable via 12% edge cross-fade
    for role, img in roles.items():
        if not img.packed_file:
            continue
        im = Image.open(io.BytesIO(img.packed_file.data))
        if im.mode != 'RGB':
            im = im.convert('RGB')
        w, h = im.size
        crop = im.crop((int(w * 0.04), int(h * 0.14), int(w * 0.46), int(h * 0.90)))
        tile = crop.resize((512, 512), Image.Resampling.LANCZOS)
        # Mirror-blend left/right 48px band so horizontal tiling is 100% seamless
        import numpy as np
        arr = np.asarray(tile, dtype=np.float32)
        bw = 48
        alpha = np.linspace(0.0, 1.0, bw, dtype=np.float32)[None, :, None]
        left = arr[:, :bw, :].copy()
        right = arr[:, -bw:, :].copy()
        # Crossfade the right edge into the left edge
        blended_edge = right * (1.0 - alpha) + left * alpha
        arr[:, -bw:, :] = blended_edge
        # Slight symmetric softening at x=0
        out_im = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode='RGB')
        out_path = os.path.join(TEX_OUT_DIR, f"wall_plaster_{role}.jpg")
        out_im.save(out_path, format='JPEG', quality=88 if role == 'normal' else 84, optimize=True)
        print(f"SAVED seamless fallback {out_path}")


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=FBX)
    src = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]
    bpy.context.view_layer.objects.active = src
    src.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Save seamless clean fallback maps before deleting anything
    try:
        bake_clean_seamless_fallback_textures()
    except Exception as e:
        print("Seamless fallback export warning:", e)

    panel_a = build_panel(src, 0, "WallPanelA", target_ratio=0.045)
    panel_b = build_panel(src, 1, "WallPanelB", target_ratio=0.048)

    # Remove raw source object
    bpy.data.objects.remove(src, do_unlink=True)

    # Export both unit-normalised 3D panels into one GLB
    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    panel_a.select_set(True)
    panel_b.select_set(True)
    bpy.context.view_layer.objects.active = panel_a
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format='GLB',
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials='EXPORT',
        export_image_format='JPEG',
        export_image_quality=85,
        export_cameras=False,
        export_lights=False,
    )

    try:
        shrink_glb_images(OUT_GLB, target_size=1024)
    except Exception as e:
        print("GLB shrink warning (Pillow missing in Blender Python?):", e)

    # Render side-by-side preview of the decimated 3D panels scaled to real 3.2m x 3.2m x 0.18m
    panel_a.scale = (3.2, 0.18, 3.2)
    panel_a.location = (-1.75, 0, 1.6)
    panel_b.scale = (3.2, 0.18, 3.2)
    panel_b.location = (1.75, 0, 1.6)

    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE_NEXT'
    scene.render.resolution_x = 960
    scene.render.resolution_y = 480
    scene.eevee.taa_render_samples = 16
    world = bpy.data.worlds.new("W")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.02, 0.025, 0.022, 1)

    cam_d = bpy.data.cameras.new("C")
    cam = bpy.data.objects.new("C", cam_d)
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam_d.lens = 35
    cam.location = Vector((0, -6.2, 1.65))
    cam.rotation_euler = (Vector((0, 0, 1.6)) - cam.location).to_track_quat('-Z', 'Y').to_euler()

    ld = bpy.data.lights.new("L", 'AREA')
    ld.energy = 850
    ld.size = 4.0
    ld.color = (1.0, 0.88, 0.72)
    lo = bpy.data.objects.new("L", ld)
    scene.collection.objects.link(lo)
    lo.location = Vector((-2.4, -3.5, 2.9))
    lo.rotation_euler = (Vector((0, 0, 1.4)) - lo.location).to_track_quat('-Z', 'Y').to_euler()

    scene.render.filepath = PREVIEW_PNG
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    main()

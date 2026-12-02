"""Headless inspect of the incoming FBX (run via blender --background, no MCP involved)."""
import bpy
import os
import mathutils

FBX = r"D:\scare_game\models\fbx\3d66.com_JCI54553844287.fbx"
TEXDIR = r"D:\scare_game\models\fbx"
LOG = r"D:\scare_game\build\fbx_inspect.log"

lines = []


def p(msg=""):
    lines.append(str(msg))


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=FBX)

p("=== OBJECTS ===")
for ob in bpy.context.scene.objects:
    info = f"{ob.name} | {ob.type}"
    if ob.type == 'MESH':
        me = ob.data
        tris = sum(len(vert) - 2 for vert in (po.vertices for po in me.polygons))
        info += (f" | verts={len(me.vertices)} tris={tris} mats={len(me.materials)}"
                 f" vgroups={len(ob.vertex_groups)}"
                 f" mods={[m.type for m in ob.modifiers]}")
    if ob.type == 'ARMATURE':
        info += f" | bones={len(ob.data.bones)}"
    p("  " + info)

p("\n=== ARMATURE BONES ===")
for ob in bpy.context.scene.objects:
    if ob.type != 'ARMATURE':
        continue
    p(f"{ob.name}:")
    for b in ob.data.bones:
        p(f"   {b.name} | parent={b.parent.name if b.parent else None} | "
          f"head={tuple(round(c, 3) for c in b.head_local)} | "
          f"tail={tuple(round(c, 3) for c in b.tail_local)}")

p("\n=== ACTIONS ===")
for a in bpy.data.actions:
    p(f"  {a.name} frames={tuple(a.frame_range)} curves={len(a.fcurves)}")

p("\n=== MATERIALS ===")
for m in bpy.data.materials:
    p(f"  {m.name} use_nodes={m.use_nodes}")
    if m.use_nodes:
        for n in m.node_tree.nodes:
            if n.type == 'TEX_IMAGE' and n.image:
                p(f"     TEX {n.image.name} {tuple(n.image.size)} {n.image.filepath}")

p("\n=== IMAGES ===")
for im in bpy.data.images:
    p(f"  {im.name} {tuple(im.size)} packed={bool(im.packed_file)} path={im.filepath}")

p("\n=== BOUNDS ===")
lo = mathutils.Vector((1e9, 1e9, 1e9))
hi = mathutils.Vector((-1e9, -1e9, -1e9))
for ob in bpy.context.scene.objects:
    if ob.type != 'MESH':
        continue
    for c in ob.bound_box:
        w = ob.matrix_world @ mathutils.Vector(c)
        for i in range(3):
            lo[i] = min(lo[i], w[i])
            hi[i] = max(hi[i], w[i])
p(f"  min {tuple(round(v, 3) for v in lo)}")
p(f"  max {tuple(round(v, 3) for v in hi)}")
p(f"  size {tuple(round(hi[i] - lo[i], 3) for i in range(3))}")

p("\n=== TEXTURES ON DISK ===")
for root, _dirs, files in os.walk(TEXDIR):
    for fn in files:
        if fn.lower().endswith(('.png', '.jpg', '.jpeg', '.tga', '.hdr', '.tif')):
            p("  " + os.path.join(root, fn))

with open(LOG, "w", encoding="utf-8") as f:
    f.write("\n".join(lines))
print("\n".join(lines))

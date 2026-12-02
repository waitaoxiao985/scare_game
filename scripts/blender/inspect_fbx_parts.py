"""Identify which meshes form one complete figure, and dump their material/texture mapping."""
import bpy
import os
from mathutils import Vector

FBX = r"D:\scare_game\models\fbx\3d66.com_JCI54553844287.fbx"
LOG = r"D:\scare_game\build\fbx_parts.log"
lines = []


def p(m=""):
    lines.append(str(m))


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=FBX)

rows = []
for ob in bpy.context.scene.objects:
    if ob.type != 'MESH':
        continue
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for c in ob.bound_box:
        w = ob.matrix_world @ Vector(c)
        for i in range(3):
            lo[i] = min(lo[i], w[i])
            hi[i] = max(hi[i], w[i])
    tris = sum(len(po.vertices) - 2 for po in ob.data.polygons)
    mats = [m.name if m else None for m in ob.data.materials]
    tex = []
    for m in ob.data.materials:
        if not m or not m.use_nodes:
            continue
        for n in m.node_tree.nodes:
            if n.type == 'TEX_IMAGE' and n.image:
                tex.append(n.image.name)
    rows.append({
        'name': ob.name, 'tris': tris, 'verts': len(ob.data.vertices),
        'lo': tuple(round(v, 2) for v in lo), 'hi': tuple(round(v, 2) for v in hi),
        'cx': round((lo.x + hi.x) / 2, 2), 'cy': round((lo.y + hi.y) / 2, 2),
        'cz': round((lo.z + hi.z) / 2, 2),
        'diag': round((hi - lo).length, 3), 'mats': mats, 'tex': tex,
    })

rows.sort(key=lambda r: (r['cx'], r['cz']))
p("=== ALL MESHES (sorted by x then z) ===")
for r in rows:
    p(f"{r['name'][:10]} tris={r['tris']:>5} verts={r['verts']:>5} "
      f"c=({r['cx']:>7},{r['cy']:>6},{r['cz']:>6}) diag={r['diag']:>8} "
      f"lo={r['lo']} hi={r['hi']} tex={r['tex']}")

# Group by x cluster to find the three figures
p("\n=== X CLUSTERS ===")
xs = sorted(set(round(r['cx'], 1) for r in rows))
p(f"distinct cx: {xs}")

# Big room meshes vs small figure meshes
p("\n=== CLASSIFICATION ===")
room = [r for r in rows if r['diag'] > 20]
figs = [r for r in rows if r['diag'] <= 20]
p(f"room meshes: {len(room)} -> {[r['name'][:8] for r in room]}")
p(f"figure meshes: {len(figs)}")

# Cluster figures by cx
clusters = {}
for r in figs:
    key = round(r['cx'] / 3.0)
    clusters.setdefault(key, []).append(r)
for key in sorted(clusters):
    group = clusters[key]
    p(f"\n-- cluster cx~{key * 3} ({len(group)} meshes, "
      f"{sum(g['tris'] for g in group)} tris) --")
    for g in group:
        p(f"   {g['name'][:10]} tris={g['tris']:>5} c=({g['cx']},{g['cy']},{g['cz']}) "
          f"diag={g['diag']} tex={g['tex']}")

with open(LOG, 'w', encoding='utf-8') as f:
    f.write("\n".join(lines))
print("\n".join(lines))

import bpy, os, json, struct, math
from mathutils import Vector, Quaternion, Euler
ROOT = r"d:\scare_game"; GLB = os.path.join(ROOT, "public", "models", "lin_suqiu.glb")
OUT = r"C:\Users\小外套\.gemini\antigravity\brain\e8b7f42d-0406-4e1e-9a35-93a6a844c91a\scratch"
os.makedirs(OUT, exist_ok=True)
data = open(GLB, 'rb').read()
jl = struct.unpack('<I', data[12:16])[0]; j = json.loads(data[20:20 + jl])
skin = j['skins'][0]; names = [j['nodes'][i]['name'] for i in skin['joints']]
print("JOINTS", len(names), names)
print("ANIMS", [(a['name'], round(max(j['accessors'][s['input']]['max'][0] for s in a['samplers']), 3)) for a in j['animations']])
print("PRIMS", len(j['meshes'][0]['primitives']), "SIZE", len(data))
for n in names:
    if n.split('_')[0] in ('hair', 'robe') and n.endswith('_1'):
        print("NODEROT", n, j['nodes'][[nd.get('name') for nd in j['nodes']].index(n)].get('rotation'))

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB)
for o in list(bpy.data.objects):
    if o.name.startswith('Icosphere'): bpy.data.objects.remove(o, do_unlink=True)
arm = bpy.data.objects['LinSuQiuRig']; mesh = bpy.data.objects['LinSuQiu']
me = mesh.data
maxinf = max(len([g for g in v.groups if g.weight > 0]) for v in me.vertices)
unw = sum(1 for v in me.vertices if sum(g.weight for g in v.groups) < 0.99)
print("MAXINF", maxinf, "UNWEIGHTED", unw, "BONES", len(arm.data.bones))
for b in arm.data.bones:
    if b.name in ('hair_L_1', 'robe_F_1'):
        m = b.matrix_local.to_3x3()
        print("AXES(blender)", b.name, "X", [round(c, 2) for c in m.col[0]], "Y", [round(c, 2) for c in m.col[1]], "Z", [round(c, 2) for c in m.col[2]])
arm.animation_data.action = None
dg = bpy.context.evaluated_depsgraph_get()
def edges_stats():
    ev = mesh.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    r = max(((ev.vertices[e.vertices[0]].co - ev.vertices[e.vertices[1]].co).length /
             max(1e-6, (me.vertices[e.vertices[0]].co - me.vertices[e.vertices[1]].co).length)) for e in me.edges)
    mesh.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh_clear(); return r
def pose(a):
    for pb in arm.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        if pb.name.split('_')[0] in ('hair', 'robe'):
            s = 1 if pb.name.endswith('_1') else 0.6
            pb.rotation_quaternion = Euler((math.radians(a * s), 0, math.radians(a * 0.6 * s))).to_quaternion()
        else:
            pb.rotation_quaternion = (1, 0, 0, 0)
    bpy.context.view_layer.update()
for a in (25, -25):
    pose(a); print("STRETCH", a, round(edges_stats(), 3))
# render
sc = bpy.context.scene; sc.render.engine = 'BLENDER_WORKBENCH'
sc.render.resolution_x, sc.render.resolution_y = 600, 800
sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'MATERIAL'
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
def shot(path, loc):
    cam.location = loc
    d = Vector((0, 0, 0.85)) - Vector(loc); cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = path; bpy.ops.render.render(write_still=True)
pose(0); shot(os.path.join(OUT, 'rest.png'), (1.8, -2.6, 1.2))
pose(25); shot(os.path.join(OUT, 'posed.png'), (2.8, 0.4, 1.1))

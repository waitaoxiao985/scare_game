# Upgrade lin_suqiu.glb: +14 secondary physics bones, skirt/hair weights, refined onryo clips.
# Run: blender.exe -b --factory-startup -P upgrade_lin_suqiu_physics_bones.py
import bpy, os, shutil, math
from mathutils import Matrix, Euler, Quaternion, Vector

ROOT = r"d:\scare_game"
SRC = os.path.join(ROOT, "public", "models", "lin_suqiu.glb")
BAK = os.path.join(ROOT, "art-source", "backups", "lin_suqiu_orig.glb")
BLEND = os.path.join(ROOT, "art-source", "blender", "scenes", "lin_suqiu_rigged.blend")
os.makedirs(os.path.dirname(BAK), exist_ok=True)
os.makedirs(os.path.dirname(BLEND), exist_ok=True)
if not os.path.exists(BAK):
    shutil.copy2(SRC, BAK)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=BAK)
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o.name.startswith('Icosphere'):
        bpy.data.objects.remove(o, do_unlink=True)
arm = bpy.data.objects['LinSuQiuRig']
mesh = bpy.data.objects['LinSuQiu']

# ---------- 1. bones (Blender space: Z up, -Y = forward, -X = character L) ----------
CHAINS = {
    # name: (parent, p0, p1, p2)
    'hair_L': ('head', (-0.095, 0.03, 1.56), (-0.11, 0.05, 1.29), (-0.115, 0.06, 1.00)),
    'hair_R': ('head', (0.095, 0.03, 1.56), (0.11, 0.05, 1.29), (0.115, 0.06, 1.00)),
    'hair_B': ('head', (0.0, 0.11, 1.56), (0.0, 0.13, 1.29), (0.0, 0.15, 1.00)),
    'robe_F': ('hips', (0.0, -0.11, 0.72), (0.0, -0.13, 0.36), (0.0, -0.15, 0.0)),
    'robe_B': ('hips', (0.0, 0.11, 0.72), (0.0, 0.13, 0.36), (0.0, 0.15, 0.0)),
    'robe_L': ('hips', (-0.14, 0.0, 0.72), (-0.16, 0.0, 0.36), (-0.18, 0.0, 0.0)),
    'robe_R': ('hips', (0.14, 0.0, 0.72), (0.16, 0.0, 0.36), (0.18, 0.0, 0.0)),
}
bpy.context.view_layer.objects.active = arm
for o in bpy.context.selected_objects: o.select_set(False)
arm.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones
for name, (par, p0, p1, p2) in CHAINS.items():
    for i, (a, b) in enumerate(((p0, p1), (p1, p2)), 1):
        bn = f"{name}_{i}"
        e = eb.get(bn) or eb.new(bn)
        e.head, e.tail = Vector(a), Vector(b)
        e.roll = 0.0
        e.parent = eb[par] if i == 1 else eb[f"{name}_1"]
        e.use_connect = i == 2
        e.use_deform = True
bpy.ops.object.mode_set(mode='OBJECT')

# ---------- 2. weights ----------
me = mesh.data
for name in CHAINS:
    for i in (1, 2):
        if f"{name}_{i}" not in mesh.vertex_groups:
            mesh.vertex_groups.new(name=f"{name}_{i}")
vg_name = {g.index: g.name for g in mesh.vertex_groups}
vg_idx = {g.name: g.index for g in mesh.vertex_groups}
vmat = [None] * len(me.vertices)
for p in me.polygons:
    for v in p.vertices: vmat[v] = p.material_index
LEG = {'root', 'hips', 'thigh.L', 'thigh.R', 'shin.L', 'shin.R', 'foot.L', 'foot.R', 'spine'}

def side_split(x, y, keys):
    # keys: dict side -> direction vector (x,y); cosine-lobe weights
    ln = math.hypot(x, y) or 1e-6
    out = {}
    for k, (dx, dy) in keys.items():
        c = (x * dx + y * dy) / ln
        if c > 0: out[k] = c * c
    s = sum(out.values()) or 1.0
    return {k: w / s for k, w in out.items()}

HAIR_DIRS = {'hair_L': (-1, 0.35), 'hair_R': (1, 0.35), 'hair_B': (0, 1)}
ROBE_DIRS = {'robe_F': (0, -1), 'robe_B': (0, 1), 'robe_L': (-1, 0), 'robe_R': (1, 0)}
stats = {'hair': 0, 'robe': 0}
# mesh islands of prim 0: the robe is the island whose lowest point is the knee-level hem
par = list(range(len(me.vertices)))
def _f(a):
    while par[a] != a:
        par[a] = par[par[a]]; a = par[a]
    return a
for e in me.edges:
    a, b = _f(e.vertices[0]), _f(e.vertices[1])
    if a != b: par[a] = b
isl = {}
for v in me.vertices:
    if vmat[v.index] == 0:
        r = _f(v.index); lo, hi, n = isl.get(r, (9, -9, 0))
        isl[r] = (min(lo, v.co.z), max(hi, v.co.z), n + 1)
for r, s in isl.items(): print('ISLAND', r, [round(x, 3) for x in s[:2]], s[2])
ROBE_ISL = {r for r, (lo, hi, n) in isl.items() if 0.3 < lo < 0.62 and hi > 0.72}
def _is_robe(v):
    x, y, z = v.co
    if vmat[v.index] != 0 or z >= 0.72 or z < 0.30: return False  # shoes/shins excluded
    w = {vg_name[g.group]: g.weight for g in v.groups if g.weight > 1e-5}
    if not w or max(w, key=w.get) not in LEG: return False
    return _f(v.index) in ROBE_ISL  # bare legs/shoes stay on leg bones
ROBE = {v.index for v in me.vertices if _is_robe(v)}
HEM = min(me.vertices[i].co.z for i in ROBE)
print('HEM', HEM)
for v in me.vertices:
    m = vmat[v.index]
    x, y, z = v.co  # mesh object has identity transform under armature
    w = {vg_name[g.group]: g.weight for g in v.groups if g.weight > 1e-5}
    new = None
    if m == 4 and z < 1.56:
        t = min(1.0, (1.56 - z) / 0.56)
        s = min(1.0, (1.56 - z) / 0.12)
        s = s * s * (3 - 2 * s)  # smoothstep ramp just below scalp
        sides = side_split(x, y - 0.0, HAIR_DIRS)
        seg2 = max(0.0, min(1.0, (t - 0.35) / 0.5))
        new = {k: wt * (1 - s) for k, wt in w.items()}
        for k, sw in sides.items():
            new[f"{k}_1"] = new.get(f"{k}_1", 0) + s * sw * (1 - seg2)
            new[f"{k}_2"] = new.get(f"{k}_2", 0) + s * sw * seg2
        stats['hair'] += 1
    elif v.index in ROBE:
        t = min(1.0, (0.72 - z) / (0.72 - HEM))
        s = 0.88 * t * t
        sides = side_split(x, y, ROBE_DIRS)
        seg2 = max(0.0, min(1.0, (t - 0.4) / 0.45))
        new = {k: wt * (1 - s) for k, wt in w.items()}
        for k, sw in sides.items():
            new[f"{k}_1"] = new.get(f"{k}_1", 0) + s * sw * (1 - seg2)
            new[f"{k}_2"] = new.get(f"{k}_2", 0) + s * sw * seg2
        stats['robe'] += 1
    else:
        new = dict(w)
    top = sorted(new.items(), key=lambda kv: -kv[1])[:4]
    tot = sum(wt for _, wt in top)
    if tot <= 0:
        top, tot = [('head' if z > 1.4 else 'hips', 1.0)], 1.0
    for g in list(v.groups):
        mesh.vertex_groups[g.group].remove([v.index])
    for k, wt in top:
        if wt / tot > 1e-4:
            mesh.vertex_groups[k].add([v.index], wt / tot, 'REPLACE')
print("WEIGHTED", stats)

# ---------- 3. refine clips (additive armature-space offsets, sampled per frame) ----------
FPS = 24
rest = {b.name: b.matrix_local.to_3x3() for b in arm.data.bones}

def local_q(bone, ex, ey, ez):
    W = Euler((math.radians(ex), math.radians(ey), math.radians(ez)), 'XYZ').to_matrix()
    R = rest[bone]
    return (R.inverted() @ W @ R).to_quaternion()

def sm(a, b, f):
    t = max(0.0, min(1.0, (f - a) / (b - a)))
    return t * t * (3 - 2 * t)

def twitch(f, at, dur=3.0):
    d = f - at
    return math.exp(-d * 1.4) if 0 <= d <= dur * 3 else 0.0

S = math.sin
def off_idle(b, f, T):
    p = 2 * math.pi * f / T
    br = S(p * 2)
    tw = twitch(f, 41) - twitch(f, 77) * 0.7
    return {
        'neck': (6, 10 + 2 * S(p), 4),
        'head': (8 + 3 * S(p), 24 + 5 * S(p) + 14 * tw, -6 + 9 * tw),
        'chest': (4 + 2 * br, 0, 0), 'upperchest': (2 + 1.5 * br, -3, 0),
        'spine': (3, 2, 0),
        'shoulder.L': (0, 4 + 1.5 * br, 0), 'shoulder.R': (0, -8 - 1.5 * br, 0),
        'upperarm.L': (2 * S(p + 1), -4, 0), 'upperarm.R': (2 * S(p), 6, 0),
        'forearm.L': (-3, 0, 0), 'forearm.R': (-2, 0, 0),
        'hand.L': (6 + 4 * S(p * 3), 0, 0), 'hand.R': (8 + 4 * S(p * 3 + 1), 0, 0),
    }.get(b)

def off_glide(b, f, T):
    p = 2 * math.pi * f / T
    limp = max(0.0, S(p))  # drag phase on right leg
    tw = twitch(f, 31)
    return {
        'hips': (0, 5 * limp, 4 * S(p)), 'spine': (8, -3 * limp, 0),
        'chest': (10, -4 * limp, -3 * S(p)), 'upperchest': (4, 0, 0),
        'neck': (10, 12, 0), 'head': (8 + 6 * tw, 20 - 4 * limp + 12 * tw, 5 * tw),
        'thigh.R': (-6 * limp, 0, 3), 'shin.R': (-10 * limp, 0, 0), 'foot.R': (18 * limp, 0, 0),
        'thigh.L': (4 * S(p + math.pi), 0, 0),
        'shoulder.R': (0, -10, 0),
        'upperarm.L': (-6 + 8 * S(p + 0.6), 0, 0), 'upperarm.R': (-4 + 6 * S(p + 2.2), 0, 0),
        'hand.L': (10, 0, 0), 'hand.R': (14, 0, 0),
    }.get(b)

def off_sniff(b, f, T):
    p = 2 * math.pi * f / T
    sniff = S(p * 3) * 0.5 + 0.5
    tw = twitch(f, 50)
    return {
        'spine': (14, 0, 0), 'chest': (12, 0, 0), 'upperchest': (6, 0, 0),
        'neck': (16 + 3 * sniff, 0, 0),
        'head': (6 + 4 * sniff, 10 + 8 * tw, 18 * S(p) + 10 * tw),
        'upperarm.R': (-55 - 4 * sniff, 0, -10), 'forearm.R': (-25, 0, 0),
        'hand.R': (-20 + 6 * S(p * 4), 0, 0),
        'upperarm.L': (-8, 0, 0), 'hand.L': (10, 0, 0),
        'thigh.L': (-8, 0, 0), 'shin.L': (10, 0, 0),
    }.get(b)

def off_lunge(b, f, T):
    wind = sm(0, 7, f) * (1 - sm(7, 11, f))
    hit = sm(7, 12, f)
    shake = S(f * 2.7) * hit
    return {
        'spine': (-8 * wind + 14 * hit, 0, 0), 'chest': (-10 * wind + 16 * hit, 0, 0),
        'neck': (-6 * wind + 14 * hit, 0, 0),
        'head': (-10 * wind + 12 * hit + 4 * shake, 10 * wind + 6 * shake, 0),
        'upperarm.L': (-80 * hit + 10 * wind, 0, 15 * hit), 'upperarm.R': (-80 * hit + 10 * wind, 0, -15 * hit),
        'forearm.L': (-12 * hit + 3 * shake, 0, 0), 'forearm.R': (-12 * hit - 3 * shake, 0, 0),
        'hand.L': (-25 * hit, 0, 0), 'hand.R': (-25 * hit, 0, 0),
        'thigh.L': (-15 * hit, 0, 0), 'shin.L': (12 * hit, 0, 0),
        'thigh.R': (8 * hit, 0, 0),
    }.get(b)

OFFS = {'idle_peek': off_idle, 'glide_pursuit': off_glide, 'wardrobe_sniff': off_sniff,
        'lunge_jumpscare': off_lunge}
BONES = [b.name for b in arm.data.bones if b.name.split('_')[0] not in ('hair', 'robe')]
for aname, fn in OFFS.items():
    act = bpy.data.actions[aname]
    f0, f1 = act.frame_range
    n = int(round(f1))
    for bn in BONES:
        path = f'pose.bones["{bn}"].rotation_quaternion'
        fcs = [act.fcurves.find(path, index=i) for i in range(4)]
        if not all(fcs):
            continue
        samples = []
        for f in range(0, n + 1):
            q = Quaternion([fc.evaluate(f) for fc in fcs])
            o = fn(bn, f, f1)
            if o:
                q = q @ local_q(bn, *o)
            q.normalize()
            if samples and samples[-1].dot(q) < 0: q.negate()
            samples.append(q)
        for i, fc in enumerate(fcs):
            fc.keyframe_points.clear()
            fc.keyframe_points.add(len(samples))
            for k, q in enumerate(samples):
                kp = fc.keyframe_points[k]
                kp.co = (k, q[i]); kp.interpolation = 'LINEAR'
            fc.update()
    # keep last frame exactly at range end for fractional lunge
    if abs(f1 - n) > 1e-3:
        pass
    print("CLIP", aname, f1 / FPS)

# secondary bones: rest pose, no keys
for pb in arm.pose.bones:
    if pb.name.split('_')[0] in ('hair', 'robe'):
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)

# each action as its own NLA track so the exporter emits all 4
arm.animation_data_create()
arm.animation_data.action = None
for t in list(arm.animation_data.nla_tracks):
    arm.animation_data.nla_tracks.remove(t)
for aname in OFFS:
    act = bpy.data.actions[aname]
    act.use_fake_user = True
    tr = arm.animation_data.nla_tracks.new(); tr.name = aname
    st = tr.strips.new(aname, 0, act); st.name = aname
    tr.mute = True

bpy.ops.wm.save_as_mainfile(filepath=BLEND, compress=True)
bpy.ops.export_scene.gltf(
    filepath=SRC, export_format='GLB', use_selection=False,
    export_animations=True, export_animation_mode='ACTIONS',
    export_force_sampling=True, export_optimize_animation_size=True,
    export_skins=True, export_all_influences=False, export_def_bones=False,
    export_yup=True, export_apply=False)
print("EXPORTED", os.path.getsize(SRC))

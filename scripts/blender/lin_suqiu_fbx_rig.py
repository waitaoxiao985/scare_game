"""Build Lin Suqiu from the 3d66 FBX, rigged correctly.

The source is a *rotated* A-pose: the figure sits about 25 degrees off the world axis, so any
rig built from hard-coded symmetric coordinates mis-weights the skirt and hair onto the hands
(that produced the stretched spikes). This version:

  1. splits the joined mesh into connected components and classifies them (head / hair /
     torso / skirt / arm / hand / leg / shoe),
  2. derives the facing direction from the shoes and rotates the figure so it faces -Y
     (glTF +Z, which is what the corridor code expects),
  3. places every bone from the measured component bounds instead of guessed numbers,
  4. skins per component, so a skirt vertex can never be pulled by a hand bone.
"""
import bpy
import bmesh
import math
import os
import json
import struct
from mathutils import Vector, Matrix

FBX = r"D:\scare_game\models\fbx\3d66.com_JCI54553844287.fbx"
OUT_DIR = r"D:\scare_game\build"
OUT_GLB = r"D:\scare_game\public\models\lin_suqiu.glb"
BLEND_OUT = os.path.join(OUT_DIR, "lin_suqiu_fbx_rigged.blend")

TARGET_HEIGHT = 1.72
BODY_TRIS = 3263
REPORT = []


def log(msg):
    REPORT.append(str(msg))
    print(msg)


def bounds_of(coords):
    lo = Vector((min(c.x for c in coords), min(c.y for c in coords), min(c.z for c in coords)))
    hi = Vector((max(c.x for c in coords), max(c.y for c in coords), max(c.z for c in coords)))
    return lo, hi


def ctx(obj=None):
    win = bpy.context.window_manager.windows[0]
    area = next((a for a in win.screen.areas if a.type == 'VIEW_3D'), None)
    kw = dict(window=win, screen=win.screen, view_layer=win.view_layer, scene=win.scene)
    if area is not None:
        kw['area'] = area
    if obj is not None:
        kw.update(object=obj, active_object=obj, selected_objects=[obj],
                  selected_editable_objects=[obj])
    return bpy.context.temp_override(**kw)


# ------------------------------------------------------------------ 1. extract the figure
def load_figure():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=FBX)

    keep = []
    for ob in [o for o in bpy.context.scene.objects if o.type == 'MESH']:
        lo, hi = bounds_of([ob.matrix_world @ Vector(c) for c in ob.bound_box])
        if (hi - lo).length > 20:
            bpy.data.objects.remove(ob, do_unlink=True)   # room shell
        else:
            keep.append(ob)

    anchors = []
    for ob in keep:
        if sum(len(p.vertices) - 2 for p in ob.data.polygons) == BODY_TRIS:
            lo, hi = bounds_of([ob.matrix_world @ Vector(c) for c in ob.bound_box])
            anchors.append(((lo.x + hi.x) * 0.5, [ob]))
    anchors.sort(key=lambda a: a[0])
    for cx, group in anchors:
        for ob in keep:
            if ob in group:
                continue
            lo, hi = bounds_of([ob.matrix_world @ Vector(c) for c in ob.bound_box])
            if abs((lo.x + hi.x) * 0.5 - cx) < 1.0:
                group.append(ob)

    chosen = anchors[0][1]
    for ob in list(bpy.context.scene.objects):
        if ob.type == 'MESH' and ob not in chosen:
            bpy.data.objects.remove(ob, do_unlink=True)

    bpy.ops.object.select_all(action='DESELECT')
    for ob in chosen:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = chosen[0]
    bpy.ops.object.join()
    fig = bpy.context.object
    fig.name = "LinSuQiu"
    with ctx(fig):
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    log(f"joined tris={sum(len(p.vertices) - 2 for p in fig.data.polygons)}")
    return fig


# ------------------------------------------------------------------ 2. components
def components(me):
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    seen = set()
    out = []
    for v in bm.verts:
        if v.index in seen:
            continue
        stack = [v]
        seen.add(v.index)
        group = []
        while stack:
            cur = stack.pop()
            group.append(cur.index)
            for e in cur.link_edges:
                other = e.other_vert(cur)
                if other.index not in seen:
                    seen.add(other.index)
                    stack.append(other)
        out.append(group)
    bm.free()
    return out


def classify(lo, hi, centroid, count):
    """Region label for one connected component, from its own bounding box.

    Coordinates are metres with the feet at z=0 (the mesh is normalised before this runs).
    """
    size = hi - lo
    if hi.z < 0.14:
        return 'shoe'
    if hi.z < 0.86 and size.z > 0.28:
        return 'leg'
    if lo.z > 1.40:
        return 'head'
    # A hand is small and sits low, roughly at hip height, out at the end of an arm. Without the
    # height band a patch of skirt that happens to be far from the spine also matches "far out
    # on X", and binding skirt to a hand bone is what tore the dress open.
    if abs(centroid.x) > 0.15 and hi.z < 1.10 and size.z < 0.25:
        return 'hand'
    if lo.z > 0.86 and hi.z > 1.52:
        return 'hair'
    if hi.z > 1.34 and abs(centroid.x) > 0.14:
        return 'arm'
    if hi.z < 1.06:
        return 'skirt'
    return 'torso'


def analyse(fig):
    me = fig.data
    groups = components(me)
    info = []
    for g in groups:
        co = [me.vertices[i].co for i in g]
        lo, hi = bounds_of(co)
        cen = sum(co, Vector()) / len(co)
        info.append({'idx': g, 'lo': lo, 'hi': hi, 'cen': cen, 'n': len(g)})
    info.sort(key=lambda c: -c['n'])

    majors = [c for c in info if c['n'] >= 75]
    for c in majors:
        c['region'] = classify(c['lo'], c['hi'], c['cen'], c['n'])
    log("major components:")
    for c in majors:
        log(f"   {c['region']:6s} n={c['n']:4d} x={c['lo'].x:6.3f}..{c['hi'].x:6.3f} "
            f"y={c['lo'].y:6.3f}..{c['hi'].y:6.3f} z={c['lo'].z:5.3f}..{c['hi'].z:5.3f}")

    # Everything small inherits the nearest major component's region.
    for c in info:
        if c in majors:
            continue
        best = min(majors, key=lambda m: (m['cen'] - c['cen']).length)
        c['region'] = best['region']
    log(f"total components {len(info)}, majors {len(majors)}")
    return info


# ------------------------------------------------------------------ 3. facing + normalise
def face_and_normalise(fig, info):
    me = fig.data

    def provisional_normalise():
        lo, hi = bounds_of([v.co for v in me.vertices])
        scale = TARGET_HEIGHT / (hi.z - lo.z)
        cx = (lo.x + hi.x) * 0.5
        cy = (lo.y + hi.y) * 0.5
        for v in me.vertices:
            v.co = Vector(((v.co.x - cx) * scale, (v.co.y - cy) * scale, (v.co.z - lo.z) * scale))
        return scale

    def core_normalise():
        """Scale to TARGET_HEIGHT with feet at z=0, centered on torso+legs+head (excluding arms)."""
        lo, hi = bounds_of([v.co for v in me.vertices])
        scale = TARGET_HEIGHT / (hi.z - lo.z)
        for v in me.vertices:
            v.co = Vector((v.co.x * scale, v.co.y * scale, (v.co.z - lo.z) * scale))

        # Anchor centerline from head + legs (zero arm vertices in these height bands).
        anchor_pts = [v.co for v in me.vertices if v.co.z >= 1.44 or (0.08 <= v.co.z <= 0.80)]
        if anchor_pts:
            rough_cx = sum(p.x for p in anchor_pts) / len(anchor_pts)
        else:
            rough_cx = 0.0

        # Full core: head + legs + shoes + narrow torso band (strictly excludes outstretched arms).
        core_pts = [
            v.co for v in me.vertices
            if v.co.z >= 1.44 or v.co.z <= 0.82 or abs(v.co.x - rough_cx) <= 0.16
        ]
        if core_pts:
            cx = sum(p.x for p in core_pts) / len(core_pts)
            cy = sum(p.y for p in core_pts) / len(core_pts)
        else:
            lo2, hi2 = bounds_of([v.co for v in me.vertices])
            cx = (lo2.x + hi2.x) * 0.5
            cy = (lo2.y + hi2.y) * 0.5

        for v in me.vertices:
            v.co.x -= cx
            v.co.y -= cy
        log(f"core_normalise scale={scale:.4f} core_pts={len(core_pts)} shift=({cx:.4f}, {cy:.4f})")
        return scale

    def refresh():
        for c in info:
            co = [me.vertices[i].co for i in c['idx']]
            c['lo'], c['hi'] = bounds_of(co)
            c['cen'] = sum(co, Vector()) / len(co)
            c['region'] = classify(c['lo'], c['hi'], c['cen'], c['n'])

    # 1) Provisional normalise into metres with feet at z=0.
    scale0 = provisional_normalise()
    log(f"provisional normalise scale={scale0:.4f}")

    # 2) Left-Right axis alignment to +X using arm/hand cluster centroids in z in [0.85, 1.05].
    band = [v.co.copy() for v in me.vertices if 0.85 <= v.co.z <= 1.05]
    if len(band) < 20:
        band = [v.co.copy() for v in me.vertices if 0.80 <= v.co.z <= 1.35]
    mx = sum(p.x for p in band) / len(band)
    my = sum(p.y for p in band) / len(band)
    cxx = sum((p.x - mx) ** 2 for p in band)
    cyy = sum((p.y - my) ** 2 for p in band)
    cxy = sum((p.x - mx) * (p.y - my) for p in band)
    pca_theta = 0.5 * math.atan2(2.0 * cxy, cxx - cyy)
    u_x, u_y = math.cos(pca_theta), math.sin(pca_theta)
    projs = [(p.x - mx) * u_x + (p.y - my) * u_y for p in band]
    t_min, t_max = min(projs), max(projs)
    span = max(1e-4, t_max - t_min)
    left_pts = [p for p, t in zip(band, projs) if t <= t_min + 0.18 * span]
    right_pts = [p for p, t in zip(band, projs) if t >= t_max - 0.18 * span]
    l_cen = sum(left_pts, Vector()) / len(left_pts)
    r_cen = sum(right_pts, Vector()) / len(right_pts)
    lr = Vector((r_cen.x - l_cen.x, r_cen.y - l_cen.y, 0.0))
    angle_lr = -math.atan2(lr.y, lr.x)
    rot_lr = Matrix.Rotation(angle_lr, 3, 'Z')
    for v in me.vertices:
        v.co = rot_lr @ v.co
    log(f"L->R align: L={tuple(round(v, 3) for v in l_cen)} R={tuple(round(v, 3) for v in r_cen)} "
        f"rot_z={math.degrees(angle_lr):.2f} deg")

    # 3) Front/back disambiguation: compare shoe soles z in [0.00, 0.06] vs shins z in [0.25, 0.45].
    #    Toe direction is forward; we want forward = Blender -Y (glTF +Z), so y_foot < y_shin.
    foot_pts = [v.co for v in me.vertices if 0.00 <= v.co.z <= 0.06]
    shin_pts = [v.co for v in me.vertices if 0.25 <= v.co.z <= 0.45]
    y_foot = sum(p.y for p in foot_pts) / len(foot_pts) if foot_pts else 0.0
    y_shin = sum(p.y for p in shin_pts) / len(shin_pts) if shin_pts else 0.0
    log(f"front check (pre-flip): y_foot={y_foot:.4f} (n={len(foot_pts)}) "
        f"y_shin={y_shin:.4f} (n={len(shin_pts)})")
    if y_foot > y_shin:
        rot_180 = Matrix.Rotation(math.pi, 3, 'Z')
        for v in me.vertices:
            v.co = rot_180 @ v.co
        y_foot = -y_foot
        y_shin = -y_shin
        log(f"flipped 180 deg so toes face -Y: y_foot={y_foot:.4f} y_shin={y_shin:.4f}")

    # 4) Center torso+legs+head on (0, 0), feet at z=0, total height 1.72m.
    core_normalise()
    refresh()

    # Diagnostic symmetry check
    head_pts = [v.co for v in me.vertices if v.co.z >= 1.44]
    leg_pts = [v.co for v in me.vertices if 0.12 <= v.co.z <= 0.78]
    band2 = [v.co for v in me.vertices if 0.85 <= v.co.z <= 1.05]
    l2 = [p for p in band2 if p.x < -0.18]
    r2 = [p for p in band2 if p.x > 0.18]
    if head_pts and leg_pts and l2 and r2:
        h_c = sum(head_pts, Vector()) / len(head_pts)
        lg_c = sum(leg_pts, Vector()) / len(leg_pts)
        l2_c = sum(l2, Vector()) / len(l2)
        r2_c = sum(r2, Vector()) / len(r2)
        log(f"aligned check: head=({h_c.x:.3f},{h_c.y:.3f}) legs=({lg_c.x:.3f},{lg_c.y:.3f}) "
            f"handL=({l2_c.x:.3f},{l2_c.y:.3f},{l2_c.z:.3f}) "
            f"handR=({r2_c.x:.3f},{r2_c.y:.3f},{r2_c.z:.3f})")
    return info


# ------------------------------------------------------------------ 4. bones from anatomy
def build_bones(fig, info):
    """Mirror-symmetric humanoid skeleton fitted to the aligned 1.72m figure."""
    verts = [v.co for v in fig.data.vertices]
    lo, hi = bounds_of(verts)
    height = hi.z - lo.z
    cx = 0.0
    cy = 0.0

    # Measure symmetric arm/hand/leg extents directly from the aligned mesh.
    hand_pts = [v for v in verts if 0.85 <= v.z <= 1.05 and abs(v.x) > 0.18]
    wrist_pts = [v for v in verts if 1.00 <= v.z <= 1.06 and abs(v.x) > 0.18]
    elbow_pts = [v for v in verts if 1.16 <= v.z <= 1.24 and abs(v.x) > 0.14]
    leg_pts = [v for v in verts if 0.15 <= v.z <= 0.75]

    hand_x = (sum(abs(v.x) for v in hand_pts) / len(hand_pts)) if hand_pts else 0.30
    hand_y = (sum(v.y for v in hand_pts) / len(hand_pts)) if hand_pts else -0.02
    wrist_x = (sum(abs(v.x) for v in wrist_pts) / len(wrist_pts)) if wrist_pts else 0.275
    wrist_y = (sum(v.y for v in wrist_pts) / len(wrist_pts)) if wrist_pts else -0.02
    elbow_x = (sum(abs(v.x) for v in elbow_pts) / len(elbow_pts)) if elbow_pts else 0.205
    elbow_y = (sum(v.y for v in elbow_pts) / len(elbow_pts)) if elbow_pts else -0.01
    hip_x = (sum(abs(v.x) for v in leg_pts) / len(leg_pts)) if leg_pts else 0.075
    hip_x = max(0.055, min(0.095, hip_x))

    def p(x, y, z):
        return (cx + x, cy + y, lo.z + z * height)

    F_ANKLE = 0.055
    F_KNEE = 0.285
    F_HIP = 0.495
    F_WAIST = 0.610
    F_CHEST = 0.725
    F_SHOULDER = 0.808
    F_NECK = 0.845
    F_HEAD = 0.880
    F_TOP = 1.0

    SHOULDER_X = 0.115
    Z_ELBOW = 1.195
    Z_WRIST = 1.020
    Z_FINGERTIP = 0.875

    bones = [
        ("root", (cx, cy, lo.z), (cx, cy, lo.z + 0.10 * height), None, False),
        ("hips", p(0, 0, F_HIP), p(0, 0, F_WAIST), "root", True),
        ("spine", p(0, 0, F_WAIST), p(0, 0, F_CHEST), "hips", True),
        ("chest", p(0, 0, F_CHEST), p(0, 0, F_SHOULDER), "spine", True),
        ("upperchest", p(0, 0, F_SHOULDER), p(0, 0, F_NECK), "chest", True),
        ("neck", p(0, 0, F_NECK), p(0, 0, F_HEAD), "upperchest", True),
        ("head", p(0, 0, F_HEAD), p(0, 0, F_TOP), "neck", True),
    ]

    for side, sgn in (("L", -1.0), ("R", 1.0)):
        sh = (SHOULDER_X * sgn, 0.0, lo.z + F_SHOULDER * height)
        elbow = (elbow_x * sgn, elbow_y, Z_ELBOW)
        wrist = (wrist_x * sgn, wrist_y, Z_WRIST)
        tip = (max(hand_x + 0.03, wrist_x + 0.04) * sgn, hand_y, Z_FINGERTIP)
        bones += [
            (f"shoulder.{side}", (0.025 * sgn, 0.0, lo.z + F_SHOULDER * height), sh, "upperchest", True),
            (f"upperarm.{side}", sh, elbow, f"shoulder.{side}", True),
            (f"forearm.{side}", elbow, wrist, f"upperarm.{side}", True),
            (f"hand.{side}", wrist, tip, f"forearm.{side}", True),
        ]

        hip = p(hip_x * sgn, 0.0, F_HIP)
        knee = p(hip_x * sgn, 0.0, F_KNEE)
        ankle = p(hip_x * sgn, 0.0, F_ANKLE)
        toe = (hip_x * sgn, -0.11, lo.z + F_ANKLE * 0.50 * height)
        bones += [
            (f"thigh.{side}", hip, knee, "hips", True),
            (f"shin.{side}", knee, ankle, f"thigh.{side}", True),
            (f"foot.{side}", ankle, toe, f"shin.{side}", True),
        ]

    log("bones (symmetric):")
    for name, h, t, parent, deform in bones:
        log(f"   {name:14s} {tuple(round(v, 3) for v in h)} -> "
            f"{tuple(round(v, 3) for v in t)}")

    arm_data = bpy.data.armatures.new("LinSuQiuRig")
    arm = bpy.data.objects.new("LinSuQiuRig", arm_data)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    with ctx(arm):
        bpy.ops.object.mode_set(mode='EDIT')
        made = {}
        for name, h, t, parent, deform in bones:
            b = arm_data.edit_bones.new(name)
            b.head = Vector(h)
            b.tail = Vector(t)
            # Align every bone's local +Z toward forward (-Y) so +rotX always flexes forward.
            if not name.startswith("foot."):
                b.align_roll(Vector((0.0, -1.0, 0.0)))
            else:
                b.align_roll(Vector((0.0, 0.0, 1.0)))
            b.use_deform = deform
            made[name] = b
        for name, _h, _t, parent, _d in bones:
            if parent:
                made[name].parent = made[parent]
                made[name].use_connect = False
        bpy.ops.object.mode_set(mode='OBJECT')
    return arm


# ------------------------------------------------------------------ 5. skinning
def seg_dist(p, a, b):
    ab = b - a
    denom = ab.length_squared
    t = 0.0 if denom < 1e-9 else max(0.0, min(1.0, (p - a).dot(ab) / denom))
    return (p - (a + ab * t)).length


REGION_CANDIDATES = {
    'head': ['head', 'neck'],
    'hair': ['head'],
    'torso': ['chest', 'upperchest', 'spine', 'hips'],
    'skirt': ['hips', 'spine', 'thigh.L', 'thigh.R'],
    'arm': ['upperarm.L', 'upperarm.R', 'forearm.L', 'forearm.R'],
    'hand': ['hand.L', 'hand.R'],
    'leg': ['thigh.L', 'thigh.R', 'shin.L', 'shin.R'],
    'shoe': ['foot.L', 'foot.R'],
}

SIDE_REGIONS = {'arm', 'hand', 'leg', 'shoe'}


def filter_by_side(cands, x_val):
    suffix = '.L' if x_val < 0.0 else '.R'
    sided = [b for b in cands if b.endswith(suffix)]
    return sided if sided else cands


def skin(fig, arm, info):
    """Symmetric region-constrained skinning.

    * Small / rigid shells (head parts, hair cards, hands, shoes) bind to one bone per shell
      so shell gaps can never spike.
    * Continuous multi-joint limb shells (full arm spanning shoulder->wrist or full leg spanning
      hip->ankle) smoothly blend per-vertex across their OWN side's two limb bones only
      (upperarm/forearm or thigh/shin), so elbows/knees bend cleanly and every L/R limb bone
      receives balanced non-zero weights.
    """
    deform = {b.name for b in arm.data.bones if b.use_deform}
    groups = {n: (fig.vertex_groups.get(n) or fig.vertex_groups.new(name=n)) for n in deform}
    segs = {n: (arm.data.bones[n].head_local.copy(), arm.data.bones[n].tail_local.copy())
            for n in deform}

    shell_tally = {}
    vert_tally = {n: 0 for n in deform}

    for c in info:
        reg = c['region']
        cands = [b for b in REGION_CANDIDATES.get(reg, ['hips']) if b in deform]
        if reg in SIDE_REGIONS:
            cands = filter_by_side(cands, c['cen'].x)
        if not cands:
            cands = ['hips']

        size = c['hi'] - c['lo']
        # Continuous limb shells spanning two segments get smooth per-vertex weights along their
        # single-side chain (no cross-shell gaps, no cross-body bleed).
        if reg in ('arm', 'leg') and len(cands) == 2 and size.z > 0.22:
            b0, b1 = cands[0], cands[1]
            # Joint pivot is tail of proximal bone (elbow for arm, knee for leg).
            joint_z = segs[b0][1].z
            blend_half = 0.06 if reg == 'arm' else 0.08
            for vi in c['idx']:
                vz = fig.data.vertices[vi].co.z
                # Above joint -> proximal (upperarm/thigh), below -> distal (forearm/shin).
                t = max(0.0, min(1.0, (joint_z + blend_half - vz) / (2.0 * blend_half)))
                w0 = 1.0 - t
                w1 = t
                if w0 > 0.01:
                    groups[b0].add([vi], w0, 'REPLACE')
                    vert_tally[b0] += 1
                if w1 > 0.01:
                    groups[b1].add([vi], w1, 'REPLACE')
                    vert_tally[b1] += 1
            shell_tally[f"{b0}+{b1}"] = shell_tally.get(f"{b0}+{b1}", 0) + 1
            continue

        # Skirt shells: split left/right thigh only if well off centerline, else hips/spine.
        if reg == 'skirt' and abs(c['cen'].x) < 0.06:
            cands = [b for b in cands if not (b.endswith('.L') or b.endswith('.R'))] or ['hips']
        elif reg == 'skirt':
            suffix = '.L' if c['cen'].x < 0.0 else '.R'
            cands = [b for b in cands if b.endswith(suffix) or b in ('hips', 'spine')]

        pts = [fig.data.vertices[i].co for i in c['idx']]
        if len(pts) > 80:
            step = max(1, len(pts) // 80)
            pts = pts[::step]
        votes = {}
        for p in pts:
            best = min(cands, key=lambda b: seg_dist(p, *segs[b]))
            votes[best] = votes.get(best, 0) + 1
        chosen = max(votes, key=votes.get)
        shell_tally[chosen] = shell_tally.get(chosen, 0) + 1
        for vi in c['idx']:
            groups[chosen].add([vi], 1.0, 'REPLACE')
        vert_tally[chosen] += len(c['idx'])

    log("shell binding tally:")
    for name, count in sorted(shell_tally.items(), key=lambda kv: -kv[1]):
        log(f"   {name:24s} {count} shells")
    log("vertex binding tally (per bone):")
    for name in sorted(vert_tally.keys()):
        log(f"   {name:14s} {vert_tally[name]:5d} verts")

    mod = fig.modifiers.new("Armature", 'ARMATURE')
    mod.object = arm
    fig.parent = arm


# ------------------------------------------------------------------ 6. animation
def world_swing(pb, axis, angle):
    """Euler that swings this bone about a WORLD axis, expressed in its local space.

    The arms in this asset point outward, so rotating their local X curls them around their own
    length instead of lifting them. Composing in world space keeps "swing forward" meaning
    forward regardless of the rest orientation.
    """
    rest = pb.bone.matrix_local.to_3x3()
    parent = pb.parent
    if parent is not None:
        parent_delta = parent.matrix.to_3x3() @ parent.bone.matrix_local.to_3x3().inverted()
        rest = parent_delta.inverted() @ rest
    world_q = Matrix.Rotation(angle, 3, Vector(axis))
    local = rest.inverted() @ world_q @ rest
    return local.to_euler('XYZ')


def key(pb, frame, rot=None, loc=None):
    pb.rotation_mode = 'XYZ'
    if rot is not None:
        pb.rotation_euler = rot
        pb.keyframe_insert('rotation_euler', frame=frame)
    if loc is not None:
        pb.location = loc
        pb.keyframe_insert('location', frame=frame)


def new_action(arm, name):
    if arm.animation_data is None:
        arm.animation_data_create()
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data.action = act
    for pb in arm.pose.bones:
        pb.rotation_mode = 'XYZ'
        pb.rotation_euler = (0, 0, 0)
        pb.location = (0, 0, 0)
    return act


def finish(act, end, loop=True):
    for fc in act.fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = 'BEZIER'
            kp.handle_left_type = 'AUTO_CLAMPED'
            kp.handle_right_type = 'AUTO_CLAMPED'
    act.use_frame_range = True
    act.frame_start = 0
    act.frame_end = end
    act.use_cyclic = loop


def bake(arm):
    """Four baked actions.

    The source is already an A-pose with the arms hanging out and down, which reads correctly
    for this character, so the arms are driven by small *additive* rotations instead of being
    aimed at absolute directions. Absolute aiming needs parent-pose compensation at every level
    and got the left arm twisted behind the back; additive deltas cannot do that.
    """
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    P = arm.pose.bones

    def outward(side):
        x = P["upperarm." + side].bone.head_local.x
        return 1.0 if x >= 0 else -1.0

    def arms(swing, spread, fore_x, hand_x, f):
        """Swing both arms about the world X axis (forward/back) and spread them outward.

        `swing` is forward pitch, `spread` pulls the arms in toward the body. Both are applied
        around world axes so they behave the same on either side.
        """
        for side in ("L", "R"):
            sgn = outward(side)
            upper = P["upperarm." + side]
            q_swing = Matrix.Rotation(swing, 3, Vector((1.0, 0.0, 0.0)))
            q_spread = Matrix.Rotation(spread * sgn, 3, Vector((0.0, 1.0, 0.0)))
            rest = upper.bone.matrix_local.to_3x3()
            parent = upper.parent
            if parent is not None:
                pd = parent.matrix.to_3x3() @ parent.bone.matrix_local.to_3x3().inverted()
                rest = pd.inverted() @ rest
            combined = q_spread @ q_swing
            local = rest.inverted() @ combined @ rest
            key(upper, f, rot=local.to_euler('XYZ'))
            key(P["forearm." + side], f, rot=(fore_x, 0.0, 0.0))
            key(P["hand." + side], f, rot=(hand_x, 0.0, 0.0))

    # ---- idle_peek: slow sway, hanging arms, broken-neck head twitch
    act = new_action(arm, "idle_peek")
    for f in range(0, 121, 15):
        t = f / 120.0
        sway = math.sin(t * math.tau)
        key(P["root"], f, loc=(0, 0.008 * (1.0 + sway) * 0.5, 0))
        key(P["hips"], f, rot=(0.02, 0, 0.02 * sway))
        key(P["spine"], f, rot=(0.05, 0, 0.03 * sway))
        key(P["chest"], f, rot=(0.03, 0, -0.02 * sway))
        key(P["neck"], f, rot=(0.06, 0, 0.05))
        arms(-0.08, 0.04, 0.14, 0.10, f)
    key(P["head"], 0, rot=(0.04, 0.0, 0.12))
    key(P["head"], 24, rot=(0.05, 0.0, 0.14))
    key(P["head"], 28, rot=(0.24, 0.08, 0.48))
    key(P["head"], 31, rot=(0.15, -0.06, 0.28))
    key(P["head"], 34, rot=(0.06, 0.0, 0.14))
    key(P["head"], 78, rot=(0.05, 0.0, 0.08))
    key(P["head"], 82, rot=(-0.07, -0.14, -0.26))
    key(P["head"], 88, rot=(0.05, 0.02, 0.12))
    key(P["head"], 120, rot=(0.04, 0.0, 0.12))
    finish(act, 120)

    # ---- glide_pursuit: torso pitched forward, arms reaching claws forward, floating glide
    act = new_action(arm, "glide_pursuit")
    for f in range(0, 61, 10):
        t = f / 60.0
        bob = math.sin(t * math.tau)
        key(P["root"], f, loc=(0, 0.03 + 0.022 * bob, 0))
        key(P["hips"], f, rot=(0.14, 0, 0.035 * bob))
        key(P["spine"], f, rot=(0.30, 0, 0.045 * bob))
        key(P["chest"], f, rot=(0.20, 0, 0))
        key(P["neck"], f, rot=(-0.28, 0, 0))
        key(P["head"], f, rot=(-0.14, 0, 0.06 * bob))
        arms(-1.05 + 0.08 * bob, 0.14, 0.48, 0.28, f)
    finish(act, 60)

    # ---- wardrobe_sniff: stoop closely toward louvres (feet stay on floor), head sweeping left/right
    act = new_action(arm, "wardrobe_sniff")
    for f in range(0, 91, 15):
        t = f / 90.0
        sway = math.sin(t * math.tau)
        key(P["root"], f, loc=(0, 0.005 * (1.0 + sway), 0.03 * sway))
        key(P["hips"], f, rot=(0.18, 0, 0.02 * sway))
        key(P["spine"], f, rot=(0.38, 0, 0.06 * sway))
        key(P["chest"], f, rot=(0.22, 0, 0))
        key(P["neck"], f, rot=(-0.30, 0.20 * sway, 0))
        arms(-0.62, 0.24, 0.72, 0.26, f)
    key(P["head"], 0, rot=(-0.18, 0.0, 0.04))
    key(P["head"], 20, rot=(-0.20, 0.54, 0.10))
    key(P["head"], 45, rot=(-0.16, -0.48, -0.06))
    key(P["head"], 68, rot=(-0.22, 0.42, 0.12))
    key(P["head"], 90, rot=(-0.18, 0.0, 0.04))
    finish(act, 90)

    # ---- lunge_jumpscare: coil without sinking below z=0, launch forward along -Y (local +Z), claws reaching inward to throat
    act = new_action(arm, "lunge_jumpscare")
    key(P["root"], 0, loc=(0, 0.0, 0.0))
    key(P["root"], 6, loc=(0, 0.0, 0.04))
    key(P["root"], 13, loc=(0, 0.08, 0.32))
    key(P["root"], 20, loc=(0, 0.04, 0.28))
    key(P["root"], 36, loc=(0, 0.04, 0.28))
    for bone, vals in (
        ("hips", [(0, 0.14), (6, 0.22), (13, 0.14), (20, 0.16), (36, 0.16)]),
        ("spine", [(0, 0.18), (6, 0.28), (13, 0.22), (20, 0.24), (36, 0.24)]),
        ("chest", [(0, 0.10), (6, 0.14), (13, 0.14), (20, 0.16), (36, 0.16)]),
        ("neck", [(0, -0.18), (6, -0.24), (13, -0.22), (20, -0.24), (36, -0.24)]),
        ("head", [(0, -0.18), (6, -0.24), (13, -0.14), (20, -0.12), (36, -0.12)]),
    ):
        for f, rx in vals:
            rz = 0.24 if (bone == "head" and f >= 13) else 0.0
            key(P[bone], f, rot=(rx, 0, rz))
    # Arms launch forward & pull inward (negative spread = adduct toward center throat) with clean shoulder/wrist continuity.
    for f, up_x, up_z, fore, hand in (
        (0, -0.35, -0.04, 0.24, 0.10),
        (6, -0.18, -0.06, 0.34, 0.12),
        (13, -1.52, -0.18, 0.42, 0.16),
        (20, -1.42, -0.16, 0.38, 0.14),
        (36, -1.42, -0.16, 0.38, 0.14),
    ):
        arms(up_x, up_z, fore, hand, f)
    finish(act, 36, loop=False)


# ------------------------------------------------------------------ 7. export
def export(arm, fig):
    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True)
    fig.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB, export_format='GLB', use_selection=True, export_apply=True,
        export_yup=True, export_animations=True, export_animation_mode='ACTIONS',
        export_bake_animation=True, export_optimize_animation_size=False,
        export_texcoords=True, export_normals=True, export_skins=True,
        export_all_influences=False, export_image_format='AUTO',
        export_cameras=False, export_lights=False,
    )
    with open(OUT_GLB, 'rb') as f:
        data = f.read()
    _m, _v, total = struct.unpack('<III', data[:12])
    pos = 12
    js = None
    while pos < total:
        clen, ctype = struct.unpack('<II', data[pos:pos + 8])
        if ctype == 0x4E4F534A:
            js = json.loads(data[pos + 8:pos + 8 + clen].decode('utf-8'))
            break
        pos += 8 + clen + ((4 - clen % 4) % 4)
    log(f"GLB {len(data) / 1048576:.2f}MB anims={[a['name'] for a in js.get('animations', [])]}")
    log(f"GLB joints={len(js['skins'][0]['joints']) if js.get('skins') else 0} "
        f"images={len(js.get('images', []))}")


def main():
    fig = load_figure()
    # Normalise and orient FIRST: component classification works in metres with the feet at
    # z=0, and judging raw FBX units (which span -4.87..3.6) mislabels every part as a shoe.
    info = analyse(fig)
    info = face_and_normalise(fig, info)
    # Regions were assigned from the pre-normalised boxes, so re-classify now that the mesh is
    # in metres with the feet on the floor.
    for c in info:
        c['region'] = classify(c['lo'], c['hi'], c['cen'], c['n'])
    log("after normalise:")
    for c in sorted(info, key=lambda c: -c['n'])[:20]:
        log(f"   {c['region']:6s} n={c['n']:4d} x={c['lo'].x:6.3f}..{c['hi'].x:6.3f} "
            f"z={c['lo'].z:5.3f}..{c['hi'].z:5.3f}")
    arm = build_bones(fig, info)
    skin(fig, arm, info)
    bake(arm)
    arm.animation_data.action = bpy.data.actions["idle_peek"]
    bpy.context.scene.frame_set(0)
    export(arm, fig)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
    with open(os.path.join(OUT_DIR, "rig_report.log"), "w", encoding="utf-8") as f:
        f.write("\n".join(REPORT))


main()

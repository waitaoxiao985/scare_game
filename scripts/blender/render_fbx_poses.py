"""Render the rigged FBX-based Lin Suqiu at one frame per action."""
import bpy
import os
from mathutils import Vector

BLEND = r"D:\scare_game\build\lin_suqiu_fbx_rigged.blend"
OUT = r"D:\scare_game\build"

bpy.ops.wm.open_mainfile(filepath=BLEND)
scene = bpy.context.scene
scene.render.engine = 'BLENDER_EEVEE_NEXT'
scene.render.resolution_x = 760
scene.render.resolution_y = 980
scene.eevee.taa_render_samples = 32

world = bpy.data.worlds.new("PW")
scene.world = world
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
bg.inputs[0].default_value = (0.012, 0.014, 0.016, 1)

cam_data = bpy.data.cameras.new("PC")
cam = bpy.data.objects.new("PC", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam_data.lens = 58

target = Vector((0, 0, 1.0))
for nm, loc, e, col in (
    ("Key", (-1.9, -2.6, 2.35), 240.0, (0.62, 0.78, 0.92)),
    ("Rim", (2.3, 1.7, 1.9), 210.0, (0.95, 0.45, 0.28)),
    ("Fill", (2.0, -1.6, 1.1), 36.0, (0.45, 0.55, 0.62)),
):
    ld = bpy.data.lights.new(nm, 'AREA')
    ld.energy = e
    ld.color = col
    ld.size = 2.2
    ob = bpy.data.objects.new(nm, ld)
    scene.collection.objects.link(ob)
    ob.location = Vector(loc)
    ob.rotation_euler = (target - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()

arm = bpy.data.objects["LinSuQiuRig"]
arm.animation_data_create()

# Rest-pose orthographic/turntable 3-view verification (front -Y, right +X, back +Y)
arm.animation_data.action = None
for pb in arm.pose.bones:
    pb.rotation_euler = (0, 0, 0)
    pb.location = (0, 0, 0)
scene.frame_set(0)

VIEWS = [
    ("front", (0.0, -2.6, 1.0)),
    ("right", (2.6, 0.0, 1.0)),
    ("back", (0.0, 2.6, 1.0)),
]

for vname, loc in VIEWS:
    cam.location = Vector(loc)
    cam.rotation_euler = (target - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(OUT, "fbxview_%s.png" % vname)
    bpy.ops.render.render(write_still=True)
    print("VIEW", vname, loc)

SHOTS = [
    ("idle_peek", 28, (0.3, -3.0, 1.45)),
    ("glide_pursuit", 30, (0.5, -3.2, 1.55)),
    ("wardrobe_sniff", 20, (0.6, -2.9, 1.6)),
    ("lunge_jumpscare", 16, (0.4, -3.4, 1.7)),
]

for name, frame, loc in SHOTS:
    arm.animation_data.action = bpy.data.actions[name]
    scene.frame_set(frame)
    cam.location = Vector(loc)
    cam.rotation_euler = (target - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(OUT, "fbxpose_%s.png" % name)
    bpy.ops.render.render(write_still=True)
    print("POSE", name, frame)

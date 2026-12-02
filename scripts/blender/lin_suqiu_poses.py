"""Render one representative frame per action so the rig can be inspected."""
import bpy
import os
from mathutils import Vector

BLEND = r"D:\scare_game\build\lin_suqiu_rigged.blend"
OUT = r"D:\scare_game\build"

bpy.ops.wm.open_mainfile(filepath=BLEND)
scene = bpy.context.scene
scene.render.engine = 'BLENDER_EEVEE_NEXT'
scene.render.resolution_x = 760
scene.render.resolution_y = 980
scene.eevee.taa_render_samples = 32

world = bpy.data.worlds.new("PoseWorld")
scene.world = world
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
bg.inputs[0].default_value = (0.010, 0.012, 0.014, 1)

cam_data = bpy.data.cameras.new("PoseCam")
cam = bpy.data.objects.new("PoseCam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam_data.lens = 58


def light(name, energy, color, loc, size=2.0):
    ld = bpy.data.lights.new(name, 'AREA')
    ld.energy = energy
    ld.color = color
    ld.size = size
    ob = bpy.data.objects.new(name, ld)
    scene.collection.objects.link(ob)
    ob.location = Vector(loc)
    ob.rotation_euler = (Vector((0, 0, 1.0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


light("Key", 240.0, (0.62, 0.78, 0.92), (-2.0, -2.7, 2.4), 2.2)
light("Rim", 210.0, (0.95, 0.45, 0.28), (2.4, 1.8, 2.0), 1.6)
light("Fill", 36.0, (0.45, 0.55, 0.62), (2.1, -1.7, 1.2), 2.6)

arm = bpy.data.objects["LinSuQiuRig"]
arm.animation_data_create()

SHOTS = [
    ("idle_peek", 22, (0.35, -3.0, 1.45), (0, 0, 1.0)),
    ("glide_pursuit", 30, (0.6, -3.2, 1.55), (0, 0, 1.05)),
    ("wardrobe_sniff", 20, (0.7, -2.7, 1.6), (0, 0, 1.1)),
    ("lunge_jumpscare", 16, (0.5, -3.6, 1.75), (0, 0, 1.15)),
]

for name, frame, loc, target in SHOTS:
    arm.animation_data.action = bpy.data.actions[name]
    scene.frame_set(frame)
    cam.location = Vector(loc)
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(OUT, "pose_%s.png" % name)
    bpy.ops.render.render(write_still=True)
    print("POSE RENDERED", name, frame)

"""标准走廊模块 blockout（3.2m 模数，对齐游戏代码尺寸）。

坐标约定：X = 走廊宽，Y = 走廊延伸，Z = 向上；地面顶面 Z=0。
运行：在 Blender 4.5 里 exec 本文件，或由 MCP execute_blender_code 执行。
"""

import bpy
import math
import os

ROOT = os.environ.get("XINGFULI_ART_ROOT", r"D:/scare_game/art-source")
BLEND_PATH = os.path.join(ROOT, "blender", "scenes", "corridor_module_blockout.blend")
GLB_PATH = os.path.join(ROOT, "exports", "corridor_module_blockout.glb")
PREVIEW_PATH = os.path.join(ROOT, "references", "corridor_module_blockout_preview.png")
os.makedirs(os.path.dirname(BLEND_PATH), exist_ok=True)
os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)
os.makedirs(os.path.dirname(PREVIEW_PATH), exist_ok=True)

# ---------------- clean scene ----------------
if bpy.context.object and bpy.context.object.mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
for datablocks in (bpy.data.meshes, bpy.data.curves, bpy.data.materials,
                   bpy.data.lights, bpy.data.cameras):
    for db in list(datablocks):
        if db.users == 0:
            datablocks.remove(db)
for c in list(bpy.data.collections):
    if c.users == 0:
        bpy.data.collections.remove(c)

scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
scene.unit_settings.scale_length = 1.0
scene.render.resolution_x = 1280
scene.render.resolution_y = 720
scene.render.resolution_percentage = 100
scene.render.film_transparent = False
try:
    scene.render.engine = "BLENDER_EEVEE_NEXT"
except TypeError:
    scene.render.engine = "BLENDER_EEVEE"

col = bpy.data.collections.new("CORRIDOR_MODULE")
scene.collection.children.link(col)


def link(obj):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj


def material(name, rgb, rough=0.82, metal=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf:
        bc = bsdf.inputs.get("Base Color")
        if bc:
            bc.default_value = (*rgb, 1.0)
        r = bsdf.inputs.get("Roughness")
        if r:
            r.default_value = rough
        mt = bsdf.inputs.get("Metallic")
        if mt:
            mt.default_value = metal
    m.diffuse_color = (*rgb, 1.0)
    return m


def box(name, sx, sy, sz, x, y, z, mat, rot_z=0.0):
    hx, hy, hz = sx / 2, sy / 2, sz / 2
    verts = [
        (-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
        (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz),
    ]
    faces = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1),
             (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    mesh = bpy.data.meshes.new(name + "_mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = (x, y, z)
    obj.rotation_euler = (0, 0, rot_z)
    col.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def cyl(name, radius, depth, x, y, z, mat, axis="Z", vertices=20, smooth=True):
    rot = (0, 0, 0)
    if axis == "X":
        rot = (0, math.radians(90), 0)
    elif axis == "Y":
        rot = (math.radians(90), 0, 0)
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=vertices, radius=radius, depth=depth,
        location=(x, y, z), rotation=rot,
    )
    obj = bpy.context.object
    obj.name = name
    link(obj)
    obj.data.materials.append(mat)
    if smooth:
        for p in obj.data.polygons:
            p.use_smooth = True
    return obj


def cone(name, r1, r2, depth, x, y, z, mat):
    bpy.ops.mesh.primitive_cone_add(
        vertices=24, radius1=r1, radius2=r2, depth=depth, location=(x, y, z)
    )
    obj = bpy.context.object
    obj.name = name
    link(obj)
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def sphere(name, radius, x, y, z, mat):
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=20, ring_count=12, radius=radius, location=(x, y, z)
    )
    obj = bpy.context.object
    obj.name = name
    link(obj)
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


# ---------------- materials ----------------
mat_floor = material("MAT_FloorConcrete", (0.16, 0.15, 0.13), 0.90)
mat_wall = material("MAT_WallPlaster", (0.42, 0.39, 0.33), 0.88)
mat_ceiling = material("MAT_CeilingPlaster", (0.34, 0.32, 0.27), 0.90)
mat_door = material("MAT_DoorWood", (0.20, 0.09, 0.055), 0.70)
mat_frame = material("MAT_DoorFrame", (0.24, 0.18, 0.12), 0.80)
mat_metal = material("MAT_MeterMetal", (0.22, 0.24, 0.23), 0.45, 0.65)
mat_dark = material("MAT_MeterDark", (0.05, 0.055, 0.05), 0.60)
mat_glass = material("MAT_LampGlass", (0.95, 0.72, 0.38), 0.30)
mat_pipe = material("MAT_PipeSteel", (0.28, 0.27, 0.24), 0.50, 0.50)
mat_skirt = material("MAT_Skirting", (0.12, 0.11, 0.095), 0.85)

# ---------------- dimensions ----------------
W = 3.2
L = 3.2
H = 3.2
T = 0.16
DOOR_W = 1.24
DOOR_H = 2.38

# ---------------- shell ----------------
box("COR_Floor", W + 0.16, L + 0.16, 0.12, 0, 0, -0.06, mat_floor)
box("COR_Ceiling", W + 0.16, L + 0.16, 0.12, 0, 0, H + 0.06, mat_ceiling)

# west wall solid
box("COR_Wall_W", T, L, H, -W / 2 - T / 2, 0, H / 2, mat_wall)

# east wall with door opening (3 segments)
jamb = (L - DOOR_W) / 2
box("COR_Wall_E_S", T, jamb, H, W / 2 + T / 2, -(DOOR_W / 2 + jamb / 2), H / 2, mat_wall)
box("COR_Wall_E_N", T, jamb, H, W / 2 + T / 2, (DOOR_W / 2 + jamb / 2), H / 2, mat_wall)
box("COR_Wall_E_Lintel", T, DOOR_W, H - DOOR_H, W / 2 + T / 2, 0,
    DOOR_H + (H - DOOR_H) / 2, mat_wall)

# door frame
frame_t = 0.06
frame_d = 0.20
box("COR_DoorFrame_S", frame_d, frame_t, DOOR_H, W / 2,
    -(DOOR_W / 2 + frame_t / 2), DOOR_H / 2, mat_frame)
box("COR_DoorFrame_N", frame_d, frame_t, DOOR_H, W / 2,
    (DOOR_W / 2 + frame_t / 2), DOOR_H / 2, mat_frame)
box("COR_DoorFrame_Top", frame_d, DOOR_W + frame_t * 2, frame_t, W / 2, 0,
    DOOR_H + frame_t / 2, mat_frame)

# door leaf + handle
box("COR_DoorLeaf", 0.055, DOOR_W - 0.06, DOOR_H - 0.06, W / 2 - 0.02, 0,
    (DOOR_H - 0.06) / 2, mat_door)
cyl("COR_DoorHandle", 0.022, 0.13, W / 2 - 0.12, DOOR_W / 2 - 0.20, 1.02,
    mat_metal, axis="X")
cyl("COR_DoorHandleRose", 0.045, 0.02, W / 2 - 0.06, DOOR_W / 2 - 0.20, 1.02,
    mat_metal, axis="X")

# meter box on west wall (interaction height 1.54m)
box("COR_MeterBox", 0.14, 0.46, 0.62, -W / 2 + 0.07, 0, 1.54, mat_metal)
box("COR_MeterBoxDoor", 0.02, 0.40, 0.54, -W / 2 + 0.145, 0, 1.54, mat_metal)
cyl("COR_MeterDial", 0.085, 0.025, -W / 2 + 0.16, 0, 1.62, mat_dark, axis="X")
cyl("COR_MeterDialRim", 0.10, 0.012, -W / 2 + 0.15, 0, 1.62, mat_metal, axis="X")
box("COR_MeterHinge_Top", 0.03, 0.05, 0.04, -W / 2 + 0.155, 0.20, 1.82, mat_dark)
box("COR_MeterHinge_Bot", 0.03, 0.05, 0.04, -W / 2 + 0.155, 0.20, 1.26, mat_dark)

# ceiling lamp
cone("COR_LampShade", 0.18, 0.055, 0.14, 0, 0, H - 0.10, mat_metal)
sphere("COR_LampBulb", 0.055, 0, 0, H - 0.19, mat_glass)
cyl("COR_LampRod", 0.012, 0.18, 0, 0, H - 0.01, mat_metal, axis="Z")

# pipes along west wall near ceiling
cyl("COR_Pipe_A", 0.035, L, -W / 2 + 0.10, 0, H - 0.42, mat_pipe, axis="Y")
cyl("COR_Pipe_B", 0.028, L, -W / 2 + 0.20, 0, H - 0.56, mat_pipe, axis="Y")
cyl("COR_Pipe_Drop", 0.035, 1.2, -W / 2 + 0.10, -L / 2 + 0.35, H - 1.0,
    mat_pipe, axis="Z")
cyl("COR_Pipe_Elbow", 0.045, 0.10, -W / 2 + 0.10, -L / 2 + 0.35, H - 0.42,
    mat_pipe, axis="Z")

# skirting
box("COR_Skirting_W", 0.035, L, 0.10, -W / 2 + 0.0175, 0, 0.05, mat_skirt)
box("COR_Skirting_E_S", 0.035, jamb, 0.10, W / 2 - 0.0175,
    -(DOOR_W / 2 + jamb / 2), 0.05, mat_skirt)
box("COR_Skirting_E_N", 0.035, jamb, 0.10, W / 2 - 0.0175,
    (DOOR_W / 2 + jamb / 2), 0.05, mat_skirt)

# plaque above door
box("COR_DoorPlaque", 0.02, 0.26, 0.14, W / 2 - 0.06, 0, DOOR_H + 0.24, mat_dark)


# ---------------- lights ----------------
def area_light(name, x, y, z, energy, size, color=(1.0, 0.78, 0.52)):
    data = bpy.data.lights.new(name, type="AREA")
    data.energy = energy
    data.shape = "SQUARE"
    data.size = size
    data.color = color
    obj = bpy.data.objects.new(name, data)
    obj.location = (x, y, z)
    col.objects.link(obj)
    return obj


area_light("LGT_Ceiling_Warm", 0, 0, H - 0.24, 420, 1.4)
area_light("LGT_Door_Fill", W / 2 + 0.9, 0, 1.8, 90, 1.0, (0.55, 0.65, 0.85))
area_light("LGT_Meter_Fill", -W / 2 - 0.8, 0, 1.6, 70, 0.8, (0.9, 0.8, 0.6))
# 从走廊开口外侧补一盏冷光，避免内部纯黑
area_light("LGT_Front_Fill", 0, -3.8, 2.35, 110, 2.4, (0.62, 0.72, 0.88))

# world
world = scene.world or bpy.data.worlds.new("World")
scene.world = world
world.use_nodes = True
bg = next((n for n in world.node_tree.nodes if n.type == "BACKGROUND"), None)
if bg:
    bg.inputs[0].default_value = (0.012, 0.016, 0.018, 1.0)
    bg.inputs[1].default_value = 0.4

# camera
cam_data = bpy.data.cameras.new("PreviewCam")
cam = bpy.data.objects.new("PreviewCam", cam_data)
col.objects.link(cam)
cam.location = (0.2, -4.8, 1.72)
cam_data.lens = 32
target = bpy.data.objects.new("CamTarget", None)
col.objects.link(target)
target.location = (0, 0, 1.5)
tr = cam.constraints.new("TRACK_TO")
tr.target = target
tr.track_axis = "TRACK_NEGATIVE_Z"
tr.up_axis = "UP_Y"
scene.camera = cam

# render settings
scene.render.image_settings.file_format = "PNG"
scene.render.filepath = PREVIEW_PATH
try:
    scene.eevee.taa_render_samples = 32
except Exception:
    pass

# save + export
bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)

bpy.ops.object.select_all(action="DESELECT")
mesh_objs = [o for o in col.objects if o.type == "MESH"]
for o in mesh_objs:
    o.select_set(True)
if mesh_objs:
    bpy.context.view_layer.objects.active = mesh_objs[0]
try:
    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
    )
except TypeError:
    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH, export_format="GLB", use_selection=True
    )

print("BUILD_OK")
print("BLEND:", BLEND_PATH)
print("GLB:", GLB_PATH)
print("OBJECTS:", len(mesh_objs))

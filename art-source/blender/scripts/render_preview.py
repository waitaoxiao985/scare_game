"""渲染走廊模块 blockout 的两张预览（仅预览，不改 .blend / glb）。

用法：在 build_corridor_module.py 之后运行。
- interior：从走廊开口看进去，对齐游戏内眼高视角。
- dollhouse：隐藏东墙与天花，俯视检查体块、门洞、电表箱、管道。
"""

import bpy
import os

ROOT = os.environ.get("XINGFULI_ART_ROOT", r"D:/scare_game/art-source")
INTERIOR = os.path.join(ROOT, "references", "corridor_module_blockout_interior.png")
DOLLHOUSE = os.path.join(ROOT, "references", "corridor_module_blockout_dollhouse.png")
os.makedirs(os.path.dirname(INTERIOR), exist_ok=True)

scene = bpy.context.scene
scene.render.resolution_x = 1280
scene.render.resolution_y = 720
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
try:
    scene.eevee.taa_render_samples = 64
except Exception:
    pass

cam = bpy.data.objects.get("PreviewCam")
target = bpy.data.objects.get("CamTarget")
if not cam or not target:
    raise RuntimeError("PreviewCam / CamTarget not found; run build_corridor_module.py first")
scene.camera = cam

# 1) interior：从开口正前方看进去
cam.location = (0.2, -4.8, 1.72)
cam.data.lens = 32
target.location = (0.0, 0.0, 1.5)
scene.render.filepath = INTERIOR
bpy.ops.render.render(write_still=True)

# 2) dollhouse：拆掉近侧东墙 + 天花
hidden = []
for name in ("COR_Ceiling", "COR_Wall_E_S", "COR_Wall_E_N", "COR_Wall_E_Lintel"):
    obj = bpy.data.objects.get(name)
    if obj:
        obj.hide_render = True
        hidden.append(obj)

cam.location = (4.5, -5.5, 7.5)
cam.data.lens = 45
target.location = (0.0, 0.0, 1.2)
scene.render.filepath = DOLLHOUSE
bpy.ops.render.render(write_still=True)

for obj in hidden:
    obj.hide_render = False

print("PREVIEW_OK")
print(INTERIOR)
print(DOLLHOUSE)

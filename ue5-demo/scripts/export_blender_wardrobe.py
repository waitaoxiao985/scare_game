"""Blender -b --factory-startup -P export_blender_wardrobe.py. Never saves the source scene."""
import json
import math
from pathlib import Path
import sys

import bpy
from mathutils import Matrix

sys.path.insert(0, str(Path(__file__).resolve().parent))
import export_blender_doors_meters as fbx

SOURCE = "art-source/blender/scenes/prop_wardrobe_90s.blend"
MESHES = {"WardrobeBody": "Body", "LeftDoor": "Left", "RightDoor": "Right"}
SLOTS = {
    "M_Wood_Walnut": "M_Blender_Wardrobe_Walnut",
    "M_Wood_WornEdge": "M_Blender_Wardrobe_Worn",
    "M_Wood_Interior": "M_Blender_Wardrobe_Inside",
    "M_Brass_Tarnished": "M_Blender_Door_AgedBrass",
    "M_Keyhole_Black": "M_Blender_Door_IronDark",
}


def export():
    bpy.ops.wm.open_mainfile(filepath=str(fbx.REPO_ROOT / SOURCE))
    # The display scene has both cabinets side by side and the left leaf ajar.
    # Bake all three meshes in the same space. Authoring front -Y becomes UE +X.
    for side in ("Left", "Right"):
        bpy.data.objects[f"Wood_{side}DoorPivot"].rotation_euler.z = 0
    bpy.context.view_layer.update()
    base = bpy.data.objects["Wood_WardrobeBody"].matrix_world.translation
    transform = Matrix.Rotation(math.pi / 2, 4, 'Z') @ Matrix.Translation(-base)
    result = {"source": SOURCE, "meshes": {}, "materials": {}}
    for src, dest in MESHES.items():
        key = "SM_Blender_Wardrobe_" + dest
        obj = fbx._clone_world_mesh(bpy.data.objects["Wood_" + src], key)
        obj.data.transform(transform)
        fbx._ensure_single_uv_and_triangulate(obj)
        names = []
        for slot in obj.material_slots:
            label = slot.material.name
            slot.material.name = SLOTS.get(label, label)
            if slot.material.name not in SLOTS.values():
                raise ValueError(f"Unexpected wardrobe material {label}")
            names.append(slot.material.name)
        lo, hi, size, tris, verts = fbx._ue5_bounds_cm(obj)
        if dest == "Body":
            assert abs(lo[2]) < 1 and 200 < hi[2] < 212 and 100 < size[1] < 110
        else:
            assert lo[0] > 23 and 45 < size[1] < 50, (lo, hi)
        result["meshes"][key] = dict(fbx=key + ".fbx", material_slots=names, tris=tris, verts=verts,
                                     bounds_min_cm=lo, bounds_max_cm=hi, collision_mode="none")
        fbx._export_single_ue5_fbx(obj, fbx.OUT_DIR / (key + ".fbx"))
        print(key, lo, hi, tris)

    def save(tag, kind):
        arr = fbx._image_to_topdown_float(bpy.data.images["T_Wood_" + tag])
        if kind == "normal":
            arr = fbx._gl_normal_to_dx(arr)
        name = f"Textures/T_Wardrobe_{tag}.png"
        fbx._save_topdown_png_via_blender(arr, fbx.OUT_DIR / name, is_color=kind == "albedo")
        return name

    normal = save("Walnut_N", "normal")
    for wood in ("Walnut", "Worn"):
        maps = dict(normal=normal, albedo=save(wood + "_BC", "albedo"), roughness=save(wood + "_R", "roughness"))
        result["materials"]["M_Blender_Wardrobe_" + wood] = dict(
            master="arch", maps=maps, normal_strength=.5, roughness_mult=1.0)
    result["materials"]["M_Blender_Wardrobe_Inside"] = dict(
        result["materials"]["M_Blender_Wardrobe_Walnut"], base_tint=[.32, .28, .26], tint_strength=1.0)
    (fbx.OUT_DIR / "wardrobe.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    export()

"""
Render two 16:9 (1376x768) title-screen key-art covers for 《幸福里 404》 using actual
in-game GLB props & PBR wall plaster textures in Blender 4.5.17 Cycles:
  1. src/assets/images/_raw_cover_1f_parlor.png   -> post-processed to cover_1f_parlor_1999.jpg
  2. src/assets/images/_raw_cover_7f_rooftop.png  -> post-processed to cover_7f_rooftop_1999.jpg

Composition: natural left ~36% dark shadowed negative space for title lockup, right ~64%
rich 1999 Chinese folklore horror focal scene matching cover_corridor_404 & cover_meter_box.
"""

import math
import os
import random
import bpy
import mathutils

REPO_ROOT = r"d:\scare_game"
MODELS_DIR = os.path.join(REPO_ROOT, "public", "models")
TEXTURES_DIR = os.path.join(REPO_ROOT, "src", "assets", "textures")
OUT_DIR = os.path.join(REPO_ROOT, "src", "assets", "images")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def configure_cycles(samples=96, width=1376, height=768):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    device_set = False
    for backend in ("OPTIX", "CUDA", "HIP"):
        try:
            prefs.compute_device_type = backend
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type == backend]
            if gpus:
                for d in prefs.devices:
                    d.use = d.type == backend
                scene.cycles.device = "GPU"
                device_set = True
                print(f"[Cycles] Using {backend} GPU ({gpus[0].name})")
                break
        except Exception:
            continue
    if not device_set:
        scene.cycles.device = "CPU"

    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.cycles.volume_bounces = 1

    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"

    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.15


def import_glb(filename, location=(0, 0, 0), rotation_deg=(0, 0, 0), scale=(1, 1, 1), name_prefix="prop"):
    path = os.path.join(MODELS_DIR, filename)
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    added = [o for o in bpy.context.scene.objects if o not in before]
    parent = bpy.data.objects.new(f"{name_prefix}_root", None)
    bpy.context.scene.collection.objects.link(parent)
    parent.location = location
    parent.rotation_euler = tuple(math.radians(a) for a in rotation_deg)
    parent.scale = scale
    roots = [o for o in added if o.parent is None]
    for r in roots:
        r.parent = parent
    return parent, added


def set_camera(location, target, lens=28.0, fstop=4.0):
    cam_data = bpy.data.cameras.new("CoverCam")
    cam_data.lens = lens
    cam_data.clip_start = 0.05
    cam_data.clip_end = 150.0
    cam_obj = bpy.data.objects.new("CoverCam", cam_data)
    bpy.context.scene.collection.objects.link(cam_obj)
    cam_obj.location = location
    direction = mathutils.Vector(target) - mathutils.Vector(location)
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    cam_data.dof.use_dof = True
    cam_data.dof.focus_distance = direction.length
    cam_data.dof.aperture_fstop = fstop
    bpy.context.scene.camera = cam_obj
    return cam_obj


def add_light(name, kind, location, energy, color=(1, 1, 1), radius=0.15, rotation_deg=(0, 0, 0), spot_size_deg=60):
    ld = bpy.data.lights.new(name, type=kind)
    ld.energy = energy
    ld.color = color
    if kind == "POINT":
        ld.shadow_soft_size = radius
    elif kind == "AREA":
        ld.size = radius
    elif kind == "SPOT":
        ld.shadow_soft_size = radius
        ld.spot_size = math.radians(spot_size_deg)
        ld.spot_blend = 0.65
    lo = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(lo)
    lo.location = location
    lo.rotation_euler = tuple(math.radians(a) for a in rotation_deg)
    return lo


def add_box(name, location, scale, material=None, rotation_deg=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=location)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    obj.rotation_euler = tuple(math.radians(a) for a in rotation_deg)
    if material is not None:
        if obj.data.materials:
            obj.data.materials[0] = material
        else:
            obj.data.materials.append(material)
    return obj


def make_plaster_dado_material(name="PlasterDado", dado_z=1.18, upper_tint=(0.68, 0.60, 0.44), dado_color=(0.04, 0.11, 0.068)):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    # World-space mapping so box-projected plaster is isotropic on every wall scale
    geom = nt.nodes.new("ShaderNodeNewGeometry")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (0.36, 0.36, 0.36)
    mapping.inputs["Location"].default_value = (0.12, 0.17, 0.41)
    nt.links.new(geom.outputs["Position"], mapping.inputs["Vector"])

    alb_path = os.path.join(TEXTURES_DIR, "wall_plaster_albedo.jpg")
    nrm_path = os.path.join(TEXTURES_DIR, "wall_plaster_normal.jpg")
    rgh_path = os.path.join(TEXTURES_DIR, "wall_plaster_roughness.jpg")

    img_alb = nt.nodes.new("ShaderNodeTexImage")
    img_alb.image = bpy.data.images.load(alb_path, check_existing=True)
    img_alb.projection = "BOX"
    img_alb.projection_blend = 0.15
    nt.links.new(mapping.outputs["Vector"], img_alb.inputs["Vector"])

    img_rgh = nt.nodes.new("ShaderNodeTexImage")
    img_rgh.image = bpy.data.images.load(rgh_path, check_existing=True)
    img_rgh.image.colorspace_settings.name = "Non-Color"
    img_rgh.projection = "BOX"
    img_rgh.projection_blend = 0.15
    nt.links.new(mapping.outputs["Vector"], img_rgh.inputs["Vector"])

    img_nrm = nt.nodes.new("ShaderNodeTexImage")
    img_nrm.image = bpy.data.images.load(nrm_path, check_existing=True)
    img_nrm.image.colorspace_settings.name = "Non-Color"
    img_nrm.projection = "BOX"
    img_nrm.projection_blend = 0.15
    nt.links.new(mapping.outputs["Vector"], img_nrm.inputs["Vector"])

    mul_upper = nt.nodes.new("ShaderNodeMix")
    mul_upper.data_type = "RGBA"
    mul_upper.blend_type = "MULTIPLY"
    mul_upper.inputs["Factor"].default_value = 1.0
    mul_upper.inputs["B"].default_value = (*upper_tint, 1.0)
    nt.links.new(img_alb.outputs["Color"], mul_upper.inputs["A"])

    mul_dado = nt.nodes.new("ShaderNodeMix")
    mul_dado.data_type = "RGBA"
    mul_dado.blend_type = "MULTIPLY"
    mul_dado.inputs["Factor"].default_value = 0.9
    mul_dado.inputs["B"].default_value = (*dado_color, 1.0)
    nt.links.new(img_alb.outputs["Color"], mul_dado.inputs["A"])

    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(geom.outputs["Position"], sep.inputs["Vector"])

    gt = nt.nodes.new("ShaderNodeMath")
    gt.operation = "GREATER_THAN"
    gt.inputs[1].default_value = dado_z
    nt.links.new(sep.outputs["Z"], gt.inputs[0])

    mix_dado = nt.nodes.new("ShaderNodeMix")
    mix_dado.data_type = "RGBA"
    nt.links.new(gt.outputs["Value"], mix_dado.inputs["Factor"])
    nt.links.new(mul_dado.outputs["Result"], mix_dado.inputs["A"])
    nt.links.new(mul_upper.outputs["Result"], mix_dado.inputs["B"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 2.8
    noise.inputs["Detail"].default_value = 8.0
    nt.links.new(geom.outputs["Position"], noise.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.25
    ramp.color_ramp.elements[0].color = (0.42, 0.40, 0.36, 1.0)
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])

    mul_grime = nt.nodes.new("ShaderNodeMix")
    mul_grime.data_type = "RGBA"
    mul_grime.blend_type = "MULTIPLY"
    mul_grime.inputs["Factor"].default_value = 0.75
    nt.links.new(mix_dado.outputs["Result"], mul_grime.inputs["A"])
    nt.links.new(ramp.outputs["Color"], mul_grime.inputs["B"])
    nt.links.new(mul_grime.outputs["Result"], bsdf.inputs["Base Color"])

    rgh_map = nt.nodes.new("ShaderNodeMapRange")
    rgh_map.inputs["To Min"].default_value = 0.45
    rgh_map.inputs["To Max"].default_value = 0.94
    nt.links.new(img_rgh.outputs["Color"], rgh_map.inputs["Value"])
    nt.links.new(rgh_map.outputs["Result"], bsdf.inputs["Roughness"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.65
    bump.inputs["Distance"].default_value = 0.025
    nt.links.new(img_nrm.outputs["Color"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_terrazzo_material(name="Terrazzo1999"):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    geom = nt.nodes.new("ShaderNodeNewGeometry")
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 45.0
    nt.links.new(geom.outputs["Position"], vor.inputs["Vector"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.2
    noise.inputs["Detail"].default_value = 8.0
    nt.links.new(geom.outputs["Position"], noise.inputs["Vector"])

    ramp_c = nt.nodes.new("ShaderNodeValToRGB")
    ramp_c.color_ramp.elements[0].position = 0.25
    ramp_c.color_ramp.elements[0].color = (0.045, 0.048, 0.042, 1.0)
    ramp_c.color_ramp.elements[1].position = 0.8
    ramp_c.color_ramp.elements[1].color = (0.14, 0.135, 0.115, 1.0)
    nt.links.new(vor.outputs["Color"], ramp_c.inputs["Fac"])

    ramp_g = nt.nodes.new("ShaderNodeValToRGB")
    ramp_g.color_ramp.elements[0].position = 0.3
    ramp_g.color_ramp.elements[0].color = (0.35, 0.35, 0.35, 1.0)
    ramp_g.color_ramp.elements[1].position = 0.75
    ramp_g.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp_g.inputs["Fac"])

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 0.85
    nt.links.new(ramp_c.outputs["Color"], mix.inputs["A"])
    nt.links.new(ramp_g.outputs["Color"], mix.inputs["B"])
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])

    rgh_map = nt.nodes.new("ShaderNodeMapRange")
    rgh_map.inputs["From Min"].default_value = 0.2
    rgh_map.inputs["From Max"].default_value = 0.8
    rgh_map.inputs["To Min"].default_value = 0.25
    rgh_map.inputs["To Max"].default_value = 0.65
    nt.links.new(noise.outputs["Fac"], rgh_map.inputs["Value"])
    nt.links.new(rgh_map.outputs["Result"], bsdf.inputs["Roughness"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.15
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_wet_concrete_material(name="WetConcrete", puddles=True):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    geom = nt.nodes.new("ShaderNodeNewGeometry")
    noise_big = nt.nodes.new("ShaderNodeTexNoise")
    noise_big.inputs["Scale"].default_value = 1.15
    noise_big.inputs["Detail"].default_value = 7.0
    noise_big.inputs["Roughness"].default_value = 0.62
    nt.links.new(geom.outputs["Position"], noise_big.inputs["Vector"])

    noise_fine = nt.nodes.new("ShaderNodeTexNoise")
    noise_fine.inputs["Scale"].default_value = 22.0
    noise_fine.inputs["Detail"].default_value = 8.0
    nt.links.new(geom.outputs["Position"], noise_fine.inputs["Vector"])

    ramp_col = nt.nodes.new("ShaderNodeValToRGB")
    ramp_col.color_ramp.elements[0].position = 0.28
    ramp_col.color_ramp.elements[0].color = (0.024, 0.032, 0.040, 1.0)
    ramp_col.color_ramp.elements[1].position = 0.72
    ramp_col.color_ramp.elements[1].color = (0.095, 0.108, 0.122, 1.0)
    nt.links.new(noise_big.outputs["Fac"], ramp_col.inputs["Fac"])
    nt.links.new(ramp_col.outputs["Color"], bsdf.inputs["Base Color"])

    if puddles:
        ramp_rgh = nt.nodes.new("ShaderNodeValToRGB")
        ramp_rgh.color_ramp.elements[0].position = 0.45
        ramp_rgh.color_ramp.elements[0].color = (0.025, 0.025, 0.025, 1.0)
        ramp_rgh.color_ramp.elements[1].position = 0.56
        ramp_rgh.color_ramp.elements[1].color = (0.45, 0.45, 0.45, 1.0)
        nt.links.new(noise_big.outputs["Fac"], ramp_rgh.inputs["Fac"])
        nt.links.new(ramp_rgh.outputs["Color"], bsdf.inputs["Roughness"])
        bsdf.inputs["Coat Weight"].default_value = 0.72
        bsdf.inputs["Coat Roughness"].default_value = 0.05
    else:
        bsdf.inputs["Roughness"].default_value = 0.62
        bsdf.inputs["Coat Weight"].default_value = 0.25
        bsdf.inputs["Coat Roughness"].default_value = 0.18

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.22 if puddles else 0.45
    nt.links.new(noise_fine.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_simple_mat(name, color, roughness=0.7, metallic=0.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def setup_world(bg_color=(0.005, 0.007, 0.009), bg_strength=0.35, fog_density=0.014, fog_color=(0.06, 0.08, 0.09)):
    world = bpy.data.worlds.new("HorrorWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = (*bg_color, 1.0)
    bg.inputs["Strength"].default_value = bg_strength
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    if fog_density > 0:
        vol = nt.nodes.new("ShaderNodeVolumeScatter")
        vol.inputs["Color"].default_value = (*fog_color, 1.0)
        vol.inputs["Density"].default_value = fog_density
        vol.inputs["Anisotropy"].default_value = 0.45
        nt.links.new(vol.outputs["Volume"], out.inputs["Volume"])


def render_1f_parlor(out_png_path):
    print("=== Rendering Scene 1: 1F Old Chinese Parlor ===")
    clear_scene()
    configure_cycles(samples=96)
    setup_world(bg_color=(0.004, 0.005, 0.004), bg_strength=0.14, fog_density=0.018, fog_color=(0.14, 0.05, 0.04))

    wall_mat = make_plaster_dado_material("ParlorWall", dado_z=1.18, upper_tint=(0.66, 0.56, 0.42), dado_color=(0.035, 0.095, 0.058))
    dark_wall_mat = make_simple_mat("ForeDarkWall", (0.012, 0.017, 0.014), roughness=0.90)
    wood_frame_mat = make_simple_mat("DarkWoodFrame", (0.05, 0.025, 0.016), roughness=0.60)
    floor_mat = make_terrazzo_material("ParlorTerrazzo")
    ceil_mat = make_simple_mat("ParlorCeiling", (0.10, 0.09, 0.075), roughness=0.95)

    # Room shell
    add_box("Floor", (0.5, 0.8, -0.05), (10.0, 10.0, 0.1), floor_mat)
    add_box("Ceiling", (0.5, 0.8, 3.05), (10.0, 10.0, 0.1), ceil_mat)
    add_box("BackWall", (0.6, 3.65, 1.5), (8.5, 0.16, 3.1), wall_mat)
    add_box("RightWall", (3.15, 0.8, 1.5), (0.16, 8.5, 3.1), wall_mat)
    add_box("LeftFarWall", (-3.2, 0.8, 1.5), (0.16, 8.5, 3.1), dark_wall_mat)

    # Subtle foreground dark doorframe on the LEFT ~34% (not 66%!), letting the whole parlor breathe on the right 66%
    add_box("ForegroundPartition", (-2.65, -1.65, 1.5), (2.2, 0.24, 3.1), dark_wall_mat)
    add_box("DoorJamb", (-1.52, -1.65, 1.28), (0.10, 0.28, 2.58), wood_frame_mat)
    # Tattered red couplet on the doorway edge catching crimson grazing light
    couplet_mat = make_simple_mat("TatteredCouplet", (0.42, 0.045, 0.035), roughness=0.86)
    add_box("CoupletStrip", (-1.46, -1.56, 1.56), (0.015, 0.12, 0.96), couplet_mat)

    # Full 1F antique Chinese parlor ensemble visible across center-right & right
    import_glb("furn_rug.glb", location=(1.15, 1.15, 0.002), rotation_deg=(0, 0, 3), scale=(1.2, 1.2, 1.0), name_prefix="rug")
    import_glb("furn_console_table.glb", location=(1.10, 3.25, 0.0), rotation_deg=(0, 0, 0), name_prefix="console")
    import_glb("furn_shelf_cabinet.glb", location=(2.68, 2.55, 0.0), rotation_deg=(0, 0, -90), name_prefix="cabinet")
    import_glb("furn_screen.glb", location=(-0.38, 2.55, 0.0), rotation_deg=(0, 0, 38), name_prefix="screen")
    import_glb("furn_tea_table.glb", location=(1.18, 1.10, 0.0), rotation_deg=(0, 0, 6), name_prefix="teatable")
    # Two armchairs flanking the tea table; left chair angled slightly askew as if someone just stood up
    import_glb("furn_armchair.glb", location=(0.24, 1.15, 0.0), rotation_deg=(0, 0, 72), name_prefix="chair_L")
    import_glb("furn_armchair.glb", location=(2.14, 1.02, 0.0), rotation_deg=(0, 0, -104), name_prefix="chair_R")
    import_glb("prop_door_wood.glb", location=(3.05, -0.35, 0.0), rotation_deg=(0, 0, -90), name_prefix="door_R")

    # Hanging antique Chinese lantern — keep wooden ribs dark, only emit soft warm crimson from inside!
    lantern_pos = (1.18, 1.15, 2.08)
    _, lantern_objs = import_glb("furn_lantern.glb", location=lantern_pos, rotation_deg=(0, 0, 18), scale=(1.05, 1.05, 1.05), name_prefix="lantern")
    cord_mat = make_simple_mat("LanternCord", (0.02, 0.02, 0.02), roughness=0.8)
    add_box("LanternCord", (lantern_pos[0], lantern_pos[1], 2.78), (0.018, 0.018, 0.56), cord_mat)

    for obj in lantern_objs:
        if obj.type == "MESH" and obj.data.materials:
            for mat in obj.data.materials:
                if mat and mat.use_nodes:
                    bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
                    if bsdf:
                        # Subtle glowing crimson-amber silk instead of blown-out flat salmon
                        bsdf.inputs["Emission Color"].default_value = (0.78, 0.10, 0.04, 1.0)
                        bsdf.inputs["Emission Strength"].default_value = 0.42

    # Inner lantern candle bulb sphere so the center glows warmly through the frame
    bulb_mat = make_simple_mat("LanternBulb", (1.0, 0.25, 0.08), emission=(1.0, 0.22, 0.07), emission_strength=16.0)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.065, location=(lantern_pos[0], lantern_pos[1], lantern_pos[2] + 0.24))
    bpy.context.active_object.data.materials.append(bulb_mat)

    # Altar candles + incense censer on the console table
    candle_mat = make_simple_mat("RedCandle", (0.48, 0.035, 0.028), roughness=0.42)
    flame_mat = make_simple_mat("CandleFlame", (1.0, 0.60, 0.18), emission=(1.0, 0.38, 0.08), emission_strength=24.0)
    bronze_mat = make_simple_mat("CenserBronze", (0.09, 0.07, 0.045), roughness=0.40, metallic=0.82)
    bpy.ops.mesh.primitive_cylinder_add(radius=0.095, depth=0.14, location=(1.10, 3.22, 0.87))
    bpy.context.active_object.data.materials.append(bronze_mat)
    for cx in (0.58, 1.62):
        bpy.ops.mesh.primitive_cylinder_add(radius=0.025, depth=0.24, location=(cx, 3.20, 0.92))
        bpy.context.active_object.data.materials.append(candle_mat)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.017, location=(cx, 3.20, 1.06))
        bpy.context.active_object.scale = (0.65, 0.65, 1.7)
        bpy.context.active_object.data.materials.append(flame_mat)

    # Aged tarnished bronze/glass ancestral mirror above the console table (creepy dim reflection)
    scroll_frame_mat = make_simple_mat("ScrollFrame", (0.038, 0.018, 0.012), roughness=0.52)
    mirror_mat = bpy.data.materials.new("DustyMirror")
    mirror_mat.use_nodes = True
    mnt = mirror_mat.node_tree
    mbsdf = mnt.nodes.get("Principled BSDF")
    mbsdf.inputs["Base Color"].default_value = (0.14, 0.13, 0.10, 1.0)
    mbsdf.inputs["Metallic"].default_value = 0.88
    mgeom = mnt.nodes.new("ShaderNodeNewGeometry")
    mnoise = mnt.nodes.new("ShaderNodeTexNoise")
    mnoise.inputs["Scale"].default_value = 4.5
    mnoise.inputs["Detail"].default_value = 7.0
    mnt.links.new(mgeom.outputs["Position"], mnoise.inputs["Vector"])
    mramp = mnt.nodes.new("ShaderNodeValToRGB")
    mramp.color_ramp.elements[0].position = 0.25
    mramp.color_ramp.elements[0].color = (0.14, 0.14, 0.14, 1.0)
    mramp.color_ramp.elements[1].position = 0.78
    mramp.color_ramp.elements[1].color = (0.58, 0.58, 0.58, 1.0)
    mnt.links.new(mnoise.outputs["Fac"], mramp.inputs["Fac"])
    mnt.links.new(mramp.outputs["Color"], mbsdf.inputs["Roughness"])
    add_box("ScrollFrame", (1.10, 3.55, 1.92), (0.94, 0.05, 1.30), scroll_frame_mat)
    add_box("ScrollMirror", (1.10, 3.52, 1.92), (0.78, 0.02, 1.14), mirror_mat)

    # Eerie crimson lantern light + warm altar candle light + faint cold-green hallway bounce
    add_light("LanternCore", "POINT", (1.18, 1.15, 2.02), energy=95.0, color=(1.0, 0.19, 0.09), radius=0.20)
    add_light("CandleWarmFill", "POINT", (1.10, 2.90, 1.25), energy=36.0, color=(1.0, 0.42, 0.15), radius=0.16)
    add_light("CorridorCoolSpill", "AREA", (2.45, -1.65, 2.25), energy=22.0, color=(0.30, 0.56, 0.42), radius=0.9, rotation_deg=(50, 0, 148))
    add_light("DoorJambGraze", "SPOT", (0.25, -1.05, 2.25), energy=18.0, color=(0.95, 0.24, 0.12), radius=0.14, rotation_deg=(65, 0, 72), spot_size_deg=65)

    # Remove far-left distracting jamb strip: keep left ~34% purely dark shadow depth
    set_camera(location=(-1.02, -3.25, 1.42), target=(0.50, 1.45, 1.18), lens=30.0, fstop=4.0)

    bpy.context.scene.render.filepath = out_png_path
    bpy.ops.render.render(write_still=True)
    print(f"[Done] Saved {out_png_path}")


def render_7f_rooftop(out_png_path):
    print("=== Rendering Scene 2: 7F Rainy Midnight Rooftop Master Meter ===")
    clear_scene()
    configure_cycles(samples=96)
    setup_world(bg_color=(0.010, 0.020, 0.032), bg_strength=0.65, fog_density=0.026, fog_color=(0.07, 0.12, 0.17))

    wet_floor_mat = make_wet_concrete_material("RooftopWetSlab", puddles=True)
    damp_wall_mat = make_wet_concrete_material("RooftopDampWall", puddles=False)
    bulkhead_mat = make_simple_mat("BulkheadDark", (0.010, 0.015, 0.020), roughness=0.88)
    rust_iron_mat = make_simple_mat("RustedIron", (0.06, 0.045, 0.038), roughness=0.55, metallic=0.75)
    conduit_mat = make_simple_mat("SteelConduit", (0.10, 0.12, 0.13), roughness=0.38, metallic=0.85)
    city_mat = make_simple_mat("DistantBlock", (0.018, 0.026, 0.038), roughness=0.90)
    win_warm_mat = make_simple_mat("DistantWinWarm", (0.85, 0.58, 0.26), emission=(0.95, 0.62, 0.26), emission_strength=3.2)
    win_cold_mat = make_simple_mat("DistantWinCold", (0.35, 0.72, 0.90), emission=(0.40, 0.78, 0.95), emission_strength=2.6)

    # Wet concrete rooftop slab
    add_box("RooftopFloor", (0.6, 1.2, -0.05), (16.0, 14.0, 0.1), wet_floor_mat)

    # Left dark stairwell bulkhead placed so it only shadows left ~32% (not blocking center rooftop!)
    add_box("LeftBulkhead", (-3.15, -1.35, 1.75), (2.4, 2.2, 3.6), bulkhead_mat)

    # Right concrete utility wall holding the 7F Master Electric Meter & Breaker
    add_box("UtilityWall", (2.45, 0.55, 1.32), (0.32, 3.8, 2.65), damp_wall_mat)
    add_box("UtilityWallCap", (2.43, 0.55, 2.68), (0.42, 3.92, 0.10), damp_wall_mat)

    # Steel conduit pipes descending into master meter box
    for cy in (-0.18, -0.02, 0.14, 1.18):
        bpy.ops.mesh.primitive_cylinder_add(radius=0.022, depth=2.55, location=(2.26, cy, 1.32))
        bpy.context.active_object.data.materials.append(conduit_mat)

    # Actual prop_meterbox_90s.glb (Master 7F Meter) & prop_breaker_90s.glb on right utility wall
    import_glb("prop_meterbox_90s.glb", location=(2.12, -0.10, 1.48), rotation_deg=(0, 0, -90), scale=(1.15, 1.15, 1.15), name_prefix="master_meter")
    import_glb("prop_breaker_90s.glb", location=(2.16, 1.22, 1.38), rotation_deg=(0, 0, -90), scale=(1.02, 1.02, 1.02), name_prefix="master_breaker")

    # Small red fault LED dot on the master meter (sparks & rain streaks added delicately in post!)
    fault_mat = make_simple_mat("FaultLED", (1.0, 0.10, 0.06), emission=(1.0, 0.10, 0.06), emission_strength=32.0)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.022, location=(1.94, 0.02, 1.72))
    bpy.context.active_object.data.materials.append(fault_mat)

    # Far rooftop concrete parapet & rusted iron safety railings
    add_box("FarParapet", (0.5, 4.9, 0.42), (12.0, 0.28, 0.84), damp_wall_mat)
    add_box("TopRail", (0.5, 4.9, 1.32), (12.0, 0.045, 0.045), rust_iron_mat)
    add_box("MidRail", (0.5, 4.9, 1.05), (12.0, 0.03, 0.03), rust_iron_mat)
    for rx in (-2.0, -1.2, -0.4, 0.4, 1.2, 2.0, 2.8, 3.6):
        add_box(f"Post_{rx}", (rx, 4.9, 1.08), (0.04, 0.04, 0.48), rust_iron_mat)

    # Distant eerie Lin Suqiu silhouette standing motionless near the wet rooftop railing in rain mist
    # Pose her arms limp by her sides + uncanny broken-neck tilt (avoid rest A-pose!)
    _, ghost_objs = import_glb("lin_suqiu.glb", location=(0.25, 4.18, 0.0), rotation_deg=(0, 0, 168), scale=(0.98, 0.98, 0.98), name_prefix="ghost_far")
    for obj in ghost_objs:
        if obj.type == "ARMATURE":
            pb = obj.pose.bones
            for bname, rot in (
                ("upper_arm.L", (0.08, 0.0, -0.58)),
                ("upper_arm.R", (0.08, 0.0, 0.58)),
                ("forearm.L", (0.14, 0.0, -0.06)),
                ("forearm.R", (0.14, 0.0, 0.06)),
                ("head", (0.12, 0.0, 0.28)),
                ("spine_upper", (0.10, 0.0, 0.04)),
            ):
                if bname in pb:
                    pb[bname].rotation_mode = "XYZ"
                    pb[bname].rotation_euler = rot
            bpy.context.view_layer.update()

    # Distant 1999 concrete residential apartment blocks with muted misty windows
    win_warm_mat = make_simple_mat("DistantWinWarm", (0.75, 0.52, 0.24), emission=(0.85, 0.54, 0.22), emission_strength=0.62)
    win_cold_mat = make_simple_mat("DistantWinCold", (0.30, 0.55, 0.68), emission=(0.32, 0.58, 0.72), emission_strength=0.45)
    city_mat = make_simple_mat("DistantBlock", (0.024, 0.036, 0.052), roughness=0.92)
    rng = random.Random(4049)
    blocks = [
        (-2.8, 22.0, 4.5, 6.8, 4.0, 14.0),
        (1.8, 26.5, 5.2, 6.0, 4.5, 16.0),
        (7.8, 21.0, 4.0, 6.2, 4.2, 12.5),
        (-0.5, 34.0, 6.5, 8.5, 5.0, 18.0),
    ]
    for idx, (bx, by, bz, bw, bd, bh) in enumerate(blocks):
        add_box(f"CityBlock_{idx}", (bx, by, bz), (bw, bd, bh), city_mat)
        for wy in range(4):
            for wx in range(3):
                if rng.random() < 0.26:
                    wm = win_warm_mat if rng.random() < 0.55 else win_cold_mat
                    add_box(
                        f"Win_{idx}_{wx}_{wy}",
                        (bx - bw * 0.3 + wx * (bw * 0.28), by - bd * 0.51, bz - 2.0 + wy * 2.2),
                        (0.32, 0.05, 0.44),
                        wm,
                    )

    # Cold cyan electrical arc light illuminating master meter & reflecting vividly in wet rooftop puddles
    add_light("ArcCyanLight", "POINT", (1.62, -0.10, 1.52), energy=150.0, color=(0.36, 0.86, 1.0), radius=0.16)
    # Red fault indicator glow on upper meter face
    add_light("FaultRedGlow", "POINT", (1.76, 0.05, 1.72), energy=24.0, color=(1.0, 0.14, 0.08), radius=0.06)
    # Cold stormy sky rim (disable glossy visibility so no fake square softbox reflects in floor puddles!)
    storm_rim = add_light("StormRim", "AREA", (0.25, 6.2, 4.4), energy=165.0, color=(0.32, 0.56, 0.80), radius=4.2, rotation_deg=(-46, 0, 0))
    storm_rim.visible_glossy = False
    # Gentle graze on the breaker & wet utility wall
    util_fill = add_light("UtilityFill", "POINT", (1.10, 1.35, 2.25), energy=36.0, color=(0.44, 0.72, 0.90), radius=0.50)
    util_fill.visible_glossy = False

    # Sweeping rooftop view: left ~34% dark stairwell/night sky, center-right wet rooftop + ghost + city, far-right master meter!
    set_camera(location=(-0.95, -3.55, 1.46), target=(0.75, 1.35, 1.24), lens=26.0, fstop=4.5)

    bpy.context.scene.render.filepath = out_png_path
    bpy.ops.render.render(write_still=True)
    print(f"[Done] Saved {out_png_path}")


if __name__ == "__main__":
    os.makedirs(OUT_DIR, exist_ok=True)
    render_1f_parlor(os.path.join(OUT_DIR, "_raw_cover_1f_parlor.png"))
    render_7f_rooftop(os.path.join(OUT_DIR, "_raw_cover_7f_rooftop.png"))

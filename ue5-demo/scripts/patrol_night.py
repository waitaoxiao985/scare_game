"""UE editor art pass for the three playable tapes. Can refresh existing maps in place.
Use -ExecutePythonScript=.../patrol_night.py or the regular map builders.
Only architecture, the patrol PPV, existing practicals and static dressing are touched.
"""
import sys
import subprocess
from pathlib import Path
from functools import lru_cache

SCRIPT = Path(__file__).resolve()
sys.path.insert(0, str(SCRIPT.parent))
import unreal as ue
import build_pt_demo as ctx

MAPS = {1: "L_1F_PTDemo", 2: "L_2F_BeanMill", 6: "L_6F_Prologue"}
MAT = "/Game/Materials/PatrolNight"
TEX = "/Game/Textures/PatrolNight"
BASE = "/Game/Materials/Instances/MI_"
# Existing normals, AO, wet switches, and MPC links stay on the parent instances.
FINISHES = {
    "Wall_PlasterUpper": ("Lime", .36, .92, .14),
    "Wall_PlasterDamaged": ("Seep", .39, .95, .13),
    "Wall_WainscotDamp": ("Paint", .61, .69, .06),
    "Ceiling_ConcreteMold": ("Seep", .45, .94, .10),
    "Floor_TerrazzoWorn": ("Chip", .28, .65, .07),
    "Floor_TerrazzoWetPuddle": ("Chip", .23, .56, .05),
}
ED = ue.MaterialEditingLibrary


def asset(path):
    obj = ctx.asset_load(path)
    if obj is None:
        raise RuntimeError("PatrolNight missing " + path)
    return obj


def instance(name, parent, texture=None, **params):
    mi = ctx.create_material_instance("MI_Night_" + name, MAT, asset(parent))
    if texture:
        slot, tex = texture
        ED.set_material_instance_texture_parameter_value(mi, slot, tex)
    for key, val in params.items():
        if isinstance(val, tuple):
            ED.set_material_instance_vector_parameter_value(mi, key, ue.LinearColor(*val, 1.))
        else:
            ED.set_material_instance_scalar_parameter_value(mi, key, float(val))
    ED.update_material_instance(mi)
    ctx.asset_save_loaded(mi, only_if_is_dirty=False)
    return mi


def _build_basin_water_master(wave_tex):
    """Lightweight opaque dual-panner ripple water material for 1F/6F sinks & 2F bathhouse (near-zero GPU cost)."""
    mat = ctx.get_or_create_asset("M_Night_BasinWater", MAT, ue.Material, ue.MaterialFactoryNew())
    ED.delete_all_material_expressions(mat)
    ctx.safe_set_prop(mat, "blend_mode", ue.BlendMode.BLEND_OPAQUE)
    ctx.safe_set_prop(mat, "shading_model", ue.MaterialShadingModel.MSM_DEFAULT_LIT)
    ctx.safe_set_prop(mat, "two_sided", False)

    tint = ctx.create_vector_param(mat, "WaterTint", (0.014, 0.032, 0.038, 1.0), -640, -260)
    metal = ctx.create_scalar_param(mat, "WaterMetallic", 0.02, -640, -100)
    spec = ctx.create_scalar_param(mat, "WaterSpecular", 0.82, -640, 0)
    rough = ctx.create_scalar_param(mat, "WaterRoughness", 0.055, -640, 100)
    rip_str = ctx.create_scalar_param(mat, "RippleStrength", 0.30, -320, 440)

    uv_raw = ED.create_material_expression(mat, ue.MaterialExpressionTextureCoordinate, -1180, 260)
    c_t1 = ED.create_material_expression(mat, ue.MaterialExpressionConstant2Vector, -1180, 160)
    ctx.safe_set_prop(c_t1, "r", 2.3)
    ctx.safe_set_prop(c_t1, "g", 2.3)
    uv1 = ED.create_material_expression(mat, ue.MaterialExpressionMultiply, -980, 180)
    ED.connect_material_expressions(uv_raw, "", uv1, "A")
    ED.connect_material_expressions(c_t1, "", uv1, "B")
    pan1 = ED.create_material_expression(mat, ue.MaterialExpressionPanner, -800, 180)
    ctx.safe_set_prop(pan1, "speed_x", 0.018)
    ctx.safe_set_prop(pan1, "speed_y", 0.013)
    ED.connect_material_expressions(uv1, "", pan1, "Coordinate")
    smp1 = ctx.create_tex_param(mat, "WaveNormalTex", wave_tex, ue.MaterialSamplerType.SAMPLERTYPE_NORMAL, -580, 180)
    ED.connect_material_expressions(pan1, "", smp1, "UVs")

    c_t2 = ED.create_material_expression(mat, ue.MaterialExpressionConstant2Vector, -1180, 380)
    ctx.safe_set_prop(c_t2, "r", 3.6)
    ctx.safe_set_prop(c_t2, "g", 3.6)
    uv2 = ED.create_material_expression(mat, ue.MaterialExpressionMultiply, -980, 360)
    ED.connect_material_expressions(uv_raw, "", uv2, "A")
    ED.connect_material_expressions(c_t2, "", uv2, "B")
    pan2 = ED.create_material_expression(mat, ue.MaterialExpressionPanner, -800, 360)
    ctx.safe_set_prop(pan2, "speed_x", -0.014)
    ctx.safe_set_prop(pan2, "speed_y", 0.019)
    ED.connect_material_expressions(uv2, "", pan2, "Coordinate")
    smp2 = ctx.create_tex_param(mat, "WaveNormalTex2", wave_tex, ue.MaterialSamplerType.SAMPLERTYPE_NORMAL, -580, 360)
    ED.connect_material_expressions(pan2, "", smp2, "UVs")

    blend_n = ED.create_material_expression(mat, ue.MaterialExpressionLinearInterpolate, -360, 260)
    ctx.safe_set_prop(blend_n, "const_alpha", 0.5)
    ED.connect_material_expressions(smp1, "RGB", blend_n, "A")
    ED.connect_material_expressions(smp2, "RGB", blend_n, "B")
    norm_n = ED.create_material_expression(mat, ue.MaterialExpressionNormalize, -200, 260)
    ED.connect_material_expressions(blend_n, "", norm_n, "")

    flat_n = ED.create_material_expression(mat, ue.MaterialExpressionConstant3Vector, -360, 140)
    ctx.safe_set_prop(flat_n, "constant", ue.LinearColor(0.0, 0.0, 1.0, 1.0))
    final_n = ED.create_material_expression(mat, ue.MaterialExpressionLinearInterpolate, -40, 240)
    ED.connect_material_expressions(flat_n, "", final_n, "A")
    ED.connect_material_expressions(norm_n, "", final_n, "B")
    ED.connect_material_expressions(rip_str, "", final_n, "Alpha")

    ED.connect_material_property(tint, "RGB", ue.MaterialProperty.MP_BASE_COLOR)
    ED.connect_material_property(metal, "", ue.MaterialProperty.MP_METALLIC)
    ED.connect_material_property(spec, "", ue.MaterialProperty.MP_SPECULAR)
    ED.connect_material_property(rough, "", ue.MaterialProperty.MP_ROUGHNESS)
    ED.connect_material_property(final_n, "", ue.MaterialProperty.MP_NORMAL)
    ED.layout_material_expressions(mat)
    if hasattr(ctx, "_set_material_usage_flags"):
        ctx._set_material_usage_flags(mat, nanite=True, instanced_static_meshes=True)
    ctx._safe_recompile_material(mat)
    ctx.asset_save_loaded(mat, only_if_is_dirty=False)
    return mat


def _build_exterior_backdrop_master(default_tex):
    """Lightweight unlit moody 1999 rainy-night exterior panorama material (zero extra lighting cost)."""
    mat = ctx.get_or_create_asset("M_Night_ExteriorBackdrop", MAT, ue.Material, ue.MaterialFactoryNew())
    ED.delete_all_material_expressions(mat)
    ctx.safe_set_prop(mat, "blend_mode", ue.BlendMode.BLEND_OPAQUE)
    ctx.safe_set_prop(mat, "shading_model", ue.MaterialShadingModel.MSM_UNLIT)
    ctx.safe_set_prop(mat, "two_sided", True)

    tex_p = ctx.create_tex_param(mat, "BackdropTex", default_tex, ue.MaterialSamplerType.SAMPLERTYPE_COLOR, -560, -80)
    tint_p = ctx.create_vector_param(mat, "BackdropTint", (0.86, 0.94, 1.0, 1.0), -560, 140)
    bright_p = ctx.create_scalar_param(mat, "BackdropBrightness", 0.68, -320, 220)

    mul1 = ED.create_material_expression(mat, ue.MaterialExpressionMultiply, -280, -40)
    ED.connect_material_expressions(tex_p, "RGB", mul1, "A")
    ED.connect_material_expressions(tint_p, "RGB", mul1, "B")
    mul2 = ED.create_material_expression(mat, ue.MaterialExpressionMultiply, -100, 20)
    ED.connect_material_expressions(mul1, "", mul2, "A")
    ED.connect_material_expressions(bright_p, "", mul2, "B")

    ED.connect_material_property(mul2, "", ue.MaterialProperty.MP_EMISSIVE_COLOR)
    ED.layout_material_expressions(mat)
    if hasattr(ctx, "_set_material_usage_flags"):
        ctx._set_material_usage_flags(mat, nanite=False, instanced_static_meshes=True)
    ctx._safe_recompile_material(mat)
    ctx.asset_save_loaded(mat, only_if_is_dirty=False)
    return mat


@lru_cache(maxsize=1)
def prepare():
    subprocess.run(["python", "-B", str(SCRIPT.with_name("patrol_surfaces.py"))],
                   timeout=120, check=True)
    ctx.ensure_dir(MAT)
    ctx.ensure_dir(TEX)
    sheets = {}
    root = ctx.PROJECT_DIR
    for path in sorted((root/"RawAssets/PatrolNight").glob("*.png")):
        if path.stem == "Reed":
            continue
        name = "T_Night_" + path.stem
        outfile = root/"Content/Textures/PatrolNight"/(name+".uasset")
        is_normal = (path.stem == "WaterWaveNormal")
        if not outfile.exists() or path.stat().st_mtime > outfile.stat().st_mtime:
            tex = ctx.run_import_task(path, TEX, name)
            if not tex:
                raise RuntimeError("Import failed: " + name)
            if is_normal and hasattr(ctx, "configure_imported_texture"):
                ctx.configure_imported_texture(tex, "normal", "directx", max_size_override=256)
            else:
                tex.set_editor_property("srgb", True)
                ctx.asset_save_loaded(tex, only_if_is_dirty=False)
        sheets[path.stem] = asset(TEX + "/" + name)
    mats = {}
    for key, (tile, normal, rough, add) in FINISHES.items():
        extra = dict(WetRoughness=.085, WetNormalFlatten=.90) if key == "Floor_TerrazzoWetPuddle" else {}
        mats[key] = instance(key, BASE+key, ("AlbedoTex", sheets[tile]), TintStrength=0,
                             NormalStrength=normal, RoughnessMult=rough, RoughnessAdd=add,
                             AOStrength=.24, UV_Tiling_U=1., UV_Tiling_V=1., **extra)
    mats["Granite"] = instance("Granite", BASE+"Concrete_StructuralDamp", ("AlbedoTex", sheets["Granite"]),
                              TintStrength=0, NormalStrength=.68, RoughnessMult=.86, RoughnessAdd=.08,
                              UV_Tiling_U=1., UV_Tiling_V=.32)
    for name in ("Office", "Month", "Tailor", "Mill", "Safety", "DutyLog"):
        mats[name] = instance(name, "/Game/Materials/Master/M_Enamel_Plaque_Card",
                              ("PlaqueAlbedo", sheets[name]), PlaqueTint=(.91,.94,.90),
                              PlaqueMetallic=.06, PlaqueRoughness=.82)
    mats["Emissive_Bulb_WarmPool"] = instance("Emissive_Bulb_WarmPool", BASE+"Emissive_Bulb_WarmPool",
                                             EmissiveTint=(.76,.86,.73), EmissiveIntensity=5.2)
    # Lightweight animated water surface for 1F/6F sinks & 2F bathhouse (set RippleStrength=0 for static fallback)
    m_water = _build_basin_water_master(sheets["WaterWaveNormal"])
    mats["BasinWater"] = instance("BasinWater", m_water.get_path_name().split(".")[0],
                                  ("WaveNormalTex", sheets["WaterWaveNormal"]),
                                  WaterTint=(.014, .034, .040), WaterRoughness=.055,
                                  WaterSpecular=.82, WaterMetallic=.02, RippleStrength=.30)
    ED.set_material_instance_texture_parameter_value(mats["BasinWater"], "WaveNormalTex2", sheets["WaterWaveNormal"])
    ED.update_material_instance(mats["BasinWater"])
    ctx.asset_save_loaded(mats["BasinWater"], only_if_is_dirty=False)

    # Rich rainy-night tenement courtyard & narrow lightwell exterior backdrop materials
    m_bg = _build_exterior_backdrop_master(sheets["CourtyardNight"])
    bg_parent = m_bg.get_path_name().split(".")[0]
    mats["CourtyardBackdrop"] = instance("CourtyardBackdrop", bg_parent,
                                         ("BackdropTex", sheets["CourtyardNight"]),
                                         BackdropTint=(.86, .95, 1.0), BackdropBrightness=.72)
    mats["LightwellBackdrop"] = instance("LightwellBackdrop", bg_parent,
                                         ("BackdropTex", sheets["LightwellNight"]),
                                         BackdropTint=(.82, .92, .98), BackdropBrightness=.64)

    # Physically recognizable translucent rainy window glass (not invisible air, not opaque blue wall sticker!)
    mats["RainWindowGlass"] = instance("RainWindowGlass", "/Game/Materials/Master/M_Glass_Dirty",
                                       GlassTint=(.16, .25, .28), GlassMetallic=.04, GlassSpecular=.88,
                                       GrimeScale=.0055, GlassRoughnessMin=.04, GlassRoughnessMax=.17,
                                       GlassOpacityMin=.24, GlassOpacityMax=.40,
                                       RainSheenColor=(.48, .72, .88), RainSheenIntensity=.34)
    return mats


def grade(volume, floor):
    """Directly edit the existing unbound volume so F2 retains its blendable and weight."""
    s = volume.get_editor_property("settings")
    values = dict(
        auto_exposure_method=ue.AutoExposureMethod.AEM_HISTOGRAM,
        auto_exposure_min_brightness=1.45, auto_exposure_max_brightness=1.8,
        auto_exposure_bias={1:-.58, 2:-.78, 6:-.54}[floor],
        local_exposure_highlight_contrast_scale=.68, local_exposure_shadow_contrast_scale=.87,
        color_contrast=ue.Vector4(.985,.985,.985,1.),
        color_saturation=ue.Vector4(.73,.78,.76,1.),
        color_gain_shadows=ue.Vector4(.80,1.01,1.09,1.),
        color_gain_midtones=ue.Vector4(.92,.99,1.,1.),
        color_gain_highlights=ue.Vector4(.99,1.,.96,1.),
        color_offset_shadows=ue.Vector4(.0023,.0038,.0042,0.),
        film_slope=.84, film_toe=.49, film_shoulder=.21, film_black_clip=0.,
        vignette_intensity=.34, bloom_intensity=.29, bloom_threshold=1.35,
        film_grain_intensity=.025, motion_blur_amount=0., scene_fringe_intensity=0.,
        ambient_occlusion_intensity=.73, ambient_occlusion_radius=85.,
        lumen_reflection_quality=1., lumen_scene_lighting_quality=1.)
    for key, val in values.items():
        s.set_editor_property("override_"+key, True)
        s.set_editor_property(key, val)
    volume.set_editor_property("settings", s)


def practical(actor, label, floor):
    """Keep the blueprint-controlled intensities, ranges, and power groups intact while eliminating phantom floor orbs."""
    if not isinstance(actor, ue.PointLight) and not isinstance(actor, ue.SpotLight):
        return
    c = actor.get_component_by_class(ue.PointLightComponent)
    if not c:
        return
    if floor == 2:
        if not label.startswith("Case02_") or "RealWin" in label or "Moon" in label:
            return
        pos = actor.get_actor_location()
        x,y,z = round(pos.x), round(pos.y), round(pos.z)
        is_fixture = ("MillLight" in label) or ("BackLight" in label) or (z == 270)
        if "MillLight" in label:
            k, cd = 3950, 92
        elif "BackLight" in label:
            k, cd = 4800, 82
        elif z == 270:
            # Alternating dead bays and live runs. Keep the original cast-shadow budget.
            k, cd = ((6600, 17) if (x//320 + y//320)%3 else (3900, 11))
            if x in (-1600, -1280, -960) and abs(y) <= 320:
                k, cd = 6500, 6
            elif (x,y) == (320,0):
                k, cd = 4300, 17
        elif z == 244:
            k, cd = 3930, 14
        elif z == 174:
            # Cool spill over the stone mill keeps the spinning yoke and plate readable after Cut.
            k, cd = 7000, 26
        elif z == 209:
            # Meter accent lamps stay legible even after 203 BackLight shuts off.
            k, cd = 5600, 22
        elif z == 219:
            k, cd = 7300, 27
        elif z == 184:
            k, cd = 5750, 11
        elif z == 120:
            # Subtle warm glint over the 201/202 key tables without flooding the room.
            k, cd = 3650, 4.5
        else:
            k, cd = 5000, 13
        c.set_editor_property("intensity", float(cd))
        # Realistic tiny bulb source radius on ceiling fixtures; 0 radius + low specular on fill accents -> zero phantom floor discs!
        c.set_editor_property("source_radius", 2.6 if is_fixture else 0.0)
        ctx.safe_set_prop(c, "specular_scale", 0.72 if is_fixture else 0.22)
    else:
        if not label.startswith(("Light_", "Spot_")) or "Moon" in label or "Flicker" in label or "RealWin" in label or "Streetlamp" in label:
            return
        if not c.get_editor_property("use_temperature"):
            return
        if any(key in label for key in ("Duty", "Desk", "RoomA", "101", "601", "Ember", "404Interior")):
            k = 3650
        elif any(key in label for key in ("Foyer", "SouthEntry", "LowerCross", "404Corr", "Center", "MainCenter", "WestLink")):
            k = 5550
        else:
            k = 6000
        # Eliminate oversized circular white specular reflections on wet puddles from indoor lights
        cur_sr = float(ctx.safe_get_prop(c, "source_radius", 3.0) or 3.0)
        if label.startswith("Spot_") and "Hero" not in label:
            c.set_editor_property("source_radius", min(cur_sr, 1.8))
            ctx.safe_set_prop(c, "specular_scale", 0.25)
        elif cur_sr > 3.0:
            c.set_editor_property("source_radius", 2.8)
    c.set_editor_property("temperature", float(k))
    c.set_editor_property("light_color", ctx.make_rgb_color(*( (208,239,240) if k>6100 else
                                                         (223,249,231) if k>=5000 else (255,247,231) )))


def apply(floor):
    world = ctx.get_subsystem("UnrealEditorSubsystem").get_editor_world()
    if world.get_path_name().split(".")[0] != "/Game/Maps/"+MAPS[floor]:
        raise RuntimeError("Refused to dress a different map")
    editor = ctx.get_subsystem("EditorActorSubsystem")
    actors = editor.get_all_level_actors()
    tag = "Case02_Night_" if floor == 2 else "Night_"
    old = [a for a in actors if a.get_actor_label().startswith(tag)]
    if old:
        editor.destroy_actors(old)
    mats = prepare()
    count = 0
    volumes = 0
    for a in editor.get_all_level_actors():
        label = a.get_actor_label()
        if label in ("Case02_Grade", f"PPV_{floor}F_HorrorGrade"):
            grade(a, floor)
            volumes += 1
        practical(a, label, floor)
        if not isinstance(a, ue.StaticMeshActor) and a.get_class() != ue.Actor.static_class():
            continue
        is_window_actor = ("Window" in label) or ("RealWin_" in label)
        for sm in a.get_components_by_class(ue.StaticMeshComponent):
            for idx in range(sm.get_num_materials()):
                mat = sm.get_material(idx)
                if not mat:
                    continue
                mname = mat.get_name()
                key = mname.removeprefix("MI_").removeprefix("Night_")
                if key in FINISHES or key=="Emissive_Bulb_WarmPool":
                    sm.set_material(idx, mats[key])
                    count += 1
                elif label == "Case02_Stone":
                    sm.set_material(idx, mats["Granite"])
                elif is_window_actor and mname in ("MI_Glass_Dirty", "MI_Night_RainWindowGlass"):
                    sm.set_material(idx, mats["RainWindowGlass"])
                    count += 1
                elif ("WetSheen" in label or "BathPool_Water" in label) and mname in ("MI_Exterior_WindowDark", "MI_Night_BasinWater"):
                    sm.set_material(idx, mats["BasinWater"])
                    count += 1
    if volumes != 1 or count == 0:
        raise RuntimeError(f"Missing patrol settings on {floor}F: {volumes}, {count}")
    import patrol_dressing
    patrol_dressing.dress(floor, tag, mats)
    ue.log(f"[Night] {floor}F materials={count}, volumes={volumes}")


def refresh():
    sub = ctx.get_subsystem("LevelEditorSubsystem")
    for floor, level in MAPS.items():
        if not sub.load_level("/Game/Maps/"+level):
            raise RuntimeError("Load failure: " + level)
        apply(floor)
        if not sub.save_current_level():
            raise RuntimeError("Save failure: " + level)
        ue.log("[Night] saved "+level)
    ue.log("[Night] complete")


if __name__ == "__main__":
    refresh()

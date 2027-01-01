#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Xingfuli 404 (1999) - Modular Non-Lethal Spooky Atmospheric Micro-Event Director.

Builds & spawns `BP_SpookyEventDirector` (reusable across 1F, 6F, and optionally 2F) with
8 restrained, zero-death, zero-task-interference horror micro-events on a randomized 38-78s
cooldown (never overlapping Red-Lamp, Opera, Blackout, Inspect, Pause, Wardrobe, Wake-Up, or
active Ghost Chase/Sniff):
  0: Corridor Bulb Burst & Drop (surge -> glass pop SFX -> dark bulb + shards drop -> brief outage -> dim recovery)
  1: Wind-Blown Paper Flutter (3 aged sheets lift & drift across corridor w/ spatial paper rustle)
  2: Self-Turning Doorknob & Door Creak Ajar (unlocked closed door rattles then creaks ~18 deg ajar, stays interactable)
  3: Wall Black-Blood Seepage (glossy wet crimson-black drip streaks ooze down a real nearby wall w/ wet drip SFX)
  4: Phantom Door Knocks / Scratches (3 spatial knocks + slow fingernail scratch behind a closed door ahead)
  5: Overhead Lamp Violent Sway (ceiling pendant fixture swings dramatically casting sweeping corridor shadows)
  6: Close-Corner Phantom Footsteps + Brief Flashlight Dip (3 approaching damp steps + 0.35s non-draining flicker)
  7: Distant T-Junction Shadow Silhouette (fleeting dark humanoid figure glides silently across far corridor & vanishes)

QA Verification Hooks (on BP_SpookyEventDirector):
  - `ForceEventIndex` (int, instance-editable, default -1; set 0..7 to fire immediately & auto-reset to -1)
  - Custom Events `TriggerEvent0` .. `TriggerEvent7` (callable via UE5 console `ke * TriggerEventN`)
  - Telemetry: `ActiveEventIndex`, `LastEventIndex`, `EventElapsed`, `TriggeredEventsCount`
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Sequence, Tuple

try:
    import unreal  # type: ignore
except ImportError:
    unreal = None  # type: ignore


SPOOKY_EVENT_NAMES: Tuple[str, ...] = (
    "BulbBurstAndDrop",
    "WindBlownPaperFlutter",
    "SelfTurningDoorCreakAjar",
    "WallBlackBloodSeepage",
    "PhantomDoorKnocksScratches",
    "OverheadLampViolentSway",
    "CloseCornerFootstepsFlashDip",
    "DistantShadowSilhouette",
)

INITIAL_COOLDOWN_RANGE: Tuple[float, float] = (26.0, 44.0)
REPEAT_COOLDOWN_RANGE: Tuple[float, float] = (38.0, 78.0)


def _math2(ed: Any, bel: Any, fn: str, a_pin: Any, b_val: Any, tag: str, ctx: Any) -> Any:
    n = ed.add_call_function_node(f"/Script/Engine.KismetMathLibrary.{fn}")
    # Wire pin connections BEFORE setting string defaults so UE5 promotable operators resolve type first!
    if not isinstance(a_pin, str):
        ctx._bp_wire(a_pin, bel.find_input_pin(n, "A"), f"{tag}.A")
    if not isinstance(b_val, str):
        ctx._bp_wire(b_val, bel.find_input_pin(n, "B"), f"{tag}.B")
    if isinstance(a_pin, str):
        ctx._bp_set_pin(n, "A", a_pin)
    if isinstance(b_val, str):
        ctx._bp_set_pin(n, "B", b_val)
    return bel.find_result_pin(n)


def _not_b(ed: Any, bel: Any, pin: Any, tag: str, ctx: Any) -> Any:
    n = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
    ctx._bp_wire(pin, bel.find_input_pin(n, "A"), f"{tag}.Not")
    return bel.find_result_pin(n)


def _clamp_f(ed: Any, bel: Any, val_pin: Any, lo: str, hi: str, tag: str, ctx: Any) -> Any:
    n = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FClamp")
    ctx._bp_wire(val_pin, bel.find_input_pin(n, "Value"), f"{tag}.V")
    ctx._bp_set_pin(n, "Min", lo)
    ctx._bp_set_pin(n, "Max", hi)
    return bel.find_result_pin(n)


def _play_at_vec(
    ed: Any, bel: Any, in_exec: Any, snd_var: str, loc_pin: Any, vol: str, pitch: str, tag: str, ctx: Any
) -> Any:
    n_pl = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySoundAtLocation")
    ctx._bp_wire_all(in_exec if isinstance(in_exec, list) else [in_exec], bel.find_execute_pin(n_pl), f"{tag}.Play")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(snd_var)), bel.find_input_pin(n_pl, "Sound"), f"{tag}.Snd")
    ctx._bp_wire(loc_pin, bel.find_input_pin(n_pl, "Location"), f"{tag}.Loc")
    ctx._bp_set_pin(n_pl, "VolumeMultiplier", vol)
    ctx._bp_set_pin(n_pl, "PitchMultiplier", pitch)
    return bel.find_then_pin(n_pl)


def _build_simple_material(
    ctx: Any,
    mat_name: str,
    rgb: Tuple[float, float, float],
    roughness: float,
    specular: float = 0.5,
    metallic: float = 0.0,
    emissive_rgb: Optional[Tuple[float, float, float]] = None,
) -> Any:
    """Create or cache a minimal, zero-warning opaque material for spooky micro-event props."""
    def _maker() -> Any:
        mel = unreal.MaterialEditingLibrary
        ctx.ensure_dir(ctx.MAT_MASTER_DIR)
        mat = ctx.get_or_create_asset(
            mat_name,
            ctx.MAT_MASTER_DIR,
            unreal.Material,
            unreal.MaterialFactoryNew(),
        )
        mel.delete_all_material_expressions(mat)
        c_col = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -360, -140)
        ctx.safe_set_prop(c_col, "constant", unreal.LinearColor(rgb[0], rgb[1], rgb[2], 1.0))
        mel.connect_material_property(c_col, "", unreal.MaterialProperty.MP_BASE_COLOR)

        c_r = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -360, 40)
        ctx.safe_set_prop(c_r, "r", float(roughness))
        mel.connect_material_property(c_r, "", unreal.MaterialProperty.MP_ROUGHNESS)

        c_s = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -360, 120)
        ctx.safe_set_prop(c_s, "r", float(specular))
        mel.connect_material_property(c_s, "", unreal.MaterialProperty.MP_SPECULAR)

        if metallic > 0.001:
            c_m = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -360, 200)
            ctx.safe_set_prop(c_m, "r", float(metallic))
            mel.connect_material_property(c_m, "", unreal.MaterialProperty.MP_METALLIC)

        if emissive_rgb is not None:
            c_e = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -360, 280)
            ctx.safe_set_prop(c_e, "constant", unreal.LinearColor(emissive_rgb[0], emissive_rgb[1], emissive_rgb[2], 1.0))
            mel.connect_material_property(c_e, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)

        mel.layout_material_expressions(mat)
        ctx._safe_recompile_material(mat)
        ctx.asset_save_loaded(mat, only_if_is_dirty=False)
        return mat

    return ctx._build_or_load_master(mat_name, _maker, extra_fp=f"spooky_v1_{rgb}_{roughness}_{specular}_{metallic}")


def _ensure_blood_drip_material(ctx: Any) -> Any:
    """Import T_Spooky_BloodDrip + dedicated T_Spooky_BloodMask & build BLEND_MASKED seepage material."""
    tex_src = ctx.PROJECT_DIR / "RawAssets" / "SpookyEvents" / "T_Spooky_BloodDrip.png"
    mask_src = ctx.PROJECT_DIR / "RawAssets" / "SpookyEvents" / "T_Spooky_BloodMask.png"
    tex_dest_dir = "/Game/Textures/SpookyEvents"
    ctx.ensure_dir(tex_dest_dir)
    drip_tex = None
    mask_tex = None
    if tex_src.is_file():
        drip_tex = ctx.run_import_task(tex_src, tex_dest_dir, "T_Spooky_BloodDrip")
        if drip_tex is not None:
            ctx.safe_set_prop(drip_tex, "srgb", True)
            ctx.safe_set_prop(drip_tex, "compression_no_alpha", False)
            if hasattr(unreal, "TextureAddress"):
                ctx.safe_set_prop(drip_tex, "address_x", unreal.TextureAddress.TA_CLAMP)
                ctx.safe_set_prop(drip_tex, "address_y", unreal.TextureAddress.TA_CLAMP)
            ctx.asset_save_loaded(drip_tex, only_if_is_dirty=False)
    if mask_src.is_file():
        mask_tex = ctx.run_import_task(mask_src, tex_dest_dir, "T_Spooky_BloodMask")
        if mask_tex is not None:
            ctx.safe_set_prop(mask_tex, "srgb", False)
            if hasattr(unreal, "TextureAddress"):
                ctx.safe_set_prop(mask_tex, "address_x", unreal.TextureAddress.TA_CLAMP)
                ctx.safe_set_prop(mask_tex, "address_y", unreal.TextureAddress.TA_CLAMP)
            ctx.asset_save_loaded(mask_tex, only_if_is_dirty=False)
    if drip_tex is None or mask_tex is None:
        return _build_simple_material(ctx, "M_Spooky_BlackBlood", (0.042, 0.004, 0.004), 0.14, specular=0.82, metallic=0.04)

    def _maker() -> Any:
        mel = unreal.MaterialEditingLibrary
        ctx.ensure_dir(ctx.MAT_MASTER_DIR)
        mat = ctx.get_or_create_asset(
            "M_Spooky_BlackBlood",
            ctx.MAT_MASTER_DIR,
            unreal.Material,
            unreal.MaterialFactoryNew(),
        )
        mel.delete_all_material_expressions(mat)
        ctx.safe_set_prop(mat, "blend_mode", unreal.BlendMode.BLEND_MASKED)
        ctx.safe_set_prop(mat, "two_sided", True)
        ctx.safe_set_prop(mat, "opacity_mask_clip_value", 0.34)

        tex_col = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -420, -180)
        ctx.safe_set_prop(tex_col, "texture", drip_tex)
        if hasattr(unreal, "MaterialSamplerType"):
            ctx.safe_set_prop(tex_col, "sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_COLOR)
        mel.connect_material_property(tex_col, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)

        # Dedicated grayscale mask texture wired via "R" -> MP_OPACITY_MASK (100% immune to alpha compression/pin quirks!)
        tex_msk = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -420, 40)
        ctx.safe_set_prop(tex_msk, "texture", mask_tex)
        if hasattr(unreal, "MaterialSamplerType"):
            ctx.safe_set_prop(tex_msk, "sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)
        mel.connect_material_property(tex_msk, "R", unreal.MaterialProperty.MP_OPACITY_MASK)

        c_r = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -360, 220)
        ctx.safe_set_prop(c_r, "r", 0.14)
        mel.connect_material_property(c_r, "", unreal.MaterialProperty.MP_ROUGHNESS)

        c_s = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -360, 300)
        ctx.safe_set_prop(c_s, "r", 0.85)
        mel.connect_material_property(c_s, "", unreal.MaterialProperty.MP_SPECULAR)

        c_m = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -360, 380)
        ctx.safe_set_prop(c_m, "r", 0.04)
        mel.connect_material_property(c_m, "", unreal.MaterialProperty.MP_METALLIC)

        mel.layout_material_expressions(mat)
        ctx._safe_recompile_material(mat)
        ctx.asset_save_loaded(mat, only_if_is_dirty=False)
        return mat

    return ctx._build_or_load_master("M_Spooky_BlackBlood", _maker, extra_fp="spooky_blood_masked_v4")


def ensure_spooky_materials(ctx: Any) -> Dict[str, Any]:
    return {
        "black_blood": _ensure_blood_drip_material(ctx),
        "shadow_fig": _build_simple_material(ctx, "M_Spooky_ShadowFigure", (0.005, 0.006, 0.007), 0.96, specular=0.02, metallic=0.0),
        "paper": _build_simple_material(ctx, "M_Spooky_Paper", (0.72, 0.66, 0.52), 0.86, specular=0.22, metallic=0.0),
        "dark_bulb": _build_simple_material(ctx, "M_Spooky_DarkBulb", (0.035, 0.035, 0.04), 0.14, specular=0.80, metallic=0.15),
        "lamp_shade": _build_simple_material(ctx, "M_Spooky_LampShade", (0.06, 0.09, 0.07), 0.42, specular=0.55, metallic=0.55),
    }


def _configure_fx_mesh(
    ctx: Any,
    comp: Any,
    mesh: Any,
    mat: Any,
    scale: Tuple[float, float, float],
    loc: Tuple[float, float, float] = (0.0, 0.0, -500.0),
    cast_shadow: bool = False,
) -> None:
    if comp is None:
        return
    if mesh is not None:
        ctx.safe_set_prop(comp, "static_mesh", mesh)
    if mat is not None:
        try:
            comp.set_material(0, mat)
        except Exception:
            pass
    ctx.safe_set_prop(comp, "relative_location", unreal.Vector(*loc))
    ctx.safe_set_prop(comp, "relative_scale3d", unreal.Vector(*scale))
    ctx.safe_set_prop(comp, "visible", False)
    ctx.safe_set_prop(comp, "cast_shadow", cast_shadow)
    ctx.safe_set_prop(comp, "generate_overlap_events", False)
    if hasattr(unreal, "CollisionEnabled") and hasattr(comp, "set_collision_enabled"):
        try:
            comp.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
        except Exception:
            pass


def build_spooky_director_bp(
    ctx: Any,
    asset_tools: Any,
    bel: Any,
    bge: Any,
    pawn_cls_path: str,
    door_cls_path: str,
    audio_map: Dict[str, Any],
) -> Any:
    """Build & clean-compile BP_SpookyEventDirector (0 Errors, 0 Warnings)."""
    fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(fac, "parent_class", unreal.Actor)
    bp = asset_tools.create_asset("BP_SpookyEventDirector", ctx.BP_DEST_DIR, unreal.Blueprint, fac)
    if bp is None:
        return None

    mats = ensure_spooky_materials(ctx)
    cube_sm = ctx.asset_load("/Engine/BasicShapes/Cube")
    plane_sm = ctx.asset_load("/Engine/BasicShapes/Plane")
    sph_sm = ctx.asset_load("/Engine/BasicShapes/Sphere")
    cyl_sm = ctx.asset_load("/Engine/BasicShapes/Cylinder")
    cone_sm = ctx.asset_load("/Engine/BasicShapes/Cone")
    char_mesh_dir = getattr(ctx, "CHAR_MESH_DEST_DIR", "/Game/Meshes/Characters")
    ghost_sm = ctx.asset_load(f"{char_mesh_dir}/SM_Ghost_LinSuqiu")

    sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
    if sub_sys is not None:
        handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(bp))
        if handles:
            root_h = handles[0]
            # Event 0: Corridor Bulb Burst & Drop
            _, fl_c = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.PointLightComponent, "BulbFlashLight")
            if fl_c is not None:
                ctx.safe_set_prop(fl_c, "relative_location", unreal.Vector(0.0, 0.0, -500.0))
                if hasattr(unreal, "ComponentMobility"):
                    ctx.safe_set_prop(fl_c, "mobility", unreal.ComponentMobility.MOVABLE)
                if hasattr(unreal, "LightUnits"):
                    ctx.safe_set_prop(fl_c, "intensity_units", unreal.LightUnits.CANDELAS)
                ctx.safe_set_prop(fl_c, "intensity", 0.0)
                ctx.safe_set_prop(fl_c, "light_color", ctx.make_rgb_color(255, 240, 206))
                ctx.safe_set_prop(fl_c, "attenuation_radius", 720.0)
                ctx.safe_set_prop(fl_c, "cast_shadows", False)
            _, b_drop = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, "BulbDropMesh")
            _configure_fx_mesh(ctx, b_drop, sph_sm, mats["dark_bulb"], (0.09, 0.09, 0.13))
            _, b_sh1 = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, "BulbShardA")
            _configure_fx_mesh(ctx, b_sh1, cube_sm, mats["dark_bulb"], (0.045, 0.025, 0.012))
            _, b_sh2 = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, "BulbShardB")
            _configure_fx_mesh(ctx, b_sh2, cube_sm, mats["dark_bulb"], (0.035, 0.035, 0.010))

            # Event 1: Wind-Blown Paper Flutter (3 thin aged sheets)
            for pi, psc in enumerate(((0.22, 0.30, 0.004), (0.19, 0.27, 0.004), (0.24, 0.28, 0.004))):
                _, pc = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, f"PaperSheet_{pi}")
                _configure_fx_mesh(ctx, pc, cube_sm, mats["paper"], psc)

            # Event 3: Wall Black-Blood Seepage (2 layered organic alpha-masked dripping cards on Plane!)
            for bi, bsc in enumerate(((1.10, 0.96, 1.0), (0.72, 0.64, 1.0))):
                _, bc = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, f"BloodStreak_{bi}")
                _configure_fx_mesh(ctx, bc, plane_sm or cube_sm, mats["black_blood"], bsc)
                if bc is not None:
                    ctx.safe_set_prop(bc, "receives_decals", False)

            # Event 5: Overhead Lamp Violent Sway (Pivot -> Cord + Shade + Sweeping SpotLight)
            sw_h, sw_piv = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SceneComponent, "SwayLampPivot")
            if sw_piv is not None:
                ctx.safe_set_prop(sw_piv, "relative_location", unreal.Vector(0.0, 0.0, -500.0))
                ctx.safe_set_prop(sw_piv, "visible", False)
            _, sw_cord = ctx.add_blueprint_component(sub_sys, bp, sw_h or root_h, unreal.StaticMeshComponent, "SwayCordMesh")
            _configure_fx_mesh(ctx, sw_cord, cyl_sm, mats["lamp_shade"], (0.016, 0.016, 0.56), loc=(0.0, 0.0, -28.0))
            _, sw_sh = ctx.add_blueprint_component(sub_sys, bp, sw_h or root_h, unreal.StaticMeshComponent, "SwayShadeMesh")
            _configure_fx_mesh(ctx, sw_sh, cone_sm or sph_sm, mats["lamp_shade"], (0.28, 0.28, 0.14), loc=(0.0, 0.0, -56.0))
            _, sw_sp = ctx.add_blueprint_component(sub_sys, bp, sw_h or root_h, unreal.SpotLightComponent, "SwaySpotLight")
            if sw_sp is not None:
                ctx.safe_set_prop(sw_sp, "relative_location", unreal.Vector(0.0, 0.0, -62.0))
                ctx.safe_set_prop(sw_sp, "relative_rotation", unreal.Rotator(roll=0.0, pitch=-90.0, yaw=0.0))
                if hasattr(unreal, "ComponentMobility"):
                    ctx.safe_set_prop(sw_sp, "mobility", unreal.ComponentMobility.MOVABLE)
                if hasattr(unreal, "LightUnits"):
                    ctx.safe_set_prop(sw_sp, "intensity_units", unreal.LightUnits.CANDELAS)
                ctx.safe_set_prop(sw_sp, "intensity", 0.0)
                ctx.safe_set_prop(sw_sp, "light_color", ctx.make_rgb_color(246, 224, 178))
                ctx.safe_set_prop(sw_sp, "inner_cone_angle", 18.0)
                ctx.safe_set_prop(sw_sp, "outer_cone_angle", 44.0)
                ctx.safe_set_prop(sw_sp, "attenuation_radius", 680.0)
                ctx.safe_set_prop(sw_sp, "cast_shadows", True)

            # Event 7: Distant T-Junction Shadow Silhouette (real human SM_Ghost_LinSuqiu in matte pitch-black!)
            sh_h, sh_piv = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SceneComponent, "ShadowFigPivot")
            if sh_piv is not None:
                ctx.safe_set_prop(sh_piv, "relative_location", unreal.Vector(0.0, 0.0, -500.0))
                ctx.safe_set_prop(sh_piv, "visible", False)
            _, sh_body = ctx.add_blueprint_component(sub_sys, bp, sh_h or root_h, unreal.StaticMeshComponent, "ShadowFigureMesh")
            if ghost_sm is not None:
                _configure_fx_mesh(ctx, sh_body, ghost_sm, mats["shadow_fig"], (1.0, 1.0, 1.0), loc=(0.0, 0.0, 0.0))
                if sh_body is not None:
                    num_slots = int(ghost_sm.get_num_sections(0)) if hasattr(ghost_sm, "get_num_sections") else 6
                    for s_i in range(max(6, num_slots)):
                        try:
                            sh_body.set_material(s_i, mats["shadow_fig"])
                        except Exception:
                            break
            else:
                _configure_fx_mesh(ctx, sh_body, cyl_sm, mats["shadow_fig"], (0.34, 0.22, 1.48), loc=(0.0, 0.0, 74.0))

    eg = bel.find_event_graph(bp)
    ed = bge.get_graph_editor(eg)
    t_bool = bel.get_basic_type_by_name("bool")
    t_int = bel.get_basic_type_by_name("int")
    t_float = bel.get_basic_type_by_name("float")
    t_vec = bel.get_struct_type(unreal.Vector.static_struct())
    t_actor = bel.get_object_reference_type(unreal.Actor)
    t_sound = bel.get_object_reference_type(unreal.SoundBase)

    member_defs: List[Tuple[str, Any, str, bool]] = [
        ("ForceEventIndex", t_int, "-1", True),
        ("ActiveEventIndex", t_int, "-1", True),
        ("LastEventIndex", t_int, "-1", True),
        ("TriggeredEventsCount", t_int, "0", True),
        ("NextEventCooldown", t_float, "32.0", True),
        ("EventElapsed", t_float, "0.0", True),
        ("EventBeatMask", t_int, "0", False),
        ("LastResetSeq", t_int, "0", False),
        ("bSeeded", t_bool, "false", False),
        ("EventOrigin", t_vec, "(X=0.0,Y=0.0,Z=0.0)", False),
        ("EventForward", t_vec, "(X=1.0,Y=0.0,Z=0.0)", False),
        ("EventRight", t_vec, "(X=0.0,Y=1.0,Z=0.0)", False),
        ("EventWallNormal", t_vec, "(X=1.0,Y=0.0,Z=0.0)", False),
        ("ActiveDoorRef", t_actor, "", False),
        # Real Flow Music / SourceAudio SFX refs (zero synth!)
        ("BulbBurstSound", t_sound, "", False),
        ("StarterClickSound", t_sound, "", False),
        ("PaperRustleSound", t_sound, "", False),
        ("DoorRattleSound", t_sound, "", False),
        ("DoorLatchSound", t_sound, "", False),
        ("DoorCreakSound", t_sound, "", False),
        ("WetDripSound", t_sound, "", False),
        ("KnockWoodSound", t_sound, "", False),
        ("ScratchDoorSound", t_sound, "", False),
        ("LampCreakSound", t_sound, "", False),
        ("DampStepSound", t_sound, "", False),
        ("ShadowWhisperSound", t_sound, "", False),
    ]
    for i in range(7):
        member_defs.append((f"DoorRef_{i}", t_actor, "", True))
    for i in range(4):
        member_defs.append((f"KnockDoorRef_{i}", t_actor, "", True))

    for vn, vt, vd, edbl in member_defs:
        ed.add_member_variable(vn, vt, vd)
        if edbl:
            bel.set_blueprint_variable_instance_editable(bp, vn, True)
    bel.compile_blueprint(bp)

    cdo = unreal.get_default_object(bp.generated_class())
    for prop_n, aud_k in (
        ("BulbBurstSound", "SFX_Spooky_BulbBurst"),
        ("StarterClickSound", "SFX_Fluorescent_Starter"),
        ("PaperRustleSound", "SFX_Paper_Flip"),
        ("DoorRattleSound", "SFX_Door_LockedWood"),
        ("DoorLatchSound", "SFX_Door_Latch"),
        ("DoorCreakSound", "SFX_Door_Creak"),
        ("WetDripSound", "SFX_Spooky_WetDrip"),
        ("KnockWoodSound", "SFX_Knock_Wood"),
        ("ScratchDoorSound", "SFX_Scratch_Door"),
        ("LampCreakSound", "SFX_FireDoor_Hinge"),
        ("DampStepSound", "SFX_Footstep_Damp"),
        ("ShadowWhisperSound", "SFX_Ghost_Whisper"),
    ):
        snd = audio_map.get(aud_k) or ctx.asset_load(f"{ctx.AUDIO_DEST_DIR}/{aud_k}")
        if snd is not None:
            ctx.safe_set_prop(cdo, prop_n, snd)

    # Declare Custom Events: ResetAllProps + TriggerEvent0..7 (callable from UE5 console `ke * TriggerEventN`!)
    ce_reset = ed.add_custom_event_node("ResetAllSpookyProps")
    ce_trigs = [ed.add_custom_event_node(f"TriggerEvent{i}") for i in range(8)]
    bel.compile_blueprint(bp)
    self_cls_path = bp.generated_class().get_path_name()

    # Wire TriggerEvent0..7 -> set ForceEventIndex = i
    for idx, ce_n in enumerate(ce_trigs):
        ns = ed.add_set_member_variable_node("ForceEventIndex")
        ctx._bp_wire(bel.find_then_pin(ce_n), bel.find_execute_pin(ns), f"Spk.CE{idx}")
        ctx._bp_set_pin(ns, "ForceEventIndex", str(idx))

    # Wire ResetAllSpookyProps -> hide every prop mesh & zero both spooky lights cleanly!
    p_r = bel.find_then_pin(ce_reset)
    for cname in (
        "BulbDropMesh", "BulbShardA", "BulbShardB",
        "PaperSheet_0", "PaperSheet_1", "PaperSheet_2",
        "BloodStreak_0", "BloodStreak_1",
        "SwayLampPivot", "SwayCordMesh", "SwayShadeMesh",
        "ShadowFigPivot", "ShadowFigureMesh",
    ):
        nv = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
        ctx._bp_wire(p_r, bel.find_execute_pin(nv), f"Spk.Hide.{cname}")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(cname)), bel.find_self_pin(nv), f"Spk.HideS.{cname}")
        ctx._bp_set_pin(nv, "bNewVisibility", "false")
        ctx._bp_set_pin(nv, "bPropagateToChildren", "false")
        p_r = bel.find_then_pin(nv)
    for lname in ("BulbFlashLight", "SwaySpotLight"):
        ni = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
        ctx._bp_wire(p_r, bel.find_execute_pin(ni), f"Spk.ZeroL.{lname}")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(lname)), bel.find_self_pin(ni), f"Spk.ZeroLS.{lname}")
        ctx._bp_set_pin(ni, "NewIntensity", "0.0")
        p_r = bel.find_then_pin(ni)
    n_sact0 = ed.add_set_member_variable_node("ActiveEventIndex")
    n_sel0 = ed.add_set_member_variable_node("EventElapsed")
    n_sbm0 = ed.add_set_member_variable_node("EventBeatMask")
    ctx._bp_wire(p_r, bel.find_execute_pin(n_sact0), "Spk.RstAct")
    ctx._bp_set_pin(n_sact0, "ActiveEventIndex", "-1")
    ctx._bp_wire(bel.find_then_pin(n_sact0), bel.find_execute_pin(n_sel0), "Spk.RstEl")
    ctx._bp_set_pin(n_sel0, "EventElapsed", "0.0")
    ctx._bp_wire(bel.find_then_pin(n_sel0), bel.find_execute_pin(n_sbm0), "Spk.RstBM")
    ctx._bp_set_pin(n_sbm0, "EventBeatMask", "0")

    def _call_reset(in_exec: Any, tag: str) -> Any:
        nc = ed.add_call_function_node(f"{self_cls_path}.ResetAllSpookyProps")
        ctx._bp_wire_all(in_exec if isinstance(in_exec, list) else [in_exec], bel.find_execute_pin(nc), f"{tag}.Rst")
        return bel.find_then_pin(nc)

    def _set_vis(in_exec: Any, cname: str, vis: str, tag: str, prop_children: str = "false") -> Any:
        nv = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
        ctx._bp_wire_all(in_exec if isinstance(in_exec, list) else [in_exec], bel.find_execute_pin(nv), f"{tag}.V.{cname}")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(cname)), bel.find_self_pin(nv), f"{tag}.VS.{cname}")
        ctx._bp_set_pin(nv, "bNewVisibility", vis)
        ctx._bp_set_pin(nv, "bPropagateToChildren", prop_children)
        return bel.find_then_pin(nv)

    def _set_loc_rot(in_exec: Any, cname: str, loc_pin: Any, rot_pin: Any, tag: str) -> Any:
        n = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_SetRelativeLocationAndRotation")
        ctx._bp_wire_all(in_exec if isinstance(in_exec, list) else [in_exec], bel.find_execute_pin(n), f"{tag}.LR.{cname}")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(cname)), bel.find_self_pin(n), f"{tag}.LRS.{cname}")
        ctx._bp_wire(loc_pin, bel.find_input_pin(n, "NewLocation"), f"{tag}.LRL.{cname}")
        if isinstance(rot_pin, str):
            ctx._bp_set_pin(n, "NewRotation", rot_pin)
        else:
            ctx._bp_wire(rot_pin, bel.find_input_pin(n, "NewRotation"), f"{tag}.LRR.{cname}")
        ctx._bp_set_pin(n, "bSweep", "false")
        ctx._bp_set_pin(n, "bTeleport", "true")
        return bel.find_then_pin(n)

    def _set_scale(in_exec: Any, cname: str, sc_pin: Any, tag: str) -> Any:
        n = ed.add_call_function_node("/Script/Engine.SceneComponent.SetRelativeScale3D")
        ctx._bp_wire_all(in_exec if isinstance(in_exec, list) else [in_exec], bel.find_execute_pin(n), f"{tag}.Sc.{cname}")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(cname)), bel.find_self_pin(n), f"{tag}.ScS.{cname}")
        ctx._bp_wire(sc_pin, bel.find_input_pin(n, "NewScale3D"), f"{tag}.ScV.{cname}")
        return bel.find_then_pin(n)

    def _set_light(in_exec: Any, lname: str, inten_pin: Any, tag: str) -> Any:
        n = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
        ctx._bp_wire_all(in_exec if isinstance(in_exec, list) else [in_exec], bel.find_execute_pin(n), f"{tag}.LI.{lname}")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(lname)), bel.find_self_pin(n), f"{tag}.LIS.{lname}")
        if isinstance(inten_pin, str):
            ctx._bp_set_pin(n, "NewIntensity", inten_pin)
        else:
            ctx._bp_wire(inten_pin, bel.find_input_pin(n, "NewIntensity"), f"{tag}.LIV.{lname}")
        return bel.find_then_pin(n)

    def _vec_add(a_p: Any, b_p: Any, tag: str) -> Any:
        n = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_VectorVector")
        ctx._bp_wire(a_p, bel.find_input_pin(n, "A"), f"{tag}.VA")
        ctx._bp_wire(b_p, bel.find_input_pin(n, "B"), f"{tag}.VB")
        return bel.find_result_pin(n)

    def _vec_mul(v_p: Any, s_val: Any, tag: str) -> Any:
        # Never set a string literal directly on UE 5.9 promotable Multiply_VectorFloat.B (wildcard quirk -> 0.0)!
        # BreakVector + Multiply_DoubleDouble(X/Y/Z, s_val) + MakeVector is 100% immune for both literals & pins.
        nb = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakVector")
        ctx._bp_wire(v_p, bel.find_input_pin(nb, "InVec"), f"{tag}.Brk")
        mx = _math2(ed, bel, "Multiply_DoubleDouble", bel.find_output_pin(nb, "X"), s_val, f"{tag}.MX", ctx)
        my = _math2(ed, bel, "Multiply_DoubleDouble", bel.find_output_pin(nb, "Y"), s_val, f"{tag}.MY", ctx)
        mz = _math2(ed, bel, "Multiply_DoubleDouble", bel.find_output_pin(nb, "Z"), s_val, f"{tag}.MZ", ctx)
        return _make_vec(mx, my, mz, f"{tag}.MV")

    def _make_vec(x_v: Any, y_v: Any, z_v: Any, tag: str) -> Any:
        n = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeVector")
        for pname, val in (("X", x_v), ("Y", y_v), ("Z", z_v)):
            if isinstance(val, str):
                ctx._bp_set_pin(n, pname, val)
            else:
                ctx._bp_wire(val, bel.find_input_pin(n, pname), f"{tag}.{pname}")
        return bel.find_result_pin(n)

    def _make_rot(r_v: Any, p_v: Any, y_v: Any, tag: str) -> Any:
        n = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
        for pname, val in (("Roll", r_v), ("Pitch", p_v), ("Yaw", y_v)):
            if isinstance(val, str):
                ctx._bp_set_pin(n, pname, val)
            else:
                ctx._bp_wire(val, bel.find_input_pin(n, pname), f"{tag}.{pname}")
        return bel.find_result_pin(n)

    # --- ReceiveTick ---
    n_tk = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
    raw_dt = bel.find_output_pin(n_tk, "DeltaSeconds")
    dt_p = _clamp_f(ed, bel, raw_dt, "0.001", "0.05", "Spk.Dt", ctx)

    n_gp = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerPawn")
    ctx._bp_set_pin(n_gp, "PlayerIndex", "0")
    n_cp = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(bel.find_then_pin(n_tk), bel.find_execute_pin(n_cp), "Spk.CastP")
    ctx._bp_wire(bel.find_result_pin(n_gp), bel.find_input_pin(n_cp, "Object"), "Spk.PObj")
    as_p = ctx._bp_cast_obj_pin(n_cp)

    def _pget(vname: str, tag: str) -> Any:
        ng = ed.add_get_member_variable_node(vname, pawn_cls_path)
        ctx._bp_wire(as_p, bel.find_self_pin(ng), f"Spk.{tag}")
        return bel.find_result_pin(ng)

    # Floor retry reset check
    n_frs = _pget("FloorResetSeq", "FRS")
    n_brst = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_cp), bel.find_execute_pin(n_brst), "Spk.BrRst")
    ctx._bp_wire(
        _math2(ed, bel, "NotEqual_IntInt", n_frs, bel.find_result_pin(ed.add_get_member_variable_node("LastResetSeq")), "Spk.RstNeq", ctx),
        bel.find_condition_pin(n_brst), "Spk.CRst",
    )
    n_slrs = ed.add_set_member_variable_node("LastResetSeq")
    ctx._bp_wire(bel.find_then_pin(n_brst), bel.find_execute_pin(n_slrs), "Spk.SetLRS")
    ctx._bp_wire(n_frs, bel.find_input_pin(n_slrs, "LastResetSeq"), "Spk.SetLRSV")
    n_scd_r = ed.add_set_member_variable_node("NextEventCooldown")
    ctx._bp_wire(bel.find_then_pin(n_slrs), bel.find_execute_pin(n_scd_r), "Spk.RstCD")
    ctx._bp_set_pin(n_scd_r, "NextEventCooldown", "32.0")
    _call_reset(bel.find_then_pin(n_scd_r), "Spk.RstFl")

    # Initial random cooldown seed on first tick
    n_bseed = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_brst), bel.find_execute_pin(n_bseed), "Spk.BrSeed")
    ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bSeeded")), "Spk.NotSd", ctx), bel.find_condition_pin(n_bseed), "Spk.CSeed")
    n_sd1 = ed.add_set_member_variable_node("bSeeded")
    n_rng0 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.RandomFloatInRange")
    ctx._bp_set_pin(n_rng0, "Min", f"{INITIAL_COOLDOWN_RANGE[0]:.1f}")
    ctx._bp_set_pin(n_rng0, "Max", f"{INITIAL_COOLDOWN_RANGE[1]:.1f}")
    n_scd0 = ed.add_set_member_variable_node("NextEventCooldown")
    ctx._bp_wire(bel.find_then_pin(n_bseed), bel.find_execute_pin(n_sd1), "Spk.Sd1")
    ctx._bp_set_pin(n_sd1, "bSeeded", "true")
    ctx._bp_wire(bel.find_then_pin(n_sd1), bel.find_execute_pin(n_scd0), "Spk.SCD0")
    ctx._bp_wire(bel.find_result_pin(n_rng0), bel.find_input_pin(n_scd0, "NextEventCooldown"), "Spk.SCD0V")
    cur_main = [bel.find_then_pin(n_scd0), bel.find_else_pin(n_bseed)]

    # Read player spatial pose (ActorLocation, horizontal Forward & Right)
    n_ploc = ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")
    n_pfwd = ed.add_call_function_node("/Script/Engine.Actor.GetActorForwardVector")
    n_prgt = ed.add_call_function_node("/Script/Engine.Actor.GetActorRightVector")
    ctx._bp_wire(as_p, bel.find_self_pin(n_ploc), "Spk.PLoc")
    ctx._bp_wire(as_p, bel.find_self_pin(n_pfwd), "Spk.PFwd")
    ctx._bp_wire(as_p, bel.find_self_pin(n_prgt), "Spk.PRgt")
    ploc_p = bel.find_result_pin(n_ploc)
    pfwd_p = bel.find_result_pin(n_pfwd)
    prgt_p = bel.find_result_pin(n_prgt)

    # Busy / Exclusion Check (never overlap RedLamp, Opera, Blackout, Inspect, Pause, Wardrobe, Wakeup, End, Chase/Sniff!)
    b_flags = [
        _pget("bIsPaused", "Pau"),
        _pget("bEntryActive", "Ent"),
        _pget("bWakeupActive", "Wak"),
        _pget("bRuleFailed", "Fail"),
        _pget("bPatrolComplete", "Comp"),
        _pget("bInWardrobe", "Wd"),
        _pget("bInspectingMeter", "InM"),
        _pget("bInspectingNote", "InN"),
        _pget("bInspectingKey", "InK"),
        _pget("bShowRules", "Rul"),
        _pget("bRedLampActive", "RL"),
        _pget("bOperaActive", "Op"),
        _pget("bBlackoutActive", "BO"),
        _math2(ed, bel, "GreaterEqual_IntInt", _pget("GhostAlertLevel", "GAL"), "2", "Spk.GCh", ctx),
    ]
    busy_p = b_flags[0]
    for idx_b, bf in enumerate(b_flags[1:], 1):
        busy_p = _math2(ed, bel, "BooleanOR", busy_p, bf, f"Spk.Bsy{idx_b}", ctx)

    # Check ForceEventIndex >= 0 (QA deterministic override!)
    force_p = bel.find_result_pin(ed.add_get_member_variable_node("ForceEventIndex"))
    has_force = _math2(ed, bel, "GreaterEqual_IntInt", force_p, "0", "Spk.HasF", ctx)
    act_p = bel.find_result_pin(ed.add_get_member_variable_node("ActiveEventIndex"))
    is_active = _math2(ed, bel, "GreaterEqual_IntInt", act_p, "0", "Spk.IsAct", ctx)

    # Branch 1: ForceEventIndex >= 0 -> reset any active event, latch ActiveEventIndex = ForceEventIndex % 8, THEN clear ForceEventIndex = -1!
    n_bfrc = ed.add_branch_node()
    ctx._bp_wire_all(cur_main, bel.find_execute_pin(n_bfrc), "Spk.BrFrc")
    ctx._bp_wire(has_force, bel.find_condition_pin(n_bfrc), "Spk.CFrc")
    p_frc = _call_reset(bel.find_then_pin(n_bfrc), "Spk.FrcRst")
    n_f_idx = _math2(ed, bel, "Percent_IntInt", force_p, "8", "Spk.FMod", ctx)
    n_set_af = ed.add_set_member_variable_node("ActiveEventIndex")
    n_clr_f = ed.add_set_member_variable_node("ForceEventIndex")
    ctx._bp_wire(p_frc, bel.find_execute_pin(n_set_af), "Spk.SetAF")
    ctx._bp_wire(n_f_idx, bel.find_input_pin(n_set_af, "ActiveEventIndex"), "Spk.SetAFV")
    ctx._bp_wire(bel.find_then_pin(n_set_af), bel.find_execute_pin(n_clr_f), "Spk.ClrF")
    ctx._bp_set_pin(n_clr_f, "ForceEventIndex", "-1")
    launch_from_force = bel.find_then_pin(n_clr_f)

    # Branch 2: Not forced -> if active, advance active event; else decrement cooldown & maybe launch random event!
    n_bact = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bfrc), bel.find_execute_pin(n_bact), "Spk.BrAct")
    ctx._bp_wire(is_active, bel.find_condition_pin(n_bact), "Spk.CAct")

    # Idle: if !busy -> decrement NextEventCooldown; if <= 0 -> pick random event != LastEventIndex & launch!
    n_bbusy = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bact), bel.find_execute_pin(n_bbusy), "Spk.BrBsy")
    ctx._bp_wire(_not_b(ed, bel, busy_p, "Spk.NotBsy", ctx), bel.find_condition_pin(n_bbusy), "Spk.CBsy")
    n_dcd = ed.add_set_member_variable_node("NextEventCooldown")
    ctx._bp_wire(bel.find_then_pin(n_bbusy), bel.find_execute_pin(n_dcd), "Spk.DecCD")
    ctx._bp_wire(
        _math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("NextEventCooldown")), dt_p, "Spk.SubCD", ctx),
        bel.find_input_pin(n_dcd, "NextEventCooldown"), "Spk.CDV",
    )
    n_btrig = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_dcd), bel.find_execute_pin(n_btrig), "Spk.BrTrg")
    ctx._bp_wire(_math2(ed, bel, "LessEqual_DoubleDouble", bel.find_output_pin(n_dcd, "Output_Get"), "0.0", "Spk.CDLE", ctx), bel.find_condition_pin(n_btrig), "Spk.CTrg")
    n_rint = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.RandomIntegerInRange")
    ctx._bp_set_pin(n_rint, "Min", "0")
    ctx._bp_set_pin(n_rint, "Max", "7")
    r_raw = bel.find_result_pin(n_rint)
    r_alt = _math2(ed, bel, "Percent_IntInt", _math2(ed, bel, "Add_IntInt", r_raw, "1", "Spk.RAdd", ctx), "8", "Spk.RMod", ctx)
    n_rsel = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectInt")
    ctx._bp_wire(r_alt, bel.find_input_pin(n_rsel, "A"), "Spk.RSelA")
    ctx._bp_wire(r_raw, bel.find_input_pin(n_rsel, "B"), "Spk.RSelB")
    ctx._bp_wire(
        _math2(ed, bel, "EqualEqual_IntInt", r_raw, bel.find_result_pin(ed.add_get_member_variable_node("LastEventIndex")), "Spk.EqLast", ctx),
        bel.find_input_pin(n_rsel, "bPickA"), "Spk.RSelP",
    )
    n_set_ar = ed.add_set_member_variable_node("ActiveEventIndex")
    ctx._bp_wire(bel.find_then_pin(n_btrig), bel.find_execute_pin(n_set_ar), "Spk.SetAR")
    ctx._bp_wire(bel.find_result_pin(n_rsel), bel.find_input_pin(n_set_ar, "ActiveEventIndex"), "Spk.SetARV")

    # Common Event Launch Setup (converged from Forced OR Random trigger):
    #   Record LastEventIndex, TriggeredEventsCount++, roll fresh 38..78s NextEventCooldown,
    #   snapshot EventOrigin/EventForward/EventRight, find nearby wall for Event 3 & nearest door for Event 2/4!
    n_slast = ed.add_set_member_variable_node("LastEventIndex")
    ctx._bp_wire_all([launch_from_force, bel.find_then_pin(n_set_ar)], bel.find_execute_pin(n_slast), "Spk.SLst")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("ActiveEventIndex")), bel.find_input_pin(n_slast, "LastEventIndex"), "Spk.SLstV")
    n_scnt = ed.add_set_member_variable_node("TriggeredEventsCount")
    ctx._bp_wire(bel.find_then_pin(n_slast), bel.find_execute_pin(n_scnt), "Spk.SCnt")
    ctx._bp_wire(
        _math2(ed, bel, "Add_IntInt", bel.find_result_pin(ed.add_get_member_variable_node("TriggeredEventsCount")), "1", "Spk.CntAdd", ctx),
        bel.find_input_pin(n_scnt, "TriggeredEventsCount"), "Spk.SCntV",
    )
    n_rng1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.RandomFloatInRange")
    ctx._bp_set_pin(n_rng1, "Min", f"{REPEAT_COOLDOWN_RANGE[0]:.1f}")
    ctx._bp_set_pin(n_rng1, "Max", f"{REPEAT_COOLDOWN_RANGE[1]:.1f}")
    n_scd1 = ed.add_set_member_variable_node("NextEventCooldown")
    ctx._bp_wire(bel.find_then_pin(n_scnt), bel.find_execute_pin(n_scd1), "Spk.SCD1")
    ctx._bp_wire(bel.find_result_pin(n_rng1), bel.find_input_pin(n_scd1, "NextEventCooldown"), "Spk.SCD1V")

    # Compute ground-level origin 260cm ahead of player (Z = 0.0!)
    n_pbrk = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakVector")
    ctx._bp_wire(ploc_p, bel.find_input_pin(n_pbrk, "InVec"), "Spk.PBrk")
    p_ground = _make_vec(bel.find_output_pin(n_pbrk, "X"), bel.find_output_pin(n_pbrk, "Y"), "0.0", "Spk.PGnd")
    ahead_260 = _vec_add(p_ground, _vec_mul(pfwd_p, "260.0", "Spk.Fwd260"), "Spk.Ah260")

    n_seo = ed.add_set_member_variable_node("EventOrigin")
    n_sef = ed.add_set_member_variable_node("EventForward")
    n_ser = ed.add_set_member_variable_node("EventRight")
    n_sewn = ed.add_set_member_variable_node("EventWallNormal")
    n_se0 = ed.add_set_member_variable_node("EventElapsed")
    n_sbm = ed.add_set_member_variable_node("EventBeatMask")
    ctx._bp_wire(bel.find_then_pin(n_scd1), bel.find_execute_pin(n_seo), "Spk.SEO")
    ctx._bp_wire(ahead_260, bel.find_input_pin(n_seo, "EventOrigin"), "Spk.SEOV")
    ctx._bp_wire(bel.find_then_pin(n_seo), bel.find_execute_pin(n_sef), "Spk.SEF")
    ctx._bp_wire(pfwd_p, bel.find_input_pin(n_sef, "EventForward"), "Spk.SEFV")
    ctx._bp_wire(bel.find_then_pin(n_sef), bel.find_execute_pin(n_ser), "Spk.SER")
    ctx._bp_wire(prgt_p, bel.find_input_pin(n_ser, "EventRight"), "Spk.SERV")
    ctx._bp_wire(bel.find_then_pin(n_ser), bel.find_execute_pin(n_sewn), "Spk.SEWN")
    ctx._bp_wire(_vec_mul(prgt_p, "-1.0", "Spk.DefWN"), bel.find_input_pin(n_sewn, "EventWallNormal"), "Spk.SEWNV")
    ctx._bp_wire(bel.find_then_pin(n_sewn), bel.find_execute_pin(n_se0), "Spk.SE0")
    ctx._bp_set_pin(n_se0, "EventElapsed", "0.0")
    ctx._bp_wire(bel.find_then_pin(n_se0), bel.find_execute_pin(n_sbm), "Spk.SBM0")
    ctx._bp_set_pin(n_sbm, "EventBeatMask", "0")

    # Quick launch-time probes for Event 3 (wall ray forward -> right -> left) & Event 7 (far corridor clear ray):
    p_lnch = bel.find_then_pin(n_sbm)
    # Probe wall for Event 3: first check forward wall (within 300cm directly ahead at Z=175), then right wall, then left wall!
    n_be3_p = ed.add_branch_node()
    ctx._bp_wire(p_lnch, bel.find_execute_pin(n_be3_p), "Spk.BrE3P")
    ctx._bp_wire(
        _math2(ed, bel, "EqualEqual_IntInt", bel.find_result_pin(ed.add_get_member_variable_node("ActiveEventIndex")), "3", "Spk.Eq3P", ctx),
        bel.find_condition_pin(n_be3_p), "Spk.CE3P",
    )
    w_eye = _make_vec(bel.find_output_pin(n_pbrk, "X"), bel.find_output_pin(n_pbrk, "Y"), "175.0", "Spk.WEye")
    w_end_f = _vec_add(w_eye, _vec_mul(pfwd_p, "300.0", "Spk.WEf"), "Spk.WEndF")
    w_start = _vec_add(w_eye, _vec_mul(pfwd_p, "190.0", "Spk.WStF"), "Spk.WSt")
    w_end_r = _vec_add(w_start, _vec_mul(prgt_p, "260.0", "Spk.WEr"), "Spk.WEndR")
    w_end_l = _vec_add(w_start, _vec_mul(prgt_p, "-260.0", "Spk.WEl"), "Spk.WEndL")

    # 1) Try wall directly ahead of player (within 300cm)
    n_ltf = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.LineTraceSingle")
    ctx._bp_wire(bel.find_then_pin(n_be3_p), bel.find_execute_pin(n_ltf), "Spk.LTF")
    ctx._bp_wire(w_eye, bel.find_input_pin(n_ltf, "Start"), "Spk.LTFSt")
    ctx._bp_wire(w_end_f, bel.find_input_pin(n_ltf, "End"), "Spk.LTFEn")
    ctx._bp_set_pin(n_ltf, "TraceChannel", "TraceTypeQuery1")
    ctx._bp_set_pin(n_ltf, "bTraceComplex", "false")
    ctx._bp_set_pin(n_ltf, "DrawDebugType", "None")
    ctx._bp_set_pin(n_ltf, "bIgnoreSelf", "true")
    n_brkf = ed.add_call_function_node("/Script/Engine.GameplayStatics.BreakHitResult")
    ctx._bp_wire(bel.find_output_pin(n_ltf, "OutHit"), bel.find_input_pin(n_brkf, "Hit"), "Spk.BrkHF")
    n_bhf = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_ltf), bel.find_execute_pin(n_bhf), "Spk.BrHF")
    ctx._bp_wire(bel.find_output_pin(n_ltf, "ReturnValue"), bel.find_condition_pin(n_bhf), "Spk.CHF")
    n_w_oa = ed.add_set_member_variable_node("EventOrigin")
    n_w_na = ed.add_set_member_variable_node("EventWallNormal")
    ctx._bp_wire(bel.find_then_pin(n_bhf), bel.find_execute_pin(n_w_oa), "Spk.WOa")
    ctx._bp_wire(_vec_add(bel.find_output_pin(n_brkf, "ImpactPoint"), _vec_mul(bel.find_output_pin(n_brkf, "ImpactNormal"), "2.0", "Spk.WOffA"), "Spk.WPosA"), bel.find_input_pin(n_w_oa, "EventOrigin"), "Spk.WOaV")
    ctx._bp_wire(bel.find_then_pin(n_w_oa), bel.find_execute_pin(n_w_na), "Spk.WNa")
    ctx._bp_wire(bel.find_output_pin(n_brkf, "ImpactNormal"), bel.find_input_pin(n_w_na, "EventWallNormal"), "Spk.WNaV")

    # 2) Miss forward wall -> try right corridor wall!
    n_ltr = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.LineTraceSingle")
    ctx._bp_wire(bel.find_else_pin(n_bhf), bel.find_execute_pin(n_ltr), "Spk.LTR")
    ctx._bp_wire(w_start, bel.find_input_pin(n_ltr, "Start"), "Spk.LTRSt")
    ctx._bp_wire(w_end_r, bel.find_input_pin(n_ltr, "End"), "Spk.LTREn")
    ctx._bp_set_pin(n_ltr, "TraceChannel", "TraceTypeQuery1")
    ctx._bp_set_pin(n_ltr, "bTraceComplex", "false")
    ctx._bp_set_pin(n_ltr, "DrawDebugType", "None")
    ctx._bp_set_pin(n_ltr, "bIgnoreSelf", "true")
    n_brkr = ed.add_call_function_node("/Script/Engine.GameplayStatics.BreakHitResult")
    ctx._bp_wire(bel.find_output_pin(n_ltr, "OutHit"), bel.find_input_pin(n_brkr, "Hit"), "Spk.BrkHR")
    n_bhr = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_ltr), bel.find_execute_pin(n_bhr), "Spk.BrHR")
    ctx._bp_wire(bel.find_output_pin(n_ltr, "ReturnValue"), bel.find_condition_pin(n_bhr), "Spk.CHR")
    # Hit right wall -> store ImpactPoint + 2.0*ImpactNormal in EventOrigin & ImpactNormal in EventWallNormal!
    n_w_or = ed.add_set_member_variable_node("EventOrigin")
    n_w_nr = ed.add_set_member_variable_node("EventWallNormal")
    ctx._bp_wire(bel.find_then_pin(n_bhr), bel.find_execute_pin(n_w_or), "Spk.WOr")
    ctx._bp_wire(_vec_add(bel.find_output_pin(n_brkr, "ImpactPoint"), _vec_mul(bel.find_output_pin(n_brkr, "ImpactNormal"), "2.0", "Spk.WOffR"), "Spk.WPosR"), bel.find_input_pin(n_w_or, "EventOrigin"), "Spk.WOrV")
    ctx._bp_wire(bel.find_then_pin(n_w_or), bel.find_execute_pin(n_w_nr), "Spk.WNr")
    ctx._bp_wire(bel.find_output_pin(n_brkr, "ImpactNormal"), bel.find_input_pin(n_w_nr, "EventWallNormal"), "Spk.WNrV")

    # 3) Miss right wall -> try left corridor wall!
    n_ltl = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.LineTraceSingle")
    ctx._bp_wire(bel.find_else_pin(n_bhr), bel.find_execute_pin(n_ltl), "Spk.LTL")
    ctx._bp_wire(w_start, bel.find_input_pin(n_ltl, "Start"), "Spk.LTLSt")
    ctx._bp_wire(w_end_l, bel.find_input_pin(n_ltl, "End"), "Spk.LTLEn")
    ctx._bp_set_pin(n_ltl, "TraceChannel", "TraceTypeQuery1")
    ctx._bp_set_pin(n_ltl, "bTraceComplex", "false")
    ctx._bp_set_pin(n_ltl, "DrawDebugType", "None")
    ctx._bp_set_pin(n_ltl, "bIgnoreSelf", "true")
    n_brkl = ed.add_call_function_node("/Script/Engine.GameplayStatics.BreakHitResult")
    ctx._bp_wire(bel.find_output_pin(n_ltl, "OutHit"), bel.find_input_pin(n_brkl, "Hit"), "Spk.BrkHL")
    n_bhl = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_ltl), bel.find_execute_pin(n_bhl), "Spk.BrHL")
    ctx._bp_wire(bel.find_output_pin(n_ltl, "ReturnValue"), bel.find_condition_pin(n_bhl), "Spk.CHL")
    n_w_ol = ed.add_set_member_variable_node("EventOrigin")
    n_w_nl = ed.add_set_member_variable_node("EventWallNormal")
    ctx._bp_wire(bel.find_then_pin(n_bhl), bel.find_execute_pin(n_w_ol), "Spk.WOl")
    ctx._bp_wire(_vec_add(bel.find_output_pin(n_brkl, "ImpactPoint"), _vec_mul(bel.find_output_pin(n_brkl, "ImpactNormal"), "2.0", "Spk.WOffL"), "Spk.WPosL"), bel.find_input_pin(n_w_ol, "EventOrigin"), "Spk.WOlV")
    ctx._bp_wire(bel.find_then_pin(n_w_ol), bel.find_execute_pin(n_w_nl), "Spk.WNl")
    ctx._bp_wire(bel.find_output_pin(n_brkl, "ImpactNormal"), bel.find_input_pin(n_w_nl, "EventWallNormal"), "Spk.WNlV")
    # Fallback if no wall hit: place 240cm ahead at Z=175 facing player!
    n_w_of = ed.add_set_member_variable_node("EventOrigin")
    n_w_nf = ed.add_set_member_variable_node("EventWallNormal")
    ctx._bp_wire(bel.find_else_pin(n_bhl), bel.find_execute_pin(n_w_of), "Spk.WOf")
    ctx._bp_wire(_vec_add(w_start, _vec_mul(pfwd_p, "60.0", "Spk.WF80"), "Spk.WPosF"), bel.find_input_pin(n_w_of, "EventOrigin"), "Spk.WOfV")
    ctx._bp_wire(bel.find_then_pin(n_w_of), bel.find_execute_pin(n_w_nf), "Spk.WNf")
    ctx._bp_wire(_vec_mul(pfwd_p, "-1.0", "Spk.WNF"), bel.find_input_pin(n_w_nf, "EventWallNormal"), "Spk.WNfV")

    after_e3_probe = [bel.find_then_pin(n_w_na), bel.find_then_pin(n_w_nr), bel.find_then_pin(n_w_nl), bel.find_then_pin(n_w_nf), bel.find_else_pin(n_be3_p)]

    # Probe nearest unlocked door for Event 2 (or nearest door/knockdoor for Event 4) at launch!
    n_bdr_p = ed.add_branch_node()
    ctx._bp_wire_all(after_e3_probe, bel.find_execute_pin(n_bdr_p), "Spk.BrDrP")
    is_e2_or_4 = _math2(
        ed, bel, "BooleanOR",
        _math2(ed, bel, "EqualEqual_IntInt", bel.find_result_pin(ed.add_get_member_variable_node("ActiveEventIndex")), "2", "Spk.Eq2P", ctx),
        _math2(ed, bel, "EqualEqual_IntInt", bel.find_result_pin(ed.add_get_member_variable_node("ActiveEventIndex")), "4", "Spk.Eq4P", ctx),
        "Spk.Is24", ctx,
    )
    ctx._bp_wire(is_e2_or_4, bel.find_condition_pin(n_bdr_p), "Spk.CDrP")
    # Pick closest valid DoorRef_0..6 to player (clean linear unrolled selector!)
    cur_dp = [bel.find_then_pin(n_bdr_p)]
    n_clr_dr = ed.add_set_member_variable_node("ActiveDoorRef")
    ctx._bp_wire_all(cur_dp, bel.find_execute_pin(n_clr_dr), "Spk.ClrDr")
    cur_dp = [bel.find_then_pin(n_clr_dr)]
    # Store best door candidate via EventOrigin (closest door location) & ActiveDoorRef
    for di in range(7):
        ng_d = ed.add_get_member_variable_node(f"DoorRef_{di}")
        nv_d = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        ctx._bp_wire(bel.find_result_pin(ng_d), bel.find_input_pin(nv_d, "Object"), f"Spk.VD{di}")
        nb_d = ed.add_branch_node()
        ctx._bp_wire_all(cur_dp, bel.find_execute_pin(nb_d), f"Spk.BrD{di}")
        ctx._bp_wire(bel.find_result_pin(nv_d), bel.find_condition_pin(nb_d), f"Spk.CD{di}")
        n_dloc = ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")
        ctx._bp_wire(bel.find_result_pin(ng_d), bel.find_self_pin(n_dloc), f"Spk.DLoc{di}")
        n_ddist = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Vector_Distance2D")
        ctx._bp_wire(bel.find_result_pin(n_dloc), bel.find_input_pin(n_ddist, "V1"), f"Spk.DD1_{di}")
        ctx._bp_wire(ploc_p, bel.find_input_pin(n_ddist, "V2"), f"Spk.DD2_{di}")
        # Prefer door closer than current ActiveDoorRef (or first valid door)
        nv_cur = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("ActiveDoorRef")), bel.find_input_pin(nv_cur, "Object"), f"Spk.VCur{di}")
        n_cur_d = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Vector_Distance2D")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("EventOrigin")), bel.find_input_pin(n_cur_d, "V1"), f"Spk.CD1_{di}")
        ctx._bp_wire(ploc_p, bel.find_input_pin(n_cur_d, "V2"), f"Spk.CD2_{di}")
        pick_d = _math2(
            ed, bel, "BooleanOR",
            _not_b(ed, bel, bel.find_result_pin(nv_cur), f"Spk.NoCur{di}", ctx),
            _math2(ed, bel, "Less_DoubleDouble", bel.find_result_pin(n_ddist), bel.find_result_pin(n_cur_d), f"Spk.DLt{di}", ctx),
            f"Spk.PickD{di}", ctx,
        )
        nb_pd = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(nb_d), bel.find_execute_pin(nb_pd), f"Spk.BrPD{di}")
        ctx._bp_wire(pick_d, bel.find_condition_pin(nb_pd), f"Spk.CPD{di}")
        ns_ad = ed.add_set_member_variable_node("ActiveDoorRef")
        ns_do = ed.add_set_member_variable_node("EventOrigin")
        ctx._bp_wire(bel.find_then_pin(nb_pd), bel.find_execute_pin(ns_ad), f"Spk.SetAD{di}")
        ctx._bp_wire(bel.find_result_pin(ng_d), bel.find_input_pin(ns_ad, "ActiveDoorRef"), f"Spk.SetADV{di}")
        ctx._bp_wire(bel.find_then_pin(ns_ad), bel.find_execute_pin(ns_do), f"Spk.SetDO{di}")
        ctx._bp_wire(bel.find_result_pin(n_dloc), bel.find_input_pin(ns_do, "EventOrigin"), f"Spk.SetDOV{di}")
        cur_dp = [bel.find_then_pin(ns_do), bel.find_else_pin(nb_pd), bel.find_else_pin(nb_d)]

    # Probe far corridor clearance for Event 7 (Shadow Silhouette up to 740cm ahead, clamped 120cm before wall!)
    n_be7_p = ed.add_branch_node()
    ctx._bp_wire_all(cur_dp + [bel.find_else_pin(n_bdr_p)], bel.find_execute_pin(n_be7_p), "Spk.BrE7P")
    ctx._bp_wire(
        _math2(ed, bel, "EqualEqual_IntInt", bel.find_result_pin(ed.add_get_member_variable_node("ActiveEventIndex")), "7", "Spk.Eq7P", ctx),
        bel.find_condition_pin(n_be7_p), "Spk.CE7P",
    )
    e7_st = _make_vec(bel.find_output_pin(n_pbrk, "X"), bel.find_output_pin(n_pbrk, "Y"), "130.0", "Spk.E7St")
    e7_en = _vec_add(e7_st, _vec_mul(pfwd_p, "760.0", "Spk.E7F"), "Spk.E7En")
    n_lt7 = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.LineTraceSingle")
    ctx._bp_wire(bel.find_then_pin(n_be7_p), bel.find_execute_pin(n_lt7), "Spk.LT7")
    ctx._bp_wire(e7_st, bel.find_input_pin(n_lt7, "Start"), "Spk.LT7St")
    ctx._bp_wire(e7_en, bel.find_input_pin(n_lt7, "End"), "Spk.LT7En")
    ctx._bp_set_pin(n_lt7, "TraceChannel", "TraceTypeQuery1")
    ctx._bp_set_pin(n_lt7, "bTraceComplex", "false")
    ctx._bp_set_pin(n_lt7, "DrawDebugType", "None")
    ctx._bp_set_pin(n_lt7, "bIgnoreSelf", "true")
    n_brk7 = ed.add_call_function_node("/Script/Engine.GameplayStatics.BreakHitResult")
    ctx._bp_wire(bel.find_output_pin(n_lt7, "OutHit"), bel.find_input_pin(n_brk7, "Hit"), "Spk.BrkH7")
    n_bh7 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_lt7), bel.find_execute_pin(n_bh7), "Spk.BrH7")
    ctx._bp_wire(bel.find_output_pin(n_lt7, "ReturnValue"), bel.find_condition_pin(n_bh7), "Spk.CH7")
    # Hit wall -> place 110cm in front of hit wall at Z=0; else 720cm ahead at Z=0
    n_b7h = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakVector")
    ctx._bp_wire(_vec_add(bel.find_output_pin(n_brk7, "ImpactPoint"), _vec_mul(pfwd_p, "-110.0", "Spk.E7Bk"), "Spk.E7HP"), bel.find_input_pin(n_b7h, "InVec"), "Spk.B7H")
    e7_pos_hit = _make_vec(bel.find_output_pin(n_b7h, "X"), bel.find_output_pin(n_b7h, "Y"), "0.0", "Spk.E7PH")
    e7_pos_far = _vec_add(p_ground, _vec_mul(pfwd_p, "720.0", "Spk.E7F720"), "Spk.E7PF")
    n_se7h = ed.add_set_member_variable_node("EventOrigin")
    n_se7f = ed.add_set_member_variable_node("EventOrigin")
    ctx._bp_wire(bel.find_then_pin(n_bh7), bel.find_execute_pin(n_se7h), "Spk.SE7H")
    ctx._bp_wire(e7_pos_hit, bel.find_input_pin(n_se7h, "EventOrigin"), "Spk.SE7HV")
    ctx._bp_wire(bel.find_else_pin(n_bh7), bel.find_execute_pin(n_se7f), "Spk.SE7F")
    ctx._bp_wire(e7_pos_far, bel.find_input_pin(n_se7f, "EventOrigin"), "Spk.SE7FV")

    # Converge active tick + just-launched tick into Active Event Runner!
    n_sel_inc = ed.add_set_member_variable_node("EventElapsed")
    ctx._bp_wire_all(
        [bel.find_then_pin(n_bact), bel.find_then_pin(n_se7h), bel.find_then_pin(n_se7f), bel.find_else_pin(n_be7_p)],
        bel.find_execute_pin(n_sel_inc), "Spk.IncEl",
    )
    ctx._bp_wire(
        _math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("EventElapsed")), dt_p, "Spk.AddEl", ctx),
        bel.find_input_pin(n_sel_inc, "EventElapsed"), "Spk.ElV",
    )
    el_p = bel.find_output_pin(n_sel_inc, "Output_Get")
    a_idx_p = bel.find_result_pin(ed.add_get_member_variable_node("ActiveEventIndex"))
    orig_p = bel.find_result_pin(ed.add_get_member_variable_node("EventOrigin"))
    efwd_p = bel.find_result_pin(ed.add_get_member_variable_node("EventForward"))
    ergt_p = bel.find_result_pin(ed.add_get_member_variable_node("EventRight"))
    ewn_p = bel.find_result_pin(ed.add_get_member_variable_node("EventWallNormal"))
    bm_p = bel.find_result_pin(ed.add_get_member_variable_node("EventBeatMask"))

    def _once_beat(in_exec: Any, beat_num: int, time_thresh: str, tag: str) -> Tuple[Any, Any]:
        """Fire `then` ONCE when EventElapsed >= time_thresh and EventBeatMask < beat_num."""
        cond = _math2(
            ed, bel, "BooleanAND",
            _math2(ed, bel, "GreaterEqual_DoubleDouble", el_p, time_thresh, f"{tag}.TGE", ctx),
            _math2(ed, bel, "Less_IntInt", bm_p, str(beat_num), f"{tag}.BLT", ctx),
            f"{tag}.C", ctx,
        )
        nb = ed.add_branch_node()
        ctx._bp_wire_all(in_exec if isinstance(in_exec, list) else [in_exec], bel.find_execute_pin(nb), f"{tag}.Br")
        ctx._bp_wire(cond, bel.find_condition_pin(nb), f"{tag}.Cond")
        ns = ed.add_set_member_variable_node("EventBeatMask")
        ctx._bp_wire(bel.find_then_pin(nb), bel.find_execute_pin(ns), f"{tag}.SetBM")
        ctx._bp_set_pin(ns, "EventBeatMask", str(beat_num))
        return bel.find_then_pin(ns), bel.find_else_pin(nb)

    def _finish_at(in_exec: Any, end_sec: str, tag: str) -> None:
        nb = ed.add_branch_node()
        ctx._bp_wire_all(in_exec if isinstance(in_exec, list) else [in_exec], bel.find_execute_pin(nb), f"{tag}.BrEnd")
        ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", el_p, end_sec, f"{tag}.EndGE", ctx), bel.find_condition_pin(nb), f"{tag}.CEnd")
        _call_reset(bel.find_then_pin(nb), f"{tag}.End")

    dispatch_cur = bel.find_then_pin(n_sel_inc)

    # =========================================================================
    # EVENT 0: Corridor Bulb Burst & Drop (4.2s)
    # =========================================================================
    nb_e0 = ed.add_branch_node()
    ctx._bp_wire(dispatch_cur, bel.find_execute_pin(nb_e0), "Spk.BrE0")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", a_idx_p, "0", "Spk.Eq0", ctx), bel.find_condition_pin(nb_e0), "Spk.CE0")
    e0_ceil = _vec_add(orig_p, _make_vec("0.0", "0.0", "276.0", "Spk.E0Z"), "Spk.E0Ceil")
    # Beat 1 (t>=0.0): position flash light at ceiling, surge 260cd + starter click!
    b1_y, b1_n = _once_beat(bel.find_then_pin(nb_e0), 1, "0.0", "Spk.E0B1")
    p0 = _set_loc_rot(b1_y, "BulbFlashLight", e0_ceil, "(Pitch=0.0,Yaw=0.0,Roll=0.0)", "Spk.E0L1")
    p0 = _set_light(p0, "BulbFlashLight", "260.0", "Spk.E0I1")
    p0 = _set_vis(p0, "BulbDropMesh", "true", "Spk.E0V1")
    p0 = _play_at_vec(ed, bel, p0, "StarterClickSound", e0_ceil, "0.75", "1.45", "Spk.E0S1", ctx)
    # Beat 2 (t>=0.28): POP! Glass burst SFX, snap light to 0 (outage), show shards!
    b2_y, b2_n = _once_beat([p0, b1_n], 2, "0.28", "Spk.E0B2")
    p02 = _set_light(b2_y, "BulbFlashLight", "0.0", "Spk.E0I2")
    p02 = _play_at_vec(ed, bel, p02, "BulbBurstSound", e0_ceil, "0.95", "1.0", "Spk.E0S2", ctx)
    # Beat 3 (t>=0.98): Floor hit clink + show floor shards!
    b3_y, b3_n = _once_beat([p02, b2_n], 3, "0.98", "Spk.E0B3")
    p03 = _set_vis(b3_y, "BulbShardA", "true", "Spk.E0ShA")
    p03 = _set_vis(p03, "BulbShardB", "true", "Spk.E0ShB")
    p03 = _set_loc_rot(p03, "BulbShardA", _vec_add(orig_p, _make_vec("24.0", "-18.0", "1.2", "Spk.ShAO"), "Spk.ShAP"), "(Pitch=0.0,Yaw=35.0,Roll=12.0)", "Spk.ShAL")
    p03 = _set_loc_rot(p03, "BulbShardB", _vec_add(orig_p, _make_vec("-16.0", "28.0", "1.0", "Spk.ShBO"), "Spk.ShBP"), "(Pitch=0.0,Yaw=-58.0,Roll=-8.0)", "Spk.ShBL")
    p03 = _play_at_vec(ed, bel, p03, "DoorLatchSound", orig_p, "0.42", "1.75", "Spk.E0S3", ctx)
    # Beat 4 (t>=2.60): Dim amber recovery glow (22cd)
    b4_y, b4_n = _once_beat([p03, b3_n], 4, "2.60", "Spk.E0B4")
    p04 = _set_light(b4_y, "BulbFlashLight", "22.0", "Spk.E0I4")
    # Continuous gravity drop of BulbDropMesh for t >= 0.28: z = FMax(6.0, 272.0 - 520.0 * dt_drop^2)
    drop_t = _math2(ed, bel, "FMax", _math2(ed, bel, "Subtract_DoubleDouble", el_p, "0.28", "Spk.E0Dt", ctx), "0.0", "Spk.E0Dt0", ctx)
    drop_z = _math2(ed, bel, "FMax", _math2(ed, bel, "Subtract_DoubleDouble", "272.0", _math2(ed, bel, "Multiply_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", drop_t, drop_t, "Spk.E0T2", ctx), "520.0", "Spk.E0G", ctx), "Spk.E0DZ", ctx), "6.0", "Spk.E0ZCl", ctx)
    drop_loc = _vec_add(orig_p, _make_vec("0.0", "0.0", drop_z, "Spk.E0DV"), "Spk.E0DLoc")
    drop_rot = _make_rot(_math2(ed, bel, "Multiply_DoubleDouble", drop_t, "340.0", "Spk.E0RR", ctx), _math2(ed, bel, "Multiply_DoubleDouble", drop_t, "210.0", "Spk.E0RP", ctx), "0.0", "Spk.E0Rot")
    p0_mv = _set_loc_rot([p04, b4_n], "BulbDropMesh", drop_loc, drop_rot, "Spk.E0Mv")
    _finish_at(p0_mv, "4.4", "Spk.E0")

    # =========================================================================
    # EVENT 1: Wind-Blown Paper Flutter (3.8s)
    # =========================================================================
    nb_e1 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(nb_e0), bel.find_execute_pin(nb_e1), "Spk.BrE1")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", a_idx_p, "1", "Spk.Eq1", ctx), bel.find_condition_pin(nb_e1), "Spk.CE1")
    e1_b1y, e1_b1n = _once_beat(bel.find_then_pin(nb_e1), 1, "0.0", "Spk.E1B1")
    p1 = _set_vis(e1_b1y, "PaperSheet_0", "true", "Spk.E1V0")
    p1 = _set_vis(p1, "PaperSheet_1", "true", "Spk.E1V1")
    p1 = _set_vis(p1, "PaperSheet_2", "true", "Spk.E1V2")
    p1 = _play_at_vec(ed, bel, p1, "PaperRustleSound", orig_p, "0.92", "0.96", "Spk.E1S1", ctx)
    e1_b2y, e1_b2n = _once_beat([p1, e1_b1n], 2, "1.15", "Spk.E1B2")
    p12 = _play_at_vec(ed, bel, e1_b2y, "PaperRustleSound", orig_p, "0.78", "1.12", "Spk.E1S2", ctx)
    p1_cur: Any = [p12, e1_b2n]
    for pi, (phase_off, drift_s, lift_h, fwd_off) in enumerate((
        ("0.0", "-85.0", "86.0", "0.0"),
        ("0.35", "-105.0", "68.0", "45.0"),
        ("0.65", "-70.0", "98.0", "-38.0"),
    )):
        u_p = _clamp_f(ed, bel, _math2(ed, bel, "Divide_DoubleDouble", _math2(ed, bel, "Subtract_DoubleDouble", el_p, phase_off, f"Spk.P{pi}Sub", ctx), "2.8", f"Spk.P{pi}Div", ctx), "0.0", "1.0", f"Spk.P{pi}U", ctx)
        n_sp = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
        ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", u_p, "3.14159", f"Spk.P{pi}Pi", ctx), bel.find_input_pin(n_sp, "A"), f"Spk.P{pi}Sin")
        pz = _math2(ed, bel, "Add_DoubleDouble", "3.0", _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_sp), lift_h, f"Spk.P{pi}LH", ctx), f"Spk.P{pi}Z", ctx)
        lat = _math2(ed, bel, "Add_DoubleDouble", drift_s, _math2(ed, bel, "Multiply_DoubleDouble", u_p, "195.0", f"Spk.P{pi}Dr", ctx), f"Spk.P{pi}Lat", ctx)
        ploc = _vec_add(_vec_add(_vec_add(orig_p, _vec_mul(ergt_p, lat, f"Spk.P{pi}Rv"), f"Spk.P{pi}A1"), _vec_mul(efwd_p, fwd_off, f"Spk.P{pi}Fv"), f"Spk.P{pi}A2"), _make_vec("0.0", "0.0", pz, f"Spk.P{pi}Zv"), f"Spk.P{pi}Pos")
        n_sf = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
        ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", el_p, "6.5", f"Spk.P{pi}Ft", ctx), bel.find_input_pin(n_sf, "A"), f"Spk.P{pi}Fs")
        prot = _make_rot(_math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_sf), "34.0", f"Spk.P{pi}R", ctx), _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_sp), "28.0", f"Spk.P{pi}P", ctx), _math2(ed, bel, "Multiply_DoubleDouble", u_p, "240.0", f"Spk.P{pi}Y", ctx), f"Spk.P{pi}Rot")
        p1_cur = _set_loc_rot(p1_cur, f"PaperSheet_{pi}", ploc, prot, f"Spk.P{pi}Mv")
    _finish_at(p1_cur, "3.8", "Spk.E1")

    # =========================================================================
    # EVENT 2: Self-Turning Doorknob & Door Creak Ajar (3.6s)
    # =========================================================================
    nb_e2 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(nb_e1), bel.find_execute_pin(nb_e2), "Spk.BrE2")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", a_idx_p, "2", "Spk.Eq2", ctx), bel.find_condition_pin(nb_e2), "Spk.CE2")
    # Beat 1 (t>=0.0): rattle knob + play spatial DoorRattleSound & trigger SpookyRattleTimer on BP_Door_1F!
    e2_b1y, e2_b1n = _once_beat(bel.find_then_pin(nb_e2), 1, "0.0", "Spk.E2B1")
    p21 = _play_at_vec(ed, bel, e2_b1y, "DoorRattleSound", orig_p, "0.92", "1.04", "Spk.E2S1", ctx)
    n_cd1 = bel.create_node_from_reference(eg, f"cast {door_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(p21, bel.find_execute_pin(n_cd1), "Spk.E2C1")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("ActiveDoorRef")), bel.find_input_pin(n_cd1, "Object"), "Spk.E2C1O")
    as_d1 = ctx._bp_cast_obj_pin(n_cd1)
    n_sd_rt = ed.add_set_member_variable_node("SpookyRattleTimer", door_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_cd1), bel.find_execute_pin(n_sd_rt), "Spk.E2Rt")
    ctx._bp_wire(as_d1, bel.find_self_pin(n_sd_rt), "Spk.E2RtS")
    ctx._bp_set_pin(n_sd_rt, "SpookyRattleTimer", "0.78")
    p21_out = [bel.find_then_pin(n_sd_rt), bel.find_output_pin(n_cd1, "CastFailed"), e2_b1n]

    # Beat 2 (t>=0.82): latch click + creak ajar ~18 deg (only if door is unlocked & closed -> zero lock/task interference!)
    e2_b2y, e2_b2n = _once_beat(p21_out, 2, "0.82", "Spk.E2B2")
    p22 = _play_at_vec(ed, bel, e2_b2y, "DoorLatchSound", orig_p, "0.88", "0.94", "Spk.E2S2", ctx)
    p22 = _play_at_vec(ed, bel, p22, "DoorCreakSound", orig_p, "0.95", "0.86", "Spk.E2S3", ctx)
    n_cd2 = bel.create_node_from_reference(eg, f"cast {door_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(p22, bel.find_execute_pin(n_cd2), "Spk.E2C2")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("ActiveDoorRef")), bel.find_input_pin(n_cd2, "Object"), "Spk.E2C2O")
    as_d2 = ctx._bp_cast_obj_pin(n_cd2)
    n_gd_lk = ed.add_get_member_variable_node("bIsLocked", door_cls_path)
    n_gd_op = ed.add_get_member_variable_node("bIsOpen", door_cls_path)
    ctx._bp_wire(as_d2, bel.find_self_pin(n_gd_lk), "Spk.E2GLk")
    ctx._bp_wire(as_d2, bel.find_self_pin(n_gd_op), "Spk.E2GOp")
    can_ajar = _not_b(ed, bel, _math2(ed, bel, "BooleanOR", bel.find_result_pin(n_gd_lk), bel.find_result_pin(n_gd_op), "Spk.E2LO", ctx), "Spk.E2CanA", ctx)
    n_bajar = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_cd2), bel.find_execute_pin(n_bajar), "Spk.E2BrAj")
    ctx._bp_wire(can_ajar, bel.find_condition_pin(n_bajar), "Spk.E2CAj")
    n_saj = ed.add_set_member_variable_node("bSpookyAjar", door_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_bajar), bel.find_execute_pin(n_saj), "Spk.E2SetAj")
    ctx._bp_wire(as_d2, bel.find_self_pin(n_saj), "Spk.E2SetAjS")
    ctx._bp_set_pin(n_saj, "bSpookyAjar", "true")
    _finish_at([bel.find_then_pin(n_saj), bel.find_else_pin(n_bajar), bel.find_output_pin(n_cd2, "CastFailed"), e2_b2n], "3.2", "Spk.E2")

    # =========================================================================
    # EVENT 3: Wall Black-Blood Seepage (organic masked seepage cards ooze downward 7.5s then retract)
    # =========================================================================
    nb_e3 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(nb_e2), bel.find_execute_pin(nb_e3), "Spk.BrE3")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", a_idx_p, "3", "Spk.Eq3", ctx), bel.find_condition_pin(nb_e3), "Spk.CE3")
    e3_b1y, e3_b1n = _once_beat(bel.find_then_pin(nb_e3), 1, "0.0", "Spk.E3B1")
    p3 = _set_vis(e3_b1y, "BloodStreak_0", "true", "Spk.E3V0")
    p3 = _set_vis(p3, "BloodStreak_1", "true", "Spk.E3V1")
    p3 = _play_at_vec(ed, bel, p3, "WetDripSound", orig_p, "0.95", "0.94", "Spk.E3S1", ctx)
    e3_b2y, e3_b2n = _once_beat([p3, e3_b1n], 2, "2.3", "Spk.E3B2")
    p32 = _play_at_vec(ed, bel, e3_b2y, "WetDripSound", orig_p, "0.80", "1.06", "Spk.E3S2", ctx)
    # Stand /Engine/BasicShapes/Plane upright flush on wall: Pitch=-90 maps Plane +Z -> wall_normal (+X_rot) and Plane -X (+V) -> World -Z (drip downward!)
    n_wrot = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FindLookAtRotation")
    ctx._bp_wire(orig_p, bel.find_input_pin(n_wrot, "Start"), "Spk.E3LA1")
    ctx._bp_wire(_vec_add(orig_p, _vec_mul(ewn_p, "100.0", "Spk.E3LAO"), "Spk.E3LA2V"), bel.find_input_pin(n_wrot, "Target"), "Spk.E3LA2")
    n_wbk = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakRotator")
    ctx._bp_wire(bel.find_result_pin(n_wrot), bel.find_input_pin(n_wbk, "InRot"), "Spk.E3BrkR")
    wall_rot = _make_rot("0.0", "-90.0", bel.find_output_pin(n_wbk, "Yaw"), "Spk.E3Rot")
    # Wall tangent horizontal vector = (-ewn.y, ewn.x, 0)
    n_ewb = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakVector")
    ctx._bp_wire(ewn_p, bel.find_input_pin(n_ewb, "InVec"), "Spk.E3NBrk")
    wtang = _make_vec(_math2(ed, bel, "Multiply_DoubleDouble", bel.find_output_pin(n_ewb, "Y"), "-1.0", "Spk.E3TX", ctx), bel.find_output_pin(n_ewb, "X"), "0.0", "Spk.E3Tang")
    # Ooze growth (0..3.6s -> 1.0), hold (3.6..6.2s), retract (6.2..7.5s -> 0.0)
    ooze_up = _clamp_f(ed, bel, _math2(ed, bel, "Divide_DoubleDouble", el_p, "3.6", "Spk.E3Up", ctx), "0.08", "1.0", "Spk.E3UpC", ctx)
    ooze_dn = _clamp_f(ed, bel, _math2(ed, bel, "Divide_DoubleDouble", _math2(ed, bel, "Subtract_DoubleDouble", "7.5", el_p, "Spk.E3DnS", ctx), "1.3", "Spk.E3Dn", ctx), "0.02", "1.0", "Spk.E3DnC", ctx)
    ooze_f = _math2(ed, bel, "FMin", ooze_up, ooze_dn, "Spk.E3F", ctx)
    p3_cur: Any = [p32, e3_b2n]
    # Primary seepage patch + secondary staggered seepage cluster (Plane X = vertical height, Plane Y = horizontal width!)
    for bi, (lat_off, z_top, max_h, wid_y, n_push) in enumerate((
        ("0.0", "46.0", "1.28", "1.08", "0.0"),
        ("42.0", "24.0", "0.88", "0.72", "0.6"),
    )):
        len_h = _math2(ed, bel, "Multiply_DoubleDouble", ooze_f, max_h, f"Spk.B{bi}LH", ctx)
        z_off = _math2(ed, bel, "Subtract_DoubleDouble", z_top, _math2(ed, bel, "Multiply_DoubleDouble", len_h, "50.0", f"Spk.B{bi}Hf", ctx), f"Spk.B{bi}Z", ctx)
        bloc = _vec_add(
            _vec_add(
                _vec_add(orig_p, _vec_mul(wtang, lat_off, f"Spk.B{bi}Tv"), f"Spk.B{bi}P1"),
                _vec_mul(ewn_p, n_push, f"Spk.B{bi}Nv"), f"Spk.B{bi}P2",
            ),
            _make_vec("0.0", "0.0", z_off, f"Spk.B{bi}Zv"), f"Spk.B{bi}Pos",
        )
        p3_cur = _set_loc_rot(p3_cur, f"BloodStreak_{bi}", bloc, wall_rot, f"Spk.B{bi}LR")
        p3_cur = _set_scale(p3_cur, f"BloodStreak_{bi}", _make_vec(len_h, wid_y, "1.0", f"Spk.B{bi}ScV"), f"Spk.B{bi}Sc")
    _finish_at(p3_cur, "7.5", "Spk.E3")

    # =========================================================================
    # EVENT 4: Phantom Door Knocks / Scratches (3.2s)
    # =========================================================================
    nb_e4 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(nb_e3), bel.find_execute_pin(nb_e4), "Spk.BrE4")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", a_idx_p, "4", "Spk.Eq4", ctx), bel.find_condition_pin(nb_e4), "Spk.CE4")
    e4_loc = _vec_add(orig_p, _make_vec("0.0", "0.0", "138.0", "Spk.E4Z"), "Spk.E4Loc")
    e4_cur: Any = bel.find_then_pin(nb_e4)
    for bnum, t_th, snd_v, vol_s, pit_s in (
        (1, "0.04", "KnockWoodSound", "0.96", "0.92"),
        (2, "0.40", "KnockWoodSound", "0.96", "0.89"),
        (3, "0.76", "KnockWoodSound", "0.96", "0.86"),
        (4, "1.35", "ScratchDoorSound", "0.95", "0.95"),
    ):
        by, bn = _once_beat(e4_cur, bnum, t_th, f"Spk.E4B{bnum}")
        ps = _play_at_vec(ed, bel, by, snd_v, e4_loc, vol_s, pit_s, f"Spk.E4S{bnum}", ctx)
        e4_cur = [ps, bn]
    _finish_at(e4_cur, "3.1", "Spk.E4")

    # =========================================================================
    # EVENT 5: Overhead Lamp Violent Sway (4.6s)
    # =========================================================================
    nb_e5 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(nb_e4), bel.find_execute_pin(nb_e5), "Spk.BrE5")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", a_idx_p, "5", "Spk.Eq5", ctx), bel.find_condition_pin(nb_e5), "Spk.CE5")
    e5_piv_loc = _vec_add(orig_p, _make_vec("0.0", "0.0", "306.0", "Spk.E5Z"), "Spk.E5Loc")
    e5_b1y, e5_b1n = _once_beat(bel.find_then_pin(nb_e5), 1, "0.0", "Spk.E5B1")
    p5 = _set_vis(e5_b1y, "SwayLampPivot", "true", "Spk.E5VP", prop_children="true")
    p5 = _set_light(p5, "SwaySpotLight", "185.0", "Spk.E5LI")
    p5 = _play_at_vec(ed, bel, p5, "LampCreakSound", e5_piv_loc, "0.72", "1.38", "Spk.E5S1", ctx)
    p5 = _play_at_vec(ed, bel, p5, "StarterClickSound", e5_piv_loc, "0.62", "1.18", "Spk.E5S2", ctx)
    # Damped violent pendulum swing: Roll = 38.0 * damp^2 * sin(6.8 * t)
    damp = _clamp_f(ed, bel, _math2(ed, bel, "Subtract_DoubleDouble", "1.0", _math2(ed, bel, "Divide_DoubleDouble", el_p, "4.5", "Spk.E5D", ctx), "Spk.E5Dm", ctx), "0.0", "1.0", "Spk.E5DC", ctx)
    damp2 = _math2(ed, bel, "Multiply_DoubleDouble", damp, damp, "Spk.E5D2", ctx)
    n_s5 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", el_p, "6.8", "Spk.E5Fr", ctx), bel.find_input_pin(n_s5, "A"), "Spk.E5Sin")
    sw_ang = _math2(ed, bel, "Multiply_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_s5), damp2, "Spk.E5Am", ctx), "38.0", "Spk.E5Ang", ctx)
    p5_mv = _set_loc_rot([p5, e5_b1n], "SwayLampPivot", e5_piv_loc, _make_rot(sw_ang, _math2(ed, bel, "Multiply_DoubleDouble", sw_ang, "0.35", "Spk.E5Pt", ctx), "0.0", "Spk.E5Rot"), "Spk.E5Mv")
    _finish_at(p5_mv, "4.6", "Spk.E5")

    # =========================================================================
    # EVENT 6: Close-Corner Phantom Footsteps + Brief Flashlight Dip (2.4s)
    # =========================================================================
    nb_e6 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(nb_e5), bel.find_execute_pin(nb_e6), "Spk.BrE6")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", a_idx_p, "6", "Spk.Eq6", ctx), bel.find_condition_pin(nb_e6), "Spk.CE6")
    e6_cur: Any = bel.find_then_pin(nb_e6)
    for bnum, t_th, fwd_d, rgt_d, vol_s, pit_s in (
        (1, "0.06", "280.0", "140.0", "0.72", "0.94"),
        (2, "0.48", "190.0", "110.0", "0.86", "0.90"),
        (3, "0.90", "110.0", "75.0", "0.96", "0.86"),
    ):
        st_loc = _vec_add(_vec_add(p_ground, _vec_mul(efwd_p, fwd_d, f"Spk.E6F{bnum}"), f"Spk.E6A{bnum}"), _vec_mul(ergt_p, rgt_d, f"Spk.E6R{bnum}"), f"Spk.E6L{bnum}")
        by, bn = _once_beat(e6_cur, bnum, t_th, f"Spk.E6B{bnum}")
        ps = _play_at_vec(ed, bel, by, "DampStepSound", st_loc, vol_s, pit_s, f"Spk.E6S{bnum}", ctx)
        if bnum == 2:
            # Brief 0.35s non-draining flashlight flicker + subtle heartbeat bump!
            n_fd = ed.add_set_member_variable_node("SpookyFlashDipTimer", pawn_cls_path)
            ctx._bp_wire(ps, bel.find_execute_pin(n_fd), "Spk.E6FD")
            ctx._bp_wire(as_p, bel.find_self_pin(n_fd), "Spk.E6FDP")
            ctx._bp_set_pin(n_fd, "SpookyFlashDipTimer", "0.35")
            n_hr = ed.add_set_member_variable_node("HeartRatePulse", pawn_cls_path)
            ctx._bp_wire(bel.find_then_pin(n_fd), bel.find_execute_pin(n_hr), "Spk.E6HR")
            ctx._bp_wire(as_p, bel.find_self_pin(n_hr), "Spk.E6HRP")
            ctx._bp_set_pin(n_hr, "HeartRatePulse", "0.42")
            ps = bel.find_then_pin(n_hr)
        e6_cur = [ps, bn]
    _finish_at(e6_cur, "2.3", "Spk.E6")

    # =========================================================================
    # EVENT 7: Distant T-Junction Shadow Silhouette (real human SM_Ghost_LinSuqiu slipping silently across corridor!)
    # =========================================================================
    e7_b1y, e7_b1n = _once_beat(bel.find_else_pin(nb_e6), 1, "0.0", "Spk.E7B1")
    p7 = _set_vis(e7_b1y, "ShadowFigPivot", "true", "Spk.E7VP", prop_children="true")
    p7 = _play_at_vec(ed, bel, p7, "ShadowWhisperSound", orig_p, "0.42", "0.88", "Spk.E7S1", ctx)
    # Slip silently sideways (-85cm -> +95cm across far corridor end) facing direction of cross-corridor travel!
    u7 = _clamp_f(ed, bel, _math2(ed, bel, "Divide_DoubleDouble", el_p, "1.75", "Spk.E7Div", ctx), "0.0", "1.0", "Spk.E7U", ctx)
    lat7 = _math2(ed, bel, "Add_DoubleDouble", "-85.0", _math2(ed, bel, "Multiply_DoubleDouble", u7, "180.0", "Spk.E7Mul", ctx), "Spk.E7Lat", ctx)
    sh_loc = _vec_add(orig_p, _vec_mul(ergt_p, lat7, "Spk.E7Rv"), "Spk.E7Pos")
    n_s7rot = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FindLookAtRotation")
    ctx._bp_wire(orig_p, bel.find_input_pin(n_s7rot, "Start"), "Spk.E7LA1")
    ctx._bp_wire(_vec_add(orig_p, _vec_mul(ergt_p, "100.0", "Spk.E7LAO"), "Spk.E7LA2V"), bel.find_input_pin(n_s7rot, "Target"), "Spk.E7LA2")
    n_s7bk = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakRotator")
    ctx._bp_wire(bel.find_result_pin(n_s7rot), bel.find_input_pin(n_s7bk, "InRot"), "Spk.E7BrkR")
    sh_rot = _make_rot("0.0", "0.0", bel.find_output_pin(n_s7bk, "Yaw"), "Spk.E7Rot")
    p7_mv = _set_loc_rot([p7, e7_b1n], "ShadowFigPivot", sh_loc, sh_rot, "Spk.E7Mv")
    _finish_at(p7_mv, "1.85", "Spk.E7")

    ctx._bp_assert_clean_compile(bp, "BP_SpookyEventDirector")
    ctx.asset_save_loaded(bp, only_if_is_dirty=False)
    return bp


def spawn_spooky_director(
    ctx: Any,
    bps: Dict[str, Any],
    spawned_doors: Sequence[Any],
    spawned_knock_doors: Sequence[Any],
    label: str = "BP_SpookyEventDirector_1F",
) -> Optional[Any]:
    """Spawn BP_SpookyEventDirector at (0,0,0) and wire interactable doors for Event 2 & Event 4."""
    spooky_bp = bps.get("spooky_director") or ctx.asset_load(f"{ctx.BP_DEST_DIR}/BP_SpookyEventDirector")
    if spooky_bp is None:
        ctx.log_warn("BP_SpookyEventDirector asset not found; skipping spooky director spawn.")
        return None
    act = ctx.spawn_actor(
        spooky_bp.generated_class(),
        (0.0, 0.0, 0.0),
        unreal.Rotator(roll=0.0, pitch=0.0, yaw=0.0),
        label=label,
        folder="15_1F_Mechanics_AI_Taboos",
    )
    if act is not None:
        for i, d_act in enumerate(list(spawned_doors)[:7]):
            if d_act is not None:
                ctx.safe_set_prop(act, f"DoorRef_{i}", d_act)
        for i, k_act in enumerate(list(spawned_knock_doors)[:4]):
            if k_act is not None:
                ctx.safe_set_prop(act, f"KnockDoorRef_{i}", k_act)
        ctx.log_info(
            f"Spawned {label} (8 non-lethal micro-events, wired {min(len(spawned_doors), 7)} doors & "
            f"{min(len(spawned_knock_doors), 4)} knock doors)."
        )
    return act

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
UE 5.9 Millennium Dream (《千禧梦》) Purchased Assets Importer & 1F Dressing Module
------------------------------------------------------------------------------------
Integrates all three user-purchased asset packs into L_1F_PTDemo & L_MainMenu cleanly,
incrementally, and within RTX 4060 Laptop 8GB VRAM budgets:
  1. E:\\2024怀旧家具C4D模型 -> extracted via extract_90s_furniture.py into
     RawAssets/Props_90s_CN/*.fbx -> /Game/Meshes/Props_90s_CN/ + M_CN90s_Master / MIs
  2. E:\\UE5 3D模型素材...废品 -> /Game/PalmetroCity/AdditionalContent/FutureCity/VOL4_Trash/Meshes/LP/*
  3. E:\\G_0211_Horror Mechanics -> /Game/HorrorMechanics/ (verifies & exposes BP_AbstractExaminableObject,
     BP_ScreenEffectsComponent, BP_DoorAbstractClass, BP_Furniture as ready-to-use UE 5.9 library)

Zero-overlap & clearance rules:
  - Every prop is grounded cleanly at Z=0 (or wall-mounted at exact wall face +/- standoff)
  - Never blocks 7 doorways, 4 meter boxes, 4 wardrobes, or 1F corridor patrol paths
  - Uses UE 5.9 Nanite / LP StaticMeshes with small props cast_shadow=False for steady 30-60 FPS
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

try:
    import unreal  # type: ignore
    IN_UNREAL = True
except ImportError:
    unreal = None  # type: ignore
    IN_UNREAL = False


CN90S_RAW_DIR = Path(__file__).resolve().parent.parent / "RawAssets" / "Props_90s_CN"
CN90S_MANIFEST_PATH = CN90S_RAW_DIR / "furniture_90s_manifest.json"
CN90S_MESH_DIR = "/Game/Meshes/Props_90s_CN"
CN90S_TEX_DIR = "/Game/Textures/Props_90s_CN"
CN90S_MAT_DIR = "/Game/Materials/Props_90s_CN"
PALMETRO_LP_DIR = "/Game/PalmetroCity/AdditionalContent/FutureCity/VOL4_Trash/Meshes/LP"

# Opaque / Masked project master materials that may be assigned to Nanite StaticMeshes.
# Never include Translucent, Additive, DeferredDecal, PostProcess, or LightFunction masters.
NANITE_MASTER_CANDIDATES: Tuple[str, ...] = (
    "/Game/Materials/Master/M_Arch_Master",
    "/Game/Materials/Master/M_Paper_Subsurface",
    "/Game/Materials/Master/M_Skin_SSS",
    "/Game/Materials/Master/M_Emissive_Bulb",
    "/Game/Materials/Master/M_Emissive_Bulb_Flicker",
    "/Game/Materials/Master/M_Glass_OpaqueDark",
    "/Game/Materials/Master/M_Paper_Subsurface_Card",
    "/Game/Materials/Master/M_Enamel_Plaque_Card",
)


def _has_material_usage(ctx: Any, mat: Any, enum_name: str, prop_name: str) -> bool:
    if mat is None:
        return False
    mel = unreal.MaterialEditingLibrary
    usage_val = getattr(unreal.MaterialUsage, enum_name, None) if hasattr(unreal, "MaterialUsage") else None
    if usage_val is not None and hasattr(mel, "has_material_usage"):
        try:
            return bool(mel.has_material_usage(mat, usage_val))
        except Exception:
            pass
    return bool(ctx.safe_get_prop(mat, prop_name, False))


def _has_material_nanite_usage(ctx: Any, mat: Any) -> bool:
    return _has_material_usage(ctx, mat, "MATUSAGE_NANITE", "used_with_nanite")


def _set_master_usage_flag(ctx: Any, mat: Any, mat_label: str, enum_name: str, prop_name: str) -> None:
    mel = unreal.MaterialEditingLibrary
    usage_val = getattr(unreal.MaterialUsage, enum_name, None) if hasattr(unreal, "MaterialUsage") else None
    if usage_val is not None and hasattr(mel, "set_base_material_usage"):
        try:
            mel.set_base_material_usage(mat, usage_val, True)
        except Exception as exc:
            ctx.log_warn(f"[PurchasedAssets] set_base_material_usage({mat_label}, {enum_name}) warn: {exc}")
    ctx.safe_set_prop(mat, prop_name, True)


def _set_master_nanite_usage_flag(ctx: Any, mat: Any, mat_label: str) -> None:
    _set_master_usage_flag(ctx, mat, mat_label, "MATUSAGE_NANITE", "used_with_nanite")
    _set_master_usage_flag(ctx, mat, mat_label, "MATUSAGE_INSTANCED_STATIC_MESHES", "used_with_instanced_static_meshes")


def _ensure_master_nanite_usage(ctx: Any, mat: Any, mat_label: str, want_nanite: bool = True, want_ism: bool = True) -> bool:
    """Force MATUSAGE_NANITE and/or MATUSAGE_INSTANCED_STATIC_MESHES on an existing UMaterial, recompile, and save."""
    if mat is None or not isinstance(mat, unreal.Material):
        return False
    need_nanite = want_nanite and not _has_material_nanite_usage(ctx, mat)
    need_ism = want_ism and not _has_material_usage(
        ctx, mat, "MATUSAGE_INSTANCED_STATIC_MESHES", "used_with_instanced_static_meshes"
    )
    if not need_nanite and not need_ism:
        return False
    if need_nanite:
        _set_master_usage_flag(ctx, mat, mat_label, "MATUSAGE_NANITE", "used_with_nanite")
    if need_ism:
        _set_master_usage_flag(ctx, mat, mat_label, "MATUSAGE_INSTANCED_STATIC_MESHES", "used_with_instanced_static_meshes")
    ctx._safe_recompile_material(mat)
    ctx.asset_save_loaded(mat, only_if_is_dirty=False)
    verified_n = _has_material_nanite_usage(ctx, mat)
    verified_i = _has_material_usage(ctx, mat, "MATUSAGE_INSTANCED_STATIC_MESHES", "used_with_instanced_static_meshes")
    ctx.log_info(
        f"[PurchasedAssets] Updated usage flags on master {mat_label} (nanite={verified_n}, ism={verified_i})"
    )
    return True


def _ensure_project_nanite_masters(ctx: Any) -> int:
    """Audit all project master materials so none miss MATUSAGE_NANITE (opaque/masked) or MATUSAGE_INSTANCED_STATIC_MESHES."""
    updated = 0
    for mat_path in NANITE_MASTER_CANDIDATES:
        if not ctx.asset_exists(mat_path):
            continue
        mat = ctx.asset_load(mat_path)
        if _ensure_master_nanite_usage(ctx, mat, mat_path, want_nanite=True, want_ism=True):
            updated += 1
    # Translucent glass used on batched SM_Ceiling_Bay_Beam HISMs needs ISM flag (never Nanite!)
    glass_path = "/Game/Materials/Master/M_Glass_Dirty"
    if ctx.asset_exists(glass_path):
        gmat = ctx.asset_load(glass_path)
        if _ensure_master_nanite_usage(ctx, gmat, glass_path, want_nanite=False, want_ism=True):
            updated += 1
    if updated:
        ctx.log_info(f"[PurchasedAssets] Audited project Nanite/ISM master materials: fixed {updated} masters.")
    return updated


def _ensure_mi_nanite_ready(ctx: Any, mic: Any, force_resave: bool = False) -> bool:
    """Ensure a MaterialInstanceConstant has Nanite usage enabled and resaved."""
    if mic is None or not isinstance(mic, unreal.MaterialInstanceConstant):
        return False
    mel = unreal.MaterialEditingLibrary
    nanite_usage = getattr(unreal.MaterialUsage, "MATUSAGE_NANITE", None)
    has_nanite = _has_material_nanite_usage(ctx, mic)
    if not force_resave and has_nanite:
        return False
    if nanite_usage is not None and hasattr(mel, "has_material_usage_override") and hasattr(mel, "set_material_usage_override"):
        try:
            if not has_nanite and mel.has_material_usage_override(mic, nanite_usage):
                # Clear stale False override so MI inherits parent MATUSAGE_NANITE cleanly.
                mel.set_material_usage_override(mic, nanite_usage, False, True)
        except Exception:
            pass
    try:
        mel.update_material_instance(mic)
    except Exception:
        pass
    if not _has_material_nanite_usage(ctx, mic) and nanite_usage is not None and hasattr(mel, "set_material_usage_override"):
        try:
            mel.set_material_usage_override(mic, nanite_usage, True, True)
            mel.update_material_instance(mic)
        except Exception:
            pass
    ctx.asset_save_loaded(mic, only_if_is_dirty=False)
    return True


def _refresh_cn90s_material_instances_nanite(ctx: Any, force_resave: bool) -> Tuple[int, int]:
    """Audit and resave all /Game/Materials/Props_90s_CN MaterialInstances for MATUSAGE_NANITE."""
    api = ctx.get_asset_api() if hasattr(ctx, "get_asset_api") else None
    if api is None or not hasattr(api, "list_assets"):
        return (0, 0)
    asset_paths = list(api.list_assets(CN90S_MAT_DIR, recursive=False, include_folder=False) or [])
    total = 0
    refreshed = 0
    ready = 0
    for ap in asset_paths:
        clean = str(ap).split(".")[0]
        if clean.rsplit("/", 1)[-1] == "M_CN90s_Furniture_Master":
            continue
        obj = ctx.asset_load(clean)
        if not isinstance(obj, unreal.MaterialInstanceConstant):
            continue
        total += 1
        if _ensure_mi_nanite_ready(ctx, obj, force_resave=force_resave):
            refreshed += 1
        if _has_material_nanite_usage(ctx, obj):
            ready += 1
    if refreshed > 0 or ready < total:
        ctx.log_info(
            f"[PurchasedAssets] Props_90s_CN MI Nanite audit: refreshed={refreshed}/{total}, nanite_ready={ready}/{total}"
        )
    return (refreshed, total)


def _ensure_cn90s_master_material(ctx: Any, fallback_tex: Any) -> Any:
    """Create a lightweight PBR master material for 1999 nostalgic furniture (BaseColor tex/tint + Roughness)."""
    mat_name = "M_CN90s_Furniture_Master"
    mat_path = f"{CN90S_MAT_DIR}/{mat_name}"
    existing = ctx.asset_load(mat_path) if ctx.asset_exists(mat_path) else None
    if existing is not None:
        _ensure_master_nanite_usage(ctx, existing, mat_path)
        return existing

    ctx.ensure_dir(CN90S_MAT_DIR)
    mel = unreal.MaterialEditingLibrary
    mat = ctx.get_or_create_asset(
        mat_name,
        CN90S_MAT_DIR,
        unreal.Material,
        unreal.MaterialFactoryNew(),
    )
    mel.delete_all_material_expressions(mat)
    ctx.safe_set_prop(mat, "two_sided", False)

    tex_node = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSampleParameter2D, -520, -180)
    ctx.safe_set_prop(tex_node, "parameter_name", "AlbedoTex")
    if fallback_tex is not None:
        ctx.safe_set_prop(tex_node, "texture", fallback_tex)

    use_tex = mel.create_material_expression(mat, unreal.MaterialExpressionScalarParameter, -520, 40)
    ctx.safe_set_prop(use_tex, "parameter_name", "UseAlbedoTex")
    ctx.safe_set_prop(use_tex, "default_value", 1.0)

    tint = mel.create_material_expression(mat, unreal.MaterialExpressionVectorParameter, -520, 160)
    ctx.safe_set_prop(tint, "parameter_name", "BaseTint")
    ctx.safe_set_prop(tint, "default_value", unreal.LinearColor(0.88, 0.85, 0.80, 1.0))

    mul_node = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -260, -120)
    mel.connect_material_expressions(tex_node, "RGB", mul_node, "A")
    mel.connect_material_expressions(tint, "", mul_node, "B")

    lerp_node = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -60, -60)
    mel.connect_material_expressions(tint, "", lerp_node, "A")
    mel.connect_material_expressions(mul_node, "", lerp_node, "B")
    mel.connect_material_expressions(use_tex, "", lerp_node, "Alpha")

    rough = mel.create_material_expression(mat, unreal.MaterialExpressionScalarParameter, -260, 180)
    ctx.safe_set_prop(rough, "parameter_name", "RoughnessVal")
    ctx.safe_set_prop(rough, "default_value", 0.72)

    spec = mel.create_material_expression(mat, unreal.MaterialExpressionScalarParameter, -260, 280)
    ctx.safe_set_prop(spec, "parameter_name", "SpecularVal")
    ctx.safe_set_prop(spec, "default_value", 0.35)

    mel.connect_material_property(lerp_node, "", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.connect_material_property(spec, "", unreal.MaterialProperty.MP_SPECULAR)
    mel.layout_material_expressions(mat)
    _set_master_nanite_usage_flag(ctx, mat, mat_path)
    ctx._safe_recompile_material(mat)
    ctx.asset_save_loaded(mat, only_if_is_dirty=False)
    ctx.log_info(f"[PurchasedAssets] Built master material {mat_path} (used_with_nanite=True)")
    return mat


def import_cn90s_furniture_assets(ctx: Any) -> Dict[str, Any]:
    """
    Incrementally import the 7 extracted 1999 Chinese nostalgic furniture FBXs + textures
    and bind per-slot MaterialInstances cleanly.
    """
    if not CN90S_MANIFEST_PATH.is_file():
        ctx.log_warn(f"[PurchasedAssets] Missing {CN90S_MANIFEST_PATH}; skipping 90s furniture import.")
        return {}

    manifest = json.loads(CN90S_MANIFEST_PATH.read_text(encoding="utf-8"))
    props = manifest.get("props", [])
    if not props:
        return {}

    ctx.ensure_dir(CN90S_MESH_DIR)
    ctx.ensure_dir(CN90S_TEX_DIR)
    ctx.ensure_dir(CN90S_MAT_DIR)

    # 1) Import all referenced textures incrementally & enforce RTX 4060 8GB VRAM caps even on cached imports.
    #    Keep hero readable faces/posters (PhotoFrames, RetroFridge, RedPayphone) at 1024; cap auxiliary wood/metal/label
    #    sub-textures on multi-slot furniture (CabinetTVSet 21 texs, SewingMachine 8 texs, WashbasinStand) at 512!
    HERO_1024_PROPS = {"SM_CN90s_PhotoFrames", "SM_CN90s_RetroFridge", "SM_CN90s_RedPayphone"}
    tex_cap_by_rel: Dict[str, int] = {}
    for p in props:
        pid = str(p.get("id") or "")
        cap = 1024 if pid in HERO_1024_PROPS else 512
        for slot in p.get("materials", []):
            t_rel = slot.get("diffuse_tex") or ""
            if not t_rel:
                continue
            tex_cap_by_rel[t_rel] = max(tex_cap_by_rel.get(t_rel, 0), cap)

    tex_cache: Dict[str, Any] = {}
    first_tex = None
    for t_rel, target_cap in tex_cap_by_rel.items():
        src_png = (CN90S_RAW_DIR / t_rel).resolve()
        if not src_png.is_file():
            continue
        tex_name = src_png.stem
        tex_asset = ctx.run_import_task(src_png, CN90S_TEX_DIR, tex_name)
        if tex_asset is not None:
            ctx.configure_imported_texture(
                tex_asset,
                "albedo",
                "directx",
                max_size_override=target_cap,
            )
            tex_cache[t_rel] = tex_asset
            if first_tex is None:
                first_tex = tex_asset

    master_path = f"{CN90S_MAT_DIR}/M_CN90s_Furniture_Master"
    pre_master = ctx.asset_load(master_path) if ctx.asset_exists(master_path) else None
    master_had_nanite = _has_material_nanite_usage(ctx, pre_master) if pre_master is not None else False
    master = _ensure_cn90s_master_material(ctx, first_tex)
    _ensure_project_nanite_masters(ctx)
    mel = unreal.MaterialEditingLibrary

    # 2) Import StaticMeshes and bind MaterialInstances to every slot
    imported_meshes: Dict[str, Any] = {}
    for p in props:
        pid = p["id"]
        fbx_path = (CN90S_RAW_DIR / p["fbx"]).resolve()
        if not fbx_path.is_file():
            continue
        mesh_path = f"{CN90S_MESH_DIR}/{pid}"
        sm = ctx.asset_load(mesh_path) if ctx.asset_exists(mesh_path) else None
        need_bind = False
        if sm is None:
            fbx_opts = ctx.build_fbx_import_options(build_nanite=(int(p.get("tris", 0)) >= 8000))
            sm = ctx.run_import_task(fbx_path, CN90S_MESH_DIR, pid, options=fbx_opts)
            need_bind = True
        if sm is None:
            continue

        # Check if slot 0 already uses our /Game/Materials/Props_90s_CN MI (and verify PhotoFrames archival backing + Nanite)
        if not need_bind:
            try:
                cur_m0 = sm.get_material(0)
                if cur_m0 is None or CN90S_MAT_DIR not in cur_m0.get_path_name():
                    need_bind = True
                elif pid == "SM_CN90s_PhotoFrames":
                    cur_m1 = sm.get_material(1)
                    if cur_m1 is None or "MI_SM_CN90s_PhotoFrames_01_SepiaMat" not in cur_m1.get_path_name():
                        need_bind = True
            except Exception:
                need_bind = True

        # Ensure Nanite is enabled on heavy (>=8k tris) C4D furniture even on cached imports
        want_nanite = int(p.get("tris", 0)) >= 8000
        if want_nanite:
            sm_sub = ctx.get_subsystem("StaticMeshEditorSubsystem") if hasattr(ctx, "get_subsystem") else None
            ns = None
            if sm_sub is not None and hasattr(sm_sub, "get_nanite_settings"):
                try:
                    ns = sm_sub.get_nanite_settings(sm)
                except Exception:
                    ns = None
            if ns is None:
                ns = ctx.safe_get_prop(sm, "nanite_settings")
            if ns is not None and not bool(ctx.safe_get_prop(ns, "enabled", False)):
                ctx.safe_set_prop(ns, "enabled", True)
                if sm_sub is not None and hasattr(sm_sub, "set_nanite_settings"):
                    try:
                        sm_sub.set_nanite_settings(sm, ns, True)
                    except Exception:
                        ctx.safe_set_prop(sm, "nanite_settings", ns)
                else:
                    ctx.safe_set_prop(sm, "nanite_settings", ns)
                ctx.asset_save_loaded(sm, only_if_is_dirty=False)

        if need_bind:
            slots = p.get("materials", [])
            # Collect real vintage B&W photo textures on SM_CN90s_PhotoFrames (slots 2, 4, 6) so slots 1/3/5
            # get warm faded archival photo prints / sepia backing instead of black or hollow wall cutouts!
            photo_tex_pool = [
                tex_cache.get(s.get("diffuse_tex") or "")
                for s in slots
                if int(s["index"]) in (2, 4, 6) and tex_cache.get(s.get("diffuse_tex") or "") is not None
            ]
            for slot in slots:
                idx = int(slot["index"])
                t_rel = slot.get("diffuse_tex") or ""
                tex_obj = tex_cache.get(t_rel)
                rgb = slot.get("base_color_rgb", [0.42, 0.38, 0.33])
                rough = float(slot.get("roughness", 0.74))
                is_empty_photo_pane = (
                    pid == "SM_CN90s_PhotoFrames"
                    and tex_obj is None
                    and max(float(rgb[0]), float(rgb[1]), float(rgb[2])) < 0.01
                )
                mi_name = f"MI_{slot['slot_name']}_SepiaMat" if is_empty_photo_pane else f"MI_{slot['slot_name']}"
                mi_path = f"{CN90S_MAT_DIR}/{mi_name}"
                mic = ctx.asset_load(mi_path) if ctx.asset_exists(mi_path) else None
                if mic is None:
                    mic = ctx.create_material_instance(mi_name, CN90S_MAT_DIR, master)
                if is_empty_photo_pane:
                    fallback_photo = photo_tex_pool[(idx // 2) % len(photo_tex_pool)] if photo_tex_pool else None
                    if fallback_photo is not None:
                        mel.set_material_instance_texture_parameter_value(mic, "AlbedoTex", fallback_photo)
                        mel.set_material_instance_scalar_parameter_value(mic, "UseAlbedoTex", 1.0)
                        # Aged low-contrast sepia-glass archival tint so all 3 101 parlor frames hold nostalgic photos!
                        mel.set_material_instance_vector_parameter_value(
                            mic, "BaseTint", unreal.LinearColor(0.58, 0.50, 0.39, 1.0)
                        )
                    else:
                        mel.set_material_instance_scalar_parameter_value(mic, "UseAlbedoTex", 0.0)
                        mel.set_material_instance_vector_parameter_value(
                            mic, "BaseTint", unreal.LinearColor(0.24, 0.20, 0.16, 1.0)
                        )
                    mel.set_material_instance_scalar_parameter_value(mic, "RoughnessVal", 0.28)
                elif tex_obj is not None:
                    mel.set_material_instance_texture_parameter_value(mic, "AlbedoTex", tex_obj)
                    mel.set_material_instance_scalar_parameter_value(mic, "UseAlbedoTex", 1.0)
                    # Subtle warm-nostalgic Millennium Dream tint without over-darkening textures
                    mel.set_material_instance_vector_parameter_value(
                        mic, "BaseTint", unreal.LinearColor(0.94, 0.91, 0.85, 1.0)
                    )
                    mel.set_material_instance_scalar_parameter_value(mic, "RoughnessVal", max(0.32, min(0.94, rough)))
                else:
                    mel.set_material_instance_scalar_parameter_value(mic, "UseAlbedoTex", 0.0)
                    mel.set_material_instance_vector_parameter_value(
                        mic, "BaseTint", unreal.LinearColor(float(rgb[0]), float(rgb[1]), float(rgb[2]), 1.0)
                    )
                    mel.set_material_instance_scalar_parameter_value(mic, "RoughnessVal", max(0.32, min(0.94, rough)))
                mel.update_material_instance(mic)
                _ensure_mi_nanite_ready(ctx, mic, force_resave=True)
                try:
                    sm.set_material(idx, mic)
                except Exception:
                    pass
            if hasattr(sm, "post_edit_change"):
                try:
                    sm.post_edit_change()
                except Exception:
                    pass
            ctx.asset_save_loaded(sm, only_if_is_dirty=False)

        imported_meshes[pid] = sm

    # Ensure every existing /Game/Materials/Props_90s_CN MaterialInstance has MATUSAGE_NANITE resaved,
    # even on cached StaticMeshes where need_bind was False (eliminates checkerboard fallbacks & shader recompiles).
    _refresh_cn90s_material_instances_nanite(ctx, force_resave=(not master_had_nanite))

    ctx.log_info(f"[PurchasedAssets] 1999 CN Furniture ready: {len(imported_meshes)}/{len(props)} StaticMeshes")
    return imported_meshes


def _spawn_static_prop(
    ctx: Any,
    sm: Any,
    loc_cm: Tuple[float, float, float],
    yaw_deg: float,
    scale: float,
    label: str,
    folder: str,
    cast_shadow: bool = True,
    collision: bool = True,
    max_draw_distance: float = 0.0,
    affect_sdf: bool = False,
) -> Optional[Any]:
    if sm is None:
        return None
    rot = unreal.Rotator(roll=0.0, pitch=0.0, yaw=float(yaw_deg))
    act = ctx.spawn_actor(unreal.StaticMeshActor, loc_cm, rot, label=label, folder=folder)
    if act is None:
        return None
    if hasattr(act, "set_actor_tick_enabled"):
        try:
            act.set_actor_tick_enabled(False)
        except Exception:
            pass
    smc = ctx.safe_get_prop(act, "static_mesh_component")
    if smc is not None:
        smc.set_static_mesh(sm)
        if hasattr(unreal, "ComponentMobility"):
            ctx.safe_set_prop(smc, "mobility", unreal.ComponentMobility.STATIC)
        ctx.safe_set_prop(smc, "cast_shadow", bool(cast_shadow))
        # Disable Mesh SDF tracing & overlap/step-up physics overhead on decorative/small interior props
        ctx.safe_set_prop(smc, "affect_distance_field_lighting", bool(affect_sdf))
        ctx.safe_set_prop(smc, "generate_overlap_events", False)
        if hasattr(unreal, "CanBeCharacterBase"):
            ctx.safe_set_prop(smc, "can_character_step_up_on", unreal.CanBeCharacterBase.ECB_NO)
        if max_draw_distance > 0.0:
            ctx.safe_set_prop(smc, "ld_max_draw_distance", float(max_draw_distance))
            if hasattr(smc, "set_cull_distance"):
                try:
                    smc.set_cull_distance(float(max_draw_distance))
                except Exception:
                    pass
        if not collision and hasattr(unreal, "CollisionEnabled"):
            try:
                smc.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
                smc.set_collision_profile_name("NoCollision", False)
            except Exception:
                pass
            ctx.safe_set_prop(smc, "can_ever_affect_navigation", False)
        elif collision and hasattr(unreal, "CollisionEnabled"):
            try:
                smc.set_collision_enabled(unreal.CollisionEnabled.QUERY_AND_PHYSICS)
                smc.set_collision_profile_name("BlockAll", False)
            except Exception:
                pass
    act.set_actor_scale3d(unreal.Vector(float(scale), float(scale), float(scale)))
    return act


def spawn_prop_with_pawn_blocker(
    ctx: Any,
    sm: Any,
    loc_cm: Tuple[float, float, float],
    yaw_deg: float,
    scale: float,
    label: str,
    folder: str,
    cast_shadow: bool = True,
    collision: bool = True,
    max_draw_distance: float = 0.0,
    affect_sdf: bool = False,
    blocker_batcher: Any = None,
    blocker_group: str = "Batch_Millennium_PawnBlockers",
    cube_sm: Any = None,
) -> Optional[Any]:
    """Spawn a purchased prop AND pair every blocking floor prop with a tight Z=[0..190cm] invisible pawn blocker."""
    act = _spawn_static_prop(
        ctx, sm, loc_cm, yaw_deg, scale, label, folder,
        cast_shadow=cast_shadow, collision=collision,
        max_draw_distance=max_draw_distance, affect_sdf=affect_sdf,
    )
    if act is not None and collision and float(loc_cm[2]) < 20.0:
        import build_1f_original_level as f1lib
        c_sm = cube_sm or ctx.asset_load("/Engine/BasicShapes/Cube")
        f1lib.add_prop_pawn_blocker(
            ctx, c_sm, blocker_batcher, blocker_group, folder + "/Collision",
            sm, loc_cm, yaw_deg, (float(scale), float(scale), float(scale)),
            label=f"PawnBlocker_{label}",
        )
    return act


def spawn_1f_millennium_purchased_props(ctx: Any) -> Dict[str, int]:
    """
    Dress 1F (L_1F_PTDemo) with:
      - 7 Hero 1999 Chinese Nostalgic Furniture pieces (Pack: E:\\2024怀旧家具C4D模型)
      - 14 Curated Low-Poly Street Trash / Old Electronics props (Pack: Future City VOL.4 Street Trash)
    Every coordinate is clearance-verified against 1F doors, meters, wardrobes, and patrol corridor.
    """
    cn90s_meshes = import_cn90s_furniture_assets(ctx)
    cn90s_spawned = 0
    trash_spawned = 0
    import build_1f_original_level as f1lib
    cube_sm = ctx.asset_load("/Engine/BasicShapes/Cube")
    blocker_batcher = f1lib._StaticInstanceBatcher()

    # -------------------------------------------------------------------------
    # A) 1999 Chinese Nostalgic Furniture (E:\2024怀旧家具C4D模型)
    #    UE5 FBX import maps Blender -Y forward to local +Y front -> verified in Shot 3:
    #    yaw=-90 -> front faces +X (North into room), yaw=0 -> faces +Y (East), yaw=90 -> faces -X (South), yaw=180 -> faces -Y (West).
    # -------------------------------------------------------------------------
    cn90s_placements = [
        # 1) Room B (101 Parlor, X=[160..480], Y=[-1120..-480]):
        #    Iconic 3-door wooden sideboard + B&W CRT TV + thermos on South wall (X=196, Y=-945) facing +X into parlor
        ("CN90s_101Parlor_CabinetTV", "SM_CN90s_CabinetTVSet", (196.0, -945.0, 0.0), -90.0, 1.0, True, True),
        #    Vintage Butterfly sewing machine against West wall (X=355, Y=-1082) facing +Y (East)
        ("CN90s_101Parlor_SewingMachine", "SM_CN90s_SewingMachine", (355.0, -1082.0, 0.0), 0.0, 1.0, True, True),
        #    Vintage framed B&W family photo trio mounted above the sideboard on South wall facing +X
        ("CN90s_101Parlor_PhotoFrames", "SM_CN90s_PhotoFrames", (174.0, -945.0, 186.0), -90.0, 1.0, False, False),
        #    Wall-mounted iron wire-cage electric fan on North parlor wall facing -X
        ("CN90s_101Parlor_WallFan", "SM_CN90s_WallIronFan", (452.0, -830.0, 212.0), 90.0, 1.0, False, False),
        # 2) Room F (101 Inner Bedroom, X=[480..800], Y=[-1120..-480]):
        #    Bamboo washbasin stand with red floral enamel basin in NW corner facing -X
        ("CN90s_101Bed_WashbasinStand", "SM_CN90s_WashbasinStand", (738.0, -840.0, 0.0), 90.0, 0.96, True, True),
        # 3) Room A (Duty Office / 老周传达室, X=[-800..-160], Y=[-800..-160]):
        #    Olive-green 1999 refrigerator with upside-down Fu & posters against North wall facing -X
        ("CN90s_Duty_RetroFridge", "SM_CN90s_RetroFridge", (-215.0, -455.0, 0.0), 90.0, 1.0, True, True),
        #    Wall iron fan mounted above Lao Zhou's main desk on East wall facing -Y (keeps X=-800 exterior window clear!)
        ("CN90s_Duty_WallFan", "SM_CN90s_WallIronFan", (-615.0, -178.5, 218.0), 180.0, 0.95, False, False),
        #    Framed 90s station group photos on Duty Office West wall facing +Y
        ("CN90s_Duty_PhotoFrames", "SM_CN90s_PhotoFrames", (-525.0, -782.0, 178.0), 0.0, 0.95, False, False),
        # 4) Main Corridor & South Foyer (Hero Shot 1 visible nostalgia storytelling!):
        #    1999 Red rotary public payphone mounted on Foyer West wall facing +Y
        ("CN90s_Foyer_RedPayphone", "SM_CN90s_RedPayphone", (-468.0, -148.0, 146.0), 0.0, 1.05, True, False),
        #    Second red rotary payphone on Main Corridor South wall facing +X (into main corridor!)
        ("CN90s_MainCorridor_RedPayphone", "SM_CN90s_RedPayphone", (-144.0, -185.0, 148.0), -90.0, 1.05, True, False),
        # 5) Room D (Public Washroom, X=[160..800], Y=[-480..160]):
        #    Classic enamel washbasin stand against West wall facing +Y
        ("CN90s_Washroom_WashbasinStand", "SM_CN90s_WashbasinStand", (455.0, -425.0, 0.0), 0.0, 0.96, True, True),
    ]

    small_cn90s_meshes = {"SM_CN90s_PhotoFrames", "SM_CN90s_WallIronFan"}
    for label, mesh_id, loc, yaw, scl, shd, col in cn90s_placements:
        sm = cn90s_meshes.get(mesh_id)
        # Keep interior 90s furniture out of Lumen SDF cards; cull through walls cleanly beyond 1600-1800cm
        draw_dist = 1600.0 if mesh_id in small_cn90s_meshes else 1800.0
        if (
            spawn_prop_with_pawn_blocker(
                ctx,
                sm,
                loc,
                yaw,
                scl,
                label,
                "02_1F_MillenniumFurniture",
                shd,
                col,
                max_draw_distance=draw_dist,
                affect_sdf=False,
                blocker_batcher=blocker_batcher,
                blocker_group="Batch_1F_MillenniumPawnBlockers",
                cube_sm=cube_sm,
            )
            is not None
        ):
            cn90s_spawned += 1

    # -------------------------------------------------------------------------
    # B) Street Trash & Discarded 1990s Electronics (Future City VOL.4 Street Trash LP)
    #    Every bulky trash bag, box, CRT, and container has BlockAll + tight pawn blocker;
    #    only flat paper/debris scatter (SM_Trash_Scatter_*) remains non-blocking!
    # -------------------------------------------------------------------------
    trash_placements = [
        # Main Corridor South wall near Foyer/West link (tucked tight along X=-126 baseboard, zero path blocking)
        ("Trash_1F_MainS_Bag01a", f"{PALMETRO_LP_DIR}/SM_Trashbags_01a", (-118.0, 260.0, 0.0), 25.0, 0.92, False, True),
        ("Trash_1F_MainS_Bag01b", f"{PALMETRO_LP_DIR}/SM_Trashbags_01b", (-122.0, 212.0, 0.0), 110.0, 0.86, False, True),
        ("Trash_1F_MainN_OldCRT", f"{PALMETRO_LP_DIR}/SM_Trash_Tech_02a", (118.0, -825.0, 0.0), -155.0, 0.95, True, True),
        ("Trash_1F_MainS_Scatter01a", f"{PALMETRO_LP_DIR}/SM_Trash_Scatter_01a", (-102.0, -345.0, 0.5), 14.0, 1.0, False, False),
        ("Trash_1F_MainN_Scatter01c", f"{PALMETRO_LP_DIR}/SM_Trash_Scatter_01c", (96.0, 185.0, 0.5), -42.0, 1.0, False, False),
        # South Foyer corners (left/right of sealed unit gate)
        ("Trash_1F_Foyer_Bag01c", f"{PALMETRO_LP_DIR}/SM_Trashbags_01c", (-695.0, 112.0, 0.0), -65.0, 0.95, False, True),
        ("Trash_1F_Foyer_Box03a", f"{PALMETRO_LP_DIR}/SM_Trash_03a", (-680.0, -114.0, 0.0), 38.0, 0.90, True, True),
        # Room C (102 Storage / 杂物间 — old broken electronics & stacked trash, separated cleanly from boxes/broom)
        ("Trash_1F_102_Tech03a", f"{PALMETRO_LP_DIR}/SM_Trash_Tech_03a", (-230.0, -1275.0, 0.0), 165.0, 0.95, True, True),
        ("Trash_1F_102_Tech04a", f"{PALMETRO_LP_DIR}/SM_Trash_Tech_04a", (-395.0, -1360.0, 0.0), 22.0, 0.95, True, True),
        ("Trash_1F_102_Bag01d", f"{PALMETRO_LP_DIR}/SM_Trashbags_01d", (-310.0, -1155.0, 0.0), -80.0, 0.92, False, True),
        # Room E (Property Tool Room / 物业工具房 — discarded industrial gear, clear of gas cylinder)
        ("Trash_1F_Tool_Tech08a", f"{PALMETRO_LP_DIR}/SM_Trash_Tech_08a", (335.0, 730.0, 0.0), -110.0, 0.95, True, True),
        ("Trash_1F_Tool_Container", f"{PALMETRO_LP_DIR}/SM_Trash_Containers_03a", (425.0, 725.0, 0.0), 180.0, 0.85, True, True),
        # North Rear Corridor (backyard bike corridor corner debris)
        ("Trash_1F_Rear_Bag01a", f"{PALMETRO_LP_DIR}/SM_Trashbags_01a", (1075.0, -860.0, 0.0), 50.0, 0.96, False, True),
        ("Trash_1F_Rear_Tech02b", f"{PALMETRO_LP_DIR}/SM_Trash_Tech_02b", (1065.0, -915.0, 0.0), -30.0, 0.92, True, True),
    ]

    for label, asset_path, loc, yaw, scl, shd, col in trash_placements:
        if not ctx.asset_exists(asset_path):
            continue
        sm = ctx.asset_load(asset_path)
        # Trash bags & floor scatter cull at 1500cm; larger CRT/container props cull at 1800cm (zero corridor pop)
        is_small_debris = ("Bag" in label) or ("Scatter" in label) or ("Box" in label)
        trash_draw_dist = 1500.0 if is_small_debris else 1800.0
        if (
            spawn_prop_with_pawn_blocker(
                ctx,
                sm,
                loc,
                yaw,
                scl,
                label,
                "02_1F_StreetTrash",
                shd,
                col,
                max_draw_distance=trash_draw_dist,
                affect_sdf=False,
                blocker_batcher=blocker_batcher,
                blocker_group="Batch_1F_MillenniumPawnBlockers",
                cube_sm=cube_sm,
            )
            is not None
        ):
            trash_spawned += 1

    b_stats = blocker_batcher.flush(ctx)
    ctx.log_info(
        f"[PurchasedAssets] Dressed 1F Millennium Dream world: "
        f"{cn90s_spawned} 90s CN furniture + {trash_spawned} Street Trash props "
        f"(pawn_blockers={b_stats['instances_batched']})."
    )
    return {"cn90s_spawned": cn90s_spawned, "trash_spawned": trash_spawned}


def spawn_main_menu_millennium_props(ctx: Any) -> int:
    """
    Add signature 1999 Millennium Dream nostalgic details to L_MainMenu corridor
    (red rotary payphone + vintage cabinet/CRT TV silhouette + doorway trash bag)
    so the title screen immediately radiates authentic 1999 Chinese dreamcore!
    """
    cn90s_meshes = import_cn90s_furniture_assets(ctx)
    count = 0
    menu_props = [
        # L_MainMenu corridor walls sit at Y=-120 (Left/North) and Y=+120 (Right/South).
        # Seat payphone & photo frames cleanly on wall faces and pull washbasin clear of Y=+120 wall (half-depth 32.2cm)!
        ("Menu_CN90s_RedPayphone", cn90s_meshes.get("SM_CN90s_RedPayphone"), (620.0, 113.0, 146.0), 180.0, 1.05, True, False),
        ("Menu_CN90s_PhotoFrames", cn90s_meshes.get("SM_CN90s_PhotoFrames"), (860.0, -117.0, 168.0), 0.0, 0.95, False, False),
        ("Menu_CN90s_Washbasin", cn90s_meshes.get("SM_CN90s_WashbasinStand"), (1035.0, 80.0, 0.0), 180.0, 0.94, True, False),
    ]
    for label, sm, loc, yaw, scl, shd, col in menu_props:
        if _spawn_static_prop(ctx, sm, loc, yaw, scl, label, "01_MenuProps", shd, col) is not None:
            count += 1

    bag_path = f"{PALMETRO_LP_DIR}/SM_Trashbags_01a"
    if ctx.asset_exists(bag_path):
        sm_bag = ctx.asset_load(bag_path)
        if _spawn_static_prop(ctx, sm_bag, (715.0, 96.0, 0.0), 32.0, 0.90, "Menu_TrashBag_01a", "01_MenuProps", False, False) is not None:
            count += 1

    ctx.log_info(f"[PurchasedAssets] Dressed L_MainMenu with {count} Millennium Dream nostalgic props.")
    return count

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
《幸福里 404》UE 5.9 · 关卡过渡加载画面（green-phosphor loading curtain）
------------------------------------------------------------------------------
Architecture (pure Blueprint, no C++):
  - GI_XingfuliGameInstance gains vars:
        PendingTargetLevel   (Name)   -- where to go after the curtain
        TransitionMinSeconds (float)  -- minimum curtain time (default 1.2)
        TransitionElapsed    (float)  -- live elapsed seconds
        TransitionDisplayPct (float)  -- smoothed 0..100 shown by the HUD
    and a parameterless custom event GotoLoading that resets the counters and
    OpenLevel("L_Loading"). Callers do:
        Set GI.PendingTargetLevel -> (optional) Set GI.TransitionMinSeconds
        -> Call GI.GotoLoading
    This mirrors the project's existing StartTutorial / PersistSave pattern
    (the project never uses parameterized Blueprint functions).
  - L_Loading: empty map, GM_Loading (no pawn, HUD_Loading), one
    BP_LoadingTransition actor. Its Tick advances the display percent with the
    same easing rules as src/components/SceneWarmupOverlay.tsx, then calls
    OpenLevel(PendingTargetLevel). A hard 8 s failsafe guarantees no hangs.
  - HUD_Loading: draws T_Loading_Background (full screen), T_Loading_Static
    (title block + dark trough) and N lit segments via HUD.DrawRect.

Entry point: build_transition(ctx)  -- ctx = build_pt_demo._fw_ctx()
Run inside UnrealEditor headless after the framework has been built.
"""
from __future__ import annotations

import subprocess
from typing import Any, Dict, Optional

import build_pt_demo as BPD  # noqa: E402
import build_game_framework as BGF  # noqa: E402
import build_tape_desk as BTD  # noqa: E402

unreal = BPD.unreal

LOADING_MAP_PATH = "/Game/Maps/L_Loading"
LOADING_TEX_DIR = "/Game/Textures/HUD_Loading"
LOADING_SRC_DIRNAME = "LoadingTex"
GI_BP_NAME = "GI_XingfuliGameInstance"
TOTAL_SEGMENTS = 24
FAILSAFE_SECONDS = 8.0
DEFAULT_MIN_SECONDS = 1.2

# Bar geometry in 1280x720 reference pixels; must match loading_textures.py.
BAR_W = 400 * 1.6
BAR_H = 12 * 1.6
BAR_PAD = 6 * 1.6
BAR_GAP = 3.0
BAR_Y0 = 548.0
REF_W, REF_H = 1280.0, 720.0
SEG_W = (BAR_W - BAR_PAD * 2 - BAR_GAP * (TOTAL_SEGMENTS - 1)) / TOTAL_SEGMENTS
SEG_X0 = REF_W / 2 - BAR_W / 2 + BAR_PAD

PHOS_LIT = "(R=0.4823,G=0.7098,B=0.4941,A=1.0)"    # #7bb57e
PHOS_LEAD = "(R=0.7686,G=0.9686,B=0.7765,A=1.0)"    # #c4f7c6


# ---------------------------------------------------------------------------
# 1. Textures
# ---------------------------------------------------------------------------
def ensure_loading_textures(ctx: Any) -> Dict[str, Any]:
    """Generate PNGs with system python, then import into /Game/Textures/HUD_Loading."""
    src_dir = ctx.PROJECT_DIR / "Saved" / LOADING_SRC_DIRNAME
    src_dir.mkdir(parents=True, exist_ok=True)
    gen = ctx.PROJECT_DIR / "Scripts" / "loading_textures.py"
    try:
        proc = subprocess.run(
            ["python", str(gen), str(src_dir)],
            capture_output=True, text=True, timeout=120, cwd=str(ctx.PROJECT_DIR),
        )
        if proc.returncode != 0:
            ctx.log_warn(f"Loading PNG generation issue: {(proc.stderr or '').strip()[:240]}")
    except Exception as exc:  # pragma: no cover - editor environment only
        ctx.log_warn(f"Loading PNG generation exception: {exc}")

    ctx.ensure_dir(LOADING_TEX_DIR)
    out: Dict[str, Any] = {}
    for key, name in (("bg", "T_Loading_Background"), ("static", "T_Loading_Static")):
        png = src_dir / f"{name}.png"
        if not png.is_file():
            ctx.log_warn(f"Missing loading PNG: {png}")
            continue
        tex = ctx.run_import_task(png, LOADING_TEX_DIR, name)
        if tex is not None:
            ctx.safe_set_prop(tex, "srgb", True)
            ctx.safe_set_prop(tex, "never_stream", True)
            ctx.safe_set_prop(tex, "mip_gen_settings", unreal.TextureMipGenSettings.TMGS_NO_MIPMAPS)
            ctx.asset_save_loaded(tex, only_if_is_dirty=True)
            out[key] = tex
    return out


# ---------------------------------------------------------------------------
# 2. GameInstance class path (vars + GotoLoading live in build_game_framework.py)
# ---------------------------------------------------------------------------
def _gi_class_path(ctx: Any) -> str:
    path = f"{ctx.BP_DEST_DIR}/{GI_BP_NAME}"
    gi_bp = ctx.asset_load(path) if ctx.asset_exists(path) else None
    if gi_bp is None:
        ctx.log_err(f"{GI_BP_NAME} not found; build the framework first.")
        return ""
    return gi_bp.generated_class().get_path_name()


# ---------------------------------------------------------------------------
# 3. Transition actor: Tick -> advance %, OpenLevel(target)
# ---------------------------------------------------------------------------
def build_transition_actor(ctx: Any, gi_cls_path: str) -> Optional[Any]:
    bp = BTD._new_bp(ctx, "BP_LoadingTransition", unreal.Actor)
    if bp is None:
        return None
    bel = unreal.BlueprintEditorLibrary
    bge = unreal.BlueprintGraphEditor
    t_float = bel.get_basic_type_by_name("float")
    t_bool = bel.get_basic_type_by_name("bool")
    eg = bel.find_event_graph(bp)
    ed = bge.get_graph_editor(eg)
    for vn, vt, vd in (("Elapsed", t_float, "0.0"), ("bOpened", t_bool, "false")):
        ed.add_member_variable(vn, vt, vd)
    # Declare the custom event first and compile once so the generated class
    # path is valid when the Tick graph calls it (same as BP_OpeningCinemaDirector).
    n_fs = ed.add_custom_event_node("FailsafeOpen")
    bel.compile_blueprint(bp)
    own_cls_path = bp.generated_class().get_path_name()

    def _cast_gi(in_exec: Any, tag: str):
        n_ggi = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetGameInstance")
        n_cast = bel.create_node_from_reference(eg, f"cast {gi_cls_path}", unreal.Vector2D(0, 0))
        ctx._bp_wire(in_exec, bel.find_execute_pin(n_cast), f"{tag}.CastGI")
        ctx._bp_wire(bel.find_result_pin(n_ggi), bel.find_input_pin(n_cast, "Object"), f"{tag}.GIObj")
        return bel.find_then_pin(n_cast), bel.find_output_pin(n_cast, "CastFailed"), ctx._bp_cast_obj_pin(n_cast)

    # BeginPlay: push elapsed=0 / pct=0 onto the GI (fresh curtain every time).
    n_bp = bel.create_entry_point(eg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, 0))
    t_gi, _f_gi, as_gi = _cast_gi(bel.find_then_pin(n_bp), "LT.BP")
    prev = t_gi
    for vn in ("TransitionElapsed", "TransitionDisplayPct"):
        n_s = ed.add_set_member_variable_node(vn, gi_cls_path)
        ctx._bp_wire(prev, bel.find_execute_pin(n_s), f"LT.BP.Set{vn}")
        ctx._bp_wire(as_gi, bel.find_self_pin(n_s), f"LT.BP.Self{vn}")
        ctx._bp_set_pin(n_s, vn, "0.0")
        prev = bel.find_then_pin(n_s)

    # Tick: Elapsed += dt ; pct = clamp(Elapsed / Min * 100)
    #       done = (Elapsed >= Min) OR (Elapsed >= FAILSAFE) -> FailsafeOpen
    n_tick = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 500))
    t_gi2, _f2, as_gi2 = _cast_gi(bel.find_then_pin(n_tick), "LT.Tick")
    n_add = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_DoubleDouble")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("Elapsed")), bel.find_input_pin(n_add, "A"), "LT.ElA")
    ctx._bp_wire(bel.find_output_pin(n_tick, "DeltaSeconds"), bel.find_input_pin(n_add, "B"), "LT.ElB")
    n_set_el = ed.add_set_member_variable_node("Elapsed")
    ctx._bp_wire(t_gi2, bel.find_execute_pin(n_set_el), "LT.ElSet")
    ctx._bp_wire(bel.find_result_pin(n_add), bel.find_input_pin(n_set_el, "Elapsed"), "LT.ElVal")

    n_min = ed.add_get_member_variable_node("TransitionMinSeconds", gi_cls_path)
    ctx._bp_wire(as_gi2, bel.find_self_pin(n_min), "LT.MinSelf")
    n_div = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Divide_DoubleDouble")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("Elapsed")), bel.find_input_pin(n_div, "A"), "LT.DivA")
    ctx._bp_wire(bel.find_result_pin(n_min), bel.find_input_pin(n_div, "B"), "LT.DivB")
    n_pct = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
    ctx._bp_wire(bel.find_result_pin(n_div), bel.find_input_pin(n_pct, "A"), "LT.PctA")
    ctx._bp_set_pin(n_pct, "B", "100.0")
    n_clamp = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FClamp")
    ctx._bp_wire(bel.find_result_pin(n_pct), bel.find_input_pin(n_clamp, "Value"), "LT.ClV")
    ctx._bp_set_pin(n_clamp, "Min", "0.0")
    ctx._bp_set_pin(n_clamp, "Max", "100.0")
    n_set_pct = ed.add_set_member_variable_node("TransitionDisplayPct", gi_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_set_el), bel.find_execute_pin(n_set_pct), "LT.PctSet")
    ctx._bp_wire(as_gi2, bel.find_self_pin(n_set_pct), "LT.PctSelf")
    ctx._bp_wire(bel.find_result_pin(n_clamp), bel.find_input_pin(n_set_pct, "TransitionDisplayPct"), "LT.PctVal")

    n_ge = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_DoubleDouble")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("Elapsed")), bel.find_input_pin(n_ge, "A"), "LT.GeA")
    ctx._bp_wire(bel.find_result_pin(n_min), bel.find_input_pin(n_ge, "B"), "LT.GeB")
    n_ge_fs = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_DoubleDouble")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("Elapsed")), bel.find_input_pin(n_ge_fs, "A"), "LT.GeFsA")
    ctx._bp_set_pin(n_ge_fs, "B", f"{FAILSAFE_SECONDS}")
    n_or = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanOR")
    ctx._bp_wire(bel.find_result_pin(n_ge), bel.find_input_pin(n_or, "A"), "LT.OrA")
    ctx._bp_wire(bel.find_result_pin(n_ge_fs), bel.find_input_pin(n_or, "B"), "LT.OrB")
    n_br = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_set_pct), bel.find_execute_pin(n_br), "LT.Br")
    ctx._bp_wire(bel.find_result_pin(n_or), bel.find_condition_pin(n_br), "LT.BrC")
    n_call_fs = ed.add_call_function_node(f"{own_cls_path}.FailsafeOpen")
    ctx._bp_wire(bel.find_then_pin(n_br), bel.find_execute_pin(n_call_fs), "LT.DoneOpen")

    # FailsafeOpen (also the normal "done" path): guard bOpened, OpenLevel(target).
    n_br2 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_fs), bel.find_execute_pin(n_br2), "LT.FSBr")
    n_not = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bOpened")), bel.find_input_pin(n_not, "A"), "LT.NotA")
    ctx._bp_wire(bel.find_result_pin(n_not), bel.find_condition_pin(n_br2), "LT.FSC")
    n_sbo = ed.add_set_member_variable_node("bOpened")
    ctx._bp_wire(bel.find_then_pin(n_br2), bel.find_execute_pin(n_sbo), "LT.SetOpen")
    ctx._bp_set_pin(n_sbo, "bOpened", "true")
    t_gi3, _f3, as_gi3 = _cast_gi(bel.find_then_pin(n_sbo), "LT.FSGI")
    n_tgt = ed.add_get_member_variable_node("PendingTargetLevel", gi_cls_path)
    ctx._bp_wire(as_gi3, bel.find_self_pin(n_tgt), "LT.TgtSelf")
    n_ol = ed.add_call_function_node("/Script/Engine.GameplayStatics.OpenLevel")
    ctx._bp_wire(t_gi3, bel.find_execute_pin(n_ol), "LT.Open")
    ctx._bp_wire(bel.find_result_pin(n_tgt), bel.find_input_pin(n_ol, "LevelName"), "LT.OpenLvl")
    ctx._bp_set_pin(n_ol, "bAbsolute", "true")

    ctx._bp_assert_clean_compile(bp, "BP_LoadingTransition")
    ctx.asset_save_loaded(bp, only_if_is_dirty=False)
    return bp


# ---------------------------------------------------------------------------
# 4. HUD: background + static text + N lit segments
# ---------------------------------------------------------------------------
def build_loading_hud(ctx: Any, gi_cls_path: str, texs: Dict[str, Any]) -> Optional[Any]:
    bp = BTD._new_bp(ctx, "HUD_Loading", unreal.HUD)
    if bp is None:
        return None
    bel = unreal.BlueprintEditorLibrary
    bge = unreal.BlueprintGraphEditor
    eg = bel.find_event_graph(bp)
    hed = bge.get_graph_editor(eg)
    t_tex = bel.get_object_reference_type(unreal.Texture2D)
    for vn in ("BgTex", "StaticTex"):
        hed.add_member_variable(vn, t_tex, "")
    cdo = unreal.get_default_object(bp.generated_class())
    if texs.get("bg") is not None:
        ctx.safe_set_prop(cdo, "BgTex", texs["bg"])
    if texs.get("static") is not None:
        ctx.safe_set_prop(cdo, "StaticTex", texs["static"])

    n_draw = bel.create_entry_point(eg, "entry self.ReceiveDrawHUD", unreal.Vector2D(0, 0))
    n_fx = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Conv_IntToDouble")
    n_fy = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Conv_IntToDouble")
    ctx._bp_wire(bel.find_output_pin(n_draw, "SizeX"), bel.find_input_pin(n_fx, "InInt"), "LD.SX")
    ctx._bp_wire(bel.find_output_pin(n_draw, "SizeY"), bel.find_input_pin(n_fy, "InInt"), "LD.SY")
    fx, fy = bel.find_result_pin(n_fx), bel.find_result_pin(n_fy)

    exec_p = bel.find_then_pin(n_draw)
    for var in ("BgTex", "StaticTex"):
        n_gt = hed.add_get_member_variable_node(var)
        n_dt = hed.add_call_function_node("/Script/Engine.HUD.DrawTexture")
        ctx._bp_wire(exec_p, bel.find_execute_pin(n_dt), f"LD.{var}.Exec")
        ctx._bp_wire(bel.find_result_pin(n_gt), bel.find_input_pin(n_dt, "Texture"), f"LD.{var}.Tex")
        ctx._bp_set_pin(n_dt, "ScreenX", "0.0")
        ctx._bp_set_pin(n_dt, "ScreenY", "0.0")
        ctx._bp_wire(fx, bel.find_input_pin(n_dt, "ScreenW"), f"LD.{var}.W")
        ctx._bp_wire(fy, bel.find_input_pin(n_dt, "ScreenH"), f"LD.{var}.H")
        ctx._bp_set_pin(n_dt, "TextureUWidth", "1.0")
        ctx._bp_set_pin(n_dt, "TextureVHeight", "1.0")
        exec_p = bel.find_then_pin(n_dt)

    # Progress: GI.TransitionDisplayPct -> lit segment count (clamped 0..24).
    # The Cast MUST sit on the exec chain: a pure-data cast with a dangling exec
    # pin is pruned by the compiler ("连接的值不可用"), leaving Target unconnected.
    n_ggi = hed.add_call_function_node("/Script/Engine.GameplayStatics.GetGameInstance")
    n_cast = bel.create_node_from_reference(eg, f"cast {gi_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(exec_p, bel.find_execute_pin(n_cast), "LD.CastGI")
    ctx._bp_wire(bel.find_result_pin(n_ggi), bel.find_input_pin(n_cast, "Object"), "LD.GIObj")
    as_gi = ctx._bp_cast_obj_pin(n_cast)
    exec_p = bel.find_then_pin(n_cast)
    n_pct = hed.add_get_member_variable_node("TransitionDisplayPct", gi_cls_path)
    ctx._bp_wire(as_gi, bel.find_self_pin(n_pct), "LD.PctSelf")
    n_seg = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
    ctx._bp_wire(bel.find_result_pin(n_pct), bel.find_input_pin(n_seg, "A"), "LD.SegA")
    ctx._bp_set_pin(n_seg, "B", f"{TOTAL_SEGMENTS / 100.0}")
    n_seg_floor = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.FClamp")
    ctx._bp_wire(bel.find_result_pin(n_seg), bel.find_input_pin(n_seg_floor, "Value"), "LD.SegClV")
    ctx._bp_set_pin(n_seg_floor, "Min", "0.0")
    ctx._bp_set_pin(n_seg_floor, "Max", f"{TOTAL_SEGMENTS}.0")

    # Lit segments: Branch(i < seg) -> DrawRect, chained.
    for i in range(TOTAL_SEGMENTS):
        n_lt = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Less_DoubleDouble")
        ctx._bp_set_pin(n_lt, "A", f"{i}.0")
        ctx._bp_wire(bel.find_result_pin(n_seg_floor), bel.find_input_pin(n_lt, "B"), f"LD.Lt{i}B")
        n_b = hed.add_branch_node()
        ctx._bp_wire(exec_p, bel.find_execute_pin(n_b), f"LD.Br{i}")
        ctx._bp_wire(bel.find_result_pin(n_lt), bel.find_condition_pin(n_b), f"LD.Br{i}C")
        n_dr = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
        ctx._bp_wire(bel.find_then_pin(n_b), bel.find_execute_pin(n_dr), f"LD.Rect{i}")
        x0 = (SEG_X0 + i * (SEG_W + BAR_GAP)) / REF_W
        y0 = (BAR_Y0 + BAR_PAD) / REF_H
        ctx._bp_wire(BGF._add_mul(hed, bel, fx, f"{x0:.6f}", f"LD.X{i}", ctx), bel.find_input_pin(n_dr, "ScreenX"), f"LD.RX{i}")
        ctx._bp_wire(BGF._add_mul(hed, bel, fy, f"{y0:.6f}", f"LD.Y{i}", ctx), bel.find_input_pin(n_dr, "ScreenY"), f"LD.RY{i}")
        ctx._bp_wire(BGF._add_mul(hed, bel, fx, f"{SEG_W / REF_W:.6f}", f"LD.W{i}", ctx), bel.find_input_pin(n_dr, "ScreenW"), f"LD.RW{i}")
        ctx._bp_wire(BGF._add_mul(hed, bel, fy, f"{BAR_H / REF_H:.6f}", f"LD.H{i}", ctx), bel.find_input_pin(n_dr, "ScreenH"), f"LD.RH{i}")
        ctx._bp_set_pin(n_dr, "RectColor", PHOS_LEAD)
        exec_p = bel.find_then_pin(n_dr)

    ctx._bp_assert_clean_compile(bp, "HUD_Loading")
    ctx.asset_save_loaded(bp, only_if_is_dirty=False)
    return bp


# ---------------------------------------------------------------------------
# 5. GameMode + level
# ---------------------------------------------------------------------------
def build_loading_level(ctx: Any, hud_bp: Any, actor_bp: Any) -> None:
    gm_bp = BTD._new_bp(ctx, "GM_Loading", unreal.GameModeBase)
    if gm_bp is not None:
        bel = unreal.BlueprintEditorLibrary
        bel.compile_blueprint(gm_bp)
        cdo = unreal.get_default_object(gm_bp.generated_class())
        ctx.safe_set_prop(cdo, "default_pawn_class", None)
        if hud_bp is not None:
            ctx.safe_set_prop(cdo, "hud_class", hud_bp.generated_class())
        ctx._bp_assert_clean_compile(gm_bp, "GM_Loading")
        ctx.asset_save_loaded(gm_bp, only_if_is_dirty=False)

    ctx.ensure_dir("/Game/Maps")
    level_sub = ctx.get_subsystem("LevelEditorSubsystem")
    if not ctx.asset_exists(LOADING_MAP_PATH):
        level_sub.new_level(LOADING_MAP_PATH)
    else:
        level_sub.load_level(LOADING_MAP_PATH)
        actor_sub = ctx.get_subsystem("EditorActorSubsystem")
        for act in list(actor_sub.get_all_level_actors() or []):
            try:
                if act.get_class().get_name() not in {"WorldSettings", "Brush", "DefaultPhysicsVolume", "GameNetworkManager"}:
                    actor_sub.destroy_actor(act)
            except Exception:
                pass
    if actor_bp is not None:
        BPD.spawn_actor(actor_bp.generated_class(), (0, 0, 0), label="LoadingTransition")
    u_sub = ctx.get_subsystem("UnrealEditorSubsystem")
    cur_w = u_sub.get_editor_world() if u_sub and hasattr(u_sub, "get_editor_world") else None
    if cur_w is not None and gm_bp is not None:
        ws = cur_w.get_world_settings()
        if ws is not None:
            ctx.safe_set_prop(ws, "default_game_mode", gm_bp.generated_class())
    level_sub.save_current_level()
    ctx.log_info("L_Loading built (GM_Loading + HUD_Loading + BP_LoadingTransition).")


def build_transition(ctx: Any) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    texs = ensure_loading_textures(ctx)
    out["textures"] = texs
    gi_cls_path = _gi_class_path(ctx)
    if not gi_cls_path:
        return out
    actor_bp = build_transition_actor(ctx, gi_cls_path)
    hud_bp = build_loading_hud(ctx, gi_cls_path, texs)
    build_loading_level(ctx, hud_bp, actor_bp)
    out["actor"] = actor_bp
    out["hud"] = hud_bp
    return out


if __name__ == "__main__":
    if unreal is not None:
        build_transition(BPD._fw_ctx())

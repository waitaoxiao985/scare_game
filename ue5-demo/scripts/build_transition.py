#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Load patrol dependencies at the desk or in L_Loading. Keep the same HUD until the camera is ready."""
from __future__ import annotations

import subprocess
import transition_engine as progress
from flow_nodes import Graph
from typing import Any, Dict, Optional

import build_pt_demo as BPD  # noqa: E402
import build_game_framework as BGF  # noqa: E402
import build_tape_desk as BTD  # noqa: E402

unreal = BTD.unreal  # build_pt_demo also imports us during standalone map assembly

LOADING_MAP_PATH = "/Game/Maps/L_Loading"
LOADING_TEX_DIR = "/Game/Textures/HUD_Loading"
LOADING_SRC_DIRNAME = "LoadingTex"
GI_BP_NAME = "GI_XingfuliGameInstance"
TOTAL_SEGMENTS = progress.TOTAL

# Bar geometry in 1280x720 reference pixels; must match loading_textures.py.
BAR_W = 640.0
BAR_H = 20.0
BAR_PAD = 10.0
BAR_GAP = 3.0
BAR_Y0 = 548.0
REF_W, REF_H = 1280.0, 720.0
SEG_W = (BAR_W - BAR_PAD * 2 - BAR_GAP * (TOTAL_SEGMENTS - 1)) / TOTAL_SEGMENTS
SEG_X0 = REF_W / 2 - BAR_W / 2 + BAR_PAD
SEG_HALO = 10.0
STAGE_LABEL_X = 324.0
STAGE_LABEL_Y = 509.0
STAGE_LABEL_W = 560.0
STAGE_LABEL_H = 44.0

PHOS_LIT = "(R=0.8784,G=0.7765,B=0.5490,A=0.96)"    # warm antique gold
PHOS_LEAD = "(R=0.9804,G=0.9412,B=0.8314,A=1.0)"    # warm ivory-gold leading pip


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
    items = [
        ("bg", "T_Loading_Background"),
        ("static", "T_Loading_Static"),
        ("stage1", "T_Loading_Stage1"),
        ("stage2", "T_Loading_Stage2"),
        ("seg_lit", "T_Loading_SegLit"),
        ("seg_lead", "T_Loading_SegLead"),
        ("digit_pct", f"T_Loading_Digit_{ord('%')}"),
    ]
    for d_ch in "0123456789":
        items.append((f"digit_{d_ch}", f"T_Loading_Digit_{ord(d_ch)}"))
    for key, name in items:
        png = src_dir / f"{name}.png"
        if not png.is_file():
            ctx.log_warn(f"Missing loading PNG: {png}")
            continue
        tex = ctx.run_import_task(png, LOADING_TEX_DIR, name)
        if tex is not None:
            ctx.safe_set_prop(tex, "srgb", True)
            ctx.safe_set_prop(tex, "never_stream", True)
            ctx.safe_set_prop(tex, "mip_gen_settings", unreal.TextureMipGenSettings.TMGS_NO_MIPMAPS)
            if hasattr(unreal, "TextureGroup"):
                ctx.safe_set_prop(tex, "lod_group", unreal.TextureGroup.TEXTUREGROUP_UI)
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
    t_bool = bel.get_basic_type_by_name("bool")
    t_int = bel.get_basic_type_by_name("int")
    eg = bel.find_event_graph(bp)
    ed = bge.get_graph_editor(eg)
    ed.add_member_variable("CompletedLoads", t_int, "-1")
    ed.add_member_variable("bOpened", t_bool, "false")
    bel.compile_blueprint(bp)
    tick = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0,0))
    load_step(ctx, ed, bel, eg, gi_cls_path, bel.find_then_pin(tick))
    ctx._bp_assert_clean_compile(bp, "BP_LoadingTransition")
    ctx.asset_save_loaded(bp, only_if_is_dirty=False)
    return bp


def load_step(ctx, ed, bel, eg, gi_cls_path, prev):
    """Same loader for tape playback and direct continue. Do not travel just to display UI."""
    graph = Graph(ctx, ed, bel)
    _, start = graph.test(prev, graph.var("bOpened"))
    p, _, instance = BGF._wire_cast_gi(eg, ed, bel, gi_cls_path, start, "Load", ctx)
    gi = gi_cls_path, instance
    target = graph.var("PendingTargetLevel", gi)
    floor = graph.calc("BooleanOR", A=graph.calc("EqualEqual_NameName", A=target, B="L_1F_PTDemo"),
                       B=graph.calc("EqualEqual_NameName", A=target, B="L_6F_Prologue"))
    is_case = graph.calc("EqualEqual_NameName", A=target, B="L_2F_BeanMill")
    p, other = graph.test(p, graph.calc("BooleanOR", A=floor, B=is_case))
    # Present the curtain before starting the first blocking package. Never advance by elapsed time.
    units = graph.var("CompletedLoads")
    init, p = graph.test(p, graph.calc("Less_IntInt", A=units, B=0))
    graph.assign(graph.finish_editor_assets(init, textures=True), "CompletedLoads", 0)
    failed = []
    for i, path in enumerate(progress.PRELOAD):
        if not ctx.asset_exists(path.split('.')[0]):
            raise RuntimeError(f"Missing patrol dependency {path}")
        load, p = graph.test(p, graph.calc("EqualEqual_IntInt", A=units, B=i))
        dependency = graph.calc("SelectString", A=progress.CASE02_PRELOAD[i], B=path, bPickA=is_case)
        soft = graph.node("KismetSystemLibrary.MakeSoftObjectPath", PathString=dependency)
        ref = graph.node("KismetSystemLibrary.Conv_SoftObjPathToSoftObjRef", SoftObjectPath=bel.find_result_pin(soft))
        obj = graph.node("KismetSystemLibrary.LoadAsset_Blocking", Asset=bel.find_result_pin(ref))
        done = graph.chain(load, obj)
        valid = graph.node("KismetSystemLibrary.IsValid", Object=bel.find_result_pin(obj))
        held, bad = graph.test(done, bel.find_result_pin(valid))
        failed.append(bad)
        held = graph.assign(held, f"ArrivalRef{i}", bel.find_result_pin(obj), gi)
        held = graph.assign(held, "CompletedLoads", i+1)
        graph.assign(held, "TransitionDisplayPct", progress.percent(i+1), gi)
    # A missing dependency never counts as success. Leave the player a working menu.
    back = graph.assign(failed, "bOpened", "true")
    for i in range(len(progress.PRELOAD)):
        back = graph.assign(back, f"ArrivalRef{i}", "None", gi)
    graph.chain(back, graph.node("GameplayStatics.OpenLevel", LevelName="L_MainMenu", bAbsolute="true"))
    travel = graph.assign(p, "TransitionStage", 1, gi)
    opened = graph.assign([travel, other], "bOpened", "true")
    graph.chain(opened, graph.node("GameplayStatics.OpenLevel", LevelName=target, bAbsolute="true"))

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
    # 4. HUD: background + static text + 24 glowing lit/lead segments + KaiTi serif % readout
    t_tex = bel.get_object_reference_type(unreal.Texture2D)
    for vn, _tk in curtain_vars():
        hed.add_member_variable(vn, t_tex, "")
    bel.compile_blueprint(bp)
    cdo = unreal.get_default_object(bp.generated_class())
    for vn, tk in curtain_vars():
        if texs.get(tk) is not None:
            ctx.safe_set_prop(cdo, vn, texs[tk])

    n_draw = bel.create_entry_point(eg, "entry self.ReceiveDrawHUD", unreal.Vector2D(0, 0))
    n_fx = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Conv_IntToDouble")
    n_fy = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Conv_IntToDouble")
    ctx._bp_wire(bel.find_output_pin(n_draw, "SizeX"), bel.find_input_pin(n_fx, "InInt"), "LD.SX")
    ctx._bp_wire(bel.find_output_pin(n_draw, "SizeY"), bel.find_input_pin(n_fy, "InInt"), "LD.SY")
    fx, fy = bel.find_result_pin(n_fx), bel.find_result_pin(n_fy)

    draw_curtain(ctx, hed, bel, eg, gi_cls_path, bel.find_then_pin(n_draw), fx, fy)
    ctx._bp_assert_clean_compile(bp, "HUD_Loading")
    ctx.asset_save_loaded(bp, only_if_is_dirty=False)
    return bp


def curtain_vars():
    return [
        ("BgTex", "bg"),
        ("StaticTex", "static"),
        ("Stage1Tex", "stage1"),
        ("Stage2Tex", "stage2"),
        ("SegLitTex", "seg_lit"),
        ("SegLeadTex", "seg_lead"),
        ("DigitPctTex", "digit_pct"),
    ] + [(f"DigitTex_{d}", f"digit_{d}") for d in range(10)]


def draw_curtain(ctx, hed, bel, eg, gi_cls_path, exec_p, fx, fy):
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

    # Progress: GI.TransitionDisplayPct -> integer lit count (0..24) & rounded pct (0..100).
    # The Cast MUST sit on the exec chain so the compiler never prunes Target.
    n_ggi = hed.add_call_function_node("/Script/Engine.GameplayStatics.GetGameInstance")
    n_cast = bel.create_node_from_reference(eg, f"cast {gi_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(exec_p, bel.find_execute_pin(n_cast), "LD.CastGI")
    ctx._bp_wire(bel.find_result_pin(n_ggi), bel.find_input_pin(n_cast, "Object"), "LD.GIObj")
    as_gi = ctx._bp_cast_obj_pin(n_cast)
    n_pct = hed.add_get_member_variable_node("TransitionDisplayPct", gi_cls_path)
    ctx._bp_wire(as_gi, bel.find_self_pin(n_pct), "LD.PctSelf")
    pct_pin = bel.find_result_pin(n_pct)

    n_seg = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
    ctx._bp_wire(pct_pin, bel.find_input_pin(n_seg, "A"), "LD.SegA")
    ctx._bp_set_pin(n_seg, "B", f"{TOTAL_SEGMENTS / 100.0}")
    n_seg_cl = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.FClamp")
    ctx._bp_wire(bel.find_result_pin(n_seg), bel.find_input_pin(n_seg_cl, "Value"), "LD.SegClV")
    ctx._bp_set_pin(n_seg_cl, "Min", "0.0")
    ctx._bp_set_pin(n_seg_cl, "Max", f"{TOTAL_SEGMENTS}.0")
    seg_val_p = bel.find_result_pin(n_seg_cl)

    # IMPORTANT: UE5 KismetMathLibrary rejects literal defaults on pin A of Greater/Less_DoubleDouble!
    # Always wire dynamic pin to A and set literal threshold on B -> 0 compiler warnings & smooth fill!
    # Also highlight the active leading segment with T_Loading_SegLead glow vs T_Loading_SegLit!
    n_seg_int = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Round")
    ctx._bp_wire(seg_val_p, bel.find_input_pin(n_seg_int, "A"), "LD.SegFl")
    seg_cnt_p = bel.find_result_pin(n_seg_int)
    n_lead_idx = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_IntInt")
    ctx._bp_wire(seg_cnt_p, bel.find_input_pin(n_lead_idx, "A"), "LD.LeadA")
    ctx._bp_set_pin(n_lead_idx, "B", "1")
    lead_idx_p = bel.find_result_pin(n_lead_idx)

    # Honest stage banner above left end of bar: Stage 1 (preparing) vs Stage 2 (loading level & shaders).
    n_stg = hed.add_get_member_variable_node("TransitionStage", gi_cls_path)
    ctx._bp_wire(as_gi, bel.find_self_pin(n_stg), "LD.StgSelf")
    n_is_stg2 = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_IntInt")
    ctx._bp_wire(bel.find_result_pin(n_stg), bel.find_input_pin(n_is_stg2, "A"), "LD.Stg2A")
    ctx._bp_set_pin(n_is_stg2, "B", "1")
    n_b_stg = hed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_cast), bel.find_execute_pin(n_b_stg), "LD.BrStg")
    ctx._bp_wire(bel.find_result_pin(n_is_stg2), bel.find_condition_pin(n_b_stg), "LD.BrStgC")
    stg_nx = STAGE_LABEL_X / REF_W
    stg_ny = STAGE_LABEL_Y / REF_H
    stg_nw = STAGE_LABEL_W / REF_W
    stg_nh = STAGE_LABEL_H / REF_H
    p_stg2 = BGF._hud_draw_tex_norm(
        hed, bel, bel.find_then_pin(n_b_stg), "Stage2Tex", fx, fy,
        stg_nx, stg_ny, stg_nw, stg_nh, "(R=1.0,G=1.0,B=1.0,A=0.98)", "LD.Stage2", ctx,
    )
    p_stg1 = BGF._hud_draw_tex_norm(
        hed, bel, bel.find_else_pin(n_b_stg), "Stage1Tex", fx, fy,
        stg_nx, stg_ny, stg_nw, stg_nh, "(R=1.0,G=1.0,B=1.0,A=0.98)", "LD.Stage1", ctx,
    )

    # Subtle real-time phosphor pulse on the leading segment (wall-clock GetRealTimeSeconds
    # stays animated even while patrol_arrival sets GlobalTimeDilation=0.0001).
    n_rt = hed.add_call_function_node("/Script/Engine.GameplayStatics.GetRealTimeSeconds")
    n_rt_mul = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
    ctx._bp_wire(bel.find_result_pin(n_rt), bel.find_input_pin(n_rt_mul, "A"), "LD.PulseT")
    ctx._bp_set_pin(n_rt_mul, "B", "3.8")
    n_rt_sin = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(bel.find_result_pin(n_rt_mul), bel.find_input_pin(n_rt_sin, "A"), "LD.PulseSin")
    n_rt_amp = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
    ctx._bp_wire(bel.find_result_pin(n_rt_sin), bel.find_input_pin(n_rt_amp, "A"), "LD.PulseAmp")
    ctx._bp_set_pin(n_rt_amp, "B", "0.09")
    n_rt_a = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_DoubleDouble")
    ctx._bp_wire(bel.find_result_pin(n_rt_amp), bel.find_input_pin(n_rt_a, "A"), "LD.PulseAdd")
    ctx._bp_set_pin(n_rt_a, "B", "0.91")
    n_lead_col = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeColor")
    ctx._bp_set_pin(n_lead_col, "R", "1.0")
    ctx._bp_set_pin(n_lead_col, "G", "1.0")
    ctx._bp_set_pin(n_lead_col, "B", "1.0")
    ctx._bp_wire(bel.find_result_pin(n_rt_a), bel.find_input_pin(n_lead_col, "A"), "LD.PulseA")
    lead_col_p = bel.find_result_pin(n_lead_col)

    cur_execs = [p_stg2, p_stg1]
    for i in range(TOTAL_SEGMENTS):
        n_gt = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Greater_DoubleDouble")
        ctx._bp_wire(seg_val_p, bel.find_input_pin(n_gt, "A"), f"LD.Gt{i}A")
        ctx._bp_set_pin(n_gt, "B", f"{i}.0")
        n_b = hed.add_branch_node()
        ctx._bp_wire_all(cur_execs, bel.find_execute_pin(n_b), f"LD.Br{i}")
        ctx._bp_wire(bel.find_result_pin(n_gt), bel.find_condition_pin(n_b), f"LD.Br{i}C")

        # Distinguish leading segment (SegLeadTex) vs filled trailing segment (SegLitTex)
        n_eq_ld = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(lead_idx_p, bel.find_input_pin(n_eq_ld, "A"), f"LD.EqLd{i}A")
        ctx._bp_set_pin(n_eq_ld, "B", str(i))
        n_b_ld = hed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(n_b), bel.find_execute_pin(n_b_ld), f"LD.BrLd{i}")
        ctx._bp_wire(bel.find_result_pin(n_eq_ld), bel.find_condition_pin(n_b_ld), f"LD.BrLd{i}C")

        nx = (SEG_X0 + i * (SEG_W + BAR_GAP) - SEG_HALO) / REF_W
        ny = (BAR_Y0 + BAR_PAD - SEG_HALO) / REF_H
        nw = (SEG_W + SEG_HALO * 2.0) / REF_W
        nh = (BAR_H + SEG_HALO * 2.0) / REF_H
        n_dt_ld = hed.add_call_function_node("/Script/Engine.HUD.DrawTexture")
        ctx._bp_wire(bel.find_then_pin(n_b_ld), bel.find_execute_pin(n_dt_ld), f"LD.Lead{i}.Exec")
        ctx._bp_wire(bel.find_result_pin(hed.add_get_member_variable_node("SegLeadTex")), bel.find_input_pin(n_dt_ld, "Texture"), f"LD.Lead{i}.Tex")
        ctx._bp_wire(BGF._add_mul(hed, bel, fx, f"{nx:.4f}", f"LD.Lead{i}.X", ctx), bel.find_input_pin(n_dt_ld, "ScreenX"), f"LD.Lead{i}.SX")
        ctx._bp_wire(BGF._add_mul(hed, bel, fy, f"{ny:.4f}", f"LD.Lead{i}.Y", ctx), bel.find_input_pin(n_dt_ld, "ScreenY"), f"LD.Lead{i}.SY")
        ctx._bp_wire(BGF._add_mul(hed, bel, fx, f"{nw:.4f}", f"LD.Lead{i}.W", ctx), bel.find_input_pin(n_dt_ld, "ScreenW"), f"LD.Lead{i}.SW")
        ctx._bp_wire(BGF._add_mul(hed, bel, fy, f"{nh:.4f}", f"LD.Lead{i}.H", ctx), bel.find_input_pin(n_dt_ld, "ScreenH"), f"LD.Lead{i}.SH")
        ctx._bp_set_pin(n_dt_ld, "TextureU", "0.0")
        ctx._bp_set_pin(n_dt_ld, "TextureV", "0.0")
        ctx._bp_set_pin(n_dt_ld, "TextureUWidth", "1.0")
        ctx._bp_set_pin(n_dt_ld, "TextureVHeight", "1.0")
        ctx._bp_wire(lead_col_p, bel.find_input_pin(n_dt_ld, "TintColor"), f"LD.Lead{i}.Col")
        p_ld = bel.find_then_pin(n_dt_ld)
        p_lt = BGF._hud_draw_tex_norm(
            hed, bel, bel.find_else_pin(n_b_ld), "SegLitTex", fx, fy,
            nx, ny, nw, nh, "(R=1.0,G=1.0,B=1.0,A=0.96)", f"LD.Lit{i}", ctx,
        )
        cur_execs = [p_ld, p_lt, bel.find_else_pin(n_b)]

    # Literary serif percentage readout above right end of bar: [100 | tens | ones | %]
    n_rnd = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Round")
    ctx._bp_wire(pct_pin, bel.find_input_pin(n_rnd, "A"), "LD.PctRnd")
    n_pclp = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Clamp")
    ctx._bp_wire(bel.find_result_pin(n_rnd), bel.find_input_pin(n_pclp, "Value"), "LD.PClp")
    ctx._bp_set_pin(n_pclp, "Min", "0")
    ctx._bp_set_pin(n_pclp, "Max", "100")
    pct_i = bel.find_result_pin(n_pclp)

    # Always draw '%' at right anchor (x=942/1280, y=514/720, w=24/1280, h=34/720)
    digit_ny = (BAR_Y0 - 34.0) / REF_H
    digit_nw = 24.0 / REF_W
    digit_nh = 34.0 / REF_H
    n_pct_t = hed.add_call_function_node("/Script/Engine.HUD.DrawTexture")
    ctx._bp_wire_all(cur_execs, bel.find_execute_pin(n_pct_t), "LD.PctSym")
    ctx._bp_wire(bel.find_result_pin(hed.add_get_member_variable_node("DigitPctTex")), bel.find_input_pin(n_pct_t, "Texture"), "LD.PctSymT")
    ctx._bp_wire(BGF._add_mul(hed, bel, fx, f"{(BAR_W / 2 + REF_W / 2 - 22.0) / REF_W:.6f}", "LD.PctX", ctx), bel.find_input_pin(n_pct_t, "ScreenX"), "LD.PctSX")
    ctx._bp_wire(BGF._add_mul(hed, bel, fy, f"{digit_ny:.6f}", "LD.PctY", ctx), bel.find_input_pin(n_pct_t, "ScreenY"), "LD.PctSY")
    ctx._bp_wire(BGF._add_mul(hed, bel, fx, f"{digit_nw:.6f}", "LD.PctW", ctx), bel.find_input_pin(n_pct_t, "ScreenW"), "LD.PctSW")
    ctx._bp_wire(BGF._add_mul(hed, bel, fy, f"{digit_nh:.6f}", "LD.PctH", ctx), bel.find_input_pin(n_pct_t, "ScreenH"), "LD.PctSH")
    ctx._bp_set_pin(n_pct_t, "TextureU", "0.0")
    ctx._bp_set_pin(n_pct_t, "TextureV", "0.0")
    ctx._bp_set_pin(n_pct_t, "TextureUWidth", "1.0")
    ctx._bp_set_pin(n_pct_t, "TextureVHeight", "1.0")
    ctx._bp_set_pin(n_pct_t, "TintColor", "(R=1.0,G=1.0,B=1.0,A=0.96)")
    cur_execs = [bel.find_then_pin(n_pct_t)]

    # Ones digit: pct % 10
    n_ones = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Percent_IntInt")
    ctx._bp_wire(pct_i, bel.find_input_pin(n_ones, "A"), "LD.OnesA")
    ctx._bp_set_pin(n_ones, "B", "10")
    cur_execs = BGF._hud_draw_tag_by_int(
        hed, bel, cur_execs, bel.find_result_pin(n_ones),
        [(d, f"DigitTex_{d}") for d in range(10)],
        fx, fy, (BAR_W / 2 + REF_W / 2 - 40.0) / REF_W, digit_ny, digit_nw, digit_nh, "LD.Ones", ctx,
    )

    # Tens digit (drawn when pct >= 10): (pct / 10) % 10
    n_ge10 = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_IntInt")
    ctx._bp_wire(pct_i, bel.find_input_pin(n_ge10, "A"), "LD.Ge10A")
    ctx._bp_set_pin(n_ge10, "B", "10")
    n_b10 = hed.add_branch_node()
    ctx._bp_wire_all(cur_execs, bel.find_execute_pin(n_b10), "LD.Br10")
    ctx._bp_wire(bel.find_result_pin(n_ge10), bel.find_condition_pin(n_b10), "LD.Br10C")
    n_div10 = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Divide_IntInt")
    ctx._bp_wire(pct_i, bel.find_input_pin(n_div10, "A"), "LD.Div10A")
    ctx._bp_set_pin(n_div10, "B", "10")
    n_tens = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Percent_IntInt")
    ctx._bp_wire(bel.find_result_pin(n_div10), bel.find_input_pin(n_tens, "A"), "LD.TensA")
    ctx._bp_set_pin(n_tens, "B", "10")
    tens_outs = BGF._hud_draw_tag_by_int(
        hed, bel, [bel.find_then_pin(n_b10)], bel.find_result_pin(n_tens),
        [(d, f"DigitTex_{d}") for d in range(10)],
        fx, fy, (BAR_W / 2 + REF_W / 2 - 58.0) / REF_W, digit_ny, digit_nw, digit_nh, "LD.Tens", ctx,
    )
    cur_execs = tens_outs + [bel.find_else_pin(n_b10)]

    # Hundreds digit ('1' when pct >= 100)
    n_ge100 = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_IntInt")
    ctx._bp_wire(pct_i, bel.find_input_pin(n_ge100, "A"), "LD.Ge100A")
    ctx._bp_set_pin(n_ge100, "B", "100")
    n_b100 = hed.add_branch_node()
    ctx._bp_wire_all(cur_execs, bel.find_execute_pin(n_b100), "LD.Br100")
    ctx._bp_wire(bel.find_result_pin(n_ge100), bel.find_condition_pin(n_b100), "LD.Br100C")
    BGF._hud_draw_tex_norm(
        hed, bel, bel.find_then_pin(n_b100), "DigitTex_1", fx, fy,
        (BAR_W / 2 + REF_W / 2 - 76.0) / REF_W, digit_ny, digit_nw, digit_nh,
        "(R=1.0,G=1.0,B=1.0,A=0.96)", "LD.Hund1", ctx,
    )

# ---------------------------------------------------------------------------
# 5. Controller (hides cursor & sets clean GameOnly input during curtain)
# ---------------------------------------------------------------------------
def build_loading_controller(ctx: Any) -> Optional[Any]:
    bp = BTD._new_bp(ctx, "PC_Loading", unreal.PlayerController)
    if bp is None:
        return None
    bel = unreal.BlueprintEditorLibrary
    bge = unreal.BlueprintGraphEditor
    eg = bel.find_event_graph(bp)
    ed = bge.get_graph_editor(eg)

    n_bp = bel.create_entry_point(eg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, 0))
    n_gpc = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerController")
    ctx._bp_set_pin(n_gpc, "PlayerIndex", "0")
    pc_p = bel.find_result_pin(n_gpc)
    n_sc = bel.create_node_from_reference(eg, "set PlayerController.bShowMouseCursor", unreal.Vector2D(0, 0))
    ctx._bp_wire(bel.find_then_pin(n_bp), bel.find_execute_pin(n_sc), "LDPC.SC")
    ctx._bp_wire(pc_p, bel.find_self_pin(n_sc), "LDPC.SCSelf")
    ctx._bp_set_pin(n_sc, "bShowMouseCursor", "false")
    n_im = ed.add_call_function_node("/Script/UMG.WidgetBlueprintLibrary.SetInputMode_GameOnly")
    ctx._bp_wire(bel.find_then_pin(n_sc), bel.find_execute_pin(n_im), "LDPC.IM")
    ctx._bp_wire(pc_p, bel.find_input_pin(n_im, "PlayerController"), "LDPC.PC")
    ctx._bp_set_pin(n_im, "bFlushInput", "false")

    ctx._bp_assert_clean_compile(bp, "PC_Loading")
    ctx.asset_save_loaded(bp, only_if_is_dirty=False)
    return bp


# ---------------------------------------------------------------------------
# 6. GameMode + level
# ---------------------------------------------------------------------------
def build_loading_level(ctx: Any, hud_bp: Any, actor_bp: Any, pc_bp: Any = None, imported: Optional[Dict[str, Any]] = None) -> None:
    gm_bp = BTD._new_bp(ctx, "GM_Loading", unreal.GameModeBase)
    if gm_bp is not None:
        bel = unreal.BlueprintEditorLibrary
        bel.compile_blueprint(gm_bp)
        cdo = unreal.get_default_object(gm_bp.generated_class())
        ctx.safe_set_prop(cdo, "default_pawn_class", None)
        if pc_bp is not None:
            ctx.safe_set_prop(cdo, "player_controller_class", pc_bp.generated_class())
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
    # Soft archival transition bed (zero jarring silence; frozen audio_mix_director hook #27)
    try:
        import audio_mix_director as _amd
        _amd.spawn_loading_ambient_audio(ctx, imported or {})
    except Exception as _ae:
        ctx.log_warn(f"Loading ambient audio skipped: {_ae}")
    u_sub = ctx.get_subsystem("UnrealEditorSubsystem")
    cur_w = u_sub.get_editor_world() if u_sub and hasattr(u_sub, "get_editor_world") else None
    if cur_w is not None and gm_bp is not None:
        ws = cur_w.get_world_settings()
        if ws is not None:
            ctx.safe_set_prop(ws, "default_game_mode", gm_bp.generated_class())
    level_sub.save_current_level()
    ctx.log_info("L_Loading built (GM_Loading + PC_Loading + HUD_Loading + BP_LoadingTransition).")


def build_transition(ctx: Any, imported: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    texs = ensure_loading_textures(ctx)
    out["textures"] = texs
    gi_cls_path = _gi_class_path(ctx)
    if not gi_cls_path:
        return out
    # Remove the previous generated loading graph before recreating it. Keep menu assets intact.
    for name in ("GM_Loading", "PC_Loading", "HUD_Loading", "BP_LoadingTransition"):
        path = f"{ctx.BP_DEST_DIR}/{name}"
        if ctx.asset_exists(path):
            ctx.asset_delete(path)
    actor_bp = build_transition_actor(ctx, gi_cls_path)
    hud_bp = build_loading_hud(ctx, gi_cls_path, texs)
    pc_bp = build_loading_controller(ctx)
    build_loading_level(ctx, hud_bp, actor_bp, pc_bp=pc_bp, imported=imported)
    out["actor"] = actor_bp
    out["hud"] = hud_bp
    out["pc"] = pc_bp
    return out


if __name__ == "__main__":
    if unreal is not None:
        build_transition(BPD._fw_ctx())

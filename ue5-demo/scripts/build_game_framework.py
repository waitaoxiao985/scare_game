#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Xingfuli 404 (1999) - UE 5.9 Core Game Framework Module.

Builds and wires:
  1. Framework audio (ffmpeg transcode of src/assets/audio/title_bgm_404.mp3 -> /Game/Audio/SFX_Title_BGM_404)
  2. Crisp 1999 Chinese RGBA menu/pause/settings/archive HUD textures (/Game/Textures/HUD_Menu/)
  3. Cross-level SaveGame & GameInstance (/Game/Blueprints/SG_XingfuliSave, GI_XingfuliGameInstance)
  4. Main Menu Blueprints (PC_MainMenu, HUD_MainMenu, GM_MainMenu)
  5. In-Game Controller & Pause/Settings system (PC_PTGameController + HUD pause/settings drawing helper)
  6. Lightweight 3D rainy-night Main Menu level (/Game/Maps/L_MainMenu)
"""

from __future__ import annotations

import shutil
import subprocess
import transition_engine as transfer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

try:
    import unreal  # type: ignore
except ImportError:
    unreal = None  # type: ignore


MAIN_MENU_MAP_PATH = "/Game/Maps/L_MainMenu"
HUD_MENU_TEX_DEST_DIR = "/Game/Textures/HUD_Menu"

# Normalized viewport rects shared verbatim between HUD rendering and mouse hit-testing!


# Plus always-clickable bottom-right TAPE-00 card (Slot 0 = 6F 序章教学, hotkey [T])!
MENU_VISIBLE_SLOTS = (1, 2, 3, 4, 5)
MENU_BTN_X0 = 0.044
MENU_BTN_W = 0.236
MENU_BTN_Y0 = 0.480
MENU_BTN_STEP = 0.072
MENU_BTN_H = 0.056

# Always-accessible bottom-right torn-paper dark archival slip ("TAPE-00 · 6F 序章教学")
RETRAIN_CARD_X0 = 0.772
RETRAIN_CARD_Y0 = 0.808
RETRAIN_CARD_W = 0.198
RETRAIN_CARD_H = 0.146

# Invisible hit-zone over "[V] 重温开场" inside T_Menu_Footer (1152x76 drawn at x=0.036, y=0.920, w=0.450, h=0.0528)
CINEMA_CARD_X0 = 0.172
CINEMA_CARD_Y0 = 0.918
CINEMA_CARD_W = 0.095
CINEMA_CARD_H = 0.056

# Panels share the same optical size and grid.
from ui_layout import (
    ARCHIVE_ROW_Y, SET_HEIGHT_PX, SET_LEFT_X0, SET_MID_X, SET_PANEL_H, SET_PANEL_W,
    SET_PANEL_X0, SET_PANEL_Y0, SET_ROW_COUNT, SET_ROW_H, SET_ROW_STEP, SET_ROW_X0, SET_ROW_X1,
    SET_ROW_Y0, SET_SAVE_ROW_IDX, SET_VALUE_H, SET_VALUE_W, SET_VALUE_X,
)
SUB_PANEL_X0, SUB_PANEL_Y0 = SET_PANEL_X0, SET_PANEL_Y0
SUB_PANEL_W, SUB_PANEL_H = SET_PANEL_W, SET_PANEL_H

# Pause overlay, shared by 1F and 6F.
PAUSE_PANEL_X0 = 0.31
PAUSE_PANEL_Y0 = 0.16
PAUSE_PANEL_W = 0.38
PAUSE_PANEL_H = 0.68
PAUSE_BTN_X0 = 0.35
PAUSE_BTN_X1 = 0.65
PAUSE_BTN_Y0 = 0.315
PAUSE_BTN_STEP = 0.088
PAUSE_BTN_H = 0.070
PAUSE_SKIP_TUT_X0 = 0.31
PAUSE_SKIP_TUT_X1 = 0.69
PAUSE_SKIP_TUT_Y0 = 0.855
PAUSE_SKIP_TUT_H = 0.068


# ---------------------------------------------------------------------------
# Helpers for Blueprint Graph Construction (zero errors, zero warnings)
# ---------------------------------------------------------------------------
def _set_input_key_flags(node: Any, execute_when_paused: bool = False, consume_input: bool = True) -> None:
    if node is None:
        return
    try:
        node.set_editor_property("execute_when_paused", bool(execute_when_paused))
    except Exception:
        pass
    try:
        node.set_editor_property("consume_input", bool(consume_input))
    except Exception:
        pass


def _add_mul(ed: Any, bel: Any, a_pin: Any, b_lit_or_pin: Any, tag: str, ctx: Any) -> Any:
    n = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
    ctx._bp_wire(a_pin, bel.find_input_pin(n, "A"), f"{tag}.A")
    if isinstance(b_lit_or_pin, str):
        ctx._bp_set_pin(n, "B", b_lit_or_pin)
    else:
        ctx._bp_wire(b_lit_or_pin, bel.find_input_pin(n, "B"), f"{tag}.B")
    return bel.find_result_pin(n)


def _add_sub(ed: Any, bel: Any, a_pin: Any, b_lit_or_pin: Any, tag: str, ctx: Any) -> Any:
    n = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
    ctx._bp_wire(a_pin, bel.find_input_pin(n, "A"), f"{tag}.A")
    if isinstance(b_lit_or_pin, str):
        ctx._bp_set_pin(n, "B", b_lit_or_pin)
    else:
        ctx._bp_wire(b_lit_or_pin, bel.find_input_pin(n, "B"), f"{tag}.B")
    return bel.find_result_pin(n)


def _add_add(ed: Any, bel: Any, a_pin: Any, b_lit_or_pin: Any, tag: str, ctx: Any) -> Any:
    n = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_DoubleDouble")
    ctx._bp_wire(a_pin, bel.find_input_pin(n, "A"), f"{tag}.A")
    if isinstance(b_lit_or_pin, str):
        ctx._bp_set_pin(n, "B", b_lit_or_pin)
    else:
        ctx._bp_wire(b_lit_or_pin, bel.find_input_pin(n, "B"), f"{tag}.B")
    return bel.find_result_pin(n)


def _add_in_range(ed: Any, bel: Any, val_pin: Any, lo: float, hi: float, tag: str, ctx: Any) -> Any:
    n_ge = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_DoubleDouble")
    n_le = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.LessEqual_DoubleDouble")
    n_and = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
    ctx._bp_wire(val_pin, bel.find_input_pin(n_ge, "A"), f"{tag}.GE")
    ctx._bp_set_pin(n_ge, "B", f"{lo:.4f}")
    ctx._bp_wire(val_pin, bel.find_input_pin(n_le, "A"), f"{tag}.LE")
    ctx._bp_set_pin(n_le, "B", f"{hi:.4f}")
    ctx._bp_wire(bel.find_result_pin(n_ge), bel.find_input_pin(n_and, "A"), f"{tag}.AndA")
    ctx._bp_wire(bel.find_result_pin(n_le), bel.find_input_pin(n_and, "B"), f"{tag}.AndB")
    return bel.find_result_pin(n_and)


def _add_in_rect(
    ed: Any, bel: Any, nx_pin: Any, ny_pin: Any, x0: float, x1: float, y0: float, y1: float, tag: str, ctx: Any
) -> Any:
    rx = _add_in_range(ed, bel, nx_pin, x0, x1, f"{tag}.X", ctx)
    ry = _add_in_range(ed, bel, ny_pin, y0, y1, f"{tag}.Y", ctx)
    n_and = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
    ctx._bp_wire(rx, bel.find_input_pin(n_and, "A"), f"{tag}.RX")
    ctx._bp_wire(ry, bel.find_input_pin(n_and, "B"), f"{tag}.RY")
    return bel.find_result_pin(n_and)


def _add_norm_mouse_nodes(ed: Any, bel: Any, tag: str, ctx: Any) -> Tuple[Any, Any, Any]:
    """Return (valid_bool_pin, nx_pin, ny_pin) computed from PlayerController GetMousePosition / GetViewportSize."""
    n_mp = ed.add_call_function_node("/Script/Engine.PlayerController.GetMousePosition")
    n_vs = ed.add_call_function_node("/Script/Engine.PlayerController.GetViewportSize")
    n_vx = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Conv_IntToDouble")
    n_vy = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Conv_IntToDouble")
    n_mx = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FMax")
    n_my = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FMax")
    n_dx = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Divide_DoubleDouble")
    n_dy = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Divide_DoubleDouble")

    ctx._bp_wire(bel.find_output_pin(n_vs, "SizeX"), bel.find_input_pin(n_vx, "InInt"), f"{tag}.VX")
    ctx._bp_wire(bel.find_output_pin(n_vs, "SizeY"), bel.find_input_pin(n_vy, "InInt"), f"{tag}.VY")
    ctx._bp_wire(bel.find_result_pin(n_vx), bel.find_input_pin(n_mx, "A"), f"{tag}.MX")
    ctx._bp_set_pin(n_mx, "B", "1.0")
    ctx._bp_wire(bel.find_result_pin(n_vy), bel.find_input_pin(n_my, "A"), f"{tag}.MY")
    ctx._bp_set_pin(n_my, "B", "1.0")
    ctx._bp_wire(bel.find_output_pin(n_mp, "LocationX"), bel.find_input_pin(n_dx, "A"), f"{tag}.DXA")
    ctx._bp_wire(bel.find_result_pin(n_mx), bel.find_input_pin(n_dx, "B"), f"{tag}.DXB")
    ctx._bp_wire(bel.find_output_pin(n_mp, "LocationY"), bel.find_input_pin(n_dy, "A"), f"{tag}.DYA")
    ctx._bp_wire(bel.find_result_pin(n_my), bel.find_input_pin(n_dy, "B"), f"{tag}.DYB")

    return (
        bel.find_output_pin(n_mp, "ReturnValue"),
        bel.find_result_pin(n_dx),
        bel.find_result_pin(n_dy),
    )


def _wire_cast_gi(eg: Any, ed: Any, bel: Any, gi_cls_path: str, in_exec: Any, tag: str, ctx: Any) -> Tuple[Any, Any, Any]:
    """GetGameInstance -> Cast to GI_XingfuliGameInstance. Returns (then_pin, cast_failed_pin, as_gi_pin)."""
    n_ggi = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetGameInstance")
    n_cast = bel.create_node_from_reference(eg, f"cast {gi_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(in_exec, bel.find_execute_pin(n_cast), f"{tag}.CastGI")
    ctx._bp_wire(bel.find_result_pin(n_ggi), bel.find_input_pin(n_cast, "Object"), f"{tag}.GIObj")
    return (
        bel.find_then_pin(n_cast),
        bel.find_output_pin(n_cast, "CastFailed"),
        ctx._bp_cast_obj_pin(n_cast),
    )


def wire_goto_loading(
    ed: Any,
    bel: Any,
    in_exec: Any,
    level_name: str,
    tag: str,
    ctx: Any,
    gi_cls_path: Optional[str] = None,
    as_gi_pin: Any = None,
) -> Any:
    """Queue the requested destination on the game instance, then enter the load screen."""
    if gi_cls_path is None:
        n_set = ed.add_set_member_variable_node("PendingTargetLevel")
    else:
        n_set = ed.add_set_member_variable_node("PendingTargetLevel", gi_cls_path)
        ctx._bp_wire(as_gi_pin, bel.find_self_pin(n_set), f"{tag}.Self")
    ctx._bp_wire(in_exec, bel.find_execute_pin(n_set), f"{tag}.SetTgt")
    ctx._bp_set_pin(n_set, "PendingTargetLevel", level_name)
    p = bel.find_then_pin(n_set)
    fn_path = "GotoLoading" if gi_cls_path is None else f"{gi_cls_path}.GotoLoading"
    n_go = ed.add_call_function_node(fn_path)
    ctx._bp_wire(p, bel.find_execute_pin(n_go), f"{tag}.Goto")
    if gi_cls_path is not None:
        # Cross-Blueprint call: the event lives on the GI, so Target must be the cast GI.
        ctx._bp_wire(as_gi_pin, bel.find_self_pin(n_go), f"{tag}.GotoSelf")
    return bel.find_then_pin(n_go)


def _wire_play_2d_member(ed: Any, bel: Any, in_exec: Any, snd_var: str, vol: str, pitch: str, tag: str, ctx: Any) -> Any:
    n_gs = ed.add_get_member_variable_node(snd_var)
    n_pl = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
    ctx._bp_wire(in_exec, bel.find_execute_pin(n_pl), f"{tag}.Play")
    ctx._bp_wire(bel.find_result_pin(n_gs), bel.find_input_pin(n_pl, "Sound"), f"{tag}.Snd")
    ctx._bp_set_pin(n_pl, "VolumeMultiplier", vol)
    ctx._bp_set_pin(n_pl, "PitchMultiplier", pitch)
    return bel.find_then_pin(n_pl)


def _hud_draw_rect_norm(
    hed: Any,
    bel: Any,
    in_exec: Any,
    fx_pin: Any,
    fy_pin: Any,
    nx: float,
    ny: float,
    nw: float,
    nh: float,
    color: str,
    tag: str,
    ctx: Any,
) -> Any:
    n_dr = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
    ctx._bp_wire(in_exec, bel.find_execute_pin(n_dr), f"{tag}.Exec")
    ctx._bp_wire(_add_mul(hed, bel, fx_pin, f"{nx:.4f}", f"{tag}.X", ctx), bel.find_input_pin(n_dr, "ScreenX"), f"{tag}.SX")
    ctx._bp_wire(_add_mul(hed, bel, fy_pin, f"{ny:.4f}", f"{tag}.Y", ctx), bel.find_input_pin(n_dr, "ScreenY"), f"{tag}.SY")
    ctx._bp_wire(_add_mul(hed, bel, fx_pin, f"{nw:.4f}", f"{tag}.W", ctx), bel.find_input_pin(n_dr, "ScreenW"), f"{tag}.SW")
    ctx._bp_wire(_add_mul(hed, bel, fy_pin, f"{nh:.4f}", f"{tag}.H", ctx), bel.find_input_pin(n_dr, "ScreenH"), f"{tag}.SH")
    ctx._bp_set_pin(n_dr, "RectColor", color)
    return bel.find_then_pin(n_dr)


def _hud_draw_tex_norm(
    hed: Any,
    bel: Any,
    in_exec: Any,
    tex_var: str,
    fx_pin: Any,
    fy_pin: Any,
    nx: float,
    ny: float,
    nw: float,
    nh: float,
    tint: str,
    tag: str,
    ctx: Any,
) -> Any:
    n_gt = hed.add_get_member_variable_node(tex_var)
    n_dt = hed.add_call_function_node("/Script/Engine.HUD.DrawTexture")
    ctx._bp_wire_all(in_exec if isinstance(in_exec, list) else [in_exec], bel.find_execute_pin(n_dt), f"{tag}.Exec")
    ctx._bp_wire(bel.find_result_pin(n_gt), bel.find_input_pin(n_dt, "Texture"), f"{tag}.Tex")
    ctx._bp_wire(_add_mul(hed, bel, fx_pin, f"{nx:.4f}", f"{tag}.X", ctx), bel.find_input_pin(n_dt, "ScreenX"), f"{tag}.SX")
    ctx._bp_wire(_add_mul(hed, bel, fy_pin, f"{ny:.4f}", f"{tag}.Y", ctx), bel.find_input_pin(n_dt, "ScreenY"), f"{tag}.SY")
    ctx._bp_wire(_add_mul(hed, bel, fx_pin, f"{nw:.4f}", f"{tag}.W", ctx), bel.find_input_pin(n_dt, "ScreenW"), f"{tag}.SW")
    ctx._bp_wire(_add_mul(hed, bel, fy_pin, f"{nh:.4f}", f"{tag}.H", ctx), bel.find_input_pin(n_dt, "ScreenH"), f"{tag}.SH")
    ctx._bp_set_pin(n_dt, "TextureU", "0.0")
    ctx._bp_set_pin(n_dt, "TextureV", "0.0")
    ctx._bp_set_pin(n_dt, "TextureUWidth", "1.0")
    ctx._bp_set_pin(n_dt, "TextureVHeight", "1.0")
    ctx._bp_set_pin(n_dt, "TintColor", tint)
    return bel.find_then_pin(n_dt)


def _hud_draw_tag_by_int(
    hed: Any,
    bel: Any,
    in_execs: List[Any],
    int_pin: Any,
    id_var_pairs: List[Tuple[int, str]],
    fx_pin: Any,
    fy_pin: Any,
    nx: float,
    ny: float,
    nw: float,
    nh: float,
    tag: str,
    ctx: Any,
) -> List[Any]:
    cur = list(in_execs)
    outs: List[Any] = []
    for tid, tvar in id_var_pairs:
        n_eq = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(int_pin, bel.find_input_pin(n_eq, "A"), f"{tag}.{tid}.A")
        ctx._bp_set_pin(n_eq, "B", str(tid))
        n_br = hed.add_branch_node()
        ctx._bp_wire_all(cur, bel.find_execute_pin(n_br), f"{tag}.{tid}.Br")
        ctx._bp_wire(bel.find_result_pin(n_eq), bel.find_condition_pin(n_br), f"{tag}.{tid}.Cond")
        done = _hud_draw_tex_norm(
            hed, bel, bel.find_then_pin(n_br), tvar, fx_pin, fy_pin, nx, ny, nw, nh,
            "(R=1.0,G=1.0,B=1.0,A=0.98)", f"{tag}.{tid}", ctx,
        )
        outs.append(done)
        cur = [bel.find_else_pin(n_br)]
    outs.extend(cur)
    return outs


def _hud_draw_tag_by_bool(
    hed: Any,
    bel: Any,
    in_execs: List[Any],
    bool_pin: Any,
    true_var: str,
    false_var: str,
    fx_pin: Any,
    fy_pin: Any,
    nx: float,
    ny: float,
    nw: float,
    nh: float,
    tag: str,
    ctx: Any,
) -> List[Any]:
    n_br = hed.add_branch_node()
    ctx._bp_wire_all(in_execs, bel.find_execute_pin(n_br), f"{tag}.Br")
    ctx._bp_wire(bool_pin, bel.find_condition_pin(n_br), f"{tag}.Cond")
    t_done = _hud_draw_tex_norm(
        hed, bel, bel.find_then_pin(n_br), true_var, fx_pin, fy_pin, nx, ny, nw, nh,
        "(R=1.0,G=1.0,B=1.0,A=0.98)", f"{tag}.T", ctx,
    )
    f_done = _hud_draw_tex_norm(
        hed, bel, bel.find_else_pin(n_br), false_var, fx_pin, fy_pin, nx, ny, nw, nh,
        "(R=1.0,G=1.0,B=1.0,A=0.98)", f"{tag}.F", ctx,
    )
    return [t_done, f_done]


# ---------------------------------------------------------------------------
# 1. Framework Audio: Transcode Existing title_bgm_404.mp3 (ZERO synthesis!)
# ---------------------------------------------------------------------------
def import_framework_audio(ctx: Any, imported: Dict[str, Any]) -> None:
    """Transcode src/assets/audio/title_bgm_404.mp3 via ffmpeg -> 48kHz PCM WAV and import cleanly."""
    audio_map = imported.setdefault("audio", {})
    src_mp3 = ctx.PROJECT_DIR / "SourceAudio" / "title_bgm_404.mp3"
    fw_cache_dir = ctx.PROJECT_DIR / "Saved" / "Audio_Framework"
    fw_cache_dir.mkdir(parents=True, exist_ok=True)
    ctx.ensure_dir(ctx.AUDIO_DEST_DIR)

    dst_wav = fw_cache_dir / "SFX_Title_BGM_404.wav"
    ffmpeg_exe = shutil.which("ffmpeg")
    if ffmpeg_exe and src_mp3.is_file():
        if not dst_wav.is_file() or dst_wav.stat().st_size < 4096:
            try:
                cmd = [
                    ffmpeg_exe,
                    "-y",
                    "-i",
                    str(src_mp3),
                    "-c:a",
                    "pcm_s16le",
                    "-ar",
                    "48000",
                    "-ac",
                    "2",
                    str(dst_wav),
                ]
                proc = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
                if proc.returncode != 0:
                    ctx.log_warn(f"ffmpeg title BGM transcode warning: {proc.stderr.strip()[:200]}")
            except Exception as exc:
                ctx.log_warn(f"ffmpeg title BGM transcode exception: {exc}")

    if dst_wav.is_file() and dst_wav.stat().st_size > 4096:
        snd = ctx.run_import_task(dst_wav, ctx.AUDIO_DEST_DIR, "SFX_Title_BGM_404")
        if snd is not None:
            if not (ctx._ACTIVE_BUILD_CACHE is not None and ctx._ACTIVE_BUILD_CACHE._last_was_hit):
                ctx.safe_set_prop(snd, "looping", True)
                try:
                    import audio_mix_director as _amd
                    _amd.apply_wave_streaming_policy(ctx, snd, "SFX_Title_BGM_404", is_loop=True)
                except Exception:
                    if hasattr(unreal, "SoundWaveLoadingBehavior"):
                        ctx.safe_set_prop(snd, "loading_behavior", unreal.SoundWaveLoadingBehavior.LOAD_ON_DEMAND)
                    if hasattr(unreal, "VirtualizationMode"):
                        ctx.safe_set_prop(snd, "virtualization_mode", unreal.VirtualizationMode.PLAY_WHEN_SILENT)
                ctx.asset_save_loaded(snd, only_if_is_dirty=False)
            audio_map["SFX_Title_BGM_404"] = snd
            ctx.log_info("Imported/cached /Game/Audio/SFX_Title_BGM_404 (48kHz stereo PCM WAV, LOAD_ON_DEMAND).")


# ---------------------------------------------------------------------------
# 2. Crisp 1999 Chinese RGBA Menu / Pause / Archive / Settings Textures
# ---------------------------------------------------------------------------
def generate_and_import_menu_hud_textures(ctx: Any) -> Dict[str, Any]:
    """Generate crisp zero-tofu 1999 Chinese UI PNGs via Pillow and import into /Game/Textures/HUD_Menu/."""
    menu_src_dir = ctx.PROJECT_DIR / "Saved" / "HUD_Menu_Src"
    menu_src_dir.mkdir(parents=True, exist_ok=True)

    gen_script = Path(__file__).resolve().parent / "menu_textures.py"
    try:
        proc = subprocess.run(
            ["python", str(gen_script), str(menu_src_dir)],
            capture_output=True,
            text=True,
            timeout=60,
        )
        if proc.returncode != 0 or "MENU_HUD_PNGS_OK" not in (proc.stdout or ""):
            ctx.log_warn(f"Menu HUD PNG generation issue: {(proc.stderr or proc.stdout or '').strip()[:240]}")
    except Exception as exc:
        ctx.log_warn(f"Menu HUD PNG subprocess failed: {exc}")

    ctx.ensure_dir(HUD_MENU_TEX_DEST_DIR)
    manifest: List[Tuple[str, str]] = [
        ("menu_header", "T_Menu_Header.png"),
        ("menu_footer", "T_Menu_Footer.png"),
        ("menu_topright", "T_Menu_TopRight.png"),
        ("menu_crtframe", "T_Menu_CrtFrame.png"),
        ("menu_select_glow", "T_Menu_SelectGlow.png"),
        ("btn_continue", "T_Menu_Btn_Continue.png"),
        ("btn_tutorial", "T_Menu_Btn_Tutorial.png"),
        ("retrain_card", "T_Menu_RetrainCard.png"),
        ("cinema_card", "T_Menu_Card_Cinema.png"),
        ("pause_skip_tut", "T_Pause_SkipTutBtn.png"),
        ("btn_new", "T_Menu_Btn_New.png"),
        ("btn_controls", "T_Menu_Btn_Controls.png"),
        ("btn_archive", "T_Menu_Btn_Archive.png"),
        ("btn_settings", "T_Menu_Btn_Settings.png"),
        ("btn_quit", "T_Menu_Btn_Quit.png"),
        ("panel_controls", "T_Menu_Panel_Controls.png"),
        ("panel_archive", "T_Menu_Panel_Archive.png"),
        ("panel_settings", "T_Menu_Panel_Settings.png"),
        ("pause_panel", "T_Pause_Panel.png"),
        ("tag_off", "T_Tag_Off.png"),
        ("tag_on", "T_Tag_On.png"),
        ("tag_qual_0", "T_Tag_Qual_0.png"),
        ("tag_qual_1", "T_Tag_Qual_1.png"),
        ("tag_qual_2", "T_Tag_Qual_2.png"),
        ("tag_qual_3", "T_Tag_Qual_3.png"),
        ("tag_locked", "T_Tag_Locked.png"),
        ("tag_unlocked", "T_Tag_Unlocked.png"),
        ("tag_sens_0", "T_Tag_Sens_0.png"),
        ("tag_sens_1", "T_Tag_Sens_1.png"),
        ("tag_sens_2", "T_Tag_Sens_2.png"),
        ("tag_sens_3", "T_Tag_Sens_3.png"),
        ("tag_sens_4", "T_Tag_Sens_4.png"),
        ("tag_fov_0", "T_Tag_Fov_0.png"),
        ("tag_fov_1", "T_Tag_Fov_1.png"),
        ("tag_fov_2", "T_Tag_Fov_2.png"),
        ("tag_fov_3", "T_Tag_Fov_3.png"),
        ("tag_fps_0", "T_Tag_Fps_0.png"),
        ("tag_fps_1", "T_Tag_Fps_1.png"),
        ("tag_fps_2", "T_Tag_Fps_2.png"),
        ("tag_fps_3", "T_Tag_Fps_3.png"),
        ("tag_win_0", "T_Tag_Win_0.png"),
        ("tag_win_1", "T_Tag_Win_1.png"),
        ("tag_win_2", "T_Tag_Win_2.png"),
        ("tag_vol_0", "T_Tag_Vol_0.png"),
        ("tag_vol_1", "T_Tag_Vol_1.png"),
        ("tag_vol_2", "T_Tag_Vol_2.png"),
        ("tag_vol_3", "T_Tag_Vol_3.png"),
        ("tag_vol_4", "T_Tag_Vol_4.png"),
    ] + [(f"tag_clear_{i}", f"T_Tag_Clear_{i}.png") for i in range(10)]
    menu_texs: Dict[str, Any] = {}
    for key, fname in manifest:
        png_path = menu_src_dir / fname
        if not png_path.is_file():
            ctx.log_warn(f"Missing menu HUD PNG: {png_path}")
            continue
        tex = ctx.run_import_task(png_path, HUD_MENU_TEX_DEST_DIR, png_path.stem)
        if tex is not None:
            if not (ctx._ACTIVE_BUILD_CACHE is not None and ctx._ACTIVE_BUILD_CACHE._last_was_hit):
                ctx.safe_set_prop(tex, "srgb", True)
                ctx.safe_set_prop(tex, "never_stream", True)
                if hasattr(unreal, "TextureMipGenSettings"):
                    ctx.safe_set_prop(tex, "mip_gen_settings", unreal.TextureMipGenSettings.TMGS_NO_MIPMAPS)
                if hasattr(unreal, "TextureCompressionSettings"):
                    ctx.safe_set_prop(tex, "compression_settings", getattr(unreal.TextureCompressionSettings, "TC_EDITOR_ICON", unreal.TextureCompressionSettings.TC_DEFAULT))
                if hasattr(unreal, "TextureGroup"):
                    ctx.safe_set_prop(tex, "lod_group", unreal.TextureGroup.TEXTUREGROUP_UI)
                if hasattr(tex, "post_edit_change"):
                    try:
                        tex.post_edit_change()
                    except Exception:
                        pass
                ctx.asset_save_loaded(tex, only_if_is_dirty=False)
            menu_texs[key] = tex
    ctx.log_info(f"Imported/cached {len(menu_texs)}/{len(manifest)} crisp 1999 Menu/Pause textures into {HUD_MENU_TEX_DEST_DIR}.")
    return menu_texs


# ---------------------------------------------------------------------------
# 3. Cross-Level SaveGame & GameInstance (SG_XingfuliSave, GI_XingfuliGameInstance)
# ---------------------------------------------------------------------------
def build_save_and_game_instance(ctx: Any) -> Dict[str, Any]:
    """Create & compile SG_XingfuliSave and GI_XingfuliGameInstance (0 errors, 0 warnings)."""
    asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
    bel = unreal.BlueprintEditorLibrary
    bge = unreal.BlueprintGraphEditor
    t_bool = bel.get_basic_type_by_name("bool")
    t_int = bel.get_basic_type_by_name("int")
    t_float = bel.get_basic_type_by_name("float")
    t_str = bel.get_basic_type_by_name("string")

    out: Dict[str, Any] = {}

    # --- SG_XingfuliSave (supports in-place rebuild when held by DefaultEngine.ini!) ---
    sg_path = f"{ctx.BP_DEST_DIR}/SG_XingfuliSave"
    if ctx.asset_exists(sg_path):
        sg_bp = ctx.asset_load(sg_path)
    else:
        sg_fac = unreal.BlueprintFactory()
        ctx.safe_set_prop(sg_fac, "parent_class", unreal.SaveGame)
        sg_bp = asset_tools.create_asset("SG_XingfuliSave", ctx.BP_DEST_DIR, unreal.Blueprint, sg_fac)
    if sg_bp is not None:
        sg_eg = bel.find_event_graph(sg_bp)
        sg_ed = bge.get_graph_editor(sg_eg)
        existing_sg_vars = {str(n) for n in (bel.list_member_variable_names(sg_bp) or [])}
        for vn, vt, vd in (
            ("MouseSensitivity", t_float, "1.0"),
            ("FieldOfView", t_float, "70.0"),
            ("InvertY", t_bool, "false"),
            ("MasterVolume", t_float, "1.0"),
            ("ShowFPS", t_bool, "false"),
            ("Retro540p", t_bool, "false"),
            ("CollectedNote1F", t_bool, "false"),
            ("QualityPreset", t_int, "1"),
            ("FpsCapIndex", t_int, "1"),
            ("WindowModeIndex", t_int, "1"),
            ("HasSaveProgress", t_bool, "false"),
            ("SavedMetersChecked", t_int, "0"),
            ("Cleared1FCount", t_int, "0"),
            ("UnlockedAnomaly102", t_bool, "false"),
            ("UnlockedAnomaly104", t_bool, "false"),
            ("UnlockedGhost1F", t_bool, "false"),
            ("TutorialCompleted", t_bool, "false"),
            ("OpeningCinemaSeen", t_bool, "false"),
        ):
            if vn not in existing_sg_vars:
                sg_ed.add_member_variable(vn, vt, vd)
        ctx._bp_assert_clean_compile(sg_bp, "SG_XingfuliSave")
        ctx.asset_save_loaded(sg_bp, only_if_is_dirty=False)
        out["save_game"] = sg_bp

    sg_cls = sg_bp.generated_class()
    sg_cls_path = sg_cls.get_path_name()

    # --- GI_XingfuliGameInstance (supports clean in-place rebuild when bound in DefaultEngine.ini!) ---
    gi_path = f"{ctx.BP_DEST_DIR}/GI_XingfuliGameInstance"
    if ctx.asset_exists(gi_path):
        gi_bp = ctx.asset_load(gi_path)
    else:
        gi_fac = unreal.BlueprintFactory()
        ctx.safe_set_prop(gi_fac, "parent_class", unreal.GameInstance)
        gi_bp = asset_tools.create_asset("GI_XingfuliGameInstance", ctx.BP_DEST_DIR, unreal.Blueprint, gi_fac)
    if gi_bp is not None:
        eg = bel.find_event_graph(gi_bp)
        ed = bge.get_graph_editor(eg)
        old_nodes = list(ed.list_all_nodes() or [])
        if old_nodes:
            ed.remove_nodes(old_nodes)
        t_sg_obj = bel.get_object_reference_type(sg_cls)
        t_sg_cls = bel.get_class_reference_type(unreal.SaveGame)
        t_mpc_obj = bel.get_object_reference_type(unreal.MaterialParameterCollection)
        t_mat_obj = bel.get_object_reference_type(unreal.MaterialInterface)
        t_actor_cls = bel.get_class_reference_type(unreal.Actor)
        t_smix_obj = bel.get_object_reference_type(unreal.SoundMix)
        t_scls_obj = bel.get_object_reference_type(unreal.SoundClass)

        existing_gi_vars = {str(n) for n in (bel.list_member_variable_names(gi_bp) or [])}
        for vn, vt, vd in (
            ("SaveData", t_sg_obj, ""),
            ("SaveSlotName", t_str, "Xingfuli404_Slot01"),
            ("SaveGameClassRef", t_sg_cls, ""),
            ("RetroMPC", t_mpc_obj, ""),
            ("RetroPostProcessMat", t_mat_obj, ""),
            ("PostProcessVolumeClassRef", t_actor_cls, ""),
            ("UserVolumeMix", t_smix_obj, ""),
            ("MasterSoundClass", t_scls_obj, ""),
            ("SensIndex", t_int, "2"),
            ("FovIndex", t_int, "1"),
            ("VolIndex", t_int, "4"),
            ("LastAppliedQualityPreset", t_int, "-1"),
            ("bStartInTutorialMode", t_bool, "false"),
            # Level-transition phosphor curtain (L_Loading); see build_transition.py.
            ("PendingTargetLevel", bel.get_basic_type_by_name("name"), "L_TapeDesk"),
            ("bPlayPrologueTape", t_bool, "false"),
            ("TransitionDisplayPct", t_float, "0.0"),
            ("TransitionStage", t_int, "0"),
            *((f"ArrivalRef{i}", bel.get_object_reference_type(unreal.Object), "") for i in range(len(transfer.PRELOAD))),
        ):
            if vn not in existing_gi_vars:
                ed.add_member_variable(vn, vt, vd)
        bel.compile_blueprint(gi_bp)

        gi_cdo = unreal.get_default_object(gi_bp.generated_class())
        ctx.safe_set_prop(gi_cdo, "SaveSlotName", "Xingfuli404_Slot01")
        ctx.safe_set_prop(gi_cdo, "SaveGameClassRef", sg_cls)
        ctx.safe_set_prop(gi_cdo, "LastAppliedQualityPreset", -1)
        ctx.safe_set_prop(gi_cdo, "TransitionStage", 0)
        retro_mpc_asset = ctx.asset_load(f"{ctx.MAT_MASTER_DIR}/MPC_Retro540p")
        if retro_mpc_asset is not None:
            ctx.safe_set_prop(gi_cdo, "RetroMPC", retro_mpc_asset)
        retro_mat_asset = ctx.asset_load(f"{ctx.MAT_MASTER_DIR}/M_PP_Retro540p")
        if retro_mat_asset is not None:
            ctx.safe_set_prop(gi_cdo, "RetroPostProcessMat", retro_mat_asset)
        ctx.safe_set_prop(gi_cdo, "PostProcessVolumeClassRef", unreal.PostProcessVolume)
        vol_mix_asset = ctx.asset_load("/Game/Audio/Mix/SM_UserVolume")
        if vol_mix_asset is not None:
            ctx.safe_set_prop(gi_cdo, "UserVolumeMix", vol_mix_asset)
        master_sc_asset = ctx.asset_load("/Game/Audio/Mix/SC_Master")
        if master_sc_asset is not None:
            ctx.safe_set_prop(gi_cdo, "MasterSoundClass", master_sc_asset)

        # Declare custom events first and compile once so internal self-calls resolve cleanly!
        ce_names = (
            "SyncIndicesFromSave",
            "PersistSave",
            "PlayPrologueTape",
            "PrepareTutorialTape",
            "CompleteTutorial",
            "ClearTutorialFlag",
            "PreparePatrolTape",
            "ContinuePatrol",
            "ReturnToMainMenu",
            "StartOpeningCinema",
            "ReturnToTapeDesk",
            "ApplyQualityAndAudio",
            "ApplyDisplaySettings",
            "ApplyRetro540p",
            "ToggleRetro540p",
            "CycleSensPrev",
            "CycleSensNext",
            "CycleFovPrev",
            "CycleFovNext",
            "ToggleInvertY",
            "CycleQualityPrev",
            "CycleQualityNext",
            "CycleFpsCapPrev",
            "CycleFpsCapNext",
            "CycleWindowModePrev",
            "CycleWindowModeNext",
            "CycleVolumePrev",
            "CycleVolumeNext",
            "ToggleShowFPS",
            "SaveProgress1",
            "SaveProgress3",
            "UnlockAnomaly102",
            "UnlockAnomaly104",
            "UnlockGhost1F",
            "RecordNote1F",
            "Record1FClear",
            "GotoLoading",
        )
        ce_nodes: Dict[str, Any] = {}
        for idx, cname in enumerate(ce_names):
            ce_nodes[cname] = ed.add_custom_event_node(cname)
        bel.compile_blueprint(gi_bp)
        gi_cls_path = gi_bp.generated_class().get_path_name()

        def _call_self(name: str, in_exec: Any, tag: str) -> Any:
            nc = ed.add_call_function_node(f"{gi_cls_path}.{name}")
            ctx._bp_wire(in_exec, bel.find_execute_pin(nc), f"{tag}->{name}")
            return bel.find_then_pin(nc)

        # No duration or elapsed-time inputs. Only completed work advances the curtain.
        n_gl_pct = ed.add_set_member_variable_node("TransitionDisplayPct")
        ctx._bp_wire(bel.find_then_pin(ce_nodes["GotoLoading"]), bel.find_execute_pin(n_gl_pct), "GotoLoading->SetPct")
        ctx._bp_set_pin(n_gl_pct, "TransitionDisplayPct", "0.0")
        n_gl_stg = ed.add_set_member_variable_node("TransitionStage")
        ctx._bp_wire(bel.find_then_pin(n_gl_pct), bel.find_execute_pin(n_gl_stg), "GotoLoading->SetStage")
        ctx._bp_set_pin(n_gl_stg, "TransitionStage", "0")
        n_gl_ol = ed.add_call_function_node("/Script/Engine.GameplayStatics.OpenLevel")
        ctx._bp_wire(bel.find_then_pin(n_gl_stg), bel.find_execute_pin(n_gl_ol), "GotoLoading->Open")
        ctx._bp_set_pin(n_gl_ol, "LevelName", "L_Loading")
        ctx._bp_set_pin(n_gl_ol, "bAbsolute", "true")

        def _guard_save(in_exec: Any, tag: str) -> Tuple[Any, Any, Any]:
            """Returns (valid_then_pin, invalid_else_pin, save_data_pin)."""
            n_g = ed.add_get_member_variable_node("SaveData")
            n_v = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
            n_b = ed.add_branch_node()
            ctx._bp_wire(in_exec, bel.find_execute_pin(n_b), f"{tag}.Br")
            ctx._bp_wire(bel.find_result_pin(n_g), bel.find_input_pin(n_v, "Object"), f"{tag}.Obj")
            ctx._bp_wire(bel.find_result_pin(n_v), bel.find_condition_pin(n_b), f"{tag}.Cond")
            return bel.find_then_pin(n_b), bel.find_else_pin(n_b), bel.find_result_pin(n_g)

        # 1) ReceiveInit: load slot or create new SaveGame, then SyncIndicesFromSave + ApplyQualityAndAudio
        n_init = bel.create_entry_point(eg, "entry self.ReceiveInit", unreal.Vector2D(0, 0))
        n_slot = ed.add_get_member_variable_node("SaveSlotName")
        n_ex = ed.add_call_function_node("/Script/Engine.GameplayStatics.DoesSaveGameExist")
        n_br_ex = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(n_init), bel.find_execute_pin(n_ex), "Init->Exists")
        ctx._bp_wire(bel.find_result_pin(n_slot), bel.find_input_pin(n_ex, "SlotName"), "Slot->Ex")
        ctx._bp_set_pin(n_ex, "UserIndex", "0")
        ctx._bp_wire(bel.find_then_pin(n_ex), bel.find_execute_pin(n_br_ex), "Ex->Br")
        ctx._bp_wire(bel.find_result_pin(n_ex), bel.find_condition_pin(n_br_ex), "Ex->Cond")

        # Exists -> Load -> Cast SG
        n_ld = ed.add_call_function_node("/Script/Engine.GameplayStatics.LoadGameFromSlot")
        n_cld = bel.create_node_from_reference(eg, f"cast {sg_cls_path}", unreal.Vector2D(400, 0))
        n_set_ld = ed.add_set_member_variable_node("SaveData")
        ctx._bp_wire(bel.find_then_pin(n_br_ex), bel.find_execute_pin(n_ld), "ExT->Load")
        ctx._bp_wire(bel.find_result_pin(n_slot), bel.find_input_pin(n_ld, "SlotName"), "Slot->Load")
        ctx._bp_set_pin(n_ld, "UserIndex", "0")
        ctx._bp_wire(bel.find_then_pin(n_ld), bel.find_execute_pin(n_cld), "Load->Cast")
        ctx._bp_wire(bel.find_result_pin(n_ld), bel.find_input_pin(n_cld, "Object"), "Load->Obj")
        ctx._bp_wire(bel.find_then_pin(n_cld), bel.find_execute_pin(n_set_ld), "Cast->SetSD")
        ctx._bp_wire(ctx._bp_cast_obj_pin(n_cld), bel.find_input_pin(n_set_ld, "SaveData"), "AsSG->SD")

        # Missing or CastFailed -> Create -> Cast -> SaveToSlot
        n_gcls = ed.add_get_member_variable_node("SaveGameClassRef")
        n_csg = ed.add_call_function_node("/Script/Engine.GameplayStatics.CreateSaveGameObject")
        n_ccr = bel.create_node_from_reference(eg, f"cast {sg_cls_path}", unreal.Vector2D(400, 220))
        n_set_cr = ed.add_set_member_variable_node("SaveData")
        n_sv0 = ed.add_call_function_node("/Script/Engine.GameplayStatics.SaveGameToSlot")
        ctx._bp_wire_all([bel.find_else_pin(n_br_ex), bel.find_output_pin(n_cld, "CastFailed")], bel.find_execute_pin(n_csg), "New->CSG")
        ctx._bp_wire(bel.find_result_pin(n_gcls), bel.find_input_pin(n_csg, "SaveGameClass"), "Cls->CSG")
        ctx._bp_wire(bel.find_then_pin(n_csg), bel.find_execute_pin(n_ccr), "CSG->Cast")
        ctx._bp_wire(bel.find_result_pin(n_csg), bel.find_input_pin(n_ccr, "Object"), "CSG->Obj")
        ctx._bp_wire(bel.find_then_pin(n_ccr), bel.find_execute_pin(n_set_cr), "Cast->SetSD2")
        ctx._bp_wire(ctx._bp_cast_obj_pin(n_ccr), bel.find_input_pin(n_set_cr, "SaveData"), "AsSG2->SD")
        ctx._bp_wire(bel.find_then_pin(n_set_cr), bel.find_execute_pin(n_sv0), "SetSD2->Save0")
        ctx._bp_wire(bel.find_output_pin(n_set_cr, "Output_Get"), bel.find_input_pin(n_sv0, "SaveGameObject"), "SD2->Save0")
        ctx._bp_wire(bel.find_result_pin(n_slot), bel.find_input_pin(n_sv0, "SlotName"), "Slot->Save0")
        ctx._bp_set_pin(n_sv0, "UserIndex", "0")

        # AfterLoad: SyncIndicesFromSave -> ApplyQualityAndAudio
        n_call_sync = ed.add_call_function_node(f"{gi_cls_path}.SyncIndicesFromSave")
        ctx._bp_wire_all([bel.find_then_pin(n_set_ld), bel.find_then_pin(n_sv0)], bel.find_execute_pin(n_call_sync), "AfterLoad->Sync")
        _call_self("ApplyQualityAndAudio", bel.find_then_pin(n_call_sync), "InitSync")

        # 2) SyncIndicesFromSave
        v_then, _v_else, sd_pin = _guard_save(bel.find_then_pin(ce_nodes["SyncIndicesFromSave"]), "Sync")
        n_gsens = ed.add_get_member_variable_node("MouseSensitivity", sg_cls_path)
        ctx._bp_wire(sd_pin, bel.find_self_pin(n_gsens), "Sync.SD->Sens")
        sens_pin = bel.find_result_pin(n_gsens)
        sens_cur = [v_then]
        sens_done: List[Any] = []
        for idx, thresh in ((0, "0.65"), (1, "0.90"), (2, "1.15"), (3, "1.45")):
            n_lt = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Less_DoubleDouble")
            ctx._bp_wire(sens_pin, bel.find_input_pin(n_lt, "A"), f"SyncS.{idx}")
            ctx._bp_set_pin(n_lt, "B", thresh)
            n_b = ed.add_branch_node()
            ctx._bp_wire_all(sens_cur, bel.find_execute_pin(n_b), f"SyncS.{idx}.Br")
            ctx._bp_wire(bel.find_result_pin(n_lt), bel.find_condition_pin(n_b), f"SyncS.{idx}.C")
            n_si = ed.add_set_member_variable_node("SensIndex")
            ctx._bp_wire(bel.find_then_pin(n_b), bel.find_execute_pin(n_si), f"SyncS.{idx}.Set")
            ctx._bp_set_pin(n_si, "SensIndex", str(idx))
            sens_done.append(bel.find_then_pin(n_si))
            sens_cur = [bel.find_else_pin(n_b)]
        n_si4 = ed.add_set_member_variable_node("SensIndex")
        ctx._bp_wire_all(sens_cur, bel.find_execute_pin(n_si4), "SyncS.4.Set")
        ctx._bp_set_pin(n_si4, "SensIndex", "4")
        sens_done.append(bel.find_then_pin(n_si4))

        n_gfov = ed.add_get_member_variable_node("FieldOfView", sg_cls_path)
        ctx._bp_wire(sd_pin, bel.find_self_pin(n_gfov), "Sync.SD->Fov")
        fov_pin = bel.find_result_pin(n_gfov)
        fov_cur = sens_done
        fov_done: List[Any] = []
        for idx, thresh in ((0, "67.5"), (1, "75.0"), (2, "85.0")):
            n_lt = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Less_DoubleDouble")
            ctx._bp_wire(fov_pin, bel.find_input_pin(n_lt, "A"), f"SyncF.{idx}")
            ctx._bp_set_pin(n_lt, "B", thresh)
            n_b = ed.add_branch_node()
            ctx._bp_wire_all(fov_cur, bel.find_execute_pin(n_b), f"SyncF.{idx}.Br")
            ctx._bp_wire(bel.find_result_pin(n_lt), bel.find_condition_pin(n_b), f"SyncF.{idx}.C")
            n_fi = ed.add_set_member_variable_node("FovIndex")
            ctx._bp_wire(bel.find_then_pin(n_b), bel.find_execute_pin(n_fi), f"SyncF.{idx}.Set")
            ctx._bp_set_pin(n_fi, "FovIndex", str(idx))
            fov_done.append(bel.find_then_pin(n_fi))
            fov_cur = [bel.find_else_pin(n_b)]
        n_fi3 = ed.add_set_member_variable_node("FovIndex")
        ctx._bp_wire_all(fov_cur, bel.find_execute_pin(n_fi3), "SyncF.3.Set")
        ctx._bp_set_pin(n_fi3, "FovIndex", "3")
        fov_done.append(bel.find_then_pin(n_fi3))

        # Sync VolIndex (0..4) from SaveData.MasterVolume (0.0 / 0.25 / 0.5 / 0.75 / 1.0)
        n_gvol = ed.add_get_member_variable_node("MasterVolume", sg_cls_path)
        ctx._bp_wire(sd_pin, bel.find_self_pin(n_gvol), "Sync.SD->Vol")
        vol_pin = bel.find_result_pin(n_gvol)
        vol_cur = fov_done
        for idx, thresh in ((0, "0.125"), (1, "0.375"), (2, "0.625"), (3, "0.875")):
            n_lt = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Less_DoubleDouble")
            ctx._bp_wire(vol_pin, bel.find_input_pin(n_lt, "A"), f"SyncV.{idx}")
            ctx._bp_set_pin(n_lt, "B", thresh)
            n_b = ed.add_branch_node()
            ctx._bp_wire_all(vol_cur, bel.find_execute_pin(n_b), f"SyncV.{idx}.Br")
            ctx._bp_wire(bel.find_result_pin(n_lt), bel.find_condition_pin(n_b), f"SyncV.{idx}.C")
            n_vi = ed.add_set_member_variable_node("VolIndex")
            ctx._bp_wire(bel.find_then_pin(n_b), bel.find_execute_pin(n_vi), f"SyncV.{idx}.Set")
            ctx._bp_set_pin(n_vi, "VolIndex", str(idx))
            vol_cur = [bel.find_else_pin(n_b)]
        n_vi4 = ed.add_set_member_variable_node("VolIndex")
        ctx._bp_wire_all(vol_cur, bel.find_execute_pin(n_vi4), "SyncV.4.Set")
        ctx._bp_set_pin(n_vi4, "VolIndex", "4")

        # 3) PersistSave
        vt, _ve, sd_p = _guard_save(bel.find_then_pin(ce_nodes["PersistSave"]), "Persist")
        n_sv = ed.add_call_function_node("/Script/Engine.GameplayStatics.SaveGameToSlot")
        ctx._bp_wire(vt, bel.find_execute_pin(n_sv), "Persist->Save")
        ctx._bp_wire(sd_p, bel.find_input_pin(n_sv, "SaveGameObject"), "SD->Persist")
        ctx._bp_wire(bel.find_result_pin(n_slot), bel.find_input_pin(n_sv, "SlotName"), "Slot->Persist")
        ctx._bp_set_pin(n_sv, "UserIndex", "0")

        # The 00 shortcut is an explicit tape choice and also goes through the machine.
        auto = ed.add_set_member_variable_node("bPlayPrologueTape")
        ctx._bp_wire(bel.find_then_pin(ce_nodes["PlayPrologueTape"]), bel.find_execute_pin(auto), "00.Auto")
        ctx._bp_set_pin(auto,"bPlayPrologueTape","true")
        desk = ed.add_call_function_node("/Script/Engine.GameplayStatics.OpenLevel")
        ctx._bp_wire(bel.find_then_pin(auto),bel.find_execute_pin(desk),"00.Desk")
        ctx._bp_set_pin(desk,"LevelName","L_TapeDesk")
        ctx._bp_set_pin(desk,"bAbsolute","true")

        # Tape actions only prepare the destination. The same desk viewport owns loading through travel.
        n_st_tm = ed.add_set_member_variable_node("bStartInTutorialMode")
        ctx._bp_wire(bel.find_then_pin(ce_nodes["PrepareTutorialTape"]), bel.find_execute_pin(n_st_tm), "StartTut->SetTM")
        ctx._bp_set_pin(n_st_tm, "bStartInTutorialMode", "true")
        prologue = ed.add_set_member_variable_node("PendingTargetLevel")
        ctx._bp_wire(bel.find_then_pin(n_st_tm), bel.find_execute_pin(prologue), "StartTut.Target")
        ctx._bp_set_pin(prologue, "PendingTargetLevel", "L_6F_Prologue")

        # 3c) CompleteTutorial: clears bStartInTutorialMode, marks SaveData.TutorialCompleted = true -> PersistSave!
        n_ct_tm = ed.add_set_member_variable_node("bStartInTutorialMode")
        ctx._bp_wire(bel.find_then_pin(ce_nodes["CompleteTutorial"]), bel.find_execute_pin(n_ct_tm), "CompTut->ClrTM")
        ctx._bp_set_pin(n_ct_tm, "bStartInTutorialMode", "false")
        vt_ct, _ve_ct, sd_ct = _guard_save(bel.find_then_pin(n_ct_tm), "CompTut")
        n_stc = ed.add_set_member_variable_node("TutorialCompleted", sg_cls_path)
        ctx._bp_wire(vt_ct, bel.find_execute_pin(n_stc), "CompTut->SetTC")
        ctx._bp_wire(sd_ct, bel.find_self_pin(n_stc), "CompTut->SD")
        ctx._bp_set_pin(n_stc, "TutorialCompleted", "true")
        _call_self("PersistSave", bel.find_then_pin(n_stc), "CompTutPersist")

        # 3d) ClearTutorialFlag: clears transient bStartInTutorialMode (e.g. player skipped tutorial)
        n_clr_tm = ed.add_set_member_variable_node("bStartInTutorialMode")
        ctx._bp_wire(bel.find_then_pin(ce_nodes["ClearTutorialFlag"]), bel.find_execute_pin(n_clr_tm), "ClrTut->SetF")
        ctx._bp_set_pin(n_clr_tm, "bStartInTutorialMode", "false")

        # 4) PreparePatrolTape (clears bStartInTutorialMode = false!)
        n_np_tm = ed.add_set_member_variable_node("bStartInTutorialMode")
        ctx._bp_wire(bel.find_then_pin(ce_nodes["PreparePatrolTape"]), bel.find_execute_pin(n_np_tm), "New->ClrTM")
        ctx._bp_set_pin(n_np_tm, "bStartInTutorialMode", "false")
        vt, ve, sd_p = _guard_save(bel.find_then_pin(n_np_tm), "StartNew")
        n_sh = ed.add_set_member_variable_node("HasSaveProgress", sg_cls_path)
        n_sm = ed.add_set_member_variable_node("SavedMetersChecked", sg_cls_path)
        ctx._bp_wire(vt, bel.find_execute_pin(n_sh), "New->HasSave")
        ctx._bp_wire(sd_p, bel.find_self_pin(n_sh), "SD->HasSave")
        ctx._bp_set_pin(n_sh, "HasSaveProgress", "true")
        ctx._bp_wire(bel.find_then_pin(n_sh), bel.find_execute_pin(n_sm), "HasSave->MC0")
        ctx._bp_wire(sd_p, bel.find_self_pin(n_sm), "SD->MC0")
        ctx._bp_set_pin(n_sm, "SavedMetersChecked", "0")
        after_p = _call_self("PersistSave", bel.find_then_pin(n_sm), "NewPersist")
        n_new_set = ed.add_set_member_variable_node("PendingTargetLevel")
        ctx._bp_wire_all([after_p, ve], bel.find_execute_pin(n_new_set), "New->SetTgt")
        ctx._bp_set_pin(n_new_set, "PendingTargetLevel", "L_1F_PTDemo")

        # 5) ContinuePatrol (clears bStartInTutorialMode = false!)
        n_cp_tm = ed.add_set_member_variable_node("bStartInTutorialMode")
        ctx._bp_wire(bel.find_then_pin(ce_nodes["ContinuePatrol"]), bel.find_execute_pin(n_cp_tm), "Cont->ClrTM")
        ctx._bp_set_pin(n_cp_tm, "bStartInTutorialMode", "false")
        wire_goto_loading(ed, bel, bel.find_then_pin(n_cp_tm), "L_1F_PTDemo", "Cont->", ctx)

        # 6) ReturnToMainMenu (clears bStartInTutorialMode = false!)
        n_rm_tm = ed.add_set_member_variable_node("bStartInTutorialMode")
        n_unp = ed.add_call_function_node("/Script/Engine.GameplayStatics.SetGamePaused")
        ctx._bp_wire(bel.find_then_pin(ce_nodes["ReturnToMainMenu"]), bel.find_execute_pin(n_rm_tm), "Ret->ClrTM")
        ctx._bp_set_pin(n_rm_tm, "bStartInTutorialMode", "false")
        ctx._bp_wire(bel.find_then_pin(n_rm_tm), bel.find_execute_pin(n_unp), "Ret->Unp")
        ctx._bp_set_pin(n_unp, "bPaused", "false")
        wire_goto_loading(ed, bel, bel.find_then_pin(n_unp), "L_MainMenu", "Ret->", ctx)

        # 6b) StartOpeningCinema: [V] / footer -> clear seen flag -> OpenLevel("L_OpeningCinema") DIRECTLY (no double loading curtain!)
        vt_oc, ve_oc, sd_oc = _guard_save(bel.find_then_pin(ce_nodes["StartOpeningCinema"]), "OCin")
        n_oc_seen = ed.add_set_member_variable_node("OpeningCinemaSeen", sg_cls_path)
        ctx._bp_wire(vt_oc, bel.find_execute_pin(n_oc_seen), "OCin->ClrSeen")
        ctx._bp_wire(sd_oc, bel.find_self_pin(n_oc_seen), "OCin.SeenSelf")
        ctx._bp_set_pin(n_oc_seen, "OpeningCinemaSeen", "false")
        n_oc_persist = _call_self("PersistSave", bel.find_then_pin(n_oc_seen), "OCin->Persist")
        n_oc_open = ed.add_call_function_node("/Script/Engine.GameplayStatics.OpenLevel")
        ctx._bp_wire_all([n_oc_persist, ve_oc], bel.find_execute_pin(n_oc_open), "OCin->OpenDirect")
        ctx._bp_set_pin(n_oc_open, "LevelName", "L_OpeningCinema")
        ctx._bp_set_pin(n_oc_open, "bAbsolute", "true")

        # 6c) ReturnToTapeDesk: 1F/6F death / clear / pause -> back to the darkroom Tape Desk!
        n_td_tm = ed.add_set_member_variable_node("bStartInTutorialMode")
        n_td_unp = ed.add_call_function_node("/Script/Engine.GameplayStatics.SetGamePaused")
        ctx._bp_wire(bel.find_then_pin(ce_nodes["ReturnToTapeDesk"]), bel.find_execute_pin(n_td_tm), "TD->ClrTM")
        ctx._bp_set_pin(n_td_tm, "bStartInTutorialMode", "false")
        ctx._bp_wire(bel.find_then_pin(n_td_tm), bel.find_execute_pin(n_td_unp), "TD->Unp")
        ctx._bp_set_pin(n_td_unp, "bPaused", "false")
        wire_goto_loading(ed, bel, bel.find_then_pin(n_td_unp), "L_TapeDesk", "TD->", ctx)

        # 7) ApplyQualityAndAudio: RTX 4060 Quality presets (with ScreenPercentage + AA + Shading) + FPS Cap + MasterVolume SoundMix + Retro540p
        vt, _ve, sd_p = _guard_save(bel.find_then_pin(ce_nodes["ApplyQualityAndAudio"]), "Qual")
        n_gq = ed.add_get_member_variable_node("QualityPreset", sg_cls_path)
        ctx._bp_wire(sd_p, bel.find_self_pin(n_gq), "SD->Qual")
        q_pin = bel.find_result_pin(n_gq)
        import runtime_quality

        def _commands(in_ex: Any, commands: Any, tag: str) -> Any:
            for index, command in enumerate(commands):
                nc = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.ExecuteConsoleCommand")
                ctx._bp_wire(in_ex, bel.find_execute_pin(nc), f"{tag}.{index}")
                ctx._bp_set_pin(nc, "Command", command)
                in_ex = bel.find_then_pin(nc)
            return in_ex

        # Skip redundant sg.*/r.* CVar application on map loads when QualityPreset is unchanged;
        # when applying, run sg.* + preset CVars FIRST and COMMON overrides AFTER so
        # SetByScalability never collides with prior SetByConsole overrides.
        n_glaq = ed.add_get_member_variable_node("LastAppliedQualityPreset")
        n_qsame = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(q_pin, bel.find_input_pin(n_qsame, "A"), "Qual.SameA")
        ctx._bp_wire(bel.find_result_pin(n_glaq), bel.find_input_pin(n_qsame, "B"), "Qual.SameB")
        n_bqsame = ed.add_branch_node()
        ctx._bp_wire(vt, bel.find_execute_pin(n_bqsame), "Qual.BrSame")
        ctx._bp_wire(bel.find_result_pin(n_qsame), bel.find_condition_pin(n_bqsame), "Qual.CSame")

        # Preserve save indices 0..2. Native Lumen is now explicitly opt-in.
        q_exec = bel.find_else_pin(n_bqsame)
        q_applied: List[Any] = []
        for level in (0, 1, 2):
            eq = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
            ctx._bp_wire(q_pin, bel.find_input_pin(eq, "A"), f"Qual=={level}")
            ctx._bp_set_pin(eq, "B", str(level))
            branch = ed.add_branch_node()
            ctx._bp_wire(q_exec, bel.find_execute_pin(branch), f"Qual.Br{level}")
            ctx._bp_wire(bel.find_result_pin(eq), bel.find_condition_pin(branch), f"Qual.C{level}")
            p_lvl = _commands(bel.find_then_pin(branch), runtime_quality.commands(level), f"Q{level}")
            q_applied.append(_commands(p_lvl, runtime_quality.COMMON, f"Q{level}Common"))
            q_exec = bel.find_else_pin(branch)
        p_lvl3 = _commands(q_exec, runtime_quality.commands(3), "Q3")
        q_applied.append(_commands(p_lvl3, runtime_quality.COMMON, "Q3Common"))

        n_set_laq = ed.add_set_member_variable_node("LastAppliedQualityPreset")
        ctx._bp_wire_all(q_applied, bel.find_execute_pin(n_set_laq), "Qual.SetLast")
        ctx._bp_wire(q_pin, bel.find_input_pin(n_set_laq, "LastAppliedQualityPreset"), "Qual.LastVal")
        q_out = [bel.find_then_pin(n_bqsame), bel.find_then_pin(n_set_laq)]

        # Apply FPS Cap (SaveData.FpsCapIndex: 0=30, 1=60, 2=90, 3=0 unlimited)
        n_gfcap = ed.add_get_member_variable_node("FpsCapIndex", sg_cls_path)
        ctx._bp_wire(sd_p, bel.find_self_pin(n_gfcap), "SD->FpsCap")
        fc_pin = bel.find_result_pin(n_gfcap)
        fc_cur = q_out
        fc_outs: List[Any] = []
        for fi, cmd_val in ((0, "30"), (1, "60"), (2, "90")):
            n_feq = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
            ctx._bp_wire(fc_pin, bel.find_input_pin(n_feq, "A"), f"FC.{fi}")
            ctx._bp_set_pin(n_feq, "B", str(fi))
            n_fb = ed.add_branch_node()
            ctx._bp_wire_all(fc_cur, bel.find_execute_pin(n_fb), f"FC.Br{fi}")
            ctx._bp_wire(bel.find_result_pin(n_feq), bel.find_condition_pin(n_fb), f"FC.C{fi}")
            nc_f = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.ExecuteConsoleCommand")
            ctx._bp_wire(bel.find_then_pin(n_fb), bel.find_execute_pin(nc_f), f"FC.Set{fi}")
            ctx._bp_set_pin(nc_f, "Command", f"t.MaxFPS {cmd_val}")
            fc_outs.append(bel.find_then_pin(nc_f))
            fc_cur = [bel.find_else_pin(n_fb)]
        nc_fu = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.ExecuteConsoleCommand")
        ctx._bp_wire_all(fc_cur, bel.find_execute_pin(nc_fu), "FC.Set3")
        ctx._bp_set_pin(nc_fu, "Command", "t.MaxFPS 0")
        fc_outs.append(bel.find_then_pin(nc_fu))

        # Apply MasterVolume via SM_UserVolume + SC_Master (frozen audio_mix_director hook #27)
        n_gvmix = ed.add_get_member_variable_node("UserVolumeMix")
        n_gmsc = ed.add_get_member_variable_node("MasterSoundClass")
        n_v_vm = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        n_v_sc = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        n_v_and = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
        ctx._bp_wire(bel.find_result_pin(n_gvmix), bel.find_input_pin(n_v_vm, "Object"), "Vol.VM")
        ctx._bp_wire(bel.find_result_pin(n_gmsc), bel.find_input_pin(n_v_sc, "Object"), "Vol.SC")
        ctx._bp_wire(bel.find_result_pin(n_v_vm), bel.find_input_pin(n_v_and, "A"), "Vol.AndA")
        ctx._bp_wire(bel.find_result_pin(n_v_sc), bel.find_input_pin(n_v_and, "B"), "Vol.AndB")
        n_bvol = ed.add_branch_node()
        ctx._bp_wire_all(fc_outs, bel.find_execute_pin(n_bvol), "Vol.Br")
        ctx._bp_wire(bel.find_result_pin(n_v_and), bel.find_condition_pin(n_bvol), "Vol.C")
        n_gmvol = ed.add_get_member_variable_node("MasterVolume", sg_cls_path)
        ctx._bp_wire(sd_p, bel.find_self_pin(n_gmvol), "Vol.GetF")
        n_smco = ed.add_call_function_node("/Script/Engine.GameplayStatics.SetSoundMixClassOverride")
        ctx._bp_wire(bel.find_then_pin(n_bvol), bel.find_execute_pin(n_smco), "Vol.Override")
        ctx._bp_wire(bel.find_result_pin(n_gvmix), bel.find_input_pin(n_smco, "InSoundMixModifier"), "Vol.Mix")
        ctx._bp_wire(bel.find_result_pin(n_gmsc), bel.find_input_pin(n_smco, "InSoundClass"), "Vol.Cls")
        ctx._bp_wire(bel.find_result_pin(n_gmvol), bel.find_input_pin(n_smco, "Volume"), "Vol.Val")
        ctx._bp_set_pin(n_smco, "Pitch", "1.0")
        ctx._bp_set_pin(n_smco, "FadeInTime", "0.12")
        ctx._bp_set_pin(n_smco, "bApplyToChildren", "true")
        n_pshm = ed.add_call_function_node("/Script/Engine.GameplayStatics.PushSoundMixModifier")
        ctx._bp_wire(bel.find_then_pin(n_smco), bel.find_execute_pin(n_pshm), "Vol.Push")
        ctx._bp_wire(bel.find_result_pin(n_gvmix), bel.find_input_pin(n_pshm, "InSoundMixModifier"), "Vol.PushMix")

        n_call_ar = ed.add_call_function_node(f"{gi_cls_path}.ApplyRetro540p")
        ctx._bp_wire_all([bel.find_then_pin(n_pshm), bel.find_else_pin(n_bvol)], bel.find_execute_pin(n_call_ar), "Qual->ApplyRetro")

        # 7a-bis) ApplyDisplaySettings: WindowModeIndex 0=Windowed, 1=WindowedFullscreen, 2=Fullscreen via UGameUserSettings
        vt_d, _ve_d, sd_d = _guard_save(bel.find_then_pin(ce_nodes["ApplyDisplaySettings"]), "Disp")
        n_gwm = ed.add_get_member_variable_node("WindowModeIndex", sg_cls_path)
        ctx._bp_wire(sd_d, bel.find_self_pin(n_gwm), "Disp.GetWM")
        wm_pin = bel.find_result_pin(n_gwm)
        n_gus = ed.add_call_function_node("/Script/Engine.GameUserSettings.GetGameUserSettings")
        ctx._bp_wire(vt_d, bel.find_execute_pin(n_gus), "Disp.GetGUS")
        gus_p = bel.find_output_pin(n_gus, "ReturnValue") or bel.find_result_pin(n_gus)

        def _wire_wm_apply(in_ex: Any, mode_lit: str, tag: str) -> Any:
            n_swm = ed.add_call_function_node("/Script/Engine.GameUserSettings.SetFullscreenMode")
            ctx._bp_wire(in_ex, bel.find_execute_pin(n_swm), f"{tag}.Set")
            ctx._bp_wire(gus_p, bel.find_input_pin(n_swm, "self") or bel.find_self_pin(n_swm), f"{tag}.Self")
            ctx._bp_set_pin(n_swm, "InFullscreenMode", mode_lit)
            # A desktop-sized window would hide the title bar and make the
            # toggle look ineffective. Restore the desktop size on the way back.
            size = ed.add_call_function_node("/Script/Engine.GameUserSettings.SetScreenResolution")
            ctx._bp_wire(gus_p, bel.find_self_pin(size), f"{tag}.SizeSelf")
            ctx._bp_wire(bel.find_then_pin(n_swm), bel.find_execute_pin(size), f"{tag}.SetSize")
            if mode_lit == "Windowed":
                ctx._bp_set_pin(size, "Resolution", "(X=1280,Y=720)")
            else:
                desktop = ed.add_call_function_node("/Script/Engine.GameUserSettings.GetDesktopResolution")
                ctx._bp_wire(gus_p, bel.find_self_pin(desktop), f"{tag}.DeskSelf")
                ctx._bp_wire(bel.find_result_pin(desktop), bel.find_input_pin(size, "Resolution"), f"{tag}.Desktop")
            n_app = ed.add_call_function_node("/Script/Engine.GameUserSettings.ApplySettings")
            ctx._bp_wire(bel.find_then_pin(size), bel.find_execute_pin(n_app), f"{tag}.Apply")
            ctx._bp_wire(gus_p, bel.find_input_pin(n_app, "self") or bel.find_self_pin(n_app), f"{tag}.AppSelf")
            ctx._bp_set_pin(n_app, "bCheckForCommandLineOverrides", "false")
            return bel.find_then_pin(n_app)

        n_wm0 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(wm_pin, bel.find_input_pin(n_wm0, "A"), "Disp.Eq0")
        ctx._bp_set_pin(n_wm0, "B", "0")
        n_bw0 = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(n_gus), bel.find_execute_pin(n_bw0), "Disp.Br0")
        ctx._bp_wire(bel.find_result_pin(n_wm0), bel.find_condition_pin(n_bw0), "Disp.C0")
        _wire_wm_apply(bel.find_then_pin(n_bw0), "Windowed", "Disp.W")

        n_wm1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(wm_pin, bel.find_input_pin(n_wm1, "A"), "Disp.Eq1")
        ctx._bp_set_pin(n_wm1, "B", "1")
        n_bw1 = ed.add_branch_node()
        ctx._bp_wire(bel.find_else_pin(n_bw0), bel.find_execute_pin(n_bw1), "Disp.Br1")
        ctx._bp_wire(bel.find_result_pin(n_wm1), bel.find_condition_pin(n_bw1), "Disp.C1")
        _wire_wm_apply(bel.find_then_pin(n_bw1), "WindowedFullscreen", "Disp.WF")
        _wire_wm_apply(bel.find_else_pin(n_bw1), "Fullscreen", "Disp.FS")

        # 7b) ApplyRetro540p:
        #   1) Drive MPC_Retro540p.RetroEnabled = 1.0 (ON) or 0.0 (OFF)
        #   2) Update the active PostProcessVolume's M_PP_Retro540p blend weight to 1.0 or 0.0 via
        #      AddOrUpdateBlendable — in UE 5.9 (SceneView.cpp), LocalWeight <= 0.0 completely skips
        #      the fullscreen post-process material pass & SceneColor read/write in default HD mode!
        vt_r, _ve_r, sd_r = _guard_save(bel.find_then_pin(ce_nodes["ApplyRetro540p"]), "AppRetro")
        n_gr540 = ed.add_get_member_variable_node("Retro540p", sg_cls_path)
        ctx._bp_wire(sd_r, bel.find_self_pin(n_gr540), "AppR.GetB")
        n_sf_r540 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
        ctx._bp_set_pin(n_sf_r540, "A", "1.0")
        ctx._bp_set_pin(n_sf_r540, "B", "0.0")
        ctx._bp_wire(bel.find_result_pin(n_gr540), bel.find_input_pin(n_sf_r540, "bPickA"), "AppR.SelW")
        retro_w_pin = bel.find_result_pin(n_sf_r540)

        n_gmpc = ed.add_get_member_variable_node("RetroMPC")
        n_vmpc = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        n_bmpc = ed.add_branch_node()
        ctx._bp_wire(vt_r, bel.find_execute_pin(n_bmpc), "AppR.BrM")
        ctx._bp_wire(bel.find_result_pin(n_gmpc), bel.find_input_pin(n_vmpc, "Object"), "AppR.VM")
        ctx._bp_wire(bel.find_result_pin(n_vmpc), bel.find_condition_pin(n_bmpc), "AppR.VMC")
        n_spv = ed.add_call_function_node("/Script/Engine.KismetMaterialLibrary.SetScalarParameterValue")
        ctx._bp_wire(bel.find_then_pin(n_bmpc), bel.find_execute_pin(n_spv), "AppR.MpcExec")
        ctx._bp_wire(bel.find_result_pin(n_gmpc), bel.find_input_pin(n_spv, "Collection"), "AppR.MpcCol")
        ctx._bp_set_pin(n_spv, "ParameterName", "RetroEnabled")
        ctx._bp_wire(retro_w_pin, bel.find_input_pin(n_spv, "ParameterValue"), "AppR.MpcVal")

        n_grmat = ed.add_get_member_variable_node("RetroPostProcessMat")
        n_vrmat = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        n_brmat = ed.add_branch_node()
        ctx._bp_wire_all([bel.find_then_pin(n_spv), bel.find_else_pin(n_bmpc)], bel.find_execute_pin(n_brmat), "AppR.BrMat")
        ctx._bp_wire(bel.find_result_pin(n_grmat), bel.find_input_pin(n_vrmat, "Object"), "AppR.VMat")
        ctx._bp_wire(bel.find_result_pin(n_vrmat), bel.find_condition_pin(n_brmat), "AppR.VMatC")

        n_ppv_cls = ed.add_get_member_variable_node("PostProcessVolumeClassRef")
        n_gppv = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetActorOfClass")
        ctx._bp_wire(bel.find_then_pin(n_brmat), bel.find_execute_pin(n_gppv), "AppR.FindPPV")
        ctx._bp_wire(bel.find_result_pin(n_ppv_cls), bel.find_input_pin(n_gppv, "ActorClass"), "AppR.PPVCls")
        n_cppv = bel.create_node_from_reference(eg, "cast PostProcessVolume", unreal.Vector2D(0, 0))
        ctx._bp_wire(bel.find_then_pin(n_gppv), bel.find_execute_pin(n_cppv), "AppR.CastPPV")
        ctx._bp_wire(bel.find_result_pin(n_gppv), bel.find_input_pin(n_cppv, "Object"), "AppR.PPVObj")
        as_ppv = ctx._bp_cast_obj_pin(n_cppv)
        n_aub = ed.add_call_function_node("/Script/Engine.PostProcessVolume.AddOrUpdateBlendable")
        ctx._bp_wire(bel.find_then_pin(n_cppv), bel.find_execute_pin(n_aub), "AppR.UpdBlend")
        ctx._bp_wire(as_ppv, bel.find_self_pin(n_aub), "AppR.UpdSelf")
        ctx._bp_wire(bel.find_result_pin(n_grmat), bel.find_input_pin(n_aub, "InBlendableObject"), "AppR.UpdObj")
        ctx._bp_wire(retro_w_pin, bel.find_input_pin(n_aub, "InWeight"), "AppR.UpdW")

        # 7c) ToggleRetro540p: flip SaveData.Retro540p -> ApplyRetro540p -> PersistSave
        vt_tr, _ve_tr, sd_tr = _guard_save(bel.find_then_pin(ce_nodes["ToggleRetro540p"]), "TogRetro")
        n_gtr = ed.add_get_member_variable_node("Retro540p", sg_cls_path)
        n_ntr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
        n_str = ed.add_set_member_variable_node("Retro540p", sg_cls_path)
        ctx._bp_wire(sd_tr, bel.find_self_pin(n_gtr), "TogR.G")
        ctx._bp_wire(bel.find_result_pin(n_gtr), bel.find_input_pin(n_ntr, "A"), "TogR.Not")
        ctx._bp_wire(vt_tr, bel.find_execute_pin(n_str), "TogR.Set")
        ctx._bp_wire(sd_tr, bel.find_self_pin(n_str), "TogR.SD")
        ctx._bp_wire(bel.find_result_pin(n_ntr), bel.find_input_pin(n_str, "Retro540p"), "TogR.Val")
        p_ar2 = _call_self("ApplyRetro540p", bel.find_then_pin(n_str), "TogR.Apply")
        _call_self("PersistSave", p_ar2, "TogR.Persist")

        # 8) Shared Setting Stepper Events (Sens / FOV / InvertY / Quality / ShowFPS)
        def _wire_indexed_float_cycle(
            ce_name: str,
            idx_var: str,
            sg_var: str,
            delta: int,
            values: List[str],
            tag: str,
        ) -> None:
            vt_c, _ve_c, sd_c = _guard_save(bel.find_then_pin(ce_nodes[ce_name]), tag)
            n_gi = ed.add_get_member_variable_node(idx_var)
            n_add = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_IntInt")
            n_clp = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Clamp")
            n_si = ed.add_set_member_variable_node(idx_var)
            ctx._bp_wire(vt_c, bel.find_execute_pin(n_si), f"{tag}.SetIdx")
            ctx._bp_wire(bel.find_result_pin(n_gi), bel.find_input_pin(n_add, "A"), f"{tag}.AddA")
            ctx._bp_set_pin(n_add, "B", str(delta))
            ctx._bp_wire(bel.find_result_pin(n_add), bel.find_input_pin(n_clp, "Value"), f"{tag}.Clp")
            ctx._bp_set_pin(n_clp, "Min", "0")
            ctx._bp_set_pin(n_clp, "Max", str(len(values) - 1))
            ctx._bp_wire(bel.find_result_pin(n_clp), bel.find_input_pin(n_si, idx_var), f"{tag}.Clp->Idx")

            new_idx_pin = bel.find_output_pin(n_si, "Output_Get")
            cur = [bel.find_then_pin(n_si)]
            outs: List[Any] = []
            for i, sval in enumerate(values):
                n_eq = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
                ctx._bp_wire(new_idx_pin, bel.find_input_pin(n_eq, "A"), f"{tag}.Eq{i}")
                ctx._bp_set_pin(n_eq, "B", str(i))
                n_b = ed.add_branch_node()
                ctx._bp_wire_all(cur, bel.find_execute_pin(n_b), f"{tag}.Br{i}")
                ctx._bp_wire(bel.find_result_pin(n_eq), bel.find_condition_pin(n_b), f"{tag}.C{i}")
                n_svf = ed.add_set_member_variable_node(sg_var, sg_cls_path)
                ctx._bp_wire(bel.find_then_pin(n_b), bel.find_execute_pin(n_svf), f"{tag}.Set{i}")
                ctx._bp_wire(sd_c, bel.find_self_pin(n_svf), f"{tag}.SD{i}")
                ctx._bp_set_pin(n_svf, sg_var, sval)
                outs.append(bel.find_then_pin(n_svf))
                cur = [bel.find_else_pin(n_b)]
            n_call_p = ed.add_call_function_node(f"{gi_cls_path}.PersistSave")
            ctx._bp_wire_all(outs, bel.find_execute_pin(n_call_p), f"{tag}.Persist")

        _wire_indexed_float_cycle("CycleSensPrev", "SensIndex", "MouseSensitivity", -1, ["0.5", "0.8", "1.0", "1.3", "1.6"], "SensP")
        _wire_indexed_float_cycle("CycleSensNext", "SensIndex", "MouseSensitivity", +1, ["0.5", "0.8", "1.0", "1.3", "1.6"], "SensN")
        _wire_indexed_float_cycle("CycleFovPrev", "FovIndex", "FieldOfView", -1, ["65.0", "70.0", "80.0", "90.0"], "FovP")
        _wire_indexed_float_cycle("CycleFovNext", "FovIndex", "FieldOfView", +1, ["65.0", "70.0", "80.0", "90.0"], "FovN")

        # MasterVolume stepper (0.0 / 0.25 / 0.5 / 0.75 / 1.0 -> ApplyQualityAndAudio -> PersistSave)
        for ce_n, delta in (("CycleVolumePrev", -1), ("CycleVolumeNext", +1)):
            vt_v, _ve_v, sd_v = _guard_save(bel.find_then_pin(ce_nodes[ce_n]), ce_n)
            n_gvi = ed.add_get_member_variable_node("VolIndex")
            n_av = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_IntInt")
            n_cv = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Clamp")
            n_svi = ed.add_set_member_variable_node("VolIndex")
            ctx._bp_wire(vt_v, bel.find_execute_pin(n_svi), f"{ce_n}.SetIdx")
            ctx._bp_wire(bel.find_result_pin(n_gvi), bel.find_input_pin(n_av, "A"), f"{ce_n}.Add")
            ctx._bp_set_pin(n_av, "B", str(delta))
            ctx._bp_wire(bel.find_result_pin(n_av), bel.find_input_pin(n_cv, "Value"), f"{ce_n}.Clp")
            ctx._bp_set_pin(n_cv, "Min", "0")
            ctx._bp_set_pin(n_cv, "Max", "4")
            ctx._bp_wire(bel.find_result_pin(n_cv), bel.find_input_pin(n_svi, "VolIndex"), f"{ce_n}.IdxV")
            new_vi = bel.find_output_pin(n_svi, "Output_Get")
            cur_v = [bel.find_then_pin(n_svi)]
            v_outs: List[Any] = []
            for vi, fval in enumerate(("0.0", "0.25", "0.5", "0.75", "1.0")):
                n_eq = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
                ctx._bp_wire(new_vi, bel.find_input_pin(n_eq, "A"), f"{ce_n}.Eq{vi}")
                ctx._bp_set_pin(n_eq, "B", str(vi))
                n_b = ed.add_branch_node()
                ctx._bp_wire_all(cur_v, bel.find_execute_pin(n_b), f"{ce_n}.Br{vi}")
                ctx._bp_wire(bel.find_result_pin(n_eq), bel.find_condition_pin(n_b), f"{ce_n}.C{vi}")
                n_svf = ed.add_set_member_variable_node("MasterVolume", sg_cls_path)
                ctx._bp_wire(bel.find_then_pin(n_b), bel.find_execute_pin(n_svf), f"{ce_n}.Set{vi}")
                ctx._bp_wire(sd_v, bel.find_self_pin(n_svf), f"{ce_n}.SD{vi}")
                ctx._bp_set_pin(n_svf, "MasterVolume", fval)
                v_outs.append(bel.find_then_pin(n_svf))
                cur_v = [bel.find_else_pin(n_b)]
            n_aqv = ed.add_call_function_node(f"{gi_cls_path}.ApplyQualityAndAudio")
            ctx._bp_wire_all(v_outs, bel.find_execute_pin(n_aqv), f"{ce_n}.Apply")
            _call_self("PersistSave", bel.find_then_pin(n_aqv), f"{ce_n}.Persist")

        for ce_n, sg_b in (("ToggleInvertY", "InvertY"), ("ToggleShowFPS", "ShowFPS")):
            vt_b, _ve_b, sd_b = _guard_save(bel.find_then_pin(ce_nodes[ce_n]), ce_n)
            n_gb = ed.add_get_member_variable_node(sg_b, sg_cls_path)
            n_not = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
            n_sb = ed.add_set_member_variable_node(sg_b, sg_cls_path)
            ctx._bp_wire(sd_b, bel.find_self_pin(n_gb), f"{ce_n}.G")
            ctx._bp_wire(bel.find_result_pin(n_gb), bel.find_input_pin(n_not, "A"), f"{ce_n}.Not")
            ctx._bp_wire(vt_b, bel.find_execute_pin(n_sb), f"{ce_n}.Set")
            ctx._bp_wire(sd_b, bel.find_self_pin(n_sb), f"{ce_n}.SD")
            ctx._bp_wire(bel.find_result_pin(n_not), bel.find_input_pin(n_sb, sg_b), f"{ce_n}.Val")
            _call_self("PersistSave", bel.find_then_pin(n_sb), f"{ce_n}.Persist")

        for ce_n, sg_var, max_v, apply_ev, delta in (
            ("CycleQualityPrev", "QualityPreset", 3, "ApplyQualityAndAudio", -1),
            ("CycleQualityNext", "QualityPreset", 3, "ApplyQualityAndAudio", +1),
            ("CycleFpsCapPrev", "FpsCapIndex", 3, "ApplyQualityAndAudio", -1),
            ("CycleFpsCapNext", "FpsCapIndex", 3, "ApplyQualityAndAudio", +1),
            ("CycleWindowModePrev", "WindowModeIndex", 2, "ApplyDisplaySettings", -1),
            ("CycleWindowModeNext", "WindowModeIndex", 2, "ApplyDisplaySettings", +1),
        ):
            vt_q, _ve_q, sd_q = _guard_save(bel.find_then_pin(ce_nodes[ce_n]), ce_n)
            n_gq2 = ed.add_get_member_variable_node(sg_var, sg_cls_path)
            n_add = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_IntInt")
            n_clp = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Clamp")
            n_sq2 = ed.add_set_member_variable_node(sg_var, sg_cls_path)
            ctx._bp_wire(sd_q, bel.find_self_pin(n_gq2), f"{ce_n}.G")
            ctx._bp_wire(bel.find_result_pin(n_gq2), bel.find_input_pin(n_add, "A"), f"{ce_n}.Add")
            ctx._bp_set_pin(n_add, "B", str(delta))
            ctx._bp_wire(bel.find_result_pin(n_add), bel.find_input_pin(n_clp, "Value"), f"{ce_n}.Clp")
            ctx._bp_set_pin(n_clp, "Min", "0")
            ctx._bp_set_pin(n_clp, "Max", str(max_v))
            ctx._bp_wire(vt_q, bel.find_execute_pin(n_sq2), f"{ce_n}.Set")
            ctx._bp_wire(sd_q, bel.find_self_pin(n_sq2), f"{ce_n}.SD")
            ctx._bp_wire(bel.find_result_pin(n_clp), bel.find_input_pin(n_sq2, sg_var), f"{ce_n}.Val")
            p_aq = _call_self(apply_ev, bel.find_then_pin(n_sq2), f"{ce_n}.Apply")
            _call_self("PersistSave", p_aq, f"{ce_n}.Persist")

        # 9) Progress & Archive Unlock Events
        def _wire_progress_event(ce_n: str, updates: List[Tuple[str, str]]) -> None:
            vt_p, _ve_p, sd_p2 = _guard_save(bel.find_then_pin(ce_nodes[ce_n]), ce_n)
            cur_p = vt_p
            for vn, vv in updates:
                ns = ed.add_set_member_variable_node(vn, sg_cls_path)
                ctx._bp_wire(cur_p, bel.find_execute_pin(ns), f"{ce_n}.{vn}")
                ctx._bp_wire(sd_p2, bel.find_self_pin(ns), f"{ce_n}.{vn}.SD")
                ctx._bp_set_pin(ns, vn, vv)
                cur_p = bel.find_then_pin(ns)
            _call_self("PersistSave", cur_p, f"{ce_n}.Persist")

        _wire_progress_event("SaveProgress1", [("HasSaveProgress", "true"), ("SavedMetersChecked", "1")])
        _wire_progress_event("SaveProgress3", [("HasSaveProgress", "true"), ("SavedMetersChecked", "3")])
        _wire_progress_event(
            "UnlockAnomaly102",
            [("UnlockedAnomaly102", "true"), ("HasSaveProgress", "true"), ("SavedMetersChecked", "2")],
        )
        _wire_progress_event(
            "UnlockAnomaly104",
            [("UnlockedAnomaly104", "true"), ("HasSaveProgress", "true"), ("SavedMetersChecked", "4")],
        )
        _wire_progress_event("UnlockGhost1F", [("UnlockedGhost1F", "true")])
        _wire_progress_event("RecordNote1F", [("CollectedNote1F", "true")])

        # Record1FClear: Cleared1FCount += 1, HasSaveProgress = true, SavedMetersChecked = 4 -> PersistSave
        vt_c, _ve_c, sd_c = _guard_save(bel.find_then_pin(ce_nodes["Record1FClear"]), "RecClear")
        n_gc = ed.add_get_member_variable_node("Cleared1FCount", sg_cls_path)
        n_ac = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_IntInt")
        n_sc = ed.add_set_member_variable_node("Cleared1FCount", sg_cls_path)
        n_shc = ed.add_set_member_variable_node("HasSaveProgress", sg_cls_path)
        n_smc = ed.add_set_member_variable_node("SavedMetersChecked", sg_cls_path)
        ctx._bp_wire(sd_c, bel.find_self_pin(n_gc), "Clr.G")
        ctx._bp_wire(bel.find_result_pin(n_gc), bel.find_input_pin(n_ac, "A"), "Clr.Add")
        ctx._bp_set_pin(n_ac, "B", "1")
        ctx._bp_wire(vt_c, bel.find_execute_pin(n_sc), "Clr.Set")
        ctx._bp_wire(sd_c, bel.find_self_pin(n_sc), "Clr.SD")
        ctx._bp_wire(bel.find_result_pin(n_ac), bel.find_input_pin(n_sc, "Cleared1FCount"), "Clr.Val")
        ctx._bp_wire(bel.find_then_pin(n_sc), bel.find_execute_pin(n_shc), "Clr.Has")
        ctx._bp_wire(sd_c, bel.find_self_pin(n_shc), "Clr.HasSD")
        ctx._bp_set_pin(n_shc, "HasSaveProgress", "true")
        ctx._bp_wire(bel.find_then_pin(n_shc), bel.find_execute_pin(n_smc), "Clr.MC")
        ctx._bp_wire(sd_c, bel.find_self_pin(n_smc), "Clr.MCSD")
        ctx._bp_set_pin(n_smc, "SavedMetersChecked", "4")
        _call_self("PersistSave", bel.find_then_pin(n_smc), "Clr.Persist")

        ctx._bp_assert_clean_compile(gi_bp, "GI_XingfuliGameInstance")
        ctx.asset_save_loaded(gi_bp, only_if_is_dirty=False)
        out["game_instance"] = gi_bp

    return out


# ---------------------------------------------------------------------------
# Shared Settings Row Dispatcher Helper (used by BOTH PC_MainMenu & PC_PTGameController!)
# ---------------------------------------------------------------------------
def _wire_settings_adjust_dispatch(
    eg: Any,
    ed: Any,
    bel: Any,
    in_exec: Any,
    row_var_name: str,
    direction: int,
    gi_cls_path: str,
    tag: str,
    ctx: Any,
) -> List[Any]:
    """Dispatch SettingsSelectedIndex (0..8) to GI setting cycle custom events. Returns outgoing exec pins."""
    t_gi, f_gi, as_gi = _wire_cast_gi(eg, ed, bel, gi_cls_path, in_exec, f"{tag}.GI", ctx)
    n_gr = ed.add_get_member_variable_node(row_var_name)
    row_pin = bel.find_result_pin(n_gr)
    ev_map = (
        (0, "CycleSensPrev" if direction < 0 else "CycleSensNext"),
        (1, "CycleFovPrev" if direction < 0 else "CycleFovNext"),
        (2, "ToggleInvertY"),
        (3, "CycleQualityPrev" if direction < 0 else "CycleQualityNext"),
        (4, "CycleFpsCapPrev" if direction < 0 else "CycleFpsCapNext"),
        (5, "CycleWindowModePrev" if direction < 0 else "CycleWindowModeNext"),
        (6, "CycleVolumePrev" if direction < 0 else "CycleVolumeNext"),
        (7, "ToggleShowFPS"),
        (8, "ToggleRetro540p"),
    )
    cur = [t_gi]
    outs: List[Any] = [f_gi]
    for r_id, ev_name in ev_map:
        n_eq = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(row_pin, bel.find_input_pin(n_eq, "A"), f"{tag}.R{r_id}")
        ctx._bp_set_pin(n_eq, "B", str(r_id))
        n_b = ed.add_branch_node()
        ctx._bp_wire_all(cur, bel.find_execute_pin(n_b), f"{tag}.Br{r_id}")
        ctx._bp_wire(bel.find_result_pin(n_eq), bel.find_condition_pin(n_b), f"{tag}.C{r_id}")
        nc = ed.add_call_function_node(f"{gi_cls_path}.{ev_name}")
        ctx._bp_wire(bel.find_then_pin(n_b), bel.find_execute_pin(nc), f"{tag}.Call{r_id}")
        ctx._bp_wire(as_gi, bel.find_self_pin(nc), f"{tag}.Self{r_id}")
        outs.append(bel.find_then_pin(nc))
        cur = [bel.find_else_pin(n_b)]
    outs.extend(cur)
    return outs


def _wire_hud_settings_panel_draw(
    heg: Any,
    hed: Any,
    bel: Any,
    in_exec: Any,
    sel_idx_pin: Any,
    fx_pin: Any,
    fy_pin: Any,
    gi_cls_path: str,
    sg_cls_path: str,
    tag: str,
    ctx: Any,
) -> List[Any]:
    """Draw T_Menu_Panel_Settings + active row highlight + live PNG tags from GI/SaveData."""
    p_panel = _hud_draw_tex_norm(
        hed, bel, in_exec, "SetPanelTex", fx_pin, fy_pin,
        SET_PANEL_X0, SET_PANEL_Y0, SET_PANEL_W, SET_PANEL_H,
        "(R=1.0,G=1.0,B=1.0,A=0.98)", f"{tag}.Panel", ctx,
    )
    # Active row highlight frame (7 rows)
    cur = [p_panel]
    hl_done: List[Any] = []
    for r in range(SET_ROW_COUNT):
        n_eq = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(sel_idx_pin, bel.find_input_pin(n_eq, "A"), f"{tag}.HL{r}")
        ctx._bp_set_pin(n_eq, "B", str(r))
        n_b = hed.add_branch_node()
        ctx._bp_wire_all(cur, bel.find_execute_pin(n_b), f"{tag}.HLBr{r}")
        ctx._bp_wire(bel.find_result_pin(n_eq), bel.find_condition_pin(n_b), f"{tag}.HLC{r}")
        ny = SET_ROW_Y0 + r * SET_ROW_STEP
        p1 = _hud_draw_rect_norm(
            hed, bel, bel.find_then_pin(n_b), fx_pin, fy_pin,
            SET_ROW_X0 - 0.004, ny - 0.003, (SET_ROW_X1 - SET_ROW_X0) + 0.008, SET_ROW_H + 0.006,
            "(R=0.86,G=0.78,B=0.60,A=0.09)", f"{tag}.HLBg{r}", ctx,
        )
        p2 = _hud_draw_rect_norm(
            hed, bel, p1, fx_pin, fy_pin,
            SET_ROW_X0 - 0.004, ny - 0.003, 0.0028, SET_ROW_H + 0.006,
            "(R=0.79,G=0.51,B=0.13,A=0.98)", f"{tag}.HLBar{r}", ctx,
        )
        hl_done.append(p2)
        cur = [bel.find_else_pin(n_b)]
    hl_done.extend(cur)

    # Cast GameInstance -> GI_XingfuliGameInstance -> read SaveData + indices
    n_ggi = hed.add_call_function_node("/Script/Engine.GameplayStatics.GetGameInstance")
    n_cgi = bel.create_node_from_reference(heg, f"cast {gi_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire_all(hl_done, bel.find_execute_pin(n_cgi), f"{tag}.CastGI")
    ctx._bp_wire(bel.find_result_pin(n_ggi), bel.find_input_pin(n_cgi, "Object"), f"{tag}.GIObj")
    as_gi = ctx._bp_cast_obj_pin(n_cgi)

    n_gsd = hed.add_get_member_variable_node("SaveData", gi_cls_path)
    ctx._bp_wire(as_gi, bel.find_self_pin(n_gsd), f"{tag}.GI->SD")
    sd_pin = bel.find_result_pin(n_gsd)
    n_v = hed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
    n_bv = hed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_cgi), bel.find_execute_pin(n_bv), f"{tag}.BrSD")
    ctx._bp_wire(sd_pin, bel.find_input_pin(n_v, "Object"), f"{tag}.VSD")
    ctx._bp_wire(bel.find_result_pin(n_v), bel.find_condition_pin(n_bv), f"{tag}.VSDC")

    tag_nx = SET_PANEL_X0 + SET_VALUE_X/1280
    tag_nw = SET_VALUE_W/1280
    tag_nh = SET_VALUE_H/720
    tag_dy = (SET_HEIGHT_PX-SET_VALUE_H)/1440

    # Row 0: SensIndex (0..4)
    n_gsi = hed.add_get_member_variable_node("SensIndex", gi_cls_path)
    ctx._bp_wire(as_gi, bel.find_self_pin(n_gsi), f"{tag}.SensI")
    execs = _hud_draw_tag_by_int(
        hed, bel, [bel.find_then_pin(n_bv)], bel.find_result_pin(n_gsi),
        [(i, f"TagSens_{i}") for i in range(5)],
        fx_pin, fy_pin, tag_nx, SET_ROW_Y0 + 0 * SET_ROW_STEP + tag_dy, tag_nw, tag_nh, f"{tag}.Sens", ctx,
    )
    # Row 1: FovIndex (0..3)
    n_gfi = hed.add_get_member_variable_node("FovIndex", gi_cls_path)
    ctx._bp_wire(as_gi, bel.find_self_pin(n_gfi), f"{tag}.FovI")
    execs = _hud_draw_tag_by_int(
        hed, bel, execs, bel.find_result_pin(n_gfi),
        [(i, f"TagFov_{i}") for i in range(4)],
        fx_pin, fy_pin, tag_nx, SET_ROW_Y0 + 1 * SET_ROW_STEP + tag_dy, tag_nw, tag_nh, f"{tag}.Fov", ctx,
    )
    # Row 2: InvertY
    n_ginv = hed.add_get_member_variable_node("InvertY", sg_cls_path)
    ctx._bp_wire(sd_pin, bel.find_self_pin(n_ginv), f"{tag}.InvY")
    execs = _hud_draw_tag_by_bool(
        hed, bel, execs, bel.find_result_pin(n_ginv), "TagOnTex", "TagOffTex",
        fx_pin, fy_pin, tag_nx, SET_ROW_Y0 + 2 * SET_ROW_STEP + tag_dy, tag_nw, tag_nh, f"{tag}.Inv", ctx,
    )
    # Row 3: QualityPreset (0..3)
    n_gql = hed.add_get_member_variable_node("QualityPreset", sg_cls_path)
    ctx._bp_wire(sd_pin, bel.find_self_pin(n_gql), f"{tag}.Qual")
    execs = _hud_draw_tag_by_int(
        hed, bel, execs, bel.find_result_pin(n_gql),
        [(i, f"TagQual_{i}") for i in range(4)],
        fx_pin, fy_pin, tag_nx, SET_ROW_Y0 + 3 * SET_ROW_STEP + tag_dy, tag_nw, tag_nh, f"{tag}.Qual", ctx,
    )
    # Row 4: FpsCapIndex (0..3)
    n_gfc = hed.add_get_member_variable_node("FpsCapIndex", sg_cls_path)
    ctx._bp_wire(sd_pin, bel.find_self_pin(n_gfc), f"{tag}.FpsCap")
    execs = _hud_draw_tag_by_int(
        hed, bel, execs, bel.find_result_pin(n_gfc),
        [(i, f"TagFps_{i}") for i in range(4)],
        fx_pin, fy_pin, tag_nx, SET_ROW_Y0 + 4 * SET_ROW_STEP + tag_dy, tag_nw, tag_nh, f"{tag}.FpsCap", ctx,
    )
    # Row 5: WindowModeIndex (0..2)
    n_gwm = hed.add_get_member_variable_node("WindowModeIndex", sg_cls_path)
    ctx._bp_wire(sd_pin, bel.find_self_pin(n_gwm), f"{tag}.WinMode")
    execs = _hud_draw_tag_by_int(
        hed, bel, execs, bel.find_result_pin(n_gwm),
        [(i, f"TagWin_{i}") for i in range(3)],
        fx_pin, fy_pin, tag_nx, SET_ROW_Y0 + 5 * SET_ROW_STEP + tag_dy, tag_nw, tag_nh, f"{tag}.WinMode", ctx,
    )
    # Row 6: VolIndex (0..4)
    n_gvi = hed.add_get_member_variable_node("VolIndex", gi_cls_path)
    ctx._bp_wire(as_gi, bel.find_self_pin(n_gvi), f"{tag}.VolI")
    execs = _hud_draw_tag_by_int(
        hed, bel, execs, bel.find_result_pin(n_gvi),
        [(i, f"TagVol_{i}") for i in range(5)],
        fx_pin, fy_pin, tag_nx, SET_ROW_Y0 + 6 * SET_ROW_STEP + tag_dy, tag_nw, tag_nh, f"{tag}.Vol", ctx,
    )
    # Row 7: ShowFPS
    n_gfps = hed.add_get_member_variable_node("ShowFPS", sg_cls_path)
    ctx._bp_wire(sd_pin, bel.find_self_pin(n_gfps), f"{tag}.FPS")
    execs = _hud_draw_tag_by_bool(
        hed, bel, execs, bel.find_result_pin(n_gfps), "TagOnTex", "TagOffTex",
        fx_pin, fy_pin, tag_nx, SET_ROW_Y0 + 7 * SET_ROW_STEP + tag_dy, tag_nw, tag_nh, f"{tag}.FPS", ctx,
    )
    # Row 8: Retro540p (CCD 1999 Filter On/Off)
    n_gr540 = hed.add_get_member_variable_node("Retro540p", sg_cls_path)
    ctx._bp_wire(sd_pin, bel.find_self_pin(n_gr540), f"{tag}.R540")
    execs = _hud_draw_tag_by_bool(
        hed, bel, execs, bel.find_result_pin(n_gr540), "TagOnTex", "TagOffTex",
        fx_pin, fy_pin, tag_nx, SET_ROW_Y0 + 8 * SET_ROW_STEP + tag_dy, tag_nw, tag_nh, f"{tag}.R540", ctx,
    )
    return execs + [bel.find_output_pin(n_cgi, "CastFailed"), bel.find_else_pin(n_bv)]


def add_settings_hud_texture_vars(hed: Any, bel: Any) -> List[Tuple[str, str]]:
    """Register shared settings panel & value tag Texture2D variables on a HUD Blueprint."""
    t_tex = bel.get_object_reference_type(unreal.Texture2D)
    pairs: List[Tuple[str, str]] = [
        ("SetPanelTex", "panel_settings"),
        ("TagOffTex", "tag_off"),
        ("TagOnTex", "tag_on"),
        ("TagQual_0", "tag_qual_0"),
        ("TagQual_1", "tag_qual_1"),
        ("TagQual_2", "tag_qual_2"),
        ("TagQual_3", "tag_qual_3"),
        ("TagSens_0", "tag_sens_0"),
        ("TagSens_1", "tag_sens_1"),
        ("TagSens_2", "tag_sens_2"),
        ("TagSens_3", "tag_sens_3"),
        ("TagSens_4", "tag_sens_4"),
        ("TagFov_0", "tag_fov_0"),
        ("TagFov_1", "tag_fov_1"),
        ("TagFov_2", "tag_fov_2"),
        ("TagFov_3", "tag_fov_3"),
        ("TagFps_0", "tag_fps_0"),
        ("TagFps_1", "tag_fps_1"),
        ("TagFps_2", "tag_fps_2"),
        ("TagFps_3", "tag_fps_3"),
        ("TagWin_0", "tag_win_0"),
        ("TagWin_1", "tag_win_1"),
        ("TagWin_2", "tag_win_2"),
        ("TagVol_0", "tag_vol_0"),
        ("TagVol_1", "tag_vol_1"),
        ("TagVol_2", "tag_vol_2"),
        ("TagVol_3", "tag_vol_3"),
        ("TagVol_4", "tag_vol_4"),
    ]
    for vname, _k in pairs:
        hed.add_member_variable(vname, t_tex, "")
    return pairs


# ---------------------------------------------------------------------------
# 4. In-Game Controller: PC_PTGameController (Live Settings + Pause Menu)
# ---------------------------------------------------------------------------
def build_pt_game_controller(
    ctx: Any,
    bps: Dict[str, Any],
    imported: Dict[str, Any],
) -> Any:
    """Create & compile PC_PTGameController (P & Esc pause, mouse + keyboard nav, live settings)."""
    asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
    bel = unreal.BlueprintEditorLibrary
    bge = unreal.BlueprintGraphEditor
    audio_map = imported.get("audio", {})

    gi_cls_path = bps["game_instance"].generated_class().get_path_name()
    pawn_cls_path = bps["pawn"].generated_class().get_path_name()

    pc_fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(pc_fac, "parent_class", unreal.PlayerController)
    pc_bp = asset_tools.create_asset("PC_PTGameController", ctx.BP_DEST_DIR, unreal.Blueprint, pc_fac)
    if pc_bp is None:
        return None

    eg = bel.find_event_graph(pc_bp)
    ed = bge.get_graph_editor(eg)
    t_bool = bel.get_basic_type_by_name("bool")
    t_int = bel.get_basic_type_by_name("int")
    t_float = bel.get_basic_type_by_name("float")
    t_sound = bel.get_object_reference_type(unreal.SoundBase)
    t_smix = bel.get_object_reference_type(unreal.SoundMix)

    for vn, vt, vd in (
        ("bIsPaused", t_bool, "false"),
        ("PausePage", t_int, "0"),
        ("PauseSelectedIndex", t_int, "0"),
        ("SettingsSelectedIndex", t_int, "0"),
        ("PrevMouseNormX", t_float, "-1.0"),
        ("PrevMouseNormY", t_float, "-1.0"),
        # Pause-menu hover is armed only after the mouse actually moves post-pause: the first
        # movement just records PrevMouse, so opening the menu never jumps the highlight to
        # whatever button happens to sit under a resting cursor (e.g. "退出游戏").
        ("bPauseHoverArmed", t_bool, "false"),
        ("ClickSound", t_sound, ""),
        ("ConfirmSound", t_sound, ""),
        ("CameraShutterSound", t_sound, ""),
        ("PauseDuckMix", t_smix, ""),
    ):
        ed.add_member_variable(vn, vt, vd)
    bel.compile_blueprint(pc_bp)

    cdo = unreal.get_default_object(pc_bp.generated_class())
    ctx.safe_set_prop(cdo, "should_perform_full_tick_when_paused", True)
    if audio_map.get("SFX_Flashlight_Click") is not None:
        ctx.safe_set_prop(cdo, "ClickSound", audio_map["SFX_Flashlight_Click"])
    if audio_map.get("SFX_Sign_Check") is not None:
        ctx.safe_set_prop(cdo, "ConfirmSound", audio_map["SFX_Sign_Check"])
    shutter_snd = (
        audio_map.get("SFX_Camera_Shutter")
        or ctx.asset_load("/Game/Audio/SFX_Camera_Shutter")
        or audio_map.get("SFX_Flashlight_Click")
    )
    if shutter_snd is not None:
        ctx.safe_set_prop(cdo, "CameraShutterSound", shutter_snd)
    pause_duck_mix = ctx.asset_load("/Game/Audio/Mix/SM_PauseDuck")
    if pause_duck_mix is not None:
        ctx.safe_set_prop(cdo, "PauseDuckMix", pause_duck_mix)

    ce_names = (
        "SyncPawnSettings",
        "EnterPause",
        "ResumeGame",
        "TogglePause",
        "ConfirmPauseAction",
        "SkipTutorialAction",
        "AdjustSettingLeft",
        "AdjustSettingRight",
        "MoveNavUp",
        "MoveNavDown",
    )
    ce: Dict[str, Any] = {n: ed.add_custom_event_node(n) for n in ce_names}
    bel.compile_blueprint(pc_bp)
    pc_cls_path = pc_bp.generated_class().get_path_name()

    def _call_pc(name: str, in_exec: Any, tag: str) -> Any:
        nc = ed.add_call_function_node(f"{pc_cls_path}.{name}")
        ctx._bp_wire(in_exec, bel.find_execute_pin(nc), f"{tag}->{name}")
        return bel.find_then_pin(nc)

    def _set_cursor_and_mode(in_exec: Any, show_cursor: bool, tag: str) -> Any:
        n_gpc = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerController")
        ctx._bp_set_pin(n_gpc, "PlayerIndex", "0")
        pc_pin = bel.find_result_pin(n_gpc)
        n_sc = bel.create_node_from_reference(eg, "set PlayerController.bShowMouseCursor", unreal.Vector2D(0, 0))
        n_ec = bel.create_node_from_reference(eg, "set PlayerController.bEnableClickEvents", unreal.Vector2D(0, 0))
        n_em = bel.create_node_from_reference(eg, "set PlayerController.bEnableMouseOverEvents", unreal.Vector2D(0, 0))
        val = "true" if show_cursor else "false"
        ctx._bp_wire(in_exec, bel.find_execute_pin(n_sc), f"{tag}.SC")
        ctx._bp_wire(pc_pin, bel.find_self_pin(n_sc), f"{tag}.SCSelf")
        ctx._bp_set_pin(n_sc, "bShowMouseCursor", val)
        ctx._bp_wire(bel.find_then_pin(n_sc), bel.find_execute_pin(n_ec), f"{tag}.EC")
        ctx._bp_wire(pc_pin, bel.find_self_pin(n_ec), f"{tag}.ECSelf")
        ctx._bp_set_pin(n_ec, "bEnableClickEvents", val)
        ctx._bp_wire(bel.find_then_pin(n_ec), bel.find_execute_pin(n_em), f"{tag}.EM")
        ctx._bp_wire(pc_pin, bel.find_self_pin(n_em), f"{tag}.EMSelf")
        ctx._bp_set_pin(n_em, "bEnableMouseOverEvents", val)
        if show_cursor:
            n_im = ed.add_call_function_node("/Script/UMG.WidgetBlueprintLibrary.SetInputMode_GameAndUIEx")
            ctx._bp_wire(bel.find_then_pin(n_em), bel.find_execute_pin(n_im), f"{tag}.IMUI")
            ctx._bp_wire(pc_pin, bel.find_input_pin(n_im, "PlayerController"), f"{tag}.PC")
            ctx._bp_set_pin(n_im, "bHideCursorDuringCapture", "false")
            ctx._bp_set_pin(n_im, "bFlushInput", "false")
            return bel.find_then_pin(n_im)
        n_im = ed.add_call_function_node("/Script/UMG.WidgetBlueprintLibrary.SetInputMode_GameOnly")
        ctx._bp_wire(bel.find_then_pin(n_em), bel.find_execute_pin(n_im), f"{tag}.IMG")
        ctx._bp_wire(pc_pin, bel.find_input_pin(n_im, "PlayerController"), f"{tag}.PC")
        ctx._bp_set_pin(n_im, "bFlushInput", "false")
        return bel.find_then_pin(n_im)

    # 1) ReceiveBeginPlay -> GameOnly input, hide cursor, apply GI quality + Pawn settings
    n_bp = bel.create_entry_point(eg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, 0))
    p_cm = _set_cursor_and_mode(bel.find_then_pin(n_bp), False, "BPInit")
    t_gi, f_gi, as_gi = _wire_cast_gi(eg, ed, bel, gi_cls_path, p_cm, "BPInitGI", ctx)
    n_aq = ed.add_call_function_node(f"{gi_cls_path}.ApplyQualityAndAudio")
    ctx._bp_wire(t_gi, bel.find_execute_pin(n_aq), "BPInit->ApplyQ")
    ctx._bp_wire(as_gi, bel.find_self_pin(n_aq), "GI->ApplyQ")
    n_csync = ed.add_call_function_node(f"{pc_cls_path}.SyncPawnSettings")
    ctx._bp_wire_all([bel.find_then_pin(n_aq), f_gi], bel.find_execute_pin(n_csync), "BPInit->SyncP")

    # 2) SyncPawnSettings: Cast ControlledPawn -> BP_PTPlayerPawn -> ApplySettingsFromGI + sync bIsPaused
    n_gp = ed.add_call_function_node("/Script/Engine.Controller.K2_GetPawn")
    n_cp = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(bel.find_then_pin(ce["SyncPawnSettings"]), bel.find_execute_pin(n_cp), "SyncP->Cast")
    ctx._bp_wire(bel.find_result_pin(n_gp), bel.find_input_pin(n_cp, "Object"), "Pawn->Cast")
    as_pw = ctx._bp_cast_obj_pin(n_cp)
    n_g_ip = ed.add_get_member_variable_node("bIsPaused")
    n_s_pip = ed.add_set_member_variable_node("bIsPaused", pawn_cls_path)
    n_app = ed.add_call_function_node(f"{pawn_cls_path}.ApplySettingsFromGI")
    ctx._bp_wire(bel.find_then_pin(n_cp), bel.find_execute_pin(n_s_pip), "Cast->SetPP")
    ctx._bp_wire(as_pw, bel.find_self_pin(n_s_pip), "AsP->SetPP")
    ctx._bp_wire(bel.find_result_pin(n_g_ip), bel.find_input_pin(n_s_pip, "bIsPaused"), "IP->PIP")
    ctx._bp_wire(bel.find_then_pin(n_s_pip), bel.find_execute_pin(n_app), "SetPP->App")
    ctx._bp_wire(as_pw, bel.find_self_pin(n_app), "AsP->App")

    def _wire_pause_duck(in_exec: Any, push: bool, tag: str) -> List[Any]:
        n_gm = ed.add_get_member_variable_node("PauseDuckMix")
        n_vm = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        n_bm = ed.add_branch_node()
        ctx._bp_wire(in_exec, bel.find_execute_pin(n_bm), f"{tag}.Br")
        ctx._bp_wire(bel.find_result_pin(n_gm), bel.find_input_pin(n_vm, "Object"), f"{tag}.V")
        ctx._bp_wire(bel.find_result_pin(n_vm), bel.find_condition_pin(n_bm), f"{tag}.C")
        fn = (
            "/Script/Engine.GameplayStatics.PushSoundMixModifier"
            if push
            else "/Script/Engine.GameplayStatics.PopSoundMixModifier"
        )
        n_op = ed.add_call_function_node(fn)
        ctx._bp_wire(bel.find_then_pin(n_bm), bel.find_execute_pin(n_op), f"{tag}.Op")
        ctx._bp_wire(bel.find_result_pin(n_gm), bel.find_input_pin(n_op, "InSoundMixModifier"), f"{tag}.Mix")
        return [bel.find_then_pin(n_op), bel.find_else_pin(n_bm)]

    # 3) EnterPause
    n_sp1 = ed.add_set_member_variable_node("bIsPaused")
    n_spg1 = ed.add_set_member_variable_node("PausePage")
    n_ssi0 = ed.add_set_member_variable_node("PauseSelectedIndex")
    n_gp1 = ed.add_call_function_node("/Script/Engine.GameplayStatics.SetGamePaused")
    ctx._bp_wire(bel.find_then_pin(ce["EnterPause"]), bel.find_execute_pin(n_sp1), "EP->SetP")
    ctx._bp_set_pin(n_sp1, "bIsPaused", "true")
    ctx._bp_wire(bel.find_then_pin(n_sp1), bel.find_execute_pin(n_spg1), "EP->Page1")
    ctx._bp_set_pin(n_spg1, "PausePage", "1")
    ctx._bp_wire(bel.find_then_pin(n_spg1), bel.find_execute_pin(n_ssi0), "EP->Idx0")
    ctx._bp_set_pin(n_ssi0, "PauseSelectedIndex", "0")
    n_disarm = ed.add_set_member_variable_node("bPauseHoverArmed")
    ctx._bp_wire(bel.find_then_pin(n_ssi0), bel.find_execute_pin(n_disarm), "EP->Disarm")
    ctx._bp_set_pin(n_disarm, "bPauseHoverArmed", "false")
    p_sy = _call_pc("SyncPawnSettings", bel.find_then_pin(n_disarm), "EP")
    ctx._bp_wire(p_sy, bel.find_execute_pin(n_gp1), "EP->Pause")
    ctx._bp_set_pin(n_gp1, "bPaused", "true")
    p_ui = _set_cursor_and_mode(bel.find_then_pin(n_gp1), True, "EPUI")
    ep_duck_outs = _wire_pause_duck(p_ui, True, "EPDuck")
    n_ep_snd_g = ed.add_get_member_variable_node("ClickSound")
    n_ep_snd_p = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
    ctx._bp_wire_all(ep_duck_outs, bel.find_execute_pin(n_ep_snd_p), "EPClk.Exec")
    ctx._bp_wire(bel.find_result_pin(n_ep_snd_g), bel.find_input_pin(n_ep_snd_p, "Sound"), "EPClk.Snd")
    ctx._bp_set_pin(n_ep_snd_p, "VolumeMultiplier", "0.75")
    ctx._bp_set_pin(n_ep_snd_p, "PitchMultiplier", "1.0")

    # 4) ResumeGame
    n_sp0 = ed.add_set_member_variable_node("bIsPaused")
    n_spg0 = ed.add_set_member_variable_node("PausePage")
    n_gp0 = ed.add_call_function_node("/Script/Engine.GameplayStatics.SetGamePaused")
    ctx._bp_wire(bel.find_then_pin(ce["ResumeGame"]), bel.find_execute_pin(n_sp0), "RG->SetP")
    ctx._bp_set_pin(n_sp0, "bIsPaused", "false")
    ctx._bp_wire(bel.find_then_pin(n_sp0), bel.find_execute_pin(n_spg0), "RG->Page0")
    ctx._bp_set_pin(n_spg0, "PausePage", "0")
    p_sy2 = _call_pc("SyncPawnSettings", bel.find_then_pin(n_spg0), "RG")
    ctx._bp_wire(p_sy2, bel.find_execute_pin(n_gp0), "RG->Unpause")
    ctx._bp_set_pin(n_gp0, "bPaused", "false")
    p_gm = _set_cursor_and_mode(bel.find_then_pin(n_gp0), False, "RGGm")
    rg_duck_outs = _wire_pause_duck(p_gm, False, "RGDuck")
    n_rg_snd_g = ed.add_get_member_variable_node("ClickSound")
    n_rg_snd_p = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
    ctx._bp_wire_all(rg_duck_outs, bel.find_execute_pin(n_rg_snd_p), "RGClk.Exec")
    ctx._bp_wire(bel.find_result_pin(n_rg_snd_g), bel.find_input_pin(n_rg_snd_p, "Sound"), "RGClk.Snd")
    ctx._bp_set_pin(n_rg_snd_p, "VolumeMultiplier", "0.75")
    ctx._bp_set_pin(n_rg_snd_p, "PitchMultiplier", "0.92")

    # 5) TogglePause: if !bIsPaused -> EnterPause; elif PausePage == 2 -> PausePage=1; else ResumeGame
    n_gip = ed.add_get_member_variable_node("bIsPaused")
    n_btp = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(ce["TogglePause"]), bel.find_execute_pin(n_btp), "TP->Br")
    ctx._bp_wire(bel.find_result_pin(n_gip), bel.find_condition_pin(n_btp), "IP->TP")
    _call_pc("EnterPause", bel.find_else_pin(n_btp), "TPFalse")

    n_gpg = ed.add_get_member_variable_node("PausePage")
    n_eq2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
    n_btp2 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_btp), bel.find_execute_pin(n_btp2), "TPT->Pg2")
    ctx._bp_wire(bel.find_result_pin(n_gpg), bel.find_input_pin(n_eq2, "A"), "Pg==2")
    ctx._bp_set_pin(n_eq2, "B", "2")
    ctx._bp_wire(bel.find_result_pin(n_eq2), bel.find_condition_pin(n_btp2), "Eq2->Br")
    n_spg_b = ed.add_set_member_variable_node("PausePage")
    ctx._bp_wire(bel.find_then_pin(n_btp2), bel.find_execute_pin(n_spg_b), "Pg2->Pg1")
    ctx._bp_set_pin(n_spg_b, "PausePage", "1")
    p_syb = _call_pc("SyncPawnSettings", bel.find_then_pin(n_spg_b), "Pg2Back")
    _wire_play_2d_member(ed, bel, p_syb, "ClickSound", "0.75", "0.95", "Pg2Clk", ctx)
    _call_pc("ResumeGame", bel.find_else_pin(n_btp2), "TPResume")

    # 6) AdjustSettingLeft / AdjustSettingRight -> GI + SyncPawnSettings + ClickSound
    for ce_n, d_val in (("AdjustSettingLeft", -1), ("AdjustSettingRight", +1)):
        outs = _wire_settings_adjust_dispatch(
            eg, ed, bel, bel.find_then_pin(ce[ce_n]), "SettingsSelectedIndex", d_val, gi_cls_path, ce_n, ctx
        )
        n_sync_a = ed.add_call_function_node(f"{pc_cls_path}.SyncPawnSettings")
        ctx._bp_wire_all(outs, bel.find_execute_pin(n_sync_a), f"{ce_n}.Sync")
        _wire_play_2d_member(ed, bel, bel.find_then_pin(n_sync_a), "ClickSound", "0.70", "1.08", f"{ce_n}.Clk", ctx)

    # 7) MoveNavUp / MoveNavDown (wraps PauseSelectedIndex 0..4 on Page 1, SettingsSelectedIndex 0..5 on Page 2)
    def _wire_nav_move(ce_n: str, delta: int) -> None:
        n_bip = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(ce[ce_n]), bel.find_execute_pin(n_bip), f"{ce_n}.BrP")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsPaused")), bel.find_condition_pin(n_bip), f"{ce_n}.IP")
        n_eq1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PausePage")), bel.find_input_pin(n_eq1, "A"), f"{ce_n}.Pg1")
        ctx._bp_set_pin(n_eq1, "B", "1")
        n_bpg = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(n_bip), bel.find_execute_pin(n_bpg), f"{ce_n}.BrPg")
        ctx._bp_wire(bel.find_result_pin(n_eq1), bel.find_condition_pin(n_bpg), f"{ce_n}.Pg1C")

        for br_pin, var_n, count, sub_tag in (
            (bel.find_then_pin(n_bpg), "PauseSelectedIndex", 5, "P1"),
            (bel.find_else_pin(n_bpg), "SettingsSelectedIndex", SET_ROW_COUNT, "P2"),
        ):
            n_g = ed.add_get_member_variable_node(var_n)
            n_add = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_IntInt")
            n_mod = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Percent_IntInt")
            n_s = ed.add_set_member_variable_node(var_n)
            ctx._bp_wire(bel.find_result_pin(n_g), bel.find_input_pin(n_add, "A"), f"{ce_n}.{sub_tag}.A")
            ctx._bp_set_pin(n_add, "B", str((delta + count) % count))
            ctx._bp_wire(bel.find_result_pin(n_add), bel.find_input_pin(n_mod, "A"), f"{ce_n}.{sub_tag}.M")
            ctx._bp_set_pin(n_mod, "B", str(count))
            ctx._bp_wire(br_pin, bel.find_execute_pin(n_s), f"{ce_n}.{sub_tag}.S")
            ctx._bp_wire(bel.find_result_pin(n_mod), bel.find_input_pin(n_s, var_n), f"{ce_n}.{sub_tag}.V")
            _wire_play_2d_member(ed, bel, bel.find_then_pin(n_s), "ClickSound", "0.65", "1.12", f"{ce_n}.{sub_tag}.Clk", ctx)

    _wire_nav_move("MoveNavUp", -1)
    _wire_nav_move("MoveNavDown", +1)

    # 8) ConfirmPauseAction
    n_bc1 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(ce["ConfirmPauseAction"]), bel.find_execute_pin(n_bc1), "Conf.BrP")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsPaused")), bel.find_condition_pin(n_bc1), "Conf.IP")
    n_eqp1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PausePage")), bel.find_input_pin(n_eqp1, "A"), "Conf.Pg1")
    ctx._bp_set_pin(n_eqp1, "B", "1")
    n_bcp = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bc1), bel.find_execute_pin(n_bcp), "Conf.BrPg")
    ctx._bp_wire(bel.find_result_pin(n_eqp1), bel.find_condition_pin(n_bcp), "Conf.Pg1C")

    # Page 1: 0=Resume, 1=Restart 1F, 2=Settings, 3=MainMenu, 4=Quit
    idx_p = bel.find_result_pin(ed.add_get_member_variable_node("PauseSelectedIndex"))
    cur_c = [bel.find_then_pin(n_bcp)]
    for item_id in range(5):
        n_eq = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(idx_p, bel.find_input_pin(n_eq, "A"), f"Conf.I{item_id}")
        ctx._bp_set_pin(n_eq, "B", str(item_id))
        n_b = ed.add_branch_node()
        ctx._bp_wire_all(cur_c, bel.find_execute_pin(n_b), f"Conf.Br{item_id}")
        ctx._bp_wire(bel.find_result_pin(n_eq), bel.find_condition_pin(n_b), f"Conf.C{item_id}")
        cur_c = [bel.find_else_pin(n_b)]
        act_in = bel.find_then_pin(n_b)
        if item_id == 0:
            _call_pc("ResumeGame", act_in, "Conf0")
        elif item_id == 1:
            # Instant in-place floor retry (avoids 15s+ map unload/reload); fallback to GotoLoading if no pawn!
            p_c1_res = _call_pc("ResumeGame", act_in, "Conf1.Res")
            n_c1_gp = ed.add_call_function_node("/Script/Engine.Controller.K2_GetPawn")
            n_c1_cp = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 0))
            ctx._bp_wire(p_c1_res, bel.find_execute_pin(n_c1_cp), "Conf1.CastP")
            ctx._bp_wire(bel.find_result_pin(n_c1_gp), bel.find_input_pin(n_c1_cp, "Object"), "Conf1.PObj")
            n_c1_rt = ed.add_call_function_node(f"{pawn_cls_path}.RetryCurrentFloorInPlace")
            ctx._bp_wire(bel.find_then_pin(n_c1_cp), bel.find_execute_pin(n_c1_rt), "Conf1.RetryInPlace")
            ctx._bp_wire(ctx._bp_cast_obj_pin(n_c1_cp), bel.find_self_pin(n_c1_rt), "Conf1.RetrySelf")
            _tg, _fg, _as_g = _wire_cast_gi(eg, ed, bel, gi_cls_path, bel.find_output_pin(n_c1_cp, "CastFailed"), "Conf1.GI", ctx)
            n_is_tut = ed.add_get_member_variable_node("bStartInTutorialMode", gi_cls_path)
            ctx._bp_wire(_as_g, bel.find_self_pin(n_is_tut), "Conf1.TutSelf")
            n_br_tut = ed.add_branch_node()
            ctx._bp_wire(_tg, bel.find_execute_pin(n_br_tut), "Conf1.BrTut")
            ctx._bp_wire(bel.find_result_pin(n_is_tut), bel.find_condition_pin(n_br_tut), "Conf1.TutCond")
            wire_goto_loading(ed, bel, bel.find_then_pin(n_br_tut), "L_6F_Prologue", "Conf1.6F", ctx, gi_cls_path, _as_g)
            wire_goto_loading(ed, bel, bel.find_else_pin(n_br_tut), "L_1F_PTDemo", "Conf1.1F", ctx, gi_cls_path, _as_g)
            n_o_fb = ed.add_call_function_node("/Script/Engine.GameplayStatics.OpenLevel")
            ctx._bp_wire(_fg, bel.find_execute_pin(n_o_fb), "Conf1.OpenNoGI")
            ctx._bp_set_pin(n_o_fb, "LevelName", "L_1F_PTDemo")
            ctx._bp_set_pin(n_o_fb, "bAbsolute", "true")
        elif item_id == 2:
            n_p2 = ed.add_set_member_variable_node("PausePage")
            n_s0 = ed.add_set_member_variable_node("SettingsSelectedIndex")
            ctx._bp_wire(act_in, bel.find_execute_pin(n_p2), "Conf2.Pg2")
            ctx._bp_set_pin(n_p2, "PausePage", "2")
            ctx._bp_wire(bel.find_then_pin(n_p2), bel.find_execute_pin(n_s0), "Conf2.S0")
            ctx._bp_set_pin(n_s0, "SettingsSelectedIndex", "0")
            _wire_play_2d_member(ed, bel, bel.find_then_pin(n_s0), "ConfirmSound", "0.80", "1.0", "Conf2.Snd", ctx)
        elif item_id == 3:
            c3_pop = _wire_pause_duck(act_in, False, "Conf3.PopDuck")
            n_ggi3 = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetGameInstance")
            n_cgi3 = bel.create_node_from_reference(eg, f"cast {gi_cls_path}", unreal.Vector2D(0, 0))
            ctx._bp_wire_all(c3_pop, bel.find_execute_pin(n_cgi3), "Conf3GI.Cast")
            ctx._bp_wire(bel.find_result_pin(n_ggi3), bel.find_input_pin(n_cgi3, "Object"), "Conf3GI.Obj")
            n_rm = ed.add_call_function_node(f"{gi_cls_path}.ReturnToTapeDesk")
            ctx._bp_wire(bel.find_then_pin(n_cgi3), bel.find_execute_pin(n_rm), "Conf3.Ret")
            ctx._bp_wire(ctx._bp_cast_obj_pin(n_cgi3), bel.find_self_pin(n_rm), "Conf3.GISelf")
        elif item_id == 4:
            n_q = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.QuitGame")
            ctx._bp_wire(act_in, bel.find_execute_pin(n_q), "Conf4.Quit")
            ctx._bp_set_pin(n_q, "bIgnorePlatformRestrictions", "false")

    # Page 2 (Settings): Row 6 = Save & Back; Rows 0..5 = AdjustRight (cycles/toggles!)
    sidx_p = bel.find_result_pin(ed.add_get_member_variable_node("SettingsSelectedIndex"))
    n_eq5 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
    ctx._bp_wire(sidx_p, bel.find_input_pin(n_eq5, "A"), "ConfS.EqSave")
    ctx._bp_set_pin(n_eq5, "B", str(SET_SAVE_ROW_IDX))
    n_bs5 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bcp), bel.find_execute_pin(n_bs5), "ConfS.BrSave")
    ctx._bp_wire(bel.find_result_pin(n_eq5), bel.find_condition_pin(n_bs5), "ConfS.CSave")
    n_pb1 = ed.add_set_member_variable_node("PausePage")
    ctx._bp_wire(bel.find_then_pin(n_bs5), bel.find_execute_pin(n_pb1), "ConfS.Back")
    ctx._bp_set_pin(n_pb1, "PausePage", "1")
    p_syc = _call_pc("SyncPawnSettings", bel.find_then_pin(n_pb1), "ConfS")
    _wire_play_2d_member(ed, bel, p_syc, "ConfirmSound", "0.85", "1.0", "ConfS.Snd", ctx)
    _call_pc("AdjustSettingRight", bel.find_else_pin(n_bs5), "ConfS.Adj")

    # 8b) SkipTutorialAction: if Pawn.bTutorialActive -> Pawn.SkipTutorial() (+ ResumeGame if paused!)
    n_sgp = ed.add_call_function_node("/Script/Engine.Controller.K2_GetPawn")
    n_scp = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(bel.find_then_pin(ce["SkipTutorialAction"]), bel.find_execute_pin(n_scp), "SkT.CastP")
    ctx._bp_wire(bel.find_result_pin(n_sgp), bel.find_input_pin(n_scp, "Object"), "SkT.PObj")
    as_sp = ctx._bp_cast_obj_pin(n_scp)
    n_sgta = ed.add_get_member_variable_node("bTutorialActive", pawn_cls_path)
    ctx._bp_wire(as_sp, bel.find_self_pin(n_sgta), "SkT.GTA")
    n_bsta = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_scp), bel.find_execute_pin(n_bsta), "SkT.BrTA")
    ctx._bp_wire(bel.find_result_pin(n_sgta), bel.find_condition_pin(n_bsta), "SkT.CTA")
    n_call_sk = ed.add_call_function_node(f"{pawn_cls_path}.SkipTutorial")
    ctx._bp_wire(bel.find_then_pin(n_bsta), bel.find_execute_pin(n_call_sk), "SkT.Call")
    ctx._bp_wire(as_sp, bel.find_self_pin(n_call_sk), "SkT.CallP")
    n_bsip = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_call_sk), bel.find_execute_pin(n_bsip), "SkT.BrP")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsPaused")), bel.find_condition_pin(n_bsip), "SkT.CP")
    _call_pc("ResumeGame", bel.find_then_pin(n_bsip), "SkT.Res")

    # 9) Key bindings (ALL execute_when_paused=True; nav keys consume_input=False so Pawn WASD works unpaused!)
    # [K] Skip Tutorial anytime (paused or unpaused!)
    kn_k = bel.create_entry_point(eg, "entry Key|K", unreal.Vector2D(0, 0))
    _set_input_key_flags(kn_k, execute_when_paused=True, consume_input=False)
    _call_pc("SkipTutorialAction", bel.find_output_pin(kn_k, "Pressed"), "entry Key|K")
    # [P] always toggles Pause; [Esc] closes Note/Meter/Clipboard when unpaused, else toggles Pause!
    kn_p = bel.create_entry_point(eg, "entry Key|P", unreal.Vector2D(0, 0))
    _set_input_key_flags(kn_p, execute_when_paused=True, consume_input=True)
    _call_pc("TogglePause", bel.find_output_pin(kn_p, "Pressed"), "entry Key|P")

    kn_esc = bel.create_entry_point(eg, "entry Key|Escape", unreal.Vector2D(0, 0))
    _set_input_key_flags(kn_esc, execute_when_paused=True, consume_input=True)
    n_esc_bp = ed.add_branch_node()
    ctx._bp_wire(bel.find_output_pin(kn_esc, "Pressed"), bel.find_execute_pin(n_esc_bp), "Esc.BrP")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsPaused")), bel.find_condition_pin(n_esc_bp), "Esc.IP")
    _call_pc("TogglePause", bel.find_then_pin(n_esc_bp), "Esc.Unp")
    # Unpaused Esc: check if Pawn has Note/Meter/Rules open -> close overlay cleanly; else TogglePause
    n_egp = ed.add_call_function_node("/Script/Engine.Controller.K2_GetPawn")
    n_ecp = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(bel.find_else_pin(n_esc_bp), bel.find_execute_pin(n_ecp), "Esc.CastP")
    ctx._bp_wire(bel.find_result_pin(n_egp), bel.find_input_pin(n_ecp, "Object"), "Esc.PObj")
    as_ep = ctx._bp_cast_obj_pin(n_ecp)
    n_eg_n = ed.add_get_member_variable_node("bInspectingNote", pawn_cls_path)
    n_eg_m = ed.add_get_member_variable_node("bInspectingMeter", pawn_cls_path)
    n_eg_r = ed.add_get_member_variable_node("bShowRules", pawn_cls_path)
    n_eg_k = ed.add_get_member_variable_node("bInspectingKey", pawn_cls_path)
    for n_eg in (n_eg_n, n_eg_m, n_eg_r, n_eg_k):
        ctx._bp_wire(as_ep, bel.find_self_pin(n_eg), "Esc.P")
    n_eo1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanOR")
    n_eo2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanOR")
    ctx._bp_wire(bel.find_result_pin(n_eg_n), bel.find_input_pin(n_eo1, "A"), "Esc.O1A")
    ctx._bp_wire(bel.find_result_pin(n_eg_m), bel.find_input_pin(n_eo1, "B"), "Esc.O1B")
    ctx._bp_wire(bel.find_result_pin(n_eo1), bel.find_input_pin(n_eo2, "A"), "Esc.O2A")
    ctx._bp_wire(bel.find_result_pin(n_eg_r), bel.find_input_pin(n_eo2, "B"), "Esc.O2B")
    n_ebov = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_ecp), bel.find_execute_pin(n_ebov), "Esc.BrOv")
    n_eo3 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanOR")
    ctx._bp_wire(bel.find_result_pin(n_eo2), bel.find_input_pin(n_eo3, "A"), "Esc.O3A")
    ctx._bp_wire(bel.find_result_pin(n_eg_k), bel.find_input_pin(n_eo3, "B"), "Esc.O3B")
    ctx._bp_wire(bel.find_result_pin(n_eo3), bel.find_condition_pin(n_ebov), "Esc.OvC")
    n_es_n = ed.add_set_member_variable_node("bInspectingNote", pawn_cls_path)
    n_es_m = ed.add_set_member_variable_node("bInspectingMeter", pawn_cls_path)
    n_es_r = ed.add_set_member_variable_node("bShowRules", pawn_cls_path)
    n_es_k = ed.add_set_member_variable_node("bInspectingKey", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_ebov), bel.find_execute_pin(n_es_k), "Esc.ClrK")
    ctx._bp_wire(as_ep, bel.find_self_pin(n_es_k), "Esc.PK")
    ctx._bp_set_pin(n_es_k, "bInspectingKey", "false")
    ctx._bp_wire(bel.find_then_pin(n_es_k), bel.find_execute_pin(n_es_n), "Esc.ClrN")
    ctx._bp_wire(as_ep, bel.find_self_pin(n_es_n), "Esc.PN")
    ctx._bp_set_pin(n_es_n, "bInspectingNote", "false")
    ctx._bp_wire(bel.find_then_pin(n_es_n), bel.find_execute_pin(n_es_m), "Esc.ClrM")
    ctx._bp_wire(as_ep, bel.find_self_pin(n_es_m), "Esc.PM")
    ctx._bp_set_pin(n_es_m, "bInspectingMeter", "false")
    ctx._bp_wire(bel.find_then_pin(n_es_m), bel.find_execute_pin(n_es_r), "Esc.ClrR")
    ctx._bp_wire(as_ep, bel.find_self_pin(n_es_r), "Esc.PR")
    ctx._bp_set_pin(n_es_r, "bShowRules", "false")
    _wire_play_2d_member(ed, bel, bel.find_then_pin(n_es_r), "ClickSound", "0.65", "0.94", "Esc.Clk", ctx)
    n_ep_call = ed.add_call_function_node(f"{pc_cls_path}.TogglePause")
    ctx._bp_wire_all([bel.find_else_pin(n_ebov), bel.find_output_pin(n_ecp, "CastFailed")], bel.find_execute_pin(n_ep_call), "Esc.Pause")

    # [F2] Live toggle Millennium Dream CCD 1999 Camera Filter vs Native Lumen Realism (works paused OR unpaused!)
    kn_f2 = bel.create_entry_point(eg, "entry Key|F2", unreal.Vector2D(0, 0))
    _set_input_key_flags(kn_f2, execute_when_paused=True, consume_input=True)
    t_f2g, _f_f2g, as_f2g = _wire_cast_gi(eg, ed, bel, gi_cls_path, bel.find_output_pin(kn_f2, "Pressed"), "PF2.GI", ctx)
    n_f2_tog = ed.add_call_function_node(f"{gi_cls_path}.ToggleRetro540p")
    ctx._bp_wire(t_f2g, bel.find_execute_pin(n_f2_tog), "PF2.Tog")
    ctx._bp_wire(as_f2g, bel.find_self_pin(n_f2_tog), "PF2.GISelf")
    p_f2_sy = _call_pc("SyncPawnSettings", bel.find_then_pin(n_f2_tog), "PF2.Sync")
    _wire_play_2d_member(ed, bel, p_f2_sy, "ClickSound", "0.75", "1.18", "PF2.Clk", ctx)

    # [C] Millennium Dream Camera Snapshot: real PNG photo + authentic shutter SFX + Pawn shutter flash & toast!
    kn_cam = bel.create_entry_point(eg, "entry Key|C", unreal.Vector2D(0, 0))
    _set_input_key_flags(kn_cam, execute_when_paused=False, consume_input=False)
    n_cam_b = ed.add_branch_node()
    ctx._bp_wire(bel.find_output_pin(kn_cam, "Pressed"), bel.find_execute_pin(n_cam_b), "PCam.Br")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsPaused")), bel.find_condition_pin(n_cam_b), "PCam.Cnd")
    n_cam_cmd = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.ExecuteConsoleCommand")
    ctx._bp_wire(bel.find_else_pin(n_cam_b), bel.find_execute_pin(n_cam_cmd), "PCam.Shot")
    ctx._bp_set_pin(n_cam_cmd, "Command", "Shot")
    p_cam_snd = _wire_play_2d_member(ed, bel, bel.find_then_pin(n_cam_cmd), "CameraShutterSound", "0.92", "1.0", "PCam.Shutter", ctx)
    n_cam_gp = ed.add_call_function_node("/Script/Engine.Controller.K2_GetPawn")
    n_cam_cp = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(p_cam_snd, bel.find_execute_pin(n_cam_cp), "PCam.CastP")
    ctx._bp_wire(bel.find_result_pin(n_cam_gp), bel.find_input_pin(n_cam_cp, "Object"), "PCam.PObj")
    n_cam_fb = ed.add_call_function_node(f"{pawn_cls_path}.TriggerPhotoFeedback")
    ctx._bp_wire(bel.find_then_pin(n_cam_cp), bel.find_execute_pin(n_cam_fb), "PCam.TriggerFB")
    ctx._bp_wire(ctx._bp_cast_obj_pin(n_cam_cp), bel.find_self_pin(n_cam_fb), "PCam.FBSelf")

    for key_id, ev_n in (
        ("entry Key|W", "MoveNavUp"),
        ("entry Key|Up", "MoveNavUp"),
        ("entry Key|S", "MoveNavDown"),
        ("entry Key|Down", "MoveNavDown"),
        ("entry Key|Enter", "ConfirmPauseAction"),
        ("entry Key|SpaceBar", "ConfirmPauseAction"),
    ):
        kn = bel.create_entry_point(eg, key_id, unreal.Vector2D(0, 0))
        _set_input_key_flags(kn, execute_when_paused=True, consume_input=False)
        _call_pc(ev_n, bel.find_output_pin(kn, "Pressed"), key_id)

    for key_id, ev_n in (
        ("entry Key|A", "AdjustSettingLeft"),
        ("entry Key|Left", "AdjustSettingLeft"),
        ("entry Key|D", "AdjustSettingRight"),
        ("entry Key|Right", "AdjustSettingRight"),
    ):
        kn = bel.create_entry_point(eg, key_id, unreal.Vector2D(0, 0))
        _set_input_key_flags(kn, execute_when_paused=True, consume_input=False)
        n_b1 = ed.add_branch_node()
        n_eq2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        n_and = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PausePage")), bel.find_input_pin(n_eq2, "A"), f"{key_id}.Pg2")
        ctx._bp_set_pin(n_eq2, "B", "2")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsPaused")), bel.find_input_pin(n_and, "A"), f"{key_id}.IP")
        ctx._bp_wire(bel.find_result_pin(n_eq2), bel.find_input_pin(n_and, "B"), f"{key_id}.C2")
        ctx._bp_wire(bel.find_output_pin(kn, "Pressed"), bel.find_execute_pin(n_b1), f"{key_id}.Br")
        ctx._bp_wire(bel.find_result_pin(n_and), bel.find_condition_pin(n_b1), f"{key_id}.Cond")
        _call_pc(ev_n, bel.find_then_pin(n_b1), key_id)

    # RightMouseButton: back from Settings (PausePage==2) to Pause Main (PausePage==1)
    kn_rmb = bel.create_entry_point(eg, "entry Key|RightMouseButton", unreal.Vector2D(0, 0))
    _set_input_key_flags(kn_rmb, execute_when_paused=True, consume_input=False)
    n_rmb_eq = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
    n_rmb_and = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
    n_rmb_br = ed.add_branch_node()
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PausePage")), bel.find_input_pin(n_rmb_eq, "A"), "PRMB.Pg")
    ctx._bp_set_pin(n_rmb_eq, "B", "2")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsPaused")), bel.find_input_pin(n_rmb_and, "A"), "PRMB.IP")
    ctx._bp_wire(bel.find_result_pin(n_rmb_eq), bel.find_input_pin(n_rmb_and, "B"), "PRMB.C2")
    ctx._bp_wire(bel.find_output_pin(kn_rmb, "Pressed"), bel.find_execute_pin(n_rmb_br), "PRMB.Br")
    ctx._bp_wire(bel.find_result_pin(n_rmb_and), bel.find_condition_pin(n_rmb_br), "PRMB.Cond")
    n_rmb_s = ed.add_set_member_variable_node("PausePage")
    ctx._bp_wire(bel.find_then_pin(n_rmb_br), bel.find_execute_pin(n_rmb_s), "PRMB.Set1")
    ctx._bp_set_pin(n_rmb_s, "PausePage", "1")
    _wire_play_2d_member(ed, bel, _call_pc("SyncPawnSettings", bel.find_then_pin(n_rmb_s), "PRMB"), "ClickSound", "0.70", "0.95", "PRMB.Clk", ctx)

    # 10) LeftMouseButton Hit-Testing (resolution-independent normalized coords!)
    kn_lmb = bel.create_entry_point(eg, "entry Key|LeftMouseButton", unreal.Vector2D(0, 0))
    _set_input_key_flags(kn_lmb, execute_when_paused=True, consume_input=False)
    m_valid, nx_p, ny_p = _add_norm_mouse_nodes(ed, bel, "PLMB", ctx)
    n_lmb_and = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
    n_lmb_br = ed.add_branch_node()
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsPaused")), bel.find_input_pin(n_lmb_and, "A"), "PLMB.IP")
    ctx._bp_wire(m_valid, bel.find_input_pin(n_lmb_and, "B"), "PLMB.MV")
    ctx._bp_wire(bel.find_output_pin(kn_lmb, "Pressed"), bel.find_execute_pin(n_lmb_br), "PLMB.Br")
    ctx._bp_wire(bel.find_result_pin(n_lmb_and), bel.find_condition_pin(n_lmb_br), "PLMB.C")

    n_lmb_eq1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PausePage")), bel.find_input_pin(n_lmb_eq1, "A"), "PLMB.Pg1")
    ctx._bp_set_pin(n_lmb_eq1, "B", "1")
    n_lmb_pg = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_lmb_br), bel.find_execute_pin(n_lmb_pg), "PLMB.BrPg")
    ctx._bp_wire(bel.find_result_pin(n_lmb_eq1), bel.find_condition_pin(n_lmb_pg), "PLMB.Pg1C")

    # Page 1 buttons (0..4)
    cur_l = [bel.find_then_pin(n_lmb_pg)]
    for i in range(5):
        y0 = PAUSE_BTN_Y0 + i * PAUSE_BTN_STEP
        cond = _add_in_rect(ed, bel, nx_p, ny_p, PAUSE_BTN_X0, PAUSE_BTN_X1, y0, y0 + PAUSE_BTN_H, f"PLMB.B{i}", ctx)
        nb = ed.add_branch_node()
        ctx._bp_wire_all(cur_l, bel.find_execute_pin(nb), f"PLMB.BrB{i}")
        ctx._bp_wire(cond, bel.find_condition_pin(nb), f"PLMB.CB{i}")
        ns = ed.add_set_member_variable_node("PauseSelectedIndex")
        ctx._bp_wire(bel.find_then_pin(nb), bel.find_execute_pin(ns), f"PLMB.SB{i}")
        ctx._bp_set_pin(ns, "PauseSelectedIndex", str(i))
        _call_pc("ConfirmPauseAction", bel.find_then_pin(ns), f"PLMB.Act{i}")
        cur_l = [bel.find_else_pin(nb)]

    # Page 1 conditional bottom strip: Skip Tutorial (only active when Pawn.bTutorialActive)
    cond_sk = _add_in_rect(
        ed, bel, nx_p, ny_p,
        PAUSE_SKIP_TUT_X0, PAUSE_SKIP_TUT_X1, PAUSE_SKIP_TUT_Y0, PAUSE_SKIP_TUT_Y0 + PAUSE_SKIP_TUT_H,
        "PLMB.SkipTut", ctx,
    )
    nb_sk = ed.add_branch_node()
    ctx._bp_wire_all(cur_l, bel.find_execute_pin(nb_sk), "PLMB.BrSkipTut")
    ctx._bp_wire(cond_sk, bel.find_condition_pin(nb_sk), "PLMB.CSkipTut")
    _call_pc("SkipTutorialAction", bel.find_then_pin(nb_sk), "PLMB.ActSkipTut")

    # Page 2 settings rows (0..6)
    cur_s = [bel.find_else_pin(n_lmb_pg)]
    for r in range(SET_ROW_COUNT):
        y0 = SET_ROW_Y0 + r * SET_ROW_STEP
        cond = _add_in_rect(ed, bel, nx_p, ny_p, SET_ROW_X0, SET_ROW_X1, y0, y0 + SET_ROW_H, f"PLMB.S{r}", ctx)
        nb = ed.add_branch_node()
        ctx._bp_wire_all(cur_s, bel.find_execute_pin(nb), f"PLMB.BrS{r}")
        ctx._bp_wire(cond, bel.find_condition_pin(nb), f"PLMB.CS{r}")
        ns = ed.add_set_member_variable_node("SettingsSelectedIndex")
        ctx._bp_wire(bel.find_then_pin(nb), bel.find_execute_pin(ns), f"PLMB.SS{r}")
        ctx._bp_set_pin(ns, "SettingsSelectedIndex", str(r))
        if r == SET_SAVE_ROW_IDX:
            _call_pc("ConfirmPauseAction", bel.find_then_pin(ns), "PLMB.SaveBack")
        else:
            c_left = _add_in_range(ed, bel, nx_p, SET_LEFT_X0, SET_MID_X, f"PLMB.SL{r}", ctx)
            nbl = ed.add_branch_node()
            ctx._bp_wire(bel.find_then_pin(ns), bel.find_execute_pin(nbl), f"PLMB.BrSL{r}")
            ctx._bp_wire(c_left, bel.find_condition_pin(nbl), f"PLMB.CSL{r}")
            _call_pc("AdjustSettingLeft", bel.find_then_pin(nbl), f"PLMB.L{r}")
            _call_pc("AdjustSettingRight", bel.find_else_pin(nbl), f"PLMB.R{r}")
        cur_s = [bel.find_else_pin(nb)]

    # 11) ReceiveTick: Hover highlighting only when mouse actually moves!
    n_tick = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
    tm_v, tnx, tny = _add_norm_mouse_nodes(ed, bel, "PTick", ctx)
    n_tk_and = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
    n_tk_br = ed.add_branch_node()
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsPaused")), bel.find_input_pin(n_tk_and, "A"), "PTk.IP")
    ctx._bp_wire(tm_v, bel.find_input_pin(n_tk_and, "B"), "PTk.MV")
    ctx._bp_wire(bel.find_then_pin(n_tick), bel.find_execute_pin(n_tk_br), "PTk.Br")
    ctx._bp_wire(bel.find_result_pin(n_tk_and), bel.find_condition_pin(n_tk_br), "PTk.C")

    dx_a = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Abs")
    dy_a = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Abs")
    ctx._bp_wire(_add_sub(ed, bel, tnx, bel.find_result_pin(ed.add_get_member_variable_node("PrevMouseNormX")), "PTk.DX", ctx), bel.find_input_pin(dx_a, "A"), "PTk.AX")
    ctx._bp_wire(_add_sub(ed, bel, tny, bel.find_result_pin(ed.add_get_member_variable_node("PrevMouseNormY")), "PTk.DY", ctx), bel.find_input_pin(dy_a, "A"), "PTk.AY")
    dsum = _add_add(ed, bel, bel.find_result_pin(dx_a), bel.find_result_pin(dy_a), "PTk.Sum", ctx)
    n_mv = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Greater_DoubleDouble")
    ctx._bp_wire(dsum, bel.find_input_pin(n_mv, "A"), "PTk.Mv")
    ctx._bp_set_pin(n_mv, "B", "0.002")
    n_bmv = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_tk_br), bel.find_execute_pin(n_bmv), "PTk.BrMv")
    ctx._bp_wire(bel.find_result_pin(n_mv), bel.find_condition_pin(n_bmv), "PTk.MvC")

    n_spx = ed.add_set_member_variable_node("PrevMouseNormX")
    n_spy = ed.add_set_member_variable_node("PrevMouseNormY")
    ctx._bp_wire(bel.find_then_pin(n_bmv), bel.find_execute_pin(n_spx), "PTk.SPX")
    ctx._bp_wire(tnx, bel.find_input_pin(n_spx, "PrevMouseNormX"), "PTk.NX")
    ctx._bp_wire(bel.find_then_pin(n_spx), bel.find_execute_pin(n_spy), "PTk.SPY")
    ctx._bp_wire(tny, bel.find_input_pin(n_spy, "PrevMouseNormY"), "PTk.NY")

    # First mouse movement after pausing only arms hover; later movements drive the highlight.
    n_garm = ed.add_get_member_variable_node("bPauseHoverArmed")
    n_barm = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_spy), bel.find_execute_pin(n_barm), "PTk.BrArm")
    ctx._bp_wire(bel.find_result_pin(n_garm), bel.find_condition_pin(n_barm), "PTk.ArmC")
    n_sarm = ed.add_set_member_variable_node("bPauseHoverArmed")
    ctx._bp_wire(bel.find_else_pin(n_barm), bel.find_execute_pin(n_sarm), "PTk.ArmOn")
    ctx._bp_set_pin(n_sarm, "bPauseHoverArmed", "true")

    n_teq1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PausePage")), bel.find_input_pin(n_teq1, "A"), "PTk.Pg1")
    ctx._bp_set_pin(n_teq1, "B", "1")
    n_tpg = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_barm), bel.find_execute_pin(n_tpg), "PTk.BrPg")
    ctx._bp_wire(bel.find_result_pin(n_teq1), bel.find_condition_pin(n_tpg), "PTk.Pg1C")

    cur_h1 = [bel.find_then_pin(n_tpg)]
    for i in range(5):
        y0 = PAUSE_BTN_Y0 + i * PAUSE_BTN_STEP
        cond = _add_in_rect(ed, bel, tnx, tny, PAUSE_BTN_X0, PAUSE_BTN_X1, y0, y0 + PAUSE_BTN_H, f"PHov.B{i}", ctx)
        nb = ed.add_branch_node()
        ctx._bp_wire_all(cur_h1, bel.find_execute_pin(nb), f"PHov.Br{i}")
        ctx._bp_wire(cond, bel.find_condition_pin(nb), f"PHov.C{i}")
        ns = ed.add_set_member_variable_node("PauseSelectedIndex")
        ctx._bp_wire(bel.find_then_pin(nb), bel.find_execute_pin(ns), f"PHov.S{i}")
        ctx._bp_set_pin(ns, "PauseSelectedIndex", str(i))
        cur_h1 = [bel.find_else_pin(nb)]

    cur_h2 = [bel.find_else_pin(n_tpg)]
    for r in range(SET_ROW_COUNT):
        y0 = SET_ROW_Y0 + r * SET_ROW_STEP
        cond = _add_in_rect(ed, bel, tnx, tny, SET_ROW_X0, SET_ROW_X1, y0, y0 + SET_ROW_H, f"PHov.S{r}", ctx)
        nb = ed.add_branch_node()
        ctx._bp_wire_all(cur_h2, bel.find_execute_pin(nb), f"PHov.BrS{r}")
        ctx._bp_wire(cond, bel.find_condition_pin(nb), f"PHov.CS{r}")
        ns = ed.add_set_member_variable_node("SettingsSelectedIndex")
        ctx._bp_wire(bel.find_then_pin(nb), bel.find_execute_pin(ns), f"PHov.SS{r}")
        ctx._bp_set_pin(ns, "SettingsSelectedIndex", str(r))
        cur_h2 = [bel.find_else_pin(nb)]

    ctx._bp_assert_clean_compile(pc_bp, "PC_PTGameController")
    ctx.asset_save_loaded(pc_bp, only_if_is_dirty=False)
    return pc_bp


# ---------------------------------------------------------------------------
# 5. In-Game HUD Pause + FPS Overlay Helper (wired into BP_PTHorrorHUD)
# ---------------------------------------------------------------------------
def wire_ingame_hud_fps_and_pause(
    ctx: Any,
    heg: Any,
    hed: Any,
    bel: Any,
    in_execs: List[Any],
    as_hp: Any,
    fx_pin: Any,
    fy_pin: Any,
    pawn_cls_path: str,
    pc_cls_path: str,
    gi_cls_path: str,
    sg_cls_path: str,
) -> List[Any]:
    """Append top-right FPS readout (when ShowFPS) + Pause Menu & Settings overlay onto BP_PTHorrorHUD."""
    # A) Top-right FPS readout when Pawn.bShowFPS == True
    n_gfps = hed.add_get_member_variable_node("bShowFPS", pawn_cls_path)
    ctx._bp_wire(as_hp, bel.find_self_pin(n_gfps), "HUD.FPS.B")
    n_bfps = hed.add_branch_node()
    ctx._bp_wire_all(in_execs, bel.find_execute_pin(n_bfps), "HUD.FPS.Br")
    ctx._bp_wire(bel.find_result_pin(n_gfps), bel.find_condition_pin(n_bfps), "HUD.FPS.C")

    n_sfps = hed.add_get_member_variable_node("SmoothedFPS", pawn_cls_path)
    ctx._bp_wire(as_hp, bel.find_self_pin(n_sfps), "HUD.FPS.V")
    n_rnd = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Round")
    n_i2s = hed.add_call_function_node("/Script/Engine.KismetStringLibrary.Conv_IntToString")
    n_cat = hed.add_call_function_node("/Script/Engine.KismetStringLibrary.Concat_StrStr")
    n_dt = hed.add_call_function_node("/Script/Engine.HUD.DrawText")
    ctx._bp_wire(bel.find_result_pin(n_sfps), bel.find_input_pin(n_rnd, "A"), "FPS.Rnd")
    ctx._bp_wire(bel.find_result_pin(n_rnd), bel.find_input_pin(n_i2s, "InInt"), "FPS.I2S")
    ctx._bp_set_pin(n_cat, "A", "FPS: ")
    ctx._bp_wire(bel.find_result_pin(n_i2s), bel.find_input_pin(n_cat, "B"), "FPS.Cat")
    ctx._bp_wire(bel.find_then_pin(n_bfps), bel.find_execute_pin(n_dt), "FPS.Draw")
    ctx._bp_wire(bel.find_result_pin(n_cat), bel.find_input_pin(n_dt, "Text"), "FPS.Txt")
    ctx._bp_set_pin(n_dt, "TextColor", "(R=0.88,G=0.82,B=0.64,A=0.88)")
    ctx._bp_wire(_add_mul(hed, bel, fx_pin, "0.905", "FPS.X", ctx), bel.find_input_pin(n_dt, "ScreenX"), "FPS.SX")
    ctx._bp_wire(_add_mul(hed, bel, fy_pin, "0.189", "FPS.Y", ctx), bel.find_input_pin(n_dt, "ScreenY"), "FPS.SY")
    ctx._bp_wire(_add_mul(hed, bel, fy_pin, "0.001875", "FPS.Sc", ctx), bel.find_input_pin(n_dt, "Scale"), "FPS.Scale")
    after_fps = [bel.find_then_pin(n_dt), bel.find_else_pin(n_bfps)]

    # B) Cast Owning PlayerController -> PC_PTGameController -> check bIsPaused
    n_opc = hed.add_call_function_node("/Script/Engine.HUD.GetOwningPlayerController")
    n_cpc = bel.create_node_from_reference(heg, f"cast {pc_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire_all(after_fps, bel.find_execute_pin(n_cpc), "HUD.CastPC")
    ctx._bp_wire(bel.find_result_pin(n_opc), bel.find_input_pin(n_cpc, "Object"), "HUD.PCObj")
    as_pc = ctx._bp_cast_obj_pin(n_cpc)

    n_gip = hed.add_get_member_variable_node("bIsPaused", pc_cls_path)
    ctx._bp_wire(as_pc, bel.find_self_pin(n_gip), "HUD.PC.IP")
    n_bp = hed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_cpc), bel.find_execute_pin(n_bp), "HUD.BrP")
    ctx._bp_wire(bel.find_result_pin(n_gip), bel.find_condition_pin(n_bp), "HUD.BrPC")

    # Full-screen dim scrim
    p_scrim = _hud_draw_rect_norm(
        hed, bel, bel.find_then_pin(n_bp), fx_pin, fy_pin, 0.0, 0.0, 1.0, 1.0,
        "(R=0.003,G=0.004,B=0.003,A=0.87)", "PauseScrim", ctx,
    )

    n_gpg = hed.add_get_member_variable_node("PausePage", pc_cls_path)
    ctx._bp_wire(as_pc, bel.find_self_pin(n_gpg), "HUD.PC.Pg")
    n_eq1 = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
    ctx._bp_wire(bel.find_result_pin(n_gpg), bel.find_input_pin(n_eq1, "A"), "HUD.Pg1")
    ctx._bp_set_pin(n_eq1, "B", "1")
    n_bpg = hed.add_branch_node()
    ctx._bp_wire(p_scrim, bel.find_execute_pin(n_bpg), "Scrim->BrPg")
    ctx._bp_wire(bel.find_result_pin(n_eq1), bel.find_condition_pin(n_bpg), "Pg1->Br")

    # PausePage == 1: Pause Panel + active button highlight (0..4)
    p_pan = _hud_draw_tex_norm(
        hed, bel, bel.find_then_pin(n_bpg), "PausePanelTex", fx_pin, fy_pin,
        PAUSE_PANEL_X0, PAUSE_PANEL_Y0, PAUSE_PANEL_W, PAUSE_PANEL_H,
        "(R=1.0,G=1.0,B=1.0,A=0.98)", "PausePanel", ctx,
    )
    n_gsi = hed.add_get_member_variable_node("PauseSelectedIndex", pc_cls_path)
    ctx._bp_wire(as_pc, bel.find_self_pin(n_gsi), "HUD.PC.PI")
    pi_pin = bel.find_result_pin(n_gsi)
    cur_p = [p_pan]
    p1_outs: List[Any] = []
    for i in range(5):
        n_eq = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(pi_pin, bel.find_input_pin(n_eq, "A"), f"PHL.{i}")
        ctx._bp_set_pin(n_eq, "B", str(i))
        n_b = hed.add_branch_node()
        ctx._bp_wire_all(cur_p, bel.find_execute_pin(n_b), f"PHL.Br{i}")
        ctx._bp_wire(bel.find_result_pin(n_eq), bel.find_condition_pin(n_b), f"PHL.C{i}")
        ny = PAUSE_BTN_Y0 + i * PAUSE_BTN_STEP
        h1 = _hud_draw_rect_norm(
            hed, bel, bel.find_then_pin(n_b), fx_pin, fy_pin,
            PAUSE_BTN_X0 - 0.004, ny - 0.003, (PAUSE_BTN_X1 - PAUSE_BTN_X0) + 0.008, PAUSE_BTN_H + 0.006,
            "(R=0.86,G=0.78,B=0.60,A=0.09)", f"PHL.Bg{i}", ctx,
        )
        h2 = _hud_draw_rect_norm(
            hed, bel, h1, fx_pin, fy_pin,
            PAUSE_BTN_X0 - 0.004, ny - 0.003, 0.0025, PAUSE_BTN_H + 0.006,
            "(R=0.79,G=0.51,B=0.13,A=0.98)", f"PHL.Bar{i}", ctx,
        )
        p1_outs.append(h2)
        cur_p = [bel.find_else_pin(n_b)]
    p1_outs.extend(cur_p)

    # Conditional bottom Skip Tutorial strip inside PausePage == 1 when Pawn.bTutorialActive == True
    n_gta_p = hed.add_get_member_variable_node("bTutorialActive", pawn_cls_path)
    ctx._bp_wire(as_hp, bel.find_self_pin(n_gta_p), "PHL.TutA")
    n_bta_p = hed.add_branch_node()
    ctx._bp_wire_all(p1_outs, bel.find_execute_pin(n_bta_p), "PHL.BrTut")
    ctx._bp_wire(bel.find_result_pin(n_gta_p), bel.find_condition_pin(n_bta_p), "PHL.CTut")
    p_sk_draw = _hud_draw_tex_norm(
        hed, bel, bel.find_then_pin(n_bta_p), "PauseSkipTutTex", fx_pin, fy_pin,
        PAUSE_SKIP_TUT_X0, PAUSE_SKIP_TUT_Y0, PAUSE_SKIP_TUT_X1 - PAUSE_SKIP_TUT_X0, PAUSE_SKIP_TUT_H,
        "(R=1.0,G=1.0,B=1.0,A=0.98)", "PauseSkipTut", ctx,
    )
    p1_outs = [p_sk_draw, bel.find_else_pin(n_bta_p)]

    # PausePage == 2: Shared Settings Panel
    n_gssi = hed.add_get_member_variable_node("SettingsSelectedIndex", pc_cls_path)
    ctx._bp_wire(as_pc, bel.find_self_pin(n_gssi), "HUD.PC.SI")
    p2_outs = _wire_hud_settings_panel_draw(
        heg, hed, bel, bel.find_else_pin(n_bpg), bel.find_result_pin(n_gssi),
        fx_pin, fy_pin, gi_cls_path, sg_cls_path, "PauseSet", ctx,
    )
    return p1_outs + p2_outs + [bel.find_else_pin(n_bp), bel.find_output_pin(n_cpc, "CastFailed")]


# ---------------------------------------------------------------------------
# 6. Main Menu Blueprints: PC_MainMenu, HUD_MainMenu, GM_MainMenu
# ---------------------------------------------------------------------------
def build_main_menu_blueprints(
    ctx: Any,
    bps: Dict[str, Any],
    imported: Dict[str, Any],
    menu_texs: Dict[str, Any],
) -> Dict[str, Any]:
    """Create & compile PC_MainMenu, HUD_MainMenu, and GM_MainMenu (0 errors, 0 warnings)."""
    asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
    bel = unreal.BlueprintEditorLibrary
    bge = unreal.BlueprintGraphEditor
    audio_map = imported.get("audio", {})

    gi_cls_path = bps["game_instance"].generated_class().get_path_name()
    sg_cls_path = bps["save_game"].generated_class().get_path_name()
    out: Dict[str, Any] = {}

    # ------------------------------------------------------------------
    # PC_MainMenu
    # ------------------------------------------------------------------
    pc_fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(pc_fac, "parent_class", unreal.PlayerController)
    pc_bp = asset_tools.create_asset("PC_MainMenu", ctx.BP_DEST_DIR, unreal.Blueprint, pc_fac)
    if pc_bp is not None:
        eg = bel.find_event_graph(pc_bp)
        ed = bge.get_graph_editor(eg)
        t_int = bel.get_basic_type_by_name("int")
        t_float = bel.get_basic_type_by_name("float")
        t_sound = bel.get_object_reference_type(unreal.SoundBase)
        t_actor_cls = bel.get_class_reference_type(unreal.Actor)

        for vn, vt, vd in (
            ("MenuPage", t_int, "0"),
            ("SelectedIndex", t_int, "1"),
            ("SettingsSelectedIndex", t_int, "0"),
            ("PrevMouseNormX", t_float, "-1.0"),
            ("PrevMouseNormY", t_float, "-1.0"),
            ("MenuCameraClassRef", t_actor_cls, ""),
            ("ClickSound", t_sound, ""),
            ("ConfirmSound", t_sound, ""),
        ):
            ed.add_member_variable(vn, vt, vd)
        bel.compile_blueprint(pc_bp)

        cdo = unreal.get_default_object(pc_bp.generated_class())
        cine_cls = getattr(unreal, "CineCameraActor", unreal.CameraActor)
        ctx.safe_set_prop(cdo, "MenuCameraClassRef", cine_cls)
        if audio_map.get("SFX_Flashlight_Click") is not None:
            ctx.safe_set_prop(cdo, "ClickSound", audio_map["SFX_Flashlight_Click"])
        if audio_map.get("SFX_Sign_Check") is not None:
            ctx.safe_set_prop(cdo, "ConfirmSound", audio_map["SFX_Sign_Check"])

        ce_names = (
            "NavUp",
            "NavDown",
            "ConfirmMenu",
            "BackToMain",
            "MenuAdjustLeft",
            "MenuAdjustRight",
        )
        ce: Dict[str, Any] = {n: ed.add_custom_event_node(n) for n in ce_names}
        bel.compile_blueprint(pc_bp)
        pc_cls_path = pc_bp.generated_class().get_path_name()

        def _call_m(name: str, in_exec: Any, tag: str) -> Any:
            nc = ed.add_call_function_node(f"{pc_cls_path}.{name}")
            ctx._bp_wire(in_exec, bel.find_execute_pin(nc), f"{tag}->{name}")
            return bel.find_then_pin(nc)

        def _read_menu_flags(in_exec: Any, tag: str) -> Tuple[List[Any], Any, Any, Any]:
            """Returns (exec_pins, has_save_pin, tut_done_pin, slot0_avail_pin)."""
            t_g, f_g, as_g = _wire_cast_gi(eg, ed, bel, gi_cls_path, in_exec, f"{tag}.GI", ctx)
            n_gsd = ed.add_get_member_variable_node("SaveData", gi_cls_path)
            ctx._bp_wire(as_g, bel.find_self_pin(n_gsd), f"{tag}.SD")
            sd_p = bel.find_result_pin(n_gsd)
            n_v = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
            ctx._bp_wire(sd_p, bel.find_input_pin(n_v, "Object"), f"{tag}.V")
            v_p = bel.find_result_pin(n_v)
            n_ghs = ed.add_get_member_variable_node("HasSaveProgress", sg_cls_path)
            n_gtc = ed.add_get_member_variable_node("TutorialCompleted", sg_cls_path)
            ctx._bp_wire(sd_p, bel.find_self_pin(n_ghs), f"{tag}.HS")
            ctx._bp_wire(sd_p, bel.find_self_pin(n_gtc), f"{tag}.TC")
            n_and_hs = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
            ctx._bp_wire(v_p, bel.find_input_pin(n_and_hs, "A"), f"{tag}.HSA")
            ctx._bp_wire(bel.find_result_pin(n_ghs), bel.find_input_pin(n_and_hs, "B"), f"{tag}.HSB")
            hs_p = bel.find_result_pin(n_and_hs)
            n_and_tc = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
            ctx._bp_wire(v_p, bel.find_input_pin(n_and_tc, "A"), f"{tag}.TCA")
            ctx._bp_wire(bel.find_result_pin(n_gtc), bel.find_input_pin(n_and_tc, "B"), f"{tag}.TCB")
            tc_p = bel.find_result_pin(n_and_tc)
            n_not_tc = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
            ctx._bp_wire(tc_p, bel.find_input_pin(n_not_tc, "A"), f"{tag}.NotTC")
            n_or_s0 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanOR")
            ctx._bp_wire(bel.find_result_pin(n_not_tc), bel.find_input_pin(n_or_s0, "A"), f"{tag}.S0A")
            ctx._bp_wire(hs_p, bel.find_input_pin(n_or_s0, "B"), f"{tag}.S0B")
            return [t_g, f_g], hs_p, tc_p, bel.find_result_pin(n_or_s0)

        # 1) ReceiveBeginPlay: show cursor, GameAndUI, set ViewTarget to Menu CineCameraActor, init SelectedIndex
        n_bp = bel.create_entry_point(eg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, 0))
        n_gpc = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerController")
        ctx._bp_set_pin(n_gpc, "PlayerIndex", "0")
        pc_pin = bel.find_result_pin(n_gpc)
        n_sc = bel.create_node_from_reference(eg, "set PlayerController.bShowMouseCursor", unreal.Vector2D(0, 0))
        n_ec = bel.create_node_from_reference(eg, "set PlayerController.bEnableClickEvents", unreal.Vector2D(0, 0))
        n_em = bel.create_node_from_reference(eg, "set PlayerController.bEnableMouseOverEvents", unreal.Vector2D(0, 0))
        n_im = ed.add_call_function_node("/Script/UMG.WidgetBlueprintLibrary.SetInputMode_GameAndUIEx")
        ctx._bp_wire(bel.find_then_pin(n_bp), bel.find_execute_pin(n_sc), "MBP.SC")
        ctx._bp_wire(pc_pin, bel.find_self_pin(n_sc), "MBP.SCSelf")
        ctx._bp_set_pin(n_sc, "bShowMouseCursor", "true")
        ctx._bp_wire(bel.find_then_pin(n_sc), bel.find_execute_pin(n_ec), "MBP.EC")
        ctx._bp_wire(pc_pin, bel.find_self_pin(n_ec), "MBP.ECSelf")
        ctx._bp_set_pin(n_ec, "bEnableClickEvents", "true")
        ctx._bp_wire(bel.find_then_pin(n_ec), bel.find_execute_pin(n_em), "MBP.EM")
        ctx._bp_wire(pc_pin, bel.find_self_pin(n_em), "MBP.EMSelf")
        ctx._bp_set_pin(n_em, "bEnableMouseOverEvents", "true")
        ctx._bp_wire(bel.find_then_pin(n_em), bel.find_execute_pin(n_im), "MBP.IM")
        ctx._bp_wire(pc_pin, bel.find_input_pin(n_im, "PlayerController"), "MBP.PC")
        ctx._bp_set_pin(n_im, "bHideCursorDuringCapture", "false")
        ctx._bp_set_pin(n_im, "bFlushInput", "false")

        # Set ViewTarget to Cam_MainMenu_Hero (CineCameraActor)
        n_cam_cls = ed.add_get_member_variable_node("MenuCameraClassRef")
        n_gac = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetActorOfClass")
        n_cv = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        n_bcv = ed.add_branch_node()
        n_svt = ed.add_call_function_node("/Script/Engine.PlayerController.SetViewTargetWithBlend")
        ctx._bp_wire(bel.find_then_pin(n_im), bel.find_execute_pin(n_gac), "MBP.FindCam")
        ctx._bp_wire(bel.find_result_pin(n_cam_cls), bel.find_input_pin(n_gac, "ActorClass"), "MBP.CamCls")
        ctx._bp_wire(bel.find_then_pin(n_gac), bel.find_execute_pin(n_bcv), "MBP.BrCam")
        ctx._bp_wire(bel.find_result_pin(n_gac), bel.find_input_pin(n_cv, "Object"), "MBP.VCam")
        ctx._bp_wire(bel.find_result_pin(n_cv), bel.find_condition_pin(n_bcv), "MBP.VCamC")
        ctx._bp_wire(bel.find_then_pin(n_bcv), bel.find_execute_pin(n_svt), "MBP.SetVT")
        ctx._bp_wire(bel.find_result_pin(n_gac), bel.find_input_pin(n_svt, "NewViewTarget"), "MBP.CamVT")
        ctx._bp_set_pin(n_svt, "BlendTime", "0.0")

        # Select Slot 0 (Continue) if HasSaveProgress else Slot 1 (New), and ApplyQualityAndAudio
        n_ggi0 = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetGameInstance")
        n_cgi0 = bel.create_node_from_reference(eg, f"cast {gi_cls_path}", unreal.Vector2D(0, 0))
        ctx._bp_wire_all([bel.find_then_pin(n_svt), bel.find_else_pin(n_bcv)], bel.find_execute_pin(n_cgi0), "MBP.CastGI")
        ctx._bp_wire(bel.find_result_pin(n_ggi0), bel.find_input_pin(n_cgi0, "Object"), "MBP.GIObj")
        as_gi0 = ctx._bp_cast_obj_pin(n_cgi0)
        n_aq0 = ed.add_call_function_node(f"{gi_cls_path}.ApplyQualityAndAudio")
        ctx._bp_wire(bel.find_then_pin(n_cgi0), bel.find_execute_pin(n_aq0), "MBP.ApplyQ")
        ctx._bp_wire(as_gi0, bel.find_self_pin(n_aq0), "MBP.GISelf")

        # Select Slot 0 (Continue) if HasSaveProgress == True, else Slot 1 (New Patrol)
        n_sd0 = ed.add_get_member_variable_node("SaveData", gi_cls_path)
        ctx._bp_wire(as_gi0, bel.find_self_pin(n_sd0), "MBP.SD")
        n_v0 = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        n_hs0 = ed.add_get_member_variable_node("HasSaveProgress", sg_cls_path)
        n_and0 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
        n_bhs0 = ed.add_branch_node()
        ctx._bp_wire(bel.find_result_pin(n_sd0), bel.find_input_pin(n_v0, "Object"), "MBP.VSD")
        ctx._bp_wire(bel.find_result_pin(n_sd0), bel.find_self_pin(n_hs0), "MBP.HSD")
        ctx._bp_wire(bel.find_result_pin(n_v0), bel.find_input_pin(n_and0, "A"), "MBP.A0")
        ctx._bp_wire(bel.find_result_pin(n_hs0), bel.find_input_pin(n_and0, "B"), "MBP.B0")
        ctx._bp_wire(bel.find_then_pin(n_aq0), bel.find_execute_pin(n_bhs0), "MBP.BrHS")
        ctx._bp_wire(bel.find_result_pin(n_and0), bel.find_condition_pin(n_bhs0), "MBP.HSC")
        n_sel0 = ed.add_set_member_variable_node("SelectedIndex")
        n_sel1 = ed.add_set_member_variable_node("SelectedIndex")
        ctx._bp_wire(bel.find_then_pin(n_bhs0), bel.find_execute_pin(n_sel0), "MBP.Sel0")
        ctx._bp_set_pin(n_sel0, "SelectedIndex", "0")
        ctx._bp_wire(bel.find_else_pin(n_bhs0), bel.find_execute_pin(n_sel1), "MBP.Sel1")
        ctx._bp_set_pin(n_sel1, "SelectedIndex", "1")

        # 2) NavUp / NavDown (Page 0: cycles 0..6 when HasSave else 1..6; Settings Page 3: wraps 0..9)
        def _wire_menu_nav(ce_n: str, delta: int) -> None:
            pg_p = bel.find_result_pin(ed.add_get_member_variable_node("MenuPage"))
            n_eq0 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
            ctx._bp_wire(pg_p, bel.find_input_pin(n_eq0, "A"), f"{ce_n}.Pg0")
            ctx._bp_set_pin(n_eq0, "B", "0")
            n_b0 = ed.add_branch_node()
            ctx._bp_wire(bel.find_then_pin(ce[ce_n]), bel.find_execute_pin(n_b0), f"{ce_n}.Br0")
            ctx._bp_wire(bel.find_result_pin(n_eq0), bel.find_condition_pin(n_b0), f"{ce_n}.C0")

            # Page 0: branch on HasSaveProgress to pick (0,1,2,3,4,5,6) vs (1,2,3,4,5,6)
            ex_nh, hs_nh, _tc_nh, _s0_nh = _read_menu_flags(bel.find_then_pin(n_b0), f"{ce_n}.HS")
            n_bhs = ed.add_branch_node()
            ctx._bp_wire_all(ex_nh, bel.find_execute_pin(n_bhs), f"{ce_n}.BrHS")
            ctx._bp_wire(hs_nh, bel.find_condition_pin(n_bhs), f"{ce_n}.CHS")

            def _wire_ring_switch(in_ex: Any, ring: Tuple[int, ...], rtag: str) -> None:
                cur_n = [in_ex]
                n_len = len(ring)
                for idx_r, src in enumerate(ring):
                    dst = ring[(idx_r + delta) % n_len]
                    n_eq = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
                    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("SelectedIndex")), bel.find_input_pin(n_eq, "A"), f"{rtag}.S{src}")
                    ctx._bp_set_pin(n_eq, "B", str(src))
                    n_br = ed.add_branch_node()
                    ctx._bp_wire_all(cur_n, bel.find_execute_pin(n_br), f"{rtag}.Br{src}")
                    ctx._bp_wire(bel.find_result_pin(n_eq), bel.find_condition_pin(n_br), f"{rtag}.C{src}")
                    n_set = ed.add_set_member_variable_node("SelectedIndex")
                    ctx._bp_wire(bel.find_then_pin(n_br), bel.find_execute_pin(n_set), f"{rtag}.Set{src}")
                    ctx._bp_set_pin(n_set, "SelectedIndex", str(dst))
                    _wire_play_2d_member(ed, bel, bel.find_then_pin(n_set), "ClickSound", "0.65", "1.12", f"{rtag}.Clk{src}", ctx)
                    cur_n = [bel.find_else_pin(n_br)]
                # Fallback if SelectedIndex was out-of-ring -> snap to ring[0] (or ring[-1] on NavUp)
                n_fb = ed.add_set_member_variable_node("SelectedIndex")
                ctx._bp_wire_all(cur_n, bel.find_execute_pin(n_fb), f"{rtag}.Fb")
                ctx._bp_set_pin(n_fb, "SelectedIndex", str(ring[0] if delta > 0 else ring[-1]))
                _wire_play_2d_member(ed, bel, bel.find_then_pin(n_fb), "ClickSound", "0.65", "1.12", f"{rtag}.FbClk", ctx)

            _wire_ring_switch(bel.find_then_pin(n_bhs), (0, 1, 2, 3, 4, 5, 6), f"{ce_n}.Save")
            _wire_ring_switch(bel.find_else_pin(n_bhs), (1, 2, 3, 4, 5, 6), f"{ce_n}.New")

            # Page 3 (Settings): wrap 0..9
            n_eq3 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
            ctx._bp_wire(pg_p, bel.find_input_pin(n_eq3, "A"), f"{ce_n}.Pg3")
            ctx._bp_set_pin(n_eq3, "B", "3")
            n_b3 = ed.add_branch_node()
            ctx._bp_wire(bel.find_else_pin(n_b0), bel.find_execute_pin(n_b3), f"{ce_n}.Br3")
            ctx._bp_wire(bel.find_result_pin(n_eq3), bel.find_condition_pin(n_b3), f"{ce_n}.C3")
            n_gs = ed.add_get_member_variable_node("SettingsSelectedIndex")
            n_as = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_IntInt")
            n_ms = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Percent_IntInt")
            n_ss = ed.add_set_member_variable_node("SettingsSelectedIndex")
            ctx._bp_wire(bel.find_result_pin(n_gs), bel.find_input_pin(n_as, "A"), f"{ce_n}.SA")
            ctx._bp_set_pin(n_as, "B", str((delta + SET_ROW_COUNT) % SET_ROW_COUNT))
            ctx._bp_wire(bel.find_result_pin(n_as), bel.find_input_pin(n_ms, "A"), f"{ce_n}.SM")
            ctx._bp_set_pin(n_ms, "B", str(SET_ROW_COUNT))
            ctx._bp_wire(bel.find_then_pin(n_b3), bel.find_execute_pin(n_ss), f"{ce_n}.SS")
            ctx._bp_wire(bel.find_result_pin(n_ms), bel.find_input_pin(n_ss, "SettingsSelectedIndex"), f"{ce_n}.SV")
            _wire_play_2d_member(ed, bel, bel.find_then_pin(n_ss), "ClickSound", "0.65", "1.12", f"{ce_n}.SClk", ctx)

        _wire_menu_nav("NavUp", -1)
        _wire_menu_nav("NavDown", +1)

        # 3) BackToMain
        n_pg_gt0 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Greater_IntInt")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("MenuPage")), bel.find_input_pin(n_pg_gt0, "A"), "Back.GT0")
        ctx._bp_set_pin(n_pg_gt0, "B", "0")
        n_bbk = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(ce["BackToMain"]), bel.find_execute_pin(n_bbk), "Back.Br")
        ctx._bp_wire(bel.find_result_pin(n_pg_gt0), bel.find_condition_pin(n_bbk), "Back.C")
        n_spg0 = ed.add_set_member_variable_node("MenuPage")
        ctx._bp_wire(bel.find_then_pin(n_bbk), bel.find_execute_pin(n_spg0), "Back.Set0")
        ctx._bp_set_pin(n_spg0, "MenuPage", "0")
        _wire_play_2d_member(ed, bel, bel.find_then_pin(n_spg0), "ClickSound", "0.75", "0.92", "Back.Clk", ctx)

        # 4) MenuAdjustLeft / MenuAdjustRight (only when MenuPage == 3)
        for ce_n, d_val in (("MenuAdjustLeft", -1), ("MenuAdjustRight", +1)):
            n_eq3 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
            ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("MenuPage")), bel.find_input_pin(n_eq3, "A"), f"{ce_n}.Pg3")
            ctx._bp_set_pin(n_eq3, "B", "3")
            n_b = ed.add_branch_node()
            ctx._bp_wire(bel.find_then_pin(ce[ce_n]), bel.find_execute_pin(n_b), f"{ce_n}.Br")
            ctx._bp_wire(bel.find_result_pin(n_eq3), bel.find_condition_pin(n_b), f"{ce_n}.C")
            outs = _wire_settings_adjust_dispatch(
                eg, ed, bel, bel.find_then_pin(n_b), "SettingsSelectedIndex", d_val, gi_cls_path, ce_n, ctx
            )
            n_gs_c = ed.add_get_member_variable_node("ClickSound")
            n_pl_c = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
            ctx._bp_wire_all(outs, bel.find_execute_pin(n_pl_c), f"{ce_n}.Clk")
            ctx._bp_wire(bel.find_result_pin(n_gs_c), bel.find_input_pin(n_pl_c, "Sound"), f"{ce_n}.Snd")
            ctx._bp_set_pin(n_pl_c, "VolumeMultiplier", "0.70")
            ctx._bp_set_pin(n_pl_c, "PitchMultiplier", "1.08")

        # 5) ConfirmMenu
        pg_c = bel.find_result_pin(ed.add_get_member_variable_node("MenuPage"))
        n_ce0 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(pg_c, bel.find_input_pin(n_ce0, "A"), "MC.Pg0")
        ctx._bp_set_pin(n_ce0, "B", "0")
        n_bc0 = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(ce["ConfirmMenu"]), bel.find_execute_pin(n_bc0), "MC.Br0")
        ctx._bp_wire(bel.find_result_pin(n_ce0), bel.find_condition_pin(n_bc0), "MC.C0")

        # Page 0: 0=Continue, 1=New, 2=Controls, 3=Archive, 4=Settings, 5=Quit, 6=TAPE-00 6F Prologue
        sel_p = bel.find_result_pin(ed.add_get_member_variable_node("SelectedIndex"))
        cur_m = [bel.find_then_pin(n_bc0)]
        for sid in range(7):
            n_eq = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
            ctx._bp_wire(sel_p, bel.find_input_pin(n_eq, "A"), f"MC.S{sid}")
            ctx._bp_set_pin(n_eq, "B", str(sid))
            n_b = ed.add_branch_node()
            ctx._bp_wire_all(cur_m, bel.find_execute_pin(n_b), f"MC.BrS{sid}")
            ctx._bp_wire(bel.find_result_pin(n_eq), bel.find_condition_pin(n_b), f"MC.CS{sid}")
            cur_m = [bel.find_else_pin(n_b)]
            in_a = bel.find_then_pin(n_b)
            if sid == 0:
                p_snd = _wire_play_2d_member(ed, bel, in_a, "ConfirmSound", "0.90", "1.0", "MC0.Snd", ctx)
                t_g, _f_g, as_g = _wire_cast_gi(eg, ed, bel, gi_cls_path, p_snd, "MC0.GI", ctx)
                nc_cnt = ed.add_call_function_node(f"{gi_cls_path}.ContinuePatrol")
                ctx._bp_wire(t_g, bel.find_execute_pin(nc_cnt), "MC0.Cont")
                ctx._bp_wire(as_g, bel.find_self_pin(nc_cnt), "MC0.SelfC")
            elif sid == 1:
                p_snd = _wire_play_2d_member(ed, bel, in_a, "ConfirmSound", "0.90", "1.0", "MC1.Snd", ctx)
                t_g, _f_g, as_g = _wire_cast_gi(eg, ed, bel, gi_cls_path, p_snd, "MC1.GI", ctx)
                # Viewing the desk must never reset the current save. Only playback of 01 does that.
                nc = ed.add_call_function_node("/Script/Engine.GameplayStatics.OpenLevel")
                ctx._bp_wire(t_g, bel.find_execute_pin(nc), "MC1.Desk")
                ctx._bp_set_pin(nc, "LevelName", "L_TapeDesk")
                ctx._bp_set_pin(nc, "bAbsolute", "true")
            elif sid in (2, 3):
                target_pg = 1 if sid == 2 else 2
                ns = ed.add_set_member_variable_node("MenuPage")
                ctx._bp_wire(in_a, bel.find_execute_pin(ns), f"MC{sid}.Pg")
                ctx._bp_set_pin(ns, "MenuPage", str(target_pg))
                _wire_play_2d_member(ed, bel, bel.find_then_pin(ns), "ClickSound", "0.80", "1.04", f"MC{sid}.Snd", ctx)
            elif sid == 4:
                ns = ed.add_set_member_variable_node("MenuPage")
                ns0 = ed.add_set_member_variable_node("SettingsSelectedIndex")
                ctx._bp_wire(in_a, bel.find_execute_pin(ns), "MC4.Pg3")
                ctx._bp_set_pin(ns, "MenuPage", "3")
                ctx._bp_wire(bel.find_then_pin(ns), bel.find_execute_pin(ns0), "MC4.S0")
                ctx._bp_set_pin(ns0, "SettingsSelectedIndex", "0")
                _wire_play_2d_member(ed, bel, bel.find_then_pin(ns0), "ClickSound", "0.80", "1.04", "MC4.Snd", ctx)
            elif sid == 5:
                nq = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.QuitGame")
                ctx._bp_wire(in_a, bel.find_execute_pin(nq), "MC5.Quit")
                ctx._bp_set_pin(nq, "bIgnorePlatformRestrictions", "false")
            elif sid == 6:
                p_snd = _wire_play_2d_member(ed, bel, in_a, "ConfirmSound", "0.90", "1.0", "MC6.Snd", ctx)
                t_g, _f_g, as_g = _wire_cast_gi(eg, ed, bel, gi_cls_path, p_snd, "MC6.GI", ctx)
                nc_tut = ed.add_call_function_node(f"{gi_cls_path}.PlayPrologueTape")
                ctx._bp_wire(t_g, bel.find_execute_pin(nc_tut), "MC6.Tut")
                ctx._bp_wire(as_g, bel.find_self_pin(nc_tut), "MC6.SelfT")

        # Page != 0: if Page == 3 (Settings), row 5 -> Save & Back, rows 0..4 -> AdjustRight; else (Page 1/2) -> BackToMain
        n_ce3 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(pg_c, bel.find_input_pin(n_ce3, "A"), "MC.Pg3")
        ctx._bp_set_pin(n_ce3, "B", "3")
        n_bc3 = ed.add_branch_node()
        ctx._bp_wire(bel.find_else_pin(n_bc0), bel.find_execute_pin(n_bc3), "MC.Br3")
        ctx._bp_wire(bel.find_result_pin(n_ce3), bel.find_condition_pin(n_bc3), "MC.C3")

        n_ms5 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("SettingsSelectedIndex")), bel.find_input_pin(n_ms5, "A"), "MC3.EqSave")
        ctx._bp_set_pin(n_ms5, "B", str(SET_SAVE_ROW_IDX))
        n_bms5 = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(n_bc3), bel.find_execute_pin(n_bms5), "MC3.Br5")
        ctx._bp_wire(bel.find_result_pin(n_ms5), bel.find_condition_pin(n_bms5), "MC3.C5")
        p_cf = _wire_play_2d_member(ed, bel, bel.find_then_pin(n_bms5), "ConfirmSound", "0.85", "1.0", "MC3.Snd", ctx)
        _call_m("BackToMain", p_cf, "MC3.Back")
        _call_m("MenuAdjustRight", bel.find_else_pin(n_bms5), "MC3.Adj")
        _call_m("BackToMain", bel.find_else_pin(n_bc3), "MC12.Back")

        # 6) Keyboard Bindings
        for key_id, ev_n in (
            ("entry Key|W", "NavUp"),
            ("entry Key|Up", "NavUp"),
            ("entry Key|S", "NavDown"),
            ("entry Key|Down", "NavDown"),
            ("entry Key|A", "MenuAdjustLeft"),
            ("entry Key|Left", "MenuAdjustLeft"),
            ("entry Key|D", "MenuAdjustRight"),
            ("entry Key|Right", "MenuAdjustRight"),
            ("entry Key|Enter", "ConfirmMenu"),
            ("entry Key|SpaceBar", "ConfirmMenu"),
            ("entry Key|Escape", "BackToMain"),
            ("entry Key|RightMouseButton", "BackToMain"),
        ):
            kn = bel.create_entry_point(eg, key_id, unreal.Vector2D(0, 0))
            _call_m(ev_n, bel.find_output_pin(kn, "Pressed"), key_id)

        # [F2] Live toggle 540p Retro Bayer right from Main Menu!
        kn_mf2 = bel.create_entry_point(eg, "entry Key|F2", unreal.Vector2D(0, 0))
        t_mf2, _f_mf2, as_mf2 = _wire_cast_gi(eg, ed, bel, gi_cls_path, bel.find_output_pin(kn_mf2, "Pressed"), "MF2.GI", ctx)
        n_mf2_t = ed.add_call_function_node(f"{gi_cls_path}.ToggleRetro540p")
        ctx._bp_wire(t_mf2, bel.find_execute_pin(n_mf2_t), "MF2.Tog")
        ctx._bp_wire(as_mf2, bel.find_self_pin(n_mf2_t), "MF2.Self")
        _wire_play_2d_member(ed, bel, bel.find_then_pin(n_mf2_t), "ClickSound", "0.75", "1.16", "MF2.Clk", ctx)

        # [T] Replay / Start Diegetic Tutorial directly from Main Menu Page 0!
        kn_mt = bel.create_entry_point(eg, "entry Key|T", unreal.Vector2D(0, 0))
        n_mteq = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("MenuPage")), bel.find_input_pin(n_mteq, "A"), "MT.Pg0")
        ctx._bp_set_pin(n_mteq, "B", "0")
        n_bmt = ed.add_branch_node()
        ctx._bp_wire(bel.find_output_pin(kn_mt, "Pressed"), bel.find_execute_pin(n_bmt), "MT.Br")
        ctx._bp_wire(bel.find_result_pin(n_mteq), bel.find_condition_pin(n_bmt), "MT.C")
        p_mts = _wire_play_2d_member(ed, bel, bel.find_then_pin(n_bmt), "ConfirmSound", "0.90", "1.0", "MT.Snd", ctx)
        t_mt, _f_mt, as_mt = _wire_cast_gi(eg, ed, bel, gi_cls_path, p_mts, "MT.GI", ctx)
        n_mt_st = ed.add_call_function_node(f"{gi_cls_path}.PlayPrologueTape")
        ctx._bp_wire(t_mt, bel.find_execute_pin(n_mt_st), "MT.Start")
        ctx._bp_wire(as_mt, bel.find_self_pin(n_mt_st), "MT.Self")

        # [V] Rewatch the 102s Opening Cinema directly from Main Menu Page 0!
        kn_mv = bel.create_entry_point(eg, "entry Key|V", unreal.Vector2D(0, 0))
        n_mveq = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("MenuPage")), bel.find_input_pin(n_mveq, "A"), "MV.Pg0")
        ctx._bp_set_pin(n_mveq, "B", "0")
        n_bmv = ed.add_branch_node()
        ctx._bp_wire(bel.find_output_pin(kn_mv, "Pressed"), bel.find_execute_pin(n_bmv), "MV.Br")
        ctx._bp_wire(bel.find_result_pin(n_mveq), bel.find_condition_pin(n_bmv), "MV.C")
        p_mvs = _wire_play_2d_member(ed, bel, bel.find_then_pin(n_bmv), "ConfirmSound", "0.90", "1.0", "MV.Snd", ctx)
        t_mv, _f_mv, as_mv = _wire_cast_gi(eg, ed, bel, gi_cls_path, p_mvs, "MV.GI", ctx)
        n_mv_st = ed.add_call_function_node(f"{gi_cls_path}.StartOpeningCinema")
        ctx._bp_wire(t_mv, bel.find_execute_pin(n_mv_st), "MV.Start")
        ctx._bp_wire(as_mv, bel.find_self_pin(n_mv_st), "MV.Self")

        # 7) LeftMouseButton Exact Normalized Hit-Test (works at ANY resolution!)
        kn_lmb = bel.create_entry_point(eg, "entry Key|LeftMouseButton", unreal.Vector2D(0, 0))
        mv, nx_p, ny_p = _add_norm_mouse_nodes(ed, bel, "MLMB", ctx)
        n_bmv = ed.add_branch_node()
        ctx._bp_wire(bel.find_output_pin(kn_lmb, "Pressed"), bel.find_execute_pin(n_bmv), "MLMB.BrV")
        ctx._bp_wire(mv, bel.find_condition_pin(n_bmv), "MLMB.CV")

        pg_l = bel.find_result_pin(ed.add_get_member_variable_node("MenuPage"))
        n_leq0 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(pg_l, bel.find_input_pin(n_leq0, "A"), "MLMB.Pg0")
        ctx._bp_set_pin(n_leq0, "B", "0")
        n_bl0 = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(n_bmv), bel.find_execute_pin(n_bl0), "MLMB.Br0")
        ctx._bp_wire(bel.find_result_pin(n_leq0), bel.find_condition_pin(n_bl0), "MLMB.C0")

        # Page 0: conditional Slot 0 (继续巡楼 when HasSaveProgress) + 5 main rows (1..5) + [V] + TAPE-00 card (always!)
        ex_hs, hs_lmb, _tc_lmb, _s0_lmb = _read_menu_flags(bel.find_then_pin(n_bl0), "MLMB.HS")
        y0_cont = MENU_BTN_Y0 - MENU_BTN_STEP
        r0_rect = _add_in_rect(ed, bel, nx_p, ny_p, MENU_BTN_X0, MENU_BTN_X0 + MENU_BTN_W, y0_cont, y0_cont + MENU_BTN_H, "MLMB.B0", ctx)
        n_r0_and = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
        ctx._bp_wire(r0_rect, bel.find_input_pin(n_r0_and, "A"), "MLMB.B0A")
        ctx._bp_wire(hs_lmb, bel.find_input_pin(n_r0_and, "B"), "MLMB.B0B")
        nb0 = ed.add_branch_node()
        ctx._bp_wire_all(ex_hs, bel.find_execute_pin(nb0), "MLMB.BrB0")
        ctx._bp_wire(bel.find_result_pin(n_r0_and), bel.find_condition_pin(nb0), "MLMB.CB0")
        ns0 = ed.add_set_member_variable_node("SelectedIndex")
        ctx._bp_wire(bel.find_then_pin(nb0), bel.find_execute_pin(ns0), "MLMB.SB0")
        ctx._bp_set_pin(ns0, "SelectedIndex", "0")
        _call_m("ConfirmMenu", bel.find_then_pin(ns0), "MLMB.Act0")

        cur_b = [bel.find_else_pin(nb0)]
        for vis_idx, sid in enumerate(MENU_VISIBLE_SLOTS):
            y0 = MENU_BTN_Y0 + vis_idx * MENU_BTN_STEP
            r_cond = _add_in_rect(ed, bel, nx_p, ny_p, MENU_BTN_X0, MENU_BTN_X0 + MENU_BTN_W, y0, y0 + MENU_BTN_H, f"MLMB.B{sid}", ctx)
            nb = ed.add_branch_node()
            ctx._bp_wire_all(cur_b, bel.find_execute_pin(nb), f"MLMB.BrB{sid}")
            ctx._bp_wire(r_cond, bel.find_condition_pin(nb), f"MLMB.CB{sid}")
            ns = ed.add_set_member_variable_node("SelectedIndex")
            ctx._bp_wire(bel.find_then_pin(nb), bel.find_execute_pin(ns), f"MLMB.SB{sid}")
            ctx._bp_set_pin(ns, "SelectedIndex", str(sid))
            _call_m("ConfirmMenu", bel.find_then_pin(ns), f"MLMB.Act{sid}")
            cur_b = [bel.find_else_pin(nb)]

        # Bottom-left "[V] 重温开场" footer hit-zone (always available on MenuPage 0)
        oc_rect = _add_in_rect(
            ed, bel, nx_p, ny_p,
            CINEMA_CARD_X0, CINEMA_CARD_X0 + CINEMA_CARD_W,
            CINEMA_CARD_Y0, CINEMA_CARD_Y0 + CINEMA_CARD_H,
            "MLMB.OC", ctx,
        )
        nb_oc = ed.add_branch_node()
        ctx._bp_wire_all(cur_b, bel.find_execute_pin(nb_oc), "MLMB.BrOC")
        ctx._bp_wire(oc_rect, bel.find_condition_pin(nb_oc), "MLMB.COC")
        p_ocs = _wire_play_2d_member(ed, bel, bel.find_then_pin(nb_oc), "ConfirmSound", "0.90", "1.0", "MLMB.OCSnd", ctx)
        t_ocg, _f_ocg, as_ocg = _wire_cast_gi(eg, ed, bel, gi_cls_path, p_ocs, "MLMB.OCGI", ctx)
        n_oc_st = ed.add_call_function_node(f"{gi_cls_path}.StartOpeningCinema")
        ctx._bp_wire(t_ocg, bel.find_execute_pin(n_oc_st), "MLMB.OCStart")
        ctx._bp_wire(as_ocg, bel.find_self_pin(n_oc_st), "MLMB.OCSelf")
        cur_b = [bel.find_else_pin(nb_oc)]

        # Bottom-right archival sticky card ("TAPE-00 · 6F 序章教学") — ALWAYS clickable for both new & veteran players!
        rc_rect = _add_in_rect(
            ed, bel, nx_p, ny_p,
            RETRAIN_CARD_X0, RETRAIN_CARD_X0 + RETRAIN_CARD_W,
            RETRAIN_CARD_Y0, RETRAIN_CARD_Y0 + RETRAIN_CARD_H,
            "MLMB.RC", ctx,
        )
        nb_rc = ed.add_branch_node()
        ctx._bp_wire_all(cur_b, bel.find_execute_pin(nb_rc), "MLMB.BrRC")
        ctx._bp_wire(rc_rect, bel.find_condition_pin(nb_rc), "MLMB.CRC")
        ns_rc = ed.add_set_member_variable_node("SelectedIndex")
        ctx._bp_wire(bel.find_then_pin(nb_rc), bel.find_execute_pin(ns_rc), "MLMB.SRC")
        ctx._bp_set_pin(ns_rc, "SelectedIndex", "6")
        _call_m("ConfirmMenu", bel.find_then_pin(ns_rc), "MLMB.ActRC")

        # Page 3 (Settings): rows 0..5 + left/right click zones; Pages 1/2: click bottom Back button (or outside panel)
        n_leq3 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(pg_l, bel.find_input_pin(n_leq3, "A"), "MLMB.Pg3")
        ctx._bp_set_pin(n_leq3, "B", "3")
        n_bl3 = ed.add_branch_node()
        ctx._bp_wire(bel.find_else_pin(n_bl0), bel.find_execute_pin(n_bl3), "MLMB.Br3")
        ctx._bp_wire(bel.find_result_pin(n_leq3), bel.find_condition_pin(n_bl3), "MLMB.C3")

        cur_ms = [bel.find_then_pin(n_bl3)]
        for r in range(SET_ROW_COUNT):
            y0 = SET_ROW_Y0 + r * SET_ROW_STEP
            cond = _add_in_rect(ed, bel, nx_p, ny_p, SET_ROW_X0, SET_ROW_X1, y0, y0 + SET_ROW_H, f"MLMB.S{r}", ctx)
            nb = ed.add_branch_node()
            ctx._bp_wire_all(cur_ms, bel.find_execute_pin(nb), f"MLMB.BrS{r}")
            ctx._bp_wire(cond, bel.find_condition_pin(nb), f"MLMB.CS{r}")
            ns = ed.add_set_member_variable_node("SettingsSelectedIndex")
            ctx._bp_wire(bel.find_then_pin(nb), bel.find_execute_pin(ns), f"MLMB.SS{r}")
            ctx._bp_set_pin(ns, "SettingsSelectedIndex", str(r))
            if r == SET_SAVE_ROW_IDX:
                _call_m("ConfirmMenu", bel.find_then_pin(ns), "MLMB.SaveBack")
            else:
                c_left = _add_in_range(ed, bel, nx_p, SET_LEFT_X0, SET_MID_X, f"MLMB.SL{r}", ctx)
                nbl = ed.add_branch_node()
                ctx._bp_wire(bel.find_then_pin(ns), bel.find_execute_pin(nbl), f"MLMB.BrSL{r}")
                ctx._bp_wire(c_left, bel.find_condition_pin(nbl), f"MLMB.CSL{r}")
                _call_m("MenuAdjustLeft", bel.find_then_pin(nbl), f"MLMB.L{r}")
                _call_m("MenuAdjustRight", bel.find_else_pin(nbl), f"MLMB.R{r}")
            cur_ms = [bel.find_else_pin(nb)]

        # Pages 1/2: clicking bottom Back button OR anywhere outside SUB_PANEL returns cleanly to main menu
        c_bk_btn = _add_in_rect(ed, bel, nx_p, ny_p, 0.34, 0.66, 0.73, 0.85, "MLMB.BackBtn", ctx)
        c_in_sub = _add_in_rect(
            ed, bel, nx_p, ny_p,
            SUB_PANEL_X0, SUB_PANEL_X0 + SUB_PANEL_W, SUB_PANEL_Y0, SUB_PANEL_Y0 + SUB_PANEL_H,
            "MLMB.InSub", ctx,
        )
        n_out_sub = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
        ctx._bp_wire(c_in_sub, bel.find_input_pin(n_out_sub, "A"), "MLMB.OutSub")
        n_bk_or = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanOR")
        ctx._bp_wire(c_bk_btn, bel.find_input_pin(n_bk_or, "A"), "MLMB.BkOrA")
        ctx._bp_wire(bel.find_result_pin(n_out_sub), bel.find_input_pin(n_bk_or, "B"), "MLMB.BkOrB")
        n_bb = ed.add_branch_node()
        ctx._bp_wire(bel.find_else_pin(n_bl3), bel.find_execute_pin(n_bb), "MLMB.BrBk")
        ctx._bp_wire(bel.find_result_pin(n_bk_or), bel.find_condition_pin(n_bb), "MLMB.CBk")
        _call_m("BackToMain", bel.find_then_pin(n_bb), "MLMB.Bk")

        # 8) ReceiveTick: Hover highlight tracking when mouse moves (> 0.002)
        n_tick = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
        tmv, tnx, tny = _add_norm_mouse_nodes(ed, bel, "MTk", ctx)
        n_tbr = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(n_tick), bel.find_execute_pin(n_tbr), "MTk.BrV")
        ctx._bp_wire(tmv, bel.find_condition_pin(n_tbr), "MTk.CV")

        dx_a = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Abs")
        dy_a = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Abs")
        ctx._bp_wire(_add_sub(ed, bel, tnx, bel.find_result_pin(ed.add_get_member_variable_node("PrevMouseNormX")), "MTk.DX", ctx), bel.find_input_pin(dx_a, "A"), "MTk.AX")
        ctx._bp_wire(_add_sub(ed, bel, tny, bel.find_result_pin(ed.add_get_member_variable_node("PrevMouseNormY")), "MTk.DY", ctx), bel.find_input_pin(dy_a, "A"), "MTk.AY")
        n_tmv = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Greater_DoubleDouble")
        ctx._bp_wire(_add_add(ed, bel, bel.find_result_pin(dx_a), bel.find_result_pin(dy_a), "MTk.Sum", ctx), bel.find_input_pin(n_tmv, "A"), "MTk.Mv")
        ctx._bp_set_pin(n_tmv, "B", "0.002")
        n_btmv = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(n_tbr), bel.find_execute_pin(n_btmv), "MTk.BrM")
        ctx._bp_wire(bel.find_result_pin(n_tmv), bel.find_condition_pin(n_btmv), "MTk.CM")
        n_spx = ed.add_set_member_variable_node("PrevMouseNormX")
        n_spy = ed.add_set_member_variable_node("PrevMouseNormY")
        ctx._bp_wire(bel.find_then_pin(n_btmv), bel.find_execute_pin(n_spx), "MTk.PX")
        ctx._bp_wire(tnx, bel.find_input_pin(n_spx, "PrevMouseNormX"), "MTk.NX")
        ctx._bp_wire(bel.find_then_pin(n_spx), bel.find_execute_pin(n_spy), "MTk.PY")
        ctx._bp_wire(tny, bel.find_input_pin(n_spy, "PrevMouseNormY"), "MTk.NY")

        pg_t = bel.find_result_pin(ed.add_get_member_variable_node("MenuPage"))
        n_teq0 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(pg_t, bel.find_input_pin(n_teq0, "A"), "MTk.Pg0")
        ctx._bp_set_pin(n_teq0, "B", "0")
        n_bt0 = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(n_spy), bel.find_execute_pin(n_bt0), "MTk.Br0")
        ctx._bp_wire(bel.find_result_pin(n_teq0), bel.find_condition_pin(n_bt0), "MTk.C0")

        ex_ths, ths_hs, _ths_tc, _ths_s0 = _read_menu_flags(bel.find_then_pin(n_bt0), "MTk.HS")
        y0_hcont = MENU_BTN_Y0 - MENU_BTN_STEP
        c_h0 = _add_in_rect(ed, bel, tnx, tny, MENU_BTN_X0, MENU_BTN_X0 + MENU_BTN_W, y0_hcont, y0_hcont + MENU_BTN_H, "MHov.B0", ctx)
        n_h0_and = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
        ctx._bp_wire(c_h0, bel.find_input_pin(n_h0_and, "A"), "MHov.B0A")
        ctx._bp_wire(ths_hs, bel.find_input_pin(n_h0_and, "B"), "MHov.B0B")
        nb_h0 = ed.add_branch_node()
        ctx._bp_wire_all(ex_ths, bel.find_execute_pin(nb_h0), "MHov.Br0")
        ctx._bp_wire(bel.find_result_pin(n_h0_and), bel.find_condition_pin(nb_h0), "MHov.C0")
        ns_h0 = ed.add_set_member_variable_node("SelectedIndex")
        ctx._bp_wire(bel.find_then_pin(nb_h0), bel.find_execute_pin(ns_h0), "MHov.S0")
        ctx._bp_set_pin(ns_h0, "SelectedIndex", "0")

        cur_mh = [bel.find_else_pin(nb_h0)]
        for vis_idx, sid in enumerate(MENU_VISIBLE_SLOTS):
            y0 = MENU_BTN_Y0 + vis_idx * MENU_BTN_STEP
            cond = _add_in_rect(ed, bel, tnx, tny, MENU_BTN_X0, MENU_BTN_X0 + MENU_BTN_W, y0, y0 + MENU_BTN_H, f"MHov.B{sid}", ctx)
            nb = ed.add_branch_node()
            ctx._bp_wire_all(cur_mh, bel.find_execute_pin(nb), f"MHov.Br{sid}")
            ctx._bp_wire(cond, bel.find_condition_pin(nb), f"MHov.C{sid}")
            ns = ed.add_set_member_variable_node("SelectedIndex")
            ctx._bp_wire(bel.find_then_pin(nb), bel.find_execute_pin(ns), f"MHov.S{sid}")
            ctx._bp_set_pin(ns, "SelectedIndex", str(sid))
            cur_mh = [bel.find_else_pin(nb)]

        # Hover bottom-right TAPE-00 card -> SelectedIndex = 6
        c_hrc = _add_in_rect(
            ed, bel, tnx, tny,
            RETRAIN_CARD_X0, RETRAIN_CARD_X0 + RETRAIN_CARD_W,
            RETRAIN_CARD_Y0, RETRAIN_CARD_Y0 + RETRAIN_CARD_H,
            "MHov.RC", ctx,
        )
        nb_hrc = ed.add_branch_node()
        ctx._bp_wire_all(cur_mh, bel.find_execute_pin(nb_hrc), "MHov.BrRC")
        ctx._bp_wire(c_hrc, bel.find_condition_pin(nb_hrc), "MHov.CRC")
        ns_hrc = ed.add_set_member_variable_node("SelectedIndex")
        ctx._bp_wire(bel.find_then_pin(nb_hrc), bel.find_execute_pin(ns_hrc), "MHov.SRC")
        ctx._bp_set_pin(ns_hrc, "SelectedIndex", "6")

        n_teq3 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(pg_t, bel.find_input_pin(n_teq3, "A"), "MTk.Pg3")
        ctx._bp_set_pin(n_teq3, "B", "3")
        n_bt3 = ed.add_branch_node()
        ctx._bp_wire(bel.find_else_pin(n_bt0), bel.find_execute_pin(n_bt3), "MTk.Br3")
        ctx._bp_wire(bel.find_result_pin(n_teq3), bel.find_condition_pin(n_bt3), "MTk.C3")
        cur_sh = [bel.find_then_pin(n_bt3)]
        for r in range(SET_ROW_COUNT):
            y0 = SET_ROW_Y0 + r * SET_ROW_STEP
            cond = _add_in_rect(ed, bel, tnx, tny, SET_ROW_X0, SET_ROW_X1, y0, y0 + SET_ROW_H, f"MHov.S{r}", ctx)
            nb = ed.add_branch_node()
            ctx._bp_wire_all(cur_sh, bel.find_execute_pin(nb), f"MHov.BrS{r}")
            ctx._bp_wire(cond, bel.find_condition_pin(nb), f"MHov.CS{r}")
            ns = ed.add_set_member_variable_node("SettingsSelectedIndex")
            ctx._bp_wire(bel.find_then_pin(nb), bel.find_execute_pin(ns), f"MHov.SS{r}")
            ctx._bp_set_pin(ns, "SettingsSelectedIndex", str(r))
            cur_sh = [bel.find_else_pin(nb)]

        ctx._bp_assert_clean_compile(pc_bp, "PC_MainMenu")
        ctx.asset_save_loaded(pc_bp, only_if_is_dirty=False)
        out["pc_main_menu"] = pc_bp

    pc_menu_cls_path = pc_bp.generated_class().get_path_name()

    # ------------------------------------------------------------------
    # HUD_MainMenu
    # ------------------------------------------------------------------
    hud_fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(hud_fac, "parent_class", unreal.HUD)
    hud_bp = asset_tools.create_asset("HUD_MainMenu", ctx.BP_DEST_DIR, unreal.Blueprint, hud_fac)
    if hud_bp is not None:
        heg = bel.find_event_graph(hud_bp)
        hed = bge.get_graph_editor(heg)
        t_tex = bel.get_object_reference_type(unreal.Texture2D)

        menu_var_map: List[Tuple[str, str]] = [
            ("MenuHeaderTex", "menu_header"),
            ("MenuFooterTex", "menu_footer"),
            ("MenuTopRightTex", "menu_topright"),
            ("MenuCrtFrameTex", "menu_crtframe"),
            ("MenuSelectGlowTex", "menu_select_glow"),
            ("BtnTex_0", "btn_continue"),
            ("BtnTex_Tutorial", "btn_tutorial"),
            ("RetrainCardTex", "retrain_card"),
            ("CinemaCardTex", "cinema_card"),
            ("BtnTex_1", "btn_new"),
            ("BtnTex_2", "btn_controls"),
            ("BtnTex_3", "btn_archive"),
            ("BtnTex_4", "btn_settings"),
            ("BtnTex_5", "btn_quit"),
            ("CtrlPanelTex", "panel_controls"),
            ("ArchPanelTex", "panel_archive"),
            ("TagLockedTex", "tag_locked"),
            ("TagUnlockedTex", "tag_unlocked"),
        ] + [(f"TagClear_{i}", f"tag_clear_{i}") for i in range(10)]
        for vn, _tk in menu_var_map:
            hed.add_member_variable(vn, t_tex, "")
        set_var_map = add_settings_hud_texture_vars(hed, bel)
        bel.compile_blueprint(hud_bp)

        hud_cdo = unreal.get_default_object(hud_bp.generated_class())
        for vn, tk in menu_var_map + set_var_map:
            if menu_texs.get(tk) is not None:
                ctx.safe_set_prop(hud_cdo, vn, menu_texs[tk])

        n_draw = bel.create_entry_point(heg, "entry self.ReceiveDrawHUD", unreal.Vector2D(0, 0))
        n_fx = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Conv_IntToDouble")
        n_fy = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Conv_IntToDouble")
        ctx._bp_wire(bel.find_output_pin(n_draw, "SizeX"), bel.find_input_pin(n_fx, "InInt"), "MH.FX")
        ctx._bp_wire(bel.find_output_pin(n_draw, "SizeY"), bel.find_input_pin(n_fy, "InInt"), "MH.FY")
        fx_p = bel.find_result_pin(n_fx)
        fy_p = bel.find_result_pin(n_fy)

        p = _hud_draw_tex_norm(
            hed, bel, bel.find_then_pin(n_draw), "MenuCrtFrameTex", fx_p, fy_p,
            0.0, 0.0, 1.0, 1.0, "(R=1.0,G=1.0,B=1.0,A=1.0)", "MH.CrtFrame", ctx,
        )
        p = _hud_draw_tex_norm(
            hed, bel, p, "MenuTopRightTex", fx_p, fy_p,
            0.672, 0.024, 0.300, 0.056, "(R=1.0,G=1.0,B=1.0,A=1.0)", "MH.TopRight", ctx,
        )

        # Cast Owning PC -> PC_MainMenu & GI -> GI_XingfuliGameInstance
        n_opc = hed.add_call_function_node("/Script/Engine.HUD.GetOwningPlayerController")
        n_cpc = bel.create_node_from_reference(heg, f"cast {pc_menu_cls_path}", unreal.Vector2D(0, 0))
        ctx._bp_wire(p, bel.find_execute_pin(n_cpc), "MH.CastPC")
        ctx._bp_wire(bel.find_result_pin(n_opc), bel.find_input_pin(n_cpc, "Object"), "MH.PCObj")
        as_pc = ctx._bp_cast_obj_pin(n_cpc)

        n_gpg = hed.add_get_member_variable_node("MenuPage", pc_menu_cls_path)
        n_gsel = hed.add_get_member_variable_node("SelectedIndex", pc_menu_cls_path)
        n_gssel = hed.add_get_member_variable_node("SettingsSelectedIndex", pc_menu_cls_path)
        ctx._bp_wire(as_pc, bel.find_self_pin(n_gpg), "MH.Pg")
        ctx._bp_wire(as_pc, bel.find_self_pin(n_gsel), "MH.Sel")
        ctx._bp_wire(as_pc, bel.find_self_pin(n_gssel), "MH.SSel")
        pg_p = bel.find_result_pin(n_gpg)
        sel_p = bel.find_result_pin(n_gsel)
        ssel_p = bel.find_result_pin(n_gssel)

        # Page 0: Left 32% cinematic gradient band (no opaque black sidebar / no green divider!)
        n_eq0 = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(pg_p, bel.find_input_pin(n_eq0, "A"), "MH.Pg0")
        ctx._bp_set_pin(n_eq0, "B", "0")
        n_bp0 = hed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(n_cpc), bel.find_execute_pin(n_bp0), "MH.Br0")
        ctx._bp_wire(bel.find_result_pin(n_eq0), bel.find_condition_pin(n_bp0), "MH.C0")

        p0 = _hud_draw_tex_norm(
            hed, bel, bel.find_then_pin(n_bp0), "MenuHeaderTex", fx_p, fy_p, 0.036, 0.095, 0.304, 0.270,
            "(R=1.0,G=1.0,B=1.0,A=1.0)", "MenuHdr", ctx,
        )
        p0 = _hud_draw_tex_norm(
            hed, bel, p0, "MenuFooterTex", fx_p, fy_p, 0.036, 0.920, 0.450, 0.0528,
            "(R=1.0,G=1.0,B=1.0,A=1.0)", "MenuFtr", ctx,
        )

        # Read SaveData.HasSaveProgress to optionally render Slot 0 ("继续巡楼") right above Slot 1!
        t_gi0, f_gi0, as_gi0 = _wire_cast_gi(heg, hed, bel, gi_cls_path, p0, "MH.GI0", ctx)
        n_sd0 = hed.add_get_member_variable_node("SaveData", gi_cls_path)
        ctx._bp_wire(as_gi0, bel.find_self_pin(n_sd0), "MH.SD0")
        n_v0 = hed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        n_hs0 = hed.add_get_member_variable_node("HasSaveProgress", sg_cls_path)
        n_a0 = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
        ctx._bp_wire(bel.find_result_pin(n_sd0), bel.find_input_pin(n_v0, "Object"), "MH.V0")
        ctx._bp_wire(bel.find_result_pin(n_sd0), bel.find_self_pin(n_hs0), "MH.H0")
        ctx._bp_wire(bel.find_result_pin(n_v0), bel.find_input_pin(n_a0, "A"), "MH.A0")
        ctx._bp_wire(bel.find_result_pin(n_hs0), bel.find_input_pin(n_a0, "B"), "MH.B0")

        # Branch on HasSaveProgress for conditional Slot 0 ("继续巡楼") above Slot 1!
        n_bhs_d = hed.add_branch_node()
        ctx._bp_wire(t_gi0, bel.find_execute_pin(n_bhs_d), "MH.BrHS")
        ctx._bp_wire(bel.find_result_pin(n_a0), bel.find_condition_pin(n_bhs_d), "MH.CHS")

        # Conditional Slot 0 ("继续巡楼") above Slot 1 when HasSaveProgress == True
        ny0 = MENU_BTN_Y0 - MENU_BTN_STEP
        n_eq_s0 = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(sel_p, bel.find_input_pin(n_eq_s0, "A"), "MHL.0")
        ctx._bp_set_pin(n_eq_s0, "B", "0")
        nb_s0 = hed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(n_bhs_d), bel.find_execute_pin(nb_s0), "MHL.Br0")
        ctx._bp_wire(bel.find_result_pin(n_eq_s0), bel.find_condition_pin(nb_s0), "MHL.C0")
        p_g0 = _hud_draw_tex_norm(
            hed, bel, bel.find_then_pin(nb_s0), "MenuSelectGlowTex", fx_p, fy_p,
            MENU_BTN_X0 - 0.008, ny0 - 0.004, MENU_BTN_W + 0.035, MENU_BTN_H + 0.008,
            "(R=1.0,G=1.0,B=1.0,A=1.0)", "MHL.Glow0", ctx,
        )
        p_b0_sel = _hud_draw_tex_norm(
            hed, bel, p_g0, "BtnTex_0", fx_p, fy_p,
            MENU_BTN_X0, ny0, MENU_BTN_W, MENU_BTN_H,
            "(R=1.0,G=0.83,B=0.45,A=1.0)", "Btn0.Sel", ctx,
        )
        p_b0_dim = _hud_draw_tex_norm(
            hed, bel, bel.find_else_pin(nb_s0), "BtnTex_0", fx_p, fy_p,
            MENU_BTN_X0, ny0, MENU_BTN_W, MENU_BTN_H,
            "(R=0.94,G=0.92,B=0.88,A=0.68)", "Btn0.Dim", ctx,
        )

        # Bottom-right TAPE-00 card (always visible!) + antique-gold hairline focus frame when SelectedIndex == 6
        n_rc_tex_g = hed.add_get_member_variable_node("RetrainCardTex")
        n_rc_tex_v = hed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        n_rc_tex_b = hed.add_branch_node()
        ctx._bp_wire_all([p_b0_sel, p_b0_dim, bel.find_else_pin(n_bhs_d), f_gi0], bel.find_execute_pin(n_rc_tex_b), "MH.RC.Br")
        ctx._bp_wire(bel.find_result_pin(n_rc_tex_g), bel.find_input_pin(n_rc_tex_v, "Object"), "MH.RC.V")
        ctx._bp_wire(bel.find_result_pin(n_rc_tex_v), bel.find_condition_pin(n_rc_tex_b), "MH.RC.C")
        p_rc_draw = _hud_draw_tex_norm(
            hed, bel, bel.find_then_pin(n_rc_tex_b), "RetrainCardTex", fx_p, fy_p,
            RETRAIN_CARD_X0, RETRAIN_CARD_Y0, RETRAIN_CARD_W, RETRAIN_CARD_H,
            "(R=1.0,G=1.0,B=1.0,A=0.97)", "RetrainCard", ctx,
        )
        # Antique-gold focus frame on TAPE-00 card when SelectedIndex == 6
        n_eq_rc = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(sel_p, bel.find_input_pin(n_eq_rc, "A"), "MHL.6")
        ctx._bp_set_pin(n_eq_rc, "B", "6")
        nb_rc_hl = hed.add_branch_node()
        ctx._bp_wire_all([p_rc_draw, bel.find_else_pin(n_rc_tex_b)], bel.find_execute_pin(nb_rc_hl), "MHL.Br6")
        ctx._bp_wire(bel.find_result_pin(n_eq_rc), bel.find_condition_pin(nb_rc_hl), "MHL.C6")
        rc_col = "(R=0.88,G=0.77,B=0.52,A=0.92)"
        p_rc_f1 = _hud_draw_rect_norm(hed, bel, bel.find_then_pin(nb_rc_hl), fx_p, fy_p, RETRAIN_CARD_X0 - 0.002, RETRAIN_CARD_Y0 - 0.003, RETRAIN_CARD_W + 0.004, 0.003, rc_col, "RC.Top", ctx)
        p_rc_f2 = _hud_draw_rect_norm(hed, bel, p_rc_f1, fx_p, fy_p, RETRAIN_CARD_X0 - 0.002, RETRAIN_CARD_Y0 + RETRAIN_CARD_H, RETRAIN_CARD_W + 0.004, 0.003, rc_col, "RC.Bot", ctx)
        p_rc_f3 = _hud_draw_rect_norm(hed, bel, p_rc_f2, fx_p, fy_p, RETRAIN_CARD_X0 - 0.002, RETRAIN_CARD_Y0 - 0.003, 0.002, RETRAIN_CARD_H + 0.006, rc_col, "RC.Lft", ctx)
        p_rc_f4 = _hud_draw_rect_norm(hed, bel, p_rc_f3, fx_p, fy_p, RETRAIN_CARD_X0 + RETRAIN_CARD_W, RETRAIN_CARD_Y0 - 0.003, 0.002, RETRAIN_CARD_H + 0.006, rc_col, "RC.Rgt", ctx)


        cur_b = [p_rc_f4, bel.find_else_pin(nb_rc_hl)]
        for vis_idx, sid in enumerate(MENU_VISIBLE_SLOTS):
            ny = MENU_BTN_Y0 + vis_idx * MENU_BTN_STEP
            n_eq = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
            ctx._bp_wire(sel_p, bel.find_input_pin(n_eq, "A"), f"MHL.{sid}")
            ctx._bp_set_pin(n_eq, "B", str(sid))
            nb = hed.add_branch_node()
            ctx._bp_wire_all(cur_b, bel.find_execute_pin(nb), f"MHL.Br{sid}")
            ctx._bp_wire(bel.find_result_pin(n_eq), bel.find_condition_pin(nb), f"MHL.C{sid}")

            p_glow = _hud_draw_tex_norm(
                hed, bel, bel.find_then_pin(nb), "MenuSelectGlowTex", fx_p, fy_p,
                MENU_BTN_X0 - 0.008, ny - 0.004, MENU_BTN_W + 0.035, MENU_BTN_H + 0.008,
                "(R=1.0,G=1.0,B=1.0,A=1.0)", f"MHL.Glow{sid}", ctx,
            )
            p_btn_sel = _hud_draw_tex_norm(
                hed, bel, p_glow, f"BtnTex_{sid}", fx_p, fy_p,
                MENU_BTN_X0, ny, MENU_BTN_W, MENU_BTN_H,
                "(R=1.0,G=0.83,B=0.45,A=1.0)", f"Btn{sid}.Sel", ctx,
            )

            p_btn_dim = _hud_draw_tex_norm(
                hed, bel, bel.find_else_pin(nb), f"BtnTex_{sid}", fx_p, fy_p,
                MENU_BTN_X0, ny, MENU_BTN_W, MENU_BTN_H,
                "(R=0.94,G=0.92,B=0.88,A=0.68)", f"Btn{sid}.Dim", ctx,
            )
            cur_b = [p_btn_sel, p_btn_dim]

        # Sub-pages (Page 1 = Controls, Page 2 = Archive, Page 3 = Settings)
        p_sub = _hud_draw_rect_norm(
            hed, bel, bel.find_else_pin(n_bp0), fx_p, fy_p, 0.0, 0.0, 1.0, 1.0,
            "(R=0.003,G=0.004,B=0.003,A=0.74)", "SubScrim", ctx,
        )
        # Page 1: Controls & Rules (exact 1:1 820x540 SUB_PANEL rect)
        n_eq1 = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(pg_p, bel.find_input_pin(n_eq1, "A"), "MH.Pg1")
        ctx._bp_set_pin(n_eq1, "B", "1")
        n_bp1 = hed.add_branch_node()
        ctx._bp_wire(p_sub, bel.find_execute_pin(n_bp1), "MH.Br1")
        ctx._bp_wire(bel.find_result_pin(n_eq1), bel.find_condition_pin(n_bp1), "MH.C1")
        _hud_draw_tex_norm(
            hed, bel, bel.find_then_pin(n_bp1), "CtrlPanelTex", fx_p, fy_p,
            SUB_PANEL_X0, SUB_PANEL_Y0, SUB_PANEL_W, SUB_PANEL_H,
            "(R=1.0,G=1.0,B=1.0,A=0.98)", "CtrlPanel", ctx,
        )

        # Page 2: Anomaly Archive + live KaiTi status tags + pure-KaiTi Cleared1FCount tags
        n_eq2 = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
        ctx._bp_wire(pg_p, bel.find_input_pin(n_eq2, "A"), "MH.Pg2")
        ctx._bp_set_pin(n_eq2, "B", "2")
        n_bp2 = hed.add_branch_node()
        ctx._bp_wire(bel.find_else_pin(n_bp1), bel.find_execute_pin(n_bp2), "MH.Br2")
        ctx._bp_wire(bel.find_result_pin(n_eq2), bel.find_condition_pin(n_bp2), "MH.C2")

        p_arch = _hud_draw_tex_norm(
            hed, bel, bel.find_then_pin(n_bp2), "ArchPanelTex", fx_p, fy_p,
            SUB_PANEL_X0, SUB_PANEL_Y0, SUB_PANEL_W, SUB_PANEL_H,
            "(R=1.0,G=1.0,B=1.0,A=0.98)", "ArchPanel", ctx,
        )
        t_gia, _f_gia, as_gia = _wire_cast_gi(heg, hed, bel, gi_cls_path, p_arch, "Arch.GI", ctx)
        n_sda = hed.add_get_member_variable_node("SaveData", gi_cls_path)
        ctx._bp_wire(as_gia, bel.find_self_pin(n_sda), "Arch.SD")
        sda_p = bel.find_result_pin(n_sda)
        n_va = hed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        n_bva = hed.add_branch_node()
        ctx._bp_wire(t_gia, bel.find_execute_pin(n_bva), "Arch.BrSD")
        ctx._bp_wire(sda_p, bel.find_input_pin(n_va, "Object"), "Arch.V")
        ctx._bp_wire(bel.find_result_pin(n_va), bel.find_condition_pin(n_bva), "Arch.VC")

        execs_a = [bel.find_then_pin(n_bva)]
        for idx, sv_name in enumerate(("UnlockedAnomaly102", "UnlockedAnomaly104", "UnlockedGhost1F")):
            ng = hed.add_get_member_variable_node(sv_name, sg_cls_path)
            ctx._bp_wire(sda_p, bel.find_self_pin(ng), f"Arch.{sv_name}")
            ny = SUB_PANEL_Y0 + (ARCHIVE_ROW_Y[idx] - SET_VALUE_H/2) / 720
            execs_a = _hud_draw_tag_by_bool(
                hed, bel, execs_a, bel.find_result_pin(ng), "TagUnlockedTex", "TagLockedTex",
                fx_p, fy_p, 0.6125, ny, 0.1641, 0.0472, f"Arch.T{idx}", ctx,
            )

        n_gclr = hed.add_get_member_variable_node("Cleared1FCount", sg_cls_path)
        ctx._bp_wire(sda_p, bel.find_self_pin(n_gclr), "Arch.Clr")
        n_clr_clp = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Clamp")
        ctx._bp_wire(bel.find_result_pin(n_gclr), bel.find_input_pin(n_clr_clp, "Value"), "Arch.ClrClp")
        ctx._bp_set_pin(n_clr_clp, "Min", "0")
        ctx._bp_set_pin(n_clr_clp, "Max", "9")
        ny_clr = SUB_PANEL_Y0 + (ARCHIVE_ROW_Y[3] - SET_VALUE_H/2) / 720
        _hud_draw_tag_by_int(
            hed, bel, execs_a, bel.find_result_pin(n_clr_clp),
            [(i, f"TagClear_{i}") for i in range(10)],
            fx_p, fy_p, 0.6125, ny_clr, 0.1641, 0.0472, "Arch.ClrTag", ctx,
        )

        # Page 3: Settings Panel (shared layout & live tags!)
        _wire_hud_settings_panel_draw(
            heg, hed, bel, bel.find_else_pin(n_bp2), ssel_p,
            fx_p, fy_p, gi_cls_path, sg_cls_path, "MenuSet", ctx,
        )

        ctx._bp_assert_clean_compile(hud_bp, "HUD_MainMenu")
        ctx.asset_save_loaded(hud_bp, only_if_is_dirty=False)
        out["hud_main_menu"] = hud_bp

    # ------------------------------------------------------------------
    # GM_MainMenu
    # ------------------------------------------------------------------
    gm_fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(gm_fac, "parent_class", unreal.GameModeBase)
    gm_bp = asset_tools.create_asset("GM_MainMenu", ctx.BP_DEST_DIR, unreal.Blueprint, gm_fac)
    if gm_bp is not None:
        gm_cdo = unreal.get_default_object(gm_bp.generated_class())
        ctx.safe_set_prop(gm_cdo, "default_pawn_class", None)
        if pc_bp is not None:
            ctx.safe_set_prop(gm_cdo, "player_controller_class", pc_bp.generated_class())
        if hud_bp is not None:
            ctx.safe_set_prop(gm_cdo, "hud_class", hud_bp.generated_class())
        ctx._bp_assert_clean_compile(gm_bp, "GM_MainMenu")
        ctx.asset_save_loaded(gm_bp, only_if_is_dirty=False)
        out["gm_main_menu"] = gm_bp

    return out


# ---------------------------------------------------------------------------
# 7. Lightweight 3D Rainy-Night Main Menu Level (/Game/Maps/L_MainMenu)
# ---------------------------------------------------------------------------
def build_main_menu_level(
    ctx: Any,
    mesh_manifest: Dict[str, Any],
    imported: Dict[str, Any],
    meshes: Dict[str, Any],
    mi_lookup: Dict[str, Any],
    bps: Dict[str, Any],
    char_assets: Optional[Dict[str, Any]] = None,
) -> None:
    """Create /Game/Maps/L_MainMenu using purely already-imported 1999 corridor assets."""
    ctx.ensure_dir("/Game/Maps")
    level_sub = ctx.get_subsystem("LevelEditorSubsystem")
    ell = getattr(unreal, "EditorLevelLibrary", None)

    new_ok = False
    if not ctx.asset_exists(MAIN_MENU_MAP_PATH):
        if level_sub is not None and hasattr(level_sub, "new_level"):
            new_ok = bool(level_sub.new_level(MAIN_MENU_MAP_PATH))
        elif ell is not None and hasattr(ell, "new_level"):
            new_ok = bool(ell.new_level(MAIN_MENU_MAP_PATH))

    if not new_ok:
        if level_sub is not None and hasattr(level_sub, "load_level") and ctx.asset_exists(MAIN_MENU_MAP_PATH):
            level_sub.load_level(MAIN_MENU_MAP_PATH)
        actor_sub = ctx.get_subsystem("EditorActorSubsystem")
        existing = list(actor_sub.get_all_level_actors() or []) if actor_sub and hasattr(actor_sub, "get_all_level_actors") else []
        skip_cls = {
            "WorldSettings",
            "Brush",
            "DefaultPhysicsVolume",
            "GameNetworkManager",
            "AbstractNavData",
            "GameplayDebuggerPlayerManager",
            "ChaosDebugDrawActor",
        }
        cleared = 0
        for act in existing:
            try:
                if act.get_class().get_name() in skip_cls:
                    continue
                if actor_sub and actor_sub.destroy_actor(act):
                    cleared += 1
            except Exception:
                pass
        ctx.log_info(f"Cleared {cleared} existing actors in {MAIN_MENU_MAP_PATH} for clean rebuild.")

    # 1) Lightweight straight 1999 rainy corridor purely from already-imported corridor_layout_ue5_cm
    keep_prefixes = (
        "Floor_Main_",
        "Ceil_Main_",
        "Wall_N_",
        "Wall_S_",
        "Door_101",
        "Door_102",
        "Door_103",
        "UnitGate_South_Sealed",
        "Window_East_End",
        "Pillar_Turn_",
        "Exterior_",
    )
    spawned_arch = 0
    for item in mesh_manifest.get("corridor_layout_ue5_cm", []):
        iid = str(item.get("id", ""))
        if not iid.startswith(keep_prefixes):
            continue
        sm = meshes.get(item["mesh"])
        if sm is None:
            continue
        loc = list(item["location_cm"])
        rot_deg = item["rotation_deg"]
        scale_xyz = (1.0, 1.0, 1.0)
        if iid == "Pillar_Turn_OuterSouth":
            loc = [1582.0, 128.0, 0.0]
            scale_xyz = (1.08, 1.08, 1.0)
        rot = unreal.Rotator(roll=float(rot_deg[0]), pitch=float(rot_deg[1]), yaw=float(rot_deg[2]))
        act = ctx.spawn_actor(unreal.StaticMeshActor, (loc[0], loc[1], loc[2]), rot, f"Menu_{iid}", "01_MenuBackdrop")
        if act is not None:
            smc = ctx.safe_get_prop(act, "static_mesh_component")
            if smc is not None:
                smc.set_static_mesh(sm)
                if hasattr(unreal, "ComponentMobility"):
                    ctx.safe_set_prop(smc, "mobility", unreal.ComponentMobility.STATIC)
                ctx.safe_set_prop(smc, "generate_overlap_events", False)
                if hasattr(unreal, "CollisionEnabled") and hasattr(smc, "set_collision_enabled"):
                    try:
                        smc.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
                    except Exception:
                        pass
                override_key = ctx.CEILING_BULB_OVERRIDES.get(iid)
                if override_key and mi_lookup.get(override_key) is not None:
                    static_mats = list(ctx.safe_get_prop(sm, "static_materials") or [])
                    for s_idx, sm_slot in enumerate(static_mats):
                        s_name = str(ctx.safe_get_prop(sm_slot, "material_slot_name", "") or "")
                        if "Emissive_Bulb" in s_name:
                            smc.set_material(s_idx, mi_lookup[override_key])
                            break
            if scale_xyz != (1.0, 1.0, 1.0):
                act.set_actor_scale3d(unreal.Vector(*scale_xyz))
            spawned_arch += 1

    # Close the open L-wing south opening (Y=+120, Bay 5) so no sky leaks on the Menu backdrop!
    cube_sm = ctx.asset_load("/Engine/BasicShapes/Cube")
    if cube_sm is not None:
        for lbl, loc, sc, mkey in (
            ("Menu_Seal_SouthBay5", (1440.0, 136.0, 155.0), (3.4, 0.35, 3.2), "MI_Wall_WainscotDamp"),
            ("Menu_Seal_Corner", (1606.0, 148.0, 155.0), (0.36, 0.42, 3.2), "MI_Concrete_StructuralDamp"),
            ("Menu_Seal_GateN", (-12.0, -118.0, 155.0), (0.28, 0.30, 3.16), "MI_Concrete_StructuralDamp"),
            ("Menu_Seal_GateS", (-12.0, 118.0, 155.0), (0.28, 0.30, 3.16), "MI_Concrete_StructuralDamp"),
        ):
            sa = ctx.spawn_actor(unreal.StaticMeshActor, loc, label=lbl, folder="01_MenuBackdrop")
            if sa is not None:
                smc = ctx.safe_get_prop(sa, "static_mesh_component")
                if smc is not None:
                    smc.set_static_mesh(cube_sm)
                    if mi_lookup.get(mkey) is not None:
                        smc.set_material(0, mi_lookup[mkey])
                    if hasattr(unreal, "ComponentMobility"):
                        ctx.safe_set_prop(smc, "mobility", unreal.ComponentMobility.STATIC)
                    ctx.safe_set_prop(smc, "generate_overlap_events", False)
                    if hasattr(unreal, "CollisionEnabled") and hasattr(smc, "set_collision_enabled"):
                        try:
                            smc.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
                        except Exception:
                            pass
                sa.set_actor_scale3d(unreal.Vector(*sc))

    # 2) Exterior rain curtains outside barred end window
    ctx.spawn_storm_rain_curtains(mi_lookup)

    # 3) Distant moonlit Lin Suqiu silhouette by the barred window
    ghost_sm = (char_assets or {}).get("meshes", {}).get("SM_Ghost_LinSuqiu") or ctx.asset_load(f"{ctx.CHAR_MESH_DEST_DIR}/SM_Ghost_LinSuqiu")
    if ghost_sm is not None:
        g_act = ctx.spawn_actor(
            unreal.StaticMeshActor,
            (1445.0, 26.0, 0.0),
            unreal.Rotator(roll=0.0, pitch=0.0, yaw=180.0),
            label="Menu_LinSuqiu_Silhouette",
            folder="02_MenuAtmosphere",
        )
        if g_act is not None:
            smc = ctx.safe_get_prop(g_act, "static_mesh_component")
            if smc is not None:
                smc.set_static_mesh(ghost_sm)
                ctx.safe_set_prop(smc, "cast_shadow", True)
                ctx.safe_set_prop(smc, "generate_overlap_events", False)
                ctx.safe_set_prop(smc, "affect_distance_field_lighting", False)
                if hasattr(unreal, "CollisionEnabled") and hasattr(smc, "set_collision_enabled"):
                    try:
                        smc.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
                    except Exception:
                        pass

    # 4) Warm caged tungsten bulb + live Bay 4 flicker lamp + cold cyan moonlight shaft + ACES PPV
    units_cd = getattr(unreal.LightUnits, "CANDELAS", None) if hasattr(unreal, "LightUnits") else None

    def _set_mov(comp: Any) -> None:
        if hasattr(unreal, "ComponentMobility"):
            ctx.safe_set_prop(comp, "mobility", unreal.ComponentMobility.MOVABLE)

    pt_warm = ctx.spawn_actor(unreal.PointLight, (800.0, 0.0, 258.0), label="Menu_Light_WarmTungsten", folder="02_MenuAtmosphere")
    if pt_warm is not None:
        c = ctx.safe_get_prop(pt_warm, "point_light_component")
        _set_mov(c)
        if units_cd is not None:
            ctx.safe_set_prop(c, "intensity_units", units_cd)
        ctx.safe_set_prop(c, "intensity", 86.0)
        ctx.safe_set_prop(c, "use_temperature", True)
        ctx.safe_set_prop(c, "temperature", 2950.0)
        ctx.safe_set_prop(c, "light_color", ctx.make_rgb_color(255, 250, 242))
        ctx.safe_set_prop(c, "attenuation_radius", 460.0)
        ctx.safe_set_prop(c, "source_radius", 6.0)
        ctx.safe_set_prop(c, "cast_shadows", True)
        ctx.safe_set_prop(c, "max_draw_distance", 2200.0)
        ctx.safe_set_prop(c, "max_distance_fade_range", 300.0)
        ctx.safe_set_prop(c, "volumetric_scattering_intensity", 2.4)

    flicker_bp = bps.get("flicker")
    if flicker_bp is not None:
        flk_act = ctx.spawn_actor(flicker_bp.generated_class(), (1120.0, 0.0, 258.0), label="Menu_Light_Bay4Flicker", folder="02_MenuAtmosphere")
        if flk_act is not None:
            try:
                import audio_mix_director as _amd
                _amd.silence_actor_audio_components(ctx, flk_act)
            except Exception as _amd_exc:
                ctx.log_warn(f"[AudioMix] Menu flicker silence skipped: {_amd_exc}")
            try:
                import corridor_flicker_director as _cfd
                _cfd.optimize_flicker_lamp_actor(
                    ctx,
                    flk_act,
                    cast_shadows=False,
                    max_draw_distance=2200.0,
                    max_distance_fade_range=300.0,
                    volumetric_scattering_intensity=0.8,
                )
            except Exception as _cfd_exc:
                ctx.log_warn(f"[CorridorFlicker] Menu flicker lamp opt skipped: {_cfd_exc}")

    moon_loc = (2040.0, -58.0, 268.0)
    moon_rot = ctx.compute_look_at_rotator(moon_loc, (1220.0, 36.0, 0.0))
    moon_sp = ctx.spawn_actor(unreal.SpotLight, moon_loc, moon_rot, label="Menu_Light_CyanMoonShaft", folder="02_MenuAtmosphere")
    if moon_sp is not None:
        c = ctx.safe_get_prop(moon_sp, "spot_light_component")
        _set_mov(c)
        if units_cd is not None:
            ctx.safe_set_prop(c, "intensity_units", units_cd)
        ctx.safe_set_prop(c, "intensity", 1020.0)
        ctx.safe_set_prop(c, "use_temperature", False)
        ctx.safe_set_prop(c, "light_color", ctx.make_rgb_color(94, 154, 232))
        ctx.safe_set_prop(c, "inner_cone_angle", 14.0)
        ctx.safe_set_prop(c, "outer_cone_angle", 35.0)
        ctx.safe_set_prop(c, "attenuation_radius", 1900.0)
        ctx.safe_set_prop(c, "source_radius", 2.0)
        ctx.safe_set_prop(c, "cast_shadows", True)
        ctx.safe_set_prop(c, "volumetric_scattering_intensity", 7.4)

    moon_b = ctx.spawn_actor(unreal.PointLight, (1482.0, -18.0, 120.0), label="Menu_Light_MoonBounce", folder="02_MenuAtmosphere")
    if moon_b is not None:
        c = ctx.safe_get_prop(moon_b, "point_light_component")
        _set_mov(c)
        if units_cd is not None:
            ctx.safe_set_prop(c, "intensity_units", units_cd)
        ctx.safe_set_prop(c, "intensity", 24.0)
        ctx.safe_set_prop(c, "use_temperature", False)
        ctx.safe_set_prop(c, "light_color", ctx.make_rgb_color(84, 146, 228))
        ctx.safe_set_prop(c, "attenuation_radius", 340.0)
        ctx.safe_set_prop(c, "cast_shadows", False)

    sky = ctx.spawn_actor(unreal.SkyLight, (800.0, 0.0, 600.0), label="Menu_SkyLight", folder="02_MenuAtmosphere")
    if sky is not None:
        sc = ctx.safe_get_prop(sky, "light_component")
        _set_mov(sc)
        hdri = imported.get("hdris", {}).get("kloppenheim_07_puresky")
        if hdri is not None and hasattr(unreal, "SkyLightSourceType"):
            ctx.safe_set_prop(sc, "source_type", unreal.SkyLightSourceType.SLS_SPECIFIED_CUBEMAP)
            ctx.safe_set_prop(sc, "cubemap", hdri)
        ctx.safe_set_prop(sc, "intensity", 0.08)
        ctx.safe_set_prop(sc, "light_color", ctx.make_rgb_color(178, 198, 224))
        ctx.safe_set_prop(sc, "lower_hemisphere_is_black", True)

    fog = ctx.spawn_actor(unreal.ExponentialHeightFog, (800.0, 0.0, 120.0), label="Menu_VolumetricFog", folder="02_MenuAtmosphere")
    if fog is not None:
        fc = ctx.safe_get_prop(fog, "component")
        ctx.safe_set_prop(fc, "fog_density", 0.022)
        ctx.safe_set_prop(fc, "fog_height_falloff", 0.18)
        ctx.safe_set_prop(fc, "start_distance", 120.0)
        ctx.safe_set_prop(fc, "fog_inscattering_color", unreal.LinearColor(0.036, 0.044, 0.056, 1.0))
        ctx.safe_set_prop(fc, "volumetric_fog", True)
        ctx.safe_set_prop(fc, "volumetric_fog_albedo", ctx.make_rgb_color(202, 206, 196))
        ctx.safe_set_prop(fc, "volumetric_fog_view_distance", 2200.0)

    ppv = ctx.spawn_actor(unreal.PostProcessVolume, (800.0, 0.0, 150.0), label="Menu_PPV_HorrorGrade", folder="02_MenuAtmosphere")
    if ppv is not None:
        ctx.safe_set_prop(ppv, "unbound", True)
        ctx.safe_set_prop(ppv, "priority", 10.0)
        st = ctx.safe_get_prop(ppv, "settings")
        if st is not None:
            ctx.safe_set_prop(st, "override_auto_exposure_method", True)
            if hasattr(unreal, "AutoExposureMethod"):
                ctx.safe_set_prop(st, "auto_exposure_method", unreal.AutoExposureMethod.AEM_HISTOGRAM)
            ctx.safe_set_prop(st, "override_auto_exposure_min_brightness", True)
            ctx.safe_set_prop(st, "auto_exposure_min_brightness", 1.35)
            ctx.safe_set_prop(st, "override_auto_exposure_max_brightness", True)
            ctx.safe_set_prop(st, "auto_exposure_max_brightness", 1.70)
            ctx.safe_set_prop(st, "override_auto_exposure_bias", True)
            ctx.safe_set_prop(st, "auto_exposure_bias", -0.18)
            ctx.safe_set_prop(st, "override_film_slope", True)
            ctx.safe_set_prop(st, "film_slope", 0.86)
            ctx.safe_set_prop(st, "override_color_saturation", True)
            ctx.safe_set_prop(st, "color_saturation", unreal.Vector4(0.88, 0.89, 0.86, 1.0))
            ctx.safe_set_prop(st, "override_color_contrast", True)
            ctx.safe_set_prop(st, "color_contrast", unreal.Vector4(0.99, 0.99, 1.00, 1.0))
            ctx.safe_set_prop(st, "override_color_gain_shadows", True)
            ctx.safe_set_prop(st, "color_gain_shadows", unreal.Vector4(0.93, 0.98, 1.04, 1.0))
            ctx.safe_set_prop(st, "override_color_gain_highlights", True)
            ctx.safe_set_prop(st, "color_gain_highlights", unreal.Vector4(1.02, 1.01, 0.98, 1.0))
            ctx.safe_set_prop(st, "override_bloom_intensity", True)
            ctx.safe_set_prop(st, "bloom_intensity", 0.36)
            ctx.safe_set_prop(st, "override_bloom_threshold", True)
            ctx.safe_set_prop(st, "bloom_threshold", 1.20)
            ctx.safe_set_prop(st, "override_vignette_intensity", True)
            ctx.safe_set_prop(st, "vignette_intensity", 0.24)
            ctx.safe_set_prop(st, "override_scene_fringe_intensity", True)
            ctx.safe_set_prop(st, "scene_fringe_intensity", 0.0)
            ctx.safe_set_prop(st, "override_film_grain_intensity", True)
            ctx.safe_set_prop(st, "film_grain_intensity", 0.04)
            retro_mat = ctx.asset_load(f"{ctx.MAT_MASTER_DIR}/M_PP_Retro540p")
            if retro_mat is not None and hasattr(unreal, "WeightedBlendable") and hasattr(unreal, "WeightedBlendables"):
                # Default weight=0.0 skips fullscreen M_PP_Retro540p pixel shader pass in HD mode;
                # GI.ApplyRetro540p raises weight to 1.0 immediately on BeginPlay if Retro540p is saved ON.
                wb = unreal.WeightedBlendable(weight=0.0, object=retro_mat)
                ctx.safe_set_prop(st, "weighted_blendables", unreal.WeightedBlendables(array=[wb]))
            ctx.safe_set_prop(ppv, "settings", st)

    # 4b) Dress L_MainMenu corridor with purchased 1999 Millennium Dream props (red payphone, photo frames, washbasin, trash bag)
    try:
        import millennium_assets as _ma
        _ma.spawn_main_menu_millennium_props(ctx)
    except Exception as _ma_exc:
        ctx.log_warn(f"[MillenniumAssets] MainMenu dressing skipped: {_ma_exc}")

    # 5) Framed Menu CineCameraActor (angled slightly right so open right 62% showcases the corridor & silhouette!)
    cine_cls = getattr(unreal, "CineCameraActor", unreal.CameraActor)
    cam_loc = (240.0, -34.0, 148.0)
    cam_tgt = (1445.0, 46.0, 128.0)
    cam_rot = ctx.compute_look_at_rotator(cam_loc, cam_tgt)
    cam = ctx.spawn_actor(cine_cls, cam_loc, cam_rot, label="Cam_MainMenu_Hero", folder="03_MenuCamera")
    if cam is not None:
        comp = ctx.safe_get_prop(cam, "camera_component")
        if comp is not None:
            ctx.safe_set_prop(comp, "current_focal_length", 28.0)
            ctx.safe_set_prop(comp, "current_aperture", 2.8)
            ctx.safe_set_prop(comp, "constrain_aspect_ratio", False)

    # 6) Looping 2D Title BGM (SFX_Title_BGM_404) + quiet night rain bed
    audio_map = imported.get("audio", {})
    title_bgm = audio_map.get("SFX_Title_BGM_404") or ctx.asset_load(f"{ctx.AUDIO_DEST_DIR}/SFX_Title_BGM_404")
    if title_bgm is not None:
        ctx.safe_set_prop(title_bgm, "looping", True)
        bgm_act = ctx.spawn_actor(unreal.AmbientSound, (240.0, 0.0, 160.0), label="AMB_MainMenu_TitleBGM", folder="04_MenuAudio")
        if bgm_act is not None:
            ac = ctx.safe_get_prop(bgm_act, "audio_component")
            if ac is not None:
                ac.set_sound(title_bgm)
                ctx.safe_set_prop(ac, "volume_multiplier", 0.72)
                ctx.safe_set_prop(ac, "auto_activate", True)
                ctx.safe_set_prop(ac, "allow_spatialization", False)
                ctx.safe_set_prop(ac, "is_ui_sound", True)

    rain_amb = audio_map.get("AMB_RainCourtyard_Loop") or ctx.asset_load(f"{ctx.AUDIO_DEST_DIR}/AMB_RainCourtyard_Loop")
    if rain_amb is not None:
        ctx.safe_set_prop(rain_amb, "looping", True)
        r_act = ctx.spawn_actor(unreal.AmbientSound, (1400.0, 0.0, 160.0), label="AMB_MainMenu_NightRain", folder="04_MenuAudio")
        if r_act is not None:
            ac = ctx.safe_get_prop(r_act, "audio_component")
            if ac is not None:
                ac.set_sound(rain_amb)
                ctx.safe_set_prop(ac, "volume_multiplier", 0.28)
                ctx.safe_set_prop(ac, "auto_activate", True)
                ctx.safe_set_prop(ac, "allow_spatialization", False)

    # 7) Bind GM_MainMenu to WorldSettings
    gm_menu = bps.get("gm_main_menu")
    if gm_menu is not None:
        u_sub = ctx.get_subsystem("UnrealEditorSubsystem")
        world = u_sub.get_editor_world() if u_sub and hasattr(u_sub, "get_editor_world") else (ell.get_editor_world() if ell and hasattr(ell, "get_editor_world") else None)
        if world is not None:
            ws = world.get_world_settings()
            if ws is not None:
                ctx.safe_set_prop(ws, "default_game_mode", gm_menu.generated_class())
                ctx.log_info("Bound GM_MainMenu to L_MainMenu WorldSettings.")

    # Position editor viewport onto the hero menu corridor
    u_sub = ctx.get_subsystem("UnrealEditorSubsystem")
    if u_sub is not None and hasattr(u_sub, "set_level_viewport_camera_info"):
        try:
            u_sub.set_level_viewport_camera_info(unreal.Vector(*cam_loc), cam_rot)
        except Exception:
            pass

    if level_sub is not None and hasattr(level_sub, "save_current_level"):
        level_sub.save_current_level()
    elif ell is not None and hasattr(ell, "save_current_level"):
        ell.save_current_level()

    ctx.log_info(
        f"Saved lightweight 3D rainy-night Main Menu level {MAIN_MENU_MAP_PATH} ({spawned_arch} corridor meshes + Lin Suqiu silhouette + Title BGM)."
    )

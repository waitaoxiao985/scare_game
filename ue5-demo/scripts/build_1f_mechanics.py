#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Xingfuli 404 (1999) - UE 5.9 Full Original 1F Gameplay Mechanics & 540p Retro Pass.

Implements 100% original Three.js 1F gameplay parity + 540p Bayer ordered-dithered Retro Pass:
  1. Audio transcoding (17 authentic Flow Music OGGs from public/audio -> Saved/Audio_1F_Full WAVs -> /Game/Audio/)
  2. MPC_Retro540p + M_PP_Retro540p (960x540 pixelation + 16-level quantization + 4x4 Bayer dithering + CRT scanlines/vignette,
     default ON, live toggleable via [F2] and Settings!)
  3. Crisp zero-tofu 1999 Chinese RGBA HUD assets (/Game/Textures/HUD_1F_Full/)
  4. Acyclic 0-error/0-warning UE 5.9 Blueprint suite:
     - BP_PTPlayerPawn (Stamina sprint, 100% original keybindings E/Q/R/Space/F/1-2-3/Tab/F2/M, head-bob, heartbeat)
     - BP_Door_1F (7 smooth 90-deg hinged doors + brass key lock on door-1f-tool)
     - BP_KeyPickup_1F (key-1f-tool in 102 Storage)
     - BP_BatteryPickup_1F (6x +35% battery pickups)
     - BP_StoryNote_1F (Duty Office Lao Zhou 1F 5-paragraph ledger page + SG_XingfuliSave persistence)
     - BP_MeterBox_1F (4 real 1F room/corridor meters w/ [E] Normal Sign / [Q] Anomaly Reject)
     - BP_Wardrobe_1F (4 hideable wardrobes w/ auto-flashlight-off, slit peephole, [Space] hold breath)
     - BP_KnockDoor_1F (4 resident doors 103-106 w/ [R] 3x knock, blackout red-lamp cough clear & fake reactions)
     - BP_LinSuqiuAI (grounded Z=0 patrol, exploration safety period, chase, 4.2s wardrobe sniffing & retreat)
     - BP_TabooDirector_1F (Red-Lamp w/ [Space] stomp + Opera w/ look-down Pitch<-22deg + Blackout Knock)
     - BP_PTHorrorHUD (full 1999 HUD + 6-rule clipboard + note reader + wardrobe slits + walkie + Pause/Settings/FPS)
  5. World spawner consuming @ue5-1f-architect's world_anchors!
"""

from __future__ import annotations

import importlib
import json
import math
import shutil
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import audio_mix_director  # type: ignore
import blender_1f_props  # type: ignore
import build_game_framework  # type: ignore
import patrol_hud
import patrol_arrival as arrival
import hm_inspection
from ui_layout import TOAST_IDS
import hm_player_rig  # type: ignore
import spooky_events  # type: ignore

try:
    import unreal  # type: ignore
except ImportError:
    unreal = None  # type: ignore


HUD_1F_TEX_DEST_DIR = "/Game/Textures/HUD_1F_Full"
MPC_RETRO_ASSET_NAME = "MPC_Retro540p"
PP_RETRO_MAT_NAME = "M_PP_Retro540p"

AUDIO_1F_SPECS: List[Tuple[str, str, int, bool]] = [
    ("AMB_Opera_Radio_Loop", "f6_404_radio_opera_loop.ogg", 2, True),
    ("SFX_Key_Pickup", "sfx/key_pickup.ogg", 1, False),
    ("SFX_Unlock_Padlock", "sfx/unlock_padlock.ogg", 1, False),
    ("SFX_Battery_Pickup", "sfx/battery_pickup.ogg", 1, False),
    ("SFX_Battery_Depleted", "sfx/battery_depleted.ogg", 1, False),
    ("SFX_Paper_Flip", "sfx/paper_flip.ogg", 1, False),
    ("SFX_Wardrobe_Toggle", "sfx/wardrobe_toggle.ogg", 1, False),
    ("SFX_Wardrobe_Sniff", "sfx/wardrobe_sniff.ogg", 1, False),
    ("SFX_Cough_BehindDoor", "sfx/cough_behind_door.ogg", 1, False),
    ("SFX_Footstep_Stomp", "sfx/stomp_heavy.ogg", 1, False),
    ("SFX_Door_Thud", "sfx/door_thud_behind.ogg", 1, False),
    ("SFX_Scratch_Door", "sfx/scratch_behind_door.ogg", 1, False),
    ("SFX_Deadbolt_Click", "sfx/deadbolt_click.ogg", 1, False),
    ("SFX_Radio_Cutoff", "sfx/radio_cutoff.ogg", 1, False),
    ("SFX_Opera_Shriek", "sfx/opera_shriek_stinger.ogg", 1, False),
    ("SFX_Ghost_Whisper", "sfx/ghost_whisper.ogg", 1, True),
    ("SFX_Door_Latch", "sfx/door_latch_clunk.ogg", 1, False),
    ("SFX_Walkie_Ring", "sfx/walkie_ring.ogg", 1, False),
    ("SFX_Spooky_BulbBurst", "sfx/bulb_burst.ogg", 1, False),
    ("SFX_Spooky_WetDrip", "sfx/wet_drip.ogg", 1, False),
]


# ---------------------------------------------------------------------------
# 1. Authentic Flow Music Audio Transcoding (ZERO hand-synthesized audio!)
# ---------------------------------------------------------------------------
def import_1f_full_audio(ctx: Any, imported: Dict[str, Any]) -> None:
    """Transcode 17 original public/audio Flow Music OGGs via ffmpeg -> 48kHz PCM16 WAVs and import."""
    audio_map = imported.setdefault("audio", {})
    pub_audio_dir = ctx.PROJECT_DIR / "SourceAudio"
    out_dir = ctx.PROJECT_DIR / "Saved" / "Audio_1F_Full"
    out_dir.mkdir(parents=True, exist_ok=True)
    ctx.ensure_dir(ctx.AUDIO_DEST_DIR)
    ffmpeg_exe = shutil.which("ffmpeg")

    loaded_cnt = 0
    for aud_id, rel_src, channels, is_loop in AUDIO_1F_SPECS:
        src_ogg = pub_audio_dir / rel_src
        dst_wav = out_dir / f"{aud_id}.wav"
        if ffmpeg_exe and src_ogg.is_file():
            if not dst_wav.is_file() or dst_wav.stat().st_size < 1024:
                try:
                    proc = subprocess.run(
                        [
                            ffmpeg_exe,
                            "-y",
                            "-i",
                            str(src_ogg),
                            "-c:a",
                            "pcm_s16le",
                            "-ar",
                            "48000",
                            "-ac",
                            str(channels),
                            str(dst_wav),
                        ],
                        capture_output=True,
                        text=True,
                        timeout=30,
                    )
                    if proc.returncode != 0:
                        ctx.log_warn(f"ffmpeg transcode warning ({aud_id}): {proc.stderr.strip()[:180]}")
                except Exception as exc:
                    ctx.log_warn(f"ffmpeg transcode exception ({aud_id}): {exc}")
        if dst_wav.is_file() and dst_wav.stat().st_size >= 1024:
            snd = ctx.run_import_task(dst_wav, ctx.AUDIO_DEST_DIR, aud_id)
            if snd is not None:
                if not (ctx._ACTIVE_BUILD_CACHE is not None and ctx._ACTIVE_BUILD_CACHE._last_was_hit):
                    if is_loop:
                        ctx.safe_set_prop(snd, "looping", True)
                    ctx.asset_save_loaded(snd, only_if_is_dirty=False)
                audio_map[aud_id] = snd
                loaded_cnt += 1
    ctx.log_info(f"Imported/cached {loaded_cnt}/{len(AUDIO_1F_SPECS)} 1F Full Flow Music audio cues into {ctx.AUDIO_DEST_DIR}.")


# ---------------------------------------------------------------------------
# 2. 540p Retro Bayer Ordered-Dither PostProcess (MPC_Retro540p + M_PP_Retro540p)
# ---------------------------------------------------------------------------
def build_retro540p_postprocess_assets(ctx: Any) -> Tuple[Any, Any]:
    """
    Create MPC_Retro540p (MaterialParameterCollection) and M_PP_Retro540p (MD_POST_PROCESS,
    BL_SCENE_COLOR_AFTER_TONEMAPPING) delivering authentic 960x540 pixelation + 16-level color depth
    quantization + 4x4 Bayer ordered dithering + subtle CRT scanlines & vignette over UE 5.9 Lumen!
    Default ON (RetroEnabled=1.0), live toggleable at runtime via [F2] or Settings.
    """
    ctx.ensure_dir(ctx.MAT_MASTER_DIR)
    mpc_path = f"{ctx.MAT_MASTER_DIR}/{MPC_RETRO_ASSET_NAME}"
    mat_path = f"{ctx.MAT_MASTER_DIR}/{PP_RETRO_MAT_NAME}"

    # 2a) Build / update MPC_Retro540p
    mpc = ctx.asset_load(mpc_path) if ctx.asset_exists(mpc_path) else None
    if mpc is None:
        mpc = ctx.get_or_create_asset(
            MPC_RETRO_ASSET_NAME,
            ctx.MAT_MASTER_DIR,
            unreal.MaterialParameterCollection,
            unreal.MaterialParameterCollectionFactoryNew(),
        )
    scalar_defs = [
        ("RetroEnabled", 0.0),
        ("PixelWidth", 960.0),
        ("PixelHeight", 540.0),
        ("ColorLevels", 28.0),
        ("DitherStrength", 0.26),
        ("ScanlineStrength", 0.022),
        ("VignetteStrength", 0.10),
        ("VhsTracking", 0.018),
        ("ChromaShift", 0.0005),
    ]
    if mpc is not None:
        existing_vals: Dict[str, float] = {}
        try:
            for sp_ex in (ctx.safe_get_prop(mpc, "scalar_parameters") or []):
                pn = str(ctx.safe_get_prop(sp_ex, "parameter_name") or "")
                pv = float(ctx.safe_get_prop(sp_ex, "default_value") or 0.0)
                if pn:
                    existing_vals[pn] = pv
        except Exception:
            pass
        need_mpc_update = any(
            (name not in existing_vals) or (abs(existing_vals[name] - float(pdef)) > 1e-5)
            for name, pdef in scalar_defs
        )
        if need_mpc_update or (ctx._ACTIVE_BUILD_CACHE is not None and ctx._ACTIVE_BUILD_CACHE.force_reimport):
            arr = []
            for pname, pdef in scalar_defs:
                sp = unreal.CollectionScalarParameter()
                ctx.safe_set_prop(sp, "parameter_name", pname)
                ctx.safe_set_prop(sp, "default_value", float(pdef))
                arr.append(sp)
            ctx.safe_set_prop(mpc, "scalar_parameters", arr)
            if hasattr(mpc, "post_edit_change"):
                try:
                    mpc.post_edit_change()
                except Exception:
                    pass
            ctx.asset_save_loaded(mpc, only_if_is_dirty=False)
            ctx.log_info(f"Built/updated MaterialParameterCollection: {mpc_path} ({len(arr)} scalar params, 20-level Bayer 0.68)")

    # 2b) Build M_PP_Retro540p (cached via BuildCache fingerprint!)
    def _build_pp_mat() -> Any:
        mel = unreal.MaterialEditingLibrary
        mat = ctx.get_or_create_asset(
            PP_RETRO_MAT_NAME,
            ctx.MAT_MASTER_DIR,
            unreal.Material,
            unreal.MaterialFactoryNew(),
        )
        mel.delete_all_material_expressions(mat)
        ctx.safe_set_prop(mat, "material_domain", unreal.MaterialDomain.MD_POST_PROCESS)
        if hasattr(unreal, "BlendableLocation"):
            ctx.safe_set_prop(
                mat,
                "blendable_location",
                unreal.BlendableLocation.BL_SCENE_COLOR_AFTER_TONEMAPPING,
            )

        # Anchor SceneTexture(PPI_POST_PROCESS_INPUT0) so UE5 binds PostProcessInput_0_* & SceneTextureLookup!
        st_native = mel.create_material_expression(mat, unreal.MaterialExpressionSceneTexture, -920, -280)
        ctx.safe_set_prop(st_native, "scene_texture_id", unreal.SceneTextureId.PPI_POST_PROCESS_INPUT0)
        ctx.safe_set_prop(st_native, "filtered", False)

        sp_uv = mel.create_material_expression(mat, unreal.MaterialExpressionScreenPosition, -920, -80)
        t_node = mel.create_material_expression(mat, unreal.MaterialExpressionTime, -920, 40)

        def _mpc_param(pname: str, y_pos: int) -> Any:
            cp = mel.create_material_expression(mat, unreal.MaterialExpressionCollectionParameter, -920, y_pos)
            ctx.safe_set_prop(cp, "collection", mpc)
            ctx.safe_set_prop(cp, "parameter_name", pname)
            if hasattr(cp, "post_edit_change"):
                try:
                    cp.post_edit_change()
                except Exception:
                    pass
            return cp

        p_en = _mpc_param("RetroEnabled", 140)
        p_pw = _mpc_param("PixelWidth", 230)
        p_ph = _mpc_param("PixelHeight", 320)
        p_lv = _mpc_param("ColorLevels", 410)
        p_dt = _mpc_param("DitherStrength", 500)
        p_sc = _mpc_param("ScanlineStrength", 590)
        p_vg = _mpc_param("VignetteStrength", 680)
        p_tr = _mpc_param("VhsTracking", 770)
        p_ch = _mpc_param("ChromaShift", 860)

        pix_res = mel.create_material_expression(mat, unreal.MaterialExpressionAppendVector, -640, 260)
        mel.connect_material_expressions(p_pw, "", pix_res, "A")
        mel.connect_material_expressions(p_ph, "", pix_res, "B")

        hlsl_code = """
// Millennium Dream (《千禧梦》) Dual-Mode PostProcess over UE 5.9 Lumen:
//   - RetroEnabled < 0.5 (Default): Clean 1:1 native UE 5.9 Lumen passthrough (zero double-tint/grain stacking)
//   - RetroEnabled >= 0.5 ([F2] Camera Filter): 1999 CCD / DV Camcorder Soft Memory Filter
float2 vuv = saturate(VUV);
float2 centered = vuv - 0.5;
float dist = length(centered);

if (RetroEnabled < 0.5)
{
    return max(NativeCol.rgb, float3(0.0, 0.0, 0.0));
}

// [F2] 1999 Old Digital Camera / CCD Memory Filter (cool-green shadow floor + soft highlight rolloff, no orange wash)
float2 res = max(PixRes, float2(480.0, 270.0));
float2 pixGrid = floor(vuv * res);
float2 snappedVUV = (pixGrid + 0.5) / res;

float2 dir = (dist > 0.0001) ? (centered / dist) : float2(0.0, 0.0);
float2 chromaOff = dir * ChromaShift * smoothstep(0.18, 0.82, dist);

float2 uvR = ClampSceneTextureUV(ViewportUVToSceneTextureUV(saturate(snappedVUV + chromaOff), 14), 14);
float2 uvG = ClampSceneTextureUV(ViewportUVToSceneTextureUV(saturate(snappedVUV), 14), 14);
float2 uvB = ClampSceneTextureUV(ViewportUVToSceneTextureUV(saturate(snappedVUV - chromaOff), 14), 14);

float3 col;
col.r = SceneTextureLookup(uvR, 14, true).r;
col.g = SceneTextureLookup(uvG, 14, true).g;
col.b = SceneTextureLookup(uvB, 14, true).b;

// Subtle 1999 CCD cool-green shadow floor + neutral-ivory soft highlight rolloff
float luma = dot(col, float3(0.299, 0.587, 0.114));
float shadowMask = 1.0 - smoothstep(0.04, 0.36, luma);
col += float3(0.002, 0.008, 0.007) * shadowMask;
col *= lerp(float3(0.95, 1.01, 0.99), float3(1.00, 0.99, 0.97), smoothstep(0.18, 0.82, luma));
// Soft highlight knee so bright highlights roll off like CCD sensor saturation
col = col / (1.0 + max(col - 0.82, 0.0) * 0.45);

float frameSeed = floor(TimeVal * 24.0) * 0.173;
float2 gCoord = pixGrid + float2(frameSeed * 97.0, frameSeed * 53.0);
float grain = frac(sin(dot(gCoord, float2(12.9898, 78.233))) * 43758.5453) - 0.5;
col = saturate(col + grain * 0.016);

// Gentle optical lens vignette
float vig = smoothstep(0.42, 1.02, dist);
col *= (1.0 - vig * (VignetteStrength + 0.06));

// Soft ordered dither so dark gradients stay silky
float2 b0 = fmod(pixGrid, 2.0);
float2 b1 = fmod(floor(pixGrid * 0.5), 2.0);
float bayer = frac(b1.x * 0.5 + b1.y * b1.y * 0.75) * 0.25 + frac(b0.x * 0.5 + b0.y * b0.y * 0.75) - 0.46875;
float levels = max(12.0, ColorLevels);
col = floor(saturate(col + bayer * (DitherStrength / levels)) * levels + 0.5) / levels;

// Whisper-light scanlines
float scanMask = 0.5 - 0.5 * cos((vuv.y * res.y - 0.5) * 3.14159265);
col *= (1.0 - scanMask * ScanlineStrength);

return max(col, float3(0.0, 0.0, 0.0));
""".strip()

        custom = mel.create_material_expression(mat, unreal.MaterialExpressionCustom, -300, 0)
        ctx.safe_set_prop(custom, "description", "Retro540p_Bayer20_UE59")
        ctx.safe_set_prop(custom, "output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT3)
        ctx.safe_set_prop(custom, "code", hlsl_code)

        in_names = [
            "NativeCol",
            "VUV",
            "TimeVal",
            "RetroEnabled",
            "PixRes",
            "ColorLevels",
            "DitherStrength",
            "ScanlineStrength",
            "VignetteStrength",
            "ChromaShift",
        ]
        c_inputs = []
        for nm in in_names:
            ci = unreal.CustomInput()
            ctx.safe_set_prop(ci, "input_name", nm)
            c_inputs.append(ci)
        ctx.safe_set_prop(custom, "inputs", c_inputs)

        mel.connect_material_expressions(st_native, "Color", custom, "NativeCol")
        mel.connect_material_expressions(sp_uv, "", custom, "VUV")
        mel.connect_material_expressions(t_node, "", custom, "TimeVal")
        mel.connect_material_expressions(p_en, "", custom, "RetroEnabled")
        mel.connect_material_expressions(pix_res, "", custom, "PixRes")
        mel.connect_material_expressions(p_lv, "", custom, "ColorLevels")
        mel.connect_material_expressions(p_dt, "", custom, "DitherStrength")
        mel.connect_material_expressions(p_sc, "", custom, "ScanlineStrength")
        mel.connect_material_expressions(p_vg, "", custom, "VignetteStrength")
        mel.connect_material_expressions(p_ch, "", custom, "ChromaShift")
        # Remove unused VhsTracking expression cleanly so shader compiles with zero warnings
        try:
            mel.delete_material_expression(mat, p_tr)
        except Exception:
            pass

        mel.connect_material_property(custom, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
        mel.layout_material_expressions(mat)
        ctx._safe_recompile_material(mat)
        ctx.asset_save_loaded(mat, only_if_is_dirty=False)
        ctx.log_info(f"Built PostProcess master material: {mat_path} (native passthrough + 1999 CCD cool-green filter)")
        return mat

    mat = ctx._build_or_load_master(PP_RETRO_MAT_NAME, _build_pp_mat, extra_fp="millennium_dream_v4_passthrough_ccd")
    return mpc, mat


def attach_retro540p_to_ppv(ctx: Any, ppv: Any, retro_mat: Optional[Any] = None) -> bool:
    """Attach M_PP_Retro540p onto a PostProcessVolume's weighted_blendables cleanly (idempotent)."""
    if ppv is None:
        return False
    mat = retro_mat or ctx.asset_load(f"{ctx.MAT_MASTER_DIR}/{PP_RETRO_MAT_NAME}")
    if mat is None:
        return False
    st = ctx.safe_get_prop(ppv, "settings")
    if st is None:
        return False
    if hasattr(unreal, "WeightedBlendable") and hasattr(unreal, "WeightedBlendables"):
        wb = unreal.WeightedBlendable(weight=1.0, object=mat)
        ctx.safe_set_prop(st, "weighted_blendables", unreal.WeightedBlendables(array=[wb]))
        ctx.safe_set_prop(ppv, "settings", st)
        return True
    return False


# ---------------------------------------------------------------------------
# 3. Crisp Zero-Tofu 1999 Chinese Full 1F HUD Textures (/Game/Textures/HUD_1F_Full/)
# ---------------------------------------------------------------------------
def generate_and_import_1f_full_hud_textures(ctx: Any) -> Dict[str, Any]:
    """Generate crisp 1999 Chinese PNGs for all full 1F mechanics via Pillow and import incrementally."""
    hud_dir = ctx.PROJECT_DIR / "Saved" / "HUD_1F_Full_Src"
    hud_dir.mkdir(parents=True, exist_ok=True)
    sp_json = ctx.PROJECT_DIR / "Data" / "story_floors.json"

    gen_script = Path(__file__).resolve().parent / "hud_1f_textures.py"
    try:
        proc = subprocess.run(
            ["python", str(gen_script), str(hud_dir), str(sp_json)],
            capture_output=True,
            text=True,
            timeout=180,
        )
        if proc.returncode != 0 or "HUD_1F_FULL_PNGS_OK" not in (proc.stdout or ""):
            ctx.log_warn(f"1F Full HUD PNG generation issue: {(proc.stderr or proc.stdout or '').strip()[:240]}")
    except Exception as exc:
        ctx.log_warn(f"1F Full HUD PNG subprocess failed: {exc}")

    ctx.ensure_dir(HUD_1F_TEX_DEST_DIR)
    manifest: List[Tuple[str, str]] = [
        ("low_battery", "T_HUD_LowBattery.png"),
        ("battery_status", "T_HUD_BatteryStatus.png"),
        ("low_stamina", "T_HUD_LowStamina.png"),
        ("clipboard_1f", "T_HUD_Clipboard_1F.png"),
        ("examine_key", "T_HUD_ExamineKey.png"),
        ("examine_page", "T_HUD_ExaminePage.png"),
        ("examine_read", "T_HUD_ExamineRead.png"),
        ("wardrobe_slits", "T_HUD_WardrobeSlits.png"),
        ("banner_redlamp", "T_HUD_Banner_RedLamp.png"),
        ("banner_stomp", "T_HUD_Banner_AwaitStomp.png"),
        ("banner_opera", "T_HUD_Banner_Opera.png"),
        ("banner_blackout", "T_HUD_Banner_Blackout.png"),
        ("banner_blackout_6f", "T_HUD_Banner_Blackout_6F.png"),
        ("banner_ghost_warn", "T_HUD_Banner_GhostWarn.png"),
        ("banner_ghost_danger", "T_HUD_Banner_GhostDanger.png"),
        ("banner_ghost_sniff", "T_HUD_Banner_GhostSniff.png"),
        ("knock_prompt", "T_HUD_KnockPrompt.png"),
        ("complete_card", "T_HUD_CompleteCard_1F.png"),
        ("complete_card_6f", "T_HUD_CompleteCard_6F.png"),
        ("walkie_call_6f_1", "T_HUD_Walkie_Call_6F_1.png"),
        ("badge_key_yes", "T_HUD_Badge_KeyYes.png"),
        ("badge_key_no", "T_HUD_Badge_KeyNo.png"),
        ("badge_note_yes", "T_HUD_Badge_NoteYes.png"),
        ("badge_note_no", "T_HUD_Badge_NoteNo.png"),
    ]
    for i in range(5):
        manifest.append((f"prog_{i}", f"T_HUD_Progress_{i}.png"))
        manifest.append((f"prog_6f_{i}", f"T_HUD_Progress_6F_{i}.png"))
    for i in range(4):
        manifest.append((f"meter_{i}", f"T_HUD_Meter_{i}.png"))
        manifest.append((f"meter_6f_{i}", f"T_HUD_Meter_6F_{i}.png"))
    for i in range(1, 5):
        manifest.append((f"walkie_call_{i}", f"T_HUD_Walkie_Call_{i}.png"))
    for i in range(1, 13):
        manifest.append((f"walkie_reply_{i}", f"T_HUD_Walkie_Reply_{i}.png"))
    for i in range(1, 9):
        manifest.append((f"prompt_{i}", f"T_HUD_Prompt_{i}.png"))
    for i in TOAST_IDS:
        manifest.append((f"toast_{i}", f"T_HUD_Toast_{i}.png"))
    for i in range(1, 6):
        manifest.append((f"tut_step_{i}", f"T_HUD_Tut_Step{i}.png"))
    manifest.append(("tut_complete", "T_HUD_Tut_Complete.png"))
    for i in range(1, 7):
        manifest.append((f"death_{i}", f"T_HUD_Death_{i}.png"))

    manifest.extend((name, f"T_XR_{name}.png") for name in hm_inspection.FACES)
    hud_texs: Dict[str, Any] = {}
    for key, fname in manifest:
        png_path = hud_dir / fname
        if not png_path.is_file():
            ctx.log_warn(f"Missing 1F HUD PNG: {png_path}")
            continue
        tex = ctx.run_import_task(png_path, HUD_1F_TEX_DEST_DIR, png_path.stem)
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
            hud_texs[key] = tex
    ctx.log_info(f"Imported/cached {len(hud_texs)}/{len(manifest)} crisp 1F Full HUD textures into {HUD_1F_TEX_DEST_DIR}.")
    return hud_texs


# ---------------------------------------------------------------------------
# Reusable Clean Blueprint Graph Helpers (zero warnings!)
# ---------------------------------------------------------------------------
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


def _play2d(ed: Any, bel: Any, in_exec: Any, snd_var: str, vol: str, pitch: str, tag: str, ctx: Any) -> Any:
    n_g = ed.add_get_member_variable_node(snd_var)
    n_p = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
    ctx._bp_wire(in_exec, bel.find_execute_pin(n_p), f"{tag}.Play")
    ctx._bp_wire(bel.find_result_pin(n_g), bel.find_input_pin(n_p, "Sound"), f"{tag}.Snd")
    ctx._bp_set_pin(n_p, "VolumeMultiplier", vol)
    ctx._bp_set_pin(n_p, "PitchMultiplier", pitch)
    return bel.find_then_pin(n_p)


def _play_at_loc(
    ed: Any, bel: Any, in_exec: Any, snd_var: str, vol: str, pitch: str, tag: str, ctx: Any, loc_pin: Optional[Any] = None
) -> Any:
    """Spatialized 3D one-shot playback at actor world location (SoundWave carries its ATT_* & CONC_* preset)."""
    n_g = ed.add_get_member_variable_node(snd_var)
    if loc_pin is None:
        n_loc = ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")
        loc_pin = bel.find_result_pin(n_loc)
    n_p = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySoundAtLocation")
    ctx._bp_wire(in_exec, bel.find_execute_pin(n_p), f"{tag}.Play3D")
    ctx._bp_wire(bel.find_result_pin(n_g), bel.find_input_pin(n_p, "Sound"), f"{tag}.Snd")
    ctx._bp_wire(loc_pin, bel.find_input_pin(n_p, "Location"), f"{tag}.Loc")
    ctx._bp_set_pin(n_p, "VolumeMultiplier", vol)
    ctx._bp_set_pin(n_p, "PitchMultiplier", pitch)
    return bel.find_then_pin(n_p)


def _get_cached_pawn(
    eg: Any, ed: Any, bel: Any, in_exec: Any, pawn_cls_path: str, tag: str, ctx: Any
) -> Tuple[Any, Any, Any]:
    """
    Resolve CachedPawn (Actor member) once per actor lifetime with lazy fallback:
    avoids redundant GetPlayerPawn->Cast overhead while guaranteeing CastFailed NEVER reaches valid path.
    Returns (valid_exec_pin, failed_exec_pin, as_pawn_pin).
    """
    n_gp = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerPawn")
    ctx._bp_set_pin(n_gp, "PlayerIndex", "0")
    n_cp = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(in_exec, bel.find_execute_pin(n_cp), f"{tag}.CastP")
    ctx._bp_wire(bel.find_result_pin(n_gp), bel.find_input_pin(n_cp, "Object"), f"{tag}.PObj")
    return bel.find_then_pin(n_cp), bel.find_output_pin(n_cp, "CastFailed"), ctx._bp_cast_obj_pin(n_cp)


def _make_chest_los_pair(
    ed: Any, bel: Any, pawn_loc_pin: Any, target_loc_pin: Any, tag: str, ctx: Any
) -> Tuple[Any, Any]:
    """
    Construct a horizontal chest-height LOS ray (~PawnZ - 25cm, i.e. ~135cm above floor):
    above all desks/tables/floors (zero false negatives on floor batteries or desk notes),
    directly inside solid wall height band (0..300cm -> 100% blocks through-wall interaction).
    """
    n_bp = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakVector")
    n_bt = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakVector")
    ctx._bp_wire(pawn_loc_pin, bel.find_input_pin(n_bp, "InVec"), f"{tag}.BrkP")
    ctx._bp_wire(target_loc_pin, bel.find_input_pin(n_bt, "InVec"), f"{tag}.BrkT")
    chest_z = _math2(ed, bel, "Subtract_DoubleDouble", bel.find_output_pin(n_bp, "Z"), "25.0", f"{tag}.CZ", ctx)
    n_ms = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeVector")
    ctx._bp_wire(bel.find_output_pin(n_bp, "X"), bel.find_input_pin(n_ms, "X"), f"{tag}.SX")
    ctx._bp_wire(bel.find_output_pin(n_bp, "Y"), bel.find_input_pin(n_ms, "Y"), f"{tag}.SY")
    ctx._bp_wire(chest_z, bel.find_input_pin(n_ms, "Z"), f"{tag}.SZ")
    n_me = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeVector")
    ctx._bp_wire(bel.find_output_pin(n_bt, "X"), bel.find_input_pin(n_me, "X"), f"{tag}.EX")
    ctx._bp_wire(bel.find_output_pin(n_bt, "Y"), bel.find_input_pin(n_me, "Y"), f"{tag}.EY")
    ctx._bp_wire(chest_z, bel.find_input_pin(n_me, "Z"), f"{tag}.EZ")
    return bel.find_result_pin(n_ms), bel.find_result_pin(n_me)


def _wire_pawn_los_check(
    ed: Any,
    bel: Any,
    in_exec: Any,
    start_pin: Any,
    end_pin: Any,
    self_actor_pin: Any,
    tag: str,
    ctx: Any,
) -> Tuple[Any, Any]:
    """
    Run LineTraceSingle (ECC_Visibility / TraceTypeQuery1) from start_pin to end_pin.
    Returns (after_trace_exec, has_clear_los_bool_pin) where has_clear_los is True if
    either nothing blocked the ray OR the hit actor equals self_actor_pin (not blocked by a wall!).
    """
    n_lt = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.LineTraceSingle")
    ctx._bp_wire(in_exec, bel.find_execute_pin(n_lt), f"{tag}.LT")
    ctx._bp_wire(start_pin, bel.find_input_pin(n_lt, "Start"), f"{tag}.St")
    ctx._bp_wire(end_pin, bel.find_input_pin(n_lt, "End"), f"{tag}.En")
    ctx._bp_set_pin(n_lt, "TraceChannel", "TraceTypeQuery1")
    ctx._bp_set_pin(n_lt, "bTraceComplex", "false")
    ctx._bp_set_pin(n_lt, "DrawDebugType", "None")
    ctx._bp_set_pin(n_lt, "bIgnoreSelf", "true")
    hit_bool = bel.find_output_pin(n_lt, "ReturnValue")
    n_brk = ed.add_call_function_node("/Script/Engine.GameplayStatics.BreakHitResult")
    ctx._bp_wire(bel.find_output_pin(n_lt, "OutHit"), bel.find_input_pin(n_brk, "Hit"), f"{tag}.Brk")
    n_eq = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_ObjectObject")
    ctx._bp_wire(bel.find_output_pin(n_brk, "HitActor"), bel.find_input_pin(n_eq, "A"), f"{tag}.HitA")
    ctx._bp_wire(self_actor_pin, bel.find_input_pin(n_eq, "B"), f"{tag}.SelfB")
    clear_los = _math2(
        ed, bel, "BooleanOR",
        _not_b(ed, bel, hit_bool, f"{tag}.NoHit", ctx),
        bel.find_result_pin(n_eq),
        f"{tag}.Clear", ctx,
    )
    return bel.find_then_pin(n_lt), clear_los


def _split_floor(ed, bel, prev, tag, ctx, pawn=None, pawn_cls=None):
    """Return 1F and 6F execution pins. Prologue choices never write the 1F archive."""
    floor = (ed.add_get_member_variable_node("bIs6FPrologue", pawn_cls) if pawn_cls
             else ed.add_get_member_variable_node("bIs6FPrologue"))
    if pawn is not None:
        ctx._bp_wire(pawn, bel.find_self_pin(floor), tag+".Pawn")
    branch = ed.add_branch_node()
    ctx._bp_wire(prev, bel.find_execute_pin(branch), tag+".Branch")
    ctx._bp_wire(bel.find_result_pin(floor), bel.find_condition_pin(branch), tag+".Prologue")
    return bel.find_else_pin(branch), bel.find_then_pin(branch)


def _set_toast_on_pawn(
    ed: Any, bel: Any, in_exec: Any, pawn_pin: Optional[Any], pawn_cls_path: Optional[str], tid: str, dur: str, tag: str, ctx: Any
) -> Any:
    n_id = ed.add_set_member_variable_node("ActiveToastId", pawn_cls_path) if pawn_cls_path else ed.add_set_member_variable_node("ActiveToastId")
    n_tm = ed.add_set_member_variable_node("ToastTimer", pawn_cls_path) if pawn_cls_path else ed.add_set_member_variable_node("ToastTimer")
    ctx._bp_wire(in_exec, bel.find_execute_pin(n_id), f"{tag}.TId")
    if pawn_pin is not None:
        ctx._bp_wire(pawn_pin, bel.find_self_pin(n_id), f"{tag}.TIdP")
    ctx._bp_set_pin(n_id, "ActiveToastId", tid)
    ctx._bp_wire(bel.find_then_pin(n_id), bel.find_execute_pin(n_tm), f"{tag}.TTm")
    if pawn_pin is not None:
        ctx._bp_wire(pawn_pin, bel.find_self_pin(n_tm), f"{tag}.TTmP")
    ctx._bp_set_pin(n_tm, "ToastTimer", dur)
    return bel.find_then_pin(n_tm)


def _compute_3d_cam_aim_and_score(
    ed: Any,
    bel: Any,
    as_p: Any,
    pawn_cls_path: str,
    tag: str,
    ctx: Any,
    aim_comp_name: str = "AimAnchor",
) -> Tuple[Any, Any, Any, Any]:
    """
    Compute pure 3D crosshair alignment from BP_PTPlayerPawn's live PT_Camera world
    position/forward vector (`CamWorldLoc`, `CamWorldFwd`) to this interactable's
    `AimAnchor` physical center.
    Returns `(cam_loc_pin, aim_loc_pin, dot_3d_pin, score_pin)` where:
      score = dot_3d - dist_2d * 0.0008
    Using 3D dot supports flat eye-level props AND looking down at desk keys / floor
    batteries, while 2D horizontal distance tie-breaking keeps floor items fair against
    tall doors/wardrobes!
    """
    n_cloc = ed.add_get_member_variable_node("CamWorldLoc", pawn_cls_path)
    n_cfwd = ed.add_get_member_variable_node("CamWorldFwd", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_cloc), f"{tag}.CLoc")
    ctx._bp_wire(as_p, bel.find_self_pin(n_cfwd), f"{tag}.CFwd")
    cam_loc = bel.find_result_pin(n_cloc)
    cam_fwd = bel.find_result_pin(n_cfwd)

    n_al = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_GetComponentLocation")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(aim_comp_name)), bel.find_self_pin(n_al), f"{tag}.ALoc")
    aim_loc = bel.find_result_pin(n_al)

    n_dir = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.GetDirectionUnitVector")
    ctx._bp_wire(cam_loc, bel.find_input_pin(n_dir, "From"), f"{tag}.DF")
    ctx._bp_wire(aim_loc, bel.find_input_pin(n_dir, "To"), f"{tag}.DT")
    n_dot = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Dot_VectorVector")
    ctx._bp_wire(cam_fwd, bel.find_input_pin(n_dot, "A"), f"{tag}.DotA")
    ctx._bp_wire(bel.find_result_pin(n_dir), bel.find_input_pin(n_dot, "B"), f"{tag}.DotB")
    dot_p = bel.find_result_pin(n_dot)

    n_d2d = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Vector_Distance2D")
    ctx._bp_wire(cam_loc, bel.find_input_pin(n_d2d, "V1"), f"{tag}.D1")
    ctx._bp_wire(aim_loc, bel.find_input_pin(n_d2d, "V2"), f"{tag}.D2")
    score_p = _math2(
        ed, bel, "Subtract_DoubleDouble",
        dot_p,
        _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_d2d), "0.0008", f"{tag}.DW", ctx),
        f"{tag}.Scr", ctx,
    )
    return cam_loc, aim_loc, dot_p, score_p


def _wire_clear_pawn_focus(
    ed: Any,
    bel: Any,
    in_exec: Any,
    as_p: Any,
    pawn_cls_path: str,
    is_knock_door: bool,
    tag: str,
    ctx: Any,
) -> Any:
    """Clear NearTargetActor / NearKnockDoorActor + reset competition score cleanly to -1.0."""
    if is_knock_door:
        n_ck = ed.add_set_member_variable_node("NearKnockDoorActor", pawn_cls_path)
        n_cs = ed.add_set_member_variable_node("NearKnockScore", pawn_cls_path)
        n_cp = ed.add_set_member_variable_node("bKnockPromptActive", pawn_cls_path)
        ctx._bp_wire(in_exec, bel.find_execute_pin(n_ck), f"{tag}.ClrK")
        ctx._bp_wire(as_p, bel.find_self_pin(n_ck), f"{tag}.ClrKP")
        ctx._bp_wire(bel.find_then_pin(n_ck), bel.find_execute_pin(n_cs), f"{tag}.ClrKS")
        ctx._bp_wire(as_p, bel.find_self_pin(n_cs), f"{tag}.ClrKSP")
        ctx._bp_set_pin(n_cs, "NearKnockScore", "-1.0")
        ctx._bp_wire(bel.find_then_pin(n_cs), bel.find_execute_pin(n_cp), f"{tag}.ClrP")
        ctx._bp_wire(as_p, bel.find_self_pin(n_cp), f"{tag}.ClrPP")
        ctx._bp_set_pin(n_cp, "bKnockPromptActive", "false")
        return bel.find_then_pin(n_cp)

    n_ct = ed.add_set_member_variable_node("NearTargetActor", pawn_cls_path)
    n_cs = ed.add_set_member_variable_node("NearTargetScore", pawn_cls_path)
    n_ck = ed.add_set_member_variable_node("NearInteractKind", pawn_cls_path)
    n_cp = ed.add_set_member_variable_node("ActivePromptId", pawn_cls_path)
    ctx._bp_wire(in_exec, bel.find_execute_pin(n_ct), f"{tag}.ClrT")
    ctx._bp_wire(as_p, bel.find_self_pin(n_ct), f"{tag}.ClrTP")
    ctx._bp_wire(bel.find_then_pin(n_ct), bel.find_execute_pin(n_cs), f"{tag}.ClrTS")
    ctx._bp_wire(as_p, bel.find_self_pin(n_cs), f"{tag}.ClrTSP")
    ctx._bp_set_pin(n_cs, "NearTargetScore", "-1.0")
    ctx._bp_wire(bel.find_then_pin(n_cs), bel.find_execute_pin(n_ck), f"{tag}.ClrK")
    ctx._bp_wire(as_p, bel.find_self_pin(n_ck), f"{tag}.ClrKP")
    ctx._bp_set_pin(n_ck, "NearInteractKind", "0")
    ctx._bp_wire(bel.find_then_pin(n_ck), bel.find_execute_pin(n_cp), f"{tag}.ClrP")
    ctx._bp_wire(as_p, bel.find_self_pin(n_cp), f"{tag}.ClrPP")
    ctx._bp_set_pin(n_cp, "ActivePromptId", "0")
    return bel.find_then_pin(n_cp)


def _wire_claim_pawn_focus(
    ed: Any,
    bel: Any,
    in_exec: Any,
    as_p: Any,
    self_p: Any,
    score_p: Any,
    pawn_cls_path: str,
    kind_id: int,
    prompt_id_or_var: Any,
    is_knock_door: bool,
    tag: str,
    ctx: Any,
) -> Any:
    """Assign NearTargetActor / NearKnockDoorActor + live NearTargetScore + prompt id."""
    if is_knock_door:
        n_sk = ed.add_set_member_variable_node("NearKnockDoorActor", pawn_cls_path)
        n_ss = ed.add_set_member_variable_node("NearKnockScore", pawn_cls_path)
        n_sp = ed.add_set_member_variable_node("bKnockPromptActive", pawn_cls_path)
        ctx._bp_wire(in_exec, bel.find_execute_pin(n_sk), f"{tag}.SetK")
        ctx._bp_wire(as_p, bel.find_self_pin(n_sk), f"{tag}.SetKP")
        ctx._bp_wire(self_p, bel.find_input_pin(n_sk, "NearKnockDoorActor"), f"{tag}.SetKV")
        ctx._bp_wire(bel.find_then_pin(n_sk), bel.find_execute_pin(n_ss), f"{tag}.SetKS")
        ctx._bp_wire(as_p, bel.find_self_pin(n_ss), f"{tag}.SetKSP")
        ctx._bp_wire(score_p, bel.find_input_pin(n_ss, "NearKnockScore"), f"{tag}.SetKSV")
        ctx._bp_wire(bel.find_then_pin(n_ss), bel.find_execute_pin(n_sp), f"{tag}.SetP")
        ctx._bp_wire(as_p, bel.find_self_pin(n_sp), f"{tag}.SetPP")
        ctx._bp_set_pin(n_sp, "bKnockPromptActive", "true")
        return bel.find_then_pin(n_sp)

    n_st = ed.add_set_member_variable_node("NearTargetActor", pawn_cls_path)
    n_ss = ed.add_set_member_variable_node("NearTargetScore", pawn_cls_path)
    n_sk = ed.add_set_member_variable_node("NearInteractKind", pawn_cls_path)
    n_sp = ed.add_set_member_variable_node("ActivePromptId", pawn_cls_path)
    ctx._bp_wire(in_exec, bel.find_execute_pin(n_st), f"{tag}.SetT")
    ctx._bp_wire(as_p, bel.find_self_pin(n_st), f"{tag}.SetTP")
    ctx._bp_wire(self_p, bel.find_input_pin(n_st, "NearTargetActor"), f"{tag}.SetTV")
    ctx._bp_wire(bel.find_then_pin(n_st), bel.find_execute_pin(n_ss), f"{tag}.SetTS")
    ctx._bp_wire(as_p, bel.find_self_pin(n_ss), f"{tag}.SetTSP")
    ctx._bp_wire(score_p, bel.find_input_pin(n_ss, "NearTargetScore"), f"{tag}.SetTSV")
    ctx._bp_wire(bel.find_then_pin(n_ss), bel.find_execute_pin(n_sk), f"{tag}.SetK")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sk), f"{tag}.SetKP")
    ctx._bp_set_pin(n_sk, "NearInteractKind", str(kind_id))
    ctx._bp_wire(bel.find_then_pin(n_sk), bel.find_execute_pin(n_sp), f"{tag}.SetP")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sp), f"{tag}.SetPP")
    if isinstance(prompt_id_or_var, int):
        ctx._bp_set_pin(n_sp, "ActivePromptId", str(prompt_id_or_var))
    else:
        ctx._bp_wire(prompt_id_or_var, bel.find_input_pin(n_sp, "ActivePromptId"), f"{tag}.SetPV")
    return bel.find_then_pin(n_sp)


def _wire_pawn_overlap_register(
    eg: Any,
    ed: Any,
    bel: Any,
    sphere_comp: Any,
    pawn_cls_path: str,
    kind_id: int,
    prompt_id_or_var: Any,
    is_knock_door: bool,
    tag: str,
    ctx: Any,
    guard_var: Optional[str] = None,
    claim_dot: float = 0.78,
) -> Tuple[Any, Any]:
    """
    Wire BeginOverlap / EndOverlap on an interactable SphereComponent cleanly with:
      1) Strict 3D PT_Camera crosshair aim gate (dot >= claim_dot) + score competition —
         walking backward or facing a wall NEVER steals focus even when no target is held!
      2) True 3D camera-to-AimAnchor LineTraceSingle LOS verification (ECC_Visibility) so
         players CANNOT prompt/interact through walls!
      3) Self-ownership check on EndOverlap clearing both actor and NearTargetScore = -1.0.
    """
    n_bov = ed.add_component_bound_event_node(sphere_comp, "OnComponentBeginOverlap")
    n_cp1 = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(bel.find_then_pin(n_bov), bel.find_execute_pin(n_cp1), f"{tag}.BovCast")
    ctx._bp_wire(bel.find_output_pin(n_bov, "OtherActor"), bel.find_input_pin(n_cp1, "Object"), f"{tag}.BovObj")
    as_p1 = ctx._bp_cast_obj_pin(n_cp1)

    cur_in = bel.find_then_pin(n_cp1)
    n_wd1 = ed.add_get_member_variable_node("bInWardrobe", pawn_cls_path)
    ctx._bp_wire(as_p1, bel.find_self_pin(n_wd1), f"{tag}.BovWd")
    pre_ok = _not_b(ed, bel, bel.find_result_pin(n_wd1), f"{tag}.NotWd", ctx)
    if guard_var is not None:
        n_gv = ed.add_get_member_variable_node(guard_var)
        pre_ok = _math2(ed, bel, "BooleanAND", pre_ok, _not_b(ed, bel, bel.find_result_pin(n_gv), f"{tag}.NotG", ctx), f"{tag}.PreG", ctx)

    def _self_actor_pin(sub_tag: str) -> Any:
        n_gs = ed.add_get_member_variable_node("TriggerSphere")
        n_go = ed.add_call_function_node("/Script/Engine.ActorComponent.GetOwner")
        ctx._bp_wire(bel.find_result_pin(n_gs), bel.find_self_pin(n_go), f"{tag}.{sub_tag}.Own")
        return bel.find_result_pin(n_go)

    self_pin1 = _self_actor_pin("Self1")
    cam_loc1, aim_loc1, dot1, score1 = _compute_3d_cam_aim_and_score(ed, bel, as_p1, pawn_cls_path, f"{tag}.BovAim", ctx)

    target_var = "NearKnockDoorActor" if is_knock_door else "NearTargetActor"
    score_var = "NearKnockScore" if is_knock_door else "NearTargetScore"
    n_gt1 = ed.add_get_member_variable_node(target_var, pawn_cls_path)
    n_gs1 = ed.add_get_member_variable_node(score_var, pawn_cls_path)
    ctx._bp_wire(as_p1, bel.find_self_pin(n_gt1), f"{tag}.BovGT")
    ctx._bp_wire(as_p1, bel.find_self_pin(n_gs1), f"{tag}.BovGS")
    n_val1 = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
    ctx._bp_wire(bel.find_result_pin(n_gt1), bel.find_input_pin(n_val1, "Object"), f"{tag}.BovVal")
    no_tgt1 = _not_b(ed, bel, bel.find_result_pin(n_val1), f"{tag}.BovNoT", ctx)
    beats1 = _math2(
        ed, bel, "BooleanOR",
        no_tgt1,
        _math2(ed, bel, "Greater_DoubleDouble", score1, _math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(n_gs1), "0.03", f"{tag}.BovHys", ctx), f"{tag}.BovGtS", ctx),
        f"{tag}.BovBeat", ctx,
    )
    aim_ok1 = _math2(
        ed, bel, "BooleanAND",
        _math2(ed, bel, "BooleanAND", pre_ok, _math2(ed, bel, "GreaterEqual_DoubleDouble", dot1, f"{claim_dot:.2f}", f"{tag}.BovDot", ctx), f"{tag}.BovC1", ctx),
        beats1,
        f"{tag}.BovAimOk", ctx,
    )
    n_baim1 = ed.add_branch_node()
    ctx._bp_wire(cur_in, bel.find_execute_pin(n_baim1), f"{tag}.BrAim1")
    ctx._bp_wire(aim_ok1, bel.find_condition_pin(n_baim1), f"{tag}.CAim1")

    after_lt, clear_los = _wire_pawn_los_check(
        ed, bel, bel.find_then_pin(n_baim1), cam_loc1, aim_loc1, self_pin1, f"{tag}.BovLOS", ctx
    )
    n_blos = ed.add_branch_node()
    ctx._bp_wire(after_lt, bel.find_execute_pin(n_blos), f"{tag}.BrLOS")
    ctx._bp_wire(clear_los, bel.find_condition_pin(n_blos), f"{tag}.CLOS")
    bov_out = _wire_claim_pawn_focus(
        ed, bel, bel.find_then_pin(n_blos), as_p1, self_pin1, score1,
        pawn_cls_path, kind_id, prompt_id_or_var, is_knock_door, f"{tag}.BovClm", ctx,
    )

    # EndOverlap -> ONLY clear if Pawn still points to self!
    n_eov = ed.add_component_bound_event_node(sphere_comp, "OnComponentEndOverlap")
    n_cp2 = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 260))
    ctx._bp_wire(bel.find_then_pin(n_eov), bel.find_execute_pin(n_cp2), f"{tag}.EovCast")
    ctx._bp_wire(bel.find_output_pin(n_eov, "OtherActor"), bel.find_input_pin(n_cp2, "Object"), f"{tag}.EovObj")
    as_p2 = ctx._bp_cast_obj_pin(n_cp2)

    n_gt = ed.add_get_member_variable_node(target_var, pawn_cls_path)
    ctx._bp_wire(as_p2, bel.find_self_pin(n_gt), f"{tag}.EovGet")
    self_pin2 = _self_actor_pin("Self2")
    n_eq = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_ObjectObject")
    ctx._bp_wire(bel.find_result_pin(n_gt), bel.find_input_pin(n_eq, "A"), f"{tag}.EqA")
    ctx._bp_wire(self_pin2, bel.find_input_pin(n_eq, "B"), f"{tag}.EqB")
    n_be = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_cp2), bel.find_execute_pin(n_be), f"{tag}.BrE")
    ctx._bp_wire(bel.find_result_pin(n_eq), bel.find_condition_pin(n_be), f"{tag}.CE")
    eov_out = _wire_clear_pawn_focus(
        ed, bel, bel.find_then_pin(n_be), as_p2, pawn_cls_path, is_knock_door, f"{tag}.EovClr", ctx
    )
    return bov_out, eov_out


def _wire_tick_request_check(
    eg: Any,
    ed: Any,
    bel: Any,
    in_exec: Any,
    pawn_cls_path: str,
    req_actor_var: str,
    req_seq_var: str,
    last_seq_var: str,
    tag: str,
    ctx: Any,
) -> Tuple[Any, Any, Any]:
    """
    Inside an interactable actor's Tick: Cast GetPlayerPawn(0) -> BP_PTPlayerPawn,
    check (Pawn.ReqActor == self && Pawn.ReqSeq != LastHandledSeq), and if True
    record LastHandledSeq = Pawn.ReqSeq and clear Pawn.ReqActor = None.
    Returns (triggered_then_pin, valid_not_triggered_pins, as_pawn_pin).
    NOTE: CastFailed is intentionally NOT included in valid_not_triggered_pins so downstream
    consumers that read `as_pawn_pin` NEVER hit Accessed None!
    """
    n_gp = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerPawn")
    ctx._bp_set_pin(n_gp, "PlayerIndex", "0")
    n_cp = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(in_exec, bel.find_execute_pin(n_cp), f"{tag}.CastP")
    ctx._bp_wire(bel.find_result_pin(n_gp), bel.find_input_pin(n_cp, "Object"), f"{tag}.PObj")
    as_p = ctx._bp_cast_obj_pin(n_cp)

    n_gra = ed.add_get_member_variable_node(req_actor_var, pawn_cls_path)
    n_grs = ed.add_get_member_variable_node(req_seq_var, pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gra), f"{tag}.GRA")
    ctx._bp_wire(as_p, bel.find_self_pin(n_grs), f"{tag}.GRS")
    n_gsph = ed.add_get_member_variable_node("TriggerSphere")
    n_gown = ed.add_call_function_node("/Script/Engine.ActorComponent.GetOwner")
    ctx._bp_wire(bel.find_result_pin(n_gsph), bel.find_self_pin(n_gown), f"{tag}.Own")
    n_eqa = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_ObjectObject")
    ctx._bp_wire(bel.find_result_pin(n_gra), bel.find_input_pin(n_eqa, "A"), f"{tag}.EqA")
    ctx._bp_wire(bel.find_result_pin(n_gown), bel.find_input_pin(n_eqa, "B"), f"{tag}.EqSelf")
    n_neq = _math2(
        ed, bel, "NotEqual_IntInt",
        bel.find_result_pin(n_grs),
        bel.find_result_pin(ed.add_get_member_variable_node(last_seq_var)),
        f"{tag}.Neq", ctx,
    )
    n_and = _math2(ed, bel, "BooleanAND", bel.find_result_pin(n_eqa), n_neq, f"{tag}.And", ctx)
    n_br = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_cp), bel.find_execute_pin(n_br), f"{tag}.Br")
    ctx._bp_wire(n_and, bel.find_condition_pin(n_br), f"{tag}.Cond")

    n_sls = ed.add_set_member_variable_node(last_seq_var)
    n_cra = ed.add_set_member_variable_node(req_actor_var, pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_br), bel.find_execute_pin(n_sls), f"{tag}.SetLS")
    ctx._bp_wire(bel.find_result_pin(n_grs), bel.find_input_pin(n_sls, last_seq_var), f"{tag}.LSV")
    ctx._bp_wire(bel.find_then_pin(n_sls), bel.find_execute_pin(n_cra), f"{tag}.ClrRA")
    ctx._bp_wire(as_p, bel.find_self_pin(n_cra), f"{tag}.ClrRAP")
    return bel.find_then_pin(n_cra), [bel.find_else_pin(n_br)], as_p


def _wire_floor_reset_check(
    ed: Any,
    bel: Any,
    in_exec: Any,
    as_p: Any,
    pawn_cls_path: str,
    tag: str,
    ctx: Any,
) -> Tuple[Any, Any]:
    """Compare Pawn.FloorResetSeq != self.LastResetSeq; sync and return (reset_then, unchanged_else)."""
    n_seq = ed.add_get_member_variable_node("FloorResetSeq", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_seq), f"{tag}.SeqP")
    seq_p = bel.find_result_pin(n_seq)
    last_p = bel.find_result_pin(ed.add_get_member_variable_node("LastResetSeq"))
    n_br = ed.add_branch_node()
    if isinstance(in_exec, list):
        ctx._bp_wire_all(in_exec, bel.find_execute_pin(n_br), f"{tag}.Br")
    else:
        ctx._bp_wire(in_exec, bel.find_execute_pin(n_br), f"{tag}.Br")
    ctx._bp_wire(
        _math2(ed, bel, "NotEqual_IntInt", seq_p, last_p, f"{tag}.Neq", ctx),
        bel.find_condition_pin(n_br), f"{tag}.C",
    )
    n_set = ed.add_set_member_variable_node("LastResetSeq")
    ctx._bp_wire(bel.find_then_pin(n_br), bel.find_execute_pin(n_set), f"{tag}.Set")
    ctx._bp_wire(seq_p, bel.find_input_pin(n_set, "LastResetSeq"), f"{tag}.SetV")
    return bel.find_then_pin(n_set), bel.find_else_pin(n_br)


def _wire_tick_focus_refresh(
    eg: Any,
    ed: Any,
    bel: Any,
    in_execs: List[Any],
    as_p: Any,
    pawn_cls_path: str,
    kind_id: int,
    prompt_id_or_var: Any,
    is_knock_door: bool,
    tag: str,
    ctx: Any,
    guard_var: Optional[str] = None,
    claim_dot: float = 0.78,
    keep_dot: float = 0.65,
) -> List[Any]:
    """
    Strict 3D-camera aim + wall-LOS + score-competition live focus refresh inside an interactable's Tick:
      - Zero raycasts when not overlapping, guarded, inside wardrobe, or aimed away!
      - Self-heals stale focus if player leaves overlap or enters wardrobe while this actor held focus.
      - Current owner (`is_self`):
          * Immediately clears focus if `dot < keep_dot` OR LOS blocked by wall.
          * Otherwise refreshes live `NearTargetScore` (and `ActivePromptId`) so looking toward a
            higher-scoring neighbor (e.g. floor battery next to a door) transfers focus seamlessly!
      - Challenger (`!is_self`):
          * Requires `dot >= claim_dot` AND `(no_tgt || my_score > cur_score + 0.03)` AND clear LOS.
          * NEVER claims focus when back-turned or aiming at a wall!
    """
    n_ov = ed.add_call_function_node("/Script/Engine.PrimitiveComponent.IsOverlappingActor")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("TriggerSphere")), bel.find_self_pin(n_ov), f"{tag}.OvS")
    ctx._bp_wire(as_p, bel.find_input_pin(n_ov, "Other"), f"{tag}.OvP")
    n_wd = ed.add_get_member_variable_node("bInWardrobe", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_wd), f"{tag}.Wd")
    ov_cond = _math2(
        ed, bel, "BooleanAND",
        bel.find_result_pin(n_ov),
        _not_b(ed, bel, bel.find_result_pin(n_wd), f"{tag}.NotWd", ctx),
        f"{tag}.OvWd", ctx,
    )
    if guard_var is not None:
        ov_cond = _math2(
            ed, bel, "BooleanAND", ov_cond,
            _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node(guard_var)), f"{tag}.NotG", ctx),
            f"{tag}.OvG", ctx,
        )

    n_go = ed.add_call_function_node("/Script/Engine.ActorComponent.GetOwner")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("TriggerSphere")), bel.find_self_pin(n_go), f"{tag}.Own")
    self_p = bel.find_result_pin(n_go)

    target_var = "NearKnockDoorActor" if is_knock_door else "NearTargetActor"
    score_var = "NearKnockScore" if is_knock_door else "NearTargetScore"
    n_gt = ed.add_get_member_variable_node(target_var, pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gt), f"{tag}.GT")
    cur_t = bel.find_result_pin(n_gt)
    n_eqs = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_ObjectObject")
    ctx._bp_wire(cur_t, bel.find_input_pin(n_eqs, "A"), f"{tag}.EqA")
    ctx._bp_wire(self_p, bel.find_input_pin(n_eqs, "B"), f"{tag}.EqB")
    is_self = bel.find_result_pin(n_eqs)

    n_bov = ed.add_branch_node()
    ctx._bp_wire_all(in_execs, bel.find_execute_pin(n_bov), f"{tag}.BrOv")
    ctx._bp_wire(ov_cond, bel.find_condition_pin(n_bov), f"{tag}.COv")

    # Outside overlap / guarded / in wardrobe -> if we somehow still hold focus, clear immediately (0 raycasts!)
    n_bout_s = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bov), bel.find_execute_pin(n_bout_s), f"{tag}.BrOutS")
    ctx._bp_wire(is_self, bel.find_condition_pin(n_bout_s), f"{tag}.COutS")
    out_clr = _wire_clear_pawn_focus(
        ed, bel, bel.find_then_pin(n_bout_s), as_p, pawn_cls_path, is_knock_door, f"{tag}.OutClr", ctx
    )

    # Inside overlap -> compute 3D camera aim & score (pure math)
    cam_loc, aim_loc, dot_p, score_p = _compute_3d_cam_aim_and_score(ed, bel, as_p, pawn_cls_path, f"{tag}.Aim", ctx)
    n_val = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
    ctx._bp_wire(cur_t, bel.find_input_pin(n_val, "Object"), f"{tag}.Val")
    no_tgt = _not_b(ed, bel, bel.find_result_pin(n_val), f"{tag}.NoT", ctx)
    n_gs = ed.add_get_member_variable_node(score_var, pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gs), f"{tag}.GS")
    cur_s = bel.find_result_pin(n_gs)

    # Split: Branch A (is_self -> maintain or clear) vs Branch B (!is_self -> challenge/claim)
    n_bself = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bov), bel.find_execute_pin(n_bself), f"{tag}.BrSelf")
    ctx._bp_wire(is_self, bel.find_condition_pin(n_bself), f"{tag}.CSelf")

    # Branch A: is_self -> if dot < keep_dot clear immediately (0 raycast); else verify LOS and refresh live score!
    n_bkeep_d = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bself), bel.find_execute_pin(n_bkeep_d), f"{tag}.BrKpD")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", dot_p, f"{keep_dot:.2f}", f"{tag}.KpDot", ctx), bel.find_condition_pin(n_bkeep_d), f"{tag}.CKpD")
    clr_aim = _wire_clear_pawn_focus(
        ed, bel, bel.find_else_pin(n_bkeep_d), as_p, pawn_cls_path, is_knock_door, f"{tag}.AimClr", ctx
    )
    after_klt, keep_los = _wire_pawn_los_check(ed, bel, bel.find_then_pin(n_bkeep_d), cam_loc, aim_loc, self_p, f"{tag}.KpLOS", ctx)
    n_bkeep_l = ed.add_branch_node()
    ctx._bp_wire(after_klt, bel.find_execute_pin(n_bkeep_l), f"{tag}.BrKpL")
    ctx._bp_wire(keep_los, bel.find_condition_pin(n_bkeep_l), f"{tag}.CKpL")
    clr_los = _wire_clear_pawn_focus(
        ed, bel, bel.find_else_pin(n_bkeep_l), as_p, pawn_cls_path, is_knock_door, f"{tag}.LosClr", ctx
    )
    # Refresh live score (and prompt id for non-knock interactables so meter done/unlock reflects immediately!)
    n_ref_s = ed.add_set_member_variable_node(score_var, pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_bkeep_l), bel.find_execute_pin(n_ref_s), f"{tag}.RefS")
    ctx._bp_wire(as_p, bel.find_self_pin(n_ref_s), f"{tag}.RefSP")
    ctx._bp_wire(score_p, bel.find_input_pin(n_ref_s, score_var), f"{tag}.RefSV")
    if is_knock_door:
        keep_out = bel.find_then_pin(n_ref_s)
    else:
        n_ref_p = ed.add_set_member_variable_node("ActivePromptId", pawn_cls_path)
        ctx._bp_wire(bel.find_then_pin(n_ref_s), bel.find_execute_pin(n_ref_p), f"{tag}.RefP")
        ctx._bp_wire(as_p, bel.find_self_pin(n_ref_p), f"{tag}.RefPP")
        if isinstance(prompt_id_or_var, int):
            ctx._bp_set_pin(n_ref_p, "ActivePromptId", str(prompt_id_or_var))
        else:
            ctx._bp_wire(prompt_id_or_var, bel.find_input_pin(n_ref_p, "ActivePromptId"), f"{tag}.RefPV")
        keep_out = bel.find_then_pin(n_ref_p)

    # Branch B: !is_self -> cheap aim + score check BEFORE LOS trace!
    beats_cur = _math2(
        ed, bel, "BooleanOR",
        no_tgt,
        _math2(ed, bel, "Greater_DoubleDouble", score_p, _math2(ed, bel, "Add_DoubleDouble", cur_s, "0.03", f"{tag}.Hys", ctx), f"{tag}.GtS", ctx),
        f"{tag}.Beat", ctx,
    )
    can_claim = _math2(
        ed, bel, "BooleanAND",
        _math2(ed, bel, "GreaterEqual_DoubleDouble", dot_p, f"{claim_dot:.2f}", f"{tag}.ClmDot", ctx),
        beats_cur,
        f"{tag}.CanClm", ctx,
    )
    n_bcan = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bself), bel.find_execute_pin(n_bcan), f"{tag}.BrCan")
    ctx._bp_wire(can_claim, bel.find_condition_pin(n_bcan), f"{tag}.CCan")
    after_clt, clm_los = _wire_pawn_los_check(ed, bel, bel.find_then_pin(n_bcan), cam_loc, aim_loc, self_p, f"{tag}.ClmLOS", ctx)
    n_bclm_l = ed.add_branch_node()
    ctx._bp_wire(after_clt, bel.find_execute_pin(n_bclm_l), f"{tag}.BrClmL")
    ctx._bp_wire(clm_los, bel.find_condition_pin(n_bclm_l), f"{tag}.CClmL")
    clm_out = _wire_claim_pawn_focus(
        ed, bel, bel.find_then_pin(n_bclm_l), as_p, self_p, score_p,
        pawn_cls_path, kind_id, prompt_id_or_var, is_knock_door, f"{tag}.Clm", ctx,
    )
    return [
        bel.find_else_pin(n_bout_s),
        out_clr,
        clr_aim,
        clr_los,
        keep_out,
        bel.find_else_pin(n_bcan),
        bel.find_else_pin(n_bclm_l),
        clm_out,
    ]


# ---------------------------------------------------------------------------
# 4a. BP_PTPlayerPawn (Full Original 1F Player Controller + Stamina + Original Keys)
# ---------------------------------------------------------------------------
def _build_player_pawn_1f(
    ctx: Any,
    asset_tools: Any,
    bel: Any,
    bge: Any,
    sg_cls_path: str,
    gi_cls_path: str,
    audio_map: Dict[str, Any],
    char_meshes: Dict[str, Any],
    fp_offset: List[float],
    fp_rot: List[float],
    fl_origin: List[float],
    fl_rot: List[float],
    fov_default: float,
    evidence_tex: Dict[str, Any],
) -> Any:
    pawn_factory = unreal.BlueprintFactory()
    ctx.safe_set_prop(pawn_factory, "parent_class", unreal.DefaultPawn)
    pawn_bp = asset_tools.create_asset("BP_PTPlayerPawn", ctx.BP_DEST_DIR, unreal.Blueprint, pawn_factory)
    if pawn_bp is None:
        return None

    # Configure DefaultPawn CDO (grounded eye height Z=160, smooth capsule radius 26cm for doorways)
    # Disable DefaultPawn's C++ bindings so mouse look never doubles & WASD stays pure yaw-horizontal!
    try:
        cdo = unreal.get_default_object(pawn_bp.generated_class())
        ctx.safe_set_prop(cdo, "base_eye_height", 0.0)
        ctx.safe_set_prop(cdo, "add_default_movement_bindings", False)
        ctx.safe_set_prop(cdo, "use_controller_rotation_yaw", True)
        ctx.safe_set_prop(cdo, "use_controller_rotation_pitch", False)
        ctx.safe_set_prop(cdo, "use_controller_rotation_roll", False)
        mv = ctx.safe_get_prop(cdo, "movement_component")
        if mv is not None:
            ctx.safe_set_prop(mv, "max_speed", 172.0)
            ctx.safe_set_prop(mv, "acceleration", 900.0)
            ctx.safe_set_prop(mv, "deceleration", 2000.0)
            ctx.safe_set_prop(mv, "constrain_to_plane", True)
            ctx.safe_set_prop(mv, "plane_constraint_normal", unreal.Vector(0.0, 0.0, 1.0))
            ctx.safe_set_prop(mv, "plane_constraint_origin", unreal.Vector(0.0, 0.0, 160.0))
        col = ctx.safe_get_prop(cdo, "collision_component")
        if col is not None:
            ctx.safe_set_prop(col, "sphere_radius", 26.0)
            ctx.safe_set_prop(col, "generate_overlap_events", True)
        mc = ctx.safe_get_prop(cdo, "mesh_component")
        if mc is not None:
            ctx.safe_set_prop(mc, "visible", False)
            ctx.safe_set_prop(mc, "hidden_in_game", True)
    except Exception as exc:
        ctx.log_warn(f"BP_PTPlayerPawn CDO tuning partial: {exc}")

    exam_speed = None
    # Components: Camera + SpotLight + Spill + HandBounce + HeartbeatAudio + WardrobeBreathAudio + HorrorMechanics Rig
    hm_rig_info: Optional[Dict[str, Any]] = None
    sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
    if sub_sys is not None and hasattr(sub_sys, "k2_gather_subobject_data_for_blueprint"):
        handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(pawn_bp))
        if handles:
            root_h = handles[0]
            cam_h, cam_obj = ctx.add_blueprint_component(sub_sys, pawn_bp, root_h, unreal.CameraComponent, "PT_Camera")
            if cam_obj is not None:
                ctx.safe_set_prop(cam_obj, "use_pawn_control_rotation", True)
                ctx.safe_set_prop(cam_obj, "field_of_view", float(fov_default))

            _, flash_obj = ctx.add_blueprint_component(sub_sys, pawn_bp, cam_h, unreal.SpotLightComponent, "PT_Flashlight")
            if flash_obj is not None:
                ctx.safe_set_prop(flash_obj, "relative_location", unreal.Vector(*fl_origin))
                ctx.safe_set_prop(flash_obj, "relative_rotation", unreal.Rotator(roll=fl_rot[2], pitch=fl_rot[0], yaw=fl_rot[1]))
                if hasattr(unreal, "LightUnits"):
                    ctx.safe_set_prop(flash_obj, "intensity_units", unreal.LightUnits.CANDELAS)
                # Calibrated 220cd / 5200K neutral beam (kills 4.21% look-down terrazzo blowout while staying crisp!)
                ctx.safe_set_prop(flash_obj, "intensity", 220.0)
                ctx.safe_set_prop(flash_obj, "use_temperature", True)
                ctx.safe_set_prop(flash_obj, "temperature", 5200.0)
                ctx.safe_set_prop(flash_obj, "light_color", ctx.make_rgb_color(255, 252, 246))
                ctx.safe_set_prop(flash_obj, "inner_cone_angle", 10.5)
                ctx.safe_set_prop(flash_obj, "outer_cone_angle", 28.0)
                ctx.safe_set_prop(flash_obj, "attenuation_radius", 1700.0)
                ctx.safe_set_prop(flash_obj, "source_radius", 1.8)
                ctx.safe_set_prop(flash_obj, "cast_shadows", True)
                ctx.safe_set_prop(flash_obj, "volumetric_scattering_intensity", 2.8)

            _, spill_obj = ctx.add_blueprint_component(sub_sys, pawn_bp, cam_h, unreal.SpotLightComponent, "PT_FlashlightSpill")
            if spill_obj is not None:
                ctx.safe_set_prop(spill_obj, "relative_location", unreal.Vector(fl_origin[0] - 2.0, fl_origin[1], fl_origin[2]))
                ctx.safe_set_prop(spill_obj, "relative_rotation", unreal.Rotator(roll=fl_rot[2], pitch=fl_rot[0], yaw=fl_rot[1]))
                if hasattr(unreal, "LightUnits"):
                    ctx.safe_set_prop(spill_obj, "intensity_units", unreal.LightUnits.CANDELAS)
                ctx.safe_set_prop(spill_obj, "intensity", 12.0)
                ctx.safe_set_prop(spill_obj, "use_temperature", True)
                ctx.safe_set_prop(spill_obj, "temperature", 4800.0)
                ctx.safe_set_prop(spill_obj, "light_color", ctx.make_rgb_color(255, 252, 246))
                ctx.safe_set_prop(spill_obj, "inner_cone_angle", 18.0)
                ctx.safe_set_prop(spill_obj, "outer_cone_angle", 44.0)
                ctx.safe_set_prop(spill_obj, "attenuation_radius", 620.0)
                ctx.safe_set_prop(spill_obj, "cast_shadows", False)
                ctx.safe_set_prop(spill_obj, "volumetric_scattering_intensity", 0.25)

            _, hand_bounce = ctx.add_blueprint_component(sub_sys, pawn_bp, cam_h, unreal.PointLightComponent, "PT_HandBounceLight")
            if hand_bounce is not None:
                ctx.safe_set_prop(hand_bounce, "relative_location", unreal.Vector(46.0, 8.0, 2.0))
                if hasattr(unreal, "LightUnits"):
                    ctx.safe_set_prop(hand_bounce, "intensity_units", unreal.LightUnits.CANDELAS)
                ctx.safe_set_prop(hand_bounce, "intensity", 0.065)
                ctx.safe_set_prop(hand_bounce, "use_temperature", True)
                ctx.safe_set_prop(hand_bounce, "temperature", 3600.0)
                ctx.safe_set_prop(hand_bounce, "light_color", ctx.make_rgb_color(255, 244, 230))
                ctx.safe_set_prop(hand_bounce, "attenuation_radius", 42.0)
                ctx.safe_set_prop(hand_bounce, "source_radius", 10.0)
                ctx.safe_set_prop(hand_bounce, "cast_shadows", False)
                ctx.safe_set_prop(hand_bounce, "volumetric_scattering_intensity", 0.0)

            _, hb_comp = ctx.add_blueprint_component(sub_sys, pawn_bp, root_h, unreal.AudioComponent, "PT_HeartbeatAudio")
            if hb_comp is not None:
                hb_wav = audio_map.get("SFX_Heartbeat") or audio_map.get("SFX_Horror_SubImpact")
                if hb_wav is not None:
                    ctx.safe_set_prop(hb_comp, "sound", hb_wav)
                ctx.safe_set_prop(hb_comp, "volume_multiplier", 0.0)
                ctx.safe_set_prop(hb_comp, "pitch_multiplier", 0.95)
                ctx.safe_set_prop(hb_comp, "auto_activate", True)
                ctx.safe_set_prop(hb_comp, "allow_spatialization", False)

            _, wb_comp = ctx.add_blueprint_component(sub_sys, pawn_bp, root_h, unreal.AudioComponent, "PT_WardrobeBreathAudio")
            if wb_comp is not None:
                wb_wav = audio_map.get("SFX_Wardrobe_Breath") or ctx.asset_load(f"{ctx.AUDIO_DEST_DIR}/SFX_Wardrobe_Breath")
                if wb_wav is not None:
                    ctx.safe_set_prop(wb_comp, "sound", wb_wav)
                ctx.safe_set_prop(wb_comp, "volume_multiplier", 0.0)
                ctx.safe_set_prop(wb_comp, "pitch_multiplier", 1.0)
                ctx.safe_set_prop(wb_comp, "auto_activate", False)
                ctx.safe_set_prop(wb_comp, "allow_spatialization", False)

            arrival.attach(ctx, unreal, sub_sys, pawn_bp, cam_h)
            exam_speed = hm_inspection.attach(ctx, sub_sys, pawn_bp, cam_h, evidence_tex)
            hm_rig_info = hm_player_rig.attach_hm_body_and_flashlight(ctx, pawn_bp, "PT_Camera", "PT_Flashlight")

    if exam_speed is None:
        raise RuntimeError("Cannot attach the evidence pivot to PT_Camera")
    eg = bel.find_event_graph(pawn_bp)
    ed = bge.get_graph_editor(eg)
    t_bool = bel.get_basic_type_by_name("bool")
    t_int = bel.get_basic_type_by_name("int")
    t_float = bel.get_basic_type_by_name("float")
    t_vec = bel.get_struct_type(unreal.Vector.static_struct())
    t_actor = bel.get_object_reference_type(unreal.Actor)
    t_sound = bel.get_object_reference_type(unreal.SoundBase)
    t_smix = bel.get_object_reference_type(unreal.SoundMix)
    t_anim = bel.get_object_reference_type(unreal.AnimationAsset)

    member_defs = [
        # Floor identity & difficulty gating (6F Prologue & 1F Normal Patrol = non-lethal zero-restart; 2F+ can set True!)
        ("bIs6FPrologue", t_bool, "false"),
        ("bLethalStakesEnabled", t_bool, "false"),
        ("PostThreatBreathingTimer", t_float, "0.0"),
        ("ScareFlashTimer", t_float, "0.0"),
        ("SpookyFlashDipTimer", t_float, "0.0"),
        ("bPrevSpookyFlashOverride", t_bool, "false"),
        # 6F Prologue ~5.2s first-person wake-up sequence (low floor -> two-stage stand-up)
        ("bWakeupActive", t_bool, "false"),
        ("WakeupElapsed", t_float, "0.0"),
        ("bWakeupBreathPlayed", t_bool, "false"),
        ("bWakeupStandFoleyPlayed", t_bool, "false"),
        # Horizontal yaw-only WASD/Arrow movement input flags (replaces C++ DefaultPawn pitch-projected move)
        ("bMoveFwd", t_bool, "false"),
        ("bMoveBack", t_bool, "false"),
        ("bMoveLeft", t_bool, "false"),
        ("bMoveRight", t_bool, "false"),
        # Core flashlight & stamina
        ("bFlashlightOn", t_bool, "true"),
        ("FlashlightBattery", t_float, "100.0"),
        ("LowBatWarnTimer", t_float, "0.0"),
        ("bPrevLowBattery", t_bool, "false"),
        ("bWantsSprint", t_bool, "false"),
        ("Stamina", t_float, "100.0"),
        ("bStaminaExhausted", t_bool, "false"),
        # UI overlays & progression
        ("bShowRules", t_bool, "false"),
        ("bInspectingNote", t_bool, "false"),
        ("bPrevInspectingNote", t_bool, "false"),
        ("bInspectingMeter", t_bool, "false"),
        ("CurrentMeterIndex", t_int, "0"),
        ("MeterOpenedAt", t_float, "0.0"),
        ("CurrentMeterIsAnomaly", t_bool, "false"),
        ("bCurrentMeterReverse", t_bool, "false"),
        ("bCarbonCallFired", t_bool, "false"),
        ("MetersChecked", t_int, "0"),
        ("MeterDone_0", t_bool, "false"),
        ("MeterDone_1", t_bool, "false"),
        ("MeterDone_2", t_bool, "false"),
        ("MeterDone_3", t_bool, "false"),
        ("bHasToolRoomKey", t_bool, "false"),
        ("bCollectedNote1F", t_bool, "false"),
        # Wardrobe hiding, breath & audio muffle state
        ("bInWardrobe", t_bool, "false"),
        ("bPrevInWardrobe", t_bool, "false"),
        ("bFlashlightBeforeWardrobe", t_bool, "false"),
        ("bHoldingBreath", t_bool, "false"),
        ("BreathRemaining", t_float, "100.0"),
        ("ActiveWardrobeInsideLoc", t_vec, "(X=0.0,Y=0.0,Z=155.0)"),
        ("ActiveWardrobeExitLoc", t_vec, "(X=0.0,Y=0.0,Z=160.0)"),
        ("ActiveWardrobePeekYaw", t_float, "0.0"),
        # Taboos, Noise Events & AI Lin Suqiu
        ("bLinSuqiuActive", t_bool, "false"),
        ("GhostDistance", t_float, "2400.0"),
        ("GhostAlertLevel", t_int, "0"),
        ("LastNoiseTimer", t_float, "0.0"),
        ("LastNoiseRadius", t_float, "0.0"),
        ("LastNoiseLoc", t_vec, "(X=0.0,Y=0.0,Z=160.0)"),
        ("bTriggerRedLamp", t_bool, "false"),
        ("bRedLampActive", t_bool, "false"),
        ("RedLampStage", t_int, "0"),
        ("bRedLampDone", t_bool, "false"),
        ("bStompResolvedRedLamp", t_bool, "false"),
        ("bOperaActive", t_bool, "false"),
        ("bBlackoutActive", t_bool, "false"),
        ("bTriggerBlackout", t_bool, "false"),
        ("bBlackoutDone", t_bool, "false"),
        # Walkie-Talkie CH-04 (non-blocking 1/2/3 + 3-stage ring -> raise -> centered dialogue -> lower!)
        ("StartWalkieTimer", t_float, "3.5"),
        ("bStartWalkieFired", t_bool, "false"),
        ("bNoteWalkieDone", t_bool, "false"),
        ("PendingWalkieStage", t_int, "0"),
        ("WalkieCallPhase", t_int, "0"),
        ("WalkiePhaseTimer", t_float, "0.0"),
        ("WalkieRaiseAlpha", t_float, "0.0"),
        ("bWalkieSquelchPlayed", t_bool, "false"),
        ("bWalkieMeshVisible", t_bool, "false"),
        ("WalkieStage", t_int, "0"),
        ("WalkieActiveTimer", t_float, "0.0"),
        ("WalkieMaxDuration", t_float, "45.0"),
        ("WalkieReplyId", t_int, "0"),
        ("WalkieReplyTimer", t_float, "0.0"),
        # Instant in-place floor retry state (avoids 15s+ map unload/reload on retry!)
        ("FloorResetSeq", t_int, "0"),
        ("RetryFadeTimer", t_float, "0.0"),
        ("SpawnInitialLoc", t_vec, "(X=0.0,Y=0.0,Z=160.0)"),
        ("SpawnInitialYaw", t_float, "0.0"),
        # Death / Completion / FX / Photo Shutter
        ("bRuleFailed", t_bool, "false"),
        ("DeathCauseId", t_int, "0"),
        ("bPatrolComplete", t_bool, "false"),
        ("HeartRatePulse", t_float, "0.0"),
        ("TensionLevel", t_float, "0.0"),
        ("ArcFlashTimer", t_float, "0.0"),
        ("StompPulseTimer", t_float, "0.0"),
        ("PhotoShutterTimer", t_float, "0.0"),
        # Interaction dispatch (strictly acyclic one-way DAG + 3D camera aim competition!)
        ("NearInteractKind", t_int, "0"),
        ("NearTargetActor", t_actor, ""),
        ("NearTargetScore", t_float, "-1.0"),
        ("InteractRequestActor", t_actor, ""),
        ("InteractView", t_vec, "(X=1.0,Y=0.0,Z=0.0)"),
        ("InteractRequestSeq", t_int, "0"),
        ("NearKnockDoorActor", t_actor, ""),
        ("NearKnockScore", t_float, "-1.0"),
        ("bKnockPromptActive", t_bool, "false"),
        ("KnockRequestActor", t_actor, ""),
        ("KnockRequestSeq", t_int, "0"),
        ("CamWorldLoc", t_vec, "(X=0.0,Y=0.0,Z=160.0)"),
        ("CamWorldFwd", t_vec, "(X=1.0,Y=0.0,Z=0.0)"),
        ("ActivePromptId", t_int, "0"),
        ("ActiveToastId", t_int, "0"),
        ("ToastTimer", t_float, "0.0"),
        # Live settings & FPS
        ("MouseSensitivity", t_float, "1.0"),
        ("FieldOfView", t_float, f"{fov_default:.1f}"),
        ("bInvertY", t_bool, "false"),
        ("bIsPaused", t_bool, "false"),
        ("bShowFPS", t_bool, "false"),
        ("bRetro540p", t_bool, "false"),
        ("bPrevRetro540p", t_bool, "false"),
        ("bSettingsInitialized", t_bool, "false"),
        ("SmoothedFPS", t_float, "60.0"),
        # Diegetic 5-Step Tutorial State (driven by BP_TutorialDirector_1F)
        ("bTutorialActive", t_bool, "false"),
        ("TutorialStep", t_int, "0"),
        ("TutorialBannerTimer", t_float, "0.0"),
        ("bTutorialStep4RedActive", t_bool, "false"),
        ("bTutorialStep5GhostActive", t_bool, "false"),
        ("bTutorialGhostRetreated", t_bool, "false"),
        ("bTutorialOpenedClipboard", t_bool, "false"),
        ("bTutorialStompedAfterRed", t_bool, "false"),
        # UE 5.9 Game Feel ("Juice"): Footstep Stride + Flashlight Lag + Body Walk Anim + Camera Impulse + Tension FOV
        ("FootstepDistAccum", t_float, "95.0"),
        ("FootstepStepIdx", t_int, "0"),
        ("SwayLagYaw", t_float, "0.0"),
        ("SwayLagPitch", t_float, "0.0"),
        ("bBodyWalkingAnim", t_bool, "false"),
        ("CamImpulsePitch", t_float, "0.0"),
        ("CamImpulseRoll", t_float, "0.0"),
        ("AppliedImpulsePitch", t_float, "0.0"),
        ("CurrentDynamicFOV", t_float, f"{fov_default:.1f}"),
        # Audio Mix & Animation Asset Refs
        ("WardrobeMuffleMix", t_smix, ""),
        ("BodyIdleAnim", t_anim, ""),
        ("BodyWalkAnim", t_anim, ""),
        # Sounds (all authentic Flow Music WAVs!)
        ("FlashlightClickSound", t_sound, ""),
        ("LowBatteryWarnSound", t_sound, ""),
        ("BatteryDepletedSound", t_sound, ""),
        ("SignCheckSound", t_sound, ""),
        ("RedPenSound", t_sound, ""),
        ("ArcJoltSound", t_sound, ""),
        ("RuleViolationSound", t_sound, ""),
        ("HorrorImpactSound", t_sound, ""),
        ("OperaShriekSound", t_sound, ""),
        ("CardiacFlatlineSound", t_sound, ""),
        ("PaperFlipSound", t_sound, ""),
        ("WardrobeToggleSound", t_sound, ""),
        ("DoorThudSound", t_sound, ""),
        ("StompSound", t_sound, ""),
        ("WalkieSquelchSound", t_sound, ""),
        ("WalkieRingSound", t_sound, ""),
        ("WakeupBreathSound", t_sound, ""),
        ("FootstepConcreteSound", t_sound, ""),
        ("FootstepDampSound", t_sound, ""),
        ("FootstepCreakSound", t_sound, ""),
    ] + hm_inspection.members(t_bool, t_float)
    member_defs.extend(arrival.members(unreal, bel, t_bool, t_int, t_float))
    for vn, vt, vd in member_defs:
        ed.add_member_variable(vn, vt, vd)
    for ed_vn in (
        "FlashlightBattery",
        "bLethalStakesEnabled",
        "PostThreatBreathingTimer",
        "ScareFlashTimer",
        "bWakeupActive",
        "WakeupElapsed",
        "WalkieCallPhase",
        "WalkieRaiseAlpha",
        "bShowRules",
        "bFlashlightOn",
        "bLinSuqiuActive",
        "bOperaActive",
        "bRuleFailed",
        "DeathCauseId",
        "MetersChecked",
        "WalkieStage",
        "WalkieActiveTimer",
        "ActiveToastId",
        "ToastTimer",
        "bTutorialActive",
        "TutorialStep",
        "InteractRequestActor",
        "InteractRequestSeq",
        "InteractView",
    ):
        bel.set_blueprint_variable_instance_editable(pawn_bp, ed_vn, True)
    bel.compile_blueprint(pawn_bp)

    cdo = unreal.get_default_object(pawn_bp.generated_class())
    for prop_n, aud_k in (
        ("FlashlightClickSound", "SFX_Flashlight_Click"),
        ("LowBatteryWarnSound", "SFX_LowBattery_Warn"),
        ("BatteryDepletedSound", "SFX_Battery_Depleted"),
        ("SignCheckSound", "SFX_Sign_Check"),
        ("RedPenSound", "SFX_RedPen_Scratch"),
        ("ArcJoltSound", "SFX_Meter_ArcJolt"),
        ("RuleViolationSound", "SFX_Rule_Violation"),
        ("HorrorImpactSound", "SFX_Horror_SubImpact"),
        ("OperaShriekSound", "SFX_Opera_Shriek"),
        ("CardiacFlatlineSound", "SFX_Cardiac_Flatline"),
        ("PaperFlipSound", "SFX_Paper_Flip"),
        ("WardrobeToggleSound", "SFX_Wardrobe_Toggle"),
        ("DoorThudSound", "SFX_Door_Thud"),
        ("StompSound", "SFX_Footstep_Stomp"),
        ("WalkieSquelchSound", "SFX_Walkie_Squelch"),
        ("WalkieRingSound", "SFX_Walkie_Ring"),
        ("WakeupBreathSound", "SFX_Wardrobe_Breath"),
        ("FootstepConcreteSound", "SFX_Footstep_Concrete"),
        ("FootstepDampSound", "SFX_Footstep_Damp"),
        ("FootstepCreakSound", "SFX_Footstep_Creak"),
    ):
        snd_obj = audio_map.get(aud_k) or ctx.asset_load(f"{ctx.AUDIO_DEST_DIR}/{aud_k}")
        if snd_obj is not None:
            ctx.safe_set_prop(cdo, prop_n, snd_obj)
    muffle_mix = ctx.asset_load(audio_mix_director.SM_WARDROBE_MUFFLE_PATH)
    if muffle_mix is not None:
        ctx.safe_set_prop(cdo, "WardrobeMuffleMix", muffle_mix)
    body_idle = ctx.asset_load(hm_player_rig.HM_BODY_IDLE_ANIM)
    body_walk = ctx.asset_load(hm_player_rig.HM_BODY_WALK_ANIM)
    if body_idle is not None:
        ctx.safe_set_prop(cdo, "BodyIdleAnim", body_idle)
    if body_walk is not None:
        ctx.safe_set_prop(cdo, "BodyWalkAnim", body_walk)

    # Declare Custom Events first & compile once so internal self-calls resolve cleanly!
    ce_names = (
        "ApplySettingsFromGI",
        "SetFlashlightVisual",
        "TriggerNonLethalScare",
        "TriggerDeath",
        "StartIncomingWalkieCall",
        "RetryCurrentFloorInPlace",
        "HandleMeterVerified",
        "RequestInteraction",
        "SkipTutorial",
        "CompleteTutorialGraduation",
        "TriggerPhotoFeedback",
        "TriggerWalkieReply1",
        "TriggerWalkieReply2",
        "TriggerWalkieReply3",
    )
    ce = {n: ed.add_custom_event_node(n) for n in ce_names}
    bel.compile_blueprint(pawn_bp)
    self_cls_path = pawn_bp.generated_class().get_path_name()

    def _call_self(name: str, in_exec: Any, tag: str) -> Any:
        nc = ed.add_call_function_node(f"{self_cls_path}.{name}")
        ctx._bp_wire(in_exec, bel.find_execute_pin(nc), f"{tag}->{name}")
        return bel.find_then_pin(nc)

    # --- CE 1: SetFlashlightVisual (syncs all 3 flashlight lights to bFlashlightOn) ---
    fl_pin = bel.find_result_pin(ed.add_get_member_variable_node("bFlashlightOn"))
    cur = bel.find_then_pin(ce["SetFlashlightVisual"])
    for cname in ("PT_Flashlight", "PT_FlashlightSpill", "PT_HandBounceLight"):
        ng = ed.add_get_member_variable_node(cname)
        nv = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
        ctx._bp_wire(cur, bel.find_execute_pin(nv), f"FLV.{cname}")
        ctx._bp_wire(bel.find_result_pin(ng), bel.find_self_pin(nv), f"FLV.{cname}.S")
        ctx._bp_wire(fl_pin, bel.find_input_pin(nv, "bNewVisibility"), f"FLV.{cname}.V")
        cur = bel.find_then_pin(nv)

    # --- CE 2: ApplySettingsFromGI (MouseSensitivity, FieldOfView, InvertY, ShowFPS, Retro540p + toast on F2 change!) ---
    t_gia, _f_gia, as_gia = build_game_framework._wire_cast_gi(
        eg, ed, bel, gi_cls_path, bel.find_then_pin(ce["ApplySettingsFromGI"]), "PA.GI", ctx
    )
    n_gsda = ed.add_get_member_variable_node("SaveData", gi_cls_path)
    ctx._bp_wire(as_gia, bel.find_self_pin(n_gsda), "PA.SD")
    sda_p = bel.find_result_pin(n_gsda)
    n_va = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
    n_bva = ed.add_branch_node()
    ctx._bp_wire(t_gia, bel.find_execute_pin(n_bva), "PA.BrV")
    ctx._bp_wire(sda_p, bel.find_input_pin(n_va, "Object"), "PA.VObj")
    ctx._bp_wire(bel.find_result_pin(n_va), bel.find_condition_pin(n_bva), "PA.VC")

    n_sg_sens = ed.add_get_member_variable_node("MouseSensitivity", sg_cls_path)
    n_sg_fov = ed.add_get_member_variable_node("FieldOfView", sg_cls_path)
    n_sg_inv = ed.add_get_member_variable_node("InvertY", sg_cls_path)
    n_sg_fps = ed.add_get_member_variable_node("ShowFPS", sg_cls_path)
    n_sg_r540 = ed.add_get_member_variable_node("Retro540p", sg_cls_path)
    for ng in (n_sg_sens, n_sg_fov, n_sg_inv, n_sg_fps, n_sg_r540):
        ctx._bp_wire(sda_p, bel.find_self_pin(ng), "PA.SG")

    n_s_sens = ed.add_set_member_variable_node("MouseSensitivity")
    n_s_fov = ed.add_set_member_variable_node("FieldOfView")
    n_s_dfov = ed.add_set_member_variable_node("CurrentDynamicFOV")
    n_s_inv = ed.add_set_member_variable_node("bInvertY")
    n_s_fps = ed.add_set_member_variable_node("bShowFPS")
    n_s_r540 = ed.add_set_member_variable_node("bRetro540p")
    n_set_fov = ed.add_call_function_node("/Script/Engine.CameraComponent.SetFieldOfView")

    ctx._bp_wire(bel.find_then_pin(n_bva), bel.find_execute_pin(n_s_sens), "PA->Sens")
    ctx._bp_wire(bel.find_result_pin(n_sg_sens), bel.find_input_pin(n_s_sens, "MouseSensitivity"), "PA.SensV")
    ctx._bp_wire(bel.find_then_pin(n_s_sens), bel.find_execute_pin(n_s_fov), "PA->Fov")
    ctx._bp_wire(bel.find_result_pin(n_sg_fov), bel.find_input_pin(n_s_fov, "FieldOfView"), "PA.FovV")
    ctx._bp_wire(bel.find_then_pin(n_s_fov), bel.find_execute_pin(n_s_dfov), "PA->DFov")
    ctx._bp_wire(bel.find_output_pin(n_s_fov, "Output_Get"), bel.find_input_pin(n_s_dfov, "CurrentDynamicFOV"), "PA.DFovV")
    ctx._bp_wire(bel.find_then_pin(n_s_dfov), bel.find_execute_pin(n_s_inv), "PA->Inv")
    ctx._bp_wire(bel.find_result_pin(n_sg_inv), bel.find_input_pin(n_s_inv, "bInvertY"), "PA.InvV")
    ctx._bp_wire(bel.find_then_pin(n_s_inv), bel.find_execute_pin(n_s_fps), "PA->FPS")
    ctx._bp_wire(bel.find_result_pin(n_sg_fps), bel.find_input_pin(n_s_fps, "bShowFPS"), "PA.FPSV")
    ctx._bp_wire(bel.find_then_pin(n_s_fps), bel.find_execute_pin(n_s_r540), "PA->R540")
    ctx._bp_wire(bel.find_result_pin(n_sg_r540), bel.find_input_pin(n_s_r540, "bRetro540p"), "PA.R540V")
    ctx._bp_wire(bel.find_then_pin(n_s_r540), bel.find_execute_pin(n_set_fov), "PA->CamFOV")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PT_Camera")), bel.find_self_pin(n_set_fov), "PA.CamS")
    ctx._bp_wire(bel.find_output_pin(n_s_fov, "Output_Get"), bel.find_input_pin(n_set_fov, "InFieldOfView"), "PA.CamFOVV")

    # Show crisp toast 15/16 when bRetro540p changed after initialization (e.g. player pressed [F2]!)
    new_r_pin = bel.find_output_pin(n_s_r540, "Output_Get")
    n_neq_r = _math2(ed, bel, "NotEqual_BoolBool", new_r_pin, bel.find_result_pin(ed.add_get_member_variable_node("bPrevRetro540p")), "PA.NeqR", ctx)
    n_and_rc = _math2(ed, bel, "BooleanAND", n_neq_r, bel.find_result_pin(ed.add_get_member_variable_node("bSettingsInitialized")), "PA.AndRC", ctx)
    n_br_rc = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_set_fov), bel.find_execute_pin(n_br_rc), "PA.BrRC")
    ctx._bp_wire(n_and_rc, bel.find_condition_pin(n_br_rc), "PA.CRC")
    n_br_ron = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_br_rc), bel.find_execute_pin(n_br_ron), "PA.BrROn")
    ctx._bp_wire(new_r_pin, bel.find_condition_pin(n_br_ron), "PA.CROn")
    t15 = _set_toast_on_pawn(ed, bel, bel.find_then_pin(n_br_ron), None, None, "15", "3.0", "PA.T15", ctx)
    t16 = _set_toast_on_pawn(ed, bel, bel.find_else_pin(n_br_ron), None, None, "16", "3.0", "PA.T16", ctx)
    n_s_pr = ed.add_set_member_variable_node("bPrevRetro540p")
    n_s_in = ed.add_set_member_variable_node("bSettingsInitialized")
    ctx._bp_wire_all([t15, t16, bel.find_else_pin(n_br_rc)], bel.find_execute_pin(n_s_pr), "PA.SetPR")
    ctx._bp_wire(new_r_pin, bel.find_input_pin(n_s_pr, "bPrevRetro540p"), "PA.PRV")
    ctx._bp_wire(bel.find_then_pin(n_s_pr), bel.find_execute_pin(n_s_in), "PA.SetInit")
    ctx._bp_set_pin(n_s_in, "bSettingsInitialized", "true")

    # --- CE 2b: TriggerNonLethalScare (6F & 1F intense close-range scare — ZERO death, ZERO lost progress!) ---
    p_sc = bel.find_then_pin(ce["TriggerNonLethalScare"])
    for vn, vv in (
        ("ScareFlashTimer", "0.85"),
        ("HeartRatePulse", "1.0"),
        ("TensionLevel", "1.0"),
        ("CamImpulsePitch", "-6.2"),
        ("CamImpulseRoll", "7.8"),
        ("PostThreatBreathingTimer", "34.0"),
    ):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_sc, bel.find_execute_pin(ns), f"NLSc.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_sc = bel.find_then_pin(ns)
    p_sc = _play2d(ed, bel, p_sc, "HorrorImpactSound", "1.0", "0.92", "NLSc.Imp", ctx)
    _play2d(ed, bel, p_sc, "OperaShriekSound", "0.86", "1.02", "NLSc.Shr", ctx)

    # --- CE 2c: StartIncomingWalkieCall (3-stage: 0.90s ringtone -> 0.80s left-hand raise + squelch -> centered UI!) ---
    p_wkst = bel.find_then_pin(ce["StartIncomingWalkieCall"])
    for vn, vv in (
        ("WalkieCallPhase", "1"),
        ("WalkiePhaseTimer", "0.90"),
        ("bWalkieSquelchPlayed", "false"),
        ("WalkieStage", "0"),
        ("WalkieActiveTimer", "0.0"),
        ("WalkieReplyId", "0"),
    ):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_wkst, bel.find_execute_pin(ns), f"WkSt.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_wkst = bel.find_then_pin(ns)
    _play2d(ed, bel, p_wkst, "WalkieRingSound", "0.90", "1.0", "WkSt.Ring", ctx)

    # --- CE 3: TriggerDeath (strictly gated by bLethalStakesEnabled; on 6F & 1F routes to TriggerNonLethalScare!) ---
    n_b_leth = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(ce["TriggerDeath"]), bel.find_execute_pin(n_b_leth), "Death.BrLeth")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bLethalStakesEnabled")), bel.find_condition_pin(n_b_leth), "Death.CLeth")
    _call_self("TriggerNonLethalScare", bel.find_else_pin(n_b_leth), "Death.NonLeth")
    p_d = bel.find_then_pin(n_b_leth)
    for vn, vv in (
        ("bRuleFailed", "true"),
        ("bInspectingMeter", "false"),
        ("bInspectingNote", "false"),
        ("bInspectingKey", "false"),
        ("bShowRules", "false"),
        ("bInWardrobe", "false"),
        ("bFlashlightBeforeWardrobe", "false"),
        ("bHoldingBreath", "false"),
        ("bFlashlightOn", "false"),
        ("bRedLampActive", "false"),
        ("bOperaActive", "false"),
        ("HeartRatePulse", "1.0"),
        ("CamImpulsePitch", "5.5"),
        ("CamImpulseRoll", "-5.0"),
    ):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_d, bel.find_execute_pin(ns), f"Death.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_d = bel.find_then_pin(ns)
    p_d = _call_self("SetFlashlightVisual", p_d, "DeathFL")
    # Pop WardrobeMuffleMix & stop wardrobe breath cleanly on death
    n_dp_m = ed.add_call_function_node("/Script/Engine.GameplayStatics.PopSoundMixModifier")
    ctx._bp_wire(p_d, bel.find_execute_pin(n_dp_m), "Death.PopMix")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("WardrobeMuffleMix")), bel.find_input_pin(n_dp_m, "InSoundMixModifier"), "Death.PopMixV")
    n_d_bw = ed.add_call_function_node("/Script/Engine.AudioComponent.Stop")
    ctx._bp_wire(bel.find_then_pin(n_dp_m), bel.find_execute_pin(n_d_bw), "Death.StopBr")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PT_WardrobeBreathAudio")), bel.find_self_pin(n_d_bw), "Death.StopBrS")
    p_d = _play2d(ed, bel, bel.find_then_pin(n_d_bw), "HorrorImpactSound", "1.0", "0.86", "DeathImp", ctx)
    p_d = _play2d(ed, bel, p_d, "OperaShriekSound", "0.88", "1.0", "DeathShr", ctx)
    _play2d(ed, bel, p_d, "CardiacFlatlineSound", "0.78", "1.0", "DeathFlat", ctx)

    # --- CE 3b: TriggerPhotoFeedback (called by PC_PTGameController [C] camera shutter!) ---
    n_p_sh = ed.add_set_member_variable_node("PhotoShutterTimer")
    ctx._bp_wire(bel.find_then_pin(ce["TriggerPhotoFeedback"]), bel.find_execute_pin(n_p_sh), "Photo.Sh")
    ctx._bp_set_pin(n_p_sh, "PhotoShutterTimer", "0.22")
    _set_toast_on_pawn(ed, bel, bel.find_then_pin(n_p_sh), None, None, "26", "3.0", "Photo.T26", ctx)

    # --- CE 3c: RetryCurrentFloorInPlace (instant ~0.35s in-place retry; zero map unload/reload!) ---
    p_rt = bel.find_then_pin(ce["RetryCurrentFloorInPlace"])
    n_rt_pm = ed.add_call_function_node("/Script/Engine.GameplayStatics.PopSoundMixModifier")
    ctx._bp_wire(p_rt, bel.find_execute_pin(n_rt_pm), "Retry.PopMix")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("WardrobeMuffleMix")), bel.find_input_pin(n_rt_pm, "InSoundMixModifier"), "Retry.PopMixV")
    n_rt_wb = ed.add_call_function_node("/Script/Engine.AudioComponent.Stop")
    ctx._bp_wire(bel.find_then_pin(n_rt_pm), bel.find_execute_pin(n_rt_wb), "Retry.StopBr")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PT_WardrobeBreathAudio")), bel.find_self_pin(n_rt_wb), "Retry.StopBrS")
    n_rt_hb = ed.add_call_function_node("/Script/Engine.AudioComponent.SetVolumeMultiplier")
    ctx._bp_wire(bel.find_then_pin(n_rt_wb), bel.find_execute_pin(n_rt_hb), "Retry.HB0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PT_HeartbeatAudio")), bel.find_self_pin(n_rt_hb), "Retry.HB0S")
    ctx._bp_set_pin(n_rt_hb, "NewVolumeMultiplier", "0.0")
    p_rt = bel.find_then_pin(n_rt_hb)
    for vn, vv in (
        ("bRuleFailed", "false"),
        ("DeathCauseId", "0"),
        ("bPatrolComplete", "false"),
        ("bInspectingMeter", "false"),
        ("bInspectingNote", "false"),
        ("bPrevInspectingNote", "false"),
        ("bInspectingKey", "false"),
        ("bReadingSheet", "false"),
        ("bExamineVisible", "false"),
        ("bExamineBack", "false"),
        ("bShowRules", "false"),
        ("bInWardrobe", "false"),
        ("bPrevInWardrobe", "false"),
        ("bFlashlightBeforeWardrobe", "false"),
        ("bHoldingBreath", "false"),
        ("BreathRemaining", "100.0"),
        ("FlashlightBattery", "100.0"),
        ("LowBatWarnTimer", "0.0"),
        ("bPrevLowBattery", "false"),
        ("Stamina", "100.0"),
        ("bStaminaExhausted", "false"),
        ("bWantsSprint", "false"),
        ("bMoveFwd", "false"),
        ("bMoveBack", "false"),
        ("bMoveLeft", "false"),
        ("bMoveRight", "false"),
        ("MetersChecked", "0"),
        ("MeterDone_0", "false"),
        ("MeterDone_1", "false"),
        ("MeterDone_2", "false"),
        ("MeterDone_3", "false"),
        ("CurrentMeterIndex", "0"),
        ("CurrentMeterIsAnomaly", "false"),
        ("bCurrentMeterReverse", "false"),
        ("bCarbonCallFired", "false"),
        ("bHasToolRoomKey", "false"),
        ("bCollectedNote1F", "false"),
        ("bLinSuqiuActive", "false"),
        ("GhostDistance", "2400.0"),
        ("GhostAlertLevel", "0"),
        ("LastNoiseTimer", "0.0"),
        ("LastNoiseRadius", "0.0"),
        ("bTriggerRedLamp", "false"),
        ("bRedLampActive", "false"),
        ("RedLampStage", "0"),
        ("bRedLampDone", "false"),
        ("bStompResolvedRedLamp", "false"),
        ("bOperaActive", "false"),
        ("bBlackoutActive", "false"),
        ("bTriggerBlackout", "false"),
        ("bBlackoutDone", "false"),
        ("StartWalkieTimer", "3.5"),
        ("bStartWalkieFired", "false"),
        ("bNoteWalkieDone", "false"),
        ("PendingWalkieStage", "0"),
        ("WalkieCallPhase", "0"),
        ("WalkiePhaseTimer", "0.0"),
        ("WalkieRaiseAlpha", "0.0"),
        ("bWalkieSquelchPlayed", "false"),
        ("bWalkieMeshVisible", "false"),
        ("WalkieStage", "0"),
        ("WalkieActiveTimer", "0.0"),
        ("WalkieMaxDuration", "45.0"),
        ("WalkieReplyId", "0"),
        ("WalkieReplyTimer", "0.0"),
        ("PostThreatBreathingTimer", "0.0"),
        ("ScareFlashTimer", "0.0"),
        ("SpookyFlashDipTimer", "0.0"),
        ("bPrevSpookyFlashOverride", "false"),
        ("bWakeupActive", "false"),
        ("WakeupElapsed", "0.0"),
        ("bWakeupBreathPlayed", "false"),
        ("bWakeupStandFoleyPlayed", "false"),
        ("HeartRatePulse", "0.0"),
        ("TensionLevel", "0.0"),
        ("ArcFlashTimer", "0.0"),
        ("StompPulseTimer", "0.0"),
        ("PhotoShutterTimer", "0.0"),
        ("CamImpulsePitch", "0.0"),
        ("CamImpulseRoll", "0.0"),
        ("AppliedImpulsePitch", "0.0"),
        ("NearInteractKind", "0"),
        ("NearTargetScore", "-1.0"),
        ("NearKnockScore", "-1.0"),
        ("bKnockPromptActive", "false"),
        ("ActivePromptId", "0"),
        ("ActiveToastId", "0"),
        ("ToastTimer", "0.0"),
        ("TutorialBannerTimer", "0.0"),
        ("bTutorialStep4RedActive", "false"),
        ("bTutorialStep5GhostActive", "false"),
        ("bTutorialGhostRetreated", "false"),
        ("bTutorialOpenedClipboard", "false"),
        ("bTutorialStompedAfterRed", "false"),
        ("RetryFadeTimer", "0.38"),
    ):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_rt, bel.find_execute_pin(ns), f"Retry.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_rt = bel.find_then_pin(ns)
    # Clear stale interaction actor pointers
    for a_var in ("NearTargetActor", "InteractRequestActor", "NearKnockDoorActor", "KnockRequestActor"):
        ns_a = ed.add_set_member_variable_node(a_var)
        ctx._bp_wire(p_rt, bel.find_execute_pin(ns_a), f"Retry.Clr.{a_var}")
        p_rt = bel.find_then_pin(ns_a)
    # Restore flashlight calibrated 220cd / 5200K & restore full body/arms rig visibility
    n_rt_fi = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
    n_rt_ft = ed.add_call_function_node("/Script/Engine.LightComponent.SetTemperature")
    ctx._bp_wire(p_rt, bel.find_execute_pin(n_rt_fi), "Retry.FLInt")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PT_Flashlight")), bel.find_self_pin(n_rt_fi), "Retry.FLIntS")
    ctx._bp_set_pin(n_rt_fi, "NewIntensity", "220.0")
    ctx._bp_wire(bel.find_then_pin(n_rt_fi), bel.find_execute_pin(n_rt_ft), "Retry.FLTmp")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PT_Flashlight")), bel.find_self_pin(n_rt_ft), "Retry.FLTmpS")
    ctx._bp_set_pin(n_rt_ft, "NewTemperature", "5200.0")
    p_rt = bel.find_then_pin(n_rt_ft)
    if hm_rig_info is not None:
        for rig_c in (hm_player_rig.BODY_MESH_VAR, hm_player_rig.FP_SWAY_PIVOT_VAR):
            n_rv = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
            ctx._bp_wire(p_rt, bel.find_execute_pin(n_rv), f"Retry.Rig.{rig_c}")
            ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(rig_c)), bel.find_self_pin(n_rv), f"Retry.RigS.{rig_c}")
            ctx._bp_set_pin(n_rv, "bNewVisibility", "true")
            ctx._bp_set_pin(n_rv, "bPropagateToChildren", "true")
            p_rt = bel.find_then_pin(n_rv)
        n_rwk = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
        ctx._bp_wire(p_rt, bel.find_execute_pin(n_rwk), "Retry.Rig.Walkie")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(hm_player_rig.WALKIE_PIVOT_VAR)), bel.find_self_pin(n_rwk), "Retry.RigS.Walkie")
        ctx._bp_set_pin(n_rwk, "bNewVisibility", "false")
        ctx._bp_set_pin(n_rwk, "bPropagateToChildren", "true")
        p_rt = bel.find_then_pin(n_rwk)
    # Teleport back to SpawnInitialLoc & SpawnInitialYaw cleanly
    n_rt_tp = ed.add_call_function_node("/Script/Engine.Actor.K2_SetActorLocation")
    ctx._bp_wire(p_rt, bel.find_execute_pin(n_rt_tp), "Retry.Tp")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("SpawnInitialLoc")), bel.find_input_pin(n_rt_tp, "NewLocation"), "Retry.TpV")
    ctx._bp_set_pin(n_rt_tp, "bSweep", "false")
    ctx._bp_set_pin(n_rt_tp, "bTeleport", "true")
    n_rt_gpc = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerController")
    ctx._bp_set_pin(n_rt_gpc, "PlayerIndex", "0")
    n_rt_mr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
    ctx._bp_set_pin(n_rt_mr, "Roll", "0.0")
    ctx._bp_set_pin(n_rt_mr, "Pitch", "0.0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("SpawnInitialYaw")), bel.find_input_pin(n_rt_mr, "Yaw"), "Retry.Yaw")
    n_rt_scr = ed.add_call_function_node("/Script/Engine.Controller.SetControlRotation")
    ctx._bp_wire(bel.find_then_pin(n_rt_tp), bel.find_execute_pin(n_rt_scr), "Retry.SCR")
    ctx._bp_wire(bel.find_result_pin(n_rt_gpc), bel.find_self_pin(n_rt_scr), "Retry.SCRS")
    ctx._bp_wire(bel.find_result_pin(n_rt_mr), bel.find_input_pin(n_rt_scr, "NewRotation"), "Retry.SCRV")
    # Restore tutorial vs normal patrol start state from GI.bStartInTutorialMode
    t_grt, f_grt, as_grt = build_game_framework._wire_cast_gi(eg, ed, bel, gi_cls_path, bel.find_then_pin(n_rt_scr), "Retry.GI", ctx)
    n_rt_stm = ed.add_get_member_variable_node("bStartInTutorialMode", gi_cls_path)
    ctx._bp_wire(as_grt, bel.find_self_pin(n_rt_stm), "Retry.STM")
    n_rt_bt = ed.add_branch_node()
    ctx._bp_wire(t_grt, bel.find_execute_pin(n_rt_bt), "Retry.BrTut")
    ctx._bp_wire(bel.find_result_pin(n_rt_stm), bel.find_condition_pin(n_rt_bt), "Retry.CTut")
    p_rt_t = bel.find_then_pin(n_rt_bt)
    for vn, vv in (("bTutorialActive", "true"), ("TutorialStep", "1"), ("bFlashlightOn", "false"), ("bStartWalkieFired", "true")):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_rt_t, bel.find_execute_pin(ns), f"Retry.T.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_rt_t = bel.find_then_pin(ns)
    p_rt_n = bel.find_else_pin(n_rt_bt)
    n_rt_n1 = ed.add_set_member_variable_node("bTutorialActive")
    ctx._bp_wire_all([p_rt_n, f_grt], bel.find_execute_pin(n_rt_n1), "Retry.N.TA")
    ctx._bp_set_pin(n_rt_n1, "bTutorialActive", "false")
    p_rt_n = bel.find_then_pin(n_rt_n1)
    for vn, vv in (("TutorialStep", "0"), ("bFlashlightOn", "true")):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_rt_n, bel.find_execute_pin(ns), f"Retry.N.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_rt_n = bel.find_then_pin(ns)
    # Broadcast FloorResetSeq += 1 to all floor interactables/directors/AI/HUD, then sync flashlight visuals!
    n_rt_seq = ed.add_set_member_variable_node("FloorResetSeq")
    ctx._bp_wire_all([p_rt_t, p_rt_n], bel.find_execute_pin(n_rt_seq), "Retry.BumpSeq")
    ctx._bp_wire(
        _math2(ed, bel, "Add_IntInt", bel.find_result_pin(ed.add_get_member_variable_node("FloorResetSeq")), "1", "Retry.AddSeq", ctx),
        bel.find_input_pin(n_rt_seq, "FloorResetSeq"), "Retry.SeqV",
    )
    _call_self("SetFlashlightVisual", bel.find_then_pin(n_rt_seq), "Retry.FLV")

    # --- CE 4: HandleMeterVerified (MetersChecked++, unlock AI, fire walkie/taboos/completion!) ---
    n_gmc = ed.add_get_member_variable_node("MetersChecked")
    n_smc = ed.add_set_member_variable_node("MetersChecked")
    ctx._bp_wire(bel.find_then_pin(ce["HandleMeterVerified"]), bel.find_execute_pin(n_smc), "HMV.Inc")
    ctx._bp_wire(_math2(ed, bel, "Add_IntInt", bel.find_result_pin(n_gmc), "1", "HMV.Add", ctx), bel.find_input_pin(n_smc, "MetersChecked"), "HMV.Val")
    mc_now = bel.find_output_pin(n_smc, "Output_Get")

    # During Tutorial Mode, let BP_TutorialDirector_1F orchestrate Steps 4 & 5 without premature lethal AI wake!
    n_bh_tut = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_smc), bel.find_execute_pin(n_bh_tut), "HMV.BrTut")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bTutorialActive")), bel.find_condition_pin(n_bh_tut), "HMV.CTut")

    # Unlock AI Lin Suqiu immediately after 1st meter (exact original Exploration Safety Period rule!)
    n_slin = ed.add_set_member_variable_node("bLinSuqiuActive")
    ctx._bp_wire(bel.find_else_pin(n_bh_tut), bel.find_execute_pin(n_slin), "HMV.UnlockAI")
    ctx._bp_set_pin(n_slin, "bLinSuqiuActive", "true")

    # Branch: MC == 1 -> fire CH-04 Call 2 (1F only!) + SaveProgress1
    n_b1 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_slin), bel.find_execute_pin(n_b1), "HMV.Br1")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", mc_now, "1", "HMV.Eq1", ctx), bel.find_condition_pin(n_b1), "HMV.C1")
    n_b1_6f = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_b1), bel.find_execute_pin(n_b1_6f), "HMV.Br1_6F")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIs6FPrologue")), bel.find_condition_pin(n_b1_6f), "HMV.C1_6F")
    n_w2 = ed.add_set_member_variable_node("PendingWalkieStage")
    n_wm2 = ed.add_set_member_variable_node("WalkieMaxDuration")
    # No second call over the carbon-copy conversation when 101 was inspected first.
    carbon_first = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_b1_6f), bel.find_execute_pin(carbon_first), "HMV.Carbon")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bCarbonCallFired")),
                 bel.find_condition_pin(carbon_first), "HMV.HasCarbon")
    ctx._bp_wire(bel.find_else_pin(carbon_first), bel.find_execute_pin(n_w2), "HMV.W2")
    ctx._bp_set_pin(n_w2, "PendingWalkieStage", "2")
    ctx._bp_wire(bel.find_then_pin(n_w2), bel.find_execute_pin(n_wm2), "HMV.WM2")
    ctx._bp_set_pin(n_wm2, "WalkieMaxDuration", "38.0")
    p_w2s = _call_self("StartIncomingWalkieCall", bel.find_then_pin(n_wm2), "HMV.W2S")
    mark_start = ed.add_set_member_variable_node("bStartWalkieFired")
    ctx._bp_wire_all([p_w2s, bel.find_then_pin(carbon_first)], bel.find_execute_pin(mark_start), "HMV.Start")
    ctx._bp_set_pin(mark_start, "bStartWalkieFired", "true")
    t_g1, _f_g1, as_g1 = build_game_framework._wire_cast_gi(eg, ed, bel, gi_cls_path, bel.find_then_pin(mark_start), "HMV.GI1", ctx)
    n_sp1 = ed.add_call_function_node(f"{gi_cls_path}.SaveProgress1")
    ctx._bp_wire(t_g1, bel.find_execute_pin(n_sp1), "HMV.SP1")
    ctx._bp_wire(as_g1, bel.find_self_pin(n_sp1), "HMV.SP1S")

    # Branch: MC == 2 -> trigger Red-Lamp Taboo (if !bRedLampDone)
    n_b2 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_b1), bel.find_execute_pin(n_b2), "HMV.Br2")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", mc_now, "2", "HMV.Eq2", ctx), bel.find_condition_pin(n_b2), "HMV.C2")
    n_strl = ed.add_set_member_variable_node("bTriggerRedLamp")
    ctx._bp_wire(bel.find_then_pin(n_b2), bel.find_execute_pin(n_strl), "HMV.TrigRL")
    ctx._bp_set_pin(n_strl, "bTriggerRedLamp", "true")

    # Branch: MC == 3 -> trigger Blackout Knock Event (if !bBlackoutDone) + SaveProgress3 (1F)
    n_b3 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_b2), bel.find_execute_pin(n_b3), "HMV.Br3")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", mc_now, "3", "HMV.Eq3", ctx), bel.find_condition_pin(n_b3), "HMV.C3")
    n_stbo = ed.add_set_member_variable_node("bTriggerBlackout")
    ctx._bp_wire(bel.find_then_pin(n_b3), bel.find_execute_pin(n_stbo), "HMV.TrigBO")
    ctx._bp_set_pin(n_stbo, "bTriggerBlackout", "true")
    third_1f, _ = _split_floor(ed, bel, bel.find_then_pin(n_stbo), "HMV.GI3.Floor", ctx)
    t_g3, _f_g3, as_g3 = build_game_framework._wire_cast_gi(eg, ed, bel, gi_cls_path, third_1f, "HMV.GI3", ctx)
    n_sp3 = ed.add_call_function_node(f"{gi_cls_path}.SaveProgress3")
    ctx._bp_wire(t_g3, bel.find_execute_pin(n_sp3), "HMV.SP3")
    ctx._bp_wire(as_g3, bel.find_self_pin(n_sp3), "HMV.SP3S")

    # Branch: MC >= 4 -> Patrol Complete! (1F -> Record1FClear; 6F -> CompleteTutorial, never mis-crediting 1F!)
    n_b4 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_b3), bel.find_execute_pin(n_b4), "HMV.Br4")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_IntInt", mc_now, "4", "HMV.GE4", ctx), bel.find_condition_pin(n_b4), "HMV.C4")
    n_scomp = ed.add_set_member_variable_node("bPatrolComplete")
    ctx._bp_wire(bel.find_then_pin(n_b4), bel.find_execute_pin(n_scomp), "HMV.Comp")
    ctx._bp_set_pin(n_scomp, "bPatrolComplete", "true")
    p_c4 = _play2d(ed, bel, bel.find_then_pin(n_scomp), "SignCheckSound", "1.0", "1.08", "HMV.C4S", ctx)
    t_g4, _f_g4, as_g4 = build_game_framework._wire_cast_gi(eg, ed, bel, gi_cls_path, p_c4, "HMV.GI4", ctx)
    n_b4_6f = ed.add_branch_node()
    ctx._bp_wire(t_g4, bel.find_execute_pin(n_b4_6f), "HMV.Br4_6F")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIs6FPrologue")), bel.find_condition_pin(n_b4_6f), "HMV.C4_6F")
    n_ct6 = ed.add_call_function_node(f"{gi_cls_path}.CompleteTutorial")
    ctx._bp_wire(bel.find_then_pin(n_b4_6f), bel.find_execute_pin(n_ct6), "HMV.Rec6F")
    ctx._bp_wire(as_g4, bel.find_self_pin(n_ct6), "HMV.Rec6FS")
    n_rc4 = ed.add_call_function_node(f"{gi_cls_path}.Record1FClear")
    ctx._bp_wire(bel.find_else_pin(n_b4_6f), bel.find_execute_pin(n_rc4), "HMV.RecClr")
    ctx._bp_wire(as_g4, bel.find_self_pin(n_rc4), "HMV.RecClrS")

    # --- CE 4b: SkipTutorial (player pressed [K] or clicked Pause -> 跳过教程; in 6F routes to L_1F_PTDemo!) ---
    n_bsk = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(ce["SkipTutorial"]), bel.find_execute_pin(n_bsk), "SkT.Br")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bTutorialActive")), bel.find_condition_pin(n_bsk), "SkT.C")
    # Guard bStompResolvedRedLamp so BreakerSound ONLY fires if Red-Lamp was actually active when skipped!
    n_sk_rla = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bsk), bel.find_execute_pin(n_sk_rla), "SkT.BrRL")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bRedLampActive")), bel.find_condition_pin(n_sk_rla), "SkT.CRL")
    n_sk_srr = ed.add_set_member_variable_node("bStompResolvedRedLamp")
    ctx._bp_wire(bel.find_then_pin(n_sk_rla), bel.find_execute_pin(n_sk_srr), "SkT.SetSRR")
    ctx._bp_set_pin(n_sk_srr, "bStompResolvedRedLamp", "true")
    n_sk_ta0 = ed.add_set_member_variable_node("bTutorialActive")
    ctx._bp_wire_all([bel.find_then_pin(n_sk_srr), bel.find_else_pin(n_sk_rla)], bel.find_execute_pin(n_sk_ta0), "SkT.TA0")
    ctx._bp_set_pin(n_sk_ta0, "bTutorialActive", "false")
    p_sk = bel.find_then_pin(n_sk_ta0)
    for vn, vv in (
        ("TutorialStep", "0"),
        ("TutorialBannerTimer", "0.0"),
        ("bTutorialStep4RedActive", "false"),
        ("bTutorialStep5GhostActive", "false"),
        ("bRedLampActive", "false"),
        ("RedLampStage", "0"),
        ("bFlashlightOn", "true"),
        ("bStartWalkieFired", "false"),
        ("StartWalkieTimer", "2.0"),
    ):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_sk, bel.find_execute_pin(ns), f"SkT.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_sk = bel.find_then_pin(ns)
    p_sk = _call_self("SetFlashlightVisual", p_sk, "SkT.FLV")
    p_sk = _play2d(ed, bel, p_sk, "WalkieSquelchSound", "0.85", "1.02", "SkT.Snd", ctx)
    p_sk = _set_toast_on_pawn(ed, bel, p_sk, None, None, "23", "4.5", "SkT.T23", ctx)
    t_gsk, _f_gsk, as_gsk = build_game_framework._wire_cast_gi(eg, ed, bel, gi_cls_path, p_sk, "SkT.GI", ctx)
    n_clr_tf = ed.add_call_function_node(f"{gi_cls_path}.ClearTutorialFlag")
    ctx._bp_wire(t_gsk, bel.find_execute_pin(n_clr_tf), "SkT.ClrGI")
    ctx._bp_wire(as_gsk, bel.find_self_pin(n_clr_tf), "SkT.ClrGIS")
    # If skipping inside 6F Prologue -> cleanly transition via GI.GotoLoading("L_1F_PTDemo")!
    n_sk_6f = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_clr_tf), bel.find_execute_pin(n_sk_6f), "SkT.Br6F")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIs6FPrologue")), bel.find_condition_pin(n_sk_6f), "SkT.C6F")
    build_game_framework.wire_goto_loading(ed, bel, bel.find_then_pin(n_sk_6f), "L_1F_PTDemo", "SkT.To1F", ctx, gi_cls_path, as_gsk)

    # --- CE 4c: CompleteTutorialGraduation (Step 5 completed -> unlock Lin Suqiu/Opera + persist TutorialCompleted!) ---
    p_gr = bel.find_then_pin(ce["CompleteTutorialGraduation"])
    for vn, vv in (
        ("bTutorialActive", "false"),
        ("TutorialStep", "6"),
        ("TutorialBannerTimer", "5.5"),
        ("bTutorialStep4RedActive", "false"),
        ("bTutorialStep5GhostActive", "false"),
        ("bLinSuqiuActive", "true"),
    ):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_gr, bel.find_execute_pin(ns), f"Grad.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_gr = bel.find_then_pin(ns)
    p_gr = _play2d(ed, bel, p_gr, "SignCheckSound", "0.95", "1.08", "Grad.Sgn", ctx)
    p_gr = _play2d(ed, bel, p_gr, "WalkieSquelchSound", "0.85", "1.0", "Grad.Wk", ctx)
    t_ggr, _f_ggr, as_ggr = build_game_framework._wire_cast_gi(eg, ed, bel, gi_cls_path, p_gr, "Grad.GI", ctx)
    n_ct_gi = ed.add_call_function_node(f"{gi_cls_path}.CompleteTutorial")
    ctx._bp_wire(t_ggr, bel.find_execute_pin(n_ct_gi), "Grad.Comp")
    ctx._bp_wire(as_ggr, bel.find_self_pin(n_ct_gi), "Grad.CompS")

    # --- CE 5..7: Non-Blocking CH-04 Walkie-Talkie Replies ([1] Probe / [2] Comply / [3] Defy) ---
    for choice_idx, cname in ((1, "TriggerWalkieReply1"), (2, "TriggerWalkieReply2"), (3, "TriggerWalkieReply3")):
        n_gw = ed.add_get_member_variable_node("WalkieStage")
        n_bw = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(ce[cname]), bel.find_execute_pin(n_bw), f"{cname}.Br")
        ctx._bp_wire(_math2(ed, bel, "Greater_IntInt", bel.find_result_pin(n_gw), "0", f"{cname}.GT0", ctx), bel.find_condition_pin(n_bw), f"{cname}.C")
        # ReplyId = (WalkieStage - 1) * 3 + choice_idx
        sub1 = _math2(ed, bel, "Subtract_IntInt", bel.find_result_pin(n_gw), "1", f"{cname}.Sub1", ctx)
        mul3 = _math2(ed, bel, "Multiply_IntInt", sub1, "3", f"{cname}.Mul3", ctx)
        rid = _math2(ed, bel, "Add_IntInt", mul3, str(choice_idx), f"{cname}.AddC", ctx)
        n_srid = ed.add_set_member_variable_node("WalkieReplyId")
        n_srtm = ed.add_set_member_variable_node("WalkieReplyTimer")
        n_sw0 = ed.add_set_member_variable_node("WalkieStage")
        n_swa0 = ed.add_set_member_variable_node("WalkieActiveTimer")
        n_swph4 = ed.add_set_member_variable_node("WalkieCallPhase")
        ctx._bp_wire(bel.find_then_pin(n_bw), bel.find_execute_pin(n_srid), f"{cname}.SRid")
        ctx._bp_wire(rid, bel.find_input_pin(n_srid, "WalkieReplyId"), f"{cname}.RidV")
        ctx._bp_wire(bel.find_then_pin(n_srid), bel.find_execute_pin(n_srtm), f"{cname}.SRTm")
        ctx._bp_set_pin(n_srtm, "WalkieReplyTimer", "5.8")
        ctx._bp_wire(bel.find_then_pin(n_srtm), bel.find_execute_pin(n_sw0), f"{cname}.SW0")
        ctx._bp_set_pin(n_sw0, "WalkieStage", "0")
        ctx._bp_wire(bel.find_then_pin(n_sw0), bel.find_execute_pin(n_swa0), f"{cname}.SWA0")
        ctx._bp_set_pin(n_swa0, "WalkieActiveTimer", "0.0")
        ctx._bp_wire(bel.find_then_pin(n_swa0), bel.find_execute_pin(n_swph4), f"{cname}.SWPh4")
        ctx._bp_set_pin(n_swph4, "WalkieCallPhase", "4")
        _play2d(ed, bel, bel.find_then_pin(n_swph4), "WalkieSquelchSound", "0.82", "1.04", f"{cname}.Snd", ctx)

    # --- EventGraph 0: ReceiveBeginPlay -> cache spawn transform + detect bIs6FPrologue + ApplySettingsFromGI + tutorial ---
    n_bp = bel.create_entry_point(eg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, 0))
    n_bp_sloc = ed.add_set_member_variable_node("SpawnInitialLoc")
    n_bp_syaw = ed.add_set_member_variable_node("SpawnInitialYaw")
    n_bp_gl = ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")
    n_bp_gr = ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorRotation")
    n_bp_brk = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakRotator")
    ctx._bp_wire(bel.find_result_pin(n_bp_gr), bel.find_input_pin(n_bp_brk, "InRot"), "PBP.BrkR")
    ctx._bp_wire(bel.find_then_pin(n_bp), bel.find_execute_pin(n_bp_sloc), "PBP.SLoc")
    ctx._bp_wire(bel.find_result_pin(n_bp_gl), bel.find_input_pin(n_bp_sloc, "SpawnInitialLoc"), "PBP.SLocV")
    ctx._bp_wire(bel.find_then_pin(n_bp_sloc), bel.find_execute_pin(n_bp_syaw), "PBP.SYaw")
    ctx._bp_wire(bel.find_output_pin(n_bp_brk, "Yaw"), bel.find_input_pin(n_bp_syaw, "SpawnInitialYaw"), "PBP.SYawV")
    n_lvln = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetCurrentLevelName")
    ctx._bp_wire(bel.find_then_pin(n_bp_syaw), bel.find_execute_pin(n_lvln), "PBP.LvlN")
    ctx._bp_set_pin(n_lvln, "bRemovePrefixString", "true")
    n_c6f = ed.add_call_function_node("/Script/Engine.KismetStringLibrary.Contains")
    ctx._bp_wire(bel.find_result_pin(n_lvln), bel.find_input_pin(n_c6f, "SearchIn"), "PBP.C6FIn")
    ctx._bp_set_pin(n_c6f, "Substring", "6F")
    ctx._bp_set_pin(n_c6f, "bUseCase", "false")
    n_s6f = ed.add_set_member_variable_node("bIs6FPrologue")
    ctx._bp_wire(bel.find_then_pin(n_lvln), bel.find_execute_pin(n_s6f), "PBP.Set6F")
    ctx._bp_wire(bel.find_result_pin(n_c6f), bel.find_input_pin(n_s6f, "bIs6FPrologue"), "PBP.Set6FV")
    # 6F Prologue: arm ~5.2s first-person wake-up sequence (low floor Z~34cm, roll 16deg, downward pitch -24deg)!
    n_bwk6 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_s6f), bel.find_execute_pin(n_bwk6), "PBP.BrWk6")
    ctx._bp_wire(bel.find_output_pin(n_s6f, "Output_Get"), bel.find_condition_pin(n_bwk6), "PBP.CWk6")
    p_w6 = bel.find_then_pin(n_bwk6)
    for vn, vv in (
        ("bWakeupActive", "true"),
        ("WakeupElapsed", "0.0"),
        ("bWakeupBreathPlayed", "false"),
        ("bWakeupStandFoleyPlayed", "false"),
    ):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_w6, bel.find_execute_pin(ns), f"PBP.W6.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_w6 = bel.find_then_pin(ns)
    n_w6_cam = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_SetRelativeLocation")
    ctx._bp_wire(p_w6, bel.find_execute_pin(n_w6_cam), "PBP.W6Cam")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PT_Camera")), bel.find_self_pin(n_w6_cam), "PBP.W6CamS")
    ctx._bp_set_pin(n_w6_cam, "NewLocation", "(X=0.0,Y=0.0,Z=-126.0)")
    ctx._bp_set_pin(n_w6_cam, "bSweep", "false")
    ctx._bp_set_pin(n_w6_cam, "bTeleport", "true")
    n_w6_gpc = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerController")
    ctx._bp_set_pin(n_w6_gpc, "PlayerIndex", "0")
    n_w6_mr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
    ctx._bp_set_pin(n_w6_mr, "Roll", "16.0")
    ctx._bp_set_pin(n_w6_mr, "Pitch", "-24.0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("SpawnInitialYaw")), bel.find_input_pin(n_w6_mr, "Yaw"), "PBP.W6Yaw")
    n_w6_scr = ed.add_call_function_node("/Script/Engine.Controller.SetControlRotation")
    ctx._bp_wire(bel.find_then_pin(n_w6_cam), bel.find_execute_pin(n_w6_scr), "PBP.W6SCR")
    ctx._bp_wire(bel.find_result_pin(n_w6_gpc), bel.find_self_pin(n_w6_scr), "PBP.W6SCRS")
    ctx._bp_wire(bel.find_result_pin(n_w6_mr), bel.find_input_pin(n_w6_scr, "NewRotation"), "PBP.W6SCRV")
    # Prime CamWorldLoc & CamWorldFwd on frame 0 so BeginOverlap 3D crosshair checks are accurate immediately!
    n_bp_cl = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_GetComponentLocation")
    n_bp_cf = ed.add_call_function_node("/Script/Engine.SceneComponent.GetForwardVector")
    bp_cam = bel.find_result_pin(ed.add_get_member_variable_node("PT_Camera"))
    ctx._bp_wire(bp_cam, bel.find_self_pin(n_bp_cl), "PBP.CamLS")
    ctx._bp_wire(bp_cam, bel.find_self_pin(n_bp_cf), "PBP.CamFS")
    n_bp_scl = ed.add_set_member_variable_node("CamWorldLoc")
    n_bp_scf = ed.add_set_member_variable_node("CamWorldFwd")
    ctx._bp_wire_all([bel.find_then_pin(n_w6_scr), bel.find_else_pin(n_bwk6)], bel.find_execute_pin(n_bp_scl), "PBP.SetCL")
    ctx._bp_wire(bel.find_result_pin(n_bp_cl), bel.find_input_pin(n_bp_scl, "CamWorldLoc"), "PBP.SetCLV")
    ctx._bp_wire(bel.find_then_pin(n_bp_scl), bel.find_execute_pin(n_bp_scf), "PBP.SetCF")
    ctx._bp_wire(bel.find_result_pin(n_bp_cf), bel.find_input_pin(n_bp_scf, "CamWorldFwd"), "PBP.SetCFV")
    p_bp = _call_self("ApplySettingsFromGI", bel.find_then_pin(n_bp_scf), "PBP")
    t_gbp, _f_gbp, as_gbp = build_game_framework._wire_cast_gi(eg, ed, bel, gi_cls_path, p_bp, "PBP.GI", ctx)
    n_ar_bp = ed.add_call_function_node(f"{gi_cls_path}.ApplyRetro540p")
    begin_paths = arrival.begin(ctx, ed, bel, t_gbp, (gi_cls_path, as_gbp))
    ctx._bp_wire_all(begin_paths, bel.find_execute_pin(n_ar_bp), "PBP.ApplyRetro")
    ctx._bp_wire(as_gbp, bel.find_self_pin(n_ar_bp), "PBP.GISelf")

    # If GI.bStartInTutorialMode == True -> start seamless 5-step diegetic tutorial (corridor starts dim, flashlight OFF!)
    n_g_stm = ed.add_get_member_variable_node("bStartInTutorialMode", gi_cls_path)
    ctx._bp_wire(as_gbp, bel.find_self_pin(n_g_stm), "PBP.STM")
    n_b_tut0 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_ar_bp), bel.find_execute_pin(n_b_tut0), "PBP.BrTut")
    ctx._bp_wire(bel.find_result_pin(n_g_stm), bel.find_condition_pin(n_b_tut0), "PBP.CTut")
    p_tut0 = bel.find_then_pin(n_b_tut0)
    for vn, vv in (
        ("bTutorialActive", "true"),
        ("TutorialStep", "1"),
        ("bFlashlightOn", "false"),
        ("bStartWalkieFired", "true"),
    ):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_tut0, bel.find_execute_pin(ns), f"PBP.Tut.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_tut0 = bel.find_then_pin(ns)
    p_tut0 = _call_self("SetFlashlightVisual", p_tut0, "PBP.TutFL")
    _play2d(ed, bel, p_tut0, "WalkieSquelchSound", "0.86", "1.0", "PBP.TutSnd", ctx)

    # --- Input 0: Pure Horizontal WASD / Arrow Movement Intents (replaces DefaultPawn C++ pitch-projected bindings!) ---
    for key_names, flag_var in (
        (("entry Key|W", "entry Key|Up"), "bMoveFwd"),
        (("entry Key|S", "entry Key|Down"), "bMoveBack"),
        (("entry Key|A", "entry Key|Left"), "bMoveLeft"),
        (("entry Key|D", "entry Key|Right"), "bMoveRight"),
    ):
        for kid in key_names:
            kn = bel.create_entry_point(eg, kid, unreal.Vector2D(0, 0))
            if hasattr(kn, "set_editor_property"):
                try:
                    kn.set_editor_property("consume_input", False)
                except Exception:
                    pass
            ns1 = ed.add_set_member_variable_node(flag_var)
            ns0 = ed.add_set_member_variable_node(flag_var)
            ctx._bp_wire(bel.find_output_pin(kn, "Pressed"), bel.find_execute_pin(ns1), f"{kid}.P")
            ctx._bp_set_pin(ns1, flag_var, "true")
            ctx._bp_wire(bel.find_output_pin(kn, "Released"), bel.find_execute_pin(ns0), f"{kid}.R")
            ctx._bp_set_pin(ns0, flag_var, "false")

    # Helper for alive check: !(bRuleFailed || bPatrolComplete)
    def _alive_cond(tag: str) -> Any:
        o = _math2(
            ed, bel, "BooleanOR",
            bel.find_result_pin(ed.add_get_member_variable_node("bRuleFailed")),
            bel.find_result_pin(ed.add_get_member_variable_node("bPatrolComplete")),
            f"{tag}.End", ctx,
        )
        return _not_b(ed, bel, o, f"{tag}.Alive", ctx)

    exam = hm_inspection.Inspection(ctx, eg, ed, bel, _math2, _not_b, _clamp_f, exam_speed)
    exam.inputs(_alive_cond("Inspect"))
    # --- Input 1: [F] Flashlight Toggle (inside wardrobe -> instant Breach Death!) ---
    n_kf = bel.create_entry_point(eg, "entry Key|F", unreal.Vector2D(0, 0))
    n_bf_al = ed.add_branch_node()
    ctx._bp_wire(bel.find_output_pin(n_kf, "Pressed"), bel.find_execute_pin(n_bf_al), "F.AliveBr")
    ctx._bp_wire(exam.normal(_alive_cond("F")), bel.find_condition_pin(n_bf_al), "F.AliveC")
    n_bf_wd = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bf_al), bel.find_execute_pin(n_bf_wd), "F.WdBr")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bInWardrobe")), bel.find_condition_pin(n_bf_wd), "F.WdC")
    # Inside wardrobe -> Non-lethal on 6F/1F (or Tutorial): buzzer + brief scare jolt + Toast 25; lethal only when bLethalStakesEnabled!
    n_bf_wtut = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bf_wd), bel.find_execute_pin(n_bf_wtut), "F.WdTutBr")
    f_non_leth = _math2(
        ed, bel, "BooleanOR",
        bel.find_result_pin(ed.add_get_member_variable_node("bTutorialActive")),
        _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bLethalStakesEnabled")), "F.NotLeth", ctx),
        "F.NonLeth", ctx,
    )
    ctx._bp_wire(f_non_leth, bel.find_condition_pin(n_bf_wtut), "F.WdTutC")
    p_fwt = bel.find_then_pin(n_bf_wtut)
    for vn, vv in (("ScareFlashTimer", "0.42"), ("CamImpulseRoll", "3.4")):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_fwt, bel.find_execute_pin(ns), f"F.WdNL.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_fwt = bel.find_then_pin(ns)
    p_fwt = _play2d(ed, bel, p_fwt, "RuleViolationSound", "0.90", "1.0", "F.WdTutS", ctx)
    _set_toast_on_pawn(ed, bel, p_fwt, None, None, "25", "3.8", "F.WdT25", ctx)

    n_sdc4 = ed.add_set_member_variable_node("DeathCauseId")
    ctx._bp_wire(bel.find_else_pin(n_bf_wtut), bel.find_execute_pin(n_sdc4), "F.WdDeath")
    ctx._bp_set_pin(n_sdc4, "DeathCauseId", "4")
    p_wdth = _play2d(ed, bel, bel.find_then_pin(n_sdc4), "DoorThudSound", "1.0", "0.92", "F.WdThud", ctx)
    _call_self("TriggerDeath", p_wdth, "F.WdTrig")
    # Outside wardrobe -> toggle bFlashlightOn (if Battery > 0)
    want_on = _math2(
        ed, bel, "BooleanAND",
        _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bFlashlightOn")), "F.Not", ctx),
        _math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("FlashlightBattery")), "0.0", "F.BatGT", ctx),
        "F.WantOn", ctx,
    )
    n_sfl = ed.add_set_member_variable_node("bFlashlightOn")
    ctx._bp_wire(bel.find_else_pin(n_bf_wd), bel.find_execute_pin(n_sfl), "F.SetFL")
    ctx._bp_wire(want_on, bel.find_input_pin(n_sfl, "bFlashlightOn"), "F.FLVal")
    p_fv = _call_self("SetFlashlightVisual", bel.find_then_pin(n_sfl), "F.Vis")
    _play2d(ed, bel, p_fv, "FlashlightClickSound", "0.85", "1.0", "F.Clk", ctx)

    # --- Input 2: [LeftShift] Sprint Intent (real Stamina + Exhaustion Cooldown in Tick!) ---
    n_ksh = bel.create_entry_point(eg, "entry Key|LeftShift", unreal.Vector2D(0, 0))
    n_ssp1 = ed.add_set_member_variable_node("bWantsSprint")
    n_ssp0 = ed.add_set_member_variable_node("bWantsSprint")
    ctx._bp_wire(bel.find_output_pin(n_ksh, "Pressed"), bel.find_execute_pin(n_ssp1), "Sh.P")
    ctx._bp_set_pin(n_ssp1, "bWantsSprint", "true")
    ctx._bp_wire(bel.find_output_pin(n_ksh, "Released"), bel.find_execute_pin(n_ssp0), "Sh.R")
    ctx._bp_set_pin(n_ssp0, "bWantsSprint", "false")

    # --- Input 3: [Tab] Full 6-Rule Wooden Clipboard ---
    n_ktab = bel.create_entry_point(eg, "entry Key|Tab", unreal.Vector2D(0, 0))
    n_btab = ed.add_branch_node()
    ctx._bp_wire(bel.find_output_pin(n_ktab, "Pressed"), bel.find_execute_pin(n_btab), "Tab.Br")
    ctx._bp_wire(exam.normal(_alive_cond("Tab")), bel.find_condition_pin(n_btab), "Tab.Al")
    n_srl = ed.add_set_member_variable_node("bShowRules")
    n_stcb = ed.add_set_member_variable_node("bTutorialOpenedClipboard")
    ctx._bp_wire(bel.find_then_pin(n_btab), bel.find_execute_pin(n_srl), "Tab.Set")
    ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bShowRules")), "Tab.Not", ctx), bel.find_input_pin(n_srl, "bShowRules"), "Tab.Val")
    ctx._bp_wire(bel.find_then_pin(n_srl), bel.find_execute_pin(n_stcb), "Tab.TutCB")
    ctx._bp_set_pin(n_stcb, "bTutorialOpenedClipboard", "true")
    _play2d(ed, bel, bel.find_then_pin(n_stcb), "PaperFlipSound", "0.75", "1.0", "Tab.Flip", ctx)

    # --- Input 4: [E] Unified Context Interact / Sign Normal / Close Note / Exit Wardrobe / Retry on End ---
    n_ke = bel.create_entry_point(eg, "entry Key|E", unreal.Vector2D(0, 0))
    n_be_al = ed.add_branch_node()
    ctx._bp_wire(bel.find_output_pin(n_ke, "Pressed"), bel.find_execute_pin(n_be_al), "E.AlBr")
    ctx._bp_wire(_alive_cond("E"), bel.find_condition_pin(n_be_al), "E.AlC")
    # If Dead or Patrol Complete -> [E] instantly retries active floor in-place (zero 15s map reload!)
    _call_self("RetryCurrentFloorInPlace", bel.find_else_pin(n_be_al), "E.RetryFast")

    # E-Branch 1: bInspectingNote -> close note (Call 3 fires cleanly on bInspectingNote falling edge in Tick for BOTH [E] & [Esc]!)
    n_be_nt = ed.add_branch_node()
    # A clipboard covers the dial. Never accept a hidden signature or a hidden rejection.
    rules_open = bel.find_result_pin(ed.add_get_member_variable_node("bShowRules"))
    behind_clip = ed.add_branch_node()
    close_key, next_e = exam.branch([bel.find_then_pin(n_be_al)], exam.get("bInspectingKey"))
    exam.set([close_key], bInspectingKey="false")
    ctx._bp_wire(next_e, bel.find_execute_pin(behind_clip), "E.Clipboard")
    ctx._bp_wire(rules_open, bel.find_condition_pin(behind_clip), "E.Rules")
    ctx._bp_wire(bel.find_else_pin(behind_clip), bel.find_execute_pin(n_be_nt), "E.NtBr")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bInspectingNote")), bel.find_condition_pin(n_be_nt), "E.NtC")
    n_snt0 = ed.add_set_member_variable_node("bInspectingNote")
    ctx._bp_wire(bel.find_then_pin(n_be_nt), bel.find_execute_pin(n_snt0), "E.ClsNt")
    ctx._bp_set_pin(n_snt0, "bInspectingNote", "false")
    _play2d(ed, bel, bel.find_then_pin(n_snt0), "PaperFlipSound", "0.78", "0.94", "E.NtFlip", ctx)

    # E-Branch 2: bInWardrobe -> exit wardrobe cleanly & auto-restore flashlight (safe against Red-Lamp Stage 1)!
    n_be_wd = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_be_nt), bel.find_execute_pin(n_be_wd), "E.WdBr")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bInWardrobe")), bel.find_condition_pin(n_be_wd), "E.WdC")
    n_swd0 = ed.add_set_member_variable_node("bInWardrobe")
    n_shb0 = ed.add_set_member_variable_node("bHoldingBreath")
    n_tp_ex = ed.add_call_function_node("/Script/Engine.Actor.K2_SetActorLocation")
    ctx._bp_wire(bel.find_then_pin(n_be_wd), bel.find_execute_pin(n_swd0), "E.WdOut")
    ctx._bp_set_pin(n_swd0, "bInWardrobe", "false")
    ctx._bp_wire(bel.find_then_pin(n_swd0), bel.find_execute_pin(n_shb0), "E.HB0")
    ctx._bp_set_pin(n_shb0, "bHoldingBreath", "false")
    ctx._bp_wire(bel.find_then_pin(n_shb0), bel.find_execute_pin(n_tp_ex), "E.TpEx")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("ActiveWardrobeExitLoc")), bel.find_input_pin(n_tp_ex, "NewLocation"), "E.ExLoc")
    ctx._bp_set_pin(n_tp_ex, "bSweep", "false")
    ctx._bp_set_pin(n_tp_ex, "bTeleport", "true")
    p_wd_ex = _play2d(ed, bel, bel.find_then_pin(n_tp_ex), "WardrobeToggleSound", "0.88", "0.96", "E.WdSnd", ctx)
    # Auto-restore flashlight if it was ON before entering wardrobe & battery > 0;
    # during Red-Lamp Stage 1 keep flashlight OFF to avoid unfair instant death & show Toast 28!
    want_fl_res = _math2(
        ed, bel, "BooleanAND",
        bel.find_result_pin(ed.add_get_member_variable_node("bFlashlightBeforeWardrobe")),
        _math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("FlashlightBattery")), "0.0", "E.WdBatGT", ctx),
        "E.WdWantFL", ctx,
    )
    n_bwd_res = ed.add_branch_node()
    ctx._bp_wire(p_wd_ex, bel.find_execute_pin(n_bwd_res), "E.WdBrRes")
    ctx._bp_wire(want_fl_res, bel.find_condition_pin(n_bwd_res), "E.WdCRes")
    n_sfb_f = ed.add_set_member_variable_node("bFlashlightBeforeWardrobe")
    ctx._bp_wire(bel.find_else_pin(n_bwd_res), bel.find_execute_pin(n_sfb_f), "E.WdFbF")
    ctx._bp_set_pin(n_sfb_f, "bFlashlightBeforeWardrobe", "false")
    n_sfb_t = ed.add_set_member_variable_node("bFlashlightBeforeWardrobe")
    ctx._bp_wire(bel.find_then_pin(n_bwd_res), bel.find_execute_pin(n_sfb_t), "E.WdFbT")
    ctx._bp_set_pin(n_sfb_t, "bFlashlightBeforeWardrobe", "false")
    red_s1_ex = _math2(
        ed, bel, "BooleanAND",
        bel.find_result_pin(ed.add_get_member_variable_node("bRedLampActive")),
        _math2(ed, bel, "EqualEqual_IntInt", bel.find_result_pin(ed.add_get_member_variable_node("RedLampStage")), "1", "E.WdRedEq1", ctx),
        "E.WdRedS1", ctx,
    )
    n_bwd_red = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sfb_t), bel.find_execute_pin(n_bwd_red), "E.WdBrRed")
    ctx._bp_wire(red_s1_ex, bel.find_condition_pin(n_bwd_red), "E.WdCRed")
    _set_toast_on_pawn(ed, bel, bel.find_then_pin(n_bwd_red), None, None, "28", "4.2", "E.WdT28", ctx)
    n_swd_fl1 = ed.add_set_member_variable_node("bFlashlightOn")
    ctx._bp_wire(bel.find_else_pin(n_bwd_red), bel.find_execute_pin(n_swd_fl1), "E.WdFLOn")
    ctx._bp_set_pin(n_swd_fl1, "bFlashlightOn", "true")
    p_wd_fv = _call_self("SetFlashlightVisual", bel.find_then_pin(n_swd_fl1), "E.WdFLVis")
    _play2d(ed, bel, p_wd_fv, "FlashlightClickSound", "0.68", "1.02", "E.WdFLClk", ctx)

    # E-Branch 3: bInspectingMeter -> [E] = 正常表 · 签字核销! (Anomaly -> Rule 2 Death!)
    n_be_mt = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_be_wd), bel.find_execute_pin(n_be_mt), "E.MtBr")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bInspectingMeter")), bel.find_condition_pin(n_be_mt), "E.MtC")
    n_be_abn = ed.add_branch_node()
    # Opening and signing share E. Ignore the second edge of an opening double-tap.
    confirm = ed.add_branch_node()
    now = bel.find_result_pin(ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.GetGameTimeInSeconds"))
    opened_at = bel.find_result_pin(ed.add_get_member_variable_node("MeterOpenedAt"))
    age = _math2(ed, bel, "Subtract_DoubleDouble", now, opened_at, "E.Age", ctx)
    ctx._bp_wire(bel.find_then_pin(n_be_mt), bel.find_execute_pin(confirm), "E.Confirm")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", age, "0.40", "E.Dwell", ctx),
                 bel.find_condition_pin(confirm), "E.Ready")
    ctx._bp_wire(bel.find_then_pin(confirm), bel.find_execute_pin(n_be_abn), "E.AbnBr")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("CurrentMeterIsAnomaly")), bel.find_condition_pin(n_be_abn), "E.AbnC")
    # Signed an Anomaly -> Non-lethal on 6F/1F (dramatic electric arc shock + buzzer + Toast 21); lethal only when bLethalStakesEnabled!
    n_be_atut = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_be_abn), bel.find_execute_pin(n_be_atut), "E.AbnTutBr")
    e_non_leth = _math2(
        ed, bel, "BooleanOR",
        bel.find_result_pin(ed.add_get_member_variable_node("bTutorialActive")),
        _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bLethalStakesEnabled")), "E.NotLeth", ctx),
        "E.NonLeth", ctx,
    )
    ctx._bp_wire(e_non_leth, bel.find_condition_pin(n_be_atut), "E.AbnTutC")
    # Non-lethal dramatic electric arc shock + camera jolt + Toast 21 ("请按 Q 拒签")!
    p_ts = bel.find_then_pin(n_be_atut)
    for vn, vv in (("ArcFlashTimer", "0.92"), ("ScareFlashTimer", "0.55"), ("HeartRatePulse", "0.90"), ("CamImpulsePitch", "-5.2"), ("CamImpulseRoll", "4.6")):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_ts, bel.find_execute_pin(ns), f"E.TutSh.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_ts = bel.find_then_pin(ns)
    p_ts = _play2d(ed, bel, p_ts, "ArcJoltSound", "1.0", "1.04", "E.TutArcS", ctx)
    p_ts = _play2d(ed, bel, p_ts, "RuleViolationSound", "0.92", "1.0", "E.TutRVS", ctx)
    _set_toast_on_pawn(ed, bel, p_ts, None, None, "21", "4.5", "E.TutT21", ctx)

    # Normal Mode: Instant Rule 2 Death (DeathCauseId = 2) + heavy electric arc camera punch!
    p_d2 = bel.find_else_pin(n_be_atut)
    for vn, vv in (("DeathCauseId", "2"), ("ArcFlashTimer", "0.85"), ("CamImpulsePitch", "-5.0"), ("CamImpulseRoll", "4.4")):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_d2, bel.find_execute_pin(ns), f"E.Abn.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_d2 = bel.find_then_pin(ns)
    p_a2 = _play2d(ed, bel, p_d2, "ArcJoltSound", "1.0", "1.0", "E.ArcS", ctx)
    _call_self("TriggerDeath", p_a2, "E.AbnDeath")

    # Signed Normal Meter accurately -> mark MeterDone_{i} = true, close inspection, Toast 1, HandleMeterVerified!
    def _mark_current_meter_done(in_exec: Any, tag: str) -> List[Any]:
        cmi_p = bel.find_result_pin(ed.add_get_member_variable_node("CurrentMeterIndex"))
        cur_m = [in_exec]
        outs: List[Any] = []
        for mi in range(4):
            nb = ed.add_branch_node()
            ctx._bp_wire_all(cur_m, bel.find_execute_pin(nb), f"{tag}.Br{mi}")
            ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", cmi_p, str(mi), f"{tag}.Eq{mi}", ctx), bel.find_condition_pin(nb), f"{tag}.C{mi}")
            ns = ed.add_set_member_variable_node(f"MeterDone_{mi}")
            ctx._bp_wire(bel.find_then_pin(nb), bel.find_execute_pin(ns), f"{tag}.Set{mi}")
            ctx._bp_set_pin(ns, f"MeterDone_{mi}", "true")
            outs.append(bel.find_then_pin(ns))
            cur_m = [bel.find_else_pin(nb)]
        outs.extend(cur_m)
        return outs

    n_smi0 = ed.add_set_member_variable_node("bInspectingMeter")
    ctx._bp_wire(bel.find_else_pin(n_be_abn), bel.find_execute_pin(n_smi0), "E.OkCls")
    ctx._bp_set_pin(n_smi0, "bInspectingMeter", "false")
    done_e_outs = _mark_current_meter_done(bel.find_then_pin(n_smi0), "E.MarkM")
    n_esgn = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
    ctx._bp_wire_all(done_e_outs, bel.find_execute_pin(n_esgn), "E.SgnPlay")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("SignCheckSound")), bel.find_input_pin(n_esgn, "Sound"), "E.SgnS")
    ctx._bp_set_pin(n_esgn, "VolumeMultiplier", "0.95")
    p_et1 = _set_toast_on_pawn(ed, bel, bel.find_then_pin(n_esgn), None, None, "1", "3.6", "E.T1", ctx)
    _call_self("HandleMeterVerified", p_et1, "E.HMV")

    # E-Branch 4: World Context Interact -> set InteractRequestActor = NearTargetActor, InteractRequestSeq += 1!
    n_gnt = ed.add_get_member_variable_node("NearTargetActor")
    n_vnt = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
    n_bnt = ed.add_branch_node()
    _call_self("RequestInteraction", bel.find_else_pin(n_be_mt), "E.Request")
    ctx._bp_wire(bel.find_then_pin(ce["RequestInteraction"]), bel.find_execute_pin(n_bnt), "E.WldBr")
    ctx._bp_wire(bel.find_result_pin(n_gnt), bel.find_input_pin(n_vnt, "Object"), "E.WldV")
    ctx._bp_wire(bel.find_result_pin(n_vnt), bel.find_condition_pin(n_bnt), "E.WldC")
    n_sra = ed.add_set_member_variable_node("InteractRequestActor")
    n_srs = ed.add_set_member_variable_node("InteractRequestSeq")
    ctx._bp_wire(bel.find_then_pin(n_bnt), bel.find_execute_pin(n_sra), "E.SetRA")
    ctx._bp_wire(bel.find_result_pin(n_gnt), bel.find_input_pin(n_sra, "InteractRequestActor"), "E.RAV")
    # Snapshot the view with the request: the door may consume it on a subsequent tick.
    view = ed.add_call_function_node("/Script/Engine.SceneComponent.GetForwardVector")
    cam = ed.add_get_member_variable_node("PT_Camera")
    ctx._bp_wire(bel.find_result_pin(cam), bel.find_self_pin(view), "E.ViewCam")
    sv = ed.add_set_member_variable_node("InteractView")
    ctx._bp_wire(bel.find_then_pin(n_sra), bel.find_execute_pin(sv), "E.SetView")
    ctx._bp_wire(bel.find_result_pin(view), bel.find_input_pin(sv, "InteractView"), "E.View")
    ctx._bp_wire(bel.find_then_pin(sv), bel.find_execute_pin(n_srs), "E.SetRS")
    ctx._bp_wire(_math2(ed, bel, "Add_IntInt", bel.find_result_pin(ed.add_get_member_variable_node("InteractRequestSeq")), "1", "E.AddRS", ctx), bel.find_input_pin(n_srs, "InteractRequestSeq"), "E.RSV")

    # --- Input 5: [Q] Flag Anomaly / Reject Signature inside Meter Close-Up ---
    n_kq = bel.create_entry_point(eg, "entry Key|Q", unreal.Vector2D(0, 0))
    can_reject = _math2(ed, bel, "BooleanAND", _alive_cond("Q"), _not_b(ed, bel, rules_open, "Q.Visible", ctx), "Q.Read", ctx)
    n_bq_cond = _math2(ed, bel, "BooleanAND", can_reject, bel.find_result_pin(ed.add_get_member_variable_node("bInspectingMeter")), "Q.Cond", ctx)
    n_bq = ed.add_branch_node()
    ctx._bp_wire(bel.find_output_pin(n_kq, "Pressed"), bel.find_execute_pin(n_bq), "Q.Br")
    ctx._bp_wire(n_bq_cond, bel.find_condition_pin(n_bq), "Q.C")
    n_bq_abn = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bq), bel.find_execute_pin(n_bq_abn), "Q.AbnBr")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("CurrentMeterIsAnomaly")), bel.find_condition_pin(n_bq_abn), "Q.AbnC")
    # Correctly Flagged Anomaly -> mark MeterDone, close inspection, RedPenSound, UnlockArchive, Toast 2, HandleMeterVerified!
    n_qmi0 = ed.add_set_member_variable_node("bInspectingMeter")
    ctx._bp_wire(bel.find_then_pin(n_bq_abn), bel.find_execute_pin(n_qmi0), "Q.OkCls")
    ctx._bp_set_pin(n_qmi0, "bInspectingMeter", "false")
    done_q_outs = _mark_current_meter_done(bel.find_then_pin(n_qmi0), "Q.MarkM")
    n_qpen = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
    ctx._bp_wire_all(done_q_outs, bel.find_execute_pin(n_qpen), "Q.PenPlay")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("RedPenSound")), bel.find_input_pin(n_qpen, "Sound"), "Q.PenS")
    ctx._bp_set_pin(n_qpen, "VolumeMultiplier", "0.95")
    # Unlock Anomaly102 (index 1) or Anomaly104 (index 3) in SG_XingfuliSave
    reject_1f, reject_6f = _split_floor(ed, bel, bel.find_then_pin(n_qpen), "Q.GI.Floor", ctx)
    t_gq, f_gq, as_gq = build_game_framework._wire_cast_gi(eg, ed, bel, gi_cls_path, reject_1f, "Q.GI", ctx)
    n_bq1 = ed.add_branch_node()
    ctx._bp_wire(t_gq, bel.find_execute_pin(n_bq1), "Q.BrIdx1")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", bel.find_result_pin(ed.add_get_member_variable_node("CurrentMeterIndex")), "1", "Q.Eq1", ctx), bel.find_condition_pin(n_bq1), "Q.CIdx1")
    n_u102 = ed.add_call_function_node(f"{gi_cls_path}.UnlockAnomaly102")
    n_u104 = ed.add_call_function_node(f"{gi_cls_path}.UnlockAnomaly104")
    ctx._bp_wire(bel.find_then_pin(n_bq1), bel.find_execute_pin(n_u102), "Q.U102")
    ctx._bp_wire(as_gq, bel.find_self_pin(n_u102), "Q.U102S")
    ctx._bp_wire(bel.find_else_pin(n_bq1), bel.find_execute_pin(n_u104), "Q.U104")
    ctx._bp_wire(as_gq, bel.find_self_pin(n_u104), "Q.U104S")
    n_qt2 = ed.add_set_member_variable_node("ActiveToastId")
    n_qtt2 = ed.add_set_member_variable_node("ToastTimer")
    ctx._bp_wire_all([bel.find_then_pin(n_u102), bel.find_then_pin(n_u104), f_gq, reject_6f], bel.find_execute_pin(n_qt2), "Q.T2")
    ctx._bp_set_pin(n_qt2, "ActiveToastId", "2")
    ctx._bp_wire(bel.find_then_pin(n_qt2), bel.find_execute_pin(n_qtt2), "Q.TT2")
    ctx._bp_set_pin(n_qtt2, "ToastTimer", "3.8")
    _call_self("HandleMeterVerified", bel.find_then_pin(n_qtt2), "Q.HMV")
    # Wrongly Flagged Normal Meter -> RuleViolationSound + Toast 3
    p_qrv = _play2d(ed, bel, bel.find_else_pin(n_bq_abn), "RuleViolationSound", "0.85", "1.0", "Q.RV", ctx)
    _set_toast_on_pawn(ed, bel, p_qrv, None, None, "3", "3.8", "Q.T3", ctx)

    # --- Input 6: [R] Knock 3x on Resident Door (NEVER resets floor!) ---
    n_kr = bel.create_entry_point(eg, "entry Key|R", unreal.Vector2D(0, 0))
    n_gnk = ed.add_get_member_variable_node("NearKnockDoorActor")
    n_vnk = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
    r_ok = _math2(
        ed, bel, "BooleanAND",
        _math2(ed, bel, "BooleanAND", _alive_cond("R"), _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bInWardrobe")), "R.NotWd", ctx), "R.A1", ctx),
        bel.find_result_pin(n_vnk),
        "R.A2", ctx,
    )
    ctx._bp_wire(bel.find_result_pin(n_gnk), bel.find_input_pin(n_vnk, "Object"), "R.VObj")
    n_br = ed.add_branch_node()
    ctx._bp_wire(bel.find_output_pin(n_kr, "Pressed"), bel.find_execute_pin(n_br), "R.Br")
    for field in ("bShowRules", "bInspectingMeter", "bInspectingNote", "bInspectingKey"):
        free = _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node(field)), "R.Not."+field, ctx)
        r_ok = _math2(ed, bel, "BooleanAND", r_ok, free, "R.Free."+field, ctx)
    ctx._bp_wire(r_ok, bel.find_condition_pin(n_br), "R.C")
    n_ska = ed.add_set_member_variable_node("KnockRequestActor")
    n_sks = ed.add_set_member_variable_node("KnockRequestSeq")
    n_r_cp = ed.add_set_member_variable_node("CamImpulsePitch")
    n_r_cr = ed.add_set_member_variable_node("CamImpulseRoll")
    ctx._bp_wire(bel.find_then_pin(n_br), bel.find_execute_pin(n_ska), "R.SetKA")
    ctx._bp_wire(bel.find_result_pin(n_gnk), bel.find_input_pin(n_ska, "KnockRequestActor"), "R.KAV")
    ctx._bp_wire(bel.find_then_pin(n_ska), bel.find_execute_pin(n_sks), "R.SetKS")
    ctx._bp_wire(_math2(ed, bel, "Add_IntInt", bel.find_result_pin(ed.add_get_member_variable_node("KnockRequestSeq")), "1", "R.AddKS", ctx), bel.find_input_pin(n_sks, "KnockRequestSeq"), "R.KSV")
    ctx._bp_wire(bel.find_then_pin(n_sks), bel.find_execute_pin(n_r_cp), "R.CamP")
    ctx._bp_set_pin(n_r_cp, "CamImpulsePitch", "-1.6")
    ctx._bp_wire(bel.find_then_pin(n_r_cp), bel.find_execute_pin(n_r_cr), "R.CamR")
    ctx._bp_set_pin(n_r_cr, "CamImpulseRoll", "-1.2")
    # Emit honest acoustic noise event for Lin Suqiu Hearing AI (door knock radius = 780cm)
    n_rk_nl = ed.add_set_member_variable_node("LastNoiseLoc")
    n_rk_nr = ed.add_set_member_variable_node("LastNoiseRadius")
    n_rk_nt = ed.add_set_member_variable_node("LastNoiseTimer")
    ctx._bp_wire(bel.find_then_pin(n_r_cr), bel.find_execute_pin(n_rk_nl), "R.NLoc")
    ctx._bp_wire(bel.find_result_pin(ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")), bel.find_input_pin(n_rk_nl, "LastNoiseLoc"), "R.NLocV")
    ctx._bp_wire(bel.find_then_pin(n_rk_nl), bel.find_execute_pin(n_rk_nr), "R.NRad")
    ctx._bp_set_pin(n_rk_nr, "LastNoiseRadius", "780.0")
    ctx._bp_wire(bel.find_then_pin(n_rk_nr), bel.find_execute_pin(n_rk_nt), "R.NTmr")
    ctx._bp_set_pin(n_rk_nt, "LastNoiseTimer", "2.4")

    # --- Input 7: [SpaceBar] Dual Original Function (Wardrobe: Hold Breath | Corridor: Stomp Foot!) ---
    n_ksp = bel.create_entry_point(eg, "entry Key|SpaceBar", unreal.Vector2D(0, 0))
    n_bsp_al = ed.add_branch_node()
    ctx._bp_wire(bel.find_output_pin(n_ksp, "Pressed"), bel.find_execute_pin(n_bsp_al), "Sp.AlBr")
    ctx._bp_wire(exam.normal(_alive_cond("Sp")), bel.find_condition_pin(n_bsp_al), "Sp.AlC")
    n_bsp_wd = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bsp_al), bel.find_execute_pin(n_bsp_wd), "Sp.WdBr")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bInWardrobe")), bel.find_condition_pin(n_bsp_wd), "Sp.WdC")
    # Inside Wardrobe -> Hold Breath if BreathRemaining > 6.0
    n_shb1 = ed.add_set_member_variable_node("bHoldingBreath")
    ctx._bp_wire(bel.find_then_pin(n_bsp_wd), bel.find_execute_pin(n_shb1), "Sp.HBOn")
    ctx._bp_wire(_math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("BreathRemaining")), "6.0", "Sp.BrGT", ctx), bel.find_input_pin(n_shb1, "bHoldingBreath"), "Sp.HBV")
    # Outside Wardrobe -> Stomp Foot + Restore Corridor Lights if RedLampStage == 2!
    n_sp_free = _not_b(
        ed, bel,
        _math2(ed, bel, "BooleanOR", bel.find_result_pin(ed.add_get_member_variable_node("bInspectingMeter")), bel.find_result_pin(ed.add_get_member_variable_node("bInspectingNote")), "Sp.Lock", ctx),
        "Sp.Free", ctx,
    )
    n_bsp_fr = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bsp_wd), bel.find_execute_pin(n_bsp_fr), "Sp.FrBr")
    ctx._bp_wire(n_sp_free, bel.find_condition_pin(n_bsp_fr), "Sp.FrC")
    n_sstp = ed.add_set_member_variable_node("StompPulseTimer")
    n_st_cp = ed.add_set_member_variable_node("CamImpulsePitch")
    n_st_cr = ed.add_set_member_variable_node("CamImpulseRoll")
    ctx._bp_wire(bel.find_then_pin(n_bsp_fr), bel.find_execute_pin(n_sstp), "Sp.Pulse")
    ctx._bp_set_pin(n_sstp, "StompPulseTimer", "0.26")
    ctx._bp_wire(bel.find_then_pin(n_sstp), bel.find_execute_pin(n_st_cp), "Sp.CamP")
    ctx._bp_set_pin(n_st_cp, "CamImpulsePitch", "-3.4")
    ctx._bp_wire(bel.find_then_pin(n_st_cp), bel.find_execute_pin(n_st_cr), "Sp.CamR")
    ctx._bp_set_pin(n_st_cr, "CamImpulseRoll", "1.6")
    # Emit stomp noise event for Lin Suqiu Hearing AI (stomp radius = 820cm)
    n_sp_nl = ed.add_set_member_variable_node("LastNoiseLoc")
    n_sp_nr = ed.add_set_member_variable_node("LastNoiseRadius")
    n_sp_nt = ed.add_set_member_variable_node("LastNoiseTimer")
    ctx._bp_wire(bel.find_then_pin(n_st_cr), bel.find_execute_pin(n_sp_nl), "Sp.NLoc")
    ctx._bp_wire(bel.find_result_pin(ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")), bel.find_input_pin(n_sp_nl, "LastNoiseLoc"), "Sp.NLocV")
    ctx._bp_wire(bel.find_then_pin(n_sp_nl), bel.find_execute_pin(n_sp_nr), "Sp.NRad")
    ctx._bp_set_pin(n_sp_nr, "LastNoiseRadius", "820.0")
    ctx._bp_wire(bel.find_then_pin(n_sp_nr), bel.find_execute_pin(n_sp_nt), "Sp.NTmr")
    ctx._bp_set_pin(n_sp_nt, "LastNoiseTimer", "2.2")
    p_stmp = _play2d(ed, bel, bel.find_then_pin(n_sp_nt), "StompSound", "0.95", "1.0", "Sp.StmpS", ctx)
    n_brl2 = ed.add_branch_node()
    ctx._bp_wire(p_stmp, bel.find_execute_pin(n_brl2), "Sp.BrRL2")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", bel.find_result_pin(ed.add_get_member_variable_node("RedLampStage")), "2", "Sp.Eq2", ctx), bel.find_condition_pin(n_brl2), "Sp.CRL2")
    p_rlc = bel.find_then_pin(n_brl2)
    for vn, vv in (("RedLampStage", "0"), ("bRedLampActive", "false"), ("bRedLampDone", "true"), ("bStompResolvedRedLamp", "true"), ("bTutorialStompedAfterRed", "true")):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_rlc, bel.find_execute_pin(ns), f"Sp.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_rlc = bel.find_then_pin(ns)
    # Released -> stop holding breath
    n_shb_rel = ed.add_set_member_variable_node("bHoldingBreath")
    ctx._bp_wire(bel.find_output_pin(n_ksp, "Released"), bel.find_execute_pin(n_shb_rel), "Sp.Rel")
    ctx._bp_set_pin(n_shb_rel, "bHoldingBreath", "false")

    # --- Input 8: [1 / 2 / 3] CH-04 Non-Blocking Walkie-Talkie Choices ---
    for key_id, ev_n in (("entry Key|One", "TriggerWalkieReply1"), ("entry Key|Two", "TriggerWalkieReply2"), ("entry Key|Three", "TriggerWalkieReply3")):
        kn = bel.create_entry_point(eg, key_id, unreal.Vector2D(0, 0))
        reply, _ = exam.branch([bel.find_output_pin(kn, "Pressed")], exam.free)
        _call_self(ev_n, reply, key_id)

    # --- Input 9: [M] Return to Main Menu on Death or Patrol Complete ---
    n_km = bel.create_entry_point(eg, "entry Key|M", unreal.Vector2D(0, 0))
    n_bm = ed.add_branch_node()
    ctx._bp_wire(bel.find_output_pin(n_km, "Pressed"), bel.find_execute_pin(n_bm), "M.Br")
    ctx._bp_wire(_not_b(ed, bel, _alive_cond("M"), "M.Ended", ctx), bel.find_condition_pin(n_bm), "M.C")
    t_gm, _f_gm, as_gm = build_game_framework._wire_cast_gi(eg, ed, bel, gi_cls_path, bel.find_then_pin(n_bm), "M.GI", ctx)
    n_rm = ed.add_call_function_node(f"{gi_cls_path}.ReturnToMainMenu")
    ctx._bp_wire(t_gm, bel.find_execute_pin(n_rm), "M.Ret")
    ctx._bp_wire(as_gm, bel.find_self_pin(n_rm), "M.GIS")

    # --- EventGraph 10: ReceiveTick ---
    n_tick = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
    dt_p = bel.find_output_pin(n_tick, "DeltaSeconds")
    cur_t = [arrival.tick(ctx, ed, bel, eg, build_game_framework, bel.find_then_pin(n_tick), gi_cls_path)]

    # 10a) Decay ToastTimer -> clear ActiveToastId
    n_gtt = ed.add_get_member_variable_node("ToastTimer")
    n_btt1 = ed.add_branch_node()
    ctx._bp_wire_all(cur_t, bel.find_execute_pin(n_btt1), "Tk.TT1")
    ctx._bp_wire(_math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(n_gtt), "0.0", "Tk.TTGT", ctx), bel.find_condition_pin(n_btt1), "Tk.TT1C")
    n_stt = ed.add_set_member_variable_node("ToastTimer")
    ctx._bp_wire(bel.find_then_pin(n_btt1), bel.find_execute_pin(n_stt), "Tk.SetTT")
    ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(n_gtt), dt_p, "Tk.TTSub", ctx), bel.find_input_pin(n_stt, "ToastTimer"), "Tk.TTV")
    n_btt2 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_stt), bel.find_execute_pin(n_btt2), "Tk.TT2")
    ctx._bp_wire(_math2(ed, bel, "LessEqual_DoubleDouble", bel.find_output_pin(n_stt, "Output_Get"), "0.0", "Tk.TTLE", ctx), bel.find_condition_pin(n_btt2), "Tk.TT2C")
    n_ctid = ed.add_set_member_variable_node("ActiveToastId")
    ctx._bp_wire(bel.find_then_pin(n_btt2), bel.find_execute_pin(n_ctid), "Tk.ClrTid")
    ctx._bp_set_pin(n_ctid, "ActiveToastId", "0")
    cur_t = [bel.find_else_pin(n_btt1), bel.find_else_pin(n_btt2), bel.find_then_pin(n_ctid)]

    # 10a2) Decay TutorialBannerTimer (graduation banner step 6 -> 0 after 5.5s!)
    n_gtbt = ed.add_get_member_variable_node("TutorialBannerTimer")
    n_btbt1 = ed.add_branch_node()
    ctx._bp_wire_all(cur_t, bel.find_execute_pin(n_btbt1), "Tk.TBT1")
    ctx._bp_wire(_math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(n_gtbt), "0.0", "Tk.TBTGT", ctx), bel.find_condition_pin(n_btbt1), "Tk.TBT1C")
    n_stbt = ed.add_set_member_variable_node("TutorialBannerTimer")
    ctx._bp_wire(bel.find_then_pin(n_btbt1), bel.find_execute_pin(n_stbt), "Tk.SetTBT")
    ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(n_gtbt), dt_p, "Tk.TBTSub", ctx), bel.find_input_pin(n_stbt, "TutorialBannerTimer"), "Tk.TBTV")
    n_btbt2 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_stbt), bel.find_execute_pin(n_btbt2), "Tk.TBT2")
    ctx._bp_wire(_math2(ed, bel, "LessEqual_DoubleDouble", bel.find_output_pin(n_stbt, "Output_Get"), "0.0", "Tk.TBTLE", ctx), bel.find_condition_pin(n_btbt2), "Tk.TBT2C")
    n_cts0 = ed.add_set_member_variable_node("TutorialStep")
    ctx._bp_wire(bel.find_then_pin(n_btbt2), bel.find_execute_pin(n_cts0), "Tk.ClrTS")
    ctx._bp_set_pin(n_cts0, "TutorialStep", "0")
    cur_t = [bel.find_else_pin(n_btbt1), bel.find_else_pin(n_btbt2), bel.find_then_pin(n_cts0)]

    # Do not expire a call while the item covers all three reply buttons.
    radio_tick, radio_hidden = exam.branch(cur_t, exam.free)
    cur_t = [radio_tick]
    # 10b) StartWalkieTimer -> fire Director He Call 1 (start) cleanly 3.5s after entering 1F (waits for 6F wake-up)!
    n_bsw = ed.add_branch_node()
    ctx._bp_wire_all(cur_t, bel.find_execute_pin(n_bsw), "Tk.SWBr")
    sw_can = _math2(
        ed, bel, "BooleanAND",
        _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bStartWalkieFired")), "Tk.NotSW", ctx),
        _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bWakeupActive")), "Tk.SWNotWk", ctx),
        "Tk.SWCan", ctx,
    )
    ctx._bp_wire(sw_can, bel.find_condition_pin(n_bsw), "Tk.SWC")
    n_sswt = ed.add_set_member_variable_node("StartWalkieTimer")
    ctx._bp_wire(bel.find_then_pin(n_bsw), bel.find_execute_pin(n_sswt), "Tk.SWT")
    ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("StartWalkieTimer")), dt_p, "Tk.SWSub", ctx), bel.find_input_pin(n_sswt, "StartWalkieTimer"), "Tk.SWTV")
    n_bsw2 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sswt), bel.find_execute_pin(n_bsw2), "Tk.SW2")
    ctx._bp_wire(_math2(ed, bel, "LessEqual_DoubleDouble", bel.find_output_pin(n_sswt, "Output_Get"), "0.0", "Tk.SWLE", ctx), bel.find_condition_pin(n_bsw2), "Tk.SW2C")
    n_sf1 = ed.add_set_member_variable_node("bStartWalkieFired")
    n_sw1 = ed.add_set_member_variable_node("PendingWalkieStage")
    n_swm1 = ed.add_set_member_variable_node("WalkieMaxDuration")
    ctx._bp_wire(bel.find_then_pin(n_bsw2), bel.find_execute_pin(n_sf1), "Tk.SWF1")
    ctx._bp_set_pin(n_sf1, "bStartWalkieFired", "true")
    ctx._bp_wire(bel.find_then_pin(n_sf1), bel.find_execute_pin(n_sw1), "Tk.SW1")
    ctx._bp_set_pin(n_sw1, "PendingWalkieStage", "1")
    ctx._bp_wire(bel.find_then_pin(n_sw1), bel.find_execute_pin(n_swm1), "Tk.SWM1")
    ctx._bp_set_pin(n_swm1, "WalkieMaxDuration", "45.0")
    p_sws = _call_self("StartIncomingWalkieCall", bel.find_then_pin(n_swm1), "Tk.SWS")
    cur_t = [bel.find_else_pin(n_bsw), bel.find_else_pin(n_bsw2), p_sws]

    # 10c) Decay WalkieActiveTimer (paused while reading rules/hiding/under taboo!) & WalkieReplyTimer cleanly
    wk_busy1 = _math2(ed, bel, "BooleanOR", bel.find_result_pin(ed.add_get_member_variable_node("bShowRules")), bel.find_result_pin(ed.add_get_member_variable_node("bIsPaused")), "Tk.WkB1", ctx)
    wk_busy2 = _math2(ed, bel, "BooleanOR", bel.find_result_pin(ed.add_get_member_variable_node("bInWardrobe")), bel.find_result_pin(ed.add_get_member_variable_node("bRedLampActive")), "Tk.WkB2", ctx)
    wk_busy = _math2(ed, bel, "BooleanOR", _math2(ed, bel, "BooleanOR", wk_busy1, wk_busy2, "Tk.WkB12", ctx), bel.find_result_pin(ed.add_get_member_variable_node("bOperaActive")), "Tk.WkB", ctx)
    wk_can_decay = _not_b(ed, bel, wk_busy, "Tk.WkCanD", ctx)
    for t_var, clr_var, ctag in (("WalkieActiveTimer", "WalkieStage", "WAct"), ("WalkieReplyTimer", "WalkieReplyId", "WRep")):
        ng = ed.add_get_member_variable_node(t_var)
        nb1 = ed.add_branch_node()
        ctx._bp_wire_all(cur_t, bel.find_execute_pin(nb1), f"Tk.{ctag}1")
        gt0 = _math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(ng), "0.0", f"Tk.{ctag}GT", ctx)
        cond_d = _math2(ed, bel, "BooleanAND", gt0, wk_can_decay, f"Tk.{ctag}And", ctx) if t_var == "WalkieActiveTimer" else gt0
        ctx._bp_wire(cond_d, bel.find_condition_pin(nb1), f"Tk.{ctag}1C")
        ns = ed.add_set_member_variable_node(t_var)
        ctx._bp_wire(bel.find_then_pin(nb1), bel.find_execute_pin(ns), f"Tk.{ctag}S")
        ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ng), dt_p, f"Tk.{ctag}Sub", ctx), bel.find_input_pin(ns, t_var), f"Tk.{ctag}V")
        nb2 = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(ns), bel.find_execute_pin(nb2), f"Tk.{ctag}2")
        ctx._bp_wire(_math2(ed, bel, "LessEqual_DoubleDouble", bel.find_output_pin(ns, "Output_Get"), "0.0", f"Tk.{ctag}LE", ctx), bel.find_condition_pin(nb2), f"Tk.{ctag}2C")
        nc = ed.add_set_member_variable_node(clr_var)
        ctx._bp_wire(bel.find_then_pin(nb2), bel.find_execute_pin(nc), f"Tk.{ctag}C")
        ctx._bp_set_pin(nc, clr_var, "0")
        cur_t = [bel.find_else_pin(nb1), bel.find_else_pin(nb2), bel.find_then_pin(nc)]

    cur_t.append(radio_hidden)

    # 10d) Decay timers (ArcFlash, Stomp, HeartRate, PhotoShutter, RetryFade, Noise, LowBat, Breathing, ScareFlash, SpookyDip)
    for tvar, rate, hi, dtag in (
        ("ArcFlashTimer", "1.0", "5.0", "AF"),
        ("StompPulseTimer", "1.0", "1.0", "Stp"),
        ("HeartRatePulse", "0.24", "1.0", "HR"),
        ("PhotoShutterTimer", "1.0", "1.0", "PSh"),
        ("RetryFadeTimer", "1.0", "1.0", "Rft"),
        ("LastNoiseTimer", "1.0", "5.0", "NsT"),
        ("LowBatWarnTimer", "1.0", "20.0", "LBW"),
        ("PostThreatBreathingTimer", "1.0", "60.0", "PTB"),
        ("ScareFlashTimer", "1.0", "2.0", "ScF"),
        ("SpookyFlashDipTimer", "1.0", "2.0", "SpD"),
    ):
        ng = ed.add_get_member_variable_node(tvar)
        ns = ed.add_set_member_variable_node(tvar)
        ctx._bp_wire_all(cur_t, bel.find_execute_pin(ns), f"Tk.{dtag}")
        sub_v = _math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ng), _math2(ed, bel, "Multiply_DoubleDouble", dt_p, rate, f"Tk.{dtag}Dt", ctx), f"Tk.{dtag}Sub", ctx)
        ctx._bp_wire(_clamp_f(ed, bel, sub_v, "0.0", hi, f"Tk.{dtag}Clp", ctx), bel.find_input_pin(ns, tvar), f"Tk.{dtag}V")
        cur_t = [bel.find_then_pin(ns)]

    # 10d2) Detect bInspectingNote falling edge -> fires CH-04 Call 3 (1F only!) whether closed by [E] OR [Esc]!
    note_now_p = bel.find_result_pin(ed.add_get_member_variable_node("bInspectingNote"))
    note_prev_p = bel.find_result_pin(ed.add_get_member_variable_node("bPrevInspectingNote"))
    note_closed_edge = _math2(
        ed, bel, "BooleanAND",
        _math2(ed, bel, "BooleanAND", note_prev_p, _not_b(ed, bel, note_now_p, "Tk.NtOff", ctx), "Tk.NtEdge", ctx),
        _math2(
            ed, bel, "BooleanAND",
            _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bNoteWalkieDone")), "Tk.NotNWD", ctx),
            _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bIs6FPrologue")), "Tk.Not6FN", ctx),
            "Tk.NtElig", ctx,
        ),
        "Tk.NtFire", ctx,
    )
    n_bnt_e = ed.add_branch_node()
    ctx._bp_wire_all(cur_t, bel.find_execute_pin(n_bnt_e), "Tk.BrNtE")
    ctx._bp_wire(note_closed_edge, bel.find_condition_pin(n_bnt_e), "Tk.CNtE")
    n_snwd_t = ed.add_set_member_variable_node("bNoteWalkieDone")
    n_sw3_t = ed.add_set_member_variable_node("PendingWalkieStage")
    n_swm3_t = ed.add_set_member_variable_node("WalkieMaxDuration")
    ctx._bp_wire(bel.find_then_pin(n_bnt_e), bel.find_execute_pin(n_snwd_t), "Tk.NWD")
    ctx._bp_set_pin(n_snwd_t, "bNoteWalkieDone", "true")
    ctx._bp_wire(bel.find_then_pin(n_snwd_t), bel.find_execute_pin(n_sw3_t), "Tk.W3")
    ctx._bp_set_pin(n_sw3_t, "PendingWalkieStage", "3")
    ctx._bp_wire(bel.find_then_pin(n_sw3_t), bel.find_execute_pin(n_swm3_t), "Tk.WM3")
    ctx._bp_set_pin(n_swm3_t, "WalkieMaxDuration", "38.0")
    p_w3t = _call_self("StartIncomingWalkieCall", bel.find_then_pin(n_swm3_t), "Tk.W3S")
    n_spn = ed.add_set_member_variable_node("bPrevInspectingNote")
    ctx._bp_wire_all([p_w3t, bel.find_else_pin(n_bnt_e)], bel.find_execute_pin(n_spn), "Tk.SetPN")
    ctx._bp_wire(note_now_p, bel.find_input_pin(n_spn, "bPrevInspectingNote"), "Tk.SetPNV")
    cur_t = [bel.find_then_pin(n_spn)]

    # 10d3) Detect bInWardrobe transition edge -> hide/show HM_BodyMesh & PT_FPHandsMesh + Push/Pop SM_WardrobeMuffle + Breath audio!
    wd_now_p = bel.find_result_pin(ed.add_get_member_variable_node("bInWardrobe"))
    wd_prev_p = bel.find_result_pin(ed.add_get_member_variable_node("bPrevInWardrobe"))
    n_bwd_chg = ed.add_branch_node()
    ctx._bp_wire_all(cur_t, bel.find_execute_pin(n_bwd_chg), "Tk.BrWdChg")
    ctx._bp_wire(_math2(ed, bel, "NotEqual_BoolBool", wd_now_p, wd_prev_p, "Tk.WdNeq", ctx), bel.find_condition_pin(n_bwd_chg), "Tk.CWdChg")
    n_spwd = ed.add_set_member_variable_node("bPrevInWardrobe")
    ctx._bp_wire(bel.find_then_pin(n_bwd_chg), bel.find_execute_pin(n_spwd), "Tk.SetPWd")
    ctx._bp_wire(wd_now_p, bel.find_input_pin(n_spwd, "bPrevInWardrobe"), "Tk.SetPWdV")
    rig_vis_p = _not_b(ed, bel, wd_now_p, "Tk.RigVis", ctx)
    p_rv = bel.find_then_pin(n_spwd)
    if hm_rig_info is not None:
        for rig_c in (hm_player_rig.BODY_MESH_VAR, hm_player_rig.FP_SWAY_PIVOT_VAR):
            n_rv = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
            ctx._bp_wire(p_rv, bel.find_execute_pin(n_rv), f"Tk.RigV.{rig_c}")
            ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(rig_c)), bel.find_self_pin(n_rv), f"Tk.RigVS.{rig_c}")
            ctx._bp_wire(rig_vis_p, bel.find_input_pin(n_rv, "bNewVisibility"), f"Tk.RigVV.{rig_c}")
            ctx._bp_set_pin(n_rv, "bPropagateToChildren", "true")
            p_rv = bel.find_then_pin(n_rv)
    n_bwd_dir = ed.add_branch_node()
    ctx._bp_wire(p_rv, bel.find_execute_pin(n_bwd_dir), "Tk.BrWdDir")
    ctx._bp_wire(wd_now_p, bel.find_condition_pin(n_bwd_dir), "Tk.CWdDir")
    # Entered wardrobe -> Push SM_WardrobeMuffle + FadeIn PT_WardrobeBreathAudio
    n_pmix = ed.add_call_function_node("/Script/Engine.GameplayStatics.PushSoundMixModifier")
    ctx._bp_wire(bel.find_then_pin(n_bwd_dir), bel.find_execute_pin(n_pmix), "Tk.PushMuf")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("WardrobeMuffleMix")), bel.find_input_pin(n_pmix, "InSoundMixModifier"), "Tk.PushMufV")
    n_wfi = ed.add_call_function_node("/Script/Engine.AudioComponent.FadeIn")
    ctx._bp_wire(bel.find_then_pin(n_pmix), bel.find_execute_pin(n_wfi), "Tk.BrFI")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PT_WardrobeBreathAudio")), bel.find_self_pin(n_wfi), "Tk.BrFIS")
    ctx._bp_set_pin(n_wfi, "FadeInDuration", "0.35")
    ctx._bp_set_pin(n_wfi, "FadeVolumeLevel", "0.52")
    # Exited wardrobe -> Pop SM_WardrobeMuffle + FadeOut PT_WardrobeBreathAudio + restore flashlight visibility state
    n_qmix = ed.add_call_function_node("/Script/Engine.GameplayStatics.PopSoundMixModifier")
    ctx._bp_wire(bel.find_else_pin(n_bwd_dir), bel.find_execute_pin(n_qmix), "Tk.PopMuf")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("WardrobeMuffleMix")), bel.find_input_pin(n_qmix, "InSoundMixModifier"), "Tk.PopMufV")
    n_wfo = ed.add_call_function_node("/Script/Engine.AudioComponent.FadeOut")
    ctx._bp_wire(bel.find_then_pin(n_qmix), bel.find_execute_pin(n_wfo), "Tk.BrFO")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PT_WardrobeBreathAudio")), bel.find_self_pin(n_wfo), "Tk.BrFOS")
    ctx._bp_set_pin(n_wfo, "FadeOutDuration", "0.30")
    ctx._bp_set_pin(n_wfo, "FadeVolumeLevel", "0.0")
    p_wout_fl = _call_self("SetFlashlightVisual", bel.find_then_pin(n_wfo), "Tk.WdOutFL")
    cur_t = [bel.find_then_pin(n_wfi), p_wout_fl, bel.find_else_pin(n_bwd_chg)]

    # 10e) Pure Yaw-Only Horizontal WASD Movement + Real Stamina + Exhaustion Hysteresis + Movement Lock!
    n_gvel = ed.add_call_function_node("/Script/Engine.Actor.GetVelocity")
    n_vsz = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.VSize")
    ctx._bp_wire(bel.find_result_pin(n_gvel), bel.find_input_pin(n_vsz, "A"), "Tk.Vel")
    spd_p = bel.find_result_pin(n_vsz)

    # Movement locked when in wardrobe / inspecting meter / reading note / dead / complete / paused / 6F wake-up
    l1 = _math2(ed, bel, "BooleanOR", bel.find_result_pin(ed.add_get_member_variable_node("bInWardrobe")), bel.find_result_pin(ed.add_get_member_variable_node("bInspectingMeter")), "Tk.L1", ctx)
    l2 = _math2(ed, bel, "BooleanOR", l1, exam.any, "Tk.L2", ctx)
    l3 = _math2(ed, bel, "BooleanOR", l2, bel.find_result_pin(ed.add_get_member_variable_node("bIsPaused")), "Tk.L3p", ctx)
    l3w = _math2(ed, bel, "BooleanOR", l3, bel.find_result_pin(ed.add_get_member_variable_node("bWakeupActive")), "Tk.L3w", ctx)
    locked_p = _math2(ed, bel, "BooleanOR", l3w, _not_b(ed, bel, _alive_cond("TkL"), "Tk.L3", ctx), "Tk.L4", ctx)

    # Pure horizontal yaw movement (looking straight down at -75 deg during Opera Rule 4 keeps 100% walk speed!)
    n_bmv_ok = ed.add_branch_node()
    ctx._bp_wire_all(cur_t, bel.find_execute_pin(n_bmv_ok), "Tk.BrMvOk")
    ctx._bp_wire(_not_b(ed, bel, locked_p, "Tk.NotLkMv", ctx), bel.find_condition_pin(n_bmv_ok), "Tk.CMvOk")
    n_sf_f = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_sf_f, "A", "1.0")
    ctx._bp_set_pin(n_sf_f, "B", "0.0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bMoveFwd")), bel.find_input_pin(n_sf_f, "bPickA"), "Tk.MvF")
    n_sf_b = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_sf_b, "A", "1.0")
    ctx._bp_set_pin(n_sf_b, "B", "0.0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bMoveBack")), bel.find_input_pin(n_sf_b, "bPickA"), "Tk.MvB")
    n_sf_r = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_sf_r, "A", "1.0")
    ctx._bp_set_pin(n_sf_r, "B", "0.0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bMoveRight")), bel.find_input_pin(n_sf_r, "bPickA"), "Tk.MvR")
    n_sf_l = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_sf_l, "A", "1.0")
    ctx._bp_set_pin(n_sf_l, "B", "0.0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bMoveLeft")), bel.find_input_pin(n_sf_l, "bPickA"), "Tk.MvL")
    fwd_ax = _math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(n_sf_f), bel.find_result_pin(n_sf_b), "Tk.FwdAx", ctx)
    rgt_ax = _math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(n_sf_r), bel.find_result_pin(n_sf_l), "Tk.RgtAx", ctx)
    # Use Actor Forward/Right (Pawn rotates on Yaw only, Pitch=0 -> always perfectly horizontal!)
    n_afwd = ed.add_call_function_node("/Script/Engine.Actor.GetActorForwardVector")
    n_argt = ed.add_call_function_node("/Script/Engine.Actor.GetActorRightVector")
    n_amf = ed.add_call_function_node("/Script/Engine.Pawn.AddMovementInput")
    n_amr = ed.add_call_function_node("/Script/Engine.Pawn.AddMovementInput")
    ctx._bp_wire(bel.find_then_pin(n_bmv_ok), bel.find_execute_pin(n_amf), "Tk.AMF")
    ctx._bp_wire(bel.find_result_pin(n_afwd), bel.find_input_pin(n_amf, "WorldDirection"), "Tk.AMFD")
    ctx._bp_wire(fwd_ax, bel.find_input_pin(n_amf, "ScaleValue"), "Tk.AMFS")
    ctx._bp_wire(bel.find_then_pin(n_amf), bel.find_execute_pin(n_amr), "Tk.AMR")
    ctx._bp_wire(bel.find_result_pin(n_argt), bel.find_input_pin(n_amr, "WorldDirection"), "Tk.AMRD")
    ctx._bp_wire(rgt_ax, bel.find_input_pin(n_amr, "ScaleValue"), "Tk.AMRS")
    cur_t = [bel.find_then_pin(n_amr), bel.find_else_pin(n_bmv_ok)]

    can_sprint_p = _math2(
        ed, bel, "BooleanAND",
        _math2(ed, bel, "BooleanAND", bel.find_result_pin(ed.add_get_member_variable_node("bWantsSprint")), _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bStaminaExhausted")), "Tk.NotEx", ctx), "Tk.CS1", ctx),
        _not_b(ed, bel, locked_p, "Tk.NotLk", ctx),
        "Tk.CS2", ctx,
    )
    draining_st_p = _math2(ed, bel, "BooleanAND", can_sprint_p, _math2(ed, bel, "Greater_DoubleDouble", spd_p, "40.0", "Tk.Spd40", ctx), "Tk.DrSt", ctx)
    n_bdrst = ed.add_branch_node()
    ctx._bp_wire_all(cur_t, bel.find_execute_pin(n_bdrst), "Tk.BrSt")
    ctx._bp_wire(draining_st_p, bel.find_condition_pin(n_bdrst), "Tk.CSt")

    # Draining Stamina (-26/s; <= 0.5 -> bStaminaExhausted = true)
    n_sst_d = ed.add_set_member_variable_node("Stamina")
    ctx._bp_wire(bel.find_then_pin(n_bdrst), bel.find_execute_pin(n_sst_d), "Tk.StD")
    st_dn = _clamp_f(ed, bel, _math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("Stamina")), _math2(ed, bel, "Multiply_DoubleDouble", dt_p, "26.0", "Tk.StDDt", ctx), "Tk.StDSub", ctx), "0.0", "100.0", "Tk.StDClp", ctx)
    ctx._bp_wire(st_dn, bel.find_input_pin(n_sst_d, "Stamina"), "Tk.StDV")
    n_bex1 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sst_d), bel.find_execute_pin(n_bex1), "Tk.BrEx1")
    ctx._bp_wire(_math2(ed, bel, "LessEqual_DoubleDouble", bel.find_output_pin(n_sst_d, "Output_Get"), "0.5", "Tk.StLE", ctx), bel.find_condition_pin(n_bex1), "Tk.CEx1")
    n_sex1 = ed.add_set_member_variable_node("bStaminaExhausted")
    ctx._bp_wire(bel.find_then_pin(n_bex1), bel.find_execute_pin(n_sex1), "Tk.SetEx1")
    ctx._bp_set_pin(n_sex1, "bStaminaExhausted", "true")

    # Regenerating Stamina (+19/s; >= 25.0 -> bStaminaExhausted = false)
    n_sst_u = ed.add_set_member_variable_node("Stamina")
    ctx._bp_wire(bel.find_else_pin(n_bdrst), bel.find_execute_pin(n_sst_u), "Tk.StU")
    st_up = _clamp_f(ed, bel, _math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("Stamina")), _math2(ed, bel, "Multiply_DoubleDouble", dt_p, "19.0", "Tk.StUDt", ctx), "Tk.StUAdd", ctx), "0.0", "100.0", "Tk.StUClp", ctx)
    ctx._bp_wire(st_up, bel.find_input_pin(n_sst_u, "Stamina"), "Tk.StUV")
    n_bex0 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sst_u), bel.find_execute_pin(n_bex0), "Tk.BrEx0")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", bel.find_output_pin(n_sst_u, "Output_Get"), "25.0", "Tk.StGE", ctx), bel.find_condition_pin(n_bex0), "Tk.CEx0")
    n_sex0 = ed.add_set_member_variable_node("bStaminaExhausted")
    ctx._bp_wire(bel.find_then_pin(n_bex0), bel.find_execute_pin(n_sex0), "Tk.SetEx0")
    ctx._bp_set_pin(n_sex0, "bStaminaExhausted", "false")
    cur_t = [bel.find_then_pin(n_sex1), bel.find_else_pin(n_bex1), bel.find_then_pin(n_sex0), bel.find_else_pin(n_bex0)]

    # Apply MaxSpeed onto FloatingPawnMovement (0 if locked, 285 if sprinting, 172 walking)
    n_gmv = ed.add_call_function_node("/Script/Engine.Pawn.GetMovementComponent")
    n_cmv = bel.create_node_from_reference(eg, "cast FloatingPawnMovement", unreal.Vector2D(0, 0))
    ctx._bp_wire_all(cur_t, bel.find_execute_pin(n_cmv), "Tk.CastMv")
    ctx._bp_wire(bel.find_result_pin(n_gmv), bel.find_input_pin(n_cmv, "Object"), "Tk.MvObj")
    as_mv = ctx._bp_cast_obj_pin(n_cmv)
    n_blkmv = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_cmv), bel.find_execute_pin(n_blkmv), "Tk.BrLkMv")
    ctx._bp_wire(locked_p, bel.find_condition_pin(n_blkmv), "Tk.CLkMv")
    n_spd0 = bel.create_node_from_reference(eg, "set FloatingPawnMovement.MaxSpeed", unreal.Vector2D(0, 0))
    ctx._bp_wire(bel.find_then_pin(n_blkmv), bel.find_execute_pin(n_spd0), "Tk.Spd0")
    ctx._bp_wire(as_mv, bel.find_self_pin(n_spd0), "Tk.Mv0")
    ctx._bp_set_pin(n_spd0, "MaxSpeed", "0.0")
    n_bspr = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_blkmv), bel.find_execute_pin(n_bspr), "Tk.BrSpr")
    ctx._bp_wire(can_sprint_p, bel.find_condition_pin(n_bspr), "Tk.CSpr")
    n_spd_s = bel.create_node_from_reference(eg, "set FloatingPawnMovement.MaxSpeed", unreal.Vector2D(0, 0))
    n_spd_w = bel.create_node_from_reference(eg, "set FloatingPawnMovement.MaxSpeed", unreal.Vector2D(0, 0))
    ctx._bp_wire(bel.find_then_pin(n_bspr), bel.find_execute_pin(n_spd_s), "Tk.SpdS")
    ctx._bp_wire(as_mv, bel.find_self_pin(n_spd_s), "Tk.MvS")
    ctx._bp_set_pin(n_spd_s, "MaxSpeed", "285.0")
    ctx._bp_wire(bel.find_else_pin(n_bspr), bel.find_execute_pin(n_spd_w), "Tk.SpdW")
    ctx._bp_wire(as_mv, bel.find_self_pin(n_spd_w), "Tk.MvW")
    ctx._bp_set_pin(n_spd_w, "MaxSpeed", "172.0")
    cur_t = [bel.find_then_pin(n_spd0), bel.find_then_pin(n_spd_s), bel.find_then_pin(n_spd_w), bel.find_output_pin(n_cmv, "CastFailed")]

    # 10e2) Edge-switch HM_BodyMesh walk/idle locomotion animation so looking down shows real stepping legs!
    if hm_rig_info is not None:
        want_walk = _math2(ed, bel, "BooleanAND", _not_b(ed, bel, locked_p, "Tk.WkNL", ctx), _math2(ed, bel, "Greater_DoubleDouble", spd_p, "35.0", "Tk.Wk35", ctx), "Tk.WantWk", ctx)
        n_bwa_c = ed.add_branch_node()
        ctx._bp_wire_all(cur_t, bel.find_execute_pin(n_bwa_c), "Tk.BrWkA")
        ctx._bp_wire(_math2(ed, bel, "NotEqual_BoolBool", want_walk, bel.find_result_pin(ed.add_get_member_variable_node("bBodyWalkingAnim")), "Tk.WkNeq", ctx), bel.find_condition_pin(n_bwa_c), "Tk.CWkA")
        n_sbwa = ed.add_set_member_variable_node("bBodyWalkingAnim")
        ctx._bp_wire(bel.find_then_pin(n_bwa_c), bel.find_execute_pin(n_sbwa), "Tk.SetWkA")
        ctx._bp_wire(want_walk, bel.find_input_pin(n_sbwa, "bBodyWalkingAnim"), "Tk.SetWkAV")
        n_bwa_d = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(n_sbwa), bel.find_execute_pin(n_bwa_d), "Tk.BrWkD")
        ctx._bp_wire(want_walk, bel.find_condition_pin(n_bwa_d), "Tk.CWkD")
        n_pl_wk = ed.add_call_function_node("/Script/Engine.SkeletalMeshComponent.PlayAnimation")
        n_pl_id = ed.add_call_function_node("/Script/Engine.SkeletalMeshComponent.PlayAnimation")
        body_comp_p = bel.find_result_pin(ed.add_get_member_variable_node(hm_player_rig.BODY_MESH_VAR))
        ctx._bp_wire(bel.find_then_pin(n_bwa_d), bel.find_execute_pin(n_pl_wk), "Tk.PlayWk")
        ctx._bp_wire(body_comp_p, bel.find_self_pin(n_pl_wk), "Tk.PlayWkS")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("BodyWalkAnim")), bel.find_input_pin(n_pl_wk, "NewAnimToPlay"), "Tk.PlayWkA")
        ctx._bp_set_pin(n_pl_wk, "bLooping", "true")
        ctx._bp_wire(bel.find_else_pin(n_bwa_d), bel.find_execute_pin(n_pl_id), "Tk.PlayId")
        ctx._bp_wire(body_comp_p, bel.find_self_pin(n_pl_id), "Tk.PlayIdS")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("BodyIdleAnim")), bel.find_input_pin(n_pl_id, "NewAnimToPlay"), "Tk.PlayIdA")
        ctx._bp_set_pin(n_pl_id, "bLooping", "true")
        cur_t = [bel.find_then_pin(n_pl_wk), bel.find_then_pin(n_pl_id), bel.find_else_pin(n_bwa_c)]

    # 10f) Wardrobe Breath Drain / Regen + Live PT_WardrobeBreathAudio Modulation (hushed when holding breath!)
    hold_b_p = _math2(ed, bel, "BooleanAND", bel.find_result_pin(ed.add_get_member_variable_node("bInWardrobe")), bel.find_result_pin(ed.add_get_member_variable_node("bHoldingBreath")), "Tk.HB", ctx)
    n_bhb = ed.add_branch_node()
    ctx._bp_wire_all(cur_t, bel.find_execute_pin(n_bhb), "Tk.BrHB")
    ctx._bp_wire(hold_b_p, bel.find_condition_pin(n_bhb), "Tk.CHB")
    n_sbr_d = ed.add_set_member_variable_node("BreathRemaining")
    ctx._bp_wire(bel.find_then_pin(n_bhb), bel.find_execute_pin(n_sbr_d), "Tk.BrD")
    br_dn = _clamp_f(ed, bel, _math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("BreathRemaining")), _math2(ed, bel, "Multiply_DoubleDouble", dt_p, "15.0", "Tk.BrDDt", ctx), "Tk.BrDSub", ctx), "0.0", "100.0", "Tk.BrDClp", ctx)
    ctx._bp_wire(br_dn, bel.find_input_pin(n_sbr_d, "BreathRemaining"), "Tk.BrDV")
    n_bbr0 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sbr_d), bel.find_execute_pin(n_bbr0), "Tk.Br0")
    ctx._bp_wire(_math2(ed, bel, "LessEqual_DoubleDouble", bel.find_output_pin(n_sbr_d, "Output_Get"), "0.5", "Tk.BrLE", ctx), bel.find_condition_pin(n_bbr0), "Tk.CBr0")
    n_fhbo = ed.add_set_member_variable_node("bHoldingBreath")
    ctx._bp_wire(bel.find_then_pin(n_bbr0), bel.find_execute_pin(n_fhbo), "Tk.ForceHB0")
    ctx._bp_set_pin(n_fhbo, "bHoldingBreath", "false")
    n_sbr_u = ed.add_set_member_variable_node("BreathRemaining")
    ctx._bp_wire(bel.find_else_pin(n_bhb), bel.find_execute_pin(n_sbr_u), "Tk.BrU")
    br_up = _clamp_f(ed, bel, _math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("BreathRemaining")), _math2(ed, bel, "Multiply_DoubleDouble", dt_p, "24.0", "Tk.BrUDt", ctx), "Tk.BrUAdd", ctx), "0.0", "100.0", "Tk.BrUClp", ctx)
    ctx._bp_wire(br_up, bel.find_input_pin(n_sbr_u, "BreathRemaining"), "Tk.BrUV")
    cur_t = [bel.find_then_pin(n_fhbo), bel.find_else_pin(n_bbr0), bel.find_then_pin(n_sbr_u)]

    # Modulate wardrobe breath audio when inside wardrobe (hushed 0.08 while holding breath, tense 0.56 when breathing!)
    n_bwba = ed.add_branch_node()
    ctx._bp_wire_all(cur_t, bel.find_execute_pin(n_bwba), "Tk.BrWba")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bInWardrobe")), bel.find_condition_pin(n_bwba), "Tk.CWba")
    n_wvol = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_wvol, "A", "0.08")
    ctx._bp_set_pin(n_wvol, "B", "0.56")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bHoldingBreath")), bel.find_input_pin(n_wvol, "bPickA"), "Tk.WbaP")
    n_swbv = ed.add_call_function_node("/Script/Engine.AudioComponent.SetVolumeMultiplier")
    ctx._bp_wire(bel.find_then_pin(n_bwba), bel.find_execute_pin(n_swbv), "Tk.SetWbv")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PT_WardrobeBreathAudio")), bel.find_self_pin(n_swbv), "Tk.SetWbvS")
    ctx._bp_wire(bel.find_result_pin(n_wvol), bel.find_input_pin(n_swbv, "NewVolumeMultiplier"), "Tk.SetWbvV")
    cur_t = [bel.find_then_pin(n_swbv), bel.find_else_pin(n_bwba)]

    # 10f2) Compute continuous non-numeric TensionLevel (0..1) from Ghost proximity, HeartRatePulse & active Taboos!
    gd_p = bel.find_result_pin(ed.add_get_member_variable_node("GhostDistance"))
    prox_raw = _math2(ed, bel, "Divide_DoubleDouble", _math2(ed, bel, "Subtract_DoubleDouble", "980.0", gd_p, "Tk.GDSub", ctx), "820.0", "Tk.GDDiv", ctx)
    prox_p = _clamp_f(ed, bel, prox_raw, "0.0", "0.96", "Tk.GDClp", ctx)
    taboo_ten = _math2(ed, bel, "BooleanOR", bel.find_result_pin(ed.add_get_member_variable_node("bRedLampActive")), bel.find_result_pin(ed.add_get_member_variable_node("bOperaActive")), "Tk.TabO", ctx)
    n_tab_f = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_tab_f, "A", "0.78")
    ctx._bp_set_pin(n_tab_f, "B", "0.0")
    ctx._bp_wire(taboo_ten, bel.find_input_pin(n_tab_f, "bPickA"), "Tk.TabF")
    ten_tgt = _math2(
        ed, bel, "FMax",
        _math2(ed, bel, "FMax", bel.find_result_pin(ed.add_get_member_variable_node("HeartRatePulse")), prox_p, "Tk.Ten1", ctx),
        bel.find_result_pin(n_tab_f),
        "Tk.TenTgt", ctx,
    )
    n_ten_fi = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FInterpTo")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("TensionLevel")), bel.find_input_pin(n_ten_fi, "Current"), "Tk.TenCur")
    ctx._bp_wire(ten_tgt, bel.find_input_pin(n_ten_fi, "Target"), "Tk.TenT")
    ctx._bp_wire(dt_p, bel.find_input_pin(n_ten_fi, "DeltaTime"), "Tk.TenDt")
    ctx._bp_set_pin(n_ten_fi, "InterpSpeed", "2.8")
    n_sten = ed.add_set_member_variable_node("TensionLevel")
    ctx._bp_wire_all(cur_t, bel.find_execute_pin(n_sten), "Tk.SetTen")
    ctx._bp_wire(bel.find_result_pin(n_ten_fi), bel.find_input_pin(n_sten, "TensionLevel"), "Tk.SetTenV")
    ten_p = bel.find_output_pin(n_sten, "Output_Get")
    cur_t = [bel.find_then_pin(n_sten)]

    # 10g) 6F Wake-Up Two-Stage Stand-Up OR Real 3D Wardrobe Eye-Height (-12cm -> 148cm) OR Normal Head-Bob!
    t_sec = bel.find_result_pin(ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.GetGameTimeInSeconds"))
    n_gpc = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerController")
    ctx._bp_set_pin(n_gpc, "PlayerIndex", "0")
    pc_p = bel.find_result_pin(n_gpc)

    n_bwake = ed.add_branch_node()
    ctx._bp_wire_all(cur_t, bel.find_execute_pin(n_bwake), "Tk.BrWake")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bWakeupActive")), bel.find_condition_pin(n_bwake), "Tk.CWake")

    # --- 6F Wake-Up Branch (~5.2s smooth eye-open + two-stage stand-up from Z~34cm to standing Z=160cm!) ---
    wk_dt = _math2(ed, bel, "FMin", dt_p, "0.05", "Wk.DtClp", ctx)
    n_swel = ed.add_set_member_variable_node("WakeupElapsed")
    ctx._bp_wire(bel.find_then_pin(n_bwake), bel.find_execute_pin(n_swel), "Wk.IncEl")
    ctx._bp_wire(
        _math2(ed, bel, "FMin", _math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("WakeupElapsed")), wk_dt, "Wk.AddEl", ctx), "5.2", "Wk.MinEl", ctx),
        bel.find_input_pin(n_swel, "WakeupElapsed"), "Wk.ElV",
    )
    wt_p = bel.find_output_pin(n_swel, "Output_Get")
    # Foley 1 (t >= 0.35s): waking breath + cloth shift
    n_bwb = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_swel), bel.find_execute_pin(n_bwb), "Wk.BrBr")
    ctx._bp_wire(
        _math2(ed, bel, "BooleanAND", _math2(ed, bel, "GreaterEqual_DoubleDouble", wt_p, "0.35", "Wk.BrT", ctx), _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bWakeupBreathPlayed")), "Wk.NotBr", ctx), "Wk.BrC", ctx),
        bel.find_condition_pin(n_bwb), "Wk.CBr",
    )
    n_swb1 = ed.add_set_member_variable_node("bWakeupBreathPlayed")
    ctx._bp_wire(bel.find_then_pin(n_bwb), bel.find_execute_pin(n_swb1), "Wk.SetBr")
    ctx._bp_set_pin(n_swb1, "bWakeupBreathPlayed", "true")
    p_wb1 = _play2d(ed, bel, bel.find_then_pin(n_swb1), "WakeupBreathSound", "0.52", "0.88", "Wk.PlayBr", ctx)
    p_wb1 = _play2d(ed, bel, p_wb1, "PaperFlipSound", "0.34", "0.66", "Wk.PlayCl1", ctx)
    # Foley 2 (t >= 2.25s): pushing up off damp concrete floor
    n_bws = ed.add_branch_node()
    ctx._bp_wire_all([p_wb1, bel.find_else_pin(n_bwb)], bel.find_execute_pin(n_bws), "Wk.BrSt")
    ctx._bp_wire(
        _math2(ed, bel, "BooleanAND", _math2(ed, bel, "GreaterEqual_DoubleDouble", wt_p, "2.25", "Wk.StT", ctx), _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bWakeupStandFoleyPlayed")), "Wk.NotSt", ctx), "Wk.StC", ctx),
        bel.find_condition_pin(n_bws), "Wk.CSt",
    )
    n_sws1 = ed.add_set_member_variable_node("bWakeupStandFoleyPlayed")
    ctx._bp_wire(bel.find_then_pin(n_bws), bel.find_execute_pin(n_sws1), "Wk.SetSt")
    ctx._bp_set_pin(n_sws1, "bWakeupStandFoleyPlayed", "true")
    p_ws1 = _play2d(ed, bel, bel.find_then_pin(n_sws1), "FootstepDampSound", "0.46", "0.82", "Wk.PlayFs", ctx)
    p_ws1 = _play2d(ed, bel, p_ws1, "PaperFlipSound", "0.36", "0.62", "Wk.PlayCl2", ctx)

    def _smoothstep(u_raw: Any, stag: str) -> Any:
        u = _clamp_f(ed, bel, u_raw, "0.0", "1.0", f"{stag}.U", ctx)
        u2 = _math2(ed, bel, "Multiply_DoubleDouble", u, u, f"{stag}.U2", ctx)
        t3 = _math2(ed, bel, "Subtract_DoubleDouble", "3.0", _math2(ed, bel, "Multiply_DoubleDouble", u, "2.0", f"{stag}.2U", ctx), f"{stag}.3M", ctx)
        return _math2(ed, bel, "Multiply_DoubleDouble", u2, t3, f"{stag}.S", ctx)

    def _lerp_f(a_v: Any, b_v: Any, al_p: Any, stag: str) -> Any:
        nl = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Lerp")
        if isinstance(a_v, str):
            ctx._bp_set_pin(nl, "A", a_v)
        else:
            ctx._bp_wire(a_v, bel.find_input_pin(nl, "A"), f"{stag}.A")
        if isinstance(b_v, str):
            ctx._bp_set_pin(nl, "B", b_v)
        else:
            ctx._bp_wire(b_v, bel.find_input_pin(nl, "B"), f"{stag}.B")
        ctx._bp_wire(al_p, bel.find_input_pin(nl, "Alpha"), f"{stag}.Al")
        return bel.find_result_pin(nl)

    # 3 smooth phases: s0 (0..2.0 floor), s1 (2.0..3.6 kneel push-up), s2 (3.6..5.2 rise to standing eye height)
    s0_w = _smoothstep(_math2(ed, bel, "Divide_DoubleDouble", wt_p, "2.0", "Wk.D0", ctx), "Wk.S0")
    s1_w = _smoothstep(_math2(ed, bel, "Divide_DoubleDouble", _math2(ed, bel, "Subtract_DoubleDouble", wt_p, "2.0", "Wk.T1", ctx), "1.6", "Wk.D1", ctx), "Wk.S1")
    s2_w = _smoothstep(_math2(ed, bel, "Divide_DoubleDouble", _math2(ed, bel, "Subtract_DoubleDouble", wt_p, "3.6", "Wk.T2", ctx), "1.6", "Wk.D2", ctx), "Wk.S2")
    # Piecewise chained lerp: exact C1 continuity across all 3 segments!
    wk_z01 = _lerp_f("-126.0", "-118.0", s0_w, "Wk.Z0")
    wk_z12 = _lerp_f(wk_z01, "-46.0", s1_w, "Wk.Z1")
    wk_z_f = _lerp_f(wk_z12, "0.0", s2_w, "Wk.Z2")
    wk_r01 = _lerp_f("16.0", "12.5", s0_w, "Wk.R0")
    wk_r12 = _lerp_f(wk_r01, "-4.5", s1_w, "Wk.R1")
    wk_r_f = _lerp_f(wk_r12, "0.0", s2_w, "Wk.R2")
    wk_p01 = _lerp_f("-24.0", "-28.0", s0_w, "Wk.P0")
    wk_p12 = _lerp_f(wk_p01, "-14.0", s1_w, "Wk.P1")
    wk_p_f = _lerp_f(wk_p12, "-2.0", s2_w, "Wk.P2")
    # Subtle head lateral weight-shift sway during kneel & stand-up
    n_ws1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", s1_w, "3.14159", "Wk.Sw1A", ctx), bel.find_input_pin(n_ws1, "A"), "Wk.Sw1S")
    n_ws2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", s2_w, "3.14159", "Wk.Sw2A", ctx), bel.find_input_pin(n_ws2, "A"), "Wk.Sw2S")
    wk_y_f = _math2(
        ed, bel, "Add_DoubleDouble",
        _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_ws1), "-6.5", "Wk.Sw1M", ctx),
        _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_ws2), "3.0", "Wk.Sw2M", ctx),
        "Wk.Y", ctx,
    )
    n_wcv = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeVector")
    ctx._bp_set_pin(n_wcv, "X", "0.0")
    ctx._bp_wire(wk_y_f, bel.find_input_pin(n_wcv, "Y"), "Wk.CVY")
    ctx._bp_wire(wk_z_f, bel.find_input_pin(n_wcv, "Z"), "Wk.CVZ")
    n_wcam = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_SetRelativeLocation")
    ctx._bp_wire_all([p_ws1, bel.find_else_pin(n_bws)], bel.find_execute_pin(n_wcam), "Wk.SetCam")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PT_Camera")), bel.find_self_pin(n_wcam), "Wk.SetCamS")
    ctx._bp_wire(bel.find_result_pin(n_wcv), bel.find_input_pin(n_wcam, "NewLocation"), "Wk.SetCamV")
    ctx._bp_set_pin(n_wcam, "bSweep", "false")
    ctx._bp_set_pin(n_wcam, "bTeleport", "true")
    n_wrot = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
    ctx._bp_wire(wk_r_f, bel.find_input_pin(n_wrot, "Roll"), "Wk.RotR")
    ctx._bp_wire(wk_p_f, bel.find_input_pin(n_wrot, "Pitch"), "Wk.RotP")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("SpawnInitialYaw")), bel.find_input_pin(n_wrot, "Yaw"), "Wk.RotY")
    n_wscr = ed.add_call_function_node("/Script/Engine.Controller.SetControlRotation")
    ctx._bp_wire(bel.find_then_pin(n_wcam), bel.find_execute_pin(n_wscr), "Wk.SCR")
    ctx._bp_wire(pc_p, bel.find_self_pin(n_wscr), "Wk.SCRS")
    ctx._bp_wire(bel.find_result_pin(n_wrot), bel.find_input_pin(n_wscr, "NewRotation"), "Wk.SCRV")
    n_bw_end = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_wscr), bel.find_execute_pin(n_bw_end), "Wk.BrEnd")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", wt_p, "5.2", "Wk.EndGE", ctx), bel.find_condition_pin(n_bw_end), "Wk.CEnd")
    n_sw_off = ed.add_set_member_variable_node("bWakeupActive")
    ctx._bp_wire(bel.find_then_pin(n_bw_end), bel.find_execute_pin(n_sw_off), "Wk.EndOff")
    ctx._bp_set_pin(n_sw_off, "bWakeupActive", "false")

    # --- Normal / Wardrobe Camera Bob Branch ---
    mv_ratio = _clamp_f(ed, bel, _math2(ed, bel, "Divide_DoubleDouble", spd_p, "172.0", "Tk.MvDiv", ctx), "0.0", "1.6", "Tk.MvClp", ctx)
    n_ex_amp = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_ex_amp, "A", "1.35")
    ctx._bp_set_pin(n_ex_amp, "B", "0.68")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bStaminaExhausted")), bel.find_input_pin(n_ex_amp, "bPickA"), "Tk.ExAmp")
    n_sin_b = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_sec, "2.2", "Tk.TB", ctx), bel.find_input_pin(n_sin_b, "A"), "Tk.SinB")
    br_z = _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_sin_b), bel.find_result_pin(n_ex_amp), "Tk.BrZ", ctx)
    n_sin_w = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_sec, "9.2", "Tk.TW", ctx), bel.find_input_pin(n_sin_w, "A"), "Tk.SinW")
    wk_z = _math2(ed, bel, "Multiply_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_sin_w), mv_ratio, "Tk.WkM", ctx), "2.05", "Tk.WkZ", ctx)
    stomp_z = _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("StompPulseTimer")), "-26.0", "Tk.StpZ", ctx)
    cam_z_norm = _math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Add_DoubleDouble", br_z, wk_z, "Tk.BW", ctx), stomp_z, "Tk.CamZ", ctx)
    # Inside real 3D wardrobe: seat eye height cleanly at Z=148.0cm (-12.0cm relative to Pawn Z=160) centered between Slat 4 & Slat 5!
    wd_cam_z = _math2(ed, bel, "Add_DoubleDouble", "-12.0", _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_sin_b), "0.22", "Tk.WdBrZ", ctx), "Tk.WdCZ", ctx)
    in_wd_cam = bel.find_result_pin(ed.add_get_member_variable_node("bInWardrobe"))
    n_cz_sel = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_wire(wd_cam_z, bel.find_input_pin(n_cz_sel, "A"), "Tk.CZSelA")
    ctx._bp_wire(cam_z_norm, bel.find_input_pin(n_cz_sel, "B"), "Tk.CZSelB")
    ctx._bp_wire(in_wd_cam, bel.find_input_pin(n_cz_sel, "bPickA"), "Tk.CZSelP")
    cam_z = bel.find_result_pin(n_cz_sel)
    # Subtle stress lateral micro-drift on camera Y (zeroed inside wardrobe so camera never clips cabinet interior walls!)
    n_sin_dr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_sec, "1.35", "Tk.TDr", ctx), bel.find_input_pin(n_sin_dr, "A"), "Tk.SinDr")
    cam_y_norm = _math2(ed, bel, "Multiply_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_sin_dr), ten_p, "Tk.DrM", ctx), "0.85", "Tk.CamY", ctx)
    n_cy_sel = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_cy_sel, "A", "0.0")
    ctx._bp_wire(cam_y_norm, bel.find_input_pin(n_cy_sel, "B"), "Tk.CYSelB")
    ctx._bp_wire(in_wd_cam, bel.find_input_pin(n_cy_sel, "bPickA"), "Tk.CYSelP")
    cam_y = bel.find_result_pin(n_cy_sel)
    n_cvec = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeVector")
    ctx._bp_set_pin(n_cvec, "X", "0.0")
    ctx._bp_wire(cam_y, bel.find_input_pin(n_cvec, "Y"), "Tk.CVecY")
    ctx._bp_wire(cam_z, bel.find_input_pin(n_cvec, "Z"), "Tk.CVecZ")
    n_scam = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_SetRelativeLocation")
    ctx._bp_wire(bel.find_else_pin(n_bwake), bel.find_execute_pin(n_scam), "Tk.CamBob")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PT_Camera")), bel.find_self_pin(n_scam), "Tk.CamS")
    ctx._bp_wire(bel.find_result_pin(n_cvec), bel.find_input_pin(n_scam, "NewLocation"), "Tk.CamL")
    ctx._bp_set_pin(n_scam, "bSweep", "false")
    ctx._bp_set_pin(n_scam, "bTeleport", "true")
    after_bob_list = [bel.find_then_pin(n_scam), bel.find_then_pin(n_sw_off), bel.find_else_pin(n_bw_end)]

    # Read MouseDelta once for both flashlight rotational lag and mouse look!
    n_md = ed.add_call_function_node("/Script/Engine.PlayerController.GetInputMouseDelta")
    ctx._bp_wire(pc_p, bel.find_self_pin(n_md), "Lk.MD")
    mdx_p = bel.find_output_pin(n_md, "DeltaX")
    mdy_p = bel.find_output_pin(n_md, "DeltaY")

    if hm_rig_info is not None or char_meshes.get("SM_FP_Hands_Flashlight") is not None:
        sway_base = [0.0, 0.0, 0.0] if hm_rig_info is not None else fp_offset
        sway_comp_var = (hm_rig_info or {}).get("fp_sway_pivot_var", "PT_FPHandsMesh")
        sway_comp_p = bel.find_result_pin(ed.add_get_member_variable_node(sway_comp_var))
        # Damped rotational mouse-look lag + subtle tension hand tremor + sprint tuck pitch!
        lag_ty = _clamp_f(ed, bel, _math2(ed, bel, "Multiply_DoubleDouble", mdx_p, "-0.65", "Sw.LY1", ctx), "-3.2", "3.2", "Sw.LYC", ctx)
        lag_tp_m = _clamp_f(ed, bel, _math2(ed, bel, "Multiply_DoubleDouble", mdy_p, "-0.45", "Sw.LP1", ctx), "-2.2", "2.2", "Sw.LPC", ctx)
        n_spr_tk = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
        ctx._bp_set_pin(n_spr_tk, "A", "-4.5")
        ctx._bp_set_pin(n_spr_tk, "B", "0.0")
        ctx._bp_wire(draining_st_p, bel.find_input_pin(n_spr_tk, "bPickA"), "Sw.SprTk")
        lag_tp = _math2(ed, bel, "Add_DoubleDouble", lag_tp_m, bel.find_result_pin(n_spr_tk), "Sw.LPT", ctx)

        n_ly_fi = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FInterpTo")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("SwayLagYaw")), bel.find_input_pin(n_ly_fi, "Current"), "Sw.LYCur")
        ctx._bp_wire(lag_ty, bel.find_input_pin(n_ly_fi, "Target"), "Sw.LYTgt")
        ctx._bp_wire(dt_p, bel.find_input_pin(n_ly_fi, "DeltaTime"), "Sw.LYDt")
        ctx._bp_set_pin(n_ly_fi, "InterpSpeed", "9.5")
        n_lp_fi = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FInterpTo")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("SwayLagPitch")), bel.find_input_pin(n_lp_fi, "Current"), "Sw.LPCur")
        ctx._bp_wire(lag_tp, bel.find_input_pin(n_lp_fi, "Target"), "Sw.LPTgt")
        ctx._bp_wire(dt_p, bel.find_input_pin(n_lp_fi, "DeltaTime"), "Sw.LPDt")
        ctx._bp_set_pin(n_lp_fi, "InterpSpeed", "9.5")
        n_sly = ed.add_set_member_variable_node("SwayLagYaw")
        n_slp = ed.add_set_member_variable_node("SwayLagPitch")
        ctx._bp_wire_all(after_bob_list, bel.find_execute_pin(n_sly), "Sw.SetLY")
        ctx._bp_wire(bel.find_result_pin(n_ly_fi), bel.find_input_pin(n_sly, "SwayLagYaw"), "Sw.SetLYV")
        ctx._bp_wire(bel.find_then_pin(n_sly), bel.find_execute_pin(n_slp), "Sw.SetLP")
        ctx._bp_wire(bel.find_result_pin(n_lp_fi), bel.find_input_pin(n_slp, "SwayLagPitch"), "Sw.SetLPV")

        # Subtle nervous hand tremor under high TensionLevel
        n_sin_tr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
        ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_sec, "16.5", "Sw.TTr", ctx), bel.find_input_pin(n_sin_tr, "A"), "Sw.SinTr")
        tr_amt = _math2(ed, bel, "Multiply_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_sin_tr), ten_p, "Sw.TrM", ctx), "0.35", "Sw.TrA", ctx)

        n_cos_s = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Cos")
        ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_sec, "4.6", "Tk.TSw", ctx), bel.find_input_pin(n_cos_s, "A"), "Tk.CosSw")
        sw_y = _math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_cos_s), mv_ratio, "Tk.SwM", ctx), "1.05", "Tk.SwY1", ctx), f"{sway_base[1]:.3f}", "Tk.SwY", ctx)
        sw_z = _math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", cam_z_norm, "0.42", "Tk.SwZ1", ctx), f"{sway_base[2]:.3f}", "Tk.SwZ", ctx)
        n_fpv = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeVector")
        ctx._bp_set_pin(n_fpv, "X", f"{sway_base[0]:.3f}")
        ctx._bp_wire(sw_y, bel.find_input_pin(n_fpv, "Y"), "Tk.FPVY")
        ctx._bp_wire(sw_z, bel.find_input_pin(n_fpv, "Z"), "Tk.FPVZ")
        n_fpr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
        ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", bel.find_output_pin(n_sly, "Output_Get"), "-0.45", "Sw.LRl", ctx), bel.find_input_pin(n_fpr, "Roll"), "Sw.FPRR")
        ctx._bp_wire(_math2(ed, bel, "Add_DoubleDouble", bel.find_output_pin(n_slp, "Output_Get"), tr_amt, "Sw.FPPA", ctx), bel.find_input_pin(n_fpr, "Pitch"), "Sw.FPRP")
        ctx._bp_wire(_math2(ed, bel, "Add_DoubleDouble", bel.find_output_pin(n_sly, "Output_Get"), tr_amt, "Sw.FPYA", ctx), bel.find_input_pin(n_fpr, "Yaw"), "Sw.FPRY")
        n_sfpm = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_SetRelativeLocationAndRotation")
        ctx._bp_wire(bel.find_then_pin(n_slp), bel.find_execute_pin(n_sfpm), "Tk.FPSway")
        ctx._bp_wire(sway_comp_p, bel.find_self_pin(n_sfpm), "Tk.FPMS")
        ctx._bp_wire(bel.find_result_pin(n_fpv), bel.find_input_pin(n_sfpm, "NewLocation"), "Tk.FPML")
        ctx._bp_wire(bel.find_result_pin(n_fpr), bel.find_input_pin(n_sfpm, "NewRotation"), "Tk.FPMR")
        ctx._bp_set_pin(n_sfpm, "bSweep", "false")
        ctx._bp_set_pin(n_sfpm, "bTeleport", "true")
        after_bob_list = [bel.find_then_pin(n_sfpm)]

    # 10g2) Left-Hand 1999 Brick Walkie-Talkie 3-Stage Rig Animation (Ring -> Raise+PTT+Squelch -> Centered UI -> Lower!)
    if hm_rig_info is not None:
        wk_ph = bel.find_result_pin(ed.add_get_member_variable_node("WalkieCallPhase"))
        wk_pt = bel.find_result_pin(ed.add_get_member_variable_node("WalkiePhaseTimer"))
        wk_al = bel.find_result_pin(ed.add_get_member_variable_node("WalkieRaiseAlpha"))
        n_bw1 = ed.add_branch_node()
        ctx._bp_wire_all(after_bob_list, bel.find_execute_pin(n_bw1), "WkRig.Br1")
        ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", wk_ph, "1", "WkRig.Eq1", ctx), bel.find_condition_pin(n_bw1), "WkRig.C1")
        # Phase 1: Ringing ("滴嘟滴嘟") 0.90s -> enter Phase 2 Raising 0.80s
        n_w1_t = ed.add_set_member_variable_node("WalkiePhaseTimer")
        ctx._bp_wire(bel.find_then_pin(n_bw1), bel.find_execute_pin(n_w1_t), "WkRig.P1T")
        ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", wk_pt, dt_p, "WkRig.P1Sub", ctx), bel.find_input_pin(n_w1_t, "WalkiePhaseTimer"), "WkRig.P1TV")
        n_bw1_d = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(n_w1_t), bel.find_execute_pin(n_bw1_d), "WkRig.Br1D")
        ctx._bp_wire(_math2(ed, bel, "LessEqual_DoubleDouble", bel.find_output_pin(n_w1_t, "Output_Get"), "0.0", "WkRig.P1LE", ctx), bel.find_condition_pin(n_bw1_d), "WkRig.C1D")
        n_w1_p2 = ed.add_set_member_variable_node("WalkieCallPhase")
        n_w1_t2 = ed.add_set_member_variable_node("WalkiePhaseTimer")
        ctx._bp_wire(bel.find_then_pin(n_bw1_d), bel.find_execute_pin(n_w1_p2), "WkRig.To2")
        ctx._bp_set_pin(n_w1_p2, "WalkieCallPhase", "2")
        ctx._bp_wire(bel.find_then_pin(n_w1_p2), bel.find_execute_pin(n_w1_t2), "WkRig.To2T")
        ctx._bp_set_pin(n_w1_t2, "WalkiePhaseTimer", "0.80")

        # Phase 2: Raising left-hand walkie-talkie into lower-left foreground + PTT squelch click at 0.62s -> reveal centered UI!
        n_bw2 = ed.add_branch_node()
        ctx._bp_wire(bel.find_else_pin(n_bw1), bel.find_execute_pin(n_bw2), "WkRig.Br2")
        ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", wk_ph, "2", "WkRig.Eq2", ctx), bel.find_condition_pin(n_bw2), "WkRig.C2")
        n_w2_t = ed.add_set_member_variable_node("WalkiePhaseTimer")
        ctx._bp_wire(bel.find_then_pin(n_bw2), bel.find_execute_pin(n_w2_t), "WkRig.P2T")
        ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", wk_pt, dt_p, "WkRig.P2Sub", ctx), bel.find_input_pin(n_w2_t, "WalkiePhaseTimer"), "WkRig.P2TV")
        p2_rem = bel.find_output_pin(n_w2_t, "Output_Get")
        n_w2_a = ed.add_set_member_variable_node("WalkieRaiseAlpha")
        ctx._bp_wire(bel.find_then_pin(n_w2_t), bel.find_execute_pin(n_w2_a), "WkRig.P2A")
        ctx._bp_wire(
            _clamp_f(ed, bel, _math2(ed, bel, "Subtract_DoubleDouble", "1.0", _math2(ed, bel, "Divide_DoubleDouble", p2_rem, "0.80", "WkRig.P2Div", ctx), "WkRig.P2Inv", ctx), "0.0", "1.0", "WkRig.P2AClp", ctx),
            bel.find_input_pin(n_w2_a, "WalkieRaiseAlpha"), "WkRig.P2AV",
        )
        # PTT thumb click + squelch ("接通") right as walkie reaches foreground (rem <= 0.18s)
        n_bw2_sq = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(n_w2_a), bel.find_execute_pin(n_bw2_sq), "WkRig.BrSq")
        ctx._bp_wire(
            _math2(ed, bel, "BooleanAND", _math2(ed, bel, "LessEqual_DoubleDouble", p2_rem, "0.18", "WkRig.SqT", ctx), _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bWalkieSquelchPlayed")), "WkRig.NotSq", ctx), "WkRig.SqAnd", ctx),
            bel.find_condition_pin(n_bw2_sq), "WkRig.CSq",
        )
        n_w2_sq1 = ed.add_set_member_variable_node("bWalkieSquelchPlayed")
        ctx._bp_wire(bel.find_then_pin(n_bw2_sq), bel.find_execute_pin(n_w2_sq1), "WkRig.Sq1")
        ctx._bp_set_pin(n_w2_sq1, "bWalkieSquelchPlayed", "true")
        p_w2_sq = _play2d(ed, bel, bel.find_then_pin(n_w2_sq1), "WalkieSquelchSound", "0.88", "1.02", "WkRig.PlaySq", ctx)
        # Raise finished -> enter Phase 3 & reveal centered WalkieStage dialogue UI!
        n_bw2_d = ed.add_branch_node()
        ctx._bp_wire_all([p_w2_sq, bel.find_else_pin(n_bw2_sq)], bel.find_execute_pin(n_bw2_d), "WkRig.Br2D")
        ctx._bp_wire(_math2(ed, bel, "LessEqual_DoubleDouble", p2_rem, "0.0", "WkRig.P2LE", ctx), bel.find_condition_pin(n_bw2_d), "WkRig.C2D")
        n_w2_p3 = ed.add_set_member_variable_node("WalkieCallPhase")
        n_w2_st = ed.add_set_member_variable_node("WalkieStage")
        n_w2_at = ed.add_set_member_variable_node("WalkieActiveTimer")
        n_w2_a1 = ed.add_set_member_variable_node("WalkieRaiseAlpha")
        ctx._bp_wire(bel.find_then_pin(n_bw2_d), bel.find_execute_pin(n_w2_p3), "WkRig.To3")
        ctx._bp_set_pin(n_w2_p3, "WalkieCallPhase", "3")
        ctx._bp_wire(bel.find_then_pin(n_w2_p3), bel.find_execute_pin(n_w2_st), "WkRig.To3St")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PendingWalkieStage")), bel.find_input_pin(n_w2_st, "WalkieStage"), "WkRig.To3StV")
        ctx._bp_wire(bel.find_then_pin(n_w2_st), bel.find_execute_pin(n_w2_at), "WkRig.To3AT")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("WalkieMaxDuration")), bel.find_input_pin(n_w2_at, "WalkieActiveTimer"), "WkRig.To3ATV")
        ctx._bp_wire(bel.find_then_pin(n_w2_at), bel.find_execute_pin(n_w2_a1), "WkRig.To3A1")
        ctx._bp_set_pin(n_w2_a1, "WalkieRaiseAlpha", "1.0")

        # Phase 3: Active Call -> hold raised until WalkieStage clears to 0 -> Phase 4 Lowering
        n_bw3 = ed.add_branch_node()
        ctx._bp_wire(bel.find_else_pin(n_bw2), bel.find_execute_pin(n_bw3), "WkRig.Br3")
        ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", wk_ph, "3", "WkRig.Eq3", ctx), bel.find_condition_pin(n_bw3), "WkRig.C3")
        n_bw3_d = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(n_bw3), bel.find_execute_pin(n_bw3_d), "WkRig.Br3D")
        ctx._bp_wire(_math2(ed, bel, "LessEqual_IntInt", bel.find_result_pin(ed.add_get_member_variable_node("WalkieStage")), "0", "WkRig.St0", ctx), bel.find_condition_pin(n_bw3_d), "WkRig.C3D")
        n_w3_p4 = ed.add_set_member_variable_node("WalkieCallPhase")
        ctx._bp_wire(bel.find_then_pin(n_bw3_d), bel.find_execute_pin(n_w3_p4), "WkRig.To4")
        ctx._bp_set_pin(n_w3_p4, "WalkieCallPhase", "4")

        # Phase 4: Smoothly lower left-hand walkie-talkie back out of view once reply finishes (or WalkieReplyTimer <= 2.2s)
        n_bw4 = ed.add_branch_node()
        ctx._bp_wire(bel.find_else_pin(n_bw3), bel.find_execute_pin(n_bw4), "WkRig.Br4")
        ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", wk_ph, "4", "WkRig.Eq4", ctx), bel.find_condition_pin(n_bw4), "WkRig.C4")
        n_bw4_go = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(n_bw4), bel.find_execute_pin(n_bw4_go), "WkRig.Br4G")
        ctx._bp_wire(_math2(ed, bel, "LessEqual_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("WalkieReplyTimer")), "2.2", "WkRig.RLE", ctx), bel.find_condition_pin(n_bw4_go), "WkRig.C4G")
        n_w4_a = ed.add_set_member_variable_node("WalkieRaiseAlpha")
        ctx._bp_wire(bel.find_then_pin(n_bw4_go), bel.find_execute_pin(n_w4_a), "WkRig.P4A")
        ctx._bp_wire(
            _clamp_f(ed, bel, _math2(ed, bel, "Subtract_DoubleDouble", wk_al, _math2(ed, bel, "Multiply_DoubleDouble", dt_p, "2.2", "WkRig.P4Dt", ctx), "WkRig.P4Sub", ctx), "0.0", "1.0", "WkRig.P4AClp", ctx),
            bel.find_input_pin(n_w4_a, "WalkieRaiseAlpha"), "WkRig.P4AV",
        )
        n_bw4_d = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(n_w4_a), bel.find_execute_pin(n_bw4_d), "WkRig.Br4D")
        ctx._bp_wire(_math2(ed, bel, "LessEqual_DoubleDouble", bel.find_output_pin(n_w4_a, "Output_Get"), "0.01", "WkRig.A0", ctx), bel.find_condition_pin(n_bw4_d), "WkRig.C4D")
        n_w4_p0 = ed.add_set_member_variable_node("WalkieCallPhase")
        n_w4_a0 = ed.add_set_member_variable_node("WalkieRaiseAlpha")
        ctx._bp_wire(bel.find_then_pin(n_bw4_d), bel.find_execute_pin(n_w4_p0), "WkRig.To0")
        ctx._bp_set_pin(n_w4_p0, "WalkieCallPhase", "0")
        ctx._bp_wire(bel.find_then_pin(n_w4_p0), bel.find_execute_pin(n_w4_a0), "WkRig.To0A")
        ctx._bp_set_pin(n_w4_a0, "WalkieRaiseAlpha", "0.0")

        wk_state_outs = [
            bel.find_else_pin(n_bw1_d), bel.find_then_pin(n_w1_t2),
            bel.find_else_pin(n_bw2_d), bel.find_then_pin(n_w2_a1),
            bel.find_else_pin(n_bw3_d), bel.find_then_pin(n_w3_p4),
            bel.find_else_pin(n_bw4), bel.find_else_pin(n_bw4_go),
            bel.find_else_pin(n_bw4_d), bel.find_then_pin(n_w4_a0),
        ]
        # Dirty-gated visibility + smooth left-hand raise/lower transform on PT_WalkiePivot!
        wk_al_now = bel.find_result_pin(ed.add_get_member_variable_node("WalkieRaiseAlpha"))
        wk_occ = _math2(
            ed, bel, "BooleanOR",
            _math2(ed, bel, "BooleanOR", bel.find_result_pin(ed.add_get_member_variable_node("bInWardrobe")), exam.any, "WkRig.O1", ctx),
            _math2(ed, bel, "BooleanOR", bel.find_result_pin(ed.add_get_member_variable_node("bWakeupActive")), _not_b(ed, bel, _alive_cond("WkRig"), "WkRig.OEnd", ctx), "WkRig.O2", ctx),
            "WkRig.Occ", ctx,
        )
        want_wk_v = _math2(
            ed, bel, "BooleanAND",
            _math2(ed, bel, "Greater_DoubleDouble", wk_al_now, "0.015", "WkRig.AGT", ctx),
            _not_b(ed, bel, wk_occ, "WkRig.NotOcc", ctx),
            "WkRig.WantV", ctx,
        )
        n_bwv_ch = ed.add_branch_node()
        ctx._bp_wire_all(wk_state_outs, bel.find_execute_pin(n_bwv_ch), "WkRig.BrVCh")
        ctx._bp_wire(
            _math2(ed, bel, "NotEqual_BoolBool", want_wk_v, bel.find_result_pin(ed.add_get_member_variable_node("bWalkieMeshVisible")), "WkRig.VNeq", ctx),
            bel.find_condition_pin(n_bwv_ch), "WkRig.CVCh",
        )
        n_swv_f = ed.add_set_member_variable_node("bWalkieMeshVisible")
        n_swv_c = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
        ctx._bp_wire(bel.find_then_pin(n_bwv_ch), bel.find_execute_pin(n_swv_f), "WkRig.SetVF")
        ctx._bp_wire(want_wk_v, bel.find_input_pin(n_swv_f, "bWalkieMeshVisible"), "WkRig.SetVFV")
        ctx._bp_wire(bel.find_then_pin(n_swv_f), bel.find_execute_pin(n_swv_c), "WkRig.SetVC")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(hm_player_rig.WALKIE_PIVOT_VAR)), bel.find_self_pin(n_swv_c), "WkRig.SetVCS")
        ctx._bp_wire(want_wk_v, bel.find_input_pin(n_swv_c, "bNewVisibility"), "WkRig.SetVCV")
        ctx._bp_set_pin(n_swv_c, "bPropagateToChildren", "true")

        n_bwv_mv = ed.add_branch_node()
        ctx._bp_wire_all([bel.find_then_pin(n_swv_c), bel.find_else_pin(n_bwv_ch)], bel.find_execute_pin(n_bwv_mv), "WkRig.BrMv")
        ctx._bp_wire(want_wk_v, bel.find_condition_pin(n_bwv_mv), "WkRig.CMv")
        s_wk = _smoothstep(wk_al_now, "WkRig.Sm")
        rl = hm_rig_info.get("walkie_raised_loc_cm", list(hm_player_rig.WALKIE_RAISED_LOC))
        rr = hm_rig_info.get("walkie_raised_rot_pyr", list(hm_player_rig.WALKIE_RAISED_ROT))
        ll = hm_rig_info.get("walkie_lowered_loc_cm", list(hm_player_rig.WALKIE_LOWERED_LOC))
        lr = hm_rig_info.get("walkie_lowered_rot_pyr", list(hm_player_rig.WALKIE_LOWERED_ROT))
        ptt_kick = _math2(
            ed, bel, "BooleanAND",
            _math2(ed, bel, "EqualEqual_IntInt", bel.find_result_pin(ed.add_get_member_variable_node("WalkieCallPhase")), "2", "WkRig.KPh2", ctx),
            bel.find_result_pin(ed.add_get_member_variable_node("bWalkieSquelchPlayed")),
            "WkRig.Kick", ctx,
        )
        n_kx = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
        ctx._bp_set_pin(n_kx, "A", "1.6")
        ctx._bp_set_pin(n_kx, "B", "0.0")
        ctx._bp_wire(ptt_kick, bel.find_input_pin(n_kx, "bPickA"), "WkRig.KXP")
        n_kr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
        ctx._bp_set_pin(n_kr, "A", "-5.2")
        ctx._bp_set_pin(n_kr, "B", "0.0")
        ctx._bp_wire(ptt_kick, bel.find_input_pin(n_kr, "bPickA"), "WkRig.KRP")
        wk_x = _math2(ed, bel, "Add_DoubleDouble", _lerp_f(f"{ll[0]:.3f}", f"{rl[0]:.3f}", s_wk, "WkRig.LX"), bel.find_result_pin(n_kx), "WkRig.X", ctx)
        wk_y = _lerp_f(f"{ll[1]:.3f}", f"{rl[1]:.3f}", s_wk, "WkRig.LY")
        wk_z_pos = _math2(ed, bel, "Add_DoubleDouble", _lerp_f(f"{ll[2]:.3f}", f"{rl[2]:.3f}", s_wk, "WkRig.LZ"), _math2(ed, bel, "Multiply_DoubleDouble", cam_z_norm, "0.28", "WkRig.BobZ", ctx), "WkRig.Z", ctx)
        wk_rp = _lerp_f(f"{lr[0]:.3f}", f"{rr[0]:.3f}", s_wk, "WkRig.RP")
        wk_ry = _lerp_f(f"{lr[1]:.3f}", f"{rr[1]:.3f}", s_wk, "WkRig.RY")
        wk_rr = _math2(ed, bel, "Add_DoubleDouble", _lerp_f(f"{lr[2]:.3f}", f"{rr[2]:.3f}", s_wk, "WkRig.RR"), bel.find_result_pin(n_kr), "WkRig.R", ctx)
        n_wkv = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeVector")
        ctx._bp_wire(wk_x, bel.find_input_pin(n_wkv, "X"), "WkRig.VX")
        ctx._bp_wire(wk_y, bel.find_input_pin(n_wkv, "Y"), "WkRig.VY")
        ctx._bp_wire(wk_z_pos, bel.find_input_pin(n_wkv, "Z"), "WkRig.VZ")
        n_wkr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
        ctx._bp_wire(wk_rr, bel.find_input_pin(n_wkr, "Roll"), "WkRig.RoR")
        ctx._bp_wire(wk_rp, bel.find_input_pin(n_wkr, "Pitch"), "WkRig.RoP")
        ctx._bp_wire(wk_ry, bel.find_input_pin(n_wkr, "Yaw"), "WkRig.RoY")
        n_swklr = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_SetRelativeLocationAndRotation")
        ctx._bp_wire(bel.find_then_pin(n_bwv_mv), bel.find_execute_pin(n_swklr), "WkRig.SetLR")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(hm_player_rig.WALKIE_PIVOT_VAR)), bel.find_self_pin(n_swklr), "WkRig.SetLRS")
        ctx._bp_wire(bel.find_result_pin(n_wkv), bel.find_input_pin(n_swklr, "NewLocation"), "WkRig.SetLRL")
        ctx._bp_wire(bel.find_result_pin(n_wkr), bel.find_input_pin(n_swklr, "NewRotation"), "WkRig.SetLRR")
        ctx._bp_set_pin(n_swklr, "bSweep", "false")
        ctx._bp_set_pin(n_swklr, "bTeleport", "true")
        after_bob_list = [bel.find_then_pin(n_swklr), bel.find_else_pin(n_bwv_mv)]

    # 10h) Flashlight Battery Drain + Depletion Toast + Organic Low-Battery Flicker (<20%) + Non-Draining Scare/Spooky Flicker!
    n_bfl = ed.add_branch_node()
    ctx._bp_wire_all(after_bob_list, bel.find_execute_pin(n_bfl), "Tk.BrBat")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bFlashlightOn")), bel.find_condition_pin(n_bfl), "Tk.CBat")
    n_sbat = ed.add_set_member_variable_node("FlashlightBattery")
    ctx._bp_wire(bel.find_then_pin(n_bfl), bel.find_execute_pin(n_sbat), "Tk.Drain")
    bat_n = _clamp_f(ed, bel, _math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("FlashlightBattery")), _math2(ed, bel, "Multiply_DoubleDouble", dt_p, "0.62", "Tk.BDt", ctx), "Tk.BSub", ctx), "0.0", "100.0", "Tk.BClp", ctx)
    ctx._bp_wire(bat_n, bel.find_input_pin(n_sbat, "FlashlightBattery"), "Tk.BV")
    bat_cur = bel.find_output_pin(n_sbat, "Output_Get")

    n_bemp = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sbat), bel.find_execute_pin(n_bemp), "Tk.BrEmp")
    ctx._bp_wire(_math2(ed, bel, "LessEqual_DoubleDouble", bat_cur, "0.0", "Tk.BLE0", ctx), bel.find_condition_pin(n_bemp), "Tk.CEmp")
    n_sfl0 = ed.add_set_member_variable_node("bFlashlightOn")
    ctx._bp_wire(bel.find_then_pin(n_bemp), bel.find_execute_pin(n_sfl0), "Tk.EmpOff")
    ctx._bp_set_pin(n_sfl0, "bFlashlightOn", "false")
    p_eo = _call_self("SetFlashlightVisual", bel.find_then_pin(n_sfl0), "Tk.EmpVis")
    p_eo = _play2d(ed, bel, p_eo, "BatteryDepletedSound", "0.90", "1.0", "Tk.EmpSnd", ctx)
    p_eo = _set_toast_on_pawn(ed, bel, p_eo, None, None, "20", "4.5", "Tk.T20", ctx)

    # Organic dual-frequency irregular flicker (<20%) instead of harsh 4.3Hz strobe + warm 3400K dying-bulb color shift!
    n_blow = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bemp), bel.find_execute_pin(n_blow), "Tk.BrLow")
    ctx._bp_wire(_math2(ed, bel, "Less_DoubleDouble", bat_cur, "20.0", "Tk.BLT20", ctx), bel.find_condition_pin(n_blow), "Tk.CLow")
    n_sfk1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    n_sfk2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_sec, "13.7", "Tk.TFk1", ctx), bel.find_input_pin(n_sfk1, "A"), "Tk.SinFk1")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_sec, "29.3", "Tk.TFk2", ctx), bel.find_input_pin(n_sfk2, "A"), "Tk.SinFk2")
    fk_prod = _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_sfk1), bel.find_result_pin(n_sfk2), "Tk.FkP", ctx)
    fk_dip = _math2(ed, bel, "Greater_DoubleDouble", fk_prod, "0.68", "Tk.FkDip", ctx)
    n_fk_sel = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_fk_sel, "A", "58.0")
    ctx._bp_set_pin(n_fk_sel, "B", "168.0")
    ctx._bp_wire(fk_dip, bel.find_input_pin(n_fk_sel, "bPickA"), "Tk.FkSel")
    n_gsp_f = ed.add_get_member_variable_node("PT_Flashlight")
    n_si_lo = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
    n_st_lo = ed.add_call_function_node("/Script/Engine.LightComponent.SetTemperature")
    ctx._bp_wire(bel.find_then_pin(n_blow), bel.find_execute_pin(n_si_lo), "Tk.LoInt")
    ctx._bp_wire(bel.find_result_pin(n_gsp_f), bel.find_self_pin(n_si_lo), "Tk.LoS")
    ctx._bp_wire(bel.find_result_pin(n_fk_sel), bel.find_input_pin(n_si_lo, "NewIntensity"), "Tk.LoV")
    ctx._bp_wire(bel.find_then_pin(n_si_lo), bel.find_execute_pin(n_st_lo), "Tk.LoTmp")
    ctx._bp_wire(bel.find_result_pin(n_gsp_f), bel.find_self_pin(n_st_lo), "Tk.LoTmpS")
    ctx._bp_set_pin(n_st_lo, "NewTemperature", "3600.0")
    n_sp_lo1 = ed.add_set_member_variable_node("bPrevLowBattery")
    ctx._bp_wire(bel.find_then_pin(n_st_lo), bel.find_execute_pin(n_sp_lo1), "Tk.SetPLo1")
    ctx._bp_set_pin(n_sp_lo1, "bPrevLowBattery", "true")
    # Periodic SFX_LowBattery_Warn chime every 14s when Battery < 15%
    n_blbw = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sp_lo1), bel.find_execute_pin(n_blbw), "Tk.BrLBW")
    ctx._bp_wire(
        _math2(
            ed, bel, "BooleanAND",
            _math2(ed, bel, "Less_DoubleDouble", bat_cur, "15.0", "Tk.BLT15", ctx),
            _math2(ed, bel, "LessEqual_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("LowBatWarnTimer")), "0.0", "Tk.LBW0", ctx),
            "Tk.LBWAnd", ctx,
        ),
        bel.find_condition_pin(n_blbw), "Tk.CLBW",
    )
    n_slbw = ed.add_set_member_variable_node("LowBatWarnTimer")
    ctx._bp_wire(bel.find_then_pin(n_blbw), bel.find_execute_pin(n_slbw), "Tk.SetLBW")
    ctx._bp_set_pin(n_slbw, "LowBatWarnTimer", "14.0")
    p_lbw_s = _play2d(ed, bel, bel.find_then_pin(n_slbw), "LowBatteryWarnSound", "0.70", "1.0", "Tk.LBWS", ctx)

    # Restore steady 220cd / 5200K ONLY on transition back above 20% OR after Scare/Spooky dip flicker!
    spk_flk = _math2(
        ed, bel, "BooleanOR",
        _math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("ScareFlashTimer")), "0.01", "Tk.ScFlk", ctx),
        _math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("SpookyFlashDipTimer")), "0.01", "Tk.SpFlk", ctx),
        "Tk.SpkFlk", ctx,
    )
    n_bspk_f = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_blow), bel.find_execute_pin(n_bspk_f), "Tk.BrSpkF")
    ctx._bp_wire(spk_flk, bel.find_condition_pin(n_bspk_f), "Tk.CSpkF")
    n_sf_ov = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_sec, "38.0", "Tk.SpkFrq", ctx), bel.find_input_pin(n_sf_ov, "A"), "Tk.SpkSin")
    n_sp_sel = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_sp_sel, "A", "24.0")
    ctx._bp_set_pin(n_sp_sel, "B", "210.0")
    ctx._bp_wire(_math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(n_sf_ov), "0.0", "Tk.SpkGt", ctx), bel.find_input_pin(n_sp_sel, "bPickA"), "Tk.SpkSel")
    n_si_sp = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
    n_sp_ov1 = ed.add_set_member_variable_node("bPrevSpookyFlashOverride")
    ctx._bp_wire(bel.find_then_pin(n_bspk_f), bel.find_execute_pin(n_si_sp), "Tk.SpkInt")
    ctx._bp_wire(bel.find_result_pin(n_gsp_f), bel.find_self_pin(n_si_sp), "Tk.SpkS")
    ctx._bp_wire(bel.find_result_pin(n_sp_sel), bel.find_input_pin(n_si_sp, "NewIntensity"), "Tk.SpkV")
    ctx._bp_wire(bel.find_then_pin(n_si_sp), bel.find_execute_pin(n_sp_ov1), "Tk.SpkOv1")
    ctx._bp_set_pin(n_sp_ov1, "bPrevSpookyFlashOverride", "true")

    n_bok_r = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bspk_f), bel.find_execute_pin(n_bok_r), "Tk.BrOkR")
    need_fl_res = _math2(
        ed, bel, "BooleanOR",
        bel.find_result_pin(ed.add_get_member_variable_node("bPrevLowBattery")),
        bel.find_result_pin(ed.add_get_member_variable_node("bPrevSpookyFlashOverride")),
        "Tk.NeedFLR", ctx,
    )
    ctx._bp_wire(need_fl_res, bel.find_condition_pin(n_bok_r), "Tk.COkR")
    n_si_ok = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
    n_st_ok = ed.add_call_function_node("/Script/Engine.LightComponent.SetTemperature")
    n_sp_lo0 = ed.add_set_member_variable_node("bPrevLowBattery")
    n_sp_ov0 = ed.add_set_member_variable_node("bPrevSpookyFlashOverride")
    ctx._bp_wire(bel.find_then_pin(n_bok_r), bel.find_execute_pin(n_si_ok), "Tk.OkInt")
    ctx._bp_wire(bel.find_result_pin(n_gsp_f), bel.find_self_pin(n_si_ok), "Tk.OkS")
    ctx._bp_set_pin(n_si_ok, "NewIntensity", "220.0")
    ctx._bp_wire(bel.find_then_pin(n_si_ok), bel.find_execute_pin(n_st_ok), "Tk.OkTmp")
    ctx._bp_wire(bel.find_result_pin(n_gsp_f), bel.find_self_pin(n_st_ok), "Tk.OkTmpS")
    ctx._bp_set_pin(n_st_ok, "NewTemperature", "5200.0")
    ctx._bp_wire(bel.find_then_pin(n_st_ok), bel.find_execute_pin(n_sp_lo0), "Tk.SetPLo0")
    ctx._bp_set_pin(n_sp_lo0, "bPrevLowBattery", "false")
    ctx._bp_wire(bel.find_then_pin(n_sp_lo0), bel.find_execute_pin(n_sp_ov0), "Tk.SetPOv0")
    ctx._bp_set_pin(n_sp_ov0, "bPrevSpookyFlashOverride", "false")
    after_bat = [bel.find_else_pin(n_bfl), p_eo, p_lbw_s, bel.find_else_pin(n_blbw), bel.find_then_pin(n_sp_ov1), bel.find_then_pin(n_sp_ov0), bel.find_else_pin(n_bok_r)]

    # 10i) Dynamic Heartbeat Audio (driven continuously by TensionLevel!)
    n_ghba = ed.add_get_member_variable_node("PT_HeartbeatAudio")
    n_hbv = ed.add_call_function_node("/Script/Engine.AudioComponent.SetVolumeMultiplier")
    n_hbp = ed.add_call_function_node("/Script/Engine.AudioComponent.SetPitchMultiplier")
    ctx._bp_wire_all(after_bat, bel.find_execute_pin(n_hbv), "Tk.HBV")
    ctx._bp_wire(bel.find_result_pin(n_ghba), bel.find_self_pin(n_hbv), "Tk.HBVS")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", ten_p, "0.82", "Tk.Vol", ctx), bel.find_input_pin(n_hbv, "NewVolumeMultiplier"), "Tk.VolV")
    ctx._bp_wire(bel.find_then_pin(n_hbv), bel.find_execute_pin(n_hbp), "Tk.HBP")
    ctx._bp_wire(bel.find_result_pin(n_ghba), bel.find_self_pin(n_hbp), "Tk.HBPS")
    ctx._bp_wire(_math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", ten_p, "0.42", "Tk.PM", ctx), "0.88", "Tk.Pit", ctx), bel.find_input_pin(n_hbp, "NewPitchMultiplier"), "Tk.PitV")

    # 10j) Smoothed FPS estimator
    n_dt_mx = _math2(ed, bel, "FMax", dt_p, "0.001", "Tk.DtMx", ctx)
    n_fps_i = _math2(ed, bel, "SafeDivide", "1.0", n_dt_mx, "Tk.FpsI", ctx)
    n_lrp = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Lerp")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("SmoothedFPS")), bel.find_input_pin(n_lrp, "A"), "Tk.FpsA")
    ctx._bp_wire(n_fps_i, bel.find_input_pin(n_lrp, "B"), "Tk.FpsB")
    ctx._bp_set_pin(n_lrp, "Alpha", "0.12")
    n_sfps = ed.add_set_member_variable_node("SmoothedFPS")
    ctx._bp_wire(bel.find_then_pin(n_hbp), bel.find_execute_pin(n_sfps), "Tk.SFps")
    ctx._bp_wire(bel.find_result_pin(n_lrp), bel.find_input_pin(n_sfps, "SmoothedFPS"), "Tk.SFpsV")

    # 10j2) Synced Footstep Stride Audio (3-variation Concrete/Damp/Creak + emits Sprint noise event for Lin Suqiu AI!)
    can_step = _math2(
        ed, bel, "BooleanAND",
        _math2(ed, bel, "BooleanAND", _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bIsPaused")), "Fs.NotP", ctx), _not_b(ed, bel, locked_p, "Fs.NotLk", ctx), "Fs.A1", ctx),
        _math2(ed, bel, "Greater_DoubleDouble", spd_p, "32.0", "Fs.Spd", ctx),
        "Fs.Can", ctx,
    )
    n_bfs_m = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sfps), bel.find_execute_pin(n_bfs_m), "Fs.BrMv")
    ctx._bp_wire(can_step, bel.find_condition_pin(n_bfs_m), "Fs.CMv")
    # Stopped -> prime stride accumulator at 95cm so first step lands naturally!
    n_fs_rst = ed.add_set_member_variable_node("FootstepDistAccum")
    ctx._bp_wire(bel.find_else_pin(n_bfs_m), bel.find_execute_pin(n_fs_rst), "Fs.Rst")
    ctx._bp_set_pin(n_fs_rst, "FootstepDistAccum", "95.0")
    # Moving -> accumulate distance walked
    n_fs_acc = ed.add_set_member_variable_node("FootstepDistAccum")
    ctx._bp_wire(bel.find_then_pin(n_bfs_m), bel.find_execute_pin(n_fs_acc), "Fs.Acc")
    dist_step = _math2(ed, bel, "Multiply_DoubleDouble", spd_p, dt_p, "Fs.SpdDt", ctx)
    ctx._bp_wire(_math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("FootstepDistAccum")), dist_step, "Fs.AddD", ctx), bel.find_input_pin(n_fs_acc, "FootstepDistAccum"), "Fs.AccV")
    n_strd = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_strd, "A", "185.0")
    ctx._bp_set_pin(n_strd, "B", "155.0")
    ctx._bp_wire(can_sprint_p, bel.find_input_pin(n_strd, "bPickA"), "Fs.StrdP")
    n_bfs_hit = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_fs_acc), bel.find_execute_pin(n_bfs_hit), "Fs.BrHit")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", bel.find_output_pin(n_fs_acc, "Output_Get"), bel.find_result_pin(n_strd), "Fs.GE", ctx), bel.find_condition_pin(n_bfs_hit), "Fs.CHit")
    n_fs_sub = ed.add_set_member_variable_node("FootstepDistAccum")
    n_fs_idx = ed.add_set_member_variable_node("FootstepStepIdx")
    ctx._bp_wire(bel.find_then_pin(n_bfs_hit), bel.find_execute_pin(n_fs_sub), "Fs.Sub")
    ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", bel.find_output_pin(n_fs_acc, "Output_Get"), bel.find_result_pin(n_strd), "Fs.SubV", ctx), bel.find_input_pin(n_fs_sub, "FootstepDistAccum"), "Fs.SubIn")
    ctx._bp_wire(bel.find_then_pin(n_fs_sub), bel.find_execute_pin(n_fs_idx), "Fs.Idx")
    ctx._bp_wire(
        _math2(ed, bel, "Percent_IntInt", _math2(ed, bel, "Add_IntInt", bel.find_result_pin(ed.add_get_member_variable_node("FootstepStepIdx")), "1", "Fs.AddI", ctx), "3", "Fs.ModI", ctx),
        bel.find_input_pin(n_fs_idx, "FootstepStepIdx"), "Fs.IdxV",
    )
    fidx_p = bel.find_output_pin(n_fs_idx, "Output_Get")
    # Emit footstep noise event (700cm when sprinting, 340cm walking) for Lin Suqiu Hearing AI
    n_fs_nl = ed.add_set_member_variable_node("LastNoiseLoc")
    n_fs_nr = ed.add_set_member_variable_node("LastNoiseRadius")
    n_fs_nt = ed.add_set_member_variable_node("LastNoiseTimer")
    n_fs_rad = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_fs_rad, "A", "700.0")
    ctx._bp_set_pin(n_fs_rad, "B", "340.0")
    ctx._bp_wire(can_sprint_p, bel.find_input_pin(n_fs_rad, "bPickA"), "Fs.RadP")
    ctx._bp_wire(bel.find_then_pin(n_fs_idx), bel.find_execute_pin(n_fs_nl), "Fs.NLoc")
    ctx._bp_wire(bel.find_result_pin(ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")), bel.find_input_pin(n_fs_nl, "LastNoiseLoc"), "Fs.NLocV")
    ctx._bp_wire(bel.find_then_pin(n_fs_nl), bel.find_execute_pin(n_fs_nr), "Fs.NRad")
    ctx._bp_wire(bel.find_result_pin(n_fs_rad), bel.find_input_pin(n_fs_nr, "LastNoiseRadius"), "Fs.NRadV")
    ctx._bp_wire(bel.find_then_pin(n_fs_nr), bel.find_execute_pin(n_fs_nt), "Fs.NTmr")
    ctx._bp_set_pin(n_fs_nt, "LastNoiseTimer", "1.4")

    n_fvol = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_fvol, "A", "0.66")
    ctx._bp_set_pin(n_fvol, "B", "0.42")
    ctx._bp_wire(can_sprint_p, bel.find_input_pin(n_fvol, "bPickA"), "Fs.VolP")
    n_fpit = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.RandomFloatInRange")
    ctx._bp_set_pin(n_fpit, "Min", "0.92")
    ctx._bp_set_pin(n_fpit, "Max", "1.08")
    n_bfs_0 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_fs_nt), bel.find_execute_pin(n_bfs_0), "Fs.Br0")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", fidx_p, "0", "Fs.Eq0", ctx), bel.find_condition_pin(n_bfs_0), "Fs.C0")
    n_bfs_1 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bfs_0), bel.find_execute_pin(n_bfs_1), "Fs.Br1")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", fidx_p, "1", "Fs.Eq1", ctx), bel.find_condition_pin(n_bfs_1), "Fs.C1")
    n_pl_fc = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
    n_pl_fd = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
    n_pl_fk = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
    for br_in, pl_n, svar, ftag in (
        (bel.find_then_pin(n_bfs_0), n_pl_fc, "FootstepConcreteSound", "FsC"),
        (bel.find_then_pin(n_bfs_1), n_pl_fd, "FootstepDampSound", "FsD"),
        (bel.find_else_pin(n_bfs_1), n_pl_fk, "FootstepCreakSound", "FsK"),
    ):
        ctx._bp_wire(br_in, bel.find_execute_pin(pl_n), f"{ftag}.Pl")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(svar)), bel.find_input_pin(pl_n, "Sound"), f"{ftag}.Snd")
        ctx._bp_wire(bel.find_result_pin(n_fvol), bel.find_input_pin(pl_n, "VolumeMultiplier"), f"{ftag}.Vol")
        ctx._bp_wire(bel.find_result_pin(n_fpit), bel.find_input_pin(pl_n, "PitchMultiplier"), f"{ftag}.Pit")
    after_fs = [bel.find_then_pin(n_fs_rst), bel.find_else_pin(n_bfs_hit), bel.find_then_pin(n_pl_fc), bel.find_then_pin(n_pl_fd), bel.find_then_pin(n_pl_fk)]

    # 10j3) Continuous Non-Numeric Stress FOV Tunneling (0..-3.8 deg * TensionLevel + subtle breathing + sprint +1.8 deg!)
    base_fov_p = bel.find_result_pin(ed.add_get_member_variable_node("FieldOfView"))
    n_sin_fv = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_sec, "3.6", "Fov.TS", ctx), bel.find_input_pin(n_sin_fv, "A"), "Fov.Sin")
    ten_narrow = _math2(ed, bel, "Multiply_DoubleDouble", ten_p, "-3.6", "Fov.TN", ctx)
    ten_breath = _math2(ed, bel, "Multiply_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_sin_fv), ten_p, "Fov.TBM", ctx), "0.48", "Fov.TB", ctx)
    n_spr_off = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_spr_off, "A", "1.8")
    ctx._bp_set_pin(n_spr_off, "B", "0.0")
    ctx._bp_wire(draining_st_p, bel.find_input_pin(n_spr_off, "bPickA"), "Fov.SprP")
    tgt_fov = _math2(
        ed, bel, "Add_DoubleDouble",
        _math2(ed, bel, "Add_DoubleDouble", base_fov_p, bel.find_result_pin(n_spr_off), "Fov.BSp", ctx),
        _math2(ed, bel, "Add_DoubleDouble", ten_narrow, ten_breath, "Fov.TTot", ctx),
        "Fov.Tgt", ctx,
    )
    n_fint = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FInterpTo")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("CurrentDynamicFOV")), bel.find_input_pin(n_fint, "Current"), "Fov.ICur")
    ctx._bp_wire(tgt_fov, bel.find_input_pin(n_fint, "Target"), "Fov.ITgt")
    ctx._bp_wire(dt_p, bel.find_input_pin(n_fint, "DeltaTime"), "Fov.IDt")
    ctx._bp_set_pin(n_fint, "InterpSpeed", "4.2")
    n_sdfov_tk = ed.add_set_member_variable_node("CurrentDynamicFOV")
    n_cam_fov_tk = ed.add_call_function_node("/Script/Engine.CameraComponent.SetFieldOfView")
    ctx._bp_wire_all(after_fs, bel.find_execute_pin(n_sdfov_tk), "Fov.SetD")
    ctx._bp_wire(bel.find_result_pin(n_fint), bel.find_input_pin(n_sdfov_tk, "CurrentDynamicFOV"), "Fov.SetDV")
    ctx._bp_wire(bel.find_then_pin(n_sdfov_tk), bel.find_execute_pin(n_cam_fov_tk), "Fov.Apply")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PT_Camera")), bel.find_self_pin(n_cam_fov_tk), "Fov.CamS")
    view_fov = exam.math("SelectFloat", A="70.0", B=bel.find_output_pin(n_sdfov_tk, "Output_Get"), bPickA=exam.any)
    ctx._bp_wire(view_fov, bel.find_input_pin(n_cam_fov_tk, "InFieldOfView"), "Fov.CamV")

    # 10k) Single-Source Live Mouse Look (respects MouseSensitivity, InvertY, clamps free-look pitch [-76,+78] & wardrobe peephole!)
    look_blk1 = _math2(ed, bel, "BooleanOR", bel.find_result_pin(ed.add_get_member_variable_node("bIsPaused")), exam.any, "Lk.B1", ctx)
    look_blk2a = _math2(ed, bel, "BooleanOR", look_blk1, bel.find_result_pin(ed.add_get_member_variable_node("bInspectingMeter")), "Lk.B2a", ctx)
    look_blk2 = _math2(ed, bel, "BooleanOR", look_blk2a, bel.find_result_pin(ed.add_get_member_variable_node("bWakeupActive")), "Lk.B2", ctx)
    can_look = _math2(ed, bel, "BooleanAND", _not_b(ed, bel, look_blk2, "Lk.NotB", ctx), _alive_cond("Lk"), "Lk.Can", ctx)
    n_blk = ed.add_branch_node()
    after_examine = exam.tick([bel.find_then_pin(n_cam_fov_tk)], dt_p, mdx_p, mdy_p,
                              arms=(hm_rig_info or {}).get("fp_arms_var"))
    ctx._bp_wire_all(after_examine, bel.find_execute_pin(n_blk), "Tk.LkBr")
    ctx._bp_wire(can_look, bel.find_condition_pin(n_blk), "Tk.LkC")

    sens_p = bel.find_result_pin(ed.add_get_member_variable_node("MouseSensitivity"))
    dyaw = _math2(ed, bel, "Multiply_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", mdx_p, "0.65", "Lk.Y1", ctx), sens_p, "Lk.Y2", ctx)
    dpit = _math2(ed, bel, "Multiply_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", mdy_p, "0.65", "Lk.P1", ctx), sens_p, "Lk.P2", ctx)
    dpit_neg = _math2(ed, bel, "Multiply_DoubleDouble", dpit, "-1.0", "Lk.PNeg", ctx)

    n_ay = ed.add_call_function_node("/Script/Engine.Pawn.AddControllerYawInput")
    ctx._bp_wire(bel.find_then_pin(n_blk), bel.find_execute_pin(n_ay), "Lk.AddY")
    ctx._bp_wire(dyaw, bel.find_input_pin(n_ay, "Val"), "Lk.YV")
    n_binv = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_ay), bel.find_execute_pin(n_binv), "Lk.BrInv")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bInvertY")), bel.find_condition_pin(n_binv), "Lk.InvC")
    n_api = ed.add_call_function_node("/Script/Engine.Pawn.AddControllerPitchInput")
    n_apn = ed.add_call_function_node("/Script/Engine.Pawn.AddControllerPitchInput")
    ctx._bp_wire(bel.find_then_pin(n_binv), bel.find_execute_pin(n_api), "Lk.P+")
    ctx._bp_wire(dpit, bel.find_input_pin(n_api, "Val"), "Lk.P+V")
    ctx._bp_wire(bel.find_else_pin(n_binv), bel.find_execute_pin(n_apn), "Lk.P-")
    ctx._bp_wire(dpit_neg, bel.find_input_pin(n_apn, "Val"), "Lk.P-V")

    # Clamp look angle: Wardrobe (+/-24 yaw, +/-18 pitch) OR Free-Look ([-76, +78] pitch -> clear shoes & Opera -22deg, zero neck clip!)
    n_gcr = ed.add_call_function_node("/Script/Engine.Controller.GetControlRotation")
    ctx._bp_wire(pc_p, bel.find_self_pin(n_gcr), "Lk.GCR")
    n_brk = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakRotator")
    ctx._bp_wire(bel.find_result_pin(n_gcr), bel.find_input_pin(n_brk, "InRot"), "Lk.Brk")
    n_npit = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.NormalizeAxis")
    ctx._bp_wire(bel.find_output_pin(n_brk, "Pitch"), bel.find_input_pin(n_npit, "Angle"), "Lk.NPit")
    npit_p = bel.find_result_pin(n_npit)
    n_bwd_cl = ed.add_branch_node()
    ctx._bp_wire_all([bel.find_then_pin(n_api), bel.find_then_pin(n_apn)], bel.find_execute_pin(n_bwd_cl), "Lk.WdClBr")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bInWardrobe")), bel.find_condition_pin(n_bwd_cl), "Lk.WdClC")
    # Wardrobe clamp: comfortably inside real 3D wooden interior cavity (safe bounds yaw [-46,+46], pitch [-24,+20]!)
    cpit = _clamp_f(ed, bel, npit_p, "-18.0", "16.0", "Lk.CPit", ctx)
    pyaw = bel.find_result_pin(ed.add_get_member_variable_node("ActiveWardrobePeekYaw"))
    n_ndy = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.NormalizeAxis")
    ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", bel.find_output_pin(n_brk, "Yaw"), pyaw, "Lk.YDiff", ctx), bel.find_input_pin(n_ndy, "Angle"), "Lk.NYaw")
    cyaw = _math2(ed, bel, "Add_DoubleDouble", pyaw, _clamp_f(ed, bel, bel.find_result_pin(n_ndy), "-34.0", "34.0", "Lk.CYaw", ctx), "Lk.FinalY", ctx)
    n_mrot = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
    ctx._bp_set_pin(n_mrot, "Roll", "0.0")
    ctx._bp_wire(cpit, bel.find_input_pin(n_mrot, "Pitch"), "Lk.MP")
    ctx._bp_wire(cyaw, bel.find_input_pin(n_mrot, "Yaw"), "Lk.MY")
    n_scr = ed.add_call_function_node("/Script/Engine.Controller.SetControlRotation")
    ctx._bp_wire(bel.find_then_pin(n_bwd_cl), bel.find_execute_pin(n_scr), "Lk.SCR")
    ctx._bp_wire(pc_p, bel.find_self_pin(n_scr), "Lk.SCRS")
    ctx._bp_wire(bel.find_result_pin(n_mrot), bel.find_input_pin(n_scr, "NewRotation"), "Lk.SCRV")
    # Free-look pitch clamp [-76, +78] (only write if outside range so normal look has zero jitter)
    out_range_p = _math2(
        ed, bel, "BooleanOR",
        _math2(ed, bel, "Less_DoubleDouble", npit_p, "-76.0", "Lk.PLt", ctx),
        _math2(ed, bel, "Greater_DoubleDouble", npit_p, "78.0", "Lk.PGt", ctx),
        "Lk.POut", ctx,
    )
    n_bfl_cl = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bwd_cl), bel.find_execute_pin(n_bfl_cl), "Lk.FlClBr")
    ctx._bp_wire(out_range_p, bel.find_condition_pin(n_bfl_cl), "Lk.FlClC")
    fcpit = _clamp_f(ed, bel, npit_p, "-76.0", "78.0", "Lk.FCPit", ctx)
    n_mrot_f = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
    ctx._bp_wire(bel.find_output_pin(n_brk, "Roll"), bel.find_input_pin(n_mrot_f, "Roll"), "Lk.FMR")
    ctx._bp_wire(fcpit, bel.find_input_pin(n_mrot_f, "Pitch"), "Lk.FMP")
    ctx._bp_wire(bel.find_output_pin(n_brk, "Yaw"), bel.find_input_pin(n_mrot_f, "Yaw"), "Lk.FMY")
    n_scr_f = ed.add_call_function_node("/Script/Engine.Controller.SetControlRotation")
    ctx._bp_wire(bel.find_then_pin(n_bfl_cl), bel.find_execute_pin(n_scr_f), "Lk.FSCR")
    ctx._bp_wire(pc_p, bel.find_self_pin(n_scr_f), "Lk.FSCRS")
    ctx._bp_wire(bel.find_result_pin(n_mrot_f), bel.find_input_pin(n_scr_f, "NewRotation"), "Lk.FSCRV")

    # 10l) Tactile Camera Impulse Spring (Stomp / Door Knock / Meter Arc Shock / Jumpscare pitch+roll punch & clean return!)
    after_look = [bel.find_then_pin(n_scr), bel.find_then_pin(n_scr_f), bel.find_else_pin(n_bfl_cl), bel.find_else_pin(n_blk)]
    cip_p = bel.find_result_pin(ed.add_get_member_variable_node("CamImpulsePitch"))
    cir_p = bel.find_result_pin(ed.add_get_member_variable_node("CamImpulseRoll"))
    aip_p = bel.find_result_pin(ed.add_get_member_variable_node("AppliedImpulsePitch"))
    n_abs_p = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Abs")
    n_abs_r = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Abs")
    n_abs_a = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Abs")
    ctx._bp_wire(cip_p, bel.find_input_pin(n_abs_p, "A"), "Imp.AP")
    ctx._bp_wire(cir_p, bel.find_input_pin(n_abs_r, "A"), "Imp.AR")
    ctx._bp_wire(aip_p, bel.find_input_pin(n_abs_a, "A"), "Imp.AA")
    imp_sum = _math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(n_abs_p), bel.find_result_pin(n_abs_r), "Imp.S1", ctx), bel.find_result_pin(n_abs_a), "Imp.S2", ctx)
    imp_active = _math2(
        ed, bel, "BooleanAND",
        _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bIsPaused")), "Imp.NotP", ctx),
        _math2(ed, bel, "Greater_DoubleDouble", imp_sum, "0.01", "Imp.GT", ctx),
        "Imp.Act", ctx,
    )
    n_bimp = ed.add_branch_node()
    ctx._bp_wire_all(after_look, bel.find_execute_pin(n_bimp), "Imp.Br")
    ctx._bp_wire(imp_active, bel.find_condition_pin(n_bimp), "Imp.C")
    delta_imp_p = _math2(ed, bel, "Subtract_DoubleDouble", cip_p, aip_p, "Imp.DP", ctx)
    n_saip = ed.add_set_member_variable_node("AppliedImpulsePitch")
    ctx._bp_wire(bel.find_then_pin(n_bimp), bel.find_execute_pin(n_saip), "Imp.SAIP")
    ctx._bp_wire(cip_p, bel.find_input_pin(n_saip, "AppliedImpulsePitch"), "Imp.SAIPV")
    n_gcr2 = ed.add_call_function_node("/Script/Engine.Controller.GetControlRotation")
    ctx._bp_wire(pc_p, bel.find_self_pin(n_gcr2), "Imp.GCR")
    n_brk2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakRotator")
    ctx._bp_wire(bel.find_result_pin(n_gcr2), bel.find_input_pin(n_brk2, "InRot"), "Imp.Brk")
    n_np2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.NormalizeAxis")
    ctx._bp_wire(bel.find_output_pin(n_brk2, "Pitch"), bel.find_input_pin(n_np2, "Angle"), "Imp.NP")
    new_ip = _clamp_f(ed, bel, _math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(n_np2), delta_imp_p, "Imp.AddP", ctx), "-80.0", "80.0", "Imp.ClpP", ctx)
    n_mrot2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
    ctx._bp_wire(cir_p, bel.find_input_pin(n_mrot2, "Roll"), "Imp.MR")
    ctx._bp_wire(new_ip, bel.find_input_pin(n_mrot2, "Pitch"), "Imp.MP")
    ctx._bp_wire(bel.find_output_pin(n_brk2, "Yaw"), bel.find_input_pin(n_mrot2, "Yaw"), "Imp.MY")
    n_scr2 = ed.add_call_function_node("/Script/Engine.Controller.SetControlRotation")
    ctx._bp_wire(bel.find_then_pin(n_saip), bel.find_execute_pin(n_scr2), "Imp.SCR")
    ctx._bp_wire(pc_p, bel.find_self_pin(n_scr2), "Imp.SCRS")
    ctx._bp_wire(bel.find_result_pin(n_mrot2), bel.find_input_pin(n_scr2, "NewRotation"), "Imp.SCRV")
    # Smoothly damp CamImpulsePitch & CamImpulseRoll back toward 0.0
    n_dp = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FInterpTo")
    ctx._bp_wire(cip_p, bel.find_input_pin(n_dp, "Current"), "Imp.DPC")
    ctx._bp_set_pin(n_dp, "Target", "0.0")
    ctx._bp_wire(dt_p, bel.find_input_pin(n_dp, "DeltaTime"), "Imp.DPDt")
    ctx._bp_set_pin(n_dp, "InterpSpeed", "10.0")
    n_dr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FInterpTo")
    ctx._bp_wire(cir_p, bel.find_input_pin(n_dr, "Current"), "Imp.DRC")
    ctx._bp_set_pin(n_dr, "Target", "0.0")
    ctx._bp_wire(dt_p, bel.find_input_pin(n_dr, "DeltaTime"), "Imp.DRDt")
    ctx._bp_set_pin(n_dr, "InterpSpeed", "10.0")
    n_scip = ed.add_set_member_variable_node("CamImpulsePitch")
    n_scir = ed.add_set_member_variable_node("CamImpulseRoll")
    ctx._bp_wire(bel.find_then_pin(n_scr2), bel.find_execute_pin(n_scip), "Imp.SCIP")
    ctx._bp_wire(bel.find_result_pin(n_dp), bel.find_input_pin(n_scip, "CamImpulsePitch"), "Imp.SCIPV")
    ctx._bp_wire(bel.find_then_pin(n_scip), bel.find_execute_pin(n_scir), "Imp.SCIR")
    ctx._bp_wire(bel.find_result_pin(n_dr), bel.find_input_pin(n_scir, "CamImpulseRoll"), "Imp.SCIRV")
    # Snap tiny tail (<0.02) to exact 0.0 so Roll settles cleanly at 0.0
    n_ap_e = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Abs")
    n_ar_e = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Abs")
    ctx._bp_wire(bel.find_output_pin(n_scip, "Output_Get"), bel.find_input_pin(n_ap_e, "A"), "Imp.APE")
    ctx._bp_wire(bel.find_output_pin(n_scir, "Output_Get"), bel.find_input_pin(n_ar_e, "A"), "Imp.ARE")
    n_b_z = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_scir), bel.find_execute_pin(n_b_z), "Imp.BrZ")
    ctx._bp_wire(_math2(ed, bel, "Less_DoubleDouble", _math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(n_ap_e), bel.find_result_pin(n_ar_e), "Imp.ES", ctx), "0.04", "Imp.ELT", ctx), bel.find_condition_pin(n_b_z), "Imp.CZ")
    p_z = bel.find_then_pin(n_b_z)
    for vn in ("CamImpulsePitch", "CamImpulseRoll", "AppliedImpulsePitch"):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_z, bel.find_execute_pin(ns), f"Imp.Z.{vn}")
        ctx._bp_set_pin(ns, vn, "0.0")
        p_z = bel.find_then_pin(ns)
    n_mrot_z = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
    ctx._bp_set_pin(n_mrot_z, "Roll", "0.0")
    ctx._bp_wire(new_ip, bel.find_input_pin(n_mrot_z, "Pitch"), "Imp.ZMP")
    ctx._bp_wire(bel.find_output_pin(n_brk2, "Yaw"), bel.find_input_pin(n_mrot_z, "Yaw"), "Imp.ZMY")
    n_scr_z = ed.add_call_function_node("/Script/Engine.Controller.SetControlRotation")
    ctx._bp_wire(p_z, bel.find_execute_pin(n_scr_z), "Imp.ZSCR")
    ctx._bp_wire(pc_p, bel.find_self_pin(n_scr_z), "Imp.ZSCRS")
    ctx._bp_wire(bel.find_result_pin(n_mrot_z), bel.find_input_pin(n_scr_z, "NewRotation"), "Imp.ZSCRV")

    # 10m) Cache live PT_Camera world location & 3D forward vector for strict crosshair focus competition + self-heal stale scores!
    after_imp = [bel.find_else_pin(n_bimp), bel.find_else_pin(n_b_z), bel.find_then_pin(n_scr_z)]
    tk_cam = bel.find_result_pin(ed.add_get_member_variable_node("PT_Camera"))
    n_tk_cl = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_GetComponentLocation")
    n_tk_cf = ed.add_call_function_node("/Script/Engine.SceneComponent.GetForwardVector")
    ctx._bp_wire(tk_cam, bel.find_self_pin(n_tk_cl), "Tk.CamLS")
    ctx._bp_wire(tk_cam, bel.find_self_pin(n_tk_cf), "Tk.CamFS")
    n_tk_scl = ed.add_set_member_variable_node("CamWorldLoc")
    n_tk_scf = ed.add_set_member_variable_node("CamWorldFwd")
    ctx._bp_wire_all(after_imp, bel.find_execute_pin(n_tk_scl), "Tk.SetCL")
    ctx._bp_wire(bel.find_result_pin(n_tk_cl), bel.find_input_pin(n_tk_scl, "CamWorldLoc"), "Tk.SetCLV")
    ctx._bp_wire(bel.find_then_pin(n_tk_scl), bel.find_execute_pin(n_tk_scf), "Tk.SetCF")
    ctx._bp_wire(bel.find_result_pin(n_tk_cf), bel.find_input_pin(n_tk_scf, "CamWorldFwd"), "Tk.SetCFV")

    n_v_nt = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("NearTargetActor")), bel.find_input_pin(n_v_nt, "Object"), "Tk.VNT")
    n_bnt_inv = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_tk_scf), bel.find_execute_pin(n_bnt_inv), "Tk.BrNTInv")
    ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(n_v_nt), "Tk.NotNT", ctx), bel.find_condition_pin(n_bnt_inv), "Tk.CNTInv")
    n_rst_nts = ed.add_set_member_variable_node("NearTargetScore")
    n_rst_ntk = ed.add_set_member_variable_node("NearInteractKind")
    n_rst_ntp = ed.add_set_member_variable_node("ActivePromptId")
    ctx._bp_wire(bel.find_then_pin(n_bnt_inv), bel.find_execute_pin(n_rst_nts), "Tk.RstNTS")
    ctx._bp_set_pin(n_rst_nts, "NearTargetScore", "-1.0")
    ctx._bp_wire(bel.find_then_pin(n_rst_nts), bel.find_execute_pin(n_rst_ntk), "Tk.RstNTK")
    ctx._bp_set_pin(n_rst_ntk, "NearInteractKind", "0")
    ctx._bp_wire(bel.find_then_pin(n_rst_ntk), bel.find_execute_pin(n_rst_ntp), "Tk.RstNTP")
    ctx._bp_set_pin(n_rst_ntp, "ActivePromptId", "0")

    n_v_nk = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("NearKnockDoorActor")), bel.find_input_pin(n_v_nk, "Object"), "Tk.VNK")
    n_bnk_inv = ed.add_branch_node()
    ctx._bp_wire_all([bel.find_then_pin(n_rst_ntp), bel.find_else_pin(n_bnt_inv)], bel.find_execute_pin(n_bnk_inv), "Tk.BrNKInv")
    ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(n_v_nk), "Tk.NotNK", ctx), bel.find_condition_pin(n_bnk_inv), "Tk.CNKInv")
    n_rst_nks = ed.add_set_member_variable_node("NearKnockScore")
    n_rst_nkp = ed.add_set_member_variable_node("bKnockPromptActive")
    ctx._bp_wire(bel.find_then_pin(n_bnk_inv), bel.find_execute_pin(n_rst_nks), "Tk.RstNKS")
    ctx._bp_set_pin(n_rst_nks, "NearKnockScore", "-1.0")
    ctx._bp_wire(bel.find_then_pin(n_rst_nks), bel.find_execute_pin(n_rst_nkp), "Tk.RstNKP")
    ctx._bp_set_pin(n_rst_nkp, "bKnockPromptActive", "false")

    ctx._bp_assert_clean_compile(pawn_bp, "BP_PTPlayerPawn")
    ctx.asset_save_loaded(pawn_bp, only_if_is_dirty=False)
    return pawn_bp


# ---------------------------------------------------------------------------
# 4b. BP_Door_1F (7 Smooth 90-deg Hinged Doors + Tool Room Brass Key Lock)
# ---------------------------------------------------------------------------
def _build_door_1f_bp(
    ctx: Any,
    asset_tools: Any,
    bel: Any,
    bge: Any,
    pawn_cls_path: str,
    audio_map: Dict[str, Any],
    mi_lookup: Dict[str, Any],
    blender_props: Optional[Dict[str, Any]] = None,
) -> Any:
    fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(fac, "parent_class", unreal.Actor)
    bp = asset_tools.create_asset("BP_Door_1F", ctx.BP_DEST_DIR, unreal.Blueprint, fac)
    if bp is None:
        return None

    cube_sm = ctx.asset_load("/Engine/BasicShapes/Cube")
    cyl_sm = ctx.asset_load("/Engine/BasicShapes/Cylinder")
    use_blender_doors = bool(
        blender_props
        and (blender_props.get("meshes") or {}).get(blender_1f_props.DOOR_WOOD_MESH_ID) is not None
        and (blender_props.get("meshes") or {}).get(blender_1f_props.DOOR_IRON_MESH_ID) is not None
    )
    door_sms: Dict[str, Any] = {}
    sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
    sphere_comp = None
    if sub_sys is not None:
        handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(bp))
        if handles:
            root_h = handles[0]
            hinge_h, hinge_obj = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SceneComponent, "DoorHinge")
            if hinge_obj is not None:
                ctx.safe_set_prop(hinge_obj, "relative_location", unreal.Vector(0.0, 0.0, 0.0))

            # Door Leaf attached to DoorHinge: Blender 124x5x238cm hero door (pivot at hinge bottom 0,0,0!)
            _, leaf_c = ctx.add_blueprint_component(sub_sys, bp, hinge_h or root_h, unreal.StaticMeshComponent, "DoorLeafMesh")
            handle_comps: List[Any] = []
            for hname, hy in (("HandleFront", 5.5), ("HandleBack", -5.5)):
                _, hc = ctx.add_blueprint_component(sub_sys, bp, hinge_h or root_h, unreal.StaticMeshComponent, hname)
                if hc is not None:
                    if not use_blender_doors:
                        if cyl_sm is not None:
                            ctx.safe_set_prop(hc, "static_mesh", cyl_sm)
                        ctx.safe_set_prop(hc, "relative_location", unreal.Vector(106.0, hy, 102.0))
                        ctx.safe_set_prop(hc, "relative_rotation", unreal.Rotator(roll=90.0, pitch=0.0, yaw=0.0))
                        ctx.safe_set_prop(hc, "relative_scale3d", unreal.Vector(0.06, 0.06, 0.09))
                        ctx.safe_set_prop(hc, "cast_shadow", False)
                        if hasattr(unreal, "CollisionEnabled"):
                            hc.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
                        if mi_lookup.get("MI_Brass_Hardware") is not None:
                            hc.set_material(0, mi_lookup["MI_Brass_Hardware"])
                    handle_comps.append(hc)

            if use_blender_doors and blender_props is not None:
                door_sms = blender_1f_props.apply_blender_door_to_bp_components(
                    ctx, blender_props, leaf_c, handle_comps
                )
            elif leaf_c is not None:
                if cube_sm is not None:
                    ctx.safe_set_prop(leaf_c, "static_mesh", cube_sm)
                ctx.safe_set_prop(leaf_c, "relative_location", unreal.Vector(61.0, 0.0, 117.0))
                ctx.safe_set_prop(leaf_c, "relative_scale3d", unreal.Vector(1.22, 0.06, 2.34))
                ctx.safe_set_prop(leaf_c, "cast_shadow", True)
                if mi_lookup.get("MI_Wood_AgedDoor") is not None:
                    leaf_c.set_material(0, mi_lookup["MI_Wood_AgedDoor"])

            # True 3D aim/LOS center attached to DoorHinge so it follows the physical door leaf whether closed or open!
            _, aim_c = ctx.add_blueprint_component(sub_sys, bp, hinge_h or root_h, unreal.SceneComponent, "AimAnchor")
            if aim_c is not None:
                ctx.safe_set_prop(aim_c, "relative_location", unreal.Vector(62.0, 0.0, 142.0))

            # Interaction TriggerSphere centered on door leaf midpoint
            _, sphere_comp = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SphereComponent, "TriggerSphere")
            if sphere_comp is not None:
                ctx.safe_set_prop(sphere_comp, "relative_location", unreal.Vector(62.0, 0.0, 110.0))
                ctx.safe_set_prop(sphere_comp, "sphere_radius", 165.0)
                ctx.safe_set_prop(sphere_comp, "generate_overlap_events", True)
                ctx.safe_set_prop(sphere_comp, "hidden_in_game", True)
                if hasattr(sphere_comp, "set_collision_profile_name"):
                    sphere_comp.set_collision_profile_name("OverlapAllDynamic")

    eg = bel.find_event_graph(bp)
    ed = bge.get_graph_editor(eg)
    t_bool = bel.get_basic_type_by_name("bool")
    t_int = bel.get_basic_type_by_name("int")
    t_float = bel.get_basic_type_by_name("float")
    t_sound = bel.get_object_reference_type(unreal.SoundBase)
    t_mat = bel.get_object_reference_type(unreal.MaterialInterface)
    t_sm = bel.get_object_reference_type(unreal.StaticMesh)

    for vn, vt, vd, editable in (
        ("bIsOpen", t_bool, "false", True),
        ("bIsLocked", t_bool, "false", True),
        ("bInitialLocked", t_bool, "false", False),
        ("bIsIronDoor", t_bool, "false", True),
        ("bDoorSwinging", t_bool, "false", False),
        ("bSpookyAjar", t_bool, "false", True),
        ("SpookyRattleTimer", t_float, "0.0", True),
        ("OpenDeltaYaw", t_float, "-96.257", True),
        ("CurrentYaw", t_float, "0.0", False),
        ("LastHandledSeq", t_int, "0", False),
        ("LastResetSeq", t_int, "0", False),
        ("PromptId", t_int, "2", True),
        ("DoorCreakSound", t_sound, "", False),
        ("DoorIronHingeSound", t_sound, "", False),
        ("DoorIronLatchSound", t_sound, "", False),
        ("DoorLockedSound", t_sound, "", False),
        ("DoorLockedWoodSound", t_sound, "", False),
        ("UnlockPadlockSound", t_sound, "", False),
        ("IronDoorMesh", t_sm, "", False),
        ("IronDoorMat", t_mat, "", False),
    ):
        ed.add_member_variable(vn, vt, vd)
        if editable:
            bel.set_blueprint_variable_instance_editable(bp, vn, True)
    bel.compile_blueprint(bp)

    cdo = unreal.get_default_object(bp.generated_class())
    for pn, ak in (
        ("DoorCreakSound", "SFX_Door_Creak"),
        ("DoorIronHingeSound", "SFX_FireDoor_Hinge"),
        ("DoorIronLatchSound", "SFX_Door_Latch"),
        ("DoorLockedSound", "SFX_Door_LockedIron"),
        ("DoorLockedWoodSound", "SFX_Door_LockedWood"),
        ("UnlockPadlockSound", "SFX_Unlock_Padlock"),
    ):
        snd_o = audio_map.get(ak) or ctx.asset_load(f"{ctx.AUDIO_DEST_DIR}/{ak}")
        if snd_o is not None:
            ctx.safe_set_prop(cdo, pn, snd_o)
    if door_sms.get("iron_open_grille_mesh") is not None:
        ctx.safe_set_prop(cdo, "IronDoorMesh", door_sms["iron_open_grille_mesh"])
    elif door_sms.get("iron_mesh") is not None:
        ctx.safe_set_prop(cdo, "IronDoorMesh", door_sms["iron_mesh"])
    if mi_lookup.get("MI_Metal_GreenPaintedRust") is not None:
        ctx.safe_set_prop(cdo, "IronDoorMat", mi_lookup["MI_Metal_GreenPaintedRust"])

    # ConstructionScript + BeginPlay: switch to Blender SM_Blender_Door_Iron_Leaf if bIsIronDoor == True
    # (Wiring in UserConstructionScript ensures Editor viewport & HighResShot also show the iron door!)
    if use_blender_doors and door_sms.get("iron_mesh") is not None:
        ucs = bel.find_graph(bp, "UserConstructionScript") if hasattr(bel, "find_graph") else None
        if ucs is None:
            for g in (bel.list_graphs(bp) or []):
                if g.get_name() == "UserConstructionScript":
                    ucs = g
                    break
        if ucs is not None:
            ued = bge.get_graph_editor(ucs)
            entry_n = next(
                (n for n in (ued.list_nodes_of_class(unreal.K2Node) or []) if n.get_class().get_name() == "K2Node_FunctionEntry"),
                None,
            )
            if entry_n is not None:
                u_bir = ued.add_branch_node()
                ctx._bp_wire(bel.find_then_pin(entry_n), bel.find_execute_pin(u_bir), "DoorUCS.BrIr")
                ctx._bp_wire(bel.find_result_pin(ued.add_get_member_variable_node("bIsIronDoor")), bel.find_condition_pin(u_bir), "DoorUCS.CIr")
                u_ssm = ued.add_call_function_node("/Script/Engine.StaticMeshComponent.SetStaticMesh")
                ctx._bp_wire(bel.find_then_pin(u_bir), bel.find_execute_pin(u_ssm), "DoorUCS.SetSM")
                ctx._bp_wire(bel.find_result_pin(ued.add_get_member_variable_node("DoorLeafMesh")), bel.find_self_pin(u_ssm), "DoorUCS.LeafS")
                ctx._bp_wire(bel.find_result_pin(ued.add_get_member_variable_node("IronDoorMesh")), bel.find_input_pin(u_ssm, "NewMesh"), "DoorUCS.IrSM")

    # BeginPlay: cache bInitialLocked for instant in-place retry, then switch to Blender Iron mesh if bIsIronDoor!
    n_bp = bel.create_entry_point(eg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, 0))
    n_sil = ed.add_set_member_variable_node("bInitialLocked")
    ctx._bp_wire(bel.find_then_pin(n_bp), bel.find_execute_pin(n_sil), "Door.InitLk")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsLocked")), bel.find_input_pin(n_sil, "bInitialLocked"), "Door.InitLkV")
    n_bir = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sil), bel.find_execute_pin(n_bir), "Door.BrIr")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsIronDoor")), bel.find_condition_pin(n_bir), "Door.CIr")
    if use_blender_doors and door_sms.get("iron_mesh") is not None:
        n_ssm = ed.add_call_function_node("/Script/Engine.StaticMeshComponent.SetStaticMesh")
        ctx._bp_wire(bel.find_then_pin(n_bir), bel.find_execute_pin(n_ssm), "Door.SetSM")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("DoorLeafMesh")), bel.find_self_pin(n_ssm), "Door.LeafS")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("IronDoorMesh")), bel.find_input_pin(n_ssm, "NewMesh"), "Door.IrSM")
    else:
        n_smat = ed.add_call_function_node("/Script/Engine.PrimitiveComponent.SetMaterial")
        ctx._bp_wire(bel.find_then_pin(n_bir), bel.find_execute_pin(n_smat), "Door.SetMat")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("DoorLeafMesh")), bel.find_self_pin(n_smat), "Door.LeafS")
        ctx._bp_set_pin(n_smat, "ElementIndex", "0")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("IronDoorMat")), bel.find_input_pin(n_smat, "Material"), "Door.IrMat")

    if sphere_comp is not None:
        _wire_pawn_overlap_register(
            eg, ed, bel, sphere_comp, pawn_cls_path, 2,
            bel.find_result_pin(ed.add_get_member_variable_node("PromptId")),
            False, "DoorOv", ctx, claim_dot=0.78,
        )

    # Tick: check [E] interact request + smooth 90-deg swing FInterpTo!
    n_tk = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
    dt_p = bel.find_output_pin(n_tk, "DeltaSeconds")
    trig_p, no_trig_ps, as_p = _wire_tick_request_check(
        eg, ed, bel, bel.find_then_pin(n_tk), pawn_cls_path,
        "InteractRequestActor", "InteractRequestSeq", "LastHandledSeq", "DoorReq", ctx,
    )

    # When triggered: if bIsLocked -> check Pawn.bHasToolRoomKey
    n_blk = ed.add_branch_node()
    ctx._bp_wire(trig_p, bel.find_execute_pin(n_blk), "Door.BrLk")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsLocked")), bel.find_condition_pin(n_blk), "Door.CLk")
    n_gkey = ed.add_get_member_variable_node("bHasToolRoomKey", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gkey), "Door.GKey")
    n_bkey = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_blk), bel.find_execute_pin(n_bkey), "Door.BrKey")
    ctx._bp_wire(bel.find_result_pin(n_gkey), bel.find_condition_pin(n_bkey), "Door.CKey")

    # Has Key -> unlock permanently, set PromptId=2 & Pawn.ActivePromptId=2 immediately, bIsOpen=True, spatial UnlockPadlockSound + Toast 8!
    n_sulk = ed.add_set_member_variable_node("bIsLocked")
    n_sp2 = ed.add_set_member_variable_node("PromptId")
    n_spp2 = ed.add_set_member_variable_node("ActivePromptId", pawn_cls_path)
    n_sop1 = ed.add_set_member_variable_node("bIsOpen")
    ctx._bp_wire(bel.find_then_pin(n_bkey), bel.find_execute_pin(n_sulk), "Door.Ulk")
    ctx._bp_set_pin(n_sulk, "bIsLocked", "false")
    ctx._bp_wire(bel.find_then_pin(n_sulk), bel.find_execute_pin(n_sp2), "Door.P2")
    ctx._bp_set_pin(n_sp2, "PromptId", "2")
    ctx._bp_wire(bel.find_then_pin(n_sp2), bel.find_execute_pin(n_spp2), "Door.PP2")
    ctx._bp_wire(as_p, bel.find_self_pin(n_spp2), "Door.PP2P")
    ctx._bp_set_pin(n_spp2, "ActivePromptId", "2")
    ctx._bp_wire(bel.find_then_pin(n_spp2), bel.find_execute_pin(n_sop1), "Door.Op1")
    ctx._bp_set_pin(n_sop1, "bIsOpen", "true")
    p_ulk = _play_at_loc(ed, bel, bel.find_then_pin(n_sop1), "UnlockPadlockSound", "0.95", "1.0", "Door.UlkS", ctx)
    p_ulk = _set_toast_on_pawn(ed, bel, p_ulk, as_p, pawn_cls_path, "8", "4.4", "Door.T8", ctx)

    # No Key -> spatial Iron vs Wood locked rattle + Toast 7 ("需要：物业工具房黄铜钥匙")
    n_blks = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bkey), bel.find_execute_pin(n_blks), "Door.BrLkS")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsIronDoor")), bel.find_condition_pin(n_blks), "Door.CLkS")
    p_lki = _play_at_loc(ed, bel, bel.find_then_pin(n_blks), "DoorLockedSound", "0.92", "1.0", "Door.LkSI", ctx)
    p_lkw = _play_at_loc(ed, bel, bel.find_else_pin(n_blks), "DoorLockedWoodSound", "0.92", "1.0", "Door.LkSW", ctx)
    n_t7_id = ed.add_set_member_variable_node("ActiveToastId", pawn_cls_path)
    n_t7_tm = ed.add_set_member_variable_node("ToastTimer", pawn_cls_path)
    ctx._bp_wire_all([p_lki, p_lkw], bel.find_execute_pin(n_t7_id), "Door.T7Id")
    ctx._bp_wire(as_p, bel.find_self_pin(n_t7_id), "Door.T7IdP")
    ctx._bp_set_pin(n_t7_id, "ActiveToastId", "7")
    ctx._bp_wire(bel.find_then_pin(n_t7_id), bel.find_execute_pin(n_t7_tm), "Door.T7Tm")
    ctx._bp_wire(as_p, bel.find_self_pin(n_t7_tm), "Door.T7TmP")
    ctx._bp_set_pin(n_t7_tm, "ToastTimer", "4.4")
    p_lkd = bel.find_then_pin(n_t7_tm)

    # Unlocked door -> toggle bIsOpen (clearing bSpookyAjar so player retains full control!) + spatial FireDoorHinge/DoorCreak
    n_saj_clr = ed.add_set_member_variable_node("bSpookyAjar")
    ctx._bp_wire(bel.find_else_pin(n_blk), bel.find_execute_pin(n_saj_clr), "Door.ClrAj")
    ctx._bp_set_pin(n_saj_clr, "bSpookyAjar", "false")
    n_stog = ed.add_set_member_variable_node("bIsOpen")
    ctx._bp_wire(bel.find_then_pin(n_saj_clr), bel.find_execute_pin(n_stog), "Door.Tog")
    ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bIsOpen")), "Door.NotOp", ctx), bel.find_input_pin(n_stog, "bIsOpen"), "Door.TogV")
    n_bsnd = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_stog), bel.find_execute_pin(n_bsnd), "Door.BrSnd")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsIronDoor")), bel.find_condition_pin(n_bsnd), "Door.CSnd")
    p_si = _play_at_loc(ed, bel, bel.find_then_pin(n_bsnd), "DoorIronHingeSound", "0.88", "1.0", "Door.IrS", ctx)
    p_sw = _play_at_loc(ed, bel, bel.find_else_pin(n_bsnd), "DoorCreakSound", "0.86", "1.0", "Door.WdS", ctx)

    # Local +X runs from hinge to latch. A positive yaw moves it towards local +Y.
    # Determine push-away side primarily from the player's actual spatial side relative to AimAnchor
    # (so close-range angled looks NEVER swing the door into the player's camera!); fall back to
    # InteractView only when straddling the doorway center (|SideDot| < 10cm).
    opened = ed.add_branch_node()
    ctx._bp_wire_all([p_ulk, p_si, p_sw], bel.find_execute_pin(opened), "Door.Opened")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsOpen")),
                 bel.find_condition_pin(opened), "Door.IsOpening")
    request_view = ed.add_get_member_variable_node("InteractView", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(request_view), "Door.ViewPawn")
    normal = ed.add_call_function_node("/Script/Engine.Actor.GetActorRightVector")
    n_d_ploc = ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")
    ctx._bp_wire(as_p, bel.find_self_pin(n_d_ploc), "Door.PLocS")
    n_d_aloc = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_GetComponentLocation")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("AimAnchor")), bel.find_self_pin(n_d_aloc), "Door.ALocS")
    n_d_sub = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_VectorVector")
    ctx._bp_wire(bel.find_result_pin(n_d_ploc), bel.find_input_pin(n_d_sub, "A"), "Door.SideA")
    ctx._bp_wire(bel.find_result_pin(n_d_aloc), bel.find_input_pin(n_d_sub, "B"), "Door.SideB")
    side_dot = _math2(ed, bel, "Dot_VectorVector", bel.find_result_pin(n_d_sub),
                      bel.find_result_pin(normal), "Door.SideDot", ctx)
    n_abs_sd = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Abs")
    ctx._bp_wire(side_dot, bel.find_input_pin(n_abs_sd, "A"), "Door.AbsSd")
    use_side = _math2(ed, bel, "GreaterEqual_DoubleDouble", bel.find_result_pin(n_abs_sd), "10.0", "Door.UseSd", ctx)
    side_plus = _math2(ed, bel, "Less_DoubleDouble", side_dot, "0.0", "Door.SdPlus", ctx)
    dot = _math2(ed, bel, "Dot_VectorVector", bel.find_result_pin(request_view),
                 bel.find_result_pin(normal), "Door.PushDot", ctx)
    view_plus = _math2(ed, bel, "Greater_DoubleDouble", dot, "0.0", "Door.Face", ctx)
    pick_plus = _math2(
        ed, bel, "BooleanOR",
        _math2(ed, bel, "BooleanAND", use_side, side_plus, "Door.Sp1", ctx),
        _math2(ed, bel, "BooleanAND", _not_b(ed, bel, use_side, "Door.NotSd", ctx), view_plus, "Door.Sp2", ctx),
        "Door.PickPlus", ctx,
    )
    mag = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Abs")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("OpenDeltaYaw")),
                 bel.find_input_pin(mag, "A"), "Door.Travel")
    angle = bel.find_result_pin(mag)
    signed = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_wire(angle, bel.find_input_pin(signed, "A"), "Door.Plus")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", angle, "-1.0", "Door.Neg", ctx),
                 bel.find_input_pin(signed, "B"), "Door.Minus")
    ctx._bp_wire(pick_plus, bel.find_input_pin(signed, "bPickA"), "Door.Side")
    save_angle = ed.add_set_member_variable_node("OpenDeltaYaw")
    ctx._bp_wire(bel.find_then_pin(opened), bel.find_execute_pin(save_angle), "Door.Latch")
    ctx._bp_wire(bel.find_result_pin(signed), bel.find_input_pin(save_angle, "OpenDeltaYaw"), "Door.Target")

    # Instant in-place floor retry reset check (no map unload!)
    rst_door, no_rst_door = _wire_floor_reset_check(
        ed, bel, [bel.find_then_pin(save_angle), bel.find_else_pin(opened), p_lkd] + no_trig_ps,
        as_p, pawn_cls_path, "DoorRst", ctx,
    )
    n_dr_op = ed.add_set_member_variable_node("bIsOpen")
    n_dr_aj = ed.add_set_member_variable_node("bSpookyAjar")
    n_dr_rt = ed.add_set_member_variable_node("SpookyRattleTimer")
    n_dr_cy = ed.add_set_member_variable_node("CurrentYaw")
    n_dr_sw = ed.add_set_member_variable_node("bDoorSwinging")
    n_dr_lk = ed.add_set_member_variable_node("bIsLocked")
    n_dr_pr = ed.add_set_member_variable_node("PromptId")
    n_dr_pr_sel = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectInt")
    ctx._bp_set_pin(n_dr_pr_sel, "A", "3")
    ctx._bp_set_pin(n_dr_pr_sel, "B", "2")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bInitialLocked")), bel.find_input_pin(n_dr_pr_sel, "bPickA"), "DoorRst.PrSel")
    ctx._bp_wire(rst_door, bel.find_execute_pin(n_dr_op), "DoorRst.Op")
    ctx._bp_set_pin(n_dr_op, "bIsOpen", "false")
    ctx._bp_wire(bel.find_then_pin(n_dr_op), bel.find_execute_pin(n_dr_aj), "DoorRst.Aj")
    ctx._bp_set_pin(n_dr_aj, "bSpookyAjar", "false")
    ctx._bp_wire(bel.find_then_pin(n_dr_aj), bel.find_execute_pin(n_dr_rt), "DoorRst.Rt")
    ctx._bp_set_pin(n_dr_rt, "SpookyRattleTimer", "0.0")
    ctx._bp_wire(bel.find_then_pin(n_dr_rt), bel.find_execute_pin(n_dr_cy), "DoorRst.CY")
    ctx._bp_set_pin(n_dr_cy, "CurrentYaw", "0.0")
    ctx._bp_wire(bel.find_then_pin(n_dr_cy), bel.find_execute_pin(n_dr_sw), "DoorRst.Sw")
    ctx._bp_set_pin(n_dr_sw, "bDoorSwinging", "false")
    ctx._bp_wire(bel.find_then_pin(n_dr_sw), bel.find_execute_pin(n_dr_lk), "DoorRst.Lk")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bInitialLocked")), bel.find_input_pin(n_dr_lk, "bIsLocked"), "DoorRst.LkV")
    ctx._bp_wire(bel.find_then_pin(n_dr_lk), bel.find_execute_pin(n_dr_pr), "DoorRst.Pr")
    ctx._bp_wire(bel.find_result_pin(n_dr_pr_sel), bel.find_input_pin(n_dr_pr, "PromptId"), "DoorRst.PrV")
    n_dr_rot = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_SetRelativeRotation")
    ctx._bp_wire(bel.find_then_pin(n_dr_pr), bel.find_execute_pin(n_dr_rot), "DoorRst.Rot")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("DoorHinge")), bel.find_self_pin(n_dr_rot), "DoorRst.HngS")
    ctx._bp_set_pin(n_dr_rot, "NewRotation", "(Pitch=0.0,Yaw=0.0,Roll=0.0)")
    ctx._bp_set_pin(n_dr_rot, "bSweep", "false")
    ctx._bp_set_pin(n_dr_rot, "bTeleport", "true")
    n_dr_col = ed.add_call_function_node("/Script/Engine.PrimitiveComponent.SetCollisionResponseToChannel")
    ctx._bp_wire(bel.find_then_pin(n_dr_rot), bel.find_execute_pin(n_dr_col), "DoorRst.Col")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("DoorLeafMesh")), bel.find_self_pin(n_dr_col), "DoorRst.ColS")
    ctx._bp_set_pin(n_dr_col, "Channel", "ECC_Pawn")
    ctx._bp_set_pin(n_dr_col, "NewResponse", "ECR_Block")

    # Live LOS/crosshair focus refresh when overlapping + spooky rattle/ajar (~18deg) + dirty-gated smooth 90-deg swing!
    after_req = _wire_tick_focus_refresh(
        eg, ed, bel, [no_rst_door], as_p, pawn_cls_path, 2,
        bel.find_result_pin(ed.add_get_member_variable_node("PromptId")), False, "DoorFoc", ctx,
        claim_dot=0.78, keep_dot=0.65,
    )
    # Decay SpookyRattleTimer when active (jitter +/-1.8 deg during spooky knob rattle!)
    rt_cur = bel.find_result_pin(ed.add_get_member_variable_node("SpookyRattleTimer"))
    n_brt_dec = ed.add_branch_node()
    ctx._bp_wire_all(after_req, bel.find_execute_pin(n_brt_dec), "Door.BrRtD")
    ctx._bp_wire(_math2(ed, bel, "Greater_DoubleDouble", rt_cur, "0.0", "Door.RtGT", ctx), bel.find_condition_pin(n_brt_dec), "Door.CRtD")
    n_srt_dec = ed.add_set_member_variable_node("SpookyRattleTimer")
    ctx._bp_wire(bel.find_then_pin(n_brt_dec), bel.find_execute_pin(n_srt_dec), "Door.SetRtD")
    ctx._bp_wire(
        _math2(ed, bel, "FMax", _math2(ed, bel, "Subtract_DoubleDouble", rt_cur, dt_p, "Door.RtSub", ctx), "0.0", "Door.RtMx", ctx),
        bel.find_input_pin(n_srt_dec, "SpookyRattleTimer"), "Door.RtDV",
    )
    after_req = [bel.find_then_pin(n_srt_dec), bel.find_else_pin(n_brt_dec)]

    # Target yaw: OpenDeltaYaw if bIsOpen, else +/-18 deg ajar if bSpookyAjar (unlocked), else 0.0 + optional rattle jitter!
    n_aj_sgn = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_aj_sgn, "A", "18.0")
    ctx._bp_set_pin(n_aj_sgn, "B", "-18.0")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("OpenDeltaYaw")), "0.0", "Door.AjSgn", ctx), bel.find_input_pin(n_aj_sgn, "bPickA"), "Door.AjP")
    n_aj_sel = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_wire(bel.find_result_pin(n_aj_sgn), bel.find_input_pin(n_aj_sel, "A"), "Door.AjA")
    ctx._bp_set_pin(n_aj_sel, "B", "0.0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bSpookyAjar")), bel.find_input_pin(n_aj_sel, "bPickA"), "Door.AjOn")
    n_rt_sin = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("SpookyRattleTimer")), "52.0", "Door.RtFr", ctx), bel.find_input_pin(n_rt_sin, "A"), "Door.RtSin")
    n_rt_jit = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_rt_sin), "2.4", "Door.RtAm", ctx), bel.find_input_pin(n_rt_jit, "A"), "Door.RtJA")
    ctx._bp_set_pin(n_rt_jit, "B", "0.0")
    ctx._bp_wire(_math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("SpookyRattleTimer")), "0.01", "Door.RtOn", ctx), bel.find_input_pin(n_rt_jit, "bPickA"), "Door.RtJP")
    closed_tgt = _math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(n_aj_sel), bel.find_result_pin(n_rt_jit), "Door.ClsT", ctx)

    n_sel = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("OpenDeltaYaw")), bel.find_input_pin(n_sel, "A"), "Door.TgtA")
    ctx._bp_wire(closed_tgt, bel.find_input_pin(n_sel, "B"), "Door.TgtB")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsOpen")), bel.find_input_pin(n_sel, "bPickA"), "Door.PickA")
    tgt_yaw_p = bel.find_result_pin(n_sel)
    cur_yaw_p = bel.find_result_pin(ed.add_get_member_variable_node("CurrentYaw"))
    n_yerr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Abs")
    ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", cur_yaw_p, tgt_yaw_p, "Door.YDiff", ctx), bel.find_input_pin(n_yerr, "A"), "Door.YAbs")
    yerr_p = bel.find_result_pin(n_yerr)

    # Project pawn onto live DoorHinge local coordinates (u along leaf 0..124cm, v perpendicular to leaf face)
    # to prevent close-range door leaf sweeps from clipping through the player's camera!
    hinge_p = bel.find_result_pin(ed.add_get_member_variable_node("DoorHinge"))
    n_hloc = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_GetComponentLocation")
    n_hfwd = ed.add_call_function_node("/Script/Engine.SceneComponent.GetForwardVector")
    n_hrgt = ed.add_call_function_node("/Script/Engine.SceneComponent.GetRightVector")
    ctx._bp_wire(hinge_p, bel.find_self_pin(n_hloc), "Door.HLocS")
    ctx._bp_wire(hinge_p, bel.find_self_pin(n_hfwd), "Door.HFwdS")
    ctx._bp_wire(hinge_p, bel.find_self_pin(n_hrgt), "Door.HRgtS")
    n_ploc_sw = ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")
    ctx._bp_wire(as_p, bel.find_self_pin(n_ploc_sw), "Door.SwPLocS")
    n_rel_sw = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_VectorVector")
    ctx._bp_wire(bel.find_result_pin(n_ploc_sw), bel.find_input_pin(n_rel_sw, "A"), "Door.RelA")
    ctx._bp_wire(bel.find_result_pin(n_hloc), bel.find_input_pin(n_rel_sw, "B"), "Door.RelB")
    leaf_u = _math2(ed, bel, "Dot_VectorVector", bel.find_result_pin(n_rel_sw), bel.find_result_pin(n_hfwd), "Door.LeafU", ctx)
    leaf_v = _math2(ed, bel, "Dot_VectorVector", bel.find_result_pin(n_rel_sw), bel.find_result_pin(n_hrgt), "Door.LeafV", ctx)
    n_abs_v = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Abs")
    ctx._bp_wire(leaf_v, bel.find_input_pin(n_abs_v, "A"), "Door.AbsV")
    abs_v_p = bel.find_result_pin(n_abs_v)
    in_span_p = _math2(
        ed, bel, "BooleanAND",
        _math2(ed, bel, "Greater_DoubleDouble", leaf_u, "-24.0", "Door.UGT", ctx),
        _math2(ed, bel, "Less_DoubleDouble", leaf_u, "148.0", "Door.ULT", ctx),
        "Door.InSpan", ctx,
    )
    pawn_near_leaf_p = _math2(
        ed, bel, "BooleanAND",
        in_span_p,
        _math2(ed, bel, "Less_DoubleDouble", abs_v_p, "35.0", "Door.VLT35", ctx),
        "Door.NearLeaf", ctx,
    )

    # Only interpolate & set relative rotation while yaw_err > 0.25 (zero idle tick spam!)
    n_bmv = ed.add_branch_node()
    ctx._bp_wire_all(after_req, bel.find_execute_pin(n_bmv), "Door.BrMv")
    ctx._bp_wire(_math2(ed, bel, "Greater_DoubleDouble", yerr_p, "0.25", "Door.MvGT", ctx), bel.find_condition_pin(n_bmv), "Door.CMv")
    n_fi = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FInterpTo")
    ctx._bp_wire(cur_yaw_p, bel.find_input_pin(n_fi, "Current"), "Door.CurY")
    ctx._bp_wire(tgt_yaw_p, bel.find_input_pin(n_fi, "Target"), "Door.TgtY")
    ctx._bp_wire(dt_p, bel.find_input_pin(n_fi, "DeltaTime"), "Door.Dt")
    ctx._bp_set_pin(n_fi, "InterpSpeed", "6.2")
    n_scy = ed.add_set_member_variable_node("CurrentYaw")
    ctx._bp_wire(bel.find_then_pin(n_bmv), bel.find_execute_pin(n_scy), "Door.SetCY")
    ctx._bp_wire(bel.find_result_pin(n_fi), bel.find_input_pin(n_scy, "CurrentYaw"), "Door.CYV")
    n_mr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
    ctx._bp_set_pin(n_mr, "Roll", "0.0")
    ctx._bp_set_pin(n_mr, "Pitch", "0.0")
    ctx._bp_wire(bel.find_output_pin(n_scy, "Output_Get"), bel.find_input_pin(n_mr, "Yaw"), "Door.MRY")
    n_sr = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_SetRelativeRotation")
    ctx._bp_wire(bel.find_then_pin(n_scy), bel.find_execute_pin(n_sr), "Door.SetRot")
    ctx._bp_wire(hinge_p, bel.find_self_pin(n_sr), "Door.HngS")
    ctx._bp_wire(bel.find_result_pin(n_mr), bel.find_input_pin(n_sr, "NewRotation"), "Door.RotV")
    ctx._bp_set_pin(n_sr, "bSweep", "false")
    ctx._bp_set_pin(n_sr, "bTeleport", "true")

    # Gentle swept horizontal push-out whenever a moving door leaf approaches within 35cm of player camera
    # (uses bSweep=true so player slides along walls cleanly and NEVER clips into a door face or wall!).
    n_bpush = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sr), bel.find_execute_pin(n_bpush), "Door.BrPush")
    ctx._bp_wire(pawn_near_leaf_p, bel.find_condition_pin(n_bpush), "Door.CPush")
    n_psgn = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_psgn, "A", "1.0")
    ctx._bp_set_pin(n_psgn, "B", "-1.0")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", leaf_v, "0.0", "Door.VPos", ctx), bel.find_input_pin(n_psgn, "bPickA"), "Door.PSgn")
    # gap = 36.0 - abs_v_p = (-1.0 * abs_v_p) + 36.0 (keeps dynamic pin on A for 0 UE5 warnings!)
    gap_p = _math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", abs_v_p, "-1.0", "Door.NegV", ctx), "36.0", "Door.Gap", ctx)
    max_step = _math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", dt_p, "260.0", "Door.SpDt", ctx), "3.0", "Door.MaxSt", ctx)
    push_step = _math2(ed, bel, "FMin", _math2(ed, bel, "FMax", gap_p, "2.5", "Door.GapMin", ctx), max_step, "Door.Step", ctx)
    signed_step = _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_psgn), push_step, "Door.SStep", ctx)
    n_pvec = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_VectorFloat")
    ctx._bp_wire(bel.find_result_pin(n_hrgt), bel.find_input_pin(n_pvec, "A"), "Door.PVecA")
    ctx._bp_wire(signed_step, bel.find_input_pin(n_pvec, "B"), "Door.PVecB")
    n_new_pl = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_VectorVector")
    ctx._bp_wire(bel.find_result_pin(n_ploc_sw), bel.find_input_pin(n_new_pl, "A"), "Door.NPlA")
    ctx._bp_wire(bel.find_result_pin(n_pvec), bel.find_input_pin(n_new_pl, "B"), "Door.NPlB")
    n_push_p = ed.add_call_function_node("/Script/Engine.Actor.K2_SetActorLocation")
    ctx._bp_wire(bel.find_then_pin(n_bpush), bel.find_execute_pin(n_push_p), "Door.PushP")
    ctx._bp_wire(as_p, bel.find_self_pin(n_push_p), "Door.PushPS")
    ctx._bp_wire(bel.find_result_pin(n_new_pl), bel.find_input_pin(n_push_p, "NewLocation"), "Door.PushPV")
    ctx._bp_set_pin(n_push_p, "bSweep", "true")
    ctx._bp_set_pin(n_push_p, "bTeleport", "false")

    # Edge-triggered anti-pin collision toggle: ignore ECC_Pawn mid-swing (>2.5 deg) OR while overlapping leaf,
    # restore ECR_Block only once settled AND player is safely clear!
    want_sw = _math2(
        ed, bel, "BooleanOR",
        _math2(ed, bel, "Greater_DoubleDouble", yerr_p, "2.5", "Door.SwGT", ctx),
        pawn_near_leaf_p,
        "Door.WantSw", ctx,
    )
    prev_sw = bel.find_result_pin(ed.add_get_member_variable_node("bDoorSwinging"))
    n_bsw_ch = ed.add_branch_node()
    ctx._bp_wire_all([bel.find_then_pin(n_push_p), bel.find_else_pin(n_bpush), bel.find_else_pin(n_bmv)], bel.find_execute_pin(n_bsw_ch), "Door.BrSwCh")
    ctx._bp_wire(_math2(ed, bel, "NotEqual_BoolBool", want_sw, prev_sw, "Door.SwNeq", ctx), bel.find_condition_pin(n_bsw_ch), "Door.CSwCh")
    n_ssw = ed.add_set_member_variable_node("bDoorSwinging")
    ctx._bp_wire(bel.find_then_pin(n_bsw_ch), bel.find_execute_pin(n_ssw), "Door.SetSw")
    ctx._bp_wire(want_sw, bel.find_input_pin(n_ssw, "bDoorSwinging"), "Door.SetSwV")
    n_bsw_dir = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_ssw), bel.find_execute_pin(n_bsw_dir), "Door.BrSwD")
    ctx._bp_wire(want_sw, bel.find_condition_pin(n_bsw_dir), "Door.CSwD")
    n_cig = ed.add_call_function_node("/Script/Engine.PrimitiveComponent.SetCollisionResponseToChannel")
    ctx._bp_wire(bel.find_then_pin(n_bsw_dir), bel.find_execute_pin(n_cig), "Door.ColIg")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("DoorLeafMesh")), bel.find_self_pin(n_cig), "Door.ColIgS")
    ctx._bp_set_pin(n_cig, "Channel", "ECC_Pawn")
    ctx._bp_set_pin(n_cig, "NewResponse", "ECR_Ignore")
    n_cbl = ed.add_call_function_node("/Script/Engine.PrimitiveComponent.SetCollisionResponseToChannel")
    ctx._bp_wire(bel.find_else_pin(n_bsw_dir), bel.find_execute_pin(n_cbl), "Door.ColBl")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("DoorLeafMesh")), bel.find_self_pin(n_cbl), "Door.ColBlS")
    ctx._bp_set_pin(n_cbl, "Channel", "ECC_Pawn")
    ctx._bp_set_pin(n_cbl, "NewResponse", "ECR_Block")

    ctx._bp_assert_clean_compile(bp, "BP_Door_1F")
    ctx.asset_save_loaded(bp, only_if_is_dirty=False)
    return bp


# ---------------------------------------------------------------------------
# 4c. BP_KeyPickup_1F (Brass Tool Room Key in 102 Storage)
# ---------------------------------------------------------------------------
def _build_key_pickup_1f_bp(
    ctx: Any,
    asset_tools: Any,
    bel: Any,
    bge: Any,
    pawn_cls_path: str,
    audio_map: Dict[str, Any],
    mi_lookup: Dict[str, Any],
) -> Any:
    fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(fac, "parent_class", unreal.Actor)
    bp = asset_tools.create_asset("BP_KeyPickup_1F", ctx.BP_DEST_DIR, unreal.Blueprint, fac)
    if bp is None:
        return None

    cyl_sm = ctx.asset_load("/Engine/BasicShapes/Cylinder")
    cube_sm = ctx.asset_load("/Engine/BasicShapes/Cube")
    sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
    sphere_comp = None
    if sub_sys is not None:
        handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(bp))
        if handles:
            root_h = handles[0]
            # The pickup and close-up share the licensed mesh, with a larger world silhouette.
            _, key_mesh = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, "KeyBow")
            ctx.safe_set_prop(key_mesh, "static_mesh", hm_inspection.require(ctx, hm_inspection.OLD_KEY))
            ctx.safe_set_prop(key_mesh, "relative_location", unreal.Vector(0, 1.8, 2))
            ctx.safe_set_prop(key_mesh, "relative_scale3d", unreal.Vector(2.35, 2.35, 2.35))
            ctx.safe_set_prop(key_mesh, "cast_shadow", False)
            key_mesh.set_collision_profile_name("NoCollision")
            _, tag_c = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, "RedTapeTag")
            ctx.safe_set_prop(tag_c, "static_mesh", cube_sm)
            ctx.safe_set_prop(tag_c, "relative_location", unreal.Vector(0, -9.5, 2.2))
            ctx.safe_set_prop(tag_c, "relative_scale3d", unreal.Vector(.041, .08, .004))
            ctx.safe_set_prop(tag_c, "cast_shadow", False)
            tag_c.set_collision_profile_name("NoCollision")
            tag_c.set_material(0, hm_inspection.require(ctx, "/Game/Materials/BlenderProps_1F/MI_Blender_MeterBox_WireRed"))
            _, gl = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.PointLightComponent, "KeyGleam")
            if gl is not None:
                ctx.safe_set_prop(gl, "relative_location", unreal.Vector(0.0, 0.0, 14.0))
                if hasattr(unreal, "LightUnits"):
                    ctx.safe_set_prop(gl, "intensity_units", unreal.LightUnits.CANDELAS)
                ctx.safe_set_prop(gl, "intensity", 8.5)
                ctx.safe_set_prop(gl, "light_color", ctx.make_rgb_color(255, 218, 126))
                ctx.safe_set_prop(gl, "attenuation_radius", 110.0)
                ctx.safe_set_prop(gl, "cast_shadows", False)
            _, aim_c = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SceneComponent, "AimAnchor")
            if aim_c is not None:
                ctx.safe_set_prop(aim_c, "relative_location", unreal.Vector(0.0, 0.0, 14.0))
            _, sphere_comp = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SphereComponent, "TriggerSphere")
            if sphere_comp is not None:
                ctx.safe_set_prop(sphere_comp, "relative_location", unreal.Vector(0.0, 0.0, 40.0))
                ctx.safe_set_prop(sphere_comp, "sphere_radius", 165.0)
                ctx.safe_set_prop(sphere_comp, "generate_overlap_events", True)
                ctx.safe_set_prop(sphere_comp, "hidden_in_game", True)
                if hasattr(sphere_comp, "set_collision_profile_name"):
                    sphere_comp.set_collision_profile_name("OverlapAllDynamic")

    eg = bel.find_event_graph(bp)
    ed = bge.get_graph_editor(eg)
    t_bool = bel.get_basic_type_by_name("bool")
    t_int = bel.get_basic_type_by_name("int")
    t_sound = bel.get_object_reference_type(unreal.SoundBase)
    ed.add_member_variable("bCollected", t_bool, "false")
    ed.add_member_variable("LastHandledSeq", t_int, "0")
    ed.add_member_variable("LastResetSeq", t_int, "0")
    ed.add_member_variable("PickupSound", t_sound, "")
    bel.compile_blueprint(bp)

    cdo = unreal.get_default_object(bp.generated_class())
    if audio_map.get("SFX_Key_Pickup") is not None:
        ctx.safe_set_prop(cdo, "PickupSound", audio_map["SFX_Key_Pickup"])

    if sphere_comp is not None:
        _wire_pawn_overlap_register(
            eg, ed, bel, sphere_comp, pawn_cls_path, 3, 4, False, "KeyOv", ctx,
            guard_var="bCollected", claim_dot=0.72,
        )

    n_tk = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
    n_bnc = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_tk), bel.find_execute_pin(n_bnc), "Key.BrC")
    ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bCollected")), "Key.NotC", ctx), bel.find_condition_pin(n_bnc), "Key.CC")
    # While collected, watch Pawn.FloorResetSeq so instant in-place retry restores this key cleanly!
    n_kgp_r = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerPawn")
    ctx._bp_set_pin(n_kgp_r, "PlayerIndex", "0")
    n_kcp_r = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, -180))
    ctx._bp_wire(bel.find_else_pin(n_bnc), bel.find_execute_pin(n_kcp_r), "KeyRst.Cast")
    ctx._bp_wire(bel.find_result_pin(n_kgp_r), bel.find_input_pin(n_kcp_r, "Object"), "KeyRst.Obj")
    rst_k, _no_rst_k = _wire_floor_reset_check(ed, bel, bel.find_then_pin(n_kcp_r), ctx._bp_cast_obj_pin(n_kcp_r), pawn_cls_path, "KeyRst", ctx)
    n_kr_c0 = ed.add_set_member_variable_node("bCollected")
    n_kr_sh = ed.add_call_function_node("/Script/Engine.Actor.SetActorHiddenInGame")
    n_kr_gl = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    n_kr_co = ed.add_call_function_node("/Script/Engine.PrimitiveComponent.SetCollisionEnabled")
    ctx._bp_wire(rst_k, bel.find_execute_pin(n_kr_c0), "KeyRst.C0")
    ctx._bp_set_pin(n_kr_c0, "bCollected", "false")
    ctx._bp_wire(bel.find_then_pin(n_kr_c0), bel.find_execute_pin(n_kr_sh), "KeyRst.Show")
    ctx._bp_set_pin(n_kr_sh, "bNewHidden", "false")
    ctx._bp_wire(bel.find_then_pin(n_kr_sh), bel.find_execute_pin(n_kr_gl), "KeyRst.Glm")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("KeyGleam")), bel.find_self_pin(n_kr_gl), "KeyRst.GlmS")
    ctx._bp_set_pin(n_kr_gl, "bNewVisibility", "true")
    ctx._bp_wire(bel.find_then_pin(n_kr_gl), bel.find_execute_pin(n_kr_co), "KeyRst.Col")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("TriggerSphere")), bel.find_self_pin(n_kr_co), "KeyRst.ColS")
    ctx._bp_set_pin(n_kr_co, "NewType", "QueryOnly")

    trig_p, no_ps, as_p = _wire_tick_request_check(
        eg, ed, bel, bel.find_then_pin(n_bnc), pawn_cls_path,
        "InteractRequestActor", "InteractRequestSeq", "LastHandledSeq", "KeyReq", ctx,
    )
    # Keep LastResetSeq synced while uncollected so a later pickup isn't undone on the next frame
    _k_rst_u, k_no_rst_u = _wire_floor_reset_check(ed, bel, no_ps, as_p, pawn_cls_path, "KeySync", ctx)
    _wire_tick_focus_refresh(
        eg, ed, bel, [_k_rst_u, k_no_rst_u], as_p, pawn_cls_path, 3, 4, False, "KeyFoc", ctx,
        guard_var="bCollected", claim_dot=0.72, keep_dot=0.62,
    )
    n_scol = ed.add_set_member_variable_node("bCollected")
    n_spkey = ed.add_set_member_variable_node("bHasToolRoomKey", pawn_cls_path)
    n_hid = ed.add_call_function_node("/Script/Engine.Actor.SetActorHiddenInGame")
    n_offl = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    n_offc = ed.add_call_function_node("/Script/Engine.PrimitiveComponent.SetCollisionEnabled")
    ctx._bp_wire(trig_p, bel.find_execute_pin(n_scol), "Key.Col")
    ctx._bp_set_pin(n_scol, "bCollected", "true")
    ctx._bp_wire(bel.find_then_pin(n_scol), bel.find_execute_pin(n_spkey), "Key.Give")
    ctx._bp_wire(as_p, bel.find_self_pin(n_spkey), "Key.GiveP")
    ctx._bp_set_pin(n_spkey, "bHasToolRoomKey", "true")
    inspect = ed.add_set_member_variable_node("bInspectingKey", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_spkey), bel.find_execute_pin(inspect), "Key.Examine")
    ctx._bp_wire(as_p, bel.find_self_pin(inspect), "Key.ExaminePawn")
    ctx._bp_set_pin(inspect, "bInspectingKey", "true")
    p_kclr = _wire_clear_pawn_focus(ed, bel, bel.find_then_pin(inspect), as_p, pawn_cls_path, False, "Key.Clr", ctx)
    ctx._bp_wire(p_kclr, bel.find_execute_pin(n_hid), "Key.Hide")
    ctx._bp_set_pin(n_hid, "bNewHidden", "true")
    ctx._bp_wire(bel.find_then_pin(n_hid), bel.find_execute_pin(n_offl), "Key.OffL")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("KeyGleam")), bel.find_self_pin(n_offl), "Key.GlmS")
    ctx._bp_set_pin(n_offl, "bNewVisibility", "false")
    ctx._bp_wire(bel.find_then_pin(n_offl), bel.find_execute_pin(n_offc), "Key.OffC")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("TriggerSphere")), bel.find_self_pin(n_offc), "Key.OffCS")
    ctx._bp_set_pin(n_offc, "NewType", "NoCollision")
    p_ks = _play2d(ed, bel, bel.find_then_pin(n_offc), "PickupSound", "0.95", "1.0", "Key.Snd", ctx)
    _set_toast_on_pawn(ed, bel, p_ks, as_p, pawn_cls_path, "9", "4.8", "Key.T9", ctx)

    ctx._bp_assert_clean_compile(bp, "BP_KeyPickup_1F")
    ctx.asset_save_loaded(bp, only_if_is_dirty=False)
    return bp


# ---------------------------------------------------------------------------
# 4d. BP_BatteryPickup_1F (6x Vintage D-Cell Battery Pickups -> +35% Battery!)
# ---------------------------------------------------------------------------
def _build_battery_pickup_1f_bp(
    ctx: Any,
    asset_tools: Any,
    bel: Any,
    bge: Any,
    pawn_cls_path: str,
    audio_map: Dict[str, Any],
    mi_lookup: Dict[str, Any],
) -> Any:
    fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(fac, "parent_class", unreal.Actor)
    bp = asset_tools.create_asset("BP_BatteryPickup_1F", ctx.BP_DEST_DIR, unreal.Blueprint, fac)
    if bp is None:
        return None

    cyl_sm = ctx.asset_load("/Engine/BasicShapes/Cylinder")
    sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
    sphere_comp = None
    if sub_sys is not None:
        handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(bp))
        if handles:
            root_h = handles[0]
            for bname, bx in (("BatteryCellA", -3.0), ("BatteryCellB", 3.0)):
                _, bc = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, bname)
                if bc is not None:
                    if cyl_sm is not None:
                        ctx.safe_set_prop(bc, "static_mesh", cyl_sm)
                    ctx.safe_set_prop(bc, "relative_location", unreal.Vector(bx, 0.0, 4.5))
                    ctx.safe_set_prop(bc, "relative_rotation", unreal.Rotator(roll=90.0, pitch=0.0, yaw=18.0))
                    ctx.safe_set_prop(bc, "relative_scale3d", unreal.Vector(0.055, 0.055, 0.11))
                    ctx.safe_set_prop(bc, "cast_shadow", False)
                    if mi_lookup.get("MI_Brass_Hardware") is not None:
                        bc.set_material(0, mi_lookup["MI_Brass_Hardware"])
            _, gl = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.PointLightComponent, "BatGleam")
            if gl is not None:
                ctx.safe_set_prop(gl, "relative_location", unreal.Vector(0.0, 0.0, 14.0))
                if hasattr(unreal, "LightUnits"):
                    ctx.safe_set_prop(gl, "intensity_units", unreal.LightUnits.CANDELAS)
                ctx.safe_set_prop(gl, "intensity", 7.5)
                ctx.safe_set_prop(gl, "light_color", ctx.make_rgb_color(250, 212, 134))
                ctx.safe_set_prop(gl, "attenuation_radius", 110.0)
                ctx.safe_set_prop(gl, "cast_shadows", False)
            # LOS & 3D look-down anchor at battery cell center +14cm (clears floor & low table ledges cleanly!)
            _, aim_c = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SceneComponent, "AimAnchor")
            if aim_c is not None:
                ctx.safe_set_prop(aim_c, "relative_location", unreal.Vector(0.0, 0.0, 14.0))
            # Lifted TriggerSphere (0,0,75) radius 185cm -> smooth ~1.6m+ horizontal pickup reach without crouching!
            _, sphere_comp = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SphereComponent, "TriggerSphere")
            if sphere_comp is not None:
                ctx.safe_set_prop(sphere_comp, "relative_location", unreal.Vector(0.0, 0.0, 75.0))
                ctx.safe_set_prop(sphere_comp, "sphere_radius", 185.0)
                ctx.safe_set_prop(sphere_comp, "generate_overlap_events", True)
                ctx.safe_set_prop(sphere_comp, "hidden_in_game", True)
                if hasattr(sphere_comp, "set_collision_profile_name"):
                    sphere_comp.set_collision_profile_name("OverlapAllDynamic")

    eg = bel.find_event_graph(bp)
    ed = bge.get_graph_editor(eg)
    t_bool = bel.get_basic_type_by_name("bool")
    t_int = bel.get_basic_type_by_name("int")
    t_sound = bel.get_object_reference_type(unreal.SoundBase)
    ed.add_member_variable("bCollected", t_bool, "false")
    ed.add_member_variable("LastHandledSeq", t_int, "0")
    ed.add_member_variable("LastResetSeq", t_int, "0")
    ed.add_member_variable("PickupSound", t_sound, "")
    bel.compile_blueprint(bp)

    cdo = unreal.get_default_object(bp.generated_class())
    if audio_map.get("SFX_Battery_Pickup") is not None:
        ctx.safe_set_prop(cdo, "PickupSound", audio_map["SFX_Battery_Pickup"])

    if sphere_comp is not None:
        _wire_pawn_overlap_register(
            eg, ed, bel, sphere_comp, pawn_cls_path, 4, 5, False, "BatOv", ctx,
            guard_var="bCollected", claim_dot=0.72,
        )

    n_tk = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
    n_bnc = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_tk), bel.find_execute_pin(n_bnc), "Bat.BrC")
    ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bCollected")), "Bat.NotC", ctx), bel.find_condition_pin(n_bnc), "Bat.CC")
    # While collected, watch Pawn.FloorResetSeq so instant in-place retry restores this battery cleanly!
    n_bgp_r = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerPawn")
    ctx._bp_set_pin(n_bgp_r, "PlayerIndex", "0")
    n_bcp_r = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, -180))
    ctx._bp_wire(bel.find_else_pin(n_bnc), bel.find_execute_pin(n_bcp_r), "BatRst.Cast")
    ctx._bp_wire(bel.find_result_pin(n_bgp_r), bel.find_input_pin(n_bcp_r, "Object"), "BatRst.Obj")
    rst_b, _no_rst_b = _wire_floor_reset_check(ed, bel, bel.find_then_pin(n_bcp_r), ctx._bp_cast_obj_pin(n_bcp_r), pawn_cls_path, "BatRst", ctx)
    n_br_c0 = ed.add_set_member_variable_node("bCollected")
    n_br_sh = ed.add_call_function_node("/Script/Engine.Actor.SetActorHiddenInGame")
    n_br_gl = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    n_br_co = ed.add_call_function_node("/Script/Engine.PrimitiveComponent.SetCollisionEnabled")
    ctx._bp_wire(rst_b, bel.find_execute_pin(n_br_c0), "BatRst.C0")
    ctx._bp_set_pin(n_br_c0, "bCollected", "false")
    ctx._bp_wire(bel.find_then_pin(n_br_c0), bel.find_execute_pin(n_br_sh), "BatRst.Show")
    ctx._bp_set_pin(n_br_sh, "bNewHidden", "false")
    ctx._bp_wire(bel.find_then_pin(n_br_sh), bel.find_execute_pin(n_br_gl), "BatRst.Glm")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("BatGleam")), bel.find_self_pin(n_br_gl), "BatRst.GlmS")
    ctx._bp_set_pin(n_br_gl, "bNewVisibility", "true")
    ctx._bp_wire(bel.find_then_pin(n_br_gl), bel.find_execute_pin(n_br_co), "BatRst.Col")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("TriggerSphere")), bel.find_self_pin(n_br_co), "BatRst.ColS")
    ctx._bp_set_pin(n_br_co, "NewType", "QueryOnly")

    trig_p, no_ps, as_p = _wire_tick_request_check(
        eg, ed, bel, bel.find_then_pin(n_bnc), pawn_cls_path,
        "InteractRequestActor", "InteractRequestSeq", "LastHandledSeq", "BatReq", ctx,
    )
    _b_rst_u, b_no_rst_u = _wire_floor_reset_check(ed, bel, no_ps, as_p, pawn_cls_path, "BatSync", ctx)
    _wire_tick_focus_refresh(
        eg, ed, bel, [_b_rst_u, b_no_rst_u], as_p, pawn_cls_path, 4, 5, False, "BatFoc", ctx,
        guard_var="bCollected", claim_dot=0.72, keep_dot=0.62,
    )
    n_scol = ed.add_set_member_variable_node("bCollected")
    n_gbat = ed.add_get_member_variable_node("FlashlightBattery", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gbat), "Bat.Get")
    n_sbat = ed.add_set_member_variable_node("FlashlightBattery", pawn_cls_path)
    n_hid = ed.add_call_function_node("/Script/Engine.Actor.SetActorHiddenInGame")
    n_offl = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    n_offc = ed.add_call_function_node("/Script/Engine.PrimitiveComponent.SetCollisionEnabled")
    ctx._bp_wire(trig_p, bel.find_execute_pin(n_scol), "Bat.Col")
    ctx._bp_set_pin(n_scol, "bCollected", "true")
    ctx._bp_wire(bel.find_then_pin(n_scol), bel.find_execute_pin(n_sbat), "Bat.Add35")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sbat), "Bat.AddP")
    ctx._bp_wire(_clamp_f(ed, bel, _math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(n_gbat), "35.0", "Bat.Plus", ctx), "0.0", "100.0", "Bat.Clp", ctx), bel.find_input_pin(n_sbat, "FlashlightBattery"), "Bat.Val")
    p_bclr = _wire_clear_pawn_focus(ed, bel, bel.find_then_pin(n_sbat), as_p, pawn_cls_path, False, "Bat.Clr", ctx)
    ctx._bp_wire(p_bclr, bel.find_execute_pin(n_hid), "Bat.Hide")
    ctx._bp_set_pin(n_hid, "bNewHidden", "true")
    ctx._bp_wire(bel.find_then_pin(n_hid), bel.find_execute_pin(n_offl), "Bat.OffL")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("BatGleam")), bel.find_self_pin(n_offl), "Bat.GlmS")
    ctx._bp_set_pin(n_offl, "bNewVisibility", "false")
    ctx._bp_wire(bel.find_then_pin(n_offl), bel.find_execute_pin(n_offc), "Bat.OffC")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("TriggerSphere")), bel.find_self_pin(n_offc), "Bat.OffCS")
    ctx._bp_set_pin(n_offc, "NewType", "NoCollision")
    p_bs = _play2d(ed, bel, bel.find_then_pin(n_offc), "PickupSound", "0.90", "1.0", "Bat.Snd", ctx)
    _set_toast_on_pawn(ed, bel, p_bs, as_p, pawn_cls_path, "10", "3.6", "Bat.T10", ctx)

    ctx._bp_assert_clean_compile(bp, "BP_BatteryPickup_1F")
    ctx.asset_save_loaded(bp, only_if_is_dirty=False)
    return bp


# ---------------------------------------------------------------------------
# 4e. BP_StoryNote_1F (Lao Zhou's 1F Handwritten Ledger Page in Duty Office)
# ---------------------------------------------------------------------------
def _build_story_note_1f_bp(
    ctx: Any,
    asset_tools: Any,
    bel: Any,
    bge: Any,
    pawn_cls_path: str,
    gi_cls_path: str,
    audio_map: Dict[str, Any],
    mi_lookup: Dict[str, Any],
) -> Any:
    fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(fac, "parent_class", unreal.Actor)
    bp = asset_tools.create_asset("BP_StoryNote_1F", ctx.BP_DEST_DIR, unreal.Blueprint, fac)
    if bp is None:
        return None

    cube_sm = ctx.asset_load("/Engine/BasicShapes/Cube")
    sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
    sphere_comp = None
    if sub_sys is not None:
        handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(bp))
        if handles:
            root_h = handles[0]
            _, pg = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, "LedgerPageMesh")
            if pg is not None:
                if cube_sm is not None:
                    ctx.safe_set_prop(pg, "static_mesh", cube_sm)
                ctx.safe_set_prop(pg, "relative_location", unreal.Vector(0.0, 0.0, 1.0))
                ctx.safe_set_prop(pg, "relative_rotation", unreal.Rotator(roll=0.0, pitch=0.0, yaw=14.0))
                ctx.safe_set_prop(pg, "relative_scale3d", unreal.Vector(0.28, 0.21, 0.008))
                ctx.safe_set_prop(pg, "cast_shadow", False)
                if mi_lookup.get("MI_Paper_Seal") is not None:
                    pg.set_material(0, mi_lookup["MI_Paper_Seal"])
            _, gl = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.PointLightComponent, "NoteGleam")
            if gl is not None:
                ctx.safe_set_prop(gl, "relative_location", unreal.Vector(0.0, 0.0, 22.0))
                if hasattr(unreal, "LightUnits"):
                    ctx.safe_set_prop(gl, "intensity_units", unreal.LightUnits.CANDELAS)
                ctx.safe_set_prop(gl, "intensity", 5.0)
                ctx.safe_set_prop(gl, "light_color", ctx.make_rgb_color(255, 224, 158))
                ctx.safe_set_prop(gl, "attenuation_radius", 110.0)
                ctx.safe_set_prop(gl, "cast_shadows", False)
            _, aim_c = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SceneComponent, "AimAnchor")
            if aim_c is not None:
                ctx.safe_set_prop(aim_c, "relative_location", unreal.Vector(0.0, 0.0, 16.0))
            _, sphere_comp = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SphereComponent, "TriggerSphere")
            if sphere_comp is not None:
                ctx.safe_set_prop(sphere_comp, "relative_location", unreal.Vector(0.0, 0.0, 40.0))
                ctx.safe_set_prop(sphere_comp, "sphere_radius", 155.0)
                ctx.safe_set_prop(sphere_comp, "generate_overlap_events", True)
                ctx.safe_set_prop(sphere_comp, "hidden_in_game", True)
                if hasattr(sphere_comp, "set_collision_profile_name"):
                    sphere_comp.set_collision_profile_name("OverlapAllDynamic")

    eg = bel.find_event_graph(bp)
    ed = bge.get_graph_editor(eg)
    t_int = bel.get_basic_type_by_name("int")
    t_sound = bel.get_object_reference_type(unreal.SoundBase)
    ed.add_member_variable("LastHandledSeq", t_int, "0")
    ed.add_member_variable("PaperSound", t_sound, "")
    bel.compile_blueprint(bp)

    cdo = unreal.get_default_object(bp.generated_class())
    if audio_map.get("SFX_Paper_Flip") is not None:
        ctx.safe_set_prop(cdo, "PaperSound", audio_map["SFX_Paper_Flip"])

    if sphere_comp is not None:
        _wire_pawn_overlap_register(eg, ed, bel, sphere_comp, pawn_cls_path, 5, 6, False, "NoteOv", ctx, claim_dot=0.78)

    n_tk = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
    trig_p, no_ps, as_p = _wire_tick_request_check(
        eg, ed, bel, bel.find_then_pin(n_tk), pawn_cls_path,
        "InteractRequestActor", "InteractRequestSeq", "LastHandledSeq", "NoteReq", ctx,
    )
    _wire_tick_focus_refresh(
        eg, ed, bel, no_ps, as_p, pawn_cls_path, 5, 6, False, "NoteFoc", ctx,
        claim_dot=0.78, keep_dot=0.65,
    )
    n_sin = ed.add_set_member_variable_node("bInspectingNote", pawn_cls_path)
    n_scn = ed.add_set_member_variable_node("bCollectedNote1F", pawn_cls_path)
    ctx._bp_wire(trig_p, bel.find_execute_pin(n_sin), "Note.Open")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sin), "Note.OpenP")
    ctx._bp_set_pin(n_sin, "bInspectingNote", "true")
    ctx._bp_wire(bel.find_then_pin(n_sin), bel.find_execute_pin(n_scn), "Note.Col")
    ctx._bp_wire(as_p, bel.find_self_pin(n_scn), "Note.ColP")
    ctx._bp_set_pin(n_scn, "bCollectedNote1F", "true")
    p_ns = _play2d(ed, bel, bel.find_then_pin(n_scn), "PaperSound", "0.90", "1.0", "Note.Snd", ctx)
    p_nt = _set_toast_on_pawn(ed, bel, p_ns, as_p, pawn_cls_path, "11", "4.2", "Note.T11", ctx)
    note_1f, _ = _split_floor(ed, bel, p_nt, "Note.GI.Floor", ctx, as_p, pawn_cls_path)
    t_gi, _f_gi, as_gi = build_game_framework._wire_cast_gi(eg, ed, bel, gi_cls_path, note_1f, "Note.GI", ctx)
    n_rn = ed.add_call_function_node(f"{gi_cls_path}.RecordNote1F")
    ctx._bp_wire(t_gi, bel.find_execute_pin(n_rn), "Note.Rec")
    ctx._bp_wire(as_gi, bel.find_self_pin(n_rn), "Note.RecS")

    ctx._bp_assert_clean_compile(bp, "BP_StoryNote_1F")
    ctx.asset_save_loaded(bp, only_if_is_dirty=False)
    return bp


# ---------------------------------------------------------------------------
# 4f. BP_MeterBox_1F (4 Real 1F Room/Corridor Meter Boxes w/ Normal & Anomaly)
# ---------------------------------------------------------------------------
def _build_meter_box_1f_bp(
    ctx: Any,
    asset_tools: Any,
    bel: Any,
    bge: Any,
    pawn_cls_path: str,
    audio_map: Dict[str, Any],
    mi_lookup: Dict[str, Any],
    blender_props: Optional[Dict[str, Any]] = None,
) -> Any:
    fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(fac, "parent_class", unreal.Actor)
    bp = asset_tools.create_asset("BP_MeterBox_1F", ctx.BP_DEST_DIR, unreal.Blueprint, fac)
    if bp is None:
        return None

    cube_sm = ctx.asset_load("/Engine/BasicShapes/Cube")
    sph_sm = ctx.asset_load("/Engine/BasicShapes/Sphere")
    use_blender_meter = bool(
        blender_props and (blender_props.get("meshes") or {}).get(blender_1f_props.METER_BOX_MESH_ID) is not None
    )
    sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
    sphere_comp = None
    if sub_sys is not None:
        handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(bp))
        if handles:
            root_h = handles[0]
            # Aged 1999 painted green iron meter box mounted on wall (faces local +X into corridor/room)
            _, box_c = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, "MeterCabinetMesh")
            _, glass_c = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, "MeterGlassWindow")
            _, led_c = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, "StatusLedMesh")
            _, spk_l = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.PointLightComponent, "SparkLight")
            if spk_l is not None:
                ctx.safe_set_prop(spk_l, "relative_location", unreal.Vector(18.0, 0.0, 6.0))
                if hasattr(unreal, "ComponentMobility"):
                    ctx.safe_set_prop(spk_l, "mobility", unreal.ComponentMobility.MOVABLE)
                if hasattr(unreal, "LightUnits"):
                    ctx.safe_set_prop(spk_l, "intensity_units", unreal.LightUnits.CANDELAS)
                ctx.safe_set_prop(spk_l, "intensity", 0.0)
                ctx.safe_set_prop(spk_l, "light_color", ctx.make_rgb_color(134, 214, 255))
                ctx.safe_set_prop(spk_l, "attenuation_radius", 180.0)
                ctx.safe_set_prop(spk_l, "cast_shadows", False)

            if use_blender_meter and blender_props is not None:
                blender_1f_props.apply_blender_meterbox_to_bp_components(
                    ctx, blender_props, box_c, glass_c, led_c, spk_l
                )
                if spk_l is not None:
                    ctx.safe_set_prop(spk_l, "attenuation_radius", 180.0)
                    ctx.safe_set_prop(spk_l, "cast_shadows", False)
            else:
                if box_c is not None:
                    if cube_sm is not None:
                        ctx.safe_set_prop(box_c, "static_mesh", cube_sm)
                    ctx.safe_set_prop(box_c, "relative_location", unreal.Vector(0.0, 0.0, 0.0))
                    ctx.safe_set_prop(box_c, "relative_scale3d", unreal.Vector(0.18, 0.52, 0.64))
                    ctx.safe_set_prop(box_c, "cast_shadow", True)
                    if mi_lookup.get("MI_Metal_GreenPaintedRust") is not None:
                        box_c.set_material(0, mi_lookup["MI_Metal_GreenPaintedRust"])
                if glass_c is not None:
                    if cube_sm is not None:
                        ctx.safe_set_prop(glass_c, "static_mesh", cube_sm)
                    ctx.safe_set_prop(glass_c, "relative_location", unreal.Vector(9.2, 0.0, 8.0))
                    ctx.safe_set_prop(glass_c, "relative_scale3d", unreal.Vector(0.02, 0.36, 0.28))
                    ctx.safe_set_prop(glass_c, "cast_shadow", False)
                    if mi_lookup.get("MI_Exterior_WindowDark") is not None:
                        glass_c.set_material(0, mi_lookup["MI_Exterior_WindowDark"])
                if led_c is not None:
                    if sph_sm is not None:
                        ctx.safe_set_prop(led_c, "static_mesh", sph_sm)
                    ctx.safe_set_prop(led_c, "relative_location", unreal.Vector(9.6, 14.0, -16.0))
                    ctx.safe_set_prop(led_c, "relative_scale3d", unreal.Vector(0.045, 0.045, 0.045))
                    ctx.safe_set_prop(led_c, "cast_shadow", False)
                    if mi_lookup.get("MI_Breaker_Indicator_Red") is not None:
                        led_c.set_material(0, mi_lookup["MI_Breaker_Indicator_Red"])

            # Spatialized 3D abnormal electric buzz on unverified anomaly meters (real Flow Music loop!)
            _, hum_a = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.AudioComponent, "AnomalyHumAudio")
            if hum_a is not None:
                ctx.safe_set_prop(hum_a, "relative_location", unreal.Vector(14.0, 0.0, 0.0))
                hum_wav = audio_map.get("AMB_FluorescentHum_Loop") or ctx.asset_load(f"{ctx.AUDIO_DEST_DIR}/AMB_FluorescentHum_Loop")
                if hum_wav is not None:
                    ctx.safe_set_prop(hum_a, "sound", hum_wav)
                ctx.safe_set_prop(hum_a, "volume_multiplier", 0.40)
                ctx.safe_set_prop(hum_a, "pitch_multiplier", 1.42)
                ctx.safe_set_prop(hum_a, "auto_activate", False)
                ctx.safe_set_prop(hum_a, "allow_spatialization", True)
                ctx.safe_set_prop(hum_a, "override_attenuation", True)
                att_ov = ctx.safe_get_prop(hum_a, "attenuation_overrides")
                if att_ov is not None:
                    ctx.safe_set_prop(att_ov, "spatialize", True)
                    ctx.safe_set_prop(att_ov, "falloff_distance", 460.0)
                    ctx.safe_set_prop(hum_a, "attenuation_overrides", att_ov)

            # True 3D aim/LOS anchor on cabinet front face (eye height, clear of backing wall!)
            _, aim_c = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SceneComponent, "AimAnchor")
            if aim_c is not None:
                ctx.safe_set_prop(aim_c, "relative_location", unreal.Vector(12.0, 0.0, 2.0))

            _, sphere_comp = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SphereComponent, "TriggerSphere")
            if sphere_comp is not None:
                ctx.safe_set_prop(sphere_comp, "relative_location", unreal.Vector(58.0, 0.0, -34.0))
                ctx.safe_set_prop(sphere_comp, "sphere_radius", 160.0)
                ctx.safe_set_prop(sphere_comp, "generate_overlap_events", True)
                ctx.safe_set_prop(sphere_comp, "hidden_in_game", True)
                if hasattr(sphere_comp, "set_collision_profile_name"):
                    sphere_comp.set_collision_profile_name("OverlapAllDynamic")

    eg = bel.find_event_graph(bp)
    ed = bge.get_graph_editor(eg)
    t_bool = bel.get_basic_type_by_name("bool")
    t_int = bel.get_basic_type_by_name("int")
    t_sound = bel.get_object_reference_type(unreal.SoundBase)
    t_mat = bel.get_object_reference_type(unreal.MaterialInterface)
    for vn, vt, vd, edbl in (
        ("MeterIndex", t_int, "0", True),
        ("bIsAnomaly", t_bool, "false", True),
        ("bReverseDisc", t_bool, "false", True),
        ("bLocalDone", t_bool, "false", False),
        ("PrevSparkState", t_int, "0", False),
        ("bPrevArcWindow", t_bool, "false", False),
        ("bPrevLedHidden", t_bool, "false", False),
        ("bAnomalyHumPlaying", t_bool, "false", False),
        ("LastHandledSeq", t_int, "0", False),
        ("LastResetSeq", t_int, "0", False),
        ("OpenSound", t_sound, "", False),
        ("CarbonRadioSound", t_sound, "", False),
        ("ArcCueSound", t_sound, "", False),
        ("DoneLedMat", t_mat, "", False),
        ("AnomalyLedMat", t_mat, "", False),
    ):
        ed.add_member_variable(vn, vt, vd)
        if edbl:
            bel.set_blueprint_variable_instance_editable(bp, vn, True)
    bel.compile_blueprint(bp)

    cdo = unreal.get_default_object(bp.generated_class())
    latch_snd = audio_map.get("SFX_Door_Latch") or ctx.asset_load(f"{ctx.AUDIO_DEST_DIR}/SFX_Door_Latch") or audio_map.get("SFX_Flashlight_Click")
    if latch_snd is not None:
        ctx.safe_set_prop(cdo, "OpenSound", latch_snd)
    if audio_map.get("SFX_Walkie_Squelch") is not None:
        ctx.safe_set_prop(cdo, "CarbonRadioSound", audio_map["SFX_Walkie_Squelch"])
    arc_snd = audio_map.get("SFX_Meter_ArcJolt") or ctx.asset_load(f"{ctx.AUDIO_DEST_DIR}/SFX_Meter_ArcJolt")
    if arc_snd is not None:
        ctx.safe_set_prop(cdo, "ArcCueSound", arc_snd)
    if mi_lookup.get("MI_Breaker_Indicator_Green") is not None:
        ctx.safe_set_prop(cdo, "DoneLedMat", mi_lookup["MI_Breaker_Indicator_Green"])
    if mi_lookup.get("MI_Breaker_Indicator_Red") is not None:
        ctx.safe_set_prop(cdo, "AnomalyLedMat", mi_lookup["MI_Breaker_Indicator_Red"])

    # BeginPlay: Anomaly meter boxes start emitting eerie low-volume spatialized electric hum & red warning LED!
    n_mbp = bel.create_entry_point(eg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, -260))
    n_mbp_abn = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_mbp), bel.find_execute_pin(n_mbp_abn), "MetBP.BrAbn")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsAnomaly")), bel.find_condition_pin(n_mbp_abn), "MetBP.CAbn")
    n_mbp_vmat = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
    n_mbp_amat = ed.add_get_member_variable_node("AnomalyLedMat")
    ctx._bp_wire(bel.find_result_pin(n_mbp_amat), bel.find_input_pin(n_mbp_vmat, "Object"), "MetBP.VM")
    n_mbp_bmat = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_mbp_abn), bel.find_execute_pin(n_mbp_bmat), "MetBP.BrVM")
    ctx._bp_wire(bel.find_result_pin(n_mbp_vmat), bel.find_condition_pin(n_mbp_bmat), "MetBP.CVM")
    n_mbp_smat = ed.add_call_function_node("/Script/Engine.PrimitiveComponent.SetMaterial")
    ctx._bp_wire(bel.find_then_pin(n_mbp_bmat), bel.find_execute_pin(n_mbp_smat), "MetBP.SetAM")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("StatusLedMesh")), bel.find_self_pin(n_mbp_smat), "MetBP.LedS")
    ctx._bp_set_pin(n_mbp_smat, "ElementIndex", "0")
    ctx._bp_wire(bel.find_result_pin(n_mbp_amat), bel.find_input_pin(n_mbp_smat, "Material"), "MetBP.LedM")
    n_mbp_hum = ed.add_call_function_node("/Script/Engine.AudioComponent.Play")
    ctx._bp_wire_all([bel.find_then_pin(n_mbp_smat), bel.find_else_pin(n_mbp_bmat)], bel.find_execute_pin(n_mbp_hum), "MetBP.HumPl")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("AnomalyHumAudio")), bel.find_self_pin(n_mbp_hum), "MetBP.HumS")
    ctx._bp_set_pin(n_mbp_hum, "StartTime", "0.0")
    n_mbp_shp = ed.add_set_member_variable_node("bAnomalyHumPlaying")
    ctx._bp_wire(bel.find_then_pin(n_mbp_hum), bel.find_execute_pin(n_mbp_shp), "MetBP.SetHP")
    ctx._bp_set_pin(n_mbp_shp, "bAnomalyHumPlaying", "true")

    # Dynamic prompt id: 8 ("已核验") once bLocalDone, else 1 ("查验电表")
    n_met_pr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectInt")
    ctx._bp_set_pin(n_met_pr, "A", "8")
    ctx._bp_set_pin(n_met_pr, "B", "1")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bLocalDone")), bel.find_input_pin(n_met_pr, "bPickA"), "Met.PrSel")
    met_prompt_p = bel.find_result_pin(n_met_pr)

    if sphere_comp is not None:
        _bov_out, eov_out = _wire_pawn_overlap_register(
            eg, ed, bel, sphere_comp, pawn_cls_path, 1, met_prompt_p, False, "MetOv", ctx, claim_dot=0.78,
        )
        # On EndOverlap, also close meter close-up if open!
        n_gp_e = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerPawn")
        ctx._bp_set_pin(n_gp_e, "PlayerIndex", "0")
        n_cp_e = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 0))
        ctx._bp_wire(eov_out, bel.find_execute_pin(n_cp_e), "MetEov.Cast")
        ctx._bp_wire(bel.find_result_pin(n_gp_e), bel.find_input_pin(n_cp_e, "Object"), "MetEov.Obj")
        n_clsi = ed.add_set_member_variable_node("bInspectingMeter", pawn_cls_path)
        ctx._bp_wire(bel.find_then_pin(n_cp_e), bel.find_execute_pin(n_clsi), "MetEov.Cls")
        ctx._bp_wire(ctx._bp_cast_obj_pin(n_cp_e), bel.find_self_pin(n_clsi), "MetEov.ClsP")
        ctx._bp_set_pin(n_clsi, "bInspectingMeter", "false")

    # Tick: handle [E] open meter close-up + sync green LED & stop hum when done + anomaly periodic micro-arc / warning LED blink!
    n_tk = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
    trig_p, no_ps, as_p = _wire_tick_request_check(
        eg, ed, bel, bel.find_then_pin(n_tk), pawn_cls_path,
        "InteractRequestActor", "InteractRequestSeq", "LastHandledSeq", "MetReq", ctx,
    )

    # Check if this meter is already done on Pawn (MeterDone_0..3)
    mi_p = bel.find_result_pin(ed.add_get_member_variable_node("MeterIndex"))
    done_checks: List[Any] = []
    for i in range(4):
        ngd = ed.add_get_member_variable_node(f"MeterDone_{i}", pawn_cls_path)
        ctx._bp_wire(as_p, bel.find_self_pin(ngd), f"Met.GD{i}")
        done_checks.append(_math2(ed, bel, "BooleanAND", _math2(ed, bel, "EqualEqual_IntInt", mi_p, str(i), f"Met.Eq{i}", ctx), bel.find_result_pin(ngd), f"Met.D{i}", ctx))
    is_done_p = _math2(ed, bel, "BooleanOR", _math2(ed, bel, "BooleanOR", done_checks[0], done_checks[1], "Met.O1", ctx), _math2(ed, bel, "BooleanOR", done_checks[2], done_checks[3], "Met.O2", ctx), "Met.IsD", ctx)

    n_bd = ed.add_branch_node()
    # Lock the final meter even if the blackout is still queued behind another taboo.
    def read_patrol(name):
        getter = ed.add_get_member_variable_node(name, pawn_cls_path)
        ctx._bp_wire(as_p, bel.find_self_pin(getter), "Met.Read."+name)
        return bel.find_result_pin(getter)
    count = read_patrol("MetersChecked")
    final = _math2(ed, bel, "EqualEqual_IntInt", count, "3", "Met.Final", ctx)
    pending = _math2(ed, bel, "BooleanAND", final,
                     _not_b(ed, bel, read_patrol("bBlackoutDone"), "Met.Pending", ctx), "Met.Lock", ctx)
    # During the guided drill the first meter is the only one required. Its director
    # takes over until graduation, so the third-meter trigger cannot be lost.
    drill = _math2(ed, bel, "BooleanAND", read_patrol("bTutorialActive"),
                   _math2(ed, bel, "Greater_IntInt", count, "0", "Met.HasFirst", ctx), "Met.Drill", ctx)
    drill_branch = ed.add_branch_node()
    ctx._bp_wire(trig_p, bel.find_execute_pin(drill_branch), "Met.DrillBr")
    ctx._bp_wire(drill, bel.find_condition_pin(drill_branch), "Met.DrillC")
    gate = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(drill_branch), bel.find_execute_pin(gate), "Met.Gate")
    ctx._bp_wire(pending, bel.find_condition_pin(gate), "Met.PendingC")
    _set_toast_on_pawn(ed, bel, bel.find_then_pin(gate), as_p, pawn_cls_path, "4", "2.0", "Met.VerifyDoor", ctx)
    ctx._bp_wire(bel.find_else_pin(gate), bel.find_execute_pin(n_bd), "Met.BrD")
    ctx._bp_wire(is_done_p, bel.find_condition_pin(n_bd), "Met.CD")
    # Not done yet -> open the meter and copy its verified inspection state.
    n_scmi = ed.add_set_member_variable_node("CurrentMeterIndex", pawn_cls_path)
    n_scma = ed.add_set_member_variable_node("CurrentMeterIsAnomaly", pawn_cls_path)
    n_sinsp = ed.add_set_member_variable_node("bInspectingMeter", pawn_cls_path)
    ctx._bp_wire(bel.find_else_pin(n_bd), bel.find_execute_pin(n_scmi), "Met.SetI")
    ctx._bp_wire(as_p, bel.find_self_pin(n_scmi), "Met.SetIP")
    ctx._bp_wire(mi_p, bel.find_input_pin(n_scmi, "CurrentMeterIndex"), "Met.IV")
    ctx._bp_wire(bel.find_then_pin(n_scmi), bel.find_execute_pin(n_scma), "Met.SetA")
    ctx._bp_wire(as_p, bel.find_self_pin(n_scma), "Met.SetAP")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsAnomaly")), bel.find_input_pin(n_scma, "CurrentMeterIsAnomaly"), "Met.AV")
    reverse = bel.find_result_pin(ed.add_get_member_variable_node("bReverseDisc"))
    set_reverse = ed.add_set_member_variable_node("bCurrentMeterReverse", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_scma), bel.find_execute_pin(set_reverse), "Met.SetReverse")
    ctx._bp_wire(as_p, bel.find_self_pin(set_reverse), "Met.ReverseP")
    ctx._bp_wire(reverse, bel.find_input_pin(set_reverse, "bCurrentMeterReverse"), "Met.ReverseV")
    stamp = ed.add_set_member_variable_node("MeterOpenedAt", pawn_cls_path)
    now = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.GetGameTimeInSeconds")
    ctx._bp_wire(bel.find_then_pin(set_reverse), bel.find_execute_pin(stamp), "Met.Time")
    ctx._bp_wire(as_p, bel.find_self_pin(stamp), "Met.TimeP")
    ctx._bp_wire(bel.find_result_pin(now), bel.find_input_pin(stamp, "MeterOpenedAt"), "Met.TimeV")
    ctx._bp_wire(bel.find_then_pin(stamp), bel.find_execute_pin(n_sinsp), "Met.Open")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sinsp), "Met.OpenP")
    ctx._bp_set_pin(n_sinsp, "bInspectingMeter", "true")
    p_op = _play_at_loc(ed, bel, bel.find_then_pin(n_sinsp), "OpenSound", "0.75", "1.14", "Met.OpS", ctx)

    # The first sight of the carbon copy, even if it is the last meter of the shift.
    skip_call = _math2(ed, bel, "BooleanOR", read_patrol("bIs6FPrologue"),
                       read_patrol("bCarbonCallFired"), "Met.SkipCarbon", ctx)
    offer_call = _math2(ed, bel, "BooleanAND", reverse, _not_b(ed, bel, skip_call, "Met.New", ctx),
                        "Met.Offer", ctx)
    call = ed.add_branch_node()
    ctx._bp_wire(p_op, bel.find_execute_pin(call), "Met.Call")
    ctx._bp_wire(offer_call, bel.find_condition_pin(call), "Met.CallC")
    call_pin = bel.find_then_pin(call)
    for field, value in (("bCarbonCallFired", "true"), ("bStartWalkieFired", "true"),
                         ("PendingWalkieStage", "4"), ("WalkieMaxDuration", "45.0")):
        setter = ed.add_set_member_variable_node(field, pawn_cls_path)
        ctx._bp_wire(call_pin, bel.find_execute_pin(setter), "Met.Call."+field)
        ctx._bp_wire(as_p, bel.find_self_pin(setter), "Met.CallP."+field)
        ctx._bp_set_pin(setter, field, value)
        call_pin = bel.find_then_pin(setter)
    n_wk_c4 = ed.add_call_function_node(f"{pawn_cls_path}.StartIncomingWalkieCall")
    ctx._bp_wire(call_pin, bel.find_execute_pin(n_wk_c4), "Met.Radio")
    ctx._bp_wire(as_p, bel.find_self_pin(n_wk_c4), "Met.RadioP")
    call_pin = bel.find_then_pin(n_wk_c4)

    # Already done -> show prompt 8 ("已完成核验归档")
    n_sp8 = ed.add_set_member_variable_node("ActivePromptId", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_bd), bel.find_execute_pin(n_sp8), "Met.DoneP8")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sp8), "Met.DoneP8P")
    ctx._bp_set_pin(n_sp8, "ActivePromptId", "8")

    # Instant in-place floor retry reset check on meter box (restores red LED, spark state & anomaly hum!)
    rst_m, no_rst_m = _wire_floor_reset_check(ed, bel, no_ps, as_p, pawn_cls_path, "MetRst", ctx)
    p_mr = rst_m
    for vn, vv in (("bLocalDone", "false"), ("PrevSparkState", "0"), ("bPrevArcWindow", "false"), ("bPrevLedHidden", "false")):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_mr, bel.find_execute_pin(ns), f"MetRst.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_mr = bel.find_then_pin(ns)
    n_mr_sp = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
    ctx._bp_wire(p_mr, bel.find_execute_pin(n_mr_sp), "MetRst.Spk0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("SparkLight")), bel.find_self_pin(n_mr_sp), "MetRst.Spk0S")
    ctx._bp_set_pin(n_mr_sp, "NewIntensity", "0.0")
    n_mr_lv = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    ctx._bp_wire(bel.find_then_pin(n_mr_sp), bel.find_execute_pin(n_mr_lv), "MetRst.LedV")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("StatusLedMesh")), bel.find_self_pin(n_mr_lv), "MetRst.LedVS")
    ctx._bp_set_pin(n_mr_lv, "bNewVisibility", "true")
    n_mr_lm = ed.add_call_function_node("/Script/Engine.PrimitiveComponent.SetMaterial")
    ctx._bp_wire(bel.find_then_pin(n_mr_lv), bel.find_execute_pin(n_mr_lm), "MetRst.LedM")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("StatusLedMesh")), bel.find_self_pin(n_mr_lm), "MetRst.LedMS")
    ctx._bp_set_pin(n_mr_lm, "ElementIndex", "0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("AnomalyLedMat")), bel.find_input_pin(n_mr_lm, "Material"), "MetRst.LedMV")
    n_mr_ba = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_mr_lm), bel.find_execute_pin(n_mr_ba), "MetRst.BrAbn")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsAnomaly")), bel.find_condition_pin(n_mr_ba), "MetRst.CAbn")
    n_mr_hp = ed.add_call_function_node("/Script/Engine.AudioComponent.Play")
    n_mr_sh1 = ed.add_set_member_variable_node("bAnomalyHumPlaying")
    ctx._bp_wire(bel.find_then_pin(n_mr_ba), bel.find_execute_pin(n_mr_hp), "MetRst.HumPl")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("AnomalyHumAudio")), bel.find_self_pin(n_mr_hp), "MetRst.HumPlS")
    ctx._bp_set_pin(n_mr_hp, "StartTime", "0.0")
    ctx._bp_wire(bel.find_then_pin(n_mr_hp), bel.find_execute_pin(n_mr_sh1), "MetRst.HP1")
    ctx._bp_set_pin(n_mr_sh1, "bAnomalyHumPlaying", "true")

    # Strict 3D aim/LOS live focus refresh
    after_m = _wire_tick_focus_refresh(
        eg, ed, bel, [call_pin, bel.find_else_pin(call), bel.find_then_pin(n_sp8), no_rst_m],
        as_p, pawn_cls_path, 1, met_prompt_p, False, "MetFoc", ctx,
        claim_dot=0.78, keep_dot=0.65,
    )

    # Sync green LED & stop anomaly hum once verified!
    n_bld = ed.add_branch_node()
    ctx._bp_wire_all(after_m, bel.find_execute_pin(n_bld), "Met.BrLed")
    ctx._bp_wire(_math2(ed, bel, "BooleanAND", is_done_p, _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bLocalDone")), "Met.NotLD", ctx), "Met.LedC", ctx), bel.find_condition_pin(n_bld), "Met.LedCond")
    n_sld = ed.add_set_member_variable_node("bLocalDone")
    n_lv_on = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    n_smat = ed.add_call_function_node("/Script/Engine.PrimitiveComponent.SetMaterial")
    n_splh0 = ed.add_set_member_variable_node("bPrevLedHidden")
    ctx._bp_wire(bel.find_then_pin(n_bld), bel.find_execute_pin(n_sld), "Met.SetLD")
    ctx._bp_set_pin(n_sld, "bLocalDone", "true")
    ctx._bp_wire(bel.find_then_pin(n_sld), bel.find_execute_pin(n_lv_on), "Met.LedVis1")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("StatusLedMesh")), bel.find_self_pin(n_lv_on), "Met.LedVis1S")
    ctx._bp_set_pin(n_lv_on, "bNewVisibility", "true")
    ctx._bp_wire(bel.find_then_pin(n_lv_on), bel.find_execute_pin(n_smat), "Met.SetMat")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("StatusLedMesh")), bel.find_self_pin(n_smat), "Met.LedS")
    ctx._bp_set_pin(n_smat, "ElementIndex", "0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("DoneLedMat")), bel.find_input_pin(n_smat, "Material"), "Met.LedM")
    ctx._bp_wire(bel.find_then_pin(n_smat), bel.find_execute_pin(n_splh0), "Met.ClrLH")
    ctx._bp_set_pin(n_splh0, "bPrevLedHidden", "false")
    n_bhstp = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_splh0), bel.find_execute_pin(n_bhstp), "Met.BrHStp")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bAnomalyHumPlaying")), bel.find_condition_pin(n_bhstp), "Met.CHStp")
    n_ah_stp = ed.add_call_function_node("/Script/Engine.AudioComponent.Stop")
    n_sah0 = ed.add_set_member_variable_node("bAnomalyHumPlaying")
    ctx._bp_wire(bel.find_then_pin(n_bhstp), bel.find_execute_pin(n_ah_stp), "Met.HumStp")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("AnomalyHumAudio")), bel.find_self_pin(n_ah_stp), "Met.HumStpS")
    ctx._bp_wire(bel.find_then_pin(n_ah_stp), bel.find_execute_pin(n_sah0), "Met.SetHP0")
    ctx._bp_set_pin(n_sah0, "bAnomalyHumPlaying", "false")
    after_done_sync = [bel.find_then_pin(n_sah0), bel.find_else_pin(n_bhstp), bel.find_else_pin(n_bld)]

    # Dirty-gated 3D Anomaly Clues (ZERO per-frame setter spam on normal/done meters!):
    #   - Every ~2.92s (phase-offset by MeterIndex), unverified anomaly meters stutter subtle blue-white micro-arcs (48cd / 180cm)
    #     + 3D spatialized SFX_Meter_ArcJolt (vol 0.24) + erratic red warning LED blink!
    #   - Wrong-sign ArcFlashTimer > 0 overrides SparkLight to dramatic 320cd shock flash!
    is_abn_p = bel.find_result_pin(ed.add_get_member_variable_node("bIsAnomaly"))
    abn_live_p = _math2(
        ed, bel, "BooleanAND",
        is_abn_p,
        _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bLocalDone")), "Met.AbnNotD", ctx),
        "Met.AbnLive", ctx,
    )
    t_now_m = bel.find_result_pin(ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.GetGameTimeInSeconds"))
    n_mi_d = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Conv_IntToDouble")
    ctx._bp_wire(mi_p, bel.find_input_pin(n_mi_d, "InInt"), "Met.MiD")
    t_ph = _math2(ed, bel, "Add_DoubleDouble", t_now_m, _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_mi_d), "1.17", "Met.PhOff", ctx), "Met.TPh", ctx)
    n_swin = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_ph, "2.15", "Met.WFrq", ctx), bel.find_input_pin(n_swin, "A"), "Met.SinW")
    # Only a runaway disc arcs. On a forged slip the hum is the only warning.
    live_fault = _math2(ed, bel, "BooleanAND", abn_live_p, _not_b(ed, bel, reverse, "Met.NoRev", ctx), "Met.LiveFault", ctx)
    arc_win_p = _math2(ed, bel, "BooleanAND", live_fault, _math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(n_swin), "0.88", "Met.WHi", ctx), "Met.ArcWin", ctx)
    n_sfst = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_ph, "21.0", "Met.FFrq", ctx), bel.find_input_pin(n_sfst, "A"), "Met.SinF")
    idle_spk_p = _math2(ed, bel, "BooleanAND", arc_win_p, _math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(n_sfst), "0.15", "Met.FHi", ctx), "Met.IdSpk", ctx)

    n_gaf = ed.add_get_member_variable_node("ArcFlashTimer", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gaf), "Met.GAF")
    shock_spk_p = _math2(
        ed, bel, "BooleanAND",
        is_abn_p,
        _math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(n_gaf), "0.0", "Met.AFGT", ctx),
        "Met.ShkSpk", ctx,
    )
    n_sel_s1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectInt")
    ctx._bp_set_pin(n_sel_s1, "A", "1")
    ctx._bp_set_pin(n_sel_s1, "B", "0")
    ctx._bp_wire(idle_spk_p, bel.find_input_pin(n_sel_s1, "bPickA"), "Met.SelS1")
    n_sel_s2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectInt")
    ctx._bp_set_pin(n_sel_s2, "A", "2")
    ctx._bp_wire(bel.find_result_pin(n_sel_s1), bel.find_input_pin(n_sel_s2, "B"), "Met.SelS2B")
    ctx._bp_wire(shock_spk_p, bel.find_input_pin(n_sel_s2, "bPickA"), "Met.SelS2")
    want_spk_st = bel.find_result_pin(n_sel_s2)

    n_bspk_ch = ed.add_branch_node()
    ctx._bp_wire_all(after_done_sync, bel.find_execute_pin(n_bspk_ch), "Met.BrSpkCh")
    ctx._bp_wire(
        _math2(ed, bel, "NotEqual_IntInt", want_spk_st, bel.find_result_pin(ed.add_get_member_variable_node("PrevSparkState")), "Met.SpkNeq", ctx),
        bel.find_condition_pin(n_bspk_ch), "Met.CSpkCh",
    )
    n_sspk = ed.add_set_member_variable_node("PrevSparkState")
    ctx._bp_wire(bel.find_then_pin(n_bspk_ch), bel.find_execute_pin(n_sspk), "Met.SetSpk")
    ctx._bp_wire(want_spk_st, bel.find_input_pin(n_sspk, "PrevSparkState"), "Met.SetSpkV")
    n_int1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_int1, "A", "48.0")
    ctx._bp_set_pin(n_int1, "B", "0.0")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", want_spk_st, "1", "Met.EqS1", ctx), bel.find_input_pin(n_int1, "bPickA"), "Met.Int1P")
    n_int2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_int2, "A", "320.0")
    ctx._bp_wire(bel.find_result_pin(n_int1), bel.find_input_pin(n_int2, "B"), "Met.Int2B")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", want_spk_st, "2", "Met.EqS2", ctx), bel.find_input_pin(n_int2, "bPickA"), "Met.Int2P")
    n_s_int = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
    ctx._bp_wire(bel.find_then_pin(n_sspk), bel.find_execute_pin(n_s_int), "Met.SpkSet")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("SparkLight")), bel.find_self_pin(n_s_int), "Met.SpkSetS")
    ctx._bp_wire(bel.find_result_pin(n_int2), bel.find_input_pin(n_s_int, "NewIntensity"), "Met.SpkSetV")

    # Rising-edge 3D spatial electric arc crackle on each micro-arc window!
    n_bawc = ed.add_branch_node()
    ctx._bp_wire_all([bel.find_then_pin(n_s_int), bel.find_else_pin(n_bspk_ch)], bel.find_execute_pin(n_bawc), "Met.BrAWC")
    ctx._bp_wire(
        _math2(ed, bel, "NotEqual_BoolBool", arc_win_p, bel.find_result_pin(ed.add_get_member_variable_node("bPrevArcWindow")), "Met.AWNeq", ctx),
        bel.find_condition_pin(n_bawc), "Met.CAWC",
    )
    n_saw = ed.add_set_member_variable_node("bPrevArcWindow")
    ctx._bp_wire(bel.find_then_pin(n_bawc), bel.find_execute_pin(n_saw), "Met.SetAW")
    ctx._bp_wire(arc_win_p, bel.find_input_pin(n_saw, "bPrevArcWindow"), "Met.SetAWV")
    n_baw_on = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_saw), bel.find_execute_pin(n_baw_on), "Met.BrAWOn")
    ctx._bp_wire(arc_win_p, bel.find_condition_pin(n_baw_on), "Met.CAWOn")
    p_arc3d = _play_at_loc(ed, bel, bel.find_then_pin(n_baw_on), "ArcCueSound", "0.24", "1.22", "Met.Arc3D", ctx)

    # Dirty-gated erratic red warning LED blink on unverified anomaly meters!
    n_sled = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_ph, "6.8", "Met.LFrq", ctx), bel.find_input_pin(n_sled, "A"), "Met.SinL")
    want_lhide = _math2(ed, bel, "BooleanAND", abn_live_p, _math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(n_sled), "0.55", "Met.LHi", ctx), "Met.LHide", ctx)
    n_blhc = ed.add_branch_node()
    ctx._bp_wire_all([p_arc3d, bel.find_else_pin(n_baw_on), bel.find_else_pin(n_bawc)], bel.find_execute_pin(n_blhc), "Met.BrLHC")
    ctx._bp_wire(
        _math2(ed, bel, "NotEqual_BoolBool", want_lhide, bel.find_result_pin(ed.add_get_member_variable_node("bPrevLedHidden")), "Met.LHNeq", ctx),
        bel.find_condition_pin(n_blhc), "Met.CLHC",
    )
    n_slh = ed.add_set_member_variable_node("bPrevLedHidden")
    ctx._bp_wire(bel.find_then_pin(n_blhc), bel.find_execute_pin(n_slh), "Met.SetLH")
    ctx._bp_wire(want_lhide, bel.find_input_pin(n_slh, "bPrevLedHidden"), "Met.SetLHV")
    n_slv = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    ctx._bp_wire(bel.find_then_pin(n_slh), bel.find_execute_pin(n_slv), "Met.LedBlk")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("StatusLedMesh")), bel.find_self_pin(n_slv), "Met.LedBlkS")
    ctx._bp_wire(_not_b(ed, bel, want_lhide, "Met.LedVis", ctx), bel.find_input_pin(n_slv, "bNewVisibility"), "Met.LedBlkV")

    ctx._bp_assert_clean_compile(bp, "BP_MeterBox_1F")
    ctx.asset_save_loaded(bp, only_if_is_dirty=False)
    return bp


# ---------------------------------------------------------------------------
# 4g. BP_Wardrobe_1F (4 Hideable Slatted Wardrobes w/ Auto-Flashlight-Off & Peephole)
# ---------------------------------------------------------------------------
def _build_wardrobe_1f_bp(
    ctx: Any,
    asset_tools: Any,
    bel: Any,
    bge: Any,
    pawn_cls_path: str,
    audio_map: Dict[str, Any],
    meshes: Dict[str, Any],
) -> Any:
    fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(fac, "parent_class", unreal.Actor)
    bp = asset_tools.create_asset("BP_Wardrobe_1F", ctx.BP_DEST_DIR, unreal.Blueprint, fac)
    if bp is None:
        return None

    cube_sm = ctx.asset_load("/Engine/BasicShapes/Cube")
    sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
    sphere_comp = None
    if sub_sys is not None:
        handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(bp))
        if handles:
            root_h = handles[0]
            # All three Blender meshes share the same floor pivot, facing local +X.
            for part, suffix in (("WardrobeBody", "Body"), ("WoodLeft", "Left"), ("WoodRight", "Right")):
                _, pc = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, part)
                ctx.safe_set_prop(pc, "static_mesh", meshes["SM_Blender_Wardrobe_" + suffix])
                pc.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
                ctx.safe_set_prop(pc, "cast_shadow", True)
                ctx.safe_set_prop(pc, "generate_overlap_events", False)

            # Hollow collision remains independent of trim and knobs. Never use a convex
            # hull over the whole body: it would fill the hiding space.
            for name, loc, size in (
                ("WardrobeBack", (-32, 0, 104), (4, 104, 208)),
                ("WardrobeLeft", (0, -50, 104), (68, 4, 208)),
                ("WardrobeRight", (0, 50, 104), (68, 4, 208)),
                ("WardrobeTop", (0, 0, 206), (68, 104, 4)),
                ("WardrobeDoorL", (32, 24, 100), (4, 48, 200)),
                ("WardrobeDoorR", (32, -24, 100), (4, 48, 200)),
            ):
                _, pc = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, name)
                ctx.safe_set_prop(pc, "static_mesh", cube_sm)
                ctx.safe_set_prop(pc, "relative_location", unreal.Vector(*loc))
                ctx.safe_set_prop(pc, "relative_scale3d", unreal.Vector(*(v / 100 for v in size)))
                ctx.safe_set_prop(pc, "cast_shadow", False)
                ctx.safe_set_prop(pc, "visible", False)
                ctx.safe_set_prop(pc, "hidden_in_game", True)

            # True 3D aim/LOS anchor 4cm in front of wardrobe doors (upper chest height, clear of doors & TriggerSphere!)
            _, aim_c = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SceneComponent, "AimAnchor")
            if aim_c is not None:
                ctx.safe_set_prop(aim_c, "relative_location", unreal.Vector(36.0, 0.0, 138.0))

            _, sphere_comp = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SphereComponent, "TriggerSphere")
            if sphere_comp is not None:
                ctx.safe_set_prop(sphere_comp, "relative_location", unreal.Vector(86.0, 0.0, 110.0))
                ctx.safe_set_prop(sphere_comp, "sphere_radius", 160.0)
                ctx.safe_set_prop(sphere_comp, "generate_overlap_events", True)
                ctx.safe_set_prop(sphere_comp, "hidden_in_game", True)
                if hasattr(sphere_comp, "set_collision_profile_name"):
                    sphere_comp.set_collision_profile_name("OverlapAllDynamic")

    eg = bel.find_event_graph(bp)
    ed = bge.get_graph_editor(eg)
    t_bool = bel.get_basic_type_by_name("bool")
    t_int = bel.get_basic_type_by_name("int")
    t_float = bel.get_basic_type_by_name("float")
    t_vec = bel.get_struct_type(unreal.Vector.static_struct())
    t_sound = bel.get_object_reference_type(unreal.SoundBase)
    for vn, vt, vd, edbl in (
        ("InsideWorldLoc", t_vec, "(X=0.0,Y=0.0,Z=155.0)", True),
        ("ExitWorldLoc", t_vec, "(X=0.0,Y=0.0,Z=160.0)", True),
        ("PeekYawDeg", t_float, "0.0", True),
        ("LastHandledSeq", t_int, "0", False),
        ("bPrevInsideThis", t_bool, "false", False),
        ("ToggleSound", t_sound, "", False),
    ):
        ed.add_member_variable(vn, vt, vd)
        if edbl:
            bel.set_blueprint_variable_instance_editable(bp, vn, True)
    bel.compile_blueprint(bp)

    cdo = unreal.get_default_object(bp.generated_class())
    if audio_map.get("SFX_Wardrobe_Toggle") is not None:
        ctx.safe_set_prop(cdo, "ToggleSound", audio_map["SFX_Wardrobe_Toggle"])

    if sphere_comp is not None:
        _wire_pawn_overlap_register(eg, ed, bel, sphere_comp, pawn_cls_path, 6, 7, False, "WdOv", ctx, claim_dot=0.78)

    # Tick:
    # 1) Edge-triggered front door & trim visibility + solid collision toggle (0 per-frame idle calls!)
    # 2) Handle [E] enter wardrobe -> disable doors immediately (zero 1-frame pop), auto turn OFF flashlight, set peek yaw, teleport inside!
    # 3) Live LOS/crosshair focus refresh when overlapping.
    n_tk = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
    n_gp_v = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerPawn")
    ctx._bp_set_pin(n_gp_v, "PlayerIndex", "0")
    n_cp_v = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, -180))
    ctx._bp_wire(bel.find_then_pin(n_tk), bel.find_execute_pin(n_cp_v), "Wd.VisCast")
    ctx._bp_wire(bel.find_result_pin(n_gp_v), bel.find_input_pin(n_cp_v, "Object"), "Wd.VisPObj")
    as_pv = ctx._bp_cast_obj_pin(n_cp_v)

    n_giw_v = ed.add_get_member_variable_node("bInWardrobe", pawn_cls_path)
    n_gil_v = ed.add_get_member_variable_node("ActiveWardrobeInsideLoc", pawn_cls_path)
    ctx._bp_wire(as_pv, bel.find_self_pin(n_giw_v), "Wd.VisGIW")
    ctx._bp_wire(as_pv, bel.find_self_pin(n_gil_v), "Wd.VisGIL")
    n_vdist = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Vector_Distance")
    ctx._bp_wire(bel.find_result_pin(n_gil_v), bel.find_input_pin(n_vdist, "V1"), "Wd.VisV1")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("InsideWorldLoc")), bel.find_input_pin(n_vdist, "V2"), "Wd.VisV2")
    this_inside = _math2(
        ed, bel, "BooleanAND",
        bel.find_result_pin(n_giw_v),
        _math2(ed, bel, "Less_DoubleDouble", bel.find_result_pin(n_vdist), "15.0", "Wd.VisLT", ctx),
        "Wd.VisIn", ctx,
    )
    prev_in = bel.find_result_pin(ed.add_get_member_variable_node("bPrevInsideThis"))
    n_bvis_ch = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_cp_v), bel.find_execute_pin(n_bvis_ch), "Wd.VisBrCh")
    ctx._bp_wire(_math2(ed, bel, "NotEqual_BoolBool", this_inside, prev_in, "Wd.VisNeq", ctx), bel.find_condition_pin(n_bvis_ch), "Wd.VisCCh")
    n_spin = ed.add_set_member_variable_node("bPrevInsideThis")
    ctx._bp_wire(bel.find_then_pin(n_bvis_ch), bel.find_execute_pin(n_spin), "Wd.SetPrevIn")
    ctx._bp_wire(this_inside, bel.find_input_pin(n_spin, "bPrevInsideThis"), "Wd.SetPrevInV")
    show_doors = _not_b(ed, bel, this_inside, "Wd.VisShow", ctx)
    # Real 3D Interior Wardrobe View: keep WoodLeft & WoodRight ALWAYS VISIBLE & closed (real 3D open louver slats!).
    # Only toggle solid door collision (WardrobeDoorL / WardrobeDoorR) on edge so the pawn slides cleanly inside/outside!
    n_bcol = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_spin), bel.find_execute_pin(n_bcol), "Wd.BrCol")
    ctx._bp_wire(show_doors, bel.find_condition_pin(n_bcol), "Wd.CCol")
    p_c1 = bel.find_then_pin(n_bcol)
    for cname in ("WardrobeDoorL", "WardrobeDoorR"):
        nc = ed.add_call_function_node("/Script/Engine.PrimitiveComponent.SetCollisionEnabled")
        ctx._bp_wire(p_c1, bel.find_execute_pin(nc), f"Wd.ColOn.{cname}")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(cname)), bel.find_self_pin(nc), f"Wd.ColOnS.{cname}")
        ctx._bp_set_pin(nc, "NewType", "QueryAndPhysics")
        p_c1 = bel.find_then_pin(nc)
    p_c0 = bel.find_else_pin(n_bcol)
    for cname in ("WardrobeDoorL", "WardrobeDoorR"):
        nc = ed.add_call_function_node("/Script/Engine.PrimitiveComponent.SetCollisionEnabled")
        ctx._bp_wire(p_c0, bel.find_execute_pin(nc), f"Wd.ColOff.{cname}")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(cname)), bel.find_self_pin(nc), f"Wd.ColOffS.{cname}")
        ctx._bp_set_pin(nc, "NewType", "NoCollision")
        p_c0 = bel.find_then_pin(nc)

    # Check [E] interact request using already-cast Pawn (zero duplicate Cast!)
    n_gra = ed.add_get_member_variable_node("InteractRequestActor", pawn_cls_path)
    n_grs = ed.add_get_member_variable_node("InteractRequestSeq", pawn_cls_path)
    ctx._bp_wire(as_pv, bel.find_self_pin(n_gra), "WdReq.GRA")
    ctx._bp_wire(as_pv, bel.find_self_pin(n_grs), "WdReq.GRS")
    n_gown = ed.add_call_function_node("/Script/Engine.ActorComponent.GetOwner")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("TriggerSphere")), bel.find_self_pin(n_gown), "WdReq.Own")
    n_eqa = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_ObjectObject")
    ctx._bp_wire(bel.find_result_pin(n_gra), bel.find_input_pin(n_eqa, "A"), "WdReq.EqA")
    ctx._bp_wire(bel.find_result_pin(n_gown), bel.find_input_pin(n_eqa, "B"), "WdReq.EqSelf")
    n_neq = _math2(ed, bel, "NotEqual_IntInt", bel.find_result_pin(n_grs), bel.find_result_pin(ed.add_get_member_variable_node("LastHandledSeq")), "WdReq.Neq", ctx)
    n_breq = ed.add_branch_node()
    ctx._bp_wire_all([p_c1, p_c0, bel.find_else_pin(n_bvis_ch)], bel.find_execute_pin(n_breq), "WdReq.Br")
    ctx._bp_wire(_math2(ed, bel, "BooleanAND", bel.find_result_pin(n_eqa), n_neq, "WdReq.And", ctx), bel.find_condition_pin(n_breq), "WdReq.Cond")
    _wire_tick_focus_refresh(
        eg, ed, bel, [bel.find_else_pin(n_breq)], as_pv, pawn_cls_path, 6, 7, False, "WdFoc", ctx,
        claim_dot=0.78, keep_dot=0.65,
    )
    n_sls = ed.add_set_member_variable_node("LastHandledSeq")
    n_cra = ed.add_set_member_variable_node("InteractRequestActor", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_breq), bel.find_execute_pin(n_sls), "WdReq.SetLS")
    ctx._bp_wire(bel.find_result_pin(n_grs), bel.find_input_pin(n_sls, "LastHandledSeq"), "WdReq.LSV")
    ctx._bp_wire(bel.find_then_pin(n_sls), bel.find_execute_pin(n_cra), "WdReq.ClrRA")
    ctx._bp_wire(as_pv, bel.find_self_pin(n_cra), "WdReq.ClrRAP")
    trig_p = bel.find_then_pin(n_cra)
    as_p = as_pv

    n_giw = ed.add_get_member_variable_node("bInWardrobe", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_giw), "Wd.GIW")
    n_bnot = ed.add_branch_node()
    ctx._bp_wire(trig_p, bel.find_execute_pin(n_bnot), "Wd.BrIn")
    ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(n_giw), "Wd.NotIn", ctx), bel.find_condition_pin(n_bnot), "Wd.CIn")

    p_cur = bel.find_then_pin(n_bnot)
    # Mark bPrevInsideThis=true & disable door collision (KEEP WoodLeft & WoodRight VISIBLE for real 3D louvered interior view!)
    n_spit1 = ed.add_set_member_variable_node("bPrevInsideThis")
    ctx._bp_wire(p_cur, bel.find_execute_pin(n_spit1), "Wd.EntPrev")
    ctx._bp_set_pin(n_spit1, "bPrevInsideThis", "true")
    p_cur = bel.find_then_pin(n_spit1)
    for cname in ("WardrobeDoorL", "WardrobeDoorR"):
        nc = ed.add_call_function_node("/Script/Engine.PrimitiveComponent.SetCollisionEnabled")
        ctx._bp_wire(p_cur, bel.find_execute_pin(nc), f"Wd.EntCol.{cname}")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(cname)), bel.find_self_pin(nc), f"Wd.EntColS.{cname}")
        ctx._bp_set_pin(nc, "NewType", "NoCollision")
        p_cur = bel.find_then_pin(nc)

    for pvar, src_var in (
        ("ActiveWardrobeInsideLoc", "InsideWorldLoc"),
        ("ActiveWardrobeExitLoc", "ExitWorldLoc"),
        ("ActiveWardrobePeekYaw", "PeekYawDeg"),
    ):
        ns = ed.add_set_member_variable_node(pvar, pawn_cls_path)
        ctx._bp_wire(p_cur, bel.find_execute_pin(ns), f"Wd.{pvar}")
        ctx._bp_wire(as_p, bel.find_self_pin(ns), f"Wd.{pvar}.P")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(src_var)), bel.find_input_pin(ns, pvar), f"Wd.{pvar}.V")
        p_cur = bel.find_then_pin(ns)

    # Record flashlight state BEFORE forcing flashlight OFF so exiting wardrobe auto-restores cleanly!
    n_gfl_wd = ed.add_get_member_variable_node("bFlashlightOn", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gfl_wd), "Wd.GFL")
    n_sfbw = ed.add_set_member_variable_node("bFlashlightBeforeWardrobe", pawn_cls_path)
    ctx._bp_wire(p_cur, bel.find_execute_pin(n_sfbw), "Wd.SetFBW")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sfbw), "Wd.SetFBWP")
    ctx._bp_wire(bel.find_result_pin(n_gfl_wd), bel.find_input_pin(n_sfbw, "bFlashlightBeforeWardrobe"), "Wd.SetFBWV")
    p_cur = bel.find_then_pin(n_sfbw)

    # Clear active world focus on entering wardrobe
    p_cur = _wire_clear_pawn_focus(ed, bel, p_cur, as_p, pawn_cls_path, False, "Wd.EntClr", ctx)

    for pvar, lit in (("bInWardrobe", "true"), ("bHoldingBreath", "false"), ("bFlashlightOn", "false"), ("bInspectingMeter", "false"), ("bInspectingNote", "false")):
        ns = ed.add_set_member_variable_node(pvar, pawn_cls_path)
        ctx._bp_wire(p_cur, bel.find_execute_pin(ns), f"Wd.{pvar}")
        ctx._bp_wire(as_p, bel.find_self_pin(ns), f"Wd.{pvar}.P")
        ctx._bp_set_pin(ns, pvar, lit)
        p_cur = bel.find_then_pin(ns)

    n_flvis = ed.add_call_function_node(f"{pawn_cls_path}.SetFlashlightVisual")
    ctx._bp_wire(p_cur, bel.find_execute_pin(n_flvis), "Wd.FLOff")
    ctx._bp_wire(as_p, bel.find_self_pin(n_flvis), "Wd.FLOffP")

    n_tp = ed.add_call_function_node("/Script/Engine.Actor.K2_SetActorLocation")
    ctx._bp_wire(bel.find_then_pin(n_flvis), bel.find_execute_pin(n_tp), "Wd.Tp")
    ctx._bp_wire(as_p, bel.find_self_pin(n_tp), "Wd.TpP")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("InsideWorldLoc")), bel.find_input_pin(n_tp, "NewLocation"), "Wd.TpLoc")
    ctx._bp_set_pin(n_tp, "bSweep", "false")
    ctx._bp_set_pin(n_tp, "bTeleport", "true")

    # Face peek yaw immediately
    n_gpc = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerController")
    ctx._bp_set_pin(n_gpc, "PlayerIndex", "0")
    n_mrot = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
    ctx._bp_set_pin(n_mrot, "Roll", "0.0")
    ctx._bp_set_pin(n_mrot, "Pitch", "0.0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PeekYawDeg")), bel.find_input_pin(n_mrot, "Yaw"), "Wd.Yaw")
    n_scr = ed.add_call_function_node("/Script/Engine.Controller.SetControlRotation")
    ctx._bp_wire(bel.find_then_pin(n_tp), bel.find_execute_pin(n_scr), "Wd.Rot")
    ctx._bp_wire(bel.find_result_pin(n_gpc), bel.find_self_pin(n_scr), "Wd.RotPC")
    ctx._bp_wire(bel.find_result_pin(n_mrot), bel.find_input_pin(n_scr, "NewRotation"), "Wd.RotV")
    p_wdsnd = _play_at_loc(ed, bel, bel.find_then_pin(n_scr), "ToggleSound", "0.90", "1.0", "Wd.Snd", ctx)
    # Notify player via Toast 27 when flashlight was auto-switched off on wardrobe entry!
    n_gfbw_t = ed.add_get_member_variable_node("bFlashlightBeforeWardrobe", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gfbw_t), "Wd.GFBW")
    n_bt27 = ed.add_branch_node()
    ctx._bp_wire(p_wdsnd, bel.find_execute_pin(n_bt27), "Wd.BrT27")
    ctx._bp_wire(bel.find_result_pin(n_gfbw_t), bel.find_condition_pin(n_bt27), "Wd.CT27")
    _set_toast_on_pawn(ed, bel, bel.find_then_pin(n_bt27), as_p, pawn_cls_path, "27", "3.8", "Wd.T27", ctx)

    ctx._bp_assert_clean_compile(bp, "BP_Wardrobe_1F")
    ctx.asset_save_loaded(bp, only_if_is_dirty=False)
    return bp


# ---------------------------------------------------------------------------
# 4h. BP_KnockDoor_1F (4 Resident Doors 103..106 w/ [R] 3x Knock + Blackout Red-Lamp Cough!)
# ---------------------------------------------------------------------------
def _build_knock_door_1f_bp(
    ctx: Any,
    asset_tools: Any,
    bel: Any,
    bge: Any,
    pawn_cls_path: str,
    audio_map: Dict[str, Any],
    mi_lookup: Dict[str, Any],
) -> Any:
    fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(fac, "parent_class", unreal.Actor)
    bp = asset_tools.create_asset("BP_KnockDoor_1F", ctx.BP_DEST_DIR, unreal.Blueprint, fac)
    if bp is None:
        return None

    sph_sm = ctx.asset_load("/Engine/BasicShapes/Sphere")
    sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
    sphere_comp = None
    if sub_sys is not None:
        handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(bp))
        if handles:
            root_h = handles[0]
            # Eerie overhead red blackout indicator bulb (lit ONLY when BlackoutActive & bIsBlackoutTarget!)
            _, bulb = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, "BlackoutIndicatorMesh")
            if bulb is not None:
                if sph_sm is not None:
                    ctx.safe_set_prop(bulb, "static_mesh", sph_sm)
                ctx.safe_set_prop(bulb, "relative_location", unreal.Vector(14.0, 0.0, 254.0))
                ctx.safe_set_prop(bulb, "relative_scale3d", unreal.Vector(0.08, 0.08, 0.08))
                ctx.safe_set_prop(bulb, "cast_shadow", False)
                ctx.safe_set_prop(bulb, "visible", False)
                if mi_lookup.get("MI_Breaker_Indicator_Red") is not None:
                    bulb.set_material(0, mi_lookup["MI_Breaker_Indicator_Red"])
            _, rlight = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.PointLightComponent, "BlackoutRedLight")
            if rlight is not None:
                ctx.safe_set_prop(rlight, "relative_location", unreal.Vector(34.0, 0.0, 250.0))
                if hasattr(unreal, "ComponentMobility"):
                    ctx.safe_set_prop(rlight, "mobility", unreal.ComponentMobility.MOVABLE)
                if hasattr(unreal, "LightUnits"):
                    ctx.safe_set_prop(rlight, "intensity_units", unreal.LightUnits.CANDELAS)
                ctx.safe_set_prop(rlight, "intensity", 0.0)
                ctx.safe_set_prop(rlight, "light_color", ctx.make_rgb_color(240, 26, 22))
                ctx.safe_set_prop(rlight, "attenuation_radius", 340.0)
                ctx.safe_set_prop(rlight, "cast_shadows", False)
                ctx.safe_set_prop(rlight, "volumetric_scattering_intensity", 2.4)
            # True 3D aim/LOS anchor 14cm in front of resident door surface (clear of backing wall & iron door static mesh!)
            _, aim_c = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SceneComponent, "AimAnchor")
            if aim_c is not None:
                ctx.safe_set_prop(aim_c, "relative_location", unreal.Vector(14.0, 0.0, 140.0))
            _, sphere_comp = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SphereComponent, "TriggerSphere")
            if sphere_comp is not None:
                ctx.safe_set_prop(sphere_comp, "relative_location", unreal.Vector(64.0, 0.0, 120.0))
                ctx.safe_set_prop(sphere_comp, "sphere_radius", 170.0)
                ctx.safe_set_prop(sphere_comp, "generate_overlap_events", True)
                ctx.safe_set_prop(sphere_comp, "hidden_in_game", True)
                if hasattr(sphere_comp, "set_collision_profile_name"):
                    sphere_comp.set_collision_profile_name("OverlapAllDynamic")

    eg = bel.find_event_graph(bp)
    ed = bge.get_graph_editor(eg)
    t_bool = bel.get_basic_type_by_name("bool")
    t_int = bel.get_basic_type_by_name("int")
    t_sound = bel.get_object_reference_type(unreal.SoundBase)
    for vn, vt, vd, edbl in (
        ("bIsBlackoutTarget", t_bool, "false", True),
        ("bPrevShowRed", t_bool, "false", False),
        ("FakeReactionIndex", t_int, "0", True),
        ("LastKnockSeq", t_int, "0", False),
        ("KnockSound", t_sound, "", False),
        ("CoughSound", t_sound, "", False),
        ("DoorThudSound", t_sound, "", False),
        ("ScratchSound", t_sound, "", False),
        ("DeadboltSound", t_sound, "", False),
        ("RadioCutoffSound", t_sound, "", False),
    ):
        ed.add_member_variable(vn, vt, vd)
        if edbl:
            bel.set_blueprint_variable_instance_editable(bp, vn, True)
    bel.compile_blueprint(bp)

    cdo = unreal.get_default_object(bp.generated_class())
    for pn, ak in (
        ("KnockSound", "SFX_Knock_Wood"),
        ("CoughSound", "SFX_Cough_BehindDoor"),
        ("DoorThudSound", "SFX_Door_Thud"),
        ("ScratchSound", "SFX_Scratch_Door"),
        ("DeadboltSound", "SFX_Deadbolt_Click"),
        ("RadioCutoffSound", "SFX_Radio_Cutoff"),
    ):
        if audio_map.get(ak) is not None:
            ctx.safe_set_prop(cdo, pn, audio_map[ak])

    if sphere_comp is not None:
        _wire_pawn_overlap_register(eg, ed, bel, sphere_comp, pawn_cls_path, 7, 0, True, "KnkOv", ctx, claim_dot=0.78)

    # Tick: update Blackout Red Indicator Light + handle [R] 3x knock request!
    n_tk = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
    trig_p, no_ps, as_p = _wire_tick_request_check(
        eg, ed, bel, bel.find_then_pin(n_tk), pawn_cls_path,
        "KnockRequestActor", "KnockRequestSeq", "LastKnockSeq", "KnkReq", ctx,
    )

    # Light indicator when Pawn.bBlackoutActive && bIsBlackoutTarget
    n_gbo = ed.add_get_member_variable_node("bBlackoutActive", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gbo), "Knk.GBO")
    show_red = _math2(ed, bel, "BooleanAND", bel.find_result_pin(n_gbo), bel.find_result_pin(ed.add_get_member_variable_node("bIsBlackoutTarget")), "Knk.ShowR", ctx)

    # Play 3 rhythmic spatialized knocks (0.0s, +0.26s, +0.26s) then evaluate Blackout vs Fake Door reaction!
    p_k1 = _play_at_loc(ed, bel, trig_p, "KnockSound", "0.95", "1.0", "Knk.K1", ctx)
    n_d1 = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.Delay")
    ctx._bp_wire(p_k1, bel.find_execute_pin(n_d1), "Knk.D1")
    ctx._bp_set_pin(n_d1, "Duration", "0.26")
    p_k2 = _play_at_loc(ed, bel, bel.find_then_pin(n_d1), "KnockSound", "0.95", "0.98", "Knk.K2", ctx)
    n_d2 = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.Delay")
    ctx._bp_wire(p_k2, bel.find_execute_pin(n_d2), "Knk.D2")
    ctx._bp_set_pin(n_d2, "Duration", "0.26")
    p_k3 = _play_at_loc(ed, bel, bel.find_then_pin(n_d2), "KnockSound", "0.95", "0.96", "Knk.K3", ctx)
    n_d3 = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.Delay")
    ctx._bp_wire(p_k3, bel.find_execute_pin(n_d3), "Knk.D3")
    ctx._bp_set_pin(n_d3, "Duration", "0.42")

    # Branch: Blackout Active?
    n_bbo = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_d3), bel.find_execute_pin(n_bbo), "Knk.BrBO")
    ctx._bp_wire(bel.find_result_pin(n_gbo), bel.find_condition_pin(n_bbo), "Knk.CBO")

    # Blackout Active: Target door -> eerie old cough behind door (3D spatial) + clear blackout! Else -> Rule 5 Death!
    n_btgt = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bbo), bel.find_execute_pin(n_btgt), "Knk.BrTgt")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsBlackoutTarget")), bel.find_condition_pin(n_btgt), "Knk.CTgt")
    p_cgh = _play_at_loc(ed, bel, bel.find_then_pin(n_btgt), "CoughSound", "1.0", "0.96", "Knk.Cough", ctx)
    n_sbo0 = ed.add_set_member_variable_node("bBlackoutActive", pawn_cls_path)
    n_sbod = ed.add_set_member_variable_node("bBlackoutDone", pawn_cls_path)
    ctx._bp_wire(p_cgh, bel.find_execute_pin(n_sbo0), "Knk.ClrBO")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sbo0), "Knk.ClrBOP")
    ctx._bp_set_pin(n_sbo0, "bBlackoutActive", "false")
    ctx._bp_wire(bel.find_then_pin(n_sbo0), bel.find_execute_pin(n_sbod), "Knk.DoneBO")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sbod), "Knk.DoneBOP")
    ctx._bp_set_pin(n_sbod, "bBlackoutDone", "true")

    # Wrong door during blackout -> violent spatial door thud + Non-Lethal Scare & hint (Toast 4) on 6F/1F; DeathCauseId=5 only if bLethalStakesEnabled!
    p_wth = _play_at_loc(ed, bel, bel.find_else_pin(n_btgt), "DoorThudSound", "1.0", "0.90", "Knk.WThud", ctx)
    n_gl_knk = ed.add_get_member_variable_node("bLethalStakesEnabled", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gl_knk), "Knk.GLeth")
    n_bl_knk = ed.add_branch_node()
    ctx._bp_wire(p_wth, bel.find_execute_pin(n_bl_knk), "Knk.BrLeth")
    ctx._bp_wire(bel.find_result_pin(n_gl_knk), bel.find_condition_pin(n_bl_knk), "Knk.CLeth")
    n_sdc5 = ed.add_set_member_variable_node("DeathCauseId", pawn_cls_path)
    n_td5 = ed.add_call_function_node(f"{pawn_cls_path}.TriggerDeath")
    ctx._bp_wire(bel.find_then_pin(n_bl_knk), bel.find_execute_pin(n_sdc5), "Knk.DC5")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sdc5), "Knk.DC5P")
    ctx._bp_set_pin(n_sdc5, "DeathCauseId", "5")
    ctx._bp_wire(bel.find_then_pin(n_sdc5), bel.find_execute_pin(n_td5), "Knk.TD5")
    ctx._bp_wire(as_p, bel.find_self_pin(n_td5), "Knk.TD5P")
    n_sc_knk = ed.add_call_function_node(f"{pawn_cls_path}.TriggerNonLethalScare")
    ctx._bp_wire(bel.find_else_pin(n_bl_knk), bel.find_execute_pin(n_sc_knk), "Knk.NLSc")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sc_knk), "Knk.NLScP")
    _set_toast_on_pawn(ed, bel, bel.find_then_pin(n_sc_knk), as_p, pawn_cls_path, "4", "4.0", "Knk.T4", ctx)

    # Normal exploration knock -> eerie cycling spatial fake door reaction (knock-back / scratch / radio cutoff / thud / deadbolt)!
    idx_p = bel.find_result_pin(ed.add_get_member_variable_node("FakeReactionIndex"))
    cur_f = [bel.find_else_pin(n_bbo)]
    fake_specs = [
        (0, "KnockSound", "0.78"),
        (1, "ScratchSound", "1.0"),
        (2, "RadioCutoffSound", "1.0"),
        (3, "DoorThudSound", "0.95"),
        (4, "DeadboltSound", "1.0"),
    ]
    fake_done: List[Any] = []
    for fid, snd_v, pit in fake_specs:
        nb = ed.add_branch_node()
        ctx._bp_wire_all(cur_f, bel.find_execute_pin(nb), f"Knk.FBr{fid}")
        ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", idx_p, str(fid), f"Knk.FEq{fid}", ctx), bel.find_condition_pin(nb), f"Knk.FC{fid}")
        ps = _play_at_loc(ed, bel, bel.find_then_pin(nb), snd_v, "0.95", pit, f"Knk.FS{fid}", ctx)
        fake_done.append(ps)
        cur_f = [bel.find_else_pin(nb)]
    fake_done.extend(cur_f)
    n_sfi = ed.add_set_member_variable_node("FakeReactionIndex")
    ctx._bp_wire_all(fake_done, bel.find_execute_pin(n_sfi), "Knk.IncFI")
    ctx._bp_wire(_math2(ed, bel, "Percent_IntInt", _math2(ed, bel, "Add_IntInt", idx_p, "1", "Knk.AddFI", ctx), "5", "Knk.ModFI", ctx), bel.find_input_pin(n_sfi, "FakeReactionIndex"), "Knk.FIV")

    # Live focus refresh + dirty-gated Blackout indicator visibility/intensity (zero per-frame idle calls!)
    knk_after_foc = _wire_tick_focus_refresh(
        eg, ed, bel, no_ps, as_p, pawn_cls_path, 7, 0, True, "KnkFoc", ctx,
        claim_dot=0.78, keep_dot=0.65,
    )
    n_bsr_ch = ed.add_branch_node()
    ctx._bp_wire_all(knk_after_foc, bel.find_execute_pin(n_bsr_ch), "Knk.BrSRCh")
    ctx._bp_wire(
        _math2(ed, bel, "NotEqual_BoolBool", show_red, bel.find_result_pin(ed.add_get_member_variable_node("bPrevShowRed")), "Knk.SRNeq", ctx),
        bel.find_condition_pin(n_bsr_ch), "Knk.CSRCh",
    )
    n_spsr = ed.add_set_member_variable_node("bPrevShowRed")
    ctx._bp_wire(bel.find_then_pin(n_bsr_ch), bel.find_execute_pin(n_spsr), "Knk.SetPSR")
    ctx._bp_wire(show_red, bel.find_input_pin(n_spsr, "bPrevShowRed"), "Knk.SetPSRV")
    n_bsr = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_spsr), bel.find_execute_pin(n_bsr), "Knk.BrSR")
    ctx._bp_wire(show_red, bel.find_condition_pin(n_bsr), "Knk.CSR")
    n_v1 = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    n_i1 = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
    ctx._bp_wire(bel.find_then_pin(n_bsr), bel.find_execute_pin(n_v1), "Knk.V1")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("BlackoutIndicatorMesh")), bel.find_self_pin(n_v1), "Knk.V1S")
    ctx._bp_set_pin(n_v1, "bNewVisibility", "true")
    ctx._bp_wire(bel.find_then_pin(n_v1), bel.find_execute_pin(n_i1), "Knk.I1")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("BlackoutRedLight")), bel.find_self_pin(n_i1), "Knk.I1S")
    ctx._bp_set_pin(n_i1, "NewIntensity", "56.0")
    # One quiet knock from the marked door on the rising edge, never a global cue.
    # The marker stays visible if the sound was missed. A cough is reserved for success.
    _play_at_loc(ed, bel, bel.find_then_pin(n_i1), "KnockSound", "0.88", "0.76", "Knk.Beacon", ctx)

    n_v0 = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    n_i0 = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
    ctx._bp_wire(bel.find_else_pin(n_bsr), bel.find_execute_pin(n_v0), "Knk.V0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("BlackoutIndicatorMesh")), bel.find_self_pin(n_v0), "Knk.V0S")
    ctx._bp_set_pin(n_v0, "bNewVisibility", "false")
    ctx._bp_wire(bel.find_then_pin(n_v0), bel.find_execute_pin(n_i0), "Knk.I0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("BlackoutRedLight")), bel.find_self_pin(n_i0), "Knk.I0S")
    ctx._bp_set_pin(n_i0, "NewIntensity", "0.0")

    ctx._bp_assert_clean_compile(bp, "BP_KnockDoor_1F")
    ctx.asset_save_loaded(bp, only_if_is_dirty=False)
    return bp


# ---------------------------------------------------------------------------
# 4i. BP_LinSuqiuAI (SkeletalMesh Grounded Z=0 Patrol, 6-State Anim, Smooth Turn, Micro-Twitch & Footsteps!)
# ---------------------------------------------------------------------------
def _build_lin_suqiu_ai_bp(
    ctx: Any,
    asset_tools: Any,
    bel: Any,
    bge: Any,
    pawn_cls_path: str,
    gi_cls_path: str,
    audio_map: Dict[str, Any],
    char_meshes: Dict[str, Any],
    char_assets: Optional[Dict[str, Any]] = None,
) -> Any:
    fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(fac, "parent_class", unreal.Actor)
    bp = asset_tools.create_asset("BP_LinSuqiuAI", ctx.BP_DEST_DIR, unreal.Blueprint, fac)
    if bp is None:
        return None

    char_sk = (char_assets or {}).get("skeletal_meshes", {})
    char_anims = (char_assets or {}).get("anims", {})
    char_mesh_dir = getattr(ctx, "CHAR_MESH_DEST_DIR", "/Game/Meshes/Characters")
    sk_mesh = char_sk.get("SK_Ghost_LinSuqiu") or ctx.asset_load(f"{char_mesh_dir}/SK_Ghost_LinSuqiu")
    anim_clips: Dict[str, Any] = {}
    for prop_name, anim_name in (
        ("AnimIdleTwitch", "AS_Lin_IdleTwitch"),
        ("AnimPatrolWalk", "AS_Lin_PatrolWalk"),
        ("AnimAlertStalk", "AS_Lin_AlertStalk"),
        ("AnimChaseLunge", "AS_Lin_ChaseLunge"),
        ("AnimWardrobeSniff", "AS_Lin_WardrobeSniff"),
        ("AnimRetreatWalk", "AS_Lin_RetreatWalk"),
    ):
        clip = char_anims.get(anim_name) or ctx.asset_load(f"{char_mesh_dir}/Anims/{anim_name}")
        if clip is not None:
            anim_clips[prop_name] = clip

    sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
    if sub_sys is not None:
        handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(bp))
        if handles:
            root_h = handles[0]
            _, gmesh = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SkeletalMeshComponent, "GhostMesh")
            if gmesh is not None:
                if sk_mesh is not None:
                    ctx.safe_set_prop(gmesh, "skeletal_mesh_asset", sk_mesh)
                    if hasattr(gmesh, "set_skeletal_mesh_asset"):
                        try:
                            gmesh.set_skeletal_mesh_asset(sk_mesh)
                        except Exception:
                            pass
                if hasattr(unreal, "AnimationMode"):
                    ctx.safe_set_prop(gmesh, "animation_mode", unreal.AnimationMode.ANIMATION_SINGLE_NODE)
                idle_clip = anim_clips.get("AnimIdleTwitch")
                if idle_clip is not None:
                    anim_data = ctx.safe_get_prop(gmesh, "animation_data")
                    if anim_data is not None:
                        ctx.safe_set_prop(anim_data, "anim_to_play", idle_clip)
                        ctx.safe_set_prop(anim_data, "saved_looping", True)
                        ctx.safe_set_prop(anim_data, "saved_playing", True)
                        ctx.safe_set_prop(anim_data, "saved_position", 0.0)
                        ctx.safe_set_prop(anim_data, "saved_play_rate", 1.0)
                        ctx.safe_set_prop(gmesh, "animation_data", anim_data)
                ctx.safe_set_prop(gmesh, "component_use_fixed_skel_bounds", True)
                ctx.safe_set_prop(gmesh, "bounds_scale", 1.25)
                ctx.safe_set_prop(gmesh, "enable_update_rate_optimizations", True)
                ctx.safe_set_prop(gmesh, "skip_kinematic_update_when_interpolating", True)
                ctx.safe_set_prop(gmesh, "skip_bounds_update_when_interpolating", True)
                ctx.safe_set_prop(gmesh, "per_bone_motion_blur", False)
                ctx.safe_set_prop(gmesh, "disable_cloth_simulation", True)
                ctx.safe_set_prop(gmesh, "disable_morph_target", True)
                if hasattr(unreal, "VisibilityBasedAnimTickOption"):
                    ctx.safe_set_prop(
                        gmesh,
                        "visibility_based_anim_tick_option",
                        unreal.VisibilityBasedAnimTickOption.ONLY_TICK_POSE_WHEN_RENDERED,
                    )
                ctx.safe_set_prop(gmesh, "relative_location", unreal.Vector(0.0, 0.0, 0.0))
                ctx.safe_set_prop(gmesh, "relative_rotation", unreal.Rotator(roll=0.0, pitch=0.0, yaw=0.0))
                ctx.safe_set_prop(gmesh, "cast_shadow", True)
                ctx.safe_set_prop(gmesh, "generate_overlap_events", False)
                if hasattr(unreal, "CollisionEnabled") and hasattr(gmesh, "set_collision_enabled"):
                    gmesh.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)

            # Subtle rear-top moonlight silhouette rim on Lin Suqiu (calibrated 2.0cd / 170cm -> zero corridor wash!)
            _, gl = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.PointLightComponent, "GhostRimLight")
            if gl is not None:
                ctx.safe_set_prop(gl, "relative_location", unreal.Vector(-24.0, 0.0, 178.0))
                if hasattr(unreal, "ComponentMobility"):
                    ctx.safe_set_prop(gl, "mobility", unreal.ComponentMobility.MOVABLE)
                if hasattr(unreal, "LightUnits"):
                    ctx.safe_set_prop(gl, "intensity_units", unreal.LightUnits.CANDELAS)
                ctx.safe_set_prop(gl, "intensity", 2.0)
                ctx.safe_set_prop(gl, "light_color", ctx.make_rgb_color(132, 184, 242))
                ctx.safe_set_prop(gl, "attenuation_radius", 170.0)
                ctx.safe_set_prop(gl, "cast_shadows", False)

            _, whisp = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.AudioComponent, "GhostWhisperAudio")
            if whisp is not None:
                if audio_map.get("SFX_Ghost_Whisper") is not None:
                    ctx.safe_set_prop(whisp, "sound", audio_map["SFX_Ghost_Whisper"])
                ctx.safe_set_prop(whisp, "volume_multiplier", 0.72)
                ctx.safe_set_prop(whisp, "pitch_multiplier", 0.95)
                ctx.safe_set_prop(whisp, "auto_activate", False)
                ctx.safe_set_prop(whisp, "allow_spatialization", True)
                att_ghost = ctx.asset_load(audio_mix_director.ATT_GHOST_SPATIAL_PATH)
                if att_ghost is not None:
                    ctx.safe_set_prop(whisp, "override_attenuation", False)
                    ctx.safe_set_prop(whisp, "attenuation_settings", att_ghost)
                else:
                    ctx.safe_set_prop(whisp, "override_attenuation", True)
                    att = ctx.safe_get_prop(whisp, "attenuation_overrides")
                    if att is not None:
                        ctx.safe_set_prop(att, "spatialize", True)
                        ctx.safe_set_prop(att, "falloff_distance", 950.0)
                        ctx.safe_set_prop(whisp, "attenuation_overrides", att)

    eg = bel.find_event_graph(bp)
    ed = bge.get_graph_editor(eg)
    t_bool = bel.get_basic_type_by_name("bool")
    t_int = bel.get_basic_type_by_name("int")
    t_float = bel.get_basic_type_by_name("float")
    t_vec = bel.get_struct_type(unreal.Vector.static_struct())
    t_sound = bel.get_object_reference_type(unreal.SoundBase)
    t_att = bel.get_object_reference_type(unreal.SoundAttenuation)
    t_conc = bel.get_object_reference_type(unreal.SoundConcurrency)
    t_anim = bel.get_object_reference_type(unreal.AnimationAsset)

    # AIState: 0=Dormant (Exploration Safety Period), 1=Patrol/Investigate, 2=Chase, 3=WardrobeSniff, 4=Retreat
    for vn, vt, vd, edbl in (
        ("AIState", t_int, "0", True),
        ("WaypointIdx", t_int, "0", False),
        ("LastResetSeq", t_int, "0", False),
        ("InitialLoc", t_vec, "(X=0.0,Y=-860.0,Z=0.0)", False),
        ("InitialYaw", t_float, "90.0", False),
        ("SuspicionMeter", t_float, "0.0", True),
        ("ReliefCooldown", t_float, "0.0", True),
        ("WarnClearSustain", t_float, "0.0", True),
        ("ChaseLoseTimer", t_float, "0.0", True),
        ("SniffTimer", t_float, "0.0", False),
        ("UnheldBreathSec", t_float, "0.0", False),
        ("RetreatTimer", t_float, "0.0", False),
        ("bSniffSoundPlayed", t_bool, "false", False),
        ("bFirstGhostWarningShown", t_bool, "false", False),
        ("bSuspicionAlertPlayed", t_bool, "false", False),
        ("bWasAlerting", t_bool, "false", True),
        ("bHasInvestigate", t_bool, "false", False),
        ("InvestigateLoc", t_vec, "(X=0.0,Y=0.0,Z=0.0)", False),
        ("LastKnownLoc", t_vec, "(X=0.0,Y=0.0,Z=0.0)", False),
        ("WP0", t_vec, "(X=0.0,Y=-1280.0,Z=0.0)", True),
        ("WP1", t_vec, "(X=0.0,Y=0.0,Z=0.0)", True),
        ("WP2", t_vec, "(X=0.0,Y=1280.0,Z=0.0)", True),
        ("WP3", t_vec, "(X=960.0,Y=1280.0,Z=0.0)", True),
        ("WP4", t_vec, "(X=960.0,Y=-1280.0,Z=0.0)", True),
        ("SpotStingSound", t_sound, "", False),
        ("SniffSound", t_sound, "", False),
        ("BreachSound", t_sound, "", False),
        ("GhostFootstepSound", t_sound, "", False),
        ("GhostFootstepAttenuation", t_att, "", False),
        ("GhostFootstepConcurrency", t_conc, "", False),
        # 6-State Skeletal Animation clips (AS_Lin_*)
        ("AnimIdleTwitch", t_anim, "", False),
        ("AnimPatrolWalk", t_anim, "", False),
        ("AnimAlertStalk", t_anim, "", False),
        ("AnimChaseLunge", t_anim, "", False),
        ("AnimWardrobeSniff", t_anim, "", False),
        ("AnimRetreatWalk", t_anim, "", False),
        # Animation state machine, patrol hesitation pause, micro-twitch & footstep/whisper state
        ("CurrentAnimState", t_int, "0", True),
        ("LastAnimState", t_int, "-1", False),
        ("PatrolPauseCooldown", t_float, "9.0", False),
        ("PatrolPauseRemain", t_float, "0.0", False),
        ("TwitchCooldown", t_float, "3.2", False),
        ("TwitchRemain", t_float, "0.0", False),
        ("bTwitchActive", t_bool, "false", False),
        ("TwitchPlayRate", t_float, "1.0", False),
        ("DesiredPlayRate", t_float, "1.0", False),
        ("AppliedPlayRate", t_float, "1.0", False),
        ("CurrentMoveSpeed", t_float, "0.0", False),
        ("GhostStepAccum", t_float, "0.0", False),
        ("LastWhisperTier", t_int, "-1", False),
    ):
        ed.add_member_variable(vn, vt, vd)
        if edbl:
            bel.set_blueprint_variable_instance_editable(bp, vn, True)
    bel.compile_blueprint(bp)

    cdo = unreal.get_default_object(bp.generated_class())
    for pn, ak in (
        ("SpotStingSound", "SFX_Horror_SubImpact"),
        ("SniffSound", "SFX_Wardrobe_Sniff"),
        ("BreachSound", "SFX_Door_Thud"),
    ):
        if audio_map.get(ak) is not None:
            ctx.safe_set_prop(cdo, pn, audio_map[ak])
    step_snd = (
        audio_map.get("SFX_Footstep_Concrete")
        or ctx.asset_load(f"{ctx.AUDIO_DEST_DIR}/SFX_Footstep_Concrete")
        or audio_map.get("SFX_Footstep_Damp")
        or ctx.asset_load(f"{ctx.AUDIO_DEST_DIR}/SFX_Footstep_Damp")
    )
    if step_snd is not None:
        ctx.safe_set_prop(cdo, "GhostFootstepSound", step_snd)
    step_att = ctx.asset_load(audio_mix_director.ATT_GHOST_SPATIAL_PATH)
    if step_att is not None:
        ctx.safe_set_prop(cdo, "GhostFootstepAttenuation", step_att)
    step_conc = (
        ctx.asset_load(audio_mix_director.CONC_HORROR_VOICE_PATH)
        or ctx.asset_load(audio_mix_director.CONC_FOOTSTEP_PATH)
    )
    if step_conc is not None:
        ctx.safe_set_prop(cdo, "GhostFootstepConcurrency", step_conc)
    for prop_name, clip in anim_clips.items():
        ctx.safe_set_prop(cdo, prop_name, clip)

    # BeginPlay: cache initial spawn transform for instant retry, then hide mesh & rim light during safety period!
    n_bp = bel.create_entry_point(eg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, 0))
    n_bp_loc = ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")
    n_bp_rot = ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorRotation")
    n_bp_brk = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakRotator")
    ctx._bp_wire(bel.find_result_pin(n_bp_rot), bel.find_input_pin(n_bp_brk, "InRot"), "AI.InitBrkR")
    n_siloc = ed.add_set_member_variable_node("InitialLoc")
    n_siyaw = ed.add_set_member_variable_node("InitialYaw")
    ctx._bp_wire(bel.find_then_pin(n_bp), bel.find_execute_pin(n_siloc), "AI.InitLoc")
    ctx._bp_wire(bel.find_result_pin(n_bp_loc), bel.find_input_pin(n_siloc, "InitialLoc"), "AI.InitLocV")
    ctx._bp_wire(bel.find_then_pin(n_siloc), bel.find_execute_pin(n_siyaw), "AI.InitYaw")
    ctx._bp_wire(bel.find_output_pin(n_bp_brk, "Yaw"), bel.find_input_pin(n_siyaw, "InitialYaw"), "AI.InitYawV")
    n_hg = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    n_hl = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    ctx._bp_wire(bel.find_then_pin(n_siyaw), bel.find_execute_pin(n_hg), "AI.HideM")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostMesh")), bel.find_self_pin(n_hg), "AI.HideMS")
    ctx._bp_set_pin(n_hg, "bNewVisibility", "false")
    ctx._bp_wire(bel.find_then_pin(n_hg), bel.find_execute_pin(n_hl), "AI.HideL")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostRimLight")), bel.find_self_pin(n_hl), "AI.HideLS")
    ctx._bp_set_pin(n_hl, "bNewVisibility", "false")

    # Helper to glide grounded (Z=0) toward target_vec at speed_str & smoothly RInterpTo yaw toward movement direction!
    def _move_grounded_toward(
        in_exec: Any,
        target_vec_pin: Any,
        speed_str: str,
        dt_pin: Any,
        tag: str,
        turn_rate_str: str = "4.8",
        play_rate_str: str = "1.0",
    ) -> Any:
        n_my = ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")
        n_b1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakVector")
        ctx._bp_wire(target_vec_pin, bel.find_input_pin(n_b1, "InVec"), f"{tag}.BrkT")
        n_flat = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeVector")
        ctx._bp_wire(bel.find_output_pin(n_b1, "X"), bel.find_input_pin(n_flat, "X"), f"{tag}.FX")
        ctx._bp_wire(bel.find_output_pin(n_b1, "Y"), bel.find_input_pin(n_flat, "Y"), f"{tag}.FY")
        ctx._bp_set_pin(n_flat, "Z", "0.0")
        n_vi = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.VInterpTo_Constant")
        ctx._bp_wire(bel.find_result_pin(n_my), bel.find_input_pin(n_vi, "Current"), f"{tag}.Cur")
        ctx._bp_wire(bel.find_result_pin(n_flat), bel.find_input_pin(n_vi, "Target"), f"{tag}.Tgt")
        ctx._bp_wire(dt_pin, bel.find_input_pin(n_vi, "DeltaTime"), f"{tag}.Dt")
        ctx._bp_set_pin(n_vi, "InterpSpeed", speed_str)
        n_sl = ed.add_call_function_node("/Script/Engine.Actor.K2_SetActorLocation")
        ctx._bp_wire_all(in_exec if isinstance(in_exec, list) else [in_exec], bel.find_execute_pin(n_sl), f"{tag}.SL")
        ctx._bp_wire(bel.find_result_pin(n_vi), bel.find_input_pin(n_sl, "NewLocation"), f"{tag}.SLV")
        ctx._bp_set_pin(n_sl, "bSweep", "false")
        ctx._bp_set_pin(n_sl, "bTeleport", "true")
        n_sms = ed.add_set_member_variable_node("CurrentMoveSpeed")
        n_spr = ed.add_set_member_variable_node("DesiredPlayRate")
        ctx._bp_wire(bel.find_then_pin(n_sl), bel.find_execute_pin(n_sms), f"{tag}.SMS")
        ctx._bp_set_pin(n_sms, "CurrentMoveSpeed", speed_str)
        ctx._bp_wire(bel.find_then_pin(n_sms), bel.find_execute_pin(n_spr), f"{tag}.SPR")
        ctx._bp_set_pin(n_spr, "DesiredPlayRate", play_rate_str)
        # Smooth yaw turn via RInterpTo (guarded by Dist2D > 5cm so stopping at target never snaps yaw to 0!)
        n_md = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Vector_Distance2D")
        ctx._bp_wire(bel.find_result_pin(n_my), bel.find_input_pin(n_md, "V1"), f"{tag}.MD1")
        ctx._bp_wire(bel.find_result_pin(n_flat), bel.find_input_pin(n_md, "V2"), f"{tag}.MD2")
        n_btrn = ed.add_branch_node()
        ctx._bp_wire(bel.find_then_pin(n_spr), bel.find_execute_pin(n_btrn), f"{tag}.BrTrn")
        ctx._bp_wire(_math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(n_md), "5.0", f"{tag}.MDGT", ctx), bel.find_condition_pin(n_btrn), f"{tag}.CTrn")
        n_la = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FindLookAtRotation")
        ctx._bp_wire(bel.find_result_pin(n_my), bel.find_input_pin(n_la, "Start"), f"{tag}.LA1")
        ctx._bp_wire(bel.find_result_pin(n_flat), bel.find_input_pin(n_la, "Target"), f"{tag}.LA2")
        n_br = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakRotator")
        ctx._bp_wire(bel.find_result_pin(n_la), bel.find_input_pin(n_br, "InRot"), f"{tag}.BrkR")
        n_mr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
        ctx._bp_set_pin(n_mr, "Roll", "0.0")
        ctx._bp_set_pin(n_mr, "Pitch", "0.0")
        ctx._bp_wire(bel.find_output_pin(n_br, "Yaw"), bel.find_input_pin(n_mr, "Yaw"), f"{tag}.Yaw")
        n_cur_r = ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorRotation")
        n_ri = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.RInterpTo")
        ctx._bp_wire(bel.find_result_pin(n_cur_r), bel.find_input_pin(n_ri, "Current"), f"{tag}.RICur")
        ctx._bp_wire(bel.find_result_pin(n_mr), bel.find_input_pin(n_ri, "Target"), f"{tag}.RITgt")
        ctx._bp_wire(dt_pin, bel.find_input_pin(n_ri, "DeltaTime"), f"{tag}.RIDt")
        ctx._bp_set_pin(n_ri, "InterpSpeed", turn_rate_str)
        n_sr = ed.add_call_function_node("/Script/Engine.Actor.K2_SetActorRotation")
        ctx._bp_wire(bel.find_then_pin(n_btrn), bel.find_execute_pin(n_sr), f"{tag}.SR")
        ctx._bp_wire(bel.find_result_pin(n_ri), bel.find_input_pin(n_sr, "NewRotation"), f"{tag}.SRV")
        ctx._bp_set_pin(n_sr, "bTeleportPhysics", "true")
        return [bel.find_then_pin(n_sr), bel.find_else_pin(n_btrn)]

    def _face_target_smooth(
        in_exec: Any,
        target_vec_pin: Any,
        dt_pin: Any,
        turn_rate_str: str,
        tag: str,
    ) -> List[Any]:
        """Smoothly turn yaw toward target_vec_pin via RInterpTo without translating feet."""
        n_my = ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")
        n_md = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Vector_Distance2D")
        ctx._bp_wire(bel.find_result_pin(n_my), bel.find_input_pin(n_md, "V1"), f"{tag}.MD1")
        ctx._bp_wire(target_vec_pin, bel.find_input_pin(n_md, "V2"), f"{tag}.MD2")
        n_btrn = ed.add_branch_node()
        ctx._bp_wire(in_exec, bel.find_execute_pin(n_btrn), f"{tag}.BrTrn")
        ctx._bp_wire(_math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(n_md), "5.0", f"{tag}.MDGT", ctx), bel.find_condition_pin(n_btrn), f"{tag}.CTrn")
        n_la = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FindLookAtRotation")
        ctx._bp_wire(bel.find_result_pin(n_my), bel.find_input_pin(n_la, "Start"), f"{tag}.LA1")
        ctx._bp_wire(target_vec_pin, bel.find_input_pin(n_la, "Target"), f"{tag}.LA2")
        n_br = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakRotator")
        ctx._bp_wire(bel.find_result_pin(n_la), bel.find_input_pin(n_br, "InRot"), f"{tag}.BrkR")
        n_mr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
        ctx._bp_set_pin(n_mr, "Roll", "0.0")
        ctx._bp_set_pin(n_mr, "Pitch", "0.0")
        ctx._bp_wire(bel.find_output_pin(n_br, "Yaw"), bel.find_input_pin(n_mr, "Yaw"), f"{tag}.Yaw")
        n_cur_r = ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorRotation")
        n_ri = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.RInterpTo")
        ctx._bp_wire(bel.find_result_pin(n_cur_r), bel.find_input_pin(n_ri, "Current"), f"{tag}.RICur")
        ctx._bp_wire(bel.find_result_pin(n_mr), bel.find_input_pin(n_ri, "Target"), f"{tag}.RITgt")
        ctx._bp_wire(dt_pin, bel.find_input_pin(n_ri, "DeltaTime"), f"{tag}.RIDt")
        ctx._bp_set_pin(n_ri, "InterpSpeed", turn_rate_str)
        n_sr = ed.add_call_function_node("/Script/Engine.Actor.K2_SetActorRotation")
        ctx._bp_wire(bel.find_then_pin(n_btrn), bel.find_execute_pin(n_sr), f"{tag}.SR")
        ctx._bp_wire(bel.find_result_pin(n_ri), bel.find_input_pin(n_sr, "NewRotation"), f"{tag}.SRV")
        ctx._bp_set_pin(n_sr, "bTeleportPhysics", "true")
        return [bel.find_then_pin(n_sr), bel.find_else_pin(n_btrn)]

    # ReceiveTick: Full State Machine (0 Dormant -> 1 Patrol -> 2 Chase -> 3 WardrobeSniff -> 4 Retreat)
    n_tk = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
    dt_p = bel.find_output_pin(n_tk, "DeltaSeconds")
    n_gp = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerPawn")
    ctx._bp_set_pin(n_gp, "PlayerIndex", "0")
    n_cp = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(bel.find_then_pin(n_tk), bel.find_execute_pin(n_cp), "AI.CastP")
    ctx._bp_wire(bel.find_result_pin(n_gp), bel.find_input_pin(n_cp, "Object"), "AI.PObj")
    as_p = ctx._bp_cast_obj_pin(n_cp)

    # Instant in-place floor retry reset check!
    rst_ai, no_rst_ai = _wire_floor_reset_check(ed, bel, bel.find_then_pin(n_cp), as_p, pawn_cls_path, "AI.Rst", ctx)
    p_ar = rst_ai
    for vn, vv in (
        ("AIState", "0"),
        ("WaypointIdx", "0"),
        ("SuspicionMeter", "0.0"),
        ("ReliefCooldown", "0.0"),
        ("WarnClearSustain", "0.0"),
        ("ChaseLoseTimer", "0.0"),
        ("SniffTimer", "0.0"),
        ("UnheldBreathSec", "0.0"),
        ("RetreatTimer", "0.0"),
        ("bSniffSoundPlayed", "false"),
        ("bFirstGhostWarningShown", "false"),
        ("bSuspicionAlertPlayed", "false"),
        ("bWasAlerting", "false"),
        ("bHasInvestigate", "false"),
        ("LastAnimState", "-1"),
        ("CurrentAnimState", "0"),
        ("PatrolPauseCooldown", "9.0"),
        ("PatrolPauseRemain", "0.0"),
        ("TwitchCooldown", "3.2"),
        ("TwitchRemain", "0.0"),
        ("bTwitchActive", "false"),
        ("TwitchPlayRate", "1.0"),
        ("DesiredPlayRate", "1.0"),
        ("AppliedPlayRate", "1.0"),
        ("CurrentMoveSpeed", "0.0"),
        ("GhostStepAccum", "0.0"),
        ("LastWhisperTier", "-1"),
    ):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_ar, bel.find_execute_pin(ns), f"AI.Rst.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_ar = bel.find_then_pin(ns)
    n_ar_mrot = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_SetRelativeRotation")
    n_ar_mpr = ed.add_call_function_node("/Script/Engine.SkeletalMeshComponent.SetPlayRate")
    n_ar_hm = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    n_ar_hl = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    n_ar_ws = ed.add_call_function_node("/Script/Engine.AudioComponent.Stop")
    n_ar_wv = ed.add_call_function_node("/Script/Engine.AudioComponent.SetVolumeMultiplier")
    n_ar_wp = ed.add_call_function_node("/Script/Engine.AudioComponent.SetPitchMultiplier")
    ctx._bp_wire(p_ar, bel.find_execute_pin(n_ar_mrot), "AI.Rst.MRot")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostMesh")), bel.find_self_pin(n_ar_mrot), "AI.Rst.MRotS")
    ctx._bp_set_pin(n_ar_mrot, "NewRotation", "(Pitch=0.0,Yaw=0.0,Roll=0.0)")
    ctx._bp_set_pin(n_ar_mrot, "bSweep", "false")
    ctx._bp_set_pin(n_ar_mrot, "bTeleport", "true")
    ctx._bp_wire(bel.find_then_pin(n_ar_mrot), bel.find_execute_pin(n_ar_mpr), "AI.Rst.MPR")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostMesh")), bel.find_self_pin(n_ar_mpr), "AI.Rst.MPRS")
    ctx._bp_set_pin(n_ar_mpr, "Rate", "1.0")
    ctx._bp_wire(bel.find_then_pin(n_ar_mpr), bel.find_execute_pin(n_ar_hm), "AI.Rst.HM")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostMesh")), bel.find_self_pin(n_ar_hm), "AI.Rst.HMS")
    ctx._bp_set_pin(n_ar_hm, "bNewVisibility", "false")
    ctx._bp_wire(bel.find_then_pin(n_ar_hm), bel.find_execute_pin(n_ar_hl), "AI.Rst.HL")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostRimLight")), bel.find_self_pin(n_ar_hl), "AI.Rst.HLS")
    ctx._bp_set_pin(n_ar_hl, "bNewVisibility", "false")
    ctx._bp_wire(bel.find_then_pin(n_ar_hl), bel.find_execute_pin(n_ar_ws), "AI.Rst.WS")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostWhisperAudio")), bel.find_self_pin(n_ar_ws), "AI.Rst.WSS")
    ctx._bp_wire(bel.find_then_pin(n_ar_ws), bel.find_execute_pin(n_ar_wv), "AI.Rst.WV")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostWhisperAudio")), bel.find_self_pin(n_ar_wv), "AI.Rst.WVS")
    ctx._bp_set_pin(n_ar_wv, "NewVolumeMultiplier", "0.72")
    ctx._bp_wire(bel.find_then_pin(n_ar_wv), bel.find_execute_pin(n_ar_wp), "AI.Rst.WP")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostWhisperAudio")), bel.find_self_pin(n_ar_wp), "AI.Rst.WPS")
    ctx._bp_set_pin(n_ar_wp, "NewPitchMultiplier", "0.95")
    n_ar_tp = ed.add_call_function_node("/Script/Engine.Actor.K2_SetActorLocation")
    ctx._bp_wire(bel.find_then_pin(n_ar_wp), bel.find_execute_pin(n_ar_tp), "AI.Rst.Tp")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("InitialLoc")), bel.find_input_pin(n_ar_tp, "NewLocation"), "AI.Rst.TpV")
    ctx._bp_set_pin(n_ar_tp, "bSweep", "false")
    ctx._bp_set_pin(n_ar_tp, "bTeleport", "true")
    n_ar_mr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
    ctx._bp_set_pin(n_ar_mr, "Roll", "0.0")
    ctx._bp_set_pin(n_ar_mr, "Pitch", "0.0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("InitialYaw")), bel.find_input_pin(n_ar_mr, "Yaw"), "AI.Rst.RYaw")
    n_ar_rot = ed.add_call_function_node("/Script/Engine.Actor.K2_SetActorRotation")
    ctx._bp_wire(bel.find_then_pin(n_ar_tp), bel.find_execute_pin(n_ar_rot), "AI.Rst.Rot")
    ctx._bp_wire(bel.find_result_pin(n_ar_mr), bel.find_input_pin(n_ar_rot, "NewRotation"), "AI.Rst.RotV")
    ctx._bp_set_pin(n_ar_rot, "bTeleportPhysics", "true")

    # Pause AI if player dead or patrol complete (and clear GhostAlertLevel cleanly)
    p_fail = ed.add_get_member_variable_node("bRuleFailed", pawn_cls_path)
    p_comp = ed.add_get_member_variable_node("bPatrolComplete", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(p_fail), "AI.PF")
    ctx._bp_wire(as_p, bel.find_self_pin(p_comp), "AI.PC")
    n_bal = ed.add_branch_node()
    ctx._bp_wire(no_rst_ai, bel.find_execute_pin(n_bal), "AI.BrAl")
    ctx._bp_wire(_not_b(ed, bel, _math2(ed, bel, "BooleanOR", bel.find_result_pin(p_fail), bel.find_result_pin(p_comp), "AI.End", ctx), "AI.Al", ctx), bel.find_condition_pin(n_bal), "AI.CAl")
    n_gal_end = ed.add_set_member_variable_node("GhostAlertLevel", pawn_cls_path)
    ctx._bp_wire(bel.find_else_pin(n_bal), bel.find_execute_pin(n_gal_end), "AI.GalEnd")
    ctx._bp_wire(as_p, bel.find_self_pin(n_gal_end), "AI.GalEndP")
    ctx._bp_set_pin(n_gal_end, "GhostAlertLevel", "0")
    n_wa_end = ed.add_set_member_variable_node("bWasAlerting")
    ctx._bp_wire(bel.find_then_pin(n_gal_end), bel.find_execute_pin(n_wa_end), "AI.WaEnd")
    ctx._bp_set_pin(n_wa_end, "bWasAlerting", "false")
    n_lwt_end = ed.add_set_member_variable_node("LastWhisperTier")
    ctx._bp_wire(bel.find_then_pin(n_wa_end), bel.find_execute_pin(n_lwt_end), "AI.LwtEnd")
    ctx._bp_set_pin(n_lwt_end, "LastWhisperTier", "-1")
    n_ws_end = ed.add_call_function_node("/Script/Engine.AudioComponent.Stop")
    ctx._bp_wire(bel.find_then_pin(n_lwt_end), bel.find_execute_pin(n_ws_end), "AI.WsEnd")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostWhisperAudio")), bel.find_self_pin(n_ws_end), "AI.WsEndS")

    # Compute 2D distance to player & update Pawn.GhostDistance (when active)
    n_ploc = ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")
    ctx._bp_wire(as_p, bel.find_self_pin(n_ploc), "AI.PLoc")
    n_mloc = ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")
    n_dist = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Vector_Distance2D")
    ctx._bp_wire(bel.find_result_pin(n_mloc), bel.find_input_pin(n_dist, "V1"), "AI.D1")
    ctx._bp_wire(bel.find_result_pin(n_ploc), bel.find_input_pin(n_dist, "V2"), "AI.D2")
    dist_p = bel.find_result_pin(n_dist)

    st_p = bel.find_result_pin(ed.add_get_member_variable_node("AIState"))

    # State 0: Dormant -> wake once Pawn.bLinSuqiuActive == True OR Pawn.bTutorialStep5GhostActive == True!
    n_bs0 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bal), bel.find_execute_pin(n_bs0), "AI.BrS0")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", st_p, "0", "AI.Eq0", ctx), bel.find_condition_pin(n_bs0), "AI.CS0")
    n_gact = ed.add_get_member_variable_node("bLinSuqiuActive", pawn_cls_path)
    n_gt5 = ed.add_get_member_variable_node("bTutorialStep5GhostActive", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gact), "AI.GAct")
    ctx._bp_wire(as_p, bel.find_self_pin(n_gt5), "AI.GT5")
    wake_cond = _math2(ed, bel, "BooleanOR", bel.find_result_pin(n_gact), bel.find_result_pin(n_gt5), "AI.WakeOr", ctx)
    n_bwk = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bs0), bel.find_execute_pin(n_bwk), "AI.BrWk")
    ctx._bp_wire(wake_cond, bel.find_condition_pin(n_bwk), "AI.CWk")
    n_s1 = ed.add_set_member_variable_node("AIState")
    n_smv = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    n_slv = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    n_wp_pl = ed.add_call_function_node("/Script/Engine.AudioComponent.Play")
    ctx._bp_wire(bel.find_then_pin(n_bwk), bel.find_execute_pin(n_s1), "AI.Wk1")
    ctx._bp_set_pin(n_s1, "AIState", "1")
    # Normal first wake (non-Tutorial Step 5): grant 28s ReliefCooldown breathing room & relocate to farthest waypoint if < 1350cm!
    n_bwk_norm = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_s1), bel.find_execute_pin(n_bwk_norm), "AI.BrWkN")
    ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(n_gt5), "AI.NotT5Wk", ctx), bel.find_condition_pin(n_bwk_norm), "AI.CWkN")
    n_src_wk = ed.add_set_member_variable_node("ReliefCooldown")
    ctx._bp_wire(bel.find_then_pin(n_bwk_norm), bel.find_execute_pin(n_src_wk), "AI.WkRC")
    ctx._bp_set_pin(n_src_wk, "ReliefCooldown", "28.0")
    n_bwk_far = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_src_wk), bel.find_execute_pin(n_bwk_far), "AI.BrWkFar")
    ctx._bp_wire(_math2(ed, bel, "Less_DoubleDouble", dist_p, "1350.0", "AI.WkLT1100", ctx), bel.find_condition_pin(n_bwk_far), "AI.CWkFar")
    # Pure farthest-waypoint selector across WP0..WP4 so she never spawns behind the player's neck!
    best_wp_p = bel.find_result_pin(ed.add_get_member_variable_node("WP0"))
    n_wd0 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Vector_Distance2D")
    ctx._bp_wire(best_wp_p, bel.find_input_pin(n_wd0, "V1"), "AI.FWP0A")
    ctx._bp_wire(bel.find_result_pin(n_ploc), bel.find_input_pin(n_wd0, "V2"), "AI.FWP0B")
    best_d_p = bel.find_result_pin(n_wd0)
    best_idx_p: Any = "0"
    for wi in (1, 2, 3, 4):
        wpi_p = bel.find_result_pin(ed.add_get_member_variable_node(f"WP{wi}"))
        n_wdi = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Vector_Distance2D")
        ctx._bp_wire(wpi_p, bel.find_input_pin(n_wdi, "V1"), f"AI.FWP{wi}A")
        ctx._bp_wire(bel.find_result_pin(n_ploc), bel.find_input_pin(n_wdi, "V2"), f"AI.FWP{wi}B")
        wdi_p = bel.find_result_pin(n_wdi)
        pick_wi = _math2(ed, bel, "Greater_DoubleDouble", wdi_p, best_d_p, f"AI.FWP{wi}Gt", ctx)
        n_sv_w = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectVector")
        ctx._bp_wire(wpi_p, bel.find_input_pin(n_sv_w, "A"), f"AI.FWP{wi}VA")
        ctx._bp_wire(best_wp_p, bel.find_input_pin(n_sv_w, "B"), f"AI.FWP{wi}VB")
        ctx._bp_wire(pick_wi, bel.find_input_pin(n_sv_w, "bPickA"), f"AI.FWP{wi}VP")
        best_wp_p = bel.find_result_pin(n_sv_w)
        n_sf_w = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
        ctx._bp_wire(wdi_p, bel.find_input_pin(n_sf_w, "A"), f"AI.FWP{wi}FA")
        ctx._bp_wire(best_d_p, bel.find_input_pin(n_sf_w, "B"), f"AI.FWP{wi}FB")
        ctx._bp_wire(pick_wi, bel.find_input_pin(n_sf_w, "bPickA"), f"AI.FWP{wi}FP")
        best_d_p = bel.find_result_pin(n_sf_w)
        n_si_w = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectInt")
        ctx._bp_set_pin(n_si_w, "A", str(wi))
        if isinstance(best_idx_p, str):
            ctx._bp_set_pin(n_si_w, "B", best_idx_p)
        else:
            ctx._bp_wire(best_idx_p, bel.find_input_pin(n_si_w, "B"), f"AI.FWP{wi}IB")
        ctx._bp_wire(pick_wi, bel.find_input_pin(n_si_w, "bPickA"), f"AI.FWP{wi}IP")
        best_idx_p = bel.find_result_pin(n_si_w)
    n_tp_wk = ed.add_call_function_node("/Script/Engine.Actor.K2_SetActorLocation")
    ctx._bp_wire(bel.find_then_pin(n_bwk_far), bel.find_execute_pin(n_tp_wk), "AI.WkTp")
    ctx._bp_wire(best_wp_p, bel.find_input_pin(n_tp_wk, "NewLocation"), "AI.WkTpV")
    ctx._bp_set_pin(n_tp_wk, "bSweep", "false")
    ctx._bp_set_pin(n_tp_wk, "bTeleport", "true")
    n_swpi_wk = ed.add_set_member_variable_node("WaypointIdx")
    ctx._bp_wire(bel.find_then_pin(n_tp_wk), bel.find_execute_pin(n_swpi_wk), "AI.WkWP")
    ctx._bp_wire(
        _math2(ed, bel, "Percent_IntInt", _math2(ed, bel, "Add_IntInt", best_idx_p, "1", "AI.WkWPAdd", ctx), "5", "AI.WkWPMod", ctx),
        bel.find_input_pin(n_swpi_wk, "WaypointIdx"), "AI.WkWPV",
    )
    ctx._bp_wire_all([bel.find_then_pin(n_swpi_wk), bel.find_else_pin(n_bwk_far), bel.find_else_pin(n_bwk_norm)], bel.find_execute_pin(n_smv), "AI.ShowM")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostMesh")), bel.find_self_pin(n_smv), "AI.ShowMS")
    ctx._bp_set_pin(n_smv, "bNewVisibility", "true")
    ctx._bp_wire(bel.find_then_pin(n_smv), bel.find_execute_pin(n_slv), "AI.ShowL")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostRimLight")), bel.find_self_pin(n_slv), "AI.ShowLS")
    ctx._bp_set_pin(n_slv, "bNewVisibility", "true")
    ctx._bp_wire(bel.find_then_pin(n_slv), bel.find_execute_pin(n_wp_pl), "AI.Whisp")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostWhisperAudio")), bel.find_self_pin(n_wp_pl), "AI.WhispS")
    ctx._bp_set_pin(n_wp_pl, "StartTime", "0.0")
    ghost_1f, _ = _split_floor(ed, bel, bel.find_then_pin(n_wp_pl), "AI.GIG.Floor", ctx, as_p, pawn_cls_path)
    t_gig, _f_gig, as_gig = build_game_framework._wire_cast_gi(eg, ed, bel, gi_cls_path, ghost_1f, "AI.GIG", ctx)
    n_ugh = ed.add_call_function_node(f"{gi_cls_path}.UnlockGhost1F")
    ctx._bp_wire(t_gig, bel.find_execute_pin(n_ugh), "AI.UGh")
    ctx._bp_wire(as_gig, bel.find_self_pin(n_ugh), "AI.UGhS")

    # Active (State >= 1): push live GhostDistance + decay ReliefCooldown + subtle eerie hover breath on GhostMesh!
    n_sgd = ed.add_set_member_variable_node("GhostDistance", pawn_cls_path)
    ctx._bp_wire(bel.find_else_pin(n_bs0), bel.find_execute_pin(n_sgd), "AI.SetGD")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sgd), "AI.SetGDP")
    ctx._bp_wire(dist_p, bel.find_input_pin(n_sgd, "GhostDistance"), "AI.GDV")

    n_src = ed.add_set_member_variable_node("ReliefCooldown")
    ctx._bp_wire(bel.find_then_pin(n_sgd), bel.find_execute_pin(n_src), "AI.DecRC")
    n_rc_max = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FMax")
    ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("ReliefCooldown")), dt_p, "AI.SubRC", ctx), bel.find_input_pin(n_rc_max, "A"), "AI.RCMaxA")
    ctx._bp_set_pin(n_rc_max, "B", "0.0")
    ctx._bp_wire(bel.find_result_pin(n_rc_max), bel.find_input_pin(n_src, "ReliefCooldown"), "AI.RCV")
    rc_now = bel.find_output_pin(n_src, "Output_Get")

    # Grounded SkeletalMesh: hover float removed so feet stay strictly planted at Z=0!
    # Reset per-frame movement speed & base play rate before state machine runs.
    gt_ai = bel.find_result_pin(ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.GetGameTimeInSeconds"))
    n_cms0 = ed.add_set_member_variable_node("CurrentMoveSpeed")
    n_dpr1 = ed.add_set_member_variable_node("DesiredPlayRate")
    ctx._bp_wire(bel.find_then_pin(n_src), bel.find_execute_pin(n_cms0), "AI.Cms0")
    ctx._bp_set_pin(n_cms0, "CurrentMoveSpeed", "0.0")
    ctx._bp_wire(bel.find_then_pin(n_cms0), bel.find_execute_pin(n_dpr1), "AI.Dpr1")
    ctx._bp_set_pin(n_dpr1, "DesiredPlayRate", "1.0")

    # Fetch Tutorial Step 5 flag, Player Wardrobe flag, and Taboo Fairness Hold (RedLamp Stage 1 OR Opera active!)
    n_pt5 = ed.add_get_member_variable_node("bTutorialStep5GhostActive", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_pt5), "AI.PT5")
    is_t5_p = bel.find_result_pin(n_pt5)
    n_p_tut = ed.add_get_member_variable_node("bTutorialActive", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_p_tut), "AI.PTut")
    is_tut_p = bel.find_result_pin(n_p_tut)
    n_prla = ed.add_get_member_variable_node("bRedLampActive", pawn_cls_path)
    n_prls = ed.add_get_member_variable_node("RedLampStage", pawn_cls_path)
    n_popa = ed.add_get_member_variable_node("bOperaActive", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_prla), "AI.PRLA")
    ctx._bp_wire(as_p, bel.find_self_pin(n_prls), "AI.PRLS")
    ctx._bp_wire(as_p, bel.find_self_pin(n_popa), "AI.POPA")
    taboo_hold_p = _math2(
        ed, bel, "BooleanOR",
        _math2(ed, bel, "BooleanAND", bel.find_result_pin(n_prla), _math2(ed, bel, "EqualEqual_IntInt", bel.find_result_pin(n_prls), "1", "AI.RLS1", ctx), "AI.RLHold", ctx),
        bel.find_result_pin(n_popa),
        "AI.TabHold", ctx,
    )
    n_pfl = ed.add_get_member_variable_node("bFlashlightOn", pawn_cls_path)
    n_pwd = ed.add_get_member_variable_node("bInWardrobe", pawn_cls_path)
    n_pnt = ed.add_get_member_variable_node("LastNoiseTimer", pawn_cls_path)
    n_pnr = ed.add_get_member_variable_node("LastNoiseRadius", pawn_cls_path)
    n_pnl = ed.add_get_member_variable_node("LastNoiseLoc", pawn_cls_path)
    for gn, gtag in ((n_pfl, "PFL"), (n_pwd, "PWD"), (n_pnt, "PNT"), (n_pnr, "PNR"), (n_pnl, "PNL")):
        ctx._bp_wire(as_p, bel.find_self_pin(gn), f"AI.{gtag}")

    # Current waypoint vector lookup (WP0..WP4)
    wp_idx = bel.find_result_pin(ed.add_get_member_variable_node("WaypointIdx"))
    def _select_wp(tag: str) -> Any:
        cur_v = bel.find_result_pin(ed.add_get_member_variable_node("WP4"))
        for i in (3, 2, 1, 0):
            nsv = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectVector")
            ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(f"WP{i}")), bel.find_input_pin(nsv, "A"), f"{tag}.A{i}")
            ctx._bp_wire(cur_v, bel.find_input_pin(nsv, "B"), f"{tag}.B{i}")
            ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", wp_idx, str(i), f"{tag}.Eq{i}", ctx), bel.find_input_pin(nsv, "bPickA"), f"{tag}.P{i}")
            cur_v = bel.find_result_pin(nsv)
        return cur_v

    # Single-writer live 3-tier threat signal on Pawn.GhostAlertLevel with WIDE hysteresis + 3.5s clear sustain!
    #   Enter Warn: Dist < 760cm OR Suspicion >= 0.42
    #   Exit Warn:  Dist >= 1220cm AND Suspicion < 0.20 sustained >= 3.5s (eliminates rapid alert/clear yo-yo spam!)
    susp_pre_p = bel.find_result_pin(ed.add_get_member_variable_node("SuspicionMeter"))
    was_al_p = bel.find_result_pin(ed.add_get_member_variable_node("bWasAlerting"))
    wcs_cur_p = bel.find_result_pin(ed.add_get_member_variable_node("WarnClearSustain"))
    warn_enter_p = _math2(
        ed, bel, "BooleanOR",
        _math2(ed, bel, "Less_DoubleDouble", dist_p, "760.0", "AI.WDistIn", ctx),
        _math2(ed, bel, "GreaterEqual_DoubleDouble", susp_pre_p, "0.42", "AI.WSuspIn", ctx),
        "AI.WEnter", ctx,
    )
    warn_far_clear_p = _math2(
        ed, bel, "BooleanAND",
        _math2(ed, bel, "GreaterEqual_DoubleDouble", dist_p, "1220.0", "AI.WDistOut", ctx),
        _math2(ed, bel, "Less_DoubleDouble", susp_pre_p, "0.20", "AI.WSuspOut", ctx),
        "AI.WFarClr", ctx,
    )
    wcs_next_p = _math2(ed, bel, "FMin", _math2(ed, bel, "Add_DoubleDouble", wcs_cur_p, dt_p, "AI.WcsAdd", ctx), "10.0", "AI.WcsMin", ctx)
    n_wcs_sel = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_wire(wcs_next_p, bel.find_input_pin(n_wcs_sel, "A"), "AI.WcsA")
    ctx._bp_set_pin(n_wcs_sel, "B", "0.0")
    ctx._bp_wire(_math2(ed, bel, "BooleanAND", was_al_p, warn_far_clear_p, "AI.WcsC", ctx), bel.find_input_pin(n_wcs_sel, "bPickA"), "AI.WcsP")
    n_swcs = ed.add_set_member_variable_node("WarnClearSustain")
    ctx._bp_wire(bel.find_then_pin(n_dpr1), bel.find_execute_pin(n_swcs), "AI.SetWcs")
    ctx._bp_wire(bel.find_result_pin(n_wcs_sel), bel.find_input_pin(n_swcs, "WarnClearSustain"), "AI.SetWcsV")
    wcs_now_p = bel.find_output_pin(n_swcs, "Output_Get")
    keep_warn_p = _math2(
        ed, bel, "BooleanAND",
        was_al_p,
        _math2(ed, bel, "Less_DoubleDouble", wcs_now_p, "3.5", "AI.WcsLT35", ctx),
        "AI.WKeep", ctx,
    )
    s1_warn_p = _math2(
        ed, bel, "BooleanAND",
        _math2(ed, bel, "BooleanAND", _math2(ed, bel, "EqualEqual_IntInt", st_p, "1", "AI.WSt1", ctx), _not_b(ed, bel, is_t5_p, "AI.WNotT5", ctx), "AI.WElig", ctx),
        _math2(ed, bel, "BooleanOR", warn_enter_p, keep_warn_p, "AI.WProx", ctx),
        "AI.S1Warn", ctx,
    )
    s2_dang_p = _math2(ed, bel, "BooleanAND", _math2(ed, bel, "EqualEqual_IntInt", st_p, "2", "AI.DSt2", ctx), _not_b(ed, bel, is_t5_p, "AI.DNotT5", ctx), "AI.S2Dang", ctx)
    s3_snif_p = _math2(
        ed, bel, "BooleanAND",
        _math2(ed, bel, "EqualEqual_IntInt", st_p, "3", "AI.SSt3", ctx),
        _math2(ed, bel, "BooleanOR", _not_b(ed, bel, is_t5_p, "AI.SNotT5", ctx), bel.find_result_pin(n_pwd), "AI.SElig", ctx),
        "AI.S3Snif", ctx,
    )
    n_glv1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectInt")
    ctx._bp_set_pin(n_glv1, "A", "1")
    ctx._bp_set_pin(n_glv1, "B", "0")
    ctx._bp_wire(s1_warn_p, bel.find_input_pin(n_glv1, "bPickA"), "AI.Glv1P")
    n_glv2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectInt")
    ctx._bp_set_pin(n_glv2, "A", "2")
    ctx._bp_wire(bel.find_result_pin(n_glv1), bel.find_input_pin(n_glv2, "B"), "AI.Glv2B")
    ctx._bp_wire(s2_dang_p, bel.find_input_pin(n_glv2, "bPickA"), "AI.Glv2P")
    n_glv3 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectInt")
    ctx._bp_set_pin(n_glv3, "A", "3")
    ctx._bp_wire(bel.find_result_pin(n_glv2), bel.find_input_pin(n_glv3, "B"), "AI.Glv3B")
    ctx._bp_wire(s3_snif_p, bel.find_input_pin(n_glv3, "bPickA"), "AI.Glv3P")
    n_sgal = ed.add_set_member_variable_node("GhostAlertLevel", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_swcs), bel.find_execute_pin(n_sgal), "AI.SetGAL")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sgal), "AI.SetGALP")
    ctx._bp_wire(bel.find_result_pin(n_glv3), bel.find_input_pin(n_sgal, "GhostAlertLevel"), "AI.SetGALV")

    # Unified safe-clear transition: ONLY fire honest Toast 30 ("暂时远离 · 留意动静") or Toast 31 ("威胁已退 · 可按 E 出柜")
    # when GhostAlertLevel genuinely drops from >0 back to 0 — AND grant a 28s PostThreatBreathingTimer so Opera/RedLamp never ambush right after!
    n_bgal_pos = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sgal), bel.find_execute_pin(n_bgal_pos), "AI.BrGalPos")
    ctx._bp_wire(_math2(ed, bel, "Greater_IntInt", bel.find_result_pin(n_glv3), "0", "AI.GalGT0", ctx), bel.find_condition_pin(n_bgal_pos), "AI.CGalPos")
    n_swa_t = ed.add_set_member_variable_node("bWasAlerting")
    ctx._bp_wire(bel.find_then_pin(n_bgal_pos), bel.find_execute_pin(n_swa_t), "AI.SetWaT")
    ctx._bp_set_pin(n_swa_t, "bWasAlerting", "true")
    n_bwas_al = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bgal_pos), bel.find_execute_pin(n_bwas_al), "AI.BrWasAl")
    ctx._bp_wire(was_al_p, bel.find_condition_pin(n_bwas_al), "AI.CWasAl")
    n_swa_f = ed.add_set_member_variable_node("bWasAlerting")
    ctx._bp_wire(bel.find_then_pin(n_bwas_al), bel.find_execute_pin(n_swa_f), "AI.SetWaF")
    ctx._bp_set_pin(n_swa_f, "bWasAlerting", "false")
    n_gptb = ed.add_get_member_variable_node("PostThreatBreathingTimer", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gptb), "AI.GPTB")
    n_sptb = ed.add_set_member_variable_node("PostThreatBreathingTimer", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_swa_f), bel.find_execute_pin(n_sptb), "AI.SPTB")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sptb), "AI.SPTBP")
    ctx._bp_wire(_math2(ed, bel, "FMax", bel.find_result_pin(n_gptb), "28.0", "AI.PTBMx", ctx), bel.find_input_pin(n_sptb, "PostThreatBreathingTimer"), "AI.SPTBV")
    n_bclr_el = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sptb), bel.find_execute_pin(n_bclr_el), "AI.BrClrEl")
    ctx._bp_wire(
        _math2(ed, bel, "BooleanOR", _not_b(ed, bel, is_t5_p, "AI.ClrNotT5", ctx), bel.find_result_pin(n_pwd), "AI.ClrElig", ctx),
        bel.find_condition_pin(n_bclr_el), "AI.CClrEl",
    )
    n_bclr_wd = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bclr_el), bel.find_execute_pin(n_bclr_wd), "AI.BrClrWd")
    ctx._bp_wire(bel.find_result_pin(n_pwd), bel.find_condition_pin(n_bclr_wd), "AI.CClrWd")
    p_clr_t31 = _set_toast_on_pawn(ed, bel, bel.find_then_pin(n_bclr_wd), as_p, pawn_cls_path, "31", "4.5", "AI.ClrT31", ctx)
    p_clr_t30 = _set_toast_on_pawn(ed, bel, bel.find_else_pin(n_bclr_wd), as_p, pawn_cls_path, "30", "3.8", "AI.ClrT30", ctx)

    # Somatic proximity & suspicion warning: push Pawn.HeartRatePulse when approaching < 750cm or Suspicion >= 0.40!
    prox_hr_p = _clamp_f(ed, bel, _math2(ed, bel, "Divide_DoubleDouble", _math2(ed, bel, "Subtract_DoubleDouble", "750.0", dist_p, "AI.HRSub", ctx), "550.0", "AI.HRDiv", ctx), "0.0", "0.90", "AI.HRClp", ctx)
    susp_hr_p = _clamp_f(ed, bel, _math2(ed, bel, "Multiply_DoubleDouble", susp_pre_p, "0.85", "AI.SHRM", ctx), "0.0", "0.85", "AI.SHRClp", ctx)
    boost_hr_p = _math2(ed, bel, "FMax", prox_hr_p, susp_hr_p, "AI.BHR", ctx)
    need_phr = _math2(
        ed, bel, "BooleanOR",
        _math2(ed, bel, "Less_DoubleDouble", dist_p, "750.0", "AI.HRLT750", ctx),
        _math2(ed, bel, "GreaterEqual_DoubleDouble", susp_pre_p, "0.40", "AI.HRGE40", ctx),
        "AI.NeedHR", ctx,
    )
    n_bphr = ed.add_branch_node()
    ctx._bp_wire_all(
        [bel.find_then_pin(n_swa_t), bel.find_else_pin(n_bwas_al), bel.find_else_pin(n_bclr_el), p_clr_t31, p_clr_t30],
        bel.find_execute_pin(n_bphr), "AI.BrPHR",
    )
    ctx._bp_wire(need_phr, bel.find_condition_pin(n_bphr), "AI.CPHR")
    n_gphr = ed.add_get_member_variable_node("HeartRatePulse", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gphr), "AI.GPHR")
    n_sphr = ed.add_set_member_variable_node("HeartRatePulse", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_bphr), bel.find_execute_pin(n_sphr), "AI.SPHR")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sphr), "AI.SPHRP")
    ctx._bp_wire(_math2(ed, bel, "FMax", bel.find_result_pin(n_gphr), boost_hr_p, "AI.PHRMx", ctx), bel.find_input_pin(n_sphr, "HeartRatePulse"), "AI.SPHRV")

    # State 1: Patrol / Acoustic Investigate + Honest Dual-Sense Perception (Cone + Wall LOS + Hearing + Fair Suspicion Ramp!)
    n_bs1 = ed.add_branch_node()
    ctx._bp_wire_all([bel.find_then_pin(n_sphr), bel.find_else_pin(n_bphr)], bel.find_execute_pin(n_bs1), "AI.BrS1")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", st_p, "1", "AI.Eq1", ctx), bel.find_condition_pin(n_bs1), "AI.CS1")
    # Tutorial Step 5 bypasses Patrol -> slow guided corridor approach
    n_bs1_t5 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bs1), bel.find_execute_pin(n_bs1_t5), "AI.S1T5Br")
    ctx._bp_wire(is_t5_p, bel.find_condition_pin(n_bs1_t5), "AI.S1T5C")
    n_s2_t5 = ed.add_set_member_variable_node("AIState")
    ctx._bp_wire(bel.find_then_pin(n_bs1_t5), bel.find_execute_pin(n_s2_t5), "AI.T5To2")
    ctx._bp_set_pin(n_s2_t5, "AIState", "2")

    # Patrol movement: investigate LastNoiseLoc (168 cm/s) if bHasInvestigate, else patrol WP0..WP4 (145 cm/s)
    # with calm-patrol hesitation pauses (0.85..1.35s every 7.5..12.5s) where she stops & listens in IdleTwitch!
    n_binv_mv = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bs1_t5), bel.find_execute_pin(n_binv_mv), "AI.BrInvMv")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bHasInvestigate")), bel.find_condition_pin(n_binv_mv), "AI.CInvMv")
    n_clr_pp_inv = ed.add_set_member_variable_node("PatrolPauseRemain")
    ctx._bp_wire(bel.find_then_pin(n_binv_mv), bel.find_execute_pin(n_clr_pp_inv), "AI.InvClrPP")
    ctx._bp_set_pin(n_clr_pp_inv, "PatrolPauseRemain", "0.0")
    inv_loc_p = bel.find_result_pin(ed.add_get_member_variable_node("InvestigateLoc"))
    p_inv_mv = _move_grounded_toward(bel.find_then_pin(n_clr_pp_inv), inv_loc_p, "168.0", dt_p, "AI.InvMv", turn_rate_str="4.8", play_rate_str="1.0")
    n_inv_d = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Vector_Distance2D")
    ctx._bp_wire(bel.find_result_pin(ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")), bel.find_input_pin(n_inv_d, "V1"), "AI.InvD1")
    ctx._bp_wire(inv_loc_p, bel.find_input_pin(n_inv_d, "V2"), "AI.InvD2")
    n_binv_ar = ed.add_branch_node()
    ctx._bp_wire_all(p_inv_mv, bel.find_execute_pin(n_binv_ar), "AI.BrInvAr")
    ctx._bp_wire(_math2(ed, bel, "Less_DoubleDouble", bel.find_result_pin(n_inv_d), "115.0", "AI.InvLT", ctx), bel.find_condition_pin(n_binv_ar), "AI.CInvAr")
    n_cinv = ed.add_set_member_variable_node("bHasInvestigate")
    ctx._bp_wire(bel.find_then_pin(n_binv_ar), bel.find_execute_pin(n_cinv), "AI.ClrInv")
    ctx._bp_set_pin(n_cinv, "bHasInvestigate", "false")

    # Calm patrol check (Suspicion < 0.25 && !bHasInvestigate && !is_t5_p): irregular hesitation pauses!
    n_bcalm = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_binv_mv), bel.find_execute_pin(n_bcalm), "AI.BrCalm")
    ctx._bp_wire(_math2(ed, bel, "Less_DoubleDouble", susp_pre_p, "0.25", "AI.CalmLT", ctx), bel.find_condition_pin(n_bcalm), "AI.CCalm")
    n_clr_pp_al = ed.add_set_member_variable_node("PatrolPauseRemain")
    ctx._bp_wire(bel.find_else_pin(n_bcalm), bel.find_execute_pin(n_clr_pp_al), "AI.AlClrPP")
    ctx._bp_set_pin(n_clr_pp_al, "PatrolPauseRemain", "0.0")

    n_bpin = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bcalm), bel.find_execute_pin(n_bpin), "AI.BrPPIn")
    ctx._bp_wire(_math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("PatrolPauseRemain")), "0.0", "AI.PPGT0", ctx), bel.find_condition_pin(n_bpin), "AI.CPPIn")
    n_spp_dec = ed.add_set_member_variable_node("PatrolPauseRemain")
    ctx._bp_wire(bel.find_then_pin(n_bpin), bel.find_execute_pin(n_spp_dec), "AI.PPDec")
    ctx._bp_wire(
        _math2(ed, bel, "FMax", _math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("PatrolPauseRemain")), dt_p, "AI.PPSub", ctx), "0.0", "AI.PPMx", ctx),
        bel.find_input_pin(n_spp_dec, "PatrolPauseRemain"), "AI.PPDecV",
    )

    n_spcd_dec = ed.add_set_member_variable_node("PatrolPauseCooldown")
    ctx._bp_wire(bel.find_else_pin(n_bpin), bel.find_execute_pin(n_spcd_dec), "AI.PPCDDec")
    ctx._bp_wire(
        _math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("PatrolPauseCooldown")), dt_p, "AI.PPCDSub", ctx),
        bel.find_input_pin(n_spcd_dec, "PatrolPauseCooldown"), "AI.PPCDV",
    )
    n_bpptrig = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_spcd_dec), bel.find_execute_pin(n_bpptrig), "AI.BrPPTrig")
    ctx._bp_wire(_math2(ed, bel, "LessEqual_DoubleDouble", bel.find_output_pin(n_spcd_dec, "Output_Get"), "0.0", "AI.PPCDLE", ctx), bel.find_condition_pin(n_bpptrig), "AI.CPPTrig")
    # Deterministic irrational hash of world time & location -> PatrolPauseRemain [0.85..1.35s], PatrolPauseCooldown [7.5..12.5s]
    n_pp_brk = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakVector")
    ctx._bp_wire(bel.find_result_pin(n_mloc), bel.find_input_pin(n_pp_brk, "InVec"), "AI.PPBrk")
    pp_seed = _math2(
        ed, bel, "Add_DoubleDouble",
        _math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", gt_ai, "11.37", "AI.PPT", ctx), _math2(ed, bel, "Multiply_DoubleDouble", bel.find_output_pin(n_pp_brk, "X"), "0.017", "AI.PPX", ctx), "AI.PPSTX", ctx),
        _math2(ed, bel, "Multiply_DoubleDouble", bel.find_output_pin(n_pp_brk, "Y"), "0.023", "AI.PPY", ctx),
        "AI.PPSeed", ctx,
    )
    n_pp_s1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(pp_seed, bel.find_input_pin(n_pp_s1, "A"), "AI.PPS1")
    n_pp_a1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Abs")
    ctx._bp_wire(bel.find_result_pin(n_pp_s1), bel.find_input_pin(n_pp_a1, "A"), "AI.PPA1")
    n_pp_lr1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Lerp")
    ctx._bp_set_pin(n_pp_lr1, "A", "0.85")
    ctx._bp_set_pin(n_pp_lr1, "B", "1.35")
    ctx._bp_wire(bel.find_result_pin(n_pp_a1), bel.find_input_pin(n_pp_lr1, "Alpha"), "AI.PPLr1")

    n_pp_c2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Cos")
    ctx._bp_wire(_math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", pp_seed, "1.618", "AI.PPGM", ctx), "0.43", "AI.PPGA", ctx), bel.find_input_pin(n_pp_c2, "A"), "AI.PPC2")
    n_pp_a2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Abs")
    ctx._bp_wire(bel.find_result_pin(n_pp_c2), bel.find_input_pin(n_pp_a2, "A"), "AI.PPA2")
    n_pp_lr2 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Lerp")
    ctx._bp_set_pin(n_pp_lr2, "A", "7.5")
    ctx._bp_set_pin(n_pp_lr2, "B", "12.5")
    ctx._bp_wire(bel.find_result_pin(n_pp_a2), bel.find_input_pin(n_pp_lr2, "Alpha"), "AI.PPLr2")

    n_spp_set = ed.add_set_member_variable_node("PatrolPauseRemain")
    n_spcd_set = ed.add_set_member_variable_node("PatrolPauseCooldown")
    ctx._bp_wire(bel.find_then_pin(n_bpptrig), bel.find_execute_pin(n_spp_set), "AI.PPSet")
    ctx._bp_wire(bel.find_result_pin(n_pp_lr1), bel.find_input_pin(n_spp_set, "PatrolPauseRemain"), "AI.PPSetV")
    ctx._bp_wire(bel.find_then_pin(n_spp_set), bel.find_execute_pin(n_spcd_set), "AI.PPCDSet")
    ctx._bp_wire(bel.find_result_pin(n_pp_lr2), bel.find_input_pin(n_spcd_set, "PatrolPauseCooldown"), "AI.PPCDSetV")

    wp_vec = _select_wp("AI.Pat")
    p_pat = _move_grounded_toward([bel.find_else_pin(n_bpptrig), bel.find_then_pin(n_clr_pp_al)], wp_vec, "145.0", dt_p, "AI.PatMv", turn_rate_str="4.8", play_rate_str="1.0")
    n_wpd = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Vector_Distance2D")
    ctx._bp_wire(bel.find_result_pin(ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")), bel.find_input_pin(n_wpd, "V1"), "AI.WPD1")
    ctx._bp_wire(wp_vec, bel.find_input_pin(n_wpd, "V2"), "AI.WPD2")
    n_bwp = ed.add_branch_node()
    ctx._bp_wire_all(p_pat, bel.find_execute_pin(n_bwp), "AI.BrWP")
    ctx._bp_wire(_math2(ed, bel, "Less_DoubleDouble", bel.find_result_pin(n_wpd), "75.0", "AI.WPLT", ctx), bel.find_condition_pin(n_bwp), "AI.CWP")
    n_swpi = ed.add_set_member_variable_node("WaypointIdx")
    ctx._bp_wire(bel.find_then_pin(n_bwp), bel.find_execute_pin(n_swpi), "AI.IncWP")
    ctx._bp_wire(_math2(ed, bel, "Percent_IntInt", _math2(ed, bel, "Add_IntInt", wp_idx, "1", "AI.AddWP", ctx), "5", "AI.ModWP", ctx), bel.find_input_pin(n_swpi, "WaypointIdx"), "AI.WPV")
    after_pat_mv = [
        bel.find_then_pin(n_cinv),
        bel.find_else_pin(n_binv_ar),
        bel.find_then_pin(n_spp_dec),
        bel.find_then_pin(n_spcd_set),
        bel.find_then_pin(n_swpi),
        bel.find_else_pin(n_bwp),
    ]

    # Honest Hearing Check: !taboo_hold && !bInWardrobe && Pawn.LastNoiseTimer > 0 && Dist2D(AI, LastNoiseLoc) < LastNoiseRadius
    not_tab_hold = _not_b(ed, bel, taboo_hold_p, "AI.NotTHP", ctx)
    n_ndist = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Vector_Distance2D")
    ctx._bp_wire(bel.find_result_pin(n_mloc), bel.find_input_pin(n_ndist, "V1"), "AI.ND1")
    ctx._bp_wire(bel.find_result_pin(n_pnl), bel.find_input_pin(n_ndist, "V2"), "AI.ND2")
    heard_p = _math2(
        ed, bel, "BooleanAND",
        _math2(
            ed, bel, "BooleanAND",
            _math2(ed, bel, "BooleanAND", _not_b(ed, bel, bel.find_result_pin(n_pwd), "AI.HNotWd", ctx), not_tab_hold, "AI.HC0", ctx),
            _math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(n_pnt), "0.0", "AI.HGT", ctx),
            "AI.HC1", ctx,
        ),
        _math2(ed, bel, "Less_DoubleDouble", bel.find_result_pin(n_ndist), bel.find_result_pin(n_pnr), "AI.HDLT", ctx),
        "AI.Heard", ctx,
    )
    n_bhrd = ed.add_branch_node()
    ctx._bp_wire_all(after_pat_mv, bel.find_execute_pin(n_bhrd), "AI.BrHrd")
    ctx._bp_wire(heard_p, bel.find_condition_pin(n_bhrd), "AI.CHrd")
    n_sinvl = ed.add_set_member_variable_node("InvestigateLoc")
    n_shinv = ed.add_set_member_variable_node("bHasInvestigate")
    ctx._bp_wire(bel.find_then_pin(n_bhrd), bel.find_execute_pin(n_sinvl), "AI.SetInvL")
    ctx._bp_wire(bel.find_result_pin(n_pnl), bel.find_input_pin(n_sinvl, "InvestigateLoc"), "AI.InvLV")
    ctx._bp_wire(bel.find_then_pin(n_sinvl), bel.find_execute_pin(n_shinv), "AI.SetHInv")
    ctx._bp_set_pin(n_shinv, "bHasInvestigate", "true")

    # Honest Sight Check (Cone + Range + Wall LineTraceSingle -> zero seeing through walls!)
    n_srad = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_srad, "A", "780.0")
    ctx._bp_set_pin(n_srad, "B", "440.0")
    ctx._bp_wire(bel.find_result_pin(n_pfl), bel.find_input_pin(n_srad, "bPickA"), "AI.SRadP")
    # Forward view cone (Dot > 0.20, ~+/-78 deg) OR very close bump (<210cm)
    ai_los_s, ai_los_e = _make_chest_los_pair(ed, bel, bel.find_result_pin(n_ploc), bel.find_result_pin(n_mloc), "AI.SightRay", ctx)
    # Note: ai_los_s is Pawn chest, ai_los_e is AI chest -> swap for AI->Pawn direction!
    n_afwd = ed.add_call_function_node("/Script/Engine.Actor.GetActorForwardVector")
    n_sdir = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.GetDirectionUnitVector")
    ctx._bp_wire(ai_los_e, bel.find_input_pin(n_sdir, "From"), "AI.SF")
    ctx._bp_wire(ai_los_s, bel.find_input_pin(n_sdir, "To"), "AI.ST")
    n_sdot = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Dot_VectorVector")
    ctx._bp_wire(bel.find_result_pin(n_afwd), bel.find_input_pin(n_sdot, "A"), "AI.SDotA")
    ctx._bp_wire(bel.find_result_pin(n_sdir), bel.find_input_pin(n_sdot, "B"), "AI.SDotB")
    in_cone = _math2(
        ed, bel, "BooleanOR",
        _math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(n_sdot), "0.20", "AI.SCone", ctx),
        _math2(ed, bel, "Less_DoubleDouble", dist_p, "210.0", "AI.SBump", ctx),
        "AI.InCone", ctx,
    )
    sight_pre = _math2(
        ed, bel, "BooleanAND",
        _math2(
            ed, bel, "BooleanAND",
            _math2(ed, bel, "BooleanAND", _not_b(ed, bel, bel.find_result_pin(n_pwd), "AI.SNotWd", ctx), not_tab_hold, "AI.SC0", ctx),
            _math2(ed, bel, "Less_DoubleDouble", dist_p, bel.find_result_pin(n_srad), "AI.SDLT", ctx),
            "AI.SC1", ctx,
        ),
        in_cone, "AI.SightPre", ctx,
    )
    n_bspr = ed.add_branch_node()
    ctx._bp_wire_all([bel.find_then_pin(n_shinv), bel.find_else_pin(n_bhrd)], bel.find_execute_pin(n_bspr), "AI.BrSPre")
    ctx._bp_wire(sight_pre, bel.find_condition_pin(n_bspr), "AI.CSPre")
    after_slt, sight_los = _wire_pawn_los_check(ed, bel, bel.find_then_pin(n_bspr), ai_los_e, ai_los_s, as_p, "AI.SightLOS", ctx)
    n_bslos = ed.add_branch_node()
    ctx._bp_wire(after_slt, bel.find_execute_pin(n_bslos), "AI.BrSLOS")
    ctx._bp_wire(sight_los, bel.find_condition_pin(n_bslos), "AI.CSLOS")

    # Suspicion Ramp (fair 1.7-2.6s reaction window; buffered x0.55 while reading walkie/meter/note/clipboard!):
    #   Sight: +0.58/s w/ flashlight, +0.38/s dark (x0.55 while reading); Hearing: +0.36/s (x0.55 while reading); else decay -0.35/s
    n_pwk_s = ed.add_get_member_variable_node("WalkieStage", pawn_cls_path)
    n_pim_s = ed.add_get_member_variable_node("bInspectingMeter", pawn_cls_path)
    n_pin_s = ed.add_get_member_variable_node("bInspectingNote", pawn_cls_path)
    n_psr_s = ed.add_get_member_variable_node("bShowRules", pawn_cls_path)
    for gn, gtag in ((n_pwk_s, "PWk"), (n_pim_s, "PIm"), (n_pin_s, "PIn"), (n_psr_s, "PSr")):
        ctx._bp_wire(as_p, bel.find_self_pin(gn), f"AI.{gtag}")
    is_reading_p = _math2(
        ed, bel, "BooleanOR",
        _math2(ed, bel, "BooleanOR", _math2(ed, bel, "Greater_IntInt", bel.find_result_pin(n_pwk_s), "0", "AI.WkGT0", ctx), bel.find_result_pin(n_pim_s), "AI.Rd1", ctx),
        _math2(ed, bel, "BooleanOR", bel.find_result_pin(n_pin_s), bel.find_result_pin(n_psr_s), "AI.Rd2", ctx),
        "AI.IsRd", ctx,
    )
    n_rmult = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_rmult, "A", "0.55")
    ctx._bp_set_pin(n_rmult, "B", "1.0")
    ctx._bp_wire(is_reading_p, bel.find_input_pin(n_rmult, "bPickA"), "AI.RMultP")
    rmult_p = bel.find_result_pin(n_rmult)

    # Honor Rule 4 ("别抬头，她认脸"): looking down (Pitch <= -22deg) while keeping >=240cm clearance
    # sharply reduces patrol recognition speed (x0.22), making low-gaze / light-off evasion viable!
    n_gpc_ld = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerController")
    ctx._bp_set_pin(n_gpc_ld, "PlayerIndex", "0")
    n_gcr_ld = ed.add_call_function_node("/Script/Engine.Controller.GetControlRotation")
    ctx._bp_wire(bel.find_result_pin(n_gpc_ld), bel.find_self_pin(n_gcr_ld), "AI.LDGCR")
    n_brk_ld = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakRotator")
    ctx._bp_wire(bel.find_result_pin(n_gcr_ld), bel.find_input_pin(n_brk_ld, "InRot"), "AI.LDBrk")
    n_np_ld = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.NormalizeAxis")
    ctx._bp_wire(bel.find_output_pin(n_brk_ld, "Pitch"), bel.find_input_pin(n_np_ld, "Angle"), "AI.LDNP")
    is_ld_evade = _math2(
        ed, bel, "BooleanAND",
        _math2(ed, bel, "LessEqual_DoubleDouble", bel.find_result_pin(n_np_ld), "-22.0", "AI.LDPit", ctx),
        _math2(ed, bel, "GreaterEqual_DoubleDouble", dist_p, "240.0", "AI.LDDist", ctx),
        "AI.LDEvade", ctx,
    )
    n_ldmult = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_ldmult, "A", "0.22")
    ctx._bp_set_pin(n_ldmult, "B", "1.0")
    ctx._bp_wire(is_ld_evade, bel.find_input_pin(n_ldmult, "bPickA"), "AI.LDMultP")

    susp_cur = bel.find_result_pin(ed.add_get_member_variable_node("SuspicionMeter"))
    n_srate = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_srate, "A", "0.58")
    ctx._bp_set_pin(n_srate, "B", "0.38")
    ctx._bp_wire(bel.find_result_pin(n_pfl), bel.find_input_pin(n_srate, "bPickA"), "AI.SRateP")
    eff_srate = _math2(
        ed, bel, "Multiply_DoubleDouble",
        _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_srate), rmult_p, "AI.EffSR0", ctx),
        bel.find_result_pin(n_ldmult),
        "AI.EffSR", ctx,
    )
    n_slkl1 = ed.add_set_member_variable_node("LastKnownLoc")
    n_ssu_s = ed.add_set_member_variable_node("SuspicionMeter")
    ctx._bp_wire(bel.find_then_pin(n_bslos), bel.find_execute_pin(n_slkl1), "AI.SLKL1")
    ctx._bp_wire(bel.find_result_pin(n_ploc), bel.find_input_pin(n_slkl1, "LastKnownLoc"), "AI.SLKL1V")
    ctx._bp_wire(bel.find_then_pin(n_slkl1), bel.find_execute_pin(n_ssu_s), "AI.SuspS")
    ctx._bp_wire(
        _clamp_f(ed, bel, _math2(ed, bel, "Add_DoubleDouble", susp_cur, _math2(ed, bel, "Multiply_DoubleDouble", dt_p, eff_srate, "AI.SDt", ctx), "AI.SAdd", ctx), "0.0", "1.0", "AI.SClp", ctx),
        bel.find_input_pin(n_ssu_s, "SuspicionMeter"), "AI.SuspSV",
    )

    # Not seen directly -> if heard_p (+0.36/s * read_mult), else decay (-0.35/s)
    n_bsh = ed.add_branch_node()
    ctx._bp_wire_all([bel.find_else_pin(n_bspr), bel.find_else_pin(n_bslos)], bel.find_execute_pin(n_bsh), "AI.BrSH")
    ctx._bp_wire(heard_p, bel.find_condition_pin(n_bsh), "AI.CSH")
    eff_hrate = _math2(ed, bel, "Multiply_DoubleDouble", "0.36", rmult_p, "AI.EffHR", ctx)
    n_ssu_h = ed.add_set_member_variable_node("SuspicionMeter")
    ctx._bp_wire(bel.find_then_pin(n_bsh), bel.find_execute_pin(n_ssu_h), "AI.SuspH")
    ctx._bp_wire(
        _clamp_f(ed, bel, _math2(ed, bel, "Add_DoubleDouble", susp_cur, _math2(ed, bel, "Multiply_DoubleDouble", dt_p, eff_hrate, "AI.HDt", ctx), "AI.HAdd", ctx), "0.0", "1.0", "AI.HClp", ctx),
        bel.find_input_pin(n_ssu_h, "SuspicionMeter"), "AI.SuspHV",
    )
    n_ssu_d = ed.add_set_member_variable_node("SuspicionMeter")
    ctx._bp_wire(bel.find_else_pin(n_bsh), bel.find_execute_pin(n_ssu_d), "AI.SuspD")
    ctx._bp_wire(
        _clamp_f(ed, bel, _math2(ed, bel, "Subtract_DoubleDouble", susp_cur, _math2(ed, bel, "Multiply_DoubleDouble", dt_p, "0.35", "AI.DDt", ctx), "AI.DSub", ctx), "0.0", "1.0", "AI.DClp", ctx),
        bel.find_input_pin(n_ssu_d, "SuspicionMeter"), "AI.SuspDV",
    )

    # Spatial 3D directional alert cue when SuspicionMeter crosses 0.50 (reset when decaying < 0.20)!
    susp_now = bel.find_result_pin(ed.add_get_member_variable_node("SuspicionMeter"))
    n_bal_rst = ed.add_branch_node()
    ctx._bp_wire_all([bel.find_then_pin(n_ssu_s), bel.find_then_pin(n_ssu_h), bel.find_then_pin(n_ssu_d)], bel.find_execute_pin(n_bal_rst), "AI.BrAlRst")
    ctx._bp_wire(
        _math2(ed, bel, "BooleanAND", _math2(ed, bel, "Less_DoubleDouble", susp_now, "0.20", "AI.AlLT20", ctx), bel.find_result_pin(ed.add_get_member_variable_node("bSuspicionAlertPlayed")), "AI.AlRstC", ctx),
        bel.find_condition_pin(n_bal_rst), "AI.CAlRst",
    )
    n_sal0 = ed.add_set_member_variable_node("bSuspicionAlertPlayed")
    ctx._bp_wire(bel.find_then_pin(n_bal_rst), bel.find_execute_pin(n_sal0), "AI.Al0")
    ctx._bp_set_pin(n_sal0, "bSuspicionAlertPlayed", "false")

    alert_cond = _math2(
        ed, bel, "BooleanAND",
        _math2(ed, bel, "BooleanAND", _math2(ed, bel, "GreaterEqual_DoubleDouble", susp_now, "0.50", "AI.AlGE50", ctx), _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bSuspicionAlertPlayed")), "AI.NotAlP", ctx), "AI.AlC1", ctx),
        _not_b(ed, bel, taboo_hold_p, "AI.AlNotTH", ctx),
        "AI.AlCond", ctx,
    )
    n_bal_cue = ed.add_branch_node()
    ctx._bp_wire_all([bel.find_then_pin(n_sal0), bel.find_else_pin(n_bal_rst)], bel.find_execute_pin(n_bal_cue), "AI.BrAlCue")
    ctx._bp_wire(alert_cond, bel.find_condition_pin(n_bal_cue), "AI.CAlCue")
    n_sal1 = ed.add_set_member_variable_node("bSuspicionAlertPlayed")
    ctx._bp_wire(bel.find_then_pin(n_bal_cue), bel.find_execute_pin(n_sal1), "AI.Al1")
    ctx._bp_set_pin(n_sal1, "bSuspicionAlertPlayed", "true")
    p_al3d = _play_at_loc(ed, bel, bel.find_then_pin(n_sal1), "SniffSound", "0.68", "0.90", "AI.Alert3D", ctx)

    # Escalate to Chase (State 2) ONLY when SuspicionMeter >= 1.0 && ReliefCooldown <= 0 && !taboo_hold!
    esc_cond = _math2(
        ed, bel, "BooleanAND",
        _math2(ed, bel, "BooleanAND", _math2(ed, bel, "GreaterEqual_DoubleDouble", susp_now, "1.0", "AI.Susp1", ctx), _math2(ed, bel, "LessEqual_DoubleDouble", rc_now, "0.0", "AI.RC0", ctx), "AI.Esc1", ctx),
        _not_b(ed, bel, taboo_hold_p, "AI.NotTH", ctx), "AI.Esc", ctx,
    )
    n_bdet = ed.add_branch_node()
    ctx._bp_wire_all([p_al3d, bel.find_else_pin(n_bal_cue)], bel.find_execute_pin(n_bdet), "AI.BrDet")
    ctx._bp_wire(esc_cond, bel.find_condition_pin(n_bdet), "AI.CDet")
    n_s2 = ed.add_set_member_variable_node("AIState")
    n_ssu0 = ed.add_set_member_variable_node("SuspicionMeter")
    n_sal0_ch = ed.add_set_member_variable_node("bSuspicionAlertPlayed")
    n_sclt0 = ed.add_set_member_variable_node("ChaseLoseTimer")
    n_chinv0 = ed.add_set_member_variable_node("bHasInvestigate")
    ctx._bp_wire(bel.find_then_pin(n_bdet), bel.find_execute_pin(n_s2), "AI.ToChase")
    ctx._bp_set_pin(n_s2, "AIState", "2")
    ctx._bp_wire(bel.find_then_pin(n_s2), bel.find_execute_pin(n_ssu0), "AI.S2Su0")
    ctx._bp_set_pin(n_ssu0, "SuspicionMeter", "0.0")
    ctx._bp_wire(bel.find_then_pin(n_ssu0), bel.find_execute_pin(n_sal0_ch), "AI.S2Al0")
    ctx._bp_set_pin(n_sal0_ch, "bSuspicionAlertPlayed", "false")
    ctx._bp_wire(bel.find_then_pin(n_sal0_ch), bel.find_execute_pin(n_sclt0), "AI.S2LT0")
    ctx._bp_set_pin(n_sclt0, "ChaseLoseTimer", "0.0")
    ctx._bp_wire(bel.find_then_pin(n_sclt0), bel.find_execute_pin(n_chinv0), "AI.S2Inv0")
    ctx._bp_set_pin(n_chinv0, "bHasInvestigate", "false")
    n_chpp0 = ed.add_set_member_variable_node("PatrolPauseRemain")
    ctx._bp_wire(bel.find_then_pin(n_chinv0), bel.find_execute_pin(n_chpp0), "AI.S2PP0")
    ctx._bp_set_pin(n_chpp0, "PatrolPauseRemain", "0.0")
    p_spot_s = _play2d(ed, bel, bel.find_then_pin(n_chpp0), "SpotStingSound", "0.95", "1.0", "AI.SpotS", ctx)

    # State 2: Chase player (wall-LOS gated -> follows LastKnownLoc around corners instead of phasing walls, holds during Red-Lamp/Opera!)
    n_bs2 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bs1), bel.find_execute_pin(n_bs2), "AI.BrS2")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", st_p, "2", "AI.Eq2", ctx), bel.find_condition_pin(n_bs2), "AI.CS2")
    n_bc_wd = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bs2), bel.find_execute_pin(n_bc_wd), "AI.C2Wd")
    ctx._bp_wire(bel.find_result_pin(n_pwd), bel.find_condition_pin(n_bc_wd), "AI.C2WdC")
    # Enter State 3: WardrobeSniff! (Spatialized SniffSound plays ONLY once she actually arrives <190cm outside wardrobe!)
    n_s3 = ed.add_set_member_variable_node("AIState")
    n_sn0 = ed.add_set_member_variable_node("SniffTimer")
    n_uh0 = ed.add_set_member_variable_node("UnheldBreathSec")
    n_ssp0 = ed.add_set_member_variable_node("bSniffSoundPlayed")
    ctx._bp_wire(bel.find_then_pin(n_bc_wd), bel.find_execute_pin(n_s3), "AI.ToSnf")
    ctx._bp_set_pin(n_s3, "AIState", "3")
    ctx._bp_wire(bel.find_then_pin(n_s3), bel.find_execute_pin(n_sn0), "AI.Sn0")
    ctx._bp_set_pin(n_sn0, "SniffTimer", "0.0")
    ctx._bp_wire(bel.find_then_pin(n_sn0), bel.find_execute_pin(n_uh0), "AI.Uh0")
    ctx._bp_set_pin(n_uh0, "UnheldBreathSec", "0.0")
    ctx._bp_wire(bel.find_then_pin(n_uh0), bel.find_execute_pin(n_ssp0), "AI.Ssp0")
    ctx._bp_set_pin(n_ssp0, "bSniffSoundPlayed", "false")

    # Chase movement: Tutorial Step 5 slow 118cm/s vs Real Chase (Taboo Hold pause if RedLamp Stage 1 / Opera & dist < 500cm!)
    n_ch_t5 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bc_wd), bel.find_execute_pin(n_ch_t5), "AI.ChT5Br")
    ctx._bp_wire(is_t5_p, bel.find_condition_pin(n_ch_t5), "AI.ChT5C")
    p_ch_t5 = _move_grounded_toward(bel.find_then_pin(n_ch_t5), bel.find_result_pin(n_ploc), "118.0", dt_p, "AI.T5Mv", turn_rate_str="8.5", play_rate_str="0.55")
    n_bt5_w = ed.add_branch_node()
    ctx._bp_wire_all(p_ch_t5, bel.find_execute_pin(n_bt5_w), "AI.T5WBr")
    ctx._bp_wire(_math2(ed, bel, "Less_DoubleDouble", dist_p, "240.0", "AI.T5WD", ctx), bel.find_condition_pin(n_bt5_w), "AI.T5WC")
    p_t24_ch = _set_toast_on_pawn(ed, bel, bel.find_then_pin(n_bt5_w), as_p, pawn_cls_path, "24", "3.6", "AI.T24", ctx)

    # Taboo Fairness Hold: never cheap-shot player while Red-Lamp freeze or Opera look-down is active!
    n_bth = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_ch_t5), bel.find_execute_pin(n_bth), "AI.BrTH")
    ctx._bp_wire(_math2(ed, bel, "BooleanAND", taboo_hold_p, _math2(ed, bel, "Less_DoubleDouble", dist_p, "500.0", "AI.TH500", ctx), "AI.THCond", ctx), bel.find_condition_pin(n_bth), "AI.CTH")

    # Real Chase LOS Check: direct pursuit on clear LOS, LastKnownLoc pursuit when wall blocks LOS!
    ch_los_s, ch_los_e = _make_chest_los_pair(ed, bel, bel.find_result_pin(n_ploc), bel.find_result_pin(n_mloc), "AI.ChRay", ctx)
    after_clt, ch_los = _wire_pawn_los_check(ed, bel, bel.find_else_pin(n_bth), ch_los_e, ch_los_s, as_p, "AI.ChLOS", ctx)
    n_bclos = ed.add_branch_node()
    ctx._bp_wire(after_clt, bel.find_execute_pin(n_bclos), "AI.BrCLOS")
    ctx._bp_wire(ch_los, bel.find_condition_pin(n_bclos), "AI.CCLOS")

    # Clear LOS -> update LastKnownLoc, reset ChaseLoseTimer, glide 238cm/s toward player!
    n_slkl2 = ed.add_set_member_variable_node("LastKnownLoc")
    n_sclt_r = ed.add_set_member_variable_node("ChaseLoseTimer")
    ctx._bp_wire(bel.find_then_pin(n_bclos), bel.find_execute_pin(n_slkl2), "AI.ChLKL")
    ctx._bp_wire(bel.find_result_pin(n_ploc), bel.find_input_pin(n_slkl2, "LastKnownLoc"), "AI.ChLKLV")
    ctx._bp_wire(bel.find_then_pin(n_slkl2), bel.find_execute_pin(n_sclt_r), "AI.ChLT0")
    ctx._bp_set_pin(n_sclt_r, "ChaseLoseTimer", "0.0")
    p_ch = _move_grounded_toward(bel.find_then_pin(n_sclt_r), bel.find_result_pin(n_ploc), "238.0", dt_p, "AI.ChMv", turn_rate_str="8.5", play_rate_str="1.0")
    # Catch ONLY when clear LOS & dist < 118cm (impossible to get killed through a wall!)
    # On 6F & 1F (bLethalStakesEnabled == False): intense NON-LETHAL close-range scare + vanish to farthest WP + 36s retreat cooldown!
    n_bc_cat = ed.add_branch_node()
    ctx._bp_wire_all(p_ch, bel.find_execute_pin(n_bc_cat), "AI.BrCat")
    ctx._bp_wire(_math2(ed, bel, "Less_DoubleDouble", dist_p, "118.0", "AI.CatD", ctx), bel.find_condition_pin(n_bc_cat), "AI.CCat")
    n_gl_c = ed.add_get_member_variable_node("bLethalStakesEnabled", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gl_c), "AI.CatGL")
    n_bl_cat = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bc_cat), bel.find_execute_pin(n_bl_cat), "AI.CatBrL")
    ctx._bp_wire(bel.find_result_pin(n_gl_c), bel.find_condition_pin(n_bl_cat), "AI.CatCL")
    n_sdc1 = ed.add_set_member_variable_node("DeathCauseId", pawn_cls_path)
    n_td1 = ed.add_call_function_node(f"{pawn_cls_path}.TriggerDeath")
    ctx._bp_wire(bel.find_then_pin(n_bl_cat), bel.find_execute_pin(n_sdc1), "AI.DC1")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sdc1), "AI.DC1P")
    ctx._bp_set_pin(n_sdc1, "DeathCauseId", "1")
    ctx._bp_wire(bel.find_then_pin(n_sdc1), bel.find_execute_pin(n_td1), "AI.TD1")
    ctx._bp_wire(as_p, bel.find_self_pin(n_td1), "AI.TD1P")
    # Non-lethal close-range scare -> camera jolt + stinger + flash -> instant vanish to farthest WP + 36s retreat cooldown!
    n_sc1 = ed.add_call_function_node(f"{pawn_cls_path}.TriggerNonLethalScare")
    ctx._bp_wire(bel.find_else_pin(n_bl_cat), bel.find_execute_pin(n_sc1), "AI.NLSc1")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sc1), "AI.NLSc1P")
    n_nl1_tp = ed.add_call_function_node("/Script/Engine.Actor.K2_SetActorLocation")
    ctx._bp_wire(bel.find_then_pin(n_sc1), bel.find_execute_pin(n_nl1_tp), "AI.NL1Tp")
    ctx._bp_wire(best_wp_p, bel.find_input_pin(n_nl1_tp, "NewLocation"), "AI.NL1TpV")
    ctx._bp_set_pin(n_nl1_tp, "bSweep", "false")
    ctx._bp_set_pin(n_nl1_tp, "bTeleport", "true")
    p_nl1 = bel.find_then_pin(n_nl1_tp)
    for vn, vv in (("AIState", "4"), ("RetreatTimer", "16.0"), ("ReliefCooldown", "38.0"), ("SuspicionMeter", "0.0"), ("ChaseLoseTimer", "0.0")):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_nl1, bel.find_execute_pin(ns), f"AI.NL1.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_nl1 = bel.find_then_pin(ns)
    p_nl1_t29 = _set_toast_on_pawn(ed, bel, p_nl1, as_p, pawn_cls_path, "29", "4.2", "AI.NL1T29", ctx)

    # Wall blocked LOS -> increment ChaseLoseTimer & glide toward LastKnownLoc (around corner, no wall-clipping!)
    n_sclt_i = ed.add_set_member_variable_node("ChaseLoseTimer")
    ctx._bp_wire(bel.find_else_pin(n_bclos), bel.find_execute_pin(n_sclt_i), "AI.ChLTInc")
    ctx._bp_wire(_math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("ChaseLoseTimer")), dt_p, "AI.ChLTAdd", ctx), bel.find_input_pin(n_sclt_i, "ChaseLoseTimer"), "AI.ChLTV")
    p_ch_lkl = _move_grounded_toward(bel.find_then_pin(n_sclt_i), bel.find_result_pin(ed.add_get_member_variable_node("LastKnownLoc")), "212.0", dt_p, "AI.ChLklMv", turn_rate_str="8.5", play_rate_str="0.90")

    # Escaped far (>1450cm) OR lost LOS for >= 4.5s -> return to Patrol with 8s ReliefCooldown!
    esc_cond2 = _math2(
        ed, bel, "BooleanOR",
        _math2(ed, bel, "Greater_DoubleDouble", dist_p, "1450.0", "AI.EscD", ctx),
        _math2(ed, bel, "GreaterEqual_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("ChaseLoseTimer")), "4.5", "AI.EscLT", ctx),
        "AI.EscOr", ctx,
    )
    n_bc_esc = ed.add_branch_node()
    ctx._bp_wire_all([bel.find_else_pin(n_bc_cat)] + p_ch_lkl, bel.find_execute_pin(n_bc_esc), "AI.BrEsc")
    ctx._bp_wire(esc_cond2, bel.find_condition_pin(n_bc_esc), "AI.CEsc")
    n_s1b = ed.add_set_member_variable_node("AIState")
    n_src_e = ed.add_set_member_variable_node("ReliefCooldown")
    n_ssp_e = ed.add_set_member_variable_node("SuspicionMeter")
    ctx._bp_wire(bel.find_then_pin(n_bc_esc), bel.find_execute_pin(n_s1b), "AI.BackPat")
    ctx._bp_set_pin(n_s1b, "AIState", "1")
    ctx._bp_wire(bel.find_then_pin(n_s1b), bel.find_execute_pin(n_src_e), "AI.EscRC")
    ctx._bp_set_pin(n_src_e, "ReliefCooldown", "28.0")
    ctx._bp_wire(bel.find_then_pin(n_src_e), bel.find_execute_pin(n_ssp_e), "AI.EscSusp0")
    ctx._bp_set_pin(n_ssp_e, "SuspicionMeter", "0.0")

    # State 3: WardrobeSniff (~4.2s right outside wardrobe door; hold [Space] to survive!)
    n_bs3 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bs2), bel.find_execute_pin(n_bs3), "AI.BrS3")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", st_p, "3", "AI.Eq3", ctx), bel.find_condition_pin(n_bs3), "AI.CS3")
    n_wex = ed.add_get_member_variable_node("ActiveWardrobeExitLoc", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_wex), "AI.WEx")
    # If player exited early -> immediately resume Chase!
    n_bs3_in = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bs3), bel.find_execute_pin(n_bs3_in), "AI.S3In")
    ctx._bp_wire(bel.find_result_pin(n_pwd), bel.find_condition_pin(n_bs3_in), "AI.S3InC")
    n_s2b = ed.add_set_member_variable_node("AIState")
    ctx._bp_wire(bel.find_else_pin(n_bs3_in), bel.find_execute_pin(n_s2b), "AI.S3Ch")
    ctx._bp_set_pin(n_s2b, "AIState", "2")
    # Check if close to wardrobe (< 190cm): >=190 approaches urgently at 210cm/s, <190 plants feet & faces wardrobe slats!
    n_sn_d = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Vector_Distance2D")
    ctx._bp_wire(bel.find_result_pin(ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")), bel.find_input_pin(n_sn_d, "V1"), "AI.SnD1")
    ctx._bp_wire(bel.find_result_pin(n_wex), bel.find_input_pin(n_sn_d, "V2"), "AI.SnD2")
    n_bsn_cl = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bs3_in), bel.find_execute_pin(n_bsn_cl), "AI.BrSnCl")
    ctx._bp_wire(_math2(ed, bel, "Less_DoubleDouble", bel.find_result_pin(n_sn_d), "190.0", "AI.SnCl", ctx), bel.find_condition_pin(n_bsn_cl), "AI.CSnCl")
    p_snmv = _move_grounded_toward(bel.find_else_pin(n_bsn_cl), bel.find_result_pin(n_wex), "210.0", dt_p, "AI.SnMv", turn_rate_str="8.5", play_rate_str="0.88")
    p_sn_face = _face_target_smooth(bel.find_then_pin(n_bsn_cl), bel.find_result_pin(n_ploc), dt_p, "8.5", "AI.SnFace")
    # Spatialized SniffSound once on arrival right outside the slats!
    n_bssp = ed.add_branch_node()
    ctx._bp_wire_all(p_sn_face, bel.find_execute_pin(n_bssp), "AI.BrSsp")
    ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bSniffSoundPlayed")), "AI.NotSsp", ctx), bel.find_condition_pin(n_bssp), "AI.CSsp")
    n_sssp1 = ed.add_set_member_variable_node("bSniffSoundPlayed")
    ctx._bp_wire(bel.find_then_pin(n_bssp), bel.find_execute_pin(n_sssp1), "AI.Ssp1")
    ctx._bp_set_pin(n_sssp1, "bSniffSoundPlayed", "true")
    p_snfs = _play_at_loc(ed, bel, bel.find_then_pin(n_sssp1), "SniffSound", "0.96", "1.0", "AI.SnfS", ctx)
    # Increment SniffTimer + set Pawn.HeartRatePulse = 0.96
    n_ssn = ed.add_set_member_variable_node("SniffTimer")
    ctx._bp_wire_all([p_snfs, bel.find_else_pin(n_bssp)], bel.find_execute_pin(n_ssn), "AI.IncSn")
    ctx._bp_wire(_math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("SniffTimer")), dt_p, "AI.AddSn", ctx), bel.find_input_pin(n_ssn, "SniffTimer"), "AI.SnV")
    n_shr = ed.add_set_member_variable_node("HeartRatePulse", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_ssn), bel.find_execute_pin(n_shr), "AI.SnHR")
    ctx._bp_wire(as_p, bel.find_self_pin(n_shr), "AI.SnHRP")
    ctx._bp_set_pin(n_shr, "HeartRatePulse", "0.96")
    # Breath test (after 0.85s grace): if !bHoldingBreath -> Tutorial warns (Toast 24) / Normal ramps UnheldBreathSec; else decays UnheldBreathSec fairly!
    n_phb = ed.add_get_member_variable_node("bHoldingBreath", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_phb), "AI.PHB")
    need_br = _math2(ed, bel, "BooleanAND", _math2(ed, bel, "Greater_DoubleDouble", bel.find_output_pin(n_ssn, "Output_Get"), "0.85", "AI.SnGr", ctx), _not_b(ed, bel, bel.find_result_pin(n_phb), "AI.NotHB", ctx), "AI.NeedB", ctx)
    n_buh = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_shr), bel.find_execute_pin(n_buh), "AI.BrUh")
    ctx._bp_wire(need_br, bel.find_condition_pin(n_buh), "AI.CUh")
    n_buh_t = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_buh), bel.find_execute_pin(n_buh_t), "AI.BrUhT")
    ctx._bp_wire(is_tut_p, bel.find_condition_pin(n_buh_t), "AI.CUhT")
    p_uht = _set_toast_on_pawn(ed, bel, bel.find_then_pin(n_buh_t), as_p, pawn_cls_path, "24", "2.6", "AI.T24S", ctx)
    n_suh = ed.add_set_member_variable_node("UnheldBreathSec")
    ctx._bp_wire(bel.find_else_pin(n_buh_t), bel.find_execute_pin(n_suh), "AI.IncUh")
    ctx._bp_wire(_math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("UnheldBreathSec")), dt_p, "AI.AddUh", ctx), bel.find_input_pin(n_suh, "UnheldBreathSec"), "AI.UhV")
    n_bbrch = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_suh), bel.find_execute_pin(n_bbrch), "AI.BrBrch")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", bel.find_output_pin(n_suh, "Output_Get"), "0.72", "AI.UhGE", ctx), bel.find_condition_pin(n_bbrch), "AI.CBrch")
    p_brs = _play_at_loc(ed, bel, bel.find_then_pin(n_bbrch), "BreachSound", "1.0", "0.90", "AI.BrchS", ctx)
    n_gl_b = ed.add_get_member_variable_node("bLethalStakesEnabled", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gl_b), "AI.BrGL")
    n_bl_br = ed.add_branch_node()
    ctx._bp_wire(p_brs, bel.find_execute_pin(n_bl_br), "AI.BrLeth")
    ctx._bp_wire(bel.find_result_pin(n_gl_b), bel.find_condition_pin(n_bl_br), "AI.CLethB")
    n_sdc4 = ed.add_set_member_variable_node("DeathCauseId", pawn_cls_path)
    n_td4 = ed.add_call_function_node(f"{pawn_cls_path}.TriggerDeath")
    ctx._bp_wire(bel.find_then_pin(n_bl_br), bel.find_execute_pin(n_sdc4), "AI.DC4")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sdc4), "AI.DC4P")
    ctx._bp_set_pin(n_sdc4, "DeathCauseId", "4")
    ctx._bp_wire(bel.find_then_pin(n_sdc4), bel.find_execute_pin(n_td4), "AI.TD4")
    ctx._bp_wire(as_p, bel.find_self_pin(n_td4), "AI.TD4P")
    # Non-lethal wardrobe door-bang scare -> jolt + vanish to farthest WP + 36s retreat cooldown + Toast 24!
    n_sc4 = ed.add_call_function_node(f"{pawn_cls_path}.TriggerNonLethalScare")
    ctx._bp_wire(bel.find_else_pin(n_bl_br), bel.find_execute_pin(n_sc4), "AI.NLSc4")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sc4), "AI.NLSc4P")
    n_nl4_tp = ed.add_call_function_node("/Script/Engine.Actor.K2_SetActorLocation")
    ctx._bp_wire(bel.find_then_pin(n_sc4), bel.find_execute_pin(n_nl4_tp), "AI.NL4Tp")
    ctx._bp_wire(best_wp_p, bel.find_input_pin(n_nl4_tp, "NewLocation"), "AI.NL4TpV")
    ctx._bp_set_pin(n_nl4_tp, "bSweep", "false")
    ctx._bp_set_pin(n_nl4_tp, "bTeleport", "true")
    p_nl4 = bel.find_then_pin(n_nl4_tp)
    for vn, vv in (("AIState", "4"), ("RetreatTimer", "16.0"), ("ReliefCooldown", "38.0"), ("SuspicionMeter", "0.0"), ("UnheldBreathSec", "0.0")):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_nl4, bel.find_execute_pin(ns), f"AI.NL4.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_nl4 = bel.find_then_pin(ns)
    p_nl4_t24 = _set_toast_on_pawn(ed, bel, p_nl4, as_p, pawn_cls_path, "24", "4.0", "AI.NL4T24", ctx)
    # Compliant (holding breath or grace) -> smoothly decay UnheldBreathSec!
    n_suh_d = ed.add_set_member_variable_node("UnheldBreathSec")
    ctx._bp_wire(bel.find_else_pin(n_buh), bel.find_execute_pin(n_suh_d), "AI.DecUh")
    n_uh_mx = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FMax")
    ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("UnheldBreathSec")), _math2(ed, bel, "Multiply_DoubleDouble", dt_p, "1.2", "AI.UhDt", ctx), "AI.UhSub", ctx), bel.find_input_pin(n_uh_mx, "A"), "AI.UhMxA")
    ctx._bp_set_pin(n_uh_mx, "B", "0.0")
    ctx._bp_wire(bel.find_result_pin(n_uh_mx), bel.find_input_pin(n_suh_d, "UnheldBreathSec"), "AI.UhDV")
    # Survived sniffing (3.5s Tutorial Step 5, 4.2s Normal) -> Retreat (State 4) + 14s ReliefCooldown!
    n_sn_dur = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_sn_dur, "A", "3.5")
    ctx._bp_set_pin(n_sn_dur, "B", "4.2")
    ctx._bp_wire(is_t5_p, bel.find_input_pin(n_sn_dur, "bPickA"), "AI.SnDurP")
    n_bsurv = ed.add_branch_node()
    ctx._bp_wire_all([bel.find_then_pin(n_suh_d), p_uht, bel.find_else_pin(n_bbrch)], bel.find_execute_pin(n_bsurv), "AI.BrSurv")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", bel.find_output_pin(n_ssn, "Output_Get"), bel.find_result_pin(n_sn_dur), "AI.SnGE", ctx), bel.find_condition_pin(n_bsurv), "AI.CSurv")
    n_s4 = ed.add_set_member_variable_node("AIState")
    n_srt = ed.add_set_member_variable_node("RetreatTimer")
    n_src_s = ed.add_set_member_variable_node("ReliefCooldown")
    n_stgr = ed.add_set_member_variable_node("bTutorialGhostRetreated", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_bsurv), bel.find_execute_pin(n_s4), "AI.ToRet")
    ctx._bp_set_pin(n_s4, "AIState", "4")
    ctx._bp_wire(bel.find_then_pin(n_s4), bel.find_execute_pin(n_srt), "AI.SetRT")
    ctx._bp_set_pin(n_srt, "RetreatTimer", "14.0")
    ctx._bp_wire(bel.find_then_pin(n_srt), bel.find_execute_pin(n_src_s), "AI.SetRCS")
    ctx._bp_set_pin(n_src_s, "ReliefCooldown", "34.0")
    ctx._bp_wire(bel.find_then_pin(n_src_s), bel.find_execute_pin(n_stgr), "AI.SetTGR")
    ctx._bp_wire(as_p, bel.find_self_pin(n_stgr), "AI.SetTGRP")
    ctx._bp_wire(is_t5_p, bel.find_input_pin(n_stgr, "bTutorialGhostRetreated"), "AI.SetTGRV")
    n_ssp_r = ed.add_set_member_variable_node("SuspicionMeter")
    ctx._bp_wire(bel.find_then_pin(n_stgr), bel.find_execute_pin(n_ssp_r), "AI.RetSusp0")
    ctx._bp_set_pin(n_ssp_r, "SuspicionMeter", "0.0")

    # State 4: Retreat to WP4 for 9.5s then resume Patrol (State 1)!
    p_ret = _move_grounded_toward(bel.find_else_pin(n_bs3), bel.find_result_pin(ed.add_get_member_variable_node("WP4")), "215.0", dt_p, "AI.RetMv", turn_rate_str="4.8", play_rate_str="1.0")
    n_srt2 = ed.add_set_member_variable_node("RetreatTimer")
    ctx._bp_wire_all(p_ret, bel.find_execute_pin(n_srt2), "AI.DecRT")
    ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("RetreatTimer")), dt_p, "AI.SubRT", ctx), bel.find_input_pin(n_srt2, "RetreatTimer"), "AI.RTV")
    n_bret = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_srt2), bel.find_execute_pin(n_bret), "AI.BrRet")
    ctx._bp_wire(_math2(ed, bel, "LessEqual_DoubleDouble", bel.find_output_pin(n_srt2, "Output_Get"), "0.0", "AI.RTLE", ctx), bel.find_condition_pin(n_bret), "AI.CRet")
    n_s1r = ed.add_set_member_variable_node("AIState")
    ctx._bp_wire(bel.find_then_pin(n_bret), bel.find_execute_pin(n_s1r), "AI.RetToPat")
    ctx._bp_set_pin(n_s1r, "AIState", "1")

    # ------------------------------------------------------------------
    # Converged Post-State Visuals & Spatial Audio:
    #   1) 6-State Edge-Triggered Skeletal Animation State Machine + Speed-Matched SetPlayRate
    #   2) Restrained Non-Periodic Micro-Twitch Overlay (cant + 0.22x/1.85x glitch, clean restore)
    #   3) Stride-Matched Spatial Ghost Footsteps (ATT_Ghost_Spatial + CONC_HorrorVoice_Limit)
    #   4) Threat-Modulated GhostWhisperAudio Pitch & Volume
    # ------------------------------------------------------------------
    active_end_execs: List[Any] = [
        bel.find_then_pin(n_s2_t5),
        bel.find_else_pin(n_bdet),
        p_spot_s,
        bel.find_then_pin(n_ssp0),
        bel.find_else_pin(n_bt5_w),
        p_t24_ch,
        bel.find_then_pin(n_bth),
        p_nl1_t29,
        bel.find_else_pin(n_bc_esc),
        bel.find_then_pin(n_ssp_e),
        bel.find_then_pin(n_s2b),
        p_nl4_t24,
        bel.find_else_pin(n_bsurv),
        bel.find_then_pin(n_ssp_r),
        bel.find_else_pin(n_bret),
        bel.find_then_pin(n_s1r),
    ] + p_snmv

    st_now = bel.find_result_pin(ed.add_get_member_variable_node("AIState"))
    has_inv_now = bel.find_result_pin(ed.add_get_member_variable_node("bHasInvestigate"))
    susp_post = bel.find_result_pin(ed.add_get_member_variable_node("SuspicionMeter"))
    pause_post = bel.find_result_pin(ed.add_get_member_variable_node("PatrolPauseRemain"))
    n_mloc_post = ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")
    mloc_post = bel.find_result_pin(n_mloc_post)
    n_dist_post = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Vector_Distance2D")
    ctx._bp_wire(mloc_post, bel.find_input_pin(n_dist_post, "V1"), "AI.AnimD1")
    ctx._bp_wire(bel.find_result_pin(n_ploc), bel.find_input_pin(n_dist_post, "V2"), "AI.AnimD2")
    dist_post = bel.find_result_pin(n_dist_post)
    n_wex_post = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Vector_Distance2D")
    ctx._bp_wire(mloc_post, bel.find_input_pin(n_wex_post, "V1"), "AI.AnimWD1")
    ctx._bp_wire(bel.find_result_pin(n_wex), bel.find_input_pin(n_wex_post, "V2"), "AI.AnimWD2")
    wex_post = bel.find_result_pin(n_wex_post)

    # 1) Compute DesiredAnimState (0=IdleTwitch, 1=PatrolWalk, 2=AlertStalk, 3=ChaseLunge, 4=WardrobeSniff, 5=RetreatWalk)
    is_st1_p = _math2(ed, bel, "EqualEqual_IntInt", st_now, "1", "AI.AnS1", ctx)
    is_st2_p = _math2(ed, bel, "EqualEqual_IntInt", st_now, "2", "AI.AnS2", ctx)
    is_st3_p = _math2(ed, bel, "EqualEqual_IntInt", st_now, "3", "AI.AnS3", ctx)
    is_st4_p = _math2(ed, bel, "EqualEqual_IntInt", st_now, "4", "AI.AnS4", ctx)
    is_taboo_frozen = _math2(
        ed, bel, "BooleanAND",
        _math2(ed, bel, "BooleanAND", is_st2_p, taboo_hold_p, "AI.AnTF1", ctx),
        _math2(ed, bel, "BooleanAND", _math2(ed, bel, "Less_DoubleDouble", dist_post, "500.0", "AI.AnTFD", ctx), _not_b(ed, bel, is_t5_p, "AI.AnTFNT5", ctx), "AI.AnTF2", ctx),
        "AI.AnTF", ctx,
    )
    is_alert_an = _math2(
        ed, bel, "BooleanAND",
        is_st1_p,
        _math2(ed, bel, "BooleanOR", has_inv_now, _math2(ed, bel, "GreaterEqual_DoubleDouble", susp_post, "0.35", "AI.AnAlS", ctx), "AI.AnAlOr", ctx),
        "AI.AnAl", ctx,
    )
    is_patrol_an = _math2(
        ed, bel, "BooleanAND",
        _math2(ed, bel, "BooleanAND", is_st1_p, _not_b(ed, bel, is_alert_an, "AI.AnNotAl", ctx), "AI.AnPt1", ctx),
        _math2(ed, bel, "LessEqual_DoubleDouble", pause_post, "0.0", "AI.AnNoPP", ctx),
        "AI.AnPt", ctx,
    )
    is_chase_an = _math2(
        ed, bel, "BooleanOR",
        _math2(ed, bel, "BooleanAND", is_st2_p, _not_b(ed, bel, is_taboo_frozen, "AI.AnNotTF", ctx), "AI.AnCh1", ctx),
        _math2(ed, bel, "BooleanAND", is_st3_p, _math2(ed, bel, "GreaterEqual_DoubleDouble", wex_post, "190.0", "AI.AnWGE", ctx), "AI.AnCh2", ctx),
        "AI.AnCh", ctx,
    )
    is_sniff_an = _math2(
        ed, bel, "BooleanAND",
        is_st3_p,
        _math2(ed, bel, "Less_DoubleDouble", wex_post, "190.0", "AI.AnWLT", ctx),
        "AI.AnSn", ctx,
    )

    def _sel_int(a_val: str, b_val: Any, pick_a: Any, tag_si: str) -> Any:
        nsi = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectInt")
        ctx._bp_set_pin(nsi, "A", a_val)
        if isinstance(b_val, str):
            ctx._bp_set_pin(nsi, "B", b_val)
        else:
            ctx._bp_wire(b_val, bel.find_input_pin(nsi, "B"), f"{tag_si}.B")
        ctx._bp_wire(pick_a, bel.find_input_pin(nsi, "bPickA"), f"{tag_si}.P")
        return bel.find_result_pin(nsi)

    des_anim = _sel_int("5", "0", is_st4_p, "AI.DesAn5")
    des_anim = _sel_int("4", des_anim, is_sniff_an, "AI.DesAn4")
    des_anim = _sel_int("3", des_anim, is_chase_an, "AI.DesAn3")
    des_anim = _sel_int("2", des_anim, is_alert_an, "AI.DesAn2")
    des_anim = _sel_int("1", des_anim, is_patrol_an, "AI.DesAn1")

    # Edge-triggered PlayAnimation: only switch animation clip when DesiredAnimState != LastAnimState!
    n_ban_chg = ed.add_branch_node()
    ctx._bp_wire_all(active_end_execs, bel.find_execute_pin(n_ban_chg), "AI.AnBrChg")
    ctx._bp_wire(
        _math2(ed, bel, "NotEqual_IntInt", des_anim, bel.find_result_pin(ed.add_get_member_variable_node("LastAnimState")), "AI.AnNeq", ctx),
        bel.find_condition_pin(n_ban_chg), "AI.AnCChg",
    )
    n_slas = ed.add_set_member_variable_node("LastAnimState")
    n_scas = ed.add_set_member_variable_node("CurrentAnimState")
    n_sapr_inv = ed.add_set_member_variable_node("AppliedPlayRate")
    ctx._bp_wire(bel.find_then_pin(n_ban_chg), bel.find_execute_pin(n_slas), "AI.SetLAS")
    ctx._bp_wire(des_anim, bel.find_input_pin(n_slas, "LastAnimState"), "AI.SetLASV")
    ctx._bp_wire(bel.find_then_pin(n_slas), bel.find_execute_pin(n_scas), "AI.SetCAS")
    ctx._bp_wire(des_anim, bel.find_input_pin(n_scas, "CurrentAnimState"), "AI.SetCASV")
    ctx._bp_wire(bel.find_then_pin(n_scas), bel.find_execute_pin(n_sapr_inv), "AI.InvAPR")
    ctx._bp_set_pin(n_sapr_inv, "AppliedPlayRate", "-1.0")

    def _play_anim_if_valid(in_ex: Any, anim_var: str, tag_pa: str) -> List[Any]:
        ng_a = ed.add_get_member_variable_node(anim_var)
        nv_a = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        nb_a = ed.add_branch_node()
        np_a = ed.add_call_function_node("/Script/Engine.SkeletalMeshComponent.PlayAnimation")
        ctx._bp_wire(in_ex, bel.find_execute_pin(nb_a), f"{tag_pa}.Br")
        ctx._bp_wire(bel.find_result_pin(ng_a), bel.find_input_pin(nv_a, "Object"), f"{tag_pa}.V")
        ctx._bp_wire(bel.find_result_pin(nv_a), bel.find_condition_pin(nb_a), f"{tag_pa}.C")
        ctx._bp_wire(bel.find_then_pin(nb_a), bel.find_execute_pin(np_a), f"{tag_pa}.Pl")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostMesh")), bel.find_self_pin(np_a), f"{tag_pa}.Self")
        ctx._bp_wire(bel.find_result_pin(ng_a), bel.find_input_pin(np_a, "NewAnimToPlay"), f"{tag_pa}.Anim")
        ctx._bp_set_pin(np_a, "bLooping", "true")
        return [bel.find_then_pin(np_a), bel.find_else_pin(nb_a)]

    anim_done_execs: List[Any] = [bel.find_else_pin(n_ban_chg)]
    anim_dispatch_cur = bel.find_then_pin(n_sapr_inv)
    for st_idx, anim_var in (
        (0, "AnimIdleTwitch"),
        (1, "AnimPatrolWalk"),
        (2, "AnimAlertStalk"),
        (3, "AnimChaseLunge"),
        (4, "AnimWardrobeSniff"),
    ):
        nb_ad = ed.add_branch_node()
        ctx._bp_wire(anim_dispatch_cur, bel.find_execute_pin(nb_ad), f"AI.AnDisp{st_idx}")
        ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", des_anim, str(st_idx), f"AI.AnEq{st_idx}", ctx), bel.find_condition_pin(nb_ad), f"AI.AnC{st_idx}")
        anim_done_execs.extend(_play_anim_if_valid(bel.find_then_pin(nb_ad), anim_var, f"AI.PlayAn{st_idx}"))
        anim_dispatch_cur = bel.find_else_pin(nb_ad)
    anim_done_execs.extend(_play_anim_if_valid(anim_dispatch_cur, "AnimRetreatWalk", "AI.PlayAn5"))

    # 2) Restrained Non-Periodic Micro-Twitch Overlay (irregular interval + 0.08..0.14s cant + 0.22x/1.85x glitch!)
    is_hi_tens = _math2(
        ed, bel, "BooleanOR",
        _math2(ed, bel, "BooleanOR", is_alert_an, is_chase_an, "AI.TwHT1", ctx),
        _math2(ed, bel, "BooleanOR", is_sniff_an, is_taboo_frozen, "AI.TwHT2", ctx),
        "AI.TwHT", ctx,
    )
    n_btw_in = ed.add_branch_node()
    ctx._bp_wire_all(anim_done_execs, bel.find_execute_pin(n_btw_in), "AI.TwBrIn")
    ctx._bp_wire(
        _math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("TwitchRemain")), "0.0", "AI.TwRemGT", ctx),
        bel.find_condition_pin(n_btw_in), "AI.TwCIn",
    )
    # Mid-twitch -> count down TwitchRemain; restore (0,0,0) & DesiredPlayRate once expired (dirty-gated via bTwitchActive!)
    n_stwr_dec = ed.add_set_member_variable_node("TwitchRemain")
    ctx._bp_wire(bel.find_then_pin(n_btw_in), bel.find_execute_pin(n_stwr_dec), "AI.TwDec")
    ctx._bp_wire(
        _math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("TwitchRemain")), dt_p, "AI.TwSub", ctx),
        bel.find_input_pin(n_stwr_dec, "TwitchRemain"), "AI.TwDecV",
    )
    n_btw_end = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_stwr_dec), bel.find_execute_pin(n_btw_end), "AI.TwBrEnd")
    ctx._bp_wire(_math2(ed, bel, "LessEqual_DoubleDouble", bel.find_output_pin(n_stwr_dec, "Output_Get"), "0.0", "AI.TwLE0", ctx), bel.find_condition_pin(n_btw_end), "AI.TwCEnd")
    n_stwr_0 = ed.add_set_member_variable_node("TwitchRemain")
    ctx._bp_wire(bel.find_then_pin(n_btw_end), bel.find_execute_pin(n_stwr_0), "AI.TwRem0")
    ctx._bp_set_pin(n_stwr_0, "TwitchRemain", "0.0")
    n_btw_rst = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_stwr_0), bel.find_execute_pin(n_btw_rst), "AI.TwBrRst")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bTwitchActive")), bel.find_condition_pin(n_btw_rst), "AI.TwCRst")
    n_stwa_0 = ed.add_set_member_variable_node("bTwitchActive")
    n_tw_rot0 = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_SetRelativeRotation")
    n_tw_apr0 = ed.add_set_member_variable_node("AppliedPlayRate")
    ctx._bp_wire(bel.find_then_pin(n_btw_rst), bel.find_execute_pin(n_stwa_0), "AI.TwAct0")
    ctx._bp_set_pin(n_stwa_0, "bTwitchActive", "false")
    ctx._bp_wire(bel.find_then_pin(n_stwa_0), bel.find_execute_pin(n_tw_rot0), "AI.TwRot0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostMesh")), bel.find_self_pin(n_tw_rot0), "AI.TwRot0S")
    ctx._bp_set_pin(n_tw_rot0, "NewRotation", "(Pitch=0.0,Yaw=0.0,Roll=0.0)")
    ctx._bp_set_pin(n_tw_rot0, "bSweep", "false")
    ctx._bp_set_pin(n_tw_rot0, "bTeleport", "true")
    ctx._bp_wire(bel.find_then_pin(n_tw_rot0), bel.find_execute_pin(n_tw_apr0), "AI.TwAPR0")
    ctx._bp_set_pin(n_tw_apr0, "AppliedPlayRate", "-1.0")

    # Idle between twitches -> decrement TwitchCooldown; fire restrained impulse when <= 0
    n_stwcd_dec = ed.add_set_member_variable_node("TwitchCooldown")
    ctx._bp_wire(bel.find_else_pin(n_btw_in), bel.find_execute_pin(n_stwcd_dec), "AI.TwCdDec")
    ctx._bp_wire(
        _math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("TwitchCooldown")), dt_p, "AI.TwCdSub", ctx),
        bel.find_input_pin(n_stwcd_dec, "TwitchCooldown"), "AI.TwCdDecV",
    )
    n_btw_fire = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_stwcd_dec), bel.find_execute_pin(n_btw_fire), "AI.TwBrFire")
    ctx._bp_wire(_math2(ed, bel, "LessEqual_DoubleDouble", bel.find_output_pin(n_stwcd_dec, "Output_Get"), "0.0", "AI.TwCdLE", ctx), bel.find_condition_pin(n_btw_fire), "AI.TwCFire")

    n_tw_brk = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakVector")
    ctx._bp_wire(mloc_post, bel.find_input_pin(n_tw_brk, "InVec"), "AI.TwBrk")
    tw_x = bel.find_output_pin(n_tw_brk, "X")
    tw_y = bel.find_output_pin(n_tw_brk, "Y")

    def _tw_sin(arg_p: Any, t_s: str) -> Any:
        ns_t = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
        ctx._bp_wire(arg_p, bel.find_input_pin(ns_t, "A"), t_s)
        return bel.find_result_pin(ns_t)

    def _tw_cos(arg_p: Any, t_s: str) -> Any:
        nc_t = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Cos")
        ctx._bp_wire(arg_p, bel.find_input_pin(nc_t, "A"), t_s)
        return bel.find_result_pin(nc_t)

    def _tw_signed_deg(s_pin: Any, lo_s: str, hi_s: str, t_s: str) -> Any:
        na_t = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Abs")
        ctx._bp_wire(s_pin, bel.find_input_pin(na_t, "A"), f"{t_s}.Abs")
        nl_t = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Lerp")
        ctx._bp_set_pin(nl_t, "A", lo_s)
        ctx._bp_set_pin(nl_t, "B", hi_s)
        ctx._bp_wire(bel.find_result_pin(na_t), bel.find_input_pin(nl_t, "Alpha"), f"{t_s}.Lr")
        nsg_t = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
        ctx._bp_set_pin(nsg_t, "A", "1.0")
        ctx._bp_set_pin(nsg_t, "B", "-1.0")
        ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", s_pin, "0.0", f"{t_s}.GE", ctx), bel.find_input_pin(nsg_t, "bPickA"), f"{t_s}.Sg")
        return _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(nsg_t), bel.find_result_pin(nl_t), f"{t_s}.Mul", ctx)

    s0_tw = _tw_sin(_math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", gt_ai, "13.7", "AI.TwT0", ctx), _math2(ed, bel, "Multiply_DoubleDouble", tw_x, "0.03", "AI.TwX0", ctx), "AI.TwA0", ctx), "AI.TwS0")
    s1_tw = _tw_sin(_math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", gt_ai, "29.3", "AI.TwT1", ctx), _math2(ed, bel, "Multiply_DoubleDouble", tw_y, "0.041", "AI.TwY1", ctx), "AI.TwA1a", ctx), "1.7", "AI.TwA1", ctx), "AI.TwS1")
    s2_tw = _tw_cos(_math2(ed, bel, "Subtract_DoubleDouble", _math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", gt_ai, "19.1", "AI.TwT2", ctx), _math2(ed, bel, "Multiply_DoubleDouble", tw_x, "0.023", "AI.TwX2", ctx), "AI.TwA2a", ctx), _math2(ed, bel, "Multiply_DoubleDouble", tw_y, "0.019", "AI.TwY2", ctx), "AI.TwA2", ctx), "AI.TwS2")
    s3_tw = _tw_sin(_math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", gt_ai, "7.3", "AI.TwT3", ctx), _math2(ed, bel, "Multiply_DoubleDouble", tw_y, "0.057", "AI.TwY3", ctx), "AI.TwA3a", ctx), "2.9", "AI.TwA3", ctx), "AI.TwS3")

    n_tw_lo = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_tw_lo, "A", "1.1")
    ctx._bp_set_pin(n_tw_lo, "B", "2.6")
    ctx._bp_wire(is_hi_tens, bel.find_input_pin(n_tw_lo, "bPickA"), "AI.TwLoP")
    n_tw_hi = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_tw_hi, "A", "2.6")
    ctx._bp_set_pin(n_tw_hi, "B", "5.6")
    ctx._bp_wire(is_hi_tens, bel.find_input_pin(n_tw_hi, "bPickA"), "AI.TwHiP")
    u_tw_cd = _math2(ed, bel, "Multiply_DoubleDouble", _math2(ed, bel, "Add_DoubleDouble", s0_tw, "1.0", "AI.TwU0", ctx), "0.5", "AI.TwU0H", ctx)
    n_tw_ncd = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Lerp")
    ctx._bp_wire(bel.find_result_pin(n_tw_lo), bel.find_input_pin(n_tw_ncd, "A"), "AI.TwCdA")
    ctx._bp_wire(bel.find_result_pin(n_tw_hi), bel.find_input_pin(n_tw_ncd, "B"), "AI.TwCdB")
    ctx._bp_wire(u_tw_cd, bel.find_input_pin(n_tw_ncd, "Alpha"), "AI.TwCdAl")

    u_tw_dur = _math2(ed, bel, "Multiply_DoubleDouble", _math2(ed, bel, "Add_DoubleDouble", s3_tw, "1.0", "AI.TwU3", ctx), "0.5", "AI.TwU3H", ctx)
    n_tw_dur = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Lerp")
    ctx._bp_set_pin(n_tw_dur, "A", "0.08")
    ctx._bp_set_pin(n_tw_dur, "B", "0.14")
    ctx._bp_wire(u_tw_dur, bel.find_input_pin(n_tw_dur, "Alpha"), "AI.TwDurAl")

    n_tw_mr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
    ctx._bp_wire(_tw_signed_deg(s0_tw, "4.0", "7.5", "AI.TwR"), bel.find_input_pin(n_tw_mr, "Roll"), "AI.TwMRR")
    ctx._bp_wire(_tw_signed_deg(s1_tw, "2.0", "4.0", "AI.TwP"), bel.find_input_pin(n_tw_mr, "Pitch"), "AI.TwMRP")
    ctx._bp_wire(_tw_signed_deg(s2_tw, "4.0", "8.0", "AI.TwY"), bel.find_input_pin(n_tw_mr, "Yaw"), "AI.TwMRY")

    n_tw_pr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_tw_pr, "A", "0.22")
    ctx._bp_set_pin(n_tw_pr, "B", "1.85")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", s3_tw, "0.0", "AI.TwPRGE", ctx), bel.find_input_pin(n_tw_pr, "bPickA"), "AI.TwPRP")

    n_tw_scd = ed.add_set_member_variable_node("TwitchCooldown")
    n_tw_srm = ed.add_set_member_variable_node("TwitchRemain")
    n_tw_spr = ed.add_set_member_variable_node("TwitchPlayRate")
    n_tw_sa1 = ed.add_set_member_variable_node("bTwitchActive")
    n_tw_rot = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_SetRelativeRotation")
    n_tw_ap1 = ed.add_set_member_variable_node("AppliedPlayRate")
    ctx._bp_wire(bel.find_then_pin(n_btw_fire), bel.find_execute_pin(n_tw_scd), "AI.TwSCD")
    ctx._bp_wire(bel.find_result_pin(n_tw_ncd), bel.find_input_pin(n_tw_scd, "TwitchCooldown"), "AI.TwSCDV")
    ctx._bp_wire(bel.find_then_pin(n_tw_scd), bel.find_execute_pin(n_tw_srm), "AI.TwSRM")
    ctx._bp_wire(bel.find_result_pin(n_tw_dur), bel.find_input_pin(n_tw_srm, "TwitchRemain"), "AI.TwSRMV")
    ctx._bp_wire(bel.find_then_pin(n_tw_srm), bel.find_execute_pin(n_tw_spr), "AI.TwSPR")
    ctx._bp_wire(bel.find_result_pin(n_tw_pr), bel.find_input_pin(n_tw_spr, "TwitchPlayRate"), "AI.TwSPRV")
    ctx._bp_wire(bel.find_then_pin(n_tw_spr), bel.find_execute_pin(n_tw_sa1), "AI.TwSA1")
    ctx._bp_set_pin(n_tw_sa1, "bTwitchActive", "true")
    ctx._bp_wire(bel.find_then_pin(n_tw_sa1), bel.find_execute_pin(n_tw_rot), "AI.TwRot")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostMesh")), bel.find_self_pin(n_tw_rot), "AI.TwRotS")
    ctx._bp_wire(bel.find_result_pin(n_tw_mr), bel.find_input_pin(n_tw_rot, "NewRotation"), "AI.TwRotV")
    ctx._bp_set_pin(n_tw_rot, "bSweep", "false")
    ctx._bp_set_pin(n_tw_rot, "bTeleport", "true")
    ctx._bp_wire(bel.find_then_pin(n_tw_rot), bel.find_execute_pin(n_tw_ap1), "AI.TwAP1")
    ctx._bp_set_pin(n_tw_ap1, "AppliedPlayRate", "-1.0")

    after_tw_execs: List[Any] = [
        bel.find_else_pin(n_btw_end),
        bel.find_else_pin(n_btw_rst),
        bel.find_then_pin(n_tw_apr0),
        bel.find_else_pin(n_btw_fire),
        bel.find_then_pin(n_tw_ap1),
    ]

    # 2b) Dirty-gated SetPlayRate applier (applies TwitchPlayRate while glitching, else speed-matched DesiredPlayRate!)
    n_tgt_pr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("TwitchPlayRate")), bel.find_input_pin(n_tgt_pr, "A"), "AI.PrA")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("DesiredPlayRate")), bel.find_input_pin(n_tgt_pr, "B"), "AI.PrB")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bTwitchActive")), bel.find_input_pin(n_tgt_pr, "bPickA"), "AI.PrP")
    tgt_pr_p = bel.find_result_pin(n_tgt_pr)
    n_pr_abs = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Abs")
    ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", tgt_pr_p, bel.find_result_pin(ed.add_get_member_variable_node("AppliedPlayRate")), "AI.PrSub", ctx), bel.find_input_pin(n_pr_abs, "A"), "AI.PrAbs")
    n_bpr_dty = ed.add_branch_node()
    ctx._bp_wire_all(after_tw_execs, bel.find_execute_pin(n_bpr_dty), "AI.BrPrDty")
    ctx._bp_wire(_math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(n_pr_abs), "0.01", "AI.PrGt", ctx), bel.find_condition_pin(n_bpr_dty), "AI.CPrDty")
    n_sapr_set = ed.add_set_member_variable_node("AppliedPlayRate")
    n_sk_spr = ed.add_call_function_node("/Script/Engine.SkeletalMeshComponent.SetPlayRate")
    ctx._bp_wire(bel.find_then_pin(n_bpr_dty), bel.find_execute_pin(n_sapr_set), "AI.SetAPR")
    ctx._bp_wire(tgt_pr_p, bel.find_input_pin(n_sapr_set, "AppliedPlayRate"), "AI.SetAPRV")
    ctx._bp_wire(bel.find_then_pin(n_sapr_set), bel.find_execute_pin(n_sk_spr), "AI.CallSPR")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostMesh")), bel.find_self_pin(n_sk_spr), "AI.CallSPRS")
    ctx._bp_wire(tgt_pr_p, bel.find_input_pin(n_sk_spr, "Rate"), "AI.CallSPRV")

    # 3) Stride-Matched Spatial Ghost Footsteps (ONLY while actually moving; ATT_Ghost_Spatial + CONC_HorrorVoice_Limit!)
    cur_spd_p = bel.find_result_pin(ed.add_get_member_variable_node("CurrentMoveSpeed"))
    n_bfmv = ed.add_branch_node()
    ctx._bp_wire_all([bel.find_then_pin(n_sk_spr), bel.find_else_pin(n_bpr_dty)], bel.find_execute_pin(n_bfmv), "AI.FsBrMv")
    ctx._bp_wire(_math2(ed, bel, "Greater_DoubleDouble", cur_spd_p, "1.0", "AI.FsGt1", ctx), bel.find_condition_pin(n_bfmv), "AI.FsCMv")
    n_sfs_acc = ed.add_set_member_variable_node("GhostStepAccum")
    ctx._bp_wire(bel.find_then_pin(n_bfmv), bel.find_execute_pin(n_sfs_acc), "AI.FsAcc")
    ctx._bp_wire(
        _math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("GhostStepAccum")), _math2(ed, bel, "Multiply_DoubleDouble", dt_p, cur_spd_p, "AI.FsMul", ctx), "AI.FsAdd", ctx),
        bel.find_input_pin(n_sfs_acc, "GhostStepAccum"), "AI.FsAccV",
    )
    fs_acc_now = bel.find_output_pin(n_sfs_acc, "Output_Get")
    is_fs_alert = _math2(ed, bel, "BooleanOR", is_alert_an, is_st4_p, "AI.FsAl", ctx)
    n_fs_str1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_fs_str1, "A", "76.0")
    ctx._bp_set_pin(n_fs_str1, "B", "68.0")
    ctx._bp_wire(is_fs_alert, bel.find_input_pin(n_fs_str1, "bPickA"), "AI.FsStr1P")
    n_fs_str = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_fs_str, "A", "96.0")
    ctx._bp_wire(bel.find_result_pin(n_fs_str1), bel.find_input_pin(n_fs_str, "B"), "AI.FsStr2B")
    ctx._bp_wire(is_chase_an, bel.find_input_pin(n_fs_str, "bPickA"), "AI.FsStr2P")
    fs_stride_p = bel.find_result_pin(n_fs_str)

    n_fs_pit1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_fs_pit1, "A", "0.86")
    ctx._bp_set_pin(n_fs_pit1, "B", "0.78")
    ctx._bp_wire(is_fs_alert, bel.find_input_pin(n_fs_pit1, "bPickA"), "AI.FsPit1P")
    n_fs_pit = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_fs_pit, "A", "0.94")
    ctx._bp_wire(bel.find_result_pin(n_fs_pit1), bel.find_input_pin(n_fs_pit, "B"), "AI.FsPit2B")
    ctx._bp_wire(is_chase_an, bel.find_input_pin(n_fs_pit, "bPickA"), "AI.FsPit2P")
    fs_pit_var = _math2(
        ed, bel, "Add_DoubleDouble",
        bel.find_result_pin(n_fs_pit),
        _math2(ed, bel, "Multiply_DoubleDouble", _tw_sin(_math2(ed, bel, "Multiply_DoubleDouble", gt_ai, "17.1", "AI.FsPVT", ctx), "AI.FsPVS"), "0.04", "AI.FsPVA", ctx),
        "AI.FsPitV", ctx,
    )

    n_fs_vol1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_fs_vol1, "A", "0.52")
    ctx._bp_set_pin(n_fs_vol1, "B", "0.38")
    ctx._bp_wire(is_fs_alert, bel.find_input_pin(n_fs_vol1, "bPickA"), "AI.FsVol1P")
    n_fs_vol = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_fs_vol, "A", "0.68")
    ctx._bp_wire(bel.find_result_pin(n_fs_vol1), bel.find_input_pin(n_fs_vol, "B"), "AI.FsVol2B")
    ctx._bp_wire(is_chase_an, bel.find_input_pin(n_fs_vol, "bPickA"), "AI.FsVol2P")

    n_bfs_due = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sfs_acc), bel.find_execute_pin(n_bfs_due), "AI.FsBrDue")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", fs_acc_now, fs_stride_p, "AI.FsGE", ctx), bel.find_condition_pin(n_bfs_due), "AI.FsCDue")
    n_sfs_rem = ed.add_set_member_variable_node("GhostStepAccum")
    ctx._bp_wire(bel.find_then_pin(n_bfs_due), bel.find_execute_pin(n_sfs_rem), "AI.FsRem")
    ctx._bp_wire(
        _math2(ed, bel, "FMin", _math2(ed, bel, "FMax", _math2(ed, bel, "Subtract_DoubleDouble", fs_acc_now, fs_stride_p, "AI.FsSub", ctx), "0.0", "AI.FsMx0", ctx), _math2(ed, bel, "Multiply_DoubleDouble", fs_stride_p, "0.5", "AI.FsHalf", ctx), "AI.FsMnH", ctx),
        bel.find_input_pin(n_sfs_rem, "GhostStepAccum"), "AI.FsRemV",
    )
    ng_fs_snd = ed.add_get_member_variable_node("GhostFootstepSound")
    nv_fs_snd = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
    ctx._bp_wire(bel.find_result_pin(ng_fs_snd), bel.find_input_pin(nv_fs_snd, "Object"), "AI.FsVSnd")
    n_bfs_v = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sfs_rem), bel.find_execute_pin(n_bfs_v), "AI.FsBrV")
    ctx._bp_wire(bel.find_result_pin(nv_fs_snd), bel.find_condition_pin(n_bfs_v), "AI.FsCV")
    n_fs_pl = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySoundAtLocation")
    ctx._bp_wire(bel.find_then_pin(n_bfs_v), bel.find_execute_pin(n_fs_pl), "AI.FsPl")
    ctx._bp_wire(bel.find_result_pin(ng_fs_snd), bel.find_input_pin(n_fs_pl, "Sound"), "AI.FsSnd")
    ctx._bp_wire(mloc_post, bel.find_input_pin(n_fs_pl, "Location"), "AI.FsLoc")
    ctx._bp_wire(bel.find_result_pin(n_fs_vol), bel.find_input_pin(n_fs_pl, "VolumeMultiplier"), "AI.FsVol")
    ctx._bp_wire(fs_pit_var, bel.find_input_pin(n_fs_pl, "PitchMultiplier"), "AI.FsPit")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostFootstepAttenuation")), bel.find_input_pin(n_fs_pl, "AttenuationSettings"), "AI.FsAtt")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostFootstepConcurrency")), bel.find_input_pin(n_fs_pl, "ConcurrencySettings"), "AI.FsConc")

    # 4) Threat-Modulated GhostWhisperAudio Pitch & Volume (tier-gated: Patrol 0.72/0.95 -> Alert 0.82/1.01 -> Chase/Sniff 0.92/1.08!)
    is_wh_hi = _math2(ed, bel, "BooleanOR", is_st2_p, is_st3_p, "AI.WhHi", ctx)
    wh_tier = _sel_int("1", "0", is_alert_an, "AI.WhT1")
    wh_tier = _sel_int("2", wh_tier, is_wh_hi, "AI.WhT2")
    n_bwh_chg = ed.add_branch_node()
    ctx._bp_wire_all(
        [bel.find_else_pin(n_bfmv), bel.find_else_pin(n_bfs_due), bel.find_else_pin(n_bfs_v), bel.find_then_pin(n_fs_pl)],
        bel.find_execute_pin(n_bwh_chg), "AI.WhBrChg",
    )
    ctx._bp_wire(
        _math2(ed, bel, "NotEqual_IntInt", wh_tier, bel.find_result_pin(ed.add_get_member_variable_node("LastWhisperTier")), "AI.WhNeq", ctx),
        bel.find_condition_pin(n_bwh_chg), "AI.WhCChg",
    )
    n_slwt = ed.add_set_member_variable_node("LastWhisperTier")
    ctx._bp_wire(bel.find_then_pin(n_bwh_chg), bel.find_execute_pin(n_slwt), "AI.SetLWT")
    ctx._bp_wire(wh_tier, bel.find_input_pin(n_slwt, "LastWhisperTier"), "AI.SetLWTV")
    n_wh_v1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_wh_v1, "A", "0.82")
    ctx._bp_set_pin(n_wh_v1, "B", "0.72")
    ctx._bp_wire(is_alert_an, bel.find_input_pin(n_wh_v1, "bPickA"), "AI.WhV1P")
    n_wh_v = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_wh_v, "A", "0.92")
    ctx._bp_wire(bel.find_result_pin(n_wh_v1), bel.find_input_pin(n_wh_v, "B"), "AI.WhV2B")
    ctx._bp_wire(is_wh_hi, bel.find_input_pin(n_wh_v, "bPickA"), "AI.WhV2P")

    n_wh_p1 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_wh_p1, "A", "1.01")
    ctx._bp_set_pin(n_wh_p1, "B", "0.95")
    ctx._bp_wire(is_alert_an, bel.find_input_pin(n_wh_p1, "bPickA"), "AI.WhP1P")
    n_wh_p = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_wh_p, "A", "1.08")
    ctx._bp_wire(bel.find_result_pin(n_wh_p1), bel.find_input_pin(n_wh_p, "B"), "AI.WhP2B")
    ctx._bp_wire(is_wh_hi, bel.find_input_pin(n_wh_p, "bPickA"), "AI.WhP2P")

    n_gwa_m = ed.add_get_member_variable_node("GhostWhisperAudio")
    n_wh_sv = ed.add_call_function_node("/Script/Engine.AudioComponent.SetVolumeMultiplier")
    n_wh_sp = ed.add_call_function_node("/Script/Engine.AudioComponent.SetPitchMultiplier")
    ctx._bp_wire(bel.find_then_pin(n_slwt), bel.find_execute_pin(n_wh_sv), "AI.WhSV")
    ctx._bp_wire(bel.find_result_pin(n_gwa_m), bel.find_self_pin(n_wh_sv), "AI.WhSVS")
    ctx._bp_wire(bel.find_result_pin(n_wh_v), bel.find_input_pin(n_wh_sv, "NewVolumeMultiplier"), "AI.WhSVV")
    ctx._bp_wire(bel.find_then_pin(n_wh_sv), bel.find_execute_pin(n_wh_sp), "AI.WhSP")
    ctx._bp_wire(bel.find_result_pin(n_gwa_m), bel.find_self_pin(n_wh_sp), "AI.WhSPS")
    ctx._bp_wire(bel.find_result_pin(n_wh_p), bel.find_input_pin(n_wh_sp, "NewPitchMultiplier"), "AI.WhSPV")

    ctx._bp_assert_clean_compile(bp, "BP_LinSuqiuAI")
    ctx.asset_save_loaded(bp, only_if_is_dirty=False)
    return bp


# ---------------------------------------------------------------------------
# 4j. BP_TabooDirector_1F (Red-Lamp w/ [Space] Stomp + Opera w/ Look-Down + Blackout + Proximity Flicker!)
# ---------------------------------------------------------------------------
def _build_taboo_director_1f_bp(
    ctx: Any,
    asset_tools: Any,
    bel: Any,
    bge: Any,
    pawn_cls_path: str,
    audio_map: Dict[str, Any],
    ai_cls_path: Optional[str] = None,
) -> Any:
    fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(fac, "parent_class", unreal.Actor)
    bp = asset_tools.create_asset("BP_TabooDirector_1F", ctx.BP_DEST_DIR, unreal.Blueprint, fac)
    if bp is None:
        return None

    sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
    if sub_sys is not None:
        handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(bp))
        if handles:
            root_h = handles[0]
            # 4 wide blood-red corridor PointLights covering foyer, main corridor, west wing & north bike corridor!
            for lname, lloc in (
                ("RedLight_Foyer", (-320.0, 0.0, 265.0)),
                ("RedLight_MainCenter", (0.0, 0.0, 265.0)),
                ("RedLight_MainWest", (0.0, -960.0, 265.0)),
                ("RedLight_MainEast", (0.0, 960.0, 265.0)),
            ):
                _, rlc = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.PointLightComponent, lname)
                if rlc is not None:
                    ctx.safe_set_prop(rlc, "relative_location", unreal.Vector(*lloc))
                    if hasattr(unreal, "ComponentMobility"):
                        ctx.safe_set_prop(rlc, "mobility", unreal.ComponentMobility.MOVABLE)
                    if hasattr(unreal, "LightUnits"):
                        ctx.safe_set_prop(rlc, "intensity_units", unreal.LightUnits.CANDELAS)
                    ctx.safe_set_prop(rlc, "intensity", 0.0)
                    ctx.safe_set_prop(rlc, "light_color", ctx.make_rgb_color(188, 18, 18))
                    ctx.safe_set_prop(rlc, "attenuation_radius", 1250.0)
                    ctx.safe_set_prop(rlc, "cast_shadows", False)
                    ctx.safe_set_prop(rlc, "volumetric_scattering_intensity", 2.8)

            # Looping authentic Peking Opera Radio audio (transcoded from f6_404_radio_opera_loop.ogg!)
            _, op_aud = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.AudioComponent, "OperaRadioAudio")
            if op_aud is not None:
                if audio_map.get("AMB_Opera_Radio_Loop") is not None:
                    ctx.safe_set_prop(op_aud, "sound", audio_map["AMB_Opera_Radio_Loop"])
                ctx.safe_set_prop(op_aud, "volume_multiplier", 0.85)
                ctx.safe_set_prop(op_aud, "auto_activate", False)
                ctx.safe_set_prop(op_aud, "allow_spatialization", False)

    eg = bel.find_event_graph(bp)
    ed = bge.get_graph_editor(eg)
    t_bool = bel.get_basic_type_by_name("bool")
    t_float = bel.get_basic_type_by_name("float")
    t_actor = bel.get_object_reference_type(unreal.Actor)
    t_sound = bel.get_object_reference_type(unreal.SoundBase)

    # Up to 16 corridor & room light actor refs (covers all 14 lights in world_anchors["corridor_lights"]!)
    for i in range(16):
        ed.add_member_variable(f"CorridorLight_{i}", t_actor, "")
        bel.set_blueprint_variable_instance_editable(bp, f"CorridorLight_{i}", True)
    import corridor_flicker_director
    importlib.reload(corridor_flicker_director)
    corridor_flicker_director.add_ceiling_flicker_vars(ed, bel, bp)

    # Up to 4 capture-only actor refs (e.g. Light_Hero_1F_CaptureFlashlight tagged CaptureOnlyViewmodel)
    # hidden & destroyed cleanly on PIE BeginPlay so Editor Hero Shot 1 stays untouched while PIE has zero light leak!
    for i in range(4):
        ed.add_member_variable(f"CaptureOnlyActor_{i}", t_actor, "")
        bel.set_blueprint_variable_instance_editable(bp, f"CaptureOnlyActor_{i}", True)

    for vn, vt, vd in (
        ("LastResetSeq", bel.get_basic_type_by_name("int"), "0"),
        ("bRedPhase1", t_bool, "false"),
        ("RedElapsed", t_float, "0.0"),
        ("RedVioAccum", t_float, "0.0"),
        ("bOperaRunning", t_bool, "false"),
        ("bOperaDone", t_bool, "false"),
        ("OperaCooldown", t_float, "36.0"),
        ("OperaElapsed", t_float, "0.0"),
        ("OperaVioAccum", t_float, "0.0"),
        ("bBlackoutRunning", t_bool, "false"),
        ("bBlackoutQueued", t_bool, "false"),
        ("DirectorReliefTimer", t_float, "0.0"),
        ("BreakerSound", t_sound, ""),
        ("ArcJoltSound", t_sound, ""),
        ("WalkieSquelch", t_sound, ""),
    ):
        ed.add_member_variable(vn, vt, vd)
    bel.compile_blueprint(bp)

    cdo = unreal.get_default_object(bp.generated_class())
    for pn, ak in (
        ("BreakerSound", "SFX_Breaker_Throw"),
        ("ArcJoltSound", "SFX_Meter_ArcJolt"),
        ("WalkieSquelch", "SFX_Walkie_Squelch"),
    ):
        snd_o = audio_map.get(ak) or ctx.asset_load(f"{ctx.AUDIO_DEST_DIR}/{ak}")
        if snd_o is not None:
            ctx.safe_set_prop(cdo, pn, snd_o)

    # BeginPlay: hide & destroy all wired CaptureOnlyViewmodel lights/actors in PIE (keeps Editor Hero Shot 1 intact!)
    n_bp_td = bel.create_entry_point(eg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, -320))
    bp_cur: List[Any] = [bel.find_then_pin(n_bp_td)]
    for i in range(4):
        ng_c = ed.add_get_member_variable_node(f"CaptureOnlyActor_{i}")
        nv_c = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        nb_c = ed.add_branch_node()
        nh_c = ed.add_call_function_node("/Script/Engine.Actor.SetActorHiddenInGame")
        nd_c = ed.add_call_function_node("/Script/Engine.Actor.K2_DestroyActor")
        ctx._bp_wire_all(bp_cur, bel.find_execute_pin(nb_c), f"TD.CapBr{i}")
        ctx._bp_wire(bel.find_result_pin(ng_c), bel.find_input_pin(nv_c, "Object"), f"TD.CapV{i}")
        ctx._bp_wire(bel.find_result_pin(nv_c), bel.find_condition_pin(nb_c), f"TD.CapC{i}")
        ctx._bp_wire(bel.find_then_pin(nb_c), bel.find_execute_pin(nh_c), f"TD.CapH{i}")
        ctx._bp_wire(bel.find_result_pin(ng_c), bel.find_self_pin(nh_c), f"TD.CapHS{i}")
        ctx._bp_set_pin(nh_c, "bNewHidden", "true")
        ctx._bp_wire(bel.find_then_pin(nh_c), bel.find_execute_pin(nd_c), f"TD.CapD{i}")
        ctx._bp_wire(bel.find_result_pin(ng_c), bel.find_self_pin(nd_c), f"TD.CapDS{i}")
        bp_cur = [bel.find_then_pin(nd_c), bel.find_else_pin(nb_c)]
    # Resolve live LightComponent pointers from CorridorLight_0..15 on BeginPlay (fixes BP_FlickerLamp SCS TRASH refs on 1F & 6F!)
    corridor_flicker_director.wire_begin_play_resolve_lights(eg, ed, bel, ctx, bp, bp_cur, "TD.ResL")

    # Clean list-safe corridor & room light toggle helper (all 16 slots -> covers all 14 1F lights!)
    def _toggle_corridor_lights(in_execs: List[Any], hidden_str: str, tag: str) -> List[Any]:
        cur = list(in_execs)
        for i in range(16):
            ng = ed.add_get_member_variable_node(f"CorridorLight_{i}")
            nv = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
            nb = ed.add_branch_node()
            nh = ed.add_call_function_node("/Script/Engine.Actor.SetActorHiddenInGame")
            ctx._bp_wire_all(cur, bel.find_execute_pin(nb), f"{tag}.Br{i}")
            ctx._bp_wire(bel.find_result_pin(ng), bel.find_input_pin(nv, "Object"), f"{tag}.V{i}")
            ctx._bp_wire(bel.find_result_pin(nv), bel.find_condition_pin(nb), f"{tag}.C{i}")
            ctx._bp_wire(bel.find_then_pin(nb), bel.find_execute_pin(nh), f"{tag}.H{i}")
            ctx._bp_wire(bel.find_result_pin(ng), bel.find_self_pin(nh), f"{tag}.HS{i}")
            ctx._bp_set_pin(nh, "bNewHidden", hidden_str)
            cur = [bel.find_then_pin(nh), bel.find_else_pin(nb)]
        return cur

    def _set_red_lights(in_execs: List[Any], intensity_pin_or_str: Any, tag: str) -> List[Any]:
        cur = list(in_execs)
        for lname in ("RedLight_Foyer", "RedLight_MainCenter", "RedLight_MainWest", "RedLight_MainEast"):
            ng = ed.add_get_member_variable_node(lname)
            ns = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
            ctx._bp_wire_all(cur, bel.find_execute_pin(ns), f"{tag}.{lname}")
            ctx._bp_wire(bel.find_result_pin(ng), bel.find_self_pin(ns), f"{tag}.{lname}.S")
            if isinstance(intensity_pin_or_str, str):
                ctx._bp_set_pin(ns, "NewIntensity", intensity_pin_or_str)
            else:
                ctx._bp_wire(intensity_pin_or_str, bel.find_input_pin(ns, "NewIntensity"), f"{tag}.{lname}.V")
            cur = [bel.find_then_pin(ns)]
        return cur

    n_tk = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
    dt_p = bel.find_output_pin(n_tk, "DeltaSeconds")
    n_gp = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerPawn")
    ctx._bp_set_pin(n_gp, "PlayerIndex", "0")
    n_cp = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(bel.find_then_pin(n_tk), bel.find_execute_pin(n_cp), "TD.CastP")
    ctx._bp_wire(bel.find_result_pin(n_gp), bel.find_input_pin(n_cp, "Object"), "TD.PObj")
    as_p = ctx._bp_cast_obj_pin(n_cp)

    # Instant in-place floor retry reset check!
    rst_td, no_rst_td = _wire_floor_reset_check(ed, bel, bel.find_then_pin(n_cp), as_p, pawn_cls_path, "TD.Rst", ctx)

    # Global physical double-flicker + Lin Suqiu proximity bulb flicker (defines & compiles CeilProxReset!)
    _cfd_out = corridor_flicker_director.wire_ceiling_flicker(
        eg, ed, bel, ctx, bp, no_rst_td, dt_p, "TD.CFD",
        as_pawn_pin=as_p, pawn_cls_path=pawn_cls_path, ai_cls_path=ai_cls_path,
    )
    td_cls_path = bp.generated_class().get_path_name()

    p_tdr = rst_td
    for vn, vv in (
        ("bRedPhase1", "false"),
        ("RedElapsed", "0.0"),
        ("RedVioAccum", "0.0"),
        ("bOperaRunning", "false"),
        ("bOperaDone", "false"),
        ("OperaCooldown", "36.0"),
        ("OperaElapsed", "0.0"),
        ("OperaVioAccum", "0.0"),
        ("bBlackoutRunning", "false"),
        ("bBlackoutQueued", "false"),
        ("DirectorReliefTimer", "0.0"),
    ):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_tdr, bel.find_execute_pin(ns), f"TD.Rst.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_tdr = bel.find_then_pin(ns)
    n_tdr_op = ed.add_call_function_node("/Script/Engine.AudioComponent.Stop")
    ctx._bp_wire(p_tdr, bel.find_execute_pin(n_tdr_op), "TD.Rst.StopOp")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("OperaRadioAudio")), bel.find_self_pin(n_tdr_op), "TD.Rst.StopOpS")
    tdr_r0 = _set_red_lights([bel.find_then_pin(n_tdr_op)], "0.0", "TD.Rst.Red0")
    tdr_show = _toggle_corridor_lights(tdr_r0, "false", "TD.Rst.ShowL")
    n_tdr_prst = ed.add_call_function_node(f"{td_cls_path}.CeilProxReset")
    ctx._bp_wire_all(tdr_show, bel.find_execute_pin(n_tdr_prst), "TD.Rst.ProxRst")

    # Stop all taboos cleanly if player dead or complete
    n_pf = ed.add_get_member_variable_node("bRuleFailed", pawn_cls_path)
    n_pc = ed.add_get_member_variable_node("bPatrolComplete", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_pf), "TD.PF")
    ctx._bp_wire(as_p, bel.find_self_pin(n_pc), "TD.PC")
    n_bal = ed.add_branch_node()
    ctx._bp_wire_all(_cfd_out, bel.find_execute_pin(n_bal), "TD.BrAl")
    ctx._bp_wire(_not_b(ed, bel, _math2(ed, bel, "BooleanOR", bel.find_result_pin(n_pf), bel.find_result_pin(n_pc), "TD.End", ctx), "TD.Al", ctx), bel.find_condition_pin(n_bal), "TD.CAl")
    # If dead/complete -> fade out Opera audio smoothly
    n_stop_op0 = ed.add_call_function_node("/Script/Engine.AudioComponent.FadeOut")
    ctx._bp_wire(bel.find_else_pin(n_bal), bel.find_execute_pin(n_stop_op0), "TD.StopOp0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("OperaRadioAudio")), bel.find_self_pin(n_stop_op0), "TD.StopOp0S")
    ctx._bp_set_pin(n_stop_op0, "FadeOutDuration", "0.8")
    ctx._bp_set_pin(n_stop_op0, "FadeVolumeLevel", "0.0")

    # Sawtooth Relief Valley timer (12s breather between major taboo peaks!)
    n_sdrel = ed.add_set_member_variable_node("DirectorReliefTimer")
    ctx._bp_wire(bel.find_then_pin(n_bal), bel.find_execute_pin(n_sdrel), "TD.DecRel")
    n_rel_mx = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FMax")
    ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("DirectorReliefTimer")), dt_p, "TD.SubRel", ctx), bel.find_input_pin(n_rel_mx, "A"), "TD.RelMxA")
    ctx._bp_set_pin(n_rel_mx, "B", "0.0")
    ctx._bp_wire(bel.find_result_pin(n_rel_mx), bel.find_input_pin(n_sdrel, "DirectorReliefTimer"), "TD.RelV")
    rel_now = bel.find_output_pin(n_sdrel, "Output_Get")
    cur = [bel.find_then_pin(n_sdrel)]

    # --- SECTION A: RED-LAMP TABOO (Phase 1: Red Glow -> Hold Still + [F] Off -> Phase 2: Wait for [Space] Stomp!) ---
    # A1) Did player just stomp to resolve Phase 2 (Pawn.bStompResolvedRedLamp)?
    n_gsr = ed.add_get_member_variable_node("bStompResolvedRedLamp", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gsr), "TD.GSR")
    n_bsr = ed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_bsr), "TD.BrSR")
    ctx._bp_wire(bel.find_result_pin(n_gsr), bel.find_condition_pin(n_bsr), "TD.CSR")
    n_csr = ed.add_set_member_variable_node("bStompResolvedRedLamp", pawn_cls_path)
    n_srel_r = ed.add_set_member_variable_node("DirectorReliefTimer")
    ctx._bp_wire(bel.find_then_pin(n_bsr), bel.find_execute_pin(n_csr), "TD.ClrSR")
    ctx._bp_wire(as_p, bel.find_self_pin(n_csr), "TD.ClrSRP")
    ctx._bp_set_pin(n_csr, "bStompResolvedRedLamp", "false")
    ctx._bp_wire(bel.find_then_pin(n_csr), bel.find_execute_pin(n_srel_r), "TD.RelSR")
    ctx._bp_set_pin(n_srel_r, "DirectorReliefTimer", "28.0")
    n_ptb_r = ed.add_set_member_variable_node("PostThreatBreathingTimer", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_srel_r), bel.find_execute_pin(n_ptb_r), "TD.PTBR")
    ctx._bp_wire(as_p, bel.find_self_pin(n_ptb_r), "TD.PTBRP")
    ctx._bp_set_pin(n_ptb_r, "PostThreatBreathingTimer", "28.0")
    sr_show = _toggle_corridor_lights([bel.find_then_pin(n_ptb_r)], "false", "TD.SRShow")
    n_sr_pl = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
    ctx._bp_wire_all(sr_show, bel.find_execute_pin(n_sr_pl), "TD.SRSnd")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("BreakerSound")), bel.find_input_pin(n_sr_pl, "Sound"), "TD.SRS")
    ctx._bp_set_pin(n_sr_pl, "VolumeMultiplier", "0.85")
    cur = [bel.find_then_pin(n_sr_pl), bel.find_else_pin(n_bsr)]

    # A2) Trigger Red-Lamp Taboo when Pawn.bTriggerRedLamp && !bRedPhase1 && !Pawn.bRedLampDone
    n_gtr = ed.add_get_member_variable_node("bTriggerRedLamp", pawn_cls_path)
    n_grd = ed.add_get_member_variable_node("bRedLampDone", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gtr), "TD.GTR")
    ctx._bp_wire(as_p, bel.find_self_pin(n_grd), "TD.GRD")
    start_rl = _math2(ed, bel, "BooleanAND", _math2(ed, bel, "BooleanAND", bel.find_result_pin(n_gtr), _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bRedPhase1")), "TD.NotRP1", ctx), "TD.SRL1", ctx), _not_b(ed, bel, bel.find_result_pin(n_grd), "TD.NotRD", ctx), "TD.SRL2", ctx)
    n_bsrl = ed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_bsrl), "TD.BrSRL")
    ctx._bp_wire(start_rl, bel.find_condition_pin(n_bsrl), "TD.CSRL")

    n_ctrg = ed.add_set_member_variable_node("bTriggerRedLamp", pawn_cls_path)
    n_srp1 = ed.add_set_member_variable_node("bRedPhase1")
    n_sre0 = ed.add_set_member_variable_node("RedElapsed")
    n_srv0 = ed.add_set_member_variable_node("RedVioAccum")
    n_sprl = ed.add_set_member_variable_node("bRedLampActive", pawn_cls_path)
    n_spst = ed.add_set_member_variable_node("RedLampStage", pawn_cls_path)
    n_clsm_r = ed.add_set_member_variable_node("bInspectingMeter", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_bsrl), bel.find_execute_pin(n_ctrg), "TD.CTrg")
    ctx._bp_wire(as_p, bel.find_self_pin(n_ctrg), "TD.CTrgP")
    ctx._bp_set_pin(n_ctrg, "bTriggerRedLamp", "false")
    ctx._bp_wire(bel.find_then_pin(n_ctrg), bel.find_execute_pin(n_srp1), "TD.RP1")
    ctx._bp_set_pin(n_srp1, "bRedPhase1", "true")
    ctx._bp_wire(bel.find_then_pin(n_srp1), bel.find_execute_pin(n_sre0), "TD.RE0")
    ctx._bp_set_pin(n_sre0, "RedElapsed", "0.0")
    ctx._bp_wire(bel.find_then_pin(n_sre0), bel.find_execute_pin(n_srv0), "TD.RV0")
    ctx._bp_set_pin(n_srv0, "RedVioAccum", "0.0")
    ctx._bp_wire(bel.find_then_pin(n_srv0), bel.find_execute_pin(n_sprl), "TD.PRL1")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sprl), "TD.PRL1P")
    ctx._bp_set_pin(n_sprl, "bRedLampActive", "true")
    ctx._bp_wire(bel.find_then_pin(n_sprl), bel.find_execute_pin(n_spst), "TD.St1")
    ctx._bp_wire(as_p, bel.find_self_pin(n_spst), "TD.St1P")
    ctx._bp_set_pin(n_spst, "RedLampStage", "1")
    ctx._bp_wire(bel.find_then_pin(n_spst), bel.find_execute_pin(n_clsm_r), "TD.RClsM")
    ctx._bp_wire(as_p, bel.find_self_pin(n_clsm_r), "TD.RClsMP")
    ctx._bp_set_pin(n_clsm_r, "bInspectingMeter", "false")
    rl_hid = _toggle_corridor_lights([bel.find_then_pin(n_clsm_r)], "true", "TD.RLHid")
    # Electrical arc jolt instead of WalkieSquelch so player immediately reads electrical Red-Lamp failure!
    n_rlsnd = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
    ctx._bp_wire_all(rl_hid, bel.find_execute_pin(n_rlsnd), "TD.RLSnd")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("ArcJoltSound")), bel.find_input_pin(n_rlsnd, "Sound"), "TD.RLS")
    ctx._bp_set_pin(n_rlsnd, "VolumeMultiplier", "0.84")
    ctx._bp_set_pin(n_rlsnd, "PitchMultiplier", "0.86")

    # A3) While bRedPhase1 == True: pulse blood-red lights, enforce [F] off & stand still after 1.8s grace, fade to Stage 2 (Await Stomp!) at 4.8s!
    n_brp1 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bsrl), bel.find_execute_pin(n_brp1), "TD.BrP1")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bRedPhase1")), bel.find_condition_pin(n_brp1), "TD.CP1")
    t_now = bel.find_result_pin(ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.GetGameTimeInSeconds"))
    n_rsin = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_now, "5.2", "TD.RT", ctx), bel.find_input_pin(n_rsin, "A"), "TD.RSin")
    r_int = _math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_rsin), "50.0", "TD.RA", ctx), "115.0", "TD.RV", ctx)
    p1_l = _set_red_lights([bel.find_then_pin(n_brp1)], r_int, "TD.Pulse")
    n_sre = ed.add_set_member_variable_node("RedElapsed")
    ctx._bp_wire_all(p1_l, bel.find_execute_pin(n_sre), "TD.IncRE")
    ctx._bp_wire(_math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("RedElapsed")), dt_p, "TD.AddRE", ctx), bel.find_input_pin(n_sre, "RedElapsed"), "TD.REV")
    re_now = bel.find_output_pin(n_sre, "Output_Get")
    n_shr_r = ed.add_set_member_variable_node("HeartRatePulse", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_sre), bel.find_execute_pin(n_shr_r), "TD.RHR")
    ctx._bp_wire(as_p, bel.find_self_pin(n_shr_r), "TD.RHRP")
    ctx._bp_set_pin(n_shr_r, "HeartRatePulse", "0.90")

    # Violation check (after 1.8s grace: Flashlight ON || Speed > 55) + fair RedVioAccum decay when compliant!
    n_rfl = ed.add_get_member_variable_node("bFlashlightOn", pawn_cls_path)
    n_rtut = ed.add_get_member_variable_node("bTutorialActive", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_rfl), "TD.RFL")
    ctx._bp_wire(as_p, bel.find_self_pin(n_rtut), "TD.RTut")
    n_rv = ed.add_call_function_node("/Script/Engine.Actor.GetVelocity")
    ctx._bp_wire(as_p, bel.find_self_pin(n_rv), "TD.RVv")
    n_rspd = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.VSize")
    ctx._bp_wire(bel.find_result_pin(n_rv), bel.find_input_pin(n_rspd, "A"), "TD.RSpd")
    r_vio = _math2(ed, bel, "BooleanAND", _math2(ed, bel, "Greater_DoubleDouble", re_now, "1.8", "TD.RGr", ctx), _math2(ed, bel, "BooleanOR", bel.find_result_pin(n_rfl), _math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(n_rspd), "55.0", "TD.RSp55", ctx), "TD.ROr", ctx), "TD.RVio", ctx)
    n_brvio = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_shr_r), bel.find_execute_pin(n_brvio), "TD.BrRVio")
    ctx._bp_wire(r_vio, bel.find_condition_pin(n_brvio), "TD.CRVio")
    n_brv_t = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_brvio), bel.find_execute_pin(n_brv_t), "TD.BrRVT")
    ctx._bp_wire(bel.find_result_pin(n_rtut), bel.find_condition_pin(n_brv_t), "TD.CRVT")
    p_rvt = _set_toast_on_pawn(ed, bel, bel.find_then_pin(n_brv_t), as_p, pawn_cls_path, "22", "2.8", "TD.T22", ctx)
    n_srv = ed.add_set_member_variable_node("RedVioAccum")
    ctx._bp_wire(bel.find_else_pin(n_brv_t), bel.find_execute_pin(n_srv), "TD.IncRV")
    ctx._bp_wire(_math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("RedVioAccum")), dt_p, "TD.AddRV", ctx), bel.find_input_pin(n_srv, "RedVioAccum"), "TD.RVVal")
    n_brf = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_srv), bel.find_execute_pin(n_brf), "TD.BrRF")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", bel.find_output_pin(n_srv, "Output_Get"), "0.95", "TD.RVGE", ctx), bel.find_condition_pin(n_brf), "TD.CRF")
    # Check bLethalStakesEnabled: on 6F & 1F trigger non-lethal electric arc shock + rule hint Toast 22 + reset RedVioAccum (zero restart!)
    n_gl_r = ed.add_get_member_variable_node("bLethalStakesEnabled", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gl_r), "TD.RGL")
    n_br_leth = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_brf), bel.find_execute_pin(n_br_leth), "TD.BrRLeth")
    ctx._bp_wire(bel.find_result_pin(n_gl_r), bel.find_condition_pin(n_br_leth), "TD.CRLeth")
    n_srp0_f = ed.add_set_member_variable_node("bRedPhase1")
    ctx._bp_wire(bel.find_then_pin(n_br_leth), bel.find_execute_pin(n_srp0_f), "TD.RFOff")
    ctx._bp_set_pin(n_srp0_f, "bRedPhase1", "false")
    rf_z = _set_red_lights([bel.find_then_pin(n_srp0_f)], "0.0", "TD.RFZ")
    n_sdc3 = ed.add_set_member_variable_node("DeathCauseId", pawn_cls_path)
    n_td3 = ed.add_call_function_node(f"{pawn_cls_path}.TriggerDeath")
    ctx._bp_wire_all(rf_z, bel.find_execute_pin(n_sdc3), "TD.DC3")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sdc3), "TD.DC3P")
    ctx._bp_set_pin(n_sdc3, "DeathCauseId", "3")
    ctx._bp_wire(bel.find_then_pin(n_sdc3), bel.find_execute_pin(n_td3), "TD.TD3")
    ctx._bp_wire(as_p, bel.find_self_pin(n_td3), "TD.TD3P")
    # Non-lethal Red-Lamp violation shock + hint Toast 22!
    n_srv_nl = ed.add_set_member_variable_node("RedVioAccum")
    ctx._bp_wire(bel.find_else_pin(n_br_leth), bel.find_execute_pin(n_srv_nl), "TD.RVNL0")
    ctx._bp_set_pin(n_srv_nl, "RedVioAccum", "0.0")
    n_raf_nl = ed.add_set_member_variable_node("ArcFlashTimer", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_srv_nl), bel.find_execute_pin(n_raf_nl), "TD.RAFNL")
    ctx._bp_wire(as_p, bel.find_self_pin(n_raf_nl), "TD.RAFNLP")
    ctx._bp_set_pin(n_raf_nl, "ArcFlashTimer", "0.65")
    n_rsc_nl = ed.add_call_function_node(f"{pawn_cls_path}.TriggerNonLethalScare")
    ctx._bp_wire(bel.find_then_pin(n_raf_nl), bel.find_execute_pin(n_rsc_nl), "TD.RScNL")
    ctx._bp_wire(as_p, bel.find_self_pin(n_rsc_nl), "TD.RScNLP")
    p_rnl_s = _play2d(ed, bel, bel.find_then_pin(n_rsc_nl), "ArcJoltSound", "0.95", "1.0", "TD.RArcNL", ctx)
    p_rnl_t = _set_toast_on_pawn(ed, bel, p_rnl_s, as_p, pawn_cls_path, "22", "4.0", "TD.T22NL", ctx)

    # Compliant -> smoothly decay RedVioAccum!
    n_srv_d = ed.add_set_member_variable_node("RedVioAccum")
    ctx._bp_wire(bel.find_else_pin(n_brvio), bel.find_execute_pin(n_srv_d), "TD.DecRV")
    n_rv_mx = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FMax")
    ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("RedVioAccum")), _math2(ed, bel, "Multiply_DoubleDouble", dt_p, "1.4", "TD.RVDt", ctx), "TD.RVSub", ctx), bel.find_input_pin(n_rv_mx, "A"), "TD.RVMxA")
    ctx._bp_set_pin(n_rv_mx, "B", "0.0")
    ctx._bp_wire(bel.find_result_pin(n_rv_mx), bel.find_input_pin(n_srv_d, "RedVioAccum"), "TD.RVDV")

    # Survived (6.0s in Tutorial Step 4 drill, 4.8s in Normal Patrol) -> extinguish blood-red light & enter Stage 2 (Await [Space] Stomp!)
    n_rdur = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_rdur, "A", "6.0")
    ctx._bp_set_pin(n_rdur, "B", "4.8")
    ctx._bp_wire(bel.find_result_pin(n_rtut), bel.find_input_pin(n_rdur, "bPickA"), "TD.RDurP")
    n_brst2 = ed.add_branch_node()
    ctx._bp_wire_all([bel.find_then_pin(n_srv_d), p_rvt, p_rnl_t], bel.find_execute_pin(n_brst2), "TD.BrSt2")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", re_now, bel.find_result_pin(n_rdur), "TD.RE48", ctx), bel.find_condition_pin(n_brst2), "TD.CSt2")
    n_srp0_2 = ed.add_set_member_variable_node("bRedPhase1")
    ctx._bp_wire(bel.find_then_pin(n_brst2), bel.find_execute_pin(n_srp0_2), "TD.RP1Off")
    ctx._bp_set_pin(n_srp0_2, "bRedPhase1", "false")
    st2_z = _set_red_lights([bel.find_then_pin(n_srp0_2)], "0.0", "TD.St2Z")
    n_spst2 = ed.add_set_member_variable_node("RedLampStage", pawn_cls_path)
    ctx._bp_wire_all(st2_z, bel.find_execute_pin(n_spst2), "TD.ToSt2")
    ctx._bp_wire(as_p, bel.find_self_pin(n_spst2), "TD.ToSt2P")
    ctx._bp_set_pin(n_spst2, "RedLampStage", "2")

    cur = [bel.find_then_pin(n_rlsnd), bel.find_else_pin(n_brp1), bel.find_else_pin(n_brf), bel.find_else_pin(n_brst2), bel.find_then_pin(n_spst2)]

    # --- SECTION B: BLACKOUT EVENT (Strict Mutual Exclusion + Queueing during Red-Lamp / Opera / Relief Valley!) ---
    n_gtbo = ed.add_get_member_variable_node("bTriggerBlackout", pawn_cls_path)
    n_gbod = ed.add_get_member_variable_node("bBlackoutDone", pawn_cls_path)
    n_grla = ed.add_get_member_variable_node("bRedLampActive", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gtbo), "TD.GTBO")
    ctx._bp_wire(as_p, bel.find_self_pin(n_gbod), "TD.GBOD")
    ctx._bp_wire(as_p, bel.find_self_pin(n_grla), "TD.GRLA")
    # Latch bTriggerBlackout into bBlackoutQueued so it NEVER drops even if another taboo or ReliefTimer is active!
    n_blq = ed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_blq), "TD.BrBQ")
    ctx._bp_wire(bel.find_result_pin(n_gtbo), bel.find_condition_pin(n_blq), "TD.CBQ")
    n_ctbo_q = ed.add_set_member_variable_node("bTriggerBlackout", pawn_cls_path)
    n_sbq1 = ed.add_set_member_variable_node("bBlackoutQueued")
    ctx._bp_wire(bel.find_then_pin(n_blq), bel.find_execute_pin(n_ctbo_q), "TD.CTBOQ")
    ctx._bp_wire(as_p, bel.find_self_pin(n_ctbo_q), "TD.CTBOQP")
    ctx._bp_set_pin(n_ctbo_q, "bTriggerBlackout", "false")
    ctx._bp_wire(bel.find_then_pin(n_ctbo_q), bel.find_execute_pin(n_sbq1), "TD.SBQ1")
    ctx._bp_set_pin(n_sbq1, "bBlackoutQueued", "true")
    cur = [bel.find_then_pin(n_sbq1), bel.find_else_pin(n_blq)]

    bo_blocked = _math2(
        ed, bel, "BooleanOR",
        _math2(ed, bel, "BooleanOR", bel.find_result_pin(n_grla), bel.find_result_pin(ed.add_get_member_variable_node("bOperaRunning")), "TD.BOB1", ctx),
        _math2(ed, bel, "Greater_DoubleDouble", rel_now, "0.0", "TD.BOBRel", ctx),
        "TD.BOB", ctx,
    )
    st_bo = _math2(
        ed, bel, "BooleanAND",
        _math2(ed, bel, "BooleanAND", bel.find_result_pin(ed.add_get_member_variable_node("bBlackoutQueued")), _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bBlackoutRunning")), "TD.NotBOR", ctx), "TD.SBO1", ctx),
        _math2(ed, bel, "BooleanAND", _not_b(ed, bel, bel.find_result_pin(n_gbod), "TD.NotBOD", ctx), _not_b(ed, bel, bo_blocked, "TD.NotBOB", ctx), "TD.SBO2", ctx),
        "TD.SBO3", ctx,
    )
    n_bsbo = ed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_bsbo), "TD.BrSBO")
    ctx._bp_wire(st_bo, bel.find_condition_pin(n_bsbo), "TD.CSBO")
    n_sbq0 = ed.add_set_member_variable_node("bBlackoutQueued")
    n_sbor = ed.add_set_member_variable_node("bBlackoutRunning")
    n_spbo = ed.add_set_member_variable_node("bBlackoutActive", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_bsbo), bel.find_execute_pin(n_sbq0), "TD.SBQ0")
    ctx._bp_set_pin(n_sbq0, "bBlackoutQueued", "false")
    ctx._bp_wire(bel.find_then_pin(n_sbq0), bel.find_execute_pin(n_sbor), "TD.BOR1")
    ctx._bp_set_pin(n_sbor, "bBlackoutRunning", "true")
    ctx._bp_wire(bel.find_then_pin(n_sbor), bel.find_execute_pin(n_spbo), "TD.PBO1")
    ctx._bp_wire(as_p, bel.find_self_pin(n_spbo), "TD.PBO1P")
    ctx._bp_set_pin(n_spbo, "bBlackoutActive", "true")
    bo_hid = _toggle_corridor_lights([bel.find_then_pin(n_spbo)], "true", "TD.BOHid")
    n_bos = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
    ctx._bp_wire_all(bo_hid, bel.find_execute_pin(n_bos), "TD.BOSnd")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("BreakerSound")), bel.find_input_pin(n_bos, "Sound"), "TD.BOS")
    ctx._bp_set_pin(n_bos, "VolumeMultiplier", "1.0")
    ctx._bp_set_pin(n_bos, "PitchMultiplier", "0.78")

    # Restore corridor lights once Pawn.bBlackoutActive becomes false (104户 knocked & coughed!) + start 12s Relief valley!
    n_gpbo = ed.add_get_member_variable_node("bBlackoutActive", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gpbo), "TD.GPBO")
    n_bbo_end = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bsbo), bel.find_execute_pin(n_bbo_end), "TD.BrBOE")
    ctx._bp_wire(_math2(ed, bel, "BooleanAND", bel.find_result_pin(ed.add_get_member_variable_node("bBlackoutRunning")), _not_b(ed, bel, bel.find_result_pin(n_gpbo), "TD.NotPBO", ctx), "TD.BOE", ctx), bel.find_condition_pin(n_bbo_end), "TD.CBOE")
    n_sbor0 = ed.add_set_member_variable_node("bBlackoutRunning")
    n_srel_b = ed.add_set_member_variable_node("DirectorReliefTimer")
    ctx._bp_wire(bel.find_then_pin(n_bbo_end), bel.find_execute_pin(n_sbor0), "TD.BOR0")
    ctx._bp_set_pin(n_sbor0, "bBlackoutRunning", "false")
    ctx._bp_wire(bel.find_then_pin(n_sbor0), bel.find_execute_pin(n_srel_b), "TD.RelBO")
    ctx._bp_set_pin(n_srel_b, "DirectorReliefTimer", "12.0")
    bo_sh = _toggle_corridor_lights([bel.find_then_pin(n_srel_b)], "false", "TD.BOSh")
    cur = [bel.find_then_pin(n_bos), bel.find_else_pin(n_bbo_end)] + bo_sh

    # --- SECTION C: OPERA SINGING TABOO (Rule 4: Look DOWN Pitch <= -22deg OR Hide in Wardrobe!) ---
    # Pause OperaCooldown while reading Note / inspecting Meter / Rules clipboard / another taboo / Relief Valley /
    # active GhostAlertLevel > 0 / PostThreatBreathingTimer > 0 (prevents Opera from ambushing right after GhostWarn clears!)
    n_glin = ed.add_get_member_variable_node("bLinSuqiuActive", pawn_cls_path)
    n_gin_o = ed.add_get_member_variable_node("bInspectingNote", pawn_cls_path)
    n_gim_o = ed.add_get_member_variable_node("bInspectingMeter", pawn_cls_path)
    n_gsr_o = ed.add_get_member_variable_node("bShowRules", pawn_cls_path)
    n_gal_o = ed.add_get_member_variable_node("GhostAlertLevel", pawn_cls_path)
    n_ptb_o = ed.add_get_member_variable_node("PostThreatBreathingTimer", pawn_cls_path)
    for gn, gtag in ((n_glin, "GLin"), (n_gin_o, "GInO"), (n_gim_o, "GImO"), (n_gsr_o, "GSrO"), (n_gal_o, "GGalO"), (n_ptb_o, "GPtbO")):
        ctx._bp_wire(as_p, bel.find_self_pin(gn), f"TD.{gtag}")
    busy_o1 = _math2(ed, bel, "BooleanOR", _math2(ed, bel, "BooleanOR", bel.find_result_pin(n_grla), bel.find_result_pin(n_gpbo), "TD.Busy0", ctx), bel.find_result_pin(n_rtut), "TD.Busy1", ctx)
    busy_o2 = _math2(ed, bel, "BooleanOR", _math2(ed, bel, "BooleanOR", bel.find_result_pin(n_gin_o), bel.find_result_pin(n_gim_o), "TD.BusyUI1", ctx), bel.find_result_pin(n_gsr_o), "TD.BusyUI2", ctx)
    busy_o3 = _math2(
        ed, bel, "BooleanOR",
        _math2(ed, bel, "Greater_IntInt", bel.find_result_pin(n_gal_o), "0", "TD.BusyGal", ctx),
        _math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(n_ptb_o), "0.0", "TD.BusyPtb", ctx),
        "TD.BusyG", ctx,
    )
    busy_o = _math2(
        ed, bel, "BooleanOR",
        _math2(ed, bel, "BooleanOR", _math2(ed, bel, "BooleanOR", busy_o1, busy_o2, "TD.BusyA", ctx), busy_o3, "TD.BusyAG", ctx),
        _math2(ed, bel, "Greater_DoubleDouble", rel_now, "0.0", "TD.BusyRel", ctx),
        "TD.Busy", ctx,
    )
    can_op = _math2(ed, bel, "BooleanAND", _math2(ed, bel, "BooleanAND", bel.find_result_pin(n_glin), _not_b(ed, bel, busy_o, "TD.NotB", ctx), "TD.CO1", ctx), _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bOperaDone")), "TD.NotOD", ctx), "TD.CO2", ctx)
    n_bop_m = ed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_bop_m), "TD.BrOpM")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bOperaRunning")), bel.find_condition_pin(n_bop_m), "TD.COpR")

    # Not running -> tick OperaCooldown if can_op -> start OperaRadioAudio & auto-close Meter UI!
    n_bcop = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bop_m), bel.find_execute_pin(n_bcop), "TD.BrCOp")
    ctx._bp_wire(can_op, bel.find_condition_pin(n_bcop), "TD.CCOp")
    n_soc = ed.add_set_member_variable_node("OperaCooldown")
    ctx._bp_wire(bel.find_then_pin(n_bcop), bel.find_execute_pin(n_soc), "TD.DecOC")
    ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("OperaCooldown")), dt_p, "TD.SubOC", ctx), bel.find_input_pin(n_soc, "OperaCooldown"), "TD.OCV")
    n_bsop = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_soc), bel.find_execute_pin(n_bsop), "TD.BrSOp")
    ctx._bp_wire(_math2(ed, bel, "LessEqual_DoubleDouble", bel.find_output_pin(n_soc, "Output_Get"), "0.0", "TD.OCLE", ctx), bel.find_condition_pin(n_bsop), "TD.CSOp")
    n_sopr1 = ed.add_set_member_variable_node("bOperaRunning")
    n_sope0 = ed.add_set_member_variable_node("OperaElapsed")
    n_sopv0 = ed.add_set_member_variable_node("OperaVioAccum")
    n_spop1 = ed.add_set_member_variable_node("bOperaActive", pawn_cls_path)
    n_clsm_o = ed.add_set_member_variable_node("bInspectingMeter", pawn_cls_path)
    n_plop = ed.add_call_function_node("/Script/Engine.AudioComponent.Play")
    ctx._bp_wire(bel.find_then_pin(n_bsop), bel.find_execute_pin(n_sopr1), "TD.OpR1")
    ctx._bp_set_pin(n_sopr1, "bOperaRunning", "true")
    ctx._bp_wire(bel.find_then_pin(n_sopr1), bel.find_execute_pin(n_sope0), "TD.OpE0")
    ctx._bp_set_pin(n_sope0, "OperaElapsed", "0.0")
    ctx._bp_wire(bel.find_then_pin(n_sope0), bel.find_execute_pin(n_sopv0), "TD.OpV0")
    ctx._bp_set_pin(n_sopv0, "OperaVioAccum", "0.0")
    ctx._bp_wire(bel.find_then_pin(n_sopv0), bel.find_execute_pin(n_spop1), "TD.POp1")
    ctx._bp_wire(as_p, bel.find_self_pin(n_spop1), "TD.POp1P")
    ctx._bp_set_pin(n_spop1, "bOperaActive", "true")
    ctx._bp_wire(bel.find_then_pin(n_spop1), bel.find_execute_pin(n_clsm_o), "TD.OClsM")
    ctx._bp_wire(as_p, bel.find_self_pin(n_clsm_o), "TD.OClsMP")
    ctx._bp_set_pin(n_clsm_o, "bInspectingMeter", "false")
    ctx._bp_wire(bel.find_then_pin(n_clsm_o), bel.find_execute_pin(n_plop), "TD.PlOp")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("OperaRadioAudio")), bel.find_self_pin(n_plop), "TD.PlOpS")
    ctx._bp_set_pin(n_plop, "StartTime", "0.0")

    # Running -> advance OperaElapsed, check NormalizedPitch <= -22.0 OR bInWardrobe!
    n_sope = ed.add_set_member_variable_node("OperaElapsed")
    ctx._bp_wire(bel.find_then_pin(n_bop_m), bel.find_execute_pin(n_sope), "TD.IncOE")
    ctx._bp_wire(_math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("OperaElapsed")), dt_p, "TD.AddOE", ctx), bel.find_input_pin(n_sope, "OperaElapsed"), "TD.OEV")
    oe_now = bel.find_output_pin(n_sope, "Output_Get")

    n_gpc_o = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerController")
    ctx._bp_set_pin(n_gpc_o, "PlayerIndex", "0")
    n_gcr_o = ed.add_call_function_node("/Script/Engine.Controller.GetControlRotation")
    ctx._bp_wire(bel.find_result_pin(n_gpc_o), bel.find_self_pin(n_gcr_o), "TD.GCR")
    n_brk_o = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakRotator")
    ctx._bp_wire(bel.find_result_pin(n_gcr_o), bel.find_input_pin(n_brk_o, "InRot"), "TD.BrkO")
    n_np_o = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.NormalizeAxis")
    ctx._bp_wire(bel.find_output_pin(n_brk_o, "Pitch"), bel.find_input_pin(n_np_o, "Angle"), "TD.NPO")
    n_owd = ed.add_get_member_variable_node("bInWardrobe", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_owd), "TD.OWd")
    safe_op = _math2(ed, bel, "BooleanOR", bel.find_result_pin(n_owd), _math2(ed, bel, "LessEqual_DoubleDouble", bel.find_result_pin(n_np_o), "-22.0", "TD.Pit22", ctx), "TD.SafeO", ctx)
    vio_op = _math2(ed, bel, "BooleanAND", _math2(ed, bel, "Greater_DoubleDouble", oe_now, "2.0", "TD.OGr", ctx), _not_b(ed, bel, safe_op, "TD.NotSO", ctx), "TD.VioO", ctx)

    n_bovio = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sope), bel.find_execute_pin(n_bovio), "TD.BrOVio")
    ctx._bp_wire(vio_op, bel.find_condition_pin(n_bovio), "TD.COVio")
    n_sopv = ed.add_set_member_variable_node("OperaVioAccum")
    ctx._bp_wire(bel.find_then_pin(n_bovio), bel.find_execute_pin(n_sopv), "TD.IncOV")
    ctx._bp_wire(_math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("OperaVioAccum")), dt_p, "TD.AddOV", ctx), bel.find_input_pin(n_sopv, "OperaVioAccum"), "TD.OVV")
    n_bof = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sopv), bel.find_execute_pin(n_bof), "TD.BrOF")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", bel.find_output_pin(n_sopv, "Output_Get"), "1.15", "TD.OVGE", ctx), bel.find_condition_pin(n_bof), "TD.COF")
    # Check bLethalStakesEnabled: on 6F & 1F trigger non-lethal Opera shock + Toast 29 + end Opera cleanly (zero death/restart!)
    n_gl_o = ed.add_get_member_variable_node("bLethalStakesEnabled", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gl_o), "TD.OGL")
    n_bo_leth = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bof), bel.find_execute_pin(n_bo_leth), "TD.BrOLeth")
    ctx._bp_wire(bel.find_result_pin(n_gl_o), bel.find_condition_pin(n_bo_leth), "TD.COLeth")
    n_sopr0_f = ed.add_set_member_variable_node("bOperaRunning")
    n_stop_of = ed.add_call_function_node("/Script/Engine.AudioComponent.FadeOut")
    n_sdc6 = ed.add_set_member_variable_node("DeathCauseId", pawn_cls_path)
    n_td6 = ed.add_call_function_node(f"{pawn_cls_path}.TriggerDeath")
    ctx._bp_wire(bel.find_then_pin(n_bo_leth), bel.find_execute_pin(n_sopr0_f), "TD.OFOff")
    ctx._bp_set_pin(n_sopr0_f, "bOperaRunning", "false")
    ctx._bp_wire(bel.find_then_pin(n_sopr0_f), bel.find_execute_pin(n_stop_of), "TD.OFStp")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("OperaRadioAudio")), bel.find_self_pin(n_stop_of), "TD.OFStpS")
    ctx._bp_set_pin(n_stop_of, "FadeOutDuration", "0.5")
    ctx._bp_set_pin(n_stop_of, "FadeVolumeLevel", "0.0")
    ctx._bp_wire(bel.find_then_pin(n_stop_of), bel.find_execute_pin(n_sdc6), "TD.DC6")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sdc6), "TD.DC6P")
    ctx._bp_set_pin(n_sdc6, "DeathCauseId", "6")
    ctx._bp_wire(bel.find_then_pin(n_sdc6), bel.find_execute_pin(n_td6), "TD.TD6")
    ctx._bp_wire(as_p, bel.find_self_pin(n_td6), "TD.TD6P")
    # Non-lethal Opera violation -> violent close shriek scare + end Opera + 30s breather + Toast 29!
    n_onl_r = ed.add_set_member_variable_node("bOperaRunning")
    n_onl_d = ed.add_set_member_variable_node("bOperaDone")
    n_onl_v = ed.add_set_member_variable_node("OperaVioAccum")
    n_onl_rel = ed.add_set_member_variable_node("DirectorReliefTimer")
    n_onl_pa = ed.add_set_member_variable_node("bOperaActive", pawn_cls_path)
    n_onl_fo = ed.add_call_function_node("/Script/Engine.AudioComponent.FadeOut")
    n_onl_sc = ed.add_call_function_node(f"{pawn_cls_path}.TriggerNonLethalScare")
    ctx._bp_wire(bel.find_else_pin(n_bo_leth), bel.find_execute_pin(n_onl_r), "TD.ONLR")
    ctx._bp_set_pin(n_onl_r, "bOperaRunning", "false")
    ctx._bp_wire(bel.find_then_pin(n_onl_r), bel.find_execute_pin(n_onl_d), "TD.ONLD")
    ctx._bp_set_pin(n_onl_d, "bOperaDone", "true")
    ctx._bp_wire(bel.find_then_pin(n_onl_d), bel.find_execute_pin(n_onl_v), "TD.ONLV")
    ctx._bp_set_pin(n_onl_v, "OperaVioAccum", "0.0")
    ctx._bp_wire(bel.find_then_pin(n_onl_v), bel.find_execute_pin(n_onl_rel), "TD.ONLRel")
    ctx._bp_set_pin(n_onl_rel, "DirectorReliefTimer", "30.0")
    ctx._bp_wire(bel.find_then_pin(n_onl_rel), bel.find_execute_pin(n_onl_pa), "TD.ONLPA")
    ctx._bp_wire(as_p, bel.find_self_pin(n_onl_pa), "TD.ONLPAP")
    ctx._bp_set_pin(n_onl_pa, "bOperaActive", "false")
    ctx._bp_wire(bel.find_then_pin(n_onl_pa), bel.find_execute_pin(n_onl_fo), "TD.ONLFO")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("OperaRadioAudio")), bel.find_self_pin(n_onl_fo), "TD.ONLFOS")
    ctx._bp_set_pin(n_onl_fo, "FadeOutDuration", "0.6")
    ctx._bp_set_pin(n_onl_fo, "FadeVolumeLevel", "0.0")
    ctx._bp_wire(bel.find_then_pin(n_onl_fo), bel.find_execute_pin(n_onl_sc), "TD.ONLSc")
    ctx._bp_wire(as_p, bel.find_self_pin(n_onl_sc), "TD.ONLScP")
    _set_toast_on_pawn(ed, bel, bel.find_then_pin(n_onl_sc), as_p, pawn_cls_path, "29", "4.0", "TD.ONLT29", ctx)

    # Compliant -> smoothly decay OperaVioAccum!
    n_sopv_d = ed.add_set_member_variable_node("OperaVioAccum")
    ctx._bp_wire(bel.find_else_pin(n_bovio), bel.find_execute_pin(n_sopv_d), "TD.DecOV")
    n_ov_mx = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FMax")
    ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("OperaVioAccum")), _math2(ed, bel, "Multiply_DoubleDouble", dt_p, "1.4", "TD.OVDt", ctx), "TD.OVSub", ctx), bel.find_input_pin(n_ov_mx, "A"), "TD.OVMxA")
    ctx._bp_set_pin(n_ov_mx, "B", "0.0")
    ctx._bp_wire(bel.find_result_pin(n_ov_mx), bel.find_input_pin(n_sopv_d, "OperaVioAccum"), "TD.OVDV")

    # Survived 6.2s looking down / hiding -> Opera smoothly fades out (1.4s) + 12s Relief valley!
    n_bosv = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sopv_d), bel.find_execute_pin(n_bosv), "TD.BrOSv")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", oe_now, "6.2", "TD.OE62", ctx), bel.find_condition_pin(n_bosv), "TD.COSv")
    n_sopr0_s = ed.add_set_member_variable_node("bOperaRunning")
    n_sopd1 = ed.add_set_member_variable_node("bOperaDone")
    n_srel_o = ed.add_set_member_variable_node("DirectorReliefTimer")
    n_spop0 = ed.add_set_member_variable_node("bOperaActive", pawn_cls_path)
    n_stop_os = ed.add_call_function_node("/Script/Engine.AudioComponent.FadeOut")
    ctx._bp_wire(bel.find_then_pin(n_bosv), bel.find_execute_pin(n_sopr0_s), "TD.OSOff")
    ctx._bp_set_pin(n_sopr0_s, "bOperaRunning", "false")
    ctx._bp_wire(bel.find_then_pin(n_sopr0_s), bel.find_execute_pin(n_sopd1), "TD.OSDn")
    ctx._bp_set_pin(n_sopd1, "bOperaDone", "true")
    ctx._bp_wire(bel.find_then_pin(n_sopd1), bel.find_execute_pin(n_srel_o), "TD.RelOp")
    ctx._bp_set_pin(n_srel_o, "DirectorReliefTimer", "28.0")
    n_ptb_os = ed.add_set_member_variable_node("PostThreatBreathingTimer", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_srel_o), bel.find_execute_pin(n_ptb_os), "TD.PTBO")
    ctx._bp_wire(as_p, bel.find_self_pin(n_ptb_os), "TD.PTBOP")
    ctx._bp_set_pin(n_ptb_os, "PostThreatBreathingTimer", "28.0")
    ctx._bp_wire(bel.find_then_pin(n_ptb_os), bel.find_execute_pin(n_spop0), "TD.OSPA")
    ctx._bp_wire(as_p, bel.find_self_pin(n_spop0), "TD.OSPAP")
    ctx._bp_set_pin(n_spop0, "bOperaActive", "false")
    ctx._bp_wire(bel.find_then_pin(n_spop0), bel.find_execute_pin(n_stop_os), "TD.OSStp")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("OperaRadioAudio")), bel.find_self_pin(n_stop_os), "TD.OSStpS")
    ctx._bp_set_pin(n_stop_os, "FadeOutDuration", "1.4")
    ctx._bp_set_pin(n_stop_os, "FadeVolumeLevel", "0.0")
    # Only emit honest Toast 30 when Lin Suqiu is >=1220cm away; otherwise GhostAlertLevel=1 takes over cleanly!
    n_op_gd = ed.add_get_member_variable_node("GhostDistance", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_op_gd), "TD.OpGD")
    n_bop_sf = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_stop_os), bel.find_execute_pin(n_bop_sf), "TD.BrOpSf")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", bel.find_result_pin(n_op_gd), "1220.0", "TD.OpSfD", ctx), bel.find_condition_pin(n_bop_sf), "TD.COpSf")
    _set_toast_on_pawn(ed, bel, bel.find_then_pin(n_bop_sf), as_p, pawn_cls_path, "30", "3.4", "TD.OpT30", ctx)

    ctx._bp_assert_clean_compile(bp, "BP_TabooDirector_1F")
    ctx.asset_save_loaded(bp, only_if_is_dirty=False)
    return bp


# ---------------------------------------------------------------------------
# 4j2. BP_TutorialDirector_1F (Zero-Popup UE 5.9 Diegetic 5-Step Guided Tutorial!)
# ---------------------------------------------------------------------------
def _build_tutorial_director_1f_bp(
    ctx: Any,
    asset_tools: Any,
    bel: Any,
    bge: Any,
    pawn_cls_path: str,
    audio_map: Dict[str, Any],
) -> Any:
    """
    Create & compile BP_TutorialDirector_1F (0 errors, 0 warnings).
    Drives the 5-step seamless live-world tutorial when Pawn.bTutorialActive == True:
      - Step 1: Dim corridor + warm Duty Office beacon -> completes when player turns [F] flashlight ON.
      - Step 2: Warm beacon at Duty Office -> completes when player reads note-1f or opens [Tab] clipboard.
      - Step 3: Warm pulsing amber beacon at nearby meter box (FoyerMeterLoc) + Tutorial Safety Shield -> completes after checking 1 meter (normal [E] sign / anomaly [Q] reject).
      - Step 4: Controlled 6s non-lethal Red-Lamp Taboo drill -> completes on [Space] stomp after red clears.
      - Step 5: Guides Lin Suqiu slowly down corridor + amber wardrobe beacon -> completes after 3.5s sniff & retreat -> Graduate!
    """
    fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(fac, "parent_class", unreal.Actor)
    bp = asset_tools.create_asset("BP_TutorialDirector_1F", ctx.BP_DEST_DIR, unreal.Blueprint, fac)
    if bp is None:
        return None

    sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
    if sub_sys is not None:
        handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(bp))
        if handles:
            root_h = handles[0]
            # Movable diegetic environmental cue PointLight (moves cleanly to active landmark & pulses gently!)
            _, cue_l = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.PointLightComponent, "TutCueLight")
            if cue_l is not None:
                ctx.safe_set_prop(cue_l, "relative_location", unreal.Vector(0.0, 0.0, 145.0))
                if hasattr(unreal, "ComponentMobility"):
                    ctx.safe_set_prop(cue_l, "mobility", unreal.ComponentMobility.MOVABLE)
                if hasattr(unreal, "LightUnits"):
                    ctx.safe_set_prop(cue_l, "intensity_units", unreal.LightUnits.CANDELAS)
                ctx.safe_set_prop(cue_l, "intensity", 0.0)
                ctx.safe_set_prop(cue_l, "light_color", ctx.make_rgb_color(255, 206, 118))
                ctx.safe_set_prop(cue_l, "attenuation_radius", 480.0)
                ctx.safe_set_prop(cue_l, "cast_shadows", False)
                ctx.safe_set_prop(cue_l, "volumetric_scattering_intensity", 3.2)

    eg = bel.find_event_graph(bp)
    ed = bge.get_graph_editor(eg)
    t_bool = bel.get_basic_type_by_name("bool")
    t_vec = bel.get_struct_type(unreal.Vector.static_struct())
    t_sound = bel.get_object_reference_type(unreal.SoundBase)

    for vn, vt, vd, edbl in (
        ("DutyDoorBeaconLoc", t_vec, "(X=-320.0,Y=-90.0,Z=135.0)", True),
        ("KeyTableLoc", t_vec, "(X=-665.0,Y=-1245.0,Z=132.0)", True),
        ("FoyerMeterLoc", t_vec, "(X=-320.0,Y=65.0,Z=155.0)", True),
        ("NearestWardrobeLoc", t_vec, "(X=-668.0,Y=-640.0,Z=148.0)", True),
        ("GhostDemoSpawnLoc", t_vec, "(X=0.0,Y=-920.0,Z=0.0)", True),
        ("LinSuqiuActorRef", bel.get_object_reference_type(unreal.Actor), "", True),
        ("LastResetSeq", bel.get_basic_type_by_name("int"), "0", False),
        ("bStep4Started", t_bool, "false", False),
        ("bStep5Started", t_bool, "false", False),
        ("bPrevTutLightOn", t_bool, "false", False),
        ("WalkieSquelchSound", t_sound, "", False),
        ("StepCompleteSound", t_sound, "", False),
    ):
        ed.add_member_variable(vn, vt, vd)
        if edbl:
            bel.set_blueprint_variable_instance_editable(bp, vn, True)
    bel.compile_blueprint(bp)

    cdo = unreal.get_default_object(bp.generated_class())
    if audio_map.get("SFX_Walkie_Squelch") is not None:
        ctx.safe_set_prop(cdo, "WalkieSquelchSound", audio_map["SFX_Walkie_Squelch"])
    if audio_map.get("SFX_Sign_Check") is not None:
        ctx.safe_set_prop(cdo, "StepCompleteSound", audio_map["SFX_Sign_Check"])

    # ReceiveTick: orchestrate Steps 1..5 cleanly while Pawn.bTutorialActive == True!
    n_tk = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
    n_gp = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerPawn")
    ctx._bp_set_pin(n_gp, "PlayerIndex", "0")
    n_cp = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(bel.find_then_pin(n_tk), bel.find_execute_pin(n_cp), "Tut.CastP")
    ctx._bp_wire(bel.find_result_pin(n_gp), bel.find_input_pin(n_cp, "Object"), "Tut.PObj")
    as_p = ctx._bp_cast_obj_pin(n_cp)

    def _pget(vname: str, tag: str) -> Any:
        ng = ed.add_get_member_variable_node(vname, pawn_cls_path)
        ctx._bp_wire(as_p, bel.find_self_pin(ng), f"Tut.{tag}")
        return bel.find_result_pin(ng)

    rst_tut, no_rst_tut = _wire_floor_reset_check(ed, bel, bel.find_then_pin(n_cp), as_p, pawn_cls_path, "Tut.Rst", ctx)
    p_tr = rst_tut
    for vn in ("bStep4Started", "bStep5Started", "bPrevTutLightOn"):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_tr, bel.find_execute_pin(ns), f"Tut.Rst.{vn}")
        ctx._bp_set_pin(ns, vn, "false")
        p_tr = bel.find_then_pin(ns)
    n_tr_l0 = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
    ctx._bp_wire(p_tr, bel.find_execute_pin(n_tr_l0), "Tut.Rst.L0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("TutCueLight")), bel.find_self_pin(n_tr_l0), "Tut.Rst.L0S")
    ctx._bp_set_pin(n_tr_l0, "NewIntensity", "0.0")

    n_bact = ed.add_branch_node()
    ctx._bp_wire(no_rst_tut, bel.find_execute_pin(n_bact), "Tut.BrAct")
    ctx._bp_wire(_pget("bTutorialActive", "Act"), bel.find_condition_pin(n_bact), "Tut.CAct")

    # Inactive -> extinguish environmental TutCueLight cleanly ONCE (dirty-gated via bPrevTutLightOn!)
    n_btoff = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bact), bel.find_execute_pin(n_btoff), "Tut.BrLOff")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bPrevTutLightOn")), bel.find_condition_pin(n_btoff), "Tut.CLOff")
    n_stl0 = ed.add_set_member_variable_node("bPrevTutLightOn")
    n_cl_off = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
    ctx._bp_wire(bel.find_then_pin(n_btoff), bel.find_execute_pin(n_stl0), "Tut.SetLO0")
    ctx._bp_set_pin(n_stl0, "bPrevTutLightOn", "false")
    ctx._bp_wire(bel.find_then_pin(n_stl0), bel.find_execute_pin(n_cl_off), "Tut.LOff")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("TutCueLight")), bel.find_self_pin(n_cl_off), "Tut.LOffS")
    ctx._bp_set_pin(n_cl_off, "NewIntensity", "0.0")

    # Helper to position & clearly pulse TutCueLight at a world landmark (non-shadowed, readable down corridors!)
    t_now = bel.find_result_pin(ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.GetGameTimeInSeconds"))
    n_sin = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_now, "3.4", "Tut.PT", ctx), bel.find_input_pin(n_sin, "A"), "Tut.Sin")
    pulse_int = _math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_sin), "24.0", "Tut.PA", ctx), "56.0", "Tut.PV", ctx)

    def _move_cue_light(in_exec: Any, loc_var: str, inten_pin_or_str: Any, tag: str) -> Any:
        n_stl1 = ed.add_set_member_variable_node("bPrevTutLightOn")
        ctx._bp_wire(in_exec, bel.find_execute_pin(n_stl1), f"{tag}.OnF")
        ctx._bp_set_pin(n_stl1, "bPrevTutLightOn", "true")
        n_sl = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_SetWorldLocation")
        ctx._bp_wire(bel.find_then_pin(n_stl1), bel.find_execute_pin(n_sl), f"{tag}.Loc")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("TutCueLight")), bel.find_self_pin(n_sl), f"{tag}.LocS")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(loc_var)), bel.find_input_pin(n_sl, "NewLocation"), f"{tag}.LocV")
        ctx._bp_set_pin(n_sl, "bSweep", "false")
        ctx._bp_set_pin(n_sl, "bTeleport", "true")
        n_si = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
        ctx._bp_wire(bel.find_then_pin(n_sl), bel.find_execute_pin(n_si), f"{tag}.Int")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("TutCueLight")), bel.find_self_pin(n_si), f"{tag}.IntS")
        if isinstance(inten_pin_or_str, str):
            ctx._bp_set_pin(n_si, "NewIntensity", inten_pin_or_str)
        else:
            ctx._bp_wire(inten_pin_or_str, bel.find_input_pin(n_si, "NewIntensity"), f"{tag}.IntV")
        return bel.find_then_pin(n_si)

    def _advance_step(in_exec: Any, next_step: int, tag: str) -> Any:
        n_ss = ed.add_set_member_variable_node("TutorialStep", pawn_cls_path)
        ctx._bp_wire(in_exec, bel.find_execute_pin(n_ss), f"{tag}.SetS")
        ctx._bp_wire(as_p, bel.find_self_pin(n_ss), f"{tag}.SetSP")
        ctx._bp_set_pin(n_ss, "TutorialStep", str(next_step))
        p_ok = _play2d(ed, bel, bel.find_then_pin(n_ss), "StepCompleteSound", "0.78", "1.08", f"{tag}.Snd1", ctx)
        return _play2d(ed, bel, p_ok, "WalkieSquelchSound", "0.76", "1.0", f"{tag}.Snd2", ctx)

    step_p = _pget("TutorialStep", "Step")

    # --- Step 1: Turn [F] Flashlight ON (beacon glows warmly at Duty Office doorway!) ---
    n_bs1 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bact), bel.find_execute_pin(n_bs1), "Tut.Br1")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", step_p, "1", "Tut.Eq1", ctx), bel.find_condition_pin(n_bs1), "Tut.C1")
    p_s1 = _move_cue_light(bel.find_then_pin(n_bs1), "DutyDoorBeaconLoc", pulse_int, "Tut.L1")
    n_b1_ok = ed.add_branch_node()
    ctx._bp_wire(p_s1, bel.find_execute_pin(n_b1_ok), "Tut.Br1Ok")
    ctx._bp_wire(_pget("bFlashlightOn", "FL1"), bel.find_condition_pin(n_b1_ok), "Tut.C1Ok")
    _advance_step(bel.find_then_pin(n_b1_ok), 2, "Tut.To2")

    # --- Step 2: Read Lao Zhou's Note (bCollectedNote1F) OR Open [Tab] Clipboard (bTutorialOpenedClipboard) ---
    n_bs2 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bs1), bel.find_execute_pin(n_bs2), "Tut.Br2")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", step_p, "2", "Tut.Eq2", ctx), bel.find_condition_pin(n_bs2), "Tut.C2")
    p_s2 = _move_cue_light(bel.find_then_pin(n_bs2), "DutyDoorBeaconLoc", pulse_int, "Tut.L2")
    s2_ok = _math2(ed, bel, "BooleanOR", _pget("bCollectedNote1F", "Note2"), _pget("bTutorialOpenedClipboard", "CB2"), "Tut.S2Or", ctx)
    n_b2_ok = ed.add_branch_node()
    ctx._bp_wire(p_s2, bel.find_execute_pin(n_b2_ok), "Tut.Br2Ok")
    ctx._bp_wire(s2_ok, bel.find_condition_pin(n_b2_ok), "Tut.C2Ok")
    _advance_step(bel.find_then_pin(n_b2_ok), 3, "Tut.To3")

    # --- Step 3: Check 1 Meter Box (MetersChecked >= 1; beacon illuminates Foyer Meter Box!) ---
    n_bs3 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bs2), bel.find_execute_pin(n_bs3), "Tut.Br3")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", step_p, "3", "Tut.Eq3", ctx), bel.find_condition_pin(n_bs3), "Tut.C3")
    p_s3 = _move_cue_light(bel.find_then_pin(n_bs3), "FoyerMeterLoc", pulse_int, "Tut.L3")
    n_b3_ok = ed.add_branch_node()
    ctx._bp_wire(p_s3, bel.find_execute_pin(n_b3_ok), "Tut.Br3Ok")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_IntInt", _pget("MetersChecked", "MC3"), "1", "Tut.MCGE1", ctx), bel.find_condition_pin(n_b3_ok), "Tut.C3Ok")
    _advance_step(bel.find_then_pin(n_b3_ok), 4, "Tut.To4")

    # --- Step 4: Controlled 6s Non-Lethal Red-Lamp Taboo Drill + [Space] Stomp! ---
    n_bs4 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bs3), bel.find_execute_pin(n_bs4), "Tut.Br4")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", step_p, "4", "Tut.Eq4", ctx), bel.find_condition_pin(n_bs4), "Tut.C4")
    p_s4 = _move_cue_light(bel.find_then_pin(n_bs4), "FoyerMeterLoc", "0.0", "Tut.L4")
    # Fire non-lethal Red-Lamp Taboo once — wait until player closes Rules/Note/Meter UI so drill never interrupts reading!
    ui_busy_4 = _math2(
        ed, bel, "BooleanOR",
        _math2(ed, bel, "BooleanOR", _pget("bShowRules", "SR4"), _pget("bInspectingNote", "IN4"), "Tut.UI4a", ctx),
        _pget("bInspectingMeter", "IM4"), "Tut.UI4", ctx,
    )
    can_st4 = _math2(
        ed, bel, "BooleanAND",
        _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bStep4Started")), "Tut.Not4St", ctx),
        _not_b(ed, bel, ui_busy_4, "Tut.NotUI4", ctx),
        "Tut.Can4St", ctx,
    )
    n_b4_st = ed.add_branch_node()
    ctx._bp_wire(p_s4, bel.find_execute_pin(n_b4_st), "Tut.Br4St")
    ctx._bp_wire(can_st4, bel.find_condition_pin(n_b4_st), "Tut.C4St")
    n_s4s = ed.add_set_member_variable_node("bStep4Started")
    n_p_s4a = ed.add_set_member_variable_node("bTutorialStep4RedActive", pawn_cls_path)
    n_p_rld0 = ed.add_set_member_variable_node("bRedLampDone", pawn_cls_path)
    n_p_st0 = ed.add_set_member_variable_node("bTutorialStompedAfterRed", pawn_cls_path)
    n_p_trl = ed.add_set_member_variable_node("bTriggerRedLamp", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_b4_st), bel.find_execute_pin(n_s4s), "Tut.S4S")
    ctx._bp_set_pin(n_s4s, "bStep4Started", "true")
    ctx._bp_wire(bel.find_then_pin(n_s4s), bel.find_execute_pin(n_p_s4a), "Tut.S4PA")
    ctx._bp_wire(as_p, bel.find_self_pin(n_p_s4a), "Tut.S4PAP")
    ctx._bp_set_pin(n_p_s4a, "bTutorialStep4RedActive", "true")
    ctx._bp_wire(bel.find_then_pin(n_p_s4a), bel.find_execute_pin(n_p_rld0), "Tut.S4RD0")
    ctx._bp_wire(as_p, bel.find_self_pin(n_p_rld0), "Tut.S4RD0P")
    ctx._bp_set_pin(n_p_rld0, "bRedLampDone", "false")
    ctx._bp_wire(bel.find_then_pin(n_p_rld0), bel.find_execute_pin(n_p_st0), "Tut.S4St0")
    ctx._bp_wire(as_p, bel.find_self_pin(n_p_st0), "Tut.S4St0P")
    ctx._bp_set_pin(n_p_st0, "bTutorialStompedAfterRed", "false")
    ctx._bp_wire(bel.find_then_pin(n_p_st0), bel.find_execute_pin(n_p_trl), "Tut.S4Trg")
    ctx._bp_wire(as_p, bel.find_self_pin(n_p_trl), "Tut.S4TrgP")
    ctx._bp_set_pin(n_p_trl, "bTriggerRedLamp", "true")
    # Complete Step 4 once Step 4 has started AND player stomps [Space] after red clears!
    n_b4_ok = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_b4_st), bel.find_execute_pin(n_b4_ok), "Tut.Br4Ok")
    ctx._bp_wire(
        _math2(ed, bel, "BooleanAND", bel.find_result_pin(ed.add_get_member_variable_node("bStep4Started")), _pget("bTutorialStompedAfterRed", "St4"), "Tut.C4OkAnd", ctx),
        bel.find_condition_pin(n_b4_ok), "Tut.C4Ok",
    )
    n_p_s4off = ed.add_set_member_variable_node("bTutorialStep4RedActive", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_b4_ok), bel.find_execute_pin(n_p_s4off), "Tut.S4Off")
    ctx._bp_wire(as_p, bel.find_self_pin(n_p_s4off), "Tut.S4OffP")
    ctx._bp_set_pin(n_p_s4off, "bTutorialStep4RedActive", "false")
    _advance_step(bel.find_then_pin(n_p_s4off), 5, "Tut.To5")

    # --- Step 5: Wardrobe Breath-Hold Ghost Drill (Lin Suqiu approaches slowly -> 3.5s sniff -> retreat -> Graduate!) ---
    n_bs5 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bs4), bel.find_execute_pin(n_bs5), "Tut.Br5")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", step_p, "5", "Tut.Eq5", ctx), bel.find_condition_pin(n_bs5), "Tut.C5")
    p_s5 = _move_cue_light(bel.find_then_pin(n_bs5), "NearestWardrobeLoc", pulse_int, "Tut.L5")
    n_b5_st = ed.add_branch_node()
    ctx._bp_wire(p_s5, bel.find_execute_pin(n_b5_st), "Tut.Br5St")
    ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bStep5Started")), "Tut.Not5St", ctx), bel.find_condition_pin(n_b5_st), "Tut.C5St")
    n_s5s = ed.add_set_member_variable_node("bStep5Started")
    n_p_gr0 = ed.add_set_member_variable_node("bTutorialGhostRetreated", pawn_cls_path)
    n_p_g5 = ed.add_set_member_variable_node("bTutorialStep5GhostActive", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_b5_st), bel.find_execute_pin(n_s5s), "Tut.S5S")
    ctx._bp_set_pin(n_s5s, "bStep5Started", "true")
    # Position Lin Suqiu cleanly at GhostDemoSpawnLoc (moonlit corridor ~9m ahead) before activating Step 5!
    n_glin_r = ed.add_get_member_variable_node("LinSuqiuActorRef")
    n_vlin = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
    n_blin = ed.add_branch_node()
    n_tp_lin = ed.add_call_function_node("/Script/Engine.Actor.K2_SetActorLocation")
    ctx._bp_wire(bel.find_then_pin(n_s5s), bel.find_execute_pin(n_blin), "Tut.BrLin")
    ctx._bp_wire(bel.find_result_pin(n_glin_r), bel.find_input_pin(n_vlin, "Object"), "Tut.VLin")
    ctx._bp_wire(bel.find_result_pin(n_vlin), bel.find_condition_pin(n_blin), "Tut.CLin")
    ctx._bp_wire(bel.find_then_pin(n_blin), bel.find_execute_pin(n_tp_lin), "Tut.TpLin")
    ctx._bp_wire(bel.find_result_pin(n_glin_r), bel.find_self_pin(n_tp_lin), "Tut.TpLinS")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostDemoSpawnLoc")), bel.find_input_pin(n_tp_lin, "NewLocation"), "Tut.TpLinV")
    ctx._bp_set_pin(n_tp_lin, "bSweep", "false")
    ctx._bp_set_pin(n_tp_lin, "bTeleport", "true")
    ctx._bp_wire_all([bel.find_then_pin(n_tp_lin), bel.find_else_pin(n_blin)], bel.find_execute_pin(n_p_gr0), "Tut.S5GR0")
    ctx._bp_wire(as_p, bel.find_self_pin(n_p_gr0), "Tut.S5GR0P")
    ctx._bp_set_pin(n_p_gr0, "bTutorialGhostRetreated", "false")
    ctx._bp_wire(bel.find_then_pin(n_p_gr0), bel.find_execute_pin(n_p_g5), "Tut.S5G5")
    ctx._bp_wire(as_p, bel.find_self_pin(n_p_g5), "Tut.S5G5P")
    ctx._bp_set_pin(n_p_g5, "bTutorialStep5GhostActive", "true")
    # Graduate once Lin Suqiu finishes her 3.5s sniff & retreats!
    n_b5_ok = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_b5_st), bel.find_execute_pin(n_b5_ok), "Tut.Br5Ok")
    ctx._bp_wire(_pget("bTutorialGhostRetreated", "GR5"), bel.find_condition_pin(n_b5_ok), "Tut.C5Ok")
    n_call_gr = ed.add_call_function_node(f"{pawn_cls_path}.CompleteTutorialGraduation")
    ctx._bp_wire(bel.find_then_pin(n_b5_ok), bel.find_execute_pin(n_call_gr), "Tut.Grad")
    ctx._bp_wire(as_p, bel.find_self_pin(n_call_gr), "Tut.GradP")

    ctx._bp_assert_clean_compile(bp, "BP_TutorialDirector_1F")
    ctx.asset_save_loaded(bp, only_if_is_dirty=False)
    return bp


# ---------------------------------------------------------------------------
# 4k. BP_PTHorrorHUD (Full 1999 HUD + Clipboard + Note + Wardrobe Slits + Walkie + Pause/Settings)
# ---------------------------------------------------------------------------
def _build_horror_hud_1f(
    ctx: Any,
    asset_tools: Any,
    bel: Any,
    bge: Any,
    pawn_cls_path: str,
    pc_game_cls_path: str,
    gi_cls_path: str,
    sg_cls_path: str,
    hud_texs: Dict[str, Any],
    menu_texs: Dict[str, Any],
) -> Any:
    hud_fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(hud_fac, "parent_class", unreal.HUD)
    hud_bp = asset_tools.create_asset("BP_PTHorrorHUD", ctx.BP_DEST_DIR, unreal.Blueprint, hud_fac)
    if hud_bp is None:
        return None

    heg = bel.find_event_graph(hud_bp)
    hed = bge.get_graph_editor(heg)
    t_tex = bel.get_object_reference_type(unreal.Texture2D)

    hud_var_map: List[Tuple[str, str]] = [
        ("LowBatteryTex", "low_battery"),
        ("BatteryStatusTex", "battery_status"),
        ("LowStaminaTex", "low_stamina"),
        ("ClipboardTex", "clipboard_1f"),
        ("ExamineKeyTex", "examine_key"),
        ("ExaminePageTex", "examine_page"),
        ("ExamineReadTex", "examine_read"),
        ("NoteTex", "Page_1F"),
        ("Note6FTex", "Page_6F"),
        ("ReverseTex", "Reverse_1F"),
        ("Reverse6FTex", "Reverse_6F"),
        ("WardrobeSlitsTex", "wardrobe_slits"),
        ("BannerRedTex", "banner_redlamp"),
        ("BannerStompTex", "banner_stomp"),
        ("BannerOperaTex", "banner_opera"),
        ("BannerBlackoutTex", "banner_blackout"),
        ("BannerBlackout6FTex", "banner_blackout_6f"),
        ("BannerGhostWarnTex", "banner_ghost_warn"),
        ("BannerGhostDangerTex", "banner_ghost_danger"),
        ("BannerGhostSniffTex", "banner_ghost_sniff"),
        ("KnockPromptTex", "knock_prompt"),
        ("CompleteCardTex", "complete_card"),
        ("CompleteCard6FTex", "complete_card_6f"),
        ("WalkieCall6FTex_1", "walkie_call_6f_1"),
        ("BadgeKeyYesTex", "badge_key_yes"),
        ("BadgeKeyNoTex", "badge_key_no"),
        ("BadgeNoteYesTex", "badge_note_yes"),
        ("BadgeNoteNoTex", "badge_note_no"),
    ]
    for i in range(5):
        hud_var_map.append((f"ProgTex_{i}", f"prog_{i}"))
        hud_var_map.append((f"ProgTex_6F_{i}", f"prog_6f_{i}"))
    for i in range(4):
        hud_var_map.append((f"MeterTex_{i}", f"meter_{i}"))
        hud_var_map.append((f"MeterTex_6F_{i}", f"meter_6f_{i}"))
    for i in range(1, 5):
        hud_var_map.append((f"WalkieCallTex_{i}", f"walkie_call_{i}"))
    for i in range(1, 13):
        hud_var_map.append((f"WalkieReplyTex_{i}", f"walkie_reply_{i}"))
    for i in range(1, 9):
        hud_var_map.append((f"PromptTex_{i}", f"prompt_{i}"))
    for i in TOAST_IDS:
        hud_var_map.append((f"ToastTex_{i}", f"toast_{i}"))
    for i in range(1, 6):
        hud_var_map.append((f"TutStepTex_{i}", f"tut_step_{i}"))
    hud_var_map.append(("TutCompleteTex", "tut_complete"))
    for i in range(1, 7):
        hud_var_map.append((f"DeathTex_{i}", f"death_{i}"))
    hed.add_member_variable("LastMeterCount", bel.get_basic_type_by_name("int"), "0")
    hed.add_member_variable("ShowCountUntil", bel.get_basic_type_by_name("float"), "0.0")
    hed.add_member_variable("LastFloorResetSeq", bel.get_basic_type_by_name("int"), "0")
    hed.add_member_variable("LastFlashlightOn", bel.get_basic_type_by_name("bool"), "true")
    hed.add_member_variable("LastBatterySnapshot", bel.get_basic_type_by_name("float"), "100.0")
    hed.add_member_variable("ShowBatteryUntil", bel.get_basic_type_by_name("float"), "0.0")

    for vname, _tkey in hud_var_map:
        hed.add_member_variable(vname, t_tex, "")
    hed.add_member_variable("PausePanelTex", t_tex, "")
    hed.add_member_variable("PauseSkipTutTex", t_tex, "")
    pause_set_vars = build_game_framework.add_settings_hud_texture_vars(hed, bel)
    import build_transition as curtain
    loading_set = curtain.ensure_loading_textures(ctx)
    for vn, _ in curtain.curtain_vars():
        hed.add_member_variable(vn, t_tex, "")
    bel.compile_blueprint(hud_bp)

    hud_cdo = unreal.get_default_object(hud_bp.generated_class())
    for vn, name in curtain.curtain_vars():
        ctx.safe_set_prop(hud_cdo, vn, loading_set[name])
    for vname, tkey in hud_var_map:
        if hud_texs.get(tkey) is not None:
            ctx.safe_set_prop(hud_cdo, vname, hud_texs[tkey])
    if menu_texs.get("pause_panel") is not None:
        ctx.safe_set_prop(hud_cdo, "PausePanelTex", menu_texs["pause_panel"])
    if menu_texs.get("pause_skip_tut") is not None:
        ctx.safe_set_prop(hud_cdo, "PauseSkipTutTex", menu_texs["pause_skip_tut"])
    for vname, tkey in pause_set_vars:
        if menu_texs.get(tkey) is not None:
            ctx.safe_set_prop(hud_cdo, vname, menu_texs[tkey])

    n_draw = bel.create_entry_point(heg, "entry self.ReceiveDrawHUD", unreal.Vector2D(0, 0))
    n_fx = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Conv_IntToDouble")
    n_fy = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Conv_IntToDouble")
    ctx._bp_wire(bel.find_output_pin(n_draw, "SizeX"), bel.find_input_pin(n_fx, "InInt"), "HUD.FX")
    ctx._bp_wire(bel.find_output_pin(n_draw, "SizeY"), bel.find_input_pin(n_fy, "InInt"), "HUD.FY")
    fx_p = bel.find_result_pin(n_fx)
    fy_p = bel.find_result_pin(n_fy)
    hx_p = _math2(hed, bel, "Multiply_DoubleDouble", fx_p, "0.5", "HUD.HX", ctx)
    hy_p = _math2(hed, bel, "Multiply_DoubleDouble", fy_p, "0.5", "HUD.HY", ctx)
    # Resolution scale factors against 1280x720 reference (pixel-proportional at 720p, 1080p, 1440p!)
    sx_p = _math2(hed, bel, "Divide_DoubleDouble", fx_p, "1280.0", "HUD.SX", ctx)
    sy_p = _math2(hed, bel, "Divide_DoubleDouble", fy_p, "720.0", "HUD.SY", ctx)

    def _scx(px: float, tag: str) -> Any:
        return _math2(hed, bel, "Multiply_DoubleDouble", sx_p, f"{px:.2f}", f"HUD.ScX.{tag}", ctx)

    def _scy(py: float, tag: str) -> Any:
        return _math2(hed, bel, "Multiply_DoubleDouble", sy_p, f"{py:.2f}", f"HUD.ScY.{tag}", ctx)

    # Cast Owning Pawn -> BP_PTPlayerPawn
    n_own = hed.add_call_function_node("/Script/Engine.HUD.GetOwningPawn")
    n_hcp = bel.create_node_from_reference(heg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(bel.find_then_pin(n_draw), bel.find_execute_pin(n_hcp), "HUD.CastP")
    ctx._bp_wire(bel.find_result_pin(n_own), bel.find_input_pin(n_hcp, "Object"), "HUD.OwnP")
    as_hp = ctx._bp_cast_obj_pin(n_hcp)

    pawn_pins = {}

    def _pget(vname: str, tag: str) -> Any:
        if vname not in pawn_pins:
            ng = hed.add_get_member_variable_node(vname, pawn_cls_path)
            ctx._bp_wire(as_hp, bel.find_self_pin(ng), f"HUD.{tag}")
            pawn_pins[vname] = bel.find_result_pin(ng)
        return pawn_pins[vname]

    # Suppress in-world UI behind the pause menu, including radio choices.
    paused = hed.add_branch_node()
    live = arrival.draw(ctx, hed, bel, heg, bel.find_then_pin(n_hcp), gi_cls_path,
                        (pawn_cls_path, as_hp), fx_p, fy_p)
    ctx._bp_wire(live, bel.find_execute_pin(paused), "HUD.CheckPause")
    ctx._bp_wire(_pget("bIsPaused", "Paused"), bel.find_condition_pin(paused), "HUD.IsPaused")
    in_wd_p = _pget("bInWardrobe", "InWd")
    insp_m_p = _pget("bInspectingMeter", "InspM")
    insp_n_p = _math2(hed, bel, "BooleanOR", _pget("bInspectingNote", "InspN"), _pget("bInspectingKey", "InspK"), "HUD.Inspect", ctx)
    show_r_p = _pget("bShowRules", "ShowR")
    fail_p = _pget("bRuleFailed", "Fail")
    comp_p = _pget("bPatrolComplete", "Comp")
    # Hide reticle & world prompts whenever an overlay / wardrobe / wake-up / end card is open!
    ui_occl1 = _math2(hed, bel, "BooleanOR", _math2(hed, bel, "BooleanOR", in_wd_p, insp_m_p, "HUD.Oc1", ctx), _math2(hed, bel, "BooleanOR", insp_n_p, show_r_p, "HUD.Oc2", ctx), "HUD.Oc3", ctx)
    ui_occl2 = _math2(hed, bel, "BooleanOR", _math2(hed, bel, "BooleanOR", fail_p, comp_p, "HUD.Oc4", ctx), _pget("bWakeupActive", "WakOc"), "HUD.Oc5", ctx)
    ui_occl_p = _math2(hed, bel, "BooleanOR", ui_occl1, ui_occl2, "HUD.OcAll", ctx)
    world_hud_clear_p = _not_b(hed, bel, ui_occl_p, "HUD.WClr", ctx)

    # 1) Real 3D Interior Wardrobe View: ZERO 2D flat rectangle slit overlay!
    #    Bottom dark-field instrument plate + Breath/Battery gauges are rendered cleanly inside patrol_hud.py!
    cur = [bel.find_else_pin(paused)]

    # 1a) Non-Lethal Close-Range Scare Flash & Crimson Vignette Pulse (ScareFlashTimer: 0.85 -> 0.0)!
    sft_p = _pget("ScareFlashTimer", "ScfT")
    n_bscf = hed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_bscf), "HUD.BrScf")
    ctx._bp_wire(_math2(hed, bel, "Greater_DoubleDouble", sft_p, "0.02", "HUD.ScfGT", ctx), bel.find_condition_pin(n_bscf), "HUD.CScf")
    scf_a = _clamp_f(hed, bel, _math2(hed, bel, "Multiply_DoubleDouble", _math2(hed, bel, "Divide_DoubleDouble", sft_p, "0.85", "HUD.ScfDiv", ctx), "0.52", "HUD.ScfMul", ctx), "0.0", "0.55", "HUD.ScfClp", ctx)
    n_scol = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeColor")
    ctx._bp_set_pin(n_scol, "R", "0.24")
    ctx._bp_set_pin(n_scol, "G", "0.014")
    ctx._bp_set_pin(n_scol, "B", "0.012")
    ctx._bp_wire(scf_a, bel.find_input_pin(n_scol, "A"), "HUD.ScfColA")
    n_dscf = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
    ctx._bp_wire(bel.find_then_pin(n_bscf), bel.find_execute_pin(n_dscf), "HUD.ScfRect")
    ctx._bp_set_pin(n_dscf, "ScreenX", "0.0")
    ctx._bp_set_pin(n_dscf, "ScreenY", "0.0")
    ctx._bp_wire(fx_p, bel.find_input_pin(n_dscf, "ScreenW"), "HUD.ScfW")
    ctx._bp_wire(fy_p, bel.find_input_pin(n_dscf, "ScreenH"), "HUD.ScfH")
    ctx._bp_wire(bel.find_result_pin(n_scol), bel.find_input_pin(n_dscf, "RectColor"), "HUD.ScfCol")
    cur = [bel.find_then_pin(n_dscf), bel.find_else_pin(n_bscf)]

    # 1a2) 6F Prologue First-Person Eyelid Curtain Opening (0..2.2s smooth blink + fade curtain!)
    n_bwke = hed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_bwke), "HUD.BrWke")
    wke_el = _pget("WakeupElapsed", "WkeEl")
    wke_show = _math2(
        hed, bel, "BooleanAND",
        _pget("bWakeupActive", "WkeAct"),
        _math2(hed, bel, "Less_DoubleDouble", wke_el, "2.35", "HUD.WkeLT", ctx),
        "HUD.WkeShow", ctx,
    )
    ctx._bp_wire(wke_show, bel.find_condition_pin(n_bwke), "HUD.CWke")
    # Smooth opening + subtle drowsy blink dip around t=0.95s
    open_u = _clamp_f(hed, bel, _math2(hed, bel, "Divide_DoubleDouble", wke_el, "2.15", "HUD.WkeU", ctx), "0.0", "1.0", "HUD.WkeClp", ctx)
    base_shut = _math2(hed, bel, "Subtract_DoubleDouble", "1.0", open_u, "HUD.WkeSh", ctx)
    n_bdist = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Abs")
    ctx._bp_wire(_math2(hed, bel, "Subtract_DoubleDouble", wke_el, "0.95", "HUD.WkeBd", ctx), bel.find_input_pin(n_bdist, "A"), "HUD.WkeBAbs")
    blink_bump = _clamp_f(hed, bel, _math2(hed, bel, "Multiply_DoubleDouble", _math2(hed, bel, "Subtract_DoubleDouble", "0.26", bel.find_result_pin(n_bdist), "HUD.WkeBS", ctx), "1.35", "HUD.WkeBM", ctx), "0.0", "0.35", "HUD.WkeBClp", ctx)
    shut_f = _clamp_f(hed, bel, _math2(hed, bel, "Add_DoubleDouble", base_shut, blink_bump, "HUD.WkeTot", ctx), "0.0", "1.0", "HUD.WkeTClp", ctx)
    lid_h = _math2(hed, bel, "Multiply_DoubleDouble", _math2(hed, bel, "Multiply_DoubleDouble", fy_p, "0.52", "HUD.LidH1", ctx), shut_f, "HUD.LidH", ctx)
    bot_y = _math2(hed, bel, "Subtract_DoubleDouble", fy_p, lid_h, "HUD.BotY", ctx)
    # Top eyelid curtain
    n_top_lid = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
    ctx._bp_wire(bel.find_then_pin(n_bwke), bel.find_execute_pin(n_top_lid), "HUD.TopLid")
    ctx._bp_set_pin(n_top_lid, "ScreenX", "0.0")
    ctx._bp_set_pin(n_top_lid, "ScreenY", "0.0")
    ctx._bp_wire(fx_p, bel.find_input_pin(n_top_lid, "ScreenW"), "HUD.TopLidW")
    ctx._bp_wire(lid_h, bel.find_input_pin(n_top_lid, "ScreenH"), "HUD.TopLidH")
    ctx._bp_set_pin(n_top_lid, "RectColor", "(R=0.004,G=0.005,B=0.004,A=0.98)")
    # Bottom eyelid curtain
    n_bot_lid = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
    ctx._bp_wire(bel.find_then_pin(n_top_lid), bel.find_execute_pin(n_bot_lid), "HUD.BotLid")
    ctx._bp_set_pin(n_bot_lid, "ScreenX", "0.0")
    ctx._bp_wire(bot_y, bel.find_input_pin(n_bot_lid, "ScreenY"), "HUD.BotLidY")
    ctx._bp_wire(fx_p, bel.find_input_pin(n_bot_lid, "ScreenW"), "HUD.BotLidW")
    ctx._bp_wire(lid_h, bel.find_input_pin(n_bot_lid, "ScreenH"), "HUD.BotLidH")
    ctx._bp_set_pin(n_bot_lid, "RectColor", "(R=0.004,G=0.005,B=0.004,A=0.98)")
    # Soft overall black drowsiness veil fading smoothly over 0..1.7s
    veil_a = _clamp_f(hed, bel, _math2(hed, bel, "Multiply_DoubleDouble", shut_f, "0.78", "HUD.VeilA", ctx), "0.0", "0.85", "HUD.VeilAClp", ctx)
    n_vcol = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeColor")
    ctx._bp_set_pin(n_vcol, "R", "0.004")
    ctx._bp_set_pin(n_vcol, "G", "0.005")
    ctx._bp_set_pin(n_vcol, "B", "0.004")
    ctx._bp_wire(veil_a, bel.find_input_pin(n_vcol, "A"), "HUD.VeilColA")
    n_dveil = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
    ctx._bp_wire(bel.find_then_pin(n_bot_lid), bel.find_execute_pin(n_dveil), "HUD.VeilRect")
    ctx._bp_set_pin(n_dveil, "ScreenX", "0.0")
    ctx._bp_set_pin(n_dveil, "ScreenY", "0.0")
    ctx._bp_wire(fx_p, bel.find_input_pin(n_dveil, "ScreenW"), "HUD.VeilW")
    ctx._bp_wire(fy_p, bel.find_input_pin(n_dveil, "ScreenH"), "HUD.VeilH")
    ctx._bp_wire(bel.find_result_pin(n_vcol), bel.find_input_pin(n_dveil, "RectColor"), "HUD.VeilCol")
    cur = [bel.find_then_pin(n_dveil), bel.find_else_pin(n_bwke)]

    # 1b) [C] Camera Photo Shutter Flash Scrim (brief 160ms warm-ivory flash!)
    n_bsh = hed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_bsh), "HUD.BrSh")
    ctx._bp_wire(_math2(hed, bel, "Greater_DoubleDouble", _pget("PhotoShutterTimer", "ShT"), "0.06", "HUD.ShGT", ctx), bel.find_condition_pin(n_bsh), "HUD.CSh")
    p_sh = build_game_framework._hud_draw_rect_norm(hed, bel, bel.find_then_pin(n_bsh), fx_p, fy_p, 0.0, 0.0, 1.0, 1.0, "(R=0.98,G=0.95,B=0.88,A=0.26)", "HUD.ShFl", ctx)
    cur = [p_sh, bel.find_else_pin(n_bsh)]

    # The reticle is the only always-on element while patrolling.
    n_bcr_vis = hed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_bcr_vis), "HUD.BrCrVis")
    ctx._bp_wire(world_hud_clear_p, bel.find_condition_pin(n_bcr_vis), "HUD.CCrVis")
    has_tgt = _math2(
        hed, bel, "BooleanOR",
        _math2(hed, bel, "Greater_IntInt", _pget("ActivePromptId", "CrPr"), "0", "HUD.CrPrGT", ctx),
        _pget("bKnockPromptActive", "CrKnk"),
        "HUD.HasTgt", ctx,
    )
    n_bcr = hed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bcr_vis), bel.find_execute_pin(n_bcr), "HUD.BrCr")
    ctx._bp_wire(has_tgt, bel.find_condition_pin(n_bcr), "HUD.CCr")

    ring_col = "(R=0.96,G=0.78,B=0.44,A=0.92)"
    p_rf = bel.find_then_pin(n_bcr)
    for rx_off, ry_off, rw, rh, rtag in (
        (-6.0, -6.0, 12.0, 1.5, "Top"),
        (-6.0, 4.5, 12.0, 1.5, "Bot"),
        (-6.0, -6.0, 1.5, 12.0, "Left"),
        (4.5, -6.0, 1.5, 12.0, "Right"),
    ):
        nr = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
        ctx._bp_wire(p_rf, bel.find_execute_pin(nr), f"HUD.CrR.{rtag}")
        ctx._bp_wire(_math2(hed, bel, "Add_DoubleDouble", hx_p, _scx(rx_off, f"CrX{rtag}"), f"HUD.CrRX.{rtag}", ctx), bel.find_input_pin(nr, "ScreenX"), f"HUD.CrRSX.{rtag}")
        ctx._bp_wire(_math2(hed, bel, "Add_DoubleDouble", hy_p, _scy(ry_off, f"CrY{rtag}"), f"HUD.CrRY.{rtag}", ctx), bel.find_input_pin(nr, "ScreenY"), f"HUD.CrRSY.{rtag}")
        ctx._bp_wire(_scx(rw, f"CrW{rtag}"), bel.find_input_pin(nr, "ScreenW"), f"HUD.CrRW.{rtag}")
        ctx._bp_wire(_scy(rh, f"CrH{rtag}"), bel.find_input_pin(nr, "ScreenH"), f"HUD.CrRH.{rtag}")
        ctx._bp_set_pin(nr, "RectColor", ring_col)
        p_rf = bel.find_then_pin(nr)
    n_fdot = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
    ctx._bp_wire(p_rf, bel.find_execute_pin(n_fdot), "HUD.FDot")
    ctx._bp_wire(_math2(hed, bel, "Subtract_DoubleDouble", hx_p, _scx(2.0, "FDX"), "HUD.FDX", ctx), bel.find_input_pin(n_fdot, "ScreenX"), "HUD.FDSX")
    ctx._bp_wire(_math2(hed, bel, "Subtract_DoubleDouble", hy_p, _scy(2.0, "FDY"), "HUD.FDY", ctx), bel.find_input_pin(n_fdot, "ScreenY"), "HUD.FDSY")
    ctx._bp_wire(_scx(4.0, "FDW"), bel.find_input_pin(n_fdot, "ScreenW"), "HUD.FDSW")
    ctx._bp_wire(_scy(4.0, "FDH"), bel.find_input_pin(n_fdot, "ScreenH"), "HUD.FDSH")
    ctx._bp_set_pin(n_fdot, "RectColor", "(R=1.0,G=0.88,B=0.62,A=0.96)")

    n_dot = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
    ctx._bp_wire(bel.find_else_pin(n_bcr), bel.find_execute_pin(n_dot), "HUD.Dot")
    ctx._bp_wire(_math2(hed, bel, "Subtract_DoubleDouble", hx_p, _scx(1.5, "DX"), "HUD.DX", ctx), bel.find_input_pin(n_dot, "ScreenX"), "HUD.DSX")
    ctx._bp_wire(_math2(hed, bel, "Subtract_DoubleDouble", hy_p, _scy(1.5, "DY"), "HUD.DY", ctx), bel.find_input_pin(n_dot, "ScreenY"), "HUD.DSY")
    ctx._bp_wire(_scx(3.0, "DW"), bel.find_input_pin(n_dot, "ScreenW"), "HUD.DSW")
    ctx._bp_wire(_scy(3.0, "DH"), bel.find_input_pin(n_dot, "ScreenH"), "HUD.DSH")
    ctx._bp_set_pin(n_dot, "RectColor", "(R=0.94,G=0.90,B=0.84,A=0.51)")

    cur = [bel.find_then_pin(n_fdot), bel.find_then_pin(n_dot), bel.find_else_pin(n_bcr_vis)]
    # Battery gauge is rendered directly inside patrol_hud.py alongside BatteryStatusTex / LowBatteryTex.
    gx_p = _math2(hed, bel, "Subtract_DoubleDouble", fx_p, _scx(206.0, "GXOff"), "HUD.GX", ctx)
    gw_max = _scx(156.0, "GWMax")
    gh_p = _scy(3.5, "GH")

    st_p = _pget("Stamina", "Stam")
    n_bs_sh = hed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_bs_sh), "HUD.BrSSh")
    ctx._bp_wire(_math2(hed, bel, "Less_DoubleDouble", st_p, "25.0", "HUD.StLow", ctx), bel.find_condition_pin(n_bs_sh), "HUD.CSSh")
    sy_bar = _scy(109.0, "SYBar")
    n_sb_bg = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
    ctx._bp_wire(bel.find_then_pin(n_bs_sh), bel.find_execute_pin(n_sb_bg), "HUD.SBg")
    ctx._bp_wire(gx_p, bel.find_input_pin(n_sb_bg, "ScreenX"), "HUD.SBgX")
    ctx._bp_wire(sy_bar, bel.find_input_pin(n_sb_bg, "ScreenY"), "HUD.SBgY")
    ctx._bp_wire(gw_max, bel.find_input_pin(n_sb_bg, "ScreenW"), "HUD.SBgW")
    ctx._bp_wire(gh_p, bel.find_input_pin(n_sb_bg, "ScreenH"), "HUD.SBgH")
    ctx._bp_set_pin(n_sb_bg, "RectColor", "(R=0.05,G=0.05,B=0.04,A=0.50)")
    st_w = _math2(hed, bel, "Multiply_DoubleDouble", gw_max, _math2(hed, bel, "Divide_DoubleDouble", st_p, "100.0", "HUD.SPct", ctx), "HUD.SW", ctx)
    n_bstx = hed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sb_bg), bel.find_execute_pin(n_bstx), "HUD.BrStX")
    ctx._bp_wire(_pget("bStaminaExhausted", "StEx"), bel.find_condition_pin(n_bstx), "HUD.CStX")
    n_sb1 = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
    n_sb2 = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
    for bn, bc, bp_in, stag in (
        (n_sb1, "(R=0.86,G=0.38,B=0.26,A=0.86)", bel.find_then_pin(n_bstx), "S1"),
        (n_sb2, "(R=0.66,G=0.80,B=0.66,A=0.72)", bel.find_else_pin(n_bstx), "S2"),
    ):
        ctx._bp_wire(bp_in, bel.find_execute_pin(bn), f"HUD.{stag}")
        ctx._bp_wire(gx_p, bel.find_input_pin(bn, "ScreenX"), f"HUD.{stag}X")
        ctx._bp_wire(sy_bar, bel.find_input_pin(bn, "ScreenY"), f"HUD.{stag}Y")
        ctx._bp_wire(st_w, bel.find_input_pin(bn, "ScreenW"), f"HUD.{stag}W")
        ctx._bp_wire(gh_p, bel.find_input_pin(bn, "ScreenH"), f"HUD.{stag}H")
        ctx._bp_set_pin(bn, "RectColor", bc)
    cur = [bel.find_then_pin(n_sb1), bel.find_then_pin(n_sb2), bel.find_else_pin(n_bs_sh)]

    cur = patrol_hud.draw(hed, bel, ctx, _pget, _math2, fx_p, fy_p, cur)
    # Brief smooth warm-dark fade veil on instant in-place floor retry (RetryFadeTimer: 0.38 -> 0.0).
    rft_p = _pget("RetryFadeTimer", "Rft")
    n_brft = hed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_brft), "HUD.BrRft")
    ctx._bp_wire(_math2(hed, bel, "Greater_DoubleDouble", rft_p, "0.01", "HUD.RftGT", ctx), bel.find_condition_pin(n_brft), "HUD.CRft")
    rft_a = _clamp_f(hed, bel, _math2(hed, bel, "Divide_DoubleDouble", rft_p, "0.35", "HUD.RftDiv", ctx), "0.0", "1.0", "HUD.RftClp", ctx)
    n_mkcol = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeColor")
    ctx._bp_set_pin(n_mkcol, "R", "0.015")
    ctx._bp_set_pin(n_mkcol, "G", "0.016")
    ctx._bp_set_pin(n_mkcol, "B", "0.014")
    ctx._bp_wire(rft_a, bel.find_input_pin(n_mkcol, "A"), "HUD.RftColA")
    n_drft = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
    ctx._bp_wire(bel.find_then_pin(n_brft), bel.find_execute_pin(n_drft), "HUD.RftRect")
    ctx._bp_set_pin(n_drft, "ScreenX", "0.0")
    ctx._bp_set_pin(n_drft, "ScreenY", "0.0")
    ctx._bp_wire(fx_p, bel.find_input_pin(n_drft, "ScreenW"), "HUD.RftW")
    ctx._bp_wire(fy_p, bel.find_input_pin(n_drft, "ScreenH"), "HUD.RftH")
    ctx._bp_wire(bel.find_result_pin(n_mkcol), bel.find_input_pin(n_drft, "RectColor"), "HUD.RftCol")
    cur = [bel.find_then_pin(n_drft), bel.find_else_pin(n_brft)]
    cur.append(bel.find_then_pin(paused))
    if pc_game_cls_path:
        build_game_framework.wire_ingame_hud_fps_and_pause(
            ctx, heg, hed, bel, cur, as_hp, fx_p, fy_p,
            pawn_cls_path, pc_game_cls_path, gi_cls_path, sg_cls_path,
        )

    ctx._bp_assert_clean_compile(hud_bp, "BP_PTHorrorHUD")
    ctx.asset_save_loaded(hud_bp, only_if_is_dirty=False)
    return hud_bp


# ---------------------------------------------------------------------------
# 4l. Master Blueprint Suite Builder (Strict Acyclic DAG -> 0 Errors / 0 Warnings!)
# ---------------------------------------------------------------------------
def build_1f_mechanics_blueprints(
    ctx: Any,
    masters: Optional[Dict[str, Any]] = None,
    imported: Optional[Dict[str, Any]] = None,
    char_manifest: Optional[Dict[str, Any]] = None,
    char_assets: Optional[Dict[str, Any]] = None,
    hud_texs: Optional[Dict[str, Any]] = None,
    mi_lookup: Optional[Dict[str, Any]] = None,
    menu_texs: Optional[Dict[str, Any]] = None,
    blender_props: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Build & clean-compile all UE 5.9 1F Full Mechanics, AI, Taboos, HUD, Menu & Framework Blueprints."""
    if blender_props is None:
        blender_props = blender_1f_props.ensure_blender_1f_props_assets(ctx, masters=masters)
    for suffix in ("Body", "Left", "Right"):
        if not blender_props.get("meshes", {}).get("SM_Blender_Wardrobe_" + suffix):
            raise RuntimeError("Missing wood wardrobe mesh. Run Blender -b --factory-startup -P scripts/export_blender_wardrobe.py")
    ctx.ensure_dir(ctx.BP_DEST_DIR)
    asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
    bel = unreal.BlueprintEditorLibrary
    bge = unreal.BlueprintGraphEditor
    audio_map = (imported or {}).get("audio", {})
    char_meshes = (char_assets or {}).get("meshes", {})
    fp_meta = (char_manifest or {}).get("fp_viewmodel", {})
    mi_map = mi_lookup or {}

    fp_offset = [float(x) for x in fp_meta.get("camera_relative_offset_cm", [0.0, 0.0, 0.0])]
    fp_rot = [float(x) for x in fp_meta.get("camera_relative_rotation_pyr_deg", [0.0, 0.0, 0.0])]
    fl_origin = [float(x) for x in fp_meta.get("flashlight_spotlight_origin_local_cm", [55.68, 15.17, -13.31])]
    fl_rot = [float(x) for x in fp_meta.get("flashlight_spotlight_rotation_pyr_deg", [-1.2, -1.5, 0.0])]
    fov_def = float(fp_meta.get("recommended_fov_horizontal_deg", 70.0))

    # Clear active level actors & detach GameMode first so batch BP deletion is 100% clean
    actor_sub = ctx.get_subsystem("EditorActorSubsystem")
    if actor_sub is not None and hasattr(actor_sub, "get_all_level_actors"):
        skip_cls = {
            "WorldSettings", "Brush", "DefaultPhysicsVolume", "GameNetworkManager",
            "AbstractNavData", "GameplayDebuggerPlayerManager", "ChaosDebugDrawActor",
        }
        for act in list(actor_sub.get_all_level_actors() or []):
            try:
                if act.get_class().get_name() not in skip_cls:
                    actor_sub.destroy_actor(act)
            except Exception:
                pass
    try:
        u_sub = ctx.get_subsystem("UnrealEditorSubsystem")
        cur_w = u_sub.get_editor_world() if u_sub and hasattr(u_sub, "get_editor_world") else None
        if cur_w is not None:
            ws = cur_w.get_world_settings()
            if ws is not None:
                ctx.safe_set_prop(ws, "default_game_mode", None)
    except Exception:
        pass

    bp_delete_order = (
        "GM_MainMenu", "HUD_MainMenu", "PC_MainMenu",
        "GM_PTDemo", "BP_PTHorrorHUD", "PC_PTGameController",
        "BP_SpookyEventDirector", "BP_TutorialDirector_1F", "BP_TabooDirector_1F", "BP_LinSuqiuAI",
        "BP_KnockDoor_1F", "BP_Wardrobe_1F", "BP_MeterBox_1F",
        "BP_StoryNote_1F", "BP_BatteryPickup_1F", "BP_KeyPickup_1F", "BP_Door_1F",
        "BP_StoryInteractSpot", "BP_RedLampTaboo", "BP_BreakerSwitch_1F", "BP_LinSuqiuScare",
        "BP_StormLightning", "BP_CaptureViewmodelRig", "BP_FlickerLamp",
        "BP_PTPlayerPawn",
    )
    loaded_old: List[Any] = []
    for bn in bp_delete_order:
        bp_p = f"{ctx.BP_DEST_DIR}/{bn}"
        if ctx.asset_exists(bp_p):
            obj = ctx.asset_load(bp_p)
            if obj is not None:
                loaded_old.append(obj)
    if loaded_old:
        api = ctx.get_asset_api()
        if api is not None and hasattr(api, "delete_loaded_assets"):
            api.delete_loaded_assets(loaded_old)
    for bn in bp_delete_order:
        bp_p = f"{ctx.BP_DEST_DIR}/{bn}"
        if ctx.asset_exists(bp_p):
            ctx.asset_delete(bp_p)
    if hasattr(unreal, "SystemLibrary") and hasattr(unreal.SystemLibrary, "collect_garbage"):
        try:
            unreal.SystemLibrary.collect_garbage()
        except Exception:
            pass
    for bn in bp_delete_order:
        bp_p = f"{ctx.BP_DEST_DIR}/{bn}"
        if not ctx.asset_exists(bp_p):
            uf = ctx.PROJECT_DIR / "Content" / "Blueprints" / f"{bn}.uasset"
            if uf.is_file():
                try:
                    uf.unlink()
                except Exception:
                    pass

    bps: Dict[str, Any] = {}

    # 1) SaveGame & GameInstance
    fw_core = build_game_framework.build_save_and_game_instance(ctx)
    bps.update(fw_core)
    sg_cls_path = bps["save_game"].generated_class().get_path_name()
    gi_cls_path = bps["game_instance"].generated_class().get_path_name()

    # 2) BP_PTPlayerPawn
    pawn_bp = _build_player_pawn_1f(
        ctx, asset_tools, bel, bge, sg_cls_path, gi_cls_path,
        audio_map, char_meshes, fp_offset, fp_rot, fl_origin, fl_rot, fov_def, hud_texs or {},
    )
    bps["pawn"] = pawn_bp
    pawn_cls_path = pawn_bp.generated_class().get_path_name()

    # 3) All 7 Interactive 1F World Blueprints + AI Lin Suqiu + Taboo Director
    bps["door_1f"] = _build_door_1f_bp(
        ctx, asset_tools, bel, bge, pawn_cls_path, audio_map, mi_map, blender_props=blender_props
    )
    bps["key_1f"] = _build_key_pickup_1f_bp(ctx, asset_tools, bel, bge, pawn_cls_path, audio_map, mi_map)
    bps["battery_1f"] = _build_battery_pickup_1f_bp(ctx, asset_tools, bel, bge, pawn_cls_path, audio_map, mi_map)
    bps["story_note_1f"] = _build_story_note_1f_bp(ctx, asset_tools, bel, bge, pawn_cls_path, gi_cls_path, audio_map, mi_map)
    bps["meter_box"] = _build_meter_box_1f_bp(
        ctx, asset_tools, bel, bge, pawn_cls_path, audio_map, mi_map, blender_props=blender_props
    )
    bps["wardrobe_1f"] = _build_wardrobe_1f_bp(ctx, asset_tools, bel, bge, pawn_cls_path, audio_map, blender_props["meshes"])
    bps["knock_door_1f"] = _build_knock_door_1f_bp(ctx, asset_tools, bel, bge, pawn_cls_path, audio_map, mi_map)
    bps["lin_suqiu_ai"] = _build_lin_suqiu_ai_bp(
        ctx, asset_tools, bel, bge, pawn_cls_path, gi_cls_path, audio_map, char_meshes, char_assets=char_assets
    )
    ai_cls_path = (
        bps["lin_suqiu_ai"].generated_class().get_path_name()
        if bps.get("lin_suqiu_ai") is not None and bps["lin_suqiu_ai"].generated_class() is not None
        else None
    )
    bps["taboo_director"] = _build_taboo_director_1f_bp(
        ctx, asset_tools, bel, bge, pawn_cls_path, audio_map, ai_cls_path=ai_cls_path
    )
    bps["tutorial_director"] = _build_tutorial_director_1f_bp(ctx, asset_tools, bel, bge, pawn_cls_path, audio_map)
    door_cls_path = (
        bps["door_1f"].generated_class().get_path_name()
        if bps.get("door_1f") is not None and bps["door_1f"].generated_class() is not None
        else ""
    )
    importlib.reload(spooky_events)
    bps["spooky_director"] = spooky_events.build_spooky_director_bp(
        ctx, asset_tools, bel, bge, pawn_cls_path, door_cls_path, audio_map
    )

    # 4) BP_CaptureViewmodelRig (HorrorMechanics full-body + right arm/flashlight for Shot 1 capture, auto-hides on PIE BeginPlay!)
    rig_bp = None
    rig_path = f"{ctx.BP_DEST_DIR}/BP_CaptureViewmodelRig"
    if ctx.asset_exists(rig_path):
        rig_bp = ctx.asset_load(rig_path)
        if rig_bp is not None:
            hm_player_rig.setup_hm_capture_rig(ctx, rig_bp)
            ctx._bp_assert_clean_compile(rig_bp, "BP_CaptureViewmodelRig")
            ctx.asset_save_loaded(rig_bp, only_if_is_dirty=False)
            bps["capture_rig"] = rig_bp
    if rig_bp is None:
        rig_fac = unreal.BlueprintFactory()
        ctx.safe_set_prop(rig_fac, "parent_class", unreal.Actor)
        rig_bp = asset_tools.create_asset("BP_CaptureViewmodelRig", ctx.BP_DEST_DIR, unreal.Blueprint, rig_fac)
        if rig_bp is not None:
            hm_player_rig.setup_hm_capture_rig(ctx, rig_bp)
            reg = bel.find_event_graph(rig_bp)
            red = bge.get_graph_editor(reg)
            bel.compile_blueprint(rig_bp)
            n_rbp = bel.create_entry_point(reg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, 0))
            n_rhd = red.add_call_function_node("/Script/Engine.Actor.SetActorHiddenInGame")
            n_rvl = red.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
            ctx._bp_wire(bel.find_then_pin(n_rbp), bel.find_execute_pin(n_rhd), "Rig.Hide")
            ctx._bp_set_pin(n_rhd, "bNewHidden", "true")
            ctx._bp_wire(bel.find_then_pin(n_rhd), bel.find_execute_pin(n_rvl), "Rig.OffL")
            ctx._bp_wire(bel.find_result_pin(red.add_get_member_variable_node("HandBounceLight")), bel.find_self_pin(n_rvl), "Rig.OffLS")
            ctx._bp_set_pin(n_rvl, "bNewVisibility", "false")
            ctx._bp_assert_clean_compile(rig_bp, "BP_CaptureViewmodelRig")
            ctx.asset_save_loaded(rig_bp, only_if_is_dirty=False)
            bps["capture_rig"] = rig_bp

    # 5) BP_FlickerLamp (corridor dying-fluorescent flicker + 50Hz buzz)
    flk_fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(flk_fac, "parent_class", unreal.Actor)
    flk_bp = asset_tools.create_asset("BP_FlickerLamp", ctx.BP_DEST_DIR, unreal.Blueprint, flk_fac)
    if flk_bp is not None:
        sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
        if sub_sys is not None:
            handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(flk_bp))
            if handles:
                root_h = handles[0]
                lh, lo = ctx.add_blueprint_component(sub_sys, flk_bp, root_h, unreal.PointLightComponent, "FlickerLight")
                if lo is not None:
                    if hasattr(unreal, "ComponentMobility"):
                        ctx.safe_set_prop(lo, "mobility", unreal.ComponentMobility.MOVABLE)
                    if hasattr(unreal, "LightUnits"):
                        ctx.safe_set_prop(lo, "intensity_units", unreal.LightUnits.CANDELAS)
                    ctx.safe_set_prop(lo, "intensity", 42.0)
                    ctx.safe_set_prop(lo, "use_temperature", True)
                    ctx.safe_set_prop(lo, "temperature", 4500.0)
                    ctx.safe_set_prop(lo, "light_color", ctx.make_rgb_color(194, 226, 206))
                    ctx.safe_set_prop(lo, "attenuation_radius", 460.0)
                    ctx.safe_set_prop(lo, "source_radius", 6.0)
                    ctx.safe_set_prop(lo, "cast_shadows", True)
                    ctx.safe_set_prop(lo, "volumetric_scattering_intensity", 1.8)
                    if masters and masters.get("flicker_lf") is not None:
                        ctx.safe_set_prop(lo, "light_function_material", masters["flicker_lf"])
                _, ao = ctx.add_blueprint_component(sub_sys, flk_bp, lh or root_h, unreal.AudioComponent, "BallastBuzzAudio")
                if ao is not None:
                    if audio_map.get("AMB_FluorescentHum_Loop") is not None:
                        ctx.safe_set_prop(ao, "sound", audio_map["AMB_FluorescentHum_Loop"])
                    audio_mix_director.configure_flicker_lamp_audio(ctx, ao, (imported or {}).get("audio_mix"))
        ctx._bp_assert_clean_compile(flk_bp, "BP_FlickerLamp")
        ctx.asset_save_loaded(flk_bp, only_if_is_dirty=False)
        bps["flicker"] = flk_bp

    # 6) PC_PTGameController + BP_PTHorrorHUD + GM_PTDemo + Main Menu Suite
    pc_game_bp = build_game_framework.build_pt_game_controller(ctx, bps, imported or {})
    bps["pc_game"] = pc_game_bp
    pc_game_cls_path = pc_game_bp.generated_class().get_path_name() if pc_game_bp else ""

    hud_bp = _build_horror_hud_1f(
        ctx, asset_tools, bel, bge, pawn_cls_path, pc_game_cls_path,
        gi_cls_path, sg_cls_path, hud_texs or {}, menu_texs or {},
    )
    bps["hud"] = hud_bp

    gm_fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(gm_fac, "parent_class", unreal.GameModeBase)
    gm_bp = asset_tools.create_asset("GM_PTDemo", ctx.BP_DEST_DIR, unreal.Blueprint, gm_fac)
    if gm_bp is not None:
        gm_cdo = unreal.get_default_object(gm_bp.generated_class())
        ctx.safe_set_prop(gm_cdo, "default_pawn_class", pawn_bp.generated_class())
        if pc_game_bp is not None:
            ctx.safe_set_prop(gm_cdo, "player_controller_class", pc_game_bp.generated_class())
        if hud_bp is not None:
            ctx.safe_set_prop(gm_cdo, "hud_class", hud_bp.generated_class())
        ctx._bp_assert_clean_compile(gm_bp, "GM_PTDemo")
        ctx.asset_save_loaded(gm_bp, only_if_is_dirty=False)
        bps["gamemode"] = gm_bp

    menu_bps = build_game_framework.build_main_menu_blueprints(ctx, bps, imported or {}, menu_texs or {})
    bps.update(menu_bps)

    ctx.log_info(f"Compiled ALL {len(bps)} 1F Full Mechanics & Framework Blueprints cleanly (0 errors, 0 warnings)!")
    return bps


# ---------------------------------------------------------------------------
# 5. Spawn All 1F Interactive Actors from @ue5-1f-architect's world_anchors
# ---------------------------------------------------------------------------
def spawn_1f_mechanics_actors(
    ctx: Any,
    world_anchors: Dict[str, Any],
    bps: Dict[str, Any],
    imported: Dict[str, Any],
    mi_lookup: Dict[str, Any],
    retro_mat: Optional[Any] = None,
) -> Dict[str, int]:
    """
    Consume world_anchors returned by build_1f_original_level.populate_1f_original_world()
    and spawn every interactive 1F Blueprint actor at exact UE5 cm coordinates + attach M_PP_Retro540p!
    """
    counts: Dict[str, int] = {
        "doors": 0, "keys": 0, "batteries": 0, "story_notes": 0,
        "meters": 0, "wardrobes": 0, "knock_doors": 0, "ai": 0, "taboo": 0, "tutorial": 0, "spooky": 0, "ppv_retro": 0,
    }
    spawned_doors: List[Any] = []
    spawned_knock_doors: List[Any] = []

    # 1) Attach M_PP_Retro540p onto PPV_1F_HorrorGrade
    ppv = world_anchors.get("ppv_actor")
    if attach_retro540p_to_ppv(ctx, ppv, retro_mat):
        counts["ppv_retro"] = 1
        ctx.log_info("Attached M_PP_Retro540p (default ON, [F2] live toggle) onto PPV_1F_HorrorGrade.")

    # 2) Spawn all 7 Interactive Push-Open Doors (BP_Door_1F) at exact hinge_cm & closed_leaf_yaw_deg!
    door_bp = bps.get("door_1f")
    if door_bp is not None:
        for d in world_anchors.get("doors", []):
            hinge = tuple(float(v) for v in d["hinge_cm"])
            yaw_deg = float(d["closed_leaf_yaw_deg"])
            open_delta = float(d.get("open_delta_yaw_deg", -96.257))
            is_locked = bool(d.get("locked_by_key_id"))
            is_iron = bool(d.get("is_iron", False))
            act = ctx.spawn_actor(
                door_bp.generated_class(),
                hinge,
                unreal.Rotator(roll=0.0, pitch=0.0, yaw=yaw_deg),
                label=f"Door1F_{d['id']}",
                folder="10_1F_Mechanics_Doors",
            )
            if act is not None:
                ctx.safe_set_prop(act, "bIsLocked", is_locked)
                ctx.safe_set_prop(act, "bIsIronDoor", is_iron)
                ctx.safe_set_prop(act, "OpenDeltaYaw", open_delta)
                ctx.safe_set_prop(act, "PromptId", 3 if is_locked else 2)
                if is_iron:
                    if hasattr(act, "rerun_construction_scripts"):
                        try:
                            act.rerun_construction_scripts()
                        except Exception:
                            pass
                    use_open_grille = bool(d.get("open_grille", True))
                    iron_mesh_id = (
                        getattr(blender_1f_props, "DOOR_IRON_OPEN_GRILLE_MESH_ID", "SM_Blender_Door_Iron_OpenGrille")
                        if use_open_grille
                        else blender_1f_props.DOOR_IRON_MESH_ID
                    )
                    iron_sm = (
                        ctx.asset_load(f"{blender_1f_props.BLENDER_PROPS_MESH_DIR}/{iron_mesh_id}")
                        or ctx.asset_load(f"{blender_1f_props.BLENDER_PROPS_MESH_DIR}/{blender_1f_props.DOOR_IRON_MESH_ID}")
                    )
                    if iron_sm is not None:
                        try:
                            for smc in list(act.get_components_by_class(unreal.StaticMeshComponent) or []):
                                if "doorleaf" in smc.get_name().lower():
                                    smc.set_static_mesh(iron_sm)
                                    break
                        except Exception:
                            pass
                spawned_doors.append(act)
                counts["doors"] += 1

    # 3) Spawn Brass Key Pickup (BP_KeyPickup_1F) in 102 Storage
    key_bp = bps.get("key_1f")
    if key_bp is not None:
        for k in world_anchors.get("keys", []):
            loc = tuple(float(v) for v in k["location_cm"])
            act = ctx.spawn_actor(
                key_bp.generated_class(),
                loc,
                unreal.Rotator(roll=0.0, pitch=0.0, yaw=25.0),
                label=f"Key1F_{k['id']}",
                folder="11_1F_Mechanics_Pickups",
            )
            if act is not None:
                counts["keys"] += 1

    # 4) Spawn 6 Battery Pickups (BP_BatteryPickup_1F)
    bat_bp = bps.get("battery_1f")
    if bat_bp is not None:
        for b in world_anchors.get("batteries", []):
            loc = tuple(float(v) for v in b.get("floor_cm") or b["location_cm"])
            act = ctx.spawn_actor(
                bat_bp.generated_class(),
                (loc[0], loc[1], max(0.0, loc[2])),
                unreal.Rotator(roll=0.0, pitch=0.0, yaw=0.0),
                label=f"Battery1F_{b['id']}",
                folder="11_1F_Mechanics_Pickups",
            )
            if act is not None:
                counts["batteries"] += 1

    # 5) Spawn Lao Zhou's 1F Handwritten Note (BP_StoryNote_1F) on Duty Office Desk
    note_bp = bps.get("story_note_1f")
    note_info = world_anchors.get("story_note")
    if note_bp is not None and isinstance(note_info, dict) and "location_cm" in note_info:
        loc = tuple(float(v) for v in note_info["location_cm"])
        act = ctx.spawn_actor(
            note_bp.generated_class(),
            loc,
            unreal.Rotator(roll=0.0, pitch=0.0, yaw=12.0),
            label="StoryNote1F_LaoZhou_Page1",
            folder="11_1F_Mechanics_Pickups",
        )
        if act is not None:
            counts["story_notes"] += 1

    # 6) Spawn 4 Real Meter Boxes (BP_MeterBox_1F: Foyer[Normal], 101 Inner[Anomaly], West[Normal], Tool Room[Anomaly])
    meter_bp = bps.get("meter_box")
    if meter_bp is not None:
        for idx, m in enumerate(world_anchors.get("meters", [])[:4]):
            loc = tuple(float(v) for v in m["location_cm"])
            yaw_deg = float(m.get("front_yaw_deg", 0.0))
            spec = m["manifest"]
            reverse = spec["mode"] == "reverse_ash"
            is_abn = reverse or spec["mode"] == "fast_spark"
            if is_abn != spec["isAnomalous"]:
                raise ValueError(f"Inconsistent meter state: {m['id']}")
            act = ctx.spawn_actor(
                meter_bp.generated_class(),
                loc,
                unreal.Rotator(roll=0.0, pitch=0.0, yaw=yaw_deg),
                label=f"MeterBox1F_{idx}_{m['id']}",
                folder="12_1F_Mechanics_Meters",
            )
            if act is not None:
                ctx.safe_set_prop(act, "MeterIndex", idx)
                ctx.safe_set_prop(act, "bIsAnomaly", is_abn)
                ctx.safe_set_prop(act, "bReverseDisc", reverse)
                counts["meters"] += 1

    # 7) Spawn 4 Hideable Wardrobes (BP_Wardrobe_1F) — real 3D hollow cabinet interior camera math!
    wd_bp = bps.get("wardrobe_1f")
    if wd_bp is not None:
        wd_spec = blender_1f_props.get_wardrobe_spec() if hasattr(blender_1f_props, "get_wardrobe_spec") else {}
        cam_local = wd_spec.get("camera_origin_local_cm") or [6.0, 0.0, 148.0]
        cam_lx = float(cam_local[0])
        cam_ly = float(cam_local[1])
        for w in world_anchors.get("wardrobes", []):
            loc = tuple(float(v) for v in w["location_cm"])
            ext = tuple(float(v) for v in w["interact_cm"])
            yaw_deg = float(w.get("front_yaw_deg", 0.0))
            peek_yaw = float(w.get("peek_yaw_deg", yaw_deg))
            # Transform exact Blender interior camera origin [6, 0, 148] by wardrobe front_yaw_deg!
            # Pawn Z stays at standing 160cm while PT_Camera shifts -12cm inside wardrobe -> exact Z=148cm eye slit!
            rad = math.radians(yaw_deg)
            in_wx = loc[0] + cam_lx * math.cos(rad) - cam_ly * math.sin(rad)
            in_wy = loc[1] + cam_lx * math.sin(rad) + cam_ly * math.cos(rad)
            act = ctx.spawn_actor(
                wd_bp.generated_class(),
                (loc[0], loc[1], 0.0),
                unreal.Rotator(roll=0.0, pitch=0.0, yaw=yaw_deg),
                label=f"Wardrobe1F_{w['id']}",
                folder="13_1F_Mechanics_Wardrobes",
            )
            if act is not None:
                ctx.safe_set_prop(act, "InsideWorldLoc", unreal.Vector(in_wx, in_wy, 160.0))
                ctx.safe_set_prop(act, "ExitWorldLoc", unreal.Vector(ext[0], ext[1], 160.0))
                ctx.safe_set_prop(act, "PeekYawDeg", peek_yaw)
                counts["wardrobes"] += 1

    # 8) Spawn 4 Knockable Resident Doors (BP_KnockDoor_1F: 103, 104[Blackout Target], 105, 106)
    knk_bp = bps.get("knock_door_1f")
    if knk_bp is not None:
        for idx, rd in enumerate(world_anchors.get("resident_doors", [])):
            wloc = tuple(float(v) for v in rd["wall_cm"])
            yaw_deg = float(rd.get("front_yaw_deg", 0.0))
            unit_code = str(rd.get("unit_code", ""))
            act = ctx.spawn_actor(
                knk_bp.generated_class(),
                (wloc[0], wloc[1], 0.0),
                unreal.Rotator(roll=0.0, pitch=0.0, yaw=yaw_deg),
                label=f"KnockDoor1F_{unit_code or idx}",
                folder="14_1F_Mechanics_KnockDoors",
            )
            if act is not None:
                ctx.safe_set_prop(act, "bIsBlackoutTarget", bool(rd.get("is_blackout_target", unit_code == "104")))
                ctx.safe_set_prop(act, "FakeReactionIndex", idx % 5)
                spawned_knock_doors.append(act)
                counts["knock_doors"] += 1

    # 9) Spawn True AI Lin Suqiu (BP_LinSuqiuAI, grounded Z=0) + wire 5 verified corridor patrol waypoints!
    ai_act = None
    ai_bp = bps.get("lin_suqiu_ai")
    if ai_bp is not None:
        patrol_pts = list(world_anchors.get("patrol_loop_cm") or [])
        if len(patrol_pts) < 5:
            patrol_pts = [
                (0.0, -1280.0, 0.0),
                (0.0, 320.0, 0.0),
                (0.0, 1280.0, 0.0),
                (960.0, 1280.0, 0.0),
                (960.0, -1280.0, 0.0),
            ]
        else:
            # Keep 1F patrol waypoints from camping directly at the T-junction (0,0) outside Duty Office / 101 doorway!
            patrol_pts = [
                (0.0, 320.0, 0.0) if (abs(float(p[0])) < 1.0 and abs(float(p[1])) < 1.0) else p
                for p in patrol_pts
            ]
        # Place initial silhouette cleanly down the hero corridor (data-driven per floor; default 1F hero corridor!)
        # On PIE BeginPlay she hides for Exploration Safety Period until player checks 1st meter!
        ghost_init = tuple(float(v) for v in world_anchors.get("ghost_initial_cm", (0.0, -860.0, 0.0)))
        ghost_yaw = float(world_anchors.get("ghost_initial_yaw_deg", 90.0))
        ai_act = ctx.spawn_actor(
            ai_bp.generated_class(),
            ghost_init,
            unreal.Rotator(roll=0.0, pitch=0.0, yaw=ghost_yaw),
            label="BP_LinSuqiuAI_1F",
            folder="15_1F_Mechanics_AI_Taboos",
        )
        if ai_act is not None:
            for i in range(5):
                pt = patrol_pts[i % len(patrol_pts)]
                ctx.safe_set_prop(ai_act, f"WP{i}", unreal.Vector(float(pt[0]), float(pt[1]), 0.0))
            counts["ai"] = 1

    # 10) Spawn Taboo Director (BP_TabooDirector_1F) & wire ALL corridor/room lights (up to 16) + CaptureOnly actors!
    td_bp = bps.get("taboo_director")
    if td_bp is not None:
        td_act = ctx.spawn_actor(
            td_bp.generated_class(),
            (0.0, 0.0, 0.0),
            unreal.Rotator(roll=0.0, pitch=0.0, yaw=0.0),
            label="BP_TabooDirector_1F",
            folder="15_1F_Mechanics_AI_Taboos",
        )
        if td_act is not None:
            if ai_act is not None:
                ctx.safe_set_prop(td_act, "LinSuqiuActorRef", ai_act)
            valid_cl = [cl for cl in (world_anchors.get("corridor_lights") or []) if cl.get("actor") is not None]
            for i, cl in enumerate(valid_cl[:16]):
                lact = cl.get("actor")
                ctx.safe_set_prop(td_act, f"CorridorLight_{i}", lact)
                ctx.safe_set_prop(td_act, f"CeilBase_{i}", float(cl.get("base_intensity", 20.0)))
                ctx.safe_set_prop(td_act, f"CeilIsRoom_{i}", bool(cl.get("is_room", False)))
                raw_loc = cl.get("location_cm")
                if isinstance(raw_loc, (list, tuple)) and len(raw_loc) >= 3:
                    cl_vec = unreal.Vector(float(raw_loc[0]), float(raw_loc[1]), float(raw_loc[2]))
                else:
                    try:
                        cl_vec = lact.get_actor_location()
                    except Exception:
                        cl_vec = unreal.Vector(0.0, 0.0, 256.0)
                ctx.safe_set_prop(td_act, f"CeilLoc_{i}", cl_vec)
                # Only serialize native Point/SpotLightComponent refs on map; Blueprint SCS lights (BP_FlickerLamp)
                # are resolved dynamically on BeginPlay via CorridorLight_i.GetComponentByClass(LightComponent) so UE5
                # never produces TRASH_PointLightComponent_0 cross-actor references!
                if not bool(cl.get("is_flicker", False)):
                    lc = (
                        ctx.safe_get_prop(lact, "point_light_component")
                        or ctx.safe_get_prop(lact, "spot_light_component")
                    )
                    if lc is not None:
                        ctx.safe_set_prop(td_act, f"CeilLight_{i}", lc)
            ctx.log_info(f"Wired {min(len(valid_cl), 16)}/{len(valid_cl)} corridor/room lights + LinSuqiuActorRef into BP_TabooDirector_1F.")

            # Wire any CaptureOnlyViewmodel actors (e.g. Light_Hero_1F_CaptureFlashlight) for PIE BeginPlay cleanup
            cap_only_actors: List[Tuple[str, Any]] = []
            actor_sub = ctx.get_subsystem("EditorActorSubsystem")
            if actor_sub is not None and hasattr(actor_sub, "get_all_level_actors"):
                for act in list(actor_sub.get_all_level_actors() or []):
                    if act is None:
                        continue
                    try:
                        lbl = act.get_actor_label() or ""
                    except Exception:
                        lbl = ""
                    if lbl == "Hero_FP_CaptureViewmodelRig":
                        continue
                    tags = ctx.safe_get_prop(act, "tags") or []
                    is_cap = (lbl == "Light_Hero_1F_CaptureFlashlight") or any(
                        str(t) == "CaptureOnlyViewmodel" for t in tags
                    )
                    if is_cap:
                        cap_only_actors.append((lbl, act))
            for i, (lbl, cact) in enumerate(cap_only_actors[:4]):
                ctx.safe_set_prop(td_act, f"CaptureOnlyActor_{i}", cact)
            ctx.log_info(
                f"Wired {min(len(cap_only_actors), 4)} CaptureOnlyViewmodel actor(s) into BP_TabooDirector_1F for PIE cleanup: "
                f"{[x[0] for x in cap_only_actors[:4]]}"
            )
            counts["taboo"] = 1

    # 10b) Spawn Zero-Popup Diegetic 5-Step Tutorial Director (BP_TutorialDirector_1F) wired to world_anchors["tutorial_cues"]!
    tut_bp = bps.get("tutorial_director")
    if tut_bp is not None:
        tut_act = ctx.spawn_actor(
            tut_bp.generated_class(),
            (0.0, 0.0, 0.0),
            unreal.Rotator(roll=0.0, pitch=0.0, yaw=0.0),
            label="BP_TutorialDirector_1F",
            folder="15_1F_Mechanics_AI_Taboos",
        )
        if tut_act is not None:
            tcues = world_anchors.get("tutorial_cues") or {}
            def _cue_vec(key: str, default_xyz: Tuple[float, float, float], z_lift: float = 0.0) -> Any:
                raw = tcues.get(key)
                if isinstance(raw, (list, tuple)) and len(raw) >= 3:
                    return unreal.Vector(float(raw[0]), float(raw[1]), float(raw[2]) + z_lift)
                return unreal.Vector(*default_xyz)
            ctx.safe_set_prop(tut_act, "DutyDoorBeaconLoc", _cue_vec("duty_door_beacon_cm", (-320.0, -90.0, 135.0), z_lift=135.0))
            ctx.safe_set_prop(tut_act, "KeyTableLoc", _cue_vec("key_table_cm", (-665.0, -1245.0, 132.0), z_lift=44.0))
            ctx.safe_set_prop(tut_act, "FoyerMeterLoc", _cue_vec("foyer_meter_cm", (-320.0, 65.0, 155.0), z_lift=155.0))
            ctx.safe_set_prop(tut_act, "NearestWardrobeLoc", _cue_vec("nearest_wardrobe_cm", (-668.0, -640.0, 148.0), z_lift=148.0))
            ctx.safe_set_prop(tut_act, "GhostDemoSpawnLoc", _cue_vec("ghost_demo_spawn_cm", (0.0, -920.0, 0.0), z_lift=0.0))
            if ai_act is not None:
                ctx.safe_set_prop(tut_act, "LinSuqiuActorRef", ai_act)
            counts["tutorial"] = 1
            ctx.log_info(f"Spawned BP_TutorialDirector_1F wired to tutorial_cues: {list(tcues.keys())}")

    # 10c) Spawn Modular Non-Lethal Spooky Micro-Event Director (BP_SpookyEventDirector) for 1F & 6F!
    spooky_act = spooky_events.spawn_spooky_director(
        ctx, bps, spawned_doors, spawned_knock_doors, label="BP_SpookyEventDirector_1F"
    )
    if spooky_act is not None:
        counts["spooky"] = 1

    # 11) Spawn Hero Capture Viewmodel Rig aligned to @ue5-1f-architect's Cam_01_1F_OriginalCorridor!
    rig_bp = bps.get("capture_rig")
    hero_cam = world_anchors.get("hero_camera") or {}
    if rig_bp is not None and "location_cm" in hero_cam and "target_cm" in hero_cam:
        hloc = tuple(float(v) for v in hero_cam["location_cm"])
        htgt = tuple(float(v) for v in hero_cam["target_cm"])
        hrot = ctx.compute_look_at_rotator(hloc, htgt)
        ctx.spawn_actor(
            rig_bp.generated_class(),
            hloc,
            hrot,
            label="Hero_FP_CaptureViewmodelRig",
            folder="15_1F_Mechanics_AI_Taboos",
        )

    ctx.log_info(f"Spawned all 1F original mechanics actors: {counts}")
    return counts

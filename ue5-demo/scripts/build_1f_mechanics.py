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

import json
import math
import shutil
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import build_game_framework  # type: ignore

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
]


# ---------------------------------------------------------------------------
# 1. Authentic Flow Music Audio Transcoding (ZERO hand-synthesized audio!)
# ---------------------------------------------------------------------------
def import_1f_full_audio(ctx: Any, imported: Dict[str, Any]) -> None:
    """Transcode 17 original public/audio Flow Music OGGs via ffmpeg -> 48kHz PCM16 WAVs and import."""
    audio_map = imported.setdefault("audio", {})
    pub_audio_dir = ctx.PROJECT_DIR.parent / "public" / "audio"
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
        ("RetroEnabled", 1.0),
        ("PixelWidth", 960.0),
        ("PixelHeight", 540.0),
        ("ColorLevels", 20.0),
        ("DitherStrength", 0.68),
        ("ScanlineStrength", 0.048),
        ("VignetteStrength", 0.14),
        ("VhsTracking", 0.045),
        ("ChromaShift", 0.0006),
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
// Authentic 1999 540p Bayer Ordered-Dithered VHS Retro Pass over UE 5.9 Lumen
if (RetroEnabled < 0.5)
{
    return NativeCol.rgb;
}

float2 res = max(PixRes, float2(320.0, 180.0));
float2 vuv = saturate(VUV);
float2 pixGrid = floor(vuv * res);
float2 centered = vuv - 0.5;
float dist = length(centered);

// Subtle integer-snapped VHS tracking jitter & bottom head-switching strip (restrained for Chinese text clarity)
float2 sampleVUV = vuv;
float tapeTick = floor(TimeVal * 18.0);
float rowId = pixGrid.y;
float rowHash = frac(sin(dot(float2(rowId * 1.37, tapeTick), float2(12.9898, 78.233))) * 43758.5453);

// Bottom 1.8% VHS head-switching shimmer
float headBand = 1.0 - smoothstep(0.0, 0.018, 1.0 - vuv.y);
if (headBand > 0.001)
{
    float headPx = floor((rowHash - 0.5) * headBand * (3.0 + VhsTracking * 6.0) + 0.5);
    sampleVUV.x += headPx / res.x;
}

// Gentle periodic tracking wave
float trackCenter = frac(TimeVal * 0.11);
float bandMask = smoothstep(0.035, 0.0, abs(vuv.y - trackCenter));
float jitterPx = floor(bandMask * (rowHash - 0.5) * 2.2 * VhsTracking + 0.5);
sampleVUV.x += jitterPx / res.x;

// Snap to crisp 960x540 pixel centers
float2 snappedVUV = (floor(saturate(sampleVUV) * res) + 0.5) / res;

// Subtle pixel-snapped radial RGB chromatic aberration
float2 dir = (dist > 0.0001) ? (centered / dist) : float2(0.0, 0.0);
float2 chromaOff = dir * ChromaShift * smoothstep(0.14, 0.78, dist);
chromaOff = floor(chromaOff * res + 0.5) / res;

float2 uvR = ClampSceneTextureUV(ViewportUVToSceneTextureUV(saturate(snappedVUV + chromaOff), 14), 14);
float2 uvG = ClampSceneTextureUV(ViewportUVToSceneTextureUV(saturate(snappedVUV), 14), 14);
float2 uvB = ClampSceneTextureUV(ViewportUVToSceneTextureUV(saturate(snappedVUV - chromaOff), 14), 14);

float3 col;
col.r = SceneTextureLookup(uvR, 14, false).r;
col.g = SceneTextureLookup(uvG, 14, false).g;
col.b = SceneTextureLookup(uvB, 14, false).b;

// Fine 540p pixel-locked nocturnal film grain (silky in wet Lumen reflections, subtle shadow texture)
float frameSeed = floor(TimeVal * 24.0) * 0.173;
float2 gCoord = pixGrid + float2(frameSeed * 97.0, frameSeed * 53.0);
float grain = frac(sin(dot(gCoord, float2(12.9898, 78.233))) * 43758.5453) - 0.5;
float luma = dot(col, float3(0.299, 0.587, 0.114));
float shadowWeight = lerp(0.84, 0.22, smoothstep(0.14, 0.72, luma));
col = saturate(col + grain * 0.015 * shadowWeight);

// Subtle optical CRT/VHS edge vignette (preserves UE 5.9 volumetric depth & doorway falloff)
float vig = smoothstep(0.38, 0.98, dist);
col *= (1.0 - vig * VignetteStrength);

// Branchless 4x4 Bayer ordered dithering in [-0.46875, +0.46875] + refined 20-level color depth
float2 b0 = fmod(pixGrid, 2.0);
float2 b1 = fmod(floor(pixGrid * 0.5), 2.0);
float bayer2_0 = frac(b0.x * 0.5 + b0.y * b0.y * 0.75);
float bayer2_1 = frac(b1.x * 0.5 + b1.y * b1.y * 0.75);
float bayer = bayer2_1 * 0.25 + bayer2_0 - 0.46875;

float levels = max(4.0, ColorLevels);
float dLuma = dot(col, float3(0.299, 0.587, 0.114));
// Clean 4x4 Bayer in dark/mid Lumen falloff while keeping wet terrazzo reflections & red brush signage razor-sharp
float ditherAmp = (DitherStrength / levels) * lerp(1.04, 0.58, smoothstep(0.18, 0.72, dLuma));
col = floor(saturate(col + bayer * ditherAmp) * levels + 0.5) / levels;

// Subtle pixel-row aligned CRT scanlines (Nyquist-safe at 540p, preserves specular gleam)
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
            "VhsTracking",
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
        mel.connect_material_expressions(p_tr, "", custom, "VhsTracking")
        mel.connect_material_expressions(p_ch, "", custom, "ChromaShift")

        mel.connect_material_property(custom, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
        mel.layout_material_expressions(mat)
        ctx._safe_recompile_material(mat)
        ctx.asset_save_loaded(mat, only_if_is_dirty=False)
        ctx.log_info(f"Built PostProcess master material: {mat_path} (960x540 + 20-level + 4x4 Bayer 0.68 + CRT)")
        return mat

    mat = ctx._build_or_load_master(PP_RETRO_MAT_NAME, _build_pp_mat, extra_fp="retro540p_v2_ue59")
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
    sp_json = ctx.PROJECT_DIR.parent / "godot-client" / "data" / "singleplayer_floors.json"

    gen_script = r'''
import io, json, os, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

out_dir = Path(sys.argv[1])
sp_json_path = Path(sys.argv[2])
out_dir.mkdir(parents=True, exist_ok=True)

sp_data = json.loads(sp_json_path.read_text(encoding="utf-8")) if sp_json_path.is_file() else {}
rules_data = sp_data.get("rules", [])
f1_data = next((f for f in sp_data.get("floors", []) if f.get("floorNumber") == 1), {})
note_1f = f1_data.get("storyNote", {})

def save_if_changed(pil_img, path):
    buf = io.BytesIO()
    pil_img.save(buf, format="PNG")
    data = buf.getvalue()
    p = Path(path)
    if not p.is_file() or p.read_bytes() != data:
        p.write_bytes(data)

def load_font(size, bold=False):
    candidates = [
        "C:/Windows/Fonts/msyhbd.ttc" if bold else "C:/Windows/Fonts/msyh.ttc",
        "C:/Windows/Fonts/simsun.ttc",
        "C:/Windows/Fonts/simhei.ttf",
        "C:/Windows/Fonts/arial.ttf",
    ]
    for fp in candidates:
        if os.path.isfile(fp):
            try:
                return ImageFont.truetype(fp, size)
            except Exception:
                pass
    return ImageFont.load_default()

def draw_centered(draw, cx, y, text, font, fill):
    bb = draw.textbbox((0, 0), text, font=font)
    draw.text((cx - (bb[2] - bb[0]) / 2, y), text, font=font, fill=fill)

def wrap_cn(draw, text, font, max_w):
    lines = []
    cur = ""
    for ch in text:
        if ch == "\n":
            lines.append(cur)
            cur = ""
            continue
        test = cur + ch
        bb = draw.textbbox((0, 0), test, font=font)
        if (bb[2] - bb[0]) > max_w and cur:
            lines.append(cur)
            cur = ch
        else:
            cur = test
    if cur:
        lines.append(cur)
    return lines

# 1. Top-Left REC Badge w/ 100% Original Key Hints (610x108)
img = Image.new("RGBA", (610, 108), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle([4, 4, 605, 103], radius=4, fill=(8, 10, 14, 174), outline=(176, 162, 136, 132), width=1)
d.ellipse([18, 18, 35, 35], fill=(214, 30, 26, 244), outline=(255, 118, 100, 195), width=1)
d.text((46, 11), "REC · 1F 幸福里404", font=load_font(25, bold=True), fill=(242, 232, 210, 248))
d.text((314, 18), "TAPE-01 · 1999-11-27 00:14", font=load_font(15, bold=False), fill=(186, 176, 154, 218))
d.line([(18, 53), (590, 53)], fill=(176, 162, 136, 80), width=1)
d.text((18, 63), "[E]调查/推门/签字 [Q]拒签 [R]敲门 [Space]跺脚/屏息 [F]手电 [Tab]守则 [F2]540p", font=load_font(13, bold=False), fill=(208, 198, 176, 232))
save_if_changed(img, out_dir / "T_HUD_RecBadge.png")

# 2. Top-Right 1F Progress + Battery + Stamina Strip (420x126, 0..4)
prog_subs = [
    "探索 1F 六室走廊 · 查验四处电表箱",
    "已完成 1/4 · 怨灵已苏醒，善用衣柜避险",
    "已完成 2/4 · 警惕红灯禁令与 102 室钥匙",
    "仅剩 1 处电表 · 切勿给异常表落笔签字",
    "1F 四处电表全部核验完毕 · 磁带已封存",
]
for n in range(5):
    p = Image.new("RGBA", (420, 126), (0, 0, 0, 0))
    pd = ImageDraw.Draw(p)
    border = (102, 212, 134, 190) if n == 4 else (176, 162, 136, 134)
    pd.rounded_rectangle([4, 4, 415, 121], radius=4, fill=(8, 10, 14, 176), outline=border, width=1)
    tcol = (144, 236, 168, 248) if n == 4 else (242, 232, 206, 246)
    pd.text((16, 10), f"1F 抄表进度：{n} / 4", font=load_font(22, bold=True), fill=tcol)
    pd.text((280, 16), "[P/Esc] 暂停", font=load_font(14, bold=False), fill=(176, 168, 150, 212))
    pd.text((16, 40), prog_subs[n], font=load_font(13, bold=False), fill=(196, 186, 164, 222))
    # Battery trough (y=66..80)
    pd.text((16, 63), "手电电量", font=load_font(13, bold=True), fill=(216, 198, 158, 230))
    pd.rectangle([90, 66, 398, 80], fill=(22, 24, 26, 224), outline=(146, 136, 114, 165), width=1)
    # Stamina trough (y=92..106)
    pd.text((16, 89), "奔跑体力", font=load_font(13, bold=True), fill=(166, 208, 218, 230))
    pd.rectangle([90, 92, 398, 106], fill=(22, 24, 26, 224), outline=(116, 144, 156, 165), width=1)
    save_if_changed(p, out_dir / f"T_HUD_Progress_{n}.png")

# 3. 4 Real 1F Meter Boxes Close-Up Cards (640x456) -> [E] 正常核销 / [Q] 异常拒签
meters = [
    {
        "file": "T_HUD_Meter_0.png",
        "title": "1F 门厅主电表箱",
        "tag": "表箱 #1 · 南门厅",
        "digits": "0 1 0 1 . 2",
        "anomaly": False,
        "disc_note": "铝盘缓慢正转 · 四户底册读数平稳吻合",
        "lines": [
            "表壳状态：老式胶木表壳干燥，玻璃罩无水雾与烧焦纸灰",
            "台账核对：101–104 分表匀速轻响，铝盘顺时针平稳转动",
        ],
        "note": "小蒋蓝笔：慢转才是活电。正常表按 [E] 签字核销即可。",
    },
    {
        "file": "T_HUD_Meter_1.png",
        "title": "101 里屋室内分表",
        "tag": "表箱 #2 · 101里屋",
        "digits": "0 4 0 4 . 4",
        "anomaly": True,
        "disc_note": "【异常】铝盘逆时针倒转 · 玻璃罩内积满烧焦纸灰！",
        "lines": [
            "表壳状态：箱门内侧留字「老周已经签过名了」（右手笔迹）",
            "台账核对：读数死锁 0404.4，违背第二条【退避原则】！",
        ],
        "note": "老周红笔：只签正常的表！给异常表落笔 [E] 当场生效必死！快按 [Q] 拒签！",
    },
    {
        "file": "T_HUD_Meter_2.png",
        "title": "西连廊拐角分表箱",
        "tag": "表箱 #3 · 西连廊",
        "digits": "0 1 0 4 . 0",
        "anomaly": False,
        "disc_note": "铝盘匀速正转 · 墙角返潮微鸣但回路正常",
        "lines": [
            "表壳状态：铅封完好无破损，接线端子牢固无放电火花",
            "台账核对：读数 0104.0 与城南供电所台账底册一致",
        ],
        "note": "小蒋蓝笔：盘转得稳，没渗灰没黑章，按 [E] 签字画勾。",
    },
    {
        "file": "T_HUD_Meter_3.png",
        "title": "物业工具房总分表",
        "tag": "表箱 #4 · 物业工具房",
        "digits": "跳闸 / 0404.4",
        "anomaly": True,
        "disc_note": "【异常】偷电狂转迸溅蓝白电弧 · 强行签字将触发反噬！",
        "lines": [
            "表壳状态：接线桩焦黑烧蚀，03 户铝盘疯转并发出刺耳嗡鸣",
            "台账核对：空开频繁跳闸、读数跳变 0404.4，属典型 B 类异常！",
        ],
        "note": "老周红笔：疯转带火花的一律严禁签字！立即按 [Q] 发现异常 · 拒绝签字！",
    },
]
for m in meters:
    mc = Image.new("RGBA", (640, 456), (0, 0, 0, 0))
    md = ImageDraw.Draw(mc)
    is_abn = m["anomaly"]
    ol = (196, 44, 36, 224) if is_abn else (156, 138, 106, 200)
    md.rounded_rectangle([2, 2, 637, 453], radius=6, fill=(14, 14, 16, 232), outline=ol, width=2)
    md.rectangle([14, 14, 625, 441], fill=(214, 202, 174, 246), outline=(74, 58, 42, 224), width=2)
    md.rectangle([20, 20, 619, 74], fill=(42, 34, 28, 238))
    md.text((34, 30), f"城南供电所 · {m['title']}", font=load_font(23, bold=True), fill=(244, 234, 208, 252))
    md.text((456, 36), m["tag"], font=load_font(15, bold=False), fill=(216, 198, 158, 230))

    dial_bg = (30, 16, 16, 245) if is_abn else (24, 30, 28, 244)
    dial_ol = (188, 38, 30, 234) if is_abn else (78, 88, 78, 222)
    md.rounded_rectangle([36, 88, 604, 206], radius=4, fill=dial_bg, outline=dial_ol, width=2)
    md.text((52, 98), "DD28 型单相电度表  220V 5(10)A  50Hz · 城南所 1999", font=load_font(13, bold=False), fill=(178, 174, 162, 210))
    md.rectangle([52, 122, 404, 170], fill=(10, 10, 12, 252), outline=(122, 114, 98, 196), width=2)
    dig_col = (255, 86, 72, 252) if is_abn else (238, 234, 214, 252)
    md.text((68, 130), f"{m['digits']}  kWh", font=load_font(24, bold=True), fill=dig_col)
    md.rectangle([420, 126, 586, 166], fill=(44, 46, 46, 245), outline=(116, 112, 98, 180), width=1)
    md.rectangle([430, 142, 576, 150], fill=(226, 54, 46, 248) if is_abn else (178, 188, 174, 238))
    md.text((428, 172), "<< 倒转/电弧" if is_abn else ">> 缓慢正转", font=load_font(14, bold=True), fill=(248, 98, 84, 248) if is_abn else (152, 218, 168, 244))
    md.text((52, 176), m["disc_note"], font=load_font(14, bold=True), fill=(252, 114, 96, 248) if is_abn else (188, 226, 192, 244))

    yl = 220
    for sl in m["lines"]:
        md.text((38, yl), "• " + sl, font=load_font(16, bold=False), fill=(34, 26, 20, 248))
        yl += 30
    md.line([(36, 288), (604, 288)], fill=(120, 98, 74, 145), width=1)
    ncol = (172, 24, 20, 248) if is_abn else (28, 66, 132, 244)
    md.text((38, 300), m["note"], font=load_font(16, bold=True), fill=ncol)

    # Bottom EXACT Original Key Buttons: [E] 正常表·签字核销  |  [Q] 发现异常·拒绝签字
    md.rounded_rectangle([36, 354, 294, 412], radius=4, fill=(36, 66, 46, 240), outline=(126, 190, 142, 225), width=2)
    draw_centered(md, 165, 370, "[E] 正常表 · 签字核销", load_font(19, bold=True), (236, 248, 234, 252))
    md.rounded_rectangle([310, 354, 568, 412], radius=4, fill=(122, 24, 22, 240), outline=(234, 102, 92, 230), width=2)
    draw_centered(md, 439, 370, "[Q] 发现异常 · 拒绝签字", load_font(19, bold=True), (254, 234, 228, 252))
    draw_centered(md, 320, 420, "按 [Esc] 或移步离开收起电表箱（切勿给异常表按 E！）", load_font(13, bold=False), (94, 72, 52, 225))
    save_if_changed(mc, out_dir / m["file"])

# 4. Full Original 1999 Wooden Clipboard w/ ALL 6 VERBATIM Printed Rules + Red/Blue Notes (980x660)
cb = Image.new("RGBA", (980, 660), (0, 0, 0, 0))
cd = ImageDraw.Draw(cb)
# Wooden clipboard frame + metal clip at top
cd.rounded_rectangle([4, 20, 975, 655], radius=10, fill=(68, 44, 26, 246), outline=(124, 88, 54, 230), width=3)
cd.rounded_rectangle([380, 4, 600, 40], radius=6, fill=(138, 134, 124, 250), outline=(72, 68, 60, 240), width=2)
cd.rectangle([24, 38, 955, 636], fill=(216, 204, 176, 248), outline=(82, 64, 44, 224), width=2)
cd.rectangle([32, 46, 947, 628], outline=(112, 90, 64, 145), width=1)
draw_centered(cd, 490, 52, "幸福里四号楼 · 夜间抄表守则（一九九九年十一月铅印本）", load_font(25, bold=True), (30, 22, 16, 252))
draw_centered(cd, 490, 84, "城南供电所 · 供南字第 044 号 · 照着木夹板上写的做，别自己拿主意。", load_font(14, bold=False), (132, 34, 26, 238))
cd.line([(48, 108), (932, 108)], fill=(78, 62, 44, 195), width=2)

# Two-column layout for all 6 verbatim rules + handwritten notes (Xiao Jiang blue on #1, Lao Zhou red on #2-#6)
f_rtitle = load_font(15, bold=True)
f_rbody = load_font(12, bold=False)
f_rnote = load_font(12, bold=True)
for idx in range(min(6, len(rules_data))):
    r = rules_data[idx]
    col = 0 if idx < 3 else 1
    row = idx % 3
    x0 = 46 if col == 0 else 502
    y0 = 118 + row * 148
    w_box = 434
    cd.rounded_rectangle([x0, y0, x0 + w_box, y0 + 140], radius=3, fill=(224, 214, 188, 220), outline=(146, 126, 96, 150), width=1)
    cd.text((x0 + 10, y0 + 6), f"{r.get('tag','')} · 【{r.get('title','')}】", font=f_rtitle, fill=(138, 26, 22, 248))
    body_lines = wrap_cn(cd, r.get("body", ""), f_rbody, w_box - 20)[:4]
    by = y0 + 28
    for bl in body_lines:
        cd.text((x0 + 10, by), bl, font=f_rbody, fill=(36, 28, 22, 245))
        by += 17
    hw = r.get("handwrittenNote") or {}
    hw_col = (26, 68, 146, 246) if hw.get("color") == "blue" else (176, 24, 20, 248)
    hw_txt = hw.get("text", "")
    if hw.get("color") == "blue" and not hw_txt.startswith("小蒋"):
        hw_txt = "小蒋蓝笔：" + hw_txt
    hw_lines = wrap_cn(cd, hw_txt, f_rnote, w_box - 20)[:2]
    ny = y0 + 101
    for hl in hw_lines:
        cd.text((x0 + 10, ny), hl, font=f_rnote, fill=hw_col)
        ny += 17

# Bottom live 1F patrol status strip (dynamic status tags overlaid at runtime!)
cd.line([(48, 566), (932, 566)], fill=(88, 70, 50, 175), width=2)
cd.text((52, 578), "【1F 实时巡楼台账】", font=load_font(17, bold=True), fill=(34, 26, 20, 248))
cd.text((238, 581), "黄铜钥匙：", font=load_font(15, bold=True), fill=(52, 40, 28, 240))
cd.text((456, 581), "老周台账页：", font=load_font(15, bold=True), fill=(52, 40, 28, 240))
cd.text((712, 581), "按 [Tab / Esc] 收起木夹板", font=load_font(15, bold=True), fill=(128, 36, 28, 236))
save_if_changed(cb, out_dir / "T_HUD_Clipboard_1F.png")

# 5. Lao Zhou's 1F Handwritten Ledger Page Reader (860x640, ALL 5 VERBATIM PARAGRAPHS!)
nt = Image.new("RGBA", (860, 640), (0, 0, 0, 0))
nd = ImageDraw.Draw(nt)
nd.rounded_rectangle([4, 4, 855, 635], radius=6, fill=(18, 14, 10, 238), outline=(168, 138, 92, 224), width=2)
nd.rectangle([16, 16, 843, 623], fill=(220, 204, 168, 248), outline=(92, 70, 44, 224), width=2)
# Subtle horizontal ruled ledger lines
for ry in range(118, 540, 28):
    nd.line([(36, ry), (824, ry)], fill=(156, 136, 102, 72), width=1)
nd.rectangle([22, 22, 837, 86], fill=(54, 38, 26, 236))
nd.text((40, 30), note_1f.get("title", "老周的台账页 · 其一"), font=load_font(26, bold=True), fill=(248, 234, 204, 252))
nd.text((512, 38), f"{note_1f.get('author','前任抄表员 · 老周')}  |  {note_1f.get('dateStamp','1999-11-24 00:40')}", font=load_font(14, bold=False), fill=(218, 194, 152, 232))

f_np = load_font(16, bold=False)
paras = note_1f.get("paragraphs", [
    "小陈，你迟早会摸到这间屋。所里租的，放台账，我一九八二年进所就在这张桌上喝茶。",
])
py = 102
for para in paras:
    wlines = wrap_cn(nd, "　　" + para, f_np, 776)
    for wl in wlines:
        nd.text((42, py), wl, font=f_np, fill=(38, 28, 20, 248))
        py += 24
    py += 8
nd.line([(42, 542), (818, 542)], fill=(168, 34, 28, 165), width=2)
nd.text((44, 554), note_1f.get("marginNote", "红笔批注：只签正常的表。"), font=load_font(19, bold=True), fill=(176, 24, 20, 248))
nd.rounded_rectangle([546, 550, 818, 598], radius=4, fill=(48, 36, 26, 236), outline=(196, 162, 112, 225), width=2)
draw_centered(nd, 682, 562, "[E / Esc] 收起台账页", load_font(18, bold=True), (246, 236, 210, 252))
save_if_changed(nt, out_dir / "T_HUD_Note_1F.png")

# 6. Wardrobe Wooden Louver Door-Slit Peephole Overlay (1280x720)
ws = Image.new("RGBA", (1280, 720), (0, 0, 0, 0))
wd = ImageDraw.Draw(ws)
# Heavy dark wood cabinet interior frame leaving narrow central slatted peephole window!
wood_dark = (14, 9, 6, 250)
wood_edge = (38, 24, 14, 248)
# Left & right solid doors
wd.rectangle([0, 0, 410, 720], fill=wood_dark)
wd.rectangle([870, 0, 1280, 720], fill=wood_dark)
# Top & bottom cabinet headers
wd.rectangle([410, 0, 870, 148], fill=wood_dark)
wd.rectangle([410, 560, 870, 720], fill=wood_dark)
# Center vertical wooden door seam + louvered horizontal slats across peephole
wd.rectangle([632, 148, 648, 560], fill=(18, 12, 8, 246), outline=wood_edge, width=1)
for sy in range(160, 556, 46):
    wd.rectangle([410, sy, 870, sy + 16], fill=(16, 10, 7, 238))
    wd.line([(410, sy + 16), (870, sy + 16)], fill=(62, 42, 26, 145), width=1)
# Soft bevel outline around peephole
wd.rectangle([410, 148, 870, 560], outline=wood_edge, width=4)
# Bottom breath bar frame + clear instructions (700px wide so Chinese prompt sits inside w/ generous padding)
wd.rounded_rectangle([290, 592, 990, 688], radius=6, fill=(10, 8, 8, 224), outline=(168, 134, 96, 195), width=2)
draw_centered(wd, 640, 603, "【衣柜隐蔽中】按住 [Space] 屏息不动   ·   [E] 推门离开   ·   严禁按 [F]", load_font(15, bold=True), (242, 228, 200, 246))
wd.text((420, 640), "剩余气息", font=load_font(15, bold=True), fill=(188, 220, 238, 240))
wd.rectangle([502, 642, 858, 662], fill=(20, 24, 30, 236), outline=(128, 168, 196, 190), width=1)
save_if_changed(ws, out_dir / "T_HUD_WardrobeSlits.png")

# 7. CH-04 Non-Blocking Walkie-Talkie Call Banners (1..3) + Replies (1..9) (820x124)
walkie_calls = [
    (1, "何所长 · CH-04", "“小陈？能听见吧。抄完一层四处电表，天亮前下来。别的，不用你管。”",
     "[1] 追问：老周怎么失踪的？   [2] 顺从：收到，马上核验   [3] 顶撞：封楼三个月电为何没断？"),
    (2, "何所长 · CH-04", "“一块了。表都慢转吧？慢转就签，别盯着铝盘看个没完。老周的话别全信。”",
     "[1] 追问：里屋表为何倒转？   [2] 顺从：明白，照台账办   [3] 顶撞：红笔比你写得清楚"),
    (3, "何所长 · CH-04", "“你进值班室干什么？老周桌上的台账页看可以，别往心里去，他写东西夸张。”",
     "[1] 追问：六月三十号三〇三？  [2] 顺从：我只是找工具房钥匙  [3] 顶撞：红塔山还在抽屉里"),
]
for cid, spk, line, opts in walkie_calls:
    wk = Image.new("RGBA", (820, 124), (0, 0, 0, 0))
    wd2 = ImageDraw.Draw(wk)
    wd2.rounded_rectangle([4, 4, 815, 119], radius=6, fill=(10, 18, 14, 226), outline=(104, 192, 134, 220), width=2)
    wd2.ellipse([20, 18, 34, 32], fill=(76, 232, 122, 248))
    wd2.text((44, 13), f"{spk}  ·  对讲机来电（移动中可直接按键回复）", font=load_font(16, bold=True), fill=(154, 236, 174, 248))
    wd2.text((22, 44), line, font=load_font(18, bold=True), fill=(242, 244, 232, 252))
    wd2.rounded_rectangle([18, 80, 800, 110], radius=4, fill=(22, 34, 26, 228), outline=(112, 174, 128, 165), width=1)
    draw_centered(wd2, 410, 86, opts, load_font(14, bold=True), (218, 238, 196, 246))
    save_if_changed(wk, out_dir / f"T_HUD_Walkie_Call_{cid}.png")

walkie_replies = [
    (1, "何所长：“老周的事所里在处理。你把四处表抄完就行，少打听。”"),
    (2, "何所长：“嗯，机灵点。记着，台账上别漏户。”"),
    (3, "何所长：“……拆迁办的事轮不到你管。手脚麻利点，别让我等。”"),
    (4, "何所长：“老表受潮发飘很正常——不过既然倒转了，按你的规矩来吧。”"),
    (5, "何所长：“好孩子。抄完这层把工具房那块也核了。”"),
    (6, "何所长：“小陈，你这脾气，跟你师傅当年一个样。”"),
    (7, "何所长：“……三〇三豆腐坊早就迁走了。那笔账所里结过案了，闭嘴干活。”"),
    (8, "何所长：“找钥匙去 102 杂物间看看。值班室的旧纸别乱翻。”"),
    (9, "何所长：“……把抽屉关上。老周留下来的东西，一样都别带出四号楼。”"),
]
for rid, rtxt in walkie_replies:
    wr = Image.new("RGBA", (780, 74), (0, 0, 0, 0))
    wrd = ImageDraw.Draw(wr)
    wrd.rounded_rectangle([4, 4, 775, 69], radius=5, fill=(10, 18, 14, 226), outline=(114, 188, 138, 210), width=2)
    wrd.text((22, 11), "CH-04 回复", font=load_font(13, bold=True), fill=(138, 222, 164, 235))
    wrd.text((22, 34), rtxt, font=load_font(18, bold=True), fill=(242, 244, 232, 250))
    save_if_changed(wr, out_dir / f"T_HUD_Walkie_Reply_{rid}.png")

# 8. 4 Environmental Taboo Banners (780x94)
banners = [
    ("T_HUD_Banner_RedLamp.png", (68, 8, 10, 226), (236, 44, 38, 240),
     "【红灯禁令 · 第三条】立刻关手电 [F] 并原地站定屏息不动！",
     "红光之下，光即是眼，动即是名。坚持至红灯自行熄灭！", (255, 224, 216, 252)),
    ("T_HUD_Banner_AwaitStomp.png", (48, 36, 10, 228), (242, 188, 72, 240),
     "血红灯光已自行熄灭 —— 立刻按 [Space] 用力跺脚震亮黄灯！",
     "第三条守则：红光熄灭后，用力跺脚震亮声控黄灯方可继续抄表。", (255, 242, 206, 252)),
    ("T_HUD_Banner_Opera.png", (38, 12, 46, 228), (212, 92, 226, 236),
     "【戏腔禁忌 · 第四条】闻戏曲声！立即低头盯死地砖（不回头）或 [E] 躲入衣柜！",
     "她只在抬头的人脸上认人——压低视线（俯角 < -22°）或躲衣柜按住 [Space] 屏息！", (248, 224, 255, 252)),
    ("T_HUD_Banner_Blackout.png", (16, 16, 28, 232), (224, 68, 56, 236),
     "【断电核验 · 第五条】整层骤然停电！寻亮红灯之 104 户防盗门按 [R] 敲门三下！",
     "听见门内苍老干咳即刻离开——切勿敲错门、切勿开门！", (252, 222, 214, 252)),
]
for fname, bg, bd, t1, t2, fg in banners:
    bn = Image.new("RGBA", (780, 94), (0, 0, 0, 0))
    bnd = ImageDraw.Draw(bn)
    bnd.rounded_rectangle([4, 4, 775, 89], radius=5, fill=bg, outline=bd, width=2)
    draw_centered(bnd, 390, 14, t1, load_font(22, bold=True), fg)
    draw_centered(bnd, 390, 54, t2, load_font(15, bold=False), (236, 218, 206, 235))
    save_if_changed(bn, out_dir / fname)

# 9. Context Interaction Prompts (460x54)
prompts = [
    (1, "[E] 查验电表箱（核对铝盘与读数）"),
    (2, "[E] 推开 / 掩上房门"),
    (3, "[E] 物业工具房铁门（需要黄铜钥匙）"),
    (4, "[E] 拾取：物业工具房黄铜钥匙"),
    (5, "[E] 拾取：老式 1 号电池（电量 +35%）"),
    (6, "[E] 翻阅：老周的台账页 · 其一"),
    (7, "[E] 躲入衣柜避险（自动熄灭手电）"),
    (8, "该电表箱已完成核验归档 ✓"),
]
for pid, ptxt in prompts:
    pr = Image.new("RGBA", (460, 54), (0, 0, 0, 0))
    prd = ImageDraw.Draw(pr)
    prd.rounded_rectangle([4, 4, 455, 49], radius=4, fill=(10, 12, 15, 210), outline=(208, 186, 138, 196), width=1)
    draw_centered(prd, 230, 14, ptxt, load_font(19, bold=True), (246, 236, 210, 250))
    save_if_changed(pr, out_dir / f"T_HUD_Prompt_{pid}.png")

kp = Image.new("RGBA", (420, 48), (0, 0, 0, 0))
kpd = ImageDraw.Draw(kp)
kpd.rounded_rectangle([4, 4, 415, 43], radius=4, fill=(28, 14, 14, 212), outline=(222, 114, 96, 198), width=1)
draw_centered(kpd, 210, 11, "[R] 礼貌敲响住户防盗门三下", load_font(18, bold=True), (252, 228, 216, 250))
save_if_changed(kp, out_dir / "T_HUD_KnockPrompt.png")

# 10. Feedback Toasts (740x68, IDs 1..20)
toasts = [
    (1, "已正常签字核销该处电表 — 走廊深处似乎有什么东西苏醒了……", (24, 44, 30, 224), (126, 206, 146, 210), (232, 248, 234, 252)),
    (2, "红笔标记异常拒签成功！已记入城南供电所异常档案簿", (36, 48, 28, 226), (176, 216, 124, 215), (242, 250, 218, 252)),
    (3, "台账核对有误：该处电表铝盘缓慢正转属正常表，请按 [E] 正常核销", (58, 38, 12, 228), (228, 174, 78, 220), (252, 238, 202, 252)),
    (4, "跺脚声震亮昏黄声控灯！第三条【红灯屏息】安然度过", (16, 38, 48, 226), (118, 188, 230, 215), (224, 244, 254, 252)),
    (5, "戏曲唱腔渐行渐远……第四条【非礼勿视】安然度过", (28, 22, 46, 226), (168, 134, 224, 215), (238, 226, 254, 252)),
    (6, "叩门三声后门内传出两声苍老干咳——第五条【断电核验】通过！快离开！", (22, 46, 34, 228), (132, 214, 152, 220), (232, 252, 236, 252)),
    (7, "需要：物业工具房黄铜钥匙（老周习惯挂在 102 杂物间墙角）", (66, 22, 16, 228), (228, 118, 72, 225), (254, 228, 208, 252)),
    (8, "咔哒！黄铜钥匙拧开了生锈挂锁——物业工具房铁门已解锁", (32, 50, 28, 228), (182, 214, 118, 220), (246, 250, 218, 252)),
    (9, "获得：物业工具房黄铜钥匙（可开启东侧物业工具房铁门）", (46, 38, 14, 230), (236, 198, 92, 225), (255, 244, 204, 252)),
    (10, "更换老式 1 号电池：手电电量恢复 +35%", (24, 44, 34, 224), (134, 210, 154, 215), (234, 252, 238, 252)),
    (11, "已收录《老周的台账页 · 其一》并写入本地存档", (44, 34, 18, 228), (218, 182, 112, 220), (252, 240, 212, 252)),
    (12, "门外紧贴衣柜的喘息声渐渐远去……你屏息躲过了一劫", (16, 30, 44, 228), (118, 174, 226, 215), (224, 240, 254, 252)),
    (13, "你敲了三下防盗门……静了一秒，门板里侧缓缓回敲了三下更沉的闷响", (24, 18, 22, 226), (186, 154, 134, 200), (240, 230, 214, 250)),
    (14, "敲门声刚落，门后骤然响起指甲刮过旧木漆的沙哑声响——从里面", (36, 14, 16, 228), (206, 86, 78, 210), (248, 224, 216, 250)),
    (15, "画质切换：540p 复古 Bayer 有序抖动【开】", (24, 36, 28, 226), (144, 212, 154, 215), (234, 250, 236, 252)),
    (16, "画质切换：UE 5.9 原生高清 Lumen【540p 复古关】", (22, 32, 46, 226), (124, 182, 232, 215), (228, 242, 255, 252)),
    (17, "指节刚碰门板，门缝里若有若无的老广播沙沙声咔哒一声被掐断", (22, 20, 26, 226), (176, 156, 138, 200), (238, 230, 214, 250)),
    (18, "门内先漏出一声冷喘，紧接着整扇铁门被从里头狠狠撞震了一下！", (48, 14, 14, 230), (224, 72, 62, 220), (254, 224, 216, 252)),
    (19, "轻叩三下无人应声，只冷不丁传来咔嚓一声——里头的插销又落了一道", (22, 20, 24, 226), (168, 154, 134, 200), (236, 228, 212, 250)),
    (20, "老式手电电量已耗尽！寻找走廊与各室散落的 1 号电池", (64, 16, 14, 230), (236, 78, 62, 225), (254, 226, 216, 252)),
    (21, "教学保护：异常表必须按 [Q] 拒签！切勿按 [E] 给异常表落笔签字！", (74, 28, 12, 236), (244, 152, 68, 234), (255, 240, 210, 252)),
    (22, "教学保护：红灯亮起时立刻按 [F] 关手电并原地站定不动！", (74, 18, 18, 236), (244, 96, 82, 234), (255, 232, 222, 252)),
    (23, "已跳过新手教程 · 正式进入 1F 夜间巡楼（[P/Esc] 可随时调设置）", (24, 38, 30, 232), (146, 206, 154, 220), (236, 250, 236, 252)),
    (24, "教学保护：林素秋逼近中！快按 [E] 钻进发光衣柜并按住 [Space] 屏息！", (54, 24, 42, 236), (222, 124, 210, 232), (254, 234, 252, 252)),
    (25, "教学保护：衣柜内严禁按 [F] 开手电，会立刻暴露位置！", (70, 24, 16, 236), (242, 122, 78, 232), (255, 236, 218, 252)),
]
for tid, ttxt, bg, bd, fg in toasts:
    ts = Image.new("RGBA", (740, 68), (0, 0, 0, 0))
    tsd = ImageDraw.Draw(ts)
    tsd.rounded_rectangle([4, 4, 735, 63], radius=5, fill=bg, outline=bd, width=2)
    draw_centered(tsd, 370, 19, ttxt, load_font(19, bold=True), fg)
    save_if_changed(ts, out_dir / f"T_HUD_Toast_{tid}.png")

# 11. 6 Exact Death Cause & Violated Rule Review Cards (780x440)
deaths = [
    (1, "被 她 认 出 了", "苍白寿衣的身影（林素秋）在 1F 廊道深处追上了你。",
     "第四条【非礼勿视】：遇怨灵巡廊切勿对视，迅速就近按 [E] 躲入衣柜并按住 [Space] 屏息。",
     "老周红笔：她在找一张脸，别给她看。"),
    (2, "签 字 即 认 账", "你给异常电表落了笔 [E]——认账回执当场生效，蓝白电弧与冰冷手指同时袭来。",
     "第二条【退避原则】：倒转渗灰、老周已签或电弧疯转之表严禁按 [E]，须按 [Q] 拒签！",
     "老周红笔：只签正常的表。签错一笔，就是把名字亲手送出去。"),
    (3, "红 灯 屏 息 违 背", "血色声控灯亮起时你开启了手电或仍在走动——红光之下，光即是眼，动即是名。",
     "第三条【红灯屏息】：灯转暗红即刻按 [F] 关手电站定不动，灯灭后按 [Space] 跺脚震亮黄灯。",
     "老周红笔：那是火光的颜色。她跑的时候，你站住。"),
    (4, "柜 门 被 拽 开 了", "林素秋在百叶衣柜外听见了你的喘息（或看见了柜缝透出的手电光），木条应声碎裂。",
     "第四条【衣柜避险】：进衣柜严禁按 [F] 开手电；怨灵在柜门外嗅探时必须按住 [Space] 屏息！",
     "老周红笔：她在门外闻气味的时候，连大气都别喘。"),
    (5, "断 电 敲 错 门", "整层停电时你敲响了未亮红灯的错误防盗门——等同于替她点了别人的名。",
     "第五条【断电核验】：整层停电时须寻唯一亮红灯之户号（104户），按 [R] 礼貌敲三下闻咳即走。",
     "老周红笔：门里咳的不是住户，敲错门就再也走不脱了。"),
    (6, "戏 腔 抬 头 违 背", "走廊响起沙沙京剧青衣唱腔时你抬起头直视前方——她顺着你的目光认出了你的脸。",
     "第四条【非礼勿视】：闻戏曲声须立即低头盯死脚下水磨石地砖（俯角 < -22°）或躲入衣柜！",
     "老周红笔：别听她唱什么，看地砖！"),
]
for did, title, line1, rule_line, zhou in deaths:
    dc = Image.new("RGBA", (780, 440), (0, 0, 0, 0))
    dcd = ImageDraw.Draw(dc)
    dcd.rounded_rectangle([4, 4, 775, 435], radius=6, fill=(22, 6, 8, 244), outline=(216, 36, 30, 236), width=3)
    dcd.rectangle([16, 16, 763, 423], outline=(156, 36, 30, 148), width=1)
    draw_centered(dcd, 390, 42, f"违 背 守 则  ·  {title}", load_font(34, bold=True), (244, 72, 60, 252))
    dcd.line([(72, 104), (708, 104)], fill=(186, 46, 38, 178), width=2)
    draw_centered(dcd, 390, 128, line1, load_font(20, bold=True), (248, 234, 222, 250))
    for idx_l, rl in enumerate(wrap_cn(dcd, rule_line, load_font(17, bold=False), 670)[:2]):
        draw_centered(dcd, 390, 176 + idx_l * 28, rl, load_font(17, bold=False), (224, 178, 166, 238))
    draw_centered(dcd, 390, 252, zhou, load_font(19, bold=True), (236, 94, 82, 244))
    dcd.rounded_rectangle([126, 326, 654, 386], radius=5, fill=(108, 18, 18, 238), outline=(244, 110, 98, 230), width=2)
    draw_centered(dcd, 390, 342, "按 [E] 重新开始 1F   ·   按 [M] 返回主菜单", load_font(22, bold=True), (255, 242, 234, 252))
    save_if_changed(dc, out_dir / f"T_HUD_Death_{did}.png")

# 12. 1F Patrol Complete Overlay (780x440)
cc = Image.new("RGBA", (780, 440), (0, 0, 0, 0))
ccd = ImageDraw.Draw(cc)
ccd.rounded_rectangle([4, 4, 775, 435], radius=6, fill=(14, 18, 16, 242), outline=(146, 202, 144, 224), width=3)
ccd.rectangle([16, 16, 763, 423], fill=(216, 206, 180, 246), outline=(62, 78, 56, 224), width=2)
draw_centered(ccd, 390, 44, "1F 巡 楼 完 毕  ·  磁 带 已 封 存", load_font(34, bold=True), (26, 44, 30, 252))
ccd.line([(80, 102), (700, 102)], fill=(78, 86, 68, 192), width=2)
draw_centered(ccd, 390, 132, "门厅 / 101里屋 / 西连廊 / 物业工具房 四处电表全部核验归档", load_font(20, bold=True), (36, 32, 26, 248))
draw_centered(ccd, 390, 174, "城南供电所 1999年11月27日 · TAPE-01 已写入本地档案（Phase 2 磁带桌待命）", load_font(17, bold=False), (54, 46, 38, 244))
draw_centered(ccd, 390, 218, "“第一层只是热身。二楼往上，纸上写的名字越来越多。”", load_font(18, bold=True), (124, 34, 28, 238))
ccd.ellipse([604, 246, 714, 356], outline=(176, 30, 26, 208), width=3)
ccd.text((624, 288), "磁带封存", font=load_font(19, bold=True), fill=(176, 30, 26, 218))
ccd.rounded_rectangle([126, 322, 654, 382], radius=5, fill=(34, 68, 44, 240), outline=(118, 190, 134, 228), width=2)
draw_centered(ccd, 390, 338, "按 [E] 再次巡楼 1F   ·   按 [M] 返回主菜单", load_font(22, bold=True), (244, 250, 240, 252))
save_if_changed(cc, out_dir / "T_HUD_CompleteCard_1F.png")

# 13. Mini Status Badges for Clipboard & 540p Mode (140x32)
mini_badges = [
    ("T_HUD_Badge_KeyYes.png", "已取得 ✓", (32, 64, 40, 232), (126, 204, 142, 220), (232, 252, 234, 252)),
    ("T_HUD_Badge_KeyNo.png", "未取得", (58, 32, 28, 224), (176, 110, 92, 200), (236, 208, 196, 240)),
    ("T_HUD_Badge_NoteYes.png", "已收录 ✓", (32, 64, 40, 232), (126, 204, 142, 220), (232, 252, 234, 252)),
    ("T_HUD_Badge_NoteNo.png", "未拾取", (58, 32, 28, 224), (176, 110, 92, 200), (236, 208, 196, 240)),
    ("T_HUD_Badge_RetroOn.png", "540p 复古", (36, 28, 18, 210), (206, 164, 96, 195), (246, 224, 174, 242)),
    ("T_HUD_Badge_RetroOff.png", "原生 Lumen", (18, 30, 42, 210), (118, 174, 224, 195), (218, 238, 254, 242)),
]
for fname, label, bg, bd, fg in mini_badges:
    mb = Image.new("RGBA", (140, 32), (0, 0, 0, 0))
    mbd = ImageDraw.Draw(mb)
    mbd.rounded_rectangle([2, 2, 137, 29], radius=4, fill=bg, outline=bd, width=1)
    draw_centered(mbd, 70, 5, label, load_font(15, bold=True), fg)
    save_if_changed(mb, out_dir / fname)

# 14. Zero-Popup Diegetic 5-Step Tutorial Minimal Top-Strip Cards (860x72) + Graduation Banner (860x82)
tut_steps = [
    (1, "教学 1/5 · 试光与视野", "【教学 1/5】按 [F] 打开铁壳手电，照向暖光门缝处的老周传达室"),
    (2, "教学 2/5 · 推门与守则", "【教学 2/5】按 [E] 推开传达室门读桌上的老周笔记，再按 [Tab] 翻看红蓝批注守则"),
    (3, "教学 3/5 · 寻钥与核表", "【教学 3/5】去 102 杂物间拿黄铜钥匙，或在门厅表箱按 [E] 实操核表（[E] 正常签字 / [Q] 标异常）"),
    (4, "教学 4/5 · 红灯与跺脚", "【教学 4/5】红灯亮起！立刻按 [F] 关手电站定，红灯灭后按 [Space] 跺脚震亮黄灯"),
    (5, "教学 5/5 · 衣柜屏息避险", "【教学 5/5】林素秋来了！快按 [E] 钻进附近衣柜并按住 [Space] 屏息，等她离开"),
]
for sid, stitle, sbody in tut_steps:
    tc = Image.new("RGBA", (860, 72), (0, 0, 0, 0))
    tcd = ImageDraw.Draw(tc)
    tcd.rounded_rectangle([4, 4, 855, 67], radius=5, fill=(14, 16, 20, 224), outline=(222, 164, 88, 226), width=2)
    tcd.rectangle([4, 4, 12, 67], fill=(224, 142, 54, 248))
    tcd.rounded_rectangle([22, 10, 226, 33], radius=3, fill=(58, 34, 18, 228), outline=(218, 158, 86, 210), width=1)
    tcd.text((32, 13), stitle, font=load_font(13, bold=True), fill=(252, 226, 178, 250))
    tcd.text((696, 13), "[K] / 暂停 跳过教程", font=load_font(13, bold=False), fill=(186, 176, 156, 216))
    tcd.text((22, 38), sbody, font=load_font(16, bold=True), fill=(248, 240, 220, 252))
    save_if_changed(tc, out_dir / f"T_HUD_Tut_Step{sid}.png")

tg = Image.new("RGBA", (860, 82), (0, 0, 0, 0))
tgd = ImageDraw.Draw(tg)
tgd.rounded_rectangle([4, 4, 855, 77], radius=6, fill=(14, 30, 20, 234), outline=(126, 214, 148, 234), width=2)
tgd.rectangle([4, 4, 12, 77], fill=(96, 204, 126, 248))
draw_centered(tgd, 430, 14, "新手实训结业 · 正式进入 1F 夜间巡楼", load_font(24, bold=True), (232, 252, 234, 252))
draw_centered(tgd, 430, 49, "实训合格已写入城南供电所档案 · 祝你天亮前平安查验完本层四处电表", load_font(14, bold=False), (192, 228, 198, 234))
save_if_changed(tg, out_dir / "T_HUD_Tut_Complete.png")

print("HUD_1F_FULL_PNGS_OK")
'''
    try:
        proc = subprocess.run(
            ["python", "-c", gen_script, str(hud_dir), str(sp_json)],
            capture_output=True,
            text=True,
            timeout=45,
        )
        if proc.returncode != 0:
            ctx.log_warn(f"1F Full HUD PNG generation stderr: {proc.stderr.strip()}")
    except Exception as exc:
        ctx.log_warn(f"1F Full HUD PNG subprocess failed: {exc}")

    ctx.ensure_dir(HUD_1F_TEX_DEST_DIR)
    manifest: List[Tuple[str, str]] = [
        ("rec_badge", "T_HUD_RecBadge.png"),
        ("clipboard_1f", "T_HUD_Clipboard_1F.png"),
        ("note_1f", "T_HUD_Note_1F.png"),
        ("wardrobe_slits", "T_HUD_WardrobeSlits.png"),
        ("banner_redlamp", "T_HUD_Banner_RedLamp.png"),
        ("banner_stomp", "T_HUD_Banner_AwaitStomp.png"),
        ("banner_opera", "T_HUD_Banner_Opera.png"),
        ("banner_blackout", "T_HUD_Banner_Blackout.png"),
        ("knock_prompt", "T_HUD_KnockPrompt.png"),
        ("complete_card", "T_HUD_CompleteCard_1F.png"),
        ("badge_key_yes", "T_HUD_Badge_KeyYes.png"),
        ("badge_key_no", "T_HUD_Badge_KeyNo.png"),
        ("badge_note_yes", "T_HUD_Badge_NoteYes.png"),
        ("badge_note_no", "T_HUD_Badge_NoteNo.png"),
        ("badge_retro_on", "T_HUD_Badge_RetroOn.png"),
        ("badge_retro_off", "T_HUD_Badge_RetroOff.png"),
    ]
    for i in range(5):
        manifest.append((f"prog_{i}", f"T_HUD_Progress_{i}.png"))
    for i in range(4):
        manifest.append((f"meter_{i}", f"T_HUD_Meter_{i}.png"))
    for i in range(1, 4):
        manifest.append((f"walkie_call_{i}", f"T_HUD_Walkie_Call_{i}.png"))
    for i in range(1, 10):
        manifest.append((f"walkie_reply_{i}", f"T_HUD_Walkie_Reply_{i}.png"))
    for i in range(1, 9):
        manifest.append((f"prompt_{i}", f"T_HUD_Prompt_{i}.png"))
    for i in range(1, 26):
        manifest.append((f"toast_{i}", f"T_HUD_Toast_{i}.png"))
    for i in range(1, 6):
        manifest.append((f"tut_step_{i}", f"T_HUD_Tut_Step{i}.png"))
    manifest.append(("tut_complete", "T_HUD_Tut_Complete.png"))
    for i in range(1, 7):
        manifest.append((f"death_{i}", f"T_HUD_Death_{i}.png"))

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
                if hasattr(unreal, "TextureCompressionSettings"):
                    ctx.safe_set_prop(tex, "compression_settings", unreal.TextureCompressionSettings.TC_DEFAULT)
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
) -> Tuple[Any, Any]:
    """
    Wire BeginOverlap / EndOverlap on an interactable SphereComponent cleanly with self-ownership check
    so leaving one actor never clobbers another nearby interactable!
    """
    n_bov = ed.add_component_bound_event_node(sphere_comp, "OnComponentBeginOverlap")
    n_cp1 = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(bel.find_then_pin(n_bov), bel.find_execute_pin(n_cp1), f"{tag}.BovCast")
    ctx._bp_wire(bel.find_output_pin(n_bov, "OtherActor"), bel.find_input_pin(n_cp1, "Object"), f"{tag}.BovObj")
    as_p1 = ctx._bp_cast_obj_pin(n_cp1)

    cur_in = bel.find_then_pin(n_cp1)
    if guard_var is not None:
        n_gv = ed.add_get_member_variable_node(guard_var)
        n_bg = ed.add_branch_node()
        ctx._bp_wire(cur_in, bel.find_execute_pin(n_bg), f"{tag}.BrG")
        ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(n_gv), f"{tag}.NotG", ctx), bel.find_condition_pin(n_bg), f"{tag}.CG")
        cur_in = bel.find_then_pin(n_bg)

    def _self_actor_pin(sub_tag: str) -> Any:
        n_gs = ed.add_get_member_variable_node("TriggerSphere")
        n_go = ed.add_call_function_node("/Script/Engine.ActorComponent.GetOwner")
        ctx._bp_wire(bel.find_result_pin(n_gs), bel.find_self_pin(n_go), f"{tag}.{sub_tag}.Own")
        return bel.find_result_pin(n_go)

    self_pin1 = _self_actor_pin("Self1")

    if is_knock_door:
        n_sk = ed.add_set_member_variable_node("NearKnockDoorActor", pawn_cls_path)
        n_sp = ed.add_set_member_variable_node("bKnockPromptActive", pawn_cls_path)
        ctx._bp_wire(cur_in, bel.find_execute_pin(n_sk), f"{tag}.SetKAct")
        ctx._bp_wire(as_p1, bel.find_self_pin(n_sk), f"{tag}.KActP")
        ctx._bp_wire(self_pin1, bel.find_input_pin(n_sk, "NearKnockDoorActor"), f"{tag}.SelfK")
        ctx._bp_wire(bel.find_then_pin(n_sk), bel.find_execute_pin(n_sp), f"{tag}.SetKP")
        ctx._bp_wire(as_p1, bel.find_self_pin(n_sp), f"{tag}.KPP")
        ctx._bp_set_pin(n_sp, "bKnockPromptActive", "true")
        bov_out = bel.find_then_pin(n_sp)
    else:
        n_st = ed.add_set_member_variable_node("NearTargetActor", pawn_cls_path)
        n_sk = ed.add_set_member_variable_node("NearInteractKind", pawn_cls_path)
        n_sp = ed.add_set_member_variable_node("ActivePromptId", pawn_cls_path)
        ctx._bp_wire(cur_in, bel.find_execute_pin(n_st), f"{tag}.SetTgt")
        ctx._bp_wire(as_p1, bel.find_self_pin(n_st), f"{tag}.TgtP")
        ctx._bp_wire(self_pin1, bel.find_input_pin(n_st, "NearTargetActor"), f"{tag}.SelfT")
        ctx._bp_wire(bel.find_then_pin(n_st), bel.find_execute_pin(n_sk), f"{tag}.SetK")
        ctx._bp_wire(as_p1, bel.find_self_pin(n_sk), f"{tag}.KP")
        ctx._bp_set_pin(n_sk, "NearInteractKind", str(kind_id))
        ctx._bp_wire(bel.find_then_pin(n_sk), bel.find_execute_pin(n_sp), f"{tag}.SetP")
        ctx._bp_wire(as_p1, bel.find_self_pin(n_sp), f"{tag}.PP")
        if isinstance(prompt_id_or_var, int):
            ctx._bp_set_pin(n_sp, "ActivePromptId", str(prompt_id_or_var))
        else:
            ctx._bp_wire(prompt_id_or_var, bel.find_input_pin(n_sp, "ActivePromptId"), f"{tag}.PVal")
        bov_out = bel.find_then_pin(n_sp)

    # EndOverlap -> ONLY clear if Pawn still points to self!
    n_eov = ed.add_component_bound_event_node(sphere_comp, "OnComponentEndOverlap")
    n_cp2 = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 260))
    ctx._bp_wire(bel.find_then_pin(n_eov), bel.find_execute_pin(n_cp2), f"{tag}.EovCast")
    ctx._bp_wire(bel.find_output_pin(n_eov, "OtherActor"), bel.find_input_pin(n_cp2, "Object"), f"{tag}.EovObj")
    as_p2 = ctx._bp_cast_obj_pin(n_cp2)

    target_var = "NearKnockDoorActor" if is_knock_door else "NearTargetActor"
    n_gt = ed.add_get_member_variable_node(target_var, pawn_cls_path)
    ctx._bp_wire(as_p2, bel.find_self_pin(n_gt), f"{tag}.EovGet")
    self_pin2 = _self_actor_pin("Self2")
    n_eq = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_ObjectObject")
    ctx._bp_wire(bel.find_result_pin(n_gt), bel.find_input_pin(n_eq, "A"), f"{tag}.EqA")
    ctx._bp_wire(self_pin2, bel.find_input_pin(n_eq, "B"), f"{tag}.EqB")
    n_be = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_cp2), bel.find_execute_pin(n_be), f"{tag}.BrE")
    ctx._bp_wire(bel.find_result_pin(n_eq), bel.find_condition_pin(n_be), f"{tag}.CE")

    if is_knock_door:
        n_ck = ed.add_set_member_variable_node("NearKnockDoorActor", pawn_cls_path)
        n_cp = ed.add_set_member_variable_node("bKnockPromptActive", pawn_cls_path)
        ctx._bp_wire(bel.find_then_pin(n_be), bel.find_execute_pin(n_ck), f"{tag}.ClrK")
        ctx._bp_wire(as_p2, bel.find_self_pin(n_ck), f"{tag}.ClrKP")
        ctx._bp_wire(bel.find_then_pin(n_ck), bel.find_execute_pin(n_cp), f"{tag}.ClrP")
        ctx._bp_wire(as_p2, bel.find_self_pin(n_cp), f"{tag}.ClrPP")
        ctx._bp_set_pin(n_cp, "bKnockPromptActive", "false")
        eov_out = bel.find_then_pin(n_cp)
    else:
        n_ct = ed.add_set_member_variable_node("NearTargetActor", pawn_cls_path)
        n_ck = ed.add_set_member_variable_node("NearInteractKind", pawn_cls_path)
        n_cp = ed.add_set_member_variable_node("ActivePromptId", pawn_cls_path)
        ctx._bp_wire(bel.find_then_pin(n_be), bel.find_execute_pin(n_ct), f"{tag}.ClrT")
        ctx._bp_wire(as_p2, bel.find_self_pin(n_ct), f"{tag}.ClrTP")
        ctx._bp_wire(bel.find_then_pin(n_ct), bel.find_execute_pin(n_ck), f"{tag}.ClrK")
        ctx._bp_wire(as_p2, bel.find_self_pin(n_ck), f"{tag}.ClrKP")
        ctx._bp_set_pin(n_ck, "NearInteractKind", "0")
        ctx._bp_wire(bel.find_then_pin(n_ck), bel.find_execute_pin(n_cp), f"{tag}.ClrP")
        ctx._bp_wire(as_p2, bel.find_self_pin(n_cp), f"{tag}.ClrPP")
        ctx._bp_set_pin(n_cp, "ActivePromptId", "0")
        eov_out = bel.find_then_pin(n_cp)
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
    Returns (triggered_then_pin, not_triggered_else_pins, as_pawn_pin).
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
    return bel.find_then_pin(n_cra), [bel.find_else_pin(n_br), bel.find_output_pin(n_cp, "CastFailed")], as_p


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
) -> Any:
    pawn_factory = unreal.BlueprintFactory()
    ctx.safe_set_prop(pawn_factory, "parent_class", unreal.DefaultPawn)
    pawn_bp = asset_tools.create_asset("BP_PTPlayerPawn", ctx.BP_DEST_DIR, unreal.Blueprint, pawn_factory)
    if pawn_bp is None:
        return None

    # Configure DefaultPawn CDO (grounded eye height Z=160, smooth capsule radius 26cm for doorways)
    try:
        cdo = unreal.get_default_object(pawn_bp.generated_class())
        ctx.safe_set_prop(cdo, "base_eye_height", 0.0)
        ctx.safe_set_prop(cdo, "add_default_movement_bindings", True)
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

    # Components: Camera + MPFB2 Hands/Flashlight + SpotLight + Spill + HandBounce + HeartbeatAudio
    sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
    if sub_sys is not None and hasattr(sub_sys, "k2_gather_subobject_data_for_blueprint"):
        handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(pawn_bp))
        if handles:
            root_h = handles[0]
            cam_h, cam_obj = ctx.add_blueprint_component(sub_sys, pawn_bp, root_h, unreal.CameraComponent, "PT_Camera")
            if cam_obj is not None:
                ctx.safe_set_prop(cam_obj, "use_pawn_control_rotation", True)
                ctx.safe_set_prop(cam_obj, "field_of_view", float(fov_default))

            fp_sm = char_meshes.get("SM_FP_Hands_Flashlight")
            if fp_sm is not None:
                _, fp_comp = ctx.add_blueprint_component(sub_sys, pawn_bp, cam_h, unreal.StaticMeshComponent, "PT_FPHandsMesh")
                if fp_comp is not None:
                    ctx.safe_set_prop(fp_comp, "static_mesh", fp_sm)
                    ctx.safe_set_prop(fp_comp, "relative_location", unreal.Vector(*fp_offset))
                    ctx.safe_set_prop(fp_comp, "relative_rotation", unreal.Rotator(roll=fp_rot[2], pitch=fp_rot[0], yaw=fp_rot[1]))
                    ctx.safe_set_prop(fp_comp, "cast_shadow", False)
                    ctx.safe_set_prop(fp_comp, "generate_overlap_events", False)
                    if hasattr(unreal, "CollisionEnabled"):
                        fp_comp.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)

            _, flash_obj = ctx.add_blueprint_component(sub_sys, pawn_bp, cam_h, unreal.SpotLightComponent, "PT_Flashlight")
            if flash_obj is not None:
                ctx.safe_set_prop(flash_obj, "relative_location", unreal.Vector(*fl_origin))
                ctx.safe_set_prop(flash_obj, "relative_rotation", unreal.Rotator(roll=fl_rot[2], pitch=fl_rot[0], yaw=fl_rot[1]))
                if hasattr(unreal, "LightUnits"):
                    ctx.safe_set_prop(flash_obj, "intensity_units", unreal.LightUnits.CANDELAS)
                ctx.safe_set_prop(flash_obj, "intensity", 340.0)
                ctx.safe_set_prop(flash_obj, "use_temperature", True)
                ctx.safe_set_prop(flash_obj, "temperature", 4100.0)
                ctx.safe_set_prop(flash_obj, "light_color", ctx.make_rgb_color(255, 242, 218))
                ctx.safe_set_prop(flash_obj, "inner_cone_angle", 9.0)
                ctx.safe_set_prop(flash_obj, "outer_cone_angle", 24.0)
                ctx.safe_set_prop(flash_obj, "attenuation_radius", 1750.0)
                ctx.safe_set_prop(flash_obj, "source_radius", 1.8)
                ctx.safe_set_prop(flash_obj, "cast_shadows", True)
                ctx.safe_set_prop(flash_obj, "volumetric_scattering_intensity", 3.4)

            _, spill_obj = ctx.add_blueprint_component(sub_sys, pawn_bp, cam_h, unreal.SpotLightComponent, "PT_FlashlightSpill")
            if spill_obj is not None:
                ctx.safe_set_prop(spill_obj, "relative_location", unreal.Vector(fl_origin[0] - 2.0, fl_origin[1], fl_origin[2]))
                ctx.safe_set_prop(spill_obj, "relative_rotation", unreal.Rotator(roll=fl_rot[2], pitch=fl_rot[0], yaw=fl_rot[1]))
                if hasattr(unreal, "LightUnits"):
                    ctx.safe_set_prop(spill_obj, "intensity_units", unreal.LightUnits.CANDELAS)
                ctx.safe_set_prop(spill_obj, "intensity", 18.0)
                ctx.safe_set_prop(spill_obj, "use_temperature", True)
                ctx.safe_set_prop(spill_obj, "temperature", 3800.0)
                ctx.safe_set_prop(spill_obj, "inner_cone_angle", 18.0)
                ctx.safe_set_prop(spill_obj, "outer_cone_angle", 44.0)
                ctx.safe_set_prop(spill_obj, "attenuation_radius", 680.0)
                ctx.safe_set_prop(spill_obj, "cast_shadows", False)
                ctx.safe_set_prop(spill_obj, "volumetric_scattering_intensity", 0.35)

            _, hand_bounce = ctx.add_blueprint_component(sub_sys, pawn_bp, cam_h, unreal.PointLightComponent, "PT_HandBounceLight")
            if hand_bounce is not None:
                ctx.safe_set_prop(hand_bounce, "relative_location", unreal.Vector(46.0, 8.0, 2.0))
                if hasattr(unreal, "LightUnits"):
                    ctx.safe_set_prop(hand_bounce, "intensity_units", unreal.LightUnits.CANDELAS)
                ctx.safe_set_prop(hand_bounce, "intensity", 0.28)
                ctx.safe_set_prop(hand_bounce, "use_temperature", True)
                ctx.safe_set_prop(hand_bounce, "temperature", 3250.0)
                ctx.safe_set_prop(hand_bounce, "light_color", ctx.make_rgb_color(255, 218, 174))
                ctx.safe_set_prop(hand_bounce, "attenuation_radius", 68.0)
                ctx.safe_set_prop(hand_bounce, "source_radius", 11.0)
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

    eg = bel.find_event_graph(pawn_bp)
    ed = bge.get_graph_editor(eg)
    t_bool = bel.get_basic_type_by_name("bool")
    t_int = bel.get_basic_type_by_name("int")
    t_float = bel.get_basic_type_by_name("float")
    t_vec = bel.get_struct_type(unreal.Vector.static_struct())
    t_actor = bel.get_object_reference_type(unreal.Actor)
    t_sound = bel.get_object_reference_type(unreal.SoundBase)

    member_defs = [
        # Core flashlight & stamina
        ("bFlashlightOn", t_bool, "true"),
        ("FlashlightBattery", t_float, "100.0"),
        ("bWantsSprint", t_bool, "false"),
        ("Stamina", t_float, "100.0"),
        ("bStaminaExhausted", t_bool, "false"),
        # UI overlays & progression
        ("bShowRules", t_bool, "false"),
        ("bInspectingNote", t_bool, "false"),
        ("bInspectingMeter", t_bool, "false"),
        ("CurrentMeterIndex", t_int, "0"),
        ("CurrentMeterIsAnomaly", t_bool, "false"),
        ("MetersChecked", t_int, "0"),
        ("MeterDone_0", t_bool, "false"),
        ("MeterDone_1", t_bool, "false"),
        ("MeterDone_2", t_bool, "false"),
        ("MeterDone_3", t_bool, "false"),
        ("bHasToolRoomKey", t_bool, "false"),
        ("bCollectedNote1F", t_bool, "false"),
        # Wardrobe hiding & breath
        ("bInWardrobe", t_bool, "false"),
        ("bHoldingBreath", t_bool, "false"),
        ("BreathRemaining", t_float, "100.0"),
        ("ActiveWardrobeInsideLoc", t_vec, "(X=0.0,Y=0.0,Z=155.0)"),
        ("ActiveWardrobeExitLoc", t_vec, "(X=0.0,Y=0.0,Z=160.0)"),
        ("ActiveWardrobePeekYaw", t_float, "0.0"),
        # Taboos & AI Lin Suqiu
        ("bLinSuqiuActive", t_bool, "false"),
        ("GhostDistance", t_float, "2400.0"),
        ("bTriggerRedLamp", t_bool, "false"),
        ("bRedLampActive", t_bool, "false"),
        ("RedLampStage", t_int, "0"),
        ("bRedLampDone", t_bool, "false"),
        ("bStompResolvedRedLamp", t_bool, "false"),
        ("bOperaActive", t_bool, "false"),
        ("bBlackoutActive", t_bool, "false"),
        ("bTriggerBlackout", t_bool, "false"),
        ("bBlackoutDone", t_bool, "false"),
        # Walkie-Talkie CH-04 (non-blocking 1/2/3)
        ("StartWalkieTimer", t_float, "3.5"),
        ("bStartWalkieFired", t_bool, "false"),
        ("bNoteWalkieDone", t_bool, "false"),
        ("WalkieStage", t_int, "0"),
        ("WalkieActiveTimer", t_float, "0.0"),
        ("WalkieReplyId", t_int, "0"),
        ("WalkieReplyTimer", t_float, "0.0"),
        # Death / Completion / FX
        ("bRuleFailed", t_bool, "false"),
        ("DeathCauseId", t_int, "0"),
        ("bPatrolComplete", t_bool, "false"),
        ("HeartRatePulse", t_float, "0.0"),
        ("ArcFlashTimer", t_float, "0.0"),
        ("StompPulseTimer", t_float, "0.0"),
        # Interaction dispatch (strictly acyclic one-way DAG!)
        ("NearInteractKind", t_int, "0"),
        ("NearTargetActor", t_actor, ""),
        ("InteractRequestActor", t_actor, ""),
        ("InteractRequestSeq", t_int, "0"),
        ("NearKnockDoorActor", t_actor, ""),
        ("bKnockPromptActive", t_bool, "false"),
        ("KnockRequestActor", t_actor, ""),
        ("KnockRequestSeq", t_int, "0"),
        ("ActivePromptId", t_int, "0"),
        ("ActiveToastId", t_int, "0"),
        ("ToastTimer", t_float, "0.0"),
        # Live settings & FPS
        ("MouseSensitivity", t_float, "1.0"),
        ("FieldOfView", t_float, f"{fov_default:.1f}"),
        ("bInvertY", t_bool, "false"),
        ("bIsPaused", t_bool, "false"),
        ("bShowFPS", t_bool, "false"),
        ("bRetro540p", t_bool, "true"),
        ("bPrevRetro540p", t_bool, "true"),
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
        # UE 5.9 Game Feel ("Juice"): Footstep Stride + Tactile Camera Impulse + Dynamic Tension FOV
        ("FootstepDistAccum", t_float, "95.0"),
        ("FootstepToggle", t_bool, "false"),
        ("CamImpulsePitch", t_float, "0.0"),
        ("CamImpulseRoll", t_float, "0.0"),
        ("AppliedImpulsePitch", t_float, "0.0"),
        ("CurrentDynamicFOV", t_float, f"{fov_default:.1f}"),
        # Sounds (all authentic Flow Music WAVs!)
        ("FlashlightClickSound", t_sound, ""),
        ("BatteryDepletedSound", t_sound, ""),
        ("SignCheckSound", t_sound, ""),
        ("RedPenSound", t_sound, ""),
        ("ArcJoltSound", t_sound, ""),
        ("RuleViolationSound", t_sound, ""),
        ("HorrorImpactSound", t_sound, ""),
        ("OperaShriekSound", t_sound, ""),
        ("PaperFlipSound", t_sound, ""),
        ("WardrobeToggleSound", t_sound, ""),
        ("DoorThudSound", t_sound, ""),
        ("StompSound", t_sound, ""),
        ("WalkieSquelchSound", t_sound, ""),
        ("FootstepConcreteSound", t_sound, ""),
        ("FootstepDampSound", t_sound, ""),
    ]
    for vn, vt, vd in member_defs:
        ed.add_member_variable(vn, vt, vd)
    bel.compile_blueprint(pawn_bp)

    cdo = unreal.get_default_object(pawn_bp.generated_class())
    for prop_n, aud_k in (
        ("FlashlightClickSound", "SFX_Flashlight_Click"),
        ("BatteryDepletedSound", "SFX_Battery_Depleted"),
        ("SignCheckSound", "SFX_Sign_Check"),
        ("RedPenSound", "SFX_RedPen_Scratch"),
        ("ArcJoltSound", "SFX_Meter_ArcJolt"),
        ("RuleViolationSound", "SFX_Rule_Violation"),
        ("HorrorImpactSound", "SFX_Horror_SubImpact"),
        ("OperaShriekSound", "SFX_Opera_Shriek"),
        ("PaperFlipSound", "SFX_Paper_Flip"),
        ("WardrobeToggleSound", "SFX_Wardrobe_Toggle"),
        ("DoorThudSound", "SFX_Door_Thud"),
        ("StompSound", "SFX_Footstep_Stomp"),
        ("WalkieSquelchSound", "SFX_Walkie_Squelch"),
        ("FootstepConcreteSound", "SFX_Footstep_Concrete"),
        ("FootstepDampSound", "SFX_Footstep_Damp"),
    ):
        if audio_map.get(aud_k) is not None:
            ctx.safe_set_prop(cdo, prop_n, audio_map[aud_k])

    # Declare Custom Events first & compile once so internal self-calls resolve cleanly!
    ce_names = (
        "ApplySettingsFromGI",
        "SetFlashlightVisual",
        "TriggerDeath",
        "HandleMeterVerified",
        "SkipTutorial",
        "CompleteTutorialGraduation",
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

    # --- CE 3: TriggerDeath (locks player, turns off flashlight, plays horror stings, shows exact DeathCauseId card!) ---
    p_d = bel.find_then_pin(ce["TriggerDeath"])
    for vn, vv in (
        ("bRuleFailed", "true"),
        ("bInspectingMeter", "false"),
        ("bInspectingNote", "false"),
        ("bShowRules", "false"),
        ("bInWardrobe", "false"),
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
    p_d = _play2d(ed, bel, p_d, "HorrorImpactSound", "1.0", "0.86", "DeathImp", ctx)
    _play2d(ed, bel, p_d, "OperaShriekSound", "0.92", "1.0", "DeathShr", ctx)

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

    # Branch: MC == 1 -> fire CH-04 Call 2 (first_meter) + SaveProgress1
    n_b1 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_slin), bel.find_execute_pin(n_b1), "HMV.Br1")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", mc_now, "1", "HMV.Eq1", ctx), bel.find_condition_pin(n_b1), "HMV.C1")
    n_w2 = ed.add_set_member_variable_node("WalkieStage")
    n_wt2 = ed.add_set_member_variable_node("WalkieActiveTimer")
    ctx._bp_wire(bel.find_then_pin(n_b1), bel.find_execute_pin(n_w2), "HMV.W2")
    ctx._bp_set_pin(n_w2, "WalkieStage", "2")
    ctx._bp_wire(bel.find_then_pin(n_w2), bel.find_execute_pin(n_wt2), "HMV.WT2")
    ctx._bp_set_pin(n_wt2, "WalkieActiveTimer", "20.0")
    p_w2s = _play2d(ed, bel, bel.find_then_pin(n_wt2), "WalkieSquelchSound", "0.85", "1.0", "HMV.W2S", ctx)
    t_g1, _f_g1, as_g1 = build_game_framework._wire_cast_gi(eg, ed, bel, gi_cls_path, p_w2s, "HMV.GI1", ctx)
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

    # Branch: MC == 3 -> trigger Blackout Knock Event (if !bBlackoutDone) + SaveProgress3
    n_b3 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_b2), bel.find_execute_pin(n_b3), "HMV.Br3")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", mc_now, "3", "HMV.Eq3", ctx), bel.find_condition_pin(n_b3), "HMV.C3")
    n_stbo = ed.add_set_member_variable_node("bTriggerBlackout")
    ctx._bp_wire(bel.find_then_pin(n_b3), bel.find_execute_pin(n_stbo), "HMV.TrigBO")
    ctx._bp_set_pin(n_stbo, "bTriggerBlackout", "true")
    t_g3, _f_g3, as_g3 = build_game_framework._wire_cast_gi(eg, ed, bel, gi_cls_path, bel.find_then_pin(n_stbo), "HMV.GI3", ctx)
    n_sp3 = ed.add_call_function_node(f"{gi_cls_path}.SaveProgress3")
    ctx._bp_wire(t_g3, bel.find_execute_pin(n_sp3), "HMV.SP3")
    ctx._bp_wire(as_g3, bel.find_self_pin(n_sp3), "HMV.SP3S")

    # Branch: MC >= 4 -> 1F Patrol Complete! ("1F 巡楼完毕 · 磁带已封存") + GI.Record1FClear
    n_b4 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_b3), bel.find_execute_pin(n_b4), "HMV.Br4")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_IntInt", mc_now, "4", "HMV.GE4", ctx), bel.find_condition_pin(n_b4), "HMV.C4")
    n_scomp = ed.add_set_member_variable_node("bPatrolComplete")
    ctx._bp_wire(bel.find_then_pin(n_b4), bel.find_execute_pin(n_scomp), "HMV.Comp")
    ctx._bp_set_pin(n_scomp, "bPatrolComplete", "true")
    p_c4 = _play2d(ed, bel, bel.find_then_pin(n_scomp), "SignCheckSound", "1.0", "1.08", "HMV.C4S", ctx)
    t_g4, _f_g4, as_g4 = build_game_framework._wire_cast_gi(eg, ed, bel, gi_cls_path, p_c4, "HMV.GI4", ctx)
    n_rc4 = ed.add_call_function_node(f"{gi_cls_path}.Record1FClear")
    ctx._bp_wire(t_g4, bel.find_execute_pin(n_rc4), "HMV.RecClr")
    ctx._bp_wire(as_g4, bel.find_self_pin(n_rc4), "HMV.RecClrS")

    # --- CE 4b: SkipTutorial (player pressed [K] or clicked Pause -> 跳过教程) ---
    n_bsk = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(ce["SkipTutorial"]), bel.find_execute_pin(n_bsk), "SkT.Br")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bTutorialActive")), bel.find_condition_pin(n_bsk), "SkT.C")
    p_sk = bel.find_then_pin(n_bsk)
    for vn, vv in (
        ("bTutorialActive", "false"),
        ("TutorialStep", "0"),
        ("TutorialBannerTimer", "0.0"),
        ("bTutorialStep4RedActive", "false"),
        ("bTutorialStep5GhostActive", "false"),
        ("bRedLampActive", "false"),
        ("RedLampStage", "0"),
        ("bStompResolvedRedLamp", "true"),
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

    # --- CE 4c: CompleteTutorialGraduation (Step 5 completed -> persist TutorialCompleted & continue seamlessly!) ---
    p_gr = bel.find_then_pin(ce["CompleteTutorialGraduation"])
    for vn, vv in (
        ("bTutorialActive", "false"),
        ("TutorialStep", "6"),
        ("TutorialBannerTimer", "5.5"),
        ("bTutorialStep4RedActive", "false"),
        ("bTutorialStep5GhostActive", "false"),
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
        ctx._bp_wire(bel.find_then_pin(n_bw), bel.find_execute_pin(n_srid), f"{cname}.SRid")
        ctx._bp_wire(rid, bel.find_input_pin(n_srid, "WalkieReplyId"), f"{cname}.RidV")
        ctx._bp_wire(bel.find_then_pin(n_srid), bel.find_execute_pin(n_srtm), f"{cname}.SRTm")
        ctx._bp_set_pin(n_srtm, "WalkieReplyTimer", "5.8")
        ctx._bp_wire(bel.find_then_pin(n_srtm), bel.find_execute_pin(n_sw0), f"{cname}.SW0")
        ctx._bp_set_pin(n_sw0, "WalkieStage", "0")
        ctx._bp_wire(bel.find_then_pin(n_sw0), bel.find_execute_pin(n_swa0), f"{cname}.SWA0")
        ctx._bp_set_pin(n_swa0, "WalkieActiveTimer", "0.0")
        _play2d(ed, bel, bel.find_then_pin(n_swa0), "WalkieSquelchSound", "0.82", "1.04", f"{cname}.Snd", ctx)

    # --- EventGraph 0: ReceiveBeginPlay -> ApplySettingsFromGI + GI.ApplyRetro540p + check GI.bStartInTutorialMode ---
    n_bp = bel.create_entry_point(eg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, 0))
    p_bp = _call_self("ApplySettingsFromGI", bel.find_then_pin(n_bp), "PBP")
    t_gbp, _f_gbp, as_gbp = build_game_framework._wire_cast_gi(eg, ed, bel, gi_cls_path, p_bp, "PBP.GI", ctx)
    n_ar_bp = ed.add_call_function_node(f"{gi_cls_path}.ApplyRetro540p")
    ctx._bp_wire(t_gbp, bel.find_execute_pin(n_ar_bp), "PBP.ApplyRetro")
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

    # Helper for alive check: !(bRuleFailed || bPatrolComplete)
    def _alive_cond(tag: str) -> Any:
        o = _math2(
            ed, bel, "BooleanOR",
            bel.find_result_pin(ed.add_get_member_variable_node("bRuleFailed")),
            bel.find_result_pin(ed.add_get_member_variable_node("bPatrolComplete")),
            f"{tag}.End", ctx,
        )
        return _not_b(ed, bel, o, f"{tag}.Alive", ctx)

    # --- Input 1: [F] Flashlight Toggle (inside wardrobe -> instant Breach Death!) ---
    n_kf = bel.create_entry_point(eg, "entry Key|F", unreal.Vector2D(0, 0))
    n_bf_al = ed.add_branch_node()
    ctx._bp_wire(bel.find_output_pin(n_kf, "Pressed"), bel.find_execute_pin(n_bf_al), "F.AliveBr")
    ctx._bp_wire(_alive_cond("F"), bel.find_condition_pin(n_bf_al), "F.AliveC")
    n_bf_wd = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bf_al), bel.find_execute_pin(n_bf_wd), "F.WdBr")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bInWardrobe")), bel.find_condition_pin(n_bf_wd), "F.WdC")
    # Inside wardrobe -> Tutorial Safety Shield (Toast 25) vs lethal DeathCauseId = 4!
    n_bf_wtut = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bf_wd), bel.find_execute_pin(n_bf_wtut), "F.WdTutBr")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bTutorialActive")), bel.find_condition_pin(n_bf_wtut), "F.WdTutC")
    p_fwt = _play2d(ed, bel, bel.find_then_pin(n_bf_wtut), "RuleViolationSound", "0.90", "1.0", "F.WdTutS", ctx)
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
    ctx._bp_wire(_alive_cond("Tab"), bel.find_condition_pin(n_btab), "Tab.Al")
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
    # If Dead or Patrol Complete -> [E] cleanly restarts L_1F_PTDemo!
    n_reopen = ed.add_call_function_node("/Script/Engine.GameplayStatics.OpenLevel")
    ctx._bp_wire(bel.find_else_pin(n_be_al), bel.find_execute_pin(n_reopen), "E.Retry")
    ctx._bp_set_pin(n_reopen, "LevelName", "L_1F_PTDemo")
    ctx._bp_set_pin(n_reopen, "bAbsolute", "true")

    # E-Branch 1: bInspectingNote -> close note & fire Call 3 (note_1) once!
    n_be_nt = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_be_al), bel.find_execute_pin(n_be_nt), "E.NtBr")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bInspectingNote")), bel.find_condition_pin(n_be_nt), "E.NtC")
    n_snt0 = ed.add_set_member_variable_node("bInspectingNote")
    ctx._bp_wire(bel.find_then_pin(n_be_nt), bel.find_execute_pin(n_snt0), "E.ClsNt")
    ctx._bp_set_pin(n_snt0, "bInspectingNote", "false")
    p_ntf = _play2d(ed, bel, bel.find_then_pin(n_snt0), "PaperFlipSound", "0.78", "0.94", "E.NtFlip", ctx)
    n_bnw = ed.add_branch_node()
    ctx._bp_wire(p_ntf, bel.find_execute_pin(n_bnw), "E.NWBr")
    ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bNoteWalkieDone")), "E.NotNW", ctx), bel.find_condition_pin(n_bnw), "E.NWC")
    n_snwd = ed.add_set_member_variable_node("bNoteWalkieDone")
    n_sw3 = ed.add_set_member_variable_node("WalkieStage")
    n_swt3 = ed.add_set_member_variable_node("WalkieActiveTimer")
    ctx._bp_wire(bel.find_then_pin(n_bnw), bel.find_execute_pin(n_snwd), "E.NWD")
    ctx._bp_set_pin(n_snwd, "bNoteWalkieDone", "true")
    ctx._bp_wire(bel.find_then_pin(n_snwd), bel.find_execute_pin(n_sw3), "E.W3")
    ctx._bp_set_pin(n_sw3, "WalkieStage", "3")
    ctx._bp_wire(bel.find_then_pin(n_sw3), bel.find_execute_pin(n_swt3), "E.WT3")
    ctx._bp_set_pin(n_swt3, "WalkieActiveTimer", "20.0")
    _play2d(ed, bel, bel.find_then_pin(n_swt3), "WalkieSquelchSound", "0.85", "1.0", "E.W3S", ctx)

    # E-Branch 2: bInWardrobe -> exit wardrobe cleanly!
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
    _play2d(ed, bel, bel.find_then_pin(n_tp_ex), "WardrobeToggleSound", "0.88", "0.96", "E.WdSnd", ctx)

    # E-Branch 3: bInspectingMeter -> [E] = 正常表 · 签字核销! (Anomaly -> Rule 2 Death!)
    n_be_mt = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_be_wd), bel.find_execute_pin(n_be_mt), "E.MtBr")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bInspectingMeter")), bel.find_condition_pin(n_be_mt), "E.MtC")
    n_be_abn = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_be_mt), bel.find_execute_pin(n_be_abn), "E.AbnBr")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("CurrentMeterIsAnomaly")), bel.find_condition_pin(n_be_abn), "E.AbnC")
    # Signed an Anomaly -> Tutorial Safety Shield (spark + Toast 21) vs Normal Instant Rule 2 Death!
    n_be_atut = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_be_abn), bel.find_execute_pin(n_be_atut), "E.AbnTutBr")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bTutorialActive")), bel.find_condition_pin(n_be_atut), "E.AbnTutC")
    # Tutorial Safety Shield: non-lethal spark + camera jolt + Toast 21 ("教学保护：异常表必须按 [Q] 拒签！")
    p_ts = bel.find_then_pin(n_be_atut)
    for vn, vv in (("ArcFlashTimer", "0.65"), ("CamImpulsePitch", "-4.2"), ("CamImpulseRoll", "3.8")):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_ts, bel.find_execute_pin(ns), f"E.TutSh.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_ts = bel.find_then_pin(ns)
    p_ts = _play2d(ed, bel, p_ts, "ArcJoltSound", "0.90", "1.06", "E.TutArcS", ctx)
    p_ts = _play2d(ed, bel, p_ts, "RuleViolationSound", "0.85", "1.0", "E.TutRVS", ctx)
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
    ctx._bp_wire(bel.find_else_pin(n_be_mt), bel.find_execute_pin(n_bnt), "E.WldBr")
    ctx._bp_wire(bel.find_result_pin(n_gnt), bel.find_input_pin(n_vnt, "Object"), "E.WldV")
    ctx._bp_wire(bel.find_result_pin(n_vnt), bel.find_condition_pin(n_bnt), "E.WldC")
    n_sra = ed.add_set_member_variable_node("InteractRequestActor")
    n_srs = ed.add_set_member_variable_node("InteractRequestSeq")
    ctx._bp_wire(bel.find_then_pin(n_bnt), bel.find_execute_pin(n_sra), "E.SetRA")
    ctx._bp_wire(bel.find_result_pin(n_gnt), bel.find_input_pin(n_sra, "InteractRequestActor"), "E.RAV")
    ctx._bp_wire(bel.find_then_pin(n_sra), bel.find_execute_pin(n_srs), "E.SetRS")
    ctx._bp_wire(_math2(ed, bel, "Add_IntInt", bel.find_result_pin(ed.add_get_member_variable_node("InteractRequestSeq")), "1", "E.AddRS", ctx), bel.find_input_pin(n_srs, "InteractRequestSeq"), "E.RSV")

    # --- Input 5: [Q] Flag Anomaly / Reject Signature inside Meter Close-Up ---
    n_kq = bel.create_entry_point(eg, "entry Key|Q", unreal.Vector2D(0, 0))
    n_bq_cond = _math2(ed, bel, "BooleanAND", _alive_cond("Q"), bel.find_result_pin(ed.add_get_member_variable_node("bInspectingMeter")), "Q.Cond", ctx)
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
    t_gq, f_gq, as_gq = build_game_framework._wire_cast_gi(eg, ed, bel, gi_cls_path, bel.find_then_pin(n_qpen), "Q.GI", ctx)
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
    ctx._bp_wire_all([bel.find_then_pin(n_u102), bel.find_then_pin(n_u104), f_gq], bel.find_execute_pin(n_qt2), "Q.T2")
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

    # --- Input 7: [SpaceBar] Dual Original Function (Wardrobe: Hold Breath | Corridor: Stomp Foot!) ---
    n_ksp = bel.create_entry_point(eg, "entry Key|SpaceBar", unreal.Vector2D(0, 0))
    n_bsp_al = ed.add_branch_node()
    ctx._bp_wire(bel.find_output_pin(n_ksp, "Pressed"), bel.find_execute_pin(n_bsp_al), "Sp.AlBr")
    ctx._bp_wire(_alive_cond("Sp"), bel.find_condition_pin(n_bsp_al), "Sp.AlC")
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
    p_stmp = _play2d(ed, bel, bel.find_then_pin(n_st_cr), "StompSound", "0.95", "1.0", "Sp.StmpS", ctx)
    n_brl2 = ed.add_branch_node()
    ctx._bp_wire(p_stmp, bel.find_execute_pin(n_brl2), "Sp.BrRL2")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", bel.find_result_pin(ed.add_get_member_variable_node("RedLampStage")), "2", "Sp.Eq2", ctx), bel.find_condition_pin(n_brl2), "Sp.CRL2")
    p_rlc = bel.find_then_pin(n_brl2)
    for vn, vv in (("RedLampStage", "0"), ("bRedLampActive", "false"), ("bRedLampDone", "true"), ("bStompResolvedRedLamp", "true"), ("bTutorialStompedAfterRed", "true")):
        ns = ed.add_set_member_variable_node(vn)
        ctx._bp_wire(p_rlc, bel.find_execute_pin(ns), f"Sp.{vn}")
        ctx._bp_set_pin(ns, vn, vv)
        p_rlc = bel.find_then_pin(ns)
    _set_toast_on_pawn(ed, bel, p_rlc, None, None, "4", "4.8", "Sp.T4", ctx)
    # Released -> stop holding breath
    n_shb_rel = ed.add_set_member_variable_node("bHoldingBreath")
    ctx._bp_wire(bel.find_output_pin(n_ksp, "Released"), bel.find_execute_pin(n_shb_rel), "Sp.Rel")
    ctx._bp_set_pin(n_shb_rel, "bHoldingBreath", "false")

    # --- Input 8: [1 / 2 / 3] CH-04 Non-Blocking Walkie-Talkie Choices ---
    for key_id, ev_n in (("entry Key|One", "TriggerWalkieReply1"), ("entry Key|Two", "TriggerWalkieReply2"), ("entry Key|Three", "TriggerWalkieReply3")):
        kn = bel.create_entry_point(eg, key_id, unreal.Vector2D(0, 0))
        _call_self(ev_n, bel.find_output_pin(kn, "Pressed"), key_id)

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
    cur_t = [bel.find_then_pin(n_tick)]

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

    # 10b) StartWalkieTimer -> fire Director He Call 1 (start) cleanly 3.5s after entering 1F!
    n_bsw = ed.add_branch_node()
    ctx._bp_wire_all(cur_t, bel.find_execute_pin(n_bsw), "Tk.SWBr")
    ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bStartWalkieFired")), "Tk.NotSW", ctx), bel.find_condition_pin(n_bsw), "Tk.SWC")
    n_sswt = ed.add_set_member_variable_node("StartWalkieTimer")
    ctx._bp_wire(bel.find_then_pin(n_bsw), bel.find_execute_pin(n_sswt), "Tk.SWT")
    ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("StartWalkieTimer")), dt_p, "Tk.SWSub", ctx), bel.find_input_pin(n_sswt, "StartWalkieTimer"), "Tk.SWTV")
    n_bsw2 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sswt), bel.find_execute_pin(n_bsw2), "Tk.SW2")
    ctx._bp_wire(_math2(ed, bel, "LessEqual_DoubleDouble", bel.find_output_pin(n_sswt, "Output_Get"), "0.0", "Tk.SWLE", ctx), bel.find_condition_pin(n_bsw2), "Tk.SW2C")
    n_sf1 = ed.add_set_member_variable_node("bStartWalkieFired")
    n_sw1 = ed.add_set_member_variable_node("WalkieStage")
    n_swa1 = ed.add_set_member_variable_node("WalkieActiveTimer")
    ctx._bp_wire(bel.find_then_pin(n_bsw2), bel.find_execute_pin(n_sf1), "Tk.SWF1")
    ctx._bp_set_pin(n_sf1, "bStartWalkieFired", "true")
    ctx._bp_wire(bel.find_then_pin(n_sf1), bel.find_execute_pin(n_sw1), "Tk.SW1")
    ctx._bp_set_pin(n_sw1, "WalkieStage", "1")
    ctx._bp_wire(bel.find_then_pin(n_sw1), bel.find_execute_pin(n_swa1), "Tk.SWA1")
    ctx._bp_set_pin(n_swa1, "WalkieActiveTimer", "22.0")
    p_sws = _play2d(ed, bel, bel.find_then_pin(n_swa1), "WalkieSquelchSound", "0.86", "1.0", "Tk.SWS", ctx)
    cur_t = [bel.find_else_pin(n_bsw), bel.find_else_pin(n_bsw2), p_sws]

    # 10c) Decay WalkieActiveTimer & WalkieReplyTimer cleanly
    for t_var, clr_var, ctag in (("WalkieActiveTimer", "WalkieStage", "WAct"), ("WalkieReplyTimer", "WalkieReplyId", "WRep")):
        ng = ed.add_get_member_variable_node(t_var)
        nb1 = ed.add_branch_node()
        ctx._bp_wire_all(cur_t, bel.find_execute_pin(nb1), f"Tk.{ctag}1")
        ctx._bp_wire(_math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(ng), "0.0", f"Tk.{ctag}GT", ctx), bel.find_condition_pin(nb1), f"Tk.{ctag}1C")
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

    # 10d) Decay ArcFlashTimer, StompPulseTimer, HeartRatePulse
    for tvar, rate, hi, dtag in (("ArcFlashTimer", "1.0", "5.0", "AF"), ("StompPulseTimer", "1.0", "1.0", "Stp"), ("HeartRatePulse", "0.24", "1.0", "HR")):
        ng = ed.add_get_member_variable_node(tvar)
        ns = ed.add_set_member_variable_node(tvar)
        ctx._bp_wire_all(cur_t, bel.find_execute_pin(ns), f"Tk.{dtag}")
        sub_v = _math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ng), _math2(ed, bel, "Multiply_DoubleDouble", dt_p, rate, f"Tk.{dtag}Dt", ctx), f"Tk.{dtag}Sub", ctx)
        ctx._bp_wire(_clamp_f(ed, bel, sub_v, "0.0", hi, f"Tk.{dtag}Clp", ctx), bel.find_input_pin(ns, tvar), f"Tk.{dtag}V")
        cur_t = [bel.find_then_pin(ns)]

    # 10e) Real Stamina + Exhaustion Hysteresis + Movement Speed Lock (Zero Stutter!)
    n_gvel = ed.add_call_function_node("/Script/Engine.Actor.GetVelocity")
    n_vsz = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.VSize")
    ctx._bp_wire(bel.find_result_pin(n_gvel), bel.find_input_pin(n_vsz, "A"), "Tk.Vel")
    spd_p = bel.find_result_pin(n_vsz)

    # Movement locked when in wardrobe / inspecting meter / reading note / dead / complete
    l1 = _math2(ed, bel, "BooleanOR", bel.find_result_pin(ed.add_get_member_variable_node("bInWardrobe")), bel.find_result_pin(ed.add_get_member_variable_node("bInspectingMeter")), "Tk.L1", ctx)
    l2 = _math2(ed, bel, "BooleanOR", l1, bel.find_result_pin(ed.add_get_member_variable_node("bInspectingNote")), "Tk.L2", ctx)
    locked_p = _math2(ed, bel, "BooleanOR", l2, _not_b(ed, bel, _alive_cond("TkL"), "Tk.L3", ctx), "Tk.L4", ctx)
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

    # 10f) Wardrobe Breath Drain / Regen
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

    # 10g) Breathing + Walking Head-Bob + Stomp Thump + FP Hands Sway
    t_sec = bel.find_result_pin(ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.GetGameTimeInSeconds"))
    mv_ratio = _clamp_f(ed, bel, _math2(ed, bel, "Divide_DoubleDouble", spd_p, "172.0", "Tk.MvDiv", ctx), "0.0", "1.6", "Tk.MvClp", ctx)
    n_sin_b = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_sec, "2.1", "Tk.TB", ctx), bel.find_input_pin(n_sin_b, "A"), "Tk.SinB")
    br_z = _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_sin_b), "0.68", "Tk.BrZ", ctx)
    n_sin_w = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_sec, "9.2", "Tk.TW", ctx), bel.find_input_pin(n_sin_w, "A"), "Tk.SinW")
    wk_z = _math2(ed, bel, "Multiply_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_sin_w), mv_ratio, "Tk.WkM", ctx), "2.1", "Tk.WkZ", ctx)
    stomp_z = _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("StompPulseTimer")), "-26.0", "Tk.StpZ", ctx)
    cam_z = _math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Add_DoubleDouble", br_z, wk_z, "Tk.BW", ctx), stomp_z, "Tk.CamZ", ctx)
    n_cvec = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeVector")
    ctx._bp_set_pin(n_cvec, "X", "0.0")
    ctx._bp_set_pin(n_cvec, "Y", "0.0")
    ctx._bp_wire(cam_z, bel.find_input_pin(n_cvec, "Z"), "Tk.CVecZ")
    n_scam = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_SetRelativeLocation")
    ctx._bp_wire_all(cur_t, bel.find_execute_pin(n_scam), "Tk.CamBob")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PT_Camera")), bel.find_self_pin(n_scam), "Tk.CamS")
    ctx._bp_wire(bel.find_result_pin(n_cvec), bel.find_input_pin(n_scam, "NewLocation"), "Tk.CamL")
    ctx._bp_set_pin(n_scam, "bSweep", "false")
    ctx._bp_set_pin(n_scam, "bTeleport", "true")
    after_bob = bel.find_then_pin(n_scam)

    if char_meshes.get("SM_FP_Hands_Flashlight") is not None:
        n_cos_s = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Cos")
        ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_sec, "4.6", "Tk.TSw", ctx), bel.find_input_pin(n_cos_s, "A"), "Tk.CosSw")
        sw_y = _math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_cos_s), mv_ratio, "Tk.SwM", ctx), "1.05", "Tk.SwY1", ctx), f"{fp_offset[1]:.3f}", "Tk.SwY", ctx)
        sw_z = _math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", cam_z, "0.42", "Tk.SwZ1", ctx), f"{fp_offset[2]:.3f}", "Tk.SwZ", ctx)
        n_fpv = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeVector")
        ctx._bp_set_pin(n_fpv, "X", f"{fp_offset[0]:.3f}")
        ctx._bp_wire(sw_y, bel.find_input_pin(n_fpv, "Y"), "Tk.FPVY")
        ctx._bp_wire(sw_z, bel.find_input_pin(n_fpv, "Z"), "Tk.FPVZ")
        n_sfpm = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_SetRelativeLocation")
        ctx._bp_wire(after_bob, bel.find_execute_pin(n_sfpm), "Tk.FPSway")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PT_FPHandsMesh")), bel.find_self_pin(n_sfpm), "Tk.FPMS")
        ctx._bp_wire(bel.find_result_pin(n_fpv), bel.find_input_pin(n_sfpm, "NewLocation"), "Tk.FPML")
        ctx._bp_set_pin(n_sfpm, "bSweep", "false")
        ctx._bp_set_pin(n_sfpm, "bTeleport", "true")
        after_bob = bel.find_then_pin(n_sfpm)

    # 10h) Flashlight Battery Drain + Depletion Toast + Low-Battery Flicker (<15%)
    n_bfl = ed.add_branch_node()
    ctx._bp_wire(after_bob, bel.find_execute_pin(n_bfl), "Tk.BrBat")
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

    n_blow = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bemp), bel.find_execute_pin(n_blow), "Tk.BrLow")
    ctx._bp_wire(_math2(ed, bel, "Less_DoubleDouble", bat_cur, "15.0", "Tk.BLT15", ctx), bel.find_condition_pin(n_blow), "Tk.CLow")
    n_sfk = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_sec, "27.0", "Tk.TFk", ctx), bel.find_input_pin(n_sfk, "A"), "Tk.SinFk")
    fk_int = _math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_sfk), "155.0", "Tk.FkA", ctx), "175.0", "Tk.FkV", ctx)
    n_gsp_f = ed.add_get_member_variable_node("PT_Flashlight")
    n_si_lo = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
    n_si_ok = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
    ctx._bp_wire(bel.find_then_pin(n_blow), bel.find_execute_pin(n_si_lo), "Tk.LoInt")
    ctx._bp_wire(bel.find_result_pin(n_gsp_f), bel.find_self_pin(n_si_lo), "Tk.LoS")
    ctx._bp_wire(fk_int, bel.find_input_pin(n_si_lo, "NewIntensity"), "Tk.LoV")
    ctx._bp_wire(bel.find_else_pin(n_blow), bel.find_execute_pin(n_si_ok), "Tk.OkInt")
    ctx._bp_wire(bel.find_result_pin(n_gsp_f), bel.find_self_pin(n_si_ok), "Tk.OkS")
    ctx._bp_set_pin(n_si_ok, "NewIntensity", "340.0")
    after_bat = [bel.find_else_pin(n_bfl), p_eo, bel.find_then_pin(n_si_lo), bel.find_then_pin(n_si_ok)]

    # 10i) Dynamic Heartbeat Audio (driven by GhostDistance from BP_LinSuqiuAI + HeartRatePulse!)
    gd_p = bel.find_result_pin(ed.add_get_member_variable_node("GhostDistance"))
    prox_raw = _math2(ed, bel, "Divide_DoubleDouble", _math2(ed, bel, "Subtract_DoubleDouble", "900.0", gd_p, "Tk.GDSub", ctx), "760.0", "Tk.GDDiv", ctx)
    prox_p = _clamp_f(ed, bel, prox_raw, "0.0", "0.95", "Tk.GDClp", ctx)
    ten_p = _math2(ed, bel, "FMax", bel.find_result_pin(ed.add_get_member_variable_node("HeartRatePulse")), prox_p, "Tk.Ten", ctx)
    n_ghba = ed.add_get_member_variable_node("PT_HeartbeatAudio")
    n_hbv = ed.add_call_function_node("/Script/Engine.AudioComponent.SetVolumeMultiplier")
    n_hbp = ed.add_call_function_node("/Script/Engine.AudioComponent.SetPitchMultiplier")
    ctx._bp_wire_all(after_bat, bel.find_execute_pin(n_hbv), "Tk.HBV")
    ctx._bp_wire(bel.find_result_pin(n_ghba), bel.find_self_pin(n_hbv), "Tk.HBVS")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", ten_p, "0.82", "Tk.Vol", ctx), bel.find_input_pin(n_hbv, "NewVolumeMultiplier"), "Tk.VolV")
    ctx._bp_wire(bel.find_then_pin(n_hbv), bel.find_execute_pin(n_hbp), "Tk.HBP")
    ctx._bp_wire(bel.find_result_pin(n_ghba), bel.find_self_pin(n_hbp), "Tk.HBPS")
    ctx._bp_wire(_math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", ten_p, "0.40", "Tk.PM", ctx), "0.90", "Tk.Pit", ctx), bel.find_input_pin(n_hbp, "NewPitchMultiplier"), "Tk.PitV")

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

    # 10j2) Synced Footstep Stride Audio (~155cm walk / ~185cm sprint, 0.92-1.08 pitch, alternating Concrete/Damp!)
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
    n_fs_tog = ed.add_set_member_variable_node("FootstepToggle")
    ctx._bp_wire(bel.find_then_pin(n_bfs_hit), bel.find_execute_pin(n_fs_sub), "Fs.Sub")
    ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", bel.find_output_pin(n_fs_acc, "Output_Get"), bel.find_result_pin(n_strd), "Fs.SubV", ctx), bel.find_input_pin(n_fs_sub, "FootstepDistAccum"), "Fs.SubIn")
    ctx._bp_wire(bel.find_then_pin(n_fs_sub), bel.find_execute_pin(n_fs_tog), "Fs.Tog")
    ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("FootstepToggle")), "Fs.NotT", ctx), bel.find_input_pin(n_fs_tog, "FootstepToggle"), "Fs.TogV")
    n_fvol = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_fvol, "A", "0.66")
    ctx._bp_set_pin(n_fvol, "B", "0.42")
    ctx._bp_wire(can_sprint_p, bel.find_input_pin(n_fvol, "bPickA"), "Fs.VolP")
    n_fpit = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.RandomFloatInRange")
    ctx._bp_set_pin(n_fpit, "Min", "0.92")
    ctx._bp_set_pin(n_fpit, "Max", "1.08")
    n_bfs_t = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_fs_tog), bel.find_execute_pin(n_bfs_t), "Fs.BrT")
    ctx._bp_wire(bel.find_output_pin(n_fs_tog, "Output_Get"), bel.find_condition_pin(n_bfs_t), "Fs.CT")
    n_pl_fc = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
    n_pl_fd = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
    for br_in, pl_n, svar, ftag in (
        (bel.find_then_pin(n_bfs_t), n_pl_fc, "FootstepConcreteSound", "FsC"),
        (bel.find_else_pin(n_bfs_t), n_pl_fd, "FootstepDampSound", "FsD"),
    ):
        ctx._bp_wire(br_in, bel.find_execute_pin(pl_n), f"{ftag}.Pl")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(svar)), bel.find_input_pin(pl_n, "Sound"), f"{ftag}.Snd")
        ctx._bp_wire(bel.find_result_pin(n_fvol), bel.find_input_pin(pl_n, "VolumeMultiplier"), f"{ftag}.Vol")
        ctx._bp_wire(bel.find_result_pin(n_fpit), bel.find_input_pin(pl_n, "PitchMultiplier"), f"{ftag}.Pit")
    after_fs = [bel.find_then_pin(n_fs_rst), bel.find_else_pin(n_bfs_hit), bel.find_then_pin(n_pl_fc), bel.find_then_pin(n_pl_fd)]

    # 10j3) Dynamic Horror Tension FOV Breathing / Narrowing (-2.5 deg in Red-Lamp / Lin Suqiu Pursuit + smooth return!)
    base_fov_p = bel.find_result_pin(ed.add_get_member_variable_node("FieldOfView"))
    tense1 = _math2(ed, bel, "BooleanOR", bel.find_result_pin(ed.add_get_member_variable_node("bRedLampActive")), bel.find_result_pin(ed.add_get_member_variable_node("bOperaActive")), "Fov.T1", ctx)
    tense2 = _math2(ed, bel, "BooleanOR", tense1, _math2(ed, bel, "Less_DoubleDouble", gd_p, "650.0", "Fov.GD650", ctx), "Fov.T2", ctx)
    is_tense = _math2(ed, bel, "BooleanOR", tense2, _math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("HeartRatePulse")), "0.45", "Fov.HR45", ctx), "Fov.Tense", ctx)
    n_sin_fv = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_sec, "3.8", "Fov.TS", ctx), bel.find_input_pin(n_sin_fv, "A"), "Fov.Sin")
    tense_fov = _math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Subtract_DoubleDouble", base_fov_p, "2.5", "Fov.Sub25", ctx), _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_sin_fv), "0.42", "Fov.Bth", ctx), "Fov.TFov", ctx)
    n_spr_fov = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_wire(_math2(ed, bel, "Add_DoubleDouble", base_fov_p, "1.8", "Fov.SprA", ctx), bel.find_input_pin(n_spr_fov, "A"), "Fov.SprInA")
    ctx._bp_wire(base_fov_p, bel.find_input_pin(n_spr_fov, "B"), "Fov.SprInB")
    ctx._bp_wire(draining_st_p, bel.find_input_pin(n_spr_fov, "bPickA"), "Fov.SprP")
    n_tgt_fov = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_wire(tense_fov, bel.find_input_pin(n_tgt_fov, "A"), "Fov.TgtA")
    ctx._bp_wire(bel.find_result_pin(n_spr_fov), bel.find_input_pin(n_tgt_fov, "B"), "Fov.TgtB")
    ctx._bp_wire(is_tense, bel.find_input_pin(n_tgt_fov, "bPickA"), "Fov.TgtP")
    n_fint = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FInterpTo")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("CurrentDynamicFOV")), bel.find_input_pin(n_fint, "Current"), "Fov.ICur")
    ctx._bp_wire(bel.find_result_pin(n_tgt_fov), bel.find_input_pin(n_fint, "Target"), "Fov.ITgt")
    ctx._bp_wire(dt_p, bel.find_input_pin(n_fint, "DeltaTime"), "Fov.IDt")
    ctx._bp_set_pin(n_fint, "InterpSpeed", "4.5")
    n_sdfov_tk = ed.add_set_member_variable_node("CurrentDynamicFOV")
    n_cam_fov_tk = ed.add_call_function_node("/Script/Engine.CameraComponent.SetFieldOfView")
    ctx._bp_wire_all(after_fs, bel.find_execute_pin(n_sdfov_tk), "Fov.SetD")
    ctx._bp_wire(bel.find_result_pin(n_fint), bel.find_input_pin(n_sdfov_tk, "CurrentDynamicFOV"), "Fov.SetDV")
    ctx._bp_wire(bel.find_then_pin(n_sdfov_tk), bel.find_execute_pin(n_cam_fov_tk), "Fov.Apply")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("PT_Camera")), bel.find_self_pin(n_cam_fov_tk), "Fov.CamS")
    ctx._bp_wire(bel.find_output_pin(n_sdfov_tk, "Output_Get"), bel.find_input_pin(n_cam_fov_tk, "InFieldOfView"), "Fov.CamV")

    # 10k) Live Mouse Look (respects MouseSensitivity, InvertY, frozen when paused/reading/inspecting/ended, clamped inside wardrobe!)
    look_blk1 = _math2(ed, bel, "BooleanOR", bel.find_result_pin(ed.add_get_member_variable_node("bIsPaused")), bel.find_result_pin(ed.add_get_member_variable_node("bInspectingNote")), "Lk.B1", ctx)
    look_blk2 = _math2(ed, bel, "BooleanOR", look_blk1, bel.find_result_pin(ed.add_get_member_variable_node("bInspectingMeter")), "Lk.B2", ctx)
    can_look = _math2(ed, bel, "BooleanAND", _not_b(ed, bel, look_blk2, "Lk.NotB", ctx), _alive_cond("Lk"), "Lk.Can", ctx)
    n_blk = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_cam_fov_tk), bel.find_execute_pin(n_blk), "Tk.LkBr")
    ctx._bp_wire(can_look, bel.find_condition_pin(n_blk), "Tk.LkC")

    n_gpc = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerController")
    ctx._bp_set_pin(n_gpc, "PlayerIndex", "0")
    pc_p = bel.find_result_pin(n_gpc)
    n_md = ed.add_call_function_node("/Script/Engine.PlayerController.GetInputMouseDelta")
    ctx._bp_wire(pc_p, bel.find_self_pin(n_md), "Lk.MD")
    sens_p = bel.find_result_pin(ed.add_get_member_variable_node("MouseSensitivity"))
    dyaw = _math2(ed, bel, "Multiply_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", bel.find_output_pin(n_md, "DeltaX"), "0.65", "Lk.Y1", ctx), sens_p, "Lk.Y2", ctx)
    dpit = _math2(ed, bel, "Multiply_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", bel.find_output_pin(n_md, "DeltaY"), "0.65", "Lk.P1", ctx), sens_p, "Lk.P2", ctx)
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

    # Clamp look angle inside wardrobe peephole (+/-24 deg yaw around ActiveWardrobePeekYaw, +/-18 deg pitch)
    n_bwd_cl = ed.add_branch_node()
    ctx._bp_wire_all([bel.find_then_pin(n_api), bel.find_then_pin(n_apn)], bel.find_execute_pin(n_bwd_cl), "Lk.WdClBr")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bInWardrobe")), bel.find_condition_pin(n_bwd_cl), "Lk.WdClC")
    n_gcr = ed.add_call_function_node("/Script/Engine.Controller.GetControlRotation")
    ctx._bp_wire(pc_p, bel.find_self_pin(n_gcr), "Lk.GCR")
    n_brk = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakRotator")
    ctx._bp_wire(bel.find_result_pin(n_gcr), bel.find_input_pin(n_brk, "InRot"), "Lk.Brk")
    n_npit = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.NormalizeAxis")
    ctx._bp_wire(bel.find_output_pin(n_brk, "Pitch"), bel.find_input_pin(n_npit, "Angle"), "Lk.NPit")
    cpit = _clamp_f(ed, bel, bel.find_result_pin(n_npit), "-18.0", "18.0", "Lk.CPit", ctx)
    pyaw = bel.find_result_pin(ed.add_get_member_variable_node("ActiveWardrobePeekYaw"))
    n_ndy = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.NormalizeAxis")
    ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", bel.find_output_pin(n_brk, "Yaw"), pyaw, "Lk.YDiff", ctx), bel.find_input_pin(n_ndy, "Angle"), "Lk.NYaw")
    cyaw = _math2(ed, bel, "Add_DoubleDouble", pyaw, _clamp_f(ed, bel, bel.find_result_pin(n_ndy), "-24.0", "24.0", "Lk.CYaw", ctx), "Lk.FinalY", ctx)
    n_mrot = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
    ctx._bp_set_pin(n_mrot, "Roll", "0.0")
    ctx._bp_wire(cpit, bel.find_input_pin(n_mrot, "Pitch"), "Lk.MP")
    ctx._bp_wire(cyaw, bel.find_input_pin(n_mrot, "Yaw"), "Lk.MY")
    n_scr = ed.add_call_function_node("/Script/Engine.Controller.SetControlRotation")
    ctx._bp_wire(bel.find_then_pin(n_bwd_cl), bel.find_execute_pin(n_scr), "Lk.SCR")
    ctx._bp_wire(pc_p, bel.find_self_pin(n_scr), "Lk.SCRS")
    ctx._bp_wire(bel.find_result_pin(n_mrot), bel.find_input_pin(n_scr, "NewRotation"), "Lk.SCRV")

    # 10l) Tactile Camera Impulse Spring (Stomp / Door Knock / Meter Arc Shock / Jumpscare pitch+roll punch & clean return!)
    after_look = [bel.find_then_pin(n_scr), bel.find_else_pin(n_bwd_cl), bel.find_else_pin(n_blk)]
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
) -> Any:
    fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(fac, "parent_class", unreal.Actor)
    bp = asset_tools.create_asset("BP_Door_1F", ctx.BP_DEST_DIR, unreal.Blueprint, fac)
    if bp is None:
        return None

    cube_sm = ctx.asset_load("/Engine/BasicShapes/Cube")
    cyl_sm = ctx.asset_load("/Engine/BasicShapes/Cylinder")
    sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
    sphere_comp = None
    if sub_sys is not None:
        handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(bp))
        if handles:
            root_h = handles[0]
            hinge_h, hinge_obj = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SceneComponent, "DoorHinge")
            if hinge_obj is not None:
                ctx.safe_set_prop(hinge_obj, "relative_location", unreal.Vector(0.0, 0.0, 0.0))

            # Door Leaf attached to DoorHinge: 122cm wide (+X), 6cm thick (Y), 234cm tall (+Z), pivots cleanly at X=0!
            _, leaf_c = ctx.add_blueprint_component(sub_sys, bp, hinge_h or root_h, unreal.StaticMeshComponent, "DoorLeafMesh")
            if leaf_c is not None:
                if cube_sm is not None:
                    ctx.safe_set_prop(leaf_c, "static_mesh", cube_sm)
                ctx.safe_set_prop(leaf_c, "relative_location", unreal.Vector(61.0, 0.0, 117.0))
                ctx.safe_set_prop(leaf_c, "relative_scale3d", unreal.Vector(1.22, 0.06, 2.34))
                ctx.safe_set_prop(leaf_c, "cast_shadow", True)
                if mi_lookup.get("MI_Wood_AgedDoor") is not None:
                    leaf_c.set_material(0, mi_lookup["MI_Wood_AgedDoor"])

            # Brass doorknob on BOTH sides of leaf (near latch edge X=106, Z=102)
            for hname, hy in (("HandleFront", 5.5), ("HandleBack", -5.5)):
                _, hc = ctx.add_blueprint_component(sub_sys, bp, hinge_h or root_h, unreal.StaticMeshComponent, hname)
                if hc is not None:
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

            # Interaction TriggerSphere centered on door leaf midpoint
            _, sphere_comp = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SphereComponent, "TriggerSphere")
            if sphere_comp is not None:
                ctx.safe_set_prop(sphere_comp, "relative_location", unreal.Vector(61.0, 0.0, 110.0))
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

    for vn, vt, vd, editable in (
        ("bIsOpen", t_bool, "false", True),
        ("bIsLocked", t_bool, "false", True),
        ("bIsIronDoor", t_bool, "false", True),
        ("OpenDeltaYaw", t_float, "-96.257", True),
        ("CurrentYaw", t_float, "0.0", False),
        ("LastHandledSeq", t_int, "0", False),
        ("PromptId", t_int, "2", True),
        ("DoorCreakSound", t_sound, "", False),
        ("DoorIronLatchSound", t_sound, "", False),
        ("DoorLockedSound", t_sound, "", False),
        ("UnlockPadlockSound", t_sound, "", False),
        ("IronDoorMat", t_mat, "", False),
    ):
        ed.add_member_variable(vn, vt, vd)
        if editable:
            bel.set_blueprint_variable_instance_editable(bp, vn, True)
    bel.compile_blueprint(bp)

    cdo = unreal.get_default_object(bp.generated_class())
    for pn, ak in (
        ("DoorCreakSound", "SFX_Door_Creak"),
        ("DoorIronLatchSound", "SFX_Door_Latch"),
        ("DoorLockedSound", "SFX_Door_LockedIron"),
        ("UnlockPadlockSound", "SFX_Unlock_Padlock"),
    ):
        if audio_map.get(ak) is not None:
            ctx.safe_set_prop(cdo, pn, audio_map[ak])
    if mi_lookup.get("MI_Metal_GreenPaintedRust") is not None:
        ctx.safe_set_prop(cdo, "IronDoorMat", mi_lookup["MI_Metal_GreenPaintedRust"])

    # BeginPlay: apply iron material if bIsIronDoor == True
    n_bp = bel.create_entry_point(eg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, 0))
    n_bir = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bp), bel.find_execute_pin(n_bir), "Door.BrIr")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsIronDoor")), bel.find_condition_pin(n_bir), "Door.CIr")
    n_smat = ed.add_call_function_node("/Script/Engine.PrimitiveComponent.SetMaterial")
    ctx._bp_wire(bel.find_then_pin(n_bir), bel.find_execute_pin(n_smat), "Door.SetMat")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("DoorLeafMesh")), bel.find_self_pin(n_smat), "Door.LeafS")
    ctx._bp_set_pin(n_smat, "ElementIndex", "0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("IronDoorMat")), bel.find_input_pin(n_smat, "Material"), "Door.IrMat")

    if sphere_comp is not None:
        _wire_pawn_overlap_register(
            eg, ed, bel, sphere_comp, pawn_cls_path, 2,
            bel.find_result_pin(ed.add_get_member_variable_node("PromptId")),
            False, "DoorOv", ctx,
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

    # Has Key -> unlock permanently, set PromptId=2, bIsOpen=True, play UnlockPadlockSound + Toast 8!
    n_sulk = ed.add_set_member_variable_node("bIsLocked")
    n_sp2 = ed.add_set_member_variable_node("PromptId")
    n_sop1 = ed.add_set_member_variable_node("bIsOpen")
    ctx._bp_wire(bel.find_then_pin(n_bkey), bel.find_execute_pin(n_sulk), "Door.Ulk")
    ctx._bp_set_pin(n_sulk, "bIsLocked", "false")
    ctx._bp_wire(bel.find_then_pin(n_sulk), bel.find_execute_pin(n_sp2), "Door.P2")
    ctx._bp_set_pin(n_sp2, "PromptId", "2")
    ctx._bp_wire(bel.find_then_pin(n_sp2), bel.find_execute_pin(n_sop1), "Door.Op1")
    ctx._bp_set_pin(n_sop1, "bIsOpen", "true")
    p_ulk = _play2d(ed, bel, bel.find_then_pin(n_sop1), "UnlockPadlockSound", "0.95", "1.0", "Door.UlkS", ctx)
    p_ulk = _set_toast_on_pawn(ed, bel, p_ulk, as_p, pawn_cls_path, "8", "4.4", "Door.T8", ctx)

    # No Key -> play DoorLockedSound + Toast 7 ("需要：物业工具房黄铜钥匙")
    p_lkd = _play2d(ed, bel, bel.find_else_pin(n_bkey), "DoorLockedSound", "0.92", "1.0", "Door.LkS", ctx)
    p_lkd = _set_toast_on_pawn(ed, bel, p_lkd, as_p, pawn_cls_path, "7", "4.4", "Door.T7", ctx)

    # Unlocked door -> toggle bIsOpen + play DoorCreakSound (or IronLatch)
    n_stog = ed.add_set_member_variable_node("bIsOpen")
    ctx._bp_wire(bel.find_else_pin(n_blk), bel.find_execute_pin(n_stog), "Door.Tog")
    ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bIsOpen")), "Door.NotOp", ctx), bel.find_input_pin(n_stog, "bIsOpen"), "Door.TogV")
    n_bsnd = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_stog), bel.find_execute_pin(n_bsnd), "Door.BrSnd")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsIronDoor")), bel.find_condition_pin(n_bsnd), "Door.CSnd")
    p_si = _play2d(ed, bel, bel.find_then_pin(n_bsnd), "DoorIronLatchSound", "0.86", "1.0", "Door.IrS", ctx)
    p_sw = _play2d(ed, bel, bel.find_else_pin(n_bsnd), "DoorCreakSound", "0.86", "1.0", "Door.WdS", ctx)

    # Smooth 90-deg swing FInterpTo every tick!
    after_req = [p_ulk, p_lkd, p_si, p_sw] + no_trig_ps
    n_sel = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("OpenDeltaYaw")), bel.find_input_pin(n_sel, "A"), "Door.TgtA")
    ctx._bp_set_pin(n_sel, "B", "0.0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsOpen")), bel.find_input_pin(n_sel, "bPickA"), "Door.PickA")
    n_fi = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FInterpTo")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("CurrentYaw")), bel.find_input_pin(n_fi, "Current"), "Door.CurY")
    ctx._bp_wire(bel.find_result_pin(n_sel), bel.find_input_pin(n_fi, "Target"), "Door.TgtY")
    ctx._bp_wire(dt_p, bel.find_input_pin(n_fi, "DeltaTime"), "Door.Dt")
    ctx._bp_set_pin(n_fi, "InterpSpeed", "6.2")
    n_scy = ed.add_set_member_variable_node("CurrentYaw")
    ctx._bp_wire_all(after_req, bel.find_execute_pin(n_scy), "Door.SetCY")
    ctx._bp_wire(bel.find_result_pin(n_fi), bel.find_input_pin(n_scy, "CurrentYaw"), "Door.CYV")
    n_mr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
    ctx._bp_set_pin(n_mr, "Roll", "0.0")
    ctx._bp_set_pin(n_mr, "Pitch", "0.0")
    ctx._bp_wire(bel.find_output_pin(n_scy, "Output_Get"), bel.find_input_pin(n_mr, "Yaw"), "Door.MRY")
    n_sr = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_SetRelativeRotation")
    ctx._bp_wire(bel.find_then_pin(n_scy), bel.find_execute_pin(n_sr), "Door.SetRot")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("DoorHinge")), bel.find_self_pin(n_sr), "Door.HngS")
    ctx._bp_wire(bel.find_result_pin(n_mr), bel.find_input_pin(n_sr, "NewRotation"), "Door.RotV")
    ctx._bp_set_pin(n_sr, "bSweep", "false")
    ctx._bp_set_pin(n_sr, "bTeleport", "true")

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
            # Modeled brass key + red tape tag + gentle warm gleam light
            _, bow = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, "KeyBow")
            if bow is not None:
                if cyl_sm is not None:
                    ctx.safe_set_prop(bow, "static_mesh", cyl_sm)
                ctx.safe_set_prop(bow, "relative_location", unreal.Vector(0.0, -5.0, 2.0))
                ctx.safe_set_prop(bow, "relative_scale3d", unreal.Vector(0.08, 0.08, 0.018))
                ctx.safe_set_prop(bow, "cast_shadow", False)
                if mi_lookup.get("MI_Brass_Hardware") is not None:
                    bow.set_material(0, mi_lookup["MI_Brass_Hardware"])
            _, shaft = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, "KeyShaft")
            if shaft is not None:
                if cube_sm is not None:
                    ctx.safe_set_prop(shaft, "static_mesh", cube_sm)
                ctx.safe_set_prop(shaft, "relative_location", unreal.Vector(0.0, 5.0, 2.0))
                ctx.safe_set_prop(shaft, "relative_scale3d", unreal.Vector(0.025, 0.14, 0.015))
                ctx.safe_set_prop(shaft, "cast_shadow", False)
                if mi_lookup.get("MI_Brass_Hardware") is not None:
                    shaft.set_material(0, mi_lookup["MI_Brass_Hardware"])
            _, tag_c = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, "RedTapeTag")
            if tag_c is not None:
                if cube_sm is not None:
                    ctx.safe_set_prop(tag_c, "static_mesh", cube_sm)
                ctx.safe_set_prop(tag_c, "relative_location", unreal.Vector(0.0, -10.0, 2.2))
                ctx.safe_set_prop(tag_c, "relative_scale3d", unreal.Vector(0.07, 0.05, 0.012))
                ctx.safe_set_prop(tag_c, "cast_shadow", False)
                if mi_lookup.get("MI_Breaker_Indicator_Red") is not None:
                    tag_c.set_material(0, mi_lookup["MI_Breaker_Indicator_Red"])
            _, gl = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.PointLightComponent, "KeyGleam")
            if gl is not None:
                ctx.safe_set_prop(gl, "relative_location", unreal.Vector(0.0, 0.0, 14.0))
                if hasattr(unreal, "LightUnits"):
                    ctx.safe_set_prop(gl, "intensity_units", unreal.LightUnits.CANDELAS)
                ctx.safe_set_prop(gl, "intensity", 5.5)
                ctx.safe_set_prop(gl, "light_color", ctx.make_rgb_color(255, 214, 118))
                ctx.safe_set_prop(gl, "attenuation_radius", 95.0)
                ctx.safe_set_prop(gl, "cast_shadows", False)
            _, sphere_comp = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SphereComponent, "TriggerSphere")
            if sphere_comp is not None:
                ctx.safe_set_prop(sphere_comp, "sphere_radius", 150.0)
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
    ed.add_member_variable("PickupSound", t_sound, "")
    bel.compile_blueprint(bp)

    cdo = unreal.get_default_object(bp.generated_class())
    if audio_map.get("SFX_Key_Pickup") is not None:
        ctx.safe_set_prop(cdo, "PickupSound", audio_map["SFX_Key_Pickup"])

    if sphere_comp is not None:
        _wire_pawn_overlap_register(eg, ed, bel, sphere_comp, pawn_cls_path, 3, 4, False, "KeyOv", ctx, guard_var="bCollected")

    n_tk = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
    n_bnc = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_tk), bel.find_execute_pin(n_bnc), "Key.BrC")
    ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bCollected")), "Key.NotC", ctx), bel.find_condition_pin(n_bnc), "Key.CC")
    trig_p, _no_ps, as_p = _wire_tick_request_check(
        eg, ed, bel, bel.find_then_pin(n_bnc), pawn_cls_path,
        "InteractRequestActor", "InteractRequestSeq", "LastHandledSeq", "KeyReq", ctx,
    )
    n_scol = ed.add_set_member_variable_node("bCollected")
    n_spkey = ed.add_set_member_variable_node("bHasToolRoomKey", pawn_cls_path)
    n_sp0 = ed.add_set_member_variable_node("ActivePromptId", pawn_cls_path)
    n_hid = ed.add_call_function_node("/Script/Engine.Actor.SetActorHiddenInGame")
    n_offl = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    ctx._bp_wire(trig_p, bel.find_execute_pin(n_scol), "Key.Col")
    ctx._bp_set_pin(n_scol, "bCollected", "true")
    ctx._bp_wire(bel.find_then_pin(n_scol), bel.find_execute_pin(n_spkey), "Key.Give")
    ctx._bp_wire(as_p, bel.find_self_pin(n_spkey), "Key.GiveP")
    ctx._bp_set_pin(n_spkey, "bHasToolRoomKey", "true")
    ctx._bp_wire(bel.find_then_pin(n_spkey), bel.find_execute_pin(n_sp0), "Key.ClrP")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sp0), "Key.ClrPP")
    ctx._bp_set_pin(n_sp0, "ActivePromptId", "0")
    ctx._bp_wire(bel.find_then_pin(n_sp0), bel.find_execute_pin(n_hid), "Key.Hide")
    ctx._bp_set_pin(n_hid, "bNewHidden", "true")
    ctx._bp_wire(bel.find_then_pin(n_hid), bel.find_execute_pin(n_offl), "Key.OffL")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("KeyGleam")), bel.find_self_pin(n_offl), "Key.GlmS")
    ctx._bp_set_pin(n_offl, "bNewVisibility", "false")
    p_ks = _play2d(ed, bel, bel.find_then_pin(n_offl), "PickupSound", "0.95", "1.0", "Key.Snd", ctx)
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
                ctx.safe_set_prop(gl, "intensity", 3.5)
                ctx.safe_set_prop(gl, "light_color", ctx.make_rgb_color(246, 206, 128))
                ctx.safe_set_prop(gl, "attenuation_radius", 75.0)
                ctx.safe_set_prop(gl, "cast_shadows", False)
            _, sphere_comp = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SphereComponent, "TriggerSphere")
            if sphere_comp is not None:
                ctx.safe_set_prop(sphere_comp, "sphere_radius", 145.0)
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
    ed.add_member_variable("PickupSound", t_sound, "")
    bel.compile_blueprint(bp)

    cdo = unreal.get_default_object(bp.generated_class())
    if audio_map.get("SFX_Battery_Pickup") is not None:
        ctx.safe_set_prop(cdo, "PickupSound", audio_map["SFX_Battery_Pickup"])

    if sphere_comp is not None:
        _wire_pawn_overlap_register(eg, ed, bel, sphere_comp, pawn_cls_path, 4, 5, False, "BatOv", ctx, guard_var="bCollected")

    n_tk = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
    n_bnc = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_tk), bel.find_execute_pin(n_bnc), "Bat.BrC")
    ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bCollected")), "Bat.NotC", ctx), bel.find_condition_pin(n_bnc), "Bat.CC")
    trig_p, _no_ps, as_p = _wire_tick_request_check(
        eg, ed, bel, bel.find_then_pin(n_bnc), pawn_cls_path,
        "InteractRequestActor", "InteractRequestSeq", "LastHandledSeq", "BatReq", ctx,
    )
    n_scol = ed.add_set_member_variable_node("bCollected")
    n_gbat = ed.add_get_member_variable_node("FlashlightBattery", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gbat), "Bat.Get")
    n_sbat = ed.add_set_member_variable_node("FlashlightBattery", pawn_cls_path)
    n_sp0 = ed.add_set_member_variable_node("ActivePromptId", pawn_cls_path)
    n_hid = ed.add_call_function_node("/Script/Engine.Actor.SetActorHiddenInGame")
    n_offl = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    ctx._bp_wire(trig_p, bel.find_execute_pin(n_scol), "Bat.Col")
    ctx._bp_set_pin(n_scol, "bCollected", "true")
    ctx._bp_wire(bel.find_then_pin(n_scol), bel.find_execute_pin(n_sbat), "Bat.Add35")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sbat), "Bat.AddP")
    ctx._bp_wire(_clamp_f(ed, bel, _math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(n_gbat), "35.0", "Bat.Plus", ctx), "0.0", "100.0", "Bat.Clp", ctx), bel.find_input_pin(n_sbat, "FlashlightBattery"), "Bat.Val")
    ctx._bp_wire(bel.find_then_pin(n_sbat), bel.find_execute_pin(n_sp0), "Bat.ClrP")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sp0), "Bat.ClrPP")
    ctx._bp_set_pin(n_sp0, "ActivePromptId", "0")
    ctx._bp_wire(bel.find_then_pin(n_sp0), bel.find_execute_pin(n_hid), "Bat.Hide")
    ctx._bp_set_pin(n_hid, "bNewHidden", "true")
    ctx._bp_wire(bel.find_then_pin(n_hid), bel.find_execute_pin(n_offl), "Bat.OffL")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("BatGleam")), bel.find_self_pin(n_offl), "Bat.GlmS")
    ctx._bp_set_pin(n_offl, "bNewVisibility", "false")
    p_bs = _play2d(ed, bel, bel.find_then_pin(n_offl), "PickupSound", "0.90", "1.0", "Bat.Snd", ctx)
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
            _, sphere_comp = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.SphereComponent, "TriggerSphere")
            if sphere_comp is not None:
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
        _wire_pawn_overlap_register(eg, ed, bel, sphere_comp, pawn_cls_path, 5, 6, False, "NoteOv", ctx)

    n_tk = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
    trig_p, _no_ps, as_p = _wire_tick_request_check(
        eg, ed, bel, bel.find_then_pin(n_tk), pawn_cls_path,
        "InteractRequestActor", "InteractRequestSeq", "LastHandledSeq", "NoteReq", ctx,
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
    t_gi, _f_gi, as_gi = build_game_framework._wire_cast_gi(eg, ed, bel, gi_cls_path, p_nt, "Note.GI", ctx)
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
) -> Any:
    fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(fac, "parent_class", unreal.Actor)
    bp = asset_tools.create_asset("BP_MeterBox_1F", ctx.BP_DEST_DIR, unreal.Blueprint, fac)
    if bp is None:
        return None

    cube_sm = ctx.asset_load("/Engine/BasicShapes/Cube")
    sph_sm = ctx.asset_load("/Engine/BasicShapes/Sphere")
    sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
    sphere_comp = None
    if sub_sys is not None:
        handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(bp))
        if handles:
            root_h = handles[0]
            # Aged 1999 painted green iron meter box mounted on wall (faces local +X into corridor/room)
            _, box_c = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, "MeterCabinetMesh")
            if box_c is not None:
                if cube_sm is not None:
                    ctx.safe_set_prop(box_c, "static_mesh", cube_sm)
                ctx.safe_set_prop(box_c, "relative_location", unreal.Vector(0.0, 0.0, 0.0))
                ctx.safe_set_prop(box_c, "relative_scale3d", unreal.Vector(0.18, 0.52, 0.64))
                ctx.safe_set_prop(box_c, "cast_shadow", True)
                if mi_lookup.get("MI_Metal_GreenPaintedRust") is not None:
                    box_c.set_material(0, mi_lookup["MI_Metal_GreenPaintedRust"])
            _, glass_c = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, "MeterGlassWindow")
            if glass_c is not None:
                if cube_sm is not None:
                    ctx.safe_set_prop(glass_c, "static_mesh", cube_sm)
                ctx.safe_set_prop(glass_c, "relative_location", unreal.Vector(9.2, 0.0, 8.0))
                ctx.safe_set_prop(glass_c, "relative_scale3d", unreal.Vector(0.02, 0.36, 0.28))
                ctx.safe_set_prop(glass_c, "cast_shadow", False)
                if mi_lookup.get("MI_Exterior_WindowDark") is not None:
                    glass_c.set_material(0, mi_lookup["MI_Exterior_WindowDark"])
            _, led_c = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, "StatusLedMesh")
            if led_c is not None:
                if sph_sm is not None:
                    ctx.safe_set_prop(led_c, "static_mesh", sph_sm)
                ctx.safe_set_prop(led_c, "relative_location", unreal.Vector(9.6, 14.0, -16.0))
                ctx.safe_set_prop(led_c, "relative_scale3d", unreal.Vector(0.045, 0.045, 0.045))
                ctx.safe_set_prop(led_c, "cast_shadow", False)
                if mi_lookup.get("MI_Breaker_Indicator_Red") is not None:
                    led_c.set_material(0, mi_lookup["MI_Breaker_Indicator_Red"])
            _, spk_l = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.PointLightComponent, "SparkLight")
            if spk_l is not None:
                ctx.safe_set_prop(spk_l, "relative_location", unreal.Vector(18.0, 0.0, 6.0))
                if hasattr(unreal, "ComponentMobility"):
                    ctx.safe_set_prop(spk_l, "mobility", unreal.ComponentMobility.MOVABLE)
                if hasattr(unreal, "LightUnits"):
                    ctx.safe_set_prop(spk_l, "intensity_units", unreal.LightUnits.CANDELAS)
                ctx.safe_set_prop(spk_l, "intensity", 0.0)
                ctx.safe_set_prop(spk_l, "light_color", ctx.make_rgb_color(134, 214, 255))
                ctx.safe_set_prop(spk_l, "attenuation_radius", 380.0)
                ctx.safe_set_prop(spk_l, "cast_shadows", False)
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
        ("bLocalDone", t_bool, "false", False),
        ("LastHandledSeq", t_int, "0", False),
        ("OpenSound", t_sound, "", False),
        ("DoneLedMat", t_mat, "", False),
    ):
        ed.add_member_variable(vn, vt, vd)
        if edbl:
            bel.set_blueprint_variable_instance_editable(bp, vn, True)
    bel.compile_blueprint(bp)

    cdo = unreal.get_default_object(bp.generated_class())
    if audio_map.get("SFX_Flashlight_Click") is not None:
        ctx.safe_set_prop(cdo, "OpenSound", audio_map["SFX_Flashlight_Click"])
    if mi_lookup.get("MI_Breaker_Indicator_Green") is not None:
        ctx.safe_set_prop(cdo, "DoneLedMat", mi_lookup["MI_Breaker_Indicator_Green"])

    if sphere_comp is not None:
        _bov_out, eov_out = _wire_pawn_overlap_register(eg, ed, bel, sphere_comp, pawn_cls_path, 1, 1, False, "MetOv", ctx)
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

    # Tick: handle [E] open meter close-up + sync green LED when MeterDone_{i} is true + spark flash on ArcFlashTimer!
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
    ctx._bp_wire(trig_p, bel.find_execute_pin(n_bd), "Met.BrD")
    ctx._bp_wire(is_done_p, bel.find_condition_pin(n_bd), "Met.CD")
    # Not done yet -> open meter close-up!
    n_scmi = ed.add_set_member_variable_node("CurrentMeterIndex", pawn_cls_path)
    n_scma = ed.add_set_member_variable_node("CurrentMeterIsAnomaly", pawn_cls_path)
    n_sinsp = ed.add_set_member_variable_node("bInspectingMeter", pawn_cls_path)
    ctx._bp_wire(bel.find_else_pin(n_bd), bel.find_execute_pin(n_scmi), "Met.SetI")
    ctx._bp_wire(as_p, bel.find_self_pin(n_scmi), "Met.SetIP")
    ctx._bp_wire(mi_p, bel.find_input_pin(n_scmi, "CurrentMeterIndex"), "Met.IV")
    ctx._bp_wire(bel.find_then_pin(n_scmi), bel.find_execute_pin(n_scma), "Met.SetA")
    ctx._bp_wire(as_p, bel.find_self_pin(n_scma), "Met.SetAP")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsAnomaly")), bel.find_input_pin(n_scma, "CurrentMeterIsAnomaly"), "Met.AV")
    ctx._bp_wire(bel.find_then_pin(n_scma), bel.find_execute_pin(n_sinsp), "Met.Open")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sinsp), "Met.OpenP")
    ctx._bp_set_pin(n_sinsp, "bInspectingMeter", "true")
    p_op = _play2d(ed, bel, bel.find_then_pin(n_sinsp), "OpenSound", "0.75", "1.14", "Met.OpS", ctx)

    # Already done -> show prompt 8 ("已完成核验归档")
    n_sp8 = ed.add_set_member_variable_node("ActivePromptId", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_bd), bel.find_execute_pin(n_sp8), "Met.DoneP8")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sp8), "Met.DoneP8P")
    ctx._bp_set_pin(n_sp8, "ActivePromptId", "8")

    # Sync green LED once done + electric arc SparkLight when ArcFlashTimer > 0
    after_m = [p_op, bel.find_then_pin(n_sp8)] + no_ps
    n_bld = ed.add_branch_node()
    ctx._bp_wire_all(after_m, bel.find_execute_pin(n_bld), "Met.BrLed")
    ctx._bp_wire(_math2(ed, bel, "BooleanAND", is_done_p, _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bLocalDone")), "Met.NotLD", ctx), "Met.LedC", ctx), bel.find_condition_pin(n_bld), "Met.LedCond")
    n_sld = ed.add_set_member_variable_node("bLocalDone")
    n_smat = ed.add_call_function_node("/Script/Engine.PrimitiveComponent.SetMaterial")
    ctx._bp_wire(bel.find_then_pin(n_bld), bel.find_execute_pin(n_sld), "Met.SetLD")
    ctx._bp_set_pin(n_sld, "bLocalDone", "true")
    ctx._bp_wire(bel.find_then_pin(n_sld), bel.find_execute_pin(n_smat), "Met.SetMat")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("StatusLedMesh")), bel.find_self_pin(n_smat), "Met.LedS")
    ctx._bp_set_pin(n_smat, "ElementIndex", "0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("DoneLedMat")), bel.find_input_pin(n_smat, "Material"), "Met.LedM")

    # SparkLight flicker if Anomaly & Pawn.ArcFlashTimer > 0
    n_gaf = ed.add_get_member_variable_node("ArcFlashTimer", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gaf), "Met.GAF")
    n_bspk = ed.add_branch_node()
    ctx._bp_wire_all([bel.find_then_pin(n_smat), bel.find_else_pin(n_bld)], bel.find_execute_pin(n_bspk), "Met.BrSpk")
    ctx._bp_wire(_math2(ed, bel, "BooleanAND", bel.find_result_pin(ed.add_get_member_variable_node("bIsAnomaly")), _math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(n_gaf), "0.0", "Met.AFGT", ctx), "Met.SpkA", ctx), bel.find_condition_pin(n_bspk), "Met.SpkC")
    n_gspk = ed.add_get_member_variable_node("SparkLight")
    n_s1 = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
    n_s0 = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
    ctx._bp_wire(bel.find_then_pin(n_bspk), bel.find_execute_pin(n_s1), "Met.Spk1")
    ctx._bp_wire(bel.find_result_pin(n_gspk), bel.find_self_pin(n_s1), "Met.Spk1S")
    ctx._bp_set_pin(n_s1, "NewIntensity", "320.0")
    ctx._bp_wire(bel.find_else_pin(n_bspk), bel.find_execute_pin(n_s0), "Met.Spk0")
    ctx._bp_wire(bel.find_result_pin(n_gspk), bel.find_self_pin(n_s0), "Met.Spk0S")
    ctx._bp_set_pin(n_s0, "NewIntensity", "0.0")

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
    mi_lookup: Dict[str, Any],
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
            # Hollow 1999 wooden wardrobe shell (back, left, right, top, slatted front doors leaving interior clear for player!)
            # Local +X faces room/corridor! Width(Y)=104cm, Depth(X)=72cm, Height(Z)=206cm
            parts = [
                ("WardrobeBack", (-34.0, 0.0, 103.0), (0.04, 1.04, 2.06)),
                ("WardrobeLeft", (0.0, -50.0, 103.0), (0.72, 0.04, 2.06)),
                ("WardrobeRight", (0.0, 50.0, 103.0), (0.72, 0.04, 2.06)),
                ("WardrobeTop", (0.0, 0.0, 204.0), (0.74, 1.06, 0.05)),
                ("WardrobeDoorL", (34.0, -25.0, 103.0), (0.03, 0.48, 2.00)),
                ("WardrobeDoorR", (34.0, 25.0, 103.0), (0.03, 0.48, 2.00)),
            ]
            for pname, ploc, pscl in parts:
                _, pc = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, pname)
                if pc is not None:
                    if cube_sm is not None:
                        ctx.safe_set_prop(pc, "static_mesh", cube_sm)
                    ctx.safe_set_prop(pc, "relative_location", unreal.Vector(*ploc))
                    ctx.safe_set_prop(pc, "relative_scale3d", unreal.Vector(*pscl))
                    ctx.safe_set_prop(pc, "cast_shadow", True)
                    if pname.startswith("WardrobeDoor") and hasattr(unreal, "CollisionEnabled"):
                        # Keep doors non-blocking inside so player teleports cleanly inside without snagging
                        pc.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
                    if mi_lookup.get("MI_Wood_AgedDoor") is not None:
                        pc.set_material(0, mi_lookup["MI_Wood_AgedDoor"])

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
    t_int = bel.get_basic_type_by_name("int")
    t_float = bel.get_basic_type_by_name("float")
    t_vec = bel.get_struct_type(unreal.Vector.static_struct())
    t_sound = bel.get_object_reference_type(unreal.SoundBase)
    for vn, vt, vd, edbl in (
        ("InsideWorldLoc", t_vec, "(X=0.0,Y=0.0,Z=155.0)", True),
        ("ExitWorldLoc", t_vec, "(X=0.0,Y=0.0,Z=160.0)", True),
        ("PeekYawDeg", t_float, "0.0", True),
        ("LastHandledSeq", t_int, "0", False),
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
        _wire_pawn_overlap_register(eg, ed, bel, sphere_comp, pawn_cls_path, 6, 7, False, "WdOv", ctx)

    # Tick:
    # 1) Hide THIS wardrobe's solid 3D front doors while player is hiding inside it so the 2D slatted peephole
    #    overlay (T_HUD_WardrobeSlits) has an unobstructed real 3D view of Lin Suqiu outside!
    # 2) Handle [E] enter wardrobe -> auto turn OFF flashlight, set peek yaw, teleport inside!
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
    show_doors = _not_b(ed, bel, this_inside, "Wd.VisShow", ctx)
    n_vdl = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    n_vdr = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    ctx._bp_wire(bel.find_then_pin(n_cp_v), bel.find_execute_pin(n_vdl), "Wd.VisL")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("WardrobeDoorL")), bel.find_self_pin(n_vdl), "Wd.VisLS")
    ctx._bp_wire(show_doors, bel.find_input_pin(n_vdl, "bNewVisibility"), "Wd.VisLV")
    ctx._bp_set_pin(n_vdl, "bPropagateToChildren", "false")
    ctx._bp_wire(bel.find_then_pin(n_vdl), bel.find_execute_pin(n_vdr), "Wd.VisR")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("WardrobeDoorR")), bel.find_self_pin(n_vdr), "Wd.VisRS")
    ctx._bp_wire(show_doors, bel.find_input_pin(n_vdr, "bNewVisibility"), "Wd.VisRV")
    ctx._bp_set_pin(n_vdr, "bPropagateToChildren", "false")

    trig_p, _no_ps, as_p = _wire_tick_request_check(
        eg, ed, bel, bel.find_then_pin(n_vdr), pawn_cls_path,
        "InteractRequestActor", "InteractRequestSeq", "LastHandledSeq", "WdReq", ctx,
    )
    n_giw = ed.add_get_member_variable_node("bInWardrobe", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_giw), "Wd.GIW")
    n_bnot = ed.add_branch_node()
    ctx._bp_wire(trig_p, bel.find_execute_pin(n_bnot), "Wd.BrIn")
    ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(n_giw), "Wd.NotIn", ctx), bel.find_condition_pin(n_bnot), "Wd.CIn")

    p_cur = bel.find_then_pin(n_bnot)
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
    _play2d(ed, bel, bel.find_then_pin(n_scr), "ToggleSound", "0.90", "1.0", "Wd.Snd", ctx)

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
                ctx.safe_set_prop(bulb, "relative_location", unreal.Vector(14.0, 0.0, 242.0))
                ctx.safe_set_prop(bulb, "relative_scale3d", unreal.Vector(0.08, 0.08, 0.08))
                ctx.safe_set_prop(bulb, "cast_shadow", False)
                ctx.safe_set_prop(bulb, "visible", False)
                if mi_lookup.get("MI_Breaker_Indicator_Red") is not None:
                    bulb.set_material(0, mi_lookup["MI_Breaker_Indicator_Red"])
            _, rlight = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.PointLightComponent, "BlackoutRedLight")
            if rlight is not None:
                ctx.safe_set_prop(rlight, "relative_location", unreal.Vector(34.0, 0.0, 236.0))
                if hasattr(unreal, "ComponentMobility"):
                    ctx.safe_set_prop(rlight, "mobility", unreal.ComponentMobility.MOVABLE)
                if hasattr(unreal, "LightUnits"):
                    ctx.safe_set_prop(rlight, "intensity_units", unreal.LightUnits.CANDELAS)
                ctx.safe_set_prop(rlight, "intensity", 0.0)
                ctx.safe_set_prop(rlight, "light_color", ctx.make_rgb_color(240, 26, 22))
                ctx.safe_set_prop(rlight, "attenuation_radius", 340.0)
                ctx.safe_set_prop(rlight, "cast_shadows", False)
                ctx.safe_set_prop(rlight, "volumetric_scattering_intensity", 2.4)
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
        _wire_pawn_overlap_register(eg, ed, bel, sphere_comp, pawn_cls_path, 7, 0, True, "KnkOv", ctx)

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

    # Play 3 rhythmic knocks (0.0s, +0.26s, +0.26s) then evaluate Blackout vs Fake Door reaction!
    p_k1 = _play2d(ed, bel, trig_p, "KnockSound", "0.95", "1.0", "Knk.K1", ctx)
    n_d1 = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.Delay")
    ctx._bp_wire(p_k1, bel.find_execute_pin(n_d1), "Knk.D1")
    ctx._bp_set_pin(n_d1, "Duration", "0.26")
    p_k2 = _play2d(ed, bel, bel.find_then_pin(n_d1), "KnockSound", "0.95", "0.98", "Knk.K2", ctx)
    n_d2 = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.Delay")
    ctx._bp_wire(p_k2, bel.find_execute_pin(n_d2), "Knk.D2")
    ctx._bp_set_pin(n_d2, "Duration", "0.26")
    p_k3 = _play2d(ed, bel, bel.find_then_pin(n_d2), "KnockSound", "0.95", "0.96", "Knk.K3", ctx)
    n_d3 = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.Delay")
    ctx._bp_wire(p_k3, bel.find_execute_pin(n_d3), "Knk.D3")
    ctx._bp_set_pin(n_d3, "Duration", "0.42")

    # Branch: Blackout Active?
    n_bbo = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_d3), bel.find_execute_pin(n_bbo), "Knk.BrBO")
    ctx._bp_wire(bel.find_result_pin(n_gbo), bel.find_condition_pin(n_bbo), "Knk.CBO")

    # Blackout Active: Target door -> eerie old cough + clear blackout + Toast 6! Else -> Rule 5 Death!
    n_btgt = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bbo), bel.find_execute_pin(n_btgt), "Knk.BrTgt")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bIsBlackoutTarget")), bel.find_condition_pin(n_btgt), "Knk.CTgt")
    p_cgh = _play2d(ed, bel, bel.find_then_pin(n_btgt), "CoughSound", "1.0", "0.96", "Knk.Cough", ctx)
    n_sbo0 = ed.add_set_member_variable_node("bBlackoutActive", pawn_cls_path)
    n_sbod = ed.add_set_member_variable_node("bBlackoutDone", pawn_cls_path)
    ctx._bp_wire(p_cgh, bel.find_execute_pin(n_sbo0), "Knk.ClrBO")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sbo0), "Knk.ClrBOP")
    ctx._bp_set_pin(n_sbo0, "bBlackoutActive", "false")
    ctx._bp_wire(bel.find_then_pin(n_sbo0), bel.find_execute_pin(n_sbod), "Knk.DoneBO")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sbod), "Knk.DoneBOP")
    ctx._bp_set_pin(n_sbod, "bBlackoutDone", "true")
    _set_toast_on_pawn(ed, bel, bel.find_then_pin(n_sbod), as_p, pawn_cls_path, "6", "5.0", "Knk.T6", ctx)

    # Wrong door during blackout -> violent door thud + DeathCauseId=5 + TriggerDeath!
    p_wth = _play2d(ed, bel, bel.find_else_pin(n_btgt), "DoorThudSound", "1.0", "0.90", "Knk.WThud", ctx)
    n_sdc5 = ed.add_set_member_variable_node("DeathCauseId", pawn_cls_path)
    n_td5 = ed.add_call_function_node(f"{pawn_cls_path}.TriggerDeath")
    ctx._bp_wire(p_wth, bel.find_execute_pin(n_sdc5), "Knk.DC5")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sdc5), "Knk.DC5P")
    ctx._bp_set_pin(n_sdc5, "DeathCauseId", "5")
    ctx._bp_wire(bel.find_then_pin(n_sdc5), bel.find_execute_pin(n_td5), "Knk.TD5")
    ctx._bp_wire(as_p, bel.find_self_pin(n_td5), "Knk.TD5P")

    # Normal exploration knock -> eerie cycling fake door reaction (knock-back / scratch / radio cutoff / thud / deadbolt)!
    idx_p = bel.find_result_pin(ed.add_get_member_variable_node("FakeReactionIndex"))
    cur_f = [bel.find_else_pin(n_bbo)]
    fake_specs = [
        (0, "KnockSound", "0.78", "13"),
        (1, "ScratchSound", "1.0", "14"),
        (2, "RadioCutoffSound", "1.0", "17"),
        (3, "DoorThudSound", "0.95", "18"),
        (4, "DeadboltSound", "1.0", "19"),
    ]
    fake_done: List[Any] = []
    for fid, snd_v, pit, tid in fake_specs:
        nb = ed.add_branch_node()
        ctx._bp_wire_all(cur_f, bel.find_execute_pin(nb), f"Knk.FBr{fid}")
        ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", idx_p, str(fid), f"Knk.FEq{fid}", ctx), bel.find_condition_pin(nb), f"Knk.FC{fid}")
        ps = _play2d(ed, bel, bel.find_then_pin(nb), snd_v, "0.95", pit, f"Knk.FS{fid}", ctx)
        pt = _set_toast_on_pawn(ed, bel, ps, as_p, pawn_cls_path, tid, "4.6", f"Knk.FT{fid}", ctx)
        fake_done.append(pt)
        cur_f = [bel.find_else_pin(nb)]
    fake_done.extend(cur_f)
    n_sfi = ed.add_set_member_variable_node("FakeReactionIndex")
    ctx._bp_wire_all(fake_done, bel.find_execute_pin(n_sfi), "Knk.IncFI")
    ctx._bp_wire(_math2(ed, bel, "Percent_IntInt", _math2(ed, bel, "Add_IntInt", idx_p, "1", "Knk.AddFI", ctx), "5", "Knk.ModFI", ctx), bel.find_input_pin(n_sfi, "FakeReactionIndex"), "Knk.FIV")

    # Update Blackout indicator visibility/intensity on non-triggered tick path
    n_bsr = ed.add_branch_node()
    ctx._bp_wire_all(no_ps, bel.find_execute_pin(n_bsr), "Knk.BrSR")
    ctx._bp_wire(show_red, bel.find_condition_pin(n_bsr), "Knk.CSR")
    n_v1 = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    n_i1 = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
    ctx._bp_wire(bel.find_then_pin(n_bsr), bel.find_execute_pin(n_v1), "Knk.V1")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("BlackoutIndicatorMesh")), bel.find_self_pin(n_v1), "Knk.V1S")
    ctx._bp_set_pin(n_v1, "bNewVisibility", "true")
    ctx._bp_wire(bel.find_then_pin(n_v1), bel.find_execute_pin(n_i1), "Knk.I1")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("BlackoutRedLight")), bel.find_self_pin(n_i1), "Knk.I1S")
    ctx._bp_set_pin(n_i1, "NewIntensity", "56.0")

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
# 4i. BP_LinSuqiuAI (True Grounded Z=0 Patrol, Safety Period, Chase, 4.2s Wardrobe Sniff!)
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
) -> Any:
    fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(fac, "parent_class", unreal.Actor)
    bp = asset_tools.create_asset("BP_LinSuqiuAI", ctx.BP_DEST_DIR, unreal.Blueprint, fac)
    if bp is None:
        return None

    sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
    if sub_sys is not None:
        handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(bp))
        if handles:
            root_h = handles[0]
            ghost_sm = char_meshes.get("SM_Ghost_LinSuqiu")
            _, gmesh = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.StaticMeshComponent, "GhostMesh")
            if gmesh is not None:
                if ghost_sm is not None:
                    ctx.safe_set_prop(gmesh, "static_mesh", ghost_sm)
                ctx.safe_set_prop(gmesh, "relative_location", unreal.Vector(0.0, 0.0, 0.0))
                ctx.safe_set_prop(gmesh, "cast_shadow", True)
                ctx.safe_set_prop(gmesh, "generate_overlap_events", False)
                if hasattr(unreal, "CollisionEnabled"):
                    gmesh.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)

            # Subtle eerie cyan moonlight rim light on Lin Suqiu so her silhouette reads chillingly in 540p!
            _, gl = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.PointLightComponent, "GhostRimLight")
            if gl is not None:
                ctx.safe_set_prop(gl, "relative_location", unreal.Vector(28.0, 0.0, 148.0))
                if hasattr(unreal, "ComponentMobility"):
                    ctx.safe_set_prop(gl, "mobility", unreal.ComponentMobility.MOVABLE)
                if hasattr(unreal, "LightUnits"):
                    ctx.safe_set_prop(gl, "intensity_units", unreal.LightUnits.CANDELAS)
                ctx.safe_set_prop(gl, "intensity", 7.5)
                ctx.safe_set_prop(gl, "light_color", ctx.make_rgb_color(132, 184, 242))
                ctx.safe_set_prop(gl, "attenuation_radius", 210.0)
                ctx.safe_set_prop(gl, "cast_shadows", False)

            _, whisp = ctx.add_blueprint_component(sub_sys, bp, root_h, unreal.AudioComponent, "GhostWhisperAudio")
            if whisp is not None:
                if audio_map.get("SFX_Ghost_Whisper") is not None:
                    ctx.safe_set_prop(whisp, "sound", audio_map["SFX_Ghost_Whisper"])
                ctx.safe_set_prop(whisp, "volume_multiplier", 0.55)
                ctx.safe_set_prop(whisp, "auto_activate", False)
                ctx.safe_set_prop(whisp, "allow_spatialization", True)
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

    # AIState: 0=Dormant (Exploration Safety Period), 1=Patrol, 2=Chase, 3=WardrobeSniff, 4=Retreat
    for vn, vt, vd, edbl in (
        ("AIState", t_int, "0", False),
        ("WaypointIdx", t_int, "0", False),
        ("SniffTimer", t_float, "0.0", False),
        ("UnheldBreathSec", t_float, "0.0", False),
        ("RetreatTimer", t_float, "0.0", False),
        ("bArchiveUnlocked", t_bool, "false", False),
        ("WP0", t_vec, "(X=0.0,Y=-1280.0,Z=0.0)", True),
        ("WP1", t_vec, "(X=0.0,Y=0.0,Z=0.0)", True),
        ("WP2", t_vec, "(X=0.0,Y=1280.0,Z=0.0)", True),
        ("WP3", t_vec, "(X=960.0,Y=1280.0,Z=0.0)", True),
        ("WP4", t_vec, "(X=960.0,Y=-1280.0,Z=0.0)", True),
        ("SpotStingSound", t_sound, "", False),
        ("SniffSound", t_sound, "", False),
        ("BreachSound", t_sound, "", False),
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

    # BeginPlay: hide mesh & rim light during Exploration Safety Period (stays visible in Editor Capture Hero Shot 1!)
    n_bp = bel.create_entry_point(eg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, 0))
    n_hg = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    n_hl = ed.add_call_function_node("/Script/Engine.SceneComponent.SetVisibility")
    ctx._bp_wire(bel.find_then_pin(n_bp), bel.find_execute_pin(n_hg), "AI.HideM")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostMesh")), bel.find_self_pin(n_hg), "AI.HideMS")
    ctx._bp_set_pin(n_hg, "bNewVisibility", "false")
    ctx._bp_wire(bel.find_then_pin(n_hg), bel.find_execute_pin(n_hl), "AI.HideL")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostRimLight")), bel.find_self_pin(n_hl), "AI.HideLS")
    ctx._bp_set_pin(n_hl, "bNewVisibility", "false")

    # Helper to glide grounded (Z=0) toward target_vec at speed_str & face movement direction!
    def _move_grounded_toward(in_exec: Any, target_vec_pin: Any, speed_str: str, dt_pin: Any, tag: str) -> Any:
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
        ctx._bp_wire(in_exec, bel.find_execute_pin(n_sl), f"{tag}.SL")
        ctx._bp_wire(bel.find_result_pin(n_vi), bel.find_input_pin(n_sl, "NewLocation"), f"{tag}.SLV")
        ctx._bp_set_pin(n_sl, "bSweep", "false")
        ctx._bp_set_pin(n_sl, "bTeleport", "true")
        n_la = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FindLookAtRotation")
        ctx._bp_wire(bel.find_result_pin(n_my), bel.find_input_pin(n_la, "Start"), f"{tag}.LA1")
        ctx._bp_wire(bel.find_result_pin(n_flat), bel.find_input_pin(n_la, "Target"), f"{tag}.LA2")
        n_br = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BreakRotator")
        ctx._bp_wire(bel.find_result_pin(n_la), bel.find_input_pin(n_br, "InRot"), f"{tag}.BrkR")
        n_mr = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.MakeRotator")
        ctx._bp_set_pin(n_mr, "Roll", "0.0")
        ctx._bp_set_pin(n_mr, "Pitch", "0.0")
        ctx._bp_wire(bel.find_output_pin(n_br, "Yaw"), bel.find_input_pin(n_mr, "Yaw"), f"{tag}.Yaw")
        n_sr = ed.add_call_function_node("/Script/Engine.Actor.K2_SetActorRotation")
        ctx._bp_wire(bel.find_then_pin(n_sl), bel.find_execute_pin(n_sr), f"{tag}.SR")
        ctx._bp_wire(bel.find_result_pin(n_mr), bel.find_input_pin(n_sr, "NewRotation"), f"{tag}.SRV")
        ctx._bp_set_pin(n_sr, "bTeleportPhysics", "true")
        return bel.find_then_pin(n_sr)

    # ReceiveTick: Full State Machine (0 Dormant -> 1 Patrol -> 2 Chase -> 3 WardrobeSniff -> 4 Retreat)
    n_tk = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
    dt_p = bel.find_output_pin(n_tk, "DeltaSeconds")
    n_gp = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerPawn")
    ctx._bp_set_pin(n_gp, "PlayerIndex", "0")
    n_cp = bel.create_node_from_reference(eg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(bel.find_then_pin(n_tk), bel.find_execute_pin(n_cp), "AI.CastP")
    ctx._bp_wire(bel.find_result_pin(n_gp), bel.find_input_pin(n_cp, "Object"), "AI.PObj")
    as_p = ctx._bp_cast_obj_pin(n_cp)

    # Pause AI if player dead or patrol complete
    p_fail = ed.add_get_member_variable_node("bRuleFailed", pawn_cls_path)
    p_comp = ed.add_get_member_variable_node("bPatrolComplete", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(p_fail), "AI.PF")
    ctx._bp_wire(as_p, bel.find_self_pin(p_comp), "AI.PC")
    n_bal = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_cp), bel.find_execute_pin(n_bal), "AI.BrAl")
    ctx._bp_wire(_not_b(ed, bel, _math2(ed, bel, "BooleanOR", bel.find_result_pin(p_fail), bel.find_result_pin(p_comp), "AI.End", ctx), "AI.Al", ctx), bel.find_condition_pin(n_bal), "AI.CAl")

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
    ctx._bp_wire(bel.find_then_pin(n_s1), bel.find_execute_pin(n_smv), "AI.ShowM")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostMesh")), bel.find_self_pin(n_smv), "AI.ShowMS")
    ctx._bp_set_pin(n_smv, "bNewVisibility", "true")
    ctx._bp_wire(bel.find_then_pin(n_smv), bel.find_execute_pin(n_slv), "AI.ShowL")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostRimLight")), bel.find_self_pin(n_slv), "AI.ShowLS")
    ctx._bp_set_pin(n_slv, "bNewVisibility", "true")
    ctx._bp_wire(bel.find_then_pin(n_slv), bel.find_execute_pin(n_wp_pl), "AI.Whisp")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("GhostWhisperAudio")), bel.find_self_pin(n_wp_pl), "AI.WhispS")
    ctx._bp_set_pin(n_wp_pl, "StartTime", "0.0")
    t_gig, _f_gig, as_gig = build_game_framework._wire_cast_gi(eg, ed, bel, gi_cls_path, bel.find_then_pin(n_wp_pl), "AI.GIG", ctx)
    n_ugh = ed.add_call_function_node(f"{gi_cls_path}.UnlockGhost1F")
    ctx._bp_wire(t_gig, bel.find_execute_pin(n_ugh), "AI.UGh")
    ctx._bp_wire(as_gig, bel.find_self_pin(n_ugh), "AI.UGhS")

    # Active (State >= 1): push live GhostDistance to Pawn for dynamic Heartbeat!
    n_sgd = ed.add_set_member_variable_node("GhostDistance", pawn_cls_path)
    ctx._bp_wire(bel.find_else_pin(n_bs0), bel.find_execute_pin(n_sgd), "AI.SetGD")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sgd), "AI.SetGDP")
    ctx._bp_wire(dist_p, bel.find_input_pin(n_sgd, "GhostDistance"), "AI.GDV")

    # Fetch Tutorial Step 5 flag + Player in Wardrobe flag once for States 1/2/3!
    n_pt5 = ed.add_get_member_variable_node("bTutorialStep5GhostActive", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_pt5), "AI.PT5")
    is_t5_p = bel.find_result_pin(n_pt5)
    n_p_tut = ed.add_get_member_variable_node("bTutorialActive", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_p_tut), "AI.PTut")
    is_tut_p = bel.find_result_pin(n_p_tut)

    # Current waypoint vector lookup (WP0..WP4)
    wp_idx = bel.find_result_pin(ed.add_get_member_variable_node("WaypointIdx"))
    def _select_wp(tag: str) -> Any:
        # Chain SelectVector for WP0..WP4
        cur_v = bel.find_result_pin(ed.add_get_member_variable_node("WP4"))
        for i in (3, 2, 1, 0):
            nsv = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectVector")
            ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node(f"WP{i}")), bel.find_input_pin(nsv, "A"), f"{tag}.A{i}")
            ctx._bp_wire(cur_v, bel.find_input_pin(nsv, "B"), f"{tag}.B{i}")
            ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", wp_idx, str(i), f"{tag}.Eq{i}", ctx), bel.find_input_pin(nsv, "bPickA"), f"{tag}.P{i}")
            cur_v = bel.find_result_pin(nsv)
        return cur_v

    # State 1: Patrol along corridor waypoints (145 cm/s) + Detect Player (or immediate slow Tutorial Step 5 approach!)
    n_bs1 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_sgd), bel.find_execute_pin(n_bs1), "AI.BrS1")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", st_p, "1", "AI.Eq1", ctx), bel.find_condition_pin(n_bs1), "AI.CS1")
    # In Tutorial Step 5, walk slowly down corridor toward player (or into State 3 immediately if already hidden!)
    n_bs1_t5 = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bs1), bel.find_execute_pin(n_bs1_t5), "AI.S1T5Br")
    ctx._bp_wire(is_t5_p, bel.find_condition_pin(n_bs1_t5), "AI.S1T5C")
    n_s2_t5 = ed.add_set_member_variable_node("AIState")
    ctx._bp_wire(bel.find_then_pin(n_bs1_t5), bel.find_execute_pin(n_s2_t5), "AI.T5To2")
    ctx._bp_set_pin(n_s2_t5, "AIState", "2")

    wp_vec = _select_wp("AI.Pat")
    p_pat = _move_grounded_toward(bel.find_else_pin(n_bs1_t5), wp_vec, "145.0", dt_p, "AI.PatMv")
    # Advance waypoint if within 75cm
    n_wpd = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Vector_Distance2D")
    ctx._bp_wire(bel.find_result_pin(ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")), bel.find_input_pin(n_wpd, "V1"), "AI.WPD1")
    ctx._bp_wire(wp_vec, bel.find_input_pin(n_wpd, "V2"), "AI.WPD2")
    n_bwp = ed.add_branch_node()
    ctx._bp_wire(p_pat, bel.find_execute_pin(n_bwp), "AI.BrWP")
    ctx._bp_wire(_math2(ed, bel, "Less_DoubleDouble", bel.find_result_pin(n_wpd), "75.0", "AI.WPLT", ctx), bel.find_condition_pin(n_bwp), "AI.CWP")
    n_swpi = ed.add_set_member_variable_node("WaypointIdx")
    ctx._bp_wire(bel.find_then_pin(n_bwp), bel.find_execute_pin(n_swpi), "AI.IncWP")
    ctx._bp_wire(_math2(ed, bel, "Percent_IntInt", _math2(ed, bel, "Add_IntInt", wp_idx, "1", "AI.AddWP", ctx), "5", "AI.ModWP", ctx), bel.find_input_pin(n_swpi, "WaypointIdx"), "AI.WPV")

    # Detection check (not in wardrobe & dist < detectRadius)
    n_pfl = ed.add_get_member_variable_node("bFlashlightOn", pawn_cls_path)
    n_pwd = ed.add_get_member_variable_node("bInWardrobe", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_pfl), "AI.PFL")
    ctx._bp_wire(as_p, bel.find_self_pin(n_pwd), "AI.PWD")
    n_pv = ed.add_call_function_node("/Script/Engine.Actor.GetVelocity")
    ctx._bp_wire(as_p, bel.find_self_pin(n_pv), "AI.PV")
    n_pspd = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.VSize")
    ctx._bp_wire(bel.find_result_pin(n_pv), bel.find_input_pin(n_pspd, "A"), "AI.PSpd")
    loud_p = _math2(ed, bel, "BooleanOR", bel.find_result_pin(n_pfl), _math2(ed, bel, "Greater_DoubleDouble", bel.find_result_pin(n_pspd), "210.0", "AI.Spr", ctx), "AI.Loud", ctx)
    n_drad = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_drad, "A", "740.0")
    ctx._bp_set_pin(n_drad, "B", "420.0")
    ctx._bp_wire(loud_p, bel.find_input_pin(n_drad, "bPickA"), "AI.RadP")
    det_c = _math2(ed, bel, "BooleanAND", _not_b(ed, bel, bel.find_result_pin(n_pwd), "AI.NotWd", ctx), _math2(ed, bel, "Less_DoubleDouble", dist_p, bel.find_result_pin(n_drad), "AI.DLT", ctx), "AI.Det", ctx)
    n_bdet = ed.add_branch_node()
    ctx._bp_wire_all([bel.find_then_pin(n_swpi), bel.find_else_pin(n_bwp)], bel.find_execute_pin(n_bdet), "AI.BrDet")
    ctx._bp_wire(det_c, bel.find_condition_pin(n_bdet), "AI.CDet")
    n_s2 = ed.add_set_member_variable_node("AIState")
    ctx._bp_wire(bel.find_then_pin(n_bdet), bel.find_execute_pin(n_s2), "AI.ToChase")
    ctx._bp_set_pin(n_s2, "AIState", "2")
    _play2d(ed, bel, bel.find_then_pin(n_s2), "SpotStingSound", "0.95", "1.0", "AI.SpotS", ctx)

    # State 2: Chase player (242 cm/s) -> If player hides in Wardrobe -> State 3 (Sniff)! If Dist < 120 -> Catch Death! If Dist > 1450 -> Patrol!
    n_bs2 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bs1), bel.find_execute_pin(n_bs2), "AI.BrS2")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", st_p, "2", "AI.Eq2", ctx), bel.find_condition_pin(n_bs2), "AI.CS2")
    n_bc_wd = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bs2), bel.find_execute_pin(n_bc_wd), "AI.C2Wd")
    ctx._bp_wire(bel.find_result_pin(n_pwd), bel.find_condition_pin(n_bc_wd), "AI.C2WdC")
    # Enter State 3: WardrobeSniff!
    n_s3 = ed.add_set_member_variable_node("AIState")
    n_sn0 = ed.add_set_member_variable_node("SniffTimer")
    n_uh0 = ed.add_set_member_variable_node("UnheldBreathSec")
    ctx._bp_wire(bel.find_then_pin(n_bc_wd), bel.find_execute_pin(n_s3), "AI.ToSnf")
    ctx._bp_set_pin(n_s3, "AIState", "3")
    ctx._bp_wire(bel.find_then_pin(n_s3), bel.find_execute_pin(n_sn0), "AI.Sn0")
    ctx._bp_set_pin(n_sn0, "SniffTimer", "0.0")
    ctx._bp_wire(bel.find_then_pin(n_sn0), bel.find_execute_pin(n_uh0), "AI.Uh0")
    ctx._bp_set_pin(n_uh0, "UnheldBreathSec", "0.0")
    _play2d(ed, bel, bel.find_then_pin(n_uh0), "SniffSound", "0.95", "1.0", "AI.SnfS", ctx)

    # Chase movement (slow ominous 118 cm/s walk in Tutorial Step 5 vs 242 cm/s real chase!)
    n_ch_t5 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bc_wd), bel.find_execute_pin(n_ch_t5), "AI.ChT5Br")
    ctx._bp_wire(is_t5_p, bel.find_condition_pin(n_ch_t5), "AI.ChT5C")
    p_ch_t5 = _move_grounded_toward(bel.find_then_pin(n_ch_t5), bel.find_result_pin(n_ploc), "118.0", dt_p, "AI.T5Mv")
    # In Tutorial Step 5, if she gets within 240cm before player hides -> non-lethal Safety Shield warning (Toast 24)!
    n_bt5_w = ed.add_branch_node()
    ctx._bp_wire(p_ch_t5, bel.find_execute_pin(n_bt5_w), "AI.T5WBr")
    ctx._bp_wire(_math2(ed, bel, "Less_DoubleDouble", dist_p, "240.0", "AI.T5WD", ctx), bel.find_condition_pin(n_bt5_w), "AI.T5WC")
    _set_toast_on_pawn(ed, bel, bel.find_then_pin(n_bt5_w), as_p, pawn_cls_path, "24", "3.6", "AI.T24", ctx)

    p_ch = _move_grounded_toward(bel.find_else_pin(n_ch_t5), bel.find_result_pin(n_ploc), "242.0", dt_p, "AI.ChMv")
    n_bc_cat = ed.add_branch_node()
    ctx._bp_wire(p_ch, bel.find_execute_pin(n_bc_cat), "AI.BrCat")
    ctx._bp_wire(_math2(ed, bel, "Less_DoubleDouble", dist_p, "120.0", "AI.CatD", ctx), bel.find_condition_pin(n_bc_cat), "AI.CCat")
    n_sdc1 = ed.add_set_member_variable_node("DeathCauseId", pawn_cls_path)
    n_td1 = ed.add_call_function_node(f"{pawn_cls_path}.TriggerDeath")
    ctx._bp_wire(bel.find_then_pin(n_bc_cat), bel.find_execute_pin(n_sdc1), "AI.DC1")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sdc1), "AI.DC1P")
    ctx._bp_set_pin(n_sdc1, "DeathCauseId", "1")
    ctx._bp_wire(bel.find_then_pin(n_sdc1), bel.find_execute_pin(n_td1), "AI.TD1")
    ctx._bp_wire(as_p, bel.find_self_pin(n_td1), "AI.TD1P")
    # Escaped far (>1450cm) -> return to Patrol!
    n_bc_esc = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bc_cat), bel.find_execute_pin(n_bc_esc), "AI.BrEsc")
    ctx._bp_wire(_math2(ed, bel, "Greater_DoubleDouble", dist_p, "1450.0", "AI.EscD", ctx), bel.find_condition_pin(n_bc_esc), "AI.CEsc")
    n_s1b = ed.add_set_member_variable_node("AIState")
    ctx._bp_wire(bel.find_then_pin(n_bc_esc), bel.find_execute_pin(n_s1b), "AI.BackPat")
    ctx._bp_set_pin(n_s1b, "AIState", "1")

    # State 3: WardrobeSniff (~4.2s right outside wardrobe door; hold [Space] to survive!)
    n_bs3 = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bs2), bel.find_execute_pin(n_bs3), "AI.BrS3")
    ctx._bp_wire(_math2(ed, bel, "EqualEqual_IntInt", st_p, "3", "AI.Eq3", ctx), bel.find_condition_pin(n_bs3), "AI.CS3")
    n_wex = ed.add_get_member_variable_node("ActiveWardrobeExitLoc", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_wex), "AI.WEx")
    p_snmv = _move_grounded_toward(bel.find_then_pin(n_bs3), bel.find_result_pin(n_wex), "210.0", dt_p, "AI.SnMv")
    # If player exited early -> immediately resume Chase!
    n_bs3_in = ed.add_branch_node()
    ctx._bp_wire(p_snmv, bel.find_execute_pin(n_bs3_in), "AI.S3In")
    ctx._bp_wire(bel.find_result_pin(n_pwd), bel.find_condition_pin(n_bs3_in), "AI.S3InC")
    n_s2b = ed.add_set_member_variable_node("AIState")
    ctx._bp_wire(bel.find_else_pin(n_bs3_in), bel.find_execute_pin(n_s2b), "AI.S3Ch")
    ctx._bp_set_pin(n_s2b, "AIState", "2")
    # Check if close to wardrobe (< 180cm) to start breath test!
    n_sn_d = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Vector_Distance2D")
    ctx._bp_wire(bel.find_result_pin(ed.add_call_function_node("/Script/Engine.Actor.K2_GetActorLocation")), bel.find_input_pin(n_sn_d, "V1"), "AI.SnD1")
    ctx._bp_wire(bel.find_result_pin(n_wex), bel.find_input_pin(n_sn_d, "V2"), "AI.SnD2")
    n_bsn_cl = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_bs3_in), bel.find_execute_pin(n_bsn_cl), "AI.BrSnCl")
    ctx._bp_wire(_math2(ed, bel, "Less_DoubleDouble", bel.find_result_pin(n_sn_d), "185.0", "AI.SnCl", ctx), bel.find_condition_pin(n_bsn_cl), "AI.CSnCl")
    # Increment SniffTimer + set Pawn.HeartRatePulse = 0.96
    n_ssn = ed.add_set_member_variable_node("SniffTimer")
    ctx._bp_wire(bel.find_then_pin(n_bsn_cl), bel.find_execute_pin(n_ssn), "AI.IncSn")
    ctx._bp_wire(_math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("SniffTimer")), dt_p, "AI.AddSn", ctx), bel.find_input_pin(n_ssn, "SniffTimer"), "AI.SnV")
    n_shr = ed.add_set_member_variable_node("HeartRatePulse", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_ssn), bel.find_execute_pin(n_shr), "AI.SnHR")
    ctx._bp_wire(as_p, bel.find_self_pin(n_shr), "AI.SnHRP")
    ctx._bp_set_pin(n_shr, "HeartRatePulse", "0.96")
    # Breath test (after 0.85s grace): if !bHoldingBreath -> Tutorial gives non-lethal warning (Toast 24); Normal -> Breach Death!
    n_phb = ed.add_get_member_variable_node("bHoldingBreath", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_phb), "AI.PHB")
    need_br = _math2(ed, bel, "BooleanAND", _math2(ed, bel, "Greater_DoubleDouble", bel.find_output_pin(n_ssn, "Output_Get"), "0.85", "AI.SnGr", ctx), _not_b(ed, bel, bel.find_result_pin(n_phb), "AI.NotHB", ctx), "AI.NeedB", ctx)
    n_buh = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_shr), bel.find_execute_pin(n_buh), "AI.BrUh")
    ctx._bp_wire(need_br, bel.find_condition_pin(n_buh), "AI.CUh")
    n_buh_t = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_buh), bel.find_execute_pin(n_buh_t), "AI.BrUhT")
    ctx._bp_wire(is_tut_p, bel.find_condition_pin(n_buh_t), "AI.CUhT")
    # Tutorial Safety Shield: warn to hold [Space] without killing!
    p_uht = _set_toast_on_pawn(ed, bel, bel.find_then_pin(n_buh_t), as_p, pawn_cls_path, "24", "2.6", "AI.T24S", ctx)
    n_suh = ed.add_set_member_variable_node("UnheldBreathSec")
    ctx._bp_wire(bel.find_else_pin(n_buh_t), bel.find_execute_pin(n_suh), "AI.IncUh")
    ctx._bp_wire(_math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("UnheldBreathSec")), dt_p, "AI.AddUh", ctx), bel.find_input_pin(n_suh, "UnheldBreathSec"), "AI.UhV")
    n_bbrch = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_suh), bel.find_execute_pin(n_bbrch), "AI.BrBrch")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", bel.find_output_pin(n_suh, "Output_Get"), "0.65", "AI.UhGE", ctx), bel.find_condition_pin(n_bbrch), "AI.CBrch")
    p_brs = _play2d(ed, bel, bel.find_then_pin(n_bbrch), "BreachSound", "1.0", "0.90", "AI.BrchS", ctx)
    n_sdc4 = ed.add_set_member_variable_node("DeathCauseId", pawn_cls_path)
    n_td4 = ed.add_call_function_node(f"{pawn_cls_path}.TriggerDeath")
    ctx._bp_wire(p_brs, bel.find_execute_pin(n_sdc4), "AI.DC4")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sdc4), "AI.DC4P")
    ctx._bp_set_pin(n_sdc4, "DeathCauseId", "4")
    ctx._bp_wire(bel.find_then_pin(n_sdc4), bel.find_execute_pin(n_td4), "AI.TD4")
    ctx._bp_wire(as_p, bel.find_self_pin(n_td4), "AI.TD4P")
    # Survived sniffing (3.5s in Tutorial Step 5, 4.2s in Normal Patrol)! -> Retreat (State 4) + signal bTutorialGhostRetreated + Toast 12!
    n_sn_dur = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_sn_dur, "A", "3.5")
    ctx._bp_set_pin(n_sn_dur, "B", "4.2")
    ctx._bp_wire(is_t5_p, bel.find_input_pin(n_sn_dur, "bPickA"), "AI.SnDurP")
    n_bsurv = ed.add_branch_node()
    ctx._bp_wire_all([bel.find_else_pin(n_buh), p_uht, bel.find_else_pin(n_bbrch)], bel.find_execute_pin(n_bsurv), "AI.BrSurv")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", bel.find_output_pin(n_ssn, "Output_Get"), bel.find_result_pin(n_sn_dur), "AI.SnGE", ctx), bel.find_condition_pin(n_bsurv), "AI.CSurv")
    n_s4 = ed.add_set_member_variable_node("AIState")
    n_srt = ed.add_set_member_variable_node("RetreatTimer")
    n_stgr = ed.add_set_member_variable_node("bTutorialGhostRetreated", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_bsurv), bel.find_execute_pin(n_s4), "AI.ToRet")
    ctx._bp_set_pin(n_s4, "AIState", "4")
    ctx._bp_wire(bel.find_then_pin(n_s4), bel.find_execute_pin(n_srt), "AI.SetRT")
    ctx._bp_set_pin(n_srt, "RetreatTimer", "6.5")
    ctx._bp_wire(bel.find_then_pin(n_srt), bel.find_execute_pin(n_stgr), "AI.SetTGR")
    ctx._bp_wire(as_p, bel.find_self_pin(n_stgr), "AI.SetTGRP")
    ctx._bp_wire(is_t5_p, bel.find_input_pin(n_stgr, "bTutorialGhostRetreated"), "AI.SetTGRV")
    _set_toast_on_pawn(ed, bel, bel.find_then_pin(n_stgr), as_p, pawn_cls_path, "12", "4.8", "AI.T12", ctx)

    # State 4: Retreat to WP4 for 6.5s then resume Patrol (State 1)!
    p_ret = _move_grounded_toward(bel.find_else_pin(n_bs3), bel.find_result_pin(ed.add_get_member_variable_node("WP4")), "215.0", dt_p, "AI.RetMv")
    n_srt2 = ed.add_set_member_variable_node("RetreatTimer")
    ctx._bp_wire(p_ret, bel.find_execute_pin(n_srt2), "AI.DecRT")
    ctx._bp_wire(_math2(ed, bel, "Subtract_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("RetreatTimer")), dt_p, "AI.SubRT", ctx), bel.find_input_pin(n_srt2, "RetreatTimer"), "AI.RTV")
    n_bret = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_srt2), bel.find_execute_pin(n_bret), "AI.BrRet")
    ctx._bp_wire(_math2(ed, bel, "LessEqual_DoubleDouble", bel.find_output_pin(n_srt2, "Output_Get"), "0.0", "AI.RTLE", ctx), bel.find_condition_pin(n_bret), "AI.CRet")
    n_s1r = ed.add_set_member_variable_node("AIState")
    ctx._bp_wire(bel.find_then_pin(n_bret), bel.find_execute_pin(n_s1r), "AI.RetToPat")
    ctx._bp_set_pin(n_s1r, "AIState", "1")

    ctx._bp_assert_clean_compile(bp, "BP_LinSuqiuAI")
    ctx.asset_save_loaded(bp, only_if_is_dirty=False)
    return bp


# ---------------------------------------------------------------------------
# 4j. BP_TabooDirector_1F (Red-Lamp w/ [Space] Stomp + Opera w/ Look-Down + Blackout!)
# ---------------------------------------------------------------------------
def _build_taboo_director_1f_bp(
    ctx: Any,
    asset_tools: Any,
    bel: Any,
    bge: Any,
    pawn_cls_path: str,
    audio_map: Dict[str, Any],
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

    # Up to 4 capture-only actor refs (e.g. Light_Hero_1F_CaptureFlashlight tagged CaptureOnlyViewmodel)
    # hidden & destroyed cleanly on PIE BeginPlay so Editor Hero Shot 1 stays untouched while PIE has zero light leak!
    for i in range(4):
        ed.add_member_variable(f"CaptureOnlyActor_{i}", t_actor, "")
        bel.set_blueprint_variable_instance_editable(bp, f"CaptureOnlyActor_{i}", True)

    for vn, vt, vd in (
        ("bRedPhase1", t_bool, "false"),
        ("RedElapsed", t_float, "0.0"),
        ("RedVioAccum", t_float, "0.0"),
        ("bOperaRunning", t_bool, "false"),
        ("bOperaDone", t_bool, "false"),
        ("OperaCooldown", t_float, "26.0"),
        ("OperaElapsed", t_float, "0.0"),
        ("OperaVioAccum", t_float, "0.0"),
        ("bBlackoutRunning", t_bool, "false"),
        ("BreakerSound", t_sound, ""),
        ("WalkieSquelch", t_sound, ""),
    ):
        ed.add_member_variable(vn, vt, vd)
    bel.compile_blueprint(bp)

    cdo = unreal.get_default_object(bp.generated_class())
    if audio_map.get("SFX_Breaker_Throw") is not None:
        ctx.safe_set_prop(cdo, "BreakerSound", audio_map["SFX_Breaker_Throw"])
    if audio_map.get("SFX_Walkie_Squelch") is not None:
        ctx.safe_set_prop(cdo, "WalkieSquelch", audio_map["SFX_Walkie_Squelch"])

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

    # Stop all taboos cleanly if player dead or complete
    n_pf = ed.add_get_member_variable_node("bRuleFailed", pawn_cls_path)
    n_pc = ed.add_get_member_variable_node("bPatrolComplete", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_pf), "TD.PF")
    ctx._bp_wire(as_p, bel.find_self_pin(n_pc), "TD.PC")
    n_bal = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_cp), bel.find_execute_pin(n_bal), "TD.BrAl")
    ctx._bp_wire(_not_b(ed, bel, _math2(ed, bel, "BooleanOR", bel.find_result_pin(n_pf), bel.find_result_pin(n_pc), "TD.End", ctx), "TD.Al", ctx), bel.find_condition_pin(n_bal), "TD.CAl")
    # If dead/complete -> stop Opera audio cleanly
    n_stop_op0 = ed.add_call_function_node("/Script/Engine.AudioComponent.Stop")
    ctx._bp_wire(bel.find_else_pin(n_bal), bel.find_execute_pin(n_stop_op0), "TD.StopOp0")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("OperaRadioAudio")), bel.find_self_pin(n_stop_op0), "TD.StopOp0S")

    cur = [bel.find_then_pin(n_bal)]

    # --- SECTION A: RED-LAMP TABOO (Phase 1: Red Glow -> Hold Still + [F] Off -> Phase 2: Wait for [Space] Stomp!) ---
    # A1) Did player just stomp to resolve Phase 2 (Pawn.bStompResolvedRedLamp)?
    n_gsr = ed.add_get_member_variable_node("bStompResolvedRedLamp", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gsr), "TD.GSR")
    n_bsr = ed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_bsr), "TD.BrSR")
    ctx._bp_wire(bel.find_result_pin(n_gsr), bel.find_condition_pin(n_bsr), "TD.CSR")
    n_csr = ed.add_set_member_variable_node("bStompResolvedRedLamp", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_bsr), bel.find_execute_pin(n_csr), "TD.ClrSR")
    ctx._bp_wire(as_p, bel.find_self_pin(n_csr), "TD.ClrSRP")
    ctx._bp_set_pin(n_csr, "bStompResolvedRedLamp", "false")
    sr_show = _toggle_corridor_lights([bel.find_then_pin(n_csr)], "false", "TD.SRShow")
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
    rl_hid = _toggle_corridor_lights([bel.find_then_pin(n_spst)], "true", "TD.RLHid")
    n_rlsnd = ed.add_call_function_node("/Script/Engine.GameplayStatics.PlaySound2D")
    ctx._bp_wire_all(rl_hid, bel.find_execute_pin(n_rlsnd), "TD.RLSnd")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("WalkieSquelch")), bel.find_input_pin(n_rlsnd, "Sound"), "TD.RLS")
    ctx._bp_set_pin(n_rlsnd, "VolumeMultiplier", "0.90")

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

    # Violation check (after 1.8s grace: Flashlight ON || Speed > 55)
    # In Tutorial Mode (bTutorialActive): non-lethal warning (Toast 22) instead of instant Death!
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
    # Tutorial Safety Shield: show Toast 22 and let the 6.0s drill finish safely!
    p_rvt = _set_toast_on_pawn(ed, bel, bel.find_then_pin(n_brv_t), as_p, pawn_cls_path, "22", "2.8", "TD.T22", ctx)
    n_srv = ed.add_set_member_variable_node("RedVioAccum")
    ctx._bp_wire(bel.find_else_pin(n_brv_t), bel.find_execute_pin(n_srv), "TD.IncRV")
    ctx._bp_wire(_math2(ed, bel, "Add_DoubleDouble", bel.find_result_pin(ed.add_get_member_variable_node("RedVioAccum")), dt_p, "TD.AddRV", ctx), bel.find_input_pin(n_srv, "RedVioAccum"), "TD.RVVal")
    n_brf = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_srv), bel.find_execute_pin(n_brf), "TD.BrRF")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", bel.find_output_pin(n_srv, "Output_Get"), "0.95", "TD.RVGE", ctx), bel.find_condition_pin(n_brf), "TD.CRF")
    n_srp0_f = ed.add_set_member_variable_node("bRedPhase1")
    ctx._bp_wire(bel.find_then_pin(n_brf), bel.find_execute_pin(n_srp0_f), "TD.RFOff")
    ctx._bp_set_pin(n_srp0_f, "bRedPhase1", "false")
    rf_z = _set_red_lights([bel.find_then_pin(n_srp0_f)], "0.0", "TD.RFZ")
    n_sdc3 = ed.add_set_member_variable_node("DeathCauseId", pawn_cls_path)
    n_td3 = ed.add_call_function_node(f"{pawn_cls_path}.TriggerDeath")
    ctx._bp_wire_all(rf_z, bel.find_execute_pin(n_sdc3), "TD.DC3")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sdc3), "TD.DC3P")
    ctx._bp_set_pin(n_sdc3, "DeathCauseId", "3")
    ctx._bp_wire(bel.find_then_pin(n_sdc3), bel.find_execute_pin(n_td3), "TD.TD3")
    ctx._bp_wire(as_p, bel.find_self_pin(n_td3), "TD.TD3P")

    # Survived (6.0s in Tutorial Step 4 drill, 4.8s in Normal Patrol) -> extinguish blood-red light & enter Stage 2 (Await [Space] Stomp!)
    n_rdur = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.SelectFloat")
    ctx._bp_set_pin(n_rdur, "A", "6.0")
    ctx._bp_set_pin(n_rdur, "B", "4.8")
    ctx._bp_wire(bel.find_result_pin(n_rtut), bel.find_input_pin(n_rdur, "bPickA"), "TD.RDurP")
    n_brst2 = ed.add_branch_node()
    ctx._bp_wire_all([bel.find_else_pin(n_brvio), p_rvt], bel.find_execute_pin(n_brst2), "TD.BrSt2")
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

    # --- SECTION B: BLACKOUT EVENT (Rule 5: Cuts all corridor lights until 104户 knocked 3x w/ [R]!) ---
    n_gtbo = ed.add_get_member_variable_node("bTriggerBlackout", pawn_cls_path)
    n_gbod = ed.add_get_member_variable_node("bBlackoutDone", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gtbo), "TD.GTBO")
    ctx._bp_wire(as_p, bel.find_self_pin(n_gbod), "TD.GBOD")
    st_bo = _math2(ed, bel, "BooleanAND", _math2(ed, bel, "BooleanAND", bel.find_result_pin(n_gtbo), _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bBlackoutRunning")), "TD.NotBOR", ctx), "TD.SBO1", ctx), _not_b(ed, bel, bel.find_result_pin(n_gbod), "TD.NotBOD", ctx), "TD.SBO2", ctx)
    n_bsbo = ed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_bsbo), "TD.BrSBO")
    ctx._bp_wire(st_bo, bel.find_condition_pin(n_bsbo), "TD.CSBO")
    n_ctbo = ed.add_set_member_variable_node("bTriggerBlackout", pawn_cls_path)
    n_sbor = ed.add_set_member_variable_node("bBlackoutRunning")
    n_spbo = ed.add_set_member_variable_node("bBlackoutActive", pawn_cls_path)
    ctx._bp_wire(bel.find_then_pin(n_bsbo), bel.find_execute_pin(n_ctbo), "TD.CTBO")
    ctx._bp_wire(as_p, bel.find_self_pin(n_ctbo), "TD.CTBOP")
    ctx._bp_set_pin(n_ctbo, "bTriggerBlackout", "false")
    ctx._bp_wire(bel.find_then_pin(n_ctbo), bel.find_execute_pin(n_sbor), "TD.BOR1")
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

    # Restore corridor lights once Pawn.bBlackoutActive becomes false (104户 knocked & coughed!)
    n_gpbo = ed.add_get_member_variable_node("bBlackoutActive", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_gpbo), "TD.GPBO")
    n_bbo_end = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bsbo), bel.find_execute_pin(n_bbo_end), "TD.BrBOE")
    ctx._bp_wire(_math2(ed, bel, "BooleanAND", bel.find_result_pin(ed.add_get_member_variable_node("bBlackoutRunning")), _not_b(ed, bel, bel.find_result_pin(n_gpbo), "TD.NotPBO", ctx), "TD.BOE", ctx), bel.find_condition_pin(n_bbo_end), "TD.CBOE")
    n_sbor0 = ed.add_set_member_variable_node("bBlackoutRunning")
    ctx._bp_wire(bel.find_then_pin(n_bbo_end), bel.find_execute_pin(n_sbor0), "TD.BOR0")
    ctx._bp_set_pin(n_sbor0, "bBlackoutRunning", "false")
    bo_sh = _toggle_corridor_lights([bel.find_then_pin(n_sbor0)], "false", "TD.BOSh")
    cur = [bel.find_then_pin(n_bos), bel.find_else_pin(n_bbo_end)] + bo_sh

    # --- SECTION C: OPERA SINGING TABOO (Rule 4: Look DOWN Pitch < -22deg OR Hide in Wardrobe!) ---
    # Countdown OperaCooldown once player verified >=1 meter & no other taboo active & !bOperaDone
    n_glin = ed.add_get_member_variable_node("bLinSuqiuActive", pawn_cls_path)
    n_grla = ed.add_get_member_variable_node("bRedLampActive", pawn_cls_path)
    ctx._bp_wire(as_p, bel.find_self_pin(n_glin), "TD.GLin")
    ctx._bp_wire(as_p, bel.find_self_pin(n_grla), "TD.GRLA")
    busy_o = _math2(ed, bel, "BooleanOR", _math2(ed, bel, "BooleanOR", bel.find_result_pin(n_grla), bel.find_result_pin(n_gpbo), "TD.Busy0", ctx), bel.find_result_pin(n_rtut), "TD.Busy", ctx)
    can_op = _math2(ed, bel, "BooleanAND", _math2(ed, bel, "BooleanAND", bel.find_result_pin(n_glin), _not_b(ed, bel, busy_o, "TD.NotB", ctx), "TD.CO1", ctx), _not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bOperaDone")), "TD.NotOD", ctx), "TD.CO2", ctx)
    n_bop_m = ed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_bop_m), "TD.BrOpM")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bOperaRunning")), bel.find_condition_pin(n_bop_m), "TD.COpR")

    # Not running -> tick OperaCooldown if can_op -> start OperaRadioAudio!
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
    ctx._bp_wire(bel.find_then_pin(n_spop1), bel.find_execute_pin(n_plop), "TD.PlOp")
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
    n_sopr0_f = ed.add_set_member_variable_node("bOperaRunning")
    n_stop_of = ed.add_call_function_node("/Script/Engine.AudioComponent.Stop")
    n_sdc6 = ed.add_set_member_variable_node("DeathCauseId", pawn_cls_path)
    n_td6 = ed.add_call_function_node(f"{pawn_cls_path}.TriggerDeath")
    ctx._bp_wire(bel.find_then_pin(n_bof), bel.find_execute_pin(n_sopr0_f), "TD.OFOff")
    ctx._bp_set_pin(n_sopr0_f, "bOperaRunning", "false")
    ctx._bp_wire(bel.find_then_pin(n_sopr0_f), bel.find_execute_pin(n_stop_of), "TD.OFStp")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("OperaRadioAudio")), bel.find_self_pin(n_stop_of), "TD.OFStpS")
    ctx._bp_wire(bel.find_then_pin(n_stop_of), bel.find_execute_pin(n_sdc6), "TD.DC6")
    ctx._bp_wire(as_p, bel.find_self_pin(n_sdc6), "TD.DC6P")
    ctx._bp_set_pin(n_sdc6, "DeathCauseId", "6")
    ctx._bp_wire(bel.find_then_pin(n_sdc6), bel.find_execute_pin(n_td6), "TD.TD6")
    ctx._bp_wire(as_p, bel.find_self_pin(n_td6), "TD.TD6P")

    # Survived 6.2s looking down / hiding -> Opera fades out + Toast 5!
    n_bosv = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_bovio), bel.find_execute_pin(n_bosv), "TD.BrOSv")
    ctx._bp_wire(_math2(ed, bel, "GreaterEqual_DoubleDouble", oe_now, "6.2", "TD.OE62", ctx), bel.find_condition_pin(n_bosv), "TD.COSv")
    n_sopr0_s = ed.add_set_member_variable_node("bOperaRunning")
    n_sopd1 = ed.add_set_member_variable_node("bOperaDone")
    n_spop0 = ed.add_set_member_variable_node("bOperaActive", pawn_cls_path)
    n_stop_os = ed.add_call_function_node("/Script/Engine.AudioComponent.Stop")
    ctx._bp_wire(bel.find_then_pin(n_bosv), bel.find_execute_pin(n_sopr0_s), "TD.OSOff")
    ctx._bp_set_pin(n_sopr0_s, "bOperaRunning", "false")
    ctx._bp_wire(bel.find_then_pin(n_sopr0_s), bel.find_execute_pin(n_sopd1), "TD.OSDn")
    ctx._bp_set_pin(n_sopd1, "bOperaDone", "true")
    ctx._bp_wire(bel.find_then_pin(n_sopd1), bel.find_execute_pin(n_spop0), "TD.OSPA")
    ctx._bp_wire(as_p, bel.find_self_pin(n_spop0), "TD.OSPAP")
    ctx._bp_set_pin(n_spop0, "bOperaActive", "false")
    ctx._bp_wire(bel.find_then_pin(n_spop0), bel.find_execute_pin(n_stop_os), "TD.OSStp")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("OperaRadioAudio")), bel.find_self_pin(n_stop_os), "TD.OSStpS")
    _set_toast_on_pawn(ed, bel, bel.find_then_pin(n_stop_os), as_p, pawn_cls_path, "5", "4.8", "TD.T5", ctx)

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
      - Step 3: Cool key-table & amber foyer-meter beacons + Tutorial Safety Shield -> completes after checking 1 meter.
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
                ctx.safe_set_prop(cue_l, "attenuation_radius", 380.0)
                ctx.safe_set_prop(cue_l, "cast_shadows", False)
                ctx.safe_set_prop(cue_l, "volumetric_scattering_intensity", 2.2)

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
        ("bStep4Started", t_bool, "false", False),
        ("bStep5Started", t_bool, "false", False),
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

    n_bact = ed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_cp), bel.find_execute_pin(n_bact), "Tut.BrAct")
    ctx._bp_wire(_pget("bTutorialActive", "Act"), bel.find_condition_pin(n_bact), "Tut.CAct")

    # Inactive -> extinguish environmental TutCueLight cleanly
    n_cl_off = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
    ctx._bp_wire(bel.find_else_pin(n_bact), bel.find_execute_pin(n_cl_off), "Tut.LOff")
    ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("TutCueLight")), bel.find_self_pin(n_cl_off), "Tut.LOffS")
    ctx._bp_set_pin(n_cl_off, "NewIntensity", "0.0")

    # Helper to position & gently pulse TutCueLight at a world landmark!
    t_now = bel.find_result_pin(ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.GetGameTimeInSeconds"))
    n_sin = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Sin")
    ctx._bp_wire(_math2(ed, bel, "Multiply_DoubleDouble", t_now, "3.2", "Tut.PT", ctx), bel.find_input_pin(n_sin, "A"), "Tut.Sin")
    pulse_int = _math2(ed, bel, "Add_DoubleDouble", _math2(ed, bel, "Multiply_DoubleDouble", bel.find_result_pin(n_sin), "14.0", "Tut.PA", ctx), "36.0", "Tut.PV", ctx)

    def _move_cue_light(in_exec: Any, loc_var: str, inten_pin_or_str: Any, tag: str) -> Any:
        n_sl = ed.add_call_function_node("/Script/Engine.SceneComponent.K2_SetWorldLocation")
        ctx._bp_wire(in_exec, bel.find_execute_pin(n_sl), f"{tag}.Loc")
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
    # Fire non-lethal Red-Lamp Taboo once!
    n_b4_st = ed.add_branch_node()
    ctx._bp_wire(p_s4, bel.find_execute_pin(n_b4_st), "Tut.Br4St")
    ctx._bp_wire(_not_b(ed, bel, bel.find_result_pin(ed.add_get_member_variable_node("bStep4Started")), "Tut.Not4St", ctx), bel.find_condition_pin(n_b4_st), "Tut.C4St")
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
    # Complete Step 4 once player stomps [Space] after red clears!
    n_b4_ok = ed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_b4_st), bel.find_execute_pin(n_b4_ok), "Tut.Br4Ok")
    ctx._bp_wire(_pget("bTutorialStompedAfterRed", "St4"), bel.find_condition_pin(n_b4_ok), "Tut.C4Ok")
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
        ("RecBadgeTex", "rec_badge"),
        ("ClipboardTex", "clipboard_1f"),
        ("NoteTex", "note_1f"),
        ("WardrobeSlitsTex", "wardrobe_slits"),
        ("BannerRedTex", "banner_redlamp"),
        ("BannerStompTex", "banner_stomp"),
        ("BannerOperaTex", "banner_opera"),
        ("BannerBlackoutTex", "banner_blackout"),
        ("KnockPromptTex", "knock_prompt"),
        ("CompleteCardTex", "complete_card"),
        ("BadgeKeyYesTex", "badge_key_yes"),
        ("BadgeKeyNoTex", "badge_key_no"),
        ("BadgeNoteYesTex", "badge_note_yes"),
        ("BadgeNoteNoTex", "badge_note_no"),
        ("BadgeRetroOnTex", "badge_retro_on"),
        ("BadgeRetroOffTex", "badge_retro_off"),
    ]
    for i in range(5):
        hud_var_map.append((f"ProgTex_{i}", f"prog_{i}"))
    for i in range(4):
        hud_var_map.append((f"MeterTex_{i}", f"meter_{i}"))
    for i in range(1, 4):
        hud_var_map.append((f"WalkieCallTex_{i}", f"walkie_call_{i}"))
    for i in range(1, 10):
        hud_var_map.append((f"WalkieReplyTex_{i}", f"walkie_reply_{i}"))
    for i in range(1, 9):
        hud_var_map.append((f"PromptTex_{i}", f"prompt_{i}"))
    for i in range(1, 26):
        hud_var_map.append((f"ToastTex_{i}", f"toast_{i}"))
    for i in range(1, 6):
        hud_var_map.append((f"TutStepTex_{i}", f"tut_step_{i}"))
    hud_var_map.append(("TutCompleteTex", "tut_complete"))
    for i in range(1, 7):
        hud_var_map.append((f"DeathTex_{i}", f"death_{i}"))

    for vname, _tkey in hud_var_map:
        hed.add_member_variable(vname, t_tex, "")
    hed.add_member_variable("PausePanelTex", t_tex, "")
    hed.add_member_variable("PauseSkipTutTex", t_tex, "")
    pause_set_vars = build_game_framework.add_settings_hud_texture_vars(hed, bel)
    bel.compile_blueprint(hud_bp)

    hud_cdo = unreal.get_default_object(hud_bp.generated_class())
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

    # Cast Owning Pawn -> BP_PTPlayerPawn
    n_own = hed.add_call_function_node("/Script/Engine.HUD.GetOwningPawn")
    n_hcp = bel.create_node_from_reference(heg, f"cast {pawn_cls_path}", unreal.Vector2D(0, 0))
    ctx._bp_wire(bel.find_then_pin(n_draw), bel.find_execute_pin(n_hcp), "HUD.CastP")
    ctx._bp_wire(bel.find_result_pin(n_own), bel.find_input_pin(n_hcp, "Object"), "HUD.OwnP")
    as_hp = ctx._bp_cast_obj_pin(n_hcp)

    def _pget(vname: str, tag: str) -> Any:
        ng = hed.add_get_member_variable_node(vname, pawn_cls_path)
        ctx._bp_wire(as_hp, bel.find_self_pin(ng), f"HUD.{tag}")
        return bel.find_result_pin(ng)

    # 1) Wardrobe Slitted Peephole Overlay + Live Breath Bar (drawn UNDER HUD badges if bInWardrobe!)
    n_bwd = hed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_hcp), bel.find_execute_pin(n_bwd), "HUD.BrWd")
    ctx._bp_wire(_pget("bInWardrobe", "InWd"), bel.find_condition_pin(n_bwd), "HUD.CWd")
    p_wd = build_game_framework._hud_draw_tex_norm(
        hed, bel, bel.find_then_pin(n_bwd), "WardrobeSlitsTex", fx_p, fy_p,
        0.0, 0.0, 1.0, 1.0, "(R=1.0,G=1.0,B=1.0,A=0.98)", "HUD.WdSlit", ctx,
    )
    # Live Breath Bar inside wardrobe trough (x=504..856/1280 -> 0.394..0.669, y=644/720 -> 0.894)
    br_p = _pget("BreathRemaining", "Breath")
    br_w = _math2(hed, bel, "Multiply_DoubleDouble", _math2(hed, bel, "Multiply_DoubleDouble", fx_p, "0.274", "HUD.BrW1", ctx), _math2(hed, bel, "Divide_DoubleDouble", br_p, "100.0", "HUD.BrPct", ctx), "HUD.BrW", ctx)
    n_bbar = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
    ctx._bp_wire(p_wd, bel.find_execute_pin(n_bbar), "HUD.BrBar")
    ctx._bp_wire(_math2(hed, bel, "Multiply_DoubleDouble", fx_p, "0.394", "HUD.BrX", ctx), bel.find_input_pin(n_bbar, "ScreenX"), "HUD.BrSX")
    ctx._bp_wire(_math2(hed, bel, "Multiply_DoubleDouble", fy_p, "0.894", "HUD.BrY", ctx), bel.find_input_pin(n_bbar, "ScreenY"), "HUD.BrSY")
    ctx._bp_wire(br_w, bel.find_input_pin(n_bbar, "ScreenW"), "HUD.BrSW")
    ctx._bp_wire(_math2(hed, bel, "Multiply_DoubleDouble", fy_p, "0.022", "HUD.BrH", ctx), bel.find_input_pin(n_bbar, "ScreenH"), "HUD.BrSH")
    ctx._bp_set_pin(n_bbar, "RectColor", "(R=0.42,G=0.78,B=0.94,A=0.92)")
    cur = [bel.find_then_pin(n_bbar), bel.find_else_pin(n_bwd)]

    # 2) Top-left REC Badge + live 540p Retro / Native Lumen Mini Badge + Center Crosshair Dot
    n_rec = ctx._bp_hud_draw_tex(hed, bel, "RecBadgeTex", "20.0", "18.0", "468.0", "82.0", "(R=1.0,G=1.0,B=1.0,A=0.93)")
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_rec), "HUD.Rec")
    n_br5 = hed.add_branch_node()
    ctx._bp_wire(bel.find_then_pin(n_rec), bel.find_execute_pin(n_br5), "HUD.BrR5")
    ctx._bp_wire(_pget("bRetro540p", "R540"), bel.find_condition_pin(n_br5), "HUD.CR5")
    n_r_on = ctx._bp_hud_draw_tex(hed, bel, "BadgeRetroOnTex", "20.0", "104.0", "116.0", "26.0", "(R=1.0,G=1.0,B=1.0,A=0.90)")
    n_r_off = ctx._bp_hud_draw_tex(hed, bel, "BadgeRetroOffTex", "20.0", "104.0", "116.0", "26.0", "(R=1.0,G=1.0,B=1.0,A=0.90)")
    ctx._bp_wire(bel.find_then_pin(n_br5), bel.find_execute_pin(n_r_on), "HUD.ROn")
    ctx._bp_wire(bel.find_else_pin(n_br5), bel.find_execute_pin(n_r_off), "HUD.ROff")
    # 2b) Dynamic Smart Crosshair: crisp 3x3 ivory dot -> expands into 12x12 amber-ivory focus ring + 6x6 warm core when interactable in range!
    has_tgt = _math2(
        hed, bel, "BooleanOR",
        _math2(hed, bel, "Greater_IntInt", _pget("ActivePromptId", "CrPr"), "0", "HUD.CrPrGT", ctx),
        _pget("bKnockPromptActive", "CrKnk"),
        "HUD.HasTgt", ctx,
    )
    n_bcr = hed.add_branch_node()
    ctx._bp_wire_all([bel.find_then_pin(n_r_on), bel.find_then_pin(n_r_off)], bel.find_execute_pin(n_bcr), "HUD.BrCr")
    ctx._bp_wire(has_tgt, bel.find_condition_pin(n_bcr), "HUD.CCr")

    # Focused state: crisp amber-ivory hollow focus ring (4 thin 1.5px edges around center) + warm 4x4 center pip!
    ring_col = "(R=0.96,G=0.78,B=0.44,A=0.92)"
    p_rf = bel.find_then_pin(n_bcr)
    for rx_off, ry_off, rw, rh, rtag in (
        ("-6.0", "-6.0", "12.0", "1.5", "Top"),
        ("-6.0", "4.5", "12.0", "1.5", "Bot"),
        ("-6.0", "-6.0", "1.5", "12.0", "Left"),
        ("4.5", "-6.0", "1.5", "12.0", "Right"),
    ):
        nr = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
        ctx._bp_wire(p_rf, bel.find_execute_pin(nr), f"HUD.CrR.{rtag}")
        ctx._bp_wire(_math2(hed, bel, "Add_DoubleDouble", hx_p, rx_off, f"HUD.CrRX.{rtag}", ctx), bel.find_input_pin(nr, "ScreenX"), f"HUD.CrRSX.{rtag}")
        ctx._bp_wire(_math2(hed, bel, "Add_DoubleDouble", hy_p, ry_off, f"HUD.CrRY.{rtag}", ctx), bel.find_input_pin(nr, "ScreenY"), f"HUD.CrRSY.{rtag}")
        ctx._bp_set_pin(nr, "ScreenW", rw)
        ctx._bp_set_pin(nr, "ScreenH", rh)
        ctx._bp_set_pin(nr, "RectColor", ring_col)
        p_rf = bel.find_then_pin(nr)
    n_fdot = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
    ctx._bp_wire(p_rf, bel.find_execute_pin(n_fdot), "HUD.FDot")
    ctx._bp_wire(_math2(hed, bel, "Subtract_DoubleDouble", hx_p, "2.0", "HUD.FDX", ctx), bel.find_input_pin(n_fdot, "ScreenX"), "HUD.FDSX")
    ctx._bp_wire(_math2(hed, bel, "Subtract_DoubleDouble", hy_p, "2.0", "HUD.FDY", ctx), bel.find_input_pin(n_fdot, "ScreenY"), "HUD.FDSY")
    ctx._bp_set_pin(n_fdot, "ScreenW", "4.0")
    ctx._bp_set_pin(n_fdot, "ScreenH", "4.0")
    ctx._bp_set_pin(n_fdot, "RectColor", "(R=1.0,G=0.88,B=0.62,A=0.96)")

    # Idle state: clean 3x3 subtle ivory dot
    n_dot = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
    ctx._bp_wire(bel.find_else_pin(n_bcr), bel.find_execute_pin(n_dot), "HUD.Dot")
    ctx._bp_wire(_math2(hed, bel, "Subtract_DoubleDouble", hx_p, "1.5", "HUD.DX", ctx), bel.find_input_pin(n_dot, "ScreenX"), "HUD.DSX")
    ctx._bp_wire(_math2(hed, bel, "Subtract_DoubleDouble", hy_p, "1.5", "HUD.DY", ctx), bel.find_input_pin(n_dot, "ScreenY"), "HUD.DSY")
    ctx._bp_set_pin(n_dot, "ScreenW", "3.0")
    ctx._bp_set_pin(n_dot, "ScreenH", "3.0")
    ctx._bp_set_pin(n_dot, "RectColor", "(R=0.94,G=0.90,B=0.84,A=0.72)")

    # 3) Top-right Progress Strip (0/4..4/4) + Live Battery Bar + Live Stamina Bar
    px_p = _math2(hed, bel, "Subtract_DoubleDouble", fx_p, "366.0", "HUD.PX", ctx)
    cur = ctx._bp_hud_draw_by_int_id(
        hed, bel, [bel.find_then_pin(n_fdot), bel.find_then_pin(n_dot)], _pget("MetersChecked", "MC"),
        [(i, f"ProgTex_{i}") for i in range(5)],
        px_p, "18.0", "346.0", "104.0", tint="(R=1.0,G=1.0,B=1.0,A=0.94)", tag="Prog",
    )
    # Battery bar (x = fx - 291, y = 73, maxW = 250, h = 10)
    bx_p = _math2(hed, bel, "Subtract_DoubleDouble", fx_p, "291.0", "HUD.BX", ctx)
    bat_p = _pget("FlashlightBattery", "Bat")
    bat_w = _math2(hed, bel, "Multiply_DoubleDouble", bat_p, "2.50", "HUD.BW", ctx)
    n_bblo = hed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_bblo), "HUD.BrBLo")
    ctx._bp_wire(_math2(hed, bel, "Less_DoubleDouble", bat_p, "15.0", "HUD.BLo", ctx), bel.find_condition_pin(n_bblo), "HUD.CBLo")
    n_bb1 = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
    n_bb2 = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
    for bn, bc, bp_in in (
        (n_bb1, "(R=0.94,G=0.18,B=0.16,A=0.94)", bel.find_then_pin(n_bblo)),
        (n_bb2, "(R=0.88,G=0.76,B=0.42,A=0.92)", bel.find_else_pin(n_bblo)),
    ):
        ctx._bp_wire(bp_in, bel.find_execute_pin(bn), "HUD.BBar")
        ctx._bp_wire(bx_p, bel.find_input_pin(bn, "ScreenX"), "HUD.BBX")
        ctx._bp_set_pin(bn, "ScreenY", "73.0")
        ctx._bp_wire(bat_w, bel.find_input_pin(bn, "ScreenW"), "HUD.BBW")
        ctx._bp_set_pin(bn, "ScreenH", "10.0")
        ctx._bp_set_pin(bn, "RectColor", bc)
    # Stamina bar (x = fx - 291, y = 94, maxW = 250, h = 10)
    st_p = _pget("Stamina", "Stam")
    st_w = _math2(hed, bel, "Multiply_DoubleDouble", st_p, "2.50", "HUD.SW", ctx)
    n_bstx = hed.add_branch_node()
    ctx._bp_wire_all([bel.find_then_pin(n_bb1), bel.find_then_pin(n_bb2)], bel.find_execute_pin(n_bstx), "HUD.BrStX")
    ctx._bp_wire(_pget("bStaminaExhausted", "StEx"), bel.find_condition_pin(n_bstx), "HUD.CStX")
    n_sb1 = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
    n_sb2 = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
    for bn, bc, bp_in in (
        (n_sb1, "(R=0.92,G=0.34,B=0.22,A=0.92)", bel.find_then_pin(n_bstx)),
        (n_sb2, "(R=0.46,G=0.78,B=0.86,A=0.90)", bel.find_else_pin(n_bstx)),
    ):
        ctx._bp_wire(bp_in, bel.find_execute_pin(bn), "HUD.SBar")
        ctx._bp_wire(bx_p, bel.find_input_pin(bn, "ScreenX"), "HUD.SBX")
        ctx._bp_set_pin(bn, "ScreenY", "94.0")
        ctx._bp_wire(st_w, bel.find_input_pin(bn, "ScreenW"), "HUD.SBW")
        ctx._bp_set_pin(bn, "ScreenH", "10.0")
        ctx._bp_set_pin(bn, "RectColor", bc)
    cur = [bel.find_then_pin(n_sb1), bel.find_then_pin(n_sb2)]

    # 4) Taboo Banners (RedLampStage 1 -> Crimson Edge + RedBanner; Stage 2 -> StompBanner; Opera; Blackout)
    ban_x = _math2(hed, bel, "Subtract_DoubleDouble", hx_p, "320.0", "HUD.BanX", ctx)
    rl_st = _pget("RedLampStage", "RLSt")
    n_brl1 = hed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_brl1), "HUD.BrRL1")
    ctx._bp_wire(_math2(hed, bel, "EqualEqual_IntInt", rl_st, "1", "HUD.RL1", ctx), bel.find_condition_pin(n_brl1), "HUD.CRL1")
    # 4 crimson screen edge strips + RedBanner
    p_rl = bel.find_then_pin(n_brl1)
    for rx, ry, rw, rh, etag in (
        (0.0, 0.0, 1.0, 0.022, "E0"),
        (0.0, 0.978, 1.0, 0.022, "E1"),
        (0.0, 0.0, 0.014, 1.0, "E2"),
        (0.986, 0.0, 0.014, 1.0, "E3"),
    ):
        p_rl = build_game_framework._hud_draw_rect_norm(hed, bel, p_rl, fx_p, fy_p, rx, ry, rw, rh, "(R=0.76,G=0.04,B=0.04,A=0.48)", f"RLV.{etag}", ctx)
    n_drb = ctx._bp_hud_draw_tex(hed, bel, "BannerRedTex", ban_x, "112.0", "640.0", "76.0", "(R=1.0,G=1.0,B=1.0,A=0.96)")
    ctx._bp_wire(p_rl, bel.find_execute_pin(n_drb), "HUD.DRB")

    n_brl2 = hed.add_branch_node()
    ctx._bp_wire(bel.find_else_pin(n_brl1), bel.find_execute_pin(n_brl2), "HUD.BrRL2")
    ctx._bp_wire(_math2(hed, bel, "EqualEqual_IntInt", rl_st, "2", "HUD.RL2", ctx), bel.find_condition_pin(n_brl2), "HUD.CRL2")
    n_dstb = ctx._bp_hud_draw_tex(hed, bel, "BannerStompTex", ban_x, "112.0", "640.0", "76.0", "(R=1.0,G=1.0,B=1.0,A=0.96)")
    ctx._bp_wire(bel.find_then_pin(n_brl2), bel.find_execute_pin(n_dstb), "HUD.DStB")

    n_bop = hed.add_branch_node()
    ctx._bp_wire_all([bel.find_then_pin(n_drb), bel.find_then_pin(n_dstb), bel.find_else_pin(n_brl2)], bel.find_execute_pin(n_bop), "HUD.BrOp")
    ctx._bp_wire(_pget("bOperaActive", "OpAct"), bel.find_condition_pin(n_bop), "HUD.COp")
    n_dop = ctx._bp_hud_draw_tex(hed, bel, "BannerOperaTex", ban_x, "112.0", "640.0", "76.0", "(R=1.0,G=1.0,B=1.0,A=0.96)")
    ctx._bp_wire(bel.find_then_pin(n_bop), bel.find_execute_pin(n_dop), "HUD.DOp")

    n_bbo = hed.add_branch_node()
    ctx._bp_wire_all([bel.find_then_pin(n_dop), bel.find_else_pin(n_bop)], bel.find_execute_pin(n_bbo), "HUD.BrBO")
    ctx._bp_wire(_pget("bBlackoutActive", "BOAct"), bel.find_condition_pin(n_bbo), "HUD.CBO")
    n_dbo = ctx._bp_hud_draw_tex(hed, bel, "BannerBlackoutTex", ban_x, "112.0", "640.0", "76.0", "(R=1.0,G=1.0,B=1.0,A=0.96)")
    ctx._bp_wire(bel.find_then_pin(n_bbo), bel.find_execute_pin(n_dbo), "HUD.DBO")
    cur = [bel.find_then_pin(n_dbo), bel.find_else_pin(n_bbo)]

    # 4b) Minimal Top-Strip Diegetic Tutorial Guidance Cards (Steps 1..5 + Step 6 Graduation Banner)
    tut_x = _math2(hed, bel, "Subtract_DoubleDouble", hx_p, "370.0", "HUD.TutX", ctx)
    cur = ctx._bp_hud_draw_by_int_id(
        hed, bel, cur, _pget("TutorialStep", "TutSt"),
        [(i, f"TutStepTex_{i}") for i in range(1, 6)] + [(6, "TutCompleteTex")],
        tut_x, "196.0", "740.0", "64.0", tint="(R=1.0,G=1.0,B=1.0,A=0.96)", tag="TutStrip",
    )

    # 5) CH-04 Non-Blocking Walkie-Talkie Call (1..3) & Director He Replies (1..9)
    wk_x = _math2(hed, bel, "Subtract_DoubleDouble", hx_p, "350.0", "HUD.WkX", ctx)
    wk_y = _math2(hed, bel, "Multiply_DoubleDouble", fy_p, "0.78", "HUD.WkY", ctx)
    cur = ctx._bp_hud_draw_by_int_id(
        hed, bel, cur, _pget("WalkieStage", "WkSt"),
        [(i, f"WalkieCallTex_{i}") for i in range(1, 4)],
        wk_x, wk_y, "700.0", "106.0", tint="(R=1.0,G=1.0,B=1.0,A=0.96)", tag="WalkieCall",
    )
    cur = ctx._bp_hud_draw_by_int_id(
        hed, bel, cur, _pget("WalkieReplyId", "WkRid"),
        [(i, f"WalkieReplyTex_{i}") for i in range(1, 10)],
        wk_x, wk_y, "700.0", "68.0", tint="(R=1.0,G=1.0,B=1.0,A=0.96)", tag="WalkieReply",
    )

    # 6) 4 Real Meter Box Close-Up Cards (mid-left when bInspectingMeter!)
    n_bmi = hed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_bmi), "HUD.BrMI")
    ctx._bp_wire(_pget("bInspectingMeter", "InspM"), bel.find_condition_pin(n_bmi), "HUD.CMI")
    my_p = _math2(hed, bel, "Subtract_DoubleDouble", hy_p, "172.0", "HUD.MY", ctx)
    mi_outs = ctx._bp_hud_draw_by_int_id(
        hed, bel, [bel.find_then_pin(n_bmi)], _pget("CurrentMeterIndex", "CMIdx"),
        [(i, f"MeterTex_{i}") for i in range(4)],
        "28.0", my_p, "490.0", "348.0", tint="(R=1.0,G=1.0,B=1.0,A=0.97)", tag="MeterCard",
    )
    cur = mi_outs + [bel.find_else_pin(n_bmi)]

    # 7) Context [E] Prompts (1..8) + Resident Door [R] Knock Prompt
    pr_x = _math2(hed, bel, "Subtract_DoubleDouble", hx_p, "205.0", "HUD.PrX", ctx)
    pr_y = _math2(hed, bel, "Multiply_DoubleDouble", fy_p, "0.68", "HUD.PrY", ctx)
    cur = ctx._bp_hud_draw_by_int_id(
        hed, bel, cur, _pget("ActivePromptId", "PrId"),
        [(i, f"PromptTex_{i}") for i in range(1, 9)],
        pr_x, pr_y, "410.0", "48.0", tint="(R=1.0,G=1.0,B=1.0,A=0.95)", tag="Prompt",
    )
    n_bkp = hed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_bkp), "HUD.BrKP")
    ctx._bp_wire(_pget("bKnockPromptActive", "KPAct"), bel.find_condition_pin(n_bkp), "HUD.CKP")
    n_dkp = ctx._bp_hud_draw_tex(hed, bel, "KnockPromptTex", _math2(hed, bel, "Subtract_DoubleDouble", hx_p, "190.0", "HUD.KPX", ctx), _math2(hed, bel, "Multiply_DoubleDouble", fy_p, "0.75", "HUD.KPY", ctx), "380.0", "44.0", "(R=1.0,G=1.0,B=1.0,A=0.95)")
    ctx._bp_wire(bel.find_then_pin(n_bkp), bel.find_execute_pin(n_dkp), "HUD.DKP")
    cur = [bel.find_then_pin(n_dkp), bel.find_else_pin(n_bkp)]

    # 8) Feedback Toasts (1..25 incl. Tutorial Safety Shield toasts!)
    ts_x = _math2(hed, bel, "Subtract_DoubleDouble", hx_p, "320.0", "HUD.TsX", ctx)
    ts_y = _math2(hed, bel, "Multiply_DoubleDouble", fy_p, "0.86", "HUD.TsY", ctx)
    cur = ctx._bp_hud_draw_by_int_id(
        hed, bel, cur, _pget("ActiveToastId", "TsId"),
        [(i, f"ToastTex_{i}") for i in range(1, 26)],
        ts_x, ts_y, "640.0", "58.0", tint="(R=1.0,G=1.0,B=1.0,A=0.96)", tag="Toast",
    )

    # 9) Full Original 6-Rule Wooden Clipboard ([Tab]) + Live Key & Note Badges
    n_bcb = hed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_bcb), "HUD.BrCB")
    ctx._bp_wire(_pget("bShowRules", "ShowR"), bel.find_condition_pin(n_bcb), "HUD.CCB")
    p_cb = build_game_framework._hud_draw_tex_norm(
        hed, bel, bel.find_then_pin(n_bcb), "ClipboardTex", fx_p, fy_p,
        0.10, 0.04, 0.80, 0.90, "(R=1.0,G=1.0,B=1.0,A=0.98)", "HUD.CB", ctx,
    )
    cb_k = build_game_framework._hud_draw_tag_by_bool(
        hed, bel, [p_cb], _pget("bHasToolRoomKey", "CBKey"),
        "BadgeKeyYesTex", "BadgeKeyNoTex", fx_p, fy_p, 0.365, 0.822, 0.098, 0.036, "HUD.CBK", ctx,
    )
    cb_n = build_game_framework._hud_draw_tag_by_bool(
        hed, bel, cb_k, _pget("bCollectedNote1F", "CBNt"),
        "BadgeNoteYesTex", "BadgeNoteNoTex", fx_p, fy_p, 0.558, 0.822, 0.098, 0.036, "HUD.CBN", ctx,
    )
    cur = cb_n + [bel.find_else_pin(n_bcb)]

    # 10) Lao Zhou's 1F Handwritten Ledger Page Reader (bInspectingNote)
    n_bnt = hed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_bnt), "HUD.BrNt")
    ctx._bp_wire(_pget("bInspectingNote", "InspN"), bel.find_condition_pin(n_bnt), "HUD.CNt")
    p_nt = build_game_framework._hud_draw_rect_norm(hed, bel, bel.find_then_pin(n_bnt), fx_p, fy_p, 0.0, 0.0, 1.0, 1.0, "(R=0.02,G=0.02,B=0.02,A=0.62)", "HUD.NtBg", ctx)
    p_nt = build_game_framework._hud_draw_tex_norm(hed, bel, p_nt, "NoteTex", fx_p, fy_p, 0.16, 0.06, 0.68, 0.88, "(R=1.0,G=1.0,B=1.0,A=0.99)", "HUD.NtCard", ctx)
    cur = [p_nt, bel.find_else_pin(n_bnt)]

    # 11) Exact Death Cause & Violated Rule Review Overlay (bRuleFailed -> DeathTex_1..6)
    n_bdf = hed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_bdf), "HUD.BrDF")
    ctx._bp_wire(_pget("bRuleFailed", "Fail"), bel.find_condition_pin(n_bdf), "HUD.CDF")
    p_df = build_game_framework._hud_draw_rect_norm(hed, bel, bel.find_then_pin(n_bdf), fx_p, fy_p, 0.0, 0.0, 1.0, 1.0, "(R=0.10,G=0.01,B=0.01,A=0.76)", "HUD.DFBg", ctx)
    ov_x = _math2(hed, bel, "Subtract_DoubleDouble", hx_p, "365.0", "HUD.OvX", ctx)
    ov_y = _math2(hed, bel, "Subtract_DoubleDouble", hy_p, "208.0", "HUD.OvY", ctx)
    df_outs = ctx._bp_hud_draw_by_int_id(
        hed, bel, [p_df], _pget("DeathCauseId", "DCId"),
        [(i, f"DeathTex_{i}") for i in range(1, 7)],
        ov_x, ov_y, "730.0", "416.0", tint="(R=1.0,G=1.0,B=1.0,A=0.98)", tag="DeathCard",
    )
    cur = df_outs + [bel.find_else_pin(n_bdf)]

    # 12) 1F Patrol Complete Overlay ("1F 巡楼完毕 · 磁带已封存")
    n_bcp = hed.add_branch_node()
    ctx._bp_wire_all(cur, bel.find_execute_pin(n_bcp), "HUD.BrCP")
    ctx._bp_wire(_pget("bPatrolComplete", "Comp"), bel.find_condition_pin(n_bcp), "HUD.CCP")
    p_cp = build_game_framework._hud_draw_rect_norm(hed, bel, bel.find_then_pin(n_bcp), fx_p, fy_p, 0.0, 0.0, 1.0, 1.0, "(R=0.02,G=0.05,B=0.03,A=0.70)", "HUD.CPBg", ctx)
    n_dcc = ctx._bp_hud_draw_tex(hed, bel, "CompleteCardTex", ov_x, ov_y, "730.0", "416.0", "(R=1.0,G=1.0,B=1.0,A=0.98)")
    ctx._bp_wire(p_cp, bel.find_execute_pin(n_dcc), "HUD.DCC")
    cur = [bel.find_then_pin(n_dcc), bel.find_else_pin(n_bcp)]

    # 13) Top-right FPS readout + In-Game Pause Menu & 7-Row Settings (incl. 540p Retro!)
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
) -> Dict[str, Any]:
    """Build & clean-compile all UE 5.9 1F Full Mechanics, AI, Taboos, HUD, Menu & Framework Blueprints."""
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
        "BP_TutorialDirector_1F", "BP_TabooDirector_1F", "BP_LinSuqiuAI",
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
        audio_map, char_meshes, fp_offset, fp_rot, fl_origin, fl_rot, fov_def,
    )
    bps["pawn"] = pawn_bp
    pawn_cls_path = pawn_bp.generated_class().get_path_name()

    # 3) All 7 Interactive 1F World Blueprints + AI Lin Suqiu + Taboo Director
    bps["door_1f"] = _build_door_1f_bp(ctx, asset_tools, bel, bge, pawn_cls_path, audio_map, mi_map)
    bps["key_1f"] = _build_key_pickup_1f_bp(ctx, asset_tools, bel, bge, pawn_cls_path, audio_map, mi_map)
    bps["battery_1f"] = _build_battery_pickup_1f_bp(ctx, asset_tools, bel, bge, pawn_cls_path, audio_map, mi_map)
    bps["story_note_1f"] = _build_story_note_1f_bp(ctx, asset_tools, bel, bge, pawn_cls_path, gi_cls_path, audio_map, mi_map)
    bps["meter_box"] = _build_meter_box_1f_bp(ctx, asset_tools, bel, bge, pawn_cls_path, audio_map, mi_map)
    bps["wardrobe_1f"] = _build_wardrobe_1f_bp(ctx, asset_tools, bel, bge, pawn_cls_path, audio_map, mi_map)
    bps["knock_door_1f"] = _build_knock_door_1f_bp(ctx, asset_tools, bel, bge, pawn_cls_path, audio_map, mi_map)
    bps["lin_suqiu_ai"] = _build_lin_suqiu_ai_bp(ctx, asset_tools, bel, bge, pawn_cls_path, gi_cls_path, audio_map, char_meshes)
    bps["taboo_director"] = _build_taboo_director_1f_bp(ctx, asset_tools, bel, bge, pawn_cls_path, audio_map)
    bps["tutorial_director"] = _build_tutorial_director_1f_bp(ctx, asset_tools, bel, bge, pawn_cls_path, audio_map)

    # 4) BP_CaptureViewmodelRig (MPFB2 hero hands for Shot 1 capture, auto-hides on PIE BeginPlay!)
    rig_bp = None
    rig_path = f"{ctx.BP_DEST_DIR}/BP_CaptureViewmodelRig"
    if ctx.asset_exists(rig_path):
        rig_bp = ctx.asset_load(rig_path)
        if rig_bp is not None:
            ctx._bp_assert_clean_compile(rig_bp, "BP_CaptureViewmodelRig")
            bps["capture_rig"] = rig_bp
    if rig_bp is None:
        rig_fac = unreal.BlueprintFactory()
        ctx.safe_set_prop(rig_fac, "parent_class", unreal.Actor)
        rig_bp = asset_tools.create_asset("BP_CaptureViewmodelRig", ctx.BP_DEST_DIR, unreal.Blueprint, rig_fac)
        if rig_bp is not None:
            sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
            if sub_sys is not None:
                handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(rig_bp))
                if handles:
                    root_h = handles[0]
                    fp_sm = char_meshes.get("SM_FP_Hands_Flashlight")
                    _, vm_m = ctx.add_blueprint_component(sub_sys, rig_bp, root_h, unreal.StaticMeshComponent, "ViewmodelHands")
                    if vm_m is not None:
                        if fp_sm is not None:
                            ctx.safe_set_prop(vm_m, "static_mesh", fp_sm)
                        ctx.safe_set_prop(vm_m, "relative_location", unreal.Vector(*fp_offset))
                        ctx.safe_set_prop(vm_m, "relative_rotation", unreal.Rotator(roll=fp_rot[2], pitch=fp_rot[0], yaw=fp_rot[1]))
                        ctx.safe_set_prop(vm_m, "cast_shadow", False)
                        ctx.safe_set_prop(vm_m, "generate_overlap_events", False)
                        if hasattr(unreal, "CollisionEnabled"):
                            vm_m.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
                    _, vm_l = ctx.add_blueprint_component(sub_sys, rig_bp, root_h, unreal.PointLightComponent, "HandBounceLight")
                    if vm_l is not None:
                        ctx.safe_set_prop(vm_l, "relative_location", unreal.Vector(46.0, 8.0, 2.0))
                        if hasattr(unreal, "LightUnits"):
                            ctx.safe_set_prop(vm_l, "intensity_units", unreal.LightUnits.CANDELAS)
                        ctx.safe_set_prop(vm_l, "intensity", 0.30)
                        ctx.safe_set_prop(vm_l, "use_temperature", True)
                        ctx.safe_set_prop(vm_l, "temperature", 3250.0)
                        ctx.safe_set_prop(vm_l, "light_color", ctx.make_rgb_color(255, 218, 174))
                        ctx.safe_set_prop(vm_l, "attenuation_radius", 68.0)
                        ctx.safe_set_prop(vm_l, "cast_shadows", False)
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
                    ctx.safe_set_prop(lo, "intensity", 46.0)
                    ctx.safe_set_prop(lo, "use_temperature", True)
                    ctx.safe_set_prop(lo, "temperature", 4500.0)
                    ctx.safe_set_prop(lo, "light_color", ctx.make_rgb_color(194, 226, 206))
                    ctx.safe_set_prop(lo, "attenuation_radius", 460.0)
                    ctx.safe_set_prop(lo, "cast_shadows", True)
                    ctx.safe_set_prop(lo, "volumetric_scattering_intensity", 1.8)
                    if masters and masters.get("flicker_lf") is not None:
                        ctx.safe_set_prop(lo, "light_function_material", masters["flicker_lf"])
                _, ao = ctx.add_blueprint_component(sub_sys, flk_bp, lh or root_h, unreal.AudioComponent, "BallastBuzzAudio")
                if ao is not None:
                    if audio_map.get("AMB_FluorescentHum_Loop") is not None:
                        ctx.safe_set_prop(ao, "sound", audio_map["AMB_FluorescentHum_Loop"])
                    ctx.safe_set_prop(ao, "volume_multiplier", 0.34)
                    ctx.safe_set_prop(ao, "auto_activate", True)
                    ctx.safe_set_prop(ao, "allow_spatialization", True)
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
        "meters": 0, "wardrobes": 0, "knock_doors": 0, "ai": 0, "taboo": 0, "tutorial": 0, "ppv_retro": 0,
    }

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
            is_abn = (idx in (1, 3))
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
                counts["meters"] += 1

    # 7) Spawn 4 Hideable Wardrobes (BP_Wardrobe_1F)
    wd_bp = bps.get("wardrobe_1f")
    if wd_bp is not None:
        for w in world_anchors.get("wardrobes", []):
            loc = tuple(float(v) for v in w["location_cm"])
            ins = tuple(float(v) for v in w["inside_cm"])
            ext = tuple(float(v) for v in w["interact_cm"])
            yaw_deg = float(w.get("front_yaw_deg", 0.0))
            peek_yaw = float(w.get("peek_yaw_deg", yaw_deg))
            act = ctx.spawn_actor(
                wd_bp.generated_class(),
                (loc[0], loc[1], 0.0),
                unreal.Rotator(roll=0.0, pitch=0.0, yaw=yaw_deg),
                label=f"Wardrobe1F_{w['id']}",
                folder="13_1F_Mechanics_Wardrobes",
            )
            if act is not None:
                ctx.safe_set_prop(act, "InsideWorldLoc", unreal.Vector(ins[0], ins[1], 155.0))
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
                ctx.safe_set_prop(act, "bIsBlackoutTarget", unit_code == "104")
                ctx.safe_set_prop(act, "FakeReactionIndex", idx % 5)
                counts["knock_doors"] += 1

    # 9) Spawn True AI Lin Suqiu (BP_LinSuqiuAI, grounded Z=0) + wire 5 verified corridor patrol waypoints!
    ai_act = None
    ai_bp = bps.get("lin_suqiu_ai")
    if ai_bp is not None:
        patrol_pts = list(world_anchors.get("patrol_loop_cm") or [])
        if len(patrol_pts) < 5:
            patrol_pts = [
                (0.0, -1280.0, 0.0),
                (0.0, 0.0, 0.0),
                (0.0, 1280.0, 0.0),
                (960.0, 1280.0, 0.0),
                (960.0, -1280.0, 0.0),
            ]
        # Place initial silhouette cleanly down the hero corridor (0, -860, 0) facing +Y toward Hero Camera!
        # On PIE BeginPlay she hides for Exploration Safety Period until player checks 1st meter!
        ai_act = ctx.spawn_actor(
            ai_bp.generated_class(),
            (0.0, -860.0, 0.0),
            unreal.Rotator(roll=0.0, pitch=0.0, yaw=90.0),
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
            clights = [cl.get("actor") for cl in (world_anchors.get("corridor_lights") or []) if cl.get("actor") is not None]
            for i, lact in enumerate(clights[:16]):
                ctx.safe_set_prop(td_act, f"CorridorLight_{i}", lact)
            ctx.log_info(f"Wired {min(len(clights), 16)}/{len(clights)} corridor/room lights into BP_TabooDirector_1F.")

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

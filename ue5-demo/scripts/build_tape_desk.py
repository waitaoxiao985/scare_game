#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Xingfuli 404 (1999) - Opening Cinema and Act IV darkroom tape selection and playback.

Builds (0 C++, purely procedural Blueprints, same style as build_game_framework.py):
  1. Tape Desk audio: ffmpeg transcode of public/audio/sfx/*.ogg -> /Game/Audio/SFX_TD_*
  2. Crisp zero-tofu Chinese textures (Pillow RGBA PNG) -> /Game/Textures/TapeDesk + /Game/Textures/HUD_TapeDesk
  3. Media assets (/Game/Media/MP_OpeningCinema, MS_OpeningCinema, MT_OpeningCinema) + M_OpeningCinema
  4. Blueprints: BP_OpeningCinemaDirector / PC_OpeningCinema / HUD_OpeningCinema / GM_OpeningCinema
                 BP_TapeDeskTape / BP_TapeDeskLamp / PC_TapeDesk / HUD_TapeDesk / GM_TapeDesk
  5. Levels: /Game/Maps/L_OpeningCinema, /Game/Maps/L_TapeDesk
"""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

try:
    import unreal  # type: ignore
except ImportError:
    unreal = None  # type: ignore

import build_game_framework as BGF
import tape_playback as film
from flow_nodes import Graph

CINEMA_MAP_PATH = "/Game/Maps/L_OpeningCinema"
TAPE_MAP_PATH = "/Game/Maps/L_TapeDesk"
MEDIA_DIR = "/Game/Media"
TAPE_TEX_DIR = "/Game/Textures/TapeDesk"
TAPE_HUD_TEX_DIR = "/Game/Textures/HUD_TapeDesk"
TAPE_MAT_DIR = "/Game/Materials/TapeDesk"

# One real optical contract for gameplay and the single acceptance shot.
TAPE_DESK_CAMERA_SPEC: Dict[str, Any] = {
    "location": (-130.0, 0.0, 205.0),
    "target": (55.0, 0.0, 100.0),
    "focal_length_mm": 17.4,
    "aperture": 8.0,
    "focus_distance_cm": 210.0,
    "disable_dof": True,
}
TAPE_SHELL_BASE_COLOR = (0.025, 0.026, 0.030)
TAPE_SHELL_ROUGHNESS = 0.92


def configure_tape_desk_camera(ctx: Any, comp: Any, spec: Optional[Dict[str, Any]] = None) -> None:
    """Apply/read back CineCamera optics, rather than only positioning the viewport."""
    spec = spec or TAPE_DESK_CAMERA_SPEC
    if comp is None:
        raise RuntimeError("TapeDesk CineCamera component is missing")
    if hasattr(unreal, "CameraLensSettings"):
        ctx.safe_set_prop(comp, "lens_settings", unreal.CameraLensSettings(
            min_focal_length=10.0, max_focal_length=35.0, min_f_stop=1.4, max_f_stop=16.0,
        ))
    ctx.safe_set_prop(comp, "filmback", unreal.CameraFilmbackSettings(sensor_width=23.76, sensor_height=13.365))
    ctx.safe_set_prop(comp, "current_focal_length", float(spec["focal_length_mm"]))
    ctx.safe_set_prop(comp, "current_aperture", float(spec["aperture"]))
    ctx.safe_set_prop(comp, "aspect_ratio", 16.0 / 9.0)
    ctx.safe_set_prop(comp, "constrain_aspect_ratio", True)
    focus = ctx.safe_get_prop(comp, "focus_settings")
    if focus is None:
        raise RuntimeError("TapeDesk camera does not expose CineCamera focus settings")
    ctx.safe_set_prop(focus, "focus_method", unreal.CameraFocusMethod.DISABLE)
    ctx.safe_set_prop(focus, "smooth_focus_changes", False)
    ctx.safe_set_prop(comp, "focus_settings", focus)
    post = ctx.safe_get_prop(comp, "post_process_settings")
    if post is not None:
        ctx.safe_set_prop(post, "override_motion_blur_amount", True)
        ctx.safe_set_prop(post, "motion_blur_amount", 0.0)
        ctx.safe_set_prop(comp, "post_process_settings", post)
        ctx.safe_set_prop(comp, "post_process_blend_weight", 1.0)
    actual_focus = ctx.safe_get_prop(comp, "focus_settings")
    filmback = ctx.safe_get_prop(comp, "filmback")
    if (abs(float(ctx.safe_get_prop(comp, "current_focal_length")) - float(spec["focal_length_mm"])) > 0.001
            or abs(float(ctx.safe_get_prop(comp, "current_aperture")) - float(spec["aperture"])) > 0.001
            or ctx.safe_get_prop(actual_focus, "focus_method") != unreal.CameraFocusMethod.DISABLE
            or abs(float(ctx.safe_get_prop(filmback, "sensor_width")) - 23.76) > 0.001
            or abs(float(ctx.safe_get_prop(filmback, "sensor_height")) - 13.365) > 0.001):
        raise RuntimeError("TapeDesk CineCamera rejected its optical contract")
    if hasattr(ctx, "log_info"):
        ctx.log_info("TapeDesk optics verified: 17.4mm / f8 / 23.76x13.365 / DOF DISABLE / motion blur 0")

# UE 5.9 FileMediaSource resolves "./..." against ProjectContentDir first, then ProjectDir (works in
# editor AND in a packaged build - {project_dir} is NOT resolved by FileMediaSource::GetUrl!).
CINEMA_FILE_REL = "Content/Movies/opening_cinema_1999.mp4"
CINEMA_FILE_TOKEN = "./Movies/opening_cinema_1999.mp4"

TAPE_TITLES: List[Tuple[str, str, str]] = [
    ("00", "序章", "6F 实景教程"),
    ("01", "巡楼", "幸福里 1F 正式巡楼"),
    ("02", "贰层", "幸福里 2F 豆腐坊"),
    ("03", "叁层", "封存 · 尚未启封"),
    ("04", "肆层", "封存 · 尚未启封"),
    ("05", "伍层", "封存 · 尚未启封"),
    ("06", "陆层", "封存 · 尚未启封"),
    ("07", "柒层", "封存 · 尚未启封"),
]

# (asset_name, source ogg under public/audio/sfx, channels)
AUDIO_TD_SPECS: List[Tuple[str, str, int]] = [
    ("SFX_TD_VCR_Insert", "vcr_insert.ogg", 2),
    ("SFX_TD_VCR_Eject", "vcr_eject.ogg", 2),
    ("SFX_TD_VCR_Rewind", "vcr_rewind.ogg", 2),
    ("SFX_TD_Tape_Pick", "vcr_wrap_case.ogg", 2),
    ("SFX_TD_Lamp_Click", "flashlight_click.ogg", 2),
]

NEW_BP_NAMES: Tuple[str, ...] = (
    "GM_OpeningCinema",
    "HUD_OpeningCinema",
    "PC_OpeningCinema",
    "BP_OpeningCinemaDirector",
    "GM_TapeDesk",
    "HUD_TapeDesk",
    "PC_TapeDesk",
    "BP_TapeDeskTape",
    "BP_TapeDeskLamp",
)


# ---------------------------------------------------------------------------
# 1) Audio (ffmpeg transcode of existing real .ogg only - never synthesized!)
# ---------------------------------------------------------------------------
def import_tape_desk_audio(ctx: Any, imported: Dict[str, Any]) -> Dict[str, Any]:
    audio_map = imported.setdefault("audio", {})
    src_dir = ctx.PROJECT_DIR / "SourceAudio" / "sfx"
    out_dir = ctx.PROJECT_DIR / "Saved" / "Audio_TapeDesk"
    out_dir.mkdir(parents=True, exist_ok=True)
    ctx.ensure_dir(ctx.AUDIO_DEST_DIR)
    ffmpeg_exe = shutil.which("ffmpeg")

    for asset_name, src_name, channels in AUDIO_TD_SPECS:
        src_ogg = src_dir / src_name
        dst_wav = out_dir / f"{asset_name}.wav"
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
                        timeout=60,
                    )
                    if proc.returncode != 0:
                        ctx.log_warn(f"ffmpeg transcode warning ({asset_name}): {proc.stderr.strip()[:180]}")
                except Exception as exc:
                    ctx.log_warn(f"ffmpeg transcode exception ({asset_name}): {exc}")
        else:
            ctx.log_warn(f"Missing source audio for {asset_name}: {src_ogg}")

        snd = None
        if dst_wav.is_file() and dst_wav.stat().st_size > 1024:
            snd = ctx.run_import_task(dst_wav, ctx.AUDIO_DEST_DIR, asset_name)
        if snd is None:
            snd = ctx.asset_load(f"{ctx.AUDIO_DEST_DIR}/{asset_name}")
        if snd is not None:
            audio_map[asset_name] = snd
        else:
            ctx.log_warn(f"Tape Desk audio '{asset_name}' unavailable.")
    return audio_map


# ---------------------------------------------------------------------------
# 2) Chinese textures (Pillow, system python) - 100% pure KaiTi + Millennium Dream palette
# ---------------------------------------------------------------------------
_GEN_SCRIPT = r'''
import sys
from pathlib import Path
from PIL import Image, ImageDraw

out_dir = Path(sys.argv[1])
out_dir.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(out_dir.resolve().parents[1] / "scripts"))
import ui_theme as T

TAPES = [
    ("00", "序章", "6F 失联夜 · 实景教学"),
    ("01", "巡楼", "幸福里 1F · 正式巡楼"),
    ("02", "贰层", "幸福里 2F · 豆腐坊"),
    ("03", "叁层", "档案封存 · 尚未启封"),
    ("04", "肆层", "档案封存 · 尚未启封"),
    ("05", "伍层", "档案封存 · 尚未启封"),
    ("06", "陆层", "档案封存 · 尚未启封"),
    ("07", "柒层", "档案封存 · 尚未启封"),
]

SH = (1, 1, T.SHADOW)
SH_DEEP = (1, 2, T.SHADOW_DEEP)
RUST_ACCENT = (140, 59, 50, 236)

# --- 8 VHS sticker labels (512x256, world-space, aged warm archival paper + 100% KaiTi!) ---
for code, title, sub in TAPES:
    img = Image.new("RGBA", (512, 256), (224, 216, 196, 255))
    T.apply_paper_grain(img, (0, 0, 512, 256), seed_str="vhs_lbl_" + code, amp=6, aged_edge=True)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 511, 255], outline=(32, 25, 19, 255), width=8)
    d.rectangle([16, 16, 495, 92], fill=(16, 15, 14, 255))
    T.gold_rule(img, 24, 488, 92, (224, 198, 138, 168), fade="both")
    d = ImageDraw.Draw(img)
    T.text_tracked(d, (256, 34), "VHS · 1999 · 城南供电所", T.serif(32), (236, 224, 196, 255), anchor="ma", tracking=3.0)
    T.text(d, (132, 156), code, T.numeral(108, True), (146, 28, 22, 255), anchor="mm")
    d.line([(238, 108), (238, 236)], fill=(120, 96, 72, 160), width=2)
    T.text(d, (258, 106), title, T.serif(88), (146, 28, 22, 255), anchor="la")
    T.text(d, (260, 210), sub, T.fit_font(d, sub, 230, 22, 500, "kai"), (36, 28, 22, 255), anchor="la")
    T.save_if_changed(img, out_dir / ("T_TapeLabel_%s.png" % code))

from loading_textures import tape_overlays
tape_overlays(out_dir, TAPES)
print("TAPEDESK_PNGS_OK")
'''


def generate_and_import_tape_desk_textures(ctx: Any) -> Dict[str, Any]:
    src_dir = ctx.PROJECT_DIR / "Saved" / "TapeDesk_Src"
    src_dir.mkdir(parents=True, exist_ok=True)
    script_path = src_dir / "_gen_tapedesk_pngs.py"
    script_path.write_text(_GEN_SCRIPT, encoding="utf-8")
    try:
        proc = subprocess.run(
            ["python", str(script_path), str(src_dir)],
            capture_output=True,
            text=True,
            timeout=180,
        )
        if proc.returncode != 0 or "TAPEDESK_PNGS_OK" not in (proc.stdout or ""):
            ctx.log_warn(f"Tape Desk PNG generation issue: {(proc.stderr or '').strip()[:240]}")
    except Exception as exc:
        ctx.log_warn(f"Tape Desk PNG generation exception: {exc}")

    ctx.ensure_dir(TAPE_TEX_DIR)
    ctx.ensure_dir(TAPE_HUD_TEX_DIR)
    texs: Dict[str, Any] = {}
    for code, _t, _s in TAPE_TITLES:
        png = src_dir / f"T_TapeLabel_{code}.png"
        if png.is_file():
            tex = ctx.run_import_task(png, TAPE_TEX_DIR, png.stem)
            if tex is not None:
                texs[f"label_{code}"] = tex
    hud_names = ["T_TD_Header", "T_TD_Hint", "T_TD_Inserting", "T_TD_Sealed", "T_TD_LampOff", "T_OC_LoadBar_Frame", "T_OC_Skip", "T_OC_EnteringMenu"]
    hud_names += [f"T_TD_Sel_{code}" for code, _t, _s in TAPE_TITLES]
    # Use the same rain title as the engine startup movie during map travel.
    # The native splash is a 24-bit bitmap, so it also works with no video decoder.
    splash = ctx.PROJECT_DIR / "Content" / "Splash" / "Splash.bmp"
    if splash.is_file():
        hud_names.append("T_OC_Arrival")
    for name in hud_names:
        png = splash if name == "T_OC_Arrival" else src_dir / f"{name}.png"
        if not png.is_file():
            ctx.log_warn(f"Missing Tape Desk HUD PNG: {png}")
            continue
        tex = ctx.run_import_task(png, TAPE_HUD_TEX_DIR, name)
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
                ctx.asset_save_loaded(tex, only_if_is_dirty=False)
            texs[name] = tex
    film.import_plates(ctx, unreal, TAPE_HUD_TEX_DIR, texs)
    return texs


# ---------------------------------------------------------------------------
# 3) Media assets + materials
# ---------------------------------------------------------------------------
def build_media_assets(ctx: Any) -> Dict[str, Any]:
    """Create /Game/Media/MP_OpeningCinema + MS_OpeningCinema (FileMediaSource) + MT_OpeningCinema."""
    asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
    ctx.ensure_dir(MEDIA_DIR)
    out: Dict[str, Any] = {}

    mp_path = f"{MEDIA_DIR}/MP_OpeningCinema"
    mp = ctx.asset_load(mp_path) if ctx.asset_exists(mp_path) else None
    if mp is None:
        fac = getattr(unreal, "MediaPlayerFactoryNew", None)
        if fac is not None:
            mp = asset_tools.create_asset("MP_OpeningCinema", MEDIA_DIR, unreal.MediaPlayer, fac())
    if mp is not None:
        ctx.safe_set_prop(mp, "play_on_open", True)
        ctx.safe_set_prop(mp, "looping", False)
        ctx.asset_save_loaded(mp, only_if_is_dirty=False)
    out["media_player"] = mp

    ms_path = f"{MEDIA_DIR}/MS_OpeningCinema"
    ms = ctx.asset_load(ms_path) if ctx.asset_exists(ms_path) else None
    if ms is None:
        fac = getattr(unreal, "FileMediaSourceFactoryNew", None)
        if fac is not None:
            ms = asset_tools.create_asset("MS_OpeningCinema", MEDIA_DIR, unreal.FileMediaSource, fac())
    if ms is not None:
        ctx.safe_set_prop(ms, "file_path", CINEMA_FILE_TOKEN)
        ctx.asset_save_loaded(ms, only_if_is_dirty=False)
    out["media_source"] = ms

    mt_path = f"{MEDIA_DIR}/MT_OpeningCinema"
    mt = ctx.asset_load(mt_path) if ctx.asset_exists(mt_path) else None
    if mt is None:
        fac = getattr(unreal, "MediaTextureFactoryNew", None)
        if fac is not None:
            mt = asset_tools.create_asset("MT_OpeningCinema", MEDIA_DIR, unreal.MediaTexture, fac())
    if mt is not None:
        if mp is not None:
            ctx.safe_set_prop(mt, "media_player", mp)
        ctx.asset_save_loaded(mt, only_if_is_dirty=False)
    out["media_texture"] = mt

    if mp is None or ms is None or mt is None:
        ctx.log_warn("Opening Cinema media assets incomplete (MediaPlayer/FileMediaSource/MediaTexture).")
    return out


def _make_tex_material(
    ctx: Any,
    mat_name: str,
    tex: Any,
    unlit: bool,
    two_sided: bool,
    rotate_cw90: bool = False,
) -> Optional[Any]:
    if tex is None:
        return None
    mel = unreal.MaterialEditingLibrary
    asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
    ctx.ensure_dir(TAPE_MAT_DIR)
    path = f"{TAPE_MAT_DIR}/{mat_name}"
    mat = ctx.asset_load(path) if ctx.asset_exists(path) else None
    if mat is None:
        fac = getattr(unreal, "MaterialFactoryNew", None)
        if fac is None:
            ctx.log_warn("MaterialFactoryNew unavailable; cannot build Tape Desk materials.")
            return None
        mat = asset_tools.create_asset(mat_name, TAPE_MAT_DIR, unreal.Material, fac())
    if mat is None:
        return None
    try:
        mel.delete_all_material_expressions(mat)
    except Exception:
        pass
    ts = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -420, 0)
    ctx.safe_set_prop(ts, "texture", tex)
    try:
        ctx.safe_set_prop(ts, "sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_COLOR)
    except Exception:
        pass
    if rotate_cw90:
        # The engine Plane's U runs along its local X, which the +90 deg pitch maps to world +Z
        # (screen vertical), so the raw movie lands rotated 90 deg CCW on the cinema screen.
        # Feed the sampler UV' = (v, 1 - u) to rotate the picture 90 deg clockwise back upright.
        tc = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -1180, 0)
        mask_u = mel.create_material_expression(mat, unreal.MaterialExpressionComponentMask, -960, -70)
        mask_v = mel.create_material_expression(mat, unreal.MaterialExpressionComponentMask, -960, 70)
        mel.connect_material_expressions(tc, "", mask_u, "")
        mel.connect_material_expressions(tc, "", mask_v, "")
        for prop, val in (("r", True), ("g", False), ("b", False), ("a", False)):
            ctx.safe_set_prop(mask_u, prop, val)
            ctx.safe_set_prop(mask_v, prop, val)
        ctx.safe_set_prop(mask_v, "r", False)
        ctx.safe_set_prop(mask_v, "g", True)
        one = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -960, 170)
        ctx.safe_set_prop(one, "r", 1.0)
        sub = mel.create_material_expression(mat, unreal.MaterialExpressionSubtract, -720, 140)
        mel.connect_material_expressions(one, "", sub, "A")
        mel.connect_material_expressions(mask_u, "", sub, "B")
        app = mel.create_material_expression(mat, unreal.MaterialExpressionAppendVector, -600, 0)
        mel.connect_material_expressions(mask_v, "", app, "A")   # new U = v
        mel.connect_material_expressions(sub, "", app, "B")      # new V = 1 - u
        ok_uv = mel.connect_material_expressions(app, "", ts, "UVs")
        ctx.log_info(f"OpeningCinema UV rotate CW90 wired: connect_uvs={ok_uv}")
    if unlit:
        try:
            ctx.safe_set_prop(mat, "shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
        except Exception:
            pass
        mel.connect_material_property(ts, "RGB", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    else:
        mel.connect_material_property(ts, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)
    if two_sided:
        ctx.safe_set_prop(mat, "two_sided", True)
    try:
        mel.recompile_material(mat)
    except Exception:
        pass
    ctx.asset_save_loaded(mat, only_if_is_dirty=False)
    return mat


def _make_solid_material(ctx: Any, name: str, color: Tuple[float, float, float], roughness: float, specular: float) -> Any:
    """Local PBR plastic/enamel without the engine cube's blue-grey fallback."""
    ctx.ensure_dir(TAPE_MAT_DIR)
    path = f"{TAPE_MAT_DIR}/{name}"
    mat = ctx.asset_load(path) if ctx.asset_exists(path) else None
    if mat is None:
        mat = unreal.AssetToolsHelpers.get_asset_tools().create_asset(
            name, TAPE_MAT_DIR, unreal.Material, unreal.MaterialFactoryNew(),
        )
    if mat is None:
        raise RuntimeError(f"Cannot build {path}")
    mel = unreal.MaterialEditingLibrary
    mel.delete_all_material_expressions(mat)
    base = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -320, 0)
    ctx.safe_set_prop(base, "constant", unreal.LinearColor(color[0], color[1], color[2], 1.0))
    mel.connect_material_property(base, "", unreal.MaterialProperty.MP_BASE_COLOR)
    for prop, value, y in ((unreal.MaterialProperty.MP_ROUGHNESS, roughness, 160),
                           (unreal.MaterialProperty.MP_METALLIC, 0.0, 240),
                           (unreal.MaterialProperty.MP_SPECULAR, specular, 320)):
        scalar = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -320, y)
        ctx.safe_set_prop(scalar, "r", value)
        mel.connect_material_property(scalar, "", prop)
    # NullRHI has no renderer module. Persist the graph; normal loading compiles it for the final shot.
    if "-nullrhi" not in unreal.SystemLibrary.get_command_line().lower():
        mel.recompile_material(mat)
    ctx.asset_save_loaded(mat, only_if_is_dirty=False)
    return mat


def build_tape_desk_materials(ctx: Any, texs: Dict[str, Any], media: Dict[str, Any]) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    out["tape_shell"] = _make_solid_material(ctx, "M_TapeShell_Charcoal", TAPE_SHELL_BASE_COLOR, TAPE_SHELL_ROUGHNESS, 0.20)
    out["lamp_enamel"] = _make_solid_material(ctx, "M_DeskLamp_GreenEnamel", (0.028, 0.115, 0.055), 0.38, 0.35)
    out["cinema"] = _make_tex_material(ctx, "M_OpeningCinema", media.get("media_texture"), True, True, rotate_cw90=True)
    for code, _t, _s in TAPE_TITLES:
        out[f"label_{code}"] = _make_tex_material(ctx, f"M_TapeLabel_{code}", texs.get(f"label_{code}"), False, False)
    return out


# ---------------------------------------------------------------------------
# 4) Blueprints
# ---------------------------------------------------------------------------
def _delete_new_blueprints(ctx: Any) -> None:
    loaded: List[Any] = []
    for bn in NEW_BP_NAMES:
        p = f"{ctx.BP_DEST_DIR}/{bn}"
        if ctx.asset_exists(p):
            obj = ctx.asset_load(p)
            if obj is not None:
                loaded.append(obj)
    if loaded:
        api = ctx.get_asset_api()
        if api is not None and hasattr(api, "delete_loaded_assets"):
            try:
                api.delete_loaded_assets(loaded)
            except Exception:
                pass
    for bn in NEW_BP_NAMES:
        p = f"{ctx.BP_DEST_DIR}/{bn}"
        if ctx.asset_exists(p):
            ctx.asset_delete(p)
    if hasattr(unreal, "SystemLibrary") and hasattr(unreal.SystemLibrary, "collect_garbage"):
        try:
            unreal.SystemLibrary.collect_garbage()
        except Exception:
            pass
    for bn in NEW_BP_NAMES:
        p = f"{ctx.BP_DEST_DIR}/{bn}"
        if not ctx.asset_exists(p):
            uf = ctx.PROJECT_DIR / "Content" / "Blueprints" / f"{bn}.uasset"
            if uf.is_file():
                try:
                    uf.unlink()
                except Exception:
                    pass


def _new_bp(ctx: Any, name: str, parent_cls: Any) -> Any:
    asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
    path = f"{ctx.BP_DEST_DIR}/{name}"
    fac = unreal.BlueprintFactory()
    ctx.safe_set_prop(fac, "parent_class", parent_cls)
    bp = asset_tools.create_asset(name, ctx.BP_DEST_DIR, unreal.Blueprint, fac)
    if bp is None and ctx.asset_exists(path):
        # Stale package still resident in memory (delete failed): force-drop it and retry once.
        ctx.log_warn(f"Blueprint {name} still resident after delete -> forcing a clean re-create.")
        try:
            obj = ctx.asset_load(path)
            api = ctx.get_asset_api()
            if obj is not None and api is not None and hasattr(api, "delete_loaded_assets"):
                api.delete_loaded_assets([obj])
        except Exception:
            pass
        try:
            ctx.asset_delete(path)
        except Exception:
            pass
        uf = ctx.PROJECT_DIR / "Content" / "Blueprints" / f"{name}.uasset"
        if uf.is_file():
            try:
                uf.unlink()
            except Exception:
                pass
        if hasattr(unreal, "SystemLibrary") and hasattr(unreal.SystemLibrary, "collect_garbage"):
            try:
                unreal.SystemLibrary.collect_garbage()
            except Exception:
                pass
        fac2 = unreal.BlueprintFactory()
        ctx.safe_set_prop(fac2, "parent_class", parent_cls)
        bp = asset_tools.create_asset(name, ctx.BP_DEST_DIR, unreal.Blueprint, fac2)
    if bp is None:
        ctx.log_warn(f"Could not create Blueprint {name} (asset still exists).")
    return bp


def _add_mp_var(ed: Any, bel: Any, bp: Any, vn: str, vt: Any, vd: str) -> None:
    ed.add_member_variable(vn, vt, vd)


def _play2d(ed: Any, bel: Any, in_exec: Any, snd_var: str, vol: str, pitch: str, tag: str, ctx: Any) -> Any:
    return BGF._wire_play_2d_member(ed, bel, in_exec, snd_var, vol, pitch, tag, ctx)


def _call_self_fn(ed: Any, bel: Any, cls_path: str, fn: str, in_exec: Any, tag: str, ctx: Any) -> Any:
    nc = ed.add_call_function_node(f"{cls_path}.{fn}")
    ctx._bp_wire(in_exec, bel.find_execute_pin(nc), f"{tag}->{fn}")
    return nc


def _int_eq(ed: Any, bel: Any, a_pin: Any, b_val: str, tag: str, ctx: Any) -> Any:
    n = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
    ctx._bp_wire(a_pin, bel.find_input_pin(n, "A"), f"{tag}.A")
    ctx._bp_set_pin(n, "B", b_val)
    return bel.find_result_pin(n)


def _int_ge(ed: Any, bel: Any, a_pin: Any, b_val: str, tag: str, ctx: Any) -> Any:
    n = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_IntInt")
    ctx._bp_wire(a_pin, bel.find_input_pin(n, "A"), f"{tag}.A")
    ctx._bp_set_pin(n, "B", b_val)
    return bel.find_result_pin(n)


def _set_int(ed: Any, bel: Any, vn: str, value: str, in_exec: Any, tag: str, ctx: Any) -> Any:
    n = ed.add_set_member_variable_node(vn)
    ctx._bp_wire(in_exec, bel.find_execute_pin(n), f"{tag}.Exec")
    ctx._bp_set_pin(n, vn, value)
    return bel.find_then_pin(n)


def _set_bool(ed: Any, bel: Any, vn: str, value: str, in_exec: Any, tag: str, ctx: Any) -> Any:
    n = ed.add_set_member_variable_node(vn)
    ctx._bp_wire(in_exec, bel.find_execute_pin(n), f"{tag}.Exec")
    ctx._bp_set_pin(n, vn, value)
    return bel.find_then_pin(n)


def _set_float(ed: Any, bel: Any, vn: str, value: str, in_exec: Any, tag: str, ctx: Any) -> Any:
    n = ed.add_set_member_variable_node(vn)
    ctx._bp_wire(in_exec, bel.find_execute_pin(n), f"{tag}.Exec")
    ctx._bp_set_pin(n, vn, value)
    return bel.find_then_pin(n)


def _branch(ed: Any, bel: Any, in_exec: Any, cond_pin: Any, tag: str, ctx: Any) -> Tuple[Any, Any]:
    nb = ed.add_branch_node()
    ctx._bp_wire(in_exec, bel.find_execute_pin(nb), f"{tag}.Exec")
    ctx._bp_wire(cond_pin, bel.find_condition_pin(nb), f"{tag}.Cond")
    return bel.find_then_pin(nb), bel.find_else_pin(nb)


def _open_level(ed: Any, bel: Any, in_exec: Any, level_name: str, tag: str, ctx: Any) -> Any:
    n = ed.add_call_function_node("/Script/Engine.GameplayStatics.OpenLevel")
    ctx._bp_wire(in_exec, bel.find_execute_pin(n), f"{tag}.Exec")
    ctx._bp_set_pin(n, "LevelName", level_name)
    ctx._bp_set_pin(n, "bAbsolute", "true")
    return bel.find_then_pin(n)


def _gi_save_data(ed: Any, bel: Any, gi_cls_path: str, as_pin: Any, tag: str, ctx: Any) -> Any:
    n = ed.add_get_member_variable_node("SaveData", gi_cls_path)
    ctx._bp_wire(as_pin, bel.find_self_pin(n), f"{tag}.Self")
    return bel.find_result_pin(n)


def _set_cursor_flags(eg: Any, ed: Any, bel: Any, in_exec: Any, tag: str, ctx: Any, show_cursor: bool = True) -> Any:
    """Show/hide mouse cursor + set GameAndUIEx input mode on the local PlayerController."""
    n_gpc = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerController")
    ctx._bp_set_pin(n_gpc, "PlayerIndex", "0")
    pc_pin = bel.find_result_pin(n_gpc)
    val = "true" if show_cursor else "false"
    cur = in_exec
    for prop in ("bShowMouseCursor", "bEnableClickEvents", "bEnableMouseOverEvents"):
        n_s = bel.create_node_from_reference(eg, f"set PlayerController.{prop}", unreal.Vector2D(0, 0))
        ctx._bp_wire(cur, bel.find_execute_pin(n_s), f"{tag}.{prop}")
        ctx._bp_wire(pc_pin, bel.find_self_pin(n_s), f"{tag}.{prop}Self")
        ctx._bp_set_pin(n_s, prop, val)
        cur = bel.find_then_pin(n_s)
    n_im = ed.add_call_function_node("/Script/UMG.WidgetBlueprintLibrary.SetInputMode_GameAndUIEx")
    ctx._bp_wire(cur, bel.find_execute_pin(n_im), f"{tag}.IMUI")
    ctx._bp_wire(pc_pin, bel.find_input_pin(n_im, "PlayerController"), f"{tag}.IMPC")
    ctx._bp_set_pin(n_im, "bHideCursorDuringCapture", "false")
    ctx._bp_set_pin(n_im, "bFlushInput", "false")
    return bel.find_then_pin(n_im)


def build_tape_desk_blueprints(
    ctx: Any,
    bps: Dict[str, Any],
    imported: Dict[str, Any],
    texs: Dict[str, Any],
    mats: Dict[str, Any],
    media: Dict[str, Any],
) -> Dict[str, Any]:
    import build_transition as curtain
    asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
    bel = unreal.BlueprintEditorLibrary
    bge = unreal.BlueprintGraphEditor
    audio_map = imported.get("audio", {})
    ctx.ensure_dir(ctx.BP_DEST_DIR)

    gi_cls_path = bps["game_instance"].generated_class().get_path_name()
    sg_cls_path = bps["save_game"].generated_class().get_path_name()

    _delete_new_blueprints(ctx)

    t_bool = bel.get_basic_type_by_name("bool")
    t_int = bel.get_basic_type_by_name("int")
    t_float = bel.get_basic_type_by_name("float")
    t_sound = bel.get_object_reference_type(unreal.SoundBase)
    t_tex = bel.get_object_reference_type(unreal.Texture2D)
    t_actor_cls = bel.get_class_reference_type(unreal.Actor)
    t_actor_obj = bel.get_object_reference_type(unreal.Actor)
    t_mp_obj = bel.get_object_reference_type(unreal.MediaPlayer)
    t_ms_obj = bel.get_object_reference_type(unreal.FileMediaSource)

    out: Dict[str, Any] = {}
    cube_sm = ctx.asset_load("/Engine/BasicShapes/Cube")
    plane_sm = ctx.asset_load("/Engine/BasicShapes/Plane")
    cyl_sm = ctx.asset_load("/Engine/BasicShapes/Cylinder")

    # ------------------------------------------------------------------
    # BP_OpeningCinemaDirector
    # ------------------------------------------------------------------
    dir_bp = _new_bp(ctx, "BP_OpeningCinemaDirector", unreal.Actor)
    if dir_bp is not None:
        eg = bel.find_event_graph(dir_bp)
        ed = bge.get_graph_editor(eg)
        for vn, vt, vd in (
            ("MediaPlayer", t_mp_obj, ""),
            ("MediaSource", t_ms_obj, ""),
            ("bOpened", t_bool, "false"),
            ("bFinished", t_bool, "false"),
            ("Elapsed", t_float, "0.0"),
            ("FailSafeSeconds", t_float, "32.0"),
        ):
            ed.add_member_variable(vn, vt, vd)
        bel.compile_blueprint(dir_bp)
        dir_cls_path = dir_bp.generated_class().get_path_name()
        # Declare the custom event first so internal self-calls resolve cleanly.
        n_fin = ed.add_custom_event_node("FinishCinema")
        bel.compile_blueprint(dir_bp)

        sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
        if sub_sys is not None:
            handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(dir_bp))
            if handles:
                root_h = handles[0]
                _, snd_c = ctx.add_blueprint_component(sub_sys, dir_bp, root_h, unreal.MediaSoundComponent, "MediaSound")
                if snd_c is not None and media.get("media_player") is not None:
                    ctx.safe_set_prop(snd_c, "media_player", media["media_player"])
                    ctx.safe_set_prop(snd_c, "auto_activate", True)
                _, scr_c = ctx.add_blueprint_component(sub_sys, dir_bp, root_h, unreal.StaticMeshComponent, "ScreenMesh")
                if scr_c is not None:
                    if plane_sm is not None:
                        ctx.safe_set_prop(scr_c, "static_mesh", plane_sm)
                    ctx.safe_set_prop(scr_c, "relative_location", unreal.Vector(100.0, 0.0, 0.0))
                    # The engine Plane lies flat (normal +Z). Pitch it +90 deg so the normal faces -X
                    # (toward ScreenCamera at the actor origin): local X -> world Z, local Y -> world Y.
                    # 100x100 plane * (1.125, 2.0) = 112.5 cm tall x 200 cm wide, exactly filling the
                    # 90 deg horizontal FOV at 100 cm distance in 16:9.
                    ctx.safe_set_prop(scr_c, "relative_rotation", unreal.Rotator(roll=0.0, pitch=90.0, yaw=0.0))
                    ctx.safe_set_prop(scr_c, "relative_scale3d", unreal.Vector(1.125, 2.0, 1.0))
                    ctx.safe_set_prop(scr_c, "cast_shadow", False)
                    ctx.safe_set_prop(scr_c, "collision_enabled", unreal.CollisionEnabled.NO_COLLISION)
                    if mats.get("cinema") is not None:
                        scr_c.set_material(0, mats["cinema"])
                    _scr_rot = ctx.safe_get_prop(scr_c, "relative_rotation")
                    _scr_scl = ctx.safe_get_prop(scr_c, "relative_scale3d")
                    ctx.log_info(
                        f"OpeningCinema screen: rot(pitch={_scr_rot.pitch},yaw={_scr_rot.yaw},roll={_scr_rot.roll}) "
                        f"scale=({_scr_scl.x},{_scr_scl.y},{_scr_scl.z})"
                    )
                _, cam_c = ctx.add_blueprint_component(sub_sys, dir_bp, root_h, unreal.CameraComponent, "ScreenCamera")
                if cam_c is not None:
                    ctx.safe_set_prop(cam_c, "field_of_view", 90.0)
                    ctx.safe_set_prop(cam_c, "constrain_aspect_ratio", False)
        bel.compile_blueprint(dir_bp)

        # --- BeginPlay: seen -> straight to Main Menu; else open + play media & warm up streaming ---
        n_bp = bel.create_entry_point(eg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, 0))
        t_g, f_g, as_g = BGF._wire_cast_gi(eg, ed, bel, gi_cls_path, bel.find_then_pin(n_bp), "OC.GI", ctx)
        sd_p = _gi_save_data(ed, bel, gi_cls_path, as_g, "OC.SD", ctx)
        n_v = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.IsValid")
        ctx._bp_wire(sd_p, bel.find_input_pin(n_v, "Object"), "OC.IsV")
        t_v, f_v = _branch(ed, bel, t_g, bel.find_result_pin(n_v), "OC.BrV", ctx)
        n_seen = ed.add_get_member_variable_node("OpeningCinemaSeen", sg_cls_path)
        ctx._bp_wire(sd_p, bel.find_self_pin(n_seen), "OC.SeenSelf")
        t_seen, f_seen = _branch(ed, bel, t_v, bel.find_result_pin(n_seen), "OC.BrSeen", ctx)
        # OpenLevel in BeginPlay can leave the new window blank through the entire
        # menu load. PC_OpeningCinema first presents the arrival card for one frame.
        _set_bool(ed, bel, "bFinished", "true", t_seen, "OC.Returning", ctx)

        # play path (SaveData invalid OR not seen yet)
        n_mp = ed.add_get_member_variable_node("MediaPlayer")
        n_ms = ed.add_get_member_variable_node("MediaSource")
        n_osl = ed.add_call_function_node("/Script/MediaAssets.MediaPlayer.OpenSource")
        ctx._bp_wire_all([f_seen, f_v, f_g], bel.find_execute_pin(n_osl), "OC.Open")
        ctx._bp_wire(bel.find_result_pin(n_mp), bel.find_input_pin(n_osl, "self"), "OC.OpenSelf")
        ctx._bp_wire(bel.find_result_pin(n_ms), bel.find_input_pin(n_osl, "MediaSource"), "OC.OpenSrc")
        t_ok, f_ok = _branch(ed, bel, bel.find_then_pin(n_osl), bel.find_output_pin(n_osl, "ReturnValue"), "OC.BrOk", ctx)
        p_play = _set_bool(ed, bel, "bOpened", "true", t_ok, "OC.SetOpened", ctx)
        n_play = ed.add_call_function_node("/Script/MediaAssets.MediaPlayer.Play")
        ctx._bp_wire(p_play, bel.find_execute_pin(n_play), "OC.Play")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("MediaPlayer")), bel.find_input_pin(n_play, "self"), "OC.PlaySelf")
        # Trigger real background texture streaming warmup while the intro movie plays
        n_warm = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.ExecuteConsoleCommand")
        ctx._bp_wire(bel.find_then_pin(n_play), bel.find_execute_pin(n_warm), "OC.WarmStream")
        ctx._bp_set_pin(n_warm, "Command", "r.Streaming.FramesForFullUpdate 1")
        # Diagnostic log: confirms intro movie playback & background warmup started
        n_log = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.PrintString")
        ctx._bp_wire(bel.find_then_pin(n_warm), bel.find_execute_pin(n_log), "OC.LogPlay")
        ctx._bp_set_pin(n_log, "InString", "OC_PLAY_START")
        ctx._bp_set_pin(n_log, "bPrintToScreen", "false")
        ctx._bp_set_pin(n_log, "bPrintToLog", "true")
        _call_self_fn(ed, bel, dir_cls_path, "FinishCinema", f_ok, "OC.FailFinish", ctx)

        # --- Tick: end-of-playback + fail-safe ---
        n_tick = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 600))
        dt_pin = bel.find_output_pin(n_tick, "DeltaSeconds")
        n_gf = ed.add_get_member_variable_node("bFinished")
        # Only keep ticking while NOT finished: the True pin of this Branch is the "already finished" case.
        _t_done, t_alive = _branch(ed, bel, bel.find_then_pin(n_tick), bel.find_result_pin(n_gf), "OC.TkFin", ctx)
        n_gel = ed.add_get_member_variable_node("Elapsed")
        n_add = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_DoubleDouble")
        ctx._bp_wire(bel.find_result_pin(n_gel), bel.find_input_pin(n_add, "A"), "OC.El.A")
        ctx._bp_wire(dt_pin, bel.find_input_pin(n_add, "B"), "OC.El.B")
        n_set_el = ed.add_set_member_variable_node("Elapsed")
        ctx._bp_wire(t_alive, bel.find_execute_pin(n_set_el), "OC.El.Exec")
        ctx._bp_wire(bel.find_result_pin(n_add), bel.find_input_pin(n_set_el, "Elapsed"), "OC.El.Val")
        n_gop = ed.add_get_member_variable_node("bOpened")
        t_op, f_op = _branch(ed, bel, bel.find_then_pin(n_set_el), bel.find_result_pin(n_gop), "OC.TkOpen", ctx)
        n_gt5 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Greater_DoubleDouble")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("Elapsed")), bel.find_input_pin(n_gt5, "A"), "OC.G5.A")
        ctx._bp_set_pin(n_gt5, "B", "5.0")
        t_g5, f_g5 = _branch(ed, bel, t_op, bel.find_result_pin(n_gt5), "OC.TkG5", ctx)
        n_isp = ed.add_call_function_node("/Script/MediaAssets.MediaPlayer.IsPlaying")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("MediaPlayer")), bel.find_input_pin(n_isp, "self"), "OC.IsP.Self")
        n_not = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
        ctx._bp_wire(bel.find_result_pin(n_isp), bel.find_input_pin(n_not, "A"), "OC.Not")
        t_end, f_end = _branch(ed, bel, t_g5, bel.find_result_pin(n_not), "OC.TkEnd", ctx)
        _call_self_fn(ed, bel, dir_cls_path, "FinishCinema", t_end, "OC.EndFinish", ctx)
        # fail-safe (fails to decode / stalls)
        n_gfs = ed.add_get_member_variable_node("FailSafeSeconds")
        n_gt = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Greater_DoubleDouble")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("Elapsed")), bel.find_input_pin(n_gt, "A"), "OC.FS.A")
        ctx._bp_wire(bel.find_result_pin(n_gfs), bel.find_input_pin(n_gt, "B"), "OC.FS.B")
        for _src, _tag in ((f_op, "OC.TkFS"), (f_g5, "OC.TkFS2"), (f_end, "OC.TkFS3")):
            t_fs, _f_fs = _branch(ed, bel, _src, bel.find_result_pin(n_gt), _tag, ctx)
            _call_self_fn(ed, bel, dir_cls_path, "FinishCinema", t_fs, f"{_tag}Finish", ctx)

        # --- FinishCinema custom event ---
        # Guard against double-finish: bFinished starts False, so the FIRST call must take the Else pin.
        _t_already, t_nf = _branch(ed, bel, bel.find_then_pin(n_fin), bel.find_result_pin(ed.add_get_member_variable_node("bFinished")), "OC.FinBr", ctx)
        p1 = _set_bool(ed, bel, "bFinished", "true", t_nf, "OC.FinSet", ctx)
        # Restore default texture streaming cadence so gameplay doesn't suffer FramesForFullUpdate=1 overhead!
        n_rst_s = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.ExecuteConsoleCommand")
        ctx._bp_wire(p1, bel.find_execute_pin(n_rst_s), "OC.RstStream")
        ctx._bp_set_pin(n_rst_s, "Command", "r.Streaming.FramesForFullUpdate 5")
        n_close = ed.add_call_function_node("/Script/MediaAssets.MediaPlayer.Close")
        ctx._bp_wire(bel.find_then_pin(n_rst_s), bel.find_execute_pin(n_close), "OC.Close")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("MediaPlayer")), bel.find_input_pin(n_close, "self"), "OC.CloseSelf")
        t_g2, f_g2, as_g2 = BGF._wire_cast_gi(eg, ed, bel, gi_cls_path, bel.find_then_pin(n_close), "OC.FinGI", ctx)
        sd2 = _gi_save_data(ed, bel, gi_cls_path, as_g2, "OC.FinSD", ctx)
        n_set_seen = ed.add_set_member_variable_node("OpeningCinemaSeen", sg_cls_path)
        ctx._bp_wire(t_g2, bel.find_execute_pin(n_set_seen), "OC.SetSeen")
        ctx._bp_wire(sd2, bel.find_self_pin(n_set_seen), "OC.SetSeenSelf")
        ctx._bp_set_pin(n_set_seen, "OpeningCinemaSeen", "true")
        n_persist = ed.add_call_function_node(f"{gi_cls_path}.PersistSave")
        ctx._bp_wire(bel.find_then_pin(n_set_seen), bel.find_execute_pin(n_persist), "OC.Persist")
        ctx._bp_wire(as_g2, bel.find_self_pin(n_persist), "OC.PersistSelf")
        # PC_OpeningCinema observes bFinished after the synchronous save and
        # applies the same presentation barrier on playback end or decode failure.

        ctx._bp_assert_clean_compile(dir_bp, "BP_OpeningCinemaDirector")
        cdo = unreal.get_default_object(dir_bp.generated_class())
        # PC_OpeningCinema owns end-of-playback + failsafe polling (Actor CDO can_ever_tick is read-only in UE 5.9 Python)
        try:
            tick_fn = cdo.get_editor_property("primary_actor_tick")
            if tick_fn is not None:
                ctx.safe_set_prop(tick_fn, "start_with_tick_enabled", True)
                cdo.set_editor_property("primary_actor_tick", tick_fn)
        except Exception:
            pass
        if media.get("media_player") is not None:
            ctx.safe_set_prop(cdo, "MediaPlayer", media["media_player"])
        if media.get("media_source") is not None:
            ctx.safe_set_prop(cdo, "MediaSource", media["media_source"])
        ctx.asset_save_loaded(dir_bp, only_if_is_dirty=False)
        out["cinema_director"] = dir_bp
        dir_cls_path = dir_bp.generated_class().get_path_name()
    else:
        dir_cls_path = ""

    # ------------------------------------------------------------------
    # PC_OpeningCinema (drives live background load bar 0..100% -> unlocks skip)
    # ------------------------------------------------------------------
    pc_oc = _new_bp(ctx, "PC_OpeningCinema", unreal.PlayerController)
    if pc_oc is not None:
        eg = bel.find_event_graph(pc_oc)
        ed = bge.get_graph_editor(eg)
        for vn, vt, vd in (
            ("Elapsed", t_float, "0.0"),
            ("SkipAfterSeconds", t_float, "5.5"),
            ("LoadTargetSeconds", t_float, "5.5"),
            ("LoadProgressPct", t_float, "0.0"),
            ("bLoadComplete", t_bool, "false"),
            ("bHasStartedPlaying", t_bool, "false"),
            ("bEnteringMenu", t_bool, "false"),
            ("bMenuOpened", t_bool, "false"),
            ("MenuQueueFrames", t_int, "0"),
            ("FailSafeSeconds", t_float, "32.0"),
            ("DirectorClassRef", t_actor_cls, ""),
        ):
            ed.add_member_variable(vn, vt, vd)
        bel.compile_blueprint(pc_oc)

        n_bp = bel.create_entry_point(eg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, 0))
        # Hide cursor during initial loading; show once bLoadComplete unlocks skip
        _prev_then = _set_cursor_flags(eg, ed, bel, bel.find_then_pin(n_bp), "OCPC", ctx, show_cursor=False)
        n_gac = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetActorOfClass")
        ctx._bp_wire(_prev_then, bel.find_execute_pin(n_gac), "OCPC.GAC")
        ctx._bp_wire(
            bel.find_result_pin(ed.add_get_member_variable_node("DirectorClassRef")),
            bel.find_input_pin(n_gac, "ActorClass"),
            "OCPC.Cls",
        )
        n_vt = ed.add_call_function_node("/Script/Engine.PlayerController.SetViewTargetWithBlend")
        ctx._bp_wire(bel.find_then_pin(n_gac), bel.find_execute_pin(n_vt), "OCPC.VT")
        ctx._bp_wire(bel.find_result_pin(n_gac), bel.find_input_pin(n_vt, "NewViewTarget"), "OCPC.VTTarget")
        ctx._bp_set_pin(n_vt, "BlendTime", "0.0")
        # 诊断日志 + 兜底自动退出：片尾 28s 后自动切入主菜单（匹配新版 26s 实机过场片）
        n_plog = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.PrintString")
        ctx._bp_wire(bel.find_then_pin(n_vt), bel.find_execute_pin(n_plog), "OCPC.Log")
        ctx._bp_set_pin(n_plog, "InString", "OCPC_BEGINPLAY_TIMER")
        ctx._bp_set_pin(n_plog, "bPrintToScreen", "false")
        ctx._bp_set_pin(n_plog, "bPrintToLog", "true")
        n_tmr = ed.add_call_function_node("/Script/Engine.KismetSystemLibrary.K2_SetTimer")
        ctx._bp_wire(bel.find_then_pin(n_plog), bel.find_execute_pin(n_tmr), "OCPC.Timer")
        ctx._bp_wire(bel.find_result_pin(n_gac), bel.find_input_pin(n_tmr, "Object"), "OCPC.TimerObj")
        ctx._bp_set_pin(n_tmr, "FunctionName", "FinishCinema")
        ctx._bp_set_pin(n_tmr, "Time", "28.0")
        ctx._bp_set_pin(n_tmr, "bLooping", "false")

        n_tick = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 400))
        n_dt_cl = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FMin")
        ctx._bp_wire(bel.find_output_pin(n_tick, "DeltaSeconds"), bel.find_input_pin(n_dt_cl, "A"), "OCPC.DtA")
        ctx._bp_set_pin(n_dt_cl, "B", "0.10")
        n_add = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_DoubleDouble")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("Elapsed")), bel.find_input_pin(n_add, "A"), "OCPC.El.A")
        ctx._bp_wire(bel.find_result_pin(n_dt_cl), bel.find_input_pin(n_add, "B"), "OCPC.El.B")
        n_set_el = ed.add_set_member_variable_node("Elapsed")
        ctx._bp_wire(bel.find_then_pin(n_tick), bel.find_execute_pin(n_set_el), "OCPC.El.Exec")
        ctx._bp_wire(bel.find_result_pin(n_add), bel.find_input_pin(n_set_el, "Elapsed"), "OCPC.El.Val")
        el_now = bel.find_output_pin(n_set_el, "Output_Get")

        # Advance LoadProgressPct = smoothstep(Elapsed / LoadTargetSeconds) * 100 & bLoadComplete
        n_ldiv = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Divide_DoubleDouble")
        ctx._bp_wire(el_now, bel.find_input_pin(n_ldiv, "A"), "OCPC.Ld.DivA")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("LoadTargetSeconds")), bel.find_input_pin(n_ldiv, "B"), "OCPC.Ld.DivB")
        n_lu = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FClamp")
        ctx._bp_wire(bel.find_result_pin(n_ldiv), bel.find_input_pin(n_lu, "Value"), "OCPC.Ld.UV")
        ctx._bp_set_pin(n_lu, "Min", "0.0")
        ctx._bp_set_pin(n_lu, "Max", "1.0")
        u_p = bel.find_result_pin(n_lu)
        n_uu = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        ctx._bp_wire(u_p, bel.find_input_pin(n_uu, "A"), "OCPC.Ld.UUA")
        ctx._bp_wire(u_p, bel.find_input_pin(n_uu, "B"), "OCPC.Ld.UUB")
        n_n2u = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        ctx._bp_wire(u_p, bel.find_input_pin(n_n2u, "A"), "OCPC.Ld.N2UA")
        ctx._bp_set_pin(n_n2u, "B", "-2.0")
        n_3m = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_DoubleDouble")
        ctx._bp_wire(bel.find_result_pin(n_n2u), bel.find_input_pin(n_3m, "A"), "OCPC.Ld.3MA")
        ctx._bp_set_pin(n_3m, "B", "3.0")
        n_sm = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        ctx._bp_wire(bel.find_result_pin(n_uu), bel.find_input_pin(n_sm, "A"), "OCPC.Ld.SmA")
        ctx._bp_wire(bel.find_result_pin(n_3m), bel.find_input_pin(n_sm, "B"), "OCPC.Ld.SmB")
        n_lmul = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        ctx._bp_wire(bel.find_result_pin(n_sm), bel.find_input_pin(n_lmul, "A"), "OCPC.Ld.MulA")
        ctx._bp_set_pin(n_lmul, "B", "100.0")
        n_lclp = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.FClamp")
        ctx._bp_wire(bel.find_result_pin(n_lmul), bel.find_input_pin(n_lclp, "Value"), "OCPC.Ld.ClpV")
        ctx._bp_set_pin(n_lclp, "Min", "0.0")
        ctx._bp_set_pin(n_lclp, "Max", "100.0")
        n_set_lp = ed.add_set_member_variable_node("LoadProgressPct")
        ctx._bp_wire(bel.find_then_pin(n_set_el), bel.find_execute_pin(n_set_lp), "OCPC.Ld.SetPct")
        ctx._bp_wire(bel.find_result_pin(n_lclp), bel.find_input_pin(n_set_lp, "LoadProgressPct"), "OCPC.Ld.PctV")
        n_lge = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_DoubleDouble")
        ctx._bp_wire(el_now, bel.find_input_pin(n_lge, "A"), "OCPC.Ld.GeA")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("LoadTargetSeconds")), bel.find_input_pin(n_lge, "B"), "OCPC.Ld.GeB")
        n_set_lc = ed.add_set_member_variable_node("bLoadComplete")
        ctx._bp_wire(bel.find_then_pin(n_set_lp), bel.find_execute_pin(n_set_lc), "OCPC.Ld.SetDone")
        ctx._bp_wire(bel.find_result_pin(n_lge), bel.find_input_pin(n_set_lc, "bLoadComplete"), "OCPC.Ld.DoneV")
        # Reveal mouse cursor once bLoadComplete unlocks skip so player can click anywhere to skip cleanly
        n_gpc_c = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerController")
        ctx._bp_set_pin(n_gpc_c, "PlayerIndex", "0")
        n_sc_c = bel.create_node_from_reference(eg, "set PlayerController.bShowMouseCursor", unreal.Vector2D(0, 0))
        ctx._bp_wire(bel.find_then_pin(n_set_lc), bel.find_execute_pin(n_sc_c), "OCPC.Ld.Cursor")
        ctx._bp_wire(bel.find_result_pin(n_gpc_c), bel.find_self_pin(n_sc_c), "OCPC.Ld.CurSelf")
        ctx._bp_wire(bel.find_output_pin(n_set_lc, "Output_Get"), bel.find_input_pin(n_sc_c, "bShowMouseCursor"), "OCPC.Ld.CurVal")

        # PlayerController always ticks -> poll playback start latch + end-of-playback + fail-safe here.
        n_pgac = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetActorOfClass")
        ctx._bp_wire(bel.find_then_pin(n_sc_c), bel.find_execute_pin(n_pgac), "OCPC.Poll.GAC")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("DirectorClassRef")), bel.find_input_pin(n_pgac, "ActorClass"), "OCPC.Poll.Cls")
        n_pcast = bel.create_node_from_reference(eg, f"cast {dir_cls_path}", unreal.Vector2D(0, 0))
        ctx._bp_wire(bel.find_then_pin(n_pgac), bel.find_execute_pin(n_pcast), "OCPC.Poll.Cast")
        ctx._bp_wire(bel.find_result_pin(n_pgac), bel.find_input_pin(n_pcast, "Object"), "OCPC.Poll.CastObj")
        p_as = ctx._bp_cast_obj_pin(n_pcast)

        def _fin(in_exec: Any, tag: str) -> None:
            n_c = ed.add_call_function_node(f"{dir_cls_path}.FinishCinema")
            ctx._bp_wire(in_exec, bel.find_execute_pin(n_c), f"{tag}.Fin")
            if p_as is not None:
                ctx._bp_wire(p_as, bel.find_self_pin(n_c), f"{tag}.FinSelf")

        finished = ed.add_get_member_variable_node("bFinished", dir_cls_path)
        ctx._bp_wire(p_as, bel.find_self_pin(finished), "OCPC.FinishedSelf")
        ending, playing = _branch(ed, bel, bel.find_then_pin(n_pcast), bel.find_result_pin(finished), "OCPC.Ending", ctx)
        card = _set_bool(ed, bel, "bHasStartedPlaying", "false", ending, "OCPC.ShowCard", ctx)
        card = _set_bool(ed, bel, "bEnteringMenu", "true", card, "OCPC.SetEntering", ctx)
        n_not_open = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Not_PreBool")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bMenuOpened")), bel.find_input_pin(n_not_open, "A"), "OCPC.NotOpen")
        t_unopened, _f_opened = _branch(ed, bel, card, bel.find_result_pin(n_not_open), "OCPC.BrNotOpen", ctx)
        n_add_mq = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_IntInt")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("MenuQueueFrames")), bel.find_input_pin(n_add_mq, "A"), "OCPC.MQAddA")
        ctx._bp_set_pin(n_add_mq, "B", "1")
        n_set_mq = ed.add_set_member_variable_node("MenuQueueFrames")
        ctx._bp_wire(t_unopened, bel.find_execute_pin(n_set_mq), "OCPC.MQSet")
        ctx._bp_wire(bel.find_result_pin(n_add_mq), bel.find_input_pin(n_set_mq, "MenuQueueFrames"), "OCPC.MQVal")
        mq_now = bel.find_output_pin(n_set_mq, "Output_Get")
        # Wait 3 rendered frames so DX12 swapchain visibly presents ArrivalTex + EnteringMenuTex before OpenLevel blocks.
        go, _wait = _branch(ed, bel, bel.find_then_pin(n_set_mq), _int_ge(ed, bel, mq_now, "3", "OCPC.MQGe3", ctx), "OCPC.Queue", ctx)
        p_mo = _set_bool(ed, bel, "bMenuOpened", "true", go, "OCPC.MarkOpened", ctx)
        _open_level(ed, bel, p_mo, "L_MainMenu", "OCPC.OpenMenu", ctx)

        n_pfs = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Greater_DoubleDouble")
        ctx._bp_wire(el_now, bel.find_input_pin(n_pfs, "A"), "OCPC.Poll.FS.A")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("FailSafeSeconds")), bel.find_input_pin(n_pfs, "B"), "OCPC.Poll.FS.B")
        t_pfs, f_pfs = _branch(ed, bel, playing, bel.find_result_pin(n_pfs), "OCPC.Poll.BrFS", ctx)
        _fin(t_pfs, "OCPC.Poll.FS")

        # Latch bHasStartedPlaying once MediaPlayer.IsPlaying() is True (prevents slow-disk >5s premature abort!)
        n_pbop = ed.add_get_member_variable_node("bOpened", dir_cls_path)
        if p_as is not None:
            ctx._bp_wire(p_as, bel.find_self_pin(n_pbop), "OCPC.Poll.BopSelf")
        t_pb, _f_pb = _branch(ed, bel, f_pfs, bel.find_result_pin(n_pbop), "OCPC.Poll.BrOpen", ctx)
        n_pmp = ed.add_get_member_variable_node("MediaPlayer", dir_cls_path)
        if p_as is not None:
            ctx._bp_wire(p_as, bel.find_self_pin(n_pmp), "OCPC.Poll.MpSelf")
        n_pisp = ed.add_call_function_node("/Script/MediaAssets.MediaPlayer.IsPlaying")
        ctx._bp_wire(bel.find_result_pin(n_pmp), bel.find_input_pin(n_pisp, "self"), "OCPC.Poll.IsP")
        t_playing, f_not_playing = _branch(ed, bel, t_pb, bel.find_result_pin(n_pisp), "OCPC.Poll.BrIsP", ctx)
        _set_bool(ed, bel, "bHasStartedPlaying", "true", t_playing, "OCPC.Poll.Latch", ctx)
        # Only end on !IsPlaying() AFTER we observed playback start (and Elapsed > 3.0s)
        n_pg3 = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Greater_DoubleDouble")
        ctx._bp_wire(el_now, bel.find_input_pin(n_pg3, "A"), "OCPC.Poll.G3.A")
        ctx._bp_set_pin(n_pg3, "B", "3.0")
        n_end_cond = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("bHasStartedPlaying")), bel.find_input_pin(n_end_cond, "A"), "OCPC.Poll.EndA")
        ctx._bp_wire(bel.find_result_pin(n_pg3), bel.find_input_pin(n_end_cond, "B"), "OCPC.Poll.EndB")
        t_pend, _f_pend = _branch(ed, bel, f_not_playing, bel.find_result_pin(n_end_cond), "OCPC.Poll.BrEnd", ctx)
        _fin(t_pend, "OCPC.Poll.End")

        for key in ("SpaceBar", "Escape", "LeftMouseButton"):
            kn = bel.create_entry_point(eg, f"entry Key|{key}", unreal.Vector2D(0, 800))
            BGF._set_input_key_flags(kn, execute_when_paused=False, consume_input=True)
            n_ge = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_DoubleDouble")
            ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("Elapsed")), bel.find_input_pin(n_ge, "A"), f"OCPC.{key}.A")
            ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("SkipAfterSeconds")), bel.find_input_pin(n_ge, "B"), f"OCPC.{key}.B")
            t_ok, _f_ok = _branch(ed, bel, bel.find_output_pin(kn, "Pressed"), bel.find_result_pin(n_ge), f"OCPC.{key}.Br", ctx)
            n_gac2 = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetActorOfClass")
            ctx._bp_wire(t_ok, bel.find_execute_pin(n_gac2), f"OCPC.{key}.GAC")
            ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("DirectorClassRef")), bel.find_input_pin(n_gac2, "ActorClass"), f"OCPC.{key}.Cls")
            n_cast = bel.create_node_from_reference(eg, f"cast {dir_cls_path}", unreal.Vector2D(0, 0))
            ctx._bp_wire(bel.find_then_pin(n_gac2), bel.find_execute_pin(n_cast), f"OCPC.{key}.Cast")
            ctx._bp_wire(bel.find_result_pin(n_gac2), bel.find_input_pin(n_cast, "Object"), f"OCPC.{key}.CastObj")
            as_pin = ctx._bp_cast_obj_pin(n_cast)
            n_call = ed.add_call_function_node(f"{dir_cls_path}.FinishCinema")
            ctx._bp_wire(bel.find_then_pin(n_cast), bel.find_execute_pin(n_call), f"OCPC.{key}.Fin")
            if as_pin is not None:
                ctx._bp_wire(as_pin, bel.find_self_pin(n_call), f"OCPC.{key}.FinSelf")

        ctx._bp_assert_clean_compile(pc_oc, "PC_OpeningCinema")
        cdo = unreal.get_default_object(pc_oc.generated_class())
        if out.get("cinema_director") is not None:
            ctx.safe_set_prop(cdo, "DirectorClassRef", out["cinema_director"].generated_class())
        ctx.asset_save_loaded(pc_oc, only_if_is_dirty=False)
        out["pc_cinema"] = pc_oc

    # ------------------------------------------------------------------
    # HUD_OpeningCinema (live 24-segment warm-gold loading bar over intro movie -> skip pill)
    # ------------------------------------------------------------------
    hud_oc = _new_bp(ctx, "HUD_OpeningCinema", unreal.HUD)
    if hud_oc is not None:
        heg = bel.find_event_graph(hud_oc)
        hed = bge.get_graph_editor(heg)
        hed.add_member_variable("ArrivalTex", t_tex, "")
        hed.add_member_variable("EnteringMenuTex", t_tex, "")
        hed.add_member_variable("LoadBarFrameTex", t_tex, "")
        hed.add_member_variable("SkipHintTex", t_tex, "")
        bel.compile_blueprint(hud_oc)
        pc_oc_cls_path = pc_oc.generated_class().get_path_name()

        n_draw = bel.create_entry_point(heg, "entry self.ReceiveDrawHUD", unreal.Vector2D(0, 0))
        n_fx = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Conv_IntToDouble")
        n_fy = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Conv_IntToDouble")
        ctx._bp_wire(bel.find_output_pin(n_draw, "SizeX"), bel.find_input_pin(n_fx, "InInt"), "OCH.FX")
        ctx._bp_wire(bel.find_output_pin(n_draw, "SizeY"), bel.find_input_pin(n_fy, "InInt"), "OCH.FY")
        fx_p = bel.find_result_pin(n_fx)
        fy_p = bel.find_result_pin(n_fy)
        n_gpc = hed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerController")
        ctx._bp_set_pin(n_gpc, "PlayerIndex", "0")
        n_cast = bel.create_node_from_reference(heg, f"cast {pc_oc_cls_path}", unreal.Vector2D(0, 0))
        ctx._bp_wire(bel.find_then_pin(n_draw), bel.find_execute_pin(n_cast), "OCH.Cast")
        ctx._bp_wire(bel.find_result_pin(n_gpc), bel.find_input_pin(n_cast, "Object"), "OCH.CastObj")
        as_pin = ctx._bp_cast_obj_pin(n_cast)

        started = hed.add_get_member_variable_node("bHasStartedPlaying", pc_oc_cls_path)
        ctx._bp_wire(as_pin, bel.find_self_pin(started), "OCH.StartedSelf")
        footage, card = _branch(hed, bel, bel.find_then_pin(n_cast), bel.find_result_pin(started), "OCH.Playing", ctx)
        p_card = BGF._hud_draw_tex_norm(hed, bel, card, "ArrivalTex", fx_p, fy_p,
                                        0.0, 0.0, 1.0, 1.0, "(R=1.0,G=1.0,B=1.0,A=1.0)", "OCH.Card", ctx)
        n_ent = hed.add_get_member_variable_node("bEnteringMenu", pc_oc_cls_path)
        if as_pin is not None:
            ctx._bp_wire(as_pin, bel.find_self_pin(n_ent), "OCH.EntSelf")
        t_ent, _f_ent = _branch(hed, bel, p_card, bel.find_result_pin(n_ent), "OCH.BrEnt", ctx)
        BGF._hud_draw_tex_norm(
            hed, bel, t_ent, "EnteringMenuTex", fx_p, fy_p,
            0.25, 0.865, 0.50, 58.0 / 720.0, "(R=1.0,G=1.0,B=1.0,A=0.98)", "OCH.Entering", ctx,
        )
        n_lc = hed.add_get_member_variable_node("bLoadComplete", pc_oc_cls_path)
        if as_pin is not None:
            ctx._bp_wire(as_pin, bel.find_self_pin(n_lc), "OCH.LcSelf")
        t_ready, f_loading = _branch(hed, bel, footage, bel.find_result_pin(n_lc), "OCH.BrReady", ctx)

        # Branch True (100% loaded): draw sleek Millennium Dream ready-to-skip pill
        BGF._hud_draw_tex_norm(
            hed, bel, t_ready, "SkipHintTex", fx_p, fy_p,
            0.25, 0.896, 0.50, 0.0806, "(R=1.0,G=1.0,B=1.0,A=0.96)", "OCH.Skip", ctx,
        )

        # Branch False (loading in background): draw bottom bar frame + live 24-segment warm-gold fill
        p_bar = BGF._hud_draw_tex_norm(
            hed, bel, f_loading, "LoadBarFrameTex", fx_p, fy_p,
            0.0, 622.0 / 720.0, 1.0, 98.0 / 720.0, "(R=1.0,G=1.0,B=1.0,A=0.98)", "OCH.BarBg", ctx,
        )
        n_lp = hed.add_get_member_variable_node("LoadProgressPct", pc_oc_cls_path)
        if as_pin is not None:
            ctx._bp_wire(as_pin, bel.find_self_pin(n_lp), "OCH.LpSelf")
        n_seg = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Multiply_DoubleDouble")
        ctx._bp_wire(bel.find_result_pin(n_lp), bel.find_input_pin(n_seg, "A"), "OCH.SegA")
        ctx._bp_set_pin(n_seg, "B", "0.24")
        n_seg_c = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.FClamp")
        ctx._bp_wire(bel.find_result_pin(n_seg), bel.find_input_pin(n_seg_c, "Value"), "OCH.SegClV")
        ctx._bp_set_pin(n_seg_c, "Min", "0.0")
        ctx._bp_set_pin(n_seg_c, "Max", "24.0")
        seg_val_p = bel.find_result_pin(n_seg_c)

        # Matches T_OC_LoadBar_Frame pixel geometry (1280x720 ref): bx0=320, bw=640, by0=662, pad=5, bh=3, gap=3
        # IMPORTANT: Use Greater_DoubleDouble(A=seg_val_p, B=f"{i}.0") because UE5 rejects literal default on pin A!
        oc_bx0, oc_bw, oc_by0, oc_pad, oc_bh, oc_gap, oc_n = 320.0, 640.0, 662.0, 5.0, 3.0, 3.0, 24
        oc_seg_w = (oc_bw - oc_pad * 2.0 - oc_gap * (oc_n - 1)) / oc_n
        oc_gold = "(R=0.79,G=0.51,B=0.13,A=0.98)"
        cur_seg_pins = [p_bar]
        for i in range(oc_n):
            n_gt = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Greater_DoubleDouble")
            ctx._bp_wire(seg_val_p, bel.find_input_pin(n_gt, "A"), f"OCH.Gt{i}A")
            ctx._bp_set_pin(n_gt, "B", f"{i}.0")
            n_br = hed.add_branch_node()
            ctx._bp_wire_all(cur_seg_pins, bel.find_execute_pin(n_br), f"OCH.Br{i}.Exec")
            ctx._bp_wire(bel.find_result_pin(n_gt), bel.find_condition_pin(n_br), f"OCH.Br{i}.Cond")
            n_dr = hed.add_call_function_node("/Script/Engine.HUD.DrawRect")
            ctx._bp_wire(bel.find_then_pin(n_br), bel.find_execute_pin(n_dr), f"OCH.Rect{i}")
            x0 = (oc_bx0 + oc_pad + i * (oc_seg_w + oc_gap)) / 1280.0
            y0 = (oc_by0 + oc_pad) / 720.0
            ctx._bp_wire(BGF._add_mul(hed, bel, fx_p, f"{x0:.6f}", f"OCH.X{i}", ctx), bel.find_input_pin(n_dr, "ScreenX"), f"OCH.RX{i}")
            ctx._bp_wire(BGF._add_mul(hed, bel, fy_p, f"{y0:.6f}", f"OCH.Y{i}", ctx), bel.find_input_pin(n_dr, "ScreenY"), f"OCH.RY{i}")
            ctx._bp_wire(BGF._add_mul(hed, bel, fx_p, f"{oc_seg_w / 1280.0:.6f}", f"OCH.W{i}", ctx), bel.find_input_pin(n_dr, "ScreenW"), f"OCH.RW{i}")
            ctx._bp_wire(BGF._add_mul(hed, bel, fy_p, f"{oc_bh / 720.0:.6f}", f"OCH.H{i}", ctx), bel.find_input_pin(n_dr, "ScreenH"), f"OCH.RH{i}")
            ctx._bp_set_pin(n_dr, "RectColor", oc_gold)
            cur_seg_pins = [bel.find_then_pin(n_dr), bel.find_else_pin(n_br)]

        ctx._bp_assert_clean_compile(hud_oc, "HUD_OpeningCinema")
        cdo = unreal.get_default_object(hud_oc.generated_class())
        arrival = texs.get("T_OC_Arrival") or texs.get("T_OC_LoadBar_Frame")
        if arrival is not None:
            ctx.safe_set_prop(cdo, "ArrivalTex", arrival)
        if texs.get("T_OC_EnteringMenu") is not None:
            ctx.safe_set_prop(cdo, "EnteringMenuTex", texs["T_OC_EnteringMenu"])
        if texs.get("T_OC_LoadBar_Frame") is not None:
            ctx.safe_set_prop(cdo, "LoadBarFrameTex", texs["T_OC_LoadBar_Frame"])
        if texs.get("T_OC_Skip") is not None:
            ctx.safe_set_prop(cdo, "SkipHintTex", texs["T_OC_Skip"])
        ctx.asset_save_loaded(hud_oc, only_if_is_dirty=False)
        out["hud_cinema"] = hud_oc

    # ------------------------------------------------------------------
    # GM_OpeningCinema
    # ------------------------------------------------------------------
    gm_oc = _new_bp(ctx, "GM_OpeningCinema", unreal.GameModeBase)
    if gm_oc is not None:
        bel.compile_blueprint(gm_oc)
        cdo = unreal.get_default_object(gm_oc.generated_class())
        ctx.safe_set_prop(cdo, "default_pawn_class", None)
        if out.get("pc_cinema") is not None:
            ctx.safe_set_prop(cdo, "player_controller_class", out["pc_cinema"].generated_class())
        if out.get("hud_cinema") is not None:
            ctx.safe_set_prop(cdo, "hud_class", out["hud_cinema"].generated_class())
        ctx._bp_assert_clean_compile(gm_oc, "GM_OpeningCinema")
        ctx.asset_save_loaded(gm_oc, only_if_is_dirty=False)
        out["gm_cinema"] = gm_oc

    # ------------------------------------------------------------------
    # BP_TapeDeskTape (one per VHS cassette; hit-tested by Actor tags)
    # ------------------------------------------------------------------
    tape_bp = _new_bp(ctx, "BP_TapeDeskTape", unreal.Actor)
    if tape_bp is not None:
        sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
        if sub_sys is not None:
            handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(tape_bp))
            if handles:
                root_h = handles[0]
                _, body = ctx.add_blueprint_component(sub_sys, tape_bp, root_h, unreal.StaticMeshComponent, "TapeBody")
                if body is not None:
                    if cube_sm is not None:
                        ctx.safe_set_prop(body, "static_mesh", cube_sm)
                    ctx.safe_set_prop(body, "relative_location", unreal.Vector(0.0, 0.0, 1.25))
                    ctx.safe_set_prop(body, "relative_scale3d", unreal.Vector(0.105, 0.19, 0.025))
                    ctx.safe_set_prop(body, "cast_shadow", True)
                    if mats.get("tape_shell") is not None:
                        body.set_material(0, mats["tape_shell"])
                _, label = ctx.add_blueprint_component(sub_sys, tape_bp, root_h, unreal.StaticMeshComponent, "TapeLabel")
                if label is not None:
                    if plane_sm is not None:
                        ctx.safe_set_prop(label, "static_mesh", plane_sm)
                    ctx.safe_set_prop(label, "relative_location", unreal.Vector(0.0, 0.0, 2.56))
                    ctx.safe_set_prop(label, "relative_rotation", unreal.Rotator(roll=0.0, pitch=0.0, yaw=90.0))
                    ctx.safe_set_prop(label, "relative_scale3d", unreal.Vector(0.17, 0.088, 1.0))
                    ctx.safe_set_prop(label, "cast_shadow", False)
                    ctx.safe_set_prop(label, "collision_enabled", unreal.CollisionEnabled.NO_COLLISION)
        ctx._bp_assert_clean_compile(tape_bp, "BP_TapeDeskTape")
        ctx.asset_save_loaded(tape_bp, only_if_is_dirty=False)
        out["tape"] = tape_bp

    # ------------------------------------------------------------------
    # BP_TapeDeskLamp (warm spot light + shade, [L] toggles it)
    # ------------------------------------------------------------------
    lamp_bp = _new_bp(ctx, "BP_TapeDeskLamp", unreal.Actor)
    if lamp_bp is not None:
        eg = bel.find_event_graph(lamp_bp)
        ed = bge.get_graph_editor(eg)
        for vn, vt, vd in (
            ("bLampOn", t_bool, "true"),
            ("LampIntensity", t_float, "200.0"),
        ):
            ed.add_member_variable(vn, vt, vd)
        bel.compile_blueprint(lamp_bp)
        lamp_cls_path = lamp_bp.generated_class().get_path_name()

        sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
        if sub_sys is not None:
            handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(lamp_bp))
            if handles:
                root_h = handles[0]
                _, spot = ctx.add_blueprint_component(sub_sys, lamp_bp, root_h, unreal.SpotLightComponent, "LampSpot")
                if spot is not None:
                    # Below the shade, aimed over the tapes instead of off the table's back edge.
                    ctx.safe_set_prop(spot, "relative_location", unreal.Vector(0.0, 6.0, 41.0))
                    ctx.safe_set_prop(spot, "relative_rotation", unreal.Rotator(roll=0.0, pitch=-48.0, yaw=145.0))
                    ctx.safe_set_prop(spot, "intensity_units", unreal.LightUnits.CANDELAS)
                    ctx.safe_set_prop(spot, "use_inverse_squared_falloff", True)
                    ctx.safe_set_prop(spot, "intensity", 200.0)
                    ctx.safe_set_prop(spot, "light_color", ctx.make_rgb_color(r=255, g=231, b=195, a=255))
                    ctx.safe_set_prop(spot, "use_temperature", True)
                    ctx.safe_set_prop(spot, "temperature", 2850.0)
                    ctx.safe_set_prop(spot, "inner_cone_angle", 44.0)
                    ctx.safe_set_prop(spot, "outer_cone_angle", 65.0)
                    ctx.safe_set_prop(spot, "attenuation_radius", 360.0)
                    ctx.safe_set_prop(spot, "source_radius", 4.0)
                    ctx.safe_set_prop(spot, "soft_source_radius", 4.0)
                    ctx.safe_set_prop(spot, "volumetric_scattering_intensity", 0.35)
                    ctx.safe_set_prop(spot, "cast_shadows", True)
                _, base = ctx.add_blueprint_component(sub_sys, lamp_bp, root_h, unreal.StaticMeshComponent, "LampBase")
                if base is not None:
                    if cyl_sm is not None:
                        ctx.safe_set_prop(base, "static_mesh", cyl_sm)
                    ctx.safe_set_prop(base, "relative_location", unreal.Vector(0.0, 0.0, 1.5))
                    ctx.safe_set_prop(base, "relative_scale3d", unreal.Vector(0.16, 0.16, 0.03))
                    if mats.get("lamp_enamel") is not None:
                        base.set_material(0, mats["lamp_enamel"])
                _, arm = ctx.add_blueprint_component(sub_sys, lamp_bp, root_h, unreal.StaticMeshComponent, "LampArm")
                if arm is not None:
                    if cyl_sm is not None:
                        ctx.safe_set_prop(arm, "static_mesh", cyl_sm)
                    ctx.safe_set_prop(arm, "relative_location", unreal.Vector(0.0, 0.0, 24.0))
                    ctx.safe_set_prop(arm, "relative_scale3d", unreal.Vector(0.02, 0.02, 0.46))
                _, shade = ctx.add_blueprint_component(sub_sys, lamp_bp, root_h, unreal.StaticMeshComponent, "LampShade")
                if shade is not None:
                    if cyl_sm is not None:
                        ctx.safe_set_prop(shade, "static_mesh", cyl_sm)
                    ctx.safe_set_prop(shade, "relative_location", unreal.Vector(0.0, 6.0, 47.0))
                    ctx.safe_set_prop(shade, "relative_scale3d", unreal.Vector(0.20, 0.20, 0.10))
                    ctx.safe_set_prop(shade, "cast_shadow", True)
                    if mats.get("lamp_enamel") is not None:
                        shade.set_material(0, mats["lamp_enamel"])
        bel.compile_blueprint(lamp_bp)

        n_tog = ed.add_custom_event_node("ToggleLamp")
        bel.compile_blueprint(lamp_bp)
        t_on, f_on = _branch(ed, bel, bel.find_then_pin(n_tog), bel.find_result_pin(ed.add_get_member_variable_node("bLampOn")), "Lamp.Br", ctx)
        p_off = _set_bool(ed, bel, "bLampOn", "false", t_on, "Lamp.Off", ctx)
        n_si = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
        ctx._bp_wire(p_off, bel.find_execute_pin(n_si), "Lamp.SetI0")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("LampSpot")), bel.find_input_pin(n_si, "self"), "Lamp.Self0")
        ctx._bp_set_pin(n_si, "NewIntensity", "0.0")
        p_on = _set_bool(ed, bel, "bLampOn", "true", f_on, "Lamp.On", ctx)
        n_si2 = ed.add_call_function_node("/Script/Engine.LightComponent.SetIntensity")
        ctx._bp_wire(p_on, bel.find_execute_pin(n_si2), "Lamp.SetI1")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("LampSpot")), bel.find_input_pin(n_si2, "self"), "Lamp.Self1")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("LampIntensity")), bel.find_input_pin(n_si2, "NewIntensity"), "Lamp.I1")

        ctx._bp_assert_clean_compile(lamp_bp, "BP_TapeDeskLamp")
        ctx.asset_save_loaded(lamp_bp, only_if_is_dirty=False)
        out["lamp"] = lamp_bp
        lamp_cls_path = lamp_bp.generated_class().get_path_name()
    else:
        lamp_cls_path = ""

    # ------------------------------------------------------------------
    return build_transport(ctx, out, gi_cls_path, audio_map, texs)


def build_transport(ctx, out, gi_cls_path, audio_map, texs):
    """Rebuild just the tape controls and HUD without touching the opening movie."""
    import build_transition as curtain
    bel, bge = unreal.BlueprintEditorLibrary, unreal.BlueprintGraphEditor
    t_bool = bel.get_basic_type_by_name("bool")
    t_int = bel.get_basic_type_by_name("int")
    t_float = bel.get_basic_type_by_name("float")
    t_sound = bel.get_object_reference_type(unreal.SoundBase)
    t_tex = bel.get_object_reference_type(unreal.Texture2D)
    t_actor_cls = bel.get_class_reference_type(unreal.Actor)
    lamp_cls_path = out["lamp"].generated_class().get_path_name() if out.get("lamp") else ""
    # PC_TapeDesk
    # ------------------------------------------------------------------
    pc_td = _new_bp(ctx, "PC_TapeDesk", unreal.PlayerController)
    if pc_td is not None:
        eg = bel.find_event_graph(pc_td)
        ed = bge.get_graph_editor(eg)
        for vn, vt, vd in (
            ("SelectedTape", t_int, "-1"),
            ("HoverTape", t_int, "-1"),
            ("PendingIndex", t_int, "-1"),
            ("bDeskLit", t_bool, "true"),
            ("bTransportSound", t_bool, "false"),
            ("bInserting", t_bool, "false"),
            ("bLoadingTape", t_bool, "false"),
            ("bOpened", t_bool, "false"),
            ("CompletedLoads", t_int, "-1"),
            ("InsertTimer", t_float, "0.0"),
            ("InsertDelay", t_float, str(12 * film.SHEETS / film.FPS)),
            ("bShowSealed", t_bool, "false"),
            ("SealedTimer", t_float, "0.0"),
            ("CameraClassRef", t_actor_cls, ""),
            ("LampClassRef", t_actor_cls, ""),
            ("SndPick", t_sound, ""),
            ("SndInsert", t_sound, ""),
            ("SndEject", t_sound, ""),
            ("SndLamp", t_sound, ""),
            ("SndRewind", t_sound, ""),
        ):
            ed.add_member_variable(vn, vt, vd)
        bel.compile_blueprint(pc_td)
        pc_td_cls_path = pc_td.generated_class().get_path_name()

        ce: Dict[str, Any] = {}
        for cname in ("UpdateHover", "DoInsert", "DoResolve", "ToggleLamp"):
            ce[cname] = ed.add_custom_event_node(cname)
        bel.compile_blueprint(pc_td)

        def _self(name: str, in_exec: Any, tag: str) -> Any:
            nc = ed.add_call_function_node(f"{pc_td_cls_path}.{name}")
            ctx._bp_wire(in_exec, bel.find_execute_pin(nc), f"{tag}->{name}")
            return bel.find_then_pin(nc)

        # --- BeginPlay: mouse cursor + GameAndUIEx + fixed camera + sync Retro540p & Audio ---
        n_bp = bel.create_entry_point(eg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, 0))
        _prev_then = _set_cursor_flags(eg, ed, bel, bel.find_then_pin(n_bp), "TDPC", ctx, show_cursor=True)
        n_gac = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetActorOfClass")
        ctx._bp_wire(_prev_then, bel.find_execute_pin(n_gac), "TDPC.GAC")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("CameraClassRef")), bel.find_input_pin(n_gac, "ActorClass"), "TDPC.CamCls")
        n_vt = ed.add_call_function_node("/Script/Engine.PlayerController.SetViewTargetWithBlend")
        ctx._bp_wire(bel.find_then_pin(n_gac), bel.find_execute_pin(n_vt), "TDPC.VT")
        ctx._bp_wire(bel.find_result_pin(n_gac), bel.find_input_pin(n_vt, "NewViewTarget"), "TDPC.VTTarget")
        ctx._bp_set_pin(n_vt, "BlendTime", "0.0")
        t_gi_bp, _f_gi_bp, as_gi_bp = BGF._wire_cast_gi(eg, ed, bel, gi_cls_path, bel.find_then_pin(n_vt), "TDPC.GI", ctx)
        n_aq_td = ed.add_call_function_node(f"{gi_cls_path}.ApplyQualityAndAudio")
        ctx._bp_wire(t_gi_bp, bel.find_execute_pin(n_aq_td), "TDPC.ApplyQ")
        ctx._bp_wire(as_gi_bp, bel.find_self_pin(n_aq_td), "TDPC.GISelf")

        # The Blender desk uses its original Act IV projection, including the low 00 sleeve.
        graph = Graph(ctx, ed, bel)
        gi = gi_cls_path, as_gi_bp
        # In -game, even non-streaming UI textures may still be editor checkerboards.
        compiled = graph.finish_editor_assets(bel.find_then_pin(n_aq_td), textures=True)
        auto, _ = graph.test(compiled, graph.var("bPlayPrologueTape", gi))
        auto = graph.assign(auto, "bPlayPrologueTape", "false", gi)
        _self("DoInsert", graph.assign(auto, "SelectedTape", 0), "TDPC.Auto00")
        film.hover(ctx, BGF, ed, bel, bel.find_then_pin(ce["UpdateHover"]))

        def idle_input(entry):
            return graph.test(bel.find_output_pin(entry, "Pressed"), graph.var("bInserting"))[1]

        # --- DoInsert ---
        t_busy, _f_busy = _branch(ed, bel, bel.find_then_pin(ce["DoInsert"]), bel.find_result_pin(ed.add_get_member_variable_node("bInserting")), "TDPC.Ins.Busy", ctx)
        sel_p = bel.find_result_pin(ed.add_get_member_variable_node("SelectedTape"))
        t_sel, _f_sel = _branch(ed, bel, _f_busy, _int_ge(ed, bel, sel_p, "0", "TDPC.Ins.Ge", ctx), "TDPC.Ins.Sel", ctx)
        p = graph.assign(t_sel, "PendingIndex", sel_p)
        sealed, playable = graph.test(p, graph.calc("Greater_IntInt", A=graph.var("PendingIndex"), B=2))
        p = graph.assign(playable, "bShowSealed", "false")
        p = graph.assign(p, "bTransportSound", "false")
        p = graph.assign(p, "bInserting", "true")
        p = graph.assign(p, "InsertTimer", "0.0")
        n_gpc_ins = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerController")
        ctx._bp_set_pin(n_gpc_ins, "PlayerIndex", "0")
        cur = bel.create_node_from_reference(eg, "set PlayerController.bShowMouseCursor", unreal.Vector2D(0, 0))
        ctx._bp_wire(bel.find_result_pin(n_gpc_ins), bel.find_self_pin(cur), "TDPC.Ins.CurSelf")
        ctx._bp_set_pin(cur, "bShowMouseCursor", "false")
        _play2d(ed, bel, graph.chain(p, cur), "SndPick", "0.85", "1.0", "TDPC.Pick", ctx)

        # Only commit a tape once playback has begun on the CRT.
        p_r = bel.find_then_pin(ce["DoResolve"])
        pi_p = bel.find_result_pin(ed.add_get_member_variable_node("PendingIndex"))
        t_00, f_00 = _branch(ed, bel, p_r, _int_eq(ed, bel, pi_p, "0", "TDPC.Res.Eq0", ctx), "TDPC.Res.Br0", ctx)
        t_g0, _f_g0, as_g0 = BGF._wire_cast_gi(eg, ed, bel, gi_cls_path, t_00, "TDPC.Res.GI0", ctx)
        n_tut = ed.add_call_function_node(f"{gi_cls_path}.PrepareTutorialTape")
        ctx._bp_wire(t_g0, bel.find_execute_pin(n_tut), "TDPC.Res.Tut")
        ctx._bp_wire(as_g0, bel.find_self_pin(n_tut), "TDPC.Res.TutSelf")
        t_01, f_01 = _branch(ed, bel, f_00, _int_eq(ed, bel, pi_p, "1", "TDPC.Res.Eq1", ctx), "TDPC.Res.Br1", ctx)
        t_g1, _f_g1, as_g1 = BGF._wire_cast_gi(eg, ed, bel, gi_cls_path, t_01, "TDPC.Res.GI1", ctx)
        n_pat = ed.add_call_function_node(f"{gi_cls_path}.PreparePatrolTape")
        ctx._bp_wire(t_g1, bel.find_execute_pin(n_pat), "TDPC.Res.Pat")
        ctx._bp_wire(as_g1, bel.find_self_pin(n_pat), "TDPC.Res.PatSelf")
        # The 02 investigation must preserve an existing 01 slot, including its meter count.
        second, other = graph.test(f_01,graph.calc("EqualEqual_IntInt",A=pi_p,B=2))
        entered, _, second_gi = BGF._wire_cast_gi(eg, ed, bel, gi_cls_path, second, "TDPC.Res.GI2", ctx)
        case = graph.assign(entered, "bStartInTutorialMode", "false", (gi_cls_path,second_gi))
        case = graph.assign(case, "PendingTargetLevel", "L_2F_BeanMill", (gi_cls_path,second_gi))
        prepared = graph.assign([bel.find_then_pin(n_pat), bel.find_then_pin(n_tut), case], "bLoadingTape", "true")
        ready, _, load_gi = BGF._wire_cast_gi(eg, ed, bel, gi_cls_path, prepared, "TDPC.Load", ctx)
        ready = graph.assign(ready, "TransitionStage", 0, (gi_cls_path, load_gi))
        graph.assign(ready, "TransitionDisplayPct", 0., (gi_cls_path, load_gi))
        sealed = graph.assign([sealed, other], "SelectedTape", "-1")
        p_s = _set_bool(ed, bel, "bShowSealed", "true", sealed, "TDPC.Res.Sealed", ctx)
        p_s = _set_float(ed, bel, "SealedTimer", "3.2", p_s, "TDPC.Res.SealedT", ctx)
        _play2d(ed, bel, p_s, "SndEject", "0.90", "1.0", "TDPC.Res.Snd", ctx)

        # --- ToggleLamp ---
        n_lg = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetActorOfClass")
        toggle = graph.assign(bel.find_then_pin(ce["ToggleLamp"]), "bDeskLit",
                              graph.calc("Not_PreBool", A=graph.var("bDeskLit")))
        ctx._bp_wire(toggle, bel.find_execute_pin(n_lg), "TDPC.Lamp.GAC")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("LampClassRef")), bel.find_input_pin(n_lg, "ActorClass"), "TDPC.Lamp.Cls")
        n_lcast = bel.create_node_from_reference(eg, f"cast {lamp_cls_path}", unreal.Vector2D(0, 0))
        ctx._bp_wire(bel.find_then_pin(n_lg), bel.find_execute_pin(n_lcast), "TDPC.Lamp.Cast")
        ctx._bp_wire(bel.find_result_pin(n_lg), bel.find_input_pin(n_lcast, "Object"), "TDPC.Lamp.CastObj")
        lamp_as = ctx._bp_cast_obj_pin(n_lcast)
        n_lcall = ed.add_call_function_node(f"{lamp_cls_path}.ToggleLamp")
        ctx._bp_wire(bel.find_then_pin(n_lcast), bel.find_execute_pin(n_lcall), "TDPC.Lamp.Call")
        if lamp_as is not None:
            ctx._bp_wire(lamp_as, bel.find_self_pin(n_lcall), "TDPC.Lamp.CallSelf")
        _play2d(ed, bel, bel.find_then_pin(n_lcall), "SndLamp", "0.90", "1.0", "TDPC.Lamp.Snd", ctx)

        # --- Tick: insert timer + sealed toast timer + hover refresh ---
        n_tick = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 1400))
        dt_pin = bel.find_output_pin(n_tick, "DeltaSeconds")
        loading, p_t = graph.test(bel.find_then_pin(n_tick), graph.var("bLoadingTape"))
        curtain.load_step(ctx, ed, bel, eg, gi_cls_path, loading)
        t_ins, f_ins = _branch(ed, bel, p_t, bel.find_result_pin(ed.add_get_member_variable_node("bInserting")), "TDPC.Tk.Ins", ctx)
        n_add = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Add_DoubleDouble")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("InsertTimer")), bel.find_input_pin(n_add, "A"), "TDPC.Tk.A")
        dt = graph.calc("FClamp", Value=dt_pin, Min=0., Max=.083333)
        ctx._bp_wire(dt, bel.find_input_pin(n_add, "B"), "TDPC.Tk.B")
        n_st = ed.add_set_member_variable_node("InsertTimer")
        ctx._bp_wire(t_ins, bel.find_execute_pin(n_st), "TDPC.Tk.Set")
        ctx._bp_wire(bel.find_result_pin(n_add), bel.find_input_pin(n_st, "InsertTimer"), "TDPC.Tk.SetVal")
        n_ge = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_DoubleDouble")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("InsertTimer")), bel.find_input_pin(n_ge, "A"), "TDPC.Tk.Ge.A")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("InsertDelay")), bel.find_input_pin(n_ge, "B"), "TDPC.Tk.Ge.B")
        t_done, _f_done = _branch(ed, bel, bel.find_then_pin(n_st), bel.find_result_pin(n_ge), "TDPC.Tk.Done", ctx)
        _self("DoResolve", t_done, "TDPC.Tk.Res")
        # Existing transport foley starts as the slot opens. No rewind before playback.
        cue = graph.calc("GreaterEqual_DoubleDouble", A=graph.var("InsertTimer"), B=31/film.FPS)
        fire, _ = graph.test(_f_done, graph.calc("BooleanAND", A=cue, B=graph.calc("Not_PreBool", A=graph.var("bTransportSound"))))
        _play2d(ed, bel, graph.assign(fire, "bTransportSound", "true"), "SndInsert", "0.95", "1.0", "TDPC.Insert", ctx)
        f_ins = _self("UpdateHover", f_ins, "TDPC.Tk.Hov")
        t_sealed, f_sealed = _branch(ed, bel, f_ins, bel.find_result_pin(ed.add_get_member_variable_node("bShowSealed")), "TDPC.Tk.Sl", ctx)
        n_sub = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.Subtract_DoubleDouble")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("SealedTimer")), bel.find_input_pin(n_sub, "A"), "TDPC.Tk.S.A")
        ctx._bp_wire(dt_pin, bel.find_input_pin(n_sub, "B"), "TDPC.Tk.S.B")
        n_ss = ed.add_set_member_variable_node("SealedTimer")
        ctx._bp_wire(t_sealed, bel.find_execute_pin(n_ss), "TDPC.Tk.SSet")
        ctx._bp_wire(bel.find_result_pin(n_sub), bel.find_input_pin(n_ss, "SealedTimer"), "TDPC.Tk.SVal")
        n_le = ed.add_call_function_node("/Script/Engine.KismetMathLibrary.LessEqual_DoubleDouble")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("SealedTimer")), bel.find_input_pin(n_le, "A"), "TDPC.Tk.Le.A")
        ctx._bp_set_pin(n_le, "B", "0.0")
        t_off, _f_off = _branch(ed, bel, bel.find_then_pin(n_ss), bel.find_result_pin(n_le), "TDPC.Tk.Off", ctx)
        _set_bool(ed, bel, "bShowSealed", "false", t_off, "TDPC.Tk.Clr", ctx)

        # Selecting a playable tape starts the transport immediately.
        for i, key in enumerate(("Zero","One","Two","Three","Four","Five","Six","Seven")):
            kn = bel.create_entry_point(eg, f"entry Key|{key}", unreal.Vector2D(0, 2000+i*120))
            BGF._set_input_key_flags(kn, execute_when_paused=False, consume_input=True)
            _self("DoInsert", graph.assign(idle_input(kn), "SelectedTape", i), f"TDPC.K{i}")
        lamp = bel.create_entry_point(eg, "entry Key|L", unreal.Vector2D(0, 3200))
        BGF._set_input_key_flags(lamp, execute_when_paused=False, consume_input=True)
        _self("ToggleLamp", idle_input(lamp), "TDPC.Lamp")
        kn_esc = bel.create_entry_point(eg, "entry Key|Escape", unreal.Vector2D(0, 3400))
        BGF._set_input_key_flags(kn_esc, execute_when_paused=False, consume_input=True)
        t_ge, _f_ge, as_ge = BGF._wire_cast_gi(eg, ed, bel, gi_cls_path, idle_input(kn_esc), "TDPC.Esc.GI", ctx)
        n_ret = ed.add_call_function_node(f"{gi_cls_path}.ReturnToMainMenu")
        ctx._bp_wire(t_ge, bel.find_execute_pin(n_ret), "TDPC.Esc.Ret")
        ctx._bp_wire(as_ge, bel.find_self_pin(n_ret), "TDPC.Esc.Self")
        kn_f2 = bel.create_entry_point(eg, "entry Key|F2", unreal.Vector2D(0, 3600))
        BGF._set_input_key_flags(kn_f2, execute_when_paused=False, consume_input=True)
        t_gf, _f_gf, as_gf = BGF._wire_cast_gi(eg, ed, bel, gi_cls_path, idle_input(kn_f2), "TDPC.F2.GI", ctx)
        n_tog = ed.add_call_function_node(f"{gi_cls_path}.ToggleRetro540p")
        ctx._bp_wire(t_gf, bel.find_execute_pin(n_tog), "TDPC.F2.Tog")
        ctx._bp_wire(as_gf, bel.find_self_pin(n_tog), "TDPC.F2.Self")
        _play2d(ed, bel, bel.find_then_pin(n_tog), "SndLamp", "0.75", "1.16", "TDPC.F2.Snd", ctx)

        kn_lmb = bel.create_entry_point(eg, "entry Key|LeftMouseButton", unreal.Vector2D(0, 3800))
        BGF._set_input_key_flags(kn_lmb, execute_when_paused=False, consume_input=True)
        mouse = _self("UpdateHover", idle_input(kn_lmb), "TDPC.M.Hov")
        _self("DoInsert", graph.assign(mouse, "SelectedTape", graph.var("HoverTape")), "TDPC.M.Click")

        ctx._bp_assert_clean_compile(pc_td, "PC_TapeDesk")
        cdo = unreal.get_default_object(pc_td.generated_class())
        ctx.safe_set_prop(cdo, "CameraClassRef", unreal.CameraActor.static_class())
        if out.get("lamp") is not None:
            ctx.safe_set_prop(cdo, "LampClassRef", out["lamp"].generated_class())
        for vn, an in (
            ("SndPick", "SFX_TD_Tape_Pick"),
            ("SndInsert", "SFX_TD_VCR_Insert"),
            ("SndEject", "SFX_TD_VCR_Eject"),
            ("SndRewind", "SFX_TD_VCR_Rewind"),
            ("SndLamp", "SFX_TD_Lamp_Click"),
        ):
            snd = audio_map.get(an) or ctx.asset_load(f"{ctx.AUDIO_DEST_DIR}/{an}")
            if snd is not None:
                ctx.safe_set_prop(cdo, vn, snd)
        ctx.asset_save_loaded(pc_td, only_if_is_dirty=False)
        out["pc_tapedesk"] = pc_td

    # ------------------------------------------------------------------
    # HUD_TapeDesk
    # ------------------------------------------------------------------
    hud_td = _new_bp(ctx, "HUD_TapeDesk", unreal.HUD)
    if hud_td is not None and out.get("pc_tapedesk") is not None:
        heg = bel.find_event_graph(hud_td)
        hed = bge.get_graph_editor(heg)
        hud_vars = [("HeaderTex", "T_TD_Header"), ("HintTex", "T_TD_Hint"), ("InsertingTex", "T_TD_Inserting"),
                    ("SealedTex", "T_TD_Sealed"), ("LampOffTex", "T_TD_LampOff")]
        hud_vars += [(f"SelTex_{code}", f"T_TD_Sel_{code}") for code, _t, _s in TAPE_TITLES]
        hud_vars += [(key, 'T_TD_'+key) for key in film.NAMES]
        texs.update(curtain.ensure_loading_textures(ctx))
        hud_vars.extend(curtain.curtain_vars())
        for vn, _tk in hud_vars:
            hed.add_member_variable(vn, t_tex, "")
        bel.compile_blueprint(hud_td)
        pc_td_cls = out["pc_tapedesk"].generated_class().get_path_name()

        n_draw = bel.create_entry_point(heg, "entry self.ReceiveDrawHUD", unreal.Vector2D(0, 0))
        n_fx = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Conv_IntToDouble")
        n_fy = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Conv_IntToDouble")
        ctx._bp_wire(bel.find_output_pin(n_draw, "SizeX"), bel.find_input_pin(n_fx, "InInt"), "TDH.FX")
        ctx._bp_wire(bel.find_output_pin(n_draw, "SizeY"), bel.find_input_pin(n_fy, "InInt"), "TDH.FY")
        fx_p = bel.find_result_pin(n_fx)
        fy_p = bel.find_result_pin(n_fy)
        n_gpc = hed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerController")
        ctx._bp_set_pin(n_gpc, "PlayerIndex", "0")
        n_cast = bel.create_node_from_reference(heg, f"cast {pc_td_cls}", unreal.Vector2D(0, 0))
        ctx._bp_wire(bel.find_then_pin(n_draw), bel.find_execute_pin(n_cast), "TDH.Cast")
        ctx._bp_wire(bel.find_result_pin(n_gpc), bel.find_input_pin(n_cast, "Object"), "TDH.CastObj")
        as_p = ctx._bp_cast_obj_pin(n_cast)

        def _pc_var(vn: str, tag: str) -> Any:
            n = hed.add_get_member_variable_node(vn, pc_td_cls)
            if as_p is not None:
                ctx._bp_wire(as_p, bel.find_self_pin(n), f"{tag}.Self")
            return bel.find_result_pin(n)

        loading, playing = Graph(ctx, hed, bel).test(bel.find_then_pin(n_cast), _pc_var("bLoadingTape","TD.Loading"))
        curtain.draw_curtain(ctx, hed, bel, heg, gi_cls_path, loading, fx_p, fy_p)
        desk = film.draw(ctx, hed, bel, playing, _pc_var, fx_p, fy_p)
        ex = BGF._hud_draw_tex_norm(hed, bel, desk, "HeaderTex", fx_p, fy_p, 0.03, 0.035, 0.375, 0.122, "(R=1.0,G=1.0,B=1.0,A=0.96)", "TDH.Header", ctx)
        ex = BGF._hud_draw_tex_norm(hed, bel, ex, "HintTex", fx_p, fy_p, 0.078, 0.929, 0.844, 0.069, "(R=1.0,G=1.0,B=1.0,A=0.95)", "TDH.Hint", ctx)
        # Selection label: SelectedTape (keyboard [0]-[7] or click) always wins; mouse hover only when
        # nothing is selected yet.
        sel_p = _pc_var("SelectedTape", "TDH.Sel")
        hov_p = _pc_var("HoverTape", "TDH.Hov")
        n_sel_ge0 = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_IntInt")
        ctx._bp_wire(sel_p, bel.find_input_pin(n_sel_ge0, "A"), "TDH.SelGe.A")
        ctx._bp_set_pin(n_sel_ge0, "B", "0")
        n_sel_lt0 = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.Less_IntInt")
        ctx._bp_wire(sel_p, bel.find_input_pin(n_sel_lt0, "A"), "TDH.SelLt.A")
        ctx._bp_set_pin(n_sel_lt0, "B", "0")
        n_hov_ge0 = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.GreaterEqual_IntInt")
        ctx._bp_wire(hov_p, bel.find_input_pin(n_hov_ge0, "A"), "TDH.HovGe.A")
        ctx._bp_set_pin(n_hov_ge0, "B", "0")
        n_or = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanOR")
        ctx._bp_wire(bel.find_result_pin(n_sel_ge0), bel.find_input_pin(n_or, "A"), "TDH.Or.A")
        ctx._bp_wire(bel.find_result_pin(n_hov_ge0), bel.find_input_pin(n_or, "B"), "TDH.Or.B")
        t_any, f_any = _branch(hed, bel, ex, bel.find_result_pin(n_or), "TDH.BrAny", ctx)
        cur = t_any
        sel_done_pins: List[Any] = [f_any]
        for i, (code, _t, _s) in enumerate(TAPE_TITLES):
            n_eq_sel = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
            ctx._bp_wire(sel_p, bel.find_input_pin(n_eq_sel, "A"), f"TDH.EqS{i}.A")
            ctx._bp_set_pin(n_eq_sel, "B", str(i))
            n_eq_hov = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.EqualEqual_IntInt")
            ctx._bp_wire(hov_p, bel.find_input_pin(n_eq_hov, "A"), f"TDH.EqH{i}.A")
            ctx._bp_set_pin(n_eq_hov, "B", str(i))
            n_hov_ok = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanAND")
            ctx._bp_wire(bel.find_result_pin(n_sel_lt0), bel.find_input_pin(n_hov_ok, "A"), f"TDH.HOk{i}.A")
            ctx._bp_wire(bel.find_result_pin(n_eq_hov), bel.find_input_pin(n_hov_ok, "B"), f"TDH.HOk{i}.B")
            n_pick = hed.add_call_function_node("/Script/Engine.KismetMathLibrary.BooleanOR")
            ctx._bp_wire(bel.find_result_pin(n_eq_sel), bel.find_input_pin(n_pick, "A"), f"TDH.Pk{i}.A")
            ctx._bp_wire(bel.find_result_pin(n_hov_ok), bel.find_input_pin(n_pick, "B"), f"TDH.Pk{i}.B")
            t_i, f_i = _branch(hed, bel, cur, bel.find_result_pin(n_pick), f"TDH.Br{i}", ctx)
            p_sel_i = BGF._hud_draw_tex_norm(hed, bel, t_i, f"SelTex_{code}", fx_p, fy_p, 0.564, 0.038, 0.406, 0.092, "(R=1.0,G=1.0,B=1.0,A=0.96)", f"TDH.Sel{i}", ctx)
            sel_done_pins.append(p_sel_i)
            cur = f_i
        sel_done_pins.append(cur)

        draw = Graph(ctx, hed, bel)
        sealed, clear = draw.test(sel_done_pins, _pc_var("bShowSealed", "TDH.Sealed"))
        toast = BGF._hud_draw_tex_norm(hed, bel, sealed, "SealedTex", fx_p, fy_p, 0.564, 0.145, 0.406, 0.103,
                                        "(R=1.0,G=1.0,B=1.0,A=0.98)", "TDH.Sealed", ctx)
        _, dim = draw.test([toast, clear], _pc_var("bDeskLit", "TDH.Lamp"))
        BGF._hud_draw_tex_norm(hed, bel, dim, "LampOffTex", fx_p, fy_p, 0.03, 0.172, 0.266, 0.070,
                               "(R=1.0,G=1.0,B=1.0,A=0.94)", "TDH.LampOff", ctx)

        ctx._bp_assert_clean_compile(hud_td, "HUD_TapeDesk")
        cdo = unreal.get_default_object(hud_td.generated_class())
        for vn, tk in hud_vars:
            if texs.get(tk) is not None:
                ctx.safe_set_prop(cdo, vn, texs[tk])
        ctx.asset_save_loaded(hud_td, only_if_is_dirty=False)
        out["hud_tapedesk"] = hud_td

    # ------------------------------------------------------------------
    # GM_TapeDesk
    # ------------------------------------------------------------------
    gm_td = _new_bp(ctx, "GM_TapeDesk", unreal.GameModeBase)
    if gm_td is not None:
        bel.compile_blueprint(gm_td)
        cdo = unreal.get_default_object(gm_td.generated_class())
        ctx.safe_set_prop(cdo, "default_pawn_class", None)
        if out.get("pc_tapedesk") is not None:
            ctx.safe_set_prop(cdo, "player_controller_class", out["pc_tapedesk"].generated_class())
        if out.get("hud_tapedesk") is not None:
            ctx.safe_set_prop(cdo, "hud_class", out["hud_tapedesk"].generated_class())
        ctx._bp_assert_clean_compile(gm_td, "GM_TapeDesk")
        ctx.asset_save_loaded(gm_td, only_if_is_dirty=False)
        out["gm_tapedesk"] = gm_td

    return out


# ---------------------------------------------------------------------------
# 5) Levels
# ---------------------------------------------------------------------------
def _prepare_level(ctx: Any, map_path: str) -> Any:
    """Create (or load + clear) a level and return the LevelEditorSubsystem."""
    ctx.ensure_dir("/Game/Maps")
    level_sub = ctx.get_subsystem("LevelEditorSubsystem")
    ell = getattr(unreal, "EditorLevelLibrary", None)
    new_ok = False
    if not ctx.asset_exists(map_path):
        if level_sub is not None and hasattr(level_sub, "new_level"):
            new_ok = bool(level_sub.new_level(map_path))
        elif ell is not None and hasattr(ell, "new_level"):
            new_ok = bool(ell.new_level(map_path))
    if not new_ok:
        if level_sub is not None and hasattr(level_sub, "load_level") and ctx.asset_exists(map_path):
            level_sub.load_level(map_path)
        actor_sub = ctx.get_subsystem("EditorActorSubsystem")
        existing = list(actor_sub.get_all_level_actors() or []) if actor_sub and hasattr(actor_sub, "get_all_level_actors") else []
        skip_cls = {
            "WorldSettings", "Brush", "DefaultPhysicsVolume", "GameNetworkManager",
            "AbstractNavData", "GameplayDebuggerPlayerManager", "ChaosDebugDrawActor",
        }
        for act in existing:
            try:
                if act.get_class().get_name() in skip_cls:
                    continue
                if actor_sub and hasattr(actor_sub, "destroy_actor"):
                    actor_sub.destroy_actor(act)
            except Exception:
                pass
    return level_sub


def _save_level(ctx: Any, level_sub: Any) -> None:
    ell = getattr(unreal, "EditorLevelLibrary", None)
    if level_sub is not None and hasattr(level_sub, "save_current_level"):
        level_sub.save_current_level()
    elif ell is not None and hasattr(ell, "save_current_level"):
        ell.save_current_level()


def _set_level_gamemode(ctx: Any, gm_bp: Any) -> None:
    if gm_bp is None:
        ctx.log_warn("No GameMode Blueprint supplied for level binding.")
        return
    try:
        u_sub = ctx.get_subsystem("UnrealEditorSubsystem")
        cur_w = u_sub.get_editor_world() if u_sub and hasattr(u_sub, "get_editor_world") else None
        if cur_w is not None:
            ws = cur_w.get_world_settings()
            if ws is not None:
                ok = ctx.safe_set_prop(ws, "default_game_mode", gm_bp.generated_class())
                got = ctx.safe_get_prop(ws, "default_game_mode")
                ctx.log_info(
                    f"Bound {gm_bp.get_name()} to {cur_w.get_name()} WorldSettings (set={ok}, readback={got})."
                )
            else:
                ctx.log_warn(f"WorldSettings missing on {cur_w.get_name()}.")
        else:
            ctx.log_warn("No editor world while binding level GameMode.")
    except Exception as exc:
        ctx.log_warn(f"Could not set level GameMode: {exc}")


def build_opening_cinema_level(ctx: Any, td_bps: Dict[str, Any]) -> None:
    level_sub = _prepare_level(ctx, CINEMA_MAP_PATH)
    _set_level_gamemode(ctx, td_bps.get("gm_cinema"))
    dir_bp = td_bps.get("cinema_director")
    if dir_bp is not None:
        act = ctx.spawn_actor(dir_bp.generated_class(), (0.0, 0.0, 160.0), label="OpeningCinema_Director", folder="01_Cinema")
        if act is not None:
            ctx.safe_set_prop(act, "tags", ["OpeningCinemaDirector"])
    _save_level(ctx, level_sub)
    ctx.log_info(f"Saved Opening Cinema level {CINEMA_MAP_PATH} (26s Lumen MP4 via MediaPlayer + MediaTexture).")


def build_tape_desk_level(
    ctx: Any,
    td_bps: Dict[str, Any],
    mats: Dict[str, Any],
    mi_lookup: Optional[Dict[str, Any]] = None,
    retro_mat: Optional[Any] = None,
    imported: Optional[Dict[str, Any]] = None,
) -> None:
    mi = mi_lookup or {}

    def _mi(name: str) -> Optional[Any]:
        asset = mi.get(name)
        if asset is None:
            asset = ctx.asset_load(f"/Game/Materials/{name}")
        return asset

    level_sub = _prepare_level(ctx, TAPE_MAP_PATH)
    _set_level_gamemode(ctx, td_bps.get("gm_tapedesk"))

    cube_sm = ctx.asset_load("/Engine/BasicShapes/Cube")
    spawned = 0

    def _box(loc: Tuple[float, float, float], scale: Tuple[float, float, float], label: str, mat_name: str, tags: Optional[List[str]] = None) -> Any:
        nonlocal spawned
        a = ctx.spawn_actor(unreal.StaticMeshActor, loc, label=label, folder="01_Darkroom")
        if a is None:
            return None
        smc = ctx.safe_get_prop(a, "static_mesh_component")
        if smc is not None and cube_sm is not None:
            ctx.safe_set_prop(smc, "static_mesh", cube_sm)
            ctx.safe_set_prop(smc, "relative_scale3d", unreal.Vector(*scale))
            m = _mi(mat_name)
            if m is not None:
                smc.set_material(0, m)
        if tags:
            ctx.safe_set_prop(a, "tags", tags)
        spawned += 1
        return a

    # Dark room shell
    _box((0.0, 0.0, -5.0), (7.0, 7.0, 0.1), "Darkroom_Floor", "MI_Floor_TerrazzoWorn")
    _box((230.0, 0.0, 160.0), (0.2, 7.0, 3.3), "Darkroom_WallBack", "MI_Wall_PlasterDamaged")
    _box((0.0, -300.0, 160.0), (7.0, 0.2, 3.3), "Darkroom_WallLeft", "MI_Wall_PlasterDamaged")
    _box((0.0, 300.0, 160.0), (7.0, 0.2, 3.3), "Darkroom_WallRight", "MI_Wall_PlasterDamaged")
    _box((0.0, 0.0, 330.0), (7.0, 7.0, 0.1), "Darkroom_Ceiling", "MI_Concrete_StructuralDamp")
    # Desk
    _box((60.0, 0.0, 72.0), (1.30, 2.00, 0.05), "Desk_Top", "MI_Wood_AgedDoor")
    _box((60.0, -90.0, 35.0), (1.18, 0.06, 0.70), "Desk_LegL", "MI_Wood_AgedDoor")
    _box((60.0, 90.0, 35.0), (1.18, 0.06, 0.70), "Desk_LegR", "MI_Wood_AgedDoor")
    # VCR (tagged for click-to-insert)
    _box((96.0, 52.0, 79.5), (0.34, 0.44, 0.10), "VCR_Body", "MI_Metal_RustedIron", ["TapeDeskVCR"])
    _box((78.5, 52.0, 79.0), (0.02, 0.26, 0.028), "VCR_Slot", "MI_Metal_RustedIron", ["TapeDeskVCR"])
    _box((78.5, 64.0, 81.5), (0.02, 0.05, 0.02), "VCR_LED", "MI_Emissive_Bulb", ["TapeDeskVCR"])

    # 8 VHS cassettes (2 rows x 4)
    tape_bp = td_bps.get("tape")
    if tape_bp is not None:
        for i, (code, _t, _s) in enumerate(TAPE_TITLES):
            row = i // 4
            col = i % 4
            x = 14.0 + row * 38.0
            y = -69.0 + col * 46.0
            a = ctx.spawn_actor(tape_bp.generated_class(), (x, y, 74.5), label=f"VHS_{code}", folder="02_Tapes")
            if a is None:
                continue
            ctx.safe_set_prop(a, "tags", ["TapeDeskTape", f"TapeIdx{i}"])
            lbl_mat = mats.get(f"label_{code}")
            if lbl_mat is not None:
                try:
                    comps = list(a.get_components_by_class(unreal.StaticMeshComponent) or [])
                    for c in comps:
                        if str(c.get_name()).startswith("TapeLabel"):
                            c.set_material(0, lbl_mat)
                except Exception as exc:
                    ctx.log_warn(f"Could not assign label material for tape {code}: {exc}")
            spawned += 1

    # Desk lamp (warm yellow spot)
    lamp_bp = td_bps.get("lamp")
    if lamp_bp is not None:
        ctx.spawn_actor(lamp_bp.generated_class(), (100.0, -68.0, 74.5), label="DeskLamp", folder="03_Lamp")
        spawned += 1

    # Reused original props
    thermos = ctx.asset_load("/Game/Meshes/Props/SM_Prop_VintageThermos")
    notices = ctx.asset_load("/Game/Meshes/Props/SM_Prop_ScatteredNotices")
    for sm, loc, yaw, lbl in ((thermos, (104.0, -8.0, 74.5), 25.0, "Prop_Thermos"), (notices, (96.0, -30.0, 74.6), -12.0, "Prop_Notices")):
        if sm is None:
            continue
        a = ctx.spawn_actor(unreal.StaticMeshActor, loc, unreal.Rotator(roll=0.0, pitch=0.0, yaw=yaw), label=lbl, folder="04_Props")
        if a is not None:
            smc = ctx.safe_get_prop(a, "static_mesh_component")
            if smc is not None:
                ctx.safe_set_prop(smc, "static_mesh", sm)
                # Imported pivots differ: rest real geometry bounds on the tabletop.
                bounds_origin, bounds_extent = a.get_actor_bounds(False)
                bottom = bounds_origin.z - bounds_extent.z
                a.set_actor_location(unreal.Vector(loc[0], loc[1], loc[2] + 74.5 - bottom), False, False)
            spawned += 1

    # Dim cool fill so the room is not pitch black when the lamp is off
    fill = ctx.spawn_actor(unreal.PointLight, (90.0, -35.0, 150.0), label="Darkroom_Fill", folder="05_Lights")
    if fill is not None:
        lc = ctx.safe_get_prop(fill, "point_light_component") or ctx.safe_get_prop(fill, "light_component")
        if lc is not None:
            ctx.safe_set_prop(lc, "intensity_units", unreal.LightUnits.CANDELAS)
            ctx.safe_set_prop(lc, "intensity", 28.0)
            ctx.safe_set_prop(lc, "light_color", ctx.make_rgb_color(r=82, g=138, b=145, a=255))
            ctx.safe_set_prop(lc, "attenuation_radius", 900.0)
            ctx.safe_set_prop(lc, "cast_shadows", False)
            ctx.safe_set_prop(lc, "source_radius", 12.0)
            ctx.safe_set_prop(lc, "volumetric_scattering_intensity", 0.08)
            if abs(float(ctx.safe_get_prop(lc, "intensity")) - 28.0) > 0.001:
                raise RuntimeError("TapeDesk cold fill intensity did not read back as 28")
            ctx.log_info("TapeDesk fill verified: 28cd, local cool bounce at (90,-35,150)")

    fog = ctx.spawn_actor(unreal.ExponentialHeightFog, (0.0, 0.0, 0.0), label="Darkroom_SoftFog", folder="05_Lights")
    if fog is not None:
        fog_comp = ctx.safe_get_prop(fog, "component")
        if fog_comp is not None:
            ctx.safe_set_prop(fog_comp, "fog_density", 0.012)
            ctx.safe_set_prop(fog_comp, "fog_height_falloff", 0.22)
            ctx.safe_set_prop(fog_comp, "start_distance", 35.0)
            # UE Python may expose the display-name alias; prove whichever field is actually present.
            for fog_field in ("volumetric_fog", "enable_volumetric_fog"):
                if (ctx.safe_set_prop(fog_comp, fog_field, True)
                        and ctx.safe_get_prop(fog_comp, fog_field) is True):
                    ctx.log_info(f"TapeDesk volumetric fog verified: {fog_field}=True")
                    break
            else:
                raise RuntimeError("TapeDesk volumetric fog did not enable/read back")
            ctx.safe_set_prop(fog_comp, "volumetric_fog_scattering_distribution", 0.35)
            ctx.safe_set_prop(fog_comp, "volumetric_fog_extinction_scale", 0.45)

    # Unbound PostProcessVolume with the 540p Retro Bayer material (F2 toggles via MPC)
    ppv = ctx.spawn_actor(unreal.PostProcessVolume, (0.0, 0.0, 100.0), label="PPV_Retro540p", folder="05_Lights")
    if ppv is not None:
        ctx.safe_set_prop(ppv, "unbound", True)
        settings = ctx.safe_get_prop(ppv, "settings")
        if settings is not None:
            # Fixed EV100=5 + ACES: visible enamel/VCR while the surrounding room stays black.
            for prop, value in (
                ("override_auto_exposure_method", True), ("auto_exposure_method", unreal.AutoExposureMethod.AEM_HISTOGRAM),
                ("override_auto_exposure_min_brightness", True), ("auto_exposure_min_brightness", 5.0),
                ("override_auto_exposure_max_brightness", True), ("auto_exposure_max_brightness", 5.0),
                ("override_auto_exposure_bias", True), ("auto_exposure_bias", 0.0),
                ("override_vignette_intensity", True), ("vignette_intensity", 0.46),
                ("override_bloom_intensity", True), ("bloom_intensity", 0.12),
                ("override_motion_blur_amount", True), ("motion_blur_amount", 0.0),
                ("override_film_slope", True), ("film_slope", 0.88),
                ("override_film_toe", True), ("film_toe", 0.55),
                ("override_film_shoulder", True), ("film_shoulder", 0.26),
            ):
                ctx.safe_set_prop(settings, prop, value)
            ctx.safe_set_prop(ppv, "settings", settings)
            ctx.log_info("TapeDesk grade: fixed EV100=5 / ACES / vignette .46 / Retro retained")
        if retro_mat is not None:
            try:
                import build_1f_mechanics as B1F

                B1F.attach_retro540p_to_ppv(ctx, ppv, retro_mat)
            except Exception as exc:
                ctx.log_warn(f"Retro540p attach skipped: {exc}")

    # Fixed camera
    cam_loc = TAPE_DESK_CAMERA_SPEC["location"]
    cam_tgt = TAPE_DESK_CAMERA_SPEC["target"]
    cam_rot = ctx.compute_look_at_rotator(cam_loc, cam_tgt)
    cam = ctx.spawn_actor(unreal.CineCameraActor, cam_loc, cam_rot, label="Cam_TapeDesk", folder="06_Camera")
    if cam is not None:
        cc = ctx.safe_get_prop(cam, "camera_component")
        configure_tape_desk_camera(ctx, cc)

    # Darkroom ambient soundscape (quiet tenement bed, distant rain, subtle VCR hum — frozen hook #27)
    try:
        import audio_mix_director as _amd
        _amd.spawn_tapedesk_ambient_audio(ctx, imported or {})
    except Exception as _td_aexc:
        ctx.log_warn(f"TapeDesk ambient audio skipped: {_td_aexc}")

    _save_level(ctx, level_sub)
    ctx.log_info(f"Saved 3D darkroom Tape Desk level {TAPE_MAP_PATH} ({spawned} actors).")


# ---------------------------------------------------------------------------
# Orchestrator entry
# ---------------------------------------------------------------------------
def build_tape_desk_all(
    ctx: Any,
    bps: Dict[str, Any],
    imported: Dict[str, Any],
    mi_lookup: Optional[Dict[str, Any]] = None,
    retro_mat: Optional[Any] = None,
) -> Dict[str, Any]:
    """Full Tape Desk + Opening Cinema build (assets -> blueprints -> levels)."""
    import_tape_desk_audio(ctx, imported)
    texs = generate_and_import_tape_desk_textures(ctx)
    media = build_media_assets(ctx)
    mats = build_tape_desk_materials(ctx, texs, media)
    td_bps = build_tape_desk_blueprints(ctx, bps, imported, texs, mats, media)
    build_opening_cinema_level(ctx, td_bps)
    build_tape_desk_level(ctx, td_bps, mats, mi_lookup=mi_lookup, retro_mat=retro_mat, imported=imported)
    return td_bps

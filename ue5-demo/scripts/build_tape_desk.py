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
    "location": film.CAMERA_LOC,
    "target": film.CAMERA_TGT,
    "focal_length_mm": film.CAMERA_FOCAL_MM,
    "aperture": 8.0,
    "focus_distance_cm": 180.0,
    "disable_dof": True,
}
TAPE_SHELL_BASE_COLOR = (0.024, 0.025, 0.028)
TAPE_SHELL_ROUGHNESS = 0.84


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
    "BP_TapeDeskCRT",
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
import math
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

out_dir = Path(sys.argv[1])
out_dir.mkdir(parents=True, exist_ok=True)
project_dir = out_dir.resolve().parents[1]
sys.path.insert(0, str(project_dir / "scripts"))
import ui_theme as T
from ui_press import ASH, OCHRE, WHITE, Sheet, pigment

TAPES = [
    ("00", "序章", "老周 11.24 失联实录"),
    ("01", "1F", "一字筒子主长廊"),
    ("02", "2F", "错落多环豆腐坊"),
    ("03", "3F", "四合天井回廊 · 封存"),
    ("04", "4F", "双环套S形迷宫 · 封存"),
    ("05", "5F", "中轴灵堂双翼廊 · 封存"),
    ("06", "6F", "8字双环404室 · 封存"),
    ("07", "7F", "露天屋面与总表 · 封存"),
]

# --- 1) 8 VHS sticker labels (512x256, crisp 1999 aged archival paper) ---
for idx, (code, title, sub) in enumerate(TAPES):
    is_prologue = idx == 0
    is_sealed = idx > 2
    bg = (232, 224, 204, 255) if not is_sealed else (196, 186, 166, 255)
    img = Image.new("RGBA", (512, 256), bg)
    T.apply_paper_grain(img, (0, 0, 512, 256), seed_str="vhs_lbl_" + code, amp=7, aged_edge=True)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 511, 255], outline=(34, 26, 20, 255), width=8)
    hdr_col = (142, 34, 26, 255) if is_prologue else ((28, 26, 24, 255) if not is_sealed else (52, 48, 42, 255))
    d.rectangle([14, 14, 497, 74], fill=hdr_col)
    T.gold_rule(img, 20, 492, 74, (226, 198, 138, 185), fade="both")
    d = ImageDraw.Draw(img)
    hdr_txt = "城南供电所 · 幸福里四号楼"
    T.text_tracked(d, (256, 28), hdr_txt, T.serif(24), (242, 232, 208, 255), anchor="ma", tracking=2.0)
    code_col = (162, 34, 24, 255) if is_prologue else ((34, 26, 20, 255) if not is_sealed else (72, 66, 58, 255))
    T.text(d, (124, 126), code, T.numeral(76, True), code_col, anchor="mm")
    d.line([(208, 86), (208, 166)], fill=(120, 98, 74, 170), width=2)
    T.text(d, (226, 126), title, T.serif(62), code_col, anchor="lm")
    d.line([(24, 172), (488, 172)], fill=(112, 94, 74, 150), width=2)
    T.text(d, (256, 194), sub, T.fit_font(d, sub, 456, 23, 600, "kai"), (38, 30, 24, 255) if not is_sealed else (68, 60, 52, 255), anchor="mm")
    d.line([(24, 214), (488, 214)], fill=(112, 94, 74, 110), width=1)
    stamp = "1999-11-24 00:05   VHS E-180" if is_prologue else "1999-11-27 00:05   VHS E-180"
    T.text(d, (256, 232), stamp, T.numeral(17, False), (74, 62, 48, 230), anchor="mm")
    if is_sealed:
        seal = T.vermilion_seal(74, ("封", "存"), font_size=20, angle=-8.0, hollow=True, seed_str="seal_" + code)
        img.alpha_composite(seal, (414, 88))
    T.save_if_changed(img, out_dir / ("T_TapeLabel_%s.png" % code))

# --- 2) CRT Standby & Real Tape Playback Feeds (cropped cleanly from RawAssets/TapeDesk/Feed*Part5.jpg) ---
standby = Image.new("RGBA", (1024, 768), (12, 16, 15, 255))
rng = np.random.default_rng(404)
grain = rng.integers(0, 18, size=(384, 512), dtype=np.uint8)
g_img = Image.fromarray(grain).resize((1024, 768), Image.Resampling.NEAREST)
g_arr = np.asarray(standby, dtype=np.int16).copy()
gv = np.asarray(g_img, dtype=np.int16)
g_arr[:, :, 0] += gv // 2
g_arr[:, :, 1] += gv
g_arr[:, :, 2] += gv
# Subtle phosphor scanlines
g_arr[::3, :, :3] = (g_arr[::3, :, :3] * 84) // 100
standby = Image.fromarray(np.clip(g_arr, 0, 255).astype(np.uint8), "RGBA")
sd = ImageDraw.Draw(standby)
sd.text((64, 58), "VIDEO-1   SP", font=T.numeral(44, True), fill=(198, 232, 198, 235))
sd.text((64, 648), "WAIT TAPE...", font=T.numeral(40, True), fill=(182, 220, 186, 225))
sd.text((664, 64), "CH-04  00:05", font=T.numeral(30, False), fill=(142, 196, 154, 185))
T.save_if_changed(standby, out_dir / "T_TD_CRT_Standby.png")

feed_labels = ("PLAY  00   6F", "PLAY  01   1F", "PLAY  02   2F")
for n in (0, 1, 2):
    src_jpg = project_dir / "RawAssets" / "TapeDesk" / f"T_TD_Feed{n}Part5.jpg"
    if src_jpg.is_file():
        src_im = Image.open(src_jpg).convert("RGBA")
        sw, sh = src_im.size
        cw, ch = sw // 3, sh // 4
        # Bottom-right cell (frame 71), inner CRT screen bbox x=[128,1151]; already has authentic VHS OSD!
        cell = src_im.crop((2 * cw + 148, 3 * ch + 14, 3 * cw - 148, 4 * ch - 14))
        feed = cell.resize((1024, 768), Image.Resampling.LANCZOS)
    else:
        feed = standby.copy()
        fd = ImageDraw.Draw(feed)
        fd.text((54, 46), feed_labels[n], font=T.numeral(38, True), fill=(242, 246, 228, 225))
    fd = ImageDraw.Draw(feed)
    fd.text((836, 42), "SP  HI-FI", font=T.numeral(26, False), fill=(224, 232, 212, 195))
    T.save_if_changed(feed, out_dir / f"T_TD_CRT_Feed{n}.png")

# --- 3) 1999 VHS VCR Front Faceplate (1024x256) ---
vcr = Image.new("RGBA", (1024, 256), (22, 24, 26, 255))
vd = ImageDraw.Draw(vcr)
vd.rectangle([0, 0, 1023, 255], outline=(42, 44, 48, 255), width=6)
vd.line([(16, 46), (1008, 46)], fill=(48, 50, 54, 220), width=2)
vd.text((34, 14), "VHS HQ  ·  HI-FI", font=T.numeral(22, True), fill=(196, 192, 180, 235))
# Recessed slot frame graphic (left-center)
vd.rectangle([62, 68, 588, 174], fill=(8, 9, 10, 255), outline=(58, 60, 64, 255), width=4)
vd.text((66, 194), "NV-404A   1999 ARCHIVE DECK", font=T.numeral(18, False), fill=(138, 134, 124, 210))
# VFD clock display (right)
vd.rectangle([636, 68, 964, 152], fill=(6, 14, 10, 255), outline=(54, 62, 58, 255), width=3)
vd.text((664, 88), "CH-04  00:05", font=T.numeral(40, True), fill=(104, 238, 152, 250))
for bx, lbl in ((640, "EJECT"), (724, "REW"), (806, "PLAY"), (888, "STOP")):
    vd.rectangle([bx, 172, bx + 70, 212], fill=(32, 34, 36, 255), outline=(74, 76, 80, 255), width=2)
    vd.text((bx + 35, 192), lbl, font=T.numeral(15, True), fill=(176, 176, 168, 230), anchor="mm")
T.save_if_changed(vcr, out_dir / "T_TD_VCR_Front.png")

# --- 4) Archival Tray Brass Nameplate (512x128) ---
plaque = Image.new("RGBA", (512, 128), (14, 13, 12, 255))
pd = ImageDraw.Draw(plaque)
pd.rectangle([6, 6, 505, 121], outline=(196, 164, 92, 240), width=4)
pd.rectangle([14, 14, 497, 113], outline=(146, 118, 66, 160), width=2)
T.text_tracked(pd, (256, 30), "已通关 · 封存托盘", T.serif(34), (232, 206, 142, 250), anchor="ma", tracking=4.0)
pd.text((256, 82), "CLEARED ARCHIVE", font=T.numeral(22, True), fill=(186, 164, 114, 225), anchor="ma")
T.save_if_changed(plaque, out_dir / "T_TD_TrayPlaque.png")

# --- 5) Moody 1999 Rainy Tenement Courtyard Night Window Backdrop (1024x512) ---
w_w, w_h = 1024, 512
yy, xx = np.mgrid[0:w_h, 0:w_w].astype(np.float32)
ny, nx = yy / w_h, xx / w_w
# Cold wet midnight sky gradient with subtle storm mist glow near horizon
sky_r = 7.0 + 11.0 * (ny ** 1.4) + 5.0 * np.exp(-((nx - 0.28) ** 2 + (ny - 0.35) ** 2) * 5.0)
sky_g = 12.0 + 19.0 * (ny ** 1.3) + 10.0 * np.exp(-((nx - 0.28) ** 2 + (ny - 0.35) ** 2) * 5.0)
sky_b = 17.0 + 25.0 * (ny ** 1.2) + 15.0 * np.exp(-((nx - 0.28) ** 2 + (ny - 0.35) ** 2) * 5.0)
sky_arr = np.stack([sky_r, sky_g, sky_b, np.full_like(sky_r, 255.0)], axis=-1)
win_bg = Image.fromarray(np.clip(sky_arr, 0, 255).astype(np.uint8), "RGBA")
wd = ImageDraw.Draw(win_bg)
# Distant silhouetted 1999 apartment blocks across the wet alley
blocks = [
    (0, 145, 290, 512, (11, 15, 18, 255)),
    (265, 118, 695, 512, (9, 13, 16, 255)),
    (670, 156, 1024, 512, (12, 16, 19, 255)),
]
for bx0, by0, bx1, by1, col in blocks:
    wd.rectangle([bx0, by0, bx1, by1], fill=col)
    wd.rectangle([bx0, by0, bx1, by0 + 10], fill=(18, 25, 30, 255))
# Rooftop water tank + stairwell penthouse silhouettes
wd.rectangle([390, 74, 472, 118], fill=(10, 14, 17, 255))
wd.rectangle([760, 118, 825, 156], fill=(10, 14, 17, 255))
# Dim apartment windows across the courtyard (mostly dark; few warm/cold lit, one dim red 404 window)
lit_windows = {
    (1, 1): (168, 114, 54, 210),
    (3, 2): (78, 128, 134, 175),
    (5, 1): (152, 104, 48, 195),
    (7, 2): (148, 38, 30, 225),   # distant faint red 404 window across the rain
    (9, 1): (160, 112, 56, 185),
    (11, 3): (72, 116, 124, 160),
}
for ci in range(13):
    wx = 26 + ci * 76
    for ri in range(4):
        wy = 178 + ri * 72
        wcol = lit_windows.get((ci, ri), (15, 22, 26, 220))
        wd.rectangle([wx, wy, wx + 38, wy + 44], fill=wcol)
        wd.line([(wx + 19, wy), (wx + 19, wy + 44)], fill=(8, 11, 14, 230), width=2)
        wd.line([(wx, wy + 22), (wx + 38, wy + 22)], fill=(8, 11, 14, 230), width=2)
# Soft glow halo around lit distant windows
glow_layer = Image.new("RGBA", (w_w, w_h), (0, 0, 0, 0))
gd = ImageDraw.Draw(glow_layer)
for (ci, ri), wcol in lit_windows.items():
    wx, wy = 26 + ci * 76, 178 + ri * 72
    gd.ellipse([wx - 28, wy - 24, wx + 66, wy + 68], fill=(wcol[0], wcol[1], wcol[2], 72))
win_bg = Image.alpha_composite(win_bg, glow_layer.filter(ImageFilter.GaussianBlur(radius=18)))
# Utility power lines sagging across wet alley
wd = ImageDraw.Draw(win_bg)
for y_off, sag in ((92, 34), (118, 42)):
    pts = [(x, y_off + sag * math.sin(math.pi * x / w_w)) for x in range(0, w_w + 1, 32)]
    wd.line(pts, fill=(6, 9, 12, 220), width=2)
# Slight soft optical blur for distant courtyard depth
win_bg = win_bg.filter(ImageFilter.GaussianBlur(radius=1.4))
T.save_if_changed(win_bg, out_dir / "T_TD_RainWindow_Bg.png")

# --- 6) Clickable "返回菜单" Lead-Print Button (Normal + Hover, 380x88 @ 2x) ---
btn_n = Sheet(190, 44).wash(opacity=224, side=.02, end=.02, vertical=.04, grain=7)
btn_n.box((2, 2, 188, 42), None, (124, 120, 108, 195), 1.0)
btn_n.key(36, 22, "Esc", 20, invert=False)
btn_n.label(66, 22, "返回菜单", 18, WHITE, weight=600, gap=2)
btn_n.save(out_dir, "T_TD_BackMenu.png")

btn_h = Sheet(190, 44).wash(opacity=242, side=.015, end=.015, vertical=.03, grain=7, rgb=(16, 15, 12))
btn_h.box((2, 2, 188, 42), None, OCHRE, 1.4)
btn_h.box((2, 2, 6, 42), OCHRE)
btn_h.key(36, 22, "Esc", 20, invert=True)
btn_h.label(66, 22, "返回菜单", 18, OCHRE, weight=700, gap=2)
btn_h.save(out_dir, "T_TD_BackMenuHover.png")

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


def _make_solid_material(
    ctx: Any,
    name: str,
    color: Tuple[float, float, float],
    roughness: float,
    specular: float,
    metallic: float = 0.0,
) -> Any:
    """Local PBR plastic/enamel/brass without the engine cube's blue-grey fallback."""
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
    for prop, value, y in (
        (unreal.MaterialProperty.MP_ROUGHNESS, roughness, 160),
        (unreal.MaterialProperty.MP_METALLIC, metallic, 240),
        (unreal.MaterialProperty.MP_SPECULAR, specular, 320),
    ):
        scalar = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -320, y)
        ctx.safe_set_prop(scalar, "r", value)
        mel.connect_material_property(scalar, "", prop)
    ctx._safe_recompile_material(mat)
    ctx.asset_save_loaded(mat, only_if_is_dirty=False)
    return mat


TAPE_DESK_MPC_PARAMS: Dict[str, float] = {
    "LampLit": 1.0,
    "LampFlicker": 1.0,
    "HoverTape": -1.0,
    "InsertTape": -1.0,
    "InsertClock": 0.0,
    "FeedMode": -1.0,
    "StaticMix": 0.18,
    "ScreenBright": 0.55,
    "VcrPlaying": 0.0,
}


def _ensure_tape_desk_mpc(ctx: Any) -> Any:
    ctx.ensure_dir(TAPE_MAT_DIR)
    mpc = ctx.get_or_create_asset(
        "MPC_TapeDesk",
        TAPE_MAT_DIR,
        unreal.MaterialParameterCollection,
        unreal.MaterialParameterCollectionFactoryNew(),
    )
    entries = []
    for pname, default_val in TAPE_DESK_MPC_PARAMS.items():
        item = unreal.CollectionScalarParameter()
        item.set_editor_property("parameter_name", pname)
        item.set_editor_property("default_value", float(default_val))
        entries.append(item)
    mpc.set_editor_property("scalar_parameters", entries)
    ctx.asset_save_loaded(mpc, only_if_is_dirty=False)
    return mpc


def _make_custom_emissive_material(
    ctx: Any,
    name: str,
    hlsl: str,
    mpc: Any,
    mpc_params: Tuple[str, ...] = (),
    tex_inputs: Optional[Dict[str, Any]] = None,
    additive: bool = False,
    two_sided: bool = False,
) -> Any:
    """Create a real-time animated Unlit HLSL material wired cleanly to MPC_TapeDesk + Time + UVs."""
    ctx.ensure_dir(TAPE_MAT_DIR)
    mat = ctx.get_or_create_asset(name, TAPE_MAT_DIR, unreal.Material, unreal.MaterialFactoryNew())
    mel = unreal.MaterialEditingLibrary
    mel.delete_all_material_expressions(mat)
    ctx.safe_set_prop(
        mat,
        "blend_mode",
        unreal.BlendMode.BLEND_ADDITIVE if additive else unreal.BlendMode.BLEND_OPAQUE,
    )
    ctx.safe_set_prop(mat, "shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    ctx.safe_set_prop(mat, "two_sided", bool(two_sided))

    links: Dict[str, Any] = {}
    y = 0

    def _add(k: str, cls: Any, **props: Any) -> None:
        nonlocal y
        node = mel.create_material_expression(mat, cls, -920, y)
        for pk, pv in props.items():
            ctx.safe_set_prop(node, pk, pv)
        links[k] = node
        y += 140

    _add("UV", unreal.MaterialExpressionTextureCoordinate)
    _add("Seconds", unreal.MaterialExpressionTime)
    for mp in mpc_params:
        _add(mp, unreal.MaterialExpressionCollectionParameter, collection=mpc, parameter_name=mp)
    for tk, tobj in (tex_inputs or {}).items():
        if tobj is not None:
            _add(tk, unreal.MaterialExpressionTextureObject, texture=tobj)

    custom = mel.create_material_expression(mat, unreal.MaterialExpressionCustom, -360, 0)
    ctx.safe_set_prop(custom, "description", name)
    ctx.safe_set_prop(custom, "output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT3)
    ctx.safe_set_prop(custom, "code", hlsl)
    c_inputs = []
    for k in links:
        ci = unreal.CustomInput()
        ci.set_editor_property("input_name", k)
        c_inputs.append(ci)
    custom.set_editor_property("inputs", c_inputs)
    for k, node in links.items():
        mel.connect_material_expressions(node, "", custom, k)
    mel.connect_material_property(custom, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    mel.layout_material_expressions(mat)
    ctx._safe_recompile_material(mat)
    ctx.asset_save_loaded(mat, only_if_is_dirty=False)
    return mat


def build_tape_desk_materials(ctx: Any, texs: Dict[str, Any], media: Dict[str, Any]) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    mpc = _ensure_tape_desk_mpc(ctx)
    out["mpc"] = mpc

    # PBR materials for real-time 3D darkroom props
    out["tape_shell"] = _make_solid_material(ctx, "M_TapeShell_Charcoal", TAPE_SHELL_BASE_COLOR, TAPE_SHELL_ROUGHNESS, 0.22)
    out["tape_sleeve"] = _make_solid_material(ctx, "M_TD_SleeveCardboard", (0.24, 0.17, 0.11), 0.88, 0.12)
    out["lamp_enamel"] = _make_solid_material(ctx, "M_DeskLamp_GreenEnamel", (0.026, 0.122, 0.058), 0.34, 0.42)
    out["brass"] = _make_solid_material(ctx, "M_TD_Brass", (0.48, 0.35, 0.15), 0.32, 0.55, metallic=0.84)
    out["dark_plastic"] = _make_solid_material(ctx, "M_TD_DarkPlastic", (0.044, 0.046, 0.050), 0.64, 0.28)
    out["black_recess"] = _make_solid_material(ctx, "M_TD_BlackRecess", (0.004, 0.004, 0.005), 0.96, 0.04)
    out["felt_green"] = _make_solid_material(ctx, "M_TD_FeltGreen", (0.028, 0.092, 0.058), 0.94, 0.08)
    out["pencil_yellow"] = _make_solid_material(ctx, "M_TD_PencilYellow", (0.58, 0.42, 0.10), 0.55, 0.22)
    out["window_steel"] = _make_solid_material(ctx, "M_TD_WindowSteel", (0.052, 0.092, 0.074), 0.56, 0.32, metallic=0.42)

    out["cinema"] = _make_tex_material(ctx, "M_OpeningCinema", media.get("media_texture"), True, True, rotate_cw90=True)
    for code, _t, _s in TAPE_TITLES:
        out[f"label_{code}"] = _make_tex_material(ctx, f"M_TapeLabel_{code}", texs.get(f"label_{code}"), False, False)
    out["tray_plaque"] = _make_tex_material(ctx, "M_TD_TrayPlaque", texs.get("T_TD_TrayPlaque"), False, False)

    # VCR front faceplate (subtle self-emissive green VFD clock + crisp brushed chassis)
    vcr_tex = texs.get("T_TD_VCR_Front")
    if vcr_tex is not None:
        out["vcr_front"] = _make_custom_emissive_material(
            ctx,
            "M_TD_VCR_Front",
            """
            float2 suv = float2(UV.y, 1.0 - UV.x);
            float3 col = Texture2DSampleLevel(VcrTex, VcrTexSampler, saturate(suv), 0).rgb;
            float vfd = smoothstep(0.10, 0.28, col.g - max(col.r, col.b));
            float lit = 0.24 + 0.36 * saturate(LampLit) * LampFlicker;
            return col * lit + col * float3(0.35, 1.65, 0.65) * vfd;
            """,
            mpc,
            mpc_params=("LampLit", "LampFlicker"),
            tex_inputs={"VcrTex": vcr_tex},
        )

    # Live 3D CRT TV Screen: standby phosphor snow -> VHS static lock-in -> live corridor playback!
    crt_standby = texs.get("T_TD_CRT_Standby")
    crt_f0 = texs.get("T_TD_CRT_Feed0") or crt_standby
    crt_f1 = texs.get("T_TD_CRT_Feed1") or crt_standby
    crt_f2 = texs.get("T_TD_CRT_Feed2") or crt_standby
    if crt_standby is not None:
        out["crt_screen"] = _make_custom_emissive_material(
            ctx,
            "M_TD_CRTScreen",
            """
            float2 suv = float2(UV.y, 1.0 - UV.x);
            float2 d = suv - 0.5;
            float r2 = dot(d, d);
            float2 cuv = 0.5 + d * (1.0 + 0.14 * r2);
            float edge = step(0.0, cuv.x) * step(cuv.x, 1.0) * step(0.0, cuv.y) * step(cuv.y, 1.0);
            float t = Seconds;
            // Subtle VHS horizontal tracking shimmer when playing
            float play = step(-0.5, FeedMode);
            float jitter = play * (0.0022 * sin(cuv.y * 55.0 + t * 18.0) + 0.004 * pow(saturate(sin(cuv.y * 4.0 - t * 2.3)), 18.0));
            float2 sampleUV = saturate(cuv + float2(jitter, 0.0));
            float3 img = Texture2DSampleLevel(StandbyTex, StandbyTexSampler, sampleUV, 0).rgb;
            if (FeedMode > -0.5 && FeedMode < 0.5) {
                img = Texture2DSampleLevel(Feed0Tex, Feed0TexSampler, sampleUV, 0).rgb;
            } else if (FeedMode >= 0.5 && FeedMode < 1.5) {
                img = Texture2DSampleLevel(Feed1Tex, Feed1TexSampler, sampleUV, 0).rgb;
            } else if (FeedMode >= 1.5) {
                img = Texture2DSampleLevel(Feed2Tex, Feed2TexSampler, sampleUV, 0).rgb;
            }
            // Live fine phosphor static snow (24 fps stepped noise)
            float2 p = floor(cuv * float2(320.0, 240.0));
            float f = floor(t * 24.0);
            float snow = frac(sin(dot(p + f * 0.17, float2(12.9898, 78.233))) * 43758.5453);
            float snow2 = frac(sin(dot(p * 0.5 + f * 0.31, float2(39.346, 11.135))) * 24634.6345);
            float3 staticCol = float3(0.76, 0.86, 0.80) * lerp(snow, snow2, 0.45);
            // Rolling subtle hum bar + CRT scanlines
            float scan = 0.84 + 0.16 * sin(cuv.y * 360.0);
            float hum = 1.0 + 0.07 * exp(-pow(frac(cuv.y - t * 0.14) - 0.5, 2.0) * 90.0);
            float vig = saturate(1.08 - r2 * 1.35);
            float3 mixed = lerp(img, staticCol, saturate(StaticMix));
            float3 col = mixed * scan * hum * vig * ScreenBright * edge;
            return col;
            """,
            mpc,
            mpc_params=("FeedMode", "StaticMix", "ScreenBright"),
            tex_inputs={"StandbyTex": crt_standby, "Feed0Tex": crt_f0, "Feed1Tex": crt_f1, "Feed2Tex": crt_f2},
        )

    # Moody 1999 Rainy Darkroom Window (animated rain streaks + glass droplets + distant storm glimmer)
    win_tex = texs.get("T_TD_RainWindow_Bg")
    if win_tex is not None:
        out["rain_window"] = _make_custom_emissive_material(
            ctx,
            "M_TD_RainWindow",
            """
            float2 suv = float2(UV.y, 1.0 - UV.x);
            float t = Seconds;
            // Trickling droplets on window glass refract the distant wet courtyard
            float colId = floor(suv.x * 26.0);
            float seed = frac(sin(colId * 91.37) * 43758.5453);
            float dropY = frac(suv.y * 1.8 - t * (0.12 + 0.14 * seed) + seed * 7.3);
            float dropX = abs(frac(suv.x * 26.0) - (0.25 + 0.5 * frac(seed * 13.7)));
            float bead = (1.0 - smoothstep(0.05, 0.22, dropX)) * smoothstep(0.84, 0.94, dropY) * (1.0 - smoothstep(0.95, 1.0, dropY));
            float2 bgUV = saturate(suv + float2(0.0, bead * 0.014));
            float3 bg = Texture2DSampleLevel(BgTex, BgTexSampler, bgUV, 0).rgb;
            // Subtle distant midnight lightning/streetlight atmospheric pulse
            float pulse = pow(saturate(0.5 + 0.5 * sin(t * 0.41) * sin(t * 1.09)), 14.0);
            bg *= (0.72 + 0.48 * pulse);
            // Two layers of slanted falling rain streaks outside the glass
            float rain = 0.0;
            [unroll] for (int layer = 0; layer < 2; ++layer) {
                float d = float(layer);
                float2 q = suv;
                q.x += q.y * (0.10 + 0.04 * d);
                float gx = q.x * (72.0 - 26.0 * d);
                float id = floor(gx);
                float s = frac(sin(id * 41.7 + d * 19.3) * 14375.5);
                float gy = q.y * (4.6 - 1.6 * d) - t * (2.6 + 1.5 * s);
                float cell = floor(gy);
                float r = frac(sin((cell + id * 17.0) * 12.989) * 43758.5);
                float dx = abs(frac(gx) - (0.18 + 0.64 * r));
                float dy = frac(gy);
                float st = (1.0 - smoothstep(0.02, 0.14, dx)) * smoothstep(0.08, 0.18, dy) * (1.0 - smoothstep(0.22, 0.48, dy));
                rain += st * (0.10 + 0.24 * r * r) * (1.0 + 0.4 * d);
            }
            float3 rainCol = float3(0.42, 0.64, 0.74) * (rain + bead * 0.45) * (0.55 + 0.85 * pulse);
            // Faint warm tungsten reflection inside glass when desk lamp is ON
            float warmRefl = saturate(LampLit) * LampFlicker * exp(-dot(suv - float2(0.26, 0.62), suv - float2(0.26, 0.62)) * 4.5);
            return bg * 0.95 + rainCol + float3(0.11, 0.075, 0.032) * warmRefl;
            """,
            mpc,
            mpc_params=("LampLit", "LampFlicker"),
            tex_inputs={"BgTex": win_tex},
        )

    # Slow drifting warm dust motes floating inside the desk lamp cone (additive, 0 GPU cost!)
    out["lamp_dust"] = _make_custom_emissive_material(
        ctx,
        "M_TD_LampDust",
        """
        float2 uv = UV;
        float t = Seconds;
        // Soft cone falloff so edges of plane never show
        float2 c = uv - float2(0.5, 0.5);
        float coneMask = saturate(1.0 - dot(c * float2(2.1, 2.0), c * float2(2.1, 2.0)));
        coneMask = coneMask * coneMask;
        float motes = 0.0;
        [unroll] for (int i = 0; i < 18; ++i) {
            float fi = float(i);
            float s1 = frac(sin(fi * 127.1 + 1.9) * 43758.5453);
            float s2 = frac(sin(fi * 269.5 + 4.3) * 28461.1234);
            float s3 = frac(sin(fi * 419.2 + 8.7) * 19283.7465);
            float2 pos = float2(
                frac(s1 + 0.018 * t * (0.4 + s3) + 0.045 * sin(t * (0.38 + 0.25 * s2) + fi)),
                frac(s2 - 0.022 * t * (0.35 + s1) + 0.035 * cos(t * (0.44 + 0.2 * s3) + fi * 1.7))
            );
            float dist = length(uv - pos);
            float rad = 0.0045 + 0.0055 * s3;
            float speck = 1.0 - smoothstep(rad * 0.25, rad, dist);
            float twinkle = 0.45 + 0.55 * sin(t * (1.1 + 1.6 * s1) + fi * 2.3);
            motes += speck * twinkle * (0.38 + 0.62 * s2);
        }
        // Plus ultra-subtle soft volumetric dust haze inside the beam
        float haze = coneMask * 0.024;
        return float3(1.0, 0.84, 0.58) * (motes * 0.72 * coneMask + haze) * saturate(LampLit) * LampFlicker;
        """,
        mpc,
        mpc_params=("LampLit", "LampFlicker"),
        additive=True,
        two_sided=True,
    )

    # VCR Power / Playback LED (red breathing pulse in standby -> crisp green/amber blink when playing)
    out["vcr_led"] = _make_custom_emissive_material(
        ctx,
        "M_TD_VcrLed",
        """
        float t = Seconds;
        float standbyPulse = 0.45 + 0.55 * (0.5 + 0.5 * sin(t * 2.4));
        float3 redLed = float3(2.8, 0.14, 0.08) * standbyPulse;
        float playBlink = 0.35 + 0.65 * step(0.45, frac(t * 4.2));
        float3 playLed = float3(0.32, 3.6, 0.68) * playBlink;
        return lerp(redLed, playLed, saturate(VcrPlaying));
        """,
        mpc,
        mpc_params=("VcrPlaying",),
    )

    # Warm glowing tungsten filament bulb inside gooseneck lamp shade
    out["lamp_bulb"] = _make_custom_emissive_material(
        ctx,
        "M_TD_LampBulb",
        """
        return float3(4.2, 2.75, 1.40) * saturate(LampLit) * LampFlicker;
        """,
        mpc,
        mpc_params=("LampLit", "LampFlicker"),
    )

    # Soft antique-gold under-rim highlight shown smoothly when hovering a 3D VHS cassette
    out["hover_rim"] = _make_custom_emissive_material(
        ctx,
        "M_TD_HoverRim",
        """
        float2 d = abs(UV - 0.5) * 2.0;
        float edge = max(d.x, d.y);
        float ring = smoothstep(0.62, 0.90, edge) * (1.0 - smoothstep(0.92, 1.0, edge));
        float fill = (1.0 - smoothstep(0.0, 0.95, edge)) * 0.18;
        float pulse = 0.80 + 0.20 * sin(Seconds * 4.5);
        return float3(1.15, 0.86, 0.38) * (ring * 1.15 + fill) * pulse;
        """,
        mpc,
        additive=True,
        two_sided=True,
    )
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
    # BP_TapeDeskTape (3D VHS cassette: hover lift/tilt/glow + non-clipping 3-stage VCR insert)
    # ------------------------------------------------------------------
    mpc_asset = mats.get("mpc") or ctx.asset_load(f"{TAPE_MAT_DIR}/MPC_TapeDesk")
    t_mpc_obj = bel.get_object_reference_type(unreal.MaterialParameterCollection)
    sphere_sm = ctx.asset_load("/Engine/BasicShapes/Sphere")
    cone_sm = ctx.asset_load("/Engine/BasicShapes/Cone")

    def _enable_actor_tick(bp_obj: Any) -> None:
        cdo_obj = unreal.get_default_object(bp_obj.generated_class())
        try:
            tf = cdo_obj.get_editor_property("primary_actor_tick")
            if tf is not None:
                ctx.safe_set_prop(tf, "start_with_tick_enabled", True)
                cdo_obj.set_editor_property("primary_actor_tick", tf)
        except Exception:
            pass

    def _smoothstep_pin(g: Graph, u_pin: Any) -> Any:
        c = g.calc("FClamp", Value=u_pin, Min=0.0, Max=1.0)
        c2 = g.calc("Multiply_DoubleDouble", A=c, B=c)
        n2c = g.calc("Multiply_DoubleDouble", A=c, B=-2.0)
        three_m = g.calc("Add_DoubleDouble", A=n2c, B=3.0)
        return g.calc("Multiply_DoubleDouble", A=c2, B=three_m)

    def _lerp_pin(g: Graph, a_pin: Any, b_pin: Any, t_pin: Any) -> Any:
        return g.calc("Lerp", A=a_pin, B=b_pin, Alpha=t_pin)

    tape_bp = _new_bp(ctx, "BP_TapeDeskTape", unreal.Actor)
    if tape_bp is not None:
        eg = bel.find_event_graph(tape_bp)
        ed = bge.get_graph_editor(eg)
        for vn, vt, vd, editable in (
            ("TapeIndex", t_int, "0", True),
            ("BaseX", t_float, "0.0", True),
            ("BaseY", t_float, "0.0", True),
            ("BaseZ", t_float, "74.5", True),
            ("HoverAlpha", t_float, "0.0", False),
            ("TapeDeskMPC", t_mpc_obj, "", False),
        ):
            ed.add_member_variable(vn, vt, vd)
            if editable:
                try:
                    bel.set_blueprint_variable_instance_editable(tape_bp, vn, True)
                except Exception:
                    pass
        sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
        if sub_sys is not None:
            handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(tape_bp))
            if handles:
                root_h = handles[0]
                _, sleeve = ctx.add_blueprint_component(sub_sys, tape_bp, root_h, unreal.StaticMeshComponent, "TapeSleeve")
                if sleeve is not None:
                    if cube_sm is not None:
                        ctx.safe_set_prop(sleeve, "static_mesh", cube_sm)
                    ctx.safe_set_prop(sleeve, "mobility", unreal.ComponentMobility.MOVABLE)
                    ctx.safe_set_prop(sleeve, "relative_location", unreal.Vector(0.0, 0.0, 1.50))
                    ctx.safe_set_prop(sleeve, "relative_scale3d", unreal.Vector(0.126, 0.220, 0.030))
                    ctx.safe_set_prop(sleeve, "cast_shadow", True)
                    if mats.get("tape_sleeve") is not None:
                        sleeve.set_material(0, mats["tape_sleeve"])
                _, body = ctx.add_blueprint_component(sub_sys, tape_bp, root_h, unreal.StaticMeshComponent, "TapeBody")
                if body is not None:
                    if cube_sm is not None:
                        ctx.safe_set_prop(body, "static_mesh", cube_sm)
                    ctx.safe_set_prop(body, "mobility", unreal.ComponentMobility.MOVABLE)
                    ctx.safe_set_prop(body, "relative_location", unreal.Vector(0.0, 1.35, 1.52))
                    ctx.safe_set_prop(body, "relative_scale3d", unreal.Vector(0.114, 0.208, 0.025))
                    ctx.safe_set_prop(body, "cast_shadow", True)
                    ctx.safe_set_prop(body, "collision_enabled", unreal.CollisionEnabled.NO_COLLISION)
                    if mats.get("tape_shell") is not None:
                        body.set_material(0, mats["tape_shell"])
                _, label = ctx.add_blueprint_component(sub_sys, tape_bp, root_h, unreal.StaticMeshComponent, "TapeLabel")
                if label is not None:
                    if plane_sm is not None:
                        ctx.safe_set_prop(label, "static_mesh", plane_sm)
                    ctx.safe_set_prop(label, "mobility", unreal.ComponentMobility.MOVABLE)
                    ctx.safe_set_prop(label, "relative_location", unreal.Vector(0.0, -0.35, 3.06))
                    ctx.safe_set_prop(label, "relative_rotation", unreal.Rotator(roll=0.0, pitch=0.0, yaw=90.0))
                    ctx.safe_set_prop(label, "relative_scale3d", unreal.Vector(0.198, 0.106, 1.0))
                    ctx.safe_set_prop(label, "cast_shadow", False)
                    ctx.safe_set_prop(label, "collision_enabled", unreal.CollisionEnabled.NO_COLLISION)
                _, glow = ctx.add_blueprint_component(sub_sys, tape_bp, root_h, unreal.StaticMeshComponent, "HoverGlow")
                if glow is not None:
                    if plane_sm is not None:
                        ctx.safe_set_prop(glow, "static_mesh", plane_sm)
                    ctx.safe_set_prop(glow, "mobility", unreal.ComponentMobility.MOVABLE)
                    ctx.safe_set_prop(glow, "relative_location", unreal.Vector(0.0, 0.0, 0.14))
                    ctx.safe_set_prop(glow, "relative_scale3d", unreal.Vector(0.165, 0.275, 1.0))
                    ctx.safe_set_prop(glow, "cast_shadow", False)
                    ctx.safe_set_prop(glow, "collision_enabled", unreal.CollisionEnabled.NO_COLLISION)
                    ctx.safe_set_prop(glow, "visible", False)
                    if mats.get("hover_rim") is not None:
                        glow.set_material(0, mats["hover_rim"])
        bel.compile_blueprint(tape_bp)

        # Tick: read MPC_TapeDesk -> animate non-clipping 3-stage insert OR smooth hover lift/tilt/glow
        g = Graph(ctx, ed, bel)
        n_tk = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
        dt_p = bel.find_output_pin(n_tk, "DeltaSeconds")
        v_mpc = g.node("KismetSystemLibrary.IsValid", Object=g.var("TapeDeskMPC"))
        p_ok, _ = g.test(bel.find_then_pin(n_tk), bel.find_result_pin(v_mpc))
        n_g_ins = g.node("KismetMaterialLibrary.GetScalarParameterValue", Collection=g.var("TapeDeskMPC"), ParameterName="InsertTape")
        n_g_clk = g.node("KismetMaterialLibrary.GetScalarParameterValue", Collection=g.var("TapeDeskMPC"), ParameterName="InsertClock")
        n_g_hov = g.node("KismetMaterialLibrary.GetScalarParameterValue", Collection=g.var("TapeDeskMPC"), ParameterName="HoverTape")
        p_ok = g.chain(p_ok, n_g_ins)
        p_ok = g.chain(p_ok, n_g_clk)
        p_ok = g.chain(p_ok, n_g_hov)
        ins_idx = g.calc("Round", A=bel.find_result_pin(n_g_ins))
        clk_p = bel.find_result_pin(n_g_clk)
        hov_idx = g.calc("Round", A=bel.find_result_pin(n_g_hov))
        my_idx = g.var("TapeIndex")
        bx, by, bz = g.var("BaseX"), g.var("BaseY"), g.var("BaseZ")

        def _set_pose(prev_exec: Any, vx: Any, vy: Any, vz: Any, pitch_v: Any, tag: str) -> Any:
            n_loc = g.node("Actor.K2_SetActorLocation", NewLocation=g.calc("MakeVector", X=vx, Y=vy, Z=vz), bSweep="false", bTeleport="true")
            n_rot = g.node("Actor.K2_SetActorRotation", NewRotation=g.calc("MakeRotator", Roll=0.0, Pitch=pitch_v, Yaw=0.0), bTeleportPhysics="true")
            return g.chain(g.chain(prev_exec, n_loc), n_rot)

        def _glow_vis(prev_exec: Any, vis_val: Any) -> Any:
            nv = g.node("SceneComponent.SetVisibility", bNewVisibility=vis_val, bPropagateToChildren="false")
            ctx._bp_wire(g.var("HoverGlow"), bel.find_self_pin(nv), "Tape.GlowSelf")
            return g.chain(prev_exec, nv)

        p_ins, p_idle = g.test(p_ok, g.calc("EqualEqual_IntInt", A=ins_idx, B=my_idx))

        # --- INSERTING THIS CASSETTE ---
        p_ins = _glow_vis(p_ins, "false")
        p_hide, p_show = g.test(p_ins, g.calc("GreaterEqual_DoubleDouble", A=clk_p, B=film.HIDE_IN_VCR_TIME))
        g.chain(p_hide, g.node("Actor.SetActorHiddenInGame", bNewHidden="true"))
        p_show = g.chain(p_show, g.node("Actor.SetActorHiddenInGame", bNewHidden="false"))

        # Stage A (0..0.55s): PURE VERTICAL LIFT UP +22cm FIRST (zero horizontal travel -> ZERO clipping!)
        p_stA, p_afterA = g.test(p_show, g.calc("LessEqual_DoubleDouble", A=clk_p, B=film.PHASE_LIFT_END))
        sA = _smoothstep_pin(g, g.calc("Divide_DoubleDouble", A=clk_p, B=film.PHASE_LIFT_END))
        zA = g.calc("Add_DoubleDouble", A=bz, B=g.calc("Multiply_DoubleDouble", A=sA, B=film.LIFT_HEIGHT_CM))
        pitchA = g.calc("Multiply_DoubleDouble", A=g.calc("Sin", A=g.calc("Multiply_DoubleDouble", A=sA, B=3.14159265)), B=-14.0)
        _set_pose(p_stA, bx, by, zA, pitchA, "Tape.StageA")

        # Stage B (0.55..1.25s): HIGH ARC OVER NEIGHBORING TAPES TO VCR SLOT MOUTH (74, -2, 82.5)
        p_stB, p_stC = g.test(p_afterA, g.calc("LessEqual_DoubleDouble", A=clk_p, B=film.PHASE_ARC_END))
        uB = g.calc("Divide_DoubleDouble", A=g.calc("Subtract_DoubleDouble", A=clk_p, B=film.PHASE_LIFT_END), B=film.PHASE_ARC_END - film.PHASE_LIFT_END)
        sB = _smoothstep_pin(g, uB)
        sB3 = g.calc("Multiply_DoubleDouble", A=g.calc("Multiply_DoubleDouble", A=sB, B=sB), B=sB)
        xB = _lerp_pin(g, bx, film.VCR_SLOT_PRE[0], sB)
        yB = _lerp_pin(g, by, film.VCR_SLOT_PRE[1], sB)
        lift_z = g.calc("Add_DoubleDouble", A=bz, B=film.LIFT_HEIGHT_CM)
        zB_base = _lerp_pin(g, lift_z, film.VCR_SLOT_PRE[2], sB3)
        zB_arc = g.calc("Multiply_DoubleDouble", A=g.calc("Sin", A=g.calc("Multiply_DoubleDouble", A=sB, B=3.14159265)), B=film.ARC_EXTRA_Z_CM)
        zB = g.calc("Add_DoubleDouble", A=zB_base, B=zB_arc)
        _set_pose(p_stB, xB, yB, zB, 0.0, "Tape.StageB")

        # Stage C (1.25..1.80s): CLEAN HORIZONTAL SLIDE INTO VCR SLOT (74 -> 102, Y=-2, Z=82.5)
        uC = g.calc("Divide_DoubleDouble", A=g.calc("Subtract_DoubleDouble", A=clk_p, B=film.PHASE_ARC_END), B=film.PHASE_SLIDE_END - film.PHASE_ARC_END)
        sC = _smoothstep_pin(g, uC)
        xC = _lerp_pin(g, film.VCR_SLOT_PRE[0], film.VCR_SLOT_IN[0], sC)
        _set_pose(p_stC, xC, film.VCR_SLOT_PRE[1], film.VCR_SLOT_PRE[2], 0.0, "Tape.StageC")

        # --- IDLE ON DESK: smooth hover lift (+3.8cm), slight tilt (-11 deg), soft warm under-glow ---
        is_hov = g.calc(
            "BooleanAND",
            A=g.calc("EqualEqual_IntInt", A=hov_idx, B=my_idx),
            B=g.calc("Less_IntInt", A=ins_idx, B=0),
        )
        tgt_a = g.calc("SelectFloat", A=1.0, B=0.0, bPickA=is_hov)
        new_a = g.calc("FInterpTo", Current=g.var("HoverAlpha"), Target=tgt_a, DeltaTime=dt_p, InterpSpeed=10.0)
        p_idle = g.assign(p_idle, "HoverAlpha", new_a)
        p_idle = _glow_vis(p_idle, is_hov)
        z_hov = g.calc("Add_DoubleDouble", A=bz, B=g.calc("Multiply_DoubleDouble", A=g.var("HoverAlpha"), B=3.8))
        p_hov = g.calc("Multiply_DoubleDouble", A=g.var("HoverAlpha"), B=-11.0)
        _set_pose(p_idle, bx, by, z_hov, p_hov, "Tape.Idle")

        ctx._bp_assert_clean_compile(tape_bp, "BP_TapeDeskTape")
        _enable_actor_tick(tape_bp)
        cdo_tp = unreal.get_default_object(tape_bp.generated_class())
        if mpc_asset is not None:
            ctx.safe_set_prop(cdo_tp, "TapeDeskMPC", mpc_asset)
        ctx.asset_save_loaded(tape_bp, only_if_is_dirty=False)
        out["tape"] = tape_bp

    # ------------------------------------------------------------------
    # BP_TapeDeskLamp (warm gooseneck lamp + flicker & sway + drifting dust motes cone)
    # ------------------------------------------------------------------
    lamp_bp = _new_bp(ctx, "BP_TapeDeskLamp", unreal.Actor)
    if lamp_bp is not None:
        eg = bel.find_event_graph(lamp_bp)
        ed = bge.get_graph_editor(eg)
        for vn, vt, vd in (
            ("bLampOn", t_bool, "true"),
            ("LampIntensity", t_float, "280.0"),
            ("LampClock", t_float, "0.0"),
            ("TapeDeskMPC", t_mpc_obj, ""),
        ):
            ed.add_member_variable(vn, vt, vd)
        bel.compile_blueprint(lamp_bp)

        sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
        if sub_sys is not None:
            handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(lamp_bp))
            if handles:
                root_h = handles[0]
                _, spot = ctx.add_blueprint_component(sub_sys, lamp_bp, root_h, unreal.SpotLightComponent, "LampSpot")
                if spot is not None:
                    ctx.safe_set_prop(spot, "mobility", unreal.ComponentMobility.MOVABLE)
                    ctx.safe_set_prop(spot, "relative_location", unreal.Vector(10.0, 16.5, 46.5))
                    ctx.safe_set_prop(spot, "relative_rotation", unreal.Rotator(roll=0.0, pitch=-40.0, yaw=45.0))
                    ctx.safe_set_prop(spot, "intensity_units", unreal.LightUnits.CANDELAS)
                    ctx.safe_set_prop(spot, "use_inverse_squared_falloff", True)
                    ctx.safe_set_prop(spot, "intensity", 280.0)
                    ctx.safe_set_prop(spot, "light_color", ctx.make_rgb_color(r=255, g=228, b=186, a=255))
                    ctx.safe_set_prop(spot, "use_temperature", True)
                    ctx.safe_set_prop(spot, "temperature", 2850.0)
                    ctx.safe_set_prop(spot, "inner_cone_angle", 40.0)
                    ctx.safe_set_prop(spot, "outer_cone_angle", 68.0)
                    ctx.safe_set_prop(spot, "attenuation_radius", 390.0)
                    ctx.safe_set_prop(spot, "source_radius", 4.5)
                    ctx.safe_set_prop(spot, "soft_source_radius", 5.0)
                    ctx.safe_set_prop(spot, "volumetric_scattering_intensity", 0.48)
                    ctx.safe_set_prop(spot, "cast_shadows", True)
                for cname, mesh_obj, loc, rot, scl, mat_k, shadow in (
                    ("LampBase", cyl_sm, (0.0, 0.0, 1.8), (0.0, 0.0, 0.0), (0.20, 0.20, 0.036), "brass", True),
                    ("LampStemLower", cyl_sm, (-1.0, -1.0, 18.0), (0.0, 12.0, 40.0), (0.024, 0.024, 0.34), "brass", True),
                    ("LampJoint", sphere_sm, (-4.5, -4.0, 33.5), (0.0, 0.0, 0.0), (0.045, 0.045, 0.045), "brass", False),
                    ("LampStemUpper", cyl_sm, (1.5, 4.5, 44.5), (0.0, -28.0, 45.0), (0.022, 0.022, 0.28), "brass", True),
                    ("LampShade", cone_sm or cyl_sm, (7.5, 13.5, 52.5), (0.0, 34.0, 45.0), (0.25, 0.25, 0.22), "lamp_enamel", True),
                    ("LampBulb", sphere_sm, (8.8, 14.8, 48.2), (0.0, 0.0, 0.0), (0.075, 0.075, 0.075), "lamp_bulb", False),
                    ("DustMotesA", plane_sm, (24.0, 34.0, 26.0), (0.0, 90.0, 12.0), (0.58, 0.56, 1.0), "lamp_dust", False),
                    ("DustMotesB", plane_sm, (28.0, 38.0, 24.0), (0.0, 90.0, -26.0), (0.56, 0.54, 1.0), "lamp_dust", False),
                ):
                    _, comp = ctx.add_blueprint_component(sub_sys, lamp_bp, root_h, unreal.StaticMeshComponent, cname)
                    if comp is not None:
                        if mesh_obj is not None:
                            ctx.safe_set_prop(comp, "static_mesh", mesh_obj)
                        ctx.safe_set_prop(comp, "mobility", unreal.ComponentMobility.MOVABLE)
                        ctx.safe_set_prop(comp, "relative_location", unreal.Vector(*loc))
                        ctx.safe_set_prop(comp, "relative_rotation", unreal.Rotator(roll=rot[0], pitch=rot[1], yaw=rot[2]))
                        ctx.safe_set_prop(comp, "relative_scale3d", unreal.Vector(*scl))
                        ctx.safe_set_prop(comp, "cast_shadow", shadow)
                        if cname.startswith("DustMotes") or cname == "LampBulb":
                            ctx.safe_set_prop(comp, "collision_enabled", unreal.CollisionEnabled.NO_COLLISION)
                        if mats.get(mat_k) is not None:
                            comp.set_material(0, mats[mat_k])
        bel.compile_blueprint(lamp_bp)

        n_tog = ed.add_custom_event_node("ToggleLamp")
        bel.compile_blueprint(lamp_bp)
        gl = Graph(ctx, ed, bel)
        gl.assign(bel.find_then_pin(n_tog), "bLampOn", gl.calc("Not_PreBool", A=gl.var("bLampOn")))

        # ReceiveTick: warm tungsten flicker + subtle shade/beam sway + dust motes sync to MPC_TapeDesk
        n_ltk = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 420))
        ldt = bel.find_output_pin(n_ltk, "DeltaSeconds")
        p_l = gl.assign(bel.find_then_pin(n_ltk), "LampClock", gl.calc("Add_DoubleDouble", A=gl.var("LampClock"), B=ldt))
        lc = gl.var("LampClock")
        flk1 = gl.calc("Multiply_DoubleDouble", A=gl.calc("Sin", A=gl.calc("Multiply_DoubleDouble", A=lc, B=7.3)), B=0.028)
        flk2 = gl.calc("Multiply_DoubleDouble", A=gl.calc("Sin", A=gl.calc("Multiply_DoubleDouble", A=lc, B=19.1)), B=0.016)
        flicker = gl.calc("Add_DoubleDouble", A=gl.calc("Add_DoubleDouble", A=flk1, B=flk2), B=1.0)
        sway = gl.calc("Multiply_DoubleDouble", A=gl.calc("Sin", A=gl.calc("Multiply_DoubleDouble", A=lc, B=0.85)), B=0.55)
        spot_rot = gl.calc(
            "MakeRotator",
            Roll=0.0,
            Pitch=gl.calc("Add_DoubleDouble", A=sway, B=-40.0),
            Yaw=gl.calc("Add_DoubleDouble", A=gl.calc("Multiply_DoubleDouble", A=sway, B=0.7), B=45.0),
        )
        n_srot = gl.node("SceneComponent.K2_SetRelativeRotation", NewRotation=spot_rot, bSweep="false", bTeleport="true")
        ctx._bp_wire(gl.var("LampSpot"), bel.find_self_pin(n_srot), "Lamp.SpotRotSelf")
        p_l = gl.chain(p_l, n_srot)
        target_i = gl.calc("SelectFloat", A=gl.calc("Multiply_DoubleDouble", A=gl.var("LampIntensity"), B=flicker), B=0.0, bPickA=gl.var("bLampOn"))
        n_si = gl.node("LightComponent.SetIntensity", NewIntensity=target_i)
        ctx._bp_wire(gl.var("LampSpot"), bel.find_self_pin(n_si), "Lamp.SpotISelf")
        p_l = gl.chain(p_l, n_si)
        for dname in ("DustMotesA", "DustMotesB"):
            ndv = gl.node("SceneComponent.SetVisibility", bNewVisibility=gl.var("bLampOn"), bPropagateToChildren="false")
            ctx._bp_wire(gl.var(dname), bel.find_self_pin(ndv), f"Lamp.{dname}Self")
            p_l = gl.chain(p_l, ndv)
        p_lmpc, _ = gl.test(p_l, bel.find_result_pin(gl.node("KismetSystemLibrary.IsValid", Object=gl.var("TapeDeskMPC"))))
        lit_f = gl.calc("SelectFloat", A=1.0, B=0.0, bPickA=gl.var("bLampOn"))
        p_lmpc = gl.chain(p_lmpc, gl.node("KismetMaterialLibrary.SetScalarParameterValue", Collection=gl.var("TapeDeskMPC"), ParameterName="LampLit", ParameterValue=lit_f))
        gl.chain(p_lmpc, gl.node("KismetMaterialLibrary.SetScalarParameterValue", Collection=gl.var("TapeDeskMPC"), ParameterName="LampFlicker", ParameterValue=flicker))

        ctx._bp_assert_clean_compile(lamp_bp, "BP_TapeDeskLamp")
        _enable_actor_tick(lamp_bp)
        cdo_lp = unreal.get_default_object(lamp_bp.generated_class())
        if mpc_asset is not None:
            ctx.safe_set_prop(cdo_lp, "TapeDeskMPC", mpc_asset)
        ctx.asset_save_loaded(lamp_bp, only_if_is_dirty=False)
        out["lamp"] = lamp_bp
        lamp_cls_path = lamp_bp.generated_class().get_path_name()
    else:
        lamp_cls_path = ""

    # ------------------------------------------------------------------
    # BP_TapeDeskCRT (3D 1999 CRT TV + VCR Deck + recessed slot + pulsing LED + live bounce light)
    # ------------------------------------------------------------------
    crt_bp = _new_bp(ctx, "BP_TapeDeskCRT", unreal.Actor)
    if crt_bp is not None:
        eg = bel.find_event_graph(crt_bp)
        ed = bge.get_graph_editor(eg)
        ed.add_member_variable("CrtClock", t_float, "0.0")
        ed.add_member_variable("TapeDeskMPC", t_mpc_obj, "")
        sub_sys = ctx.get_subsystem("SubobjectDataSubsystem")
        if sub_sys is not None:
            handles = list(sub_sys.k2_gather_subobject_data_for_blueprint(crt_bp))
            if handles:
                root_h = handles[0]
                for cname, mesh_obj, loc, rot, scl, mat_k, shadow in (
                    # VCR deck (local X=-12 -> world X=84; recessed slot world (84.8,-2.0,82.5))
                    ("VcrBody", cube_sm, (4.0, 0.0, 7.0), (0.0, 0.0, 0.0), (0.32, 0.46, 0.14), "dark_plastic", True),
                    ("VcrFace", plane_sm, (-12.15, 0.0, 7.0), (0.0, 90.0, 0.0), (0.132, 0.445, 1.0), "vcr_front", False),
                    ("VcrSlotRecess", cube_sm, (-11.2, -2.0, 8.0), (0.0, 0.0, 0.0), (0.04, 0.245, 0.042), "black_recess", False),
                    ("VcrLedMesh", sphere_sm, (-12.25, 14.2, 11.2), (0.0, 0.0, 0.0), (0.015, 0.015, 0.015), "vcr_led", False),
                    # Chunky 1999 CRT TV shell + 3D recessed front bezel + live CRT screen
                    ("CrtBodyBack", cube_sm, (8.0, 0.0, 36.5), (0.0, 0.0, 0.0), (0.36, 0.48, 0.43), "dark_plastic", True),
                    ("CrtBezelTop", cube_sm, (-10.5, 0.0, 56.0), (0.0, 0.0, 0.0), (0.06, 0.50, 0.042), "dark_plastic", True),
                    ("CrtBezelBot", cube_sm, (-10.5, 0.0, 17.5), (0.0, 0.0, 0.0), (0.06, 0.50, 0.072), "dark_plastic", True),
                    ("CrtBezelL", cube_sm, (-10.5, -22.8, 36.5), (0.0, 0.0, 0.0), (0.06, 0.046, 0.43), "dark_plastic", True),
                    ("CrtBezelR", cube_sm, (-10.5, 22.8, 36.5), (0.0, 0.0, 0.0), (0.06, 0.046, 0.43), "dark_plastic", True),
                    ("CrtKnob0", sphere_sm, (-13.5, -14.0, 17.2), (0.0, 0.0, 0.0), (0.020, 0.020, 0.020), "brass", False),
                    ("CrtKnob1", sphere_sm, (-13.5, -10.2, 17.2), (0.0, 0.0, 0.0), (0.020, 0.020, 0.020), "brass", False),
                    ("CrtKnob2", sphere_sm, (-13.5, -6.4, 17.2), (0.0, 0.0, 0.0), (0.020, 0.020, 0.020), "brass", False),
                    ("CrtPowerLed", sphere_sm, (-13.5, 17.5, 17.2), (0.0, 0.0, 0.0), (0.014, 0.014, 0.014), "vcr_led", False),
                    ("CrtScreen", plane_sm, (-10.6, 0.0, 37.8), (0.0, 90.0, 0.0), (0.345, 0.425, 1.0), "crt_screen", False),
                ):
                    _, comp = ctx.add_blueprint_component(sub_sys, crt_bp, root_h, unreal.StaticMeshComponent, cname)
                    if comp is not None:
                        if mesh_obj is not None:
                            ctx.safe_set_prop(comp, "static_mesh", mesh_obj)
                        ctx.safe_set_prop(comp, "relative_location", unreal.Vector(*loc))
                        ctx.safe_set_prop(comp, "relative_rotation", unreal.Rotator(roll=rot[0], pitch=rot[1], yaw=rot[2]))
                        ctx.safe_set_prop(comp, "relative_scale3d", unreal.Vector(*scl))
                        ctx.safe_set_prop(comp, "cast_shadow", shadow)
                        if not shadow:
                            ctx.safe_set_prop(comp, "collision_enabled", unreal.CollisionEnabled.NO_COLLISION)
                        if mats.get(mat_k) is not None:
                            comp.set_material(0, mats[mat_k])
                _, crt_light = ctx.add_blueprint_component(sub_sys, crt_bp, root_h, unreal.PointLightComponent, "CrtBounceLight")
                if crt_light is not None:
                    ctx.safe_set_prop(crt_light, "mobility", unreal.ComponentMobility.MOVABLE)
                    ctx.safe_set_prop(crt_light, "relative_location", unreal.Vector(-26.0, 0.0, 36.0))
                    ctx.safe_set_prop(crt_light, "intensity_units", unreal.LightUnits.CANDELAS)
                    ctx.safe_set_prop(crt_light, "intensity", 12.0)
                    ctx.safe_set_prop(crt_light, "light_color", ctx.make_rgb_color(r=182, g=214, b=202, a=255))
                    ctx.safe_set_prop(crt_light, "attenuation_radius", 210.0)
                    ctx.safe_set_prop(crt_light, "source_radius", 10.0)
                    ctx.safe_set_prop(crt_light, "cast_shadows", False)
                    ctx.safe_set_prop(crt_light, "volumetric_scattering_intensity", 0.25)
        bel.compile_blueprint(crt_bp)

        gc = Graph(ctx, ed, bel)
        n_ctk = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 0))
        cdt = bel.find_output_pin(n_ctk, "DeltaSeconds")
        p_c = gc.assign(bel.find_then_pin(n_ctk), "CrtClock", gc.calc("Add_DoubleDouble", A=gc.var("CrtClock"), B=cdt))
        p_c, _ = gc.test(p_c, bel.find_result_pin(gc.node("KismetSystemLibrary.IsValid", Object=gc.var("TapeDeskMPC"))))
        n_fm = gc.node("KismetMaterialLibrary.GetScalarParameterValue", Collection=gc.var("TapeDeskMPC"), ParameterName="FeedMode")
        p_c = gc.chain(p_c, n_fm)
        is_play = gc.calc("GreaterEqual_DoubleDouble", A=bel.find_result_pin(n_fm), B=-0.5)
        cc = gc.var("CrtClock")
        i_standby = gc.calc("Add_DoubleDouble", A=gc.calc("Multiply_DoubleDouble", A=gc.calc("Sin", A=gc.calc("Multiply_DoubleDouble", A=cc, B=5.2)), B=1.8), B=11.0)
        i_play = gc.calc("Add_DoubleDouble", A=gc.calc("Multiply_DoubleDouble", A=gc.calc("Sin", A=gc.calc("Multiply_DoubleDouble", A=cc, B=8.8)), B=4.2), B=44.0)
        ni = gc.node("LightComponent.SetIntensity", NewIntensity=gc.calc("SelectFloat", A=i_play, B=i_standby, bPickA=is_play))
        ctx._bp_wire(gc.var("CrtBounceLight"), bel.find_self_pin(ni), "CRT.LightSelf")
        gc.chain(p_c, ni)

        ctx._bp_assert_clean_compile(crt_bp, "BP_TapeDeskCRT")
        _enable_actor_tick(crt_bp)
        cdo_crt = unreal.get_default_object(crt_bp.generated_class())
        if mpc_asset is not None:
            ctx.safe_set_prop(cdo_crt, "TapeDeskMPC", mpc_asset)
        ctx.asset_save_loaded(crt_bp, only_if_is_dirty=False)
        out["crt"] = crt_bp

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
    t_actor_obj = bel.get_object_reference_type(unreal.Actor)
    t_mpc_obj = bel.get_object_reference_type(unreal.MaterialParameterCollection)
    lamp_cls_path = out["lamp"].generated_class().get_path_name() if out.get("lamp") else ""
    mpc_asset = ctx.asset_load(f"{TAPE_MAT_DIR}/MPC_TapeDesk")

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
            ("bHoverBackMenu", t_bool, "false"),
            ("bTransportSound", t_bool, "false"),
            ("bInserting", t_bool, "false"),
            ("bLoadingTape", t_bool, "false"),
            ("bOpened", t_bool, "false"),
            ("CompletedLoads", t_int, "-1"),
            ("InsertTimer", t_float, "0.0"),
            ("InsertDelay", t_float, str(12 * film.SHEETS / film.FPS)),
            ("DeskClock", t_float, "0.0"),
            ("SmoothedMouseX", t_float, "0.5"),
            ("SmoothedMouseY", t_float, "0.5"),
            ("bShowSealed", t_bool, "false"),
            ("SealedTimer", t_float, "0.0"),
            ("CameraClassRef", t_actor_cls, ""),
            ("CamRef", t_actor_obj, ""),
            ("LampClassRef", t_actor_cls, ""),
            ("TapeDeskMPC", t_mpc_obj, ""),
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

        graph = Graph(ctx, ed, bel)

        def _self(name: str, in_exec: Any, tag: str) -> Any:
            nc = ed.add_call_function_node(f"{pc_td_cls_path}.{name}")
            ctx._bp_wire_all(in_exec if isinstance(in_exec, list) else [in_exec], bel.find_execute_pin(nc), f"{tag}->{name}")
            return bel.find_then_pin(nc)

        def _set_mpc(prev_ex: Any, pname: str, val: Any) -> Any:
            ok, skip = graph.test(prev_ex, bel.find_result_pin(graph.node("KismetSystemLibrary.IsValid", Object=graph.var("TapeDeskMPC"))))
            done = graph.chain(
                ok,
                graph.node(
                    "KismetMaterialLibrary.SetScalarParameterValue",
                    Collection=graph.var("TapeDeskMPC"),
                    ParameterName=pname,
                    ParameterValue=val,
                ),
            )
            return [done, skip]

        def _smooth(u_pin: Any) -> Any:
            c = graph.calc("FClamp", Value=u_pin, Min=0.0, Max=1.0)
            c2 = graph.calc("Multiply_DoubleDouble", A=c, B=c)
            return graph.calc("Multiply_DoubleDouble", A=c2, B=graph.calc("Add_DoubleDouble", A=graph.calc("Multiply_DoubleDouble", A=c, B=-2.0), B=3.0))

        def _lerp(a_v: Any, b_v: Any, t_v: Any) -> Any:
            return graph.calc("Lerp", A=a_v, B=b_v, Alpha=t_v)

        # --- BeginPlay: cursor + cache CineCamera + reset MPC_TapeDesk + ApplyQualityAndAudio ---
        n_bp = bel.create_entry_point(eg, "entry self.ReceiveBeginPlay", unreal.Vector2D(0, 0))
        _prev_then = _set_cursor_flags(eg, ed, bel, bel.find_then_pin(n_bp), "TDPC", ctx, show_cursor=True)
        n_gac = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetActorOfClass")
        ctx._bp_wire(_prev_then, bel.find_execute_pin(n_gac), "TDPC.GAC")
        ctx._bp_wire(bel.find_result_pin(ed.add_get_member_variable_node("CameraClassRef")), bel.find_input_pin(n_gac, "ActorClass"), "TDPC.CamCls")
        p_cam = graph.assign(bel.find_then_pin(n_gac), "CamRef", bel.find_result_pin(n_gac))
        n_vt = ed.add_call_function_node("/Script/Engine.PlayerController.SetViewTargetWithBlend")
        ctx._bp_wire(p_cam, bel.find_execute_pin(n_vt), "TDPC.VT")
        ctx._bp_wire(graph.var("CamRef"), bel.find_input_pin(n_vt, "NewViewTarget"), "TDPC.VTTarget")
        ctx._bp_set_pin(n_vt, "BlendTime", "0.0")
        p_rst: Any = bel.find_then_pin(n_vt)
        for pname, pval in (
            ("LampLit", 1.0),
            ("LampFlicker", 1.0),
            ("HoverTape", -1.0),
            ("InsertTape", -1.0),
            ("InsertClock", 0.0),
            ("FeedMode", -1.0),
            ("StaticMix", 0.18),
            ("ScreenBright", 0.55),
            ("VcrPlaying", 0.0),
        ):
            p_rst = _set_mpc(p_rst, pname, pval)
        n_ggi_bp = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetGameInstance")
        n_cgi_bp = bel.create_node_from_reference(eg, f"cast {gi_cls_path}", unreal.Vector2D(0, 0))
        ctx._bp_wire_all(p_rst if isinstance(p_rst, list) else [p_rst], bel.find_execute_pin(n_cgi_bp), "TDPC.GI.Cast")
        ctx._bp_wire(bel.find_result_pin(n_ggi_bp), bel.find_input_pin(n_cgi_bp, "Object"), "TDPC.GI.Obj")
        as_gi_bp = ctx._bp_cast_obj_pin(n_cgi_bp)
        n_aq_td = ed.add_call_function_node(f"{gi_cls_path}.ApplyQualityAndAudio")
        ctx._bp_wire(bel.find_then_pin(n_cgi_bp), bel.find_execute_pin(n_aq_td), "TDPC.ApplyQ")
        ctx._bp_wire(as_gi_bp, bel.find_self_pin(n_aq_td), "TDPC.GISelf")

        gi = gi_cls_path, as_gi_bp
        # Finish ALL async editor assets (materials/shaders + textures) before presenting L_TapeDesk so
        # M_TD_CRTScreen, M_TD_RainWindow, and M_TD_TrayPlaque never flash default checkerboards on frame 1!
        compiled = graph.finish_editor_assets(bel.find_then_pin(n_aq_td), textures=False)
        auto, _ = graph.test(compiled, graph.var("bPlayPrologueTape", gi))
        auto = graph.assign(auto, "bPlayPrologueTape", "false", gi)
        _self("DoInsert", graph.assign(auto, "SelectedTape", 0), "TDPC.Auto00")

        # --- UpdateHover: 3D cursor raycast + BackMenu hit-test -> sync HoverTape to MPC_TapeDesk ---
        hov_done = film.hover(ctx, BGF, ed, bel, bel.find_then_pin(ce["UpdateHover"]))
        _set_mpc(hov_done, "HoverTape", graph.calc("Conv_IntToDouble", InInt=graph.var("HoverTape")))

        def idle_input(entry):
            return graph.test(bel.find_output_pin(entry, "Pressed"), graph.var("bInserting"))[1]

        # --- DoInsert ---
        t_busy, _f_busy = _branch(ed, bel, bel.find_then_pin(ce["DoInsert"]), bel.find_result_pin(ed.add_get_member_variable_node("bInserting")), "TDPC.Ins.Busy", ctx)
        sel_p = bel.find_result_pin(ed.add_get_member_variable_node("SelectedTape"))
        t_sel, _f_sel = _branch(ed, bel, _f_busy, _int_ge(ed, bel, sel_p, "0", "TDPC.Ins.Ge", ctx), "TDPC.Ins.Sel", ctx)
        p = graph.assign(t_sel, "PendingIndex", sel_p)
        sealed, playable = graph.test(p, graph.calc("Greater_IntInt", A=graph.var("PendingIndex"), B=2))
        p = graph.assign(playable, "bShowSealed", "false")
        p = graph.assign(p, "bHoverBackMenu", "false")
        p = graph.assign(p, "bTransportSound", "false")
        p = graph.assign(p, "bInserting", "true")
        p = graph.assign(p, "InsertTimer", "0.0")
        p = _set_mpc(p, "HoverTape", -1.0)
        p = _set_mpc(p, "InsertTape", graph.calc("Conv_IntToDouble", InInt=graph.var("PendingIndex")))
        p = _set_mpc(p, "InsertClock", 0.0)
        n_gpc_ins = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetPlayerController")
        ctx._bp_set_pin(n_gpc_ins, "PlayerIndex", "0")
        cur = bel.create_node_from_reference(eg, "set PlayerController.bShowMouseCursor", unreal.Vector2D(0, 0))
        ctx._bp_wire(bel.find_result_pin(n_gpc_ins), bel.find_self_pin(cur), "TDPC.Ins.CurSelf")
        ctx._bp_set_pin(cur, "bShowMouseCursor", "false")
        _play2d(ed, bel, graph.chain(p, cur), "SndPick", "0.85", "1.0", "TDPC.Pick", ctx)

        # --- DoResolve: commit tape after CRT playback begins ---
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
        second, other = graph.test(f_01, graph.calc("EqualEqual_IntInt", A=pi_p, B=2))
        entered, _, second_gi = BGF._wire_cast_gi(eg, ed, bel, gi_cls_path, second, "TDPC.Res.GI2", ctx)
        case = graph.assign(entered, "bStartInTutorialMode", "false", (gi_cls_path, second_gi))
        case = graph.assign(case, "PendingTargetLevel", "L_2F_BeanMill", (gi_cls_path, second_gi))
        prepared = graph.assign([bel.find_then_pin(n_pat), bel.find_then_pin(n_tut), case], "bLoadingTape", "true")
        ready, _, load_gi = BGF._wire_cast_gi(eg, ed, bel, gi_cls_path, prepared, "TDPC.Load", ctx)
        ready = graph.assign(ready, "TransitionStage", 0, (gi_cls_path, load_gi))
        graph.assign(ready, "TransitionDisplayPct", 0.0, (gi_cls_path, load_gi))
        sealed = graph.assign([sealed, other], "SelectedTape", "-1")
        p_s = _set_bool(ed, bel, "bShowSealed", "true", sealed, "TDPC.Res.Sealed", ctx)
        p_s = _set_float(ed, bel, "SealedTimer", "3.2", p_s, "TDPC.Res.SealedT", ctx)
        _play2d(ed, bel, p_s, "SndEject", "0.90", "1.0", "TDPC.Res.Snd", ctx)

        # --- ToggleLamp ---
        n_lg = ed.add_call_function_node("/Script/Engine.GameplayStatics.GetActorOfClass")
        toggle = graph.assign(bel.find_then_pin(ce["ToggleLamp"]), "bDeskLit", graph.calc("Not_PreBool", A=graph.var("bDeskLit")))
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

        # --- Tick: DeskClock + LoadStep + 3D Insert/CRT Playback/Camera Push-In + Idle Breathing & Mouse Parallax ---
        n_tick = bel.create_entry_point(eg, "entry self.ReceiveTick", unreal.Vector2D(0, 1400))
        dt_pin = bel.find_output_pin(n_tick, "DeltaSeconds")
        dt = graph.calc("FClamp", Value=dt_pin, Min=0.0, Max=0.083333)
        p_t0 = graph.assign(bel.find_then_pin(n_tick), "DeskClock", graph.calc("Add_DoubleDouble", A=graph.var("DeskClock"), B=dt))
        loading, p_t = graph.test(p_t0, graph.var("bLoadingTape"))
        curtain.load_step(ctx, ed, bel, eg, gi_cls_path, loading)
        t_ins, f_ins = _branch(ed, bel, p_t, bel.find_result_pin(ed.add_get_member_variable_node("bInserting")), "TDPC.Tk.Ins", ctx)

        # Inserting branch: advance InsertTimer, sync MPC_TapeDesk, fire VCR insert SFX, stage CRT playback & camera push-in
        n_st = ed.add_set_member_variable_node("InsertTimer")
        ctx._bp_wire(t_ins, bel.find_execute_pin(n_st), "TDPC.Tk.Set")
        ctx._bp_wire(graph.calc("Add_DoubleDouble", A=graph.var("InsertTimer"), B=dt), bel.find_input_pin(n_st, "InsertTimer"), "TDPC.Tk.SetVal")
        it_now = bel.find_output_pin(n_st, "Output_Get")
        p_ic = _set_mpc(bel.find_then_pin(n_st), "InsertClock", it_now)
        t_done, f_done = graph.test(p_ic, graph.calc("GreaterEqual_DoubleDouble", A=it_now, B=graph.var("InsertDelay")))
        _self("DoResolve", t_done, "TDPC.Tk.Res")

        # Fire SFX_TD_VCR_Insert + VCR LED play blink as cassette slides into slot (31/24 = 1.292s)
        cue = graph.calc("GreaterEqual_DoubleDouble", A=it_now, B=31.0 / film.FPS)
        fire, no_fire = graph.test(f_done, graph.calc("BooleanAND", A=cue, B=graph.calc("Not_PreBool", A=graph.var("bTransportSound"))))
        p_snd = _play2d(ed, bel, graph.assign(fire, "bTransportSound", "true"), "SndInsert", "0.95", "1.0", "TDPC.Insert", ctx)
        p_led = _set_mpc(p_snd, "VcrPlaying", 1.0)
        p_crt = [*(p_led if isinstance(p_led, list) else [p_led]), no_fire]

        # Stage CRT Screen playback: <1.68s standby; 1.68..2.02s VHS static lock-in; >=2.02s clean corridor playback!
        p_play, p_wait = graph.test(p_crt, graph.calc("GreaterEqual_DoubleDouble", A=it_now, B=1.68))
        p_feed = _set_mpc(p_play, "FeedMode", graph.calc("Conv_IntToDouble", InInt=graph.var("PendingIndex")))
        lock_u = graph.calc("FClamp", Value=graph.calc("Divide_DoubleDouble", A=graph.calc("Subtract_DoubleDouble", A=it_now, B=1.68), B=0.34), Min=0.0, Max=1.0)
        stat_mix = _lerp(0.95, 0.09, lock_u)
        p_feed = _set_mpc(p_feed, "StaticMix", stat_mix)
        p_feed = _set_mpc(p_feed, "ScreenBright", 1.40)

        # Smooth cinematic camera push-in toward glowing CRT monitor during 1.65s..3.00s
        p_cam_push = [*(p_feed if isinstance(p_feed, list) else [p_feed]), p_wait]
        p_cv_ins, _ = graph.test(p_cam_push, bel.find_result_pin(graph.node("KismetSystemLibrary.IsValid", Object=graph.var("CamRef"))))
        push_s = _smooth(graph.calc("Divide_DoubleDouble", A=graph.calc("Subtract_DoubleDouble", A=it_now, B=1.65), B=1.35))
        px_i = _lerp(film.CAMERA_LOC[0], -22.0, push_s)
        py_i = _lerp(film.CAMERA_LOC[1], 0.0, push_s)
        pz_i = _lerp(film.CAMERA_LOC[2], 112.0, push_s)
        pp_i = _lerp(film.CAMERA_BASE_PITCH, 0.0, push_s)
        n_cl_i = graph.node("Actor.K2_SetActorLocation", NewLocation=graph.calc("MakeVector", X=px_i, Y=py_i, Z=pz_i), bSweep="false", bTeleport="true")
        ctx._bp_wire(graph.var("CamRef"), bel.find_self_pin(n_cl_i), "TDPC.CamInLoc")
        n_cr_i = graph.node("Actor.K2_SetActorRotation", NewRotation=graph.calc("MakeRotator", Roll=0.0, Pitch=pp_i, Yaw=0.0), bTeleportPhysics="true")
        ctx._bp_wire(graph.var("CamRef"), bel.find_self_pin(n_cr_i), "TDPC.CamInRot")
        graph.chain(graph.chain(p_cv_ins, n_cl_i), n_cr_i)

        # Idle branch: UpdateHover + SealedTimer decay + Seated Camera Breathing Sway & Mouse Parallax!
        f_ins = _self("UpdateHover", f_ins, "TDPC.Tk.Hov")
        t_sealed, f_sealed = _branch(ed, bel, f_ins, bel.find_result_pin(ed.add_get_member_variable_node("bShowSealed")), "TDPC.Tk.Sl", ctx)
        n_ss = ed.add_set_member_variable_node("SealedTimer")
        ctx._bp_wire(t_sealed, bel.find_execute_pin(n_ss), "TDPC.Tk.SSet")
        ctx._bp_wire(graph.calc("Subtract_DoubleDouble", A=graph.var("SealedTimer"), B=dt_pin), bel.find_input_pin(n_ss, "SealedTimer"), "TDPC.Tk.SVal")
        t_off, f_off = graph.test(bel.find_then_pin(n_ss), graph.calc("LessEqual_DoubleDouble", A=graph.var("SealedTimer"), B=0.0))
        p_clr = _set_bool(ed, bel, "bShowSealed", "false", t_off, "TDPC.Tk.Clr", ctx)

        # Living seated camera breathing sway + smooth mouse-look micro-parallax
        p_cam_idle = [p_clr, f_off, f_sealed]
        mv_c, mx_c, my_c = BGF._add_norm_mouse_nodes(ed, bel, "TDPC.CamMouse", ctx)
        tx_c = graph.calc("SelectFloat", A=mx_c, B=0.5, bPickA=mv_c)
        ty_c = graph.calc("SelectFloat", A=my_c, B=0.5, bPickA=mv_c)
        p_ci = graph.assign(p_cam_idle, "SmoothedMouseX", graph.calc("FInterpTo", Current=graph.var("SmoothedMouseX"), Target=tx_c, DeltaTime=dt, InterpSpeed=4.2))
        p_ci = graph.assign(p_ci, "SmoothedMouseY", graph.calc("FInterpTo", Current=graph.var("SmoothedMouseY"), Target=ty_c, DeltaTime=dt, InterpSpeed=4.2))
        p_cv, _ = graph.test(p_ci, bel.find_result_pin(graph.node("KismetSystemLibrary.IsValid", Object=graph.var("CamRef"))))
        dc = graph.var("DeskClock")
        dx_m = graph.calc("Subtract_DoubleDouble", A=graph.var("SmoothedMouseX"), B=0.5)
        dy_m = graph.calc("Subtract_DoubleDouble", A=graph.var("SmoothedMouseY"), B=0.5)
        br_z = graph.calc("Multiply_DoubleDouble", A=graph.calc("Sin", A=graph.calc("Multiply_DoubleDouble", A=dc, B=1.12)), B=0.85)
        br_y = graph.calc("Multiply_DoubleDouble", A=graph.calc("Sin", A=graph.calc("Multiply_DoubleDouble", A=dc, B=0.58)), B=0.65)
        br_x = graph.calc("Multiply_DoubleDouble", A=graph.calc("Sin", A=graph.calc("Multiply_DoubleDouble", A=dc, B=0.72)), B=0.55)
        br_p = graph.calc("Multiply_DoubleDouble", A=graph.calc("Sin", A=graph.calc("Add_DoubleDouble", A=graph.calc("Multiply_DoubleDouble", A=dc, B=1.12), B=0.4)), B=0.26)
        br_r = graph.calc("Multiply_DoubleDouble", A=graph.calc("Sin", A=graph.calc("Multiply_DoubleDouble", A=dc, B=0.58)), B=0.20)
        cx_w = graph.calc("Add_DoubleDouble", A=br_x, B=film.CAMERA_LOC[0])
        cy_w = graph.calc("Add_DoubleDouble", A=br_y, B=graph.calc("Multiply_DoubleDouble", A=dx_m, B=4.2))
        cz_w = graph.calc("Add_DoubleDouble", A=graph.calc("Add_DoubleDouble", A=br_z, B=film.CAMERA_LOC[2]), B=graph.calc("Multiply_DoubleDouble", A=dy_m, B=-1.6))
        cp_w = graph.calc("Add_DoubleDouble", A=graph.calc("Add_DoubleDouble", A=br_p, B=film.CAMERA_BASE_PITCH), B=graph.calc("Multiply_DoubleDouble", A=dy_m, B=-2.2))
        cyw_w = graph.calc("Multiply_DoubleDouble", A=dx_m, B=3.2)
        n_cl = graph.node("Actor.K2_SetActorLocation", NewLocation=graph.calc("MakeVector", X=cx_w, Y=cy_w, Z=cz_w), bSweep="false", bTeleport="true")
        ctx._bp_wire(graph.var("CamRef"), bel.find_self_pin(n_cl), "TDPC.CamLocSelf")
        n_cr = graph.node("Actor.K2_SetActorRotation", NewRotation=graph.calc("MakeRotator", Roll=br_r, Pitch=cp_w, Yaw=cyw_w), bTeleportPhysics="true")
        ctx._bp_wire(graph.var("CamRef"), bel.find_self_pin(n_cr), "TDPC.CamRotSelf")
        graph.chain(graph.chain(p_cv, n_cl), n_cr)

        # Keyboard shortcuts: 0-7 select & insert, T quick-selects Tape 00 Prologue, L lamp, Esc MainMenu, F2 retro filter
        for i, key in enumerate(("Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven")):
            kn = bel.create_entry_point(eg, f"entry Key|{key}", unreal.Vector2D(0, 2000 + i * 120))
            BGF._set_input_key_flags(kn, execute_when_paused=False, consume_input=True)
            _self("DoInsert", graph.assign(idle_input(kn), "SelectedTape", i), f"TDPC.K{i}")
        kn_t = bel.create_entry_point(eg, "entry Key|T", unreal.Vector2D(0, 3050))
        BGF._set_input_key_flags(kn_t, execute_when_paused=False, consume_input=True)
        _self("DoInsert", graph.assign(idle_input(kn_t), "SelectedTape", 0), "TDPC.KT")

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

        # LeftMouseButton: click "返回菜单" button -> GI.ReturnToMainMenu; else click 3D cassette -> DoInsert!
        kn_lmb = bel.create_entry_point(eg, "entry Key|LeftMouseButton", unreal.Vector2D(0, 3800))
        BGF._set_input_key_flags(kn_lmb, execute_when_paused=False, consume_input=True)
        mouse = _self("UpdateHover", idle_input(kn_lmb), "TDPC.M.Hov")
        click_back, click_tape = graph.test(mouse, graph.var("bHoverBackMenu"))
        p_bclk = _play2d(ed, bel, click_back, "SndLamp", "0.85", "1.05", "TDPC.BackBtn.Snd", ctx)
        t_bm, _f_bm, as_bm = BGF._wire_cast_gi(eg, ed, bel, gi_cls_path, p_bclk, "TDPC.BackBtn.GI", ctx)
        n_bm_ret = ed.add_call_function_node(f"{gi_cls_path}.ReturnToMainMenu")
        ctx._bp_wire(t_bm, bel.find_execute_pin(n_bm_ret), "TDPC.BackBtn.Ret")
        ctx._bp_wire(as_bm, bel.find_self_pin(n_bm_ret), "TDPC.BackBtn.Self")
        _self("DoInsert", graph.assign(click_tape, "SelectedTape", graph.var("HoverTape")), "TDPC.M.Click")

        ctx._bp_assert_clean_compile(pc_td, "PC_TapeDesk")
        cdo = unreal.get_default_object(pc_td.generated_class())
        ctx.safe_set_prop(cdo, "CameraClassRef", unreal.CameraActor.static_class())
        if out.get("lamp") is not None:
            ctx.safe_set_prop(cdo, "LampClassRef", out["lamp"].generated_class())
        if mpc_asset is not None:
            ctx.safe_set_prop(cdo, "TapeDeskMPC", mpc_asset)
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
    # HUD_TapeDesk (ZERO fullscreen 2D plate! Clean HUD overlays + clickable "返回菜单" + honest loader)
    # ------------------------------------------------------------------
    hud_td = _new_bp(ctx, "HUD_TapeDesk", unreal.HUD)
    if hud_td is not None and out.get("pc_tapedesk") is not None:
        heg = bel.find_event_graph(hud_td)
        hed = bge.get_graph_editor(heg)
        hud_vars = [
            ("HeaderTex", "T_TD_Header"),
            ("HintTex", "T_TD_Hint"),
            ("InsertingTex", "T_TD_Inserting"),
            ("SealedTex", "T_TD_Sealed"),
            ("LampOffTex", "T_TD_LampOff"),
            ("BackMenuTex", "T_TD_BackMenu"),
            ("BackMenuHoverTex", "T_TD_BackMenuHover"),
        ]
        hud_vars += [(f"SelTex_{code}", f"T_TD_Sel_{code}") for code, _t, _s in TAPE_TITLES]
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

        hg = Graph(ctx, hed, bel)
        loading, live_3d = hg.test(bel.find_then_pin(n_cast), _pc_var("bLoadingTape", "TD.Loading"))
        curtain.draw_curtain(ctx, hed, bel, heg, gi_cls_path, loading, fx_p, fy_p)
        desk = film.draw(ctx, hed, bel, live_3d, _pc_var, fx_p, fy_p)

        # Separate inserting cinema HUD (subtle status only until tape seats) vs idle desk HUD
        ins_hud, idle_hud = hg.test(desk, _pc_var("bInserting", "TDH.Ins"))
        show_ins_lbl, _ = hg.test(ins_hud, hg.calc("Less_DoubleDouble", A=_pc_var("InsertTimer", "TDH.IT"), B=1.75))
        BGF._hud_draw_tex_norm(
            hed, bel, show_ins_lbl, "InsertingTex", fx_p, fy_p,
            0.030, 0.038, 0.340, 0.082, "(R=1.0,G=1.0,B=1.0,A=0.92)", "TDH.InsLbl", ctx,
        )

        ex = BGF._hud_draw_tex_norm(hed, bel, idle_hud, "HeaderTex", fx_p, fy_p, 0.03, 0.035, 0.375, 0.122, "(R=1.0,G=1.0,B=1.0,A=0.96)", "TDH.Header", ctx)
        ex = BGF._hud_draw_tex_norm(hed, bel, ex, "HintTex", fx_p, fy_p, 0.078, 0.929, 0.844, 0.069, "(R=1.0,G=1.0,B=1.0,A=0.95)", "TDH.Hint", ctx)

        # Clickable bottom-left "返回菜单" button with hover highlight
        bx0, bx1, by0, by1 = film.BACK_MENU_RECT
        bm_hov, bm_norm = hg.test(ex, _pc_var("bHoverBackMenu", "TDH.BMHov"))
        p_bm_h = BGF._hud_draw_tex_norm(hed, bel, bm_hov, "BackMenuHoverTex", fx_p, fy_p, bx0, by0, bx1 - bx0, by1 - by0, "(R=1.0,G=1.0,B=1.0,A=1.0)", "TDH.BMH", ctx)
        p_bm_n = BGF._hud_draw_tex_norm(hed, bel, bm_norm, "BackMenuTex", fx_p, fy_p, bx0, by0, bx1 - bx0, by1 - by0, "(R=1.0,G=1.0,B=1.0,A=0.96)", "TDH.BMN", ctx)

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
        t_any, f_any = hg.test([p_bm_h, p_bm_n], bel.find_result_pin(n_or))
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

        sealed, clear = hg.test(sel_done_pins, _pc_var("bShowSealed", "TDH.Sealed"))
        toast = BGF._hud_draw_tex_norm(hed, bel, sealed, "SealedTex", fx_p, fy_p, 0.564, 0.145, 0.406, 0.103, "(R=1.0,G=1.0,B=1.0,A=0.98)", "TDH.Sealed", ctx)
        _, dim = hg.test([toast, clear], _pc_var("bDeskLit", "TDH.Lamp"))
        BGF._hud_draw_tex_norm(hed, bel, dim, "LampOffTex", fx_p, fy_p, 0.03, 0.172, 0.266, 0.070, "(R=1.0,G=1.0,B=1.0,A=0.94)", "TDH.LampOff", ctx)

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
        if name in mats and mats[name] is not None:
            return mats[name]
        asset = mi.get(name)
        if asset is None:
            asset = ctx.asset_load(f"/Game/Materials/Instances/{name}") or ctx.asset_load(f"/Game/Materials/{name}")
        return asset

    level_sub = _prepare_level(ctx, TAPE_MAP_PATH)
    _set_level_gamemode(ctx, td_bps.get("gm_tapedesk"))

    cube_sm = ctx.asset_load("/Engine/BasicShapes/Cube")
    plane_sm = ctx.asset_load("/Engine/BasicShapes/Plane")
    cyl_sm = ctx.asset_load("/Engine/BasicShapes/Cylinder")
    spawned = 0

    def _mesh(
        mesh_obj: Any,
        loc: Tuple[float, float, float],
        scale: Tuple[float, float, float],
        label: str,
        mat_key: str,
        rot: Tuple[float, float, float] = (0.0, 0.0, 0.0),
        folder: str = "01_Darkroom",
        cast_shadow: bool = True,
        collision: bool = True,
        tags: Optional[List[str]] = None,
    ) -> Any:
        nonlocal spawned
        a = ctx.spawn_actor(
            unreal.StaticMeshActor,
            loc,
            unreal.Rotator(roll=rot[0], pitch=rot[1], yaw=rot[2]),
            label=label,
            folder=folder,
        )
        if a is None:
            return None
        smc = ctx.safe_get_prop(a, "static_mesh_component")
        if smc is not None and mesh_obj is not None:
            ctx.safe_set_prop(smc, "static_mesh", mesh_obj)
            ctx.safe_set_prop(smc, "relative_scale3d", unreal.Vector(*scale))
            ctx.safe_set_prop(smc, "cast_shadow", cast_shadow)
            if not collision:
                ctx.safe_set_prop(smc, "collision_enabled", unreal.CollisionEnabled.NO_COLLISION)
            m = _mi(mat_key)
            if m is not None:
                smc.set_material(0, m)
        if tags:
            ctx.safe_set_prop(a, "tags", tags)
        spawned += 1
        return a

    def _box(
        loc: Tuple[float, float, float],
        scale: Tuple[float, float, float],
        label: str,
        mat_key: str,
        rot: Tuple[float, float, float] = (0.0, 0.0, 0.0),
        folder: str = "01_Darkroom",
        cast_shadow: bool = True,
        collision: bool = True,
        tags: Optional[List[str]] = None,
    ) -> Any:
        return _mesh(cube_sm, loc, scale, label, mat_key, rot=rot, folder=folder, cast_shadow=cast_shadow, collision=collision, tags=tags)

    # 1) Darkroom room shell with a genuinely pierced back wall for the rainy midnight window!
    _box((40.0, 0.0, -5.0), (6.5, 6.5, 0.10), "Darkroom_Floor", "MI_Floor_TerrazzoWorn")
    _box((40.0, 0.0, 310.0), (6.5, 6.5, 0.10), "Darkroom_Ceiling", "MI_Concrete_StructuralDamp")
    _box((40.0, -280.0, 152.0), (6.5, 0.20, 3.20), "Darkroom_WallLeft", "MI_Wall_PlasterDamaged")
    _box((40.0, 280.0, 152.0), (6.5, 0.20, 3.20), "Darkroom_WallRight", "MI_Wall_PlasterDamaged")
    # Back wall at X=215 pierced around window opening Y in [-165, +165], Z in [80, 178]
    _box((215.0, 0.0, 40.0), (0.20, 6.0, 0.80), "Darkroom_WallBack_BelowSill", "MI_Wall_WainscotDamp")
    _box((215.0, 0.0, 244.0), (0.20, 6.0, 1.32), "Darkroom_WallBack_AboveLintel", "MI_Wall_PlasterDamaged")
    _box((215.0, -225.0, 129.0), (0.20, 1.20, 1.00), "Darkroom_WallBack_PierL", "MI_Wall_PlasterDamaged")
    _box((215.0, 225.0, 129.0), (0.20, 1.20, 1.00), "Darkroom_WallBack_PierR", "MI_Wall_PlasterDamaged")

    # 2) Moody 1999 Rain-Lit Darkroom Steel-Casement Window (animated rain streaks + iron bars + wet night courtyard)
    _mesh(
        plane_sm,
        (224.0, 0.0, 129.0),
        (1.06, 3.40, 1.0),
        "Darkroom_RainWindowGlass",
        "rain_window",
        rot=(0.0, 90.0, 0.0),
        folder="01_Darkroom",
        cast_shadow=False,
        collision=False,
    )
    # Recessed concrete sill + painted green steel perimeter frame + vertical mullions + transom + outer iron bars
    _box((212.0, 0.0, 79.0), (0.26, 3.42, 0.05), "Win_Sill", "MI_Concrete_StructuralDamp")
    _box((215.0, 0.0, 178.0), (0.16, 3.40, 0.05), "Win_FrameTop", "window_steel")
    _box((215.0, -165.0, 129.0), (0.16, 0.05, 1.00), "Win_FrameL", "window_steel")
    _box((215.0, 165.0, 129.0), (0.16, 0.05, 1.00), "Win_FrameR", "window_steel")
    _box((216.0, 0.0, 146.0), (0.06, 3.30, 0.032), "Win_Transom", "window_steel")
    for my in (-110.0, -55.0, 55.0, 110.0):
        _box((216.0, my, 129.0), (0.05, 0.032, 0.98), f"Win_Mullion_{int(my)}", "window_steel")
    for by in range(-148, 152, 22):
        _box((220.0, float(by), 129.0), (0.018, 0.018, 0.98), f"Win_Bar_{by}", "MI_Metal_RustedIron", cast_shadow=False, collision=False)

    # Subtle cold midnight rainlight spill through the window
    win_light = ctx.spawn_actor(
        unreal.SpotLight,
        (206.0, -78.0, 148.0),
        unreal.Rotator(roll=0.0, pitch=-18.0, yaw=172.0),
        label="Darkroom_RainWindowSpill",
        folder="05_Lights",
    )
    if win_light is not None:
        lc = ctx.safe_get_prop(win_light, "spot_light_component") or ctx.safe_get_prop(win_light, "light_component")
        if lc is not None:
            ctx.safe_set_prop(lc, "intensity_units", unreal.LightUnits.CANDELAS)
            ctx.safe_set_prop(lc, "intensity", 34.0)
            ctx.safe_set_prop(lc, "light_color", ctx.make_rgb_color(r=102, g=154, b=182, a=255))
            ctx.safe_set_prop(lc, "inner_cone_angle", 42.0)
            ctx.safe_set_prop(lc, "outer_cone_angle", 76.0)
            ctx.safe_set_prop(lc, "attenuation_radius", 480.0)
            ctx.safe_set_prop(lc, "cast_shadows", False)
            ctx.safe_set_prop(lc, "volumetric_scattering_intensity", 0.16)

    # 3) 1999 Aged Wooden Archive Desk (Z_top = 74.5 cm)
    _box((56.0, 0.0, 72.0), (1.42, 2.24, 0.05), "Desk_Top", "MI_Wood_AgedDoor")
    _box((56.0, 0.0, 66.0), (1.30, 2.12, 0.08), "Desk_Apron", "MI_Wood_AgedDoor")
    _box((56.0, -98.0, 35.0), (1.26, 0.06, 0.70), "Desk_LegL", "MI_Wood_AgedDoor")
    _box((56.0, 98.0, 35.0), (1.26, 0.06, 0.70), "Desk_LegR", "MI_Wood_AgedDoor")
    _box((116.0, 0.0, 36.0), (0.04, 1.92, 0.66), "Desk_BackPanel", "MI_Wood_AgedDoor")

    # 4) Centerpiece 3D CRT TV + VCR Deck (live static snow -> corridor playback + pulsing LED + slot!)
    crt_bp = td_bps.get("crt")
    if crt_bp is not None:
        ctx.spawn_actor(crt_bp.generated_class(), (96.0, 0.0, 74.5), label="TapeDesk_CRT_VCR", folder="01_Darkroom")
        spawned += 1

    # 5) 8 Real-Time Animated 3D VHS Cassettes (exact Act IV layout; zero-clipping insert math!)
    tape_bp = td_bps.get("tape")
    if tape_bp is not None:
        for i, (code, _t, _s) in enumerate(TAPE_TITLES):
            tx, ty, tz = film.TAPE_POSITIONS[i]
            a = ctx.spawn_actor(tape_bp.generated_class(), (tx, ty, tz), label=f"VHS_{code}", folder="02_Tapes")
            if a is None:
                continue
            ctx.safe_set_prop(a, "tags", ["TapeDeskTape", f"TapeIdx{i}"])
            ctx.safe_set_prop(a, "TapeIndex", int(i))
            ctx.safe_set_prop(a, "BaseX", float(tx))
            ctx.safe_set_prop(a, "BaseY", float(ty))
            ctx.safe_set_prop(a, "BaseZ", float(tz))
            lbl_mat = mats.get(f"label_{code}")
            if lbl_mat is not None:
                try:
                    for c in list(a.get_components_by_class(unreal.StaticMeshComponent) or []):
                        if str(c.get_name()).startswith("TapeLabel"):
                            c.set_material(0, lbl_mat)
                except Exception as exc:
                    ctx.log_warn(f"Could not assign label material for tape {code}: {exc}")
            spawned += 1

    # 6) Warm Tungsten Gooseneck Lamp + Drifting Dust Motes (left side of desk, [L] toggles!)
    lamp_bp = td_bps.get("lamp")
    if lamp_bp is not None:
        ctx.spawn_actor(lamp_bp.generated_class(), (64.0, -76.0, 74.5), label="DeskLamp", folder="03_Lamp")
        spawned += 1

    # 7) Iconic Archival Desk Props: Right Cleared Archive Tray + Brass Plaque + Thermos + Notices + Pencil
    _box((39.0, 80.0, 75.3), (0.52, 0.34, 0.016), "Tray_Bottom", "felt_green", folder="04_Props")
    _box((13.5, 80.0, 76.6), (0.03, 0.38, 0.042), "Tray_RimFront", "MI_Wood_AgedDoor", folder="04_Props")
    _box((64.5, 80.0, 76.6), (0.03, 0.38, 0.042), "Tray_RimBack", "MI_Wood_AgedDoor", folder="04_Props")
    _box((39.0, 62.5, 76.6), (0.54, 0.03, 0.042), "Tray_RimL", "MI_Wood_AgedDoor", folder="04_Props")
    _box((39.0, 97.5, 76.6), (0.54, 0.03, 0.042), "Tray_RimR", "MI_Wood_AgedDoor", folder="04_Props")
    _mesh(
        plane_sm,
        (21.5, 80.0, 76.2),
        (0.28, 0.085, 1.0),
        "Tray_BrassPlaque",
        "tray_plaque",
        rot=(0.0, 0.0, 90.0),
        folder="04_Props",
        cast_shadow=False,
        collision=False,
    )
    # Yellow wooden pencil resting on left foreground
    _mesh(
        cyl_sm,
        (16.0, -76.0, 75.0),
        (0.009, 0.009, 0.19),
        "Prop_Pencil",
        "pencil_yellow",
        rot=(82.0, 0.0, -14.0),
        folder="04_Props",
        cast_shadow=True,
        collision=False,
    )

    thermos = ctx.asset_load("/Game/Meshes/Props/SM_Prop_VintageThermos")
    notices = ctx.asset_load("/Game/Meshes/Props/SM_Prop_ScatteredNotices")
    for sm, loc, yaw, lbl in (
        (thermos, (94.0, 72.0, 74.5), 28.0, "Prop_Thermos"),
        (notices, (84.0, -48.0, 74.6), -14.0, "Prop_Notices"),
    ):
        if sm is None:
            continue
        a = ctx.spawn_actor(unreal.StaticMeshActor, loc, unreal.Rotator(roll=0.0, pitch=0.0, yaw=yaw), label=lbl, folder="04_Props")
        if a is not None:
            smc = ctx.safe_get_prop(a, "static_mesh_component")
            if smc is not None:
                ctx.safe_set_prop(smc, "static_mesh", sm)
                ctx.safe_set_prop(smc, "collision_enabled", unreal.CollisionEnabled.NO_COLLISION)
                bounds_origin, bounds_extent = a.get_actor_bounds(False)
                bottom = bounds_origin.z - bounds_extent.z
                a.set_actor_location(unreal.Vector(loc[0], loc[1], loc[2] + 74.5 - bottom), False, False)
            spawned += 1

    # 8) Dim cool ambient fill so room remains atmospheric even when desk lamp is toggled off
    fill = ctx.spawn_actor(unreal.PointLight, (70.0, 22.0, 152.0), label="Darkroom_Fill", folder="05_Lights")
    if fill is not None:
        lc = ctx.safe_get_prop(fill, "point_light_component") or ctx.safe_get_prop(fill, "light_component")
        if lc is not None:
            ctx.safe_set_prop(lc, "intensity_units", unreal.LightUnits.CANDELAS)
            ctx.safe_set_prop(lc, "intensity", 24.0)
            ctx.safe_set_prop(lc, "light_color", ctx.make_rgb_color(r=88, g=140, b=150, a=255))
            ctx.safe_set_prop(lc, "attenuation_radius", 850.0)
            ctx.safe_set_prop(lc, "cast_shadows", False)
            ctx.safe_set_prop(lc, "source_radius", 14.0)
            ctx.safe_set_prop(lc, "volumetric_scattering_intensity", 0.08)

    fog = ctx.spawn_actor(unreal.ExponentialHeightFog, (0.0, 0.0, 0.0), label="Darkroom_SoftFog", folder="05_Lights")
    if fog is not None:
        fog_comp = ctx.safe_get_prop(fog, "component")
        if fog_comp is not None:
            ctx.safe_set_prop(fog_comp, "fog_density", 0.011)
            ctx.safe_set_prop(fog_comp, "fog_height_falloff", 0.22)
            ctx.safe_set_prop(fog_comp, "start_distance", 32.0)
            for fog_field in ("volumetric_fog", "enable_volumetric_fog"):
                if (ctx.safe_set_prop(fog_comp, fog_field, True)
                        and ctx.safe_get_prop(fog_comp, fog_field) is True):
                    ctx.log_info(f"TapeDesk volumetric fog verified: {fog_field}=True")
                    break
            ctx.safe_set_prop(fog_comp, "volumetric_fog_scattering_distribution", 0.38)
            ctx.safe_set_prop(fog_comp, "volumetric_fog_extinction_scale", 0.45)

    # 9) PostProcessVolume (EV100=3.8 ACES grade + optional F2 Retro540p)
    ppv = ctx.spawn_actor(unreal.PostProcessVolume, (0.0, 0.0, 100.0), label="PPV_Retro540p", folder="05_Lights")
    if ppv is not None:
        ctx.safe_set_prop(ppv, "unbound", True)
        settings = ctx.safe_get_prop(ppv, "settings")
        if settings is not None:
            for prop, value in (
                ("override_auto_exposure_method", True), ("auto_exposure_method", unreal.AutoExposureMethod.AEM_HISTOGRAM),
                ("override_auto_exposure_min_brightness", True), ("auto_exposure_min_brightness", 3.8),
                ("override_auto_exposure_max_brightness", True), ("auto_exposure_max_brightness", 3.8),
                ("override_auto_exposure_bias", True), ("auto_exposure_bias", 0.0),
                ("override_vignette_intensity", True), ("vignette_intensity", 0.42),
                ("override_bloom_intensity", True), ("bloom_intensity", 0.16),
                ("override_motion_blur_amount", True), ("motion_blur_amount", 0.0),
                ("override_film_slope", True), ("film_slope", 0.88),
                ("override_film_toe", True), ("film_toe", 0.55),
                ("override_film_shoulder", True), ("film_shoulder", 0.26),
            ):
                ctx.safe_set_prop(settings, prop, value)
            ctx.safe_set_prop(ppv, "settings", settings)
        if retro_mat is not None:
            try:
                import build_1f_mechanics as B1F

                B1F.attach_retro540p_to_ppv(ctx, ppv, retro_mat)
            except Exception as exc:
                ctx.log_warn(f"Retro540p attach skipped: {exc}")

    # 10) Living Seated CineCamera (driven by PC_TapeDesk breathing sway, mouse parallax & CRT push-in)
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
    ctx.log_info(f"Saved real-time living 3D darkroom Tape Desk level {TAPE_MAP_PATH} ({spawned} actors).")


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

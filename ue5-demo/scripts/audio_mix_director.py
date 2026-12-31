#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
《幸福里 404：夜间抄表守则》UE 5.9 Spatial Audio, SoundClass, SoundMix & Attenuation Director
=============================================================================================
Sole authoritative audio routing & mastering-import helper for UE 5.9.

Owned by @audio-narrative. Zero hand-synthesized audio — strictly imports real Flow Music /
CC0 audio files from `ue5-demo/SourceAudio/` via non-generative ffmpeg PCM16 transcode into
`ue5-demo/Saved/Audio_Mastered/` (mtime-checked), then builds and wires:

  /Game/Audio/Mix/
    SoundClasses:
      SC_Master
        ├── SC_BGM       (Title BGM & cinematic music beds)
        ├── SC_Ambience  (Corridor room tone, rain, damp drips, fluorescent hum, transition bed)
        ├── SC_SFX       (Doors, footsteps, switches, keys, batteries, knocks, paper, VCR)
        ├── SC_UI        (Menu click/confirm, camera shutter, low-battery chime; bIsUISound=True)
        └── SC_Horror    (Heartbeat, Lin Suqiu whisper/sniff, wardrobe breath, opera, stingers)

    SoundMixes:
      SM_UserVolume      (Runtime MasterVolume scaling via SetSoundMixClassOverride + PushSoundMixModifier)
      SM_WardrobeMuffle  (EQ low-pass muffle + ambient/SFX ducking while keeping SC_Horror crisp)
      SM_PauseDuck       (Ducks world ambience/SFX/horror when paused; keeps SC_UI at 1.0)

    SoundAttenuation (all spatial presets enable wall occlusion):
      ATT_Point_Tight    (inner=95cm, falloff=560cm, occlusion LPF=1600Hz / vol=0.42)
      ATT_Prop_Medium    (inner=135cm, falloff=1150cm, occlusion LPF=1400Hz / vol=0.38)
      ATT_Ghost_Spatial  (inner=120cm, falloff=1050cm, occlusion LPF=1500Hz / vol=0.48)
      ATT_Window_Rain    (inner=260cm, falloff=1750cm, air-absorption LPF, mild occlusion)

    SoundConcurrency:
      CONC_Hum_Limit      (max=2, STOP_QUIETEST, scale=0.82 — stops fluorescent hum stacking)
      CONC_Footstep_Limit (max=2, STOP_OLDEST)
      CONC_UI_Limit       (max=2, STOP_OLDEST)
      CONC_Impact_Limit   (max=3, STOP_QUIETEST, scale=0.88)

Usage from build pipeline (build_pt_demo.py / build_1f_original_level.py / build_6f_prologue_level.py
/ build_tape_desk.py / build_transition.py):
    import audio_mix_director
    mix_assets = audio_mix_director.run_audio_mix_pass(ctx, imported)
"""
from __future__ import annotations

import shutil
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

try:
    import unreal  # type: ignore
except ImportError:
    unreal = None  # type: ignore

# ---------------------------------------------------------------------------
# Frozen UE5 Content Asset Path Constants (shared contract across swarm)
# ---------------------------------------------------------------------------
AUDIO_DIR = "/Game/Audio"
MIX_DIR = "/Game/Audio/Mix"

SC_MASTER_PATH = f"{MIX_DIR}/SC_Master"
SC_BGM_PATH = f"{MIX_DIR}/SC_BGM"
SC_AMBIENCE_PATH = f"{MIX_DIR}/SC_Ambience"
SC_SFX_PATH = f"{MIX_DIR}/SC_SFX"
SC_UI_PATH = f"{MIX_DIR}/SC_UI"
SC_HORROR_PATH = f"{MIX_DIR}/SC_Horror"

SM_USER_VOLUME_PATH = f"{MIX_DIR}/SM_UserVolume"
SM_WARDROBE_MUFFLE_PATH = f"{MIX_DIR}/SM_WardrobeMuffle"
SM_PAUSE_DUCK_PATH = f"{MIX_DIR}/SM_PauseDuck"

ATT_POINT_TIGHT_PATH = f"{MIX_DIR}/ATT_Point_Tight"
ATT_PROP_MEDIUM_PATH = f"{MIX_DIR}/ATT_Prop_Medium"
ATT_GHOST_SPATIAL_PATH = f"{MIX_DIR}/ATT_Ghost_Spatial"
ATT_WINDOW_RAIN_PATH = f"{MIX_DIR}/ATT_Window_Rain"

CONC_HUM_PATH = f"{MIX_DIR}/CONC_Hum_Limit"
CONC_FOOTSTEP_PATH = f"{MIX_DIR}/CONC_Footstep_Limit"
CONC_UI_PATH = f"{MIX_DIR}/CONC_UI_Limit"
CONC_IMPACT_PATH = f"{MIX_DIR}/CONC_Impact_Limit"
CONC_DOOR_PROP_PATH = f"{MIX_DIR}/CONC_DoorProp_Limit"
CONC_HORROR_VOICE_PATH = f"{MIX_DIR}/CONC_HorrorVoice_Limit"
CONC_AMBIENT_SPATIAL_PATH = f"{MIX_DIR}/CONC_AmbientSpatial_Limit"

# Any SoundWave longer than this threshold defaults to Stream Caching (LOAD_ON_DEMAND / PRIME_ON_LOAD)
# so LoadMap never blocks decoding or pinning 50+ MB of uncompressed ambience/BGM PCM into RAM.
LONG_STREAM_DURATION_SEC = 6.0

# Explicit UE 5.9 Stream Caching & Virtualization policy per SoundWave:
#   aud_id -> (SoundWaveLoadingBehavior enum name, VirtualizationMode enum name)
# - Long (>6s) BGM & level-exclusive/situational beds (~57.6 MB raw PCM total):
#     LOAD_ON_DEMAND (zero LoadMap RAM/IO cost until played) or PRIME_ON_LOAD (active level beds, evictable).
# - Spatialized loops use RESTART so out-of-range sources free audio voices completely and resume cleanly on approach.
# - 2D continuous musical/tension beds use PLAY_WHEN_SILENT so duck/pause never resets musical phase.
# - Short high-frequency SFX/UI/footsteps (<3s, ~3.1 MB total) stay RETAIN_ON_LOAD for zero-latency trigger.
AUDIO_STREAMING_POLICY: Dict[str, Tuple[str, str]] = {
    # Long (>6s) BGM & Ambience / Horror beds (57.58 MB total -> streamed, NOT retained!)
    "SFX_Title_BGM_404":        ("LOAD_ON_DEMAND", "PLAY_WHEN_SILENT"),
    "AMB_6F_Mourning_Loop":     ("LOAD_ON_DEMAND", "RESTART"),
    "AMB_Opera_Radio_Loop":     ("LOAD_ON_DEMAND", "PLAY_WHEN_SILENT"),
    "AMB_4F_Ritual_Loop":       ("LOAD_ON_DEMAND", "RESTART"),
    "AMB_6F_404Radio_Mono":     ("LOAD_ON_DEMAND", "RESTART"),
    "AMB_DampCorridor_Loop":    ("LOAD_ON_DEMAND", "RESTART"),
    "AMB_RainCourtyard_Loop":   ("PRIME_ON_LOAD",  "RESTART"),
    "AMB_1F_DutyTenement_Loop": ("PRIME_ON_LOAD",  "RESTART"),
    "AMB_RainCourtyard_Mono":   ("PRIME_ON_LOAD",  "RESTART"),
    # Medium / situational loops & loading bed (1.3s - 5.7s)
    "AMB_FluorescentHum_Loop":  ("PRIME_ON_LOAD",  "RESTART"),
    "SFX_Wardrobe_Breath":      ("LOAD_ON_DEMAND", "PLAY_WHEN_SILENT"),
    "SFX_Transition_Bed":       ("LOAD_ON_DEMAND", "DISABLED"),
    "SFX_Ghost_Whisper":        ("PRIME_ON_LOAD",  "RESTART"),
    # Tiny instant-response tension loop (0.92s, 80 KB)
    "SFX_Heartbeat":            ("RETAIN_ON_LOAD", "PLAY_WHEN_SILENT"),
}

# SoundClass-level default loading behavior (fallback for any SoundWave left INHERITED)
SOUND_CLASS_LOADING_BEHAVIOR: Dict[str, str] = {
    "SC_Master":   "INHERITED",
    "SC_BGM":      "LOAD_ON_DEMAND",
    "SC_Ambience": "PRIME_ON_LOAD",
    "SC_Horror":   "PRIME_ON_LOAD",
    "SC_SFX":      "RETAIN_ON_LOAD",
    "SC_UI":       "RETAIN_ON_LOAD",
}

# ---------------------------------------------------------------------------
# Master Audio Catalog:
#   (asset_name, source_rel_under_SourceAudio, channels, looping, sound_class_key, att_key, conc_key)
#
# Channel rule for UE 5.9:
#   - 1ch MONO for every 3D spatialized sound (bucket drip, window rain spatial, 6F 404 radio,
#     fluorescent buzz, doors, knocks, ghost whisper/sniff, impacts) so true HRTF/3D panning works!
#   - 2ch STEREO only for non-spatialized 2D beds (Title BGM, Room Tone, Menu Rain, Transition Bed).
# ---------------------------------------------------------------------------
MASTER_AUDIO_SPECS: List[Tuple[str, str, int, bool, str, Optional[str], Optional[str]]] = [
    # --- Music / BGM (2D Stereo) ---
    ("SFX_Title_BGM_404", "title_bgm_404.mp3", 2, True, "SC_BGM", None, None),

    # --- Ambience Beds & Spatialized Loops ---
    ("AMB_1F_DutyTenement_Loop", "f1_duty_tenement_loop.ogg", 2, True, "SC_Ambience", None, None),
    ("AMB_6F_Mourning_Loop", "f5_mourning_hall_loop.ogg", 2, True, "SC_Ambience", None, None),
    ("AMB_4F_Ritual_Loop", "f4_paper_ritual_loop.ogg", 2, True, "SC_Ambience", None, None),
    ("AMB_RainCourtyard_Loop", "f3_courtyard_rain_loop.ogg", 2, True, "SC_Ambience", None, None),
    ("AMB_RainCourtyard_Mono", "f3_courtyard_rain_loop.ogg", 1, True, "SC_Ambience", "ATT_Window_Rain", "CONC_AmbientSpatial_Limit"),
    ("AMB_DampCorridor_Loop", "f2_damp_bath_loop.ogg", 1, True, "SC_Ambience", "ATT_Point_Tight", "CONC_AmbientSpatial_Limit"),
    ("AMB_FluorescentHum_Loop", "sfx/corridor_hum_loop.ogg", 1, True, "SC_Ambience", "ATT_Point_Tight", "CONC_Hum_Limit"),
    ("AMB_Opera_Radio_Loop", "f6_404_radio_opera_loop.ogg", 2, True, "SC_Horror", None, "CONC_HorrorVoice_Limit"),
    ("AMB_6F_404Radio_Mono", "f6_404_radio_opera_loop.ogg", 1, True, "SC_Horror", "ATT_Prop_Medium", "CONC_HorrorVoice_Limit"),
    ("SFX_Transition_Bed", "sfx/door_transition_bed.ogg", 2, False, "SC_Ambience", None, None),

    # --- UI & Player Tool Feedback ---
    ("SFX_Flashlight_Click", "sfx/flashlight_click.ogg", 1, False, "SC_UI", None, "CONC_UI_Limit"),
    ("SFX_Camera_Shutter", "sfx/camera_shutter.ogg", 1, False, "SC_UI", None, "CONC_UI_Limit"),
    ("SFX_Sign_Check", "sfx/sign_check.ogg", 1, False, "SC_UI", None, "CONC_UI_Limit"),
    ("SFX_RedPen_Scratch", "sfx/red_pen_scratch.ogg", 1, False, "SC_UI", None, "CONC_UI_Limit"),
    ("SFX_Paper_Flip", "sfx/paper_flip.ogg", 1, False, "SC_UI", None, "CONC_UI_Limit"),
    ("SFX_LowBattery_Warn", "sfx/low_battery_warn.ogg", 1, False, "SC_UI", None, "CONC_UI_Limit"),
    ("SFX_Battery_Depleted", "sfx/battery_depleted.ogg", 1, False, "SC_UI", None, "CONC_UI_Limit"),
    ("SFX_Rule_Violation", "sfx/rule_violation_buzz.ogg", 1, False, "SC_UI", None, "CONC_UI_Limit"),
    ("SFX_Walkie_Squelch", "sfx/walkie_squelch.ogg", 1, False, "SC_SFX", None, "CONC_UI_Limit"),

    # --- Footsteps & Movement ---
    ("SFX_Footstep_Concrete", "sfx/footstep_concrete.ogg", 1, False, "SC_SFX", None, "CONC_Footstep_Limit"),
    ("SFX_Footstep_Damp", "sfx/footstep_damp.ogg", 1, False, "SC_SFX", None, "CONC_Footstep_Limit"),
    ("SFX_Footstep_Creak", "sfx/footstep_creak.ogg", 1, False, "SC_SFX", None, "CONC_Footstep_Limit"),
    ("SFX_Footstep_Stomp", "sfx/stomp_heavy.ogg", 1, False, "SC_SFX", None, "CONC_Footstep_Limit"),
    ("SFX_Stair_Ascend", "sfx/stair_ascend.ogg", 1, False, "SC_SFX", None, "CONC_Footstep_Limit"),

    # --- Doors, Keys, Batteries, Switches & Spatial Props ---
    ("SFX_Door_Creak", "sfx/door_creak.ogg", 1, False, "SC_SFX", "ATT_Prop_Medium", "CONC_DoorProp_Limit"),
    ("SFX_Door_Latch", "sfx/door_latch_clunk.ogg", 1, False, "SC_SFX", "ATT_Prop_Medium", "CONC_DoorProp_Limit"),
    ("SFX_FireDoor_Hinge", "sfx/fire_door_hinge.ogg", 1, False, "SC_SFX", "ATT_Prop_Medium", "CONC_DoorProp_Limit"),
    ("SFX_Door_LockedIron", "sfx/locked_iron_rattle.ogg", 1, False, "SC_SFX", "ATT_Prop_Medium", "CONC_DoorProp_Limit"),
    ("SFX_Door_LockedWood", "sfx/locked_wood_rattle.ogg", 1, False, "SC_SFX", "ATT_Prop_Medium", "CONC_DoorProp_Limit"),
    ("SFX_Unlock_Padlock", "sfx/unlock_padlock.ogg", 1, False, "SC_SFX", "ATT_Prop_Medium", "CONC_DoorProp_Limit"),
    ("SFX_Key_Pickup", "sfx/key_pickup.ogg", 1, False, "SC_SFX", None, "CONC_DoorProp_Limit"),
    ("SFX_Battery_Pickup", "sfx/battery_pickup.ogg", 1, False, "SC_SFX", None, "CONC_DoorProp_Limit"),
    ("SFX_Wardrobe_Toggle", "sfx/wardrobe_toggle.ogg", 1, False, "SC_SFX", "ATT_Prop_Medium", "CONC_DoorProp_Limit"),
    ("SFX_Breaker_Throw", "sfx/breaker_throw.ogg", 1, False, "SC_SFX", "ATT_Prop_Medium", "CONC_Impact_Limit"),
    ("SFX_Meter_ArcJolt", "sfx/meter_arc_jolt.ogg", 1, False, "SC_SFX", "ATT_Point_Tight", "CONC_Impact_Limit"),
    ("SFX_Fluorescent_Starter", "sfx/fluorescent_starter.ogg", 1, False, "SC_SFX", "ATT_Point_Tight", "CONC_Hum_Limit"),

    # --- Knock Doors & Behind-Door Reactions (Mono + ATT_Prop_Medium wall occlusion) ---
    ("SFX_Knock_Wood", "sfx/knock_wood.ogg", 1, False, "SC_SFX", "ATT_Prop_Medium", "CONC_DoorProp_Limit"),
    ("SFX_Cough_BehindDoor", "sfx/cough_behind_door.ogg", 1, False, "SC_Horror", "ATT_Prop_Medium", "CONC_DoorProp_Limit"),
    ("SFX_Door_Thud", "sfx/door_thud_behind.ogg", 1, False, "SC_Horror", "ATT_Prop_Medium", "CONC_Impact_Limit"),
    ("SFX_Scratch_Door", "sfx/scratch_behind_door.ogg", 1, False, "SC_Horror", "ATT_Prop_Medium", "CONC_DoorProp_Limit"),
    ("SFX_Deadbolt_Click", "sfx/deadbolt_click.ogg", 1, False, "SC_SFX", "ATT_Prop_Medium", "CONC_DoorProp_Limit"),
    ("SFX_Radio_Cutoff", "sfx/radio_cutoff.ogg", 1, False, "SC_Horror", "ATT_Prop_Medium", "CONC_DoorProp_Limit"),

    # --- Horror Tension, Lin Suqiu & Wardrobe Breath ---
    ("SFX_Ghost_Whisper", "sfx/ghost_whisper.ogg", 1, True, "SC_Horror", "ATT_Ghost_Spatial", "CONC_HorrorVoice_Limit"),
    ("SFX_Wardrobe_Sniff", "sfx/wardrobe_sniff.ogg", 1, False, "SC_Horror", "ATT_Ghost_Spatial", "CONC_HorrorVoice_Limit"),
    ("SFX_Wardrobe_Breath", "sfx/wardrobe_breath.ogg", 1, True, "SC_Horror", None, "CONC_HorrorVoice_Limit"),
    ("SFX_Horror_SubImpact", "sfx/horror_sub_impact.ogg", 2, False, "SC_Horror", None, "CONC_Impact_Limit"),
    ("SFX_Opera_Shriek", "sfx/opera_shriek_stinger.ogg", 2, False, "SC_Horror", None, "CONC_Impact_Limit"),
    ("SFX_Cardiac_Flatline", "sfx/cardiac_flatline.ogg", 1, False, "SC_Horror", None, "CONC_Impact_Limit"),

    # --- Tape Desk VCR Props ---
    ("SFX_TD_VCR_Insert", "sfx/vcr_insert.ogg", 1, False, "SC_UI", None, "CONC_UI_Limit"),
    ("SFX_TD_VCR_Eject", "sfx/vcr_eject.ogg", 1, False, "SC_UI", None, "CONC_UI_Limit"),
    ("SFX_TD_VCR_Rewind", "sfx/vcr_rewind.ogg", 1, False, "SC_UI", None, "CONC_UI_Limit"),
    ("SFX_TD_Tape_Pick", "sfx/vcr_wrap_case.ogg", 1, False, "SC_UI", None, "CONC_UI_Limit"),
    ("SFX_TD_Lamp_Click", "sfx/flashlight_click.ogg", 1, False, "SC_UI", None, "CONC_UI_Limit"),
]

# Extra SoundWaves built externally (e.g. SFX_Heartbeat packaged from lub+dub)
EXTRA_ROUTING: Dict[str, Tuple[bool, str, Optional[str], Optional[str]]] = {
    "SFX_Heartbeat": (True, "SC_Horror", None, "CONC_HorrorVoice_Limit"),
}


# ---------------------------------------------------------------------------
# Internal Asset Creation Helpers (resilient across UE 5.4 - 5.9 Python API)
# ---------------------------------------------------------------------------
def _log(ctx: Any, msg: str) -> None:
    if ctx is not None and hasattr(ctx, "log_info"):
        ctx.log_info(f"[AudioMix] {msg}")
    elif unreal is not None:
        unreal.log(f"[AudioMix] {msg}")


def _warn(ctx: Any, msg: str) -> None:
    if ctx is not None and hasattr(ctx, "log_warn"):
        ctx.log_warn(f"[AudioMix] {msg}")
    elif unreal is not None:
        unreal.log_warning(f"[AudioMix] {msg}")


def _set_any(obj: Any, names: Sequence[str], val: Any) -> bool:
    for n in names:
        try:
            obj.set_editor_property(n, val)
            return True
        except Exception:
            continue
    return False


def _get_any(obj: Any, names: Sequence[str], default: Any = None) -> Any:
    for n in names:
        try:
            return obj.get_editor_property(n)
        except Exception:
            continue
    return default


def _load_or_create_asset(
    ctx: Any,
    asset_tools: Any,
    dest_dir: str,
    asset_name: str,
    asset_cls: Any,
    factory_cls: Any,
) -> Optional[Any]:
    path = f"{dest_dir}/{asset_name}"
    if ctx.asset_exists(path):
        existing = ctx.asset_load(path)
        if existing is not None:
            return existing
    if asset_cls is None or factory_cls is None:
        _warn(ctx, f"Unreal class/factory unavailable for {asset_name}.")
        return None
    try:
        fac = factory_cls()
        return asset_tools.create_asset(asset_name, dest_dir, asset_cls, fac)
    except Exception as exc:
        _warn(ctx, f"Failed creating {path}: {exc}")
        return None


def _enum_val(enum_cls: Any, candidates: Sequence[str]) -> Any:
    if enum_cls is None:
        return None
    for c in candidates:
        if hasattr(enum_cls, c):
            return getattr(enum_cls, c)
    return None


# ---------------------------------------------------------------------------
# 1. Mastered PCM16 WAV Transcode & UE5 Import (mtime-checked, non-generative)
# ---------------------------------------------------------------------------
def import_mastered_audio_library(ctx: Any, imported: Dict[str, Any]) -> Dict[str, Any]:
    """
    Transcode all mastered Flow Music / CC0 files from `ue5-demo/SourceAudio/` into
    48kHz PCM16 WAVs inside `Saved/Audio_Mastered/` (updating automatically whenever
    a source file's mtime is newer) and import into `/Game/Audio/`.
    Also rebuilds `SFX_Heartbeat` seamlessly from the mastered `heartbeat_lub` + `heartbeat_dub`.
    """
    audio_map = imported.setdefault("audio", {})
    src_root = ctx.PROJECT_DIR / "SourceAudio"
    out_dir = ctx.PROJECT_DIR / "Saved" / "Audio_Mastered"
    out_dir.mkdir(parents=True, exist_ok=True)
    ctx.ensure_dir(AUDIO_DIR)
    ffmpeg_exe = shutil.which("ffmpeg")

    imported_cnt = 0
    for aud_id, rel_src, channels, is_loop, _sc, _att, _conc in MASTER_AUDIO_SPECS:
        src_file = src_root / rel_src
        dst_wav = out_dir / f"{aud_id}.wav"
        if not src_file.is_file():
            existing = audio_map.get(aud_id) or ctx.asset_load(f"{AUDIO_DIR}/{aud_id}")
            if existing is not None:
                audio_map[aud_id] = existing
            else:
                _warn(ctx, f"SourceAudio missing for {aud_id}: {src_file}")
            continue

        needs_transcode = (
            (not dst_wav.is_file())
            or (dst_wav.stat().st_size < 1024)
            or (src_file.stat().st_mtime > dst_wav.stat().st_mtime + 0.5)
        )
        if needs_transcode and ffmpeg_exe:
            try:
                proc = subprocess.run(
                    [
                        ffmpeg_exe,
                        "-y",
                        "-i",
                        str(src_file),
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
                    timeout=45,
                )
                if proc.returncode != 0:
                    _warn(ctx, f"ffmpeg transcode warning ({aud_id}): {proc.stderr.strip()[:200]}")
            except Exception as exc:
                _warn(ctx, f"ffmpeg transcode exception ({aud_id}): {exc}")

        snd = None
        if dst_wav.is_file() and dst_wav.stat().st_size >= 1024:
            snd = ctx.run_import_task(dst_wav, AUDIO_DIR, aud_id)
        if snd is None:
            snd = audio_map.get(aud_id) or ctx.asset_load(f"{AUDIO_DIR}/{aud_id}")
        if snd is not None:
            ctx.safe_set_prop(snd, "looping", bool(is_loop))
            audio_map[aud_id] = snd
            imported_cnt += 1

    # Rebuild SFX_Heartbeat cleanly from mastered heartbeat_lub.ogg + heartbeat_dub.ogg
    lub_ogg = src_root / "sfx" / "heartbeat_lub.ogg"
    dub_ogg = src_root / "sfx" / "heartbeat_dub.ogg"
    hb_wav = out_dir / "SFX_Heartbeat.wav"
    if ffmpeg_exe and lub_ogg.is_file() and dub_ogg.is_file():
        newest_src = max(lub_ogg.stat().st_mtime, dub_ogg.stat().st_mtime)
        hb_needs = (
            (not hb_wav.is_file())
            or (hb_wav.stat().st_size < 4096)
            or (newest_src > hb_wav.stat().st_mtime + 0.5)
        )
        if hb_needs:
            try:
                cmd = [
                    ffmpeg_exe,
                    "-y",
                    "-i",
                    str(lub_ogg),
                    "-i",
                    str(dub_ogg),
                    "-filter_complex",
                    "[0:a]aformat=sample_rates=48000:channel_layouts=mono[a0];"
                    "[1:a]aformat=sample_rates=48000:channel_layouts=mono,adelay=220|220[a1];"
                    "[a0][a1]amix=inputs=2:duration=longest:normalize=0,"
                    "alimiter=limit=0.84:attack=2:release=40,apad=whole_dur=0.92[out]",
                    "-map",
                    "[out]",
                    "-t",
                    "0.92",
                    "-c:a",
                    "pcm_s16le",
                    "-ar",
                    "48000",
                    "-ac",
                    "1",
                    str(hb_wav),
                ]
                proc = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
                if proc.returncode != 0:
                    _warn(ctx, f"Heartbeat package warning: {proc.stderr.strip()[:200]}")
            except Exception as exc:
                _warn(ctx, f"Heartbeat package exception: {exc}")
    if hb_wav.is_file() and hb_wav.stat().st_size >= 1024:
        hb_snd = ctx.run_import_task(hb_wav, AUDIO_DIR, "SFX_Heartbeat")
        if hb_snd is not None:
            ctx.safe_set_prop(hb_snd, "looping", True)
            audio_map["SFX_Heartbeat"] = hb_snd

    _log(ctx, f"Imported/synced {imported_cnt}/{len(MASTER_AUDIO_SPECS)} mastered SoundWaves (+ SFX_Heartbeat) into {AUDIO_DIR}.")
    return audio_map


# ---------------------------------------------------------------------------
# 2. Build /Game/Audio/Mix/ SoundClasses, SoundMixes, Attenuation & Concurrency
# ---------------------------------------------------------------------------
def build_mix_hierarchy(ctx: Any) -> Dict[str, Any]:
    """Create and configure all SoundClass, SoundMix, SoundAttenuation, and SoundConcurrency assets."""
    ctx.ensure_dir(MIX_DIR)
    asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
    mix_out: Dict[str, Any] = {
        "classes": {},
        "mixes": {},
        "attenuations": {},
        "concurrencies": {},
    }

    # --- 2a) SoundClass Hierarchy ---
    sc_cls = getattr(unreal, "SoundClass", None)
    sc_fac = getattr(unreal, "SoundClassFactory", None)
    lb_enum = getattr(unreal, "SoundWaveLoadingBehavior", None)
    sc_specs = [
        ("SC_Master", 1.0, False),
        ("SC_BGM", 0.88, False),
        ("SC_Ambience", 0.92, False),
        ("SC_SFX", 1.0, False),
        ("SC_UI", 0.95, True),
        ("SC_Horror", 1.0, False),
    ]
    for sc_name, base_vol, is_ui in sc_specs:
        sc = _load_or_create_asset(ctx, asset_tools, MIX_DIR, sc_name, sc_cls, sc_fac)
        if sc is None:
            continue
        props = _get_any(sc, ("properties",))
        if props is not None:
            _set_any(props, ("volume",), float(base_vol))
            _set_any(props, ("pitch",), 1.0)
            _set_any(props, ("is_ui_sound", "b_is_ui_sound"), bool(is_ui))
            _set_any(props, ("apply_effects", "b_apply_effects"), True)
            sc_lb_name = SOUND_CLASS_LOADING_BEHAVIOR.get(sc_name)
            sc_lb_val = _enum_val(lb_enum, (sc_lb_name,)) if sc_lb_name else None
            if sc_lb_val is not None:
                _set_any(props, ("loading_behavior",), sc_lb_val)
            _set_any(sc, ("properties",), props)
        mix_out["classes"][sc_name] = sc

    sc_master = mix_out["classes"].get("SC_Master")
    if sc_master is not None:
        children = [
            mix_out["classes"][k]
            for k in ("SC_BGM", "SC_Ambience", "SC_SFX", "SC_UI", "SC_Horror")
            if mix_out["classes"].get(k) is not None
        ]
        _set_any(sc_master, ("child_classes",), children)
        for ch in children:
            _set_any(ch, ("parent_class",), sc_master)
            ctx.asset_save_loaded(ch, only_if_is_dirty=False)
        ctx.asset_save_loaded(sc_master, only_if_is_dirty=False)

    # --- 2b) SoundMixes ---
    sm_cls = getattr(unreal, "SoundMix", None)
    sm_fac = getattr(unreal, "SoundMixFactory", None)
    adj_cls = getattr(unreal, "SoundClassAdjuster", None)

    def _make_adjuster(sc_key: str, vol: float, pitch: float = 1.0, apply_children: bool = True) -> Optional[Any]:
        sc_obj = mix_out["classes"].get(sc_key)
        if sc_obj is None or adj_cls is None:
            return None
        adj = adj_cls()
        _set_any(adj, ("sound_class_object",), sc_obj)
        _set_any(adj, ("volume_adjuster",), float(vol))
        _set_any(adj, ("pitch_adjuster",), float(pitch))
        _set_any(adj, ("apply_to_children", "b_apply_to_children"), bool(apply_children))
        return adj

    # SM_UserVolume: persistent user master volume base (overridden at runtime via SetSoundMixClassOverride)
    sm_user = _load_or_create_asset(ctx, asset_tools, MIX_DIR, "SM_UserVolume", sm_cls, sm_fac)
    if sm_user is not None:
        _set_any(sm_user, ("initial_delay",), 0.0)
        _set_any(sm_user, ("fade_in_time",), 0.12)
        _set_any(sm_user, ("duration",), -1.0)
        _set_any(sm_user, ("fade_out_time",), 0.12)
        _set_any(sm_user, ("apply_eq", "b_apply_eq"), False)
        adj_m = _make_adjuster("SC_Master", 1.0, 1.0, True)
        if adj_m is not None:
            _set_any(sm_user, ("sound_class_effects",), [adj_m])
        ctx.asset_save_loaded(sm_user, only_if_is_dirty=False)
        mix_out["mixes"]["SM_UserVolume"] = sm_user

    # SM_WardrobeMuffle: claustrophobic wooden-closet muffle + EQ high-cut + intimate horror boost
    sm_ward = _load_or_create_asset(ctx, asset_tools, MIX_DIR, "SM_WardrobeMuffle", sm_cls, sm_fac)
    if sm_ward is not None:
        _set_any(sm_ward, ("initial_delay",), 0.0)
        _set_any(sm_ward, ("fade_in_time",), 0.35)
        _set_any(sm_ward, ("duration",), -1.0)
        _set_any(sm_ward, ("fade_out_time",), 0.45)
        _set_any(sm_ward, ("apply_eq", "b_apply_eq"), True)
        eq = _get_any(sm_ward, ("eq_settings",))
        if eq is not None:
            # Cut upper mids & highs so corridor ambience sounds muffled through solid wood louvers
            _set_any(eq, ("frequency_center0",), 220.0)
            _set_any(eq, ("gain0",), 1.15)
            _set_any(eq, ("bandwidth0",), 1.0)
            _set_any(eq, ("frequency_center1",), 900.0)
            _set_any(eq, ("gain1",), 0.62)
            _set_any(eq, ("bandwidth1",), 1.1)
            _set_any(eq, ("frequency_center2",), 2800.0)
            _set_any(eq, ("gain2",), 0.28)
            _set_any(eq, ("bandwidth2",), 1.2)
            _set_any(eq, ("frequency_center3",), 6500.0)
            _set_any(eq, ("gain3",), 0.16)
            _set_any(eq, ("bandwidth3",), 1.4)
            _set_any(sm_ward, ("eq_settings",), eq)
        adjs = [
            a
            for a in (
                _make_adjuster("SC_Ambience", 0.42, 0.98, False),
                _make_adjuster("SC_SFX", 0.56, 0.98, False),
                _make_adjuster("SC_Horror", 1.12, 1.0, False),
            )
            if a is not None
        ]
        if adjs:
            _set_any(sm_ward, ("sound_class_effects",), adjs)
        ctx.asset_save_loaded(sm_ward, only_if_is_dirty=False)
        mix_out["mixes"]["SM_WardrobeMuffle"] = sm_ward

    # SM_PauseDuck: gently ducks world beds while keeping UI feedback clear on Pause/Settings
    sm_pause = _load_or_create_asset(ctx, asset_tools, MIX_DIR, "SM_PauseDuck", sm_cls, sm_fac)
    if sm_pause is not None:
        _set_any(sm_pause, ("initial_delay",), 0.0)
        _set_any(sm_pause, ("fade_in_time",), 0.20)
        _set_any(sm_pause, ("duration",), -1.0)
        _set_any(sm_pause, ("fade_out_time",), 0.25)
        _set_any(sm_pause, ("apply_eq", "b_apply_eq"), False)
        adjs = [
            a
            for a in (
                _make_adjuster("SC_Ambience", 0.30, 1.0, False),
                _make_adjuster("SC_SFX", 0.25, 1.0, False),
                _make_adjuster("SC_Horror", 0.18, 1.0, False),
                _make_adjuster("SC_BGM", 0.58, 1.0, False),
                _make_adjuster("SC_UI", 1.0, 1.0, False),
            )
            if a is not None
        ]
        if adjs:
            _set_any(sm_pause, ("sound_class_effects",), adjs)
        ctx.asset_save_loaded(sm_pause, only_if_is_dirty=False)
        mix_out["mixes"]["SM_PauseDuck"] = sm_pause

    # --- 2c) SoundAttenuation Presets (3D Spatialization + Wall Occlusion + Distance LPF) ---
    att_cls = getattr(unreal, "SoundAttenuation", None)
    att_fac = getattr(unreal, "SoundAttenuationFactory", None)
    dist_alg_enum = getattr(unreal, "AttenuationDistanceModel", None)
    natural_alg = _enum_val(dist_alg_enum, ("NATURAL_SOUND", "LOGARITHMIC", "LINEAR"))

    att_specs = [
        # (name, inner_cm, falloff_cm, enable_occ, occ_lpf_hz, occ_vol, lpf_min_cm, lpf_max_cm, lpf_hi_hz, lpf_lo_hz)
        ("ATT_Point_Tight", 95.0, 560.0, True, 1600.0, 0.42, 160.0, 560.0, 18000.0, 2600.0),
        ("ATT_Prop_Medium", 135.0, 1150.0, True, 1400.0, 0.38, 220.0, 1150.0, 19000.0, 2200.0),
        ("ATT_Ghost_Spatial", 120.0, 1050.0, True, 1500.0, 0.48, 200.0, 1050.0, 18000.0, 2400.0),
        ("ATT_Window_Rain", 260.0, 1750.0, True, 2400.0, 0.72, 340.0, 1750.0, 18000.0, 1900.0),
    ]
    for (
        att_name,
        inner_r,
        falloff_r,
        occ_on,
        occ_lpf,
        occ_vol,
        lpf_r0,
        lpf_r1,
        lpf_f0,
        lpf_f1,
    ) in att_specs:
        att_asset = _load_or_create_asset(ctx, asset_tools, MIX_DIR, att_name, att_cls, att_fac)
        if att_asset is None:
            continue
        s = _get_any(att_asset, ("attenuation",))
        if s is not None:
            _set_any(s, ("attenuate", "b_attenuate"), True)
            _set_any(s, ("spatialize", "b_spatialize"), True)
            if natural_alg is not None:
                _set_any(s, ("distance_algorithm",), natural_alg)
            _set_any(s, ("attenuation_shape_extents",), unreal.Vector(float(inner_r), 0.0, 0.0))
            _set_any(s, ("falloff_distance",), float(falloff_r))
            # Natural air-absorption low-pass over distance
            _set_any(s, ("attenuate_with_lpf", "b_attenuate_with_lpf"), True)
            _set_any(s, ("lpf_radius_min",), float(lpf_r0))
            _set_any(s, ("lpf_radius_max",), float(lpf_r1))
            _set_any(s, ("lpf_frequency_at_min",), float(lpf_f0))
            _set_any(s, ("lpf_frequency_at_max",), float(lpf_f1))
            # Wall / door raycast occlusion (muffles sound behind concrete walls & closed doors!)
            _set_any(s, ("enable_occlusion", "b_enable_occlusion"), bool(occ_on))
            _set_any(s, ("occlusion_low_pass_filter_frequency",), float(occ_lpf))
            _set_any(s, ("occlusion_volume_attenuation",), float(occ_vol))
            _set_any(s, ("occlusion_interpolation_time",), 0.14)
            _set_any(att_asset, ("attenuation",), s)
        ctx.asset_save_loaded(att_asset, only_if_is_dirty=False)
        mix_out["attenuations"][att_name] = att_asset

    # --- 2d) SoundConcurrency Caps ---
    conc_cls = getattr(unreal, "SoundConcurrency", None)
    conc_fac = getattr(unreal, "SoundConcurrencyFactory", None)
    rule_enum = getattr(unreal, "MaxConcurrentResolutionRule", None)
    rule_quiet = _enum_val(rule_enum, ("STOP_QUIETEST", "PREVENT_NEW"))
    rule_oldest = _enum_val(rule_enum, ("STOP_OLDEST", "PREVENT_NEW"))

    conc_specs = [
        ("CONC_Hum_Limit", 2, rule_quiet, 0.82),
        ("CONC_Footstep_Limit", 2, rule_oldest, 0.92),
        ("CONC_UI_Limit", 2, rule_oldest, 0.90),
        ("CONC_Impact_Limit", 3, rule_quiet, 0.88),
        ("CONC_DoorProp_Limit", 3, rule_oldest, 0.90),
        ("CONC_HorrorVoice_Limit", 3, rule_quiet, 0.88),
        ("CONC_AmbientSpatial_Limit", 2, rule_quiet, 0.85),
    ]
    for c_name, max_cnt, res_rule, vol_scale in conc_specs:
        c_asset = _load_or_create_asset(ctx, asset_tools, MIX_DIR, c_name, conc_cls, conc_fac)
        if c_asset is None:
            continue
        cs = _get_any(c_asset, ("concurrency",))
        if cs is not None:
            _set_any(cs, ("max_count",), int(max_cnt))
            _set_any(cs, ("limit_to_owner", "b_limit_to_owner"), False)
            if res_rule is not None:
                _set_any(cs, ("resolution_rule",), res_rule)
            _set_any(cs, ("volume_scale",), float(vol_scale))
            _set_any(c_asset, ("concurrency",), cs)
        ctx.asset_save_loaded(c_asset, only_if_is_dirty=False)
        mix_out["concurrencies"][c_name] = c_asset

    _log(
        ctx,
        f"Built Mix assets in {MIX_DIR}: "
        f"{len(mix_out['classes'])} SoundClasses, {len(mix_out['mixes'])} SoundMixes, "
        f"{len(mix_out['attenuations'])} Attenuations, {len(mix_out['concurrencies'])} Concurrencies.",
    )
    return mix_out


def apply_wave_streaming_policy(
    ctx: Any,
    snd: Any,
    aud_id: str,
    is_loop: bool = False,
) -> Tuple[str, str]:
    """
    Configure UE 5.9 Stream Caching (`loading_behavior`) and voice `virtualization_mode`
    on a single SoundWave.
      - Long (>6s) ambience/BGM tracks stream via LOAD_ON_DEMAND or PRIME_ON_LOAD (zero
        full-file RAM retention on LoadMap).
      - Short high-frequency SFX/UI retain their first chunk (RETAIN_ON_LOAD) for instant playback.
    Returns `(loading_behavior_name, virtualization_mode_name)` actually selected.
    """
    if snd is None or unreal is None:
        return ("NONE", "NONE")

    lb_name, vm_name = AUDIO_STREAMING_POLICY.get(aud_id, ("", ""))
    if not lb_name:
        dur = 0.0
        try:
            dur = float(_get_any(snd, ("duration",), 0.0) or 0.0)
        except Exception:
            dur = 0.0
        if dur > LONG_STREAM_DURATION_SEC:
            lb_name = "LOAD_ON_DEMAND"
            vm_name = "RESTART" if is_loop else "DISABLED"
        else:
            lb_name = "RETAIN_ON_LOAD"
            vm_name = "RESTART" if is_loop else "DISABLED"

    lb_enum = getattr(unreal, "SoundWaveLoadingBehavior", None)
    vm_enum = getattr(unreal, "VirtualizationMode", None)
    lb_val = _enum_val(lb_enum, (lb_name,))
    vm_val = _enum_val(vm_enum, (vm_name,))
    if lb_val is not None:
        _set_any(snd, ("loading_behavior",), lb_val)
    if vm_val is not None:
        _set_any(snd, ("virtualization_mode",), vm_val)
    return lb_name, vm_name


# ---------------------------------------------------------------------------
# 3. Assign SoundClass, Attenuation, Concurrency & Streaming Policy to ALL SoundWaves
# ---------------------------------------------------------------------------
def apply_routing_to_sound_waves(
    ctx: Any,
    imported: Dict[str, Any],
    mix_assets: Dict[str, Any],
) -> int:
    audio_map = imported.get("audio", {})
    classes = mix_assets.get("classes", {})
    atts = mix_assets.get("attenuations", {})
    concs = mix_assets.get("concurrencies", {})

    routing_table: Dict[str, Tuple[bool, str, Optional[str], Optional[str]]] = {}
    for aud_id, _rel, _ch, is_loop, sc_key, att_key, conc_key in MASTER_AUDIO_SPECS:
        routing_table[aud_id] = (is_loop, sc_key, att_key, conc_key)
    routing_table.update(EXTRA_ROUTING)

    routed = 0
    lb_counts: Dict[str, int] = {"LOAD_ON_DEMAND": 0, "PRIME_ON_LOAD": 0, "RETAIN_ON_LOAD": 0}
    for aud_id, (is_loop, sc_key, att_key, conc_key) in routing_table.items():
        snd = audio_map.get(aud_id) or ctx.asset_load(f"{AUDIO_DIR}/{aud_id}")
        if snd is None:
            continue
        audio_map[aud_id] = snd
        ctx.safe_set_prop(snd, "looping", bool(is_loop))

        sc_obj = classes.get(sc_key)
        if sc_obj is not None:
            _set_any(snd, ("sound_class_object",), sc_obj)

        if att_key is not None and atts.get(att_key) is not None:
            _set_any(snd, ("attenuation_settings",), atts[att_key])

        if conc_key is not None and concs.get(conc_key) is not None:
            c_obj = concs[conc_key]
            if not _set_any(snd, ("concurrency_set",), {c_obj}):
                _set_any(snd, ("concurrency_set",), [c_obj])

        lb_used, _vm_used = apply_wave_streaming_policy(ctx, snd, aud_id, is_loop=bool(is_loop))
        if lb_used in lb_counts:
            lb_counts[lb_used] += 1

        ctx.asset_save_loaded(snd, only_if_is_dirty=False)
        routed += 1

    _log(
        ctx,
        f"Assigned SoundClass/Attenuation/Concurrency/Streaming to {routed} SoundWaves "
        f"(LOAD_ON_DEMAND={lb_counts['LOAD_ON_DEMAND']}, "
        f"PRIME_ON_LOAD={lb_counts['PRIME_ON_LOAD']}, "
        f"RETAIN_ON_LOAD={lb_counts['RETAIN_ON_LOAD']}).",
    )
    return routed


# ---------------------------------------------------------------------------
# 4. Main Build Pipeline Entry Point (both aliases exported cleanly)
# ---------------------------------------------------------------------------
def run_audio_mix_pass(ctx: Any, imported: Dict[str, Any]) -> Dict[str, Any]:
    """
    Full idempotent audio mastering + mix routing pass for UE 5.9 build pipeline.
    Safe to call in incremental, gameplay-only, and full builds.
    Populates `imported["audio"]` (all 50+ mastered SoundWaves) and `imported["audio_mix"]`.
    """
    import_mastered_audio_library(ctx, imported)
    mix_assets = build_mix_hierarchy(ctx)
    apply_routing_to_sound_waves(ctx, imported, mix_assets)
    imported["audio_mix"] = mix_assets
    return mix_assets


# Convenient alias
build_audio_mix_all = run_audio_mix_pass


# ---------------------------------------------------------------------------
# 5. Reusable Level Ambient Spawn Helpers (1F / 6F / TapeDesk / Loading / MainMenu)
# ---------------------------------------------------------------------------
def _spawn_ambient_cue(
    ctx: Any,
    audio_map: Dict[str, Any],
    mix_assets: Dict[str, Any],
    label: str,
    aud_id: str,
    loc: Tuple[float, float, float],
    vol: float,
    folder: str,
    spatial: bool = True,
    att_key: Optional[str] = None,
    loop: bool = True,
    is_ui: bool = False,
) -> Optional[Any]:
    snd = audio_map.get(aud_id) or ctx.asset_load(f"{AUDIO_DIR}/{aud_id}")
    if snd is None:
        return None
    ctx.safe_set_prop(snd, "looping", bool(loop))
    act = ctx.spawn_actor(unreal.AmbientSound, loc, label=label, folder=folder)
    if act is None:
        return None
    ac = ctx.safe_get_prop(act, "audio_component")
    if ac is not None:
        ac.set_sound(snd)
        ctx.safe_set_prop(ac, "volume_multiplier", float(vol))
        ctx.safe_set_prop(ac, "auto_activate", True)
        ctx.safe_set_prop(ac, "allow_spatialization", bool(spatial))
        if is_ui:
            ctx.safe_set_prop(ac, "is_ui_sound", True)
        if spatial and att_key:
            att = (mix_assets.get("attenuations") or {}).get(att_key) or ctx.asset_load(f"{MIX_DIR}/{att_key}")
            if att is not None:
                ctx.safe_set_prop(ac, "override_attenuation", False)
                _set_any(ac, ("attenuation_settings",), att)
    return act


def spawn_1f_ambient_audio(
    ctx: Any,
    imported: Dict[str, Any],
    primary_bucket_loc: Tuple[float, float, float],
) -> int:
    """Spawn balanced 1F spatial mono point cues + stereo tenement room-tone bed."""
    audio_map = (imported or {}).get("audio", {})
    mix_assets = (imported or {}).get("audio_mix", {})
    specs = [
        ("AMB_1F_WindowRain", "AMB_RainCourtyard_Mono", (0.0, -1480.0, 170.0), 0.78, True, "ATT_Window_Rain"),
        ("AMB_1F_MeterBox50HzHum", "AMB_FluorescentHum_Loop", (-320.0, 140.0, 154.0), 0.34, True, "ATT_Point_Tight"),
        ("AMB_1F_BucketWaterDrip", "AMB_DampCorridor_Loop", primary_bucket_loc, 0.62, True, "ATT_Point_Tight"),
        ("AMB_1F_TenementRoomTone", "AMB_1F_DutyTenement_Loop", (0.0, 0.0, 160.0), 0.46, False, None),
    ]
    cnt = 0
    for lbl, aid, loc, vol, spat, ak in specs:
        if _spawn_ambient_cue(ctx, audio_map, mix_assets, lbl, aid, loc, vol, "04_1F_Audio", spat, ak, loop=True):
            cnt += 1
    _log(ctx, f"Spawned {cnt} balanced 1F ambient audio cues (mono spatial + stereo room bed).")
    return cnt


def spawn_6f_ambient_audio(
    ctx: Any,
    imported: Dict[str, Any],
    primary_bucket_loc: Tuple[float, float, float],
    door_404_loc: Tuple[float, float, float] = (1115.0, 0.0, 125.0),
) -> int:
    """
    Spawn distinct 6F Prologue soundscape:
      - Eerie mourning-hall corridor room tone (replaces reused 1F duty tone!)
      - Spatial mono Peking-opera radio muffled behind the 404 iron door (wall occlusion ON!)
      - Spatial mono window rain, 404 meter hum, and leak bucket drip.
    """
    audio_map = (imported or {}).get("audio", {})
    mix_assets = (imported or {}).get("audio_mix", {})
    specs = [
        ("AMB_6F_WindowRain", "AMB_RainCourtyard_Mono", (-1280.0, -1460.0, 170.0), 0.76, True, "ATT_Window_Rain"),
        ("AMB_6F_404MeterHum", "AMB_FluorescentHum_Loop", (1410.0, 0.0, 154.0), 0.36, True, "ATT_Point_Tight"),
        ("AMB_6F_BucketDrip", "AMB_DampCorridor_Loop", primary_bucket_loc, 0.60, True, "ATT_Point_Tight"),
        ("AMB_6F_404RadioOpera", "AMB_6F_404Radio_Mono", door_404_loc, 0.44, True, "ATT_Prop_Medium"),
        ("AMB_6F_MourningRoomTone", "AMB_6F_Mourning_Loop", (0.0, 0.0, 160.0), 0.48, False, None),
    ]
    cnt = 0
    for lbl, aid, loc, vol, spat, ak in specs:
        if _spawn_ambient_cue(ctx, audio_map, mix_assets, lbl, aid, loc, vol, "04_6F_Audio", spat, ak, loop=True):
            cnt += 1
    _log(ctx, f"Spawned {cnt} distinct 6F Prologue ambient audio cues (Mourning bed + 404 radio).")
    return cnt


def spawn_tapedesk_ambient_audio(ctx: Any, imported: Dict[str, Any]) -> int:
    """Eliminate dead silence in L_TapeDesk with quiet darkroom tone, distant rain & soft VCR hum."""
    audio_map = (imported or {}).get("audio", {})
    mix_assets = (imported or {}).get("audio_mix", {})
    specs = [
        ("AMB_TD_DarkroomTone", "AMB_1F_DutyTenement_Loop", (60.0, 0.0, 140.0), 0.34, False, None),
        ("AMB_TD_DistantRain", "AMB_RainCourtyard_Loop", (200.0, -260.0, 160.0), 0.20, False, None),
        ("AMB_TD_VCRStandbyHum", "AMB_FluorescentHum_Loop", (96.0, 52.0, 82.0), 0.14, True, "ATT_Point_Tight"),
    ]
    cnt = 0
    for lbl, aid, loc, vol, spat, ak in specs:
        if _spawn_ambient_cue(ctx, audio_map, mix_assets, lbl, aid, loc, vol, "04_Audio", spat, ak, loop=True):
            cnt += 1
    _log(ctx, f"Spawned {cnt} Tape Desk darkroom ambient cues.")
    return cnt


def spawn_loading_ambient_audio(ctx: Any, imported: Dict[str, Any]) -> int:
    """Play soft 3s archival transition bed on L_Loading instead of jarring hard silence."""
    audio_map = (imported or {}).get("audio", {})
    mix_assets = (imported or {}).get("audio_mix", {})
    act = _spawn_ambient_cue(
        ctx,
        audio_map,
        mix_assets,
        "AMB_Loading_TransitionBed",
        "SFX_Transition_Bed",
        (0.0, 0.0, 0.0),
        0.52,
        "04_Audio",
        spatial=False,
        att_key=None,
        loop=False,
        is_ui=True,
    )
    return 1 if act is not None else 0


def silence_actor_audio_components(ctx: Any, actor: Any) -> int:
    """Mute & deactivate AudioComponents on a decorative actor (e.g. Menu_Light_Bay4Flicker in L_MainMenu)."""
    if actor is None or unreal is None:
        return 0
    muted = 0
    try:
        comps = list(actor.get_components_by_class(unreal.AudioComponent) or [])
        for ac in comps:
            ctx.safe_set_prop(ac, "auto_activate", False)
            ctx.safe_set_prop(ac, "volume_multiplier", 0.0)
            muted += 1
    except Exception:
        pass
    return muted


def configure_flicker_lamp_audio(ctx: Any, audio_comp: Any, mix_assets: Optional[Dict[str, Any]] = None) -> None:
    """Apply tight spatial attenuation + concurrency + lower base volume to BP_FlickerLamp.BallastBuzzAudio."""
    if audio_comp is None:
        return
    ctx.safe_set_prop(audio_comp, "volume_multiplier", 0.24)
    ctx.safe_set_prop(audio_comp, "auto_activate", True)
    ctx.safe_set_prop(audio_comp, "allow_spatialization", True)
    att = ((mix_assets or {}).get("attenuations") or {}).get("ATT_Point_Tight") or ctx.asset_load(ATT_POINT_TIGHT_PATH)
    if att is not None:
        ctx.safe_set_prop(audio_comp, "override_attenuation", False)
        _set_any(audio_comp, ("attenuation_settings",), att)
    else:
        ctx.safe_set_prop(audio_comp, "override_attenuation", True)
        ov = ctx.safe_get_prop(audio_comp, "attenuation_overrides")
        if ov is not None:
            ctx.safe_set_prop(ov, "spatialize", True)
            ctx.safe_set_prop(ov, "attenuation_shape_extents", unreal.Vector(95.0, 0.0, 0.0))
            ctx.safe_set_prop(ov, "falloff_distance", 560.0)
            ctx.safe_set_prop(audio_comp, "attenuation_overrides", ov)

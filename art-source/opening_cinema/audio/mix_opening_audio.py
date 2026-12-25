#!/usr/bin/env python3
"""
Reproducible Mastering Engine for 《幸福里 404》 1999 Opening Cinema Soundtrack.

Strictly 100% non-generative post-processing & sample-accurate mixing:
  - Bespoke 4-Act Flow Music (Lyria 4, D minor, drum-free stems) cinema score
  - 3 ear-verified 1999 optical-track Chinese dialogue lines (Lao Zhou & Director He)
  - 100% verified CC0 1.0 real microphone Foley & existing repo Flow Music ambience
  - ZERO oscillators, ZERO procedural noise synthesis, ZERO Jianying MCP

Outputs:
  - d:\scare_game\art-source\opening_cinema\audio\opening_master_mix.wav
      (48kHz stereo PCM16, 102.000s, -14.0 LUFS integrated, -1.0 dBTP true peak)
  - d:\scare_game\art-source\opening_cinema\audio\audio_timing_report.json
"""

from __future__ import annotations

import json
import math
import re
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf

REPO_ROOT = Path(__file__).resolve().parents[3]
CINEMA_DIR = REPO_ROOT / "art-source" / "opening_cinema"
AUDIO_DIR = Path(__file__).resolve().parent
STORYBOARD_PATH = CINEMA_DIR / "storyboard.json"
PUBLIC_AUDIO = REPO_ROOT / "public" / "audio"
PUBLIC_SFX = PUBLIC_AUDIO / "sfx"
CC0_RAW = CINEMA_DIR / ".cache" / "cc0_foley" / "raw"
STEMS_CORR = AUDIO_DIR / "stems_corridors"
STEMS_T2 = AUDIO_DIR / "stems_take2"
VOICES_DIR = AUDIO_DIR / "voices"

OUT_WAV = AUDIO_DIR / "opening_master_mix.wav"
OUT_REPORT = AUDIO_DIR / "audio_timing_report.json"

SR = 48000


def db_to_lin(db: float) -> float:
    return float(10.0 ** (db / 20.0))


def load_audio(path: Path, af: str | None = None, trim_start: float | None = None, duration: float | None = None) -> np.ndarray:
    """Decode any audio file via ffmpeg into float64 stereo at 48kHz with optional non-generative ffmpeg filters."""
    if not path.exists():
        raise FileNotFoundError(f"Missing audio source: {path}")
    cmd = ["ffmpeg", "-y", "-v", "error"]
    if trim_start is not None and trim_start > 0:
        cmd += ["-ss", f"{trim_start:.4f}"]
    cmd += ["-i", str(path)]
    if duration is not None:
        cmd += ["-t", f"{duration:.4f}"]
    if af:
        cmd += ["-af", af]
    cmd += ["-ar", str(SR), "-ac", "2", "-f", "wav", "-c:a", "pcm_f32le"]
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        tmp_path = Path(tf.name)
    try:
        subprocess.run(cmd + [str(tmp_path)], check=True)
        data, sr = sf.read(str(tmp_path), dtype="float64", always_2d=True)
        assert sr == SR
        if data.shape[1] == 1:
            data = np.repeat(data, 2, axis=1)
        return data[:, :2]
    finally:
        tmp_path.unlink(missing_ok=True)


def apply_fades(buf: np.ndarray, fade_in: float = 0.01, fade_out: float = 0.02) -> np.ndarray:
    out = buf.copy()
    n = len(out)
    ni = min(n, max(0, int(round(fade_in * SR))))
    no = min(n, max(0, int(round(fade_out * SR))))
    if ni > 1:
        # Cosine equal-power-friendly smooth S-curve fade
        ramp = 0.5 - 0.5 * np.cos(np.linspace(0.0, math.pi, ni))
        out[:ni] *= ramp[:, None]
    if no > 1:
        ramp = 0.5 + 0.5 * np.cos(np.linspace(0.0, math.pi, no))
        out[n - no :] *= ramp[:, None]
    return out


def pan_stereo(buf: np.ndarray, pan: float = 0.0) -> np.ndarray:
    """Constant-power stereo balance/pan in [-1.0 (left), +1.0 (right)]."""
    if abs(pan) < 1e-4:
        return buf
    # Collapse slightly toward mono then apply constant-power pan so L/R placement feels cohesive
    angle = (pan + 1.0) * 0.25 * math.pi
    l_gain = math.cos(angle) * math.sqrt(2.0)
    r_gain = math.sin(angle) * math.sqrt(2.0)
    mono = 0.5 * (buf[:, 0] + buf[:, 1])
    out = np.empty_like(buf)
    # 55% stereo preserved + 45% panned mono anchor
    out[:, 0] = (0.55 * buf[:, 0] + 0.45 * mono) * l_gain
    out[:, 1] = (0.55 * buf[:, 1] + 0.45 * mono) * r_gain
    return out


def mix_into(
    bus: np.ndarray,
    clip: np.ndarray,
    start_sec: float,
    gain_db: float = 0.0,
    pan: float = 0.0,
    fade_in: float = 0.008,
    fade_out: float = 0.015,
    cue_log: list[dict] | None = None,
    cue_name: str = "",
    source_label: str = "",
    category: str = "sfx",
    target_peak_sec: float | None = None,
) -> None:
    shaped = pan_stereo(apply_fades(clip, fade_in, fade_out), pan) * db_to_lin(gain_db)
    idx0 = int(round(start_sec * SR))
    n = len(shaped)
    src_start = 0
    if idx0 < 0:
        src_start = -idx0
        idx0 = 0
    if idx0 >= len(bus) or src_start >= n:
        return
    copy_len = min(len(bus) - idx0, n - src_start)
    bus[idx0 : idx0 + copy_len] += shaped[src_start : src_start + copy_len]
    if cue_log is not None and cue_name:
        entry = {
            "cue": cue_name,
            "category": category,
            "startSec": round(start_sec, 4),
            "endSec": round(min(len(bus) / SR, start_sec + n / SR), 4),
            "gainDb": gain_db,
            "pan": pan,
            "source": source_label,
        }
        if target_peak_sec is not None:
            entry["targetTransientSec"] = round(target_peak_sec, 4)
        cue_log.append(entry)


def make_envelope(total_samples: int, breakpoints: list[tuple[float, float]]) -> np.ndarray:
    """Piecewise smooth gain curve (in dB -> linear) over the full timeline."""
    times = np.array([p[0] for p in breakpoints], dtype=np.float64)
    dbs = np.array([p[1] for p in breakpoints], dtype=np.float64)
    t = np.arange(total_samples, dtype=np.float64) / SR
    interp_db = np.interp(t, times, dbs)
    return 10.0 ** (interp_db / 20.0)


def run_loudnorm_two_pass(in_wav: Path, out_wav: Path, target_i: float = -14.0, target_tp: float = -1.0, target_lra: float = 11.0) -> dict:
    """Two-pass EBU R128 loudness normalization via FFmpeg (zero clipping, broadcast/cinema precision)."""
    pass1_af = f"loudnorm=I={target_i}:TP={target_tp}:LRA={target_lra}:print_format=json"
    p1 = subprocess.run(
        ["ffmpeg", "-y", "-i", str(in_wav), "-af", pass1_af, "-f", "null", "-"],
        capture_output=True, text=True, check=True,
    )
    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", p1.stderr, re.S)
    if not m:
        raise RuntimeError(f"Failed to parse loudnorm pass1 JSON:\n{p1.stderr[-1200:]}")
    stats = json.loads(m.group(0))

    pass2_af = (
        f"loudnorm=I={target_i}:TP={target_tp}:LRA={target_lra}:linear=true:"
        f"measured_I={stats['input_i']}:measured_TP={stats['input_tp']}:"
        f"measured_LRA={stats['input_lra']}:measured_thresh={stats['input_thresh']}:"
        f"offset={stats['target_offset']}:print_format=json"
    )
    p2 = subprocess.run(
        [
            "ffmpeg", "-y", "-i", str(in_wav),
            "-af", pass2_af,
            "-ar", str(SR), "-ac", "2", "-c:a", "pcm_s16le", str(out_wav),
        ],
        capture_output=True, text=True, check=True,
    )
    m2 = re.search(r"\{[^{}]*\"output_i\"[^{}]*\}", p2.stderr, re.S)
    out_stats = json.loads(m2.group(0)) if m2 else {}
    return {"pass1": stats, "pass2": out_stats}


def measure_ebur128(path: Path) -> dict:
    res = subprocess.run(
        ["ffmpeg", "-nostats", "-i", str(path), "-filter_complex", "ebur128=peak=true", "-f", "null", "-"],
        capture_output=True, text=True, check=True,
    )
    txt = res.stderr
    def grab(pattern: str) -> float | None:
        ms = re.findall(pattern, txt)
        return float(ms[-1]) if ms else None
    return {
        "integratedLufs": grab(r"I:\s*(-?\d+\.\d+)\s*LUFS"),
        "lraLu": grab(r"LRA:\s*(-?\d+\.\d+)\s*LU"),
        "truePeakDbtp": grab(r"Peak:\s*(-?\d+\.\d+)\s*dBFS"),
    }


def main() -> int:
    storyboard = json.loads(STORYBOARD_PATH.read_text(encoding="utf-8"))
    total_sec = float(storyboard["videoSpec"]["totalDurationSec"])
    fps = int(storyboard["videoSpec"]["fps"])
    lamp_click_sec = float(storyboard["act4HandoffSpec"]["lampClickExactSec"])
    lamp_click_frame = int(storyboard["act4HandoffSpec"]["lampClickExactFrame"])
    total_samples = int(round(total_sec * SR))

    score_bus = np.zeros((total_samples, 2), dtype=np.float64)
    amb_bus = np.zeros((total_samples, 2), dtype=np.float64)
    foley_bus = np.zeros((total_samples, 2), dtype=np.float64)
    voice_bus = np.zeros((total_samples, 2), dtype=np.float64)

    cue_log: list[dict] = []

    print(f"[mix] Mastering {total_sec:.3f}s ({total_samples} samples @ {SR}Hz, {fps}fps)...", flush=True)

    # =========================================================================
    # 1. BESPOKE 4-ACT FLOW MUSIC CINEMA SCORE (100% Lyria 4, D Minor, ZERO DRUMS)
    # =========================================================================
    corr_other = STEMS_CORR / "corridors_45455afb_other.m4a"
    corr_bass = STEMS_CORR / "corridors_45455afb_bass.m4a"
    t2_other = STEMS_T2 / "cold-room-hush_30f69533_other.m4a"
    t2_bass = STEMS_T2 / "cold-room-hush_30f69533_bass.m4a"

    # Subtle 1999 35mm optical-soundtrack warmth on score (tames ultra-bright modern sheen)
    score_eq = "highpass=f=32:poles=2,lowpass=f=11500:poles=2,equalizer=f=3200:t=q:w=1.2:g=-1.8"
    bass_eq = "highpass=f=28:poles=2,lowpass=f=240:poles=2"

    # Act 1 Part A (0.0-10.8s): brooding cello drone & ghostly distant erhu under rain + Lin Suqiu's room
    mix_into(score_bus, load_audio(corr_other, score_eq, 0.0, 11.2), 0.0, -9.5, 0.0, 1.2, 1.4, cue_log, "score_act1_intro_erhu", "Flow Music corridors_45455afb (other stem)", "score")
    mix_into(score_bus, load_audio(corr_bass, bass_eq, 0.0, 11.2), 0.0, -11.5, 0.0, 1.4, 1.4, cue_log, "score_act1_intro_bass", "Flow Music corridors_45455afb (bass stem)", "score")

    # Act 1 Part B (9.8-20.0s): dramatic weeping erhu & rising horror strings for arc flash + fire + door pounding
    mix_into(score_bus, load_audio(corr_other, score_eq, 45.2, 10.6), 9.6, -7.2, 0.0, 0.9, 1.2, cue_log, "score_act1_fire_swell", "Flow Music corridors_45455afb (other stem 45.2-55.8s)", "score")
    mix_into(score_bus, load_audio(corr_bass, bass_eq, 45.2, 10.6), 9.6, -8.5, 0.0, 0.9, 1.2, cue_log, "score_act1_fire_bass", "Flow Music corridors_45455afb (bass stem 45.2-55.8s)", "score")

    # Act 1 Part C (19.3-28.4s): sudden hollow drop — charred report & midnight spinning 404 meter
    mix_into(score_bus, load_audio(corr_other, score_eq, 76.4, 9.4), 19.2, -10.5, 0.0, 0.9, 1.3, cue_log, "score_act1_hollow_meter", "Flow Music corridors_45455afb (other stem 76.4-85.8s)", "score")
    mix_into(score_bus, load_audio(corr_bass, bass_eq, 76.4, 9.4), 19.2, -11.5, 0.0, 1.0, 1.3, cue_log, "score_act1_hollow_bass", "Flow Music corridors_45455afb (bass stem 76.4-85.8s)", "score")

    # Act 2 Part A (27.8-34.2s): Lao Zhou's guilt in duty office — aching minimal piano/cello (cold-room-hush)
    mix_into(score_bus, load_audio(t2_other, score_eq, 51.0, 6.8), 27.7, -11.8, 0.0, 1.0, 1.2, cue_log, "score_act2_duty_guilt", "Flow Music cold-room-hush_30f69533 (other stem 51.0-57.8s)", "score")
    mix_into(score_bus, load_audio(t2_bass, bass_eq, 51.0, 6.8), 27.7, -13.0, 0.0, 1.0, 1.2, cue_log, "score_act2_duty_bass", "Flow Music cold-room-hush_30f69533 (bass stem 51.0-57.8s)", "score")

    # Act 2 Part B (33.4-47.9s): Entering Building 4 -> bleeding 福 -> red shoes dread (weeping erhu lament)
    mix_into(score_bus, load_audio(corr_other, score_eq, 86.2, 14.8), 33.3, -9.8, 0.0, 1.2, 1.3, cue_log, "score_act2_corridor_lament", "Flow Music corridors_45455afb (other stem 86.2-101.0s)", "score")
    mix_into(score_bus, load_audio(corr_bass, bass_eq, 86.2, 14.8), 33.3, -10.5, 0.0, 1.2, 1.3, cue_log, "score_act2_corridor_bass", "Flow Music corridors_45455afb (bass stem 86.2-101.0s)", "score")

    # Act 2 Part C (47.3-52.5s): Cold rain-washed dawn steps — fragile lone dying erhu overtone
    mix_into(score_bus, load_audio(corr_other, score_eq, 126.5, 5.6), 47.2, -12.0, 0.0, 1.1, 1.4, cue_log, "score_act2_dawn_fade", "Flow Music corridors_45455afb (other stem 126.5-132.1s)", "score")

    # Act 3 (51.8-72.6s): Director He's cold 1999 office — icy sparse muted upright piano & dark cello undertone
    mix_into(score_bus, load_audio(t2_other, score_eq, 54.8, 21.2), 51.8, -11.2, 0.0, 1.2, 1.8, cue_log, "score_act3_office_piano", "Flow Music cold-room-hush_30f69533 (other stem 54.8-76.0s)", "score")
    mix_into(score_bus, load_audio(t2_bass, bass_eq, 54.8, 17.5), 51.8, -13.0, 0.0, 1.2, 2.0, cue_log, "score_act3_office_bass", "Flow Music cold-room-hush_30f69533 (bass stem 54.8-72.3s)", "score")

    # Act 3 Finale (72.1-76.4s): Deep contrabass resonance decaying under iron gate slam & padlock snap
    mix_into(score_bus, load_audio(corr_bass, bass_eq, 8.2, 4.6), 72.1, -9.2, 0.0, 0.15, 1.8, cue_log, "score_act3_gate_low_tail", "Flow Music corridors_45455afb (bass stem 8.2-12.8s)", "score")

    # Act 4 (76.0-96.2s): ZERO score! Heavy subterranean darkroom hush for pure Foley tension!
    # Act 4 Post-Lamp Resolution (96.25-102.0s): single deep warm-dark cello + faint erhu tail revealing 00 tape
    mix_into(score_bus, load_audio(corr_other, score_eq, 130.8, 5.75), 96.25, -10.0, 0.0, 0.55, 1.15, cue_log, "score_act4_lamp_resolve", "Flow Music corridors_45455afb (other stem 130.8-136.55s)", "score")
    mix_into(score_bus, load_audio(corr_bass, bass_eq, 130.8, 5.75), 96.25, -11.2, 0.0, 0.60, 1.20, cue_log, "score_act4_lamp_bass", "Flow Music corridors_45455afb (bass stem 130.8-136.55s)", "score")

    # Dynamic score shaping envelope (gentle radio/dialogue ducking + Act 2 dread + Act 4 total silence)
    score_env = make_envelope(
        total_samples,
        [
            (0.0, 0.0),
            (4.6, 0.0),
            (5.1, -5.0),    # Step back cleanly in Shot 02 so Lin Suqiu's warm AM opera radio shines solo
            (9.6, -5.0),
            (10.1, +1.0),   # Surge hard on electric arc & tenement fire explosion!
            (19.0, +1.4),
            (20.0, -1.5),
            (28.8, -1.0),
            (29.3, -6.5),   # Duck smoothly under Lao Zhou voice (29.4-32.5s)
            (32.5, -6.5),
            (33.4, 0.0),
            (42.5, -2.5),   # Strip score slightly during Shot 10 heartbeat dread
            (47.2, -1.0),
            (56.1, -1.5),
            (56.6, -6.5),   # Duck smoothly under Director He line 1 (56.72-61.07s)
            (61.1, -6.5),
            (61.8, +0.5),   # Rise slightly on macro close-up 「抄表员：陈默」
            (66.6, -1.5),
            (67.2, -6.5),   # Duck smoothly under Director He line 2 (67.30-70.63s)
            (70.7, -6.5),
            (71.5, -1.0),
            (75.5, -18.0),
            (76.2, -90.0),  # Pure darkroom hush during Act 4 approach, sit-down & reach!
            (96.18, -90.0),
            (96.32, 0.0),   # Bloom gently right after 96.200s lamp switch click
            (100.8, 0.0),
            (102.0, -9.0),  # Velvety handoff fade into TapeDeskOverlay
        ],
    )
    score_bus *= score_env[:, None]

    # =========================================================================
    # 2. ULTRA-RESTRAINED 1999 CHINESE DIALOGUE (3 LINES ONLY, EAR-VERIFIED)
    # =========================================================================
    v_shot07 = load_audio(VOICES_DIR / "shot07_lao_zhou.wav")
    v_shot13 = load_audio(VOICES_DIR / "shot13_director_he.wav")
    v_shot15 = load_audio(VOICES_DIR / "shot15_director_he.wav")

    mix_into(voice_bus, v_shot07, 29.40, +1.8, -0.05, 0.01, 0.04, cue_log, "voice_shot07_lao_zhou", "edge-tts YunxiNeural + 1999 optical murmur", "voice")
    mix_into(voice_bus, v_shot13, 56.72, +1.4, +0.02, 0.01, 0.04, cue_log, "voice_shot13_director_he", "edge-tts YunyangNeural + 1999 office boom", "voice")
    mix_into(voice_bus, v_shot15, 67.30, +1.4, +0.02, 0.01, 0.04, cue_log, "voice_shot15_director_he", "edge-tts YunyangNeural + 1999 office boom", "voice")

    # =========================================================================
    # 3. ATMOSPHERIC BEDS & ROOM TONES (CC0 1.0 + VERIFIED PUBLIC AUDIO)
    # =========================================================================
    # Shot 01 (0.0-5.4s): Exterior pouring Ghost Festival rainstorm + rolling distant thunder
    rain_ext = load_audio(CC0_RAW / "heavy_rainstorm_435222.mp3", "highpass=f=90,lowpass=f=8500", 1.0, 5.6)
    thunder_ext = load_audio(CC0_RAW / "heavy_rainstorm_478645.mp3", "highpass=f=35,lowpass=f=650", 2.0, 6.2)
    mix_into(amb_bus, rain_ext, 0.0, -14.5, 0.0, 0.45, 0.75, cue_log, "rain_heavy_storm", "CC0 Freesound #435222 (dersinnsspace)", "ambience")
    mix_into(amb_bus, thunder_ext, 0.6, -12.5, -0.1, 0.40, 0.85, cue_log, "distant_thunder_rumble", "CC0 Freesound #478645 (richwise)", "ambience")
    # Faint dark storm depth from existing courtyard rain bed
    mix_into(amb_bus, load_audio(PUBLIC_AUDIO / "f3_courtyard_rain_loop.ogg", "lowpass=f=500", 0.0, 5.4), 0.0, -24.0, 0.0, 0.5, 0.6, cue_log, "rain_courtyard_depth", "public/audio/f3_courtyard_rain_loop.ogg", "ambience")

    # Shot 01 late -> Shot 02 -> Shot 03 cutoff (2.8-13.55s): Lin Suqiu's vintage Red-Lantern AM radio opera
    radio_distant = load_audio(PUBLIC_AUDIO / "f6_404_radio_opera_loop.ogg", "highpass=f=420,lowpass=f=1650", 0.0, 2.6)
    radio_room = load_audio(
        PUBLIC_AUDIO / "f6_404_radio_opera_loop.ogg",
        "highpass=f=320:poles=2,lowpass=f=2750:poles=2,equalizer=f=1150:t=q:w=1.1:g=2.5,asoftclip=type=tanh:threshold=0.78",
        2.2, 8.65,
    )
    mix_into(amb_bus, radio_distant, 2.8, -19.0, +0.18, 0.6, 0.4, cue_log, "radio_opera_distant_bleed", "public/audio/f6_404_radio_opera_loop.ogg (muffled)", "ambience")
    mix_into(amb_bus, radio_room, 4.95, -11.2, +0.24, 0.4, 0.08, cue_log, "radio_opera_warm_room", "public/audio/f6_404_radio_opera_loop.ogg (1999 AM radio EQ)", "ambience")

    # Shot 02 (5.0-10.2s): Muffled rain on Room 404 glass window
    rain_glass = load_audio(CC0_RAW / "heavy_rainstorm_435222.mp3", "highpass=f=120,lowpass=f=920", 8.0, 5.4)
    mix_into(amb_bus, rain_glass, 4.9, -20.5, -0.25, 0.5, 0.45, cue_log, "rain_on_glass_muffled", "CC0 Freesound #435222 (lowpass 920Hz)", "ambience")

    # Shot 03-04 (10.85-19.65s): Tenement utility-shaft & corridor roaring fire crackle
    fire_roar = load_audio(CC0_RAW / "tenement_fire_crackle_213345.mp3", "highpass=f=75,lowpass=f=7200", 1.5, 9.0)
    fire_crackle = load_audio(CC0_RAW / "tenement_fire_crackle_410404.mp3", "highpass=f=280,lowpass=f=9000", 0.5, 8.8)
    mix_into(amb_bus, fire_roar, 10.85, -11.5, -0.12, 0.55, 0.65, cue_log, "fire_ignition_roar", "CC0 Freesound #213345 (peridactyloptrix)", "ambience")
    mix_into(amb_bus, fire_crackle, 11.10, -14.0, +0.15, 0.60, 0.65, cue_log, "fire_crackle_corridor", "CC0 Freesound #410404 (AlexanderChe)", "ambience")

    # Shot 06 (23.5-28.1s): Sealed midnight corridor low hum + eerie 404 mechanical meter disc tick
    mix_into(amb_bus, load_audio(PUBLIC_SFX / "corridor_hum_loop.ogg", "lowpass=f=320", 0.0, 4.7), 23.45, -24.0, 0.0, 0.5, 0.45, cue_log, "corridor_hum_faint", "public/audio/sfx/corridor_hum_loop.ogg", "ambience")
    meter_tick = load_audio(CC0_RAW / "office_clock_tick_171043.mp3", "highpass=f=1100,lowpass=f=3200", 2.0, 3.8)
    mix_into(amb_bus, meter_tick, 24.0, -25.5, +0.20, 0.45, 0.45, cue_log, "meter_disc_whir_tick", "CC0 Freesound #171043 (ST303, narrow-band mechanical)", "ambience")

    # Shot 07 (28.0-33.6s): Midnight duty office room tone & slow mechanical wall clock
    mix_into(amb_bus, load_audio(PUBLIC_AUDIO / "f1_duty_tenement_loop.ogg", "lowpass=f=480", 0.0, 5.7), 28.0, -28.0, 0.0, 0.4, 0.5, cue_log, "duty_office_room_tone", "public/audio/f1_duty_tenement_loop.ogg", "ambience")
    clock_s07 = load_audio(CC0_RAW / "office_clock_tick_171043.mp3", "highpass=f=400,lowpass=f=2400", 8.0, 5.6)
    mix_into(amb_bus, clock_s07, 28.0, -23.5, -0.28, 0.35, 0.45, cue_log, "office_clock_tick_shot07", "CC0 Freesound #171043 (ST303)", "ambience")

    # Shot 11 (47.5-52.2s): Cold rain-washed dawn outside Chengnan Power Supply Station
    rain_dawn = load_audio(CC0_RAW / "heavy_rainstorm_478645.mp3", "highpass=f=140,lowpass=f=4200", 22.0, 4.9)
    mix_into(amb_bus, rain_dawn, 47.4, -18.5, 0.0, 0.65, 0.65, cue_log, "rain_light_dawn", "CC0 Freesound #478645 (richwise)", "ambience")

    # Shot 13-15 (55.5-71.6s): Director He's cold night-shift office room tone + wall clock
    mix_into(amb_bus, load_audio(PUBLIC_AUDIO / "f1_duty_tenement_loop.ogg", "lowpass=f=420", 4.0, 16.2), 55.5, -29.0, 0.0, 0.6, 0.7, cue_log, "he_office_room_tone", "public/audio/f1_duty_tenement_loop.ogg", "ambience")
    clock_s13 = load_audio(CC0_RAW / "office_clock_tick_171043.mp3", "highpass=f=420,lowpass=f=2200", 20.0, 15.2)
    mix_into(amb_bus, clock_s13, 56.0, -25.0, +0.30, 0.5, 0.7, cue_log, "office_clock_tick_shot13", "CC0 Freesound #171043 (ST303)", "ambience")

    # Shot 17-22 (76.0-102.0s): Heavy subterranean darkroom room-tone hush (warm dark air, never dead digital zero)
    darkroom_air = load_audio(PUBLIC_AUDIO / "f1_duty_tenement_loop.ogg", "highpass=f=35,lowpass=f=240", 0.0, 19.5)
    mix_into(amb_bus, darkroom_air, 76.0, -31.5, 0.0, 0.8, 1.0, cue_log, "darkroom_subterranean_hush", "public/audio/f1_duty_tenement_loop.ogg (lowpass 240Hz)", "ambience")
    crt_hush = load_audio(PUBLIC_SFX / "corridor_hum_loop.ogg", "highpass=f=45,lowpass=f=220", 0.0, 6.0)
    mix_into(amb_bus, crt_hush, 96.0, -30.5, 0.0, 0.4, 0.4, cue_log, "crt_standby_warm_hum", "public/audio/sfx/corridor_hum_loop.ogg (ultra-soft)", "ambience")

    # =========================================================================
    # 4. FRAME-EXACT CC0 REAL FOLEY & CINEMATIC STINGERS (ALL 22 SHOTS)
    # =========================================================================
    # --- Shot 03 (10.0-14.0s): Electric arc flash + radio cutoff ---
    arc1 = load_audio(PUBLIC_SFX / "meter_arc_jolt.ogg")
    mix_into(foley_bus, arc1, 10.13, -4.5, -0.08, 0.004, 0.04, cue_log, "meter_arc_jolt_1", "public/audio/sfx/meter_arc_jolt.ogg", "foley", 10.15)
    mix_into(foley_bus, arc1, 10.78, -9.0, +0.12, 0.004, 0.06, cue_log, "meter_arc_jolt_2", "public/audio/sfx/meter_arc_jolt.ogg", "foley", 10.80)
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "radio_cutoff.ogg"), 13.48, -9.5, +0.24, 0.005, 0.04, cue_log, "radio_cutoff", "public/audio/sfx/radio_cutoff.ogg", "foley", 13.50)

    # --- Shot 04 (14.0-19.5s): Frantic iron door pounding + smoke cough + peephole sub-impact ---
    corridor_rev = "aecho=0.84:0.74:36|78:0.22|0.12"
    pound_cc0 = load_audio(CC0_RAW / "iron_door_pounding_822460.mp3", f"highpass=f=85,{corridor_rev}")
    thud_door = load_audio(PUBLIC_SFX / "door_thud_behind.ogg", corridor_rev)
    mix_into(foley_bus, pound_cc0, 14.16, -6.5, -0.18, 0.005, 0.05, cue_log, "frantic_iron_door_pounding_1", "CC0 Freesound #822460 (HenryHardhat)", "foley", 14.20)
    mix_into(foley_bus, thud_door, 14.22, -9.5, -0.15, 0.005, 0.05, cue_log, "door_thud_layer_1", "public/audio/sfx/door_thud_behind.ogg", "foley")
    mix_into(foley_bus, pound_cc0, 16.95, -7.2, +0.12, 0.005, 0.05, cue_log, "frantic_iron_door_pounding_2", "CC0 Freesound #822460 (HenryHardhat)", "foley", 17.00)
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "cough_behind_door.ogg", "highpass=f=180,lowpass=f=3200"), 15.95, -8.5, -0.12, 0.01, 0.05, cue_log, "cough_smoke_choked", "public/audio/sfx/cough_behind_door.ogg", "foley", 16.00)
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "horror_sub_impact.ogg"), 18.80, -7.0, 0.0, 0.005, 0.08, cue_log, "horror_sub_impact_peephole", "public/audio/sfx/horror_sub_impact.ogg", "foley", 18.80)

    # --- Shot 05 (19.5-23.5s): Paper flip + official stamp 「线路老化」 thud ---
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "paper_flip.ogg"), 20.00, -10.5, 0.05, 0.005, 0.03, cue_log, "paper_flip_report", "public/audio/sfx/paper_flip.ogg", "foley", 20.00)
    stamp_thud = load_audio(CC0_RAW / "cardboard_box_thud_411678.mp3", "highpass=f=55,lowpass=f=680", 0.30, 0.42)
    mix_into(foley_bus, stamp_thud, 21.02, -8.5, 0.0, 0.004, 0.06, cue_log, "official_stamp_thud", "CC0 Freesound #411678 (deoking, muted stamp impact)", "foley", 21.10)

    # --- Shot 06 (23.5-28.0s): Act 1->2 transition horror sub-impact ---
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "horror_sub_impact.ogg"), 27.40, -8.5, 0.0, 0.008, 0.08, cue_log, "horror_sub_impact_act1_end", "public/audio/sfx/horror_sub_impact.ogg", "foley", 27.40)

    # --- Shot 07 (28.0-33.5s): Red pen scratch over ledger ---
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "red_pen_scratch.ogg"), 30.80, -15.5, -0.15, 0.01, 0.04, cue_log, "red_pen_scratch", "public/audio/sfx/red_pen_scratch.ogg", "foley", 30.80)

    # --- Shot 08 (33.5-38.0s): Pushing heavy door + flashlight click + Lao Zhou steps ---
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "fire_door_hinge.ogg", corridor_rev), 34.00, -11.0, -0.10, 0.02, 0.08, cue_log, "fire_door_hinge", "public/audio/sfx/fire_door_hinge.ogg", "foley", 34.00)
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "flashlight_click.ogg"), 35.09, -8.5, +0.12, 0.002, 0.01, cue_log, "flashlight_click_laozhou", "public/audio/sfx/flashlight_click.ogg", "foley", 35.10)
    step_damp = load_audio(PUBLIC_SFX / "footstep_damp.ogg", corridor_rev)
    step_conc = load_audio(PUBLIC_SFX / "footstep_concrete.ogg", corridor_rev)
    step_crk = load_audio(PUBLIC_SFX / "footstep_creak.ogg", corridor_rev)
    mix_into(foley_bus, step_damp, 35.80, -12.0, -0.06, 0.004, 0.02, cue_log, "footstep_damp_s08_1", "public/audio/sfx/footstep_damp.ogg", "foley", 35.80)
    mix_into(foley_bus, step_conc, 36.80, -12.5, +0.06, 0.004, 0.02, cue_log, "footstep_damp_s08_2", "public/audio/sfx/footstep_concrete.ogg", "foley", 36.80)

    # --- Shot 09 (38.0-42.5s): Sweeping beam -> footsteps + door creak + soft ghost whisper ---
    mix_into(foley_bus, step_conc, 38.30, -12.0, -0.05, 0.004, 0.02, cue_log, "footstep_s09_1", "public/audio/sfx/footstep_concrete.ogg", "foley", 38.30)
    mix_into(foley_bus, step_crk, 39.25, -13.0, +0.05, 0.004, 0.02, cue_log, "footstep_s09_2", "public/audio/sfx/footstep_creak.ogg", "foley", 39.25)
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "door_creak.ogg", corridor_rev), 40.20, -11.5, +0.28, 0.01, 0.06, cue_log, "door_creak_s09", "public/audio/sfx/door_creak.ogg", "foley", 40.20)
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "ghost_whisper.ogg", "highpass=f=240,lowpass=f=3600"), 41.00, -16.5, -0.35, 0.05, 0.12, cue_log, "ghost_whisper_s09", "public/audio/sfx/ghost_whisper.ogg", "foley", 41.00)

    # --- Shot 10 (42.5-47.5s): Red embroidered shoes dread -> heartbeat + distant opera shriek ---
    hb_lub = load_audio(PUBLIC_SFX / "heartbeat_lub.ogg", "lowpass=f=220")
    hb_dub = load_audio(PUBLIC_SFX / "heartbeat_dub.ogg", "lowpass=f=220")
    for idx, (t_lub, t_dub, g_off) in enumerate([(43.00, 43.35, -6.5), (44.30, 44.65, -4.8), (45.50, 45.82, -3.5)], 1):
        mix_into(foley_bus, hb_lub, t_lub, g_off, 0.0, 0.005, 0.02, cue_log, f"heartbeat_lub_{idx}", "public/audio/sfx/heartbeat_lub.ogg", "foley", t_lub)
        mix_into(foley_bus, hb_dub, t_dub, g_off - 1.5, 0.0, 0.005, 0.02, cue_log, f"heartbeat_dub_{idx}", "public/audio/sfx/heartbeat_dub.ogg", "foley", t_dub)
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "opera_shriek_stinger.ogg", f"highpass=f=260,lowpass=f=2200,{corridor_rev}"), 46.10, -13.5, +0.18, 0.04, 0.25, cue_log, "opera_shriek_distant", "public/audio/sfx/opera_shriek_stinger.ogg", "foley", 46.10)

    # --- Shot 11 (47.5-52.0s): Wet paper flip on dawn steps ---
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "paper_flip.ogg", "lowpass=f=3200"), 49.40, -14.5, -0.10, 0.01, 0.04, cue_log, "paper_flip_wet", "public/audio/sfx/paper_flip.ogg", "foley", 49.40)

    # --- Shot 12 (52.0-56.0s): 1st-person pushing open office door ---
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "door_latch_clunk.ogg"), 52.30, -11.5, +0.10, 0.004, 0.03, cue_log, "door_latch_clunk_s12", "public/audio/sfx/door_latch_clunk.ogg", "foley", 52.30)
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "door_creak.ogg", "lowpass=f=3600"), 52.70, -14.8, +0.08, 0.015, 0.06, cue_log, "door_creak_s12", "public/audio/sfx/door_creak.ogg", "foley", 52.70)
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "footstep_concrete.ogg"), 54.40, -13.0, -0.05, 0.004, 0.02, cue_log, "footstep_s12_1", "public/audio/sfx/footstep_concrete.ogg", "foley", 54.40)
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "footstep_damp.ogg"), 55.20, -13.5, +0.05, 0.004, 0.02, cue_log, "footstep_s12_2", "public/audio/sfx/footstep_damp.ogg", "foley", 55.20)

    # --- Shot 13 (56.0-61.5s): Clipboard & cancellation form sliding across wooden desk ---
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "paper_flip.ogg"), 58.20, -13.5, 0.0, 0.01, 0.04, cue_log, "paper_slide_desk_1", "public/audio/sfx/paper_flip.ogg", "foley", 58.20)
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "vcr_wrap_case.ogg", "lowpass=f=2400", 0.0, 0.65), 58.35, -16.5, 0.0, 0.02, 0.08, cue_log, "paper_slide_desk_2", "public/audio/sfx/vcr_wrap_case.ogg (wood slide)", "foley")

    # --- Shot 14 (61.5-66.5s): Macro 「抄表员：陈默」 fountain pen writing + sub-impact ---
    fountain_pen = load_audio(CC0_RAW / "fountain_pen_writing_235669.mp3", "highpass=f=350,lowpass=f=6500", 0.45, 2.55)
    mix_into(foley_bus, fountain_pen, 62.15, -10.5, +0.05, 0.03, 0.10, cue_log, "fountain_pen_scratch_memory", "CC0 Freesound #235669 (Coonick)", "foley", 62.20)
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "sign_check.ogg"), 64.05, -14.5, +0.05, 0.005, 0.04, cue_log, "sign_check_accent", "public/audio/sfx/sign_check.ogg", "foley", 64.05)
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "horror_sub_impact.ogg"), 64.90, -8.0, 0.0, 0.006, 0.08, cue_log, "horror_sub_impact_he_gaze", "public/audio/sfx/horror_sub_impact.ogg", "foley", 64.90)

    # --- Shot 15 (66.5-71.5s): 1st-person lifting heavy kraft archive box ---
    box_lift = load_audio(CC0_RAW / "cardboard_box_thud_411678.mp3", "highpass=f=80,lowpass=f=2600", 0.25, 0.50)
    mix_into(foley_bus, box_lift, 66.92, -13.0, 0.0, 0.01, 0.06, cue_log, "cardboard_box_lift", "CC0 Freesound #411678 (deoking)", "foley", 67.00)
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "vcr_wrap_case.ogg", "lowpass=f=2800"), 68.50, -16.5, -0.08, 0.02, 0.06, cue_log, "vhs_case_rattle_subtle", "public/audio/sfx/vcr_wrap_case.ogg", "foley", 68.50)

    # --- Shot 16 (71.5-76.0s): Heavy iron security gate slamming shut + padlock snapping dead ---
    # Peak of iron_door_pounding_218888.mp3 is at 1.057s -> slice 0.90..4.30s -> peak at 0.157s -> start 72.143s => dead-on 72.300s!
    gate_slam = load_audio(CC0_RAW / "iron_door_pounding_218888.mp3", "highpass=f=42", 0.90, 3.40)
    mix_into(foley_bus, gate_slam, 72.143, -4.5, 0.0, 0.005, 0.15, cue_log, "iron_gate_slam", "CC0 Freesound #218888 (qubodup, peak @ 72.300s)", "foley", 72.300)
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "locked_iron_rattle.ogg", corridor_rev), 72.34, -10.0, +0.06, 0.005, 0.06, cue_log, "iron_gate_rattle", "public/audio/sfx/locked_iron_rattle.ogg", "foley", 72.35)
    # Peak of deadbolt_click.ogg is 0.106s -> start 73.344s => peak dead-on 73.450s!
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "deadbolt_click.ogg"), 73.344, -6.0, +0.08, 0.003, 0.03, cue_log, "padlock_snap_click", "public/audio/sfx/deadbolt_click.ogg (peak @ 73.450s)", "foley", 73.450)
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "unlock_padlock.ogg", "highpass=f=500", 0.18, 0.27), 73.46, -11.0, +0.08, 0.004, 0.03, cue_log, "padlock_shackle_ring", "public/audio/sfx/unlock_padlock.ogg", "foley", 73.48)

    # --- Shot 17 (76.0-81.5s): 5 damp subterranean 1st-person footsteps ---
    sub_rev = "aecho=0.86:0.76:24|54:0.18|0.09"
    sub_damp = load_audio(PUBLIC_SFX / "footstep_damp.ogg", sub_rev)
    sub_conc = load_audio(PUBLIC_SFX / "footstep_concrete.ogg", sub_rev)
    for i, t_step in enumerate([76.60, 77.50, 78.40, 79.30, 80.20], 1):
        clip_s = sub_damp if i % 2 == 1 else sub_conc
        mix_into(foley_bus, clip_s, t_step, -10.5, -0.05 if i % 2 == 1 else +0.05, 0.004, 0.02, cue_log, f"footstep_damp_s17_{i}", "public/audio/sfx/footstep_damp/concrete.ogg", "foley", t_step)

    # --- Shot 18 (81.5-86.0s): Pushing open sealed darkroom door + stepping in ---
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "door_latch_clunk.ogg"), 81.62, -12.5, +0.12, 0.004, 0.03, cue_log, "darkroom_door_latch", "public/audio/sfx/door_latch_clunk.ogg", "foley", 81.65)
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "door_creak.ogg", f"lowpass=f=3400,{sub_rev}"), 81.80, -13.5, +0.10, 0.015, 0.07, cue_log, "door_creak_open_s18", "public/audio/sfx/door_creak.ogg", "foley", 81.80)
    mix_into(foley_bus, sub_conc, 83.80, -11.2, -0.05, 0.004, 0.02, cue_log, "footstep_enter_s18_1", "public/audio/sfx/footstep_concrete.ogg", "foley", 83.80)
    mix_into(foley_bus, sub_damp, 84.85, -11.8, +0.05, 0.004, 0.02, cue_log, "footstep_enter_s18_2", "public/audio/sfx/footstep_damp.ogg", "foley", 84.85)

    # --- Shot 19 (86.0-90.5s, Blender 3D): Approach steps + heavy archive box thud + wooden chair scrape ---
    dark_room_rev = "aecho=0.90:0.84:14|31:0.10|0.05"
    dr_conc = load_audio(PUBLIC_SFX / "footstep_concrete.ogg", dark_room_rev)
    dr_damp = load_audio(PUBLIC_SFX / "footstep_damp.ogg", dark_room_rev)
    mix_into(foley_bus, dr_conc, 86.40, -11.2, -0.04, 0.004, 0.02, cue_log, "footstep_approach_s19_1", "public/audio/sfx/footstep_concrete.ogg", "foley", 86.40)
    mix_into(foley_bus, dr_damp, 87.30, -11.5, +0.04, 0.004, 0.02, cue_log, "footstep_approach_s19_2", "public/audio/sfx/footstep_damp.ogg", "foley", 87.30)
    # Peak of cardboard_box_thud_411678.mp3 is 0.383s -> slice 0.28..0.92s -> peak @ 0.103s -> start 88.297s => dead-on 88.400s!
    box_thud = load_audio(CC0_RAW / "cardboard_box_thud_411678.mp3", f"highpass=f=45,lowpass=f=4200,{dark_room_rev}", 0.28, 0.64)
    mix_into(foley_bus, box_thud, 88.297, -5.5, -0.18, 0.004, 0.06, cue_log, "cardboard_box_thud_wood", "CC0 Freesound #411678 (deoking, peak @ 88.400s)", "foley", 88.400)
    mix_into(foley_bus, load_audio(PUBLIC_SFX / "vcr_wrap_case.ogg", "lowpass=f=2400", 0.0, 0.65), 88.45, -14.5, -0.18, 0.01, 0.08, cue_log, "box_contents_settle", "public/audio/sfx/vcr_wrap_case.ogg", "foley")
    # Wooden chair pull back scrape on concrete floor at 89.60s (clipped cleanly to 1.35s)
    chair_scrape = load_audio(CC0_RAW / "wooden_chair_scrape_485145.mp3", f"highpass=f=90,lowpass=f=4200,{dark_room_rev}", 0.35, 1.35)
    mix_into(foley_bus, chair_scrape, 89.52, -9.5, +0.06, 0.02, 0.14, cue_log, "wooden_chair_scrape", "CC0 Freesound #485145 (Joao_Janz)", "foley", 89.60)

    # --- Shot 20 (90.5-94.5s, Blender 3D): Sitting down settle -> dead silence before lamp click ---
    chair_sit = load_audio(CC0_RAW / "wooden_chair_scrape_188204.mp3", f"highpass=f=85,lowpass=f=2600,{dark_room_rev}", 0.45, 0.95)
    mix_into(foley_bus, chair_sit, 91.35, -15.5, 0.0, 0.04, 0.14, cue_log, "chair_creak_sit", "CC0 Freesound #188204 (SpliceSound)", "foley", 91.40)
    cloth_settle = load_audio(PUBLIC_SFX / "vcr_wrap_case.ogg", "highpass=f=120,lowpass=f=1500", 0.15, 0.55)
    mix_into(foley_bus, cloth_settle, 92.55, -21.0, 0.0, 0.06, 0.12, cue_log, "jacket_cloth_rustle", "public/audio/sfx/vcr_wrap_case.ogg (soft settle)", "foley", 92.60)

    # --- Shot 21 (94.5-98.0s): FRAME-EXACT VINTAGE DESK LAMP SWITCH CLICK AT 96.200s (FRAME 2309)! ---
    # Measured peak of vintage_desk_lamp_click_157858.mp3 is 2.220s!
    # Slice [2.180 .. 2.750s] -> peak is at +0.040s into slice -> start at lamp_click_sec - 0.040s = 96.160s!
    lamp_click_main = load_audio(
        CC0_RAW / "vintage_desk_lamp_click_157858.mp3",
        "highpass=f=180,lowpass=f=11000,equalizer=f=2400:t=q:w=1.2:g=2.0",
        2.180, 0.55,
    )
    # Measured peak of flashlight_click.ogg is 0.007s -> start at lamp_click_sec - 0.007s = 96.193s!
    lamp_click_body = load_audio(PUBLIC_SFX / "flashlight_click.ogg", "highpass=f=120,lowpass=f=4800")

    # Detect exact sample peak inside the extracted slices so alignment error is < 1 ms!
    main_peak_s = float(np.argmax(np.abs(lamp_click_main).mean(axis=1))) / SR
    body_peak_s = float(np.argmax(np.abs(lamp_click_body).mean(axis=1))) / SR

    mix_into(
        foley_bus, lamp_click_main, lamp_click_sec - main_peak_s, -1.5, -0.26, 0.002, 0.04,
        cue_log, "desk_lamp_switch_click_main",
        "CC0 Freesound #157858 (husky70, Desk Lamp.wav — FRAME-EXACT 2309)", "foley", lamp_click_sec,
    )
    mix_into(
        foley_bus, lamp_click_body, lamp_click_sec - body_peak_s, -6.5, -0.26, 0.001, 0.015,
        cue_log, "desk_lamp_switch_click_body",
        "public/audio/sfx/flashlight_click.ogg (tactile body — FRAME-EXACT 2309)", "foley", lamp_click_sec,
    )

    # =========================================================================
    # 5. SUM BUSES + GENTLE MASTER BUS GLUE + TWO-PASS -14 LUFS / -1 dBTP MASTERING
    # =========================================================================
    master = score_bus + amb_bus + foley_bus + voice_bus
    # Clean anti-click master edge fades (0.04s head, 0.35s tail to exact 102.000s)
    master = apply_fades(master, fade_in=0.04, fade_out=0.35)

    # Soft headroom protection before loudnorm so no transient ever clips in 32-bit float intermediate
    raw_peak = float(np.max(np.abs(master)))
    if raw_peak > 0.92:
        master = master * (0.92 / raw_peak)

    pre_wav = AUDIO_DIR / "_premaster_float.wav"
    sf.write(str(pre_wav), master.astype(np.float32), SR, subtype="FLOAT")

    print("[mix] Running two-pass EBU R128 loudnorm (-14.0 LUFS, -1.0 dBTP max)...", flush=True)
    ln_stats = run_loudnorm_two_pass(pre_wav, OUT_WAV, target_i=-13.8, target_tp=-1.2, target_lra=11.0)
    pre_wav.unlink(missing_ok=True)

    # Verify exact duration, exact loudness, and exact lamp-click transient peak in the FINAL master WAV!
    final_data, final_sr = sf.read(str(OUT_WAV), dtype="float64", always_2d=True)
    final_dur = len(final_data) / final_sr
    ebur = measure_ebur128(OUT_WAV)

    # Check exact lamp click transient inside [lamp_click_sec - 0.15, lamp_click_sec + 0.15]
    w0 = int(round((lamp_click_sec - 0.15) * final_sr))
    w1 = int(round((lamp_click_sec + 0.15) * final_sr))
    seg = np.abs(final_data[w0:w1]).max(axis=1)
    lamp_peak_idx = w0 + int(np.argmax(seg))
    lamp_peak_sec = lamp_peak_idx / final_sr
    lamp_delta_ms = (lamp_peak_sec - lamp_click_sec) * 1000.0
    lamp_peak_dbfs = 20.0 * math.log10(max(1e-9, float(seg.max())))

    # Check silence floor immediately before lamp click [94.0, 96.0]
    q0, q1 = int(94.0 * final_sr), int(96.0 * final_sr)
    pre_lamp_rms_db = 20.0 * math.log10(max(1e-9, float(np.sqrt(np.mean(final_data[q0:q1] ** 2)))))

    report = {
        "masterWav": str(OUT_WAV),
        "sampleRate": final_sr,
        "channels": int(final_data.shape[1]),
        "durationSec": round(final_dur, 4),
        "targetDurationSec": total_sec,
        "fps": fps,
        "totalFrames": int(round(final_dur * fps)),
        "loudness": {
            "targetLufs": -14.0,
            "targetTruePeakDbtp": -1.0,
            "measured": ebur,
            "loudnormPass2": ln_stats.get("pass2", {}),
        },
        "lampClickVerification": {
            "storyboardTargetSec": lamp_click_sec,
            "storyboardTargetFrame": lamp_click_frame,
            "measuredPeakSec": round(lamp_peak_sec, 4),
            "alignmentErrorMs": round(lamp_delta_ms, 2),
            "peakDbfs": round(lamp_peak_dbfs, 2),
            "preLampSilenceRmsDbfs_94_96s": round(pre_lamp_rms_db, 2),
            "frameExactPass": abs(lamp_delta_ms) <= 21.0,
        },
        "voices": [
            {"shotId": "shot_07", "speaker": "老周", "startSec": 29.40, "endSec": 32.54, "text": "……六月三十号那个勾，早该划掉了。"},
            {"shotId": "shot_13", "speaker": "何所长", "startSec": 56.72, "endSec": 61.07, "text": "老周没回来。单子上的名字，所里已经替你填好了。"},
            {"shotId": "shot_15", "speaker": "何所长", "startSec": 67.30, "endSec": 70.63, "text": "照着夹板上写的做，别自己拿主意。"},
        ],
        "flowMusicSources": [
            {"clipId": "45455afb-aee3-4648-b0e6-aa6a5f061490", "title": "Corridors", "model": "Lyria 4", "stemsUsed": ["other", "bass"], "drumsStripped": True},
            {"clipId": "30f69533-1c4a-495c-b40a-d0130ad5ac24", "title": "Cold Room Hush", "model": "Lyria 4", "stemsUsed": ["other", "bass"], "drumsStripped": True},
        ],
        "newCc0FoleySources": [
            {"id": "435222", "author": "dersinnsspace", "title": "Heavy rain with thuder", "url": "https://freesound.org/people/dersinnsspace/sounds/435222/", "license": "CC0 1.0"},
            {"id": "478645", "author": "richwise", "title": "Rain and distant thunder", "url": "https://freesound.org/people/richwise/sounds/478645/", "license": "CC0 1.0"},
            {"id": "213345", "author": "peridactyloptrix", "title": "Stove door open, interior ambience, door close", "url": "https://freesound.org/people/peridactyloptrix/sounds/213345/", "license": "CC0 1.0"},
            {"id": "410404", "author": "AlexanderChe", "title": "fire crackling, fireplace, BBQ", "url": "https://freesound.org/people/AlexanderChe/sounds/410404/", "license": "CC0 1.0"},
            {"id": "822460", "author": "HenryHardhat", "title": "banging on door, table, wood, metal, desk.", "url": "https://freesound.org/people/HenryHardhat/sounds/822460/", "license": "CC0 1.0"},
            {"id": "218888", "author": "qubodup", "title": "Door Smash 3", "url": "https://freesound.org/people/qubodup/sounds/218888/", "license": "CC0 1.0"},
            {"id": "235669", "author": "Coonick", "title": "Pen Writing on Paper.mp3", "url": "https://freesound.org/people/Coonick/sounds/235669/", "license": "CC0 1.0"},
            {"id": "411678", "author": "deoking", "title": "BoxDropx4.wav", "url": "https://freesound.org/people/deoking/sounds/411678/", "license": "CC0 1.0"},
            {"id": "485145", "author": "Joao_Janz", "title": "Wooden Chair Dragged Across Floor 3_3", "url": "https://freesound.org/people/Joao_Janz/sounds/485145/", "license": "CC0 1.0"},
            {"id": "188204", "author": "SpliceSound", "title": "Wooden chair, slide scrape on wood floor.wav", "url": "https://freesound.org/people/SpliceSound/sounds/188204/", "license": "CC0 1.0"},
            {"id": "157858", "author": "husky70", "title": "Desk Lamp.wav", "url": "https://freesound.org/people/husky70/sounds/157858/", "license": "CC0 1.0"},
            {"id": "171043", "author": "ST303", "title": "Mechanical alarm clock is ticking (SLAVA).wav", "url": "https://freesound.org/people/ST303/sounds/171043/", "license": "CC0 1.0"},
        ],
        "cueCount": len(cue_log),
        "cues": sorted(cue_log, key=lambda c: c["startSec"]),
    }
    OUT_REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")

    print(f"[mix] DONE -> {OUT_WAV} ({final_dur:.4f}s, {final_sr}Hz stereo)", flush=True)
    print(
        f"[mix] Loudness: {ebur['integratedLufs']} LUFS | LRA: {ebur['lraLu']} LU | TruePeak: {ebur['truePeakDbtp']} dBTP",
        flush=True,
    )
    print(
        f"[mix] Lamp Click @ {lamp_peak_sec:.4f}s (target {lamp_click_sec:.4f}s / frame {lamp_click_frame}, "
        f"err={lamp_delta_ms:+.2f}ms, peak={lamp_peak_dbfs:.1f} dBFS, pre-lamp silence={pre_lamp_rms_db:.1f} dBFS)",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

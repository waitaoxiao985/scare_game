"""
Transforms `art-source/audio/room_402_at_midnight.mp3` (specifically the drum-free
bridge/outro section `120.15s–168.15s`) into a 1999 analog-horror dark ambient
menu loop (`src/assets/audio/title_bgm_404.mp3`) for 《幸福里 404：夜间抄表守则》.

Pipeline:
1. Strip the opening beach/seagull intro (0–15s) and hip-hop drum sections (15–114s).
2. Slow & pitch-drop the 48s chord/string passage to ~0.55x speed (~-10.3 semitones)
   with asymmetric cassette Wow & Flutter.
3. Synthesize a synchronized quarter-tone-flat (-0.65 st) & reversed-grain phantom
   double so harmonies beat unnaturally like a haunted warped tape.
4. Add a restrained metallic stairwell resonance + 5.2s dark concrete FDN impulse
   reverb + subtle cold corridor night draft & tape hiss.
5. Wrap reverb tails & apply a 5.0s equal-power crossfade for a zero-click loop.
"""

from __future__ import annotations

import os
import subprocess
import tempfile
import numpy as np
import soundfile as sf
from scipy.signal import butter, fftconvolve, lfilter, iirnotch, sosfilt, sosfiltfilt

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC_MP3 = os.path.join(REPO_ROOT, "art-source", "audio", "room_402_at_midnight.mp3")
OUT_MP3 = os.path.join(REPO_ROOT, "src", "assets", "audio", "title_bgm_404.mp3")


def varispeed_resample(
    audio: np.ndarray, base_rate: float, seed: int = 404, wow_scale: float = 1.0
) -> np.ndarray:
    """Resample stereo audio at base_rate (<1 slows & pitches down) with analog tape wow & flutter."""
    n_in, ch = audio.shape
    sr = 44100.0
    n_out = int(n_in / base_rate)
    t = np.arange(n_out, dtype=np.float64) / sr
    rng = np.random.default_rng(seed)
    p1, p2, p3 = rng.uniform(0, 2 * np.pi, size=3)

    rate_mod = 1.0 + wow_scale * (
        0.0065 * np.sin(2 * np.pi * 0.14 * t + p1)
        + 0.0038 * np.sin(2 * np.pi * 0.33 * t + p2)
        + 0.0011 * np.sin(2 * np.pi * 4.1 * t + p3)
    )
    pos = np.cumsum(base_rate * rate_mod)
    pos = np.clip(pos, 0.0, n_in - 1.0001)
    idx0 = np.floor(pos).astype(np.int64)
    frac = pos - idx0
    idx1 = np.minimum(idx0 + 1, n_in - 1)
    idx_m1 = np.maximum(idx0 - 1, 0)
    idx_p2 = np.minimum(idx0 + 2, n_in - 1)

    out = np.empty((n_out, ch), dtype=np.float64)
    f = frac[:, None]
    f2 = f * f
    f3 = f2 * f
    for c in range(ch):
        y0 = audio[idx_m1, c][:, None]
        y1 = audio[idx0, c][:, None]
        y2 = audio[idx1, c][:, None]
        y3 = audio[idx_p2, c][:, None]
        val = 0.5 * (
            (2.0 * y1)
            + (-y0 + y2) * f
            + (2.0 * y0 - 5.0 * y1 + 4.0 * y2 - y3) * f2
            + (-y0 + 3.0 * y1 - 3.0 * y2 + y3) * f3
        )
        out[:, c] = val[:, 0]
    return out


def pitch_shift_stft(audio: np.ndarray, semitones: float, sr: int = 44100) -> np.ndarray:
    """Clean constant-duration STFT phase-vocoder pitch shift for eerie detuned layers."""
    factor = 2.0 ** (semitones / 12.0)
    n_fft = 4096
    hop_a = 512
    hop_s = int(round(hop_a * factor))
    win = np.hanning(n_fft)

    n_in, ch = audio.shape
    pad = n_fft
    padded = np.pad(audio, ((pad, pad), (0, 0)), mode="constant")
    n_frames = (len(padded) - n_fft) // hop_a + 1
    out_len = (n_frames - 1) * hop_s + n_fft
    stretched = np.zeros((out_len, ch), dtype=np.float64)

    omega = 2.0 * np.pi * hop_a * np.arange(n_fft // 2 + 1) / n_fft
    for c in range(ch):
        x = padded[:, c]
        phase_acc = None
        last_phase = None
        # Vectorized frame extraction
        idx = np.arange(n_fft)[None, :] + np.arange(n_frames)[:, None] * hop_a
        frames = x[idx] * win[None, :]
        specs = np.fft.rfft(frames, axis=1)
        mags = np.abs(specs)
        phases = np.angle(specs)

        synth_specs = np.empty_like(specs)
        phase_acc = phases[0].copy()
        last_phase = phases[0].copy()
        synth_specs[0] = mags[0] * np.exp(1j * phase_acc)
        for k in range(1, n_frames):
            dp = phases[k] - last_phase - omega
            last_phase = phases[k]
            dp = dp - 2.0 * np.pi * np.round(dp / (2.0 * np.pi))
            true_freq = omega + dp
            phase_acc = phase_acc + (hop_s / hop_a) * true_freq
            synth_specs[k] = mags[k] * np.exp(1j * phase_acc)

        synth_frames = np.fft.irfft(synth_specs, n=n_fft, axis=1) * win[None, :]
        for k in range(n_frames):
            s = k * hop_s
            stretched[s : s + n_fft, c] += synth_frames[k]

    # Resample stretched back to original length (constant duration, shifted pitch!)
    src_len = len(stretched)
    pos = np.linspace(0.0, src_len - 1.0001, len(padded))
    i0 = np.floor(pos).astype(np.int64)
    fr = (pos - i0)[:, None]
    out_padded = stretched[i0] * (1.0 - fr) + stretched[i0 + 1] * fr
    return out_padded[pad : pad + n_in] * 0.55


def reverse_ghost_grains(audio: np.ndarray, sr: int = 44100, grain_sec: float = 2.8) -> np.ndarray:
    """Create eerie backward-swelling phantom layer from overlapping Hann-windowed reversed grains."""
    n, _ = audio.shape
    g = int(grain_sec * sr)
    hop = g // 2
    win = np.hanning(g)[:, None]
    out = np.zeros_like(audio)
    for start in range(0, n - g, hop):
        seg = audio[start : start + g][::-1] * win
        out[start : start + g] += seg
    return out * 0.68


def concrete_corridor_reverb(audio: np.ndarray, sr: int = 44100) -> np.ndarray:
    """Dark stereo algorithmic concrete stairwell impulse response + convolution."""
    ir_len = int(5.4 * sr)
    rng = np.random.default_rng(1999)
    t = np.arange(ir_len, dtype=np.float64) / sr
    ir = np.zeros((ir_len, 2), dtype=np.float64)

    # Asymmetric stairwell slapbacks & metal pipe reflections
    er_ms = [16, 27, 41, 59, 87, 118, 157, 203]
    for k, ms in enumerate(er_ms):
        idx = int(ms * 0.001 * sr)
        amp = 0.40 * (0.77 ** k)
        if k % 2 == 0:
            ir[idx, 0] += amp
            ir[idx + 13, 1] += amp * 0.62
        else:
            ir[idx, 1] += amp
            ir[idx + 17, 0] += amp * 0.62

    tail_l = rng.standard_normal(ir_len)
    tail_r = rng.standard_normal(ir_len)
    onset = np.clip((t - 0.032) / 0.065, 0.0, 1.0)
    env_main = onset * np.exp(-t / 1.55)
    env_sub = onset * np.exp(-t / 2.35)

    sos_mid = butter(2, [95, 1950], btype="band", fs=sr, output="sos")
    sos_low = butter(2, [42, 240], btype="band", fs=sr, output="sos")
    ir[:, 0] += sosfilt(sos_mid, tail_l) * env_main * 0.24 + sosfilt(sos_low, tail_l) * env_sub * 0.14
    ir[:, 1] += sosfilt(sos_mid, tail_r) * env_main * 0.24 + sosfilt(sos_low, tail_r) * env_sub * 0.14

    ir_energy = np.sqrt(np.mean(np.sum(ir**2, axis=0))) + 1e-9
    ir /= ir_energy * 2.3

    out_l = fftconvolve(audio[:, 0], ir[:, 0], mode="full")[: len(audio) + sr * 4]
    out_r = fftconvolve(audio[:, 1], ir[:, 1], mode="full")[: len(audio) + sr * 4]
    return np.stack([out_l, out_r], axis=1)


def main() -> None:
    sr = 44100
    os.makedirs(os.path.dirname(OUT_MP3), exist_ok=True)
    with tempfile.TemporaryDirectory() as td:
        wav = os.path.join(td, "src.wav")
        subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-i", SRC_MP3, "-ac", "2", "-ar", str(sr), wav],
            check=True,
        )
        raw, _ = sf.read(wav)

    # Extract 120.15s -> 168.15s (48.0s = 6 x 8s drum-free bridge/outro bars)
    s0 = int(120.15 * sr)
    s1 = int(168.15 * sr)
    seg = raw[s0:s1].copy()

    sos_hp = butter(2, 45, btype="high", fs=sr, output="sos")
    seg = sosfiltfilt(sos_hp, seg, axis=0)

    # 1) Main haunted slow bed: 0.55x speed (~ -10.3 semitones) + cassette warble
    main_dark = varispeed_resample(seg, base_rate=0.55, seed=404, wow_scale=1.15)
    n_main = len(main_dark)

    # 2) Synchronized eerie quarter-tone flat & reverse-grain phantom double (-0.65 st)
    ghost_flat = pitch_shift_stft(main_dark, semitones=-0.65, sr=sr)
    ghost_rev = reverse_ghost_grains(ghost_flat, sr=sr, grain_sec=2.7)
    sos_ghost = butter(2, [190, 1700], btype="band", fs=sr, output="sos")
    ghost_layer = sosfilt(sos_ghost, ghost_rev * 0.72 + ghost_flat * 0.28, axis=0)

    # 3) Synchronized distant tritone (+6 st) & cold high harmonic mist
    tritone_mist = pitch_shift_stft(main_dark, semitones=6.0, sr=sr)
    sos_mist = butter(2, [640, 2350], btype="band", fs=sr, output="sos")
    tritone_mist = sosfilt(sos_mist, tritone_mist, axis=0)

    # 4) Subtle octave-below sub dread shadow
    sub_shadow = pitch_shift_stft(main_dark, semitones=-7.0, sr=sr)
    sos_sub = butter(3, [40, 170], btype="band", fs=sr, output="sos")
    sub_layer = sosfilt(sos_sub, sub_shadow, axis=0)

    stem = (
        main_dark * 0.72
        + ghost_layer * 0.42
        + tritone_mist * 0.14
        + sub_layer * 0.34
    )

    # Analog tape saturation + cold 1999 ferric oxide rolloff
    stem = np.tanh(stem * 1.50) / 1.50
    sos_cassette = butter(2, [38, 3100], btype="band", fs=sr, output="sos")
    stem = sosfilt(sos_cassette, stem, axis=0)
    # Scoop a touch of warm lower-mid thickness (~310 Hz) for colder concrete acoustics
    b_n, a_n = iirnotch(310.0, 1.3, fs=sr)
    stem = stem * 0.65 + lfilter(b_n, a_n, stem, axis=0) * 0.35

    # Subtle periodic tape flutter amplitude sag (slow breathing instability)
    t_arr = np.arange(n_main, dtype=np.float64) / sr
    loop_est = (n_main - 5.0 * sr) / sr
    flutter_amp = 1.0 - 0.12 * (0.5 + 0.5 * np.sin(2 * np.pi * (5.0 / loop_est) * t_arr))[:, None]
    stem *= flutter_amp

    # 5) Concrete stairwell dark reverb (wrap tail onto head for seamless loop)
    wet_full = concrete_corridor_reverb(stem, sr=sr)
    wet_body = wet_full[:n_main].copy()
    wet_tail = wet_full[n_main:]
    tail_len = min(len(wet_tail), n_main)
    wet_body[:tail_len] += wet_tail[:tail_len]

    mix = stem * 0.48 + wet_body * 0.68

    # 6) Subtle cold midnight corridor draft & tape dust (clean, restrained)
    rng = np.random.default_rng(19991127)
    noise = np.stack([rng.standard_normal(n_main), rng.standard_normal(n_main)], axis=1)
    sos_air = butter(2, [105, 440], btype="band", fs=sr, output="sos")
    air = sosfilt(sos_air, noise, axis=0)
    breath = 0.55 + 0.45 * np.sin(2 * np.pi * (6.0 / (n_main / sr)) * t_arr)[:, None]
    air = air * breath * 0.024

    sos_hiss = butter(1, [850, 2900], btype="band", fs=sr, output="sos")
    hiss = sosfilt(sos_hiss, noise, axis=0) * 0.004

    mix = mix + air + hiss

    # 7) Seamless 5.0s equal-power crossfade loop
    xf = int(5.0 * sr)
    loop_len = n_main - xf
    out = mix[:loop_len].copy()
    theta = np.linspace(0.0, np.pi / 2.0, xf)[:, None]
    out[:xf] = mix[:xf] * np.sin(theta) + mix[loop_len:] * np.cos(theta)

    # Clean sub-28Hz DC & normalize to -16 dBFS RMS (in-app GainNode scales final mix level)
    sos_dc = butter(2, 28, btype="high", fs=sr, output="sos")
    out = sosfilt(sos_dc, out, axis=0)
    rms = np.sqrt(np.mean(out**2))
    out *= (10 ** (-16.0 / 20.0)) / (rms + 1e-9)
    peak = np.max(np.abs(out))
    if peak > 0.78:
        out *= 0.78 / peak

    with tempfile.TemporaryDirectory() as td:
        tmp_wav = os.path.join(td, "out.wav")
        sf.write(tmp_wav, out, sr, subtype="PCM_24")
        subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-i", tmp_wav, "-codec:a", "libmp3lame", "-b:a", "128k", OUT_MP3],
            check=True,
        )
    print(
        f"Generated {OUT_MP3} | dur={len(out)/sr:.2f}s | peak={np.max(np.abs(out)):.3f} | size={os.path.getsize(OUT_MP3)/1024:.1f} KiB"
    )


if __name__ == "__main__":
    main()

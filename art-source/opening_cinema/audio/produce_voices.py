#!/usr/bin/env python3
"""
Produce final 3 ultra-restrained 1999 Chinese 35mm cinema dialogue lines for
《幸福里 404》 Opening Cinema, strictly aligned to `storyboard.json`:
  - shot_07 (29.4-32.8s): 老周 — 「……六月三十号那个勾，早该划掉了。」
  - shot_13 (56.8-60.9s): 何所长 — 「老周没回来。单子上的名字，所里已经替你填好了。」
  - shot_15 (67.3-70.6s): 何所长 — 「照着夹板上写的做，别自己拿主意。」

Uses Microsoft Edge Neural Chinese TTS (`edge-tts`) + purely non-generative FFmpeg
1999 35mm optical-track & small-office boom-mic EQ/dynamics/subtle-reflection chain.
ZERO oscillators, ZERO procedural noise synthesis.
"""

from __future__ import annotations

import asyncio
import json
import re
import subprocess
import tempfile
from pathlib import Path

import edge_tts

AUDIO_DIR = Path(__file__).resolve().parent
VOICES_DIR = AUDIO_DIR / "voices"
VOICES_DIR.mkdir(parents=True, exist_ok=True)

# Clean non-metallic 1999 35mm optical-soundtrack boom-mic chains:
# - Strips harsh digital sibilants (>3.2-3.5 kHz) and sub-rumble (<130 Hz)
# - Gentle chest warmth (210-250 Hz) + optical midrange focus (1.1 kHz)
# - Subtle non-ringing wooden office early reflections (low wet decays 0.09/0.05/0.025)
# - Soft analog tanh optical-track saturation + smooth dynamic control
ACOUSTIC_CHAINS: dict[str, str] = {
    "lao_zhou_duty_murmur": (
        "highpass=f=135:poles=2,"
        "lowpass=f=2950:poles=2,"
        "equalizer=f=215:t=q:w=1.15:g=2.6,"
        "equalizer=f=900:t=q:w=1.3:g=1.0,"
        "equalizer=f=2300:t=q:w=1.4:g=-4.8,"
        "aecho=0.92:0.88:13|29|53:0.10|0.06|0.03,"
        "acompressor=threshold=-24dB:ratio=2.6:attack=10:release=140:makeup=1.5,"
        "asoftclip=type=tanh:threshold=0.72,"
        "loudnorm=I=-20:TP=-2.0:LRA=8,"
        "alimiter=limit=0.85"
    ),
    "director_he_office_boom": (
        "highpass=f=135:poles=2,"
        "lowpass=f=3400:poles=2,"
        "equalizer=f=245:t=q:w=1.1:g=2.4,"
        "equalizer=f=1150:t=q:w=1.35:g=1.2,"
        "equalizer=f=2750:t=q:w=1.5:g=-4.5,"
        "aecho=0.93:0.89:15|33|59:0.09|0.05|0.025,"
        "acompressor=threshold=-22dB:ratio=2.8:attack=9:release=125:makeup=1.8,"
        "asoftclip=type=tanh:threshold=0.75,"
        "loudnorm=I=-18:TP=-1.8:LRA=8,"
        "alimiter=limit=0.87"
    ),
}

VOICE_SPECS = [
    {
        "id": "shot07_lao_zhou",
        "shotId": "shot_07",
        "speaker": "老周",
        "storyboardStartSec": 29.4,
        "storyboardEndSec": 32.8,
        "voice": "zh-CN-YunxiNeural",
        "rate": "-12%",
        "pitch": "-12Hz",
        "acoustic": "lao_zhou_duty_murmur",
        "text": "六月三十号那个勾，|0.30|早该划掉了。",
    },
    {
        "id": "shot13_director_he",
        "shotId": "shot_13",
        "speaker": "何所长",
        "storyboardStartSec": 56.8,
        "storyboardEndSec": 60.9,
        "voice": "zh-CN-YunyangNeural",
        "rate": "-4%",
        "pitch": "-8Hz",
        "acoustic": "director_he_office_boom",
        "text": "老周没回来。|0.24|单子上的名字，|0.08|所里已经替你填好了。",
    },
    {
        "id": "shot15_director_he",
        "shotId": "shot_15",
        "speaker": "何所长",
        "storyboardStartSec": 67.3,
        "storyboardEndSec": 70.6,
        "voice": "zh-CN-YunyangNeural",
        "rate": "-8%",
        "pitch": "-8Hz",
        "acoustic": "director_he_office_boom",
        # Display text is 「照着夹板上写的做，别自己拿主意。」; phonetic homophone 「加板」 locks
        # edge-tts Zh-CN-YunyangNeural to exact 1st-tone jiā bǎn (夹板=clipboard) instead of jiǎ bǎn (甲板).
        "displayText": "照着夹板上写的做，别自己拿主意。",
        "text": "照着加板上写的做，|0.22|别自己拿主意。",
    },
]


def split_clauses(text: str) -> list[tuple[str, float]]:
    parts = re.split(r"\|(\d+(?:\.\d+)?)\|", text)
    clauses: list[tuple[str, float]] = []
    i = 0
    while i < len(parts):
        seg = parts[i].strip()
        pause = float(parts[i + 1]) if (i + 1 < len(parts)) else 0.0
        if seg:
            clauses.append((seg, pause))
        i += 2
    return clauses


async def synth_clause(text: str, voice: str, rate: str, pitch: str, out_mp3: Path) -> list[dict]:
    comm = edge_tts.Communicate(
        text=text, voice=voice, rate=rate, pitch=pitch, volume="+0%", boundary="WordBoundary"
    )
    boundaries: list[dict] = []
    with out_mp3.open("wb") as f:
        async for chunk in comm.stream():
            if chunk["type"] == "audio":
                f.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                boundaries.append({
                    "text": chunk.get("text", ""),
                    "offset_sec": round(chunk["offset"] / 1e7, 4),
                    "duration_sec": round(chunk["duration"] / 1e7, 4),
                })
    return boundaries


def probe_duration(path: Path) -> float:
    res = subprocess.run(
        [
            "ffprobe", "-v", "error", "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1", str(path),
        ],
        capture_output=True, text=True, check=True,
    )
    return float(res.stdout.strip())


def build_voice(spec: dict) -> dict:
    out_wav = VOICES_DIR / f"{spec['id']}.wav"
    clauses = split_clauses(spec["text"])
    with tempfile.TemporaryDirectory(prefix="v1999_") as td:
        tmp = Path(td)
        wav_parts: list[Path] = []
        timings: list[dict] = []
        cursor = 0.0

        for idx, (seg_text, pause_sec) in enumerate(clauses):
            mp3_p = tmp / f"c{idx:02d}.mp3"
            wav_p = tmp / f"c{idx:02d}.wav"
            bounds = asyncio.run(synth_clause(seg_text, spec["voice"], spec["rate"], spec["pitch"], mp3_p))
            subprocess.run(
                [
                    "ffmpeg", "-y", "-v", "error", "-i", str(mp3_p),
                    "-af", "silenceremove=start_periods=1:start_threshold=-46dB:stop_periods=-1:stop_duration=0.14:stop_threshold=-46dB",
                    "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", str(wav_p),
                ],
                check=True,
            )
            dur = probe_duration(wav_p)
            for b in bounds:
                timings.append({
                    "clause": idx,
                    "text": b["text"],
                    "start_sec": round(cursor + b["offset_sec"], 4),
                    "end_sec": round(cursor + b["offset_sec"] + b["duration_sec"], 4),
                })
            wav_parts.append(wav_p)
            cursor += dur

            if pause_sec > 0.01:
                sil_p = tmp / f"p{idx:02d}.wav"
                subprocess.run(
                    [
                        "ffmpeg", "-y", "-v", "error",
                        "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono",
                        "-t", f"{pause_sec:.3f}", "-c:a", "pcm_s16le", str(sil_p),
                    ],
                    check=True,
                )
                wav_parts.append(sil_p)
                cursor += pause_sec

        tail_p = tmp / "tail.wav"
        subprocess.run(
            [
                "ffmpeg", "-y", "-v", "error",
                "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono",
                "-t", "0.25", "-c:a", "pcm_s16le", str(tail_p),
            ],
            check=True,
        )
        wav_parts.append(tail_p)

        concat_txt = tmp / "concat.txt"
        concat_txt.write_text("\n".join(f"file '{p.as_posix()}'" for p in wav_parts) + "\n", encoding="utf-8")
        dry_wav = tmp / "dry.wav"
        subprocess.run(
            [
                "ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0",
                "-i", str(concat_txt), "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", str(dry_wav),
            ],
            check=True,
        )

        af_chain = ACOUSTIC_CHAINS[spec["acoustic"]]
        subprocess.run(
            [
                "ffmpeg", "-y", "-v", "error", "-i", str(dry_wav),
                "-af", af_chain, "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", str(out_wav),
            ],
            check=True,
        )

    final_dur = probe_duration(out_wav)
    meta = {
        **spec,
        "output": str(out_wav),
        "duration_sec": round(final_dur, 3),
        "speech_duration_sec": round(cursor, 3),
        "words": timings,
    }
    (VOICES_DIR / f"{spec['id']}.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")
    print(
        f"[voice] {spec['id']:20s} speech={cursor:.2f}s total={final_dur:.2f}s "
        f"(slot {spec['storyboardStartSec']:.1f}-{spec['storyboardEndSec']:.1f}s = "
        f"{spec['storyboardEndSec'] - spec['storyboardStartSec']:.1f}s)",
        flush=True,
    )
    return meta


def main() -> int:
    # Clean up earlier audition takes so voices/ stays crisp
    for old in ("shot07_lao_zhou_yunxi.wav", "shot07_lao_zhou_yunxi.json",
                "shot07_lao_zhou_yunjian.wav", "shot07_lao_zhou_yunjian.json"):
        p = VOICES_DIR / old
        if p.exists():
            p.unlink()

    results = [build_voice(s) for s in VOICE_SPECS]
    (VOICES_DIR / "voices_manifest.json").write_text(
        json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

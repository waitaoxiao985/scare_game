#!/usr/bin/env python3
"""
1999 Chinese Cinema Realistic Voice Generator + Location/Tape-Aging FFmpeg Pipeline.

Uses Microsoft Edge Neural Chinese voices (`edge-tts`) with restrained clause-level pacing
and a purely non-generative FFmpeg acoustic aging chain (indoor early reflections, 1999
film optical/VHS bandwidth limiting, vintage mic EQ, gentle analog compression).
ZERO hand-synthesized noise/oscillators.

Character Presets:
  - director_he : 何所长 (45yo calm, cold, detached power-station chief) -> zh-CN-YunyangNeural
  - lao_zhou    : 老周   (50yo weary, gravelly veteran meter reader)     -> zh-CN-YunjianNeural
  - lao_zhou_alt: 老周备选 (softer tired tone)                            -> zh-CN-YunxiNeural
  - lin_suqiu   : 林素秋 (60+ gentle aged Peking opera actress)          -> zh-CN-XiaoxiaoNeural

Acoustic Presets:
  - 1999_office_boom    : Night-shift office across wooden desk (for Director He)
  - 1999_corridor_damp  : Damp terrazzo hallway echo (distant/recalled voice)
  - 1999_tape_recording : Aged VHS / cassette capstan wow + band-limit (Lao Zhou tape log)

Usage:
  E:\\python3.11\\Scripts\\python.exe synthesize_1999_voice.py ^
      --character director_he ^
      --acoustic 1999_office_boom ^
      --text "老周没回来。|0.45|单子上的名字，|0.22|所里已经替你填好了。" ^
      --output art-source/opening_cinema/.cache/smoke_tts/director_he_test.wav
"""

from __future__ import annotations

import argparse
import asyncio
import json
import re
import subprocess
import tempfile
from pathlib import Path

import edge_tts

CHARACTER_PRESETS: dict[str, dict[str, str]] = {
    "director_he": {
        "voice": "zh-CN-YunyangNeural",
        "rate": "-11%",
        "pitch": "-5Hz",
        "volume": "+0%",
    },
    "lao_zhou": {
        "voice": "zh-CN-YunjianNeural",
        "rate": "-15%",
        "pitch": "-7Hz",
        "volume": "+0%",
    },
    "lao_zhou_alt": {
        "voice": "zh-CN-YunxiNeural",
        "rate": "-14%",
        "pitch": "-8Hz",
        "volume": "+0%",
    },
    "lin_suqiu": {
        "voice": "zh-CN-XiaoxiaoNeural",
        "rate": "-17%",
        "pitch": "-7Hz",
        "volume": "+0%",
    },
}

# Purely non-generative EQ / room-reflection / dynamics / capstan-wow chains
ACOUSTIC_CHAINS: dict[str, str] = {
    "1999_office_boom": (
        "highpass=f=115:poles=2,"
        "lowpass=f=4700:poles=2,"
        "equalizer=f=260:t=q:w=1.2:g=2.2,"
        "equalizer=f=1400:t=q:w=1.3:g=1.6,"
        "equalizer=f=3400:t=q:w=1.6:g=-3.8,"
        "aecho=0.86:0.78:26|52|88:0.20|0.13|0.07,"
        "acompressor=threshold=-20dB:ratio=3.0:attack=8:release=115:makeup=2.2,"
        "loudnorm=I=-18:TP=-1.5:LRA=9,"
        "alimiter=limit=0.89"
    ),
    "1999_corridor_damp": (
        "highpass=f=190:poles=2,"
        "lowpass=f=3500:poles=2,"
        "equalizer=f=480:t=q:w=1.1:g=2.0,"
        "equalizer=f=2800:t=q:w=1.5:g=-4.5,"
        "aecho=0.82:0.74:44|92|158:0.30|0.20|0.11,"
        "acompressor=threshold=-22dB:ratio=3.2:attack=10:release=140:makeup=2.0,"
        "loudnorm=I=-20:TP=-1.5:LRA=9,"
        "alimiter=limit=0.88"
    ),
    "1999_tape_recording": (
        "highpass=f=240:poles=2,"
        "lowpass=f=3050:poles=2,"
        "equalizer=f=1050:t=q:w=1.1:g=3.2,"
        "equalizer=f=2600:t=q:w=1.5:g=-3.5,"
        "vibrato=f=1.4:d=0.032,"
        "aecho=0.88:0.80:22|46:0.15|0.08,"
        "acompressor=threshold=-21dB:ratio=3.8:attack=6:release=95:makeup=2.5,"
        "loudnorm=I=-19:TP=-1.5:LRA=8,"
        "alimiter=limit=0.88"
    ),
    "dry": "loudnorm=I=-18:TP=-1.5:LRA=9,alimiter=limit=0.89",
}


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Synthesize restrained 1999 Chinese dialogue via edge-tts + ffmpeg.")
    p.add_argument("--character", default="director_he", choices=sorted(CHARACTER_PRESETS.keys()))
    p.add_argument("--acoustic", default="1999_office_boom", choices=sorted(ACOUSTIC_CHAINS.keys()))
    p.add_argument("--text", required=True, help="Chinese line; optionally insert pauses like '句一|0.45|句二'.")
    p.add_argument("--output", required=True, help="Output WAV (48kHz stereo) path.")
    p.add_argument("--voice", default=None, help="Override edge-tts voice ShortName.")
    p.add_argument("--rate", default=None, help="Override speaking rate, e.g. '-12%'.")
    p.add_argument("--pitch", default=None, help="Override pitch shift, e.g. '-5Hz'.")
    p.add_argument("--save-dry", default=None, help="Optional path to save unprocessed dry WAV for comparison.")
    p.add_argument("--save-timing", default=None, help="Optional JSON path for clause/word boundary timings (lip-sync!).")
    return p.parse_args()


def split_clauses(text: str) -> list[tuple[str, float]]:
    """Parse 'clause1|0.4|clause2' into [(text, trailing_pause_sec), ...]."""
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


async def synth_clause(
    text: str,
    voice: str,
    rate: str,
    pitch: str,
    volume: str,
    out_mp3: Path,
) -> list[dict]:
    comm = edge_tts.Communicate(
        text=text, voice=voice, rate=rate, pitch=pitch, volume=volume, boundary="WordBoundary"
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
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    return float(res.stdout.strip())


def main() -> int:
    args = parse_args()
    preset = CHARACTER_PRESETS[args.character]
    voice = args.voice or preset["voice"]
    rate = args.rate or preset["rate"]
    pitch = args.pitch or preset["pitch"]
    volume = preset["volume"]

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    clauses = split_clauses(args.text)
    if not clauses:
        raise ValueError("Empty text after parsing clauses.")

    with tempfile.TemporaryDirectory(prefix="tts1999_") as td:
        tmp = Path(td)
        wav_parts: list[Path] = []
        all_timings: list[dict] = []
        cursor = 0.0

        for idx, (seg_text, pause_sec) in enumerate(clauses):
            mp3_p = tmp / f"c{idx:02d}.mp3"
            wav_p = tmp / f"c{idx:02d}.wav"
            bounds = asyncio.run(synth_clause(seg_text, voice, rate, pitch, volume, mp3_p))
            # Trim leading/trailing digital silence slightly so pauses stay crisp & intentional
            subprocess.run(
                [
                    "ffmpeg", "-y", "-v", "error", "-i", str(mp3_p),
                    "-af", "silenceremove=start_periods=1:start_threshold=-48dB:stop_periods=-1:stop_duration=0.18:stop_threshold=-48dB",
                    "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", str(wav_p),
                ],
                check=True,
            )
            dur = probe_duration(wav_p)
            for b in bounds:
                all_timings.append({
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

        # Add 0.25s tail room-decay pad so aecho reflections never clip at end
        tail_p = tmp / "tail.wav"
        subprocess.run(
            [
                "ffmpeg", "-y", "-v", "error",
                "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono",
                "-t", "0.35", "-c:a", "pcm_s16le", str(tail_p),
            ],
            check=True,
        )
        wav_parts.append(tail_p)

        concat_txt = tmp / "concat.txt"
        concat_txt.write_text(
            "\n".join(f"file '{p.as_posix()}'" for p in wav_parts) + "\n",
            encoding="utf-8",
        )
        dry_wav = tmp / "dry.wav"
        subprocess.run(
            [
                "ffmpeg", "-y", "-v", "error",
                "-f", "concat", "-safe", "0", "-i", str(concat_txt),
                "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", str(dry_wav),
            ],
            check=True,
        )

        if args.save_dry:
            dry_out = Path(args.save_dry)
            dry_out.parent.mkdir(parents=True, exist_ok=True)
            dry_out.write_bytes(dry_wav.read_bytes())

        af_chain = ACOUSTIC_CHAINS[args.acoustic]
        subprocess.run(
            [
                "ffmpeg", "-y", "-v", "error",
                "-i", str(dry_wav),
                "-af", af_chain,
                "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", str(out_path),
            ],
            check=True,
        )

    final_dur = probe_duration(out_path)
    if args.save_timing:
        t_out = Path(args.save_timing)
        t_out.parent.mkdir(parents=True, exist_ok=True)
        t_out.write_text(
            json.dumps(
                {
                    "character": args.character,
                    "voice": voice,
                    "rate": rate,
                    "pitch": pitch,
                    "acoustic": args.acoustic,
                    "duration_sec": round(final_dur, 3),
                    "words": all_timings,
                },
                indent=2,
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )

    print(
        f"[tts1999] OK {out_path.name} ({final_dur:.2f}s) "
        f"voice={voice} rate={rate} pitch={pitch} acoustic={args.acoustic}",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

#!/usr/bin/env python3
"""
Non-generative post-processing & packaging script for the 4 Reality Desk Hub
VCR mechanical foley SFX (CC0 1.0 Public Domain real recordings) under
public/audio/sfx/.

All 4 assets originate strictly from per-page verified Freesound CC0 1.0
recordings (containing creativecommons.org/publicdomain/zero/1.0), documented
in docs/AUDIO_SOURCES.md and art-source/audio/cc0_vcr/candidates/vcr_cc0_verified.json.
ZERO synthesis / ZERO oscillators / ZERO procedural noise generation.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CAND = ROOT / "art-source" / "audio" / "cc0_vcr" / "candidates"
OUT = ROOT / "public" / "audio" / "sfx"
SR = 44100

# Verified Freesound CC0 1.0 real recordings
FS_VCR_INSERT = CAND / "vcr_insert_845461.mp3"   # LukaCafuka — S-VHS VTR tape insert & eject (CC0 1.0)
FS_VCR_EJECT = CAND / "vcr_eject_745242.mp3"     # matrixx2k — VCR Stop and Eject (CC0 1.0)
FS_VCR_WRAP = CAND / "vcr_insert_613345.mp3"     # gear_clinkz — 23_INSERTING VHS IN CASE.wav (CC0 1.0)
FS_VCR_REWIND = CAND / "vcr_rewind_837702.mp3"   # telescapes — VHS_Rewind (CC0 1.0)


def run_ffmpeg(inputs: list[Path], filter_complex: str, out_name: str, q: float = 4.0) -> Path:
    out_path = OUT / out_name
    cmd = ["ffmpeg", "-y", "-v", "error"]
    for p in inputs:
        if not p.exists():
            raise FileNotFoundError(f"Missing CC0 source: {p}")
        cmd += ["-i", str(p)]
    cmd += [
        "-filter_complex",
        filter_complex,
        "-map",
        "[out]",
        "-ac",
        "1",
        "-ar",
        str(SR),
        "-c:a",
        "libvorbis",
        "-q:a",
        str(q),
        str(out_path),
    ]
    subprocess.run(cmd, check=True)
    return out_path


def build_vcr_cc0() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    built: list[Path] = []

    # 1. vcr_insert.ogg — real S-VHS VTR cassette insertion + motorized engagement (LukaCafuka #845461, CC0)
    built.append(
        run_ffmpeg(
            [FS_VCR_INSERT],
            (
                "[0:a]atrim=start=0.04:end=1.64,asetpts=PTS-STARTPTS,"
                "highpass=f=65,lowpass=f=12000,"
                "afade=t=in:st=0:d=0.015,afade=t=out:st=1.44:d=0.16,"
                "volume=2.1,alimiter=limit=0.94[out]"
            ),
            "vcr_insert.ogg",
        )
    )

    # 2. vcr_eject.ogg — real VCR mechanical stop & cassette eject slide-out (matrixx2k #745242, CC0)
    built.append(
        run_ffmpeg(
            [FS_VCR_EJECT],
            (
                "[0:a]atrim=start=4.80:end=6.18,asetpts=PTS-STARTPTS,"
                "highpass=f=70,lowpass=f=12000,"
                "afade=t=in:st=0:d=0.015,afade=t=out:st=1.22:d=0.16,"
                "volume=1.95,alimiter=limit=0.94[out]"
            ),
            "vcr_eject.ogg",
        )
    )

    # 3. vcr_wrap_case.ogg — real VHS cassette sliding into sleeve/case & settling (gear_clinkz #613345, CC0)
    built.append(
        run_ffmpeg(
            [FS_VCR_WRAP],
            (
                "[0:a]atrim=start=0.08:end=1.18,asetpts=PTS-STARTPTS,"
                "highpass=f=75,lowpass=f=11000,"
                "afade=t=in:st=0:d=0.012,afade=t=out:st=1.00:d=0.10,"
                "volume=2.3,alimiter=limit=0.94[out]"
            ),
            "vcr_wrap_case.ogg",
        )
    )

    # 4. vcr_rewind.ogg — crisp 0.96s VHS mechanical high-speed tape rewind whirr (telescapes #837702, CC0)
    built.append(
        run_ffmpeg(
            [FS_VCR_REWIND],
            (
                "[0:a]atrim=start=5.12:end=6.08,asetpts=PTS-STARTPTS,"
                "highpass=f=85,lowpass=f=11500,"
                "afade=t=in:st=0:d=0.04,afade=t=out:st=0.80:d=0.16,"
                "volume=2.2,alimiter=limit=0.92[out]"
            ),
            "vcr_rewind.ogg",
        )
    )

    total_bytes = 0
    print(f"Packaged {len(built)} CC0 VCR foley SFX into {OUT}:")
    for p in built:
        sz = p.stat().st_size
        total_bytes += sz
        dur_str = subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(p),
            ],
            text=True,
        ).strip()
        dur = float(dur_str) if dur_str else 0.0
        print(f"  {p.name:24s}  {dur:5.2f}s  {sz / 1024:6.1f} KiB")
    print(f"CC0 VCR TOTAL: {len(built)} files, {total_bytes / 1024:.1f} KiB")


if __name__ == "__main__":
    try:
        build_vcr_cc0()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        sys.exit(1)

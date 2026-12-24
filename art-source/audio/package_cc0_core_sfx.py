#!/usr/bin/env python3
"""
Non-generative post-processing & packaging script for the 14 core physical-foley
CC0 1.0 (Public Domain) real-recorded SFX under public/audio/sfx/.

All 14 assets originate strictly from verified CC0 1.0 real recordings
(Freesound CC0 + Kenney Impact Sounds CC0 + rubberduck 100-cc0-sfx-2 via
Robj1925/free-sfx-library), documented line-by-line in docs/AUDIO_SOURCES.md.
ZERO synthesis / ZERO oscillators / ZERO procedural noise generation.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CAND = ROOT / "art-source" / "audio" / "cc0_foley" / "candidates"
OUT = ROOT / "public" / "audio" / "sfx"
SR = 44100

# Verified CC0 1.0 real recordings
FS_DOOR_CREAK = CAND / "door_creak_1_778462.ogg"        # BlondPanda (CC0 1.0)
FS_FIRE_DOOR = CAND / "fire_door_2_402459.ogg"          # LampEight (CC0 1.0)
FS_DOOR_LATCH = CAND / "door_latch_2_637477.ogg"        # kyles (CC0 1.0)
FS_FLASHLIGHT = CAND / "flashlight_1_690300.ogg"        # Ralph0o7 (CC0 1.0)
FS_KNOCK = CAND / "knock_1_629987.ogg"                  # Flem0527 (CC0 1.0)
FS_COUGH = CAND / "cough_1_743357.ogg"                  # qubodup (CC0 1.0)
FS_FLATLINE = CAND / "flatline_1_182700.ogg"            # qubodup (CC0 1.0)
FS_HEARTBEAT = CAND / "heartbeat_1_547434.ogg"          # RavenWolfProds (CC0 1.0)
FS_FLOOR_CREAK = CAND / "step_creak_2_164523.ogg"       # deleted_user_2104797 (CC0 1.0)

KN_STEP_0 = CAND / "robj_kenney_impactsounds_Audio_footstep_concrete_000.ogg"
KN_STEP_1 = CAND / "robj_kenney_impactsounds_Audio_footstep_concrete_001.ogg"
KN_STEP_2 = CAND / "robj_kenney_impactsounds_Audio_footstep_concrete_002.ogg"
KN_STEP_3 = CAND / "robj_kenney_impactsounds_Audio_footstep_concrete_003.ogg"
KN_HEAVY_0 = CAND / "robj_impact_heavy0.ogg"
RD_WET_01 = CAND / "robj_wet_01.ogg"


def run_ffmpeg(inputs: list[Path], filter_complex: str, out_name: str, channels: int = 1, q: float = 4.0) -> Path:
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
        str(channels),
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


def build_core_cc0() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    built: list[Path] = []

    # 1. door_creak.ogg — genuine eerie wooden door hinge squeak (BlondPanda, Freesound #778462, CC0)
    built.append(
        run_ffmpeg(
            [FS_DOOR_CREAK],
            (
                "[0:a]atrim=start=0.06:end=0.84,asetpts=PTS-STARTPTS,"
                "highpass=f=140,afade=t=in:st=0:d=0.015,afade=t=out:st=0.64:d=0.14,"
                "volume=4.2,alimiter=limit=0.92[out]"
            ),
            "door_creak.ogg",
        )
    )

    # 2. fire_door_hinge.ogg — genuine heavy metal stairwell fire door slow hinge groan (LampEight, Freesound #402459, CC0)
    built.append(
        run_ffmpeg(
            [FS_FIRE_DOOR],
            (
                "[0:a]atrim=start=11.42:end=13.05,asetpts=PTS-STARTPTS,"
                "highpass=f=110,lowpass=f=5600,"
                "afade=t=in:st=0:d=0.03,afade=t=out:st=1.35:d=0.28,"
                "volume=5.2,alimiter=limit=0.92[out]"
            ),
            "fire_door_hinge.ogg",
        )
    )

    # 3. door_latch_clunk.ogg — genuine industrial metal door latch & heavy hallway close (kyles, Freesound #637477, CC0)
    built.append(
        run_ffmpeg(
            [FS_DOOR_LATCH],
            (
                "[0:a]atrim=start=5.16:end=5.78,asetpts=PTS-STARTPTS,"
                "highpass=f=45,afade=t=in:st=0:d=0.006,afade=t=out:st=0.48:d=0.14,"
                "volume=1.45,alimiter=limit=0.94[out]"
            ),
            "door_latch_clunk.ogg",
        )
    )

    # 4. flashlight_click.ogg — genuine mechanical flashlight switch click (Ralph0o7, Freesound #690300, CC0)
    built.append(
        run_ffmpeg(
            [FS_FLASHLIGHT],
            (
                "[0:a]atrim=start=0.00:end=0.16,asetpts=PTS-STARTPTS,"
                "highpass=f=140,afade=t=in:st=0:d=0.002,afade=t=out:st=0.12:d=0.04,"
                "volume=1.65,alimiter=limit=0.94[out]"
            ),
            "flashlight_click.ogg",
        )
    )

    # 5. knock_wood.ogg — single crisp hollow wood door knock (Flem0527, Freesound #629987, CC0)
    # ambientAudio.ts sequences 3 knocks for playKnockDoor / playKnockBackBehindDoor / door_404_hands.
    built.append(
        run_ffmpeg(
            [FS_KNOCK],
            (
                "[0:a]atrim=start=0.10:end=0.31,asetpts=PTS-STARTPTS,"
                "highpass=f=55,afade=t=in:st=0:d=0.003,afade=t=out:st=0.16:d=0.05,"
                "volume=1.95,alimiter=limit=0.95[out]"
            ),
            "knock_wood.ogg",
        )
    )

    # 6. cough_behind_door.ogg — genuine dry slow double cough with subtle behind-door muffling (qubodup, Freesound #743357, CC0)
    built.append(
        run_ffmpeg(
            [FS_COUGH],
            (
                "[0:a]atrim=start=0.02:end=1.38,asetpts=PTS-STARTPTS,"
                "highpass=f=110,lowpass=f=1850,"
                "afade=t=in:st=0:d=0.012,afade=t=out:st=1.18:d=0.18,"
                "volume=1.55,alimiter=limit=0.94[out]"
            ),
            "cough_behind_door.ogg",
        )
    )

    # 7. cardiac_flatline.ogg — muffled chest collapse thud + authentic hospital ECG flatline (Kenney + qubodup #182700, CC0)
    built.append(
        run_ffmpeg(
            [KN_HEAVY_0, FS_FLATLINE],
            (
                "[0:a]lowpass=f=220,volume=1.35[thud];"
                "[1:a]atrim=start=0.00:end=2.76,asetpts=PTS-STARTPTS,"
                "afade=t=in:st=0:d=0.05,afade=t=out:st=1.90:d=0.86,"
                "adelay=55|55,volume=0.82[flat];"
                "[thud][flat]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.94[out]"
            ),
            "cardiac_flatline.ogg",
        )
    )

    # 8. heartbeat_lub.ogg — S1 real stethoscope lub beat (RavenWolfProds, Freesound #547434, CC0)
    built.append(
        run_ffmpeg(
            [FS_HEARTBEAT],
            (
                "[0:a]atrim=start=0.02:end=0.28,asetpts=PTS-STARTPTS,"
                "afade=t=in:st=0:d=0.008,afade=t=out:st=0.20:d=0.06,"
                "volume=1.25,alimiter=limit=0.95[out]"
            ),
            "heartbeat_lub.ogg",
        )
    )

    # 9. heartbeat_dub.ogg — S2 real stethoscope dub beat (RavenWolfProds, Freesound #547434, CC0)
    built.append(
        run_ffmpeg(
            [FS_HEARTBEAT],
            (
                "[0:a]atrim=start=0.31:end=0.54,asetpts=PTS-STARTPTS,"
                "afade=t=in:st=0:d=0.008,afade=t=out:st=0.17:d=0.06,"
                "volume=1.35,alimiter=limit=0.94[out]"
            ),
            "heartbeat_dub.ogg",
        )
    )

    # 10. footstep_concrete.ogg — crisp dry terrazzo concrete footstep (Kenney Impact Sounds, CC0)
    built.append(
        run_ffmpeg(
            [KN_STEP_1],
            (
                "[0:a]highpass=f=60,afade=t=in:st=0:d=0.003,afade=t=out:st=0.18:d=0.06,"
                "volume=1.45,alimiter=limit=0.94[out]"
            ),
            "footstep_concrete.ogg",
        )
    )

    # 11. footstep_damp.ogg — wet damp hallway sole step (rubberduck 100-cc0-sfx-2, CC0)
    built.append(
        run_ffmpeg(
            [RD_WET_01],
            (
                "[0:a]highpass=f=65,lowpass=f=5200,"
                "afade=t=in:st=0:d=0.004,afade=t=out:st=0.24:d=0.08,"
                "volume=1.35,alimiter=limit=0.94[out]"
            ),
            "footstep_damp.ogg",
        )
    )

    # 12. footstep_creak.ogg — floor step landing on genuine creaky floorboard (Kenney + Freesound #164523, CC0)
    built.append(
        run_ffmpeg(
            [KN_STEP_2, FS_FLOOR_CREAK],
            (
                "[0:a]volume=1.05[st];"
                "[1:a]atrim=start=0.07:end=0.54,asetpts=PTS-STARTPTS,highpass=f=130,"
                "afade=t=in:st=0:d=0.01,afade=t=out:st=0.35:d=0.12,adelay=30|30,volume=0.88[crk];"
                "[st][crk]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.94[out]"
            ),
            "footstep_creak.ogg",
        )
    )

    # 13. stomp_heavy.ogg — heavy boot stomp waking sound-activated corridor light (Kenney Impact Sounds, CC0)
    built.append(
        run_ffmpeg(
            [KN_HEAVY_0, KN_STEP_0],
            (
                "[0:a]bass=g=4:f=85,volume=1.45[thud];"
                "[1:a]asetrate=44100*0.80,aresample=44100,volume=1.25[heel];"
                "[thud][heel]amix=inputs=2:duration=longest:normalize=0,"
                "afade=t=in:st=0:d=0.003,afade=t=out:st=0.26:d=0.10,alimiter=limit=0.96[out]"
            ),
            "stomp_heavy.ogg",
        )
    )

    # 14. stair_ascend.ogg — 4 distinct real concrete footsteps ascending stairwell (Kenney Impact Sounds, CC0)
    built.append(
        run_ffmpeg(
            [KN_STEP_0, KN_STEP_1, KN_STEP_2, KN_STEP_3],
            (
                "[0:a]volume=1.35[s1];"
                "[1:a]asetrate=44100*1.04,aresample=44100,adelay=260|260,volume=1.15[s2];"
                "[2:a]asetrate=44100*1.08,aresample=44100,adelay=520|520,volume=0.95[s3];"
                "[3:a]asetrate=44100*1.12,aresample=44100,adelay=780|780,volume=0.78[s4];"
                "[s1][s2][s3][s4]amix=inputs=4:duration=longest:normalize=0,"
                "afade=t=out:st=0.92:d=0.14,alimiter=limit=0.94[out]"
            ),
            "stair_ascend.ogg",
        )
    )

    total_bytes = 0
    print(f"Packaged {len(built)} CC0 core foley SFX into {OUT}:")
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
        print(f"  {p.name:28s}  {dur:5.2f}s  {sz / 1024:6.1f} KiB")
    print(f"CC0 CORE TOTAL: {len(built)} files, {total_bytes / 1024:.1f} KiB")


if __name__ == "__main__":
    try:
        build_core_cc0()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        sys.exit(1)

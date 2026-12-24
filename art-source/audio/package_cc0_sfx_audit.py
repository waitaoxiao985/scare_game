#!/usr/bin/env python3
"""
Non-generative post-processing, precision trimming & loudness packaging script
for the 25 audited CC0 1.0 (Public Domain) real-recorded SFX replacements
under public/audio/sfx/.

Covers:
- 5 rebuilt footsteps & heavy boot stomp (replacing plastic Kenney taps & splashy wet audio)
- 1 warmer wooden door creak (replacing piercing high-frequency squeal)
- 19 physical & electrical foley SFX (replacing Flow Music stem slices with drum/synth artifacts)

Every source recording was verified page-by-page on Freesound to carry
https://creativecommons.org/publicdomain/zero/1.0/ and documented in
docs/AUDIO_SOURCES.md.
ZERO synthesis / ZERO oscillators / ZERO procedural noise generation.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "art-source" / "audio" / "cc0_foley" / "audit_candidates" / "raw"
CAND = ROOT / "art-source" / "audio" / "cc0_foley" / "candidates"
OUT = ROOT / "public" / "audio" / "sfx"
SR = 44100

# Verified CC0 1.0 real recordings
FS_STEP_CONCRETE = RAW / "footstep_concrete_546827.mp3"   # Kinoton (#546827, CC0 1.0)
FS_STEP_DAMP = RAW / "footstep_damp_326543.mp3"           # sqeeeek (#326543, CC0 1.0)
FS_STEP_CREAK = RAW / "footstep_creak_817482.mp3"         # evghenifloca (#817482, CC0 1.0)
FS_STOMP_BOOT = RAW / "stomp_heavy_626742.mp3"            # KerryPeter (#626742, CC0 1.0)
FS_DOOR_CREAK = CAND / "door_creak_3_473794.ogg"          # BennettFilmTeacher (#473794, CC0 1.0)

FS_PAPER_FLIP = RAW / "paper_flip_630019.mp3"             # Flem0527 (#630019, CC0 1.0)
FS_SIGN_CHECK = RAW / "pen_writing_632477.mp3"            # ani_music (#632477, CC0 1.0)
FS_RED_PEN = RAW / "pen_writing_530190.mp3"               # khenshom (#530190, CC0 1.0)
FS_BATT_PICKUP = RAW / "battery_pickup_840869.mp3"        # justamudkip (#840869, CC0 1.0)
FS_LOW_BATT = RAW / "low_battery_warn_582986.mp3"         # oysterqueen (#582986, CC0 1.0)
FS_BATT_DEPLETED = RAW / "battery_depleted_872647.mp3"    # SignatureSoundsOrg (#872647, CC0 1.0)

FS_KEY_PICKUP = RAW / "key_pickup_788310.mp3"             # RealSquink (#788310, CC0 1.0)
FS_PADLOCK_KEY = RAW / "unlock_padlock_553258.mp3"        # NachtmahrTV (#553258, CC0 1.0)
FS_PADLOCK_POP = RAW / "unlock_padlock_632489.mp3"        # ani_music (#632489, CC0 1.0)
FS_BREAKER = RAW / "breaker_throw_139970.mp3"             # jessepash (#139970, CC0 1.0)
FS_BUZZER = RAW / "rule_violation_buzz_581374.mp3"        # Jared_DiCarlo (#581374, CC0 1.0)
FS_WALKIE = RAW / "walkie_squelch_524205.mp3"             # JovianSounds (#524205, CC0 1.0)

FS_IRON_RATTLE = RAW / "locked_iron_rattle_453963.mp3"    # kyles (#453963, CC0 1.0)
FS_WOOD_RATTLE = RAW / "locked_wood_rattle_444704.mp3"    # shelbyshark (#444704, CC0 1.0)
FS_DOOR_THUD = RAW / "door_thud_behind_550427.mp3"        # danielthebanana4 (#550427, CC0 1.0)
FS_SCRATCH_WOOD = RAW / "scratch_behind_door_830466.mp3"  # Wigglesworth (#830466, CC0 1.0)
FS_DEADBOLT = RAW / "deadbolt_click_537740.mp3"           # steeltowngaming (#537740, CC0 1.0)
FS_WARDROBE = RAW / "wardrobe_toggle_661996.mp3"          # giddster (#661996, CC0 1.0)
FS_RADIO_OFF = RAW / "radio_cutoff_753402.mp3"            # LukaCafuka (#753402, CC0 1.0)
FS_ARC_ZAP = RAW / "meter_arc_jolt_512471.mp3"            # michael_grinnell (#512471, CC0 1.0)
FS_ARC_BUZZ = RAW / "meter_arc_jolt_740198.mp3"           # el_boss (#740198, CC0 1.0)


def run_ffmpeg(
    inputs: list[Path],
    filter_complex: str,
    out_name: str,
    q: float = 4.0,
) -> Path:
    out_path = OUT / out_name
    cmd = ["ffmpeg", "-y", "-v", "error"]
    for p in inputs:
        if not p.exists():
            raise FileNotFoundError(f"Missing verified CC0 source: {p}")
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


def build_audited_cc0() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    built: list[Path] = []

    # ------------------------------------------------------------------
    # Group A: Rebuilt Footsteps, Boot Stomp & Warmer Wooden Door Creak (6)
    # ------------------------------------------------------------------

    # 1. footstep_concrete.ogg — warm leather-sole shoe single step on concrete
    built.append(
        run_ffmpeg(
            [FS_STEP_CONCRETE],
            (
                "[0:a]atrim=start=2.55:end=2.87,asetpts=PTS-STARTPTS,"
                "highpass=f=45,lowpass=f=9000,"
                "afade=t=in:st=0:d=0.004,afade=t=out:st=0.24:d=0.08,"
                "volume=2.1,alimiter=limit=0.90[out]"
            ),
            "footstep_concrete.ogg",
        )
    )

    # 2. footstep_damp.ogg — grounded damp corridor step (subtle wet grip + low concrete weight, no splash)
    built.append(
        run_ffmpeg(
            [FS_STEP_DAMP, FS_STEP_CONCRETE],
            (
                "[0:a]atrim=start=1.07:end=1.39,asetpts=PTS-STARTPTS,"
                "highpass=f=65,lowpass=f=5400,"
                "afade=t=in:st=0:d=0.005,afade=t=out:st=0.24:d=0.08,volume=2.05[wet];"
                "[1:a]atrim=start=1.57:end=1.89,asetpts=PTS-STARTPTS,"
                "highpass=f=45,lowpass=f=680,"
                "afade=t=in:st=0:d=0.004,afade=t=out:st=0.24:d=0.08,volume=0.85[body];"
                "[wet][body]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.90[out]"
            ),
            "footstep_damp.ogg",
        )
    )

    # 3. footstep_creak.ogg — cohesive natural wooden floorboard step with subtle warm wood creak
    built.append(
        run_ffmpeg(
            [FS_STEP_CREAK],
            (
                "[0:a]atrim=start=2.04:end=2.54,asetpts=PTS-STARTPTS,"
                "highpass=f=55,lowpass=f=7200,"
                "afade=t=in:st=0:d=0.006,afade=t=out:st=0.38:d=0.12,"
                "volume=2.75,alimiter=limit=0.88[out]"
            ),
            "footstep_creak.ogg",
        )
    )

    # 4. stomp_heavy.ogg — crisp heavy work-boot stomp on hard concrete floor
    built.append(
        run_ffmpeg(
            [FS_STOMP_BOOT],
            (
                "[0:a]atrim=start=2.47:end=2.87,asetpts=PTS-STARTPTS,"
                "highpass=f=38,bass=g=2.5:f=95,"
                "afade=t=in:st=0:d=0.003,afade=t=out:st=0.30:d=0.10,"
                "volume=1.02,alimiter=limit=0.94[out]"
            ),
            "stomp_heavy.ogg",
        )
    )

    # 5. stair_ascend.ogg — 4 distinct natural concrete footsteps fading gradually
    built.append(
        run_ffmpeg(
            [FS_STEP_CONCRETE],
            (
                "[0:a]asplit=4[a1][a2][a3][a4];"
                "[a1]atrim=start=0.61:end=0.93,asetpts=PTS-STARTPTS,highpass=f=45,lowpass=f=8800,"
                "afade=t=in:st=0:d=0.004,afade=t=out:st=0.24:d=0.08,volume=2.05[s1];"
                "[a2]atrim=start=1.57:end=1.89,asetpts=PTS-STARTPTS,highpass=f=45,lowpass=f=8200,"
                "afade=t=in:st=0:d=0.004,afade=t=out:st=0.24:d=0.08,adelay=300|300,volume=1.78[s2];"
                "[a3]atrim=start=2.55:end=2.87,asetpts=PTS-STARTPTS,highpass=f=45,lowpass=f=7600,"
                "afade=t=in:st=0:d=0.004,afade=t=out:st=0.24:d=0.08,adelay=600|600,volume=1.48[s3];"
                "[a4]atrim=start=3.51:end=3.83,asetpts=PTS-STARTPTS,highpass=f=45,lowpass=f=6800,"
                "afade=t=in:st=0:d=0.004,afade=t=out:st=0.24:d=0.08,adelay=900|900,volume=1.18[s4];"
                "[s1][s2][s3][s4]amix=inputs=4:duration=longest:normalize=0,alimiter=limit=0.90[out]"
            ),
            "stair_ascend.ogg",
        )
    )

    # 6. door_creak.ogg — warm, eerie textured old timber door creak (non-piercing)
    built.append(
        run_ffmpeg(
            [FS_DOOR_CREAK],
            (
                "[0:a]atrim=start=0.30:end=1.14,asetpts=PTS-STARTPTS,"
                "highpass=f=110,lowpass=f=3200,"
                "afade=t=in:st=0:d=0.025,afade=t=out:st=0.68:d=0.16,"
                "volume=2.15,alimiter=limit=0.88[out]"
            ),
            "door_creak.ogg",
        )
    )

    # ------------------------------------------------------------------
    # Group B: 19 Audited CC0 1.0 Physical & Electrical Foley SFX
    # ------------------------------------------------------------------

    # 7. paper_flip.ogg — crisp single sheet page turn on clipboard
    built.append(
        run_ffmpeg(
            [FS_PAPER_FLIP],
            (
                "[0:a]atrim=start=0.06:end=0.56,asetpts=PTS-STARTPTS,"
                "highpass=f=180,lowpass=f=10500,"
                "afade=t=in:st=0:d=0.008,afade=t=out:st=0.38:d=0.12,"
                "volume=7.2,alimiter=limit=0.88[out]"
            ),
            "paper_flip.ogg",
        )
    )

    # 8. sign_check.ogg — crisp quick pen/pencil check-mark strokes on paper
    built.append(
        run_ffmpeg(
            [FS_SIGN_CHECK],
            (
                "[0:a]atrim=start=0.03:end=0.53,asetpts=PTS-STARTPTS,"
                "highpass=f=220,lowpass=f=9500,"
                "afade=t=in:st=0:d=0.006,afade=t=out:st=0.41:d=0.09,"
                "volume=1.65,alimiter=limit=0.88[out]"
            ),
            "sign_check.ogg",
        )
    )

    # 9. red_pen_scratch.ogg — vigorous marker/pen scribbling on rough paper
    built.append(
        run_ffmpeg(
            [FS_RED_PEN],
            (
                "[0:a]atrim=start=2.05:end=2.98,asetpts=PTS-STARTPTS,"
                "highpass=f=220,lowpass=f=9500,"
                "afade=t=in:st=0:d=0.012,afade=t=out:st=0.78:d=0.15,"
                "volume=2.0,alimiter=limit=0.88[out]"
            ),
            "red_pen_scratch.ogg",
        )
    )

    # 10. battery_pickup.ogg — crisp real battery compartment slide & snap-in click
    built.append(
        run_ffmpeg(
            [FS_BATT_PICKUP],
            (
                "[0:a]atrim=start=4.18:end=4.64,asetpts=PTS-STARTPTS,"
                "highpass=f=120,lowpass=f=11000,"
                "afade=t=in:st=0:d=0.005,afade=t=out:st=0.36:d=0.10,"
                "volume=2.65,alimiter=limit=0.90[out]"
            ),
            "battery_pickup.ogg",
        )
    )

    # 11. low_battery_warn.ogg — clean retro-warm descending low-battery warning tone
    built.append(
        run_ffmpeg(
            [FS_LOW_BATT],
            (
                "[0:a]atrim=start=0.00:end=0.38,asetpts=PTS-STARTPTS,"
                "highpass=f=160,lowpass=f=3200,"
                "afade=t=in:st=0:d=0.006,afade=t=out:st=0.31:d=0.07,"
                "volume=0.82,alimiter=limit=0.86[out]"
            ),
            "low_battery_warn.ogg",
        )
    )

    # 12. battery_depleted.ogg — chunky vintage mechanical/electronic power-off switch click
    built.append(
        run_ffmpeg(
            [FS_BATT_DEPLETED],
            (
                "[0:a]atrim=start=0.02:end=0.52,asetpts=PTS-STARTPTS,"
                "highpass=f=55,lowpass=f=9000,"
                "afade=t=in:st=0:d=0.003,afade=t=out:st=0.38:d=0.12,"
                "volume=1.22,alimiter=limit=0.90[out]"
            ),
            "battery_depleted.ogg",
        )
    )

    # 13. key_pickup.ogg — crisp real brass keys grabbed & jingled
    built.append(
        run_ffmpeg(
            [FS_KEY_PICKUP],
            (
                "[0:a]atrim=start=0.28:end=0.88,asetpts=PTS-STARTPTS,"
                "highpass=f=240,lowpass=f=12500,"
                "afade=t=in:st=0:d=0.008,afade=t=out:st=0.48:d=0.12,"
                "volume=4.6,alimiter=limit=0.90[out]"
            ),
            "key_pickup.ogg",
        )
    )

    # 14. unlock_padlock.ogg — padlock key turn click + crisp steel shackle pop
    built.append(
        run_ffmpeg(
            [FS_PADLOCK_KEY, FS_PADLOCK_POP],
            (
                "[0:a]atrim=start=0.28:end=0.60,asetpts=PTS-STARTPTS,"
                "highpass=f=180,lowpass=f=11000,"
                "afade=t=in:st=0:d=0.006,afade=t=out:st=0.25:d=0.07,volume=1.45[key];"
                "[1:a]atrim=start=0.00:end=0.21,asetpts=PTS-STARTPTS,"
                "highpass=f=160,lowpass=f=12000,"
                "afade=t=in:st=0:d=0.002,afade=t=out:st=0.15:d=0.06,adelay=240|240,volume=2.95[pop];"
                "[key][pop]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.92[out]"
            ),
            "unlock_padlock.ogg",
        )
    )

    # 15. breaker_throw.ogg — heavy industrial circuit breaker lever throw + transformer hum kick-in
    built.append(
        run_ffmpeg(
            [FS_BREAKER],
            (
                "[0:a]atrim=start=1.28:end=2.48,asetpts=PTS-STARTPTS,"
                "highpass=f=45,lowpass=f=10500,"
                "afade=t=in:st=0:d=0.005,afade=t=out:st=0.86:d=0.34,"
                "volume=1.10,alimiter=limit=0.92[out]"
            ),
            "breaker_throw.ogg",
        )
    )

    # 16. rule_violation_buzz.ogg — ominous vintage analog low-mid electrical error buzzer
    built.append(
        run_ffmpeg(
            [FS_BUZZER],
            (
                "[0:a]atrim=start=1.28:end=1.96,asetpts=PTS-STARTPTS,"
                "highpass=f=85,lowpass=f=3600,"
                "afade=t=in:st=0:d=0.012,afade=t=out:st=0.52:d=0.16,"
                "volume=2.55,alimiter=limit=0.88[out]"
            ),
            "rule_violation_buzz.ogg",
        )
    )

    # 17. walkie_squelch.ogg — crisp vintage walkie-talkie PTT radio static squelch
    built.append(
        run_ffmpeg(
            [FS_WALKIE],
            (
                "[0:a]atrim=start=0.00:end=0.34,asetpts=PTS-STARTPTS,"
                "highpass=f=260,lowpass=f=6800,"
                "afade=t=in:st=0:d=0.003,afade=t=out:st=0.27:d=0.07,"
                "volume=1.75,alimiter=limit=0.88[out]"
            ),
            "walkie_squelch.ogg",
        )
    )

    # 18. locked_iron_rattle.ogg — heavy resonant locked metal door handle rattling
    built.append(
        run_ffmpeg(
            [FS_IRON_RATTLE],
            (
                "[0:a]atrim=start=5.65:end=6.48,asetpts=PTS-STARTPTS,"
                "highpass=f=65,lowpass=f=9800,"
                "afade=t=in:st=0:d=0.008,afade=t=out:st=0.69:d=0.14,"
                "volume=1.22,alimiter=limit=0.90[out]"
            ),
            "locked_iron_rattle.ogg",
        )
    )

    # 19. locked_wood_rattle.ogg — urgent locked wooden door knob rattling
    built.append(
        run_ffmpeg(
            [FS_WOOD_RATTLE],
            (
                "[0:a]atrim=start=1.74:end=2.42,asetpts=PTS-STARTPTS,"
                "highpass=f=60,lowpass=f=8500,"
                "afade=t=in:st=0:d=0.008,afade=t=out:st=0.55:d=0.13,"
                "volume=3.05,alimiter=limit=0.90[out]"
            ),
            "locked_wood_rattle.ogg",
        )
    )

    # 20. door_thud_behind.ogg — heavy hollow muffled thudding from behind closed door
    built.append(
        run_ffmpeg(
            [FS_DOOR_THUD],
            (
                "[0:a]atrim=start=0.00:end=1.06,asetpts=PTS-STARTPTS,"
                "highpass=f=35,lowpass=f=2400,"
                "afade=t=in:st=0:d=0.004,afade=t=out:st=0.89:d=0.17,"
                "volume=1.0,alimiter=limit=0.94[out]"
            ),
            "door_thud_behind.ogg",
        )
    )

    # 21. scratch_behind_door.ogg — chilling single fingernails/claws scrape on wood door
    built.append(
        run_ffmpeg(
            [FS_SCRATCH_WOOD],
            (
                "[0:a]atrim=start=3.34:end=3.82,asetpts=PTS-STARTPTS,"
                "highpass=f=220,lowpass=f=7800,"
                "afade=t=in:st=0:d=0.015,afade=t=out:st=0.38:d=0.10,"
                "volume=4.8,alimiter=limit=0.88[out]"
            ),
            "scratch_behind_door.ogg",
        )
    )

    # 22. deadbolt_click.ogg — crisp heavy metal deadbolt lock snapping shut
    built.append(
        run_ffmpeg(
            [FS_DEADBOLT],
            (
                "[0:a]atrim=start=2.94:end=3.34,asetpts=PTS-STARTPTS,"
                "highpass=f=90,lowpass=f=11000,"
                "afade=t=in:st=0:d=0.004,afade=t=out:st=0.31:d=0.09,"
                "volume=2.25,alimiter=limit=0.90[out]"
            ),
            "deadbolt_click.ogg",
        )
    )

    # 23. wardrobe_toggle.ogg — hollow metal locker/wardrobe door shut & latch rattle
    built.append(
        run_ffmpeg(
            [FS_WARDROBE],
            (
                "[0:a]atrim=start=2.95:end=3.65,asetpts=PTS-STARTPTS,"
                "highpass=f=65,lowpass=f=9500,"
                "afade=t=in:st=0:d=0.008,afade=t=out:st=0.56:d=0.14,"
                "volume=2.1,alimiter=limit=0.90[out]"
            ),
            "wardrobe_toggle.ogg",
        )
    )

    # 24. radio_cutoff.ogg — vintage analog radio static abruptly cut off by mechanical switch click
    built.append(
        run_ffmpeg(
            [FS_RADIO_OFF],
            (
                "[0:a]atrim=start=1.72:end=2.74,asetpts=PTS-STARTPTS,"
                "highpass=f=180,lowpass=f=7200,"
                "afade=t=in:st=0:d=0.025,afade=t=out:st=0.94:d=0.08,"
                "volume=1.35,alimiter=limit=0.90[out]"
            ),
            "radio_cutoff.ogg",
        )
    )

    # 25. meter_arc_jolt.ogg — violent electrical spark snap + high-voltage arc buzz tail
    built.append(
        run_ffmpeg(
            [FS_ARC_ZAP, FS_ARC_BUZZ],
            (
                "[0:a]atrim=start=0.00:end=0.23,asetpts=PTS-STARTPTS,"
                "highpass=f=120,lowpass=f=12000,volume=1.38[zap];"
                "[1:a]atrim=start=0.40:end=1.08,asetpts=PTS-STARTPTS,"
                "highpass=f=140,lowpass=f=9500,"
                "afade=t=in:st=0:d=0.015,afade=t=out:st=0.44:d=0.24,"
                "adelay=35|35,volume=4.6[arc];"
                "[zap][arc]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.92[out]"
            ),
            "meter_arc_jolt.ogg",
        )
    )

    total_bytes = 0
    print(f"Packaged {len(built)} audited CC0 1.0 SFX into {OUT}:")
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
    print(f"AUDITED CC0 TOTAL: {len(built)} files, {total_bytes / 1024:.1f} KiB")


if __name__ == "__main__":
    try:
        build_audited_cc0()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        sys.exit(1)

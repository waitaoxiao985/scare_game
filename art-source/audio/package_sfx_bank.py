#!/usr/bin/env python3
"""
Non-generative post-processing & packaging script for the 39 Flow Music (Lyria 4)
horror SFX samples under public/audio/sfx/.

HARD REDLINE:
- 100% of audio waveforms originate strictly from local Flow Music (Lyria 4)
  downloaded clips and separated stems under art-source/audio/.
- ZERO audio generators (no sine/anoisesrc/procedural synthesis).
- ffmpeg is used strictly for slicing, stem layering, EQ shaping, pitch/speed
  shaping, equal-power seamless looping, fade de-clicking, and loudness normalization.
"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "art-source" / "audio"
OUT = ROOT / "public" / "audio" / "sfx"

# Verified Flow Music (Lyria 4) local masters & separated stems
P1_DRUMS = SRC / "flowmusic_sfx/pack1_electric/stems/industrial-foley-collage_53ba4197_drums.m4a"
P1_OTHER = SRC / "flowmusic_sfx/pack1_electric/stems/industrial-foley-collage_53ba4197_other.m4a"
P2_DRUMS = SRC / "flowmusic_sfx/pack2_steps_paper/stems/stairwell-midnight_91c64c63_drums.m4a"
P3_DRUMS = SRC / "flowmusic_sfx/pack3_doors/stems/haunted-corridor_4bd09daf_drums.m4a"
P4_BASS = SRC / "flowmusic_sfx/pack4_ghost_voices/stems/haunted-backstage_fbcf7154_bass.m4a"
P5_DRUMS = SRC / "flowmusic_sfx/pack5_stingers/stems/shattered-talisman_916c6598_drums.m4a"
P5_BASS = SRC / "flowmusic_sfx/pack5_stingers/stems/shattered-talisman_916c6598_bass.m4a"
P5_VOCALS = SRC / "flowmusic_sfx/pack5_stingers/stems/shattered-talisman_916c6598_vocals.m4a"
P6_DRUMS = SRC / "flowmusic_sfx/pack6_heartbeat_ecg/stems/terminal-flatline_9a90f470_drums.m4a"
P7_FULL = SRC / "flowmusic_sfx/pack7_creak_flatline/cold-iron-flatline_214cc2e2.m4a"
P8_BREATH = SRC / "flowmusic_sfx/pack8_breath_whisper/closeted-breath_cfe7bbd6.m4a"

F1_DRUMS = SRC / "flowmusic_1f_4f/f1_duty/stems/late-midnight-1999_256fba4a_drums.m4a"
F6_OTHER = SRC / "flowmusic_5f_7f/f6_404_radio/stems/late-broadcast_17e907c5_other.m4a"
F7_BASS = SRC / "flowmusic_5f_7f/f7_rooftop/stems/midnight-transformer_8b958d44_bass.m4a"
F7_DRUMS = SRC / "flowmusic_5f_7f/f7_rooftop/stems/midnight-transformer_8b958d44_drums.m4a"
F7_OTHER = SRC / "flowmusic_5f_7f/f7_rooftop/stems/midnight-transformer_8b958d44_other.m4a"

SR = 44100


def run_ffmpeg(inputs: list[Path], filter_complex: str, out_name: str, channels: int = 1, q: float = 3.5) -> Path:
    out_path = OUT / out_name
    cmd = ["ffmpeg", "-y", "-v", "error"]
    for p in inputs:
        if not p.exists():
            raise FileNotFoundError(f"Missing Flow Music source: {p}")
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


def build_all() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    built: list[Path] = []

    # 1. corridor_hum_loop.ogg — seamless 6.0s equal-power loop from 50Hz rooftop transformer bass stem
    # Crossfade last 1.0s into first 1.0s so start & end stitch seamlessly with zero click.
    built.append(
        run_ffmpeg(
            [F7_BASS],
            (
                "[0:a]atrim=start=2.0:end=9.0,asetpts=PTS-STARTPTS,"
                "highpass=f=32,lowpass=f=220,asplit=2[a][b];"
                "[a]atrim=start=0.0:end=6.0,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=1.0:curve=hsin[main];"
                "[b]atrim=start=6.0:end=7.0,asetpts=PTS-STARTPTS,afade=t=out:st=0:d=1.0:curve=hsin[tail];"
                "[main][tail]amix=inputs=2:duration=first:normalize=0,"
                "volume=1.35,alimiter=limit=0.82[out]"
            ),
            "corridor_hum_loop.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 2. door_transition_bed.ogg — 3.0s building sub-hum + close cold exhale
    built.append(
        run_ffmpeg(
            [P4_BASS, P8_BREATH],
            (
                "[0:a]atrim=start=11.8:end=14.8,asetpts=PTS-STARTPTS,lowpass=f=240,volume=0.85[sub];"
                "[1:a]atrim=start=5.15:end=6.95,asetpts=PTS-STARTPTS,lowpass=f=680,highpass=f=90,"
                "adelay=250|250,volume=0.35[br];"
                "[sub][br]amix=inputs=2:duration=first:normalize=0,"
                "afade=t=in:st=0:d=0.25,afade=t=out:st=2.55:d=0.45,alimiter=limit=0.88[out]"
            ),
            "door_transition_bed.ogg",
            channels=2,
            q=3.5,
        )
    )

    # 3. flashlight_click.ogg — crisp iron-shell flashlight mechanical switch click
    built.append(
        run_ffmpeg(
            [P1_DRUMS],
            (
                "[0:a]atrim=start=16.80:end=16.96,asetpts=PTS-STARTPTS,"
                "highpass=f=280,afade=t=in:st=0:d=0.004,afade=t=out:st=0.11:d=0.05,"
                "volume=1.8,alimiter=limit=0.92[out]"
            ),
            "flashlight_click.ogg",
            channels=1,
            q=4.0,
        )
    )

    # 4. stomp_heavy.ogg — heavy corridor stomp (wakes sound-activated light)
    built.append(
        run_ffmpeg(
            [P2_DRUMS],
            (
                "[0:a]atrim=start=4.78:end=5.26,asetpts=PTS-STARTPTS,"
                "lowpass=f=1800,bass=g=4:f=95,"
                "afade=t=in:st=0:d=0.005,afade=t=out:st=0.36:d=0.12,"
                "volume=1.35,alimiter=limit=0.95[out]"
            ),
            "stomp_heavy.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 5. footstep_concrete.ogg — crisp 1999 terrazzo concrete heel tap
    built.append(
        run_ffmpeg(
            [P2_DRUMS],
            (
                "[0:a]atrim=start=1.03:end=1.30,asetpts=PTS-STARTPTS,"
                "highpass=f=65,afade=t=in:st=0:d=0.004,afade=t=out:st=0.19:d=0.08,"
                "volume=1.4,alimiter=limit=0.92[out]"
            ),
            "footstep_concrete.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 6. footstep_damp.ogg — muted wet-sole damp corridor step
    built.append(
        run_ffmpeg(
            [P2_DRUMS],
            (
                "[0:a]atrim=start=6.78:end=7.08,asetpts=PTS-STARTPTS,"
                "lowpass=f=1450,equalizer=f=950:t=q:w=1.8:g=5,"
                "afade=t=in:st=0:d=0.005,afade=t=out:st=0.22:d=0.08,"
                "volume=1.35,alimiter=limit=0.92[out]"
            ),
            "footstep_damp.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 7. footstep_creak.ogg — hollow floorboard / corridor step with resonant tail
    built.append(
        run_ffmpeg(
            [P2_DRUMS],
            (
                "[0:a]atrim=start=2.78:end=3.32,asetpts=PTS-STARTPTS,"
                "highpass=f=70,afade=t=in:st=0:d=0.005,afade=t=out:st=0.40:d=0.14,"
                "volume=1.35,alimiter=limit=0.92[out]"
            ),
            "footstep_creak.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 8. stair_ascend.ogg — 4 rhythmic ascending concrete stairwell footsteps
    built.append(
        run_ffmpeg(
            [P2_DRUMS],
            (
                "[0:a]asplit=4[s1][s2][s3][s4];"
                "[s1]atrim=start=1.03:end=1.28,asetpts=PTS-STARTPTS,afade=t=out:st=0.19:d=0.06,volume=1.2[a1];"
                "[s2]atrim=start=4.79:end=5.06,asetpts=PTS-STARTPTS,asetrate=44100*1.06,aresample=44100,afade=t=out:st=0.19:d=0.06,adelay=250|250,volume=1.0[a2];"
                "[s3]atrim=start=6.78:end=7.04,asetpts=PTS-STARTPTS,asetrate=44100*1.11,aresample=44100,afade=t=out:st=0.18:d=0.06,adelay=500|500,volume=0.85[a3];"
                "[s4]atrim=start=2.78:end=3.08,asetpts=PTS-STARTPTS,asetrate=44100*1.16,aresample=44100,afade=t=out:st=0.20:d=0.06,adelay=750|750,volume=0.70[a4];"
                "[a1][a2][a3][a4]amix=inputs=4:duration=longest:normalize=0,alimiter=limit=0.92[out]"
            ),
            "stair_ascend.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 9. paper_flip.ogg — dry clipboard paper rustle & page turn
    built.append(
        run_ffmpeg(
            [P7_FULL],
            (
                "[0:a]atrim=start=115.58:end=115.96,asetpts=PTS-STARTPTS,"
                "highpass=f=650,lowpass=f=7200,"
                "afade=t=in:st=0:d=0.015,afade=t=out:st=0.28:d=0.10,"
                "volume=2.8,alimiter=limit=0.90[out]"
            ),
            "paper_flip.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 10. sign_check.ogg — brisk checkmark scratch & crisp pen tap on clipboard
    built.append(
        run_ffmpeg(
            [P1_DRUMS, P7_FULL],
            (
                "[0:a]atrim=start=17.34:end=17.46,asetpts=PTS-STARTPTS,highpass=f=900,volume=1.1[tap];"
                "[1:a]atrim=start=116.08:end=116.36,asetpts=PTS-STARTPTS,highpass=f=1100,adelay=55|55,volume=2.6[scr];"
                "[tap][scr]amix=inputs=2:duration=longest:normalize=0,"
                "afade=t=in:st=0:d=0.005,afade=t=out:st=0.24:d=0.08,alimiter=limit=0.90[out]"
            ),
            "sign_check.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 11. red_pen_scratch.ogg — rapid ballpoint pen strokes on wooden clipboard paper (~0.48s)
    built.append(
        run_ffmpeg(
            [F1_DRUMS, P7_FULL],
            (
                "[0:a]atrim=start=4.64:end=4.74,asetpts=PTS-STARTPTS,highpass=f=1600,asplit=2[t1][t2];"
                "[1:a]atrim=start=115.60:end=115.86,asetpts=PTS-STARTPTS,highpass=f=1400,asplit=2[p1][p2];"
                "[t1]volume=0.85[s1];"
                "[p1]atrim=start=0.0:end=0.11,asetpts=PTS-STARTPTS,adelay=95|95,volume=2.5[s2];"
                "[t2]asetrate=44100*1.12,aresample=44100,adelay=215|215,volume=0.80[s3];"
                "[p2]atrim=start=0.04:end=0.18,asetpts=PTS-STARTPTS,asetrate=44100*1.08,aresample=44100,adelay=320|320,volume=2.4[s4];"
                "[s1][s2][s3][s4]amix=inputs=4:duration=longest:normalize=0,"
                "afade=t=out:st=0.40:d=0.09,alimiter=limit=0.90[out]"
            ),
            "red_pen_scratch.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 12. battery_pickup.ogg — spring-clip metallic snap + brass confirm clink
    built.append(
        run_ffmpeg(
            [P1_DRUMS, P1_OTHER],
            (
                "[0:a]atrim=start=17.50:end=17.64,asetpts=PTS-STARTPTS,highpass=f=350,volume=1.35[snap];"
                "[1:a]atrim=start=10.76:end=11.08,asetpts=PTS-STARTPTS,highpass=f=650,adelay=60|60,volume=1.8[clink];"
                "[snap][clink]amix=inputs=2:duration=longest:normalize=0,"
                "afade=t=out:st=0.28:d=0.10,alimiter=limit=0.92[out]"
            ),
            "battery_pickup.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 13. low_battery_warn.ogg — brittle dying filament crackle & relay sputter
    built.append(
        run_ffmpeg(
            [F7_OTHER, P1_DRUMS],
            (
                "[0:a]atrim=start=0.04:end=0.30,asetpts=PTS-STARTPTS,bandpass=f=2400:width_type=q:w=1.8,volume=2.2[crk];"
                "[1:a]atrim=start=17.74:end=17.85,asetpts=PTS-STARTPTS,highpass=f=1000,adelay=95|95,volume=0.9[tik];"
                "[crk][tik]amix=inputs=2:duration=longest:normalize=0,"
                "afade=t=in:st=0:d=0.005,afade=t=out:st=0.20:d=0.08,alimiter=limit=0.90[out]"
            ),
            "low_battery_warn.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 14. battery_depleted.ogg — hollow dead switch drop & filament power-down sputter
    built.append(
        run_ffmpeg(
            [P1_DRUMS, F7_OTHER],
            (
                "[0:a]atrim=start=19.14:end=19.38,asetpts=PTS-STARTPTS,lowpass=f=1800,volume=0.85[drop];"
                "[1:a]atrim=start=0.02:end=0.40,asetpts=PTS-STARTPTS,asetrate=44100*0.72,aresample=44100,"
                "lowpass=f=2200,adelay=30|30,volume=1.7[sput];"
                "[drop][sput]amix=inputs=2:duration=longest:normalize=0,"
                "afade=t=out:st=0.34:d=0.12,alimiter=limit=0.92[out]"
            ),
            "battery_depleted.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 15. key_pickup.ogg — vintage brass key metallic jingle
    built.append(
        run_ffmpeg(
            [P1_DRUMS, P1_OTHER],
            (
                "[0:a]atrim=start=17.73:end=17.86,asetpts=PTS-STARTPTS,highpass=f=1400,asetrate=44100*1.45,aresample=44100,asplit=2[k1][k2];"
                "[k2]asetrate=44100*1.18,aresample=44100,adelay=70|70,volume=0.85[k2d];"
                "[1:a]atrim=start=10.74:end=11.16,asetpts=PTS-STARTPTS,highpass=f=1100,asetrate=44100*1.35,aresample=44100,adelay=40|40,volume=1.5[ring];"
                "[k1][k2d][ring]amix=inputs=3:duration=longest:normalize=0,"
                "afade=t=out:st=0.28:d=0.12,alimiter=limit=0.92[out]"
            ),
            "key_pickup.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 16. unlock_padlock.ogg — heavy iron padlock bolt turn & metallic shackle snap
    built.append(
        run_ffmpeg(
            [P1_DRUMS],
            (
                "[0:a]atrim=start=18.28:end=18.70,asetpts=PTS-STARTPTS,"
                "highpass=f=180,afade=t=in:st=0:d=0.005,afade=t=out:st=0.32:d=0.10,"
                "volume=1.65,alimiter=limit=0.94[out]"
            ),
            "unlock_padlock.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 17. breaker_throw.ogg — heavy knife-switch steel slam + spark + rising transformer hum
    built.append(
        run_ffmpeg(
            [P1_DRUMS, F7_OTHER, F7_BASS],
            (
                "[0:a]atrim=start=20.04:end=20.32,asetpts=PTS-STARTPTS,lowpass=f=2400,volume=0.95[slam];"
                "[1:a]atrim=start=0.04:end=0.28,asetpts=PTS-STARTPTS,highpass=f=1200,adelay=25|25,volume=1.6[spark];"
                "[2:a]atrim=start=3.0:end=3.9,asetpts=PTS-STARTPTS,lowpass=f=320,"
                "afade=t=in:st=0:d=0.18,afade=t=out:st=0.62:d=0.28,adelay=110|110,volume=1.25[hum];"
                "[slam][spark][hum]amix=inputs=3:duration=longest:normalize=0,alimiter=limit=0.94[out]"
            ),
            "breaker_throw.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 18. rule_violation_buzz.ogg — harsh electrical violation arc + sub-bass jolt
    built.append(
        run_ffmpeg(
            [F7_OTHER, P5_BASS],
            (
                "[0:a]atrim=start=0.02:end=0.52,asetpts=PTS-STARTPTS,lowpass=f=2600,volume=2.0[arc];"
                "[1:a]atrim=start=21.45:end=22.05,asetpts=PTS-STARTPTS,lowpass=f=240,volume=1.55[sub];"
                "[arc][sub]amix=inputs=2:duration=longest:normalize=0,"
                "afade=t=in:st=0:d=0.006,afade=t=out:st=0.42:d=0.18,alimiter=limit=0.94[out]"
            ),
            "rule_violation_buzz.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 19. walkie_squelch.ogg — narrowband AM static burst + sharp relay click
    built.append(
        run_ffmpeg(
            [P1_DRUMS, F7_OTHER],
            (
                "[0:a]atrim=start=16.80:end=16.86,asetpts=PTS-STARTPTS,highpass=f=1200,volume=1.2[clk];"
                "[1:a]atrim=start=0.02:end=0.26,asetpts=PTS-STARTPTS,bandpass=f=2400:width_type=q:w=2.4,volume=1.7[sta];"
                "[clk][sta]amix=inputs=2:duration=longest:normalize=0,"
                "afade=t=in:st=0:d=0.004,afade=t=out:st=0.20:d=0.05,alimiter=limit=0.90[out]"
            ),
            "walkie_squelch.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 20. knock_wood.ogg — single resonant hollow door knock (multi-knock sequenced in TS)
    built.append(
        run_ffmpeg(
            [F7_DRUMS],
            (
                "[0:a]atrim=start=1.29:end=1.56,asetpts=PTS-STARTPTS,"
                "highpass=f=60,lowpass=f=2600,"
                "afade=t=in:st=0:d=0.004,afade=t=out:st=0.20:d=0.07,"
                "volume=0.95,alimiter=limit=0.94[out]"
            ),
            "knock_wood.ogg",
            channels=1,
            q=4.0,
        )
    )

    # 21. door_creak.ogg — rusty wooden/iron door hinge creak (stick-slip friction from bowed erhu stem pitched down + chatter)
    built.append(
        run_ffmpeg(
            [P5_VOCALS, P1_DRUMS],
            (
                "[0:a]atrim=start=1.10:end=1.60,asetpts=PTS-STARTPTS,"
                "asetrate=44100*0.52,aresample=44100,"
                "vibrato=f=19:d=0.42,tremolo=f=26:d=0.68,"
                "bandpass=f=680:width_type=q:w=3.2,"
                "afade=t=in:st=0:d=0.05,afade=t=out:st=0.58:d=0.25,volume=2.6[crk];"
                "[1:a]atrim=start=17.34:end=17.46,asetpts=PTS-STARTPTS,lowpass=f=900,adelay=40|40,volume=0.45[grit];"
                "[crk][grit]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.92[out]"
            ),
            "door_creak.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 22. fire_door_hinge.ogg — slow heavy rusted steel fire-door groan (~1.2s)
    built.append(
        run_ffmpeg(
            [P5_VOCALS, P3_DRUMS],
            (
                "[0:a]atrim=start=19.85:end=20.55,asetpts=PTS-STARTPTS,"
                "asetrate=44100*0.44,aresample=44100,"
                "vibrato=f=14:d=0.45,tremolo=f=21:d=0.72,"
                "bandpass=f=480:width_type=q:w=3.0,"
                "afade=t=in:st=0:d=0.10,afade=t=out:st=1.05:d=0.38,volume=2.8[groan];"
                "[1:a]atrim=start=15.55:end=15.88,asetpts=PTS-STARTPTS,lowpass=f=420,adelay=80|80,volume=1.1[frame];"
                "[groan][frame]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.92[out]"
            ),
            "fire_door_hinge.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 23. door_latch_clunk.ogg — latch snap + heavy door frame close thud
    built.append(
        run_ffmpeg(
            [P1_DRUMS, P3_DRUMS],
            (
                "[0:a]atrim=start=16.80:end=16.92,asetpts=PTS-STARTPTS,highpass=f=500,volume=1.15[clk];"
                "[1:a]atrim=start=11.94:end=12.34,asetpts=PTS-STARTPTS,lowpass=f=1100,adelay=28|28,volume=1.15[thud];"
                "[clk][thud]amix=inputs=2:duration=longest:normalize=0,"
                "afade=t=out:st=0.32:d=0.10,alimiter=limit=0.94[out]"
            ),
            "door_latch_clunk.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 24. locked_iron_rattle.ogg — metallic padlock chain rattle on locked security door
    built.append(
        run_ffmpeg(
            [P1_DRUMS],
            (
                "[0:a]asplit=2[a][b];"
                "[a]atrim=start=18.28:end=18.62,asetpts=PTS-STARTPTS,highpass=f=420,volume=1.5[r1];"
                "[b]atrim=start=17.48:end=17.64,asetpts=PTS-STARTPTS,highpass=f=680,adelay=180|180,volume=1.3[r2];"
                "[r1][r2]amix=inputs=2:duration=longest:normalize=0,"
                "afade=t=out:st=0.28:d=0.08,alimiter=limit=0.94[out]"
            ),
            "locked_iron_rattle.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 25. locked_wood_rattle.ogg — dull brass handle click + hollow wooden door stop
    built.append(
        run_ffmpeg(
            [P1_DRUMS, F7_DRUMS],
            (
                "[0:a]atrim=start=16.80:end=16.90,asetpts=PTS-STARTPTS,highpass=f=700,volume=1.0[lat];"
                "[1:a]atrim=start=0.00:end=0.24,asetpts=PTS-STARTPTS,lowpass=f=520,asplit=2[w1][w2];"
                "[w1]adelay=15|15,volume=0.85[w1d];"
                "[w2]asetrate=44100*0.88,aresample=44100,adelay=115|115,volume=0.72[w2d];"
                "[lat][w1d][w2d]amix=inputs=3:duration=longest:normalize=0,"
                "afade=t=out:st=0.28:d=0.08,alimiter=limit=0.92[out]"
            ),
            "locked_wood_rattle.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 26. door_thud_behind.ogg — faint breath behind peephole + heavy hollow door slam from inside
    built.append(
        run_ffmpeg(
            [P8_BREATH, P3_DRUMS],
            (
                "[0:a]atrim=start=5.20:end=5.55,asetpts=PTS-STARTPTS,lowpass=f=680,volume=0.55[br];"
                "[1:a]atrim=start=17.94:end=18.75,asetpts=PTS-STARTPTS,lowpass=f=680,adelay=220|220,volume=1.35[slam];"
                "[br][slam]amix=inputs=2:duration=longest:normalize=0,"
                "afade=t=in:st=0:d=0.02,afade=t=out:st=0.82:d=0.18,alimiter=limit=0.95[out]"
            ),
            "door_thud_behind.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 27. scratch_behind_door.ogg — fingernails scraping slowly down painted wood/slats
    built.append(
        run_ffmpeg(
            [P7_FULL, F1_DRUMS],
            (
                "[0:a]atrim=start=115.60:end=116.00,asetpts=PTS-STARTPTS,bandpass=f=2100:width_type=q:w=1.8,volume=2.8[sc];"
                "[1:a]atrim=start=7.64:end=7.74,asetpts=PTS-STARTPTS,highpass=f=1800,adelay=45|45,volume=0.55[tk];"
                "[sc][tk]amix=inputs=2:duration=first:normalize=0,"
                "afade=t=in:st=0:d=0.025,afade=t=out:st=0.28:d=0.12,alimiter=limit=0.90[out]"
            ),
            "scratch_behind_door.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 28. deadbolt_click.ogg — cold metallic deadbolt sliding shut from inside
    built.append(
        run_ffmpeg(
            [P1_DRUMS],
            (
                "[0:a]atrim=start=17.48:end=17.74,asetpts=PTS-STARTPTS,"
                "highpass=f=320,afade=t=in:st=0:d=0.004,afade=t=out:st=0.18:d=0.08,"
                "volume=1.7,alimiter=limit=0.92[out]"
            ),
            "deadbolt_click.ogg",
            channels=1,
            q=4.0,
        )
    )

    # 29. wardrobe_toggle.ogg — wooden closet shutter bump + muffled breath rush
    built.append(
        run_ffmpeg(
            [P3_DRUMS, P8_BREATH],
            (
                "[0:a]atrim=start=32.94:end=33.24,asetpts=PTS-STARTPTS,lowpass=f=950,adelay=45|45,volume=1.15[wood];"
                "[1:a]atrim=start=5.20:end=5.52,asetpts=PTS-STARTPTS,lowpass=f=820,volume=0.75[rush];"
                "[wood][rush]amix=inputs=2:duration=longest:normalize=0,"
                "afade=t=in:st=0:d=0.015,afade=t=out:st=0.26:d=0.09,alimiter=limit=0.92[out]"
            ),
            "wardrobe_toggle.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 30. ghost_whisper.ogg — close-mic bare human ragged ghostly breath & cold shhh hiss (zero words)
    built.append(
        run_ffmpeg(
            [P8_BREATH],
            (
                "[0:a]asplit=2[a][b];"
                "[a]atrim=start=1.35:end=2.75,asetpts=PTS-STARTPTS,highpass=f=120,lowpass=f=4800,volume=0.85[w1];"
                "[b]atrim=start=42.80:end=44.10,asetpts=PTS-STARTPTS,highpass=f=520,adelay=320|320,volume=0.50[w2];"
                "[w1][w2]amix=inputs=2:duration=longest:normalize=0,"
                "afade=t=in:st=0:d=0.08,afade=t=out:st=1.25:d=0.35,alimiter=limit=0.92[out]"
            ),
            "ghost_whisper.ogg",
            channels=2,
            q=3.5,
        )
    )

    # 31. wardrobe_sniff.ogg — chilling close-mic nostril sniff & cold exhale outside closet door (zero words)
    built.append(
        run_ffmpeg(
            [P8_BREATH],
            (
                "[0:a]atrim=start=22.52:end=24.55,asetpts=PTS-STARTPTS,"
                "highpass=f=140,lowpass=f=5400,"
                "afade=t=in:st=0:d=0.06,afade=t=out:st=1.68:d=0.35,"
                "volume=0.88,alimiter=limit=0.94[out]"
            ),
            "wardrobe_sniff.ogg",
            channels=2,
            q=3.5,
        )
    )

    # 32. cough_behind_door.ogg — muffled elderly dry double cough through security door (zero words)
    built.append(
        run_ffmpeg(
            [P8_BREATH],
            (
                "[0:a]asplit=2[c1][c2];"
                "[c1]atrim=start=33.54:end=34.04,asetpts=PTS-STARTPTS,lowpass=f=1350,highpass=f=110,"
                "afade=t=in:st=0:d=0.015,afade=t=out:st=0.38:d=0.12,volume=0.78[k1];"
                "[c2]atrim=start=34.08:end=34.42,asetpts=PTS-STARTPTS,lowpass=f=1200,highpass=f=110,"
                "afade=t=in:st=0:d=0.015,afade=t=out:st=0.22:d=0.12,adelay=440|440,volume=0.72[k2];"
                "[k1][k2]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.92[out]"
            ),
            "cough_behind_door.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 33. radio_cutoff.ogg — faint 1990s AM Peking opera broadcast abruptly killed by switch click
    built.append(
        run_ffmpeg(
            [F6_OTHER, P1_DRUMS],
            (
                "[0:a]atrim=start=0.58:end=1.08,asetpts=PTS-STARTPTS,"
                "bandpass=f=1250:width_type=q:w=2.4,"
                "afade=t=in:st=0:d=0.02,afade=t=out:st=0.475:d=0.02,volume=1.35[rad];"
                "[1:a]atrim=start=16.80:end=16.88,asetpts=PTS-STARTPTS,highpass=f=900,adelay=495|495,volume=1.45[sw];"
                "[rad][sw]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.92[out]"
            ),
            "radio_cutoff.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 34. horror_sub_impact.ogg — visceral horror sub-bass slam + corridor metallic crash
    built.append(
        run_ffmpeg(
            [P5_DRUMS, P5_BASS, P3_DRUMS],
            (
                "[0:a]atrim=start=21.44:end=22.05,asetpts=PTS-STARTPTS,volume=0.90[hit];"
                "[1:a]atrim=start=21.44:end=22.42,asetpts=PTS-STARTPTS,lowpass=f=240,volume=1.55[sub];"
                "[2:a]atrim=start=20.94:end=21.85,asetpts=PTS-STARTPTS,lowpass=f=1400,volume=0.65[slam];"
                "[hit][sub][slam]amix=inputs=3:duration=longest:normalize=0,"
                "afade=t=in:st=0:d=0.005,afade=t=out:st=0.72:d=0.26,alimiter=limit=0.96[out]"
            ),
            "horror_sub_impact.ogg",
            channels=2,
            q=3.5,
        )
    )

    # 35. opera_shriek_stinger.ogg — piercing solo weeping/screeching Chinese erhu horror wail
    built.append(
        run_ffmpeg(
            [P5_VOCALS],
            (
                "[0:a]atrim=start=17.28:end=18.68,asetpts=PTS-STARTPTS,"
                "highpass=f=320,bandpass=f=1380:width_type=q:w=1.4,"
                "afade=t=in:st=0:d=0.05,afade=t=out:st=1.05:d=0.35,"
                "volume=2.1,alimiter=limit=0.95[out]"
            ),
            "opera_shriek_stinger.ogg",
            channels=2,
            q=3.5,
        )
    )

    # 36. heartbeat_lub.ogg — S1 deep ventricular thump from Flow Music Pack 6 drums stem
    built.append(
        run_ffmpeg(
            [P6_DRUMS],
            (
                "[0:a]atrim=start=0.00:end=0.18,asetpts=PTS-STARTPTS,"
                "lowpass=f=240,bass=g=4:f=65,"
                "afade=t=in:st=0:d=0.005,afade=t=out:st=0.12:d=0.06,"
                "volume=1.35,alimiter=limit=0.94[out]"
            ),
            "heartbeat_lub.ogg",
            channels=1,
            q=4.0,
        )
    )

    # 37. heartbeat_dub.ogg — S2 tighter valve-closure beat from Flow Music Pack 6 drums stem
    built.append(
        run_ffmpeg(
            [P6_DRUMS],
            (
                "[0:a]atrim=start=0.40:end=0.56,asetpts=PTS-STARTPTS,"
                "lowpass=f=290,asetrate=44100*1.12,aresample=44100,"
                "afade=t=in:st=0:d=0.005,afade=t=out:st=0.10:d=0.04,"
                "volume=1.25,alimiter=limit=0.92[out]"
            ),
            "heartbeat_dub.ogg",
            channels=1,
            q=4.0,
        )
    )

    # 38. cardiac_flatline.ogg — final collapse thud + sustained ~988 Hz hospital flatline tone
    # Extracted strictly from the sustained 988 Hz erhu harmonic in Pack 5 vocals (10.22–10.65s),
    # crossfade-extended and narrow-bandpassed around 988 Hz (zero oscillator synthesis).
    built.append(
        run_ffmpeg(
            [P3_DRUMS, P5_VOCALS],
            (
                "[0:a]atrim=start=11.94:end=12.42,asetpts=PTS-STARTPTS,lowpass=f=220,volume=1.35[thud];"
                "[1:a]atrim=start=10.24:end=10.64,asetpts=PTS-STARTPTS,"
                "bandpass=f=988:width_type=q:w=16,"
                "aloop=loop=8:size=14000,"
                "atrim=start=0.0:end=2.75,asetpts=PTS-STARTPTS,"
                "afade=t=in:st=0:d=0.08,afade=t=out:st=1.85:d=0.90,"
                "adelay=60|60,volume=3.2[flat];"
                "[thud][flat]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.92[out]"
            ),
            "cardiac_flatline.ogg",
            channels=1,
            q=3.5,
        )
    )

    # 39. meter_arc_jolt.ogg — high-voltage electrical arc crackle & discharge snap
    built.append(
        run_ffmpeg(
            [F7_OTHER, P5_DRUMS],
            (
                "[0:a]atrim=start=0.00:end=0.68,asetpts=PTS-STARTPTS,highpass=f=220,volume=2.1[arc];"
                "[1:a]atrim=start=21.44:end=21.66,asetpts=PTS-STARTPTS,highpass=f=450,volume=0.80[snap];"
                "[arc][snap]amix=inputs=2:duration=longest:normalize=0,"
                "afade=t=in:st=0:d=0.004,afade=t=out:st=0.48:d=0.20,alimiter=limit=0.95[out]"
            ),
            "meter_arc_jolt.ogg",
            channels=2,
            q=3.5,
        )
    )

    total_bytes = 0
    print(f"Packaged {len(built)} Flow Music SFX assets into {OUT}:")
    for p in built:
        sz = p.stat().st_size
        total_bytes += sz
        # Probe duration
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
    print(f"TOTAL: {len(built)} files, {total_bytes / 1024:.1f} KiB ({total_bytes / (1024 * 1024):.2f} MiB)")


if __name__ == "__main__":
    try:
        build_all()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        sys.exit(1)

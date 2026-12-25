"""
Top-Level Production Entrypoint for 《幸福里 404》 102.0s True-3D Buckshot-Roulette Opening Cinema.

Replaces the legacy 2.5D Ken Burns pipeline with 100% True-3D local Blender 4.5.17 EEVEE Next cinema
(22 shots, 2,448 frames @ 24fps, 960×540 native -> 4×4 Bayer ordered dithering 20-level quantization ->
crisp 2× Nearest 1920×1080 upscale, 2-pass VP9 + 128k Opus muxed with `opening_master_mix.wav`).

Usage:
  python d:\scare_game\art-source\blender\scripts\render_opening_cinema.py --mode render
  python d:\scare_game\art-source\blender\scripts\render_opening_cinema.py --mode preview
"""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

BLENDER_EXE = r"F:\Blender\blender-4.5.17-windows-x64\blender.exe"
CINEMA_DIR = Path(r"d:\scare_game\art-source\opening_cinema\cinema_3d")

ACT_SCRIPTS = [
    ("Act 1 (Shots 01-06, 0-28s)", CINEMA_DIR / "render_act1_sealed.py"),
    ("Act 2 (Shots 07-11, 28-52s)", CINEMA_DIR / "render_act2_missing.py"),
    ("Act 3 (Shots 12-16, 52-76s)", CINEMA_DIR / "render_act3_tonight.py"),
    ("Act 4 (Shots 17-22, 76-102s)", CINEMA_DIR / "render_act4_darkroom.py"),
]


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--mode", choices=["preview", "render"], default="render")
    p.add_argument("--samples", type=int, default=16)
    p.add_argument("--skip-assemble", action="store_true")
    args = p.parse_args()

    for label, script in ACT_SCRIPTS:
        print(f"=== Running {label} [{args.mode}] ===", flush=True)
        cmd = [
            BLENDER_EXE, "-b", "--factory-startup", "-P", str(script),
            "--", "--mode", args.mode, "--samples", str(args.samples),
        ]
        res = subprocess.run(cmd)
        if res.returncode != 0:
            raise SystemExit(f"{label} failed with exit code {res.returncode}")

    if args.mode == "render" and not args.skip_assemble:
        print("=== Running Buckshot-540p Grading + VP9/Opus Assembly ===", flush=True)
        res = subprocess.run([sys.executable, str(CINEMA_DIR / "assemble_opening_cinema_3d.py")])
        if res.returncode != 0:
            raise SystemExit(f"Assembly failed with exit code {res.returncode}")


if __name__ == "__main__":
    main()

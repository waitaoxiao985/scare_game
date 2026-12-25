"""
Assemble 《幸福里 404》 102.0s True-3D Buckshot-Roulette Opening Cinema (`2,448` frames @ `24 fps`)!

Pipeline:
  1. Verifies exact frame counts across all 19 render directories (`shot_01..shot_18` + continuous `shot_19_22` = `2,448` frames).
  2. Applies unified Buckshot-Roulette 540p `4×4` Bayer ordered dithering + 20-level color quantization + subtle 35mm practical
     halation + darkroom vignette (`buckshot_post_540p.py`) in parallel across CPU cores, saving crisp `960×540` graded PNGs
     with exact film transitions:
       - Crisp 0.55s fade-in at 0.00s (Act 1 open)
       - Subtle 0.45s dark-breath fades ONLY at the 3 Act chapter boundaries (`28.0s`, `52.0s`, `76.0s`) — bounded mathematically
         per frame (NEVER unbounded ffmpeg fade!), hard cuts within every Act!
       - ZERO fade-out at `102.0s` so frame `2448` hands off pixel-for-pixel into `opening_cinema_endframe.webp` & `TapeDeskOverlay`!
  3. Exports exact final graded frame `2448` via `2× Nearest` upscale (`1920×1080`) -> `d:\scare_game\public\video\opening_cinema_endframe.webp`.
  4. Encodes `1920×1080` (`-vf scale=1920:1080:flags=neighbor`, lossless crisp 2× nearest-neighbor upscale!) 2-pass VP9 + 128k Opus
     muxed with `d:\scare_game\art-source\opening_cinema\audio\opening_master_mix.wav` -> `d:\scare_game\public\video\opening_cinema_1999.webm`,
     automatically verifying file size lands cleanly within **15–30 MB** (auto-tuning bitrate once if outside band) and ZERO stderr pipe hang (`-loglevel error`)!
  5. Extracts a 3×4 full-film QC contact sheet (`cinema_3d_final_12frames_qc.png`) covering all 4 acts + animated hand moments
     (Shots 01, 02, 04, 07, 09, 10, 12, 13, 15, 17, 21 @ `96.20s`, 22 @ `101.8s`) into the artifact dir for visual sign-off!
"""

from __future__ import annotations

import concurrent.futures
import json
import os
import subprocess
import sys
import time
from pathlib import Path
from typing import List, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = Path(r"d:\scare_game")
OPENING_ROOT = REPO_ROOT / "art-source" / "opening_cinema"
LOOKDEV_DIR = OPENING_ROOT / "lookdev_v2"
RENDERS_DIR = OPENING_ROOT / "renders_3d_v2"
GRADED_DIR = OPENING_ROOT / "graded_540p_v2"
AUDIO_WAV = OPENING_ROOT / "audio" / "opening_master_mix.wav"
OUT_WEBM = REPO_ROOT / "public" / "video" / "opening_cinema_1999.webm"
OUT_WEBP = REPO_ROOT / "public" / "video" / "opening_cinema_endframe.webp"
ARTIFACT_DIR = Path(r"C:\Users\小外套\.gemini\antigravity\brain\26c48575-29ec-48d4-a80d-7f226a54d300")

if str(LOOKDEV_DIR) not in sys.path:
    sys.path.insert(0, str(LOOKDEV_DIR))
from buckshot_post_540p import apply_buckshot_540p_grade

FPS = 24
# Exact storyboard.json shot table summing to 2,448 frames (102.000s @ 24fps)!
SHOT_TABLE: List[Tuple[str, int]] = [
    ("shot_01", 120),     #   0.0 -   5.0s (Act 1)
    ("shot_02", 120),     #   5.0 -  10.0s
    ("shot_03", 96),      #  10.0 -  14.0s
    ("shot_04", 132),     #  14.0 -  19.5s
    ("shot_05", 96),      #  19.5 -  23.5s
    ("shot_06", 108),     #  23.5 -  28.0s -> 672
    ("shot_07", 132),     #  28.0 -  33.5s (Act 2)
    ("shot_08", 108),     #  33.5 -  38.0s
    ("shot_09", 108),     #  38.0 -  42.5s
    ("shot_10", 120),     #  42.5 -  47.5s
    ("shot_11", 108),     #  47.5 -  52.0s -> 1248
    ("shot_12", 96),      #  52.0 -  56.0s (Act 3)
    ("shot_13", 132),     #  56.0 -  61.5s
    ("shot_14", 120),     #  61.5 -  66.5s
    ("shot_15", 120),     #  66.5 -  71.5s
    ("shot_16", 108),     #  71.5 -  76.0s -> 1824
    ("shot_17", 132),     #  76.0 -  81.5s (Act 4)
    ("shot_18", 108),     #  81.5 -  86.0s
    ("shot_19_22", 384),  #  86.0 - 102.0s -> 2448
]

# Act boundary global frame indices (1-indexed): 672->673 (28.0s), 1248->1249 (52.0s), 1824->1825 (76.0s)
ACT_CUT_FRAMES = (672, 1248, 1824)


def compute_fade_gain(global_f: int) -> float:
    """Smooth bounded film fade-in at opening & crisp 0.35s dark dips across the 3 Act chapter cuts (ZERO fade at 102.0s!)."""
    gain = 1.0
    if global_f <= 14:
        gain = min(gain, (global_f - 1) / 13.0)
    for cut_f in ACT_CUT_FRAMES:
        # Dip cleanly to black over 8 frames before cut, rise cleanly over 8 frames after cut
        if cut_f - 7 <= global_f <= cut_f:
            gain = min(gain, (cut_f - global_f) / 8.0)
        elif cut_f < global_f <= cut_f + 8:
            gain = min(gain, (global_f - cut_f) / 8.0)
    return max(0.0, min(1.0, gain))


def _grade_worker(task: Tuple[int, str, str, float]) -> int:
    global_f, src_str, dst_str, gain = task
    with Image.open(src_str) as im:
        rgb = im.convert("RGB")
        if gain < 0.999:
            arr = (np.asarray(rgb, dtype=np.float32) * gain).astype(np.uint8)
            rgb = Image.fromarray(arr, mode="RGB")
        # Output exact 960x540 graded frame (ffmpeg scales 2x Nearest to 1920x1080 cleanly!)
        graded = apply_buckshot_540p_grade(rgb, pixel_w=960, pixel_h=540, out_w=960, out_h=540)
        graded.save(dst_str, compress_level=3)
    return global_f


def run_ffmpeg(cmd: List[str]) -> None:
    res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"ffmpeg failed ({res.returncode}): {res.stderr[:1200]}")


def encode_vp9_2pass(bitrate_kbps: int) -> float:
    """Encode 1920x1080 24fps 2-pass VP9 + 128k Opus WebM from 960x540 graded sequence via crisp Nearest 2x upscale!"""
    passlog = GRADED_DIR / "vp9_2pass"
    input_pat = str(GRADED_DIR / "f_%04d.png")
    vf = "scale=1920:1080:flags=neighbor"
    min_k = int(bitrate_kbps * 0.65)
    max_k = int(bitrate_kbps * 1.45)

    p1 = [
        "ffmpeg", "-y", "-loglevel", "error",
        "-framerate", str(FPS), "-start_number", "1", "-i", input_pat,
        "-vf", vf,
        "-c:v", "libvpx-vp9", "-pix_fmt", "yuv420p",
        "-b:v", f"{bitrate_kbps}k", "-minrate", f"{min_k}k", "-maxrate", f"{max_k}k",
        "-crf", "26", "-quality", "good", "-cpu-used", "4",
        "-row-mt", "1", "-tile-columns", "2", "-threads", str(os.cpu_count() or 8),
        "-pass", "1", "-passlogfile", str(passlog),
        "-an", "-f", "null", "NUL",
    ]
    p2 = [
        "ffmpeg", "-y", "-loglevel", "error",
        "-framerate", str(FPS), "-start_number", "1", "-i", input_pat,
        "-i", str(AUDIO_WAV),
        "-vf", vf,
        "-c:v", "libvpx-vp9", "-pix_fmt", "yuv420p",
        "-b:v", f"{bitrate_kbps}k", "-minrate", f"{min_k}k", "-maxrate", f"{max_k}k",
        "-crf", "26", "-quality", "good", "-cpu-used", "2",
        "-row-mt", "1", "-tile-columns", "2", "-g", "48", "-threads", str(os.cpu_count() or 8),
        "-pass", "2", "-passlogfile", str(passlog),
        "-c:a", "libopus", "-b:a", "128k", "-ar", "48000",
        "-shortest", str(OUT_WEBM),
    ]
    t0 = time.time()
    print(f"[assemble] VP9 2-pass encoding @ {bitrate_kbps} kbps (1920x1080 Nearest 2x)...", flush=True)
    run_ffmpeg(p1)
    run_ffmpeg(p2)
    size_mb = OUT_WEBM.stat().st_size / (1024.0 * 1024.0)
    print(f"[assemble] Encoded {OUT_WEBM} -> {size_mb:.2f} MB in {time.time() - t0:.1f}s", flush=True)
    return size_mb


def main() -> None:
    t_start = time.time()
    assert AUDIO_WAV.exists(), f"Missing master audio WAV: {AUDIO_WAV}"
    GRADED_DIR.mkdir(parents=True, exist_ok=True)
    OUT_WEBM.parent.mkdir(parents=True, exist_ok=True)

    # 1. Verify all 2,448 raw 960x540 frames exist!
    tasks: List[Tuple[int, str, str, float]] = []
    global_f = 0
    missing = []
    for shot_id, expected_n in SHOT_TABLE:
        sdir = RENDERS_DIR / shot_id
        for local_f in range(1, expected_n + 1):
            global_f += 1
            src = sdir / f"f_{local_f:04d}.png"
            if not src.exists():
                missing.append(str(src))
            dst = GRADED_DIR / f"f_{global_f:04d}.png"
            tasks.append((global_f, str(src), str(dst), compute_fade_gain(global_f)))

    assert global_f == 2448, f"Expected 2448 frames, got {global_f}"
    if missing:
        raise FileNotFoundError(f"Missing {len(missing)} raw frames! First 5: {missing[:5]}")

    # 2. Multiprocess Buckshot-540p grading across all 2,448 frames!
    t_g = time.time()
    n_workers = max(2, min(12, os.cpu_count() or 8))
    print(f"[assemble] Grading {len(tasks)} frames via Buckshot-540p Bayer 4x4 on {n_workers} workers...", flush=True)
    with concurrent.futures.ProcessPoolExecutor(max_workers=n_workers) as ex:
        done = 0
        for _ in ex.map(_grade_worker, tasks, chunksize=16):
            done += 1
            if done % 600 == 0 or done == len(tasks):
                print(f"[assemble] Graded {done}/{len(tasks)} frames ({time.time() - t_g:.1f}s)", flush=True)

    # 3. Export EXACT final frame (F2448 @ 102.0s) as crisp 1920x1080 Nearest-upscaled WebP endframe!
    last_540 = GRADED_DIR / "f_2448.png"
    with Image.open(last_540) as im_end:
        im_1080 = im_end.convert("RGB").resize((1920, 1080), Image.Resampling.NEAREST)
        im_1080.save(OUT_WEBP, format="WEBP", quality=94, method=5)
        im_1080.save(ARTIFACT_DIR / "opening_cinema_3d_endframe_1080p.png", optimize=True)
    print(f"[assemble] Exported exact endframe -> {OUT_WEBP} ({OUT_WEBP.stat().st_size / 1024:.1f} KB)", flush=True)

    # 4. 2-Pass VP9 + 128k Opus Mux (target strictly 15-30 MB; start @ 1800 kbps -> ~23 MB!)
    size_mb = encode_vp9_2pass(bitrate_kbps=1800)
    if size_mb < 15.5 or size_mb > 29.2:
        # Proportional exact retune to land dead-center @ ~22.5 MB!
        new_k = int(max(900, min(3200, 1800.0 * (22.5 / max(1.0, size_mb)))))
        print(f"[assemble] Retuning bitrate to {new_k} kbps to land squarely in 15-30 MB...", flush=True)
        size_mb = encode_vp9_2pass(bitrate_kbps=new_k)
    assert 15.0 <= size_mb <= 30.0, f"Final WebM size {size_mb:.2f} MB outside 15-30 MB!"

    # 5. Build 3x4 12-frame full-film QC contact sheet directly from the FINAL ENCODED WebM!
    qc_timestamps = [
        (2.5, "01 · 02.5s · 暴雨幸福里4号楼"),
        (7.5, "02 · 07.5s · 404林素秋拭红灯"),
        (16.8, "04 · 16.8s · 火夜拍铁门与猫眼"),
        (21.5, "05 · 21.5s · 火调报告线路老化"),
        (30.8, "07 · 30.8s · 老周红笔台账对白"),
        (40.2, "09 · 40.2s · 血福与白事挽联"),
        (45.2, "10 · 45.2s · 走廊光圈红绣花鞋"),
        (53.8, "12 · 53.8s · 第一人称推值班门"),
        (58.8, "13 · 58.8s · 何所长推销户单"),
        (69.0, "15 · 69.0s · 双手侧握抬档案箱"),
        (78.8, "17 · 78.8s · 地下暗廊搬箱持灯"),
        (96.25, "21 · 96.25s · 食指按亮台灯开关"),
    ]
    tw, th, cap = 480, 270, 28
    sheet = Image.new("RGB", (tw * 3, (th + cap) * 4), (10, 10, 12))
    draw = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype(r"C:\Windows\Fonts\msyhbd.ttc", 16)
    except Exception:
        font = ImageFont.load_default()

    tmp_extract = GRADED_DIR / "_qc_extract"
    tmp_extract.mkdir(exist_ok=True)
    for idx, (ts, lbl) in enumerate(qc_timestamps):
        out_p = tmp_extract / f"qc_{idx:02d}.png"
        run_ffmpeg([
            "ffmpeg", "-y", "-loglevel", "error",
            "-ss", f"{ts:.3f}", "-i", str(OUT_WEBM),
            "-frames:v", "1", str(out_p),
        ])
        r, c = divmod(idx, 3)
        im = Image.open(out_p).convert("RGB").resize((tw, th), Image.Resampling.NEAREST)
        x0, y0 = c * tw, r * (th + cap)
        sheet.paste(im, (x0, y0))
        draw.rectangle([x0, y0 + th, x0 + tw, y0 + th + cap], fill=(14, 15, 18))
        draw.text((x0 + 8, y0 + th + 5), lbl, fill=(238, 224, 194), font=font)

    qc_sheet = ARTIFACT_DIR / "opening_cinema_3d_final_12frames_3x4.png"
    sheet.save(qc_sheet, optimize=True)
    # Also save 1:1 full-res key stills from the final WebM for Swarm Overview!
    for ts, fname in [(69.0, "opening_cinema_3d_still_shot15_liftbox.png"), (78.8, "opening_cinema_3d_still_shot17_tunnel.png"), (96.25, "opening_cinema_3d_still_shot21_lampclick.png")]:
        run_ffmpeg(["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{ts:.3f}", "-i", str(OUT_WEBM), "-frames:v", "1", str(ARTIFACT_DIR / fname)])

    # 6. Run ffprobe summary
    probe = subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries",
        "format=duration,size,bit_rate:stream=codec_type,codec_name,width,height,r_frame_rate",
        "-of", "json", str(OUT_WEBM),
    ], text=True)
    info = json.loads(probe)
    print(f"[assemble] COMPLETE in {time.time() - t_start:.1f}s! Size={size_mb:.2f} MB | ffprobe={json.dumps(info)}", flush=True)


if __name__ == "__main__":
    main()

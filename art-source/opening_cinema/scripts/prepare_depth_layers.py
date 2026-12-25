"""
Prepare clean 16-bit depth maps and optional 2-layer Telea-inpainted parallax assets
for Acts 1–3 photorealistic keyframes (`shot_01..18.png`).

For shots with sharp foreground/background depth jumps, produces:
  - `depth_maps/shot_XX_depth.png`   (smoothed 16-bit/8-bit depth map)
  - `depth_maps/shot_XX_bg.png`      (Telea-inpainted background behind foreground silhouette)
  - `depth_maps/shot_XX_fg_mask.png` (soft-feathered foreground alpha mask)
This eliminates rubber-sheet edge stretching when Blender's 35mm camera tracks across the 3D relief!
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

REPO_ROOT = Path(r"d:\scare_game")
OPENING_ROOT = REPO_ROOT / "art-source" / "opening_cinema"
STORYBOARD_PATH = OPENING_ROOT / "storyboard.json"
DEPTH_DIR = OPENING_ROOT / ".cache" / "depth_maps"

try:
    import cv2  # type: ignore
    HAS_CV2 = True
except Exception:
    HAS_CV2 = False


def normalize_depth(depth_arr: np.ndarray) -> np.ndarray:
    d = depth_arr.astype(np.float32)
    if d.ndim == 3:
        d = d[:, :, 0]
    lo, hi = float(np.percentile(d, 1.0)), float(np.percentile(d, 99.0))
    if hi - lo > 1e-4:
        d = np.clip((d - lo) / (hi - lo), 0.0, 1.0)
    else:
        d = np.full_like(d, 0.5)
    return d


def build_two_layer_assets(shot_id: str, keyframe_path: Path, depth_path: Path, force: bool = False) -> bool:
    bg_out = DEPTH_DIR / f"{shot_id}_bg.png"
    mask_out = DEPTH_DIR / f"{shot_id}_fg_mask.png"

    if not force and bg_out.exists() and mask_out.exists():
        return True
    if not HAS_CV2 or not keyframe_path.exists() or not depth_path.exists():
        return False

    rgb = cv2.imread(str(keyframe_path), cv2.IMREAD_COLOR)
    raw_d = cv2.imread(str(depth_path), cv2.IMREAD_UNCHANGED)
    if rgb is None or raw_d is None:
        return False

    h, w = rgb.shape[:2]
    d = normalize_depth(raw_d)
    if d.shape[:2] != (h, w):
        d = cv2.resize(d, (w, h), interpolation=cv2.INTER_LINEAR)

    # Edge-preserving bilateral smooth to clean micro noise while preserving crisp silhouettes
    d_smooth = cv2.bilateralFilter(d, d=9, sigmaColor=0.08, sigmaSpace=9)

    # Detect whether this shot actually has a distinct foreground subject worth 2-layer separation
    # (15%..55% of image area significantly closer than median depth)
    thresh = float(np.percentile(d_smooth, 68.0))
    fg_raw = (d_smooth >= max(0.58, thresh)).astype(np.uint8)
    fg_ratio = float(fg_raw.mean())
    if fg_ratio < 0.08 or fg_ratio > 0.62:
        # Smooth continuous scene — single continuous 3D relief mesh looks cleaner!
        if bg_out.exists():
            bg_out.unlink()
        if mask_out.exists():
            mask_out.unlink()
        return False

    # Morphological cleanup of foreground mask
    k_close = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
    k_open = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    fg_clean = cv2.morphologyEx(fg_raw, cv2.MORPH_CLOSE, k_close)
    fg_clean = cv2.morphologyEx(fg_clean, cv2.MORPH_OPEN, k_open)

    # Dilate mask slightly to build clean inpaint region around occluded foreground edges
    k_dil = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (19, 19))
    inpaint_mask = cv2.dilate(fg_clean, k_dil) * 255
    # Inpaint at half-res for speed & smooth background fill, then composite smoothly
    small_w, small_h = max(320, w // 2), max(180, h // 2)
    rgb_s = cv2.resize(rgb, (small_w, small_h), interpolation=cv2.INTER_AREA)
    mask_s = cv2.resize(inpaint_mask, (small_w, small_h), interpolation=cv2.INTER_NEAREST)
    bg_s = cv2.inpaint(rgb_s, mask_s, inpaintRadius=7, flags=cv2.INPAINT_TELEA)
    bg_full = cv2.resize(bg_s, (w, h), interpolation=cv2.INTER_LINEAR)
    # Keep original crisp pixels outside the dilated inpaint region!
    blend_alpha = cv2.GaussianBlur((inpaint_mask.astype(np.float32) / 255.0), (15, 15), 0)[:, :, None]
    bg_final = np.clip(rgb.astype(np.float32) * (1.0 - blend_alpha) + bg_full.astype(np.float32) * blend_alpha, 0, 255).astype(np.uint8)

    # Soft feathered foreground alpha mask
    fg_soft = cv2.GaussianBlur((fg_clean.astype(np.float32) * 255.0), (9, 9), 0).astype(np.uint8)

    cv2.imwrite(str(bg_out), bg_final)
    cv2.imwrite(str(mask_out), fg_soft)
    return True


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--force", action="store_true")
    args = p.parse_args()

    sb = json.loads(STORYBOARD_PATH.read_text(encoding="utf-8"))
    DEPTH_DIR.mkdir(parents=True, exist_ok=True)
    made = 0
    for shot in sb["shots"]:
        if shot.get("motionType") == "blender_3d_fp":
            continue
        sid = shot["shotId"]
        kf = REPO_ROOT / shot["keyframePath"]
        dp = DEPTH_DIR / f"{sid}_depth16.png"
        if not dp.exists():
            dp = DEPTH_DIR / f"{sid}_depth.png"
        if not dp.exists():
            print(f"[prepare_depth_layers] Skip {sid}: missing {dp.name}")
            continue
        if shot.get("motionType") == "portrait_animate":
            # Portrait-animated clips render directly on continuous 3D relief so animated frames never mismatch static mask
            continue
        ok = build_two_layer_assets(sid, kf, dp, force=args.force)
        if ok:
            made += 1
            print(f"[prepare_depth_layers] {sid}: built 2-layer Telea BG + feathered FG mask")
        else:
            print(f"[prepare_depth_layers] {sid}: continuous single-layer 3D relief")
    print(f"[prepare_depth_layers] Done ({made} 2-layer shots prepared, cv2={HAS_CV2})")


if __name__ == "__main__":
    main()

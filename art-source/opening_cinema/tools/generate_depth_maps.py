#!/usr/bin/env python3
"""
16-bit Depth Map Generator for 《幸福里 404》 1999 Opening Cinema (2.5D Relief in Blender 4.5).

Uses Depth Anything V2 (default: depth-anything/Depth-Anything-V2-Base-hf) on local CUDA GPU
(RTX 4060 FP16) or CPU fallback via HuggingFace transformers.

Outputs per input image:
  - <stem>_depth16.png   : 16-bit grayscale PNG (uint16, 0=far, 65535=near), percentile-normalized
                           and lightly edge-preserving smoothed to minimize relief noise in Blender.
  - <stem>_depth_vis.png : Optional 8-bit preview (--save-preview) for quick visual inspection.
  - <stem>_edge_mask.png : Optional 8-bit silhouette discontinuity mask (--save-edge-mask) so
                           Blender shaders/modifiers can feather or break stretched depth edges.

Usage:
  E:\\python3.11\\Scripts\\python.exe generate_depth_maps.py ^
      --input art-source/opening_cinema/keyframes ^
      --output art-source/opening_cinema/.cache/depth_maps ^
      --save-preview --save-edge-mask
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

import cv2
import numpy as np
import torch
from PIL import Image
from transformers import AutoImageProcessor, AutoModelForDepthEstimation

SUPPORTED_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp"}


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Generate 16-bit depth maps via Depth Anything V2.")
    p.add_argument("--input", required=True, help="Single image path or directory of keyframes.")
    p.add_argument("--output", required=True, help="Output directory for 16-bit PNG depth maps.")
    p.add_argument(
        "--model",
        default="depth-anything/Depth-Anything-V2-Small-hf",
        help="HuggingFace depth model ID (Small-hf ~95MB fast & crisp; Base-hf ~372MB optional).",
    )
    p.add_argument(
        "--device",
        default="auto",
        choices=["auto", "cuda", "cpu"],
        help="Execution device.",
    )
    p.add_argument(
        "--p-low",
        type=float,
        default=1.0,
        help="Lower percentile clamp to avoid dark outlier compression (default: 1.0).",
    )
    p.add_argument(
        "--p-high",
        type=float,
        default=99.5,
        help="Upper percentile clamp to preserve foreground relief headroom (default: 99.5).",
    )
    p.add_argument(
        "--bilateral",
        action="store_true",
        default=True,
        help="Apply subtle edge-preserving bilateral denoise to depth float map (default: on).",
    )
    p.add_argument(
        "--no-bilateral",
        dest="bilateral",
        action="store_false",
        help="Disable bilateral smoothing.",
    )
    p.add_argument(
        "--gamma",
        type=float,
        default=1.0,
        help="Optional depth gamma curve (<1 boosts background separation, >1 boosts foreground).",
    )
    p.add_argument("--save-preview", action="store_true", help="Also write 8-bit preview PNG.")
    p.add_argument(
        "--save-edge-mask",
        action="store_true",
        help="Also write 8-bit depth-discontinuity mask for Blender anti-stretch shading.",
    )
    p.add_argument("--overwrite", action="store_true", help="Overwrite existing depth outputs.")
    return p.parse_args()


def collect_images(inp: Path) -> list[Path]:
    if inp.is_file():
        return [inp]
    if not inp.is_dir():
        raise FileNotFoundError(f"Input path does not exist: {inp}")
    files = sorted(
        p for p in inp.iterdir()
        if p.is_file() and p.suffix.lower() in SUPPORTED_EXTS
        and not p.stem.endswith(("_depth16", "_depth_vis", "_edge_mask"))
    )
    return files


def infer_depth_float(
    image: Image.Image,
    processor: AutoImageProcessor,
    model: AutoModelForDepthEstimation,
    device: str,
    use_fp16: bool,
) -> np.ndarray:
    orig_w, orig_h = image.size
    inputs = processor(images=image, return_tensors="pt")
    inputs = {k: v.to(device) for k, v in inputs.items()}
    if use_fp16:
        inputs = {k: (v.half() if v.is_floating_point() else v) for k, v in inputs.items()}

    with torch.inference_mode():
        outputs = model(**inputs)
        predicted_depth = outputs.predicted_depth

    prediction = torch.nn.functional.interpolate(
        predicted_depth.unsqueeze(1).float(),
        size=(orig_h, orig_w),
        mode="bicubic",
        align_corners=False,
    ).squeeze(0).squeeze(0)
    return prediction.detach().cpu().numpy().astype(np.float32)


def normalize_depth(
    depth: np.ndarray,
    p_low: float,
    p_high: float,
    bilateral: bool,
    gamma: float,
) -> np.ndarray:
    lo = float(np.percentile(depth, p_low))
    hi = float(np.percentile(depth, p_high))
    if hi - lo < 1e-6:
        norm = np.zeros_like(depth, dtype=np.float32)
    else:
        norm = np.clip((depth - lo) / (hi - lo), 0.0, 1.0).astype(np.float32)

    if bilateral:
        # Edge-preserving smooth: eliminates micro-ripple on walls/skin while keeping hard silhouette steps
        norm = cv2.bilateralFilter(norm, d=9, sigmaColor=0.04, sigmaSpace=7.0)
        norm = np.clip(norm, 0.0, 1.0)

    if abs(gamma - 1.0) > 1e-4:
        norm = np.power(norm, gamma).astype(np.float32)

    return norm


def build_edge_mask(norm_depth: np.ndarray) -> np.ndarray:
    gx = cv2.Sobel(norm_depth, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(norm_depth, cv2.CV_32F, 0, 1, ksize=3)
    grad = np.sqrt(gx * gx + gy * gy)
    # Threshold strong depth jumps (> 0.08 normalized depth change across 3px kernel)
    mask = np.clip((grad - 0.06) / 0.14, 0.0, 1.0)
    mask = cv2.dilate(mask, np.ones((5, 5), np.uint8), iterations=1)
    mask = cv2.GaussianBlur(mask, (5, 5), 0)
    return (np.clip(mask, 0.0, 1.0) * 255.0).astype(np.uint8)


def main() -> int:
    args = parse_args()
    inp = Path(args.input)
    out_dir = Path(args.output)
    out_dir.mkdir(parents=True, exist_ok=True)

    files = collect_images(inp)
    if not files:
        print(f"No images found in {inp}", file=sys.stderr)
        return 1

    device = ("cuda" if torch.cuda.is_available() else "cpu") if args.device == "auto" else args.device
    use_fp16 = device == "cuda"

    t0 = time.perf_counter()
    print(f"[depth] Loading {args.model} on {device} (fp16={use_fp16})...", flush=True)
    processor = AutoImageProcessor.from_pretrained(args.model)
    model = AutoModelForDepthEstimation.from_pretrained(
        args.model,
        dtype=torch.float16 if use_fp16 else torch.float32,
    ).to(device)
    model.eval()
    print(f"[depth] Model loaded in {time.perf_counter() - t0:.2f}s", flush=True)

    for idx, img_path in enumerate(files, 1):
        out_depth16 = out_dir / f"{img_path.stem}_depth16.png"
        if out_depth16.exists() and not args.overwrite:
            print(f"[{idx}/{len(files)}] SKIP existing {out_depth16.name}", flush=True)
            continue

        ts = time.perf_counter()
        image = Image.open(img_path).convert("RGB")
        raw = infer_depth_float(image, processor, model, device, use_fp16)
        norm = normalize_depth(raw, args.p_low, args.p_high, args.bilateral, args.gamma)

        depth_u16 = np.round(norm * 65535.0).astype(np.uint16)
        # cv2.imwrite writes true 16-bit single-channel PNG (CV_16UC1)
        ok = cv2.imwrite(str(out_depth16), depth_u16)
        if not ok:
            raise RuntimeError(f"Failed to write 16-bit PNG: {out_depth16}")

        if args.save_preview:
            vis = (norm * 255.0).astype(np.uint8)
            vis_color = cv2.applyColorMap(vis, cv2.COLORMAP_INFERNO)
            cv2.imwrite(str(out_dir / f"{img_path.stem}_depth_vis.png"), vis_color)

        if args.save_edge_mask:
            edge = build_edge_mask(norm)
            cv2.imwrite(str(out_dir / f"{img_path.stem}_edge_mask.png"), edge)

        dt = time.perf_counter() - ts
        print(
            f"[{idx}/{len(files)}] OK {img_path.name} -> {out_depth16.name} "
            f"({image.size[0]}x{image.size[1]}, uint16 min={int(depth_u16.min())} max={int(depth_u16.max())}, {dt:.2f}s)",
            flush=True,
        )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""
Post-process Blender Cycles renders into final 1376x768 retro-horror JPEGs matching
cover_corridor_404_1795850100305.jpg and cover_meter_box_1795850104481.jpg.
"""

import math
import os
import random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT_DIR = r"d:\scare_game\src\assets\images"


def add_left_negative_space_vignette(arr: np.ndarray, left_strength: float = 0.88) -> np.ndarray:
    h, w, _ = arr.shape
    x = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]
    y = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]

    # Smooth horizontal falloff darkening left ~30% into deep shadow (title zone)
    left_mask = np.clip((x - 0.04) / 0.36, 0.0, 1.0)
    left_mask = left_mask * left_mask * (3.0 - 2.0 * left_mask)  # smoothstep
    left_factor = (1.0 - left_strength) + left_strength * left_mask

    # Gentle radial vignette around edges
    dx = (x - 0.56) * 1.15
    dy = (y - 0.48) * 1.25
    rad = np.sqrt(dx * dx + dy * dy)
    vig = np.clip(1.0 - 0.36 * np.clip(rad - 0.38, 0.0, 1.0) ** 1.6, 0.55, 1.0)

    factor = (left_factor * vig)[:, :, None]
    return np.clip(arr * factor, 0.0, 255.0)


def add_film_grain(arr: np.ndarray, sigma: float = 5.2, seed: int = 404) -> np.ndarray:
    rng = np.random.default_rng(seed)
    h, w, _ = arr.shape
    # Slightly coarser 2x2 retro grain mixed with fine 1x1 grain
    coarse = rng.normal(0.0, sigma * 0.65, (h // 2, w // 2, 1)).astype(np.float32)
    coarse = np.repeat(np.repeat(coarse, 2, axis=0), 2, axis=1)
    fine = rng.normal(0.0, sigma * 0.55, (h, w, 1)).astype(np.float32)
    return np.clip(arr + coarse + fine, 0.0, 255.0)


def add_soft_bloom(img: Image.Image, threshold: int = 165, radius: int = 18, strength: float = 0.42) -> Image.Image:
    arr = np.asarray(img, dtype=np.float32)
    luma = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
    mask = np.clip((luma - threshold) / (255.0 - threshold), 0.0, 1.0)[:, :, None]
    highlights = Image.fromarray(np.clip(arr * mask, 0, 255).astype(np.uint8), mode="RGB")
    glow = highlights.filter(ImageFilter.GaussianBlur(radius=radius))
    out = np.clip(arr + np.asarray(glow, dtype=np.float32) * strength, 0.0, 255.0)
    return Image.fromarray(out.astype(np.uint8), mode="RGB")


def process_1f_parlor():
    raw_path = os.path.join(OUT_DIR, "_raw_cover_1f_parlor.png")
    out_path = os.path.join(OUT_DIR, "cover_1f_parlor_1999.jpg")
    img = Image.open(raw_path).convert("RGB")
    img = add_soft_bloom(img, threshold=145, radius=22, strength=0.45)

    arr = np.asarray(img, dtype=np.float32)
    # Slight warm-crimson shadow richness & gentle contrast curve
    arr[:, :, 0] = np.clip(arr[:, :, 0] * 1.05, 0, 255)
    arr[:, :, 1] = np.clip(arr[:, :, 1] * 0.96, 0, 255)
    arr[:, :, 2] = np.clip(arr[:, :, 2] * 0.92, 0, 255)
    arr = add_left_negative_space_vignette(arr, left_strength=0.90)
    arr = add_film_grain(arr, sigma=5.0, seed=199901)

    Image.fromarray(arr.astype(np.uint8), mode="RGB").save(out_path, "JPEG", quality=91, optimize=True)
    print(f"[Graded] {out_path} ({os.path.getsize(out_path)} bytes)")


def process_7f_rooftop():
    raw_path = os.path.join(OUT_DIR, "_raw_cover_7f_rooftop.png")
    out_path = os.path.join(OUT_DIR, "cover_7f_rooftop_1999.jpg")
    img = Image.open(raw_path).convert("RGB")
    w, h = img.size

    # Overlay fine translucent diagonal night rain streaks (brighter near meter light on right)
    rain_layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(rain_layer)
    rng = random.Random(70404)
    for _ in range(380):
        x0 = rng.uniform(w * 0.16, w * 1.02)
        y0 = rng.uniform(-20, h * 0.98)
        length = rng.uniform(22, 62)
        dx = -length * 0.16
        dy = length
        # Stronger visibility near the right-side meter light and mid-ground
        dist_meter = math.hypot((x0 / w - 0.77) * 1.4, (y0 / h - 0.45))
        boost = max(0.0, 1.0 - dist_meter * 1.35)
        alpha = int(rng.uniform(14, 34) + boost * rng.uniform(35, 78))
        alpha = min(115, alpha)
        color = (168, 224, 242, alpha) if boost > 0.35 else (130, 168, 192, alpha)
        draw.line([(x0, y0), (x0 + dx, y0 + dy)], fill=color, width=1)

    # Subtle electric arc filaments & pin-point sparks right around the master meter panel (x~0.76, y~0.44)
    spark_layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(spark_layer)
    cx, cy = int(w * 0.755), int(h * 0.46)
    for _ in range(3):
        px, py = cx + rng.randint(-28, 18), cy + rng.randint(-38, 28)
        pts = [(px, py)]
        for _step in range(4):
            px += rng.randint(-14, 14)
            py += rng.randint(-10, 16)
            pts.append((px, py))
        sdraw.line(pts, fill=(140, 232, 255, 190), width=2)
        sdraw.line(pts, fill=(235, 252, 255, 240), width=1)
    for _ in range(28):
        sx = cx + rng.gauss(0, 32)
        sy = cy + rng.gauss(8, 38)
        sr = rng.choice([1, 1, 2])
        sdraw.ellipse([sx - sr, sy - sr, sx + sr, sy + sr], fill=(190, 242, 255, rng.randint(130, 235)))

    spark_glow = spark_layer.filter(ImageFilter.GaussianBlur(radius=6))
    rain_soft = rain_layer.filter(ImageFilter.GaussianBlur(radius=0.5))

    composed = img.convert("RGBA")
    composed = Image.alpha_composite(composed, rain_soft)
    composed = Image.alpha_composite(composed, spark_glow)
    composed = Image.alpha_composite(composed, spark_layer).convert("RGB")
    composed = add_soft_bloom(composed, threshold=155, radius=18, strength=0.38)

    arr = np.asarray(composed, dtype=np.float32)
    arr = add_left_negative_space_vignette(arr, left_strength=0.86)
    arr = add_film_grain(arr, sigma=5.2, seed=199907)

    Image.fromarray(arr.astype(np.uint8), mode="RGB").save(out_path, "JPEG", quality=91, optimize=True)
    print(f"[Graded] {out_path} ({os.path.getsize(out_path)} bytes)")


if __name__ == "__main__":
    process_1f_parlor()
    process_7f_rooftop()
    for tmp in ("_raw_cover_1f_parlor.png", "_raw_cover_7f_rooftop.png"):
        p = os.path.join(OUT_DIR, tmp)
        if os.path.exists(p):
            os.remove(p)
            print(f"[Cleaned] {p}")

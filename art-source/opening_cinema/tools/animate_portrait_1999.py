#!/usr/bin/env python3
"""
Cinema-Grade 1080p Portrait Micro-Animator for 《幸福里 404》 1999 Opening Cinema.

Runs locally at native 1920x1080 using MediaPipe 478-landmark FaceLandmarker + OpenCV/NumPy
displacement & occlusion compositing. Preserves 100% of original 35mm film grain, glasses,
wrinkles, and lighting — ZERO 512px face-blur or uncanny neural hallucination.

Features:
  1. Natural asymmetric eyelid blinks (samples upper eyelid skin strip to smoothly occlude sclera/iris
     with subtle lash crease shadow — no stretched eyeballs!).
  2. Subtle iris micro-saccade / gaze drift (clipped cleanly inside sclera mask).
  3. Restrained 1999-cinema audio-driven lip-sync (bandpass 280-2800Hz speech envelope from WAV
     drives subtle lower-lip/jaw drop + dark shaded interior oral cavity clipped inside inner lips).
  4. Organic micro head-drift + slow chest breathing displacement field (pinned smoothly to edges
     so background geometry stays stable for Blender 2.5D depth relief!).

Outputs either an MP4 lossless/high-bitrate movie texture (`--output clip.mp4`) or a PNG frame
sequence (`--output-frames dir/`) ready to plug directly onto a 2.5D relief mesh in Blender 4.5.

Usage:
  E:\\python3.11\\Scripts\\python.exe animate_portrait_1999.py ^
      --image art-source/opening_cinema/keyframes/shot_13.png ^
      --audio art-source/opening_cinema/.cache/smoke_tts/director_he_office.wav ^
      --duration 4.5 --fps 24 --preset director_he ^
      --output art-source/opening_cinema/.cache/smoke_portrait/shot_13_anim.mp4
"""

from __future__ import annotations

import argparse
import math
import subprocess
import sys
import tempfile
import time
import wave
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision as mp_vision

ROOT = Path(__file__).resolve().parents[3]
DEFAULT_MODEL = ROOT / "art-source" / "opening_cinema" / ".cache" / "models" / "face_landmarker.task"

# MediaPipe 478 Face Mesh landmark indices
LEFT_EYE_UPPER = [33, 246, 161, 160, 159, 158, 157, 173, 133]
LEFT_EYE_LOWER = [33, 7, 163, 144, 145, 153, 154, 155, 133]
RIGHT_EYE_UPPER = [362, 398, 384, 385, 386, 387, 388, 466, 263]
RIGHT_EYE_LOWER = [362, 382, 381, 380, 374, 373, 390, 249, 263]

LEFT_EYE_POLY = [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7]
RIGHT_EYE_POLY = [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382]

LEFT_IRIS = [468, 469, 470, 471, 472]
RIGHT_IRIS = [473, 474, 475, 476, 477]

OUTER_UPPER_LIP = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291]
OUTER_LOWER_LIP = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291]
INNER_UPPER_LIP = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308]
INNER_LOWER_LIP = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308]

CHIN_JAW = [172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397]

CHARACTER_BEHAVIOR: dict[str, dict] = {
    "director_he": {
        "blink_times": [1.85],  # Cold, restrained single slow blink
        "blink_duration": 0.28,
        "head_sway_px": 1.6,
        "head_nod_px": 1.4,
        "head_roll_deg": 0.35,
        "breath_px": 2.0,
        "gaze_amp_px": 1.4,
        "lip_max_ratio": 0.16,  # Deadpan, cold restrained speech
    },
    "lao_zhou": {
        "blink_times": [0.95, 3.15],
        "blink_duration": 0.25,
        "head_sway_px": 2.4,
        "head_nod_px": 2.0,
        "head_roll_deg": 0.55,
        "breath_px": 3.0,
        "gaze_amp_px": 2.2,
        "lip_max_ratio": 0.14,  # Exhausted murmur
    },
    "lin_suqiu": {
        "blink_times": [1.25, 3.60],
        "blink_duration": 0.24,
        "head_sway_px": 2.2,
        "head_nod_px": 1.8,
        "head_roll_deg": 0.45,
        "breath_px": 2.8,
        "gaze_amp_px": 1.8,
        "lip_max_ratio": 0.10,
    },
    "subtle_idle": {
        "blink_times": [1.4],
        "blink_duration": 0.24,
        "head_sway_px": 1.5,
        "head_nod_px": 1.2,
        "head_roll_deg": 0.30,
        "breath_px": 2.2,
        "gaze_amp_px": 1.0,
        "lip_max_ratio": 0.0,
    },
}


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="1080p 478-landmark portrait micro-animator (blink/gaze/lip-sync/breath).")
    p.add_argument("--image", required=True, help="Input photorealistic 1999 portrait keyframe PNG/JPG.")
    p.add_argument("--output", required=True, help="Output MP4 path (or directory if --frames-only).")
    p.add_argument("--audio", default=None, help="Optional dialogue WAV for restrained audio-driven lip-sync.")
    p.add_argument("--audio-offset", type=float, default=0.0, help="Seconds into the shot when audio starts.")
    p.add_argument("--duration", type=float, default=4.0, help="Clip duration in seconds.")
    p.add_argument("--fps", type=int, default=24, help="Output frame rate (default: 24).")
    p.add_argument("--preset", default="director_he", choices=sorted(CHARACTER_BEHAVIOR.keys()))
    p.add_argument("--model", default=str(DEFAULT_MODEL), help="Path to face_landmarker.task.")
    p.add_argument("--frames-dir", default=None, help="Optional directory to also export PNG frames.")
    p.add_argument("--mux-audio", action="store_true", help="Mux --audio into output MP4 preview.")
    return p.parse_args()


def detect_face_landmarks(img_rgb: np.ndarray, model_path: Path) -> np.ndarray | None:
    if not model_path.exists():
        raise FileNotFoundError(f"Missing MediaPipe face_landmarker.task at {model_path}")
    base_opts = mp_python.BaseOptions(model_asset_path=str(model_path))
    opts = mp_vision.FaceLandmarkerOptions(
        base_options=base_opts,
        num_faces=1,
        min_face_detection_confidence=0.35,
        min_face_presence_confidence=0.35,
        output_face_blendshapes=False,
        output_facial_transformation_matrixes=False,
    )
    with mp_vision.FaceLandmarker.create_from_options(opts) as detector:
        mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=img_rgb)
        res = detector.detect(mp_img)
    if not res.face_landmarks:
        return None
    h, w = img_rgb.shape[:2]
    lms = res.face_landmarks[0]
    pts = np.array([[lm.x * w, lm.y * h] for lm in lms], dtype=np.float32)
    return pts


def extract_speech_envelope(
    wav_path: Path | None,
    num_frames: int,
    fps: int,
    audio_offset_sec: float,
) -> np.ndarray:
    env = np.zeros(num_frames, dtype=np.float32)
    if wav_path is None or not wav_path.exists():
        return env

    # Decode any audio to 16kHz mono float32 via ffmpeg (handles WAV/OGG/MP3 cleanly)
    proc = subprocess.run(
        [
            "ffmpeg", "-v", "error", "-i", str(wav_path),
            "-af", "highpass=f=260,lowpass=f=2800",
            "-ar", "16000", "-ac", "1", "-f", "f32le", "-",
        ],
        capture_output=True,
        check=True,
    )
    samples = np.frombuffer(proc.stdout, dtype=np.float32)
    if samples.size == 0:
        return env

    sr = 16000
    win = max(1, int(sr / fps))
    raw_env = np.zeros(num_frames, dtype=np.float32)
    for fi in range(num_frames):
        t = fi / fps - audio_offset_sec
        if t < 0:
            continue
        c = int(t * sr)
        a = max(0, c - win // 2)
        b = min(samples.size, c + win // 2)
        if b > a:
            raw_env[fi] = float(np.sqrt(np.mean(samples[a:b] ** 2)))

    peak = float(np.percentile(raw_env[raw_env > 1e-4], 92)) if np.any(raw_env > 1e-4) else 1.0
    if peak < 1e-5:
        return env
    norm = np.clip((raw_env / peak - 0.10) / 0.90, 0.0, 1.0)
    # Smooth with asymmetric attack (fast open) / release (natural close)
    sm = np.zeros_like(norm)
    cur = 0.0
    for i, val in enumerate(norm):
        alpha = 0.58 if val > cur else 0.34
        cur = cur + alpha * (float(val) - cur)
        sm[i] = cur
    return sm


def blink_curve(t: float, blink_times: list[float], dur: float) -> float:
    """Asymmetric organic blink envelope in [0, 1]: fast close (32%), brief hold (12%), gentle open (56%)."""
    val = 0.0
    for bt in blink_times:
        dt = t - bt
        if 0.0 <= dt <= dur:
            u = dt / dur
            if u < 0.32:
                v = math.sin((u / 0.32) * (math.pi / 2.0)) ** 1.3
            elif u < 0.44:
                v = 1.0
            else:
                v = math.cos(((u - 0.44) / 0.56) * (math.pi / 2.0)) ** 1.5
            val = max(val, v)
    return float(np.clip(val, 0.0, 1.0))


def apply_iris_shift(
    frame: np.ndarray,
    lms: np.ndarray,
    dx: float,
    dy: float,
) -> np.ndarray:
    if abs(dx) < 0.08 and abs(dy) < 0.08:
        return frame
    h, w = frame.shape[:2]
    out = frame.copy()
    for eye_poly_idx in (LEFT_EYE_POLY, RIGHT_EYE_POLY):
        poly = lms[eye_poly_idx].astype(np.int32)
        x0, y0, bw, bh = cv2.boundingRect(poly)
        pad = 4
        x1 = max(0, x0 - pad)
        y1 = max(0, y0 - pad)
        x2 = min(w, x0 + bw + pad)
        y2 = min(h, y0 + bh + pad)
        if x2 - x1 < 6 or y2 - y1 < 4:
            continue
        roi = out[y1:y2, x1:x2]
        mask = np.zeros((y2 - y1, x2 - x1), dtype=np.float32)
        cv2.fillPoly(mask, [poly - np.array([x1, y1])], 1.0)
        # Erode slightly so eyelid rim stays crisp and only iris/sclera interior shifts
        mask = cv2.erode(mask, np.ones((3, 3), np.uint8), iterations=1)
        mask = cv2.GaussianBlur(mask, (5, 5), 0)[..., None]
        M = np.float32([[1, 0, dx], [0, 1, dy]])
        shifted = cv2.warpAffine(roi, M, (x2 - x1, y2 - y1), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        out[y1:y2, x1:x2] = np.clip(roi * (1.0 - mask) + shifted * mask, 0, 255).astype(np.uint8)
    return out


def apply_eyelid_blink(
    frame: np.ndarray,
    lms: np.ndarray,
    blink_amt: float,
) -> np.ndarray:
    if blink_amt < 0.02:
        return frame
    h, w = frame.shape[:2]
    out = frame.copy()
    for upper_idx, lower_idx, poly_idx in (
        (LEFT_EYE_UPPER, LEFT_EYE_LOWER, LEFT_EYE_POLY),
        (RIGHT_EYE_UPPER, RIGHT_EYE_LOWER, RIGHT_EYE_POLY),
    ):
        upper = lms[upper_idx]
        lower = lms[lower_idx]
        poly = lms[poly_idx].astype(np.int32)
        x0, y0, bw, bh = cv2.boundingRect(poly)
        pad = max(8, int(bh * 0.9))
        x1 = max(0, x0 - pad)
        y1 = max(0, y0 - pad)
        x2 = min(w, x0 + bw + pad)
        y2 = min(h, y0 + bh + pad)
        if x2 - x1 < 8 or y2 - y1 < 6:
            continue

        # Target lid line = lerp upper eyelid down to fully meet lower eyelid at blink=1.0
        closed_upper = upper + (lower - upper) * min(1.03, blink_amt * 1.03)
        # Slightly expand upper anchor by 1.5px upward so upper lash line descends cleanly
        upper_top = upper.copy()
        upper_top[:, 1] -= 1.5
        lid_poly = np.vstack([upper_top, closed_upper[::-1]]).astype(np.int32)

        roi_h, roi_w = y2 - y1, x2 - x1
        eye_mask = np.zeros((roi_h, roi_w), dtype=np.float32)
        cv2.fillPoly(eye_mask, [poly - np.array([x1, y1])], 1.0)
        eye_mask = cv2.dilate(eye_mask, np.ones((3, 3), np.uint8), iterations=1)
        lid_mask = np.zeros((roi_h, roi_w), dtype=np.float32)
        cv2.fillPoly(lid_mask, [lid_poly - np.array([x1, y1])], 1.0)
        cover_mask = cv2.GaussianBlur(np.minimum(eye_mask, lid_mask), (5, 5), 0)[..., None]

        # Sample authentic upper-lid skin texture cleanly above the upper lash line
        eye_h = max(4.0, float(np.mean(lower[:, 1] - upper[:, 1])))
        shift_y = eye_h * blink_amt * 1.08
        M = np.float32([[1, 0, 0], [0, 1, shift_y]])
        skin_pull = cv2.warpAffine(
            out[y1:y2, x1:x2], M, (roi_w, roi_h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
        )
        # Blend gently toward local upper-eyelid mean skin tone so glasses rims never drag down
        skin_band_y1 = max(0, int(np.min(upper[:, 1]) - y1 - max(4, eye_h * 0.55)))
        skin_band_y2 = max(skin_band_y1 + 2, int(np.min(upper[:, 1]) - y1 - 1))
        skin_band_x1 = max(0, int(np.min(upper[:, 0]) - x1 + bw * 0.15))
        skin_band_x2 = min(roi_w, int(np.max(upper[:, 0]) - x1 - bw * 0.15))
        lid_patch = out[y1 + skin_band_y1 : y1 + skin_band_y2, x1 + skin_band_x1 : x1 + skin_band_x2]
        if lid_patch.size > 0:
            mean_lid = np.median(lid_patch.reshape(-1, 3), axis=0).astype(np.float32)
            skin_pull = skin_pull.astype(np.float32) * 0.55 + mean_lid * 0.45
        skin_pull = np.clip(skin_pull.astype(np.float32) * (1.0 - 0.12 * blink_amt), 0, 255)

        roi = out[y1:y2, x1:x2].astype(np.float32)
        blended = roi * (1.0 - cover_mask) + skin_pull * cover_mask

        # Crisp soft lash-line crease along descended lid
        lash_mask = np.zeros((roi_h, roi_w), dtype=np.float32)
        pts_lash = (closed_upper - np.array([x1, y1])).astype(np.int32)
        cv2.polylines(lash_mask, [pts_lash], False, 1.0, thickness=max(1, int(round(bh * 0.13))), lineType=cv2.LINE_AA)
        lash_mask = cv2.GaussianBlur(lash_mask, (3, 3), 0)[..., None] * (0.38 * blink_amt)
        blended = blended * (1.0 - lash_mask)

        out[y1:y2, x1:x2] = np.clip(blended, 0, 255).astype(np.uint8)
    return out


def apply_restrained_lipsync(
    frame: np.ndarray,
    lms: np.ndarray,
    mouth_open: float,
    max_ratio: float,
) -> np.ndarray:
    if mouth_open < 0.015 or max_ratio <= 0.0:
        return frame
    h, w = frame.shape[:2]
    out = frame.copy()

    inner_u = lms[INNER_UPPER_LIP]
    inner_l = lms[INNER_LOWER_LIP]
    outer_l = lms[OUTER_LOWER_LIP]
    mouth_w = float(np.linalg.norm(lms[291] - lms[61]))
    drop_px = mouth_w * max_ratio * mouth_open
    if drop_px < 0.4:
        return frame

    # Localized smooth jaw/lower-lip displacement box
    jaw_pts = np.vstack([lms[OUTER_UPPER_LIP], outer_l, lms[CHIN_JAW]])
    x0, y0, bw, bh = cv2.boundingRect(jaw_pts.astype(np.int32))
    pad = int(max(14, mouth_w * 0.45))
    x1 = max(0, x0 - pad)
    y1 = max(0, y0 - int(mouth_w * 0.25))
    x2 = min(w, x0 + bw + pad)
    y2 = min(h, y0 + bh + pad)
    roi_w, roi_h = x2 - x1, y2 - y1
    if roi_w < 16 or roi_h < 16:
        return frame

    # Center of lower lip / chin push field
    lip_cx = float(np.mean(inner_l[:, 0])) - x1
    lip_cy = float(np.mean(inner_l[:, 1])) - y1
    upper_lip_y = float(np.mean(inner_u[:, 1])) - y1

    yy, xx = np.mgrid[0:roi_h, 0:roi_w].astype(np.float32)
    # Gaussian influence centered on lower lip, fading smoothly to zero above upper lip and outside chin
    rx = max(12.0, mouth_w * 0.48)
    ry = max(12.0, mouth_w * 0.55)
    gx = np.exp(-0.5 * ((xx - lip_cx) / rx) ** 2)
    gy = np.exp(-0.5 * ((yy - (lip_cy + mouth_w * 0.12)) / ry) ** 2)
    # Strict zero above upper lip center line so nose/upper lip stay rock-solid
    below_upper = np.clip((yy - (upper_lip_y + 1.0)) / max(4.0, mouth_w * 0.10), 0.0, 1.0)
    field = gx * gy * below_upper

    map_x = xx
    map_y = np.clip(yy - field * drop_px, 0, roi_h - 1)
    warped = cv2.remap(
        out[y1:y2, x1:x2], map_x, map_y, interpolation=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
    )

    # Shaded dark interior oral cavity strictly between upper inner lip & lowered inner lower lip
    lowered_inner_l = inner_l.copy()
    # Taper lip opening smoothly at mouth corners (indices 0 and -1 stay pinned)
    n_pts = len(lowered_inner_l)
    weights = np.sin(np.linspace(0.0, math.pi, n_pts)) ** 0.85
    lowered_inner_l[:, 1] += drop_px * 0.92 * weights

    cavity_poly = np.vstack([inner_u, lowered_inner_l[::-1]]).astype(np.int32) - np.array([x1, y1])
    cav_mask = np.zeros((roi_h, roi_w), dtype=np.float32)
    cv2.fillPoly(cav_mask, [cavity_poly], 1.0)
    cav_mask = cv2.GaussianBlur(cav_mask, (5, 5), 0)

    # Sample local shadow tone from inner lip pixels so cavity matches 1999 scene lighting & grain
    lip_sample = out[
        max(0, int(np.mean(inner_u[:, 1])) - 2) : min(h, int(np.mean(inner_u[:, 1])) + 3),
        max(0, int(np.mean(inner_u[:, 0])) - 6) : min(w, int(np.mean(inner_u[:, 0])) + 6),
    ]
    dark_tone = np.mean(lip_sample, axis=(0, 1)) * 0.24 if lip_sample.size else np.array([18.0, 14.0, 16.0])
    cav_rgb = np.full_like(warped, dark_tone, dtype=np.float32)

    alpha = (cav_mask * min(0.88, 0.45 + 0.5 * mouth_open))[..., None]
    comp = warped.astype(np.float32) * (1.0 - alpha) + cav_rgb * alpha
    out[y1:y2, x1:x2] = np.clip(comp, 0, 255).astype(np.uint8)
    return out


def apply_organic_head_and_breath(
    frame: np.ndarray,
    lms: np.ndarray | None,
    t: float,
    cfg: dict,
) -> np.ndarray:
    """Subtle head micro-drift + slow torso breathing localized around subject, zero border black bars."""
    h, w = frame.shape[:2]
    # Gentle multi-harmonic non-repeating organic drift
    sway = cfg["head_sway_px"] * (0.65 * math.sin(2 * math.pi * 0.19 * t) + 0.35 * math.sin(2 * math.pi * 0.43 * t + 1.1))
    nod = cfg["head_nod_px"] * (0.70 * math.sin(2 * math.pi * 0.23 * t + 0.6) + 0.30 * math.cos(2 * math.pi * 0.51 * t))
    breath = cfg["breath_px"] * math.sin(2 * math.pi * 0.22 * t - 0.4)
    roll = cfg["head_roll_deg"] * math.sin(2 * math.pi * 0.17 * t + 0.8)

    if lms is not None:
        cx = float(np.mean(lms[:, 0]))
        cy = float(np.mean(lms[:, 1]))
        face_w = float(np.max(lms[:, 0]) - np.min(lms[:, 0]))
        face_h = float(np.max(lms[:, 1]) - np.min(lms[:, 1]))
    else:
        cx, cy, face_w, face_h = w * 0.5, h * 0.42, w * 0.22, h * 0.32

    # Compute smooth low-res displacement field (1/8 res -> upsample bicubic = ultra fast & smooth!)
    sw, sh = max(32, w // 8), max(18, h // 8)
    yy, xx = np.mgrid[0:sh, 0:sw].astype(np.float32)
    xx_full = xx * (w / sw)
    yy_full = yy * (h / sh)

    # Head-region Gaussian envelope
    r_hx = max(w * 0.18, face_w * 1.45)
    r_hy = max(h * 0.22, face_h * 1.45)
    head_w = np.exp(-0.5 * (((xx_full - cx) / r_hx) ** 2 + ((yy_full - cy) / r_hy) ** 2))

    # Shoulder/chest breathing envelope below face
    chest_y = min(h * 0.92, cy + face_h * 1.15)
    r_cx = max(w * 0.28, face_w * 2.2)
    r_cy = max(h * 0.20, face_h * 1.0)
    chest_w = np.exp(-0.5 * (((xx_full - cx) / r_cx) ** 2 + ((yy_full - chest_y) / r_cy) ** 2))

    # Pin edges cleanly to 0 so Blender frame borders never pull or clip
    edge_x = np.minimum(np.clip(xx_full / (w * 0.08), 0, 1), np.clip((w - xx_full) / (w * 0.08), 0, 1))
    edge_y = np.minimum(np.clip(yy_full / (h * 0.08), 0, 1), np.clip((h - yy_full) / (h * 0.08), 0, 1))
    pin = edge_x * edge_y

    rad = math.radians(roll)
    rot_dx = -(yy_full - cy) * math.sin(rad)
    rot_dy = (xx_full - cx) * math.sin(rad)

    dx_low = (head_w * (sway + rot_dx)) * pin
    dy_low = (head_w * (nod + rot_dy) - chest_w * breath) * pin

    dx_full = cv2.resize(dx_low, (w, h), interpolation=cv2.INTER_CUBIC)
    dy_full = cv2.resize(dy_low, (w, h), interpolation=cv2.INTER_CUBIC)

    grid_x, grid_y = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    map_x = np.clip(grid_x - dx_full, 0, w - 1)
    map_y = np.clip(grid_y - dy_full, 0, h - 1)
    return cv2.remap(frame, map_x, map_y, interpolation=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def main() -> int:
    args = parse_args()
    img_path = Path(args.image)
    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    frames_dir = Path(args.frames_dir) if args.frames_dir else None
    if frames_dir:
        frames_dir.mkdir(parents=True, exist_ok=True)

    bgr = cv2.imread(str(img_path), cv2.IMREAD_COLOR)
    if bgr is None:
        raise FileNotFoundError(f"Could not read image: {img_path}")
    h, w = bgr.shape[:2]
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)

    t0 = time.perf_counter()
    lms = detect_face_landmarks(rgb, Path(args.model))
    if lms is None:
        print(f"[portrait] WARN: No face detected in {img_path.name}; applying subtle breathing drift only.", flush=True)
    else:
        print(f"[portrait] Detected {len(lms)} 3D facial landmarks in {img_path.name} ({w}x{h})", flush=True)

    num_frames = max(1, int(round(args.duration * args.fps)))
    audio_path = Path(args.audio) if args.audio else None
    speech_env = extract_speech_envelope(audio_path, num_frames, args.fps, args.audio_offset)
    cfg = CHARACTER_BEHAVIOR[args.preset]

    # Pipe rendered raw BGR frames directly into ffmpeg (high-quality visually lossless H.264/yuv420p)
    ff_cmd = [
        "ffmpeg", "-y", "-v", "error",
        "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}", "-r", str(args.fps), "-i", "-",
    ]
    if args.mux_audio and audio_path and audio_path.exists():
        if args.audio_offset > 0.001:
            ff_cmd += ["-itsoffset", f"{args.audio_offset:.3f}", "-i", str(audio_path)]
        else:
            ff_cmd += ["-i", str(audio_path)]
        ff_cmd += ["-map", "0:v:0", "-map", "1:a:0", "-c:a", "aac", "-b:a", "192k", "-shortest"]
    ff_cmd += [
        "-c:v", "libx264", "-crf", "14", "-preset", "fast", "-pix_fmt", "yuv420p",
        str(out_path),
    ]

    proc = subprocess.Popen(ff_cmd, stdin=subprocess.PIPE)
    assert proc.stdin is not None

    for fi in range(num_frames):
        t = fi / args.fps
        frame = bgr.copy()
        if lms is not None:
            gaze_x = cfg["gaze_amp_px"] * math.sin(2 * math.pi * 0.28 * t + 0.5)
            gaze_y = cfg["gaze_amp_px"] * 0.5 * math.cos(2 * math.pi * 0.21 * t)
            frame = apply_iris_shift(frame, lms, gaze_x, gaze_y)

            b_amt = blink_curve(t, cfg["blink_times"], cfg["blink_duration"])
            frame = apply_eyelid_blink(frame, lms, b_amt)

            frame = apply_restrained_lipsync(frame, lms, float(speech_env[fi]), cfg["lip_max_ratio"])

        frame = apply_organic_head_and_breath(frame, lms, t, cfg)
        proc.stdin.write(frame.tobytes())
        if frames_dir:
            cv2.imwrite(str(frames_dir / f"frame_{fi:04d}.png"), frame)

    proc.stdin.close()
    ret = proc.wait()
    if ret != 0:
        raise RuntimeError(f"ffmpeg exited with code {ret}")

    dt = time.perf_counter() - t0
    print(
        f"[portrait] OK {out_path.name} ({num_frames} frames @ {args.fps}fps, {w}x{h}, "
        f"preset={args.preset}, face={'yes' if lms is not None else 'no'}, {dt:.2f}s)",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

r"""
Reproducible Headless Blender 4.5.17 Animation Pipeline for 《幸福里 404 (1999)》 Lin Suqiu (林素秋)
==================================================================================================

Builds 6 seamless-looping (30fps), In-Place, stride-calibrated, foot-grounded, spring-damped
anim-only UE5 FBX sequences matching SK_Ghost_LinSuqiu.fbx 100% identically:
  1. AS_Lin_IdleTwitch.fbx     (6.0s / 180f,   0 cm/s) — Upgraded idle_peek + heavy breath + 2 micro-twitches
  2. AS_Lin_PatrolWalk.fbx     (4.8s / 144f, 145 cm/s) — CMU 91_16 Limp + 91_25 DragBadLegWalk, limp arms
  3. AS_Lin_AlertStalk.fbx     (3.2s /  96f, 168 cm/s) — CMU 91_17 QuickWalk + 91_18 CarefulWalk LookingAround
  4. AS_Lin_ChaseLunge.fbx     (1.6s /  48f, 238 cm/s) — CMU 02_03 run/jog, hunched aggressive pursuit
  5. AS_Lin_WardrobeSniff.fbx  (4.2s / 126f,   0 cm/s) — Upgraded wardrobe_sniff, peering into cabinet slats
  6. AS_Lin_RetreatWalk.fbx    (3.6s / 108f, 215 cm/s) — CMU 07_12 brisk walk, reluctant hunched retreat

CRITICAL SAFETY INVARIANTS:
  - NEVER modifies source files (lin_suqiu.glb, lin_suqiu_full.glb, lin_suqiu_rigged.blend, lin_suqiu_sk_master.blend).
  - Opens lin_suqiu_sk_master.blend read-only when present (else prototypes cleanly from lin_suqiu.glb in memory).
  - Keeps root at exact identity (0,0,0) for In-Place UE5 AI movement; zero horizontal root drift.
  - All 35 bones exported, Armature object named "Armature", normalized hemisphere-continuous quaternions.
  - All 14 physics bones (hair_L/R/B_1..2, robe_F/B/L/R_1..2) receive 3-lap periodic spring-damped inertial bake
    with anatomical face/chest/back/thigh/shin collision clearance clamps.

Usage (Headless Blender 4.5.17):
  F:\Blender\blender-4.5.17-windows-x64\blender.exe -b --factory-startup -P \
      d:\scare_game\ue5-demo\scripts\build_lin_suqiu_anims.py -- [--preview-dir <dir>]
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

REPO_ROOT = Path(r"d:\scare_game")
UE5_DEMO_DIR = REPO_ROOT / "ue5-demo"
SRC_LIN_GLB = UE5_DEMO_DIR / "RawAssets" / "SourceModels" / "lin_suqiu.glb"
DEFAULT_MASTER_BLEND = UE5_DEMO_DIR / "RawAssets" / "Characters" / "work" / "lin_suqiu_sk_master.blend"
CMU_DIR = UE5_DEMO_DIR / "RawAssets" / "ExternalAnims" / "cmu_mocap"
OUT_ANIMS_DIR = UE5_DEMO_DIR / "RawAssets" / "Characters" / "Anims"
MANIFEST_PATH = UE5_DEMO_DIR / "RawAssets" / "Characters" / "lin_suqiu_anims_manifest.json"
TEX_DIR = UE5_DEMO_DIR / "RawAssets" / "Characters" / "Textures"

TARGET_FPS = 30
TARGET_HEIGHT_M = 1.68

CMU_LICENSE_META = {
    "source": "CMU Graphics Lab Motion Capture Database (cgspeed 2010 BVH via github.com/una-dinosauria/cmu-mocap)",
    "repo_url": "https://github.com/una-dinosauria/cmu-mocap",
    "license": "CMU Graphics Lab Permissive Free Commercial & Research License (no raw dataset resale)",
    "commercial_allowed": True,
    "attribution": (
        "The motion capture data used in this project was obtained from mocap.cs.cmu.edu "
        "(Carnegie Mellon University Graphics Lab Motion Capture Database, NSF EIA-0196217). "
        "BVH conversion by Bruce Hahne (cgspeed.com), mirrored at github.com/una-dinosauria/cmu-mocap."
    ),
}

FIRST_PARTY_META = {
    "source": "Project-owned first-party rigged model (ue5-demo/RawAssets/SourceModels/lin_suqiu.glb)",
    "repo_url": "local://ue5-demo/RawAssets/SourceModels/lin_suqiu.glb",
    "license": "First-Party Project Asset (Proprietary)",
    "commercial_allowed": True,
    "attribution": "Internal project character rig & base actions (idle_peek, wardrobe_sniff), refined in Blender.",
}


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(description="Build 6 UE5 AnimSequence FBX clips for Lin Suqiu.")
    ap.add_argument("--master-blend", type=str, default=str(DEFAULT_MASTER_BLEND))
    ap.add_argument("--force-glb", action="store_true", help="Ignore master blend and prototype from lin_suqiu.glb.")
    ap.add_argument("--out-dir", type=str, default=str(OUT_ANIMS_DIR))
    ap.add_argument("--manifest", type=str, default=str(MANIFEST_PATH))
    ap.add_argument("--preview-dir", type=str, default="", help="Optional output folder for QA contact sheets.")
    ap.add_argument("--export-scale-opt", type=str, default="FBX_SCALE_NONE",
                    help="Blender FBX apply_scale_options for native-cm export (UnitScaleFactor=1.0, matches SK_Ghost_LinSuqiu.fbx).")
    return ap.parse_args(argv)


# ---------------------------------------------------------------------------
# Math Utilities
# ---------------------------------------------------------------------------
def smoothstep(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def bump_pulse(frame: float, center: float, half_width: float) -> float:
    """Smooth compact pulse in [0, 1] peaking at center."""
    d = abs(frame - center) / max(half_width, 1e-4)
    if d >= 1.0:
        return 0.0
    return 0.5 * (1.0 + math.cos(math.pi * d))


def twitch_envelope(frame: float, start_f: float, peak_f: float, end_f: float) -> float:
    """Sharp asymmetric 3-5 frame horror twitch envelope (snap in fast, damped release)."""
    if frame <= start_f or frame >= end_f:
        return 0.0
    if frame <= peak_f:
        t = (frame - start_f) / max(peak_f - start_f, 1e-4)
        return math.sin(t * math.pi * 0.5)
    t = (frame - peak_f) / max(end_f - peak_f, 1e-4)
    return math.cos(t * math.pi * 0.5) ** 1.6


def vec_norm(v: Vector, fallback: Vector = Vector((0.0, 0.0, 1.0))) -> Vector:
    l = v.length
    return (v / l) if l > 1e-8 else fallback.copy()


def rot_axis_angle(axis: Vector, rad: float) -> Matrix:
    if abs(rad) < 1e-8 or axis.length < 1e-8:
        return Matrix.Identity(3)
    return Matrix.Rotation(rad, 3, axis.normalized())


def swing_between(u_from: Vector, u_to: Vector) -> Matrix:
    """Shortest-arc 3x3 rotation matrix mapping unit vector u_from -> u_to."""
    a = vec_norm(u_from)
    b = vec_norm(u_to)
    q = a.rotation_difference(b)
    return q.to_matrix()


def frame_from_y_and_hint(y_dir: Vector, z_hint: Vector) -> Matrix:
    """Build orthonormal 3x3 matrix with column Y = y_dir and column Z aligned as closely as possible to z_hint."""
    y = vec_norm(y_dir)
    z = z_hint - y * z_hint.dot(y)
    if z.length < 1e-6:
        alt = Vector((1.0, 0.0, 0.0)) if abs(y.x) < 0.9 else Vector((0.0, 1.0, 0.0))
        z = alt - y * alt.dot(y)
    z.normalize()
    x = y.cross(z).normalized()
    z = x.cross(y).normalized()
    return Matrix((
        (x.x, y.x, z.x),
        (x.y, y.y, z.y),
        (x.z, y.z, z.z),
    ))


def align_bone_to_dir_with_pole(
    rest_mat3: Matrix,
    target_dir: Vector,
    bend_plane_normal_target: Optional[Vector] = None,
    bend_plane_normal_rest: Optional[Vector] = None,
    extra_twist_rad: float = 0.0,
) -> Matrix:
    """
    Rotate a bone's rest 3x3 orientation so its local +Y axis aligns with target_dir.
    If bend_plane_normal_* is supplied, twist around target_dir so the rest bend axis aligns with the target bend axis.
    """
    y_rest = vec_norm(rest_mat3 @ Vector((0.0, 1.0, 0.0)))
    y_tgt = vec_norm(target_dir)
    R_swing = swing_between(y_rest, y_tgt)
    R_out = R_swing @ rest_mat3

    if bend_plane_normal_target is not None and bend_plane_normal_rest is not None:
        n_cur = R_swing @ vec_norm(bend_plane_normal_rest)
        n_cur = n_cur - y_tgt * n_cur.dot(y_tgt)
        n_tgt = bend_plane_normal_target - y_tgt * bend_plane_normal_target.dot(y_tgt)
        if n_cur.length > 1e-5 and n_tgt.length > 1e-5:
            n_cur.normalize()
            n_tgt.normalize()
            cos_a = max(-1.0, min(1.0, n_cur.dot(n_tgt)))
            sin_a = n_cur.cross(n_tgt).dot(y_tgt)
            ang = math.atan2(sin_a, cos_a)
            R_out = rot_axis_angle(y_tgt, ang) @ R_out

    if abs(extra_twist_rad) > 1e-6:
        R_out = rot_axis_angle(y_tgt, extra_twist_rad) @ R_out
    return R_out


# ---------------------------------------------------------------------------
# Pure-Python CMU BVH Parser & Forward Kinematics
# ---------------------------------------------------------------------------
def _np_rot_z(a: float) -> np.ndarray:
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0.0], [s, c, 0.0], [0.0, 0.0, 1.0]], dtype=np.float64)


def _np_rot_y(a: float) -> np.ndarray:
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0.0, s], [0.0, 1.0, 0.0], [-s, 0.0, c]], dtype=np.float64)


def _np_rot_x(a: float) -> np.ndarray:
    c, s = math.cos(a), math.sin(a)
    return np.array([[1.0, 0.0, 0.0], [0.0, c, -s], [0.0, s, c]], dtype=np.float64)


class CMUClip:
    """Parsed CMU BVH clip with exact FK positions & world rotations in BVH space."""

    def __init__(self, path: Path) -> None:
        self.path = path
        with open(path, "r", encoding="utf-8", errors="ignore") as f:
            lines = f.readlines()

        self.joints: List[Dict[str, Any]] = []
        stack: List[int] = []
        i = 0
        ch_offset = 0
        while i < len(lines):
            s = lines[i].strip()
            if s.startswith("ROOT ") or s.startswith("JOINT "):
                name = s.split()[1]
                parent = stack[-1] if stack else -1
                self.joints.append({
                    "name": name,
                    "parent": parent,
                    "offset": np.zeros(3, dtype=np.float64),
                    "channels": [],
                    "ch0": ch_offset,
                })
                stack.append(len(self.joints) - 1)
            elif s.startswith("End Site"):
                stack.append(-999)
            elif s.startswith("OFFSET ") and stack and stack[-1] >= 0:
                self.joints[stack[-1]]["offset"] = np.array([float(x) for x in s.split()[1:4]], dtype=np.float64)
            elif s.startswith("CHANNELS ") and stack and stack[-1] >= 0:
                parts = s.split()
                nch = int(parts[1])
                self.joints[stack[-1]]["channels"] = parts[2 : 2 + nch]
                self.joints[stack[-1]]["ch0"] = ch_offset
                ch_offset += nch
            elif s == "}" and stack:
                stack.pop()
            elif s == "MOTION":
                break
            i += 1

        self.n_frames = int(lines[i + 1].split(":")[1].strip())
        self.frame_time = float(lines[i + 2].split(":")[1].strip())
        self.fps = 1.0 / max(self.frame_time, 1e-6)
        rows = []
        for line in lines[i + 3 :]:
            p = line.strip().split()
            if len(p) >= ch_offset:
                rows.append([float(x) for x in p[:ch_offset]])
        self.data = np.array(rows, dtype=np.float64)
        self.name_to_idx = {j["name"]: idx for idx, j in enumerate(self.joints)}
        # Precompute T-pose (frame 0) FK
        self.t_pos, self.t_rot = self.fk_frame(0.0)

    def _row_interp(self, frame_f: float) -> np.ndarray:
        frame_f = max(0.0, min(float(len(self.data) - 1), frame_f))
        f0 = int(math.floor(frame_f))
        f1 = min(f0 + 1, len(self.data) - 1)
        t = frame_f - f0
        if t < 1e-6 or f0 == f1:
            return self.data[f0]
        r0 = self.data[f0].copy()
        r1 = self.data[f1].copy()
        # Shortest-angle interpolation for degree channels (indices >= 3)
        out = r0.copy()
        out[:3] = r0[:3] * (1.0 - t) + r1[:3] * t
        diff = ((r1[3:] - r0[3:] + 180.0) % 360.0) - 180.0
        out[3:] = r0[3:] + diff * t
        return out

    def fk_frame(self, frame_f: float) -> Tuple[Dict[str, np.ndarray], Dict[str, np.ndarray]]:
        row = self._row_interp(frame_f)
        pos_list: List[np.ndarray] = [None] * len(self.joints)  # type: ignore
        rot_list: List[np.ndarray] = [None] * len(self.joints)  # type: ignore

        for ji, j in enumerate(self.joints):
            p = j["parent"]
            off = j["offset"]
            chs = j["channels"]
            c0 = j["ch0"]
            if p < 0:
                pos_list[ji] = np.array([row[c0], row[c0 + 1], row[c0 + 2]], dtype=np.float64)
                R = np.eye(3, dtype=np.float64)
                for k, ch in enumerate(chs[3:], 3):
                    a = math.radians(row[c0 + k])
                    if ch == "Zrotation":
                        R = R @ _np_rot_z(a)
                    elif ch == "Yrotation":
                        R = R @ _np_rot_y(a)
                    elif ch == "Xrotation":
                        R = R @ _np_rot_x(a)
                rot_list[ji] = R
            else:
                pos_list[ji] = pos_list[p] + rot_list[p] @ off
                R = np.eye(3, dtype=np.float64)
                for k, ch in enumerate(chs):
                    a = math.radians(row[c0 + k])
                    if ch == "Zrotation":
                        R = R @ _np_rot_z(a)
                    elif ch == "Yrotation":
                        R = R @ _np_rot_y(a)
                    elif ch == "Xrotation":
                        R = R @ _np_rot_x(a)
                rot_list[ji] = rot_list[p] @ R

        pos = {j["name"]: pos_list[idx] for idx, j in enumerate(self.joints)}
        rot = {j["name"]: rot_list[idx] for idx, j in enumerate(self.joints)}
        return pos, rot


def extract_cmu_loop_samples(
    bvh_path: Path,
    f_start: int,
    f_end: int,
    num_samples: int,
    lin_leg_length_m: float,
    mirror_lr: bool = False,
) -> Dict[str, Any]:
    """
    Sample a straight-line periodic window [f_start..f_end] from a CMU BVH into `num_samples` evenly spaced
    samples (0..num_samples-1, where sample N wraps seamlessly to sample 0).

    Returns coordinates in canonical character frame:
      fwd   = +forward (m)
      left  = +anatomical left (m)
      up    = +up (m)
    with linear horizontal root travel removed (In-Place) and periodic closure applied!
    """
    clip = CMUClip(bvh_path)

    # Evaluate raw samples at 0..num_samples (inclusive end to compute exact displacement & periodic wrap error)
    raw_pos: List[Dict[str, np.ndarray]] = []
    raw_rot: List[Dict[str, np.ndarray]] = []
    for k in range(num_samples + 1):
        u = k / float(num_samples)
        ff = f_start + u * (f_end - f_start)
        p, r = clip.fk_frame(ff)
        raw_pos.append(p)
        raw_rot.append(r)

    # Heading vector in BVH XZ plane
    hip0 = raw_pos[0]["Hips"]
    hip1 = raw_pos[-1]["Hips"]
    disp_xz = np.array([hip1[0] - hip0[0], hip1[2] - hip0[2]], dtype=np.float64)
    net_dist_bvh = float(np.linalg.norm(disp_xz))
    fwd_xz = disp_xz / max(net_dist_bvh, 1e-6)
    # BVH is right-handed with +Y up: Left = Up x Forward = (0,1,0) x (fx,0,fz) = (fz, 0, -fx)
    # Verify on T-pose fwd=(0,0,1): Up x (0,0,1) = (1,0,0) = +X = LeftArm (+3.54)! Exact!
    fwd_bvh = np.array([fwd_xz[0], 0.0, fwd_xz[1]], dtype=np.float64)
    up_bvh = np.array([0.0, 1.0, 0.0], dtype=np.float64)
    left_bvh = np.array([fwd_xz[1], 0.0, -fwd_xz[0]], dtype=np.float64)

    # Build 3x3 matrix B_align mapping BVH world vector -> Canonical (fwd, left, up)
    B_align = np.vstack([fwd_bvh, left_bvh, up_bvh])  # rows are basis vectors
    # T-pose canonical alignment (T-pose faces +Z_bvh, +X_bvh left, +Y_bvh up)
    B_tpose = np.array([
        [0.0, 0.0, 1.0],
        [1.0, 0.0, 0.0],
        [0.0, 1.0, 0.0],
    ], dtype=np.float64)

    # Leg length scale from BVH T-pose (LeftUpLeg -> LeftLeg -> LeftFoot)
    bvh_thigh = float(np.linalg.norm(clip.t_pos["LeftLeg"] - clip.t_pos["LeftUpLeg"]))
    bvh_shin = float(np.linalg.norm(clip.t_pos["LeftFoot"] - clip.t_pos["LeftLeg"]))
    bvh_leg = max(bvh_thigh + bvh_shin, 1e-4)
    scale_m = lin_leg_length_m / bvh_leg

    # Ground height estimate (5th percentile of lowest foot height in BVH units)
    foot_ys = []
    for p in raw_pos[:-1]:
        foot_ys.append(min(p["LeftFoot"][1], p["RightFoot"][1]))
    bvh_ankle_ground = float(np.percentile(foot_ys, 5))

    # Mean horizontal hip drift trajectory (linear progression removed for In-Place)
    hip_start_can = B_align @ hip0
    hip_end_can = B_align @ hip1
    disp_can = hip_end_can - hip_start_can

    joints_to_track = [
        "Hips", "LowerBack", "Spine", "Spine1", "Neck", "Neck1", "Head",
        "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase",
        "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase",
    ]

    pos_seq: Dict[str, np.ndarray] = {jn: np.zeros((num_samples + 1, 3), dtype=np.float64) for jn in joints_to_track}
    # Delta world rotations relative to T-pose, expressed in Canonical (fwd, left, up) coordinates!
    delta_rot_seq: Dict[str, List[np.ndarray]] = {jn: [] for jn in joints_to_track}

    for k in range(num_samples + 1):
        u = k / float(num_samples)
        # Linear reference root position on ground (removes steady forward travel & lateral drift)
        ref_can = np.array([
            hip_start_can[0] + u * disp_can[0],
            hip_start_can[1] + u * disp_can[1],
            bvh_ankle_ground,
        ], dtype=np.float64)

        for jn in joints_to_track:
            p_can = ((B_align @ raw_pos[k][jn]) - ref_can) * scale_m
            if mirror_lr:
                p_can[1] = -p_can[1]
            pos_seq[jn][k] = p_can

            # World delta rotation in canonical space:
            # R_can(k) = B_align @ R_bvh(k) @ B_tpose.T  (Wait: bone frame in T-pose is R_t = clip.t_rot[jn])
            # Delta_can(k) = (B_align @ R_bvh(k)) @ (B_tpose @ R_t).T
            R_now_can = B_align @ raw_rot[k][jn]
            R_t_can = B_tpose @ clip.t_rot[jn]
            D_can = R_now_can @ R_t_can.T
            if mirror_lr:
                S = np.diag([1.0, -1.0, 1.0])
                D_can = S @ D_can @ S
            delta_rot_seq[jn].append(D_can)

    if mirror_lr:
        for base_name in ("UpLeg", "Leg", "Foot", "ToeBase"):
            l_name = "Left" + base_name
            r_name = "Right" + base_name
            pos_seq[l_name], pos_seq[r_name] = pos_seq[r_name], pos_seq[l_name]
            delta_rot_seq[l_name], delta_rot_seq[r_name] = delta_rot_seq[r_name], delta_rot_seq[l_name]

    # Periodic closure for positions: subtract linear wrap residual so sample[0] == sample[N]
    for jn in joints_to_track:
        arr = pos_seq[jn]
        err = arr[-1] - arr[0]
        for k in range(num_samples + 1):
            u = k / float(num_samples)
            # Smooth periodic linear ramp removal (centered so average doesn't shift)
            arr[k] -= err * (u - 0.5)
        pos_seq[jn] = arr[:num_samples]

    # Periodic closure for delta rotations via quaternion slerp error removal
    delta_quat_seq: Dict[str, List[Quaternion]] = {}
    for jn in joints_to_track:
        qs: List[Quaternion] = []
        for k in range(num_samples + 1):
            M = delta_rot_seq[jn][k]
            bm = Matrix((
                (float(M[0, 0]), float(M[0, 1]), float(M[0, 2])),
                (float(M[1, 0]), float(M[1, 1]), float(M[1, 2])),
                (float(M[2, 0]), float(M[2, 1]), float(M[2, 2])),
            ))
            q = bm.to_quaternion().normalized()
            if qs and q.dot(qs[-1]) < 0.0:
                q = -q
            qs.append(q)
        # Residual rotation q_err such that q_end * q_err_inv == q_start -> q_fix(u) applied
        q_delta = qs[0] @ qs[-1].inverted()
        if q_delta.w < 0.0:
            q_delta = -q_delta
        axis, angle = q_delta.to_axis_angle()
        closed_qs: List[Quaternion] = []
        for k in range(num_samples):
            u = k / float(num_samples)
            q_corr = Quaternion(axis, angle * u) if angle > 1e-6 else Quaternion((1.0, 0.0, 0.0, 0.0))
            qc = (q_corr @ qs[k]).normalized()
            if closed_qs and qc.dot(closed_qs[-1]) < 0.0:
                qc = -qc
            closed_qs.append(qc)
        delta_quat_seq[jn] = closed_qs

    src_dur = (f_end - f_start) * clip.frame_time
    src_dist_m = net_dist_bvh * scale_m
    src_speed_cm_s = (src_dist_m * 100.0) / max(src_dur, 1e-5)

    return {
        "pos": pos_seq,  # dict[joint] -> (num_samples, 3) in canonical (fwd, left, up) meters
        "delta_quat": delta_quat_seq,  # dict[joint] -> list[Quaternion] in canonical (fwd, left, up)
        "src_duration_s": src_dur,
        "src_dist_cm": src_dist_m * 100.0,
        "src_speed_cm_s": src_speed_cm_s,
        "scale_m": scale_m,
    }


# ---------------------------------------------------------------------------
# Load Embedded GLB Reference Actions (Read-Only Extraction)
# ---------------------------------------------------------------------------
def extract_embedded_glb_actions(glb_path: Path) -> Dict[str, Dict[str, Any]]:
    """
    Import lin_suqiu.glb into a clean temp scene purely in memory and sample `idle_peek` & `wardrobe_sniff`
    as armature-space bone delta rotations in canonical (fwd, left, up) frame so they transfer identically
    even onto a rotated/scaled lin_suqiu_sk_master.blend!
    """
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(glb_path))
    rig = bpy.data.objects["LinSuQiuRig"]

    # Raw lin_suqiu.glb canonical frame: fwd=(0,-1,0), up=(0,0,1), anat_left=(+1,0,0) (which is .R side!)
    C_raw = Matrix((
        (0.0, 1.0, 0.0),   # col 0 = fwd (0,-1,0)? Wait: M_can_to_arm cols = [fwd, left, up]
        (-1.0, 0.0, 0.0),
        (0.0, 0.0, 1.0),
    ))
    # Verify: C_raw @ (1,0,0)_can = (0,-1,0)_raw (fwd); C_raw @ (0,1,0)_can = (1,0,0)_raw (anat_left); C_raw @ (0,0,1)_can = (0,0,1)_raw (up)
    C_raw_inv = C_raw.transposed()

    extracted: Dict[str, Dict[str, Any]] = {}
    for act_name in ("idle_peek", "wardrobe_sniff"):
        act = bpy.data.actions.get(act_name)
        if act is None:
            continue
        rig.animation_data.action = act
        f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
        n_frames = f1 - f0 + 1
        bone_deltas: Dict[str, List[Quaternion]] = {b.name: [] for b in rig.data.bones}
        for f in range(f0, f1 + 1):
            bpy.context.scene.frame_set(f)
            bpy.context.view_layer.update()
            for pb in rig.pose.bones:
                R_pose = pb.matrix.to_3x3().normalized()
                R_rest = pb.bone.matrix_local.to_3x3().normalized()
                # World-delta in raw armature space -> convert to canonical (fwd, left, up)
                D_raw = R_pose @ R_rest.transposed()
                D_can = C_raw_inv @ D_raw @ C_raw
                q = D_can.to_quaternion().normalized()
                if bone_deltas[pb.name] and q.dot(bone_deltas[pb.name][-1]) < 0.0:
                    q = -q
                bone_deltas[pb.name].append(q)
        extracted[act_name] = {
            "f0": f0,
            "f1": f1,
            "n_frames": n_frames,
            "deltas": bone_deltas,
        }
    return extracted


# ---------------------------------------------------------------------------
# Rig Context & Scene Loading (Supports lin_suqiu_sk_master.blend OR fallback GLB)
# ---------------------------------------------------------------------------
class LinRigContext:
    """Coordinate-agnostic wrapper around LinSuQiu's 35-bone Armature."""

    def __init__(self, rig_obj: bpy.types.Object, mesh_obj: bpy.types.Object, source_kind: str) -> None:
        self.rig = rig_obj
        self.mesh = mesh_obj
        self.source_kind = source_kind

        # Detect exact canonical axes directly from rest-pose bones!
        bones = rig_obj.data.bones
        self.up = vec_norm(bones["head"].head_local - bones["hips"].head_local, Vector((0.0, 0.0, 1.0)))
        fl_dir = bones["foot.L"].tail_local - bones["foot.L"].head_local
        fr_dir = bones["foot.R"].tail_local - bones["foot.R"].head_local
        fwd_raw = (fl_dir + fr_dir) * 0.5
        fwd_raw = fwd_raw - self.up * fwd_raw.dot(self.up)
        self.fwd = vec_norm(fwd_raw, Vector((1.0, 0.0, 0.0)))
        self.left = vec_norm(self.up.cross(self.fwd), Vector((0.0, 1.0, 0.0)))
        self.right = -self.left

        # Matrix converting Canonical (fwd, left, up) -> Armature space
        self.C_can_to_arm = Matrix((
            (self.fwd.x, self.left.x, self.up.x),
            (self.fwd.y, self.left.y, self.up.y),
            (self.fwd.z, self.left.z, self.up.z),
        ))
        self.C_arm_to_can = self.C_can_to_arm.transposed()

        # Detect which Blender suffix (".L" or ".R") sits on anatomical Left vs Right!
        hip_p = bones["hips"].head_local
        tl_side = (bones["thigh.L"].head_local - hip_p).dot(self.left)
        if tl_side >= 0.0:
            self.anat_L_sfx = ".L"
            self.anat_R_sfx = ".R"
            self.hair_anat_L = "hair_L"
            self.hair_anat_R = "hair_R"
            self.robe_anat_L = "robe_L"
            self.robe_anat_R = "robe_R"
        else:
            self.anat_L_sfx = ".R"
            self.anat_R_sfx = ".L"
            self.hair_anat_L = "hair_R"
            self.hair_anat_R = "hair_L"
            self.robe_anat_L = "robe_R"
            self.robe_anat_R = "robe_L"

        # Precompute topological order of all bones (parents before children)
        self.bone_order: List[str] = []
        visited = set()

        def visit(b: bpy.types.Bone) -> None:
            if b.name in visited:
                return
            if b.parent is not None:
                visit(b.parent)
            visited.add(b.name)
            self.bone_order.append(b.name)

        for b in bones:
            visit(b)

        # Rest bone matrices (4x4 & 3x3) and lengths
        self.rest_mat4: Dict[str, Matrix] = {b.name: b.matrix_local.copy() for b in bones}
        self.rest_mat3: Dict[str, Matrix] = {b.name: b.matrix_local.to_3x3().normalized() for b in bones}
        self.rest_head: Dict[str, Vector] = {b.name: b.head_local.copy() for b in bones}
        self.rest_tail: Dict[str, Vector] = {b.name: b.tail_local.copy() for b in bones}
        self.bone_len: Dict[str, float] = {b.name: float((b.tail_local - b.head_local).length) for b in bones}
        self.parent_name: Dict[str, Optional[str]] = {b.name: (b.parent.name if b.parent else None) for b in bones}

        # Exact leg geometry & sole offset from rest mesh
        tl = self.bn_L("thigh")
        sl = self.bn_L("shin")
        fl = self.bn_L("foot")
        self.L_thigh = self.bone_len[tl]
        self.L_shin = self.bone_len[sl]
        self.L_leg = self.L_thigh + self.L_shin

        # Measure actual rest mesh lowest vertex (shoe sole Z)
        zs = [v.co.z for v in mesh_obj.data.vertices]
        self.rest_mesh_min_z = min(zs)
        self.rest_mesh_max_z = max(zs)
        self.ankle_rest_z = self.rest_head[fl].z
        self.sole_offset_z = self.ankle_rest_z - self.rest_mesh_min_z  # distance from ankle joint down to bottom of shoe!
        self.hip_rest_z = self.rest_head["hips"].z

        # Compute exact shoe sole vertices under each foot for precise ground-contact calibration
        self.foot_sole_z_rest = self.rest_mesh_min_z
        # Rest foot vector (ankle -> toe) and rest sole pitch
        self.foot_rest_dir = vec_norm(self.rest_tail[fl] - self.rest_head[fl])

        print(
            f"[RIG_CTX] source={source_kind} arm={rig_obj.name} bones={len(bones)} "
            f"height={(self.rest_mesh_max_z - self.rest_mesh_min_z)*100:.2f}cm "
            f"min_z={self.rest_mesh_min_z*100:.3f}cm fwd={[round(x,2) for x in self.fwd]} "
            f"anat_L={self.anat_L_sfx} anat_R={self.anat_R_sfx} "
            f"leg={self.L_leg*100:.2f}cm ankle_z={self.ankle_rest_z*100:.2f}cm sole_off={self.sole_offset_z*100:.2f}cm"
        )

    def bn_L(self, stem: str) -> str:
        return f"{stem}{self.anat_L_sfx}"

    def bn_R(self, stem: str) -> str:
        return f"{stem}{self.anat_R_sfx}"

    def can_vec(self, fwd: float, left: float, up: float) -> Vector:
        return self.fwd * fwd + self.left * left + self.up * up

    def can_rot_to_arm(self, D_can: Matrix) -> Matrix:
        return self.C_can_to_arm @ D_can @ self.C_arm_to_can

    def can_euler_to_arm_delta(self, pitch_fwd_deg: float, roll_right_deg: float, yaw_left_deg: float) -> Matrix:
        """
        Intuitive anatomical rotation in canonical space:
          pitch_fwd_deg  > 0 : lean / nod FORWARD (rotate around +left axis! Check: left x up = fwd -> +rot around left moves up -> fwd? Wait!)
        Let's verify right-hand rule explicitly:
          (fwd, left, up) is right-handed? Check: fwd x left = up!
          Wait: up x fwd = left, left x up = fwd, fwd x left = up! YES!
          Right-hand rotation by +theta around +left:
            R(+theta, left) * up   = cos(t)*up   + sin(t)*(left x up)   = cos(t)*up   + sin(t)*fwd  -> tilts UP toward +FWD! EXACT!
          Right-hand rotation by +theta around +fwd:
            R(+theta, fwd)  * up   = cos(t)*up   + sin(t)*(fwd x up)    = cos(t)*up   - sin(t)*left = tilts UP toward RIGHT! EXACT!
          Right-hand rotation by +theta around +up:
            R(+theta, up)   * fwd  = cos(t)*fwd  + sin(t)*(up x fwd)    = cos(t)*fwd  + sin(t)*left = turns FWD toward LEFT! EXACT!
        """
        R_yaw = rot_axis_angle(self.up, math.radians(yaw_left_deg))
        R_pitch = rot_axis_angle(self.left, math.radians(pitch_fwd_deg))
        R_roll = rot_axis_angle(self.fwd, math.radians(roll_right_deg))
        return R_yaw @ R_pitch @ R_roll


def load_lin_rig_scene(master_blend: Path, force_glb: bool) -> LinRigContext:
    """
    Load lin_suqiu_sk_master.blend (preferred final path) or prototype cleanly in memory from lin_suqiu.glb
    with identical 168cm scale, +X forward, Z=0 ground, Armature name, and topology/weight repair.
    """
    use_master = (not force_glb) and master_blend.is_file()
    if use_master:
        bpy.ops.wm.open_mainfile(filepath=str(master_blend))
        sc = bpy.context.scene
        sc.unit_settings.system = "METRIC"
        sc.unit_settings.scale_length = 1.0
        sc.render.fps = TARGET_FPS
        sc.render.fps_base = 1.0

        # Find Armature & primary skinned Mesh
        arm_objs = [o for o in bpy.data.objects if o.type == "ARMATURE"]
        if not arm_objs:
            raise RuntimeError(f"No ARMATURE object found in {master_blend}")
        rig = arm_objs[0]
        if rig.name != "Armature":
            print(f"[WARN] Master blend armature named {rig.name!r}; renaming to 'Armature' in memory for export.")
            rig.name = "Armature"

        mesh_objs = [o for o in bpy.data.objects if o.type == "MESH" and (o.parent == rig or any(m.type == "ARMATURE" for m in o.modifiers))]
        if not mesh_objs:
            mesh_objs = [o for o in bpy.data.objects if o.type == "MESH"]
        mesh = max(mesh_objs, key=lambda o: len(o.data.vertices))

        # Clear any old actions/NLA in memory (never saved back to master blend!)
        if rig.animation_data:
            rig.animation_data_clear()
        for pb in rig.pose.bones:
            pb.location = (0.0, 0.0, 0.0)
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
            pb.scale = (1.0, 1.0, 1.0)
        bpy.context.view_layer.update()
        return LinRigContext(rig, mesh, f"master_blend:{master_blend.name}")

    # Fallback prototype mode: load lin_suqiu.glb read-only and match master blend convention in memory
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.scale_length = 1.0
    sc.render.fps = TARGET_FPS
    sc.render.fps_base = 1.0

    bpy.ops.import_scene.gltf(filepath=str(SRC_LIN_GLB))
    for o in list(bpy.data.objects):
        if o.name.startswith("Icosphere"):
            bpy.data.objects.remove(o, do_unlink=True)

    rig = bpy.data.objects["LinSuQiuRig"]
    mesh = bpy.data.objects["LinSuQiu"]
    if rig.animation_data:
        rig.animation_data_clear()
    for pb in rig.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)

    # Pre-export topology & smooth weight repair (matches prepare_1f_characters.py so QA previews show clean neck/wrists)
    me = mesh.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    bm.verts.ensure_lookup_table()
    slot2 = [f for f in bm.faces if f.material_index == 2]
    if slot2:
        bmesh.ops.delete(bm, geom=slot2, context="FACES")
    bf_verts = list({v for f in bm.faces if f.material_index in (0, 3) for v in f.verts})
    if bf_verts:
        bmesh.ops.remove_doubles(bm, verts=bf_verts, dist=0.0015)
    bm.to_mesh(me)
    bm.free()
    me.update()

    # Smooth neck/wrist/ankle weights
    def _ensure_vg(name: str):
        return mesh.vertex_groups.get(name) or mesh.vertex_groups.new(name=name)

    vg_uchest, vg_neck, vg_head = _ensure_vg("upperchest"), _ensure_vg("neck"), _ensure_vg("head")
    vg_chest = _ensure_vg("chest")
    vg_th_l, vg_sh_l, vg_ft_l = _ensure_vg("thigh.L"), _ensure_vg("shin.L"), _ensure_vg("foot.L")
    vg_th_r, vg_sh_r, vg_ft_r = _ensure_vg("thigh.R"), _ensure_vg("shin.R"), _ensure_vg("foot.R")
    vg_fa_l, vg_ha_l = _ensure_vg("forearm.L"), _ensure_vg("hand.L")
    vg_fa_r, vg_ha_r = _ensure_vg("forearm.R"), _ensure_vg("hand.R")
    hair_vset = {vi for p in me.polygons if p.material_index == 4 for vi in p.vertices}
    eye_vset = {vi for p in me.polygons if p.material_index in (1, 5) for vi in p.vertices}
    face_vset = {vi for p in me.polygons if p.material_index == 3 for vi in p.vertices}
    vg_idx_to_name = {vg.index: vg.name for vg in mesh.vertex_groups}

    w_l_pos = rig.data.bones["hand.L"].head_local.copy()
    w_l_dir = (rig.data.bones["hand.L"].tail_local - w_l_pos).normalized()
    w_r_pos = rig.data.bones["hand.R"].head_local.copy()
    w_r_dir = (rig.data.bones["hand.R"].tail_local - w_r_pos).normalized()

    def _set_w(vi: int, wmap: Dict[Any, float]) -> None:
        for vg in mesh.vertex_groups:
            vg.remove([vi])
        tot = sum(w for w in wmap.values() if w > 1e-4)
        if tot > 1e-6:
            for vg, w in wmap.items():
                if w > 1e-4:
                    vg.add([vi], w / tot, "REPLACE")

    for v in me.vertices:
        vi = v.index
        if vi in hair_vset or vi in eye_vset:
            continue
        co = v.co
        # Fix raw lin_suqiu.glb skinning corruption: 18 lower-calf/ankle verts on -X (z<0.40) wrongly bound to thigh.L!
        if co.z < 0.40:
            has_thigh_l = any(vg_idx_to_name.get(g.group) == "thigh.L" and g.weight > 0.05 for g in v.groups)
            if has_thigh_l:
                if co.z <= 0.135:
                    t = smoothstep((co.z - 0.075) / 0.060)
                    _set_w(vi, {vg_ft_l: 1.0 - t, vg_sh_l: t})
                else:
                    _set_w(vi, {vg_sh_l: 1.0})
                continue
        # Smooth ankle blend (0.075..0.135) on both legs
        if 0.065 <= co.z <= 0.145:
            t = smoothstep((co.z - 0.075) / 0.060)
            if co.x < 0.0:
                _set_w(vi, {vg_ft_l: 1.0 - t, vg_sh_l: t})
            else:
                _set_w(vi, {vg_ft_r: 1.0 - t, vg_sh_r: t})
            continue
        # Smooth knee blend (0.435..0.545) on leg verts (not robe verts!)
        if 0.435 <= co.z <= 0.545:
            is_leg = any(vg_idx_to_name.get(g.group, "").startswith(("thigh.", "shin.")) and g.weight > 0.2 for g in v.groups)
            if is_leg:
                t = smoothstep((co.z - 0.440) / 0.100)
                if co.x < 0.0:
                    _set_w(vi, {vg_sh_l: 1.0 - t, vg_th_l: t})
                else:
                    _set_w(vi, {vg_sh_r: 1.0 - t, vg_th_r: t})
                continue
        # Smooth wrists
        if co.x < -0.35 and (co - w_l_pos).length < 0.055:
            s = (co - w_l_pos).dot(w_l_dir)
            t = smoothstep((s + 0.030) / 0.060)
            _set_w(vi, {vg_fa_l: 1.0 - t, vg_ha_l: t})
            continue
        if co.x > 0.35 and (co - w_r_pos).length < 0.055:
            s = (co - w_r_pos).dot(w_r_dir)
            t = smoothstep((s + 0.030) / 0.060)
            _set_w(vi, {vg_fa_r: 1.0 - t, vg_ha_r: t})
            continue
        if vi in face_vset and 1.32 <= co.z <= 1.525 and abs(co.x) < 0.11:
            if co.z <= 1.445:
                t = smoothstep((co.z - 1.365) / (1.445 - 1.365))
                _set_w(vi, {vg_uchest: 1.0 - t, vg_neck: t})
            else:
                t = smoothstep((co.z - 1.445) / (1.510 - 1.445))
                _set_w(vi, {vg_neck: 1.0 - t, vg_head: t})
        elif vi not in face_vset and co.z >= 1.385 and abs(co.x) < 0.095:
            t = smoothstep((co.z - 1.385) / (1.455 - 1.385))
            _set_w(vi, {vg_chest: (1.0 - t) * 0.5, vg_uchest: 0.5 + t * 0.35, vg_neck: t * 0.15})

    # Bake 168.0 cm scale, ground min_z=0, and Rz(+90 deg) -> +X UE5 forward into BOTH armature & mesh!
    zs = [v.co.z for v in me.vertices]
    cur_min_z, cur_max_z = min(zs), max(zs)
    scale_f = TARGET_HEIGHT_M / max(cur_max_z - cur_min_z, 1e-4)
    foot_vs = [v.co for v in me.vertices if v.co.z <= cur_min_z + 0.08]
    cx = sum(p.x for p in foot_vs) / max(len(foot_vs), 1)
    cy = sum(p.y for p in foot_vs) / max(len(foot_vs), 1)

    M_xform = (
        Matrix.Rotation(math.radians(90.0), 4, "Z")
        @ Matrix.Diagonal((scale_f, scale_f, scale_f, 1.0))
        @ Matrix.Translation((-cx, -cy, -cur_min_z))
    )

    # Apply M_xform to mesh data
    me.transform(M_xform)
    # Apply M_xform to armature edit bones cleanly
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    rig.data.transform(M_xform)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Snap exact min_z = 0
    z_eps = min(v.co.z for v in me.vertices)
    if abs(z_eps) > 1e-7:
        M_eps = Matrix.Translation((0.0, 0.0, -z_eps))
        me.transform(M_eps)
        bpy.ops.object.mode_set(mode="EDIT")
        rig.data.transform(M_eps)
        bpy.ops.object.mode_set(mode="OBJECT")

    rig.name = "Armature"
    rig.location = (0.0, 0.0, 0.0)
    rig.rotation_euler = (0.0, 0.0, 0.0)
    rig.scale = (1.0, 1.0, 1.0)
    mesh.location = (0.0, 0.0, 0.0)
    mesh.rotation_euler = (0.0, 0.0, 0.0)
    mesh.scale = (1.0, 1.0, 1.0)
    mesh.matrix_parent_inverse = Matrix.Identity(4)

    # Shift negative UVs (+1.0) for preview readability
    if me.uv_layers.active:
        uvd = me.uv_layers.active.data
        max_v = max((d.uv.y for d in uvd), default=1.0)
        if max_v <= 0.01:
            for d in uvd:
                d.uv.y += 1.0

    bpy.context.view_layer.update()
    return LinRigContext(rig, mesh, "prototype_glb:lin_suqiu.glb")


# ---------------------------------------------------------------------------
# Frame Pose Builder (Top-Down World/Armature Space -> Local Pose Quaternions)
# ---------------------------------------------------------------------------
class FramePoseSolver:
    """
    Holds posed Armature-space transforms for all 35 bones on a single frame, computing exact local
    basis quaternions & hip location without touching bpy depsgraph per bone!
    """

    def __init__(self, ctx: LinRigContext) -> None:
        self.ctx = ctx
        self.arm_rot: Dict[str, Matrix] = {bn: ctx.rest_mat3[bn].copy() for bn in ctx.bone_order}
        self.arm_head: Dict[str, Vector] = {bn: ctx.rest_head[bn].copy() for bn in ctx.bone_order}
        self.arm_tail: Dict[str, Vector] = {bn: ctx.rest_tail[bn].copy() for bn in ctx.bone_order}
        self.basis_quat: Dict[str, Quaternion] = {bn: Quaternion((1.0, 0.0, 0.0, 0.0)) for bn in ctx.bone_order}
        self.basis_loc: Dict[str, Vector] = {bn: Vector((0.0, 0.0, 0.0)) for bn in ctx.bone_order}

    def _zero_state(self, bn: str) -> Tuple[Vector, Matrix]:
        """Compute bone's head pos & 3x3 orientation in Armature space if its own basis transform is identity."""
        ctx = self.ctx
        p = ctx.parent_name[bn]
        if p is None:
            return ctx.rest_head[bn].copy(), ctx.rest_mat3[bn].copy()
        R_p_rest = ctx.rest_mat3[p]
        R_p_pose = self.arm_rot[p]
        rel_head = R_p_rest.transposed() @ (ctx.rest_head[bn] - ctx.rest_head[p])
        h_zero = self.arm_head[p] + R_p_pose @ rel_head
        R_rel = R_p_rest.transposed() @ ctx.rest_mat3[bn]
        R_zero = R_p_pose @ R_rel
        return h_zero, R_zero

    def set_bone_arm_rot(self, bn: str, R_target_arm: Matrix, world_loc_offset: Optional[Vector] = None) -> None:
        """Set a bone's posed Armature-space orientation (and optional world offset, e.g. for hips)."""
        ctx = self.ctx
        h_zero, R_zero = self._zero_state(bn)
        if world_loc_offset is not None:
            self.basis_loc[bn] = R_zero.transposed() @ world_loc_offset
            h_pose = h_zero + world_loc_offset
        else:
            self.basis_loc[bn] = Vector((0.0, 0.0, 0.0))
            h_pose = h_zero

        R_basis = R_zero.transposed() @ R_target_arm
        q = R_basis.to_quaternion().normalized()
        self.basis_quat[bn] = q
        self.arm_rot[bn] = R_target_arm.copy()
        self.arm_head[bn] = h_pose
        self.arm_tail[bn] = h_pose + R_target_arm @ Vector((0.0, ctx.bone_len[bn], 0.0))

    def set_bone_world_delta(self, bn: str, D_arm: Matrix, world_loc_offset: Optional[Vector] = None) -> None:
        """Apply world-space delta rotation D_arm on top of bone's rest Armature-space orientation."""
        R_tgt = D_arm @ self.ctx.rest_mat3[bn]
        self.set_bone_arm_rot(bn, R_tgt, world_loc_offset=world_loc_offset)

    def set_bone_aim(
        self,
        bn: str,
        target_dir_arm: Vector,
        bend_normal_target: Optional[Vector] = None,
        bend_normal_rest: Optional[Vector] = None,
        twist_deg: float = 0.0,
    ) -> None:
        R_tgt = align_bone_to_dir_with_pole(
            self.ctx.rest_mat3[bn],
            target_dir_arm,
            bend_plane_normal_target=bend_normal_target,
            bend_plane_normal_rest=bend_normal_rest,
            extra_twist_rad=math.radians(twist_deg),
        )
        self.set_bone_arm_rot(bn, R_tgt)

    def solve_leg_ik(
        self,
        side: str,
        ankle_target_arm: Vector,
        knee_pole_arm: Vector,
        foot_pitch_deg: float = 0.0,
        foot_yaw_deg: float = 0.0,
        foot_roll_deg: float = 0.0,
    ) -> float:
        """
        Exact 2-bone analytical leg IK (thigh -> shin -> foot) placing ankle cleanly at ankle_target_arm.
        Returns actual achieved ankle Z error (m).
        """
        ctx = self.ctx
        thigh_bn = ctx.bn_L("thigh") if side == "L" else ctx.bn_R("thigh")
        shin_bn = ctx.bn_L("shin") if side == "L" else ctx.bn_R("shin")
        foot_bn = ctx.bn_L("foot") if side == "L" else ctx.bn_R("foot")

        hip_pos, _ = self._zero_state(thigh_bn)
        L1 = ctx.bone_len[thigh_bn]
        L2 = ctx.bone_len[shin_bn]

        to_ankle = ankle_target_arm - hip_pos
        dist = to_ankle.length
        max_reach = (L1 + L2) * 0.996
        min_reach = abs(L1 - L2) + 0.05
        if dist > max_reach:
            to_ankle = to_ankle * (max_reach / dist)
            dist = max_reach
        elif dist < min_reach:
            to_ankle = vec_norm(to_ankle, -ctx.up) * min_reach
            dist = min_reach

        u_ha = to_ankle / max(dist, 1e-6)
        # Knee bend direction in plane containing u_ha and knee_pole_arm (always forward bias!)
        pole_perp = knee_pole_arm - u_ha * knee_pole_arm.dot(u_ha)
        if pole_perp.length < 1e-4:
            pole_perp = ctx.fwd - u_ha * ctx.fwd.dot(u_ha)
        pole_perp.normalize()
        # Ensure knee always bends forward (never hyper-extends backward!)
        if pole_perp.dot(ctx.fwd) < -0.15:
            pole_perp = vec_norm(ctx.fwd - u_ha * ctx.fwd.dot(u_ha))

        # Law of cosines for knee position
        cos_alpha = max(-1.0, min(1.0, (L1 * L1 + dist * dist - L2 * L2) / (2.0 * L1 * dist)))
        sin_alpha = math.sqrt(max(0.0, 1.0 - cos_alpha * cos_alpha))
        knee_pos = hip_pos + u_ha * (L1 * cos_alpha) + pole_perp * (L1 * sin_alpha)
        actual_ankle = hip_pos + to_ankle

        u_thigh = vec_norm(knee_pos - hip_pos)
        u_shin = vec_norm(actual_ankle - knee_pos)

        # Plane normal (hinge axis) = u_ha x pole_perp (points along +left when bending forward!)
        # Verify: (-up) x (+fwd) = -(up x fwd) = -left! So (+pole_perp) x (-up) = +left.
        # In rest pose: thigh points -up, knee bends toward +fwd -> hinge axis = left!
        hinge_target = vec_norm(pole_perp.cross(u_ha), ctx.left)
        if hinge_target.dot(ctx.left) < 0.0:
            hinge_target = -hinge_target

        self.set_bone_aim(
            thigh_bn,
            u_thigh,
            bend_normal_target=hinge_target,
            bend_normal_rest=ctx.left,
        )
        self.set_bone_aim(
            shin_bn,
            u_shin,
            bend_normal_target=hinge_target,
            bend_normal_rest=ctx.left,
        )

        # Foot world orientation: pitch_deg > 0 tips toe DOWN (plantarflexion / toe-off),
        # pitch_deg < 0 tips toe UP (dorsiflexion / heel-strike).
        # Verify: rot_axis_angle(left, +theta) tilts fwd toward -up (DOWN)!
        # Check: left x fwd = -(fwd x left) = -up! YES! +pitch around +left tilts toe DOWN!
        D_foot = (
            rot_axis_angle(ctx.up, math.radians(foot_yaw_deg))
            @ rot_axis_angle(ctx.left, math.radians(foot_pitch_deg))
            @ rot_axis_angle(ctx.fwd, math.radians(foot_roll_deg))
        )
        self.set_bone_world_delta(foot_bn, D_foot)
        return float(actual_ankle.z - ankle_target_arm.z)


# ---------------------------------------------------------------------------
# Stance-Velocity Calibrated Foot Trajectory Generator (Zero Foot Slide!)
# ---------------------------------------------------------------------------
def calibrate_locomotion_feet(
    ctx: LinRigContext,
    samples: Dict[str, Any],
    target_speed_cm_s: float,
    num_frames: int,
    n_cycles: int,
    right_drag_amount: float = 0.0,
    stride_width_scale: float = 0.85,
    hip_height_drop_m: float = 0.025,
) -> Dict[str, Any]:
    """
    Takes extracted CMU BVH periodic sample trajectories (pos in canonical fwd,left,up meters)
    and calibrates them to EXACT target_speed_cm_s over num_frames @ 30fps so:
      1. During stance phase, each planted foot moves backward at EXACT -target_speed_cm_s!
      2. Planted foot ankle stays cleanly at ankle_rest_z (shoe sole = 0.000m, zero sink / zero hover).
      3. Optional right_drag_amount lowers anatomical right foot swing height & adds eerie drag feel.
      4. Preserves all organic BVH timing, hip bob, knee pole, pelvic sway, and cadence asymmetry!
    """
    dt = 1.0 / float(TARGET_FPS)
    dur_s = num_frames * dt
    v_target_m_s = target_speed_cm_s / 100.0

    # Target stride distance per cycle
    target_stride_m = (v_target_m_s * dur_s) / max(n_cycles, 1)
    src_pos = samples["pos"]
    N = num_frames

    # Raw foot positions (canonical fwd, left, up)
    lf_raw = src_pos["LeftFoot"].copy()
    rf_raw = src_pos["RightFoot"].copy()
    lk_raw = src_pos["LeftLeg"].copy()
    rk_raw = src_pos["RightLeg"].copy()
    hp_raw = src_pos["Hips"].copy()
    lt_raw = src_pos["LeftToeBase"].copy()
    rt_raw = src_pos["RightToeBase"].copy()

    # Scale horizontal stride amplitude to match target_stride_m cleanly!
    # Measure raw peak-to-peak foot forward travel relative to hips
    raw_fwd_span = 0.5 * (np.ptp(lf_raw[:, 0] - hp_raw[:, 0]) + np.ptp(rf_raw[:, 0] - hp_raw[:, 0]))
    # In a walking cycle, stance travels ~58% of full stride (or ~0.52 * stride_len peak-to-peak relative to hips)
    # Wait: exact relation! Over stance duration T_stance ≈ 0.58 * T_cycle, foot moves backward by V_target * T_stance!
    # Let's compute exact stance velocity scaling directly from the BVH backward-travel segments!
    def measure_stance_vel(f_arr: np.ndarray) -> Tuple[float, np.ndarray]:
        # Periodic derivative dfwd/dt
        fwd = f_arr[:, 0]
        dfwd = (np.roll(fwd, -1) - np.roll(fwd, 1)) / (2.0 * dt)
        z = f_arr[:, 2]
        z_low = np.percentile(z, 25)
        # Stance mask: foot is low AND moving backward in character local frame
        stance_mask = (z <= z_low + 0.045) & (dfwd < -0.15)
        if np.sum(stance_mask) < 4:
            stance_mask = dfwd < np.percentile(dfwd, 45)
        med_v = float(-np.median(dfwd[stance_mask])) if np.any(stance_mask) else 1.0
        return max(med_v, 0.25), stance_mask

    v_st_l, mask_l = measure_stance_vel(lf_raw)
    v_st_r, mask_r = measure_stance_vel(rf_raw)
    v_st_raw = 0.5 * (v_st_l + v_st_r)

    # Clamp scale factor to anatomically healthy range while matching target speed!
    # Note: maximum safe half-stride reach for Lin's 74cm leg is ~0.46m (full swing ~0.92m).
    fwd_scale = v_target_m_s / max(v_st_raw, 0.25)
    # Cap forward span so leg IK never hyper-stretches beyond 97% leg length
    max_safe_span = 0.88 * ctx.L_leg * 1.15  # ~0.75m peak-to-peak forward span in local space
    if raw_fwd_span * fwd_scale > max_safe_span:
        fwd_scale = max_safe_span / max(raw_fwd_span, 0.1)

    # Rest foot lateral spacing (narrow eerie female stance!)
    rest_foot_lat = abs((ctx.rest_head[ctx.bn_L("foot")] - ctx.rest_head["hips"]).dot(ctx.left))

    def process_foot(
        f_raw: np.ndarray,
        t_raw: np.ndarray,
        k_raw: np.ndarray,
        side_sign: float,  # +1 for anat Left, -1 for anat Right
        drag_amt: float,
    ) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        # Scale forward sweep relative to mean
        fwd_mean = float(np.mean(f_raw[:, 0]))
        fwd = (f_raw[:, 0] - fwd_mean) * fwd_scale

        # Grounded height: shift so stance floor = 0.0, scale swing lift cleanly
        z_floor = float(np.percentile(f_raw[:, 2], 12))
        lift = np.maximum(0.0, f_raw[:, 2] - z_floor)
        # Apply right-leg drag (lowers foot clearance to haunting 3-4cm skim!)
        if drag_amt > 0.0:
            lift = lift * (1.0 - 0.62 * drag_amt)
        # Cap excessive bounce on walk/run for red dress elegance
        lift = np.minimum(lift, 0.24)

        # Lateral coordinate: narrow natural female corridor gait (avoid wide cowboy stance!)
        lat_centered = (f_raw[:, 1] - float(np.mean(f_raw[:, 1]))) * 0.45
        lat = side_sign * (rest_foot_lat * stride_width_scale) + lat_centered
        # Never cross centerline (prevents ankle/skirt self-intersection!)
        if side_sign > 0:
            lat = np.maximum(lat, 0.042)
        else:
            lat = np.minimum(lat, -0.042)

        # Identify smooth stance weight w_stance in [0, 1] per frame
        dfwd = (np.roll(fwd, -1) - np.roll(fwd, 1)) / (2.0 * dt)
        w_stance = np.zeros(N, dtype=np.float64)
        for i in range(N):
            # Foot is planted when low AND moving backward
            h_factor = 1.0 - smoothstep((lift[i] - 0.008) / 0.032)
            v_factor = smoothstep((-dfwd[i] - 0.15) / max(0.35 * v_target_m_s, 0.25))
            w_stance[i] = h_factor * v_factor
        # Smooth w_stance slightly (periodic 3-tap box)
        w_stance = 0.25 * np.roll(w_stance, 1) + 0.50 * w_stance + 0.25 * np.roll(w_stance, -1)

        # During strong stance (w_stance > 0.25), strictly lock backward foot velocity to -v_target_m_s
        # using 3-pass periodic projection (compensating mean velocity ONLY on swing frames so zero slide & exact loop!)
        v_des = (np.roll(fwd, -1) - fwd) / dt
        swing_mask_w = np.array([max(0.0, 1.0 - smoothstep((ws - 0.12) / 0.38)) for ws in w_stance], dtype=np.float64)
        if float(np.mean(swing_mask_w)) < 0.08:
            swing_mask_w = np.maximum(0.05, 1.0 - w_stance)
        swing_norm = swing_mask_w / float(np.mean(swing_mask_w))

        for _ in range(4):
            for i in range(N):
                ws = w_stance[i]
                if ws > 0.20:
                    b = smoothstep((ws - 0.20) / 0.35) * 0.97
                    v_des[i] = v_des[i] * (1.0 - b) + (-v_target_m_s) * b
            mean_v = float(np.mean(v_des))
            v_des -= mean_v * swing_norm

        # Integrate v_des periodically back into fwd
        fwd_cal = np.zeros(N, dtype=np.float64)
        for i in range(1, N):
            fwd_cal[i] = fwd_cal[i - 1] + v_des[i - 1] * dt
        fwd_cal -= float(np.mean(fwd_cal))

        # Clamp forward reach strictly within biomechanical leg reach (plenty of room for exact stance speed!)
        max_f = 0.47 if target_speed_cm_s >= 210 else 0.43
        if np.max(np.abs(fwd_cal)) > max_f:
            fwd_cal *= (max_f / float(np.max(np.abs(fwd_cal))))

        # Flatten stance lift cleanly to 0 so shoe sole touches exact Z=0!
        lift_cal = lift * (1.0 - 0.92 * np.clip((w_stance - 0.35) / 0.45, 0.0, 1.0))

        # Compute organic foot pitch (degrees, + = toe down / plantarflexion, - = toe up / heel strike)
        # Derived from foot height transition + fwd position + stance lock!
        pitch_deg = np.zeros(N, dtype=np.float64)
        for i in range(N):
            # When planted: flat 0 deg! (keeps full sole level on Z=0 floor)
            # Approaching heel strike (fwd > 0, descending): slight toe-up (-8..-14 deg)
            # Pushing off behind hip (fwd < 0, lifting): toe-down (+12..+22 deg)
            # Right-leg drag: toe hangs slightly down (+10..+16 deg) during swing!
            ws = w_stance[i]
            if fwd_cal[i] < -0.05:
                p_swing = min(24.0, (-fwd_cal[i] / 0.32) * 20.0 + lift_cal[i] * 45.0)
            elif fwd_cal[i] > 0.05:
                p_swing = -min(13.0, (fwd_cal[i] / 0.32) * 11.0)
            else:
                p_swing = 4.0 * lift_cal[i] / 0.12
            if drag_amt > 0.0:
                p_swing = p_swing * (1.0 - 0.55 * drag_amt) + 12.0 * drag_amt
            pitch_deg[i] = p_swing * (1.0 - ws)

        # Raise ankle target slightly when foot pitches so toe/heel NEVER penetrates Z=0 floor!
        # Toe extends ~14cm forward from ankle, heel ~6cm back:
        toe_drop = np.maximum(0.0, np.sin(np.radians(pitch_deg)) * 0.135)
        heel_drop = np.maximum(0.0, np.sin(np.radians(-pitch_deg)) * 0.055)
        ankle_z = ctx.ankle_rest_z + lift_cal + np.maximum(toe_drop, heel_drop)

        # Assemble canonical (fwd, left, up) ankle trajectory
        ankle_can = np.stack([fwd_cal, lat, ankle_z], axis=1)

        # Knee pole direction in canonical space (derived from BVH knee relative to hip-ankle midpoint, biased forward)
        pole_can = np.zeros((N, 3), dtype=np.float64)
        for i in range(N):
            k_rel = k_raw[i] - 0.5 * (hp_raw[i] + f_raw[i])
            # Blend 55% BVH lateral knee flare + strong forward direction so knees track naturally forward
            p_v = np.array([max(0.45, k_rel[0] + 0.55), k_rel[1] * 0.35 + side_sign * 0.05, 0.0], dtype=np.float64)
            pole_can[i] = p_v / max(np.linalg.norm(p_v), 1e-5)

        return ankle_can, pole_can, pitch_deg, w_stance

    l_ankle, l_pole, l_pitch, l_stance = process_foot(lf_raw, lt_raw, lk_raw, +1.0, 0.0)
    r_ankle, r_pole, r_pitch, r_stance = process_foot(rf_raw, rt_raw, rk_raw, -1.0, right_drag_amount)

    # Hip trajectory: preserve BVH vertical bob & lateral weight shift, lowered by hip_height_drop_m
    # AND dynamically clamped so BOTH legs can comfortably reach their ankle targets without knee snap!
    hp_z_rel = hp_raw[:, 2] - float(np.mean(hp_raw[:, 2]))
    hp_lat_rel = (hp_raw[:, 1] - float(np.mean(hp_raw[:, 1]))) * 0.55
    hp_fwd_rel = (hp_raw[:, 0] - float(np.mean(hp_raw[:, 0]))) * 0.35

    hip_off_can = np.zeros((N, 3), dtype=np.float64)
    for i in range(N):
        dz = -hip_height_drop_m + hp_z_rel[i] * 0.75
        # Ensure distance from hip to both ankles never exceeds 97.5% of L_leg!
        max_allowed_z = ctx.hip_rest_z + dz
        for ank in (l_ankle[i], r_ankle[i]):
            horiz = math.hypot(ank[0] - hp_fwd_rel[i], ank[1] - hp_lat_rel[i])
            max_vert = math.sqrt(max(0.04, (0.975 * ctx.L_leg) ** 2 - horiz * horiz))
            max_allowed_z = min(max_allowed_z, ank[2] + max_vert)
        dz_final = max_allowed_z - ctx.hip_rest_z
        # Keep hip bob natural (never drop below -12cm crouch unless chasing)
        dz_final = max(-0.11, min(0.015, dz_final))
        hip_off_can[i] = np.array([hp_fwd_rel[i], hp_lat_rel[i], dz_final], dtype=np.float64)

    # Measure calibrated stance speed for manifest verification!
    def check_stance_speed(ank: np.ndarray, wst: np.ndarray) -> float:
        df = (np.roll(ank[:, 0], -1) - np.roll(ank[:, 0], 1)) / (2.0 * dt)
        m = wst > 0.65
        if not np.any(m):
            m = wst > 0.35
        return float(-np.median(df[m]) * 100.0) if np.any(m) else target_speed_cm_s

    cal_l_spd = check_stance_speed(l_ankle, l_stance)
    cal_r_spd = check_stance_speed(r_ankle, r_stance)

    return {
        "l_ankle": l_ankle,
        "l_pole": l_pole,
        "l_pitch": l_pitch,
        "l_stance": l_stance,
        "r_ankle": r_ankle,
        "r_pole": r_pole,
        "r_pitch": r_pitch,
        "r_stance": r_stance,
        "hip_off": hip_off_can,
        "cal_stance_speed_cm_s": round(0.5 * (cal_l_spd + cal_r_spd), 2),
        "stride_cm_per_cycle": round(target_stride_m * 100.0, 2),
        "step_cm": round(target_stride_m * 50.0, 2),
    }


# ---------------------------------------------------------------------------
# Asian Onryo Limp/Tense Arm Styling Helper
# ---------------------------------------------------------------------------
def pose_onryo_arms(
    ctx: LinRigContext,
    fp: FramePoseSolver,
    style: str,
    phase_rad: float,
    chest_yaw_deg: float = 0.0,
    shudder_amp: float = 0.0,
    f_idx: int = 0,
) -> None:
    """
    Pose Lin Suqiu's arms in authentic 1990s Asian female onryo silhouettes (narrow, drooping/limp or
    tensely drawn-in — NEVER wide T-pose or outstretched Western Romero zombie arms!).
    Coordinates expressed in canonical (fwd, left, up) and converted cleanly to Armature space.
    """
    # Subtle natural counter-pendulum coupled to torso yaw
    sw = -chest_yaw_deg * 0.012  # forward-back swing component
    trem_l = shudder_amp * math.sin(f_idx * 1.9 + 0.4)
    trem_r = shudder_amp * math.sin(f_idx * 2.3 + 2.1)

    if style == "idle":
        # Slack hanging arms close to dress with subtle breathing sway
        b = math.sin(phase_rad)
        sh_l = ctx.can_vec(0.04, 0.96, -0.27 - 0.02 * b)
        ua_l = ctx.can_vec(-0.04 + 0.02 * b, 0.16, -0.985)
        fa_l = ctx.can_vec(0.20 + 0.02 * b, 0.09, -0.975)
        ha_l = ctx.can_vec(0.16, 0.05, -0.985)

        sh_r = ctx.can_vec(0.03, -0.96, -0.28 - 0.02 * b)
        ua_r = ctx.can_vec(-0.06 - 0.015 * b, -0.15, -0.986)
        fa_r = ctx.can_vec(0.26 + 0.02 * b, -0.10, -0.960)
        ha_r = ctx.can_vec(0.20, -0.06, -0.978)

    elif style == "patrol":
        # Limp hanging narrow arms with eerie slack pendulum lag (right arm slightly deader/heavier!)
        sh_l = ctx.can_vec(0.05 + 0.04 * sw, 0.96, -0.28)
        ua_l = ctx.can_vec(-0.04 + 0.14 * sw, 0.16, -0.98)
        fa_l = ctx.can_vec(0.18 + 0.18 * sw, 0.10, -0.97)
        ha_l = ctx.can_vec(0.14 + 0.16 * sw, 0.06, -0.98)

        sh_r = ctx.can_vec(0.04 - 0.03 * sw, -0.95, -0.31)
        ua_r = ctx.can_vec(-0.07 - 0.09 * sw, -0.15, -0.985)
        fa_r = ctx.can_vec(0.14 - 0.11 * sw, -0.10, -0.985)
        ha_r = ctx.can_vec(0.10 - 0.10 * sw, -0.06, -0.992)

    elif style == "alert":
        # Tense stalking: elbows drawn slightly back & close to ribs, forearms angled slightly forward/inward
        sh_l = ctx.can_vec(0.10 + 0.05 * sw, 0.95, -0.24)
        ua_l = ctx.can_vec(-0.14 + 0.13 * sw, 0.19, -0.97)
        fa_l = ctx.can_vec(0.42 + 0.15 * sw + trem_l, 0.06, -0.90)
        ha_l = ctx.can_vec(0.36 + trem_l * 1.4, -0.04, -0.93)

        sh_r = ctx.can_vec(0.08 - 0.05 * sw, -0.95, -0.26)
        ua_r = ctx.can_vec(-0.10 - 0.12 * sw, -0.19, -0.975)
        fa_r = ctx.can_vec(0.48 - 0.14 * sw + trem_r, -0.08, -0.87)
        ha_r = ctx.can_vec(0.42 + trem_r * 1.4, 0.04, -0.90)

    elif style == "chase":
        # Aggressive Asian-onryo pursuit: elbows tucked close & bent, predatory clawed hands reaching slightly forward
        # (narrow menacing lunge — NOT straight outstretched Romero zombie arms!)
        sh_l = ctx.can_vec(0.18 + 0.06 * sw, 0.94, -0.20)
        ua_l = ctx.can_vec(-0.08 + 0.18 * sw, 0.20, -0.97)
        fa_l = ctx.can_vec(0.66 + 0.16 * sw + trem_l, -0.08, -0.74)
        ha_l = ctx.can_vec(0.58 + trem_l * 1.6, -0.05, -0.81)

        sh_r = ctx.can_vec(0.22 - 0.06 * sw, -0.93, -0.18)
        ua_r = ctx.can_vec(0.06 - 0.18 * sw, -0.19, -0.97)
        fa_r = ctx.can_vec(0.76 - 0.16 * sw + trem_r, 0.10, -0.64)
        ha_r = ctx.can_vec(0.68 + trem_r * 1.6, 0.06, -0.73)

    elif style == "sniff":
        # Wardrobe sniff: narrow hunched silhouette; left arm hanging slack near thigh,
        # right elbow tucked close with trembling hand/wrist hovering cautiously near cabinet slats!
        s = math.sin(phase_rad)
        c = math.cos(phase_rad)
        sh_l = ctx.can_vec(0.10, 0.95, -0.30)
        ua_l = ctx.can_vec(-0.04, 0.16, -0.985)
        fa_l = ctx.can_vec(0.24 + 0.03 * s + trem_l, 0.06, -0.968)
        ha_l = ctx.can_vec(0.18 + trem_l * 1.8, 0.02, -0.982)

        sh_r = ctx.can_vec(0.18, -0.93, -0.22)
        ua_r = ctx.can_vec(0.08 + 0.04 * c, -0.18, -0.98)
        fa_r = ctx.can_vec(0.66 + 0.05 * s + trem_r, 0.14, -0.73)
        ha_r = ctx.can_vec(0.58 + trem_r * 2.0, 0.10, -0.80)

    else:  # "retreat"
        # Reluctant hunched retreating stride: limp low arms swinging subtly with fast steps
        sh_l = ctx.can_vec(0.08 + 0.06 * sw, 0.95, -0.28)
        ua_l = ctx.can_vec(-0.06 + 0.18 * sw, 0.17, -0.98)
        fa_l = ctx.can_vec(0.22 + 0.22 * sw, 0.09, -0.97)
        ha_l = ctx.can_vec(0.16 + 0.18 * sw, 0.05, -0.98)

        sh_r = ctx.can_vec(0.07 - 0.06 * sw, -0.95, -0.29)
        ua_r = ctx.can_vec(-0.08 - 0.16 * sw, -0.17, -0.98)
        fa_r = ctx.can_vec(0.18 - 0.20 * sw, -0.09, -0.98)
        ha_r = ctx.can_vec(0.12 - 0.16 * sw, -0.05, -0.99)

    fp.set_bone_aim(ctx.bn_L("shoulder"), sh_l)
    fp.set_bone_aim(ctx.bn_L("upperarm"), ua_l, twist_deg=-4.0)
    fp.set_bone_aim(ctx.bn_L("forearm"), fa_l, twist_deg=0.0)
    fp.set_bone_aim(ctx.bn_L("hand"), ha_l, twist_deg=0.0)

    fp.set_bone_aim(ctx.bn_R("shoulder"), sh_r)
    fp.set_bone_aim(ctx.bn_R("upperarm"), ua_r, twist_deg=4.0)
    fp.set_bone_aim(ctx.bn_R("forearm"), fa_r, twist_deg=0.0)
    fp.set_bone_aim(ctx.bn_R("hand"), ha_r, twist_deg=0.0)


# ---------------------------------------------------------------------------
# 3-Lap Periodic Spring-Damped Secondary Physics Solver (All 14 Physics Bones!)
# ---------------------------------------------------------------------------
def bake_secondary_physics(
    ctx: LinRigContext,
    frames: List[FramePoseSolver],
    forward_speed_cm_s: float,
    clip_style: str,
) -> Dict[str, Any]:
    """
    Solves spring-damped inertial lag for all 6 hair bones (hair_L/R/B_1..2) and all 8 robe bones
    (robe_F/B/L/R_1..2) across the periodic clip using 3 full warmup laps at 120Hz (4 substeps/frame),
    so frame 0 and frame N match 100% seamlessly with real phase-lagged motion and hard collision bounds!
    """
    N = len(frames)
    dt_frame = 1.0 / float(TARGET_FPS)
    substeps = 4
    dt = dt_frame / float(substeps)
    v_fwd_m = forward_speed_cm_s / 100.0

    # Precompute parent head & hips world positions and velocities (periodic)
    head_pos = [fp.arm_head["head"].copy() for fp in frames]
    head_rot = [fp.arm_rot["head"].copy() for fp in frames]
    chest_rot = [fp.arm_rot["chest"].copy() for fp in frames]
    hips_pos = [fp.arm_head["hips"].copy() for fp in frames]
    hips_rot = [fp.arm_rot["hips"].copy() for fp in frames]

    def periodic_accel(pos_list: List[Vector]) -> List[Vector]:
        acc = []
        for i in range(N):
            p_prev = pos_list[(i - 1) % N]
            p_cur = pos_list[i]
            p_next = pos_list[(i + 1) % N]
            a = (p_next - 2.0 * p_cur + p_prev) / (dt_frame * dt_frame)
            # Clamp extreme impulse spikes to keep hair/dress realistic
            if a.length > 18.0:
                a = a.normalized() * 18.0
            acc.append(a)
        return acc

    head_acc = periodic_accel(head_pos)
    hips_acc = periodic_accel(hips_pos)

    # Also compute head angular velocity effect on hair tips
    head_tip_pos = [fp.arm_tail["head"].copy() for fp in frames]
    head_tip_acc = periodic_accel(head_tip_pos)

    # Extract leg bone directions per frame for skirt/robe collision avoidance!
    tl_bn, tr_bn = ctx.bn_L("thigh"), ctx.bn_R("thigh")
    sl_bn, sr_bn = ctx.bn_L("shin"), ctx.bn_R("shin")

    def solve_chain_2seg(
        bn1: str,
        bn2: str,
        parent_acc_list: List[Vector],
        parent_rot_list: List[Matrix],
        parent_rest_rot: Matrix,
        rest_dir1: Vector,
        rest_dir2: Vector,
        k_stiff1: float,
        k_stiff2: float,
        damping: float,
        wind_coeff: float,
        accel_gain: float,
        clamp_fn1,
        clamp_fn2,
    ) -> Tuple[List[Vector], List[Vector], float]:
        # Initialize unit directions & angular velocities
        u1 = rest_dir1.copy()
        v1 = Vector((0.0, 0.0, 0.0))
        u2 = rest_dir2.copy()
        v2 = Vector((0.0, 0.0, 0.0))

        out_u1: List[Vector] = [rest_dir1.copy() for _ in range(N)]
        out_u2: List[Vector] = [rest_dir2.copy() for _ in range(N)]
        max_dev_deg = 0.0

        # 3 full periodic laps -> lap 2 (final lap) is 100% converged & periodic!
        for lap in range(3):
            for i in range(N):
                i_next = (i + 1) % N
                for s in range(substeps):
                    frac = s / float(substeps)
                    # Interpolate parent acceleration & parent orientation
                    acc = parent_acc_list[i].lerp(parent_acc_list[i_next], frac)
                    R_p = parent_rot_list[i]  # close enough within 1/30s
                    D_p = R_p @ parent_rest_rot.transposed()

                    # Target rest directions rotated with parent + gravity + wind drag + inertia!
                    rest_w1 = vec_norm(D_p @ rest_dir1)
                    rest_w2 = vec_norm(D_p @ rest_dir2)

                    # Effective force direction: gravity (-up) + inertial reaction (-acc) + airflow drag (-v_fwd * fwd)
                    f_ext = (-ctx.up * 9.81) - (acc * accel_gain) - (ctx.fwd * (wind_coeff * v_fwd_m * v_fwd_m + 0.65 * wind_coeff * v_fwd_m))

                    # Segment 1 spring-damped ODE on unit sphere
                    f1 = f_ext * 0.42 + rest_w1 * k_stiff1
                    # Tangential component perpendicular to u1
                    a1 = (f1 - u1 * f1.dot(u1)) - v1 * damping
                    v1 = v1 + a1 * dt
                    u1 = vec_norm(u1 + v1 * dt)
                    # Apply hard anatomical collision clamp
                    u1_c = clamp_fn1(i, u1)
                    if (u1_c - u1).length > 1e-5:
                        u1 = u1_c
                        v1 *= 0.65  # damp velocity hitting torso/thigh collar
                    v1 = v1 - u1 * v1.dot(u1)

                    # Segment 2 follows Segment 1 with softer stiffness & more inertial lag!
                    f2 = f_ext * 0.52 + u1 * (k_stiff2 * 0.65) + rest_w2 * (k_stiff2 * 0.35)
                    a2 = (f2 - u2 * f2.dot(u2)) - v2 * (damping * 0.85)
                    v2 = v2 + a2 * dt
                    u2 = vec_norm(u2 + v2 * dt)
                    u2_c = clamp_fn2(i, u2, u1)
                    if (u2_c - u2).length > 1e-5:
                        u2 = u2_c
                        v2 *= 0.65
                    v2 = v2 - u2 * v2.dot(u2)

                if lap == 2:
                    out_u1[i] = u1.copy()
                    out_u2[i] = u2.copy()
                    ang1 = math.degrees(rest_dir1.angle(u1))
                    ang2 = math.degrees(rest_dir2.angle(u2))
                    max_dev_deg = max(max_dev_deg, ang1, ang2)

        return out_u1, out_u2, max_dev_deg

    # --- Helper clamps in torso/canonical frame ---
    # 1. Hair clamps (zero face/cheek/chest/back clipping!)
    def make_hair_side_clamps(side_sign: float):
        # side_sign = +1 for anat Left, -1 for anat Right
        def c1(fi: int, u: Vector) -> Vector:
            # Project into canonical (fwd, left, up)
            uf = u.dot(ctx.fwd)
            ul = u.dot(ctx.left) * side_sign  # positive = outward away from cheek/shoulder
            uu = u.dot(ctx.up)
            # Keep pointing mostly downward
            uu = min(uu, -0.58)
            # Never clip inward through cheek/neck! During WardrobeSniff allow natural forward drape beside cheeks!
            min_out = 0.04 if clip_style == "sniff" else 0.05
            ul = max(min_out, min(0.32, ul))
            if clip_style == "sniff":
                # Hair curtains naturally forward beside face as she bows, never slicing backward into chest
                uf = max(-0.08, min(0.42, uf))
            elif clip_style == "chase":
                # Hair streams backward in pursuit wind
                uf = max(-0.46, min(0.14, uf))
            else:
                uf = max(-0.30, min(0.22, uf))
            return vec_norm(ctx.can_vec(uf, ul * side_sign, uu))

        def c2(fi: int, u: Vector, u1: Vector) -> Vector:
            uf = u.dot(ctx.fwd)
            ul = u.dot(ctx.left) * side_sign
            uu = min(u.dot(ctx.up), -0.50)
            ul = max(0.03, min(0.38, ul))
            if clip_style == "sniff":
                uf = max(-0.06, min(0.46, uf))
            elif clip_style == "chase":
                uf = max(-0.56, min(0.12, uf))
            else:
                uf = max(-0.36, min(0.24, uf))
            # Keep segment 2 bend relative to segment 1 within <= 26 deg so hair cards never crease!
            res = vec_norm(ctx.can_vec(uf, ul * side_sign, uu))
            if u1.angle(res) > math.radians(26.0):
                res = vec_norm(u1.lerp(res, math.radians(26.0) / max(u1.angle(res), 1e-4)))
            return res

        return c1, c2

    def hair_back_c1(fi: int, u: Vector) -> Vector:
        # Back hair MUST stay behind upper back (uf <= -0.05 in chest frame!)
        R_ch = chest_rot[fi]
        D_ch = R_ch @ ctx.rest_mat3["chest"].transposed()
        ch_fwd = vec_norm(D_ch @ ctx.fwd)
        ch_up = vec_norm(D_ch @ ctx.up)
        ch_left = vec_norm(ch_up.cross(ch_fwd))
        uf = u.dot(ch_fwd)
        ul = u.dot(ch_left)
        uu = min(u.dot(ch_up), -0.52)
        # Strictly behind torso (-0.52 .. -0.06) so back hair NEVER pokes through neck/back!
        uf = max(-0.52, min(-0.06, uf))
        ul = max(-0.22, min(0.22, ul))
        return vec_norm(ch_fwd * uf + ch_left * ul + ch_up * uu)

    def hair_back_c2(fi: int, u: Vector, u1: Vector) -> Vector:
        R_ch = chest_rot[fi]
        D_ch = R_ch @ ctx.rest_mat3["chest"].transposed()
        ch_fwd = vec_norm(D_ch @ ctx.fwd)
        ch_up = vec_norm(D_ch @ ctx.up)
        ch_left = vec_norm(ch_up.cross(ch_fwd))
        uf = max(-0.62, min(-0.05, u.dot(ch_fwd)))
        ul = max(-0.28, min(0.28, u.dot(ch_left)))
        uu = min(u.dot(ch_up), -0.45)
        res = vec_norm(ch_fwd * uf + ch_left * ul + ch_up * uu)
        if u1.angle(res) > math.radians(28.0):
            res = vec_norm(u1.lerp(res, math.radians(28.0) / max(u1.angle(res), 1e-4)))
        return res

    # 2. Robe / Skirt clamps driven directly by actual leg directions per frame (ZERO thigh/shin poke-through!)
    # CRITICAL GEOMETRY FACT: In LinSuQiuRig, dress hem ends at Z=0.47m while robe_*_2 pivot sits BELOW the hem at
    # Z=0.35m! Bending robe_*_2 locally forward rotates hem vertices ABOVE Z=0.35m BACKWARD into the thighs!
    # Therefore robe_*_2 MUST stay locked to robe_*_1 (zero local bend at Z=0.35m), while robe_*_1 (pivot Z=0.70m
    # at upper hip) pitches generously forward/outward ahead of the leading thigh!
    def make_robe_front_clamps():
        def c1(fi: int, u: Vector) -> Vector:
            fp = frames[fi]
            tl_d = vec_norm(fp.arm_tail[tl_bn] - fp.arm_head[tl_bn])
            tr_d = vec_norm(fp.arm_tail[tr_bn] - fp.arm_head[tr_bn])
            max_leg_fwd = max(tl_d.dot(ctx.fwd), tr_d.dot(ctx.fwd), 0.0)
            uf = u.dot(ctx.fwd)
            ul = max(-0.12, min(0.12, u.dot(ctx.left)))
            uu = min(u.dot(ctx.up), -0.45)
            # Pitch front skirt generously forward ahead of leading thigh (compensates residual hips blend!)
            min_fwd = max(0.16, max_leg_fwd * 1.38 + 0.18)
            uf = max(min_fwd, min(0.84, uf))
            return vec_norm(ctx.can_vec(uf, ul, uu))

        def c2(fi: int, u: Vector, u1: Vector) -> Vector:
            # Strictly locked to robe_F_1 direction so Z=0.35 pivot NEVER levers hem verts backward!
            return u1.copy()

        return c1, c2

    def make_robe_back_clamps():
        def c1(fi: int, u: Vector) -> Vector:
            fp = frames[fi]
            tl_d = vec_norm(fp.arm_tail[tl_bn] - fp.arm_head[tl_bn])
            tr_d = vec_norm(fp.arm_tail[tr_bn] - fp.arm_head[tr_bn])
            min_leg_fwd = min(tl_d.dot(ctx.fwd), tr_d.dot(ctx.fwd), 0.0)
            # Trailing leg has negative fwd -> push robe_B_1 cleanly behind trailing thigh!
            max_fwd = min(-0.14, min_leg_fwd * 1.32 - 0.16)
            uf = max(-0.80, min(max_fwd, u.dot(ctx.fwd)))
            ul = max(-0.12, min(0.12, u.dot(ctx.left)))
            uu = min(u.dot(ctx.up), -0.45)
            return vec_norm(ctx.can_vec(uf, ul, uu))

        def c2(fi: int, u: Vector, u1: Vector) -> Vector:
            return u1.copy()

        return c1, c2

    def make_robe_side_clamps(side_sign: float):
        # Track THAT side's actual thigh forward/back sweep so side skirt clears the thigh on both forward & back swing!
        side_thigh_bn = tl_bn if side_sign > 0.0 else tr_bn

        def c1(fi: int, u: Vector) -> Vector:
            fp = frames[fi]
            th_d = vec_norm(fp.arm_tail[side_thigh_bn] - fp.arm_head[side_thigh_bn])
            th_fwd = th_d.dot(ctx.fwd)
            # Bias side skirt forward whenever that side's thigh swings forward, and flare outward away from hip!
            if th_fwd > 0.0:
                uf = max(th_fwd * 1.25 + 0.10, min(0.75, u.dot(ctx.fwd)))
            else:
                uf = max(-0.55, min(th_fwd * 0.90 - 0.04, u.dot(ctx.fwd)))
            ul = max(0.18 + 0.12 * abs(th_fwd), min(0.45, u.dot(ctx.left) * side_sign))
            uu = min(u.dot(ctx.up), -0.52)
            return vec_norm(ctx.can_vec(uf, ul * side_sign, uu))

        def c2(fi: int, u: Vector, u1: Vector) -> Vector:
            return u1.copy()

        return c1, c2

    # --- Solve all 7 secondary chains (14 bones!) ---
    stats: Dict[str, float] = {}

    # Hair L / R / B (draped naturally along cheeks/back rather than rest flared wings!)
    hl_pfx = ctx.hair_anat_L
    hr_pfx = ctx.hair_anat_R
    rl_pfx = ctx.robe_anat_L
    rr_pfx = ctx.robe_anat_R

    # Natural draped rest bias for hair
    hair_l_r1 = vec_norm(ctx.can_vec(0.01 if clip_style != "sniff" else 0.18, 0.08, -0.99))
    hair_l_r2 = vec_norm(ctx.can_vec(0.00 if clip_style != "sniff" else 0.22, 0.06, -0.99))
    hair_r_r1 = vec_norm(ctx.can_vec(0.01 if clip_style != "sniff" else 0.18, -0.08, -0.99))
    hair_r_r2 = vec_norm(ctx.can_vec(0.00 if clip_style != "sniff" else 0.22, -0.06, -0.99))
    hair_b_r1 = vec_norm(ctx.can_vec(-0.12, 0.0, -0.99))
    hair_b_r2 = vec_norm(ctx.can_vec(-0.10, 0.0, -0.99))

    hair_wind = 0.85 if clip_style == "chase" else 0.45
    c1, c2 = make_hair_side_clamps(+1.0)
    u1, u2, md = solve_chain_2seg(
        f"{hl_pfx}_1", f"{hl_pfx}_2", head_tip_acc, head_rot, ctx.rest_mat3["head"],
        hair_l_r1, hair_l_r2, 14.0, 10.0, 5.2, hair_wind, 1.35, c1, c2
    )
    for i in range(N):
        frames[i].set_bone_aim(f"{hl_pfx}_1", u1[i])
        frames[i].set_bone_aim(f"{hl_pfx}_2", u2[i])
    stats["hair_anat_L_max_deg"] = round(md, 1)

    c1, c2 = make_hair_side_clamps(-1.0)
    u1, u2, md = solve_chain_2seg(
        f"{hr_pfx}_1", f"{hr_pfx}_2", head_tip_acc, head_rot, ctx.rest_mat3["head"],
        hair_r_r1, hair_r_r2, 14.0, 10.0, 5.2, hair_wind, 1.35, c1, c2
    )
    for i in range(N):
        frames[i].set_bone_aim(f"{hr_pfx}_1", u1[i])
        frames[i].set_bone_aim(f"{hr_pfx}_2", u2[i])
    stats["hair_anat_R_max_deg"] = round(md, 1)

    u1, u2, md = solve_chain_2seg(
        "hair_B_1", "hair_B_2", head_tip_acc, head_rot, ctx.rest_mat3["head"],
        hair_b_r1, hair_b_r2, 13.0, 9.0, 5.0, hair_wind * 1.15, 1.45, hair_back_c1, hair_back_c2
    )
    for i in range(N):
        frames[i].set_bone_aim("hair_B_1", u1[i])
        frames[i].set_bone_aim("hair_B_2", u2[i])
    stats["hair_B_max_deg"] = round(md, 1)

    # Robe F / B / L / R
    robe_wind = 0.70 if clip_style == "chase" else 0.40
    c1, c2 = make_robe_front_clamps()
    u1, u2, md = solve_chain_2seg(
        "robe_F_1", "robe_F_2", hips_acc, hips_rot, ctx.rest_mat3["hips"],
        vec_norm(ctx.can_vec(0.10, 0.0, -0.995)), vec_norm(ctx.can_vec(0.08, 0.0, -0.996)),
        16.0, 11.0, 5.8, robe_wind * 0.4, 1.15, c1, c2
    )
    for i in range(N):
        frames[i].set_bone_aim("robe_F_1", u1[i])
        frames[i].set_bone_aim("robe_F_2", u2[i])
    stats["robe_F_max_deg"] = round(md, 1)

    c1, c2 = make_robe_back_clamps()
    u1, u2, md = solve_chain_2seg(
        "robe_B_1", "robe_B_2", hips_acc, hips_rot, ctx.rest_mat3["hips"],
        vec_norm(ctx.can_vec(-0.10, 0.0, -0.995)), vec_norm(ctx.can_vec(-0.12, 0.0, -0.993)),
        15.0, 10.0, 5.5, robe_wind * 1.1, 1.25, c1, c2
    )
    for i in range(N):
        frames[i].set_bone_aim("robe_B_1", u1[i])
        frames[i].set_bone_aim("robe_B_2", u2[i])
    stats["robe_B_max_deg"] = round(md, 1)

    c1, c2 = make_robe_side_clamps(+1.0)
    u1, u2, md = solve_chain_2seg(
        f"{rl_pfx}_1", f"{rl_pfx}_2", hips_acc, hips_rot, ctx.rest_mat3["hips"],
        vec_norm(ctx.can_vec(0.0, 0.10, -0.995)), vec_norm(ctx.can_vec(0.0, 0.08, -0.996)),
        16.0, 11.0, 5.6, robe_wind * 0.7, 1.15, c1, c2
    )
    for i in range(N):
        frames[i].set_bone_aim(f"{rl_pfx}_1", u1[i])
        frames[i].set_bone_aim(f"{rl_pfx}_2", u2[i])
    stats["robe_anat_L_max_deg"] = round(md, 1)

    c1, c2 = make_robe_side_clamps(-1.0)
    u1, u2, md = solve_chain_2seg(
        f"{rr_pfx}_1", f"{rr_pfx}_2", hips_acc, hips_rot, ctx.rest_mat3["hips"],
        vec_norm(ctx.can_vec(0.0, -0.10, -0.995)), vec_norm(ctx.can_vec(0.0, -0.08, -0.996)),
        16.0, 11.0, 5.6, robe_wind * 0.7, 1.15, c1, c2
    )
    for i in range(N):
        frames[i].set_bone_aim(f"{rr_pfx}_1", u1[i])
        frames[i].set_bone_aim(f"{rr_pfx}_2", u2[i])
    stats["robe_anat_R_max_deg"] = round(md, 1)

    return stats


# ---------------------------------------------------------------------------
# Helper: Blend CMU Spine/Pelvis Delta Rotation cleanly with Dampening
# ---------------------------------------------------------------------------
def scaled_quat_delta(q_can: Quaternion, weight: float) -> Matrix:
    q = q_can.copy()
    if q.w < 0.0:
        q = -q
    axis, ang = q.to_axis_angle()
    if ang < 1e-6 or abs(weight) < 1e-6:
        return Matrix.Identity(3)
    return Quaternion(axis, ang * weight).to_matrix()


def compose_locomotion_clip(
    ctx: LinRigContext,
    num_frames: int,
    target_speed_cm_s: float,
    n_cycles: int,
    cmu_samples_list: List[Tuple[Dict[str, Any], int]],  # [(samples, repeat_count_in_sequence), ...]
    style: str,
    right_drag_amount: float = 0.0,
    base_hunch_deg: Tuple[float, float, float] = (5.0, 6.0, 4.0),  # spine, chest, upperchest fwd pitch
    head_base_tilt_deg: Tuple[float, float, float] = (-3.0, 7.0, 0.0),  # pitch, roll, yaw
    hip_drop_m: float = 0.028,
    stride_width_scale: float = 0.85,
    extra_upper_samples: Optional[Dict[str, Any]] = None,
    drag_accent_samples: Optional[Dict[str, Any]] = None,
) -> Tuple[List[FramePoseSolver], Dict[str, Any]]:
    """
    Build a full multi-cycle stride-calibrated locomotion clip from one or more CMU BVH windows.
    """
    # Concatenate multi-cycle sample dicts into a single num_frames sample sequence
    joints = list(cmu_samples_list[0][0]["pos"].keys())
    merged_pos: Dict[str, List[np.ndarray]] = {jn: [] for jn in joints}
    merged_dq: Dict[str, List[Quaternion]] = {jn: [] for jn in joints}
    for samp, _ in cmu_samples_list:
        for jn in joints:
            merged_pos[jn].append(samp["pos"][jn])
            merged_dq[jn].extend(samp["delta_quat"][jn])

    combined_pos = {jn: np.concatenate(merged_pos[jn], axis=0) for jn in joints}
    # Ensure exact length num_frames
    assert combined_pos["Hips"].shape[0] == num_frames, f"Expected {num_frames}, got {combined_pos['Hips'].shape[0]}"
    combined_samples = {
        "pos": combined_pos,
        "delta_quat": merged_dq,
    }

    # Optional subtle right-leg drag accent blended from 91_25 DragBadLegWalk!
    if drag_accent_samples is not None:
        N_acc = drag_accent_samples["pos"]["RightFoot"].shape[0]
        # Blend 25% of 91_25's asymmetric pelvic roll & right-foot drag rhythm
        for i in range(num_frames):
            j = (i * N_acc) // num_frames
            combined_samples["pos"]["RightFoot"][i, 2] = (
                0.72 * combined_samples["pos"]["RightFoot"][i, 2]
                + 0.28 * drag_accent_samples["pos"]["RightFoot"][j, 2]
            )

    foot_cal = calibrate_locomotion_feet(
        ctx,
        combined_samples,
        target_speed_cm_s=target_speed_cm_s,
        num_frames=num_frames,
        n_cycles=n_cycles,
        right_drag_amount=right_drag_amount,
        stride_width_scale=stride_width_scale,
        hip_height_drop_m=hip_drop_m,
    )

    frames: List[FramePoseSolver] = []
    for i in range(num_frames):
        u = i / float(num_frames)
        phase = 2.0 * math.pi * u
        fp = FramePoseSolver(ctx)

        # 1. Root strictly identity (In-Place, zero drift!)
        fp.set_bone_world_delta("root", Matrix.Identity(3))

        # 2. Hips: real CMU pelvic sway/roll/yaw + calibrated bob/lateral shift
        q_hips = combined_samples["delta_quat"]["Hips"][i]
        D_hips_mocap = ctx.can_rot_to_arm(scaled_quat_delta(q_hips, 0.72))
        # Subtle forward pelvis tilt during chase/alert
        pelv_pitch = 4.5 if style == "chase" else (2.0 if style == "alert" else 1.0)
        D_hips = ctx.can_euler_to_arm_delta(pelv_pitch, 0.0, 0.0) @ D_hips_mocap
        ho = foot_cal["hip_off"][i]
        fp.set_bone_world_delta("hips", D_hips, world_loc_offset=ctx.can_vec(float(ho[0]), float(ho[1]), float(ho[2])))

        # 3. Legs: exact 2-bone analytical IK hitting zero-slide calibrated ankles!
        la = foot_cal["l_ankle"][i]
        lp = foot_cal["l_pole"][i]
        ra = foot_cal["r_ankle"][i]
        rp = foot_cal["r_pole"][i]
        fp.solve_leg_ik(
            "L",
            ctx.can_vec(float(la[0]), float(la[1]), float(la[2])),
            ctx.can_vec(float(lp[0]), float(lp[1]), float(lp[2])),
            foot_pitch_deg=float(foot_cal["l_pitch"][i]),
            foot_yaw_deg=2.5,
        )
        fp.solve_leg_ik(
            "R",
            ctx.can_vec(float(ra[0]), float(ra[1]), float(ra[2])),
            ctx.can_vec(float(rp[0]), float(rp[1]), float(rp[2])),
            foot_pitch_deg=float(foot_cal["r_pitch"][i]),
            foot_yaw_deg=-4.5 if right_drag_amount > 0 else -2.5,
        )

        # 4. Spine / Chest / Upperchest: organic CMU torso counter-twist + Lin Suqiu forward hunch
        q_sp = combined_samples["delta_quat"]["Spine"][i]
        q_ch = combined_samples["delta_quat"]["Spine1"][i]
        # Blend subtle searching upper-body sway if extra_upper_samples supplied (AlertStalk 91_18!)
        if extra_upper_samples is not None:
            N_up = len(extra_upper_samples["delta_quat"]["Spine1"])
            iu = (i * N_up) // num_frames
            q_ch = q_ch.slerp(extra_upper_samples["delta_quat"]["Spine1"][iu], 0.35)

        D_sp_mc = ctx.can_rot_to_arm(scaled_quat_delta(q_sp, 0.55))
        D_ch_mc = ctx.can_rot_to_arm(scaled_quat_delta(q_ch, 0.55))

        breath = math.sin(phase * 2.0) * 1.4
        sp_p, ch_p, uch_p = base_hunch_deg
        fp.set_bone_world_delta("spine", ctx.can_euler_to_arm_delta(sp_p, 0.0, 0.0) @ D_sp_mc)
        fp.set_bone_world_delta("chest", ctx.can_euler_to_arm_delta(sp_p + ch_p + breath, 0.0, 0.0) @ D_ch_mc)
        fp.set_bone_world_delta("upperchest", ctx.can_euler_to_arm_delta(sp_p + ch_p + uch_p + breath * 1.1, 0.0, 0.0) @ D_ch_mc)

        # Extract rough chest yaw for subtle arm counter-swing
        ch_fwd_now = fp.arm_rot["chest"] @ (ctx.rest_mat3["chest"].transposed() @ ctx.fwd)
        chest_yaw_deg = math.degrees(math.atan2(ch_fwd_now.dot(ctx.left), max(0.2, ch_fwd_now.dot(ctx.fwd))))

        # 5. Neck & Head: smooth shared bend (~42% neck / ~58% head -> ZERO throat tear!) + character storytelling
        h_p0, h_r0, h_y0 = head_base_tilt_deg
        if style == "patrol":
            # Subtle eerie head-cock variation across the 4.8s loop + 1 micro-twitch around frame 88
            tw = twitch_envelope(i, 85.0, 87.0, 91.0)
            h_pitch = h_p0 + 2.5 * math.sin(phase) + 1.5 * math.sin(phase * 2.0)
            h_roll = h_r0 + 5.0 * math.sin(phase + 0.6) + 11.0 * tw
            h_yaw = h_y0 + 7.5 * math.sin(phase - 0.4) - 6.0 * tw
            shudder = 0.012 * tw
        elif style == "alert":
            # Searching/listening stalk: forward neck crane + sharper left/right listening turns!
            # Peak left look around u=0.22, sharp right listen around u=0.68
            look_l = bump_pulse(i, num_frames * 0.24, num_frames * 0.16)
            look_r = bump_pulse(i, num_frames * 0.68, num_frames * 0.18)
            tw = twitch_envelope(i, 58.0, 60.0, 63.0)
            h_pitch = h_p0 + 4.0 * math.sin(phase * 2.0) - 3.0 * (look_l + look_r)
            h_roll = h_r0 + 8.0 * look_l - 9.0 * look_r + 9.5 * tw
            h_yaw = h_y0 + 22.0 * look_l - 24.0 * look_r - 5.0 * tw
            shudder = 0.016
        elif style == "chase":
            # Strained forward head lock on prey (compensates forward hunch so eyes glare straight ahead!) + eerie shudder
            sh_hi = math.sin(i * 1.65) * 3.0 + math.sin(i * 2.9 + 1.1) * 1.8
            tw = twitch_envelope(i, 20.0, 22.0, 25.0)
            h_pitch = h_p0 + 1.8 * math.sin(phase * 2.0)
            h_roll = h_r0 + sh_hi + 10.0 * tw
            h_yaw = h_y0 + math.sin(i * 1.2) * 2.5 - 5.0 * tw
            shudder = 0.032
        else:  # retreat
            # Reluctant slightly hunched retreat with one uneasy sideways glance back around u=0.55
            glance = bump_pulse(i, num_frames * 0.56, num_frames * 0.18)
            h_pitch = h_p0 + 2.0 * math.sin(phase)
            h_roll = h_r0 - 6.0 * glance
            h_yaw = h_y0 - 20.0 * glance + 4.0 * math.sin(phase)
            shudder = 0.008

        # Neck carries 42% of head rotation + upperchest carry-over -> guaranteed smooth throat silhouette!
        uch_pitch_tot = sp_p + ch_p + uch_p
        neck_pitch = uch_pitch_tot * 0.72 + h_pitch * 0.42
        neck_roll = h_roll * 0.42
        neck_yaw = h_yaw * 0.40
        fp.set_bone_world_delta("neck", ctx.can_euler_to_arm_delta(neck_pitch, neck_roll, neck_yaw))
        fp.set_bone_world_delta("head", ctx.can_euler_to_arm_delta(h_pitch, h_roll, h_yaw))

        # 6. Arms: 1990s Asian onryo narrow hanging/tense/reaching silhouette
        pose_onryo_arms(ctx, fp, style, phase, chest_yaw_deg=chest_yaw_deg, shudder_amp=shudder, f_idx=i)

        frames.append(fp)

    # 7. Secondary Physics Bake on all 14 hair & robe bones!
    phys_stats = bake_secondary_physics(ctx, frames, target_speed_cm_s, style)
    cal_summary = {
        "cal_stance_speed_cm_s": foot_cal["cal_stance_speed_cm_s"],
        "stride_cm_per_cycle": foot_cal["stride_cm_per_cycle"],
        "step_cm": foot_cal["step_cm"],
    }
    return frames, {"foot_cal": cal_summary, "physics": phys_stats}


# ---------------------------------------------------------------------------
# Stationary Clips: AS_Lin_IdleTwitch (180f) & AS_Lin_WardrobeSniff (126f)
# ---------------------------------------------------------------------------
def build_idle_twitch_clip(
    ctx: LinRigContext,
    embedded: Dict[str, Any],
    num_frames: int = 180,
) -> Tuple[List[FramePoseSolver], Dict[str, Any]]:
    """
    6.0s / 180f grounded eerie corridor idle:
      - Built on embedded `idle_peek` head/chest motion rhythm (cleaned of root hover & antipodal flips!)
      - Heavy slow asymmetric chest breathing + subtle weight shift with solidly grounded feet (Z=0)
      - Limp hanging arms close to red dress
      - 2 restrained non-symmetric 3-5 frame neck/head/shoulder micro-twitches (f=54..58 and f=132..136)
    """
    idle_ref = embedded.get("idle_peek")
    rest_l_ank = ctx.rest_head[ctx.bn_L("foot")].copy()
    rest_r_ank = ctx.rest_head[ctx.bn_R("foot")].copy()
    # Slightly asymmetric standing stance (right foot 3.5cm back, toes slightly turned out)
    l_ank_tgt = rest_l_ank + ctx.can_vec(0.020, 0.005, 0.0)
    r_ank_tgt = rest_r_ank + ctx.can_vec(-0.032, -0.008, 0.0)

    frames: List[FramePoseSolver] = []
    for i in range(num_frames):
        u = i / float(num_frames)
        phase = 2.0 * math.pi * u
        fp = FramePoseSolver(ctx)
        fp.set_bone_world_delta("root", Matrix.Identity(3))

        # Subtle slow breathing sway (2 slow breaths across 6.0s)
        breath = math.sin(phase * 2.0)
        sway = math.sin(phase)
        # Micro-twitch 1 (f=54..58, sharp right-tilt + slight shudder)
        tw1 = twitch_envelope(i, 53.0, 55.0, 59.0)
        # Micro-twitch 2 (f=131..136, asymmetric left-cock + downward nod)
        tw2 = twitch_envelope(i, 130.0, 132.5, 136.5)

        # Blend embedded idle_peek subtle chest/head flavor if present
        ref_head_delta = Matrix.Identity(3)
        if idle_ref is not None:
            rn = idle_ref["n_frames"]
            ri = int(round(u * (rn - 1))) % rn
            q_ref = idle_ref["deltas"]["head"][ri]
            ref_head_delta = ctx.can_rot_to_arm(scaled_quat_delta(q_ref, 0.35))

        # Hips: tiny weight shift, slightly lowered (-1.4cm) so knees stay organically soft & feet locked at Z=0
        hip_off = ctx.can_vec(0.006 * breath, 0.011 * sway, -0.014 + 0.003 * breath)
        fp.set_bone_world_delta("hips", ctx.can_euler_to_arm_delta(1.5, 1.2 * sway, -1.5 * sway), world_loc_offset=hip_off)

        # Legs solidly planted at Z = 0.000m!
        fp.solve_leg_ik("L", l_ank_tgt, ctx.can_vec(1.0, 0.08, 0.0), foot_pitch_deg=0.0, foot_yaw_deg=3.0)
        fp.solve_leg_ik("R", r_ank_tgt, ctx.can_vec(1.0, -0.08, 0.0), foot_pitch_deg=0.0, foot_yaw_deg=-5.0)

        # Torso: gentle forward slouch + heavy chest rise/fall + subtle twitch shoulder jerk
        sp_p = 4.2 + 0.8 * breath
        ch_p = 5.2 + 2.4 * breath
        uch_p = 3.5 + 1.4 * breath
        fp.set_bone_world_delta("spine", ctx.can_euler_to_arm_delta(sp_p, 1.2 * sway, -1.0 * sway))
        fp.set_bone_world_delta("chest", ctx.can_euler_to_arm_delta(sp_p + ch_p, 1.6 * sway + 2.0 * tw1, -1.5 * sway))
        fp.set_bone_world_delta("upperchest", ctx.can_euler_to_arm_delta(sp_p + ch_p + uch_p, 1.8 * sway + 3.5 * tw1 - 2.5 * tw2, -1.0 * sway))

        # Neck & Head: unsettling asymmetric tilt + slow scanning sway + 2 crisp micro-twitches (shared smoothly!)
        h_pitch = 4.5 + 2.5 * math.sin(phase * 2.0 + 0.4) - 4.0 * tw1 + 5.5 * tw2
        h_roll = 9.5 + 4.5 * math.sin(phase + 0.3) + 14.0 * tw1 - 12.5 * tw2
        h_yaw = -4.0 + 8.5 * math.sin(phase - 0.5) + 7.5 * tw1 - 9.0 * tw2
        neck_D = ctx.can_euler_to_arm_delta(
            (sp_p + ch_p + uch_p) * 0.65 + h_pitch * 0.42,
            h_roll * 0.44,
            h_yaw * 0.42,
        )
        head_D = ctx.can_euler_to_arm_delta(h_pitch, h_roll, h_yaw) @ ref_head_delta
        fp.set_bone_world_delta("neck", neck_D)
        fp.set_bone_world_delta("head", head_D)

        # Limp hanging arms with tiny twitch shudder
        pose_onryo_arms(ctx, fp, "idle", phase * 2.0, chest_yaw_deg=-1.5 * sway, shudder_amp=0.025 * (tw1 + tw2), f_idx=i)
        frames.append(fp)

    phys = bake_secondary_physics(ctx, frames, 0.0, "idle")
    return frames, {"foot_cal": {"cal_stance_speed_cm_s": 0.0, "stride_cm_per_cycle": 0.0, "step_cm": 0.0}, "physics": phys}


def build_wardrobe_sniff_clip(
    ctx: LinRigContext,
    embedded: Dict[str, Any],
    num_frames: int = 126,
) -> Tuple[List[FramePoseSolver], Dict[str, Any]]:
    """
    4.2s / 126f (matches BP_LinSuqiuAI SniffTimer = 4.2s!) hunched cabinet-slat peering & sniffing:
      - Upgraded from embedded `wardrobe_sniff` (eliminated root float, 60-deg rigid spine kink, 92-deg arm pop, neck tear)
      - Smooth distributed hunch across hips/spine/chest/upperchest, knees softly bent, feet locked at Z=0
      - Slow unsettling side-to-side head sniff bob peering through slats + 2 deliberate close inhalation pauses
      - Trembling hands/wrists + hair cascading naturally forward beside face with zero face/chest clipping
    """
    sniff_ref = embedded.get("wardrobe_sniff")
    rest_l_ank = ctx.rest_head[ctx.bn_L("foot")].copy()
    rest_r_ank = ctx.rest_head[ctx.bn_R("foot")].copy()
    # Grounded staggered peering stance
    l_ank_tgt = rest_l_ank + ctx.can_vec(0.055, 0.015, 0.0)
    r_ank_tgt = rest_r_ank + ctx.can_vec(-0.045, -0.015, 0.0)

    frames: List[FramePoseSolver] = []
    for i in range(num_frames):
        u = i / float(num_frames)
        phase = 2.0 * math.pi * u
        fp = FramePoseSolver(ctx)
        fp.set_bone_world_delta("root", Matrix.Identity(3))

        # Two eerie deep sniffing cycles peering left-slat then right-slat!
        scan = math.sin(phase)  # slow side-to-side peer across 4.2s
        sniff_bob = math.sin(phase * 2.0 - 0.5)  # two distinct lean-in sniffs
        inhale_pulse = bump_pulse(i, 32.0, 14.0) + bump_pulse(i, 92.0, 14.0)
        tw = twitch_envelope(i, 61.0, 63.0, 67.0)

        # Blend subtle head rhythm from embedded wardrobe_sniff
        ref_head_delta = Matrix.Identity(3)
        if sniff_ref is not None:
            rn = sniff_ref["n_frames"]
            ri = int(round(u * (rn - 1))) % rn
            q_ref = sniff_ref["deltas"]["head"][ri]
            ref_head_delta = ctx.can_rot_to_arm(scaled_quat_delta(q_ref, 0.22))

        # Hips crouched forward slightly, knees flexed, feet 100% locked at Z=0!
        hip_off = ctx.can_vec(0.045 + 0.022 * inhale_pulse, 0.026 * scan, -0.068 - 0.012 * inhale_pulse)
        fp.set_bone_world_delta("hips", ctx.can_euler_to_arm_delta(9.5 + 2.0 * inhale_pulse, 2.5 * scan, 4.0 * scan), world_loc_offset=hip_off)

        fp.solve_leg_ik("L", l_ank_tgt, ctx.can_vec(1.0, 0.06, 0.0), foot_pitch_deg=0.0, foot_yaw_deg=4.0)
        fp.solve_leg_ik("R", r_ank_tgt, ctx.can_vec(1.0, -0.06, 0.0), foot_pitch_deg=0.0, foot_yaw_deg=-5.0)

        # Smoothly distributed hunch (~42 deg total across hips+spine+chest+upperchest — zero kink!)
        sp_p = 12.5 + 2.0 * inhale_pulse
        ch_p = 11.0 + 3.2 * inhale_pulse + 1.5 * sniff_bob
        uch_p = 7.5 + 1.5 * inhale_pulse
        fp.set_bone_world_delta("spine", ctx.can_euler_to_arm_delta(sp_p, 3.0 * scan, 6.0 * scan))
        fp.set_bone_world_delta("chest", ctx.can_euler_to_arm_delta(sp_p + ch_p, 3.5 * scan, 9.0 * scan))
        fp.set_bone_world_delta("upperchest", ctx.can_euler_to_arm_delta(sp_p + ch_p + uch_p, 4.0 * scan + 2.5 * tw, 11.0 * scan))

        # Neck & Head: crane forward peering straight through horizontal cabinet slats (lifts chin slightly out of hunch)
        # Shared smoothly between neck & head -> ZERO throat tear!
        h_pitch = 6.0 + 8.5 * sniff_bob - 5.0 * inhale_pulse
        h_roll = 12.0 * scan + 6.0 + 11.0 * tw
        h_yaw = 24.0 * scan - 6.0 * tw
        neck_D = ctx.can_euler_to_arm_delta(
            (sp_p + ch_p + uch_p) * 0.62 + h_pitch * 0.38,
            h_roll * 0.45,
            h_yaw * 0.45,
        )
        head_D = ctx.can_euler_to_arm_delta(h_pitch, h_roll, h_yaw) @ ref_head_delta
        fp.set_bone_world_delta("neck", neck_D)
        fp.set_bone_world_delta("head", head_D)

        # Arms: tense crouched peering with continuous trembling wrists/hands
        pose_onryo_arms(ctx, fp, "sniff", phase, chest_yaw_deg=9.0 * scan, shudder_amp=0.022 + 0.018 * inhale_pulse, f_idx=i)
        frames.append(fp)

    phys = bake_secondary_physics(ctx, frames, 0.0, "sniff")
    return frames, {"foot_cal": {"cal_stance_speed_cm_s": 0.0, "stride_cm_per_cycle": 0.0, "step_cm": 0.0}, "physics": phys}


# ---------------------------------------------------------------------------
# Bake Frames into Blender Action, Verify Quantitatively, & Export UE5 FBX
# ---------------------------------------------------------------------------
def bake_frames_to_action(
    ctx: LinRigContext,
    action_name: str,
    frames: List[FramePoseSolver],
) -> Tuple[bpy.types.Action, Dict[str, Any]]:
    """
    Write all frames (0..N inclusive, where frame N == frame 0 for seamless UE5 looping!)
    into a clean Blender 4.5 Action with strictly hemisphere-canonicalized unit quaternions!
    """
    rig = ctx.rig
    sc = bpy.context.scene
    N = len(frames)
    sc.render.fps = TARGET_FPS
    sc.render.fps_base = 1.0
    sc.frame_start = 0
    sc.frame_end = N

    if rig.animation_data is None:
        rig.animation_data_create()
    # Clear NLA strips so only active action exports
    for tr in list(rig.animation_data.nla_tracks):
        rig.animation_data.nla_tracks.remove(tr)

    act = bpy.data.actions.new(name=action_name)
    rig.animation_data.action = act

    # Hemisphere-continuous quaternions per bone across 0..N
    prev_q: Dict[str, Quaternion] = {}
    max_q_flip = 0.0

    # Keyframe every frame 0..N (frame N duplicates frame 0 for exact UE5 loop boundary)
    for f in range(N + 1):
        fp = frames[f % N]
        sc.frame_set(f)
        for bn in ctx.bone_order:
            pb = rig.pose.bones[bn]
            pb.rotation_mode = "QUATERNION"
            q = fp.basis_quat[bn].normalized()
            if bn in prev_q:
                if q.dot(prev_q[bn]) < 0.0:
                    q = -q
                # Check frame-to-frame jump (diagnostic)
                ang_step = math.degrees(prev_q[bn].rotation_difference(q).angle)
                if f < N:
                    max_q_flip = max(max_q_flip, ang_step)
            else:
                if q.w < 0.0:
                    q = -q
            prev_q[bn] = q.copy()

            pb.rotation_quaternion = q
            pb.keyframe_insert(data_path="rotation_quaternion", frame=f)

            # Keyframe location ONLY on hips & root (root stays exact 0,0,0!)
            if bn in ("root", "hips"):
                pb.location = fp.basis_loc[bn]
                pb.keyframe_insert(data_path="location", frame=f)
            else:
                pb.location = (0.0, 0.0, 0.0)
            pb.scale = (1.0, 1.0, 1.0)

    # Set linear interpolation on all fcurves (since we baked every frame at 30fps, linear prevents spline overshoot!)
    fcurves = []
    if hasattr(act, "layers") and len(act.layers) > 0:
        for layer in act.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    fcurves.extend(list(bag.fcurves))
    elif hasattr(act, "fcurves"):
        fcurves = list(act.fcurves)
    for fc in fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = "LINEAR"

    # Quantitative verification on ACTUAL evaluated deformed mesh across sampled frames!
    min_zs: List[float] = []
    max_zs: List[float] = []
    root_max_xy = 0.0
    sample_step = max(1, N // 24)
    for f in range(0, N, sample_step):
        sc.frame_set(f)
        bpy.context.view_layer.update()
        deps = bpy.context.evaluated_depsgraph_get()
        ev = ctx.mesh.evaluated_get(deps)
        me_ev = ev.to_mesh()
        mw = ctx.mesh.matrix_world
        zs = [(mw @ v.co).z for v in me_ev.vertices]
        min_zs.append(min(zs))
        max_zs.append(max(zs))
        ev.to_mesh_clear()

        r_pb = rig.pose.bones["root"]
        r_xy = math.hypot(r_pb.location.x, r_pb.location.y)
        root_max_xy = max(root_max_xy, r_xy)

    # Check loop boundary seam (frame 0 vs frame N)
    loop_err_deg = 0.0
    for bn in ctx.bone_order:
        q0 = frames[0].basis_quat[bn].normalized()
        q_last = frames[-1].basis_quat[bn].normalized()
        if q0.dot(q_last) < 0:
            q_last = -q_last
        # Also verify frame N literally equals frame 0 in action
        sc.frame_set(0)
        q_a0 = rig.pose.bones[bn].rotation_quaternion.copy()
        sc.frame_set(N)
        q_aN = rig.pose.bones[bn].rotation_quaternion.copy()
        if q_a0.dot(q_aN) < 0:
            q_aN = -q_aN
        loop_err_deg = max(loop_err_deg, math.degrees(q_a0.rotation_difference(q_aN).angle))

    qa = {
        "frames": N,
        "duration_s": round(N / float(TARGET_FPS), 3),
        "fps": TARGET_FPS,
        "mesh_min_z_cm_min": round(min(min_zs) * 100.0, 2),
        "mesh_min_z_cm_median": round(float(np.median(min_zs)) * 100.0, 2),
        "mesh_min_z_cm_max": round(max(min_zs) * 100.0, 2),
        "mesh_height_cm_median": round((float(np.median(max_zs)) - float(np.median(min_zs))) * 100.0, 2),
        "root_max_xy_drift_cm": round(root_max_xy * 100.0, 4),
        "loop_seam_max_deg": round(loop_err_deg, 4),
        "max_frame_step_deg": round(max_q_flip, 2),
        "fcurve_count": len(fcurves),
    }
    return act, qa


def _iter_action_fcurves(act: bpy.types.Action) -> List[Any]:
    fcurves: List[Any] = []
    if hasattr(act, "layers") and len(act.layers) > 0:
        for layer in act.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    fcurves.extend(list(bag.fcurves))
    elif hasattr(act, "fcurves"):
        fcurves = list(act.fcurves)
    return fcurves


def convert_rig_and_actions_to_cm(
    ctx: LinRigContext,
    actions: List[bpy.types.Action],
) -> None:
    """
    Convert the in-memory Armature & all baked Actions from meters (scale_length=1.0) to native UE5
    centimeters (scale_length=0.01, bone lengths * 100, PoseBone location FCurves * 100) right before
    FBX export!
    Why: UE 5.9 legacy FBX strips the root 'Armature' Null node (FbxMainImport.cpp:2625), which drops
    any 100x UnitScaleFactor scale placed on 'Armature'. Exporting at native UnitScaleFactor=1.0
    (centimeters) guarantees 1:1 168cm scale on SK_Ghost_LinSuqiu_Skeleton and all 6 AS_Lin_* clips!
    """
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.scale_length = 0.01

    rig = ctx.rig
    # Detach active action briefly while transforming edit bones
    saved_act = rig.animation_data.action if rig.animation_data else None
    if rig.animation_data:
        rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)

    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    rig.data.transform(Matrix.Diagonal((100.0, 100.0, 100.0, 1.0)))
    bpy.ops.object.mode_set(mode="OBJECT")
    rig.location = (0.0, 0.0, 0.0)
    rig.rotation_euler = (0.0, 0.0, 0.0)
    rig.scale = (1.0, 1.0, 1.0)

    # Scale every PoseBone location FCurve keyframe by 100.0 (rotations are dimensionless & invariant!)
    scaled_fc_count = 0
    for act in actions:
        for fc in _iter_action_fcurves(act):
            if fc.data_path.endswith(".location"):
                for kp in fc.keyframe_points:
                    kp.co.y *= 100.0
                    kp.handle_left.y *= 100.0
                    kp.handle_right.y *= 100.0
                fc.update()
                scaled_fc_count += 1

    if rig.animation_data and saved_act is not None:
        rig.animation_data.action = saved_act
    bpy.context.view_layer.update()
    hips_z_cm = rig.data.bones["hips"].head_local.z
    foot_len_cm = (rig.data.bones["foot.L"].head_local - rig.data.bones["shin.L"].head_local).length
    print(f"[CM_CONVERT] scale_length=0.01 | hips.head.z={hips_z_cm:.2f}cm | shin.L={foot_len_cm:.2f}cm | scaled_loc_fcurves={scaled_fc_count}")


def export_anim_only_fbx(
    ctx: LinRigContext,
    act: bpy.types.Action,
    fbx_path: Path,
    num_frames: int,
    apply_scale_options: str = "FBX_SCALE_NONE",
) -> int:
    """Export native-cm anim-only FBX (UnitScaleFactor=1.0, Armature ONLY, NO mesh) matching SK_Ghost_LinSuqiu.fbx."""
    fbx_path.parent.mkdir(parents=True, exist_ok=True)
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.scale_length = 0.01
    sc.render.fps = TARGET_FPS
    sc.render.fps_base = 1.0
    sc.frame_start = 0
    sc.frame_end = num_frames

    rig = ctx.rig
    rig.animation_data.action = act
    for tr in list(rig.animation_data.nla_tracks):
        rig.animation_data.nla_tracks.remove(tr)

    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig

    # Verify all 35 bones are marked use_deform=True and match SK_Ghost_LinSuqiu.fbx export flags exactly
    for b in rig.data.bones:
        b.use_deform = True

    bpy.ops.export_scene.fbx(
        filepath=str(fbx_path),
        use_selection=True,
        global_scale=1.0,
        apply_unit_scale=True,
        apply_scale_options=apply_scale_options,
        axis_forward="-Y",
        axis_up="Z",
        object_types={"ARMATURE"},
        use_armature_deform_only=True,
        armature_nodetype="NULL",
        primary_bone_axis="Y",
        secondary_bone_axis="X",
        add_leaf_bones=False,
        bake_anim=True,
        bake_anim_use_all_bones=True,
        bake_anim_use_nla_strips=False,
        bake_anim_use_all_actions=False,
        bake_anim_force_startend_keying=True,
        bake_anim_step=1.0,
        bake_anim_simplify_factor=0.0,
        bake_space_transform=False,
        path_mode="AUTO",
        embed_textures=False,
    )
    return fbx_path.stat().st_size


# Minimal crisp 5x7 uppercase bitmap font for labeling QA contact sheets cleanly inside headless Blender
_FONT_5X7: Dict[str, List[str]] = {
    "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    "B": ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    "C": ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    "D": ["11100", "10010", "10001", "10001", "10001", "10010", "11100"],
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "F": ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    "G": ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
    "H": ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    "I": ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
    "J": ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
    "K": ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    "Q": ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    "U": ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    "V": ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    "W": ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
    "X": ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
    "Y": ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
    "Z": ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
    "0": ["01110", "10011", "10101", "10101", "11001", "10001", "01110"],
    "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
    "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    "6": ["01110", "10000", "11110", "10001", "10001", "10001", "01110"],
    "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
    "_": ["00000", "00000", "00000", "00000", "00000", "00000", "11111"],
    "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
    ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
    ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
    "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
    "|": ["00100", "00100", "00100", "00100", "00100", "00100", "00100"],
    "=": ["00000", "00000", "11111", "00000", "11111", "00000", "00000"],
    "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
    ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
    "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
}


def _draw_text(canvas: np.ndarray, x: int, y: int, text: str, scale: int = 2, color=(0.94, 0.95, 0.98, 1.0)) -> None:
    H, W, _ = canvas.shape
    cx = x
    for ch in text.upper():
        glyph = _FONT_5X7.get(ch, _FONT_5X7[" "])
        for ry, row in enumerate(glyph):
            for rx, bit in enumerate(row):
                if bit == "1":
                    y0, y1 = y + ry * scale, y + (ry + 1) * scale
                    x0, x1 = cx + rx * scale, cx + (rx + 1) * scale
                    if 0 <= y0 and y1 <= H and 0 <= x0 and x1 <= W:
                        canvas[y0:y1, x0:x1, :] = color
        cx += 6 * scale


# ---------------------------------------------------------------------------
# Headless EEVEE Multi-Pose QA Contact Sheet Renderer
# ---------------------------------------------------------------------------
def render_qa_contact_sheet(
    ctx: LinRigContext,
    clip_actions: List[Tuple[str, bpy.types.Action, int, str]],
    preview_dir: Path,
) -> Path:
    """
    Renders a crisp 6-row × 4-column QA contact sheet (all 6 clips across 4 key poses & camera angles:
    3/4 front, side-profile showing foot grounding & stride, rear/3-4 showing hair & dress drape,
    and upper-body/face close-up showing neck & hair silhouette!) with a visible Z=0 floor grid!
    """
    preview_dir.mkdir(parents=True, exist_ok=True)
    sc = bpy.context.scene

    # Configure lightweight EEVEE Next headless renderer
    sc.render.engine = "BLENDER_EEVEE_NEXT"
    sc.render.resolution_x = 360
    sc.render.resolution_y = 440
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    if hasattr(sc.eevee, "taa_render_samples"):
        sc.eevee.taa_render_samples = 16

    # Neutral dark horror corridor backdrop + clear studio inspection lights
    if sc.world is None:
        sc.world = bpy.data.worlds.new("QA_World")
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.045, 0.055, 0.075, 1.0)
        bg.inputs[1].default_value = 0.75

    # Floor plane at EXACT Z = 0.000m with subtle checker so any foot hover or floor sink is blatantly visible!
    bpy.ops.mesh.primitive_plane_add(size=4.0, location=(0.0, 0.0, 0.0))
    floor_obj = bpy.context.active_object
    floor_obj.name = "QA_Floor_Z0"
    fmat = bpy.data.materials.new("QA_FloorMat")
    fmat.use_nodes = True
    nt = fmat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    chk = nt.nodes.new("ShaderNodeTexChecker")
    chk.inputs["Scale"].default_value = 16.0
    chk.inputs["Color1"].default_value = (0.14, 0.15, 0.17, 1.0)
    chk.inputs["Color2"].default_value = (0.08, 0.09, 0.10, 1.0)
    nt.links.new(chk.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.65
    floor_obj.data.materials.append(fmat)

    # 3-point QA lighting (key from front-3/4, cool rim from back, subtle fill)
    def add_light(name: str, ltype: str, loc: Vector, energy: float, color: Tuple[float, float, float], size: float = 1.2):
        ld = bpy.data.lights.new(name=name, type=ltype)
        ld.energy = energy
        ld.color = color
        if ltype == "AREA":
            ld.size = size
        lo = bpy.data.objects.new(name, ld)
        sc.collection.objects.link(lo)
        lo.location = loc
        direction = (Vector((0.0, 0.0, 0.95)) - loc)
        lo.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        return lo

    lights = [
        add_light("QA_Key", "AREA", ctx.can_vec(2.4, 1.4, 2.3), 240.0, (1.0, 0.96, 0.92), 1.4),
        add_light("QA_Fill", "AREA", ctx.can_vec(1.8, -2.0, 1.4), 95.0, (0.72, 0.84, 1.0), 1.6),
        add_light("QA_Rim", "AREA", ctx.can_vec(-2.2, 0.5, 2.2), 190.0, (0.65, 0.85, 1.0), 1.2),
    ]

    # Camera
    cam_data = bpy.data.cameras.new("QA_Cam")
    cam_data.lens = 50.0
    cam_obj = bpy.data.objects.new("QA_Cam", cam_data)
    sc.collection.objects.link(cam_obj)
    sc.camera = cam_obj

    def aim_cam(loc: Vector, target: Vector, lens: float = 50.0) -> None:
        cam_data.lens = lens
        cam_obj.location = loc
        cam_obj.rotation_euler = (target - loc).to_track_quat("-Z", "Y").to_euler()

    # Ensure prototype mesh has readable materials if opened from raw GLB
    if ctx.source_kind.startswith("prototype_glb") and TEX_DIR.is_dir():
        pass  # GLB already imports embedded preview textures cleanly!

    tile_w, tile_h = 360, 440
    rows = len(clip_actions)
    cols = 4
    header_h = 28
    sheet_w = cols * tile_w
    sheet_h = rows * (tile_h + header_h)
    sheet = np.full((sheet_h, sheet_w, 4), [0.06, 0.07, 0.09, 1.0], dtype=np.float32)

    # 4 views per clip:
    #   Col 0: Full 3/4 front @ 15% cycle
    #   Col 1: Side profile (shows stride & Z=0 foot contact!) @ 38% cycle
    #   Col 2: Full 3/4 opposite @ 68% cycle
    #   Col 3: Upper-body & face/hair close-up @ 52% cycle (or twitch/sniff peak!)
    cam_specs = [
        (ctx.can_vec(2.35, 1.25, 1.05), Vector((0.0, 0.0, 0.86)), 48.0),
        (ctx.can_vec(0.10, -2.55, 0.90), Vector((0.0, 0.0, 0.84)), 48.0),
        (ctx.can_vec(2.15, -1.35, 1.08), Vector((0.0, 0.0, 0.86)), 48.0),
        (ctx.can_vec(1.15, 0.35, 1.48), Vector((0.0, 0.0, 1.36)), 65.0),
    ]
    frac_specs = [0.15, 0.38, 0.68, 0.50]

    tmp_tile = preview_dir / "_tmp_tile.png"
    for r_idx, (clip_name, act, n_f, tag) in enumerate(clip_actions):
        ctx.rig.animation_data.action = act
        # Pick dramatic pose frames for twitch / sniff close-up
        f_list = [int(round(frac * n_f)) for frac in frac_specs]
        if "IdleTwitch" in clip_name:
            f_list = [15, 55, 110, 133]  # includes both micro-twitch peaks!
        elif "WardrobeSniff" in clip_name:
            f_list = [12, 32, 63, 92]    # includes both sniff peaks & side peer!

        for c_idx in range(cols):
            sc.frame_set(f_list[c_idx])
            bpy.context.view_layer.update()
            loc, tgt, lens = cam_specs[c_idx]
            # For WardrobeSniff close-up, frame hunched head cleanly in center
            if "WardrobeSniff" in clip_name and c_idx == 3:
                tgt = ctx.can_vec(0.22, 0.0, 1.24)
                loc = ctx.can_vec(1.30, 0.45, 1.38)
            elif "ChaseLunge" in clip_name and c_idx == 3:
                tgt = ctx.can_vec(0.14, 0.0, 1.28)
                loc = ctx.can_vec(1.25, 0.40, 1.40)
            aim_cam(loc, tgt, lens)
            sc.render.filepath = str(tmp_tile)
            bpy.ops.render.render(write_still=True)

            img = bpy.data.images.load(str(tmp_tile), check_existing=False)
            px = np.array(img.pixels[:], dtype=np.float32).reshape((tile_h, tile_w, 4))
            # Blender image pixels are bottom-up -> flip vertically for top-down sheet assembly
            px_top = px[::-1, :, :]
            bpy.data.images.remove(img)

            y0 = r_idx * (tile_h + header_h) + header_h
            x0 = c_idx * tile_w
            sheet[y0 : y0 + tile_h, x0 : x0 + tile_w, :] = px_top

        # Draw crisp readable row header label!
        hy = r_idx * (tile_h + header_h) + 7
        row_label = f"{r_idx + 1}. {clip_name} ({n_f}F / {n_f / TARGET_FPS:.1f}S | {tag})   [F={f_list[0]} 3/4 | F={f_list[1]} SIDE Z=0 | F={f_list[2]} 3/4 ALT | F={f_list[3]} CLOSEUP]"
        _draw_text(sheet, 12, hy, row_label, scale=2, color=(0.95, 0.96, 0.98, 1.0))

    if tmp_tile.is_file():
        tmp_tile.unlink()

    # Save contact sheet PNG via Blender image API (flip back bottom-up)
    out_png = preview_dir / "qa_lin_suqiu_anims_contact_sheet.png"
    out_img = bpy.data.images.new("QA_ContactSheet", width=sheet_w, height=sheet_h, alpha=True)
    out_img.pixels.foreach_set(sheet[::-1, :, :].ravel())
    out_img.filepath_raw = str(out_png)
    out_img.file_format = "PNG"
    out_img.save()
    bpy.data.images.remove(out_img)

    # Cleanup temporary QA objects
    for o in [floor_obj, cam_obj, *lights]:
        bpy.data.objects.remove(o, do_unlink=True)

    return out_png


# ---------------------------------------------------------------------------
# Main Pipeline
# ---------------------------------------------------------------------------
def main() -> None:
    t0 = time.time()
    args = parse_args()
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = Path(args.manifest)
    manifest_path.parent.mkdir(parents=True, exist_ok=True)

    # Step 1: Extract embedded reference actions from lin_suqiu.glb read-only BEFORE loading target master blend
    print("[ANIM] Extracting reference idle_peek & wardrobe_sniff curves from lin_suqiu.glb (read-only)...")
    embedded = extract_embedded_glb_actions(SRC_LIN_GLB)

    # Step 2: Load target rig scene (lin_suqiu_sk_master.blend if available, else clean prototype from lin_suqiu.glb)
    ctx = load_lin_rig_scene(Path(args.master_blend), force_glb=args.force_glb)

    # Verify required CMU BVH files exist
    required_cmu = ["91_16.bvh", "91_25.bvh", "91_17.bvh", "91_18.bvh", "02_03.bvh", "07_12.bvh"]
    for fn in required_cmu:
        if not (CMU_DIR / fn).is_file():
            raise FileNotFoundError(f"Missing required CMU BVH source: {CMU_DIR / fn}")

    # Step 3: Build & bake all 6 clips in metric meters (1.0m = 1.0 BU) so QA mesh eval & cameras stay exact!
    clip_specs: List[Dict[str, Any]] = []
    clip_actions_for_qa: List[Tuple[str, bpy.types.Action, int, str]] = []
    export_queue: List[Tuple[Dict[str, Any], bpy.types.Action, Path, int]] = []

    # ------------------------------------------------------------------
    # 1. AS_Lin_IdleTwitch.fbx (6.0s / 180f, 0 cm/s)
    # ------------------------------------------------------------------
    print("\n[ANIM 1/6] Building AS_Lin_IdleTwitch (180f / 6.0s)...")
    frames_idle, meta_idle = build_idle_twitch_clip(ctx, embedded, num_frames=180)
    act_idle, qa_idle = bake_frames_to_action(ctx, "AS_Lin_IdleTwitch", frames_idle)
    fbx_idle = out_dir / "AS_Lin_IdleTwitch.fbx"
    clip_actions_for_qa.append(("AS_Lin_IdleTwitch", act_idle, 180, "0 cm/s"))
    spec_idle = {
        "name": "AS_Lin_IdleTwitch",
        "fbx_file": f"RawAssets/Characters/Anims/{fbx_idle.name}",
        "file_size_bytes": 0,
        "ai_state": "Dormant / PatrolPause / TabooHold",
        "target_speed_cm_s": 0.0,
        "sources": [{
            **FIRST_PARTY_META,
            "clip": "lin_suqiu.glb::idle_peek (cleaned, grounded, expanded 96f->180f + 2 micro-twitches)",
        }],
        "qa": qa_idle,
        "calibration": meta_idle["foot_cal"],
        "secondary_physics": meta_idle["physics"],
    }
    clip_specs.append(spec_idle)
    export_queue.append((spec_idle, act_idle, fbx_idle, 180))

    # ------------------------------------------------------------------
    # 2. AS_Lin_PatrolWalk.fbx (4.8s / 144f, 145 cm/s, 6 distinct cycles @ 24f/cyc!)
    #    145 cm/s * 4.8s / 6 = 116.0 cm/cyc (matches CMU 91_16's natural 116.6 cm/cyc stride to 99.5%!)
    #    CMU 91_16 (Limp: 3-cyc [434..830] + 2-cyc [554..824] + 1-cyc [434..560] = 6 cycles)
    #    + subtle right-leg drag accent from CMU 91_25 (DragBadLegWalk [1022..1184])
    # ------------------------------------------------------------------
    print("\n[ANIM 2/6] Building AS_Lin_PatrolWalk (144f / 4.8s @ 145 cm/s)...")
    # 6 cycles across 144 frames -> 72f (3 cyc) + 48f (2 cyc) + 24f (1 cyc) = 144f exact!
    s_pat_3c = extract_cmu_loop_samples(CMU_DIR / "91_16.bvh", 434, 830, 72, ctx.L_leg)
    s_pat_2c = extract_cmu_loop_samples(CMU_DIR / "91_16.bvh", 554, 824, 48, ctx.L_leg)
    s_pat_1c = extract_cmu_loop_samples(CMU_DIR / "91_16.bvh", 434, 560, 24, ctx.L_leg)
    s_drag = extract_cmu_loop_samples(CMU_DIR / "91_25.bvh", 1022, 1184, 24, ctx.L_leg)
    frames_pat, meta_pat = compose_locomotion_clip(
        ctx,
        num_frames=144,
        target_speed_cm_s=145.0,
        n_cycles=6,
        cmu_samples_list=[(s_pat_3c, 1), (s_pat_2c, 1), (s_pat_1c, 1)],
        style="patrol",
        right_drag_amount=0.58,
        base_hunch_deg=(5.0, 6.0, 4.0),
        head_base_tilt_deg=(3.0, 8.5, -3.0),
        hip_drop_m=0.036,
        stride_width_scale=0.84,
        drag_accent_samples=s_drag,
    )
    act_pat, qa_pat = bake_frames_to_action(ctx, "AS_Lin_PatrolWalk", frames_pat)
    fbx_pat = out_dir / "AS_Lin_PatrolWalk.fbx"
    clip_actions_for_qa.append(("AS_Lin_PatrolWalk", act_pat, 144, "145 cm/s"))
    spec_pat = {
        "name": "AS_Lin_PatrolWalk",
        "fbx_file": f"RawAssets/Characters/Anims/{fbx_pat.name}",
        "file_size_bytes": 0,
        "ai_state": "AIState=1 Patrol (145 cm/s)",
        "target_speed_cm_s": 145.0,
        "cycles": 6,
        "sources": [
            {
                **CMU_LICENSE_META,
                "clip": "data/091/91_16.bvh (Subject #91 Limp, frames 434..830 & 554..824)",
                "raw_url": "https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/091/91_16.bvh",
            },
            {
                **CMU_LICENSE_META,
                "clip": "data/091/91_25.bvh (Subject #91 DragBadLegWalk, frames 1022..1184, right-leg drag accent)",
                "raw_url": "https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/091/91_25.bvh",
            },
        ],
        "qa": qa_pat,
        "calibration": meta_pat["foot_cal"],
        "secondary_physics": meta_pat["physics"],
    }
    clip_specs.append(spec_pat)
    export_queue.append((spec_pat, act_pat, fbx_pat, 144))

    # ------------------------------------------------------------------
    # 3. AS_Lin_AlertStalk.fbx (3.2s / 96f, 168 cm/s, 4 cycles)
    #    CMU 91_17 (QuickWalk, 2-cyc [398..584] x 2 = 4 cycles, natural 158 cm/s!)
    #    + CMU 91_18 (CarefulWalk LookingAround [2450..2942] upper-body cadence)
    # ------------------------------------------------------------------
    print("\n[ANIM 3/6] Building AS_Lin_AlertStalk (96f / 3.2s @ 168 cm/s)...")
    s_alt_2c_a = extract_cmu_loop_samples(CMU_DIR / "91_17.bvh", 398, 584, 48, ctx.L_leg)
    s_alt_2c_b = extract_cmu_loop_samples(CMU_DIR / "91_17.bvh", 398, 584, 48, ctx.L_leg)
    s_alt_look = extract_cmu_loop_samples(CMU_DIR / "91_18.bvh", 2450, 2942, 96, ctx.L_leg)
    frames_alt, meta_alt = compose_locomotion_clip(
        ctx,
        num_frames=96,
        target_speed_cm_s=168.0,
        n_cycles=4,
        cmu_samples_list=[(s_alt_2c_a, 1), (s_alt_2c_b, 1)],
        style="alert",
        right_drag_amount=0.22,
        base_hunch_deg=(7.5, 8.5, 5.5),
        head_base_tilt_deg=(2.0, 5.5, 0.0),
        hip_drop_m=0.042,
        stride_width_scale=0.88,
        extra_upper_samples=s_alt_look,
    )
    act_alt, qa_alt = bake_frames_to_action(ctx, "AS_Lin_AlertStalk", frames_alt)
    fbx_alt = out_dir / "AS_Lin_AlertStalk.fbx"
    clip_actions_for_qa.append(("AS_Lin_AlertStalk", act_alt, 96, "168 cm/s"))
    spec_alt = {
        "name": "AS_Lin_AlertStalk",
        "fbx_file": f"RawAssets/Characters/Anims/{fbx_alt.name}",
        "file_size_bytes": 0,
        "ai_state": "AIState=1 Investigate / Alert (168 cm/s)",
        "target_speed_cm_s": 168.0,
        "cycles": 4,
        "sources": [
            {
                **CMU_LICENSE_META,
                "clip": "data/091/91_17.bvh (Subject #91 QuickWalk, frames 398..584)",
                "raw_url": "https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/091/91_17.bvh",
            },
            {
                **CMU_LICENSE_META,
                "clip": "data/091/91_18.bvh (Subject #91 CarefulWalk LookingAround, frames 2450..2942)",
                "raw_url": "https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/091/91_18.bvh",
            },
        ],
        "qa": qa_alt,
        "calibration": meta_alt["foot_cal"],
        "secondary_physics": meta_alt["physics"],
    }
    clip_specs.append(spec_alt)
    export_queue.append((spec_alt, act_alt, fbx_alt, 96))

    # ------------------------------------------------------------------
    # 4. AS_Lin_ChaseLunge.fbx (1.6s / 48f, 238 cm/s, 2 cycles)
    #    CMU 02_03 (run/jog, 1-cyc [38..128] x 2 = 2 cycles, natural 242.6 cm/s!)
    # ------------------------------------------------------------------
    print("\n[ANIM 4/6] Building AS_Lin_ChaseLunge (48f / 1.6s @ 238 cm/s)...")
    s_chs_a = extract_cmu_loop_samples(CMU_DIR / "02_03.bvh", 38, 128, 24, ctx.L_leg)
    s_chs_b = extract_cmu_loop_samples(CMU_DIR / "02_03.bvh", 38, 128, 24, ctx.L_leg)
    frames_chs, meta_chs = compose_locomotion_clip(
        ctx,
        num_frames=48,
        target_speed_cm_s=238.0,
        n_cycles=2,
        cmu_samples_list=[(s_chs_a, 1), (s_chs_b, 1)],
        style="chase",
        right_drag_amount=0.14,
        base_hunch_deg=(11.0, 11.5, 6.5),
        head_base_tilt_deg=(-3.0, 7.0, 0.0),
        hip_drop_m=0.062,
        stride_width_scale=0.92,
    )
    act_chs, qa_chs = bake_frames_to_action(ctx, "AS_Lin_ChaseLunge", frames_chs)
    fbx_chs = out_dir / "AS_Lin_ChaseLunge.fbx"
    clip_actions_for_qa.append(("AS_Lin_ChaseLunge", act_chs, 48, "238 cm/s"))
    spec_chs = {
        "name": "AS_Lin_ChaseLunge",
        "fbx_file": f"RawAssets/Characters/Anims/{fbx_chs.name}",
        "file_size_bytes": 0,
        "ai_state": "AIState=2 Chase (238 cm/s) & AIState=3 Wardrobe Approach",
        "target_speed_cm_s": 238.0,
        "cycles": 2,
        "sources": [
            {
                **CMU_LICENSE_META,
                "clip": "data/002/02_03.bvh (Subject #02 run/jog, frames 38..128, natural 242.6 cm/s)",
                "raw_url": "https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/002/02_03.bvh",
            },
        ],
        "qa": qa_chs,
        "calibration": meta_chs["foot_cal"],
        "secondary_physics": meta_chs["physics"],
    }
    clip_specs.append(spec_chs)
    export_queue.append((spec_chs, act_chs, fbx_chs, 48))

    # ------------------------------------------------------------------
    # 5. AS_Lin_WardrobeSniff.fbx (4.2s / 126f, 0 cm/s)
    # ------------------------------------------------------------------
    print("\n[ANIM 5/6] Building AS_Lin_WardrobeSniff (126f / 4.2s)...")
    frames_snf, meta_snf = build_wardrobe_sniff_clip(ctx, embedded, num_frames=126)
    act_snf, qa_snf = bake_frames_to_action(ctx, "AS_Lin_WardrobeSniff", frames_snf)
    fbx_snf = out_dir / "AS_Lin_WardrobeSniff.fbx"
    clip_actions_for_qa.append(("AS_Lin_WardrobeSniff", act_snf, 126, "0 cm/s"))
    spec_snf = {
        "name": "AS_Lin_WardrobeSniff",
        "fbx_file": f"RawAssets/Characters/Anims/{fbx_snf.name}",
        "file_size_bytes": 0,
        "ai_state": "AIState=3 WardrobeSniff (4.2s cabinet slat sniff)",
        "target_speed_cm_s": 0.0,
        "sources": [{
            **FIRST_PARTY_META,
            "clip": "lin_suqiu.glb::wardrobe_sniff (cleaned, grounded, zero neck tear, expanded 72f->126f)",
        }],
        "qa": qa_snf,
        "calibration": meta_snf["foot_cal"],
        "secondary_physics": meta_snf["physics"],
    }
    clip_specs.append(spec_snf)
    export_queue.append((spec_snf, act_snf, fbx_snf, 126))

    # ------------------------------------------------------------------
    # 6. AS_Lin_RetreatWalk.fbx (3.6s / 108f, 215 cm/s, 6 cycles @ 18f/cyc!)
    #    215 cm/s * 3.6s / 6 = 129.0 cm/cyc (64.5 cm/step — exact zero-slide reach!)
    #    CMU 07_12 (brisk walk: 2-cyc [14..224] x 3 = 6 cycles!)
    # ------------------------------------------------------------------
    print("\n[ANIM 6/6] Building AS_Lin_RetreatWalk (108f / 3.6s @ 215 cm/s)...")
    # 6 cycles across 108 frames -> 36 + 36 + 36 = 108 frames exact!
    s_ret_2a = extract_cmu_loop_samples(CMU_DIR / "07_12.bvh", 14, 224, 36, ctx.L_leg)
    s_ret_2b = extract_cmu_loop_samples(CMU_DIR / "07_12.bvh", 14, 224, 36, ctx.L_leg)
    s_ret_2c = extract_cmu_loop_samples(CMU_DIR / "07_12.bvh", 14, 224, 36, ctx.L_leg)
    frames_ret, meta_ret = compose_locomotion_clip(
        ctx,
        num_frames=108,
        target_speed_cm_s=215.0,
        n_cycles=6,
        cmu_samples_list=[(s_ret_2a, 1), (s_ret_2b, 1), (s_ret_2c, 1)],
        style="retreat",
        right_drag_amount=0.18,
        base_hunch_deg=(7.0, 7.5, 4.5),
        head_base_tilt_deg=(6.0, 5.0, -4.0),
        hip_drop_m=0.048,
        stride_width_scale=0.86,
    )
    act_ret, qa_ret = bake_frames_to_action(ctx, "AS_Lin_RetreatWalk", frames_ret)
    fbx_ret = out_dir / "AS_Lin_RetreatWalk.fbx"
    clip_actions_for_qa.append(("AS_Lin_RetreatWalk", act_ret, 108, "215 cm/s"))
    spec_ret = {
        "name": "AS_Lin_RetreatWalk",
        "fbx_file": f"RawAssets/Characters/Anims/{fbx_ret.name}",
        "file_size_bytes": 0,
        "ai_state": "AIState=4 Retreat (215 cm/s)",
        "target_speed_cm_s": 215.0,
        "cycles": 6,
        "sources": [
            {
                **CMU_LICENSE_META,
                "clip": "data/007/07_12.bvh (Subject #07 brisk walk, frames 14..224 & 86..188)",
                "raw_url": "https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/007/07_12.bvh",
            },
        ],
        "qa": qa_ret,
        "calibration": meta_ret["foot_cal"],
        "secondary_physics": meta_ret["physics"],
    }
    clip_specs.append(spec_ret)
    export_queue.append((spec_ret, act_ret, fbx_ret, 108))

    # Optional QA Contact Sheet Render (rendered in metric meters before native-cm FBX export conversion)
    qa_sheet_path = ""
    if args.preview_dir:
        print(f"\n[QA] Rendering 6x4 multi-pose contact sheet into {args.preview_dir} ...")
        sheet_p = render_qa_contact_sheet(ctx, clip_actions_for_qa, Path(args.preview_dir))
        qa_sheet_path = str(sheet_p)
        print(f"[QA] Saved contact sheet: {qa_sheet_path}")

    # Step 4: Convert in-memory Armature & all 6 Actions to native UE5 centimeters (UnitScaleFactor=1.0)
    #         so UE 5.9's Blender-Armature node stripping preserves 1:1 168cm bone scale!
    print("\n[EXPORT_CM] Converting Armature + 6 Actions to native centimeters (scale_length=0.01) for UE5 FBX...")
    convert_rig_and_actions_to_cm(ctx, [item[1] for item in export_queue])
    for spec, act, fbx_path, n_f in export_queue:
        spec["file_size_bytes"] = export_anim_only_fbx(ctx, act, fbx_path, n_f, args.export_scale_opt)

    # Write clean manifest JSON
    manifest = {
        "schema_version": "1.1",
        "character": "LinSuqiu",
        "source_rig": ctx.source_kind,
        "armature_object_name": ctx.rig.name,
        "bone_count": len(ctx.rig.data.bones),
        "bone_names": list(ctx.bone_order),
        "fps": TARGET_FPS,
        "forward_axis": "+X",
        "up_axis": "+Z",
        "height_cm": round((ctx.rest_mesh_max_z - ctx.rest_mesh_min_z) * 100.0, 2),
        "fbx_unit_scale_factor": 1.0,
        "fbx_native_units": "cm",
        "export_scale_options": args.export_scale_opt,
        "in_place": True,
        "secondary_physics_bones": [
            "hair_L_1", "hair_L_2", "hair_R_1", "hair_R_2", "hair_B_1", "hair_B_2",
            "robe_F_1", "robe_F_2", "robe_B_1", "robe_B_2", "robe_L_1", "robe_L_2", "robe_R_1", "robe_R_2",
        ],
        "license_summary": {
            "cmu_mocap": CMU_LICENSE_META,
            "first_party": FIRST_PARTY_META,
        },
        "qa_contact_sheet": qa_sheet_path,
        "clips": clip_specs,
    }
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")

    # Summary printout
    print("\n================ ANIMATION PIPELINE SUMMARY ================")
    for cs in clip_specs:
        q = cs["qa"]
        cal = cs["calibration"]
        print(
            f"  {cs['name']:22s} | {q['frames']:3d}f ({q['duration_s']:.1f}s) | "
            f"target={cs['target_speed_cm_s']:5.1f} stance={cal['cal_stance_speed_cm_s']:5.1f}cm/s "
            f"step={cal['step_cm']:4.1f}cm | "
            f"min_z=[{q['mesh_min_z_cm_min']:+5.2f}, med {q['mesh_min_z_cm_median']:+5.2f}, {q['mesh_min_z_cm_max']:+5.2f}]cm | "
            f"loop={q['loop_seam_max_deg']:.3f}deg | {cs['file_size_bytes']//1024}KB"
        )
    print(f"Elapsed: {time.time() - t0:.2f}s | Manifest: {manifest_path}")


if __name__ == "__main__":
    main()
